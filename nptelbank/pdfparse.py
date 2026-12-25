"""Read an NPTEL assignment page that was printed to PDF.

Both sources use this reader: NPTEL's own archived printouts and a student's
"print to PDF" of the same page. It works from text positions rather than
text order, because the page has a sidebar and the question column is the
only part that matters.

Layout facts it relies on (checked on real archive PDFs):
  * each question starts on a row that also carries a "N point(s)" label;
  * each option has a drawn radio circle, which parts the options from the stem and from each other;
    a page without circles (checkboxes) has its options indented further than the stem;
  * "Accepted Answers:" and the answer lines sit at the page's left text margin.
"""
from __future__ import annotations

import ctypes
import hashlib
import io
import logging
import re
from dataclasses import dataclass, field

import pypdf
import pypdfium2
import pypdfium2.raw as pdfium_c
from PIL import Image, ImageDraw, ImageOps
from pypdf._cmap import build_char_map

# pypdf logs a warning for every tiny masked bullet image on these pages.
logging.getLogger("pypdf").setLevel(logging.ERROR)

POINTS = re.compile(r"^\d+(\.\d+)?\s+points?$", re.I)
FEEDBACK = re.compile(r"^(No, the answer is incorrect|Yes, the answer is correct|Partially correct|Score:)", re.I)
ANCHOR = re.compile(r"^Accepted Answers?:?", re.I)
# What NPTEL prints below the last question; none of it belongs to an answer.
PAGE_END = re.compile(r"^(Previous Page|Next Page|\W{0,2}2014 NPTEL|A project of|In association with|Funded by|Powered by)")
MIN_IMAGE_PX = 24
# Everything but the characters that reach the top of a line.
_SHORT_LETTERS = re.compile(r"[^A-Z0-9bdfhijkl]")


_NARROW = set("iljtf.,:;!'|()[]{} \u2019\u201c\u201d\"")
_WIDE = set("mwMW@")


def _width(text: str, fs: float) -> float:
    return sum(0.28 if c in _NARROW else 0.85 if c in _WIDE else 0.55 for c in text) * fs


# The site shows question text as plain text, so a power is written in Unicode's raised characters.
# text.normalise() folds them to the plain ones, so raising a digit leaves the question's id as it was.
_RAISED = dict(zip("0123456789+-−=()n𝑛T𝑇", "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁻⁼⁽⁾ⁿⁿᵀᵀ"))


def _raise_powers(pieces: list) -> list:
    """Put each power beside what it is a power of, in Unicode's raised characters.

    Pieces are (x, y, font size, printed size, text).
    On these pages a power is printed at 0.60 to 0.75 of the size of the text it abuts, 0.31 to 0.55
    of that size above its baseline. Question numbers and "1 point" labels are small too, but sit lower.
    """
    out = list(pieces)
    ends = [x + _width(text, size) for x, _, _, size, text in pieces]
    for i, (x, y, fs, size, text) in enumerate(pieces):
        if not text.strip() or not set(text.strip()) <= _RAISED.keys():
            continue
        bases = [j for j, (bx, by, _, bsize, _) in enumerate(pieces)
                 if size < 0.9 * bsize and 0.3 * bsize < y - by < 0.6 * bsize and bx < x < ends[j] + bsize]
        if bases:
            base = max(bases, key=lambda j: pieces[j][0])
            out[i] = x, pieces[base][1], fs, size, "".join(_RAISED.get(c, c) for c in text.lstrip())
    return out


def _join_subscripts(pieces: list) -> list:
    """Keep a lowered index on its sentence's line when it hangs low enough to read as a line below.

    It reads as a plain letter: only its place in the line is kept.
    """
    out = list(pieces)
    for i, (x, y, fs, size, text) in enumerate(pieces):
        # A blank piece is not a line above: NPTEL's pages hold a very tall one beside their share buttons,
        # which would lift code braces, raised powers and option numbers out of their own lines.
        bases = [p for p in pieces if p[4].strip() and size < 0.9 * p[3] and 0.15 * p[3] < p[1] - y < 0.45 * p[3]
                 and 0 <= p[0] - x < 1.5 * p[3]]  # the sentence resumes just after the index
        if bases and 0 < len(text.strip()) <= 3:  # an index such as "i+1"
            out[i] = x, bases[0][1], fs, size, text
    return out


_NUMBER = re.compile(r"[-−]?\d+(\.\d+)?")


def _read_tall_matrices(pieces: list) -> list:
    """Make each matrix of three or more rows one piece, as _read_matrices does for two.

    Its brackets are printed in parts, one glyph each: a top, extensions and a bottom. The
    sentence it stands in runs level with its middle, so the piece is placed there.
    """
    out = list(pieces)
    for top in (p for p in pieces if p[4].strip() == "⎡"):
        x, y, fs, size, _ = top
        bottom = max((p for p in pieces if p[4].strip() == "⎣" and abs(p[0] - x) < 1 and p[1] < y),
                     key=lambda p: p[1], default=None)
        right = min((p for p in pieces if p[4].strip() == "⎤" and p[0] > x and abs(p[1] - y) < 1), default=None)
        if not bottom or not right:
            continue
        inside = [p for p in pieces if x < p[0] < right[0] and bottom[1] - 0.5 * size < p[1] < y + 0.5 * size
                  and p[4].strip() not in ("", "⎢", "⎥")]
        lines: dict[float, list] = {}
        for p in sorted(inside):
            key = next((k for k in lines if abs(k - p[1]) < 4.5), p[1])
            lines.setdefault(key, []).append((p[0], p[4]))
        rows = [join_frags(lines[k], size) for k in sorted(lines, reverse=True)]
        if not rows or len({len(row.split()) for row in rows}) > 1:
            continue
        brackets = [p for p in pieces if p[4].strip() in ("⎡", "⎢", "⎣", "⎤", "⎥", "⎦")
                    and (abs(p[0] - x) < 1 or abs(p[0] - right[0]) < 1) and bottom[1] - 1 < p[1] < y + 1]
        out = [p for p in out if p not in inside and p not in brackets]
        out.append((x, (y + bottom[1]) / 2, fs, size, "[" + "\n".join(rows) + "]"))
    return out


