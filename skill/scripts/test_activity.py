#!/usr/bin/env python3
import json
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from stand_in_program import stand_in_program

T = Path(tempfile.mkdtemp()).resolve()
HC = stand_in_program(T / "hc", '#!/bin/sh\n[ "$1" = send ] && printf \'%s\\t%s\\n\' "$2" "$3" >>"$0.sent"\n')
os.environ.update(CLAUDE_GROUP_CONFIG=str(T / "config.json"), HC=str(HC), CLAUDE_GROUP_REPLY_LIMIT="2")
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import activity as A
import db
import group_read as R
import system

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
rows(G / "inbox.jsonl", {"at": "2026-11-28T10:01:00Z", "from": "chat1", "kind": "info", "text": "Planning", "re": 1},
     {"at": "2026-11-28T10:10:00Z", "from": "chat2", "kind": "info", "text": "Tests added"},
     {"at": "2026-11-28T10:11:00Z", "from": "chat1", "kind": "card", "card": "c1", "version": 1})
(G / "cards" / "c1.v1.json").write_text(json.dumps({"id": "c1", "version": 1, "title": "Agree the plan"}))
M = R.messages(G)
ok("M1 messages: the user's lines and the inbox rows in time order, with their ids and authors",
   [(m["id"], m["author"]) for m in M] == [("u1", "user"), ("n1", "chat1"), ("u2", "user"), ("n2", "chat2"), ("n3", "chat1"), ("u3", "user")])
ok("M2 messages: is_replied by a re: or by any later agent message; the last line waits; agent messages carry none",
   [m["is_replied"] for m in M] == [True, None, True, None, None, False])
ok("M4 messages: a card is an approval named by its title; re:1 links to u1",
   (M[4]["type"], M[4]["text"], M[1]["reply_to"], M[1]["type"], M[0]["time"]) == ("approval", "Card c1: Agree the plan", "u1", "normal", "2026-11-28T10:00:00Z"))
ok("M5 messages: no step on a message; an empty task has no messages", all("step" not in m for m in M) and R.messages(T / "none") == [])
default = subprocess.run([sys.executable, "-c", "import group_read; print(group_read.REPLY_LIMIT)"], cwd=HERE, capture_output=True, text=True,
                         env={k: v for k, v in os.environ.items() if k != "CLAUDE_GROUP_REPLY_LIMIT"}).stdout
ok("M6 unanswered: only the line no agent message follows, late after the limit, 30 s unless set",
   R.unanswered(R.jsonl(G / "inbox.jsonl"), R.jsonl(G / "talk-sent.jsonl"), "2026-11-28T10:20:31Z", 30) == [{"n": 3, "at": "2026-11-28T10:20:00Z", "waited": 31, "late": True}]
   and default == "30.0\n")

sent = lambda: (T / "hc.sent").read_text().splitlines() if (T / "hc.sent").exists() else []
say = lambda text, ago=0: rows(G / "talk-sent.jsonl", *R.jsonl(G / "talk-sent.jsonl"), {"at": R.utc(time.time() - ago), "text": text})
rows(G / "talk-sent.jsonl", {"at": R.utc(time.time() - 120), "text": "plan the fix"})
rows(G / "inbox.jsonl", {"at": R.utc(time.time() - 60), "from": "builder", "kind": "info", "text": "On it"})
say("is it done?", ago=50)
A.hook(G, "builder", {"hook_event_name": "PostToolUse"})
A.hook(G, "builder", {"hook_event_name": "Stop", "last_assistant_message": "Done."})
ok("R1 hooks type nothing into any terminal: no timer, no ping", sent() == [] and not (G / "notes" / "nudged.jsonl").exists())

os.environ["SHARED_SPACE_ROOT"] = str(T)
import notepad_mcp
call = lambda role, name, **a: notepad_mcp.call("gs", G.name, role, name, a)
say("which tests fail?", ago=50)
call("builder", "progress_update", agent="builder", working_on="Listing the failing tests", from_message="u3")
ok("P0 a progress_update from the message answers it in the chat: it reads as replied, and its status line has an id",
   [m["is_replied"] for m in R.messages(G) if m["id"] == "u3"] == [True]
   and [(m["id"], m["author"], m["reply_to"], m["text"]) for m in R.messages(G)][-1] == ("p1", "builder", "u3", "Listing the failing tests"))
