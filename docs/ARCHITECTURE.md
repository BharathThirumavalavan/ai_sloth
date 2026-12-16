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
    H --> C[Coordinator session]
    C --> S[Step sessions and Q&A agent]
    C --> G[group.sh and task records]
    S --> R[User's repositories]
    G --> F[Task folder]
    F --> B
    R --> B
```

The command `desktop/ai_sloth` resolves the task ID and working folder. It calls `skill/scripts/group.sh team`, which
starts or resumes the coordinator, then opens `desktop/main.js` on that task's folder. A preset
(`skill/scripts/settings.py`) names the sessions, their role cards, models and effort, the steps and the side bar.

The built-in presets are `low` (one solo session), `medium` (coordinator, builder, tester) and `high` (the same three on
stronger settings). In an ai_sloth task only the coordinator starts at first. The other sessions start per step.

## Steps

A task starts as a plain chat with the coordinator. When the user picks a flow (Feature, Bug, Research) and a size
(Speedrun, Quest, Boss fight), `skill/scripts/stages.py` records the step list that `skill/flows.json` gives.

Each step is a file in `skill/steps/` (checked by `skill/scripts/steps.py` against `skill/schema/step.schema.json`).
`group.sh step-start` starts the step in its own session, named `step1`, `step2` and so on, with the step file's
kind (builder or tester), model and effort. A step of kind `app` (Publish) has no session: the app makes its card.

A step ends with a handoff file under `docs/handoffs/`, with the headings in `skill/schema/handoff.json`. The step's
session signs it off (`group.sh stage sign`), and the user approves a stage card to move on. Code is edited only in a
step whose file says `may_change_code`; the guard in `skill/scripts/cards.py` refuses edits in other steps.

## The Q&A agent

The Q&A agent answers side questions while a step works. The user asks with `@qa` in the chat, or with Ask on a
selection; the bridge's `send` with role `qa` runs `group.sh qa`, which starts or reuses the `qa` session.

It is read-only (`skill/roles/qa.md`): Read, Grep, Glob and a few of the app's read tools, no shell and no edits. Its
answer comes back as a chat note from `qa`. When it says the question is about the step's own work, the note offers
Send to step, which calls the bridge's `qa_forward`.

## Chat and actions

The renderer in `desktop/renderer/` calls the narrow API in `desktop/preload.js`. The main process checks that each
request names a command in its `COMMANDS` list, then sends it to `desktop/bridge.py` as one JSON line. The bridge reads
the task through `skill/scripts/group_read.py` and the other engine scripts.

When the user sends a message, the bridge refuses while the target session waits at its own question. Otherwise it
types the line into that session's terminal and appends it to `talk-sent.jsonl`. Sessions answer with notes
(`group.sh note`, or the `send_message` tool), which the engine checks and appends to `inbox.jsonl`.

The chat has @ mentions that insert addresses such as `doc:<slug>#L12`, `file:<path>#L42` and `comment:<id>`. The
address forms are listed in `skill/schema/address.json`; the window shows each one as a link to that exact spot.

Question answers and approval cards are different actions. A question answer goes back with its question number. An
approval card names one exact action; the bridge records the answer with a hash of the card's content in
`card-answers.jsonl`, and `group.sh do` runs the approved action once. A typed "yes" approves nothing.

The main process owns operating-system features: windows, attachment copies, clipboard, external links, secrets,
terminals and watching the task folder for changes. The renderer gets no Node.js file or process access.

## Docs, Guidelines and comments

| Thing | What it is | Code |
|---|---|---|
| Docs | The task's documents, reports, plans and handoffs, as Markdown | `skill/scripts/task_docs.py`, `desktop/renderer/taskdocs.js`, bridge `taskdoc_*` |
| Guidelines | Global notes every task and session follows, plus the lint rules | `skill/scripts/rules.py`, `desktop/renderer/pad.js`, bridge `notepad_*` |
| Comments | Comments on diff lines, files or Docs, of kind review, lint or info | `skill/scripts/comments.py`, `desktop/renderer/comments.js` |

A review or lint comment needs an end state and may block Review while open. An info comment never blocks and needs
no action. Sessions reach all three through the tool server `skill/scripts/notepad_mcp.py`.

## Source control

The working folder is user-owned. ai_sloth does not create, copy or delete its repositories. The Source control view
reads Git status and diffs through `desktop/scm.py`.

The user can act on Git from the window: stage, unstage, discard, Stage block (one changed block in the diff), commit,
push, pull, branches, stash, tags and worktrees. These run only on the user's click, through the bridge's `scm_*`
commands.

Sessions cannot commit, push or open a pull request by hand: their permissions deny those commands and the guard
refuses them without an approved card. The Publish step makes one card per repository with commit, push and pull
request rows, and runs only what the user ticks (`skill/scripts/publish.py`).

## Chat pictures

A note can carry a picture spec or a Mermaid diagram. `desktop/viz.py` checks two picture shapes before
`renderer/viz.js` draws them: a `flow` (boxes and arrows) and a `chart` (bars or lines). Treat that checker as the
source of truth for fields and limits.

## Module map

| Area | Main files | Job |
|---|---|---|
| Command and startup | `desktop/ai_sloth`, `skill/scripts/group.sh`, `skill/scripts/settings.py` | Picks the task, checks its preset, builds role prompts, starts or resumes sessions |
| Steps | `skill/scripts/steps.py`, `skill/scripts/stages.py`, `desktop/task_steps.py`, `desktop/calls.py` | Step files, the task's step list, starting and moving steps |
| Window boundary | `desktop/main.js`, `desktop/preload.js` | Owns windows and OS features; exposes a limited renderer API |
| Bridge | `desktop/bridge.py` | Answers the window's requests as JSON lines |
| Readers | `skill/scripts/group_read.py` | Reads chat records, questions, plans and session state |
| Approval rules | `skill/scripts/cards.py`, `skill/roles/approvals.md` | Card shapes, recorded answers, the guard on each tool call |
| Source control | `desktop/scm.py`, `desktop/renderer/scm.js` | Git status, diffs and the user's Git actions |
| Terminals | `desktop/ptyhost.js`, `skill/scripts/ptyctl.py`, `skill/scripts/hc` | Keeps every session's terminal and the panel's plain terminals |
| Task database | `skill/scripts/db.py`, `skill/schema/task-db.sql`, `skill/schema/app-db.sql` | Steps, sessions, decisions, words, learnings |
| Files and pictures | `desktop/filetree.py`, `desktop/viz.py`, `desktop/renderer/files.js`, `desktop/renderer/viz.js` | Reads and edits the working folder's files; checks and draws chat pictures |
| Secrets | `desktop/secret_store.js`, `desktop/keyring_helper.py`, `desktop/secrets.sh` | Saves values in the desktop keyring and with GPG; loads them for one command |

## Where to look next

- [Storage and record formats](STORAGE.md) explains paths, files and record fields.
- [Desktop development](../desktop/README.md) lists desktop modules and development commands.
- [Role cards](../skill/roles/) and [step files](../skill/steps/) define what each session does;
  [approvals](../skill/roles/approvals.md) lists what needs the user's yes.