def _read_matrices(pieces: list) -> list:
    """Make each vector or matrix one piece, such as "[15 16 2]", with a line break between a matrix's rows.

    Pieces are (x, y, font size, printed size, text). A vector's brackets stand on its own baseline. A
    matrix's are taller and stand 0.18 to 0.25 of the text size above its lower row, with its upper
    row 1.23 to 1.29 of that size above them. An index in program code is bracketed like a vector, so
    only numbers count there. Brackets around three or more rows are read by _read_tall_matrices.
    """
    out = list(pieces)
    for left in pieces:
        x, y, fs, size, text = left
        closing = [p for p in pieces if p[4].strip() == "]" and p[0] > x and abs(p[1] - y) < 1]
        if text.strip() != "[" or not closing:
            continue
        right = min(closing)
        inside = [p for p in pieces if x < p[0] < right[0] and -0.5 * size < p[1] - y < 1.5 * size]
        vector = any(abs(p[1] - y) < 1 for p in inside)
        if vector:
            inside = [p for p in inside if abs(p[1] - y) < 4.5]
        lines: dict[float, list] = {}
        for p in sorted(inside):
            key = next((k for k in lines if abs(k - p[1]) < 4.5), p[1])
            lines.setdefault(key, []).append((p[0], p[4]))
        rows = [join_frags(lines[k], size) for k in sorted(lines, reverse=True)]
        if not rows or len({len(row.split()) for row in rows}) > 1:
            continue
        if vector and not all(_NUMBER.fullmatch(n) for n in rows[0].split()):
            continue
        if not vector:
            # The sentence a matrix stands in runs level with the middle of its rows. A matrix that is an
            # option has its bracket 1 point right of the question, too little to tell them apart; its
            # numbers start as far in as other options do.
            x, y = min(inside)[0], (max(lines) + min(lines)) / 2
        out = [p for p in out if p not in inside and p != left and p != right]
        out.append((x, y, fs, size, "[" + "\n".join(rows) + "]"))
    return out


def join_frags(frags: list, fs: float) -> str:
    """Join positioned text pieces, adding a space only where there is a visible gap.

    Some pages print italic answer text one letter per piece, with the spaces
    as pieces of their own, so joining with a blank would split every word.
    A line break inside a piece parts two rows of a matrix, so it is kept.
    """
    out = ""
    prev_end = None
    for x, t in frags:
        if prev_end is not None and x - prev_end > 0.3 * fs and not out.endswith(" ") and not t.startswith(" "):
            out += " "
        out += t
        prev_end = x + _width(t, fs)
    return _clean(out)


@dataclass
class Row:
    page: int
    y: float
    fs: float
    frags: list  # (x, text), sorted by x
    points: tuple | None = None                  # (x, baseline) of the "1 point" label on this row
    ys: list = field(default_factory=list)  # each piece's own height: a sidebar line can share the row

    @property
    def x(self) -> float:
        return self.frags[0][0]

    @property
    def text(self) -> str:
        return join_frags(self.frags, self.fs)


@dataclass
class RawQuestion:
    number: int
    stem: list = field(default_factory=list)          # from a PDF, one printed line each
    option_rows: list = field(default_factory=list)  # (y, text)
    answer_rows: list = field(default_factory=list)  # (y, text)
    images: list = field(default_factory=list)       # (pixel hash, RGB image) in the stem
    option_images: int = 0                            # pictures among the options of a question with no circles
    circles: list = field(default_factory=list)       # (page, top, bottom, right) of each option's circle
    choices: list = field(default_factory=list)       # per circle: the option's printed lines
    choice_images: list = field(default_factory=list)  # per circle: (pixel hash, RGB image)
    answer_images: list = field(default_factory=list)  # (pixel hash, RGB image) under "Accepted Answers:"
    top: tuple | None = None                          # (page, y, x) of the question's first line, then "1 point"'s (x, baseline)
    end: tuple | None = None                          # (page, y) of the first line below the options
    stem_x: float | None = None
    stem_xs: list = field(default_factory=list)      # where each line in stem starts, None for an empty one
    # What NPTEL prints above the question number and after the question before: the text, table or
    # picture that this question, and often the ones after it, are about.
    lead_rows: list = field(default_factory=list)    # Row
    lead_images: list = field(default_factory=list)  # (pixel hash, RGB image)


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


def _position(cm, tm) -> tuple:
    """Where text drawn under these two matrices starts, in page points."""
    a, b, c, d, e, f = cm
    return tm[4] * a + tm[5] * c + e, tm[4] * b + tm[5] * d + f


def _drawn(cm, tm) -> tuple:
    """Where text drawn under these two matrices starts, and the scale of its height."""
    return _position(cm, tm), abs(tm[3] * cm[3])


