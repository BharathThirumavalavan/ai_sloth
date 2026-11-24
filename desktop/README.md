# ai_sloth

Three AI sessions (coordinator, builder, tester) for one task, in a folder you set up, and a desktop window (Electron)
to talk to them. The window shows the chat with the coordinator, the plan, the steps, changed files and their diffs,
each session's live screen and its questions, and the task's secrets. Messages take pictures, videos and files by
paste, drop or the clip button.

## Use it

```
cd <the folder that holds your worktrees>
ai_sloth start .            # or: ai_sloth start abc-123      or: ai_sloth start abc-123 ~/work/abc-123
```

| Command | What it does |
|---|---|
| `ai_sloth start [id] [folder] [--low\|--medium\|--high\|--custom\|--preset <name>]` | Starts the task's sessions (three by default; the preset says how many, see Settings and presets) in the folder and opens the window. No folder: this one. No id: the folder's name. Already running there: opens the window. Stopped: resumes it |
| `ai_sloth [folder]` | The same as start for that folder: `ai_sloth .` |
| `ai_sloth ls` / `status [id]` | Every task with its sessions' state and folder / one task with each Claude session id |
| `ai_sloth open [id]` | Opens the window again. Also opens older groups by name (an ai-plier session, a claude-group task) |
| `ai_sloth stop [id]` / `resume [id]` | Stops the sessions, keeping everything / brings them back with their history |
| `ai_sloth restart [id] [role]` | Stops and starts one session or all, with history (asks first) |
| `ai_sloth logs [id] [role]` / `attach [id] [role]` | Prints a session's screen / puts this terminal on it |
| `ai_sloth secrets [id]` | Names of the saved secrets, never values |
| `ai_sloth preset [show <name> \| save <name> [id] \| rm <name>]` / `settings` | Lists, shows, saves or deletes a preset / says where the settings file is and what it may hold |
| `ai_sloth rm [id]` | Stops the sessions and deletes the task's notes, plan, attachments and secrets (asks first). Your folder is never touched |

No id means the task of the folder you are in. An id is any short name (14 characters at most); a Linear key works
and nothing is changed in Linear. Several tasks run at once, each in its own window; one app holds all windows.
ai_sloth never makes, copies or deletes a worktree: builder and tester work in the same folder.

## Settings and presets

Two files, both plain JSON you edit by hand. `ai_sloth settings` prints where the first one is and what it may hold.

| File | Where | What it is |
|---|---|---|
| `config.json` | `~/.config/ai_sloth/config.json` (until it exists, `~/.config/claude-group/config.json` is read; the first change copies that folder in) | The rules for every task. The tools never write it, except `ai_sloth preset save` and `preset rm`, which you run |
| `<task id>.json` | the task's notes folder (`ai_sloth status <id>` names it) | One task's record: its issue, pull requests and artifact links. Its `"overrides"` change a rule for that task only |

A **preset** is one named set of three things: the sessions a task starts with, the steps the window lists, and the
side bar's groups. Three are built in; `custom` and any other name are yours.

| Preset | Sessions | For |
|---|---|---|
| `low`, shown as Small | one session that plans and builds (sonnet, medium effort) | a small, clear change |
| `medium`, shown as Medium (the default) | coordinator (opus, high), builder (opus, medium), tester (sonnet, medium) | most work |
| `high`, shown as Large | coordinator (opus, high), builder (opus, high), tester (opus, medium) | hard or risky work |
| `custom`, or a name you saved | whatever you wrote | your own team |

```
ai_sloth start abc-123 --low              # also --medium, --high, --custom, --preset <name>
ai_sloth preset                            # every preset; * marks the one a new task starts with
ai_sloth preset show high                  # one preset in full
ai_sloth preset save custom                # a copy of the default one, ready to edit in config.json
ai_sloth preset save review-team abc-123  # the preset task abc-123 runs with, kept under a name
ai_sloth preset rm review-team
```

A preset in `config.json`. Every part may be left out; a part left out is `medium`'s.

