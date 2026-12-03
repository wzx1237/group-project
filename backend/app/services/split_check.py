"""Check a split of scanned exams against the exam's page count, and repair borderline cover detections.

Standalone (no OpenCV or PDF dependency): works on the per-page results of a cover detector,
[{"page": 1-based, "score": float, "is_cover": bool}], and on the records split_by_covers returns.
An exam of N pages starts a new exam every N pages, which says where a cover that scored just under the
threshold must be, and where a page that scored just over it (a false cover) can't be.
"""

PROMOTE_MIN = 0.30  # a page this similar to the cover, where the next exam must start, is taken as its cover
DEMOTE_MAX = 0.80   # a cover scoring above this is never given up, whatever the page count says


def repair_covers(pages: list[dict], expected: int | None) -> list[dict]:
    """Fix covers the page count contradicts, in place, and return what was changed:
    [{"page", "change": "promoted" | "demoted", "score"}]. Every change needs the page count to agree exactly,
    so an exam that is really short or long is left alone (and flagged by annotate).

    promoted: no cover was found where the previous exam ends (expected pages after its cover), but that page
        is at least PROMOTE_MIN like the cover, and the pages up to the next cover (or the end) make whole exams.
    demoted: a cover that scored below DEMOTE_MAX comes before the expected length, and the exam is exactly the
        expected length if it is not counted as a cover.
    """
    changes = []
    if not expected or expected < 2:
        return changes

    def next_cover(after: int) -> int | None:
        return next((i for i in range(after + 1, len(pages)) if pages[i]["is_cover"]), None)

    def change(index: int, kind: str) -> None:
        pages[index]["is_cover"] = kind == "promoted"
        pages[index]["corrected"] = kind
        changes.append({"page": pages[index]["page"], "change": kind, "score": pages[index].get("score", 0.0)})

    current = next_cover(-1)
    while current is not None:
        following, due = next_cover(current), current + expected
        if following is None or following > due:
            whole = ((len(pages) if following is None else following) - current) % expected == 0
            if whole and due < len(pages) and pages[due].get("score", 0.0) >= PROMOTE_MIN:
                change(due, "promoted")
                current = due
                continue
        elif following < due and pages[following].get("score", 0.0) < DEMOTE_MAX and next_cover(following) == due:
            change(following, "demoted")
            continue  # the same exam again: its next cover is now the one at `due`
        current = following
    return changes


def annotate(submissions: list[dict], expected: int | None) -> None:
    """Add to each split record page_count, expected_pages and issue: "short" or "long" when its page count is not
    the expected one (a page missing, or pages of another exam attached), else None."""
    for record in submissions:
        count = record["end_page"] - record["start_page"] + 1
        record["page_count"] = count
        record["expected_pages"] = expected
        record["issue"] = None if not expected or count == expected else ("short" if count < expected else "long")


def summary(pages: list[dict], submissions: list[dict], threshold: float, expected: int | None, changes: list[dict]) -> dict:
    """What a person needs to judge a detection run: how clearly covers were told from other pages, what was
    repaired, and which exams don't have the expected page count."""
    scored = [p for p in pages if "score" in p]
    covers = [p["score"] for p in scored if p["is_cover"]]
    others = [p["score"] for p in scored if not p["is_cover"]]
    return {
        "threshold": threshold,
        "expected_pages": expected,
        "pages": len(pages),
        "exams": len(submissions),
        "lowest_cover_score": min(covers, default=None),
        "highest_other_score": max(others, default=None),
        "corrections": changes,
        "irregular_exams": [s["id"] for s in submissions if s.get("issue")],
    }
