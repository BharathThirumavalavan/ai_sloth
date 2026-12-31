#!/usr/bin/env python3
import json
import os
import re
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path

from disk import now, save
import settings as SET
import ptyctl
import system

HC = os.environ.get("HC") or str(Path(__file__).resolve().parent / "hc")
HC_OWN = os.path.realpath(Path(__file__).resolve().parent / "hc")
RUNTIME_COPIES = Path(os.environ.get("XDG_DATA_HOME", Path.home() / ".local/share")) / "ai_sloth/runtime"


@lru_cache(maxsize=4)
def is_own_terminal_command(command: str) -> bool:
    path = Path(os.path.realpath(command))
    if str(path) == HC_OWN:
        return True
    try:
        parts = path.relative_to(RUNTIME_COPIES.resolve()).parts
    except (OSError, ValueError):
        return False
    return len(parts) == 4 and parts[1:] == ("skill", "scripts", "hc")


def hc_is_ours():
    return is_own_terminal_command(str(HC))


HC_TIMEOUT = float(os.environ.get("CLAUDE_GROUP_HC_TIMEOUT", "5"))

KINDS = {"info": ("ℹ️  Result", ""), "question": ("❓ Decision needed", "waiting for you"),
         "approve": ("✋ Waiting for your yes", "waiting for you")}
PROMPT = re.compile(r"^\W*❯\s*\d+\.\s+\S|\bDo you (want|trust)\b|\btrust\b.*\?|\b(Esc|Enter) to (cancel|confirm|exit)\b", re.I)
RULE = re.compile(r"^\s*─{10,}")
PANEL = re.compile(r"^\s*▔{10,}")
ANSI = re.compile(r"\x1b\[[0-9;?]*[A-Za-z]")
NOISE = re.compile(r"^\s*([─━│┌┐└┘├┤╭╮╰╯]|❯|⏵|\? for shortcuts)|ctx │|shift\+tab")
STATUS_WORDS = {"pass": "✅", "passed": "✅", "fail": "❌", "failed": "❌", "waiting": "⏳", "done": "✔️",
                "blocked": "⛔", "skipped": "➖", "running": "🔄"}
# "Done: …" and "Blocked: …" are lines the window labels itself (md.js)
STATUS_RE = re.compile(r"(^|\|\s*|^\s*[-*]\s+|:\s+)(?!(?:done|blocked):\s)(" + "|".join(STATUS_WORDS) + r")\b", re.I | re.M)


_bad = set()


def jsonl(path):
    try:
        lines = path.read_text(encoding="utf-8", errors="replace").splitlines()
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
                    with open(path.parent / "talk-errors.log", "a", encoding="utf-8", newline="\n") as fh:
                        fh.write(f"{now()} skipped {path.name} line {i}: {e}: {l[:200]}\n")
                except OSError:
                    pass
            continue
        rows.append(row)
    return rows