```json
{
  "preset": "pair",
  "presets": {
    "pair": {
      "agents": [
        { "role": "coordinator", "model": "sonnet", "effort": "high" },
        { "role": "builder", "model": "opus", "effort": "high", "instructions": "Only touch the api folder." },
        { "name": "builder2", "role": "builder", "model": "sonnet", "effort": "medium", "instructions": "Only the frontend." }
      ],
      "steps": ["Plan", "Build", { "name": "Staging", "when": { "file": "reports/staging.md" } }, "Done"],
      "side_bar": ["steps", "team", "files"]
    }
  }
}
```

| Part | What you may write | Rules |
|---|---|---|
| `agents[].role` | `coordinator`, `builder`, `tester` or `solo` | The role card: what the session is told and allowed. Exactly one session talks to you (`coordinator` or `solo`). `solo` works alone. A coordinator needs at least one builder; a tester is optional |
| `agents[].name` | 1 to 11 small letters and digits | Only needed for a second session of one role (`builder2`). The one that talks to you is always `coordinator` |
| `agents[].model`, `effort` | a model name (`opus`, `sonnet`, `haiku`, or a full id); `low`, `medium`, `high`, `xhigh`, `max` | What the session is started with |
| `agents[].instructions` | text, 4000 characters at most | Added to that session's prompt, after its role card |
| `steps[]` | a name, or `{"name", "when"}` | `when` is the sign that the task reached the step: `start`, `plan_agreed`, `building`, `built`, `tested`, `done`, `pull_request_open`, `pull_request_merged`, or `{"file": "<pattern in the notes folder>", "text": "<optional>"}`. A usual name alone (`"Plan"`) keeps its usual sign. The step shown as "now" is the furthest one whose sign shows |
| `side_bar[]` | any of `steps`, `changes`, `team`, `secrets`, `pad`, `files`, `tasks` | The groups shown, in this order. One left out is not drawn |

What holds, and where it is enforced:

| Rule | Where |
|---|---|
| A preset that cannot be used starts nothing, and says which setting is wrong | `settings.py` (`launch`), run by `ai_sloth start` before any session |
| A task keeps the sessions it started with; a preset is chosen once, when the task is made | `group.json` (`preset`, `roles`, `agents`); `ai_sloth start` says so when another preset is asked for |
| One task's own steps, side bar and pull request rules: `"overrides"` in its `<task id>.json` | `settings.py for_task`, read by the window every 2 seconds |
| A mistake in a setting never breaks the window: the usual steps and side bar show, and a line at the top says what is wrong | `settings.py for_task` (`problem`), `app.js` (the alert line) |
| A session of any name has the permissions of its role card; only the coordinator's kind may ask for a commit | `group.sh` (`kind`, `permissions`) |
| Sessions of an unusual team are told who is in it; a team without a tester is told who tests | `group.sh team_section`, added to every prompt of such a task |

