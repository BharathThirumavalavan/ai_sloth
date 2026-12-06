#!/usr/bin/env python3
USAGE = """The task's documents (ai_sloth tasks): a design, a decision record, a how-to, as markdown the window shows (Mermaid
blocks included, drawn by the window). The text is <group>/docs/<slug>.md; the task database's docs table lists them
with {slug, title, by, at, summary, kind, updated_by, updated_at}; kind is doc, report or plan. Sessions write them only
through their tools, so every change says who made it and when. Also the task's notes, in the database's notes table.
A docs/index.json or notes.jsonl from before the database is read into it once, then renamed to *.migrated.

  task_docs.py list <group>                                   the index (JSON)
  task_docs.py notes <group>                                  the task's notes (JSON)
  task_docs.py add <group> <by> <title> <text> [<summary> [<kind>]]   a new document; prints its index entry
  task_docs.py update <group> <by> <slug> <text> [<summary>]  replace a document's text; prints its index entry"""
import json
import os
import re
import sys
from pathlib import Path

import db
import disk
from disk import now, save

MAX = 200_000
NOTE_MAX = 5000
ENTRY = "slug, title, by, at, summary, kind, updated_by, updated_at"
KINDS = ("doc", "report", "plan", "handoff")


def folder(g):
    d = Path(g) / "docs"
    d.mkdir(exist_ok=True)
    return d


def locked(g):
    return disk.locked(folder(g) / ".lock")


def migrate(g, c):
    old_index, old_notes = folder(g) / "index.json", Path(g) / "notes.jsonl"
    if old_index.exists():
        try:
            idx = json.loads(old_index.read_text())
        except (OSError, ValueError):
            idx = []
        with c:
            for e in idx if isinstance(idx, list) else []:
                slug = e.get("slug") if isinstance(e, dict) else None
                if isinstance(slug, str) and re.fullmatch(r"[a-z0-9-]+", slug):
                    c.execute(f"INSERT OR IGNORE INTO docs (path, {ENTRY}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                              (f"docs/{slug}.md", slug, str(e.get("title") or slug), str(e.get("by") or "user"), e.get("at") or now(),
                               str(e.get("summary") or ""), e.get("kind") if e.get("kind") in KINDS else "doc", e.get("updated_by"), e.get("updated_at")))
    if old_notes.exists():
        with c:
            for n in disk.latest_rows(old_notes):
                if str(n.get("body") or "").strip():
                    file, line = (n.get("file"), n.get("line")) if isinstance(n.get("file"), str) and type(n.get("line")) is int else (None, None)
                    c.execute("INSERT OR IGNORE INTO notes (id, at, by, body, status, file, line) VALUES (?, ?, ?, ?, ?, ?, ?)",
                              (n["id"], n.get("at") or now(), str(n.get("by") or "user"), str(n["body"]),
                               n.get("status") if n.get("status") in ("open", "done", "deleted") else "open", file, line))
    for f in (old_index, old_notes):
        try:
            os.replace(f, f.with_name(f.name + ".migrated"))
        except OSError:
            pass


def query(g, fn):
    return db.with_task(g, lambda c: (migrate(g, c), fn(c))[1])


def index(g):
    return query(g, lambda c: db.rows(c, f"SELECT {ENTRY} FROM docs ORDER BY rowid"))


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
    kind = kind or "doc"
    bad = problems(title, text) + ([] if kind in KINDS else [f"A document's kind is one of {', '.join(KINDS)}."])
    if bad:
        return None, " ".join(bad)
    with locked(g):
        entry = {"slug": slug_for(str(title), {e["slug"] for e in index(g)}), "title": str(title).strip()[:120], "by": by, "at": now(),
                 "summary": str(summary or "").strip()[:300], "kind": kind, "updated_by": None, "updated_at": None}
        save(folder(g) / f"{entry['slug']}.md", str(text))
        db.with_task(g, lambda c: db.insert(c, "docs", {**entry, "path": f"docs/{entry['slug']}.md"}))
    return entry, None


