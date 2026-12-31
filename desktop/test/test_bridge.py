#!/usr/bin/env python3
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest import mock

import portable

HERE = Path(__file__).resolve().parent
D = Path(tempfile.mkdtemp(prefix="sloth-bridge-", dir=os.environ.get("SLOTH_TEST_TMP"))).resolve()
portable.limit_run()
portable.leave_out_git_settings()
os.environ.update(HC=str(HERE / "fake_hc.py"), FAKE_HC_DIR=str(D))
os.environ["CLAUDE_GROUP_CONFIG"] = str(D / "config" / "config.json")
os.environ["AI_SLOTH_BACKUPS"] = str(D / "backups")
os.environ["YAANA_HOME"] = str(D / "yaana")
sys.path.insert(0, str(HERE.parent))
import bridge
import comments as RC

RULE = "─" * 40
TRUST = f"{RULE}\n Accessing workspace:\n /home/someone/project\n Is this a project you trust?\n\n ❯ No, exit\n   Yes, I trust this folder\n\n Enter to confirm · Esc to cancel\n"
REAL_TRUST = (f"\n{'─' * 200}\n Accessing workspace:\n\n /home/someone/project\n\n Quick safety check: Is this a project you created or one you trust? "
              "(Like your own code, a well-known open source project, or work from your team). If not, take a moment to review what's in this\n folder first.\n\n"
              " Claude Code'll be able to read, edit, and execute files here.\n\n Security guide\n\n ❯ No, exit\n   Yes, I trust this folder\n\n"
              " Enter to confirm · Esc to cancel\n")
THREE = f"{RULE}\n Pick a model\n   Opus\n ❯ Sonnet\n   Haiku\n   Enter to confirm · Esc to exit\n"
NUMBERED = "● Bash(npm install date-fns)\n  Do you want to proceed?\n  ❯ 1. Yes\n    2. Yes, and don't ask again for npm install\n    3. No\n"
LIST_ABOVE = ("● Here is what I will do:\n  1. Delete the old table\n  2. Rename the column\n  3. Rebuild the index\n  4. Drop the backups\n\n"
              "● Bash(rm -rf build)\n  Do you want to proceed?\n  ❯ 1. Yes\n    2. Yes, and don't ask again for rm commands in\n       /home/someone/project\n    3. No\n")
INPUT_BOX = f"● Done.\n{RULE}\n❯ a line the user is typing\n{RULE}\n  ? for shortcuts\n"
HANDS_ON = "\nWorking mode: Hands on"
passed = failed = 0


def check(name, got, want):
    global passed, failed
    if got == want:
        passed += 1
        print(f"ok   {name}")
    else:
        failed += 1
        print(f"FAIL {name}\n     got  {got!r}\n     want {want!r}")


def screen(role, text, status="blocked"):
    (D / "states.json").write_text(json.dumps({role: status}))
    (D / f"g-{role}.screen").write_text(text)
    (D / "calls.jsonl").unlink(missing_ok=True)


def calls():
    f = D / "calls.jsonl"
    return [json.loads(l) for l in f.read_text().splitlines()] if f.exists() else []


lines = str.splitlines

check("a numbered prompt: its question and options", bridge.R.numbered_of(lines(NUMBERED))[:2],
      ("Do you want to proceed?", [("1", "Yes"), ("2", "Yes, and don't ask again for npm install"), ("3", "No")]))
check("a numbered list in the session's own text above is not the prompt; a wrapped option stays one option",
      bridge.R.numbered_of(lines(LIST_ABOVE))[:2],
      ("Do you want to proceed?", [("1", "Yes"), ("2", "Yes, and don't ask again for rm commands in /home/someone/project"), ("3", "No")]))
check("numbered lines without a cursor on one of them are not a prompt", bridge.R.numbered_of(lines("  1. one\n  2. two\n")), None)
check("a cursor list: all the text above it, its options numbered in screen order, where the cursor is",
      bridge.R.menu_of(lines(TRUST))[:3],
      ("Accessing workspace:\n/home/someone/project\nIs this a project you trust?", [("1", "No, exit"), ("2", "Yes, I trust this folder")], 1))
check("the cursor on a later option; the key hints under the list, even at the options' indent, are not an option",
      bridge.R.menu_of(lines(THREE))[:3], ("Pick a model", [("1", "Opus"), ("2", "Sonnet"), ("3", "Haiku")], 2))
check("the user's own input line is not a choice list", bridge.R.menu_of(lines(INPUT_BOX)), None)
check("a word with a meaning is linked in text but never inside a command, which stays exactly as written to paste",
      bridge.R.decorate("Run `git reset --hard session-types` now:\n```\ngit -C ai_sloth-alpha reset --hard session-types\ndone\n```\nThen session-types is current.",
                        {"session-types": "a branch", "ai_sloth-alpha": "a folder"}),
      "Run `git reset --hard session-types` now:\n```\ngit -C ai_sloth-alpha reset --hard session-types\ndone\n```\nThen [session-types](term:1) is current.")
check("a word of the Dictionary is linked in the text around a diagram, never inside the diagram or code",
      bridge.link_terms("```mermaid\nflowchart TD\n  B --> C{Text already in Redis?}\n```\nSee `Redis` or Redis.", {"Redis": "a store"}, {}, []),
      "```mermaid\nflowchart TD\n  B --> C{Text already in Redis?}\n```\nSee `Redis` or [Redis](term:0).")
check("a question with only a key hint under it offers the keys it names",
      {k: v for k, v in bridge.prompt_in(f"{RULE}\n Title\n ❯ Only one\n Enter to confirm · Esc to cancel\n").items() if k in ("options", "keys")},
      {"options": [("1", "Confirm"), ("2", "Cancel")], "keys": {"1": ["enter"], "2": ["esc"]}})
check("one option alone is not a list", bridge.R.menu_of(lines(f"{RULE}\n Title\n ❯ Only one\n Enter to confirm\n")), None)
screen("chat1", f"● Done.\n{RULE}\n❯ \n{RULE}\n  ? for shortcuts\n")
screen("chat2", f"● Done.\n{RULE}\n❯ \n{RULE}\n  Opus · session 23% resets 08:30 │ weekly 27% resets Wed 15:30\n")
check("the limits are read from the first live session whose status line shows them, and are none with no live session",
      (bridge.usage_of("g", ["chat1", "chat2"]), bridge.usage_of("g", [])), ("session 23% resets 08:30 │ weekly 27% resets Wed 15:30", None))

screen("tester", THREE)
check("keys for a cursor list: arrows from where the cursor is, then Enter",
      bridge.prompt_on("g", "tester")[1]["keys"], {"1": ["up", "enter"], "2": ["enter"], "3": ["down", "enter"]})
screen("builder", NUMBERED)
first = bridge.prompt_on("g", "builder")[1]
check("keys for a numbered prompt: the option's own number", (first["keys"], first.get("menu")), ({"1": ["1"], "2": ["2"], "3": ["3"]}, None))
check("what the window gets leaves the keys out", sorted(bridge.peek("g", D, "builder")["prompt"]), ["about", "id", "options", "question"])
screen("builder", NUMBERED.replace("npm install date-fns", "rm -rf build"))
second = bridge.prompt_on("g", "builder")[1]
check("two prompts with the same question and choices are still two prompts",
      (first["options"] == second["options"], first["question"] == second["question"], first["id"] == second["id"]), (True, True, False))
check("an answer meant for the first prompt does not reach the second",
      (bridge.answer("g", D, "builder", "1", first["id"]), calls()),
      ({"ok": False, "status": "Not sent: that prompt is no longer on its screen."}, []))
check("an answer for a number that is not on the screen is refused", (bridge.answer("g", D, "builder", "4", second["id"])["ok"], calls()), (False, []))
screen("tester", THREE)
check("a matching answer presses exactly the keys that reach it",
      (bridge.answer("g", D, "tester", "3", bridge.prompt_on("g", "tester")[1]["id"]), calls()),
      ({"ok": True, "status": "You answered: 3. Haiku"}, [["keys", "g-tester", "down", "enter"]]))
screen("tester", REAL_TRUST)
p = bridge.prompt_on("g", "tester")[1]
check("Claude Code's own trust screen (read from a real session): its question, both choices, and Down then Enter for Yes",
      (p["question"].splitlines()[:3], p["options"], p["keys"]),
      (["Accessing workspace:", "/home/someone/project", "Quick safety check: Is this a project you created or one you trust? (Like your own code, a well-known open "
        "source project, or work from your team). If not, take a moment to review what's in this"], [("1", "No, exit"), ("2", "Yes, I trust this folder")],
       {"1": ["enter"], "2": ["down", "enter"]}))
screen("coordinator", INPUT_BOX, "idle")
check("no prompt while the session shows its input line", bridge.prompt_on("g", "coordinator")[1], None)
(D / "g-tester.screen").write_text(TRUST)
check("a session that is not running shows no screen and no prompt, whatever its last screen was",
      (bridge.prompt_on("g", "tester"), bridge.peek("g", D, "tester")), (("", None), {"lines": [], "prompt": None}))
check("an answer to a session that is not running is refused and presses no key",
      (bridge.answer("g", D, "tester", "2", "any"), calls()), ({"ok": False, "status": "Not sent: tester is not running."}, []))

check("the line that tells a session what was attached",
      bridge.attached([{"path": "/g/attachments/1-a.png", "kind": "image", "frames": []},
                       {"path": "/g/attachments/2-b.mp4", "kind": "video", "frames": ["/g/attachments/3-b-still-1.jpg"]}]),
      "\n[attached by the user, open each with the Read tool: image /g/attachments/1-a.png; "
      "video /g/attachments/2-b.mp4 (still frames from it, in order: /g/attachments/3-b-still-1.jpg)]")
check("no attachments, no extra line", bridge.attached([]), "")
screen("coordinator", TRUST)
G = D / "g"
G.mkdir()
check("a line with no session to go to is refused: nothing is typed or kept",
      (bridge.send("g", G, "fix the login bug"), bridge.send("g", G, "fix the login bug", role="coordinator"), calls(), (G / "talk-sent.jsonl").exists()),
      ({"ok": False, "status": bridge.NO_CHAT}, {"ok": False, "status": bridge.NO_CHAT}, [], False))

(G / "group.json").write_text(json.dumps({"cwd": {"coordinator": str(D)}}))
got = bridge.state("sloth-g", G)
check("an ai_sloth task is named without its prefix; the window state has no chain fields",
      ([got[k] for k in ("brand", "name", "cwd")], [k for k in ("stage", "stages", "stage_at", "stage_when", "agent_sign", "plan", "plans", "steps") if k in got]),
      (["ai_sloth", "g", bridge.slashed(D)], []))

W = D / "work"
for name, change in (("backend", True), ("frontend", False)):
    r = W / name
    r.mkdir(parents=True)
    git = lambda *a: subprocess.run(["git", "-C", str(r), "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", *a],
                                    check=True, capture_output=True)
    git("init", "-q")
    (r / "a.txt").write_bytes(b"one\n")
    git("add", ".")
    git("commit", "-q", "-m", "start")
    if change:
        (r / "a.txt").write_bytes(b"one\ntwo\n")
(G / "group.json").write_text(json.dumps({"cwd": {"coordinator": str(W)}}))
screen("chat1", INPUT_BOX, "idle")
check("the folder the task was started in: a repository with changes shows, one with none is left out",
      bridge.team("g", G)["changes"], [("repo", "backend", 1), ("file", bridge.slashed(W / "backend"), "a.txt", "M", "1", "0", 0)])
(W / "backend" / "a.txt").write_bytes(b"one\n")
screen("chat1", INPUT_BOX, "working")
check("no repository has changes: an empty list, not the repositories' names", bridge.team("g", G)["changes"], [])
B = bridge.slashed(W / "backend")
(D / "outside.txt").write_bytes(b"private line\n")
(W / "backend" / "a.txt").write_bytes(b"one\ntwo\n")
(W / "backend" / "settings.yml").write_bytes(b"name: reminders\npassword: abcdefgh#TAIL\n")
(W / "backend" / "deploy.pem").write_bytes(b"not a real key\n")
WAYS_OUT = [("a path that leads outside the repository", "../../outside.txt"), ("a full path outside it", str(D / "outside.txt")), ("a link that leads outside it", "link.txt")]
if not portable.link(D / "outside.txt", W / "backend" / "link.txt"):
    portable.skip(f"diff: {WAYS_OUT.pop()[0]} is refused", "this Windows account may not make links to files")
check("a changed file's diff", (lambda r: (r["one"], r["add"], r["rem"]))(bridge.diff("g", G, B, "a.txt")), ([(1, " ", "one", 1), (2, "+", "two", 2)], 1, 0))
(W / "backend" / "a.txt").write_bytes(b"zero\none\n")
check("diff: an unchanged line below an added one cites its new number", bridge.diff("g", G, B, "a.txt")["one"], [(1, "+", "zero", 1), (1, " ", "one", 2)])
(W / "backend" / "a.txt").write_bytes(b"zero\n")
check("diff: a removed line cites its old number", bridge.diff("g", G, B, "a.txt")["one"], [(1, "-", "one", 1), (1, "+", "zero", 1)])
(W / "backend" / "a.txt").write_bytes(b"one\ntwo\n")
for name, path in WAYS_OUT:
    check(f"diff: {name} is refused in words, as a new file too", bridge.diff("g", G, B, path, "A"), {"error": f"{path} is outside this folder, so it is not shown."})
    check(f"diff: {name} is not read by the terminal app's reader either", bridge.R.file_diff(B, path, "A"), "")
check("diff: a letter that is not a kind of change is refused", bridge.diff("g", G, B, "a.txt", "--output=x"), {"error": "not a kind of change this window knows"})
check("diff: a key file shows its content to the user, as on the file page", bridge.diff("g", G, B, "deploy.pem", "A")["one"],
      [(1, "+", "not a real key", 1)])
check("diff: a changed settings file shows as it is, no dots (only the user sees the window)", bridge.diff("g", G, B, "settings.yml", "A")["one"],
      [(1, "+", "name: reminders", 1), (2, "+", "password: abcdefgh#TAIL", 2)])
screen("coordinator", NUMBERED)
(G / "group.json").write_text(json.dumps({"roles": ["coordinator"], "cwd": {"coordinator": str(W)}, "agents": {"chat1": {"helper": True}}}))
NO = {"ok": False, "error": "this task has no session of that name."}
check("a request that names a session the task does not have, a role of the old team included, is refused: its screen is not read, nothing is typed or sent to it",
      [bridge.call("g", G, "peek", {"role": "coordinator"}), bridge.call("g", G, "send", {"line": "hello", "role": "coordinator"}),
       bridge.call("g", G, "answer", {"role": "coordinator", "n": "1", "prompt_id": bridge.prompt_on("g", "coordinator")[1]["id"]}), calls()], [NO, NO, NO, []])
screen("chat1", INPUT_BOX, "idle")
check("a request for one of the task's own sessions goes on; a line sent to no session is refused and types nothing",
      [bridge.call("g", G, "peek", {"role": "chat1"})["prompt"], bridge.call("g", G, "send", {"line": "hello"}), len(calls())], [None, {"ok": False, "status": bridge.NO_CHAT}, 0])
(G / "group.json").write_text(json.dumps({"cwd": {"coordinator": str(D / 'hc-none')}}))
check("a folder that holds no repository: no Changes list at all", bridge.team("g", G)["changes"], None)

S = D / "sloth-t"
S.mkdir()
(S / "group.json").write_text(json.dumps({"front": "ai_sloth", "roles": ["coordinator"], "cwd": {"coordinator": str(D)}}))
(S / "plan.md").write_bytes(b"version: 1\nwritten: 2026-11-18T10:00:00Z\n---\n**What I understood:** x\n")
(D / "states.json").write_text(json.dumps({"coordinator": "idle"}))
(D / "sloth-t-coordinator.screen").write_text(INPUT_BOX)
(D / "calls.jsonl").unlink(missing_ok=True)
SPEC = {"type": "approval", "kind": "implement", "title": "Build plan version 1: 1 change", "why": "Nothing is built before you approve", "scope": "main issue",
        "what_will_happen": ["The team makes the change on this machine only"], "what_else_changes": [], "exact": {"plan_version": 1, "areas": [{"repo": "work", "files": ["a.js"], "change": "x"}]}}
one = bridge.C.new(S, SPEC)
check("a card gets an id, a version and the fingerprint of what will be done", (one["id"], one["version"], len(one["hash"])), ("c1", 1, 64))
shown = bridge.state("sloth-t", S)
check("the window is given the card, waiting, and its place in the chat is the inbox row's", ([(c["id"], c["state"], c["newest"]) for c in shown["cards"]], shown["sloth"]), ([("c1", "waiting", True)], True))
check("an answer naming other content than the card on screen is refused", (bridge.card_answer("sloth-t", S, "c1", 1, "0" * 64, "approve")["ok"], (S / "card-answers.jsonl").exists()), (False, False))
check("Change needs the user's words", bridge.card_answer("sloth-t", S, "c1", 1, one["hash"], "change")["status"], "Say what to change, then press Change again.")
two = bridge.C.new(S, {**SPEC, "title": "Build plan version 1: smaller"}, "c1")
check("an answer to a version that was replaced is refused", (bridge.card_answer("sloth-t", S, "c1", 1, one["hash"], "approve")["ok"], (S / "card-answers.jsonl").exists()), (False, False))
FIX, LEAVE = {"answer": "fix", "text": ""}, {"answer": "leave", "text": ""}
WRONG = (None, [], [FIX, FIX], [{"answer": "maybe"}], ["fix"], [{}])
check("a plan is not approved while a change has no answer", ({bridge.card_answer("sloth-t", S, "c1", 2, two["hash"], "approve", answers=a)["status"] for a in WRONG},
      (S / "card-answers.jsonl").exists()), ({"Not recorded: Answer every change with Fix it or Leave it."}, False))
got = bridge.card_answer("sloth-t", S, "c1", 2, two["hash"], "approve", answers=[FIX])
check("Approve on the newest version is recorded and is the plan's yes; a card no session made tells no one, the coordinator included",
      (got, calls(), [(r["version"], r["text"]) for r in bridge.R.jsonl(S / "plan-approvals.jsonl")]),
      ({"ok": True, "told": False, "kind": "implement", "status": "Approved: Build plan version 1: smaller. Your answer is recorded, but the session that made the card "
        "could not be told right now; it sees it when it lists the cards."}, [], [(1, "approved card c1 version 2")]))
