#!/usr/bin/env python3
HELP = """Approval cards (ai_sloth groups): the one way a session asks the user's yes, and the one way that yes becomes an action.

A card names ONE exact action (start building a plan version, a commit, a push, a pull request, a risky command);
a several-steps card joins commits, pushes and pull requests, in one or more repositories, and the user turns on the ones to do.
The user answers it in the ai_sloth window; the action then runs only for exactly what the card showed.
A risky-command card lets that exact command, in that folder, through the guard once; the next run needs a new card.

  cards.py new <group> <spec.json> [--replaces c<n>] [--by <session>]
                                                       validate, check against the real state, save; prints {id, version, hash}
  cards.py list <group>                                every card with where it stands (JSON)
  cards.py do <group> c<n>                             run an approved card's action once (commit, push, plan agreed, a rule waiver)
  cards.py gate <group> <issue> <group.sh path> [kind]  PreToolUse hook: the tool call on stdin is refused unless a card allows it;
                                                       kind build changes code once the plan is approved, kind view never does
  cards.py permissions <group>                         every permission card with where it stands (JSON)
  cards.py permission <group> <role>                   PermissionRequest hook: the session's own permission prompt becomes a
                                                       card in the window; prints allow or deny on the user's click, nothing
                                                       when no answer comes in time (the terminal's own prompt decides)

Files in the group folder (never edited by a session; the hook refuses writes to them):
  cards/<id>.v<version>.json   the card as issued; a change is a new version
  card-answers.jsonl           the user's answers, written by the window on their click; a plan's has one per change (fix or leave)
  card-used.jsonl              approvals already acted on: each approval runs once; a several-steps card has a row per step done
  approach/extra.json          the rule waivers the user approved (rules.py reads them)
  permissions/<id>.json        a session's permission prompt, as the hook saw it
  permission-answers.jsonl     the user's Allow or Deny, written by the window; the hook's own "timeout" rows too
The hook refuses the same for plan-approvals.jsonl, the settings file, the task's own record and ai_sloth's own files.

This stops a session acting without a yes by mistake, drift or misreading. It does not stop a hostile process of the
same user (a script file run through the shell, an edit made outside Claude Code)."""
import fnmatch
import functools
import glob
import hashlib
import json
import os
import re
import shlex
import subprocess
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import settings as SET
import yaana_link
import disk
import work_mode
import guard_paths as GP
import message_blocks
from plan import plan_parts, read_plan, split_pictures
from disk import now

EXACT = {
    "implement": (("plan_version", "areas"), ("point", "differs")),
    "commit": (("repo", "branch", "tree", "files", "message"), ("parent",)),
    "push": (("repo", "remote", "commit", "branch"), ("unpushed",)),
    "pull-request": (("repo", "base", "head", "title", "body"), ("draft",)),
    "pull-request-edit": (("repo", "number", "title", "body"), ()),
    "waiver": (("rule", "repo", "reason", "findings", "why"), ()),
    "lint-rule": (("words", "scope", "enforce"), ()),
    "secret-use": (("secrets", "programs", "command"), ()),
    "risky-command": (("command", "cwd", "risk", "why", "undo"), ()),
    "several-steps": (("steps",), ()),
}
SEVERAL = "several-steps"
JOINABLE = ("commit", "push", "pull-request", "pull-request-edit")
BUILDS_ON = {"push": "commit", "pull-request": "push"}
NEVER_ALWAYS = ("waiver", "lint-rule", "secret-use", "risky-command", SEVERAL)
TOP = ("type", "kind", "title", "why", "scope", "what_will_happen", "what_else_changes", "after_approve_you_will_be_asked", "exact")
AREA = {"change", "text", "also", "blocks", "repo", "files"}
AREA_IN_OLDER_CARDS = {"size", "how", "example", "why"}
MOST_IN_TITLE = 12
LISTS = ("what_will_happen", "what_else_changes", "after_approve_you_will_be_asked")
PROTECTED = ("card-answers.jsonl", "card-used.jsonl", "plan-approvals.jsonl", "permission-answers.jsonl", "comments.jsonl", ".comments.lock")


