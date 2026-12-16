#!/usr/bin/env python3
"""Ids and origins (schema/entities.sql): new() alone makes an id, a UUIDv7 uid plus a short handle unique per kind.
origin() turns user / agent:<role> (the calling session's role, never tool input) / anything else into by and made_in."""
import json
import os
import re
import time
import uuid
from pathlib import Path

import disk
from disk import now

USER, APP = 1, 2
PREFIX = {"terminal": "t-", "message": "m-", "error": "err-"}
MODULES = {"chat": "chats", "terminal": "terminals", "doc": "docs", "comment": "comments", "review": "reviews",
           "message": "messages", "error": "errors"}
CHAT_ROLE = re.compile(r"chat\d+")
UID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
SOURCES = ("test", "build", "terminal", "lint")
POINTER = re.compile(r"evidence:e-\d+|terminal:[\w-]+#L\d+|lint:[\w-]+")
TERMINAL = re.compile(r"terminal-(?:[1-9][0-9]{0,3}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})|run-[A-Za-z0-9-]{1,32}")
_last = (0, 0)


def uid7() -> bytes:
    if hasattr(uuid, "uuid7"):
        return uuid.uuid7().bytes
    global _last
    ms, rand = time.time_ns() // 1_000_000, int.from_bytes(os.urandom(10), "big") >> 6
    if ms <= _last[0]:
        ms, rand = _last[0], _last[1] + 1  # same millisecond (or a clock step back): count up, so ids stay in order
    _last = (ms, rand)
    return ((ms << 80) | (7 << 76) | ((rand >> 62) << 64) | (2 << 62) | (rand & ((1 << 62) - 1))).to_bytes(16, "big")


def text(uid: bytes) -> str:
    return str(uuid.UUID(bytes=bytes(uid)))


def new(con, kind: str, by: int | None, made_in: int | None = None, handle: str | None = None, at: str | None = None) -> dict:
    uid, p = uid7(), PREFIX.get(kind, "")
    # the next handle is counted inside the insert itself, so two writers never take the same one
    row = con.execute("INSERT INTO entities (uid, kind, handle, by, made_in, at) VALUES (?, ?, coalesce(?, ? || (coalesce((SELECT CAST(substr(handle, ?) "
                      "AS INTEGER) FROM entities WHERE kind = ? ORDER BY id DESC LIMIT 1), 0) + 1)), ?, ?, ?) RETURNING id, handle",
                      (uid, kind, handle, p, len(p) + 1, kind, by, made_in, at or now())).fetchall()[0]
    return {"id": row[0], "uid": text(uid), "handle": row[1]}


def find(con, kind: str, key: str):
    by_uid = UID.fullmatch(str(key))
    return con.execute(f"SELECT * FROM entities WHERE kind = ? AND {'uid' if by_uid else 'handle'} = ?",
                       (kind, uuid.UUID(key).bytes if by_uid else str(key))).fetchone()


def ensure(con, kind: str, handle: str, by: int = APP) -> int:
    found = find(con, kind, handle)
    if not found:
        con.execute("INSERT INTO entities (uid, kind, handle, by, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (kind, handle) DO NOTHING",
                    (uid7(), kind, handle, by, now()))
        found = find(con, kind, handle)
    return found["id"]


def chat(con, role: str, title: str | None = None, by: int = APP) -> int:
    cid = ensure(con, "chat", role, by)
    con.execute("INSERT OR IGNORE INTO chats (id, title, session) VALUES (?, ?, ?)",
                (cid, title or role, ensure(con, "session", role)))
    return cid


def origin(con, who: str) -> tuple:
    if who in ("user", "you"):
        return USER, None
    role = who[len("agent:"):] if who.startswith("agent:") else ""
    if not role:
        return APP, None
    return ensure(con, "session", role), chat(con, role)


