#!/usr/bin/env python3
"""The task's notepad as tools of a session's own (ai_sloth tasks): read it, write an entry, change an entry; the
user's global notepads (rules.py), which a session only reads; and the task's saved secrets, used but never shown.
A small tool server over standard input and output (Model Context Protocol: one JSON message per line). It holds no
rules of its own: every task notepad call runs `group.sh pad`, so the shell command and the tools can never disagree.

  notepad_mcp.py <group.sh> <issue> <role>"""
import base64
import json
import os
import re
import signal
import subprocess
import sys
from pathlib import Path
from urllib.parse import quote, quote_plus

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
     "description": "Put a short note on the task (the window's Notes), on the task as a whole or on one line of its code. Notes are informal "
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
    {"name": "delete_comment",
     "description": "Delete an info comment you wrote, when it is no longer useful. Review comments are never deleted: they end resolved, closed or cancelled.",
     "inputSchema": {"type": "object", "required": ["id"], "properties": {"id": TEXT}}},
    {"name": "mark_resolved_by_ai",
     "description": "After you fixed what a comment says, mark it resolved by AI, saying what you changed. The user accepts or reopens it; "
                    "only the user resolves or closes a comment.",
     "inputSchema": {"type": "object", "required": ["id", "body"], "properties": {"id": TEXT, "body": {**TEXT, "description": "What you changed"}}}},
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
    {"name": "send_message",
     "description": "Post a note in the chat, where the user reads it. With reply_to it answers that message of the user's.",
     "inputSchema": {"type": "object", "required": ["text"], "properties": {
         "text": {**TEXT, "description": "The note, in the note form"}, "reply_to": {**TEXT, "description": "As u12"}}}},
    {"name": "say",
     "description": "Coordinator: put words you would type in your terminal where the user sees them, in the chat as a quiet line "
                    "under 'The coordinator said'. Any markdown, no note form. It is not the answer to a message: that is still a note.",
     "inputSchema": {"type": "object", "required": ["text"], "properties": {
         "text": {**TEXT, "description": "Your words, as markdown, 4000 characters at most"},
         "reply_to": {**TEXT, "description": "The user's message they follow, as u12"}}}},
    {"name": "send_diagram",
     "description": "Post a note with a Mermaid diagram in the chat; flowchart, state, class and ER diagrams open as whiteboards.",
     "inputSchema": {"type": "object", "required": ["mermaid", "caption"], "properties": {
         "mermaid": {**TEXT, "description": "The diagram, starting with its type (flowchart TD ...)"},
         "caption": {**TEXT, "description": "The note under it, in the note form"}, "reply_to": {**TEXT, "description": "As u12"}}}},
    {"name": "ask_approval",
     "description": "Put up an approval card in the chat; only the user can approve it. The card is the JSON the Approval cards section describes.",
     "inputSchema": {"type": "object", "required": ["card"], "properties": {
         "card": {"type": "object"}, "reply_to": {**TEXT, "description": "As u12"}}}},
    {"name": "submit_review",
     "description": "A review the user reads in the window: a summary, and one comment on diff lines per finding.",
     "inputSchema": {"type": "object", "required": ["summary", "comments"], "properties": {
         "summary": TEXT,
         "comments": {"type": "array", "items": {"type": "object", "required": ["file", "line", "body"], "properties": {
             "file": TEXT, "line": {"type": "integer"}, "end_line": {"type": "integer"}, "body": TEXT,
             "severity": {"type": "string", "enum": ["blocker", "major", "minor", "info"]},
             "kind": {"type": "string", "enum": ["review", "lint", "info"]}, "rule": TEXT}}}}}},
    {"name": "write_report",
     "description": "Write a report or a plan as a page the user reads and comments on line by line. Markdown with Mermaid blocks; "
                    "it passes the chat notes' readability checks. Point to it as doc:<slug>.",
     "inputSchema": {"type": "object", "required": ["title", "markdown"], "properties": {
         "title": TEXT, "markdown": TEXT, "kind": {"type": "string", "enum": ["report", "plan"]}}}},
    {"name": "read_comments",
     "description": "The comments with their replies, status and who they are assigned to: all, or those on a report or plan "
                    "(doc:<slug>), on the code (code), or of one review (r2).",
     "inputSchema": {"type": "object", "properties": {"target": TEXT, "blocking": {"type": "boolean"},
                                                      "status": {"type": "string", "enum": ["open", "resolved", "resolved_by_ai", "closed"]}}}},
    {"name": "run_lint",
     "description": "Run the user's lint rules on the changed files (or the ones named); each finding becomes a lint comment.",
     "inputSchema": {"type": "object", "properties": {"files": {"type": "array", "items": TEXT}}}},
    {"name": "lint_repo",
     "description": "Check whole repo: run every lint rule that holds in a task repository (its global rules and those of its frameworks) "
                    "over all its files, not only the changed lines. Answers the findings and what could not be checked; the user sees "
                    "the same on the Rules page.",
     "inputSchema": {"type": "object", "properties": {"repo": {**TEXT, "description": "The repository's folder name, as app; all of them if left out"}}}},
    {"name": "run_checks",
     "description": "The Testing stage's check: lint, each changed repository's build script, and its changed test files.",
     "inputSchema": {"type": "object", "properties": {}}},
    {"name": "show_file",
     "description": "Open a file of the task in the window, at a line.",
     "inputSchema": {"type": "object", "required": ["path"], "properties": {"path": {**TEXT, "description": "As app/src/a.ts"}, "line": {"type": "integer"}}}},
    {"name": "stage_status",
     "description": "The task's stage, its sign-off, whether code may be edited, and what still holds it.",
     "inputSchema": {"type": "object", "properties": {}}},
    {"name": "list_secrets",
     "description": "The names of the secrets the user saved for this task (tokens, passwords, API keys), never their values. Use one with use_secret.",
     "inputSchema": {"type": "object", "properties": {}}},
    {"name": "use_secret",
     "description": "Run one shell command in the task's folder with only the named saved secrets loaded, each as a variable of its own name "
                    "(curl -H \"Authorization: Bearer $API_TOKEN\" https://...). It hands back the exit code and the output with every value "
                    "masked as [secret]; you never see a value. The first time a secret is used with a program, the user is asked with "
                    "an approval card and the call is refused until they approve; then call it again.",
     "inputSchema": {"type": "object", "required": ["names", "command"], "properties": {
         "names": {"type": "array", "items": TEXT, "description": "Saved secret names, from list_secrets"},
         "command": {**TEXT, "description": "One shell command line that uses them as $NAME"},
         "timeout": {"type": "integer", "minimum": 1, "maximum": 600, "description": "Seconds before it is stopped (120 if left out)"}}}},
    {"name": "open_terminal",
     "description": "Open a terminal as a named tab in the window's bottom panel, where the user sees it and can type too; with a command, "
                    "run it there. A name already open gets the command typed in. The command is judged as a Bash command is. The answer "
                    "says how to read its screen. At most 4 are open at once; close_terminal ends one.",
     "inputSchema": {"type": "object", "required": ["name"], "properties": {
         "name": {**TEXT, "description": "1 to 32 letters, digits and dashes, as dev-server"},
         "command": {**TEXT, "description": "One shell command line to run in it; a plain shell if left out"},
         "cwd": {**TEXT, "description": "The folder it starts in, inside the task's folder; yours if left out"}}}},
    {"name": "close_terminal",
     "description": "End a terminal open_terminal opened; its tab leaves the window.",
     "inputSchema": {"type": "object", "required": ["name"], "properties": {"name": TEXT}}},
    {"name": "sign_stage",
     "description": "Sign off the stage the task is at, saying what you checked. The user's stage card moves it on.",
     "inputSchema": {"type": "object", "required": ["stage", "what"], "properties": {"stage": {"type": "integer"}, "what": TEXT}}},
]
WINDOW = {"send_message", "say", "send_diagram", "ask_approval", "submit_review", "write_report", "read_comments", "run_lint", "run_checks", "lint_repo",
          "show_file", "stage_status", "sign_stage", "add_comment", "add_doc"}


