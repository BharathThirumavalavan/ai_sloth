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

Everything above can also be set in the window: the gear at the foot of the activity strip, or Ctrl+,. Settings opens as a tab with its own section list at the left. One short page per topic.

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

Every task starts **Hands on**: each approval card waits for your own click, every time. The first item on the status
bar shows the position of this run (`HANDS-ON`); a click on it opens a small box with the three positions.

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

Three cards are about how the work is done, and each always waits for your own click (never "Approve always":
`cards.py` `NEVER_ALWAYS`, and the window does not offer it):

| Card | What it shows | Your answers |
|---|---|---|
| Approach | How one piece of work will be done: plan version, point and rows, the steps (Step, What, How), files touched, commands, systems, constants, data changed or deleted, undo, how the code is confirmed, effort, blast radius, what stays untouched | Approve, Answer each step, Change, Reject. Answer each step gives each step a tick and a cross, then Send decisions: the card counts as approved when any step is, rejected when every step is. Once answered, the steps table says where each step stands |
| Deviation | What the work did that differs from the approved approach (`deviation.py` compares it after a build step), each broken notepad rule as its own item | Accept or Reject only. A rejected one's row says the builder is asked to put back the files listed |
| Waiver | A rule's finding the session says is a false alarm: the rule, the file, the lines exactly, and why | Approve or Reject |

Under any card's body, "Rule notes" lists what was found when the card was read against your notepads. They do not
stop the card.

An approved approach leaves its starting point at `approach/c<n>.base.json` in the task's notes folder, written by the
engine only. That file is the "building" sign (`group_read.py`), and the bridge counts a task with one as past
Pre-plan (`bridge.py started`). The old "Approved for local edits" stamp in a point's brief counts there only for
tasks started with `claude-group`.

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

Each task has a notepad (the Notes part of the side bar): every report, and things to come back to. A note opens as a
tab; its copy, delete and Edit are the tab's title actions. Sessions have three
tools of their own for it (`mcp__notepad__read`, `write`, `edit`; the small tool server is `notepad_mcp.py`, started
with each session), and a report file that a note names is put there by the note command itself. The user writes on it with "+" or pins a
chat note with "pin"; sessions read it with `group.sh pad <issue>` and write with `group.sh pad <issue> <role>
"<title>" "<text>"` or `... pin last`. It lives in `<group>/notepad.jsonl`.

## Rules: the lint rules and the global notepads

The Rules part of the activity strip holds what every task shares, in one **Notepads** section, A to Z: the global
notepads, and among them one **Lint rules** row (with how many there are), which opens the Rules tab described below.
The notepads are
Markdown or HTML files in the settings folder's `notepads/` (the first run copies in the ones shipped in
`skill/notepads/`), which you make and change in the window. Its `+` makes one
(a name, and `.md` or `.html`). A notepad opens as a tab: Markdown as a preview, HTML in a sandboxed frame that runs
nothing. Edit, a title action, switches the tab to its writing box; while you write, a broken rule line shows above
Save (`rules.py check`, nothing written).

The Rules tab reads `rules.py show` through the bridge's `rules_show`. **Lint** lists the lint rules file the engine
keeps (`Lint rules.json` in the notepads folder, ids L1, L2, ...): each rule in your own words, its language and the
linter rule it maps to, one row per language, grouped by scope: **Global** first (every repository where the
language's linter is installed; a rule with no scope counts as global), then one group per framework (react, vue,
next, django, fastapi), which holds only in repositories whose `package.json` dependencies or `pyproject.toml` and
requirements files name it. The app ships no linter: rules run with the ESLint or Ruff installed in each repository,
through a config kept in the settings folder's `lint/`, never in the repository. A missing linter or plugin shows as a
warning with its install command.

