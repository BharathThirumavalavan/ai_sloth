#!/usr/bin/env python3
"""The bridge's own rules, tested directly with the stand-in for herdr: which question is on a session's screen, which
keys choose each of its options, which step a task is at, and which repositories show as changed.
Run with claude-group's python (it has the libraries the notes are rendered with):
  ~/.local/share/claude-group/venv/bin/python test/test_bridge.py"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
D = Path(tempfile.mkdtemp(prefix="sloth-bridge-", dir=os.environ.get("SLOTH_TEST_TMP")))
os.environ.update(HC=str(HERE / "fake_hc.py"), FAKE_HC_DIR=str(D))
sys.path.insert(0, str(HERE.parent))
import bridge  # noqa: E402  after HC is set: group_read.py reads it once, when loaded

RULE = "─" * 40
TRUST = f"{RULE}\n Accessing workspace:\n /home/someone/project\n Is this a project you trust?\n\n ❯ No, exit\n   Yes, I trust this folder\n\n Enter to confirm · Esc to cancel\n"
THREE = f"{RULE}\n Pick a model\n   Opus\n ❯ Sonnet\n   Haiku\n   Enter to confirm · Esc to exit\n"
NUMBERED = "● Bash(npm install date-fns)\n  Do you want to proceed?\n  ❯ 1. Yes\n    2. Yes, and don't ask again for npm install\n    3. No\n"
LIST_ABOVE = ("● Here is what I will do:\n  1. Delete the old table\n  2. Rename the column\n  3. Rebuild the index\n  4. Drop the backups\n\n"
              "● Bash(rm -rf build)\n  Do you want to proceed?\n  ❯ 1. Yes\n    2. Yes, and don't ask again for rm commands in\n       /home/someone/project\n    3. No\n")
INPUT_BOX = f"● Done.\n{RULE}\n❯ a line the user is typing\n{RULE}\n  ? for shortcuts\n"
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

# ---- which question is on the screen ----------------------------------------------------------------------------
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
check("one option alone is not a list", bridge.R.menu_of(lines(f"{RULE}\n Title\n ❯ Only one\n Enter to confirm\n")), None)

# ---- which keys choose an option, and which prompt an answer is for --------------------------------------------
screen("tester", THREE)
check("keys for a cursor list: arrows from where the cursor is, then Enter",
      bridge.prompt_on("g", "tester")[1]["keys"], {"1": ["up", "enter"], "2": ["enter"], "3": ["down", "enter"]})
screen("builder", NUMBERED)
first = bridge.prompt_on("g", "builder")[1]
check("keys for a numbered prompt: the option's own number", (first["keys"], first.get("menu")), ({"1": ["1"], "2": ["2"], "3": ["3"]}, None))
check("what the window gets leaves the keys out", sorted(bridge.peek("g", D, "builder")["prompt"]), ["id", "options", "question"])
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
screen("coordinator", INPUT_BOX, "idle")
check("no prompt while the session shows its input line", bridge.prompt_on("g", "coordinator")[1], None)
(D / "g-tester.screen").write_text(TRUST)  # herdr still hands out the last screen of a session that has ended
check("a session that is not running shows no screen and no prompt, whatever its last screen was",
      (bridge.prompt_on("g", "tester"), bridge.peek("g", D, "tester")), (("", None), {"lines": [], "prompt": None}))
check("an answer to a session that is not running is refused and presses no key",
      (bridge.answer("g", D, "tester", "2", "any"), calls()), ({"ok": False, "status": "Not sent: the tester is not running."}, []))

# ---- sending ---------------------------------------------------------------------------------------------------
check("the line that tells a session what was attached",
      bridge.attached([{"path": "/g/attachments/1-a.png", "kind": "image", "frames": []},
                       {"path": "/g/attachments/2-b.mp4", "kind": "video", "frames": ["/g/attachments/3-b-still-1.jpg"]}]),
      "\n[attached by the user, open each with the Read tool: image /g/attachments/1-a.png; "
      "video /g/attachments/2-b.mp4 (still frames from it, in order: /g/attachments/3-b-still-1.jpg)]")
check("no attachments, no extra line", bridge.attached([]), "")
screen("coordinator", TRUST)
G = D / "g"
G.mkdir()
check("a line is not typed into a question the coordinator is asking",
      (bridge.send("g", G, "fix the login bug"), calls(), (G / "talk-sent.jsonl").exists()),
      ({"ok": False, "status": "Not sent. Answer the coordinator's question first: the amber line above."}, [], False))

# ---- which step a task is at -----------------------------------------------------------------------------------
(G / "group.json").write_text(json.dumps({"roles": ["coordinator"], "cwd": {"coordinator": str(D)}}))
(G / "prs.json").write_text(json.dumps([{"number": 7, "state": "MERGED", "url": "https://example.com/pr/7"}]))
check("a fresh task is at Pre-plan even when its folder's old pull requests are merged", bridge.state("sloth-g", G)["stage"], 0)
(G / "plan-approvals.jsonl").write_text(json.dumps({"version": 1, "at": "2026-11-18T10:00:00Z", "text": "yes"}) + "\n")
check("once the user has agreed a plan, a merged pull request means Done", bridge.state("sloth-g", G)["stage"], 5)
(G / "points").mkdir()
(G / "points" / "1.md").write_text("Approved for local edits: now\n")
check("the window is told when each step that has begun did so (here only Build: edits were approved; no plan file, no reports)",
      [bool(t) for t in bridge.state("sloth-g", G)["stage_at"]], [False, False, True, False, False, False])
check("an ai_sloth task is named without its prefix", [bridge.state("sloth-g", G)[k] for k in ("brand", "name")], ["ai_sloth", "g"])

# ---- which repositories show as changed ------------------------------------------------------------------------
W = D / "work"
for name, change in (("backend", True), ("frontend", False)):
    r = W / name
    r.mkdir(parents=True)
    git = lambda *a: subprocess.run(["git", "-C", str(r), "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", *a],
                                    check=True, capture_output=True)
    git("init", "-q")
    (r / "a.txt").write_text("one\n")
    git("add", ".")
    git("commit", "-q", "-m", "start")
    if change:
        (r / "a.txt").write_text("one\ntwo\n")
(G / "group.json").write_text(json.dumps({"roles": ["coordinator"], "cwd": {"coordinator": str(W)}}))
screen("coordinator", INPUT_BOX, "idle")
check("the folder the task was started in: a repository with changes shows, one with none is left out",
      bridge.team("g", G)["changes"], [("repo", "backend", 1), ("file", str(W / "backend"), "a.txt", "M", "1", "0", 0)])
(W / "backend" / "a.txt").write_text("one\n")
check("no repository has changes: an empty list, not the repositories' names", bridge.team("g", G)["changes"], [])
# ---- one changed file's diff: only a file of the repository, by the file page's own rules for secrets
B = str(W / "backend")
(D / "outside.txt").write_text("private line\n")
(W / "backend" / "a.txt").write_text("one\ntwo\n")
(W / "backend" / "settings.yml").write_text("name: reminders\npassword: abcdefgh#TAIL\n")
(W / "backend" / "deploy.pem").write_text("not a real key\n")
os.symlink(D / "outside.txt", W / "backend" / "link.txt")
check("a changed file's diff", (lambda r: (r["one"], r["add"], r["rem"]))(bridge.diff("g", G, B, "a.txt")), ([(1, " ", "one"), (2, "+", "two")], 1, 0))
for name, path in (("a path that leads outside the repository", "../../outside.txt"), ("a full path outside it", str(D / "outside.txt")), ("a link that leads outside it", "link.txt")):
    check(f"diff: {name} is refused in words, as a new file too", bridge.diff("g", G, B, path, "A"), {"error": f"{path} is outside this folder, so it is not shown."})
    check(f"diff: {name} is not read by the terminal app's reader either", bridge.R.file_diff(B, path, "A"), "")
check("diff: a letter that is not a kind of change is refused", bridge.diff("g", G, B, "a.txt", "--output=x"), {"error": "not a kind of change this window knows"})
check("diff: a file named like a secret is locked, as on the file page", bridge.diff("g", G, B, "deploy.pem", "A"),
      {"error": "deploy.pem is not shown: it looks like a secret (an environment file, a key, or something in a credentials folder)."})
check("diff: a secret's value in a changed settings file is dots, as on the file page", bridge.diff("g", G, B, "settings.yml", "A")["one"],
      [(1, "+", "name: reminders"), (2, "+", "password: ••••••••")])
# ---- a session a request names is one of this task's own
screen("b-coordinator", NUMBERED)  # another task's terminal whose name starts with this task's id: g-b-coordinator
(G / "group.json").write_text(json.dumps({"roles": ["coordinator"], "cwd": {"coordinator": str(W)}}))
NO = {"ok": False, "error": "this task has no session of that name."}
check("a request that names a session the task does not have is refused: its screen is not read, nothing is typed or sent to it",
      [bridge.call("g", G, "peek", {"role": "b-coordinator"}), bridge.call("g", G, "send", {"line": "hello", "role": "b-coordinator"}),
       bridge.call("g", G, "answer", {"role": "b-coordinator", "n": "1", "prompt_id": bridge.prompt_on("g", "b-coordinator")[1]["id"]}), calls()], [NO, NO, NO, []])
screen("coordinator", INPUT_BOX, "idle")
check("a request for one of the task's own sessions, or for none, goes on as before",
      [bridge.call("g", G, "peek", {"role": "coordinator"})["prompt"], bridge.call("g", G, "send", {"line": "hello"})["ok"], len(calls())], [None, True, 1])
(G / "group.json").write_text(json.dumps({"roles": ["coordinator"], "cwd": {"coordinator": str(D / 'hc-none')}}))
check("a folder that holds no repository: no Changes list at all", bridge.team("g", G)["changes"], None)

# ---- approval cards (ai_sloth tasks) -----------------------------------------------------------------------------
S = D / "sloth-t"
S.mkdir()
(S / "group.json").write_text(json.dumps({"front": "ai_sloth", "roles": ["coordinator"], "cwd": {"coordinator": str(D)}}))
(S / "plan.md").write_text("version: 1\nwritten: 2026-11-18T10:00:00Z\n---\n**What I understood:** x\n")
(D / "states.json").write_text(json.dumps({"coordinator": "idle"}))
(D / "sloth-t-coordinator.screen").write_text(INPUT_BOX)
(D / "calls.jsonl").unlink(missing_ok=True)
SPEC = {"type": "approval", "kind": "implement", "title": "Build plan version 1: 1 change", "why": "Nothing is built before you approve", "scope": "main issue",
        "what_will_happen": ["The team makes the change on this machine only"], "what_else_changes": [], "exact": {"plan_version": 1, "areas": [{"repo": "work", "files": ["a.js"], "change": "x"}]}}
one = bridge.C.new(S, SPEC)
check("a card gets an id, a version and the fingerprint of what will be done", (one["id"], one["version"], len(one["hash"])), ("c1", 1, 64))
shown = bridge.state("sloth-t", S)
check("the window is given the card, waiting, and its place in the chat is the inbox row's", ([(c["id"], c["state"], c["newest"]) for c in shown["cards"]], shown["sloth"]), ([("c1", "waiting", True)], True))
check("a typed yes approves nothing while a card waits: it is not sent",
      (bridge.send("sloth-t", S, "yes"), calls(), (S / "plan-approvals.jsonl").exists()),
      ({"ok": False, "status": "Not sent: a typed yes approves nothing here. Use Approve on the card (Build plan version 1: 1 change)."}, [], False))
check("an answer naming other content than the card on screen is refused", (bridge.card_answer("sloth-t", S, "c1", 1, "0" * 64, "approve")["ok"], (S / "card-answers.jsonl").exists()), (False, False))
check("Change needs the user's words", bridge.card_answer("sloth-t", S, "c1", 1, one["hash"], "change")["status"], "Say what to change, then press Change again.")
two = bridge.C.new(S, {**SPEC, "title": "Build plan version 1: smaller"}, "c1")
check("an answer to a version that was replaced is refused", (bridge.card_answer("sloth-t", S, "c1", 1, one["hash"], "approve")["ok"], (S / "card-answers.jsonl").exists()), (False, False))
got = bridge.card_answer("sloth-t", S, "c1", 2, two["hash"], "approve")
check("Approve on the newest version is recorded, tells the coordinator, and is the plan's yes",
      (got, calls(), [(r["version"], r["text"]) for r in bridge.R.jsonl(S / "plan-approvals.jsonl")]),
      ({"ok": True, "told": True, "kind": "implement", "status": "Approved: Build plan version 1: smaller."},
       [["send", "sloth-t-coordinator", "[from the user, card c1 version 2 (implement)] Approve"]], [(1, "approved card c1 version 2")]))
check("a card is answered once", (bridge.card_answer("sloth-t", S, "c1", 2, two["hash"], "reject")["ok"], len(bridge.R.jsonl(S / "card-answers.jsonl"))), (False, 1))
check("with no card waiting, a yes is an ordinary message", bridge.send("sloth-t", S, "yes")["status"], "Sent to the coordinator.")
(S / "cards" / "c1.v2.json").write_text((S / "cards" / "c1.v2.json").read_text().replace('"a.js"', '"everything.js"'))
check("a card whose action was changed in its file after it was issued shows as invalid: the approval does not carry over", [(c["version"], c["state"]) for c in bridge.state("sloth-t", S)["cards"]], [(1, "replaced"), (2, "invalid")])

# ---- vibe mode: "Approve always" for a kind of card. Only the window's own process may say so (the vibe argument) ----
bridge.R.SET.CONFIG = D / "config.json"  # the user's own settings never reach a test: none here means the defaults
V = D / "sloth-v"
V.mkdir()
(D / "presets" / "chat").mkdir(parents=True)  # a Slack card needs a preset that connects Slack
(D / "presets" / "chat" / "preset.json").write_text(json.dumps({"connections": {"task_platform": None, "messages": "slack", "tools": []}}))
(V / "group.json").write_text(json.dumps({"front": "ai_sloth", "preset": "chat", "roles": ["coordinator"], "cwd": {"coordinator": str(D)}}))
(D / "sloth-v-coordinator.screen").write_text(INPUT_BOX)
(D / "calls.jsonl").unlink(missing_ok=True)


def message(text):
    return {"type": "approval", "kind": "slack-message", "title": "Tell the channel", "why": "It is merged", "scope": "main issue", "what_will_happen": ["Send the message"],
            "what_else_changes": [], "exact": {"channel": "C1", "channel_name": "#rel", "text": text, "account": "your own Slack account"}}


def answered(g):
    return [(r["id"], r["choice"], r["by"]) for r in bridge.R.jsonl(g / "card-answers.jsonl")]


m1 = bridge.C.new(V, message("one"))
check("hands-on is the start: the state names each kind's permission, and no card is automatic",
      (bridge.state("sloth-v", V)["permissions"], [c["auto"] for c in bridge.state("sloth-v", V)["cards"]]),
      ({"implement": "ask", "commit": "ask", "push": "ask", "linear-comment": "ask", "slack-message": "ask"}, [False]))
check("the window does not approve a card of a kind the user has not approved always",
      (bridge.card_answer("sloth-v", V, "c1", 1, m1["hash"], "approve", vibe={"always": ["commit"], "grant": False}), answered(V)),
      ({"ok": False, "status": "Not approved always: You have not chosen Approve always for slack-message cards. Answer this card yourself."}, []))
got = bridge.card_answer("sloth-v", V, "c1", 1, m1["hash"], "approve", vibe={"always": [], "grant": True})
check("Approve always on a card approves that card as the user's own click, and says which kind was approved",
      (got["ok"], got["kind"], got["status"], answered(V)), (True, "slack-message", "Approved: Tell the channel.", [("c1", "approve", "window")]))
m2 = bridge.C.new(V, message("two"))
got = bridge.card_answer("sloth-v", V, "c2", 1, m2["hash"], "approve", vibe={"always": ["slack-message"], "grant": False})
check("a later card of that kind is approved by the window: marked automatic, with its own fingerprint, and the coordinator is told it was automatic",
      (got["status"], answered(V)[-1], bridge.R.jsonl(V / "card-answers.jsonl")[-1]["hash"] == m2["hash"], [c["auto"] for c in bridge.state("sloth-v", V)["cards"]], calls()[-1][2]),
      ("Approved automatically: Tell the channel.", ("c2", "approve", "always"), True, [False, True],
       "[from the user, card c2 version 1 (slack-message)] Approve (automatic: the user's position for this run approves slack-message cards)"))
m3 = bridge.C.new(V, message("three"))
check("only an approval can be automatic", bridge.card_answer("sloth-v", V, "c3", 1, m3["hash"], "reject", vibe={"always": ["slack-message"], "grant": False})["status"],
      "Not approved always: Only an approval can be given always. Answer this card yourself.")
(V / "v.json").write_text(json.dumps({"overrides": {"permissions": {"slack-message": "ask-each-time"}}}))
each = "Not approved always: This task's permissions ask for every slack-message card each time. Answer this card yourself."
check("a kind the task's permissions ask for each time is never approved always: not by a click, not by the window",
      ([bridge.card_answer("sloth-v", V, "c3", 1, m3["hash"], "approve", vibe={"always": ["slack-message"], "grant": g})["status"] for g in (True, False)],
       bridge.state("sloth-v", V)["permissions"]["slack-message"], len(answered(V))), ([each, each], "ask-each-time", 2))
check("the user's own Approve still works for it", (bridge.card_answer("sloth-v", V, "c3", 1, m3["hash"], "approve")["ok"], answered(V)[-1]), (True, ("c3", "approve", "window")))
(V / "v.json").write_text(json.dumps({"overrides": {"permissions": {"slack-message": "deny"}}}))
check("a kind the task's permissions deny cannot be asked for at all", bridge.C.new(V, message("four")),
      {"problems": ["This task's permissions deny every slack-message card (the user's settings). It cannot be asked for here: tell the user in a note."]})
(V / "v.json").write_text("{not json")
check("permissions that cannot be read loosen nothing: every kind is asked each time", set(bridge.state("sloth-v", V)["permissions"].values()), {"ask-each-time"})
(V / "v.json").unlink()
# a push to a repository's main branch is asked every time, in vibe mode too; a push to another branch may be approved always
R = D / "pushrepo"
subprocess.run(["git", "init", "-q", "-b", "main", str(R)], check=True)
subprocess.run(["git", "-C", str(R), "-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "--allow-empty", "-m", "one"], check=True)
subprocess.run(["git", "-C", str(R), "branch", "feature"], check=True)
sha = subprocess.run(["git", "-C", str(R), "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip()


def push(branch):
    return {"type": "approval", "kind": "push", "title": f"Push to {branch}", "why": "The work is committed", "scope": "main issue", "what_will_happen": ["Push the commit"],
            "what_else_changes": [], "exact": {"repo": str(R), "remote": "origin", "commit": sha, "branch": branch}}


p1 = bridge.C.new(V, push("main"))
check("a push to main is asked every time: Approve always is refused for it, and the window never approves it",
      [bridge.card_answer("sloth-v", V, p1["id"], 1, p1["hash"], "approve", vibe={"always": ["push"], "grant": g})["status"] for g in (True, False)],
      ["Not approved always: A push to main is asked every time, in vibe mode too. Answer this card yourself."] * 2)
bridge.card_answer("sloth-v", V, p1["id"], 1, p1["hash"], "reject")
p2 = bridge.C.new(V, push("feature"))
check("a push to another branch may be approved always", bridge.card_answer("sloth-v", V, p2["id"], 1, p2["hash"], "approve", vibe={"always": [], "grant": True})["ok"], True)

# ---- a question answered in its own box --------------------------------------------------------------------------
Q = D / "sloth-q"
Q.mkdir()
(Q / "group.json").write_text(json.dumps({"front": "ai_sloth", "roles": ["coordinator"], "cwd": {"coordinator": str(D)}}))
(D / "sloth-q-coordinator.screen").write_text(INPUT_BOX)
(D / "calls.jsonl").unlink(missing_ok=True)
(Q / "inbox.jsonl").write_text(json.dumps({"at": "2026-11-18T10:00:00Z", "from": "coordinator", "kind": "question", "text": "**Pick**\n**What I need from you:**\n- Which one?",
                                           "answer": {"type": "one", "choices": ["Emails only", "Emails and texts"]}}) + "\n")
check("the window is told how a question is answered", bridge.state("sloth-q", Q)["asks"][1]["answer"], {"type": "one", "choices": ["Emails only", "Emails and texts"]})
check("an answer must be one of the question's own choices, and only one when it asks for one",
      (bridge.answer_question("sloth-q", Q, 1, ["Something else"])["ok"], bridge.answer_question("sloth-q", Q, 1, ["Emails only", "Emails and texts"])["ok"],
       bridge.answer_question("sloth-q", Q, 1)["status"], calls()), (False, False, "Choose or type an answer first.", []))
check("the answer goes to the coordinator as one line naming the question, and the question is then answered",
      (bridge.answer_question("sloth-q", Q, 1, ["Emails only"], "texts later")["ok"], calls(), bridge.state("sloth-q", Q)["waiting"]),
      (True, [["send", "sloth-q-coordinator", "[from the user, message 1] Q1: Emails only — texts later"]], []))
check("a question already answered takes no second answer", bridge.answer_question("sloth-q", Q, 1, ["Emails only"])["status"], "Not sent: question 1 is answered already, or is no longer there.")

# ---- the notepad ---------------------------------------------------------------------------------------------------
check("the user's note is kept, with an id", bridge.pad_add("sloth-t", S, "How to run the tests", "pnpm test")["id"], "n1")
bridge.pad_add("sloth-t", S, "Second", "x", {"note": "2026-11-18T10:00:00Z"})
bridge.pad_remove("sloth-t", S, "n1")
check("a removed entry is gone from the notepad; a pinned one keeps where it came from",
      [(e["id"], e["title"], e["by"], e["source"]) for e in bridge.state("sloth-t", S)["pad"]], [("n2", "Second", "you", {"note": "2026-11-18T10:00:00Z"})])
with open(S / "notepad.jsonl", "a") as fh:
    fh.write(json.dumps({"id": "n2", "at": "2026-11-18T11:00:00Z", "edited": "2026-11-18T11:00:00Z", "edited_by": "builder", "title": "Second, corrected", "text": "y"}) + "\n")
check("a changed entry shows its newest title and text, keeps its place and who wrote it first",
      [(e["id"], e["title"], e["text"], e["by"], e["edited"]) for e in bridge.state("sloth-t", S)["pad"]], [("n2", "Second, corrected", "y", "you", "2026-11-18T11:00:00Z")])
r = bridge.pad_edit("sloth-t", S, "n2", "", "changed by the user")
check("the user changes an entry: its text is the new one, its title and place stay; an empty change and a gone entry are refused in words",
      (r["ok"], [(e["id"], e["title"], e["text"]) for e in bridge.state("sloth-t", S)["pad"]], bridge.pad_edit("sloth-t", S, "n2", "", " ")["ok"], bridge.pad_edit("sloth-t", S, "n1", "", "x")["status"]),
      (True, [("n2", "Second, corrected", "changed by the user")], False, "That notepad entry is gone already."))
check("with no title the first line of the text is the title; with nothing at all there is nothing to save",
      (bridge.pad_add("sloth-t", S, " ", "## Run the tests\npnpm test")["status"], bridge.pad_add("sloth-t", S, "", " ")["ok"]),
      ("Saved on the notepad: Run the tests.", False))

def session_writes(i):
    return subprocess.run([str(bridge.SKILL / "scripts" / "group.sh"), "pad", "sloth-t", "coordinator", f"From a session {i}", "x"], capture_output=True,
                          text=True, env={**os.environ, "SHARED_SPACE_ROOT": str(D)}).stdout.split()[-1]


with ThreadPoolExecutor(8) as ex:
    ids = list(ex.map(lambda i: bridge.pad_add("sloth-t", S, f"From the window {i}", "x")["id"] if i % 2 else session_writes(i), range(8)))
check("the window and a session writing at the same moment never give two entries the same id", len(set(ids)), 8)

# ---- a tall terminal: dozens of empty rows under the question must not hide it
TALL = NUMBERED + "\n" * 70 + RULE + "\n[hc] only its screen: it is blocked; history is not scrolled in this state\n"
(D / "sloth-t-coordinator.screen").write_text(TALL)
(D / "states.json").write_text(json.dumps({"coordinator": "blocked"}))
got = bridge.peek("sloth-t", S, "coordinator")
check("a question far above the bottom of a tall screen is still read, with its choices",
      [list(o) for o in (got["prompt"] or {}).get("options", [])], [["1", "Yes"], ["2", "Yes, and don't ask again for npm install"], ["3", "No"]])
check("the screen is shown without runs of empty rows or herdr's own remark",
      (max(len(run) for run in "".join("." if l.strip() else " " for l in got["lines"]).split(".")), any("[hc]" in l for l in got["lines"])), (1, False))
(D / "sloth-t-coordinator.screen").write_text(INPUT_BOX)

# ---- a usage limit: a notice in the session's status area, not a question
LIMIT = (f"● Usage limit reached · continuing automatically at 5:10am · esc to cancel\n✻ Worked for 41s\n{RULE}\n❯\n{RULE}\n"
         "  ⚠ Usage limit reached · limit resets 5:10am · clau.de/wrap-up\n    Continuing automatically at 5:10am · Esc to cancel\n  ~/work │ Sonnet 5.5 high │ 11% ctx\n")
(D / "sloth-t-coordinator.screen").write_text(LIMIT)
(D / "states.json").write_text(json.dumps({"coordinator": "idle"}))
check("a usage limit notice is not a question", (lambda raw, p: ("Usage limit reached" in raw, p))(*bridge.prompt_on("sloth-t", "coordinator")), (True, None))
m = bridge.team("sloth-t", S)["team"]["coordinator"]
check("the session is not shown as asking, and the notice is passed on in the session's own words", (m["state"], m["notice"]), ("idle", "Usage limit reached · limit resets 5:10am"))
(D / "sloth-t-coordinator.screen").write_text(INPUT_BOX)
(D / "sloth-t-coordinator.screen").write_text(INPUT_BOX + "  ~/work │ Sonnet 5.5 high │ 11% ctx │ $0.52 │ session 23% resets 08:30 │ weekly 27% resets Wed 15:30\n  linear │ board\n")
check("the account's usage is read from the coordinator's own status line", bridge.team("sloth-t", S)["usage"], "session 23% resets 08:30 │ weekly 27% resets Wed 15:30")
(D / "sloth-t-coordinator.screen").write_text(INPUT_BOX)
check("a status line that does not say it gives none", bridge.team("sloth-t", S)["usage"], None)
check("a session without a warning has no notice", bridge.team("sloth-t", S)["team"]["coordinator"]["notice"], None)

# ---- the tasks of this app: every ai_sloth task beside the open one, with where it stands
for name, extra in (("sloth-one", {"task_title": "First"}), ("sloth-two", {})):
    (D / name).mkdir()
    (D / name / "group.json").write_text(json.dumps({"front": "ai_sloth", "cwd": {"coordinator": "/work/" + name}, **extra}))
(D / "sloth-old").mkdir()
(D / "sloth-old" / "group.json").write_text(json.dumps({"cwd": {"coordinator": "/work/old"}}))  # a claude-group task: not listed
(D / "gone.json").write_text(json.dumps(["sloth-two"]))
(D / "states.json").write_text(json.dumps({"coordinator": "working", "builder": "idle"}))
mine = {t["id"]: (t["cwd"], t["title"], t["state"]) for t in bridge.tasks("sloth-t", S)["tasks"]}
check("tasks: each ai_sloth task with its folder and state; one whose sessions are gone is stopped; other groups are left out",
      (mine.get("one"), mine.get("two"), "old" in mine), (("/work/sloth-one", "First", "running"), ("/work/sloth-two", None, "stopped"), False))
(D / "states.json").write_text(json.dumps({"coordinator": "blocked", "builder": "working"}))
check("tasks: a session at a question of its own makes the task ask", bridge.tasks("sloth-t", S)["tasks"][0]["state"] if False else
      {t["id"]: t["state"] for t in bridge.tasks("sloth-t", S)["tasks"]}.get("one"), "asks")
(D / "gone.json").unlink()
(D / "states.json").write_text(json.dumps({"coordinator": "idle"}))
for name in ("sloth-one", "sloth-two", "sloth-old"):
    shutil.rmtree(D / name)

# ---- a picture with a note: passed on only while it can be drawn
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

# ---- files of the task's folder: read-only, one level at a time, nothing that looks like a secret
W, F = D / "files-work", D / "sloth-files"
(W / "app").mkdir(parents=True)
F.mkdir()
(W / "app" / "a.txt").write_text("one\ntwo\n")
(W / "deploy.pem").write_text("not a real key\n")
(F / "group.json").write_text(json.dumps({"cwd": {"coordinator": str(W)}}))
check("the tree's top level lists the folder, and names a key file as locked",
      [(e["name"], e["dir"], e.get("locked", False)) for e in bridge.files_list("sloth-files", F)["entries"]], [("app", True, False), ("deploy.pem", False, True)])
check("one level down", [(e["path"], e["size"]) for e in bridge.files_list("sloth-files", F, "app")["entries"]], [("app/a.txt", 8)])
check("a file comes with its text", (lambda r: (r["text"], r["lines"], r["binary"]))(bridge.files_read("sloth-files", F, "app/a.txt")), ("one\ntwo\n", 2, False))
check("a path outside the folder is refused in words", bridge.files_read("sloth-files", F, "../sloth-files/group.json"),
      {"error": "../sloth-files/group.json is outside this folder, so it is not shown."})
check("a key file is refused in words", bridge.files_list("sloth-files", F, "deploy.pem"),
      {"error": "deploy.pem is not shown: it looks like a secret (an environment file, a key, or something in a credentials folder)."})
(F / "reports").mkdir()
(F / "reports" / "summary.md").write_text("# Summary\nAll six cases pass.\n")
check("a report a note links to is read from the task's notes folder, by a short or a full path",
      [bridge.doc_read("sloth-files", F, p).get("text") for p in ("reports/summary.md", f"file://{F}/reports/summary.md")], ["# Summary\nAll six cases pass.\n"] * 2)
check("a linked file of the folder the team works in is found too", bridge.doc_read("sloth-files", F, "app/a.txt").get("text"), "one\ntwo\n")
check("a link that leads outside both folders is refused in words", bridge.doc_read("sloth-files", F, "/etc/hostname"),
      {"error": "/etc/hostname is outside this folder, so it is not shown."})
(F / "group.json").write_text("{}")
check("a task without a folder says so", bridge.files_list("sloth-files", F), {"error": "This task has no folder to show."})

# each plan row's step, from the files the team writes for its point (row i is point i)
P = D / "steps"
(P / "points").mkdir(parents=True); (P / "reports").mkdir()
(P / "points" / "1.md").write_text("brief"); (P / "points" / "2.md").write_text("brief"); (P / "points" / "3.md").write_text("brief")
(P / "reports" / "point-1-build.md").write_text("## For the human\n\n- **Point 1:** built, not committed.\n")
(P / "reports" / "point-2-build.md").write_text("no summary\n")
(P / "decisions.md").write_text("- 2026-11-19T10:00:00Z [coordinator] point 1 checked and recorded in Things done\n")
check("rows step on: checked is done, a build report is testing, an agreed brief is building, else next",
      bridge.point_steps(P, 4, True), [{"step": "done", "latest": "Point 1: built, not committed."}, {"step": "testing", "latest": ""},
                                       {"step": "building", "latest": ""}, {"step": "planned", "latest": ""}])
check("before the plan is agreed a brief alone is not building", bridge.point_steps(P, 3, False)[2]["step"], "planned")
check("point 1 checked does not count as point 11 checked", bridge.point_steps(P, 11, True)[10]["step"], "planned")

# a task's sessions are the ones its preset started, by name; a name that is not small letters and digits never counts
check("the sessions of a task are the ones its preset started; a group without a list has the usual three; a bad name is dropped",
      [bridge.R.roles_of({"roles": ["coordinator", "builder", "builder2"]}), bridge.R.roles_of({}), bridge.R.roles_of({"roles": ["coordinator", "x; rm", "conversation", 3]})],
      [["coordinator", "builder", "builder2"], ["coordinator", "builder", "tester"], ["coordinator"]])
# a step's sign: a name the settings know, or a file of the task's own; each with the time it first showed
Q = D / "signs"
(Q / "reports").mkdir(parents=True); (Q / "points").mkdir()
steps = [{"name": "Plan", "when": "plan_agreed"}, {"name": "Build", "when": "built"}, {"name": "Staging", "when": {"file": "reports/staging.md", "text": "ok"}}]
check("no sign yet: the first step; no step has a time", [bridge.R.stage_of(Q, False, steps), bridge.stage_times(Q, None, steps)], [0, [None, None, None]])
(Q / "reports" / "point-1-build.md").write_text("built\n"); (Q / "reports" / "staging.md").write_text("not yet\n")
check("the furthest step whose sign shows is the step now; a file without the text asked for is no sign",
      [bridge.R.stage_of(Q, True, steps), [bool(t) for t in bridge.stage_times(Q, "2026-11-22T10:00:00Z", steps)]], [1, [True, True, False]])
(Q / "reports" / "staging.md").write_text("ok\n")
check("a step of the task's own is reached when its file holds the text", bridge.R.stage_of(Q, True, steps), 2)
check("with no steps given the usual six are read, as the terminal app draws them", bridge.R.stage_of(Q, True), 3)

shutil.rmtree(D, ignore_errors=True)
# ---- the bridge reads a group without the terminal app: its import works with Textual made unimportable
# ---- a role's card for a member the Team page adds: the preset folder's own, else the built-in; no other folder is read ----
bridge.R.SET.CONFIG = D / "config.json"
own = D / "presets" / "team" / "roles"
own.mkdir(parents=True)
(own / "tester.md").write_text("# Our tester\n")
builtin = (bridge.R.SET.CARDS_DIR / "builder.md").read_text()
check("a role the preset folder has: its own card", bridge.settings_card("x", D, "tester", str(own.parent)), {"text": "# Our tester\n", "changed": True})
check("a role it lacks: the built-in card", bridge.settings_card("x", D, "builder", str(own.parent)), {"text": builtin, "changed": False})
check("no folder (a preset in the settings file): the built-in card", bridge.settings_card("x", D, "builder"), {"text": builtin, "changed": False})
check("a folder outside the presets folder is not read", bridge.settings_card("x", D, "tester", str(D)), {"error": "that folder is not a preset folder"})
check("a role that does not exist is not read", bridge.settings_card("x", D, "../x", str(own.parent)), {"error": "no role named ../x"})

r = subprocess.run([sys.executable, "-c", "import sys; sys.modules['textual'] = None; import bridge"], cwd=HERE.parent, capture_output=True, text=True)
check("the bridge loads without Textual", (r.returncode, r.stderr[-300:]), (0, ""))

print(f"\n{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