def card_hash(exact):
    return hashlib.sha256(json.dumps(exact, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()).hexdigest()


def rows(path):
    try:
        return [json.loads(l) for l in Path(path).read_text(encoding="utf-8").splitlines() if l.strip()]
    except (OSError, ValueError):
        return []


def append(path: Path, line: str) -> None:
    with path.open("a", encoding="utf-8", newline="\n") as fh:
        fh.write(line + "\n")


def git(repo, *args):
    r = subprocess.run(["git", "-C", str(repo), *args], capture_output=True, encoding="utf-8", timeout=20)
    return r.stdout.strip() if r.returncode == 0 else None


def tip_of(repo, name):
    return git(repo, "rev-parse", "--verify", "-q", name) or ""


def github(g, repo, method, path, body=None):
    import publish
    ask, why = publish.github_access(g)
    remote = publish.remote_of(repo)
    if not (ask and remote):
        return None, {"message": why or "the remote origin is not a GitHub repository."}
    return ask(method, f"/repos/{remote}/pulls{path}", body)


def problems(spec):
    if not isinstance(spec, dict):
        return ["A card is a JSON object."]
    p = [f"Unknown key '{k}': a card has only {', '.join(TOP)}." for k in spec if k not in TOP]
    if spec.get("type") != "approval":
        p.append('"type" must be "approval".')
    kind = spec.get("kind")
    if kind not in EXACT:
        return p + [f'"kind" must be one of: {", ".join(EXACT)}.']
    title = spec.get("title")
    if not isinstance(title, str) or not title.strip():
        p.append('"title" is missing: one plain line.')
    elif len(title.split()) > MOST_IN_TITLE:
        p.append(f'"title" is {len(title.split())} words; {MOST_IN_TITLE} at most.')
    if not isinstance(spec.get("why", ""), str):
        p.append('"why" is plain text, or left out.')
    if spec.get("scope", "main issue") not in ("main issue", "side work"):
        p.append('"scope" is "side work", or left out.')
    for key in LISTS:
        v = spec.get(key, [])
        if not isinstance(v, list) or not all(isinstance(x, str) and x.strip() for x in v):
            p.append(f'"{key}" is a list of plain lines, or left out.')
    exact = spec.get("exact")
    if not isinstance(exact, dict):
        return p + ['"exact" is missing: what will be done, word for word.']
    return p + (steps_shape(exact) or steps_problems(exact) if kind == SEVERAL else exact_problems(kind, exact))


def steps_shape(exact):
    steps = exact.get("steps")
    if set(exact) != {"steps"} or not isinstance(steps, list) or not all(isinstance(s, dict) and set(s) == {"kind", "repositories"} for s in steps):
        return ['"exact" for a several-steps card is {"steps": [{"kind": "commit", "repositories": [<a commit card\'s exact>, ...]}, ...]}.']
    kinds = [s["kind"] for s in steps]
    if not kinds or kinds != [k for k in JOINABLE if k in kinds]:
        return [f'"exact.steps" holds each kind once, in this order: {", ".join(JOINABLE)}. Any other kind has its own card.']
    for each in (s["repositories"] for s in steps):
        if not isinstance(each, list) or not each or not all(isinstance(e, dict) and isinstance(e.get("repo"), str) for e in each) \
                or len({Path(e["repo"]).resolve() for e in each}) < len(each):
            return ['"repositories" of a step lists each repository once, each with its "repo" and the other keys a card of that kind has.']
    return [] if len(steps_of({"kind": SEVERAL, "exact": exact})) > 1 else ["One step in one repository is a card of its own kind, not a several-steps card."]


def steps_problems(exact):
    p = []
    for kind, e in steps_of({"kind": SEVERAL, "exact": exact}):
        before, filled, bad = built_on(exact, kind, e["repo"]), e, []
        if kind == "push" and before:
            filled = {**e, "commit": "made by this card"}
            bad += ['leave "commit" out: it sends the commit this card makes.'] if "commit" in e else []
            bad += [] if e.get("branch") == before.get("branch") else ['"branch" must be the branch the commit step commits on.']
        if kind == "pull-request" and before and (e.get("head"), "origin") != (before.get("branch"), before.get("remote")):
            bad.append('"head" must be the branch the push step sends to origin.')
        if kind == "pull-request" and not before and any((k, x["repo"]) == ("commit", e["repo"]) for k, x in steps_of({"kind": SEVERAL, "exact": exact})):
            bad.append("the commit step for this repository needs a push step before the pull request.")
        p += [f"{kind} in {e['repo']}: {x}" for x in bad + exact_problems(kind, filled)]
    return p


def steps_of(card, on=None):
    if card["kind"] != SEVERAL:
        return [(card["kind"], card["exact"])]
    return [(s["kind"], e) for s in card["exact"]["steps"] if on is None or s["kind"] in on for e in s["repositories"]]


def built_on(exact, kind, repo):
    return next((e for s in exact["steps"] if s["kind"] == BUILDS_ON.get(kind) for e in s["repositories"] if e["repo"] == repo), None)


def steps_needed(exact):
    return {s["kind"]: BUILDS_ON[s["kind"]] for s in exact["steps"] if any(built_on(exact, s["kind"], e["repo"]) for e in s["repositories"])}


def left_on_problem(card, on):
    if card["kind"] != SEVERAL:
        return None
    if not isinstance(on, list) or not on or not all(k in [s["kind"] for s in card["exact"]["steps"]] for k in on):
        return "Turn on at least one step, or press Reject."
    return next((f"{kind} needs {before}, which is off." for kind, before in steps_needed(card["exact"]).items() if kind in on and before not in on), None)


def unanswered_problem(card: dict, answers: object) -> str | None:
    if card["kind"] != "implement":
        return None
    whole_list = isinstance(answers, list) and len(answers) == len(card["exact"]["areas"])
    if not whole_list or not all(isinstance(a, dict) and a.get("answer") in ("fix", "leave") and isinstance(a.get("text", ""), str) for a in answers):
        return "Answer every change with Fix it or Leave it."
    return None if any(a["answer"] == "fix" for a in answers) else "Every change is left, so there is nothing to approve."


def answers_said(card: dict, answers: list[dict]) -> list[str]:
    words = {"fix": ("Build", "The user adds"), "leave": ("Leave out, do not build", "The user says")}
    return [f"{words[a['answer']][0]}: {n}. {area['change']}" + (f". {words[a['answer']][1]}: {a['text']}" if a.get("text") else "")
            for n, (area, a) in enumerate(zip(card["exact"]["areas"], answers, strict=True), 1)]


def exact_problems(kind, exact):
    need, may = EXACT[kind]
    p = [f'"exact" for a {kind} card needs "{k}".' for k in need if exact.get(k) in (None, "", [])]
    p +=[f'Unknown key "exact.{k}" for a {kind} card.' for k in exact if k not in need + may]
    if kind == "commit" and not (isinstance(exact.get("files"), list) and all(isinstance(f, dict) and set(f) == {"path", "add", "del"} for f in exact.get("files") or [])):
        p.append('"exact.files" is a list of {"path", "add", "del"}: every file in the commit with its added and removed lines.')
    if kind == "pull-request" and not isinstance(exact.get("draft", False), bool):
        p.append('"exact.draft" is true or false.')
    if kind == "pull-request-edit" and not (isinstance(exact.get("number"), int) and not isinstance(exact.get("number"), bool) and exact["number"] > 0):
        p.append('"exact.number" is the pull request\'s number, as a whole number.')
    if kind in ("pull-request", "pull-request-edit") and not all(isinstance(exact.get(k), str) for k in ("title", "body")):
        p.append('"exact.title" and "exact.body" are text: the pull request\'s title and description, exactly.')
    if kind == "implement" and not (isinstance(exact.get("areas"), list) and all(
            isinstance(a, dict) and a.get("change") and set(a) <= AREA | AREA_IN_OLDER_CARDS for a in exact.get("areas") or [])):
        p.append('"exact.areas" is a list with one entry per change: {"change": the issue, or what the user will get, "text": what causes it '
                 'and how it will be fixed}; "also" (what else behaves differently) and "blocks" (a picture) only when needed. '
                 'Only work still to do: nothing already done.')
    elif kind == "implement":
        p += [f'"exact.areas[{n}]": {line}' for n, a in enumerate(exact["areas"], 1) if "blocks" in a
              for line in message_blocks.picture_problems(a["blocks"])]
    if kind == "implement" and not isinstance(exact.get("differs", ""), str):
        p.append('"exact.differs" is text: who decided what, what this does instead, and why.')
    if kind == "waiver" and not (all(isinstance(exact.get(k), str) for k in ("rule", "repo", "why")) and exact.get("reason") in WAIVER_REASONS
                                 and isinstance(exact.get("findings"), list) and all(waived_finding(f) for f in exact["findings"])):
        p.append('"exact" for a waiver: "rule" (its id), "repo", "reason" ("false alarm" or "no way around it"), "findings": every break of '
                 'that rule to let through, each {"path" (inside the repo, as api/a.py), "text" (the lines word for word)}, and "why".')
    if kind == "lint-rule":
        import rules
        bad = rules.lint_problem(exact)
        if bad:
            p.append(f'"exact" for a lint rule: {bad}. Example: {{"words": "<the user\'s own words>", "scope": "react", "enforce": {{"javascript": '
                     f'{{"linter": "eslint", "plugin": "eslint-plugin-react-hooks", "rule": "react-hooks/exhaustive-deps"}}}}}}.')
    if kind == "secret-use" and not all(isinstance(exact.get(k), list) and all(isinstance(x, str) and x for x in exact[k]) for k in ("secrets", "programs")):
        p.append('"exact.secrets" and "exact.programs" are lists of names.')
    if kind == "risky-command" and not all(isinstance(exact.get(k), str) for k in EXACT[kind][0]):
        p.append('"exact" for a risky command: "command" (word for word), "cwd" (the folder it runs in), "risk" (what can go wrong), '
                 '"why" (why the task needs it) and "undo" (how to undo it, or "cannot be undone"), each as text.')
    return p


WAIVER_REASONS = ("false alarm", "no way around it")


def waived_finding(f):
    return isinstance(f, dict) and set(f) == {"path", "text"} and all(isinstance(f[k], str) and f[k] for k in f) \
        and not Path(f["path"]).is_absolute() and ".." not in Path(f["path"]).parts


def whole(v, low=1):
    return isinstance(v, int) and not isinstance(v, bool) and v >= low


def plan_version(g):
    plan = read_plan(g / "plan.md")
    return plan["version"] if plan else 0


def work(g):
    cwd = (load(g / "group.json", {}).get("cwd") or {}).get("coordinator")
    return Path(cwd).resolve() if cwd else None


def repo_path(g, repo):
    return str(Path(work(g) or "/", str(repo)).resolve())


def load(path, default=None):
    try:
        return json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


def folders(g):
    cwd = (json.loads((g / "group.json").read_text(encoding="utf-8")).get("cwd") or {}).get("coordinator")
    if not cwd or not Path(cwd).is_dir():
        return []
    inside = [p for p in Path(cwd).iterdir() if (p / ".git").exists()]
    return [str(Path(cwd).resolve())] + [str(p.resolve()) for p in inside]


def facts(card, g, left, made):
    said = []
    for kind, e in left:
        before = built_on(card["exact"], kind, e["repo"]) if card["kind"] == SEVERAL else None
        done = made.get((BUILDS_ON[kind], e["repo"])) if before else None
        try:
            bad = list_changed(kind, e, before)
            if not bad and (done or not before):
                bad = (moved(kind, e, before, done["commit"]) if done else []) or exact_facts(kind, with_commit(kind, e, done), g)
        except subprocess.TimeoutExpired:
            bad = ["git did not answer in time."]
        said += [f"{kind} in {e['repo']}: {x}" if card["kind"] == SEVERAL else x for x in bad]
    return said


def with_commit(kind, e, done):
    return {**e, "commit": done["commit"]} if kind == "push" and done else e


def moved(kind, e, before, commit):
    if kind == "push":
        if (tip_of(e["repo"], f"refs/heads/{before['branch']}"), tip_of(e["repo"], f"{commit}^")) != (commit, before["parent"]):
            return [f"The branch {before['branch']} moved: it no longer holds exactly this card's commit on top of what the card showed."]
        written = git(e["repo"], "log", "-1", "--format=%B", commit) or ""
        return [] if written.split() == before["message"].split() else ["A hook of the repository changed the commit message, so it is not the one the card showed."]
    there = (git(e["repo"], "ls-remote", "origin", f"refs/heads/{e['head']}") or "").split("\t")[0]
    return [] if there == commit else [f"The branch {e['head']} on origin moved: it no longer ends with the commit this card pushed."]


MOST_LISTED = 50


def unpushed(repo: str, remote: str, commit: str) -> dict:
    if not re.fullmatch(r"[0-9a-f]{40,64}", commit):
        return {"count": 0, "commits": []}
    only = (commit, "--not", f"--remotes={remote}")
    said = git(repo, "log", f"-{MOST_LISTED}", "--format=%H%x1f%B%x1e", *only) or ""
    rows = [one.strip().partition("\x1f") for one in said.split("\x1e") if one.strip()]
    return {"count": int(git(repo, "rev-list", "--count", *only) or 0),
            "commits": [{"commit": sha, "message": message.strip()} for sha, _, message in rows]}


def not_there_yet(e: dict, before: dict | None) -> dict:
    return unpushed(e["repo"], e["remote"], before.get("parent", "") if before else e["commit"])


def list_changed(kind: str, e: dict, before: dict | None) -> list[str]:
    if kind != "push" or "unpushed" not in e or e["unpushed"] == not_there_yet(e, before):
        return []
    return [f"The commits that {e['remote']} does not have yet are not the ones the card lists any more, so the push would send something else: write a new card."]


def with_git_facts(spec: dict) -> dict:
    def seen(kind: str, e: dict) -> dict:
        if kind == "commit":
            return {**e, "parent": tip_of(e["repo"], "HEAD")}
        if kind == "push":
            before = spec["kind"] == SEVERAL and built_on(spec["exact"], kind, e["repo"])
            return {**e, "unpushed": not_there_yet(e, {"parent": tip_of(e["repo"], "HEAD")} if before else None)}
        return e

    if spec["kind"] != SEVERAL:
        return {**spec, "exact": seen(spec["kind"], spec["exact"])}
    return {**spec, "exact": {"steps": [{**s, "repositories": [seen(s["kind"], e) for e in s["repositories"]]} for s in spec["exact"]["steps"]]}}


def exact_facts(kind, e, g):
    if kind == "implement":
        current = plan_version(g)
        return [] if e["plan_version"] == current else [f"The plan is at version {current}; this card names version {e['plan_version']}."]
    if kind == "waiver":
        import rules
        known = [r["id"] for r in rules.load()[0] if r["target"] == "code"] + [r["id"] for r in rules.lint_rules()[0]]
        return ([] if repo_path(g, e["repo"]) in folders(g) else [f"{e['repo']} is not this task's folder or a repository in it."]) \
            + ([] if e["rule"] in known else [f"There is no code rule {e['rule']} in the user's notepads; the rules are {', '.join(known) or 'none'}."])
    if kind in ("commit", "push", "pull-request", "pull-request-edit"):
        if str(Path(e["repo"]).resolve()) not in folders(g):
            return [f"{e['repo']} is not this task's folder or a repository in it."]
    if kind == "commit":
        tree, branch = git(e["repo"], "write-tree"), git(e["repo"], "rev-parse", "--abbrev-ref", "HEAD")
        staged = sorted((f, a, d) for a, d, f in (l.split("\t", 2) for l in (git(e["repo"], "diff", "--cached", "--numstat") or "").splitlines()))
        named = sorted((f["path"], str(f["add"]), str(f["del"])) for f in e["files"])
        return ([] if tree == e["tree"] else ["The staged files changed since this card was written (the tree differs): stage exactly what the card lists, or write a new card."]) \
            + ([] if branch == e["branch"] else [f"The repository is on branch {branch}; the card names {e['branch']}."]) \
            + ([] if e.get("parent") in (None, tip_of(e["repo"], "HEAD")) else ["The branch moved since this card was written: the commit would sit on something the card does not show."]) \
            + ([] if staged == named else ['"exact.files" is not what is staged: list every staged file with its added and removed lines (git diff --cached --numstat).'])
    if kind == "push":
        full = git(e["repo"], "rev-parse", "--verify", f"{e['commit']}^{{commit}}")
        if full != e["commit"]:
            return ['"exact.commit" must be the full id of a commit in the repository.']
        on = subprocess.run(["git", "-C", e["repo"], "merge-base", "--is-ancestor", e["commit"], e["branch"]], capture_output=True).returncode == 0
        return [] if on else [f"Commit {e['commit'][:10]} is not on the branch {e['branch']}."]
    if kind == "pull-request":
        if e["base"] == e["head"]:
            return ["A pull request goes from one branch into another: \"exact.head\" and \"exact.base\" are the same."]
        return [] if git(e["repo"], "ls-remote", "--exit-code", "--heads", "origin", e["head"]) is not None else [f"The branch {e['head']} is not on origin: push it first, or put the push on this card as a several-steps card."]
    if kind == "pull-request-edit":
        code, out = github(g, e["repo"], "GET", f"/{e['number']}")
        state = ("merged" if out.get("merged_at") else str(out.get("state"))) if code == 200 else out.get("message") or f"GitHub said {code}"
        return [] if state == "open" else [f"Pull request {e['number']} is not open in this repository ({state})."]
    if kind == "risky-command":
        return [] if Path(e["cwd"]).is_absolute() and Path(e["cwd"]).is_dir() else [f'"exact.cwd" must be the full path of the folder the command runs in; {e["cwd"]} is not one.']
    return []


def plan_spec(g):
    head, _, written = (g / "plan.md").read_text(encoding="utf-8").partition("\n---\n")
    body, pictures = split_pictures(written)
    trees = {n: json.loads(tree) for n, tree in pictures}
    version = next(int(l.split(": ", 1)[1]) for l in head.splitlines() if l.startswith("version: "))
    opening, changes, differs = plan_parts(body)
    said = lambda text: "" if (text or "").strip(". ").lower() in ("", "none", "nothing", "no") else text
    many = f"{len(changes)} change{'s' if len(changes) != 1 else ''}"
    areas = [{k: v for k, v in {**change, "also": said(change["also"]), "blocks": trees.get(n)}.items() if v} for n, change in enumerate(changes, 1)]
    return {"type": "approval", "kind": "implement", "title": f"Code change approval: {many} (plan version {version})",
            **({"why": opening} if opening else {}),
            "exact": {"plan_version": version, **({"differs": differs} if said(differs) else {}), "areas": areas}}


def versions(g):
    out = {}
    for f in sorted((g / "cards").glob("c*.v*.json")) if (g / "cards").is_dir() else []:
        m = re.fullmatch(r"(c\d+)\.v(\d+)\.json", f.name)
        if not m:
            continue
        try:
            card = json.loads(f.read_text(encoding="utf-8"))
            spec ={k: card[k] for k in TOP if k in card}
            bad = problems(spec) or ([] if card.get("hash") == card_hash(card["exact"]) and card.get("id") == m[1] and card.get("version") == int(m[2]) else ["changed after it was issued"])
        except (OSError, ValueError, KeyError, TypeError):
            card, bad = {"id": m[1], "version": int(m[2])}, ["not readable"]
        out.setdefault(m[1], []).append({**card, "id": m[1], "version": int(m[2]), "invalid": bool(bad)})
    return {k: sorted(v, key=lambda c: c["version"]) for k, v in sorted(out.items(), key=lambda kv: int(kv[0][1:]))}


def steps_done(g):
    done = {}
    for u in rows(g / "card-used.jsonl"):
        done.setdefault((u.get("id"), u.get("version")), {})[u.get("step"), u.get("repo")] = u
    return done


def all_done(card, on, made):
    return (None, None) in made or (card["kind"] == SEVERAL and all((kind, e["repo"]) in made for kind, e in steps_of(card, on)))


def listing(g):
    answers = {(a.get("id"), a.get("version")): a for a in rows(g / "card-answers.jsonl")}
    done = steps_done(g)
    out = []
    for cid, vs in versions(g).items():
        for card in vs:
            key, a = (cid, card["version"]), answers.get((cid, card["version"]))
            ok = a and a.get("hash") == card.get("hash") and not (a.get("by") == "always" and card.get("kind") in NEVER_ALWAYS)
            ok = ok and not (a["choice"] == "approve" and not card["invalid"] and (left_on_problem(card, a.get("steps"))
                                                                                  or "answers" in a and unanswered_problem(card, a["answers"])))
            on, made = a.get("steps") if ok else None, done.get(key, {})
            state = ("invalid" if card["invalid"] else "used" if ok and a["choice"] == "approve" and all_done(card, on, made)
                     else {"approve": "approved", "change": "change", "reject": "rejected"}[a["choice"]] if ok
                     else "replaced" if card is not vs[-1] else "waiting")
            out.append({**card, "state": state, "answered_at": a.get("at") if ok else None, "said": a.get("text") if ok else None, "newest": card is vs[-1],
                        "answers": a.get("answers") if ok else None,
                        "auto": bool(ok and a.get("by") == "always"),
                        "commits_made": {} if card["invalid"] else {u.get("repo") or card["exact"]["repo"]: u["commit"] for (step, _), u in made.items()
                                                                    if u.get("commit") and step in (None, "commit")},
                        **({"needs": steps_needed(card["exact"]), "on": on, "steps_done": list(made)} if card.get("kind") == SEVERAL and not card["invalid"] else {})})
    return out


def plan_approved(g):
    current = plan_version(g)
    return any(c.get("kind") == "implement" and c["state"] == "used" and c["exact"].get("plan_version") == current for c in listing(g))


PLAN_CLOSED = ("No code changes before the user approves the Code change approval for the current plan: write the plan with "
               "group.sh plan, wait for their Approve, then run group.sh do.")


def record_done(g, card, done, **step):
    append(g / "card-used.jsonl", json.dumps({"id": card["id"], "version": card["version"], "used_at": now(), **step}))
    append(g / "decisions.md", f"- {now()} [coordinator] card {card['id']} version {card['version']} ({card['kind']}) done: {done}")


def with_local_folders(spec: object) -> object:
    exact = spec.get("exact") if isinstance(spec, dict) else None
    if not isinstance(exact, dict):
        return spec
    local = lambda e: GP.with_local_paths(e, "repo", "cwd")[0] if isinstance(e, dict) else e
    step = lambda s: {**s, "repositories": [local(e) for e in s["repositories"]]} if isinstance(s, dict) and isinstance(s.get("repositories"), list) else s
    steps = exact.get("steps")
    return {**spec, "exact": {**local(exact), **({"steps": [step(s) for s in steps]} if isinstance(steps, list) else {})}}


def new(g, spec, replaces=None, by=None):
    import rules
    spec = with_local_folders(spec)
    bad = problems(spec)
    if not bad:
        spec = with_git_facts(spec)
        bad = facts(spec, g, steps_of(spec), {})
    refused, warnings = ([], []) if bad else rules.plan_findings(spec)
    bad = bad or refused
    if bad:
        return {"problems": bad}
    kinds, permissions = {kind for kind, _ in steps_of(spec)}, SET.for_task(g)["permissions"]
    if denied := sorted(k for k in kinds if permissions.get(k) == "deny"):
        return {"problems": [f"This task's permissions deny every {denied[0]} card (the user's settings). It cannot be asked for here: tell the user in a note."]}
    all_cards = versions(g)
    if replaces:
        if replaces not in all_cards:
            return {"problems": [f"There is no card {replaces} to replace."]}
        cid, version = replaces, all_cards[replaces][-1]["version"] + 1
    else:
        open_same = [c for c in listing(g) if c["state"] == "waiting" and kinds & {kind for kind, _ in steps_of(c)}]
        if open_same:
            more = " Steps for other repositories, and the steps after it, go on that one card too, as a several-steps card." if kinds & set(JOINABLE) else ""
            return {"problems": [f"Card {open_same[0]['id']} ({spec['kind']}) still waits for the user. Change it with --replaces {open_same[0]['id']}, or wait for the answer.{more}"]}
        cid, version = f"c{max([int(k[1:]) for k in all_cards] or [0]) + 1}", 1
    shown = {"warnings": warnings} if warnings else {}
    card = {**spec, "id": cid, "version": version, "hash": card_hash(spec["exact"]), "at": now(), **({"by": f"agent:{by}"} if by else {}), **shown}
    (g / "cards").mkdir(exist_ok=True)
    (g / "cards" / f"{cid}.v{version}.json").write_text(json.dumps(card, indent=1, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    return {"id": cid, "version": version, "hash": card["hash"], "kind": spec["kind"], "title": spec["title"], **shown}


def do(g, cid):
    card = next((c for c in listing(g) if c["id"] == cid and c["newest"]), None)
    if card is None:
        return False, f"There is no card {cid}."
    if card["state"] != "approved":
        return False, {"waiting": f"Card {cid} still waits for the user's answer.", "used": f"Card {cid} was already acted on: each approval runs once.",
                       "change": f"The user asked for a change to card {cid}: write the new version (--replaces {cid}).",
                       "rejected": f"The user rejected card {cid}.", "invalid": f"Card {cid} is not a valid card."}[card["state"]]
    made = steps_done(g).get((cid, card["version"]), {})
    every, several = steps_of(card, card.get("on")), card["kind"] == SEVERAL
    left = [(kind, e) for kind, e in every if (kind, e.get("repo")) not in made]
    bad = facts(card, g, left, made)
    if bad:
        return False, " ".join(bad) + " Nothing was done; the approval stands only for what the card shows." + (where_it_stands(every, left) if several else "")
    if card["kind"] in ("secret-use", "risky-command"):
        return True, f"Card {cid} is approved; the guard lets exactly its action through once."
    said = []
    for n, (kind, e) in enumerate(left):
        bad = facts(card, g, [(kind, e)], made) if n else []
        e = with_commit(kind, e, made.get(("commit", e.get("repo"))))
        ok, done = (False, " ".join(bad)) if bad else act(g, card, kind, e)
        if not ok:
            return False, "\n".join([*said, done]) + (where_it_stands(every, left[n:]) if several else "")
        commit = {"commit": git(e["repo"], "rev-parse", "HEAD")} if kind == "commit" else {}
        step = {"step": kind, "repo": e["repo"], "commit": e.get("commit"), **commit} if several else commit
        record_done(g, card, f"{e['repo']}: {done}" if several else done, **step)
        made[kind, e.get("repo")] = step
        said.append(f"{e['repo']}: {done}" if several else done)
    return True, "\n".join(said)


def where_it_stands(every, left):
    named = lambda steps: ", ".join(f"{kind} in {e['repo']}" for kind, e in steps) or "none"
    return (f"\nDone: {named([s for s in every if s not in left])}. Not done: {named(left)}. "
            "The same do command goes on with what is not done and never repeats what is; a new version of the card lists only what is not done.")


def act(g, card, kind, e):
    cid = card["id"]
    if kind == "commit":
        r = subprocess.run(["git", "-C", e["repo"], "commit", "-F", "-"], input=e["message"].encode(), capture_output=True)
        if r.returncode != 0:
            return False, f"git commit failed: {(r.stderr or r.stdout).decode(errors='replace').strip()[:300]}"
        if git(e["repo"], "rev-parse", "HEAD^{tree}") != e["tree"]:
            git(e["repo"], *(("reset", "--soft", "HEAD~1") if git(e["repo"], "rev-parse", "--verify", "-q", "HEAD~1") else ("update-ref", "-d", "HEAD")))
            return False, ("A hook of the repository changed the files while committing, so the commit held more than the card showed. It was taken back: "
                           f"nothing is committed, and what the hook changed is still staged. Write a new card for what is staged now (--replaces {cid}).")
        done = f"committed {git(e['repo'], 'rev-parse', 'HEAD')} on {e['branch']}"
    elif kind == "push":
        r = subprocess.run(["git", "-C", e["repo"], "push", e["remote"], f"{e['commit']}:refs/heads/{e['branch']}"], capture_output=True, encoding="utf-8", errors="replace")
        if r.returncode != 0:
            return False, f"git push failed: {(r.stderr or r.stdout).strip()[:300]}"
        done = f"pushed {e['commit'][:10]} to {e['remote']}/{e['branch']}"
    elif kind in ("pull-request", "pull-request-edit"):
        text = {"title": e["title"], "body": e["body"]}
        code, out = (github(g, e["repo"], "POST", "", {**text, "base": e["base"], "head": e["head"], "draft": bool(e.get("draft"))}) if kind == "pull-request"
                     else github(g, e["repo"], "PATCH", f"/{e['number']}", text))
        if code not in (200, 201):
            return False, f"The pull request was not {'opened' if kind == 'pull-request' else 'changed'}: {out.get('message') or f'GitHub said {code}'}"[:300]
        url = str(out.get("html_url") or "")
        done = (f"opened the pull request {e['head']} → {e['base']}" if kind == "pull-request" else f"changed the title and description of pull request {e['number']}") + (f": {url}" if url else "")
    elif kind == "implement":
        done = f"plan version {e['plan_version']} is agreed: the code is open for it; a change it does not cover is a new plan version"
        if card.get("answers"):
            done += ". " + "; ".join(" ".join(line.split()) for line in answers_said(card, card["answers"]))
    elif kind == "waiver":
        extra = g / "approach" / "extra.json"
        extra.parent.mkdir(exist_ok=True)
        disk.save(extra, json.dumps(load(extra, []) + [{"kind": "rule", "rule": e["rule"], "repo": repo_path(g, e["repo"]), "path": f["path"], "text": f["text"],
                                                        "reason": e["reason"], "why": e["why"], "card": cid} for f in e["findings"]], indent=1, ensure_ascii=False) + "\n")
        done = (f"the user waived rule {e['rule']} ({e['reason']}) for exactly these {len(e['findings'])} breaks in "
                f"{', '.join(dict.fromkeys(f['path'] for f in e['findings']))}: the same texts pass the guard and the checks from now on")
    else:
        import rules
        rid = rules.add_lint_rule(e, f"card {cid} version {card['version']}, {now()}")
        where = "every repository" if e["scope"] == "global" else f"every repository that uses {e['scope']}"
        done = f"lint rule {rid} \"{e['words']}\" is saved in {rules.LINT_FILE}: edits in {where} are checked against it from now on"
    return True, done


PERMISSION_WAIT = 45


def permission_what(tool, ti):
    ti = ti if isinstance(ti, dict) else {}
    for k in ("command", "file_path", "notebook_path", "url", "path", "pattern", "query"):
        if ti.get(k):
            return str(ti[k])[:4000]
    return json.dumps(ti, ensure_ascii=False)[:4000]


PERMISSION_ANSWERS = {"once": "Approved", "step": "Allowed for this step", "task": "Allowed for this task"}


def permission_activity(g, p, choice, scope, already=False):
    import db
    answer = "Denied" if choice == "deny" else f"{db.ALREADY_ALLOWED} for this {scope}" if already else PERMISSION_ANSWERS[scope]
    return db.add_activity(g, "permission", p["role"], {"what": f"{p['tool']} `{p['what']}`", "answer": answer})


def permission_ask(g, role, payload, wait=PERMISSION_WAIT, poll=0.5):
    import time
    tool = str(payload.get("tool_name") or "a tool")
    ti = payload.get("tool_input") if isinstance(payload.get("tool_input"), dict) else {}
    pid = f"p{time.time_ns() // 1_000_000}-{re.sub(r'[^a-z0-9-]', '', role.lower())[:20] or 'session'}"
    card = {"id": pid, "role": role, "tool": tool, "what": permission_what(tool, ti), "description": str(ti.get("description") or "")[:300],
            "at": now(), "wait": wait, "kind": permission_kind(tool, ti)}
    grant = permission_granted(g, role, card["kind"])
    if grant:
        append(g / "permission-answers.jsonl", json.dumps({**card, "choice": "allow", "by": "grant", "grant": grant["id"], "scope": grant["scope"]}, ensure_ascii=False))
        permission_activity(g, card, "allow", grant["scope"], already=True)
        return "allow"
    (g / "permissions").mkdir(exist_ok=True)
    (g / "permissions" / f"{pid}.json").write_text(json.dumps(card, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    end = time.monotonic() + wait
    while time.monotonic() < end:
        a = next((x for x in rows(g / "permission-answers.jsonl") if x.get("id") == pid and x.get("choice") in ("allow", "deny")), None)
        if a:
            return a["choice"]
        time.sleep(poll)
    append(g / "permission-answers.jsonl", json.dumps({"id": pid, "choice": "timeout", "at": now()}))
    return None


def permission_cards(g):
    answers = {}
    for a in rows(g / "permission-answers.jsonl"):
        answers.setdefault(a.get("id"), a)
    out = []
    for f in sorted((g / "permissions").glob("p*.json")) if (g / "permissions").is_dir() else []:
        try:
            p = json.loads(f.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if not isinstance(p, dict) or p.get("id") != f.stem:
            continue
        a = answers.get(p["id"])
        try:
            late = (datetime.now(timezone.utc) - datetime.fromisoformat(str(p.get("at")).replace("Z", "+00:00"))).total_seconds() > float(p.get("wait") or PERMISSION_WAIT) + 15
        except (TypeError, ValueError):
            late = True
        state = {"allow": "allowed", "deny": "denied"}.get(a.get("choice"), "timeout") if a else "timeout" if late else "waiting"
        out.append({k: p.get(k) for k in ("id", "role", "tool", "what", "description", "at", "kind")}
                   | {"state": state, "answered_at": a.get("at") if a else None, "scope": (a or {}).get("scope") or "once", "grant": (a or {}).get("grant")})
    return sorted(out, key=lambda p: str(p["at"]))


PERMISSION_SCOPES = ("once", "step", "task")


def permission_kind(tool, ti):
    if tool == "Bash" and isinstance(ti.get("command"), str):
        return f"Bash: {', '.join(programs(ti['command']))}"
    return tool


def granted_calls(g):
    return [{k: a.get(k) for k in ("id", "role", "tool", "what", "kind", "at", "grant", "scope")}
            for a in rows(g / "permission-answers.jsonl") if a.get("by") == "grant"]


def permission_granted(g, role, kind):
    return next((p for p in permission_cards(g) if p["state"] == "allowed" and p.get("kind") == kind
                 and (p["scope"] == "task" or (p["scope"] == "step" and p["role"] == role))), None)


def permission_output(choice):
    decision = {"behavior": "allow"} if choice == "allow" else {"behavior": "deny", "message": "The user denied this in the ai_sloth window."}
    return {"hookSpecificOutput": {"hookEventName": "PermissionRequest", "decision": decision}}


WORDS_FIRST = {"if", "then", "else", "elif", "do", "while", "until", "!", "{", "time"}


def commands(text, nested=False):
    text = quoted_globs(re.sub(r"`([^`]*)`", r" $( \1 ) ", text.replace("\\\n", " ")).replace("`", " ; "))
    try:
        lex = shlex.shlex(text.replace("\n", " ; "), posix=True, punctuation_chars=";&|()<>")
        lex.whitespace_split, lex.commenters = True, ""
        tokens = list(lex)
    except ValueError:
        tokens = re.findall(r"[;&|()<>]+|[^\s;&|()<>]+", text)
    out, depth, redirect = [], 0, None
    cur = {"w": [], "g": [], "out": [], "in": [], "pipe": False, "nested": nested}
    for t in tokens + [";"]:
        masked, t = t, t.translate(UNMASK)
        if redirect:
            if redirect == "<<<":
                cur["w"].append(t)
                cur["g"].append(masked)
            elif redirect != "<<":
                cur["out" if ">" in redirect else "in"].append(t)
            redirect = None
        elif set(t) <= set("<>&") and t != "&" and "&&" not in t:
            redirect = t
        elif set(t) <= set(";&|()"):
            depth += t.count("(") - t.count(")")
            if cur["w"] or cur["out"] or cur["in"]:
                cur["pipe"] = t in ("|", "|&")
                out.append(cur)
                for word in cur["w"]:
                    if re.search(r"\s|\$\(", word):
                        out += commands(word, True)
            cur = {"w": [], "g": [], "out": [], "in": [], "pipe": False, "nested": nested or depth > 0}
        else:
            cur["w"].append(t)
            cur["g"].append(masked)
    return out


MASK = {"*": "", "?": "", "[": ""}
UNMASK = str.maketrans({v: k for k, v in MASK.items()})


def quoted_globs(text):
    out, quote, escaped = [], None, False
    for ch in text:
        if escaped:
            out.append(MASK.get(ch, ch))
            escaped = False
            continue
        if ch == "\\" and quote != "'":
            escaped = True
        elif ch in "'\"" and quote in (None, ch):
            quote = None if quote else ch
        elif quote and ch in MASK:
            ch = MASK[ch]
        out.append(ch)
    return "".join(out)


def program(words):
    for i, w in enumerate(words):
        if w not in WORDS_FIRST and not re.fullmatch(r"[A-Za-z_]\w*=.*", w):
            return GP.program_name(w), words[i + 1:]
    return "", []


def flags(args, letters, *long):
    return any(a.split("=")[0] in long or (re.fullmatch(r"-[A-Za-z]+", a) and set(a[1:]) & set(letters)) for a in args)


GIT_READS = set("status log diff show blame annotate grep ls-files ls-tree ls-remote rev-parse rev-list describe cat-file shortlog "
                "merge-base name-rev for-each-ref show-ref show-branch diff-tree diff-index diff-files whatchanged count-objects "
                "fsck help version var check-ignore check-attr write-tree range-diff cherry verify-commit verify-tag fetch".split())
GIT_LOCAL = set("add rm mv restore stash clean apply init clone config bisect submodule worktree".split())
GIT_ACTS = set("commit push merge pull rebase revert cherry-pick am commit-tree update-ref reset branch tag checkout switch remote reflog fetch "
               "filter-branch replace notes send-pack symbolic-ref fast-import subtree".split())
GIT_TAKES_VALUE = ("-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path", "--config-env")


def git_sub(args):
    i = 0
    while i < len(args) and args[i].startswith("-"):
        i += 2 if args[i] in GIT_TAKES_VALUE else 1
    return (args[i], args[i + 1:]) if i < len(args) else ("", [])


ONE_BRANCH = "one branch"
GIT_REWRITES = {"cherry-pick", "rebase"}


def git_acts(args, cwd=None):
    sub, rest = git_sub(args)
    if not sub:
        return None
    named = [a for a in (rest[:rest.index("--")] if "--" in rest else rest) if not a.startswith("-")]
    if sub == "fetch":
        return sub if any(":" in a and "://" not in a and "@" not in a for a in named) else None
    if sub == "worktree":
        return ONE_BRANCH if named[:1] == ["add"] else None
    if sub == "stash":
        return ONE_BRANCH if named[:1] == ["branch"] else None
    if sub in GIT_READS or sub in GIT_LOCAL or sub in GIT_REWRITES:
        return None
    if sub == "pull":
        return None if flags(rest, "r", "--rebase") else sub
    if sub == "branch":
        if flags(rest, "dDfmMcC", "--delete", "--force", "--move", "--copy"):
            return sub
        listing = flags(rest, "lar", "--list", "--all", "--remotes", "--contains", "--no-contains", "--merged", "--no-merged", "--points-at")
        return ONE_BRANCH if named and not listing else None
    if sub == "tag":
        return sub if flags(rest, "df", "--delete", "--force") else None
    if sub == "switch":
        return ONE_BRANCH if named or flags(rest, "cCd", "--create", "--force-create", "--detach", "--orphan") or "-" in rest else None
    if sub == "checkout":
        if flags(rest, "bBC", "--force-create", "--orphan", "--detach") or "-" in rest:
            return ONE_BRANCH
        files = "--" in rest or any(Path(cwd or ".", a).exists() for a in named)
        return ONE_BRANCH if named and not files else None
    if sub == "reset":
        return None if not named or named[0] in ("HEAD", "@") else sub
    if sub in ("remote", "reflog"):
        return None if not named or named[0] in ("show", "get-url", "exists") else sub
    return sub


GH_READS = {"view", "list", "status", "diff", "checks", "watch"}
GH_GROUPS = set("pr issue release repo api run workflow gist secret variable label project auth cache codespace extension alias config ssh-key gpg-key org ruleset".split())


def gh_acts(args):
    named, i = [], 0
    while i < len(args) and len(named) < 2:
        if args[i] in ("-R", "--repo", "--hostname"):
            i += 1
        elif not args[i].startswith("-"):
            named.append(args[i])
        i += 1
    group, verb = (named + ["", ""])[:2]
    if group in ("", "help", "version", "status", "search"):
        return False
    if group != "api":
        return verb not in GH_READS
    method, fields = None, False
    for n, a in enumerate(args):
        m = re.fullmatch(r"(?:--method|-X)=?(.*)", a)
        if m:
            method = (m[1] or (args[n + 1] if n + 1 < len(args) else "")).upper()
        elif a.startswith("--input") or a == "graphql":
            return True
        elif re.match(r"--(raw-)?field\b|-[fF]", a):
            fields = True
    return method not in (None, "GET") or (fields and method != "GET")


ENV_FILE =re.compile(r"""(?:^|[\s/'"=<>(:,])((?:\.env(?:\.[\w-]+)*|[\w-]+\.env|env\.(?:ya?ml|json|toml|ini)))(?=$|[\s'";|&)<>])""", re.I)
ENV_NAMES = (".env", ".env.local", "prod.env", "env.yml", "env.yaml", "env.json", "env.toml", "env.ini")
DATA_EXT = r"(?:json|ya?ml|toml|ini|txt|conf|cfg|properties|xml|csv|env|key|pem|p12|pfx|jks|keystore|gpg|asc)"
CRED_DIR = re.compile(r"""(?:^|[\s/'"=<>(:,])(credentials/[^\s'";|&)<>]+)""", re.I)
SECRET_NAME = re.compile(rf"""(?:^|[\s/'"=<>(:,])([\w.-]*(?:secret|credential)[\w.-]*\.{DATA_EXT})(?=$|[\s'";|&)<>])""", re.I)
NOT_PRIVATE = re.compile(r"\.(?:example|sample|template)\b", re.I)
KEY_FILE = re.compile(r"""(?:^|[\s/'"=])([\w-][\w.-]*\.(?:pem|key|gpg|p12|pfx|jks|keystore|tfvars)|id_(?:rsa|dsa|ecdsa|ed25519)[\w.-]*"""
                      r"""|\.(?:npmrc|netrc|pgpass|ssh|aws|gnupg)|kubeconfig)(?=$|[\s/'";|&)<>])""", re.I)
SAMPLE_END = re.compile(r"\.(?:example|sample|template)(?:\.(?:ya?ml|json|toml|ini|conf|cfg|txt))?$", re.I)
ENV_WHY = ("Environment files are not opened in this task, nor any file in a credentials folder, a data file named for a secret or a credential, "
           "or a key file (.pem, .key, id_rsa and the like, or anything in .ssh, .aws or .gnupg). "
           "Values reach a command only through the task's saved secrets, with the use_secret tool. "
           "You may check that the file is there (ls, test -e), nothing more.")
SEARCH_HOW = ("Search a folder that holds none, or say which files to search (grep --include='*.ts', rg -g '*.ts', the Grep tool's glob), "
              "or leave them out (grep --exclude='*.env*' --exclude='env.*', rg -g '!*.env*' -g '!env.*').")
GLOBBERS = {"git", "find", "rsync", "tar", "zip", "unzip", "7z", "rclone", "scp"}
FIND_ACTS = ("-delete","-exec", "-execdir", "-ok", "-okdir", "-fprint", "-fprintf", "-fls")
TEXT_FILTERS = {"grep", "wc", "head", "tail", "sort", "uniq", "cut", "sed", "awk", "tr", "less", "column", "nl"}
TYPES = {"yaml": ["*.yml", "*.yaml"], "config": ["*.ini", "*.cfg", "*.conf", "*.toml"], "all": ["*"]}


def env_file(text):
    text = GP.slashed(str(text))
    return next((m[1] for m in ENV_FILE.finditer(text) if not re.search(r"\.(example|sample|template)\b", m[1], re.I)), None) \
        or next((m[1] for m in CRED_DIR.finditer(text)), None) \
        or next((m[1] for m in SECRET_NAME.finditer(text) if not NOT_PRIVATE.search(m[1])), None) \
        or next((m[1] for m in KEY_FILE.finditer(text) if not SAMPLE_END.search(m[1])), None)


def braces(word):
    m = re.search(r"\{([^{}]*,[^{}]*)\}", word)
    return [word] if not m else [x for alt in m[1].split(",") for x in braces(word[:m.start()] + alt + word[m.end():])]


def stands_for(word, cwd):
    w = GP.local_path(re.sub(r"^~(?=/|$)|\$\{HOME\}|\$HOME\b", GP.home(), word))
    if w is None or "$" in w or "**" in w or "\n" in w or len(w) > 1000 or (cwd is None and not Path(w).is_absolute()):
        return None
    if not re.search(r"[*?]|\[.+\]", w):
        return [Path(cwd or "/", w)]
    return [Path(cwd or "/", p) for p in glob.glob(w, root_dir=cwd)]


def private_dir(word, cwd):
    w = GP.slashed(word).rstrip("/")
    if w.rsplit("/", 1)[-1].lower() != "credentials" or "$" in w:
        return False
    try:
        return Path(cwd or "/", GP.local_path(w) or w).is_dir()
    except OSError:
        return False


def env_reached(cmd, cwd):
    words = cmd["w"] + cmd["out"] + cmd["in"]
    globbed = (cmd["w"] if program(cmd["w"])[0] in GLOBBERS else cmd.get("g", cmd["w"])) + cmd["out"] + cmd["in"]
    for i, word in enumerate(words):
        if word.startswith(("--exclude", "!")) or words[i - 1:i] == ["--exclude"]:
            continue
        for w in braces(word):
            if named := env_file(w) or env_file(GP.local_path(w) or w):
                return named
            if private_dir(w, cwd):
                return w
        for w in braces(globbed[i]):
            for part in re.findall(r"[^\s'\"=:,;()]*[*?\[][^\s'\"=:,;()]*", w):
                found, last = stands_for(part, cwd), part.rsplit("/", 1)[-1]
                if found is None:
                    if re.search(r"[^*?\[\]]", last) and any(fnmatch.fnmatchcase(n, last) for n in ENV_NAMES + ("credentials",)):
                        return part
                elif any(env_file(str(p)) or private_dir(str(p), None) for p in found):
                    return next(p.name for p in found if env_file(str(p)) or private_dir(str(p), None))
    return None


def values(args, *names):
    out = []
    for i, a in enumerate(args):
        for n in names:
            if a == n:
                out += args[i + 1:i + 2]
            elif a.startswith(n + "=") or (len(n) == 2 and a.startswith(n) and not a.startswith("--")):
                out.append(a[len(n):].lstrip("="))
    return out


def search(name, rest, piped_to):
    if name == "rgrep" or (name in ("grep", "egrep", "fgrep") and flags(rest, "rR", "--recursive", "--dereference-recursive")):
        return {"only": values(rest, "--include"), "skip": values(rest, "--exclude")}
    if name in ("rg", "ag", "ack"):
        u = max([len(a) - 1 for a in rest if re.fullmatch(r"-u+", a)] or [0])
        globs = values(rest, "-g", "--glob", "--iglob")
        return {"hidden": u >= 2 or "--hidden" in rest or "-." in rest, "ignored": u >= 1 or "--no-ignore" in rest,
                "only": [p for p in globs if not p.startswith("!")] + [p for t in values(rest, "-t", "--type") for p in TYPES.get(t, [f"*.{t}"])],
                "skip": [p[1:] for p in globs if p.startswith("!")]}
    if name == "git grep":
        return {"tracked": True, "only": [], "skip": []}
    if name == "find" and (any(a in FIND_ACTS for a in rest) or (piped_to and piped_to not in TEXT_FILTERS)):
        return {"only": values(rest, "-name", "-iname"), "skip": []}
    return None


def searched(name, rest, cwd):
    words = [a for a in rest if not a.startswith("-")]
    if name == "find":
        words = rest[:next((i for i, a in enumerate(rest) if a.startswith(("-", "(", "!"))), len(rest))]
    elif not flags(rest, "ef", "--regexp", "--file", "--files"):
        words = words[1:]
    there = [p for w in words for p in (stands_for(w, cwd) or []) if p.exists()]
    if there:
        return [p for p in there if p.is_dir()]
    return [Path(cwd)] if cwd else None


def env_under(folder, hidden=True, ignored=True, tracked=False, **_):
    if tracked:
        return [Path(folder, f) for f in (git(folder, "ls-files") or "").splitlines() if env_file(f)]
    found, seen = [], 0
    for top, dirs, files in os.walk(folder):
        dirs[:] = [d for d in dirs if d not in (".git", "node_modules") and (hidden or not d.startswith("."))]
        seen += 1
        if seen > 20000:
            return None
        found += [Path(top, f) for f in files if env_file(os.path.join(top, f)) and (hidden or not f.startswith("."))]
    if not ignored:
        found = [p for p in found if subprocess.run(["git", "-C", str(p.parent), "check-ignore", "-q", p.name], capture_output=True).returncode != 0]
    return found


def search_refusal(folders, how):
    unclear = (f"This search reads every file under a folder the guard cannot list (named through a variable, or too large), so an environment file "
               f"may be among them. {ENV_WHY} {SEARCH_HOW}")
    if folders is None:
        return unclear
    names = lambda patterns: [x.rsplit("/", 1)[-1] for p in patterns for x in braces(p)]
    only, skip = names(how["only"]), names(p for p in how["skip"] if "/" not in p.removeprefix("**/"))
    for folder in folders:
        found = env_under(folder, **how)
        if found is None:
            return unclear
        for f in found:
            if (not only or any(fnmatch.fnmatch(f.name, p) for p in only)) and not any(fnmatch.fnmatch(f.name, p) for p in skip):
                return f"This search would open {f}, an environment file or another private file. {ENV_WHY} {SEARCH_HOW}"
    return None


def env_refusal(cmd, name, rest, piped_to, cwd):
    looks = name in ("ls", "test", "[", "[[", "stat") or (name == "find" and not any(a in FIND_ACTS for a in rest))
    if env_reached(cmd, cwd) and not (looks and not cmd["pipe"] and not cmd["nested"]):
        return ENV_WHY
    if name == "git" and git_sub(rest)[0] == "grep":
        name, rest = "git grep", git_sub(rest)[1]
    how = search(name, rest, piped_to)
    return search_refusal(searched(name, rest, cwd), how) if how else None


SECRET_WHY = ("Saved secrets are never shown to a session, in any form, and a session never loads them itself. Use the use_secret tool: "
              "use_secret(names=[\"NAME\"], command=\"curl -H 'Authorization: Bearer $NAME' https://...\") runs the command in the task's folder "
              "with only those secrets loaded and hands back its output with every value masked; list_secrets() gives the names. "
              "Never echo, print, trace (set -x, -v), list the environment, or write a secret to a file, and never read the keyring or decrypt a secret yourself.")
KEYRING_TOOLS = {"secret-tool", "seahorse", "keyring", "gnome-keyring", "gnome-keyring-daemon", "kwallet-query", "kwalletcli", "ksecretsservice"}
BUS_TOOLS = {"gdbus", "dbus-send", "busctl", "qdbus", "dbus-monitor"}
KEYRING_WORDS = re.compile(r"\b(?:import|from)\s+keyring\b|\bkeyring\.\w+_password\b|-m\s*keyring\b|secretstorage|freedesktop[./]secrets|"
                           r"/keyrings\b|libsecret|keyring_helper|\bsecret_values\b|\bserver_launch\b|\bload_secrets\b|/proc/[^/\s]+/environ", re.I)
SENDS = set("curl wget http https xh gh git psql mysql redis-cli mongosh aws gcloud az kubectl docker helm npm pnpm yarn".split())
INLINE = {"python": "-c", "node": "-e", "perl": "-e", "ruby": "-e", "php": "-r"}


def secret_names(g):
    dirs = (Path(g) / "credentials", Path(g).resolve().parent / "shared-secrets")
    return {p.stem for d in dirs if d.is_dir() for p in d.iterdir() if p.suffix in (".gpg", ".keyring")}


def programs(command):
    return sorted({program(x["w"])[0] for x in commands(command) if not x["nested"]} - {""})


def secret_uses(g, states=("approved", "used")):
    return {(s, p) for c in listing(g) if c.get("kind") == "secret-use" and c["state"] in states for s in c["exact"]["secrets"] for p in c["exact"]["programs"]}


WRAPPERS = {"timeout": ("-s", "--signal", "-k", "--kill-after"), "env": ("-u", "--unset", "-C", "--chdir"), "nice": ("-n", "--adjustment"),
            "nohup": (), "time": ("-f", "--format", "-o", "--output"), "stdbuf": ("-i", "-o", "-e")}


def unwrap(name, rest):
    while name in WRAPPERS:
        i, takes = 0, WRAPPERS[name]
        while i < len(rest) and (rest[i].startswith("-") or re.fullmatch(r"[A-Za-z_]\w*=.*", rest[i])):
            i += 2 if rest[i] in takes else 1
        if name == "timeout" and i < len(rest):
            i += 1
        if i >= len(rest):
            break
        name, rest = GP.program_name(rest[i]), rest[i + 1:]
    return name, rest


def secret_refusal(cmd, name, rest, cwd, g, loaded):
    text = " ".join(cmd["w"] + cmd["out"] + cmd["in"])
    lang = re.sub(r"[\d.]+$", "", name or "")
    script = next((a for i, a in enumerate(rest) if not a.startswith("-") and rest[i - 1:i] not in (["-X"], ["-W"])), None) if lang in INLINE else None
    try:
        file = Path(cwd or "/", GP.local_path(script) or script) if script else None
        code = file.read_text(encoding="utf-8", errors="ignore")[:200000] if file and file.is_file() else ""
    except OSError:
        code = ""
    if name in KEYRING_TOOLS or (name in BUS_TOOLS and re.search(r"secret", text, re.I)) or KEYRING_WORDS.search(text) or KEYRING_WORDS.search(code):
        return SECRET_WHY
    if re.fullmatch(r"gpg2?", name or "") and (flags(rest, "d", "--decrypt") or any(re.search(r"\.(gpg|asc)$", a) for a in rest if not a.startswith("-"))):
        return SECRET_WHY
    plain = lambda a: re.fullmatch(r"-.*|[A-Za-z_]\w*=.*", a)
    shows = (name in ("printenv", "compgen") or (name == "ps" and re.fullmatch(r"[a-z]*e[a-z]*", (rest or [""])[0])) or (name == "env" and all(plain(a) for a in rest))
             or (name in ("declare", "typeset", "export", "readonly") and (not rest or any(re.fullmatch(r"-\w*p\w*", a) for a in rest)))
             or (name == "set" and (not rest or any(re.fullmatch(r"-\w*x\w*|xtrace", a) for a in rest)))
             or (re.fullmatch(r"(?:ba|z|da|k)?sh", name or "") and any(re.fullmatch(r"-\w*x\w*", a) for a in rest)))
    if shows or "${!" in text or (loaded and (name == "eval" or (lang in INLINE and INLINE[lang] in rest))):
        return SECRET_WHY
    if cmd["nested"] and not GP.find_program(name or ""):
        return None
    used = [v for v in secret_names(g) if re.search(rf"\$\{{?{re.escape(v)}\b", text)]
    name, rest = unwrap(name, rest)
    if used and (name not in SENDS | {"test", "[", "[["} or any(a in ("-v", "--verbose") or a.startswith("--trace") for a in rest)):
        return SECRET_WHY
    return None


SKILL = Path(__file__).resolve().parents[1]
ANSWERS = re.compile(r"(?:^|/)(?:card-answers\.jsonl|card-used\.jsonl|plan-approvals\.jsonl|permission-answers\.jsonl|cards/c\d+\.v\d+\.json|permissions/[^/]+\.json)$")
ANSWERS_WHY = "The card files record the user's own answers; a session never writes them."
ENGINE_WHY = ("ai_sloth's own files and helpers are not run or changed from a session: they speak for the user (an answer to a card, a setting, "
              "a line typed as the user). Use the commands your prompt names, run as they are written there: group.sh note, plan, card, cards, do, pad; "
              "ai_sloth ls, status, logs, secrets.")
SETUP_WHY = ("The tools, skills, hooks and rules ai_sloth's sessions get are the user's to change, so a session never writes them itself. "
             "They are added on a card in an ai_sloth setup session, or in the window under Settings, Connections.")
CHOICES_WHY = ("The settings file and the task's own record hold the user's choices, this task's permissions among them; "
               "a session never writes them. Tell the user in a note: they change settings in the window, or on a card in an ai_sloth setup session.")
READS = set("ls test [ [[ stat cat head tail grep egrep fgrep rg jq wc diff cmp cut file du realpath readlink basename dirname sha256sum md5sum nl "
            "column echo printf".split())
MOVES = {"rm", "mv", "rmdir", "ln", "chmod", "chown"}
SLOTH_READS = {"help", "-h", "--help", "version", "--version", "-v", "ls", "status", "logs", "secrets"}
HC_OWN = {"send", "read", "ls", "get", "keys", "help"}


@functools.cache
def engine():
    found = (os.environ.get("AI_SLOTH_BIN"), SKILL.parent / "desktop/ai_sloth", SKILL.parent / "app/ai_sloth")
    on_path = [Path(p).resolve() for p in map(GP.find_program, ("ai_sloth", "hc")) if p]
    behind = {p.with_name(name) for p in on_path for name in ("cli.py", "ptyctl.py", "ai_sloth.cmd")}
    return {SKILL / "scripts"} | {Path(p).resolve().parent for p in found if p and Path(p).exists()} | {*on_path, *behind}


def setup_places(g):
    home = SET.CONFIG.parent
    return [g / "setup", *(home / name for name in ("mcp.json", "setup.json", "skills", "claude"))]


def kept(path, g):
    p, inside = Path(path).resolve(), lambda folder: folder.resolve() in (p, *p.parents)
    text = GP.as_text(path)
    name = Path(text).name
    if ANSWERS.search(text) or inside(g / "cards") or inside(g / "ask-cards") or inside(g / "permissions") or p in {(g / n).resolve() for n in PROTECTED} \
            or inside(g / "docs") or (any(c in text for c in "$`") and (name in PROTECTED or name == "docs")):
        return ANSWERS_WHY
    if inside(g / "approach"):
        return "The approach folder holds the rule waivers the user approved; only the engine writes it."
    files = (SET.CONFIG, work_mode.modes_file(), g / "group.json", g / f"{SET.task_id(g.name)}.json")
    choices = (SET.presets_dir(), SET.notepads_dir(), SET.SETTINGS_DIR, SET.OLD_DIR)
    hidden = "$" in text and name == work_mode.modes_file().name
    if hidden or p in [f.resolve() for f in files] or any(inside(d) for d in choices):
        return CHOICES_WHY
    if any(inside(place) for place in setup_places(g)):
        return SETUP_WHY
    return ENGINE_WHY if any(inside(d) for d in engine()) else None


ENGINE_PROGRAMS = {"group.py": "group.sh", "cli.py": "ai_sloth", "ai_sloth.cmd": "ai_sloth", "ptyctl.py": "hc"}
ENGINE_FILES = {"bridge.py", "cards.py", "secrets.sh", "keyring_helper.py", "comments.py", "task_docs.py", "secret_values.py", "server_launch.py", "group.py", "run_group.py", "ptyctl.py",
                "task_commands.py", "helper_sessions.py", "launch_session.py", "session_terminal.py", "send_note.py", "publish_plan.py", "put_card.py",
                "save_report.py", "session_goal.py", "park_item.py", "model_checks.py", "cli_start.py", "cli_tasks.py", "cli_secrets.py",
                "work_mode.py", "yaana_link.py", "work-modes.json"}


def engine_program(name, rest, raw):
    if re.fullmatch(r"python[\d.]*", name or ""):
        i = 0
        while i < len(rest) and rest[i] in ("-I", "-X"):
            i += 2 if rest[i] == "-X" else 1
        script = rest[i] if i < len(rest) else ""
        if GP.program_name(script) in ENGINE_PROGRAMS:
            name, rest, raw = GP.program_name(script), rest[i + 1:], script if "/" in script else f"./{script}"
    return ENGINE_PROGRAMS.get(name, name), rest, raw


def names_engine_file(text):
    return text.rsplit("/", 1)[-1] in ENGINE_FILES or re.search(r"(?:^|/)(?:desktop|app)/cli\.py$", text)


def kept_refusal(cmd, name, rest, cwd, g):
    for target in cmd["out"]:
        why = next((kept(p, g) for p in stands_for(target, cwd) or [target] if kept(p, g)), None)
        if why:
            return why
    name, rest, raw = engine_program(name, rest, cmd["w"][len(cmd["w"]) - len(rest) - 1] if name else "")
    run = (GP.find_program(raw) if "/" not in raw else str((stands_for(raw, cwd) or [""])[0])) or ""
    if run and kept(run, g) == ENGINE_WHY:
        if name == "group.sh":
            return (
                "Archiving the task is the user's click in the window. Tell the user in the chat why you recommend it; they decide."
            ) if rest[:1] == ["archive"] else (
                "Changing the task's folder is the user's click in the window. Tell the user in the chat which folder you need and why; they decide."
            ) if rest[:1] == ["folder"] else (
                "Only the window writes on the notepad as the user. Write under your own name: group.sh pad <issue> <your role> \"<title>\" \"<text>\"."
            ) if rest[:1] == ["pad"] and rest[2:3] == ["you"] else (
                "A session changes review comments only with its tools (add_comment, reply_to_comment, delete_comment, "
                "mark_resolved_by_ai), which say who it is; only the user resolves, closes, cancels or assigns, in the window."
            ) if rest[:1] == ["comment"] and rest[2:3] not in (["list"], ["lint"]) else (
                "A session changes the task's documents with its add_doc and update_doc tools, so each change says who made it."
            ) if rest[:1] == ["doc"] and rest[2:3] != ["list"] else None
        if name == "hc":
            if rest[:1] in (["send"], ["keys"]) and not re.fullmatch(rf"{re.escape(g.name)}-[a-z][a-z0-9]{{0,10}}", (rest[1:] or [""])[0]):
                return ("hc send and keys reach the task's sessions only. Type into a terminal you opened with open_terminal (name, command): "
                        "the guard judges the command as it judges Bash.")
            return None if rest[:1] and rest[0] in HC_OWN else (
                "Starting, ending or taking over a session's terminal is not done from a session: hc send, read, ls and get are "
                "yours. To bring a stopped session back, use group.sh restart.")
        if name == "ai_sloth":
            return None if rest[:1] and (rest[0] in SLOTH_READS or rest[:2] in (["preset"], ["preset", "list"], ["preset", "ls"], ["preset", "show"])) else (
                "ai_sloth commands that start, stop, delete or set something are the user's own; a session only reads with it "
                "(ls, status, logs, secrets, preset list). Tell the user in a note.")
        return ENGINE_WHY
    if name in READS or (name == "find" and not any(a in FIND_ACTS for a in rest)) or (name == "sed" and not any(re.match(r"-[A-Za-z]*i|--in-place", a) for a in rest)):
        return None
    if cwd and kept(cwd, g) in (ENGINE_WHY, CHOICES_WHY):
        return kept(cwd, g)
    for word in cmd["w"]:
        for part in {word, word.split("=", 1)[-1], *GP.inner_paths(word)}:
            found, text = stands_for(part, cwd), GP.as_text(part)
            if found is None and (ANSWERS.search(text) or names_engine_file(text)):
                return ANSWERS_WHY if ANSWERS.search(text) else ENGINE_WHY
            for p in found or []:
                if kept(p, g):
                    return kept(p, g)
                if name in MOVES and p.resolve() in (g.resolve(), g.resolve().parent):
                    return "This would move, delete or lock the task's own folder, which holds the user's answers; a session never does that."
    return None


YAANA_WHY = ("Yaana's files and its program are the user's: what it knows reaches a session only through its own tools "
             "(such as about_user and remember_about_user).")


def in_yaana(path: Path | str) -> bool:
    return inside(path, yaana_link.home())


def runs_yaana(name: str, rest: list[str], places: list[Path], cwd: str | None) -> bool:
    program = yaana_link.program_file()
    if not program or name in READS | WRITERS | {"git", "sed"}:
        return False
    if "-m" in rest and program.stem in rest and cwd and Path(cwd).resolve() == program.parent:
        return True
    return any(p == program or ("-c" in rest and p == program.parent) for p in places)


def yaana_refusal(cmd: dict, name: str, rest: list[str], cwd: str | None) -> str | None:
    if cwd and in_yaana(cwd):
        return YAANA_WHY
    words = cmd["out"] + cmd["in"] + ([] if name in ("echo", "printf") else cmd["w"])
    parts = {part for word in words for part in (word, word.split("=", 1)[-1], *GP.inner_paths(word))}
    places = [p.resolve() for part in parts for p in stands_for(part, cwd) or []]
    return YAANA_WHY if any(map(in_yaana, places)) or runs_yaana(name, rest, places, cwd) else None


WRITERS = {"cp", "mv", "rm", "rmdir", "touch", "tee", "truncate", "patch", "dd", "install", "ln", "mkdir", "chmod", "chown", "unlink", "shred"}


def write_refusal(cmd, name, rest, cwd, why, unknown=None):
    def judge(word):
        found = stands_for(word, cwd)
        return unknown if found is None else next((w for w in map(why, found) if w), None)
    args = [a for a in rest if not a.startswith("-")]
    words = [t for t in cmd["out"] if t != "/dev/null" and not re.fullmatch(r"\d+|-", t)]
    if name in WRITERS:
        words += args[-1:] if name in ("cp", "install", "ln") else args
    if name in ("sed", "perl") and any(re.match(r"-[A-Za-z]*i|--in-place", a) for a in rest):
        words += args[1:]
    return next((w for w in map(judge, words) if w), None)


def inside(p, folder):
    p, folder = Path(p).resolve(), Path(folder).resolve()
    return folder in (p, *p.parents)


VIEW_ONLY = ("This session's type does not change the project's code. Put the change in your plan or handoff; a Build session "
             "makes it after the user approves its Code change approval card.")


def owned(g, p):
    cwds = [c for c in (load(g / "group.json", {}).get("cwd") or {}).values() if c]
    return any(inside(p, f) for f in [*cwds, g, tempfile.gettempdir(), *GP.shared_folders()])


def risky(what):
    return (f"This command is risky ({what}). To run it, raise a risky-command card with the exact command, what the risk is, "
            "why the task needs it and how to undo it; once the user approves, run it exactly as written.")


def outside_why(g):
    return risky(f"it changes something outside this task's folder {work(g)}, its group folder {g} and the temp folder")


def needs_no_plan(g: Path) -> bool:
    return work_mode.mode_of(g) == "free" and SET.for_task(g)["permissions"]["implement"] != "deny"


def code_refusal(g, p, kind, cleared=False):
    w, p = work(g), Path(p).resolve()
    if w and not owned(g, p) and not cleared:
        return outside_why(g)
    if not w or not inside(p, w) or inside(p, g):
        return None
    if kind != "build":
        return VIEW_ONLY
    return None if needs_no_plan(g) or plan_approved(g) else PLAN_CLOSED


CLAUDE_SETUP = {"mcp", "plugin", "plugins", "config", "auth", "setup-token"}


def claude_setup_refusal(cmd, name):
    if name in READS or name == "echo":
        return None
    at = next((i for i, w in enumerate(cmd["w"]) if re.fullmatch(r"claude|claude-code(@.*)?", GP.program_name(w))), None)
    return SETUP_WHY if at is not None and CLAUDE_SETUP & set(cmd["w"][at + 1:]) else None


def shell_refusal(c, how, cwd, g, kind=None, loaded=False, cleared=False):
    every = [GP.with_slashes(x) for x in commands(c)]
    if "secrets.sh" in c and any(program(x["w"])[0] in ("source", ".") for x in every):
        return SECRET_WHY
    for n, cmd in enumerate(every):
        name, rest = program(cmd["w"])
        why = GP.refusal(cmd, *unwrap(name, rest)) or claude_setup_refusal(cmd, name)
        if why:
            return why
        if name in ("cd", "pushd"):
            if rest and (rest[0].rstrip("/").rsplit("/", 1)[-1].lower() == "credentials" or env_reached(cmd, cwd)):
                return ENV_WHY
            to = stands_for(rest[0], cwd) if rest else [Path.home()]
            cwd = str(to[0]) if to and len(to) == 1 else None
            continue
        why = secret_refusal(cmd, name, rest, cwd, g, loaded) or yaana_refusal(cmd, name, rest, cwd) \
            or env_refusal(cmd, name, rest, program(every[n + 1]["w"])[0] if cmd["pipe"] and n + 1 < len(every) else "", cwd) or kept_refusal(cmd, name, rest, cwd, g) \
            or (write_refusal(cmd, name, rest, cwd, lambda p: code_refusal(g, p, kind, cleared)) if kind else None)
        if not why and kind and not cleared and name in ("npm", "pnpm", "yarn") and {"-g", "--global"} & set(rest):
            why = risky("it installs a package for the whole machine, outside this task's folders")
        if why:
            return why
        first = len(cmd["w"]) - len(rest) - 1
        quoted = " (This sits in a quoted part of the command. If it is only words in a note or a report, say it without the command's name.)" if cmd["nested"] else ""
        for i, w in enumerate(cmd["w"]):
            tool, after = GP.program_name(w), cmd["w"][i + 1:]
            if tool not in ("git", "gh") or i < first:
                continue
            sure = i == first or bool(not cmd["nested"] and re.fullmatch(r"[A-Za-z][\w.-]*", name) and all(re.fullmatch(r"-.*|[A-Za-z_]\w*=.*|\d+\w?", x) for x in cmd["w"][first + 1:i]))
            at = next((str(Path(cwd or ".", GP.local_path(v) or v)) for k, v in zip(after, after[1:]) if k == "-C"), cwd)
            act = git_acts(after, at) if tool == "git" and (sure or git_sub(after)[0] in GIT_ACTS or "alias." in " ".join(after)) else None
            if tool == "git" and sure and kind and at and git_sub(after)[0] not in GIT_READS and not owned(g, at) and not cleared:
                return outside_why(g) + quoted
            if act in ("commit", "push"):
                return f"A commit or a push runs only for a card the user approved. {how}{quoted}"
            if act == ONE_BRANCH and not cleared:
                return (risky("one task, one branch: it makes another branch or changes to one") + " To put a file back, `git checkout -- <file>` "
                        "or `git restore <file>` needs no card." + quoted)
            if act and act != ONE_BRANCH and not cleared:
                return (risky(f"`git {act}` can create a commit, move a branch or change a remote") + " Reading, changes to the working files and "
                        "the staging area (add, restore, stash, checkout -- <file>, reset with no commit named), cherry-pick, rebase and pull --rebase "
                        "need no card" + ("; to unstage a file use `git restore --staged <file>`." if act == "reset" else ".") + quoted)
            if tool == "gh" and not cleared and gh_acts(after) and (sure or next((a for a in after if not a.startswith("-")), "") in GH_GROUPS):
                if [a for a in after if not a.startswith("-")][:2] in (["pr", "create"], ["pr", "edit"]):
                    return ("Opening a pull request, or changing its title and description, runs only for a card the user approved "
                            f"(kind pull-request or pull-request-edit): {how}{quoted}")
                return risky("it changes something on GitHub: a merge, a close, a comment, a review or the like") + quoted
    if not cleared and re.search(r"\b(curl|wget)\b", c) and re.search(r"slack\.com|api\.linear\.app|api\.github\.com", c):
        return risky("it may post to GitHub, Slack or Linear")
    return None


def risky_card(g, command, cwd):
    return next((c for c in listing(g) if c.get("kind") == "risky-command" and c["state"] == "approved" and c["newest"]
                 and c["exact"]["command"].strip() == command.strip() and Path(c["exact"]["cwd"]).resolve() == Path(cwd).resolve()), None)


def refuse(g, issue, group_sh, tool, ti, cwd, kind=None):
    how = f"Ask with an approval card: {group_sh} card {issue} <spec.json>, wait for the user's Approve, then {group_sh} do {issue} c<n>."
    if tool == "PowerShell":
        return GP.SHELL_WHY
    if tool in ("Read", "Grep", "Edit", "Write", "MultiEdit", "NotebookEdit"):
        ti, why = GP.with_local_paths(ti, "file_path", "notebook_path", "path")
        if why:
            return why
        named = [str(ti.get(k) or "") for k in ("file_path", "notebook_path", "path")]
        if env_file(" ".join(named + [str(Path(cwd, p).resolve()) for p in named if p])):
            return ENV_WHY
        if any(p and in_yaana(Path(cwd, p)) for p in named):
            return YAANA_WHY
    if tool == "Grep" and Path(cwd, str(ti.get("path") or ".")).is_dir():
        pattern = str(ti.get("glob") or "")
        why = search_refusal([Path(cwd, str(ti.get("path") or "."))], {
            "only": ([pattern] if pattern and not pattern.startswith("!") else []) + (TYPES.get(ti["type"], [f"*.{ti['type']}"]) if ti.get("type") else []),
            "skip": [pattern[1:]] if pattern.startswith("!") else []})
        if why:
            return why
    if tool == "Bash":
        c = str(ti.get("command", ""))
        if re.fullmatch(rf"\s*{re.escape(group_sh)} do {re.escape(issue)} c\d+\s*", c):
            return None
        card = risky_card(g, c, cwd)
        why = shell_refusal(c, how, cwd, g, kind, cleared=bool(card))
        if card and not why:
            record_done(g, card, f"ran `{c}` in {cwd}, once")
        return why
    if tool.endswith("__use_secret"):
        return shell_refusal(str(ti.get("command", "")), how, cwd, g, kind, loaded=True)
    if tool.endswith("__open_terminal"):
        ti, why = GP.with_local_paths(ti, "cwd")
        return why or shell_refusal(str(ti.get("command") or ""), how, str(Path(cwd, str(ti.get("cwd") or "."))), g, kind)
    if tool in ("Edit", "Write", "MultiEdit", "NotebookEdit"):
        p = Path(cwd, str(ti.get("file_path") or ti.get("notebook_path") or "")).resolve()
        why = kept(Path(cwd, str(ti.get("file_path") or ti.get("notebook_path") or "")), g) or (code_refusal(g, p, kind) if kind else None)
        if why:
            return why
        import rule_gate
        return rule_gate.edit_refusal(g, tool, ti, cwd, kind)
    return None


def main(argv):
    cmd, g = argv[1], Path(argv[2])
    if cmd == "new":
        rest = argv[4:]
        after = lambda flag: rest[rest.index(flag) + 1] if flag in rest else None
        out = new(g, json.loads(Path(argv[3]).read_text(encoding="utf-8")), after("--replaces"), after("--by"))
        print(json.dumps(out, ensure_ascii=False))
        return 1 if "problems" in out else 0
    if cmd == "plan-spec":
        print(json.dumps(plan_spec(g), ensure_ascii=False))
        return 0
    if cmd == "list":
        print(json.dumps(listing(g), ensure_ascii=False))
        return 0
    if cmd == "do":
        ok, said = do(g, argv[3])
        print(said)
        return 0 if ok else 1
    if cmd == "gate":
        try:
            payload = json.load(sys.stdin)
            why = refuse(g, argv[3], argv[4], str(payload.get("tool_name", "")), payload.get("tool_input") or {}, str(payload.get("cwd") or os.getcwd()),
                         argv[5] if len(argv) > 5 else None)
        except Exception as e:
            why = (f"The guard could not judge this call ({type(e).__name__}: {e}), so it does not run. Write it more simply (one plain command); "
                   "if it keeps happening, tell the user in a note.")
        said = why if isinstance(why, dict) else {"permissionDecision": "deny", "permissionDecisionReason": why} if why else None
        if said:
            print(json.dumps({"hookSpecificOutput": {"hookEventName": "PreToolUse", **said}}))
        return 0
    if cmd == "permissions":
        print(json.dumps(permission_cards(g), ensure_ascii=False))
        return 0
    if cmd == "permission":
        try:
            payload = json.load(sys.stdin)
            choice = permission_ask(g, argv[3], payload if isinstance(payload, dict) else {}, float(os.environ.get("CLAUDE_GROUP_PERMISSION_WAIT") or PERMISSION_WAIT))
        except Exception:
            choice = None
        if choice:
            print(json.dumps(permission_output(choice)))
        return 0
    print(HELP, file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv))
