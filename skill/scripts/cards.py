#!/usr/bin/env python3
"""Approval cards (ai_sloth groups): the one way a session asks the user's yes, and the one way that yes becomes an action.

A card names ONE exact action (start building a plan version, a commit, a push, a Linear comment, a Slack message).
The user answers it in the ai_sloth window; the action then runs only for exactly what the card showed.

  cards.py new <group> <spec.json> [--replaces c<n>] [--title <the issue's title, as Linear has it>]
                                                       validate, check against the real state, save; prints {id, version, hash}
  cards.py list <group>                                every card with where it stands (JSON)
  cards.py do <group> c<n>                             run an approved card's action once (commit, push, plan agreed, an
                                                       approach's starting point, a kept deviation, a rule waiver)
  cards.py gate <group> <issue> <group.sh path> [kind]  PreToolUse hook: the tool call on stdin is refused unless a card allows it;
                                                       kind readonly (a member added read-only) also writes nowhere but the group folder
  cards.py release <group>                             PostToolUseFailure hook: a post that failed gives its approval back
  cards.py permissions <group>                         every permission card with where it stands (JSON)
  cards.py permission <group> <role>                   PermissionRequest hook: the session's own permission prompt becomes a
                                                       card in the window; prints allow or deny on the user's click, nothing
                                                       when no answer comes in time (the terminal's own prompt decides)

Files in the group folder (never edited by a session; the hook refuses writes to them):
  cards/<id>.v<version>.json   the card as issued; a change is a new version
  card-answers.jsonl           the user's answers, written by the window on their click
  card-used.jsonl              approvals already acted on: each approval runs once
  approach/                    each approved approach's starting point and the deviation checks (deviation.py)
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
import shutil
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import settings as SET  # noqa: E402  the task's permissions: which kinds of card may be made at all
from plan import plan_parts, read_plan  # noqa: E402  the plan's rows, which an approach card names
from disk import now  # noqa: E402

ACCOUNT = {"linear-comment": "your own Linear account", "slack-message": "your own Slack account"}
# kind → (required fields of `exact`, optional fields)
EXACT = {
    "implement": (("plan_version", "areas"), ("point",)),
    "commit": (("repo", "branch", "tree", "files", "message"), ()),
    "push": (("repo", "remote", "commit", "branch"), ()),
    "pull-request": (("repo", "base", "head", "title", "body"), ("draft",)),
    "pull-request-edit": (("repo", "number", "title", "body"), ()),
    "linear-comment": (("issue", "issue_title", "body", "account"), ()),
    "slack-message": (("channel", "channel_name", "text", "account"), ("thread_ts",)),
    # HOW one point is built, written by the builder; no code edit and no data write before the user approves it
    "approach": (("plan_version", "point", "rows", "steps", "files", "commands", "systems", "constants", "data_changed", "data_deleted",
                  "undo", "check", "effort", "blast_radius", "untouched"), ("test_data",)),
    # what a check found that the approved approach does not name (deviation.py); Approve keeps it, Reject keeps the pause
    "deviation": (("check", "items"), ("approach",)),
    # one exact text that breaks a rule of the user's notepads (rules.py), let through because the user says it is a false alarm
    "waiver": (("rule", "repo", "path", "text", "why"), ()),
    # a lint rule the user said in chat, drafted for Lint rules.json (rules.py): the user's words, its scope, and per language the linter's rule
    "lint-rule": (("words", "scope", "enforce"), ()),
    # move the task to a stage (stages.py, docs/STAGES.md), marking any stage it passes over not needed; why is kept
    "stage": (("from", "to", "why"), ("not_needed",)),
    # saved secrets a session may load for these programs (use_secret); the command is the one that first asked
    "secret-use": (("secrets", "programs", "command"), ()),
}
APPROACH_LISTS = {"commands": ("cmd", "where", "effect", "count"), "systems": ("name", "shared_with", "access"), "constants": ("name", "old", "new")}
NEVER_ALWAYS = ("approach", "deviation", "waiver", "lint-rule", "stage", "secret-use")  # the user's own click every time: "Approve always" never answers these
TOP = ("type", "kind", "title", "why", "scope", "what_will_happen", "what_else_changes", "after_approve_you_will_be_asked", "exact")
CAPS = {"title": 12, "why": 25}  # words
LISTS = {"what_will_happen": (1, 4), "what_else_changes": (0, 3), "after_approve_you_will_be_asked": (0, 3)}
NEEDS_CONFIRM = ("push", "pull-request", "pull-request-edit", "linear-comment", "slack-message")  # these leave the machine: the window asks once more
PROTECTED = ("card-answers.jsonl", "card-used.jsonl", "plan-approvals.jsonl", "permission-answers.jsonl", "stage.json", "comments.jsonl", ".comments.lock")


def card_hash(exact):
    """The fingerprint of what will be done, word for word: one changed character gives another fingerprint."""
    return hashlib.sha256(json.dumps(exact, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()).hexdigest()


def rows(path):
    try:
        return [json.loads(l) for l in Path(path).read_text().splitlines() if l.strip()]
    except (OSError, ValueError):
        return []


def git(repo, *args):
    r = subprocess.run(["git", "-C", str(repo), *args], capture_output=True, text=True, timeout=20)
    return r.stdout.strip() if r.returncode == 0 else None


def gh(repo, *args, body=None):
    """A GitHub command run in the repository's folder (it names the GitHub repository); its output, or None."""
    try:
        r = subprocess.run(["gh", *args], cwd=str(repo), input=body, capture_output=True, text=True, timeout=60)
    except (OSError, subprocess.TimeoutExpired):
        return None
    return r.stdout.strip() if r.returncode == 0 else None


def problems(spec):
    """What is wrong with a card's form; [] when it may be shown."""
    if not isinstance(spec, dict):
        return ["A card is a JSON object."]
    p = [f"Unknown key '{k}': a card has only {', '.join(TOP)}." for k in spec if k not in TOP]
    if spec.get("type") != "approval":
        p.append('"type" must be "approval".')
    kind = spec.get("kind")
    if kind not in EXACT:
        return p + [f'"kind" must be one of: {", ".join(EXACT)}.']
    for key, cap in CAPS.items():
        v = spec.get(key)
        if not isinstance(v, str) or not v.strip():
            p.append(f'"{key}" is missing: one plain line.')
        elif len(v.split()) > cap:
            p.append(f'"{key}" is {len(v.split())} words; {cap} at most.')
    if spec.get("scope") not in ("main issue", "side work"):
        p.append('"scope" must be "main issue" or "side work".')
    for key, (low, high) in LISTS.items():
        v = spec.get(key, [])
        if not isinstance(v, list) or not all(isinstance(x, str) and x.strip() for x in v) or not low <= len(v) <= high:
            p.append(f'"{key}" must be a list of {low} to {high} plain lines' + (" (say what will happen, step by step)." if low else "."))
    exact = spec.get("exact")
    if not isinstance(exact, dict):
        return p + ['"exact" is missing: what will be done, word for word.']
    need, may = EXACT[kind]
    # an approach's empty list gets its own reason below
    p += [f'"exact" for a {kind} card needs "{k}".' for k in need if exact.get(k) in (None, "") or (exact.get(k) == [] and kind != "approach")]
    p += [f'Unknown key "exact.{k}" for a {kind} card.' for k in exact if k not in need + may]
    if kind in ACCOUNT and exact.get("account") != ACCOUNT[kind]:
        p.append(f'"exact.account" must be "{ACCOUNT[kind]}": it is posted as the user, never as a bot.')
    if kind == "commit" and not (isinstance(exact.get("files"), list) and all(isinstance(f, dict) and set(f) == {"path", "add", "del"} for f in exact.get("files") or [])):
        p.append('"exact.files" is a list of {"path", "add", "del"}: every file in the commit with its added and removed lines.')
    if kind == "pull-request" and not isinstance(exact.get("draft", False), bool):
        p.append('"exact.draft" is true or false.')
    if kind == "pull-request-edit" and not (isinstance(exact.get("number"), int) and not isinstance(exact.get("number"), bool) and exact["number"] > 0):
        p.append('"exact.number" is the pull request\'s number, as a whole number.')
    if kind in ("pull-request", "pull-request-edit") and not all(isinstance(exact.get(k), str) for k in ("title", "body")):
        p.append('"exact.title" and "exact.body" are text: the pull request\'s title and description, exactly.')
    if kind == "implement" and not (isinstance(exact.get("areas"), list) and all(
            isinstance(a, dict) and a.get("change") and set(a) <= {"change", "why", "also", "repo", "files"} for a in exact.get("areas") or [])):
        p.append('"exact.areas" is a list with one entry per change: {"change": what will be different, "why": why it is needed, '
                 '"also": what else it changes}; "repo" and "files" may say where. Only work still to do: nothing already done.')
    if kind == "waiver" and not (all(isinstance(exact.get(k), str) for k in EXACT["waiver"][0])
                                 and not Path(str(exact.get("path"))).is_absolute() and ".." not in Path(str(exact.get("path"))).parts):
        p.append('"exact" for a waiver is text: "rule" (its id), "repo", "path" (inside the repo, as api/a.py), "text" (the lines word for word), "why".')
    if kind == "lint-rule":
        import rules
        bad = rules.lint_problem(exact)
        if bad:
            p.append(f'"exact" for a lint rule: {bad}. Example: {{"words": "<the user\'s own words>", "scope": "react", "enforce": {{"javascript": '
                     f'{{"linter": "eslint", "plugin": "eslint-plugin-react-hooks", "rule": "react-hooks/exhaustive-deps"}}}}}}.')
    if kind == "stage" and not (whole(exact.get("from")) and whole(exact.get("to")) and isinstance(exact.get("why"), str) and exact["why"].strip()
                                and isinstance(exact.get("not_needed", []), list) and all(whole(n) for n in exact.get("not_needed", []))):
        p.append('"exact" for a stage card: "from" (the stage the task is at now), "to" (the stage number), "why" (the reason, in words), '
                 'and "not_needed" (stage numbers it passes over, if any).')
    if kind == "secret-use" and not all(isinstance(exact.get(k), list) and all(isinstance(x, str) and x for x in exact[k]) for k in ("secrets", "programs")):
        p.append('"exact.secrets" and "exact.programs" are lists of names.')
    return p + (approach_problems(exact) if kind == "approach" else [])


def whole(v, low=1):
    return isinstance(v, int) and not isinstance(v, bool) and v >= low


def file_steps(f):
    """The step numbers a file of an approach belongs to: "step" is one number or a list of them."""
    s = f.get("step")
    return s if isinstance(s, list) else [s]