(G / "notes").mkdir(exist_ok=True)
(G / "group.json").write_text(json.dumps({"front": "ai_sloth", "agents": {"chat1": {"helper": True, "step": "normal"}}, "cwd": {"coordinator": str(T)}}))
before = [m["id"] for m in R.messages(G)]
r = subprocess.run(system.script_command(HERE / "group.py", "note", G.name, "chat1", "info", "Shall I commit the retry fix?"), capture_output=True, encoding="utf-8")
ok("P0b a refused note (a yes asked in words, not on an approval card) never reaches the chat, so it gets no id",
   r.returncode != 0 and R.jsonl(G / "notes" / "refused.jsonl")[-1]["text"] == "Shall I commit the retry fix?" and [m["id"] for m in R.messages(G)] == before)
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
   and [m["id"] for m in got["messages"]] == ["u1", "n1", "u2", "u3", "p1", "p2"])
ok("P4 list_messages: after an id, the newest few; an unknown id is refused",
   [m["id"] for m in json.loads(call("builder", "list_messages", since_id="n1")[1])] == ["u2", "u3", "p1", "p2"]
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


def overdue(agent):
    R.save_json(G / "reminders.json", {**A.reminders(G), agent: {**A.reminders(G)[agent], "last_update": "2026-01-01T00:00:00Z", "asked_at": ""}})


def told(role, aid=None, **more):
    out = A.hook(G, role, {"hook_event_name": "PostToolUse", "tool_name": "Bash", **({"agent_id": aid} if aid else {}), **more})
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

H = T / "handed"
H.mkdir()
for role, prompt in (("chat2", "[from the user, message 3] Add the retry to the reminder job"),
                     ("chat3", "You are chat3, the Test session of task t1."), ("chat3", "<task-notification>done</task-notification>"),
                     ("chat3", '[from the user, review] {"kind": "comments", "comments": []}')):
    A.hook(H, role, {"hook_event_name": "UserPromptSubmit", "prompt": prompt})
ok("F1 a message typed to a session becomes its row, without its tags; the start-up prompt, a notice and a submitted review get none",
   [(r["agent"], r["working_on"], r["from_message"]) for r in R.jsonl(H / "progress.jsonl")] == [("chat2", "Add the retry to the reminder job", None)])

W = T / "words"
W.mkdir()
db.with_task(W, lambda c: c.executemany("INSERT INTO words (word, meaning, by, state, at) VALUES (?, ?, 'agent:chat1', 'new', '2026-12-16T00:00:00Z')",
                                        [("slot", "a free hour"), ("crew", "the people on a job")]) and c.commit())


def news(role):
    out = A.hook(W, role, {"hook_event_name": "UserPromptSubmit", "prompt": "go on"})
    return json.loads(out)["hookSpecificOutput"]["additionalContext"] if out else ""


first = news("chat1")
for word, meaning in (("slot", "a booked hour"), ("slot", "an hour on the calendar"), ("crew", "the technicians sent")):
    db.change_word(W, word, meaning)
    db.add_change(W, "user", f"word:{word}", "update")
db.add_change(W, "agent:chat1", "word:crew", "update")
ok("W1 a meaning the user changes reaches each running session once, at its next prompt, as its newest meaning; a session's first prompt gets none",
   (first, news("chat1"), news("chat1"), news("chat2"))
   == ("", "Word: slot now means an hour on the calendar.\nWord: crew now means the technicians sent.", "", ""))

A.mark_words_seen(W, "chat3")
db.change_word(W, "slot", "a paid hour")
db.add_change(W, "user", "word:slot", "update")
db.add_word(W, word="van", meaning="the technician's vehicle", by="user", state="kept")
db.add_change(W, "user", "word:van", "create")
ok("W2 a change made between a session's start and its first prompt reaches it at that prompt; a word the user added says means",
   news("chat3") == "Word: slot now means a paid hour.\nWord: van means the technician's vehicle.")
db.remove_word(W, "van")
db.add_change(W, "user", "word:van", "delete")
ok("W4 a word the user deletes reaches each running session as off the list", news("chat3") == "Word: van is off the word list.")
(T / "nodb").mkdir()
A.mark_words_seen(T / "nodb", "chat1")
ok("W3 a session started before the task has a word list counts every later change", R.load(T / "nodb" / A.WORDS_SEEN, {}) == {"chat1": 0})

planning = A.rules.folder() / "Planning guidelines.md"
news("chat6")
planning.write_text(planning.read_text(encoding="utf-8") + "- P99 One more rule.\n", encoding="utf-8")
ok("G1 a guideline the user edits is announced once to a running session, at its next prompt; a session's first prompt gets none",
   (news("chat6"), news("chat6"), news("chat7"))
   == ("Guideline: the user changed Planning guidelines. Read it again with mcp__notepad__guidelines before you go on; it replaces the one you had.", "", ""))
planning.rename(planning.with_suffix(".moved"))
ok("G2 a guideline the user removes is announced as no longer applying",
   news("chat6") == "Guideline: Planning guidelines no longer applies to this session.")
planning.with_suffix(".moved").rename(planning)
shortened = json.loads(A.hook(W, "chat6", {"hook_event_name": "SessionStart", "source": "compact"}))["hookSpecificOutput"]
ok("G3 after its chat is shortened a session is told to read its guidelines again, by name, with its working mode",
   shortened["hookEventName"] == "SessionStart" and "Planning guidelines" in shortened["additionalContext"]
   and "Session rules" not in shortened["additionalContext"] and "Working mode: " in shortened["additionalContext"])

pid = db.add_progress(W, kind="case", title="Times are local", state="assumed", session="chat4")
A.progress_items.keep_answer(W, pid, "Use the office zone", True)
ok("Q1 an answer to an assumption that could not be sent reaches the session that wrote it at its next prompt, once",
   (news("chat5"), news("chat4"), news("chat4")) == ("", "About your assumption \"Times are local\": Use the office zone", ""))

C = T / "sloth-c"
C.mkdir()
rows(C / "talk-sent.jsonl", {"at": "2026-11-28T10:00:00Z", "text": "hi", "to": "chat1"}, {"at": "2026-11-28T10:05:00Z", "text": "Reply with OK", "to": "chat1"})
ask = lambda role: A.hook(C, role, {"hook_event_name": "UserPromptSubmit", "prompt": "[from the user, message 2] Reply with OK"})
stop = lambda role: A.hook(C, role, {"hook_event_name": "Stop", "last_assistant_message": "OK"})
for step in (ask, stop, stop):
    for role in ("chat1", "builder"):
        step(role)
got = R.jsonl(C / "inbox.jsonl")
ok("S1 a session's terminal answer to the user's message reaches the chat as its reply, once; a background agent's does not",
   [(x["from"], x["kind"], x["text"], x.get("re"), x.get("asked")) for x in got] == [("chat1", "info", "OK", 2, "Reply with OK")])
ask("chat1")
rows(C / "inbox.jsonl", {"at": R.now(), "from": "chat1", "kind": "info", "text": "OK, sent", "report": None})
stop("chat1")
ok("S3 a user's message that reaches a session is recorded as received, by its number; a prompt that is no user message is not",
   [(d["n"], d["to"], d["what"]) for d in R.jsonl(C / R.DELIVERIES)] == [(2, "chat1", "received"), (2, "chat1", "received")])
A.record_receipts(C, "chat1", "[from the user, message 3] left in the box[from the user, message 4] typed after it")
ok("S4 two messages that arrive in one prompt are both received", [d["n"] for d in R.jsonl(C / R.DELIVERIES)][-2:] == [3, 4])
ok("S2 a session that sent its answer with send_message gets nothing extra", len(R.jsonl(C / "inbox.jsonl")) == 1)

# Payload shapes logged from Claude Code 2.1.353 hooks (PreToolUse, PostToolUse, SubagentStop, SessionEnd).
H = T / "sloth-hooks"
H.mkdir()
fg, bg = {"description": "Read  composer.js", "prompt": "Reply hi", "run_in_background": False}, {"description": "bg probe", "prompt": "Reply hi", "run_in_background": True}
mine = lambda: [(r["agent"], r["working_on"], r["state"], r.get("agent_id")) for r in A.board(H) if r.get("parent") == "chat1"]
pre = lambda args: A.hook(H, "chat1", {"hook_event_name": "PreToolUse", "tool_name": "Agent", "tool_input": args, "tool_use_id": "toolu_1"})
pre(fg)
pre(fg)
ok("AG1 the Agent tool's start shows a working agent named from its description, once", mine() == [("chat1/read-composer-js", "Read composer.js", "working", None)]
   and len(R.jsonl(H / "progress.jsonl")) == 1)
A.hook(H, "chat1", {"hook_event_name": "SubagentStop", "agent_id": "a2b4", "agent_type": "general-purpose"})
A.hook(H, "chat1", {"hook_event_name": "PostToolUse", "tool_name": "Agent", "tool_input": fg, "tool_response": {"status": "completed", "agentId": "a2b4"}})
ok("AG2 a foreground agent is done when the tool returns", mine() == [("chat1/read-composer-js", "Read composer.js", "done", "a2b4")])
pre(bg)
A.hook(H, "chat1", {"hook_event_name": "PostToolUse", "tool_name": "Agent", "tool_input": bg, "tool_response": {"isAsync": True, "status": "async_launched", "agentId": "aef1"}})
ok("AG3 a background agent stays working after its launch, tied to its agent id", mine()[-1] == ("chat1/bg-probe", "bg probe", "working", "aef1"))
A.update(H, "chat1", "chat1/bg-probe", "halfway through")
A.hook(H, "chat1", {"hook_event_name": "SubagentStop", "agent_id": "aef1", "agent_type": "general-purpose"})
A.hook(H, "chat1", {"hook_event_name": "SubagentStop", "agent_id": "aef1", "agent_type": "general-purpose"})
ok("AG4 SubagentStop marks it done by its id, once, even after it reported itself", mine()[-1] == ("chat1/bg-probe", "halfway through", "done", "aef1")
   and [r["state"] for r in R.jsonl(H / "progress.jsonl") if r["agent"] == "chat1/bg-probe"] == ["working", "working", "working", "done"])
pre({"description": "Look at the card", "prompt": "You are chat1/look. Call progress_update as chat1/look."})
A.update(H, "chat1", "chat1/look", "checking the card closes")
A.hook(H, "chat2", {"hook_event_name": "PreToolUse", "tool_name": "Agent", "tool_input": bg})
A.hook(H, "chat1", {"hook_event_name": "PreToolUse", "tool_name": "Bash", "tool_input": {"command": "ls"}})
ok("AG5 an agent named in its prompt keeps that name, so its own rows and the hook's are one; other tools add nothing",
   mine()[-1] == ("chat1/look", "checking the card closes", "working", None) and len(mine()) == 3)
A.hook(H, "chat1", {"hook_event_name": "SessionEnd", "reason": "other"})
ok("AG6 the session's end closes its working agents and leaves other sessions' alone",
   [s for *_, s, _ in mine()] == ["done", "done", "closed"] and [r["state"] for r in A.board(H) if r["parent"] == "chat2"] == ["working"])
subprocess.run([sys.executable, str(HERE / "activity.py"), "close", str(H), "chat2"], check=True)
ok("AG7 activity.py close (run when a session is ended) closes its agents", [r["state"] for r in A.board(H) if r["parent"] == "chat2"] == ["closed"])

# Payload and transcript shapes logged from Claude Code 2.1.358.
J, LOG = T / "sloth-jobs", T / "transcript.jsonl"
J.mkdir()
LOG.write_text("")
jobs = lambda: [(r["working_on"], r["state"], r["job"]["kind"], bool(r["job"].get("failed"))) for r in A.board(J) if r.get("job")]
event = lambda kind, **more: A.hook(J, "chat1", {"hook_event_name": kind, "transcript_path": str(LOG), **more})
launch = lambda i, command, **more: event("PostToolUse", tool_name="Bash", tool_input={"command": command, **more},
                                          tool_response={"stdout": "", "backgroundTaskId": i, "backgroundOutputPath": f"/tmp/{i}.output"})


def ends(i, status):
    note = f"<task-notification>\n<task-id>{i}</task-id>\n<output-file>/tmp/{i}.output</output-file>\n<status>{status}</status>\n</task-notification>"
    with LOG.open("a") as f:
        f.write(json.dumps({"type": "queue-operation", "operation": "enqueue", "content": note}) + "\n")


launch("b1", "npm run e2e", description="Window tests")
launch("b2", "npm run build")
launch("b3", "node server.js", description="Show the latest page")
event("PostToolUse", tool_name="Bash", tool_input={"command": "pytest"}, tool_response={"stdout": "ok"})
event("PostToolUse", tool_name="Bash", agent_id="a1", tool_input={"command": "pytest"}, tool_response={"backgroundTaskId": "b9"})
ok("BJ1 a command left running shows as a test or a script; one that returned, or a helper agent's own, does not",
   jobs() == [("Window tests", "working", "test", False), ("npm run build", "working", "script", False), ("Show the latest page", "working", "script", False)])
ends("b1", "completed")
ends("b2", "failed")
event("Stop")
ok("BJ2 the next hook reads from the transcript that they ended, and which one failed", [(s, f) for _, s, _, f in jobs()] == [("done", False), ("done", True), ("working", False)])
event("PostToolUse", tool_name="TaskStop", tool_input={"task_id": "b3"}, tool_response={})
ok("BJ3 one the session stopped itself is closed, and nothing is left to follow", jobs()[2][1] == "closed" and R.load(J / "background-jobs.json", None) == {})
launch("b4", "sleep 100")
event("SessionEnd")
ok("BJ4 the session's end closes what still ran and keeps what it was", jobs()[3][:3] == ("sleep 100", "closed", "script") and R.load(J / "background-jobs.json", None) == {})

print(f"{passed} of {passed + len(failed)} pass")
sys.exit(1 if failed else 0)
