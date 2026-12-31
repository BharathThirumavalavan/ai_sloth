# Architecture

ai_sloth has three main parts: the desktop window, the session engine, and a task folder that stores shared work
records. Claude Code sessions do the AI work. ai_sloth's own terminal host keeps their terminals alive.

## Runtime map

```mermaid
flowchart LR
    U[User] --> UI[Electron renderer]
    UI --> P[preload API]
    P --> M[Electron main process]
    M --> B[Python bridge]
    B --> H[Terminal host: ptyhost.js, hc]
    H --> S[Sessions, one per + start]
    S --> G[group.sh and task records]
    S --> R[User's repositories]
    G --> F[Task folder]
    F --> B
    R --> B
```

The command `desktop/ai_sloth` resolves the task ID and working folder. It checks the preset with
`skill/scripts/settings.py`, calls `skill/scripts/group.sh team` to write the task's `group.json`, then opens
`desktop/main.js` on that task's folder. With a folder only, `main.js` opens the folder's start page instead
(`desktop/start_pages.js`). No session starts with the task. A preset only adds connections: the MCP
servers the task's sessions may use.

## Linux, macOS and Windows

The engine and the command are Python. `desktop/ai_sloth`, `skill/scripts/group.sh` and `skill/scripts/hc` are
launchers of a few lines around `desktop/cli.py`, `group.py` and `ptyctl.py`, kept because sessions and people call them
by those names; Windows terminals use `desktop/ai_sloth.cmd`. The app itself starts the Python directly.

What differs between the systems belongs in two files:

| File | Used by | Holds |
|---|---|---|
| `skill/scripts/system.py` | Python | Where Python is, the terminal host's address, file locks, stopping programs, the bash to use, how a path is written in a command or a permission rule |
| `desktop/systems.js` | The window | The same for Electron, and how a `.cmd` program is started |

`skill/scripts/app_paths.py` finds this copy's engine, Python and Electron. On Windows, sessions run their commands in
Git for Windows' bash with Claude Code's PowerShell tool off, because the guard in `skill/scripts/cards.py` understands
bash commands only.

## Sessions

The + in Sessions lists the session types: Normal, Brainstorm, Research, Root cause, Plan, Build, Test, Review and
Write-up. Each type is a file in `skill/steps/`, checked by `skill/scripts/steps.py` against
`skill/schema/step.schema.json`. The user can add their own types in Settings › Steps.

The start dialog asks for a name, a model, an effort, whether the session may change code, and a handoff to start
from. The type's own model, effort and May change code are the defaults. The bridge's `helper_new` runs
`group.sh helper new`, which names the session `chat1`, `chat2` and so on and starts it with its type's instructions
and tools. Only a session that may change code gets the Edit and Write tools, and it changes code only after the user
approves its plan card.

Sessions are grouped Needs you, Ready to review, Working and Done, in the side bar and on the Sessions board. Each
board card has a Terminal button and a Progress button. Progress opens that session's goal checks with their proof,
its decisions, its parked items, and its work: one line per change, with notes, approvals and allowed calls folded.
An item the session assumed has an answer field; the answer reaches the session at once, or at its next prompt.

A session writes its handoff to `docs/handoffs/<session>.md`, with the headings in `skill/schema/handoff.json`. The
handoff shows in the chat with Open and Send to: a new session of any type, or one already running. Ending a session
asks first whether to write its handoff.

When a session writes its handoff, ends or is stopped, its chat shows a Parked card with the items it set aside, four
at a time. Each item can be dropped, given to a new session as its goal, or made a new task. A decided item does not
come back.

## Chat and actions

The renderer in `desktop/renderer/` calls the narrow API in `desktop/preload.js`. The main process checks that each
request names a command in its `COMMANDS` list, then sends it to `desktop/bridge.py` as one JSON line. The bridge reads
the task through `skill/scripts/group_read.py` and the other engine scripts.

Messages, comments, Ask in chat and card answers go only to a session. With no session open, the window asks which
one. The bridge types the line into the session's terminal and appends it to `talk-sent.jsonl`. A plain reply
answers that session's oldest open question. Sessions answer with notes (`group.sh note`, or the `send_message` tool), which the engine checks and appends to `inbox.jsonl`.

A session's diagram can open as a whiteboard. Send to session posts the user's edited version back to the session
whose chat holds it, as the user's message.

The chat has @ mentions that insert addresses such as `doc:<slug>#L12`, `file:<path>#L42` and `comment:<id>`. The
address forms are listed in `skill/schema/address.json`; the window shows each one as a link to that exact spot.

Question answers and approval cards are different actions. A question answer goes back with its question number. An
approval card names one exact action, or commit, push and pull request steps the user can turn off one by one; the
bridge records the answer with a hash of the card's content in `card-answers.jsonl`, and `group.sh do` runs each
approved action once. Only card buttons approve: a typed "yes" approves nothing, and the plan card is the one way to approve a plan.

