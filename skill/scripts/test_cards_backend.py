#!/usr/bin/env python3
import io
import json
import os
import shutil
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path

T = Path(tempfile.mkdtemp()).resolve()
os.environ["SHARED_SPACE_ROOT"] = str(T / "spaces")
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import cards
import db
import note_words
import notepad_mcp
import skill_install

passed, failed = 0, []


def ok(name, cond):
    global passed
    if cond:
        passed += 1
        print(f"ok   {name}")
    else:
        failed.append(name)
        print(f"FAIL {name}")


G = T / "spaces" / "t-1"
REPO = T / "work" / "app"
REPO.mkdir(parents=True)
subprocess.run(["git", "init", "-q", str(REPO)], check=True)
subprocess.run(["git", "-C", str(REPO), "remote", "add", "origin", "https://github.com/me/app"], check=True)
G.mkdir(parents=True)
(G / "group.json").write_text(json.dumps({"cwd": {"builder": str(T / "work")}}))
call = lambda tool, **a: notepad_mcp.call("group.sh", "t-1", "builder", tool, a)
card = lambda cid: json.loads((G / "ask-cards" / f"{cid}.json").read_text())

ok("a card with 5 options is refused", notepad_mcp.card_problems(list("abcde"), None) != [])
ok("a card with 1 option is refused", notepad_mcp.card_problems(["a"], None) != [])
ok("a recommendation that is not an option is refused", notepad_mcp.card_problems(["a", "b"], "c") != [])
ok("2 to 4 options with no recommendation pass", notepad_mcp.card_problems(["a", "b", "c", "d"], None) == [])
ok("a question card with no context is refused, naming all three things to add",
   notepad_mcp.put_card(G, "builder", "cases", "Are these the cases?", {}, ["Yes", "No"]) == (False, (
       'A question card says what it is about, why it is asked and what each answer changes. Add about: what the question is about and where the user sees it, '
       'as "The 5 cases for the retry bug, listed on this card"; why: why you ask it now, as "Testing checks only the cases you approve"; '
       "changes: one line per option, in the options' order, saying what that answer changes. Then send the card again.")))
ok("changes must give one line per option", "Add changes:" in notepad_mcp.put_card(G, "builder", "cases", "Q?", {}, ["Yes", "No"],
                                                                                  context={"about": "a", "why": "b", "changes": ["only one"]})[1])
ok("a refused card leaves nothing behind", not list((G / "ask-cards").glob("a*.json")))
CONTEXT = {"about": " The 2 cases on this card ", "why": "Testing checks only approved cases", "changes": ["They are saved", "Nothing is saved"]}
done, said = notepad_mcp.put_card(G, "builder", "cases", "Q?", {"cases": []}, ["Approve the cases", "Change them"], context=CONTEXT)
ok("with about, why and one change per option it is put up, trimmed",
   done and {k: card("a1")[k] for k in ("about", "why", "changes")} == {**CONTEXT, "about": "The 2 cases on this card"})
(G / "ask-cards" / "a1.json").write_text(json.dumps({k: v for k, v in card("a1").items() if k not in ("about", "why", "changes")}))
ok("a card stored before context existed is still answered", notepad_mcp.answer_card(G, "a1", 2)[0] and card("a1")["answer"]["option"] == 2)
for f in (G / "ask-cards").iterdir():
    f.unlink()

pb = dict(request="skip the tests", wrong="no check", why="the step's goal is working code", better="write one test",
          cost_of_request="bugs later", cost_of_better="ten minutes")
ok("push_back with a field missing says which", call("push_back", request="x") == (False, "Needs wrong, why, better, cost_of_request, cost_of_better."))
done, said = call("push_back", **pb)
c = card("a1")
ok("push_back puts up a card that waits", done and "a1 waits" in said and c["answer"] is None)
ok("its 2 options, advice recommended, nothing picked", c["options"] == ["Keep your choice: skip the tests", "Take the advice: write one test"]
   and c["recommended"] == c["options"][1] and "selected" not in c)
ok("keeping the choice is saved as a decision with the advice", notepad_mcp.answer_card(G, "a1", 1)
   == (True, "You chose skip the tests over my advice write one test.")
   and [(d["what"], d["advice"], d["by"]) for d in db.list_decisions(G)] == [("skip the tests", "write one test", "user")])
ok("a card is answered once", notepad_mcp.answer_card(G, "a1", 2) == (False, "Card a1 is already answered."))
call("push_back", **pb, confirm=True)
ok("a security choice needs the typed yes", not notepad_mcp.answer_card(G, "a2", 1)[0] and card("a2")["answer"] is None)
ok("with 'yes, I accept' it is kept", notepad_mcp.answer_card(G, "a2", 1, "Yes, I accept")[0])
call("push_back", **pb)
ok("taking the advice saves it with the reason", notepad_mcp.answer_card(G, "a3", 2)[0] and db.list_decisions(G)[-1]["what"] == "write one test"
   and db.list_decisions(G)[-1]["advice"] is None)
