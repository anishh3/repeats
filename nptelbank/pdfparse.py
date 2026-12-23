"""Read an NPTEL assignment page that was printed to PDF.

Both sources use this reader: NPTEL's own archived printouts and a student's
"print to PDF" of the same page. It works from text positions rather than
text order, because the page has a sidebar and the question column is the
only part that matters.

Layout facts it relies on (checked on real archive PDFs):
  * each question starts on a row that also carries a "N point(s)" label;
  * the stem is at one indent, options are indented further;
  * "Accepted Answers:" and the answer lines sit at the page's left text margin.
"""
from __future__ import annotations

import hashlib
import io
import logging
import re
from dataclasses import dataclass, field

import pypdf
from PIL import Image
from pypdf._cmap import build_char_map

# pypdf logs a warning for every tiny masked bullet image on these pages.
logging.getLogger("pypdf").setLevel(logging.ERROR)

POINTS = re.compile(r"^\d+(\.\d+)?\s+points?$", re.I)
FEEDBACK = re.compile(r"^(No, the answer is incorrect|Yes, the answer is correct|Partially correct|Score:)", re.I)
ANCHOR = re.compile(r"^Accepted Answers?:?", re.I)
MIN_IMAGE_PX = 24


_NARROW = set("iljtf.,:;!'|()[]{} \u2019\u201c\u201d\"")
_WIDE = set("mwMW@")


def _width(text: str, fs: float) -> float:
    return sum(0.28 if c in _NARROW else 0.85 if c in _WIDE else 0.55 for c in text) * fs


def join_frags(frags: list, fs: float) -> str:
    """Join positioned text pieces, adding a space only where there is a visible gap.

    Some pages print italic answer text one letter per piece, with the spaces
    as pieces of their own, so joining with a blank would split every word.
    """
    out = ""
    prev_end = None
    for x, t in frags:
        if prev_end is not None and x - prev_end > 0.3 * fs and not out.endswith(" ") and not t.startswith(" "):
            out += " "
        out += t
        prev_end = x + _width(t, fs)
    return re.sub(r"\s+", " ", out).strip()


@dataclass
class Row:
    page: int
    y: float
    fs: float
    frags: list  # (x, text), sorted by x
    has_points: bool = False

    @property
    def x(self) -> float:
        return self.frags[0][0]

    @property
    def text(self) -> str:
        return join_frags(self.frags, self.fs)


@dataclass
class RawQuestion:
    number: int
    stem: list = field(default_factory=list)          # one printed line each
    option_rows: list = field(default_factory=list)  # (y, text)
    answer_rows: list = field(default_factory=list)  # (y, text)
    images: list = field(default_factory=list)       # (pixel hash, RGB image) in the stem
    option_images: int = 0
    stem_x: float | None = None


@dataclass
class ParsedPage:
    heading: str
    course_title: str
    week: int | None
    due: str | None          # "YYYY-MM-DD HH:MM", IST
    urls: list
    questions: list
    problems: list           # (question number or None, reason)


def pixel_hash(img: Image.Image) -> str:
    rgb = img.convert("RGB")
    return hashlib.sha256(repr(rgb.size).encode() + rgb.tobytes()).hexdigest()[:16]


def to_rgb(img: Image.Image) -> Image.Image:
    if img.mode in ("RGBA", "LA", "P"):
        rgba = img.convert("RGBA")
        bg = Image.new("RGBA", rgba.size, (255, 255, 255, 255))
        return Image.alpha_composite(bg, rgba).convert("RGB")
    return img.convert("RGB")


def _space_width(font, code: int) -> float:
    """Advance of one glyph of a PDF font, per unit of font size."""
    if font["/Subtype"] == "/Type0":
        font = font["/DescendantFonts"][0].get_object()
        widths = list(font.get("/W", []))
        i = 0
        while i < len(widths):
            # Either "first [w1 w2 ...]" or "first last w".
            first, second = widths[i], widths[i + 1].get_object()
            if isinstance(second, list):
                if first <= code < first + len(second):
                    return float(second[code - first]) / 1000
                i += 2
            else:
                if first <= code <= second:
                    return float(widths[i + 2]) / 1000
                i += 3
        return float(font.get("/DW", 1000)) / 1000
    return float(font["/Widths"][code - font["/FirstChar"]]) / 1000


