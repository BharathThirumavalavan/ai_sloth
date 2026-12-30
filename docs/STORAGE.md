# Storage and record formats

ai_sloth keeps shared task records outside the task's Git repositories. The task folder holds chat, plans, approvals,
Docs, comments and attachments. The working folder holds the code that the sessions read and edit.

## Main locations

These are the same on Linux, macOS and Windows; `~` is the user's home folder on each.

| Location | Contents |
|---|---|
| `~/.config/ai_sloth/config.json` | User-wide settings: default preset, saved presets, card permissions, the session command. `skill/scripts/settings.py` checks it and fills in defaults. `CLAUDE_GROUP_CONFIG` can point to another file. Until `~/.config/ai_sloth` has anything in it, the older `~/.config/claude-group` is read. |
| `~/.config/ai_sloth/work-modes.json` | How freely Claude works: `careful` (shown as Hands on), `balanced` or `free` (`skill/scripts/work_mode.py`). `projects` remembers the last choice per repository folder, shared by its worktrees (another clone has its own, because an address in `.git/config` can be changed by a script); `tasks` holds what the guard reads. A task takes its projects' most careful mode once, before its first session starts; after that only a click changes it. |
| `~/.yaana/` | Not ai_sloth's: the separate Yaana application's data. ai_sloth reads only `app.json`, to find the program, and starts it only when `"yaana": true` is in `config.json` (`skill/scripts/yaana_link.py`). |
| `~/.config/ai_sloth/presets/<name>/` | A folder preset: `preset.json`, and optionally `roles/` and `sections/`. |
| `~/.config/ai_sloth/notepads/` | The Guidelines. The first run copies in the shipped ones from `skill/notepads/`. |
| `~/.config/ai_sloth/claude/` | ai_sloth's own Claude Code folder: its sign-in, the sign-ins of web tool servers, and the transcripts of its sessions. The user's own `~/.claude` is never changed (`skill/scripts/claude_folder.py`). |
| `~/.config/ai_sloth/mcp.json`, `setup.json`, `skills/` | What the user added for every task: tool servers, the record of hooks, never-allow rules and what is switched off, and skills (`skill/scripts/additions.py`). |
| `~/.config/ai_sloth/readable/` | Optional: `readable.py`, `rules.md` and `shorthand.md`, the user's own checks on how replies read. Without them the checks are skipped. |
| `~/.config/ai_sloth/steps/` | The user's own session types (`skill/scripts/steps.py`). |
| `~/.claude/shared-spaces/` | Where task folders live. On first use it links to `~/.local/share/claude-shared-spaces/`. `SHARED_SPACE_ROOT` can override it. |
| `<shared-spaces>/sloth-<id>/` | One task's folder: the records described below. |
| The folder in `group.json` `cwd` | The user's working folder and Git repositories. Every session of the task works there. |
| `~/.config/ai_sloth/claude/projects/` | Claude Code session transcripts. A task started before ai_sloth had its own folder keeps its transcripts in `~/.claude/projects/`. `group.json` keeps the session IDs needed to resume. |
| The app's Electron `userData` folder: `~/.config/ai_sloth` on Linux, `~/Library/Application Support/ai_sloth` on macOS, `%APPDATA%\ai_sloth` on Windows | `tasks.json` (tasks shown in the app), `window.json` (window size and place), `backups/` (copies kept when old records are moved). `AI_SLOTH_USER_DATA` can override it for a test run. |
| `~/.local/state/ai_sloth/desktop.log` | The window's output when the command opens it. |
| `<shared-spaces>/shared-secrets/` | Secrets marked as shared, for every task under that root. |

`ai_sloth rm` deletes the task folder, never the user's working folder. Secrets are kept in the task folder's
`credentials/` directory as encrypted files or keyring markers, never as plain text.

## User settings and presets

`config.json` is plain JSON. Its `preset` picks the preset new tasks start with and `presets` holds the user's named
presets. A preset is what a task's sessions get beyond their session type: its connections, the MCP servers they may
use. The built-in `default` adds nothing.

```json
{
  "preset": "with-sentry",
  "presets": {
    "with-sentry": {"connections": {"tools": ["sentry"]}}
  },
  "session_command": "claude",
  "permissions": {"commit": "ask", "push": "deny"}
}
```

