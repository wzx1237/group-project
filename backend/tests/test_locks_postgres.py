# answer concurrency locking tests in postgresql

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
from app.database import locks as locks_db
from app.main import create_app
from app.routing.auth import current_user
from app.settings import Settings


@pytest.fixture
def native_locks(monkeypatch, tmp_path):
    # sets up isolated postgres schema for answer concurrency locks
    dsn = os.environ.get("GRADEFLOW_TEST_DSN")
    if not dsn:
        pytest.skip("set GRADEFLOW_TEST_DSN for native postgresql tests")
    schema = "locks_test_" + uuid.uuid4().hex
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
        conn.execute("INSERT INTO staff VALUES ('alice','Alice',NULL,'ta'),('bob','Bob',NULL,'ta')")
        conn.execute("INSERT INTO course(code,term) VALUES ('CMSC435','Fall')")
        conn.execute("INSERT INTO course_staff VALUES (1,'alice'),(1,'bob')")
        conn.execute("INSERT INTO assignment(course_id,exam_name,slug,status) VALUES (1,'Exam 1','exam-1','grading')")
        conn.execute("INSERT INTO student(uid,name) VALUES ('123456789','Student 1')")
        conn.execute("INSERT INTO enrollment VALUES (1,123456789)")
        conn.execute("INSERT INTO studentpaper VALUES (1,123456789,'paper.pdf',NULL)")
        conn.execute("INSERT INTO rubric(exam_id,qid,grading_method,total_scores) VALUES (1,'Q1','manual',10)")
        conn.execute("INSERT INTO mapping VALUES (1,123456789,'Q1',NULL,'Pending')")

    (tmp_path / "paper.pdf").write_bytes(b"%PDF-1.4\n%%EOF")
    monkeypatch.setattr(db, "open_database", lambda url: contextlib.nullcontext(pool))
    app = create_app(Settings(_env_file=None, session_secret="locks-test"))
    app.dependency_overrides[current_user] = lambda: "alice"

    try:
        with TestClient(app) as client:
            yield client, database, scoped, tmp_path
    finally:
        database.flush_audit()
        pool.close()
        with psycopg.connect(dsn, autocommit=True) as conn:
            conn.execute(sql.SQL("DROP SCHEMA {} CASCADE").format(sql.Identifier(schema)))


def test_lock_acquire_renew_release(native_locks):
    # verifies lease acquisition, renewal, and explicit release
    client, database, _, _ = native_locks

    # alice acquires lock on q1
    resp = client.post("/api/assignments/exam-1/submissions/123456789/questions/Q1/lock", json={"take_over": False})
    assert resp.status_code == 200
    lock_info = resp.json()
    assert lock_info["holder"] == "alice"
    assert lock_info["qid"] == "Q1"

    # alice can renew the lock
    renew = client.post("/api/assignments/exam-1/submissions/123456789/questions/Q1/lock", json={"take_over": False})
    assert renew.status_code == 200

    # alice releases the lock
    rel = client.post("/api/assignments/exam-1/submissions/123456789/locks/release")
    assert rel.status_code == 204

    # locks list is now empty
    empty_list = client.get("/api/assignments/exam-1/submissions/123456789/locks").json()
    assert len(empty_list) == 0


def test_lock_collision_and_takeover(native_locks):
    # verifies collision when another grader tries to acquire active lock and takeover mechanism
    client, database, _, _ = native_locks

    # alice acquires lock
    client.app.dependency_overrides[current_user] = lambda: "alice"
    res1 = client.post("/api/assignments/exam-1/submissions/123456789/questions/Q1/lock", json={"take_over": False})
    assert res1.status_code == 200

    # bob tries to acquire the same lock without takeover -> 423 locked
    client.app.dependency_overrides[current_user] = lambda: "bob"
    res2 = client.post("/api/assignments/exam-1/submissions/123456789/questions/Q1/lock", json={"take_over": False})
    assert res2.status_code == 423
    assert "Alice" in res2.json()["detail"]

    # bob forces takeover
    res3 = client.post("/api/assignments/exam-1/submissions/123456789/questions/Q1/lock", json={"take_over": True})
    assert res3.status_code == 200
    assert res3.json()["holder"] == "bob"
