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
import system

T = Path(tempfile.mkdtemp(prefix="sloth-publish-")).resolve()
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
P.gh_program = lambda: None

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
ok("card: one row per repository of the task folder", len(c["repos"]) == 1 and r["repo"] == system.shell_path(repo))
ok("card: branch, base from origin/HEAD, GitHub remote", (r["branch"], r["base"], r["remote"]) == ("2215", "main", "acme/app"))

sh(repo, "commit", "-q", "-am", "Export button from the last commit")
pick = {"repo": str(repo), "push": True, "pull_request": True, "title": "Add the export button\n\nCo-Authored-By: Claude <noreply@anthropic.com>", "body": "What changed"}
ANSWERS.append((201, {"html_url": "https://github.com/acme/app/pull/9"}))
res = P.run(g, {"repos": [pick]})
ok("run: push and pull request both done", res["ok"] and res["rows"][0]["said"][-1] == "pull request opened: https://github.com/acme/app/pull/9")
ok("run: the branch reached the local bare remote", sh(bare, "rev-parse", "2215") == sh(repo, "rev-parse", "HEAD"))
m, url, h, body = CALLS[-1]
ok("run: the pull request asks GitHub for head 2215 into main, its title with no AI attribution, the token only in its header",
   (m, url, body["head"], body["base"], body["title"]) == ("POST", "https://api.github.com/repos/acme/app/pulls", "2215", "main", "Add the export button")
   and h["Authorization"] == f"Bearer {TOKEN}" and TOKEN not in json.dumps(res))

ANSWERS.extend([(422, {"message": "Validation Failed", "errors": [{"message": "A pull request already exists for acme:2215."}]}),
                (200, [{"html_url": "https://github.com/acme/app/pull/9"}])])
res = P.run(g, {"repos": [{"repo": str(repo), "pull_request": True}]})
ok("run: with no title the last commit names the pull request", CALLS[-2][3]["title"] == "Export button from the last commit")
ok("run: a pull request already open is found and said", res["ok"] and "open already: https://github.com/acme/app/pull/9" in res["status"])
ok("published: the pull request's link is kept once, with its number", P.pull_requests(g) == [{"url": "https://github.com/acme/app/pull/9", "number": 9}])
res = P.run(g, {"repos": [{"repo": str(repo), "push": True}]})
ok("published: a later push with no pull request keeps the link", res["ok"] and P.pull_requests(g) == [{"url": "https://github.com/acme/app/pull/9", "number": 9}])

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
ok("task pull requests: with no saved token and no gh GitHub is not asked", P.task_pull_requests(g) == BOTH and len(CALLS) == 3)
SECRETS["GITHUB_TOKEN"] = TOKEN
(g / P.FOUND).unlink()

SECRETS.clear()
res = P.run(g, {"repos": [{"repo": str(repo), "pull_request": True}]})
ok("run: no saved GitHub token and no gh says how to sign in or add one", not res["ok"] and "GITHUB_TOKEN" in res["status"] and "gh auth login" in res["status"])

GH = {}


def fake_gh(args, **more):
    GH.update(args=args, sent=more["input"])
    return subprocess.CompletedProcess(args, GH["code"], GH["out"], GH["err"])


real_run, P.gh_program = subprocess.run, lambda: "gh"
over_gh = lambda method, path, body=None: (setattr(subprocess, "run", fake_gh), P.github_access(g)[0](method, path, body), setattr(subprocess, "run", real_run))[1]
GH.update(code=0, out='HTTP/2.0 201 Created\r\nContent-Type: application/json\r\n\r\n{"html_url": "https://github.com/acme/app/pull/20"}', err="")
asked = len(CALLS)
ok("gh: with no saved token the signed-in gh is asked, the words sent as its input and never as a command",
   over_gh("POST", "/repos/acme/app/pulls", {"title": "x; rm -rf ~"}) == (201, {"html_url": "https://github.com/acme/app/pull/20"})
   and GH["args"][-3:] == ["repos/acme/app/pulls", "--input", "-"] and json.loads(GH["sent"]) == {"title": "x; rm -rf ~"} and len(CALLS) == asked)
GH.update(code=1, out='HTTP/2.0 422 Unprocessable Entity\r\n\r\n{"message": "Validation Failed"}', err="gh: Validation Failed (HTTP 422)")
ok("gh: what GitHub refuses comes back with its status and reason", over_gh("POST", "/repos/acme/app/pulls", {}) == (422, {"message": "Validation Failed"}))
GH.update(code=4, out="", err="To get started with GitHub CLI, please run:  gh auth login")
ok("gh: when it is not signed in, its own words say so", "gh auth login" in over_gh("GET", "/repos/acme/app/pulls")[1]["message"])
SECRETS["GITHUB_TOKEN"] = TOKEN
ANSWERS.append((200, []))
ok("gh: a saved token is used first", over_gh("GET", "/x") == (200, []) and len(CALLS) == asked + 1)
SECRETS.clear()
P.gh_program = lambda: None

sh(repo, "checkout", "-q", "main")
before = sh(bare, "rev-parse", "main")
res = P.run(g, {"repos": [{"repo": str(repo), "push": True}]})
ok("run: the base branch is never pushed", not res["ok"] and "base branch" in res["status"] and sh(bare, "rev-parse", "main") == before)

res = P.run(g, {"repos": [{"repo": str(T), "push": True}]})
ok("run: a folder that is not one of the task's repositories is refused", not res["ok"] and "not one of this task's repositories" in res["status"])

said = [{"id": "k1", "file": "app/a.txt", "line": 1, "kind": "review", "status": "open", "blocking": False},
        {"id": "k2", "file": "doc:plan", "line": 1, "kind": "review", "status": "open", "blocking": False},
        {"id": "k3", "file": "app/a.txt", "line": 2, "kind": "info", "status": "open", "blocking": False},
        {"id": "k4", "file": "app/a.txt", "line": 3, "kind": "review", "status": "resolved", "blocking": False}]
(g / "comments.jsonl").write_text("".join(json.dumps(x) + "\n" for x in said))
ok("card: an open review comment on the code is listed; one on a doc, a note and a resolved one are not",
   [x["id"] for x in P.card(g)["open_comments"]] == ["k1"])
asked = len(CALLS)
res = P.run(g, {"repos": [{"repo": str(repo), "push": True, "pull_request": True}]})
ok("run: an open review comment on the code holds the pull request back, and GitHub is not asked",
   not res["ok"] and res["need"] == "comments" and "still open (1)" in res["status"] and len(CALLS) == asked)
(g / "comments.jsonl").unlink()

out = subprocess.run([sys.executable, str(HERE / "publish.py"), "card", str(g)], capture_output=True, text=True)
ok("cli: card prints the card as JSON", out.returncode == 0 and json.loads(out.stdout)["repos"][0]["branch"] == "main")
ok("clean: a footer line of AI attribution is removed, the rest kept", P.clean("Fix it\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)\n") == "Fix it")

print(f"\n{passed} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