def load(path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


def save_json(path, data):
    save(path, json.dumps(data, indent=1) + "\n")


def session_dir(j):
    return (j.get("cwd") or {}).get("coordinator")


DELIVERIES = "deliveries.jsonl"


def files_stamp(g):
    out = [int(datetime.now().timestamp() // 20)]
    for f in (SET.CONFIG, g / f"{SET.task_id(g.name)}.json"):
        try:
            st = f.stat()
            out.append([st.st_mtime_ns, st.st_size])
        except OSError:
            out.append(None)
    for n in ("plan.md", "plan-approvals.jsonl", "decisions.md", "inbox.jsonl", "talk-sent.jsonl", "group.json", "reports",
              "cards", "card-answers.jsonl", "card-used.jsonl", "notepad.jsonl", "terms.jsonl", "permissions", "permission-answers.jsonl",
              "progress.jsonl", "window-events.jsonl", "steps.jsonl", DELIVERIES, "ai_sloth.db", "ai_sloth.db-wal"):
        try:
            st = (g / n).stat()
            out.append([st.st_mtime_ns, st.st_size])
        except OSError:
            out.append(None)
    return out


def record(g, name, row):
    with open(g / name, "a", encoding="utf-8", newline="\n") as fh:
        fh.write(json.dumps(row) + "\n")


def open_questions(notes, sent):
    asks = [n for n in notes if KINDS.get(n.get("kind"), ("", ""))[1]]
    events = sorted([(n["at"], 0, i + 1, str(n.get("from") or "").removeprefix("agent:")) for i, n in enumerate(asks)]
                    + [(s["at"], 1, str(s.get("text", "")), str(s.get("to") or "")) for s in sent])
    still = []
    for at, what, x, session in events:
        if what == 0:
            still.append((x, session, at))
            continue
        named = {int(q) for q in re.findall(r"\d+", (re.match(r"\s*(?:q\d+\b(?:\s*(?:,|&|and)\s*)?)+", x, re.I) or [""])[0])}
        # times are whole seconds: a message in the question's own second was sent before it
        oldest = next((q for q in still if q[1] == session and q[2] < at), None)
        still = [q for q in still if q[0] not in named] if named else [q for q in still if q is not oldest]
    return {q for q, *_ in still}


CODE_RE = re.compile(r"(```.*?(?:```|\Z)|`[^`\n]*`)", re.S)


def link_words(text: str, numbers: dict[str, int]) -> str:
    # Code and diagrams stay exactly as written: odd parts of the split are code.
    parts = CODE_RE.split(text)
    for word, number in numbers.items():
        pat = re.compile(rf"(?<![\w\[/-]){re.escape(word)}(?![\w\]-])", re.I)
        k = next((k for k in range(0, len(parts), 2) if pat.search(parts[k])), None)
        if k is not None:
            parts[k] = pat.sub(lambda m, number=number: f"[{m[0]}](term:{number})", parts[k], count=1)
    return "".join(parts)


def decorate(text, terms):
    parts = CODE_RE.split(text)
    for k in range(0, len(parts), 2):
        parts[k] = STATUS_RE.sub(lambda m: f"{m[1]}{STATUS_WORDS[m[2].lower()]} {m[2]}", parts[k])
    return link_words("".join(parts), {term: i for i, term in enumerate(sorted(terms, key=len, reverse=True))})


def screen_lines(raw):
    return [l.rstrip() for l in raw.splitlines() if l.strip() and not NOISE.search(l)]


def at_prompt(raw):
    lines = [l for l in raw.splitlines() if l.strip()]
    box = max((i for i, l in enumerate(lines) if i and l.lstrip().startswith("❯") and RULE.match(lines[i - 1])
               and not re.match(r"\W*❯\s*\d+\.", l)), default=None)
    tail = lines[box + 1:] if box is not None else lines[-15:]
    if box is not None and not any(l.lstrip().startswith("❯") for l in tail):
        return False
    return any(PROMPT.search(l) and not l.lstrip().startswith("●") for l in tail)


def input_box(lines: list[str]) -> int:
    return max((i for i, line in enumerate(lines) if i and line.lstrip().startswith("❯") and RULE.match(lines[i - 1])), default=-1)


def panel_open(raw: str) -> bool:
    lines = [line for line in raw.splitlines() if line.strip()]
    return max((i for i, line in enumerate(lines) if PANEL.match(line)), default=-1) > input_box(lines)


def left_in_box(raw: str, n: int | None = None) -> bool:
    lines = [line for line in raw.splitlines() if line.strip()]
    box = input_box(lines)
    typed = "\n".join(lines[box:]) if box >= 0 else ""
    return (f"[from the user, message {n}]" if n else "[from the user") in typed or "[Pasted text #" in typed


def hc_run(args):
    try:
        if hc_is_ours():
            return ptyctl.call(list(args), timeout=HC_TIMEOUT)[:2]
        r = subprocess.run([*system.terminal_command(), *args], capture_output=True, encoding="utf-8", errors="replace", timeout=HC_TIMEOUT)
    except (OSError, subprocess.TimeoutExpired):
        return None
    return r.returncode, r.stdout


def hc(*args):
    r = hc_run(args)
    return None if r is None else r[1] if r[0] == 0 else ""


def hc_ok(*args):
    r = hc_run(args)
    return r is not None and r[0] == 0


def live_terminals(issue):
    out = hc("ls", "--json", "--label", f"group={issue}")
    try:
        live = {t.get("name"): t.get("status") for t in json.loads(out or "{}").get("terminals", []) if t.get("state") in (None, "live")}
    except (ValueError, AttributeError):
        live = {}
    return out is not None, {name: s.get("state") if isinstance(s, dict) else s for name, s in live.items()}


def asks_on_screen(name):
    return at_prompt(hc("read", "--lines", "60", name) or "")


def team_snapshot(issue, roles):
    ok, live = live_terminals(issue)
    running = [r for r in roles if f"{issue}-{r}" in live]
    with ThreadPoolExecutor(max(3, len(running))) as ex:
        screens = dict(zip(running, ex.map(lambda r: hc("read", "--lines", "60", f"{issue}-{r}") or "", running)))
    team = {}
    for role in roles:
        if role not in screens:
            team[role] = ("stopped" if ok else "unknown", [])
            continue
        status = live[f"{issue}-{role}"]
        raw = "\n".join([l for l in screens[role].splitlines() if l.strip()][-60:])
        state = "waiting" if status == "blocked" or at_prompt(raw) else "working" if status == "working" else "idle"
        team[role] = (state, screen_lines(raw))
    return ok, team


HINT = re.compile(r"\b(Esc|Enter) to (cancel|confirm|exit)\b|\bto (navigate|select)\b", re.I)
KEY_HINT = re.compile(r"\b(Esc|Enter) to (cancel|confirm|exit)\b", re.I)
CURSOR = re.compile(r"^\s*❯\s+(\S.*?)\s*$")
OPTION = re.compile(r"^\s*(?:❯\s*)?(\d+)\.\s+(\S.*?)\s*$")
ABOVE = 12


def run_around(lines, at, fits):
    ok = lambda i: 0 <= i < len(lines) and lines[i].strip() and not HINT.search(lines[i]) and fits(lines[i])
    first = last = at
    while ok(first - 1):
        first -= 1
    while ok(last + 1):
        last += 1
    return first, last


def numbered_of(lines):
    at = next((i for i in range(len(lines) - 1, -1, -1) if re.match(r"^\s*❯\s*\d+\.\s+\S", lines[i])), None)
    if at is None:
        return None
    col = OPTION.match(lines[at]).start(1)
    indent = lambda l: len(l) - len(l.lstrip())
    first, last = run_around(lines, at, lambda l: (m := OPTION.match(l)) and m.start(1) == col or (not OPTION.match(l) and indent(l) > col))
    options = []
    for l in lines[first:last + 1]:
        if (m := OPTION.match(l)) and m.start(1) == col:
            options.append([m[1], m[2]])
        elif options:
            options[-1][1] += " " + l.strip()
    if [n for n, _ in options] != [str(i + 1) for i in range(len(options))]:
        return None
    above = [l.strip() for l in lines[max(0, first - ABOVE):first] if l.strip()]
    asks = [l for l in above if not l.startswith(("●", "⎿"))]
    question = next((l for l in reversed(asks) if l.endswith("?")), asks[-1] if asks else "It asks you to choose")
    return question, [tuple(o) for o in options], above + [l.rstrip() for l in lines[first:last + 1]], "\n".join(l for l in above if l != question)


def hinted_of(lines: list[str]) -> tuple[str, list[tuple[str, str]], dict[str, list[str]], list[str]] | None:
    shown = [line.strip() for line in lines[-ABOVE:] if line.strip()]
    does = {key.lower(): word.capitalize() for key, word in KEY_HINT.findall("\n".join(shown))}
    if not does:
        return None
    options = [(str(i), word) for i, word in enumerate(does.values(), 1)]
    question = "\n".join(line for line in shown if not KEY_HINT.search(line)) or "It waits for a key"
    return question, options, {n: [key] for (n, _), key in zip(options, does)}, shown


def menu_of(lines):
    at = next((i for i in range(len(lines) - 1, 0, -1)
               if CURSOR.match(lines[i]) and not OPTION.match(lines[i]) and not RULE.match(lines[i - 1])), None)
    if at is None:
        return None
    col = CURSOR.match(lines[at]).start(1)
    first, last = run_around(lines, at, lambda l: len(l) - len(l.lstrip()) == col and not l.lstrip().startswith("❯"))
    if last == first:
        return None
    rule = max((i for i in range(first) if RULE.match(lines[i])), default=max(0, first - ABOVE) - 1)
    above = [l.strip() for l in lines[rule + 1:first] if l.strip()]
    labels = [CURSOR.match(l)[1] if i == at else l.strip() for i, l in enumerate(lines[first:last + 1], first)]
    return ("\n".join(above) or "It asks you to choose", [(str(i + 1), label) for i, label in enumerate(labels)], at - first + 1,
            above + [l.rstrip() for l in lines[first:last + 1]])


def squeezed(lines):
    out = []
    for l in lines:
        bare = ANSI.sub("", l).strip()
        if bare.startswith("[hc] ") or (not bare and (not out or not ANSI.sub("", out[-1]).strip())):
            continue
        out.append(l)
    return out


def prompt_lines(raw):
    return squeezed([ANSI.sub("", l) for l in raw.rstrip().splitlines()])[-60:]


def epoch(at):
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


REPLY_LIMIT = float(os.environ.get("CLAUDE_GROUP_REPLY_LIMIT", "30"))


RECEIPT_LIMIT = 10


def receipt(n: int, sent_row: dict, deliveries: list[dict], answered: set) -> dict:
    if not sent_row.get("tracked"):
        return {}
    mine = [d for d in deliveries if d.get("n") == n]
    if n in answered or any(d.get("what") == "received" for d in mine):
        return {"received": True}
    typed_at = max([str(sent_row["at"]), *(str(d["at"]) for d in mine)])
    return {"received": False, "flag_at": utc(epoch(typed_at) + RECEIPT_LIMIT)}


OPENING = re.compile(r"^[\s*_#>]*(Understood|Now)[\s*_]*:", re.I)


def is_answer(row: dict) -> bool:
    text = str(row.get("text") or "")
    return row.get("kind") in KINDS and row.get("by") != "script" and bool(text.strip()) and (bool(row.get("ask")) or not OPENING.match(text))


def answered_numbers(notes: list, updates: list) -> set:
    return {n.get("re") for n in notes} | {int(m[1]) for u in updates if (m := re.fullmatch(r"u(\d+)", str(u.get("from_message"))))}


def replied(notes, sent, updates=()):
    answered = answered_numbers(notes, updates)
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
    notes, sent, updates = jsonl(g / "inbox.jsonl"), jsonl(g / "talk-sent.jsonl"), jsonl(g / "progress.jsonl")
    titles = {cid: vs[-1].get("title") for cid, vs in cards.versions(g).items()}
    done = replied(notes, sent, updates)
    out = [{"id": f"u{i}", "author": "user", "time": x["at"], "type": "normal", "reply_to": None, "is_replied": i in done,
            "text": str(x.get("text", ""))} for i, x in enumerate(sent, 1)]
    out += [{"id": f"n{k}", "author": x.get("from"), "time": x["at"], "type": "approval" if x.get("kind") in ("card", "approve") else "normal",
             "reply_to": f"u{x['re']}" if isinstance(x.get("re"), int) else None, "is_replied": None,
             "text": str(x.get("text") or f"Card {x.get('card')}: {titles.get(x.get('card')) or ''}"), **comment_fields(x)} for k, x in enumerate(notes, 1)]
    out += [{"id": f"p{k}", "author": x.get("agent"), "time": x["at"], "type": "normal", "reply_to": x["from_message"], "is_replied": None,
             "text": str(x.get("working_on", ""))} for k, x in enumerate(updates, 1) if x.get("from_message")]
    return sorted(out, key=lambda m: m["time"])


def chat_comments(note):
    listed = note.get("comments") if note.get("kind") == "comments" else None
    return [c for c in listed if isinstance(c, dict)] if isinstance(listed, list) else None


def comment_fields(note):
    found = chat_comments(note)
    return {"type": "comment", "comments": found} if found is not None else {}


def note_title(text, task):
    first, _, rest = str(text).strip().partition("\n")
    if first.startswith(("|", "```", "+++")):
        return "", str(text)
    t = re.sub(r"^#{1,6}\s+", "", first.strip()).replace("**", "").strip()
    if task and t.lower().startswith(task.lower() + ":"):
        t = t[len(task) + 1:].strip()
    return t[:1].upper() + t[1:], rest


def note_heading(note, task):
    title, body = note_title(note.get("text", ""), task)
    title = title or KINDS.get(note.get("kind"), (str(note.get("kind", "note")),))[0].split(" ", 1)[-1]
    return title, body


def opens_with_heading(text):
    first = str(text).strip().partition("\n")[0].strip()
    return bool(re.match(r"#{1,6}\s|\*\*[^*]+\*\*$|\||```|\+\+\+", first)) or not first


NO_CHOICES = {"type": "text", "choices": []}


def questions(note):
    ask = note.get("ask")
    ask = [{**ask, "answer": note.get("answer")}] if isinstance(ask, dict) else ask
    if isinstance(ask, list) and ask:
        return [{"question": str(a.get("question") or "").strip(), "why": str(a.get("why") or "").strip(), "changes": str(a.get("changes") or "").strip(),
                 "if_no_answer": str(a.get("if_no_answer") or a.get("default") or "").strip(), "answer": a.get("answer") or NO_CHOICES} for a in ask]
    question, why, changes, if_no_answer = text_question(note)
    return [{"question": question, "why": why, "changes": changes, "if_no_answer": if_no_answer, "answer": note.get("answer") or NO_CHOICES}]


def text_question(note):
    lines = str(note.get("text", "")).splitlines()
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


SLOW_GIT = {"status", "diff"}


def git_run(cwd, *args, timeout=None, env=None, program="git"):
    started = time.monotonic()
    timeout = timeout or (60 if SLOW_GIT & set(args[:2]) else 5)
    try:
        r = subprocess.run([program, "--no-optional-locks", "-C", str(cwd), *args], capture_output=True, encoding="utf-8",
                           errors="surrogateescape" if "-z" in args else "replace",
                           timeout=timeout, stdin=subprocess.DEVNULL, env={**os.environ, "GIT_TERMINAL_PROMPT": "0", **(env or {})})
    except OSError as e:
        return None, "", str(e)
    except subprocess.TimeoutExpired:
        return None, "", f"git did not finish in {timeout} seconds."
    try:
        import perf_log
        perf_log.git_run((time.monotonic() - started) * 1000)
    except ImportError:
        pass
    return r.returncode, r.stdout, r.stderr


def git(cwd, *args, ok=(0,)):
    if not cwd:
        return None
    program, env = system.git_reader()
    code, out, _ = git_run(cwd, *args, env=env, program=program)
    return out if code in ok else None


NOT_SEARCHED = {"credentials", "node_modules"}


def folders_in(folder):
    try:
        return [p for p in Path(folder).iterdir() if p.is_dir()]
    except OSError:
        return []


def repositories(folder, deep=False):
    if not folder or not Path(folder).is_dir():
        return []
    if (Path(folder) / ".git").exists():
        return [Path(folder)]
    found = [p for p in folders_in(folder) if (p / ".git").exists()]
    if deep:
        found += [q for p in folders_in(folder) if p not in found and not p.name.startswith(".") and p.name not in NOT_SEARCHED
                  for q in folders_in(p) if (q / ".git").exists()]
    return sorted(found)


CHANGE_LETTERS = ("M", "A", "D")


def file_diff(repo, path, letter):
    if letter not in CHANGE_LETTERS or Path(repo).resolve() not in (Path(repo) / path).resolve().parents:
        return ""
    out = git(repo, "diff", "HEAD", "--", path)
    if not out and letter == "A":
        out = git(repo, "diff", "--no-index", "--", "/dev/null", path, ok=(0, 1))
    return out or ""


def diff_lines(text):
    out, o, n = [], 0, 0
    for l in text.splitlines():
        if l.startswith("@@"):
            m = re.match(r"@@ -(\d+)(?:,\d+)? \+(\d+)", l)
            o, n = (int(m[1]), int(m[2])) if m else (0, 0)
            out.append((None, None, "@", l))
        elif out and not l.startswith("\\"):
            s, body = l[:1], l[1:]
            out.append((o if s != "+" else None, n if s != "-" else None, s if s in "+-" else " ", body))
            o, n = o + (s != "+"), n + (s != "-")
    return out


def side_by_side(lines):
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


def mirror_lines(raw):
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
