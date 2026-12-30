#!/usr/bin/env python3
HELP = """The task's documents as tools of a session's own (ai_sloth tasks): read them, write one, change one; the
user's Guidelines (rules.py), which a session only reads; and the task's saved secrets, used but never shown.
A small tool server over standard input and output (Model Context Protocol: one JSON message per line). It holds no
rules of its own: every task document call runs `group.sh pad`, so the shell command and the tools can never disagree.

  notepad_mcp.py <group.sh> <issue> <role>"""
import base64
import json
import os
import re
import subprocess
import sys
from pathlib import Path
from urllib.parse import quote, quote_plus

sys.path.insert(0, str(Path(__file__).resolve().parent))
import progress_items
import secret_values
import session_tools
import system
from run_group import run_group, run_here

TEXT ={"type": "string"}
TOOLS = [
    {"name": "read",
     "description": "Read the task's documents: every document with its id, who wrote it and its text. The user sees the same documents in the ai_sloth window. "
                    "With an address, only that document, heading or lines, each line after its number and a tab: point the user to a "
                    "line as doc:<slug>#L12. The numbers are not part of the text.",
     "inputSchema": {"type": "object", "properties": {
         "address": {**TEXT, "description": "doc:<slug>, doc:<slug>#<heading>, or lines as doc:<slug>#L12 or doc:<slug>#L12-L20"}}}},
    {"name": "write",
     "description": "Write a new task document, which the user reads in the ai_sloth window. Every report goes here "
                    "(build, test, review, an investigation), written as markdown. A remark on one line of code is an info comment instead (add_comment).",
     "inputSchema": {"type": "object", "required": ["title", "text"], "properties": {
         "title": {**TEXT, "description": "A short name for the document, 120 characters at most"},
         "text": {**TEXT, "description": "The document itself, as markdown"}}}},
    {"name": "edit",
     "description": "Replace the text of a task document you wrote (its id comes from read, or from what write answered). The user sees the new text.",
     "inputSchema": {"type": "object", "required": ["id", "text"], "properties": {
         "id": {**TEXT, "description": "The document's id, for example build-report"},
         "title": {**TEXT, "description": "A new title; leave out to keep the old one"},
         "text": {**TEXT, "description": "The whole new text, as markdown"}}}},
    {"name": "guidelines",
     "description": "Read the user's Guidelines: rules that hold in every task (code guidelines, planning guidelines and any "
                    "others the user keeps), A to Z; in a step, only the ones the user gave that step. With no name: their names. "
                    "With a name: that guideline's full text. Follow them. "
                    "Only the user changes them, in the ai_sloth window or on a card in an ai_sloth setup session.",
     "inputSchema": {"type": "object", "properties": {"name": {**TEXT, "description": "The guideline's name, as the list gives it"}}}},
    {"name": "add_doc",
     "description": "Write a document that belongs to the task (a design, a decision record, a how-to), as markdown or as an HTML web "
                    "page; the user reads it in the ai_sloth window, which draws Mermaid blocks in markdown. Point to it in chat as doc:<slug>.",
     "inputSchema": {"type": "object", "required": ["title", "text"], "properties": {
         "title": TEXT, "text": {**TEXT, "description": "The document, as markdown"},
         "summary": {**TEXT, "description": "One line on what it is for"},
         "folder": {**TEXT, "description": "A folder under the task's docs, as report/20261209; missing folders are made"},
         "format": {"type": "string", "enum": ["markdown", "html"], "description": "html: a web page (tables, colours, layout, inline "
                    "SVG); no script in it runs, so no Mermaid or animation there. Default markdown"}}}},
    {"name": "update_doc",
     "description": "Replace a task document's text (its slug comes from add_doc). The change is recorded with who made it.",
     "inputSchema": {"type": "object", "required": ["slug", "text"], "properties": {
         "slug": TEXT, "text": {**TEXT, "description": "The whole new text, as markdown"}, "summary": TEXT}}},
    {"name": "add_comment",
     "description": "Put a review comment on lines of the task's code, where the user sees it on the diff in the ai_sloth window. "
                    "One comment per finding. Point to it in chat as comment:<id>.",
     "inputSchema": {"type": "object", "required": ["file", "line", "body"], "properties": {
         "file": {**TEXT, "description": "The file, inside the task's folder, as app/src/a.ts"},
         "line": {"type": "integer", "description": "The first line the comment is about"},
         "end_line": {"type": "integer", "description": "The last line, when it covers several"},
         "body": {**TEXT, "description": "What is wrong and why, in plain words"},
         "severity": {"type": "string", "enum": ["blocker", "major", "minor", "info"]},
         "kind": {"type": "string", "enum": ["review", "lint", "info"], "description": "review (the default) and lint need a fix and an end state; "
                  "info is a remark that needs no action and can be deleted"},
         "rule": {**TEXT, "description": "The lint rule, if any"},
         "commit": {**TEXT, "description": "The commit the line numbers refer to; leave out for the files as they are now"},
         "reviewer": {"type": "string", "enum": ["thermos"], "description": "A Review session sets it when it writes as that review"}}}},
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
         "agent": {**TEXT, "description": "Your session's name (chat1), or chat1/<short-name> for a background agent"},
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
     "description": "Post a message in the chat, where the user reads it. With reply_to it answers that message of the user's; "
                    "with ask it also puts up one question card for all its questions and the 'waiting for you' pin; with chart it "
                    "draws a chart under the text; with images it shows screenshots under the text.",
     "inputSchema": {"type": "object", "required": ["text"], "properties": {
         "text": {**TEXT, "description": "Markdown, plain sentences by default, as 'Writing to the user in the chat' says. "
                  "The first line is the answer and the title. Name each thing in full: no ids (card a1, msg n15, "
                  "step1) and no labels that point back (case 1, option B, as above). Link what you mention (doc:<slug>, "
                  "its exact line as doc:<slug>#L12, app/a.ts:42, msg:u12, https://...) and end with a Sources list when you make claims from them. "
                  "With ask, the text says only what the user needs beside the card"},
         "reply_to": {**TEXT, "description": "As u12"},
         "chart": {"type": "object", "description": "Helps when the shape of numbers is the point (a trend, a big gap): "
                   "the picture JSON your prompt describes for group.sh note --with; a problem in it is refused, named"},
         "images": {"type": "array", "maxItems": 4, "items": TEXT,
                    "description": "Helps when the user should see it (a screenshot of the screen you changed): up to 4 png, jpg, "
                    "webp or gif files of 10 MB at most, inside the task's folder, as shots/after.png. Each shows as a thumbnail "
                    "that opens full size; a file outside the task's folder is refused"},
         "blocks": {"type": "array", "items": {"type": "object"},
                    "description": "Helps when a small piece of UI is easier to understand than text (an example in steps, before "
                    "and after, things to compare, a flow of work): the blocks to draw under the text, combined as you like, "
                    "listed under 'Building blocks' in your prompt. Buttons in it send the user's answer. A plain answer stays text"},
         "ask": {"type": "array", "minItems": 1, "maxItems": 4,
                 "description": "Helps for decisions only the user can make: the questions show numbered on one card and the 'waiting "
                 "for you' pin, and it is the only way their choices are collected. Ask together what you would ask together: "
                 "one message with every question, never one message per question. The answers come back as one message, "
                 "numbered to match",
                 "items": {"type": "object", "required": ["question"], "properties": {
                     "question": {**TEXT, "description": "One plain, short question"},
                     "why": {**TEXT, "description": "Why you ask: optional, one short line, only when not obvious"},
                     "changes": {**TEXT, "description": "What each answer changes: optional, one short line, only when not obvious"},
                     "if_no_answer": {**TEXT, "description": "What happens with no answer: optional, one short line, only when not "
                                      "obvious. Anything only the user may approve (a guarded edit, a commit, a push, a pull "
                                      "request, a message to customers) waits; a card that would do one of those is refused"},
                     "choices": {"type": "array", "minItems": 2, "maxItems": 6,
                                 "items": {**TEXT, "description": "1 to 12 words"}},
                     "answer": {"type": "string", "enum": ["one", "many", "text"],
                                "description": "one or many of the choices, or text the user types (no choices)"}}}}}}},
    {"name": "send_diagram",
     "description": "Post a message with a Mermaid diagram in the chat. Helps when several parts call each other, or a flow branches "
                    "or loops; flowchart, state, class and ER diagrams open as whiteboards. The user may edit the diagram and "
                    "send back their version as a message; continue from that version.",
     "inputSchema": {"type": "object", "required": ["mermaid", "caption"], "properties": {
         "mermaid": {**TEXT, "description": "The diagram, starting with its type (flowchart TD ...)"},
         "caption": {**TEXT, "description": "The message under it: its first line is the answer and the title; "
                     "it says what the diagram shows, never the same steps again"},
         "reply_to": {**TEXT, "description": "As u12"}}}},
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
     "description": "Write a report or a plan as a page the user reads and comments on line by line. Helps when an answer is longer "
                    "than a screen: send its doc:<slug> link in the message. Markdown with Mermaid blocks; it passes the chat notes' "
                    "readability checks. When it draws on code lines, documents, web pages, commits, logs or test runs, end it "
                    "with a Sources list linking each.",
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
    {"name": "lint_run",
     "description": "Run the app's lint check and the repository's own lint command (app/lint.json) and save the run; "
                    "answers only the findings that were not there when the task folder was made.",
     "inputSchema": {"type": "object", "properties": {"repository": {
         **TEXT, "description": "The repository's folder name, as app; every one changed in this step if left out"}}}},
    {"name": "browser",
     "description": "Drive ai_sloth's own browser to test through the real screens: open a URL, click or type into what a "
                    "visible label or a selector names, read the page's text, save a screenshot in the task folder (for "
                    "evidence), or read the page's console and network requests.",
     "inputSchema": {"type": "object", "required": ["action"], "properties": {
         "action": {"type": "string", "enum": ["open", "click", "type", "read", "screenshot", "console", "network"]},
         "target": {**TEXT, "description": "The URL for open; a visible label or a selector for click, type and read"},
         "text": {**TEXT, "description": "What to type, for type"}}}},
    {"name": "run_checks",
     "description": "The test check: lint, each changed repository's build script, and its changed test files.",
     "inputSchema": {"type": "object", "properties": {}}},
    {"name": "show_file",
     "description": "Open a file of the task in the window, at a line.",
     "inputSchema": {"type": "object", "required": ["path"], "properties": {"path": {**TEXT, "description": "As app/src/a.ts"}, "line": {"type": "integer"}}}},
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
    {"name": "push_back",
     "description": "When the user's choice works against your step's goal: a card saying what is wrong, why, a better option and what each "
                    "costs. Never a refusal: the user picks, and you carry on with what they pick. Keeping their choice is saved as a decision with your advice.",
     "inputSchema": {"type": "object", "required": ["request", "wrong", "why", "better", "cost_of_request", "cost_of_better"], "properties": {
         "request": {**TEXT, "description": "What the user asked for, in their words"},
         "wrong": {**TEXT, "description": "What is wrong with it"}, "why": {**TEXT, "description": "Why, against the step's goal"},
         "better": {**TEXT, "description": "The better option"},
         "cost_of_request": TEXT, "cost_of_better": TEXT,
         "confirm": {"type": "boolean", "description": "True for security or data loss: keeping the choice needs the typed words 'yes, I accept'"}}}},
    {"name": "skill_request",
     "description": "A card asking the user to install a skill into ai_sloth for a step, from a GitHub link to the skill's folder or a local folder. "
                    "Nothing is installed unless the user says yes.",
     "inputSchema": {"type": "object", "required": ["skill", "step_id", "reason"], "properties": {
         "skill": {**TEXT, "description": "https://github.com/<owner>/<repo>/tree/<branch or commit>/<path>, or a local folder with a SKILL.md"},
         "step_id": TEXT, "reason": {**TEXT, "description": "What the step needs it for"}}}},
    {"name": "add_word",
     "description": "Add words and their meanings to the task's word list: each term a newcomer could not guess (a real name from the product, "
                    "the code or the field, or a shorthand). Give one (word, meaning) or many (words). It is kept at once; a word already there gets the new meaning. Never a card.",
     "inputSchema": {"type": "object", "properties": {"word": TEXT, "meaning": TEXT,
                     "words": {"type": "array", "description": "Several at once", "items": {"type": "object", "required": ["word", "meaning"],
                                                                                          "properties": {"word": TEXT, "meaning": TEXT}}}}}},
    {"name": "add_error",
     "description": "Keep one line about a test, build, terminal or lint failure, with where its full output is. Point to it in chat as error:<id>. "
                    "Never paste the output itself.",
     "inputSchema": {"type": "object", "required": ["source", "summary"], "properties": {
         "source": {"type": "string", "enum": ["test", "build", "terminal", "lint"]},
         "summary": {**TEXT, "description": "One line, 200 characters at most"},
         "file": {**TEXT, "description": "The file it is in, when known"},
         "line": {"type": "integer", "description": "The line, when known"},
         "pointer": {**TEXT, "description": "Where the full output is: evidence:e-3, terminal:<id>#L40 or lint:<finding id>"}}}},
] + progress_items.TOOLS
TOOLS += session_tools.TOOLS
HIDDEN = {"reply_to_comment"}
OFFERED = [t for t in TOOLS if t["name"] not in HIDDEN]
ASKS = "ask-cards"
WINDOW = {"send_message", "send_diagram", "ask_approval", "submit_review", "write_report", "read_comments", "run_lint", "run_checks", "lint_repo",
          "show_file", "add_comment", "add_doc"}