Older keys such as `agents`, `steps` and `side_bar` are ignored. A session's model and effort are picked in the start
dialog, with the session type's own as the default.

`permissions` sets each card kind (`implement`, `commit`, `push`, `pull-request`, `pull-request-edit`) to `ask`
or `deny` (an old `ask-each-time` reads as `ask`). `session_command` is `claude` or `ccs claude`. `desktop/ai_sloth preset` and
`desktop/ai_sloth settings` show the presets and settings; `settings.py` is the source of truth.

## What the user adds

Tool servers, skills, hooks and never-allow rules are kept at two levels with the same files: the settings folder for
every task, and `<task folder>/setup/` for one task. The task's version of a name wins, and a preset's connection wins
over both.

```json
{"skills": {"release-notes": {"types": []}}, "servers": {"issues": {"types": []}},
 "off": {"skills": [], "servers": []}, "never": ["Bash(git push *)"]}
```

An empty `types` means every session type. A secret is written as `${NAME}`; its value stays in Secrets, and
`skill/scripts/server_launch.py` gives it to that server only. Sessions cannot write these files: only a card the user
answers, or Settings, changes them.

Settings › Connections › Export saves a `.zip` with `manifest.json` and the picked skills, tool servers, hooks and rules
(`skill/scripts/setup_file.py`). It holds no secret values and no sign-ins; the export names what was left out. Presets,
the user's session types and Guidelines are not in it.

## Task folder layout

```text
sloth-<id>/
  group.json                  task identity, sessions, folders, preset, optional links
  <task-id>.json              task record: issue, overrides
  published.json              when a pull request was last opened from Source control, and the ones opened
  ai_sloth.db                 task database (SQLite): steps, decisions, words, progress, activity, entities
  plan.md                     current plan and its version
  plans/<version>.md          saved plan versions
  plan-approvals.jsonl        the user's yes on each plan version
  inbox.jsonl                 notes and card announcements from sessions
  talk-sent.jsonl             messages the user sent
  deliveries.jsonl            which of them each session confirmed, and which were sent again
  cards/<id>.v<version>.json  approval cards as issued
  card-answers.jsonl          the user's answers on cards
  card-used.jsonl             approvals already acted on
  permissions/<id>.json       a session's permission prompt, shown as a card
  permission-answers.jsonl    the user's Allow or Deny on those
  approach/extra.json         the rule waivers the user approved
  docs/<slug>.md              Docs: documents, reports and plans
  docs/handoffs/<session>.md  each session's handoff, e.g. chat1.md
  docs/goals/<session>.md     each session's agreed goal and its checks
  docs/parked.md              items sessions set aside, and what the user decided for each
  comments.jsonl              review, lint and info comments
  lint-missing.json           per repository, the linters the last lint run found not installed
  progress.jsonl              progress rows from each session
  reminders.json              reminders a session set
  window-events.jsonl         files a session asked the window to open
  reviews.jsonl               submitted reviews
  terms.jsonl                 meanings of words used in notes
  terms-plain.jsonl           phrases judged ordinary
  whiteboards/<key>.json      saved whiteboard scenes
  prompts/                    prompts and tool-server settings built for each session
  reports/  notes/            session reports and notes
  attachments/                copies of files attached in the window
  credentials/<NAME>.gpg      encrypted task secrets (<NAME>.keyring when kept in the desktop keyring)
```

Some records exist only when the task uses that feature. Older tasks may have extra files such as `decisions.md`,
`points/`, `members/`, or `notepad.jsonl` and `notes.jsonl`, which are moved into Docs once.

## Record shapes

JSONL means one JSON object per line, appended as events happen. The shapes below are what the writers produce;
the linked code holds the checks.

### `group.json`

`group.sh team` writes it when a task starts, with no session yet. `group.sh helper new` adds one session for each
start from the + in Sessions. A task with one Build session looks like this:

