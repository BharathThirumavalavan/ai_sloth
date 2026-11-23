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
  a card that waits for your approval (amber).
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
| Section label | 11px, capitals, letter-spacing .07em (.08em on the footer's mode chip) | 400 | `--dim2` | STEPS, TEAM, TASKS, SETTINGS, FOR EVERY TASK |

No size above 14px: a title is told apart by weight, not size. Typed text inherits the page font (`font: inherit`).

## Spacing

Base unit 2px. Used steps: 2, 4, 6, 8, 10, 12, 14, 18, 24px.

- Gap inside a row: 10px; between buttons: 8px; between rows of a list: 2px.
- Side bar padding 12px 10px; main column side margin 24px.
- Side bar width 300px; title bar 34px high.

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
- **Section title (side bar):** fold arrow, then the 11px capital label; a sum or a `+` button at the right.
- **Button:** 1px `--btn-line` (#5a5d63) border, so it reads as a button on every background (settings pages and the
  Tasks box today; the chat's card buttons still use `--edge`), radius 6px, height 24px (in a list), 28px to 30px (in a card or form),
  padding 0 12px to 16px. No fill; hover fill `--band`.
- **Main button** (one per box at most: Send, Save changes, Approve): fill and border `--accent`, white text.
- **Remove button:** `--red` text and border, placed at the right end.
- **Field:** fill `--bg`, 1px `--edge` border, radius 6px, height 30px, padding 0 8px.
- **Card (an approval or a question in the chat):** grey box, title in 600, a grey detail at the right, the body
  in 13px `--body`, buttons below. Waiting for you: amber fill and a 3px amber line on its left. Approved: green
  tint. A question: red badge only.
- **Status pill:** 11px, radius 999px, padding 0 8px: green "you · time" (your click), amber "auto · time" (approved
  in vibe mode), red outline "needs you".
- **Footer:** 12px `--dim`, items 18px apart; the mode chip first.

## Elevation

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
