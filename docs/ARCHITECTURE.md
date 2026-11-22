# How ai_sloth works

ai_sloth is a desktop window and a command. Together they run a small team of Claude Code sessions on one task, in a
folder you choose, and let you talk to that team, approve what it wants to do, and see what it did.

This page explains the parts, how they talk to each other, and where everything is kept.

## The idea in one picture

```
 you
  │  type, click, approve
  ▼
┌──────────────────────── the window (Electron) ────────────────────────┐
│  page (renderer/)  ◄──►  main process (main.js)  ◄──►  bridge (bridge.py)
└───────────────────────────────────────────────────────────┬───────────┘
                                                            │ reads files, asks the session manager
        ┌───────────────────────────────────────────────────┴───────────┐
        ▼                                                               ▼
  the task's own folder                                  the session manager (herdr)
  (notes, plan, cards, notepad,                          keeps three terminals alive:
   secrets, attachments)                                 coordinator, builder, tester
        ▲                                                               │ each terminal runs
        │ write notes, plans, cards                                     ▼
        └──────────────── session engine (skill/scripts/group.sh) ◄── Claude Code
```

Nothing in the window is the source of truth. The truth is in two places: the files of the task's own folder, and
the sessions' own terminals. The window reads both and shows them; what you do in the window becomes a line sent to
a session, or a row written to a file.

## Words used on this page

| Word | Meaning |
|---|---|
| task | One piece of work, with an id you choose. It has three sessions and one folder of its own for notes |
| working folder | The folder the sessions work in: your code. ai_sloth never creates, copies or deletes it |
| task folder | The task's own folder, kept apart from your code: notes, plan, cards, notepad, secrets, attachments |
| session | One Claude Code process in its own terminal |
| coordinator | The session you talk to. It plans, hands work out, and reports back |
| builder | The session that writes code |
| tester | The session that tests the code |
| note | A message from a session to you, written in a fixed, checked form |
| approval card | A card that names one exact action (start building, commit, push, post) and waits for your Approve |
| session manager | herdr: the program that keeps terminals alive and lets other programs read and type into them |

## The parts

| Part | File | Job |
|---|---|---|
| Command | `desktop/ai_sloth` | Decides which task and folder, starts or resumes the sessions through the engine, opens the window |
| Engine | `skill/scripts/group.sh` | Starts each session with its role instructions, permissions and guard; writes notes, plans, cards and notepad entries on a session's behalf, refusing ones that break the rules |
| Role instructions | `skill/roles/*.md` | What each of the three sessions is told at start |
| Guard | `skill/scripts/cards.py` | Runs before a session's tool call. Refuses a commit, push or post that no approved card covers, and refuses opening environment files |
| Main process | `desktop/main.js` | One window per task; file attachments, secrets, links, notices; the only part that may touch the disk or start programs for the page |
| Page | `desktop/renderer/` | What you see: `index.html`, `app.js`, `app.css`, plus small parts of their own (below) |
| Bridge | `desktop/bridge.py` | Answers the page's questions as JSON lines: the state of the task, the team, one session's screen, a file |
| Terminal relay | `desktop/term.py` | Runs the session manager's "attach" on a terminal of its own so a session's real terminal shows in the page |
| File reader | `desktop/filetree.py` | Lists one folder level and reads one file, read-only; hides secrets |
| Chart checker | `desktop/viz.py` | Checks a chart a session wants to show before the page draws it |
| Notepad tools | `skill/scripts/notepad_mcp.py` | A small tool server that gives every session read, write and edit on the task's notepad |

### Parts of the page

| File | Job |
|---|---|
| `app.js` | The chat, plan, steps, team, approval cards, questions, notepad, tasks, secrets |
| `md.js` | Turns a note's light markdown into a tree of elements (never raw markup) |
| `files.js`, `files.css` | The files tree, the read-only file page, search inside a page, the shared icon set |
| `viz.js`, `viz.css` | Draws a flow chart or a bar or line chart from a checked description |
| `term.html`, `term.js`, `term.css` | A page of its own that holds one real terminal |

