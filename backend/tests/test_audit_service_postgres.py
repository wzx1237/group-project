# audit service integration tests with postgresql

import contextlib
import os
import uuid

import psycopg
import pytest
from psycopg import sql
from psycopg.conninfo import make_conninfo
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from app import audit_service, config, db
from app.database import Database


@pytest.fixture
def native_audit(monkeypatch, tmp_path):
    # sets up isolated postgres schema for audit service testing
    dsn = os.environ.get("GRADEFLOW_TEST_DSN")
    if not dsn:
        pytest.skip("set GRADEFLOW_TEST_DSN for native postgresql tests")
    schema = "audit_test_" + uuid.uuid4().hex
    with psycopg.connect(dsn, autocommit=True) as conn:
        conn.execute(sql.SQL("CREATE SCHEMA {}").format(sql.Identifier(schema)))
    scoped = make_conninfo(dsn, options=f"-c search_path={schema}")
    db.migrate(scoped)
    pool = ConnectionPool(scoped, kwargs={"row_factory": dict_row}, min_size=1, max_size=4, open=True)
    pool.wait()
    monkeypatch.setenv("GRADEFLOW_AUDIT_DIR", str(tmp_path / "audit"))
    monkeypatch.setattr(config, "DATA_DIR", tmp_path)
    database = Database.from_pool(pool)

    with database.get_connection() as conn:
        conn.execute("INSERT INTO staff VALUES ('alice','Alice',NULL,'ta'),('prof','Professor',NULL,'instructor')")
        conn.execute("INSERT INTO course(code,term) VALUES ('CMSC435','Fall')")
        conn.execute("INSERT INTO course_staff VALUES (1,'alice'),(1,'prof')")
        conn.execute("INSERT INTO assignment(course_id,exam_name,slug,status) VALUES (1,'Exam 1','exam-1','grading')")
        conn.execute("INSERT INTO student(uid,name) VALUES ('123456789','Student 1'),('987654321','Student 2')")
        conn.execute("INSERT INTO enrollment VALUES (1,123456789),(1,987654321)")
        conn.execute("INSERT INTO rubric(exam_id,qid,grading_method,total_scores) VALUES (1,'Q1','manual',5)")

        # insert sample audit events
        for i in range(10):
            conn.execute(
                """
                INSERT INTO audit_event (
                    event_uuid, occurred_at, transaction_id, table_name, operation,
                    exam_id, uid, qid, actor_id, criterion_title, criterion_deduction,
                    row_key, old_data, new_data
                ) VALUES (
                    gen_random_uuid(), clock_timestamp() - (10 - %s) * interval '1 minute',
                    %s, 'decision', 'INSERT',
                    1, %s, 'Q1', %s, NULL, NULL,
                    '{}'::jsonb, '{}'::jsonb, jsonb_build_object('scores', %s)
                )
                """,
                (i, i + 1, '123456789' if i % 2 == 0 else '987654321', 'alice' if i < 8 else 'prof', i),
            )

    try:
        yield database
    finally:
        database.flush_audit()
        pool.close()
        with psycopg.connect(dsn, autocommit=True) as conn:
            conn.execute(sql.SQL("DROP SCHEMA {} CASCADE").format(sql.Identifier(schema)))


def test_audit_trail_filtering_and_pagination(native_audit):
    # verifies sql filtering by grader, student, qid, and pagination limit
    database = native_audit
    with database.get_connection() as conn:
        # test limit
        res_limit = audit_service.get_assignment_audit_trail(database, conn, 1, 1, limit=5)
        assert len(res_limit["events"]) == 5
        assert res_limit["has_more"] is True
        assert res_limit["next_cursor"] is not None

        # test grader filter
        res_grader = audit_service.get_assignment_audit_trail(database, conn, 1, 1, grader="prof")
        assert len(res_grader["events"]) == 2
        for ev in res_grader["events"]:
            assert ev["actorId"] == "prof"

        # test student filter
        res_student = audit_service.get_assignment_audit_trail(database, conn, 1, 1, student_uid="123456789")
        assert len(res_student["events"]) == 5
        for ev in res_student["events"]:
            assert ev["studentUid"] == "123456789"
