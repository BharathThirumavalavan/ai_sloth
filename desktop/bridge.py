#!/usr/bin/env python3
"""The desktop app's only door to a group: the reader the terminal talk app uses too (group_read.py), asked for as
JSON lines.

  bridge.py <issue> <group-folder>
  stdin   {"id": 1, "cmd": "state", "args": {...}}   one request per line
  stdout  {"id": 1, "result": {...}}                 one answer per line, in any order

Read only, except `send`, `answer` and the Files editor's `files_write` and `files_new`: each runs only on the user's
own action in the window. What a line does is
decided where the terminal talk app's input line is decided (group_read user_line).
"""
import hashlib
import json
import os
import re
import subprocess
import sys
import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import unquote, urlparse

SKILL = Path(os.environ.get("CLAUDE_GROUP_SKILL", "~/.claude/skills/start-shared-space-group")).expanduser()
sys.path.insert(0, str(SKILL / "scripts"))
import viz as VZ  # noqa: E402  the picture a note may carry: what can be drawn is decided there
import filetree as FT  # noqa: E402  the task folder's files: what may be listed, read and written is decided there
import cards as C  # noqa: E402  approval cards of ai_sloth tasks: their form, where each stands, what an approval allows
import terms as TM  # noqa: E402  word meanings of an ai_sloth task: its own list, and which words a text uses
import group_read as R  # noqa: E402  how notes, plans, steps and diffs are read: shared with the terminal talk app
from note_words import known_terms  # noqa: E402
from talk_render import blocks  # noqa: E402  notes are one part per line; this keeps them apart in markdown

TERMS = known_terms()
TERM_LIST = sorted(TERMS, key=len, reverse=True)  # decorate() numbers its term links in this order
SENDING = threading.Lock()  # one message at a time: each gets its own number


def plan_versions(g, current):
    """Every version of the plan that was written, oldest first (group.sh keeps each in plans/<n>.md). The current one
    is always among them, also in a task made before versions were kept."""
    kept = {p["version"]: p for p in (R.read_plan(f) for f in g.glob("plans/*.md")) if p}
    if current:
        kept[current["version"]] = current
    return [kept[v] for v in sorted(kept)]


def started(g):
    """Has the user ever said yes to a plan, or to a point's edits? Before that the step is Pre-plan, whatever else
    the folder holds: a fresh session may list its repositories' old pull requests, some of them merged."""
    return bool(R.jsonl(g / "plan-approvals.jsonl")) or any(
        "Approved for local edits" in f.read_text(errors="replace") for f in g.glob("points/[0-9]*.md"))


def is_sloth(j):
    """A task started with ai_sloth: the user's yes is an approval card, never a typed word."""
    return j.get("front") == "ai_sloth"


CARD_KEYS = ("id", "version", "hash", "kind", "title", "why", "scope", "what_will_happen", "what_else_changes",
             "after_approve_you_will_be_asked", "exact", "state", "answered_at", "newest", "confirm", "invalid", "at", "auto")


def cards_of(g):
    """Every card version for the window, re-checked as it is read: a file that is not a valid card shows as invalid."""
    return [{k: c.get(k) for k in CARD_KEYS} for c in C.listing(g)]


def pad(g, *args):
    """One `group.sh pad` call for this task: (it worked, what it said). The notepad's rules live there, one set for
    the window and the sessions: which id a new entry gets, how a change and a removal are read, one writer at a time."""
    r = subprocess.run([str(SKILL / "scripts" / "group.sh"), "pad", g.name, *args], capture_output=True, text=True, timeout=30,
                       env={**os.environ, "SHARED_SPACE_ROOT": str(g.parent)})
    return r.returncode == 0, (r.stdout if r.returncode == 0 else r.stderr or r.stdout).strip()


def pad_entries(g):
    """The task's notepad: what the user and the sessions wrote or pinned for later, newest last; removed ones left out."""
    ok, out = pad(g, "json")
    return [{k: r.get(k) for k in ("id", "at", "by", "title", "text", "source", "files", "edited")} for r in json.loads(out)] if ok else []


GONE = "That notepad entry is gone already."


def pad_said(ok, out, done):
    """The window's answer to a change of the notepad: its own words when it worked or the entry is gone, else what
    the command said."""
    return {"ok": ok, "status": done if ok else GONE if "there is no entry" in out else out}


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


def stage_times(g, agreed_at, steps):
    """When each step began, for the window to jump there in the chat: the time its sign first showed (the same
    signs stage_of reads). None where there is none yet, or where the sign has no time of its own."""
    times = [R.sign_time(g, s["when"], agreed_at) for s in steps]
    return [t if isinstance(t, str) else None for t in times]