def approach_problems(e):
    """The field rules of an approach card: every part says what will really be done, and nothing is left empty."""
    p, listed = [], lambda k: e.get(k) if isinstance(e.get(k), list) else []
    none = lambda v: v in ("none", ["none"])
    filled = lambda d, keys: isinstance(d, dict) and all(d.get(k) not in (None, "", []) for k in keys)
    if not whole(e.get("plan_version")) or not whole(e.get("point")):
        p.append('"exact.plan_version" and "exact.point" are whole numbers: the agreed plan version and the point.')
    if not listed("rows") or not all(whole(r) for r in e["rows"]):
        p.append('"exact.rows" lists the plan rows this approach covers, as numbers.')
    steps = listed("steps")
    numbers = [s.get("step") for s in steps if isinstance(s, dict)]
    if not steps or not all(filled(s, ("what", "how")) and whole(s.get("step")) for s in steps) or len(set(numbers)) != len(steps):
        p.append('"exact.steps" is a list of {"step": its number, "what", "how"} in build order, at least one, each number once.')
    files = listed("files")
    if not files or not all(filled(f, ("repo", "path", "why")) and f.get("change") in ("edit", "new", "delete") for f in files):
        p.append('"exact.files" is a list of {"repo", "path", "change": "edit", "new" or "delete", "why", "step"}: every file the build touches.')
    elif not all(file_steps(f) and all(s in numbers for s in file_steps(f)) for f in files):
        p.append('Each of "exact.files" names its "step": the number of the step that changes it (a list when several do). The user can approve or '
                 'reject each step, and a file opens only when every step that names it is approved.')
    elif any(Path(str(f["path"])).is_absolute() or ".." in Path(str(f["path"])).parts for f in files):
        p.append('"exact.files": a "path" is inside its "repo", written from there (api/a.ts), with no "..".')
    for k, keys in APPROACH_LISTS.items():
        v = e.get(k)
        if not none(v) and not (isinstance(v, list) and v and all(filled(x, keys) for x in v)):
            p.append(f'"exact.{k}" is a list of {{{", ".join(keys)}}}, or the word "none".')
    for c in listed("commands"):
        if isinstance(c, dict) and (c.get("effect") not in ("write", "delete", "migrate", "start") or not whole(c.get("count"))):
            p.append(f'"exact.commands": "{c.get("cmd")}" needs "effect" (write, delete, migrate or start) and "count" (how many times it runs, a whole number).')
    for k in ("data_changed", "data_deleted"):
        v = e.get(k)
        if v in (None, [], ""):
            p.append(f'"exact.{k}" is empty: write "none" when nothing changes, so the user sees it was thought of.')
        elif not none(v) and not (isinstance(v, list) and all(isinstance(x, str) and x.strip() for x in v)):
            p.append(f'"exact.{k}" is a list of plain lines with counts ("30 runs go from running to failed"), or "none".')
    if e.get("test_data", "keep") not in ("keep", "delete"):
        p.append('"exact.test_data" is "keep" (the default) or "delete".')
    elif e.get("test_data") == "delete" and not any("test" in x.lower() for x in listed("data_deleted") if isinstance(x, str)):
        p.append('"exact.test_data" is "delete": say in "data_deleted", on its own line, which test data is deleted and how much.')
    if e.get("undo") in (None, "", []):
        p.append('"exact.undo" says how each file group and each command is undone, or "cannot be undone".')
    checks = listed("check")
    if len(checks) < max(1, len(steps)) or not all(filled(c, ("case", "input", "expected")) for c in checks):
        p.append('"exact.check" says how the code will be confirmed: at least one {"case", "input", "expected"} per step.')
    p += [f'"exact.{k}" is missing: one plain line.' for k in ("effort", "blast_radius", "untouched") if not str(e.get(k) or "").strip()]
    return p


def plan_version(g):
    """The plan's current version (0: none yet)."""
    plan = read_plan(g / "plan.md")
    return plan["version"] if plan else 0


def work(g):
    """The task's working folder (the code), resolved; None when the group names none."""
    cwd = (load(g / "group.json", {}).get("cwd") or {}).get("coordinator")
    return Path(cwd).resolve() if cwd else None


def repo_path(g, repo):
    """A repository an approach names: a folder inside the working folder, or a full path."""
    return str(Path(work(g) or "/", str(repo)).resolve())


def load(path, default=None):
    try:
        return json.loads(Path(path).read_text())
    except (OSError, ValueError):
        return default


def folders(g):
    """The folders a card may act in: the group's working folder and the repositories one level down."""
    cwd = (json.loads((g / "group.json").read_text()).get("cwd") or {}).get("coordinator")
    if not cwd or not Path(cwd).is_dir():
        return []
    inside = [p for p in Path(cwd).iterdir() if (p / ".git").exists()]
    return [str(Path(cwd).resolve())] + [str(p.resolve()) for p in inside]


def facts(spec, g):
    """Does the real state still match what the card says will be done? [] when it does."""
    kind, e = spec["kind"], spec["exact"]
    if kind in ("implement", "approach"):
        current = plan_version(g)
        bad = [] if e["plan_version"] == current else [f"The plan is at version {current}; this card names version {e['plan_version']}."]
        return bad + (approach_facts(e, g) if kind == "approach" else [])
    if kind == "stage":
        import stages
        return stages.problems(stages.load(g), e["from"], e["to"], e["why"], list(e.get("not_needed") or []), g)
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
        return [] if git(e["repo"], "ls-remote", "--exit-code", "--heads", "origin", e["head"]) is not None else [f"The branch {e['head']} is not on origin: push it first (its own card), then write this card."]
    if kind == "pull-request-edit":
        state = gh(e["repo"], "pr", "view", str(e["number"]), "--json", "state", "-q", ".state")
        return [] if state == "OPEN" else [f"Pull request {e['number']} is not open in this repository ({(state or 'not found').lower()})."]
    if kind == "linear-comment":
        team = json.loads((g / "group.json").read_text()).get("team")
        key = str(e["issue"]).upper()
        if not team:
            return ["This task's id is not an issue key (like pla-123), so it names no Linear team and posts no Linear comments."]
        return [] if re.fullmatch(rf"{re.escape(team)}-\d+", key) else [f"{key} is not a {team} issue; this task may comment only on {team} issues."]
    return []


def approach_facts(e, g):
    """An approach names plan rows the plan has, and files of the task's own repositories as they are: a file to edit
    or delete is there, a new one is not in the repository yet (one made under an earlier version of the card may be)."""
    plan = read_plan(g / "plan.md")
    n = len(plan_parts(plan["body"])[1]) if plan else 0
    bad = [f"Plan row {r} does not exist: the plan has {n} rows." for r in e["rows"] if not 1 <= r <= n]
    for f in e["files"]:
        repo = repo_path(g, f["repo"])
        if repo not in folders(g):
            bad.append(f"{f['repo']} is not this task's folder or a repository in it.")
            continue
        tracked = git(repo, "ls-files", "--error-unmatch", "--", f["path"]) is not None
        if f["change"] in ("edit", "delete") and not (tracked or Path(repo, f["path"]).exists()):
            bad.append(f"{f['path']} is not in {f['repo']}: an edit or a delete names a file that is there (a file to make is change \"new\").")
        if f["change"] == "new" and tracked:
            bad.append(f"{f['path']} is already in {f['repo']}: change it with \"edit\".")
    return bad


def plan_spec(g):
    """The approval card for the current plan version, built from the plan itself (plan.md, as group.sh plan wrote it)."""
    head, _, body = (g / "plan.md").read_text().partition("\n---\n")
    version = next(int(l.split(": ", 1)[1]) for l in head.splitlines() if l.startswith("version: "))
    line = lambda label: next((l.split(":**", 1)[1].strip() for l in body.splitlines() if l.startswith(f"**{label}:**")), "")
    table = [[c.strip() for c in l.strip().strip("|").split("|")] for l in body.splitlines() if l.strip().startswith("|")]
    changes = [r for r in table[1:] if not set("".join(r)) <= set("-: ")]
    touches = {int(m[1]): m[2].strip() for m in re.finditer(r"^(\d+)\..*?Touches:\s*(.+)$", body, re.M)}
    folder = (json.loads((g / "group.json").read_text()).get("cwd") or {}).get("coordinator", "")
    cap = lambda text, n: " ".join(text.split()[:n])
    many = f"{len(changes)} change{'s' if len(changes) != 1 else ''}"
    area = lambda i, r: {"change": r[0], **({"why": r[1]} if len(r) > 1 and r[1] else {}),
                         **({"also": r[2]} if len(r) > 2 and r[2] and r[2].strip(". ").lower() not in ("none", "nothing", "no") else {}),
                         **({"files": [touches[i]]} if i in touches else {})}
    return {"type": "approval", "kind": "implement", "title": f"Start work on plan version {version}: {many}",
            "why": cap(line("What I understood"), 25) or "Nothing is built before you approve the plan",
            "scope": "side work" if line("Main issue or side work").lower().startswith("side") else "main issue",
            "what_will_happen": [f"The {many} in the table below {'are' if len(changes) != 1 else 'is'} made, on this machine only",
                                 "Nothing is committed, pushed or posted: each of those asks you again"],
            "what_else_changes": [cap(line("Side effects"), 30)] if line("Side effects") else [],
            "after_approve_you_will_be_asked": ["Commit the changes, once they are built and tested"],
            "exact": {"plan_version": version, "areas": [area(i, r) for i, r in enumerate(changes, 1)]}}


def versions(g):
    """{card id: [its versions, oldest first]} from the cards folder; a file that is not a valid card is marked."""
    out = {}
    for f in sorted((g / "cards").glob("c*.v*.json")) if (g / "cards").is_dir() else []:
        m = re.fullmatch(r"(c\d+)\.v(\d+)\.json", f.name)
        if not m:
            continue
        try:
            card = json.loads(f.read_text())
            spec = {k: card[k] for k in TOP if k in card}
            bad = problems(spec) or ([] if card.get("hash") == card_hash(card["exact"]) and card.get("id") == m[1] and card.get("version") == int(m[2]) else ["changed after it was issued"])
        except (OSError, ValueError, KeyError, TypeError):
            card, bad = {"id": m[1], "version": int(m[2])}, ["not readable"]
        out.setdefault(m[1], []).append({**card, "id": m[1], "version": int(m[2]), "invalid": bool(bad)})
    return {k: sorted(v, key=lambda c: c["version"]) for k, v in sorted(out.items(), key=lambda kv: int(kv[0][1:]))}


