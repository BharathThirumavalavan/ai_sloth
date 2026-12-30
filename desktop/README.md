# Desktop app

The desktop app is an Electron window for one task. It shows each session's chat, the Sessions board, questions and
approval cards, each session's terminal, files, source control, Docs, Guidelines, comments and secrets. The window does not run the AI
itself: `skill/scripts/group.sh` starts the Claude Code sessions in ai_sloth's own terminal host.

For the runtime and storage map, see [Architecture](../docs/ARCHITECTURE.md) and
[Storage and record formats](../docs/STORAGE.md).

## Modules

| File | Responsibility |
|---|---|
| `cli.py`, `cli_*.py` | The command; `ai_sloth` and `ai_sloth.cmd` only start it. Picks a task ID, working folder and preset, asks `group.sh` to set up the task, then opens Electron. Sessions start from the + in the window. |
| `main.js` | Electron main process. One window and one Python bridge per task; IPC, attachments, secrets, terminals, folder watching. |
| `start_pages.js` | A folder's start page: finds an unused one or makes it, so two windows never share one. |
| `preload.js` | Exposes the small `window.sloth` API to the renderer. The page has no Node.js access. |
| `bridge.py` | Answers the window's requests as JSON lines: chat, cards, Docs, Guidelines, comments, files, Git. |
| `calls.py` | Bridge requests for card answers, addresses, the Dictionary's words and parked items. |
| `task_steps.py` | Bridge requests for session types: the list, and saving, removing or resetting the user's own. |
| `lists.py` | Bridge requests for decisions, secret names, lint settings, import and the board. |
| `scm.py` | Git status, diffs and the user's Git actions: stage, unstage, discard, Stage block, commit, push, branches, stash, worktrees. |
| `filetree.py` | Lists, reads and saves the working folder's files; never leaves the folder. |
| `viz.py` | Checks the flow and chart pictures a chat note may carry. |
| `ptyhost.js` | The terminal host: keeps every session's terminal and the panel's plain terminals alive. |
| `secret_store.js`, `keyring_helper.py` | Save secrets in the desktop keyring and with GPG. |
| `code_checks.js` | Finds syntax errors in Python, YAML, shell and JavaScript files open in the editor. |
| `systems.js` | What differs between Linux, macOS and Windows. |
| `browser.js` | The window's own browser, which a session's browser tool can drive. |
| `renderer/app.js` | Builds the chat and task views, sends user actions through the preload API, refreshes changed data. |
| `renderer/start-page.js` | The folder's start page: message box, the folder's tasks and its one-time sessions. |
| `renderer/messageblocks.js` | Draws the building blocks a session put in a message, and sends the button you press as your answer. |
| `renderer/gitcard.js` | What a commit, push or pull request card shows, and the switches of a card that holds several of them. |
| `renderer/plancard.js` | The pages of the plan's approval card, one for each change, and your answer on each. |
| `renderer/composer.js` | The message box, with @ mentions for Docs, files and comments. |
| `renderer/reply.js` | The selection toolbar: Ask sends the selection and a question to a session. |
| `renderer/progress.js` | The Sessions board and each session's Progress panel. |
| `renderer/whiteboard.src.js` | The whiteboard: a session's diagram to edit, and Send to session. |
| `renderer/taskdocs.js`, `renderer/docs.js` | Docs, and the file and diff views beside the chat. |
| `renderer/fileactions.js` | New, move, rename and delete in the files list, and its menus. |
| `renderer/pad.js` | Guidelines. |
| `renderer/comments.js` | Review, lint and info comments on lines. |
| `renderer/scm.js` | The Source control view. |
| `renderer/statusbar.js` | The status bar: each repository's branch, the task's pull requests, usage limits and errors. |
| `renderer/term.js` | Connects xterm to the main process terminal API. |
| `renderer/components/` | The Material 3 parts every view is built from ([README](renderer/components/README.md)). |
| `test/` | Unit, bridge, file access, picture and Electron end-to-end checks. |

## Request flow

```text
Renderer -> preload window.sloth -> Electron IPC in main.js
         -> bridge.py JSON lines -> group_read.py / group.sh / hc / task files
         <- bridge result <- main.js <- preload <- renderer
```

`main.js` accepts only commands in its `COMMANDS` list and checks that attached files are in the task's
`attachments/` folder. `bridge.py` returns one JSON result for each request. Git requests run only on a repository of
the task.

## Chat, questions and approvals

- A chat line goes to the open session; with none open the window asks which one. The bridge refuses to send while
  that session waits at its own question. A plain reply answers that session's oldest open question.
- @ mentions insert addresses such as `doc:<slug>#L12`, `file:<path>#L42` and `comment:<id>`
  (`skill/schema/address.json`). Each one opens that exact spot.
- A typed "yes" approves nothing; only card buttons approve. The user answers the exact, current approval card; `bridge.py` records the card
  ID, version, content hash and choice, and `group.sh do` checks that record before it runs the action.
- Attachments are copied into the task's `attachments/` folder. The original file is not moved.

## Development

From the repository root:

```sh
uv run --no-project --python 3.12 desktop/tools/build_python.py
cd desktop && npm install && npx install-electron && cd ..
. ./dev.sh
"$AI_SLOTH_BIN" help
```

`dev.sh` sets `AI_SLOTH_BIN` to this checkout's command; `skill/scripts/app_paths.py` finds the engine and Python beside it.
Set `CLAUDE_GROUP_CONFIG=<file>` first to leave your own settings untouched.

| Command (in `desktop/`) | What it runs |
|---|---|
| `npm test` | Node unit tests, bridge, steps, file tree and picture checks, components, then the Electron end-to-end test |
| `AI_SLOTH_HIDDEN=1 E2E_ONLY=w27-activity npx electron --no-sandbox --ozone-platform=x11 test/e2e.js` | One part of the end-to-end test (`test/e2e/`) |
| `npm run test:unit`, `npm run test:components` | The first and the second part of `npm test` |
| `npm run test:all` | The whole end-to-end test, going on after a failure |
| `npm run lint` | ESLint |
| `npm run css` | Rebuilds `renderer/tailwind.css` after a class changes |

The engine tests live under `skill/scripts/`; `uv run --no-project --python 3.12 desktop/tools/run_engine_tests.py`
runs every `test_*.py` there. On macOS and Windows, leave `--no-sandbox --ozone-platform=x11` out of the command for one
part. No test calls a real model: the end-to-end test uses a throwaway task and a stand-in terminal host
(`test/fake_hc.py`). `ai_sloth start` starts live Claude sessions, so use a throwaway folder for a real run.
