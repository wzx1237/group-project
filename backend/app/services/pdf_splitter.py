"""Split one PDF into several by cover pages, copying pages without re-rendering them."""

from pathlib import Path

import pymupdf


def cover_ranges(is_cover: list[bool]) -> list[tuple[int, int]]:
    """The (first, last) page index, 0-based and inclusive, of each exam. A new exam starts at every cover page.
    Pages before the first cover (or all pages, if there is no cover) form their own exam, so no page is dropped."""
    starts = [i for i, cover in enumerate(is_cover) if cover]
    if not starts or starts[0] != 0:
        starts.insert(0, 0)
    ends = [s - 1 for s in starts[1:]] + [len(is_cover) - 1]
    return list(zip(starts, ends))


def write_exam(document: pymupdf.Document, path: str | Path, first: int, last: int) -> None:
    """Save pages first..last (0-based, inclusive) of an open document as their own PDF."""
    with pymupdf.open() as piece:
        piece.insert_pdf(document, from_page=first, to_page=last)
        piece.save(path)


def split_by_covers(source: str | Path, is_cover: list[bool], out_dir: str | Path) -> list[dict]:
    """Write one PDF per exam into out_dir and return a record for each.

    A new PDF starts at every cover page. Pages before the first cover (or all pages,
    if there is no cover) form their own PDF with starts_with_cover=False, so no page
    is ever dropped. Page numbers are 1-based and inclusive.
    """
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    records = []
    with pymupdf.open(source) as document:
        if len(document) != len(is_cover):
            raise ValueError("Page count does not match the cover detection results")
        for number, (first, last) in enumerate(cover_ranges(is_cover), start=1):
            filename = f"submission_{number:03d}.pdf"
            write_exam(document, out_dir / filename, first, last)
            records.append({
                "id": f"{number:03d}",
                "filename": filename,
                "start_page": first + 1,
                "end_page": last + 1,
                "starts_with_cover": is_cover[first],
            })
    return records
