#!/usr/bin/env python3
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import publish as P

T = Path(tempfile.mkdtemp(prefix="sloth-publish-"))
passed, failed = 0, []
TOKEN = "ghp_test_value_never_shown_1234"


def ok(name, cond):
    global passed
    if cond:
        passed += 1
        print(f"ok   {name}")
    else:
        failed.append(name)
        print(f"FAIL {name}")


def sh(cwd, *args):
    return subprocess.run(["git", "-C", str(cwd), *args], capture_output=True, text=True, check=True).stdout.strip()


CALLS, ANSWERS = [], []


def fake_request(method, url, headers, body=None):
    CALLS.append((method, url, headers, body))
    return ANSWERS.pop(0) if ANSWERS else (500, {"message": "no answer set"})


P.request = fake_request
SECRETS = {"GITHUB_TOKEN": TOKEN}
P.secret = lambda g, name: SECRETS.get(name)

bare, task, g = T / "remote.git", T / "task", T / "sloth-pla-7"
subprocess.run(["git", "init", "-q", "--bare", "-b", "main", str(bare)], check=True)
task.mkdir()
subprocess.run(["git", "clone", "-q", str(bare), str(task / "app")], check=True, capture_output=True)
repo = task / "app"
for k, v in (("user.name", "Test"), ("user.email", "t@example.com"), ("commit.gpgsign", "false")):
    sh(repo, "config", k, v)
(repo / "a.txt").write_text("one\n")
sh(repo, "add", "-A"); sh(repo, "commit", "-q", "-m", "start"); sh(repo, "push", "-q", "origin", "main")
sh(repo, "remote", "set-head", "origin", "main")
sh(repo, "remote", "set-url", "origin", "https://github.com/acme/app.git")
sh(repo, "remote", "set-url", "--push", "origin", str(bare))
sh(repo, "checkout", "-q", "-b", "2215")
(repo / "a.txt").write_text("two\n")
g.mkdir()
(g / "group.json").write_text(json.dumps({"front": "ai_sloth", "cwd": {"coordinator": str(task), "builder": str(task)}, "task_title": "Add the export button"}))

c = P.card(g)
r = c["repos"][0] if c["repos"] else {}
ok("card: one row per repository of the task folder", len(c["repos"]) == 1 and r["repo"] == str(repo))
ok("card: branch, base from origin/HEAD, GitHub remote, one changed file", (r["branch"], r["base"], r["remote"], r["changed"]) == ("2215", "main", "acme/app", 1))
ok("card: nothing is ticked; the message starts as the task title", not (r["commit"] or r["push"] or r["pull_request"]) and r["message"] == "Add the export button")
ok("card: no handoffs, nothing not done, no yes needed", c["not_done"] == [] and c["needs_yes"] is False)

(g / "docs" / "handoffs").mkdir(parents=True)
(g / "docs" / "handoffs" / "step1.md").write_text("## Not verified\n- None\n## Next\n- go\n")
(g / "docs" / "handoffs" / "step2.md").write_text("## Not verified\n- Case 2 was not run\n- [ ] lint not run after the last change\n")
c = P.card(g)
ok("card: every step's Not verified lines, None left out", c["not_done"] == ["step2: Case 2 was not run", "step2: lint not run after the last change"] and c["needs_yes"])

pick = {"repo": str(repo), "commit": True, "message": "Add the export button\n\nCo-Authored-By: Claude <noreply@anthropic.com>", "push": True, "pull_request": True, "body": "What changed"}
res = P.run(g, {"repos": [pick]})
ok("run: something not done and no yes does nothing", res.get("need") == "yes" and sh(repo, "log", "-1", "--format=%s") == "start" and not CALLS)

ANSWERS.append((201, {"html_url": "https://github.com/acme/app/pull/9"}))
res = P.run(g, {"yes": "Yes", "repos": [pick]})
ok("run: commit, push and pull request all done", res["ok"] and res["rows"][0]["said"][-1] == "pull request opened: https://github.com/acme/app/pull/9")
ok("run: the commit message carries no AI attribution", sh(repo, "log", "-1", "--format=%B").strip() == "Add the export button")
ok("run: the branch reached the local bare remote", sh(bare, "rev-parse", "2215") == sh(repo, "rev-parse", "HEAD"))
m, url, h, body = CALLS[-1]
ok("run: the pull request asks GitHub for head 2215 into main, the token only in its header",
   (m, url, body["head"], body["base"], body["title"]) == ("POST", "https://api.github.com/repos/acme/app/pulls", "2215", "main", "Add the export button")
   and h["Authorization"] == f"Bearer {TOKEN}" and TOKEN not in json.dumps(res))

ANSWERS.extend([(422, {"message": "Validation Failed", "errors": [{"message": "A pull request already exists for acme:2215."}]}),
                (200, [{"html_url": "https://github.com/acme/app/pull/9"}])])
res = P.run(g, {"yes": "yes", "repos": [{"repo": str(repo), "pull_request": True}]})
ok("run: a pull request already open is found and said", res["ok"] and "open already: https://github.com/acme/app/pull/9" in res["status"])
ok("published: the pull request's link is kept once, with its number", P.pull_requests(g) == [{"url": "https://github.com/acme/app/pull/9", "number": 9}])
(repo / "a.txt").write_text("three\n")
res = P.run(g, {"yes": "yes", "repos": [{"repo": str(repo), "commit": True, "message": "Three"}]})
ok("published: a later publish with no pull request keeps the link", res["ok"] and P.pull_requests(g) == [{"url": "https://github.com/acme/app/pull/9", "number": 9}])

