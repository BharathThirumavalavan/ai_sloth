#!/usr/bin/env python3
"""The desktop app's only door to a group: the reader the terminal talk app uses too (group_read.py), asked for as
JSON lines.

  bridge.py <issue> <group-folder>
  stdin   {"id": 1, "cmd": "state", "args": {...}}   one request per line
  stdout  {"id": 1, "result": {...}}                 one answer per line, in any order

Read only, except `send`, `answer`, the `files_*` writes, `replace` and the `scm_*` git actions:
each runs only on the user's own action in the window. What a line does is
decided where the terminal talk app's input line is decided (group_read user_line).
"""
import codecs
import hashlib
import json
import os
import re
import subprocess
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import unquote, urlparse

SKILL = Path(os.environ.get("CLAUDE_GROUP_SKILL") or Path(__file__).resolve().parent.parent / "skill")  # this copy's engine
sys.path.insert(0, str(SKILL / "scripts"))
import viz as VZ  # noqa: E402  the picture a note may carry: what can be drawn is decided there
import filetree as FT  # noqa: E402  the task folder's files: what may be listed, read and written is decided there
import cards as C  # noqa: E402  approval cards of ai_sloth tasks: their form, where each stands, what an approval allows
import terms as TM  # noqa: E402  word meanings of an ai_sloth task: its own list, and which words a text uses
import group_read as R  # noqa: E402  how notes, plans, steps and diffs are read: shared with the terminal talk app
import activity as A  # noqa: E402
import task_docs as TD  # noqa: E402
import comments as RC  # noqa: E402
import task_pad as TP  # noqa: E402  the task's notepad: its rules, shared with group.sh pad
import stages as ST  # noqa: E402
import skills as SK  # noqa: E402  only its names: what a skill may be called, and which plugin folder is the user's own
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
    """Has the user ever said yes to a plan, or to a point's approach? Before that the step is Pre-plan, whatever else
    the folder holds: a fresh session may list its repositories' old pull requests, some of them merged. An approved
    approach card leaves its baseline at approach/c<n>.base.json (cards.py do), which only the engine writes. A
    claude-group task has no approach cards: there a point's brief stamped "Approved for local edits" still counts."""
    if R.jsonl(g / "plan-approvals.jsonl") or any(g.glob("approach/c*.base.json")):
        return True
    return not is_sloth(R.load(g / "group.json", {})) and any(
        "Approved for local edits" in f.read_text(errors="replace") for f in g.glob("points/[0-9]*.md"))


def is_sloth(j):
    """A task started with ai_sloth: the user's yes is an approval card, never a typed word."""
    return j.get("front") == "ai_sloth"


CARD_KEYS = ("id", "version", "hash", "kind", "title", "why", "scope", "what_will_happen", "what_else_changes",
             "after_approve_you_will_be_asked", "exact", "state", "answered_at", "newest", "confirm", "invalid", "at", "auto", "step_states",
             "rule_notes")


def cards_of(g):
    """Every card version for the window, re-checked as it is read: a file that is not a valid card shows as invalid."""
    return [{k: c.get(k) for k in CARD_KEYS} for c in C.listing(g)]


def pad(g, who, *args):
    """One change to this task's notepad as the user: (it worked, what it said). The notepad's rules live in
    task_pad.py, one set for the window and the sessions' group.sh pad: which id a new entry gets, how a change and a
    removal are read, one writer at a time."""
    try:
        return True, TP.change(g, who, list(args))
    except ValueError as e:
        return False, f"error: {e}"


def pad_entries(g):
    """The task's notepad: what the user and the sessions wrote or pinned for later, newest last; removed ones left out."""
    return [{k: r.get(k) for k in ("id", "at", "by", "title", "text", "source", "files", "edited")} for r in TP.entries(g)]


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


def chat_items(notes, sent, versions, asks, task, decorate, reports=(), perms=(), now=None, updates=()):
    """The chat in time order: notes, the user's lines, approval cards, each plan version at the time it was written,
    each point report the builder or tester wrote (report_events), and the status lines (progress rows that answer a
    message). msg is the message's id as group_read.messages gives it. now: a line of the user's with no reply yet
    (group_read.unanswered) is marked with how long it waited at now and when it counts as late."""
    items, last_line = [], None
    waits = {id(sent[u["n"] - 1]): u for u in R.unanswered(notes, sent, now, updates=updates)} if now else {}
    for what, x, msg in sorted([("note", n, f"n{k}") for k, n in enumerate(notes, 1)] + [("you", s, f"u{i}") for i, s in enumerate(sent, 1)]
                               + [("status", u, f"p{k}") for k, u in enumerate(updates, 1) if u.get("from_message")]
                               + [("report", r, None) for r in reports]
                               + [("plan", {"at": p["written"], "version": p["version"]}, None) for p in versions]
                               + [("permission", p, None) for p in perms], key=lambda t: t[1]["at"]):
        if what == "permission":  # a session's permission prompt; where it stands now is in "perms"
            items.append({"type": "permission", "at": x["at"], "id": x["id"]})
            continue
        if what == "report":
            items.append({"type": "report", **x})
            continue
        if what == "plan":
            items.append({"type": "plan", **x})
            continue
        if what == "status":
            items.append({"type": "status", "at": x["at"], "msg": msg, "author": x.get("agent"), "text": str(x.get("working_on", "")), "reply_to": x["from_message"]})
            continue
        if what == "you":
            last_line = str(x.get("text", ""))
            items.append({"type": "you", "at": x["at"], "msg": msg, "text": last_line, "files": x.get("files") or []})
            if u := waits.get(id(x)):  # late_at, not a flag: the window's state is read again only when a file changes
                items[-1].update(unanswered=True, waited=u["waited"], late_at=R.utc(R.epoch(now) - u["waited"] + R.REPLY_LIMIT))
            continue
        if x.get("kind") == "card":  # an approval card was put up here; where it stands now is in "cards"
            items.append({"type": "card", "at": x["at"], "msg": msg, "card": x.get("card"), "version": x.get("version")})
            continue
        title, body = R.note_heading(x, task)
        body = re.sub(r"\n?\**Nothing needed\.?\**\s*$", "", body.rstrip())  # an info note's closing "Nothing needed" says nothing
        items.append({"type": "note", "at": x["at"], "msg": msg, "title": title, "body": blocks(decorate(body, x.get("terms") or {})),
                      "mermaid": x["mermaid"] if isinstance(x.get("mermaid"), str) else None,
                      "q": next((i + 1 for i, a in enumerate(asks) if a is x), 0),
                      "asked": x["asked"] if x.get("asked") and x["asked"] != last_line else None,
                      "report": x.get("report"), "files": x.get("files") or [], "form": x.get("form"),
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
    items = add_said(chat_items(notes, sent, versions, asks, task, decorate, report_events(g) if sloth else (), perms,
                                 datetime.now(timezone.utc) if sloth else None, R.jsonl(g / "progress.jsonl")), said, notes, sent)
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
            "stage_at": stage_times(g, agreed and agreed.get("at"), shown["steps"]), "stage": stage_now(g, agreed, shown["steps"]), "agent_sign": agent_sign(g),
            "preset": shown["preset"], "side_bar": shown["side_bar"], "permissions": shown["permissions"], "settings_problem": shown["problem"], "plan": plan, "plans": plans,
            "items": items, "waiting": sorted(pinned), "asks": pinned, "terms": words if sloth else [[t, TERMS[t]] for t in TERM_LIST],
            "words": [{k: r.get(k) for k in ("term", "meaning", "status", "source")} for r in TM.store(g).values() if r.get("status") != "dropped"] if sloth else [],
            "sloth": sloth, "cards": cards_of(g) if sloth else [], "perms": perms, "pad": pad_entries(g),
            "files_shown": [e for e in R.jsonl(g / "window-events.jsonl") if e.get("kind") == "show_file"]}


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
                  "model": model_of(issue, j, r), "notice": notice_of(lines), "session": sessions.get(r),
                  "asked": R.last_asked(cwds[r], sessions[r]) if sessions.get(r) and cwds.get(r) else None,
                  # kind: the role card it works under (readonly, tester, builder ...); member: the user added it to this running task
                  "kind": "coordinator" if j.get("card") == "solo" and r == "coordinator" else str((agents.get(r) or {}).get("role") or r),
                  "member": bool((agents.get(r) or {}).get("member"))}
    usage = usage_of(issue) if snap.get("coordinator", ("stopped",))[0] != "stopped" else None
    changes = changes_now(R.session_dir(j), [st for st, _ in snap.values()])
    # the tree of files not committed yet; a repository with none is left out. None: the folder holds no repository.
    tree = None if changes is None else R.tree_rows([(r, f) for r, f in changes if f])
    return {"ok": ok, "team": out, "links": R.group_links(g), "changes": tree, "usage": usage,
            "progress": R.progress(g, issue, R.roles_of(j), snap),  # what each session is on: the status bar's items
            "board": A.board(g)}


