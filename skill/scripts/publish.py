#!/usr/bin/env python3
HELP = """Pull requests, opened by the app from Source control with no session, and the task's record of them.
  publish.py card <task-folder>                 as JSON: the open review comments on the code, and per repository its branch and base
  publish.py run <task-folder> <choices.json>   {"repos": [{"repo", "push", "pull_request", "title", "body"}]}; held while
                                                review comments on the code are open
The task folder is the one with group.json. Push runs git; a pull request goes through GitHub's REST API with the secret
GITHUB_TOKEN the user saved in ai_sloth (never printed), or else through the gh command the user signed in to. The base
branch is never pushed to."""
import json
import os
import re
import shutil
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import comments as CM
import group_read as R
import secret_values
import system

GITHUB = "https://api.github.com"
ATTRIBUTION = re.compile(r"^.*(co-authored-by:.*(claude|anthropic)|generated with \[?claude|🤖).*$\n?", re.I | re.M)
LOGIN_IN_LINK = re.compile(r"(\w+://)[^/@\s]+@")
GITHUB_REMOTE = re.compile(r"github\.com[:/]([\w.-]+)/([\w.-]+?)(\.git)?/?$")
PULL_LINK = re.compile(r"https://github\.com/[\w.-]+/[\w.-]+/pull/(\d+)")
FOUND = "pull-requests-found.json"


def request(method, url, headers, body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method, headers={"Content-Type": "application/json", "User-Agent": "ai_sloth", **headers})
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.loads(e.read() or b"{}")
        except ValueError:
            return e.code, {}
    except (urllib.error.URLError, OSError, ValueError) as e:
        return None, {"message": str(getattr(e, "reason", e))}


def secret(g, name):
    return secret_values.load_secrets(Path(g), [name]).get(name) or None


def repos_of(g):
    j = R.load(Path(g) / "group.json", {})
    return R.repositories(R.session_dir(j) if j else g)


def git(repo, *args, timeout=120):
    code, out, err = R.git_run(repo, *args, timeout=timeout)
    return code == 0, (out if code == 0 else err or out).strip()


def base_of(repo):
    ok, ref = git(repo, "symbolic-ref", "--short", "refs/remotes/origin/HEAD")
    if ok and ref:
        return ref.split("/", 1)[-1]
    return next((b for b in ("main", "master") if git(repo, "rev-parse", "--verify", "-q", f"refs/heads/{b}")[0]), "main")


def remote_of(repo):
    m = GITHUB_REMOTE.search(git(repo, "remote", "get-url", "origin")[1])
    return f"{m[1]}/{m[2]}" if m else None


def row(repo):
    branch, base = git(repo, "branch", "--show-current")[1], base_of(repo)
    why = (["No branch is checked out."] if not branch else
           [f"{branch} is the base branch; open the pull request from the task's own branch."] if branch in (base, "main", "master") else [])
    return {"repo": system.shell_path(repo), "name": Path(repo).name, "branch": branch, "base": base, "remote": remote_of(repo), "push_blocked": why}


def open_comments(g):
    return [{"id": r["id"], "file": r["file"], "line": r.get("line")} for r in CM.listing(g)
            if r["kind"] == "review" and r["status"] in ("open", "replied", "resolved_by_ai") and not str(r["file"]).startswith("doc:")]


def card(g):
    return {"open_comments": open_comments(g), "repos": [row(r) for r in repos_of(g)]}


def clean(text):
    return ATTRIBUTION.sub("", str(text or "")).strip()


def push(repo, r):
    if r["push_blocked"]:
        return False, f"not pushed: {r['push_blocked'][0]}"
    ok, said = git(repo, "push", "-u", "origin", f"HEAD:refs/heads/{r['branch']}")
    return ok, f"pushed {r['branch']}." if ok else "not pushed: " + LOGIN_IN_LINK.sub(r"\1", said)


def gh_program():
    return shutil.which("gh")


def gh_request(method, path, body=None):
    sent = ["--input", "-"] if body is not None else []
    try:
        r = subprocess.run([gh_program(), "api", "--hostname", "github.com", "--include", "--method", method, path.lstrip("/"), *sent],
                           input=json.dumps(body) if sent else "", capture_output=True, encoding="utf-8", errors="replace", timeout=30,
                           env={**os.environ, "GH_PROMPT_DISABLED": "1"})
    except (OSError, subprocess.TimeoutExpired) as e:
        return None, {"message": f"gh did not answer: {e}"}
    head, _, answer = r.stdout.replace("\r\n", "\n").partition("\n\n")
    status = re.match(r"HTTP/\S+ (\d+)", head)
    if not status:
        return None, {"message": f"gh: {r.stderr.strip() or 'no answer'}"}
    try:
        return int(status[1]), json.loads(answer or "{}")
    except ValueError:
        return int(status[1]), {}


def github_access(g):
    off = R.SET.outside_refusal("github")
    if off:
        return None, off
    token = secret(g, "GITHUB_TOKEN")
    if token:
        headers = {"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json"}
        return lambda method, path, body=None: request(method, f"{GITHUB}{path}", headers, body), None
    if gh_program():
        return gh_request, None
    return None, "sign in to GitHub's gh command (`gh auth login`), or save your token in ai_sloth's Secrets as GITHUB_TOKEN, then try again."


