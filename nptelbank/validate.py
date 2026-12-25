"""Validate data/ against the schemas and the rules a schema cannot state.

Run by CI on every change. A question without an accepted answer or an NPTEL
source is rejected, and so is any id that is not the hash of its own text
or, for a corrected question, the id kept for that hash in kept_ids.json.
"""
from __future__ import annotations

import json
import re
from pathlib import Path

from jsonschema import Draft202012Validator

from .text import option_key, question_id

ROOT = Path(__file__).resolve().parent.parent


def _schema(name: str) -> Draft202012Validator:
    return Draft202012Validator(json.loads((ROOT / "schema" / name).read_text(encoding="utf-8")))


def _schema_errors(validator, doc, label: str) -> list[str]:
    out = []
    for e in sorted(validator.iter_errors(doc), key=lambda e: list(e.absolute_path)):
        path = "/".join(str(p) for p in e.absolute_path)
        out.append(f"{label}: {path or '(file)'}: {e.message[:200]}")
    return out


def validate_course(doc: dict, label: str, root: Path) -> list[str]:
    errors = _schema_errors(_schema("course.schema.json"), doc, label)
    if errors:
        return errors
    seen = set()
    for i, q in enumerate(doc["questions"]):
        where = f"{label}: question {i} ({q['id']})"
        if q["courseId"] != doc["courseId"]:
            errors.append(f"{where}: courseId differs from the file's course")
        if q["id"] in seen:
            errors.append(f"{where}: duplicate id")
        seen.add(q["id"])
        hashes = [Path(p).stem for p in q["images"]]
        keys = [option_key(_unmd(o["text"]), Path(o["image"]).stem if "image" in o else None) for o in q["options"]]
        if q["id"] != question_id(_unmd(q["stem"]), keys, hashes):
            errors.append(f"{where}: id is not the hash of the question's normalised text, nor kept for it in kept_ids.json")
        if q["type"] != "single" or len(q["options"]) != 4:
            errors.append(f"{where}: not NPTEL exam format (one correct answer among exactly 4 options)")
        ids = [o["id"] for o in q["options"]]
        if len(set(ids)) != len(ids):
            errors.append(f"{where}: option ids repeat")
        if q["type"] in ("single", "multiple"):
            missing = [a for a in q["accepted"] if a not in ids]
            if missing or len(set(q["accepted"])) != len(q["accepted"]):
                errors.append(f"{where}: accepted answers {q['accepted']} are not distinct option ids")
        for a in q["accepted"] if q["type"] == "numeric" else []:
            if "min" in a and a["min"] > a["max"]:
                errors.append(f"{where}: numeric range has min above max")
        if not q["stem"].strip() and not q["images"]:
            errors.append(f"{where}: empty stem and no image")
        if q["sourceUrl"] != q["runs"][0]["sourceUrl"]:
            errors.append(f"{where}: sourceUrl is not the first run's source")
        credit = q["credit"]
        for need, label2 in ((doc["title"], "course"), (doc["instructor"], "instructor"),
                             (doc["institute"], "institute"), ("NPTEL", "NPTEL")):
            if need not in credit:
                errors.append(f"{where}: credit does not name the {label2}")
        for p in _pictures(q):
            f = root / p
            if not f.is_file():
                errors.append(f"{where}: image {p} is missing")
            else:
                head = f.read_bytes()[:12]
                if not (head[:4] == b"RIFF" and head[8:12] == b"WEBP"):
                    errors.append(f"{where}: image {p} is not a WebP file")
    return errors


def _pictures(q: dict) -> list[str]:
    return q.get("images", []) + [o["image"] for o in q.get("options", []) if "image" in o]


def _unmd(text: str) -> str:
    return re.sub(r"\\([\\`*_$<>\[\]#+\-.)])", r"\1", text)


def validate_data(root: Path = ROOT) -> list[str]:
    data = root / "data"
    errors: list[str] = []
    index_path = data / "index.json"
    if not index_path.is_file():
        return ["data/index.json is missing"]
    index = json.loads(index_path.read_text(encoding="utf-8"))
    errors += _schema_errors(_schema("index.schema.json"), index, "data/index.json")
    listed = {c["courseId"]: c for c in index.get("courses", [])} if not errors else {}
    files = {p.stem: p for p in data.glob("*.json") if p.name != "index.json"}
    for cid in sorted(set(files) - set(listed)) if listed or not errors else []:
        errors.append(f"data/{cid}.json is not listed in data/index.json")
    referenced = set()
    for cid, entry in listed.items():
        path = files.get(cid)
        if path is None:
            errors.append(f"data/index.json lists {cid} but data/{cid}.json does not exist")
            continue
        doc = json.loads(path.read_text(encoding="utf-8"))
        errors += validate_course(doc, f"data/{cid}.json", root)
        if doc.get("courseId") != cid:
            errors.append(f"data/{cid}.json: courseId does not match the file name")
        if not isinstance(doc.get("questions"), list):
            continue
        if entry["questionCount"] != len(doc["questions"]):
            errors.append(f"data/index.json: {cid} lists {entry['questionCount']} questions, file has {len(doc['questions'])}")
        for q in doc["questions"]:
            referenced.update(_pictures(q))
    images_dir = data / "images"
    if images_dir.is_dir():
        for f in images_dir.rglob("*.webp"):
            rel = f.relative_to(root).as_posix()
            if rel not in referenced:
                errors.append(f"{rel}: image is not used by any question")
    return errors


def main(argv=None) -> int:
    errs = validate_data()
    for e in errs:
        print("ERROR", e)
    print(f"{len(errs)} problem(s)" if errs else "data is valid")
    return 1 if errs else 0
