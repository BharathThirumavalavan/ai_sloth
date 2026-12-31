# Changes

Every version gets an entry here and a tag `v<version>` on its commit. The version itself is kept in one place,
`desktop/package.json`; `ai_sloth version` prints it and the AppImage is named after it. How versions and stages
work: [`docs/RELEASING.md`](docs/RELEASING.md).

## Not released

| Area | What changed |
|---|---|
| Replies | A session gives the basic version first and goes deeper as you ask. When your message rests on a wrong idea, a coloured Gap box says so before anything is answered or built on it, with a picture, a table or a real scenario of the difference |
| Rules stay | A restarted session follows your newest rules, not the ones it first started with. When you edit a guideline, running sessions are told at your next message. When a long chat is shortened, the session is told to read its guidelines again. This needs Claude Code 2.1.267 or newer |
| Skills | Two new ones, on in every session. plain-read turns a long or data-rich text into what you need. post asks who a pull request description, comment or message is for, writes only what that person needs, and shows you the draft before it goes out |
| Start page | `ai_sloth .`, New window and Open folder… open a page for the folder: browse its files, write a message, or open one of its tasks. Nothing is asked and no task is made until you send a message |
| One-time sessions | A message on the start page starts a Normal chat in a one-time session with a name of its own, such as Sleepy Otter. Name this task… keeps it as a task; unnamed, it is deleted 30 days after its last message, the next time ai_sloth starts. The folder you work in is never touched |
| Title menu | The name at the top lists this folder's tasks, New task…, One-time sessions and Open another folder…. Change folder… stays in the status bar and the Tasks page on its button beside the name |
| Status card | A small card at the chat's top right says what the session is doing now, in its own words or as the step that runs, what it waits for you to answer, or Idle. An agent starting or finishing, a goal check, a decision or a parked item opens it for 6 seconds; a click then shows that decision, item or check in full |
| Progress | It slides over the chat, which keeps its size: what happens now, tiles for the goal, parked items and decisions, and what happened, with what is new since you last looked |
| Chat in a small window | Drag a chat's tab out of the window, or pick Open in a new window in its menu; the main window keeps its chat |
| Red dot | Something new in Chats, Source Control or on the status card is a small red dot: it blinks for 5 seconds, then stays until you look. The status card says what is running |
| Task names | A task shows the name you typed, any words; its id is made from it and stays out of sight |
| Stop | While a session works and your message box is empty, Send turns into Stop, which interrupts it as Esc does in its terminal. The chat then says "Stopped by you", and you can write the next message at once. Type or attach something and it is Send again |
| Undelivered messages | A message its session has not confirmed after 10 seconds says "Not received by the session", with Send again |
| Answered cards | Answered questions and approval cards stay in the chat with what you answered |
| Chrome | Every session can use your own Chrome through the Claude in Chrome extension, and asks before it acts there |
| ai_sloth setup | An ai_sloth setup session can also change the guidelines, lint rules, session types and settings. Each change is a card with the lines before and after, saved only when you say yes. A lint rule can be switched off |
| Only what is needed | Approval cards, question cards, handoffs, goals, build plans and reviews hold only what you need to answer or act. A card shows a line only when it tells you something the rest of the card does not; a risk, a failure or something not tested is always said |
| Plan session's card | It now shows how each way works and what it costs, with the parts and files folded below; before, it showed only the names of the ways |
| Plan card | Each change has a page of its own, titled with the issue as you meet it, and says what causes it and how it will be fixed, with a picture when that is easier to see than to read. Nothing is said twice. Answer each one with Fix it or Leave it, with words of your own if you like, see all answers in one list and send them together. Only the changes marked Fix it are built. A plan that goes against something already agreed says so in an amber line above the pages |
| One card for commit, push and pull request | The steps can share one card, for one or several repositories, approved once. Every step starts off and has its own switch: a push waits for its commit, a pull request for its push, and Approve for at least one. You see the commit message, its files with their added and removed lines (See diff opens the change beside the chat), the branch names and every commit a push sends, older ones too, and the pull request's description. It stops at the first failure, or when a branch moved in between, and never repeats a done step |
| Decisions in other tasks | A new session is told when other tasks on the same folder have decisions, and can read them, so a settled point is not asked again |
| Messages held back | A message that only mentions approving, or starts "Understood: You want me to…", is no longer refused. One that asks for a typed yes still is |
| Session tools | A session can read its goal, the decisions and the parked items, tick a goal check and park an item with its own tools |
| Building blocks | A session can put a small piece of UI in a message when that is easier to understand than text: steps, before and after, tables, cards, pages, a flow, a chart, code with a line marked, progress, a part that folds away, or choices and buttons that send your answer. With buttons on several pages, each page gets its own answer and you send them together. A button never approves anything: that stays on the approval card |
| Code and sources in a message | Code stands on one card with its language, line numbers, colours and a copy button; long lines wrap, and over 24 lines there is Show all. Docs and building blocks use the same card. A footnote in a message is now a small label after the words it supports, such as m3.material.io +2: hover, tab to it or click it to see the source, its address and the quoted words |
| Working mode | A button in the chat box sets how freely sessions work in a project: Hands on (shows a plan and waits for your yes), Balanced or Break and fix. Hands on is the default |
| Memory | Settings, Connections can turn on Yaana, a separate program that learns how you work. New sessions then start with what it has learned. Off by default |
| Coloured parts of a message | Before work, a session says what it understood in a teal box. A blue Yaana badge shows where something learned about you changed what it does. Done and Blocked lines have an icon, and Not done and Not tested are amber |
| Diagrams | A word of the Dictionary is no longer linked inside a diagram or code, which broke the diagram |
| Questions in the chat | What a session asks in its terminal, such as whether to trust a folder, is a card in its chat with the answers as buttons |
| Chat menu | The menu at the left of the message box, and on each session in the side bar, opens the chat's Progress and its terminal |
| Removing a task | It no longer hangs at "working on it…" after a task on a very large folder was opened; such a folder is also ready many times faster. Remove task is always in the menu: on the open task it says to open another one first |
| Review comments | Every review comment has a reply field and two buttons, also one a session wrote: Fix asks the session named beside it, at first the one that wrote the comment, and is off with the reason under it while that session can't change code. Resolve comment settles it. Close without fixing and Delete are in its … menu, and the arrow folds it. Review comments has the same buttons |
| Terminal button | An icon in the bottom bar beside the bell, filled while the terminal is open; pointing at it says whether a click shows or hides the terminal |
| Bottom bar | With several repositories, one button says how many branches there are and a click lists them, so nothing is pushed off the screen. Blocking review comments have a count of their own, and a click opens them; the errors are only those in open files |

