#!/usr/bin/env python3
import json
import os
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
D = Path(tempfile.mkdtemp(prefix="sloth-calls-", dir=os.environ.get("SLOTH_TEST_TMP")))
os.environ.update(HC=str(HERE / "fake_hc.py"), FAKE_HC_DIR=str(D),
                  CLAUDE_GROUP_CONFIG=str(D / "config" / "config.json"), AI_SLOTH_APP_DB=str(D / "app.db"))
sys.path.insert(0, str(HERE.parent))
import bridge
import calls
import portable
from portable import system

portable.limit_run()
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
(G / "group.json").write_text(json.dumps({"front": "ai_sloth"}))


def has_waiting_place(card: str) -> bool:
    if not system.WINDOWS:
        return (G / "ask-cards" / f"{card}.wait").exists()
    try:
        # This only asks whether the pipe is there; opening it would use up the one answer.
        system._winapi.WaitNamedPipe(bridge.CL.NM.answer_address(G, card), 1)
    except FileNotFoundError:
        return False
    return True


def until_waiting(card: str) -> None:
    for _ in range(100):
        if has_waiting_place(card):
            break
        time.sleep(0.05)
    time.sleep(0.3)


PUSH = {"request": "skip tests", "wrong": "no proof", "why": "it may break", "better": "run the tests", "cost_of_request": "a bug", "cost_of_better": "two minutes"}
check("no ask cards yet: an empty list", bridge.call("sloth-t", G, "ask_cards", {}), {"ok": True, "cards": []})
mcp = subprocess.Popen(system.script_command(Path(bridge.CL.NM.__file__), "group.sh", "sloth-t", "step1"), stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                       encoding="utf-8", env={**os.environ, "SHARED_SPACE_ROOT": str(G.parent)})
too_long = threading.Timer(60, mcp.kill)
too_long.start()
mcp.stdin.write(json.dumps({"jsonrpc": "2.0", "id": 7, "method": "tools/call", "params": {"name": "push_back", "arguments": PUSH}}) + "\n")
mcp.stdin.flush()
until_waiting("a1")
bridge.CL.NM.push_back(G, "chat2", PUSH)
check("the task's ask cards, in the order they were made", [(c["id"], c["by"], c["answer"]) for c in bridge.call("sloth-t", G, "ask_cards", {})["cards"]],
      [("a1", "agent:step1", None), ("a2", "agent:chat2", None)])
check("an option the card does not have is refused", bridge.call("sloth-t", G, "ask_answer", {"card": "a1", "option": 3})["ok"], False)
check("a card that is not there is refused", bridge.call("sloth-t", G, "ask_answer", {"card": "../a1", "option": 1})["ok"], False)
got = bridge.call("sloth-t", G, "ask_answer", {"card": "a1", "option": 2})
check("an answer to a waiting session: the line, and that it has it now", (got["ok"], got["said"], got["to"], got["told"]),
      (True, "You took the advice: run the tests.", "step1", "The step1 was waiting for this answer and has it now."))
reply = json.loads(mcp.stdout.readline())
mcp.stdin.close()
mcp.wait(10)
too_long.cancel()
check("the session's own push_back call returns the user's answer as its result",
      (reply["id"], reply["result"]["isError"], reply["result"]["content"][0]["text"], (G / "ask-cards" / "a1.wait").exists()),
      (7, False, "The user answered card a1: You took the advice: run the tests.", False))
got = bridge.call("sloth-t", G, "ask_answer", {"card": "a2", "option": 2})
check("the asker is gone: the answer waits for its next prompt, never typed into a terminal",
      (got["told"], [r["text"] for r in bridge.CL.disk.rows(G / "comment-inbox" / "chat2.jsonl")], (G / "ask-cards" / "a2.wait").exists(), (D / "calls.jsonl").exists()),
      ("The chat2 is no longer waiting; it gets the answer with its next prompt.", ["The user answered card a2: You took the advice: run the tests."], False, False))
check("an answered card is not answered twice", bridge.call("sloth-t", G, "ask_answer", {"card": "a1", "option": 1})["ok"], False)
check("the list shows the answer", bridge.call("sloth-t", G, "ask_cards", {})["cards"][0]["answer"]["option"], 2)

os.environ["SHARED_SPACE_ROOT"] = str(G.parent)
made = bridge.CL.NM.call("group.sh", "sloth-t", "step1", "cases_card", {
    "cases": [{"title": "empty list", "input": "[]", "expected": "0"}], "about": "The 1 case", "why": "Testing checks it"})[1]
