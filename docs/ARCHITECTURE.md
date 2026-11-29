# How ai_sloth works

ai_sloth is a desktop window and a command. Together they run a small team of Claude Code sessions on one task, in a
folder you choose, and let you talk to that team, approve what it wants to do, and see what it did.

Nothing in the window is the source of truth. The truth is in two places: the files of the task's own folder, and the
sessions' own terminals. The window reads both and shows them. What you do in the window becomes a line sent to a
session, or a row written to a file.

## Words used on this page

| Word | Meaning |
|---|---|
| task | One piece of work, with an id you choose: three sessions and one folder of its own |
| working folder | The folder the sessions work in: your code. ai_sloth never creates, copies or deletes it |
| task folder | The task's own folder (`~/.local/share/claude-shared-spaces/sloth-<id>/`), kept apart from your code |
| session | One Claude Code process in its own terminal: coordinator, builder or tester |
| background agent | A helper a session starts for itself, named `<session>/<short-name>` on the progress board |
| note | A message from a session to you in the chat, in a fixed, checked form |
| approval card | A card that names one exact action and waits for your Approve |
| stage | One of the nine steps every task moves through ([STAGES.md](STAGES.md)) |

## The parts

```mermaid
flowchart LR
  you([you]) --> page
  subgraph window [Electron window, desktop/]
    page["page: renderer/ and components/"] <--> main["main.js"] <--> bridge["bridge.py"]
  end
  bridge --> folder[("task folder")]
  bridge --> host["terminal host: ptyhost.js, ptyctl.py"]
  host --> sessions["coordinator, builder, tester (Claude Code)"]
  sessions --> tools["tool server: notepad_mcp.py"]
  sessions --> engine["engine: group.sh"]
  tools --> folder
  engine --> folder
```

| Part | Where | Owns |
|---|---|---|
| Command | `desktop/ai_sloth` | Picks the task and folder, starts or resumes the sessions through the engine, opens the window |
| Engine | `skill/scripts/group.sh` and the Python beside it | Starts each session with its role card, permissions and guard; writes notes, cards and plans for a session, refusing what breaks the rules |
| Role cards | `skill/roles/*.md` | What each session is told at start; `activity.md` is added to every role |
| Guard | `skill/scripts/cards.py` | Refuses a commit, push or post no approved card covers, and refuses opening environment files |
| Stages | `skill/scripts/stages.py` | The task's stage and sign-offs |
| Activity | `skill/scripts/activity.py` | The 30 second reply timer, the progress board, background agents' reminders |
| Tool server | `skill/scripts/notepad_mcp.py` | The tools every session calls: notepad, notes, docs, comments, progress, messages, and the window tools of `window.py` |
| Window tools | `skill/scripts/window.py` | `send_message`, `send_diagram`, `ask_approval`, `submit_review`, `write_report`, `read_comments`, `run_lint`, `lint_repo`, `run_checks`, `show_file`, `stage_status`, `sign_stage` |
| Notes and docs | `skill/scripts/task_docs.py` | The task's notes and its doc, report and plan pages; the window and the sessions both write through it |
| Reader | `skill/scripts/group_read.py` | Reads a task folder: the bridge, the engine and the terminal talk app all use it |
| Main process | `desktop/main.js` | One window per task; the only part that touches the disk or starts programs for the page |
| Bridge | `desktop/bridge.py` | Answers the page's calls as JSON. A call is a name in `COMMANDS`, in both `bridge.py` and `main.js` |
| Page | `desktop/renderer/` | What you see. Plain scripts, no modules, Tailwind classes built into `tailwind.css` |
| Components | `desktop/renderer/components/` | The Material 3 parts every page is built from ([README](../desktop/renderer/components/README.md)) |
| Terminal host | `desktop/ptyhost.js`, `skill/scripts/ptyctl.py` | Keeps the sessions' terminals alive; `skill/scripts/hc` is its command. It also keeps the bottom panel's plain terminals, which `main.js` opens and closes itself under the label `shell=<task>`: no engine run, never part of the team or its agent count |
| File reader | `desktop/filetree.py` | Lists one folder level and reads one file, read-only; hides secrets |
| Whiteboard | `desktop/tools/build-whiteboard.js` | Builds the Excalidraw bundle into `renderer/vendor/whiteboard/` on `npm install` |

## How a chat message travels

1. You type a line. The page calls the bridge's `send`, which refuses while the coordinator waits at a question.
2. The bridge types the line into the coordinator's terminal and records it in `talk-sent.jsonl`. Row N is message `uN`.
3. The coordinator answers with a note (`send_message`, or `group.sh note`). The engine checks its form, length and
   plain words, then appends it to `inbox.jsonl` as message `nK`. A refused note never reaches you.
4. Thirty seconds after your message with no reply (`CLAUDE_GROUP_REPLY_LIMIT`), `activity.py` types one line into the
   coordinator's terminal, and the window shows "no reply yet" under your message. A reply is a chat note with
   `re:N`, a `progress_update` with `from_message uN`, or any session's note after your message.
