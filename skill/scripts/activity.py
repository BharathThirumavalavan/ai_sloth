#!/usr/bin/env python3
"""Agent activity (ai_sloth tasks): the reply timer on the user's messages, the progress board and the reminders of
background agents.

A message of the user's waits for a reply (group_read.replied) for CLAUDE_GROUP_REPLY_LIMIT seconds. Past that, the
coordinator is pinged once for it, typed into its terminal (`hc send`); notes/nudged.jsonl keeps the messages done with.
The coordinator's hooks drive the timer: during a turn each tool call checks it, and a turn that ends with no reply
leaves a timer behind for the time still left.

  activity.py hook <group> <issue> <role>   a session's PostToolUse or Stop hook (the hook's input on stdin)
  activity.py ping <group> <issue>          ping the coordinator about each message waiting past the limit

The progress board is progress.jsonl, one row per update: {at, agent, parent, working_on, progress, from_message,
state}; the board is each agent's last row. A session is its role (builder); a background agent it starts is
<role>/<short-name>. reminders.json holds {agent: {every_s, parent, set_at, last_update}}: only background agents
have one, every 60 s at least, due once every_s passed since its last update. A due reminder reaches the agent
through its session's PostToolUse hook: the hook's agent_id (set inside a subagent only) is matched to the name the
agent gave in its first progress_update; before that, any subagent of that session not matched to another name gets it."""
import json
import re
import subprocess
import sys
import time
from pathlib import Path

import group_read as R
import stages

DONE = "notes/nudged.jsonl"
STATES = ("working", "idle", "done", "closed")
MESSAGE_ID = re.compile(r"[un]\d+")


def waiting(g):
    """The user's messages with no reply yet that the timer is not done with (group_read.unanswered rows)."""
    done = {r.get("n") for r in R.jsonl(g / DONE)}
    return [u for u in R.unanswered(R.jsonl(g / "inbox.jsonl"), R.jsonl(g / "talk-sent.jsonl"), R.now()) if u["n"] not in done]


def finish(g, n, **why):
    (g / "notes").mkdir(exist_ok=True)
    R.record(g, DONE, {"n": n, "at": R.now(), **why})


def ping(g, issue):
    """Type a reminder into the coordinator's terminal for each message waiting past the limit, once per message."""
    gs = Path(__file__).resolve().parent / "group.sh"
    with stages.locked(g, ".activity.lock"):
        late = [u for u in waiting(g) if u["late"]]
        if late and R.at_prompt(R.hc("read", f"{issue}-coordinator") or ""):
            return  # typed text would answer the question on its screen; a later tool call pings instead
        for u in late:
            if R.hc_ok("send", f"{issue}-coordinator", (
                    f"[reply timer] The user's message msg:u{u['n']} has had no reply for {u['waited']} s. Every message gets a reply: "
                    f"{gs} note {issue} coordinator ... re:{u['n']} (a status note for a status question). If the answer is not ready, "
                    "say where it stands now: ⏳ not started (why), ⏳ waiting for <who or what>, or ✅ done (where).")):
                finish(g, u["n"])


def on_stop(g, issue, said):
    """The coordinator ended its turn. Words in its terminal answer the messages waiting (the window shows them);
    with none, a timer pings it once the oldest message is past the limit."""
    left = waiting(g)
    if said.strip():
        for u in left:
            finish(g, u["n"], said=True)
    elif left:
        secs = max(1, int(R.REPLY_LIMIT) + 1 - max(u["waited"] for u in left))
        subprocess.Popen(["sh", "-c", f'sleep {secs}; exec "$0" "$@"', sys.executable, __file__, "ping", str(g), issue],
                         stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)


def reminders(g):
    return R.load(g / "reminders.json", {})


def save_reminders(g, rems):
    (g / "reminders.json").write_text(json.dumps(rems, indent=1) + "\n")


