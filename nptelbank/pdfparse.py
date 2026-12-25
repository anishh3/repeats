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
import pypdfium2
import pypdfium2.raw as pdfium_c
from PIL import Image
from pypdf._cmap import build_char_map

# pypdf logs a warning for every tiny masked bullet image on these pages.
logging.getLogger("pypdf").setLevel(logging.ERROR)

POINTS = re.compile(r"^\d+(\.\d+)?\s+points?$", re.I)
FEEDBACK = re.compile(r"^(No, the answer is incorrect|Yes, the answer is correct|Partially correct|Score:)", re.I)
ANCHOR = re.compile(r"^Accepted Answers?:?", re.I)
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
    stem: list = field(default_factory=list)          # from a PDF, one printed line each
    option_rows: list = field(default_factory=list)  # (y, text)
    answer_rows: list = field(default_factory=list)  # (y, text)
    images: list = field(default_factory=list)       # (pixel hash, RGB image) in the stem
    option_images: int = 0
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


def _printed_lines(page) -> list:
    """The page's printed lines, top to bottom, as (left to right) runs (x, text, space width).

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
            # A font named inside a form XObject is not in the page's own list.
            # Indexing follows a list stored as a reference; .get would hand back the reference.
            resources = page["/Resources"]
            if "/Font" not in resources or name not in resources["/Font"]:
                return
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
        if not text.strip():
            return
        x, y = _position(cm, tm)
        space = space_width * size * tm[0] * cm[0]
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
        found = []
        for text in q.stem:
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
        q.stem = [" " * (round((f[0] - edge) / f[1]) if f else 0) + t for t, f in zip(q.stem, found)]


def _collect(reader: pypdf.PdfReader):
    rows: list[Row] = []
    images: list[tuple] = []  # (page, top_y, x, PIL image)
    urls: list[str] = []
    for pno, page in enumerate(reader.pages):
        height = float(page.mediabox.height)
        pieces = []
        placements = []

        drawn = None  # where the piece of text now being read began, and the scale of its height

        def on_text(text, cm, tm, fd, fs):
            nonlocal drawn
            (at, scale), drawn = drawn or _drawn(cm, tm), None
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
        for x, y, fs, _, text in _read_matrices(_read_tall_matrices(_join_subscripts(_raise_powers(pieces)))):
            # Print date and title, footer URL and page counter lie in the page margin.
            if y < 30 or y > height - 30:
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
    return re.sub(r"[^\S\n]+", " ", text).strip()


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
    if q.option_rows or len(q.stem) < 2 or _split_labelled(_scrub(q.stem)):
        return
    indent = min(q.stem_xs[1:])
    after = max(i for i, x in enumerate(q.stem_xs) if i and x <= indent + 5) + 1
    q.option_rows = [(0, t) for t in q.stem[after:]]
    del q.stem[after:]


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
    content = _without_cut_lines([r for r in content if r.text])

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

    lead: list = []          # rows of the shared text above the next question
    lead_images: list = []

    def add_image(to, pil):
        h = pixel_hash(pil)
        if not to or to[-1][0] != h:
            to.append((h, to_rgb(pil)))

    def attach_images_before(page, y):
        nonlocal ii
        while ii < len(img_iter) and (img_iter[ii][0], -img_iter[ii][1]) < (page, -y):
            _, _, x, pil = img_iter[ii]
            ii += 1
            if x < left:
                continue
            if lead:
                add_image(lead_images, pil)
            elif cur is None:
                continue
            elif phase == "stem":
                add_image(cur.images, pil)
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
            cur.stem_xs.append(stem_x)
            cur.lead_rows, cur.lead_images = lead, lead_images
            lead, lead_images = [], []
            questions.append(cur)
            phase = "stem"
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
                cur.stem_xs.append(r.x)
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


def _join_cut_numbers(lines: list) -> list:
    """Put back together each number that NPTEL's page cuts in two at the end of a full line."""
    out = lines[:1]
    for above, line in zip(lines, lines[1:]):
        if _CUT_IN_NUMBER.fullmatch(above.strip()) and line.strip()[:1].isdecimal():
            out[-1] += line.strip()
        else:
            out.append(line)
    return out


def join_stem(lines: list) -> str:
    """Join a stem's printed lines: wrapped sentences with a space, program code line by line."""
    lines = _join_cut_numbers(lines)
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