## 1.1.0-alpha.2 (25 Dec 2026)

| Area | What changed |
|---|---|
| Speed | Every click shows something at once, long lists and large files load in parts, and a window you are not using sleeps |
| Session status | A session reads Working, Waiting for you, Idle, Resuming, Stopped or Ended, in the side bar and the chat |
| Dragging | Anything in the side bar can be dragged into the tabs, and a tab dragged out opens its own window |
| Models | The lists show the models your Claude offers, not a fixed few. A list with more than five rows has a search box |
| Settings, Steps | Grouped, in plain words |
| Search | One column of pills, with Replace and the file filters behind two chips |
| Messages | One sent while a session is starting is no longer lost |
| No session | The empty window says how to start one |
| Linux package | GitHub's Packages run builds the AppImage too, and a version tag makes a draft release |
| Inspect mode | `ai_sloth --inspect` opens the window for a review: ctrl+shift+i freezes the screen, you point at a part or draw on it and say what should change, as often as you like, and Submit review saves one report. `ai_sloth --inspect tour` plays changes part by part and saves your answers. A badge in the title bar names the mode |
| Own account | Sessions use ai_sloth's own Claude Code folder and sign-in, so your own Claude's skills, hooks, tool servers and memory no longer reach them. Sign in once in Settings, Connections. Older tasks resume from your own folder as before |
| Add your tools | A new session type, ai_sloth setup, adds tool servers and skills for one task or for every task; you answer a card before anything is added. Settings, Connections lists them with a switch, Test, Sign in and Remove |
| Import with a chat | Tell an ai_sloth setup chat what to bring over from your own Claude, the Claude desktop app or a project folder; it finds it and shows one card before copying anything. The Import page stays |
| Setup and question cards | A setup card lists each thing on its own row with its icon, and one click on a choice answers it. Docked cards have even corners, a single question shows its title once, and the pink of Settings and setup chats follows Google's Material colour tool |
| Dark backgrounds | They carry Material's slight tint of the background colour again, in place of plain grey. The light theme is unchanged |
| Two Back arrows | The arrow beside the word Settings moves only between Settings pages. The ones in the title bar move between tabs and chats, with Settings as one stop. An arrow that can be used is filled; one that cannot is grey |
| Import | Two named sources: Claude Code on this computer, or a saved setup file, which opens the file window. A setup card names each thing: MCP server, Skill, Hook and so on |
| First chat in a new folder | ai_sloth asks whether Claude may work in the folder before it starts the chat. Claude's own question was hidden in the terminal, and the first message closed the session |
| Setup chats open by themselves | The first message says what the chat can do, what you do yourself and what is not possible, with links that open Secrets, Connections or Import. No Goal card for this type |
| Setup chats | ai_sloth setup is in the + menu of Sessions and its chats are pink. Import and the Import page also bring slash commands, CLAUDE.md, rules and output styles; sessions read the instructions when they start |
| Back and forward | Two buttons in the title bar, alt+left and alt+right, and a mouse's side buttons go through the pages and tabs you had open |
| Export and import | Settings, Connections saves your skills, tool servers, hooks and rules to one file and reads it back on another computer. Secret values are never in the file |
| For any user | No company's names or services in the shipped skills, prompts or examples. ai_sloth no longer copies skills from your own Claude on first use, and your own reply checks are read from `readable` in the settings folder |
| Lighter | At rest the window uses about 5% of a core instead of 61% and starts 3 programs a minute instead of about 1600: one socket to the pty host, git status only when it can have changed, paused while minimised |
| Source Control | No longer view only: a commit box, Pull, Push, Publish, Force push (with lease), Fetch, Checkout, Create branch and Stash, each on the user's own click, with Material dialogs. Changes show as a folder tree, a lone folder sharing its parent's row |
| Sessions | The main chat (Sloth), the coordinator, builder, tester and Q&A sessions, and the fixed step chain with its stage cards are gone. A task starts with no session; the + in Sessions starts Normal, Brainstorm, Research, Root cause, Plan, Build, Test, Review or Write-up, with a name, model, effort, May change code and a handoff to start from. Sessions are grouped Needs you, Ready to review, Working and Done in the side bar and on the Sessions board, whose cards have Terminal and Progress. Messages, comments and card answers go only to a session. Only card buttons approve; the plan card is the one way to approve a plan |
| Progress | Each session's Progress panel shows its goal checks with their proof, its decisions, its parked items and where it is; an assumed item takes an answer that reaches the session. The task-wide Progress tab is gone |
| Handoffs and parked items | A handoff opens from the chat and goes to a new session of any type or a running one. When a session hands off, ends or is stopped, a Parked card lets you drop each parked item, start a session on it or make it a new task |
| Context | The Notes area is now called Context. Its Dictionary has a + to add a word; new sessions get the task's words, and a changed meaning reaches running sessions at their next prompt. Submit review reaches the session at once |
| Whiteboard | Send to session posts your edited version of a session's diagram back to that session |
| Area colours | A picked tab fills with its area's colour; a tab not picked shows it on its icon |
| Pull requests | The status bar lists the task's pull requests after the branch; a click opens one |
| Lint | A linter that isn't installed is named in Rules › Run a lint check, the lint report and Settings › Lint. ai_sloth never installs a linter |
| Removed | Help (F1) and its pages, the Links panel, the status bar Board chip, Settings › Tasks › Side bar shows, Pull requests shown and Keep links, Learnings, the approach and deviation check, the Team settings page and the Low, Medium and High presets |
| Settings | Its sections sit in the side bar while Settings is shown. Human intervention, Steps, Connections and Tasks follow the Material designs |
| Appearance | Settings, Appearance changes the window's four base colours (primary, secondary, tertiary, background) with a live preview and Reset to default; every Material colour role is made from them, kept in the settings file |
| Waiting | The bell opens a list of what waits for you (questions, approval cards, permissions); a session's permission card is a Material card; the answer box has Send answer and Reject under the field |
| Dialogs and forms | The secret, new member and new note forms, the skills import list, the task switcher and the drop zone are Material |
| Status bar | The errors item shows only when there is at least one error |
| AppImage | `npm run appimage` builds the window, the engine and the bundled Python into one file |