def listing(g):
    """Every card version with where it stands: waiting, approved, used, change, rejected, replaced or invalid."""
    answers = {(a.get("id"), a.get("version")): a for a in rows(g / "card-answers.jsonl")}
    used = set()
    for u in rows(g / "card-used.jsonl"):  # a post that failed gives its approval back (release)
        (used.discard if u.get("released_at") else used.add)((u.get("id"), u.get("version")))
    out = []
    for cid, vs in versions(g).items():
        for card in vs:
            key, a = (cid, card["version"]), answers.get((cid, card["version"]))
            ok = a and a.get("hash") == card.get("hash") and not (a.get("by") == "always" and card.get("kind") in NEVER_ALWAYS)
            state = ("invalid" if card["invalid"] else "used" if ok and a["choice"] == "approve" and key in used
                     else {"approve": "approved", "change": "change", "reject": "rejected"}[a["choice"]] if ok
                     else "replaced" if card is not vs[-1] else "waiting")
            out.append({**card, "state": state, "answered_at": a.get("at") if ok else None, "newest": card is vs[-1],
                        "confirm": card.get("kind") in NEEDS_CONFIRM,
                        # approved by the window itself, because the user had chosen "Approve always" for this kind (vibe mode)
                        "auto": bool(ok and a.get("by") == "always"),
                        **({"step_states": step_states(card, a if ok else None, state)} if card.get("kind") == "approach" and not card["invalid"] else {}),
                        **({"rule_notes": load(notes)} if (notes := g / "cards" / f"{cid}.v{card['version']}.rules.json").exists() else {})})
    return out


def step_states(card, answer, state):
    """{step number: approved, rejected or waiting} of an approach card. Approving the card approves every step its
    answer does not decide one by one ("steps": {"<n>": "approve" or "reject"}); anything else leaves that step waiting.
    A card not approved approves no step."""
    picks = answer.get("steps") if answer and isinstance(answer.get("steps"), dict) else {}
    out = {}
    for s in card["exact"]["steps"]:
        if state not in ("approved", "used"):
            out[s["step"]] = "rejected" if state == "rejected" else "waiting"
        else:
            out[s["step"]] = {"approve": "approved", "reject": "rejected"}.get(picks.get(str(s["step"]), "approve"), "waiting")
    return out


def approaches(g):
    """The approach cards building follows: per card, its newest version the user approved and `do` acted on, for the
    current plan version. A newer version waiting for the user leaves the one before it in force."""
    current, out = plan_version(g), {}
    for c in listing(g):  # a card's versions come oldest first
        if c.get("kind") == "approach" and c["state"] == "used" and c["exact"].get("plan_version") == current:
            out[c["id"]] = c
    return list(out.values())


def allowed(g):
    """{(repository, path): change} the builder may write: the files of the approved steps of the approach cards building
    follows (a file any rejected or undecided step names stays closed), and the deviations the user kept."""
    out = {}
    for c in approaches(g):
        for f in c["exact"]["files"]:
            if all(c["step_states"].get(s) == "approved" for s in file_steps(f)):
                out[(repo_path(g, f["repo"]), f["path"])] = f["change"]
    extra = load(g / "approach" / "extra.json", [])
    out.update({(i["repo"], i["path"]): None for i in extra if isinstance(i, dict) and i.get("kind") != "rule" and i.get("repo") and i.get("path")})
    return out  # a kept rule item or a waiver lets its text through the rules, never opens its file


def mark_used(g, card, call=None):
    with open(g / "card-used.jsonl", "a") as fh:
        fh.write(json.dumps({"id": card["id"], "version": card["version"], "used_at": now(), **({"call": call} if call else {})}) + "\n")


def new(g, spec, replaces=None, title=None):
    """Issue a card. title: the Linear issue's title as Linear has it, when it could be looked up."""
    # A post goes only where the task's preset connects it: no Linear connection, no Linear card (settings.py parts).
    need = {"linear-comment": ("task_platform", "linear", "Linear"), "slack-message": ("messages", "slack", "Slack")}.get(spec.get("kind")) if isinstance(spec, dict) else None
    try:
        off = need and SET.parts(g)["connections"][need[0]] != need[1]
    except SET.Wrong as e:
        return {"problems": [f"This task's preset cannot be used: {e}"]}
    if off:
        return {"problems": [f"This task's preset has no {need[2]} connection, so a {spec['kind']} card cannot be asked for here: tell the user in a note."]}
    import rules  # it imports this module, so it is loaded only here
    bad = problems(spec) or facts(spec, g) or rules.plan_problems(spec)  # plan rules judge a card once, as it is issued
    if bad:
        return {"problems": bad}
    # The name a card shows beside the id the guard matches on: taken from Linear, or marked as the session's own word.
    names = {"linear-comment": {"issue_title": "from Linear" if title else "not checked"}, "slack-message": {"channel_name": "not checked"}}.get(spec["kind"])
    if title:
        spec = {**spec, "exact": {**spec["exact"], "issue_title": title}}
    if SET.for_task(g)["permissions"].get(spec["kind"]) == "deny":
        return {"problems": [f"This task's permissions deny every {spec['kind']} card (the user's settings). It cannot be asked for here: tell the user in a note."]}
    all_cards = versions(g)
    if replaces:
        if replaces not in all_cards:
            return {"problems": [f"There is no card {replaces} to replace."]}
        cid, version = replaces, all_cards[replaces][-1]["version"] + 1
    else:
        open_same = [c for c in listing(g) if c["state"] == "waiting" and c.get("kind") == spec["kind"]]
        if open_same:
            return {"problems": [f"Card {open_same[0]['id']} ({spec['kind']}) still waits for the user. Change it with --replaces {open_same[0]['id']}, or wait for the answer."]}
        cid, version = f"c{max([int(k[1:]) for k in all_cards] or [0]) + 1}", 1
    card = {**spec, "id": cid, "version": version, "hash": card_hash(spec["exact"]), "at": now(), **({"names": names} if names else {})}
    (g / "cards").mkdir(exist_ok=True)
    (g / "cards" / f"{cid}.v{version}.json").write_text(json.dumps(card, indent=1, ensure_ascii=False) + "\n")
    return {"id": cid, "version": version, "hash": card["hash"], "kind": spec["kind"], "title": spec["title"]}


def do(g, cid):
    """Run an approved card's action, once. Returns (ok, what happened)."""
    card = next((c for c in listing(g) if c["id"] == cid and c["newest"]), None)
    if card is None:
        return False, f"There is no card {cid}."
    if card["state"] != "approved":
        rejected = (f"The user rejected deviation card {cid}: the builder changes nothing else until it is put back. Send the builder `FIX Point <n> — put back what deviation card {cid} "
                    "lists`; while the card stands rejected it may change only those files. When its turn ends the check runs again: a clean "
                    "check ends the pause, and anything left goes to the user as a new deviation card." if card.get("kind") == "deviation"
                    else f"The user rejected card {cid}.")
        return False, {"waiting": f"Card {cid} still waits for the user's answer.", "used": f"Card {cid} was already acted on: each approval runs once.",
                       "change": f"The user asked for a change to card {cid}: write the new version (--replaces {cid}).",
                       "rejected": rejected, "invalid": f"Card {cid} is not a valid card."}[card["state"]]
    bad = facts(card, g)
    if bad:
        return False, " ".join(bad) + " Nothing was done; the approval stands only for what the card shows."
    kind, e = card["kind"], card["exact"]
    if kind == "commit":
        r = subprocess.run(["git", "-C", e["repo"], "commit", "-F", "-"], input=e["message"], capture_output=True, text=True)
        if r.returncode != 0:
            return False, f"git commit failed: {(r.stderr or r.stdout).strip()[:300]}"
        if git(e["repo"], "rev-parse", "HEAD^{tree}") != e["tree"]:  # a hook of the repository staged something more while committing
            git(e["repo"], *(("reset", "--soft", "HEAD~1") if git(e["repo"], "rev-parse", "--verify", "-q", "HEAD~1") else ("update-ref", "-d", "HEAD")))
            return False, ("A hook of the repository changed the files while committing, so the commit held more than the card showed. It was taken back: "
                           f"nothing is committed, and what the hook changed is still staged. Write a new card for what is staged now (--replaces {cid}).")
        done = f"committed {git(e['repo'], 'rev-parse', 'HEAD')} on {e['branch']}"
    elif kind == "push":
        r = subprocess.run(["git", "-C", e["repo"], "push", e["remote"], f"{e['commit']}:refs/heads/{e['branch']}"], capture_output=True, text=True)
        if r.returncode != 0:
            return False, f"git push failed: {(r.stderr or r.stdout).strip()[:300]}"
        done = f"pushed {e['commit'][:10]} to {e['remote']}/{e['branch']}"
    elif kind in ("pull-request", "pull-request-edit"):  # the title and description go word for word; the description through stdin
        args = (["pr", "create", f"--base={e['base']}", f"--head={e['head']}"] + (["--draft"] if e.get("draft") else []) if kind == "pull-request"
                else ["pr", "edit", str(e["number"])]) + [f"--title={e['title']}", "--body-file=-"]
        try:
            r = subprocess.run(["gh", *args], cwd=e["repo"], input=e["body"], capture_output=True, text=True, timeout=120)
        except (OSError, subprocess.TimeoutExpired) as x:
            return False, f"gh pr {args[1]} could not run: {x}"
        if r.returncode != 0:
            return False, f"gh pr {args[1]} failed: {(r.stderr or r.stdout).strip()[:300]}"
        url = r.stdout.strip().splitlines()[-1] if r.stdout.strip() else ""
        done = (f"opened the pull request {e['head']} → {e['base']}" if kind == "pull-request" else f"changed the title and description of pull request {e['number']}") + (f": {url}" if url else "")
    elif kind == "implement":  # the WHAT is agreed; a point is built only once its approach card (the HOW) is approved
        done = (f"plan version {e['plan_version']} is agreed: the builder writes each point's approach card next (PLAN Point <n>), and no code "
                "changes before the user approves that card")
    elif kind == "approach":
        import deviation  # it imports this module, so it is loaded only here
        if not (g / "approach" / f"{cid}.base.json").exists():  # a later version of the card keeps the first starting point
            try:
                deviation.baseline(g, cid)
            except (OSError, RuntimeError, subprocess.SubprocessError) as x:
                return False, f"The starting point of the code could not be saved ({x}); nothing was done."
        shut = [str(n) for n, s in card["step_states"].items() if s != "approved"]
        done = (f"building may start on point {e['point']}: only what approach card {cid} version {card['version']} names"
                + (f". Step {', '.join(shut)} is not approved, so the files only it names stay closed until a new version of the card is "
                   f"approved (--replaces {cid})" if shut else ""))
    elif kind == "deviation":
        import deviation
        deviation.keep(g, cid)
        done = f"the user kept what deviation card {cid} lists: it counts as approved now, and the pause is over"
    elif kind == "waiver":
        import deviation
        extra = g / "approach" / "extra.json"
        deviation.save(extra, load(extra, []) + [{"kind": "rule", "rule": e["rule"], "repo": repo_path(g, e["repo"]), "path": e["path"],
                                                  "text": e["text"], "why": e["why"], "card": cid}])
        done = f"the user waived rule {e['rule']} for exactly these lines of {e['path']}: the same text passes the guard and the checks from now on"
    elif kind == "lint-rule":
        import rules
        rid = rules.add_lint_rule(e, f"card {cid} version {card['version']}, {now()}")
        where = "every repository" if e["scope"] == "global" else f"every repository that uses {e['scope']}"
        done = f"lint rule {rid} \"{e['words']}\" is saved in {rules.LINT_FILE}: edits in {where} are checked against it from now on"
    elif kind == "stage":
        import stages
        moved, done = stages.move(g, e["from"], e["to"], e["why"], cid, e.get("not_needed") or [])
        if not moved:
            return False, done + " Nothing was done."
    else:  # the post itself is the session's own tool call; the hook lets exactly this text through, once
        return True, f"Card {cid} is approved. Post it now with the {'Linear comment' if kind == 'linear-comment' else 'Slack message'} tool, with exactly the card's text; the guard lets that through once."
    mark_used(g, card)
    with open(g / "decisions.md", "a") as fh:
        fh.write(f"- {now()} [coordinator] card {cid} version {card['version']} ({kind}) done: {done}\n")
    return True, done