def pad(group, issue, *args, verb="pad"):
    done = run_here(verb, issue, *args) if verb == "note" else run_group(verb, issue, *args, timeout=120)
    return done.returncode == 0, (done.stdout if done.returncode == 0 else done.stderr or done.stdout).strip()


def guidelines(name, step=None):
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import rules
    pads = rules.for_step(step)
    if not name:
        return True, "The user's Guidelines, A to Z:\n" + "\n".join(f"- {p['name']}" for p in pads)
    pad = next((p for p in pads if p["name"] == name), None)
    return (True, rules.text_of(pad)) if pad else (False, f"There is no guideline called {name}. There are: {', '.join(p['name'] for p in pads)}.")


def forms(value):
    b = value.encode()
    out = {value, quote(value), quote(value, safe=""), quote_plus(value), b.hex(), b.hex().upper(), json.dumps(value)[1:-1]}
    for enc in (base64.b64encode(b).decode(), base64.urlsafe_b64encode(b).decode()):
        out |= {enc, enc.rstrip("=")}
    return out - {""}


def mask(text, values):
    for f in sorted({f for v in values if v for f in forms(v)}, key=len, reverse=True):
        text = text.replace(f, "[secret]")
    return text


def use_secret(group, issue, role, g, a):
    import cards
    names, command = a.get("names"), str(a.get("command") or "")
    if not isinstance(names, list) or not names or not all(isinstance(n, str) for n in names) or not command.strip():
        return False, "use_secret needs names (saved secret names, from list_secrets) and command (one shell command line using them as $NAME)."
    names, known = sorted(set(names)), cards.secret_names(g)
    if set(names) - known:
        import db
        db.need_secrets(g, sorted(set(names) - known))
        return False, (f"No saved secret named {', '.join(sorted(set(names) - known))}. The window's Secrets now lists it as missing. "
                       "list_secrets gives the saved names; ask the user in a note to add it there (or ai_sloth secret add NAME).")
    cwd = (json.loads((g / "group.json").read_text(encoding="utf-8")).get("cwd") or {})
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
        ok, said = window.ask_approval(g, lambda *args, verb: pad(group, issue, *args, verb=verb), card, None, role)
        return False, (f"Not run yet: the user is asked to approve these secrets with {', '.join(card['exact']['programs'])} ({said.split(' is on')[0]}). "
                       "Call use_secret again once they approve." if ok else f"Not run: the approval card could not be shown. {said}")
    values = secret_values.load_secrets(g, names)
    if not all(values.get(n) for n in names):
        return False, f"Not run: {', '.join(n for n in names if not values.get(n))} could not be read. Ask the user in a note to check it in the window's Secrets."
    env = {k: v for k, v in os.environ.items() if k not in known} | values
    limit = min(max(int(a.get("timeout") or 120), 1), 600)
    try:
        p = subprocess.Popen([system.bash_program(), "-c", command], cwd=cwd, env=env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                             **system.detached())
        try:
            out, said = p.communicate(timeout=limit)[0], f"exit {p.returncode}"
        except subprocess.TimeoutExpired:
            system.stop_tree(p)
            out, said = p.communicate()[0], f"stopped after {limit} s"
    except Exception as e:
        return False, f"use_secret could not run the command ({type(e).__name__})."
    text = mask(out.decode(errors="replace"), values.values())
    return p.returncode == 0, f"{said}\n{text[-20000:]}"