## 1.1.0-alpha.1 (27 Nov 2026)

The window works like VS Code around the chat: files, changes and the terminal look and behave as they do there, and
the chat and a file can sit side by side.

| Area | What changed |
|---|---|
| Activity strip | The side bar's Work, Code and Notes switch is now a thin strip of icons at the window's left edge, as VS Code's activity bar: Work (steps, team), Code (open editors, files), Search, Source Control, Notes (notepad, secrets), and Settings' gear at its foot. The picked part has a teal line on its left; a click on it again folds the side bar. Tasks stay at the foot of the side bar |
| Editor | Files open in VS Code's own editor (Monaco 0.52.2, shipped with the app, no network needed), as tabs across the file area: click to switch, the middle button or × closes, a dot while not saved, Ctrl+S saves. A file of the task's folder is edited in place; saving keeps the old rules (nothing outside the folder, no secret-looking file, one backup, a file changed on disk is not saved over: Reload or Keep mine). Code is coloured with the One Dark Pro Darker colours, on the window's own background and font |
| Markdown | A markdown file opens as a preview, as VS Code's: headings, blue links, code in a grey box, code blocks coloured by their language; "text" switches to the editor |
| Open Editors | The Code part lists the open tabs, each with its picture, name and folder, a dot while not saved and × to close |
| Search | Find in the task's files as in VS Code: match case, whole word, regular expression, files to include and exclude, results by file with the match lit; replace one match, one file or all, written as a save is. Nothing outside the task's folder and no secret-looking file is searched. Ctrl+Shift+F |
| Source Control | Each repository's Staged Changes and Changes, as a tree of folders or a list, the status letter in VS Code's colours; a click opens the change. Under it the Graph: the branch's recent commits with their lines; a click lists a commit's files and opens their changes. It only shows: no stage, commit, push or discard in the window |
| Diff | A change opens in VS Code's diff editor, side by side or in one column (the same switch), long lines wrapped, unchanged stretches folded. Review comments stay: the + in the margin or "Comment on this line" in the editor's menu opens the box under the line; saved comments show under their lines |
| Side by side | The chat and the file area can show next to each other (the split button at the right of the tabs), with a drag bar between them; the side bar's width drags the same way. A double-click puts back the usual size. The layout (part, widths, side by side, open tabs) is kept per task |
| Terminal | A session's terminal behaves as VS Code's: its colours on the window's background, a steady block cursor, plain web addresses open on a click, Ctrl+F finds, wide characters measured right |
| File pictures | The Files tree, Source Control, Search and the tabs show VS Code's Material Icon Theme pictures (136 icons, 79 KB) |
| Alpha beside the app | `ai_sloth_alpha` runs this copy beside the installed ai_sloth: its own window settings and layout |

