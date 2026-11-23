#!/usr/bin/env python3
"""The user's terminal for a session group (ai-plier), no AI: a header with what waits, the steps, the plan as one
foldable row, one running chat (notes on the left, the user's lines on a grey band on the right), the question that
waits pinned above the input, and a one-line footer with the issue's links and servers. A hidden side bar (ctrl+b)
holds three folding groups: Steps, Changes (files not committed; a click shows the diff, read only) and Team (a click
shows that session's live screen, read only). A bell rings when a session or a note needs the user; the app never
answers a session's prompt, it only says how to open it.

  talk.py <issue> <group-folder>     (group.sh talk <issue> starts it)

Reads: plan.md, inbox.jsonl, group.json, prs.json, services.json, reports/, points/ in the group folder; `hc ls` and `hc read` for the terminals;
`git diff` (no index refresh) in the session's folder. Writes: plan-approvals.jsonl, talk-sent.jsonl,
and one inbox.jsonl line when a recorded server starts or stops answering (services-told.json remembers what was told);
talk-errors.log gets each line of a .jsonl file it could not read (skipped, never a crash).
Every herdr call and port check runs off the screen's thread with a timeout, so typing never waits on them.
"""
import asyncio
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import textwrap
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

from rich.style import Style
from rich.text import Span, Text
from textual.app import App, ComposeResult
from textual.binding import Binding
from textual.containers import Horizontal, Vertical, VerticalScroll
from textual.screen import ModalScreen
from textual.selection import Selection
from textual import events
from textual.widget import Widget
from textual.widgets import ContentSwitcher, Input, Markdown, Static
from textual.widgets._markdown import MarkdownTable, MarkdownTableContent

# Textual squeezes table columns to fit the screen, wrapping cells word by word. Keep each column at its own width
# (capped by CSS below) so a table wider than the screen scrolls sideways instead.
# shortcut: patches a private Textual class (8.2); if an upgrade breaks it, tables only go back to wrapping.
_pre_layout = MarkdownTableContent.pre_layout


def _no_squeeze(self, layout):
    _pre_layout(self, layout)
    layout.shrink = layout.expand = False


MarkdownTableContent.pre_layout = _no_squeeze


# A wide table with no scroll bar: shift+wheel scrolls it (Textual's own), a click focuses it so ← and → scroll it, any
# other key goes back to the input line, and a dim "→ more" on its right edge says more is hidden there.
def _table_hint(self, *_):
    more = self.max_scroll_x > 0
    self.set_class(more, "overflows")
    self.border_subtitle = ("→ more" if self.scroll_x < self.max_scroll_x else "← more") if more else None


def _table_key(self, event):
    if event.key in ("left", "right"):
        self.scroll_relative(x=-8 if event.key == "left" else 8, animate=False)
        event.stop()
    elif event.key != "tab" and event.is_printable:
        event.stop()
        say = self.app.query_one("#say")
        say.focus()
        say.insert_text_at_cursor(event.character)


MarkdownTable.can_focus = True
MarkdownTable.watch_scroll_x = lambda self, old, new: (Widget.watch_scroll_x(self, old, new), _table_hint(self))
MarkdownTable.on_resize = _table_hint
MarkdownTable.on_key = _table_key

sys.path.insert(0, str(Path(__file__).resolve().parent))
from talk_render import blocks  # noqa: E402  notes are one part per line; this keeps them apart in markdown
from note_words import known_terms, words  # noqa: E402  one table of the team's words, shared with the note script
import settings as SET  # noqa: E402  what the user may set: presets, the steps and their signs, the side bar

HC = os.environ.get("HC", os.path.expanduser("~/.local/bin/herdr-core"))
PREFS = Path(os.environ.get("CLAUDE_GROUP_TALK_PREFS", "~/.local/share/claude-group/talk-prefs.json")).expanduser()
HC_TIMEOUT = float(os.environ.get("CLAUDE_GROUP_HC_TIMEOUT", "5"))  # seconds one herdr call may take
# One accent (teal) for the name, the ❯ prompt and the current step; amber only for what waits for the user; green and
# red for pass, fail and diff lines. Grounds and text greys as in the design.
BG, SIDE, BAND, ASKBG = "#1a1b1e", "#17181b", "#2b2d31", "#222327"
TEXT, BODY, DIM, DIM2, FAINT, TREE = "#e6e6e6", "#b8bbc0", "#7a7d83", "#8d9096", "#5f6268", "#4a4d53"
ACCENT, ACCENT2, AQUA, AMBER, GREEN, RED, WORKING = "#2aa3b5", "#167d8d", "#b9e4e8", "#d9b25f", "#7fbf8f", "#e08a7a", "#d9a06a"
# Icon plus word, never the icon alone. Notes that wait for the user say so.
KINDS = {"info": ("ℹ️  Result", ""), "question": ("❓ Decision needed", "waiting for you"),
         "approve": ("✋ Waiting for your yes", "waiting for you")}
# A terminal's state: icon, word, colour. The icon differs per state, so colour is never the only sign.
STATES = {"working": ("●", "working", ACCENT), "idle": ("○", "idle", DIM), "waiting": ("▲", "at a prompt", AMBER),
          "stopped": ("■", "stopped", RED)}
STAGE_BG = BAND  # the current step's soft grey band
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


def local(at):
    """'2026-11-18T09:29:59Z' → '18 Nov 15:00' in the user's own time zone."""
    try:
        return datetime.strptime(at, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc).astimezone().strftime("%-d %b %H:%M")
    except ValueError:
        return at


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


def read_plan(path):
    """plan.md is 'version: N', 'written: <time>', '---', then the coordinator's markdown. None when there is none."""
    try:
        head, _, body = path.read_text().partition("\n---\n")
    except OSError:
        return None
    meta = dict(l.split(": ", 1) for l in head.splitlines() if ": " in l)
    return {"version": int(meta.get("version", 0)), "written": meta.get("written", ""), "body": body.strip()}


def plan_parts(body):
    """The plan's lead lines, its table rows (cells) and each row's detail line ('n. <why> Touches: <files>')."""
    lead, rows, details, in_details = [], [], {}, False
    for line in body.splitlines():
        s = line.strip()
        if s.startswith("|"):
            cells = [c.strip().replace("**", "") for c in s.strip("|").split("|")]
            if not set("".join(cells)) <= set("-: ") and cells[0].lower() != "what changes":
                rows.append(cells)
        elif s.startswith("**Row details:**"):
            in_details = True
        elif in_details and (m := re.match(r"(\d+)\.\s+(.*)", s)):
            details[int(m[1])] = m[2]
        elif s:
            lead.append(line)
    return "\n".join(lead), rows, details


def is_approval(line):
    """'yes', 'go', 'yes, go ahead': a short reply that starts with yes or go. A longer one is a message, not a yes."""
    return bool(YES.match(line.strip())) and len(line.split()) <= 4


def open_questions(notes, sent):
    """Numbers (Q1, Q2 ... in arrival order) of the question and approve notes still waiting for the user. A reply
    answers the questions it names ('Q2'); otherwise it answers the newest open one, unless the reply is itself a
    question (ends with '?'): asking back is not an answer."""
    asks = [n for n in notes if KINDS.get(n.get("kind"), ("", ""))[1]]
    events = sorted([(n["at"], 0, i + 1) for i, n in enumerate(asks)] + [(s["at"], 1, str(s.get("text", ""))) for s in sent])
    still = []
    for _, what, x in events:
        if what == 0:
            still.append(x)
            continue
        named = {int(q) for q in re.findall(r"\bq(\d+)\b", x, re.I)}
        if named:
            still = [q for q in still if q not in named]
        elif still and not x.rstrip().endswith("?"):
            still.pop()
    return set(still)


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
    if when == "building":
        return first("points/[0-9]*.md", text="Approved for local edits")
    if when == "built":
        return first("reports/point-*-build.md")
    if when == "tested":
        return first("reports/*-test.md", "reports/*-check.md")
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


def hc(*args):
    """One herdr call's output; '' when it fails, None when herdr is missing or does not answer in time."""
    try:
        r = subprocess.run([HC, *args], capture_output=True, text=True, errors="replace", timeout=HC_TIMEOUT)
    except (OSError, subprocess.TimeoutExpired):
        return None
    return r.stdout if r.returncode == 0 else ""


def hc_ok(*args):
    """Did one herdr call succeed? (send, keys)"""
    try:
        return subprocess.run([HC, *args], capture_output=True, timeout=HC_TIMEOUT).returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        return False


def roles_of(j):
    """The sessions of a group, by name: the ones its preset started (settings.py), else the usual three. A name is
    small letters and digits, so one from a hand-edited file can never reach a command as anything else."""
    listed = [r for r in j.get("roles") or [] if isinstance(r, str) and re.fullmatch(r"[a-z][a-z0-9]{0,10}", r) and r != "conversation"]
    return listed or list(ROLES)


def team_snapshot(issue, roles=ROLES):
    """(herdr reachable, {role: (state, screen lines)}): hc ls, then the screens of the live ones, read in parallel."""
    out = hc("ls", "--json", "--label", f"group={issue}")
    try:
        live = {t.get("name"): t for t in json.loads(out or "{}").get("terminals", [])}
    except (ValueError, AttributeError):
        live = {}
    running = [r for r in roles if (t := live.get(f"{issue}-{r}")) and t.get("state") in (None, "live")]
    with ThreadPoolExecutor(max(3, len(running))) as ex:
        screens = dict(zip(running, ex.map(lambda r: hc("read", f"{issue}-{r}") or "", running)))
    team = {}
    for role in roles:
        if role not in screens:
            team[role] = ("stopped", [])
            continue
        status = live[f"{issue}-{role}"].get("status")
        status = (status or {}).get("state") if isinstance(status, dict) else status
        raw = "\n".join([l for l in screens[role].splitlines() if l.strip()][-60:])  # a screen ends in blank rows
        state = "waiting" if status == "blocked" or at_prompt(raw) else "working" if status == "working" else "idle"
        team[role] = (state, screen_lines(raw))
    return out is not None, team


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


