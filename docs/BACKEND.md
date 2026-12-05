# ai_sloth backend: modules, how a task moves, and how the window talks to it

Checked against the code in this folder on 5 Dec. Every line points at `file:line`. Paths are from the repository root.
The design this is measured against: `/home/bharath/Development/tools/ai_sloth/docs/step-spec/README.md` (the spec).

## 1. What ai_sloth is

- A desktop window (Electron, `desktop/`) and an engine (`skill/scripts/`) that run Claude Code sessions on one task, in one folder, on one branch.
- Every task starts as a plain chat; once the user picks a flow and a size it runs as steps, one session per step (`skill/flows.json:2`, `skill/scripts/group.sh:1454`).
- The user sees and approves everything in the window: chat, cards, diffs, comments, notepad, terminals (`skill/scripts/group.sh:415-417`).

## 2. Modules

The spec's 15 modules (spec section 2), mapped to the files that do the work today.

| # | Module | What it does | Files | Data | Status |
|---|---|---|---|---|---|
| 1 | Task (the chat) | Start, list, switch, stop, resume, remove a task | `desktop/main.js:621-707`, `desktop/bridge.py:1165`, `skill/scripts/group.sh` | `<shared-spaces>/sloth-<id>/group.json` (`desktop/main.js:93-99`). App db `tasks` (`skill/schema/app-db.sql:9`) is never written | Built on folders; database table unused |
| 2 | Board | Tasks panel in the window; Linear copy read on request | `desktop/renderer/shell.js:234`, `skill/scripts/linear_board.py:2-7` | `<task>/linear.json`, `skill/app/board.json` | Partly: `board_refresh` exists in the bridge (`desktop/bridge.py:1344`) but the window may not call it (`desktop/main.js:54`) |
| 3 | Steps | Step files, flows, the task's current step, step sessions | `skill/scripts/steps.py`, `skill/scripts/stages.py`, `skill/steps/*.json`, `group.sh step-start` (`:1454-1484`) | `<group>/stage.json` (`skill/scripts/stages.py:60`), `group.json` `agents.stepN` (`skill/scripts/group.sh:1476-1481`); app db `step_versions` only through `db.record_step_version` (`skill/scripts/db.py:135`), which nothing calls | Partly: engine built, window has no buttons for it (section 7) |
| 4 | Sessions | One terminal per session, started with prompt, tools, model, effort | `skill/scripts/group.sh:167-230`, `desktop/ptyhost.js`, `skill/scripts/ptyctl.py` | `group.json` `sessions`/`models`; history stays in Claude Code's transcript | Built; task db `sessions` table (`skill/schema/task-db.sql:35`) unused |
| 5 | Progress | The "where we are" board and reminders | `skill/scripts/activity.py:131` (`progress_update`, `progress_board`) | `<group>/progress.jsonl` (`skill/scripts/activity.py:90`); task db `progress`, `evidence` unused | Partly |
| 6 | Docs | Task documents and notes as markdown | `skill/scripts/task_docs.py` | `<group>/docs/<slug>.md` + task db `docs`, `notes` (`skill/scripts/task_docs.py:69-117`) | Built |
| 7 | Comments | Line comments and review findings with a severity | `skill/scripts/comments.py`, `desktop/bridge.py:1223-1288` | `<group>/comments.jsonl` (`skill/scripts/comments.py:3`); task db `comments` unused | Built (JSON file, not the database) |
| 8 | Words | Task word list and term links in notes | `skill/scripts/terms.py`, `skill/scripts/note_words.py:62`, `add_word` tool (`skill/scripts/notepad_mcp.py:429`) | task db `words` | Partly: a word can be added, never approved (section 7) |
| 9 | Learnings | A session saves a learning with scope task; the user keeps (widens), edits or stops it | `skill/scripts/notepad_mcp.py` `learning_add`, `desktop/lists.py` `learnings_list` / `learning_do` | app db `learnings` (`skill/schema/app-db.sql:36`) | Yes; a step session's prompt lists repository and everyone learnings (`session_tools.py learnings`), `list` module learning reads more |
| 10 | Decisions | Push-back cards; the user's pick saved with the advice | `skill/scripts/notepad_mcp.py:391-397`, `:460-467` | task db `decisions`; also `<group>/decisions.md` for approval cards (`skill/scripts/cards.py:548-549`) | Partly: same as 9 |
| 11 | Lint | Rule checks, repository lint, baseline and build check | `skill/scripts/rules.py:872-958`, `skill/app/lint.json` | `<group>/build-baseline.json`, `<group>/build-check.json` (`skill/scripts/rules.py:932,957`); task db `lint_runs`, `lint_findings` unused | Partly: build check is a command only |
| 12 | Secrets | Tokens by name; values never shown | `desktop/secret_store.js:1-3`, `use_secret` (`skill/scripts/notepad_mcp.py:256`) | Desktop keyring, gpg files where there is none; task db `secrets` unused | Built |
| 13 | Source control | Diff, stage, commit, branches; Publish by the app | `desktop/scm.py:584`, `skill/scripts/publish.py`, `skill/scripts/worktree.sh` | git itself | Partly: Publish not reachable from the window (section 7) |
| 14 | File editor | Edit any task file, Monaco | `desktop/filetree.py`, `desktop/bridge.py:1006-1133`, `desktop/renderer/editor.js` | the files; one backup in the app's folder (`desktop/main.js:114-116`) | Built |
| 15 | Terminal | Session terminals and plain shells | `desktop/ptyhost.js:1-13`, `desktop/main.js:730-813` | headless xterm screen in the host (`desktop/ptyhost.js:4-5`) | Built |

