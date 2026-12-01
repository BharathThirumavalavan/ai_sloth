#!/usr/bin/env python3
"""Agent activity in ai_sloth tasks: the reply timer, the progress board, the reminders of background agents and the
Agent Smith log.
Usage: activity.py hook <group> <issue> <role> (the hook's input on stdin) | activity.py ping <group> <issue>"""
import json
import math
import re
import subprocess
import sys
import time
from pathlib import Path

import group_read as R
import stages

DONE = "notes/nudged.jsonl"
RETRY_S = 10
STATES = ("working", "idle", "done", "closed")


def locked(g):
    return stages.locked(g, ".activity.lock")


def background(role, agent):
    return bool(re.fullmatch(rf"{re.escape(role)}/[\w.-]+", str(agent)))


def waiting(g):
    done = {r.get("n") for r in R.jsonl(g / DONE)}
    notes, sent, updates = (R.jsonl(g / f) for f in ("inbox.jsonl", "talk-sent.jsonl", "progress.jsonl"))
    return [u for u in R.unanswered(notes, sent, R.now(), updates=updates) if u["n"] not in done]


def later(g, issue, secs):
    """A process of its own, so the ping outlives the hook."""
    subprocess.Popen(["sh", "-c", f'sleep {int(secs)}; exec "$0" "$@"', sys.executable, __file__, "ping", str(g), issue],
                     stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)


def retry(g, issue):
    stamp = g / "notes" / "ping-retry"
    if stamp.exists() and time.time() - stamp.stat().st_mtime < RETRY_S:
        return
    stamp.parent.mkdir(exist_ok=True)
    stamp.touch()
    later(g, issue, RETRY_S)


def ping(g, issue):
    if not any(u["late"] for u in waiting(g)):
        return
    if R.at_prompt(R.hc("read", f"{issue}-coordinator") or ""):
        return retry(g, issue)  # typed text would answer the question on its screen
    gs = Path(__file__).resolve().parent / "group.sh"
    with locked(g):
        for u in waiting(g):
            if u["late"] and R.hc_ok("send", f"{issue}-coordinator", (
                    f"[reply timer] Message msg:u{u['n']} has no reply in the chat after {u['waited']} s. Your terminal is not seen by the "
                    f"user. Post your answer as a chat note ({gs} note {issue} coordinator ... re:{u['n']}), or a progress_update with "
                    f"from_message u{u['n']}.")):
                (g / "notes").mkdir(exist_ok=True)
                R.record(g, DONE, {"n": u["n"], "at": R.now()})


def on_stop(g, issue):
    """Words in the coordinator's terminal are no reply, so a message still waiting keeps its timer."""
    left = waiting(g)
    if left:
        later(g, issue, max(1, int(R.REPLY_LIMIT) + 1 - max(u["waited"] for u in left)))


def reminders(g):
    return R.load(g / "reminders.json", {})


def update(g, role, agent, working_on, progress=None, from_message=None, state="working"):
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
                                   "progress": progress, "from_message": from_message, "state": state})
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
    """Each agent's last row, in the order the agents first showed up."""
    return list({r.get("agent"): r for r in R.jsonl(g / "progress.jsonl")}.values())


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
    """An agent's hook id arrives only in the answer to the Agent call that starts it, or in its own progress_update."""
    args, aid = event.get("tool_input") or {}, event.get("agent_id")
    if aid:
        return event.get("tool_name") == "mcp__notepad__progress_update" and args.get("agent") in rems and tie(rems, args["agent"], aid)
    answer = event.get("tool_response")
    new = answer.get("agentId") if isinstance(answer, dict) and event.get("tool_name") in ("Agent", "Task") else None
    named = [a for a in rems if "agent_id" not in rems[a] and a in str(args.get("prompt", ""))]
    return bool(new) and len(named) == 1 and tie(rems, named[0], new)


def remind(g, role, event):
    """A reminder not tied to a hook id yet reaches any subagent not tied to another agent."""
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


def smith_answered(g, role, event):
    """An Agent Smith question a session or its helper asked, with the answer the tool handed back, or why the call
    failed: smith.jsonl."""
    if not str(event.get("tool_name", "")).endswith("__ask_agent_smith"):
        return
    row = {"at": R.now(), "role": role, "q": str((event.get("tool_input") or {}).get("message", ""))}
    if event.get("hook_event_name") == "PostToolUseFailure":
        why = (str(event.get("error") or "").strip().splitlines() or ["the call failed"])[0]
        return R.record(g, "smith.jsonl", {**row, "a": None, "failed": why[:200]})
    a = event.get("tool_response")
    a = a.get("content", a) if isinstance(a, dict) else a
    a = "\n\n".join(str(x.get("text", "")) for x in a if isinstance(x, dict)) if isinstance(a, list) else a
    R.record(g, "smith.jsonl", {**row, "a": a if isinstance(a, str) else json.dumps(a)})


TAG, PREFIX = re.compile(r"</?hc\b[^>]*>"), re.compile(r"^(?:\[(?:group|from the) [^\]]*\]\s*)+")


def handed(g, role, prompt):
    """Work reaches a builder or tester typed into its terminal ([group t1] BUILD Point 3 ...), seen by no task file:
    each such message becomes its progress board row, which the window reads as what the session is on."""
    line = PREFIX.sub("", next((x.strip() for x in TAG.sub("", str(prompt or "")).splitlines() if x.strip()), ""))
    if line and not line.startswith(("<", "You are the ")):
        update(g, role, role, line[:200])


def hook(g, issue, role, event):
    if event.get("hook_event_name") == "UserPromptSubmit" and role != "coordinator":
        handed(g, role, event.get("prompt"))
    if event.get("hook_event_name") in ("PostToolUse", "PostToolUseFailure"):
        smith_answered(g, role, event)
    if role == "coordinator" and (g / "talk-sent.jsonl").exists():
        if event.get("hook_event_name") == "Stop":
            on_stop(g, issue)
        else:
            ping(g, issue)
    due = remind(g, role, event) if event.get("hook_event_name") == "PostToolUse" else ""
    return json.dumps({"hookSpecificOutput": {"hookEventName": "PostToolUse", "additionalContext": due}}) if due else ""


def main(argv):
    if len(argv) == 4 and argv[0] == "hook":
        try:
            event = json.loads(sys.stdin.read() or "{}")
        except ValueError:
            event = {}
        out = hook(Path(argv[1]), argv[2], argv[3], event if isinstance(event, dict) else {})
        if out:
            print(out)
        return 0
    if len(argv) == 3 and argv[0] == "ping":
        ping(Path(argv[1]), argv[2])
        return 0
    print(__doc__, file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
