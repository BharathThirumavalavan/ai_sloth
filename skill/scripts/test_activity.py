#!/usr/bin/env python3
"""Agent activity against a stand-in task: the message record, reply timer, progress board and reminders.
Nothing outside a temp folder."""
import json
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path

T = Path(tempfile.mkdtemp())
STUB = '#!/bin/sh\n[ "$1" = send ] && printf \'%s\\t%s\\n\' "$2" "$3" >>"$0.sent"\n'
(T / "hc").write_text(STUB)
(T / "hc").chmod(0o755)
os.environ.update(CLAUDE_GROUP_CONFIG=str(T / "config.json"), HC=str(T / "hc"), CLAUDE_GROUP_REPLY_LIMIT="2")
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import activity as A  # noqa: E402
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
default = subprocess.run([sys.executable, "-c", "import group_read; print(group_read.REPLY_LIMIT)"], cwd=HERE, capture_output=True, text=True,
                         env={k: v for k, v in os.environ.items() if k != "CLAUDE_GROUP_REPLY_LIMIT"}).stdout
ok("M6 unanswered: only the line no agent message follows, late after the limit, 30 s unless set",
   R.unanswered(R.jsonl(G / "inbox.jsonl"), R.jsonl(G / "talk-sent.jsonl"), "2026-11-28T10:20:31Z", 30) == [{"n": 3, "at": "2026-11-28T10:20:00Z", "waited": 31, "late": True}]
   and default == "30.0\n")

sent = lambda: (T / "hc.sent").read_text().splitlines() if (T / "hc.sent").exists() else []  # noqa: E731
say = lambda text, ago=0: rows(G / "talk-sent.jsonl", *R.jsonl(G / "talk-sent.jsonl"), {"at": R.utc(time.time() - ago), "text": text})  # noqa: E731
rows(G / "talk-sent.jsonl", {"at": R.utc(time.time() - 120), "text": "plan the fix"})
rows(G / "inbox.jsonl", {"at": R.utc(time.time() - 60), "from": "builder", "kind": "info", "text": "On it"})
A.hook(G, "t1", "coordinator", {"hook_event_name": "PostToolUse"})
ok("R1 timer: a message an agent message came after is never pinged", sent() == [] and A.waiting(G) == [])
say("is it done?", ago=50)
rows(G / "inbox.jsonl", *R.jsonl(G / "inbox.jsonl"), {"at": R.now(), "from": "tester", "kind": "info", "text": "Server stopped answering", "by": "script"})
A.hook(G, "t1", "coordinator", {"hook_event_name": "PostToolUse"})
A.hook(G, "t1", "coordinator", {"hook_event_name": "PostToolUse"})
ok("R2 timer: a script's row is no reply; past the limit the coordinator's terminal is pinged once per message, naming it", len(sent()) == 1
   and sent()[0].startswith("t1-coordinator\t[reply timer] Message msg:u2 has no reply in the chat after 50 s. Your terminal is not seen by the user.")
   and [r["n"] for r in R.jsonl(G / "notes" / "nudged.jsonl")] == [2])
say("are you there?", ago=50)
(T / "hc").write_text(STUB + '[ "$1" = read ] && printf "Do you want to proceed?\\n❯ 1. Yes\\n  2. No\\n"\n')
A.RETRY_S = 1
A.hook(G, "t1", "coordinator", {"hook_event_name": "PostToolUse"})
A.hook(G, "t1", "coordinator", {"hook_event_name": "PostToolUse"})
ok("R3a timer: nothing is typed while the coordinator's screen shows a question; one retry waits",
   len(sent()) == 1 and A.waiting(G)[0]["n"] == 3 and (G / "notes" / "ping-retry").exists())
(T / "hc").write_text(STUB)


def wait_sent(n, secs=5):
    for _ in range(secs * 10):
        if len(sent()) >= n:
            break
        time.sleep(0.1)
    return len(sent())


