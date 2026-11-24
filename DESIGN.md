# ai_sloth Design System

The look of the ai_sloth window. The chat page (`desktop/renderer/app.css`) is the reference: every other page,
settings included, uses the same fonts, colours and parts. The values below are the ones in `:root` of `app.css`;
change them there, then here.

## Principles

- **Quiet by default.** Little bold, few borders, no coloured bands. A page shows one short line per thing; more
  detail opens on a click.
- **Colour only says a state.** Amber: waits for your approval. Green: done or approved. Teal: moving, or the
  thing you are on. Red: a question for you or something that failed, shown as a small badge or text, never a red
  background on a whole row. A state may tint a whole row or card only in two places: the step you are on (teal) and
  a card that waits for your approval or a session's permission (amber). A permission card is open while it waits (the
  command must be read before answering), with Deny then Allow at its bottom right; answered, it is one line.
- **Information when asked.** The side bar shows names and state only (no owner, no date); the rest shows when the
  thing is opened (a note's page, a secret's dialog).
- **Show the work, not the workers.** The top of the window says what is being done; who does it sits in the side bar.
- **One look for every box:** a grey rounded box, a small grey label, then the words.

## Colors

Dark theme only.

| Token | Hex | Use |
|---|---|---|
| `--bg` | #1a1b1e | Page background |
| `--side` | #17181b | Side bar, settings menu |
| `--screen` | #141517 | Terminal and code blocks |
| `--ask` | #222327 | Row hover, a box's fill |
| `--band` / `--line` | #2b2d31 | Selected row; thin dividers |
| `--edge` | #33353a | Borders of boxes and fields |
| `--btn-line` | #5a5d63 | Border of a plain button |
| `--text` | #e6e6e6 | Main text, titles |
| `--body` | #b8bbc0 | Body text in a message or card |
| `--dim` | #8a8d93 | Labels, hints, footer |
| `--dim2` | #9699a0 | Capital section labels, fold arrows |
| `--faint` | #85888e | Numbers and sizes at the end of a row |
| `--accent` | #167d8d | The one main button, focus ring, the step now |
| `--accent-text` | #2ba3b7 | Teal text and links |
| `--aqua` | #b9e4e8 | Table heads, a selected row's text |
| `--green` | #7fbf8f | Done, approved, running |
| `--amber` / `--amber-bg` | #d9b25f / #24211a | Waits for approval |
| `--red` | #e08a7a | Stopped, failed, a remove button |
| `--ask-red` / `--ask-bg` | #f0998a / #2a1f1f | A question for you |

Three shades outside the tokens, each in one place only: the step you are on has a teal fill `#167d8d55` and a teal
edge `#2fb3c7`; a button on a card turns `#3a3d42` under the pointer. Use the tokens for anything new.

## Typography

One font everywhere: **JetBrains Mono** (shipped in `fonts/`), falling back to DejaVu Sans Mono, then the system
monospace. Weights 400 and 600; 700 only inside the terminal and on a card's kind label ("Approval").

| Role | Size / line height | Weight | Colour | Example |
|---|---|---|---|---|
| Message text | 14px / 1.6 | 400 | `--text` or `--body` | A message in the chat, the message box |
| Text | 13px | 400 | `--text` or `--body` | The side bar, every box and page the window opens (Tasks, settings), a card's body, code, tables |
| Title | 14px | 600 | `--text` | A card's, box's or page's title (settings "Team") |
| Label or hint | 12px | 400 | `--dim` | "Name", "Applies to tasks you start next.", the footer |
| Section label (header) | 12px, normal case, no letter-spacing | 400 | `--dim` | Steps, Team, Tasks, Settings, "What happened" (light and small, like the Herdr side panel) |
| Plan or step bar | 12px | 400 | `--text`; its state in the state colour (amber "waits for your Approve") | The plan line, the Pre-plan line |

No size above 14px: a title is told apart by weight, not size. Headers and bars are lighter than what they hold:
never bold, never capitals, never larger than 12px. Typed text inherits the page font (`font: inherit`).

## Spacing

Base unit 2px. Used steps: 2, 4, 6, 8, 10, 12, 14, 18, 24px.

- Gap inside a row: 10px; between buttons: 8px; between rows of a list: 2px.
- Side bar padding 12px 10px; main column side margin 24px.
- Side bar width 300px; title bar 32px high, padded 6px (its logo 6px from the left, top and bottom; the close button 6px
  from the right). The task header is padded 6px top and bottom and
  `--page-x` (24px) left and right: its bell ends on the page's one right edge, where the messages end.
- Every bar (title bar, task header, page headers, footer, side bar titles, rows) centres its icons and words on one line.

## Shapes

| Part | Corner radius |
|---|---|
| Buttons, fields, rows | 6px |
| Boxes, cards, code blocks, attachments | 8px |
| Dialogs | 10px to 12px |
| Small tags inside text | 4px |
| Status pills (you, auto, needs you) | 999px |
| A card's kind label ("Approval") | 4px |

## Components

- **Row:** text left, a grey detail right (`--faint`), padding 3px 8px, hover fill `--ask`, selected fill `--band`.
  The picked item in a menu adds a 3px teal line on its left.
- **Section title (side bar):** fold arrow, then the 12px normal-case label; a sum (only while folded) or a `+` button at
  the right. No description line under a title.
