"""Find archived assignment PDFs through the Internet Archive's CDX index.

The archive's folders cannot be listed (HTTP 403), so the index of the
Wayback Machine is the only public list of which weekly PDFs exist.
"""
from __future__ import annotations

import json
import time
import urllib.parse
import urllib.request

from .importer import ARCHIVE_NAME, archive_url

CDX = "https://web.archive.org/cdx/search/cdx"
USER_AGENT = "nptel-question-bank/0.1 (non-commercial study project)"
# nptel.ac.in served the same files before the move to archive.nptel.ac.in.
HOSTS = ("archive.nptel.ac.in", "nptel.ac.in")
PATH = "content/storage2/courses/downloads_new"


class Unavailable(Exception):
    """The index or archive answered with something other than data."""


def http_get(url: str, timeout: int = 60) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def parse_cdx_json(body: bytes) -> list[dict]:
    """Rows of a CDX `output=json` answer as dicts; anything else is Unavailable."""
    try:
        rows = json.loads(body)
    except ValueError:
        raise Unavailable("the index answered with a page instead of data (likely offline)") from None
    if not rows:
        return []
    head, *data = rows
    return [dict(zip(head, r)) for r in data]


def assignments_from_rows(rows: list[dict], course_id: str) -> list[dict]:
    """Keep 200-status assignment PDFs of the course; one entry per file name."""
    found: dict[str, dict] = {}
    for r in rows:
        if r.get("statuscode") not in ("200", None):
            continue
        parsed = urllib.parse.urlparse(r["original"])
        parts = parsed.path.split("/")
        if len(parts) < 2 or parts[-2] != course_id:
            continue
        m = ARCHIVE_NAME.match(parts[-1])
        if not m:
            continue
        key = parts[-1].lower()
        ts = r.get("timestamp", "")
        if key not in found or ts > found[key]["timestamp"]:
            found[key] = {"file": parts[-1], "url": archive_url(course_id, parts[-1]),
                          "original": r["original"], "timestamp": ts,
                          "run": m.group("run").lower(), "week": int(m.group("week")),
                          "assignment": int(m.group("n"))}
    return sorted(found.values(), key=lambda a: (a["run"], a["week"], a["assignment"]))


def discover(course_id: str, get=http_get, pause: float = 1.0) -> list[dict]:
    rows: list[dict] = []
    for host in HOSTS:
        q = urllib.parse.urlencode({
            "url": f"{host}/{PATH}/{course_id}/*", "output": "json",
            "fl": "original,timestamp,statuscode,mimetype", "filter": "statuscode:200",
            "collapse": "urlkey",
        })
        try:
            body = get(f"{CDX}?{q}")
        except OSError as e:  # URLError, HTTPError and timeouts all derive from OSError
            raise Unavailable(f"cannot read the Internet Archive index: {e}") from None
        rows += parse_cdx_json(body)
        time.sleep(pause)
    return assignments_from_rows(rows, course_id)


def snapshot_url(item: dict) -> str:
    """Raw Wayback copy of a file (id_ returns the original bytes unchanged).

    The copy is stored under the address that was crawled, which can be the
    old nptel.ac.in host rather than the archive.nptel.ac.in host of `url`.
    """
    return f"https://web.archive.org/web/{item['timestamp']}id_/{item.get('original', item['url'])}"


def fetch_pdf(item: dict, get=http_get) -> bytes:
    """Live archive first; the Wayback copy when the live file is gone."""
    last = None
    for url in (item["url"], snapshot_url(item)):
        try:
            body = get(url)
            if body[:5] == b"%PDF-":
                return body
            last = Unavailable(f"{url} did not return a PDF")
        except Exception as e:  # network errors and HTTP errors alike fall through to the copy
            last = e
    raise Unavailable(f"could not download {item['file']}: {last}")

