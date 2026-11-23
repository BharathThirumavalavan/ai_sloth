#!/usr/bin/env python3
"""Approval cards (ai_sloth groups): the one way a session asks the user's yes, and the one way that yes becomes an action.

A card names ONE exact action (start building a plan version, a commit, a push, a Linear comment, a Slack message).
The user answers it in the ai_sloth window; the action then runs only for exactly what the card showed.

  cards.py new <group> <spec.json> [--replaces c<n>]   validate, check against the real state, save; prints {id, version, hash}
  cards.py list <group>                                every card with where it stands (JSON)
  cards.py do <group> c<n>                             run an approved card's action once (commit, push, start building)
  cards.py gate <group> <issue> <group.sh path>        PreToolUse hook: the tool call on stdin is refused unless a card allows it

Files in the group folder (never edited by a session; the hook refuses writes to them):
  cards/<id>.v<version>.json   the card as issued; a change is a new version
  card-answers.jsonl           the user's answers, written by the window on their click
  card-used.jsonl              approvals already acted on: each approval runs once

This stops a session acting without a yes by mistake, drift or misreading. It does not stop a hostile process of the
same user (a script file run through the shell, an edit made outside Claude Code)."""
import hashlib
import json
import os
import re
import shlex
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import settings as SET  # noqa: E402  the task's permissions: which kinds of card may be made at all

ACCOUNT = {"linear-comment": "your own Linear account", "slack-message": "your own Slack account"}
# kind → (required fields of `exact`, optional fields)
EXACT = {
    "implement": (("plan_version", "areas"), ("point",)),
    "commit": (("repo", "branch", "tree", "files", "message"), ()),
    "push": (("repo", "remote", "commit", "branch"), ()),
    "linear-comment": (("issue", "issue_title", "body", "account"), ()),
    "slack-message": (("channel", "channel_name", "text", "account"), ("thread_ts",)),
}
TOP = ("type", "kind", "title", "why", "scope", "what_will_happen", "what_else_changes", "after_approve_you_will_be_asked", "exact")
CAPS = {"title": 12, "why": 25}  # words
LISTS = {"what_will_happen": (1, 4), "what_else_changes": (0, 3), "after_approve_you_will_be_asked": (0, 3)}
NEEDS_CONFIRM = ("push", "linear-comment", "slack-message")  # these leave the machine: the window asks once more
PROTECTED = ("card-answers.jsonl", "card-used.jsonl")


def now():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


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
    p += [f'"exact" for a {kind} card needs "{k}".' for k in need if exact.get(k) in (None, "", [])]
    p += [f'Unknown key "exact.{k}" for a {kind} card.' for k in exact if k not in need + may]
    if kind in ACCOUNT and exact.get("account") != ACCOUNT[kind]:
        p.append(f'"exact.account" must be "{ACCOUNT[kind]}": it is posted as the user, never as a bot.')
    if kind == "commit" and not (isinstance(exact.get("files"), list) and all(isinstance(f, dict) and set(f) == {"path", "add", "del"} for f in exact.get("files") or [])):
        p.append('"exact.files" is a list of {"path", "add", "del"}: every file in the commit with its added and removed lines.')
    if kind == "implement" and not (isinstance(exact.get("areas"), list) and all(
            isinstance(a, dict) and a.get("change") and set(a) <= {"change", "why", "also", "repo", "files"} for a in exact.get("areas") or [])):
        p.append('"exact.areas" is a list with one entry per change: {"change": what will be different, "why": why it is needed, '
                 '"also": what else it changes}; "repo" and "files" may say where. Only work still to do: nothing already done.')
    return p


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
    if kind == "implement":
        head = (g / "plan.md").read_text().split("\n---\n")[0] if (g / "plan.md").exists() else ""
        current = next((int(l.split(": ", 1)[1]) for l in head.splitlines() if l.startswith("version: ")), 0)
        return [] if e["plan_version"] == current else [f"The plan is at version {current}; this card names version {e['plan_version']}."]
    if kind in ("commit", "push"):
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
    if kind == "linear-comment":
        team = json.loads((g / "group.json").read_text()).get("team")
        key = str(e["issue"]).upper()
        if not team:
            return ["This task's id is not an issue key (like pla-123), so it names no Linear team and posts no Linear comments."]
        return [] if re.fullmatch(rf"{re.escape(team)}-\d+", key) else [f"{key} is not a {team} issue; this task may comment only on {team} issues."]
    return []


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
    used = {(u.get("id"), u.get("version")) for u in rows(g / "card-used.jsonl")}
    out = []
    for cid, vs in versions(g).items():
        for card in vs:
            key, a = (cid, card["version"]), answers.get((cid, card["version"]))
            ok = a and a.get("hash") == card.get("hash")
            state = ("invalid" if card["invalid"] else "used" if ok and a["choice"] == "approve" and key in used
                     else {"approve": "approved", "change": "change", "reject": "rejected"}[a["choice"]] if ok
                     else "replaced" if card is not vs[-1] else "waiting")
            out.append({**card, "state": state, "answered_at": a.get("at") if ok else None, "newest": card is vs[-1],
                        "confirm": card.get("kind") in NEEDS_CONFIRM,
                        # approved by the window itself, because the user had chosen "Approve always" for this kind (vibe mode)
                        "auto": bool(ok and a.get("by") == "always")})
    return out


