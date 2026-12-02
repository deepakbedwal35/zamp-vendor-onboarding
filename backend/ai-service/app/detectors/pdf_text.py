"""PDF text extraction with hidden-text detection. Plain code, no AI.

Hidden text is detected here, not by the model, so the defence does not depend on the
model that is being attacked. Hidden spans are removed from the text the model sees and
reported separately.
"""

from dataclasses import dataclass, field

import pymupdf

TINY_FONT_PT = 4.0
NEAR_WHITE = 0xF0  # every RGB channel at or above this counts as white
MAX_SNIPPETS = 5
MAX_SNIPPET_CHARS = 300
#: PyMuPDF render mode 3 is "invisible": drawn but never shown. A legitimate use is
#: the OCR layer under a scan, so it is only suspicious alongside real visible text.
RENDER_MODE_INVISIBLE = 3


class InvalidPdf(ValueError):
    pass


@dataclass
class PdfText:
    #: The visible text, with a "=== page N ===" marker before each page, so the model
    #: can cite the page a value came from and that citation can be checked.
    visible_text: str
    is_scanned: bool
    page_count: int = 0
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
    if span.get("char_flags", 0) and span.get("render_mode", 0) == RENDER_MODE_INVISIBLE:
        reasons.append("rendered_invisible")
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
    page_count = 0
    with doc:
        for page_index, page in enumerate(doc, start=1):
            page_count = page_index
            visible_lines.append(f"=== page {page_index} ===")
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

    order = ["white_text", "tiny_font", "off_page", "rendered_invisible"]
    return PdfText(
        visible_text="\n".join(visible_lines),
        is_scanned=not any_text,
        page_count=page_count,
        hidden_reasons=[r for r in order if r in reasons],
        hidden_snippets=snippets,
    )


def snippet_is_real(snippet: str | None, source_text: str) -> bool:
    """Did this snippet actually appear on the page?

    The model is asked to quote the text a value came from. A quote it invented is
    worse than no quote at all, because it looks like evidence, so every citation is
    checked against the real text before it is passed on. Whitespace is normalised,
    since the model may reflow a line.
    """
    if not snippet or not snippet.strip():
        return False
    normalise = lambda s: " ".join(s.split()).casefold()
    return normalise(snippet) in normalise(source_text)
