#!/usr/bin/env python3
import json
import os
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
T = Path(tempfile.mkdtemp(prefix="sloth-linear-"))
os.environ["CLAUDE_GROUP_CONFIG"] = str(T / "config.json")
sys.path.insert(0, str(HERE))
import linear_board as LB
passed, failed = 0, []
TOKEN = "lin_api_test_value_never_shown"


def ok(name, cond):
    global passed
    if cond:
        passed += 1
        print(f"ok   {name}")
    else:
        failed.append(name)
        print(f"FAIL {name}")


CALLS = []
LINEAR = {"state": "Todo", "team": "PLA"}


def fake_request(method, url, headers, body=None):
    CALLS.append((url, headers, body))
    if "issueUpdate" in body["query"]:
        LINEAR["state"] = {"s2": "In Progress", "s3": "In Review"}[body["variables"]["s"]]
        return 200, {"data": {"issueUpdate": {"success": True, "issue": {"state": {"name": LINEAR["state"]}}}}}
    if body["variables"]["i"] != "PLA-7":
        return 200, {"data": {"issue": None}, "errors": [{"message": "Entity not found"}]}
    return 200, {"data": {"issue": {"id": "uuid-7", "identifier": "PLA-7", "url": "https://linear.app/x/issue/PLA-7", "title": "Export",
                                    "state": {"name": LINEAR["state"]}, "team": {"key": LINEAR["team"], "states": {"nodes": [
                                        {"id": "s3", "name": "In Review", "position": 3}, {"id": "s1", "name": "Todo", "position": 1},
                                        {"id": "s2", "name": "In Progress", "position": 2}]}}}}}


SECRETS = {"LINEAR_API_KEY": TOKEN}
LB.P.request = fake_request
LB.P.secret = lambda g, name: SECRETS.get(name)
LB.S.ROOT = T
(T / "app").mkdir()


def board(**kw):
    (T / "app" / "board.json").write_text(json.dumps({"linear_write": "ask", "status_when_step_starts": {"brainstorm": "In Progress"},
                                                      "status_after_publish": "In Review", **kw}))


board()
g = T / "sloth-pla-7"
g.mkdir()
(g / "group.json").write_text("{}")

ok("key: the task id when it is an issue key", LB.key_of(g) == "PLA-7")
(T / "sloth-notes").mkdir()
(T / "sloth-notes" / "group.json").write_text(json.dumps({"linear_key": "pla-9"}))
ok("key: group.json's linear_key wins; a task id that is no key names none", LB.key_of(T / "sloth-notes") == "PLA-9" and LB.key_of(T) is None)
ok("mapping: a step start and publish map as board.json says; other steps none",
   (LB.status_for("brainstorm"), LB.status_for("publish"), LB.status_for("plan")) == ("In Progress", "In Review", None))

r = LB.refresh(g)
b = r.get("board", {})
ok("refresh: the issue's status and its team's statuses in Linear's order", r["ok"] and b["status"] == "Todo" and [s["name"] for s in b["statuses"]] == ["Todo", "In Progress", "In Review"])
ok("refresh: kept in linear.json; the token only in the request header", json.loads((g / "linear.json").read_text())["key"] == "PLA-7"
   and CALLS[-1][1]["Authorization"] == TOKEN and TOKEN not in json.dumps(r) and TOKEN not in (g / "linear.json").read_text())

n = len(CALLS)
r = LB.write(g, "brainstorm")
ok("ask: without the user's click it asks and calls nothing", r.get("need") == "ask" and r["to"] == "In Progress" and len(CALLS) == n)
r = LB.write(g, "brainstorm", confirmed=True)
ok("ask: after the click the status changes and is logged who/what/when", r["ok"] and LINEAR["state"] == "In Progress"
   and [(x["by"], x["what"]) for x in map(json.loads, (g / "linear-writes.jsonl").read_text().splitlines())] == [("user", "PLA-7 to In Progress")])
ok("a step not in board.json leaves Linear as it is", LB.write(g, "plan", confirmed=True).get("skipped") is True)

board(linear_write="automatic")
r = LB.write(g, "publish")
ok("automatic: publish sets In Review without asking", r["ok"] and LINEAR["state"] == "In Review")

LINEAR["state"] = "Done"
r = LB.refresh(g)
ok("refresh: a status someone changed in Linear shows as differing from what ai_sloth set", r["board"]["differs"] and r["board"]["set_by_app"] == "In Review")

board(linear_write="off")
n = len(CALLS)
ok("off: never writes, never calls", LB.write(g, "publish", confirmed=True).get("skipped") is True and len(CALLS) == n)
board(linear_write="sometimes")
ok("an unknown linear_write counts as ask", LB.mode() == "ask")

board(linear_write="automatic", status_after_publish="Shipped")
r = LB.write(g, "publish")
ok("a status the team does not have is said, not guessed", not r["ok"] and "no status named Shipped" in r["status"])

board(linear_write="automatic")
LINEAR["team"] = "OPS"
r = LB.write(g, "publish")
ok("an issue on another team is never changed", not r["ok"] and "only the task's own team" in r["status"])

SECRETS.clear()
r = LB.refresh(g)
ok("no saved Linear key says how to add one", not r["ok"] and "LINEAR_API_KEY" in r["status"])
SECRETS["LINEAR_API_KEY"] = TOKEN
ok("an issue Linear does not have says Linear's words", "Entity not found" in LB.refresh(T / "sloth-notes")["status"])

SET, root, LB.S.ROOT = LB.R.SET, LB.S.ROOT, HERE.parent
said = SET.act("linear_statuses", {"statuses": {"plan": " Planning ", "publish": "Shipped", "test": ""}})
try:
    SET.act("linear_statuses", {"statuses": {"nope": "Done"}})
    refusal = ""
except SET.Wrong as e:
    refusal = str(e)
LB.S.ROOT = root
ok("settings: the user's status names are saved and read over board.json's; a step left out keeps board.json's",
   said == "Saved the Linear status names." and (LB.status_for("plan"), LB.status_for("publish"), LB.status_for("brainstorm"), LB.status_for("test"))
   == ("Planning", "Shipped", "In Progress", None) and "nope is not a step" in refusal)
SET.act("linear_statuses", {"statuses": {}})
ok("settings: no names saved is board.json's again", LB.status_for("publish") == "In Review" and "linear_statuses" not in json.loads((T / "config.json").read_text()))

print(f"\n{passed} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
