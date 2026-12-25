"""Turn a parsed assignment page into candidate questions.

Everything a page must satisfy before any of its questions are kept is checked
here: the due date has passed, it is not a programming assignment, it came
from an NPTEL address, and each question has an accepted answer that is one of
its printed options.
"""
from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from pathlib import Path

from pypdf.errors import PyPdfError

from . import SCHEMA_VERSION
from .htmlparse import parse_html
from .pdfparse import (ParsedPage, drawn_parts, lead_text, parse_pdf, question_parts, region_picture,
                       stack_pictures, webp_bytes)
from .text import normalise, option_key, question_id, to_markdown

IST = timezone(timedelta(hours=5, minutes=30))
ROOT = Path(__file__).resolve().parent.parent
NPTEL_HOSTS = ("nptel.ac.in", "swayam.gov.in")
RUN_IN_URL = re.compile(r"(noc\d{2})[_-]([a-z]+\d+)", re.I)


class Refused(Exception):
    """A whole page is not imported; the message says why."""


@dataclass
class Result:
    candidates: list = field(default_factory=list)   # question records
    images: dict = field(default_factory=dict)        # repo-relative path -> WebP bytes
    skipped: list = field(default_factory=list)       # {"where": ..., "reason": ...}


def load_registry(path: Path | None = None) -> dict:
    return json.loads((path or ROOT / "courses.json").read_text(encoding="utf-8"))


def credit_line(course: dict) -> str:
    return (f"{course['title']}, {course['instructor']}, {course['institute']}. "
            "Source: NPTEL (nptel.ac.in). Licensed CC BY-NC-SA 4.0.")


def run_from_url(url: str) -> str | None:
    m = RUN_IN_URL.search(url or "")
    return f"{m.group(1).lower()}-{m.group(2).lower()}" if m else None


def course_for_run(registry: dict, run: str) -> str | None:
    for cid, c in registry["courses"].items():
        if run in c.get("runs", []):
            return cid
    return None


def check_due(due: str | None, now: datetime) -> None:
    if not due:
        raise Refused("no due date on the page, so it cannot be shown to have passed")
    due_dt = datetime.strptime(due, "%Y-%m-%d %H:%M").replace(tzinfo=IST)
    if now < due_dt:
        raise Refused(f"due date {due} IST has not passed yet")


def _nptel_url(url: str | None) -> bool:
    m = re.match(r"^https://([^/]+)/", url or "")
    return bool(m) and any(m.group(1) == h or m.group(1).endswith("." + h) for h in NPTEL_HOSTS)


_LABEL = re.compile(r"^\(?([a-dA-D])[.)]\s+")


def strip_labels(options: list, answers: list):
    """Remove "a) " style labels some courses print before every option and answer."""
    found = [_LABEL.match(o) for o in options]
    placed = sum(bool(m) and m.group(1).lower() == want for m, want in zip(found, "abcd"))
    # NPTEL sometimes mistypes or leaves out one of the four.
    if len(options) <= 4 and placed >= max(len(options) - 1, 2):
        options = [_LABEL.sub("", o) for o in options]
        answers = [_LABEL.sub("", a) for a in answers]
    return options, answers


def _despace(text: str) -> str:
    return re.sub(r"\s+", "", normalise(text))


def _match_option(answer: str, options: list):
    """Index of the option an accepted answer names, or None.

    Italic answers on some pages are printed letter by letter, so the text read
    back has spaces inside words ("s . u p p e r ( )"). The options are in a
    plain font and read cleanly, so the answer is matched to an option with all
    spaces removed, and only when exactly one option fits.
    """
    exact = [i for i, o in enumerate(options) if normalise(o) == normalise(answer)]
    if len(exact) == 1:
        return exact[0]
    loose = [i for i, o in enumerate(options) if _despace(o) == _despace(answer)]
    if len(loose) > 1:
        loose = [i for i in loose if re.sub(r"\s+", "", options[i]) == re.sub(r"\s+", "", answer)]
    return loose[0] if len(loose) == 1 else None


def _match_cut(lines: list, options: list):
    """Index of the one option that accepted-answer lines cut off at the page's edge were cut from, or None."""
    lines = [_despace(line) for line in lines]
    if not lines or len(lines[0]) < 40:
        return None
    hits = []
    for i, option in enumerate(map(_despace, options)):
        at = len(lines[0]) if option.startswith(lines[0]) else -1
        for line in lines[1:]:
            found = option.find(line, at) if at >= 0 else -1
            at = found + len(line) if found >= 0 else -1
        if at >= 0:
            hits.append(i)
    return hits[0] if len(hits) == 1 else None


def load_shared() -> dict:
    return json.loads((ROOT / "nptelbank" / "shared.json").read_text(encoding="utf-8"))


