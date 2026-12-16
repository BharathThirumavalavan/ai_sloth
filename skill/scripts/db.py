#!/usr/bin/env python3
import os
import re
import sqlite3
from pathlib import Path

import disk
import ids
from disk import now

SCHEMA = Path(__file__).resolve().parent.parent / "schema"
DATA = Path(os.environ.get("XDG_DATA_HOME", Path.home() / ".local/share")) / "ai_sloth"
APP_DB = Path(os.environ.get("AI_SLOTH_APP_DB") or DATA / "app.db")
LEARNINGS_V2 = ("CREATE TABLE learnings_v2 (id TEXT PRIMARY KEY, scope TEXT NOT NULL CHECK (scope IN ('task','repository','everyone')), task TEXT, "
                "repository TEXT, body TEXT NOT NULL, from_address TEXT NOT NULL, kept_by TEXT NOT NULL DEFAULT 'user', kept_at TEXT NOT NULL, stopped_at TEXT); "
                "INSERT INTO learnings_v2 (id, scope, repository, body, from_address, kept_by, kept_at) "
                "SELECT id, scope, repository, body, from_address, kept_by, kept_at FROM learnings; "
                "DROP TABLE learnings; ALTER TABLE learnings_v2 RENAME TO learnings")
ACTIVITY_V2 = re.search(r"CREATE TABLE activity \(.*?\n\)", (SCHEMA / "task-db.sql").read_text(), re.S)[0].replace(
    "CREATE TABLE", "CREATE TABLE IF NOT EXISTS", 1)
LEARNINGS_V3 = ("CREATE TABLE learnings_v3 (id TEXT PRIMARY KEY, scope TEXT NOT NULL DEFAULT 'task' CHECK (scope IN ('task','repository','everyone')), "
                "task_id TEXT NOT NULL, repository TEXT, body TEXT NOT NULL, by TEXT NOT NULL, from_address TEXT, at TEXT NOT NULL, stopped_at TEXT); "
                "INSERT INTO learnings_v3 (id, scope, task_id, repository, body, by, from_address, at, stopped_at) "
                "SELECT id, scope, COALESCE(task, CASE WHEN instr(from_address, 'task ') > 0 THEN substr(from_address, instr(from_address, 'task ') + 5) "
                "ELSE 'unknown' END), repository, body, kept_by, from_address, kept_at, stopped_at FROM learnings; "
                "DROP TABLE learnings; ALTER TABLE learnings_v3 RENAME TO learnings")
UPGRADES = {"task-db.sql": {2: ACTIVITY_V2, 3: ((SCHEMA / "entities.sql").read_text(), ids.adopt)},
            "app-db.sql": {2: LEARNINGS_V2, 3: LEARNINGS_V3}}
TIME = ("at", "updated_at", "saved_at", "added_at")
PREFIX = {"decisions": "d-", "evidence": "e-", "progress": "p-", "learnings": "l-", "activity": "a-",
          "lint_runs": "lr-", "lint_findings": "lf-"}


def open_db(path, schema):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    with disk.locked(path.with_name(path.name + ".lock")):
        con = sqlite3.connect(path, timeout=10)
        con.row_factory = sqlite3.Row
        con.execute("PRAGMA journal_mode=WAL")
        con.execute("PRAGMA foreign_keys=ON")
        if not con.execute("SELECT 1 FROM sqlite_master WHERE name='schema_version'").fetchone():
            con.executescript((SCHEMA / schema).read_text())
        have = con.execute("SELECT max(version) FROM schema_version").fetchone()[0] or 0
        for v in sorted(k for k in UPGRADES[schema] if k > have):
            step = UPGRADES[schema][v]
            if isinstance(step, str):
                con.executescript(f"BEGIN; {step}; UPDATE schema_version SET version = {int(v)}; COMMIT;")
                continue
            sql, fill = step  # a schema change, then Python that fills it from the task's files, in one transaction
            try:
                con.executescript(f"BEGIN; {sql}")
                fill(con, path.parent)
                con.execute("UPDATE schema_version SET version = ?", (int(v),))
                con.commit()
            except BaseException:
                con.rollback()
                raise
    return con


def task_db(task_dir):
    return open_db(Path(task_dir) / "ai_sloth.db", "task-db.sql")


def app_db():
    return open_db(APP_DB, "app-db.sql")


def insert(con, table, cols):
    info = con.execute(f"PRAGMA table_info({table})").fetchall()
    known, key = [r["name"] for r in info], next((r["name"] for r in info if r["pk"] == 1), None)
    bad = [k for k in cols if k not in known]
    if bad:
        raise ValueError(f"{table} has no column {', '.join(bad)}; its columns are {', '.join(known)}")
    cols = {**{k: now() for k in TIME if k in known}, **cols}
    with con:
        if table in PREFIX and "id" not in cols:
            n = con.execute(f"SELECT max(CAST(substr(id, {len(PREFIX[table]) + 1}) AS INTEGER)) FROM {table} WHERE id LIKE ?",
                            (PREFIX[table] + "%",)).fetchone()[0] or 0
            cols["id"] = f"{PREFIX[table]}{n + 1}"
        cur = con.execute(f"INSERT INTO {table} ({', '.join(cols)}) VALUES ({', '.join('?' * len(cols))})", list(cols.values()))
    return cols.get(key, cur.lastrowid)