CHOICE = re.compile(r"^\s*(?:❯\s*)?(\d)\.\s+(\S.*?)\s*$")


def prompt_of(lines):
    """(question, [(number, label)]) of the Claude Code prompt at the bottom of a screen; None when there is none.
    The question is the last line before the options that asks something ('?') or names the action."""
    tail = [ANSI.sub("", l) for l in lines][-25:]
    opts = [(i, m[1], m[2]) for i, l in enumerate(tail) if (m := CHOICE.match(l))]
    if not opts:
        return None
    first = opts[0][0]
    asks = [l.strip() for l in tail[:first] if l.strip() and not l.lstrip().startswith(("●", "⎿"))]
    question = next((l for l in reversed(asks) if l.endswith("?")), asks[-1] if asks else "It asks you to choose")
    seen, out = set(), []
    for _, n, label in opts:
        if n not in seen:
            seen.add(n)
            out.append((n, label))
    return question, out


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


def last_asked(cwd, sid, tail=262144):
    """(who, text) of the newest message a session was handed (the user's words, or another session's), from its own
    transcript (read only; its end first, the whole file only when the end has none): the first line, without the
    herdr tag or the [group ...] / [from ...] prefix. who is 'user', 'builder' ... or None when the prefix does not
    say. None when it has been handed nothing yet: its start-up prompt and background-task notices do not count."""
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
    return _asked_cache[key]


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
            return (m[1] or inner[1] or None, re.sub(r"</hc>\s*$", "", text[inner.end():]).strip()[:200])
    return None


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


def put(widget, content):
    """Update a widget only when what it shows changes: polls repaint nothing that stayed the same (no flicker)."""
    if getattr(widget, "_shown", None) != content:
        widget._shown = content
        widget.update(content)
        widget.set_class(not content, "empty")  # an empty status line takes no row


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


def linked(t, text, url, style):
    """Text that opens url on a click or ctrl+click (meta for this app, and an OSC 8 link for the terminal)."""
    t.append(text, style=Style.parse(style) + Style(link=url, meta={"url": url}) if url else style)
    return t


def summary_line(links, roles=ROLES):
    """The footer's left side: Linear, pull requests, servers (and artifacts when there are any)."""
    d, t = dict(links), Text()
    parts = []
    lin = d.get("LINEAR") or []
    if lin:
        m = re.search(r"/issue/([A-Za-z]+-\d+)", lin[0][1])
        parts.append([("Linear " + (m[1].upper() if m else "issue"), lin[0][1], DIM2)])
    else:
        parts.append([("Linear none", "", FAINT)])
    prs = d.get("PULL REQUESTS") or []
    parts.append([(("Pull request " + l.split(" ")[0]) if l.startswith("#") else "Pull request", u, DIM2) for l, u, _ in prs]
                 or [("Pull request none yet", "", FAINT)])
    arts = d.get("ARTIFACTS") or []
    if arts:
        parts.append([(l.capitalize(), u, DIM2) for l, u, _ in arts])
    one_role = len(roles) == 1
    for label, url, up in d.get("SERVICES") or []:
        name = label.split(" ", 1)[1] if one_role and " " in label else label
        parts.append([(f"{name} ", url, DIM2), ("● up" if up else "○ down", "", GREEN if up else DIM)])
    for i, part in enumerate(parts):
        i and t.append("   ")
        for text, url, style in part:
            linked(t, text, url, style)
    return t


# --- the diff of one file, read only ----------------------------------------------------------------------------------
def git(cwd, *args, ok=(0,)):
    """git's output in a folder, read only (no index refresh); None when it fails or is not a repository."""
    if not cwd:
        return None
    try:
        r = subprocess.run(["git", "--no-optional-locks", "-C", str(cwd), *args], capture_output=True, text=True,
                           errors="replace", timeout=5)
    except (OSError, subprocess.TimeoutExpired):
        return None
    return r.stdout if r.returncode in ok else None


def repositories(folder):
    """The git repositories of a session's folder: the folder itself when it is one (ai-plier), else the repositories
    one level down (a claude-group task folder holds several, such as agent-builder and zuper-sense-frontend)."""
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


def file_diff(repo, path, letter):
    """One file's diff against the last commit; a new untracked file against nothing."""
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


DIFF_BG = {"+": "#1f2b23", "-": "#2d2124"}
FILLER = "#202125"  # the shaded cell facing a line the other side added or removed


def diff_text(rows, width=400):
    """Rows as lines: a dim number, the sign, the text; added and removed lines on a tinted band to the edge."""
    t = Text(no_wrap=True, overflow="crop")
    for i, r in enumerate(rows):
        i and t.append("\n")
        if r is None:
            t.append(" " * width, style=f"on {FILLER}")
            continue
        n, s, body = r
        if s == "@":
            t.append(f"{'':>5}  {body}", style=FAINT)
            continue
        bg = f" on {DIFF_BG[s]}" if s in DIFF_BG else ""
        line = body.expandtabs(4)
        if len(line) > width - 8:  # cut, never wrap: rows stay level across both columns
            line = line[:max(0, width - 9)] + "…"
        t.append(f"{'' if n is None else n:>5} ", style=FAINT + bg)
        t.append(f"{s} ", style=(GREEN if s == "+" else RED if s == "-" else FAINT) + bg)
        t.append(line.ljust(width - 8), style=(GREEN if s == "+" else RED if s == "-" else BODY) + bg)
    return t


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


def mirror_text(lines):
    """Claude Code's colours: the screen's own when hc read gives them, else by the line's first mark."""
    t = Text(no_wrap=True, overflow="crop")
    for i, l in enumerate(lines):
        i and t.append("\n")
        if ANSI.search(l):
            t.append_text(Text.from_ansi(l))
            continue
        s = l.lstrip()
        t.append(l, style=TEXT if s.startswith(("❯", "●")) else WORKING if s.startswith("✻") else GREEN
                 if s.startswith("✓") else DIM if s.startswith("⎿") else BODY)
    return t


INLINE = re.compile(r"\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)]+)\)")


def note_text(md):
    """A note without a table as one rich text: bold, bullets, links (a click opens them). One widget per note instead
    of a Markdown tree of one widget per line keeps a long chat light to scroll."""
    t = Text()
    for i, line in enumerate(l for l in md.splitlines() if l.strip()):
        i and t.append("\n")
        s = line.strip()
        if s.startswith(("- ", "* ")):
            t.append("• ", style=DIM)
            s = s[2:]
        pos = 0
        for m in INLINE.finditer(s):
            t.append(s[pos:m.start()])
            if m[1] is not None:
                t.append(m[1], style=TEXT)
            else:
                t.append(m[2], style=Style(underline=True, meta={"url": m[3]}))
            pos = m.end()
        t.append(s[pos:])
    return t


class Row(Static):
    """One line: text on the left, dim text on the right edge, optional lines under it. Repaints only on a change."""

    def __init__(self, left="", right="", below=None, **kw):
        super().__init__(**kw)
        self._key, self.parts = None, (Text(), Text(), None)
        self.set(left, right, below)

    def set(self, left, right="", below=None):
        left, right = (Text(x) if isinstance(x, str) else x for x in (left, right))
        key = (left.markup, right.markup, below.markup if below is not None else None)
        if key != self._key:
            self._key, self.parts = key, (left, right, below)
            self.refresh(layout=True)

    def render(self):
        left, right, below = self.parts
        w = self.content_region.width or self.size.width or 80
        left = left.copy()
        if self.has_class("current"):  # the picked row: bright text on its band, as the design marks it
            left.spans = [Span(x.start, x.end, TEXT) if str(x.style) in (DIM, DIM2, FAINT) else x for x in left.spans]
        under = None
        if right.cell_len and self.has_class("title") and left.cell_len + right.cell_len + 2 > w:
            under, right = right, Text()  # title and detail don't fit together: the title takes the full width, the detail goes under it
        if right.cell_len and w - right.cell_len - 2 < min(left.cell_len, 20):
            short = getattr(self, "short", None)  # too narrow for both: a short form (a card's state shape), else none
            right = short if short is not None and w - short.cell_len - 2 >= min(left.cell_len, 20) else Text()
        room = max(1, w - right.cell_len - (2 if right.cell_len else 0))
        more = []
        if left.cell_len > room and self.has_class("title"):  # a long title wraps, its next lines under its first word
            indent = next((i for i, c in enumerate(left.plain) if c.isalnum()), 0)
            lines = left[indent:].wrap(self.app.console, max(1, room - indent))
            left = left[:indent] + lines[0]
            more = [Text(" " * indent) + line for line in lines[1:]]
        elif left.cell_len > room:
            left.truncate(room, overflow="ellipsis")
        t = Text.assemble(left, " " * max(0, w - left.cell_len - right.cell_len), right, no_wrap=True)
        for line in more:
            t.append("\n")
            t.append_text(line)
        if under is not None:
            t.append("\n" + " " * max(0, w - under.cell_len))
            t.append_text(under)
        if below is not None:
            for line in below.split("\n"):
                pad = len(line.plain) - len(line.plain.lstrip(" "))
                for part in line[pad:].wrap(self.app.console, max(1, w - pad), no_wrap=False) if pad else [line]:
                    t.append("\n" + " " * pad)
                    t.append_text(part)
        return t


HELP = [("Enter", "send the line to the coordinator (yes or go agrees to a waiting plan; Q2 … answers question 2)"),
        ("↑ / ↓", "bring back a line you sent earlier"),
        ("ctrl+g", "jump to the newest thing waiting for you (a question, or a session at a prompt)"),
        ("PgUp / PgDn", "scroll the chat; new notes follow only when you are at the bottom"),
        ("ctrl+b", "show or hide the side bar: steps, changed files, the team"),
        ("click", "a changed file shows its diff; a team member shows its live session; Esc goes back to the chat"),
        ("ctrl+← / →", "narrow or widen the side bar (or drag its divider); the width is remembered"),
        ("ctrl+l", "show or hide the links and servers (or click the footer); a click on a link opens it"),
        ("Tab", "move between the input line and plan rows; Enter or a click opens a plan row"),
        ("mouse", "select text anywhere to copy it to the clipboard (ctrl+c copies it too); ctrl+v pastes"),
        ("? or F1", "this help (? on an empty input line); Esc closes it"),
        ("ctrl+c or q", "with nothing selected: quit this screen (q outside the input line); the team keeps running (attach brings it back)")]


