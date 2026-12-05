#!/usr/bin/env python3
import base64
import json
import os
import sqlite3
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
D = Path(tempfile.mkdtemp(prefix="sloth-lists-", dir=os.environ.get("SLOTH_TEST_TMP")))
os.environ.update(HC=str(HERE / "fake_hc.py"), FAKE_HC_DIR=str(D), CLAUDE_GROUP_CONFIG=str(D / "config" / "config.json"),
                  AI_SLOTH_APP_DB=str(D / "app.db"))
sys.path.insert(0, str(HERE.parent))
import bridge
import comments as RC
import db
import lists as LS

passed = failed = 0


def check(name: str, got: object, want: object) -> None:
    global passed, failed
    if got == want:
        passed += 1
        print(f"ok   {name}")
    else:
        failed += 1
        print(f"FAIL {name}\n     got  {got!r}\n     want {want!r}")


G = D / "spaces" / "sloth-t"
G.mkdir(parents=True)
(G / "group.json").write_text(json.dumps({"front": "ai_sloth", "roles": ["coordinator"]}))
do = lambda cid, action, text="": bridge.call("sloth-t", G, "comment_do", {"id": cid, "action": action, "text": text})
listed = lambda: {c["id"]: c for c in bridge.call("sloth-t", G, "comments_list", {})["comments"]}

mine = bridge.comment_add("sloth-t", G, "a.ts", 3, "Why twice?")["comment"]
check("the user edits their own comment; the edit is marked",
      (lambda r: (r["ok"], r["comment"]["body"], bool(r["comment"]["edited_at"])))(do(mine["id"], "edit", "  Why is this called twice?  ")),
      (True, "Why is this called twice?", True))
check("an empty edit is refused", do(mine["id"], "edit", "   ")["ok"], False)
check("an edit too long is refused", do(mine["id"], "edit", "x" * 20001)["ok"], False)
RC.write(G, {**RC.records(G)[0], "id": "k9", "by": "reviewer:sonarqube"})
check("someone else's comment is not edited", do("k9", "edit", "mine now")["ok"], False)
check("someone else's review comment is not deleted", do("k9", "delete")["ok"], False)
check("the user deletes their own review comment; it leaves the list", (do(mine["id"], "delete")["ok"], mine["id"] in listed()), (True, False))
check("a deleted comment is not edited", do(mine["id"], "edit", "again")["ok"], False)
check("undo brings it back with its old status",
      (lambda r: (r["ok"], r["comment"]["status"], "before_delete" in r["comment"]))(do(mine["id"], "undelete")), (True, "open", False))
check("undo of a comment not deleted says so", do(mine["id"], "undelete")["ok"], False)
check("an unknown comment is refused in words", do("k77", "delete"), {"ok": False, "error": "There is no comment k77."})

chat = lambda: (lambda c: (c["delivered"], c.get("delivered_to"), c.get("chat_change"), c["edited"]))(listed()[mine["id"]])
mark_sent = lambda: RC.write(G, {**RC.records(G)[0], "delivered_at": "2026-12-05T10:00:00Z"})
check("the list says whether the chat has it and whether it was edited", chat(), (False, "coordinator", None, True))
RC.write(G, {**RC.records(G)[0], "delivered_to": "coordinator", "delivered_at": None})
do(mine["id"], "delete")
check("deleting one the chat has not had yet takes it off the way to the chat",
      {k: RC.records(G)[0].get(k) for k in ("status", "delivered_to", "chat_change")}, {"status": "deleted", "delivered_to": None, "chat_change": None})
check("undo puts it back on its way", (do(mine["id"], "undelete")["ok"], chat()), (True, (False, "coordinator", None, True)))
mark_sent()
check("a delivered comment is marked delivered", chat(), (True, "coordinator", None, True))
check("editing a delivered comment reaches the chat as an edit", (do(mine["id"], "edit", "Called twice: why?")["ok"], chat()),
      (True, (False, "coordinator", "edited", True)))
check("a second edit before the chat has it stays an edit", (do(mine["id"], "edit", "Why twice?")["ok"], chat()), (True, (False, "coordinator", "edited", True)))
mark_sent()
do(mine["id"], "delete")
check("deleting a delivered comment sends the chat a withdrawal",
      {k: RC.records(G)[0].get(k) for k in ("status", "delivered_at", "chat_change")}, {"status": "deleted", "delivered_at": None, "chat_change": "withdrawn"})