Known limits: a comment on a removed line is added in Side by side (in One column it shows where the line was taken
out); the notepad's writing box is still the plain box (it takes pasted pictures and files); TypeScript's language
service (completion, errors) is not shipped, only its colouring; Search reads files one line at a time (no match across
lines) and does not read `.gitignore`; Source Control is read only by choice, since the sessions work in these folders.

### Round two

The rest of VS Code's layout: everything you read or edit is a tab, the terminals sit in a panel, and a status bar
says what each session is on. The rules the window follows are in [`DESIGN.md`](DESIGN.md).

| Area | What changed |
|---|---|
| Title bar | Window-level things only: the logo, a command center naming folder · issue · task (a click lists this app's tasks, then New task… and Manage tasks…), the side bar and panel toggles, the window's buttons. Tasks left the side bar's foot for this list |
| Cards | The side bar, each editor group and the panel are cards, 4px apart, with 8px corners and a 1px line, on the window's darkest colour |
| Editor groups | The chat is the pinned first tab. Preview tabs (italic until kept). Split right and down, three groups at most. Drag a tab to move it (Ctrl copies), onto a group's edge to split. A tab menu: Close, Close Others, Close to the Right, Close Saved, Close All, Copy Path, Copy Relative Path, Reveal in Side Bar, Keep Open, Pin or Unpin, Split Right, Split Down. Keys: Ctrl+W, Ctrl+\, Ctrl+Tab, Ctrl+1, 2 and 3, Ctrl+B, Ctrl+J |
| No page headers | A file's or a change's path is its breadcrumbs; a tab's actions are icons at the right of its tab row. "Back to chat" is gone: the way back to anything is its tab, and Esc only closes what is open over the page |
| Status bar | Full width at the bottom: the mode, the step, the problems count, one item per session with what it is on and "3 of 5", up to two helpers each, a box with more on a click; on the right the active tab's facts, the plan's rows done, the usage and the bell |
| Progress line | 2px over the chat and over each session's terminal, while someone works |
| Panel | Under the groups (Ctrl+J): one tab per session or terminal, and Problems. A session's terminal lives here only |
| Settings | A tab with its own section list |
| Rules | A new part of the activity strip: the global notepads, A to Z (Markdown, or HTML shown in a sandboxed frame; Edit switches to writing), and the table of the rules in them, read by `rules.py show` |
| Skills | A new part after Rules: a section per skills folder (your own first, its + makes a skill) and Claude Code's own bundled skills a preset turns on, read only; Import from Claude Code ticks and copies what `~/.claude` has. A skill opens as a tab with who uses it at the top (roles, report rules, the sessions that called it), its SKILL.md as a preview, Edit, Save and Ctrl+S, and Remove that names the presets still naming it. Through `skills.py` |
| Trees | Files, Source Control and Search share one tree: 22px rows, 8px indent, guides always shown, the parent folders stuck at the top while a deep tree scrolls. Files shows git's letter beside each changed file |
| Side bar | Its sections are panes: each header stays put, a folded section docks at the bottom, a sash between two open sections |
| Source Control, Search | Source Control stays view only and gains Open File and Open Changes under the pointer and Open Graph (every commit as a table, in a tab). Search keeps its boxes at the top while results scroll, has Replace and Dismiss under the pointer, and Open in editor |
| Syntax errors | Red underlines, the message on hover and marks beside the scroll bar. JSON and CSS through Monaco; JavaScript, Python and shell checked by the window's main process, never run |
| Chat | "no reply yet · 3 min" under a line of yours that no note answered in time. A report that answers "explain in detail", "again" or "how did it happen" opens beside the chat; its Mermaid diagrams (Mermaid 11.12.0, MIT, offline) are drawn as pictures, with `%% step` frames played by Back, Next and Play, and its charts too |
| Cards | Approach cards (Approve, Answer each step, Change, Reject; step by step, a tick and a cross per step, then Send decisions; each step's standing once answered), deviation cards (Accept or Reject; a rejected one asks the builder to put back the files listed), waiver cards, and rule notes under a card. None of them offers "Approve always" |
| Building sign | An approved approach's starting point, `approach/c<n>.base.json`, is the "building" sign. The old "Approved for local edits" stamp counts for leaving Pre-plan only in `claude-group` tasks |
| Tests | The window's end to end test has one part file per part in `desktop/test/e2e/`; `E2E_ONLY` runs some of them and `E2E_SHOTS` names their pictures' folder. A stand-in answers the engine's model checks (`CLAUDE_GROUP_CHECK_CMD`), and `CLAUDE_GROUP_CONFIG` points the tests at a temporary settings folder |

Known limits of round two: TypeScript, HTML and YAML get no syntax check (no `tsWorker.js` shipped, no HTML check in
Monaco, no PyYAML in the app's venv); the tree's sizes are not yet `:root` tokens.

## 1.0.0-beta.1 (23 Nov 2026)

Settings in the window: what was a file to edit by hand is now a set of short pages, and you decide how much the team
does before it stops for you.

| Area | What changed |
|---|---|
| Settings pages | "Settings" under Tasks in the side bar (or ctrl+,) opens them as a page of their own, with the way back at the top: Team, Human intervention, Steps, Tasks. One line per setting; its detail opens on a click. Every change is checked whole before it is saved, and a mistake says which part is wrong |
| Team | A preset's sessions (name, role card, model, effort, extra instructions, with a large editor), and copy, rename or delete a preset, or save a running task's team as one |
| Presets as JSON | A preset can be copied as JSON and imported from JSON on the Team page. |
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
author's own Claude set-up; tested on Ubuntu only.
