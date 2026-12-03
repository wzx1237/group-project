"""ta activity visibility and audit trail service.

reads append-only audit_event table (grouped by transaction_id), snapshots criterion
titles and deductions at the time of grading, formats human-readable ta names,
and computes activity metrics with before-cursor pagination for instructors.
"""

from __future__ import annotations

import json
import logging
import os
from pathlib import Path
from typing import Any

logger = logging.getLogger(__name__)


def _audit_dir() -> Path:
    return Path(os.environ.get("GRADEFLOW_AUDIT_DIR", "logs/audit")).resolve()


def _read_jsonl_events() -> list[dict[str, Any]]:
    """fallback reading of jsonl audit files if audit_event table is unavailable."""
    audit_directory = _audit_dir()
    if not audit_directory.exists():
        return []
    events = []
    for file_path in sorted(audit_directory.glob("audit-*.jsonl")):
        try:
            with file_path.open("r", encoding="utf-8") as f:
                for line in f:
                    line = line.strip()
                    if not line:
                        continue
                    try:
                        events.append(json.loads(line))
                    except json.JSONDecodeError:
                        continue
        except OSError:
            logger.warning("Could not read audit file %s", file_path)
    return events


def _query_audit_event_rows(
    conn,
    exam_id: int,
    *,
    grader: str | None = None,
    student_uid: str | None = None,
    qid: str | None = None,
    before: str | None = None,
    limit: int | None = None,
) -> list[dict[str, Any]]:
    # query audit rows from audit_event table with filters and limit in sql
    if conn is None:
        raise ValueError("database connection required to query audit_event")

    query = """
        SELECT event_id, event_uuid::text,
               to_char(occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS timestamp,
               transaction_id::text, table_name, operation, exam_id, uid, qid, actor_id,
               criterion_title, criterion_deduction, row_key, old_data, new_data
        FROM audit_event
        WHERE exam_id = %s
    """
    params: list[Any] = [exam_id]

    if grader:
        query += " AND actor_id = %s"
        params.append(grader)
    if student_uid:
        query += " AND uid = %s"
        params.append(student_uid)
    if qid:
        query += " AND qid = %s"
        params.append(qid)
    if before:
        query += " AND occurred_at < %s::timestamptz"
        params.append(before)

    query += " ORDER BY occurred_at DESC, event_id DESC"
    if limit is not None:
        query += " LIMIT %s"
        params.append(limit)

    return conn.execute(query, tuple(params)).fetchall()


