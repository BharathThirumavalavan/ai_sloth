# ai_sloth design: Material 3 Expressive

The window is laid out as VS Code is (title bar, activity rail, side bar, editor groups, panel, status bar) and built
from Material 3 Expressive components. The components and their options are in
[`desktop/renderer/components/README.md`](desktop/renderer/components/README.md). Every value below lives in
[`desktop/renderer/components/theme.css`](desktop/renderer/components/theme.css) as a Tailwind theme value, and
`components/gallery.html` shows every component in every state.

## Principles

- The chat comes first. It is where the user and a session agree on what is happening; every other area (Docs,
  Context, Files, source control, the Tasks board) exists to help that conversation. When a choice trades chat space,
  clarity or speed for another area, the chat wins, and a chat problem is fixed before anything else.
- Inform, never block. The window and the chat tell the user when something is bad code or a bad implementation, once
  and grouped, then let them go ahead; a rule stops work only when the user set it to Blocks, and even then a waiver
  is one click away. Some friction is fine; a flood of cards that makes the user give up is not.
- Every action answers at once. Something visible changes within 50 ms of the press, and nothing freezes the window for
  longer than that. 50 ms is the hard limit; the aim is the next frame. See Answering a press.
- Quiet by default: little bold, few borders, one short line per thing; detail opens on a click.
- Colour says a state: the five status roles (neutral, fail, warn, success, info) and the primary teal (seed `#167D8D`).
- Show the work, not the workers: the title bar names the task; each session's state shows in Sessions and on the
  Sessions board, and the status bar holds the branch and the task's pull requests.
- Each area wears its own colour: a picked tab fills with its area's colour, a tab not picked shows it on its icon, and
  the bottom panel's picked tab takes the colour of the area that is open. Chat tabs keep the teal.
- Dark theme only.

## Foundations

| Topic | Rule | Where |
|---|---|---|
| Colour | The M3 dark scheme of seed `#167D8D`, every role made from four base colours the user can change in Settings, Appearance: `bg-surface-container-high`, `text-on-surface`, `bg-primary-container` | `theme.css` `--theme-*` and `--color-*` |
| Fonts | Plus Jakarta Sans for the interface, chat included; JetBrains Mono only for code, code blocks, link chips and terminals. On Windows the space between words is 35% wider (`Wider Space`) | `tw.src.css` `--font-sans`, `--font-mono` |
| Icons | Material Symbols Rounded, by name | `components/core.js` `icon()` |
| Corners | `rounded-extra-small` 4, `small` 8, `medium` 12, `large` 16, `large-increased` 20, `extra-large` 28, up to `extra-extra-large` 48 px | `theme.css` `--radius-*` |
| Elevation | Levels 0 to 5: tone (`bg-level-3`) and shadow (`shadow-level-3`) | `theme.css` `--shadow-level-*` |
| Type | The M3 scale at desktop size, held to the readable text table below | `theme.css` `--text-*`; `test/readable-text.test.js` fails on text under 12 px or under weight 500 |
| Spacing | Tailwind's standard scale only; 28 px rows, 28 to 32 px controls | `test/no-arbitrary.test.js` fails on a bracket class |
| Motion | Corners, size and position move on M3's springs (Motion); colour and opacity fade; instant under reduced motion | `theme.css` `--spring-*` |

## Readable text

Every word in the window is easy to read: in the chat, on doc and report pages, in the side bar and the status bar.

| Text role | Where | Size / line height | Weight | Colour |
|---|---|---|---|---|
| Reading text | Chat replies, your messages, doc and report pages, notes | 16/26 px chat, 15/24 px pages | 500 | `on-surface` |
| Headings | Page titles, doc headings, card titles | 20/28 px, 15/22 px | 700 | `on-surface` |
| Interface text | Side bar rows, tabs, buttons, menus, fields | 14/20 px | 500 | `on-surface` |
| Labels | Section labels, table headers, meta lines, times | 13/18 px | 600 | `on-surface-variant` |
| Smallest | Chips, badges, counts, status bar | 12/16 px | 600 | `on-surface-variant` |