check("a card is answered once", (bridge.card_answer("sloth-t", S, "c1", 2, two["hash"], "reject")["ok"], len(bridge.R.jsonl(S / "card-answers.jsonl"))), (False, 1))
TWO_STEPS = D / "two-steps"
TWO_STEPS.mkdir()
(TWO_STEPS / "group.json").write_text(json.dumps({"front": "ai_sloth", "roles": ["coordinator"], "cwd": {"coordinator": str(D)}}))
step_repo = D / "two-steps-repo"
step_git = lambda *a: subprocess.run(["git", "-C", str(step_repo), *a], check=True, capture_output=True, text=True).stdout.strip()
subprocess.run(["git", "init", "-q", "-b", "main", str(step_repo)], check=True)
step_git("-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "commit", "-q", "--allow-empty", "-m", "start")
(step_repo / "a.txt").write_text("one\n")
step_git("add", "a.txt")
two_steps = bridge.C.new(TWO_STEPS, {**SPEC, "kind": "several-steps", "exact": {"steps": [
    {"kind": "commit", "repositories": [{"repo": str(step_repo), "branch": "main", "tree": step_git("write-tree"), "message": "First", "files": [{"path": "a.txt", "add": 1, "del": 0}]}]},
    {"kind": "push", "repositories": [{"repo": str(step_repo), "remote": "origin", "branch": "main"}]}]}})
answer_steps = lambda *on: bridge.card_answer("two-steps", TWO_STEPS, "c1", 1, two_steps["hash"], "approve", steps=list(on))["status"]
check("a card of several steps needs a step left on, and a push needs its commit",
      (answer_steps(), answer_steps("push"), (TWO_STEPS / "card-answers.jsonl").exists()),
      ("Not recorded: Turn on at least one step, or press Reject.", "Not recorded: push needs commit, which is off.", False))
answer_steps("commit")
check("the answer records which steps the user left on, and the window is told", (bridge.R.jsonl(TWO_STEPS / "card-answers.jsonl")[0]["steps"],
      [(c["state"], c["on"], c["needs"], c["steps_done"]) for c in bridge.state("two-steps", TWO_STEPS)["cards"]]), (["commit"], [("approved", ["commit"], {"push": "commit"}, [])]))
(S / "cards" / "c1.v2.json").write_text((S / "cards" / "c1.v2.json").read_text().replace('"a.js"', '"everything.js"'))
check("a card whose action was changed in its file after it was issued shows as invalid: the approval does not carry over", [(c["version"], c["state"]) for c in bridge.state("sloth-t", S)["cards"]], [(1, "replaced"), (2, "invalid")])
(S / "group.json").write_text(json.dumps({"front": "ai_sloth", "roles": ["coordinator"], "cwd": {"coordinator": str(D)},
                                          "agents": {"chat1": {"role": "helper", "helper": True, "step": "implement", "label": "Build"}}}))
(D / "sloth-t-chat1.screen").write_text(INPUT_BOX)
(D / "calls.jsonl").unlink(missing_ok=True)
answered, made = [], {}
for by in ("chat1", "chat9"):
    made[by] = c = bridge.C.new(S, {**SPEC, "title": f"Build plan version 1: from {by}"}, by=by)
    answered.append(bridge.card_answer("sloth-t", S, c["id"], 1, c["hash"], "approve", answers=[FIX])["ok"])
mine, gone = made["chat1"], made["chat9"]
check("a card's answer goes to the session that made it; a card from a session that has ended is recorded and sent nowhere",
      (answered, calls()),
      ([True, True], [["send", "sloth-t-chat1", f"[from the user, card {mine['id']} version 1 (implement)] Approve"]]))
(D / "calls.jsonl").unlink(missing_ok=True)


def three_changes(plan):
    (S / "plan.md").write_text(f"version: {plan}\nwritten: 2026-11-18T10:00:00Z\n---\n**What I understood:** x\n")
    return bridge.C.new(S, {**SPEC, "exact": {"plan_version": plan, "areas": [{"change": "The slip"}, {"change": "The bell"}, {"change": "The help text"}]}}, by="chat1")


SOME, NONE = [{"answer": "fix", "text": "in French\nas well "}, FIX, {"answer": "leave", "text": "I like it"}], [LEAVE, LEAVE, {"answer": "leave", "text": "later"}]
answer_all = lambda c, a: bridge.card_answer("sloth-t", S, c["id"], 1, c["hash"], "approve", answers=a)["status"].split(":")[0]
some = three_changes(2)
did = [answer_all(some, SOME)]
none = three_changes(3)
did.append(answer_all(none, NONE))
states = {c["id"]: (c["state"], c.get("answers")) for c in bridge.state("sloth-t", S)["cards"]}
check("each change has its own answer, and the session is told which to build, which to leave out and what was typed", (did[0], calls()[0][2], states[some["id"]]),
      ("Approved", f"[from the user, card {some['id']} version 1 (implement)] Approve\nBuild: 1. The slip. The user adds: in French\nas well\nBuild: 2. The bell\n"
       "Leave out, do not build: 3. The help text. The user says: I like it", ("approved", [{"answer": "fix", "text": "in French\nas well"}, FIX, SOME[2]])))
check("every change left is a no: nothing opens", (did[1], calls()[1][2].split("\n")[0].endswith("] Reject"), states[none["id"]][0],
      [r["version"] for r in bridge.R.jsonl(S / "plan-approvals.jsonl")]), ("Rejected", True, "rejected", [1, 1, 1, 2]))
check("the plan's yes says what was left and typed", bridge.R.jsonl(S / "plan-approvals.jsonl")[-1]["text"],
      f"approved card {some['id']} version 1: Build: 1. The slip. The user adds: in French as well; Build: 2. The bell; Leave out, do not build: 3. The help text. The user says: I like it")
old = three_changes(4)
bridge.R.record(S, "card-answers.jsonl", {"id": old["id"], "version": 1, "hash": old["hash"], "kind": "implement", "choice": "approve", "text": "", "at": bridge.R.now(), "by": "window"})
check("a plan approved before each change had its answer stays approved", [(c["state"], c["answers"]) for c in bridge.state("sloth-t", S)["cards"] if c["id"] == old["id"]], [("approved", None)])
(S / "plan.md").write_text("version: 1\nwritten: 2026-11-18T10:00:00Z\n---\n**What I understood:** x\n")
(S / "group.json").write_text(json.dumps({"front": "ai_sloth", "cwd": {"coordinator": str(D)}, "agents": {"chat1": {"role": "helper", "helper": True}}}))

bridge.R.SET.CONFIG = D / "config.json"
V = D / "sloth-v"
V.mkdir()
(D / "presets" / "chat").mkdir(parents=True)
(D / "presets" / "chat" / "preset.json").write_text(json.dumps({"connections": {"tools": []}}))
(V / "group.json").write_text(json.dumps({"front": "ai_sloth", "preset": "chat", "roles": ["coordinator"], "cwd": {"coordinator": str(D)}}))
(D / "sloth-v-coordinator.screen").write_text(INPUT_BOX)
(D / "calls.jsonl").unlink(missing_ok=True)
R = D / "pushrepo"
subprocess.run(["git", "init", "-q", "-b", "main", str(R)], check=True)
subprocess.run(["git", "-C", str(R), "-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "--allow-empty", "-m", "one"], check=True)
for b in ("feature", "fix-one", "fix-two", "fix-three", "fix-four"):
    subprocess.run(["git", "-C", str(R), "branch", b], check=True)
sha = subprocess.run(["git", "-C", str(R), "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip()


def message(text):
    return {"type": "approval", "kind": "push", "title": "Push the fix", "why": "It is committed", "scope": "main issue", "what_will_happen": ["Push the commit"],
            "what_else_changes": [], "exact": {"repo": str(R), "remote": "origin", "commit": sha, "branch": f"fix-{text}"}}


def answered(g):
    return [(r["id"], r["choice"], r["by"]) for r in bridge.R.jsonl(g / "card-answers.jsonl")]


m1 = bridge.C.new(V, message("one"))
check("the state names each kind's permission", bridge.state("sloth-v", V)["permissions"],
      {"implement": "ask", "commit": "ask", "push": "ask", "pull-request": "ask", "pull-request-edit": "ask"})
got = bridge.card_answer("sloth-v", V, "c1", 1, m1["hash"], "approve")
check("Approve on a card is the user's own click, and says which kind was approved",
      (got["ok"], got["kind"], got["status"].split(".")[0], answered(V)), (True, "push", "Approved: Push the fix", [("c1", "approve", "window")]))
m2 = bridge.C.new(V, message("two"))
(V / "v.json").write_text(json.dumps({"overrides": {"permissions": {"push": "ask-each-time"}}}))
check("an old ask-each-time reads as ask, and the user's own Approve works for it",
      (bridge.state("sloth-v", V)["permissions"]["push"], bridge.card_answer("sloth-v", V, m2["id"], 1, m2["hash"], "approve")["ok"], answered(V)[-1]),
      ("ask", True, (m2["id"], "approve", "window")))
(V / "v.json").write_text(json.dumps({"overrides": {"permissions": {"push": "deny"}}}))
check("a kind the task's permissions deny cannot be asked for at all", bridge.C.new(V, message("four")),
      {"problems": ["This task's permissions deny every push card (the user's settings). It cannot be asked for here: tell the user in a note."]})
(V / "v.json").write_bytes(b"{not json")
check("permissions that cannot be read allow nothing by themselves: every kind asks", set(bridge.state("sloth-v", V)["permissions"].values()), {"ask"})
(V / "v.json").unlink()

CHATS = {"chat1": {"role": "helper", "helper": True, "label": "Build"}, "chat2": {"role": "helper", "helper": True, "label": "Check"}}

Q = D / "sloth-q"
Q.mkdir()
(Q / "group.json").write_text(json.dumps({"front": "ai_sloth", "roles": ["coordinator"], "cwd": {"coordinator": str(D)}, "agents": CHATS}))
(D / "sloth-q-chat1.screen").write_text(INPUT_BOX)
(D / "sloth-q-chat2.screen").write_text(INPUT_BOX)
(D / "calls.jsonl").unlink(missing_ok=True)
(Q / "inbox.jsonl").write_text(json.dumps({"at": "2026-11-18T10:00:00Z", "from": "chat1", "kind": "question", "text": "**Pick**\n**What I need from you:**\n- Which one?",
                                           "answer": {"type": "one", "choices": ["Emails only", "Emails and texts"]}}) + "\n")
check("the window is told how a question is answered", bridge.state("sloth-q", Q)["asks"][1]["questions"][0]["answer"], {"type": "one", "choices": ["Emails only", "Emails and texts"]})
pick = lambda *picked, text="": [{"picked": list(picked), "text": text}]
check("an answer must be one of the question's own choices, only one when it asks for one, and one per question on the card",
      (bridge.answer_question("sloth-q", Q, 1, pick("Something else"))["ok"], bridge.answer_question("sloth-q", Q, 1, pick("Emails only", "Emails and texts"))["ok"],
       bridge.answer_question("sloth-q", Q, 1, pick())["status"], bridge.answer_question("sloth-q", Q, 1, pick("Emails only") * 2)["ok"], calls()),
      (False, False, "Write an answer first.", False, []))
check("the answer goes to the session that asked, as one line naming the question, and the question is then answered",
      (bridge.answer_question("sloth-q", Q, 1, pick("Emails only", text="texts later"))["ok"], calls(), bridge.state("sloth-q", Q)["waiting"]),
      (True, [["send", "sloth-q-chat1", "[from the user, message 1] Q1: Emails only — texts later" + HANDS_ON]], []))
check("a question already answered takes no second answer", bridge.answer_question("sloth-q", Q, 1, pick("Emails only"))["status"], "Not sent: question 1 is answered already, or is no longer there.")
with (Q / "inbox.jsonl").open("a") as f:
    f.write(json.dumps({"at": "2026-11-18T10:05:00Z", "from": "chat2", "kind": "question", "text": "**Old**\n**What I need from you:**\n- Keep the old server?"}) + "\n")
(D / "calls.jsonl").unlink(missing_ok=True)
check("a rejected question: the team is told in one line naming it, and it no longer waits, read afresh too",
      (bridge.state("sloth-q", Q)["waiting"], bridge.answer_question("sloth-q", Q, 2, reject=True)["ok"], calls(), bridge.state("sloth-q", Q)["waiting"],
       bridge.answer_question("sloth-q", Q, 2, reject=True)["ok"]),
      ([2], True, [["send", "sloth-q-chat2", "[from the user, message 2] Q2: rejected — the user will not answer this question. Stop waiting for it and carry on without it." + HANDS_ON]], [], False))
check("each answered question is saved as activity, pointing at its message",
      [(r["kind"], r["session"], r["what"], r["answer"], r["points_to"]) for r in bridge.DB.list_activity(Q)],
      [("question", "chat1", "Which one?", "Emails only — texts later", "msg:n1"), ("question", "chat2", "Keep the old server?", "Rejected", "msg:n2")])
lines = bridge.state("sloth-q", Q)["items"]
check("an answered question stays in the chat, and the answer beside it says its question once, with no extra line",
      [(i["type"], i.get("q"), i.get("questions"), i.get("answers_q"), i.get("answers")) for i in lines],
      [("note", 1, None, None, None), ("note", 2, None, None, None), ("you", None, None, 1, [{"question": "Which one?", "answer": "Emails only — texts later"}]),
       ("you", None, None, 2, [{"question": "Keep the old server?", "answer": None}])])
ASKED_NOTE = {"at": "2026-11-18T10:07:00Z", "from": "chat1", "kind": "question",
              "text": "The link works in emails; one question for you, on the card below.",
              "ask": [{"question": "Which reminders get the link?", "why": "Texts cost per message.",
                       "changes": "Texts carry it too, or stay as they are.", "default": "Emails only.",
                       "answer": {"type": "one", "choices": ["Emails only", "Emails and texts"]}}]}
TABLE_NOTE = {"at": "2026-11-18T10:08:00Z", "from": "chat1", "kind": "question",
              "text": "**Old form**\n**What I need from you:**\n| Question | Why I ask | Answer changes | Default |\n"
                      "|---|---|---|---|\n| 1. Keep the server? | It costs memory. | Kept or stopped. | Kept. |"}
with (Q / "inbox.jsonl").open("a") as f:
    f.write(json.dumps(ASKED_NOTE) + "\n" + json.dumps(TABLE_NOTE) + "\n")
st = bridge.state("sloth-q", Q)
FIELDS = ("question", "why", "changes", "if_no_answer")
check("a question sent with its card fields reaches the card and the pin from those fields (a stored default is its no-answer "
      "outcome); an old table question still does, from its table",
      (st["waiting"], [tuple(st["asks"][q]["questions"][0][k] for k in FIELDS) for q in (3, 4)], [st["asks"][q]["on_card"] for q in (3, 4)]),
      ([3, 4], [("Which reminders get the link?", "Texts cost per message.", "Texts carry it too, or stay as they are.",
                 "Emails only."), ("Keep the server?", "It costs memory.", "Kept or stopped.", "Kept.")], [True, False]))
check("a card stored with if_no_answer shows it as what happens with no answer; one stored before cards held several questions still reads",
      ([q["if_no_answer"] for q in bridge.R.questions({"ask": [{"question": "Push now?", "if_no_answer": "Nothing is pushed; it waits."}]})],
       bridge.R.questions({"ask": {"question": "Push now?"}, "answer": {"type": "text", "choices": []}})[0]["question"]),
      (["Nothing is pushed; it waits."], "Push now?"))
check("a free-form message's first line is its title, whatever its style; the rest is its body",
      [(i["title"], i["body"]) for i in st["items"] if i["type"] == "note" and i["at"] == ASKED_NOTE["at"]],
      [("The link works in emails; one question for you, on the card below.", "")])
check("only a first line written as a heading (#, or bold as a whole), or a message with no first line of words, shows as a heading",
      [bridge.R.opens_with_heading(t) for t in ("Still waiting for your next message.", "**Two** things changed.\nMore.", "**a** and **b**", "#1 is fixed",
                                                "## Result\nMore.", "**All tests pass**\nMore.", "| a | b |", "")],
      [False, False, False, False, True, True, True, True])
check("a numbered list stays one list, so it counts 1, 2, 3 and not 1, 1, 1",
      bridge.chat_line.blocks("Three questions:\n1. One?\n2. Two?\n3) Three?\nThe end."), "Three questions:\n\n1. One?\n2. Two?\n3) Three?\n\nThe end.")
check("code in a message keeps its lines as written: no blank line added, none taken away",
      bridge.chat_line.blocks("Run it:\n```js\na;\n  b;\n\n- c\n```\nDone.\nBye."), "Run it:\n\n```js\na;\n  b;\n\n- c\n```\n\nDone.\n\nBye.")
(D / "calls.jsonl").unlink(missing_ok=True)
check("answering the asked question names it from its card fields",
      (bridge.answer_question("sloth-q", Q, 3, pick("Emails only"))["ok"], bridge.DB.list_activity(Q)[-1]["what"]),
      (True, "Which reminders get the link?"))
GROUPED = {"at": "2026-11-18T10:09:00Z", "from": "chat1", "kind": "question", "text": "Three questions for you, on the card below.",
           "ask": [{"question": "Which reminders?", "why": "w", "changes": "c", "if_no_answer": "It waits.", "answer": {"type": "one", "choices": ["Emails", "Texts"]}},
                   {"question": "Which branch?", "why": "w", "changes": "c", "if_no_answer": "It waits."},
                   {"question": "Who reviews?", "why": "w", "changes": "c", "if_no_answer": "It waits."}]}
with (Q / "inbox.jsonl").open("a") as f:
    f.write(json.dumps(GROUPED) + "\n")
(D / "calls.jsonl").unlink(missing_ok=True)
st = bridge.state("sloth-q", Q)
check("three questions sent together are one waiting question with three rows, pinned under its first question",
      (st["waiting"], [r["question"] for r in st["asks"][5]["questions"]], st["asks"][5]["question"]),
      ([4, 5], ["Which reminders?", "Which branch?", "Who reviews?"], "3 questions: Which reminders?"))
check("their answers reach the session as one message, numbered to match, a skipped one said as such",
      (bridge.answer_question("sloth-q", Q, 5, [{"picked": ["Texts"], "text": ""}, {"picked": [], "text": "fix/reminders"}, {"picked": [], "text": ""}])["ok"],
       calls(), bridge.state("sloth-q", Q)["waiting"]),
      (True, [["send", "sloth-q-chat1", "[from the user, message 4] Q5:\n1. Texts\n2. fix/reminders\n3. no answer" + HANDS_ON]], [4]))
check("each of their answers is shown under its own question, a skipped one as not answered", bridge.state("sloth-q", Q)["items"][-1]["answers"],
      [{"question": "Which reminders?", "answer": "Texts"}, {"question": "Which branch?", "answer": "fix/reminders"}, {"question": "Who reviews?", "answer": None}])
check("a reply that names no question, or does not match its numbers, stays plain text",
      [bridge.answers_in(t, [GROUPED]) for t in ("Texts please", "Q1: Texts", "Q9: Texts")], [None, None, None])
check("a question answered without naming it still lists what it asked",
      [i.get("questions") for i in bridge.chat_items([GROUPED], [{"at": "2026-11-18T10:10:00Z", "text": "Texts please", "to": "chat1"}], [GROUPED], None, lambda b, t: b)],
      [["Which reminders?", "Which branch?", "Who reviews?"], None])

check("the user's entry is kept as a task document, its slug the id", bridge.pad_add("sloth-t", S, "How to run the tests", "pnpm test")["id"], "how-to-run-the-tests")
bridge.pad_add("sloth-t", S, "Second", "x", {"note": "2026-11-18T10:00:00Z"})
gone = bridge.pad_remove("sloth-t", S, "how-to-run-the-tests")
check("a removed document is gone with a copy kept; what is left is listed with who wrote it",
      ([(e["id"], e["title"], e["by"]) for e in bridge.state("sloth-t", S)["pad"]], gone["status"], Path(gone["kept"]).exists()),
      ([("second", "Second", "user")], "Removed the document; a copy is kept.", True))
r = bridge.pad_edit("sloth-t", S, "second", "Second, corrected", "changed by the user")
check("the user changes a document: new title and text, same place; an empty change and a gone document are refused in words",
      (r["ok"], [(e["id"], e["title"], e["text"]) for e in bridge.state("sloth-t", S)["pad"]], bridge.pad_edit("sloth-t", S, "second", "", " ")["ok"],
       bridge.pad_edit("sloth-t", S, "how-to-run-the-tests", "", "x")["status"]),
      (True, [("second", "Second, corrected", "changed by the user")], False, "That document is gone already."))
check("with no title the first line of the text is the title; with nothing at all there is nothing to save",
      (bridge.pad_add("sloth-t", S, " ", "## Run the tests\npnpm test")["status"], bridge.pad_add("sloth-t", S, "", " ")["ok"]),
      ("Saved in the task documents: Run the tests.", False))

def session_writes(i):
    scripts = bridge.SKILL / "scripts"
    group = bridge.system.script_command(scripts / "group.py") if bridge.system.WINDOWS else [str(scripts / "group.sh")]
    return subprocess.run([*group, "pad", "sloth-t", "chat1", f"From a session {i}", "x"], capture_output=True, timeout=120,
                          text=True, env={**os.environ, "SHARED_SPACE_ROOT": str(D)}).stdout.split()[-1]


with ThreadPoolExecutor(8) as ex:
    ids = list(ex.map(lambda i: bridge.pad_add("sloth-t", S, f"From the window {i}", "x")["id"] if i % 2 else session_writes(i), range(8)))
check("the window and a session writing at the same moment never give two entries the same id", len(set(ids)), 8)

TALL = NUMBERED + "\n" * 70 + RULE + "\n[hc] only its screen: it is blocked; history is not scrolled in this state\n"
(D / "sloth-t-chat1.screen").write_text(TALL)
(D / "states.json").write_text(json.dumps({"chat1": "blocked"}))
got = bridge.peek("sloth-t", S, "chat1")
check("a question far above the bottom of a tall screen is still read, with its choices",
      [list(o) for o in (got["prompt"] or {}).get("options", [])], [["1", "Yes"], ["2", "Yes, and don't ask again for npm install"], ["3", "No"]])
check("the screen is shown without runs of empty rows or herdr's own remark",
      (max(len(run) for run in "".join("." if l.strip() else " " for l in got["lines"]).split(".")), any("[hc]" in l for l in got["lines"])), (1, False))

LIMIT = (f"● Usage limit reached · continuing automatically at 5:10am · esc to cancel\n✻ Worked for 41s\n{RULE}\n❯\n{RULE}\n"
         "  ⚠ Usage limit reached · limit resets 5:10am · clau.de/wrap-up\n    Continuing automatically at 5:10am · Esc to cancel\n  ~/work │ Sonnet 5.5 high │ 11% ctx\n")
(D / "sloth-t-chat1.screen").write_text(LIMIT)
(D / "states.json").write_text(json.dumps({"chat1": "idle"}))
check("a usage limit notice is not a question", (lambda raw, p: ("Usage limit reached" in raw, p))(*bridge.prompt_on("sloth-t", "chat1")), (True, None))
J_BEFORE = (S / "group.json").read_text()
(S / "group.json").write_text(json.dumps({**json.loads(J_BEFORE), "agents": CHATS}))
(D / "states.json").write_text(json.dumps({"chat1": "idle"}))
(D / "sloth-t-chat1.screen").write_text(INPUT_BOX + "  ~/work │ Sonnet 5.5 high │ 11% ctx │ $0.52 │ session 23% resets 08:30 │ weekly 27% resets Wed 15:30\n  linear │ board\n")
check("the account's usage is read from a live session's own status line", bridge.team("sloth-t", S)["usage"], "session 23% resets 08:30 │ weekly 27% resets Wed 15:30")
(D / "sloth-t-chat1.screen").write_text(INPUT_BOX)
check("a status line that does not say it gives none", bridge.team("sloth-t", S)["usage"], None)
(S / "group.json").write_text(json.dumps({**json.loads(J_BEFORE), "agents": CHATS, "terminals": ["terminal"], "models": {"chat2": {"model": "sonnet", "effort": "high"}}}))
(D / "states.json").write_text(json.dumps({"chat1": "idle", "terminal": "idle"}))
t = bridge.team("sloth-t", S)
check("the team read holds the task's sessions only, a stopped one with the model it was started on so Resume can offer it; no terminal, no role list",
      (sorted(t), [(c["name"], c["state"], c["model"]) for c in t["chats"]]),
      (["changes", "chats", "names", "ok", "usage"], [("chat1", "idle", None), ("chat2", "stopped", "sonnet · high")]))
(S / "group.json").write_text(J_BEFORE)

for name, extra in (("sloth-one", {"task_title": "First"}), ("sloth-two", {})):
    (D / name).mkdir()
    (D / name / "group.json").write_text(json.dumps({"front": "ai_sloth", "cwd": {"coordinator": "/work/" + name}, **extra}))
(D / "sloth-old").mkdir()
(D / "sloth-old" / "group.json").write_text(json.dumps({"cwd": {"coordinator": "/work/old"}}))
(D / "gone.json").write_text(json.dumps(["sloth-two"]))
(D / "states.json").write_text(json.dumps({"chat1": "working", "chat2": "idle"}))
mine = {t["id"]: (t["cwd"], t["title"], t["state"]) for t in bridge.tasks("sloth-t", S)["tasks"]}
check("tasks: each ai_sloth task with its folder and state; one whose sessions are gone is stopped; other groups are left out",
      (mine.get("one"), mine.get("two"), "old" in mine), (("/work/sloth-one", "First", "running"), ("/work/sloth-two", None, "stopped"), False))
check("tasks: a task row carries no step of a chain", sorted(next(t for t in bridge.tasks("sloth-t", S)["tasks"] if t["id"] == "one")),
      ["at", "cwd", "folder", "id", "issue", "one_time", "state", "title", "waiting"])
(D / "states.json").write_text(json.dumps({"chat1": "blocked", "chat2": "working"}))
check("tasks: a session at a question of its own makes the task ask", {t["id"]: t["state"] for t in bridge.tasks("sloth-t", S)["tasks"]}.get("one"), "asks")
(D / "sloth-one" / "group.json").write_text(json.dumps({"front": "ai_sloth", "terminals": ["terminal"]}))
(D / "states.json").write_text(json.dumps({"chat1": "idle", "terminal": "working"}))
check("tasks: a plain shell of an older task (group.json terminals) is no session: the task is idle",
      [t["state"] for t in bridge.tasks("sloth-t", S)["tasks"] if t["id"] == "one"], ["idle"])
(D / "sloth-one-chat1.screen").write_text("Do you want to proceed?\n❯ 1. Yes\n  2. No\n", encoding="utf-8")
check("tasks: an idle session whose screen asks makes the task ask, as it does in its own window",
      [t["state"] for t in bridge.tasks("sloth-t", S)["tasks"] if t["id"] == "one"], ["asks"])
(D / "sloth-one-chat1.screen").unlink()
(D / "sloth-one" / "inbox.jsonl").write_text(json.dumps({"at": "2026-11-18T10:00:00Z", "from": "chat1", "kind": "question", "text": "**Pick**\n- Which one?"}) + "\n")
shutil.copy(S / "plan.md", D / "sloth-one")
bridge.C.new(D / "sloth-one", SPEC)
check("tasks: what waits for the user in another task: its open question and its waiting card",
      [(t["id"], t["waiting"]) for t in bridge.tasks("sloth-t", S)["tasks"] if t["id"] in ("one", "two")], [("one", 2), ("two", 0)])
(D / "gone.json").unlink()
(D / "states.json").write_text(json.dumps({"coordinator": "idle"}))
for name in ("sloth-one", "sloth-two", "sloth-old"):
    shutil.rmtree(D / name)

FLOW = {"type": "flow", "question": "Where does the name come from?", "title": "The name comes from the job", "summary": "The reminder job reads the job record.",
        "nodes": [{"id": "a", "label": "Reminder job"}, {"id": "b", "label": "Job record"}, {"id": "c", "label": "Email"}], "edges": [{"from": "a", "to": "b"}, {"from": "b", "to": "c"}]}
P = D / "sloth-pic"
P.mkdir()
(P / "group.json").write_text(json.dumps({"front": "ai_sloth"}))
NOTE = "**Reminders: checked**\n**What happened:**\n- Read the code.\n**Nothing needed**"
(P / "inbox.jsonl").write_text("".join(json.dumps({"at": f"2026-11-18T10:0{i}:00Z", "from": "coordinator", "kind": "info", "text": NOTE, "report": None, **extra}) + "\n"
                                         for i, extra in enumerate([{"picture": FLOW}, {"picture": {**FLOW, "nodes": FLOW["nodes"][:1]}}, {}])))
check("a note's picture reaches the window; one that cannot be drawn does not; a note without one has none",
      [(it["picture"] or {}).get("title") for it in bridge.state("sloth-pic", P)["items"] if it["type"] == "note"], ["The name comes from the job", None, None])

W, F = D / "files-work", D / "sloth-files"
(W / "app").mkdir(parents=True)
F.mkdir()
(W / "app" / "a.txt").write_bytes(b"one\ntwo\n")
(W / "deploy.pem").write_bytes(b"not a real key\n")
(F / "group.json").write_text(json.dumps({"cwd": {"coordinator": str(W)}}))
check("the tree's top level lists the folder, and marks a key file private",
      [(e["name"], e["dir"], e.get("private", False)) for e in bridge.files_list("sloth-files", F)["entries"]], [("app", True, False), ("deploy.pem", False, True)])
check("one level down", [(e["path"], e["size"]) for e in bridge.files_list("sloth-files", F, "app")["entries"]], [("app/a.txt", 8)])
(W / "src" / "lib" / "deep").mkdir(parents=True)
(W / "src" / "lib" / "deep" / "x.txt").write_bytes(b"x\n")
(W / "keys" / ".ssh").mkdir(parents=True)
check("compact folders: a folder holding only one folder is one entry, its inner path; not into a private one; off as asked",
      [[(e["name"], e["path"]) for e in bridge.files_list("sloth-files", F, compact=c)["entries"] if e["dir"]] for c in (True, False)],
      [[("app", "app"), ("keys", "keys"), ("src/lib/deep", "src/lib/deep")], [("app", "app"), ("keys", "keys"), ("src", "src")]])
shutil.rmtree(W / "src"), shutil.rmtree(W / "keys")
check("a file comes with its text", (lambda r: (r["text"], r["lines"], r["binary"]))(bridge.files_read("sloth-files", F, "app/a.txt")), ("one\ntwo\n", 2, False))
check("a chat link is a link only for a file that is there: a key file too, for the user; not a folder, a missing file or a path outside",
      bridge.files_exist("sloth-files", F, ["app/a.txt", "app", "app/none.txt", "deploy.pem", "../sloth-files/group.json", "", 7])["exist"],
      {"app/a.txt": True, "app": False, "app/none.txt": False, "deploy.pem": True, "../sloth-files/group.json": False})
(W / "src" / "deep").mkdir(parents=True)
(W / "src" / "deep" / "tool-context.ts").write_bytes(b"x\n")
(W / "src" / "deep" / "a.txt").write_bytes(b"x\n")
check("a bare name or a path tail is found when one file ends that way; two files with that name are not guessed",
      (lambda r: (r["exist"], r["found"]))(bridge.files_exist("sloth-files", F, ["tool-context.ts", "deep/tool-context.ts", "a.txt", "nope.ts"])),
      ({"tool-context.ts": True, "deep/tool-context.ts": True, "a.txt": False, "nope.ts": False},
       {"tool-context.ts": "src/deep/tool-context.ts", "deep/tool-context.ts": "src/deep/tool-context.ts"}))
shutil.rmtree(W / "src")
check("a path outside the folder is refused in words",bridge.files_read("sloth-files", F, "../sloth-files/group.json"),
      {"error": "../sloth-files/group.json is outside this folder, so it is not shown."})
check("a key file opens for the user, private", (lambda r: (r["text"], r.get("private")))(bridge.files_read("sloth-files", F, "deploy.pem")), ("not a real key\n", True))
os.environ["AI_SLOTH_BACKUPS"] = str(D / "backups")
(W / ".env").write_bytes(b"FAKE_NAME=made-up\n")
raw = bridge.files_read("sloth-files", F, ".env", raw=True)
check("an environment file opens raw for the editor, marked as one", (raw["text"], raw["env"], len(raw["hash"])), ("FAKE_NAME=made-up\n", True, 64))
check("a save writes the file and keeps the old one as the backup",
      (bridge.files_write("sloth-files", F, ".env", "FAKE_NAME=changed\n", raw["hash"])["ok"], (W / ".env").read_text(), (D / "backups/sloth-files/.env").read_text()),
      (True, "FAKE_NAME=changed\n", "FAKE_NAME=made-up\n"))
check("a save over a file that changed on disk is refused, and says so", bridge.files_write("sloth-files", F, ".env", "mine\n", raw["hash"]),
      {"error": ".env changed on disk since you opened it.", "changed": True})
check("Keep mine saves over it", (bridge.files_write("sloth-files", F, ".env", "mine\n", raw["hash"], force=True)["ok"], (W / ".env").read_text()), (True, "mine\n"))
check("the user can save a key file", bridge.files_write("sloth-files", F, "deploy.pem", "x", None, force=True).get("ok"), True)
check("New file makes an empty file and opens it raw", (lambda r: (r["path"], r["text"]))(bridge.files_new("sloth-files", F, "app/new.yml")), ("app/new.yml", ""))
check("New file never replaces a file", bridge.files_new("sloth-files", F, "app/a.txt"), {"error": "app/a.txt is already there."})
check("New Folder, then a file moved into it", (bridge.files_new("sloth-files", F, "app/old", folder=True), bridge.files_move("sloth-files", F, "app/new.yml", "app/old/new.yml")),
      ({"ok": True, "path": "app/old"}, {"ok": True, "path": "app/old/new.yml"}))
check("a move never leaves the task's folder", bridge.files_move("sloth-files", F, "app/old", "../old"), {"error": "Name the folder with a path inside this folder, like app/settings.yml."})
check("Delete moves it to the backups", (bridge.files_delete("sloth-files", F, "app/old")["path"], (W / "app/old").exists(), any((D / "backups/sloth-files/deleted").rglob("new.yml"))), ("app/old", False, True))
(F / "reports").mkdir()
(F / "reports" / "summary.md").write_bytes(b"# Summary\nAll six cases pass.\n")
check("a report a note links to is read from the task's notes folder, by a short or a full path",
      [bridge.doc_read("sloth-files", F, p).get("text") for p in ("reports/summary.md", (F / "reports/summary.md").as_uri())], ["# Summary\nAll six cases pass.\n"] * 2)
check("a report the team wrote takes suggestions, by a short or a full path",
      [bridge.doc_read("sloth-files", F, p).get("report") for p in ("reports/summary.md", (F / "reports/summary.md").as_uri())], [True, True])
check("a linked file of the folder the team works in is found too, and takes no suggestions",
      (lambda r: (r.get("text"), r.get("report")))(bridge.doc_read("sloth-files", F, "app/a.txt")), ("one\ntwo\n", False))
AWAY, NEAR = D / "away" / "output.txt", D / "away" / "other.txt"
AWAY.parent.mkdir()
for f in (AWAY, NEAR):
    f.write_text("3 passed\n")
ROWS = (F / "progress.jsonl").read_text() if (F / "progress.jsonl").exists() else None
with open(F / "progress.jsonl", "a") as f:
    f.write(json.dumps({"at": "2026-12-28T10:00:00Z", "agent": "chat1/b1", "parent": "chat1", "state": "done", "job": {"output": AWAY.as_posix()}}) + "\n")
check("the output of a background job opens wherever it is, and nothing beside it does",
      (bridge.doc_read("sloth-files", F, AWAY.as_posix()).get("text"), "outside" in bridge.doc_read("sloth-files", F, NEAR.as_posix()).get("error", "")), ("3 passed\n", True))
(F / "progress.jsonl").unlink() if ROWS is None else (F / "progress.jsonl").write_text(ROWS)
READ = bridge.dropped_read("sloth-files", F, NEAR.as_posix(), raw=True)
check("a dropped file is saved where it is, its old text kept in the backups, and not over a newer one",
      (bridge.dropped_save("sloth-files", F, NEAR.as_posix(), "mine\n", READ["hash"])["ok"], NEAR.read_text(), [p.read_text() for p in (D / "backups/sloth-files/dropped").rglob("other.txt")],
       bridge.dropped_save("sloth-files", F, NEAR.as_posix(), "late\n", READ["hash"]).get("changed")), (True, "mine\n", ["3 passed\n"], True))
check("a link that leads outside both folders is refused in words", bridge.doc_read("sloth-files", F, "/etc/hostname"),
      {"error": "/etc/hostname is outside this folder, so it is not shown."})
(W / "pics").mkdir()
(W / "pics" / "logo.png").write_bytes(b"\x89PNG")
(W / "credentials").mkdir(exist_ok=True)
(W / "credentials" / "id.png").write_bytes(b"\x89PNG")
check("a picture is found in the task's folder by a short or a full path, never outside it or in a private folder",
      [bridge.media_path("sloth-files", F, p).get("path") for p in ("pics/logo.png", (W / "pics/logo.png").as_uri(), "../../etc/x.png", "credentials/id.png", "pics/none.png")],
      [bridge.slashed((W / "pics" / "logo.png").resolve())] * 2 + [None] * 3)
(F / "group.json").write_bytes(b"{}")
check("a task without a folder says so", bridge.files_list("sloth-files", F), {"error": "This task has no folder to show."})

stamp = bridge.R.files_stamp(F)
with open(F / "decisions.md", "a") as fh:
    fh.write("- 2026-11-19T11:00:00Z [chat1] point 2 checked\n")
check("a new line in decisions.md makes the window read the group again", bridge.R.files_stamp(F) != stamp, True)

shutil.rmtree(D, ignore_errors=True)
bridge.R.SET.CONFIG = D / "config.json"


SENT = [{"at": "2026-11-27T14:00:00Z", "text": "is it built?"}, {"at": "2026-11-27T14:01:00Z", "text": "explain the retry in detail"}]
REPLY = [{"at": "2026-11-27T14:00:30Z", "from": "chat1", "kind": "info", "text": "**Built**", "re": 1},
         {"at": "2026-11-27T14:03:30Z", "from": "chat1", "kind": "info", "text": "**The retry**\nReport: retry", "re": 2, "form": "detail", "report": "reports/retry.md"}]
HANDED = {"at": "2026-11-27T14:00:05Z", "from": "chat1", "kind": "info", "report": "C:\\work\\r.md",
          "text": "What happened:\n**Built**\n- one\n- two\n\n**Nothing needed.**", "files": [], "picture": {"kind": "unknown"}}
with tempfile.TemporaryDirectory() as folder:
    (Path(folder) / "inbox.jsonl").write_text(json.dumps(HANDED) + "\n", encoding="utf-8")
    handed = bridge.chat_line.shown(Path(folder), HANDED)
read_later = bridge.chat_items([HANDED], [], [], None, bridge.team_words)[0]
check("a reply handed straight to the window looks the same as when it is read from the file", handed, {k: v for k, v in read_later.items() if k != "picture"})
said = lambda notes, now: [(i["type"], i.get("unanswered"), i.get("waited"), i.get("late_at"), i.get("form")) for i in bridge.chat_items(notes, SENT, [], None, lambda b, t: b, now=now)]
check("chat_items: a line no note answers is marked with how long it waited and when it is late; an answered one is not",
      said(REPLY[:1], "2026-11-27T14:04:00Z"), [("you", None, None, None, None), ("note", None, None, None, None), ("you", True, 180, "2026-11-27T14:01:30Z", None)])
check("chat_items: once its note comes, nothing is marked, and the note passes its form on",
      said(REPLY, "2026-11-27T14:04:00Z"), [("you", None, None, None, None), ("note", None, None, None, None), ("you", None, None, None, None), ("note", None, None, None, "detail")])
check("chat_items: with no time given (a task not started with ai_sloth) no line is marked", said([], None)[1][1:4], (None, None, None))
check("chat_items: a note that answers message N carries N and the user's words for its reply bar; right after that message, the words are left out",
      [(i.get("re"), i.get("asked")) for i in bridge.chat_items([{**REPLY[1], "asked": SENT[0]["text"], "re": 1}, {**REPLY[0], "asked": SENT[0]["text"]}], SENT, [], None, lambda b, t: b)
       if i["type"] == "note"], [(1, None), (1, "is it built?")])
UPDATES = [{"at": "2026-11-27T14:01:10Z", "agent": "builder/retry", "working_on": "Writing the test", "from_message": "u2"},
           {"at": "2026-11-27T14:01:20Z", "agent": "builder", "working_on": "No message behind it", "from_message": None}]
ITEMS = bridge.chat_items(REPLY[:1] + [{**REPLY[0], "at": "2026-11-27T14:00:40Z", "re": None, "mermaid": "flowchart LR\n  a --> b"}], SENT, [], None,
                          lambda b, t: b, now="2026-11-27T14:04:00Z", updates=UPDATES)
check("chat_items: every message carries its id (u, n, p); a progress row that answers a message is a status line; a diagram note keeps its Mermaid",
      [(i["type"], i.get("msg"), i.get("unanswered"), i.get("text") if i["type"] == "status" else i.get("mermaid")) for i in ITEMS],
      [("you", "u1", None, None), ("note", "n1", None, None), ("note", "n2", None, "flowchart LR\n  a --> b"), ("you", "u2", None, None), ("status", "p1", None, "Writing the test")])
W = D / "sloth-w"
W.mkdir(parents=True)
(W / "group.json").write_text(json.dumps({"front": "ai_sloth", "cwd": {"coordinator": "/work/w"}}))
(W / "talk-sent.jsonl").write_text(json.dumps({"at": "2026-11-24T10:00:00Z", "text": "what is left?"}) + "\n")
(W / "progress.jsonl").write_text(json.dumps({"at": "2026-11-24T10:00:05Z", "agent": "chat1", "working_on": "BUILD Point 2 (job links)"}) + "\n")
check("a session's terminal words and its board rows never join the chat: only the user's line shows", [i["type"] for i in bridge.state("sloth-w", W)["items"]], ["you"])

P = D / "sloth-p"
P.mkdir()
(P / "group.json").write_text(json.dumps({"front": "ai_sloth", "cwd": {"coordinator": str(D)}}))
(P / "permissions").mkdir()
for pid, at, desc in (("p1-chat1", bridge.R.now(), "Run the tests"), ("p2-chat1", "2026-11-01T10:00:00Z", ""), ("p3-chat2", bridge.R.now(), "")):
    (P / "permissions" / f"{pid}.json").write_text(json.dumps({"id": pid, "role": pid.split("-")[1], "tool": "Bash", "what": "npm test", "description": desc, "at": at, "wait": 45}))
shown = bridge.state("sloth-p", P)
check("permission cards: the window gets each one, waiting while its hook waits, timed out once its hook is long gone",
      [(x["id"], x["role"], x["what"], x["state"]) for x in shown["perms"]],
      [("p2-chat1", "chat1", "npm test", "timeout"), ("p1-chat1", "chat1", "npm test", "waiting"), ("p3-chat2", "chat2", "npm test", "waiting")])
check("permission cards: each has its place in the chat, by time", [i.get("id") for i in shown["items"] if i["type"] == "permission"], ["p2-chat1", "p1-chat1", "p3-chat2"])
check("permission cards: an answer is Allow or Deny only", bridge.permission_answer("sloth-p", P, "p1-chat1", "always")["ok"], False)
check("permission cards: Allow is recorded once, for the hook to read",
      (bridge.permission_answer("sloth-p", P, "p1-chat1", "allow"), bridge.permission_answer("sloth-p", P, "p1-chat1", "deny")["ok"],
       [(r["id"], r["choice"]) for r in bridge.R.jsonl(P / "permission-answers.jsonl")]),
      ({"ok": True, "status": "Allowed: the chat1's Bash."}, False, [("p1-chat1", "allow")]))
check("permission cards: Deny, and a card whose hook stopped waiting takes no answer",
      (bridge.permission_answer("sloth-p", P, "p3-chat2", "deny")["status"], bridge.permission_answer("sloth-p", P, "p2-chat1", "allow")["ok"],
       [x["state"] for x in bridge.state("sloth-p", P)["perms"]]),
      ("Denied: the chat2's Bash.", False, ["timeout", "allowed", "denied"]))
check("permission cards: the hook's answer to Claude Code", (bridge.C.permission_output("allow"), bridge.C.permission_output("deny")["hookSpecificOutput"]["decision"]["behavior"]),
      ({"hookSpecificOutput": {"hookEventName": "PermissionRequest", "decision": {"behavior": "allow"}}}, "deny"))

SR = D / "scm" / "repo"
SR.mkdir(parents=True)
sgit = lambda *a: subprocess.run(["git", "-C", bridge.slashed(SR), "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "-c", "tag.gpgsign=false", *a],
                                 check=True, capture_output=True, text=True).stdout.strip()
sgit("init", "-q", "-b", "main")
for name, text in {"keep.txt": "k\n", "mod.txt": "one\n", "old.txt": "old\n", "gone.txt": "bye\n", "staged.txt": "s1\n", "a.txt": "alpha\nbeta\ngamma\n"}.items():
    (SR / name).write_text(text, newline="\n")
(SR / "bin.dat").write_bytes(b"\0\1")
sgit("add", ".")
sgit("commit", "-q", "-m", "start")
ROOT_C = sgit("rev-parse", "HEAD")
sgit("checkout", "-q", "-b", "feature")
(SR / "side.txt").write_bytes(b"side\n")
sgit("add", ".")
sgit("commit", "-q", "-m", "side")
sgit("checkout", "-q", "main")
(SR / "keep.txt").write_bytes(b"k\nmore\n")
sgit("mv", "a.txt", "b.txt")
sgit("commit", "-q", "-am", "main work")
WORK = sgit("rev-parse", "HEAD")
sgit("merge", "-q", "--no-ff", "-m", "merge feature", "feature")
sgit("tag", "v1")
MERGE = sgit("rev-parse", "HEAD")
(SR / "staged.txt").write_bytes(b"s1\ns2\n")
sgit("add", "staged.txt")
(SR / "staged.txt").write_bytes(b"s1\ns2\ns3\n")
(SR / "mod.txt").write_bytes(b"one\ntwo\n")
(SR / "new.txt").write_bytes(b"new\n")
(SR / "deploy.pem").write_bytes(b"not a real key\n")
sgit("mv", "old.txt", "renamed.txt")
(SR / "gone.txt").unlink()
SG = D / "sloth-scm"
SG.mkdir()
(SG / "group.json").write_text(json.dumps({"roles": ["coordinator"], "cwd": {"coordinator": bridge.slashed(SR)}}))
check("scm: no upstream, nothing ahead or behind", [bridge.scm("g", SG)["repos"][0][k] for k in ("ahead", "behind")], [0, 0])
sgit("branch", "-q", "-u", "feature")
check("scm: the branch, the main checkout of a worktree, the commits ahead of its upstream, the staged files (a rename with its old name) and the changes on disk (a file staged and changed again in both); a key file is listed too",
      bridge.call("g", SG, "scm", {}),
      {"repos": [{"repo": bridge.slashed(SR), "name": "repo", "branch": "main", "detached": False, "upstream": "feature", "state": "", "message": "", "worktree": False, "main": "", "ahead": 2, "behind": 0,
                  "staged": [{"path": "renamed.txt", "letter": "R", "from": "old.txt"}, {"path": "staged.txt", "letter": "M"}],
                  "files": [{"path": "gone.txt", "letter": "D"}, {"path": "mod.txt", "letter": "M"}, {"path": "staged.txt", "letter": "M"}, {"path": "deploy.pem", "letter": "U"}, {"path": "new.txt", "letter": "U"}]}],
       "touched": max(bridge.system.changed_at(p.lstat()) for p in [SR, *(SR / n for n in ("renamed.txt", "staged.txt", "mod.txt", "deploy.pem", "new.txt"))])})
sgit("branch", "-q", "--unset-upstream")
with portable.unreadable(SR):
    check("scm: a repository git cannot read is an error, not a repository left out", bridge.scm("g", SG), {"error": "git cannot read repo."})
TWO = D / "scm-two"
for name in ("good", "bad"):
    subprocess.run(["git", "init", "-q", str(TWO / name)], check=True)
(TWO / "good" / "x.txt").write_bytes(b"x\n")
TG = D / "sloth-scm-two"
TG.mkdir()
(TG / "group.json").write_text(json.dumps({"roles": ["coordinator"], "cwd": {"coordinator": str(TWO)}}))
with portable.unreadable(TWO / "bad"):
    two = bridge.call("g", TG, "scm", {})["repos"]
    check("scm: one repository git cannot read is its own row with the error; the others still show",
          [(r["name"], r.get("error"), [f["path"] for f in r["files"]]) for r in two], [("bad", "git cannot read bad.", []), ("good", None, ["x.txt"])])
for inner in ("throwaway/front", "credentials/hidden", ".cache/hidden", "good/sub"):
    subprocess.run(["git", "init", "-q", str(TWO / inner)], check=True)
check("scm: a repository one folder down shows; credentials, hidden folders and folders inside a repository are not searched; Publish still looks one level only",
      ([r["name"] for r in bridge.call("g", TG, "scm", {})["repos"]], [p.name for p in bridge.R.repositories(TWO)]), (["bad", "good", "front"], ["bad", "good"]))
check("commit_files: against the first parent (a merge shows what it brought in; a rename names its old file)",
      [bridge.SCM.commit_files(bridge.slashed(SR), c)["files"] for c in (MERGE, WORK[:7])],
      [[{"path": "side.txt", "letter": "A"}], [{"path": "b.txt", "letter": "R", "from": "a.txt"}, {"path": "keep.txt", "letter": "M"}]])
check("commit_files: a first commit against nothing",
      [f["letter"] + " " + f["path"] for f in bridge.SCM.commit_files(bridge.slashed(SR), ROOT_C)["files"]],
      ["A a.txt", "A bin.dat", "A gone.txt", "A keep.txt", "A mod.txt", "A old.txt", "A staged.txt"])
check("commit_files: only a 4 to 40 digit hash of a commit there",
      [bridge.SCM.commit_files(bridge.slashed(SR), c) for c in ("HEAD", "abc", "--all", "deadbeef")], [{"error": "not a commit of this repository"}] * 4)
sides = lambda r: (r["before"], r["after"], r["add"], r["rem"], r["binary"])
check("diff: HEAD against the disk, as before, now with the whole file on each side",
      sides(bridge.diff("g", SG, bridge.slashed(SR), "staged.txt")), ("s1\n", "s1\ns2\ns3\n", 2, 0, False))
check("diff: staged is HEAD against the index", sides(bridge.diff("g", SG, bridge.slashed(SR), "staged.txt", stage="staged")), ("s1\n", "s1\ns2\n", 1, 0, False))
check("diff: changes is the index against the disk", sides(bridge.diff("g", SG, bridge.slashed(SR), "staged.txt", stage="changes")), ("s1\ns2\n", "s1\ns2\ns3\n", 1, 0, False))
check("diff: an untracked file against nothing; a deleted one against nothing after",
      [sides(bridge.diff("g", SG, bridge.slashed(SR), "new.txt", "U", stage="changes")), sides(bridge.diff("g", SG, bridge.slashed(SR), "gone.txt", "D", stage="changes"))],
      [("", "new\n", 1, 0, False), ("bye\n", "", 0, 1, False)])
check("diff: a staged rename's new name against HEAD", sides(bridge.diff("g", SG, bridge.slashed(SR), "renamed.txt", "R", stage="staged")), ("", "old\n", 1, 0, False))
check("diff: a staged rename given its old name compares HEAD's old file, so nothing shows as new",
      sides(bridge.diff("g", SG, bridge.slashed(SR), "renamed.txt", "R", stage="staged", old="old.txt")),
      ("old\n", "old\n", 0, 0, False))
check("diff: a rename in a commit given its old name compares the old file",
      sides(bridge.diff("g", SG, bridge.slashed(SR), "b.txt", "R", commit=WORK, old="a.txt")),
      ("alpha\nbeta\ngamma\n", "alpha\nbeta\ngamma\n", 0, 0, False))
check("diff: a commit against its first parent; a first commit against nothing",
      [sides(bridge.diff("g", SG, bridge.slashed(SR), "keep.txt", commit=WORK)), sides(bridge.diff("g", SG, bridge.slashed(SR), "mod.txt", "A", commit=ROOT_C))],
      [("k\n", "k\nmore\n", 1, 0, False), ("", "one\n", 1, 0, False)])
TREE = subprocess.run(["git", "-C", str(SR), "rev-parse", f"{WORK}^{{tree}}"], check=True, capture_output=True, text=True).stdout.strip()
check("diff: a commit card's tree against its parent, or against nothing for a first commit, never the working folder",
      [sides(bridge.diff("g", SG, bridge.slashed(SR), "keep.txt", commit=TREE, parent=on)) for on in (ROOT_C, "")], [("k\n", "k\nmore\n", 1, 0, False), ("", "k\nmore\n", 2, 0, False)])
check("diff: a tree or a parent that is not there, or is another kind, is refused",
      [bridge.diff("g", SG, bridge.slashed(SR), "keep.txt", commit=tree, parent=on) for tree, on in ((ROOT_C, ""), ("a" * 40, ""), (TREE, "b" * 40), (TREE, "--all"))],
      [{"error": "not a commit of this repository"}] * 4)
check("diff: a binary file gives no text on either side",sides(bridge.diff("g", SG, bridge.slashed(SR), "bin.dat", "A", commit=ROOT_C)), ("", "", 0, 0, True))
check("diff: the old fields are all still there", sorted(bridge.diff("g", SG, bridge.slashed(SR), "mod.txt")),
      ["add", "after", "before", "binary", "left", "one", "rem", "right"])
check("diff: what is not a part, a commit, or a file the page shows is refused",
      [bridge.diff("g", SG, bridge.slashed(SR), "mod.txt", stage="all"), bridge.diff("g", SG, bridge.slashed(SR), "mod.txt", commit="HEAD~1"),
       "error" in bridge.diff("g", SG, bridge.slashed(SR), "deploy.pem", "U", stage="changes")],
      [{"error": "not a part of the Source Control view this window knows"}, {"error": "not a commit of this repository"}, False])
check("search and replace reach the task's folder through the bridge",
      (bridge.call("g", SG, "search", {"query": "s3"})["results"], bridge.call("g", SG, "replace", {"path": "mod.txt", "query": "two", "replacement": "2"}),
       (SR / "mod.txt").read_text(), bridge.call("g", SG, "search", {"query": "x", "include": ".git"})["count"]),
      ([{"path": "staged.txt", "matches": [{"line": 3, "text": "s3", "start": 0, "ranges": [[0, 2]]}]}], {"ok": True, "path": "mod.txt", "count": 1}, "one\n2\n", 0))

os.environ.update(GIT_AUTHOR_NAME="t", GIT_AUTHOR_EMAIL="t@example.com", GIT_COMMITTER_NAME="t", GIT_COMMITTER_EMAIL="t@example.com",
                  GIT_CONFIG_COUNT="1", GIT_CONFIG_KEY_0="commit.gpgsign", GIT_CONFIG_VALUE_0="false")
GO = D / "gitops"
BARE, MINE, OTHER = GO / "remote.git", GO / "mine", GO / "other"
ggit = lambda repo, *a: subprocess.run(["git", "-C", str(repo), *a], check=True, capture_output=True, text=True).stdout.strip()
GO.mkdir()
ggit(GO, "init", "-q", "--bare", "-b", "main", str(BARE))
ggit(GO, "clone", "-q", str(BARE), str(MINE))
(MINE / "a.txt").write_bytes(b"a\n")
ggit(MINE, "add", ".")
ggit(MINE, "commit", "-q", "-m", "start")
ggit(MINE, "push", "-q", "-u", "origin", "main")
ggit(GO, "clone", "-q", str(BARE), str(OTHER))
GG = D / "sloth-gitops"
GG.mkdir()
(GG / "group.json").write_text(json.dumps({"roles": ["coordinator"], "cwd": {"coordinator": str(MINE)}}))
act = lambda cmd, **a: bridge.call("g", GG, cmd, {"repo": str(MINE), **a})


def other_commits(subject, branch="main"):
    ggit(OTHER, "fetch", "-q")
    ggit(OTHER, "checkout", "-q", "--detach", "origin/main")
    (OTHER / f"{subject}.txt").write_text(subject)
    ggit(OTHER, "add", ".")
    ggit(OTHER, "commit", "-q", "-m", subject)
    ggit(OTHER, "push", "-q", "origin", f"HEAD:refs/heads/{branch}")


check("git actions: only a repository of the task", bridge.call("g", GG, "scm_pull", {"repo": str(OTHER)}), {"error": "not one of this group's repositories"})
check("commit: an empty message and nothing changed are refused with a reason",
      [act("scm_commit", message=" ")["status"], act("scm_commit", message="nothing")["status"]],
      ["Not committed: write a message first.", "Not committed: nothing has changed."])
(MINE / "b.txt").write_bytes(b"b\n")
(MINE / "a.txt").write_bytes(b"a2\n")
(MINE / "deploy.pem").write_bytes(b"not a real key\n")
check("commit: every change the view shows, with the message; a key-like file only after the user's yes",
      (act("scm_commit", message="add b")["need"], act("scm_commit", message="add b", force=True), ggit(MINE, "log", "-1", "--format=%s"), ggit(MINE, "status", "--porcelain")),
      ("force", {"ok": True, "status": "mine: committed."}, "add b", ""))
check("push: to the branch's upstream, git's last line as the status", (act("scm_push")["status"].startswith("mine: pushed. "), ggit(BARE, "log", "-1", "--format=%s", "main")), (True, "add b"))
other_commits("from-other")
ggit(OTHER, "push", "-q", "origin", "HEAD:refs/heads/gone")
check("fetch: the remote's new commit arrives, nothing is merged", (act("scm_fetch")["ok"], ggit(MINE, "rev-list", "--count", "HEAD..origin/main")), (True, "1"))
ggit(OTHER, "push", "-q", "origin", "--delete", "gone")
check("fetch with prune and from every remote: a branch deleted on the remote goes", (act("scm_fetch", prune=True, every=True)["ok"], ggit(MINE, "branch", "-r", "--list", "origin/main", "origin/gone")),
      (True, "origin/main"))
check("pull is a plain git pull, here a fast-forward; an unknown way is refused", (act("scm_pull")["ok"], ggit(MINE, "log", "-1", "--format=%s"), act("scm_pull", how="octopus")),
      (True, "from-other", {"error": "not a way of pulling this window knows"}))
other_commits("other-2")
(MINE / "a.txt").write_bytes(b"a3\n")
act("scm_commit", message="mine-2")
rejected = act("scm_push")
check("push the remote refuses for its new commits: it fails with git's own message and offers nothing", (rejected["ok"], "need" in rejected, "rejected" in rejected["said"]), (False, False, True))
check("pull with rebase puts this branch's commit on top; the push then goes",
      (act("scm_pull", how="rebase")["ok"], ggit(MINE, "log", "-3", "--format=%s").split("\n"), act("scm_push")["ok"]), (True, ["mine-2", "other-2", "from-other"], True))
ggit(MINE, "commit", "-q", "--amend", "-m", "mine-2 again")
check("force push: refused on main without the second yes; --force-with-lease with it",
      ("need" in act("scm_push"), act("scm_push", force=True), act("scm_push", force=True, main_ok=True)["status"].startswith("mine: force pushed."), ggit(BARE, "log", "-1", "--format=%s", "main")),
      (False, {"ok": False, "need": "main", "status": "Not pushed: force pushing main needs your second yes."}, True, "mine-2 again"))
other_commits("other-3")
check("force with lease: a remote commit this clone never fetched is not overwritten",
      (act("scm_push", force=True, main_ok=True)["ok"], ggit(BARE, "log", "-1", "--format=%s", "main")), (False, "other-3"))
act("scm_fetch")
act("scm_pull", how="rebase")
check("create branch: a name git refuses is refused; a good one is made and checked out, keeping the changes",
      ([act("scm_checkout", new=n)["status"] for n in ("-x", "a..b", " ")], act("scm_checkout", new="feature/x"), ggit(MINE, "branch", "--show-current")),
      (["Not made: '-x' cannot be a branch name.", "Not made: 'a..b' cannot be a branch name.", "Not made: '' cannot be a branch name."], {"ok": True, "status": "mine: made feature/x."}, "feature/x"))
new_push = act("scm_push")
check("push a new branch: git push fails with git's words and offers Publish, naming the branch and the remotes; an unknown remote is refused; publish sets its upstream",
      ([new_push[k] for k in ("ok", "need", "branch", "remotes")], "has no upstream branch" in new_push["said"], act("scm_push", remote="nowhere")["status"], act("scm_push", remote="origin")["ok"], ggit(MINE, "rev-parse", "--abbrev-ref", "@{upstream}")),
      ([False, "publish", "feature/x", ["origin"]], True, "Not pushed: mine has no remote named nowhere.", True, "origin/feature/x"))
other_commits("side", "side")
act("scm_fetch")
check("branches: the one checked out, local ones then remote ones, no origin/HEAD",
      act("scm_branches"), {"current": "feature/x", "branches": [{"name": "feature/x", "remote": False}, {"name": "main", "remote": False},
                                                                {"name": "origin/feature/x", "remote": True}, {"name": "origin/main", "remote": True}, {"name": "origin/side", "remote": True}], "tags": []})
(MINE / "a.txt").write_bytes(b"wip\n")
check("checkout: an unknown branch is refused; over changes git can carry, git checks out and the changes stay",
      (act("scm_checkout", branch="--orphan"), act("scm_checkout", branch="main")["ok"], (MINE / "a.txt").read_text(), act("scm_checkout", branch="feature/x")["ok"]),
      ({"ok": False, "status": "Not checked out: the repository has no such branch."}, True, "wip\n", True))
check("stash with a message; listed by hash, newest first", (act("scm_stash", message="wip")["ok"], [s["subject"] for s in act("scm_stashes")["stashes"]]), (True, ["On feature/x: wip"]))
check("checkout of a remote branch makes a local branch that tracks it",
      (act("scm_checkout", branch="origin/side")["status"], ggit(MINE, "rev-parse", "--abbrev-ref", "@{upstream}")), ("mine: checked out side.", "origin/side"))
(MINE / "u.txt").write_bytes(b"untracked\n")
check("stash: an untracked file alone is nothing to stash, unless untracked files are included",
      (act("scm_stash")["status"], act("scm_stash", untracked=True)["ok"], (MINE / "u.txt").exists()), ("mine: nothing to stash.", True, False))
first, wip = act("scm_stashes")["stashes"]
check("stash pop by hash: the files come back and the stash goes",
      (act("scm_stash_do", hash=first["hash"], action="pop")["status"].startswith("mine: popped stash@{0}."), (MINE / "u.txt").exists(), len(act("scm_stashes")["stashes"])), (True, True, 1))
check("stash apply keeps it; drop by hash removes it; a gone one and an unknown action are refused",
      (act("scm_stash_do", hash=wip["hash"], action="apply")["ok"], (MINE / "a.txt").read_text(), act("scm_stash_do", hash=wip["hash"], action="drop")["ok"],
       act("scm_stash_do", hash=wip["hash"], action="drop")["status"], act("scm_stash_do", hash=wip["hash"], action="clear")),
      (True, "wip\n", True, "That stash is gone: it was used or dropped somewhere else.", {"error": "not something this window does to a stash"}))
ggit(MINE, "remote", "add", "secret", "https://someone:tok123@127.0.0.1:9/x.git")
fail = bridge.SCM.git_act(str(MINE), "fetched", "fetch", "secret")
check("a failure: git's own words and a next step, never a login in a remote's address",
      (fail["ok"], "tok123" in json.dumps(fail), fail["next"]), (False, False, "Fix it in a terminal, then try again."))
check("a failure's next step follows what git said: a missing remote",
      bridge.SCM.git_act(str(MINE), "pushed", "push", str(GO / "none"))["next"], "Add a remote in a terminal (git remote add origin <address>), then try again.")

WB, WM, WO, SB = GO / "w.git", GO / "w", GO / "w-other", GO / "second.git"
ggit(GO, "init", "-q", "--bare", "-b", "main", str(WB))
ggit(GO, "init", "-q", "--bare", "-b", "main", str(SB))
ggit(GO, "clone", "-q", str(WB), bridge.slashed(WM))
(WM / "f.txt").write_bytes(b"1\n")
ggit(WM, "add", ".")
ggit(WM, "commit", "-q", "-m", "one")
ggit(WM, "push", "-q", "-u", "origin", "main")
ggit(GO, "clone", "-q", str(WB), str(WO))
WG = D / "sloth-gitmore"
WG.mkdir()
(WG / "group.json").write_text(json.dumps({"roles": ["coordinator"], "cwd": {"coordinator": bridge.slashed(WM)}}))
w = lambda cmd, **a: bridge.call("g", WG, cmd, {"repo": bridge.slashed(WM), **a})
log = lambda repo=WM, ref="HEAD", n=1: ggit(repo, "log", f"-{n}", "--format=%s", ref).split("\n")
names = lambda ref="HEAD": sorted(ggit(WM, "show", "--name-only", "--format=", ref).split("\n"))
view = lambda: bridge.scm("g", WG)["repos"][0]


def write(repo, name, text):
    (repo / name).write_text(text, newline="\n")


def other_pushes(name):
    ggit(WO, "pull", "-q", "--rebase")
    write(WO, name, name)
    ggit(WO, "add", ".")
    ggit(WO, "commit", "-q", "-m", name)
    ggit(WO, "push", "-q")


write(WM, "f.txt", "2\n")
write(WM, "g.txt", "g\n")
w("scm_stage", paths=["g.txt"])
check("Commit Staged: only the index, the other change stays; with nothing staged it is refused",
      (w("scm_commit", message="g only", only="staged")["ok"], names(), ggit(WM, "status", "--porcelain"), w("scm_commit", message="x", only="staged")["status"]),
      (True, ["g.txt"], "M f.txt", "Not committed: nothing is staged."))
write(WM, "h.txt", "h\n")
w("scm_stage", paths=["h.txt"])
check("Commit All: what is staged and every other change; an unknown way is refused",
      (w("scm_commit", message="all", only="all")["ok"], names(), ggit(WM, "status", "--porcelain"), w("scm_commit", message="x", only="some")),
      (True, ["f.txt", "h.txt"], "", {"error": "not a way of committing this window knows"}))
write(WM, "i.txt", "i\n")
check("Commit (Amend) with no message keeps the last one; Commit All (Amend) takes the new message and the changes, no new commit",
      (w("scm_commit", amend=True)["ok"], log(), w("scm_commit", message="all, amended", only="all", amend=True)["ok"], log(), names(), ggit(WM, "rev-list", "--count", "HEAD")),
      (True, ["all"], True, ["all, amended"], ["f.txt", "h.txt", "i.txt"], "3"))
write(WM, "j.txt", "j\n")
check("Commit (Signed Off) adds the trailer", (w("scm_commit", message="signed", signoff=True)["ok"], ggit(WM, "log", "-1", "--format=%(trailers:key=Signed-off-by,valueonly)")), (True, "t <t@example.com>"))
undone = w("scm_undo_commit")
check("Undo Last Commit: the commit's changes back in Staged Changes, its message back for the input",
      (undone["ok"], undone["message"].split("\n")[0], log(), [f["path"] for f in view()["staged"]]), (True, "signed", ["all, amended"], ["j.txt"]))
w("scm_commit", message="j")
write(WM, "deploy.pem", "k\n")
write(WM, "k.txt", "k\n")
refused = w("scm_commit", message="with a key", only="all")
check("Commit refuses a file that looks like it holds a key and commits nothing; with the user's yes (force) it goes through",
      (refused["ok"], refused["need"], refused["status"], ggit(WM, "rev-list", "--count", "HEAD"),
       w("scm_commit", message="with a key", only="all", force=True)["ok"], names()),
      (False, "force", "This file looks like it holds a key: deploy.pem", "4", True, ["deploy.pem", "k.txt"]))
w("scm_undo_commit")
ggit(WM, "rm", "-q", "-f", "--", "deploy.pem", "k.txt")
other_pushes("o1.txt")
diverged = w("scm_sync")
check("Sync is a plain git pull, then push: branches that went apart fail with git's own words, nothing pushed",
      (diverged["ok"], "divergent" in diverged["said"], log(WB, "main")), (False, True, ["o1.txt"]))
check("Sync (Rebase): this branch's commits land on top of the remote's, in a line; nothing left ahead or behind",
      (w("scm_sync", rebase=True)["ok"], log(WB, "main", 4), [view()[k] for k in ("ahead", "behind")]), (True, ["j", "all, amended", "g only", "o1.txt"], [0, 0]))
write(WM, "k.txt", "k\n")
w("scm_commit", message="k")
check("Sync with only commits to push pushes them", (w("scm_sync")["ok"], log(WB, "main")), (True, ["k"]))
ggit(WM, "remote", "add", "second", str(SB))
check("Push to: the remote named; the branch keeps tracking its upstream", (w("scm_push", remote="second")["ok"], log(SB, "main"), view()["upstream"]), (True, ["k"], "origin/main"))
ggit(WO, "pull", "-q", "--rebase")
ggit(WO, "checkout", "-q", "-b", "feat")
write(WO, "feat.txt", "feat\n")
ggit(WO, "add", ".")
ggit(WO, "commit", "-q", "-m", "feat-1")
ggit(WO, "push", "-q", "-u", "origin", "feat")
ggit(WO, "checkout", "-q", "main")
w("scm_fetch")
check("Pull from: a branch of a remote; an unknown branch or an option is refused",
      (w("scm_pull", remote="origin", branch="nope")["status"], w("scm_pull", remote="origin", branch="--all")["status"], w("scm_pull", remote="origin", branch="feat")["ok"], log()),
      ("Not pulled: that remote has no such branch.", "Not pulled: that remote has no such branch.", True, ["feat-1"]))
w("scm_checkout", branch="main")
check("Create Tag: lightweight without a message, annotated with one; a name git refuses is refused",
      (w("scm_tag", name="v1")["ok"], w("scm_tag", name="v2", message="second")["ok"], ggit(WM, "cat-file", "-t", "v1"), ggit(WM, "cat-file", "-t", "v2"), w("scm_tag", name="a..b")["status"]),
      (True, True, "commit", "tag", "Not tagged: 'a..b' cannot be a tag name."))
check("Create Branch From: from a tag; a start that is no branch or tag is refused",
      (w("scm_checkout", new="topic", start="nope")["status"], w("scm_checkout", new="topic", start="v1")["ok"], view()["branch"]),
      ("Not made: the repository has no such branch or tag.", True, "topic"))
check("Rename Branch: the branch checked out; a name git refuses is refused",
      (w("scm_rename_branch", new="-x")["status"], w("scm_rename_branch", new="topic2")["ok"], view()["branch"]), ("Not renamed: '-x' cannot be a branch name.", True, "topic2"))
write(WM, "t.txt", "t\n")
w("scm_commit", message="t")
w("scm_checkout", branch="main")
check("Merge: the branch picked comes in; an unknown one is refused", (w("scm_merge", ref="nope")["status"], w("scm_merge", ref="topic2")["ok"], log()),
      ("Not merged: the repository has no such branch or tag.", True, ["t"]))
w("scm_checkout", new="later", start="v1")
write(WM, "l.txt", "l\n")
w("scm_commit", message="l")
check("Rebase Branch: the branch checked out goes on top of the one picked", (w("scm_rebase", ref="main")["ok"], log(n=2)), (True, ["l", "t"]))
w("scm_checkout", branch="main")
not_merged = w("scm_delete_branch", name="later")
check("Delete Branch: never the one checked out; one not fully merged asks for force, then goes; a merged one goes at once",
      (w("scm_delete_branch", name="main")["status"], not_merged["ok"], not_merged.get("need"), "later" in ggit(WM, "branch"),
       w("scm_delete_branch", name="later", force=True)["ok"], w("scm_delete_branch", name="topic2")["ok"], ggit(WM, "branch", "--format=%(refname:short)")),
      ("Not deleted: pick a local branch that is not checked out.", False, "force", True, True, True, "main"))
check("Delete Remote Branch: gone on the remote; a name that is no remote branch is refused",
      (w("scm_delete_remote_branch", name="main")["status"], w("scm_delete_remote_branch", name="origin/feat")["ok"], ggit(WB, "branch", "--list", "feat")),
      ("Not deleted: the repository has no such remote branch.", True, ""))
check("Add Remote and Remove Remote; an odd name or address is refused, and an unknown remote",
      (w("scm_remote_add", name="third", url=str(SB))["ok"], w("scm_remote_add", name="-x", url=str(SB))["ok"], w("scm_remote_add", name="x", url="--upload-pack=x")["ok"],
       w("scm_remote_add", name="x", url="a b")["ok"], w("scm_remote_remove", name="third")["ok"], w("scm_remotes")["remotes"], w("scm_remote_remove", name="third")["ok"]),
      (True, False, False, False, True, ["origin", "second"], False))
check("Push Tags, then Delete Remote Tag and Delete Tag; a tag that is not there is refused",
      (w("scm_push_tags")["ok"], ggit(WB, "tag"), w("scm_tag_delete", name="v2", remote="origin")["ok"], ggit(WB, "tag"), w("scm_tag_delete", name="v2")["ok"],
       w("scm_tag_delete", name="v2")["status"], w("scm_tag_delete", name="v1", remote="nowhere")["ok"], w("scm_branches")["tags"]),
      (True, "v1\nv2", True, "v1", True, "Not deleted: the repository has no such tag.", False, ["v1"]))
check("Checkout to a tag: detached at it", (w("scm_checkout", branch="v1")["ok"], view()["detached"], w("scm_checkout", branch="main")["ok"]), (True, True, True))
write(WM, "f.txt", "s1\n")
write(WM, "s.txt", "staged\n")
w("scm_stage", paths=["s.txt"])
check("Stash Staged: only the index goes; the other change stays", (w("scm_stash", staged=True, message="only staged")["ok"], (WM / "s.txt").exists(), ggit(WM, "status", "--porcelain")),
      (True, False, "M f.txt"))
check("Stash Staged with nothing staged is refused; Stash takes the rest", (w("scm_stash", staged=True)["status"], w("scm_stash", message="rest")["ok"],
      [s["subject"] for s in w("scm_stashes")["stashes"]]), ("w: nothing staged to stash.", True, ["On main: rest", "On main: only staged"]))
latest = lambda: w("scm_stashes")["stashes"][0]
stash_files = bridge.SCM.commit_files(bridge.slashed(WM), latest()["hash"])["files"]
check("View Stash: the files a stash changed, each with its diff", (stash_files, bridge.diff("g", WG, bridge.slashed(WM), "f.txt", commit=latest()["hash"])["after"]), ([{"path": "f.txt", "letter": "M"}], "s1\n"))
check("Apply Latest Stash keeps it", (w("scm_stash_do", hash=latest()["hash"], action="apply")["ok"], (WM / "f.txt").read_text(), len(w("scm_stashes")["stashes"])), (True, "s1\n", 2))
w("scm_discard", paths=["f.txt"])
check("Pop Latest Stash applies it and drops it", (w("scm_stash_do", hash=latest()["hash"], action="pop")["ok"], (WM / "f.txt").read_text(), len(w("scm_stashes")["stashes"])), (True, "s1\n", 1))
w("scm_discard", paths=["f.txt"])
check("Drop All Stashes", (w("scm_stash_clear")["ok"], w("scm_stashes")["stashes"]), (True, []))
write(WM, "f.txt", "with loose\n")
write(WM, "loose.txt", "loose\n")
w("scm_stash", untracked=True)
held = w("scm_stash_files", hash=latest()["hash"])["files"]
check("View Stash of one made with Include Untracked: its untracked files too, as U, each diff read from the commit named",
      ([(f["letter"], f["path"]) for f in held], bridge.diff("g", WG, bridge.slashed(WM), "loose.txt", "U", commit=held[1]["commit"])["after"], w("scm_stash_files", hash="0" * 40)["ok"]),
      ([("M", "f.txt"), ("U", "loose.txt")], "loose\n", False))
w("scm_stash_clear")
here = ggit(WM, "rev-parse", "HEAD~1")
check("Checkout to (Detached): a commit by its short hash, then a branch as it is; an unknown name or an option is refused",
      (w("scm_checkout", branch=here[:8], detached=True)["ok"], ggit(WM, "rev-parse", "HEAD"), view()["detached"], w("scm_checkout", branch="main", detached=True)["ok"],
       ggit(WM, "rev-parse", "HEAD") == ggit(WM, "rev-parse", "main"), w("scm_checkout", branch="nope", detached=True)["status"], w("scm_checkout", branch="--orphan=x", detached=True)["ok"],
       w("scm_checkout", branch="main")["ok"], view()["detached"]),
      (True, here, True, True, True, "Not checked out: w has no branch, tag or commit 'nope'.", False, True, False))
WT, WT2 = GO / "w.worktrees" / "wt1", GO / "w.worktrees" / "wt2"
check("Create Worktree: a new folder on a new branch, or on a tag; a relative path, a folder that exists, or no branch is refused",
      (w("scm_worktree_add", path="rel/wt", new="x")["ok"], w("scm_worktree_add", path=bridge.slashed(WM), new="x")["ok"], w("scm_worktree_add", path=bridge.slashed(WT))["ok"],
       w("scm_worktree_add", path=bridge.slashed(WT), new="wt-branch")["ok"], w("scm_worktree_add", path=bridge.slashed(WT2), ref="v1")["ok"],
       [(x["path"], x["branch"], x["main"]) for x in w("scm_worktrees")["worktrees"]]),
      (False, False, False, True, True, [(bridge.slashed(WM), "main", True), (bridge.slashed(WT), "wt-branch", False), (bridge.slashed(WT2), "", False)]))
WTG = D / "sloth-gitmore-wt"
WTG.mkdir()
(WTG / "group.json").write_text(json.dumps({"roles": ["coordinator"], "cwd": {"coordinator": bridge.slashed(WT2)}}))
check("a worktree's repository says it is one and names its main checkout, to sit under it; the main one does not",
      ([bridge.scm("g", WTG)["repos"][0][k] for k in ("worktree", "main")], [view()[k] for k in ("worktree", "main")]), ([True, bridge.slashed(WM)], [False, ""]))
write(WT, "dirty.txt", "x\n")
dirty = w("scm_worktree_remove", path=bridge.slashed(WT))
check("Delete Worktree: one with changes asks for force, then goes; the main one is never deleted",
      (dirty.get("need"), WT.exists(), w("scm_worktree_remove", path=bridge.slashed(WT), force=True)["ok"], WT.exists(), w("scm_worktree_remove", path=bridge.slashed(WM))["ok"]),
      ("force", True, True, False, False))
OTHER_TASK = D / "sloth-other-task"
OTHER_TASK.mkdir()
(OTHER_TASK / "group.json").write_text(json.dumps({"front": "ai_sloth", "cwd": {"coordinator": bridge.slashed(WT2)}}))
check("Delete Worktree: never the folder this task works in, nor one another ai_sloth task works in; once no task works there it goes",
      (bridge.call("g", WTG, "scm_worktree_remove", {"repo": bridge.slashed(WT2), "path": bridge.slashed(WT2)})["status"], w("scm_worktree_remove", path=bridge.slashed(WT2))["status"],
       shutil.rmtree(OTHER_TASK), w("scm_worktree_remove", path=bridge.slashed(WT2))["ok"], WT2.exists()),
      (f"Not deleted: an ai_sloth task works in {bridge.slashed(WT2)}.", f"Not deleted: an ai_sloth task works in {bridge.slashed(WT2)}.", None, True, False))
# Windows allows no * in a file's name; [a] is a pattern for a as well.
LOGS, LOGS_IGNORED = ("[a].log", "\\[a\\].log\n") if bridge.system.WINDOWS else ("*.log", "\\*.log\n")
write(WM, LOGS, "x\n")
write(WM, "a.log", "x\n")
check("Add to .gitignore: the file's own name, never a pattern; a file not in Changes is refused",
      (w("scm_ignore", paths=[LOGS])["ok"], (WM / ".gitignore").read_text(), sorted(f["path"] for f in view()["files"]), w("scm_ignore", paths=["nope.txt"])["ok"]),
      (True, LOGS_IGNORED, [".gitignore", "a.log"], False))
(WM / "a.log").unlink()
w("scm_commit", message="ignore")
ggit(WM, "checkout", "-q", "-b", "clash")
write(WM, "f.txt", "clash\n")
w("scm_commit", message="clash")
ggit(WM, "checkout", "-q", "main")
write(WM, "f.txt", "main\n")
w("scm_commit", message="main side")
ggit(WM, "checkout", "-q", "clash")
w("scm_rebase", ref="main")
check("a rebase stopped for conflicts: the state and the branch it is on say so, Commit waits for the conflict, Abort Rebase ends it",
      ((view()["state"], view()["branch"], view()["detached"]), w("scm_commit", message="x")["status"], w("scm_rebase_abort")["ok"], view()["state"], w("scm_rebase_abort")["status"]),
      (("rebase", "clash", True), "Not committed: resolve the conflicts first.", True, "", "Not aborted: no rebase is in progress."))
w("scm_rebase", ref="main")
check("a stopped rebase offers the message of the commit it replays, and lists the clash as a conflict",
      (view()["message"], [(f["path"], f["letter"]) for f in view()["files"]]), ("clash", [("f.txt", "C")]))
write(WM, "f.txt", "both\n")
w("scm_stage", paths=["f.txt"])
os.environ["GIT_EDITOR"] = "false"
try:
    check("Commit continues a rebase once the conflict is staged, never opening an editor", (w("scm_commit")["status"].startswith("w: continued the rebase."), view()["state"], log(n=2)), (True, "", ["clash", "main side"]))
finally:
    del os.environ["GIT_EDITOR"]
ggit(WM, "checkout", "-q", "main")
write(WM, "f.txt", "main again\n")
w("scm_commit", message="main again")
w("scm_merge", ref="clash")
write(WM, "f.txt", "merged\n")
w("scm_stage", paths=["f.txt"])
check("a merge stopped: its message is git's MERGE_MSG without the comment lines", (view()["message"], "#" in (WM / ".git" / "MERGE_MSG").read_text()),
      ("Merge branch 'clash'", True))
check("Commit ends a merge with git's own merge message", (view()["state"], w("scm_commit")["ok"], log()[0].startswith("Merge branch 'clash'"), view()["state"]), ("merge", True, True, ""))
check("Undo Last Commit on a merge asks first, then undoes it",
      (w("scm_undo_commit").get("need"), w("scm_undo_commit", merge_ok=True)["ok"], log()), ("merge", True, ["main again"]))
FR = GO / "first"
FR.mkdir()
ggit(FR, "init", "-q", "-b", "main")
write(FR, "x.txt", "x\n")
ggit(FR, "add", ".")
ggit(FR, "commit", "-q", "-m", "first")
FG = D / "sloth-gitmore-first"
FG.mkdir()
(FG / "group.json").write_text(json.dumps({"roles": ["coordinator"], "cwd": {"coordinator": str(FR)}}))
check("Undo Last Commit on a first commit leaves no commit and the file staged; with no commit it is refused",
      (bridge.call("g", FG, "scm_undo_commit", {"repo": str(FR)})["message"], ggit(FR, "status", "--porcelain"), bridge.call("g", FG, "scm_undo_commit", {"repo": str(FR)})["status"]),
      ("first", "A  x.txt", "Not undone: there is no commit yet."))

RA = D / "rowacts" / "repo"
RA.mkdir(parents=True)
for name, text in {"one.txt": "1\n", "two.txt": "2\n", "three.txt": "3\n"}.items():
    (RA / name).write_text(text, newline="\n")
ggit(RA, "init", "-q", "-b", "main")
ggit(RA, "add", ".")
ggit(RA, "commit", "-q", "-m", "start")
RG = D / "sloth-rowacts"
RG.mkdir()
(RG / "group.json").write_text(json.dumps({"roles": ["coordinator"], "cwd": {"coordinator": bridge.slashed(RA)}}))
row = lambda cmd, **a: bridge.call("g", RG, cmd, {"repo": bridge.slashed(RA), **a})
groups = lambda: {k: [f["letter"] + " " + f["path"] for f in bridge.scm("g", RG)["repos"][0][k]] for k in ("staged", "files")}
(RA / "one.txt").write_bytes(b"1 changed\n")
(RA / "two.txt").write_bytes(b"2 changed\n")
(RA / "new.txt").write_bytes(b"new\n")
(RA / "deploy.pem").write_bytes(b"not a real key\n")
check("stage: a modified file and an untracked one move to Staged Changes; the rest stays in Changes",
      (row("scm_stage", paths=["one.txt", "new.txt"]), groups()),
      ({"ok": True, "status": "repo: staged."}, {"staged": ["A new.txt", "M one.txt"], "files": ["M two.txt", "U deploy.pem"]}))
check("stage, unstage and discard: only files of that group; a path not listed, or no list are refused",
      [row("scm_stage", paths=["nope.txt"])["status"], row("scm_unstage", paths=["two.txt"])["status"], row("scm_discard", paths="two.txt")["status"],
       row("scm_discard", paths=[])["status"], (RA / "deploy.pem").exists()],
      ["Not staged: that file is no longer in Changes.", "Not unstaged: that file is no longer in Staged Changes.",
       "Not discarded: that file is no longer in Changes.", "Not discarded: that file is no longer in Changes.", True])
BK = D / "blocks" / "repo"
BK.mkdir(parents=True)
(BK / "b.txt").write_bytes(b"".join(b"%d\n" % n for n in range(1, 11)))
ggit(BK, "init", "-q", "-b", "main")
ggit(BK, "add", ".")
ggit(BK, "commit", "-q", "-m", "start")
BG = D / "sloth-blocks"
BG.mkdir()
(BG / "group.json").write_text(json.dumps({"roles": ["coordinator"], "cwd": {"coordinator": str(BK)}}))
lines = [f"{n}\n" for n in range(1, 11)]
lines[1], lines[7] = "two!\n", "eight!\n"
del lines[4]
write(BK, "b.txt", "".join(lines) + "eleven\n")


def stage_block(path: str, change: dict) -> dict:
    return bridge.call("g", BG, "scm_stage_block", {"repo": str(BK), "path": path, "change": change})


def block(a: int, b: int, c: int, d: int, path: str = "b.txt") -> dict:
    before = (ggit(BK, "show", f":{path}") if ggit(BK, "ls-files", path) else "").splitlines()
    after = (BK / path).read_text().splitlines() if (BK / path).is_file() else []
    return stage_block(path, {**dict(zip(bridge.SCM.BLOCK_KEYS, (a, b, c, d), strict=True)),
                              "before": before[a - 1:b] if b else [], "after": after[c - 1:d] if d else []})


said = [block(2, 2, 2, 2)["ok"], block(5, 5, 4, 0)["ok"], block(10, 0, 10, 10)["ok"]]
staged, left = ggit(BK, "diff", "--cached", "-U0"), ggit(BK, "diff", "-U0")
check("Stage block stages only that block (a change, a deletion, an addition); the other block stays in Changes",
      (said, all(x in staged for x in ("+two!", "-5", "+eleven")) and "+eight!" not in staged,
       "+eight!" in left and "+two!" not in left),
      ([True, True, True], True, True))
check("Stage block refuses a block staged already, a range not a block now, a path outside the repo, an odd change",
      ["changed since this diff was shown" in block(2, 2, 2, 2).get("error", ""), block(3, 3, 3, 3)["ok"],
       stage_block("../x", {**dict.fromkeys(bridge.SCM.BLOCK_KEYS, 1), "before": [], "after": []})["ok"],
       stage_block("b.txt", {"originalStartLineNumber": True})["ok"]],
      [True, False, False, False])
(BK / "fresh.txt").write_bytes(b"one\ntwo\n")
check("Stage block on a new file git does not track yet stages that block",
      (block(0, 0, 1, 1, "fresh.txt")["ok"], ggit(BK, "show", ":fresh.txt"),
       ggit(BK, "diff", "-U0", "--", "fresh.txt").count("+two")),
      (True, "one", 1))
(BK / "c.txt").write_bytes(b"x\n}\n\nfunction a() {\n}\n")
ggit(BK, "add", "c.txt")
(BK / "c.txt").write_bytes(b"x\n}\n\nfunction b() {\n}\n\nfunction a() {\n}\n")
check("Stage block takes the block where the diff view shows it, even where git would split it differently",
      (block(2, 0, 3, 5, "c.txt")["ok"], ggit(BK, "show", ":c.txt") == (BK / "c.txt").read_text().strip()),
      (True, True))
check("unstage: back to Changes, the file on disk as it was",
      (row("scm_unstage", paths=["new.txt"]), groups(), (RA / "new.txt").read_text()),
      ({"ok": True, "status": "repo: unstaged."}, {"staged": ["M one.txt"], "files": ["M two.txt", "U deploy.pem", "U new.txt"]}, "new\n"))
check("commit with something staged commits only that; the other changes stay",
      (row("scm_commit", message="one only")["ok"], ggit(RA, "log", "-1", "--format=%s"), ggit(RA, "show", "--name-only", "--format=", "HEAD"), groups()),
      (True, "one only", "one.txt", {"staged": [], "files": ["M two.txt", "U deploy.pem", "U new.txt"]}))
(RA / "three.txt").write_bytes(b"3 changed\n")
row("scm_stage", paths=["three.txt"])
(RA / "three.txt").write_bytes(b"3 changed again\n")
check("discard a modified file: the disk goes back to the index, so a staged change stays staged",
      (row("scm_discard", paths=["two.txt", "three.txt"]), (RA / "two.txt").read_text(), (RA / "three.txt").read_text(), groups()),
      ({"ok": True, "status": "repo: discarded."}, "2\n", "3 changed\n", {"staged": ["M three.txt"], "files": ["U deploy.pem", "U new.txt"]}))
check("discard an untracked file deletes it",
      (row("scm_discard", paths=["new.txt"]), (RA / "new.txt").exists(), groups()),
      ({"ok": True, "status": "repo: discarded."}, False, {"staged": ["M three.txt"], "files": ["U deploy.pem"]}))
row("scm_unstage", paths=["three.txt"])
(RA / "two.txt").write_bytes(b"2 again\n")
check("commit with nothing staged commits every change git status lists, a key-like file after the user's yes; the user sees its diff",
      (row("scm_commit", message="everything", force=True)["ok"], sorted(ggit(RA, "show", "--name-only", "--format=", "HEAD").split("\n")), ggit(RA, "status", "--porcelain"),
       "error" in bridge.diff("g", RG, bridge.slashed(RA), "deploy.pem", "A", commit=ggit(RA, "rev-parse", "HEAD"))),
      (True, ["deploy.pem", "three.txt", "two.txt"], "", False))
(RA / "one.txt").write_bytes(b"1 again\n")
(RA / "node_modules").mkdir()
(RA / "node_modules" / "dep.js").write_bytes(b"dep\n")
DEPS = ["node_modules/dep.js", "one.txt", "outside"]
if not portable.link(D, RA / "outside"):
    portable.skip(f"commit: the staged link {DEPS.pop()} goes in with the rest", "this Windows account may not make links")
ggit(RA, "add", *DEPS)
check("commit: a staged node_modules file and a link leading outside go in with the rest",
      (row("scm_commit", message="deps", only="staged")["ok"], sorted(ggit(RA, "show", "--name-only", "--format=", "HEAD").split("\n"))), (True, DEPS))
(RA / "one.txt").write_bytes(b"1 changed\n")
(RA / "loose.txt").write_bytes(b"loose\n")
subprocess.run(["git", "init", "-q", str(RA / "nested")], check=True)
(RA / "nested" / "n.txt").write_bytes(b"n\n")
check("Discard All with a repository of its own among the files: refused in plain words, nothing touched",
      (row("scm_discard", paths=["one.txt", "loose.txt", "nested/"])["status"], (RA / "one.txt").read_text(), (RA / "loose.txt").exists(), (RA / "nested" / "n.txt").exists()),
      ("Not discarded: nested is a folder with a git repository of its own. Delete it yourself if you mean to.", "1 changed\n", True, True))
shutil.rmtree(RA / "nested")
(RA / "loose.txt").unlink()

ST = D / "star" / "repo"
ST.mkdir(parents=True)
(ST / "a.txt").write_bytes(b"a\n")
ggit(ST, "init", "-q", "-b", "main")
ggit(ST, "add", ".")
ggit(ST, "commit", "-q", "-m", "start")
TG = D / "sloth-star"
TG.mkdir()
(TG / "group.json").write_text(json.dumps({"roles": ["coordinator"], "cwd": {"coordinator": bridge.slashed(ST)}}))
star = lambda cmd, **a: bridge.call("g", TG, cmd, {"repo": bridge.slashed(ST), **a})
star_groups = lambda: {k: [f["letter"] + " " + f["path"] for f in bridge.scm("g", TG)["repos"][0][k]] for k in ("staged", "files")}
# Windows allows no * in a file's name; [a].txt is a pattern for a.txt as well.
STAR = "[a].txt" if bridge.system.WINDOWS else "*"
(ST / STAR).write_bytes(b"star\n")
(ST / "a.txt").write_bytes(b"a2\n")
(ST / "deploy.pem").write_bytes(b"not a real key\n")
check(f"a file named {STAR}: Stage stages only it",
      (star("scm_stage", paths=[STAR])["ok"], star_groups()),
      (True, {"staged": [f"A {STAR}"], "files": ["M a.txt", "U deploy.pem"]}))
star("scm_stage", paths=["a.txt"])
check(f"a file named {STAR}: Unstage unstages only it",
      (star("scm_unstage", paths=[STAR])["ok"], star_groups()), (True, {"staged": ["M a.txt"], "files": [f"U {STAR}", "U deploy.pem"]}))
star("scm_unstage", paths=["a.txt"])
check(f"a file named {STAR}: Commit of everything takes it, a.txt and the key-like file (after the user's yes)",
      (star("scm_commit", message="star", force=True)["ok"], sorted(ggit(ST, "show", "--name-only", "--format=", "HEAD").split("\n")), ggit(ST, "status", "--porcelain")),
      (True, [STAR, "a.txt", "deploy.pem"], ""))
(ST / STAR).write_bytes(b"star 2\n")
(ST / "a.txt").write_bytes(b"a3\n")
check(f"a file named {STAR}: its diff is its own; Discard restores only it",
      (bridge.diff("g", TG, bridge.slashed(ST), STAR, stage="changes")["add"], star("scm_discard", paths=[STAR])["ok"], (ST / STAR).read_text(), (ST / "a.txt").read_text()),
      (1, True, "star\n", "a3\n"))

REAL_CONFIG = bridge.R.SET.CONFIG
bridge.R.SET.CONFIG = D / "settings" / "config.json"
NP = D / "settings" / "notepads"
got = bridge.call("g", SG, "notepads_list", {})
SHIPPED = sorted((f.name for f in (bridge.SKILL / "notepads").iterdir() if f.suffix in (".md", ".html")), key=str.casefold)
check("notepads: on the first read the engine copies its shipped notepads in; listed by file name, with how many rules each holds",
      (got["folder"], [n["name"] for n in got["notepads"]], sum(n["rules"] for n in got["notepads"]) > 0),
      (bridge.slashed(NP), SHIPPED, True))
check("notepads: an empty folder is an empty list", ({bridge.notepad_remove("g", SG, n)["ok"] for n in SHIPPED}, bridge.notepads_list("g", SG)),
      ({True}, {"folder": bridge.slashed(NP), "notepads": []}))
check("notepads: a new one is made; a second of the same name, either kind, is refused",
      [bridge.notepad_new("g", SG, n, t)["status"] for n, t in (("Planning guidelines.md", "# Plan\n"), ("code_guidelines-2.html", "<h1>Code</h1>"),
                                                                 ("Planning guidelines.html", ""))] + [(NP / "Planning guidelines.md").read_text()],
      ["Made the guideline Planning guidelines.", "Made the guideline code_guidelines-2.", "There is a guideline called Planning guidelines already.", "# Plan\n"])
(NP / "notes.txt").write_bytes(b"not a notepad\n")
check("notepads: listed A to Z whatever the case; other files are left out",
      [n["name"] for n in bridge.notepads_list("g", SG)["notepads"]], ["code_guidelines-2.html", "Planning guidelines.md"])
check("notepads: read gives the text; write replaces it", (bridge.notepad_read("g", SG, "Planning guidelines.md")["text"],
      bridge.call("g", SG, "notepad_write", {"name": "Planning guidelines.md", "text": "# Plan\n| a | b |\n"})["ok"], (NP / "Planning guidelines.md").read_text()),
      ("# Plan\n", True, "# Plan\n| a | b |\n"))
check("notepads: a new rule line gets its id from the engine on save, and the window is told",
      (bridge.notepad_write("g", SG, "Planning guidelines.md", "# Plan\n- No TODO left. `check: todo`\n")["status"], (NP / "Planning guidelines.md").read_text()),
      ("Saved the guideline Planning guidelines. New rules got the ids C1.", "# Plan\n- C1 No TODO left. `check: todo`\n"))
broken = "# Plan\n- C2 Nothing. `check: no-such-checker`\n"
said = bridge.notepad_write("g", SG, "Planning guidelines.md", broken)
check("notepads: a rule line the engine cannot read refuses the save and says where; check says the same and writes nothing",
      (said["ok"], said["status"].startswith("Not saved: Planning guidelines, line 2: \"no-such-checker\" is not a checker"),
       bridge.call("g", SG, "notepad_check", {"name": "Planning guidelines.md", "text": broken})["problems"] == said["problems"], (NP / "Planning guidelines.md").read_text()),
      (False, True, True, "# Plan\n- C1 No TODO left. `check: todo`\n"))
(NP / "Rules (v2).md").write_bytes(b"# two\n")
check("notepads: one the user named by hand the way the engine allows is listed and read; a new one takes letters, digits, spaces, - and _ only",
      ([n["name"] for n in bridge.notepads_list("g", SG)["notepads"]], bridge.notepad_read("g", SG, "Rules (v2).md")["text"],
       [bridge.notepad_new("g", SG, n, "x")["status"] for n in ("Rules (v3).md", "x..md")], bridge.notepad_remove("g", SG, "Rules (v2).md")["ok"]),
      (["code_guidelines-2.html", "Planning guidelines.md", "Rules (v2).md"], "# two\n", ["A guideline's name is letters, digits, spaces, - and _, then .md or .html."] * 2, True))
BAD_NAMES = ("../config.md", "a/b.md", "/etc/passwd.md", "..md", ".md", ".hidden.md", " lead.md", "x.txt", "x.MD", "x", "")
check("notepads: a name with a path, dots, a leading space or another ending is refused by every call; nothing is written outside",
      {r for n in BAD_NAMES for r in (bridge.notepad_read("g", SG, n).get("error"), bridge.notepad_write("g", SG, n, "x")["status"],
                                      bridge.notepad_new("g", SG, n, "x")["status"], bridge.notepad_remove("g", SG, n)["status"])}
      | {(D / "settings" / "config.md").exists(), (D / "b.md").exists()},
      {"A guideline's name is letters, digits, spaces, - and _, then .md or .html.", False})
(D / "outside.md").write_bytes(b"secret\n")
LINK_OUT = "notepads: remove never deletes through a link that leads out of the folder"
if portable.link(D / "outside.md", NP / "Out.md"):
    check(LINK_OUT, [bridge.notepad_remove("g", SG, "Out.md")["status"], (D / "outside.md").read_text()], ["That guideline is not in the Guidelines folder.", "secret\n"])
    (NP / "Out.md").unlink()
else:
    portable.skip(LINK_OUT, "this Windows account may not make links to files")
(NP / "Big.md").write_bytes(b"x" * (bridge.NOTEPAD_MAX + 1))
check("notepads: too large is not shown and not saved; a missing one is not written",
      [bridge.notepad_read("g", SG, "Big.md"), bridge.notepad_write("g", SG, "Planning guidelines.md", "x" * (bridge.NOTEPAD_MAX + 1))["status"],
       bridge.notepad_write("g", SG, "Gone.md", "x")["status"], (NP / "Gone.md").exists()],
      [{"error": "Big.md is larger than 512 KB, so it is not shown."}, "Not saved: a guideline holds at most 512 KB.", "There is no guideline called Gone.md.", False])
gone = bridge.notepad_remove("g", SG, "code_guidelines-2.html")
check("notepads: remove takes the file out once, keeping a copy in the backups folder",
      [gone["status"], Path(gone["kept"]).exists(), bridge.notepad_remove("g", SG, "code_guidelines-2.html")["status"],
       (NP / "code_guidelines-2.html").exists()],
      ["Removed the guideline code_guidelines-2; a copy is kept.", True,
       "There is no guideline called code_guidelines-2.html.", False])
bridge.notepad_new("g", SG, "Old name.md", "x")
renamed = bridge.notepad_rename("g", SG, "Old name.md", "New name.md")
check("notepads: rename moves the file to the new name; a taken, missing or bad name is refused",
      [renamed, (NP / "New name.md").exists(), (NP / "Old name.md").exists(),
       bridge.notepad_rename("g", SG, "Old name.md", "Other.md")["status"],
       bridge.notepad_rename("g", SG, "New name.md", "New name.md")["status"],
       bridge.notepad_rename("g", SG, "New name.md", "../x.md")["ok"]],
      [{"ok": True, "status": "Renamed the guideline to New name.", "name": "New name.md"}, True, False,
       "There is no guideline called Old name.md.", "There is a guideline called New name.md already.", False])
mapped = bridge.call("g", SG, "guideline_steps_set", {"name": "New name.md", "steps": ["review"]})
check("guideline_steps_set: the guideline goes to the steps ticked, an unknown step is refused; rename and remove keep steps.json in step",
      [mapped["status"], bridge.call("g", SG, "guideline_steps_set", {"name": "New name.md", "steps": ["nope"]})["status"],
       bridge.notepad_rename("g", SG, "New name.md", "Renamed.md")["ok"] and bridge.RU.step_map()[0],
       bridge.notepad_remove("g", SG, "Renamed.md")["ok"] and bridge.RU.step_map()[0]],
      ["New name goes to Review.", "Not changed: there is no step nope.", {"Renamed": ["review"]}, {}])
TEST_STEP = bridge.S.load()[0]["test"]


def step_save(step, **change):
    return bridge.call("g", SG, "step_save", {"step": {**step, **change}, "new": True})


check("step_save refuses a bad id, an unknown skill or an unknown ai_sloth tool, with a plain reason, and writes nothing",
      [step_save(TEST_STEP, id="My step")["status"], step_save(TEST_STEP, id="check-twice", skills=["no-such-skill"])["status"],
       step_save(TEST_STEP, id="check-twice", app_tools=["no_such_tool"])["status"], step_save(TEST_STEP)["status"],
       (bridge.R.SET.steps_dir() / "check-twice.json").exists()],
      ["A step's id is lowercase letters and dashes, as write-up.", "There is no installed skill called no-such-skill.",
       "There is no ai_sloth tool called no_such_tool.", "There is a step with the id test already.", False])
saved = step_save(TEST_STEP, id="check-twice", name="Check twice")
row = next(r for r in bridge.call("g", SG, "steps_catalog", {})["steps"] if r["step"]["id"] == "check-twice")
check("step_save writes a new step to the user's steps folder, the catalog shows it as the user's, step_remove hides it from new tasks only",
      [saved["status"], row["made_by"], row["edited"], bridge.call("g", SG, "step_remove", {"step": "check-twice"})["ok"],
       "check-twice" in bridge.S.offered(), "check-twice" in bridge.S.load()[0], bridge.call("g", SG, "step_reset", {"step": "check-twice"})["ok"]],
      ["Saved the step Check twice; its next session uses it.", "user", False, True, False, True, False])
bridge.R.SET.CONFIG = REAL_CONFIG
shown = bridge.call("g", SG, "rules_show", {})
check("rules_show: the shipped notepads' rules in the test's settings folder, none wrong, and the notepads by file name for their tabs",
      (shown["folder"], shown["problems"], next(r["words"] for r in shown["rules"] if r["id"] == "C1"), [n["name"] for n in shown["notepads"]]),
      (str(bridge.R.SET.notepads_dir()), [], "Names carry the meaning; a comment is a last resort. When a better name or a split removes the need, do that and delete the comment. The only comment kept is one line saying why the code is as it is, when the code cannot show it (an outside constraint, a workaround for a known bug). No comment saying what the code does, no doc blocks or docstrings, no commented-out code, and never an excuse (\"one time thing\", \"temporary\", \"hack for now\"); a known shortcut goes into the decision log.",
       ["Code guidelines.md", "Planning guidelines.md", "Prettier guidelines.md", "Review guidelines.md", "Session rules.md"]))

bridge.R.SET.CONFIG = D / "skillcfg" / "config.json"
CH = D / "claude-home"
os.environ["AI_SLOTH_CLAUDE_HOME"] = str(CH)
SKD = D / "skillcfg" / "skills"


def put(f, text):
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_text(text, newline="\n")


for n in ("coding-discipline", "graphify"):
    put(CH / "skills" / n / "SKILL.md", f"---\nname: {n}\ndescription: Does {n}.\n---\n# {n}\n")
put(CH / "plugins/cache/ponytail/ponytail/5.2.0/skills/ponytail/SKILL.md", "---\nname: ponytail\ndescription: Lazy.\n---\n")
check("skills_list: nothing is copied from the user's own Claude unasked",
      [p["skills"] for p in bridge.call("g", SG, "skills_list", {})["plugins"]], [[]])
bridge.call("g", SG, "import_run", {"items": [{"group": "skills", "name": n} for n in ("coding-discipline", "ponytail:ponytail")]})
got = bridge.call("g", SG, "skills_list", {})
check("skills_list: the imported skills; the user's own plugin first and named; the bundled ones",
      (got["own"], [(p["plugin"], [(s["full"], s["description"]) for s in p["skills"]]) for p in got["plugins"]], len(got["builtin"]), got["folder"]),
      ("aisloth", [("aisloth", [("aisloth:coding-discipline", "Does coding-discipline.")]), ("ponytail", [("ponytail:ponytail", "Lazy.")])], len(bridge.R.SET.BUNDLED_SKILLS), str(SKD)))
plans = next(s for b in got["bundled"] for s in b["skills"] if s["name"] == "writing-plans")
check("skills_list: the bundled skills by their source in sources.json order; each says which session types load it; read only",
      ([b["source"] for b in got["bundled"]], [s["name"] for b in got["bundled"] if b["source"] == "superpowers" for s in b["skills"]], plans["full"], plans["types"],
       bridge.call("g", SG, "skill_read", {"skill": "ai-sloth:writing-plans"})["text"].startswith("---\nname: writing-plans\n"),
       bridge.call("g", SG, "skill_save", {"skill": "ai-sloth:writing-plans", "text": "x"})),
      (["pstack", "ponytail", "superpowers", "mattpocock", "ai_sloth"], ["brainstorming", "executing-plans", "receiving-code-review", "systematic-debugging", "writing-plans"],
       "ai-sloth:writing-plans", [{"name": "Plan", "icon": "checklist"}], True, {"problems": ["There is no skill ai-sloth:writing-plans; make one with new."]}))
BAD_SKILLS = ("coding-discipline", "aisloth:../x", "../aisloth:coding-discipline", "aisloth:Kick", "-x:y", "", None, ["aisloth:coding-discipline"])
check("skills: a name that is not <plugin>:<name> is refused by every call before the engine is asked",
      {json.dumps(f("g", SG, *a)) for n in BAD_SKILLS for f, a in ((bridge.skill_read, (n,)), (bridge.skill_save, (n, "x")), (bridge.skill_remove, (n,)))},
      {json.dumps(bridge.SKILL_BAD)})
read = bridge.call("g", SG, "skill_read", {"skill": "aisloth:coding-discipline"})
check("skill_read: the SKILL.md's text and file", (read["text"], read["file"]), ("---\nname: coding-discipline\ndescription: Does coding-discipline.\n---\n# coding-discipline\n", str(SKD / "aisloth/skills/coding-discipline/SKILL.md")))
NEW_TEXT = "---\nname: coding-discipline\ndescription: Starts a session.\n---\n# coding-discipline\nAsk first.\n"
check("skill_save: the text is written; front matter with another name is refused and nothing written",
      (bridge.call("g", SG, "skill_save", {"skill": "aisloth:coding-discipline", "text": NEW_TEXT}), bridge.skill_save("g", SG, "aisloth:coding-discipline", "---\nname: other\ndescription: x\n---\n"),
       (SKD / "aisloth/skills/coding-discipline/SKILL.md").read_text()),
      ({"saved": "aisloth:coding-discipline", "file": str(SKD / "aisloth/skills/coding-discipline/SKILL.md")}, {"problems": ["Its name must be coding-discipline, the name of its folder."]}, NEW_TEXT))
check("skill_new: a skill of the user's own from the template; a bad name or one there already is refused",
      (bridge.call("g", SG, "skill_new", {"name": "my-skill"}), (SKD / "aisloth/skills/my-skill/SKILL.md").read_text().startswith("---\nname: my-skill\n"),
       [bridge.skill_new("g", SG, n)["problems"][0][:20] for n in ("My Skill", "-x", "a/b", "", None, "my-skill")]),
      ({"made": "aisloth:my-skill", "file": str(SKD / "aisloth/skills/my-skill/SKILL.md")}, True,
       ["A skill's name is 1 ", "A skill's name is 1 ", "A skill's name is 1 ", "A skill's name is 1 ", "A skill's name is 1 ", "There is already a s"]))
listed = {i["name"]: i["state"] for i in bridge.call("g", SG, "import_list", {})["groups"]["skills"]}
check("import_list through the bridge: the skills this device has, graphify not imported yet",
      (listed.get("graphify"), "coding-discipline" in listed), ("new", True))
check("import_run through the bridge copies only the ticked skill",
      (bridge.call("g", SG, "import_run", {"items": [{"group": "skills", "name": "graphify"}]})["imported"],
       (SKD / "aisloth/skills/graphify/SKILL.md").is_file()), (1, True))
check("skill_remove: out of what sessions load",
      (bridge.call("g", SG, "skill_remove", {"skill": "aisloth:coding-discipline"}), (SKD / "aisloth/skills/coding-discipline").exists(), bridge.skill_remove("g", SG, "aisloth:coding-discipline")),
      ({"removed": "aisloth:coding-discipline"}, False, {"problems": ["There is no skill aisloth:coding-discipline."]}))
bridge.R.SET.CONFIG = REAL_CONFIG

WB = D / "sloth-wb"
WB.mkdir()
KEY = "0123456789abcdef"
check("a whiteboard never kept is none, not an error", bridge.whiteboard_load("g", WB, KEY), {"ok": True, "scene": None})
check("a save keeps the board and its outline", (bridge.whiteboard_save("g", WB, KEY, {"elements": [{"id": "a"}]}, "Boxes:\n- A"),
      bridge.whiteboard_load("g", WB, KEY)["scene"], (WB / "whiteboards" / f"{KEY}.txt").read_text()),
      ({"ok": True}, {"elements": [{"id": "a"}]}, "Boxes:\n- A\n"))
check("a key that is not 16 hex characters touches nothing", [bridge.whiteboard_save("g", WB, k, {}, "x")["ok"] for k in ("../x", "short", "0123456789ABCDEF", "")], [False] * 4)
(WB / "whiteboards" / f"{KEY}.json").write_bytes(b"{not json")
check("a board file that is not a board starts the diagram again", bridge.whiteboard_load("g", WB, KEY), {"ok": True, "scene": None})

CM = D / "sloth-cm"
CM.mkdir()
check("no comments yet", bridge.comments_list("g", CM), {"ok": True, "comments": []})
(CM / "group.json").write_text(json.dumps({"front": "ai_sloth", "roles": ["coordinator"], "agents": CHATS}))


def cm_add(*a, **k):
    return bridge.comment_add("g", CM, *a, **{"to": "chat1", **k})


check("a comment with no session to go to is refused, and nothing is kept",
      (cm_add("src/a.ts", 12, "Why?", to=None), cm_add("src/a.ts", 12, "Why?", to="coordinator"), (CM / "comments.jsonl").exists()),
      ({"ok": False, "error": bridge.NO_CHAT}, {"ok": False, "error": bridge.NO_CHAT}, False))
a = cm_add("src/a.ts", 12, "  Why is this not awaited?  ", severity="major", blocking=True)["comment"]
i = cm_add("src/a.ts", 3, "Generated file.", kind="info", severity="blocker", blocking=True)["comment"]
check("a review comment keeps its severity and block; an info one is neither", (a["id"], a["body"], a["severity"], a["blocking"], a["status"], i["id"], i["severity"], i["blocking"]),
      ("k1", "Why is this not awaited?", "major", True, "open", "k2", "info", False))
check("bad input is refused in words and writes nothing", [cm_add(f, n, b)["ok"] for f, n, b in
      (("../x", 1, "a"), ("/etc/x", 1, "a"), ("a.ts", 0, "a"), ("a.ts", True, "a"), ("a.ts", 1, "  "), ("", 1, "a"))] + [len(bridge.comments_list("g", CM)["comments"])], [False] * 6 + [2])
check("a reply on a review finding is kept as its draft answer", (lambda r: (r["status"], r["resolve_note"], r["replies"]))(
      bridge.comment_do("g", CM, "k1", "reply", "Please check")["comment"]), ("replied", "Please check", []))
check("an agent's fix (a line written by the engine) can be accepted, and only then", (
      bridge.comment_do("g", CM, "k1", "accept")["ok"],
      RC.write(CM, dict(RC.records(CM)[0], status="resolved_by_ai"))["status"],
      bridge.comment_do("g", CM, "k1", "accept")["comment"]["status"]), (False, "resolved_by_ai", "resolved"))
check("a resolved one is not resolved again, and leaves the list of open ones' work", bridge.comment_do("g", CM, "k1", "close")["error"], "That comment is already resolved.")
check("an info comment takes no review action, and can be deleted; history keeps the line", (
      bridge.comment_do("g", CM, "k2", "resolve")["ok"], bridge.comment_do("g", CM, "k2", "delete")["ok"],
      [c["id"] for c in bridge.comments_list("g", CM)["comments"]], sum(1 for _ in (CM / "comments.jsonl").open())), (False, True, ["k1"], 8))
b = cm_add("src/b.ts", 7, "Name this.")["comment"]
RC.write(CM, dict(b, by="reviewer:thermos"))
check("someone else's review comment is never deleted; it is closed or cancelled", (bridge.comment_do("g", CM, b["id"], "delete")["ok"], bridge.comment_do("g", CM, b["id"], "cancel")["comment"]["status"]), (False, "cancelled"))
c = cm_add("src/c.ts", 1, "Unused import.")["comment"]
check("assigning names the session and tells it the usual way; the coordinator is no session to assign to", (lambda r: (r["comment"]["assignee"], "told" in r, bridge.comment_do("g", CM, c["id"], "assign", assignee="../x")["ok"],
      bridge.comment_do("g", CM, c["id"], "assign", assignee="coordinator")["ok"]))(bridge.comment_do("g", CM, c["id"], "assign", assignee="chat1")), ("chat1", True, False, False))
(CM / "comments.jsonl").open("a").write("not json\n")
check("a damaged line is skipped, the rest still read", [x["id"] for x in bridge.comments_list("g", CM)["comments"]], ["k1", "k3", "k4"])
d = cm_add("doc:retry-notes", 7, "> five\n\nWhy five?", hold=True)["comment"]
check("a doc page comment is kept until Send, which queues it for the session picked, and only with one picked", ("delivered_to" in d, bridge.comment_do("g", CM, d["id"], "send")["error"],
      (lambda r: (r["delivered_to"], r["delivered_at"], r["status"]))(bridge.comment_do("g", CM, d["id"], "send", to="chat1")["comment"]),
      bridge.comment_do("g", CM, d["id"], "resolve")["comment"]["status"], bridge.comment_do("g", CM, d["id"], "send", to="chat1")["ok"]),
      (False, bridge.NO_CHAT, ("chat1", None, "open"), "resolved", False))
e = cm_add("doc:retry-notes", 3, "> three\n\nWhy three?", to="chat1")["comment"]
check("a reply sent to a session is kept on the comment, stays open and is queued for that session; an unknown session is refused",
      ((lambda r: ([x["body"] for x in r["replies"]], r["status"], r["delivered_to"], r["delivered_at"]))(bridge.comment_do("g", CM, e["id"], "reply", "Still three?", to="chat1")["comment"]),
       bridge.comment_do("g", CM, e["id"], "reply", "Again", to="x-builder")["error"]),
      ((["Still three?"], "open", "chat1", None), bridge.NO_CHAT))
(D / "calls.jsonl").unlink(missing_ok=True)
check("an assign to another task's session is refused, and no session is told", (
      bridge.call("g", CM, "comment_do", {"id": c["id"], "action": "assign", "assignee": "x-builder"})["ok"], calls(),
      next(x for x in RC.records(CM) if x["id"] == c["id"])["assignee"]), (False, [], "chat1"))
note = cm_add("src/n.ts", 1, "A note.", kind="info")["comment"]["id"]
with ThreadPoolExecutor(2) as pool, RC.locked(CM):
    engine_note, engine_next = next(x for x in RC.records(CM) if x["id"] == note), f"k{len(RC.records(CM)) + 1}"
    added = pool.submit(cm_add, "src/d.ts", 1, "From the window.")
    replied = pool.submit(bridge.comment_do, "g", CM, note, "reply", "From the window.")
    time.sleep(0.3)
    RC.write(CM, {**engine_note, "replies": engine_note["replies"] + [{"by": "agent:builder", "at": "2026-01-01T00:00:00Z", "body": "From the engine."}]})
    RC.write(CM, {**engine_note, "id": engine_next, "body": "From the engine.", "replies": []})
check("comments the window writes while the engine holds the comments wait for it: every comment and reply is kept", (
      added.result()["comment"]["id"] == f"k{int(engine_next[1:]) + 1}", replied.result()["ok"], [x["body"] for x in RC.records(CM) if x["id"] in (engine_next, added.result()["comment"]["id"])],
      [r["body"] for r in next(x for x in RC.records(CM) if x["id"] == note)["replies"]][-2:]),
      (True, True, ["From the engine.", "From the window."], ["From the engine.", "From the window."]))
shut = cm_add("src/e.ts", 2, "Close me.")["comment"]["id"]
bridge.comment_do("g", CM, shut, "close")
lines = sum(1 for _ in (CM / "comments.jsonl").open())
check("the user reopens a closed comment: it is open again and the change is one more history line", (
      (lambda r: (r["ok"], r["comment"]["status"]))(bridge.call("g", CM, "comment_do", {"id": shut, "action": "reopen"})),
      sum(1 for _ in (CM / "comments.jsonl").open()) - lines), ((True, "open"), 1))
check("reopen is refused for an open, a cancelled or an info comment, and a session cannot reopen one", (
      bridge.comment_do("g", CM, shut, "reopen")["error"], bridge.comment_do("g", CM, b["id"], "reopen")["ok"],
      bridge.comment_do("g", CM, note, "reopen")["ok"], bridge.comment_do("g", CM, shut, "close")["ok"],
      RC.set_status(CM, shut, "agent:builder", "open")[1] is not None, next(x for x in RC.records(CM) if x["id"] == shut)["status"]),
      ("Only a closed comment is reopened; this one is open.", False, False, True, True, "closed"))

ND = D / "sloth-nd"
ND.mkdir()
(D / "nd-work" / "src").mkdir(parents=True)
(D / "nd-work" / "src" / "a.ts").write_bytes(b"x\n" * 12)
(ND / "group.json").write_text(json.dumps({"cwd": {"coordinator": str(D / "nd-work")}}))
check("no docs yet, and the old notes calls are gone", (bridge.taskdocs_list("g", ND), {"notes_list", "note_add", "note_do"} & set(bridge.COMMANDS)), ({"ok": True, "docs": [], "folders": []}, set()))
d1 = bridge.taskdoc_add("g", ND, "Design: the retry", "# Retry\n\n```mermaid\nflowchart LR\n  a --> b\n```\n")["doc"]
d2 = bridge.taskdoc_add("g", ND, "Design: the retry", "second")["doc"]
check("a doc gets a slug from its title, a second one a number; the index and the files agree", (d1["slug"], d2["slug"], d1["by"], [e["slug"] for e in bridge.taskdocs_list("g", ND)["docs"]],
      bridge.taskdoc_read("g", ND, "design-the-retry")["text"].startswith("# Retry")), ("design-the-retry", "design-the-retry-2", "user", ["design-the-retry", "design-the-retry-2"], True))
check("a save replaces the text and says who and when; a missing or odd slug writes nothing", (bridge.taskdoc_save("g", ND, "design-the-retry-2", "changed")["doc"]["updated_by"], bridge.taskdoc_read("g", ND, "design-the-retry-2")["text"],
      bridge.taskdoc_save("g", ND, "nope", "x")["ok"], bridge.taskdoc_save("g", ND, "../x", "x")["ok"], bridge.taskdoc_read("g", ND, "../index")["ok"], bridge.taskdoc_add("g", ND, "", "x")["ok"]),
      ("user", "changed", False, False, False, False))
(ND / "docs" / "index.json").write_bytes(b"{broken")
check("a broken old index.json is ignored: the database's docs are listed", [e["slug"] for e in bridge.taskdocs_list("g", ND)["docs"]], ["design-the-retry", "design-the-retry-2"])
check("a rename changes only the title; an empty title or a missing doc is refused",
      (bridge.taskdoc_rename("g", ND, "design-the-retry-2", "Retry, second try")["doc"]["title"],
       bridge.taskdoc_read("g", ND, "design-the-retry-2")["text"],
       bridge.taskdoc_rename("g", ND, "design-the-retry-2", " ")["ok"],
       bridge.taskdoc_rename("g", ND, "nope", "X")["ok"]),
      ("Retry, second try", "changed", False, False))
d3 = bridge.taskdoc_add("g", ND, "Throwaway", "bye")["doc"]
gone = bridge.taskdoc_remove("g", ND, d3["slug"])
check("a remove takes the doc off the list and keeps its file in the backups folder; a missing doc is refused",
      (gone["ok"], Path(gone["kept"]).read_text(),
       d3["slug"] in [e["slug"] for e in bridge.taskdocs_list("g", ND)["docs"]],
       (ND / "docs" / "throwaway.md").exists(), bridge.taskdoc_remove("g", ND, d3["slug"])["ok"]),
      (True, "bye", False, False, False))
FD = D / "sloth-fd"
FD.mkdir()
fdoc = bridge.taskdoc_add("g", FD, "howitworks", "# How\n", path="report/20261209/howitworks.doc")["doc"]
flist = bridge.taskdocs_list("g", FD)
ftext = bridge.taskdoc_read("g", FD, "howitworks")["text"]
ftaken = bridge.taskdoc_add("g", FD, "x", "x", path="report/20261209/howitworks")["error"]
fgone = bridge.taskdoc_remove("g", FD, fdoc["slug"])
check("a path makes a doc in its folders; the list says its folder and every folder; a bad or taken path is refused; a remove keeps the folder",
      (flist["docs"][0]["folder"], flist["folders"], ftext,
       bridge.taskdoc_add("g", FD, "x", "x", path="../x")["error"] == bridge.TD.BAD_PATH,
       "already has a document named howitworks" in ftaken,
       fgone["ok"], (FD / "docs/report/20261209/howitworks.md").exists(), bridge.taskdocs_list("g", FD)["folders"]),
      ("report/20261209", ["report", "report/20261209"], "# How\n", True, True, True, False, ["report", "report/20261209"]))
h = bridge.TD.add(ND, "step1", "Handoff one", "x", kind="handoff")[0]
check("a step's handoff cannot be removed: the next step reads it",
      (bridge.taskdoc_remove("g", ND, h["slug"])["error"], (ND / "docs" / f"{h['slug']}.md").exists()),
      ("Handoff one is a step's handoff; the next step reads it, so it stays.", True))
(ND / "docs" / "handoffs").mkdir()
(ND / "docs" / "handoffs" / "chat1.md").write_bytes(b"## Decisions\n")
plan = bridge.taskdoc_add("g", ND, "The plan", "# Plan\n", "plan")["doc"]
listed = {e["slug"]: e["kind"] for e in bridge.taskdocs_list("g", ND)["docs"]}
check("a handoff saved without the index is listed and read; + on Plans makes a plan",
      (listed["handoffs-chat1"], bridge.taskdoc_read("g", ND, "handoffs-chat1")["text"], plan["kind"],
       bridge.taskdoc_read("g", ND, "chat1")["ok"]),
      ("handoff", "## Decisions\n", "plan", False))

HTTP = []
bridge.PB.request = lambda *a, **k: HTTP.append(a) or (500, {})
bridge.PB.secret = lambda g, name: None
PL = D / "sloth-pla-7"
PL.mkdir()
(PL / "group.json").write_text(json.dumps({"cwd": {"coordinator": str(D / "nd-work")}}))
check("publish_run: nothing ticked does nothing", (lambda r: (r["status"], HTTP))(bridge.call("g", PL, "publish_run", {"choices": {}})), ("Nothing was ticked.", []))

ST = D / "sloth-stop"
ST.mkdir()
(ST / "group.json").write_text(json.dumps({"front": "ai_sloth", "agents": {"chat1": {"role": "helper", "helper": True, "label": "Fix"}}}))
stamp = bridge.R.now()
(ST / "talk-sent.jsonl").write_text(json.dumps({"at": stamp, "text": "go", "to": "chat1"}) + "\n" + json.dumps({"at": stamp, "text": "other", "to": "chat2"}) + "\n")
(ST / "steps.jsonl").write_text(json.dumps({"role": "chat1", "at": stamp, "turn": "start"}) + "\n"
                                + json.dumps({"role": "chat1", "at": stamp, "id": "t1", "kind": "command", "what": "Ran the tests", "detail": "", "state": "running"}) + "\n")


def stop_in(state: str | None, on_screen: str = "", role: str = "chat1") -> tuple[dict, list]:
    (D / "states.json").write_text(json.dumps({"chat1": state} if state else {}))
    (D / "sloth-stop-chat1.screen").write_text(on_screen)
    (D / "calls.jsonl").unlink(missing_ok=True)
    return bridge.call("sloth-stop", ST, "interrupt", {"role": role}), calls()


refused = lambda why: ({"ok": False, "status": f"Not stopped: Fix {why}."}, [])
check("Stop presses nothing while the session is idle, asks a question, is not running, or is no session of this task",
      [stop_in("idle"), stop_in("blocked"), stop_in("working", NUMBERED), stop_in(None), stop_in("working", role="chat9")],
      [refused("is not working now"), *[refused("is waiting for your answer")] * 2, refused("is not running"),
       ({"ok": False, "error": "this task has no session of that name."}, [])])
steps_of = lambda: next(i["live"] for i in bridge.state("sloth-stop", ST)["items"] if i["type"] == "steps")
before = steps_of()
check("while it works, Stop presses Esc once in that session's terminal", stop_in("working"), ({"ok": True, "status": "Stopped."}, [["keys", "sloth-stop-chat1", "esc"]]))
items = bridge.state("sloth-stop", ST)["items"]
check("then its steps are closed, the chat says it was stopped by the user, and its message no longer waits for an answer",
      (before, steps_of(), [(i["text"], i["from"], i["reply_to"]) for i in items if i["type"] == "status"], [i.get("unanswered", False) for i in items if i["type"] == "you"]),
      (True, False, [("Stopped by you", "chat1", "u1")], [False, True]))
(D / "fail").touch()
check("when the key does not go out, nothing is called stopped", (stop_in("working"), len(bridge.R.jsonl(ST / "progress.jsonl"))), (refused("is still working"), 1))
(D / "fail").unlink()
with mock.patch.object(bridge.R, "HC", bridge.R.HC_OWN), mock.patch.object(bridge.R, "team_snapshot", return_value=(True, {"chat1": ("working", [])})), \
        mock.patch.object(bridge.R, "hc_run", return_value=(0, f"● Hi\n{RULE}\n❯ [from the user, message 1] go\n{RULE}\n")), \
        mock.patch.object(bridge.ST, "tell_terminal", return_value=True) as told:
    bridge.interrupt("sloth-stop", ST, "chat1")
check("our own terminal host checks the state itself, and a message put back in the input box is cleared so the next one does not join it",
      [c.args for c in told.call_args_list], [("keys", "--stop", "sloth-stop-chat1", "esc"), ("keys", "sloth-stop-chat1", "ctrl+c")])

QA = D / "sloth-qa"
QA.mkdir()
QA_GROUP = {"front": "ai_sloth", "agents": {}}
(QA / "group.json").write_text(json.dumps(QA_GROUP))
(QA / "talk-sent.jsonl").write_text(json.dumps({"at": "2026-12-06T09:00:00Z", "text": "Start"}) + "\n")
real_group_sh = bridge.CL.group_sh
ASKS = [{"at": "2026-12-06T09:30:00Z", "from": "chat1", "kind": "question", "text": "Which one?"},
        {"at": "2026-12-06T09:30:30Z", "from": "chat1", "kind": "question", "text": "And this one?"},
        {"at": "2026-12-06T09:30:40Z", "from": "chat2", "kind": "question", "text": "Other session?"}]
check("a line to a session answers the question it names, else that session's oldest; another session's questions stay",
      (bridge.R.open_questions(ASKS, [{"at": "2026-12-06T09:31:00Z", "text": "the first", "to": "chat1"}]),
       bridge.R.open_questions(ASKS, [{"at": "2026-12-06T09:31:00Z", "text": "Q2: the second", "to": "chat1"}]),
       bridge.R.open_questions(ASKS, [{"at": "2026-12-06T09:31:00Z", "text": "anything", "to": "chat3"}])), ({2, 3}, {1, 3}, {1, 2, 3}))
check("a line in the same second as a question was sent before it, so the question stays open unless the line names it",
      [bridge.R.open_questions(ASKS[:1], [{"at": ASKS[0]["at"], "text": text, "to": "chat1"}]) for text in ("And the backoff?", "Q1: this one")], [{1}, set()])

(QA / "group.json").write_text(json.dumps({**QA_GROUP, "agents": {**QA_GROUP["agents"], "chat1": {"role": "helper", "helper": True, "label": "Why it flakes", "step": "implement"}}}))
ASKED = []
TOLD = []
real_tell = bridge.ST.tell_terminal
bridge.ST.tell_terminal = lambda *words, seconds=None: TOLD.append(list(words)) or True
bridge.CL.group_sh = lambda issue, g, args, timeout=120: ASKED.append(args) or (0, "chat2\n" if args[1] == "new" else "ok\n", "")
said = bridge.call("sloth-qa", QA, "send", {"line": " Why does it flake? ", "role": "chat1"})
sent = bridge.R.jsonl(QA / "talk-sent.jsonl")
check("a message in a helper chat goes straight to its terminal, numbered as the user's next message, kept for that chat",
      (said, TOLD[-1], sent[-1]["text"], sent[-1]["to"]),
      ({"ok": True, "status": "Sent."}, ["send", "sloth-qa-chat1", f"[from the user, message {len(sent)}] Why does it flake?{HANDS_ON}"], "Why does it flake?", "chat1"))
said = bridge.call("sloth-qa", QA, "send", {"line": "Why?", "role": "chat1", "length": "short"})
sent = bridge.R.jsonl(QA / "talk-sent.jsonl")
check("the reply length goes to the session as the message's last line and is not kept in the user's line; another length is refused",
      (said["ok"], TOLD[-1][2], sent[-1]["text"], bridge.call("sloth-qa", QA, "send", {"line": "Why?", "role": "chat1", "length": "huge"})["ok"]),
      (True, f"[from the user, message {len(sent)}] Why?{HANDS_ON}\nReply length: short", "Why?", False))
lost = len(sent)
received_of = lambda n: next(((i["received"], "flag_at" in i) for i in bridge.state("sloth-qa", QA)["items"] if i.get("msg") == f"u{n}"), None)
before = received_of(lost)
again = bridge.call("sloth-qa", QA, "send_again", {"n": lost})
check("a message the session has not confirmed is marked so; Send again types the same message with the same number and adds no second line",
      (before, again, TOLD[-1][2], len(bridge.R.jsonl(QA / "talk-sent.jsonl"))),
      ((False, True), {"ok": True, "status": "Sent again."}, f"[from the user, message {lost}] Why?{HANDS_ON}\nReply length: short", lost))
full_text = TOLD[-1][2]
real_screen, bridge.first_screen = bridge.first_screen, lambda issue, name: f"● Done.\n{RULE}\n❯ {full_text}\n{RULE}\n"
bridge.call("sloth-qa", QA, "send_again", {"n": lost})
check("Send again on a message still waiting in the input box presses Enter; it does not type it a second time", TOLD[-1], ["keys", "sloth-qa-chat1", "enter"])
bridge.first_screen = real_screen
bridge.A.record_receipts(QA, "chat1", full_text)
check("once the session's own hook reports the message it is marked received, and Send again refuses to send it twice",
      (received_of(lost), bridge.call("sloth-qa", QA, "send_again", {"n": lost})["ok"], bridge.call("sloth-qa", QA, "send_again", {"n": 99})["ok"]),
      ((True, False), False, False))
check("a message from before receipts were kept makes no claim either way",
      ["received" in i for i in bridge.state("sloth-qa", QA)["items"] if i.get("msg") == "u1"], [False])
check("a reply to a message proves it arrived, also when its receipt is missing",
      [bridge.R.receipt(2, {"at": "2026-12-06T09:00:00Z", "tracked": True}, [], a).get("received") for a in (set(), {2})], [False, True])
check("a progress update tied to a message counts as an answer to it", bridge.R.answered_numbers([{"re": 1}], [{"from_message": "u4"}, {}]) - {None}, {1, 4})
PANEL_OPEN = f"● Done.\n{RULE}\n❯ \n{RULE}\n{'▔' * 120}\n  Settings  Status   Config   Usage   Stats\n  Current session\n  5% used\n"
check("a panel over the input box counts as open until the input box is back below it",
      [bridge.R.panel_open(raw) for raw in (PANEL_OPEN, f"{PANEL_OPEN}{INPUT_BOX}", INPUT_BOX, NUMBERED)], [True, False, False, False])
real_screen, bridge.first_screen = bridge.first_screen, lambda issue, name: PANEL_OPEN
held, typed = bridge.call("sloth-qa", QA, "send", {"line": "Lost?", "role": "chat1"}), len(TOLD)
check("with a panel open in its terminal a message is not typed or recorded, and the reason is said",
      (held["ok"], "has a panel open in its terminal" in held["status"], TOLD[-1][0] == "keys", len(bridge.R.jsonl(QA / "talk-sent.jsonl"))),
      (False, True, True, lost))
bridge.first_screen = real_screen
said = bridge.call("sloth-qa", QA, "send", {"line": "And now?", "role": "chat1"})
sent = bridge.R.jsonl(QA / "talk-sent.jsonl")
check("Auto sends no length: the next message without one carries no Reply length line",
      (said["ok"], TOLD[-1][2]), (True, f"[from the user, message {len(sent)}] And now?{HANDS_ON}"))


def replied_finding(cid: str) -> str:
    return json.dumps({"id": cid, "at": "2026-12-06T09:40:00Z", "by": "reviewer:thermos", "file": "src/a.ts", "line": 3, "end_line": None, "side": "new",
                       "commit": None, "kind": "review", "rule": None, "severity": "major", "blocking": False, "body": "Await it.",
                       "status": "replied", "resolve_note": "Yes, await it", "assignee": None, "replies": []}) + "\n"


(QA / "comments.jsonl").write_text(replied_finding("k1"))
review = bridge.review_submit("sloth-qa", QA, "request_changes", "chat1")
check("Submit review goes to the session's terminal at once, as the comments' chat text; nothing waits for its next prompt",
      (review, TOLD[-1][:2], TOLD[-1][2], bool(bridge.RC.records(QA)[0]["delivered_at"]), bridge.R.jsonl(QA / "inbox.jsonl")[-1]["comments"][0]["id"],
       bridge.RC.take_delivered(QA, "chat1")),
      ({"ok": True, "sent": ["k1"]}, ["send", "sloth-qa-chat1"],
       '[from the user, review] {"kind": "comments", "comments": [{"id": "k1", "file": "src/a.ts", "line": 3, "end_line": null, "level": "major", '
       '"body": "Await it.", "answer": "Yes, await it", "status": "resolved", "review": "request_changes", "chat_change": null, "said": null}]}', True, "k1", ""))
with open(QA / "comments.jsonl", "a") as fh:
    fh.write(replied_finding("k2"))
with mock.patch.object(bridge.ST, "tell_terminal", return_value=False):
    review = bridge.review_submit("sloth-qa", QA, "approve", "chat1")
check("a review the session cannot be sent now waits for its next prompt, and the user is told so",
      (review, json.loads(bridge.RC.take_delivered(QA, "chat1"))["comments"][0]["id"]),
      ({"ok": True, "sent": ["k2"], "told": "Why it flakes gets the review at its next message: Why it flakes is not running"}, "k2"))
check("a typed session's model reads from what it runs on, else from what it was started with",
      (bridge.model_of("x", {"agents": {"chat1": {"model": "opus", "effort": "medium"}}}, "chat1"),
       bridge.model_of("x", {"models": {"chat1": {"model": "haiku", "effort": "low"}}, "agents": {"chat1": {"model": "opus", "effort": "medium"}}}, "chat1")),
      ("opus · medium", "haiku · low"))
YS, YW = D / "sloth-yes", D / "yes-work"
(YW / "app").mkdir(parents=True)
for args in (["init", "-q", "-b", "fix-yes"], ["-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "--allow-empty", "-m", "one"]):
    subprocess.run(["git", "-C", str(YW / "app"), *args], check=True)
YES_PUSH = {**message("yes"), "exact": {"repo": str(YW / "app"), "remote": "origin", "branch": "fix-yes",
                                        "commit": subprocess.run(["git", "-C", str(YW / "app"), "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip()}}
YS.mkdir()
(YS / "group.json").write_text(json.dumps({"front": "ai_sloth", "cwd": {"coordinator": str(YW)}, "agents": {"chat1": {"role": "helper", "helper": True, "step": "implement"}}}))
(YS / "plan.md").write_bytes(b"version: 1\n---\n## The reminder goes out twice\nI will send it once.\n\nDiffers from what was agreed: None\n")
bridge.C.new(YS, bridge.C.plan_spec(YS), by="chat1")
push_card = bridge.C.new(YS, YES_PUSH, by="chat1")
(YS / "permissions").mkdir()
(YS / "permissions" / "p9-chat1.json").write_text(json.dumps({"id": "p9-chat1", "role": "chat1", "tool": "Bash", "what": "git push", "at": bridge.R.now(), "wait": 45}))
for line in ("yes", "Yes, approve it", "approve", "allow"):
    bridge.call("sloth-yes", YS, "send", {"line": line, "role": "chat1"})
check("a typed yes approves nothing: the plan and push cards and the permission still wait, the code stays closed, the push does not run",
      ([(c["kind"], c["state"]) for c in bridge.C.listing(YS)], [p["state"] for p in bridge.C.permission_cards(YS)],
       bridge.C.code_refusal(YS, YW / "app" / "a.py", "build"), bridge.C.do(YS, push_card["id"]), (YS / "card-answers.jsonl").exists()),
      ([("implement", "waiting"), ("push", "waiting")], ["waiting"], bridge.C.PLAN_CLOSED,
       (False, f"Card {push_card['id']} still waits for the user's answer."), False))
check("a helper chat starts on the model and effort picked (medium when none), and ends with or without its handoff; any other name, model or effort is refused",
      (bridge.call("sloth-qa", QA, "helper_new", {"model": "haiku"}), ASKED[-1], bridge.call("sloth-qa", QA, "helper_new", {"model": "opus", "effort": "xhigh"})["ok"], ASKED[-1],
       bridge.call("sloth-qa", QA, "helper_new", {"model": "gpt"})["ok"], bridge.call("sloth-qa", QA, "helper_new", {"model": "haiku", "effort": "fast"})["ok"],
       bridge.call("sloth-qa", QA, "helper_end", {"name": "chat1", "handoff": True})["ok"], ASKED[-1],
       bridge.call("sloth-qa", QA, "helper_end", {"name": "coordinator"})["ok"], bridge.call("sloth-qa", QA, "send", {"line": "x", "role": "chat9"})["ok"]),
      ({"ok": True, "name": "chat2"}, ["helper", "new", "haiku", "medium"], True, ["helper", "new", "opus", "xhigh"], False, False,
       True, ["helper", "end", "chat1", "--handoff"], False, False))
(QA / "docs" / "handoffs").mkdir(parents=True, exist_ok=True)
(QA / "docs" / "handoffs" / "chat1.md").write_bytes(b"## Decisions\n\nNone\n")
HO = str((QA / "docs" / "handoffs" / "chat1.md").resolve())
check("a handoff starts a new session of a type, or goes to a running session, only from a file of this task; Hand off asks the session for it",
      (bridge.call("sloth-qa", QA, "helper_new", {"model": "opus", "type": "implement", "after": "docs/handoffs/chat1.md"})["ok"], ASKED[-1],
       bridge.call("sloth-qa", QA, "helper_new", {"model": "opus", "type": "implement", "after": "/etc/hostname"})["ok"],
       bridge.call("sloth-qa", QA, "helper_new", {"model": "opus", "after": HO})["ok"],
       bridge.call("sloth-qa", QA, "handoff_give", {"name": "chat1", "file": HO})["ok"], ASKED[-1],
       bridge.call("sloth-qa", QA, "handoff_give", {"name": "coordinator", "file": HO})["ok"],
       bridge.call("sloth-qa", QA, "handoff_give", {"name": "chat1", "file": "../../etc/hostname"})["ok"],
       bridge.call("sloth-qa", QA, "helper_handoff", {"name": "chat1"})["ok"], ASKED[-1]),
      (True, ["helper", "new", "opus", "medium", "implement", HO], False, False,
       True, ["helper", "give", "chat1", HO], False, False, True, ["helper", "handoff", "chat1"]))
check("May change code goes to the engine as on or off, with or without a start file; any other value, or one without a type, starts nothing",
      (bridge.call("sloth-qa", QA, "helper_new", {"model": "sonnet", "type": "test", "code": "on"})["ok"], ASKED[-1],
       bridge.call("sloth-qa", QA, "helper_new", {"model": "opus", "type": "implement", "after": "docs/handoffs/chat1.md", "code": "off"})["ok"], ASKED[-1],
       bridge.call("sloth-qa", QA, "helper_new", {"model": "opus", "type": "test", "code": "yes"})["ok"],
       bridge.call("sloth-qa", QA, "helper_new", {"model": "opus", "code": "on"})["ok"]),
      (True, ["helper", "new", "sonnet", "medium", "test", "", "on"], True, ["helper", "new", "opus", "medium", "implement", HO, "off"], False, False))
check("a name typed in the start dialog is given to the new session; one over 40 characters or on two lines starts nothing",
      (bridge.call("sloth-qa", QA, "helper_new", {"model": "sonnet", "type": "test", "label": "  Retry fix "}), ASKED[-1], len(ASKED),
       bridge.call("sloth-qa", QA, "helper_new", {"model": "sonnet", "label": "x" * 41})["ok"], bridge.call("sloth-qa", QA, "helper_new", {"model": "sonnet", "label": "a\nb"})["ok"], len(ASKED)),
      ({"ok": True, "name": "chat2"}, ["helper", "label", "chat2", "Retry fix"], len(ASKED), False, False, len(ASKED)))
check("a goal given in the start dialog goes to the engine on one line after the start file and May change code; one over 300 characters or without a type starts nothing",
      (bridge.call("sloth-qa", QA, "helper_new", {"model": "sonnet", "type": "plan", "goal": " the retry\nsends twice "})["ok"], ASKED[-1],
       bridge.call("sloth-qa", QA, "helper_new", {"model": "sonnet", "type": "plan", "goal": "x" * 301})["ok"],
       bridge.call("sloth-qa", QA, "helper_new", {"model": "sonnet", "goal": "the retry"})["ok"]),
      (True, ["helper", "new", "sonnet", "medium", "plan", "", "", "the retry sends twice"], False, False))
answers = bridge.CL.group_sh
bridge.CL.group_sh = lambda issue, g, args, timeout=120: (1, "", said_by_engine + "\n")
said_by_engine = bridge.claude_folder.SIGNED_OUT
signed_out = bridge.call("sloth-qa", QA, "helper_new", {"model": "haiku"})
said_by_engine = "chat9 could not be started."
other_fault = bridge.call("sloth-qa", QA, "helper_new", {"model": "haiku"})
bridge.CL.group_sh = answers
check("a session refused because ai_sloth is signed out says so to the window; any other fault does not",
      (signed_out["ok"], signed_out["signed_out"], other_fault["ok"], other_fault["signed_out"]), (False, True, False, False))
GR = D / "sloth-gr"
(GR / "docs" / "goals").mkdir(parents=True)
for n in ("chat3", "chat4"):
    (GR / "docs" / "goals" / f"{n}.md").write_bytes(b"# Goal\n**By the end:** done\n**How we'll know:**\n- [x] one\n- [x] two\n")
GIVEN = str(GR / "docs" / "handoffs" / "chat4.md")
GR_J = {"agents": {"chat1": {}, "chat2": {}, "chat3": {}, "chat4": {"handoff": GIVEN}, "chat5": {"after": GIVEN}, "chat6": {}}}
GR_SNAP = {"chat1": ("working", []), "chat2": ("waiting", []), "chat3": ("idle", []), "chat4": ("idle", []), "chat5": ("idle", []), "chat6": ("idle", [])}
facts = bridge.session_facts(GR, GR_J, list(GR_SNAP), GR_SNAP, [{"from": "chat5", "kind": "handoff", "doc": "handoffs-chat5"}])
check("the inbox group: working while it works, needs you while it waits or has nothing to show, ready to review with its handoff or every check done, "
      "done once every check is done and its handoff was taken by another session",
      {n: (f["group"], f["checks"]) for n, f in facts.items()},
      {"chat1": ("working", [0, 0]), "chat2": ("needs_you", [0, 0]), "chat3": ("review", [2, 2]), "chat4": ("done", [2, 2]), "chat5": ("review", [0, 0]),
       "chat6": ("needs_you", [0, 0])})
(GR / "progress.jsonl").write_text(json.dumps({"at": "2026-12-28T10:00:00Z", "agent": "chat6/b1", "parent": "chat6", "state": "working"}) + "\n")
facts = bridge.session_facts(GR, GR_J, list(GR_SNAP), GR_SNAP, [])
check("an idle session whose test or script still runs is working, not waiting for you", (facts["chat6"]["group"], facts["chat6"]["behind"], facts["chat1"]["behind"]), ("working", True, False))
(GR / "progress.jsonl").unlink()
check("a session's handoff shows in the chat as a handoff card with its doc",
      [{k: i.get(k) for k in ("type", "from", "doc", "label")} for i in bridge.chat_items(
          [{"at": "2026-12-15T09:00:00Z", "from": "chat1", "kind": "handoff", "file": HO, "doc": "chat1", "label": "Plan"}], [], [], None, lambda b, t: b)],
      [{"type": "handoff", "from": "chat1", "doc": "chat1", "label": "Plan"}])
SB = D / "sloth-sb"
(SB / "docs" / "goals").mkdir(parents=True)
(SB / "group.json").write_text(json.dumps({"front": "ai_sloth", "agents": {
    "chat1": {"role": "helper", "helper": True, "label": "Plan", "step": "plan", "model": "opus", "effort": "high"},
    "chat2": {"role": "helper", "helper": True, "label": "Build", "step": "implement"}}}))
(SB / "docs" / "goals" / "chat1.md").write_text("# Goal\n**By the end:** the reminder names the right technician\n**How we'll know:**\n"
                                                "- [x] the test passes\n  Proof: npm test, 12 passed\n- [ ] the email shows Dana\n**Not touching:** the layout\n")
(SB / "docs" / "parked.md").write_text("# Parked\n\n- 2026-12-16 · Plan: the retry sends twice\n- ~~2026-12-16 · Plan: lint is slow~~ dropped\n- 2026-12-16 · Build: old copy\n")
bridge.DB.add_decision(SB, what="Read the current technician", reason="The saved copy goes stale", by="agent:chat1")
bridge.DB.add_decision(SB, what="Keep the layout", reason="Out of scope", by="user")
(SB / "inbox.jsonl").write_text(json.dumps({"at": "2026-12-16T09:00:00Z", "from": "chat1", "kind": "note", "text": "## Found the cause\nThe saved copy goes stale."}) + "\n"
                                + json.dumps({"at": "2026-12-16T09:01:00Z", "from": "chat2", "kind": "handoff", "file": "x", "doc": "handoffs-chat2"}) + "\n")
(SB / "progress.jsonl").write_text(json.dumps({"at": "2026-12-16T09:02:00Z", "agent": "chat1", "parent": None, "working_on": "Approve", "state": "working"}) + "\n")
board = {s["name"]: {k: s[k] for k in ("label", "step", "goal", "now", "handoff", "decisions", "parked")} for s in bridge.call("sloth-sb", SB, "sessions", {})["sessions"]}
check("the Sessions board reads each session's goal, its checks with each tick's proof, what it is not touching, its last message and "
      "never the user's Approve, its ready handoff, and how many decisions it made and parked items wait",
      board, {"chat1": {"label": "Plan", "step": "plan", "now": "Found the cause", "handoff": None, "decisions": 1, "parked": 1,
                        "goal": {"by_end": "the reminder names the right technician", "not_touching": "the layout",
                                 "checks": [{"text": "the test passes", "done": True, "proof": "npm test, 12 passed"},
                                            {"text": "the email shows Dana", "done": False, "proof": None}]}},
              "chat2": {"label": "Build", "step": "implement", "now": "", "handoff": "handoffs-chat2", "goal": None, "decisions": 0, "parked": 1}})
J = json.loads((SB / "group.json").read_text())
J["agents"].update(chat3={"role": "helper", "helper": True, "label": "Brainstorm", "after": "x"}, chat4={"role": "helper", "helper": True, "label": "Research"})
(SB / "group.json").write_text(json.dumps(J))
(SB / "notes").mkdir(exist_ok=True)
(SB / "notes" / "goal-proposed-chat3.md").write_bytes(b"**By the end:** the cases\n**How we'll know:**\n- [ ] five cases\n**Not touching:** the code\n")
cards_of = lambda: {n: bridge.goal_card(SB, n, json.loads((SB / "group.json").read_text())["agents"][n]) for n in ("chat1", "chat2", "chat3", "chat4")}
check("the Goal card: none once a goal is saved; empty for a session started plainly; filled from the proposal of one started from a file",
      cards_of(), {"chat1": None, "chat2": {"by_end": "", "checks": [], "not_touching": ""},
                   "chat3": {"by_end": "the cases", "checks": ["five cases"], "not_touching": "the code"}, "chat4": {"by_end": "", "checks": [], "not_touching": ""}})
check("a type that opens by itself has no Goal card", bridge.goal_card(SB, "chat9", {"step": "setup"}), None)
TOLD.clear()
sent =bridge.call("sloth-sb", SB, "goal_send", {"name": "chat3", "by_end": " the five  cases ", "checks": "five cases\n\n  the user agrees\n", "not_touching": "the code"})
check("Send writes the goal file itself in the owner's words, drops the proposal, and tells the session in one message",
      (sent["ok"], (SB / "docs" / "goals" / "chat3.md").read_text(), (SB / "notes" / "goal-proposed-chat3.md").exists(), TOLD, cards_of()["chat3"]),
      (True, "**By the end:** the five cases\n**How we'll know:**\n- [ ] five cases\n- [ ] the user agrees\n**Not touching:** the code\n", False,
       [["send", "sloth-sb-chat3", "[from the user, message 1] My goal for this session (saved as docs/goals/chat3.md):\nBy the end: the five cases\n"
         "How we'll know:\n- five cases\n- the user agrees\nNot touching: the code" + HANDS_ON]], None))
check("a goal with nothing by the end is not sent, and nothing is written",
      (bridge.call("sloth-sb", SB, "goal_send", {"name": "chat2", "by_end": "  "})["ok"], (SB / "docs" / "goals" / "chat2.md").exists()), (False, False))
bridge.call("sloth-sb", SB, "goal_send", {"name": "chat1", "by_end": "the reminder names the right technician", "checks": "the test passes\nthe email shows the name"})
check("editing a goal keeps a check's tick and proof while its words stay the same",
      (SB / "docs" / "goals" / "chat1.md").read_text(), "**By the end:** the reminder names the right technician\n**How we'll know:**\n"
      "- [x] the test passes\n  Proof: npm test, 12 passed\n- [ ] the email shows the name\n")
TOLD.clear()
check("Skip tells the session to write the goal from the owner's first message, and the Goal card goes",
      (bridge.call("sloth-sb", SB, "goal_skip", {"name": "chat4"})["ok"], [c[2] for c in TOLD], cards_of()["chat4"]),
      (True, ["[from the user, message 3] I skipped the Goal card: write this session's goal from my first message and save it (see Your goal first)." + HANDS_ON], None))
check("the parked list keeps decided items with their outcome beside the undecided ones",
      (len(bridge.call("sloth-sb", SB, "parked_list", {})["items"]), bridge.call("sloth-sb", SB, "parked_list", {})["decided"]),
      (2, [{"n": 4, "at": "2026-12-16", "by": "Plan", "text": "lint is slow", "outcome": "dropped"}]))
bridge.DB.add_progress(SB, kind="case", title="Times are in the technician's zone", state="assumed", session="chat1")
bridge.DB.with_task(SB, lambda c: bridge.DB.keep_step(c, {"id": "chat2", "step_id": "implement"}))
bridge.DB.add_progress(SB, kind="case", title="Old item from before sessions were kept", state="assumed", step="chat2")
TOLD.clear()
got = bridge.call("sloth-sb", SB, "progress_answer", {"id": "p-1", "answer": "  No, the  office zone "})
item = bridge.PI.listing(SB)["items"][0]
check("answering an assumed item sends it to the session that wrote it, straight to its terminal, and keeps the answer on the item, sent",
      (got, TOLD, item["answer"], item["answer_waiting"], item["state"], bridge.PI.answers_waiting(SB, "chat1")),
      ({"ok": True, "status": "Sent to Plan."}, [["send", "sloth-sb-chat1", "[from the user, assumption] About your assumption \"Times are in the technician's zone\": No, the office zone"]],
       "No, the office zone", 0, "assumed", ""))
with mock.patch.object(bridge.ST, "tell_terminal", return_value=False):
    got = bridge.call("sloth-sb", SB, "progress_answer", {"id": "p-2", "answer": "Yes"})
check("an old item with no session goes to the session its step names; one that cannot be sent now waits for that session's next prompt, once",
      (got, bridge.PI.answers_waiting(SB, "chat1"), bridge.PI.answers_waiting(SB, "chat2"), bridge.PI.answers_waiting(SB, "chat2")),
      ({"ok": True, "status": "Build gets your answer at its next message: Build is not running"}, "",
       "About your assumption \"Old item from before sessions were kept\": Yes", ""))
with mock.patch.object(bridge.ST, "tell_terminal", side_effect=TimeoutError):
    got = bridge.call("sloth-sb", SB, "progress_answer", {"id": "p-2", "answer": "Maybe"})
check("an answer that may have arrived is not sent a second time at the next message, and the user is told to look",
      (got["status"].partition(". ")[2], bridge.PI.answers_waiting(SB, "chat2")), ("Your message may have arrived: look at the session before you send it again.", ""))
check("an empty answer, or an item that is not assumed, is not sent",
      (bridge.call("sloth-sb", SB, "progress_answer", {"id": "p-1", "answer": "  "})["ok"],
       bridge.call("sloth-sb", SB, "progress_answer", {"id": "p-9", "answer": "x"})["ok"]), (False, False))
pr_before = bridge.call("sloth-sb", SB, "pull_requests", {})["pull_requests"]
(SB / "published.json").write_text(json.dumps({"at": "2026-12-16T09:00:00Z", "pull_requests": ["https://github.com/acme/app/pull/31"]}))
check("the status bar's pull requests: the one Publish opened once it did, and none before",
      (pr_before, bridge.call("sloth-sb", SB, "pull_requests", {})["pull_requests"]), ([], [{"url": "https://github.com/acme/app/pull/31", "number": 31, "title": "", "state": ""}]))
check("a line to a session waits for its reply until a note comes after it",
      [u["n"] for u in bridge.R.unanswered([{"at": "2026-12-06T09:00:30Z", "from": "chat1", "kind": "info", "text": "x"}],
                                           [{"at": "2026-12-06T09:00:00Z", "text": "a", "to": "chat1"}, {"at": "2026-12-06T09:01:00Z", "text": "b", "to": "chat1"}], "2026-12-06T10:00:00Z")], [2])
bridge.CL.group_sh = lambda issue, g, args, timeout=120: ASKED.append(args) or (0, "ok\n", "")
bridge.DB.add_word(SB, word="the local", meaning="the check ai_sloth runs on this machine", by="user", state="kept")
for k in "abcdefg":
    bridge.DB.add_word(SB, word=f"word{k}", meaning=f"meaning {k}", by="user", state="kept")
bridge.call("sloth-sb", SB, "send", {"line": "Run the local before you push", "role": "chat1"})
sent = bridge.R.jsonl(SB / "talk-sent.jsonl")
check("a message using a saved word gets its meaning under it for the session; the user's line is kept as typed, with the word",
      (TOLD[-1][2], sent[-1]["text"], sent[-1]["words"], bridge.chat_items([], sent, [], None, lambda b, t: b)[-1]["words"]),
      (f"[from the user, message {len(sent)}] Run the local before you push\n[words from ai_sloth]\nWord: the local means the check ai_sloth runs on this machine{HANDS_ON}",
       "Run the local before you push", ["the local"], ["the local"]))
bridge.call("sloth-sb", SB, "send", {"line": "Is local fine?", "role": "chat1"})
sent = bridge.R.jsonl(SB / "talk-sent.jsonl")
check("a message with no saved word is sent exactly as typed: \"local\" alone does not match the word \"the local\"",
      (TOLD[-1][2], "words" in sent[-1], "words" in bridge.chat_items([], sent, [], None, lambda b, t: b)[-1]),
      (f"[from the user, message {len(sent)}] Is local fine?{HANDS_ON}", False, False))
bridge.call("sloth-sb", SB, "send", {"line": "worda wordb wordc wordd worde wordf wordg", "role": "chat1"})
check("at most 6 meanings go with one message", TOLD[-1][2].count("\nWord: "), 6)
bridge.CL.group_sh = real_group_sh
bridge.ST.tell_terminal = real_tell

TERMINALS = """
const [address, answer, heard] = process.argv.slice(1);
require('net').createServer((c) => { let said = '';
  c.on('error', () => {}).on('data', (d) => { said += d; if (!said.endsWith('\\n')) return; require('fs').appendFileSync(heard, said); if (answer) c.end(answer + '\\n'); });
}).listen(address, () => console.log('up'));
setTimeout(() => process.exit(1), 60000).unref();"""
SOCKETS = Path(tempfile.mkdtemp(prefix="slt.", dir=None if bridge.system.WINDOWS else "/tmp"))
LONG = "Say \"it's\" & 100% of C:\\new\\table | done\nsecond line é ❯\n" + "x" * 40000


def sent_to_terminals(answer: str, *lines: str, role: str = "chat1") -> tuple[list, list, list]:
    address = rf"\\.\pipe\slt-{os.getpid()}-{SOCKETS.name}" if bridge.system.WINDOWS else str(SOCKETS / "pty.sock")
    (SOCKETS / "pty.sock").unlink(missing_ok=True)
    heard = SOCKETS / "heard.jsonl"
    heard.write_bytes(b"")
    before = len(bridge.R.jsonl(SB / "talk-sent.jsonl"))
    with subprocess.Popen([shutil.which("node"), "-e", TERMINALS, address, answer, str(heard)], stdout=subprocess.PIPE, encoding="utf-8") as host:
        host.stdout.readline()
        with mock.patch.dict(os.environ, {"AI_SLOTH_PTY_SOCK": address}), mock.patch.object(bridge.R, "HC", bridge.R.HC_OWN), mock.patch.object(subprocess, "Popen", side_effect=AssertionError("started a program")):
            os.environ.pop("HC")
            said = [bridge.call("sloth-sb", SB, "send", {"line": line, "role": role}) for line in lines]
        host.kill()
    asked = [json.loads(line) for line in heard.read_text(encoding="utf-8").splitlines()]
    return said, [a for a in asked if a["cmd"] != "read"], bridge.R.jsonl(SB / "talk-sent.jsonl")[before:]


DRAWN = '{"ok":true,"text":"ready"}'
said, heard, kept = sent_to_terminals(DRAWN, LONG)
check("a message reaches the terminal program word for word, longer than a command line may be, and no Python is started for it",
      (said, [(h["cmd"], h["name"], h["text"].split("] ", 1)[1]) for h in heard], [k["text"] for k in kept]),
      ([{"ok": True, "status": "Sent."}], [("send", "sloth-sb-chat1", LONG + HANDS_ON)], [LONG]))
check("a session that is not running is named, and its message is not kept as sent", sent_to_terminals('{"ok":false,"error":"it ended"}', "Hello")[::2],
      ([{"ok": False, "status": "Not sent to the chat: Plan is not running"}], []))
TRUST_NOW = f"{RULE}\n Trust this folder?\n\n C:\\work\\shop\n\n Files here can run code without asking. Learn more\n\n ❯ No, exit\n   Yes, I trust this folder\n\n enter to confirm · esc to cancel"
check("while the session asks a question in its terminal nothing is typed there: Enter would pick No, exit and end it",
      sent_to_terminals(json.dumps({"ok": True, "text": TRUST_NOW}), "Hello"),
      ([{"ok": False, "status": "Not sent to the chat: Plan is waiting for an answer. Answer its question in the chat first, then send this again"}], [], []))
check("Claude Code 2.1.358's trust question: both choices, and Down then Enter for Yes",
      (bridge.prompt_in(TRUST_NOW)["options"], bridge.prompt_in(TRUST_NOW)["keys"]["2"]), ([("1", "No, exit"), ("2", "Yes, I trust this folder")], ["down", "enter"]))
with mock.patch.object(bridge.R, "HC", bridge.R.HC_OWN), mock.patch.object(bridge.R, "hc_run", return_value=(0, TRUST_NOW)) as read:
    check("the screen is read only once the session has drawn one, within the time a read may take, so a message is never lost to its first question",
          (bridge.to_session("sloth-sb", SB, "chat1", "x")[0], read.call_args.args[0][1:3], bridge.FIRST_SCREEN_LIMIT < bridge.R.HC_TIMEOUT),
          (1, ("--drawn", str(bridge.FIRST_SCREEN_LIMIT)), True))
with mock.patch.object(bridge, "SEND_LIMIT", 0.5), mock.patch.object(bridge.R, "HC_TIMEOUT", 0.5):
    said, heard, kept = sent_to_terminals("", "First", "Second")
check("a terminal program that never answers holds up no later message; the user is told the message may have arrived, not that the session stopped",
      (said, len(heard), kept), ([{"ok": False, "status": "No answer from the session in 0.5 seconds. Your message may have arrived: look at the session before you send it again."}] * 2, 2, []))
with mock.patch.object(bridge.ST.subprocess, "run", side_effect=subprocess.TimeoutExpired("hc", 1)):
    check("another terminal command that takes too long is told apart the same way", bridge.to_session("sloth-sb", SB, "chat1", "x")[0], 124)
check("the other callers of tell_terminal still hear only yes or no", bridge.ST.tell_terminal.__kwdefaults__, {"seconds": None})
kept_group = (SB / "group.json").read_text(encoding="utf-8")
ended = json.loads(kept_group)
ended["agents"]["chat1"]["ended"] = "2026-12-24T00:00:00Z"
(SB / "group.json").write_text(json.dumps(ended), encoding="utf-8")
check("an ended session, or one the task does not have, is refused before its terminal is asked",
      [sent_to_terminals(DRAWN, "Hello", role=r) for r in ("chat1", "chat99")], [([{"ok": False, "error": "this task has no session of that name."}], [], [])] * 2)
(SB / "group.json").write_text(kept_group, encoding="utf-8")
shutil.rmtree(SOCKETS, ignore_errors=True)


def chat1_label() -> str:
    return json.loads((QA / "group.json").read_text())["agents"]["chat1"]["label"]


check("the user renames a chat: trimmed and kept in group.json; over 40 characters, a new line or a name that is no chat is refused and changes nothing; an empty name picks one of its type's names",
      (bridge.call("sloth-qa", QA, "helper_rename", {"name": "chat1", "label": "  Build flakes  "}), chat1_label(),
       bridge.call("sloth-qa", QA, "helper_rename", {"name": "chat1", "label": "x" * 41})["ok"], bridge.call("sloth-qa", QA, "helper_rename", {"name": "chat1", "label": "a\nb"})["ok"],
       bridge.call("sloth-qa", QA, "helper_rename", {"name": "step2", "label": "Plan"})["ok"], chat1_label(), bridge.call("sloth-qa", QA, "helper_rename", {"name": "chat1", "label": "x" * 40})["ok"],
       bridge.call("sloth-qa", QA, "helper_rename", {"name": "chat1", "label": " "})["ok"],
       chat1_label() in json.loads((bridge.SKILL / "steps" / "implement.json").read_text())["names"]),
      ({"ok": True, "status": "Renamed."}, "Build flakes", False, False, False, "Build flakes", True, True, True))
names = [bridge.call("sloth-qa", QA, "session_name", {"type": t}) for t in ("brainstorm", "Plan")]
check("session_name: the name an unnamed session would get, from its type's names; a type that is no step id is refused",
      (names[0]["ok"] and names[0]["name"] in json.loads((bridge.SKILL / "steps" / "brainstorm.json").read_text())["names"], names[1]["ok"]), (True, False))

AB = D / "sloth-ab"
AB.mkdir()
(AB / "group.json").write_text(json.dumps({"front": "ai_sloth", "agents": {"chat1": {"role": "helper", "helper": True}, "chat2": {"role": "helper", "helper": True}}}))
(AB / "progress.jsonl").write_text("".join(json.dumps(r) + "\n" for r in (
    {"at": "2026-12-19T10:00:00Z", "agent": "chat1", "parent": None, "working_on": "Reading", "state": "working"},
    {"at": "2026-12-19T10:00:01Z", "agent": "chat1/docs", "parent": "chat1", "working_on": "reading progress.js", "state": "working"},
    {"at": "2026-12-19T10:00:02Z", "agent": "chat2/x", "parent": "chat2", "working_on": "other", "state": "working"},
    {"at": "2026-12-19T10:00:03Z", "agent": "chat1/docs", "parent": "chat1", "working_on": "read progress.js", "state": "done"})))
check("agents_board: a session's background agents, each with its newest row; the session's own row and other sessions' agents are left out; a name that is no session is refused",
      ([(r["agent"], r["working_on"], r["state"]) for r in bridge.call("sloth-ab", AB, "agents_board", {"role": "chat1"})["agents"]],
       bridge.call("sloth-ab", AB, "agents_board", {"role": "nobody"})["ok"]),
      ([("chat1/docs", "read progress.js", "done")], False))

(BK / "w.txt").write_bytes(b"one\n")
ggit(BK, "add", "w.txt")
ggit(BK, "config", "core.autocrlf", "true")
(BK / "w.txt").write_bytes(b"uno\r\n")
with mock.patch.object(bridge.system, "WINDOWS", True):
    check("Windows: a path goes to the window with forward slashes, no path stays no path",
          (bridge.slashed("C:\\work\\app"), bridge.slashed(None), bridge.slashed("")), ("C:/work/app", None, ""))
    back = {"repo": str(BK).replace("/", "\\")}
    check("Windows: a repository named with backslashes is this group's repository",
          "error" in bridge.call("g", BG, "scm_remotes", back), False)
    check("Windows: Stage block stores the line ends git stores, not the ones on disk",
          (bridge.call("g", BG, "scm_stage_block", {**back, "path": "w.txt", "change": {**dict.fromkeys(bridge.SCM.BLOCK_KEYS, 1), "before": ["one"], "after": ["uno"]}})["ok"],
           bridge.blob(str(BK), ":w.txt")), (True, b"uno\n"))
with mock.patch.object(bridge.system, "WINDOWS", False):
    check("a path with a backslash is left alone on the other systems", bridge.slashed("/w/a\\b"), "/w/a\\b")
check("a file:// address becomes its path", bridge.local_path("file:///w/a%20b.png"), str(Path("/w/a b.png")))
ggit(BK, "config", "--unset", "core.autocrlf")
(BK / ".gitignore").write_bytes(b"*.log\r\n")
(BK / "junk.bin").write_bytes(b"x")
check("Add to .gitignore keeps the file's line ends",
      (bridge.call("g", BG, "scm_ignore", {"repo": str(BK), "paths": ["junk.bin"]})["ok"], (BK / ".gitignore").read_bytes()), (True, b"*.log\r\njunk.bin\r\n"))



def mode_task(name: str, origin: str) -> Path:
    work, group = D / f"{name}-work", D / f"sloth-{name}"
    (work / ".git").mkdir(parents=True)
    (work / ".git/config").write_text(f'[remote "origin"]\n\turl = {origin}\n')
    group.mkdir()
    (group / "group.json").write_text(json.dumps({"front": "ai_sloth", "cwd": {"coordinator": str(work)}, "agents": {"chat1": {"helper": True}}}))
    return group


def told_after(group: Path, **more: str) -> str:
    with mock.patch.object(bridge.ST, "tell_terminal", return_value=True) as told:
        bridge.call(group.name, group, "send", {"line": "Go on", "role": "chat1", **more})
    return told.call_args.args[2]


SHOP, CLONE = mode_task("shop", "https://git.example/me/shop.git"), mode_task("clone", "git@git.example:me/shop.git")
BLOG = mode_task("blog", "https://git.example/me/blog.git")


def modes_now() -> list[str]:
    return [bridge.call(g.name, g, "mode_get", {})["mode"] for g in (SHOP, CLONE, BLOG)]


got = bridge.call("sloth-shop", SHOP, "mode_get", {})
check("a new project works as Hands on; the window gets the three modes and the project's name",
      (modes_now(), [m["label"] for m in got["modes"]], got["projects"], got["problem"]), (["careful"] * 3, ["Hands on", "Balanced", "Break and fix"], ["shop"], None))
check("a message ends with the mode, then the reply length; the kept line is only what the user typed",
      (told_after(SHOP, length="short"), bridge.R.jsonl(SHOP / "talk-sent.jsonl")[-1]["text"]),
      (f"[from the user, message 1] Go on{HANDS_ON}\nReply length: short", "Go on"))
said = bridge.call("sloth-shop", SHOP, "mode_set", {"mode": "free"})
check("a picked mode holds for the project's own folder, not for another clone or project, and the next message carries it",
      (said["ok"], said["mode"]["mode"], modes_now(), told_after(SHOP), told_after(BLOG)),
      (True, "free", ["free", "careful", "careful"], "[from the user, message 2] Go on\nWorking mode: Break and fix", f"[from the user, message 1] Go on{HANDS_ON}"))
for step, may in (("normal", False), ("implement", True)):
    (SHOP / "group.json").write_text(json.dumps({"front": "ai_sloth", "cwd": {"coordinator": str(D / "shop-work")}, "agents": {"chat1": {"helper": True, "step": step}}}))
    check(f"the window can say whether the open session may change code: {step}", bridge.call("sloth-shop", SHOP, "mode_get", {"role": "chat1"})["session_changes_code"], may)
    check(f"and the session list says it too: {step}", bridge.team("sloth-shop", SHOP)["chats"][0]["changes_code"], may)
said = bridge.call("sloth-shop", SHOP, "mode_set", {"mode": "wild"})
check("a mode that does not exist is refused in words and changes nothing", (said["ok"], said["status"].startswith("Not changed: "), said["mode"]["mode"]), (False, True, "free"))
(SHOP / "group.json").write_text(json.dumps({"cwd": {"coordinator": str(D / "shop-work")}, "agents": {"chat1": {"helper": True}}}))
check("a task that is not ai_sloth's gets no mode line", told_after(SHOP), "[from the user, message 3] Go on")

YAANA_APP, YAANA_PROGRAM = D / "yaana/app.json", D / "yaana/fake.py"


def yaana(cmd: str, **more: bool) -> tuple:
    r = bridge.call("sloth-shop", SHOP, cmd, more)
    return r.get("ok"), *(r["yaana"][k] for k in ("installed", "found", "on"))


check("no Yaana on this computer: off, not installed, and it cannot be turned on or opened",
      (yaana("yaana_get"), yaana("yaana_set", on=True), yaana("yaana_open")), ((None, False, False, False), (False, False, False, False), (False, False, False, False)))
YAANA_APP.parent.mkdir()
YAANA_PROGRAM.write_text("import json, sys\nfrom pathlib import Path\nPath(__file__).with_name(sys.argv[1]).touch()\nprint(json.dumps({'text': ''}))\n")
YAANA_APP.write_text(json.dumps({"command": [sys.executable, str(YAANA_PROGRAM)], "version": 1}))
check("Yaana set up: off until the user turns it on; Open starts Yaana's own page; off again",
      (yaana("yaana_get"), yaana("yaana_set", on=True), yaana("yaana_open"), (D / "yaana/open").exists(), yaana("yaana_set", on=False)),
      ((None, True, True, False), (True, True, True, True), (True, True, True, True), True, (True, True, True, False)))
YAANA_PROGRAM.write_text("raise SystemExit(3)")
said = bridge.call("sloth-shop", SHOP, "yaana_open", {})
check("Yaana that stops with an error is said in words", (said["ok"], "exit 3" in said["status"]), (False, True))

print(f"\n{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