def team_words(text, own):
    """A note of a claude-group or ai-plier task: the team's shared words become links, whatever terms the note carries."""
    return R.decorate(text, TERMS)


REPORT_OF = re.compile(r"^point-(\d+)-(build|check)\.md$")
REPORT_DID = {"build": ("builder", "finished building"), "check": ("tester", "finished checking")}


def report_events(g):
    """A line for the chat each time the builder or tester writes a point's report, at the time it was written: the
    user sees what happened when the session goes idle, not only once the coordinator writes about it."""
    out, seen_file = [], g / "reports-seen.json"
    seen = R.load(seen_file, {})
    seen = seen if isinstance(seen, dict) else {}  # a broken file must not stop the chat from reading
    was = dict(seen)
    for f in g.glob("reports/point-*-*.md"):
        m = REPORT_OF.match(f.name)
        if not m:
            continue
        try:
            at = datetime.fromtimestamp(f.stat().st_mtime, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        except OSError:
            continue
        at = seen.setdefault(f.name, at)  # a rewrite keeps the line where it first showed; only its summary changes
        who, did = REPORT_DID[m[2]]
        out.append({"at": at, "who": who, "did": did, "point": int(m[1]), "summary": human_line(f), "report": f"reports/{f.name}"})
    if seen != was:
        try:
            tmp = seen_file.with_suffix(".tmp")
            tmp.write_text(json.dumps(seen))
            os.replace(tmp, seen_file)  # whole or not at all: a half-written file is never read
        except OSError:
            pass  # read-only folder: the times fall back to the files' own
    return out


def chat_items(notes, sent, versions, asks, task, decorate, reports=(), perms=()):
    """The chat in time order: notes, the user's lines, approval cards, each plan version at the time it was written,
    and each point report the builder or tester wrote (report_events)."""
    items, last_line = [], None
    for what, x in sorted([("note", n) for n in notes] + [("you", s) for s in sent] + [("report", r) for r in reports]
                          + [("plan", {"at": p["written"], "version": p["version"]}) for p in versions]
                          + [("permission", p) for p in perms], key=lambda t: t[1]["at"]):
        if what == "permission":  # a session's permission prompt; where it stands now is in "perms"
            items.append({"type": "permission", "at": x["at"], "id": x["id"]})
            continue
        if what == "report":
            items.append({"type": "report", **x})
            continue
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
        title, body = R.note_heading(x, task)
        body = re.sub(r"\n?\**Nothing needed\.?\**\s*$", "", body.rstrip())  # an info note's closing "Nothing needed" says nothing
        items.append({"type": "note", "at": x["at"], "title": title, "body": blocks(decorate(body, x.get("terms") or {})),
                      "q": next((i + 1 for i, a in enumerate(asks) if a is x), 0),
                      "asked": x["asked"] if x.get("asked") and x["asked"] != last_line else None,
                      "report": x.get("report"), "files": x.get("files") or [],
                      # a picture is drawn only if it still passes the check it passed when the note was sent
                      "picture": x["picture"] if isinstance(x.get("picture"), dict) and not VZ.check(x["picture"]) else None})
        last_line = None
    return items


_said_cache = {}


def coordinator_said(j, tail=131072):
    """(at, text) of what the coordinator last wrote in its own terminal, when it has finished its turn: the newest
    assistant text of its Claude transcript, read from the file's end only. None while it works, or with no transcript."""
    sid, cwd = (j.get("sessions") or {}).get("coordinator"), (j.get("cwd") or {}).get("coordinator")
    if not sid:
        return None
    path = R.PROJECTS / re.sub(r"[^A-Za-z0-9]", "-", str(cwd)) / f"{sid}.jsonl"
    if not path.exists():
        path = next(R.PROJECTS.glob(f"*/{sid}.jsonl"), path)
    try:
        st = path.stat()
    except OSError:
        return None
    key = (str(path), st.st_mtime_ns, st.st_size)
    if key not in _said_cache:
        _said_cache.clear()
        with open(path, "rb") as fh:
            fh.seek(max(0, st.st_size - tail))
            rows = fh.read().decode(errors="replace").splitlines()[1 if st.st_size > tail else 0:]
        _said_cache[key] = _last_said(rows)
    return _said_cache[key]


def _last_said(rows):
    for l in reversed(rows):
        try:
            d = json.loads(l)
        except ValueError:
            continue
        if d.get("type") == "user" and not d.get("isMeta"):
            return None  # handed something (a line or a tool result) after its last words: it is working
        if d.get("type") != "assistant":
            continue
        m = d.get("message") or {}
        text = "\n\n".join(x.get("text", "") for x in m.get("content") or [] if isinstance(x, dict) and x.get("type") == "text").strip()
        if m.get("stop_reason") != "end_turn" or not text:
            return None  # mid-turn (a tool call, or still streaming)
        at = str(d.get("timestamp") or "")
        return (at[:19] + "Z", text) if at else None
    return None


def add_said(items, said, notes, sent):
    """The coordinator answered the user's newest line in its own terminal, not with a note: its words join the chat
    after that line, so the user sees the answer. Nothing once a note came after the line."""
    if not said or not sent:
        return items
    line = str(sent[-1].get("at", ""))
    if said[0] <= line or any(str(n.get("at", "")) > line for n in notes):
        return items
    return sorted(items + [{"type": "said", "at": said[0], "text": blocks(said[1])}], key=lambda i: str(i["at"]))


def waiting_questions(notes, sent, asks):
    """{question number: what the window shows for it} of the questions still waiting for the user."""
    pinned = {}
    for q in sorted(R.open_questions(notes, sent)):
        note = asks[q - 1]
        question, why, changes, default = R.question_parts(note.get("text", ""))
        pinned[q] = {"question": question or R.note_title(note.get("text", ""), None)[0] or "A question waits for you",
                     "why": why, "changes": changes, "default": default, "at": note.get("at", ""),
                     "answer": note.get("answer") or {"type": "text", "choices": []}}  # how the window lets the user answer it
    return pinned


def plan_views(g, versions, plan, agreed, decorate, sloth):
    """Every plan version for the window. An earlier version shows what was planned then; how far the work got
    belongs to the current one."""
    def view(p):
        lead, rows, details = R.plan_parts(p["body"])
        yes = agreed if p is plan else R.approval(g, p["version"])
        return {"version": p["version"], "at": p["written"], "lead": blocks(decorate(lead, {t: m for t, m in TM.dictionary(g).items() if TM.W.used(t, lead) >= 0} if sloth else {})),
                "rows": rows, "details": details, "agreed": yes and yes.get("at"), "steps": point_steps(g, len(rows), bool(yes)) if p is plan else []}
    return [view(p) for p in versions]


def state(issue, g, since=None):
    j = R.load(g / "group.json", {})
    said = coordinator_said(j) if is_sloth(j) else None
    # as text: a file time in nanoseconds is too large for the window's numbers; the coordinator's last words count too
    now_stamp = json.dumps(R.files_stamp(g) + [said and said[0]])
    if since == now_stamp:
        return {"same": True}
    task = j.get("task_title")
    plan = R.read_plan(g / "plan.md")
    agreed = R.approval(g, plan["version"]) if plan else None
    notes, sent = R.jsonl(g / "inbox.jsonl"), R.jsonl(g / "talk-sent.jsonl")
    asks = [n for n in notes if R.KINDS.get(n.get("kind"), ("", ""))[1]]
    sloth = is_sloth(j)
    index, words = {}, []  # an ai_sloth task: each note carries its own terms, with the meaning that fits this task
    mine = {r["term"]: r["meaning"] for r in TM.store(g).values() if r.get("meaning") and r.get("status") != "dropped"} if sloth else {}

    def task_words(text, own):
        return link_terms(text, {**own, **{t: m for t, m in mine.items() if t in own}}, index, words)
    decorate = task_words if sloth else team_words
    versions = plan_versions(g, plan)  # each version is a message in the chat, at the time it was written
    perms = C.permission_cards(g) if sloth else []
    items = add_said(chat_items(notes, sent, versions, asks, task, decorate, report_events(g) if sloth else (), perms), said, notes, sent)
    pinned = waiting_questions(notes, sent, asks)
    plans = plan_views(g, versions, plan, agreed, decorate, sloth)
    plan = next((v for v in plans if plan and v["version"] == plan["version"]), None)
    # who started the group, from its name: ai_sloth (three sessions), ai-plier (one session), else claude-group
    brand, name = next(((b, issue[len(p):]) for p, b in (("sloth-", "ai_sloth"), ("ai-plier-", "ai-plier")) if issue.startswith(p)),
                       ("claude-group", issue))
    cwds = j.get("cwd") or {}
    name = j.get("name") or name  # a long id is kept whole here; the folder carries a shortened one
    shown = R.SET.for_task(g)  # the steps and side bar of the task's preset, changed by the task's own overrides
    return {"stamp": now_stamp, "brand": brand, "name": name, "issue": issue, "task": task,
            "cwd": cwds.get("coordinator"), "stages": [x["name"] for x in shown["steps"]], "stage_when": [x["when"] if isinstance(x["when"], str) else "file" for x in shown["steps"]],
            "stage_at": stage_times(g, agreed and agreed.get("at"), shown["steps"]), "stage": R.stage_of(g, bool(agreed), shown["steps"]) if started(g) else 0,
            "preset": shown["preset"], "side_bar": shown["side_bar"], "permissions": shown["permissions"], "settings_problem": shown["problem"], "plan": plan, "plans": plans,
            "items": items, "waiting": sorted(pinned), "asks": pinned, "terms": words if sloth else [[t, TERMS[t]] for t in TERM_LIST],
            "words": [{k: r.get(k) for k in ("term", "meaning", "status", "source")} for r in TM.store(g).values() if r.get("status") != "dropped"] if sloth else [],
            "sloth": sloth, "cards": cards_of(g) if sloth else [], "perms": perms, "pad": pad_entries(g)}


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
    """[{step, latest}] for each plan row, from the point that covers it (group_read row_points). done: decisions.md records the
    point checked; testing: its build report is in; building: the plan is agreed and its brief is written; else
    planned. latest: the first line under "## For the human" of its newest report, so the user reads the result the
    team wrote for them, never a screen fragment."""
    try:
        dec = (g / "decisions.md").read_text(errors="replace")
    except OSError:
        dec = ""
    out = []
    for i in R.row_points(g, n).values():
        if i is None:  # a row no point covers yet
            out.append({"step": "planned", "latest": "", "point": None})
            continue
        reps = sorted({*g.glob(f"reports/point-{i}-*.md"), *g.glob(f"reports/{i}-*.md")}, key=lambda f: f.stat().st_mtime)
        if re.search(rf"\bpoint {i} checked\b", dec):
            step = "done"
        elif any(f.name.endswith("-build.md") for f in reps):
            step = "testing"
        elif agreed and (g / "points" / f"{i}.md").exists():
            step = "building"
        else:
            step = "planned"
        out.append({"step": step, "latest": human_line(reps[-1]) if reps else "", "point": i})
    return out


def human_line(f):
    """The first line of a report's '## For the human' section, without list or bold marks; '' when it has none."""
    try:
        text = f.read_text(errors="replace")
    except OSError:
        return ""
    m = re.search(r"^## For the human[ \t]*\n((?:[ \t]*\n)*)([^\n#][^\n]*)", text, re.M)  # no nested open-ended runs: linear time
    return re.sub(r"^[-*\s]+|\*\*", "", m[2]).strip()[:160] if m else ""


def team(issue, g):
    j = R.load(g / "group.json", {})
    ok, snap = R.team_snapshot(issue, R.roles_of(j))
    sessions, cwds, agents = j.get("sessions") or {}, j.get("cwd") or {}, j.get("agents") or {}
    out = {}
    for r in R.roles_of(j):
        st, lines = snap[r]
        helpers = (R.session_helpers(cwds[r], sessions[r]) if sessions.get(r) and cwds.get(r) else R.screen_helpers(lines))
        out[r] = {"state": st, "glimpse": "not running" if st == "stopped" else R.glimpse(lines),
                  "helpers": [{"running": a, "what": b, "ago": None if c is None else R.ago(c)} for a, b, c in helpers[:5]],
                  "smith": R.smith_chat(cwds.get(r), sessions[r]) if sessions.get(r) else None,
                  "model": None if st == "stopped" else model_of(issue, j, r), "notice": notice_of(lines), "session": sessions.get(r),
                  "asked": R.last_asked(cwds[r], sessions[r]) if sessions.get(r) and cwds.get(r) else None,
                  # kind: the role card it works under (readonly, tester, builder ...); member: the user added it to this running task
                  "kind": "coordinator" if j.get("card") == "solo" and r == "coordinator" else str((agents.get(r) or {}).get("role") or r),
                  "member": bool((agents.get(r) or {}).get("member"))}
    # the user's plain shells in the task's folder (group.sh terminal): not Claude sessions, so only their name and whether open
    names = [t for t in j.get("terminals") or [] if isinstance(t, str) and re.fullmatch(r"[a-z][a-z0-9]{0,10}", t)]
    live = R.live_terminals(issue)[1] if names else {}
    terminals = [{"name": t, "kind": "terminal", "state": "running" if f"{issue}-{t}" in live else "stopped"} for t in names]
    usage = usage_of(issue) if snap.get("coordinator", ("stopped",))[0] != "stopped" else None
    changes = R.changed_files(R.session_dir(j))
    # the tree of files not committed yet; a repository with none is left out. None: the folder holds no repository.
    tree = None if changes is None else R.tree_rows([(r, f) for r, f in changes if f])
    return {"ok": ok, "team": out, "terminals": terminals, "links": R.group_links(g), "changes": tree, "usage": usage}


def running(issue, role):
    """Is this role's terminal alive? A session killed at a prompt would otherwise look as if it were still asking."""
    return f"{issue}-{role}" in R.live_terminals(issue)[1]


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
    lines = R.prompt_lines(raw)
    if p := R.numbered_of(lines):
        question, options, block = p
        found = {"question": question, "options": options, "keys": {n: [n] for n, _ in options}}
    elif m := R.menu_of(lines):
        question, options, cursor, block = m
        found = {"question": question, "options": options, "menu": True,
                 "keys": {n: ["down" if int(n) > cursor else "up"] * abs(int(n) - cursor) + ["enter"] for n, _ in options}}
    else:
        return raw, None
    return raw, {"id": hashlib.sha1("\n".join(block).encode()).hexdigest()[:16], **found}


def peek(issue, g, role):
    raw, p = prompt_on(issue, role)
    lines = R.squeezed(R.mirror_lines(raw))
    while lines and not R.ANSI.sub("", lines[0]).strip():  # a young session's screen starts with empty rows
        lines.pop(0)
    return {"lines": lines, "prompt": p and {k: p[k] for k in p if k != "keys"}}


def diff(issue, g, repo, path, letter="M"):
    if repo not in [str(r) for r in R.repositories(R.session_dir(R.load(g / "group.json", {})))]:
        return {"error": "not one of this group's repositories"}
    if letter not in R.CHANGE_LETTERS:
        return {"error": "not a kind of change this window knows"}
    try:
        FT.locate(repo, path)  # the file page's own rules: nothing outside the repository, nothing named like a secret
    except ValueError as e:
        return {"error": str(e)}
    rows = R.diff_lines(R.file_diff(repo, path, letter))  # as it is: only the user sees the window
    add, rem = sum(r[2] == "+" for r in rows), sum(r[2] == "-" for r in rows)
    rows = rows[1:] if rows and rows[0][2] == "@" else rows  # a hunk break only between hunks
    left, right = R.side_by_side(rows)
    # a one-column row also carries the line a comment on it cites: the new file's number, the old one for a removed line
    return {"one": [(o if s != "+" else n, s, t, o if s == "-" else n) for o, n, s, t in rows], "left": left, "right": right, "add": add, "rem": rem}


def attached(files):
    """The line that tells a session which files the user attached: full paths it can open with its Read tool."""
    parts = []
    for f in files or []:
        frames = f.get("frames") or []
        parts.append(f"{f.get('kind', 'file')} {f['path']}"
                     + (f" (still frames from it, in order: {', '.join(frames)})" if frames else ""))
    return f"\n[attached by the user, open each with the Read tool: {'; '.join(parts)}]" if parts else ""


def send(issue, g, line, files=None, role=None, smith=False, plan_version=None):
    """A line to a team member's session, a yes to the plan the user is looking at, or a message to the coordinator
    (group_read user_line decides which, as for the terminal talk app). Returns {"ok", "status"}; nothing is recorded
    unless herdr took the line."""
    line, to = line.strip(), role or "coordinator"
    sloth = is_sloth(R.load(g / "group.json", {}))
    with SENDING:
        if sloth and not role and R.is_approval(line):  # a typed yes approves nothing in an ai_sloth task
            waiting = [c for c in C.listing(g) if c["state"] == "waiting" and c["newest"]]
            if waiting:
                return {"ok": False, "status": f"Not sent: a typed yes approves nothing here. Use Approve on the card ({waiting[0]['title']})."}
        act = R.user_line(g, line, role=role, smith=smith, asking=R.at_prompt(R.hc("read", f"{issue}-{to}") or ""),
                          shown=plan_version, waits=None if sloth else "disk", extra=attached(files), files=files)
        if act.get("refused") == "asking":
            return {"ok": False, "asking": to, "status": f"Not sent. Answer the {to}'s question first"
                    + (": use a button above." if role else ": the amber line above.")}
        if act.get("refused") == "plan not shown":
            return {"ok": False, "status": "Not sent as a yes: the plan is not on your screen. Press Esc for the chat, read the plan, then type yes."}
        if act.get("refused"):
            return {"ok": False, "status": f"The plan just changed to version {act['version']}. Read it, then type yes again."}
        ok = R.hc_ok("send", f"{issue}-{to}", act["text"])
        if ok:
            for name, row in act["rows"]:
                R.record(g, name, row)
        if role:
            return {"ok": ok, "status": (f"Sent to the {role}" + (" for Agent Smith." if smith else ".")) if ok else
                    f"Not sent: the {role} is not running, or its session could not be reached."}
        if act["agreed"] is not None:
            return {"ok": ok, "status": f"Plan version {act['agreed']} agreed and sent to the coordinator." if ok else
                    "Not sent: the coordinator is not running, or its session could not be reached. The plan is not agreed."}
        return {"ok": ok, "status": "Sent to the coordinator." if ok else
                "Not sent: the coordinator is not running, or its session could not be reached."}


def answer_question(issue, g, q, picked=None, text="", reject=False):
    """The user answers a waiting question in its own box: the choices they ticked and what they typed go to the
    coordinator as one line that names the question (Q2: ...), which is what marks it answered. `reject`: the user
    will not answer it (asked before what they are doing now, say); the same kind of line tells the team to move on."""
    notes, sent = R.jsonl(g / "inbox.jsonl"), R.jsonl(g / "talk-sent.jsonl")
    asks = [n for n in notes if R.KINDS.get(n.get("kind"), ("", ""))[1]]
    if q not in R.open_questions(notes, sent):
        return {"ok": False, "status": f"Not sent: question {q} is answered already, or is no longer there."}
    if reject:
        return send(issue, g, f"Q{q}: rejected — the user will not answer this question. Stop waiting for it and carry on without it.")
    form = asks[q - 1].get("answer") or {"type": "text", "choices": []}
    picked, text = [str(p) for p in picked or []], str(text or "").strip()
    if any(p not in form["choices"] for p in picked) or (form["type"] == "one" and len(picked) > 1):
        return {"ok": False, "status": "Not sent: pick from the choices the question shows."}
    if not picked and not text:
        return {"ok": False, "status": "Choose or type an answer first."}
    return send(issue, g, f"Q{q}: " + "; ".join(picked) + (" — " if picked and text else "") + text)


def always_refused(g, card):
    """Why this card's kind may not be approved always; None when it may. The task's permissions say which kinds are
    asked every time, and a push or a pull request to a repository's main branch is asked every time whatever they say."""
    kind = card["kind"]
    if R.SET.for_task(g)["permissions"].get(kind) != "ask":
        return f"This task's permissions ask for every {kind} card each time."
    if kind in ("push", "pull-request"):
        e = card["exact"]
        branch, remote = (e["branch"], e["remote"]) if kind == "push" else (e["base"], "origin")
        head = C.git(e["repo"], "symbolic-ref", "--short", f"refs/remotes/{remote}/HEAD") or ""
        if branch in {"main", "master", head.split("/", 1)[-1]}:
            return f"A {'push' if kind == 'push' else 'pull request'} to {branch} is asked every time, in vibe mode too."
    return None


def card_answer(issue, g, id, version, hash, choice, text="", vibe=None):
    """The user's own click on a card: Approve, Change or Reject. Recorded only for the newest version, with the very
    content that was on screen (hash), and only once. The record is the user's act: it stays even when the coordinator
    cannot be told right now.
    vibe (given only by the window's own process, never by its page): {"always": [kinds], "grant": bool}. With grant
    the click is "Approve always" for this card's kind; without it the window approves the card itself, because the
    user chose "Approve always" for its kind earlier in this run. Both are refused for a kind that is asked every time."""
    text = str(text or "").strip()
    with SENDING:
        card = next((c for c in C.listing(g) if c["id"] == id and c["version"] == version), None)
        if not card or card["invalid"] or not card["newest"] or card["hash"] != hash or card["state"] != "waiting":
            return {"ok": False, "status": "Not recorded: this card changed or was answered already. Look at the card that is on screen now."}
        if choice not in ("approve", "change", "reject"):
            return {"ok": False, "status": "Not recorded: the answer is Approve, Change or Reject."}
        if choice == "change" and not text:
            return {"ok": False, "status": "Say what to change, then press Change again."}
        auto = False
        if vibe is not None:
            why = "Only an approval can be given always." if choice != "approve" else always_refused(g, card)
            if not why and not vibe.get("grant") and card["kind"] not in (vibe.get("always") or []):
                why = f"You have not chosen Approve always for {card['kind']} cards."
            if why:
                return {"ok": False, "status": f"Not approved always: {why} Answer this card yourself."}
            auto = not vibe.get("grant")
        R.record(g, "card-answers.jsonl", {"id": id, "version": version, "hash": hash, "kind": card["kind"], "choice": choice,
                                         "text": text, "at": R.now(), "by": "always" if auto else "window"})
        if choice == "approve" and card["kind"] == "implement":  # the plan's yes, where every reader of the plan looks for it
            R.record(g, "plan-approvals.jsonl", {"version": card["exact"]["plan_version"], "at": R.now(), "text": f"approved card {id} version {version}"})
        words = {"approve": "Approve", "change": f"Change: {text}", "reject": f"Reject: {text}" if text else "Reject"}[choice]
        if auto:  # the coordinator is told it was not a click on this card: the user allowed its kind for this run
            words += f" (automatic: the user's position for this run approves {card['kind']} cards)"
        told = not R.at_prompt(R.hc("read", f"{issue}-coordinator") or "") and R.hc_ok(
            "send", f"{issue}-coordinator", f"[from the user, card {id} version {version} ({card['kind']})] {words}")
        did = "Approved automatically" if auto else {"approve": "Approved", "change": "Change asked", "reject": "Rejected"}[choice]
        return {"ok": True, "told": told, "kind": card["kind"], "status": f"{did}: {card['title']}." + (
            "" if told else " Your answer is recorded, but the coordinator could not be told right now; it sees it when it lists the cards.")}


def permission_answer(issue, g, id, choice):
    """The user's Allow or Deny on a session's permission card: recorded once, only while its hook still waits."""
    if choice not in ("allow", "deny"):
        return {"ok": False, "status": "Not recorded: the answer is Allow or Deny."}
    with SENDING:
        p = next((x for x in C.permission_cards(g) if x["id"] == id), None)
        if not p or p["state"] != "waiting":
            return {"ok": False, "status": "Not recorded: this permission was answered already, or its session stopped waiting (its terminal asks now)."}
        R.record(g, "permission-answers.jsonl", {"id": id, "choice": choice, "at": R.now(), "by": "window"})
    return {"ok": True, "status": f"{'Allowed' if choice == 'allow' else 'Denied'}: the {p['role']}'s {p['tool']}."}


def settings_get(issue, g):
    """What the settings pages show: every preset, what holds for every task, and what this task changed for itself."""
    return R.SET.overview(g)


def settings_card(issue, g, role, folder=None):
    """A role's card as a session would get it: the preset folder's own, else the built-in. For a member the Team page
    adds with a role no other member has yet. Only a folder inside the presets folder is read."""
    if role not in R.SET.ROLES:
        return {"error": f"no role named {role}"}
    home = Path(R.SET.presets_dir()).resolve()
    own = Path(folder).resolve() if folder else None
    if own and home not in own.parents:
        return {"error": "that folder is not a preset folder"}
    return {"text": R.SET.role_text(role, own), "changed": bool(own and (own / "roles" / f"{role}.md").is_file())}


def settings_check(issue, g, preset=None):
    """The skills and tools a preset names that this computer lacks, for the warning before a task starts."""
    try:
        return R.SET.check(preset or None)
    except R.SET.Wrong as e:
        return {"missing_skills": [], "missing_tools": [], "problem": str(e)}


def settings_do(issue, g, action, data=None):
    """One change made on a settings page. Checked whole first: a change that is wrong in one part saves nothing."""
    with SENDING:
        try:
            said = R.SET.act(str(action), data, g)
        except R.SET.Wrong as e:
            return {"ok": False, "status": f"Not saved: {e}", "settings": R.SET.overview(g)}
    return {"ok": True, "status": said, "settings": R.SET.overview(g)}


def pad_add(issue, g, title="", text="", source=None, files=None):
    """The user writes or pastes on the task's notepad, or pins a chat note to it. With no title, the first line of
    the text is the title; pictures and files pasted with it are kept beside it."""
    title, text = str(title or "").strip(), str(text or "").strip()
    if not text and not files:
        return {"ok": False, "status": "There is nothing to save yet: write or paste something first."}
    title = (title or next((l.strip().lstrip("#*- ").strip() for l in text.splitlines() if l.strip()), "") or f"Pasted {files[0]['name']}")[:120]
    ok, out = pad(g, "you", "write", title, text, json.dumps(source or None), json.dumps(files or None))
    return {**pad_said(ok, out, f"Saved on the notepad: {title}."), **({"id": out.split()[-1]} if ok else {})}


def pad_edit(issue, g, id, title="", text=""):
    """The user changes a notepad entry: its newest title and text are the ones read."""
    title, text = str(title or "").strip(), str(text or "").strip()
    if not text:
        return {"ok": False, "status": "There is nothing to save: the entry would be empty. Remove it instead."}
    said = pad_said(*pad(g, "you", "edit", id, title, text), "Saved the change on the notepad.")
    return {**said, **({"id": id} if said["ok"] else {})}


def pad_remove(issue, g, id):
    return pad_said(*pad(g, "you", "remove", id), "Removed from the notepad.")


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


def files_read(issue, g, path, raw=False):
    """One file of the task's folder; raw: as it is, with its hash, for the window's editor."""
    folder = task_folder(g)
    if not folder:
        return {"error": "This task has no folder to show."}
    try:
        return FT.read(folder, path, raw=bool(raw))
    except ValueError as e:
        return {"error": str(e)}


def backups(issue):
    """Where the window keeps the one backup of each file the user saved: the app's own folder, never the task's."""
    return Path(os.environ.get("AI_SLOTH_BACKUPS") or Path.home() / ".config/ai_sloth/backups") / issue


def files_write(issue, g, path, text, hash=None, force=False):
    """The user's own save from the window's editor. "changed": the file changed on disk since it was opened."""
    folder = task_folder(g)
    if not folder:
        return {"error": "This task has no folder to show."}
    try:
        return FT.write(folder, path, text, hash, backups(issue), force=bool(force))
    except FT.Changed as e:
        return {"error": str(e), "changed": True}
    except ValueError as e:
        return {"error": str(e)}
    except OSError as e:
        return {"error": f"{path} could not be saved: {e.strerror}."}


def files_new(issue, g, path):
    """A new, empty file the user named in the window; never one over a file that is there."""
    folder = task_folder(g)
    if not folder:
        return {"error": "This task has no folder to show."}
    try:
        return FT.create(folder, path)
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
                out = FT.read(folder, path)
            except ValueError as e:
                said = str(e)
                continue
            # a report the team wrote (the notes folder's reports/) takes suggestions; any other file does not
            out["report"] = folder == g and Path(g, "reports").resolve() in FT.locate(folder, path).parents
            return out
    return {"error": said}


def tasks(issue, g):
    """Every ai_sloth task kept beside this one: its id, the folder it works in, and where its sessions stand:
    stopped (none runs), asks (one waits at a question of its own), running (one is working) or idle."""
    out = []
    for d in sorted(g.parent.glob("sloth-*")):
        j = R.load(d / "group.json", {})
        if not isinstance(j, dict) or j.get("front") != "ai_sloth":
            continue
        shells = {f"{d.name}-{t}" for t in j.get("terminals") or []}  # the user's plain shells say nothing of where the sessions stand
        states = [st for n, st in R.live_terminals(d.name)[1].items() if n not in shells]
        out.append({"issue": d.name, "id": j.get("name") or d.name[len("sloth-"):], "folder": str(d), "cwd": (j.get("cwd") or {}).get("coordinator"),
                    "title": j.get("task_title"),
                    "state": "stopped" if not states else "asks" if "blocked" in states else "running" if "working" in states else "idle"})
    return {"tasks": out}


COMMANDS = {"state": state, "team": team, "peek": peek, "diff": diff, "send": send, "answer": answer,
            "card_answer": card_answer, "permission_answer": permission_answer, "answer_question": answer_question, "pad_add": pad_add, "pad_remove": pad_remove, "pad_edit": pad_edit,
            "settings_get": settings_get, "settings_check": settings_check, "settings_card": settings_card, "settings_do": settings_do, "files_list": files_list, "files_read": files_read, "files_write": files_write, "files_new": files_new, "doc_read": doc_read, "tasks": tasks}


def call(issue, g, cmd, args):
    """One request. A session it names must be one of this task's own: a terminal's name is the task's id and the
    session's name joined, so any other word could reach another task's terminal."""
    role = args.get("role")
    if role is not None and role not in R.roles_of(R.load(g / "group.json", {})):
        return {"ok": False, "error": "this task has no session of that name."}
    return COMMANDS[cmd](issue, g, **args)


def main():
    issue, g = sys.argv[1], Path(sys.argv[2])
    out = threading.Lock()

    def run(line):
        rid = None
        try:
            req = json.loads(line)
            rid = req.get("id")
            res = call(issue, g, req["cmd"], req.get("args") or {})  # a command's own inputs stay apart from the request's number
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
