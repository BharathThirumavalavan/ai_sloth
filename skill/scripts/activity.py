#!/usr/bin/env python3
"""Agent activity (ai_sloth tasks): the reply timer on the user's messages.

A message of the user's waits for a reply (group_read.replied) for CLAUDE_GROUP_REPLY_LIMIT seconds. Past that, the
coordinator is pinged once for it, typed into its terminal (`hc send`); notes/nudged.jsonl keeps the messages done with.
The coordinator's hooks drive the timer: during a turn each tool call checks it, and a turn that ends with no reply
leaves a timer behind for the time still left.

  activity.py hook <group> <issue> <role>   a session's PostToolUse or Stop hook (the hook's input on stdin)
  activity.py ping <group> <issue>          ping the coordinator about each message waiting past the limit"""
import json
import subprocess
import sys
from pathlib import Path

import group_read as R
import stages

DONE = "notes/nudged.jsonl"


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


def hook(g, issue, role, event):
    """What a session's hook does with one event; returns the hook's output (empty: nothing to say)."""
    if role == "coordinator" and (g / "talk-sent.jsonl").exists():
        if event.get("hook_event_name") == "Stop":
            on_stop(g, issue, str(event.get("last_assistant_message") or ""))
        else:
            ping(g, issue)
    return ""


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
