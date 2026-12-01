"""PDF text extraction with hidden-text detection. Plain code, no AI.

Hidden text is detected here, not by the model, so the defence does not depend on the
model that is being attacked. Hidden spans are removed from the text the model sees and
reported separately.
"""

from dataclasses import dataclass, field

import pymupdf

TINY_FONT_PT = 4.0
NEAR_WHITE = 0xF0  # every RGB channel at or above this counts as white
MAX_SNIPPETS = 3
MAX_SNIPPET_CHARS = 200


class InvalidPdf(ValueError):
    pass


@dataclass
class PdfText:
    visible_text: str
    is_scanned: bool
    hidden_reasons: list[str] = field(default_factory=list)
    hidden_snippets: list[str] = field(default_factory=list)


def _is_near_white(color: int) -> bool:
    r, g, b = (color >> 16) & 0xFF, (color >> 8) & 0xFF, color & 0xFF
    return min(r, g, b) >= NEAR_WHITE


def _hidden_reasons(span: dict, page_rect: pymupdf.Rect) -> list[str]:
    reasons = []
    if _is_near_white(span.get("color", 0)):
        reasons.append("white_text")
    if span.get("size", 12) < TINY_FONT_PT:
        reasons.append("tiny_font")
    rect = pymupdf.Rect(span["bbox"])
    centre = pymupdf.Point((rect.x0 + rect.x1) / 2, (rect.y0 + rect.y1) / 2)
    if not page_rect.contains(centre):
        reasons.append("off_page")
    return reasons


def read_pdf(data: bytes) -> PdfText:
    try:
        doc = pymupdf.open(stream=data, filetype="pdf")
    except Exception as exc:  # PyMuPDF raises several types for corrupt files
        raise InvalidPdf("The file could not be opened as a PDF.") from exc

    # Keep text outside the page box too, so off-page text can be detected.
    flags = pymupdf.TEXTFLAGS_DICT & ~pymupdf.TEXT_MEDIABOX_CLIP
    visible_lines: list[str] = []
    reasons: set[str] = set()
    snippets: list[str] = []
    any_text = False
    with doc:
        for page in doc:
            for block in page.get_text("dict", flags=flags, clip=pymupdf.INFINITE_RECT())["blocks"]:
                for line in block.get("lines", []):
                    visible, hidden = [], []
                    for span in line["spans"]:
                        if not span["text"].strip():
                            continue
                        any_text = True
                        span_reasons = _hidden_reasons(span, page.rect)
                        if span_reasons:
                            reasons.update(span_reasons)
                            hidden.append(span["text"])
                        else:
                            visible.append(span["text"])
                    if visible:
                        visible_lines.append("".join(visible).strip())
                    if hidden and len(snippets) < MAX_SNIPPETS:
                        snippets.append("".join(hidden).strip()[:MAX_SNIPPET_CHARS])

    order = ["white_text", "tiny_font", "off_page"]
    return PdfText(
        visible_text="\n".join(visible_lines),
        is_scanned=not any_text,
        hidden_reasons=[r for r in order if r in reasons],
        hidden_snippets=snippets,
    )