check("undo before the withdrawal is sent: as it was, nothing sent", (do(mine["id"], "undelete")["ok"], chat()), (True, (True, "coordinator", "edited", True)))
do(mine["id"], "delete")
mark_sent()
check("undo after the withdrawal reached the chat: sent again as restored", (do(mine["id"], "undelete")["ok"], chat()),
      (True, (False, "coordinator", "restored", True)))

CARD = {"id": "k1", "file": "a.ts", "line": 3, "end_line": 3, "level": "major", "body": "Why twice?", "answer": "Call it once", "status": "resolved", "review": "comment"}
SAID = "ai_sloth comments " + json.dumps({"comments": [CARD]})
NOTES = [{"at": "2026-12-05T10:00:00Z", "from": "ai_sloth", "kind": "comments", "text": SAID, "comments": [CARD, "not a comment"]},
         {"at": "2026-12-05T10:01:00Z", "from": "coordinator", "kind": "said", "text": SAID}]
items = bridge.chat_items(NOTES, [], [], [], None, lambda text, terms: text)
check("an inbox entry of kind comments becomes a comment item with each comment's fields",
      items[0], {"type": "comment", "at": "2026-12-05T10:00:00Z", "msg": "n1", "from": "ai_sloth", "comments": [CARD]})
check("the kind decides, not the words: a said note with the same text stays a said note", items[1]["type"], "said")
(G / "inbox.jsonl").write_text("".join(json.dumps(n) + "\n" for n in NOTES))
said = bridge.R.messages(G)
check("the message list gives the same comment item", (said[0]["type"], said[0]["comments"], said[1]["type"], "comments" in said[1]),
      ("comment", [CARD], "normal", False))

HANDOFF = D / "implement-handoff.md"
HANDOFF.write_text("## Agreed\n\n- Export as CSV\n- No paging\n\n## Not verified\n\n- Large files\n\n## Next\n\n- Test the export\n")
check("a signed-off step's quick summary goes to the chat inbox", (bridge.R.record_glance(G, "implement", HANDOFF)[0], bridge.R.jsonl(G / "inbox.jsonl")[-1]["kind"]),
      (True, "glance"))
GLANCE = {"step": "implement", "agreed": ["Export as CSV", "No paging"], "not_verified": ["Large files"], "next": ["Test the export"]}
last = bridge.R.jsonl(G / "inbox.jsonl")[-1]
check("the chat shows it as a glance item with the step's lists",
      bridge.chat_items([last], [], [], [], None, lambda text, terms: text), [{"type": "glance", "at": last["at"], "msg": "n1", "from": "ai_sloth", **GLANCE}])
check("the message list gives the same glance item", {k: bridge.R.messages(G)[-1][k] for k in ("type", *GLANCE)}, {"type": "glance", **GLANCE})
check("a missing handoff is said, and nothing is written", (bridge.R.record_glance(G, "test", D / "none.md")[0], len(bridge.R.jsonl(G / "inbox.jsonl"))), (False, 3))

call = lambda cmd, args=None: bridge.call("sloth-t", G, cmd, args or {})
check("no task database yet: no decisions, and none is made", (call("decisions_list"), (G / "ai_sloth.db").exists()), ({"ok": True, "decisions": []}, False))
db.add_decision(G, what="Keep the retry", reason="the API drops calls", by="user")
check("decisions come back in order with their fields", [(d["id"], d["what"], d["by"]) for d in call("decisions_list")["decisions"]], [("d-1", "Keep the retry", "user")])
first = db.add_learning(task_id="t1", repository="git@x:a/app.git", body="Run the build first", by="s1", from_address="lint:f-12")
bare = db.add_learning(task_id="t1", body="No repository here", by="s1")
learning = lambda: {k: call("learnings_list")["learnings"][0][k] for k in ("id", "scope", "task_id", "repository", "body", "by", "from_address", "in_use")}
check("a new learning is in use, for its task", learning(), {"id": first, "scope": "task", "task_id": "t1", "repository": "git@x:a/app.git",
                                                              "body": "Run the build first", "by": "s1", "from_address": "lint:f-12", "in_use": True})
