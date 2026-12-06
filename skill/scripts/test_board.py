#!/usr/bin/env python3
import importlib.util
import json
import sqlite3
import sys
import tempfile
from pathlib import Path

import db
import publish

T = Path(tempfile.mkdtemp())
DESKTOP = Path(__file__).resolve().parent.parent.parent / "desktop"
sys.path.insert(0, str(DESKTOP))
SPEC = importlib.util.spec_from_file_location("board", DESKTOP / "board.py")
bd = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(bd)
passed, failed = [], []


def ok(name: str, cond: bool) -> None:
    (passed if cond else failed).append(name)
    print(f"{'ok  ' if cond else 'FAIL'} {name}")


def task(name: str, stage: int | None = None, front: str = "ai_sloth", **extra) -> Path:
    d = T / "spaces" / f"sloth-{name}"
    d.mkdir(parents=True)
    (d / "group.json").write_text(json.dumps({"front": front, "name": name, "task_title": f"Title {name}", **extra}))
    if stage:
        s = {"flow": "feature", "size": "journey", "steps": JOURNEY, "stage": stage}
        (d / "stage.json").write_text(json.dumps(s))
    return d


def step_done(d: Path, sid: str) -> None:
    sql = "INSERT INTO steps (id, step_id, step_version, position, status) VALUES ('si-9', ?, 1, 9, 'done')"

    def go(c: sqlite3.Connection) -> None:
        with c:
            c.execute(sql, (sid,))
    db.with_task(d, go)


JOURNEY = ["brainstorm", "plan", "implement", "test", "review", "publish"]
task("chat1")
task("plan1", 2)
task("impl1", 3, archived_at="2026-12-06T00:00:00Z")
step_done(task("last1", 6), "publish")
task("last2", 6)
(task("pub1", 5) / "published.json").write_text("{}")
task("other", 2, front="claude-group")
got = bd.board("chat1", T / "spaces" / "sloth-chat1")
by = {t["id"]: t for t in got["tasks"]}
plan1 = by["plan1"]

ok("B1 only ai_sloth tasks are listed", sorted(by) == ["chat1", "impl1", "last1", "last2", "plan1", "pub1"])
ok("B2 a task with no flow is in the chat column with no step",
   by["chat1"]["column"] == "chat" and by["chat1"]["step_id"] is None)
ok("B3 a task at a step is in that step's column with its name and 'step 2 of 6'",
   (plan1["column"], plan1["step_name"], plan1["step_index"], plan1["step_count"]) == ("plan", "Plan", 2, 6))
ok("B4 the last step's session ended means done", by["last1"]["column"] == "done")
ok("B5 at the last step but not ended stays in that step's column", by["last2"]["column"] == "publish")
ok("B6 Publish having run means done, whatever step it is at", by["pub1"]["column"] == "done")
ok("B7 an archived task is listed, marked, and counted",
   by["impl1"]["archived"] and not plan1["archived"] and got["archived_count"] == 1)
ok("B8 the columns are only the steps some task is at, in workflow order",
   [s["id"] for s in got["steps"]] == ["plan", "implement", "publish"] and got["steps"][0]["name"] == "Plan")
ok("B9 each task says how much waits for the user, and carries its title and folder",
   plan1["waiting_for_you"] == 0 and plan1["title"] == "Title plan1" and plan1["folder"].endswith("sloth-plan1"))
o = bd.workflow_order()
ok("B10 workflow order: brainstorm, plan, implement, test, review, publish keep their order",
   [o.index(s) for s in JOURNEY] == sorted(o.index(s) for s in JOURNEY))

w = task("wait1", 2)
notes = [{"kind": "info", "at": "2026-12-06T01:00:00Z", "from": "builder", "text": "done"},
         {"kind": "question", "at": "2026-12-06T02:00:00Z", "from": "step2", "text": "Which one?"}]
(w / "inbox.jsonl").write_text("".join(json.dumps(n) + "\n" for n in notes))
(w / "ask-cards").mkdir()
for cid, answer in (("a1", "Emails"), ("a2", None)):
    (w / "ask-cards" / f"{cid}.json").write_text(json.dumps({"id": cid, "by": "agent:step2", "answer": answer}))
(w / "permissions").mkdir()
perm = {"id": "p1", "role": "step2", "at": bd.group_read.now(), "wait": 600}
(w / "permissions" / "p1.json").write_text(json.dumps(perm))
items = bd.waiting_items(w)
ok("W1 each waiting item says its kind, the session that asked, and where it is: a chat message, card or permission",
   items == [{"kind": "question", "role": "step2", "target": "msg:n2"},
             {"kind": "card", "role": "step2", "target": "card:a2"},
             {"kind": "permission", "role": "step2", "target": "permission:p1"}])
ok("W2 the board's waiting count is the same list", bd.waiting(w) == 3)
answered = {"at": "2026-12-06T03:00:00Z", "text": "q1 the first"}
(w / "talk-sent.jsonl").write_text(json.dumps(answered) + "\n")
left = [i["target"] for i in bd.waiting_items(w)]
ok("W3 an answered question leaves the list", left == ["card:a2", "permission:p1"])
agents = {"step2": {"step": "plan"}, "coordinator": {}}
ok("W4 a step session's row carries its step, step name and label; the chat session is labelled ai_sloth",
   bd.session_step(agents, "step2") == {"step": "plan", "step_name": "Plan", "label": "Plan"}
   and bd.session_step(agents, "coordinator") == {"step": None, "step_name": None, "label": "ai_sloth"})

g = task("pubrun", 5)
ONE_REPO = [{"repo": "/r", "name": "r", "branch": "b"}]
publish.card = lambda g: {"needs_yes": False, "not_done": [], "repos": ONE_REPO}
publish.commit = lambda repo, message: (False, "nothing to commit.")
publish.run(g, {"repos": [{"repo": "/r", "commit": True, "message": "m"}]})
ok("B11 a Publish run that failed records nothing", not (g / "published.json").exists())
publish.commit = lambda repo, message: (True, "committed.")
publish.run(g, {"repos": [{"repo": "/r", "commit": True, "message": "m"}]})
ok("B12 a Publish run that did its ticked actions records when it ran",
   "at" in json.loads((g / "published.json").read_text()))

print(f"test_board: {len(passed)} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