def _string_reader(page):
    """A function that takes each drawing operator of a page and gives (string drawn, width of a space), or None.

    The width is in units of the text matrix.
    """
    fonts: dict = {}
    name, size = None, 0.0

    def read(op, args):
        nonlocal name, size
        if op == b"Tf":
            name, size = str(args[0]), float(args[1])
            return None
        if op not in (b"Tj", b"TJ"):
            return None
        if name not in fonts:
            # A font named inside a form XObject is not in the page's own list.
            # Indexing follows a list stored as a reference; .get would hand back the reference.
            resources = page["/Resources"]
            if "/Font" not in resources or name not in resources["/Font"]:
                return None
            _, half_space, encoding, to_unicode, _ = build_char_map(name, 200.0, page)
            # pypdf gives half the space glyph's width, per 1000 units of font size.
            fonts[name] = encoding, to_unicode, half_space / 500
        encoding, to_unicode, space_width = fonts[name]
        text = ""
        for part in args[0] if op == b"TJ" else [args[0]]:
            if not isinstance(part, (str, bytes)):
                continue
            raw = part.get_original_bytes() if isinstance(part, str) else part
            if isinstance(encoding, str):
                chars = raw.decode(encoding, "replace")
            else:
                chars = "".join(encoding.get(b, chr(b)) for b in raw)
            text += "".join(to_unicode.get(c, c) for c in chars)
        return text, space_width * size

    return read


def _without_added_blanks(text: str, strings: list) -> str:
    """A piece of text without the blanks pypdf puts between the strings it is drawn as.

    NPTEL's pages end a string inside a word to set its next letter closer, and pypdf takes the move
    after a long string for a space: "dif ferent". A space of the page's own is a character in a string.
    A blank before the first string parts two pieces, so it stays.
    """
    out = ""
    for string in strings:
        blank = " " if text.startswith(" " + string) else ""
        if not text.startswith(blank + string):
            break
        text = text[len(blank + string):]
        out += string if out else blank + string
    return out + text


def _printed_lines(page) -> list:
    """The page's printed lines, top to bottom, as (left to right) runs (x, text, space width).

    x is where the first visible character of a run starts. The text visitor
    reports stale positions, so this can only be read from the drawing operators.
    """
    read_string = _string_reader(page)
    lines: dict[float, list] = {}

    def on_op(op, args, cm, tm):
        text, space = read_string(op, args) or ("", 0)
        if not text.strip():
            return
        x, y = _position(cm, tm)
        space *= tm[0] * cm[0]
        x += (len(text) - len(text.lstrip())) * space
        key = next((k for k in lines if abs(k - y) < 4.5), y)
        lines.setdefault(key, []).append((x, text, space))

    page.extract_text(visitor_operand_before=on_op)
    return [sorted(lines[y], key=lambda run: run[0]) for y in sorted(lines, reverse=True)]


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
        for lines in [q.stem] + q.choices:
            found = []
            for text in lines:
                key = _fold(text)
                i = next((i for i in range(at, len(printed)) if key and printed[i][0].startswith(key)), None)
                if i is None:
                    found.append(None)
                    continue
                at = i + 1
                _, x, space = printed[i]
                found.append((x, space) if space else None)
            if not any(found):
                continue
            edge = min(f[0] for f in found if f)
            lines[:] = [" " * (round((f[0] - edge) / f[1]) if f else 0) + t for t, f in zip(lines, found)]


def _is_circle(path) -> bool:
    left, low, right, high = path.get_bounds()
    if not (5 < right - left < 11 and abs((right - left) - (high - low)) < 0.5):
        return False
    fill, stroke = ctypes.c_int(), ctypes.c_int()
    pdfium_c.FPDFPath_GetDrawMode(path.raw, fill, stroke)
    kinds = [pdfium_c.FPDFPathSegment_GetType(pdfium_c.FPDFPath_GetPathSegment(path.raw, k))
             for k in range(pdfium_c.FPDFPath_CountSegments(path.raw))]
    return kinds.count(pdfium_c.FPDF_SEGMENT_BEZIERTO) >= 4 and bool(stroke.value or fill.value)


def _radio_circles(data: bytes) -> list:
    """(page, top, bottom, left, right) of every drawn radio circle, top to bottom.

    A circle is an outline only, as wide as it is high; checkboxes are straight-sided.
    """
    out = []
    pdf = pypdfium2.PdfDocument(data)
    for pno, page in enumerate(pdf):
        height = page.get_size()[1]
        for path in page.get_objects(filter=[pdfium_c.FPDF_PAGEOBJ_PATH], max_depth=1):
            left, low, right, high = path.get_bounds()
            fill, stroke = ctypes.c_int(), ctypes.c_int()
            pdfium_c.FPDFPath_GetDrawMode(path.raw, fill, stroke)
            # Each circle is painted twice more in grey underneath; only its outline counts it once.
            if stroke.value and not fill.value and 0 < low < height - 20 and _is_circle(path):
                out.append((pno, high, low, left, right))
    pdf.close()
    return sorted(out, key=lambda c: (c[0], -c[1]))


