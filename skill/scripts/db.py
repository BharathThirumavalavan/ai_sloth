#!/usr/bin/env python3
import re
import sqlite3
from pathlib import Path

import disk
import ids
from disk import now

SCHEMA = Path(__file__).resolve().parent.parent / "schema"
TASK_TABLES = (SCHEMA / "task-db.sql").read_text(encoding="utf-8")
ACTIVITY_V2 = re.search(r"CREATE TABLE activity \(.*?\n\)", TASK_TABLES, re.S)[0].replace(
    "CREATE TABLE", "CREATE TABLE IF NOT EXISTS", 1)
PROGRESS_V4 = ("ALTER TABLE progress ADD COLUMN session TEXT; ALTER TABLE progress ADD COLUMN answer TEXT; "
               "ALTER TABLE progress ADD COLUMN answer_waiting INTEGER NOT NULL DEFAULT 0")
UNUSED_V5 = {"steps": ("step_version", "position", "session_id", "model", "effort", "handoff_doc", "started_at", "ended_at"),
             "progress": ("seen",)}


def drop_unused(con, _folder):
    for table, cols in UNUSED_V5.items():
        have = {r["name"] for r in con.execute(f"PRAGMA table_info({table})")}
        for col in cols:
            if col in have:
                con.execute(f"ALTER TABLE {table} DROP COLUMN {col}")


DECISIONS_V6 = re.search(r"CREATE TABLE decisions \(.*?\n\)", TASK_TABLES, re.S)[0]


def drop_decision_step(con, _folder):
    if "step" not in {r["name"] for r in con.execute("PRAGMA table_info(decisions)")}:
        return
    con.execute("ALTER TABLE decisions RENAME TO decisions_v5")
    con.execute(DECISIONS_V6)
    con.execute("INSERT INTO decisions (id, what, reason, advice, by, at) "
                "SELECT id, what, reason, advice, by, at FROM decisions_v5 ORDER BY rowid")
    con.execute("DROP TABLE decisions_v5")


UPGRADES = {"task-db.sql": {2: ACTIVITY_V2, 3: ((SCHEMA / "entities.sql").read_text(encoding="utf-8"), ids.adopt), 4: PROGRESS_V4,
                            5: ("DROP TABLE IF EXISTS sessions; DROP TABLE IF EXISTS task", drop_unused),
                            6: ("SELECT 1", drop_decision_step)}}
TIME = ("at", "updated_at", "added_at")
SECRET_NAME = re.compile(r"[A-Za-z_][A-Za-z0-9_]{0,63}")
PREFIX = {"decisions": "d-", "evidence": "e-", "progress": "p-", "activity": "a-", "lint_runs": "lr-", "lint_findings": "lf-"}


def open_db(path, schema):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    with disk.locked(path.with_name(path.name + ".lock")):
        con = sqlite3.connect(path, timeout=10)
        con.row_factory = sqlite3.Row
        con.execute("PRAGMA journal_mode=WAL")
        con.execute("PRAGMA foreign_keys=ON")
        if not con.execute("SELECT 1 FROM sqlite_master WHERE name='schema_version'").fetchone():
            con.executescript((SCHEMA / schema).read_text(encoding="utf-8"))
        have = con.execute("SELECT max(version) FROM schema_version").fetchone()[0] or 0
        for v in sorted(k for k in UPGRADES[schema] if k > have):
            step = UPGRADES[schema][v]
            if isinstance(step, str):
                con.executescript(f"BEGIN; {step}; UPDATE schema_version SET version = {int(v)}; COMMIT;")
                continue
            sql, fill = step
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


def add_decision(task_dir, **cols):
    return with_task(task_dir, lambda c: insert(c, "decisions", cols))


def list_decisions(task_dir):
    return with_task(task_dir, lambda c: rows(c, "SELECT * FROM decisions ORDER BY rowid"))


def decisions_of_other_task(task_dir: Path) -> list:
    # Read only: opening it the usual way would wait for its lock and could change its tables.
    try:
        con = sqlite3.connect(f"{(task_dir / 'ai_sloth.db').resolve().as_uri()}?mode=ro", uri=True, timeout=1)
    except sqlite3.Error:
        return []
    con.row_factory = sqlite3.Row
    try:
        return rows(con, "SELECT id, what, reason, advice, by, at FROM decisions ORDER BY rowid")
    except sqlite3.Error:
        return []
    finally:
        con.close()


def change_decision(task_dir: Path, decision_id: str, what: str, reason: str) -> bool:
    def go(c: sqlite3.Connection) -> bool:
        with c:
            return c.execute("UPDATE decisions SET what = ?, reason = ? WHERE id = ?", (what, reason, decision_id)).rowcount == 1
    return with_task(task_dir, go)


def remove_decision(task_dir: Path, decision_id: str) -> bool:
    def go(c: sqlite3.Connection) -> bool:
        with c:
            return c.execute("DELETE FROM decisions WHERE id = ?", (decision_id,)).rowcount == 1
    return with_task(task_dir, go)


def need_secrets(task_dir, names):
    found = [(n, now()) for n in names if SECRET_NAME.fullmatch(n)]

    def go(c):
        with c:
            c.executemany("INSERT OR IGNORE INTO secrets (name, file, added_at) VALUES (?, 'credentials', ?)", found)
    if found:
        with_task(task_dir, go)


def add_word(task_dir, **cols):
    return with_task(task_dir, lambda c: insert(c, "words", {**cols, "word": str(cols.get("word", "")).strip().lower()}))


def change_word(task_dir, word, meaning):
    def go(c):
        with c:
            return c.execute("UPDATE words SET meaning = ?, state = 'changed' WHERE word = ?", (meaning, str(word).strip().lower())).rowcount == 1
    return with_task(task_dir, go)


def remove_word(task_dir, word):
    def go(c):
        with c:
            return c.execute("DELETE FROM words WHERE word = ?", (str(word).strip().lower(),)).rowcount == 1
    return with_task(task_dir, go)


def list_words(task_dir, status=None):
    if status is None:
        return with_task(task_dir, lambda c: rows(c, "SELECT w.*, (SELECT max(at) FROM changes WHERE address = 'word:' || w.word AND action = 'update') AS edited "
                                                      "FROM words w ORDER BY word"))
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
        c.execute("INSERT OR IGNORE INTO steps (id, step_id, status) VALUES (?, ?, 'running')",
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