def pad(group, issue, *args, verb="pad"):
    done = subprocess.run([group, verb, issue, *args], capture_output=True, text=True, timeout=120)
    return done.returncode == 0, (done.stdout if done.returncode == 0 else done.stderr or done.stdout).strip()


def guidelines(name):
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import rules
    pads = rules.notepads()
    if not name:
        return True, "The user's global notepads, A to Z:\n" + "\n".join(f"- {p['name']}" for p in pads)
    pad = next((p for p in pads if p["name"] == name), None)
    return (True, rules.text_of(pad)) if pad else (False, f"There is no global notepad called {name}. There are: {', '.join(p['name'] for p in pads)}.")


def forms(value):
    """A value as a command's output may carry it: plain, base64 (with and without padding, URL-safe too), URL-encoded,
    hex and JSON-escaped."""
    b = value.encode()
    out = {value, quote(value), quote(value, safe=""), quote_plus(value), b.hex(), b.hex().upper(), json.dumps(value)[1:-1]}
    for enc in (base64.b64encode(b).decode(), base64.urlsafe_b64encode(b).decode()):
        out |= {enc, enc.rstrip("=")}
    return out - {""}


def mask(text, values):
    for f in sorted({f for v in values if v for f in forms(v)}, key=len, reverse=True):
        text = text.replace(f, "[secret]")
    return text


