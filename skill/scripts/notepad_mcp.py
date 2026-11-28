#!/usr/bin/env python3
"""The task's notepad as tools of a session's own (ai_sloth tasks): read it, write an entry, change an entry; and the
user's global notepads (rules.py), which a session only reads.
A small tool server over standard input and output (Model Context Protocol: one JSON message per line). It holds no
rules of its own: every task notepad call runs `group.sh pad`, so the shell command and the tools can never disagree.

  notepad_mcp.py <group.sh> <issue> <role>"""
import json
import os
import subprocess
import sys
from pathlib import Path

TEXT = {"type": "string"}
TOOLS = [
    {"name": "read",
     "description": "Read the task's notepad: every entry with its id, who wrote it and its text. The user sees the same notepad in the ai_sloth window.",
     "inputSchema": {"type": "object", "properties": {}}},
    {"name": "write",
     "description": "Put a new entry on the task's notepad, where the user reads it in the ai_sloth window. Every report goes here "
                    "(build, test, review, an investigation), written as markdown.",
     "inputSchema": {"type": "object", "required": ["title", "text"], "properties": {
         "title": {**TEXT, "description": "A short name for the entry, 120 characters at most"},
         "text": {**TEXT, "description": "The entry itself, as markdown"}}}},
    {"name": "edit",
     "description": "Replace the text of a notepad entry you wrote (its id comes from read, or from what write answered). The entry keeps its place; the user sees the new text.",
     "inputSchema": {"type": "object", "required": ["id", "text"], "properties": {
         "id": {**TEXT, "description": "The entry's id, for example n3"},
         "title": {**TEXT, "description": "A new title; leave out to keep the old one"},
         "text": {**TEXT, "description": "The whole new text, as markdown"}}}},
    {"name": "guidelines",
     "description": "Read the user's global notepads: guidelines that hold in every task (code guidelines, planning guidelines and any "
                    "others the user keeps), A to Z. With no name: their names. With a name: that notepad's full text. Follow them. "
                    "Only the user changes them, in the ai_sloth window.",
     "inputSchema": {"type": "object", "properties": {"name": {**TEXT, "description": "The notepad's name, as the list gives it"}}}},
    {"name": "add_note",
     "description": "Put a short note on the task's notepad, on the task as a whole or on one line of its code. Notes are informal "
                    "(a reminder, something to come back to); a finding that needs a fix is a review comment instead. Point to it in chat as note:<id>.",
     "inputSchema": {"type": "object", "required": ["text"], "properties": {
         "text": {**TEXT, "description": "The note, as markdown; its first line is its title"},
         "file": {**TEXT, "description": "A file inside the task's folder, as app/src/a.ts, when the note is about one line"},
         "line": {"type": "integer", "description": "That line"}}}},
    {"name": "mark_note_done",
     "description": "Mark a note done when what it says is handled.",
     "inputSchema": {"type": "object", "required": ["id"], "properties": {"id": {**TEXT, "description": "As n4"}}}},
    {"name": "add_doc",
     "description": "Write a markdown document that belongs to the task (a design, a decision record, a how-to); the user reads it in the "
                    "ai_sloth window, which draws Mermaid blocks. Point to it in chat as doc:<slug>.",
     "inputSchema": {"type": "object", "required": ["title", "text"], "properties": {
         "title": TEXT, "text": {**TEXT, "description": "The document, as markdown"},
         "summary": {**TEXT, "description": "One line on what it is for"}}}},
    {"name": "update_doc",
     "description": "Replace a task document's text (its slug comes from add_doc). The change is recorded with who made it.",
     "inputSchema": {"type": "object", "required": ["slug", "text"], "properties": {
         "slug": TEXT, "text": {**TEXT, "description": "The whole new text, as markdown"}, "summary": TEXT}}},
    # review comments (comments.py): findings on the task's code lines, which the user resolves, closes or assigns in the window
    {"name": "add_comment",
     "description": "Put a review comment on lines of the task's code, where the user sees it on the diff in the ai_sloth window. "
                    "One comment per finding. A blocker or major finding, and every lint break, blocks the Review stage until the user resolves it. "
                    "Point to it in chat as comment:<id>.",
     "inputSchema": {"type": "object", "required": ["file", "line", "body"], "properties": {
         "file": {**TEXT, "description": "The file, inside the task's folder, as app/src/a.ts"},
         "line": {"type": "integer", "description": "The first line the comment is about"},
         "end_line": {"type": "integer", "description": "The last line, when it covers several"},
         "body": {**TEXT, "description": "What is wrong and why, in plain words"},
         "severity": {"type": "string", "enum": ["blocker", "major", "minor", "info"]},
         "kind": {"type": "string", "enum": ["review", "lint", "info"], "description": "review (default) and lint need a fix and an end state; "
                  "info is a remark that needs no action: it never blocks and can be deleted"},
         "rule": {**TEXT, "description": "The lint rule or SonarQube rule, if any"},
         "commit": {**TEXT, "description": "The commit the line numbers refer to; leave out for the files as they are now"},
         "reviewer": {"type": "string", "enum": ["thermos", "sonarqube"], "description": "Set when you write as that review"}}}},
    {"name": "reply_to_comment",
     "description": "Answer a review comment: a question, or what you found.",
     "inputSchema": {"type": "object", "required": ["id", "body"], "properties": {"id": {**TEXT, "description": "As k12"}, "body": TEXT}}},
    {"name": "list_comments",
     "description": "The task's review comments, with their status (open, resolved, resolved_by_ai, closed) and who they are assigned to.",
     "inputSchema": {"type": "object", "properties": {"file": TEXT, "status": {"type": "string", "enum": ["open", "resolved", "resolved_by_ai", "closed"]},
                                                      "blocking": {"type": "boolean"}}}},
    {"name": "delete_comment",
     "description": "Delete an info comment you wrote, when it is no longer useful. Review comments are never deleted: they end resolved, closed or cancelled.",
     "inputSchema": {"type": "object", "required": ["id"], "properties": {"id": TEXT}}},
    {"name": "mark_resolved_by_ai",
     "description": "After you fixed what a comment says, mark it resolved by AI, saying what you changed. The user accepts or reopens it; "
                    "only the user resolves or closes a comment.",
     "inputSchema": {"type": "object", "required": ["id", "body"], "properties": {"id": TEXT, "body": {**TEXT, "description": "What you changed"}}}},
    # agent activity (activity.py): the progress board, reminders for background agents, and the chat's messages
    {"name": "progress_update",
     "description": "Say what you, or a background agent you started, are working on; the user sees it on the progress board. "
                    "A background agent writes as <session>/<short-name>, the name its session gave it.",
     "inputSchema": {"type": "object", "required": ["agent", "working_on"], "properties": {
         "agent": {**TEXT, "description": "Your session's name (builder), or builder/<short-name> for a background agent"},
         "working_on": {**TEXT, "description": "One line"},
         "progress": {"type": "integer", "minimum": 0, "maximum": 100},
         "from_message": {**TEXT, "description": "The message this work answers, as u12"},
         "state": {"type": "string", "enum": ["working", "idle", "done", "closed"]}}}},
    {"name": "progress_board",
     "description": "The progress board (each agent's last row, with who started it) and the last 30 chat messages.",
     "inputSchema": {"type": "object", "properties": {}}},
    {"name": "set_reminder",
     "description": "When you start a background agent: remind it to call progress_update every so many minutes. Background agents only.",
     "inputSchema": {"type": "object", "required": ["agent", "every_minutes"], "properties": {
         "agent": {**TEXT, "description": "<your session>/<short-name>, the name you gave the background agent"},
         "every_minutes": {"type": "number", "minimum": 1}}}},
    {"name": "list_messages",
     "description": "The chat's messages: {id, author, time, type, step, reply_to, is_replied, text}. Point to one as msg:<id>.",
     "inputSchema": {"type": "object", "properties": {
         "since_id": {**TEXT, "description": "Only the messages after this one, as u12"},
         "limit": {"type": "integer", "minimum": 1, "description": "The newest this many (50 if left out)"}}}},
]


