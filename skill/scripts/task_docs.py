#!/usr/bin/env python3
USAGE = """The task's documents (ai_sloth tasks): a design, a decision record, a how-to, as markdown the window shows (Mermaid
blocks included, drawn by the window). The text is <group>/docs/<slug>.md; the task database's docs table lists them
with {slug, title, by, at, summary, kind, updated_by, updated_at}; kind is doc, report or plan. Sessions write them only
through their tools, so every change says who made it and when. A docs/index.json from before the database is read
into it once, then renamed to *.migrated. The old task notepad (notepad.jsonl) and notes (notes.jsonl, the notes
table) are moved once: notepad entries and notes on no line become documents, notes on a line become info comments;
a copy of the old data is kept in the backups folder (AI_SLOTH_BACKUPS/<group>/migrated).

  task_docs.py list <group>                                   the index (JSON)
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
    move_pad(g, c)
    move_notes(g, c)


def keep_copy(g: Path, name: str, text: str) -> None:
    to = Path(os.environ.get("AI_SLOTH_BACKUPS") or Path.home() / ".config/ai_sloth/backups") / Path(g).name / "migrated"
    to.mkdir(parents=True, exist_ok=True)
    save(to / name, text)


def new_entry(c: db.sqlite3.Connection, g: Path, row: dict) -> dict:
    taken = {r["slug"] for r in db.rows(c, "SELECT slug FROM docs")}
    title = str(row["title"])
    entry = {"slug": slug_for(title, taken), "title": title.strip()[:120], "by": row["by"], "at": now(),
             "summary": str(row.get("summary") or "").strip()[:300], "kind": row.get("kind") or "doc",
             "updated_by": None, "updated_at": None}
    save(folder(g) / f"{entry['slug']}.md", str(row["text"]))
    db.insert(c, "docs", {**entry, "path": f"docs/{entry['slug']}.md"})
    return entry


def move_pad(g: Path, c: db.sqlite3.Connection) -> None:
    f = Path(g) / "notepad.jsonl"
    if not f.exists():
        return
    keep_copy(g, f.name, f.read_text(errors="replace"))
    merged = disk.latest_rows(f, lambda o, r: {**o, **r, "at": o.get("at"), "by": o.get("by")})
    for e in merged:
        files = e.get("files") if isinstance(e.get("files"), list) else []
        kept = [str(x.get("path")) for x in files if isinstance(x, dict)]
        text = str(e.get("text") or "") + (f"\n\nFiles kept with it: {', '.join(kept)}" if kept else "")
        if not e.get("removed") and text.strip():
            by = str(e.get("by") or "user")
            by = "user" if by in ("you", "user") else by if by.startswith("agent:") else f"agent:{by}"
            new_entry(c, g, {"by": by, "title": e.get("title") or "Notepad entry", "text": text})
    f.unlink()


def move_notes(g: Path, c: db.sqlite3.Connection) -> None:
    rows = db.rows(c, "SELECT id, at, by, body, status, file, line FROM notes ORDER BY rowid")
    if not rows:
        return
    import comments
    keep_copy(g, "notes.json", json.dumps(rows, indent=1))
    for n in (r for r in rows if r["status"] != "deleted"):
        on_line = n["file"] and n["line"] and not comments.add(g, n["by"], n["file"], n["line"], n["body"], kind="info")[1]
        if not on_line:
            new_entry(c, g, {"by": n["by"], "title": n["body"].splitlines()[0][:120], "text": n["body"]})
    with c:
        c.execute("DELETE FROM notes")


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
        row = {"by": by, "title": title, "text": text, "summary": summary, "kind": kind}
        return query(g, lambda c: new_entry(c, g, row)), None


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


ADDRESS = re.compile(r"doc:([a-z0-9-]+)(?:#(?:L(\d+)(?:-L(\d+))?|([a-z0-9-]+)))?")


def at_address(g: Path, address: str) -> tuple:
    m = ADDRESS.fullmatch(str(address))
    if not m:
        return None, "A document address is doc:<slug>, doc:<slug>#<heading>, doc:<slug>#L12 or doc:<slug>#L12-L20."
    slug, first, last, heading = m.groups()
    if slug not in {e["slug"] for e in index(g)}:
        return None, f"There is no document {slug}."
    text = (folder(g) / f"{slug}.md").read_text(errors="replace")
    if not first:
        return {"slug": slug, "heading": heading, "text": text}, None
    lines, a, b = text.splitlines(), int(first), int(last or first)
    if not 1 <= a <= b <= len(lines):
        return None, f"{slug} has lines 1 to {len(lines)}."
    return {"slug": slug, "line": a, "end_line": b, "text": "\n".join(lines[a - 1:b])}, None


def main(argv):
    cmd, g = (argv[0], Path(argv[1])) if len(argv) >= 2 else ("", None)
    if cmd == "list" and len(argv) == 2:
        print(json.dumps(index(g)))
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