ok("R3b timer: once the question is gone the retry pings, once", wait_sent(2) == 2 and "msg:u3" in sent()[1] and A.waiting(G) == [])
A.hook(G, "t1", "builder", {"hook_event_name": "PostToolUse"})
say("and now?")
A.hook(G, "t1", "coordinator", {"hook_event_name": "Stop", "last_assistant_message": ""})
ok("R3 timer: a builder's hook pings nothing; a turn that ends with no reply leaves a timer", len(sent()) == 2 and A.waiting(G)[0]["n"] == 4)
ok("R4 timer: it pings once the message is past the limit", wait_sent(3) == 3 and "msg:u4" in sent()[2] and A.waiting(G) == [])
say("one more")
A.hook(G, "t1", "coordinator", {"hook_event_name": "Stop", "last_assistant_message": "Done: the fix is in."})
ok("R5 timer: words only in the coordinator's terminal are no reply: the timer still pings",
   wait_sent(4) == 4 and "msg:u5" in sent()[3] and A.waiting(G) == [] and [m["is_replied"] for m in R.messages(G) if m["id"] == "u5"] == [False])

os.environ["SHARED_SPACE_ROOT"] = str(T)
import notepad_mcp  # noqa: E402
call = lambda role, name, **a: notepad_mcp.call("gs", G.name, role, name, a)  # noqa: E731
say("which tests fail?", ago=50)
call("builder", "progress_update", agent="builder", working_on="Listing the failing tests", from_message="u6")
A.hook(G, "t1", "coordinator", {"hook_event_name": "PostToolUse"})
ok("P0 a progress_update from the message answers it in the chat: no ping, it reads as replied, and its status line has an id",
   len(sent()) == 4 and A.waiting(G) == [] and [m["is_replied"] for m in R.messages(G) if m["id"] == "u6"] == [True]
   and [(m["id"], m["author"], m["reply_to"], m["text"]) for m in R.messages(G)][-1] == ("p1", "builder", "u6", "Listing the failing tests"))
(G / "notes").mkdir(exist_ok=True)
(G / "group.json").write_text(json.dumps({"front": "ai_sloth", "roles": ["coordinator"], "cwd": {"coordinator": str(T)}}))
before = [m["id"] for m in R.messages(G)]
r = subprocess.run([str(HERE / "group.sh"), "note", G.name, "coordinator", "info", "not a note"], capture_output=True, text=True)
ok("P0b a refused note never reaches the chat, so it gets no id",
   r.returncode != 0 and R.jsonl(G / "notes" / "refused.jsonl")[-1]["text"] == "not a note" and [m["id"] for m in R.messages(G)] == before)
ok("P0c from_message names a message in the chat or nothing: an id not in the chat is refused",
   call("builder", "progress_update", agent="builder", working_on="x", from_message="u99") == (False, "u99 is no message in the chat: give the id of one, as u12, or leave it out.")
   and not call("builder", "progress_update", agent="builder", working_on="x", from_message="msg:u2")[0])
ok("P1 tools: the four activity tools are listed beside the notepad ones",
   {"progress_update", "progress_board", "set_reminder", "list_messages"} <= {t["name"] for t in notepad_mcp.TOOLS})
ok("P2 progress_update: a session and its background agent write rows; another session's name or a bad field is refused",
   call("builder", "progress_update", agent="builder", working_on="Adding the retry", progress=40, from_message="u2") == (True, "ok")
   and call("builder", "progress_update", agent="builder/tests", working_on="Running   the\nunit tests") == (True, "ok")
   and not call("builder", "progress_update", agent="tester", working_on="x")[0]
   and not call("builder", "progress_update", agent="builder", working_on="x", progress=101)[0]
   and not call("builder", "progress_update", agent="builder", working_on="x", state="busy")[0]
   and not call("builder", "progress_update", agent="builder", working_on="  ")[0])
call("builder", "progress_update", agent="builder", working_on="Retry added", progress=100, state="done")
got = json.loads(call("tester", "progress_board")[1])
ok("P3 progress_board: the last row per agent, with its parent, and the last messages",
   [(r["agent"], r["parent"], r["working_on"], r["progress"], r["state"]) for r in got["board"]]
   == [("builder", None, "Retry added", 100, "done"), ("builder/tests", "builder", "Running the unit tests", None, "working")]
   and [m["id"] for m in got["messages"]] == ["u1", "n1", "u2", "u3", "u6", "n2", "u4", "u5", "p1", "p2"])
