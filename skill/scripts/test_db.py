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
db.APP_DB = T / "data" / "app.db"
G = T / "task"
G.mkdir()

c = db.task_db(G)
ok("B1 the task database is made at <task>/ai_sloth.db from task-db.sql, at the newest version, in write-ahead mode",
   (G / "ai_sloth.db").exists() and c.execute("SELECT version FROM schema_version").fetchone()[0] == 2
   and c.execute("PRAGMA journal_mode").fetchone()[0] == "wal"
   and {"docs", "notes", "words", "activity"} <= {r[0] for r in c.execute("SELECT name FROM sqlite_master")})
c.close()
db.task_db(G).close()
ok("B2 opening it again keeps one version row", db.task_db(G).execute("SELECT count(*) FROM schema_version").fetchone()[0] == 1)
with db.task_db(G) as c:
    c.executescript("DROP TABLE activity; UPDATE schema_version SET version = 1")
ok("B2b a version 1 task database gets the activity table on open",
   "activity" in {r[0] for r in db.task_db(G).execute("SELECT name FROM sqlite_master")}
   and db.task_db(G).execute("SELECT version FROM schema_version").fetchone()[0] == 2)

d1 = db.add_decision(G, what="Retry three times", reason="The service drops one call in fifty", by="user")
d2 = db.add_decision(G, what="No cache", reason="Too soon", advice="Cache the token", by="user")
ok("B3 decisions get d-1, d-2 and a time; listed oldest first", (d1, d2) == ("d-1", "d-2")
   and [(r["id"], r["advice"]) for r in db.list_decisions(G)] == [("d-1", None), ("d-2", "Cache the token")] and db.list_decisions(G)[0]["at"])
try:
    db.add_decision(G, what="x", reason="y", by="user", oops=1)
    refused = False
except ValueError as e:
    refused = "no column oops" in str(e)
ok("B4 an unknown column is refused in words", refused)

ok("B5 a word is stored lowercase, new; its state changes; the list filters by state",
   db.add_word(G, word=" Slice ", meaning="one piece of the change, tested alone", by="agent:builder") == "slice"
   and db.list_words(G, "new")[0]["word"] == "slice" and db.set_word_status(G, "SLICE", "kept")
   and db.list_words(G, "new") == [] and db.list_words(G)[0]["state"] == "kept" and not db.set_word_status(G, "nope", "kept"))

p = db.add_progress(G, kind="case", title="A reminder goes to the technician")
e = db.add_evidence(G, progress=p, kind="response", path="evidence/r1.json", passed=1, by="agent:tester")
ok("B6 progress and evidence get ids and times; evidence points to its file", (p, e) == ("p-1", "e-1")
   and db.task_db(G).execute("SELECT path, at FROM evidence").fetchone()["path"] == "evidence/r1.json")
ok("B7 a change line is who, what, when", db.add_change(G, "agent:builder", "progress:p-1") == 1
   and [tuple(r)[1:] for r in db.task_db(G).execute("SELECT at, by, address, action FROM changes")] == [("agent:builder", "progress:p-1", "update")])

l1 = db.add_learning(scope="everyone", task_id="t1", body="Run the build before the tests", by="s1")
db.add_learning(scope="repository", task_id="t1", repository="git@x:a/front.git", body="Use pnpm", by="s1")
db.add_learning(scope="repository", task_id="t1", repository="git@x:a/back.git", body="Use uv", by="s1")
ok("B8 the app database is made in the data folder; learnings for a repository come with the ones for everyone",
   db.APP_DB.exists() and l1 == "l-1" and len(db.list_learnings()) == 3
   and [r["body"] for r in db.learnings_for(["git@x:a/front.git"], None)] == ["Run the build before the tests", "Use pnpm"])

S = T / "implement.json"
S.write_text('{"id": "implement"}')
v1, v1b = db.record_step_version("implement", "h1", S), db.record_step_version("implement", "h1", S)
S.write_text('{"id": "implement", "model": "opus"}')
v2 = db.record_step_version("implement", "h2", S)
ok("B9 a step version is saved only when the hash changed, with the file as it was",
   (v1, v1b, v2) == (1, 1, 2) and [r["body"] for r in db.app_db().execute("SELECT body FROM step_versions ORDER BY version")]
   == ['{"id": "implement"}', '{"id": "implement", "model": "opus"}'])

db.UPGRADES["task-db.sql"][3] = "ALTER TABLE words ADD COLUMN example TEXT"
c = db.task_db(G)
ok("B10 an older database is brought up to the newest version; its rows stay",
   c.execute("SELECT version FROM schema_version").fetchone()[0] == 3 and "example" in [r["name"] for r in c.execute("PRAGMA table_info(words)")]
   and db.list_words(G)[0]["word"] == "slice")
del db.UPGRADES["task-db.sql"][3]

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

Q = T / "steps-task"
db.start_step(Q, "step1", "brainstorm", 1, "s-one", "builder", "opus", "high")
db.end_step(Q, "step1")
db.start_step(Q, "step2", "test", 2, "s-two", "tester")
db.end_step(Q, "step2")
db.start_step(Q, "step2", "test", 2, "s-two", "tester")
q = db.task_db(Q)
ok("B15 a step's session id is kept in the task database with its step; an ended step ends its session; a step run again reopens its own session",
   db.step_session(Q, "step1") == "s-one" and db.step_session(Q, "step2") == "s-two" and db.step_session(Q, "step9") is None
   and [tuple(r) for r in q.execute("SELECT id, step_id, status, session_id, model FROM steps ORDER BY position")]
   == [("step1", "brainstorm", "done", "s-one", "opus"), ("step2", "test", "running", "s-two", None)]
   and [tuple(r) for r in q.execute("SELECT id, step, kind, ended_at IS NOT NULL FROM sessions ORDER BY started_at, id")]
   == [("s-one", "step1", "builder", 1), ("s-two", "step2", "tester", 0)]
   and db.app_db().execute("SELECT count(*) FROM step_versions WHERE step_id = 'test'").fetchone()[0] == 1)
ok("B16 the window's step list reads every step with its session id, in order, ended steps included",
   db.steps(Q) == [{"id": "step1", "step": "brainstorm", "status": "done", "session": "s-one"}, {"id": "step2", "step": "test", "status": "running", "session": "s-two"}])

print(f"test_db: {passed} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
