#!/usr/bin/env python3
"""The desktop app's only door to a group: the reader the terminal talk app uses too (group_read.py), asked for as
JSON lines.

  bridge.py <issue> <group-folder>
  stdin   {"id": 1, "cmd": "state", "args": {...}}   one request per line
  stdout  {"id": 1, "result": {...}}                 one answer per line, in any order

Read only, except `send` and `answer`: each runs only on the user's own action in the window, and does what talk.py's
input line does (the same herdr call, the same rows in talk-sent.jsonl and plan-approvals.jsonl).
"""
import hashlib
import json
import os
import re
import sys
import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import unquote, urlparse

SKILL = Path(os.environ.get("CLAUDE_GROUP_SKILL", "~/.claude/skills/start-shared-space-group")).expanduser()
sys.path.insert(0, str(SKILL / "scripts"))
import viz as VZ  # noqa: E402  the picture a note may carry: what can be drawn is decided there
import filetree as FT  # noqa: E402  the task folder's files, read-only: what may be listed and read is decided there
import cards as C  # noqa: E402  approval cards of ai_sloth tasks: their form, where each stands, what an approval allows
import terms as TM  # noqa: E402  word meanings of an ai_sloth task: its own list, and which words a text uses
import group_read as R  # noqa: E402  how notes, plans, steps and diffs are read: shared with the terminal talk app
from note_words import known_terms  # noqa: E402
from talk_render import blocks  # noqa: E402  notes are one part per line; this keeps them apart in markdown
# Not shared with the terminal talk app: `send` below follows talk.py's _submit line for line (that code sits inside its
# screen class), and prompts are read by this file's own, stricter functions (numbered_of, menu_of).

TERMS = known_terms()
TERM_LIST = sorted(TERMS, key=len, reverse=True)  # decorate() numbers its term links in this order
SENDING = threading.Lock()  # one message at a time: each gets its own number


def approval(g, version):
    return next((a for a in reversed(R.jsonl(g / "plan-approvals.jsonl")) if a.get("version") == version), None)


def plan_versions(g, current):
    """Every version of the plan that was written, oldest first (group.sh keeps each in plans/<n>.md). The current one
    is always among them, also in a task made before versions were kept."""
    kept = {p["version"]: p for p in (R.read_plan(f) for f in g.glob("plans/*.md")) if p}
    if current:
        kept[current["version"]] = current
    return [kept[v] for v in sorted(kept)]


def roles_of(j):
    return [r for r in j.get("roles", R.ROLES) if r in R.ROLES] or list(R.ROLES)