def pull_request(g, r, title, body):
    if r["push_blocked"]:
        return False, f"no pull request: {r['push_blocked'][0]}"
    if not r["remote"]:
        return False, "no pull request: the remote origin is not a GitHub repository."
    ask, why = github_access(g)
    if not ask:
        return False, f"no pull request: {why}"
    code, out = ask("POST", f"/repos/{r['remote']}/pulls", {"title": title or clean(git(r["repo"], "log", "-1", "--format=%s")[1]) or r["branch"], "body": body, "head": r["branch"], "base": r["base"]})
    if code == 201:
        return True, f"pull request opened: {out.get('html_url')}"
    if code == 422 and "already exists" in json.dumps(out):
        owner = r["remote"].split("/")[0]
        c2, found = ask("GET", f"/repos/{r['remote']}/pulls?head={owner}:{r['branch']}&state=open")
        url = found[0].get("html_url") if c2 == 200 and isinstance(found, list) and found else ""
        return True, f"a pull request for {r['branch']} is open already{': ' + url if url else ''}."
    return False, f"no pull request: GitHub said {code or 'nothing (not reached)'}: {out.get('message', '') if isinstance(out, dict) else ''}".rstrip(": ")


def pull_request_links(g):
    return [u for u in R.load(Path(g) / "published.json", {}).get("pull_requests") or [] if isinstance(u, str) and PULL_LINK.fullmatch(u)]


def pull_row(url, title="", state=""):
    return {"url": url, "number": int(PULL_LINK.fullmatch(url)[1]), "title": str(title or ""), "state": str(state or "")}


def found_pull_requests(g):
    rows = R.load(Path(g) / FOUND, {}).get("pull_requests") or []
    return [pull_row(p["url"], p.get("title"), p.get("state")) for p in rows if isinstance(p, dict) and PULL_LINK.fullmatch(str(p.get("url")))]


def known_pull_requests(g):
    return list({p["url"]: p for p in [*map(pull_row, pull_request_links(g)), *found_pull_requests(g)]}.values())


def pull_requests(g):
    return [{"url": p["url"], "number": p["number"]} for p in known_pull_requests(g)]


def branch_pull_requests(repo, ask):
    remote, (ok, branch) = remote_of(repo), git(repo, "branch", "--show-current")
    if not (remote and ok and branch):
        return []
    head = urllib.parse.quote(f"{remote.split('/')[0]}:{branch}")
    code, listed = ask("GET", f"/repos/{remote}/pulls?head={head}&state=all&per_page=100")
    if code != 200 or not isinstance(listed, list):
        return []
    return [pull_row(p["html_url"], p.get("title"), "merged" if p.get("merged_at") else p.get("state"))
            for p in listed if isinstance(p, dict) and PULL_LINK.fullmatch(str(p.get("html_url")))]


def task_pull_requests(g):
    ask = github_access(g)[0]
    found = [p for repo in (repos_of(g) if ask else []) for p in branch_pull_requests(repo, ask)]
    if found:
        R.save_json(Path(g) / FOUND, {"at": R.now(), "pull_requests": list({p["url"]: p for p in [*found_pull_requests(g), *found]}.values())})
    return known_pull_requests(g)


def run(g, choices):
    g, c = Path(g), card(g)
    if c["open_comments"]:
        return {"ok": False, "need": "comments", "open_comments": c["open_comments"],
                "status": f"Review comments on the code are still open ({len(c['open_comments'])}); resolve them before opening a pull request."}
    rows = {r["repo"]: r for r in c["repos"]}
    out = []
    for ch in choices.get("repos") or []:
        r = rows.get(system.shell_path(str(ch.get("repo"))))
        if not r:
            out.append({"repo": str(ch.get("repo")), "ok": False, "said": ["not one of this task's repositories."]})
            continue
        said, ok = [], True
        for want, act in (("push", lambda: push(r["repo"], r)), ("pull_request", lambda: pull_request(g, r, clean(ch.get("title")), clean(ch.get("body"))))):
            if ch.get(want) and ok:
                ok, line = act()
                said.append(line)
        out.append({"repo": r["repo"], "name": r["name"], "ok": ok, "said": said})
    if out and all(x["ok"] for x in out) and any(x["said"] for x in out):
        opened = [m[0] for x in out for m in map(PULL_LINK.search, x["said"]) if m]
        R.save_json(g / "published.json", {"at": R.now(), "pull_requests": list(dict.fromkeys([*pull_request_links(g), *opened]))})
    return {"ok": all(x["ok"] for x in out), "rows": out, "did": any(x["said"] for x in out),
            "status": " ".join(f"{x.get('name', x['repo'])}: {' '.join(x['said'])}" for x in out) or "Nothing was ticked."}


def main(argv):
    if len(argv) == 3 and argv[1] == "card":
        print(json.dumps(card(argv[2])))
        return 0
    if len(argv) == 4 and argv[1] == "run":
        res = run(argv[2], json.loads(Path(argv[3]).read_text(encoding="utf-8")))
        print(json.dumps(res))
        return 0 if res["ok"] else 1
    print(HELP, file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv))