def pad(group, issue, *args, verb="pad"):
    done = subprocess.run([group, verb, issue, *args], capture_output=True, text=True, timeout=30)
    return done.returncode == 0, (done.stdout if done.returncode == 0 else done.stderr or done.stdout).strip()


def guidelines(name):
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import rules
    pads = rules.notepads()
    if not name:
        return True, "The user's global notepads, A to Z:\n" + "\n".join(f"- {p['name']}" for p in pads)
    pad = next((p for p in pads if p["name"] == name), None)
    return (True, rules.text_of(pad)) if pad else (False, f"There is no global notepad called {name}. There are: {', '.join(p['name'] for p in pads)}.")


def comment(group, issue, *args):
    """One comments.py call through group.sh comment, as the session."""
    return pad(group, issue, *args, verb="comment")


def call(group, issue, role, name, a):
    by = f"reviewer:{a['reviewer']}" if role == "tester" and a.get("reviewer") in ("thermos", "sonarqube") else f"agent:{role}"  # the tester runs the reviews
    if name == "add_note":
        pin = [str(a.get("file", "")), str(a.get("line", ""))] if a.get("file") or a.get("line") else []
        return pad(group, issue, role, "note", str(a.get("text", "")), *pin)
    if name == "mark_note_done":
        return pad(group, issue, role, "done", str(a.get("id", "")))
    if name == "add_doc":
        return pad(group, issue, "add", f"agent:{role}", str(a.get("title", "")), str(a.get("text", "")), str(a.get("summary", "")), verb="doc")
    if name == "update_doc":
        return pad(group, issue, "update", f"agent:{role}", str(a.get("slug", "")), str(a.get("text", "")), *([str(a["summary"])] if a.get("summary") else []), verb="doc")
    if name == "add_comment":
        opts = [x for k in ("end_line", "severity", "kind", "rule", "commit") if a.get(k) not in (None, "")
                for x in (f"--{'end' if k == 'end_line' else k}", str(a[k]))]
        return comment(group, issue, "add", by, str(a.get("file", "")), str(a.get("line", "")), str(a.get("body", "")), *opts)
    if name == "reply_to_comment":
        return comment(group, issue, "reply", str(a.get("id", "")), f"agent:{role}", str(a.get("body", "")))
    if name == "list_comments":
        opts = [x for k in ("file", "status") if a.get(k) for x in (f"--{k}", str(a[k]))] + (["--blocking"] if a.get("blocking") else [])
        return comment(group, issue, "list", *opts)
    if name == "delete_comment":
        return comment(group, issue, "delete", str(a.get("id", "")), by)
    if name == "mark_resolved_by_ai":
        return comment(group, issue, "status", str(a.get("id", "")), f"agent:{role}", "resolved_by_ai", str(a.get("body", "")))
    if name in ("progress_update", "progress_board", "set_reminder", "list_messages"):
        sys.path.insert(0, str(Path(__file__).resolve().parent))
        import activity
        return activity.tool(Path(os.environ.get("SHARED_SPACE_ROOT") or "~/.claude/shared-spaces").expanduser() / issue, role, name, a)
    if name == "read":
        return pad(group, issue)
    if name == "write":
        return pad(group, issue, role, "write", str(a.get("title", "")), str(a.get("text", "")))  # "write": a title is never read as an action
    if name == "edit":
        return pad(group, issue, role, "edit", str(a.get("id", "")), str(a.get("title", "")), str(a.get("text", "")))
    if name == "guidelines":
        return guidelines(str(a.get("name") or ""))
    return False, f"There is no notepad tool called {name}."