A rule you say in chat ("react: useEffect shouldn't be used without dependencies") comes back as a lint-rule card,
"New rule from chat": your words, its scope, its language and the linter rule with its plugin and options. It shows
here too, with the same Approve and Reject as in the chat; Approve saves it into `Lint rules.json`. After each build
step the lint rules run on the changed files of each repository and the chat gets one note: passed, the findings
(they pause the work like any deviation, so the builder fixes them), or what could not be checked; a missing package
is said in full once per repository and language until it changes, and the builder is told too. **Check whole repo**,
at the Lint header, runs every rule that holds over all files of each task repository (git's tracked and new ones,
never ignored ones; `rules.py lint-repo`, the bridge's `lint_repo`) and lists its findings under it, a click opening
the file at the line; sessions run the same with their `lint_repo` tool, and the page shows the last check either way.

The **Lint guidelines** notepad is no longer shipped: Lint guidelines and Lint rules are one list. In an install made
before, the first read moves each of its rules a linter has into `Lint rules.json` and the rest, still checked by
machine, into a "Moved from Lint guidelines" part of Code guidelines; the old file stays as `Lint guidelines.md.moved`.
**Notepad rules** is one table of the rules found in the notepads (a notepad line that ends in a `check:` tag is one)
with the columns Rule, Notepad, What it says, Checker, Checks and When; the lines that cannot be checked are listed
above it. The engine reads the same rules when it checks the work (`deviation.py`).

## Skills: what the sessions load

The Skills part of the activity strip shows the skills folder every ai_sloth session loads: `skills/` beside the
settings file, one plugin folder each (`skills.py`, which owns it; the first read copies in the usual skills from
`~/.claude`). Its sections are the folders, your own first (its `+` makes a skill from the template, then opens it to
be written), the others A to Z, and last Claude Code's own bundled skills that a preset turns on, read only. "Import
from Claude Code", at the side bar's title, lists what `~/.claude` has with a tick on each usual one not here yet, and
copies the ticked ones. A skill opens as a tab: who uses it at the top (a chip per member of the open task's preset, else
the default one, that gives the skill to that member or takes it away, saved into the preset as the Team page saves it;
the other presets that name it; the report rules that require it), then its
`SKILL.md` as a preview. Edit switches to its text; Save or Ctrl+S writes it, and a save `skills.py` refuses (front
matter without the folder's name or a description) says why. Remove asks first, names the presets that still name it,
and keeps a copy in the folder's `.prev/`. A session starts with only its member's skills on, every other skill of the
folder and of Claude Code's bundled ones off (`skills.py overrides`, in the role's settings). A save or an import
reaches a session when it starts or restarts. The window
reaches it through the bridge's `skills_*` calls, which check every name before `skills.py` is asked.

## The window's layout

The window is laid out as VS Code is and built from the Material 3 components in `renderer/components/`. `DESIGN.md`
has the foundations and the rules every part follows.

| Part | What it holds |
|---|---|
| Title bar | Window-level things only: the logo, the command center (folder · issue · task; a click lists the tasks opened in this app, then New task… and Manage tasks…), the side bar and panel toggles, the window's buttons |
| Activity strip | The side bar's parts: Chat (the task's steps; it also opens the chat's tab), Code (Open Editors, Files), Search, Source Control, Team, Notes (Notepad, Secrets), Rules (Notepads, Rules), Skills. The gear at its foot opens Settings. A click on the picked part folds the side bar |
| Side bar | The part's sections as panes (`renderer/paneview.js`): each header stays put while its rows scroll, a folded section docks at the bottom, and a sash between two open sections resizes both |
| Editor groups | Everything read or edited is a tab: the chat (open at first, closed and opened again as any other), files, changes, notes, reports, Settings, the Rules table, the Git Graph, search results (`renderer/docs.js`, `renderer/layout.js`) |
| Panel | Under the groups (Ctrl+J): one tab per plain terminal, and Problems. Ctrl+` toggles the terminal (opening one when there is none), its + opens another, its bin kills the one shown |
| Status bar | Full width at the bottom (`renderer/shell.js` Status, `renderer/statusbar.js`) |

Editor groups work as VS Code's:

- The **chat** is a tab as any other: split it, drag it, close it with its × or Ctrl+W. **Chat**, the first part of
  the activity strip, opens it again or brings it to the front (Ctrl+Alt+I) and shows the task's steps in the side bar:
  each stage with your and the agent's sign-offs. Another part changes the side bar only; the chat's tab stays open.
  With every tab closed the editor area is empty and lists the keys that open something.
- A single click in a tree opens a **preview tab** (its name in italics), which the next single click replaces. A
  double click, an edit or Keep Open keeps it.
- **Split** right or down, three groups at most. Drag a tab to move it; hold Ctrl to copy it. Drop it on a tab row to
  place it, on the middle of a group to move it there, or on a group's edge to make a new group on that side.
- A tab's **right-click menu**: Close, Close Others, Close to the Right, Close Saved, Close All, Copy Path, Copy
  Relative Path, Reveal in Side Bar, Keep Open, Pin or Unpin, Split Right, Split Down. Pinned tabs stay when the
  others close, and edits not saved are asked about once.
- No page has a header row. A file's or a change's path is its **breadcrumbs** under the tabs (a click on a folder
  shows it in Files); a tab's actions are icons at the right of its tab row: a markdown file's Show source or Open
  preview, a change's Submit review and One column or Side by side, a note's copy, delete and Edit, then Split Right
  and "…" (every tab of the group).
- Keys: Ctrl+W closes the tab, Ctrl+\ splits it right, Ctrl+Tab goes to the tab used before (Ctrl+Shift+Tab the other
  way), Ctrl+1, 2 or 3 gives that group the keys, Ctrl+Alt+I shows the chat, Ctrl+B folds the side bar, Ctrl+J opens or
  closes the panel. Esc
  closes what is open over the page; it is no way back from one. The way back to a page is its tab.

The status bar: on the left the mode, the step, the links, the problems count, then one item per session with what it
is on and, while it works through counted steps, "3 of 5"; up to two of its helpers follow it, then "+n". A tooltip
gives the whole line, and a click opens a box with what the session is doing, its plan rows, its step, its last update,
its helpers and "Open live screen". On the right the active tab's facts (a file's size and lines; a change's lines
added and taken out), "Plan 3 of 5 rows done", the usage, and the bell last.

A 2px progress line runs over the top of the chat (the whole team) and of each session's terminal in the panel (that
session and its helpers): a moving bit while someone works, a bar of the steps done while a counted session works, gone
when no one works.

All of the layout (the part, the widths, the groups and their tabs, the panel) is kept per task, as one object
(`renderer/layout.js`), in the window's own storage.

## Files

The Files group (Code) shows the task's folder as a tree, with VS Code's file and folder pictures. Every folder starts
closed and is read one level at a time, when opened. Files, Source Control and Search draw their rows with one tree
component (`renderer/tree.js`): 22px rows, 8px further in per level, a guide line down every open folder, always
shown, and the folders the top row sits in stuck at the top while a deep tree scrolls. A file's name has git's colour
and its letter at the right (`filetree.py git_marks`), as in VS Code's Explorer. A click on a file opens it as a
preview tab in VS Code's editor (Monaco,
`renderer/editor.js`, `renderer/docs.js`), coloured by its language with the One Dark Pro colours; a markdown file
opens as a preview (code blocks coloured too) with a switch to its text. A file of the task's folder is edited in
place: Ctrl+S writes it back (the old file kept as one backup in the app's own folder, never the task's), and a file
changed on disk meanwhile is not saved over: Reload or Keep mine. A file the bridge cannot hand over as text to edit
(binary, over 1 MB, not UTF-8) opens read only. New file makes an empty file in the task's folder. Open Editors lists
the open tabs.

Monaco 0.52.2 ships in `desktop/monaco/` (its min build without the translations and TypeScript's language helper:
6.2 MB), served by `main.js` from the app's own folder, so the editor needs no network and `npm install` never touches
it. The page's style rules allow inline styles and blob workers for it (`index.html` says why).

### Syntax errors

A file open in the editor is checked for syntax errors after each pause in typing, as VS Code shows them: a red wavy
underline, the message on hover, a mark beside the scroll bar. The file's tab and its Files row turn red with the error
count, the status bar counts every error and warning, and the panel's Problems tab lists them (a click puts the cursor
on the line).

| Language | Checked by |
|---|---|
| JSON, CSS | Monaco's own helpers |
| JavaScript | `main.js` (`syntax:check`): this app's Electron run as Node with `--check`, as a module and as a script |
| Python | `main.js`: Python's `ast.parse` |
| Shell | `main.js`: `bash -n` |

The page sends the text and its language, never a path; the text is only parsed, never run, with 2 seconds and 1 MB at
most per check. Not checked: TypeScript (its checker needs Monaco's `tsWorker.js`, which the app does not ship), HTML
(Monaco's HTML helper has no syntax check) and YAML (`main.js` checks it only when the app's Python has PyYAML, and the
app's venv does not).

## Search

The Search part finds text in the task's folder (`filetree.py search`, through the bridge): match case, whole word,
regular expression, files to include and exclude; the results by file, each line with its match. The boxes and the
count stay at the top while the results scroll; Replace and Dismiss show under the pointer, and "Open in editor" shows
the results in a tab. A click opens the file at that line. Replace goes one match, one file or every file, and is written as the editor's save is
(`filetree.py replace`: a backup, a file changed on disk is not written over). The same files are skipped as in the
Files tree: anything outside the folder or through a link, `.git`, `node_modules`, locked and private files.

## Source Control

Each repository of the task with its Staged Changes and Changes (`bridge.py scm`), as a tree or a list, each file's
status letter in VS Code's colours; a click opens its change in the diff editor (against the index for staged files,
the index against the working tree for the others), and Open File and Open Changes show under the pointer. Under it
the Graph (`bridge.py graph`): the branch's recent commits with their lines; a click lists a commit's files
(`commit_files`) and opens each change. Open Graph, at the section's header, shows every commit as a table in a Git
Graph tab. It is view only by choice: no stage, commit, push or discard, because the sessions work in these folders and commits go through
approval cards. Never listed or
read: anything outside the task's folder (through a link too), `.git`, `node_modules`, key files and `.ssh`, `.aws`
and `.gnupg` folders (`filetree.py` decides); keys show as locked rows. A file over 1 MB shows its first 2000 lines.

A link in a note to a text file of the task (a report) opens as a read-only tab instead of in an outside program.
"Add to notepad" in the right-click menu of a file or a preview keeps the words picked as a notepad entry (never from
a private file: sessions read the notepad).

## Pictures in the chat

A note can carry one chart (`group.sh note ... --with <spec.json>`: a flow of boxes and arrows, or a bar or line chart;
`viz.py` checks it, `renderer/viz.js` draws it) and up to four picture files (`--image <file>`, for screenshots). A
click on either opens it large. Sessions are told to answer in the chat and to make a web page only when the user
asks for one or the answer cannot be shown in the chat.

A note that answers "explain in detail", "again" or "how did it happen" opens its report (kept on the notepad) as a
tab beside the chat when it arrives, once. A report's Mermaid blocks are drawn as pictures (`renderer/figure.js`):
Mermaid 11.12.0 (MIT) comes from `node_modules`, served offline at `sloth://app/vendor/mermaid.min.js` and loaded on
first use. Each diagram becomes an `<img>`, so nothing a session writes becomes the page's own markup. `%% step` lines
cut a diagram into frames, with Back, Next and Play under it. Mermaid's pie and xy charts are drawn the same way, in the
window's colours.

Under a line of yours that no note answered in time, the chat says "no reply yet · 3 min" (or that the coordinator is
not running), from `bridge.py chat_items`.

## A session's own page

A click on a team member opens its session as a tab in the editor group (`renderer/peek.js`): its screen, and its
question if it asks one. The screen is a real terminal (xterm.js, VS Code's terminal engine) and behaves as
VS Code's: its colours, a steady block cursor, web addresses that open on a click, Ctrl+F to find, wide characters
measured right. A stopped session shows Restart in the panel's tools (on its model, or on Opus, Sonnet or Haiku); a
restart asks first and keeps the session's history. Its Claude session id is in `ai_sloth status`. A usage limit shows
as a notice in the session's own words. A session's item on the status bar opens the same tab with "Open live screen".

The "+" on Team is Add member, for this task only (never a preset): a name, what it starts from (read-only, tester or
builder), a model, and its role in your own words. The engine starts it as a new Claude session and the coordinator is
told it exists and hands it work. It stays through stop and resume and goes with `ai_sloth rm`. A member you added has a
bin on its row that removes it (asked first); the coordinator, builder and tester have none. Commands:
`ai_sloth member <id> add <name> <readonly|tester|builder> <model>` (role text on stdin) and `ai_sloth member <id> remove <name>`.
The Team lists sessions only, and only sessions count as agents.

## Plain terminals

A plain terminal is the window's own, as in VS Code, and lives only in the bottom panel: Ctrl+` toggles it (opening a new
one when there is none), the panel's + opens another (Terminal, Terminal 2 …) in the task's folder, and the bin in the
panel's tools kills the one shown. `main.js` opens them in the terminal host directly under the label `shell=<task>`
(`shell:list`, `shell:new`, `shell:close`), never through the engine, and they survive a reload of the window. One whose
shell exits leaves the panel. Quitting the app or removing the task ends them.

## Tasks in the window

A click on the command center in the title bar lists the tasks opened in this app; a click changes the same window to
that task. "New task…" starts a task from a folder you pick, and "Manage tasks…" opens the Tasks box: every ai_sloth task with open, logs, stop or resume,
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

Saved in the window (Secrets, in the side bar), or with `ai_sloth secret add NAME [--shared]` (a hidden paste; `secret
list` and `secret rm NAME` too): a name and a value typed into a hidden field. Both use one store (`secret_store.js`). The value goes into the
desktop keyring (the Secret Service, unlocked when you log in; service `ai_sloth`, account `<task folder>/<NAME>` or
`shared/<NAME>`), with its first 4 characters as a preview when it is 12 characters or longer. A file
`<NAME>.keyring` beside the task holds only the date it was saved. The value is never shown again: the eye shows the
name, the preview, whom it is for, the date, and Delete. With no desktop keyring the value is encrypted with gpg as
before (the app's own key `ai_sloth-secrets`, made with the first secret saved, into `<group folder>/credentials/<NAME>.gpg`); a secret saved that way is copied into the
keyring the first time the window lists it, once the keyring gives the value back. For now every secret also keeps a
gpg copy, because an installed ai_sloth older than this one loads secrets from gpg files only.

The keyring is reached with Python's `keyring` package (`desktop/keyring_helper.py`). A copy run from its folder
(`. ./dev.sh`) uses `.venv` beside it (`uv venv .venv && uv pip install --python .venv/bin/python keyring`); an
installed one uses its bundled `python/`. `AI_SLOTH_PY` names another Python.

Sessions use a secret only with their `use_secret` tool (`skill/scripts/notepad_mcp.py`; `list_secrets` gives the names):

```
use_secret(names=["ACCESS_TOKEN"], command="curl -H 'Authorization: Bearer $ACCESS_TOKEN' https://...")
```

It runs the command in the task's folder with only those secrets loaded (through `secrets.sh`), with a timeout, and
hands back its output with every value replaced by `[secret]`: plain, base64, URL-encoded, hex and JSON-escaped. The
first time a secret is used with a program (curl, git ...) it puts up an approval card and refuses until the user
approves; an approval holds for the rest of the task. No session sees a value: the guard refuses loading secrets in
its own shell, printing, tracing or writing one, listing the environment, gpg decryption, and reading the keyring by
any other way (its tools, its bus, code that uses it), and judges use_secret's command by the same rules.

## Files

| File | Job |
|---|---|
| `ai_sloth` | The command (linked from `~/.local/bin`). Decides the task and folder, starts sessions through `group.sh team`, opens the window |
| `main.js` | Electron main process: one window and one bridge per group folder, attachments, secrets, links, notifications, the dock entry, the syntax checks (`syntax:check`), and Monaco and Mermaid served from the app's own folder |
| `preload.js` | The few requests the page may make |
| `bridge.py` | Reads the group through the terminal talk app's own functions (`talk.py`), answers as JSON lines. `send` and `answer` run only on a user action. Also Source Control, the global notepads and the rules table (through `rules.py`) |
| `scm.py` | Source Control on one repository: what the view shows of it and every git action clicked there |
| `filetree.py` | Lists one level of the task's folder with git's letters, reads one file, writes the user's own save or new file, searches and replaces; refuses key files and anything outside the folder |
| `secrets.sh` | The helper every task's `secrets.sh` links to; use_secret runs it |
| `secret_store.js` | Saves, lists and deletes secrets, for the window and `ai_sloth secret` alike |
| `renderer/` | The page; its files in the table below |
| `monaco/` | Monaco Editor 0.52.2 (MIT), the min build, trimmed |
| `tools/vendor_icons.py` | Picks the file pictures in `renderer/icons/` from the Material Icon Theme |
| `test/` | `unit.test.js`, `test_bridge.py`, `test_filetree.py`, `e2e.js` with its part files in `e2e/` (the real window on a throwaway group with a stand-in for the session manager), `live.js` (one real throwaway task) |

The page, `renderer/`:

| File | Job |
|---|---|
| `index.html` | The window's parts and its content rules |
| `app.css`, `groups.css` | The tokens and the chat; the shell (title bar, editor groups, panel, status bar, menus). Each other part has its own `.css` beside its `.js` |
| `app.js` | State, the chat, the side bar's parts, the keys, `setLayout` (the one place a layout reaches the page) |
| `shell.js` | Menus, the status bar's items (`Status`), the panel (`Panel`), the command center, the Manage gear |
| `layout.js` | The per-task layout as plain data: groups, tabs, the grid, the panel |
| `docs.js` | The editor groups: tabs, their menu, drag and split, breadcrumbs, title actions, the editor, the diff and its comments |
| `editor.js` | Monaco, its colours, and the syntax error marks |
| `tree.js`, `paneview.js` | The one tree; the side bar's sections as panes |
| `files.js`, `search.js`, `scm.js` | Files, Search, Source Control and the Git Graph |
| `statusbar.js`, `problems.js`, `peek.js` | What each session is on and the progress lines; the Problems tab; a session's tab and the panel's plain terminals |
| `cards.js`, `plan.js`, `composer.js`, `suggest.js` | Approval cards; the steps and the plan; the message box; suggestions on a report |
| `pad.js`, `figure.js` | The notepad and the Rules part; a report's Mermaid diagrams |
| `md.js`, `viz.js`, `settings.js`, `tasks.js`, `term.js` | Notes as plain data, a note's chart, the settings tab, the tasks, the terminal |
| `icons/`, `icons.js` | File pictures, made by `tools/vendor_icons.py` |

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
| The user saves a file, makes a new one or replaces from Search | That file in the task's folder; a file that was there is first kept as one backup in the app's own folder |
| The user makes, saves or deletes a global notepad | That file in the settings folder's `notepads/`, through `rules.py` (a delete by the bridge itself, inside that folder only) |
| The app starts | `~/.local/share/applications/ai_sloth.desktop`, so the dock shows the icon |

Nothing else is written or sent, and nothing without the user's own action. Unlike the terminal talk app, the window
does not write the "server started / stopped" notes; it only shows servers as up or down.

## Test

```
npm test        # unit tests, the bridge's rules, then the window end to end (pictures in test/shots/)
bash ../skill/scripts/test_app.sh      # this copy's ai_sloth command and group.sh team
electron --no-sandbox --ozone-platform=x11 test/live.js --group=<group folder of a THROWAWAY task>
```

The end-to-end test opens a window that must stay in front (it copies a test picture and a test text to the system
clipboard and pastes them).

`test/e2e.js` runs its own steps, then one part file per part of the window from `test/e2e/` (`w01-shell.js`,
`w13-status.js` and so on), in name order. These switches pick what runs:

| Variable | What it does |
|---|---|
| `E2E_ONLY=w13-status,w14-panel` | Runs only those part files' steps, none of `e2e.js`'s own, and keeps the shots folder as it is |
| `E2E_SHOTS=<folder>` | Puts the pictures there instead of `test/shots/`, for a run beside another |
| `E2E_STEP=<words>\|<words>` | Keeps only the steps whose name holds those words |
| `E2E_ALL=1` | Runs every part in one window; a failure skips the rest of its own part only, and the run ends with the list of failed steps |

### How to run the whole window test, from time to time

```
cd desktop
npm run test:all                          # every step of e2e.js and every part in test/e2e/, one window
E2E_ONLY=w31-review npm run test:all      # one part alone
```

`test:all` is `E2E_ALL=1` with a hidden window. It ends with `all N steps passed`, or with `M of N steps passed;
failed:` and one line per failed step (`<part>: <step>`); its picture is `test/shots/failed-<part>.png`. Run one
window test at a time: two windows fight over the keyboard focus and the clipboard. The list of every user action and
the step that checks it is report T038 (`T038-catalogue.md` in the shared space's reports); a new feature gets its
row there and a step in the part for its page (`test/e2e/wNN-<page>.js`).

No test reaches a real model or your own settings:

| Variable | Set by | Why |
|---|---|---|
| `CLAUDE_GROUP_CHECK_CMD` | `e2e.js` | The engine's model checks (rule notes on a card, deviation checks) go to a stand-in script that logs the model asked for and answers "match" with nothing found |
| `CLAUDE_GROUP_CONFIG` | `e2e.js`, `test_bridge.py` | A `config.json` in the test's temporary folder: your own settings, and the notepads beside them, never reach the test |

## Known limits

- Electron runs with `--no-sandbox` until its helper is owned by root:
  `sudo chown root node_modules/electron/dist/chrome-sandbox && sudo chmod 4755 node_modules/electron/dist/chrome-sandbox`.
  The command checks this and drops the flag by itself once done.
- In a folder Claude Code has not seen before, each of the three sessions asks once whether the folder is trusted; the
  window shows each question as a card.
- Without a live terminal (herdr cannot attach), a session's screen is coloured text refreshed every second.
- In the diff's One column, a new comment goes on a line of the new text; a comment on a removed line is added in Side
  by side and shows in One column where the line was taken out.
- `send` in `bridge.py` follows `talk.py`'s sending rules line for line instead of sharing the code, because that code
  sits inside the terminal app's screen class.
- A video larger than 400 MB given by path is attached without still pictures.
- TypeScript, HTML and YAML files get no syntax check (see Syntax errors for why).

## Thanks

The sessions are kept running, and their terminals shown, with the help of herdr (github.com/herdrdev/herdr, Apache 2.0).
