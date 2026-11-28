#!/usr/bin/env python3
"""Agent activity against a stand-in task: the message record (group_read.messages). Nothing outside a temp folder."""
import json
import os
import sys
import tempfile
from pathlib import Path

T = Path(tempfile.mkdtemp())
os.environ.update(CLAUDE_GROUP_CONFIG=str(T / "config.json"))
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import group_read as R  # noqa: E402

passed, failed = 0, []


def ok(name, cond):
    global passed
    if cond:
        passed += 1
        print(f"ok   {name}")
    else:
        failed.append(name)
        print(f"FAIL {name}")


def rows(path, *items):
    path.write_text("".join(json.dumps(x) + "\n" for x in items))


G = T / "sloth-a"
(G / "cards").mkdir(parents=True)
rows(G / "talk-sent.jsonl", {"at": "2026-11-28T10:00:00Z", "text": "plan the fix"}, {"at": "2026-11-28T10:05:00Z", "text": "and the tests?"},
     {"at": "2026-11-28T10:20:00Z", "text": "ship it"})
rows(G / "inbox.jsonl", {"at": "2026-11-28T10:01:00Z", "from": "coordinator", "kind": "info", "text": "Planning", "re": 1},
     {"at": "2026-11-28T10:10:00Z", "from": "builder", "kind": "info", "text": "Tests added"},
     {"at": "2026-11-28T10:11:00Z", "from": "coordinator", "kind": "card", "card": "c1", "version": 1})
(G / "cards" / "c1.v1.json").write_text(json.dumps({"id": "c1", "version": 1, "title": "Agree the plan"}))
(G / "stage.json").write_text(json.dumps({"stage": 3, "history": [{"at": "2026-11-28T10:03:00Z", "from": 1, "to": 2},
                                                                   {"at": "2026-11-28T10:10:30Z", "from": 2, "to": 3}]}))
M = R.messages(G)
ok("M1 messages: the user's lines and the inbox rows in time order, with their ids and authors",
   [(m["id"], m["author"]) for m in M] == [("u1", "user"), ("n1", "coordinator"), ("u2", "user"), ("n2", "builder"), ("n3", "coordinator"), ("u3", "user")])
ok("M2 messages: is_replied by a re: or by any later agent message; the last line waits; agent messages carry none",
   [m["is_replied"] for m in M] == [True, None, True, None, None, False])
ok("M3 messages: step is the stage at the time each was written", [m["step"] for m in M] ==
   ["gaps-and-dependencies", "gaps-and-dependencies", "plan", "plan", "implementation", "implementation"])
ok("M4 messages: a card is an approval named by its title; re:1 links to u1",
   (M[4]["type"], M[4]["text"], M[1]["reply_to"], M[1]["type"], M[0]["time"]) == ("approval", "Card c1: Agree the plan", "u1", "normal", "2026-11-28T10:00:00Z"))
(G / "stage.json").unlink()
ok("M5 messages: a task without stages has no step; an empty task has no messages",
   [m["step"] for m in R.messages(G)] == [None] * 6 and R.messages(T / "none") == [])
ok("M6 unanswered: only the line no agent message follows, late after the limit",
   R.unanswered(R.jsonl(G / "inbox.jsonl"), R.jsonl(G / "talk-sent.jsonl"), "2026-11-28T10:20:31Z", 30) == [{"n": 3, "at": "2026-11-28T10:20:00Z", "waited": 31, "late": True}])

print(f"{passed} of {passed + len(failed)} pass")
sys.exit(1 if failed else 0)