def origins(con, kind: str, entity: int | None = None) -> dict:
    """By handle: who made each one and where, as kind:handle, which the window turns into words."""
    rows = con.execute("SELECT e.handle, b.kind || ':' || b.handle, m.kind || ':' || m.handle, e.at FROM entities e LEFT JOIN entities b "
                       f"ON b.id = e.by LEFT JOIN entities m ON m.id = e.made_in WHERE {'e.id' if entity else 'e.kind'} = ?", (entity or kind,))
    return {r[0]: {"by": r[1], "made_in": r[2], "at": r[3]} for r in rows}


def event(con, entity: int, kind: str, by: int, data: dict | None = None) -> None:
    con.execute("INSERT INTO events (entity, type, by, at, data) VALUES (?, ?, ?, ?, ?)",
                (entity, kind, by, now(), json.dumps(data, ensure_ascii=False) if data else None))


def closed(con, kind: str, entity: int | None, by: int) -> bool:
    if not entity or not con.execute(f"UPDATE {MODULES[kind]} SET closed_at = ? WHERE id = ? AND closed_at IS NULL", (now(), entity)).rowcount:
        return False
    event(con, entity, "closed", by)
    return True


def terminal_opened(con, name: str, cwd: str | None, who: str) -> dict:
    by, made_in = origin(con, who)
    e = new(con, "terminal", by, made_in)
    con.execute("INSERT INTO terminals (id, name, cwd) VALUES (?, ?, ?)", (e["id"], name, cwd))
    event(con, e["id"], "opened", by)
    return e


def terminal_closed(con, name: str, who: str) -> bool:
    found = con.execute("SELECT id FROM terminals WHERE closed_at IS NULL AND name = ?", (name,)).fetchone()
    return closed(con, "terminal", found and found["id"], origin(con, who)[0])


def chat_opened(con, name: str, title: str) -> int:
    cid = chat(con, name, title, USER)
    event(con, cid, "opened", USER)
    return cid


def chat_renamed(con, name: str, title: str) -> None:
    found = find(con, "chat", name)
    old = found and con.execute("SELECT title FROM chats WHERE id = ?", (found["id"],)).fetchone()
    if old and old["title"] != title:
        con.execute("UPDATE chats SET title = ? WHERE id = ?", (title, found["id"]))
        event(con, found["id"], "renamed", USER, {"from": old["title"]})


def doc(con, slug: str, who: str) -> int:
    by, made_in = origin(con, who)
    return new(con, "doc", by, made_in, handle=slug)["id"]


def adopt_docs(con) -> None:
    for r in con.execute("SELECT slug, by, at FROM docs WHERE entity IS NULL").fetchall():
        e = new(con, "doc", origin(con, r["by"])[0], handle=r["slug"], at=r["at"])
        con.execute("UPDATE docs SET entity = ? WHERE slug = ?", (e["id"], r["slug"]))


def comment(con, r: dict, old: bool = False) -> int:
    found = find(con, "comment", r["id"])
    if found:
        cid = found["id"]
    else:
        by, made_in = origin(con, str(r.get("by") or ""))
        cid = new(con, "comment", by, None if old else made_in, handle=r["id"], at=r.get("at"))["id"]
    on = find(con, "doc", r["file"][4:]) if str(r["file"]).startswith("doc:") else None
    lines = f"L{r['line']}" + (f"-L{r['end_line']}" if r.get("end_line") not in (None, r["line"]) else "")
    con.execute("INSERT INTO comments (id, on_entity, anchor, level, status) VALUES (?, ?, ?, ?, ?) "
                "ON CONFLICT (id) DO UPDATE SET level = excluded.level, status = excluded.status",
                (cid, on and on["id"], lines if on else f"file:{r['file']}#{lines}", r.get("severity"), r["status"]))
    return cid


def handles_in(handles: list) -> str:
    return f"SELECT id FROM entities WHERE kind = 'comment' AND handle IN ({', '.join('?' * len(handles))})"


