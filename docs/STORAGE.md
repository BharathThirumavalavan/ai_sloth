# Storage and record formats

ai_sloth keeps shared task records outside the task's Git repositories. The task folder holds chat, plans, approvals,
Docs, comments and attachments. The working folder holds the code that the sessions read and edit.

## Main locations

| Location | Contents |
|---|---|
| `~/.config/ai_sloth/config.json` | User-wide settings: default preset, saved presets, pull-request rules, card permissions. `skill/scripts/settings.py` checks it and fills in defaults. `CLAUDE_GROUP_CONFIG` can point to another file. Until `~/.config/ai_sloth` has anything in it, the older `~/.config/claude-group` is read. |
| `~/.config/ai_sloth/presets/<name>/` | A folder preset: `preset.json`, and optionally `roles/` and `sections/`. |
| `~/.config/ai_sloth/notepads/` | The Guidelines. The first run copies in the shipped ones from `skill/notepads/`. |
| `~/.config/ai_sloth/skills/` | The user's own skills (`skill/scripts/skills.py`). |
| `~/.claude/shared-spaces/` | Where task folders live. On first use it links to `~/.local/share/claude-shared-spaces/`. `SHARED_SPACE_ROOT` can override it. |
| `<shared-spaces>/sloth-<id>/` | One task's folder: the records described below. |
| The folder in `group.json` `cwd` | The user's working folder and Git repositories. Every session of the task works there. |
| `~/.local/share/ai_sloth/app.db` | The app database: the task board, step versions, learnings. `AI_SLOTH_APP_DB` can override it. |
| `~/.claude/projects/` | Claude Code session transcripts. `group.json` keeps the session IDs needed to resume. |
| The app's Electron `userData` folder | `tasks.json` (tasks shown in the app), `window.json` (window size and place), `backups/` (copies kept when old records are moved). `AI_SLOTH_USER_DATA` can override it for a test run. |
| `~/.local/state/ai_sloth/desktop.log` | The window's output when the command opens it. |
| `<shared-spaces>/shared-secrets/` | Secrets marked as shared, for every task under that root. |

`ai_sloth rm` deletes the task folder, never the user's working folder. Secrets are kept in the task folder's
`credentials/` directory as encrypted files or keyring markers, never as plain text.

## User settings and presets

`config.json` is plain JSON. Its `preset` picks the default team and `presets` holds the user's named presets. The
built-in presets are `low` (one solo session), `medium` (coordinator, builder, tester) and `high` (the same three on
the strongest model).

```json
{
  "preset": "pair",
  "presets": {
    "pair": {
      "agents": [
        {"name": "coordinator", "role": "coordinator", "model": "sonnet", "effort": "high"},
        {"name": "builder", "role": "builder", "model": "opus", "effort": "medium", "instructions": "Work only in api/."}
      ],
      "steps": ["Plan", "Implement", {"name": "Review", "when": "step:review"}],
      "side_bar": ["steps", "changes", "team", "files"]
    }
  },
  "pull_requests": {
    "match_task_id": true,
    "match_in": ["title", "description", "branch"],
    "made_in_task": "mine",
    "ignore_branches": ["main", "master", "dev-main"]
  },
  "artifacts": {"record": true},
  "session_command": "claude",
  "permissions": {"commit": "ask", "push": "deny"}
}
```

An agent's `role` picks its role card (`coordinator`, `builder`, `tester` or `solo`); `model`, `effort` and
`instructions` tune that session. A step is a name or a name with a `when` sign: `step:<step id>`, a built-in sign
such as `plan_agreed` or `pull_request_merged`, or a file pattern in the task folder.

`side_bar` picks the side bar groups and their order, from `steps`, `changes`, `team`, `secrets`, `pad` (shown as
Guidelines), `files` and `tasks`. A preset that leaves a part out takes it from `medium`.

`permissions` sets each card kind (`implement`, `commit`, `push`, `pull-request`, `pull-request-edit`) to `ask`
or `deny` (an old `ask-each-time` reads as `ask`). `session_command` is `claude` or `ccs claude`. `desktop/ai_sloth preset` and
`desktop/ai_sloth settings` show the presets and settings; `settings.py` is the source of truth.

## Task folder layout

