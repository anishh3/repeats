"""Join the same question across runs and write data/<courseId>.json.

Order of matching for each incoming question of a course:
  1. exact: the same id (normalised stem, option set and pictures);
  2. near-duplicate: same pictures, stems at least STEM_SIMILARITY alike, and
     option sets at least OPTION_SIMILARITY alike, with answers that agree.
Same text with a different accepted answer is never joined; it is reported
as a conflict so a person looks at it.
"""
from __future__ import annotations

import json
from difflib import SequenceMatcher
from pathlib import Path

from . import SCHEMA_VERSION
from .text import normalise

STEM_SIMILARITY = 0.92
OPTION_SIMILARITY = 0.85
LICENSE = "CC BY-NC-SA 4.0"


def _same_entry(a: dict, b: dict) -> bool:
    """The same appearance of a question; an upload leaves the assignment null,
    so a missing number matches whichever number the other entry knows."""
    return ((a["run"], a["week"], a["number"]) == (b["run"], b["week"], b["number"])
            and (a.get("assignment") is None or b.get("assignment") is None
                 or a["assignment"] == b["assignment"]))


def _answer_texts(q: dict) -> set:
    if q["type"] in ("single", "multiple"):
        by_id = {o["id"]: o.get("image") or o["text"] for o in q["options"]}
        return {normalise(by_id[a]) for a in q["accepted"]}
    return {json.dumps(a, sort_keys=True) for a in q["accepted"]}


def _ratio(a: str, b: str) -> float:
    return SequenceMatcher(None, normalise(a), normalise(b), autojunk=False).ratio()


def _option_ratio(a: dict, b: dict) -> float:
    # A picture is the same or not: the paths of two different ones are mostly alike.
    if "image" in a or "image" in b:
        return float(a.get("image") == b.get("image"))
    return _ratio(a["text"], b["text"])


def _options_similar(a: dict, b: dict) -> bool:
    ta = a["options"]
    tb = b["options"]
    if len(ta) != len(tb):
        return False
    left = list(tb)
    for t in ta:
        best = max(left, key=lambda u: _option_ratio(t, u), default=None)
        if best is None or _option_ratio(t, best) < OPTION_SIMILARITY:
            return False
        left.remove(best)
    return True


def _near(a: dict, b: dict) -> bool:
    return (a["type"] == b["type"]
            and sorted(a["images"]) == sorted(b["images"])
            and _ratio(a["stem"], b["stem"]) >= STEM_SIMILARITY
            and _options_similar(a, b))


def _answers_agree(a: dict, b: dict) -> bool:
    if a["type"] in ("single", "multiple"):
        # Near-duplicate options may be spelt differently, so each accepted
        # option of a is matched to the closest option of b.
        theirs = {o["id"]: o for o in a["options"]}
        mapped = set()
        for i in a["accepted"]:
            mapped.add(max(b["options"], key=lambda o: _option_ratio(o, theirs[i]))["id"])
        return mapped == set(b["accepted"])
    return _answer_texts(a) == _answer_texts(b)


def merge_course(existing: list, incoming: list):
    """Return (questions, report) where report counts exact, near and conflict joins."""
    questions = [json.loads(json.dumps(q)) for q in existing]
    by_id = {q["id"]: q for q in questions}
    report = {"added": 0, "exact": 0, "near": 0, "already": 0, "conflicts": [], "dropped": []}
    ambiguous: set = set()
    for cand in incoming:
        if cand["id"] in ambiguous:
            continue
        target = by_id.get(cand["id"])
        how = "exact"
        if target is None:
            # Different questions of one assignment share most of their words
            # ("region B" / "region C"), so only another run's copy can be a repeat.
            cand_runs = {r["run"] for r in cand["runs"]}
            target = next((q for q in questions if _near(q, cand)
                           and not cand_runs & {r["run"] for r in q["runs"]}), None)
            how = "near"
        if target is None:
            questions.append(cand)
            by_id[cand["id"]] = cand
            report["added"] += 1
            continue
        if not _answers_agree(target, cand):
            report["conflicts"].append({"id": target["id"], "candidate": cand["runs"][0],
                                        "kept": sorted(_answer_texts(target)),
                                        "incoming": sorted(_answer_texts(cand))})
            # The same printed text with two answers means the text does not
            # identify the question (the differing part is probably a picture
            # that was not read), so neither copy can be trusted.
            ambiguous.add(target["id"])
            continue
        fresh = [r for r in cand["runs"] if not any(_same_entry(r, k) for k in target["runs"])]
        if not fresh:
            report["already"] += 1
            continue
        target["runs"] += fresh
        report[how] += 1
    report["dropped"] = sorted(ambiguous)
    questions = [q for q in questions if q["id"] not in ambiguous]
    for q in questions:
        q["runs"].sort(key=_run_key_sort)
    questions.sort(key=lambda q: _run_key_sort(q["runs"][0]) + (q["id"],))
    return questions, report


def _run_key_sort(r: dict):
    return (r["run"], r["week"], r.get("assignment") or 0, r["number"])


def course_document(course_id: str, course: dict, questions: list) -> dict:
    return {
        "schemaVersion": SCHEMA_VERSION,
        "courseId": course_id,
        "title": course["title"],
        "instructor": course["instructor"],
        "institute": course["institute"],
        "discipline": course["discipline"],
        "license": LICENSE,
        "verification": "machine-verified",
        "questions": questions,
    }


def index_document(courses: dict, docs: dict) -> dict:
    entries = []
    for cid in sorted(docs):
        d = docs[cid]
        runs = sorted({r["run"] for q in d["questions"] for r in q["runs"]})
        repeats = sum(1 for q in d["questions"] if len({r["run"] for r in q["runs"]}) > 1)
        entries.append({
            "courseId": cid, "title": d["title"], "instructor": d["instructor"],
            "institute": d["institute"], "discipline": d["discipline"],
            "file": f"data/{cid}.json", "questionCount": len(d["questions"]),
            "repeatedQuestionCount": repeats, "runs": runs, "verification": d["verification"],
        })
    return {"schemaVersion": SCHEMA_VERSION, "license": LICENSE, "courses": entries}


def merge_into(data_dir: Path, registry: dict, candidates: list) -> dict:
    data_dir.mkdir(parents=True, exist_ok=True)
    grouped: dict[str, list] = {}
    for c in candidates:
        grouped.setdefault(c["courseId"], []).append(c)
    reports = {}
    for cid, items in grouped.items():
        path = data_dir / f"{cid}.json"
        existing = json.loads(path.read_text(encoding="utf-8"))["questions"] if path.exists() else []
        qs, rep = merge_course(existing, items)
        doc = course_document(cid, registry["courses"][cid], qs)
        path.write_text(json.dumps(doc, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
        reports[cid] = rep
    docs = {p.stem: json.loads(p.read_text(encoding="utf-8"))
            for p in sorted(data_dir.glob("*.json")) if p.name != "index.json"}
    (data_dir / "index.json").write_text(
        json.dumps(index_document(registry["courses"], docs), indent=1, ensure_ascii=False) + "\n",
        encoding="utf-8")
    return reports
