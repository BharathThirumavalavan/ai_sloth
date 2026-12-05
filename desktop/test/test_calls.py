#!/usr/bin/env python3
import json
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
D = Path(tempfile.mkdtemp(prefix="sloth-calls-", dir=os.environ.get("SLOTH_TEST_TMP")))
os.environ.update(HC=str(HERE / "fake_hc.py"), FAKE_HC_DIR=str(D), CLAUDE_GROUP_CONFIG=str(D / "config" / "config.json"),
                  AI_SLOTH_APP_DB=str(D / "app.db"))
sys.path.insert(0, str(HERE.parent))
import bridge
import calls

passed = failed = 0


def check(name, got, want):
    global passed, failed
    if got == want:
        passed += 1
        print(f"ok   {name}")
    else:
        failed += 1
        print(f"FAIL {name}\n     got  {got!r}\n     want {want!r}")


G = D / "spaces" / "sloth-t"
G.mkdir(parents=True)
(G / "group.json").write_text(json.dumps({"front": "ai_sloth", "roles": ["coordinator", "step1"]}))
FAKE = D / "group.sh"
FAKE.write_text(f"#!/bin/sh\nprintf '%s\\n' \"$SHARED_SPACE_ROOT\" \"$@\" > {D}/said\n"
                "[ \"$1\" = glance ] && { echo 'Agreed: one'; exit 0; }\n"
                "[ \"$4\" = bad ] && { echo 'error: flow: bad is not a flow' >&2; exit 1; }\necho \"started step1 for step $3 of $2\"\n")
FAKE.chmod(0o755)
calls.GROUP = FAKE
said = lambda: (D / "said").read_text().splitlines()

check("a flow pick runs group.sh flow for this task, in this task's folder root",
      (bridge.call("sloth-t", G, "step_flow", {"flow": "feature", "size": "journey"}), said()),
      ({"ok": True, "status": "started step1 for step feature of sloth-t"}, [str(G.parent), "flow", "sloth-t", "feature", "journey"]))
check("group.sh's refusal comes back in its words", bridge.call("sloth-t", G, "step_flow", {"flow": "x", "size": "bad"}),
      {"ok": False, "status": "Not done: flow: bad is not a flow"})
(D / "said").unlink()
check("a name that could be read as an option is refused before anything runs",
      (bridge.call("sloth-t", G, "step_start", {"step": "--help"})["ok"], (D / "said").exists()), (False, False))
check("step-start runs with the step's name", (bridge.call("sloth-t", G, "step_start", {"step": "test"})["ok"], said()[1:]),
      (True, ["step-start", "sloth-t", "test"]))
check("back goes only to implement or plan", bridge.call("sloth-t", G, "step_back", {"to": "review", "why": "x"})["ok"], False)
check("back needs a reason", bridge.call("sloth-t", G, "step_back", {"to": "plan", "why": "  "})["ok"], False)
check("back passes the reason as one argument", (bridge.call("sloth-t", G, "step_back", {"to": "plan", "why": "two failed; see notes"})["ok"], said()[1:]),
      (True, ["back", "sloth-t", "plan", "two failed; see notes"]))
check("the glance is the quick summary's text", bridge.call("sloth-t", G, "step_glance", {}), {"ok": True, "text": "Agreed: one\n"})
check("no build check yet: none", bridge.call("sloth-t", G, "build_check", {}), {"ok": True, "check": None})
(G / "build-check.json").write_text(json.dumps({"passed": False, "repos": []}))
check("the last build check is read from build-check.json", bridge.call("sloth-t", G, "build_check", {})["check"], {"passed": False, "repos": []})

PUSH = {"request": "skip tests", "wrong": "no proof", "why": "it may break", "better": "run the tests", "cost_of_request": "a bug", "cost_of_better": "two minutes"}
check("no ask cards yet: an empty list", bridge.call("sloth-t", G, "ask_cards", {}), {"ok": True, "cards": []})
mcp = subprocess.Popen([sys.executable, str(Path(bridge.CL.NM.__file__)), "group.sh", "sloth-t", "step1"], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                       text=True, env={**os.environ, "SHARED_SPACE_ROOT": str(G.parent)})
mcp.stdin.write(json.dumps({"jsonrpc": "2.0", "id": 7, "method": "tools/call", "params": {"name": "push_back", "arguments": PUSH}}) + "\n")
mcp.stdin.flush()
for _ in range(100):
    if (G / "ask-cards" / "a1.wait").exists():
        break
    time.sleep(0.05)