CALLS.clear()
ANSWERS.append((None, {"message": "offline"}))
ok("task pull requests: offline gives only the published one, with no title or state, and no error",
   P.task_pull_requests(g) == [{"url": "https://github.com/acme/app/pull/9", "number": 9, "title": "", "state": ""}])
ANSWERS.append((200, [{"html_url": "https://github.com/acme/app/pull/9", "title": "Export button", "state": "closed", "merged_at": "2026-12-16T09:00:00Z"},
                      {"html_url": "https://github.com/acme/app/pull/12", "title": "Export follow-up", "state": "open", "merged_at": None},
                      {"html_url": "javascript:alert(1)", "title": "Bad link", "state": "open"}]))
BOTH = [{"url": "https://github.com/acme/app/pull/9", "number": 9, "title": "Export button", "state": "merged"},
        {"url": "https://github.com/acme/app/pull/12", "number": 12, "title": "Export follow-up", "state": "open"}]
ok("task pull requests: GitHub's API finds the branch's ones, asked by head branch; the published one gets its title and state; a bad link is dropped",
   P.task_pull_requests(g) == BOTH
   and CALLS[-1][:2] == ("GET", "https://api.github.com/repos/acme/app/pulls?head=acme%3A2215&state=all&per_page=100") and CALLS[-1][2]["Authorization"] == f"Bearer {TOKEN}")
ANSWERS.append((None, {"message": "offline"}))
ok("task pull requests: the found ones are kept in the task folder, so the board card and a later offline lookup show them",
   P.pull_requests(g) == [{"url": p["url"], "number": p["number"]} for p in BOTH] and P.task_pull_requests(g) == BOTH)
SECRETS.clear()
ok("task pull requests: with no saved token GitHub is not asked", P.task_pull_requests(g) == BOTH and len(CALLS) == 3)
SECRETS["GITHUB_TOKEN"] = TOKEN
(g / P.FOUND).unlink()

SECRETS.clear()
res = P.run(g, {"yes": "yes", "repos": [{"repo": str(repo), "pull_request": True}]})
ok("run: no saved GitHub token says how to add one", not res["ok"] and "GITHUB_TOKEN" in res["status"])

(repo / ".env").write_text("SECRET=1\n")
(repo / "b.txt").write_text("b\n")
res = P.run(g, {"yes": "yes", "repos": [{"repo": str(repo), "commit": True, "message": "more", "push": True}]})
ok("run: a key-like file stops the commit, other staged work stays staged, and the push is skipped",
   not res["ok"] and ".env" in res["status"] and len(res["rows"][0]["said"]) == 1
   and sh(repo, "diff", "--cached", "--name-only") == "b.txt")
(repo / ".env").unlink()

sh(repo, "stash", "-q", "-u"); sh(repo, "checkout", "-q", "main")
before = sh(bare, "rev-parse", "main")
res = P.run(g, {"yes": "yes", "repos": [{"repo": str(repo), "push": True}]})
ok("run: the base branch is never pushed", not res["ok"] and "base branch" in res["status"] and sh(bare, "rev-parse", "main") == before)

res = P.run(g, {"yes": "yes", "repos": [{"repo": str(T), "commit": True, "message": "x"}]})
ok("run: a folder that is not one of the task's repositories is refused", not res["ok"] and "not one of this task's repositories" in res["status"])

said = [{"id": "k1", "file": "app/a.txt", "line": 1, "kind": "review", "status": "open", "blocking": False},
        {"id": "k2", "file": "doc:plan", "line": 1, "kind": "review", "status": "open", "blocking": False},
        {"id": "k3", "file": "app/a.txt", "line": 2, "kind": "info", "status": "open", "blocking": False},
        {"id": "k4", "file": "app/a.txt", "line": 3, "kind": "review", "status": "resolved", "blocking": False}]
(g / "comments.jsonl").write_text("".join(json.dumps(x) + "\n" for x in said))
ok("card: an open review comment on the code is listed; one on a doc, a note and a resolved one are not",
   [x["id"] for x in P.card(g)["open_comments"]] == ["k1"])
(repo / "c.txt").write_text("c\n")
head = sh(repo, "rev-parse", "HEAD")
res = P.run(g, {"yes": "yes", "repos": [{"repo": str(repo), "commit": True, "message": "x"}]})
ok("run: an open review comment on the code holds publishing back, and nothing is committed",
   not res["ok"] and res["need"] == "comments" and "still open (1)" in res["status"] and sh(repo, "rev-parse", "HEAD") == head)
(g / "comments.jsonl").unlink()
(repo / "c.txt").unlink()

out = subprocess.run([sys.executable, str(HERE / "publish.py"), "card", str(g)], capture_output=True, text=True)
ok("cli: card prints the card as JSON", out.returncode == 0 and json.loads(out.stdout)["repos"][0]["branch"] == "main")
ok("clean: a footer line of AI attribution is removed, the rest kept", P.clean("Fix it\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)\n") == "Fix it")

print(f"\n{passed} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