cid = bridge.CL.NM.WAITING.match(made).group(1)
stray, answer = [], []
waiter = threading.Thread(target=lambda: answer.append(bridge.CL.NM.wait_answer(G, cid)), daemon=True)
reader = threading.Thread(target=lambda: stray.append((G / "ask-cards" / f"{cid}.wait").read_text()), daemon=True)
waiter.start()
if system.WINDOWS:
    portable.skip("another session reading the card's pipe gets nothing", "a card has no pipe file on Windows")
    until_waiting(cid)
else:
    reader.start()
    time.sleep(0.3)
got = bridge.call("sloth-t", G, "ask_answer", {"card": cid, "option": 2})
waiter.join(5)
if not system.WINDOWS:
    reader.join(5)
check("a step's cases_card call waits and returns the answer; another session reading the card's pipe gets nothing",
      (got["told"], answer[0] if answer else None, stray),
      ("The step1 was waiting for this answer and has it now.",
       f"The user answered card {cid}: The user asks for changes to the cases: they say what in the chat.", [] if system.WINDOWS else [""]))
if system.WINDOWS:
    portable.skip("a session that holds another's card pipe never sees the user's answer", "a card has no pipe file on Windows")
else:
    cid = bridge.CL.NM.WAITING.match(bridge.CL.NM.push_back(G, "step1", PUSH)[1]).group(1)
    stray = []
    reader = threading.Thread(target=lambda: stray.append((G / "ask-cards" / f"{cid}.wait").read_text()), daemon=True)
    reader.start()
    time.sleep(0.3)
    bridge.call("sloth-t", G, "ask_answer", {"card": cid, "option": 2})
    reader.join(5)
    check("a session that holds another's card pipe never sees the user's answer", stray, [""])

W = D / "spaces" / "sloth-w"
W.mkdir()
(W / "group.json").write_text(json.dumps({"front": "ai_sloth"}))
check("a task with no word list: no words, and no word to change", (bridge.call("sloth-w", W, "words_list", {})["words"],
      bridge.call("sloth-w", W, "word_do", {"word": "slice", "action": "change", "meaning": "x"})["ok"]), ([], False))
bridge.CL.NM.add_word(W, "step1", {"words": [{"word": w, "meaning": f"meaning of {w}"} for w in ("slice", "baseline")]})
check("words the agent adds are on the list at once, with nothing to accept",
      [(r["word"], r["state"]) for r in bridge.call("sloth-w", W, "words_list", {})["words"]], [("baseline", "kept"), ("slice", "kept")])
(W / "inbox.jsonl").write_text(json.dumps({"at": "2026-12-15T10:00:00Z", "from": "chat1", "kind": "info", "text": "Done\nThe slice is built."}) + "\n")
check("a word on the dictionary gets its meaning in the chat even when the message did not attach it",
      [w for w in bridge.state("sloth-w", W)["terms"] if w[0].lower() == "slice"], [["slice", "meaning of slice"]])
check("only a meaning change is an action on a word", bridge.call("sloth-w", W, "word_do", {"word": "slice", "action": "keep"})["ok"], False)
check("editing a word's meaning marks it changed, and who changed it is logged",
      (bridge.call("sloth-w", W, "word_do", {"word": "baseline", "action": "change", "meaning": "lint and build at task start"})["ok"],
       [(r["word"], r["state"], r["meaning"]) for r in bridge.call("sloth-w", W, "words_list", {})["words"]][0],
       [(r["address"], r["action"]) for r in bridge.CL.db.with_task(W, lambda c: bridge.CL.db.rows(c, "SELECT * FROM changes WHERE by = 'user'"))]),
      (True, ("baseline", "changed", "lint and build at task start"), [("word:baseline", "update")]))
check("a meaning is needed, and the word must be on the list",
      [bridge.call("sloth-w", W, "word_do", {"word": w, "action": "change", "meaning": m})["ok"] for w, m in (("slice", " "), ("nope", "x"))], [False, False])
check("the user adds a word with its meaning: on the list, signed by the user, and logged as added",
      (bridge.call("sloth-w", W, "word_do", {"word": " Van ", "action": "add", "meaning": " the technician's vehicle "})["ok"],
       [(r["word"], r["meaning"], r["by"]) for r in bridge.call("sloth-w", W, "words_list", {})["words"] if r["word"] == "van"],
       bridge.CL.db.with_task(W, lambda c: bridge.CL.db.rows(c, "SELECT address, action FROM changes WHERE by = 'user' ORDER BY rowid"))[-1]),
      (True, [("van", "the technician's vehicle", "user")], {"address": "word:van", "action": "create"}))