```text
sloth-<id>/
  group.json                  task identity, sessions, folders, preset, optional links
  <task-id>.json              task record: issue, pull requests, artifact links, ignored links, overrides
  prs.json                    short pull-request list for readers
  ai_sloth.db                 task database (SQLite): steps, sessions, decisions, words, progress, activity
  stage.json                  flow, size, step list and the current step
  plan.md                     current plan and its version
  plans/<version>.md          saved plan versions
  plan-approvals.jsonl        the user's yes on each plan version
  inbox.jsonl                 notes and card announcements from sessions
  talk-sent.jsonl             messages the user sent
  cards/<id>.v<version>.json  approval cards as issued
  card-answers.jsonl          the user's answers on cards
  card-used.jsonl             approvals already acted on
  permissions/<id>.json       a session's permission prompt, shown as a card
  permission-answers.jsonl    the user's Allow or Deny on those
  approach/                   approved approaches' starting points and deviation checks
  docs/<slug>.md              Docs: documents, reports and plans
  docs/handoffs/<step>.md     each step session's handoff, e.g. step1.md
  comments.jsonl              review, lint and info comments
  progress.jsonl              progress rows from each session and helper
  reminders.json              reminders a session set
  window-events.jsonl         files a session asked the window to open
  reviews.jsonl               submitted reviews
  terms.jsonl                 meanings of words used in notes
  terms-plain.jsonl           phrases judged ordinary
  whiteboards/<key>.json      saved whiteboard scenes
  build-check.json            the last build check's result
  prompts/                    role prompts and tool-server settings built for each session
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

`group.sh team` writes it when a task starts. A started ai_sloth task looks like this:

```json
{
  "created": "<UTC timestamp>",
  "front": "ai_sloth",
  "preset": "medium",
  "roles": ["coordinator"],
  "agents": {
    "coordinator": {"role": "coordinator", "model": "<model>", "effort": "<effort>", "instructions": "", "skills": []},
    "builder": {"role": "builder", "model": "<model>", "effort": "<effort>", "instructions": "", "skills": []},
    "tester": {"role": "tester", "model": "<model>", "effort": "<effort>", "instructions": "", "skills": []}
  },
  "board": null,
  "cwd": {"builder": "<working folder>", "tester": "<working folder>", "coordinator": "<working folder>"},
  "sessions": {"coordinator": "<session id>"}
}
```

`roles` lists the sessions that run. `group.sh step-start` adds a step session such as `step1`, with `agents.step1`
holding its `role`, `step`, `handoff` path and model. `group.sh qa` adds `qa` with the label `Q&A agent`. A solo
task also has `"card": "solo"`.

### Steps and the task database

`stage.json` is owned by `skill/scripts/stages.py`. It holds `flow`, `size`, `steps` (step ids), `stage` (the current
step's number), `started`, `signed`, `skipped`, `history` and `reopened`.

`ai_sloth.db` follows `skill/schema/task-db.sql`; `app.db` follows `skill/schema/app-db.sql`. Both are opened through
`skill/scripts/db.py`. Each record has an address in the form of `skill/schema/address.json`, such as `step:<id>`,
`decision:<id>` or `learning:<id>`.

| Table | Holds |
|---|---|
| `steps` | Each step instance: step file id and version, status, session, model, effort |
| `sessions` | Each session, with its step and kind |
| `docs` | The Docs index: slug, title, kind (doc, report, plan, handoff), path, who and when |
| `decisions` | What was decided and why, with the session's advice when the user chose otherwise |
| `progress`, `evidence` | The "where we are" list and test evidence that points to files |
| `activity` | One line per answered card, shown in the chat |
| `words` | The task word list |
| `lint_runs`, `lint_findings` | Lint runs and their findings |
| `learnings` (app database) | Learnings, with scope task, repository or everyone |
| `step_versions` (app database) | A copy of each step file as it was when a step started |

### Plans and cards

`plan.md` starts with `version: <number>` and `written: <UTC timestamp>`, then a `---` line and the plan. Each version
is copied to `plans/<version>.md`, so an approval always refers to the text the user saw.

Each file under `cards/` is one card version with its kind's `exact` action. `skill/scripts/cards.py` checks the shape
and the current repository and task state before it issues a card or runs one.

### Chat events

An `inbox.jsonl` note has `at`, `from`, `kind` and `text`, and may have `report`, `picture`, `mermaid`, `files`, `re`
and `asked` (the message it answers), `answer` (a question's choices) and `terms`. A card announcement has `kind`
`card` with the card's `card` id and `version`. Malformed rows are skipped and logged to `talk-errors.log`.

`talk-sent.jsonl` rows have `at`, `text` and optional `files`. A question to the Q&A agent also has `"to": "qa"`. A
row is written only after the session's terminal took the line.

### Approval events

`card-answers.jsonl` rows have `id`, `version`, `hash`, `kind`, `choice`, `text`, `at` and `by`. The hash ties the
answer to the exact card shown. `card-used.jsonl` rows have `id`, `version` and `used_at`, so a card runs once.
An approved plan card also adds a row to `plan-approvals.jsonl` with `version`, `at` and `text`.

### Docs and comments

A Doc's text is `docs/<slug>.md`; its index row is in the task database's `docs` table. Sessions and the window both
write through `skill/scripts/task_docs.py`, so each change records who made it and when.

`comments.jsonl` has one line per change; the latest line per `id` wins. A record has `id`, `at`, `by`, `file`,
`line`, `end_line`, `side`, `commit`, `text`, `kind`, `rule`, `severity`, `blocking`, `body`, `status`, `assignee` and
`replies`. `kind` is `review`, `lint` or `info`; an info comment never blocks.

### Progress and words

A `progress.jsonl` row has `at`, `agent`, `parent`, `working_on`, `progress`, `from_message` and `state`. The window
uses the last row per agent for the status bar and the agents list.

`terms.jsonl` stores meanings for words in notes; `terms-plain.jsonl` remembers phrases judged ordinary. Both are
handled by `skill/scripts/terms.py`. The task word list the window shows is the `words` table.

### Task record and pull requests

`<task-id>.json` is kept by `skill/scripts/task_record.py`. A pull request is included when its title, description or
branch names the task ID, or when it was opened from the task's branch after the task started, by the configured
author. Once in, it stays; a link listed under `ignored` never comes back.

The record also keeps artifact links (`board`, `plan`, `done`, `scratch`) from `group.json` when `artifacts.record` is
on. `prs.json` is a short copy of the pull requests for readers that need less.

## Secrets and attachments

The user enters a secret in the window. `desktop/secret_store.js` keeps it in the desktop keyring when one is
available, with a `<NAME>.keyring` marker, and also writes a GPG copy `<NAME>.gpg` in `credentials/`. Shared secrets
go in `shared-secrets/` beside the task folders.

The value never goes back to the renderer; the window lists only names, when each was saved, and whether it is
shared. Sessions load values through the task's `secrets.sh` inside the one command that needs them, and the guard
refuses them any other route.

When the user attaches a file, the window copies it to `attachments/` and the source stays in place. The file reader
(`desktop/filetree.py`) stays inside the working folder and leaves out `.git` and `node_modules`. Environment and
credential files are marked private: the user can open them, and sessions never see them.

## Source-control data

Git repositories stay in the working folder. Source control reads Git status and diffs and runs the user's Git actions
directly on the repository (`desktop/scm.py`); it keeps no copy.

## Code owners

- Writers and task lifecycle: [`group.sh`](../skill/scripts/group.sh)
- Presets and task overrides: [`settings.py`](../skill/scripts/settings.py)
- Steps: [`steps.py`](../skill/scripts/steps.py), [`stages.py`](../skill/scripts/stages.py)
- Task and app databases: [`db.py`](../skill/scripts/db.py)
- Chat readers: [`group_read.py`](../skill/scripts/group_read.py)
- Docs and comments: [`task_docs.py`](../skill/scripts/task_docs.py), [`comments.py`](../skill/scripts/comments.py)
- Window requests: [`bridge.py`](../desktop/bridge.py)
- Approval records and the guard: [`cards.py`](../skill/scripts/cards.py)
- Pull-request and artifact records: [`task_record.py`](../skill/scripts/task_record.py)
- Secrets and the file boundary: [`secret_store.js`](../desktop/secret_store.js), [`filetree.py`](../desktop/filetree.py)