def review(con, rid: str, who: str, handles: list, round_: int, old: bool = False) -> int:
    by, inferred = origin(con, who)
    e = new(con, "review", by, None if old else inferred, handle=rid)["id"]
    con.execute("INSERT INTO reviews (id, round) VALUES (?, ?)", (e, round_))
    con.execute(f"UPDATE comments SET review = ? WHERE id IN ({handles_in(handles)})", (e, *handles))
    return e


def verdict(con, handles: list, said: str) -> None:
    con.execute(f"UPDATE reviews SET verdict = ? WHERE id IN (SELECT review FROM comments WHERE id IN ({handles_in(handles)}))", (said, *handles))


def message(con, harness_uuid: str, transcript: str, who: str, at: str | None = None) -> None:
    if con.execute("SELECT 1 FROM messages WHERE uuid = ?", (harness_uuid,)).fetchone():
        return
    by, made_in = origin(con, who)
    e = new(con, "message", by, made_in, at=at)
    con.execute("INSERT INTO messages (id, uuid, transcript) VALUES (?, ?, ?)", (e["id"], harness_uuid, transcript))


def error(con, who: str, source: str, summary: str, file: str | None = None, line: int | None = None, pointer: str | None = None) -> dict:
    summary = str(summary or "").strip()
    bad = ([f"source is one of {', '.join(SOURCES)}."] if source not in SOURCES else []) + \
          (["summary is one line of 200 characters at most; the full output stays where pointer says."] if not summary or "\n" in summary or len(summary) > 200 else []) + \
          (["line is a line number, given with file."] if line is not None and (type(line) is not int or line < 1 or not file) else []) + \
          (["pointer is evidence:e-3, terminal:<id>#L40 or lint:<finding id>."] if pointer and not POINTER.fullmatch(str(pointer)) else [])
    if bad:
        raise ValueError(" ".join(bad))
    by, made_in = origin(con, who)
    e = new(con, "error", by, made_in)
    con.execute("INSERT INTO errors (id, source, file, line, summary, pointer) VALUES (?, ?, ?, ?, ?, ?)", (e["id"], source, file, line, summary, pointer))
    return e


def ref(con, entity: int | None) -> str | None:
    r = entity and con.execute("SELECT kind, uid FROM entities WHERE id = ?", (entity,)).fetchone()
    return f"{r['kind']}:{text(r['uid'])}" if r else None


def read(con, kind: str, key: str) -> dict | None:
    e = find(con, kind, key)
    if e is None:
        return None
    table = MODULES.get(kind)
    row = dict(con.execute(f"SELECT * FROM {table} WHERE {'entity' if kind == 'doc' else 'id'} = ?", (e["id"],)).fetchone() or {}) if table else {}
    refs = {r["from"] for r in con.execute(f"PRAGMA foreign_key_list({table})")} if table else set()
    return {**{k: ref(con, v) if k in refs else v for k, v in row.items() if k not in ("id", "entity")}, "uid": text(e["uid"]), "kind": kind,
            "handle": e["handle"], "at": e["at"], "by": ref(con, e["by"]), "made_in": ref(con, e["made_in"]),
            "origin": origins(con, kind, e["id"])[e["handle"]]}


def adopt(con, folder: Path) -> None:
    adopt_docs(con)
    records = [r for r in disk.latest_rows(folder / "comments.jsonl")
               if isinstance(r.get("status"), str) and isinstance(r.get("file"), str) and type(r.get("line")) is int]
    for r in records:
        comment(con, r, old=True)
    rounds = {r["id"]: r.get("review_round") for r in records}
    for rv in disk.latest_rows(folder / "reviews.jsonl"):
        found = [c for c in rv.get("comments") or [] if c in rounds]
        review(con, rv["id"], str(rv.get("by") or ""), found, next((rounds[c] for c in found if rounds[c]), 1), old=True)