ok("P4 list_messages: after an id, the newest few; an unknown id is refused",
   [m["id"] for m in json.loads(call("builder", "list_messages", since_id="n1")[1])] == ["u2", "u3", "u6", "n2", "u4", "u5", "p1", "p2"]
   and [m["id"] for m in json.loads(call("builder", "list_messages", limit=2)[1])] == ["p1", "p2"]
   and call("builder", "list_messages", since_id="u99") == (False, "There is no message u99."))
ok("P5 set_reminder: under 1 minute, a session, or another session's agent is refused",
   not call("builder", "set_reminder", agent="builder/tests", every_minutes=0.5)[0]
   and not call("builder", "set_reminder", agent="builder", every_minutes=2)[0]
   and not call("builder", "set_reminder", agent="tester/x", every_minutes=2)[0] and not call("builder", "set_reminder", agent="builder/x", every_minutes=float("inf"))[0]
   and not (G / "reminders.json").exists() and A.tool(G, "builder", "nope", {}) == (False, "There is no activity tool called nope."))
ok("P6 set_reminder: a background agent gets one, every_s at least 60, its parent named",
   call("builder", "set_reminder", agent="builder/tests", every_minutes=2) == (True, "builder/tests is reminded every 2 min to call progress_update.")
   and {k: v for k, v in A.reminders(G)["builder/tests"].items() if k not in ("set_at", "last_update")} == {"every_s": 120, "parent": "builder"})
inode = (G / "reminders.json").stat().st_ino
R.save_json(G / "reminders.json", {"builder/tests": {**A.reminders(G)["builder/tests"], "last_update": "2026-01-01T00:00:00Z"}})
ok("P6b reminders.json is replaced whole by a rename, leaving no temporary file",
   (G / "reminders.json").stat().st_ino != inode and not list(G.glob(".reminders.json.*")))
call("builder", "progress_update", agent="builder/tests", working_on="Half the tests pass", progress=50)
ok("P7 progress_update: an update puts the reminder off; done takes it away",
   A.reminders(G)["builder/tests"]["last_update"] > "2026-01-01T00:00:00Z"
   and call("builder", "progress_update", agent="builder/tests", working_on="All pass", state="done") == (True, "ok") and A.reminders(G) == {})

# a hook event carries agent_id only inside a subagent
def overdue(agent):
    R.save_json(G / "reminders.json", {**A.reminders(G), agent: {**A.reminders(G)[agent], "last_update": "2026-01-01T00:00:00Z", "asked_at": ""}})


def told(role, aid=None, **more):
    out = A.hook(G, "t1", role, {"hook_event_name": "PostToolUse", "tool_name": "Bash", **({"agent_id": aid} if aid else {}), **more})
    return json.loads(out)["hookSpecificOutput"]["additionalContext"] if out else ""


call("builder", "set_reminder", agent="builder/lint", every_minutes=1)
ok("D1 reminder: not due yet, nothing is said", told("builder", "a1") == "")
overdue("builder/lint")
ok("D2 reminder: due and not tied yet, the session's own calls and another session's subagent get nothing; a subagent of its session is asked once, if it is that agent",
   told("builder") == "" and told("tester", "a1") == ""
   and told("builder", "a1") == "Progress update due for builder/lint, if that is you: call progress_update as builder/lint." and told("builder", "a1") == "")
told("builder", "a2", tool_name="mcp__notepad__progress_update", tool_input={"agent": "builder/lint"})
told("builder", "a3", tool_name="mcp__notepad__progress_update", tool_input={"agent": "builder/lint"})
overdue("builder/lint")
ok("D3 reminder: the agent that named itself first is tied for good; only its own calls get it",
   A.reminders(G)["builder/lint"]["agent_id"] == "a2" and told("builder", "a1") == "" and told("builder", "a3") == ""
   and told("builder", "a2") == "Progress update due for builder/lint: call progress_update.")
call("builder", "set_reminder", agent="builder/docs", every_minutes=1)
told("builder", tool_name="Agent", tool_input={"prompt": "You are builder/docs. Write the readme.", "run_in_background": True},
     tool_response={"status": "async_launched", "agentId": "a9"})
overdue("builder/docs")
ok("D4 reminder: set before the agent starts, it is tied when the session starts it (the start answers with its id); no other subagent gets it",
   A.reminders(G)["builder/docs"]["agent_id"] == "a9" and told("builder", "a4") == ""
   and told("builder", "a9") == "Progress update due for builder/docs: call progress_update.")

