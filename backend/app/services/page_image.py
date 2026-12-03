"""A page of a PDF as a PNG, for showing which page is which when a split has to be fixed by hand."""

from pathlib import Path

import pymupdf

MIN_WIDTH, MAX_WIDTH = 80, 1200


def render_png(path: str | Path, page: int, width: int = 240) -> bytes | None:
    """PNG of the 1-based page at the given width in pixels (kept between MIN_WIDTH and MAX_WIDTH);
    None when the PDF has no such page."""
    width = max(MIN_WIDTH, min(width, MAX_WIDTH))
    with pymupdf.open(path) as document:
        if not 1 <= page <= len(document):
            return None
        zoom = width / document[page - 1].rect.width
        return document[page - 1].get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), alpha=False).tobytes("png")
