#!/usr/bin/env python3
"""task_record.py <group folder> <builder folder>: keep the task's record, <group folder>/<task id>.json.

The record holds what belongs to one task: its issue link, its pull requests and its artifact links. The rules are
in ~/.config/claude-group/config.json (made with defaults when missing); a task changes a rule for itself under
"overrides" in its record. A pull request gets in two ways only:
  - "matched by id": the task's id is an issue key (pla-250) and the pull request names it, as a whole word, in its
    title, description or branch;
  - "made in this task": it was opened from the branch a repository of the task is on, after the task started, by
    the user ("mine"), by anyone ("anyone"), or never ("off"). Branches in ignore_branches never count.
Once in, a pull request stays: later runs only refresh its state. A link listed under "ignored" never comes back.
What the user writes by hand is kept. prs.json beside it is written from the record, for the readers that know it.

    python3 task_record.py --selftest
"""
import json
import os
import re
import subprocess
import sys
from datetime import date
from pathlib import Path

CONFIG = Path(os.environ.get("CLAUDE_GROUP_CONFIG", "~/.config/claude-group/config.json")).expanduser()
DEFAULTS = {"pull_requests": {"match_task_id": True, "match_in": ["title", "description", "branch"], "made_in_task": "mine",
                              "ignore_branches": ["main", "master", "dev-main"]},
            "artifacts": {"record": True}}
ARTIFACT_KEYS = ("board", "plan", "done", "scratch")  # the links a coordinator saves in group.json
FIELDS = "number,url,state,createdAt,headRefName,title,body"


def load(path, default):
    try:
        return json.loads(Path(path).read_text())
    except (OSError, ValueError):
        return default


def merged(base, over):
    """base with over laid on it, key by key; a list or a value in over replaces the one in base."""
    out = dict(base)
    for k, v in (over or {}).items():
        out[k] = merged(out[k], v) if isinstance(v, dict) and isinstance(out.get(k), dict) else v
    return out


def task_id(folder_name):
    """The id the user started the task with: the folder's name without the front's prefix."""
    return re.sub(r"^(sloth|ai-plier)-", "", folder_name)


def issue_key(tid):
    """PLA-250 for pla-250 or pla-250-some-topic; None when the id is not an issue key."""
    m = re.match(r"([a-z][a-z0-9]*-\d+)(?:-|$)", tid, re.I)
    return m[1].upper() if m else None


def names_key(pr, key, where):
    """Does the pull request name the key as a whole word (PLA-25 is not in PLA-250) in one of the places asked?"""
    text = {"title": pr.get("title"), "description": pr.get("body"), "branch": pr.get("headRefName")}
    return any(re.search(rf"(?<![A-Za-z0-9]){re.escape(key)}(?![0-9])", text.get(w) or "", re.I) for w in where)


def entry(repo, pr, source):
    return {"repo": repo, "number": pr["number"], "url": pr["url"], "state": pr.get("state", ""), "from": source}


def update(record, found, ignored):
    """The record's pull requests after a run: every one already there stays (its state refreshed when seen again),
    new ones are added in the order found, ignored links are left out."""
    seen = {p["url"]: p for p in found}
    kept = [{**p, "state": seen[p["url"]]["state"]} if p.get("url") in seen else p
            for p in record if isinstance(p, dict) and p.get("url") not in ignored]
    have = {p.get("url") for p in kept}
    for p in found:
        if p["url"] not in have and p["url"] not in ignored:
            kept.append(p)
            have.add(p["url"])
    return kept


def gh(*args):
    try:
        out = subprocess.run(["gh", *args], capture_output=True, text=True, timeout=30)
        return json.loads(out.stdout) if out.returncode == 0 and out.stdout.strip() else []
    except (OSError, ValueError, subprocess.TimeoutExpired):
        return []


def git(folder, *args):
    try:
        return subprocess.run(["git", "-C", str(folder), *args], capture_output=True, text=True, timeout=10).stdout.strip()
    except (OSError, subprocess.TimeoutExpired):
        return ""