def _printed_lines(page) -> list:
    """The page's printed lines, top to bottom, as (left to right) glyph runs (x, text, space width).

    x is where the first visible character of a run starts. The text visitor
    reports stale positions, so this can only be read from the drawing operators.
    """
    fonts: dict = {}
    name, size = None, 0.0
    lines: dict[float, list] = {}

    def on_op(op, args, cm, tm):
        nonlocal name, size
        if op == b"Tf":
            name, size = str(args[0]), float(args[1])
            return
        if op not in (b"Tj", b"TJ"):
            return
        if name not in fonts:
            _, _, encoding, to_unicode, font = build_char_map(name, 200.0, page)
            fonts[name] = encoding, to_unicode, font
        encoding, to_unicode, font = fonts[name]
        text, space = "", None
        for part in args[0] if op == b"TJ" else [args[0]]:
            if not isinstance(part, (str, bytes)):
                continue
            raw = part.get_original_bytes() if isinstance(part, str) else part
            if isinstance(encoding, str):
                chars = raw.decode(encoding, "replace")
            else:
                chars = "".join(encoding.get(b, chr(b)) for b in raw)
            for c in chars:
                out = to_unicode.get(c, c)
                if space is None and out.isspace():
                    space = ord(c)
                text += out
        if not text.strip():
            return
        a, b, c, d, e, f = cm
        x, y = tm[4] * a + tm[5] * c + e, tm[4] * b + tm[5] * d + f
        scale = size * tm[0] * a
        lead = len(text) - len(text.lstrip())
        if lead:
            x += lead * _space_width(font, space) * scale
        key = next((k for k in lines if abs(k - y) < 4.5), y)
        lines.setdefault(key, []).append((x, text, (font, scale)))

    page.extract_text(visitor_operand_before=on_op)
    out = []
    for y in sorted(lines, reverse=True):
        out.append([(x, t, f) for x, t, f in sorted(lines[y], key=lambda g: g[0])])
    return out


def _font_space(font, scale: float) -> float | None:
    """Width of the space character in a font, in page units; None when the font maps none."""
    cmap = font.get("/ToUnicode")
    if cmap is None:
        return _space_width(font, 32) * scale
    found = re.search(rb"<([0-9A-Fa-f]{4})>\s*<0020>", cmap.get_object().get_data())
    return _space_width(font, int(found.group(1), 16)) * scale if found else None


def _indent(questions: list, pages: list, left: float) -> None:
    """Put in front of each stem line the spaces that show how far in it was printed."""
    printed = []
    for page in pages:
        for line in _printed_lines(page):
            runs = [r for r in line if r[0] >= left]
            if runs:
                printed.append((_fold("".join(t for _, t, _ in runs)), runs[0][0], runs[0][2]))
    at = 0
    for q in questions:
        found = []
        for text in q.stem:
            key = _fold(text)
            i = next((i for i in range(at, len(printed)) if key and printed[i][0].startswith(key)), None)
            if i is None:
                found.append(None)
                continue
            at = i + 1
            _, x, (font, scale) = printed[i]
            space = _font_space(font, scale)
            found.append((x, space) if space else None)
        if not any(found):
            continue
        edge = min(f[0] for f in found if f)
        q.stem = [" " * (round((f[0] - edge) / f[1]) if f else 0) + t for t, f in zip(q.stem, found)]


def _collect(reader: pypdf.PdfReader):
    rows: list[Row] = []
    images: list[tuple] = []  # (page, top_y, x, PIL image)
    urls: list[str] = []
    for pno, page in enumerate(reader.pages):
        height = float(page.mediabox.height)
        frags = []
        placements = []

        def on_text(text, cm, tm, fd, fs):
            if not text:
                return
            a, b, c, d, e, f = cm
            frags.append((tm[4] * a + tm[5] * c + e, tm[4] * b + tm[5] * d + f, fs, text))

        def on_op(op, args, cm, tm):
            if op == b"Do":
                placements.append((str(args[0]), list(cm)))

        page.extract_text(visitor_text=on_text, visitor_operand_before=on_op)
        by_name = {"/" + im.name.rsplit(".", 1)[0]: im for im in page.images}
        for name, cm in placements:
            im = by_name.get(name)
            if im is None:
                continue
            w, h, x, y = cm[0], cm[3], cm[4], cm[5]
            if min(abs(w), abs(h)) >= MIN_IMAGE_PX and -h < y < height + abs(h):
                images.append((pno, y + h, x, im.image))
        lines: dict[float, list] = {}
        for x, y, fs, text in frags:
            # Print date, footer URL and page counter lie near the page edge.
            if y < 30 or y > height - 20:
                urls.extend(re.findall(r"https?://\S+", text))
                continue
            key = next((k for k in lines if abs(k - y) < 4.5), y)
            lines.setdefault(key, []).append((x, fs, text))
        for y, fr in lines.items():
            fr.sort()
            rows.append(Row(pno, y, max(f for _, f, _ in fr), [(x, t) for x, _, t in fr]))
    rows.sort(key=lambda r: (r.page, -r.y))
    return rows, images, urls