TERMINALS, TERM_NAME = 4, re.compile(r"[A-Za-z0-9-]{1,32}")


def hc(*args):
    try:
        done = subprocess.run([*system.terminal_command(), *args], capture_output=True, encoding="utf-8", timeout=30)
    except (OSError, subprocess.TimeoutExpired) as e:
        return False, f"the terminal command did not answer ({type(e).__name__})"
    return done.returncode == 0, (done.stdout if done.returncode == 0 else done.stderr or done.stdout).strip()


def opened(issue):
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
    name, command, j = str(a.get("name") or ""), str(a.get("command") or ""), json.loads((g / "group.json").read_text(encoding="utf-8"))
    if not TERM_NAME.fullmatch(name) or name in (j.get("agents") or {}):
        return False, "A terminal's name is 1 to 32 letters, digits and dashes, and not a session's name (as chat1)."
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
        ok, said = hc("run", "--bg", "--no-parent", "--name", full, "--label", f"shell={issue}", "--label", f"by={role}", "--cwd", str(cwd), system.bash_program())
        if not ok:
            return False, f"Not opened: {said}"
        import comments
        import ids
        comments.indexed(g, lambda c: ids.terminal_opened(c, f"run-{name}", str(cwd), f"agent:{role}"))
    if command.strip():
        ok, said = hc("send", full, command)
        if not ok:
            return False, f"Terminal {name} is open, but the command was not typed in: {said}"
    return True, (f"Terminal {name} is {'open' if name in now else 'opened'} in the window's panel{', running your command' if command.strip() else ''}. "
                  f"Read its screen with `{system.shell_path(R.HC)} read --lines 80 {full}`; type into it again with open_terminal.")


