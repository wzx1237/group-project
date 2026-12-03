"""Page-count checks on a split: repairing covers the page count contradicts, flagging irregular exams."""

from app.services import split_check


def pages_with(scores: dict[int, float], total: int, threshold: float = 0.55) -> list[dict]:
    """Detector output for `total` pages: 1-based page -> score for the listed pages, 0 for the rest."""
    return [{"page": n, "score": scores.get(n, 0.0), "is_cover": scores.get(n, 0.0) >= threshold} for n in range(1, total + 1)]


def covers(pages: list[dict]) -> list[int]:
    return [p["page"] for p in pages if p["is_cover"]]


def test_a_regular_split_is_left_alone():
    pages = pages_with({1: 0.95, 4: 0.9, 7: 0.92}, 9)
    assert split_check.repair_covers(pages, 3) == []
    assert covers(pages) == [1, 4, 7]


def test_a_missed_cover_where_the_page_count_says_it_starts_is_promoted():
    pages = pages_with({1: 0.95, 4: 0.41, 7: 0.92}, 9)  # page 4 shifted badly; 3 pages per exam
    changes = split_check.repair_covers(pages, 3)
    assert covers(pages) == [1, 4, 7]
    assert changes == [{"page": 4, "change": "promoted", "score": 0.41}]
    assert pages[3]["corrected"] == "promoted"


def test_a_page_that_looks_nothing_like_a_cover_is_never_promoted():
    pages = pages_with({1: 0.95, 4: 0.12, 7: 0.92}, 9)
    assert split_check.repair_covers(pages, 3) == []
    assert covers(pages) == [1, 7]


def test_promotion_chains_through_consecutive_misses():
    pages = pages_with({1: 0.95, 4: 0.4, 7: 0.35, 10: 0.9}, 12)
    split_check.repair_covers(pages, 3)
    assert covers(pages) == [1, 4, 7, 10]


def test_a_false_cover_inside_an_exam_is_demoted_when_the_count_then_adds_up():
    pages = pages_with({1: 0.95, 3: 0.6, 4: 0.9}, 6)  # page 3 scored just over; exam 1 would be 2 pages, exam 2 two
    changes = split_check.repair_covers(pages, 3)
    assert covers(pages) == [1, 4]
    assert changes[0]["change"] == "demoted"


def test_a_confident_cover_is_never_demoted():
    pages = pages_with({1: 0.95, 3: 0.92, 4: 0.9}, 6)
    assert split_check.repair_covers(pages, 3) == []
    assert covers(pages) == [1, 3, 4]


def test_a_short_exam_is_not_made_regular_by_guessing():
    pages = pages_with({1: 0.95, 3: 0.9, 6: 0.9}, 8)  # exam 1 really has only 2 pages
    assert split_check.repair_covers(pages, 3) == []
    assert covers(pages) == [1, 3, 6]


def test_without_a_page_count_nothing_is_repaired():
    pages = pages_with({1: 0.95, 4: 0.41}, 6)
    assert split_check.repair_covers(pages, None) == []
    assert covers(pages) == [1]


def test_qr_style_pages_without_scores_are_handled():
    pages = [{"page": n, "marker": None, "is_cover": n in (1, 4)} for n in range(1, 7)]
    assert split_check.repair_covers(pages, 3) == []


def record(start, end, cover=True):
    return {"id": f"{start:03d}", "start_page": start, "end_page": end, "starts_with_cover": cover}


def test_annotate_flags_short_and_long_exams():
    records = [record(1, 3), record(4, 5), record(6, 11)]
    split_check.annotate(records, 3)
    assert [r["issue"] for r in records] == [None, "short", "long"]
    assert [r["page_count"] for r in records] == [3, 2, 6]
    assert all(r["expected_pages"] == 3 for r in records)


def test_annotate_without_a_page_count_flags_nothing():
    records = [record(1, 2)]
    split_check.annotate(records, None)
    assert records[0]["issue"] is None


def test_summary_reports_how_clearly_covers_stand_out():
    pages = pages_with({1: 0.95, 4: 0.41, 7: 0.92, 8: 0.2}, 9)
    changes = split_check.repair_covers(pages, 3)
    records = [record(1, 3), record(4, 6), record(7, 9)]
    split_check.annotate(records, 3)
    summary = split_check.summary(pages, records, 0.55, 3, changes)
    assert summary["lowest_cover_score"] == 0.41 and summary["highest_other_score"] == 0.2
    assert summary["exams"] == 3 and summary["corrections"] == changes and summary["irregular_exams"] == []
