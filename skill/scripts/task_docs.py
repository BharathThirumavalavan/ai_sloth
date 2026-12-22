#!/usr/bin/env python3
USAGE = """The task's documents (ai_sloth tasks): a design, a decision record, a how-to, as markdown the window shows (Mermaid
blocks included, drawn by the window). The text is <group>/docs/<slug>.md; the task database's docs table lists them
with {slug, title, by, at, summary, kind, updated_by, updated_at}; kind is doc, report or plan. Sessions write them only
through their tools, so every change says who made it and when. A docs/index.json from before the database is read
into it once, then renamed to *.migrated. The old task notepad (notepad.jsonl) and notes (notes.jsonl, the notes
table) are moved once: notepad entries and notes on no line become documents, notes on a line become info comments;
a copy of the old data is kept in the backups folder (AI_SLOTH_BACKUPS/<group>/migrated). Each document is an entity
(ids.py): its slug is its handle, so doc:<slug> and doc:<uid> both open it; a removed document's slug is never reused.

  task_docs.py list <group>                                   the index (JSON)
  task_docs.py add <group> <by> <title> <text> [<summary> [<kind> [<folder> [md|html]]]]   a new document; prints its index entry
  task_docs.py update <group> <by> <slug> <text> [<summary>]  replace a document's text; prints its index entry
  task_docs.py goal <group> <session> <file>                  save a session's goal as docs/goals/<session>.md, moving
                                                              any goal copy filed elsewhere; prints its path"""
import json
import os
import re
import sys
from pathlib import Path

import db
import disk
import ids
import system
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
            idx = json.loads(old_index.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            idx = []
        with c:
            for e in idx if isinstance(idx, list) else []:
                slug = e.get("slug") if isinstance(e, dict) else None
                if isinstance(slug, str) and re.fullmatch(r"[a-z0-9-]+", slug):
                    c.execute(f"INSERT OR IGNORE INTO docs (path, {ENTRY}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                              (f"docs/{slug}.md", slug, str(e.get("title") or slug), str(e.get("by") or "user"), e.get("at") or now(),
                               str(e.get("summary") or ""), e.get("kind") if e.get("kind") in KINDS else "doc", e.get("updated_by"), e.get("updated_at")))
            ids.adopt_docs(c)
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
            system.replace_file(f, f.with_name(f.name + ".migrated"))
        except OSError:
            pass
    move_pad(g, c)
    move_notes(g, c)


def keep_copy(g: Path, name: str, text: str) -> None:
    to = Path(os.environ.get("AI_SLOTH_BACKUPS") or Path.home() / ".config/ai_sloth/backups") / Path(g).name / "migrated"
    to.mkdir(parents=True, exist_ok=True)
    save(to / name, text)


def new_entry(c: db.sqlite3.Connection, g: Path, row: dict) -> dict:
    taken = {r["slug"] for r in db.rows(c, "SELECT slug FROM docs UNION SELECT handle FROM entities WHERE kind = 'doc'")}
    title = str(row["title"])
    entry = {"slug": slug_for(title, taken), "title": title.strip()[:120], "by": row["by"], "at": now(),
             "summary": str(row.get("summary") or "").strip()[:300], "kind": row.get("kind") or "doc",
             "updated_by": None, "updated_at": None}
    entity = ids.doc(c, entry["slug"], row["by"])
    path = row.get("path") or f"docs/{entry['slug']}.md"
    (Path(g) / path).parent.mkdir(parents=True, exist_ok=True)
    save(Path(g) / path, str(row["text"]))
    db.insert(c, "docs", {**entry, "path": path, "entity": entity})
    return entry


PART = re.compile(r"[A-Za-z0-9_-](?:[A-Za-z0-9 _-]*[A-Za-z0-9_-])?")
DEPTH = 5
BAD_PATH = (f"A path is folders and a name split by /, each letters, digits, spaces, - and _, with no empty part and "
            f"{DEPTH} folders deep at most, as report/20261209/howitworks.")


def split_path(path: str) -> tuple | None:
    *dirs, last = str(path or "").strip().split("/")
    name, _, ext = last.partition(".")
    if len(dirs) > DEPTH or not all(PART.fullmatch(p) for p in [*dirs, name]):
        return None
    return "/".join(dirs), name, ext.lower() if ext.lower() in ("md", "html") else "md"


def place(g: Path, path: str) -> tuple:
    at = split_path(path)
    if at is None:
        return None, BAD_PATH
    where, name, ext = at
    d = folder(g) / where
    if any((d / f"{name}.{e}").exists() for e in ("md", "html")):
        return None, f"{where or 'docs'} already has a document named {name}; pick another name."
    return (Path("docs") / where / f"{name}.{ext}").as_posix(), None