# ---- permission cards: a session's own permission prompt, answered in the window ----------------------------------
# Claude Code's PermissionRequest hook runs when a session is about to ask the user for a tool. The hook saves what it
# asks (permissions/<id>.json), and the window shows it as a card in the chat with Allow and Deny. The hook waits for
# that click a short while; with no click it says nothing and the session's own prompt in its terminal decides.
PERMISSION_WAIT = 45  # seconds; group.sh gives the hook this much and a little more
PERMISSION_STATES = ("waiting", "allowed", "denied", "timeout")


def permission_what(tool, ti):
    """What a tool call wants, in the words it was given: a command, a file, an address; else its input as JSON."""
    ti = ti if isinstance(ti, dict) else {}
    for k in ("command", "file_path", "notebook_path", "url", "path", "pattern", "query"):
        if ti.get(k):
            return str(ti[k])[:4000]
    return json.dumps(ti, ensure_ascii=False)[:4000]


def permission_ask(g, role, payload, wait=PERMISSION_WAIT, poll=0.5):
    """Save the prompt as a card, then wait for the window's answer: "allow", "deny", or None after `wait` seconds."""
    import time
    tool = str(payload.get("tool_name") or "a tool")
    ti = payload.get("tool_input") if isinstance(payload.get("tool_input"), dict) else {}
    pid = f"p{time.time_ns() // 1_000_000}-{re.sub(r'[^a-z0-9-]', '', role.lower())[:20] or 'session'}"
    (g / "permissions").mkdir(exist_ok=True)
    (g / "permissions" / f"{pid}.json").write_text(json.dumps({
        "id": pid, "role": role, "tool": tool, "what": permission_what(tool, ti), "description": str(ti.get("description") or "")[:300],
        "at": now(), "wait": wait}, ensure_ascii=False) + "\n")
    end = time.monotonic() + wait
    while time.monotonic() < end:
        a = next((x for x in rows(g / "permission-answers.jsonl") if x.get("id") == pid and x.get("choice") in ("allow", "deny")), None)
        if a:
            return a["choice"]
        time.sleep(poll)
    with open(g / "permission-answers.jsonl", "a") as fh:  # the window shows it as timed out; the terminal decides now
        fh.write(json.dumps({"id": pid, "choice": "timeout", "at": now()}) + "\n")
    return None


def permission_cards(g):
    """Every permission card with where it stands: waiting, allowed, denied or timeout (no click in time, or its hook gone)."""
    answers = {}
    for a in rows(g / "permission-answers.jsonl"):
        answers.setdefault(a.get("id"), a)  # the first answer counts: a click after the timeout changes nothing
    out = []
    for f in sorted((g / "permissions").glob("p*.json")) if (g / "permissions").is_dir() else []:
        try:
            p = json.loads(f.read_text())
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
        out.append({k: p.get(k) for k in ("id", "role", "tool", "what", "description", "at")} | {"state": state, "answered_at": a.get("at") if a else None})
    return sorted(out, key=lambda p: str(p["at"]))


def permission_output(choice):
    """The hook's answer to Claude Code (hooks reference: PermissionRequest, hookSpecificOutput.decision)."""
    decision = {"behavior": "allow"} if choice == "allow" else {"behavior": "deny", "message": "The user denied this in the ai_sloth window."}
    return {"hookSpecificOutput": {"hookEventName": "PermissionRequest", "decision": decision}}


# ---- the PreToolUse hook ----------------------------------------------------------------------------------------
# The guard reads a shell command the way the shell would split it, then judges each command in it by the KIND of
# thing it does, never by a list of commands seen before: what it cannot place is refused with the reason.
WORDS_FIRST = {"if", "then", "else", "elif", "do", "while", "until", "!", "{", "time"}  # shell grammar before a command's name


def commands(text, nested=False):
    """Every command in a shell text, in order: its words ("w"), the files it writes to and reads from by a
    redirection ("out", "in"), whether its output is piped on ("pipe"), and whether it sits inside a substitution, a
    subshell or a quoted part ("nested"). A quoted part that holds a space is read as a command too, so
    bash -c "...", xargs sh -c '...' and "$(...)" are judged like the command they run."""
    text = quoted_globs(re.sub(r"`([^`]*)`", r" $( \1 ) ", text.replace("\\\n", " ")).replace("`", " ; "))
    try:
        lex = shlex.shlex(text.replace("\n", " ; "), posix=True, punctuation_chars=";&|()<>")
        lex.whitespace_split, lex.commenters = True, ""
        tokens = list(lex)
    except ValueError:  # shortcut: a quote that never closes: split on spaces with no quoting, which reads more text as commands, never less
        tokens = re.findall(r"[;&|()<>]+|[^\s;&|()<>]+", text)
    out, depth, redirect = [], 0, None
    cur = {"w": [], "g": [], "out": [], "in": [], "pipe": False, "nested": nested}
    for t in tokens + [";"]:
        masked, t = t, t.translate(UNMASK)
        if redirect:
            if redirect == "<<<":  # a here-document's end word is no file; a here-string's text is judged like any word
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
    """The text with each wildcard the shell leaves alone (quoted or after a backslash) swapped for a stand-in, so the
    words' "g" copy tells a search pattern ('[a-z]*') from a file wildcard."""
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
    """(the command's own name without its folder, the words after it), past shell grammar and VAR=value settings."""
    for i, w in enumerate(words):
        if w not in WORDS_FIRST and not re.fullmatch(r"[A-Za-z_]\w*=.*", w):
            return os.path.basename(w), words[i + 1:]
    return "", []


def flags(args, letters, *long):
    """Does a command carry one of these options: a long one by name, a short one alone or in a group (-df)?"""
    return any(a.split("=")[0] in long or (re.fullmatch(r"-[A-Za-z]+", a) and set(a[1:]) & set(letters)) for a in args)


# git: what only reads, and what changes only the working files and the staging area. Everything else can create a
# commit, move a branch or change a remote, so it is refused: an unknown sub-command and an alias among them.
GIT_READS = set("status log diff show blame annotate grep ls-files ls-tree ls-remote rev-parse rev-list describe cat-file shortlog "
                "merge-base name-rev for-each-ref show-ref show-branch diff-tree diff-index diff-files whatchanged count-objects "
                "fsck help version var check-ignore check-attr write-tree range-diff cherry verify-commit verify-tag fetch".split())
GIT_LOCAL = set("add rm mv restore stash clean apply init clone config bisect submodule worktree".split())
GIT_ACTS = set("commit push merge pull rebase revert cherry-pick am commit-tree update-ref reset branch tag checkout switch remote reflog fetch "
               "filter-branch replace notes send-pack symbolic-ref fast-import subtree".split())  # known to act: enough to tell a command from prose
GIT_TAKES_VALUE = ("-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path", "--config-env")


def git_sub(args):
    """(a git command's sub-command, the words after it), from the words after `git`."""
    i = 0
    while i < len(args) and args[i].startswith("-"):
        i += 2 if args[i] in GIT_TAKES_VALUE else 1
    return (args[i], args[i + 1:]) if i < len(args) else ("", [])


ONE_BRANCH = "one branch"  # git_acts' answer for a command that makes or changes to another branch
GIT_REWRITES = {"cherry-pick", "rebase"}  # the user allows these on the task's own branch; merge is refused, rebase instead


def git_acts(args, cwd=None):
    """What a git command (the words after `git`) does beyond reading, local file changes, cherry-pick and rebase: its
    sub-command when it can create a commit, move a branch or change a remote; ONE_BRANCH when it makes or changes to
    another branch (a task keeps one); None when it does neither. cwd tells a file (git checkout a.ts) from a branch."""
    sub, rest = git_sub(args)
    if not sub:
        return None
    named = [a for a in (rest[:rest.index("--")] if "--" in rest else rest) if not a.startswith("-")]
    if sub == "fetch":  # a refspec with a colon (main:main) moves a local branch
        return sub if any(":" in a and "://" not in a and "@" not in a for a in named) else None
    if sub == "worktree":  # a new working folder checks out, or makes, another branch
        return ONE_BRANCH if named[:1] == ["add"] else None
    if sub == "stash":
        return ONE_BRANCH if named[:1] == ["branch"] else None
    if sub in GIT_READS or sub in GIT_LOCAL or sub in GIT_REWRITES:
        return None
    if sub == "pull":  # reading the remote and rebasing on it is allowed; a pull that merges is not
        return None if flags(rest, "r", "--rebase") else sub
    if sub == "branch":  # listing passes; deleting, renaming, copying or forcing moves a branch; a name alone makes one
        if flags(rest, "dDfmMcC", "--delete", "--force", "--move", "--copy"):
            return sub
        listing = flags(rest, "lar", "--list", "--all", "--remotes", "--contains", "--no-contains", "--merged", "--no-merged", "--points-at")
        return ONE_BRANCH if named and not listing else None
    if sub == "tag":
        return sub if flags(rest, "df", "--delete", "--force") else None
    if sub == "switch":
        return ONE_BRANCH if named or flags(rest, "cCd", "--create", "--force-create", "--detach", "--orphan") or "-" in rest else None
    if sub == "checkout":  # putting files back passes (checkout -- a.ts, checkout HEAD~1 a.ts); changing branch does not
        if flags(rest, "bBC", "--force-create", "--orphan", "--detach") or "-" in rest:
            return ONE_BRANCH
        files = "--" in rest or any(Path(cwd or ".", a).exists() for a in named)
        return ONE_BRANCH if named and not files else None
    if sub == "reset":  # unstaging and dropping local changes pass; a reset to another commit moves the branch
        return None if not named or named[0] in ("HEAD", "@") else sub
    if sub in ("remote", "reflog"):
        return None if not named or named[0] in ("show", "get-url", "exists") else sub
    return sub