```json
{
  "created": "<UTC timestamp>",
  "front": "ai_sloth",
  "preset": "default",
  "agents": {
    "chat1": {"role": "helper", "helper": true, "model": "opus", "effort": "medium", "label": "Build",
              "handoff": "<task folder>/docs/handoffs/chat1.md", "step": "implement", "code": true,
              "after": "<handoff it started from>", "goal": "<goal in one line>"}
  },
  "cwd": {"coordinator": "<working folder>", "chat1": "<working folder>"},
  "sessions": {"chat1": "<session id>"}
}
```

`step` is the session type's id from `skill/steps/`. `code` is the start dialog's May change code, `after` the handoff
picked in Start from, and `goal` a goal it was given, such as a parked item; each is there only when set. `cwd.coordinator` is
the working folder the task started in; the key keeps its old name.

`one_time: true` marks a one-time session; naming it removes the key. `draft: true` beside it marks a folder's start
page before its first message: it is in no list. `skill/scripts/one_time.py` writes both and, once when the app starts,
picks what to delete: unused start pages, and one-time sessions whose last message is more than 30 days old. It keeps
one that runs, whose last message cannot be read, or that holds a repository; the app keeps one open in a window.
Claude Code's transcripts are not deleted.

### The task database

`ai_sloth.db` follows `skill/schema/task-db.sql` and `skill/schema/entities.sql`, opened through `skill/scripts/db.py`,
which brings an older file up to schema version 6. Version 5 drops the unused `task` and `sessions` tables, the unused
`steps` columns and `progress.seen`; it touches no other data. Version 6 drops the never-written `decisions.step`,
rebuilding the table with every row kept in order. There is no app database. Each record has an address in the form of `skill/schema/address.json`, such as `step:<id>`,
`decision:<id>` or `word:<id>`.

| Table | Holds |
|---|---|
| `steps` | One row per typed session that recorded files, lint or progress: its name, type, status and doing-now line |
| `step_files` | The files each typed session changed |
| `docs` | The Docs index: slug, title, kind (doc, report, plan, handoff), path, who and when |
| `decisions` | What was decided and why, with the session's advice when the user chose otherwise |
| `progress`, `evidence` | The "where we are" list and test evidence that points to files |
| `activity` | One line per answered card, shown in the chat |
| `words` | The task word list |
| `lint_runs`, `lint_findings` | Lint runs and their findings |
| `notes`, `secrets`, `changes` | Old notes moved in once, secret names a task needs, and who changed which record when |
| `entities`, `links`, `events`, `chats`, `terminals`, `reviews`, `comments`, `messages`, `errors` | Records with a short id and an origin (`skill/schema/entities.sql`) |

### Plans and cards

`plan.md` starts with `version: <number>` and `written: <UTC timestamp>`, then a `---` line and the plan. Each version
is copied to `plans/<version>.md`, so an approval always refers to the text the user saw.

Each file under `cards/` is one card version with its kind's `exact` action. A `several-steps` card holds commit, push,
pull-request and pull-request-edit actions in `exact.steps`: per step its `kind` and one action per repository.
`cards.py` adds two facts from git: a commit's `parent`, the commit the branch was on when the card was written, and a
push's `unpushed`, the `count` of commits its remote does not have yet and the newest 50 of them as `commits` (`commit`,
`message`). For a push of the card's own commit these are the ones under it. A changed list stops the card.
`skill/scripts/cards.py` checks the shape and the current repository and task state before it issues a card or runs one.

### Chat events