def stamp(g):
    """What the group's files look like now; the same stamp means nothing to re-read (talk.py files_stamp)."""
    out = [int(datetime.now().timestamp() // 20)]
    for n in ("plan.md", "plan-approvals.jsonl", "inbox.jsonl", "talk-sent.jsonl", "prs.json", "group.json", "points", "reports",
              "cards", "card-answers.jsonl", "card-used.jsonl", "notepad.jsonl", "terms.jsonl"):
        try:
            st = (g / n).stat()
            out.append([st.st_mtime_ns, st.st_size])
        except OSError:
            out.append(None)
    return out


def started(g):
    """Has the user ever said yes to a plan, or to a point's edits? Before that the step is Pre-plan, whatever else
    the folder holds: a fresh session may list its repositories' old pull requests, some of them merged."""
    return bool(R.jsonl(g / "plan-approvals.jsonl")) or any(
        "Approved for local edits" in f.read_text(errors="replace") for f in g.glob("points/[0-9]*.md"))


def is_sloth(j):
    """A task started with ai_sloth: the user's yes is an approval card, never a typed word."""
    return j.get("front") == "ai_sloth"


CARD_KEYS = ("id", "version", "hash", "kind", "title", "why", "scope", "what_will_happen", "what_else_changes",
             "after_approve_you_will_be_asked", "exact", "state", "answered_at", "newest", "confirm", "invalid", "at")


def cards_of(g):
    """Every card version for the window, re-checked as it is read: a file that is not a valid card shows as invalid."""
    return [{k: c.get(k) for k in CARD_KEYS} for c in C.listing(g)]


def pad_entries(g):
    """The task's notepad: what the user and the sessions wrote or pinned for later, newest last; removed ones left out."""
    rows = R.jsonl(g / "notepad.jsonl")
    gone, kept = {r.get("id") for r in rows if r.get("removed")}, {}
    for r in rows:  # a later row with the same id is a change to that entry: its newest title and text, its first place
        if not r.get("removed") and r.get("id") not in gone:
            old = kept.get(r.get("id"))  # the entry keeps when and by whom it was first written
            kept[r.get("id")] = {**(old or {}), **r, **({"at": old.get("at"), "by": old.get("by")} if old else {})}
    return [{k: r.get(k) for k in ("id", "at", "by", "title", "text", "source", "files", "edited")} for r in kept.values()]


def link_terms(text, terms, index, words):
    """A note's own terms as links the window underlines (the first use of each): `term:<n>` is the term's place in
    `words`, the list of [name, meaning] the window gets with the state. Status words keep their icons."""
    text = R.decorate(text, {})
    for name in sorted(terms, key=len, reverse=True):
        if name.lower() not in index:
            index[name.lower()] = len(words)
            words.append([name, terms[name]])
        n = index[name.lower()]
        text = re.sub(rf"(?<![\w\[/-]){re.escape(name)}(?![\w\]-])", lambda m: f"[{m[0]}](term:{n})", text, count=1, flags=re.I)
    return text


def stage_times(g, agreed_at):
    """When each step began, for the window to jump there in the chat: the time its first evidence appeared (the same
    evidence stage_of reads). None where there is none yet."""
    def first(pattern, text=None):
        times = [f.stat().st_mtime for f in g.glob(pattern) if text is None or text in f.read_text(errors="replace")]
        return datetime.fromtimestamp(min(times), timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ") if times else None
    tests = [t for t in (first("reports/*-test.md"), first("reports/*-check.md")) if t]
    return [None, agreed_at, first("points/[0-9]*.md", "Approved for local edits"), first("reports/point-*-build.md"),
            min(tests) if tests else None, first("reports/full-run.md")]


def state(issue, g, since=None):
    now_stamp = json.dumps(stamp(g))  # as text: a file time in nanoseconds is too large for the window's numbers
    if since == now_stamp:
        return {"same": True}
    j = R.load(g / "group.json", {})
    task = j.get("task_title")
    plan = R.read_plan(g / "plan.md")
    agreed = approval(g, plan["version"]) if plan else None
    notes, sent = R.jsonl(g / "inbox.jsonl"), R.jsonl(g / "talk-sent.jsonl")
    asks = [n for n in notes if R.KINDS.get(n.get("kind"), ("", ""))[1]]
    items, last_line = [], None
    sloth = is_sloth(j)
    index, words = {}, []  # an ai_sloth task: each note carries its own terms, with the meaning that fits this task
    mine = {r["term"]: r["meaning"] for r in TM.store(g).values() if r.get("meaning") and r.get("status") != "dropped"} if sloth else {}
    decorate = (lambda text, own: link_terms(text, {**own, **{t: m for t, m in mine.items() if t in own}}, index, words)) if sloth \
        else (lambda text, own: R.decorate(text, TERMS))
    versions = plan_versions(g, plan)  # each version is a message in the chat, at the time it was written
    for what, x in sorted([("note", n) for n in notes] + [("you", s) for s in sent]
                          + [("plan", {"at": p["written"], "version": p["version"]}) for p in versions], key=lambda t: t[1]["at"]):
        if what == "plan":
            items.append({"type": "plan", **x})
            continue
        if what == "you":
            last_line = str(x.get("text", ""))
            items.append({"type": "you", "at": x["at"], "text": last_line, "files": x.get("files") or []})
            continue
        if x.get("kind") == "card":  # an approval card was put up here; where it stands now is in "cards"
            items.append({"type": "card", "at": x["at"], "card": x.get("card"), "version": x.get("version")})
            continue
        title, body = R.note_title(x.get("text", ""), task)
        title = title or R.KINDS.get(x.get("kind"), (str(x.get("kind", "note")),))[0].split(" ", 1)[-1]
        if x.get("from") not in (None, "coordinator"):
            title += f" · from the {x['from']}"
        items.append({"type": "note", "at": x["at"], "title": title, "body": blocks(decorate(body, x.get("terms") or {})),
                      "q": next((i + 1 for i, a in enumerate(asks) if a is x), 0),
                      "asked": x["asked"] if x.get("asked") and x["asked"] != last_line else None,
                      "report": x.get("report"), "files": x.get("files") or [],
                      # a picture is drawn only if it still passes the check it passed when the note was sent
                      "picture": x["picture"] if isinstance(x.get("picture"), dict) and not VZ.check(x["picture"]) else None})
        last_line = None
    waiting = sorted(R.open_questions(notes, sent))
    pinned = {}
    for q in waiting:
        note = asks[q - 1]
        question, why, changes, default = R.question_parts(note.get("text", ""))
        pinned[q] = {"question": question or R.note_title(note.get("text", ""), None)[0] or "A question waits for you",
                     "why": why, "changes": changes, "default": default, "at": note.get("at", ""),
                     "answer": note.get("answer") or {"type": "text", "choices": []}}  # how the window lets the user answer it
    def plan_view(p):  # an earlier version shows what was planned then; how far the work got belongs to the current one
        lead, rows, details = R.plan_parts(p["body"])
        yes = agreed if p is plan else approval(g, p["version"])
        return {"version": p["version"], "at": p["written"], "lead": blocks(decorate(lead, {t: m for t, m in TM.dictionary(g).items() if TM.W.used(t, lead) >= 0} if sloth else {})),
                "rows": rows, "details": details, "agreed": yes and yes.get("at"), "steps": point_steps(g, len(rows), bool(yes)) if p is plan else []}
    plans = [plan_view(p) for p in versions]
    plan = next((v for v in plans if plan and v["version"] == plan["version"]), None)
    # who started the group, from its name: ai_sloth (three sessions), ai-plier (one session), else claude-group
    brand, name = next(((b, issue[len(p):]) for p, b in (("sloth-", "ai_sloth"), ("ai-plier-", "ai-plier")) if issue.startswith(p)),
                       ("claude-group", issue))
    cwds = j.get("cwd") or {}
    name = j.get("name") or name  # a long id is kept whole here; the folder carries a shortened one
    return {"stamp": now_stamp, "brand": brand, "name": name, "issue": issue, "task": task,
            "cwd": cwds.get("coordinator"), "stages": R.STAGES, "stage_at": stage_times(g, agreed and agreed.get("at")), "stage": R.stage_of(g, bool(agreed)) if started(g) else 0, "plan": plan, "plans": plans,
            "items": items, "waiting": waiting, "asks": pinned, "terms": words if sloth else [[t, TERMS[t]] for t in TERM_LIST],
            "words": [{k: r.get(k) for k in ("term", "meaning", "status", "source")} for r in TM.store(g).values() if r.get("status") != "dropped"] if sloth else [],
            "sloth": is_sloth(j), "cards": cards_of(g) if is_sloth(j) else [], "pad": pad_entries(g)}


def session_dir(j):
    cwd = j.get("cwd") or {}
    return cwd.get("builder" if "builder" in roles_of(j) else "coordinator")


MODELS = {}  # terminal name → "opus · high", read once from how the session was started


def model_of(issue, j, role):
    """The model and effort a session was started with: recorded in group.json since 19 Nov, else read once from the
    session's own start command; None when neither says (a session resumed from before the record)."""
    m = (j.get("models") or {}).get(role)
    if m:
        return f"{m.get('model')} · {m.get('effort')}"
    name = f"{issue}-{role}"
    if name not in MODELS:
        try:
            argv = json.loads(R.hc("get", name) or "{}").get("argv") or []
            pick = lambda flag: argv[argv.index(flag) + 1] if flag in argv[:-1] else None
            MODELS[name] = f"{pick('--model')} · {pick('--effort')}" if pick("--model") and pick("--effort") else None
        except (ValueError, AttributeError):
            MODELS[name] = None
    return MODELS[name]


def notice_of(lines):
    """A warning the session shows in its own status area, in its own words ("Usage limit reached · limit resets
    5:10am"); None when it shows none.
    shortcut: the status area is taken to start after the last reply or tool line; a reply still being written whose
    last lines start with the warning sign would be read as one. Upgrade: read the area from the input box down."""
    last = max((i for i, l in enumerate(lines) if l.lstrip().startswith(("●", "✻", "⎿"))), default=-1)
    warn = next((l.strip() for l in lines[last + 1:] if l.strip().startswith("⚠")), None)
    return " · ".join(warn.lstrip("⚠ ").split(" · ")[:2]) if warn else None


USAGE = re.compile(r"(session\s+\d+%\s+resets\s+[^│|\n]+?)\s*[│|]\s*(weekly\s+\d+%\s+resets\s+[^│|\n]+)")


def usage_of(issue):
    """How much of the account's allowance is used, as the coordinator's own status line says it ("session 23% resets
    08:30 │ weekly 27% resets Wed 15:30"); None when its status line does not say."""
    m = USAGE.search(R.ANSI.sub("", R.hc("read", f"{issue}-coordinator") or ""))
    return f"{m[1].strip()} │ {m[2].strip()}" if m else None


def point_steps(g, n, agreed):
    """[{step, latest}] for each plan row; row i is point i (the coordinator lists the points in the plan's table, in
    order). done: decisions.md records the point checked; testing: its build report is in; building: the plan is
    agreed and its brief is written; else planned. latest: the first line under "## For the human" of its newest
    report, so the user reads the result the team wrote for them, never a screen fragment."""
    try:
        dec = (g / "decisions.md").read_text(errors="replace")
    except OSError:
        dec = ""
    out = []
    for i in range(1, n + 1):
        reps = sorted({*g.glob(f"reports/point-{i}-*.md"), *g.glob(f"reports/{i}-*.md")}, key=lambda f: f.stat().st_mtime)
        if re.search(rf"\bpoint {i} checked\b", dec):
            step = "done"
        elif any(f.name.endswith("-build.md") for f in reps):
            step = "testing"
        elif agreed and (g / "points" / f"{i}.md").exists():
            step = "building"
        else:
            step = "planned"
        out.append({"step": step, "latest": human_line(reps[-1]) if reps else ""})
    return out


def human_line(f):
    """The first line of a report's '## For the human' section, without list or bold marks; '' when it has none."""
    try:
        text = f.read_text(errors="replace")
    except OSError:
        return ""
    m = re.search(r"^## For the human\s*\n((?:\s*\n)*)([^\n#][^\n]*)", text, re.M)
    return re.sub(r"^[-*\s]+|\*\*", "", m[2]).strip()[:160] if m else ""


def team(issue, g):
    j = R.load(g / "group.json", {})
    ok, snap = R.team_snapshot(issue)
    sessions, cwds = j.get("sessions") or {}, j.get("cwd") or {}
    out = {}
    for r in roles_of(j):
        st, lines = snap[r]
        helpers = (R.session_helpers(cwds[r], sessions[r]) if sessions.get(r) and cwds.get(r) else R.screen_helpers(lines))
        out[r] = {"state": st, "glimpse": "not running" if st == "stopped" else R.glimpse(lines),
                  "helpers": [{"running": a, "what": b, "ago": None if c is None else R.ago(c)} for a, b, c in helpers[:5]],
                  "smith": R.smith_chat(cwds.get(r), sessions[r]) if sessions.get(r) else None,
                  "model": None if st == "stopped" else model_of(issue, j, r), "notice": notice_of(lines), "session": sessions.get(r),
                  "asked": R.last_asked(cwds[r], sessions[r]) if sessions.get(r) and cwds.get(r) else None}
    usage = usage_of(issue) if snap.get("coordinator", ("stopped",))[0] != "stopped" else None
    changes = R.changed_files(session_dir(j))
    # the tree of files not committed yet; a repository with none is left out. None: the folder holds no repository.
    tree = None if changes is None else R.tree_rows([(r, f) for r, f in changes if f])
    return {"ok": ok, "team": out, "links": R.group_links(g), "changes": tree, "usage": usage}


HINT = re.compile(r"\b(Esc|Enter) to (cancel|confirm|exit)\b|\bto (navigate|select)\b", re.I)  # a dialog's own key hints
CURSOR = re.compile(r"^\s*❯\s+(\S.*?)\s*$")
OPTION = re.compile(r"^\s*(?:❯\s*)?(\d+)\.\s+(\S.*?)\s*$")
ABOVE = 12  # lines above the options that say what is being asked


def run_around(lines, at, fits):
    """(first, last) of the neighbouring lines around lines[at] that fit; a blank line or a key hint ends the run."""
    ok = lambda i: 0 <= i < len(lines) and lines[i].strip() and not HINT.search(lines[i]) and fits(lines[i])
    first = last = at
    while ok(first - 1):
        first -= 1
    while ok(last + 1):
        last += 1
    return first, last


def numbered_of(lines):
    """A Claude Code prompt with numbered options: (question, [(n, label)], the lines that make this prompt).
    Only the block of options the cursor ❯ is in counts, and it must read 1, 2, 3 ...: a numbered list in the
    session's own text above is not the prompt (talk.py prompt_of takes every numbered line near the bottom)."""
    at = next((i for i in range(len(lines) - 1, -1, -1) if re.match(r"^\s*❯\s*\d+\.\s+\S", lines[i])), None)
    if at is None:
        return None
    col = OPTION.match(lines[at]).start(1)  # every option's number sits in this column
    indent = lambda l: len(l) - len(l.lstrip())
    first, last = run_around(lines, at, lambda l: (m := OPTION.match(l)) and m.start(1) == col or (not OPTION.match(l) and indent(l) > col))
    options = []
    for l in lines[first:last + 1]:
        if (m := OPTION.match(l)) and m.start(1) == col:
            options.append([m[1], m[2]])
        elif options:  # a long label that wrapped onto the next line
            options[-1][1] += " " + l.strip()
    if [n for n, _ in options] != [str(i + 1) for i in range(len(options))]:
        return None
    above = [l.strip() for l in lines[max(0, first - ABOVE):first] if l.strip()]
    asks = [l for l in above if not l.startswith(("●", "⎿"))]
    question = next((l for l in reversed(asks) if l.endswith("?")), asks[-1] if asks else "It asks you to choose")
    return question, [tuple(o) for o in options], above + [l.rstrip() for l in lines[first:last + 1]]


def menu_of(lines):
    """A Claude Code choice list without numbers: its cursor ❯ sits on one option and Enter confirms ('Is this a
    project you trust?'). Returns (all the text above the options, [(n, label)] numbered from 1 in screen order,
    the option the cursor is on, the lines that make this prompt); None when there is no such list."""
    at = next((i for i in range(len(lines) - 1, 0, -1)
               if CURSOR.match(lines[i]) and not OPTION.match(lines[i]) and not R.RULE.match(lines[i - 1])), None)
    if at is None:
        return None
    col = CURSOR.match(lines[at]).start(1)  # every option's text starts in the cursor line's text column
    first, last = run_around(lines, at, lambda l: len(l) - len(l.lstrip()) == col and not l.lstrip().startswith("❯"))
    if last == first:
        return None
    rule = max((i for i in range(first) if R.RULE.match(lines[i])), default=max(0, first - ABOVE) - 1)
    above = [l.strip() for l in lines[rule + 1:first] if l.strip()]
    labels = [CURSOR.match(l)[1] if i == at else l.strip() for i, l in enumerate(lines[first:last + 1], first)]
    return ("\n".join(above) or "It asks you to choose", [(str(i + 1), label) for i, label in enumerate(labels)], at - first + 1,
            above + [l.rstrip() for l in lines[first:last + 1]])


def squeezed(lines):
    """The lines with each run of empty rows cut to one, and herdr's own remark about the screen left out. A tall
    terminal leaves dozens of empty rows between a question and the bottom of the screen; counted as lines, they
    pushed the question out of the part the window reads."""
    out = []
    for l in lines:
        bare = R.ANSI.sub("", l).strip()
        if bare.startswith("[hc] ") or (not bare and (not out or not R.ANSI.sub("", out[-1]).strip())):
            continue
        out.append(l)
    return out


def running(issue, role):
    """Is this role's terminal alive? herdr keeps the last screen of an ended terminal and still hands it out, so a
    screen alone never shows that: a session killed at a prompt would look as if it were still asking."""
    try:
        live = json.loads(R.hc("ls", "--json", "--label", f"group={issue}") or "{}").get("terminals", [])
    except (ValueError, AttributeError):
        return False
    return any(t.get("name") == f"{issue}-{role}" and t.get("state") in (None, "live") for t in live)


def prompt_on(issue, role):
    """(the session's screen, its prompt or None). Both are empty for a session that is not running. A prompt: {"id", "question", "options": [(n, label)], "keys":
    {n: the keys that choose n}}: the option's own number for a numbered prompt, arrow keys then Enter for a cursor
    list. The id names this very prompt (its question, its options and the lines above them): two prompts with the
    same choices still differ, so an answer can never land on a prompt the user did not see."""
    if not running(issue, role):
        return "", None
    raw = R.hc("read", "--lines", "300", f"{issue}-{role}") or ""
    if not R.at_prompt(raw):
        return raw, None
    lines = squeezed([R.ANSI.sub("", l) for l in raw.rstrip().splitlines()])[-60:]
    if p := numbered_of(lines):
        question, options, block = p
        found = {"question": question, "options": options, "keys": {n: [n] for n, _ in options}}
    elif m := menu_of(lines):
        question, options, cursor, block = m
        found = {"question": question, "options": options, "menu": True,
                 "keys": {n: ["down" if int(n) > cursor else "up"] * abs(int(n) - cursor) + ["enter"] for n, _ in options}}
    else:
        return raw, None
    return raw, {"id": hashlib.sha1("\n".join(block).encode()).hexdigest()[:16], **found}


def peek(issue, g, role):
    raw, p = prompt_on(issue, role)
    lines = squeezed(R.mirror_lines(raw))
    while lines and not R.ANSI.sub("", lines[0]).strip():  # a young session's screen starts with empty rows
        lines.pop(0)
    return {"lines": lines, "prompt": p and {k: p[k] for k in p if k != "keys"}}


def diff(issue, g, repo, path, letter="M"):
    if repo not in [str(r) for r in R.repositories(session_dir(R.load(g / "group.json", {})))]:
        return {"error": "not one of this group's repositories"}
    rows = R.diff_lines(R.file_diff(repo, path, letter))
    add, rem = sum(r[2] == "+" for r in rows), sum(r[2] == "-" for r in rows)
    rows = rows[1:] if rows and rows[0][2] == "@" else rows  # a hunk break only between hunks
    left, right = R.side_by_side(rows)
    return {"one": [(o if s != "+" else n, s, t) for o, n, s, t in rows], "left": left, "right": right, "add": add, "rem": rem}


def attached(files):
    """The line that tells a session which files the user attached: full paths it can open with its Read tool."""
    parts = []
    for f in files or []:
        frames = f.get("frames") or []
        parts.append(f"{f.get('kind', 'file')} {f['path']}"
                     + (f" (still frames from it, in order: {', '.join(frames)})" if frames else ""))
    return f"\n[attached by the user, open each with the Read tool: {'; '.join(parts)}]" if parts else ""


def record(g, name, row):
    with open(g / name, "a") as fh:
        fh.write(json.dumps(row) + "\n")


def send(issue, g, line, files=None, role=None, smith=False, plan_version=None):
    """talk.py _submit: a line to a team member's session, a yes to the plan the user is looking at, or a message
    to the coordinator. Returns {"ok", "status"}; nothing is recorded unless herdr took the line."""
    line, extra = line.strip(), attached(files)
    row = {"at": R.now(), "text": line, **({"files": files} if files else {})}
    to = role or "coordinator"
    sloth = is_sloth(R.load(g / "group.json", {}))
    with SENDING:
        if sloth and not role and R.is_approval(line):  # a typed yes approves nothing in an ai_sloth task
            waiting = [c for c in C.listing(g) if c["state"] == "waiting" and c["newest"]]
            if waiting:
                return {"ok": False, "status": f"Not sent: a typed yes approves nothing here. Use Approve on the card ({waiting[0]['title']})."}
        # a line is pasted and entered: at a question of the session's own it would confirm whatever is highlighted
        if R.at_prompt(R.hc("read", f"{issue}-{to}") or ""):
            return {"ok": False, "status": f"Not sent: the {to} waits at a question of its own. Answer that first"
                    + (" with a button above." if role else ": click the amber line at the top.")}
        if role:
            text = f"[from the user] ask Agent Smith: {line}" if smith else f"[from the user] {line}"
            ok = R.hc_ok("send", f"{issue}-{role}", text + extra)
            return {"ok": ok, "status": (f"Sent to the {role}" + (" for Agent Smith." if smith else ".")) if ok else
                    f"Not sent: the {role} is not running, or its session could not be reached."}
        p = R.read_plan(g / "plan.md")
        n = len(R.jsonl(g / "talk-sent.jsonl")) + 1  # the coordinator answers message n with a note marked re:n
        if not sloth and p and not approval(g, p["version"]) and R.is_approval(line):
            if plan_version is None:  # the window was not showing the plan: a yes there is not a yes to the plan
                return {"ok": False, "status": "Not sent as a yes: the plan is not on your screen. Press Esc for the chat, read the plan, then type yes."}
            if plan_version != p["version"]:  # changed under the user's eyes: never approve unseen text
                return {"ok": False, "status": f"The plan just changed to version {p['version']}. Read it, then type yes again."}
            msg = f"[from the user, message {n}] yes — approves plan version {p['version']}"
            if line.lower().strip(" .!") not in ("yes", "go"):
                msg += f' (their words: "{line}")'
            if not R.hc_ok("send", f"{issue}-coordinator", msg + extra):
                return {"ok": False, "status": "Not sent: the coordinator is not running, or its session could not be reached. The plan is not agreed."}
            record(g, "plan-approvals.jsonl", {"version": p["version"], "at": R.now(), "text": line})
            record(g, "talk-sent.jsonl", row)
            return {"ok": True, "status": f"Plan version {p['version']} agreed and sent to the coordinator."}
        ok = R.hc_ok("send", f"{issue}-coordinator", f"[from the user, message {n}] {line}" + extra)
        if ok:
            record(g, "talk-sent.jsonl", row)
        return {"ok": ok, "status": "Sent to the coordinator." if ok else
                "Not sent: the coordinator is not running, or its session could not be reached."}


def answer_question(issue, g, q, picked=None, text=""):
    """The user answers a waiting question in its own box: the choices they ticked and what they typed go to the
    coordinator as one line that names the question (Q2: ...), which is what marks it answered."""
    notes, sent = R.jsonl(g / "inbox.jsonl"), R.jsonl(g / "talk-sent.jsonl")
    asks = [n for n in notes if R.KINDS.get(n.get("kind"), ("", ""))[1]]
    if q not in R.open_questions(notes, sent):
        return {"ok": False, "status": f"Not sent: question {q} is answered already, or is no longer there."}
    form = asks[q - 1].get("answer") or {"type": "text", "choices": []}
    picked, text = [str(p) for p in picked or []], str(text or "").strip()
    if any(p not in form["choices"] for p in picked) or (form["type"] == "one" and len(picked) > 1):
        return {"ok": False, "status": "Not sent: pick from the choices the question shows."}
    if not picked and not text:
        return {"ok": False, "status": "Choose or type an answer first."}
    return send(issue, g, f"Q{q}: " + "; ".join(picked) + (" — " if picked and text else "") + text)


def card_answer(issue, g, id, version, hash, choice, text=""):
    """The user's own click on a card: Approve, Change or Reject. Recorded only for the newest version, with the very
    content that was on screen (hash), and only once. The record is the user's act: it stays even when the coordinator
    cannot be told right now."""
    text = str(text or "").strip()
    with SENDING:
        card = next((c for c in C.listing(g) if c["id"] == id and c["version"] == version), None)
        if not card or card["invalid"] or not card["newest"] or card["hash"] != hash or card["state"] != "waiting":
            return {"ok": False, "status": "Not recorded: this card changed or was answered already. Look at the card that is on screen now."}
        if choice not in ("approve", "change", "reject"):
            return {"ok": False, "status": "Not recorded: the answer is Approve, Change or Reject."}
        if choice == "change" and not text:
            return {"ok": False, "status": "Say what to change, then press Change again."}
        record(g, "card-answers.jsonl", {"id": id, "version": version, "hash": hash, "kind": card["kind"], "choice": choice,
                                         "text": text, "at": R.now(), "by": "window"})
        if choice == "approve" and card["kind"] == "implement":  # the plan's yes, where every reader of the plan looks for it
            record(g, "plan-approvals.jsonl", {"version": card["exact"]["plan_version"], "at": R.now(), "text": f"approved card {id} version {version}"})
        words = {"approve": "Approve", "change": f"Change: {text}", "reject": f"Reject: {text}" if text else "Reject"}[choice]
        told = not R.at_prompt(R.hc("read", f"{issue}-coordinator") or "") and R.hc_ok(
            "send", f"{issue}-coordinator", f"[from the user, card {id} version {version} ({card['kind']})] {words}")
        did = {"approve": "Approved", "change": "Change asked", "reject": "Rejected"}[choice]
        return {"ok": True, "told": told, "status": f"{did}: {card['title']}." + (
            "" if told else " Your answer is recorded, but the coordinator could not be told right now; it sees it when it lists the cards.")}


def term_mark(issue, g, term, status):
    """The user's own answer to one of the task's words: ok (fine, keep using it) or dropped (do not use this word)."""
    with SENDING:
        if not TM.mark(g, status, term):
            return {"ok": False, "status": "That word is not in this task's list."}
    return {"ok": True, "status": f'"{term}" is fine to use.' if status == "ok" else f'"{term}" will not be used again: a note that uses it is refused.'}


def pad_add(issue, g, title="", text="", source=None, files=None):
    """The user writes or pastes on the task's notepad, or pins a chat note to it. With no title, the first line of
    the text is the title; pictures and files pasted with it are kept beside it."""
    title, text = str(title or "").strip(), str(text or "").strip()
    if not text and not files:
        return {"ok": False, "status": "There is nothing to save yet: write or paste something first."}
    title = title or next((l.strip().lstrip("#*- ").strip() for l in text.splitlines() if l.strip()), "") or f"Pasted {files[0]['name']}"
    with SENDING:
        entry = {"id": f"n{len(R.jsonl(g / 'notepad.jsonl')) + 1}", "at": R.now(), "by": "you", "title": title[:120], "text": text}
        record(g, "notepad.jsonl", {**entry, **({"source": source} if source else {}), **({"files": files} if files else {})})
    return {"ok": True, "id": entry["id"], "status": f"Saved on the notepad: {entry['title']}."}


def pad_edit(issue, g, id, title="", text=""):
    """The user changes a notepad entry: a new row with its id; readers take the newest title and text."""
    title, text = str(title or "").strip(), str(text or "").strip()
    if not text:
        return {"ok": False, "status": "There is nothing to save: the entry would be empty. Remove it instead."}
    with SENDING:
        old = next((e for e in pad_entries(g) if e["id"] == id), None)
        if not old:
            return {"ok": False, "status": "That notepad entry is gone already."}
        record(g, "notepad.jsonl", {"id": id, "at": R.now(), "edited": R.now(), "edited_by": "you", "title": (title or old["title"])[:120], "text": text})
    return {"ok": True, "id": id, "status": "Saved the change on the notepad."}


def pad_remove(issue, g, id):
    with SENDING:
        if not any(e["id"] == id for e in pad_entries(g)):
            return {"ok": False, "status": "That notepad entry is gone already."}
        record(g, "notepad.jsonl", {"id": id, "at": R.now(), "removed": True})
    return {"ok": True, "status": "Removed from the notepad."}


def answer(issue, g, role, n, prompt_id):
    """The user's own click on one choice of a session's prompt. Sent only while the very prompt the window showed
    (prompt_id) is still on that session's screen."""
    if not running(issue, role):
        return {"ok": False, "status": f"Not sent: the {role} is not running."}
    _, p = prompt_on(issue, role)
    label = dict(p["options"]).get(str(n)) if p and p["id"] == prompt_id else None
    if label is None:
        return {"ok": False, "status": "Not sent: that prompt is no longer on its screen."}
    ok = R.hc_ok("keys", f"{issue}-{role}", *p["keys"][str(n)])
    return {"ok": ok, "status": f"You answered: {n}. {label}" if ok else "Not sent: the session could not be reached."}


def task_folder(g):
    return (R.load(g / "group.json", {}).get("cwd") or {}).get("coordinator")


def files_list(issue, g, sub=""):
    """One level of the task's folder, for the window's Files tree. A refusal comes back as a sentence to show."""
    folder = task_folder(g)
    if not folder:
        return {"error": "This task has no folder to show."}
    try:
        return {"entries": FT.entries(folder, sub)}
    except ValueError as e:
        return {"error": str(e)}


def files_read(issue, g, path):
    """One file of the task's folder, read-only."""
    folder = task_folder(g)
    if not folder:
        return {"error": "This task has no folder to show."}
    try:
        return FT.read(folder, path)
    except ValueError as e:
        return {"error": str(e)}


def doc_read(issue, g, path):
    """A text file a note links to (a report), read-only: looked for in the task's own notes folder, then in the folder
    the team works in. The same refusals as the Files tree apply in both."""
    path = str(path)
    if path.startswith("file://"):
        path = unquote(urlparse(path).path)
    said = "This task has no folder to show."
    for folder in (g, task_folder(g)):
        if folder:
            try:
                return FT.read(folder, path)
            except ValueError as e:
                said = str(e)
    return {"error": said}


def tasks(issue, g):
    """Every ai_sloth task kept beside this one: its id, the folder it works in, and where its sessions stand:
    stopped (none runs), asks (one waits at a question of its own), running (one is working) or idle."""
    out = []
    for d in sorted(g.parent.glob("sloth-*")):
        j = R.load(d / "group.json", {})
        if not isinstance(j, dict) or j.get("front") != "ai_sloth":
            continue
        try:
            live = [t for t in json.loads(R.hc("ls", "--json", "--label", f"group={d.name}") or "{}").get("terminals", [])
                    if t.get("state") in (None, "live")]
        except (ValueError, AttributeError):
            live = []
        states = [(t.get("status") or {}).get("state") if isinstance(t.get("status"), dict) else t.get("status") for t in live]
        out.append({"issue": d.name, "id": j.get("name") or d.name[len("sloth-"):], "folder": str(d), "cwd": (j.get("cwd") or {}).get("coordinator"),
                    "title": j.get("task_title"),
                    "state": "stopped" if not live else "asks" if "blocked" in states else "running" if "working" in states else "idle"})
    return {"tasks": out}


COMMANDS = {"state": state, "team": team, "peek": peek, "diff": diff, "send": send, "answer": answer,
            "card_answer": card_answer, "answer_question": answer_question, "pad_add": pad_add, "pad_remove": pad_remove, "pad_edit": pad_edit,
            "term_mark": term_mark, "files_list": files_list, "files_read": files_read, "doc_read": doc_read, "tasks": tasks}


def main():
    issue, g = sys.argv[1], Path(sys.argv[2])
    out = threading.Lock()

    def run(line):
        rid = None
        try:
            req = json.loads(line)
            rid = req.get("id")
            res = COMMANDS[req["cmd"]](issue, g, **(req.get("args") or {}))  # a command's own inputs stay apart from the request's number
        except Exception as e:  # noqa: BLE001  one bad request never ends the bridge
            res = {"error": f"{type(e).__name__}: {e}"}
        with out:
            sys.stdout.write(json.dumps({"id": rid, "result": res}) + "\n")  # the answer's own fields stay apart from the request's number
            sys.stdout.flush()

    with ThreadPoolExecutor(6) as pool:  # a slow herdr call never holds up reading the files
        for line in sys.stdin:
            if line.strip():
                pool.submit(run, line)


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main()