def get_assignment_audit_trail(
    db,
    conn,
    exam_id: int,
    course_id: int,
    *,
    student_uid: str | None = None,
    qid: str | None = None,
    grader: str | None = None,
    before: str | None = None,
    limit: int = 50,
) -> dict[str, Any]:
    """retrieve formatted audit trail grouped by transaction_id and ta activity summary."""
    # 1. fetch metadata mappings
    staff_rows = []
    try:
        staff_rows = conn.execute(
            """
            SELECT s.directory_id, s.name, s.email, s.role
            FROM staff s
            JOIN course_staff cs USING (directory_id)
            WHERE cs.course_id = %s
            ORDER BY s.role, s.name
            """,
            (course_id,),
        ).fetchall()
    except Exception:
        pass
    staff_map = {row["directory_id"]: row for row in staff_rows}

    student_rows = []
    try:
        student_rows = conn.execute(
            """
            SELECT s.uid, COALESCE(en.name, s.name) AS name, s.email, en.section
            FROM student s
            JOIN enrollment en USING (uid)
            WHERE en.course_id = %s
            """,
            (course_id,),
        ).fetchall()
    except Exception:
        pass
    student_map = {row["uid"]: row for row in student_rows}

    rubric_rows = []
    try:
        rubric_rows = conn.execute(
            "SELECT qid, title, total_scores, grading_method FROM rubric WHERE exam_id = %s",
            (exam_id,),
        ).fetchall()
    except Exception:
        pass
    question_map = {row["qid"]: row for row in rubric_rows}

    label_rows = []
    try:
        label_rows = conn.execute(
            "SELECT label_id, title, deduction, description FROM label WHERE exam_id = %s",
            (exam_id,),
        ).fetchall()
    except Exception:
        pass
    label_map = {row["label_id"]: row for row in label_rows}

    # 2. query audit rows with limit in sql
    raw_rows = _query_audit_event_rows(
        conn,
        exam_id,
        grader=grader,
        student_uid=student_uid,
        qid=qid,
        before=before,
        limit=max(100, limit * 10),
    )

    # 3. group by transaction_id
    transactions: dict[str, list[dict[str, Any]]] = {}
    for r in raw_rows:
        tx_id = str(r.get("transaction_id") or r.get("event_id") or len(transactions))
        transactions.setdefault(tx_id, []).append(r)

    # if no transactions in audit tables, check if there are database decisions
    # (guarantees baseline visibility even if audit tables were emptied)
    if not transactions and conn is not None:
        try:
            db_decisions = conn.execute(
                """
                SELECT d.record_id, d.uid, d.qid, d.scores, d.comments_remark, d.internal_note,
                       to_char(d.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS timestamp,
                       COALESCE(m.directory_id, dl.directory_id) AS grader_id
                FROM decision d
                LEFT JOIN mapping m ON (m.exam_id, m.uid, m.qid) = (d.exam_id, d.uid, d.qid)
                LEFT JOIN LATERAL (
                    SELECT directory_id FROM decision_label
                    WHERE (exam_id, record_id) = (d.exam_id, d.record_id)
                    AND directory_id IS NOT NULL LIMIT 1
                ) dl ON true
                WHERE d.exam_id = %s
                """,
                (exam_id,),
            ).fetchall()
            for dec in db_decisions:
                tx_key = f"dec-{dec['record_id']}"
                transactions[tx_key] = [{
                    "event_id": dec["record_id"],
                    "timestamp": dec["timestamp"],
                    "transaction_id": tx_key,
                    "table_name": "decision",
                    "operation": "INSERT",
                    "exam_id": exam_id,
                    "uid": dec["uid"],
                    "qid": dec["qid"],
                    "actor_id": dec["grader_id"],
                    "criterion_title": None,
                    "criterion_deduction": None,
                    "old_data": None,
                    "new_data": {
                        "scores": dec["scores"],
                        "comments_remark": dec["comments_remark"],
                        "internal_note": dec["internal_note"],
                    },
                }]
        except Exception:
            pass

    # 4. collapse each transaction into one single human-readable user action entry
    grouped_actions = []

    for tx_id, rows in transactions.items():
        # representative timestamp and actor
        ts = max((r.get("timestamp") or "" for r in rows), default="")
        actor_id = next((r.get("actor_id") for r in rows if r.get("actor_id")), None)

        target_uid = next((r.get("uid") for r in rows if r.get("uid")), None)
        target_qid = next((r.get("qid") for r in rows if r.get("qid")), None)

        # check tables inside this transaction
        decision_row = next((r for r in rows if r.get("table_name") == "decision"), None)
        decision_label_rows = [r for r in rows if r.get("table_name") == "decision_label"]
        mapping_row = next((r for r in rows if r.get("table_name") == "mapping"), None)
        rubric_row = next((r for r in rows if r.get("table_name") in ("rubric", "label", "rubric_label")), None)
        paper_row = next((r for r in rows if r.get("table_name") == "studentpaper"), None)
        assignment_row = next((r for r in rows if r.get("table_name") == "assignment"), None)

        # action classification
        action_type = "grade_update"
        score = None
        previous_score = None
        comment = None
        internal_note = None
        criteria_applied = []
        criteria_removed = []
        details_parts = []

        if decision_row:
            n_d = decision_row.get("new_data") or {}
            o_d = decision_row.get("old_data") or {}
            score = n_d.get("scores")
            previous_score = o_d.get("scores")
            comment = n_d.get("comments_remark")
            internal_note = n_d.get("internal_note")

            if decision_row.get("operation") == "INSERT":
                action_type = "grade_create"
                details_parts.append(f"Graded answer (Score: {score})")
            elif decision_row.get("operation") == "DELETE":
                action_type = "grade_delete"
                details_parts.append(f"Deleted grade (Previous: {previous_score})")
            else:
                action_type = "grade_update"
                if previous_score is not None and score != previous_score:
                    details_parts.append(f"Score changed from {previous_score} to {score}")
                elif n_d.get("comments_remark") != o_d.get("comments_remark"):
                    action_type = "comment_edit"
                    details_parts.append("Updated student feedback")
                elif n_d.get("internal_note") != o_d.get("internal_note"):
                    action_type = "comment_edit"
                    details_parts.append("Updated internal grader notes")
                else:
                    details_parts.append(f"Updated grading (Score: {score})")

        # capture snapshot criteria applied/removed
        for dl in decision_label_rows:
            op = dl.get("operation")
            c_title = dl.get("criterion_title")
            c_ded = dl.get("criterion_deduction")

            if not c_title:
                l_id = (dl.get("new_data") or dl.get("old_data") or {}).get("label_id")
                if l_id in label_map:
                    c_title = label_map[l_id]["title"]
                    c_ded = label_map[l_id]["deduction"]
                else:
                    c_title = f"Criterion #{l_id}" if l_id else "Criterion"

            pts_str = f" ({'+' if c_ded and c_ded > 0 else ''}{c_ded})" if c_ded is not None else ""
            crit_display = f"{c_title}{pts_str}"

            if op == "INSERT":
                criteria_applied.append(crit_display)
            elif op == "DELETE":
                criteria_removed.append(crit_display)

        if criteria_applied:
            details_parts.append(f"Applied: {', '.join(criteria_applied)}")
        if criteria_removed and not decision_row:
            details_parts.append(f"Removed: {', '.join(criteria_removed)}")

        # if not a decision row, classify based on other tables
        if not decision_row:
            if rubric_row:
                action_type = "rubric_edit"
                r_title = (rubric_row.get("new_data") or rubric_row.get("old_data") or {}).get("title") or ""
                details_parts.append(f"Rubric changed: {r_title or rubric_row.get('operation', '').lower()}")
            elif mapping_row:
                m_new = mapping_row.get("new_data") or {}
                m_old = mapping_row.get("old_data") or {}
                if m_new.get("directory_id") != m_old.get("directory_id") and m_new.get("directory_id"):
                    action_type = "reassign"
                    new_ta = staff_map.get(m_new.get("directory_id"), {}).get("name") or m_new.get("directory_id")
                    details_parts.append(f"Reassigned to {new_ta}")
                else:
                    action_type = "status_change"
                    details_parts.append(f"Status changed to {m_new.get('status')}")
            elif paper_row:
                action_type = "scan_upload"
                details_parts.append("Student paper uploaded")
            elif assignment_row:
                status_val = (assignment_row.get("new_data") or {}).get("status")
                if status_val == "closed":
                    action_type = "grade_release"
                    details_parts.append("Grades released to students")
                else:
                    action_type = "status_change"
                    details_parts.append(f"Assignment status: {status_val}")

        details = " · ".join(details_parts) if details_parts else "Grading activity"

        # lookup staff display name
        staff_info = staff_map.get(actor_id or "", {})
        actor_name = staff_info.get("name") or actor_id or "System"
        actor_role = staff_info.get("role") or ("instructor" if actor_id else "system")

        student_info = student_map.get(target_uid or "", {})
        student_name = student_info.get("name") or target_uid or ""

        q_info = question_map.get(target_qid or "", {})
        q_title = q_info.get("title") or (f"Q{target_qid}" if target_qid else "")

        # find previous & new values for diff view
        primary_row = decision_row or rows[0]

        grouped_actions.append({
            "eventId": tx_id,
            "timestamp": ts,
            "actorId": actor_id or "",
            "actorName": actor_name,
            "actorRole": actor_role,
            "actionType": action_type,
            "qid": target_qid,
            "questionTitle": q_title,
            "studentUid": target_uid,
            "studentName": student_name,
            "score": score,
            "previousScore": previous_score,
            "criteriaApplied": criteria_applied,
            "criteriaRemoved": criteria_removed,
            "comment": comment,
            "internalNote": internal_note,
            "details": details,
            "previousValue": primary_row.get("old_data"),
            "newValue": primary_row.get("new_data"),
            "rowCount": len(rows),
        })

    # sort newest first
    grouped_actions.sort(key=lambda a: a.get("timestamp") or "", reverse=True)

    # 5. compute ta activity statistics across all actions for this exam
    ta_stats: dict[str, dict[str, Any]] = {}
    for person in staff_rows:
        d_id = person["directory_id"]
        ta_stats[d_id] = {
            "directory_id": d_id,
            "name": person["name"] or d_id,
            "email": person["email"] or f"{d_id}@umd.edu",
            "role": person["role"],
            "graded_count": 0,
            "total_actions": 0,
            "last_active": None,
            "questions": set(),
            "students": set(),
        }

    for action in grouped_actions:
        a_id = action.get("actorId")
        if a_id and a_id in ta_stats:
            stats = ta_stats[a_id]
            stats["total_actions"] += 1
            if not stats["last_active"] and action.get("timestamp"):
                stats["last_active"] = action.get("timestamp")
            if action.get("actionType") in ("grade_create", "grade_update") and action.get("score") is not None:
                stats["graded_count"] += 1
                if action.get("qid"):
                    stats["questions"].add(action.get("qid"))
                if action.get("studentUid"):
                    stats["students"].add(action.get("studentUid"))

    tas_summary = []
    for d_id, stats in ta_stats.items():
        tas_summary.append({
            "directory_id": stats["directory_id"],
            "name": stats["name"],
            "email": stats["email"],
            "role": stats["role"],
            "graded_count": stats["graded_count"],
            "total_actions": stats["total_actions"],
            "last_active": stats["last_active"],
            "questions": sorted(list(stats["questions"])),
            "students_graded": len(stats["students"]),
        })
    tas_summary.sort(key=lambda t: (-t["graded_count"], t["name"]))

    # 6. pagination with before cursor
    paged_events = grouped_actions[:limit]
    has_more = len(grouped_actions) > limit
    next_cursor = paged_events[-1]["timestamp"] if paged_events and has_more else None

    total_graded = len({
        (a.get("studentUid"), a.get("qid"))
        for a in grouped_actions
        if a.get("studentUid") and a.get("qid") and a.get("score") is not None
    })
    unique_students = len({a.get("studentUid") for a in grouped_actions if a.get("studentUid")})

    return {
        "events": paged_events,
        "next_cursor": next_cursor,
        "has_more": has_more,
        "summary": {
            "total_actions": len(grouped_actions),
            "total_graded": total_graded,
            "unique_students": unique_students,
            "tas": tas_summary,
        },
    }