def update(g, by, slug, text, summary=None):
    bad = problems("x", text)
    if bad:
        return None, " ".join(bad)
    with locked(g):
        idx = index(g)
        if slug not in {e["slug"] for e in idx}:
            return None, f"There is no document {slug}; the documents are: {', '.join(e['slug'] for e in idx) or 'none'}."
        save(folder(g) / f"{slug}.md", str(text))

        def go(c):
            with c:
                c.execute("UPDATE docs SET updated_by = ?, updated_at = ?, summary = coalesce(?, summary) WHERE slug = ?",
                          (by, now(), str(summary).strip()[:300] if summary else None, slug))
            return db.rows(c, f"SELECT {ENTRY} FROM docs WHERE slug = ?", (slug,))[0]
        return db.with_task(g, go), None


def rename(g: Path, by: str, slug: str, title: str) -> tuple:
    title = str(title or "").strip()[:120]
    if not title:
        return None, "A document needs a title."
    with locked(g):
        if slug not in {e["slug"] for e in index(g)}:
            return None, f"There is no document {slug}."

        def go(c: db.sqlite3.Connection) -> dict:
            with c:
                c.execute("UPDATE docs SET title = ?, updated_by = ?, updated_at = ? WHERE slug = ?",
                          (title, by, now(), slug))
            return db.rows(c, f"SELECT {ENTRY} FROM docs WHERE slug = ?", (slug,))[0]
        return db.with_task(g, go), None


def removable(g: Path, slug: str) -> str | None:
    entry = next((e for e in index(g) if e["slug"] == slug), None)
    if entry is None:
        return f"There is no document {slug}."
    used = db.with_task(g, lambda c: db.rows(c, "SELECT id FROM steps WHERE handoff_doc = ?", (slug,)))
    if entry["kind"] == "handoff" or used:
        return f"{entry['title']} is a step's handoff; the next step and Publish read it, so it stays."
    return None


def drop(g: Path, slug: str) -> None:
    def go(c: db.sqlite3.Connection) -> None:
        with c:
            c.execute("DELETE FROM docs WHERE slug = ?", (slug,))
    db.with_task(g, go)


def note_rows(c, where=""):
    return [{k: v for k, v in r.items() if v is not None or k not in ("file", "line")}
            for r in db.rows(c, f"SELECT id, at, by, body, status, file, line FROM notes {where} ORDER BY rowid")]


def notes(g):
    return query(g, lambda c: note_rows(c, "WHERE status != 'deleted'"))


def note_write(g, row):
    def go(c):
        with c:
            c.execute("INSERT INTO notes (id, at, by, body, status, file, line) VALUES (?, ?, ?, ?, ?, ?, ?) "
                      "ON CONFLICT(id) DO UPDATE SET body = excluded.body, status = excluded.status",
                      (row["id"], row["at"], row["by"], row["body"], row["status"], row.get("file"), row.get("line")))
    db.with_task(g, go)
    return row, None


def note_add(g, by, body, file=None, line=None):
    import comments
    body = str(body or "").strip()
    if not body or len(body) > NOTE_MAX:
        return None, f"A note needs words, and not more than {NOTE_MAX} characters."
    if file is not None or line is not None:
        lines, why = comments.lines_of(g, str(file), None) if file else (None, "no file")
        if why or type(line) is not int or not 1 <= line <= len(lines):
            return None, "A note on a file belongs to a line of a file in the task's folder, as app/src/a.ts and 12."
    with locked(g):
        ids = [int(n["id"][1:]) for n in query(g, note_rows) if re.fullmatch(r"n\d+", n["id"])]
        return note_write(g, {"id": f"n{max(ids, default=0) + 1}", "at": now(), "by": by, "body": body, "status": "open",
                              **({"file": file, "line": line} if file else {})})


def note_do(g, id, action, text=""):
    if action == "edit" and not (str(text or "").strip() and len(text) <= NOTE_MAX):
        return None, f"A note needs words, and not more than {NOTE_MAX} characters."
    change = {"done": {"status": "done"}, "reopen": {"status": "open"}, "delete": {"status": "deleted"}, "edit": {"body": str(text or "").strip()}}.get(action)
    if change is None:
        return None, "That action is not known."
    with locked(g):
        row = next((n for n in notes(g) if n["id"] == id), None)
        return note_write(g, {**row, **change}) if row else (None, f"There is no note {id}.")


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
        print(USAGE, file=sys.stderr)
        return 2
    print(json.dumps(out if out else {"problems": [why]}))
    return 0 if out else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
