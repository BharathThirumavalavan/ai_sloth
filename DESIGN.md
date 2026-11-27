# ai_sloth Design System

The look of the ai_sloth window. It is laid out as VS Code is: a title bar, the activity strip, the side bar, the
editor groups, the panel and the status bar. `desktop/renderer/app.css` holds the tokens and the chat;
`desktop/renderer/groups.css` holds the shell (title bar, editor groups, panel, status bar, menus). Every page, settings
included, uses the same fonts, colours and parts. The values below are the ones in `:root` of `app.css`. A new size
goes in this file first, then into `:root`.

## Principles

- **Quiet by default.** Little bold, few borders, no coloured bands. A page shows one short line per thing; more
  detail opens on a click.
- **Colour only says a state.** Amber: waits for your approval. Green: done or approved. Teal: moving, or the
  thing you are on. Red: a question for you or something that failed, shown as a small badge or text, never a red
  background on a whole row. A state may tint a whole row or card only in two places: the step you are on (teal) and
  a card that waits for your approval or a session's permission (amber). A permission card is open while it waits (the
  command must be read before answering), with Deny then Allow at its bottom right; answered, it is one line.
- **Information when asked.** The side bar shows names and state only (no owner, no date); the rest shows when the
  thing is opened (a note's tab, a secret's dialog, a session's popover on the status bar).
- **Show the work, not the workers.** The title bar names the task. What each session is on sits in the status bar;
  who is in the team sits in the side bar.
- **One look for every box:** a grey rounded box, a small grey label, then the words.

## Consistency rules

Twelve rules every part follows. A change that breaks one changes this list first.

1. **The title bar is window-level only.** The logo, the command center (folder · issue · task), the side bar and
   panel toggles, and the window's buttons. Nothing about one tab or one session.
2. **Everything you read or edit is a tab.** The chat, a file, a change, a note, a report, Settings, the Rules table,
   the Git Graph and search results all open as tabs in an editor group.
3. **No page header rows.** A tab's path is its breadcrumbs; its actions are icons at the right of its tab row.
4. **The status bar's left is the task's state, its right the active tab's facts, the bell last.**
5. **Creating a thing is the + on its side bar section, and only there.**
6. **One tab context menu,** the same for every tab, and the same verbs for each kind of tree row.
7. **One tree component:** 22px rows, 8px indent, a 16px chevron column, guides always shown.
8. **Section headers are 22px,** with at most three tools that show under the pointer.
9. **Terminals live in the panel only.**
10. **Dialogs are only for short forms** (a secret, a team member, a new task) and for a yes or no that loses work.
11. **The one way back to anything is its tab.** No page has a back button, and Esc goes back nowhere: it only closes
    what is open over the page.
12. **Every size is a `:root` token,** added to this file first. Not yet true for the tree: its 22px, 8px and 16px are
    written in `files.css`.

## Colors

Dark theme only.

| Token | Hex | Use |
|---|---|---|
| `--bg` | #1a1b1e | Inside a card: an editor group's page, the panel, the shown tab |
| `--side` | #17181b | Side bar, tab rows, the panel's tab row, status bar, menus, settings menu |
| `--screen` | #141517 | The window behind the cards (title bar, activity strip, the gaps), terminal and code blocks |
| `--ask` | #222327 | Row hover, a box's fill, the status bar's tooltip and popover |
| `--band` / `--line` | #2b2d31 | Selected row; thin dividers and a card's 1px edge |
| `--edge` | #33353a | Borders of boxes, fields and menus; tree guides |
| `--btn-line` | #5a5d63 | Border of a plain button; the lit tree guide; the shown tab's top edge in a group without the keys |
| `--text` | #e6e6e6 | Main text, titles |
| `--body` | #b8bbc0 | Body text in a message or card |
| `--dim` | #8a8d93 | Labels, hints, the status bar |
| `--dim2` | #9699a0 | Capital section headers, fold arrows |
| `--faint` | #85888e | Numbers and sizes at the end of a row |
| `--accent` | #167d8d | The one main button, focus ring, the step now, the progress line, the picked part |
| `--accent-text` | #2ba3b7 | Teal text and links; a working session's icon |
| `--aqua` | #b9e4e8 | Table heads, a selected row's text, the issue key in the command center |
| `--green` | #7fbf8f | Done, approved, running |
| `--amber` / `--amber-bg` | #d9b25f / #24211a | Waits for approval; "no reply yet" |
| `--red` | #e08a7a | Stopped, failed, a remove button, a syntax error |
| `--ask-red` / `--ask-bg` | #f0998a / #2a1f1f | A question for you |

Code is coloured, in the editor, the diff, a markdown preview's code blocks and nowhere else, with the One Dark Pro
Darker colours (the user's VS Code theme): text #abb2bf, comments #7f848e italic, keywords #c678dd, strings #98c379,
numbers #d19a66, functions #61afef, types #e5c07b, variables, tags and YAML or JSON keys #e06c75, operators #56b6c2
(`renderer/editor.js` RULES). The page under the code keeps the tokens: `--bg` behind it, `--faint` line numbers, the
teal selection. A diff's added and removed lines use VS Code's own diff colours (#9bb95533 and #ff000033). Source
Control's status letters and names use VS Code's: M #e2c08d, A and U #73c991, D #c74e39 (struck through), R #4ec9b0.
A report's Mermaid charts use the six lane colours `--accent-text`, `--amber`, `--green`, `--red`, `--aqua`, `--dim2`.

A few shades outside the tokens, each in one place only: the step you are on has a teal fill `#167d8d55` and a teal
edge `#2fb3c7`; a button on a card turns `#3a3d42` under the pointer; a tab dragged over a group shows where it lands
as `#167d8d44` with a teal edge; the window's close button turns `#c42b1c` under the pointer. Use the tokens for
anything new.

## Typography

One font everywhere: **JetBrains Mono** (shipped in `fonts/`), falling back to DejaVu Sans Mono, then the system
monospace. Weights 400 and 600; 700 only inside the terminal and on a card's kind label ("Approval").

| Role | Size / line height | Weight | Colour | Example |
|---|---|---|---|---|
| Text | 13px (`--fs`) / 1.5 (`--lh`) | 400 | `--text` or `--body` | The chat's messages and the message box, the side bar, every page and box, a card's body, code, tables |
| Small words | 12px (`--fs-small`) | 400 | `--dim` | The status bar, breadcrumbs, the title bar, a tab's grey note, "Name", "Applies to tasks you start next." |
| Section header | 11px (`--fs-caps`), capitals, letter-spacing .04em | 600 | `--dim2` | The side bar's title band (WORK), each section header (STEPS, TEAM), the panel's tabs |
| Title | 13px; a settings page's heading 14px | 600 | `--text` | A card's, dialog's or page's title (settings "Team") |
| Label inside a box | 12px, normal case (`.section-label`) | 400 | `--dim` | "Steps: what is done and how" on a card, "Not checked" on the Rules tab |
| Plan or step bar | 12px | 400 | `--text`; its state in the state colour (amber "waits for your Approve") | The plan line, the Pre-plan line |

No size above 14px: a title is told apart by weight, not size. Section headers changed in 1.1.0: they are 11px
capitals in 600, as VS Code's, where the rule used to be "never bold, never capitals". Labels inside a box and bars
stay light: 12px, normal case, 400. Typed text inherits the page font (`font: inherit`).

## Spacing

Base unit 2px. Every size of the shell is a token in `:root`:

| Token | Value | Use |
|---|---|---|
| `--title-h` | 35px | Title bar height |
| `--act-w` | 44px | Activity strip width; each icon 18px in a 44px row |
| `--side-w` | 300px | Side bar width (dragged from 200 to 560px) |
| `--side-head-h` | 35px | The side bar's title band |
| `--sec-h` | 22px | A side bar section header |
| `--tab-h` | 35px | A tab row (editor group, panel) |
| `--tab-px` | 10px | A tab's padding |
| `--crumb-h` | 22px | Breadcrumbs |
| `--status-h` | 22px | Status bar |
| `--sb-gap` | 10px | Space between status bar items |
| `--panel-h` | 240px | Panel height (dragged from 120 to 600px) |
| `--card-gap` | 4px | The gap between cards, and from the window's right and bottom edges |
| `--card-r` | 8px | A card's, a menu's and a popover's corners |
| `--icon` | 16px | An icon in a tab, a menu, the status bar |
| `--icon-box` | 22px | The button around a title action |
| `--ctl-h` | 28px | Button height (24px in dense bars: the side bar, the panel's bar, the status bar's popover) |
| `--btn-px` | 12px | A worded button's side padding |
| `--icon-w` | 28px | An icon button's width |
| `--gap` | 8px | Space between buttons |
| `--page-x` | 24px | A page's side margin |
| `--dlg-pad` | 20px | A dialog's padding |
| `--side-act` | 24px | A side bar button |

- Gap inside a row: 10px; between buttons: 8px; between rows of a list: 2px.
- Every bar (title bar, tab rows, breadcrumbs, status bar, section headers, rows) centres its icons and words on one
  line.

## Shapes

| Part | Corner radius |
|---|---|
| Buttons, fields, rows, the command center | 6px |
| Cards (side bar, editor groups, panel), boxes, menus, popovers, code blocks, attachments | 8px |
| Dialogs | 10px to 12px |
| Small tags inside text, a status bar tooltip | 4px |
| Status pills (you, auto, needs you) | 999px |
| A card's kind label ("Approval") | 4px |

## Components

### The shell

- **Title bar:** `--title-h` (35px), flat on `--screen`, 12px words. From the left: the 20px logo, a copy's badge
  (ALPHA, BETA) in 10px capitals, the command center in the middle, then the side bar and panel toggles (ctrl+b,
  ctrl+j) and minimise, maximise, close. The bar drags the window; its buttons do not.
- **Command center:** a 24px box in the title bar's middle, `--side` fill, 1px `--line`, 6px corners: the folder
  (`--dim2`) · the issue key (`--aqua`) · the task. A click lists the tasks opened in this app (the current one with a
  teal line on its left), then "New task…" and "Manage tasks…" (the Tasks box).
- **Cards:** the side bar, each editor group and the panel are cards `--card-gap` (4px) apart on `--screen`, with
  `--card-r` (8px) corners and a 1px `--line` edge. A sash sits in each gap.
- **Activity strip:** the window's left edge, flat on `--screen`, `--act-w` (44px) wide, one 18px icon per part of the
  side bar, top to bottom: **Work** (Steps, Team; a 6px green dot while any session or helper runs), **Code** (Open
  Editors, Files), **Search**, **Source Control** (a teal count of the changed files), **Notes** (Notepad, Secrets),
  **Rules** (Notepads, Rules). A new part goes after Rules. The Manage gear at the foot opens a menu: Settings
  (Ctrl+,) and Help (?). Icons are `--dim`, `--text` under the pointer; the picked one is `--text` with a 3px teal
  line on its left. A click shows that part; a click on the picked one folds the side bar. The window keeps the part
  per task. The side bar setting picks and orders the sections inside a part, and a part with none shown has no icon;
  Search and Rules always show.
- **Side bar:** a card on `--side`. Its 35px title band names the part in capitals (WORK, SOURCE CONTROL), its tools
  at the right. Under it, the part's sections as panes.
- **Pane** (a side bar section, `paneview.js`): its 22px header never scrolls away; its rows scroll in their own box
  under it. Open panes share the side bar's height, none taller than its rows nor shorter than 120px of them. A sash on
  the line between two open panes resizes both, kept per part. A folded pane docks at the bottom as its header alone.
- **Section header:** fold arrow, then the 11px capital name; a sum (only while folded) and at most three tools at the
  right, which show only under the pointer or while the keyboard is in the pane. A tool that makes a thing is a `+`.
  No description line under a header.
- **Sash** (a drag bar: the side bar's edge, between editor groups, above the panel, between two panes, the settings
  section list's edge): `--card-gap` wide in the gap, `col-resize` or `row-resize` pointer; it turns `--accent` after
  a short moment under the pointer and while dragged; a double-click puts back the usual size (side bar 300px, equal
  groups, panel 240px). Sizes are kept per task.
- **Status bar:** full width under every card, `--status-h` (22px), `--side` with a 1px `--line` on top, 12px `--dim`
  words, items `--sb-gap` apart, cut with an ellipsis on a narrow window. Left: the mode chip (11px capitals, white on
  `--accent`: HANDS-ON), the step chip (11px, `--aqua`), the links, the problems count (an error or warning icon and
  "2 errors, 1 warning"; a click opens the panel's Problems tab), then one item per session: its kind icon in its
  state colour (`--accent-text` working, `--amber` waiting for approval, `--ask-red` asks a question, else `--dim`),
  its name, what it is on in six words at most, and "3 of 5" for a session working through counted steps. At most two
  of a session's helpers follow it ("↳ …"), then "+n". A tooltip after 500ms gives the whole line. A click opens a
  popover above the item (`--ask`, `--edge` border, 8px corners, a 10×5 beak): Doing, Plan row, Step, Last update,
  Helpers, and "Open live screen". Right: the active tab's facts (a file's size and lines, "read only"; a change's
  +added −removed), "Plan 3 of 5 rows done", the usage, and the bell last (amber while something waits; its place is
  kept when nothing does).
- **Progress line:** 2px of `--accent` over the top edge of the chat (the whole team) and of each session's terminal
  in the panel (that session and its helpers). Someone works with no count: a 2% bit crosses the width every 4
  seconds, in steps after 10 seconds. A session working through counted steps: a bar as wide as its share done. No one
  works: it fills and fades in 200ms. With reduced motion it is a still line at half strength.
- **Panel:** a card under the editor groups, ctrl+j or the title bar's toggle, `--panel-h` (240px) tall, a sash above
  it. Its 35px tab row holds the tabs in 11px capitals (the shown one `--text` with a teal line under it), the shown
  tab's tools, then × that closes the panel. Tabs: Problems, then one per Team row (a session or a plain terminal,
  named by its role) and an agent-smith chat when one is opened. A stopped session's Restart bar sits in the panel's
  tools.

### Editor groups and tabs

- **Editor group:** a card with its tab row (`--tab-h` 35px on `--side`), its breadcrumbs, then the page of the tab
  shown. Split right or down, three groups at most (ctrl+1, 2, 3 give one the keys). The focused group's shown tab
  has a teal top edge.
- **Tab:** the file's picture, its name, a grey 12px note (a change's kind: Working Tree, Index, a commit; a file's
  error count, the tab then red), then × (a dot while not saved; × under the pointer; a pin on a pinned tab; nothing
  on the chat). The shown tab has the `--bg` fill and a 1px top edge. A preview tab (a single click in a tree) has an
  italic name; the next single click replaces it; a double click, an edit or Keep Open keeps it. The chat is the
  first tab of the first group, pinned, never closed. The middle button or × closes (asks first when not saved).
- **Tab drag:** onto a tab row, a 2px teal line shows where the tab lands; onto the outer tenth of a group's page, a
  teal tint over that half shows the new group's side; onto the middle, the tab moves into that group. Ctrl copies.
- **Title actions:** icons at the right of a tab row, for the tab shown, in `--icon-box` (22px) buttons: the kind's
  own (a markdown file's Show source or Open preview; a change's "Submit review (n)" and One column or Side by side;
  a note's copy, delete and Edit), then Split Right and "…" (every tab of the group). A worded action has a
  `--btn-line` border.
- **Breadcrumbs:** `--crumb-h` (22px) under the tabs, for a file or a change: its path in 12px `--dim`, "›" between
  the parts, the last one `--body`. A click on a folder shows it in Files.
- **Tab context menu:** one for every tab: Close (Ctrl+W), Close Others, Close to the Right, Close Saved, Close All;
  Copy Path, Copy Relative Path; Reveal in Side Bar; Keep Open, Pin or Unpin; Split Right (Ctrl+\), Split Down. What a
  tab cannot do is greyed (the chat cannot be closed or pinned). Pinned tabs survive the Close commands; edits not
  saved are asked about once.
- **Menu:** `--side`, a 1px `--edge` border, 8px corners, a soft shadow, 26px rows, the shortcut in `--faint` at the
  right. Up and Down move through it; Esc closes it.
- **Settings tab:** one tab with its own section list at the left (the preset picker, Team, Human intervention,
  Steps, Connections; "For every task": Tasks), its width dragged on its sash and kept.

### Trees and side bar parts

- **Tree** (`tree.js`: Files, Source Control, Search): 22px rows that touch, each level 8px further in after an 8px
  start, a 16px chevron column, the 16px picture 6px before the name. A guide line runs down each open folder's rows,
  always shown, in `--edge`; the folder that holds the row with the keyboard has it in `--btn-line`. While a deep tree
  scrolls, the folders its top row sits in stay at the top (five at most, a shadow under them); a click on one goes
  back to it.
- **Row:** text left, a grey detail right (`--faint`), hover fill `--ask`, selected fill `--band`. The picked item in a
  menu adds a 3px teal line on its left.
- **File pictures:** VS Code's Material Icon Theme, 16px, before every file or folder name (Files, Open Editors, Search,
  Source Control, tabs). The only coloured pictures in the window.
- **Files:** a file's name in its git colour and its letter at the right (a folder: a dot), an ignored one dimmed, a
  locked one with a lock.
- **Search:** VS Code's panel: the box with Aa, ab and .* inside it (on: teal edge and tint), the replace box behind the
  arrow, include and exclude behind "…", a 12px `--dim` count with "Open in editor" (the results as a tab); all of it
  stays at the top while the results scroll. Then the results by file (picture, name, `--faint` folder, a count pill)
  and each line with the match on an amber tint (#e5c07b44; while replacing struck through on red with the new words
  on green). Under the pointer: Replace (while replacing) and Dismiss.
- **Source Control:** view only. Per repository Staged Changes and Changes (a count pill each), files as a tree of
  folders or a list (the button at the header), each row the picture, the name in its status colour, the folder
  `--faint` (list), the letter at the right; under the pointer, Open File and Open Changes. The Graph below: 22px rows,
  the branch lines drawn in the lane colours, the subject, a ref tag (teal tint, 4px corners), author and age in
  `--faint`. Open Graph at the header shows every commit as a table in a Git Graph tab.
- **Rules part:** two sections. **Notepads**: the global notepads, A to Z; its `+` makes one (a name, and .md or
  .html). **Rules**: the rules found in them, and a line that names any that cannot be checked; its header tool opens
  the Rules tab, one table with the columns Rule, Notepad (a link that opens it), What it says, Checker, Checks, When,
  and the lines that cannot be checked above it under "Not checked".
- **Skills part:** one section per skills folder, named as the folder: the user's own first (its `+` asks a new
  skill's name in place, as Explorer asks a file's, and opens it to be written), the others A to Z; then **Built into
  Claude Code**, read only, the bundled skills a preset turns on. A row is the skill's name and a `--faint` count of the
  roles that name it. "Import from Claude Code" sits in the side bar's title band: a tab listing what `~/.claude` has,
  one tick per row (the usual ones not here yet ticked), and "Import n" under it. A skill's tab: a grey box at the top,
  **Who uses it** (Named by, Required by, then a table of the sessions that called it: Task, Session, Calls, Last), and
  the line "A save or an import reaches a session when it starts or restarts."; then the SKILL.md as a preview, its
  front matter a YAML block. Edit (a title action, pressed while writing) switches to the writing box with Cancel and
  Save at its foot (Ctrl+S saves); a save the engine refuses says why above Save. Remove asks with a tick and a cross,
  and the question names the presets that still name the skill.
- **Team row:** the fold arrow's place, the kind's small icon (coordinator flag, builder code, tester flask, read-only
  eye, terminal), the name, and a session's state dot; a terminal has no dot. Only a member or terminal the user added
  has a bin at the row's end; asked, the row says "Delete docs?" with a tick and a cross.

### Pages and editors

- **Editor and diff (Monaco):** VS Code's editor in the window's font (JetBrains Mono 13px, line 21px), `--bg`
  background, `--faint` line numbers, `--ask` line under the cursor, teal selection and find marks, `--side` widgets
  with `--edge` borders; code in the One Dark Pro colours above. No minimap. The diff wraps long lines and folds
  unchanged stretches.
- **Syntax errors:** a red wavy underline, the message on hover, a red mark beside the scroll bar (a warning in
  amber). The file's tab and Files row turn red with the error count; the status bar counts them all.
- **Diff:** Monaco's diff editor, side by side by default; long lines wrap (no sideways scrolling), both sides stay
  level. A teal + square in the margin of the line under the pointer (or "Comment on this line" in the editor's menu)
  opens a comment box under that line, inside the editor: the words, then "Cancel" and "Add to review" (main) at its
  bottom right. Submit review and the view switch are the tab's title actions.
- **Saved comment** (a diff comment, a report's suggestion; one component): under its line or mark, its words
  formatted; a click opens it as a card: the words (a click or Edit puts them in a box to change), then at its bottom
  right "Cancel" (closes, changes nothing), "Edit", the bin + "Delete" (asks first) and "Save" (main, on once the
  words changed). No × on it.
- **Note tab:** a note, a report or a global notepad. Markdown shows as a preview. HTML shows in a sandboxed frame that
  runs nothing. Edit (a title action, pressed while writing) switches the page to its writing box; delete asks with a
  tick and a cross in the same place.
- **Report page:** a note that answers "explain in detail", "again" or "how did it happen" opens its report as a tab
  beside the chat when it arrives. A Mermaid block is drawn as a picture (one `<img>` per step) in the window's font
  and colours. `%% step` lines cut it into frames with Back, "2 of 5", Next and Play under it; with reduced motion Play
  is off. Mermaid's pie and xy charts use the lane colours. A diagram that cannot be drawn shows its source and why.
- **Latest:** scrolled up in the chat, a floating "Latest" (a down arrow + the word; "New messages" once more came)
  at the chat's bottom right, over the chat; a click goes to the newest message, and at the bottom it hides.
- **No reply yet:** under a line of yours that no note answered in time, 12px `--amber`: "no reply yet · 3 min", or
  "no reply yet · the coordinator is not running".

### Cards

- **Card (an approval or a question in the chat):** grey box, title in 600, a grey detail at the right, the body
  in 13px `--body`, buttons below. Waiting for you: amber fill and a 3px amber line on its left. Approved: green
  tint. A question: red badge only.
- **Approach card:** how one piece of work will be done: its plan version, point and rows; a steps table (Step, What,
  How); files touched, tools and commands, systems, constants, data changed or deleted, undo, how the code is
  confirmed, effort, blast radius, what stays untouched. Buttons: Approve, Answer each step, Change, Reject. Answer each
  step puts a tick and a cross on each step's row (a step counts as approved until its cross is picked; the picked one
  is lit) and the buttons become Send decisions and Back. Once answered, the table says where each step stands
  (✓ approved, ✗ rejected, waiting).
- **Deviation card:** what the work did that differs from the approved approach (Kind, What, Evidence, Approach row),
  each broken rule as its own item. Accept and Reject only. A rejected one's row says the builder is asked to put back
  the files listed.
- **Waiver card:** a rule's finding that the session says is a false alarm: the rule, the file, the lines exactly, and
  why. Approve and Reject (Reject asks why).
- **Rule notes:** under a card's body, what was found when the card was read against your notepads. They do not stop
  the card.
- No approach, deviation or waiver card ever offers "Approve always".
- **Status pill:** 11px, radius 999px, padding 0 8px: green "you · time" (your click), amber "auto · time" (approved
  in vibe mode), red outline "needs you".

### Buttons, fields, dialogs

- **Button:** 1px `--btn-line` (#5a5d63) border, so it reads as a button on every background (settings pages and the
  Tasks box today; the chat's card buttons still use `--edge`), radius 6px. Height `--ctl-h`, padding `0 --btn-px`,
  an icon button `--icon-w` wide, `--gap` apart. No fill; hover fill `--band`. **A border is for words:** a button
  that is only an icon has no border anywhere, so only its drawing shows. Chips (the mode, the step) have a button's
  6px corners.
- **Icons:** a button that is only an icon belongs in a nav bar (the title bar, a tab row's title actions, the
  panel's tools) or the side bar. Everywhere else a button says its name, with an icon before it where that helps.
  Deleting is always the bin (trash): alone in the side bar and in title actions, the bin + "Delete" elsewhere, and it
  asks first.
- **Side bar button** (a section's `+`, a secret's eye): `--side-act` (24px, the least to click) square, no border,
  `--dim`, so only its 14px drawing shows; under the pointer it gets the `--band` fill. Hover changes colours only, so
  no row moves.
- **Main button** (one per box at most: Send, Save changes, Approve): fill and border `--accent`, white text.
- **Remove button:** `--red` text and border, placed at the right end.
- **Field:** fill `--bg`, 1px `--edge` border, radius 6px, height 30px, padding 0 8px.
- **Dialog:** padding `--dlg-pad` (20px) all round; its × at the same inset, top right, and that × is the only icon
  it has. The footer holds words only: a plain "Cancel" (`.st-btn`) and the main action ("Save") on the right, the
  same height and padding. Never an icon beside a word button.

## Elevation

Every box that sits over the chat (the plan, the Pre-plan, the build line, the alerts) has the solid `--bg` fill, never
covers the message box, and scrolls its own opened list inside a height of at most half the page.

Flat. No shadows on rows, cards or buttons; depth comes from the fill steps `--screen` < `--side` < `--bg` < `--ask`
< `--band`. A dialog sits on a dimmed page with a 1px `--edge` border. Only things that float over the page cast a
soft shadow: menus, the command center's list, the status bar's tooltip and popover, the links list, the alert strip
over the chat, the picture viewer, the "Latest" button, and the edge under a tree's stuck folder rows.

## Guidelines

| Do | Don't |
|---|---|
| Take a new page's fonts, colours and parts from this file and `app.css` | Give a page its own sizes or greys |
| Add a size to this file and `:root` first | Write a px value straight into a part's CSS |
| Open a new thing as a tab | Add a page with its own header or back button |
| One short line per thing; detail on a click | Paragraphs of help text on a page |
| Colour a state | Colour for decoration, or a red background on a whole row |
| One main (teal) button per box | Two teal buttons side by side |
| Write words a tired reader gets at once | Internal names, ids or file paths in the main text |