check("a word already on the list, an empty one, one on two lines or one with no meaning is not added",
      [bridge.call("sloth-w", W, "word_do", {"word": w, "action": "add", "meaning": m})["ok"] for w, m in (("van", "x"), (" ", "x"), ("a\nb", "x"), ("crew", " "))],
      [False, False, False, False])
check("the user deletes a word: off the list and logged as deleted; a word not on the list is not deleted",
      (bridge.call("sloth-w", W, "word_do", {"word": " Van ", "action": "delete"})["ok"],
       [r["word"] for r in bridge.call("sloth-w", W, "words_list", {})["words"]],
       bridge.CL.db.with_task(W, lambda c: bridge.CL.db.rows(c, "SELECT address, action FROM changes WHERE by = 'user' ORDER BY rowid"))[-1],
       bridge.call("sloth-w", W, "word_do", {"word": "van", "action": "delete"})["ok"]),
      (True, ["baseline", "slice"], {"address": "word:van", "action": "delete"}, False))

outside = lambda: {k: v["on"] for k, v in bridge.call("sloth-w", W, "settings_get", {})["outside_services"].items()}
check("with no token saved, a service is off", outside(), {"github": False})
(D / "spaces" / "shared-secrets").mkdir()
(D / "spaces" / "shared-secrets" / "GITHUB_TOKEN.keyring").write_text("")
check("once its token is saved, it is on by itself", outside(), {"github": True})
got = bridge.call("sloth-w", W, "settings_do", {"action": "outside_services", "data": {"github": False}})
check("the user's own choice wins, and is saved with the app's settings",
      (got["ok"], outside(), json.loads((D / "config" / "config.json").read_text())["outside_services"]),
      (True, {"github": False}, {"github": False}))
check("a service that is not known, or a value that is not true, false or null, is refused",
      [bridge.call("sloth-w", W, "settings_do", {"action": "outside_services", "data": d})["ok"] for d in ({"linear": True}, {"github": "no"})], [False, False])
REPO = {"push_blocked": [], "remote": "someone/thing", "branch": "b", "base": "main"}
bridge.PB.secret = lambda g, name: "a-token"
check("GitHub switched off: no pull request, said plainly, before any token is read or anything sent",
      bridge.PB.pull_request(W, REPO, "t", "b"), (False, "no pull request: GitHub is switched off in ai_sloth's settings (Outside services); nothing was sent."))
bridge.call("sloth-w", W, "settings_do", {"action": "outside_services", "data": {"github": None}})
check("null gives the choice back to the token", outside(), {"github": True})

read = lambda address: bridge.call("sloth-t", G, "address_read", {"address": address})
NOT_ADDRESS = calls.address_read("t", G, "file:a.py#L1")["status"]
assert NOT_ADDRESS.startswith("Not opened: this address is not doc:, diff:, decision:, activity:")
got = read("decision:d-1")
check("decision:<id> opens the decision with its reason", (got["ok"], got["module"], got["decision"]["what"]), (True, "decision", "run the tests"))
(G / "inbox.jsonl").write_text(json.dumps({"at": "2026-12-05T10:00:00Z", "from": "step1", "kind": "question", "text": "Which one?"}) + "\n")
add_activity = bridge.CL.db.add_activity
ids = [add_activity(G, kind, "step1", {"what": what, "answer": answer, "points_to": to}) for kind, what, answer, to in (
    ("plan", "Which way do we build it?", "Go with A", "card:a1"), ("question", "Which one?", "Emails", "msg:n1"), ("permission", "Bash `ls`", "Approved", None))]
check("activity:<id> of a card opens the row and the card in full", (read(f"activity:{ids[0]}")["activity"]["answer"], read(f"activity:{ids[0]}")["card"]["id"]), ("Go with A", "a1"))
check("activity:<id> of a question opens the question's message", read(f"activity:{ids[1]}")["card"]["text"], "Which one?")
check("activity:<id> of a permission has no card: it is plain text", read(f"activity:{ids[2]}")["card"], None)
check("an address of another kind, or one not in the task, is said",
      [read(a)["status"] for a in ("file:a.py#L1", "decision:d-99", "activity:../x")],
      [NOT_ADDRESS, "There is no decision d-99 in this task.", NOT_ADDRESS])