def secret_values(g, names):
    """{name: value} as the task's secrets.sh loads them, held in this process only; an unreadable one is empty."""
    done = subprocess.run(["bash", "-c", 'source "$1" >/dev/null 2>&1; shift; for n; do printf "%s\\0" "${!n-}"; done', "_", str(g / "secrets.sh"), *names],
                          capture_output=True, text=True, timeout=60)
    return dict(zip(names, done.stdout.split("\0")))


def use_secret(group, issue, role, g, a):
    import cards
    names, command = a.get("names"), str(a.get("command") or "")
    if not isinstance(names, list) or not names or not all(isinstance(n, str) for n in names) or not command.strip():
        return False, "use_secret needs names (saved secret names, from list_secrets) and command (one shell command line using them as $NAME)."
    names, known = sorted(set(names)), cards.secret_names(g)
    if set(names) - known:
        return False, (f"No saved secret named {', '.join(sorted(set(names) - known))}. list_secrets gives the names; "
                       "ask the user in a note to add it (the window's Secrets, or ai_sloth secret add NAME).")
    cwd = (json.loads((g / "group.json").read_text()).get("cwd") or {})
    cwd = cwd.get(role) or cwd.get("coordinator")
    why = cards.shell_refusal(command, "", cwd, g, loaded=True)
    if why:
        return False, why
    ask = {(n, p) for n in names for p in cards.programs(command)} - cards.secret_uses(g)
    if ask & cards.secret_uses(g, ("rejected",)):
        return False, "The user rejected using these secrets with this program. Do not ask again; say in a note what you needed them for."
    if ask:
        import window
        card = {"type": "approval", "kind": "secret-use", "title": "Let a command use saved secrets",
                "why": "A session asks to run a program with saved secrets loaded. You see the names and the command, never the values.",
                "scope": "main issue", "what_will_happen": ["The program runs in the task folder with only the named secrets loaded.",
                                                            "Its output comes back with every secret value masked."],
                "exact": {"secrets": sorted({n for n, _ in ask}), "programs": sorted({p for _, p in ask}), "command": command}}
        ok, said = window.ask_approval(g, lambda *args, verb: pad(group, issue, *args, verb=verb), card, None)
        return False, (f"Not run yet: the user is asked to approve these secrets with {', '.join(card['exact']['programs'])} ({said.split(' is on')[0]}). "
                       "Call use_secret again once they approve." if ok else f"Not run: the approval card could not be shown. {said}")
    values = secret_values(g, names)
    if not all(values.get(n) for n in names):
        return False, f"Not run: {', '.join(n for n in names if not values.get(n))} could not be read. Ask the user in a note to check it in the window's Secrets."
    env = {k: v for k, v in os.environ.items() if k not in known} | values
    limit = min(max(int(a.get("timeout") or 120), 1), 600)
    try:
        p = subprocess.Popen(["bash", "-c", command], cwd=cwd, env=env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, start_new_session=True)
        try:
            out, said = p.communicate(timeout=limit)[0], f"exit {p.returncode}"
        except subprocess.TimeoutExpired:
            os.killpg(p.pid, signal.SIGKILL)
            out, said = p.communicate()[0], f"stopped after {limit} s"
    except Exception as e:  # noqa: BLE001  only its kind: a message could carry what the command printed
        return False, f"use_secret could not run the command ({type(e).__name__})."
    text = mask(out.decode(errors="replace"), values.values())
    return p.returncode == 0, f"{said}\n{text[-20000:]}"


TERMINALS, TERM_NAME = 4, re.compile(r"[A-Za-z0-9-]{1,32}")


def hc(*args):
    """(worked, output or error) of one call to the terminal command, the one the sessions' prompt names."""
    import group_read as R
    try:
        done = subprocess.run([R.HC, *args], capture_output=True, text=True, timeout=30)
    except (OSError, subprocess.TimeoutExpired) as e:
        return False, f"the terminal command did not answer ({type(e).__name__})"
    return done.returncode == 0, (done.stdout if done.returncode == 0 else done.stderr or done.stdout).strip()


def opened(issue):
    """The names of the live terminals the task's sessions opened: <issue>-run-<name>, under the window's panel label."""
    ok, out = hc("ls", "--label", f"shell={issue}")
    try:
        found = json.loads(out).get("terminals", []) if ok else []
    except ValueError:
        found = []
    pre = f"{issue}-run-"
    return {t["name"][len(pre):] for t in found if str(t.get("name", "")).startswith(pre) and t.get("state", "live") == "live"}


