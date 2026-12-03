"""Fix a bad split by hand: say which pages of an upload are covers, and its exams are cut again.

Exams whose pages did not change keep their file, id and student match (including exams assigned by hand).
Exams that did change are replaced by new ones with new ids and go back to unmatched.
"""

import pymupdf

from app import store, template_spec
from app.processing import TEMPLATE_DIR
from app.services import split_check
from app.services.pdf_splitter import cover_ranges, write_exam
from app.status import RESOLVED


class SplitEditError(Exception):
    def __init__(self, message: str, status: int = 422):
        super().__init__(message)
        self.status = status


def _expected_pages(assignment_id: str) -> int | None:
    template = TEMPLATE_DIR / f"{assignment_id}.json"
    return template_spec.expected_pages(template_spec.load(template), TEMPLATE_DIR) if template.exists() else None


def _find_upload(db: dict, assignment_id: str, upload_id: str) -> dict:
    upload = next((u for u in store.entry(db, assignment_id)["uploads"] if u["id"] == upload_id), None)
    if upload is None:
        raise SplitEditError("Upload not found", 404)
    return upload


def _key(submission: dict) -> tuple[int, int, bool]:
    return submission["start_page"], submission["end_page"], bool(submission["starts_with_cover"])


def _remove_files(assignment_id: str, upload_id: str, submissions: list[dict]) -> None:
    folder = store.SUBMISSION_DIR / assignment_id / upload_id
    for s in submissions:
        for name in (s["filename"], s.get("uid_image"), f"{s['id']}_panel.png"):
            if name:
                (folder / name).unlink(missing_ok=True)


def edit_covers(assignment_id: str, upload_id: str, covers: list[int], check_graded=lambda uids: None, *,
                expected: list[int] | None = None) -> dict:
    """Cut the upload again with exactly `covers` (1-based page numbers) as its cover pages.

    check_graded(uids) is called with the students whose exam would be replaced and raises if one is already graded.
    Returns {"upload": the updated upload record, "needs_matching": whether new exams are waiting to be matched}.
    Raises SplitEditError: 404 no such upload, 409 not in a state to change, 422 bad page numbers.
    """
    upload = _find_upload(store.load(), assignment_id, upload_id)
    if upload["status"] != "processed" or upload.get("matching") == "running":
        raise SplitEditError("Wait for the upload to finish processing before changing its exams", 409)
    if expected is not None and sorted(set(expected)) != [p["page"] for p in upload["pages"] if p["is_cover"]]:
        raise SplitEditError("Someone else changed these exams after you opened this page. Reload to see their changes, "
                             "then try again.", 409)
    total = len(upload["pages"])
    if not covers:
        raise SplitEditError("Choose at least one cover page")
    if any(isinstance(n, bool) or not isinstance(n, int) or not 1 <= n <= total for n in covers):
        raise SplitEditError(f"Cover pages must be page numbers from 1 to {total}")
    cover_pages = set(covers)
    is_cover = [n in cover_pages for n in range(1, total + 1)]

    wanted = [(first + 1, last + 1, is_cover[first]) for first, last in cover_ranges(is_cover)]
    in_exams = {page for s in upload["submissions"] for page in range(s["start_page"], s["end_page"] + 1)}
    wanted = [w for w in wanted if any(page in in_exams for page in range(w[0], w[1] + 1))]
    if any(page not in in_exams for first, last, _ in wanted for page in range(first, last + 1)):
        raise SplitEditError("Pages of a removed exam can't be joined to another exam")
    current = {_key(s): s for s in upload["submissions"]}
    removed = [s for s in upload["submissions"] if _key(s) not in set(wanted)]
    added = [key for key in wanted if key not in current]
    if not removed and not added:
        return {"upload": upload, "needs_matching": False}
    check_graded([s["match"]["student_uid"] for s in removed if (s.get("match") or {}).get("state") in RESOLVED])

    source = store.UPLOAD_DIR / assignment_id / f"{upload_id}.pdf"
    folder = store.SUBMISSION_DIR / assignment_id / upload_id
    next_id = max((int(s["id"]) for s in upload["submissions"]), default=0) + 1
    created: dict[tuple, dict] = {}
    try:
        with pymupdf.open(source) as document:
            if len(document) != total:
                raise SplitEditError("The uploaded PDF no longer matches its page list", 409)
            for key in added:
                record = {"id": f"{next_id:03d}", "filename": f"submission_{next_id:03d}.pdf",
                          "start_page": key[0], "end_page": key[1], "starts_with_cover": key[2]}
                next_id += 1
                write_exam(document, folder / record["filename"], key[0] - 1, key[1] - 1)
                created[key] = record
    except BaseException:
        _remove_files(assignment_id, upload_id, list(created.values()))
        raise

    expected = _expected_pages(assignment_id)

    def mutate(db):
        fresh = _find_upload(db, assignment_id, upload_id)
        if [s["id"] for s in fresh["submissions"]] != [s["id"] for s in upload["submissions"]] or fresh.get("matching") == "running":
            raise SplitEditError("The upload changed while this was being applied; try again", 409)
        edits = []
        for page, now in zip(fresh["pages"], is_cover):
            if bool(page["is_cover"]) != now:
                page["is_cover"], page["corrected"] = now, "manual"
                edits.append({"page": page["page"], "change": "promoted" if now else "demoted",
                              "score": page.get("score"), "manual": True})
        submissions = [current.get(key) or created[key] for key in wanted]
        split_check.annotate(submissions, expected)
        fresh["submissions"] = submissions
        detection = fresh.get("detection")
        if detection is not None:
            detection.update(exams=len(submissions), irregular_exams=[s["id"] for s in submissions if s["issue"]],
                             corrections=[*detection.get("corrections", []), *edits])
        # Exams already matched keep their matches; only the new ones are read, so match them if matching had run.
        fresh["matching"], fresh["matching_error"] = ("running" if fresh.get("matching") == "done" else "idle"), None
        return fresh

    try:
        updated = store.update(mutate)
    except BaseException:
        _remove_files(assignment_id, upload_id, list(created.values()))
        raise
    _remove_files(assignment_id, upload_id, removed)
    return {"upload": updated, "needs_matching": updated["matching"] == "running"}