def unsplit(words: list, text: str) -> str:
    """Close the gap the PDF reader puts inside a word or number whose letters are printed apart."""
    for word in words:
        text = re.sub(r"\s?".join(map(re.escape, word)), lambda _: word, text)
    return text


def add_shared(parts: list, stem: str, images: list, questions: dict, pdf: bytes | None) -> tuple:
    """Put before a question what NPTEL prints for it elsewhere on the page. See shared.json."""
    texts, pictures = [], []
    for part in parts:
        if "text" in part:
            texts.append(part["text"])
        elif "picture" in part:
            pictures.append(region_picture(pdf, *part["picture"]))
        elif {"drawn", "answer", "unsplit"} & part.keys():
            continue
        elif "above" in part:
            q = questions[part["above"]]
            texts.append(lead_text(q.lead_rows))
            pictures += q.lead_images
        else:
            q = questions[part["question"]]
            texts.append(f"From question {q.number}:\n{question_parts(q)[0]}")
            pictures += q.images
    pictures = list({h: (h, img) for h, img in pictures + images}.values())
    return "\n\n".join([t for t in texts if t] + [stem]), pictures


def build(parsed: ParsedPage, *, course_id: str, course: dict, run: str, week: int,
          assignment: int | None, source_url: str, origin: str, now: datetime,
          pdf: bytes | None = None) -> Result:
    # Not the word alone: a quiz can be about Dynamic Programming.
    if (re.search(r"programming[\s-]*(assignment|task)", parsed.heading, re.I) or "progassignment" in source_url
            or any("progassignment" in u for u in parsed.urls)):
        raise Refused("programming assignment")
    if not parsed.questions:
        raise Refused("no questions with an 'Accepted Answers:' block")
    if not _nptel_url(source_url):
        raise Refused(f"source URL is not an NPTEL address: {source_url!r}")
    check_due(parsed.due, now)

    res = Result()
    due_date = parsed.due.split()[0]
    # The HTML reader does not read what a page's questions share, and an upload may not name its assignment.
    shared = load_shared().get(f"{run}_Week_{week:02d}_Assignment_{assignment or 0:02d}", {}) if pdf else {}
    questions = {q.number: q for q in parsed.questions}
    for q in parsed.questions:
        where = f"{run} week {week} assignment {assignment} question {q.number}"
        entry = shared.get(str(q.number), [])
        if isinstance(entry, str):
            res.skipped.append({"where": where, "reason": entry})
            continue
        if origin == "upload":
            # These were read off the archived print; a student's print can break its pages or order its
            # options differently.
            entry = [part for part in entry if not {"picture", "drawn", "answer"} & part.keys()]
        stem, options, answers = question_parts(q)
        words = [part["unsplit"] for part in entry if "unsplit" in part]
        stem = unsplit(words, stem)
        options = [unsplit(words, o) for o in options]
        answers = [unsplit(words, a) for a in answers]
        options, answers = strip_labels(options, answers)
        drawn = {part["drawn"] for part in entry if "drawn" in part} if q.circles else set()
        choices = [stack_pictures(group) if group else None for group in q.choice_images]
        pictured = any(choices)
        # An answer that is a picture is the option that shows the same one.
        by_picture = pictured and len(q.answer_images) == 1
        # An answer that cannot be read as text or matched as a picture is given in shared.json.
        given = next((part["answer"] for part in entry if "answer" in part), None) if "options" in drawn else None
        if not answers and not by_picture and not given:
            res.skipped.append({"where": where, "reason": "no accepted answer"})
            continue
        if q.option_images:
            res.skipped.append({"where": where, "reason": "options are pictures"})
            continue
        if not stem and not q.images and "stem" not in drawn:
            res.skipped.append({"where": where, "reason": "empty stem"})
            continue
        if options and not pictured and "options" not in drawn and all(re.fullmatch(r"[a-dA-D]\s*[.)]?", o.strip()) for o in options):
            res.skipped.append({"where": where, "reason": "options are only letters: the question is a picture"})
            continue
        # The site mirrors the NPTEL exam: one correct answer among four options.
        if len(options) != 4:
            res.skipped.append({"where": where, "reason": f"not exam format: {len(options)} options, 4 required"})
            continue
        if given:
            hit = [ord(given) - 97]
        elif by_picture:
            hit = [i for i, c in enumerate(choices) if c and c[0] == q.answer_images[0][0]] or [None]
        else:
            hit = [_match_option(a, options) for a in answers]
            if None in hit:
                whole = _match_option(" ".join(answers), options)
                whole = _match_cut(answers, options) if whole is None else whole
                hit = hit if whole is None else [whole]
        if None in hit or len(set(hit)) != len(hit):
            res.skipped.append({"where": where, "reason": "accepted answer is not one of the options",
                                "answers": answers})
            continue
        if len(hit) != 1:
            res.skipped.append({"where": where, "reason": "not exam format: more than one accepted answer"})
            continue
        own = q.images
        if "stem" in drawn:
            stem, own = "", drawn_parts(pdf, q, "stem")
        if "options" in drawn:
            options, choices = [""] * len(options), drawn_parts(pdf, q, "options")
        stem, pictures = add_shared(entry, stem, own, questions, pdf)
        qtype = "single"
        opts, keys = [], []
        for i, (o, choice) in enumerate(zip(options, choices or [None] * len(options))):
            opts.append({"id": chr(97 + i), "text": to_markdown(o)})
            if choice:
                opts[-1]["image"] = f"data/images/{course_id}/{choice[0]}.webp"
                res.images[opts[-1]["image"]] = webp_bytes(choice[1])
            keys.append(option_key(o, choice and choice[0]))
        accepted = [opts[hit[0]]["id"]]
        image_paths = []
        for h, img in pictures:
            rel = f"data/images/{course_id}/{h}.webp"
            res.images[rel] = webp_bytes(img)
            image_paths.append(rel)
        qid = question_id(stem, keys, [Path(p).stem for p in image_paths])
        res.candidates.append({
            "id": qid,
            "courseId": course_id,
            "type": qtype,
            "stem": to_markdown(stem),
            "options": opts,
            "accepted": accepted,
            "runs": [{"run": run, "week": week, "assignment": assignment, "number": q.number,
                      "due": due_date, "sourceUrl": source_url, "origin": origin}],
            "sourceUrl": source_url,
            "images": image_paths,
            "topic": f"week-{week:02d}",
            "credit": credit_line(course),
        })
    return res