def approved(g, kind=None):
    """Cards the user approved that have not been acted on yet: only the newest version of a card counts."""
    return [c for c in listing(g) if c["state"] == "approved" and c["newest"] and (kind is None or c.get("kind") == kind)]


def mark_used(g, card):
    with open(g / "card-used.jsonl", "a") as fh:
        fh.write(json.dumps({"id": card["id"], "version": card["version"], "used_at": now()}) + "\n")


def new(g, spec, replaces=None):
    bad = problems(spec) or facts(spec, g)
    if bad:
        return {"problems": bad}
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
    card = {**spec, "id": cid, "version": version, "hash": card_hash(spec["exact"]), "at": now()}
    (g / "cards").mkdir(exist_ok=True)
    (g / "cards" / f"{cid}.v{version}.json").write_text(json.dumps(card, indent=1, ensure_ascii=False) + "\n")
    return {"id": cid, "version": version, "hash": card["hash"], "kind": spec["kind"], "title": spec["title"]}


def do(g, cid):
    """Run an approved card's action, once. Returns (ok, what happened)."""
    card = next((c for c in listing(g) if c["id"] == cid and c["newest"]), None)
    if card is None:
        return False, f"There is no card {cid}."
    if card["state"] != "approved":
        return False, {"waiting": f"Card {cid} still waits for the user's answer.", "used": f"Card {cid} was already acted on: each approval runs once.",
                       "change": f"The user asked for a change to card {cid}: write the new version (--replaces {cid}).",
                       "rejected": f"The user rejected card {cid}.", "invalid": f"Card {cid} is not a valid card."}[card["state"]]
    bad = facts(card, g)
    if bad:
        return False, " ".join(bad) + " Nothing was done; the approval stands only for what the card shows."
    kind, e = card["kind"], card["exact"]
    if kind == "commit":
        r = subprocess.run(["git", "-C", e["repo"], "commit", "-F", "-"], input=e["message"], capture_output=True, text=True)
        if r.returncode != 0:
            return False, f"git commit failed: {(r.stderr or r.stdout).strip()[:300]}"
        done = f"committed {git(e['repo'], 'rev-parse', 'HEAD')} on {e['branch']}"
    elif kind == "push":
        r = subprocess.run(["git", "-C", e["repo"], "push", e["remote"], f"{e['commit']}:refs/heads/{e['branch']}"], capture_output=True, text=True)
        if r.returncode != 0:
            return False, f"git push failed: {(r.stderr or r.stdout).strip()[:300]}"
        done = f"pushed {e['commit'][:10]} to {e['remote']}/{e['branch']}"
    elif kind == "implement":
        points = [g / "points" / f"{e['point']}.md"] if e.get("point") else sorted((g / "points").glob("[0-9]*.md")) or [g / "points" / "1.md"]
        (g / "points").mkdir(exist_ok=True)
        for f in points:
            with open(f, "a") as fh:
                fh.write(f"\nApproved for local edits: {now()} — card {cid} version {card['version']}, plan version {e['plan_version']}\n")
        done = f"building may start: plan version {e['plan_version']} is approved for local edits"
    else:  # the post itself is the session's own tool call; the hook lets exactly this text through, once
        return True, f"Card {cid} is approved. Post it now with the {'Linear comment' if kind == 'linear-comment' else 'Slack message'} tool, with exactly the card's text; the guard lets that through once."
    mark_used(g, card)
    with open(g / "decisions.md", "a") as fh:
        fh.write(f"- {now()} [coordinator] card {cid} version {card['version']} ({kind}) done: {done}\n")
    return True, done


# ---- the PreToolUse hook ----------------------------------------------------------------------------------------
# The guard reads a shell command the way the shell would split it, then judges each command in it by the KIND of
# thing it does, never by a list of commands seen before: what it cannot place is refused with the reason.
WORDS_FIRST = {"if", "then", "else", "elif", "do", "while", "until", "!", "{", "time"}  # shell grammar before a command's name


