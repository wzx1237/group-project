"""Cover detection from a blank exam's first page: the template it produces (anchors spread over the page, including
the ID panel) and how well scans that are shifted, scaled, rotated or cropped are told from inner pages."""

import cv2
import numpy as np
import pymupdf
import pytest

from app import cover_templates
from app.services.cover_detector import CoverDetector, render_page

THRESHOLD = 0.55
LOREM = "Lorem ipsum dolor sit amet, consectetur adipiscing elit. " * 40


def cover_pdf() -> bytes:
    """A cover like a course's exam: a printed ID panel (name rule, nine UID boxes, TA row) top right, instructions,
    and a score table at the bottom right, followed by two inner pages. US Letter, drawn in points."""
    document = pymupdf.open()
    page = document.new_page(width=612, height=792)
    page.draw_rect(pymupdf.Rect(254, 39, 573, 154), width=0.8)                     # ID panel border
    page.insert_text((260, 70), "Name (legibly):", fontsize=11)
    page.draw_line((355, 70), (566, 70), width=0.8)
    page.insert_text((260, 91), "University ID#:", fontsize=11)
    for i in range(10):                                                              # nine UID boxes
        x = 368 + i * 21.6
        page.draw_line((x, 73.5), (x, 98), width=0.8)
    page.draw_line((368, 73.5), (563, 73.5), width=0.8)
    page.draw_line((368, 98), (563, 98), width=0.8)
    page.insert_text((260, 123), "TA first name:", fontsize=11)
    page.insert_text((40, 180), "CMSC 132      Exam #2      Fall 2026", fontsize=17)
    page.insert_textbox(pymupdf.Rect(40, 200, 572, 500), LOREM, fontsize=11)
    page.draw_line((67, 545), (573, 545), width=0.8)                                 # pledge lines
    page.draw_line((67, 571), (573, 571), width=0.8)
    xs = [302, 345, 387, 430, 473, 515, 586]                                         # score table
    for y in (708, 736, 779):
        page.draw_line((302, y), (586, y), width=0.8)
    for x in xs:
        page.draw_line((x, 708), (x, 779), width=0.8)
    for number in (2, 3):                                                            # inner pages: text, no panel
        inner = document.new_page(width=612, height=792)
        inner.insert_text((50, 60), f"Problem {number}", fontsize=14)
        inner.insert_textbox(pymupdf.Rect(50, 90, 560, 640), LOREM, fontsize=11)
        inner.draw_line((50, 700), (560, 700), width=0.8)
    return document.tobytes()


@pytest.fixture(scope="module")
def blank():
    return cover_pdf()


@pytest.fixture(scope="module")
def plan(blank):
    return cover_templates.analyze_blank_exam(blank, "full_page", None)


@pytest.fixture(scope="module")
def cover(blank):
    return render_page(pymupdf.open(stream=blank, filetype="pdf")[0])


@pytest.fixture(scope="module")
def detector(cover, plan):
    return CoverDetector(cover, [tuple(a["rect"]) for a in plan["anchors"]], THRESHOLD, lines=True)


def distort(image, angle=0.0, dx=0.0, dy=0.0, scale=1.0):
    """The scan of the page as a feeder might have placed it: rotated, scaled, shifted (fractions of the page)."""
    h, w = image.shape
    matrix = cv2.getRotationMatrix2D((w / 2, h / 2), angle, scale)
    matrix[0, 2] += dx * w
    matrix[1, 2] += dy * h
    return cv2.warpAffine(image, matrix, (w, h), borderValue=255)


def test_template_has_the_id_panel_as_an_anchor_and_a_second_one_elsewhere(plan):
    names = [a["name"] for a in plan["anchors"]]
    assert "id_panel" in names and len(names) >= 2
    centres = [(a["rect"][1] + a["rect"][3]) / 2 for a in plan["anchors"]]
    assert max(centres) - min(centres) > 0.3, "anchors should not all sit in one part of the page"


def test_template_records_the_blank_exams_page_count(plan):
    assert plan["pages"] == 3


@pytest.mark.parametrize("kind, scan", [
    ("clean", {}),
    ("rotated 3 degrees", {"angle": 3}),
    ("rotated -3 degrees", {"angle": -3}),
    ("shifted down 5%", {"dy": 0.05}),
    ("shifted up 5%", {"dy": -0.05}),
    ("shifted right 8%", {"dx": 0.08}),
    ("shifted left 8%", {"dx": -0.08}),
    ("scaled down 8%", {"scale": 0.92}),
    ("scaled up 8%", {"scale": 1.08}),
    ("shifted, rotated and scaled", {"angle": 2, "dx": 0.03, "dy": 0.04, "scale": 1.04}),
])
def test_a_distorted_scan_of_the_cover_is_still_a_cover(detector, cover, kind, scan):
    assert detector.score(distort(cover, **scan)) >= THRESHOLD, kind


def test_the_cover_is_recognised_in_spite_of_handwriting(detector, cover):
    scan = cover.copy()
    rng = np.random.default_rng(1)
    for _ in range(25):  # scribbles over the ID panel
        x, y = int(rng.integers(500, 1100)), int(rng.integers(90, 290))
        cv2.polylines(scan, [np.array([[x, y], [x + 25, y + 12], [x + 45, y - 8], [x + 70, y + 10]])], False, 0, 3)
    assert detector.score(scan) >= THRESHOLD


def test_inner_pages_and_blank_pages_are_not_covers(detector, blank):
    document = pymupdf.open(stream=blank, filetype="pdf")
    for index in (1, 2):
        assert detector.score(render_page(document[index])) < THRESHOLD
    assert detector.score(np.full((1553, 1200), 255, np.uint8)) < THRESHOLD


def test_an_unrelated_page_with_a_table_is_not_a_cover(detector):
    document = pymupdf.open()
    page = document.new_page(width=612, height=792)
    page.insert_textbox(pymupdf.Rect(50, 60, 560, 600), LOREM, fontsize=11)
    for y in (650, 700, 750):
        page.draw_line((100, y), (500, y), width=0.8)
    for x in (100, 200, 300, 400, 500):
        page.draw_line((x, 650), (x, 750), width=0.8)
    assert detector.score(render_page(page)) < THRESHOLD


def test_detect_pdf_scores_every_page_in_order(detector, blank, tmp_path):
    stack = pymupdf.open()
    for _ in range(2):
        stack.insert_pdf(pymupdf.open(stream=blank, filetype="pdf"))
    path = tmp_path / "stack.pdf"
    stack.save(path)
    pages = detector.detect_pdf(path)
    assert [p["page"] for p in pages] == [1, 2, 3, 4, 5, 6]
    assert [p["is_cover"] for p in pages] == [True, False, False, True, False, False]