CHANGES = {}  # folder -> (when it was read, its changed files)
WROTE = [0]  # the window's own changes so far: each one makes the next team read run git again


def changes_now(folder, states):
    """The folder's files not committed yet (group_read changed_files), with git run only while a session works,
    when a session's state or the window's own changes move, and every 30 s otherwise.
    shortcut: an edit made in the user's own plain terminal shows within 30 s; upgrade to a file watcher if that is slow."""
    key = (WROTE[0], int(time.time() // 30), tuple(states))
    hit = CHANGES.get(folder)
    if "working" in states or not hit or hit[0] != key:
        CHANGES[folder] = hit = (key, R.changed_files(folder))
    return hit[1]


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


def repos_of(g):
    """The task's repositories, as text: the only ones a Source Control request may name."""
    return [str(r) for r in R.repositories(R.session_dir(R.load(g / "group.json", {})))]


def shown(repo, *paths):
    """Do the file page's rules let each path show (nothing outside the repository, nothing named like a secret)?"""
    try:
        for p in paths:
            FT.locate(repo, p)
    except ValueError:
        return False
    return True


def change(path, letter, old=None):
    return {"path": path, "letter": letter, **({"from": old} if old else {})}


GIT_LETTER = {"M": "M", "T": "M", "A": "A", "C": "A", "D": "D", "R": "R"}  # git's letter for a file as VS Code's Source Control shows it
CONFLICT = {"DD", "AU", "UD", "UA", "DU", "AA", "UU"}  # git status's both-sides letters of a merge conflict


def changes_of(repo):
    """The changed files the view shows, as VS Code's two groups: "staged", the index against the last commit, and
    "files", the disk against the index; each {"path", "letter", "from" for a rename}. A file staged and changed again
    is in both. None when the folder is not a repository. Letters: M, A, D, R, U untracked, C conflict (in "files")."""
    raw = R.git(repo, "status", "--porcelain=v1", "-z", "-uall")
    if raw is None:
        return None
    out, it = {"staged": [], "files": []}, iter(raw.split("\0"))
    for rec in it:
        xy, path = rec[:2], rec[3:]
        old = next(it, "") if "R" in xy or "C" in xy else None  # -z: the new name, then the old one
        if len(rec) < 4 or not shown(repo, path, *([old] if old else [])):
            continue
        if xy in CONFLICT or xy == "??":
            out["files"].append(change(path, "C" if xy in CONFLICT else "U"))
            continue
        if xy[0] in GIT_LETTER:
            out["staged"].append(change(path, GIT_LETTER[xy[0]], old if xy[0] in "RC" else None))
        if xy[1] in GIT_LETTER:
            out["files"].append(change(path, GIT_LETTER[xy[1]]))
    return out


def scm(issue, g):
    """The Source Control view: per repository its branch (a short hash when detached), its short path, its upstream
    ("" for none), a merge or rebase stopped ("state"), whether it is a linked worktree, how many commits it is ahead
    of and behind its upstream, and its changed files, staged and not (changes_of). An error when git cannot read one
    of them, so the view says so rather than leaving it out."""
    out = []
    for repo in repos_of(g):
        changed = changes_of(repo)
        if changed is None:
            return {"error": f"git cannot read {Path(repo).name}."}
        branch = (R.git(repo, "branch", "--show-current") or "").strip() or (R.git(repo, "rev-parse", "--short", "HEAD") or "").strip()
        ahead, behind = (R.git(repo, "rev-list", "--left-right", "--count", "HEAD...@{upstream}") or "0 0").split()
        common = Path(repo, (R.git(repo, "rev-parse", "--git-common-dir") or ".git").strip()).resolve()
        out.append({"repo": repo, "name": Path(repo).name, "short": f"…/{Path(repo).parent.name}", "branch": branch,
                    "detached": not branch_of(repo), "upstream": upstream_of(repo), "state": state_of(repo),
                    "worktree": common != (Path(repo) / ".git").resolve(), "ahead": int(ahead), "behind": int(behind), **changed})
    return {"repos": out}


def commit_of(repo, commit):
    """(the commit's full hash, what it is compared with: its first parent, or the empty tree for a first commit); None
    when commit is not a 4 to 40 digit hash of one commit of the repository."""
    if not re.fullmatch(r"[0-9a-fA-F]{4,40}", str(commit)):
        return None
    found = (R.git(repo, "rev-list", "--parents", "-n", "1", str(commit), "--") or "").split()
    if not found:
        return None
    return found[0], found[1] if len(found) > 1 else (R.git(repo, "hash-object", "-t", "tree", "/dev/null") or "").strip()


def commit_files(issue, g, repo, commit):
    """The files one commit changed, against its first parent (a first commit: against nothing)."""
    if repo not in repos_of(g):
        return {"error": "not one of this group's repositories"}
    found = commit_of(repo, commit)
    if not found:
        return {"error": "not a commit of this repository"}
    files, it = [], iter((R.git(repo, "diff", "--name-status", "-z", "-M", found[1], found[0]) or "").split("\0"))
    for status in it:
        old = next(it, "") if status[:1] in ("R", "C") else None  # -z: the old name, then the new one
        path = next(it, "")
        if status and shown(repo, path, *([old] if old else [])):
            files.append(change(path, GIT_LETTER.get(status[0], "M"), old))
    return {"files": files}


LOGIN_IN_LINK = re.compile(r"(\w+://)[^/@\s]+@")  # https://user:token@host: a remote's address may carry a password
NEXT_STEP = ((re.compile(r"authentication failed|could not read username|permission denied \(publickey\)|terminal prompts disabled", re.I),
              "Sign in to the remote with git in a terminal once, then try again."),
             (re.compile(r"no configured push destination|does not appear to be a git repository|no remote repository specified|no such remote", re.I),
              "Add a remote in a terminal (git remote add origin <address>), then try again."),
             (re.compile(r"conflict|unmerged", re.I), "Resolve the files marked C in Changes, then commit."),
             (re.compile(r"would be overwritten|commit your changes or stash them", re.I), "Commit or stash your changes, then try again."))
NO_UPSTREAM = re.compile(r"has no upstream branch", re.I)
LITERAL = "--literal-pathspecs"  # file names given to git are names, never patterns: a file named * is only itself


def git_act(repo, done, *args):
    """A git command the user clicked in Source Control, as a status line: git's last line after what was done; when
    it failed, all git said ("said") and the next step to take. Never a login a remote's address carries."""
    code, out, err = R.git_run(repo, *args, timeout=120)
    said = LOGIN_IN_LINK.sub(r"\1", (out.strip() or err.strip()) if code == 0 else (err.strip() or out.strip()))
    if code != 0:
        said = said or "git failed and said nothing."
        return {"ok": False, "status": f"{Path(repo).name}: not {done}. {said}", "said": said,
                "next": next((step for found, step in NEXT_STEP if found.search(said)), "Fix it in a terminal, then try again.")}
    return {"ok": True, "status": f"{Path(repo).name}: {done}." + (f" {said.splitlines()[-1]}" if said else "")}


PULL_HOW = {None: (), "rebase": ("--rebase",)}


def named(word):
    """A name the user picked or typed that git can only read as a name: never empty, never an option."""
    return isinstance(word, str) and bool(word.strip()) and not word.startswith("-")


def branch_of(repo):
    return (R.git(repo, "branch", "--show-current") or "").strip()


def upstream_of(repo):
    return (R.git(repo, "rev-parse", "--abbrev-ref", "@{upstream}") or "").strip()


def state_of(repo):
    """"rebase" or "merge" while one stopped for conflicts, else ""."""
    gd = Path((R.git(repo, "rev-parse", "--absolute-git-dir") or "").strip() or repo)
    return "rebase" if (gd / "rebase-merge").is_dir() or (gd / "rebase-apply").is_dir() else "merge" if (gd / "MERGE_HEAD").is_file() else ""


def publish_needed(repo, done, remotes):
    """git's failure for a branch with no upstream, offering Publish: it pushes to the remote picked and tracks it."""
    return {**done, "need": "publish", "branch": branch_of(repo), "remotes": remotes}


def scm_pull(issue, g, repo, how=None, remote=None, branch=None):
    """Pull is exactly `git pull`; Rebase is an item of its own; Pull from names a remote and one of its branches."""
    if how not in PULL_HOW:
        return {"error": "not a way of pulling this window knows"}
    if remote is None:
        return git_act(repo, "pulled", "pull", *PULL_HOW[how])
    names = {b["name"] for b in scm_branches(issue, g, repo)["branches"] if b["remote"]}
    if not (named(remote) and named(branch) and f"{remote}/{branch}" in names):
        return {"ok": False, "status": "Not pulled: that remote has no such branch."}
    return git_act(repo, "pulled", "pull", *PULL_HOW[how], remote, branch)


def scm_sync(issue, g, repo, rebase=False):
    """Sync is a pull, then a push, as VS Code's; a branch with no upstream is offered Publish instead."""
    remotes = scm_remotes(issue, g, repo)["remotes"]
    if not upstream_of(repo):
        said = f"The branch '{branch_of(repo)}' has no upstream branch."
        return publish_needed(repo, {"ok": False, "status": f"Not synced: {said}", "said": said}, remotes)
    pulled = scm_pull(issue, g, repo, "rebase" if rebase else None)
    return git_act(repo, "synced", "push") if pulled["ok"] else pulled


def scm_fetch(issue, g, repo, prune=False, every=False):
    return git_act(repo, "fetched", "fetch", *(["--prune"] if prune else []), *(["--all"] if every else []))


def scm_remotes(issue, g, repo):
    return {"remotes": (R.git(repo, "remote") or "").split()}


def scm_push(issue, g, repo, remote=None, force=False, main_ok=False):
    """Push is exactly `git push`. When git says the branch has no upstream, the failure offers Publish (need
    "publish"). Push to names the remote, and tracks it when the branch tracks none. Force is --force-with-lease, and
    on main or master only with main_ok, the user's second yes."""
    branch, remotes = branch_of(repo), scm_remotes(issue, g, repo)["remotes"]
    if remote is not None and remote not in remotes:
        return {"ok": False, "status": f"Not pushed: {Path(repo).name} has no remote named {remote}."}
    if force and branch in ("main", "master") and not main_ok:
        return {"ok": False, "need": "main", "status": f"Not pushed: force pushing {branch} needs your second yes."}
    to = [*([] if upstream_of(repo) else ["-u"]), remote, branch] if remote else []
    done = git_act(repo, "force pushed" if force else "pushed", "push", *(["--force-with-lease"] if force else []), *to)
    if not done["ok"] and remote is None and remotes and NO_UPSTREAM.search(done["said"]):
        return publish_needed(repo, done, remotes)
    return done


def scm_commit(issue, g, repo, message="", only=None, amend=False, signoff=False):
    """Commit with the user's message: only "staged" the index, "all" every change the view shows, neither the index
    when something is staged, else every change (VS Code's smart commit). A file the view hides (a key) is never
    committed. Amend with no message keeps the last one. While a merge or a rebase stops for conflicts, it continues."""
    if only not in (None, "staged", "all"):
        return {"error": "not a way of committing this window knows"}
    changed, state, message = changes_of(repo) or {"staged": [], "files": []}, state_of(repo), str(message)
    if not message.strip() and not amend and not state:
        return {"ok": False, "status": "Not committed: write a message first."}
    if any(f["letter"] == "C" for f in changed["files"]):
        return {"ok": False, "status": "Not committed: resolve the conflicts first."}
    if not shown(repo, *(R.git(repo, "diff", "--cached", "--name-only", "-z") or "").split("\0")[:-1]):
        return {"ok": False, "status": "Not committed: a key file is staged. Unstage it in a terminal first."}
    staged_only = only == "staged" or (only is None and changed["staged"])
    paths = [] if staged_only else [f["path"] for f in changed["files"]]
    if not changed["staged"] and not paths and not amend and not state:
        return {"ok": False, "status": f"Not committed: {'nothing is staged' if staged_only else 'nothing has changed'}."}
    if paths and not (added := git_act(repo, "committed", LITERAL, "add", "-A", "--", *paths))["ok"]:
        return added
    if state == "rebase":
        return git_act(repo, "continued the rebase", "-c", "core.editor=true", "rebase", "--continue")
    words = ["-m", message] if message.strip() else ["--no-edit"]
    return git_act(repo, "committed", "commit", "-q", *words, *(["--amend"] if amend else []), *(["--signoff"] if signoff else []))


def scm_undo_commit(issue, g, repo, merge_ok=False):
    """Undo Last Commit: its changes go back to Staged Changes and its message comes back ("message"); a merge commit
    only with merge_ok, the user's yes."""
    found = (R.git(repo, "rev-list", "--parents", "-n", "1", "HEAD", "--") or "").split()
    if not found:
        return {"ok": False, "status": "Not undone: there is no commit yet."}
    if len(found) > 2 and not merge_ok:
        return {"ok": False, "need": "merge", "status": "Not undone: the last commit is a merge; undoing it needs your yes."}
    message = (R.git(repo, "log", "-1", "--format=%B") or "").strip()
    done = git_act(repo, "undid the last commit", *(["reset", "-q", "--soft", "HEAD~"] if len(found) > 1 else ["update-ref", "-d", "HEAD"]))
    return {**done, "message": message} if done["ok"] else done


def scm_rebase_abort(issue, g, repo):
    if state_of(repo) != "rebase":
        return {"ok": False, "status": "Not aborted: no rebase is in progress."}
    return git_act(repo, "aborted the rebase", "rebase", "--abort")


def picked(files, paths):
    """The files of a group the user picked by path; None when one of them is not in it (hidden, or gone since)."""
    by = {f["path"]: f for f in files}
    return [by[p] for p in paths] if isinstance(paths, list) and paths and all(isinstance(p, str) and p in by for p in paths) else None


def scm_stage(issue, g, repo, paths):
    """Stage files of Changes, as `git add`: a deleted one too, an untracked one starts being tracked."""
    files = picked((changes_of(repo) or {"files": []})["files"], paths)
    if files is None:
        return {"ok": False, "status": "Not staged: that file is no longer in Changes."}
    return git_act(repo, "staged", LITERAL, "add", "-A", "--", *[f["path"] for f in files])


def scm_unstage(issue, g, repo, paths):
    """Take files out of Staged Changes, keeping them on disk as they are; a rename's old name comes back too."""
    files = picked((changes_of(repo) or {"staged": []})["staged"], paths)
    if files is None:
        return {"ok": False, "status": "Not unstaged: that file is no longer in Staged Changes."}
    return git_act(repo, "unstaged", LITERAL, "restore", "--staged", "--", *[p for f in files for p in (f["path"], f.get("from")) if p])


def scm_discard(issue, g, repo, paths):
    """Discard files' changes in Changes: the disk goes back to the index, so what is staged stays; an untracked file
    is deleted."""
    files = picked((changes_of(repo) or {"files": []})["files"], paths)
    if files is None:
        return {"ok": False, "status": "Not discarded: that file is no longer in Changes."}
    for f in files:
        if f["letter"] == "U":
            (Path(repo) / f["path"]).unlink()
    tracked = [f["path"] for f in files if f["letter"] != "U"]
    return git_act(repo, "discarded", LITERAL, "restore", "--", *tracked) if tracked else {"ok": True, "status": f"{Path(repo).name}: discarded."}


GLOB = re.compile(r"([*?\[\]\\])")


def scm_ignore(issue, g, repo, paths):
    """Add to .gitignore: each file of Changes picked, as its own name, never a pattern."""
    files = picked((changes_of(repo) or {"files": []})["files"], paths)
    if files is None:
        return {"ok": False, "status": "Not ignored: that file is no longer in Changes."}
    gi = Path(repo) / ".gitignore"
    text = gi.read_text() if gi.is_file() else ""
    lines = [("\\" if p[0] in "!#" else "") + GLOB.sub(r"\\\1", p) for p in (f["path"] for f in files)]
    gi.write_text(text + ("\n" if text and not text.endswith("\n") else "") + "\n".join(lines) + "\n")
    return {"ok": True, "status": f"{Path(repo).name}: added to .gitignore."}


def scm_branches(issue, g, repo):
    """Checkout's list: the branch checked out, every branch, local ones first, [{"name", "remote"}], and the tags."""
    raw = R.git(repo, "for-each-ref", "--format=%(refname)", "refs/heads", "refs/remotes") or ""
    return {"current": branch_of(repo),
            "branches": [{"name": ref.split("/", 2)[2], "remote": ref.startswith("refs/remotes/")} for ref in raw.split() if not ref.endswith("/HEAD")],
            "tags": (R.git(repo, "for-each-ref", "--format=%(refname:short)", "refs/tags") or "").split()}


def refs_of(repo):
    """Every branch and tag name, the only names a branch action may start from."""
    found = scm_branches(None, None, repo)
    return {b["name"] for b in found["branches"]} | set(found["tags"])


def branch_name_ok(repo, new):
    return named(new) and R.git(repo, "check-ref-format", "--branch", new) is not None


def scm_checkout(issue, g, repo, branch=None, new=None, start=None):
    """Check out a listed branch (a remote one as a local branch that tracks it, a tag detached), never over changes
    not committed; or make the new branch here, from start when given, which keeps them."""
    if new is not None:
        new = str(new).strip()
        if not branch_name_ok(repo, new):
            return {"ok": False, "status": f"Not made: '{new}' cannot be a branch name."}
        if start is not None and start not in refs_of(repo):
            return {"ok": False, "status": "Not made: the repository has no such branch or tag."}
        return git_act(repo, f"made {new}", "checkout", "-q", "-b", new, *([start] if start else []))
    found = scm_branches(issue, g, repo)
    remote = {b["name"]: b["remote"] for b in found["branches"]}
    if branch not in remote and branch not in found["tags"]:
        return {"ok": False, "status": "Not checked out: the repository has no such branch."}
    if R.git(repo, "status", "--porcelain", "--untracked-files=no"):
        return {"ok": False, "dirty": True, "status": f"Not checked out: {Path(repo).name} has changes not committed. Stash them, then check out {branch}."}
    if branch not in remote:
        return git_act(repo, f"checked out {branch}", "checkout", "-q", "--detach", f"refs/tags/{branch}")
    local = branch.split("/", 1)[1] if remote[branch] else branch
    if remote[branch] and remote.get(local) is not False:
        return git_act(repo, f"checked out {local}", "checkout", "-q", "--track", branch)
    return git_act(repo, f"checked out {local}", "checkout", "-q", local, "--")


def scm_rename_branch(issue, g, repo, new):
    if not branch_of(repo):
        return {"ok": False, "status": "Not renamed: no branch is checked out."}
    if not branch_name_ok(repo, new):
        return {"ok": False, "status": f"Not renamed: '{new}' cannot be a branch name."}
    return git_act(repo, f"renamed the branch to {new}", "branch", "-m", new)


def scm_delete_branch(issue, g, repo, name, force=False):
    """Delete a local branch other than the one checked out; one not fully merged needs force, the user's second yes."""
    found = scm_branches(issue, g, repo)
    if name == found["current"] or name not in {b["name"] for b in found["branches"] if not b["remote"]}:
        return {"ok": False, "status": "Not deleted: pick a local branch that is not checked out."}
    done = git_act(repo, f"deleted {name}", "branch", "-D" if force else "-d", name)
    return {**done, "need": "force"} if not done["ok"] and "not fully merged" in done["said"] else done


def scm_delete_remote_branch(issue, g, repo, name):
    if name not in {b["name"] for b in scm_branches(issue, g, repo)["branches"] if b["remote"]}:
        return {"ok": False, "status": "Not deleted: the repository has no such remote branch."}
    remote, branch = name.split("/", 1)
    return git_act(repo, f"deleted {name}", "push", remote, "--delete", branch)


def scm_merge(issue, g, repo, ref):
    if ref not in refs_of(repo):
        return {"ok": False, "status": "Not merged: the repository has no such branch or tag."}
    return git_act(repo, f"merged {ref}", "merge", "--no-edit", ref)


def scm_rebase(issue, g, repo, ref):
    if ref not in refs_of(repo):
        return {"ok": False, "status": "Not rebased: the repository has no such branch."}
    return git_act(repo, f"rebased onto {ref}", "rebase", ref)


REMOTE_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]*")


def scm_remote_add(issue, g, repo, name, url):
    if not (isinstance(name, str) and REMOTE_NAME.fullmatch(name)) or not named(url) or any(c.isspace() for c in url):
        return {"ok": False, "status": "Not added: a remote needs a name of letters, digits, . _ - and an address."}
    return git_act(repo, f"added the remote {name}", "remote", "add", name, url)


def scm_remote_remove(issue, g, repo, name):
    if name not in scm_remotes(issue, g, repo)["remotes"]:
        return {"ok": False, "status": f"Not removed: {Path(repo).name} has no remote named {name}."}
    return git_act(repo, f"removed the remote {name}", "remote", "remove", name)


def scm_tag(issue, g, repo, name, message=""):
    """Create Tag on the commit checked out: annotated when a message is given, as VS Code's."""
    if not named(name) or R.git(repo, "check-ref-format", f"refs/tags/{name}") is None:
        return {"ok": False, "status": f"Not tagged: '{name}' cannot be a tag name."}
    message = str(message).strip()
    return git_act(repo, f"tagged {name}", "tag", *(["-a", "-m", message] if message else []), name)


def scm_tag_delete(issue, g, repo, name, remote=None):
    """Delete a tag here, or with remote on that remote."""
    if name not in scm_branches(issue, g, repo)["tags"]:
        return {"ok": False, "status": "Not deleted: the repository has no such tag."}
    if remote is None:
        return git_act(repo, f"deleted the tag {name}", "tag", "-d", name)
    if remote not in scm_remotes(issue, g, repo)["remotes"]:
        return {"ok": False, "status": f"Not deleted: {Path(repo).name} has no remote named {remote}."}
    return git_act(repo, f"deleted the tag {name} on {remote}", "push", remote, "--delete", f"refs/tags/{name}")


def scm_push_tags(issue, g, repo):
    return git_act(repo, "pushed the tags", "push", "--tags")


def scm_stashes(issue, g, repo):
    """The stashes, newest first, [{"hash", "ref", "subject"}]. Every worktree of a repository shares them, so a
    stash's stash@{n} moves while its hash stays."""
    raw = R.git(repo, "stash", "list", "--format=%H%x1f%gd%x1f%gs") or ""
    return {"stashes": [dict(zip(("hash", "ref", "subject"), line.split("\x1f"))) for line in raw.splitlines() if line.count("\x1f") == 2]}


def scm_stash(issue, g, repo, message="", untracked=False, staged=False):
    """Stash the changes (untracked files too when asked), or only what is staged."""
    if staged and not R.git(repo, "diff", "--cached", "--name-only"):
        return {"ok": False, "status": f"{Path(repo).name}: nothing staged to stash."}
    if not R.git(repo, "status", "--porcelain", f"--untracked-files={'all' if untracked else 'no'}"):
        return {"ok": False, "status": f"{Path(repo).name}: nothing to stash."}
    message = str(message).strip()
    return git_act(repo, "stashed", "stash", "push", "-q", *(["-u"] if untracked else []), *(["--staged"] if staged else []), *(["-m", message] if message else []))


STASH_DONE = {"apply": "applied", "pop": "popped", "drop": "dropped"}


def scm_stash_do(issue, g, repo, hash, action):
    """Apply, pop or drop one stash, found by its hash where it is now."""
    if action not in STASH_DONE:
        return {"error": "not something this window does to a stash"}
    ref = next((s["ref"] for s in scm_stashes(issue, g, repo)["stashes"] if s["hash"] == hash), None)
    if not ref:
        return {"ok": False, "status": "That stash is gone: it was used or dropped somewhere else."}
    return git_act(repo, f"{STASH_DONE[action]} {ref}", "stash", action, "-q", ref)


def scm_stash_clear(issue, g, repo):
    return git_act(repo, "dropped every stash", "stash", "clear")


def scm_worktrees(issue, g, repo):
    """The repository's worktrees, the main one first, [{"path", "branch", "main"}]; branch "" when detached."""
    trees = []
    for block in (R.git(repo, "worktree", "list", "--porcelain") or "").split("\n\n"):
        f = dict(line.split(" ", 1) if " " in line else (line, "") for line in block.splitlines())
        if "worktree" in f and "bare" not in f:
            trees.append({"path": f["worktree"], "branch": f.get("branch", "").removeprefix("refs/heads/"), "main": not trees})
    return {"worktrees": trees}


def scm_worktree_add(issue, g, repo, path, ref=None, new=None):
    """Create Worktree in a new folder: on a new branch (from ref when given), or on a branch or tag as it is."""
    if not named(path) or not Path(path).is_absolute() or Path(path).exists():
        return {"ok": False, "status": "Not created: the worktree needs a new folder, as a full path."}
    if ref is not None and ref not in refs_of(repo):
        return {"ok": False, "status": "Not created: the repository has no such branch or tag."}
    if new is not None and not branch_name_ok(repo, new):
        return {"ok": False, "status": f"Not created: '{new}' cannot be a branch name."}
    if new is None and ref is None:
        return {"ok": False, "status": "Not created: pick a branch or name a new one."}
    return git_act(repo, f"created the worktree {Path(path).name}", "worktree", "add", *(["-b", new] if new else []), "--", path, *([ref] if ref else []))


def scm_worktree_remove(issue, g, repo, path, force=False):
    """Delete a worktree other than the main one; one with changes needs force, the user's second yes."""
    trees = scm_worktrees(issue, g, repo)["worktrees"]
    if path not in {w["path"] for w in trees if not w["main"]}:
        return {"ok": False, "status": "Not deleted: that is not one of the repository's worktrees."}
    done = git_act(trees[0]["path"], f"deleted the worktree {Path(path).name}", "worktree", "remove", *(["--force"] if force else []), "--", path)
    return {**done, "need": "force"} if not done["ok"] and re.search(r"modified or untracked|use --force", done["said"]) else done


def blob(repo, spec):
    """A file's bytes as git keeps them (rev:path; :path for the index); None when that side has no such file."""
    try:
        r = subprocess.run(["git", "--no-optional-locks", "-C", repo, "cat-file", "blob", spec], capture_output=True, timeout=5)
    except (OSError, subprocess.TimeoutExpired):
        return None
    return r.stdout if r.returncode == 0 else None


def disk(repo, path):
    f = Path(repo) / path
    try:
        return f.read_bytes() if f.is_file() else None
    except OSError:
        return None


def as_text(data):
    # final=False drops a character cut in half at the limit instead of showing a broken one
    return codecs.getincrementaldecoder("utf-8")("replace").decode((data or b"")[:FT.LIMIT], final=len(data or b"") <= FT.LIMIT)


DIFF_LETTER = {"M": "M", "A": "A", "D": "D", "R": "M", "U": "A", "C": "M"}  # a Source Control letter, as file_diff reads it


def diff(issue, g, repo, path, letter="M", stage=None, commit=None):
    """One file's diff: HEAD against the disk; stage "staged" HEAD against the index, "changes" the index against the
    disk; commit (a hash) its first parent against it. Also the whole file before and after ("" for a side that has
    none, both "" when either is binary), each up to LIMIT bytes."""
    if repo not in repos_of(g):
        return {"error": "not one of this group's repositories"}
    if letter not in DIFF_LETTER:
        return {"error": "not a kind of change this window knows"}
    if stage not in (None, "staged", "changes"):
        return {"error": "not a part of the Source Control view this window knows"}
    try:
        FT.locate(repo, path)  # the file page's own rules: nothing outside the repository, nothing named like a secret
    except ValueError as e:
        return {"error": str(e)}
    if commit is not None:
        found = commit_of(repo, commit)
        if not found:
            return {"error": "not a commit of this repository"}
        text, before, after = R.git(repo, LITERAL, "diff", found[1], found[0], "--", path), blob(repo, f"{found[1]}:{path}"), blob(repo, f"{found[0]}:{path}")
    elif stage == "staged":
        text, before, after = R.git(repo, LITERAL, "diff", "--cached", "--", path), blob(repo, f"HEAD:{path}"), blob(repo, f":{path}")
    elif stage == "changes":
        before, after = blob(repo, f":{path}"), disk(repo, path)
        text = R.git(repo, LITERAL, "diff", "--", path) if before is not None else R.git(repo, "diff", "--no-index", "--", "/dev/null", path, ok=(0, 1))
    else:
        text, before, after = R.file_diff(repo, path, DIFF_LETTER[letter]), blob(repo, f"HEAD:{path}"), disk(repo, path)
    rows = R.diff_lines(text or "")  # as it is: only the user sees the window
    add, rem = sum(r[2] == "+" for r in rows), sum(r[2] == "-" for r in rows)
    rows = rows[1:] if rows and rows[0][2] == "@" else rows  # a hunk break only between hunks
    left, right = R.side_by_side(rows)
    binary = any(b"\0" in d[:FT.LIMIT] for d in (before, after) if d)
    # a one-column row also carries the line a comment on it cites: the new file's number, the old one for a removed line
    return {"one": [(o if s != "+" else n, s, t, o if s == "-" else n) for o, n, s, t in rows], "left": left, "right": right, "add": add, "rem": rem,
            "before": "" if binary else as_text(before), "after": "" if binary else as_text(after), "binary": binary}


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
            return {"ok": False, "status": "Not sent as a yes: the plan is not on your screen. Open the Chat tab, read the plan, then type yes."}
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
    # these hold how the work is done, or let a broken rule stand, so the user's own click answers each one
    if kind in ("approach", "deviation", "waiver"):
        return f"Every {kind} card is answered by you, in vibe mode too."
    if R.SET.for_task(g)["permissions"].get(kind) != "ask":
        return f"This task's permissions ask for every {kind} card each time."
    if kind in ("push", "pull-request"):
        e = card["exact"]
        branch, remote = (e["branch"], e["remote"]) if kind == "push" else (e["base"], "origin")
        head = C.git(e["repo"], "symbolic-ref", "--short", f"refs/remotes/{remote}/HEAD") or ""
        if branch in {"main", "master", head.split("/", 1)[-1]}:
            return f"A {'push' if kind == 'push' else 'pull request'} to {branch} is asked every time, in vibe mode too."
    return None


def card_answer(issue, g, id, version, hash, choice, text="", vibe=None, steps=None):
    """The user's own click on a card: Approve, Change or Reject. Recorded only for the newest version, with the very
    content that was on screen (hash), and only once. The record is the user's act: it stays even when the coordinator
    cannot be told right now.
    steps (an approach card only): {step id: "approve" or "reject"} for every step of the card; choice is then
    "approve" when any step is approved, "reject" when every one is rejected.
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
        if choice == "change" and card["kind"] == "deviation":
            return {"ok": False, "status": "Not recorded: a deviation card is answered Accept or Reject."}
        if choice == "change" and card["kind"] == "waiver":
            return {"ok": False, "status": "Not recorded: a waiver card is answered Approve or Reject."}
        if choice == "change" and not text:
            return {"ok": False, "status": "Say what to change, then press Change again."}
        if steps is not None:
            if card["kind"] != "approach":
                return {"ok": False, "status": "Not recorded: only an approach card is answered step by step."}
            ids = [str(s.get("step", n)) for n, s in enumerate(card["exact"]["steps"], 1)]
            steps = {str(k): v for k, v in steps.items()} if isinstance(steps, dict) else None
            if steps is None or set(steps) != set(ids) or not all(v in ("approve", "reject") for v in steps.values()):
                return {"ok": False, "status": f"Not recorded: answer every step of this card ({', '.join(ids)}), each with approve or reject."}
            if choice != ("approve" if "approve" in steps.values() else "reject"):
                return {"ok": False, "status": "Not recorded: the card is approved when any step is, and rejected when every step is."}
        auto = False
        if vibe is not None:
            why = "Only an approval can be given always." if choice != "approve" else always_refused(g, card)
            if not why and not vibe.get("grant") and card["kind"] not in (vibe.get("always") or []):
                why = f"You have not chosen Approve always for {card['kind']} cards."
            if why:
                return {"ok": False, "status": f"Not approved always: {why} Answer this card yourself."}
            auto = not vibe.get("grant")
        R.record(g, "card-answers.jsonl", {"id": id, "version": version, "hash": hash, "kind": card["kind"], "choice": choice,
                                         "text": text, "at": R.now(), "by": "always" if auto else "window", **({"steps": steps} if steps else {})})
        if choice == "approve" and card["kind"] == "implement":  # the plan's yes, where every reader of the plan looks for it
            R.record(g, "plan-approvals.jsonl", {"version": card["exact"]["plan_version"], "at": R.now(), "text": f"approved card {id} version {version}"})
        words = {"approve": "Approve", "change": f"Change: {text}", "reject": f"Reject: {text}" if text else "Reject"}[choice]
        if steps:  # "Approve: steps 1, 3 approved; step 2 rejected, revise it before work on it starts", in the card's order
            said = [f"{'step' if len(got) == 1 else 'steps'} {', '.join(got)} {verb}" for answer, verb in (("approve", "approved"), ("reject", "rejected"))
                    if (got := [i for i in ids if steps[i] == answer])]
            them = "it" if list(steps.values()).count("reject") == 1 else "them"
            words = f"{choice.capitalize()}: " + "; ".join(said) + (f", revise {them} before work on {them} starts" if "reject" in steps.values() else "")
        if auto:  # the coordinator is told it was not a click on this card: the user allowed its kind for this run
            words += f" (automatic: the user's position for this run approves {card['kind']} cards)"
        told = not R.at_prompt(R.hc("read", f"{issue}-coordinator") or "") and R.hc_ok(
            "send", f"{issue}-coordinator", f"[from the user, card {id} version {version} ({card['kind']})] {words}")
        did = "Approved automatically" if auto else {"approve": "Accepted" if card["kind"] == "deviation" else "Approved", "change": "Change asked", "reject": "Rejected"}[choice]
        put_back = " The builder is asked to put back the files listed; the work stays paused." if card["kind"] == "deviation" and choice == "reject" else ""
        return {"ok": True, "told": told, "kind": card["kind"], "status": f"{did}: {card['title']}.{put_back}" + (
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


def rules_show(issue, g):
    """The rules table: every rule in the global notepads, what is wrong in them, and the notepads by file name, for
    their tabs. rules.py reads the rules, as the sessions' check does. Also what a card that names a rule reads."""
    out = rules_cli("show")[1]
    if not isinstance(out, dict) or "rules" not in out:
        return {"error": " ".join(out.get("problems") or []) or "The notepads could not be read."}
    return {**out, "notepads": notepads_list(issue, g)["notepads"]}


def lint_repo(issue, g, run=False):
    """Check whole repo, from the Rules page: with run, every lint rule that holds over each task repository (rules.py
    lint-repo, which keeps the answer); without, the last answer kept, from the page or a session's lint_repo tool."""
    if not run:
        return R.load(g / "lint-repo.json", {}) or {"repos": []}
    ok, out = rules_cli("lint-repo", str(g), timeout=600)
    return out if ok and "repos" in out else {"error": " ".join(out.get("problems") or []) or "The repositories could not be checked."}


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


# The global notepads: Markdown or HTML files every task shares (guidelines, and the code rules checked in them). The
# engine owns them (rules.py: the folder, the shipped ones copied in on the first run, a new rule's id on save); the
# bridge checks a name at the door and asks it. The window names one by its file name ("Code guidelines.md"); rules.py
# by its name and format.
NOTEPAD_NAME = re.compile(r"[^\W_][\w .,()'&+-]{0,79}")  # any notepad the engine reads (rules.py NAME): no / and no leading dot
NOTEPAD_NEW = re.compile(r"[A-Za-z0-9_-]([A-Za-z0-9 _-]{0,78}[A-Za-z0-9_-])?")  # a name the user gives a new one
NOTEPAD_KINDS = ("md", "html")
NOTEPAD_MAX = 512 * 1024


def rules_cli(*args, text=None, timeout=30):
    """One `rules.py` call: (it worked, what it answered as JSON). A refusal is {"problems": [sentences]}."""
    r = subprocess.run([sys.executable, str(SKILL / "scripts" / "rules.py"), *args], input=text, capture_output=True, text=True, timeout=timeout,
                       env={**os.environ, "CLAUDE_GROUP_CONFIG": str(R.SET.CONFIG)})  # the settings folder this bridge reads
    try:
        return r.returncode == 0, json.loads(r.stdout)
    except ValueError:
        return False, {"problems": [(r.stderr or r.stdout).strip() or "The notepads could not be read."]}


def notepad_split(name, new=False):
    """(name, format) of a notepad's file name; ValueError for a path, a leading dot or another ending."""
    stem, dot, kind = str(name or "").rpartition(".")
    if not dot or kind not in NOTEPAD_KINDS or not (NOTEPAD_NEW if new else NOTEPAD_NAME).fullmatch(stem):
        raise ValueError("A notepad's name is letters, digits, spaces, - and _, then .md or .html.")
    return stem, kind


def notepad_of(p):
    return {"name": f"{p['name']}.{p['format']}", "title": p["name"], "kind": p["format"]}


def notepads_list(issue, g):
    """Every global notepad, A to Z, with how many code or plan rules it holds; the folder, to name when there is none."""
    out = rules_cli("notepads")[1]
    if not isinstance(out, list):
        return {"error": " ".join(out.get("problems") or []), "folder": str(R.SET.notepads_dir()), "notepads": []}
    return {"folder": str(R.SET.notepads_dir()), "notepads": [{**notepad_of(p), "rules": p.get("rules", 0)} for p in out]}


def notepad_read(issue, g, name):
    try:
        stem, kind = notepad_split(name)
    except ValueError as e:
        return {"error": str(e)}
    ok, out = rules_cli("read", stem)
    if not ok or out.get("format") != kind:
        return {"error": f"There is no notepad called {name}."}
    if len(out["text"]) > NOTEPAD_MAX:
        return {"error": f"{name} is larger than {NOTEPAD_MAX // 1024} KB, so it is not shown."}
    return {**notepad_of(out), "text": out["text"]}


def notepad_check(issue, g, name, text):
    """What a draft would hold, nothing written: {rules, problems}, a broken rule line named as a save would name it.
    A Markdown rule line with no id yet is not one: the save gives it one."""
    try:
        stem, kind = notepad_split(name)
    except ValueError as e:
        return {"rules": [], "problems": [str(e)]}
    out = rules_cli("check", stem, text=str(text or ""))[1]
    if kind == "md":
        out["problems"] = [p for p in out.get("problems") or [] if "the rule has no id" not in p]
    return out


def notepad_save(name, text, new):
    """The user's Save, through the engine: a rule line it cannot read refuses the whole save and says why; a new rule
    line gets its id. new: no notepad of that name may be there yet, of either kind."""
    text = str(text or "")
    try:
        stem, kind = notepad_split(name, new)
    except ValueError as e:
        return {"ok": False, "status": str(e)}
    if len(text.encode("utf-8")) > NOTEPAD_MAX:
        return {"ok": False, "status": f"Not saved: a notepad holds at most {NOTEPAD_MAX // 1024} KB."}
    pads = rules_cli("notepads")[1]
    there = [p["format"] for p in pads if p["name"] == stem] if isinstance(pads, list) else []
    if new and there:
        return {"ok": False, "status": f"There is a notepad called {stem} already."}
    if not new and kind not in there:
        return {"ok": False, "status": f"There is no notepad called {name}."}
    ok, out = rules_cli("save", stem, "--format", kind, text=text)
    if not ok:
        return {"ok": False, "status": "Not saved: " + " ".join(out.get("problems") or []), "problems": out.get("problems") or []}
    added = out.get("added") or []
    return {"ok": True, "status": f"{'Made' if new else 'Saved'} the notepad {stem}." + (f" New rules got the ids {', '.join(added)}." if added else ""),
            **notepad_of({"name": stem, "format": kind}), "added": added}


def notepad_write(issue, g, name, text):
    return notepad_save(name, text, new=False)


def notepad_new(issue, g, name, text=""):
    return notepad_save(name, text, new=True)


def notepad_remove(issue, g, name):
    # shortcut: rules.py has no remove yet, so the bridge deletes the file itself, inside the folder only; use the engine's once it has one
    try:
        stem, kind = notepad_split(name)
        home = R.SET.notepads_dir().resolve()
        f = home / f"{stem}.{kind}"
        if f.resolve().parent != home:
            raise ValueError("That notepad is not in the notepads folder.")
        f.unlink()
    except ValueError as e:
        return {"ok": False, "status": str(e)}
    except FileNotFoundError:
        return {"ok": False, "status": f"There is no notepad called {name}."}
    return {"ok": True, "status": f"Removed the notepad {stem}."}


# The skills ai_sloth sessions load: one folder of plugin folders beside config.json. The engine owns it (skills.py:
# the first-use import, the copies, who uses a skill); the bridge checks a name at the door and asks it. Every answer
# is the engine's JSON, or {"problems": [sentences]}.
SKILL_BAD = {"problems": ["A skill is named <plugin>:<name>, in small letters, digits and dashes."]}


def skills_cli(*args, text=None):
    r = subprocess.run([sys.executable, str(SKILL / "scripts" / "skills.py"), *args], input=text, capture_output=True, text=True, timeout=120,
                       env={**os.environ, "CLAUDE_GROUP_CONFIG": str(R.SET.CONFIG)})  # the settings folder this bridge reads
    try:
        return json.loads(r.stdout)
    except ValueError:
        return {"problems": [(r.stderr or r.stdout).strip() or "The skills could not be read."]}


def skill_ok(full):
    return isinstance(full, str) and SK.FULL.fullmatch(full)


def skills_list(issue, g):
    """Every plugin folder and its skills, the user's own first, then the rest A to Z; and Claude Code's bundled ones."""
    out = skills_cli("list")
    return {**out, "own": SK.OWN} if "plugins" in out else out


def skill_read(issue, g, skill):
    return skills_cli("read", skill) if skill_ok(skill) else SKILL_BAD


def skill_save(issue, g, skill, text):
    return skills_cli("save", skill, text=str(text or "")) if skill_ok(skill) else SKILL_BAD


def skill_new(issue, g, name):
    if not (isinstance(name, str) and SK.NAME.fullmatch(name)):
        return {"problems": ["A skill's name is 1 to 64 small letters, digits and dashes, starting with a letter or digit."]}
    return skills_cli("new", name)


def skill_remove(issue, g, skill):
    return skills_cli("remove", skill) if skill_ok(skill) else SKILL_BAD


def skill_usage(issue, g, skill):
    return skills_cli("usage", skill) if skill_ok(skill) else SKILL_BAD


def skills_import_list(issue, g):
    return skills_cli("import", "--list")


def skills_import(issue, g, names):
    """Copy the named skills from ~/.claude. At least one is named: with none the engine would copy its usual set."""
    if not isinstance(names, list) or not names or not all(isinstance(n, str) and (SK.NAME.fullmatch(n) or SK.FULL.fullmatch(n)) for n in names):
        return {"problems": ["Tick at least one skill to import."]}
    return skills_cli("import", *names)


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


def files_list(issue, g, sub="", compact=False):
    """One level of the task's folder, for the window's Files tree (compact: VS Code's compact folders). A refusal
    comes back as a sentence to show."""
    folder = task_folder(g)
    if not folder:
        return {"error": "This task has no folder to show."}
    try:
        return {"entries": FT.entries(folder, sub, compact is True)}
    except ValueError as e:
        return {"error": str(e)}


def files_paths(issue, g):
    """Every file of the task's folder the Files tree shows, for the window's Go to File (ctrl+p)."""
    folder = task_folder(g)
    return {"paths": FT.paths(folder)} if folder else {"error": "This task has no folder to show."}


def files_exist(issue, g, paths):
    """Which of these paths are files of the task's folder the window may show: a chat link `path:line` is a link only for those.
    A secret, a path outside the folder and one that is not there are all simply "no"."""
    folder = task_folder(g)
    out = {}
    for p in (paths if isinstance(paths, list) else [])[:60]:
        if not isinstance(p, str) or not p or len(p) > 300:
            continue
        try:
            out[p] = bool(folder) and FT.locate(folder, p).is_file()
        except (ValueError, OSError):  # Locked is a ValueError
            out[p] = False
    return {"ok": True, "exist": out}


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


def files_new(issue, g, path, folder=False):
    root = task_folder(g)
    if not root:
        return {"error": "This task has no folder to show."}
    try:
        return FT.create(root, path, bool(folder))
    except ValueError as e:
        return {"error": str(e)}


def files_move(issue, g, path, to):
    folder = task_folder(g)
    if not folder:
        return {"error": "This task has no folder to show."}
    try:
        return FT.move(folder, path, to)
    except ValueError as e:
        return {"error": str(e)}


def files_delete(issue, g, path):
    """Moved to the app's backups folder, not erased, so a mistaken delete can be undone."""
    folder = task_folder(g)
    if not folder:
        return {"error": "This task has no folder to show."}
    try:
        return FT.delete(folder, path, backups(issue))
    except ValueError as e:
        return {"error": str(e)}


def search(issue, g, query, regex=False, case=False, word=False, include="", exclude="", limit=2000):
    """The Search view over the task's folder; filetree decides which files may be searched."""
    folder = task_folder(g)
    if not folder:
        return {"error": "This task has no folder to show."}
    try:
        return FT.search(folder, query, bool(regex), bool(case), bool(word), include, exclude, max(1, min(int(limit), 10000)))
    except ValueError as e:
        return {"error": str(e)}


def replace(issue, g, path, query, replacement, regex=False, case=False, word=False, line=None, start=None):
    """The user's own Replace from the Search view: every match in one file, or the one at line and start. Saved
    as the editor saves. "changed": the file changed on disk meanwhile."""
    folder = task_folder(g)
    if not folder:
        return {"error": "This task has no folder to show."}
    try:
        return FT.replace(folder, path, query, replacement, backups(issue), bool(regex), bool(case), bool(word), line, start)
    except FT.Changed as e:
        return {"error": str(e), "changed": True}
    except ValueError as e:
        return {"error": str(e)}
    except OSError as e:
        return {"error": f"{path} could not be saved: {e.strerror}."}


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


def stage_now(g, agreed, steps):
    return R.stage_of(g, bool(agreed), steps) if started(g) else 0


def agent_sign(g):
    """The agent's sign-off of the stage the engine has the task at (stages.py sign, the sign_stage tool), for the Agent
    mark of the step now; None until it signs, or in a task without stages."""
    s = ST.load(g)
    signed = s and s is not ST.BROKEN and (s.get("signed") or {}).get("agent")
    return f"Signed off stage {s['stage']} ({ST.NAMES[s['stage'] - 1]}): {signed['what']}" if signed else None


def tasks(issue, g):
    """Every ai_sloth task beside this one; its state is stopped (none runs), asks (one waits at a question), running
    or idle."""
    out = []
    for d in sorted(g.parent.glob("sloth-*")):
        j = R.load(d / "group.json", {})
        if not isinstance(j, dict) or j.get("front") != "ai_sloth":
            continue
        live = R.live_terminals(d.name)[1]
        states = list(live.values())
        plan, steps = R.read_plan(d / "plan.md"), R.SET.for_task(d)["steps"]
        agreed = R.approval(d, plan["version"]) if plan else None
        out.append({"issue": d.name, "id": j.get("name") or d.name[len("sloth-"):], "folder": str(d), "cwd": (j.get("cwd") or {}).get("coordinator"),
                    "title": j.get("task_title"),
                    "state": "stopped" if not states else "asks" if "blocked" in states else "running" if "working" in states else "idle",
                    "stage": steps[stage_now(d, agreed, steps)]["name"] if steps else None, "agents": [n.rsplit("-", 1)[-1][:1].upper() for n in live]})
    return {"tasks": out}


# A report's whiteboard: the board's edits are kept in the task's folder (whiteboards/<key>.json, the key being the first
# 16 characters of the SHA-256 of the diagram's text, made by the window) with the short text outline beside it
# (whiteboards/<key>.txt), which is all an agent reads: its boxes, arrows and notes, never the drawing.
WHITEBOARD_KEY = re.compile(r"[0-9a-f]{16}")
WHITEBOARD_MAX = 5 * 1024 * 1024


def whiteboard_load(issue, g, key):
    if not WHITEBOARD_KEY.fullmatch(key or ""):
        return {"ok": False, "error": "that is not a whiteboard."}
    try:
        return {"ok": True, "scene": json.loads((g / "whiteboards" / f"{key}.json").read_text())}
    except (OSError, ValueError):
        return {"ok": True, "scene": None}  # none kept yet, or a file that is not a board: the diagram starts again


def whiteboard_save(issue, g, key, scene, outline=""):
    if not WHITEBOARD_KEY.fullmatch(key or ""):
        return {"ok": False, "error": "that is not a whiteboard."}
    text = json.dumps(scene)
    if len(text) > WHITEBOARD_MAX:
        return {"ok": False, "error": "this whiteboard is too big to keep."}
    d = g / "whiteboards"
    d.mkdir(exist_ok=True)
    for name, body in ((f"{key}.json", text), (f"{key}.txt", str(outline)[:20000] + "\n")):
        R.save(d / name, body)
    return {"ok": True}


COMMENT_KINDS = ("review", "info")
COMMENT_SEVERITY = ("blocker", "major", "minor", "info")
COMMENT_BODY_MAX = 20000
COMMENT_OPEN = ("open", "resolved_by_ai")  # the ones the window still shows on their line


def comments_list(issue, g):
    return {"ok": True, "comments": [c for c in RC.records(g) if c.get("status") != "deleted"]}


def comment_add(issue, g, file, line, body, kind="review", end_line=None, side="new", commit=None, severity="minor", blocking=False):
    body = (body or "").strip()
    if not body or len(body) > COMMENT_BODY_MAX:
        return {"ok": False, "error": "A comment needs words, and not more than 20000 characters."}
    if (not isinstance(file, str) or not file or len(file) > 300 or file.startswith("/") or ".." in file.split("/")
            or not isinstance(line, int) or isinstance(line, bool) or line < 1):
        return {"ok": False, "error": "A comment belongs to a line of a file in the task's folder."}
    if kind not in COMMENT_KINDS or side not in ("new", "old") or severity not in COMMENT_SEVERITY:
        return {"ok": False, "error": "That kind of comment is not known."}
    if end_line is not None and (not isinstance(end_line, int) or end_line < line):
        end_line = None
    with RC.locked(g):
        ids = [int(c["id"][1:]) for c in RC.records(g) if re.fullmatch(r"k\d+", c["id"])]
        row = {"id": f"k{max(ids, default=0) + 1}", "at": R.now(), "by": "user", "file": file, "line": line,
               "end_line": end_line, "side": side, "commit": commit, "kind": kind, "rule": None, "severity": "info" if kind == "info" else severity,
               "blocking": bool(blocking) and kind == "review", "body": body, "status": "open", "assignee": None, "replies": []}
        RC.write(g, row)
    return {"ok": True, "comment": row}


def comment_do(issue, g, id, action, text="", assignee=None):
    if action == "assign" and assignee not in R.roles_of(R.load(g / "group.json", {})):
        return {"ok": False, "error": "Pick a session of this task to assign it to."}
    text = (text or "").strip()
    with RC.locked(g):
        row = next((c for c in RC.records(g) if c["id"] == id and c.get("status") != "deleted"), None)
        if not row:
            return {"ok": False, "error": "That comment is not there any more."}
        review, status = row.get("kind") != "info", row.get("status")
        if action == "delete":
            if review:
                return {"ok": False, "error": "A review comment ends resolved, closed or cancelled; only an information comment is deleted."}
            row["status"] = "deleted"
        elif action == "reply":
            if not text or len(text) > COMMENT_BODY_MAX:
                return {"ok": False, "error": "A reply needs words."}
            row["replies"] = [*row.get("replies", []), {"by": "user", "at": R.now(), "body": text}]
        elif not review:
            return {"ok": False, "error": "An information comment needs no action; it can be deleted."}
        elif status not in COMMENT_OPEN:
            return {"ok": False, "error": f"That comment is already {status.replace('_', ' ')}."}
        elif action == "resolve":
            row["status"] = "resolved"
        elif action == "accept":
            if status != "resolved_by_ai":
                return {"ok": False, "error": "Only a fix an agent has made can be accepted."}
            row["status"] = "resolved"
        elif action == "close":
            row["status"] = "closed"
        elif action == "cancel":
            row["status"] = "cancelled"
        elif action == "assign":
            row["assignee"] = assignee
        else:
            return {"ok": False, "error": "That action is not known."}
        RC.write(g, row)
    out = {"ok": True, "comment": row}
    if action == "assign":  # the session is told the usual way, in the user's name
        told = send(issue, g, f"fix review comment {id} on {row['file']}:{row['line']}: {row['body']}", role=assignee)
        out["told"] = told["status"]
    return out


SLUG = re.compile(r"[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?")


def notes_list(issue, g):
    return {"ok": True, "notes": TD.notes(g)}


def note_add(issue, g, body, file=None, line=None):
    row, why = TD.note_add(g, "user", body, file, line)
    return {"ok": True, "note": row} if row else {"ok": False, "error": why}


def note_do(issue, g, id, action, text=""):
    row, why = TD.note_do(g, id, action, text)
    return {"ok": True, "note": row} if row else {"ok": False, "error": why}


def taskdocs_list(issue, g):
    return {"ok": True, "docs": TD.index(g)}


def taskdoc_read(issue, g, slug):
    if not isinstance(slug, str) or not SLUG.fullmatch(slug):
        return {"ok": False, "error": "That is not a document."}
    try:
        return {"ok": True, "text": (g / "docs" / f"{slug}.md").read_text()}
    except OSError:
        return {"ok": False, "error": "That document is not there."}


def taskdoc_add(issue, g, title, text, summary=""):
    entry, why = TD.add(g, "user", title, text, summary)
    return {"ok": True, "doc": entry} if entry else {"ok": False, "error": why}


def taskdoc_save(issue, g, slug, text):
    entry, why = TD.update(g, "user", slug, text)
    return {"ok": True, "doc": entry} if entry else {"ok": False, "error": why}


COMMANDS = {"state": state, "team": team, "peek": peek, "diff": diff, "send": send, "answer": answer,
            "card_answer": card_answer, "permission_answer": permission_answer, "answer_question": answer_question, "pad_add": pad_add, "pad_remove": pad_remove, "pad_edit": pad_edit,
            "notepads_list": notepads_list, "notepad_read": notepad_read, "notepad_write": notepad_write, "notepad_new": notepad_new, "notepad_remove": notepad_remove,
            "notepad_check": notepad_check, "skills_list": skills_list, "skill_read": skill_read, "skill_save": skill_save, "skill_new": skill_new,
            "skill_remove": skill_remove, "skill_usage": skill_usage, "skills_import_list": skills_import_list, "skills_import": skills_import,
            "settings_get": settings_get, "settings_check": settings_check, "settings_card": settings_card, "settings_do": settings_do, "rules_show": rules_show, "lint_repo": lint_repo, "notes_list": notes_list, "note_add": note_add, "note_do": note_do, "taskdocs_list": taskdocs_list, "taskdoc_read": taskdoc_read, "taskdoc_add": taskdoc_add, "taskdoc_save": taskdoc_save, "comments_list": comments_list, "comment_add": comment_add, "comment_do": comment_do, "whiteboard_load": whiteboard_load, "whiteboard_save": whiteboard_save, "files_list": files_list, "files_paths": files_paths,"files_exist": files_exist, "files_read": files_read, "files_write": files_write, "files_new": files_new, "files_move": files_move, "files_delete": files_delete, "doc_read": doc_read,
            "search": search, "replace": replace, "scm": scm, "commit_files": commit_files, "tasks": tasks,
            **{f.__name__: f for f in (scm_pull, scm_sync, scm_fetch, scm_remotes, scm_push, scm_commit, scm_undo_commit, scm_rebase_abort, scm_branches,
                                       scm_checkout, scm_rename_branch, scm_delete_branch, scm_delete_remote_branch, scm_merge, scm_rebase,
                                       scm_remote_add, scm_remote_remove, scm_tag, scm_tag_delete, scm_push_tags, scm_stashes, scm_stash, scm_stash_do,
                                       scm_stash_clear, scm_worktrees, scm_worktree_add, scm_worktree_remove, scm_stage, scm_unstage, scm_discard, scm_ignore)}}


def call(issue, g, cmd, args):
    """One request. A session it names must be one of this task's own: a terminal's name is the task's id and the
    session's name joined, so any other word could reach another task's terminal."""
    role = args.get("role")
    if role is not None and role not in R.roles_of(R.load(g / "group.json", {})):
        return {"ok": False, "error": "this task has no session of that name."}
    if cmd.startswith("scm_") and args.get("repo") not in repos_of(g):
        return {"error": "not one of this group's repositories"}
    if cmd.startswith("scm_") or cmd in ("files_write", "files_new", "files_move", "files_delete", "replace", "card_answer", "permission_answer", "send", "answer", "answer_question"):
        WROTE[0] += 1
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