def find(builder, key, since, rules):
    """The pull requests the rules let in, from every repository in the task's folder."""
    found = []
    for d in sorted(p for p in Path(builder).iterdir() if (p / ".git").exists()):
        slug = re.sub(r"\.git$", "", re.sub(r"^(git@[^:]+:|https://[^/]+/)", "", git(d, "remote", "get-url", "origin")))
        if not slug:
            continue
        if key and rules.get("match_task_id"):
            # GitHub's search reads titles and descriptions; branch names are only in the plain listing
            hits = gh("pr", "list", "--repo", slug, "--state", "all", "--search", f'"{key}"', "--limit", "30", "--json", FIELDS)
            if "branch" in rules.get("match_in", []):
                hits += gh("pr", "list", "--repo", slug, "--state", "all", "--limit", "100", "--json", FIELDS)
            found += [entry(d.name, p, "matched by id") for p in hits if names_key(p, key, rules.get("match_in", []))]
        who, branch = rules.get("made_in_task", "mine"), git(d, "branch", "--show-current")
        default = git(d, "symbolic-ref", "--short", "refs/remotes/origin/HEAD").removeprefix("origin/")
        if who in ("mine", "anyone") and branch and branch not in {*rules.get("ignore_branches", []), default}:
            made = gh("pr", "list", "--repo", slug, "--head", branch, "--state", "all", "--limit", "10", "--json", FIELDS,
                      *(["--author", "@me"] if who == "mine" else []))
            found += [entry(d.name, p, "made in this task") for p in made if since and p.get("createdAt", "") >= since]
    return found


def run(group, builder):
    group = Path(group)
    j = load(group / "group.json", {})
    if not CONFIG.exists():
        CONFIG.parent.mkdir(parents=True, exist_ok=True)
        CONFIG.write_text(json.dumps(DEFAULTS, indent=2) + "\n")
    tid = task_id(group.name)
    path = group / f"{tid}.json"
    record = load(path, {})
    rules = merged(merged(DEFAULTS, load(CONFIG, {})), record.get("overrides"))
    ignored = set(record.get("ignored") or [])
    found = find(builder, issue_key(tid), j.get("created") or "", rules["pull_requests"])
    record = {"task": tid, "issue": j.get("linear") or record.get("issue"),
              "pull_requests": update(record.get("pull_requests") or [], found, ignored),
              "artifacts": record.get("artifacts") or [], "ignored": sorted(ignored), "overrides": record.get("overrides") or {},
              **{k: v for k, v in record.items() if k not in ("task", "issue", "pull_requests", "artifacts", "ignored", "overrides")}}
    if rules["artifacts"].get("record"):
        have = {a.get("url") for a in record["artifacts"] if isinstance(a, dict)}
        record["artifacts"] += [{"name": k, "url": j[k], "added": date.today().isoformat()} for k in ARTIFACT_KEYS if j.get(k) and j[k] not in have]
    for file, data in ((path, record), (group / "prs.json", [{k: p.get(k) for k in ("repo", "number", "url", "state")} for p in record["pull_requests"]])):
        text = json.dumps(data, indent=2) + "\n"
        if not file.exists() or file.read_text() != text:  # an unchanged file is left alone: the window watches the folder
            tmp = file.with_suffix(".tmp")
            tmp.write_text(text)
            tmp.replace(file)
        else:
            os.utime(file)  # the status line reads prs.json's age to know when to run this again


def selftest():
    assert task_id("sloth-pla-250") == "pla-250" and task_id("pla-2216") == "pla-2216"
    assert issue_key("pla-250") == "PLA-250" and issue_key("pla-2111-token-reduction") == "PLA-2111"
    assert issue_key("sesdf") is None and issue_key("sense12332") is None and issue_key("try-1") == "TRY-1"
    pr = {"title": "PLA-250: fix", "body": "", "headRefName": "x"}
    assert names_key(pr, "PLA-250", ["title"]) and not names_key(pr, "PLA-25", ["title"]) and not names_key(pr, "PLA-250", ["branch"])
    assert names_key({"headRefName": "pla-250-fix"}, "PLA-250", ["branch"]) and not names_key({"body": "see APLA-250"}, "PLA-250", ["description"])
    a, b = {"repo": "r", "number": 1, "url": "u1", "state": "OPEN", "from": "matched by id"}, {"repo": "r", "number": 2, "url": "u2", "state": "OPEN", "from": "made in this task"}
    assert update([a], [{**a, "state": "MERGED"}, b], set()) == [{**a, "state": "MERGED"}, b], "state refreshed, new one added"
    assert update([a, b], [], set()) == [a, b], "not found this time: kept"
    assert update([a, b], [a, b], {"u2"}) == [a], "an ignored link is dropped and does not come back"
    assert update([{**a, "note": "mine"}], [a], set())[0]["note"] == "mine", "a hand-written field is kept"
    assert merged(DEFAULTS, {"pull_requests": {"made_in_task": "off"}})["pull_requests"] == {**DEFAULTS["pull_requests"], "made_in_task": "off"}
    print("task_record: self-test passed")


if __name__ == "__main__":
    if sys.argv[1:] == ["--selftest"]:
        selftest()
    elif len(sys.argv) == 3 and Path(sys.argv[1]).is_dir() and Path(sys.argv[2]).is_dir():
        run(sys.argv[1], sys.argv[2])
    else:
        sys.exit(__doc__)
