-- append-only audit event history table, populated by a trigger on audit_outbox in the same transaction.
-- this ensures audit records persist in the database even after audit_outbox is flushed to jsonl or when docker containers rebuild.

CREATE TABLE IF NOT EXISTS audit_event (
  event_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_uuid UUID NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL,
  transaction_id BIGINT NOT NULL,
  table_name TEXT NOT NULL,
  operation TEXT NOT NULL,
  exam_id INT,
  uid TEXT,
  qid VARCHAR(50),
  actor_id TEXT,
  criterion_title TEXT,
  criterion_deduction DECIMAL(5, 2),
  row_key JSONB NOT NULL,
  old_data JSONB,
  new_data JSONB
);

CREATE INDEX IF NOT EXISTS idx_audit_event_exam_time ON audit_event(exam_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_event_tx ON audit_event(transaction_id);
CREATE INDEX IF NOT EXISTS idx_audit_event_actor ON audit_event(exam_id, actor_id);
CREATE INDEX IF NOT EXISTS idx_audit_event_student ON audit_event(exam_id, uid);
CREATE INDEX IF NOT EXISTS idx_audit_event_qid ON audit_event(exam_id, qid);

CREATE OR REPLACE FUNCTION audit_record_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_data JSONB;
  v_exam_id INT;
  v_uid TEXT;
  v_qid VARCHAR(50);
  v_crit_title TEXT;
  v_crit_deduction DECIMAL(5, 2);
  v_rec_id INT;
  v_label_id INT;
BEGIN
  v_data := COALESCE(NEW.new_data, NEW.old_data, NEW.row_key);
  v_exam_id := NULLIF(v_data->>'exam_id', '')::int;
  v_uid := v_data->>'uid';
  v_qid := v_data->>'qid';

  IF NEW.table_name = 'decision_label' THEN
    v_rec_id := NULLIF(v_data->>'record_id', '')::int;
    v_label_id := NULLIF(v_data->>'label_id', '')::int;
    IF v_rec_id IS NOT NULL THEN
      SELECT d.uid, d.qid, d.exam_id INTO v_uid, v_qid, v_exam_id
      FROM decision d
      WHERE (v_exam_id IS NULL OR d.exam_id = v_exam_id) AND d.record_id = v_rec_id;
    END IF;
    IF v_label_id IS NOT NULL THEN
      SELECT l.title, l.deduction INTO v_crit_title, v_crit_deduction
      FROM label l
      WHERE (v_exam_id IS NULL OR l.exam_id = v_exam_id) AND l.label_id = v_label_id;
    END IF;
  ELSIF NEW.table_name = 'decision' THEN
    v_uid := COALESCE(v_data->>'uid', v_uid);
    v_qid := COALESCE(v_data->>'qid', v_qid);
    v_exam_id := COALESCE(NULLIF(v_data->>'exam_id', '')::int, v_exam_id);
  END IF;

  INSERT INTO audit_event (
    event_uuid, occurred_at, transaction_id, table_name, operation,
    exam_id, uid, qid, actor_id, criterion_title, criterion_deduction,
    row_key, old_data, new_data
  ) VALUES (
    NEW.event_uuid, NEW.occurred_at, NEW.transaction_id, NEW.table_name, NEW.operation,
    v_exam_id, v_uid, v_qid, NEW.actor_id, v_crit_title, v_crit_deduction,
    NEW.row_key, NEW.old_data, NEW.new_data
  );

  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS audit_outbox_to_event ON audit_outbox;
CREATE TRIGGER audit_outbox_to_event
AFTER INSERT ON audit_outbox
FOR EACH ROW EXECUTE FUNCTION audit_record_event();

INSERT INTO audit_event (
  event_uuid, occurred_at, transaction_id, table_name, operation,
  exam_id, uid, qid, actor_id, row_key, old_data, new_data
)
SELECT
  event_uuid, occurred_at, transaction_id, table_name, operation,
  COALESCE((new_data->>'exam_id')::int, (old_data->>'exam_id')::int, (row_key->>'exam_id')::int),
  COALESCE(new_data->>'uid', old_data->>'uid', row_key->>'uid'),
  COALESCE(new_data->>'qid', old_data->>'qid', row_key->>'qid'),
  actor_id, row_key, old_data, new_data
FROM audit_outbox;
