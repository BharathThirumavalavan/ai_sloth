#!/usr/bin/env python3
import json
import os
import sqlite3
import subprocess
import sys
import tempfile
import uuid
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent.parent / "desktop"))
T = Path(tempfile.mkdtemp())
os.environ["AI_SLOTH_BACKUPS"] = str(T / "backups")
import activity
import calls
import comments
import db
import ids
import task_docs

passed, failed = 0, []


def ok(name, cond):
    global passed
    if cond:
        passed += 1
        print(f"ok   {name}")
    else:
        failed.append(name)
        print(f"FAIL {name}")


def fresh(name):
    g = T / name
    (g / "work").mkdir(parents=True)
    (g / "group.json").write_text(json.dumps({"front": "ai_sloth", "cwd": {"coordinator": str(g / "work"), "chat1": str(g / "work")},
                                              "agents": {"chat1": {"role": "helper", "helper": True, "step": "implement"}}}))
    return g


def write(c, fn):
    with c:
        return fn(c)


MAKE = ("import sys, uuid\nsys.path.insert(0, sys.argv[1])\n{drop}import ids\n"
        "print('\\n'.join(ids.text(ids.uid7()) for _ in range(3000)))")
for label, drop in (("uuid.uuid7", ""), ("the fallback", "if hasattr(uuid, 'uuid7'): del uuid.uuid7\n")):
    runs = [subprocess.Popen([sys.executable, "-c", MAKE.format(drop=drop), str(HERE)], stdout=subprocess.PIPE, text=True) for _ in range(2)]
    made = [p.communicate()[0].split() for p in runs]
    every = made[0] + made[1]
    ok(f"U1 ids from two processes at once ({label}): all unique, version 7, each process's in time order",
       len(set(every)) == 6000 and all(uuid.UUID(u).version == 7 for u in every) and all(m == sorted(m) for m in made))