def commands(text, nested=False):
    """Every command in a shell text, in order: its words ("w"), the files it writes to and reads from by a
    redirection ("out", "in"), whether its output is piped on ("pipe"), and whether it sits inside a substitution, a
    subshell or a quoted part ("nested"). A quoted part that holds a space is read as a command too, so
    bash -c "...", xargs sh -c '...' and "$(...)" are judged like the command they run."""
    text = text.replace("\\\n", " ").replace("`", " ; ")
    try:
        lex = shlex.shlex(text.replace("\n", " ; "), posix=True, punctuation_chars=";&|()<>")
        lex.whitespace_split, lex.commenters = True, ""
        tokens = list(lex)
    except ValueError:  # shortcut: a quote that never closes: split on spaces with no quoting, which reads more text as commands, never less
        tokens = re.findall(r"[;&|()<>]+|[^\s;&|()<>]+", text)
    out, depth, redirect = [], 0, None
    cur = {"w": [], "out": [], "in": [], "pipe": False, "nested": nested}
    for t in tokens + [";"]:
        if redirect:
            if not redirect.startswith("<<"):  # a here-document's end word and a here-string are text, not files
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
            cur = {"w": [], "out": [], "in": [], "pipe": False, "nested": nested or depth > 0}
        else:
            cur["w"].append(t)
    return out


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
GIT_TAKES_VALUE = ("-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path", "--config-env")


def git_acts(args):
    """What a git command (the words after `git`) does beyond reading and local file changes: its sub-command when it
    can create a commit, move a branch or change a remote; None when it cannot."""
    i = 0
    while i < len(args) and args[i].startswith("-"):
        i += 2 if args[i] in GIT_TAKES_VALUE else 1
    if i >= len(args):
        return None
    sub, rest = args[i], args[i + 1:]
    named = [a for a in (rest[:rest.index("--")] if "--" in rest else rest) if not a.startswith("-")]
    if sub == "fetch":  # a refspec with a colon (main:main) moves a local branch
        return sub if any(":" in a and "://" not in a and "@" not in a for a in named) else None
    if sub in GIT_READS or sub in GIT_LOCAL:
        return None
    if sub == "branch":  # listing and a new branch pass; deleting, renaming, copying or forcing one moves a branch
        return sub if flags(rest, "dDfmMcC", "--delete", "--force", "--move", "--copy") else None
    if sub == "tag":
        return sub if flags(rest, "df", "--delete", "--force") else None
    if sub in ("checkout", "switch"):  # changing branch passes; -B, -C and --orphan re-point a branch or start one with no history
        return sub if flags(rest, "BC", "--force-create", "--orphan") else None
    if sub == "reset":  # unstaging and dropping local changes pass; a reset to another commit moves the branch
        return None if not named or named[0] in ("HEAD", "@") else sub
    if sub in ("remote", "reflog"):
        return None if not named or named[0] in ("show", "get-url", "exists") else sub
    return sub


GH_READS = {"view", "list", "status", "diff", "checks", "watch"}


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


def shell_refusal(c, how):
    """Why this shell command may not run; None when it may."""
    for cmd in commands(c):
        for i, w in enumerate(cmd["w"]):  # at any place in the command, so env, sudo, xargs, timeout and the like change nothing
            name, rest = os.path.basename(w), cmd["w"][i + 1:]
            act = git_acts(rest) if name == "git" else None
            if act in ("commit", "push"):
                return f"A commit or a push runs only for a card the user approved. {how}"
            if act:
                return (f"`git {act}` can create a commit, move a branch or change a remote, and no approval card covers it, so it cannot be done from this session. "
                        "Tell the user in a note; they do it themselves. Reading (status, log, diff, show, fetch) and changes to the working files and the "
                        "staging area (add, restore, stash, checkout or switch to a branch, reset with no commit named) run as before"
                        + ("; to unstage a file use `git restore --staged <file>`." if act == "reset" else "."))
            if name == "gh" and gh_acts(rest):
                return ("Only GitHub commands that read run from this session: view, list, status, diff, checks, watch, search, and `gh api` with GET and no body. "
                        "Opening or merging a pull request, a comment, a review, or any other change to GitHub has no approval card yet, so it cannot be done from here. "
                        "Tell the user in a note; they do it themselves.")
    if re.search(r"\b(curl|wget)\b", c) and re.search(r"slack\.com|api\.linear\.app|api\.github\.com", c):
        return f"Posting goes through the Linear and Slack tools, for a card the user approved, never through the shell. {how}"
    return None


WRITES = re.compile(r">|\b(tee|sed\s+-i|mv|cp|rm|truncate|dd|install|ln|touch|chmod)\b")
# A request to Agent Smith that orders an action: the verb opens a sentence or follows a request word, and an object
# follows it ("Post a comment on the issue", "please update the status"). The same word as a name is not an order
# ("the run start times", "the update log line"), nor is a ban ("Post nothing", "do not create anything"): questions
# about runs and updates were refused by the bare word list (measured 19 Nov: 4 of 6 read-only questions).
POSTING = re.compile(r"(?:^|[.!?;:\n]\s*|\b(?:please|kindly|can you|could you|would you|will you|go ahead and|then|and)\s+)"
                     r"(?:post|comment|send|create|update|delete|merge|run|reply|publish|write|start|trigger|edit|change|close|assign)"
                     r"\s+(?:a|an|the|this|that|these|those|it|them|its|my|our|your|me|us|on|to|in)\b", re.I)