- **Side bar tabs:** one switch at the top of the side bar, in the One column | Side by side look, 28px high: **Work**
  (Steps, Team; a 6px green dot while any session or helper runs), **Code** (Changes, Files), **Notes** (Notepad,
  Secrets). Each tab is an icon then its word. One tab shows at a time and the window keeps it per task; the side bar
  setting still picks and orders the groups inside a tab, and a tab with none shown is not drawn. Changes lists its
  first 7 files, then a teal "Show all N". Tasks and Settings stay fixed at the bottom, under every tab.
- **Button:** 1px `--btn-line` (#5a5d63) border, so it reads as a button on every background (settings pages and the
  Tasks box today; the chat's card buttons still use `--edge`), radius 6px. Sizes come only from `:root` in `app.css`:
  height `--ctl-h` 28px (24px in the side bar and footer), padding `0 --btn-px` (14px), an icon button `--icon-w` 28px
  wide, `--gap` 8px apart. No fill; hover fill `--band`. **A border is for words:** a button that is only an icon has no
  border anywhere, so only its drawing shows. Chips (the mode, the step) have a button's 6px corners.
- **Icons:** a button that is only an icon belongs in a nav bar (the title bar, a page header's tools) or
  the side bar. Everywhere else a button says its name, with an icon before it where that helps. Deleting is always
  the bin (trash): alone in the side bar, the bin + "Delete" elsewhere, and it asks first.
- **Way back to the chat:** one "Back to chat" button (a left arrow and the words) in the task's top bar, just left of
  the bell, on every page that is not the chat (Settings, a file, a diff, the notepad, a session's page); Esc does the
  same. On the chat its place is kept, invisible, so the bell never moves. No page header has a back button.
- **Page header:** the title, then every control in one `.head-tools` group at the right end; never a × at the right
  end. A session's page has no header while the session runs, and a plain terminal never has one; a stopped session
  shows a slim bar with Restart (and the model to restart on). Settings start under the task's top bar.
- **Diff:** side by side by default; long lines wrap (no sideways scrolling). Side by side is one grid, each row its
  Before and After cell, so wrapped rows stay level. A comment box opens the full width under its line: the words,
  then "Cancel" and "Add to review" (main) at its bottom right. "Submit review" is as wide as its words, one `--gap`
  before the One column | Side by side switch.
- **Saved comment** (a diff comment, a report's suggestion; one component): under its line or mark, its words
  formatted; a click opens it as a card: the words (a click or Edit puts them in a box to change), then at its bottom
  right "Cancel" (closes, changes nothing), "Edit", the bin + "Delete" (asks first) and "Save" (main, on once the
  words changed). No × on it.
- **Team row:** the fold arrow's place, the kind's small icon (coordinator flag, builder code, tester flask, read-only
  eye, terminal), the name, and a session's state dot; a terminal has no dot. Only a member or terminal the user added
  has a bin at the row's end; asked, the row says "Delete docs?" with a tick and a cross.
- **Latest:** scrolled up in the chat, a floating "Latest" (a down arrow + the word; "New messages" once more came)
  at the chat's bottom right, over the chat; a click goes to the newest message, and at the bottom it hides.
- **Dialog:** padding `--dlg-pad` (20px) all round; its × at the same inset, top right, and that × is the only icon
  it has. The footer holds words only: a plain "Cancel" (`.st-btn`) and the main action ("Save") on the right, the
  same height and padding. Never an icon beside a word button.
- **Side bar button** (a group's `+`, the Tasks list button, a secret's eye): `--side-act` (24px, the least to click)
  square, no border, `--dim`, so only its 14px drawing shows; under the pointer it gets the `--band` fill. All sit in
  one column, under the group's `+`. Hover changes colours only, so no row moves. The Settings row has no box either.
- **Main button** (one per box at most: Send, Save changes, Approve): fill and border `--accent`, white text.
- **Remove button:** `--red` text and border, placed at the right end (in the side bar: see side bar row action).
- **Field:** fill `--bg`, 1px `--edge` border, radius 6px, height 30px, padding 0 8px.
- **Card (an approval or a question in the chat):** grey box, title in 600, a grey detail at the right, the body
  in 13px `--body`, buttons below. Waiting for you: amber fill and a 3px amber line on its left. Approved: green
  tint. A question: red badge only.
- **Status pill:** 11px, radius 999px, padding 0 8px: green "you · time" (your click), amber "auto · time" (approved
  in vibe mode), red outline "needs you".
- **Footer:** 12px `--dim`, items 18px apart; the mode chip first.

## Elevation

Every box that sits over the chat (the plan, the Pre-plan, the build line, the alerts) has the solid `--bg` fill, never
covers the message box, and scrolls its own opened list inside a height of at most half the page.

Flat. No shadows on rows, cards or buttons; depth comes from the fill steps `--screen` < `--side` < `--bg` < `--ask`
< `--band`. A dialog sits on a dimmed page with a 1px `--edge` border. Only things that float over the page may cast
a soft shadow: the picture viewer, a tooltip, and the "new messages" button over the chat.

## Guidelines

| Do | Don't |
|---|---|
| Take a new page's fonts, colours and parts from this file and `app.css` | Give a page its own sizes or greys |
| One short line per thing; detail on a click | Paragraphs of help text on a page |
| Colour a state | Colour for decoration, or a red background on a whole row |
| One main (teal) button per box | Two teal buttons side by side |
| Write words a tired reader gets at once | Internal names, ids or file paths in the main text |
