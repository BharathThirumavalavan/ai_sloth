#!/usr/bin/env python3
import json
import os
import sqlite3
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import db
import task_docs as D

passed, failed = 0, []


def ok(name, cond):
    global passed
    if cond:
        passed += 1
        print(f"ok   {name}")
    else:
        failed.append(name)
        print(f"FAIL {name}")


T = Path(tempfile.mkdtemp())
os.environ["AI_SLOTH_BACKUPS"] = str(T / "backups")
G = T / "task"
G.mkdir()

c = db.task_db(G)
ok("B1 the task database is made at <task>/ai_sloth.db from task-db.sql, at the newest version, in write-ahead mode",
   (G / "ai_sloth.db").exists() and c.execute("SELECT version FROM schema_version").fetchone()[0] == 6
   and c.execute("PRAGMA journal_mode").fetchone()[0] == "wal"
   and {"docs", "notes", "words", "activity", "entities"} <= {r[0] for r in c.execute("SELECT name FROM sqlite_master")})
c.close()
db.task_db(G).close()
ok("B2 opening it again keeps one version row", db.task_db(G).execute("SELECT count(*) FROM schema_version").fetchone()[0] == 1)
V1 = T / "v1"
V1.mkdir()
with sqlite3.connect(V1 / "ai_sloth.db") as c:
    c.executescript((db.SCHEMA / "task-db.sql").read_text() + "DROP TABLE activity;")
ok("B2b a version 1 task database gets the activity table, the ids tables and the progress item's session and answer on open",
   {"activity", "entities"} <= {r[0] for r in db.task_db(V1).execute("SELECT name FROM sqlite_master")}
   and {"session", "answer", "answer_waiting"} <= {r["name"] for r in db.task_db(V1).execute("PRAGMA table_info(progress)")}
   and db.task_db(V1).execute("SELECT version FROM schema_version").fetchone()[0] == 6)

d1 = db.add_decision(G, what="Retry three times", reason="The service drops one call in fifty", by="user")
d2 = db.add_decision(G, what="No cache", reason="Too soon", advice="Cache the token", by="user")
ok("B3 decisions get d-1, d-2 and a time; listed oldest first", (d1, d2) == ("d-1", "d-2")
   and [(r["id"], r["advice"]) for r in db.list_decisions(G)] == [("d-1", None), ("d-2", "Cache the token")] and db.list_decisions(G)[0]["at"])
d3 = db.add_decision(G, what="Nudge at 80%", reason="compacting", by="user")
changed = db.change_decision(G, d3, "Nudge at 60%", "research")
after_change = [(r["what"], r["reason"]) for r in db.list_decisions(G) if r["id"] == d3]
ok("B3b a decision is changed or removed by its id; an unknown id changes nothing",
   changed and after_change == [("Nudge at 60%", "research")] and db.remove_decision(G, d3) and not db.remove_decision(G, d3)
   and not db.change_decision(G, "d-99", "x", "y") and [r["id"] for r in db.list_decisions(G)] == ["d-1", "d-2"])
try:
    db.add_decision(G, what="x", reason="y", by="user", oops=1)
    refused = False
except ValueError as e:
    refused = "no column oops" in str(e)
ok("B4 an unknown column is refused in words", refused)

ok("B5 a word is stored lowercase; a changed meaning marks it changed; the list filters by state",
   db.add_word(G, word=" Slice ", meaning="one piece of the change, tested alone", by="agent:builder", state="kept") == "slice"
   and db.list_words(G, "kept")[0]["word"] == "slice" and db.change_word(G, "SLICE", "one tested piece")
   and db.list_words(G, "kept") == [] and db.list_words(G)[0]["state"] == "changed" and not db.change_word(G, "nope", "x"))

p = db.add_progress(G, kind="case", title="A reminder goes to the technician")
e = db.add_evidence(G, progress=p, kind="response", path="evidence/r1.json", passed=1, by="agent:tester")
ok("B6 progress and evidence get ids and times; evidence points to its file", (p, e) == ("p-1", "e-1")
   and db.task_db(G).execute("SELECT path, at FROM evidence").fetchone()["path"] == "evidence/r1.json")
ok("B7 a change line is who, what, when", db.add_change(G, "agent:builder", "progress:p-1") == 1
   and [tuple(r)[1:] for r in db.task_db(G).execute("SELECT at, by, address, action FROM changes")] == [("agent:builder", "progress:p-1", "update")])

ok("B8 there is no app database: nothing opens one", not hasattr(db, "app_db") and not (db.SCHEMA / "app-db.sql").exists())

db.UPGRADES["task-db.sql"][7] = "ALTER TABLE words ADD COLUMN example TEXT"
c = db.task_db(G)
ok("B10 an older database is brought up to the newest version; its rows stay",
   c.execute("SELECT version FROM schema_version").fetchone()[0] == 7 and "example" in [r["name"] for r in c.execute("PRAGMA table_info(words)")]
   and db.list_words(G)[0]["word"] == "slice")
del db.UPGRADES["task-db.sql"][7]