def answer(group, issue, role, req):
    method, p = req.get("method"), req.get("params") or {}
    if method == "initialize":
        return {"protocolVersion": p.get("protocolVersion", "2024-11-05"), "capabilities": {"tools": {}},
                "serverInfo": {"name": "notepad", "version": "1"}}
    if method == "ping":
        return {}
    if method == "tools/list":
        return {"tools": TOOLS}
    if method == "tools/call":
        ok, text = call(group, issue, role, p.get("name"), p.get("arguments") or {})
        return {"content": [{"type": "text", "text": text}], "isError": not ok}
    raise LookupError(method)


def main(argv):
    if len(argv) != 4:
        print(__doc__, file=sys.stderr)
        return 2
    for line in sys.stdin:
        try:
            req = json.loads(line)
        except ValueError:
            continue
        if not isinstance(req, dict) or "id" not in req:
            continue  # a notification: nothing to answer
        try:
            out = {"result": answer(*argv[1:], req)}
        except LookupError as e:
            out = {"error": {"code": -32601, "message": f"unknown method: {e}"}}
        except Exception as e:  # noqa: BLE001  one bad call never ends the server
            out = {"error": {"code": -32603, "message": str(e)}}
        print(json.dumps({"jsonrpc": "2.0", "id": req["id"], **out}), flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