# An environment file under any usual name, as a path in a command or a tool's input: .env, .env.local, prod.env,
# env.yml, env.yaml, env.json. Not code that says process.env.NAME, and not a file that only lists the names
# (.env.example). A session may learn that such a file is there (ls, test -e, stat), and nothing more: values reach it
# only through the task's encrypted secrets.
ENV_FILE = re.compile(r"""(?:^|[\s/'"=<>(:,])((?:\.env(?:\.[\w-]+)*|[\w-]+\.env|env\.(?:ya?ml|json|toml|ini)))(?=$|[\s'";|&)<>])""", re.I)
EXISTS_ONLY = re.compile(r"\s*(?:ls|test|\[|stat)\s[^;|&`$<>]*")
ENV_WHY = ("Environment files are not opened in this task. Values reach a session only through the task's encrypted secrets "
           "(source <group folder>/secrets.sh inside the command that needs one). You may check that the file is there (ls, test -e), nothing more.")


def env_file(text):
    """The environment file this text names, or None."""
    return next((m[1] for m in ENV_FILE.finditer(str(text)) if not re.search(r"\.(example|sample|template)\b", m[1], re.I)), None)


def refuse(g, issue, group_sh, tool, ti):
    """Why this tool call may not run; None when it may."""
    how = f"Ask with an approval card: {group_sh} card {issue} <spec.json>, wait for the user's Approve, then {group_sh} do {issue} c<n>."
    if tool in ("Read", "Grep", "Edit", "Write", "MultiEdit", "NotebookEdit") and env_file(
            " ".join(str(ti.get(k) or "") for k in ("file_path", "notebook_path", "path", "glob"))):
        return ENV_WHY
    if tool == "Bash":
        c = str(ti.get("command", ""))
        if re.fullmatch(rf"\s*{re.escape(group_sh)} do {re.escape(issue)} c\d+\s*", c):
            return None
        if env_file(c) and not EXISTS_ONLY.fullmatch(c):
            return ENV_WHY
        if any(name in c for name in PROTECTED + (str(g / "cards"),)) and WRITES.search(c):
            return "The card files record the user's own answers; a session never writes them."
        return shell_refusal(c, how)
    if tool in ("Edit", "Write", "MultiEdit", "NotebookEdit"):
        path = str(ti.get("file_path") or ti.get("notebook_path") or "")
        if Path(path).name in PROTECTED or str(g / "cards") in str(Path(path).resolve()):
            return "The card files record the user's own answers; a session never writes them."
        return None
    if tool.endswith("__ask_agent_smith"):
        return ("Agent Smith is for finding and reading here. This request reads as asking it to change or post something, which only a card the user approved may do. "
                "Ask it only to find, read or explain.") if POSTING.search(str(ti.get("message", ""))) else None
    if tool == "mcp__claude_ai_Linear__save_comment":
        if any(ti.get(k) for k in ("id", "parentId", "projectId", "initiativeId", "documentId", "milestoneId", "statusUpdateId")):
            return "Only a new comment on an issue has an approval card. Editing a comment, a reply in a thread, or a comment elsewhere cannot be posted from this session."
        match = next((c for c in approved(g, "linear-comment")
                      if str(c["exact"]["issue"]).upper() == str(ti.get("issueId", "")).upper() and c["exact"]["body"] == ti.get("body")), None)
        kind = "Linear comment"
    elif tool.startswith("mcp__claude_ai_Slack__slack_s"):
        match = next((c for c in approved(g, "slack-message")
                      if c["exact"]["channel"] == ti.get("channel_id") and c["exact"]["text"] == ti.get("message")
                      and (c["exact"].get("thread_ts") or None) == (ti.get("thread_ts") or None)), None)
        kind = "Slack message"
    else:
        return None
    if match is None:
        return f"No approved card matches this {kind} word for word (same place, same text, not used before). {how}"
    mark_used(g, match)
    return None


def main(argv):
    cmd, g = argv[1], Path(argv[2])
    if cmd == "new":
        rest = argv[4:]
        out = new(g, json.loads(Path(argv[3]).read_text()), rest[rest.index("--replaces") + 1] if "--replaces" in rest else None)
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
        payload = json.load(sys.stdin)
        why = refuse(g, argv[3], argv[4], str(payload.get("tool_name", "")), payload.get("tool_input") or {})
        if why:
            print(json.dumps({"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": "deny", "permissionDecisionReason": why}}))
        return 0
    print(__doc__, file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv))
