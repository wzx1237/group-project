# regrade queues and criterion split integration tests

import contextlib
import os
import uuid

import psycopg
import pytest
from fastapi.testclient import TestClient
from psycopg import sql
from psycopg.conninfo import make_conninfo
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from app import config, db
from app.database import Database
from app.database import regrade as regrade_db
from app.database import rubric as rubric_db
from app.main import create_app
from app.routing.auth import current_user
from app.settings import Settings


@pytest.fixture
def native_regrade(monkeypatch, tmp_path):
    # sets up isolated postgres schema for regrade queue and split tests
    dsn = os.environ.get("GRADEFLOW_TEST_DSN")
    if not dsn:
        pytest.skip("set GRADEFLOW_TEST_DSN for native postgresql tests")
    schema = "regrade_test_" + uuid.uuid4().hex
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
        conn.execute("INSERT INTO staff VALUES ('alice','Alice',NULL,'ta'),('bob','Bob',NULL,'ta'),('instructor','Prof',NULL,'instructor')")
        conn.execute("INSERT INTO course(code,term) VALUES ('CMSC435','Fall')")
        conn.execute("INSERT INTO course_staff VALUES (1,'alice'),(1,'bob'),(1,'instructor')")
        conn.execute("INSERT INTO assignment(course_id,exam_name,slug,status) VALUES (1,'Midterm','midterm-1','grading')")
        conn.execute("INSERT INTO student(uid,name) VALUES ('111111111','Student One'),('222222222','Student Two')")
        conn.execute("INSERT INTO enrollment VALUES (1,111111111),(1,222222222)")
        conn.execute("INSERT INTO studentpaper VALUES (1,111111111,'p1.pdf',NULL),(1,222222222,'p2.pdf',NULL)")
        conn.execute("INSERT INTO rubric(exam_id,qid,grading_method,total_scores) VALUES (1,'Q1','manual',10)")
        conn.execute("INSERT INTO mapping VALUES (1,111111111,'Q1','alice','Graded'),(1,222222222,'Q1','bob','Graded')")
        conn.execute("INSERT INTO label(exam_id,title,deduction) VALUES (1,'Base deduction',-2),(1,'Correct syntax',5)")
        conn.execute("INSERT INTO rubric_label VALUES (1,'Q1',1),(1,'Q1',2)")
        # apply label 1 to student 1
        conn.execute("INSERT INTO decision_label(exam_id,uid,qid,label_id) VALUES (1,111111111,'Q1',1)")

    (tmp_path / "p1.pdf").write_bytes(b"%PDF-1.4\n%%EOF")
    (tmp_path / "p2.pdf").write_bytes(b"%PDF-1.4\n%%EOF")
    monkeypatch.setattr(db, "open_database", lambda url: contextlib.nullcontext(pool))
    app = create_app(Settings(_env_file=None, session_secret="regrade-test"))
    app.dependency_overrides[current_user] = lambda: "alice"

    try:
        with TestClient(app) as client:
            yield client, database, scoped, tmp_path
    finally:
        database.flush_audit()
        pool.close()
        with psycopg.connect(dsn, autocommit=True) as conn:
            conn.execute(sql.SQL("DROP SCHEMA {} CASCADE").format(sql.Identifier(schema)))


def test_criterion_split_and_regrade_queue_flow(native_regrade):
    # verifies splitting criterion retires original and puts affected answers into queue
    client, database, _, _ = native_regrade

    # perform criterion split using rubric_db
    with database.get_connection() as conn:
        split_result = rubric_db.split_criterion(
            conn,
            exam_id=1,
            qid="Q1",
            original_label_id=1,
            replacements=[
                {"title": "Minor off-by-one", "deduction": -1},
                {"title": "Major logic flaw", "deduction": -3},
            ],
            actor="alice",
        )
        assert split_result["original_label_id"] == 1
        assert len(split_result["new_label_ids"]) == 2
        new_ids = split_result["new_label_ids"]

        # verify queue was created
        queues = regrade_db.list_regrade_queues(conn, 1)
        assert len(queues) == 1
        assert queues[0]["qid"] == "Q1"
        assert queues[0]["label_id"] == 1
        assert queues[0]["status"] == "open"
        assert queues[0]["pending_count"] == 1

        # verify original criterion is retired
        orig = conn.execute("SELECT retired_at, title FROM label WHERE label_id=1").fetchone()
        assert orig["retired_at"] is not None

        # verify answers waiting in queue
        pending = regrade_db.queue_submissions(conn, queues[0]["queue_id"])
        assert len(pending) == 1
        assert pending[0]["uid"] == 111111111

    # check api listing
    resp = client.get("/api/assignments/midterm-1/regrade-queues")
    assert resp.status_code == 200
    q_data = resp.json()
    assert len(q_data) == 1
    queue_id = q_data[0]["queue_id"]

    # review the pending submission with one of the new replacements
    review_resp = client.post(
        f"/api/assignments/midterm-1/regrade-queues/{queue_id}/review",
        json={
            "uid": 111111111,
            "labels": [new_ids[0]],
            "comments": "updated to minor off by one",
        },
    )
    assert review_resp.status_code == 200

    # queue should now have 0 pending items and be closed
    with database.get_connection() as conn:
        q_after = regrade_db.get_regrade_queue(conn, queue_id)
        assert q_after["status"] == "closed"


def test_regrade_queue_blocks_assignment_closure(native_regrade):
    # an assignment cannot be closed while regrades are still waiting
    client, database, _, _ = native_regrade

    # create an open regrade queue directly
    with database.get_connection() as conn:
        rubric_db.split_criterion(
            conn,
            exam_id=1,
            qid="Q1",
            original_label_id=1,
            replacements=[{"title": "Alt 1", "deduction": -1}],
            actor="instructor",
        )

    # attempt to close the assignment
    client.app.dependency_overrides[current_user] = lambda: "instructor"
    resp = client.post("/api/assignments/midterm-1/status", json={"status": "closed"})
    # should be rejected because pending regrade queue items exist
    assert resp.status_code in (400, 409, 422)
