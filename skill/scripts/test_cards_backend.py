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
ok("a question card that does not say what each answer changes is refused",
   notepad_mcp.put_card(G, "builder", "cases", "Are these the cases?", {}, ["Yes", "No"]) == (False, (
       "Add changes: one line per option, in the options' order, saying what that answer changes. Then send the card again.")))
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

run = lambda repo, *a: subprocess.run(["git", "-C", str(repo), *a], check=True, capture_output=True, text=True).stdout.strip()
API, WEB = T / "work" / "api", T / "work" / "web"


def staged(repo, text):
    (repo / "a.txt").write_text(text)
    run(repo, "add", "a.txt")
    return {"repo": str(repo), "branch": "main", "tree": run(repo, "write-tree"), "message": f"Change {repo.name}", "files": [{"path": "a.txt", "add": 1, "del": 0}]}


def steps(*each, replaces=None):
    return cards.new(RG, {"type": "approval", "kind": "several-steps", "title": "The next steps", "why": "It is tested", "scope": "main issue",
                          "what_will_happen": ["Each step below"], "exact": {"steps": [{"kind": kind, "repositories": list(of)} for kind, *of in each]}}, replaces)


def approve(made, *on):
    with (RG / "card-answers.jsonl").open("a") as f:
        f.write(json.dumps({"id": made["id"], "version": made["version"], "hash": made["hash"], "choice": "approve", "by": "window", "at": "now", **({"steps": on} if on else {})}) + "\n")


def state(made):
    return next(c["state"] for c in cards.listing(RG) if c["id"] == made["id"] and c["newest"])


for repo in (API, WEB):
    subprocess.run(["git", "init", "-q", "-b", "main", str(repo)], check=True)
    for key, value in (("user.name", "t"), ("user.email", "t@example.com"), ("commit.gpgsign", "false")):
        run(repo, "config", key, value)
    run(repo, "commit", "-q", "--allow-empty", "-m", "start")
api, web = staged(API, "one\n"), staged(WEB, "one\n")
for repo in (API, WEB):
    run(T, "init", "-q", "--bare", str(T / f"{repo.name}.git"))
    run(repo, "remote", "add", "origin", str(T / f"{repo.name}.git"))
push = lambda repo, **more: {"repo": str(repo), "remote": "origin", "branch": "main", **more}
pull = lambda repo: {"repo": str(repo), "base": "release", "head": "main", "title": f"Change {repo.name}", "body": "The whole description"}
on_origin = lambda repo: subprocess.run(["git", "-C", str(T / f"{repo.name}.git"), "log", "-1", "--format=%s", "main"], capture_output=True, text=True).stdout.strip()
opened = []
cards.github = lambda g, repo, method, path, body=None: opened.append((repo, body["head"])) or (201, {"html_url": "https://github.example/1"})
no = lambda *each: " ".join(steps(*each)["problems"])
ok("a card of several steps names each repository once, in full", "each repository once" in no(("commit", api, api))
   and f'commit in {WEB}: "exact" for a commit card needs "branch"' in no(("commit", api, {**web, "branch": ""})) and "the tree differs" in no(("commit", api, {**web, "tree": "other"})))
ok("the steps keep their order, and no other kind joins them", "in this order" in no(("push", push(API)), ("commit", api)) and "has its own card" in no(("commit", api), ("risky-command", api)))
ok("a push beside its commit sends only that commit, and the pull request only that branch",
   'leave "commit" out' in no(("commit", api), ("push", push(API, commit="f" * 40))) and "the branch the commit step commits on" in no(("commit", api), ("push", push(API, branch="other")))
   and "the branch the push step sends" in no(("commit", api), ("push", push(API)), ("pull-request", {**pull(API), "head": "other"}))
   and "needs a push step" in no(("commit", api), ("pull-request", pull(API))))
made = steps(("commit", api, web), ("push", push(API), push(WEB)), ("pull-request", pull(API)))
waits = no(("commit", web), ("push", push(WEB)))
ok("while it waits, the same step elsewhere is told to join it", f"--replaces {made['id']}" in waits and "as a several-steps card" in waits)
ok("nothing runs before the answer, on an answer that names no steps, or by an automatic yes", cards.do(RG, made["id"])[0] is False
   and (approve(made), state(made))[1] == "waiting" and "several-steps" in cards.NEVER_ALWAYS)
approve(made, "push", "pull-request")
ok("an answer that keeps a push without its commit runs nothing", state(made) == "waiting" and cards.do(RG, made["id"])[0] is False)
approve(made, "commit", "push")
hook = WEB / ".git/hooks/pre-commit"
hook.parent.mkdir(exist_ok=True)
hook.write_text("#!/bin/sh\nexit 1\n")
hook.chmod(0o755)
went, said = cards.do(RG, made["id"])
ok("it stops at the first failure and says which were done", not went and run(API, "log", "-1", "--format=%s") == "Change api" and on_origin(API) == "" and state(made) == "approved"
   and f"Done: commit in {API}. Not done: commit in {WEB}, push in {API}, push in {WEB}." in said)
hook.unlink()
went, said = cards.do(RG, made["id"])
ok("run again it does only what is left, then it is used up", went and said.startswith(f"{WEB}: committed") and run(API, "rev-list", "--count", "HEAD") == "2"
   and state(made) == "used" and "already acted on" in cards.do(RG, made["id"])[1])