class Help(ModalScreen):
    BINDINGS = [Binding("escape,f1,question_mark,q", "dismiss", "Close help")]
    CSS = f"""
    Help {{ align: center middle; background: #0b0c0e 70%; }}
    #help {{ width: 90%; max-width: 100; height: auto; background: {ASKBG}; padding: 1 2; }}
    """

    def compose(self) -> ComposeResult:
        t = Text("Keys\n\n", style=DIM)
        for key, what in HELP:
            t.append(f"{key:<13}", style=ACCENT)
            t.append("\n".join(textwrap.wrap(what, 82, subsequent_indent=" " * 13)) + "\n", style=TEXT)  # 96 wide at most
        t.append("\nThis screen never answers a session's prompt; the bell names the command that opens it.\n"
                 "Esc, ? or a click closes this help.", style=DIM)
        yield Static(t, id="help")

    def on_click(self):
        self.dismiss()


def selected_text(screen):
    """The selection as a terminal would copy it: widgets side by side on one line (table cells) joined by a tab, not
    a newline, and no padding at line ends."""
    def part(w, sel):
        try:
            return w.get_selection(sel)
        except IndexError:  # Textual counts a wrapped table cell's lines on screen, not in its text: take the cell
            return w.get_selection(Selection(None, None))
    parts = [(w, got) for w, sel in screen.selections.items() if w.is_attached and (got := part(w, sel))]
    out = []
    for i, (w, (text, end)) in enumerate(parts):
        nxt = parts[i + 1][0] if i + 1 < len(parts) else None
        same_line = nxt is not None and "\n" not in text and nxt.region.y == w.region.y
        out.append(text.rstrip() + "\t" if same_line else text + end)
    text = "\n".join(line.rstrip() for line in "".join(out).split("\n")).strip("\n")
    return text or None


def clip_tool(read):
    """wl-copy / wl-paste on Wayland, else xclip on X (xclip also reaches a Wayland desktop through XWayland)."""
    if os.environ.get("WAYLAND_DISPLAY") and shutil.which("wl-copy"):
        return ["wl-paste", "--no-newline"] if read else ["wl-copy"]
    if os.environ.get("DISPLAY") and shutil.which("xclip"):
        return ["xclip", "-selection", "clipboard"] + (["-o"] if read else [])
    return None


def system_clipboard():
    tool = clip_tool(read=True)
    try:
        return subprocess.run(tool, capture_output=True, text=True, timeout=2).stdout if tool else ""
    except (OSError, subprocess.SubprocessError):
        return ""


class Say(Input):
    """The input line: ↑ and ↓ bring back earlier lines; ? on an empty line opens the help."""
    BINDINGS = [Binding("up", "back", "Earlier line", show=False), Binding("down", "forward", "Later line", show=False)]

    def __init__(self, **kw):
        super().__init__(**kw)
        self.history, self.pos = [], 0

    def remember(self, line):
        if line and (not self.history or self.history[-1] != line):
            self.history.append(line)
        self.pos = len(self.history)

    def action_back(self):
        if self.pos > 0:
            self.pos -= 1
            self.value = self.history[self.pos]
            self.cursor_position = len(self.value)

    def action_forward(self):
        if self.pos < len(self.history):
            self.pos += 1
            self.value = self.history[self.pos] if self.pos < len(self.history) else ""
            self.cursor_position = len(self.value)

    def _on_paste(self, event):
        """A paste of several lines keeps them all, joined into the one line that is sent (Input keeps only the first)."""
        if event.text:
            line = " ".join(l.strip() for l in event.text.splitlines() if l.strip())
            self.replace(line, *self.selection) if not self.selection.is_empty else self.insert_text_at_cursor(line)
        event.stop()
        event.prevent_default()  # else Input's own handler pastes the first line a second time

    def action_paste(self):
        """ctrl+v: the system clipboard (Textual's own holds only what this app copied)."""
        self.post_message(events.Paste(system_clipboard() or self.app.clipboard))

    async def _on_key(self, event):
        choices = self.app.peek_choices
        if choices and not self.value and event.character in choices:  # a deliberate keypress on an open prompt
            event.stop()
            event.prevent_default()
            self.app.answer(event.character)
            return
        if event.character == "?" and not self.value:
            event.stop()
            event.prevent_default()
            self.app.action_help()
            return
        await super()._on_key(event)


class Quiet(VerticalScroll, can_focus=False):
    """A scrolling area that never takes focus: clicks and the wheel leave the input line focused."""


HINTS = ("● working · ○ idle · ctrl+b hides", "● working ○ idle")  # longest first; none fits: hidden


class Side(Quiet):
    """The side bar: a drag on its right-hand divider resizes it."""
    dragging = False

    def on_mouse_down(self, event):
        if event.x >= self.outer_size.width - 1:
            self.dragging = True
            self.capture_mouse()
            event.stop()

    def on_mouse_move(self, event):
        if self.dragging:
            self.app.side_width(event.screen_x + 1, save=False)

    def on_mouse_up(self, event):
        if self.dragging:
            self.dragging = False
            self.release_mouse()
            self.app.side_width(event.screen_x + 1)


class Notes(Quiet):
    """The chat. Reaching the bottom (scroll, PgDn, wheel) clears the 'new notes ↓' hint."""

    def watch_scroll_y(self, old_value, new_value):
        super().watch_scroll_y(old_value, new_value)
        if new_value >= self.max_scroll_y - 1 and self.is_attached:
            self.app.query_one("#new-hint").display = False


class PlanRow(Static, can_focus=True):
    """One plan row on one line; Enter or a click opens its why, side effect and what it touches."""
    BINDINGS = [Binding("enter", "toggle", "Explain row")]

    def __init__(self, n, cells, detail):
        super().__init__(classes="row")
        self.n, self.cells, self.detail, self.open = n, (cells + ["", "", ""])[:3], detail, False

    def on_mount(self):
        self.paint()

    def on_resize(self):
        self.open and self.paint()

    def paint(self):
        what, why, side = self.cells
        t = Text.assemble(("▾ " if self.open else "▸ ", DIM), (f"{self.n}  ", DIM), (what, TEXT))
        if not self.open:
            why and t.append(f"  · {why}", style=DIM)
        else:
            expl, _, touches = (self.detail or "").partition("Touches:")
            for label, val in (("Why", f"{why} {expl.strip()}".strip()), ("Side effect", side),
                               ("Touches", touches.strip() or "not given in the plan")):
                t.append(f"\n    {label:<12} ", style=DIM)
                t.append(textwrap.fill(val or "none given", width=max(20, self.size.width - 20), subsequent_indent=" " * 17,
                                       break_long_words=True), style=BODY)
        self.set_class(self.open, "open")
        put(self, t)

    def action_toggle(self):
        self.open = not self.open
        self.paint()

    def on_click(self):
        self.action_toggle()


class Card(Row):
    """One session in the side bar's Team tree: its name, a state circle on the right, then what it is doing and its
    helper agents under thin tree lines. A click shows its live session in the main area."""

    def __init__(self, role):
        super().__init__(id=f"card-{role}", classes="card")
        self.role, self.state, self.lines, self.helpers, self.smith = role, "stopped", [], [], None

    def on_mount(self):
        self.paint()

    def paint(self):
        icon, word, colour = STATES[self.state]
        below = Text("  " + ("not running" if self.state == "stopped" else glimpse(self.lines))[:300], style=DIM)
        for i, (running, what, secs) in enumerate(self.helpers[:5]):
            below.append("\n  " + ("└ " if i == min(len(self.helpers), 5) - 1 else "├ "), style=TREE)
            below.append(f"{'●' if running else '○'} ", style=ACCENT if running else DIM)
            below.append(what + (f"  {ago(secs)}" if secs is not None else ""), style=BODY if running else DIM)
        self.short = Text(icon, style=colour)  # the shape alone says the state when the side bar is narrow
        self.set(Text.assemble(("▾ " if self.helpers else "▸ ", DIM), (self.role, DIM2)), Text(f"{icon} {word}", style=colour), below)
        self.set_class(self.state == "waiting", "waiting-card")

    def on_click(self):
        self.app.show_peek(self.role)


class SmithRow(Row):
    """A session's Agent Smith chat, as a team row of its own (tagged internal); a click shows the chat."""

    def __init__(self, role):
        super().__init__(id=f"smith-{role}", classes="card smith")
        self.role = role

    def paint(self, chat, solo):
        n = len(chat or [])
        self.set(Text.assemble(("▸ ", DIM), ("agent-smith", TEXT), (" internal", FAINT), ("" if solo else f" · {self.role}", FAINT)),
                 Text.assemble((f"{n} asked  " if n else "no chat yet  ", FAINT), ("○", DIM)))

    def on_click(self):
        self.app.show_smith(self.role)


LETTERS = {"M": AMBER, "A": GREEN, "D": RED}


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


class FileRow(Row):
    """One changed file: its status letter, its name indented by depth, +N −N on the right; a click shows its diff."""

    def __init__(self, repo, path, letter, add, rem, depth):
        super().__init__(Text.assemble(("  " * (depth + 1), ""), (f"{letter} ", LETTERS.get(letter, DIM)), (path.split("/")[-1], DIM2)),
                         Text.assemble((f"+{add}", GREEN), " ", (f"−{rem}", RED)), classes="file")
        self.repo, self.path, self.letter = repo, path, letter

    def on_click(self):
        self.app.show_diff(self.repo, self.path, self.letter)


class Choice(Static):
    """One option of a session's prompt. Only a click here (or its number key while the view is open) answers it."""

    def __init__(self, n, label):
        super().__init__(Text.assemble((f" {n} ", f"bold {BG} on {AMBER}"), (f" {label} ", TEXT)), classes="choice")
        self.n = n

    def on_click(self):
        self.app.answer(self.n)