def open_terminal(issue, role, g, a):
    import cards
    import group_read as R
    name, command, j = str(a.get("name") or ""), str(a.get("command") or ""), json.loads((g / "group.json").read_text())
    if not TERM_NAME.fullmatch(name) or name in {*(j.get("roles") or ["coordinator", "builder", "tester"]), "conversation"}:
        return False, "A terminal's name is 1 to 32 letters, digits and dashes, and not a session's name (coordinator, builder, tester)."
    homes = {Path(p).resolve() for p in (j.get("cwd") or {}).values() if p}
    cwd = Path((j.get("cwd") or {}).get(role) or (j.get("cwd") or {}).get("coordinator") or "/", str(a.get("cwd") or ".")).resolve()
    if not cwd.is_dir() or not homes & {cwd, *cwd.parents}:
        return False, f"cwd is a folder inside the task's folder ({', '.join(sorted(map(str, homes)))}); {cwd} is not."
    why = command.strip() and cards.shell_refusal(command, "", str(cwd), g)
    if why:
        return False, f"Nothing opened: {why}"
    full, now = f"{issue}-run-{name}", opened(issue)
    if name not in now:
        if len(now) >= TERMINALS:
            return False, f"{len(now)} terminals are open already ({', '.join(sorted(now))}); close one with close_terminal first."
        ok, said = hc("run", "--bg", "--no-parent", "--name", full, "--label", f"shell={issue}", "--label", f"by={role}", "--cwd", str(cwd), "bash")
        if not ok:
            return False, f"Not opened: {said}"
    if command.strip():
        ok, said = hc("send", full, command)
        if not ok:
            return False, f"Terminal {name} is open, but the command was not typed in: {said}"
    return True, (f"Terminal {name} is {'open' if name in now else 'opened'} in the window's panel{', running your command' if command.strip() else ''}. "
                  f"Read its screen with `{R.HC} read --lines 80 {full}`; type into it again with open_terminal.")


def close_terminal(issue, a):
    name = str(a.get("name") or "")
    if name not in opened(issue):
        return False, f"No terminal named {name} is open (open_terminal opens one)."
    ok, said = hc("rm", f"{issue}-run-{name}")
    return (True, f"Terminal {name} is ended; its tab leaves the window.") if ok else (False, f"Not closed: {said}")


def comment(group, issue, *args):
    """One comments.py call through group.sh comment, as the session."""
    return pad(group, issue, *args, verb="comment")


def call(group, issue, role, name, a):
    by = f"reviewer:{a['reviewer']}" if role == "tester" and a.get("reviewer") in ("thermos", "sonarqube") else f"agent:{role}"  # the tester runs the reviews
    if name == "update_doc":
        return pad(group, issue, "update", f"agent:{role}", str(a.get("slug", "")), str(a.get("text", "")), *([str(a["summary"])] if a.get("summary") else []), verb="doc")
    if name == "reply_to_comment":
        return comment(group, issue, "reply", str(a.get("id", "")), f"agent:{role}", str(a.get("body", "")))
    if name == "delete_comment":
        return comment(group, issue, "delete", str(a.get("id", "")), by)
    if name == "mark_resolved_by_ai":
        return comment(group, issue, "status", str(a.get("id", "")), f"agent:{role}", "resolved_by_ai", str(a.get("body", "")))
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    g = Path(os.environ.get("SHARED_SPACE_ROOT") or "~/.claude/shared-spaces").expanduser() / issue
    if name in ("progress_update", "progress_board", "set_reminder", "list_messages"):
        import activity
        return activity.tool(g, role, name, a)
    if name in ("add_note", "mark_note_done"):
        import task_docs
        row, why = (task_docs.note_add(g, f"agent:{role}", a.get("text"), a.get("file"), a.get("line")) if name == "add_note"
                    else task_docs.note_do(g, str(a.get("id", "")), "done"))
        return (True, f"note {row['id']} is {row['status']}: the user sees it under Notes") if row else (False, why)
    if name == "list_secrets":
        import cards
        found = sorted(cards.secret_names(g))
        return True, (f"Saved secrets you can use with use_secret: {', '.join(found)}" if found else
                      "No secrets are saved for this task. Ask the user in a note to add one (the window's Secrets, or ai_sloth secret add NAME).")
    if name == "use_secret":
        return use_secret(group, issue, role, g, a)
    if name == "open_terminal":
        return open_terminal(issue, role, g, a)
    if name == "close_terminal":
        return close_terminal(issue, a)
    if name in WINDOW:
        import window
        return window.tool(g, role, by, name, a, lambda *args, verb: pad(group, issue, *args, verb=verb))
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
