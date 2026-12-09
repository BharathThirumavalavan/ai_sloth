#!/usr/bin/env python3
HELP = """The desktop app's only door to a group: the group reader (group_read.py), asked for as JSON lines.

  bridge.py <issue> <group-folder>
  stdin   {"id": 1, "cmd": "state", "args": {...}}   one request per line
  stdout  {"id": 1, "result": {...}}                 one answer per line, in any order

Read only, except `send`, `answer`, the `files_*` writes, `replace`, the `scm_*` git actions and `publish_run`:
each runs only on the user's own action in the window. What a line does is decided in group_read user_line.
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
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import unquote, urlparse

SKILL = Path(os.environ.get("CLAUDE_GROUP_SKILL") or Path(__file__).resolve().parent.parent / "skill")
sys.path.insert(0, str(SKILL / "scripts"))
import viz as VZ
import filetree as FT
import cards as C
import terms as TM
import group_read as R
import activity as A
import task_docs as TD
import comments as RC
import task_pad as TP
import stages as ST
import db as DB
import publish as PB
import scm as SCM
import skills as SK
import task_steps as TS
import calls as CL
import lists as LS
from note_words import known_terms
from talk_render import blocks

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
                os.replace(target, target.with_name("errors.log.1"))
        with ERROR_LOCK, target.open("a", encoding="utf-8") as log:
            log.write(f"{datetime.now(timezone.utc).isoformat()} [bridge:{source}] {detail.rstrip()}\n")
    except OSError:
        pass


def plan_versions(g, current):
    kept = {p["version"]: p for p in (R.read_plan(f) for f in g.glob("plans/*.md")) if p}
    if current:
        kept[current["version"]] = current
    return [kept[v] for v in sorted(kept)]


def started(g):
    if R.jsonl(g / "plan-approvals.jsonl") or any(g.glob("approach/c*.base.json")):
        return True
    return not is_sloth(R.load(g / "group.json", {})) and any(
        "Approved for local edits" in f.read_text(errors="replace") for f in g.glob("points/[0-9]*.md"))


def is_sloth(j):
    return j.get("front") == "ai_sloth"


def helpers_of(j):
    return [n for n, a in (j.get("agents") or {}).items() if isinstance(a, dict) and a.get("helper")]


CARD_KEYS = ("id", "version", "hash", "kind", "title", "why", "scope", "what_will_happen", "what_else_changes",
             "after_approve_you_will_be_asked", "exact", "state", "answered_at", "newest", "confirm", "invalid", "at", "auto", "step_states", "by")


def cards_of(g):
    return [{k: c.get(k) for k in CARD_KEYS} for c in C.listing(g)]


def pad(g, who, *args):
    try:
        return True, TP.change(g, who, list(args))
    except ValueError as e:
        return False, f"error: {e}"


def pad_entries(g):
    return [{k: r.get(k) for k in ("id", "at", "by", "title", "text", "source", "files", "edited")} for r in TP.entries(g)]


GONE = "That document is gone already."


def pad_said(ok, out, done):
    return {"ok": ok, "status": done if ok else GONE if "there is no task document" in out else out}


def link_terms(text, terms, index, words):
    text = R.decorate(text, {})
    for name in sorted(terms, key=len, reverse=True):
        if name.lower() not in index:
            index[name.lower()] = len(words)
            words.append([name, terms[name]])
        n = index[name.lower()]
        text = re.sub(rf"(?<![\w\[/-]){re.escape(name)}(?![\w\]-])", lambda m: f"[{m[0]}](term:{n})", text, count=1, flags=re.I)
    return text


def stage_times(g, agreed_at, steps):
    times = [R.sign_time(g, s["when"], agreed_at) for s in steps]
    return [t if isinstance(t, str) else None for t in times]


def team_words(text, own):
    return R.decorate(text, TERMS)


REPORT_OF = re.compile(r"^point-(\d+)-(build|check)\.md$")
REPORT_DID = {"build": ("builder", "finished building"), "check": ("tester", "finished checking")}
REPORTS_SEEN = {}


def report_events(g):
    out, seen_file = [], g / "reports-seen.json"
    key = str(g.resolve())
    seen = REPORTS_SEEN.get(key)
    if seen is None:
        seen = R.load(seen_file, {})
        REPORTS_SEEN[key] = seen if isinstance(seen, dict) else {}
        seen = REPORTS_SEEN[key]
    was = len(seen)
    for f in g.glob("reports/point-*-*.md"):
        m = REPORT_OF.match(f.name)
        if not m:
            continue
        try:
            at = datetime.fromtimestamp(f.stat().st_mtime, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        except OSError:
            continue
        at = seen.setdefault(f.name, at)
        who, did = REPORT_DID[m[2]]
        out.append({"at": at, "who": who, "did": did, "point": int(m[1]), "summary": human_line(f), "report": f"reports/{f.name}"})
    if len(seen) != was:
        try:
            tmp = seen_file.with_suffix(".tmp")
            tmp.write_text(json.dumps(seen))
            os.replace(tmp, seen_file)
        except OSError:
            pass
    return out


def activity_item(row):
    return {"type": "activity", "at": row["at"], "id": row["id"], "kind": row["kind"], "line": DB.chat_line(row),
            "opens": None if row["kind"] == "permission" else f"activity:{row['id']}", "points_to": row["points_to"]}


def chat_items(notes, sent, versions, asks, task, decorate, reports=(), perms=(), now=None, updates=(), activity=()):
    items, last_line, done = [], None, {r["points_to"] for r in activity}
    waits = {id(sent[u["n"] - 1]): u for u in R.unanswered(notes, sent, now, updates=updates)} if now else {}
    for what, x, msg in sorted([("note", n, f"n{k}") for k, n in enumerate(notes, 1) if f"msg:n{k}" not in done] + [("you", s, f"u{i}") for i, s in enumerate(sent, 1)]
                               + [("status", u, f"p{k}") for k, u in enumerate(updates, 1) if u.get("from_message")]
                               + [("report", r, None) for r in reports] + [("activity", r, None) for r in activity]
                               + [("plan", {"at": p["written"], "version": p["version"]}, None) for p in versions]
                               + [("permission", p, None) for p in perms if p["state"] not in ("allowed", "denied")], key=lambda t: t[1]["at"]):
        if what in ("permission", "activity"):
            items.append({"type": "permission", "at": x["at"], "id": x["id"]} if what == "permission" else activity_item(x))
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
            items.append({"type": "you", "at": x["at"], "msg": msg, "text": last_line, "files": x.get("files") or [], "to": x.get("to")})
            if u := waits.get(id(x)):
                items[-1].update(unanswered=True, waited=u["waited"], late_at=R.utc(R.epoch(now) - u["waited"] + R.REPLY_LIMIT))
            continue
        if (found := R.chat_comments(x)) is not None:
            items.append({"type": "comment", "at": x["at"], "msg": msg, "from": x.get("from"), "comments": found})
            continue
        if seen := R.chat_glance(x):
            items.append({"type": "glance", "at": x["at"], "msg": msg, "from": x.get("from"), **seen})
            continue
        if x.get("kind") == "said":
            items.append({"type": "said", "at": x["at"], "msg": msg, "from": x.get("from"), "text": blocks(str(x.get("text", "")))})
            continue
        if x.get("kind") == "card":
            items.append({"type": "card", "at": x["at"], "msg": msg, "card": x.get("card"), "version": x.get("version")})
            continue
        title, body = R.note_heading(x, task)
        body = re.sub(r"\n?\**Nothing needed\.?\**\s*$", "", body.rstrip())
        if "What I need from you" not in body:
            body = re.sub(r"^\s*\**What happened:\**[ \t]*\n", "", body)
        items.append({"type": "note", "at": x["at"], "msg": msg, "from": x.get("from"), "title": title, "body": blocks(decorate(body, x.get("terms") or {})),
                      "mermaid": x["mermaid"] if isinstance(x.get("mermaid"), str) else None,
                      "q": next((i + 1 for i, a in enumerate(asks) if a is x), 0),
                      "asked": x["asked"] if x.get("asked") and x["asked"] != last_line else None, "re": x.get("re"),
                      "report": x.get("report"), "files": x.get("files") or [], "form": x.get("form"),
                      "picture": x["picture"] if isinstance(x.get("picture"), dict) and not VZ.check(x["picture"]) else None})
        last_line = None
    return items


def waiting_questions(notes, sent, asks):
    pinned = {}
    for q in sorted(R.open_questions(notes, sent)):
        note = asks[q - 1]
        question, why, changes, if_no_answer = R.question_parts(note)
        pinned[q] = {"question": question or R.note_title(note.get("text", ""), None)[0] or "A question waits for you",
                     "why": why, "changes": changes, "if_no_answer": if_no_answer, "at": note.get("at", ""),
                     "on_card": isinstance(note.get("ask"), dict), "answer": note.get("answer") or {"type": "text", "choices": []}}
    return pinned


def plan_views(g, versions, plan, agreed, decorate, sloth):
    def view(p):
        lead, rows, details = R.plan_parts(p["body"])
        yes = agreed if p is plan else R.approval(g, p["version"])
        return {"version": p["version"], "at": p["written"], "lead": blocks(decorate(lead, {t: m for t, m in TM.dictionary(g).items() if TM.W.used(t, lead) >= 0} if sloth else {})),
                "rows": rows, "details": details, "agreed": yes and yes.get("at"), "steps": point_steps(g, len(rows), yes and yes.get("at")) if p is plan else []}
    return [view(p) for p in versions]


def state(issue, g, since=None):
    j = R.load(g / "group.json", {})
    now_stamp = json.dumps(R.files_stamp(g))
    if since == now_stamp:
        return {"same": True}
    task = j.get("task_title")
    plan = R.read_plan(g / "plan.md")
    agreed = R.approval(g, plan["version"]) if plan else None
    notes, sent = R.jsonl(g / "inbox.jsonl"), R.jsonl(g / "talk-sent.jsonl")
    asks = [n for n in notes if R.KINDS.get(n.get("kind"), ("", ""))[1]]
    sloth = is_sloth(j)
    index, words = {}, []
    mine = {r["term"]: r["meaning"] for r in TM.store(g).values() if r.get("meaning") and r.get("status") != "dropped"} if sloth else {}

    def task_words(text, own):
        return link_terms(text, {**own, **{t: m for t, m in mine.items() if t in own}}, index, words)
    decorate = task_words if sloth else team_words
    versions = plan_versions(g, plan)
    perms = C.permission_cards(g) if sloth else []
    lines = DB.list_activity(g) if sloth and (g / "ai_sloth.db").exists() else []
    items = chat_items(notes, sent, versions, asks, task, decorate, report_events(g) if sloth else (), perms,
                       datetime.now(timezone.utc) if sloth else None, R.jsonl(g / "progress.jsonl"), lines)
    pinned = waiting_questions(notes, sent, asks)
    plans = plan_views(g, versions, plan, agreed, decorate, sloth)
    plan = next((v for v in plans if plan and v["version"] == plan["version"]), None)
    brand, name = next(((b, issue[len(p):]) for p, b in (("sloth-", "ai_sloth"), ("ai-plier-", "ai-plier")) if issue.startswith(p)),
                       ("claude-group", issue))
    cwds = j.get("cwd") or {}
    name = j.get("name") or name
    shown = R.SET.for_task(g)
    return {"stamp": now_stamp, "brand": brand, "name": name, "issue": issue, "task": task,
            "cwd": cwds.get("coordinator"), "stages": [x["name"] for x in shown["steps"]], "stage_when": [x["when"] if isinstance(x["when"], str) else "file" for x in shown["steps"]],
            "stage_at": stage_times(g, agreed and agreed.get("at"), shown["steps"]), "stage": stage_now(g, agreed, shown["steps"]), "agent_sign": agent_sign(g),
            "preset": shown["preset"], "side_bar": shown["side_bar"], "permissions": shown["permissions"], "settings_problem": shown["problem"], "plan": plan, "plans": plans,
            "items": items, "waiting": sorted(pinned), "asks": pinned, "terms": words if sloth else [[t, TERMS[t]] for t in TERM_LIST],
            "words": [{k: r.get(k) for k in ("term", "meaning", "status", "source")} for r in TM.store(g).values() if r.get("status") != "dropped"] if sloth else [],
            "sloth": sloth, "steps": TS.steps_list(issue, g).get("steps", []) if sloth else [], "cards": cards_of(g) if sloth else [], "perms": perms, "pad": pad_entries(g),
            "files_shown": [e for e in R.jsonl(g / "window-events.jsonl") if e.get("kind") == "show_file"]}


MODELS = {}


def model_of(issue, j, role):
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
    last = max((i for i, l in enumerate(lines) if l.lstrip().startswith(("●", "✻", "⎿"))), default=-1)
    warn = next((l.strip() for l in lines[last + 1:] if l.strip().startswith("⚠")), None)
    return " · ".join(warn.lstrip("⚠ ").split(" · ")[:2]) if warn else None


USAGE = re.compile(r"(session\s+\d+%\s+resets\s+[^│|\n]+?)\s*[│|]\s*(weekly\s+\d+%\s+resets\s+[^│|\n]+)")


def usage_of(issue):
    m = USAGE.search(R.ANSI.sub("", R.hc("read", f"{issue}-coordinator") or ""))
    return f"{m[1].strip()} │ {m[2].strip()}" if m else None


def point_steps(g, n, agreed):
    checked = R.checked_points(g, agreed or "")
    since = datetime.fromisoformat(agreed.replace("Z", "+00:00")).timestamp() if agreed else 0
    out = []
    for i in R.row_points(g, n).values():
        if i is None:
            out.append({"step": "planned", "latest": "", "point": None})
            continue
        reps = sorted((f for f in {*g.glob(f"reports/point-{i}-*.md"), *g.glob(f"reports/{i}-*.md")} if f.stat().st_mtime >= since),
                      key=lambda f: f.stat().st_mtime)
        if i in checked:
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
    try:
        text = f.read_text(errors="replace")
    except OSError:
        return ""
    m = re.search(r"^## For the human[ \t]*\n((?:[ \t]*\n)*)([^\n#][^\n]*)", text, re.M)
    return re.sub(r"^[-*\s]+|\*\*", "", m[2]).strip()[:160] if m else ""


def team(issue, g, cached_git=False):
    started = time.perf_counter()
    j = R.load(g / "group.json", {})
    ok, snap = R.team_snapshot(issue, R.roles_of(j))
    sessions, agents = j.get("sessions") or {}, j.get("agents") or {}
    out = {}
    for r in R.roles_of(j):
        st, lines = snap[r]
        asked = R.last_task(g, r)
        out[r] = {"state": st, "glimpse": "not running" if st == "stopped" else R.glimpse(lines),
                  "helpers": [{"running": a, "what": b, "ago": None if c is None else R.ago(c)} for a, b, c in R.screen_helpers(lines)[:5]],
                  "model": model_of(issue, j, r), "notice": notice_of(lines), "session": sessions.get(r) or ((agents.get(r) or {}).get("step") and DB.step_session(g, r)),
                  "asked": asked and asked[:2],
                  "kind": "coordinator" if j.get("card") == "solo" and r == "coordinator" else str((agents.get(r) or {}).get("role") or r),
                  "member": bool((agents.get(r) or {}).get("member")), **LS.board.session_step(agents, r)}
    names = helpers_of(j)
    _, hsnap = R.team_snapshot(issue, names) if names else (True, {})
    chats = [{"name": n, "label": agents[n].get("label") or "Chat", "state": hsnap[n][0], "ending": bool(agents[n].get("ending")),
              "handoff": agents[n].get("handoff"), "model": model_of(issue, j, n)} for n in names]
    usage = usage_of(issue) if snap.get("coordinator", ("stopped",))[0] != "stopped" else None
    folder = R.session_dir(j)
    changes = None
    repos = R.repositories(folder)
    if repos:
        changes = []
        for repo in repos:
            current = SCM.changes_from_status(SCM.status_raw(repo, refresh=not cached_git))
            files = SCM.team_changes(repo, current)
            if files is not None:
                changes.append((repo, files))
    tree = None if changes is None else R.tree_rows([(r, f) for r, f in changes if f])
    try:
        import perf_log
        perf_log.record("tree_refresh_ms", round((time.perf_counter() - started) * 1000, 2))
    except ImportError:
        pass
    return {"ok": ok, "team": out, "chats": chats, "links": R.group_links(g), "changes": tree, "usage": usage,
            "progress": R.progress(g, issue, R.roles_of(j), snap),
            "board": A.board(g)}


CHANGES = {}
WROTE = [0]


def wrote(fn):
    def run(*args, **kwargs):
        WROTE[0] += 1
        return fn(*args, **kwargs)
    return run


def changes_now(folder, states):
    key = (WROTE[0], SCM.WROTE[0], int(time.time() // 30), tuple(states))
    hit = CHANGES.get(folder)
    if "working" in states or not hit or hit[0] != key:
        CHANGES[folder] = hit = (key, R.changed_files(folder))
    return hit[1]


def running(issue, role):
    return f"{issue}-{role}" in R.live_terminals(issue)[1]


def prompt_on(issue, role):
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
    while lines and not R.ANSI.sub("", lines[0]).strip():
        lines.pop(0)
    return {"lines": lines, "prompt": p and {k: p[k] for k in p if k != "keys"}}


def repos_of(g):
    return [str(r) for r in R.repositories(R.session_dir(R.load(g / "group.json", {})), deep=True)]


def scm(issue, g, refresh=True):
    repos = repos_of(g)
    if refresh:
        for repo in repos:
            SCM.invalidate(repo)
    with ThreadPoolExecutor(max(1, len(repos))) as pool:
        views = list(pool.map(SCM.view, repos))
    if repos and all(v.get("error") for v in views):
        return {"error": " ".join(v["error"] for v in views)}
    return {"repos": views}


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


def diff(issue, g, repo, path, letter="M", stage=None, commit=None, old: str | None = None):
    if repo not in repos_of(g):
        return {"error": "not one of this group's repositories"}
    if letter not in DIFF_LETTER:
        return {"error": "not a kind of change this window knows"}
    if stage not in (None, "staged", "changes") or not (old is None or isinstance(old, str)):
        return {"error": "not a part of the Source Control view this window knows"}
    if refused := hidden_from_diff(repo, path, old or path):
        return refused
    found = None
    if commit is not None and not (found := SCM.commit_of(repo, commit)):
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


def ask_qa(issue: str, g: Path, line: str, files: list | None) -> dict:
    with SENDING:
        n = len(R.jsonl(g / "talk-sent.jsonl")) + 1
        code, out, err = CL.group_sh(issue, g, ["qa", f"[from the user, message {n}] {line}" + attached(files)])
        if code:
            return {"ok": False, "status": f"Not sent to the Q&A agent: {CL.last_line(err, out)}"}
        R.record(g, "talk-sent.jsonl", {"at": R.now(), "text": line, "to": "qa", **({"files": files} if files else {})})
    return {"ok": True, "status": "Sent to the Q&A agent."}


def ask_helper(issue: str, g: Path, name: str, line: str, files: list | None) -> dict:
    with SENDING:
        n = len(R.jsonl(g / "talk-sent.jsonl")) + 1
        code, out, err = CL.group_sh(issue, g, ["helper", "ask", name, f"[from the user, message {n}] {line}" + attached(files)])
        if code:
            return {"ok": False, "status": f"Not sent to the chat: {CL.last_line(err, out)}"}
        R.record(g, "talk-sent.jsonl", {"at": R.now(), "text": line, "to": name, **({"files": files} if files else {})})
    return {"ok": True, "status": "Sent."}


@wrote
def helper_new(issue, g, model, effort="medium"):
    if model not in ("opus", "sonnet", "haiku"):
        return {"ok": False, "status": "Not started: the model is opus, sonnet or haiku."}
    if effort not in ("low", "medium", "high", "xhigh", "max"):
        return {"ok": False, "status": "Not started: the effort is low, medium, high, xhigh or max."}
    code, out, err = CL.group_sh(issue, g, ["helper", "new", model, effort])
    return {"ok": True, "name": out.strip().splitlines()[-1]} if not code else {"ok": False, "status": f"The chat did not start: {CL.last_line(err, out)}"}


@wrote
def helper_end(issue, g, name, handoff=False):
    if name not in helpers_of(R.load(g / "group.json", {})):
        return {"ok": False, "status": "This task has no chat of that name."}
    code, out, err = CL.group_sh(issue, g, ["helper", "end", name, *(["--handoff"] if handoff else [])])
    return {"ok": not code, "status": CL.last_line(err, out) if code else "The chat writes its handoff, then ends." if handoff else "The chat ended."}


@wrote
def helper_rename(issue: str, g: Path, name: str, label: str = "") -> dict:
    if name not in helpers_of(R.load(g / "group.json", {})):
        return {"ok": False, "status": "This task has no chat of that name."}
    label = label.strip() if isinstance(label, str) else ""
    if len(label) > 40 or "\n" in label or "\r" in label:
        return {"ok": False, "status": "Not renamed: a chat's name is 1 to 40 characters on one line."}
    code, out, err = CL.group_sh(issue, g, ["helper", "label", name, label])
    return {"ok": not code, "status": CL.last_line(err, out) if code else "Renamed."}


def step_role(g: Path) -> str:
    j = R.load(g / "group.json", {})
    agents = j.get("agents") or {}
    live = [r for r in j.get("roles") or [] if (agents.get(r) or {}).get("step")]
    return live[-1] if live else "coordinator"


def quoted(text: str) -> str:
    return "\n".join(f"> {line}" for line in str(text).splitlines())


def qa_forward(issue: str, g: Path, n: int) -> dict:
    notes = R.jsonl(g / "inbox.jsonl")
    ok = isinstance(n, int) and not isinstance(n, bool) and 0 < n <= len(notes)
    note = notes[n - 1] if ok else {}
    if note.get("from") != "qa":
        return {"ok": False, "status": "Not sent: that message is not an answer of the Q&A agent."}
    text = ("I asked the Q&A agent about your work. Please read its answer and tell me what you make of it.\n"
            f"My question:\n{quoted(note.get('asked') or '(not kept)')}\n"
            f"The Q&A agent's answer:\n{quoted(note.get('text'))}")
    return send(issue, g, text, role=step_role(g))


@wrote
def send(issue, g, line, files=None, role=None, plan_version=None):
    if role == "qa":
        return ask_qa(issue, g, line.strip(), files)
    if role in helpers_of(R.load(g / "group.json", {})):
        return ask_helper(issue, g, role, line.strip(), files)
    line, to = line.strip(), role or "coordinator"
    sloth = is_sloth(R.load(g / "group.json", {}))
    with SENDING:
        if sloth and not role and R.is_approval(line):
            waiting = [c for c in C.listing(g) if c["state"] == "waiting" and c["newest"]]
            if waiting:
                return {"ok": False, "status": f"Not sent: a typed yes approves nothing here. Use Approve on the card ({waiting[0]['title']})."}
        act = R.user_line(g, line, role=role, asking=R.at_prompt(R.hc("read", f"{issue}-{to}") or ""),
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
        if act["agreed"] is not None:
            return {"ok": ok, "status": f"Plan version {act['agreed']} agreed and sent to the coordinator." if ok else
                    "Not sent: the coordinator is not running, or its session could not be reached. The plan is not agreed."}
        return {"ok": ok, "status": f"Sent to the {to}." if ok else
                f"Not sent: the {to} is not running, or its session could not be reached."}


@wrote
def answer_question(issue, g, q, picked=None, text="", reject=False):
    notes, sent = R.jsonl(g / "inbox.jsonl"), R.jsonl(g / "talk-sent.jsonl")
    asks = [n for n in notes if R.KINDS.get(n.get("kind"), ("", ""))[1]]
    if q not in R.open_questions(notes, sent):
        return {"ok": False, "status": f"Not sent: question {q} is answered already, or is no longer there."}
    note = asks[q - 1]
    if reject:
        return question_activity(g, notes, note, "Rejected", send(issue, g, f"Q{q}: rejected — the user will not answer this question. Stop waiting for it and carry on without it."))
    form = note.get("answer") or {"type": "text", "choices": []}
    picked, text = [str(p) for p in picked or []], str(text or "").strip()
    if any(p not in form["choices"] for p in picked) or (form["type"] == "one" and len(picked) > 1):
        return {"ok": False, "status": "Not sent: pick from the choices the question shows."}
    if not picked and not text:
        return {"ok": False, "status": "Choose or type an answer first."}
    said = "; ".join(picked) + (" — " if picked and text else "") + text
    return question_activity(g, notes, note, said, send(issue, g, f"Q{q}: {said}"))


def question_activity(g, notes, note, said, sent):
    if sent.get("ok"):
        question = R.question_parts(note)[0] or R.note_title(note.get("text", ""), None)[0] or "A question"
        msg = next(f"n{k}" for k, n in enumerate(notes, 1) if n is note)
        line = {"what": question, "answer": said, "points_to": f"msg:{msg}"}
        DB.add_activity(g, "question", str(note.get("from") or "coordinator"), line)
    return sent


def always_refused(g, card):
    kind = card["kind"]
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


@wrote
def card_answer(issue, g, id, version, hash, choice, text="", vibe=None, steps=None):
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
        if choice == "approve" and card["kind"] == "implement":
            R.record(g, "plan-approvals.jsonl", {"version": card["exact"]["plan_version"], "at": R.now(), "text": f"approved card {id} version {version}"})
        words = {"approve": "Approve", "change": f"Change: {text}", "reject": f"Reject: {text}" if text else "Reject"}[choice]
        if steps:
            said = [f"{'step' if len(got) == 1 else 'steps'} {', '.join(got)} {verb}" for answer, verb in (("approve", "approved"), ("reject", "rejected"))
                    if (got := [i for i in ids if steps[i] == answer])]
            them = "it" if list(steps.values()).count("reject") == 1 else "them"
            words = f"{choice.capitalize()}: " + "; ".join(said) + (f", revise {them} before work on {them} starts" if "reject" in steps.values() else "")
        if auto:
            words += f" (automatic: the user's position for this run approves {card['kind']} cards)"
        told = not R.at_prompt(R.hc("read", f"{issue}-coordinator") or "") and R.hc_ok(
            "send", f"{issue}-coordinator", f"[from the user, card {id} version {version} ({card['kind']})] {words}")
        did = "Approved automatically" if auto else {"approve": "Accepted" if card["kind"] == "deviation" else "Approved", "change": "Change asked", "reject": "Rejected"}[choice]
        put_back = " The builder is asked to put back the files listed; the work stays paused." if card["kind"] == "deviation" and choice == "reject" else ""
        return {"ok": True, "told": told, "kind": card["kind"], "status": f"{did}: {card['title']}.{put_back}" + (
            "" if told else " Your answer is recorded, but the coordinator could not be told right now; it sees it when it lists the cards.")}


@wrote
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


def settings_card(issue, g, role, folder=None):
    if role not in R.SET.ROLES:
        return {"error": f"no role named {role}"}
    home = Path(R.SET.presets_dir()).resolve()
    own = Path(folder).resolve() if folder else None
    if own and home not in own.parents:
        return {"error": "that folder is not a preset folder"}
    return {"text": R.SET.role_text(role, own), "changed": bool(own and (own / "roles" / f"{role}.md").is_file())}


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


def rules_show(issue, g):
    out = rules_cli("show")[1]
    if not isinstance(out, dict) or "rules" not in out:
        return {"error": " ".join(out.get("problems") or []) or "The Guidelines could not be read."}
    return {**out, "notepads": notepads_list(issue, g)["notepads"]}


def lint_repo(issue, g, run=False, report=False):
    if not run:
        return R.load(g / "lint-repo.json", {}) or {"repos": []}
    ok, out = rules_cli("lint-repo", str(g), timeout=600)
    if not (ok and "repos" in out):
        return {"error": " ".join(out.get("problems") or []) or "The repositories could not be checked."}
    if report:
        made, rep = rules_cli("lint-report", str(g))
        title = f"Lint report {rep['name'].removeprefix('lint-check-repo-')}" if made else ""
        out["report"] = pad_add(issue, g, title, rep["text"]) if made else {"ok": False, "status": "The lint report could not be written."}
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
    r = subprocess.run([sys.executable, str(SKILL / "scripts" / "rules.py"), *args], input=text, capture_output=True, text=True, timeout=timeout,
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
    pads = rules_cli("notepads")[1]
    there = [p["format"] for p in pads if p["name"] == stem] if isinstance(pads, list) else []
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
    return {"ok": True, "status": f"Removed the guideline {f.stem}; a copy is kept.", "kept": kept}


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
    return {"ok": True, "status": f"Renamed the guideline to {t.stem}.", "name": t.name}


SKILL_BAD = {"problems": ["A skill is named <plugin>:<name>, in small letters, digits and dashes."]}


def skills_cli(*args, text=None):
    r = subprocess.run([sys.executable, str(SKILL / "scripts" / "skills.py"), *args], input=text, capture_output=True, text=True, timeout=120,
                       env={**os.environ, "CLAUDE_GROUP_CONFIG": str(R.SET.CONFIG)})
    try:
        return json.loads(r.stdout)
    except ValueError:
        return {"problems": [(r.stderr or r.stdout).strip() or "The skills could not be read."]}


def skill_ok(full):
    return isinstance(full, str) and SK.FULL.fullmatch(full)


def skills_list(issue, g):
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


def help_pages(issue: str, g: Path) -> dict:
    pages = []
    for f in sorted((SKILL / "app" / "help").glob("*.md")):
        text = f.read_text()
        title = next((line[2:].strip() for line in text.splitlines() if line.startswith("# ")), f.stem)
        pages.append({"name": f.stem, "title": title, "text": text})
    return {"ok": True, "pages": pages}


@wrote
def answer(issue, g, role, n, prompt_id):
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
    folder = task_folder(g)
    if not folder:
        return {"error": "This task has no folder to show."}
    try:
        return {"entries": FT.entries(folder, sub, compact is True)}
    except ValueError as e:
        return {"error": str(e)}


def files_paths(issue, g):
    folder = task_folder(g)
    return {"paths": FT.paths(folder)} if folder else {"error": "This task has no folder to show."}


def files_exist(issue, g, paths):
    folder = task_folder(g)
    out = {}
    for p in (paths if isinstance(paths, list) else [])[:60]:
        if not isinstance(p, str) or not p or len(p) > 300:
            continue
        try:
            out[p] = bool(folder) and FT.locate(folder, p).is_file()
        except (ValueError, OSError):
            out[p] = False
    return {"ok": True, "exist": out}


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


@wrote
def files_write(issue, g, path, text, hash=None, force=False):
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


@wrote
def files_new(issue, g, path, folder=False):
    root = task_folder(g)
    if not root:
        return {"error": "This task has no folder to show."}
    try:
        return FT.create(root, path, bool(folder))
    except ValueError as e:
        return {"error": str(e)}


@wrote
def files_move(issue, g, path, to):
    folder = task_folder(g)
    if not folder:
        return {"error": "This task has no folder to show."}
    try:
        return FT.move(folder, path, to)
    except ValueError as e:
        return {"error": str(e)}


@wrote
def files_delete(issue, g, path):
    folder = task_folder(g)
    if not folder:
        return {"error": "This task has no folder to show."}
    try:
        return FT.delete(folder, path, backups(issue))
    except ValueError as e:
        return {"error": str(e)}


def search(issue, g, query, regex=False, case=False, word=False, include="", exclude="", limit=2000):
    folder = task_folder(g)
    if not folder:
        return {"error": "This task has no folder to show."}
    try:
        return FT.search(folder, query, bool(regex), bool(case), bool(word), include, exclude, max(1, min(int(limit), 10000)))
    except ValueError as e:
        return {"error": str(e)}


@wrote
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


def doc_read(issue, g, path):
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
            out["report"] = folder == g and Path(g, "reports").resolve() in FT.locate(folder, path).parents
            return out
    return {"error": said}


def stage_now(g, agreed, steps):
    return R.stage_of(g, bool(agreed), steps) if started(g) else 0


def agent_sign(g):
    s = ST.load(g)
    signed = s and s is not ST.BROKEN and (s.get("signed") or {}).get("agent")
    return f"Signed off stage {s['stage']} ({ST.name(s)}): {signed['what']}" if signed else None


def tasks(issue, g):
    out = []
    for d in sorted(g.parent.glob("sloth-*")):
        j = R.load(d / "group.json", {})
        if not isinstance(j, dict) or j.get("front") != "ai_sloth":
            continue
        shells = {f"{d.name}-{t}" for t in j.get("terminals") or []}
        live = {n: st for n, st in R.live_terminals(d.name)[1].items() if n not in shells}
        states = list(live.values())
        plan, steps = R.read_plan(d / "plan.md"), R.SET.for_task(d)["steps"]
        agreed = R.approval(d, plan["version"]) if plan else None
        waiting = LS.board.waiting(d)
        s = ST.load(d)
        s = s if s and s is not ST.BROKEN else None
        out.append({"step_index": s and s["stage"], "step_total": s and ST.last(s), "step_name": s and ST.name(s), "issue": d.name, "waiting": waiting, "id": j.get("name") or d.name[len("sloth-"):], "folder": str(d), "cwd": (j.get("cwd") or {}).get("coordinator"),
                    "title": j.get("task_title"),
                    "state": "stopped" if not states else "asks" if "blocked" in states else "running" if "working" in states else "idle",
                    "stage": steps[stage_now(d, agreed, steps)]["name"] if steps else None, "agents": [n.rsplit("-", 1)[-1][:1].upper() for n in live]})
    return {"tasks": out}


WHITEBOARD_KEY = re.compile(r"[0-9a-f]{16}")
WHITEBOARD_MAX = 5 * 1024 * 1024


def whiteboard_load(issue, g, key):
    if not WHITEBOARD_KEY.fullmatch(key or ""):
        return {"ok": False, "error": "that is not a whiteboard."}
    try:
        return {"ok": True, "scene": json.loads((g / "whiteboards" / f"{key}.json").read_text())}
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
    return {"ok": True, "comments": [{**c, "delivered": bool(c.get("delivered_at")), "edited": bool(c.get("edited_at"))} for c in RC.records(g) if c.get("status") != "deleted"]}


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
    return {"ok": True, "comment": RC.queue_for_chat(g, row)}


def own_comment_do(g, id, action, text):
    if action == "edit" and len(text) > COMMENT_BODY_MAX:
        return {"ok": False, "error": "A comment is not more than 20000 characters."}
    row, why = RC.edit(g, id, "user", text) if action == "edit" else {"delete": RC.delete, "undelete": RC.undelete}[action](g, id, "user")
    return {"ok": False, "error": why} if why else {"ok": True, "comment": row}


def comment_do(issue, g, id, action, text="", assignee=None):
    if action in ("edit", "delete", "undelete"):
        return own_comment_do(g, id, action, (text or "").strip())
    if action == "assign" and assignee not in R.roles_of(R.load(g / "group.json", {})):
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
            if review:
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
        elif action == "assign":
            row["assignee"] = assignee
        else:
            return {"ok": False, "error": "That action is not known."}
        RC.write(g, row)
    out = {"ok": True, "comment": row}
    if action == "resolve_with_comment":
        out["comment"] = RC.queue_for_chat(g, row)
    if action == "assign":
        told = send(issue, g, f"fix review comment {id} on {row['file']}:{row['line']}: {row['body']}", role=assignee)
        out["told"] = told["status"]
    return out


def review_submit(issue, g, verdict=None):
    sent, why = RC.submit_user_review(g, verdict)
    return {"ok": False, "error": why} if why else {"ok": True, "sent": sent}


SLUG = re.compile(r"[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?")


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


def taskdoc_rename(issue: str, g: Path, slug: str, title: str) -> dict:
    entry, why = TD.rename(g, "user", slug, title)
    return {"ok": True, "doc": entry} if entry else {"ok": False, "error": why}


def taskdoc_remove(issue: str, g: Path, slug: str) -> dict:
    with TD.locked(g):
        why = TD.removable(g, slug)
        if why:
            return {"ok": False, "error": why}
        try:
            kept = FT.delete(g, f"docs/{slug}.md", backups(issue))["kept"]
        except ValueError as e:
            return {"ok": False, "error": str(e)}
        TD.drop(g, slug)
    return {"ok": True, "kept": kept}


def publish_card(issue, g):
    return PB.card(g)


@wrote
def publish_run(issue, g, choices):
    with SENDING:
        return PB.run(g, choices if isinstance(choices, dict) else {})


COMMANDS = {**TS.COMMANDS, **CL.COMMANDS, **LS.COMMANDS, "help_pages": help_pages,
            "publish_card": publish_card, "publish_run": publish_run,
            "state": state, "team": team, "peek": peek, "diff": diff, "send": send, "answer": answer,
            "card_answer": card_answer, "permission_answer": permission_answer, "answer_question": answer_question, "pad_add": pad_add, "pad_remove": pad_remove, "pad_edit": pad_edit,
            "notepads_list": notepads_list, "notepad_read": notepad_read, "notepad_write": notepad_write, "notepad_new": notepad_new, "notepad_remove": notepad_remove, "notepad_rename": notepad_rename,
            "taskdoc_rename": taskdoc_rename, "taskdoc_remove": taskdoc_remove,
            "notepad_check": notepad_check, "skills_list": skills_list, "skill_read": skill_read, "skill_save": skill_save, "skill_new": skill_new,
            "skill_remove": skill_remove, "skill_usage": skill_usage,
            "settings_get": settings_get, "settings_check": settings_check, "settings_card": settings_card, "settings_do": settings_do, "rules_show": rules_show, "lint_repo": lint_repo, "taskdocs_list": taskdocs_list, "taskdoc_read": taskdoc_read, "taskdoc_add": taskdoc_add, "taskdoc_save": taskdoc_save, "comments_list": comments_list, "comment_add": comment_add, "comment_do": comment_do, "review_submit": review_submit, "whiteboard_load": whiteboard_load, "whiteboard_save": whiteboard_save, "files_list": files_list, "files_paths": files_paths,"files_exist": files_exist, "files_read": files_read, "files_write": files_write, "files_new": files_new, "files_move": files_move, "files_delete": files_delete, "doc_read": doc_read,
            "search": search, "replace": replace, "scm": scm, "scm_worktree_remove": scm_worktree_remove, "tasks": tasks,
            "qa_forward": qa_forward, "helper_new": helper_new, "helper_end": helper_end, "helper_rename": helper_rename}
REPO_ONLY = {"commit_files": SCM.commit_files, **{f"scm_{f.__name__}": f for f in SCM.ACTIONS}}


def call(issue, g, cmd, args):
    role = args.get("role")
    j = R.load(g / "group.json", {})
    if role not in (None, "qa") and role not in R.roles_of(j) and role not in helpers_of(j):
        return {"ok": False, "error": "this task has no session of that name."}
    if (cmd.startswith("scm_") or cmd in REPO_ONLY) and args.get("repo") not in repos_of(g):
        return {"error": "not one of this group's repositories"}
    if cmd in REPO_ONLY:
        return REPO_ONLY[cmd](**args)
    return COMMANDS[cmd](issue, g, **args)


def main():
    issue, g = sys.argv[1], Path(sys.argv[2])
    out = threading.Lock()

    def uncaught(kind, error, tb):
        log_error(kind, "".join(traceback.format_exception(type(error), error, tb)))

    sys.excepthook = uncaught
    threading.excepthook = lambda args: uncaught(args.thread.name, args.exc_value, args.exc_traceback)

    def run(line):
        rid = None
        req = None
        try:
            req = json.loads(line)
            rid = req.get("id")
            res = call(issue, g, req["cmd"], req.get("args") or {})
        except Exception as e:
            log_error(req.get("cmd", "request") if isinstance(req, dict) else "request", traceback.format_exc())
            res = {"error": f"{type(e).__name__}: {e}"}
        with out:
            sys.stdout.write(json.dumps({"id": rid, "result": res}) + "\n")
            sys.stdout.flush()

    with ThreadPoolExecutor(6) as pool:
        for line in sys.stdin:
            if line.strip():
                pool.submit(run, line)


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(HELP)
    main()