Also used throughout: approval cards and the guard hook (`skill/scripts/cards.py:2-20`), the task notepad (`skill/scripts/task_pad.py`, `<group>/notepad.jsonl`), skills (`skill/scripts/skills.py`, `skill/scripts/skill_install.py`), settings and presets (`skill/scripts/settings.py`), clean-up (`skill/scripts/purge.py`).

The two databases are opened by `skill/scripts/db.py:39-44`: `<task folder>/ai_sloth.db` and `~/.local/share/ai_sloth/app.db`. Of the 16 task tables (`skill/schema/task-db.sql:7-176`) only `docs`, `notes`, `decisions`, `words` and `changes` are written today (`skill/scripts/task_docs.py:99`, `skill/scripts/notepad_mcp.py:437,462,465,485`).

## 3. How a task moves

```mermaid
flowchart TD
  A[New task: tasks:new / tasks:make<br/>ai_sloth start] --> B[Plain chat: coordinator session]
  B -->|group.sh flow &lt;flow&gt; &lt;size&gt;| C[stage.json: flow, size, step list from flows.json]
  C --> D[group.sh step-start &lt;step&gt;]
  D -->|kind builder or tester| E[Step session stepN<br/>prompt layers, plugin, model, effort]
  D -->|kind app, publish| P[publish.py card]
  E --> F[Handoff file docs/handoffs/stepN.md]
  F --> G[sign_stage, then the user's stage card<br/>stages.move]
  G -->|end of Implement| H[group.sh build-check<br/>rules.py vs baseline]
  H --> T[Test step, Review step]
  T -->|failed: user clicks Back| K[group.sh back implement or plan]
  K --> D
  T --> P
  P -->|user ticks| Q[publish.py run: commit, push, pull request]
  Q --> R[archived_at in group.json]
  R -->|app start, older than 30 days| S[purge.py removes folders]
```

1. **New task.** The window's New task runs the `ai_sloth start` command (`desktop/main.js:639-661`), or `start --repos` to make worktrees first (`desktop/main.js:664-685`, `skill/scripts/worktree.sh`). The task is a plain chat with a coordinator; with no `stage.json` there is no step gate (`skill/scripts/stages.py:9`). The build baseline is taken once in the background (`skill/scripts/group.sh:1557-1558`, `skill/scripts/rules.py:930-933`).
2. **Flow and size.** `group.sh flow <feature|bug|research> <breeze|journey|odyssey>` (`skill/scripts/group.sh:1433-1438`) calls `stages.start`, which writes the step list from `skill/flows.json:9-11` into `stage.json` (`skill/scripts/stages.py:106-121`), then starts the first step. Breeze runs `case-plan-change, test, review, publish`; Journey and Odyssey run the full list (`skill/flows.json:9-10`).
3. **Each step session.** `group.sh step-start <id>` (`skill/scripts/group.sh:1454-1484`):
   - ends the last step's session but keeps its history and handoff (`:1464-1467`);
   - reads `model`, `effort`, `kind` from the step file (`:1460-1461`); for example Implement is Opus, high effort, `may_change_code: true` (`skill/steps/implement.json`), Test is Haiku, low effort (`skill/steps/test.json`);
   - writes `agents.stepN = {role, step, handoff, model, effort, after}` into `group.json` (`:1476-1481`) and launches it (`:1482`);
   - asks Linear to follow the step as `skill/app/board.json` says (`:1468-1469`);
   - a step of kind `app` (Publish) gets no session: `publish.py card` makes its card (`:1470-1474`).
