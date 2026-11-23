# Changes

Every version gets an entry here and a tag `v<version>` on its commit. The version itself is kept in one place,
`desktop/package.json`; `ai_sloth version` prints it and the AppImage is named after it. How versions and stages
work: [`docs/RELEASING.md`](docs/RELEASING.md).

## 1.0.0-beta.1 (23 Nov 2026)

Settings in the window: what was a file to edit by hand is now a set of short pages, and you decide how much the team
does before it stops for you.

| Area | What changed |
|---|---|
| Settings pages | "Settings" under Tasks in the side bar (or ctrl+,) opens them as a page of their own, with the way back at the top: Team, Human intervention, Steps, Tasks. One line per setting; its detail opens on a click. Every change is checked whole before it is saved, and a mistake says which part is wrong |
| Team | A preset's sessions (name, role card, model, effort, extra instructions, with a large editor), and copy, rename or delete a preset, or save a running task's team as one |
| Presets as JSON | A preset can be copied as JSON and imported from JSON on the Team page. [`docs/presets/zuper.json`](docs/presets/zuper.json) is an example: three agents, each with Zuper's own rules as its extra instructions |
| Team sizes | The window calls the three built-in presets Small, Medium and Large. The new-task box says what each team is in one line and shows each agent's model and effort when asked. Their names in the file and the command stay `low`, `medium`, `high` |
| Human intervention | Every task starts Hands on: each approval waits for your own click. The footer's switch gives a run one of three positions: Hands on, Moderate (work on a plan and commits happen by themselves; anything sent outside still asks) or Vibe frenzy (the same, and each kind sent outside happens by itself after your one "Approve always" for it). The settings page sets the most any task may do, with the same three positions or each kind of approval by itself: ask, ask every time, never allow. A push to a main branch always asks |
| Steps, side bar | Set for a preset or for every task, or for the open task only, and the open window follows at once |
| Connections, Skills and rules | In the menu, saying they are not available yet and what holds today |

Known limits: a beta by the user's decision, before the check in [`docs/RELEASING.md`](docs/RELEASING.md) that it
installs and runs on a second machine; "Human intervention" has no step for a person's own test or review yet; the settings
pages use the app's own typeface; the local SonarQube scan has not been run on this code.

## 0.2.0-alpha.1 (22 Nov 2026)

Settings and presets: a task no longer has to be the same three sessions with the same steps and side bar.

| Area | What changed |
|---|---|
| Presets | A task starts with a preset: `ai_sloth start <id> --low`, `--medium`, `--high`, `--custom` or `--preset <name>`. `low` is one session that plans and builds, `medium` (the default) is the coordinator, builder and tester as before, `high` puts all three on the strongest model |
| Your own presets | In `~/.config/claude-group/config.json`: how many sessions, and for each its role card, name, model, effort and extra instructions. A second builder works. `ai_sloth preset` lists them; `preset show`, `preset save <name> [id]` and `preset rm <name>` manage them; `ai_sloth settings` says where the file is and what it may hold |
| Steps | The steps the window lists are a setting. Each step names the sign that the task reached it, for example the plan's approval, a build report, or a file of your own such as `reports/staging.md` |
| Side bar | Which groups the side bar shows, and in which order, is a setting |
| One task only | `"overrides"` in the task's `<task id>.json` change its steps, side bar and pull request rules without touching other tasks |
| Mistakes | A preset that cannot be used starts nothing and says which setting is wrong. A mistake in the steps or the side bar never breaks the window: the usual ones show, and a line at the top says what is wrong |
| A second copy | `bin/ai_sloth_beta` runs a copy of the code beside the installed app, as its own app with its own window name |

Unchanged for anyone who sets nothing: the default preset starts the same three sessions on the same models, and
their instructions are word for word what they were.

Known limits, added to those of 0.1.0-alpha.1: a task keeps the sessions it started with (a preset is chosen once,
when the task is made); the role cards themselves cannot be replaced, only added to; the terminal talk app
(`group.sh talk`) still lists the three usual sessions and the six usual steps; a real task with a preset of your own
has been started but not yet run end to end.

## 0.1.0-alpha.1 (22 Nov 2026)

The first version in this repository. Alpha: it works on its author's machine and is not yet proven on another.

| Area | What is in it |
|---|---|
| Tasks | `ai_sloth start` runs a coordinator, a builder and a tester in a folder you choose; stop, resume, restart, remove; long task ids; a Tasks list and box in the window |
| Chat | Notes from the coordinator in a checked form, questions with answer boxes, a live line of what each session is doing, pictures, videos and files attached by paste or drop |
| Approvals | Approval cards for starting work, commits, pushes and posts; a guard that refuses those without an approved card |
| Pages | The plan, changed files with their differences, a file tree with a read-only file page, a notepad with edit and delete, search on every page with Ctrl+F |
| Sessions | Each session's real terminal in the window, its session id, restart on another model, stop |
| Pictures | Flow charts and bar or line charts in notes, screenshots attached by a session |
| Secrets | Saved encrypted, for one task or for every task; environment files closed to every session |
| Packaging | An AppImage build |

Known limits: needs Claude Code, herdr, gpg, jq, git and python3 on the machine; the role instructions assume the
author's own Claude set-up (Linear, Slack, Agent Smith); tested on Ubuntu only.