check("keep widens it to its repository, then to everyone",
      [call("learning_do", {"id": first, "action": "keep", "scope": s}) for s in ("repository", "everyone")] + [learning()["scope"]],
      [{"ok": True, "status": "The learning is kept for git@x:a/app.git."}, {"ok": True, "status": "The learning is kept for everyone."}, "everyone"])
check("keep refuses the task scope, an unknown scope, and the repository for a learning with none",
      [call("learning_do", {"id": i, "action": "keep", "scope": s})["ok"] for i, s in ((first, "task"), (first, None), (bare, "repository"))], [False, False, False])
check("edit changes its words", (call("learning_do", {"id": first, "action": "edit", "body": " Run the build before the tests "})["ok"],
      learning()["body"]), (True, "Run the build before the tests"))
check("stop keeps it in the list, marked no longer in use", (call("learning_do", {"id": first, "action": "stop"}),
      [(r["id"], r["in_use"]) for r in call("learnings_list")["learnings"]]),
      ({"ok": True, "status": "The learning is no longer given to sessions; it stays in the list for history."}, [(first, False), (bare, True)]))
check("keep on a stopped learning puts it back in use, its scope unchanged", (call("learning_do", {"id": first, "action": "keep"}), learning()["in_use"],
      learning()["scope"]), ({"ok": True, "status": "The learning is in use again."}, True, "everyone"))
check("the changes log records each done action, the stop and the undo too",
      db.with_task(G, lambda c: [tuple(r) for r in c.execute("SELECT by, address, action FROM changes WHERE address LIKE 'learning:%'")]),
      [("user", f"learning:{first}", "update")] * 5)
check("an empty edit, an unknown action and an unknown learning are refused",
      [call("learning_do", a)["ok"] for a in ({"id": first, "action": "edit", "body": " "}, {"id": first, "action": "drop"}, {"id": "l-9", "action": "stop"})],
      [False, False, False])

OLD = D / "old-app.db"
with sqlite3.connect(OLD) as old:
    old.executescript("CREATE TABLE schema_version (version INTEGER NOT NULL); INSERT INTO schema_version VALUES (1);"
                      "CREATE TABLE learnings (id TEXT PRIMARY KEY, scope TEXT NOT NULL CHECK (scope IN ('repository','everyone')), repository TEXT,"
                      " body TEXT NOT NULL, from_address TEXT NOT NULL, kept_by TEXT NOT NULL DEFAULT 'user', kept_at TEXT NOT NULL);"
                      "INSERT INTO learnings VALUES ('l-1', 'everyone', NULL, 'Use uv', 'task t1', 'user', '2026-12-01T00:00:00Z');")
old.close()
upgraded = db.open_db(OLD, "app-db.sql")
check("a version 1 app database keeps its learnings, the task taken from where it came from",
      ([dict(r) for r in upgraded.execute("SELECT * FROM learnings")], upgraded.execute("SELECT version FROM schema_version").fetchone()[0]),
      ([{"id": "l-1", "scope": "everyone", "task_id": "t1", "repository": None, "body": "Use uv", "by": "user", "from_address": "task t1",
         "at": "2026-12-01T00:00:00Z", "stopped_at": None}], 3))
upgraded.close()
OLD2 = D / "old2-app.db"
with sqlite3.connect(OLD2) as old:
    old.executescript("CREATE TABLE schema_version (version INTEGER NOT NULL); INSERT INTO schema_version VALUES (2);"
                      "CREATE TABLE learnings (id TEXT PRIMARY KEY, scope TEXT NOT NULL, task TEXT, repository TEXT, body TEXT NOT NULL, from_address TEXT NOT NULL,"
                      " kept_by TEXT NOT NULL DEFAULT 'user', kept_at TEXT NOT NULL, stopped_at TEXT);"
                      "INSERT INTO learnings VALUES ('l-1', 'task', 'pla-1', NULL, 'a', 'lint:f-1', 'user', '2026-12-02T00:00:00Z', '2026-12-03T00:00:00Z'),"
                      " ('l-2', 'everyone', NULL, NULL, 'b', 'lint:f-2', 'user', '2026-12-02T00:00:00Z', NULL);")
old.close()
upgraded = db.open_db(OLD2, "app-db.sql")
check("a version 2 app database moves task to task_id and kept_at to at, keeps stopping; no task found says unknown",
      [tuple(r) for r in upgraded.execute("SELECT id, task_id, by, at, stopped_at FROM learnings")],
      [("l-1", "pla-1", "user", "2026-12-02T00:00:00Z", "2026-12-03T00:00:00Z"), ("l-2", "unknown", "user", "2026-12-02T00:00:00Z", None)])
