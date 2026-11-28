#!/usr/bin/env python3
"""How a session group is read, with no screen of its own: the group folder's files (plan.md, inbox.jsonl, group.json,
prs.json, services.json, reports/, points/), `hc ls` and `hc read` for the terminals, `git diff` (no index refresh) in
the session's folder, and the sessions' own transcripts. The terminal talk app (talk.py) and the desktop window's
bridge (desktop/bridge.py) both read a group through this file. talk-errors.log gets each line of a .jsonl file it
could not read (skipped, never a crash)."""
import json
import os
import re
import socket
import subprocess
import tempfile
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

from plan import plan_parts, read_plan  # noqa: F401  plan.md has one reader; both names are part of reading a group
import settings as SET  # what the user may set: presets, the steps and their signs, the side bar
import ptyctl  # the pty host's socket: the terminal command's own client

HC = os.environ.get("HC") or str(Path(__file__).resolve().parent / "hc")  # the app's own terminal command (paths.sh)
HC_OWN = os.path.realpath(Path(__file__).resolve().parent / "hc")
HC_TIMEOUT = float(os.environ.get("CLAUDE_GROUP_HC_TIMEOUT", "5"))  # seconds one terminal call may take

# Icon plus word, never the icon alone. Notes that wait for the user say so.
KINDS = {"info": ("ℹ️  Result", ""), "question": ("❓ Decision needed", "waiting for you"),
         "approve": ("✋ Waiting for your yes", "waiting for you")}
ROLES = ("coordinator", "builder", "tester")
STAGES = ("Pre-plan", "Plan", "Build", "Test", "Review", "Done")
YES = re.compile(r"^(yes|go)\b", re.I)
# Any Claude Code selection or confirmation prompt: a numbered option under the ❯ cursor, a "Do you want / trust"
# question, or the dialog's own key hints. Only read, never answered.
PROMPT = re.compile(r"^\W*❯\s*\d+\.\s+\S|\bDo you (want|trust)\b|\btrust\b.*\?|\b(Esc|Enter) to (cancel|confirm|exit)\b", re.I)
RULE = re.compile(r"^\s*─{10,}")
ANSI = re.compile(r"\x1b\[[0-9;?]*[A-Za-z]")
NOISE = re.compile(r"^\s*([─━│┌┐└┘├┤╭╮╰╯]|❯|⏵|\? for shortcuts)|ctx │|shift\+tab")
# Status words in notes and plans get an icon (a coloured emoji): at the start of a table cell, a bullet or after ": ".
STATUS_WORDS = {"pass": "✅", "passed": "✅", "fail": "❌", "failed": "❌", "waiting": "⏳", "done": "✔️",
                "blocked": "⛔", "skipped": "➖", "running": "🔄"}
STATUS_RE = re.compile(r"(^|\|\s*|^\s*[-*]\s+|:\s+)(" + "|".join(STATUS_WORDS) + r")\b", re.I | re.M)


def now():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


_bad = set()  # (file, line number) already written to talk-errors.log


def jsonl(path):
    """The rows of a .jsonl file that are objects with a time ('at'). Any other line is skipped and logged once."""
    try:
        lines = path.read_text(errors="replace").splitlines()
    except OSError:
        return []
    rows = []
    for i, l in enumerate(lines, 1):
        if not l.strip():
            continue
        try:
            row = json.loads(l)
            if not isinstance(row, dict) or not isinstance(row.get("at"), str):
                raise ValueError("not an object with an 'at' time")
        except ValueError as e:
            if (str(path), i) not in _bad:
                _bad.add((str(path), i))
                try:
                    with open(path.parent / "talk-errors.log", "a") as fh:
                        fh.write(f"{now()} skipped {path.name} line {i}: {e}: {l[:200]}\n")
                except OSError:
                    pass
            continue
        rows.append(row)
    return rows


def load(path, default):
    try:
        return json.loads(path.read_text())
    except (OSError, ValueError):
        return default


def save_json(path, data):
    """Whole or not at all, so a reader never sees half a file."""
    fd, tmp = tempfile.mkstemp(prefix=f".{path.name}.", dir=path.parent)
    with os.fdopen(fd, "w") as fh:
        fh.write(json.dumps(data, indent=1) + "\n")
    os.replace(tmp, path)


def is_approval(line):
    """'yes', 'go', 'yes, go ahead': a short reply that starts with yes or go. A longer one is a message, not a yes."""
    return bool(YES.match(line.strip())) and len(line.split()) <= 4


def roles_of(j):
    """The sessions of a group, by name: the ones its preset started (settings.py), else the usual three. A name is
    small letters and digits, so one from a hand-edited file can never reach a command as anything else."""
    listed = [r for r in j.get("roles") or [] if isinstance(r, str) and re.fullmatch(r"[a-z][a-z0-9]{0,10}", r) and r != "conversation"]
    return listed or list(ROLES)


def session_dir(j):
    """The folder whose changes are shown: the builder's, else the only session's."""
    cwd = j.get("cwd") or {}
    return cwd.get("builder" if "builder" in roles_of(j) else "coordinator")


