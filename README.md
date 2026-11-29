# ai_sloth

A desktop window and a command for a team of three Claude Code sessions (coordinator, builder, tester) that work on
one task in one folder. You talk to the coordinator, approve what the team wants to do on cards, and see the plan,
the changed files, each session's own terminal, a notepad and the task's secrets in one place. The window is laid out
as VS Code is: the chat is the first tab of the editor groups, the terminals sit in the panel, and the status bar says
what each session is on.

```
cd <the folder that holds your code>
ai_sloth start .
```

## What is in this repository

| Folder | What it holds |
|---|---|
| `desktop/` | The window (Electron), the `ai_sloth` command, and their tests. Its own guide: [`desktop/README.md`](desktop/README.md) |
| `skill/` | The session engine the command calls: `scripts/group.sh`, the role instructions in `roles/`, the progress board page in `board/`, the global notepads copied in on the first run in `notepads/` |
| `docs/` | Architecture, stages, releasing (below) |
| `python/` | The bundled Python, built by `desktop/build-python.sh` (not in git) |

## Docs

| Doc | Answers |
|---|---|
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | What are the parts, how does a message travel, where is everything kept? |
| [docs/STAGES.md](docs/STAGES.md) | What are the nine task stages, who signs each off, what sends one back? |
| [docs/RELEASING.md](docs/RELEASING.md) | How do versions and the alpha, beta and release stages work? |
| [DESIGN.md](DESIGN.md) | What does the window look like, and which Material 3 rules does it follow? |
| [desktop/README.md](desktop/README.md) | How is the window built, and what does each command do? |
| [desktop/renderer/components/README.md](desktop/renderer/components/README.md) | Which Material component do I use, with which options? |
| [CLAUDE.md](CLAUDE.md) | What must an agent working in this repository know? |
| [CHANGELOG.md](CHANGELOG.md) | What changed in each version? |

## Run this copy

```
desktop/build-python.sh              # once: the bundled Python, into ./python (needs uv)
cd desktop && npm install && cd ..   # once: Electron, Tailwind, the whiteboard bundle
. ./dev.sh                           # names this copy's command in AI_SLOTH_BIN
cd <the folder that holds your code> && "$AI_SLOTH_BIN" start .
```

`skill/scripts/paths.sh` finds the window, the engine, the Python and the terminal host from where it sits, so nothing
needs pointing. Set `CLAUDE_GROUP_CONFIG=<file>` first to leave your own settings untouched.

## Set up

| In this repository | Goes to |
|---|---|
| `desktop/` | `~/.local/share/claude-group/desktop/` |
| `skill/` | `~/.claude/skills/start-shared-space-group/` |

Needed on the machine first:

| Tool | Why |
|---|---|
| Claude Code, logged in | The sessions themselves |
| Node.js 22.12 or newer, with npm | The window (Electron 45 needs Node 22.12 or newer) |
| python3 with venv | The talk app and the window's bridge |
| git, jq, gpg, uuidgen, bc, rsync, column | The session engine's scripts. On Ubuntu: `sudo apt install git jq gpg uuid-runtime bc rsync bsdextrautils python3-venv` |

Then:

```
cd ~/.local/share/claude-group/desktop && npm install
npx install-electron --no          # npm install does not download Electron itself
mkdir -p ~/.local/bin && ln -s ~/.local/share/claude-group/desktop/ai_sloth ~/.local/bin/ai_sloth
python3 -m venv ~/.local/share/claude-group/venv && ~/.local/share/claude-group/venv/bin/pip install textual rich
```

On a new machine, `~/.local/bin` joins the path only at the next login: open a new terminal before typing `ai_sloth`.

## Everyday commands

| Command | What it does |
|---|---|
| `ai_sloth start [id] [folder]` | Starts the three sessions in the folder and opens the window |
| `ai_sloth ls` / `status [id]` | Every task with its sessions' state / one task with each session's id |
| `ai_sloth stop [id]` / `resume [id]` | Stops the sessions, keeping everything / brings them back with their history |
| `ai_sloth restart [id] [role]` | Restarts one session or all |
| `ai_sloth secrets [id]` | Names of the saved secrets, never their values |
| `ai_sloth rm [id]` | Removes a task's notes, plan and secrets. Your code folder is never touched |

The full list is in [`desktop/README.md`](desktop/README.md).

## Version

Now at **1.1.0-alpha.1** (alpha: the VS Code look around the chat; anything may still change). Run it beside the installed app with `ai_sloth_alpha`. `ai_sloth version` prints it. What changed in each
version: [`CHANGELOG.md`](CHANGELOG.md). How versions and the alpha, beta and release stages work:
[`docs/RELEASING.md`](docs/RELEASING.md).

## Tests

```
cd desktop && npm test                 # unit, bridge, file tree, charts, components, then the whole window
AI_SLOTH_HIDDEN=1 E2E_ONLY=w27-activity npx electron --no-sandbox --ozone-platform=x11 test/e2e.js   # one part of the window
npm run css                            # rebuilds renderer/tailwind.css after a class changes
cd ../skill/scripts && bash test_app.sh   # the command, the engine and the guard; each test_*.py and test_*.sh runs alone too
```

No test calls a real model: the engine's model checks go to a stand-in (`CLAUDE_GROUP_CHECK_CMD`). Each part of the
window's end to end test is a file in `desktop/test/e2e/`; [`desktop/README.md`](desktop/README.md) has the details.

## Built with

ai_sloth stands on other people's work. Thank you to all of them.

| What | Used for | Licence |
|---|---|---|
| [Claude Code](https://claude.com/claude-code) | The three sessions themselves | Anthropic's terms |
| [herdr](https://github.com/herdrdev/herdr) | The command set of ai_sloth's own terminal host (`ptyctl.py`) follows herdr's | Apache 2.0 |
| [Electron](https://www.electronjs.org/) 45 | The desktop window | MIT |
| [xterm.js](https://xtermjs.org/) 6, with its fit, WebGL, search, web links and Unicode 11 add-ons | The real terminal on a team member's page | MIT |
| [Monaco Editor](https://microsoft.github.io/monaco-editor/) 0.52.2 | VS Code's editor and diff editor for files and changes (`desktop/monaco/`) | MIT |
| [One Dark Pro](https://github.com/Binaryify/OneDark-Pro) (Darker) | The code colours, mapped onto Monaco's tokens in `renderer/editor.js` | MIT |
| [Material Icon Theme](https://github.com/material-extensions/vscode-material-icon-theme) | File and folder pictures (`renderer/icons/`, picked by `desktop/tools/vendor_icons.py`) | MIT |
| [Mermaid](https://mermaid.js.org/) 11.12.0 | A report's diagrams and charts, served offline from `node_modules` | MIT |
| [JetBrains Mono](https://www.jetbrains.com/lp/mono/), through [Fontsource](https://fontsource.org/) | The font | SIL Open Font Licence 1.1 |
| [Textual](https://textual.textualize.io/) 8 and [Rich](https://github.com/Textualize/rich) 15 | The terminal talk app, whose reading code the window's bridge reuses | MIT |
| [GnuPG](https://gnupg.org/) | Encrypts saved secrets | GPL |
| [jq](https://jqlang.github.io/jq/) | JSON handling in the shell scripts | MIT |
| [electron-builder](https://www.electron.build/) 26 | Builds the AppImage | MIT |

Ideas taken, with no code copied:

| From | What |
|---|---|
| [Vega-Lite](https://vega.github.io/vega-lite/) | The shape of the small description a session writes for a bar or line chart |
| [UI UX Pro Max skill](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) | The checklist the window's design was reviewed against |