GH_READS = {"view", "list", "status", "diff", "checks", "watch"}
GH_GROUPS = set("pr issue release repo api run workflow gist secret variable label project auth cache codespace extension alias config ssh-key gpg-key org ruleset".split())


def gh_acts(args):
    """Does a GitHub command (the words after `gh`) do more than read? Reading is a short list of verbs (view, list,
    status, diff, checks, watch), any search, and `gh api` with GET and no body; everything else changes GitHub."""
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
    return method not in (None, "GET") or (fields and method != "GET")  # gh sends POST by itself when fields are given


# A request to Agent Smith passes only when every part of it asks to find, read or explain. Each sentence is cut at
# "and", "or", "but", "then" and commas, and each part is one of: a ban ("Post nothing", "do not create anything"), a
# reading request (it opens with a reading verb, after "please" or "can you"), a question (a question word opens it),
# or a statement (it opens with "the", "it", "we", a name ...). Anything else that has the shape of an order is
# refused: an action verb in front, any other verb after a request word ("please", "I need you to"), or any unknown
# word followed by an object ("Move ABC-12", "Tell the #dev channel"). The same word as a name is not an order ("the
# run start times", "the update log line"): questions about runs and updates were refused by a bare word list
# (measured 19 Nov: 4 of 6 read-only questions). Pasted text in quotes or fences is not judged.
READING = set("find read explain check look show list search get fetch summarize summarise describe compare trace locate identify confirm verify see "
              "count quote dig investigate analyze analyse review inspect determine figure answer".split())
ACTING = set("post comment send create update delete remove merge run rerun reply publish write start stop restart trigger edit change close reopen open "
             "assign unassign move add set mark tag label file submit approve reject deploy release revert cancel archive rename notify message ping email "
             "invite schedule execute launch kill fix apply push commit resolve link attach upload save react pin escalate make put raise bump enable "
             "disable turn switch share tell give".split())
QUESTION = set("what where why how which who whose whom when is are was were does did has have had can could would will should".split())
STATEMENT = set("the a an this that these those it its there here we they he she my our their his her i if when since because after before for in on at "
                "with from to as by about of only all any each every some no not both context note background so once while during between within "
                "without per via using".split())
OBJECT = set("a an the this that these those it them its my our your me us on to in into for with from up off out all any each every some one new".split())
REQUEST = re.compile(r"^\W*(?:(?:please|kindly|just|now|also|next|first|finally)\b|(?:can|could|would|will) you\b|go ahead and\b|i (?:need|want|would like|'d like) you to\b"
                     r"|you (?:should|must|need to|can|may)\b|(?:make|be) sure (?:to|you)\b|try to\b)\W*", re.I)


def orders(message):
    """The part of a request to Agent Smith that reads as an order to act; None when every part only asks to find, read or explain."""
    text = re.sub(r"```.*?```|`[^`\n]*`|\"[^\"\n]*\"|“[^”\n]*”|^(?:>| {4}|\t).*$", " ", str(message), flags=re.S | re.M)
    for sentence in re.split(r"(?<=[.!?;:])\s+|\n+", text):
        for n, part in enumerate(re.split(r",|\b(?:and|or|but|then)\b", sentence, flags=re.I)):
            asked = bool(REQUEST.match(part))
            while REQUEST.match(part):
                part = REQUEST.sub("", part, count=1)
            words = [w.rstrip(".") for w in re.findall(r"[#@]?[\w'’/.-]+", part)]
            first, second = (words + ["", ""])[0].lower(), (words + ["", ""])[1]
            if not first or not first[0].isalpha() or second.lower() in ("nothing", "no", "none") or first in ("don't", "dont", "never", "no", "without") \
                    or (first == "do" and (second.lower() == "not" or sentence.rstrip().endswith("?"))):
                continue  # nothing, a number or a path, a ban, a question
            if first in READING or (first in ("tell", "give") and second.lower() in ("me", "us")) or first in QUESTION or (first in STATEMENT and not asked):
                continue
            object_next = second.lower() in OBJECT or re.fullmatch(r"[A-Za-z]+-\d+|[#@]\w+", second)
            if asked or object_next or (first in ACTING and (not second or (n == 0 and not second[0].isdigit()))):
                return part.strip()
    return None


# An environment file under any usual name, as a path in a command or a tool's input: .env, .env.local, prod.env,
# env.yml, env.yaml, env.json. Not code that says process.env.NAME, and not a file that only lists the names
# (.env.example). A session may learn that such a file is there (ls, test -e, stat), and nothing more: values reach it
# only through the task's encrypted secrets. What counts is what a command could open, not the name it spells: a
# wildcard that reaches one, and a search of a folder that holds one, are refused like the name itself.
ENV_FILE = re.compile(r"""(?:^|[\s/'"=<>(:,])((?:\.env(?:\.[\w-]+)*|[\w-]+\.env|env\.(?:ya?ml|json|toml|ini)))(?=$|[\s'";|&)<>])""", re.I)
ENV_NAMES = (".env", ".env.local", "prod.env", "env.yml", "env.yaml", "env.json", "env.toml", "env.ini")
# The user's private files, closed the same way: anything inside a folder named credentials (at any depth), and a data
# or settings file named for a secret or a credential (client_secret.json, db-credentials.yml). Code named so
# (credentials.service.ts, SecretService.py), ai_sloth's own secrets.sh (use_secret runs it), a picture and a
# sample that only lists the names stay open. The window's rule is the same (desktop/filetree.py is_private).
DATA_EXT = r"(?:json|ya?ml|toml|ini|txt|conf|cfg|properties|xml|csv|env|key|pem|p12|pfx|jks|keystore|gpg|asc)"
CRED_DIR = re.compile(r"""(?:^|[\s/'"=<>(:,])(credentials/[^\s'";|&)<>]+)""", re.I)
SECRET_NAME = re.compile(rf"""(?:^|[\s/'"=<>(:,])([\w.-]*(?:secret|credential)[\w.-]*\.{DATA_EXT})(?=$|[\s'";|&)<>])""", re.I)
NOT_PRIVATE = re.compile(r"\.(?:example|sample|template)\b", re.I)
ENV_WHY = ("Environment files are not opened in this task, nor any file in a credentials folder or a data file named for a secret or a credential. "
           "Values reach a command only through the task's saved secrets, with the use_secret tool. "
           "You may check that the file is there (ls, test -e), nothing more.")
SEARCH_HOW = ("Search a folder that holds none, or say which files to search (grep --include='*.ts', rg -g '*.ts', the Grep tool's glob), "
              "or leave them out (grep --exclude='*.env*' --exclude='env.*', rg -g '!*.env*' -g '!env.*').")
GLOBBERS = {"git", "find", "rsync", "tar", "zip", "unzip", "7z", "rclone", "scp"}  # match file names with a quoted pattern themselves
FIND_ACTS = ("-delete","-exec", "-execdir", "-ok", "-okdir", "-fprint", "-fprintf", "-fls")
TEXT_FILTERS = {"grep", "wc", "head", "tail", "sort", "uniq", "cut", "sed", "awk", "tr", "less", "column", "nl"}  # read what is piped in, open no file of their own
TYPES = {"yaml": ["*.yml", "*.yaml"], "config": ["*.ini", "*.cfg", "*.conf", "*.toml"], "all": ["*"]}  # a search's file type, as file names


def env_file(text):
    """The environment file, or other private file (CRED_DIR, SECRET_NAME), this text names, or None."""
    text = str(text)
    return next((m[1] for m in ENV_FILE.finditer(text) if not re.search(r"\.(example|sample|template)\b", m[1], re.I)), None) \
        or next((m[1] for m in CRED_DIR.finditer(text)), None) \
        or next((m[1] for m in SECRET_NAME.finditer(text) if not NOT_PRIVATE.search(m[1])), None)


def braces(word):
    """A word with {a,b} written out, as the shell would."""
    m = re.search(r"\{([^{}]*,[^{}]*)\}", word)
    return [word] if not m else [x for alt in m[1].split(",") for x in braces(word[:m.start()] + alt + word[m.end():])]


def stands_for(word, cwd):
    """The files a word stands for: the path itself, or what its wildcards match now. None when that cannot be
    worked out here: a variable, a folder that is not known, a ** wildcard."""
    w = re.sub(r"^~(?=/|$)|\$\{HOME\}|\$HOME\b", str(Path.home()), word)
    if "$" in w or "**" in w or "\n" in w or len(w) > 1000 or (cwd is None and not w.startswith("/")):  # (a long text is no path)
        return None
    if not re.search(r"[*?]|\[.+\]", w):
        return [Path(cwd or "/", w)]
    return [Path(cwd or "/", p) for p in glob.glob(w, root_dir=cwd)]


def private_dir(word, cwd):
    """True when the word is a path to a folder named credentials that is there (only then: the word alone is prose)."""
    w = word.rstrip("/")
    if w.rsplit("/", 1)[-1].lower() != "credentials" or "$" in w:
        return False
    try:
        return Path(cwd or "/", w).is_dir()
    except OSError:
        return False


