#!/usr/bin/env python3
import hashlib
import json
import math
import re
import sys
import time
from pathlib import Path

import background_jobs
import chat_line
import comments
import disk
import group_read as R
import ids
import lint_run
import live_steps
import progress_items
import rules
import step_files
import work_mode

HELP = """Agent activity in ai_sloth tasks: the progress board and the reminders of background agents.
Usage: activity.py hook <group> <session> (the hook's input on stdin)
       activity.py close <group> <session> (marks the session's working background agents closed)"""

SEEN = "messages-seen.json"
WORDS_SEEN = "words-seen.json"
GUIDELINES_SEEN = "guidelines-seen.json"
STATES = ("working", "idle", "done", "closed")


def locked(g):
    return disk.locked(Path(g) / ".activity.lock")


def background(role, agent):
    return bool(re.fullmatch(rf"{re.escape(role)}/[\w.-]+", str(agent)))


def reminders(g):
    return R.load(g / "reminders.json", {})


def update(g, role, agent, working_on, progress=None, from_message=None, state="working", agent_id=None, job=None):
    agent, working_on = str(agent), " ".join(str(working_on).split())
    if agent != role and not background(role, agent):
        return False, f"Write rows for {role}, or for {role}/<short-name>: a background agent you started."
    if not working_on:
        return False, "Say in one line what the agent is working on."
    if progress is not None and (type(progress) is not int or not 0 <= progress <= 100):
        return False, "progress is a whole number from 0 to 100, or left out."
    if from_message is not None and from_message not in {m["id"] for m in R.messages(g)}:
        return False, f"{from_message} is no message in the chat: give the id of one, as u12, or leave it out."
    if state not in STATES:
        return False, f"state is one of {', '.join(STATES)}."
    at = R.now()
    R.record(g, "progress.jsonl", {"at": at, "agent": agent, "parent": None if agent == role else role, "working_on": working_on,
                                   "progress": progress, "from_message": from_message, "state": state, **({"agent_id": agent_id} if agent_id else {}), **({"job": job} if job else {})})
    with locked(g):
        rems = reminders(g)
        if agent in rems:
            if state in ("done", "closed"):
                del rems[agent]
            else:
                rems[agent]["last_update"] = at
            R.save_json(g / "reminders.json", rems)
    return True, "ok"


def board(g):
    return list({r.get("agent"): r for r in R.jsonl(g / "progress.jsonl")}.values())


def interrupted(g: Path, role: str) -> None:
    # Claude Code runs no Stop hook for a turn the user interrupts, so its steps would stay open.
    live_steps.record(g, role, {"hook_event_name": "Stop"})
    mine = [f"u{n}" for n, row in enumerate(R.jsonl(g / "talk-sent.jsonl"), 1) if row.get("to") == role]
    update(g, role, role, "Stopped by you", from_message=mine[-1] if mine else None, state="idle")


def close_agents(g, role):
    for r in board(g):
        if r.get("parent") == role and r.get("state") == "working":
            update(g, role, r["agent"], r.get("working_on") or "Background agent", state="closed", job=r.get("job"))
    background_jobs.forget(g, role)


def track_jobs(g, role, event):
    for job, status in background_jobs.take_ended(g, role, event):
        ended = {**job, "failed": True} if status == "failed" else job
        update(g, role, f"{role}/{job['id']}", job["what"], state="done" if status in ("completed", "failed") else "closed", job=ended)
    if job := background_jobs.started(event):
        background_jobs.add(g, role, job, event.get("transcript_path"))
        update(g, role, f"{role}/{job['id']}", job["what"], job=job)


def subagent(role, event):
    kind, args = event.get("hook_event_name"), event.get("tool_input") or {}
    if kind == "SubagentStop":
        return "done", None, None, event.get("agent_id")
    if event.get("tool_name") not in ("Agent", "Task") or kind not in ("PreToolUse", "PostToolUse", "PostToolUseFailure") or not isinstance(args, dict):
        return None
    what = " ".join(str(args.get("description") or args.get("subagent_type") or "Background agent").split())
    named = re.search(rf"(?<![\w/]){re.escape(role)}/[\w.-]*\w", str(args.get("prompt") or ""))
    name = named[0] if named else f"{role}/{re.sub(r'[^a-z0-9]+', '-', what.lower()).strip('-')[:40] or 'agent'}"
    answer = event.get("tool_response") if isinstance(event.get("tool_response"), dict) else {}
    if kind == "PreToolUse":
        return "working", name, what, None
    if kind == "PostToolUseFailure":
        return "closed", name, what, None
    # A background agent answers at once with its agentId; SubagentStop closes it later.
    return ("done" if answer.get("status") == "completed" else "working"), name, what, answer.get("agentId")


