# ai_sloth

Three AI sessions (coordinator, builder, tester) for one task, in a folder you set up, and a desktop window (Electron)
to talk to them. The window shows the chat with the coordinator, the plan, the steps, changed files and their diffs,
each session's live screen and its questions, and the task's secrets. Messages take pictures, videos and files by
paste, drop or the clip button.

## Use it

```
cd <the folder that holds your worktrees>
ai_sloth start .            # or: ai_sloth start pla-2154      or: ai_sloth start pla-2154 ~/work/pla-2154
```

| Command | What it does |
|---|---|
| `ai_sloth start [id] [folder]` | Starts the three sessions in the folder and opens the window. No folder: this one. No id: the folder's name. Already running there: opens the window. Stopped: resumes it |
| `ai_sloth [folder]` | The same as start for that folder: `ai_sloth .` |
| `ai_sloth ls` / `status [id]` | Every task with its sessions' state and folder / one task with each Claude session id |
| `ai_sloth open [id]` | Opens the window again. Also opens older groups by name (an ai-plier session, a claude-group task) |
| `ai_sloth stop [id]` / `resume [id]` | Stops the sessions, keeping everything / brings them back with their history |
| `ai_sloth restart [id] [role]` | Stops and starts one session or all, with history (asks first) |
| `ai_sloth logs [id] [role]` / `attach [id] [role]` | Prints a session's screen / puts this terminal on it |
| `ai_sloth secrets [id]` | Names of the saved secrets, never values |
| `ai_sloth rm [id]` | Stops the sessions and deletes the task's notes, plan, attachments and secrets (asks first). Your folder is never touched |

No id means the task of the folder you are in. An id is any short name (14 characters at most); a Linear key works
and nothing is changed in Linear. Several tasks run at once, each in its own window; one app holds all windows.
ai_sloth never makes, copies or deletes a worktree: builder and tester work in the same folder.

## Approval cards

In an ai_sloth task the user's yes is never a typed word. A session that wants to start building, commit, push, post
a Linear comment or send a Slack message puts up a card (`group.sh card`); the window shows exactly what will be done
and the user presses Approve, Change or Reject. Push, Linear and Slack ask "are you sure" once more.