V4 = T / "v4"
V4.mkdir()
o = sqlite3.connect(V4 / "ai_sloth.db")
o.executescript("CREATE TABLE schema_version (version INTEGER NOT NULL); INSERT INTO schema_version VALUES (4);"
                "CREATE TABLE task (id TEXT PRIMARY KEY, request TEXT NOT NULL, flow TEXT, size TEXT); INSERT INTO task VALUES ('t1', 'fix it', 'chat', NULL);"
                "CREATE TABLE steps (id TEXT PRIMARY KEY, step_id TEXT NOT NULL, step_version INTEGER NOT NULL, position INTEGER NOT NULL, status TEXT NOT NULL,"
                " session_id TEXT, model TEXT, effort TEXT, doing_now TEXT, handoff_doc TEXT, started_at TEXT, ended_at TEXT);"
                "INSERT INTO steps (id, step_id, step_version, position, status, doing_now) VALUES ('chat1', 'implement', 0, 0, 'running', 'writing');"
                "CREATE TABLE sessions (id TEXT PRIMARY KEY, step TEXT REFERENCES steps(id), kind TEXT NOT NULL, started_at TEXT NOT NULL);"
                "CREATE TABLE progress (id TEXT PRIMARY KEY, step TEXT REFERENCES steps(id), kind TEXT NOT NULL, title TEXT NOT NULL, state TEXT NOT NULL,"
                " seen INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL, session TEXT);"
                "INSERT INTO progress (id, step, kind, title, state, updated_at, session) VALUES ('p-1', 'chat1', 'case', 'A', 'done', 'now', 'chat1');")
o.commit()
o.close()
u = db.task_db(V4)
cols = lambda t: [r["name"] for r in u.execute(f"PRAGMA table_info({t})")]
ok("B16 a version 4 database drops exactly the unused tables and columns when opened; its other rows stay",
   u.execute("SELECT version FROM schema_version").fetchone()[0] == 6
   and not u.execute("SELECT 1 FROM sqlite_master WHERE name IN ('task', 'sessions')").fetchall()
   and cols("steps") == ["id", "step_id", "status", "doing_now"] and "seen" not in cols("progress")
   and [tuple(r) for r in u.execute("SELECT id, step_id, doing_now FROM steps")] == [("chat1", "implement", "writing")]
   and [tuple(r) for r in u.execute("SELECT id, title, session FROM progress")] == [("p-1", "A", "chat1")])

M = T / "old"
(M / "docs").mkdir(parents=True)
(M / "docs" / "plan.md").write_text("# Plan\n")
(M / "docs" / "index.json").write_text(json.dumps([
    {"slug": "plan", "title": "Plan", "by": "agent:builder", "at": "2026-11-28T03:30:00Z", "summary": "The plan", "kind": "plan", "updated_by": None, "updated_at": None},
    {"slug": "../evil", "title": "x", "by": "x", "at": "x"}, {"slug": "notes", "title": "Notes", "by": "user", "at": "2026-11-28T03:31:00Z"}]))
(M / "notes.jsonl").write_text("".join(json.dumps(r) + "\n" for r in (
    {"id": "n1", "at": "2026-11-28T03:30:00Z", "by": "user", "body": "first", "status": "open"},
    {"id": "n2", "at": "2026-11-28T03:31:00Z", "by": "user", "body": "on a line", "status": "open", "file": "src/a.ts", "line": 3},
    {"id": "n1", "at": "2026-11-28T03:30:00Z", "by": "user", "body": "first, edited", "status": "done"},
    {"id": "n3", "at": "2026-11-28T03:32:00Z", "by": "user", "body": "gone", "status": "deleted"})) + "{cut off")
idx = D.index(M)
ok("B11 an old docs/index.json is read into the database once: entries kept as they were, a path pointer, no odd slugs",
   [(e["slug"], e["kind"], e["summary"]) for e in idx[:2]] == [("plan", "plan", "The plan"), ("notes", "doc", "")]
   and db.task_db(M).execute("SELECT path FROM docs WHERE slug='plan'").fetchone()[0] == "docs/plan.md"
   and not (M / "docs" / "index.json").exists() and (M / "docs" / "index.json.migrated").exists())
kept = json.loads((T / "backups" / M.name / "migrated" / "notes.json").read_text())
ok("B12 old notes are moved once: the newest line per id becomes a document (a line in no working folder too), deleted ones are dropped, a copy is kept",
   [(e["slug"], e["by"]) for e in idx[2:]] == [("first-edited", "user"), ("on-a-line", "user")]
   and [n["id"] for n in kept] == ["n1", "n2", "n3"] and not (M / "notes.jsonl").exists()
   and not db.task_db(M).execute("SELECT count(*) FROM notes").fetchone()[0])
(M / "docs" / "index.json").write_text(json.dumps([{"slug": "plan", "title": "Changed outside", "by": "x", "at": "x"}]))
ok("B13 a later index.json never overwrites a row already in the database", D.index(M)[0]["title"] == "Plan")
(T / "bad").mkdir()
(T / "bad" / "ai_sloth.db").write_text("not a database, and long enough to be read as one" * 4)
try:
    db.task_db(T / "bad")
    broke = None
except sqlite3.DatabaseError as e:
    broke = e
ok("B14 a broken database file is an error, never overwritten", broke is not None and (T / "bad" / "ai_sloth.db").read_text().startswith("not a database"))

q = db.task_db(T / "steps-task")
kept = [db.keep_step(q, {"id": "chat1", "step_id": "implement"}), db.keep_step(q, {"id": "chat1", "step_id": "implement"}), db.keep_step(q, None)]
ok("B15 a typed session gets one running steps row under its own name, once; no type, no row",
   kept == ["chat1", "chat1", None] and [tuple(r) for r in q.execute("SELECT id, step_id, status FROM steps")] == [("chat1", "implement", "running")])

print(f"test_db: {passed} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