def env_reached(cmd, cwd):
    """The environment file a command names, by its name or through a wildcard that reaches one; None when it names none."""
    words = cmd["w"] + cmd["out"] + cmd["in"]
    # a quoted wildcard is text ('[a-z]*' for grep), except for programs that match file names with it themselves
    globbed = (cmd["w"] if program(cmd["w"])[0] in GLOBBERS else cmd.get("g", cmd["w"])) + cmd["out"] + cmd["in"]
    for i, word in enumerate(words):
        if word.startswith(("--exclude", "!")) or words[i - 1:i] == ["--exclude"]:  # a pattern the command is told to leave out
            continue
        for w in braces(word):
            if env_file(w):
                return env_file(w)
            if private_dir(w, cwd):  # the credentials folder itself, handed whole to a copy, an archive or a reader
                return w
        for w in braces(globbed[i]):
            for part in re.findall(r"[^\s'\"=:,;()]*[*?\[][^\s'\"=:,;()]*", w):
                found, last = stands_for(part, cwd), part.rsplit("/", 1)[-1]
                if found is None:  # it cannot be listed here, so: could the pattern match one?
                    if re.search(r"[^*?\[\]]", last) and any(fnmatch.fnmatchcase(n, last) for n in ENV_NAMES + ("credentials",)):
                        return part
                elif any(env_file(str(p)) or private_dir(str(p), None) for p in found):  # the whole path: a file inside a credentials folder too
                    return next(p.name for p in found if env_file(str(p)) or private_dir(str(p), None))
    return None


def values(args, *names):
    """What these options were given: --name=V, --name V, -n V and -nV."""
    out = []
    for i, a in enumerate(args):
        for n in names:
            if a == n:
                out += args[i + 1:i + 2]
            elif a.startswith(n + "=") or (len(n) == 2 and a.startswith(n) and not a.startswith("--")):
                out.append(a[len(n):].lstrip("="))
    return out


def search(name, rest, piped_to):
    """How a command opens every file under a folder, or None when it does not: which files it leaves out by itself
    ("hidden" and "ignored" are True when it opens those too; "tracked" when it opens only what git tracks), and the
    name patterns it was told to keep ("only") or leave out ("skip")."""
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
    if name == "find" and (any(a in FIND_ACTS for a in rest) or (piped_to and piped_to not in TEXT_FILTERS)):  # it runs a command on what it finds
        return {"only": values(rest, "-name", "-iname"), "skip": []}
    return None


def searched(name, rest, cwd):
    """The folders a search command reads; None when they cannot be worked out here."""
    words = [a for a in rest if not a.startswith("-")]
    if name == "find":
        words = rest[:next((i for i, a in enumerate(rest) if a.startswith(("-", "(", "!"))), len(rest))]
    elif not flags(rest, "ef", "--regexp", "--file", "--files"):
        words = words[1:]  # the first word is what to look for
    there = [p for w in words for p in (stands_for(w, cwd) or []) if p.exists()]
    if there:
        return [p for p in there if p.is_dir()]
    return [Path(cwd)] if cwd else None


def env_under(folder, hidden=True, ignored=True, tracked=False, **_):
    """The environment files a search of this folder would meet (git's own folder and installed packages left out);
    None when the folder is too large to tell."""
    if tracked:
        return [Path(folder, f) for f in (git(folder, "ls-files") or "").splitlines() if env_file(f)]
    found, seen = [], 0
    for top, dirs, files in os.walk(folder):
        dirs[:] = [d for d in dirs if d not in (".git", "node_modules") and (hidden or not d.startswith("."))]
        seen += 1
        if seen > 20000:
            return None
        found += [Path(top, f) for f in files if env_file(os.path.join(top, f)) and (hidden or not f.startswith("."))]
    if not ignored:  # the search skips what git ignores
        found = [p for p in found if subprocess.run(["git", "-C", str(p.parent), "check-ignore", "-q", p.name], capture_output=True).returncode != 0]
    return found


def search_refusal(folders, how):
    """Why a search of these folders may not run: the environment file it would open; None when it would open none."""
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
    """Why a command may not run because of an environment file it would open; None when it opens none."""
    looks = name in ("ls", "test", "[", "[[", "stat") or (name == "find" and not any(a in FIND_ACTS for a in rest))
    if env_reached(cmd, cwd) and not (looks and not cmd["pipe"] and not cmd["nested"]):  # seeing that it is there is all a session may do
        return ENV_WHY
    if name == "git" and git_sub(rest)[0] == "grep":
        name, rest = "git grep", git_sub(rest)[1]
    how = search(name, rest, piped_to)
    return search_refusal(searched(name, rest, cwd), how) if how else None


# Saved secrets: a value reaches a command only through use_secret (notepad_mcp.py), which masks it in what it hands
# back, and is never shown to a session. Each rule closes one way of seeing a value: loading them in a shell, the
# keyring's own tools and its bus, gpg, code that uses the keyring, printing the environment, tracing a command, and a
# secret's variable anywhere but in a command that sends it on.
SECRET_WHY = ("Saved secrets are never shown to a session, in any form, and a session never loads them itself. Use the use_secret tool: "
              "use_secret(names=[\"NAME\"], command=\"curl -H 'Authorization: Bearer $NAME' https://...\") runs the command in the task's folder "
              "with only those secrets loaded and hands back its output with every value masked; list_secrets() gives the names. "
              "Never echo, print, trace (set -x, -v), list the environment, or write a secret to a file, and never read the keyring or decrypt a secret yourself.")
KEYRING_TOOLS = {"secret-tool", "seahorse", "keyring", "gnome-keyring", "gnome-keyring-daemon", "kwallet-query", "kwalletcli", "ksecretsservice"}
BUS_TOOLS = {"gdbus", "dbus-send", "busctl", "qdbus", "dbus-monitor"}
KEYRING_WORDS = re.compile(r"\b(?:import|from)\s+keyring\b|\bkeyring\.\w+_password\b|-m\s*keyring\b|secretstorage|freedesktop[./]secrets|"
                           r"/keyrings\b|libsecret|keyring_helper|/proc/[^/\s]+/environ", re.I)
SENDS = set("curl wget http https xh gh git psql mysql redis-cli mongosh aws gcloud az kubectl docker helm npm pnpm yarn".split())
INLINE = {"python": "-c", "node": "-e", "perl": "-e", "ruby": "-e", "php": "-r"}  # code given on the command line


def secret_names(g):
    """The secrets this task can load: its own and the ones saved for every task (a value in the keyring, or a gpg file)."""
    dirs = (Path(g) / "credentials", Path(g).resolve().parent / "shared-secrets")
    return {p.stem for d in dirs if d.is_dir() for p in d.iterdir() if p.suffix in (".gpg", ".keyring")}


def programs(command):
    """The programs a command line runs itself (a quoted part is words, not a program): what a secret-use card names."""
    return sorted({program(x["w"])[0] for x in commands(command) if not x["nested"]} - {""})


def secret_uses(g, states=("approved", "used")):
    """The (secret, program) pairs of this task's secret-use cards in these states: approved ones are remembered for good."""
    return {(s, p) for c in listing(g) if c.get("kind") == "secret-use" and c["state"] in states for s in c["exact"]["secrets"] for p in c["exact"]["programs"]}


WRAPPERS = {"timeout": ("-s", "--signal", "-k", "--kill-after"), "env": ("-u", "--unset", "-C", "--chdir"), "nice": ("-n", "--adjustment"),
            "nohup": (), "time": ("-f", "--format", "-o", "--output"), "stdbuf": ("-i", "-o", "-e")}  # option words that take a value


def unwrap(name, rest):
    """(the program a wrapper runs, its words): timeout 150 pnpm exec ... is pnpm exec ...; any other command as it is."""
    while name in WRAPPERS:
        i, takes = 0, WRAPPERS[name]
        while i < len(rest) and (rest[i].startswith("-") or re.fullmatch(r"[A-Za-z_]\w*=.*", rest[i])):
            i += 2 if rest[i] in takes else 1
        if name == "timeout" and i < len(rest):
            i += 1  # its duration
        if i >= len(rest):
            break
        name, rest = os.path.basename(rest[i]), rest[i + 1:]
    return name, rest


def secret_refusal(cmd, name, rest, cwd, g, loaded):
    """Why a command may not run because it could show a saved secret; None when it cannot. `loaded`: use_secret runs
    it, so values are in its environment."""
    text = " ".join(cmd["w"] + cmd["out"] + cmd["in"])
    lang = re.sub(r"[\d.]+$", "", name or "")
    script = next((a for a in rest if not a.startswith("-")), None) if lang in INLINE else None
    try:
        code = Path(cwd or "/", script).read_text(errors="ignore")[:200000] if script and Path(cwd or "/", script).is_file() else ""
    except OSError:
        code = ""
    if name in KEYRING_TOOLS or (name in BUS_TOOLS and re.search(r"secret", text, re.I)) or KEYRING_WORDS.search(text) or KEYRING_WORDS.search(code):
        return SECRET_WHY
    if re.fullmatch(r"gpg2?", name or "") and (flags(rest, "d", "--decrypt") or any(re.search(r"\.(gpg|asc)$", a) for a in rest if not a.startswith("-"))):
        return SECRET_WHY
    plain = lambda a: re.fullmatch(r"-.*|[A-Za-z_]\w*=.*", a)  # an option, or a VAR=value setting: no command to run
    shows = (name in ("printenv", "compgen") or (name == "env" and all(plain(a) for a in rest))
             or (name in ("declare", "typeset", "export", "readonly") and (not rest or any(re.fullmatch(r"-\w*p\w*", a) for a in rest)))
             or (name == "set" and (not rest or any(re.fullmatch(r"-\w*x\w*|xtrace", a) for a in rest)))
             or (re.fullmatch(r"(?:ba|z|da|k)?sh", name or "") and any(re.fullmatch(r"-\w*x\w*", a) for a in rest)))
    if shows or "${!" in text or (loaded and (name == "eval" or (lang in INLINE and INLINE[lang] in rest))):
        return SECRET_WHY
    if cmd["nested"] and not shutil.which(name or ""):  # quoted words ("Authorization: Bearer $T"), not a program that runs
        return None
    used = [v for v in secret_names(g) if re.search(rf"\$\{{?{re.escape(v)}\b", text)]
    name, rest = unwrap(name, rest)
    # test, [ and [[ only check that a value is set; a command that sends it on may not print what it sends (-v, --trace)
    if used and (name not in SENDS | {"test", "[", "[["} or any(a in ("-v", "--verbose") or a.startswith("--trace") for a in rest)):
        return SECRET_WHY
    return None


# What a session never writes, judged by where a path leads, whatever folder the command is in and however the path
# is spelled: the user's answers, the user's settings, and ai_sloth's own files (which a session does not run either:
# the window's helpers answer cards and change settings in the user's name).
SKILL = Path(__file__).resolve().parents[1]
ANSWERS = re.compile(r"(?:^|/)(?:card-answers\.jsonl|card-used\.jsonl|plan-approvals\.jsonl|permission-answers\.jsonl|cards/c\d+\.v\d+\.json|permissions/[^/]+\.json)$")
ANSWERS_WHY = "The card files record the user's own answers; a session never writes them."
ENGINE_WHY = ("ai_sloth's own files and helpers are not run or changed from a session: they speak for the user (an answer to a card, a setting, "
              "a line typed as the user). Use the commands your prompt names, run as they are written there: group.sh note, plan, card, cards, do, pad, "
              "servers; ai_sloth ls, status, logs, secrets.")