def update(g, role, agent, working_on, progress=None, from_message=None, state="working"):
    """Add a row to the progress board for the session or for a background agent it started. The row puts off the
    agent's next reminder; a done or closed agent is reminded no more."""
    agent, working_on = str(agent), " ".join(str(working_on).split())
    if agent != role and not re.fullmatch(rf"{role}/[\w.-]+", agent):
        return False, f"Write rows for {role}, or for {role}/<short-name>: a background agent you started."
    if not working_on:
        return False, "Say in one line what the agent is working on."
    if progress is not None and (type(progress) is not int or not 0 <= progress <= 100):
        return False, "progress is a whole number from 0 to 100, or left out."
    if from_message is not None and not MESSAGE_ID.fullmatch(str(from_message)):
        return False, "from_message is a message id such as u12 or n3, or left out."
    if state not in STATES:
        return False, f"state is one of {', '.join(STATES)}."
    at = R.now()
    R.record(g, "progress.jsonl", {"at": at, "agent": agent, "parent": None if agent == role else role, "working_on": working_on,
                                   "progress": progress, "from_message": from_message, "state": state})
    with stages.locked(g, ".activity.lock"):
        rems = reminders(g)
        if agent in rems:
            if state in ("done", "closed"):
                del rems[agent]
            else:
                rems[agent]["last_update"] = at
            save_reminders(g, rems)
    return True, "ok"


def board(g):
    """The progress board: each agent's last row, in the order the agents first showed up."""
    return list({r.get("agent"): r for r in R.jsonl(g / "progress.jsonl")}.values())


def set_reminder(g, role, agent, every_minutes):
    """Remind a background agent the session starts to update its progress, every so many minutes (1 at least)."""
    if not re.fullmatch(rf"{role}/[\w.-]+", str(agent)):
        return False, f"Reminders are for a background agent you start, named {role}/<short-name>; a session gets none."
    if type(every_minutes) not in (int, float) or every_minutes < 1:
        return False, "every_minutes is 1 at least."
    at = R.now()
    with stages.locked(g, ".activity.lock"):
        rems = reminders(g)
        rems[agent] = {"every_s": round(every_minutes * 60), "parent": role, "set_at": at, "last_update": at}
        save_reminders(g, rems)
    return True, f"{agent} is reminded every {every_minutes:g} min to call progress_update."


def list_messages(g, since_id=None, limit=50):
    """The chat's messages (group_read.messages) after since_id, the last limit of them."""
    ms = R.messages(g)
    ids = [m["id"] for m in ms]
    if since_id and since_id not in ids:
        return False, f"There is no message {since_id}."
    if type(limit) is not int or limit < 1:
        return False, "limit is a whole number, 1 at least."
    return True, json.dumps(ms[ids.index(since_id) + 1 if since_id else 0:][-limit:], ensure_ascii=False)


def tool(g, role, name, a):
    """One of the sessions' activity tools (notepad_mcp.py): (ok, its answer as text)."""
    if name == "progress_update":
        return update(g, role, a.get("agent", ""), a.get("working_on", ""), a.get("progress"), a.get("from_message"), a.get("state") or "working")
    if name == "progress_board":
        return True, json.dumps({"board": board(g), "messages": R.messages(g)[-30:]}, ensure_ascii=False)
    if name == "set_reminder":
        return set_reminder(g, role, a.get("agent", ""), a.get("every_minutes"))
    return list_messages(g, a.get("since_id"), a.get("limit", 50))


def remind(g, role, event):
    """Words for the background agent making this tool call: each progress update due from it, once per every_s."""
    aid = event.get("agent_id")
    if not aid or not (g / "reminders.json").exists():
        return ""
    with stages.locked(g, ".activity.lock"):
        rems = reminders(g)
        named = (event.get("tool_input") or {}).get("agent")
        mapped = event.get("tool_name") == "mcp__notepad__progress_update" and rems.get(named, {}).get("parent") == role
        if mapped:
            rems[named]["agent_id"] = aid
        taken, t = {r.get("agent_id") for r in rems.values()}, time.time()
        ours = [a for a, r in rems.items() if r.get("parent") == role
                and (r.get("agent_id") == aid or ("agent_id" not in r and aid not in taken))]
        due = [a for a in ours if t - R.epoch(max(rems[a]["last_update"], rems[a].get("asked_at", ""))) >= rems[a]["every_s"]]
        for a in due:
            rems[a]["asked_at"] = R.now()
        if mapped or due:
            save_reminders(g, rems)
    return " ".join(f"Progress update due for {a}: call progress_update." for a in due)


def hook(g, issue, role, event):
    """What a session's hook does with one event; returns the hook's output (empty: nothing to say)."""
    if role == "coordinator" and (g / "talk-sent.jsonl").exists():
        if event.get("hook_event_name") == "Stop":
            on_stop(g, issue, str(event.get("last_assistant_message") or ""))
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