def track_agents(g, role, event):
    if event.get("hook_event_name") == "SessionEnd":
        return close_agents(g, role)
    got = subagent(role, event)
    if not got:
        return
    state, name, what, aid = got
    rows = R.jsonl(g / "progress.jsonl")
    name = name or next((r["agent"] for r in reversed(rows) if aid and r.get("agent_id") == aid and r.get("parent") == role), None)
    last = {r.get("agent"): r for r in rows}.get(name) or {}
    if not name or (last.get("state") == state and (not aid or last.get("agent_id") == aid)) or (state == "done" and last.get("state") == "closed"):
        return
    update(g, role, name, what or last.get("working_on") or "Background agent", state=state, agent_id=aid)


def set_reminder(g, role, agent, every_minutes):
    if not background(role, agent):
        return False, f"Reminders are for a background agent you start, named {role}/<short-name>; a session gets none."
    if type(every_minutes) not in (int, float) or not math.isfinite(every_minutes) or every_minutes < 1:
        return False, "every_minutes is a number, 1 at least."
    at = R.now()
    with locked(g):
        rems = reminders(g)
        rems[agent] = {"every_s": round(every_minutes * 60), "parent": role, "set_at": at, "last_update": at}
        R.save_json(g / "reminders.json", rems)
    return True, f"{agent} is reminded every {every_minutes:g} min to call progress_update."


def list_messages(g, since_id=None, limit=50):
    ms = R.messages(g)
    ids = [m["id"] for m in ms]
    if since_id and since_id not in ids:
        return False, f"There is no message {since_id}."
    if type(limit) is not int or limit < 1:
        return False, "limit is a whole number, 1 at least."
    return True, json.dumps(ms[ids.index(since_id) + 1 if since_id else 0:][-limit:], ensure_ascii=False)


def tool(g, role, name, a):
    if name == "progress_update":
        return update(g, role, a.get("agent", ""), a.get("working_on", ""), a.get("progress"), a.get("from_message"), a.get("state") or "working")
    if name == "progress_board":
        return True, json.dumps({"board": board(g), "messages": R.messages(g)[-30:]}, ensure_ascii=False)
    if name == "set_reminder":
        return set_reminder(g, role, a.get("agent", ""), a.get("every_minutes"))
    if name == "list_messages":
        return list_messages(g, a.get("since_id"), a.get("limit", 50))
    return False, f"There is no activity tool called {name}."


def tie(rems, agent, aid):
    if "agent_id" in rems[agent] or aid in {r.get("agent_id") for r in rems.values()}:
        return False
    rems[agent]["agent_id"] = aid
    return True


def tied_now(rems, event):
    args, aid = event.get("tool_input") or {}, event.get("agent_id")
    if aid:
        return event.get("tool_name") == "mcp__notepad__progress_update" and args.get("agent") in rems and tie(rems, args["agent"], aid)
    answer = event.get("tool_response")
    new = answer.get("agentId") if isinstance(answer, dict) and event.get("tool_name") in ("Agent", "Task") else None
    named = [a for a in rems if "agent_id" not in rems[a] and a in str(args.get("prompt", ""))]
    return bool(new) and len(named) == 1 and tie(rems, named[0], new)


def remind(g, role, event):
    if not (g / "reminders.json").exists():
        return ""
    aid, t = event.get("agent_id"), time.time()
    with locked(g):
        rems = reminders(g)
        mine = {a: r for a, r in rems.items() if r.get("parent") == role}
        changed = tied_now(mine, event)
        taken = {r.get("agent_id") for r in rems.values()}
        due = [a for a, r in mine.items() if aid and (r.get("agent_id") == aid or ("agent_id" not in r and aid not in taken))
               and t - R.epoch(max(r["last_update"], r.get("asked_at", ""))) >= r["every_s"]]
        for a in due:
            mine[a]["asked_at"] = R.now()
        if changed or due:
            R.save_json(g / "reminders.json", rems)
    return " ".join(f"Progress update due for {a}: call progress_update." if "agent_id" in mine[a] else
                    f"Progress update due for {a}, if that is you: call progress_update as {a}." for a in due)


TAG, PREFIX = re.compile(r"</?hc\b[^>]*>"), re.compile(r"^(?:\[(?:group|from the) [^\]]*\]\s*)+")