# ---- work typed into a session's terminal is what it is on: its progress row, which the window reads ----
H = T / "handed"
H.mkdir()
for role, prompt in (("builder", "<hc from=\"t1-coordinator\">[group t1] BUILD Point 3 (retries) — brief: points/3.md</hc>"),
                     ("tester", "You are the tester of the session group for issue t1."), ("tester", "<task-notification>done</task-notification>"),
                     ("coordinator", "[group t1] BUILT Point 3 (retries)")):
    A.hook(H, "t1", role, {"hook_event_name": "UserPromptSubmit", "prompt": prompt})
ok("F1 a message typed to the builder becomes its row, without its tags; the start-up prompt, a notice and the coordinator's own get none",
   [(r["agent"], r["working_on"], r["from_message"]) for r in R.jsonl(H / "progress.jsonl")] == [("builder", "BUILD Point 3 (retries) — brief: points/3.md", None)]
   and R.work_said("builder", R.last_task(H, "builder")) == "Building: retries (3)" and R.last_task(H, "tester") is None)

# ---- the Agent Smith log: the user's question from the window, then the session's asked question and its answer ----
S = T / "smith"
S.mkdir()
R.record(S, "smith.jsonl", R.user_line(S, "and for company 1?", role="builder", smith=True)["rows"][0][1])
ok("E1 a question the user asks from the window is logged for its session, waiting",
   R.smith_log(S, "builder") == [["and for company 1?", None, None]] and R.smith_log(S, "coordinator") is None
   and R.smith_log(S, "coordinator", on=True) == [])
SMITH = "mcp__agent-smith__ask_agent_smith"
A.hook(S, "t1", "builder", {"hook_event_name": "PostToolUse", "tool_name": SMITH, "tool_input": {"message": "Company 1: brief runs with no end?"},
                            "tool_response": [{"type": "text", "text": "None:"}, {"type": "text", "text": "all ended."}]})
A.hook(S, "t1", "builder", {"hook_event_name": "PostToolUse", "tool_name": SMITH, "agent_id": "a1", "tool_input": {"message": "Who owns it?"},
                            "tool_response": {"content": [{"type": "text", "text": "The jobs team."}]}})
A.hook(S, "t1", "builder", {"hook_event_name": "PostToolUse", "tool_name": "Bash", "tool_input": {"command": "ls"}})
ok("E2 the PostToolUse hook logs each Agent Smith answer, a helper's too, in the tool's own words; the answer takes the waiting question's place",
   R.smith_log(S, "builder") == [["Company 1: brief runs with no end?", "None:\n\nall ended.", None], ["Who owns it?", "The jobs team.", None]]
   and len(R.jsonl(S / "smith.jsonl")) == 3)
R.record(S, "smith.jsonl", R.user_line(S, "and the logs?", role="builder", smith=True)["rows"][0][1])
A.hook(S, "t1", "builder", {"hook_event_name": "PostToolUseFailure", "tool_name": SMITH, "tool_input": {"message": "Find the logs."},
                            "error": "MCP error -32001: Request timed out\nat call()"})
A.hook(S, "t1", "builder", {"hook_event_name": "PostToolUseFailure", "tool_name": SMITH, "tool_input": {"message": "Again?"}})
ok("E3 a failed call takes the waiting question's place as failed, with the error's first line; one with no error says the call failed",
   R.smith_log(S, "builder")[2:] == [["Find the logs.", None, "Failed: MCP error -32001: Request timed out"], ["Again?", None, "Failed: the call failed"]])
R.record(S, "smith.jsonl", {"at": "2026-01-01T00:00:00Z", "role": "tester", "q": "old one", "a": None})
R.record(S, "smith.jsonl", {"at": R.now(), "role": "tester", "q": "new one", "a": None})
ok("E4 a question waiting longer than the wait shows no answer yet; a newer one still waits; a late answer still fills the old one",
   R.smith_log(S, "tester") == [["old one", None, "No answer yet"], ["new one", None, None]]
   and (R.record(S, "smith.jsonl", {"at": R.now(), "role": "tester", "q": "old one", "a": "Here."}) or R.smith_log(S, "tester")[0] == ["old one", "Here.", None]))

print(f"{passed} of {passed + len(failed)} pass")
sys.exit(1 if failed else 0)
