#!/usr/bin/env python3
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

T = Path(tempfile.mkdtemp())
os.environ.update(SHARED_SPACE_ROOT=str(T / "spaces"), PYTHONUTF8="1")
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import activity
import comments
import db
import notepad_mcp
import session_tools
import steps
import task_docs

sys.path.insert(0, str(HERE.parent.parent / "desktop"))
import bridge

passed, failed = 0, []


def ok(name: str, cond: bool) -> None:
    global passed
    if cond:
        passed += 1
        print(f"ok   {name}")
    else:
        failed.append(name)
        print(f"FAIL {name}")


G = T / "spaces" / "t-1"
WORK = T / "work"
REPO = WORK / "app"
REPO.mkdir(parents=True)
G.mkdir(parents=True)
subprocess.run(["git", "init", "-q", "-b", "main", str(REPO)], check=True)
(REPO / "a.py").write_text("one\ntwo\nthree\n")
subprocess.run(["git", "-C", str(REPO), "-c", "user.name=t", "-c", "user.email=t@t", "add", "."], check=True)
subprocess.run(["git", "-C", str(REPO), "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "one"],
               check=True)
(G / "group.json").write_text(json.dumps({"cwd": {"coordinator": str(WORK), "builder": str(WORK)},
                                         "agents": {"chat1": {"role": "helper", "helper": True, "label": "Build", "step": "implement"}}}))
task_docs.add(G, "agent:builder", "Retry design", "# Retry\n\nIt waits.\n")


def call(tool: str, role: str = "builder", **a: object) -> tuple:
    return notepad_mcp.call("group.sh", "t-1", role, tool, a)


def changes() -> list:
    return db.with_task(G, lambda c: db.rows(c, "SELECT by, address, action FROM changes ORDER BY rowid"))


offered = {t["name"] for t in notepad_mcp.answer("group.sh", "t-1", "builder", {"method": "tools/list"})["tools"]}
ok("sessions see add_doc and update_doc for documents, no second pair", {"add_doc", "update_doc"} <= offered
   and not {"doc_create", "doc_update"} & offered)
ok("reading one document numbers its lines, so a session can point the user to the exact line",
   call("read", address="doc:retry-design")[1].startswith("1\t# Retry\n2\t\n3\tIt waits.")
   and call("read", address="doc:retry-design#L3") == (True, "3\tIt waits."))

sent = []
bridge.send = lambda issue, g, line, role=None, **more: sent.append((role, line)) or {"ok": True, "status": f"Sent to the {role}."}


def turn(role: str) -> list:
    out = activity.hook(G, role, {"hook_event_name": "UserPromptSubmit", "prompt": "go on"})
    if not out:
        return []
    said = json.loads(json.loads(out)["hookSpecificOutput"]["additionalContext"])
    entry = json.loads((G / "inbox.jsonl").read_text().splitlines()[-1])
    if said["kind"] != "comments" or (entry["from"], entry["kind"], entry["comments"]) != ("ai_sloth", "comments", said["comments"]):
        return ["the session and the chat's inbox entry differ"]
    return said["comments"]


def shown(c: dict) -> tuple:
    return c["id"], c["level"], c["body"], c["answer"], c["status"], c["review"]


k1 = comments.add(G, "reviewer:thermos", "app/a.py", 2, "Name this better.", severity="major")[0]
ok("case 3: no reply tool is offered: review comments have no reply",
   not {"comment_reply", "reply_to_comment"} & offered and "comment_resolve" in offered)
ok("case 4: a session cannot resolve a review finding", not call("comment_resolve", id=k1["id"], how="Renamed it.")[0]
   and comments.records(G)[-1]["status"] == "open")
ok("a finding carries its review round, 1 before any second Review", k1["review_round"] == 1)
d1 = comments.add(G, "user", "doc:retry-design", 1, "Say how long it waits.", kind="review")[0]
done, said = call("comment_resolve", id=d1["id"], how="Added the waits.")
ok("case 7: comment_resolve marks a document comment done, with what was done", done and comments.records(G)[-1]["status"] == "resolved_by_ai"
   and comments.records(G)[-1]["replies"][-1]["body"] == "Added the waits.")
ok("comment_resolve needs how", not call("comment_resolve", id=d1["id"], how="")[0])
ok("comment_resolve of an unknown id says so", call("comment_resolve", id="k99", how="x") == (False, "There is no comment k99."))

added = bridge.comment_add("t-1", G, "doc:retry-design", 2, "Why three?", to="chat1")
ok("case 7: a user's comment waits on its own row for the chat session, typed into no terminal",
   added["comment"]["delivered_to"] == "chat1" and added["comment"]["delivered_at"] is None and sent == [])
ok("it reaches the chat session at its next turn, once, as a comment card; no other session gets it", turn("builder") == []
   and [shown(c) for c in turn("chat1")] == [(added["comment"]["id"], "minor", "Why three?", None, "open", None)] and turn("chat1") == []
   and comments.records(G)[-1]["delivered_at"] is not None)
(G / "group.json").write_text(json.dumps({"cwd": {"coordinator": str(WORK)}, "agents": {
    "chat1": {"role": "helper", "helper": True, "step": "implement"}, "step1": {"role": "helper", "step": "review"},
    "step3": {"role": "helper", "step": "review"}}}))
ok("case 5: a finding of the second Review is round 2", comments.add(G, "agent:step3", "app/a.py", 1, "x", severity="minor")[0]["review_round"] == 2)
k3 = comments.add(G, "reviewer:thermos", "app/a.py", 1, "May be null.", severity="major")[0]
done = bridge.comment_do("t-1", G, k3["id"], "resolve_with_comment", "check for null first", to="chat1")
ok("case 2: resolve with comment saves the user's answer on the finding, resolved, and the chat gets the finding with it at its next turn",
   done["comment"]["status"] == "resolved" and done["comment"]["resolve_note"] == "check for null first"
   and [shown(c) for c in turn("chat1")] == [(k3["id"], "major", "May be null.", "check for null first", "resolved", None)])
ok("resolve with comment needs words", not bridge.comment_do("t-1", G, k1["id"], "resolve_with_comment", " ", to="chat1")["ok"])
k4 = comments.add(G, "reviewer:thermos", "app/a.py", 2, "Too long.", severity="minor")[0]
k5 = comments.add(G, "reviewer:thermos", "app/a.py", 3, "Unused.", severity="major")[0]
replied = bridge.comment_do("t-1", G, k4["id"], "reply", "split it in two")
bridge.comment_do("t-1", G, k5["id"], "reply", "keep it")
bridge.comment_do("t-1", G, k5["id"], "reply", "remove it")
ok("reply saves the user's answer as a draft, status replied, and sends nothing", replied["comment"]["status"] == "replied"
   and replied["comment"]["resolve_note"] == "split it in two" and "delivered_to" not in replied["comment"] and turn("chat1") == [])
ok("submit review needs Comment, Request changes or Approve: none is chosen for the user", not bridge.review_submit("t-1", G, to="chat1")["ok"]
   and not bridge.review_submit("t-1", G, "lgtm", to="chat1")["ok"] and turn("chat1") == [])
asked = []
bridge.ST.tell_terminal = lambda *words, seconds=None: asked.append(words) or True
done = bridge.review_submit("t-1", G, "request_changes", to="chat1")
ok("submit review resolves every replied finding at once", done == {"ok": True, "sent": [k4["id"], k5["id"]]}
   and {r["id"]: r["status"] for r in comments.records(G)}[k4["id"]] == "resolved")
said = json.loads(asked[-1][2].removeprefix("[from the user, review] "))["comments"] if asked else []
ok("and the chat session gets them all in one message at once, each with its answer; nothing waits for its next turn",
   asked[-1][:2] == ("send", "t-1-chat1") and [shown(c) for c in said]
   == [(k4["id"], "minor", "Too long.", "split it in two", "resolved", "request_changes"), (k5["id"], "major", "Unused.", "remove it", "resolved", "request_changes")]
   and json.loads((G / "inbox.jsonl").read_text().splitlines()[-1])["comments"] == said and turn("chat1") == [])
ok("the verdict is saved as a decision", db.list_decisions(G)[-1]["what"] == "Review: Request changes")
ok("a second submit sends nothing new", bridge.review_submit("t-1", G, "approve", to="chat1")["sent"] == [] and turn("chat1") == [])
ok("case 1: close is saved, and nothing is sent", bridge.comment_do("t-1", G, k1["id"], "close")["comment"]["status"] == "closed"
   and turn("chat1") == [] and sent == [])
ok("a closed finding takes no reply", not bridge.comment_do("t-1", G, k1["id"], "reply", "x")["ok"])


def chat_change(cid: str, **fields: object) -> None:
    comments.change(G, cid, lambda r: ({**r, "delivered_at": None, **fields}, None))


chat_change(k4["id"], body="Too long; split it.", chat_change="edited", edited_at="2026-12-05T10:00:00Z")
chat_change(k5["id"], status="deleted", chat_change="withdrawn")
chat_change(k3["id"], status="deleted")
got = {c["id"]: (c["status"], c["chat_change"], c["said"]) for c in turn("chat1")}
ok("an edit and a withdrawal reach the chat, each phrased as what happened to that comment; "
   "a plain deleted row does not",
   got == {k4["id"]: ("resolved", "edited", f"The user edited comment {k4['id']}; this text replaces the one you had."),
           k5["id"]: ("deleted", "withdrawn", f"The user withdrew comment {k5['id']}; leave what it asked.")})
chat_change(k5["id"], status="resolved", chat_change="restored")
ok("a restore reaches the chat too", [(c["id"], c["said"]) for c in turn("chat1")] == [(k5["id"], f"The user restored comment {k5['id']}; it holds again.")])

HEADS = [x["heading"] for x in steps.handoff()[0]["file_sections"]]
HEAD = subprocess.run(["git", "-C", str(REPO), "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip()
H1, H2 = G / "docs" / "handoffs" / "chat1.md", G / "docs" / "handoffs" / "chat2.md"
(G / "group.json").write_text(json.dumps({"cwd": {"coordinator": str(WORK)}, "agents": {
    "chat1": {"role": "helper", "helper": True, "label": "Plan", "step": "plan", "handoff": str(H1)},
    "chat2": {"role": "helper", "helper": True, "label": "Build", "step": "implement", "handoff": str(H2), "after": str(H1)},
    "chat3": {"role": "helper", "helper": True, "label": "Ask"}}}))
parts = {h: "None" for h in HEADS} | {"Header": f"- app: branch main, commit {HEAD[:7]}", "Changes": "- file:app/a.py#L2 renames it", "Agreed": ""}
ok("handoff_read with no handoff before says so", call("handoff_read", role="chat1")
   == (False, "No step before this one left a handoff; start from the user's words in the chat."))
ok("handoff_write from a session with no type is refused", call("handoff_write", role="chat3", sections=parts)
   == (False, "Only a step's session writes a handoff; this session runs no step."))
ok("handoff_write with a heading missing names it", call("handoff_write", role="chat1", sections={**parts, "Next": None} | {"Extra": "x"})[0] is False)
short = {h: t for h, t in parts.items() if h != "Learnings"}
ok("handoff_write says which heading is missing", "sections needs Learnings" in call("handoff_write", role="chat1", sections=short)[1])
done, said = call("handoff_write", role="chat1", sections=parts)
entry = json.loads((G / "inbox.jsonl").read_text().splitlines()[-1])
ok("handoff_write saves every heading in order, an empty one as None, and shows the user a handoff card",
   done and [l[3:] for l in H1.read_text().splitlines() if l.startswith("## ")] == HEADS and "## Agreed\n\nNone" in H1.read_text()
   and (entry["kind"], entry["from"], entry["label"]) == ("handoff", "chat1", "Plan"))
done, said = call("handoff_read", role="chat2")
ok("handoff_read gives the previous handoff, and git matches it", done and json.loads(said)["file"] == str(H1)
   and json.loads(said)["resume_check"] == {"matches": True, "mismatches": []})
H1.write_text(H1.read_text().replace(HEAD[:7], "0000000").replace("- file:app/a.py#L2", "- file:app/a.py#L9 and file:app/gone.py#L1"))
said = json.loads(call("handoff_read", role="chat2")[1])["resume_check"]
ok("a moved commit, a line no longer there and a missing file are each told", not said["matches"] and len(said["mismatches"]) == 3
   and said["mismatches"][0].startswith("app is on branch main at") and "file:app/gone.py is not there." in said["mismatches"])


def newest_card() -> tuple:
    found = max((G / "ask-cards").glob("a*.json"), key=lambda f: int(f.stem[1:]))
    return found.stem, json.loads(found.read_text())


def progress(kind: str) -> list:
    return db.with_task(G, lambda c: db.rows(c, "SELECT title, note FROM progress WHERE kind = ? ORDER BY rowid", (kind,)))


cases = [{"title": f"case {i}", "input": f"in {i}", "expected": f"out {i}"} for i in range(1, 6)]
ASK = {"about": "The 5 cases for the retry bug, listed on this card", "why": "Testing checks only the cases you approve"}
ok("cases_card refuses a case with a field missing", not call("cases_card", cases=[{"title": "x", "input": "y"}], **ASK)[0])
before_cards = len(list((G / "ask-cards").glob("a*.json")))
done, said = call("cases_card", cases=cases, about=" ")
ok("cases_card with no about or why is refused, saying what to add, and puts up no card",
   not done and said.startswith("A question card says what it is about, why it is asked and what each answer changes. Add about: ")
   and "; why: why you ask it now" in said and "changes:" not in said and said.endswith("Then send the card again.")
   and len(list((G / "ask-cards").glob("a*.json"))) == before_cards)
done, said = call("cases_card", cases=cases, **ASK)
cid, c = newest_card()
ok("cases_card keeps every case and shows the first 4 (the rest behind Show N more), nothing picked, no recommendation",
   done and (len(c["body"]["cases"]), c["body"]["show"]) == (5, 4)
   and c["options"] == ["Approve the cases", "Change them"] and "recommended" not in c and c["answer"] is None)
ok("the card carries what it is about, why, and what each answer changes",
   (c["about"], c["why"]) == (ASK["about"], ASK["why"]) and len(c["changes"]) == 2 and c["changes"][0].startswith("The cases are saved"))
ok("asking for changes saves nothing", notepad_mcp.answer_card(G, cid, 2, "add a timeout case")
   == (True, "The user asks for changes to the cases: add a timeout case.") and progress("case") == [])
call("cases_card", cases=cases[:3], **ASK)
ok("the card's count is the number of cases it holds, not the number the agent wrote",
   newest_card()[1]["about"] == "The 3 cases for the retry bug, listed on this card")
done, said = notepad_mcp.answer_card(G, newest_card()[0], 1)
ok("approved cases become progress items of kind case", done and progress("case") == [{"title": f"case {i}", "note": f"in {i} -> out {i}"} for i in (1, 2, 3)])

ways = [{"name": "Retry in the client", "how": "wrap fetch", "cost": "small"}, {"name": "Retry in a queue", "how": "a job queue", "cost": "large"}]
plan = {"ways": ways, "files": [{"address": "file:app/a.py#L2", "why": "the call"}], "slices": [{"title": "first retry", "cases": ["case 1"]}],
        "about": "Two ways to retry the upload, listed on this card", "why": "Building starts only on the way you pick"}
ok("plan_card refuses a recommendation that is not a way", not call("plan_card", **plan, recommended="Other")[0])
ok("plan_card refuses 5 ways: each way is an answer", "4 answers at most" in call("plan_card", **{**plan, "ways": ways * 3})[1])
ok("plan_card with no why is refused, naming why", "Add why: " in call("plan_card", **{**plan, "why": ""})[1])
call("plan_card", **plan)
c = newest_card()[1]
ok("plan_card with no recommendation recommends nothing; each way is an option, then Change it",
   "recommended" not in c and c["options"] == ["Go with Retry in the client", "Go with Retry in a queue", "Change it"])
ok("each plan option says what it changes", len(c["changes"]) == 3 and "Retry in a queue (large)" in c["changes"][1] and c["changes"][2].startswith("Nothing is saved"))
call("plan_card", **plan, recommended="Retry in the client")
cid, c = newest_card()
ok("a real recommendation is shown as one", c["recommended"] == "Go with Retry in the client")
done, said = notepad_mcp.answer_card(G, cid, 2)
ok("the approved plan is saved as doc:plan with the chosen way, its slices as progress items", done and "doc:plan" in said
   and "## Way: Retry in a queue" in (G / "docs" / "plan.md").read_text() and progress("slice") == [{"title": "first retry", "note": "case 1"}])
call("plan_card", **plan)
notepad_mcp.answer_card(G, newest_card()[0], 1)
ok("a second approved plan replaces doc:plan", "## Way: Retry in the client" in (G / "docs" / "plan.md").read_text()
   and [e["slug"] for e in task_docs.index(G)].count("plan") == 1)
got = [(r["kind"], r["session"], r["what"], r["answer"]) for r in db.list_activity(G) if r["kind"] in ("plan", "cases")]
ok("every answered cases and plan card is saved as activity, with the option picked and what was typed, pointing at its card",
   got == [("cases", "builder", "Are these the cases?", "Change them: add a timeout case"), ("cases", "builder", "Are these the cases?", "Approve the cases"),
           ("plan", "builder", "Which way do we build it?", "Go with Retry in a queue"), ("plan", "builder", "Which way do we build it?", "Go with Retry in the client")]
   and all(r["points_to"].startswith("card:a") for r in db.list_activity(G)))


ok("decision_add needs a reason", not call("decision_add", what="use a queue", reason=" ")[0])
done, said = call("decision_add", what="retry three times", reason="the user's network drops often")
ok("decision_add saves the decision with its reason and who made it", done and [(d["what"], d["reason"], d["by"]) for d in db.list_decisions(G)][-1]
   == ("retry three times", "the user's network drops often", "agent:builder") and changes()[-1]["address"].startswith("decision:d-"))

case_id = db.with_task(G, lambda c: db.rows(c, "SELECT id FROM progress WHERE kind = 'case' ORDER BY rowid"))[0]["id"]
(G / "shots").mkdir()
(G / "shots" / "login.png").write_bytes(b"png")
ok("evidence_add refuses a case that is not there", not call("evidence_add", case="p-99", kind="log", path="shots/login.png", passed=True)[0])
ok("evidence_add refuses a file outside the task's folder", not call("evidence_add", case=case_id, kind="log", path="../../app.db", passed=True)[0])
ok("evidence_add refuses passed that is not true or false", not call("evidence_add", case=case_id, kind="log", path="shots/login.png", passed="yes")[0])
done, said = call("evidence_add", case=case_id, kind="screenshot", path="shots/login.png", passed=False)
ev = db.with_task(G, lambda c: db.rows(c, "SELECT progress, kind, path, passed, by FROM evidence"))
ok("evidence_add points to the file from the case, failed", done and ev == [{"progress": case_id, "kind": "screenshot", "path": str((G / "shots" / "login.png").resolve()),
                                                                              "passed": 0, "by": "agent:builder"}])
(REPO / "b.py").write_text("x\n")
ok("evidence_add takes a file in the code's folder too", call("evidence_add", case=case_id, kind="log", path="app/b.py", passed=True)[0])

ok("request_throwaway names the task's repositories when one is unknown", call("request_throwaway", repository="web", reason="try")
   == (False, "request_throwaway needs reason and repository, one of: app."))
done, said = call("request_throwaway", repository="app", reason="try a queue")
cid, c = newest_card()
ok("request_throwaway puts up a card and makes nothing before the yes", done and c["options"] == ["Make the throwaway branch", "Do not make it"]
   and not (WORK / "app-throwaway1").exists())
ok("on no nothing is made", notepad_mcp.answer_card(G, cid, 2) == (True, "The user said no to a throwaway branch of app.")
   and not (WORK / "app-throwaway1").exists())
call("request_throwaway", repository="app", reason="try a queue")
done, said = notepad_mcp.answer_card(G, newest_card()[0], 1)
branch = subprocess.run(["git", "-C", str(WORK / "app-throwaway1"), "branch", "--show-current"], capture_output=True, text=True).stdout.strip()
ok("on yes the throwaway folder is made inside the task's folder, on its own branch; the task's branch stays", done
   and branch == "throwaway/app-1" and subprocess.run(["git", "-C", str(REPO), "branch", "--show-current"], capture_output=True, text=True).stdout.strip() == "main")

kept = (G / "group.json").read_text()
(G / "group.json").write_text(json.dumps({**json.loads(kept), "agents": {"chat1": {"role": "helper", "helper": True, "label": "Build", "step": "implement"}}}))
mine = bridge.comment_add("t-1", G, "doc:retry-design", 2, "Name the wait.", to="chat1")
stray = bridge.comment_add("t-1", G, "doc:retry-design", 2, "Who reads this?", to="chat9")
got = turn("chat1")
entry = json.loads((G / "inbox.jsonl").read_text().splitlines()[-1])
ok("S1 a comment written while a session's chat is open reaches that session at its next turn; an unknown session is refused",
   mine["comment"]["delivered_to"] == "chat1" and not stray["ok"] and [c["id"] for c in got] == [mine["comment"]["id"]]
   and turn("chat1") == [] and entry["to"] == "chat1")
ok("S2 its comment card shows in that session's chat", [i.get("to") for i in bridge.chat_items([entry], [], [], None, lambda b, t: b)] == ["chat1"])
sent.clear()
loose = comments.add(G, "user", "doc:retry-design", 2, "Who reads this?", kind="review")[0]
given = bridge.comment_do("t-1", G, loose["id"], "assign", assignee="chat1")
ok("S3 a comment can be assigned to a session, which is told to fix it", given["ok"] and sent == [("chat1", f"fix review comment {loose['id']} on doc:retry-design:2: Who reads this?")])
(G / "group.json").write_text(kept)

db.with_task(G, lambda c: c.executemany("INSERT INTO words (word, meaning, by, state, at) VALUES (?, ?, 'agent:chat1', 'new', '2026-12-16T00:00:00Z')",
                                        [("slot", "a free hour"), ("crew", "the people on a job")]) and c.commit())
db.add_change(G, "user", "word:slot", "update")
cli = subprocess.run([sys.executable, str(HERE / "session_tools.py"), "words", str(G), "chat7"], capture_output=True, text=True)
ok("a session's prompt carries the task's whole word list, each word with its meaning; a task with no list adds nothing",
   cli.stdout.splitlines()[-2:] == ["- crew: the people on a job", "- slot: a free hour"] and cli.stdout.startswith("\n## Words\n")
   and session_tools.words_block(T) == "")
ok("building the prompt sets the session's read mark at the newest change, so a later change still reaches it",
   json.loads((G / "words-seen.json").read_text())["chat7"] == db.with_task(G, lambda c: c.execute("SELECT max(rowid) FROM changes").fetchone()[0]))

print(f"\n{passed} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