4. **Prompt layers**, in the order `build_prompt` writes them (`skill/scripts/group.sh:403-653`): the engine's environment part (`:411-450`) → `app/instructions.md` then the step's instruction and fields (`skill/scripts/steps.py:127-137`, called at `group.sh:453`) → preset includes → `approvals.md` (`:468`) → the window's tool guide (`:469`) → secrets and connections → the user's own instructions for that kind of session (`:680-689`, carried over at `:1478`) → the user's "Session rules" notepad (`:648-650`) → the handoff to read first and the one to write (`:393-400`, `:652`). The spec puts user instructions before the handoff; that order holds.
5. **Plugin.** A step session gets `--plugin-dir skill/plugin` (20 skills, 2 agents in `skill/plugin/skills`, `skill/plugin/agents`); the chat gets the user's own skills folder instead (`skill/scripts/group.sh:182-191`). Tools come from `notepad_mcp.py` via `--mcp-config` (`:222-226`).
6. **Code guard.** A hook on every edit and shell command (`skill/scripts/cards.py:12-13`) refuses code edits while the current step's file says `may_change_code: false` (`skill/scripts/cards.py:1259-1262`, `skill/scripts/stages.py:223-240`). Sessions may not run `flow`, `back` or `step-start` themselves: those are the user's clicks (`skill/scripts/cards.py:1147-1150`).
7. **Handoff and quick summary.** The handoff is `<group>/docs/handoffs/stepN.md` with the headings in `skill/schema/handoff.json` (`skill/scripts/group.sh:1476`). `group.sh stage sign` refuses until every heading is there (`skill/scripts/group.sh:1568`). `group.sh glance` prints the quick summary from it (`skill/scripts/group.sh:1445-1448`, `skill/scripts/steps.py:121-125`).
8. **Moving on.** The session signs off (`skill/scripts/stages.py:123-136`); the user's approved stage card moves `stage.json` (`skill/scripts/cards.py:540-544`).
9. **Build check.** `group.sh build-check` (`skill/scripts/group.sh:1450-1452`) runs `rules.py build-check`: lint plus the repository's build command from `skill/app/lint.json`, counting only what is new since the baseline (`skill/scripts/rules.py:936-958`).
10. **Test, Review, Back.** After a failed test or review, `group.sh back implement|plan "<why>"` records the move and starts that step again (`skill/scripts/group.sh:1440-1443`, `skill/scripts/stages.py:195-208`; allowed only from `test` or `review`, `:24-25`).
11. **Publish by the app.** `publish.py card` lists per repository commit, push, pull request; `publish.py run` does only what was ticked, using the saved `GITHUB_TOKEN`, then Linear moves as `board.json` says (`skill/scripts/publish.py:2-6`, `desktop/bridge.py:1330-1340`).
12. **Archive and clean-up.** At every app start (never on a timer) `purge.py` removes tasks whose `group.json` has `archived_at` older than 30 days, and only worktrees with nothing uncommitted or unpushed (`desktop/main.js:846-849`, `skill/scripts/purge.py:2-8`).

## 4. Names