def close_terminal(issue, role, g, a):
    name = str(a.get("name") or "")
    if name not in opened(issue):
        return False, f"No terminal named {name} is open (open_terminal opens one)."
    ok, said = hc("rm", f"{issue}-run-{name}")
    if ok:
        import comments
        import ids
        comments.indexed(g, lambda c: ids.terminal_closed(c, f"run-{name}", f"agent:{role}"))
    return (True, f"Terminal {name} is ended; its tab leaves the window.") if ok else (False, f"Not closed: {said}")


def card_problems(options, recommended):
    p = []
    if not isinstance(options, list) or not 2 <= len(options) <= 4 or not all(isinstance(o, str) and o.strip() for o in options):
        p.append("A card shows 2 to 4 options, each a plain line.")
    elif recommended is not None and recommended not in options:
        p.append("The recommendation is one of the options, or left out when there is none.")
    return p


def context_problems(context: object, options: list) -> str:
    c = context if isinstance(context, dict) else {}
    changes = c.get("changes")
    if not all(isinstance(c.get(k) or "", str) for k in ("about", "why")):
        return "about and why are plain text, or left out."
    if isinstance(changes, list) and len(changes) == len(options) and all(isinstance(x, str) and x.strip() for x in changes):
        return ""
    return "Add changes: one line per option, in the options' order, saying what that answer changes. Then send the card again."