time.sleep(0.3)
bridge.CL.NM.push_back(G, "coordinator", PUSH)
check("the task's ask cards, in the order they were made", [(c["id"], c["by"], c["answer"]) for c in bridge.call("sloth-t", G, "ask_cards", {})["cards"]],
      [("a1", "agent:step1", None), ("a2", "agent:coordinator", None)])
check("an option the card does not have is refused", bridge.call("sloth-t", G, "ask_answer", {"card": "a1", "option": 3})["ok"], False)
check("a card that is not there is refused", bridge.call("sloth-t", G, "ask_answer", {"card": "../a1", "option": 1})["ok"], False)
got = bridge.call("sloth-t", G, "ask_answer", {"card": "a1", "option": 2})
check("an answer to a waiting session: the line, and that it has it now", (got["ok"], got["said"], got["to"], got["told"]),
      (True, "You took the advice: run the tests.", "step1", "The step1 was waiting for this answer and has it now."))
reply = json.loads(mcp.stdout.readline())
mcp.stdin.close()
mcp.wait(10)
check("the session's own push_back call returns the user's answer as its result",
      (reply["id"], reply["result"]["isError"], reply["result"]["content"][0]["text"], (G / "ask-cards" / "a1.wait").exists()),
      (7, False, "The user answered card a1: You took the advice: run the tests.", False))
got = bridge.call("sloth-t", G, "ask_answer", {"card": "a2", "option": 2})
check("the asker is gone: the answer waits for its next prompt, never typed into a terminal",
      (got["told"], [r["text"] for r in bridge.CL.disk.rows(G / "comment-inbox" / "coordinator.jsonl")], (G / "ask-cards" / "a2.wait").exists(), (D / "calls.jsonl").exists()),
      ("The coordinator is no longer waiting; it gets the answer with its next prompt.", ["The user answered card a2: You took the advice: run the tests."], False, False))
check("an answered card is not answered twice", bridge.call("sloth-t", G, "ask_answer", {"card": "a1", "option": 1})["ok"], False)
check("the list shows the answer", bridge.call("sloth-t", G, "ask_cards", {})["cards"][0]["answer"]["option"], 2)

W = D / "spaces" / "sloth-w"
W.mkdir()
(W / "group.json").write_text(json.dumps({"front": "ai_sloth"}))
check("a task with no word list: no words, and nothing to keep", (bridge.call("sloth-w", W, "words_list", {})["words"],
      bridge.call("sloth-w", W, "word_do", {"word": "slice", "action": "keep"})["ok"]), ([], False))
for word in ("slice", "handoff", "baseline"):
    bridge.CL.NM.add_word(W, "step1", {"word": word, "meaning": f"meaning of {word}"})
check("a waiting word in the latest message pops up with its meaning, plural too; not inside another word",
      (bridge.call("sloth-w", W, "words_in", {"text": "Two Slices"})["words"], bridge.call("sloth-w", W, "words_in", {"text": "slicer"})["words"]),
      ([{"word": "slice", "meaning": "meaning of slice"}], []))
check("keeping a waiting word", bridge.call("sloth-w", W, "word_do", {"word": "Slice", "action": "keep"}), {"ok": True, "status": "slice is on the task's word list."})
check("dropping a waiting word", bridge.call("sloth-w", W, "word_do", {"word": "handoff", "action": "drop"})["ok"], True)
check("a kept word is no longer waiting", bridge.call("sloth-w", W, "word_do", {"word": "slice", "action": "drop"})["ok"], False)
check("the list after: dropped gone, kept kept, the other still new",
      [(r["word"], r["state"]) for r in bridge.call("sloth-w", W, "words_list", {})["words"]], [("baseline", "new"), ("slice", "kept")])
check("who changed which word is logged", [(r["address"], r["action"]) for r in bridge.CL.db.with_task(W, lambda c: bridge.CL.db.rows(c, "SELECT * FROM changes WHERE by = 'user'"))],
      [("word:slice", "update"), ("word:handoff", "delete")])
check("a kept word never pops up again; a waiting one still does",
      bridge.call("sloth-w", W, "words_in", {"text": "Two Slices, and the baseline"})["words"], [{"word": "baseline", "meaning": "meaning of baseline"}])