| Name | Means | Lives in |
|---|---|---|
| Task | One piece of work; one folder, one branch | `<shared-spaces>/sloth-<id>/` (`desktop/main.js:95`) |
| Group folder | The task's own folder: `group.json`, notes, cards, docs, handoffs | same; `group.json` is the task's record |
| Task folder | Where the code is: the folder the user chose, or worktrees | `group.json` `cwd` (`desktop/main.js:202`), `skill/scripts/worktree.sh` |
| Flow | Feature, Bug or Research | `skill/flows.json:8-11`, `stage.json` `flow` |
| Size | Breeze, Journey or Odyssey | `skill/flows.json:3-7`, `stage.json` `size` |
| Step (file) | One kind of work with goal, model, effort, `may_change_code` | `skill/steps/*.json`, format `skill/schema/step.schema.json` |
| Step session | One run of a step, named `step1`, `step2` ... | `group.json` `agents.stepN` (`skill/scripts/group.sh:1458`) |
| Stage | The task's n-th step; "stage n" in cards and `stage.json` | `<group>/stage.json` (`skill/scripts/stages.py:2-4`) |
| Session | One Claude Code process in its own terminal | pty host terminal `<issue>-<role>` (`desktop/main.js:777`) |
| Role | The card a session follows: coordinator, builder, tester, or a member | `skill/roles/*.md`, `group.json` `roles`, `agents` |
| Preset | Which sessions start, with model and effort | `skill/scripts/settings.py:411` |
| Handoff | The markdown a step leaves for the next | `<group>/docs/handoffs/stepN.md`, headings `skill/schema/handoff.json` |
| Glance / quick summary | Agreed, Not verified yet, Next, copied from the handoff | `skill/scripts/steps.py:121-125`, `skill/schema/handoff.json:17` |
| Approval card | One exact action waiting for the user's Approve (commit, push, stage move, post) | `skill/scripts/cards.py:2-5`, `<group>/cards/` (`:464`) |
| Ask card | A session's question card: push-back, skill request | `<group>/ask-cards/a<n>.json` (`skill/scripts/notepad_mcp.py:213,371-383`) |
| Permission card | A session's own permission prompt shown in the window | `skill/scripts/cards.py:555`, `<group>/permissions/` (`:576-577`) |
| Push-back | A session argues against the user's choice; the user picks | `push_back` tool (`skill/scripts/notepad_mcp.py:187,391`) |
| Decision | The user's pick, with the session's advice when it was overruled | task db `decisions` (`skill/schema/task-db.sql:119`) |
| Learning | Something learned in a task; the user may keep it for its repository or everyone | app db `learnings` (`skill/schema/app-db.sql:36`) |
| Word list | Task words and meanings | task db `words` (`skill/schema/task-db.sql:130`), `skill/scripts/terms.py` |
| Note | One line from a session to the user in the chat | `<group>/inbox.jsonl` (`skill/scripts/group.sh:1014`) |
| Notepad | What the user and sessions keep to come back to | `<group>/notepad.jsonl` (`skill/scripts/task_pad.py:2`) |
| Global notepads | The user's guidelines for every task, some with machine checks | `skill/scripts/rules.py:2` |
| Document | A design, report or plan as markdown | `<group>/docs/<slug>.md` + task db `docs` |
| Comment | A note on a line of code or a document | `<group>/comments.jsonl` (`skill/scripts/comments.py:2-4`) |
| Finding | A comment of kind review or lint, with a severity, that may block | same, `severity`, `blocking` (`desktop/bridge.py:1217-1218`) |
| Baseline | Lint and build output at task start | `<group>/build-baseline.json` (`skill/scripts/rules.py:930-933`) |
| Build check | Lint and build again; only new problems count | `<group>/build-check.json` (`skill/scripts/rules.py:936-958`) |
| Vibe mode | Window approves chosen card kinds by itself; held in memory only | `desktop/main.js:487-505` |
| Bridge | The Python process the window asks for everything | `desktop/bridge.py` |
| Pty host | The process holding every terminal | `desktop/ptyhost.js` |

## 5. How the window talks to the backend

```mermaid
flowchart LR
  R[renderer/*.js<br/>window.sloth] -->|ipcRenderer.invoke / send| P[preload.js]
  P --> M[main.js ipcMain handlers]
  M -->|one JSON line per request on stdin| B[bridge.py<br/>6 worker threads]
  B -->|imports| E[skill/scripts/*.py]
  M -->|execFile| C[ai_sloth command, group.sh, worktree.sh, hc]
  M -->|unix socket, JSON lines| H[ptyhost.js terminals]
  E -->|hc ptyctl.py| H
  W[@parcel/watcher] -->|changed, files:changed| R
```

