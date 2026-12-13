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
    stem: list = field(default_factory=list)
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
    return ParsedPage(heading, course_title, week, due, urls, questions, [])


_URL = re.compile(r"\s*\(?https?://\S*\)?")
_URL_TAIL = re.compile(r"^\S{25,}$")
_LABEL_AT = re.compile(r"^\(?([a-d])[.)]\s")


def _scrub(lines: list) -> list:
    """Drop the search-engine links NPTEL pages attach to some words, and their wrapped tails."""
    out = []
    for t in lines:
        t = _URL.sub("", t).strip()
        if t and not (_URL_TAIL.match(t) and re.search(r"[=&%/]", t)):
            out.append(t)
    return out


def _split_labelled(lines: list):
    """Split flat lines at "a)" .. "d)" labels, for pages whose options are not indented."""
    idx = []
    for want in "abcd":
        i = next((k for k in range(idx[-1] + 1 if idx else 0, len(lines))
                  if (m := _LABEL_AT.match(lines[k])) and m.group(1) == want), None)
        if i is None:
            return None
        idx.append(i)
    segs = [" ".join(lines[idx[k]:(idx[k + 1] if k < 3 else len(lines))]) for k in range(4)]
    return lines[:idx[0]], segs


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
    return _clean(" ".join(stem_lines)), options, answers


def webp_bytes(img: Image.Image) -> bytes:
    buf = io.BytesIO()
    img.save(buf, "WEBP", lossless=True, method=6)
    return buf.getvalue()