READS = set("ls test [ [[ stat cat head tail grep egrep fgrep rg jq wc diff cmp cut file du realpath readlink basename dirname sha256sum md5sum nl "
            "column echo printf".split())  # can only read the files they name (sort -o, uniq and a pager can write one); any other command may write
MOVES = {"rm", "mv", "rmdir", "ln", "chmod", "chown"}  # shortcut: the commands that take a whole folder away; a new one of that kind is not known here
SLOTH_READS = {"help", "-h", "--help", "version", "--version", "-v", "ls", "status", "logs", "secrets"}
HC_OWN = {"send", "read", "ls", "get", "keys", "help"}


@functools.cache
def engine():
    """The folders of ai_sloth's own programs: the session engine's scripts, and the window with its helpers. (The role
    cards and the board templates beside the scripts are read and copied by sessions as before.)"""
    found = (os.environ.get("AI_SLOTH_BIN"), SKILL.parent / "desktop/ai_sloth", SKILL.parent / "app/ai_sloth")  # a checkout, the packaged app
    on_path = (shutil.which(c) for c in ("ai_sloth", "hc"))  # only the commands themselves: their folder (~/.local/bin) holds the user's other tools
    return {SKILL / "scripts"} | {Path(p).resolve().parent for p in found if p and Path(p).exists()} | {Path(p).resolve() for p in on_path if p}


def kept(path, g):
    """Why a session may not write this path; None when it may."""
    p, inside = Path(path).resolve(), lambda folder: folder.resolve() in (p, *p.parents)
    name = Path(str(path)).name
    if ANSWERS.search(str(path)) or inside(g / "cards") or inside(g / "permissions") or p in {(g / n).resolve() for n in PROTECTED} \
            or (p.parent == g.resolve() and p.name.startswith(".stage.")) or inside(g / "docs") \
            or (any(c in str(path) for c in "$`") and (name in PROTECTED or name.startswith(".stage.") or name == "docs")):
        return ANSWERS_WHY  # stages.py's lock and temporary copies, the task's docs, and any of them reached through a variable
    if inside(g / "approach"):
        return "The approach folder holds the code's approved starting point and the deviation checks; only the engine writes it."
    if p in (SET.CONFIG.resolve(), (g / f"{SET.task_id(g.name)}.json").resolve()) or any(inside(d) for d in (SET.presets_dir(), SET.notepads_dir(), SET.SETTINGS_DIR, SET.OLD_DIR)):
        return ("The settings file and the task's own record hold the user's choices, this task's permissions among them; a session never writes them. "
                "Tell the user in a note: they change settings in the window.")
    return ENGINE_WHY if any(inside(d) for d in engine()) else None


def kept_refusal(cmd, name, rest, cwd, g):
    """Why a command may not run because of a file it would write or a helper it would run; None when it does neither."""
    for target in cmd["out"]:
        why = next((kept(p, g) for p in stands_for(target, cwd) or [target] if kept(p, g)), None)
        if why:
            return why
    raw = cmd["w"][len(cmd["w"]) - len(rest) - 1] if name else ""
    run = (shutil.which(raw) if "/" not in raw else str((stands_for(raw, cwd) or [""])[0])) or ""
    if run and kept(run, g) == ENGINE_WHY:  # one of ai_sloth's own commands: a session runs those that are its own to run
        if name == "group.sh":  # the talk app types as the user, "you" on the notepad is the user, and only the user adds a member
            return ENGINE_WHY if rest[:1] in (["talk"], ["member"]) else (
                "Only the window writes on the notepad as the user. Write under your own name: group.sh pad <issue> <your role> \"<title>\" \"<text>\"."
            ) if rest[:1] == ["pad"] and rest[2:3] == ["you"] else (
                "A session changes review comments only with its tools (add_comment, reply_to_comment, delete_comment, "
                "mark_resolved_by_ai), which say who it is; only the user resolves, closes, cancels or assigns, in the window."
            ) if rest[:1] == ["comment"] and rest[2:3] not in (["list"], ["sonar"], ["lint"]) else (
                "A session changes the task's documents with its add_doc and update_doc tools, so each change says who made it."
            ) if rest[:1] == ["doc"] and rest[2:3] != ["list"] else None
        if name == "hc":  # the sessions' terminals: one session messages and reads another; what starts or ends one is the engine's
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
    if cwd and kept(cwd, g) == ENGINE_WHY:  # inside ai_sloth's own folders a helper can be run with no path in the command
        return ENGINE_WHY
    for word in cmd["w"]:
        for part in {word, word.split("=", 1)[-1], *re.findall(r"~?/[\w./-]+", word)}:  # the word, an option's value, a path inside a line of code
            found = stands_for(part, cwd)
            if found is None and (ANSWERS.search(part) or part.rsplit("/", 1)[-1] in ("bridge.py", "cards.py", "secrets.sh", "keyring_helper.py", "comments.py", "stages.py", "task_docs.py")):  # a path through a variable: by its name (secrets.sh: every session sources it)
                return ANSWERS_WHY if ANSWERS.search(part) else ENGINE_WHY
            for p in found or []:
                if kept(p, g):
                    return kept(p, g)
                if name in MOVES and p.resolve() in (g.resolve(), g.resolve().parent):
                    return "This would move, delete or lock the task's own folder, which holds the user's answers; a session never does that."
    return None


READONLY_WHY = ("You are a read-only member of this team: you read, search and run read-only commands and tests, and you write only in the "
                "task's group folder (notes, reports, the notepad). Changing code or any other file is the builder's work: say what should "
                "change in your reply to the coordinator.")
WRITERS = {"cp", "mv", "rm", "rmdir", "touch", "tee", "truncate", "patch", "dd", "install", "ln", "mkdir", "chmod", "chown", "unlink", "shred"}


def write_refusal(cmd, name, rest, cwd, why, unknown=None):
    """Why this command would write a file it may not: why(path) judges each file it writes (None: it may), and a file
    that cannot be worked out here (a variable) gets unknown.
    shortcut: a program that writes files of its own accord (a script, a build) is not judged; the file tools and the
    commands that write the files they name are, which is where a code edit by hand happens (deviation.py sees the rest)."""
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


def readonly_refusal(cmd, name, rest, cwd, g):
    """A read-only member: why this command would write outside the group folder; None when it would not."""
    if name == "git" and git_sub(rest)[0] in GIT_LOCAL | GIT_REWRITES | {"checkout", "switch", "reset", "pull"}:
        return READONLY_WHY
    return write_refusal(cmd, name, rest, cwd, lambda p: None if inside(p, g) else READONLY_WHY, READONLY_WHY)


BUILDER_ONLY = ("Only the builder changes the project's code, and only the files of an approved approach card. Say in your reply to the "
                "coordinator what should change; the builder does it.")
PAUSED_WHY = "The user said no to a change the approved approach does not name; until it is put back, nothing else changes."


def builds(g, kind):
    """Does this session build: the builder, or a solo session (one card that plans and builds)."""
    return kind == "builder" or (kind == "coordinator" and load(g / "group.json", {}).get("card") == "solo")


def code_refusal(g, p, kind):
    """Why this session may not write p; None when it may. Only the task's working folder is judged (the group folder,
    /tmp and the like are free): there only the builder writes, only the files of the approved steps of an approach
    card. A deviation card that waits stops nothing; while the user's Reject of one stands, it may put back only what
    that card lists."""
    w, p = work(g), Path(p).resolve()
    if not w or not inside(p, w) or inside(p, g):
        return None
    if kind == "tester" and inside(p, Path((load(g / "group.json", {}).get("cwd") or {}).get("tester") or w, "references")):
        return None  # its test fixtures, as its permissions allow
    if not builds(g, kind):
        return BUILDER_ONLY
    import stages
    at_stage = stages.edit_refusal(g)  # code only in Implementation and Revisions; a task without stages is not judged
    if at_stage:
        return at_stage
    paused = load(g / "approach" / "paused.json")  # an open deviation card: work goes on unless the user rejected it
    card = next((c for c in listing(g) if c["id"] == paused.get("card") and c["newest"]), None) if paused else None
    if card and card["state"] == "rejected":
        flagged = {Path(i["repo"], i["path"]).resolve() for i in card["exact"]["items"] if i.get("repo") and i.get("path")}
        return None if p in flagged else (f"{PAUSED_WHY} The user rejected deviation card {card['id']}: put back only what it lists "
                                            f"({', '.join(sorted(str(f.relative_to(w)) for f in flagged if inside(f, w))) or 'no file'}).")
    open_files = {Path(r, f).resolve() for r, f in allowed(g)}
    if p in open_files or any(p in f.parents for f in open_files):  # a folder on the way to an approved file may be made
        return None
    rel, cards_now = p.relative_to(w), approaches(g)
    if not cards_now:
        return ("There is no approved approach card for the current plan version yet: no code changes before the user approves the point's "
                "approach (the builder writes points/<n>-approach.json, the coordinator issues it with group.sh card, the user approves it, "
                "the coordinator runs group.sh do).")
    closed = [(c["id"], s) for c in cards_now for f in c["exact"]["files"] if Path(repo_path(g, f["repo"]), f["path"]).resolve() == p
              for s in file_steps(f) if c["step_states"].get(s) != "approved"]
    if closed:
        return (f"{rel} belongs to step {closed[0][1]} of approach card {closed[0][0]}, which the user has not approved: it stays closed until "
                f"they approve a new version of the card. Message the coordinator `QUESTION Point <n> — step {closed[0][1]}: <what you would change>`.")
    return (f"{rel} is on no approved approach card. Message the coordinator `QUESTION Point <n> — need {rel} because <why>`; it goes to the "
            "user as a new version of the approach card. Keep working on what the card names.")