| Rule | Where it is enforced |
|---|---|
| A card names one exact action; a change is a new version | `cards.py` (form, and a check against the real state: staged files, branch, plan version, Linear team) |
| An answer counts only for the newest version and the very content on screen, once | `bridge.py card_answer` (the card's fingerprint), `card-answers.jsonl` |
| The action runs only for an approved card, once | `group.sh do` → `cards.py do`, `card-used.jsonl` |
| No commit, push, pull request or post without a matching approved card | a guard in every session (`cards.py gate`, a PreToolUse hook): shell commands, the Linear comment tool, the Slack send tools, Agent Smith requests |
| A typed "yes" or "go" approves nothing; a note or plan may not ask for one | `bridge.py send`, `group.sh` note and plan checks |

This stops a session acting without a yes by mistake, drift or misreading. It does not stop a hostile process of the
same user (a script file run through the shell, an edit made outside Claude Code). Tasks started with `claude-group`
keep their own rules; cards apply only where `group.json` says `"front": "ai_sloth"`.

## Notepad

Each task has a notepad (side bar, below Secrets): every report, and things to come back to. Sessions have three
tools of their own for it (`mcp__notepad__read`, `write`, `edit`; the small tool server is `notepad_mcp.py`, started
with each session), and a report file that a note names is put there by the note command itself. The user writes on it with "+" or pins a
chat note with "pin"; sessions read it with `group.sh pad <issue>` and write with `group.sh pad <issue> <role>
"<title>" "<text>"` or `... pin last`. It lives in `<group>/notepad.jsonl`.

## Files

The side bar's Files group shows the task's folder as a tree. Every folder starts closed and is read one level at a
time, when opened. A click on a file shows it read-only in the main area, with line numbers and a copy button; a
markdown file is shown rendered, with a switch to its raw text. Never listed or read: anything outside the task's
folder (through a link too), `.git`, `node_modules`, environment files, key files and `credentials` folders
(`filetree.py` decides). A file over 1 MB shows its first 2000 lines.

A link in a note to a text file of the task (a report) opens on the same page instead of in an outside program. The
page has a "save to notepad" button, which keeps the file's text as a notepad entry.

## Pictures in the chat

A note can carry one chart (`group.sh note ... --with <spec.json>`: a flow of boxes and arrows, or a bar or line chart;
`viz.py` checks it, `renderer/viz.js` draws it) and up to four picture files (`--image <file>`, for screenshots). A
click on either opens it large. Sessions are told to answer in the chat and to make a web page only when the user
asks for one or the answer cannot be shown in the chat.

## A session's own page

A click on a team member shows its screen, its question if it asks one, its Claude session id with a button that
copies the command to open it in a terminal, and "restart" (on its model, or on Opus, Sonnet or Haiku). A restart
asks first and keeps the session's history. A usage limit shows as a notice in the session's own words.

## Tasks in the window

The foot of the side bar lists the tasks opened in this app; a click changes the same window to that task. "+" starts
a task from a folder you pick, and the gear opens the Tasks box: every ai_sloth task with open, logs, stop or resume,
show or hide in the side bar, and remove (asks first; the folder a task works in is never touched). Start, stop and
resume run the `ai_sloth` command itself.

## Environment files

No session of an ai_sloth task opens an environment file (the guard in `cards.py` refuses reading, searching, printing,
copying and editing one, by the shell or a file tool). A session may see that the file is there. The Files page lists
such a file or folder as a locked row that does not open, and shows secret-looking values in other files as dots.

## Keeping model use low

Measured on one real task (19 Nov): the window itself makes no model calls; the coordinator made most of them, a third
of those to keep web pages up to date. So in an ai_sloth task the coordinator (Opus, high effort; builder Opus,
tester Sonnet) keeps one web page only, the progress board, changed only when a step of the task changes. A Linear
comment that links to the board goes out through an approval card, once per task. No Plan, Things done or Scratchpad
page is made: the window shows the plan, and long answers go on the notepad. Another model for one start: `CLAUDE_GROUP_MODEL_COORDINATOR=opus ai_sloth start ...` (also `_BUILDER`,
`_TESTER`, and `CLAUDE_GROUP_EFFORT_<ROLE>`). A running session keeps what it started with until `ai_sloth restart`.

The words a note uses that are the team's own are listed, with what they mean in this task, at the end of the notepad
page ("Words used in this task"); a click on such a word in a note shows its meaning under the message box.

## Secrets

Saved in the window (Secrets, in the side bar): a name and a value typed into a hidden field. The value is encrypted
with gpg (the key `claude-vault`, the one `token-vault` uses) into `<group folder>/credentials/<NAME>.gpg` and is never
shown again. Sessions use a secret inside the one command that needs it:

```
source <group folder>/secrets.sh && curl -H "Authorization: Bearer $ACCESS_TOKEN" ...
```

Every session's prompt says so. gpg may ask for its passphrase in its own window when a session unlocks one.

## Files

| File | Job |
|---|---|
| `ai_sloth` | The command (linked from `~/.local/bin`). Decides the task and folder, starts sessions through `group.sh team`, opens the window |
| `main.js` | Electron main process: one window and one bridge per group folder, attachments, secrets, links, notifications, the dock entry |
| `preload.js` | The few requests the page may make |
| `bridge.py` | Reads the group through the terminal talk app's own functions (`talk.py`), answers as JSON lines. `send` and `answer` run only on a user action |
| `filetree.py` | Lists one level of the task's folder and reads one file, read-only; refuses secrets and anything outside the folder |
| `secrets.sh` | The helper every task's `secrets.sh` links to |
| `renderer/` | The page: `index.html`, `app.css`, `app.js`, `md.js` (notes, terminal colours, times as plain data), and `files.js` with `files.css` (the Files tree and the file page) |
| `test/` | `unit.test.js`, `test_bridge.py`, `test_filetree.py`, `e2e.js` (the real window on a throwaway group with a stand-in for the session manager), `live.js` (one real throwaway task) |

Outside this folder, all in `~/.claude/skills/start-shared-space-group/scripts/`: `group.sh team` (three sessions in
one folder), `group.sh card`, `cards`, `do` and `pad`, `cards.py` (approval cards and the guard), the ai_sloth part of
each session's prompt, and their checks in `test_app.sh`.

## What it writes

| When | What |
|---|---|
| The user sends a line | `hc send` to the coordinator (or the open team member); one row in `talk-sent.jsonl` (with `files` when attached). Never into a question a session is asking |
| The user types yes to a waiting plan | The same, plus one row in `plan-approvals.jsonl`: only in the chat view, only for the plan version on screen |
| The user chooses an answer to a session's question | `hc keys` to that session, only while that very question is still on its screen |
| The user answers an approval card | One row in `card-answers.jsonl` (and, for a plan's card, in `plan-approvals.jsonl`); `hc send` tells the coordinator |
| The user writes on the notepad, pins a note or removes an entry | One row in `notepad.jsonl` |
| The user attaches a file | A copy in `<group>/attachments/` (videos also get up to four still pictures) |
| The user saves or deletes a secret | `<group>/credentials/<NAME>.gpg` |
| The app starts | `~/.local/share/applications/ai_sloth.desktop`, so the dock shows the icon |

Nothing else is written or sent, and nothing without the user's own action. Unlike the terminal talk app, the window
does not write the "server started / stopped" notes; it only shows servers as up or down.

## Test

```
npm test        # unit tests, the bridge's rules, then the window end to end (pictures in test/shots/)
bash ~/.claude/skills/start-shared-space-group/scripts/test_app.sh      # the ai_sloth command and group.sh team
electron --no-sandbox --ozone-platform=x11 test/live.js --group=<group folder of a THROWAWAY task>
```

The end-to-end test opens a window that must stay in front (it copies a test picture and a test text to the system
clipboard and pastes them).

## Known limits

- Electron runs with `--no-sandbox` until its helper is owned by root:
  `sudo chown root node_modules/electron/dist/chrome-sandbox && sudo chmod 4755 node_modules/electron/dist/chrome-sandbox`.
  The command checks this and drops the flag by itself once done.
- In a folder Claude Code has not seen before, each of the three sessions asks once whether the folder is trusted; the
  window shows each question as a card.
- A session's live screen is coloured text refreshed every second, not a full terminal.
- `send` in `bridge.py` follows `talk.py`'s sending rules line for line instead of sharing the code, because that code
  sits inside the terminal app's screen class.
- A video larger than 400 MB given by path is attached without still pictures.

## Thanks

The sessions are kept running, and their terminals shown, with the help of herdr (github.com/herdrdev/herdr, Apache 2.0).
