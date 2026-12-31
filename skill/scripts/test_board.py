#!/usr/bin/env python3
import importlib.util
import json
import os
import sys
import tempfile
from pathlib import Path

T = Path(tempfile.mkdtemp())
DESKTOP = Path(__file__).resolve().parent.parent.parent / "desktop"
os.environ.update(HC=str(DESKTOP / "test" / "fake_hc.py"), FAKE_HC_DIR=str(T))
import publish

sys.path.insert(0, str(DESKTOP))
SPEC = importlib.util.spec_from_file_location("board", DESKTOP / "board.py")
bd = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(bd)
passed, failed = [], []


def ok(name: str, cond: bool) -> None:
    (passed if cond else failed).append(name)
    print(f"{'ok  ' if cond else 'FAIL'} {name}")


def task(name: str, front: str = "ai_sloth", **extra) -> Path:
    d = T / "spaces" / f"sloth-{name}"
    d.mkdir(parents=True)
    (d / "group.json").write_text(json.dumps({"front": front, "name": name, "task_title": f"Title {name}", **extra}))
    return d


def typed(*steps: tuple) -> dict:
    return {f"chat{n}": {"role": "helper", "helper": True, "step": s} for n, s in steps}


(T / "states.json").write_text(json.dumps({"chat1": "idle", "chat2": "working"}))
task("chat1", agents={"chat1": {"role": "helper", "helper": True}})
task("plan1", agents=typed((1, "plan")))
task("impl1", agents=typed((1, "plan"), (2, "implement")), archived_at="2026-12-06T00:00:00Z")
task("gone1", agents={**typed((5, "review")), "chat6": {"role": "helper", "helper": True, "ended": "2026-12-06T00:00:00Z"}})
(task("pub1", agents=typed((1, "test"))) / "published.json").write_text("{}")
task("other", front="claude-group", agents=typed((1, "plan")))
got = bd.board("chat1", T / "spaces" / "sloth-chat1")
by = {t["id"]: t for t in got["tasks"]}
plan1 = by["plan1"]

ok("B1 only ai_sloth tasks are listed", sorted(by) == ["chat1", "gone1", "impl1", "plan1", "pub1"])
ok("B2 a chat with no type says none; one with no terminal is stopped; an ended one is left out",
   ([c["type"] for c in by["chat1"]["chats"]], [c["state"] for c in by["gone1"]["chats"]]) == ([None], ["stopped"]))
ok("B3 a chat carries its type in words, its name and its state", [(c["name"], c["label"], c["type"], c["state"]) for c in plan1["chats"]] == [("chat1", "Chat", "Plan", "idle")])
ok("B4 the newest chat comes first", [(c["name"], c["state"]) for c in by["impl1"]["chats"]] == [("chat2", "working"), ("chat1", "idle")])
ok("B6 an archived task is listed, marked, and counted", by["impl1"]["archived"] and not plan1["archived"] and got["archived_count"] == 1)
ok("B7 each task says how much waits for the user, and carries its title and folder",
   plan1["waiting_for_you"] == 0 and plan1["title"] == "Title plan1" and plan1["folder"].endswith("sloth-plan1"))
ok("B8 a task row carries no stage: chats do not say how far a task is", sorted(plan1) == ["archived", "at", "chats", "cwd", "deleted_at", "folder", "id", "issue", "one_time", "pull_requests",
                                                                                            "title", "waiting_for_you"])
(T / "spaces" / "sloth-pub1" / "published.json").write_text(json.dumps({"at": "2026-12-16T09:00:00Z", "pull_requests": ["https://github.com/acme/app/pull/12", "not a link"]}))
ok("B11 a published task carries its pull request's link and number, nothing else from the file; a task never published has none",
   [t["pull_requests"] for t in bd.board("chat1", T / "spaces" / "sloth-chat1")["tasks"] if t["id"] in ("pub1", "plan1")]
   == [[], [{"url": "https://github.com/acme/app/pull/12", "number": 12}]])

w = task("wait1")
notes = [{"kind": "info", "at": "2026-12-06T01:00:00Z", "from": "chat1", "text": "done"},
         {"kind": "question", "at": "2026-12-06T02:00:00Z", "from": "chat2", "text": "Which one?"}]
(w / "inbox.jsonl").write_text("".join(json.dumps(n) + "\n" for n in notes))
(w / "ask-cards").mkdir()
for cid, answer in (("a1", "Emails"), ("a2", None)):
    (w / "ask-cards" / f"{cid}.json").write_text(json.dumps({"id": cid, "by": "agent:chat2", "answer": answer}))
(w / "permissions").mkdir()
perm = {"id": "p1", "role": "chat2", "at": bd.group_read.now(), "wait": 600}
(w / "permissions" / "p1.json").write_text(json.dumps(perm))
items = bd.waiting_items(w)
ok("W1 each waiting item says its kind, the session that asked, and where it is: a chat message, card or permission",
   items == [{"kind": "question", "role": "chat2", "target": "msg:n2"},
             {"kind": "card", "role": "chat2", "target": "card:a2"},
             {"kind": "permission", "role": "chat2", "target": "permission:p1"}])
ok("W2 the board's waiting count is the same list", bd.waiting(w) == 3)
answered = {"at": "2026-12-06T03:00:00Z", "text": "q1 the first"}
(w / "talk-sent.jsonl").write_text(json.dumps(answered) + "\n")
left = [i["target"] for i in bd.waiting_items(w)]
ok("W3 an answered question leaves the list", left == ["card:a2", "permission:p1"])
ok("W4 an item with no asker names no session, never a coordinator", bd.role_of(None) == "")

g = task("pubrun")
ONE_REPO = [{"repo": "/r", "name": "r", "branch": "b"}]
publish.card = lambda g: {"open_comments": [], "repos": ONE_REPO}
publish.push = lambda repo, r: (False, "not pushed: rejected.")
publish.run(g, {"repos": [{"repo": "/r", "push": True, "pull_request": True}]})
ok("B9 an Open pull request that failed records nothing", not (g / "published.json").exists())
publish.push = lambda repo, r: (True, "pushed b.")
publish.pull_request = lambda g, r, title, body: (True, "pull request opened: https://github.com/acme/app/pull/5")
publish.run(g, {"repos": [{"repo": "/r", "push": True, "pull_request": True}]})
ok("B10 an Open pull request that went through records when it ran and its link",
   json.loads((g / "published.json").read_text())["pull_requests"] == ["https://github.com/acme/app/pull/5"] and
   "at" in json.loads((g / "published.json").read_text()))

print(f"test_board: {len(passed)} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