1. Nothing under 12 px, and no text under weight 500. `test/readable-text.test.js` fails on either. Only the icon font
   and code (JetBrains Mono, 14 px) keep their own weights.
2. `outline` (lightness 0.65) is never for words you must read: only placeholder, disabled and ignored items, and borders.
3. Reading text stops at 70 characters a line, line height at least 1.5.
4. No pure white text, no `-webkit-font-smoothing`: it thins light text on dark.
5. Reading areas (the chat and its cards, doc pages) are 14 px or more; 12 and 13 px only for chips, badges, counts,
   times, a card's meta line and the status bar.
6. Levels come from weight, colour and space, never a smaller size: a title and its detail are at most one size step
   apart, the detail in `on-surface-variant`, list items 12 px apart. The code font is for code, never sentences.
7. Text formats an agent may pick (`md.js`, listed for agents in `skill/roles/writing.md`): italic `*words*`, side line
   `> `, quiet line `-# ` (secondary grey), `When:` / `Then:` (teal label, grey text), `**Title**` then detail,
   `Understood:` and `Gap:` (filled boxes, `primary-container` and `warn-container`), `Yaana:` (a `tertiary-container` badge), `Done:`,
   `Blocked:` and `Not done:` / `Not tested:` / `Not checked:` (label in the success, fail or warn role, with an icon). Each
   keeps the reading size; the window, never the agent, sets size and colour.

## Rules

1. Build every page from `window.M3`. Every control is a library part, never hand-made; a missing part is added to the
   library first (with its gallery entry and README line), then used.
2. One look for the same thing: every button is `M3.button`, every search or find box is `M3.searchField`, every link
   to a file, comment, note, doc or message is `M3.linkChip`.
3. Colour comes from the area, never set by hand on a part: inside an area the primary roles are the area's colour,
   and a dialog, menu or tooltip takes the area it was opened from by itself.
4. Building from an approved drawing: list the drawing's visible parts, build each, put the screenshot beside the
   drawing, and name any part left out on the decision page.
5. Everything you read or edit is a tab. Every side bar's buttons sit at its top, in one `M3.floatingToolbar` at the
   right end of the title row; nothing sits at the foot or floats over the list. Explorer: New file, New folder and ⋮
   (Refresh, Collapse All). Context: one + whose menu names New doc, New secret and New word. Skills: one Import whose
   menu names From Claude Code and From a folder. Source control has no title-row buttons: its composer box
   (`M3.composerBox`: one slim line with the message, ⋮ for every other git action and a round ✓ Commit; under it a
   Push, Sync or Publish chip only when there is something to send) sits right under the Changes heading, above the files.
6. The status bar's left is the task's state, its right the active tab's facts.
7. Left as they are: Monaco (editor and diff), xterm (terminals), diagram canvases.

## Tabs and panes

A pane is an editor group; what is on screen is the shown tab of each pane in view. Every open goes through one rule
set, `Layout.place` in `desktop/renderer/layout.js`.

| Click | Opens |
|---|---|
| A link on any page (chat, doc, note, report, card, chip) | 1. Another pane on screen shows a temporary tab: it is replaced; with several, the bottom-right one. 2. None and fewer than 3 panes: a new pane with the link as a temporary tab; the first opens right of the pane you are in, the next stacks under that right pane, the left keeps full height. 3. None and 3 panes: a new temporary tab in the bottom-right pane, or the pane above it when the link is in the bottom-right one. The page the link is on is never replaced |
| A side bar row (Files, Docs, Notes, Skills, Context, Rules, Source control, search results, Problems) | A temporary tab in the pane you are in, replacing its temporary tab only when that is on screen; no split |
| Ctrl/Cmd+click anywhere (no rows picked) | A kept tab in the background, in the pane you are in; an open item is not opened twice |
| A link to a message, a web link | Jumps to the message in the chat; opens the browser |
| Ask in chat, outside the chat | The chat, as a link opens. A chat tab hidden in the pane you are in moves to the pane a link would use, so the page you asked from stays on screen |

