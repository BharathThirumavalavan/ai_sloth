# Backend guide

Checked against this worktree on 5 Dec 2026. Paths are relative to the repository root. The app has an Electron main process, a renderer, a long-running Python bridge, and a Python session engine. `group.sh` below is the engine's command: a launcher of a few lines around `skill/scripts/group.py`.

## Main parts

| Part | Responsibility | Entry points |
|---|---|---|
| Electron main | Windows, IPC, task and session processes, file watchers, terminal socket | `desktop/main.js` |
| Renderer | Chat, task board, Sessions board, files, source control, settings and other views | `desktop/renderer/app.js`, `desktop/renderer/shell.js` |
| Python bridge | Task state, cards, comments, activity, docs, file operations, sessions and SCM calls | `desktop/bridge.py` |
| Session engine | Prompts, starting and ending Claude sessions, handoffs, hooks and tool server | `skill/scripts/group.py`, `skill/scripts/notepad_mcp.py` |
| Pty host | Terminal processes, screen state and socket protocol | `desktop/ptyhost.js`, `skill/scripts/ptyctl.py` |

The renderer talks to the main process through the `window.sloth` API in `desktop/preload.js`. The main process validates bridge command names against its allowlist, then sends JSON lines to one `bridge.py` process for the window. The bridge dispatches commands through `COMMANDS` and the repository-specific SCM action table. Long-running terminal output uses the pty host socket instead of the bridge.

## Task and session lifecycle

A task has a group folder containing `group.json`, task state files, cards, handoffs, and documentation. Its code folder is recorded as a repository in the group record. The task database is created by `skill/scripts/db.py`; its schema lives in `skill/schema/task-db.sql` and `skill/schema/entities.sql`. There is no application database.

A new task starts with no session. `group.sh team` writes `group.json`; for a folder's start page `skill/scripts/one_time.py` does, and the first session turns it into a one-time session. The + in Sessions calls the bridge's `helper_new`, which runs `group.sh helper new` with a model, an effort, a session type from `skill/steps/`, an optional handoff to start from, the may-change-code switch and an optional goal. The session is named `chat<n>` and `group.json` stores its type, model, effort, label and handoff path. Its prompt combines app instructions, the session type's instructions, the preset's connections, approval rules, tool guidance, secrets, user session instructions, the session-rules notepad, the task's words, and the handoff it starts from. Only a session that may change code gets the Edit and Write tools, and the guard hook in `skill/scripts/cards.py` holds its edits until the user approves its plan card. The same guard turns a risky shell, git or GitHub command into a request for a risky-command card (the command, folder, risk, why and undo); an approved card lets that exact command through once.

A session writes its handoff to `docs/handoffs/<session>.md` with `handoff_write`; the required headings are in `skill/schema/handoff.json`. `group.sh helper give` hands a handoff to a running session, and `group.sh helper end` ends a session, after its handoff when asked. Items a session parks go to `docs/parked.md` (`skill/scripts/parked.py`); the Parked card decides each one. Open pull request, in Source control's Commit menu, pushes one repository and opens its pull request. `where_we_are` gives a session its goal's numbered checks, the task's decisions and the parked items; `goal_tick` ticks a check with its proof, and `park` keeps an item for later. Every session type has all three, and a session that starts again finds them in its prompt.

## Databases and task records

`skill/schema/task-db.sql` defines the task-local tables: `schema_version`, `steps`, `step_files`, `docs`, `notes`, `progress`, `evidence`, `decisions`, `activity`, `words`, `lint_runs`, `lint_findings`, `secrets`, and `changes`; `skill/schema/entities.sql` adds `entities`, `links`, `events`, `chats`, `terminals`, `reviews`, `comments`, `messages`, and `errors`. Schema version 5 drops the unused `task` and `sessions` tables, the unused `steps` columns and `progress.seen` from an older file, and touches nothing else.

The databases complement filesystem records. Session transcripts remain in Claude's own transcript store. Task notes, comments, handoffs, cards, inbox messages, progress and group metadata also have filesystem representations; check the owning module before assuming a database row is the only source of truth. `desktop/bridge.py` assembles the state shown by the renderer from these records.

## Activity and links

`skill/scripts/activity.py` writes session activity and processes hook events. The bridge converts activity rows to chat items in `activity_item`: each item has a readable `line`, an `id`, a `kind`, and a `points_to` address. Non-permission activity uses an `activity:<id>` link; permission items open through the permission flow. Activity can point at a message, card, decision, document, or other task address. Decisions are stored by `skill/scripts/db.py` and are linked from the `changes` history using `decision:<id>` addresses.

Plan and case cards are answered through the window's card flow. Their answer records the chosen option and any user text as activity, with a `card:<id>` reference. Review and comment actions are handled by `skill/scripts/comments.py` and the bridge: the user can reply to a finding, submit a review verdict, resolve a finding with a note that is delivered to the chat session, close it, or reopen a closed finding. The user can also accept an agent-resolved finding or cancel an open one. A review submission applies the selected verdict to replied findings and sends the result to the chat session, shown as Chat in the window. The session receives due comment updates at its next prompt through the activity hook.

## Session tools

`skill/scripts/session_tools.py` builds the tool descriptions and the Words block of a new session's prompt. What a session found out reaches the next session through its handoff.

`skill/scripts/notepad_mcp.py` serves the session tools over its JSON-RPC stdin/stdout process. The tool set includes plan and case cards, push back, handoff read/write, decisions, evidence, throwaway branches, comments, documents, progress, secrets, lint, and browser actions. `browser_tool.py` sends requests to the app's browser service, which opens pages and performs the requested browser actions. Tool definitions and handlers are maintained alongside this server; `skill/app/tools.json` describes the product-level tool set.

When a Build session reports a completed slice through the progress tool, the PostToolUse hook calls `activity.after_tool`. `lint_run.after_slice` checks whether the slice is complete and, if so, runs lint on the repositories changed in that session. Lint uses only the linters the user installed. A missing one is reported as "<linter> isn't installed, so <repository> wasn't checked."

## Window events and refreshes

`desktop/main.js` watches the task group and open folders with `@parcel/watcher`. Group changes are coalesced in `desktop/changes.js`; renderer routes in `desktop/renderer/refresh.js` refresh affected views. A hidden window defers most view refreshes until it becomes visible. The pty host separately broadcasts terminal start, status changes, and exit to watchers; the renderer uses those events to update terminal and session status.

There is no periodic timer. Renderer event listeners refresh task state, files, and activity as changes arrive.

## Useful paths

- `desktop/preload.js`: renderer API and event subscriptions.
- `desktop/main.js`: IPC handlers, bridge lifecycle, file watching, pty connection.
- `desktop/bridge.py`: command implementations and dispatch tables.
- `desktop/renderer/refresh.js`: file-change routing.
- `desktop/ptyhost.js`: terminal process and socket protocol.
- `skill/scripts/group.py`: the list of task and session commands, and the file each one is in.
- `skill/scripts/system.py`, `desktop/systems.js`: what differs between Linux, macOS and Windows.
- `skill/scripts/activity.py`, `skill/scripts/comments.py`, `skill/scripts/db.py`: activity, review, and persistence.
- `skill/scripts/session_tools.py`, `skill/scripts/notepad_mcp.py`: the prompt's Words block and session tools.
- `skill/scripts/work_mode.py`, `skill/scripts/yaana_link.py`: the working mode per project, and the plug for the separate Yaana application.
- `skill/schema/`: task and app database schemas.