bridge.TD.add(G, "user", "Line doc", "one\ntwo\nthree\n")
check("doc:<slug>#L<n> and #L<n>-L<m> open those lines of the document; a line past its end is said",
      [read(a)["doc"]["text"] for a in ("doc:line-doc#L2", "doc:line-doc#L2-L3")] + [read("doc:line-doc#L9")["status"]],
      ["two", "two\nthree", "Not opened: line-doc has lines 1 to 3."])

P = D / "spaces" / "sloth-p"
(P / "docs" / "goals").mkdir(parents=True)
(P / "group.json").write_text(json.dumps({"front": "ai_sloth", "roles": ["coordinator"], "agents": {"chat1": {"role": "helper", "helper": True, "label": "Build"}}}))
EVERY = ["chats", "docs", "decisions", "dictionary", "goals", "comments", "skills"]
look = lambda query, places=EVERY, **how: bridge.call("sloth-p", P, "places_search", {"query": query, "places": places, **how})
opens = lambda got: {f["place"]: [r["open"] for r in f["rows"]] for f in got["found"] if f["rows"]}
check("a task with nothing saved yet has nothing to find", opens(look("osprey")), {})
bridge.CL.db.add_decision(P, what="Feed the Osprey", reason="The osprey is hungry", by="agent:chat1")
bridge.CL.NM.add_word(P, "chat1", {"words": [{"word": "osprey", "meaning": "a bird that fishes"}]})
bridge.TD.add(P, "user", "Bird notes", "one\nan osprey here\n")
(P / "docs" / "goals" / "chat1.md").write_text("# Goal\n\nSee an osprey today\n")
import comments
comments.write(P, {"id": "c1", "file": "app/a.js", "line": 4, "body": "why an osprey?", "status": "open", "replies": [{"by": "chat1", "body": "The osprey fishes"}]})
comments.write(P, {"id": "c2", "file": "app/a.js", "line": 5, "body": "osprey", "status": "deleted"})
got = opens(look("osprey"))
check("a word is found in each place, with the address that opens it; a deleted comment is not",
      {k: v for k, v in got.items() if k != "goals"},
      {"docs": ["doc:bird-notes#L2"], "decisions": ["decision:d-1", "decision:d-1"], "dictionary": ["word:osprey"], "comments": ["comment:c1", "comment:c1"]})
check("a goal is found apart from the docs, at its line", [a.split("#")[1] for a in got["goals"]], ["L3"])
check("only the places asked for are searched", [f["place"] for f in look("osprey", ["decisions"])["found"]], ["decisions"])
check("Match Case is kept, and a wrong regular expression is said",
      (opens(look("Osprey", case=True)), look("(", regex=True)["error"].startswith("The search is not a valid regular expression")),
      ({"decisions": ["decision:d-1"]}, True))
group = json.loads((P / "group.json").read_text())
(P / "group.json").write_text(json.dumps({**group, "agents": {**group["agents"], "chat2": {"helper": True, "label": "Old", "ended": "2026-12-05T10:00:00Z"}}}))
(P / "talk-sent.jsonl").write_text("".join(json.dumps({"at": f"2026-12-05T10:00:0{n}Z", "text": f"Is the heron back? {to}", "to": to}) + "\n" for n, to in enumerate(("chat1", "chat2"))))
(P / "inbox.jsonl").write_text("".join(json.dumps(r) + "\n" for r in (
    {"at": "2026-12-05T10:01:00Z", "from": "chat1", "kind": "info", "text": "Yes.\n\nThe **heron** is back."},
    {"at": "2026-12-05T10:02:00Z", "from": "chat1", "kind": "question", "text": "One question", "ask": {"question": "Feed the heron?"}})))
found = look("heron", ["chats"])["found"][0]["rows"]
check("the open chats are searched, the newest message first, a question's own words too; an ended chat is left out",
      [(r["open"], r["where"]) for r in found], [("msg:n2", "Build · reply"), ("msg:n1", "Build · reply"), ("msg:u1", "Build · you")])
import skills
name = skills.bundled()[0]["skills"][0]
check("a skill is found by its name, never by its description",
      (f"skill:{name['full']}" in opens(look(name["name"], ["skills"]))["skills"], opens(look(name["description"][:60], ["skills"]))), (True, {}))

print(f"\n{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
