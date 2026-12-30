#!/usr/bin/env python3
import json
import sys
import tempfile
from pathlib import Path

import activity as A
import group_read as R
import live_steps as L

T = Path(tempfile.mkdtemp())
G = T / "sloth-steps"
G.mkdir()
passed = failed = 0


def ok(name, good):
    global passed, failed
    passed, failed = passed + bool(good), failed + (not good)
    print(f"{'ok  ' if good else 'FAIL'} {name}")


def rows(path, *what):
    path.write_text("".join(json.dumps(r) + "\n" for r in what))


transcript = T / "session.jsonl"
transcript.write_text("")


def hook(event, role="chat1", **more):
    return A.hook(G, role, {"hook_event_name": event, "transcript_path": str(transcript), **more})


def write(kind, *content):
    with transcript.open("a") as fh:
        fh.write(json.dumps({"type": kind, "uuid": f"u-{transcript.stat().st_size}", "timestamp": R.now(), "message": {"content": list(content)}}) + "\n")


def tool(n, name, done="PostToolUse", **args):
    hook("PreToolUse", tool_name=name, tool_input=args, tool_use_id=f"t{n}")
    if done:
        hook(done, tool_name=name, tool_input=args, tool_use_id=f"t{n}")


shown = lambda: L.lists(R.jsonl(G / L.FILE), R.jsonl(G / "inbox.jsonl"))

rows(G / "talk-sent.jsonl", {"at": R.now(), "text": "look into it", "to": "chat1"})
write("assistant", {"type": "text", "text": "Said in the turn before."})
hook("UserPromptSubmit", prompt="[from the user, message 1] look into it")
tool(1, "Read", file_path="/w/composio.ts")
tool(2, "Read", file_path="/w/apps.ts")
write("assistant", {"type": "text", "text": "Now the logs."})
tool(3, "Bash", command="curl -H 'Bearer s3cret'", description="Check the logs")
tool(4, "mcp__linear__RetrieveEntities", entities=[])
tool(5, "mcp__notepad__send_message", text="Understood: look into it")
tool(6, "Bash", done=None, command="sleep 9")
hook("PostToolUse", tool_name="Bash", tool_input={}, tool_use_id="t9", agent_id="helper-1")
live = shown()
ok("L1 while a session works its steps are one live list: files together, its own words, no chat tools, no helper's steps, nothing said before",
   [(x["live"], [(s["what"], s["details"], s["state"]) for s in x["steps"]]) for x in live] ==
   [(True, [("Read", ["composio.ts", "apps.ts"], "done"), ("Now the logs.", [], "done"), ("Check the logs", [], "done"),
            ("Linear", ["retrieve entities"], "done"), ("Ran a command", [], "running")])])
ok("L2 a command's own text is never saved, only its description", "s3cret" not in (G / L.FILE).read_text())
write("user", {"type": "tool_result", "tool_use_id": "t6", "is_error": True})
tool(7, "Skill", skill="ai-sloth:handoff")
ok("L3 a refused call, which no hook reports, is marked failed from the transcript", (shown()[0]["steps"][-2]["state"], shown()[0]["failed"]) == ("failed", 1))

rows(G / "inbox.jsonl", {"at": R.now(), "from": "chat1", "kind": "info", "text": "Understood: You want the cause."},
     {"at": R.now(), "from": "chat1", "kind": "card", "card": "c1", "version": 1})
answer = "The label is approved. I still need two answers from the card in message n13 before I write the handoff."
write("assistant", {"type": "text", "text": answer})
hook("Stop", last_assistant_message=answer)
notes = R.jsonl(G / "inbox.jsonl")
ok("L4 an answer written only in the terminal reaches the chat, though Understood and a card came first", [n.get("text") for n in notes][-1] == answer and len(notes) == 3)
done = shown()
ok("L5 the answer closes the list under a line that says what was done",
   [(x["live"], x["answer"], x["title"]) for x in done] == [(False, "n3", "Read 2 files, ran 2 commands, used Linear, loaded a skill")])