def rows(con, sql, args=()):
    return [dict(r) for r in con.execute(sql, args)]


def with_task(task_dir, fn):
    con = task_db(task_dir)
    try:
        return fn(con)
    finally:
        con.close()


def with_app(fn):
    con = app_db()
    try:
        return fn(con)
    finally:
        con.close()


def add_decision(task_dir, **cols):
    return with_task(task_dir, lambda c: insert(c, "decisions", cols))


def list_decisions(task_dir):
    return with_task(task_dir, lambda c: rows(c, "SELECT * FROM decisions ORDER BY rowid"))


def add_learning(**cols):
    return with_app(lambda c: insert(c, "learnings", cols))


def list_learnings():
    return with_app(lambda c: rows(c, "SELECT * FROM learnings ORDER BY rowid"))


def learnings_for(repos: list, task: str | None, stopped: bool = False) -> list:
    sql = (f"SELECT * FROM learnings WHERE (scope = 'everyone' OR (scope = 'repository' AND repository IN ({', '.join('?' * len(repos))})) "
           f"OR task_id = ?){'' if stopped else ' AND stopped_at IS NULL'} ORDER BY rowid")
    return with_app(lambda c: rows(c, sql, (*repos, task)))


def change_learning(learning_id: str, column: str, value: str | None) -> bool:
    if column not in ("body", "stopped_at", "scope"):
        raise ValueError(f"a learning's {column} is not changed here")

    def go(c: sqlite3.Connection) -> bool:
        with c:
            return c.execute(f"UPDATE learnings SET {column} = ? WHERE id = ?", (value, learning_id)).rowcount == 1
    return with_app(go)


def add_word(task_dir, **cols):
    return with_task(task_dir, lambda c: insert(c, "words", {**cols, "word": str(cols.get("word", "")).strip().lower()}))


def change_word(task_dir, word, meaning):
    def go(c):
        with c:
            return c.execute("UPDATE words SET meaning = ?, state = 'changed' WHERE word = ?", (meaning, str(word).strip().lower())).rowcount == 1
    return with_task(task_dir, go)


def list_words(task_dir, status=None):
    if status is None:
        return with_task(task_dir, lambda c: rows(c, "SELECT * FROM words ORDER BY word"))
    return with_task(task_dir, lambda c: rows(c, "SELECT * FROM words WHERE state = ? ORDER BY word", (status,)))


def add_evidence(task_dir, **cols):
    return with_task(task_dir, lambda c: insert(c, "evidence", cols))


def add_progress(task_dir, **cols):
    return with_task(task_dir, lambda c: insert(c, "progress", cols))


def add_change(task_dir, who, what, action="update"):
    return with_task(task_dir, lambda c: insert(c, "changes", {"by": who, "address": what, "action": action}))


ALREADY_ALLOWED = "Already allowed"


def add_activity(task_dir: Path, kind: str, session: str, line: dict) -> str:
    def go(c: sqlite3.Connection) -> str:
        step = c.execute("SELECT id FROM steps WHERE id = ?", (session,)).fetchone()
        return insert(c, "activity", {"step": step["id"] if step else None, "session": session, "kind": kind,
                                      "what": line["what"], "answer": line["answer"],
                                      "points_to": line.get("points_to")})
    return with_task(task_dir, go)


def chat_line(row: dict) -> str:
    if row["answer"].startswith(ALREADY_ALLOWED):
        return f"{row['what']}: Allowed{row['answer'][len(ALREADY_ALLOWED):]}"
    return f"{row['what']}{' requested: ' if row['kind'] == 'permission' else ': '}{row['answer']}"


def list_activity(task_dir: Path) -> list:
    return with_task(task_dir, lambda c: rows(c, "SELECT * FROM activity ORDER BY rowid"))


def keep_step(c: sqlite3.Connection, step: dict | None) -> str | None:
    if not step:
        return None
    with c:
        c.execute("INSERT OR IGNORE INTO steps (id, step_id, step_version, position, status) VALUES (?, ?, 0, 0, 'running')",
                  (step["id"], step["step_id"]))
    return step["id"]


def add_step_files(task_dir: Path, step: dict, files: list) -> int:
    def go(c: sqlite3.Connection) -> int:
        keep_step(c, step)
        with c:
            return c.executemany("INSERT OR IGNORE INTO step_files (step, repository, path) VALUES (?, ?, ?)",
                                 [(step["id"], repository, path) for repository, path in files]).rowcount
    return with_task(task_dir, go)


def list_step_files(task_dir: Path, step_instance: str) -> list:
    sql = "SELECT repository, path FROM step_files WHERE step = ? ORDER BY repository, path"
    return with_task(task_dir, lambda c: rows(c, sql, (step_instance,)))


def add_lint_run(task_dir: Path, step: dict | None, run: dict, findings: list) -> str:
    def go(c: sqlite3.Connection) -> str:
        run_id = insert(c, "lint_runs", {**run, "step": keep_step(c, step)})
        for finding in findings:
            insert(c, "lint_findings", {**finding, "run": run_id})
        return run_id
    return with_task(task_dir, go)


def progress_kind(task_dir: Path, progress_id: str) -> str:
    found = with_task(task_dir, lambda c: rows(c, "SELECT kind FROM progress WHERE id = ?", (progress_id,)))
    return found[0]["kind"] if found else ""