def _clean(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()


def _fold(text: str) -> str:
    """Comparison key for rejoining wrapped lines; ignores spacing, which answer text garbles."""
    return re.sub(r"\s+", "", text).casefold()


def group_answers(rows: list, options: list) -> list:
    """One answer per printed line, except that consecutive lines are joined when
    together they spell an option: answers sit at one indent, so a wrapped answer
    cannot be told from two answers by position. Spacing is ignored in the
    comparison because italic answer text is read back letter-spaced."""
    out = [t for _, t in rows]
    keys = {_fold(o) for o in options}
    i = 0
    while i < len(out):
        if _fold(out[i]) not in keys:
            for j in range(i + 2, min(len(out), i + 8) + 1):
                if _fold(" ".join(out[i:j])) in keys:
                    out[i:j] = [" ".join(out[i:j])]
                    break
        i += 1
    return out


def _number_and_body(row: Row, seq: int):
    """Split the question number ("3)") off the first row of a question."""
    number = None
    kept = []
    frags = row.frags
    for k, (x, t) in enumerate(frags):
        s = t.strip()
        if s == ")" and k > 0 and frags[k - 1][1].strip().isdigit():
            number = int(frags[k - 1][1].strip())
            kept = [(xx, tt) for xx, tt in frags[k + 1:]]
            break
        m = re.match(r"^(\d+)\s*\)\s*(.*)$", s)
        if m and k == 0:
            number = int(m.group(1))
            kept = [(x, m.group(2))] + list(frags[1:])
            break
    else:
        kept = list(frags)
    kept = [(x, t) for x, t in kept if t.strip()]
    if kept and kept[0][1].strip() == ")":
        kept = kept[1:]
    stem_x = kept[0][0] if kept else None
    return (number if number is not None else seq), join_frags(kept, row.fs), stem_x


def parse_pdf(data: bytes) -> ParsedPage:
    reader = pypdf.PdfReader(io.BytesIO(data))
    rows, images, urls = _collect(reader)

    anchors = [r for r in rows if ANCHOR.match(r.text)]
    if not anchors:
        title = next((r.text for r in rows if r.page == 0 and r.fs >= 20 and r.x > 140), "")
        return ParsedPage(title, "", None, None, urls, [], [(None, "no 'Accepted Answers:' block on the page")])
    margin = sorted(r.x for r in anchors)[len(anchors) // 2]
    left = margin - 12  # the question number sits just left of the stem

    all_text = "\n".join(r.text for r in rows)
    course_title = ""
    for r in rows:
        if r.page != 0:
            continue
        for k, (_, t) in enumerate(r.frags[:-1]):
            if t.strip() == "\u00bb":
                course_title = _clean(r.frags[k + 1][1])

    content = []
    for r in rows:
        frags = [(x, t) for x, t in r.frags if x >= left]
        if not frags:
            continue
        kept = [(x, t) for x, t in frags if not POINTS.match(t.strip())]
        content.append(Row(r.page, r.y, r.fs, kept, has_points=len(kept) != len(frags)))
    content = [r for r in content if r.text]

    due = None
    # pypdf sometimes splits digits of this bold line ("2020-03-1 1"), so spaces are ignored.
    m = re.search(r"Due on\s+([\d\s-]{8,16}?),?\s+(\d[\d\s]?:[\d\s]{2,3})\s*IST", "\n".join(r.text for r in content))
    if m:
        date = re.sub(r"\s+", "", m.group(1))
        hh, mm = re.sub(r"\s+", "", m.group(2)).split(":")
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", date):
            due = f"{date} {int(hh):02d}:{mm}"
    week = None
    m = re.search(r"Unit\s+\d+\s*-\s*Week\s+(\d+)", all_text, re.I)
    if m:
        week = int(m.group(1))
    big = [r for r in content if r.page == 0 and r.fs >= 30]
    heading = big[0].text if big else ""

    questions: list[RawQuestion] = []
    cur: RawQuestion | None = None
    phase = "pre"
    img_iter = sorted(images, key=lambda t: (t[0], -t[1]))
    ii = 0

    def attach_images_before(page, y):
        nonlocal ii
        while ii < len(img_iter) and (img_iter[ii][0], -img_iter[ii][1]) < (page, -y):
            _, _, x, pil = img_iter[ii]
            ii += 1
            if x < left or cur is None:
                continue
            if phase == "stem":
                h = pixel_hash(pil)
                if not cur.images or cur.images[-1][0] != h:
                    cur.images.append((h, to_rgb(pil)))
            elif phase == "options":
                cur.option_images += 1

    for r in content:
        attach_images_before(r.page, r.y)
        text = r.text
        if r.has_points:
            number, body, stem_x = _number_and_body(r, len(questions) + 1)
            cur = RawQuestion(number)
            cur.stem_x = stem_x
            cur.stem.append(body)
            questions.append(cur)
            phase = "stem"
            continue
        if cur is None:
            continue
        if ANCHOR.match(text):
            phase = "answers"
            continue
        if phase in ("stem", "options") and FEEDBACK.match(text):
            phase = "feedback"
            continue
        if phase == "stem" and cur.stem_x is None:
            # The stem began on the next row, below the question number.
            if _LABEL_AT.match(text):
                # No stem text: the question is a picture followed by labelled options.
                cur.stem_x = r.x - 12
            else:
                cur.stem_x = r.x
                cur.stem.append(text)
                continue
        if phase in ("stem", "options"):
            if r.x > cur.stem_x + 5:
                phase = "options"
                cur.option_rows.append((r.y, text))
            elif phase == "options" and cur.option_rows:
                # A wrapped option returns to the stem's indent, below its own first line.
                y0, t0 = cur.option_rows[-1]
                cur.option_rows[-1] = (r.y, t0 + " " + text)
            else:
                cur.stem.append(text)
        elif phase == "answers" and not FEEDBACK.match(text):
            cur.answer_rows.append((r.y, text))
    attach_images_before(10**6, 0)
    _indent(questions, reader.pages, left)
    return ParsedPage(heading, course_title, week, due, urls, questions, [])


_URL = re.compile(r"\s*\(?https?://\S*\)?")
_URL_TAIL = re.compile(r"^\S{25,}$")
_LABEL_AT = re.compile(r"^\(?([a-d])[.)]\s")


def _scrub(lines: list) -> list:
    """Drop the search-engine links NPTEL pages attach to some words, and their wrapped tails."""
    out = []
    for t in lines:
        indent = " " * (len(t) - len(t.lstrip()))
        t = _URL.sub("", t).strip()
        if t and not (_URL_TAIL.match(t) and re.search(r"[=&%/]", t)):
            out.append(indent + t)
    return out


def _split_labelled(lines: list):
    """Split flat lines at "a)" .. "d)" labels, for pages whose options are not indented."""
    idx = []
    for want in "abcd":
        i = next((k for k in range(idx[-1] + 1 if idx else 0, len(lines))
                  if (m := _LABEL_AT.match(lines[k].lstrip())) and m.group(1) == want), None)
        if i is None:
            return None
        idx.append(i)
    segs = [_clean(" ".join(lines[idx[k]:(idx[k + 1] if k < 3 else len(lines))])) for k in range(4)]
    return lines[:idx[0]], segs


# A stem holds program code only if some line could hardly be English: it ends a
# statement or opens a block, includes a header, or assigns the result of a call.
_CODE_SURE = re.compile(r"[;{]$|^#\s*(include|define)\b|^[A-Za-z_][\w.]*\s*(=|<-)\s*[A-Za-z_][\w.]*\(.*\)$")
# Lines that are code in such a stem but could be data or prose in any other.
_CODE_ALSO = re.compile(
    r"^[{}]|\}$"
    r"|^(if|for|while|switch)\s*\(.*\)$"
    r"|^else(\s+if\s*\(.*\))?$"
    r"|^(int|void|char|float|double|long|struct|typedef)\b[^.?:]*[\w)]$"
    r"|^(case\b.*|default\s*):$"
    r"|^(break|next|return\b.*)$"
    r"|^[A-Za-z_][\w.]*\(.*\)$"
    r"|^[A-Za-z_][\w.\[\]]*\s*(=|<-)\s*\S+$"
)


def join_stem(lines: list) -> str:
    """Join a stem's printed lines: wrapped sentences with a space, program code line by line."""
    bare = [_clean(t) for t in lines]
    if not any(_CODE_SURE.search(t) for t in bare):
        return _clean(" ".join(bare))
    code = [bool(_CODE_SURE.search(t) or _CODE_ALSO.search(t)) for t in bare]
    indents = [len(t) - len(t.lstrip()) for t in lines]
    margin = min(n for n, c in zip(indents, code) if c)
    out = ""
    for i, t in enumerate(bare):
        if i:
            out += "\n" if code[i] or code[i - 1] else " "
        out += " " * (indents[i] - margin) + t if code[i] else t
    return out


def question_parts(q: RawQuestion):

    """Return (stem, option texts, answer texts)."""
    stem_lines = _scrub(q.stem)
    options = [t for t in _scrub([t for _, t in q.option_rows])]
    if not options:
        split = _split_labelled(stem_lines)
        if split:
            stem_lines, options = split
    answers = group_answers([(y, t) for y, t in q.answer_rows if _scrub([t])], options)
    answers = _scrub(answers)
    return join_stem(stem_lines), options, answers


def webp_bytes(img: Image.Image) -> bytes:
    buf = io.BytesIO()
    img.save(buf, "WEBP", lossless=True, method=6)
    return buf.getvalue()
