"""Command line: discover, import-archive, import-file, merge, validate."""
from __future__ import annotations

import argparse
import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

from . import cdx, importer, merge, validate

ROOT = Path(__file__).resolve().parent.parent


def _now(arg: str | None) -> datetime:
    if not arg:
        return datetime.now(timezone.utc)
    dt = datetime.fromisoformat(arg)
    return dt if dt.tzinfo else dt.replace(tzinfo=importer.IST)


def cmd_discover(a) -> int:
    try:
        if a.cdx_json:
            rows = cdx.parse_cdx_json(Path(a.cdx_json).read_bytes())
            items = cdx.assignments_from_rows(rows, a.course_id)
        else:
            items = cdx.discover(a.course_id)
    except cdx.Unavailable as e:
        print(f"cannot read the Internet Archive index: {e}", file=sys.stderr)
        return 2
    Path(a.out).write_text(json.dumps(items, indent=1) + "\n", encoding="utf-8")
    print(f"{len(items)} assignment PDFs for {a.course_id} -> {a.out}")
    return 0


def cmd_import_archive(a) -> int:
    registry = importer.load_registry()
    now = _now(a.now)
    items = json.loads(Path(a.items).read_text(encoding="utf-8"))
    cache = Path(a.cache)
    cache.mkdir(parents=True, exist_ok=True)
    results = []
    for it in items:
        f = cache / f"{a.course_id}-{it['file']}"
        try:
            if not f.exists():
                f.write_bytes(cdx.fetch_pdf(it))
                time.sleep(a.pause)
            res = importer.import_archive_pdf(f.read_bytes(), a.course_id, it["file"], registry, now)
        except (importer.Refused, cdx.Unavailable) as e:
            print(f"skip {it['file']}: {e}")
            results.append(importer.Result(skipped=[{"where": it["file"], "reason": str(e)}]))
            continue
        results.append(res)
        print(f"{it['file']}: {len(res.candidates)} questions, {len(res.skipped)} skipped")
    return _save(results, a)


def cmd_import_file(a) -> int:
    registry = importer.load_registry()
    results = []
    for p in a.paths:
        try:
            res = importer.import_student_file(Path(p), registry, _now(a.now), course_id=a.course_id,
                                               source_url=a.source_url, assignment=a.assignment)
        except importer.Refused as e:
            print(f"refused {p}: {e}")
            results.append(importer.Result(skipped=[{"where": str(p), "reason": str(e)}]))
            continue
        results.append(res)
        print(f"{p}: {len(res.candidates)} questions, {len(res.skipped)} skipped")
    return _save(results, a)


def _save(results, a) -> int:
    for r in results:
        importer.write_images(r, ROOT)
    importer.save_candidates(results, Path(a.out))
    for r in results:
        for s in r.skipped:
            print("  skipped:", s["where"], "-", s["reason"])
    return 0


def cmd_merge(a) -> int:
    registry = importer.load_registry()
    cands = []
    for p in a.candidates:
        cands += json.loads(Path(p).read_text(encoding="utf-8"))["candidates"]
    reports = merge.merge_into(ROOT / "data", registry, cands)
    for cid, r in reports.items():
        print(cid, {k: v for k, v in r.items() if k not in ("conflicts", "dropped")},
              f"conflicts={len(r['conflicts'])} dropped_as_ambiguous={len(r['dropped'])}")
        for c in r["conflicts"]:
            print("  CONFLICT", json.dumps(c, ensure_ascii=False))
    return 0


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="nptelbank")
    sub = ap.add_subparsers(dest="cmd", required=True)

    d = sub.add_parser("discover", help="list a course's archived assignment PDFs via the CDX index")
    d.add_argument("course_id")
    d.add_argument("--out", default="items.json")
    d.add_argument("--cdx-json", help="read a saved CDX answer instead of the network")
    d.set_defaults(fn=cmd_discover)

    i = sub.add_parser("import-archive", help="download and parse the PDFs found by discover")
    i.add_argument("course_id")
    i.add_argument("--items", default="items.json")
    i.add_argument("--cache", default=".cache/pdfs")
    i.add_argument("--out", default="candidates.json")
    i.add_argument("--now", help="ISO time; default is the real clock (assignments due later are refused)")
    i.add_argument("--pause", type=float, default=1.0, help="seconds between downloads")
    i.set_defaults(fn=cmd_import_archive)

    f = sub.add_parser("import-file", help="import a student's printed PDF or saved HTML page")
    f.add_argument("paths", nargs="+")
    f.add_argument("--course-id")
    f.add_argument("--source-url")
    f.add_argument("--assignment", type=int)
    f.add_argument("--out", default="candidates.json")
    f.add_argument("--now")
    f.set_defaults(fn=cmd_import_file)

    m = sub.add_parser("merge", help="merge candidate files into data/")
    m.add_argument("candidates", nargs="+")
    m.set_defaults(fn=cmd_merge)

    v = sub.add_parser("validate", help="check data/ against the schemas")
    v.set_defaults(fn=lambda a: validate.main())

    args = ap.parse_args(argv)
    return args.fn(args)


if __name__ == "__main__":
    sys.exit(main())
