"""Read a student's saved NPTEL assignment page (File > Save page as).

A question is found from its "Accepted Answers:" text: the question block is
the largest element that holds exactly one such text. Options are the text
beside each radio or checkbox input; the stem is the text before the first
input. Picture stems are read from <img> tags with an inline data URI or a
file saved beside the page.
"""
from __future__ import annotations

import base64
import io
import re
from pathlib import Path

from bs4 import BeautifulSoup, Comment, NavigableString, Tag
from PIL import Image

from .pdfparse import FEEDBACK, POINTS, ParsedPage, RawQuestion, pixel_hash, to_rgb

ANCHOR_TEXT = re.compile(r"^\s*Accepted Answers?:?\s*$", re.I)
BLOCKS = {"p", "div", "li", "tr", "td", "label", "ul", "ol", "table", "section", "h1", "h2", "h3", "h4",
          "h5", "h6", "dd", "dt", "pre", "br"}
MIN_IMAGE_PX = 24


def _tokens(root: Tag, base_dir: Path):
    """Flatten a block to ('text', s), ('input',) and ('img', PIL image) tokens in page order."""
    out: list = []
    line: list[str] = []

    def flush():
        s = re.sub(r"\s+", " ", " ".join(line)).strip()
        line.clear()
        if s:
            out.append(("text", s))

    def walk(node):
        for ch in node.children:
            if isinstance(ch, Comment):
                continue
            if isinstance(ch, NavigableString):
                line.append(str(ch))
            elif isinstance(ch, Tag):
                if ch.name in ("script", "style"):
                    continue
                if ch.name == "input" and (ch.get("type") or "").lower() in ("radio", "checkbox"):
                    flush()
                    out.append(("input",))
                    continue
                if ch.name == "img":
                    flush()
                    img = _load_image(ch.get("src") or "", base_dir)
                    if img is not None and min(img.size) >= MIN_IMAGE_PX:
                        out.append(("img", img))
                    continue
                if ch.name in BLOCKS:
                    flush()
                walk(ch)
                if ch.name in BLOCKS:
                    flush()

    walk(root)
    flush()
    return out


def _load_image(src: str, base_dir: Path):
    try:
        if src.startswith("data:image"):
            return Image.open(io.BytesIO(base64.b64decode(src.split(",", 1)[1])))
        local = (base_dir / src.split("?")[0]).resolve()
        if not src.startswith(("http:", "https:", "//")) and base_dir.resolve() in local.parents and local.is_file():
            return Image.open(local)
    except Exception:
        return None
    return None


def _count_anchors(node: Tag) -> int:
    return len(node.find_all(string=ANCHOR_TEXT))


def _block_for(anchor: NavigableString) -> Tag:
    node = anchor.parent
    while node.parent is not None and node.parent.name not in ("body", "html", "[document]") \
            and _count_anchors(node.parent) == 1:
        node = node.parent
    return node


def parse_html(html: str, base_dir: Path) -> tuple[ParsedPage, str | None]:
    soup = BeautifulSoup(html, "html.parser")
    url = None
    for c in soup.find_all(string=lambda s: isinstance(s, Comment)):
        m = re.search(r"saved from url=\(\d+\)\s*(\S+)", c)
        if m:
            url = m.group(1)
    if url is None:
        tag = soup.find("link", rel="canonical") or soup.find("meta", property="og:url")
        url = (tag.get("href") or tag.get("content")) if tag else None
    for s in soup(["script", "style"]):
        s.decompose()
    page_text = soup.get_text("\n")
    heading = ""
    for h in soup.find_all(["h1", "h2", "h3", "title"]):
        t = re.sub(r"\s+", " ", h.get_text(" ")).strip()
        if re.search(r"assignment", t, re.I):
            heading = t
            break
    m = re.search(r"Due on\s+(\d{4}-\d{2}-\d{2}),?\s+(\d{1,2}):(\d{2})\s*IST", page_text)
    due = f"{m.group(1)} {int(m.group(2)):02d}:{m.group(3)}" if m else None
    m = re.search(r"Week\s+(\d+)", page_text)
    week = int(m.group(1)) if m else None
    title = soup.find("title")
    course_title = re.sub(r"\s+-\s+-.*$", "", title.get_text()).strip() if title else ""

    questions = []
    for anchor in soup.find_all(string=ANCHOR_TEXT):
        toks = _tokens(_block_for(anchor), base_dir)
        texts = [t for t in toks if t[0] == "text"]
        a_idx = next(i for i, t in enumerate(toks) if t[0] == "text" and ANCHOR_TEXT.match(t[1]))
        before, after = toks[:a_idx], toks[a_idx + 1:]
        fb = next((i for i, t in enumerate(before) if t[0] == "text" and FEEDBACK.match(t[1])), len(before))
        region = before[:fb]
        number = None
        cleaned = []
        for t in region:
            if t[0] == "text" and POINTS.match(t[1]):
                continue
            if t[0] == "text" and number is None:
                m = re.match(r"^(\d+)\s*\)\s*(.*)$", t[1])
                if m and not cleaned:
                    number = int(m.group(1))
                    if m.group(2):
                        cleaned.append(("text", m.group(2)))
                    continue
            cleaned.append(t)
        q = RawQuestion(number if number is not None else len(questions) + 1)
        first_input = next((i for i, t in enumerate(cleaned) if t[0] == "input"), None)
        stem_part = cleaned if first_input is None else cleaned[:first_input]
        for t in stem_part:
            if t[0] == "text":
                q.stem.append(t[1])
            elif t[0] == "img":
                h = pixel_hash(t[1])
                if not q.images or q.images[-1][0] != h:
                    q.images.append((h, to_rgb(t[1])))
        if first_input is not None:
            cur = None
            for t in cleaned[first_input:]:
                if t[0] == "input":
                    cur = []
                    q.option_rows.append((0, cur))
                elif t[0] == "text" and cur is not None:
                    cur.append(t[1])
                elif t[0] == "img":
                    q.option_images += 1
            q.option_rows = [(0, " ".join(c)) for _, c in q.option_rows if c]
        q.answer_rows = [(0, t[1]) for t in after if t[0] == "text" and not FEEDBACK.match(t[1])]
        questions.append(q)
    return ParsedPage(heading, course_title, week, due, [url] if url else [], questions, []), url