- **Page to main.** The page has no Node access (`contextIsolation`, `sandbox`, `desktop/main.js:324`). `preload.js` exposes one object, `window.sloth` (`desktop/preload.js:9`); the renderer calls it `api` (`desktop/renderer/app.js:8`). Every call is `ipcRenderer.invoke` or `send` to a named channel.
- **Main to bridge.** One `bridge.py <issue> <group folder>` process per window (`desktop/main.js:113-116`). A request is one line `{"id", "cmd", "args"}` on its stdin; the answer is one line `{"id", "result"}` on stdout (`desktop/main.js:144-150`, `desktop/bridge.py:1385-1398`). Requests run on 6 threads (`desktop/bridge.py:1402`). If the bridge dies, waiting calls get `{error}` and it restarts up to 5 times, 1 s apart (`desktop/main.js:134-137`). Main only passes names in its allowlist (`desktop/main.js:54,475`), checks attachments are this window's own (`:476-480`) and strips `vibe` from `card_answer` (`:481`). The bridge checks a named session belongs to the task and a repository is the task's (`desktop/bridge.py:1365-1375`).
- **Main to commands.** Starting, stopping, resuming, removing tasks and sessions runs the `ai_sloth` command or `hc` with `execFile` (`desktop/main.js:606-616`).
- **Terminals.** `term:open` opens a socket to the pty host and sends `attach` (`desktop/main.js:752-792`). Output comes back as `term:data` in 5 ms batches with flow control by `term:ack`; `term:end` when it exits (`:769-788`, `:806-809`). The engine reaches the same host through `skill/scripts/hc` → `ptyctl.py` (`skill/scripts/ptyctl.py:2-16`); protocol at `desktop/ptyhost.js:7-13`.
- **File-watcher events.** Main watches the group folder and sends `changed` 75 ms after the last change (`desktop/main.js:204-211`); it watches the Files list's open folders and the task's git folders and sends `files:changed` with the paths (`:212-265`). The window reads again on those, on focus and on becoming visible (`desktop/renderer/app.js:1263-1266,1315,1327-1328`).
- **Static files.** `sloth://app/...` serves fonts, Mermaid, components (`desktop/main.js:351-370,843`).

### IPC channels (preload → main)

| Channel | Does | Inputs | Output |
|---|---|---|---|
| `info` | Window's task | none | `{folder, issue, home, app}` (`desktop/main.js:469-472`) |
| `bridge` | Any bridge action below | `cmd, args` | the action's result or `{error}` |
| `changed` (event) | Group folder changed | none | none |
| `files:watch` / `files:changed` | Folders to watch / changed paths | folders / paths | none |
| `attach:path`, `attach:bytes`, `attach:remove`, `clipboard:image` | Attachments for a message | file path, or name and bytes | saved file |
| `open`, `copy`, `reveal`, `notify` | Link, clipboard, show in folder, notification | link, text, repo+file, title+body | `{ok}` |
| `syntax:check` | Editor syntax markers | lang, text | `{markers}` |
| `secrets:list`, `secrets:save`, `secrets:remove` | Task secrets by name | name, value, shared | names only |
| `mode:get`, `mode:set` | Hands-on, Moderate, Vibe frenzy | level, agreed | mode |
| `card:always`, `card:auto` | Approve a card kind for this run | id, version, hash | result |
| `session:stop`, `session:restart` | One session | role, model | `{ok, status}` (`desktop/main.js:588-605`) |
| `team:add`, `team:remove` | Member added to a running task | name, base, model, role text | `{ok, status}` (`:709-728`) |
| `shell:list`, `shell:new`, `shell:close` | Plain terminals | folder, name | list or `{ok}` |
| `term:open`, `term:close`, `term:input`, `term:size`, `term:ack`, `term:data`, `term:end` | Terminal stream | role, cols, rows, data | streamed bytes |
| `tasks:list`, `tasks:switch`, `tasks:show`, `tasks:pick` | Task list and switching | issue | list or `{ok}` (`:621-638`) |
| `tasks:new`, `tasks:make` | Start a task in a folder / with worktrees | folder, id, preset / `{task, repos, files, services, root, preset}` | `{ok, status}` |
| `tasks:stop`, `tasks:resume`, `tasks:remove` | Whole task | issue | `{ok, status}` (`:686-707`) |
| `worktree:presets`, `worktree:files` | New-task form data | repos | JSON from `worktree.sh` |
| `win`, `renderer:error`, `perf:terminal` | Window buttons, error log, timing | | none |

### Bridge actions the window may call (`desktop/main.js:54`, dispatched at `desktop/bridge.py:1353-1362`)