class Fold(Row, can_focus=True):
    """A side bar group's header, like a file explorer's: '⌄ Steps' open, '› Steps · <summary>' folded."""
    BINDINGS = [Binding("enter", "toggle", "Fold or open")]

    def __init__(self, name):
        super().__init__(id=f"fold-{name}", classes="fold")
        self.group = name

    def action_toggle(self):
        self.app.toggle_group(self.group)

    def on_click(self):
        self.action_toggle()


class Talk(App):
    TITLE = "ai-plier"
    ENABLE_COMMAND_PALETTE = False
    BINDINGS = [Binding("ctrl+c", "copy_or_quit", "Copy or quit", priority=True),
                Binding("q", "quit", "Quit", show=False),
                Binding("f1", "help", "Help", priority=True, key_display="? F1"),
                Binding("question_mark", "help", "Help", show=False),
                Binding("ctrl+g", "waiting", "Go to what waits", priority=True),
                Binding("ctrl+b", "sidebar", "Side bar", priority=True),
                Binding("ctrl+l", "links", "Links", priority=True),
                Binding("ctrl+left", "side_width(-2)", "Narrower side bar", priority=True, show=False),
                Binding("ctrl+right", "side_width(2)", "Wider side bar", priority=True, show=False),
                Binding("escape", "back", "Back to the chat", show=False),
                Binding("pageup", "page(-1)", "Scroll", priority=True, show=False),
                Binding("pagedown", "page(1)", "Scroll", priority=True, show=False)]
    CSS = f"""
    Screen {{ background: {BG}; color: {TEXT}; }}
    Static {{ background: transparent; }}
    * {{ scrollbar-size: 0 0; }}  /* no scroll bar anywhere; the wheel, keys and shift+wheel still scroll */
    #side {{ width: 44; display: none; background: {SIDE}; border-right: solid {BAND}; padding: 1 1 1 1; margin-right: 1; }}
    .fold {{ color: {DIM}; padding: 0 1; margin-top: 1; height: 1; }}
    #fold-steps {{ margin-top: 0; }}
    .fold:focus {{ background: {BAND}; }}
    .grp {{ height: auto; }}
    .step, .card, .file, .repo, .folder {{ padding: 0 1; text-wrap: nowrap; text-overflow: ellipsis; }}
    .step.current, .file.current, .card.current {{ background: {BAND}; }}
    #side.picked .step.current {{ background: transparent; }}  /* one band at a time: the picked file or session */
    #side-hint {{ color: {FAINT}; padding: 0 1; margin-top: 1; }}
    #main {{ width: 1fr; }}
    #top {{ height: auto; padding: 0 2; margin-top: 1; }}
    #stages {{ height: 1; padding: 0 2; margin-bottom: 1; text-wrap: nowrap; text-overflow: ellipsis; }}
    #views {{ width: 100%; height: 1fr; margin-top: 1; border-top: solid {BAND}; }}
    #chat {{ height: 1fr; }}
    #plan-box {{ height: auto; max-height: 60%; padding: 0 2; }}
    #plan-head {{ height: auto; }}
    #plan-detail {{ height: auto; padding-left: 4; margin-bottom: 1; }}
    #plan-body {{ padding: 0; }}
    #plan-body > * {{ margin: 0; }}
    #plan-rows {{ height: auto; }}
    .row {{ height: auto; text-wrap: nowrap; text-overflow: ellipsis; }}
    .row.open {{ text-wrap: wrap; }}
    .row:focus {{ background: {BAND}; }}
    #notes {{ height: 1fr; padding: 0 2; }}
    #notes-empty {{ color: {DIM}; margin-top: 1; }}
    #new-hint {{ display: none; height: 1; color: {AMBER}; padding: 0 2; }}
    .note-head {{ margin-top: 1; height: auto; }}
    .note-head.jump {{ background: {BAND}; }}
    .asked {{ color: {DIM}; margin-top: 1; }}
    .note-body {{ color: {BODY}; padding-left: 2; }}
    /* The user's own lines: a grey band on the right, at most 70% wide, wrapping; the team's notes stay left. */
    .you-row {{ height: auto; align-horizontal: right; margin-top: 1; }}
    .you {{ width: auto; max-width: 70%; height: auto; background: {BAND}; color: {TEXT}; padding: 0 1; }}
    #diff, #peek {{ height: 1fr; padding: 0 2; }}
    #diff-head, #peek-head {{ height: auto; }}
    #diff-mode {{ height: 2; border-bottom: solid {BAND}; }}
    #diff-scroll {{ height: 1fr; overflow-x: hidden; }}
    #diff-one, #diff-before, #diff-after, #peek-lines {{ width: 1fr; height: auto; text-wrap: nowrap; text-overflow: clip; }}
    #diff-two {{ height: auto; display: none; }}
    #diff-before {{ border-right: vkey {BAND}; }}
    #peek-body {{ height: auto; margin-bottom: 1; }}
    #peek-prompt {{ display: none; height: auto; background: #2a2618; padding: 0 1; text-wrap: wrap; }}
    #peek-choices {{ display: none; layout: vertical; height: auto; background: #2a2618; padding: 0 1 1 1; margin-bottom: 1; }}
    .choice {{ width: auto; margin-right: 2; }}
    .choice:hover {{ background: {BAND}; }}
    #target {{ display: none; height: 1; color: {DIM}; padding: 0 2; }}
    #peek-label {{ height: 1; }}
    #peek-screen {{ height: 1fr; background: #141517; padding: 0 1; overflow-x: hidden; }}
    #peek-attach {{ height: auto; background: {ASKBG}; color: {BODY}; padding: 0 1; margin-top: 1; }}
    #ask {{ display: none; height: auto; background: {ASKBG}; padding: 0 1; margin: 1 2 0 2; text-wrap: wrap; }}
    #status {{ height: auto; color: {DIM}; padding: 0 2; margin-top: 1; }}
    #status.empty {{ display: none; }}
    #say-box {{ height: 3; border: round #33353a; margin: 1 2 0 2; padding: 0 1; }}
    #prompt {{ width: 2; color: {ACCENT}; }}
    #say {{ border: none; height: 1; padding: 0; background: {BG}; width: 1fr; }}
    #say:focus {{ border: none; }}
    #links-panel {{ display: none; height: auto; max-height: 12; background: {ASKBG}; padding: 0 1; margin: 0 2; }}
    #links {{ height: 2; padding: 0 2; border-top: solid {BAND}; text-wrap: nowrap; text-overflow: ellipsis; }}
    MarkdownTable {{ overflow-x: auto; height: auto; border-subtitle-align: right; border-subtitle-color: {FAINT}; }}
    MarkdownTable.overflows {{ border-bottom: blank; margin-bottom: 0; }}
    MarkdownTable:focus {{ border-subtitle-color: {DIM}; }}
    MarkdownTableContent {{ width: auto; }}
    MarkdownTableContent > .cell, MarkdownTableContent > .header {{ max-width: 36; }}
    Markdown {{ margin: 0; }}
    Markdown .strong {{ text-style: none; color: {TEXT}; }}
    MarkdownTableContent > .header {{ color: {ACCENT}; }}
    MarkdownTableContent > .markdown-table--header {{ text-style: none; }}
    .note-body > *:first-child {{ margin-top: 0; }}
    .note-body > *:last-child {{ margin-bottom: 0; }}
    """

    def __init__(self, issue, group):
        super().__init__()
        self.issue, self.g = issue, Path(group)
        # A solo group (ai-plier) has one session; a full group has three.
        # shortcut: this terminal app lists the three usual sessions only; a preset's other sessions (builder2 ...)
        # show in the ai_sloth window, which every task with such a preset has. Upgrade if the terminal app must too.
        self.roles = tuple(r for r in load(self.g / "group.json", {}).get("roles", ROLES) if r in ROLES) or ROLES
        self.plan = None
        self.plan_open = None     # None: open only while it waits for a yes; True/False once the user folds it
        self.shown_notes = self.shown_sent = 0
        self.plan_stamp = "not read yet"
        self.plan_rows_key = None
        self.heads = []           # (header row, its title, its question number or 0, its time)
        self.asks = {}            # question number → the note
        self.ask_i = 0            # which waiting question the pinned block shows (0: the newest)
        self.stage = 0
        self.need = {}            # role → why it needs the user (a prompt on screen)
        self.team_known = None    # None until the first team check; then whether herdr answered
        self.waiting_qs = set()
        self.terms = known_terms()
        self.term_list = sorted(self.terms, key=len, reverse=True)
        self.links = [(n, []) for n in ("LINEAR", "PULL REQUESTS", "ARTIFACTS", "SERVICES")]
        self.seen_up = {}         # service → (state seen, polls in a row), so one missed port check tells nobody
        self.last_line = None     # the user's line mounted last, if nothing came after it
        self.team_busy = False
        self.sending = asyncio.Lock()
        self.changes, self.files_key, self.diff_file = None, None, None
        self.folded = {"steps": False, "changes": False, "team": False}  # each side bar group, while the app runs
        self.diff_path, self.diff_split, self.diff_rows = None, False, []
        self.peek_role, self.peek_busy = None, False
        self.smith_role = None        # whose Agent Smith chat the main area shows
        self.peek_prompt = None       # (question, [(n, label)]) of the open session's prompt
        self.peek_choices = {}        # n → label while that prompt shows: only these keys answer it

    def compose(self) -> ComposeResult:
        with Horizontal():
            with Side(id="side"):
                yield Fold("steps")
                with Vertical(id="grp-steps", classes="grp"):
                    for i, _ in enumerate(STAGES):
                        yield Row(id=f"step-{i}", classes="step")
                yield Fold("changes")
                yield Vertical(id="grp-changes", classes="grp")
                yield Fold("team")
                with Vertical(id="grp-team", classes="grp"):
                    for r in self.roles:
                        yield Card(r)
                yield Static(HINTS[0], id="side-hint")
            with Vertical(id="main"):
                yield Row(id="top")
                yield Static("", id="stages")
                with ContentSwitcher(id="views", initial="chat"):
                    with Vertical(id="chat"):
                        with Quiet(id="plan-box"):
                            yield Row(id="plan-head", classes="title")
                            with Vertical(id="plan-detail"):
                                yield Markdown("", id="plan-body", open_links=False)
                                yield Vertical(id="plan-rows")
                        with Notes(id="notes"):
                            yield Static("No notes yet. The team's notes and your own lines appear here, newest at the bottom.",
                                         id="notes-empty")
                        yield Static("▼ new notes ↓  (click here or press PgDn)", id="new-hint")
                    with Vertical(id="diff"):
                        yield Row(id="diff-head")
                        yield Row(id="diff-mode")
                        with Quiet(id="diff-scroll"):
                            yield Static("", id="diff-one")
                            with Horizontal(id="diff-two"):
                                yield Static("", id="diff-before")
                                yield Static("", id="diff-after")
                    with Vertical(id="peek"):
                        yield Row(id="peek-head")
                        yield Static("", id="peek-body")
                        yield Row(id="peek-prompt")
                        yield Horizontal(id="peek-choices")
                        yield Row(id="peek-label")
                        with Quiet(id="peek-screen"):
                            yield Static("", id="peek-lines")
                        yield Static("", id="peek-attach")
                yield Row(id="ask", classes="title")
                yield Static("", id="status", classes="empty")
                yield Static("", id="target")
                with Horizontal(id="say-box"):
                    yield Static("❯", id="prompt")
                    yield Say(placeholder="Reply to the question, or ask anything. yes or go agrees to the plan. ? for help", id="say")
                yield Static("", id="links-panel")
                yield Row(id="links")

    async def on_mount(self):
        self.scroll_sensitivity_y = 3.0  # lines per wheel step, as Claude Code scrolls
        self.query_one(Say).focus()  # typing works from the first frame, before any check
        self.fit_side()
        self.sub_title = self.issue
        say = self.query_one(Say)
        for s in jsonl(self.g / "talk-sent.jsonl"):
            say.remember(str(s.get("text", "")))
        put(self.query_one("#links", Row), None)
        self.paint_links()
        await self.poll()
        self.start_team_poll()
        self.set_interval(2, self.poll)
        self.set_interval(3, self.start_team_poll)
        self.set_interval(2, self.start_peek_poll)

    # --- header: the name and what waits ---------------------------------------------------------------------------
    def brand(self):
        return ("ai-plier", self.issue[9:]) if self.issue.startswith("ai-plier-") else ("claude-group", self.issue)

    def paint_top(self):
        task = load(self.g / "group.json", {}).get("task_title")
        brand, name = self.brand()
        left = Text.assemble((brand, f"bold {ACCENT}"), (" · ", DIM), (name, f"bold {TEXT}"))
        task and left.append_text(Text.assemble((" · ", DIM), (task, DIM)))
        n = len(self.waiting_qs) + len(self.need)
        qs = " · " + ", ".join(f"Q{q}" for q in sorted(self.waiting_qs)) if self.waiting_qs else ""
        right = Text(f"● {n} wait{'s' if n == 1 else ''} for you{qs}", style=AMBER) if n else Text("○ nothing waits for you", style=DIM)
        alerts = [(f"▲ {r} is stopped at a prompt: open it with hc attach {self.issue}-{r}", AMBER) for r in self.need]
        if self.team_known is None:
            alerts.append(("… checking the team", DIM))
        elif not self.team_known:
            alerts.append((f"⚠ No answer from herdr ({HC}): the team's state is unknown and lines cannot be sent.", RED))
        elif self.query_one("#card-coordinator", Card).state == "stopped":
            back = (f"start a new one with: ai-plier (this one: ai-plier stop {self.issue[9:]})" if self.issue.startswith("ai-plier-")
                    else f"bring it back with: claude-group resume {self.issue}")
            alerts.append((f"■ Stopped: the coordinator is not running, so your lines cannot reach it. {back[0].upper()}{back[1:]}", RED))
        below = Text("\n").join(Text(a, style=s) for a, s in alerts) if alerts else None
        self.query_one("#top", Row).set(left, right, below)

    def on_click(self, event):
        url = event.style.meta.get("url") if event.style else None
        if url and url.startswith("term:"):  # a known term in a note: its meaning on the line under the chat
            term = self.term_list[int(url[5:])]
            put(self.query_one("#status", Static), Text.assemble((f"{term}: ", TEXT), (self.terms[term], BODY)))
            return
        if url:  # a link in a note, the footer or the panel: a click or ctrl+click opens it
            self.action_open_link(url)
            return
        w = event.widget
        while w is not None and not w.id and w.parent is not None:
            w = w.parent
        wid = getattr(w, "id", None)
        if wid in ("links", "links-panel"):
            self.action_links()
        elif wid == "top":
            self.action_waiting()
        elif wid == "new-hint":
            self.to_bottom()
        elif wid == "plan-head" and self.plan:
            self.plan_open = not self.query_one("#plan-detail").display
            self.query_one("#plan-detail").display = self.plan_open
            self.paint_plan_head()
        elif wid == "ask" and len(self.waiting_qs) > 1:
            self.ask_i += 1
            self.paint_ask()
        elif wid == "diff-mode":
            self.diff_split = not self.diff_split
            self.paint_diff()
            self.call_after_refresh(self.paint_diff)  # the new columns' widths
        elif wid and wid.startswith("step-"):
            self.action_back()

    # --- the steps: across the top while the side bar is hidden, down the side bar when it shows -------------------
    def paint_stages(self):
        t = Text()
        for i, name in enumerate(STAGES):
            i and t.append("  ")
            if i < self.stage:
                t.append(f"✓ {name}", style=DIM2)
            elif i == self.stage:
                t.append(" ● ", style=f"{ACCENT} on {STAGE_BG}")
                t.append(f"{name} ", style=f"{TEXT} on {STAGE_BG}")
            else:
                t.append(f"○ {name}", style=FAINT)
        put(self.query_one("#stages", Static), t)
        for i, name in enumerate(STAGES):
            row = self.query_one(f"#step-{i}", Row)
            icon, colour = ("✓", DIM2) if i < self.stage else ("●", ACCENT) if i == self.stage else ("○", FAINT)
            right = "now" if i == self.stage else (f"v{self.plan['version']}" if i == 1 and self.plan else "")
            row.set(Text.assemble((f"{icon} ", colour), (name, TEXT if i == self.stage else colour)), Text(right, style=DIM2))
            row.set_class(i == self.stage, "current")
        self.paint_folds()

    def toggle_group(self, name):
        self.folded[name] = not self.folded[name]
        self.query_one(f"#grp-{name}").display = not self.folded[name]
        self.paint_folds()

    def paint_folds(self):
        """Each group's header: '⌄ Name' while open; '› Name · what it holds' folded."""
        c = [f for _, files in self.changes or [] for f in files]
        add = sum(int(a) for _, _, a, _ in c if a.isdigit())
        rem = sum(int(d) for _, _, _, d in c if d.isdigit())
        states = [w.state for w in self.query(Card)]
        team = " · ".join(f"{states.count(s)} {STATES[s][1]}" for s in STATES if states.count(s))
        summary = {"steps": f"{self.stage} of {len(STAGES)} done · {STAGES[self.stage]} now",
                   "changes": f"{len(c)} file{'s' if len(c) != 1 else ''} · +{add} −{rem}" if c else "none yet",
                   "team": team}
        for name, text in summary.items():
            f = self.query_one(f"#fold-{name}", Fold)
            f.set(Text.assemble(("› " if self.folded[name] else "⌄ ", DIM), (name.capitalize(), DIM)), Text(text, style=FAINT))
        self.query_one("#fold-changes").display = self.changes is not None
        self.query_one("#grp-changes").display = self.changes is not None and not self.folded["changes"]

    # --- the plan: one foldable row, open by itself only while it waits for a yes ---------------------------------
    def approval(self, version):
        return next((a for a in reversed(jsonl(self.g / "plan-approvals.jsonl")) if a.get("version") == version), None)

    def paint_plan_head(self):
        p, head = self.plan, self.query_one("#plan-head", Row)
        if p is None:
            head.set(Text.assemble(("No plan yet — tell the coordinator what you need", TEXT),
                                   (" below. It writes the plan here before any work starts.", DIM)))
            return
        arrow = "▾ " if self.query_one("#plan-detail").display else "▸ "
        a, n = self.approval(p["version"]), len(plan_parts(p["body"])[1])
        mark = Text.assemble((arrow, DIM), ("✓ " if a else "● ", GREEN if a else AMBER), (f"Plan, version {p['version']}", TEXT))
        mark.append(f" · agreed {hm(a['at'])}" if a else " · waiting for your yes", style=DIM if a else AMBER)
        head.set(mark, Text(f"{n} change{'s' if n != 1 else ''}", style=DIM))

    async def show_plan(self):
        body, rows, detail = self.query_one("#plan-body", Markdown), self.query_one("#plan-rows"), self.query_one("#plan-detail")
        p = self.plan
        if p is None:
            detail.display = False
            self.paint_plan_head()
            await body.update("")
            await rows.remove_children()
            self.plan_rows_key = None
            return
        if getattr(self, "_plan_version", None) != p["version"]:
            self._plan_version, self.plan_open = p["version"], None
        waiting = not self.approval(p["version"])
        detail.display = waiting if self.plan_open is None else self.plan_open
        self.paint_plan_head()
        lead, cells, details = plan_parts(p["body"])
        md = decorate(blocks(lead), self.terms)
        if body.source != md:
            await body.update(md)
        if self.plan_rows_key != (cells, details):  # an approval alone keeps the rows (and which ones are open)
            self.plan_rows_key = (cells, details)
            await rows.remove_children()
            if cells:
                await rows.mount_all([Static(Text("Changes · click a row for why", style=DIM))]
                                     + [PlanRow(i + 1, c, details.get(i + 1, "")) for i, c in enumerate(cells)])

    # --- notes and the user's own lines, in time order -----------------------------------------------------------
    def files_stamp(self):
        """What the group's files look like now (time and size of each); a poll with the same stamp has nothing to do."""
        out = [int(datetime.now().timestamp() // 20)]  # and a full poll every 20 s anyway, for edits a stamp misses
        for n in ("plan.md", "plan-approvals.jsonl", "inbox.jsonl", "talk-sent.jsonl", "prs.json", "group.json", "points", "reports"):
            try:
                st = (self.g / n).stat()
                out.append((st.st_mtime_ns, st.st_size))
            except OSError:
                out.append(None)
        return out

    async def poll(self):
        stamp = self.files_stamp()
        if stamp == getattr(self, "poll_stamp", None):  # nothing changed: no file reading, no repaint while scrolling
            return
        self.poll_stamp = stamp
        f, ap = self.g / "plan.md", self.g / "plan-approvals.jsonl"
        try:
            stamp = (f.stat().st_mtime_ns, ap.exists() and ap.stat().st_mtime_ns) if f.exists() else None
        except OSError:
            stamp = None
        if stamp != self.plan_stamp:
            self.plan_stamp, self.plan = stamp, read_plan(f)
            await self.show_plan()
        self.stage = stage_of(self.g, bool(self.plan and self.approval(self.plan["version"])))
        self.paint_stages()
        notes, sent = jsonl(self.g / "inbox.jsonl"), jsonl(self.g / "talk-sent.jsonl")
        new = [("note", n) for n in notes[self.shown_notes:]] + [("you", s) for s in sent[self.shown_sent:]]
        asks = [n for n in notes if KINDS.get(n.get("kind"), ("", ""))[1]]
        self.asks = {i + 1: a for i, a in enumerate(asks)}
        if new:
            box = self.query_one("#notes", Notes)
            follow = self.shown_notes + self.shown_sent == 0 or box.scroll_y >= box.max_scroll_y - 1
            self.shown_notes, self.shown_sent = len(notes), len(sent)
            self.query_one("#notes-empty").display = False
            task = load(self.g / "group.json", {}).get("task_title")
            ws = []
            for what, x in sorted(new, key=lambda t: t[1]["at"]):
                if what == "you":
                    text = str(x.get("text", ""))
                    ws.append(Horizontal(Static(Text(text), classes="you"), classes="you-row"))
                    self.last_line = text
                    continue
                q = next((i + 1 for i, a in enumerate(asks) if a is x), 0)
                title, body = note_title(x.get("text", ""), task)
                title = title or KINDS.get(x.get("kind"), (str(x.get("kind", "note")),))[0].split(" ", 1)[-1]
                if x.get("from") not in (None, "coordinator"):
                    title += f" · from the {x['from']}"
                head = Row(classes="note-head title")
                self.heads.append((head, title, q, hm(x["at"])))
                if x.get("asked") and x["asked"] != self.last_line:  # their question is not right above: say it again
                    ws.append(Static(Text(f'You asked: "{x["asked"]}"'), classes="asked"))
                self.last_line = None
                ws.append(head)
                body = decorate(body, self.terms) + (f"\nFull report: {x['report']}" if x.get("report") else "")
                if any(l.lstrip().startswith("|") for l in body.splitlines()):  # tables need Markdown (they scroll sideways)
                    ws.append(Markdown(blocks(body), open_links=False, classes="note-body"))
                else:
                    ws.append(Static(note_text(body), classes="note-body note-text"))
            await box.mount_all(ws)  # one layout pass for the whole batch
            if follow:
                box.call_after_refresh(box.scroll_end, animate=False)
            else:
                self.query_one("#new-hint").display = True
        self.waiting_qs = open_questions(notes, sent)
        for head, title, q, at in self.heads:  # every poll: a question waits until a reply answers it
            self.paint_head(head, title, q, at)
        self.paint_ask()
        self.paint_top()

    def paint_head(self, head, title, q, at):
        waiting = q in self.waiting_qs
        dot = ("● ", AMBER) if waiting else ("✓ ", GREEN) if q else ("● ", ACCENT)
        right = Text(at, style=DIM)
        if q:
            right = Text.assemble((f"Q{q} · ", DIM), ("waiting for you" if waiting else "✓ answered", AMBER if waiting else DIM),
                                  (f" · {at}", DIM))
        head.set(Text.assemble(dot, (title, TEXT)), right)  # note titles at normal weight, as the design; questions bold
        head._shown = f"{title}  ·  Q{q}" + ("  ·  waiting for you" if waiting else "  ·  ✓ answered" if q else "")
        head.set_class(waiting, "waiting")

    def paint_ask(self):
        """The question waiting for the user, pinned above the input: the newest first (a plain reply answers it)."""
        box, qs = self.query_one("#ask", Row), sorted(self.waiting_qs, reverse=True)
        box.display = bool(qs)
        if not qs:
            return
        self.ask_i %= len(qs)
        q = qs[self.ask_i]
        note = self.asks.get(q, {})
        question, why, changes, default = question_parts(note.get("text", ""))
        question = question or note_title(note.get("text", ""), None)[0] or "A question waits for you"
        right = Text(f"Q{q} · " + (f"{self.ask_i + 1} of {len(qs)} · " if len(qs) > 1 else "") + f"waiting for you · {hm(note.get('at', ''))}",
                     style=DIM)
        lines = [Text(f"Why I ask: {why}", style=BODY)] if why else []
        for part in re.split(r"\s+(?=\bNo\b:)", changes) if changes else []:  # "Yes: …" and "No: …" on lines of their own
            lines.append(Text(part, style=BODY))
            lines[-1].highlight_regex(r"^(Yes|No)\b:?", TEXT)
        default and lines.append(Text(f"If you say nothing: {default}", style=DIM))
        if len(qs) > 1:
            lines.append(Text(f"Click for the next one. To answer this one, start your reply with Q{q}.", style=DIM))
        below = Text("\n").join(Text("  ") + l for l in lines)
        box.set(Text.assemble(("● ", AMBER), (question, f"bold {TEXT}")), right, below if lines else None)

    def to_bottom(self):
        self.query_one("#notes").scroll_end(animate=False)
        self.query_one("#new-hint").display = False

    def action_page(self, way):
        views = self.query_one("#views", ContentSwitcher)
        box = self.query_one({"chat": "#notes", "diff": "#diff-scroll", "peek": "#peek-screen"}[views.current])
        box.scroll_page_down(animate=False) if way > 0 else box.scroll_page_up(animate=False)

    def action_waiting(self):
        """The newest thing waiting for the user: a question note (scrolled to and lit), else a session at a prompt."""
        self.action_back()
        heads = [(h, title) for h, title, q, _ in self.heads if q in self.waiting_qs]
        if heads:
            for h, *_ in self.heads:
                h.remove_class("jump")
            heads[-1][0].add_class("jump")
            self.ask_i = 0
            self.paint_ask()
            self.query_one("#notes").scroll_to_widget(heads[-1][0], animate=False, top=True, immediate=True)
            put(self.query_one("#status", Static), "")  # the pinned block above the input already shows it
        elif self.need:
            role = list(self.need)[0]
            self.query_one("#side").display = True
            self.query_one("#stages").display = False
            self.show_peek(role)
            put(self.query_one("#status", Static), f"▲ The {role} is at a prompt. Open it with: hc attach {self.issue}-{role}")
        else:
            put(self.query_one("#status", Static), "✓ Nothing waits for you.")
        self.query_one(Say).focus()

    def action_back(self):
        """Esc: from a diff or a session's view back to the chat."""
        views = self.query_one("#views", ContentSwitcher)
        if views.current != "chat":
            views.current = "chat"
            self.diff_path = self.diff_file = self.peek_role = self.smith_role = self.peek_prompt = None
            self.peek_choices = {}
            self.paint_prompt()
            self.paint_target()
            self.mark_current(".file, .card", lambda w: False)
        self.query_one(Say).focus()

    # --- the team: hc ls and the tail of hc read, no AI, off the screen's thread ----------------------------------
    def start_team_poll(self):
        if not self.team_busy:  # one check at a time; a slow herdr never stacks them up
            self.run_worker(self.poll_team(), group="team")

    def session_dir(self):
        cwd = load(self.g / "group.json", {}).get("cwd") or {}
        return cwd.get("builder" if "builder" in self.roles else "coordinator")

    def helpers_of(self, team):
        """{role: helper agents}: from each session's transcript folder (group.json sessions and cwd), else its screen."""
        j = load(self.g / "group.json", {})
        sessions, cwds = j.get("sessions") or {}, j.get("cwd") or {}
        helpers = {r: session_helpers(cwds[r], sessions[r]) if sessions.get(r) and cwds.get(r) else screen_helpers(team[r][1])
                   for r in team}
        return helpers, {r: smith_chat(cwds.get(r), sessions[r]) if sessions.get(r) else None for r in team}

    async def poll_team(self):
        self.team_busy = True
        try:
            ok, team = await asyncio.to_thread(team_snapshot, self.issue)
            links = await asyncio.to_thread(group_links, self.g)
            helpers, smiths = await asyncio.to_thread(self.helpers_of, team)
            changes = await asyncio.to_thread(changed_files, self.session_dir())
            await asyncio.to_thread(self.tell_services)
        finally:
            self.team_busy = False
        self.team_known, self.links = ok, links
        self.need = {}
        for role in self.roles:  # an Agent Smith row under each session that has a chat
            row, chat = self.query(f"#smith-{role}"), smiths.get(role)
            if chat is None:
                await row.remove()
            else:
                if not row:
                    await self.query_one("#grp-team").mount(SmithRow(role), after=self.query_one(f"#card-{role}"))
                self.query_one(f"#smith-{role}", SmithRow).paint(chat, len(self.roles) == 1)
        for role, (state, lines) in team.items():
            if role not in self.roles:
                continue
            card = self.query_one(f"#card-{role}", Card)
            card.state, card.lines, card.helpers, card.smith = state, lines, helpers.get(role, []), smiths.get(role)
            card.paint()
            if state == "waiting":
                self.need[role] = "prompt"
        if self.need and not getattr(self, "_rang", False):
            self.bell()
        self._rang = bool(self.need)
        self.changes = changes
        await self.paint_files()
        self.paint_links()
        self.paint_links_panel()
        self.paint_top()
        self.peek_role and self.paint_peek()
        self.smith_role and self.paint_smith()
        self.paint_target()

    # --- changes: the files not committed yet, and one file's diff ------------------------------------------------
    async def paint_files(self):
        self.paint_folds()
        key = tree_rows(self.changes or [])
        if key != self.files_key:
            self.files_key = key
            files = self.query_one("#grp-changes")
            await files.remove_children()
            ws = []
            for r in key:
                if r[0] == "repo":
                    ws.append(Row(Text.assemble(("⌄ ", DIM2), (r[1], AQUA)), Text(f"{r[2]} file{'s' if r[2] != 1 else ''}", style=FAINT),
                                  classes="repo"))
                elif r[0] == "folder":
                    ws.append(Row(Text.assemble(("  " * (r[2] + 1), ""), ("⌄ ", DIM2), (r[1], DIM2)), classes="folder"))
                else:
                    ws.append(FileRow(*r[1:]))
            await files.mount_all(ws)
            self.diff_file and self.mark_current(".file", lambda w: (w.repo, w.path) == self.diff_file)

    def mark_current(self, selector, pick):
        for w in self.query(selector):
            if w.has_class("current") != bool(pick(w)):
                w.set_class(pick(w), "current")
                w.refresh()  # its text brightens or dims with the band
        self.query_one("#side").set_class(bool(self.query(".file.current, .card.current")), "picked")

    def show_diff(self, repo, path, letter="M"):
        self.diff_path, self.diff_file, self.peek_role = f"{Path(repo).name}/{path}", (repo, path), None
        self.smith_role = self.peek_prompt = None  # a file view talks to the coordinator again, as Esc would
        self.peek_choices = {}
        self.paint_prompt()
        self.paint_target()
        self.mark_current(".file", lambda w: (w.repo, w.path) == (repo, path))
        self.mark_current(".card", lambda w: False)
        self.run_worker(self.load_diff(repo, path, letter), group="diff", exclusive=True)

    async def load_diff(self, repo, path, letter):
        self.diff_rows = diff_lines(await asyncio.to_thread(file_diff, repo, path, letter))
        self.paint_diff()
        self.query_one("#views", ContentSwitcher).current = "diff"
        self.query_one("#diff-scroll").scroll_home(animate=False)
        self.call_after_refresh(self.paint_diff)  # again once the columns have their widths
        self.query_one(Say).focus()

    def paint_diff(self):
        rows, path = self.diff_rows, self.diff_path or ""
        add, rem = sum(r[2] == "+" for r in rows), sum(r[2] == "-" for r in rows)
        rows = rows[1:] if rows and rows[0][2] == "@" else rows  # a hunk break only between hunks
        width = lambda sel: self.query_one(sel).content_region.width or 400
        self.query_one("#diff-head", Row).set(Text(path, style=TEXT),
                                              Text.assemble((f"+{add}", GREEN), " ", (f"−{rem}", RED)))
        on, off = f"{TEXT} on {BAND}", DIM
        self.query_one("#diff-mode", Row).set(
            Text.assemble((" One column ", off if self.diff_split else on), " ", (" Side by side ", on if self.diff_split else off)),
            Text("esc back to chat", style=FAINT))
        self.query_one("#diff-two").display = self.diff_split
        self.query_one("#diff-one").display = not self.diff_split
        if not rows:
            put(self.query_one("#diff-one", Static), Text("No change in this file against the last commit.", style=DIM))
        elif self.diff_split:
            left, right = side_by_side(rows)
            put(self.query_one("#diff-before", Static), Text.assemble(("Before\n", DIM), diff_text(left, width("#diff-before"))))
            put(self.query_one("#diff-after", Static), Text.assemble(("After\n", DIM), diff_text(right, width("#diff-after"))))
        else:
            put(self.query_one("#diff-one", Static), diff_text([(o if s != "+" else n, s, t) for o, n, s, t in rows], width("#diff-one")))

    # --- a team member's live session, view only -------------------------------------------------------------------
    def show_peek(self, role):
        self.peek_role, self.diff_path, self.diff_file, self.smith_role = role, None, None, None
        self.peek_prompt, self.peek_choices = None, {}
        put(self.query_one("#peek-lines", Static), Text("Reading its screen…", style=DIM))
        self.mark_current(".card", lambda w: isinstance(w, Card) and w.role == role)
        self.mark_current(".file", lambda w: False)
        self.query_one("#views", ContentSwitcher).current = "peek"
        self.paint_peek()
        self.start_peek_poll()
        self.query_one(Say).focus()

    def start_peek_poll(self):
        if self.peek_role and not self.peek_busy:
            self.run_worker(self.poll_peek(self.peek_role), group="peek")

    async def poll_peek(self, role):
        self.peek_busy = True
        try:
            raw = await asyncio.to_thread(hc, "read", "--lines", "300", f"{self.issue}-{role}")
        finally:
            self.peek_busy = False
        if role != self.peek_role:
            return
        self.peek_prompt = prompt_of([l for l in (raw or "").splitlines() if l.strip()]) if at_prompt(raw or "") else None
        self.paint_prompt()
        lines = mirror_lines(raw or "")
        box = self.query_one("#peek-screen")
        follow = box.scroll_y >= box.max_scroll_y - 1
        content = mirror_text(lines) if lines else Text("Nothing on its screen yet.", style=DIM)
        if getattr(self.query_one("#peek-lines"), "_shown", None) != content:
            put(self.query_one("#peek-lines", Static), content)
            follow and box.call_after_refresh(box.scroll_end, animate=False)

    def paint_peek(self):
        role = self.peek_role
        card = self.query_one(f"#card-{role}", Card)
        icon, word, colour = STATES[card.state]
        self.query_one("#peek-head", Row).set(Text.assemble((role, TEXT), (f"  {icon} {word}", colour)),
                                              Text("view only", style=DIM))
        t = Text.assemble(("Doing now\n", DIM), ("not running" if card.state == "stopped" else glimpse(card.lines), TEXT),
                          ("\n\nHelper agents\n", DIM))
        if not card.helpers:
            t.append("none running", style=FAINT)
        for i, (running, what, secs) in enumerate(card.helpers[:5]):
            i and t.append("\n")
            t.append("● " if running else "✓ ", style=ACCENT if running else GREEN)
            t.append(what, style=BODY)
            secs is not None and t.append(f"  {ago(secs) if running else 'done'}", style=FAINT)
        for label, _, up in dict(self.links)["SERVICES"]:
            if label.startswith(role + " "):
                t.append(f"\n{'● up  ' if up else '○ down'} ", style=GREEN if up else DIM)
                t.append(label.split(" ", 1)[1], style=BODY)
        put(self.query_one("#peek-body", Static), t)
        self.query_one("#peek-label", Row).set(Text("Its Claude Code session, live", style=DIM),
                                               Text("scrolls with it", style=FAINT))
        put(self.query_one("#peek-attach", Static), Text.assemble(
            ("❯ ", ACCENT), (f"To see all of it, open it in herdr: ", BODY), (f"hc attach {self.issue}-{role}", ACCENT2)))
        self.paint_target()

    def paint_prompt(self):
        """The amber card of a session waiting at a prompt: its question and one button per option."""
        p, card, row = self.peek_prompt, self.query_one("#peek-prompt", Row), self.query_one("#peek-choices", Horizontal)
        card.display = row.display = bool(p)
        key = p and (p[0], tuple(p[1]))
        if key == getattr(self, "_prompt_key", None):
            return
        self._prompt_key = key
        self.peek_choices = dict(p[1]) if p else {}
        row.remove_children()
        if p:
            card.set(Text.assemble(("● ", AMBER), (f"{self.peek_role} asks permission", f"bold {TEXT}")),
                     Text("press its number or click", style=DIM), Text("  " + p[0], style=BODY))
            row.mount_all([Choice(n, label) for n, label in p[1]])
        self.paint_target()

    def answer(self, n):
        """Send the user's own choice to that session only. Called only from a click on a choice or its number key."""
        role, label = self.peek_role, self.peek_choices.get(n)
        if not role or label is None:
            return
        self.peek_choices, self._prompt_key = {}, None
        self.run_worker(self._answer(role, n, label), group="answer")

    async def _answer(self, role, n, label):
        ok = await asyncio.to_thread(hc_ok, "keys", f"{self.issue}-{role}", n)
        put(self.query_one("#status", Static), f"✓ You answered: {n}. {label}" if ok else "✗ Not sent: herdr did not answer.")
        self.peek_prompt = None
        self.paint_prompt()
        self.start_peek_poll()
        self.start_team_poll()

    # --- a session's Agent Smith chat --------------------------------------------------------------------------------
    def show_smith(self, role):
        self.smith_role, self.peek_role, self.diff_path, self.diff_file = role, None, None, None
        self.peek_prompt, self.peek_choices = None, {}
        self.paint_prompt()
        self.mark_current(".card", lambda w: isinstance(w, SmithRow) and w.role == role)
        self.query_one("#views", ContentSwitcher).current = "peek"
        self.paint_smith()
        self.query_one("#peek-screen").scroll_end(animate=False)
        self.query_one(Say).focus()

    def paint_smith(self):
        role = self.smith_role
        chat = self.query_one(f"#card-{role}", Card).smith or []
        self.query_one("#peek-head", Row).set(Text.assemble(("agent-smith", TEXT), (f"  for the {role}", DIM)),
                                              Text("from the saved transcript", style=DIM))
        put(self.query_one("#peek-body", Static), Text(f"Each question the {role} asked Agent Smith, and its answer.", style=DIM))
        self.query_one("#peek-label", Row).set(Text("The chat", style=DIM), Text(f"{len(chat)} question{'s' if len(chat) != 1 else ''}", style=FAINT))
        lines = []
        for q, a in chat:
            lines += [f"❯ {l}" if i == 0 else f"  {l}" for i, l in enumerate(q.splitlines() or [""])]
            lines += [f"  ⎿  {l}" if i == 0 else f"     {l}" for i, l in enumerate((a or "… waiting for the answer").splitlines())] + [""]
        put(self.query_one("#peek-lines", Static), mirror_text(lines) if lines else Text("No chat yet.", style=DIM))
        put(self.query_one("#peek-attach", Static), Text.assemble(("❯ ", ACCENT), (f"What you type asks Agent Smith through the {role}.", BODY)))
        self.paint_target()

    def paint_target(self):
        """The dim line above the input: where a line goes when it is not the coordinator."""
        line, role = self.query_one("#target", Static), self.peek_role or self.smith_role
        line.display = bool(role)
        if self.peek_role and self.peek_prompt:
            put(line, Text(f"▲ The {role} waits at a prompt: answer with a button above or its number key, or open it in herdr.", style=AMBER))
        elif self.peek_role:
            put(line, f"What you type here goes straight to the {role}, not through the coordinator. Esc goes back.")
        elif self.smith_role:
            put(line, f"What you type here goes to Agent Smith through the {role}. Esc goes back.")

    def tell_services(self):
        """A recorded server that starts or stops answering tells the user itself: one note, built from the record and
        the live check. Nobody has to remember to say it. A state counts once two polls in a row agree.
        shortcut: two talk apps open on one group could both tell within the same poll; a file lock is the upgrade."""
        told_file = self.g / "services-told.json"
        told, task = load(told_file, {}), load(self.g / "group.json", {}).get("task_title")
        if not task:  # the note names the task in plain words; it waits until the coordinator has named it
            return
        for v in load(self.g / "services.json", []):
            if not (isinstance(v, dict) and v.get("port") and v.get("address")):
                continue
            key, up = f"{v.get('role')} {v.get('service')} {v['port']}", ports_up(v["port"])
            state, n = self.seen_up.get(key, (up, 0))
            self.seen_up[key] = (up, n + 1 if state == up else 1)
            if self.seen_up[key][1] < 2 or told.get(key, False) == up:
                continue
            told[key] = up
            who = f"the {v.get('role')}'s copy of the {v.get('service')}"
            text = (f"**{task}: {who} is up at {v['address']}**\n**What happened:**\n"
                    f"- It started answering just now. This is a live check of the address, not a report from the team.\n**Nothing needed**"
                    if up else
                    f"**{task}: {who} stopped answering**\n**What happened:**\n"
                    f"- {v['address']} answered until now and no longer does. This is a live check, not a report from the team.\n**Nothing needed**")
            line = words(text, self.g)["line"]
            self.record("inbox.jsonl", {"at": now(), "from": v.get("role"), "kind": "info", "text": text + (f"\n{line}" if line else ""),
                                        "report": None, "by": "script"})
            told_file.write_text(json.dumps(told))

    # --- the footer and its panel ----------------------------------------------------------------------------------
    def paint_links(self):
        self.query_one("#links", Row).set(summary_line(self.links, self.roles), Text("ctrl+b side bar · ? help", style=DIM))

    def paint_links_panel(self):
        t = Text()
        for name, items in self.links:
            t.append(f"{name.capitalize()}\n", style=DIM)
            if not items:
                t.append("  none yet\n", style=FAINT)
            for label, link, up in items:
                if up is not None:
                    t.append("  ● up    " if up else "  ○ down  ", style=GREEN if up else DIM)
                else:
                    t.append("  ")
                t.append(f"{label}: ", style=DIM)
                linked(t, link, link, f"underline {AQUA}")
                t.append("\n")
        put(self.query_one("#links-panel", Static), t)

    def on_resize(self):
        self.fit_side()
        if self.diff_path and self.query_one("#views", ContentSwitcher).current == "diff":
            self.call_after_refresh(self.paint_diff)

    def fit_side(self):
        """The side bar at the saved width, else 28% of the screen (20 to 40 columns); under 120 columns no wider than
        that share, so the chat keeps most of a small screen."""
        share = max(20, min(40, round(self.size.width * 0.28)))
        saved = load(PREFS, {}).get("side_width")
        w = saved if isinstance(saved, int) else share
        self.side_width(min(w, share) if self.size.width < 120 else w, save=False)

    def side_width(self, w, save=True):
        """The side bar's width: 20 columns at least, half the screen at most; saved for the next run."""
        w = max(20, min(int(w), self.size.width // 2))
        self.query_one("#side").styles.width = w
        room = w - 5  # border, side padding, hint padding
        hint = self.query_one("#side-hint", Static)
        hint.update(next((t for t in HINTS if len(t) <= room), ""))
        hint.display = room >= len(HINTS[-1])
        if save:
            try:
                PREFS.parent.mkdir(parents=True, exist_ok=True)
                PREFS.write_text(json.dumps({**load(PREFS, {}), "side_width": w}))
            except OSError:
                pass  # an unsaved width only resets next run
        return w

    def action_side_width(self, step):
        self.side_width(self.query_one("#side").styles.width.value + step)

    def action_links(self):
        p = self.query_one("#links-panel")
        p.display = not p.display

    def action_sidebar(self):
        s = self.query_one("#side")
        s.display = not s.display
        self.query_one("#stages").display = not s.display

    def action_help(self):
        if not isinstance(self.screen, Help):
            self.push_screen(Help())

    def action_open_link(self, url):
        """Open a link in the browser: Textual's open_url, else xdg-open. A missing browser never closes the app."""
        try:
            self.open_url(url)
        except Exception:  # noqa: BLE001
            try:
                subprocess.Popen(["xdg-open", url], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
            except OSError:
                pass

    def on_text_selected(self, event: events.TextSelected):
        """Copy a mouse selection on release, as Claude Code does: OSC 52, plus wl-copy / xclip for terminals without it."""
        text = selected_text(self.screen)
        if not text:
            return
        self.copy_to_clipboard(text)
        tool = clip_tool(read=False)
        if tool:
            try:
                p = subprocess.Popen(tool, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                     start_new_session=True)
                p.stdin.write(text.encode())
                p.stdin.close()
            except OSError:
                pass  # OSC 52 was already sent; the helper is only a fallback

    def action_copy_or_quit(self):
        """ctrl+c copies a selection (as in a terminal); with nothing selected it quits."""
        if selected_text(self.screen):
            self.on_text_selected(None)
            self.screen.clear_selection()
        else:
            self.exit()

    def on_markdown_link_clicked(self, event: Markdown.LinkClicked):
        href = event.href
        if href.startswith("term:"):
            term = self.term_list[int(href[5:])]
            put(self.query_one("#status", Static), Text.assemble((f"{term}: ", TEXT), (self.terms[term], BODY)))
        else:
            self.action_open_link(href)

    # --- sending: off the screen's thread too, so the line is free again at once -----------------------------------
    async def send(self, text):
        try:
            proc = await asyncio.create_subprocess_exec(HC, "send", f"{self.issue}-coordinator", text,
                                                        stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.DEVNULL)
        except OSError:
            return False
        try:
            return await asyncio.wait_for(proc.wait(), HC_TIMEOUT) == 0
        except asyncio.TimeoutError:
            proc.kill()
            return False

    async def after_change(self):
        """A user action wrote state: re-read it all now (plan, stages, notes, bell), not on the next timer tick."""
        self.plan_stamp = self.poll_stamp = None
        await self.poll()
        self.start_team_poll()  # the coordinator just got a line: its row and the bell follow at once

    def record(self, name, row):
        with open(self.g / name, "a") as fh:
            fh.write(json.dumps(row) + "\n")

    def on_input_submitted(self, event: Input.Submitted):
        line = event.value.strip()
        event.input.value = ""
        if not line:
            return
        self.query_one(Say).remember(line)
        put(self.query_one("#status", Static), "⏳ Sending to the coordinator…")
        self.run_worker(self.submit(line), group="send")

    async def submit(self, line):
        async with self.sending:  # one at a time: each message gets its own number
            await self._submit(line)
        self.query_one(Say).focus()

    async def _submit(self, line):
        status = self.query_one("#status", Static)
        role = self.peek_role or self.smith_role
        if role:  # a team member's view is open: the line goes to that session, never into its prompt
            if self.peek_role and self.peek_prompt:
                put(status, f"✗ Not sent: the {role} waits at a prompt. Answer it with a button above, or open it in herdr.")
                return
            text = f"[from the user] ask Agent Smith: {line}" if self.smith_role else f"[from the user] {line}"
            ok = await asyncio.to_thread(hc_ok, "send", f"{self.issue}-{role}", text)
            put(status, (f"✓ Sent to the {role}" + (" for Agent Smith." if self.smith_role else ".")) if ok else
                f"✗ Not sent: the {role} is not running or herdr did not answer. Press ↑ to bring your line back.")
            return
        p = self.plan
        n = len(jsonl(self.g / "talk-sent.jsonl")) + 1  # the coordinator answers message n with a note marked re:n
        if p and not self.approval(p["version"]) and is_approval(line):
            disk = read_plan(self.g / "plan.md")
            if not disk or disk["version"] != p["version"]:  # changed under the user's eyes: never approve unseen text
                self.plan_stamp = None
                await self.poll()
                put(status, f"The plan just changed to version {disk and disk['version']}. Read it, then type yes again.")
                return
            msg = f"[from the user, message {n}] yes — approves plan version {p['version']}"
            if line.lower().strip(" .!") not in ("yes", "go"):
                msg += f' (their words: "{line}")'
            if not await self.send(msg):
                put(status, "✗ Not sent: the coordinator is not running or herdr did not answer. The plan is not agreed.")
                return
            self.record("plan-approvals.jsonl", {"version": p["version"], "at": now(), "text": line})
            self.record("talk-sent.jsonl", {"at": now(), "text": line})
            await self.after_change()
            put(status, f"✓ Plan version {p['version']} agreed and sent to the coordinator.")
            return
        ok = await self.send(f"[from the user, message {n}] {line}")
        if ok:
            self.record("talk-sent.jsonl", {"at": now(), "text": line})
            await self.after_change()
        put(status, "✓ Sent to the coordinator." if ok else
            f"✗ Not sent: the coordinator is not running or herdr did not answer. Your line is kept: press ↑ to bring it back.")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    Talk(sys.argv[1], sys.argv[2]).run()