hook("UserPromptSubmit", prompt="[from the user, message 1] and now?")
rows(G / "inbox.jsonl", *notes, {"at": R.now(), "from": "chat1", "kind": "info", "text": "**Understood:** You want more."})
hook("Stop", last_assistant_message="Sent message n4.")
ok("L6 a closing line that only says a message was sent stays out of the chat", len(R.jsonl(G / "inbox.jsonl")) == 4)
ok("L7 a turn without a step has no list", len(shown()) == 1)

at = lambda s: f"2026-12-29T07:00:{s:02d}Z"
step = lambda n, s, state="running": {"role": "chat1", "at": at(s), "id": f"s{n}", "kind": "command", "what": f"Step {n}", "detail": "", "state": state}
turn = lambda which, s: {"role": "chat1", "at": at(s), "turn": which}
note = lambda s, text="Here it is": {"at": at(s), "from": "chat1", "kind": "info", "text": text}
two = L.lists([turn("start", 0), step(1, 1), step(1, 2, "done"), step(2, 6)], [note(2, "Now: reading"), note(4)])
ok("L8 work after an answer is a new live list; the one before the answer is closed",
   [(x["live"], x["at"], x["after"], x["answer"], len(x["steps"])) for x in two] == [(False, at(0), None, "n2", 1), (True, at(4), "n2", None, 1)])
items = [{"type": "you", "at": at(0)}, {"type": "note", "at": at(0), "msg": "n1"}, {"type": "note", "at": at(4), "msg": "n2"}, {"type": "note", "at": at(9), "msg": "n3"}]
places = lambda shown, upto=4: [i.get("msg") or i["type"] for i in L.place(items[:upto], shown)]
ok("L9 a list stands at the top of its reply, right under the message; work after an answer stands right under that answer",
   places(two) == ["you", "steps", "n1", "n2", "steps", "n3"])
working = L.lists([turn("start", 0), step(1, 1)], [])
ok("L14 a list keeps its place from its first step to long after the answer",
   [places(working, n)[:2] for n in (1, 2)] + [places(two)[:2]] == [["you", "steps"]] * 3)
quick = L.lists([turn("start", 0), step(1, 1), turn("end", 2), turn("start", 2), step(2, 2)], [note(2)])
ok("L15 work that starts in the same second as an answer is not closed by it: an answer closes one list", [x["live"] for x in quick] == [False, True])
ended = L.lists([turn("start", 0), step(1, 1), turn("end", 3)], [])
ok("L10 a turn that ends without an answer closes its list where it ended", (ended[0]["live"], ended[0]["until"]) == (False, at(3)))
said = lambda *notes: [x["intent"] for x in L.lists([turn("start", 2), step(1, 5)], list(notes))]
ok("L12 a live list carries what the session last said it is about to do, its first sentence only",
   said(note(3, "Understood: You want it grouped.\nNow: I'll read the `list`. Two files change."), note(6, "**Now:** I'll fix it.")) == ["I'll fix it"]
   and said(note(3, "Understood: You want it grouped.\nNow: I'll read the `list`. Two files change.")) == ["I'll read the list"])
ok("L13 what it said before this message does not count, and a closed list carries none",
   said(note(1, "Now: old work")) == [""] and [x["intent"] for x in two] == ["", ""])
doing = lambda *notes: [x["doing"] for x in L.lists([turn("start", 2), {**step(1, 5), "what": "Edited", "detail": "email.py", "state": "running"}, {**step(2, 6), "kind": "said", "what": "One moment."}], list(notes))]
ok("L16 what a live list is doing: what the session last said it does, else the step that runs; a closed list does nothing",
   (doing(note(3, "Now: I'm fixing the email's name.")), doing(), [x["doing"] for x in two]) == (["I'm fixing the email's name"], ["Edited email.py"], ["", "Step 2"]))
rows(G / L.FILE)
A.hook(G, "builder", {"hook_event_name": "PreToolUse", "tool_name": "Bash", "tool_input": {}, "tool_use_id": "b1"})
ok("L11 a background session that is no chat keeps no list", shown() == [])

print(f"\n{passed} passed, {failed} failed")
sys.exit(bool(failed))
