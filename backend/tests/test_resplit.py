"""Fixing a bad split by hand: re-cutting an upload from a chosen list of cover pages, keeping unchanged exams' matches."""

import shutil
from pathlib import Path

import pytest

from app import resplit, rosters, store
from app.services.pdf_splitter import cover_ranges

SCANS = Path(__file__).resolve().parents[2] / "data" / "samples" / "quiz-1-student-scans.pdf"
# The scans' covers are pages 1, 2, 4, 5 and 6; page 3 belongs to the exam that starts on page 2.
DETECTED = [1, 2, 4, 5, 6]


@pytest.fixture(autouse=True)
def no_uploads():
    store.DB_PATH.unlink(missing_ok=True)
    shutil.rmtree(store.UPLOAD_DIR, ignore_errors=True)
    shutil.rmtree(store.SUBMISSION_DIR, ignore_errors=True)


_snapshot = {}  # splitting and matching the 24 MB scans takes seconds, so it is done once and restored for each test


@pytest.fixture
def upload(staff_client, tmp_path_factory):
    if not _snapshot:
        files = {"file": ("scans.pdf", SCANS.read_bytes(), "application/pdf")}
        assert staff_client.post("/api/assignments/quiz-1/uploads", files=files).status_code == 201
        folder = tmp_path_factory.mktemp("resplit-snapshot")
        shutil.copy(store.DB_PATH, folder / "db.json")
        shutil.copytree(store.UPLOAD_DIR, folder / "uploads")
        shutil.copytree(store.SUBMISSION_DIR, folder / "submissions")
        _snapshot["folder"] = folder
    folder = _snapshot["folder"]
    shutil.copy(folder / "db.json", store.DB_PATH)
    shutil.copytree(folder / "uploads", store.UPLOAD_DIR, dirs_exist_ok=True)
    shutil.copytree(folder / "submissions", store.SUBMISSION_DIR, dirs_exist_ok=True)
    [record] = staff_client.get("/api/assignments/quiz-1").json()["uploads"]
    assert record["status"] == "processed", record["error"]
    return record


def ranges(record):
    return [(s["start_page"], s["end_page"]) for s in record["submissions"]]


def current(staff_client):
    [record] = staff_client.get("/api/assignments/quiz-1").json()["uploads"]
    return record


def url(record, tail=""):
    return f"/api/assignments/quiz-1/uploads/{record['id']}{tail}"


def test_cover_ranges():
    assert cover_ranges([True, False, False, True, False]) == [(0, 2), (3, 4)]
    assert cover_ranges([False, False, True]) == [(0, 1), (2, 2)]  # pages before the first cover are an exam too
    assert cover_ranges([False, False]) == [(0, 1)]
    assert cover_ranges([True, True]) == [(0, 0), (1, 1)]


def test_the_scans_are_split_as_expected(upload):
    assert [p["page"] for p in upload["pages"] if p["is_cover"]] == DETECTED
    assert ranges(upload) == [(1, 1), (2, 3), (4, 4), (5, 5), (6, 6)]


def by_pages(record):
    return {(s["start_page"], s["end_page"]): s for s in record["submissions"]}


def test_splitting_an_exam_keeps_the_others_and_their_matches(staff_client, upload):
    # In these scans the exam on page 4 is matched by its UID, and the exam on page 5 needs a TA to assign it.
    before = by_pages(upload)
    assert before[(4, 4)]["match"]["state"] == "matched"
    taken = {s["match"]["student_uid"] for s in upload["submissions"] if s["match"]["state"] == "matched"}
    student = next(s for s in rosters.students() if s["uid"] not in taken)
    assigned = staff_client.post(url(upload, f"/submissions/{before[(5, 5)]['id']}/assign"), json={"student_uid": student["uid"]})
    assert assigned.json()["match"]["state"] == "assigned"
    before = by_pages(current(staff_client))

    response = staff_client.put(url(upload, "/covers"), json={"covers": [1, 2, 3, 4, 5, 6]})
    assert response.status_code == 200, response.text

    after_record = current(staff_client)
    after = by_pages(after_record)
    assert sorted(after) == [(1, 1), (2, 2), (3, 3), (4, 4), (5, 5), (6, 6)]
    for key in [(1, 1), (4, 4), (5, 5), (6, 6)]:
        assert after[key]["id"] == before[key]["id"], "exams whose pages did not change keep their id"
        assert after[key]["match"] == before[key]["match"], "... and their match, assigned by hand or not"
    assert after[(5, 5)]["match"]["state"] == "assigned" and after[(5, 5)]["match"]["student_uid"] == student["uid"]
    assert {after[(2, 2)]["id"], after[(3, 3)]["id"]}.isdisjoint({s["id"] for s in before.values()}), "changed exams get new ids"
    assert after[(2, 2)]["id"] != after[(3, 3)]["id"]
    assert after_record["matching"] == "done"
    assert all("match" in s for s in after.values()), "new exams were matched in the background"
    for exam in after.values():
        assert staff_client.get(url(after_record, f"/submissions/{exam['id']}/file")).status_code == 200
    assert staff_client.get(url(after_record, f"/submissions/{before[(2, 3)]['id']}/file")).status_code == 404, "replaced exam is gone"
    page3 = after_record["pages"][2]
    assert page3["is_cover"] is True and page3["corrected"] == "manual"