def shell_refusal(c, how, cwd, g, kind=None, loaded=False):
    """Why this shell command may not run; None when it may. cwd is the folder the command starts in; loaded: use_secret
    runs it with saved secrets in its environment."""
    every = commands(c)
    if "secrets.sh" in c and any(program(x["w"])[0] in ("source", ".") for x in every):
        return SECRET_WHY
    for n, cmd in enumerate(every):
        name, rest = program(cmd["w"])
        if name in ("cd", "pushd"):  # the folder the next commands run in; one that cannot be worked out is unknown from here on
            if rest and (rest[0].rstrip("/").rsplit("/", 1)[-1].lower() == "credentials" or env_reached(cmd, cwd)):  # into a credentials folder: its files would be named bare there
                return ENV_WHY
            to = stands_for(rest[0], cwd) if rest else [Path.home()]
            cwd = str(to[0]) if to and len(to) == 1 else None
            continue
        why = secret_refusal(cmd, name, rest, cwd, g, loaded) \
            or env_refusal(cmd, name, rest, program(every[n + 1]["w"])[0] if cmd["pipe"] and n + 1 < len(every) else "", cwd) or kept_refusal(cmd, name, rest, cwd, g) \
            or (readonly_refusal(cmd, name, rest, cwd, g) if kind == "readonly"
                else write_refusal(cmd, name, rest, cwd, lambda p: code_refusal(g, p, kind)) if kind else None)
        if why:
            return why
        first = len(cmd["w"]) - len(rest) - 1  # where the command's own name stands
        quoted = " (This sits in a quoted part of the command. If it is only words in a note or a report, say it without the command's name.)" if cmd["nested"] else ""
        for i, w in enumerate(cmd["w"]):
            tool, after = os.path.basename(w), cmd["w"][i + 1:]
            if tool not in ("git", "gh") or i < first:
                continue
            # As the command itself, or behind a wrapper's own words (env A=1, sudo, xargs -n1, timeout 5), it is judged in
            # full: what is not known to read is refused. Further in, among other words or in a quoted text, it may be
            # prose ("we use git daily"), so there only a known command that acts counts.
            sure = i == first or bool(not cmd["nested"] and re.fullmatch(r"[A-Za-z][\w.-]*", name) and all(re.fullmatch(r"-.*|[A-Za-z_]\w*=.*|\d+\w?", x) for x in cmd["w"][first + 1:i]))
            at = next((str(Path(cwd or ".", v)) for k, v in zip(after, after[1:]) if k == "-C"), cwd)  # git -C <folder>
            act = git_acts(after, at) if tool == "git" and (sure or git_sub(after)[0] in GIT_ACTS or "alias." in " ".join(after)) else None
            if act in ("commit", "push"):
                return f"A commit or a push runs only for a card the user approved. {how}{quoted}"
            if act == ONE_BRANCH:
                return ("One task, one branch: a session never makes another branch or changes to one (git branch <name>, checkout -b or "
                        "<branch>, switch, worktree add). Stay on the branch the task is on. If another branch is needed, tell the user in a "
                        "note; they decide. To put a file back use `git checkout -- <file>` or `git restore <file>`." + quoted)
            if act:
                return (f"`git {act}` can create a commit, move a branch or change a remote, and no approval card covers it, so it cannot be done from this session. "
                        "Tell the user in a note; they do it themselves. Reading (status, log, diff, show, fetch), changes to the working files and the "
                        "staging area (add, restore, stash, checkout -- <file>, reset with no commit named), cherry-pick, rebase and pull --rebase run "
                        "as before; merge is never used, rebase instead"
                        + ("; to unstage a file use `git restore --staged <file>`." if act == "reset" else ".") + quoted)
            if tool == "gh" and gh_acts(after) and (sure or next((a for a in after if not a.startswith("-")), "") in GH_GROUPS):
                return ("Only GitHub commands that read run from this session: view, list, status, diff, checks, watch, search, and `gh api` with GET and no body. "
                        "Opening a pull request, or changing its title and description, runs only for a card the user approved "
                        f"(kind pull-request or pull-request-edit): {how} Merging, closing, a comment, a review or any other change to GitHub has no "
                        f"approval card, so it cannot be done from here: tell the user in a note; they do it themselves.{quoted}")
    if re.search(r"\b(curl|wget)\b", c) and re.search(r"slack\.com|api\.linear\.app|api\.github\.com", c):
        return f"Posting goes through the Linear and Slack tools, for a card the user approved, never through the shell. {how}"
    return None


def refuse(g, issue, group_sh, tool, ti, cwd, call=None, kind=None):
    """Why this tool call may not run; None when it may. cwd is the folder the session is in, call the id of this very call,
    kind the session's role card (readonly: a member that writes only in the group folder)."""
    how = f"Ask with an approval card: {group_sh} card {issue} <spec.json>, wait for the user's Approve, then {group_sh} do {issue} c<n>."
    if tool in ("Read", "Grep", "Edit", "Write", "MultiEdit", "NotebookEdit"):
        named = [str(ti.get(k) or "") for k in ("file_path", "notebook_path", "path")]
        if env_file(" ".join(named + [str(Path(cwd, p).resolve()) for p in named if p])):  # by its name, or the file a link leads to
            return ENV_WHY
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
        return shell_refusal(c, how, cwd, g, kind)
    if tool.endswith("__use_secret"):
        return shell_refusal(str(ti.get("command", "")), how, cwd, g, kind, loaded=True)
    if tool.endswith("__open_terminal"):
        return shell_refusal(str(ti.get("command") or ""), how, str(Path(cwd, str(ti.get("cwd") or "."))), g, kind)
    if tool in ("Edit", "Write", "MultiEdit", "NotebookEdit"):
        p = Path(cwd, str(ti.get("file_path") or ti.get("notebook_path") or "")).resolve()
        if kind == "readonly" and g.resolve() not in (p, *p.parents):
            return READONLY_WHY
        why = kept(Path(cwd, str(ti.get("file_path") or ti.get("notebook_path") or "")), g) or (code_refusal(g, p, kind) if kind else None)
        if why:
            return why
        import rules
        return rules.edit_refusal(g, tool, ti, cwd, kind)
    if tool.endswith("__ask_agent_smith"):
        order = orders(ti.get("message", ""))
        return (f"Agent Smith is for finding and reading here. This part of the request reads as asking it to change or post something: \"{order}\". "
                "Only a card the user approved may do that. Ask it only to find, read or explain: open each sentence with a question word or a reading "
                "verb (find, read, explain, check, list, show, compare), and put pasted text (an error, a log line) in quotes or a ``` fence.") if order else None
    outside = re.fullmatch(r"mcp__claude_ai_(Linear|Slack)__(?:slack_)?(\w+)", tool)
    if not outside or re.match(r"(?:get|list|read|search|extract|whoami)(?:_|$)", outside[2]):  # another tool, or one that only reads
        return None
    if tool not in POSTS:  # every other Linear or Slack tool writes there, allowed beforehand or not: a file upload, an issue change, a scheduled message, a draft
        return (f"This tool changes something in {outside[1]}, and only a new Linear comment and a Slack message sent now have an approval card. "
                "It cannot be done from this session: tell the user in a note; they do it themselves.")
    if tool == LINEAR_COMMENT and any(ti.get(k) for k in ("id", "parentId", "projectId", "initiativeId", "documentId", "milestoneId", "statusUpdateId")):
        return "Only a new comment on an issue has an approval card. Editing a comment, a reply in a thread, or a comment elsewhere cannot be posted from this session."
    match = post_card(g, tool, ti)
    if match is None:
        return f"No approved card matches this {POSTS[tool]} word for word (same place, same text, not used before). {how}"
    mark_used(g, match, call)
    return None


LINEAR_COMMENT, SLACK_MESSAGE = "mcp__claude_ai_Linear__save_comment", "mcp__claude_ai_Slack__slack_send_message"
POSTS = {LINEAR_COMMENT: "Linear comment", SLACK_MESSAGE: "Slack message"}  # the two tool calls a card can approve


def post_card(g, tool, ti):
    """The approved card, not used yet, that a Linear comment or a Slack message call matches word for word; None when none does."""
    fits = {LINEAR_COMMENT: lambda e: str(e["issue"]).upper() == str(ti.get("issueId", "")).upper() and e["body"] == ti.get("body"),
            SLACK_MESSAGE: lambda e: e["channel"] == ti.get("channel_id") and e["text"] == ti.get("message")
            and (e.get("thread_ts") or None) == (ti.get("thread_ts") or None)}[tool]
    kind = "linear-comment" if tool == LINEAR_COMMENT else "slack-message"
    return next((c for c in listing(g) if c["state"] == "approved" and c["newest"] and c.get("kind") == kind and fits(c["exact"])), None)


def release(g, call):
    """A post the guard let through has failed: its card is approved again, so the same post can be tried once more.
    Only for the very call that used the approval: a call the guard refused gives nothing back."""
    mine = [u for u in rows(g / "card-used.jsonl") if call and u.get("call") == call]
    if mine and not any(u.get("released_at") for u in mine):
        with open(g / "card-used.jsonl", "a") as fh:
            fh.write(json.dumps({"id": mine[0]["id"], "version": mine[0]["version"], "released_at": now(), "call": call}) + "\n")


def main(argv):
    cmd, g = argv[1], Path(argv[2])
    if cmd == "new":
        rest = argv[4:]
        out = new(g, json.loads(Path(argv[3]).read_text()), *(rest[rest.index(o) + 1] if o in rest else None for o in ("--replaces", "--title")))
        if out.get("kind") in ("approach", "implement"):
            import rules
            try:
                rules.plan_notes(g, out["id"], out["version"])
            except Exception as e:  # noqa: BLE001  the notes inform the user; the card stands without them
                print(f"the rule notes could not be made: {e}", file=sys.stderr)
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
                         payload.get("tool_use_id"), argv[5] if len(argv) > 5 else None)
        except Exception as e:  # noqa: BLE001  a hook that fails lets the call run: a call the guard cannot judge is refused instead
            why = (f"The guard could not judge this call ({type(e).__name__}: {e}), so it does not run. Write it more simply (one plain command); "
                   "if it keeps happening, tell the user in a note.")
        if why:
            print(json.dumps({"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": "deny", "permissionDecisionReason": why}}))
        return 0
    if cmd == "release":
        release(g, json.load(sys.stdin).get("tool_use_id"))
        return 0
    if cmd == "permissions":
        print(json.dumps(permission_cards(g), ensure_ascii=False))
        return 0
    if cmd == "permission":
        try:
            payload = json.load(sys.stdin)
            choice = permission_ask(g, argv[3], payload if isinstance(payload, dict) else {}, float(os.environ.get("CLAUDE_GROUP_PERMISSION_WAIT") or PERMISSION_WAIT))
        except Exception:  # noqa: BLE001  the window cannot be asked: say nothing, the terminal's own prompt decides
            choice = None
        if choice:
            print(json.dumps(permission_output(choice)))
        return 0
    print(__doc__, file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv))