def handed(g, role, prompt):
    line = PREFIX.sub("", next((x.strip() for x in TAG.sub("", str(prompt or "")).splitlines() if x.strip()), ""))
    if line and not line.startswith(("<", "{", f"You are {role}, the ", "You were restarted.")):
        update(g, role, role, line[:200])


def after_tool(g: Path, role: str, event: dict) -> str:
    step_files.record(g, role, event)
    return " ".join(x for x in (remind(g, role, event), lint_run.after_slice(g, role, event)) if x)


def chat_turns(lines: list) -> list:
    out = []
    for line in lines:
        try:
            d = json.loads(line)
        except ValueError:
            continue
        if not isinstance(d, dict) or d.get("isSidechain") or d.get("isMeta") or not isinstance(d.get("uuid"), str):
            continue
        content = (d.get("message") or {}).get("content")
        types = {"text"} if isinstance(content, str) else {b.get("type") for b in content if isinstance(b, dict)} if isinstance(content, list) else set()
        if d.get("type") in ("user", "assistant") and "text" in types and "tool_result" not in types:
            out.append((d["uuid"], d["type"], d["timestamp"] if isinstance(d.get("timestamp"), str) else None))
    return out


ASKED, ASKED_AT = re.compile(r"\[from the user, message (\d+)\]"), "asked-at.json"


def mark_asked(g: Path, role: str, prompt) -> None:
    m = ASKED.search(str(prompt or ""))
    with locked(g):
        R.save_json(g / ASKED_AT, {**R.load(g / ASKED_AT, {}), role: {"at": R.now(), "re": int(m[1]) if m else None}})


def record_receipts(g: Path, role: str, prompt) -> None:
    for n in ASKED.findall(str(prompt or "")):
        R.record(g, R.DELIVERIES, {"at": R.now(), "n": int(n), "to": role, "what": "received"})


CLOSING, SHORT = re.compile(r"\b(?:re)?sent\b[^.\n]{0,30}\bmessage n\d+", re.I), 160


def only_says_sent(text: str) -> bool:
    return len(text) <= SHORT and bool(CLOSING.search(text))


def answer_to_chat(g: Path, role: str, text) -> None:
    text, asked = str(text or "").strip(), R.load(g / ASKED_AT, {}).get(role) or {}
    sent, since, n = R.jsonl(g / "talk-sent.jsonl"), str(asked.get("at") or ""), asked.get("re")
    n = n if isinstance(n, int) and 0 < n <= len(sent) else None
    with disk.locked(g / ".inbox.lock"):
        if not text or only_says_sent(text) or any(x.get("from") == role and R.is_answer(x) and str(x.get("at") or "") >= since for x in R.jsonl(g / "inbox.jsonl")):
            return
        row = {"at": R.now(), "from": role, "kind": "info", "text": text, "report": None,
               **({"re": n, "asked": str(sent[n - 1].get("text") or "")} if n else {})}
        R.record(g, "inbox.jsonl", row)
        chat_line.tell_window(g, row)


def record_messages(g: Path, role: str, transcript) -> None:
    f = Path(str(transcript or ""))
    if not str(transcript or "") or not f.is_file():
        return
    seen = R.load(g / SEEN, {})
    with f.open("rb") as fh:
        fh.seek(seen.get(str(f), 0))
        data = fh.read()
    done = data[:data.rfind(b"\n") + 1]
    turns = chat_turns(done.decode(errors="replace").splitlines())
    prompter = "user" if ids.CHAT_ROLE.fullmatch(role) else "app"

    def go(c):
        c.execute("BEGIN IMMEDIATE")
        for uid, who, at in turns:
            ids.message(c, uid, str(f), prompter if who == "user" else f"agent:{role}", at)
    if turns:
        comments.indexed(g, go)
    disk.save(g / SEEN, json.dumps({**seen, str(f): seen.get(str(f), 0) + len(done)}))


def last_change(g: Path) -> int:
    if not (g / "ai_sloth.db").exists():
        return 0
    import db
    return db.with_task(g, lambda c: c.execute("SELECT coalesce(max(rowid), 0) FROM changes").fetchone()[0])


def mark_words_seen(g: Path, role: str) -> None:
    with locked(g):
        R.save_json(g / WORDS_SEEN, {**R.load(g / WORDS_SEEN, {}), role: last_change(g)})