ARCHIVE_NAME = re.compile(r"^(?P<run>[a-z]+\d{2}-[a-z]+\d+)_Week_(?P<week>\d+)_Assignment_(?P<n>\d+)\.pdf$", re.I)
ARCHIVE_BASE = "https://archive.nptel.ac.in/content/storage2/courses/downloads_new"


def archive_url(course_id: str, filename: str) -> str:
    return f"{ARCHIVE_BASE}/{course_id}/{filename}"


def read_pdf(data: bytes) -> ParsedPage:
    """parse_pdf, with a damaged file (the archive holds truncated copies) refused rather than fatal."""
    try:
        return parse_pdf(data)
    except PyPdfError as e:
        raise Refused(f"unreadable PDF: {e}") from None


def import_archive_pdf(data: bytes, course_id: str, filename: str, registry: dict, now: datetime) -> Result:
    m = ARCHIVE_NAME.match(filename)
    if not m:
        raise Refused(f"unexpected archive file name: {filename}")
    course = registry["courses"].get(course_id)
    if not course:
        raise Refused(f"course {course_id} is not in courses.json")
    parsed = read_pdf(data)
    run = m.group("run").lower()
    week = int(m.group("week"))
    return build(parsed, course_id=course_id, course=course, run=run, week=week,
                 assignment=int(m.group("n")), source_url=archive_url(course_id, filename),
                 origin="archive", now=now, pdf=data)


def import_student_file(path: Path, registry: dict, now: datetime, *, course_id: str | None = None,
                        source_url: str | None = None, assignment: int | None = None) -> Result:
    """Import a student's printed-to-PDF or saved-as-HTML assignment page."""
    raw = path.read_bytes()
    if path.suffix.lower() == ".pdf":
        parsed = read_pdf(raw)
        url = source_url or next((u for u in parsed.urls if _nptel_url(u)), None)
    else:
        parsed, url_found = parse_html(raw.decode("utf-8", errors="replace"), path.parent)
        url = source_url or url_found
    if not url:
        raise Refused("no NPTEL source URL found on the page; pass --source-url")
    run = run_from_url(url)
    if not run:
        raise Refused(f"cannot read a run code such as noc20-cs35 from {url}")
    cid = course_id or course_for_run(registry, run)
    if not cid or cid not in registry["courses"]:
        raise Refused(f"run {run} is not listed in courses.json; add the course first")
    if parsed.week is None:
        raise Refused("cannot read the week from the page")
    # The page heading counts assignments across the course ("Assignment 2" on
    # a week 2 quiz), not within the week, so it is not used.
    n = assignment
    return build(parsed, course_id=cid, course=registry["courses"][cid], run=run, week=parsed.week,
                 assignment=n, source_url=url, origin="upload", now=now,
                 pdf=raw if path.suffix.lower() == ".pdf" else None)


def write_images(res: Result, root: Path) -> None:
    for rel, blob in res.images.items():
        target = root / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(blob)


def save_candidates(results: list, path: Path) -> None:
    out = {"schemaVersion": SCHEMA_VERSION, "candidates": [], "skipped": []}
    for r in results:
        out["candidates"] += r.candidates
        out["skipped"] += r.skipped
    path.write_text(json.dumps(out, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
