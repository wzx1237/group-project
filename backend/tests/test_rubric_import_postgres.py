# rubric copy and markdown import integration tests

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
from app.main import create_app
from app.routing.auth import current_user
from app.settings import Settings


@pytest.fixture
def native_rubrics(monkeypatch, tmp_path):
    # sets up isolated postgres schema for rubric copy and import tests
    dsn = os.environ.get("GRADEFLOW_TEST_DSN")
    if not dsn:
        pytest.skip("set GRADEFLOW_TEST_DSN for native postgresql tests")
    schema = "rubrics_test_" + uuid.uuid4().hex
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
        conn.execute("INSERT INTO staff VALUES ('alice','Alice',NULL,'instructor')")
        conn.execute("INSERT INTO course(code,term) VALUES ('CMSC435','Fall')")
        conn.execute("INSERT INTO course_staff VALUES (1,'alice')")
        conn.execute("INSERT INTO assignment(course_id,exam_name,slug,status) VALUES (1,'Source Exam','source-exam','grading'),(1,'Target Exam','target-exam','draft')")
        conn.execute("INSERT INTO rubric(exam_id,qid,grading_method,total_scores) VALUES (1,'Q1','manual',5)")
        conn.execute("INSERT INTO label(exam_id,title,deduction) VALUES (1,'Minor error',-1),(1,'Major error',-3)")
        conn.execute("INSERT INTO rubric_label VALUES (1,'Q1',1),(1,'Q1',2)")

    monkeypatch.setattr(db, "open_database", lambda url: contextlib.nullcontext(pool))
    app = create_app(Settings(_env_file=None, session_secret="rubric-test"))
    app.dependency_overrides[current_user] = lambda: "alice"

    try:
        with TestClient(app) as client:
            yield client, database, scoped, tmp_path
    finally:
        database.flush_audit()
        pool.close()
        with psycopg.connect(dsn, autocommit=True) as conn:
            conn.execute(sql.SQL("DROP SCHEMA {} CASCADE").format(sql.Identifier(schema)))


def test_copy_rubric_between_assignments(native_rubrics):
    # verifies copying rubric questions and criteria from a source assignment
    client, database, _, _ = native_rubrics

    resp = client.post(
        "/api/assignments/target-exam/rubric/copy",
        json={
            "from_assignment_id": "source-exam",
            "mode": "replace",
            "question_qids": ["Q1"],
            "copy_regions": False,
        },
    )
    assert resp.status_code == 200
    res_data = resp.json()
    assert res_data["imported_questions"] == 1
    assert res_data["imported_criteria"] == 2

    # verify target exam now has q1 and its criteria in postgres
    with database.get_connection() as conn:
        q_rows = conn.execute("SELECT qid, total_scores FROM rubric WHERE exam_id=2").fetchall()
        assert len(q_rows) == 1
        assert q_rows[0]["qid"] == "Q1"

        criteria_rows = conn.execute("SELECT l.title, l.deduction FROM label l JOIN rubric_label rl USING(label_id) WHERE rl.exam_id=2").fetchall()
        assert len(criteria_rows) == 2
        titles = {c["title"] for c in criteria_rows}
        assert "Minor error" in titles
        assert "Major error" in titles


def test_import_rubric_from_markdown(native_rubrics):
    # verifies importing rubric directly from markdown text
    client, database, _, _ = native_rubrics

    markdown_content = """# Q2 (10)
- [-2] Off by one index
- [-5] Missing loop termination condition
"""
    resp = client.post(
        "/api/assignments/target-exam/rubric/import",
        json={
            "mode": "merge",
            "markdown": markdown_content,
        },
    )
    assert resp.status_code == 200
    res_data = resp.json()
    assert res_data["imported_questions"] == 1
    assert res_data["imported_criteria"] == 2

    with database.get_connection() as conn:
        q2 = conn.execute("SELECT qid, total_scores FROM rubric WHERE exam_id=2 AND qid='Q2'").fetchone()
        assert q2 is not None
        assert q2["total_scores"] == 10