def put_card(g, role, kind, title, body, options, recommended=None, confirm=False, context=None):
    bad = card_problems(options, recommended) or [context_problems(context, options)]
    if any(bad):
        return False, " ".join(bad)
    import disk
    d = g / ASKS
    d.mkdir(exist_ok=True)
    with disk.locked(d / ".lock"):
        cid = f"a{len(list(d.glob('a*.json'))) + 1}"
        card = {"id": cid, "kind": kind, "by": f"agent:{role}", "at": disk.now(), "title": title, "body": body, "options": options,
                "about": (context.get("about") or "").strip(), "why": (context.get("why") or "").strip(), "changes": [x.strip() for x in context["changes"]],
                **({"recommended": recommended} if recommended else {}), "confirm": bool(confirm), "answer": None}
        if not system.WINDOWS:
            os.mkfifo(d / f"{cid}.wait")
        (d / f"{cid}.json").write_text(json.dumps(card, indent=1, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    return True, f"Card {cid} waits for the user's pick in the chat; this call returns their answer."


WAITING = re.compile(r"Card (a\d+) waits for the user's pick")


def answer_to(g: Path, cid: str) -> dict:
    return json.loads((g / ASKS / f"{cid}.json").read_text(encoding="utf-8")).get("answer") or {}


def answer_address(g: Path, cid: str) -> str:
    return system.browser_address(g.resolve() / ASKS / cid)


def wait_on_windows(g: Path, cid: str) -> None:
    from multiprocessing.connection import Listener

    with Listener(answer_address(g, cid), "AF_PIPE") as door:
        if not answer_to(g, cid):
            door.accept().close()


def wait_on_pipe_file(pipe: Path) -> None:
    try:
        with open(pipe) as fh:
            fh.read()
    finally:
        pipe.unlink(missing_ok=True)


def wait_answer(g, cid):
    if system.WINDOWS:
        wait_on_windows(g, cid)
    else:
        wait_on_pipe_file(g / ASKS / f"{cid}.wait")
    said = answer_to(g, cid).get("said")
    return f"The user answered card {cid}: {said}" if said else f"Card {cid} was closed with no answer."


def missing(a, keys):
    gone = [k for k in keys if not str(a.get(k) or "").strip()]
    return f"Needs {', '.join(gone)}." if gone else ""


def push_back(g, role, a):
    keys = ("request", "wrong", "why", "better", "cost_of_request", "cost_of_better")
    if missing(a, keys):
        return False, missing(a, keys)
    body = {k: str(a[k]).strip() for k in keys}
    options = [f"Keep your choice: {body['request']}", f"Take the advice: {body['better']}"]
    context = {"about": body["request"], "why": body["why"], "changes": [body["cost_of_request"], body["cost_of_better"]]}
    return put_card(g, role, "push_back", "Before we go on: a better way?", body, options, options[1], a.get("confirm") is True, context)


def skill_request(g, role, a):
    import skill_install as S
    if missing(a, ("skill", "step_id", "reason")):
        return False, missing(a, ("skill", "step_id", "reason"))
    skill = str(a["skill"]).strip()
    if not (S.LINK.fullmatch(skill) or (Path(skill).expanduser() / "SKILL.md").is_file()):
        return False, "skill is a GitHub link to a skill's folder (https://github.com/<owner>/<repo>/tree/<branch or commit>/<path>) or a local folder with a SKILL.md."
    body = {"skill": skill, "step_id": str(a["step_id"]), "reason": str(a["reason"])}
    context = {"about": f"The skill at {skill}, for the {body['step_id']} step", "why": body["reason"],
               "changes": [f"ai_sloth copies the skill in and adds it to the {body['step_id']} step", "Nothing is installed"]}
    return put_card(g, role, "skill_request", f"Install a skill for the {body['step_id']} step?", body, ["Install it", "Do not install it"], context=context)


def add_word(g, role, a):
    import db
    import sqlite3
    given = a.get("words") if isinstance(a.get("words"), list) else [a]
    pairs = [(str(x.get("word") or "").strip().lower(), str(x.get("meaning") or "").strip()) for x in given if isinstance(x, dict)]
    if not pairs or any(not w or not m for w, m in pairs):
        return False, "Give each word with its meaning: word and meaning, or words: [{word, meaning}, ...]."
    for word, meaning in pairs:
        try:
            db.add_word(g, word=word, meaning=meaning, by=f"agent:{role}", state="kept")
            db.add_change(g, f"agent:{role}", f"word:{word}", "create")
        except sqlite3.IntegrityError:
            db.change_word(g, word, meaning)
            db.add_change(g, f"agent:{role}", f"word:{word}", "update")
    return True, f"On the task's word list: {', '.join(w for w, _ in pairs)}. The user sees each meaning there and in notes that use it."


CARD_TOOLS = {"push_back": push_back, "skill_request": skill_request, "add_word": add_word}


def answer_skill_request(g: Path, body: dict, option: int) -> tuple:
    import skill_install
    if option != 1:
        return True, f"The user said no to installing {body['skill']}."
    ok, said = skill_install.install(body["skill"])
    if not ok:
        return False, said
    return True, f"{said} {skill_install.add_to_step(body['step_id'], skill_install.name_of(body['skill']))[1]}"


def answer_user_skill(g: Path, body: dict, option: int) -> tuple:
    import user_skills
    return user_skills.answer(g, body, option)


def answer_user_skill_restart(g: Path, body: dict, option: int) -> tuple:
    import user_skills
    return user_skills.answer_restart(g, body, option)


SKILL_ANSWERS = {"skill_request": answer_skill_request, "user_skill": answer_user_skill,
                 "user_skill_restart": answer_user_skill_restart}


def answer_card(g, cid, n, typed=""):
    import db
    import disk
    f = g / ASKS / f"{cid}.json"
    if not re.fullmatch(r"a\d+", cid) or not f.is_file():
        return False, f"There is no card {cid}."
    with disk.locked(g / ASKS / ".lock"):
        card = json.loads(f.read_text(encoding="utf-8"))
        b = card["body"]
        if card["answer"] is not None:
            return False, f"Card {cid} is already answered."
        if n == 0 and not typed.strip():
            return False, f"Card {cid} needs a comment, or one of options 1 to {len(card['options'])}."
        if not 0 <= n <= len(card["options"]):
            return False, f"Card {cid} has options 1 to {len(card['options'])}."
        if n == 0:
            said = f"You commented instead of picking: {typed.strip()}"
        elif card["kind"] == "push_back" and n == 1:
            if card["confirm"] and typed.strip().lower() != "yes, i accept":
                return False, "This choice risks security or data: type 'yes, I accept' to keep it."
            said = f"You chose {b['request']} over my advice {b['better']}."
            db.add_decision(g, what=b["request"], reason=said, advice=b["better"], by="user")
        elif card["kind"] == "push_back":
            said = f"You took the advice: {b['better']}."
            db.add_decision(g, what=b["better"], reason=b["why"], by="user")
        elif card["kind"] in SKILL_ANSWERS or card["kind"] in session_tools.ANSWERS:
            done, said = (SKILL_ANSWERS[card["kind"]](g, b, n) if card["kind"] in SKILL_ANSWERS
                          else session_tools.ANSWERS[card["kind"]](g, b, n, typed))
            if not done:
                return False, said
        else:
            return False, f"Card {cid} is a {card['kind']} card, which is not answered here."
        card["answer"] = {"option": n, "at": disk.now(), "said": said}
        f.write_text(json.dumps(card, indent=1, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    db.add_change(g, "user", f"card:{cid}", "update")
    if card["kind"] in ("plan", "cases") and n:
        picked = card["options"][n - 1] + (f": {typed.strip()}" if typed.strip() else "")
        db.add_activity(g, card["kind"], str(card.get("by", "")).removeprefix("agent:"), {"what": card["title"], "answer": picked, "points_to": f"card:{cid}"})
    if card["kind"] == "user_skill" and n == 1:
        import user_skills
        user_skills.ask_restart(g, b)
    return True, said


def comment(group, issue, *args):
    return pad(group, issue, *args, verb="comment")


def add_error(g: Path, role: str, a: dict) -> tuple:
    import comments
    import ids
    try:
        e = comments.indexed(g, lambda c: ids.error(c, f"agent:{role}", a.get("source"), a.get("summary"), a.get("file") or None,
                                                    a.get("line"), a.get("pointer") or None))
    except ValueError as why:
        return False, f"Not kept: {why}"
    return True, f"Kept as error:{e['handle']}."


def list_secrets(g: Path) -> tuple:
    import cards
    found = sorted(cards.secret_names(g))
    return True, (f"Saved secrets you can use with use_secret: {', '.join(found)}" if found else
                  "No secrets are saved for this task. Ask the user in a note to add one (the window's Secrets, or ai_sloth secret add NAME).")


def call(group, issue, role, name, a):
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import step_files
    g = Path(os.environ.get("SHARED_SPACE_ROOT") or "~/.claude/shared-spaces").expanduser() / issue
    step_id = (step_files.step_of(g, role) or {}).get("step_id")
    by = "reviewer:thermos" if step_id == "review" and a.get("reviewer") == "thermos" else f"agent:{role}"
    if name == "update_doc":
        return pad(group, issue, "update", f"agent:{role}", str(a.get("slug", "")), str(a.get("text", "")), *([str(a["summary"])] if a.get("summary") else []), verb="doc")
    if name == "reply_to_comment":
        return comment(group, issue, "reply", str(a.get("id", "")), f"agent:{role}", str(a.get("body", "")))
    if name == "delete_comment":
        return comment(group, issue, "delete", str(a.get("id", "")), by)
    if name == "mark_resolved_by_ai":
        return comment(group, issue, "status", str(a.get("id", "")), f"agent:{role}", "resolved_by_ai", str(a.get("body", "")))
    if name == "add_error":
        return add_error(g, role, a)
    if name in CARD_TOOLS:
        return CARD_TOOLS[name](g, role, a)
    if name in progress_items.NAMES:
        return progress_items.call(g, role, name, a)
    if name in session_tools.NAMES:
        return session_tools.call(g, role, name, a)
    if name in ("progress_update", "progress_board", "set_reminder", "list_messages"):
        import activity
        return activity.tool(g, role, name, a)
    if name == "list_secrets":
        return list_secrets(g)
    if name == "lint_run":
        import lint_run
        return lint_run.run(g, role, str(a.get("repository") or ""))
    if name == "browser":
        import browser_tool
        return browser_tool.run(g, a)
    if name == "use_secret":
        return use_secret(group, issue, role, g, a)
    if name == "open_terminal":
        return open_terminal(issue, role, g, a)
    if name == "close_terminal":
        return close_terminal(issue, role, g, a)
    if name in WINDOW:
        import window
        return window.tool(g, role, by, name, a, lambda *args, verb: pad(group, issue, *args, verb=verb))
    if name == "read" and a.get("address"):
        import task_docs
        doc, why = task_docs.at_address(g, str(a["address"]))
        return (True, "\n".join(f"{n}\t{line}" for n, line in enumerate(doc["text"].split("\n"), doc.get("line", 1)))) if doc else (False, why)
    if name == "read":
        return pad(group, issue)
    if name == "write":
        return pad(group, issue, role, "write", str(a.get("title", "")), str(a.get("text", "")))
    if name == "edit":
        return pad(group, issue, role, "edit", str(a.get("id", "")), str(a.get("title", "")), str(a.get("text", "")))
    if name == "guidelines":
        return guidelines(str(a.get("name") or ""), step_id)
    return False, f"There is no notepad tool called {name}."


def blocked_tools(issue: str, role: str) -> set:
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import step_files
    import steps
    g = Path(os.environ.get("SHARED_SPACE_ROOT") or "~/.claude/shared-spaces").expanduser() / issue
    step_id = (step_files.step_of(g, role) or {}).get("step_id")
    if not step_id:
        return set()
    spec = {t["name"] for t in json.loads((steps.ROOT / "app" / "tools.json").read_text(encoding="utf-8"))["tools"]}
    return spec - set((steps.load()[0].get(step_id) or {}).get("app_tools") or [])


def answer(group, issue, role, req):
    method, p = req.get("method"), req.get("params") or {}
    if method == "initialize":
        return {"protocolVersion": p.get("protocolVersion", "2024-11-05"), "capabilities": {"tools": {}},
                "serverInfo": {"name": "notepad", "version": "1"}}
    if method == "ping":
        return {}
    if method == "tools/list":
        blocked = blocked_tools(issue, role)
        return {"tools": [t for t in OFFERED if t["name"] not in blocked]}
    if method == "tools/call" and p.get("name") in blocked_tools(issue, role):
        text = f"This step's file does not list {p.get('name')} among its tools, so this session cannot use it."
        return {"content": [{"type": "text", "text": text}], "isError": True}
    if method == "tools/call":
        ok, text = call(group, issue, role, p.get("name"), p.get("arguments") or {})
        made = WAITING.match(text) if ok else None
        if made:
            text = wait_answer(Path(os.environ.get("SHARED_SPACE_ROOT") or "~/.claude/shared-spaces").expanduser() / issue, made.group(1))
        return {"content": [{"type": "text", "text": text}], "isError": not ok}
    raise LookupError(method)


def main(argv):
    if argv[1:2] == ["answer"] and len(argv) in (5, 6) and argv[4].isdigit():
        sys.path.insert(0, str(Path(__file__).resolve().parent))
        g = Path(os.environ.get("SHARED_SPACE_ROOT") or "~/.claude/shared-spaces").expanduser() / argv[2]
        ok, said = answer_card(g, argv[3], int(argv[4]), argv[5] if len(argv) == 6 else "")
        print(said)
        return 0 if ok else 1
    if len(argv) != 4:
        print(HELP, file=sys.stderr)
        return 2
    for line in sys.stdin:
        try:
            req = json.loads(line)
        except ValueError:
            continue
        if not isinstance(req, dict) or "id" not in req:
            continue
        try:
            out = {"result": answer(*argv[1:], req)}
        except LookupError as e:
            out = {"error": {"code": -32601, "message": f"unknown method: {e}"}}
        except Exception as e:
            out = {"error": {"code": -32603, "message": str(e)}}
        print(json.dumps({"jsonrpc": "2.0", "id": req["id"], **out}), flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