def folders(g: Path) -> list:
    d = folder(g)
    return sorted(p.relative_to(d).as_posix() for p in d.rglob("*")
                  if p.is_dir() and not p.is_symlink() and not any(x.startswith(".") for x in p.relative_to(d).parts))


def file_of(g: Path, slug: str) -> Path:
    row = query(g, lambda c: c.execute("SELECT path FROM docs WHERE slug = ?", (slug,)).fetchone())
    return Path(g) / (row["path"] if row else f"docs/{slug}.md")


def move_pad(g: Path, c: db.sqlite3.Connection) -> None:
    f = Path(g) / "notepad.jsonl"
    if not f.exists():
        return
    keep_copy(g, f.name, f.read_text(encoding="utf-8", errors="replace"))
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


def listing(g: Path) -> list:
    rows, origin = query(g, lambda c: (db.rows(c, f"SELECT {ENTRY}, path FROM docs ORDER BY rowid"), ids.origins(c, "doc")))
    out = [{**r, "indexed": True, "origin": origin.get(r["slug"])} for r in rows] + unindexed(Path(g), rows)
    return [{**r, "folder": Path(r["path"]).parent.as_posix().removeprefix("docs").lstrip("/")} for r in out]


def agents_of(g: Path) -> dict:
    try:
        return json.loads((Path(g) / "group.json").read_text(encoding="utf-8")).get("agents") or {}
    except (OSError, ValueError):
        return {}


def unindexed(g: Path, rows: list) -> list:
    docs, known, taken = folder(g), {r["path"] for r in rows}, {r["slug"] for r in rows}
    agents = agents_of(g)
    out = []
    for f in sorted(docs.rglob("*.md")):
        path = f.relative_to(g).as_posix()
        if path in known or not f.is_file() or not f.resolve().is_relative_to(docs.resolve()):
            continue
        kind = {docs / "handoffs": "handoff", docs / "goals": "goal"}.get(f.parent, "doc")
        slug = slug_for(f.relative_to(docs).with_suffix("").as_posix(), taken)
        taken.add(slug)
        label = (agents.get(f.stem) or {}).get("label")
        who = label or f.stem if kind == "goal" else f.stem
        title = f"Goal: {who}" if kind == "goal" else f"Handoff from {label}" if kind == "handoff" and label else f.stem
        out.append({"slug": slug, "title": title, "by": f"agent:{who}" if kind != "doc" else "",
                    "at": now(f.stat().st_mtime), "summary": "", "kind": kind, "updated_by": None, "updated_at": None,
                    "path": path, "indexed": False})
    return out


def slug_for(title, taken):
    base = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")[:60].strip("-") or "doc"
    slug, n = base, 2
    while slug in taken:
        slug, n = f"{base}-{n}", n + 1
    return slug


def problems(title, text, blank=False):
    return ([] if str(title or "").strip() else ["A document needs a title."]) + \
           ([] if blank or str(text or "").strip() else ["A document needs its text, as markdown."]) + \
           ([f"A document is {MAX} characters at most; split it."] if len(str(text or "")) > MAX else [])


def add(g, by, title, text, summary="", kind="doc", path=""):
    kind = kind or "doc"
    bad = problems(title, text, blank=by == "user") + ([] if kind in KINDS else [f"A document's kind is one of {', '.join(KINDS)}."])
    if bad:
        return None, " ".join(bad)
    with locked(g):
        where, why = place(g, path) if path else (None, None)
        if why:
            return None, why
        row = {"by": by, "title": title, "text": text, "summary": summary, "kind": kind, "path": where}
        return query(g, lambda c: new_entry(c, g, row)), None


def doc_event(c: db.sqlite3.Connection, slug: str, kind: str, by: str, data: dict | None = None) -> None:
    ids.adopt_docs(c)
    entity = c.execute("SELECT entity FROM docs WHERE slug = ?", (slug,)).fetchone()["entity"]
    ids.event(c, entity, kind, ids.origin(c, by)[0], data)


def update(g, by, slug, text, summary=None):
    bad = problems("x", text, blank=by == "user")
    if bad:
        return None, " ".join(bad)
    with locked(g):
        idx = index(g)
        if slug not in {e["slug"] for e in idx}:
            return None, f"There is no document {slug}; the documents are: {', '.join(e['slug'] for e in idx) or 'none'}."
        save(file_of(g, slug), str(text))

        def go(c):
            with c:
                c.execute("UPDATE docs SET updated_by = ?, updated_at = ?, summary = coalesce(?, summary) WHERE slug = ?",
                          (by, now(), str(summary).strip()[:300] if summary else None, slug))
                doc_event(c, slug, "edited", by)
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
                old = c.execute("SELECT title FROM docs WHERE slug = ?", (slug,)).fetchone()["title"]
                c.execute("UPDATE docs SET title = ?, updated_by = ?, updated_at = ? WHERE slug = ?",
                          (title, by, now(), slug))
                doc_event(c, slug, "renamed", by, {"from": old})
            return db.rows(c, f"SELECT {ENTRY} FROM docs WHERE slug = ?", (slug,))[0]
        return db.with_task(g, go), None