A command the guard counts as risky (a git command that moves a branch or makes a commit outside the card flow, a
change on GitHub, a write outside the task's folders, a global install) is not refused: the session raises a
risky-command card with the exact command, the folder, the risk, why the task needs it and how to undo it. Approve
once lets that exact command run one time in that folder; there is no allow always. Using secrets outside the secret
tools stays refused.

The main process owns operating-system features: windows, attachment copies, clipboard, external links, secrets,
terminals and watching the task folder for changes. The renderer gets no Node.js file or process access.

## Docs, Context and comments

| Thing | What it is | Code |
|---|---|---|
| Docs | The task's documents, reports, plans and handoffs, as Markdown | `skill/scripts/task_docs.py`, `desktop/renderer/taskdocs.js`, bridge `taskdoc_*` |
| Guidelines | Global notes every task and session follows, plus the lint rules; in the Context area | `skill/scripts/rules.py`, `desktop/renderer/pad.js`, bridge `notepad_*` |
| Dictionary | The task's words and their meanings, in the Context area; its + adds a word | `desktop/calls.py` `word_*`, `skill/scripts/session_tools.py` |
| Comments | Comments on diff lines, files or Docs, of kind review, lint or info | `skill/scripts/comments.py`, `desktop/renderer/comments.js` |

A review or lint comment needs an end state and may block Review while open. An info comment never blocks and needs
no action. Sessions reach these through the tool server `skill/scripts/notepad_mcp.py`.

A new session's prompt carries the task's words under "Words". A word added or a meaning changed in the Dictionary
reaches each running session once, at its next prompt. Submit review sends the review to the session at once.

Every guideline and lint rule warns by default: the edit goes through and the session tells the user once, one row
per rule, on the changed lines only. A rule refuses an edit only when the user set it to Blocks on the Rules page,
and a waiver covers every break of that rule at once (`skill/scripts/rules.py`, `skill/scripts/rule_gate.py`).

Lint runs the linters the user installed; ai_sloth never installs one. A linter that is not installed is named in
Rules › Run a lint check, in the lint report and in Settings › Lint, with the repository it could not check.

## Source control

The working folder is user-owned. ai_sloth does not create, copy or delete its repositories. The Source control view
reads Git status and diffs through `desktop/scm.py`.

The user can act on Git from the window: stage, unstage, discard, Stage block (one changed block in the diff), commit,
push, pull, branches, stash, tags and worktrees. These run only on the user's click, through the bridge's `scm_*`
commands.

Sessions cannot commit, push or open a pull request by hand: their permissions deny those commands and the guard
refuses them without an approved card. The user commits and pushes in Source control; Open pull request in a
repository's Commit menu pushes and opens its pull request, held while review comments on the code are open
(`skill/scripts/publish.py`).

The status bar lists the task's pull requests after the branch: "#<n>" for one, or a count that opens a menu. It holds
the ones opened from Source control plus the ones GitHub's API lists for the task's branches. The Tasks board card shows the same list.
A click opens one in the browser.

## Chat pictures

A note can carry a picture spec or a Mermaid diagram. `desktop/viz.py` checks two picture shapes before
`renderer/viz.js` draws them: a `flow` (boxes and arrows) and a `chart` (bars or lines). Treat that checker as the
source of truth for fields and limits.

## Module map

| Area | Main files | Job |
|---|---|---|
| Command and startup | `desktop/cli.py`, `skill/scripts/group.py`, `skill/scripts/settings.py`, `skill/scripts/session_prompt.py`, `skill/scripts/launch_session.py` | Picks the task, checks its preset, builds session prompts, starts, ends or resumes sessions |
| Session types | `skill/steps/`, `skill/scripts/steps.py`, `desktop/task_steps.py` | The session type files and the user's own types |
| Sessions | `desktop/calls.py`, `skill/scripts/handoffs.py`, `skill/scripts/parked.py`, `skill/scripts/progress_items.py` | Handoffs, parked items, each session's progress items and answers |
| Window boundary | `desktop/main.js`, `desktop/preload.js` | Owns windows and OS features; exposes a limited renderer API |
| Bridge | `desktop/bridge.py` | Answers the window's requests as JSON lines |
| Readers | `skill/scripts/group_read.py` | Reads chat records, questions, plans and session state |
| Approval rules | `skill/scripts/cards.py`, `skill/roles/approvals.md` | Card shapes, recorded answers, the guard on each tool call |
| Working mode | `skill/scripts/work_mode.py` | How freely Claude works. The guard reads the task's mode on each edit and refuses direct edits and shell commands that would change it; it is not a sandbox, and a script a session writes and runs can still reach any settings file |
| Yaana | `skill/scripts/yaana_link.py` | The only engine file that knows the separate Yaana application; off until the user turns it on, and a session starts without it when it fails |
| Source control | `desktop/scm.py`, `desktop/renderer/scm.js` | Git status, diffs and the user's Git actions |
| Terminals | `desktop/ptyhost.js`, `skill/scripts/ptyctl.py`, `skill/scripts/hc` | Keeps every session's terminal and the panel's plain terminals |
| Task database | `skill/scripts/db.py`, `skill/schema/task-db.sql`, `skill/schema/entities.sql` | Steps, decisions, words, entities |
| Files and pictures | `desktop/filetree.py`, `desktop/viz.py`, `desktop/renderer/files.js`, `desktop/renderer/viz.js` | Reads and edits the working folder's files; checks and draws chat pictures |
| Secrets | `desktop/secret_store.js`, `desktop/keyring_helper.py`, `skill/scripts/secret_values.py` | Saves values in the system's keyring and, where there is one, with GPG; loads them for one command |
| Systems | `skill/scripts/system.py`, `desktop/systems.js`, `skill/scripts/app_paths.py` | What differs between Linux, macOS and Windows |

## Where to look next

- [Storage and record formats](STORAGE.md) explains paths, files and record fields.
- [Desktop development](../desktop/README.md) lists desktop modules and development commands.
- [Role cards](../skill/roles/) and [session types](../skill/steps/) define what each session does;
  [approvals](../skill/roles/approvals.md) lists what needs the user's yes.