def _collect(reader: pypdf.PdfReader):
    rows: list[Row] = []
    images: list[tuple] = []  # (page, top_y, x, PIL image)
    urls: list[str] = []
    for pno, page in enumerate(reader.pages):
        height = float(page.mediabox.height)
        pieces = []
        placements = []

        drawn = None  # where the piece of text now being read began, and the scale of its height
        read_string = _string_reader(page)
        strings: list[str] = []  # what the piece of text now being read is drawn as

        def on_text(text, cm, tm, fd, fs):
            nonlocal drawn
            (at, scale), drawn = drawn or _drawn(cm, tm), None
            text = _without_added_blanks(text, strings)
            strings.clear()
            if at != _position(cm, tm):
                # After a sideways jump pypdf puts a blank in front of the piece and reports the
                # position from before the jump, which is often off the page.
                text = text.removeprefix(" ")
            if text:
                pieces.append((*at, fs, fs * scale, text.replace("\n", " ")))

        def on_op(op, args, cm, tm):
            nonlocal drawn
            if op == b"Do":
                placements.append((str(args[0]), list(cm)))
            elif op in (b"Tj", b"TJ") and drawn is None:
                drawn = _drawn(cm, tm)
            if string := read_string(op, args):
                strings.append(string[0])

        page.extract_text(visitor_text=on_text, visitor_operand_before=on_op)
        by_name = {"/" + im.name.rsplit(".", 1)[0]: im for im in page.images}
        for name, cm in placements:
            im = by_name.get(name)
            if im is None:
                continue
            w, h, x, y = cm[0], cm[3], cm[4], cm[5]
            # One printed line that NPTEL gives as a picture, such as an option, is wide but short.
            line = abs(w) >= 100 and abs(h) >= 16
            if (min(abs(w), abs(h)) >= MIN_IMAGE_PX or line) and -h < y < height + abs(h):
                images.append((pno, y + h, x, y, im.image))
        lines: dict[float, list] = {}
        for x, y, fs, _, text in _read_matrices(_read_tall_matrices(_join_subscripts(_raise_powers(pieces)))):
            # Print date and title, footer URL and page counter lie in the page margin.
            if y < 30 or y > height - 30:
                urls.extend(re.findall(r"https?://\S+", text))
                continue
            key = next((k for k in lines if abs(k - y) < 4.5), y)
            lines.setdefault(key, []).append((x, fs, text, y))
        for y, fr in lines.items():
            fr.sort()
            rows.append(Row(pno, y, max(f[1] for f in fr), [(f[0], f[2]) for f in fr], ys=[f[3] for f in fr]))
    rows.sort(key=lambda r: (r.page, -r.y))
    return rows, images, urls


def _choice_at(circles: list, page: int, y: float):
    """Which option a line at this height belongs to: the last whose circle starts above it, else None."""
    above = [k for k, c in enumerate(circles) if (c[0], -(c[1] + 3)) <= (page, -y)]
    return above[-1] if above else None


def _clean(text: str) -> str:
    return re.sub(r"[^\S\n]+", " ", text).strip()


def _fold(text: str) -> str:
    """Comparison key for rejoining wrapped lines; ignores spacing, which can differ where a line wraps."""
    return re.sub(r"\s+", "", text).casefold()


def group_answers(rows: list, options: list) -> list:
    """One answer per printed line, except that consecutive lines are joined when
    together they spell an option: answers sit at one indent, so a wrapped answer
    cannot be told from two answers by position. Spacing is ignored in the
    comparison because a line can wrap inside a run of characters with no space."""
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


def _without_cut_lines(rows: list) -> list:
    """Leave out what a page break leaves behind of a line that opens the next page.

    The lines under a question are set closer together than their letters are tall. When
    one of them opens a page, the page before also draws the tops of its tall letters at
    its foot: "N h ii" for "No, the answer is incorrect."
    """
    out = []
    for row, below in zip(rows, rows[1:] + [None]):
        opens_page = below and below.page > row.page and (FEEDBACK.match(below.text) or ANCHOR.match(below.text))
        if not (opens_page and re.sub(r"\s", "", row.text) == _SHORT_LETTERS.sub("", below.text)):
            out.append(row)
    return out


def _first_ink(x: float, text: str, size: float) -> float:
    """Where a piece's first visible character stands: NPTEL prints some lines of code with leading blanks."""
    blanks = len(text) - len(text.lstrip()) if text.strip() else 0
    return x + blanks * 0.278 * size  # a space in NPTEL's Arial is 0.278 of the type size


def _number_and_body(row: Row, seq: int):
    """Split the question number ("3)") off the first row of a question."""
    number = None
    kept = []
    frags = row.frags
    for k, (x, t) in enumerate(frags):
        s = t.strip()
        before = next((u.strip() for _, u in reversed(frags[:k]) if u.strip()), "")
        if s == ")" and before.isdecimal():
            number = int(before)
            kept = [(xx, tt) for xx, tt in frags[k + 1:]]
            break
        m = re.match(r"^(\d+)\s*\)\s*(.*)$", s)
        if m and k == 0:
            number = int(m.group(1))
            kept = [(x, m.group(2))] + list(frags[1:])
            break
    else:
        kept = list(frags)
    while kept and kept[0][1].strip() in ("", ")"):
        kept = kept[1:]
    stem_x = kept[0][0] if kept else None
    return (number if number is not None else seq), join_frags(kept, row.fs), stem_x


def _options_past_wrapped_lines(q: RawQuestion) -> None:
    """Find the options of a stem whose first line starts as far in as they do.

    The question number pushes that line in, so only the stem's wrapped lines show its indent: the
    options are the lines after the last wrapped one. Program code is indented too, so this is only
    for a question that has no options when measured from its first line.
    """
    if q.circles or q.option_rows or len(q.stem) < 2 or _split_labelled(_scrub(q.stem)):
        return
    indent = min(q.stem_xs[1:])
    after = max(i for i, x in enumerate(q.stem_xs) if i and x <= indent + 5) + 1
    q.option_rows = [(0, t) for t in q.stem[after:]]
    del q.stem[after:]