A temporary tab shows `swap_horiz` on its tab; a click keeps it and the icon goes. Kept tabs show no icon. The chat tab
is never temporary, and it is open only while a session runs. Plans and reports a session writes do not open by
themselves: they wait in Docs with a count badge on the Context rail item.

## Answering a press

| How long the work takes | What the user sees |
|---|---|
| Under 50 ms | The result itself |
| Over 50 ms, or unknown | The place it will appear opens within 50 ms with `M3.loadingBlock` or `M3.loadingOver` and words that name the work: "Opening Build, a new Claude session…", "Reading the session types…" |
| Several steps | The words change with the step that runs |

1. A page, tab or dialog opens first and fills when its data arrives; it never waits for the data to open.
2. Picking a place (a side bar icon, a chat) answers the press, not the release: `M3.onPress`.
3. The user can leave while it loads: a loader covers only its own page, and never pulls them back when it ends.
4. A long list shows its first rows at once and the rest in chunks, with a loader line at its end ("Reading the rest of
   5,000 items…"); rows already shown stay where they are. Its rows sit in blocks of 100 (`Tree.blocks`), so the browser
   skips the ones out of view.
5. A tab shows before its file: `M3.painted()` waits for the frame, then the heavy part is drawn.
6. No style rule rechecks a whole area for one change: no `:has()` on `#side` or another large part, and `.code-host` sets
   the section's tint colours itself, so a change of section does not restyle every line of an open file.
7. Loading is a library part (`M3.loadingIndicator`, `loadingBlock`, `loadingOver`, `busyWhile`), never hand-made.

`desktop/test/e2e/w94-instant.js` fails when an action breaks this.

## Interaction rules

Before adding any element, check it against the full guide, `ai_sloth/docs/ui-interaction-guidelines.md` in the tools
folder. In short:

1. One main action per card, at most 3 visible; controls follow the mode (no Save while viewing, no Edit while editing).
2. Small actions (delete, copy, open) appear on hover or focus beside the item; reversible actions offer Undo, not "Are
   you sure?".
3. No helper sentences; a status is one chip; nothing pre-selected. When a title, label or button already says what a
   thing is, nothing under or beside it says it again: no subtitle, body sentence, supporting text or tooltip that
   repeats, pads or describes the control. Allowed: the content, a value, a status chip, an error, an empty state. Drop
   "Left empty, the session is called Review. A name already in use gets a number: Review 2."
4. Dialogs are `M3.dialog`, things that open beside a control are `M3.popover` or `M3.menu`, never `window.confirm` or a
   hand-made overlay; scroll bars follow the shared rule in `app.css`; nothing scrolls inside a card.
5. Something that needs you shows a chip and a badge, never an outline: a "Waiting for you" chip on the item and a count
   badge on the button or rail icon that leads to it; no coloured edge, tint or outline. Something new in Chats or
   Source Control, or on the chat's status card, is the red dot (`countBadge`, role `unread`): it blinks for 5 seconds,
   then stays until the panel is opened.
6. Fields keep their own width: a one-line field is 480 px, a several-line field stops at the reading width; neither
   stretches across a wide card.
7. Each control names the one thing it runs; several related runs are named items in a menu (Open pull request sits in
   the Commit menu beside Commit, Commit & Push and Commit & Sync), never one button that opens a dialog of ticks.
8. Every drag has a menu item that does the same; side lists take Ctrl+click, Shift+click and Ctrl+A, and the row menu
   acts on every picked row; Ctrl+R runs the refresh of the tab or side bar part you are in.
9. A settings form with many fields is titled sections, the common ones first and open. The rest are `M3.foldSection`
   rows with a count beside the title. Each section has one line saying what it changes, the exception to rule 3. A
   list of internal names is ticks in plain words, the name small under each (Settings › Steps).