def removable(g: Path, slug: str) -> str | None:
    entry = next((e for e in index(g) if e["slug"] == slug), None)
    if entry is None:
        return f"There is no document {slug}."
    if entry["kind"] == "handoff":
        return f"{entry['title']} is a step's handoff; the next step reads it, so it stays."
    linked = db.with_task(g, lambda c: db.rows(c, "SELECT 1 FROM docs d JOIN links l ON l.to_id = d.entity WHERE d.slug = ? UNION ALL "
                                                  "SELECT 1 FROM docs d JOIN links l ON l.from_id = d.entity WHERE d.slug = ? LIMIT 1", (slug, slug)))
    if linked:
        return f"{entry['title']} is linked to other records; remove those links first."
    return None


def drop(g: Path, slug: str) -> None:
    def go(c: db.sqlite3.Connection) -> None:
        with c:
            doc_event(c, slug, "deleted", "user")
            c.execute("DELETE FROM docs WHERE slug = ?", (slug,))
    db.with_task(g, go)


ADDRESS = re.compile(r"doc:([a-z0-9-]+)(?:#(?:L(\d+)(?:-L(\d+))?|([a-z0-9-]+)))?")


def at_address(g: Path, address: str) -> tuple:
    m = ADDRESS.fullmatch(str(address))
    if not m:
        return None, "A document address is doc:<slug>, doc:<slug>#<heading>, doc:<slug>#L12 or doc:<slug>#L12-L20."
    slug, first, last, heading = m.groups()
    if ids.UID.fullmatch(slug):
        found = query(g, lambda c: ids.find(c, "doc", slug))
        slug = found["handle"] if found else slug
    if slug not in {e["slug"] for e in index(g)}:
        return None, f"There is no document {slug}."
    text = file_of(g, slug).read_text(encoding="utf-8", errors="replace")
    if not first:
        return {"slug": slug, "heading": heading, "text": text}, None
    lines, a, b = text.splitlines(), int(first), int(last or first)
    if not 1 <= a <= b <= len(lines):
        return None, f"{slug} has lines 1 to {len(lines)}."
    return {"slug": slug, "line": a, "end_line": b, "text": "\n".join(lines[a - 1:b])}, None


def goal(g: Path, name: str, text: str) -> Path:
    docs, goals = folder(g), folder(g) / "goals"
    stray = {f for stem in (f"goal-{name}", f"goal_{name}", f"{name}-goal") for f in docs.rglob(f"{stem}.md") if f.parent != goals}
    rows = query(g, lambda c: db.rows(c, "SELECT slug, path, title, by FROM docs"))
    for r in rows:
        f = Path(g) / r["path"]
        if f in stray or (f.parent != goals and r["by"] == f"agent:{name}" and re.match(r"goal\b", str(r["title"]), re.I)):
            drop(g, r["slug"])
            stray.add(f)
    for f in stray:
        f.unlink(missing_ok=True)
    goals.mkdir(parents=True, exist_ok=True)
    (goals / f"{name}.md").write_text(text, encoding="utf-8", newline="\n")
    return goals / f"{name}.md"


def main(argv):
    cmd, g = (argv[0], Path(argv[1])) if len(argv) >= 2 else ("", None)
    if cmd == "list" and len(argv) == 2:
        print(json.dumps(index(g)))
        return 0
    if cmd == "add" and len(argv) in (5, 6, 7, 8, 9):
        where, ext = (argv[7:9] + ["", ""])[:2] if len(argv) >= 8 else ("", "")
        name = "/".join(filter(None, [where, slug_for(argv[3], set())])) + (f".{ext}" if ext else "")
        out, why = add(g, argv[2], argv[3], argv[4], *argv[5:7], *([name] if where or ext else []))
    elif cmd == "goal" and len(argv) == 4:
        print(goal(g, argv[2], Path(argv[3]).read_text(encoding="utf-8")))
        return 0
    elif cmd == "update" and len(argv) in (5, 6):
        out, why = update(g, argv[2], argv[3], argv[4], argv[5] if len(argv) == 6 else None)
    else:
        print(USAGE, file=sys.stderr)
        return 2
    print(json.dumps(out if out else {"problems": [why]}))
    return 0 if out else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