def parse_pdf(data: bytes) -> ParsedPage:
    reader = pypdf.PdfReader(io.BytesIO(data))
    rows, images, urls = _collect(reader)

    # Found by piece, not by row: on a wide print a sidebar line can share a row with "Accepted Answers:".
    anchors = sorted(x for r in rows for x, t in r.frags if ANCHOR.match(t.strip()))
    if not anchors:
        title = next((r.text for r in rows if r.page == 0 and r.fs >= 20 and r.x > 140), "")
        return ParsedPage(title, "", None, None, urls, [], [(None, "no 'Accepted Answers:' block on the page")])
    margin = anchors[len(anchors) // 2]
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
        # A piece already in the column keeps its own position: its blanks are part of the line's layout.
        inside = [(x if x >= left else at, t, y) for (x, t), y in zip(r.frags, r.ys)
                  if (at := _first_ink(x, t, r.fs)) >= left]
        if not inside:
            continue
        kept = [(x, t) for x, t, _ in inside if not POINTS.match(t.strip())]
        label = next(((x, y) for x, t, y in inside if POINTS.match(t.strip())), None)
        content.append(Row(r.page, r.y, r.fs, kept, points=label, ys=[inside[0][2]]))
    content = _without_cut_lines([r for r in content if r.text])

    due = None
    m = re.search(r"Due on\s+(\d{4}-\d{2}-\d{2}),?\s+(\d{1,2}):(\d{2})\s*IST", "\n".join(r.text for r in content))
    if m:
        due = f"{m[1]} {int(m[2]):02d}:{m[3]}"
    week = None
    m = re.search(r"Unit\s+\d+\s*-\s*Week\s+(\d+)", all_text, re.I)
    if m:
        week = int(m.group(1))
    big = [r for r in content if r.page == 0 and r.fs >= 30]
    heading = big[0].text if big else ""

    questions: list[RawQuestion] = []
    cur: RawQuestion | None = None
    phase = "pre"
    # A picture can start a little above its question's number; one that lies mostly below it sorts after it.
    def order(picture):
        page, high, x, low, _ = picture
        under = [r.y for r in content if r.points and r.page == page and (low + high) / 2 < r.y < high and x >= left]
        return page, -(under[-1] - 0.01 if under else high)

    def repeated(picture):
        """A picture cut by a page break is also drawn in the foot margin of the page before."""
        page, high, _, low, pil = picture
        return low < 34 and high < 70 and any(p == page + 1 and im.size == pil.size for p, _, _, _, im in images)

    img_iter = sorted((p for p in images if not repeated(p)), key=order)
    circles = [c for c in _radio_circles(data) if left <= c[3] < left + 80]
    ii = 0

    lead: list = []          # rows of the shared text above the next question
    lead_images: list = []

    def add_image(to, pil):
        h = pixel_hash(pil)
        if not to or to[-1][0] != h:
            to.append((h, to_rgb(pil)))

    def attach_images_before(page, y):
        nonlocal ii
        while ii < len(img_iter) and order(img_iter[ii]) < (page, -y):
            page_no, high, x, low, pil = img_iter[ii]
            _, depth = order(img_iter[ii])
            ii += 1
            if x < left:
                continue
            if lead:
                add_image(lead_images, pil)
            elif cur is None:
                continue
            elif phase == "answers":
                add_image(cur.answer_images, pil)
            elif phase not in ("stem", "options"):
                continue
            elif cur.circles:
                # A circle stands level with the middle of an option that is a picture.
                k = next((k for k, c in enumerate(cur.circles)
                          if c[0] == page_no and low < (c[1] + c[2]) / 2 < high and x >= c[3] - 20), None)
                if k is None:
                    k = _choice_at(cur.circles, page_no, -depth)
                add_image(cur.images if k is None else cur.choice_images[k], pil)
            elif phase == "stem":
                add_image(cur.images, pil)
            else:
                cur.option_images += 1

    for r in content:
        # Under shared text, a short picture reaching past the question's number is part of that text.
        # A tall one is the question itself.
        short = ii < len(img_iter) and img_iter[ii][1] - img_iter[ii][3] < 80
        attach_images_before(r.page, r.y - (0.02 if r.points and lead and short else 0))
        text = r.text
        if cur is not None and PAGE_END.match(text):
            break
        if r.points:
            number, body, stem_x = _number_and_body(r, len(questions) + 1)
            cur = RawQuestion(number)
            cur.stem_x = stem_x
            cur.stem.append(body)
            cur.stem_xs.append(stem_x)
            cur.lead_rows, cur.lead_images = lead, lead_images
            lead, lead_images = [], []
            cur.top = (r.page, r.y + r.fs, stem_x, *r.points)
            questions.append(cur)
            phase = "stem"
            here = (r.page, -r.y)
            stop = next(((a.page, -a.y) for a in content if (a.page, -a.y) > here
                         and (a.points or ANCHOR.match(a.text) or FEEDBACK.match(a.text))), (len(reader.pages), 0))
            mine = [c for c in circles if (r.page, -(r.y + r.fs)) < (c[0], -c[1]) < stop]
            if len(mine) > 1:
                cur.circles = [(c[0], c[1], c[2], c[4]) for c in mine]
                cur.choices = [[] for _ in mine]
                cur.choice_images = [[] for _ in mine]
            continue
        if cur is None:
            # Above the first question NPTEL prints its notices, then whatever the questions share.
            if _NOTICE_END.search(text):
                lead = []
            elif not _NOTICE.match(text):
                lead.append(r)
            continue
        # Answers and feedback start at the margin; text that questions share starts left of it.
        if lead or (phase in ("answers", "feedback") and r.x < margin - 2):
            lead.append(r)
            continue
        if ANCHOR.match(text):
            cur.end = cur.end or (r.page, r.y + r.fs)
            phase = "answers"
            continue
        if phase in ("stem", "options") and FEEDBACK.match(text):
            cur.end = (r.page, r.y + r.fs)
            phase = "feedback"
            continue
        beside = cur.circles and _choice_at(cur.circles, r.page, r.ys[0]) is not None
        if phase == "stem" and cur.stem_x is None and not beside:
            # The stem began on the next row, below the question number.
            if _LABEL_AT.match(text):
                # No stem text: the question is a picture followed by labelled options.
                cur.stem_x = r.x - 12
            else:
                cur.stem_x = r.x
                cur.stem.append(text)
                cur.stem_xs.append(r.x)
                continue
        if phase in ("stem", "options") and cur.circles:
            k = _choice_at(cur.circles, r.page, r.ys[0])
            if k is None:
                cur.stem.append(text)
                cur.stem_xs.append(r.x)
            else:
                phase = "options"
                cur.choices[k].append(text)
        elif phase in ("stem", "options"):
            if r.x > cur.stem_x + 5:
                phase = "options"
                cur.option_rows.append((r.y, text))
            elif phase == "options" and cur.option_rows:
                # A wrapped option returns to the stem's indent, below its own first line.
                y0, t0 = cur.option_rows[-1]
                cur.option_rows[-1] = (r.y, t0 + " " + text)
            else:
                cur.stem.append(text)
                cur.stem_xs.append(r.x)
        elif phase == "answers" and not FEEDBACK.match(text):
            cur.answer_rows.append((r.y, text))
    attach_images_before(10**6, 0)
    for q in questions:
        _options_past_wrapped_lines(q)
    _indent(questions, reader.pages, left)
    return ParsedPage(heading, course_title, week, due, urls, questions, [])


_NOTICE_END = re.compile(r"submitted this assignment")
_NOTICE = re.compile(r"^(All questions carry equal weightage|Your final submission)")
# The link NPTEL prints for a data file, wrapped over as many lines as it needed.
_DATA_LINK = re.compile(r"https://drive\.google\.com/[^()]*(?=\))")
_SEARCH_LINK = re.compile(r"\s*\(?https?://(?!drive\.google\.com)[^\s)]*\)?")
_URL = re.compile(r"\s*\(?https?://\S*\)?")
_URL_TAIL = re.compile(r"^\S{25,}$")
_LABEL_AT = re.compile(r"^\(?([a-d])[.)]\s")


def _scrub(lines: list) -> list:
    """Drop the search-engine links NPTEL pages attach to some words, and their wrapped tails."""
    out = []
    in_link = False
    for t in lines:
        indent = " " * (len(t) - len(t.lstrip()))
        has_link = bool(_URL.search(t))
        t = _URL.sub("", t).strip()
        # A line of code with no spaces looks like a link's tail, so only a line after a link is one.
        tail = in_link and bool(_URL_TAIL.match(t) and re.search(r"[=&%/]", t))
        in_link = has_link or tail
        if t and not tail:
            out.append(indent + t)
    return out


def lead_text(rows: list) -> str:
    """The shared text above a question, with a line break wherever NPTEL starts a new line of its own."""
    if not rows:
        return ""
    ends = [r.frags[-1][0] + _width(r.frags[-1][1], r.fs) for r in rows]
    full = max(ends)
    out = rows[0].text
    for above, r, end in zip(rows, rows[1:], ends):
        # A wrapped sentence fills its line and goes on at the usual distance below.
        new = end < 0.6 * full or (r.page == above.page and above.y - r.y > 1.6 * r.fs)
        out += ("\n" if new else " ") + r.text
    out = _DATA_LINK.sub(lambda m: re.sub(r"\s+", "", m.group()), out)
    return "\n".join(t for t in (_clean(_SEARCH_LINK.sub("", line)) for line in out.split("\n")) if t)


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
# The last branch is a call assigned without a space anywhere, which NPTEL's page cuts off at its edge.
_CODE_SURE = re.compile(r"[;{]$|^#\s*(include|define)\b|^[A-Za-z_][\w.]*\s*(=|<-)\s*[A-Za-z_][\w.]*\(.*\)$"
                        r"|^[A-Za-z_][\w.]*=[A-Za-z_][\w.]*\(\S*$")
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


# A run of characters with no space in it, such as a list of pairs, is broken wherever its line is full, even
# inside a number. A full line holds about 70 characters; shorter ones can be a column of separate numbers.
_CUT_IN_NUMBER = re.compile(r"\S{59,}\d")
# A word such as "short-term" is also broken after its hyphen. A capital after one can open a new phrase instead.
_CUT_AT_HYPHEN = re.compile(r"[A-Za-z]-\n[a-z]")


def _join_cut_words(lines: list) -> list:
    """Put back together each number or hyphenated word that NPTEL's page cuts in two at the end of a line."""
    out = lines[:1]
    for above, line in zip(lines, lines[1:]):
        number = _CUT_IN_NUMBER.fullmatch(above.strip()) and line.strip()[:1].isdecimal()
        if number or _CUT_AT_HYPHEN.search(above.strip() + "\n" + line.strip()):
            out[-1] += line.strip()
        else:
            out.append(line)
    return out


def join_stem(lines: list) -> str:
    """Join a stem's printed lines: wrapped sentences with a space, program code line by line."""
    lines = _join_cut_words(lines)
    bare = [_clean(t) for t in lines]
    if not any(_CODE_SURE.search(t) for t in bare):
        return _clean(" ".join(bare))
    code = [bool(_CODE_SURE.search(t) or _CODE_ALSO.search(t)) for t in bare]
    # A line with code above and below it belongs to the block, whatever it looks like.
    code = [c or (0 < i < len(code) - 1 and code[i - 1] and code[i + 1]) for i, c in enumerate(code)]
    indents = [len(t) - len(t.lstrip()) for t in lines]
    margin = min(n for n, c in zip(indents, code) if c)
    out = ""
    for i, t in enumerate(bare):
        if i:
            out += "\n" if code[i] or code[i - 1] else " "
        out += " " * (indents[i] - margin) + t if code[i] else t
    return out


def _join_option(lines: list) -> str:
    """Join an option's printed lines. It is code only if it opens as code: prose can end a line with ";"."""
    first = _clean(lines[0]) if lines else ""
    if _CODE_SURE.search(first) or _CODE_ALSO.search(first):
        return join_stem(lines)
    return _clean(" ".join(_clean(t) for t in _join_cut_words(lines)))


def question_parts(q: RawQuestion):

    """Return (stem, option texts, answer texts)."""
    stem_lines = _scrub(q.stem)
    if q.circles:
        options = [_join_option(_scrub(lines)) for lines in q.choices]
    else:
        options = _scrub([t for _, t in q.option_rows])
    if not options:
        split = _split_labelled(stem_lines)
        if split:
            stem_lines, options = split
    answers = group_answers([(y, t) for y, t in q.answer_rows if _scrub([t])], options)
    answers = _scrub(answers)
    return join_stem(stem_lines), options, answers


def _remove_side_text(sheet) -> None:
    """Lift the course sidebar and the side panel, both printed over the question column, off a page.

    Their letters are separate objects that run into the column, so they are told apart by their size:
    a size that starts at the far left and never reaches far into the page, or is found only at the far right.
    """
    sizes = {}
    for text in sheet.get_objects(filter=[pdfium_c.FPDF_PAGEOBJ_TEXT]):
        size = ctypes.c_float()
        pdfium_c.FPDFTextObj_GetFontSize(text.raw, size)
        sizes.setdefault(round(size.value, 1), []).append(text)
    for texts in sizes.values():
        lefts = [t.get_bounds()[0] for t in texts]
        if (min(lefts) < 100 and max(lefts) < 215) or min(lefts) >= 540:
            for text in texts:
                sheet.remove_obj(text)


def _remove_number(sheet, textpage, baseline: float) -> None:
    """Lift the question number off the line with this baseline: its ")" can overlap the first letter."""
    line = []
    for text in sheet.get_objects(filter=[pdfium_c.FPDF_PAGEOBJ_TEXT]):
        left, low, _, _ = text.get_bounds()
        if baseline - 3 < low < baseline + 3:
            buffer = ctypes.create_string_buffer(400)
            size = pdfium_c.FPDFTextObj_GetText(text.raw, textpage.raw,
                                                ctypes.cast(buffer, ctypes.POINTER(pdfium_c.FPDF_WCHAR)), 400)
            line.append((left, buffer.raw[:max(size - 2, 0)].decode("utf-16-le").strip(), text))
    number = []
    for _, word, text in sorted(line, key=lambda piece: piece[0]):
        number.append(text)
        if word == ")":
            for piece in number:
                sheet.remove_obj(piece)
            return
        if not word.isdecimal():
            return


def _whole_lines(img: Image.Image, top: float, bottom: float):
    """Rows of pixels (first, end) of the printed lines whose middle lies between two rows, or None.

    Lines are told apart by the white between them, so no letter or matrix is cut through.
    """
    # Darker than the faint frame around the questions, which would otherwise join every line.
    dark = img.convert("L").point(lambda v: 255 if v < 195 else 0)
    lines = []
    for y in range(dark.height):
        if not dark.crop((0, y, dark.width, y + 1)).getbbox():
            continue
        # A gap this small is inside a line, such as under the dot of an "i".
        if lines and y - lines[-1][1] <= 3:
            lines[-1][1] = y + 1
        else:
            lines.append([y, y + 1])
    kept = []
    for a, b in lines:
        ink = dark.crop((0, a, dark.width, b)).getbbox()
        # A speck on its own is dirt in one of NPTEL's pictures, never a printed line.
        if top <= (a + b) / 2 < bottom and max(b - a, ink[2] - ink[0]) > 6:
            kept.append((a, b))
    return (kept[0][0], kept[-1][1]) if kept else None


def _strip(data: bytes, page: int, left: float, top: float, bottom: float, blank: list, number: float | None = None):
    """Part of a printed page's question column as drawn, cut to its ink, or None when it is empty.

    Returns where the picture's left edge stands on the page, in its pixels, and the picture.

    Top and bottom say which printed lines belong to it: a line is kept whole when its middle lies between
    them. "number" is the baseline of a line whose question number is left out.
    """
    pdf = pypdfium2.PdfDocument(data)
    sheet = pdf[page]
    width, height = sheet.get_size()
    for icon in list(sheet.get_objects(filter=[pdfium_c.FPDF_PAGEOBJ_IMAGE])):
        low_x, low_y, high_x, high_y = icon.get_bounds()
        if low_x > 535 and high_x - low_x < 30 and high_y - low_y < 30:
            sheet.remove_obj(icon)
    # A formula can start under its option's circle, so the circles are lifted out of the picture.
    for path in list(sheet.get_objects(filter=[pdfium_c.FPDF_PAGEOBJ_PATH], max_depth=1)):
        if _is_circle(path):
            sheet.remove_obj(path)
    _remove_side_text(sheet)
    if number is not None:
        _remove_number(sheet, sheet.get_textpage(), number)
    sheet.gen_content()
    # A printed line can run to 565. A question that is itself a picture can be wider on both sides.
    right = 568
    for picture in sheet.get_objects(filter=[pdfium_c.FPDF_PAGEOBJ_IMAGE]):
        low_x, low_y, high_x, high_y = picture.get_bounds()
        if high_x - low_x > 30 and low_x >= 140 and low_y < top and high_y > bottom:
            left, right = min(left, low_x), max(right, high_x)
    # A line can reach past either edge, so more is drawn than asked, though not into the page's margins.
    high_edge, low_edge = max(top, min(top + 40, 808)), min(bottom, max(bottom - 40, 34))
    img = sheet.render(scale=2, crop=(left, low_edge, width - right, height - high_edge)).to_pil().convert("RGB")
    pdf.close()
    for x, high, low in blank:  # the "1 point" label beside a question's first line
        ImageDraw.Draw(img).rectangle(((x - left) * 2, (high_edge - high) * 2, img.width, (high_edge - low) * 2),
                                      fill="white")
    rows = _whole_lines(img, (high_edge - top) * 2, (high_edge - bottom) * 2)
    if not rows:
        return None
    img = ImageOps.expand(img.crop((0, rows[0], img.width, rows[1])), border=(0, 8), fill="white")
    ink = ImageOps.invert(img.convert("L")).point(lambda v: 255 if v > 24 else 0).getbbox()
    if not ink:
        return None
    start = max(ink[0] - 8, 0)
    img = img.crop((start, max(ink[1] - 8, 0), min(ink[2] + 8, img.width), min(ink[3] + 8, img.height)))
    return round(left * 2) + start, img


def drawn_parts(data: bytes, q: RawQuestion, part: str) -> list:
    """(pixel hash, picture) of a question's stem, or of each of its options, exactly as printed.

    For formulas and tables whose text does not survive reading. A stem may take one strip per page.
    """
    def strips(start, stop, left, blank=(), number=None) -> list:
        """The column between two places (page, height), in one strip for each page it runs over."""
        found = []
        for page in range(start[0], stop[0] + 1):
            top = start[1] if page == start[0] else 808
            bottom = stop[1] if page == stop[0] else 34
            first = page == start[0]
            cut = (_strip(data, page, left, top, bottom, blank if first else [], number if first else None)
                   if top > bottom else None)
            if cut is not None:
                found.append(cut)
        # Each strip is cut to its own ink, so a later page's indented lines would otherwise move to the margin.
        margin = min((x for x, _ in found), default=0)
        found = [ImageOps.expand(img, border=(x - margin, 0, 0, 0), fill="white") for x, img in found]
        return [(pixel_hash(img), img) for img in found]

    if part == "stem":
        page, top, stem_x, label_x, label_y = q.top
        # The stem's text can start on the row below its number, left of where the circles suggest.
        stem_x = min((x for x in q.stem_xs if x), default=stem_x or q.circles[0][3] - 9)
        label = [(label_x - 2, top + 4, label_y - 3)]  # down past the "p" of "point"
        return strips((page, top + 4), (q.circles[0][0], q.circles[0][1] + 2), stem_x - 2, label, label_y)
    out = []
    for k, (page, top, _, right) in enumerate(q.circles):
        below = q.circles[k + 1][:2] if k + 1 < len(q.circles) else q.end
        found = strips((page, top + 2), (below[0], below[1] + 2), right - 20)
        if not found:
            raise ValueError(f"question {q.number}: nothing is drawn beside option {k + 1}")
        out.append(stack_pictures(found))
    return out


def stack_pictures(pictures: list) -> tuple:
    """(pixel hash, picture) of one option's pictures, set under each other as they are printed."""
    if len(pictures) == 1:
        return pictures[0]
    images = [img for _, img in pictures]
    out = Image.new("RGB", (max(i.width for i in images), sum(i.height for i in images)), "white")
    top = 0
    for img in images:
        out.paste(img, (0, top))
        top += img.height
    return pixel_hash(out), out


def region_picture(data: bytes, page: int, top: float, bottom: float) -> tuple:
    """(pixel hash, picture) of a full-width strip of a printed page's question column, as drawn.

    For a table whose text loses its columns when read. Heights are in page points from the foot.
    """
    pdf = pypdfium2.PdfDocument(data)
    sheet = pdf[page]
    width, height = sheet.get_size()
    # The page's floating share buttons stand over the right edge of wide tables.
    for icon in list(sheet.get_objects(filter=[pdfium_c.FPDF_PAGEOBJ_IMAGE])):
        left, low, right, high = icon.get_bounds()
        if left > 535 and right - left < 30 and high - low < 30:
            sheet.remove_obj(icon)
    sheet.gen_content()
    img = sheet.render(scale=2, crop=(148, bottom, width - 562, height - top)).to_pil().convert("RGB")
    pdf.close()
    return pixel_hash(img), img


def webp_bytes(img: Image.Image) -> bytes:
    buf = io.BytesIO()
    img.save(buf, "WEBP", lossless=True, method=6)
    return buf.getvalue()
