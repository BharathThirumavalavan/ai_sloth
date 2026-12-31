#!/usr/bin/env python3
HELP = """The desktop app's only door to a group: the group reader (group_read.py), asked for as JSON lines.

  bridge.py <issue> <group-folder>
  stdin   {"id": 1, "cmd": "state", "args": {...}}   one request per line
  stdout  {"id": 1, "result": {...}}                 one answer per line, in any order

Read only, except `send`, `answer`, the `files_*` writes, `replace`, the `scm_*` git actions and `publish_run`:
each runs only on the user's own action in the window.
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
import traceback
from collections import Counter
from collections.abc import Callable, Iterable
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlparse
from urllib.request import url2pathname

SKILL = Path(os.environ.get("CLAUDE_GROUP_SKILL") or Path(__file__).resolve().parent.parent / "skill")
sys.path.insert(0, str(SKILL / "scripts"))
import viz as VZ
import filetree as FT
import cards as C
import claude_folder
import claude_models
import terms as TM
import group_read as R
import activity as A
import task_docs as TD
import session_goal
import comments as RC
import ids
import task_pad as TP
import db as DB
import publish as PB
import session_terminal as ST
import scm as SCM
import skills as SK
import task_steps as TS
import rules as RU
import steps as S
import calls as CL
import chat_line
import lists as LS
import live_steps
import parked as PK
import progress_items as PI
import system
import yaana_link as BL
import work_mode as WM
from note_words import known_terms
from session_permissions import may_change_code
from task_record import TaskRecord

TERMS = known_terms()
TERM_LIST = sorted(TERMS, key=len, reverse=True)
SENDING = threading.Lock()
ERROR_LOCK = threading.Lock()
ERROR_LOG_MAX = 1024 * 1024


def log_error(source, detail):
    root = Path(os.environ.get("XDG_STATE_HOME") or Path.home() / ".local/state")
    try:
        target = root / "ai_sloth" / "errors.log"
        target.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        with ERROR_LOCK:
            if target.exists() and target.stat().st_size > ERROR_LOG_MAX:
                system.replace_file(target, target.with_name("errors.log.1"))
        with ERROR_LOCK, target.open("a", encoding="utf-8", newline="\n") as log:
            log.write(f"{datetime.now(timezone.utc).isoformat()} [bridge:{source}] {detail.rstrip()}\n")
    except OSError:
        pass


def slashed(path: object) -> object:
    return system.shell_path(path) if path else path


def is_sloth(j):
    return j.get("front") == "ai_sloth"


def helpers_of(j, ended=False):
    return [n for n, a in (j.get("agents") or {}).items() if isinstance(a, dict) and a.get("helper") and (ended or not a.get("ended"))]


CARD_KEYS = ("id", "version", "hash", "kind", "title", "why", "scope", "what_will_happen", "what_else_changes",
             "after_approve_you_will_be_asked", "exact", "state", "answered_at", "said", "newest", "invalid", "at", "auto", "by",
             "needs", "on", "steps_done", "commits_made", "answers")


def cards_of(g):
    return [{k: c.get(k) for k in CARD_KEYS} for c in C.listing(g)]


def pad(g, who, *args):
    try:
        return True, TP.change(g, who, list(args))
    except ValueError as e:
        return False, f"error: {e}"


def pad_entries(g):
    return [{k: r.get(k) for k in ("id", "at", "by", "title", "text", "source", "files", "edited")} for r in TP.entries(g)]


REJECTED, LEFT_OUT = "rejected — the user will not answer this question", "no answer"
GONE = "That document is gone already."


def pad_said(ok, out, done):
    return {"ok": ok, "status": done if ok else GONE if "there is no task document" in out else out}


def link_terms(text, terms, index, words):
    text = R.decorate(text, {})
    for name in sorted(terms, key=len, reverse=True):
        if name.lower() not in index:
            index[name.lower()] = len(words)
            words.append([name, terms[name]])
        text = R.link_words(text, {name: index[name.lower()]})
    return text


def team_words(text, own):
    return R.decorate(text, TERMS)


def activity_item(row):
    return {"type": "activity", "at": row["at"], "id": row["id"], "kind": row["kind"], "from": row.get("session"), "line": DB.chat_line(row),
            "opens": None if row["kind"] == "permission" else f"activity:{row['id']}", "points_to": row["points_to"]}


def is_allowed_call(item):
    return item["type"] == "activity" and item["kind"] == "permission" and not item["line"].endswith(": Denied")


def with_steps(items, shown):
    return live_steps.place([i for i in items if not (is_allowed_call(i) and any(live_steps.covers(x, i) for x in shown))], shown)


def fold_calls(items):
    out, last = [], {}
    for item in items:
        chat = item.get("to") if item["type"] in ("you", "comment") else item.get("from")
        if is_allowed_call(item):
            if last.get(chat, {}).get("type") == "calls":
                last[chat]["calls"].append(item)
                continue
            item = {"type": "calls", "at": item["at"], "id": item["id"], "from": chat, "calls": [item]}
        out.append(item)
        last[chat] = item
    return [item["calls"][0] if item["type"] == "calls" and len(item["calls"]) == 1 else item for item in out]


def named_question(text, asks):
    m = re.match(r"Q(\d+):\s*", text)
    return (int(m[1]), text[m.end():]) if m and 0 < int(m[1]) <= len(asks) else (0, text)


def answers_in(text, asks):
    q, said = named_question(text, asks)
    if not q:
        return None
    rows = [row["question"] for row in R.questions(asks[q - 1])]
    if said.startswith(REJECTED):
        return [{"question": row, "answer": None} for row in rows]
    # shortcut: an answer that itself holds a line starting with the next number is split there, store answers apart if it matters
    parts = re.fullmatch("\n".join(rf"{i}\. (.*?)" for i in range(1, len(rows) + 1)), said, re.S) if len(rows) > 1 else None
    if len(rows) > 1 and not parts:
        return None
    return [{"question": row, "answer": None if a == LEFT_OUT else a} for row, a in zip(rows, parts.groups() if parts else [said])]


def chat_items(notes, sent, asks, task, decorate, perms=(), now=None, updates=(), activity=(), deliveries=(), steps=()):
    items, last_line = [], None
    named = {named_question(str(s.get("text", "")), asks)[0] for s in sent}
    answered = R.answered_numbers(notes, updates)
    waits = {id(sent[u["n"] - 1]): u for u in R.unanswered(notes, sent, now, updates=updates)} if now else {}
    for what, x, msg in sorted([("note", n, f"n{k}") for k, n in enumerate(notes, 1)] + [("you", s, f"u{i}") for i, s in enumerate(sent, 1)]
                               + [("status", u, f"p{k}") for k, u in enumerate(updates, 1) if u.get("from_message")]
                               + [("activity", r, None) for r in activity if not str(r["points_to"]).startswith("msg:")]
                               + [("permission", p, None) for p in perms if p["state"] not in ("allowed", "denied")], key=lambda t: t[1]["at"]):
        if what in ("permission", "activity"):
            items.append({"type": "permission", "at": x["at"], "id": x["id"], "from": x.get("role")} if what == "permission" else activity_item(x))
            continue
        if what == "status":
            items.append({"type": "status", "at": x["at"], "msg": msg, "author": x.get("agent"), "from": x.get("agent"), "text": str(x.get("working_on", "")), "reply_to": x["from_message"]})
            continue
        if what == "you":
            last_line = str(x.get("text", ""))
            items.append({"type": "you", "at": x["at"], "msg": msg, "text": last_line, "files": x.get("files") or [], "to": x.get("to"), "answers": answers_in(last_line, asks), "answers_q": named_question(last_line, asks)[0],
                          **({"words": x["words"]} if x.get("words") else {}), **R.receipt(int(msg[1:]), x, deliveries, answered)})
            if u := waits.get(id(x)):
                items[-1].update(unanswered=True, waited=u["waited"], late_at=R.utc(R.epoch(now) - u["waited"] + R.REPLY_LIMIT))
            continue
        if (found := R.chat_comments(x)) is not None:
            items.append({"type": "comment", "at": x["at"], "msg": msg, "from": x.get("from"), "to": x.get("to"), "comments": found})
            continue
        if x.get("kind") == "card":
            items.append({"type": "card", "at": x["at"], "msg": msg, "from": x.get("from"), "card": x.get("card"), "version": x.get("version")})
            continue
        if x.get("kind") == "handoff":
            items.append({"type": "handoff", "at": x["at"], "msg": msg, "from": x.get("from"), "file": slashed(x.get("file")), "doc": x.get("doc"), "label": x.get("label")})
            continue
        q, item = next((i + 1 for i, a in enumerate(asks) if a is x), 0), chat_line.note_item(x, msg, task, decorate)
        items.append({**item, "q": q, **({"questions": [r["question"] for r in R.questions(x)]} if q and q not in named else {}), "heading": bool(q) or item["heading"], "asked": x["asked"] if x.get("asked") and x["asked"] != last_line else None,
                      "picture": x["picture"] if isinstance(x.get("picture"), dict) and not VZ.check(x["picture"]) else None})
        last_line = None
    return fold_calls(with_steps(items, live_steps.lists(steps, notes)))


def waiting_questions(notes, sent, asks):
    pinned = {}
    for q in sorted(R.open_questions(notes, sent)):
        note = asks[q - 1]
        rows = R.questions(note)
        pinned[q] = {"question": question_title(note, rows), "questions": rows, "at": note.get("at", ""), "on_card": bool(note.get("ask")), "from": note.get("from")}
    return pinned


def question_title(note, rows):
    if len(rows) > 1:
        return f"{len(rows)} questions: {rows[0]['question']}"
    return rows[0]["question"] or R.note_title(note.get("text", ""), None)[0] or "A question waits for you"


def state(issue, g, since=None):
    j = R.load(g / "group.json", {})
    now_stamp = json.dumps(R.files_stamp(g))
    if since == now_stamp:
        return {"same": True}
    task = j.get("task_title")
    notes, sent = R.jsonl(g / "inbox.jsonl"), R.jsonl(g / "talk-sent.jsonl")
    asks = [n for n in notes if R.KINDS.get(n.get("kind"), ("", ""))[1]]
    sloth = is_sloth(j)
    index, words = {}, []
    mine = {r["term"]: r["meaning"] for r in TM.store(g).values() if r.get("meaning") and r.get("status") != "dropped"} if sloth else {}

    def task_words(text, own):
        return link_terms(text, {**own, **{t: m for t, m in mine.items() if t in own or TM.W.used(t, text) >= 0}}, index, words)
    decorate = task_words if sloth else team_words
    perms = C.permission_cards(g) if sloth else []
    lines = DB.list_activity(g) if sloth and (g / "ai_sloth.db").exists() else []
    items = chat_items(notes, sent, asks, task, decorate, perms, datetime.now(timezone.utc) if sloth else None, R.jsonl(g / "progress.jsonl"), lines, R.jsonl(g / R.DELIVERIES), R.jsonl(g / live_steps.FILE))
    pinned = waiting_questions(notes, sent, asks)
    brand, name = next(((b, issue[len(p):]) for p, b in (("sloth-", "ai_sloth"), ("ai-plier-", "ai-plier")) if issue.startswith(p)),
                       ("claude-group", issue))
    cwds = j.get("cwd") or {}
    name = j.get("name") or name
    shown = R.SET.for_task(g)
    return {"stamp": now_stamp, "brand": brand, "name": name, "issue": issue, "task": task,
            "cwd": slashed(cwds.get("coordinator")), "one_time": bool(j.get("one_time")), "draft": bool(j.get("draft")),
            "preset": shown["preset"], "permissions": shown["permissions"], "settings_problem": shown["problem"],
            "items": items, "waiting": sorted(pinned), "asks": pinned, "terms": words if sloth else [[t, TERMS[t]] for t in TERM_LIST],
            "words": [{k: r.get(k) for k in ("term", "meaning", "status", "source")} for r in TM.store(g).values() if r.get("status") != "dropped"] if sloth else [],
            "sloth": sloth, "cards": cards_of(g) if sloth else [], "perms": perms, "pad": pad_entries(g),
            "files_shown": [{**e, "path": slashed(e.get("path"))} for e in R.jsonl(g / "window-events.jsonl") if e.get("kind") == "show_file"]}


MODELS = {}


def model_of(issue, j, role):
    m = (j.get("models") or {}).get(role) or (j.get("agents") or {}).get(role) or {}
    if m.get("model") and m.get("effort"):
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


USAGE = re.compile(r"(session\s+\d+%\s+resets\s+[^│|\n]+?)\s*[│|]\s*(weekly\s+\d+%\s+resets\s+[^│|\n]+)")


def usage_of(issue: str, live: list) -> str | None:
    for name in live:
        m = USAGE.search(R.ANSI.sub("", R.hc("read", f"{issue}-{name}") or ""))
        if m:
            return f"{m[1].strip()} │ {m[2].strip()}"
    return None


def team(issue, g, cached_git=False):
    started = time.perf_counter()
    j = R.load(g / "group.json", {})
    agents, names = j.get("agents") or {}, helpers_of(j)
    ok, hsnap = R.team_snapshot(issue, names)
    facts = session_facts(g, j, names, hsnap, R.jsonl(g / "inbox.jsonl")) if names else {}
    icons = S.icons() if names else {}
    chats = [{"name": n, "label": agents[n].get("label") or "Chat", "type": agents[n].get("step"), "icon": icons[agents[n].get("step")], "state": hsnap[n][0], "ending": bool(agents[n].get("ending")),
              "handoff": slashed(agents[n].get("handoff")), "model": model_of(issue, j, n), "group": facts[n]["group"], "behind": facts[n]["behind"], "checks": facts[n]["checks"],
              "handed": bool(facts[n]["handoff"]), "changes_code": changes_code(issue, g, n), "goal_card": goal_card(g, n, agents[n]) if is_sloth(j) else None} for n in names]
    usage = usage_of(issue, [n for n in names if hsnap[n][0] not in ("stopped", "unknown")])
    changes = None
    repos = R.repositories((j.get("cwd") or {}).get("coordinator"))
    if repos:
        changes = []
        for repo in repos:
            current = SCM.changes_from_status(SCM.status_raw(repo, refresh=not cached_git))
            files = SCM.team_changes(repo, current)
            if files is not None:
                changes.append((slashed(repo), files))
    tree = None if changes is None else R.tree_rows([(r, f) for r, f in changes if f])
    try:
        import perf_log
        perf_log.record("tree_refresh_ms", round((time.perf_counter() - started) * 1000, 2))
    except ImportError:
        pass
    names = {n: agents[n].get("label") or "Chat" for n in helpers_of(j, ended=True)}
    return {"ok": ok, "chats": chats, "names": names, "changes": tree, "usage": usage}


def running(issue, role):
    return f"{issue}-{role}" in R.live_terminals(issue)[1]


def prompt_in(raw: str) -> dict | None:
    if not R.at_prompt(raw):
        return None
    lines = R.prompt_lines(raw)
    if p := R.numbered_of(lines):
        question, options, block, about = p
        found = {"question": question, "about": about, "options": options, "keys": {n: [n] for n, _ in options}}
    elif m := R.menu_of(lines):
        question, options, cursor, block = m
        found = {"question": question, "options": options, "menu": True,
                 "keys": {n: ["down" if int(n) > cursor else "up"] * abs(int(n) - cursor) + ["enter"] for n, _ in options}}
    elif k := R.hinted_of(lines):
        question, options, keys, block = k
        found = {"question": question, "options": options, "menu": True, "keys": keys}
    else:
        return None
    return {"id": hashlib.sha1("\n".join(block).encode()).hexdigest()[:16], **found}


def prompt_on(issue, role):
    raw = (R.hc("read", "--lines", "300", f"{issue}-{role}") or "") if running(issue, role) else ""
    return raw, prompt_in(raw)


def peek(issue, g, role):
    raw, p = prompt_on(issue, role)
    lines = R.squeezed(R.mirror_lines(raw))
    while lines and not R.ANSI.sub("", lines[0]).strip():
        lines.pop(0)
    return {"lines": lines, "prompt": p and {k: p[k] for k in p if k != "keys"}}


def repos_of(g):
    return [slashed(r) for r in R.repositories(task_folder(g), deep=True)]


def scm(issue, g, refresh=True):
    repos = repos_of(g)
    if refresh:
        for repo in repos:
            SCM.invalidate(repo)
    with ThreadPoolExecutor(max(1, len(repos))) as pool:
        views = list(pool.map(SCM.view, repos))
    if repos and all(v.get("error") for v in views):
        return {"error": " ".join(v["error"] for v in views)}
    return {"repos": views, "touched": SCM.last_touched(views)}


def task_folders(g):
    found = set()
    for d in [g, *g.parent.glob("sloth-*")]:
        j = R.load(d / "group.json", {})
        if isinstance(j, dict) and (d == g or j.get("front") == "ai_sloth"):
            found |= {Path(c).resolve() for c in (j.get("cwd") or {}).values() if c}
    return found


def scm_worktree_remove(issue, g, repo, path, force=False):
    gone = Path(str(path)).resolve()
    if any(gone == f or gone in f.parents for f in task_folders(g)):
        return {"ok": False, "status": f"Not deleted: an ai_sloth task works in {path}."}
    return SCM.worktree_remove(repo, path, force)


def blob(repo, spec):
    try:
        r = subprocess.run(["git", "--no-optional-locks", "-C", repo, "cat-file", "blob", spec], capture_output=True, timeout=60)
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
    return codecs.getincrementaldecoder("utf-8")("replace").decode((data or b"")[:FT.LIMIT], final=len(data or b"") <= FT.LIMIT)


DIFF_LETTER = {"M": "M", "A": "A", "D": "D", "R": "M", "U": "A", "C": "M"}


Sides = tuple[str | None, bytes | None, bytes | None]


def working_sides(repo: str, path: str) -> Sides:
    before, after = blob(repo, f":{path}"), disk(repo, path)
    if before is None and (ours := blob(repo, f":2:{path}")) is not None:
        return R.git(repo, SCM.LITERAL, "diff", "HEAD", "--", path), ours, after
    if before is None:
        return R.git(repo, "diff", "--no-index", "--", "/dev/null", path, ok=(0, 1)), before, after
    return R.git(repo, SCM.LITERAL, "diff", "--", path), before, after


def stage_sides(repo: str, path: str, side: str, stage: str, found: tuple | None) -> Sides:
    if found:
        text = R.git(repo, SCM.LITERAL, "diff", "-M", found[1], found[0], "--", side, path)
        return text, blob(repo, f"{found[1]}:{side}"), blob(repo, f"{found[0]}:{path}")
    if stage == "staged":
        text = R.git(repo, SCM.LITERAL, "diff", "--cached", "-M", "--", side, path)
        return text, blob(repo, f"HEAD:{side}"), blob(repo, f":{path}")
    return working_sides(repo, path)


def hidden_from_diff(repo: str, *paths: str) -> dict | None:
    try:
        for p in paths:
            FT.locate(repo, p)
    except ValueError as e:
        return {"error": str(e)}
    return None


def diff(issue, g, repo, path, letter="M", stage=None, commit=None, old: str | None = None, parent: str | None = None):
    if repo not in repos_of(g) and str(Path(repo).resolve()) not in C.folders(g):
        return {"error": "not one of this group's repositories"}
    if letter not in DIFF_LETTER:
        return {"error": "not a kind of change this window knows"}
    if stage not in (None, "staged", "changes") or not (old is None or isinstance(old, str)):
        return {"error": "not a part of the Source Control view this window knows"}
    if refused := hidden_from_diff(repo, path, old or path):
        return refused
    found = None
    if commit is not None and not (found := SCM.commit_of(repo, commit) if parent is None else SCM.tree_on(repo, commit, parent)):
        return {"error": "not a commit of this repository"}
    if found or stage:
        text, before, after = stage_sides(repo, path, old or path, stage, found)
    else:
        text, before, after = R.file_diff(repo, path, DIFF_LETTER[letter]), blob(repo, f"HEAD:{path}"), disk(repo, path)
    rows = R.diff_lines(text or "")
    add, rem = sum(r[2] == "+" for r in rows), sum(r[2] == "-" for r in rows)
    rows = rows[1:] if rows and rows[0][2] == "@" else rows
    left, right = R.side_by_side(rows)
    binary = any(b"\0" in d[:FT.LIMIT] for d in (before, after) if d)
    return {"one": [(o if s != "+" else n, s, t, o if s == "-" else n) for o, n, s, t in rows], "left": left, "right": right, "add": add, "rem": rem,
            "before": "" if binary else as_text(before), "after": "" if binary else as_text(after), "binary": binary}


def attached(files):
    parts = []
    for f in files or []:
        frames = f.get("frames") or []
        parts.append(f"{f.get('kind', 'file')} {f['path']}"
                     + (f" (still frames from it, in order: {', '.join(frames)})" if frames else ""))
    return f"\n[attached by the user, open each with the Read tool: {'; '.join(parts)}]" if parts else ""


def saved_words(g: Path, line: str) -> list[dict]:
    return [w for w in DB.list_words(g) if TM.W.used(w["word"], line) >= 0][:6] if CL.has_words(g) else []


SEND_LIMIT = 120
NO_ANSWER = 124
FIRST_SCREEN_LIMIT = 4


def first_screen(issue: str, name: str) -> str:
    # Words typed before a new session has drawn anything are lost when its first screen is a question.
    wait = ["--drawn", str(FIRST_SCREEN_LIMIT)] if R.hc_is_ours() else []
    return R.hc("read", *wait, "--lines", "300", f"{issue}-{name}") or ""


def to_session(issue: str, g: Path, name: str, line: str, again: int = 0) -> tuple[int, str]:
    screen = first_screen(issue, name)
    if prompt_in(screen):
        return 1, f"{chat_label(g, name)} is waiting for an answer. Answer its question in the chat first, then send this again"
    if R.panel_open(screen):
        return 1, f"{chat_label(g, name)} has a panel open in its terminal. Close it there first (Esc), then send this again"
    try:
        only_enter = again and R.left_in_box(screen, again)
        sent = ST.tell_terminal(*(("keys", f"{issue}-{name}", "enter") if only_enter else ("send", f"{issue}-{name}", line)), seconds=SEND_LIMIT)
    except TimeoutError:
        return NO_ANSWER, (f"No answer from the session in {SEND_LIMIT} seconds. Your message may have arrived: "
                           "look at the session before you send it again.")
    return (0, "") if sent else (1, f"{chat_label(g, name)} is not running")


def ask_helper(issue: str, g: Path, name: str, line: str, files: list | None, length: str | None = None) -> dict:
    found = saved_words(g, line)
    row = {"text": line, "to": name, "tracked": True, **({"files": files} if files else {}), **({"length": length} if length else {}),
           **({"words": [w["word"] for w in found]} if found else {})}
    with SENDING:
        n = len(R.jsonl(g / "talk-sent.jsonl")) + 1
        code, why = to_session(issue, g, name, typed_message(g, n, row, found))
        if code:
            return not_sent(code, why)
        R.record(g, "talk-sent.jsonl", {"at": R.now(), **row})
    return {"ok": True, "status": "Sent."}


def typed_message(g: Path, n: int, row: dict, words: list) -> str:
    meanings = "".join(f"\nWord: {w['word']} means {w['meaning']}" for w in words)
    return (f"[from the user, message {n}] {row['text']}" + (f"\n[words from ai_sloth]{meanings}" if meanings else "") + attached(row.get("files"))
            + (f"\n{WM.message_line(g)}" if is_sloth(R.load(g / "group.json", {})) else "")
            + (f"\nReply length: {row['length']}" if row.get("length") else ""))


def not_sent(code: int, why: str) -> dict:
    return {"ok": False, "status": why if code == NO_ANSWER else f"Not sent to the chat: {why}"}


def send_again(issue: str, g: Path, n: int) -> dict:
    with SENDING:
        sent, answered = R.jsonl(g / "talk-sent.jsonl"), R.answered_numbers(R.jsonl(g / "inbox.jsonl"), R.jsonl(g / "progress.jsonl"))
        row = sent[n - 1] if isinstance(n, int) and 0 < n <= len(sent) else {}
        if not row.get("tracked"):
            return {"ok": False, "status": "Not sent again: there is no such message to send again."}
        if R.receipt(n, row, R.jsonl(g / R.DELIVERIES), answered)["received"]:
            return {"ok": False, "status": "Not sent again: the session has this message already."}
        if row["to"] not in helpers_of(R.load(g / "group.json", {})):
            return {"ok": False, "status": NO_CHAT}
        found = [w for w in saved_words(g, row["text"]) if w["word"] in row.get("words", [])]
        code, why = to_session(issue, g, row["to"], typed_message(g, n, row, found), again=n)
        if code:
            return not_sent(code, why)
        R.record(g, R.DELIVERIES, {"at": R.now(), "n": n, "to": row["to"], "what": "typed again"})
    return {"ok": True, "status": "Sent again."}


def task_file(g: Path, path) -> Path | None:
    f = Path(g, str(path or "")).resolve()
    work = task_folder(g)
    inside = [Path(g).resolve(), *([Path(work).resolve()] if work else [])]
    return f if path and f.is_file() and any(f.is_relative_to(d) for d in inside) else None


def models(issue, g, refresh=False):
    return claude_models.refresh(claude_folder.folder_of(R.load(g / "group.json", {}))) if refresh else claude_models.kept()


def helper_new(issue, g, model, effort="medium", type=None, after=None, code=None, label=None, goal=None):
    label = label.strip() if isinstance(label, str) else ""
    goal = " ".join(goal.split()) if isinstance(goal, str) else ""
    if len(label) > 40 or "\n" in label or "\r" in label:
        return {"ok": False, "status": "Not started: a session's name is up to 40 characters on one line."}
    if len(goal) > 300 or (goal and not type):
        return {"ok": False, "status": "Not started: a goal is one line of 300 characters at most, for a session with a type."}
    if code not in (None, "on", "off") or (code and not type):
        return {"ok": False, "status": "Not started: may change code is on or off, and only for a session with a type."}
    if not claude_models.is_model(model):
        return {"ok": False, "status": "Not started: that is no Claude model."}
    if effort not in ("low", "medium", "high", "xhigh", "max"):
        return {"ok": False, "status": "Not started: the effort is low, medium, high, xhigh or max."}
    if type is not None and not re.fullmatch(r"[a-z][a-z-]*", str(type)):
        return {"ok": False, "status": "Not started: the session type is a step id, such as plan."}
    start = task_file(g, after) if after else None
    if after and not (type and start):
        return {"ok": False, "status": "Not started: a session starts from a file of this task, and only with a type."}
    rest = [type, str(start) if start else "", code or "", goal]
    while rest and not rest[-1]:
        rest.pop()
    rc, out, err = CL.group_sh(issue, g, ["helper", "new", model, effort, *rest])
    if rc:
        return {"ok": False, "status": f"The chat did not start: {CL.last_line(err, out)}", "signed_out": claude_folder.SIGNED_OUT in err,
                "untrusted": err.partition(claude_folder.UNTRUSTED)[2].strip()}
    name = out.strip().splitlines()[-1]
    if label:
        CL.group_sh(issue, g, ["helper", "label", name, label])
    RC.indexed(g, lambda c: ids.chat_opened(c, name, chat_label(g, name)))
    lost = ". ".join(line for line in err.splitlines() if "not saved in Secrets" in line)
    return {"ok": True, "name": name, **({"status": lost} if lost else {})}


def session_name(issue, g, type):
    if not re.fullmatch(r"[a-z][a-z-]*", str(type)):
        return {"ok": False, "status": "A session type is a step id, such as plan."}
    rc, out, err = CL.group_sh(issue, g, ["helper", "name", type])
    return {"ok": False, "status": CL.last_line(err, out)} if rc else {"ok": True, "name": out.strip()}


def chat_label(g: Path, name: str) -> str:
    return ((R.load(g / "group.json", {}).get("agents") or {}).get(name) or {}).get("label") or name


def helper_end(issue, g, name, handoff=False):
    if name not in helpers_of(R.load(g / "group.json", {})):
        return {"ok": False, "status": "This task has no chat of that name."}
    code, out, err = CL.group_sh(issue, g, ["helper", "end", name, *(["--handoff"] if handoff else [])])
    if not code:
        RC.indexed(g, lambda c: ids.closed(c, "chat", ids.chat(c, name), ids.USER))
    return {"ok": not code, "status": CL.last_line(err, out) if code else "The chat writes its handoff, then ends." if handoff else "The chat ended."}


def goal_file(g: Path, name: str, kind: str = "") -> Path:
    return session_goal.goal_path(g, name) if not kind else g / "notes" / f"goal-{kind}-{name}.md"


def goal_of(g: Path, name: str) -> dict | None:
    return session_goal.parse(goal_file(g, name))


def goal_card(g: Path, name: str, agent: dict) -> dict | None:
    if (S.load()[0].get(agent.get("step")) or {}).get("opens_with"):
        return None
    if goal_file(g, name).exists() or goal_file(g, name, "skipped").exists():
        return None
    if proposed := session_goal.parse(goal_file(g, name, "proposed")):
        return {**proposed, "checks": [c["text"] for c in proposed["checks"]], "not_touching": proposed["not_touching"] or ""}
    return None if agent.get("after") or agent.get("goal") else {"by_end": "", "checks": [], "not_touching": ""}


def goal_text(by_end: str, checks: list, not_touching: str, was: dict | None) -> str:
    kept = {c["text"]: c for c in (was or {}).get("checks") or []}
    lines = [f"**By the end:** {by_end}"] + (["**How we'll know:**"] if checks else [])
    for c in checks:
        old = kept.get(c) or {}
        lines += [f"- [{'x' if old.get('done') else ' '}] {c}"] + ([f"  Proof: {old['proof']}"] if old.get("proof") else [])
    return "\n".join(lines + ([f"**Not touching:** {not_touching}"] if not_touching else [])) + "\n"


def goal_send(issue: str, g: Path, name: str, by_end: str = "", checks: str = "", not_touching: str = "") -> dict:
    if name not in helpers_of(R.load(g / "group.json", {})):
        return {"ok": False, "status": NO_CHAT}
    by_end, not_touching = " ".join(str(by_end or "").split()), " ".join(str(not_touching or "").split())
    checks = [" ".join(c.split()) for c in str(checks or "").splitlines() if c.strip()]
    if not by_end:
        return {"ok": False, "status": "Not sent: write what must work by the end."}
    with session_goal.locked(g):
        was = goal_of(g, name)
        TD.goal(g, name, goal_text(by_end, checks, not_touching, was))
    goal_file(g, name, "proposed").unlink(missing_ok=True)
    said = "\n".join([f"By the end: {by_end}"] + (["How we'll know:", *(f"- {c}" for c in checks)] if checks else [])
                     + ([f"Not touching: {not_touching}"] if not_touching else []))
    head = "I changed this session's goal" if was else "My goal for this session"
    return send(issue, g, f"{head} (saved as docs/goals/{name}.md):\n{said}", role=name)


def goal_skip(issue: str, g: Path, name: str) -> dict:
    told = send(issue, g, "I skipped the Goal card: write this session's goal from my first message and save it (see Your goal first).", role=name)
    if told.get("ok"):
        f = goal_file(g, name, "skipped")
        f.parent.mkdir(parents=True, exist_ok=True)
        f.touch()
    return told


def session_facts(g: Path, j: dict, names: list, snap: dict, inbox: list) -> dict:
    agents = j.get("agents") or {}
    handed = {x.get("from"): x.get("doc") for x in inbox if x.get("kind") == "handoff"}
    taken = {Path(a["after"]).resolve() for a in agents.values() if isinstance(a, dict) and a.get("after")}
    running = {r.get("parent") for r in A.board(g) if r.get("state") == "working"}
    out = {}
    for n in names:
        ended = bool(agents[n].get("ended"))
        goal, state = goal_of(g, n), "ended" if ended else snap[n][0]
        checks = (goal or {}).get("checks") or []
        done = bool(checks) and all(c["done"] for c in checks)
        sent = Path(agents[n].get("handoff") or "/").resolve() in taken
        behind = state == "idle" and n in running
        group = ("done" if ended else "working" if state == "working" or behind else "needs_you" if state == "waiting" else "done" if done and sent
                 else "review" if n in handed or done else "needs_you")
        out[n] = {"state": state, "goal": goal, "handoff": handed.get(n), "group": group, "behind": behind, "checks": [sum(c["done"] for c in checks), len(checks)]}
    return out


def sessions(issue: str, g: Path) -> dict:
    j = R.load(g / "group.json", {})
    agents, names = j.get("agents") or {}, helpers_of(j, ended=True)
    snap = R.team_snapshot(issue, names)[1] if names else {}
    inbox = R.jsonl(g / "inbox.jsonl")
    doing = {x["from"]: x["doing"] for x in live_steps.lists(R.jsonl(g / live_steps.FILE), inbox) if x["live"] and x["from"] in snap and snap[x["from"]][0] == "working"}
    said = {x["from"]: R.note_title(x["text"], j.get("task_title"))[0] for x in inbox if x.get("from") in names and x.get("text") and x.get("kind") != "handoff"}
    facts = session_facts(g, j, names, snap, inbox)
    saved = {n: agents[n].get("model") and f"{agents[n]['model']} · {agents[n].get('effort')}" for n in names}
    decided = Counter(d["by"] for d in LS.decisions_list(issue, g)["decisions"])
    parked = Counter(p["by"] for p in PK.undecided(g))
    label, icons = {n: agents[n].get("label") or "Chat" for n in names}, S.icons()
    return {"ok": True,
            "sessions": [{"name": n, "label": label[n], "step": agents[n].get("step"), "icon": icons[agents[n].get("step")], "model": model_of(issue, j, n) or saved[n], **facts[n],
                          "now": doing.get(n) or said.get(n) or "", "decisions": decided[f"agent:{n}"], "parked": parked[label[n]]} for n in names]}


def agents_board(issue: str, g: Path, role: str) -> dict:
    return {"ok": True, "agents": [r for r in A.board(g) if r.get("parent") == role]}


def progress_answer(issue, g, id, answer):
    x, answer = PI.assumed_item(g, str(id or "")), " ".join(str(answer or "").split())
    to = chat_to(g, PI.writer(x)) if x else None
    if not answer or not to:
        return {"ok": False, "status": "Not sent: write an answer to an assumed item of a running session."}
    PI.keep_answer(g, x["id"], answer, True)
    with SENDING:
        code, why = to_session(issue, g, to, f"[from the user, assumption] {PI.answer_text(x, answer)}")
    if code and code != NO_ANSWER:
        return {"ok": True, "status": f"{chat_label(g, to)} gets your answer at its next message: {why}"}
    PI.keep_answer(g, x["id"], answer, False)
    return {"ok": True, "status": why or f"Sent to {chat_label(g, to)}."}


def helper_handoff(issue, g, name):
    if name not in helpers_of(R.load(g / "group.json", {})):
        return {"ok": False, "status": "This task has no chat of that name."}
    code, out, err = CL.group_sh(issue, g, ["helper", "handoff", name])
    return {"ok": not code, "status": CL.last_line(err, out) if code else f"{chat_label(g, name)} writes its handoff; its card shows here when it is ready."}


def handoff_give(issue, g, name, file):
    f = task_file(g, file)
    if name not in helpers_of(R.load(g / "group.json", {})) or not f:
        return {"ok": False, "status": "Not sent: pick a running session and a file of this task."}
    code, out, err = CL.group_sh(issue, g, ["helper", "give", name, str(f)])
    return {"ok": not code, "status": CL.last_line(err, out) if code else f"Sent to {chat_label(g, name)}."}


def helper_rename(issue: str, g: Path, name: str, label: str = "") -> dict:
    if name not in helpers_of(R.load(g / "group.json", {})):
        return {"ok": False, "status": "This task has no chat of that name."}
    label = label.strip() if isinstance(label, str) else ""
    if len(label) > 40 or "\n" in label or "\r" in label:
        return {"ok": False, "status": "Not renamed: a chat's name is 1 to 40 characters on one line."}
    was = chat_label(g, name)
    code, out, err = CL.group_sh(issue, g, ["helper", "label", name, label])
    if not code:
        PK.relabel(g, was, chat_label(g, name))
        RC.indexed(g, lambda c: ids.chat_renamed(c, name, chat_label(g, name)))
    return {"ok": not code, "status": CL.last_line(err, out) if code else "Renamed."}


def send(issue, g, line, files=None, role=None, plan_version=None, length=None):
    if role not in helpers_of(R.load(g / "group.json", {})):
        return {"ok": False, "status": NO_CHAT}
    if length not in (None, "short", "medium", "long"):
        return {"ok": False, "status": "Not sent: the reply length is short, medium or long."}
    return ask_helper(issue, g, role, line.strip(), files, length)


NOT_STOPPED = {"waiting": "is waiting for your answer", "stopped": "is not running", "unknown": "could not be asked: its terminal does not answer"}


def interrupt(issue: str, g: Path, role: str) -> dict:
    name, label = f"{issue}-{role}", chat_label(g, role)
    state_now = lambda: R.team_snapshot(issue, [role])[1][role][0]
    if (state := state_now()) != "working":
        return {"ok": False, "status": f"Not stopped: {label} {NOT_STOPPED.get(state, 'is not working now')}."}
    if not ST.tell_terminal("keys", *(["--stop"] if R.hc_is_ours() else []), name, "esc"):
        why = "is still working" if state_now() == "working" else "had already finished, or asks you something"
        return {"ok": False, "status": f"Not stopped: {label} {why}."}
    A.interrupted(g, role)
    # Claude Code puts a message it had not begun to answer back in its input box, where the next one would join it.
    if R.left_in_box(R.hc("read", "--lines", "300", name) or ""):
        ST.tell_terminal("keys", name, "ctrl+c")
    return {"ok": True, "status": "Stopped."}


def answer_question(issue, g, q, answers=None, reject=False):
    notes, sent = R.jsonl(g / "inbox.jsonl"), R.jsonl(g / "talk-sent.jsonl")
    asks = [n for n in notes if R.KINDS.get(n.get("kind"), ("", ""))[1]]
    if q not in R.open_questions(notes, sent):
        return {"ok": False, "status": f"Not sent: question {q} is answered already, or is no longer there."}
    note = asks[q - 1]
    if reject:
        return question_activity(g, notes, note, "Rejected", send(issue, g, f"Q{q}: {REJECTED}. Stop waiting for it and carry on without it.",
                                                                  role=note.get("from")))
    rows, answers = R.questions(note), answers if isinstance(answers, list) else []
    if len(answers) != len(rows):
        return {"ok": False, "status": f"Not sent: the card has {len(rows)} questions; give one answer for each, empty when skipped."}
    said = [answer_said(row["answer"], a if isinstance(a, dict) else {}) for row, a in zip(rows, answers)]
    if None in said:
        return {"ok": False, "status": "Not sent: pick from the choices the question shows."}
    if not any(said):
        return {"ok": False, "status": "Write an answer first."}
    line = f" {said[0]}" if len(said) == 1 else "\n" + "\n".join(f"{i}. {s or LEFT_OUT}" for i, s in enumerate(said, 1))
    return question_activity(g, notes, note, "; ".join(s for s in said if s), send(issue, g, f"Q{q}:{line}", role=note.get("from")))


def answer_said(form, a):
    picked, text = [str(p) for p in a.get("picked") or []], str(a.get("text") or "").strip()
    if any(p not in form["choices"] for p in picked) or (form["type"] == "one" and len(picked) > 1):
        return None
    return "; ".join(picked) + (" — " if picked and text else "") + text


def question_activity(g, notes, note, said, sent):
    if sent.get("ok"):
        question = question_title(note, R.questions(note))
        msg = next(f"n{k}" for k, n in enumerate(notes, 1) if n is note)
        line = {"what": question, "answer": said, "points_to": f"msg:{msg}"}
        DB.add_activity(g, "question", str(note.get("from") or ""), line)
    return sent


def plan_answer(card: dict, answers: object) -> tuple[str, list[dict], str]:
    rows = [a if isinstance(a, dict) else {} for a in answers] if isinstance(answers, list) else []
    given = [{"answer": a.get("answer"), "text": str(a.get("text") or "").strip()} for a in rows]
    if given and all(a["answer"] == "leave" for a in given) and len(given) == len(card["exact"]["areas"]):
        return "reject", given, ""
    return "approve", given, C.unanswered_problem(card, given) or ""


def answer_words(card: dict, choice: str, text: str, left_out: list[str], answers: list | None) -> str:
    if answers and (len(answers) > 1 or answers[0]["text"]):
        return "\n".join([{"approve": "Approve", "reject": "Reject"}[choice], *C.answers_said(card, answers)])
    return {"approve": f"Approve; left out: {', '.join(left_out)}" if left_out else "Approve", "change": f"Change: {text}",
            "reject": f"Reject: {text}" if text else "Reject"}[choice]


def card_answer(issue, g, id, version, hash, choice, text="", steps=None, answers=None):
    text = str(text or "").strip()
    with SENDING:
        card = next((c for c in C.listing(g) if c["id"] == id and c["version"] == version), None)
        if not card or card["invalid"] or not card["newest"] or card["hash"] != hash or card["state"] != "waiting":
            return {"ok": False, "status": "Not recorded: this card changed or was answered already. Look at the card that is on screen now."}
        if choice not in ("approve", "change", "reject"):
            return {"ok": False, "status": "Not recorded: the answer is Approve, Change or Reject."}
        if choice == "change" and card["kind"] in ("waiver", "risky-command"):
            return {"ok": False, "status": f"Not recorded: a {card['kind']} card is answered Approve or Reject."}
        if choice == "change" and not text:
            return {"ok": False, "status": "Say what to change, then press Change again."}
        several, per_change = choice == "approve" and card["kind"] == C.SEVERAL, choice == "approve" and card["kind"] == "implement"
        choice, answers, why = plan_answer(card, answers) if per_change else (choice, None, choice == "approve" and C.left_on_problem(card, steps))
        if why:
            return {"ok": False, "status": f"Not recorded: {why}"}
        R.record(g, "card-answers.jsonl", {"id": id, "version": version, "hash": hash, "kind": card["kind"], "choice": choice,
                                         "text": text, "at": R.now(), "by": "window", **({"steps": steps} if several else {}), **({"answers": answers} if answers else {})})
        left_out = [s["kind"] for s in card["exact"]["steps"] if s["kind"] not in steps] if several else []
        words = answer_words(card, choice, text, left_out, answers)
        if choice == "approve" and card["kind"] == "implement":
            agreed = "; ".join(" ".join(line.split()) for line in C.answers_said(card, answers)) if "\n" in words else ""
            R.record(g, "plan-approvals.jsonl", {"version": card["exact"]["plan_version"], "at": R.now(),
                                                 "text": f"approved card {id} version {version}" + (f": {agreed}" if agreed else "")})
        maker = str(card.get("by") or "").removeprefix("agent:")
        to = maker if maker in helpers_of(R.load(g / "group.json", {})) else None
        told = bool(to) and not R.at_prompt(R.hc("read", f"{issue}-{to}") or "") and R.hc_ok(
            "send", f"{issue}-{to}", f"[from the user, card {id} version {version} ({card['kind']})] {words}")
        did = {"approve": "Approved", "change": "Change asked", "reject": "Rejected"}[choice]
        return {"ok": True, "told": told, "kind": card["kind"], "status": f"{did}: {card['title']}." + (
            "" if told else f" Your answer is recorded, but {chat_label(g, to) if to else 'the session that made the card'} could not be told right now; it sees it when it lists the cards.")}


def permission_answer(issue, g, id, choice, scope="once"):
    if choice not in ("allow", "deny"):
        return {"ok": False, "status": "Not recorded: the answer is Allow or Deny."}
    if scope not in C.PERMISSION_SCOPES or (choice == "deny" and scope != "once"):
        return {"ok": False, "status": "Not recorded: an Allow is for once, this step or this task; a Deny is for once."}
    with SENDING:
        p = next((x for x in C.permission_cards(g) if x["id"] == id), None)
        if not p or p["state"] != "waiting":
            return {"ok": False, "status": "Not recorded: this permission was answered already, or its session stopped waiting (its terminal asks now)."}
        R.record(g, "permission-answers.jsonl", {"id": id, "choice": choice, "at": R.now(), "by": "window", "scope": scope})
        C.permission_activity(g, p, choice, scope)
    kind = p.get("kind") or p["tool"]
    until = {"once": "", "step": f" Allowed without asking for the rest of this step: {kind}.",
             "task": f" Allowed without asking for the rest of this task: {kind}."}[scope]
    return {"ok": True, "status": f"{'Allowed' if choice == 'allow' else 'Denied'}: the {p['role']}'s {p['tool']}.{until}"}


def settings_get(issue, g):
    return CL.overview(g)


def settings_check(issue, g, preset=None):
    try:
        return R.SET.check(preset or None)
    except R.SET.Wrong as e:
        return {"missing_skills": [], "missing_tools": [], "problem": str(e)}


def settings_do(issue, g, action, data=None):
    with SENDING:
        try:
            said = R.SET.act(str(action), data, g)
        except R.SET.Wrong as e:
            return {"ok": False, "status": f"Not saved: {e}", "settings": CL.overview(g)}
    return {"ok": True, "status": said, "settings": CL.overview(g)}


def changes_code(issue: str, g: Path, role: str) -> bool | None:
    task = TaskRecord(issue)
    task.file = g / "group.json"
    try:
        return may_change_code(task, role)
    except ValueError:
        return None


def mode_get(issue: str, g: Path, role: str | None = None) -> dict:
    if role is None:
        return WM.overview(g)
    return {**WM.overview(g), "session_changes_code": changes_code(issue, g, role)}


def mode_set(issue: str, g: Path, mode: str) -> dict:
    with SENDING:
        try:
            said = WM.set_mode(g, mode)
        except R.SET.Wrong as e:
            return {"ok": False, "status": f"Not changed: {e}", "mode": WM.overview(g)}
        return {"ok": True, "status": said, "mode": WM.overview(g)}


def yaana_state() -> dict:
    return {**BL.status(), "installed": (BL.home() / "app.json").is_file()}


def yaana_get(issue: str, g: Path) -> dict:
    return {"yaana": yaana_state()}


def yaana_set(issue: str, g: Path, on: bool) -> dict:
    try:
        said = BL.switch(on)
    except (R.SET.Wrong, OSError) as e:
        return {"ok": False, "status": f"Not changed: {e}", "yaana": yaana_state()}
    return {"ok": True, "status": said, "yaana": yaana_state()}


YAANA_START_SECONDS = 3


def yaana_open(issue: str, g: Path) -> dict:
    try:
        page = subprocess.Popen([*BL.command(), "open"], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                stderr=subprocess.DEVNULL, **system.detached())
        ended = page.wait(YAANA_START_SECONDS)
    except subprocess.TimeoutExpired:
        ended = 0
    except (R.SET.Wrong, OSError) as e:
        return {"ok": False, "status": f"Not opened: {e}", "yaana": yaana_state()}
    said = f"Not opened: Yaana stopped with an error (exit {ended})." if ended else "Yaana opens in your browser."
    return {"ok": not ended, "status": said, "yaana": yaana_state()}


def rules_show(issue, g):
    try:
        return {**RU.shown(), "notepads": notepads_list(issue, g)["notepads"]}
    except (OSError, ValueError) as e:
        return {"error": f"The Guidelines could not be read: {e}"}


def rule_level(issue: str, g: Path, rule: str, level: str) -> dict:
    ok, out = rules_cli("level", str(rule), str(level))
    if not ok:
        return {"ok": False, "status": "Not saved: " + " ".join(out.get("problems") or [])}
    return {"ok": True, "status": f"{rule} now {'blocks' if level == 'block' else 'is off' if level == 'off' else 'warns'}."}


def lint_repo(issue: str, g: Path, run: bool = False, report: bool = False) -> dict:
    if not run:
        return R.load(g / "lint-repo.json", {}) or {"repos": []}
    ok, out = rules_cli("lint-repo", str(g), timeout=600)
    if not (ok and "repos" in out):
        return {"error": " ".join(out.get("problems") or []) or "The repositories could not be checked."}
    if report:
        made, rep = rules_cli("lint-report", str(g))
        title = f"Lint report {rep['name'].removeprefix('lint-check-repo-')}" if made else ""
        entry, why = (TD.add(g, "app", title, rep["text"], "", "report") if made
                      else (None, "The lint report could not be written."))
        out["report"] = {"ok": True, "id": entry["slug"]} if entry else {"ok": False, "status": why}
    return out


def pad_add(issue, g, title="", text="", source=None, files=None):
    title, text = str(title or "").strip(), str(text or "").strip()
    if not text and not files:
        return {"ok": False, "status": "There is nothing to save yet: write or paste something first."}
    title = (title or next((l.strip().lstrip("#*- ").strip() for l in text.splitlines() if l.strip()), "") or f"Pasted {files[0]['name']}")[:120]
    ok, out = pad(g, "you", "write", title, text, json.dumps(source or None), json.dumps(files or None))
    return {**pad_said(ok, out, f"Saved in the task documents: {title}."), **({"id": out.split()[-1]} if ok else {})}


def pad_edit(issue, g, id, title="", text=""):
    title, text = str(title or "").strip(), str(text or "").strip()
    if not text:
        return {"ok": False, "status": "There is nothing to save: the document would be empty. Remove it instead."}
    said = pad_said(*pad(g, "you", "edit", id, title, text), "Saved the change to the document.")
    return {**said, **({"id": id} if said["ok"] else {})}


def pad_remove(issue, g, id):
    r = taskdoc_remove(issue, g, id)
    return {**r, "status": "Removed the document; a copy is kept." if r["ok"] else r["error"]}


NOTEPAD_NAME = re.compile(r"[^\W_][\w .,()'&+-]{0,79}")
NOTEPAD_NEW = re.compile(r"[A-Za-z0-9_-]([A-Za-z0-9 _-]{0,78}[A-Za-z0-9_-])?")
NOTEPAD_KINDS = ("md", "html")
NOTEPAD_MAX = 512 * 1024


def rules_cli(*args, text=None, timeout=30):
    r = subprocess.run(system.script_command(SKILL / "scripts" / "rules.py", *args), input=text, capture_output=True, encoding="utf-8", timeout=timeout,
                       env={**os.environ, "CLAUDE_GROUP_CONFIG": str(R.SET.CONFIG)})
    try:
        return r.returncode == 0, json.loads(r.stdout)
    except ValueError:
        return False, {"problems": [(r.stderr or r.stdout).strip() or "The Guidelines could not be read."]}


def notepad_split(name, new=False):
    stem, dot, kind = str(name or "").rpartition(".")
    if not dot or kind not in NOTEPAD_KINDS or not (NOTEPAD_NEW if new else NOTEPAD_NAME).fullmatch(stem):
        raise ValueError("A guideline's name is letters, digits, spaces, - and _, then .md or .html.")
    return stem, kind


def notepad_of(p):
    return {"name": f"{p['name']}.{p['format']}", "title": p["name"], "kind": p["format"]}


def notepads_list(issue, g):
    head = {"folder": slashed(R.SET.notepads_dir())}
    try:
        return {**head, "notepads": [{**notepad_of(p), "rules": p["rules"]} for p in RU.counted_notepads()]}
    except (OSError, ValueError) as e:
        return {**head, "error": str(e), "notepads": []}


def notepad_read(issue, g, name):
    try:
        stem, kind = notepad_split(name)
    except ValueError as e:
        return {"error": str(e)}
    ok, out = rules_cli("read", stem)
    if not ok or out.get("format") != kind:
        return {"error": f"There is no guideline called {name}."}
    if len(out["text"]) > NOTEPAD_MAX:
        return {"error": f"{name} is larger than {NOTEPAD_MAX // 1024} KB, so it is not shown."}
    return {**notepad_of(out), "text": out["text"]}


def notepad_check(issue, g, name, text):
    try:
        stem, kind = notepad_split(name)
    except ValueError as e:
        return {"rules": [], "problems": [str(e)]}
    out = rules_cli("check", stem, text=str(text or ""))[1]
    if kind == "md":
        out["problems"] = [p for p in out.get("problems") or [] if "the rule has no id" not in p]
    return out


def notepad_save(name, text, new):
    text = str(text or "")
    try:
        stem, kind = notepad_split(name, new)
    except ValueError as e:
        return {"ok": False, "status": str(e)}
    if len(text.encode("utf-8")) > NOTEPAD_MAX:
        return {"ok": False, "status": f"Not saved: a guideline holds at most {NOTEPAD_MAX // 1024} KB."}
    there = [p["format"] for p in RU.notepads() if p["name"] == stem]
    if new and there:
        return {"ok": False, "status": f"There is a guideline called {stem} already."}
    if not new and kind not in there:
        return {"ok": False, "status": f"There is no guideline called {name}."}
    ok, out = rules_cli("save", stem, "--format", kind, text=text)
    if not ok:
        return {"ok": False, "status": "Not saved: " + " ".join(out.get("problems") or []), "problems": out.get("problems") or []}
    added = out.get("added") or []
    return {"ok": True, "status": f"{'Made' if new else 'Saved'} the guideline {stem}." + (f" New rules got the ids {', '.join(added)}." if added else ""),
            **notepad_of({"name": stem, "format": kind}), "added": added}


def notepad_write(issue, g, name, text):
    return notepad_save(name, text, new=False)


def notepad_new(issue, g, name, text=""):
    return notepad_save(name, text, new=True)


def notepad_file(name: str, new: bool = False) -> tuple:
    stem, kind = notepad_split(name, new)
    home = R.SET.notepads_dir().resolve()
    f = home / f"{stem}.{kind}"
    if f.resolve().parent != home:
        raise ValueError("That guideline is not in the Guidelines folder.")
    return home, f


def notepad_remove(issue, g, name):
    try:
        home, f = notepad_file(name)
        if not f.exists():
            return {"ok": False, "status": f"There is no guideline called {name}."}
        kept = FT.delete(home, f.name, backups("notepads"))["kept"]
    except ValueError as e:
        return {"ok": False, "status": str(e)}
    bad = RU.map_steps(f.stem, [])
    return {"ok": True, "status": f"Removed the guideline {f.stem}; a copy is kept." + "".join(f" {x}" for x in bad), "kept": kept}


def notepad_rename(issue: str, g: Path, name: str, to: str) -> dict:
    try:
        _, f = notepad_file(name)
        _, t = notepad_file(to, new=True)
    except ValueError as e:
        return {"ok": False, "status": str(e)}
    if not f.exists():
        return {"ok": False, "status": f"There is no guideline called {name}."}
    if t.exists():
        return {"ok": False, "status": f"There is a guideline called {to} already."}
    f.rename(t)
    bad = RU.map_rename(f.stem, t.stem)
    return {"ok": True, "status": f"Renamed the guideline to {t.stem}." + "".join(f" {x}" for x in bad), "name": t.name}


def guideline_steps_set(issue: str, g: Path, name: str, steps: list) -> dict:
    try:
        _, f = notepad_file(name)
    except ValueError as e:
        return {"ok": False, "status": str(e)}
    if not f.exists():
        return {"ok": False, "status": f"There is no guideline called {name}."}
    have = S.offered()
    unknown = [str(i) for i in steps if not isinstance(i, str) or i not in have] if isinstance(steps, list) else ["(not a list)"]
    if unknown:
        return {"ok": False, "status": f"Not changed: there is no step {', '.join(unknown)}."}
    bad = RU.map_steps(f.stem, steps)
    if bad:
        return {"ok": False, "status": "Not changed: " + " ".join(bad)}
    return {"ok": True, "status": f"{f.stem} goes to {', '.join(have[i].get('name') or i for i in steps) or 'every step'}.", "steps": steps}


SKILL_BAD = {"problems": ["A skill is named <plugin>:<name>, in small letters, digits and dashes."]}


def skills_cli(*args, text=None):
    r = subprocess.run(system.script_command(SKILL / "scripts" / "skills.py", *args), input=text, capture_output=True, encoding="utf-8", timeout=120,
                       env={**os.environ, "CLAUDE_GROUP_CONFIG": str(R.SET.CONFIG)})
    try:
        return json.loads(r.stdout)
    except ValueError:
        return {"problems": [(r.stderr or r.stdout).strip() or "The skills could not be read."]}


def skill_ok(full):
    return isinstance(full, str) and SK.FULL.fullmatch(full)


def skills_list(issue, g):
    try:
        return {**SK.listing(), "own": SK.OWN}
    except (OSError, ValueError) as e:
        return {"problems": [f"The skills could not be read: {e}"]}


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


def answer(issue, g, role, n, prompt_id):
    if not running(issue, role):
        return {"ok": False, "status": f"Not sent: {chat_label(g, role)} is not running."}
    _, p = prompt_on(issue, role)
    label = dict(p["options"]).get(str(n)) if p and p["id"] == prompt_id else None
    if label is None:
        return {"ok": False, "status": "Not sent: that prompt is no longer on its screen."}
    ok = R.hc_ok("keys", f"{issue}-{role}", *p["keys"][str(n)])
    return {"ok": ok, "status": f"You answered: {n}. {label}" if ok else "Not sent: the session could not be reached."}


def task_folder(g):
    return (R.load(g / "group.json", {}).get("cwd") or {}).get("coordinator")


def files_list(issue, g, sub="", compact=False, first=False):
    folder = task_folder(g)
    if not folder:
        return {"error": "This task has no folder to show."}
    try:
        return FT.first_entries(folder, sub, compact is True) if first is True else {"entries": FT.entries(folder, sub, compact is True)}
    except ValueError as e:
        return {"error": str(e)}


def files_paths(issue, g):
    folder = task_folder(g)
    return {"paths": FT.paths(folder)} if folder else {"error": "This task has no folder to show."}


def files_exist(issue, g, paths):
    folder = task_folder(g)
    out, found, every = {}, {}, None
    for p in (paths if isinstance(paths, list) else [])[:60]:
        if not isinstance(p, str) or not p or len(p) > 300:
            continue
        try:
            out[p] = bool(folder) and FT.locate(folder, p).is_file()
        except (ValueError, OSError):
            out[p] = False
        if folder and not out[p] and not p.startswith(("/", "..")) and not Path(p).drive:
            every, wanted = every if every is not None else FT.paths(folder), slashed(p)
            hits = [f for f in every if f == wanted or f.endswith("/" + wanted)]
            if len(hits) == 1:
                out[p], found[p] = True, hits[0]
    return {"ok": True, "exist": out, "found": found}


def files_read(issue, g, path, raw=False):
    folder = LS.lint_settings.readable_folder(path) or task_folder(g)
    if not folder:
        return {"error": "This task has no folder to show."}
    try:
        return FT.read(folder, path, raw=bool(raw))
    except ValueError as e:
        return {"error": str(e)}


def backups(issue):
    return Path(os.environ.get("AI_SLOTH_BACKUPS") or Path.home() / ".config/ai_sloth/backups") / issue


def files_write(issue, g, path, text, hash=None, force=False):
    folder = task_folder(g)
    if not folder:
        return {"error": "This task has no folder to show."}
    return saved_in(folder, path, text, hash, backups(issue), force)


def dropped_read(issue: str, g: Path, path: str, raw: bool = False) -> dict:
    try:
        return FT.read(Path(path).anchor, path, raw=bool(raw))
    except ValueError as e:
        return {"error": str(e)}


def dropped_save(issue: str, g: Path, path: str, text: str, hash: str | None = None, force: bool = False) -> dict:
    return saved_in(Path(path).anchor, path, text, hash, backups(issue) / "dropped", force)


def files_copy_in(issue: str, g: Path, source: str, into: str = "", replace: bool = False) -> dict:
    folder = task_folder(g)
    if not folder:
        return {"error": "This task has no folder to show."}
    try:
        return FT.copy_in(folder, source, into, backups(issue), bool(replace))
    except FT.Taken as e:
        return {"error": str(e), "taken": True}
    except ValueError as e:
        return {"error": str(e)}


def saved_in(folder: str | Path, path: str, text: str, hash: str | None, keep: Path, force: bool) -> dict:
    try:
        return FT.write(folder, path, text, hash, keep, force=bool(force))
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
    folder = task_folder(g)
    if not folder:
        return {"error": "This task has no folder to show."}
    try:
        return FT.delete(folder, path, backups(issue))
    except ValueError as e:
        return {"error": str(e)}


def replace(issue, g, path, query, replacement, regex=False, case=False, word=False, line=None, start=None):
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


def local_path(path):
    path = str(path)
    return url2pathname(urlparse(path).path) if path.startswith("file://") else path


def doc_read(issue, g, path):
    path = local_path(path)
    said = "This task has no folder to show."
    for folder in (g, task_folder(g)):
        if folder:
            try:
                out = FT.read(folder, path)
            except ValueError as e:
                said = str(e)
                continue
            out["report"] = folder == g and Path(g, "reports").resolve() in FT.locate(folder, path).parents
            return out
    if any((r.get("job") or {}).get("output") == path for r in A.board(g)):
        return dropped_read(issue, g, path)
    return {"error": said}


def media_path(issue, g, path):
    path = local_path(path)
    for folder in (task_folder(g), g):
        if not folder:
            continue
        try:
            real = FT.locate(folder, path)
        except ValueError:
            continue
        if real.is_file() and not FT.is_private(real.relative_to(Path(folder).resolve()).as_posix()):
            return {"path": slashed(real)}
    return {"error": f"{path} is not a picture or video in this task's folders."}


def tasks(issue, g):
    out = []
    for d in sorted(g.parent.glob("sloth-*")):
        j = R.load(d / "group.json", {})
        if not LS.board.is_task(j):
            continue
        shells = {f"{d.name}-{t}" for t in j.get("terminals") or []}
        reached, live = R.live_terminals(d.name)
        states = [st for n, st in live.items() if n not in shells]
        asks = "blocked" in states or any(st == "idle" and n not in shells and R.asks_on_screen(n) for n, st in live.items())
        out.append({"issue": d.name, "waiting": LS.board.waiting(d), "id": j.get("name") or d.name[len("sloth-"):], "folder": slashed(d),
                    "cwd": slashed((j.get("cwd") or {}).get("coordinator")), "title": j.get("task_title"),
                    "one_time": bool(j.get("one_time")), "at": LS.board.changed_at(d) * 1000,
                    "state": "unknown" if not reached else "stopped" if not states else "asks" if asks else "running" if "working" in states else "idle"})
    return {"tasks": out}


WHITEBOARD_KEY = re.compile(r"[0-9a-f]{16}")
WHITEBOARD_MAX = 5 * 1024 * 1024


def whiteboard_load(issue, g, key):
    if not WHITEBOARD_KEY.fullmatch(key or ""):
        return {"ok": False, "error": "that is not a whiteboard."}
    try:
        return {"ok": True, "scene": json.loads((g / "whiteboards" / f"{key}.json").read_text(encoding="utf-8"))}
    except (OSError, ValueError):
        return {"ok": True, "scene": None}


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
COMMENT_OPEN = ("open", "replied", "resolved_by_ai")


def comments_list(issue, g):
    origin = DB.with_task(g, lambda c: ids.origins(c, "comment")) if (g / "ai_sloth.db").exists() else {}
    return {"ok": True, "comments": [{**c, "delivered": bool(c.get("delivered_at")), "edited": bool(c.get("edited_at")), "origin": origin.get(c["id"])}
                                     for c in RC.records(g) if c.get("status") != "deleted"]}


def chat_to(g, to):
    return to if to in helpers_of(R.load(g / "group.json", {})) else None


NO_CHAT = "Pick the session it goes to: open its chat, or start one with + in Sessions."


def comment_add(issue, g, file, line, body, kind="review", end_line=None, side="new", commit=None, severity="minor", blocking=False, hold=False, to=None):
    body, file = (body or "").strip(), slashed(file) if isinstance(file, str) else file
    if not body or len(body) > COMMENT_BODY_MAX:
        return {"ok": False, "error": "A comment needs words, and not more than 20000 characters."}
    if (not isinstance(file, str) or not file or len(file) > 300 or file.startswith("/") or Path(file).drive or ".." in file.split("/")
            or not isinstance(line, int) or isinstance(line, bool) or line < 1):
        return {"ok": False, "error": "A comment belongs to a line of a file in the task's folder."}
    if kind not in COMMENT_KINDS or side not in ("new", "old") or severity not in COMMENT_SEVERITY:
        return {"ok": False, "error": "That kind of comment is not known."}
    if end_line is not None and (not isinstance(end_line, int) or end_line < line):
        end_line = None
    target = None if hold else chat_to(g, to)
    if not hold and not target:
        return {"ok": False, "error": NO_CHAT}
    with RC.locked(g):
        taken = [int(c["id"][1:]) for c in RC.records(g) if re.fullmatch(r"k\d+", c["id"])]
        row = {"id": f"k{max(taken, default=0) + 1}", "at": R.now(), "by": "user", "file": file, "line": line,
               "end_line": end_line, "side": side, "commit": commit, "kind": kind, "rule": None, "severity": "info" if kind == "info" else severity,
               "blocking": bool(blocking) and kind == "review", "body": body, "status": "open", "assignee": None, "replies": []}
        RC.write(g, row)
    return {"ok": True, "comment": row if hold else RC.queue_for_chat(g, row, target)}


def own_comment_do(g, id, action, text):
    if action == "edit" and len(text) > COMMENT_BODY_MAX:
        return {"ok": False, "error": "A comment is not more than 20000 characters."}
    row, why = RC.edit(g, id, "user", text) if action == "edit" else {"delete": RC.delete, "undelete": RC.undelete}[action](g, id, "user")
    return {"ok": False, "error": why} if why else {"ok": True, "comment": row}


def comment_do(issue, g, id, action, text="", assignee=None, to=None):
    if action in ("edit", "delete", "undelete"):
        return own_comment_do(g, id, action, (text or "").strip())
    if (action in ("resolve_with_comment", "send") or (action == "reply" and to)) and not chat_to(g, to):
        return {"ok": False, "error": NO_CHAT}
    j = R.load(g / "group.json", {})
    if action == "assign" and assignee not in helpers_of(j):
        return {"ok": False, "error": "Pick a session of this task to assign it to."}
    text = (text or "").strip()
    with RC.locked(g):
        row = next((c for c in RC.records(g) if c["id"] == id and c.get("status") != "deleted"), None)
        if not row:
            return {"ok": False, "error": "That comment is not there any more."}
        review, status = row.get("kind") != "info", row.get("status")
        if action == "reply":
            if not text or len(text) > COMMENT_BODY_MAX:
                return {"ok": False, "error": "A reply needs words."}
            if review and status not in COMMENT_OPEN:
                return {"ok": False, "error": f"That comment is already {status.replace('_', ' ')}."}
            if review and not to:
                row["status"], row["resolve_note"] = "replied", text
            else:
                row["replies"] = [*row.get("replies", []), {"by": "user", "at": R.now(), "body": text}]
        elif not review:
            return {"ok": False, "error": "An information comment needs no action; it can be deleted."}
        elif action == "reopen":
            if status != "closed":
                return {"ok": False, "error": f"Only a closed comment is reopened; this one is {status.replace('_', ' ')}."}
            row["status"] = "open"
        elif status not in COMMENT_OPEN:
            return {"ok": False, "error": f"That comment is already {status.replace('_', ' ')}."}
        elif action == "resolve":
            row["status"] = "resolved"
        elif action == "resolve_with_comment":
            if not text or len(text) > COMMENT_BODY_MAX:
                return {"ok": False, "error": "Say how to fix it: the chat gets your words with the finding."}
            row["status"], row["resolve_note"] = "resolved", text
        elif action == "accept":
            if status != "resolved_by_ai":
                return {"ok": False, "error": "Only a fix an agent has made can be accepted."}
            row["status"] = "resolved"
        elif action == "close":
            row["status"] = "closed"
        elif action == "cancel":
            row["status"] = "cancelled"
        elif action == "send":
            pass
        elif action == "assign":
            row["assignee"] = assignee
        else:
            return {"ok": False, "error": "That action is not known."}
        RC.write(g, row)
    out = {"ok": True, "comment": row}
    if action in ("resolve_with_comment", "send") or (action == "reply" and to):
        out["comment"] = RC.queue_for_chat(g, row, chat_to(g, to))
    if action == "assign":
        told = send(issue, g, f"fix review comment {id} on {row['file']}:{row['line']}: {row['body']}", role=assignee)
        out["told"] = told["status"]
    return out


def review_submit(issue, g, verdict=None, to=None):
    if not chat_to(g, to):
        return {"ok": False, "error": NO_CHAT}
    sent, why = RC.submit_user_review(g, verdict, chat_to(g, to))
    if why:
        return {"ok": False, "error": why}
    rows = RC.take_waiting(g, to)
    if not rows:
        return {"ok": True, "sent": sent}
    with SENDING:
        code, why = to_session(issue, g, to, f"[from the user, review] {RC.chat_text(rows)}")
    if code and code != NO_ANSWER:
        for r in rows:
            RC.queue_for_chat(g, r, to)
        return {"ok": True, "sent": sent, "told": f"{chat_label(g, to)} gets the review at its next message: {why}"}
    RC.handed_over(g, to, rows)
    return {"ok": True, "sent": sent, **({"told": why} if why else {})}


SLUG = re.compile(r"[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?")


def taskdocs_list(issue: str, g: Path) -> dict:
    return {"ok": True, "docs": TD.listing(g), "folders": TD.folders(g)}


def taskdoc_read(issue: str, g: Path, slug: str) -> dict:
    if not isinstance(slug, str) or not SLUG.fullmatch(slug):
        return {"ok": False, "error": "That is not a document."}
    path = next((e["path"] for e in TD.listing(g) if e["slug"] == slug), None)
    if path is None:
        return {"ok": False, "error": "That document is not there."}
    try:
        return {"ok": True, "text": (g / path).read_text(encoding="utf-8")}
    except OSError:
        return {"ok": False, "error": "That document is not there."}


def taskdoc_add(issue: str, g: Path, title: str, text: str, kind: str = "doc", path: str = "") -> dict:
    entry, why = TD.add(g, "user", title, text, "", kind, str(path or ""))
    return {"ok": True, "doc": entry} if entry else {"ok": False, "error": why}


def taskdoc_save(issue, g, slug, text):
    entry, why = TD.update(g, "user", slug, text)
    return {"ok": True, "doc": entry} if entry else {"ok": False, "error": why}


def taskdoc_rename(issue: str, g: Path, slug: str, title: str) -> dict:
    entry, why = TD.rename(g, "user", slug, title)
    return {"ok": True, "doc": entry} if entry else {"ok": False, "error": why}


def taskdoc_remove(issue: str, g: Path, slug: str) -> dict:
    with TD.locked(g):
        why = TD.removable(g, slug)
        if why:
            return {"ok": False, "error": why}
        try:
            kept = FT.delete(g, TD.file_of(g, slug).relative_to(g).as_posix(), backups(issue))["kept"]
        except ValueError as e:
            return {"ok": False, "error": str(e)}
        TD.drop(g, slug)
    return {"ok": True, "kept": kept}


def terminal_record(issue: str, g: Path, name: str, event: str, cwd: str | None = None) -> dict:
    if not isinstance(name, str) or not ids.TERMINAL.fullmatch(name) or event not in ("opened", "closed", "exited") or not isinstance(cwd, (str, type(None))):
        return {"ok": False, "error": "A terminal is recorded as opened (with its folder), closed or exited, by its name."}
    RC.indexed(g, lambda c: ids.terminal_opened(c, name, cwd, "user") if event == "opened" else ids.terminal_closed(c, name, "app" if event == "exited" else "user"))
    return {"ok": True}


def publish_run(issue, g, choices):
    with SENDING:
        return PB.run(g, choices if isinstance(choices, dict) else {})


def pull_requests(issue, g):
    return {"ok": True, "pull_requests": PB.task_pull_requests(g)}


COMMANDS = {**TS.COMMANDS, **CL.COMMANDS, **LS.COMMANDS,
            "publish_run": publish_run, "pull_requests": pull_requests,
            "dropped_read": dropped_read, "dropped_save": dropped_save, "files_copy_in": files_copy_in,
            "state": state, "team": team, "peek": peek, "diff": diff, "send": send, "send_again": send_again, "interrupt": interrupt, "answer": answer,
            "card_answer": card_answer, "permission_answer": permission_answer, "answer_question": answer_question, "pad_add": pad_add, "pad_remove": pad_remove, "pad_edit": pad_edit,
            "notepads_list": notepads_list, "notepad_read": notepad_read, "notepad_write": notepad_write, "notepad_new": notepad_new, "notepad_remove": notepad_remove, "notepad_rename": notepad_rename,
            "guideline_steps_set": guideline_steps_set,
            "taskdoc_rename": taskdoc_rename, "taskdoc_remove": taskdoc_remove,
            "notepad_check": notepad_check, "skills_list": skills_list, "skill_read": skill_read, "skill_save": skill_save, "skill_new": skill_new,
            "skill_remove": skill_remove,
            "settings_get": settings_get, "settings_check": settings_check, "settings_do": settings_do, "mode_get": mode_get, "mode_set": mode_set, "yaana_get": yaana_get, "yaana_set": yaana_set, "yaana_open": yaana_open, "rules_show": rules_show, "rule_level": rule_level, "lint_repo": lint_repo, "taskdocs_list": taskdocs_list, "taskdoc_read": taskdoc_read, "taskdoc_add": taskdoc_add, "taskdoc_save": taskdoc_save, "comments_list": comments_list, "comment_add": comment_add, "comment_do": comment_do, "review_submit": review_submit, "whiteboard_load": whiteboard_load, "whiteboard_save": whiteboard_save, "files_list": files_list, "files_paths": files_paths,"files_exist": files_exist, "files_read": files_read, "files_write": files_write, "files_new": files_new, "files_move": files_move, "files_delete": files_delete, "doc_read": doc_read, "media_path": media_path,
            "replace": replace, "scm": scm, "scm_worktree_remove": scm_worktree_remove, "tasks": tasks,
            "models": models, "helper_new": helper_new, "session_name": session_name, "helper_end": helper_end, "helper_rename": helper_rename,
            "helper_handoff": helper_handoff, "handoff_give": handoff_give, "sessions": sessions, "agents_board": agents_board, "progress_answer": progress_answer, "goal_send": goal_send, "goal_skip": goal_skip,
            "terminal_record": terminal_record}
REPO_ONLY = {"commit_files": SCM.commit_files, **{f"scm_{f.__name__}": f for f in SCM.ACTIONS}}


def call(issue, g, cmd, args):
    role = args.get("role")
    j = R.load(g / "group.json", {})
    if role is not None and role not in helpers_of(j):
        return {"ok": False, "error": "this task has no session of that name."}
    if isinstance(args.get("repo"), str):
        args = {**args, "repo": slashed(args["repo"])}
    if (cmd.startswith("scm_") or cmd in REPO_ONLY) and args.get("repo") not in repos_of(g):
        return {"error": "not one of this group's repositories"}
    if cmd in REPO_ONLY:
        return REPO_ONLY[cmd](**args)
    return COMMANDS[cmd](issue, g, **args)


PANEL_COMMANDS = {
    "models", "rules_show", "notepads_list", "skills_list", "settings_get", "lint_repo", "steps_catalog", "pull_requests",
    "secrets_status", "files_list", "files_paths", "files_exist", "words_list", "decisions_list", "parked_list",
    "search", "places_search", "definitions_find", "taskdocs_list", "scm", "mode_get", "yaana_get", "yaana_set", "yaana_open"}


def hand_out(requests: Iterable[str], run: Callable[[dict], None]) -> None:
    with ThreadPoolExecutor(4) as chat, ThreadPoolExecutor(3) as panels:
        for line in requests:
            if line.strip():
                try:
                    req = json.loads(line)
                except ValueError:
                    log_error("request", traceback.format_exc())
                    continue
                (panels if req.get("cmd") in PANEL_COMMANDS else chat).submit(run, req)


def main():
    issue, g = sys.argv[1], Path(sys.argv[2])
    requests = system.private_input()
    out = threading.Lock()

    def uncaught(kind, error, tb):
        log_error(kind, "".join(traceback.format_exception(type(error), error, tb)))

    sys.excepthook = uncaught
    threading.excepthook = lambda args: uncaught(args.thread.name, args.exc_value, args.exc_traceback)

    def run(req: dict) -> None:
        try:
            res = call(issue, g, req["cmd"], req.get("args") or {})
        except Exception as e:
            log_error(req.get("cmd", "request"), traceback.format_exc())
            res = {"error": f"{type(e).__name__}: {e}"}
        with out:
            sys.stdout.write(json.dumps({"id": req.get("id"), "result": res}) + "\n")
            sys.stdout.flush()

    hand_out(requests, run)


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(HELP)
    main()