def word_news(g: Path, role: str) -> str:
    if not (g / "ai_sloth.db").exists():
        return ""
    import db
    with locked(g):
        seen, top = R.load(g / WORDS_SEEN, {}), last_change(g)
        changed = db.with_task(g, lambda c: [(r["address"][5:], r["action"]) for r in db.rows(
            c, "SELECT address, action FROM changes WHERE rowid > ? AND rowid <= ? AND by = 'user' AND address LIKE 'word:%' ORDER BY rowid",
            (seen[role], top))]) if role in seen else []
        if seen.get(role) != top:
            R.save_json(g / WORDS_SEEN, {**seen, role: top})
    meanings = {w["word"]: w["meaning"] for w in db.list_words(g)} if changed else {}
    added, gone = ({w for w, action in changed if action == a} for a in ("create", "delete"))
    return "\n".join(f"Word: {w} {'means' if w in added else 'now means'} {meanings[w]}." if w in meanings else f"Word: {w} is off the word list."
                     for w in dict.fromkeys(w for w, _ in changed) if w in meanings or w in gone)


def guidelines_of(g: Path, role: str) -> dict:
    session = (R.load(g / "group.json", {}).get("agents") or {}).get(role) or {}
    try:
        return {pad["name"]: rules.text_of(pad) for pad in rules.for_step(session.get("step"))}
    except (OSError, ValueError) as e:
        print(f"the guidelines could not be read: {e}", file=sys.stderr)
        return {}


def guideline_news(g: Path, role: str) -> str:
    now = {name: hashlib.sha256(text.encode()).hexdigest() for name, text in guidelines_of(g, role).items()}
    if not now:
        return ""
    with locked(g):
        every = R.load(g / GUIDELINES_SEEN, {})
        seen = every.get(role, now)
        if every.get(role) != now:
            R.save_json(g / GUIDELINES_SEEN, {**every, role: now})
    return "\n".join([*(f"Guideline: the user changed {name}. Read it again with mcp__notepad__guidelines before you go on; it replaces the "
                        "one you had." for name in now if seen.get(name) != now[name]),
                      *(f"Guideline: {name} no longer applies to this session." for name in seen if name not in now)])


def after_compaction(g: Path, role: str) -> str:
    names = ", ".join(name for name in guidelines_of(g, role) if name != "Session rules")
    again = (f"Before you plan, write or review code, read these guidelines in full again with mcp__notepad__guidelines: {names}. "
             if names else "")
    return (f"This chat was just shortened: what you read earlier is now only a summary. {again}Load a skill again before you rely on it. "
            f"{work_mode.message_line(g)}")


def hook(g, role, event):
    if event.get("hook_event_name") == "SessionStart":
        return json.dumps({"hookSpecificOutput": {"hookEventName": "SessionStart", "additionalContext": after_compaction(Path(g), role)}})
    if ids.CHAT_ROLE.fullmatch(role):
        live_steps.record(Path(g), role, event)
    if ids.CHAT_ROLE.fullmatch(role) and event.get("hook_event_name") == "UserPromptSubmit":
        record_receipts(g, role, event.get("prompt"))
    track_jobs(g, role, event)
    track_agents(g, role, event)
    if event.get("hook_event_name") in ("UserPromptSubmit", "Stop"):
        record_messages(g, role, event.get("transcript_path"))
    if ids.CHAT_ROLE.fullmatch(role) and event.get("hook_event_name") == "UserPromptSubmit":
        mark_asked(g, role, event.get("prompt"))
    if ids.CHAT_ROLE.fullmatch(role) and event.get("hook_event_name") == "Stop":
        answer_to_chat(g, role, event.get("last_assistant_message"))
    if event.get("hook_event_name") == "UserPromptSubmit":
        handed(g, role, event.get("prompt"))
        waiting = "\n".join(x for x in (comments.take_delivered(g, role), word_news(g, role), guideline_news(Path(g), role),
                                        progress_items.answers_waiting(g, role)) if x)
        if waiting:
            return json.dumps({"hookSpecificOutput": {"hookEventName": "UserPromptSubmit", "additionalContext": waiting}})
    due = after_tool(g, role, event) if event.get("hook_event_name") == "PostToolUse" else ""
    return json.dumps({"hookSpecificOutput": {"hookEventName": "PostToolUse", "additionalContext": due}}) if due else ""


def main(argv):
    if len(argv) == 3 and argv[0] == "hook":
        try:
            event = json.loads(sys.stdin.read() or "{}")
        except ValueError:
            event = {}
        out = hook(Path(argv[1]), argv[2], event if isinstance(event, dict) else {})
        if out:
            print(out)
        return 0
    if len(argv) == 3 and argv[0] == "close":
        close_agents(Path(argv[1]), argv[2])
        return 0
    print(HELP, file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