## How a message travels

1. You type a line and press Enter.
2. The page asks the bridge to send it (`send`). The bridge refuses if the coordinator is itself waiting at a question.
3. The bridge types the line into the coordinator's terminal through the session manager, and records it in
   `talk-sent.jsonl`.
4. The coordinator works. When it has something for you it runs `group.sh note …`.
5. The engine checks the note (form, length, plain words, a meaning for every term of the team's own) and appends it
   to `inbox.jsonl`. A note that fails is refused, with the reasons, and you never see it.
6. The main process watches the task folder. It tells the page a file changed; the page asks the bridge for the new
   state and draws the note.

## How an approval works

In an ai_sloth task a typed "yes" approves nothing.

1. A session that wants to act writes a card: a small JSON file naming one exact action, such as the files and
   message of a commit. `group.sh card` checks it against the real state and stores it as `cards/<id>.v<n>.json`.
2. The window shows the card: exactly what will happen, word for word.
3. You press Approve, Change or Reject. The bridge records your answer in `card-answers.jsonl`, tied to that version
   and to a fingerprint of its content.
4. The session runs `group.sh do <card>`. The engine carries out the action once, only for the approved version.
5. The guard backs this up: any commit, push or post a session tries by another route is refused.

## What a session may and may not do

| Rule | Where it is enforced |
|---|---|
| Only the builder edits code | Each session's permission settings, written by the engine at start |
| No commit, push, pull request or post without an approved card | The guard (`cards.py`), before the tool call runs |
| No environment file is opened | Permission rules at start, and the guard for the shell, reads and searches |
| A secret's value is never shown | Secrets are stored encrypted (gpg); a session loads one inside the single command that needs it |
| The user's answers are never written by a session | The guard refuses writes to the answer files |

## Where things are kept

| What | Where |
|---|---|
| The app | `~/.local/share/claude-group/desktop/` |
| The engine and role instructions | `~/.claude/skills/start-shared-space-group/` |
| Every task's own folder | `~/.local/share/claude-shared-spaces/sloth-<id>/` |
| Secrets for one task | `<task folder>/credentials/<NAME>.gpg` |
| Secrets for every task | `~/.local/share/claude-shared-spaces/shared-secrets/<NAME>.gpg` |
| The sessions' own history | Claude Code's project folders (`~/.claude/projects/`) |

### Files in a task folder

| File | Holds |
|---|---|
| `group.json` | The task: working folder, session ids, models, links |
| `inbox.jsonl` | Notes from the sessions to you |
| `talk-sent.jsonl` | Lines you sent |
| `plan.md`, `plan-approvals.jsonl` | The plan and when it was agreed |
| `cards/`, `card-answers.jsonl`, `card-used.jsonl` | Approval cards, your answers, which were carried out |
| `notepad.jsonl` | The notepad: entries by you and by the sessions |
| `terms.jsonl` | The team's own words with their meaning in this task |
| `reports/`, `points/` | Build and test reports, and the pieces of work |
| `attachments/` | Pictures and files you or a session attached |

## Safety of the page

- The page runs with no access to the disk or to programs. It can only make the few requests `preload.js` names.
- Its content policy allows scripts and styles from the app's own files only. The terminal sits in a page of its own
  because the terminal library writes styles itself.
- Text from a session reaches the page as text, never as markup. Charts are drawn by the app's own code from a
  checked description; no chart library runs a session's text.

## Tests

| Test | What it covers |
|---|---|
| `desktop/test/unit.test.js`, `viz.test.js` | Small pure functions of the page |
| `desktop/test/test_bridge.py` | The bridge's rules, with a stand-in for the session manager |
| `desktop/test/test_filetree.py`, `test_viz.py` | The file reader and the chart checker |
| `desktop/test/e2e.js` | The real window end to end on a throwaway task (run it hidden: `AI_SLOTH_HIDDEN=1`) |
| `skill/scripts/test_app.sh`, `test_talk.py` | The command, the engine, the guard and the terminal talk app |