def files_stamp(g):
    """What the group's files look like now (time and size of each); the same stamp means nothing to re-read."""
    out = [int(datetime.now().timestamp() // 20)]  # and a full read every 20 s anyway, for edits a stamp misses
    for f in (SET.CONFIG, g / f"{SET.task_id(g.name)}.json"):  # the user's settings, and this task's own record
        try:
            st = f.stat()
            out.append([st.st_mtime_ns, st.st_size])
        except OSError:
            out.append(None)
    for n in ("plan.md", "plan-approvals.jsonl", "inbox.jsonl", "talk-sent.jsonl", "prs.json", "group.json", "points", "reports",
              "cards", "card-answers.jsonl", "card-used.jsonl", "notepad.jsonl", "terms.jsonl", "permissions", "permission-answers.jsonl",
              "approach", "doing", "progress.jsonl", "window-events.jsonl"):
        try:
            st = (g / n).stat()
            out.append([st.st_mtime_ns, st.st_size])
        except OSError:
            out.append(None)
    return out


def approval(g, version):
    """The user's yes to this version of the plan; None while it waits."""
    return next((a for a in reversed(jsonl(g / "plan-approvals.jsonl")) if a.get("version") == version), None)


def record(g, name, row):
    with open(g / name, "a") as fh:
        fh.write(json.dumps(row) + "\n")


def user_line(g, line, role=None, smith=False, asking=False, shown=None, waits="disk", extra="", files=None):
    """What a line the user typed does, decided before anything is sent. Either
      {"refused": "asking" | "plan not shown" | "plan changed", "version": the plan's version on disk}, or
      {"to": the session it goes to, "text": what that session gets, "rows": [(file, row)] to record once herdr took
       the line, "agreed": the plan version the line approves, else None}.
    role: the team member whose view is open (smith: its Agent Smith chat); None for the coordinator.
    asking: that session waits at a question of its own, where a pasted line would confirm whatever is highlighted.
    shown: the plan version on the user's screen; a short yes approves it only when it is also the one on disk.
    waits: which plan must still wait for a yes before a short yes counts as one: "shown" (the terminal app), "disk"
    (the window), or None when a typed yes approves nothing (an ai_sloth task). The two differ only while the screen
    is behind the disk; each product keeps the rule it had.
    extra is added to what the session gets; files are kept with the user's line."""
    if asking:
        return {"refused": "asking"}
    if role:
        return {"to": role, "text": f"[from the user] {'ask Agent Smith: ' if smith else ''}{line}" + extra, "rows": [], "agreed": None}
    p = read_plan(g / "plan.md")
    on_disk = p["version"] if p else None
    n = len(jsonl(g / "talk-sent.jsonl")) + 1  # the coordinator answers message n with a note marked re:n
    sent = ("talk-sent.jsonl", {"at": now(), "text": line, **({"files": files} if files else {})})
    waiting = {"shown": shown, "disk": on_disk}.get(waits)
    if waiting is not None and not approval(g, waiting) and is_approval(line):
        if shown is None:  # the plan was not on screen: a yes there is not a yes to the plan
            return {"refused": "plan not shown", "version": on_disk}
        if shown != on_disk:  # changed under the user's eyes: never approve unseen text
            return {"refused": "plan changed", "version": on_disk}
        text = f"[from the user, message {n}] yes — approves plan version {on_disk}"
        if line.lower().strip(" .!") not in ("yes", "go"):
            text += f' (their words: "{line}")'
        return {"to": "coordinator", "text": text + extra, "agreed": on_disk,
                "rows": [("plan-approvals.jsonl", {"version": on_disk, "at": now(), "text": line}), sent]}
    return {"to": "coordinator", "text": f"[from the user, message {n}] {line}" + extra, "rows": [sent], "agreed": None}


def open_questions(notes, sent):
    """Numbers (Q1, Q2 ... in arrival order) of the question and approve notes still waiting for the user. A reply
    answers the questions it opens with ('Q2: ...', as an answer box writes it; 'Q1, Q3: ...'); a Q<n> further in the
    text only mentions one. Otherwise it answers the newest open one, unless the reply is itself a question (ends
    with '?'): asking back is not an answer."""
    asks = [n for n in notes if KINDS.get(n.get("kind"), ("", ""))[1]]
    events = sorted([(n["at"], 0, i + 1) for i, n in enumerate(asks)] + [(s["at"], 1, str(s.get("text", ""))) for s in sent])
    still = []
    for _, what, x in events:
        if what == 0:
            still.append(x)
            continue
        named = {int(q) for q in re.findall(r"\d+", (re.match(r"\s*(?:q\d+\b(?:\s*(?:,|&|and)\s*)?)+", x, re.I) or [""])[0])}
        if named:
            still = [q for q in still if q not in named]
        elif still and not x.rstrip().endswith("?"):
            still.pop()
    return set(still)


ROWS_LINE = re.compile(r"^Rows?:[ \t]*([\d, \t\-–]+|[\d \t,]+and[ \t]+\d+)[ \t]*$", re.M | re.I)  # one line only


def row_points(g, n):
    """{row: point}. A brief's "Rows: 1-4" line says which plan rows its point covers; a row no brief names is point
    i, unless brief i names other rows."""
    named, own = {}, set()
    for f in g.glob("points/*.md"):
        if not f.stem.isdigit():
            continue
        try:
            m = ROWS_LINE.search(f.read_text(errors="replace")[:4000])
        except OSError:
            continue
        if not m:
            continue
        own.add(int(f.stem))
        for part in re.split(r"[,\s]+(?:and\s+)?", re.sub(r"\s*[-–]\s*", "-", m[1]).strip()):
            a, _, b = part.partition("-")
            if a.isdigit():
                for r in range(max(1, int(a)), min(n, int(b if b.isdigit() else a)) + 1):  # only rows the plan has
                    named.setdefault(r, int(f.stem))
    return {i: named.get(i, i if i not in own else None) for i in range(1, n + 1)}


def plan_reports(g, kinds):
    """For a task whose plan has rows: the time the last needed report arrived, when every row's point has a report
    of one of these kinds (reports/point-<p>-<kind>.md); None when one is missing. False: the plan has no rows."""
    plan = read_plan(g / "plan.md")
    n = len(plan_parts(plan["body"])[1]) if plan else 0
    if not n:
        return False
    times = []
    for p in set(row_points(g, n).values()):
        have = [f.stat().st_mtime for k in kinds if p is not None and (f := g / "reports" / f"point-{p}-{k}.md").exists()]
        if not have:
            return None  # a row with no point, or a point without its report: the whole plan is not there yet
        times.append(min(have))
    return datetime.fromtimestamp(max(times), timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def sign_time(g, when, agreed_at=None):
    """When a step's sign first showed in the group folder, as a UTC time text; None when it has not. A sign is one
    of the names settings.py lists (plan_agreed, built ...) or {"file": pattern, "text": ...}: a file of the task's
    notes folder, holding that text when one is given. True for a sign that holds but has no time of its own."""
    def first(*patterns, text=None):
        times = [f.stat().st_mtime for pattern in patterns for f in g.glob(pattern) if text is None or text in f.read_text(errors="replace")]
        return datetime.fromtimestamp(min(times), timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ") if times else None
    if isinstance(when, dict):
        return first(when["file"], text=when.get("text"))
    if when == "start":
        return True
    if when == "plan_agreed":
        return agreed_at or None
    if when == "building":  # an approved approach card's starting point (ai_sloth), or a point's go (claude-group)
        return first("approach/c*.base.json") or first("points/[0-9]*.md", text="Approved for local edits")
    if when in ("built", "tested"):  # every plan row's point; a task without plan rows: any report, as before
        whole = plan_reports(g, ["build"] if when == "built" else ["check", "test"])
        if whole is not False:
            return whole
        return first("reports/point-*-build.md") if when == "built" else first("reports/*-test.md", "reports/*-check.md")
    prs = [p for p in load(g / "prs.json", []) if isinstance(p, dict)]
    merged = any(str(p.get("state", "")).lower() == "merged" for p in prs)
    if when == "done":
        return first("reports/full-run.md") or merged or None
    if when == "pull_request_open":
        return bool(prs) or None
    if when == "pull_request_merged":
        return merged or None
    return None


def stage_of(g, agreed, steps=None):
    """Index of the furthest step the group folder shows evidence of. steps: the task's own list (settings.py);
    none given: the usual six, which is what the terminal app draws."""
    reached = [bool(sign_time(g, s["when"], agreed)) for s in steps or SET.STEPS]
    return max((i for i, r in enumerate(reached) if r), default=0)


def decorate(text, terms):
    """Status words get their icon; the first use of each known term becomes a link the user can click for its
    meaning (Markdown shows links underlined)."""
    text = STATUS_RE.sub(lambda m: f"{m[1]}{STATUS_WORDS[m[2].lower()]} {m[2]}", text)
    for i, term in enumerate(sorted(terms, key=len, reverse=True)):
        # not inside a link or a word, and not in a table rule
        text = re.sub(rf"(?<![\w\[/-]){re.escape(term)}(?![\w\]-])", lambda m: f"[{m[0]}](term:{i})", text, count=1, flags=re.I)
    return text


def screen_lines(raw):
    return [l.rstrip() for l in raw.splitlines() if l.strip() and not NOISE.search(l)]


def glimpse(lines):
    """The last tool call or reply line ('● Bash(...)'), else the last line on screen."""
    return next((l.strip() for l in reversed(lines) if l.lstrip().startswith("●")), lines[-1].strip() if lines else "nothing on screen yet")


def at_prompt(raw):
    """Is a Claude Code selection or confirmation prompt on this screen? A prompt replaces the input box, so only the
    lines below the last input box count (none when the box shows); without a box, the last 15 non-blank lines."""
    lines = [l for l in raw.splitlines() if l.strip()]
    box = max((i for i, l in enumerate(lines) if i and l.lstrip().startswith("❯") and RULE.match(lines[i - 1])
               and not re.match(r"\W*❯\s*\d+\.", l)), default=None)
    tail = lines[box + 1:] if box is not None else lines[-15:]
    # Under an input box that shows there is only the session's own status area. A notice there ("Usage limit reached
    # ... Esc to cancel") is no question: a question has something to choose, and the cursor marks it.
    if box is not None and not any(l.lstrip().startswith("❯") for l in tail):
        return False
    return any(PROMPT.search(l) and not l.lstrip().startswith("●") for l in tail)


def hc_run(args):
    """(exit code, output) of one terminal call; None when the host is missing or does not answer in time. The app's
    own command is asked in this process over the host's socket: no bash and Python started per question."""
    try:
        if os.path.realpath(HC) == HC_OWN:
            return ptyctl.call(list(args), timeout=HC_TIMEOUT)[:2]
        r = subprocess.run([HC, *args], capture_output=True, text=True, errors="replace", timeout=HC_TIMEOUT)
    except (OSError, subprocess.TimeoutExpired):
        return None
    return r.returncode, r.stdout


def hc(*args):
    """One terminal call's output; '' when it fails, None when the host is missing or does not answer in time."""
    r = hc_run(args)
    return None if r is None else r[1] if r[0] == 0 else ""


def hc_ok(*args):
    """Did one terminal call succeed? (send, keys)"""
    r = hc_run(args)
    return r is not None and r[0] == 0


def live_terminals(issue):
    """(herdr answered, {terminal name: its state word, such as working or blocked}) of the group's terminals that are
    alive. herdr keeps the last screen of an ended terminal and still hands it out, so a screen alone never shows that."""
    out = hc("ls", "--json", "--label", f"group={issue}")
    try:
        live = {t.get("name"): t.get("status") for t in json.loads(out or "{}").get("terminals", []) if t.get("state") in (None, "live")}
    except (ValueError, AttributeError):
        live = {}
    return out is not None, {name: s.get("state") if isinstance(s, dict) else s for name, s in live.items()}


def team_snapshot(issue, roles=ROLES):
    """(herdr reachable, {role: (state, screen lines)}): hc ls, then the screens of the live ones, read in parallel."""
    ok, live = live_terminals(issue)
    running = [r for r in roles if f"{issue}-{r}" in live]
    with ThreadPoolExecutor(max(3, len(running))) as ex:
        screens = dict(zip(running, ex.map(lambda r: hc("read", f"{issue}-{r}") or "", running)))
    team = {}
    for role in roles:
        if role not in screens:
            team[role] = ("stopped", [])
            continue
        status = live[f"{issue}-{role}"]
        raw = "\n".join([l for l in screens[role].splitlines() if l.strip()][-60:])  # a screen ends in blank rows
        state = "waiting" if status == "blocked" or at_prompt(raw) else "working" if status == "working" else "idle"
        team[role] = (state, screen_lines(raw))
    return ok, team


PROJECTS = Path(os.environ.get("CLAUDE_GROUP_PROJECTS", "~/.claude/projects")).expanduser()
HELPER_LINE = re.compile(r"^\s*◯\s*([\w:-]+)\s{2,}(.+?)\s*$")  # Claude Code's agent list: "◯ general-purpose  <what> · since 9:32 PM"


def ago(seconds):
    s = max(0, int(seconds))
    return f"{s}s" if s < 60 else f"{s // 60}m" if s < 3600 else f"{s // 3600}h {s % 3600 // 60}m"


def session_helpers(cwd, sid, recent=1800):
    """[(running, description, seconds)] of the helper agents a Claude session started, newest first: each
    subagents/agent-*.meta.json beside its transcript names the agent and says 'finished' once done. Only the meta
    file and the first line of each agent transcript are read. Done ones show while their transcript changed in the
    last half hour; a running one whose transcript is that quiet is taken as lost."""
    folder = PROJECTS / re.sub(r"[^A-Za-z0-9]", "-", str(cwd)) / str(sid) / "subagents"
    out, t = [], datetime.now().timestamp()
    try:
        metas = list(folder.glob("agent-*.meta.json"))
    except OSError:
        return []
    for m in metas:
        log = m.with_name(m.name.replace(".meta.json", ".jsonl"))
        try:
            last = log.stat().st_mtime
            if t - last > recent:
                continue
            meta = json.loads(m.read_text())
            with open(log, errors="replace") as fh:
                first = json.loads(fh.readline() or "{}").get("timestamp", "")
            start = datetime.strptime(first[:19], "%Y-%m-%dT%H:%M:%S").replace(tzinfo=timezone.utc).timestamp() if first else last
        except (OSError, ValueError, AttributeError):
            continue
        done = bool(meta.get("finished"))
        out.append((not done, str(meta.get("description") or meta.get("agentType") or "helper agent"), (last if done else t) - start, start))
    return [x[:3] for x in sorted(out, key=lambda x: -x[3])]


def screen_helpers(lines):
    """Fallback when the session's id is not known: the running agents Claude Code lists at the bottom of its screen."""
    return [(True, m[2], None) for l in lines if (m := HELPER_LINE.match(l))]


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
    session's own text above is not the prompt."""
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
               if CURSOR.match(lines[i]) and not OPTION.match(lines[i]) and not RULE.match(lines[i - 1])), None)
    if at is None:
        return None
    col = CURSOR.match(lines[at]).start(1)  # every option's text starts in the cursor line's text column
    first, last = run_around(lines, at, lambda l: len(l) - len(l.lstrip()) == col and not l.lstrip().startswith("❯"))
    if last == first:
        return None
    rule = max((i for i in range(first) if RULE.match(lines[i])), default=max(0, first - ABOVE) - 1)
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
        bare = ANSI.sub("", l).strip()
        if bare.startswith("[hc] ") or (not bare and (not out or not ANSI.sub("", out[-1]).strip())):
            continue
        out.append(l)
    return out


def prompt_lines(raw):
    """The bottom of a screen as numbered_of and menu_of take it: no colour codes, empty runs cut, the last 60 lines."""
    return squeezed([ANSI.sub("", l) for l in raw.rstrip().splitlines()])[-60:]


def smith_chat(cwd, sid):
    """[(question, answer or None)] the session asked Agent Smith, from the session's own transcript (read only):
    the agent-smith tool keeps only the chat's id on this machine (~/.config/agent-smith-mcp/chats.json); the questions
    and answers it saw are in the transcript. None when the session has neither a chat nor a question."""
    path = PROJECTS / re.sub(r"[^A-Za-z0-9]", "-", str(cwd)) / f"{sid}.jsonl"
    try:
        path.stat()
    except OSError:
        return [] if sid in load(SMITH_CHATS, {}) else None
    # A helper agent of the session asks Agent Smith in its own transcript, kept beside the session's.
    files = [path, *sorted(path.with_suffix("").glob("subagents/*.jsonl"))]
    key = tuple((str(f), f.stat().st_mtime_ns, f.stat().st_size) for f in files if f.exists())
    if key in _smith_cache:
        return _smith_cache[key]
    asks, order = {}, []
    for f in files:
        try:
            fh = open(f, errors="replace")
        except OSError:
            continue
        with fh:
            for l in fh:
                if "ask_agent_smith" not in l and not any(i in l for i in asks if asks[i][1] is None):
                    continue
                try:
                    content = (json.loads(l).get("message") or {}).get("content") or []
                except ValueError:
                    continue
                for c in content if isinstance(content, list) else []:
                    if not isinstance(c, dict):
                        continue
                    if c.get("type") == "tool_use" and str(c.get("name", "")).endswith("ask_agent_smith"):
                        if c["id"] not in asks:  # a transcript may hold the same call on several lines
                            asks[c["id"]] = [str((c.get("input") or {}).get("message", "")), None]
                            order.append(c["id"])
                    elif c.get("type") == "tool_result" and c.get("tool_use_id") in asks:
                        r = c.get("content")
                        asks[c["tool_use_id"]][1] = r if isinstance(r, str) else "\n".join(
                            x.get("text", "") for x in r or [] if isinstance(x, dict))
    out = [tuple(asks[i]) for i in order]
    _smith_cache.clear()
    _smith_cache[key] = out = out if out or sid in load(SMITH_CHATS, {}) else None
    return out


_asked_cache = {}
_FROM = re.compile(r"^\s*(?:<hc\b[^>]*>)?\s*(?:\[group [^\]]*\]\s*)?(?:\[from the ([a-z]+)[^\]]*\]\s*)?")


def last_asked(cwd, sid, tail=262144, when=False):
    """(who, text) of the newest message a session was handed (the user's words, or another session's), from its own
    transcript (read only; its end first, the whole file only when the end has none): the first line, without the
    herdr tag or the [group ...] / [from ...] prefix. who is 'user', 'builder' ... or None when the prefix does not
    say. None when it has been handed nothing yet: its start-up prompt and background-task notices do not count.
    when: (who, text, the transcript's time of that message or None)."""
    path = PROJECTS / re.sub(r"[^A-Za-z0-9]", "-", str(cwd)) / f"{sid}.jsonl"
    try:
        st = path.stat()
    except OSError:
        return None
    key = (str(path), st.st_mtime_ns, st.st_size)
    if key not in _asked_cache:
        _asked_cache.clear()
        with open(path, "rb") as fh:
            fh.seek(max(0, st.st_size - tail))
            out = _newest_asked(fh.read().decode(errors="replace").splitlines()[1 if st.st_size > tail else 0:])
            if out is None and st.st_size > tail:
                fh.seek(0)
                out = _newest_asked(fh.read().decode(errors="replace").splitlines())
        _asked_cache[key] = out
    out = _asked_cache[key]
    return out if when or out is None else out[:2]


def _newest_asked(rows):
    for l in reversed(rows):
        flat = l.replace(" ", "")
        if '"type":"user"' not in flat and '"operation":"enqueue"' not in flat:
            continue
        try:
            d = json.loads(l)
        except ValueError:
            continue
        if d.get("type") == "queue-operation":
            c = d.get("content") if d.get("operation") == "enqueue" else None
        elif d.get("type") == "user" and not d.get("isMeta"):
            c = d.get("message", {}).get("content")
        else:
            continue
        if isinstance(c, list):
            c = next((x.get("text", "") for x in c if x.get("type") == "text"), "")
        c = c.strip() if isinstance(c, str) else ""
        if not c or c.startswith(("<command-", "<local-command", "<system-reminder", "<task-notification", "[Request interrupted", "You are the ")):
            continue
        m = _FROM.match(c)
        lines = re.sub(r"</hc>\s*$", "", c[m.end():]).splitlines()
        text = next((re.sub(r"^\[Image #\d+\]\s*", "", t).strip() for t in lines if t.strip() and not t.startswith("[Image: source") and not re.fullmatch(r"</?[\w-]+[^>]*>", t.strip())), "")
        inner = _FROM.match(text)  # a message pasted inside a wrapper carries its own tag and prefix
        if text[inner.end():].strip():
            return (m[1] or inner[1] or None, re.sub(r"</hc>\s*$", "", text[inner.end():]).strip()[:200], d.get("timestamp"))
    return None


def epoch(at):
    """Seconds since 1970 of a time: a UTC time text ('2026-11-27T14:02:11Z', any fraction ignored), a datetime or a
    number; None when it is none of these."""
    if isinstance(at, datetime):
        return at.timestamp()
    if isinstance(at, (int, float)) and not isinstance(at, bool):
        return float(at)
    try:
        return datetime.strptime(str(at)[:19], "%Y-%m-%dT%H:%M:%S").replace(tzinfo=timezone.utc).timestamp()
    except ValueError:
        return None


def utc(seconds):
    return datetime.fromtimestamp(seconds, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


HANDED = re.compile(r"^(PLAN|REPLAN|BUILD|FIX|TEST) Point (\d+)(?: \(([^)]*)\))?")  # a hand-off the coordinator writes
HANDOFF = {"PLAN": "Planning", "REPLAN": "Planning again", "BUILD": "Building", "FIX": "Fixing", "TEST": "Testing"}


def work_said(role, asked):
    """What a session is on, in words, from its last hand-off (last_asked): the window's workSaid (app.js)."""
    if not asked:
        return "Starting up" if role == "coordinator" else f"The {role} is starting up"
    if m := HANDED.match(asked[1]):
        return f"{HANDOFF[m[1]]}: " + (f"{m[3]} ({m[2]})" if m[3] else f"piece of work {m[2]}")
    return f"{'Answering' if role == 'coordinator' else 'Working on'}: {asked[1]}"


def progress(g, issue, roles, snap=None):
    """What each session is on, for the status bar and a status answer: one row per session, its running helpers after
    it. {who, kind: "session"|"helper", parent, state: working|waiting|idle|stopped, doing, rows: [[n, plan row]],
    step, total, at}. A session's doing/<role>.json ("step 3 of 5", written by group.sh doing) counts only while it
    is newer than the session's last hand-off; else doing is the hand-off in words and step is None. The coordinator
    counts plan rows done (decisions.md: "point N checked") out of all. A helper carries its parent's plan rows and
    no count; its at is when it started. snap: team_snapshot's {role: (state, lines)}, read from herdr when None."""
    snap = team_snapshot(issue, roles)[1] if snap is None else snap
    j = load(g / "group.json", {})
    sessions, cwds = j.get("sessions") or {}, j.get("cwd") or {}
    plan = read_plan(g / "plan.md")
    whats = [re.sub(r"^\d+\.\s*", "", c[0]) for c in plan_parts(plan["body"])[1]] if plan else []
    points = row_points(g, len(whats))
    try:
        dec = (g / "decisions.md").read_text(errors="replace")
    except OSError:
        dec = ""
    done = sum(1 for p in points.values() if p is not None and re.search(rf"\bpoint {p} checked\b", dec))
    out, t = [], datetime.now().timestamp()
    for role in roles:
        state, lines = snap.get(role, ("stopped", []))
        sid, cwd = sessions.get(role), cwds.get(role)
        asked = last_asked(cwd, sid, when=True) if sid and cwd else None
        handed = epoch(asked[2]) if asked else None
        rec = load(g / "doing" / f"{role}.json", None)
        fresh = (role != "coordinator" and isinstance(rec, dict) and all(type(rec.get(k)) is int for k in ("point", "step", "total"))
                 and epoch(rec.get("at")) is not None and (handed is None or epoch(rec["at"]) > handed))
        if fresh:
            point, doing, step, total, at = rec["point"], str(rec.get("what") or ""), rec["step"], rec["total"], rec["at"]
        else:
            m = HANDED.match(asked[1]) if asked else None
            point, doing, at = int(m[2]) if m else None, work_said(role, asked), utc(handed) if handed else None
            step, total = (done, len(whats)) if role == "coordinator" and whats else (None, None)
        rows = [[r, whats[r - 1]] for r, p in points.items() if point is not None and p == point]
        out.append({"who": role, "kind": "session", "parent": None, "state": state, "doing": doing, "rows": rows,
                    "step": step, "total": total, "at": at})
        for running, what, secs in session_helpers(cwd, sid) if sid and cwd else screen_helpers(lines):
            if running:
                out.append({"who": "helper", "kind": "helper", "parent": role, "state": "working", "doing": what, "rows": rows,
                            "step": None, "total": None, "at": None if secs is None else utc(round(t - secs))})  # start is whole seconds
    return out


REPLY_LIMIT = float(os.environ.get("CLAUDE_GROUP_REPLY_LIMIT", "30"))  # seconds


def replied(notes, sent, updates=()):
    """A message is answered by an inbox or progress row naming it, or by any session's note after it."""
    answered = {n.get("re") for n in notes} | {int(m[1]) for u in updates if (m := re.fullmatch(r"u(\d+)", str(u.get("from_message"))))}
    last = max((str(n["at"]) for n in notes if n.get("by") != "script"), default="")
    return {i for i, s in enumerate(sent, 1) if i in answered or str(s.get("at", "")) < last}


def unanswered(notes, sent, now, limit=REPLY_LIMIT, updates=()):
    done = replied(notes, sent, updates)
    t = epoch(now)
    out = []
    for i, s in enumerate(sent, 1):
        if i not in done:
            waited = max(0, int(t - (epoch(s.get("at")) or t)))
            out.append({"n": i, "at": s.get("at"), "waited": waited, "late": waited > limit})
    return out


def messages(g):
    import cards
    import stages
    notes, sent, updates, stage = jsonl(g / "inbox.jsonl"), jsonl(g / "talk-sent.jsonl"), jsonl(g / "progress.jsonl"), stages.load(g)
    titles = {cid: vs[-1].get("title") for cid, vs in cards.versions(g).items()}
    done = replied(notes, sent, updates)
    out = [{"id": f"u{i}", "author": "user", "time": x["at"], "type": "normal", "reply_to": None, "is_replied": i in done,
            "text": str(x.get("text", ""))} for i, x in enumerate(sent, 1)]
    out += [{"id": f"n{k}", "author": x.get("from"), "time": x["at"], "type": "approval" if x.get("kind") in ("card", "approve") else "normal",
             "reply_to": f"u{x['re']}" if isinstance(x.get("re"), int) else None, "is_replied": None,
             "text": str(x.get("text") or f"Card {x.get('card')}: {titles.get(x.get('card')) or ''}")} for k, x in enumerate(notes, 1)]
    out += [{"id": f"p{k}", "author": x.get("agent"), "time": x["at"], "type": "normal", "reply_to": x["from_message"], "is_replied": None,
             "text": str(x.get("working_on", ""))} for k, x in enumerate(updates, 1) if x.get("from_message")]
    out.sort(key=lambda m: m["time"])  # stable: a line of the user's stays before a note of the same second
    return [{**m, "step": stages.stage_at(stage, m["time"])} for m in out]


SMITH_CHATS = Path(os.environ.get("AGENT_SMITH_CHATS", "~/.config/agent-smith-mcp/chats.json")).expanduser()
_smith_cache = {}


def ports_up(port):
    with socket.socket() as s:
        s.settimeout(0.05)
        return s.connect_ex(("127.0.0.1", int(port))) == 0


def group_links(g):
    """[(section, [(label, link, up-or-None)])] from the group's own files only. Missing ones stay empty."""
    j = load(g / "group.json", {})
    linear = [("issue", j["linear"], None)] if j.get("linear") else []
    # The task's record (<task id>.json, kept by task_record.py; the user may edit it) says which pull requests and
    # artifact links are this task's. A task that has none yet falls back to prs.json and group.json.
    record = load(g / f"{re.sub(r'^(sloth|ai-plier)-', '', g.name)}.json", {})
    record = record if isinstance(record, dict) else {}
    prs = []
    for p in record.get("pull_requests") if "pull_requests" in record else load(g / "prs.json", []):
        if isinstance(p, str):
            prs.append(("pull request", p, None))
        elif isinstance(p, dict) and (p.get("url") or p.get("html_url")):
            prs.append((f"#{p.get('number', '?')} {p.get('state', '')}".strip(), p.get("url") or p.get("html_url"), None))
    arts = [(k, j[k], None) for k in ("board", "plan", "done", "scratch") if j.get(k)]
    arts += [(str(a.get("name") or "artifact"), a["url"], None) for a in record.get("artifacts") or []
             if isinstance(a, dict) and a.get("url") and a["url"] not in {u for _, u, _ in arts}]
    # What runs where: only the record every `servers` start and stop writes (app.sh app_record), checked live here.
    services = [(f"{v.get('role', '?')} {v.get('service', '?')} {v.get('port') or ''}".strip(), v.get("address", ""),
                 ports_up(v["port"]) if v.get("port") else None)
                for v in load(g / "services.json", []) if isinstance(v, dict)]
    return [("LINEAR", linear), ("PULL REQUESTS", prs), ("ARTIFACTS", arts), ("SERVICES", services)]


def hm(at):
    """A note's time: 'HH:MM' today, else '18 Nov 15:00', in the user's own time zone."""
    try:
        t = datetime.strptime(at, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc).astimezone()
    except ValueError:
        return at
    return t.strftime("%H:%M") if t.date() == datetime.now().astimezone().date() else t.strftime("%-d %b %H:%M")


def note_title(text, task):
    """A note's first bold line is its title (the task name in front dropped); the rest is its body."""
    first, _, rest = str(text).strip().partition("\n")
    if not (first.startswith("**") and first.rstrip().endswith("**")):
        return "", str(text)
    t = first.strip().strip("*").strip()
    if task and t.lower().startswith(task.lower() + ":"):
        t = t[len(task) + 1:].strip()
    return t[:1].upper() + t[1:], rest


def note_heading(note, task):
    """(title, body) of a note as the chat shows it: its own bold first line, else its kind in words; and who sent it
    when that is not the coordinator."""
    title, body = note_title(note.get("text", ""), task)
    title = title or KINDS.get(note.get("kind"), (str(note.get("kind", "note")),))[0].split(" ", 1)[-1]
    if note.get("from") not in (None, "coordinator"):
        title += f" · from the {note['from']}"
    return title, body


def question_parts(text):
    """(question, why, what yes and no do, default) from a question note's table; the 'What I need' lines without one."""
    lines = str(text).splitlines()
    for i, l in enumerate(lines):
        if l.replace(" ", "").lower().startswith("|question|whyiask|"):
            for row in lines[i + 1:]:
                cells = [c.strip() for c in row.strip().strip("|").split("|")]
                if row.strip().startswith("|") and not set("".join(cells)) <= set("-: "):
                    cells = (cells + ["", "", "", ""])[:4]
                    return (re.sub(r"^\d+\.\s*", "", cells[0]), *cells[1:])
    need = next((i for i, l in enumerate(lines) if "What I need from you" in l), None)
    rest = [l.strip().lstrip("-* ").replace("**", "") for l in lines[need + 1:]] if need is not None else []
    return (rest[0] if rest else "", "", " ".join(rest[1:]), "")


# --- the diff of one file, read only ----------------------------------------------------------------------------------
def git_run(cwd, *args, timeout=5):
    """(git's exit code, its output, its errors) in a folder, never asking for a password; the code is None when git
    could not run or did not finish in time."""
    try:
        r = subprocess.run(["git", "--no-optional-locks", "-C", str(cwd), *args], capture_output=True, text=True, errors="replace",
                           timeout=timeout, stdin=subprocess.DEVNULL, env={**os.environ, "GIT_TERMINAL_PROMPT": "0"})
    except OSError as e:
        return None, "", str(e)
    except subprocess.TimeoutExpired:
        return None, "", f"git did not finish in {timeout} seconds."
    return r.returncode, r.stdout, r.stderr


def git(cwd, *args, ok=(0,)):
    """git's output in a folder, read only (no index refresh); None when it fails or is not a repository."""
    if not cwd:
        return None
    code, out, _ = git_run(cwd, *args)
    return out if code in ok else None


def repositories(folder):
    """The git repositories of a session's folder: the folder itself when it is one (ai-plier), else the repositories
    one level down (a claude-group task folder holds several, such as a backend and a frontend)."""
    if not folder or not Path(folder).is_dir():
        return []
    if (Path(folder) / ".git").exists():
        return [Path(folder)]
    try:
        return sorted(p for p in Path(folder).iterdir() if (p / ".git").exists())
    except OSError:
        return []


def file_status(repo):
    """[(path, letter, added, removed)] not committed yet in one repository: M modified, A added (new files too),
    D deleted, from git status --porcelain and git diff --numstat, read only. None when git fails."""
    status, nums = git(repo, "status", "--porcelain", "-uall"), git(repo, "diff", "--numstat", "HEAD")
    if status is None:
        return None
    counts = {p: (a, d) for a, d, p in (l.split("\t", 2) for l in (nums or "").splitlines() if l.count("\t") >= 2)}
    out = []
    for l in status.splitlines():
        xy, path = l[:2], l[3:].split(" -> ")[-1].strip('"')
        letter = "A" if xy in ("??", "A ", "AM") else "D" if "D" in xy else "M"
        a, d = counts.get(path, ("0", "0"))
        if xy == "??":
            try:
                a = str(len((Path(repo) / path).read_bytes().splitlines()))
            except OSError:
                a = "?"
        out.append((path, letter, a, d))
    return sorted(out)


def changed_files(folder):
    """[(repository, [(path, letter, added, removed)])] for the session's folder; None when it holds no repository."""
    repos = repositories(folder)
    found = [(r, file_status(r)) for r in repos]
    return [(r, f) for r, f in found if f is not None] if repos else None


CHANGE_LETTERS = ("M", "A", "D")  # what file_status says of a file


def file_diff(repo, path, letter):
    """One file's diff against the last commit; a new untracked file against nothing. Nothing for a path that leads
    outside the repository: a new file is read from the disk, and only the repository's own may be."""
    if letter not in CHANGE_LETTERS or Path(repo).resolve() not in (Path(repo) / path).resolve().parents:
        return ""
    out = git(repo, "diff", "HEAD", "--", path)
    if not out and letter == "A":
        out = git(repo, "diff", "--no-index", "--", "/dev/null", path, ok=(0, 1))
    return out or ""


def diff_lines(text):
    """[(old n, new n, sign, text)] of a unified diff; sign is ' ', '-', '+' or '@' for a hunk start."""
    out, o, n = [], 0, 0
    for l in text.splitlines():
        if l.startswith("@@"):
            m = re.match(r"@@ -(\d+)(?:,\d+)? \+(\d+)", l)
            o, n = (int(m[1]), int(m[2])) if m else (0, 0)
            out.append((None, None, "@", l))
        elif out and not l.startswith("\\"):  # before the first hunk: the file headers
            s, body = l[:1], l[1:]
            out.append((o if s != "+" else None, n if s != "-" else None, s if s in "+-" else " ", body))
            o, n = o + (s != "+"), n + (s != "-")
    return out


def side_by_side(lines):
    """(before, after): each a list of (n, sign, text) or None for a blank, removed lines facing the added ones."""
    left, right, minus, plus = [], [], [], []

    def flush():
        for i in range(max(len(minus), len(plus))):
            left.append(minus[i] if i < len(minus) else None)
            right.append(plus[i] if i < len(plus) else None)
        minus.clear()
        plus.clear()
    for o, n, s, t in lines:
        if s == "-":
            minus.append((o, s, t))
        elif s == "+":
            plus.append((n, s, t))
        else:
            flush()
            left.append((o, s, t) if s != "@" else (None, "@", "⋯"))
            right.append((n, s, t) if s != "@" else (None, "@", "⋯"))
    flush()
    return left, right


# --- a session's live screen, read only ---------------------------------------------------------------------------------
def mirror_lines(raw):
    """A Claude Code screen without its own input box and status line at the bottom, trailing blanks dropped."""
    lines = raw.rstrip("\n").splitlines()
    plain = [ANSI.sub("", l) for l in lines]
    box = max((i for i, l in enumerate(plain) if i and l.lstrip().startswith("❯") and RULE.match(plain[i - 1])
               and not re.match(r"\W*❯\s*\d+\.", l)), default=None)
    if box is not None:
        lines = lines[:box - 1]
    while lines and not ANSI.sub("", lines[-1]).strip():
        lines.pop()
    return lines


def tree_rows(changes):
    """The Changes tree, as an explorer shows it: a repository row (with its file count), then its folders and files,
    each indented by depth. [('repo', name, count) | ('folder', name, depth) | ('file', repo, path, letter, add, rem, depth)]"""
    rows = []
    for repo, files in changes:
        rows.append(("repo", Path(repo).name, len(files)))
        seen = set()
        for path, letter, a, d in files:
            parts = path.split("/")
            for i in range(len(parts) - 1):
                if tuple(parts[:i + 1]) not in seen:
                    seen.add(tuple(parts[:i + 1]))
                    rows.append(("folder", parts[i], i))
            rows.append(("file", str(repo), path, letter, a, d, len(parts) - 1))
    return rows