ok("an unknown card is said", notepad_mcp.answer_card(G, "../x", 1) == (False, "There is no card ../x."))
call("push_back", **pb)
ok("a comment with no words answers nothing", not notepad_mcp.answer_card(G, "a4", 0, "  ")[0] and card("a4")["answer"] is None)
ok("a comment answers the card with the user's words and saves no decision",
   notepad_mcp.answer_card(G, "a4", 0, "why not a smoke test?") == (True, "You commented instead of picking: why not a smoke test?")
   and card("a4")["answer"]["option"] == 0 and len(db.list_decisions(G)) == 3)
for f in (G / "ask-cards").glob("a4.*"):
    f.unlink()

PLUGIN = T / "plugin"
PLUGIN.mkdir()
(PLUGIN / "sources.json").write_text(json.dumps({"description": "", "sources": {}, "skills": []}))
skill_install.PLUGIN = PLUGIN
for part in ("steps", "schema", "app"):
    shutil.copytree(HERE.parent / part, T / "root" / part)
skill_install.steps.ROOT = T / "root"
SRC = T / "mine" / "good-skill"
SRC.mkdir(parents=True)
(SRC / "SKILL.md").write_text("---\nname: good-skill\n---\n")
(SRC / ".env").write_text("SECRET=1")
(T / "mine" / "LICENSE").write_text("MIT License\n")
ok("skill_request refuses what is neither a link nor a skill folder", not call("skill_request", skill="nope", step_id="plan", reason="r")[0])
call("skill_request", skill=str(SRC), step_id="plan", reason="needs it")
ok("skill_request card: install or not, no recommendation", card("a4")["options"] == ["Install it", "Do not install it"] and "recommended" not in card("a4"))
done, said = notepad_mcp.answer_card(G, "a4", 1)
src = json.loads((PLUGIN / "sources.json").read_text())
ok("on yes the folder is copied without its .env", done and (PLUGIN / "good-skill" / "SKILL.md").exists() and not (PLUGIN / "good-skill" / ".env").exists())
ok("and sources.json has its row with the licence", src["skills"] == [{"name": "good-skill", "source": "local:good-skill", "changed": ""}]
   and src["sources"]["local:good-skill"]["license"] == "MIT License")
ok("and it is added to the step the card named",
   "good-skill" in json.loads((T / "root/steps/plan.json").read_text())["skills"] and "plan step's skills list" in said)
ok("a skill already there is never replaced", skill_install.install(SRC) == (False, "A skill called good-skill is already in ai_sloth; nothing was changed."))
call("skill_request", skill=str(SRC), step_id="plan", reason="r")
ok("on no nothing is installed", notepad_mcp.answer_card(G, "a5", 2) == (True, f"The user said no to installing {SRC}."))

SHA = "a" * 40


def fake_github(req, timeout):
    url = req.full_url
    if url.endswith("/license"):
        return io.BytesIO(json.dumps({"license": {"spdx_id": "Apache-2.0"}}).encode())
    if "/commits/" in url:
        return io.BytesIO(json.dumps({"sha": SHA}).encode())
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz") as t:
        for name, data in (("skills/web-skill/SKILL.md", b"x"), ("skills/web-skill/a/b.md", b"y"), ("skills/other/SKILL.md", b"z")):
            info = tarfile.TarInfo(f"o-r-{SHA[:7]}/{name}")
            info.size = len(data)
            t.addfile(info, io.BytesIO(data))
        link = tarfile.TarInfo(f"o-r-{SHA[:7]}/skills/web-skill/evil")
        link.type, link.linkname = tarfile.SYMTYPE, "/etc/passwd"
        t.addfile(link)
    return io.BytesIO(buf.getvalue())


ok("a link that is not a skill folder link is refused", not skill_install.install("https://github.com/o/r")[0])
done, said = skill_install.install("https://github.com/o/r/tree/main/skills/web-skill", fetch=fake_github)
src = json.loads((PLUGIN / "sources.json").read_text())
ok("from GitHub: only that folder, pinned to the commit", done and sorted(p.relative_to(PLUGIN / "web-skill").as_posix() for p in (PLUGIN / "web-skill").rglob("*"))
   == ["SKILL.md", "a", "a/b.md"])
ok("its row names the repository, commit and licence", src["sources"]["o/r"] == {"repo": "https://github.com/o/r", "commit": SHA, "path": "skills/web-skill",
                                                                                  "license": "Apache-2.0"})