Not settable yet: the role cards themselves (a session's `instructions` add to one, they do not replace it), and the
terminal talk app (`group.sh talk`), which always lists the three usual sessions and the six usual steps.

### The settings pages

Everything above can also be set in the window: `settings` in the footer, or ctrl+, . One short page per topic.

| Page | What it sets | Where it is saved |
|---|---|---|
| Team | A preset's sessions: name, role card, model, effort, extra instructions; copy, rename or delete a preset; save a running task's team as one | `config.json` `"presets"` |
| Human intervention | One of three positions (Hands on, Moderate, Vibe frenzy) that sets every kind of approval, or each kind by itself: ask, ask every time, or never allow. For every task, or for this task only | `config.json` `"permissions"`, or the task's `"overrides"` |
| Steps | A preset's steps and the sign each is reached by. Or this task's own | `config.json` `"presets"`, or the task's `"overrides"` |
| Tasks | The preset new tasks start with, the side bar's groups and their order, which pull requests count, whether page links are kept | `config.json` |

The "Start a task" box lists the presets with their sessions; the one picked is what the task starts with.
A page only draws (`renderer/settings.js`). Every rule is checked where the settings are read (`settings.py overview`
and `act`, through the bridge's `settings_get` and `settings_do`): a change that is wrong in one part saves nothing,
and the page says which part.

## Hands on, Moderate, Vibe frenzy

Every task starts **Hands on**: each approval card waits for your own click, every time. The footer shows the
position of this run (`HANDS-ON`); a click on it opens a small box with the three positions.

| Position | The window approves by itself | Still asks you |
|---|---|---|
| Hands on | Nothing | Everything, every time |
| Moderate | Starting work on a plan, and commits: what stays on this machine | Anything sent outside: a push, a Linear comment, a Slack message |
| Vibe frenzy | The same from the start; a push, a Linear comment or a Slack message after your one "Approve always" for that kind | The first card of each kind sent outside, and every push to a repository's main branch |

Moderate and Vibe frenzy start only after you accept the one line that says what you take on. A card the window
approves is still written and shown, marked "automatic", and the coordinator is told it was automatic.

What ends it: you switch back, the window closes or moves to another task, or the task is restarted. A restarted
task is Hands on again.

What no position ever does:


| Rule | Where it is enforced |
|---|---|
| The position and the kinds it covers are kept only in the window's own process, never in a file | `main.js` (`mode:set`, `card:always`, `card:auto`): a session can write files, and must not be able to give itself this |
| The page cannot claim an automatic approval | `main.js` drops the `vibe` part of any answer the page sends |
| A push to a repository's main branch is asked every time | `bridge.py always_refused` |
| A kind the task's permissions ask for each time is never approved always; a denied kind gets no card | `bridge.py always_refused`, `cards.py new` |
| The guard still lets through only what an approved card shows, word for word | `cards.py` gate, unchanged: an automatic approval is an ordinary answer with the card's fingerprint |

### Permissions

For each kind of approval card you can say what a task may be asked. In `config.json` for every task, or under
`"overrides"` in one task's `<task id>.json`:

```json
{ "permissions": { "slack-message": "ask-each-time", "push": "ask-each-time", "linear-comment": "deny" } }
```

| Value | Meaning |
|---|---|
| `ask` (the default) | You are asked, unless the run's position covers this kind |
| `ask-each-time` | You are asked every time, at every position |
| `deny` | A card of this kind cannot be made in this task; the session is told to say so in a note |

The kinds: `implement` (start work on a plan), `commit`, `push`, `linear-comment`, `slack-message`. A permissions
setting never approves anything; it only narrows what is offered. If the settings file or the task's file cannot be
read, every kind is asked each time until it is fixed.

Known limit: a session can still write `config.json` and a task's `<task id>.json` through its shell, so it could
change `ask-each-time` back to `ask`. That alone approves nothing (you would still have to click "Approve always"),
and the guard is being changed to refuse such writes.

## Approval cards

In an ai_sloth task the user's yes is never a typed word. A session that wants to start building, commit, push, post
a Linear comment or send a Slack message puts up a card (`group.sh card`); the window shows exactly what will be done
and the user presses Approve, Change or Reject. Push, Linear and Slack ask "are you sure" once more.

A permission card: when a session is about to ask in its own terminal for a tool (Claude Code's `PermissionRequest`
hook, `cards.py permission`), the chat shows which session asks and the command or file as given, with Deny and Allow.
The hook waits 45 seconds for that click; with none, the terminal's own prompt decides and the card says so.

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
time, when opened. A click on a file shows it in the main area, with line numbers and a copy button; a markdown file
is shown rendered, with a switch to its raw text. The file view is editable: Edit opens the file's own text, Save
writes it back (the old file kept as one backup in the app's own folder, never the task's), and a file changed on disk
meanwhile is not saved over: Reload or Keep mine. New file makes an empty file in the task's folder. Never listed or
read: anything outside the task's folder (through a link too), `.git`, `node_modules`, key files and `.ssh`, `.aws`
and `.gnupg` folders (`filetree.py` decides); keys show as locked rows. A file over 1 MB shows its first 2000 lines.

A link in a note to a text file of the task (a report) opens on the same page instead of in an outside program. The
page has a "save to notepad" button, which keeps the file's text as a notepad entry.

## Pictures in the chat

A note can carry one chart (`group.sh note ... --with <spec.json>`: a flow of boxes and arrows, or a bar or line chart;
`viz.py` checks it, `renderer/viz.js` draws it) and up to four picture files (`--image <file>`, for screenshots). A
click on either opens it large. Sessions are told to answer in the chat and to make a web page only when the user
asks for one or the answer cannot be shown in the chat.

## A session's own page

A click on a team member shows its screen and its question if it asks one, with no header while it runs. A stopped
session shows a slim bar with Restart (on its model, or on Opus, Sonnet or Haiku); a restart asks first and keeps the
session's history. Its Claude session id is in `ai_sloth status`. A usage limit shows as a notice in the session's own
words. "Back to chat" in the task's top bar (or Esc) leaves any page.

The "+" on Team adds to this task only (never to a preset): a new team member (a name, what it starts from — read-only,
tester or builder — a model, and its role in your own words; the coordinator is told it exists and hands it work), or a
plain terminal in the task's folder, whose row opens its live terminal. Both stay through stop and resume and go with
`ai_sloth rm`. A member or terminal you added has a bin on its row that removes it (asked first); the coordinator,
builder and tester have none. Commands: `ai_sloth member <id> add <name> <readonly|tester|builder> <model>` (role text
on stdin), `ai_sloth member <id> remove <name>`, `ai_sloth terminal <id> [name]` and `ai_sloth terminal <id> close <name>`.

## Tasks in the window

The foot of the side bar lists the tasks opened in this app; a click changes the same window to that task. "+" starts
a task from a folder you pick, and the gear opens the Tasks box: every ai_sloth task with open, logs, stop or resume,
show or hide in the side bar, and remove (asks first; the folder a task works in is never touched). Start, stop and
resume run the `ai_sloth` command itself.

## Environment files

No session of an ai_sloth task opens an environment file (the guard in `cards.py` refuses reading, searching, printing,
copying and editing one, by the shell or a file tool). A session may see that the file is there. Environment files
open for the user only, never for sessions: the Files page opens one for you to read and edit, exactly as it is (no
dots), and never puts its text on the notepad, which sessions read. The same goes for a `credentials` folder and files
named for a secret or a credential.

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

Saved in the window (Secrets, in the side bar): a name and a value typed into a hidden field. The value goes into the
desktop keyring (the Secret Service, unlocked when you log in; service `ai_sloth`, account `<task folder>/<NAME>` or
`shared/<NAME>`), with its first 4 characters as a preview when it is 12 characters or longer. A file
`<NAME>.keyring` beside the task holds only the date it was saved. The value is never shown again: the eye shows the
name, the preview, whom it is for, the date, and Delete. With no desktop keyring the value is encrypted with gpg as
before (the key `claude-vault`, into `<group folder>/credentials/<NAME>.gpg`); a secret saved that way is copied into the
keyring the first time the window lists it, once the keyring gives the value back. For now every secret also keeps a
gpg copy, because an installed ai_sloth older than this one loads secrets from gpg files only.

The keyring is reached with Python's `keyring` package (`desktop/keyring_helper.py`). A copy run from its folder
(`. ./dev.sh`) uses `.venv` beside it (`uv venv .venv && uv pip install --python .venv/bin/python keyring`); an
installed one uses `~/.local/share/claude-group/venv`. `AI_SLOTH_PY` names another Python.

Sessions use a secret inside the one command that needs it:

```
source <group folder>/secrets.sh && curl -H "Authorization: Bearer $ACCESS_TOKEN" ...
```

Every session's prompt says so. No session sees a value: the guard refuses printing, tracing or writing one, listing
the environment, and reading the keyring by any other way (its tools, its bus, code that uses it).

## Files

| File | Job |
|---|---|
| `ai_sloth` | The command (linked from `~/.local/bin`). Decides the task and folder, starts sessions through `group.sh team`, opens the window |
| `main.js` | Electron main process: one window and one bridge per group folder, attachments, secrets, links, notifications, the dock entry |
| `preload.js` | The few requests the page may make |
| `bridge.py` | Reads the group through the terminal talk app's own functions (`talk.py`), answers as JSON lines. `send` and `answer` run only on a user action |
| `filetree.py` | Lists one level of the task's folder, reads one file, and writes the user's own save or new file; refuses key files and anything outside the folder |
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