5. The main process watches the task folder and tells the page a file changed. The page asks the bridge for the new
   state and draws it.

Every chat message is one record, `{id, author, time, type, step, reply_to, is_replied, text}`, from `messages()` in
`group_read.py`. A progress row that answers a message is a status line in the chat, id `pK`. Links in the chat:

| Link | Opens |
|---|---|
| `msg:u12` | That chat message, scrolled to and lit; an id the chat does not hold stays plain text |
| `path/to/file.ts:42` | The file beside the chat at that line, lit |
| `comment:k3` | The file at that review comment |
| `note:n4` | A note on a line opens its file; a note with no file is lit in the Notes side bar |
| `doc:the-slug` | That doc, report or plan page as a tab |

## What the window tools show

| Tool | In the window |
|---|---|
| `send_message` | A note in the chat |
| `say` | The coordinator's own words, a quiet line under "The coordinator said" |
| `send_diagram` | A note with its Mermaid diagram; flowchart, state, class and ER diagrams open as a whiteboard |
| `ask_approval` | An approval card; a lint rule card shows as "New rule from chat", with its scope, plugin and options |
| `lint_repo` | Check whole repo: its findings list on the Rules page under the lint rules |
| `write_report` | A report or plan page that opens as a tab, diagrams drawn; Comments shows its lines with your comments |
| `show_file` | The file opens beside the chat at that line, once per call |
| `progress_update` | The agents chip lists each session's background agents; one tied to a message is a status line |

## How an approval works

A typed "yes" approves nothing. A session writes a card (`group.sh card`, or `ask_approval`). The window shows it
word for word. You press Approve, Change or Reject, and the bridge records the answer against that version of the
card. The session runs `group.sh do <card>`, which carries the action out once. The guard refuses any commit, push or
post by another route.

## The records

All in the task folder.

| Record | File | Written by |
|---|---|---|
| Your messages | `talk-sent.jsonl` | The bridge |
| Notes and cards to you | `inbox.jsonl` | The engine (`group.sh note`, `card`) |
| Card answers, cards used | `card-answers.jsonl`, `card-used.jsonl`, `cards/` | The bridge (answers), the engine (used) |
| Stage and sign-offs | `stage.json` | `stages.py` |
| Progress board | `progress.jsonl`, the last row per agent | `progress_update` |
| Reminders | `reminders.json` | `set_reminder`; each session's hook delivers them |
| Reply timer log | `notes/nudged.jsonl` | `activity.py` |
| Comments (review, lint, info) | `comments.jsonl`, the latest line per id | `comments.py`, the bridge |
| Reviews | `reviews.jsonl` | `submit_review` |
| Task notes | `notes.jsonl`, the latest line per id | `task_docs.py` (sessions and window) |
| Notepad | `notepad.jsonl` | `group.sh pad` (sessions and window) |
| Docs, reports, plans | `docs/<slug>.md`, `docs/index.json` | `task_docs.py` (sessions and window) |
| Files to open | `window-events.jsonl` | `show_file` |
| Task record | `<id>.json` (issue, pull requests) | `task_record.py` |
| Task settings | `group.json` | The engine |

## What a session may and may not do

| Rule | Enforced by |
|---|---|
| Only the builder edits code | Permission settings the engine writes at start |
| No commit, push or post without an approved card | The guard, before the tool call runs |
| No environment file is opened | Permission rules and the guard |
| A secret's value is never shown | Encrypted storage (gpg); a session loads one inside the single command that needs it |
| A session never writes your answers | The guard refuses writes to the answer files |

## Keeping it light

The window should cost about what three terminals cost while nothing happens. Four rules keep it there:

- **One socket to the pty host.** The bridge asks the pty host (`skill/scripts/ptyctl.py`) over its socket from its own
  process. Listing the sessions or reading a screen starts no program.
- **git status only when it can have changed.** The Changes tree reads git status while a session works, when a session's
  state or the window's own change moves, and otherwise every 30 s. A change made in a plain terminal shows within
  30 s, or at once with Refresh.
- **Paused while minimised.** A minimised window reads only the state and the team, every 10 s. Its page is told it is
  hidden.
- **group.sh only for what changes the team.** The window runs the engine to start, resume and delete a task and to add
  a member. Everything else, the notepad included (`skill/scripts/task_pad.py`), is a direct call.

Measured on the e2e fixture in 8 task folders with 3 stand-in sessions in the real pty host
(`reports/T038-lite.md` in the shared folder):

| Measure | Before | After |
|---|---|---|
| CPU at rest (share of one core) | 61% | 5.5% |
| CPU while minimised | 33% | 0.9% |
| CPU with a session page printing 50 lines a second | 132 to 158% | 63 to 65% |
| Programs started per minute at rest | about 1600 | 3 |
| Memory (PSS) at rest | 292 to 308 MB | 284 to 285 MB |
| Start, to the chat and team painted | 3.3 s | 2.1 to 2.8 s |

## Safety of the page

The page has no access to the disk or to programs; it makes only the requests `preload.js` names. Its content policy
allows the app's own files only. Text from a session reaches the page as text, never as markup.