upgraded.close()

jwt = lambda claims: "e30." + base64.urlsafe_b64encode(json.dumps(claims).encode()).decode().rstrip("=") + ".sig"
VALUES = {"OLD_JWT": jwt({"exp": 1000}), "NEW_JWT": jwt({"exp": 4102444800}), "LINEAR_API_KEY": "lin_api_plain_value"}
asked = []
LS.NM.secret_values = lambda g, names: asked.append(list(names)) or {n: VALUES.get(n, "") for n in names}
(G / "credentials").mkdir()
for n in VALUES:
    (G / "credentials" / f"{n}.gpg").write_text("")
db.with_task(G, lambda c: c.executescript("INSERT INTO secrets VALUES ('GITHUB_TOKEN', NULL, 'credentials', '2026-12-05T10:00:00Z');"
                                          "INSERT INTO secrets VALUES ('NEW_JWT', NULL, 'credentials', '2026-12-05T10:00:00Z');"))
got = call("secrets_status")
check("each secret: needed or not, missing, expired from the token, or saved",
      [(s["name"], s["needed"], s["status"], s["expires_at"]) for s in got["secrets"]],
      [("GITHUB_TOKEN", True, "missing", None), ("LINEAR_API_KEY", False, "saved", None),
       ("NEW_JWT", True, "saved", "2100-01-01T00:00:00Z"), ("OLD_JWT", False, "expired", "1970-01-01T00:16:40Z")])
check("only saved names are read, and no value is in the answer", (asked, any(v in json.dumps(got) for v in VALUES.values())),
      ([["LINEAR_API_KEY", "NEW_JWT", "OLD_JWT"]], False))
check("a token that is not a JWT, or has no exp, has no expiry", [LS.token_expiry(v) for v in ("a.b.c", "abc", jwt({"sub": 1}), jwt({"exp": True}))], [None] * 4)

sent = []
LS.LB.P.secret = lambda g, name: "lin_api_test" if name == "LINEAR_API_KEY" else None
PAGES = {None: ({"hasNextPage": True, "endCursor": "cur-1"}, "PLA-9"), "cur-1": ({"hasNextPage": False, "endCursor": "cur-2"}, "PLA-3")}
LS.LB.P.request = lambda method, url, headers, body=None: sent.append(body) or (200, {"data": {"issues": {"pageInfo": PAGES[body["variables"]["a"]][0], "nodes": [
    {"identifier": PAGES[body["variables"]["a"]][1], "title": "Export", "url": "https://linear.app/x/issue/PLA-9", "priority": 2,
     "updatedAt": "2026-12-05T09:00:00Z", "state": {"name": "In Progress"}, "assignee": None}]}}})
check("a task with no Linear issue has no team, and nothing is asked", (call("linear_team_issues")["ok"], sent), (False, []))
(G / "group.json").write_text(json.dumps({"front": "ai_sloth", "roles": ["coordinator"], "linear_key": "pla-7"}))
got = call("linear_team_issues")
check("the team's first 100 open issues, asked once for the task's own team, with the mark for more",
      (got["team"], got["issues"], got["next"], len(sent), sent[0]["variables"]),
      ("PLA", [{"key": "PLA-9", "title": "Export", "url": "https://linear.app/x/issue/PLA-9", "priority": 2, "updated_at": "2026-12-05T09:00:00Z",
                "status": "In Progress", "assignee": None}], "cur-1", 1, {"t": "PLA", "a": None}))
check("only open issues are asked for", '"completed","canceled"' in sent[0]["query"], True)
more = call("linear_team_issues", {"after": "cur-1"})
check("load more asks for the next page; the last page has no mark", ([i["key"] for i in more["issues"]], more["next"], sent[-1]["variables"]),
      (["PLA-3"], None, {"t": "PLA", "a": "cur-1"}))
check("a mark that is not text is refused before anything is sent", (call("linear_team_issues", {"after": 5})["ok"], len(sent)), (False, 2))
LS.LB.P.secret = lambda g, name: None
check("no Linear key: said plainly, nothing sent", (call("linear_team_issues")["ok"], len(sent)), (False, 2))

print(f"\n{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
