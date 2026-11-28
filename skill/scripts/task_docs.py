#!/usr/bin/env python3
"""The task's documents (ai_sloth tasks): a design, a decision record, a how-to, as markdown the window shows (Mermaid
blocks included, drawn by the window). <group>/docs/<slug>.md, listed in docs/index.json with {slug, title, by, at,
summary, kind, updated_by, updated_at}; kind is doc, report or plan, and the user comments on a report's or plan's lines. Sessions write them only through their tools (notepad_mcp.py → group.sh doc), so
every change says who made it and when. Also the task's notes, notes.jsonl: one line per change, the newest per id wins.

  task_docs.py list <group>                                   the index (JSON)
  task_docs.py notes <group>                                  the task's notes (JSON)
  task_docs.py add <group> <by> <title> <text> [<summary> [<kind>]]   a new document; prints its index entry
  task_docs.py update <group> <by> <slug> <text> [<summary>]  replace a document's text; prints its index entry"""
import fcntl
import json
import os
import re
import sys
import tempfile
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path

MAX = 200_000  # characters in one document
NOTE_MAX = 5000


def now():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def folder(g):
    d = Path(g) / "docs"
    d.mkdir(exist_ok=True)
    return d


@contextmanager
def locked(g):
    fd = os.open(folder(g) / ".lock", os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX)
        yield
    finally:
        os.close(fd)


def put(path, text):
    fd, tmp = tempfile.mkstemp(prefix=".doc.", dir=path.parent)
    with os.fdopen(fd, "w") as fh:
        fh.write(text)
    os.replace(tmp, path)


def index(g):
    try:
        out = json.loads((folder(g) / "index.json").read_text())
        return out if isinstance(out, list) else []
    except (OSError, ValueError):
        return []


def slug_for(title, taken):
    base = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")[:60].strip("-") or "doc"
    slug, n = base, 2
    while slug in taken:
        slug, n = f"{base}-{n}", n + 1
    return slug


def problems(title, text):
    return ([] if str(title or "").strip() else ["A document needs a title."]) + \
           ([] if str(text or "").strip() else ["A document needs its text, as markdown."]) + \
           ([f"A document is {MAX} characters at most; split it."] if len(str(text or "")) > MAX else [])


def add(g, by, title, text, summary="", kind="doc"):
    bad = problems(title, text)
    if bad:
        return None, " ".join(bad)
    with locked(g):
        idx = index(g)
        entry = {"slug": slug_for(str(title), {e.get("slug") for e in idx}), "title": str(title).strip()[:120], "by": by, "at": now(),
                 "summary": str(summary or "").strip()[:300], "kind": kind, "updated_by": None, "updated_at": None}
        put(folder(g) / f"{entry['slug']}.md", str(text))
        put(folder(g) / "index.json", json.dumps(idx + [entry], indent=1) + "\n")
    return entry, None


def update(g, by, slug, text, summary=None):
    bad = problems("x", text)
    if bad:
        return None, " ".join(bad)
    with locked(g):
        idx = index(g)
        entry = next((e for e in idx if e.get("slug") == slug), None)
        if entry is None:
            return None, f"There is no document {slug}; the documents are: {', '.join(e['slug'] for e in idx) or 'none'}."
        entry.update(updated_by=by, updated_at=now(), **({"summary": str(summary).strip()[:300]} if summary else {}))
        put(folder(g) / f"{slug}.md", str(text))
        put(folder(g) / "index.json", json.dumps(idx, indent=1) + "\n")
    return entry, None


def notes(g):
    """The task's notes as they stand: the newest line per id of notes.jsonl ({id, at, by, body, status, file, line}),
    deleted ones left out."""
    rows = {}
    try:
        lines = (Path(g) / "notes.jsonl").read_text().splitlines()
    except OSError:
        lines = []
    for line in lines:
        try:
            row = json.loads(line)
        except ValueError:
            continue
        if isinstance(row, dict) and isinstance(row.get("id"), str):
            rows[row["id"]] = row
    return [r for r in rows.values() if r.get("status") != "deleted"]


def note_write(g, row):
    with open(Path(g) / "notes.jsonl", "a") as f:
        f.write(json.dumps(row, ensure_ascii=False) + "\n")
    return row, None


def note_add(g, by, body, file=None, line=None):
    """A note on the task, or on one line of a file in the task's folder; open until it is done. (row, None) or (None, why)."""
    import comments
    body = str(body or "").strip()
    if not body or len(body) > NOTE_MAX:
        return None, f"A note needs words, and not more than {NOTE_MAX} characters."
    if file is not None or line is not None:
        lines, why = comments.lines_of(g, str(file), None) if file else (None, "no file")
        if why or type(line) is not int or not 1 <= line <= len(lines):
            return None, "A note on a file belongs to a line of a file in the task's folder, as app/src/a.ts and 12."
    with locked(g):
        ids = [int(n["id"][1:]) for n in notes(g) if re.fullmatch(r"n\d+", n["id"])]
        return note_write(g, {"id": f"n{max(ids, default=0) + 1}", "at": now(), "by": by, "body": body, "status": "open",
                              **({"file": file, "line": line} if file else {})})


def note_do(g, id, action, text=""):
    """done, reopen, delete or edit (with text): a new line for the note; (row, None) or (None, why)."""
    row = next((n for n in notes(g) if n["id"] == id), None)
    if not row:
        return None, f"There is no note {id}."
    if action == "edit" and not (str(text or "").strip() and len(text) <= NOTE_MAX):
        return None, f"A note needs words, and not more than {NOTE_MAX} characters."
    change = {"done": {"status": "done"}, "reopen": {"status": "open"}, "delete": {"status": "deleted"}, "edit": {"body": str(text or "").strip()}}.get(action)
    if change is None:
        return None, "That action is not known."
    return note_write(g, {**row, **change})


def main(argv):
    cmd, g = (argv[0], Path(argv[1])) if len(argv) >= 2 else ("", None)
    if cmd in ("list", "notes") and len(argv) == 2:
        print(json.dumps(index(g) if cmd == "list" else notes(g)))
        return 0
    if cmd == "add" and len(argv) in (5, 6, 7):
        out, why = add(g, argv[2], argv[3], argv[4], *argv[5:])
    elif cmd == "update" and len(argv) in (5, 6):
        out, why = update(g, argv[2], argv[3], argv[4], argv[5] if len(argv) == 6 else None)
    else:
        print(__doc__, file=sys.stderr)
        return 2
    print(json.dumps(out if out else {"problems": [why]}))
    return 0 if out else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