| Action | Does | Inputs | Output |
|---|---|---|---|
| `state` | Chat, plan, cards, questions, steps since a time | `since` | full state (`desktop/bridge.py:260`) |
| `team` | Sessions, models, changed files, usage | `cached_git` | team view (`:376`) |
| `peek` | A session's screen | `role` | text (`:470`) |
| `send` | A user message to a session | `line, files, role, smith, plan_version` | `{ok, status}` (`:587`) |
| `answer`, `answer_question` | Answer a session's prompt or a note's question | `role, n, prompt_id` / `q, picked, text, reject` | `{ok}` (`:989`, `:622`) |
| `card_answer` | Approve, Change, Reject an approval card | `id, version, hash, choice, text, steps` | `{ok, status}` (`:660`) |
| `permission_answer` | Allow or deny a permission card | `id, choice` | `{ok}` (`:720`) |
| `pad_add`, `pad_edit`, `pad_remove` | Task notepad | `title, text, source, files` / `id` | `{ok}` (`:792-818`) |
| `notepads_list`, `notepad_read`, `notepad_write`, `notepad_new`, `notepad_remove`, `notepad_check` | Global notepads | `name, text` | list, text, problems (`:848-930`) |
| `rules_show`, `lint_repo` | Rules and a lint run | `run, report` | JSON (`:767-790`) |
| `skills_list`, `skill_read`, `skill_save`, `skill_new`, `skill_remove`, `skill_usage`, `skills_import_list`, `skills_import` | Skills tab | `skill, text, name, names` | JSON (`:949-987`) |
| `settings_get`, `settings_check`, `settings_card`, `settings_do` | Settings and presets | `preset, role, folder, action, data` | JSON (`:732-765`) |
| `files_list`, `files_paths`, `files_exist`, `files_read`, `files_write`, `files_new`, `files_move`, `files_delete`, `doc_read` | File tree and editor | `path, text, hash, force, to` | JSON (`:1006-1151`) |
| `search`, `replace` | Search across the task folder | query and flags | matches (`:1105-1131`) |
| `diff` | One file's diff | `repo, path, letter, stage, commit` | both sides (`:540`) |
| `scm`, `commit_files`, `scm_<action>` (31 actions) | Source Control | `repo` and per-action args | JSON (`desktop/scm.py:584-586`) |
| `comments_list`, `comment_add`, `comment_do` | Comments and findings | `file, line, body, kind, severity, blocking` / `id, action` | JSON (`desktop/bridge.py:1223-1288`) |
| `notes_list`, `note_add`, `note_do` | Task notes | `body, file, line` / `id, action` | JSON (`:1293-1305`) |
| `taskdocs_list`, `taskdoc_read`, `taskdoc_add`, `taskdoc_save` | Task documents | `slug, title, text, summary` | JSON (`:1307-1328`) |
| `whiteboard_load`, `whiteboard_save` | A report's whiteboard | `key, scene, outline` | JSON (`:1195-1215`) |

In the bridge but **not** in the window's allowlist: `publish_card`, `publish_run`, `board_refresh`, `linear_write` (`desktop/bridge.py:1330-1353` vs `desktop/main.js:54`). `tasks` is called by main itself (`desktop/main.js:622`).

## 6. Session tools and app actions

Session tools are served by `skill/scripts/notepad_mcp.py` over stdin/stdout, one server per session, as `mcp__notepad__<name>` (`skill/scripts/group.sh:222-226`). The spec's list is `skill/app/tools.json`.

| tools.json | In notepad_mcp.py | State |
|---|---|---|
| `ask` | `ask_approval`, note questions (`:122`) | Partly (different shape) |
| `cases_card`, `plan_card` | none | Missing |
| `push_back` | `push_back` (`:187,391`) | Card made; window cannot answer (section 7) |
| `progress` | `progress_update`, `progress_board` (`:85,94`) | Partly, to `progress.jsonl` |
| `step_change`, `handoff_read`, `handoff_write` | none; handoff by file and prompt (`skill/scripts/group.sh:393-400`) | Missing as tools |
| `doc_create`, `doc_update` | `add_doc`, `update_doc` (`:50,56`) | Built |
| `comment_add`, `comment_reply`, `comment_resolve` | `add_comment`, `reply_to_comment`, `mark_resolved_by_ai`, `delete_comment`, `read_comments` (`:60-84,139`) | Built |
| `add_word` | `add_word` (`:202,429`) | Built, never approved |
| `learning_add` | `learning_add` | Saved with scope task, no card |
| `decision_add` | none (decisions come only from push-back answers) | Missing |
| `request_throwaway` | none | Missing |
| `lint_run` | `run_lint`, `lint_repo`, `run_checks` (`:144-154`) | Built |
| `evidence_add` | none | Missing |
| `browser` | none | Missing |
| `skill_request` | `skill_request` (`:196,400`) | Card made; window cannot answer |
| `read`, `list` | `read`, `write`, `edit`, `guidelines` are for the notepad only (`:20-39`) | Missing as general readers |

