# Backend guide

Checked against this worktree on 5 Dec 2026. Paths are relative to the repository root. The app has an Electron main process, a renderer, a long-running Python bridge, and a shell based session engine.

## Main parts

| Part | Responsibility | Entry points |
|---|---|---|
| Electron main | Windows, IPC, task and session processes, file watchers, terminal socket | `desktop/main.js` |
| Renderer | Chat, task board, steps, files, source control, settings and other views | `desktop/renderer/app.js`, `desktop/renderer/shell.js` |
| Python bridge | Task state, cards, comments, activity, docs, file operations, steps, Linear and SCM calls | `desktop/bridge.py` |
| Session engine | Prompts, Claude sessions, step transitions, hooks and tool server | `skill/scripts/group.sh`, `skill/scripts/notepad_mcp.py` |
| Pty host | Terminal processes, screen state and socket protocol | `desktop/ptyhost.js`, `skill/scripts/ptyctl.py` |

The renderer talks to the main process through the `window.sloth` API in `desktop/preload.js`. The main process validates bridge command names against its allowlist, then sends JSON lines to one `bridge.py` process for the window. The bridge dispatches commands through `COMMANDS` and the repository-specific SCM action table. Long-running terminal output uses the pty host socket instead of the bridge.

## Task and step lifecycle

A task has a group folder containing `group.json`, task state files, cards, handoffs, and documentation. Its code folder is recorded as a repository in the group record. The application database and task database are created by `skill/scripts/db.py`; schemas live in `skill/schema/app-db.sql` and `skill/schema/task-db.sql`.

A new task begins as a coordinator chat. `group.sh flow` creates `stage.json` from `skill/flows.json` and starts the first configured step. Each workflow step gets its own session name and transcript. `group.sh step-start` ends the currently running step session but retains its transcript. If a step runs again, the engine looks up that step's existing session id and launches it with Claude's `--resume`; a step that has never run gets a new session. The group record stores each step session's role, model, effort, and handoff metadata. A step's prompt combines app instructions, step instructions, presets, approval rules, tool guidance, secrets and connections, user session instructions, the session-rules notepad, learning context, and handoff context. The `may_change_code` setting and current workflow state are enforced by the guard hook in `skill/scripts/cards.py`.

A step writes its handoff under `docs/handoffs/`. `group.sh stage sign` checks the required handoff sections and records the session sign-off. A stage approval card records the user's move in `stage.json`. The workflow runs the configured build check after implementation; a failed test or review can return the task to an earlier step. Publish uses a separate approval card and only performs the selected commit, push, or pull request actions.

## Databases and task records

`skill/schema/task-db.sql` defines the task-local tables: `schema_version`, `task`, `steps`, `sessions`, `step_files`, `docs`, `notes`, `comments`, `progress`, `evidence`, `decisions`, `activity`, `words`, `lint_runs`, `lint_findings`, `secrets`, and `changes`. `skill/schema/app-db.sql` defines application-wide `tasks`, `step_versions`, and `learnings`.

The databases complement filesystem records. Session transcripts remain in Claude's own transcript store. Task notes, comments, handoffs, cards, inbox messages, progress and group metadata also have filesystem representations; check the owning module before assuming a database row is the only source of truth. `desktop/bridge.py` assembles the state shown by the renderer from these records.

## Activity and links

`skill/scripts/activity.py` writes session activity and processes hook events. The bridge converts activity rows to chat items in `activity_item`: each item has a readable `line`, an `id`, a `kind`, and a `points_to` address. Non-permission activity uses an `activity:<id>` link; permission items open through the permission flow. Activity can point at a message, card, decision, document, or other task address. Decisions are stored by `skill/scripts/db.py` and are linked from the `changes` history using `decision:<id>` addresses.

Plan and case cards are answered through the window's card flow. Their answer records the chosen option and any user text as activity, with a `card:<id>` reference. Review and comment actions are handled by `skill/scripts/comments.py` and the bridge: the user can reply to a finding, submit a review verdict, resolve a finding with a note that is delivered to the chat session, close it, or reopen a closed finding. The user can also accept an agent-resolved finding or cancel an open one. A review submission applies the selected verdict to replied findings and sends the result to the chat session, shown as Chat in the window. The session receives due comment updates at its next prompt through the activity hook.

## Learnings and session tools

`skill/scripts/session_tools.py` builds the tool descriptions and the Learnings block. At step start, `learnings_block` puts only non-stopped learnings the user kept for the step's repositories or for everyone into the session's tool guidance. Task-specific learnings reach the next step through the previous step's handoff `Learnings` section; sessions can look up more with the `list` tool. Learning records live in the app database; the user can keep a learning at task, repository, or shared scope through the window's learning actions.

`skill/scripts/notepad_mcp.py` serves the session tools over its JSON-RPC stdin/stdout process. The tool set includes plan and case cards, step changes, handoff read/write, decisions, evidence, throwaway branches, comments, documents, progress, learnings, secrets, lint, and browser actions. `browser_tool.py` sends requests to the app's browser service, which opens pages and performs the requested browser actions. Tool definitions and handlers are maintained alongside this server; `skill/app/tools.json` describes the product-level tool set.

When an Implement session reports a completed slice through the progress tool, the PostToolUse hook calls `activity.after_tool`. `lint_run.after_slice` checks whether the slice is complete and, if so, runs lint on the repositories changed in that step.

## Window events and refreshes

`desktop/main.js` watches the task group and open folders with `@parcel/watcher`. Group changes are coalesced in `desktop/changes.js`; renderer routes in `desktop/renderer/refresh.js` refresh affected views. A hidden window defers most view refreshes until it becomes visible. The pty host separately broadcasts terminal start, status changes, and exit to watchers; the renderer uses those events to update terminal and session status.

Linear board data is fetched when the board opens, when the user presses Refresh, and when the window regains focus after the configured focus cooldown. There is no periodic board timer. Other renderer event listeners refresh task state, files, and activity as changes arrive.

## Useful paths

- `desktop/preload.js`: renderer API and event subscriptions.
- `desktop/main.js`: IPC handlers, bridge lifecycle, file watching, pty connection.
- `desktop/bridge.py`: command implementations and dispatch tables.
- `desktop/renderer/refresh.js`: file-change routing and Linear focus refresh.
- `desktop/ptyhost.js`: terminal process and socket protocol.
- `skill/scripts/group.sh`: task/session lifecycle and workflow commands.
- `skill/scripts/activity.py`, `skill/scripts/comments.py`, `skill/scripts/db.py`: activity, review, and persistence.
- `skill/scripts/session_tools.py`, `skill/scripts/notepad_mcp.py`: prompt learning block and session tools.
- `skill/schema/`: task and app database schemas.
