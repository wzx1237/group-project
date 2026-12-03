"""Find cover pages by matching printed regions against a reference cover page.

Standalone: depends only on OpenCV, NumPy and PyMuPDF (no web framework, no OCR).
The reference page (a PNG next to the template) and the regions to compare come
from a small JSON template, see data/templates/quiz-1.json.
"""

import json
from pathlib import Path

import cv2
import numpy as np
import pymupdf

from app.services.line_map import line_features

RENDER_WIDTH = 1200
COARSE_WIDTH = 400    # pages are first matched at this width, which is cheap enough to try every scale and angle
SEARCH_MARGIN = 0.10  # extra search area around each region, as a fraction of the page: scans of a stack shift by this much
SCALES = (0.90, 0.94, 0.97, 1.0, 1.03, 1.06, 1.10)
ANGLES = (-3.0, -1.5, 0.0, 1.5, 3.0)
COARSE_REJECT = 0.30  # a page that scores below this at coarse width is no cover; it is not matched at full width
REFINE_ANGLES = (-0.75, 0.0, 0.75)  # full-width matching tries these offsets (degrees) around the coarse best angle
REFINE_SCALES = (0.985, 1.0, 1.015)  # ... and these factors around the coarse best scale


def render_page(page: pymupdf.Page, width: int = RENDER_WIDTH) -> np.ndarray:
    """Render a page to grayscale at a fixed width, whatever the scan DPI."""
    zoom = width / page.rect.width
    pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), colorspace=pymupdf.csGRAY, alpha=False)
    return np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width).copy()


def _ink(image: np.ndarray) -> np.ndarray:
    """Dark marks only: subtract the image from its blurred background to drop shadows."""
    gray = image.astype(np.float32)
    return np.maximum(cv2.GaussianBlur(gray, (0, 0), 7) - gray, 0)


def _shrink(features: np.ndarray, width: int) -> np.ndarray:
    """A feature image at a smaller width. Features are found at full width, where thin printed lines are still
    sharp, and only then shrunk: finding them in a small image loses faint lines."""
    if width == features.shape[1]:
        return features
    return cv2.resize(features, (width, round(features.shape[0] * width / features.shape[1])), interpolation=cv2.INTER_AREA)


def _resize(image: np.ndarray, width: int = RENDER_WIDTH) -> np.ndarray:
    return cv2.resize(image, (width, round(image.shape[0] * width / image.shape[1])), interpolation=cv2.INTER_AREA)


class CoverDetector:
    def __init__(self, reference: np.ndarray, regions: list[tuple[float, float, float, float]],
                 threshold: float = 0.55, lines: bool = False):
        """regions are (x0, y0, x1, y1) fractions of the page holding printed, non-handwritten content.
        lines=True compares only the long printed lines (template version 2), so handwriting inside a region
        doesn't lower the score; otherwise all dark marks are compared.

        A page's score is its worst region's match: every region must be found."""
        self.threshold = threshold
        self.regions = regions
        self._features = line_features if lines else _ink
        self.templates = self._crops(reference, RENDER_WIDTH)
        self._coarse_templates = self._crops(reference, COARSE_WIDTH)

    def _crops(self, reference: np.ndarray, width: int) -> list[np.ndarray]:
        ink = _shrink(self._features(_resize(reference)), width)
        height, wide = ink.shape
        crops = [ink[int(y0 * height):int(y1 * height), int(x0 * wide):int(x1 * wide)] for x0, y0, x1, y1 in self.regions]
        if any(t.size == 0 or float(t.std()) < 1 for t in crops):
            raise ValueError("Reference page has no printed detail in a template region")
        return crops

    @classmethod
    def from_template(cls, path: str | Path, threshold: float = 0.55) -> "CoverDetector":
        path = Path(path)
        spec = json.loads(path.read_text())
        if "reference_image" in spec:
            reference = cv2.imread(str(path.parent / spec["reference_image"]), cv2.IMREAD_GRAYSCALE)
            if reference is None:
                raise FileNotFoundError(f"Reference image not found: {spec['reference_image']}")
        else:
            with pymupdf.open(path.parent / spec["reference_pdf"]) as document:
                reference = render_page(document[spec["reference_page_index"]])
        return cls(reference, [tuple(a["rect"]) for a in spec["anchors"]], threshold, lines=spec.get("version", 1) >= 2)

    def _best(self, image: np.ndarray, templates: list[np.ndarray], angles, scales,
              width: int = RENDER_WIDTH) -> tuple[float, float, float]:
        """(best score, its angle, its scale) over the angles and scales. image is grayscale at RENDER_WIDTH;
        the templates, and so the matching, are at width."""
        full_height, full_width = image.shape
        best = (-1.0, 0.0, 1.0)
        for angle in angles:
            rotation = cv2.getRotationMatrix2D((full_width / 2, full_height / 2), angle, 1)
            ink = _shrink(self._features(cv2.warpAffine(image, rotation, (full_width, full_height), borderValue=255)), width)
            height, wide = ink.shape
            # Search outside the page too (blank): a scan that shifts or crops the page can push part of a region off
            # its edge, and that region should still match by what remains of it.
            pad = int(SEARCH_MARGIN * max(height, wide)) + 1
            padded = cv2.copyMakeBorder(ink, pad, pad, pad, pad, cv2.BORDER_CONSTANT, value=0)
            for scale in scales:
                matches = []
                for (x0, y0, x1, y1), template in zip(self.regions, templates):
                    left, right = int((x0 - SEARCH_MARGIN) * wide) + pad, int((x1 + SEARCH_MARGIN) * wide) + pad
                    top, bottom = int((y0 - SEARCH_MARGIN) * height) + pad, int((y1 + SEARCH_MARGIN) * height) + pad
                    search = padded[top:bottom, left:right]
                    scaled = cv2.resize(template, None, fx=scale, fy=scale)
                    if scaled.shape[0] > search.shape[0] or scaled.shape[1] > search.shape[1]:
                        break  # this scale doesn't fit the page at all; not a candidate
                    matches.append(float(cv2.matchTemplate(search, scaled, cv2.TM_CCOEFF_NORMED).max()))
                else:
                    score = min(matches)
                    if score > best[0]:
                        best = (score, angle, scale)
        return best

    def score(self, image: np.ndarray) -> float:
        """Visual similarity to the reference cover (about 0 to 1), whatever the scan's shift, scale and slight
        rotation. Every region must match. Found at coarse width over all scales and angles, then
        refined at full width around the best one; clear non-covers stop after the coarse step."""
        image = _resize(image)
        coarse, angle, scale = self._best(image, self._coarse_templates, ANGLES, SCALES, COARSE_WIDTH)
        if coarse < COARSE_REJECT:
            return coarse
        fine, _, _ = self._best(image, self.templates,
                                [angle + d for d in REFINE_ANGLES], [scale * f for f in REFINE_SCALES])
        return fine

    def detect_pdf(self, path: str | Path) -> list[dict]:
        """One entry per page, in order: {"page": 1-based number, "score": float, "is_cover": bool}."""
        pages = []
        with pymupdf.open(path) as document:
            for index, page in enumerate(document):
                score = self.score(render_page(page))
                pages.append({"page": index + 1, "score": round(score, 3), "is_cover": score >= self.threshold})
        return pages