check("editing a word's meaning marks it changed, and it no longer pops up",
      (bridge.call("sloth-w", W, "word_do", {"word": "baseline", "action": "change", "meaning": "lint and build at task start"})["ok"],
       [(r["word"], r["state"], r["meaning"]) for r in bridge.call("sloth-w", W, "words_list", {})["words"]][0],
       bridge.call("sloth-w", W, "words_in", {"text": "the baseline"})["words"]),
      (True, ("baseline", "changed", "lint and build at task start"), []))
check("a meaning is needed, and the word must be on the list",
      [bridge.call("sloth-w", W, "word_do", {"word": w, "action": "change", "meaning": m})["ok"] for w, m in (("slice", " "), ("nope", "x"))], [False, False])

outside = lambda: {k: v["on"] for k, v in bridge.call("sloth-w", W, "settings_get", {})["outside_services"].items()}
check("with no token saved, a service is off", outside(), {"linear": False, "github": False})
(D / "spaces" / "shared-secrets").mkdir()
(D / "spaces" / "shared-secrets" / "GITHUB_TOKEN.keyring").write_text("")
check("once its token is saved, it is on by itself", outside(), {"linear": False, "github": True})
got = bridge.call("sloth-w", W, "settings_do", {"action": "outside_services", "data": {"github": False, "linear": True}})
check("the user's own choice wins either way, and is saved with the app's settings",
      (got["ok"], outside(), json.loads((D / "config" / "config.json").read_text())["outside_services"]),
      (True, {"linear": True, "github": False}, {"linear": True, "github": False}))
check("a service that is not known, or a value that is not true, false or null, is refused",
      [bridge.call("sloth-w", W, "settings_do", {"action": "outside_services", "data": d})["ok"] for d in ({"slack": True}, {"github": "no"})], [False, False])
REPO = {"push_blocked": [], "remote": "someone/thing", "branch": "b", "base": "main"}
bridge.PB.secret = lambda g, name: "a-token"
check("GitHub switched off: no pull request, said plainly, before any token is read or anything sent",
      bridge.PB.pull_request(W, REPO, "t", "b"), (False, "no pull request: GitHub is switched off in ai_sloth's settings (Outside services); nothing was sent."))
bridge.call("sloth-w", W, "settings_do", {"action": "outside_services", "data": {"github": None, "linear": False}})
OFF = "Linear is switched off in ai_sloth's settings (Outside services); nothing was sent."
check("Linear switched off: reading and writing the issue both refuse, and a write does not ask first",
      (bridge.LB.linear(W, "query", {}), bridge.LB.write(W, "publish")), ((None, OFF), {"ok": True, "skipped": True, "status": OFF}))
check("null gives the choice back to the token", outside(), {"linear": False, "github": True})
bridge.call("sloth-w", W, "settings_do", {"action": "outside_services", "data": {"linear": None}})
check("Linear back to the default: a write asks as before (a missing token is said when it is sent)", bridge.LB.write(W, "publish")["need"], "ask")

read = lambda address: bridge.call("sloth-t", G, "address_read", {"address": address})
got = read("decision:d-1")
check("decision:<id> opens the decision with its reason", (got["ok"], got["module"], got["decision"]["what"]), (True, "decision", "run the tests"))
(G / "inbox.jsonl").write_text(json.dumps({"at": "2026-12-05T10:00:00Z", "from": "step1", "kind": "question", "text": "Which one?"}) + "\n")
ids = [bridge.CL.db.add_activity(G, kind, "step1", what, answer, to) for kind, what, answer, to in (
    ("plan", "Which way do we build it?", "Go with A", "card:a1"), ("question", "Which one?", "Emails", "msg:n1"), ("permission", "Bash `ls`", "Approved", None))]
check("activity:<id> of a card opens the row and the card in full", (read(f"activity:{ids[0]}")["activity"]["answer"], read(f"activity:{ids[0]}")["card"]["id"]), ("Go with A", "a1"))
check("activity:<id> of a question opens the question's message", read(f"activity:{ids[1]}")["card"]["text"], "Which one?")
check("activity:<id> of a permission has no card: it is plain text", read(f"activity:{ids[2]}")["card"], None)
check("an address of another kind, or one not in the task, is said",
      [read(a)["status"] for a in ("file:a.py#L1", "decision:d-99", "activity:../x")],
      ["Not opened: this address is not decision:<id> or activity:<id>.", "There is no decision d-99 in this task.",
       "Not opened: this address is not decision:<id> or activity:<id>."])

print(f"\n{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