Extra tools with no tools.json entry: `say`, `send_message`, `send_diagram`, `submit_review`, `write_report`, `show_file`, `stage_status`, `sign_stage`, `set_reminder`, `list_messages`, `add_note`, `mark_note_done`, `list_secrets`, `use_secret`, `open_terminal`, `close_terminal` (`skill/scripts/notepad_mcp.py:40-184`).

App actions (`skill/app/tools.json`, `app_actions`):

| Action | State |
|---|---|
| make task folder | Built: `tasks:make` → `worktree.sh`, baseline at `group.sh:1557-1558` |
| start step | Engine built (`group.sh step-start`); not started by the window or by a stage move (section 7) |
| record files | Missing: task db `step_files` never written |
| deliver comment | Partly: comments go through `comment_do` (`desktop/bridge.py:1247`) |
| lint after slice | Missing |
| build check | Command only (`skill/scripts/group.sh:1450-1452`) |
| user skill check | Missing |
| refresh on change | Built (`desktop/main.js:204-265`) |
| publish | Engine built (`skill/scripts/publish.py`); not reachable from the window |
| board refresh | Engine built (`skill/scripts/linear_board.py`); not reachable from the window |
| install skill | Built (`skill/scripts/skill_install.py`), reached only through the `skill_request` card answer |

## 7. Known gaps (from the code)

1. **The window cannot run the step flow.** `flow`, `back`, `glance`, `build-check` and `step-start` exist only as `group.sh` commands (`skill/scripts/group.sh:1433-1484`); no bridge action or IPC channel calls them (`desktop/main.js:54`, `desktop/bridge.py:1353-1360`), and sessions are refused them (`skill/scripts/cards.py:1147-1150`). Today only a person at a shell can pick a flow.
2. **A stage move does not start the next step.** The stage card calls `stages.move` only (`skill/scripts/cards.py:540-544`); `step-start` is called from `flow` and `back` alone (`skill/scripts/group.sh:1437,1443`).
3. **Ask cards have no answer path in the window.** `push_back` and `skill_request` write `<group>/ask-cards/a<n>.json` (`skill/scripts/notepad_mcp.py:371-383`); only `notepad_mcp.py answer` reads the answer (`:556-561`), and nothing in `desktop/` calls it or reads `ask-cards`.
4. **Publish and board refresh are blocked at the allowlist.** `publish_card`, `publish_run`, `board_refresh`, `linear_write` are in the bridge but not in `desktop/main.js:54`, and no renderer file calls them.
5. **Words never get a yes.** `add_word` saves the word as new (`skill/scripts/notepad_mcp.py:436`); notes explain only words not new (`skill/scripts/note_words.py:62`); `db.set_word_status` (`skill/scripts/db.py:108`) has no caller.
6. **`sign_stage` skips the handoff check.** The tool calls `stages.sign` directly (`skill/scripts/window.py:251-252`); only `group.sh stage sign` checks the handoff headings first (`skill/scripts/group.sh:1568`).
7. **Nothing archives a task.** `purge.py` acts on `archived_at` (`skill/scripts/purge.py:52-53`) but no code writes it.
8. **The databases are mostly empty.** App db `tasks` and `step_versions`, task db `task`, `steps`, `sessions`, `step_files`, `comments`, `progress`, `evidence`, `lint_runs`, `lint_findings`, `secrets` have no writer; tasks live in folders, comments in `comments.jsonl`, progress in `progress.jsonl`.
9. **Two step lists remain.** Settings still builds `STEPS` from the Feature/Journey flow (`skill/scripts/settings.py:103`) beside `TALK_STEPS` (`:106`); the spec wants one list.
10. **Spec tools missing:** `cases_card`, `plan_card`, `step_change`, `handoff_read`, `handoff_write`, `decision_add`, `request_throwaway`, `evidence_add`, `browser`, `read`, `list` (section 6).