G = fresh("spine")
c = db.task_db(G)
tables = {r[0] for r in c.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
SHARED = {"uid", "handle", "by", "made_in", "at", "links"}
TABLE = {"entity": "entities", "link": "links", "event": "events", **ids.MODULES}
EXPAND = {"docs": {"slug", "by", "at", "entity"}}  # the old columns the contract upgrade drops
mismatch = {}
for f in sorted((HERE.parent / "schema" / "modules").glob("*.json")):
    table = TABLE[f.stem]
    fields = set(json.loads(f.read_text())["properties"])
    cols = {r["name"] for r in c.execute(f"PRAGMA table_info({table})")} - {"id"} - EXPAND.get(table, set())
    if table in ids.MODULES.values():
        fields -= SHARED
    if fields != cols:
        mismatch[f.name] = sorted(fields ^ cols)
ok("U2 each module's JSON Schema has exactly its SQL table's columns", mismatch == {} and len(list((HERE.parent / "schema" / "modules").glob("*.json"))) == 10)

uncovered = []
for t in tables:
    lead = {r["name"] for r in c.execute(f"PRAGMA table_info({t})") if r["pk"] == 1}
    for ix in c.execute(f"PRAGMA index_list({t})").fetchall():
        lead.add(c.execute(f"PRAGMA index_info({ix['name']})").fetchone()["name"])
    uncovered += [f"{t}.{r['from']}" for r in c.execute(f"PRAGMA foreign_key_list({t})") if r["from"] not in lead]
ok("U3 every foreign key to entities leads an index (old tables' text keys aside)",
   [u for u in uncovered if u.split(".")[0] in TABLE.values()] == [])

ok("D0 a fresh task database is at version 3, with the person and the app as rows 1 and 2, WAL and foreign keys on",
   c.execute("SELECT version FROM schema_version").fetchone()[0] == 3 and c.execute("PRAGMA journal_mode").fetchone()[0] == "wal"
   and c.execute("PRAGMA foreign_keys").fetchone()[0] == 1
   and [tuple(r) for r in c.execute("SELECT id, kind, handle FROM entities ORDER BY id")] == [(1, "user", "local"), (2, "app", "ai_sloth")])

try:
    write(c, lambda c: c.execute("INSERT INTO links (from_id, rel, to_id, by, at) VALUES (1, 'cites', 999, 1, 'now')"))
    refused = False
except sqlite3.IntegrityError:
    refused = True
ok("D1 a link to a missing entity is refused", refused)

doc, _ = task_docs.add(G, "agent:chat2", "Plan", "# Plan\nline two\n")
other, _ = task_docs.add(G, "user", "Notes", "# Notes\n")
d1, d2 = (c.execute("SELECT entity FROM docs WHERE slug = ?", (s,)).fetchone()[0] for s in ("plan", "notes"))
write(c, lambda c: c.execute("INSERT INTO links (from_id, rel, to_id, by, at) VALUES (?, 'cites', ?, 1, 'now')", (d2, d1)))
try:
    write(c, lambda c: c.execute("DELETE FROM entities WHERE id = ?", (d1,)))
    refused = False
except sqlite3.IntegrityError:
    refused = True
ok("D2 a doc's entity that a link points at cannot be deleted, and the window's remove names the links",
   refused and "remove those links first" in task_docs.removable(G, "plan"))
write(c, lambda c: c.execute("DELETE FROM links"))
ok("D2b with its links gone it is removed; the record of it stays, so its slug is never given again",
   task_docs.removable(G, "plan") is None and (task_docs.drop(G, "plan") or True)
   and task_docs.add(G, "user", "Plan", "# Again\n")[0]["slug"] == "plan-2"
   and c.execute("SELECT type FROM events WHERE entity = ?", (d1,)).fetchall()[-1][0] == "deleted")

e = ids.read(c, "doc", "notes")
ok("D3 a doc made by the user has by user:local; one made by a session has that session and its chat",
   e["by"] == "user:" + ids.text(c.execute("SELECT uid FROM entities WHERE id = 1").fetchone()[0]) and e["made_in"] is None
   and [tuple(r) for r in c.execute("SELECT b.kind, b.handle, m.kind, m.handle FROM entities e JOIN entities b ON b.id = e.by "
                                    "JOIN entities m ON m.id = e.made_in WHERE e.kind = 'doc' AND e.handle = 'plan'")] == [("session", "chat2", "chat", "chat2")])

task_docs.update(G, "agent:coordinator", "notes", "# Notes\nmore\n")
task_docs.rename(G, "user", "notes", "Field notes")
ok("D4 editing and renaming a doc are events by who did it; the text stays in its file",
   [(r[0], r[1]) for r in c.execute("SELECT e.type, b.handle FROM events e JOIN entities b ON b.id = e.by WHERE e.entity = ? ORDER BY e.id", (d2,))]
   == [("edited", "coordinator"), ("renamed", "local")]
   and "more" not in json.dumps([dict(r) for r in c.execute("SELECT * FROM docs")]))

t1 = write(c, lambda c: ids.terminal_opened(c, "terminal-1", str(G), "user"))
write(c, lambda c: ids.terminal_opened(c, "run-tests", str(G), "agent:chat2"))
write(c, lambda c: ids.terminal_closed(c, "terminal-1", "user"))
ok("T1 a terminal opened and closed is one entity and two events; the open list holds the other one only",
   t1["handle"] == "t-1" and [r[0] for r in c.execute("SELECT type FROM events WHERE entity = ? ORDER BY id", (t1["id"],))] == ["opened", "closed"]
   and [r[0] for r in c.execute("SELECT name FROM terminals WHERE closed_at IS NULL")] == ["run-tests"]
   and not write(c, lambda c: ids.terminal_closed(c, "terminal-1", "user")))

import bridge
NAME = f"terminal-{uuid.uuid4()}"
said = [bridge.call("t", G, "terminal_record", a) for a in ({"name": NAME, "event": "opened", "cwd": str(G)}, {"name": NAME, "event": "closed"},
                                                               {"name": "../x", "event": "opened"}, {"name": NAME, "event": "renamed"})]
ok("T1b the window's shell open and close reach the bridge as two events; another name or event is refused",
   [s["ok"] for s in said] == [True, True, False, False]
   and [r[0] for r in c.execute("SELECT e.type FROM events e JOIN terminals t ON t.id = e.entity WHERE t.name = ? ORDER BY e.id", (NAME,))] == ["opened", "closed"])

write(c, lambda c: ids.chat_opened(c, "chat1", "Chat 1"))
write(c, lambda c: ids.chat_renamed(c, "chat1", "Sloth"))
write(c, lambda c: ids.closed(c, "chat", ids.chat(c, "chat1"), ids.USER))
ok("T2 a helper chat's open, rename and close are events; its title is the new one",
   [r[0] for r in c.execute("SELECT e.type FROM events e JOIN entities x ON x.id = e.entity WHERE x.kind = 'chat' ORDER BY e.id")]
   == ["opened", "renamed", "closed"] and ids.read(c, "chat", "chat1")["title"] == "Sloth")

TR = T / "transcript.jsonl"
TR.write_text("\n".join(json.dumps(x) for x in [
    {"type": "user", "uuid": "u-1", "message": {"content": "please fix the links"}},
    {"type": "assistant", "uuid": "a-1", "message": {"content": [{"type": "tool_use", "name": "Bash", "input": {}}]}},
    {"type": "user", "uuid": "u-2", "message": {"content": [{"type": "tool_result", "content": "secret output"}]}},
    {"type": "assistant", "uuid": "a-2", "message": {"content": [{"type": "text", "text": "Fixed."}]}},
    {"type": "assistant", "uuid": "a-3", "isSidechain": True, "message": {"content": [{"type": "text", "text": "helper"}]}}]) + "\n")
activity.record_messages(G, "chat1", str(TR))
activity.record_messages(G, "chat1", str(TR))
with TR.open("a") as fh:
    fh.write(json.dumps({"type": "user", "uuid": "u-3", "message": {"content": [{"type": "text", "text": "thanks"}]}}) + "\n{\"partial")
activity.record_messages(G, "chat1", str(TR))
rows = [tuple(r) for r in c.execute("SELECT e.handle, m.uuid, b.kind FROM messages m JOIN entities e ON e.id = m.id JOIN entities b ON b.id = e.by ORDER BY e.id")]
ok("M1 chat turns are pointers (uuid and transcript), once each: the user's prompt and a text reply, not tool calls, results or helpers",
   rows == [("m-1", "u-1", "user"), ("m-2", "a-2", "session"), ("m-3", "u-3", "user")]
   and "Fixed" not in json.dumps([dict(r) for r in c.execute("SELECT * FROM messages")]))
m2 = ids.read(c, "message", "m-2")
ok("M2 a message opens by its handle and by its uid, in its own task only",
   calls.address_read("t", G, "message:m-2")["message"]["uuid"] == "a-2"
   and calls.address_read("t", G, f"message:{m2['uid']}")["message"]["handle"] == "m-2"
   and not calls.address_read("t", fresh("elsewhere"), "message:m-2")["ok"])

ok("E1 an error is one line with a pointer to its output",
   write(c, lambda c: ids.error(c, "agent:chat2", "test", "2 of 9 cases fail", "src/a.ts", 4, f"terminal:{t1['uid']}#L40"))["handle"] == "err-1")
for bad in ({"source": "tests", "summary": "x"}, {"source": "test", "summary": "x" * 201}, {"source": "test", "summary": "x", "pointer": "/tmp/log"},
            {"source": "test", "summary": "x", "line": 3}):
    try:
        write(c, lambda c: ids.error(c, "user", **bad))
        ok(f"E1b refused: {bad}", False)
    except ValueError:
        ok(f"E1b refused: {bad}", True)
ok("E2 error:<handle> opens the line and its pointer", calls.address_read("t", G, "error:err-1")["error"]["summary"] == "2 of 9 cases fail")

ok("A1 diff:<repo>/<path> with a commit range and a line opens; one outside the task's repositories does not",
   calls.address_read("t", G, "diff:work/src/a.ts#a1b2c3d..e4f5a6b@L42")["diff"] == {"repo": str((G / "work").resolve()), "path": "src/a.ts",
                                                                                   "range": "a1b2c3d..e4f5a6b", "line": 42, "hunk": None}
   and calls.address_read("t", G, "diff:work/src/a.ts@h2")["diff"]["hunk"] == 2
   and not calls.address_read("t", G, "diff:other/src/a.ts")["ok"] and not calls.address_read("t", G, "diff:work/../x")["ok"])
ok("A2 user:local, doc:<uid> and chat:<name> open", calls.address_read("t", G, "user:local")["user"]["handle"] == "local"
   and calls.address_read("t", G, f"doc:{ids.read(c, 'doc', 'notes')['uid']}#L1")["doc"]["text"] == "# Notes"
   and calls.address_read("t", G, "chat:chat1")["chat"]["title"] == "Sloth")

for i in range(300):
    write(c, lambda c: ids.terminal_opened(c, f"run-x{i}", None, "user"))
    write(c, lambda c: ids.closed(c, "terminal", c.execute("SELECT max(id) FROM terminals").fetchone()[0], ids.USER) if i % 10 else None)
    write(c, lambda c: c.execute("INSERT INTO docs (slug, title, kind, path, by, at, entity) VALUES (?, 'd', 'doc', ?, 'user', 'now', ?)",
                                 (f"d{i}", f"docs/d{i}.md", ids.new(c, "doc", ids.USER if i % 2 else ids.APP, ids.chat(c, f"chat{i % 20}"), handle=f"d{i}")["id"])))
HOT = {"a task's docs by where they were made": ("SELECT d.slug FROM entities e JOIN docs d ON d.entity = e.id WHERE e.made_in = ?", (3,)),
       "a task's docs by who made them": ("SELECT d.slug FROM entities e JOIN docs d ON d.entity = e.id WHERE e.by = ?", (1,)),
       "a doc's open comments": ("SELECT id FROM comments WHERE on_entity = ? AND status = 'open'", (d2,)),
       "a review's findings": ("SELECT id, status FROM comments WHERE review = ?", (5,)),
       "open terminals": ("SELECT id, name FROM terminals WHERE closed_at IS NULL", ()),
       "links to an entity": ("SELECT from_id, rel FROM links WHERE to_id = ?", (d1,)),
       "an entity by its handle": ("SELECT id FROM entities WHERE kind = ? AND handle = ?", ("comment", "k1")),
       "an entity by its uid": ("SELECT id FROM entities WHERE uid = ?", (b"x" * 16,)),
       "the newest of a kind, for its next handle": ("SELECT handle FROM entities WHERE kind = ? ORDER BY id DESC LIMIT 1", ("terminal",))}
for state in ("as the app runs (no statistics)", "after ANALYZE on 300 docs and terminals"):
    if state.startswith("after"):
        write(c, lambda c: c.execute("ANALYZE"))
    plans = {k: [r["detail"] for r in c.execute(f"EXPLAIN QUERY PLAN {sql}", args)] for k, (sql, args) in HOT.items()}
    for k, p in plans.items():
        print(f"     plan, {k}: {' | '.join(p)}")
    ok(f"Q1 {state}: every hot query searches an index; none scans a table",
       all(p and all("INDEX" in x and not x.startswith("SCAN") for x in p) for p in plans.values()))

OLD = fresh("old")
o = sqlite3.connect(OLD / "ai_sloth.db")
o.executescript((HERE.parent / "schema" / "task-db.sql").read_text() + "UPDATE schema_version SET version = 2;"
                "CREATE TABLE comments (id TEXT PRIMARY KEY, target TEXT NOT NULL, by TEXT NOT NULL, body TEXT NOT NULL);"
                "INSERT INTO docs (slug, title, kind, path, by, at) VALUES ('plan', 'Plan', 'plan', 'docs/plan.md', 'agent:builder', '2026-12-01T10:00:00Z'),"
                "('notes', 'Notes', 'doc', 'docs/notes.md', 'user', '2026-12-01T11:00:00Z');")
o.commit()
o.close()
(OLD / "docs").mkdir()
(OLD / "docs" / "plan.md").write_text("# Plan\none\ntwo\n")
(OLD / "comments.jsonl").write_text("\n".join(json.dumps(r) for r in [
    {"id": "k1", "at": "2026-12-01T12:00:00Z", "by": "user", "file": "doc:plan", "line": 2, "end_line": 3, "severity": "minor", "kind": "review", "status": "open", "review_round": 2},
    {"id": "k2", "at": "2026-12-01T12:01:00Z", "by": "reviewer:thermos", "file": "src/a.ts", "line": 7, "end_line": 7, "severity": "major", "kind": "review", "status": "open", "review_round": 2},
    {"id": "k2", "at": "2026-12-01T12:05:00Z", "by": "reviewer:thermos", "file": "src/a.ts", "line": 7, "end_line": 7, "severity": "major", "kind": "review", "status": "resolved", "review_round": 2}]) + "\n")
(OLD / "reviews.jsonl").write_text(json.dumps({"at": "2026-12-01T12:02:00Z", "id": "r1", "by": "agent:tester", "summary": "s", "comments": ["k2", "k9"]}) + "\n")
u = db.task_db(OLD)
handles = {(r[0], r[1]) for r in u.execute("SELECT kind, handle FROM entities WHERE kind IN ('doc', 'comment', 'review')")}
ok("UP1 an old task database is upgraded once: each doc, comment and review is an entity whose handle is its old id",
   u.execute("SELECT version FROM schema_version").fetchone()[0] == 3 and handles == {("doc", "plan"), ("doc", "notes"), ("comment", "k1"), ("comment", "k2"), ("review", "r1")}
   and u.execute("SELECT count(*) FROM docs WHERE entity IS NULL").fetchone()[0] == 0)
got = {r[0]: (r[1], r[2], r[3]) for r in u.execute("SELECT e.handle, b.kind, b.handle, e.made_in FROM entities e JOIN entities b ON b.id = e.by WHERE e.kind IN ('doc', 'comment', 'review')")}
ok("UP2 by is mapped (user to the person, agent:<role> to that session, others to the app) and old rows say made before origins were kept",
   got == {"plan": ("session", "builder", None), "notes": ("user", "local", None), "k1": ("user", "local", None),
           "k2": ("app", "ai_sloth", None), "r1": ("session", "tester", None)})
k1, k2 = ids.read(u, "comment", "k1"), ids.read(u, "comment", "k2")
ok("UP3 comments keep their place and latest state; a review's findings point at it, with its round",
   (k1["on_entity"], k1["anchor"], k2["anchor"], k2["status"]) == (f"doc:{ids.read(u, 'doc', 'plan')['uid']}", "L2-L3", "file:src/a.ts#L7", "resolved")
   and k2["review"] == f"review:{ids.read(u, 'review', 'r1')['uid']}" and ids.read(u, "review", "r1")["round"] == 2)
ok("UP4 old addresses still open: doc:plan#L2, comment:k1 with its record, review:r1",
   calls.address_read("t", OLD, "doc:plan#L2")["doc"]["text"] == "one"
   and calls.address_read("t", OLD, "comment:k1")["comment"]["record"]["line"] == 2 and calls.address_read("t", OLD, "review:r1")["ok"])
ok("UP5 opening it again changes nothing", db.task_db(OLD).execute("SELECT count(*) FROM entities").fetchone()[0]
   == u.execute("SELECT count(*) FROM entities").fetchone()[0])

H = fresh("live")
(H / "docs").mkdir()
(H / "docs" / "plan.md").write_text("# Plan\na\nb\n")
hc = db.task_db(H)
write(hc, lambda c: c.execute("INSERT INTO docs (slug, title, kind, path, by, at, entity) VALUES ('plan', 'Plan', 'plan', 'docs/plan.md', 'user', 'now', ?)",
                              (ids.new(c, "doc", ids.USER, handle="plan")["id"],)))
r, _ = comments.add(H, "agent:chat3", "doc:plan", 2, "Say why", kind="review", severity="major")
comments.set_status(H, r["id"], "user", "closed")
comments.reviewed(H, "r1", "agent:chat3", [r["id"]])
row = ids.read(hc, "comment", r["id"])
ok("C1 a comment written now keeps its session, its chat, its doc line and each status change",
   (row["anchor"], row["status"], row["level"]) == ("L2", "closed", "major") and row["by"].startswith("session:") and row["made_in"].startswith("chat:")
   and row["review"].startswith("review:"))

ok("O1 origins name who and where by handle, for the window: the doc list and a comment carry them",
   ids.origins(hc, "comment")[r["id"]]["by"] == "session:chat3" and ids.origins(hc, "comment")[r["id"]]["made_in"] == "chat:chat3"
   and task_docs.listing(H)[0]["origin"]["by"] == "user:local" and ids.read(hc, "review", "r1")["origin"]["by"] == "session:chat3")
plan = " ".join(x[3] for x in hc.execute("EXPLAIN QUERY PLAN SELECT e.handle, b.kind, m.kind FROM entities e LEFT JOIN entities b ON b.id = e.by "
                                          "LEFT JOIN entities m ON m.id = e.made_in WHERE e.kind = ?", ("doc",)))
ok(f"O1b the origins of a kind are read by index: {plan}", "SCAN" not in plan)

W = fresh("window")
shell = f"terminal-{uuid.uuid4()}"
bridge.call("t", W, "terminal_record", {"name": shell, "event": "opened"})
said = [bridge.call("t", W, "comment_add", {"file": "src/a.ts", "line": 1, "body": "why", "to": "chat1"}),
        bridge.call("t", W, "taskdoc_add", {"title": "Mine", "text": "# x\n"}),
        bridge.call("t", W, "pad_add", {"title": "Kept", "text": "a note"})]
reply = bridge.call("t", W, "comment_do", {"id": said[0]["comment"]["id"], "action": "reply", "text": "done"})
listed = {d["title"]: (d["origin"]["by"], d["origin"]["made_in"]) for d in bridge.call("t", W, "taskdocs_list", {})["docs"]}
mine = bridge.call("t", W, "comments_list", {})["comments"][0]["origin"]
ok("O2 your doc, kept note, comment and review reply are yours alone: no chat or terminal is their place, whatever was open",
   all(s["ok"] for s in said) and reply["ok"] and "resolve_made_in" not in reply["comment"]
   and (mine["by"], mine["made_in"]) == ("user:local", None) and listed == {"Mine": ("user:local", None), "Kept": ("user:local", None)})
bridge.call("t", W, "terminal_record", {"name": shell, "event": "exited"})
t = calls.address_read("t", W, "terminal:t-1")["terminal"]
ok("O3 a shell that exits by itself is closed by ai_sloth; its record lists both events",
   t["closed_at"] and [e["type"] for e in t["events"]] == ["opened", "closed"]
   and db.with_task(W, lambda c: c.execute("SELECT b.handle FROM events e JOIN entities b ON b.id = e.by WHERE e.type = 'closed'").fetchone()[0]) == "ai_sloth")
ok("O4 a review's record lists its findings with their lines", [f["line"] for f in calls.address_read("t", H, "review:r1")["review"]["findings"]] == [2])
TR2 = T / "timed.jsonl"
TR2.write_text(json.dumps({"type": "user", "uuid": "u-9", "timestamp": "2026-12-12T10:00:00.000Z", "message": {"content": "hi"}}) + "\n")
activity.record_messages(W, "chat1", str(TR2))
ok("O5 a message keeps the time its turn was taken, so the chat row is found by it", ids.read(db.task_db(W), "message", "m-1")["at"] == "2026-12-12T10:00:00.000Z")

(W / "docs").mkdir(exist_ok=True)
(W / "docs" / "raw.md").write_text("# Raw\n")
db.with_task(W, lambda c: [c.execute("INSERT INTO docs (slug, title, kind, path, by, at) VALUES ('raw', 'Raw', 'doc', 'docs/raw.md', 'agent:builder', 'then')"), c.commit()])
saved, why = task_docs.update(W, "user", "raw", "# Raw\n\nmore\n")
ok("O6 a doc row written without an entity can still be edited: it gets one, as an old row, and the edit is its event",
   saved and saved["updated_by"] == "user" and ids.origins(db.task_db(W), "doc")["raw"]["made_in"] is None)

print(f"test_ids: {passed} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