ok("each repository's own commit is pushed, and the step turned off is not done", [on_origin(API), on_origin(WEB), opened] == ["Change api", "Change web", []])
api, web = staged(API, "one\ntwo\n"), staged(WEB, "one\ntwo\n")
made = steps(("commit", api, web))
approve(made, "commit")
staged(WEB, "one\nthree\n")
went, said = cards.do(RG, made["id"])
ok("when one repository no longer matches the card, none is touched", not went and "the tree differs" in said and f"Done: none. Not done: commit in {API}, commit in {WEB}." in said
   and run(API, "rev-list", "--count", "HEAD") == "2")

every = lambda one: (("commit", one), ("push", push(API)), ("pull-request", pull(API)))
made = steps(*every(api), replaces=made["id"])
approve(made, "commit", "push", "pull-request")
went, said = cards.do(RG, made["id"])
ok("commit, push and pull request run in order from one yes", went and on_origin(API) == "Change api" and opened == [(str(API), "main")] and state(made) == "used")
made = steps(*every(staged(API, "one\ntwo\nthree\n")))
approve(made, "commit", "push", "pull-request")
real, there = cards.act, run(T / "api.git", "rev-parse", "main")


def add_after_commit(g, card, kind, e):
    went = real(g, card, kind, e)
    if kind == "commit":
        run(API, "commit", "-q", "--allow-empty", "-m", "someone else")
    return went


cards.act = add_after_commit
went, said = cards.do(RG, made["id"])
cards.act = real
again, still = cards.do(RG, made["id"])
ok("a commit that moved before the push stops there, and stays stopped", not went and not again and "The branch main moved" in still and len(opened) == 1
   and run(T / "api.git", "rev-parse", "main") == there)
run(API, "reset", "-q", "--soft", "HEAD~2")
made = steps(*every(staged(API, "one\ntwo\nthree\n")), replaces=made["id"])
approve(made, "commit", "push", "pull-request")


def push_over(g, card, kind, e):
    went = real(g, card, kind, e)
    if kind == "push":
        run(T / "api.git", "update-ref", "refs/heads/main", there)
    return went


cards.act = push_over
went, said = cards.do(RG, made["id"])
cards.act = real
ok("a branch that moved on origin before the pull request stops there", not went and "on origin moved" in said and len(opened) == 1 and f"Not done: pull-request in {API}." in said)
made = steps(("commit", staged(API, "one\ntwo\nthree\nfour\n")), ("push", push(API)))
approve(made, "commit", "push")
run(API, "commit", "-q", "--allow-empty", "-m", "in between", "--only")
ok("a commit on top of something the card did not show is not made", "The branch moved since this card" in cards.do(RG, made["id"])[1])

OLD = T / "work" / "old"
subprocess.run(["git", "init", "-q", "-b", "main", str(OLD)], check=True)
for key, value in (("user.name", "t"), ("user.email", "t@example.com"), ("commit.gpgsign", "false")):
    run(OLD, "config", key, value)
run(T, "init", "-q", "--bare", str(T / "old.git"))
run(OLD, "remote", "add", "origin", str(T / "old.git"))
run(OLD, "commit", "-q", "--allow-empty", "-m", "start")
run(OLD, "push", "-q", "origin", "main")
run(OLD, "commit", "-q", "--allow-empty", "-m", "Older one\n\nIts second paragraph")
older = {"commit": run(OLD, "rev-parse", "HEAD"), "message": "Older one\n\nIts second paragraph"}
unpushed_on = lambda made: next(c for c in cards.listing(RG) if c["id"] == made["id"] and c["newest"])["exact"]["steps"][1]["repositories"][0]["unpushed"]
made = steps(("commit", staged(OLD, "one\n")), ("push", push(OLD, unpushed={"count": 0, "commits": []})), replaces=made["id"])
ok("a push card lists the older commits origin does not have, whatever the session wrote there", unpushed_on(made) == {"count": 1, "commits": [older]})
approve(made, "commit", "push")
run(OLD, "push", "-q", "origin", "main")
went, said = cards.do(RG, made["id"])
ok("when that list changed since the card, nothing runs and it says so", not went and "not the ones the card lists any more" in said and run(OLD, "rev-parse", "HEAD") == older["commit"])
made = steps(("commit", staged(OLD, "one\n")), ("push", push(OLD)), replaces=made["id"])
approve(made, "commit", "push")
went, said = cards.do(RG, made["id"])
ok("the card names the commit that was made, so the window can show it",
   next(c for c in cards.listing(RG) if c["id"] == made["id"] and c["newest"])["commits_made"] == {str(OLD): run(OLD, "rev-parse", "HEAD")})
ok("with no older commit the card lists none, and the push goes out", went and unpushed_on(made) == {"count": 0, "commits": []}
   and run(T / "old.git", "rev-parse", "main") == run(OLD, "rev-parse", "HEAD"))
run(OLD, "commit", "-q", "--allow-empty", "-m", "Newest")
newest = {"commit": run(OLD, "rev-parse", "HEAD"), "message": "Newest"}
made = cards.new(RG, {"type": "approval", "kind": "push", "title": "Push it", "why": "It is tested", "scope": "main issue", "what_will_happen": ["The push"],
                      "exact": push(OLD, commit=newest["commit"])})
ok("a push card of its own lists the commit it sends", next(c for c in cards.listing(RG) if c["id"] == made["id"])["exact"]["unpushed"] == {"count": 1, "commits": [newest]})

print(f"\n{passed} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