An `inbox.jsonl` note has `at`, `from`, `kind` and `text`, and may have `report`, `picture`, `mermaid`, `files`, `re`
and `asked` (the message it answers), `answer` (a question's choices) and `terms`. A card announcement has `kind`
`card` with the card's `card` id and `version`. Malformed rows are skipped and logged to `talk-errors.log`.

`talk-sent.jsonl` rows have `at`, `text`, `to` (the session it went to) and optional `files`, `words` and `length`. A row is
written only after the session's terminal took the line; `tracked` says its receipt is expected.

`deliveries.jsonl` rows have `at`, `n` (the message's number), `to` and `what`: `received`, written by the session's
own hook when the message reaches it, or `typed again`. A tracked message with no `received` row after 10 seconds shows
"Not received by the session" with Send again.

### Approval events

`card-answers.jsonl` rows have `id`, `version`, `hash`, `kind`, `choice`, `text`, `at` and `by`. The hash ties the
answer to the exact card shown. `card-used.jsonl` rows have `id`, `version` and `used_at`, so a card runs once,
and a commit card's row the `commit` made. For a
`several-steps` card the answer also has `steps`, the kinds the user turned on, and `card-used.jsonl` gets a row with
`step`, `repo` and `commit` for each part done; the card is used up when every part turned on is done.
An answered plan card has `answers`, one `{"answer": "fix" or "leave", "text"}` for each change, in the plan's order; a
row without them, from before, agrees to the whole plan. An approved plan card also adds a row to `plan-approvals.jsonl` with `version`, `at` and `text`.

### Docs and comments

A Doc's text is `docs/<slug>.md`; its index row is in the task database's `docs` table. Sessions and the window both
write through `skill/scripts/task_docs.py`, so each change records who made it and when.

`comments.jsonl` has one line per change; the latest line per `id` wins. A record has `id`, `at`, `by`, `file`,
`line`, `end_line`, `side`, `commit`, `text`, `kind`, `rule`, `severity`, `blocking`, `body`, `status`, `assignee` and
`replies`. `kind` is `review`, `lint` or `info`; an info comment never blocks.

### Progress and words

A `progress.jsonl` row has `at`, `agent`, `parent`, `working_on`, `progress`, `from_message` and `state`. The chat
shows them as progress lines.

The task database's `progress` table holds each session's progress items, with the session that wrote them. A
session's Progress panel reads them, and an answer to an assumed item is kept there until the session gets it.

`terms.jsonl` stores meanings for words in notes; `terms-plain.jsonl` remembers phrases judged ordinary. Both are
handled by `skill/scripts/terms.py`. The task word list the window shows is the `words` table.

### Pull requests

The status bar and the Tasks board card list the task's pull requests: the ones opened from Source control (`published.json`), plus
the ones GitHub's API lists for each repository's branch, with the saved `GITHUB_TOKEN`; those are kept in
`pull-requests-found.json`. The window asks once when the task opens, after Open pull request and on the Source Control refresh
button. Without a saved token, or offline, no new ones are found and no error shows.

## Secrets and attachments

The user enters a secret in the window. `desktop/secret_store.js` keeps it in the desktop keyring when one is
available (the Secret Service on Linux, the Keychain on macOS, the Credential Manager on Windows), with a
`<NAME>.keyring` marker, and also writes a GPG copy `<NAME>.gpg` in `credentials/`. On macOS and Windows the copy is
written only when `gpg` is installed or there is no keyring. Shared secrets go in `shared-secrets/` beside the task
folders.

The value never goes back to the renderer; the window lists only names, when each was saved, and whether it is
shared. Sessions use values with their `use_secret` tool, which loads them (`skill/scripts/secret_values.py`) for the one command that needs them, and the guard
refuses them any other route.

When the user attaches a file, the window copies it to `attachments/` and the source stays in place. The file reader
(`desktop/filetree.py`) stays inside the working folder and leaves out `.git` and `node_modules`. Environment and
credential files are marked private: the user can open them, and sessions never see them.

## Source-control data

Git repositories stay in the working folder. Source control reads Git status and diffs and runs the user's Git actions
directly on the repository (`desktop/scm.py`); it keeps no copy.

## Code owners

- Writers and task lifecycle: [`group.py`](../skill/scripts/group.py)
- Presets and task overrides: [`settings.py`](../skill/scripts/settings.py)
- Session types: [`steps.py`](../skill/scripts/steps.py)
- Parked items: [`parked.py`](../skill/scripts/parked.py)
- Task and app databases: [`db.py`](../skill/scripts/db.py)
- Chat readers: [`group_read.py`](../skill/scripts/group_read.py)
- Docs and comments: [`task_docs.py`](../skill/scripts/task_docs.py), [`comments.py`](../skill/scripts/comments.py)
- Window requests: [`bridge.py`](../desktop/bridge.py)
- Approval records and the guard: [`cards.py`](../skill/scripts/cards.py)
- Pull requests and their records: [`publish.py`](../skill/scripts/publish.py)
- Secrets and the file boundary: [`secret_store.js`](../desktop/secret_store.js), [`filetree.py`](../desktop/filetree.py)