(G / "group.json").write_text(json.dumps({"cwd": {"builder": str(T / "work"), "coordinator": str(T / "work")}}))
ok("no session tool saves or lists a learning", "learning_add" not in {t["name"] for t in notepad_mcp.TOOLS} and not call("list", module="learning")[0])
ok("list refuses an unknown module", not call("list", module="lint")[0])

ok("add_word keeps the word at once, no yes needed", call("add_word", word="Flux", meaning="the data pipe")[0] and db.list_words(G, "kept")[0]["word"] == "flux")
ok("notes explain it straight away", "flux = the data pipe" in note_words.words("the flux broke", G)["line"])
ok("several words in one call; one already there gets its new meaning",
   call("add_word", words=[{"word": "Gate", "meaning": "the check before Review"}, {"word": "flux", "meaning": "the job data pipe"}])[0]
   and {w["word"]: w["meaning"] for w in db.list_words(G)} == {"flux": "the job data pipe", "gate": "the check before Review"})
ok("a word with no meaning is refused, and nothing is kept", not call("add_word", words=[{"word": "x", "meaning": "y"}, {"word": "z"}])[0]
   and "x" not in {w["word"] for w in db.list_words(G)})

ok("add_comment no longer says lint breaks block Review", "lint break" not in next(t for t in notepad_mcp.TOOLS if t["name"] == "add_comment")["description"])
(G / "group.json").write_text(json.dumps({**json.loads((G / "group.json").read_text()), "agents": {"chat1": {"helper": True, "step": "review"}}}))
review_blocked = notepad_mcp.blocked_tools("t-1", "chat1")
ok("a Review session may add a word but not change a document: its type lists its tools", "add_word" not in review_blocked and "update_doc" in review_blocked)
ok("every card tool is offered", {"push_back", "skill_request", "add_word"} <= {t["name"] for t in notepad_mcp.TOOLS})

r = subprocess.run([sys.executable, str(HERE / "notepad_mcp.py"), "answer", "t-1", "a1", "1"], capture_output=True, text=True)
ok("the answer command says an answered card", r.returncode == 1 and "already answered" in r.stdout)

RG = T / "spaces" / "t-2"
RG.mkdir()
(RG / "group.json").write_text(json.dumps({"cwd": {"coordinator": str(T / "work")}}))
gate = lambda command, cwd=REPO: cards.refuse(RG, "t-2", "group.sh", "Bash", {"command": command}, str(cwd))
RESET = "git reset --hard HEAD~1"


def risky_card(command, by="window", **exact):
    spec = {"type": "approval", "kind": "risky-command", "title": "Move the branch back one commit", "why": "The last commit was a mistake",
            "scope": "main issue", "what_will_happen": ["The command runs once"],
            "exact": {"command": command, "cwd": str(REPO), "risk": "moves the branch back 1 commit; it stays only in the reflog for about 90 days",
                      "why": "the last commit is wrong", "undo": "git reset --hard ORIG_HEAD", **exact}}
    made = cards.new(RG, spec)
    with (RG / "card-answers.jsonl").open("a") as f:
        f.write(json.dumps({"id": made["id"], "version": made["version"], "hash": made["hash"], "choice": "approve", "by": by, "at": "now"}) + "\n")
    return made


ok("a reset to a commit names the risky-command card, never 'the user does it'", "raise a risky-command card" in (gate(RESET) or "") and "themselves" not in gate(RESET))
ok("a risky-command card with no undo is refused, naming the fields", any('"undo"' in p for p in cards.new(RG, {"type": "approval", "kind": "risky-command", "title": "t", "why": "w",
   "scope": "main issue", "what_will_happen": ["x"], "exact": {"command": RESET, "cwd": str(REPO), "risk": "r", "why": "w"}})["problems"]))
made = risky_card(RESET)
ok("an approved card lets nothing else through: another command, or the same in another folder",
   gate("git reset --hard HEAD~2") is not None and gate(RESET, T / "work") is not None)
ok("the approved command runs once, exactly as written", gate(RESET) is None)
ok("and is used up: the same command again needs a new card", gate(RESET) is not None
   and next(c for c in cards.listing(RG) if c["id"] == made["id"] and c["version"] == made["version"])["state"] == "used")
risky_card("cat .env")
ok("secrets stay refused even with an approved card", gate("cat .env") == cards.ENV_WHY)
risky_card("git commit -m x")
ok("a commit still needs its own commit card", "A commit or a push runs only for a card" in (gate("git commit -m x") or ""))
risky_card(RESET, by="always")
ok("Approve always never answers a risky-command card", "risky-command" in cards.NEVER_ALWAYS and gate(RESET) is not None)

print(f"\n{passed} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