def test_merging_exams_replaces_them_with_one(staff_client, upload):
    response = staff_client.put(url(upload, "/covers"), json={"covers": [1, 5, 6]})
    assert response.status_code == 200, response.text
    after = current(staff_client)
    assert ranges(after) == [(1, 4), (5, 5), (6, 6)]
    merged = after["submissions"][0]
    assert merged["page_count"] == 4 and merged["starts_with_cover"] is True
    assert [s["id"] for s in after["submissions"][1:]] == [upload["submissions"][3]["id"], upload["submissions"][4]["id"]]
    assert after["detection"]["exams"] == 3 and [c["page"] for c in after["detection"]["corrections"]] == [2, 4]


def test_the_same_covers_change_nothing(staff_client, upload):
    response = staff_client.put(url(upload, "/covers"), json={"covers": DETECTED})
    assert response.status_code == 200
    after = current(staff_client)
    assert ranges(after) == ranges(upload)
    assert [s["id"] for s in after["submissions"]] == [s["id"] for s in upload["submissions"]]


def test_an_exam_without_a_cover_can_be_given_one(staff_client, upload):
    assert staff_client.put(url(upload, "/covers"), json={"covers": [2, 4, 5, 6]}).status_code == 200
    after = current(staff_client)
    assert ranges(after) == [(1, 1), (2, 3), (4, 4), (5, 5), (6, 6)]
    assert after["submissions"][0]["starts_with_cover"] is False  # page 1 is no cover now: flagged, never dropped


@pytest.mark.parametrize("covers", [[], [0], [7], [-1], [1, 99]])
def test_bad_cover_pages_are_refused(staff_client, upload, covers):
    assert staff_client.put(url(upload, "/covers"), json={"covers": covers}).status_code == 422
    assert ranges(current(staff_client)) == ranges(upload)


def test_cover_pages_must_be_integers(staff_client, upload):
    assert staff_client.put(url(upload, "/covers"), json={"covers": ["a"]}).status_code == 422
    assert staff_client.put(url(upload, "/covers"), json={"covers": [True]}).status_code == 422


def test_unknown_upload_is_404(staff_client):
    assert staff_client.put("/api/assignments/quiz-1/uploads/nope/covers", json={"covers": [1]}).status_code == 404


def test_an_upload_still_processing_cannot_be_changed(staff_client, upload):
    store.update(lambda db: store.entry(db, "quiz-1")["uploads"][0].update(status="processing"))
    assert staff_client.put(url(upload, "/covers"), json={"covers": [1]}).status_code == 409


def test_a_graded_students_exam_is_never_replaced(staff_client, upload):
    before = current(staff_client)
    matched = by_pages(before)[(4, 4)]["match"]["student_uid"]

    def graded(uids):
        assert uids == [matched]
        raise RuntimeError("graded")

    with pytest.raises(RuntimeError):  # merging pages 2-4 replaces the exam matched to this student
        resplit.edit_covers("quiz-1", upload["id"], [1, 2, 5, 6], graded)
    assert current(staff_client) == before
    folder = store.SUBMISSION_DIR / "quiz-1" / upload["id"]
    assert sorted(p.name for p in folder.glob("submission_*.pdf")) == sorted(s["filename"] for s in before["submissions"])


def test_students_whose_exams_are_unchanged_are_not_asked_about(staff_client, upload):
    seen = []
    resplit.edit_covers("quiz-1", upload["id"], [1, 2, 3, 4, 5, 6], seen.append)  # only the exam on pages 2-3 changes
    assert seen == [[]]


def test_page_images(staff_client, upload):
    response = staff_client.get(url(upload, "/pages/2/image"))
    assert response.status_code == 200 and response.headers["content-type"] == "image/png"
    assert response.content.startswith(b"\x89PNG")
    small = staff_client.get(url(upload, "/pages/2/image?width=100")).content
    big = staff_client.get(url(upload, "/pages/2/image?width=600")).content
    assert len(big) > len(small)
    assert staff_client.get(url(upload, "/pages/7/image")).status_code == 404
    assert staff_client.get(url(upload, "/pages/0/image")).status_code == 404
    assert staff_client.get("/api/assignments/quiz-1/uploads/nope/pages/1/image").status_code == 404
