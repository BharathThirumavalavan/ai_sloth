# Material 3 Expressive components

The window's Material components. Each one is a plain function on `window.M3` that returns a DOM element, with its
hover, focus, pressed and disabled states and its motion already wired in. Pages build with them and never restyle them.

- Look: the M3 dark scheme of seed `#167D8D`, the corner scale, elevation levels 0 to 5, the type scale at desktop size
  and the five status roles. All of it is in `theme.css`, imported by `tw.src.css`, so every look is a Tailwind class
  such as `bg-primary-container`, `rounded-large`, `shadow-level-3`, `text-label-large` or `ease-spatial-fast`.
- Feel: corners, size and position move on M3's springs (`--spring-*` in `theme.css`, run by Motion). Colour and
  opacity fade on M3's effects curves. The press morph takes a pill to 8 px corners while held, then springs back.
  When the system asks for reduced motion, every change is instant.
- Fonts: Plus Jakarta Sans for the interface, JetBrains Mono for code; text at least 12 px and weight 500. Icons are Material Symbols Rounded, by name (`'send'`).
- Sizes: 13 px interface text, 24 px rows in the side bar, 24 to 32 px controls.

## Rules every screen keeps

- **Nothing leaves its box.** One-line text ends in "…" with the whole text on hover (`truncate` plus `title`).
  Text in a pill, chip, menu or the status bar stops at 28rem (`max-w-md`). Running text wraps (the body breaks long words).
- **Zero, a few, a thousand.** Check every list with none, with a usual handful and with 1000. A long list scrolls
  inside its own box and keeps its header in place.
- **Empty says so.** A side bar section sets `data-empty="No changes."`: the words show with an icon when it holds
  nothing (a code rule checks every section has one). A row inside a list uses `side-empty`; a tab or panel uses
  `empty`, which shows an icon in a soft circle above the words. Say what is missing and, if there is one, how to add it.
- **Waiting shows motion.** Anything that may take more than a moment shows M3's loading indicator, never a frozen screen:
  `M3.loadingBlock('Reading the doc…')` for a page with nothing yet, `M3.loadingOver(host, promise)` over a page that
  stays (after 50 ms; at once and with words when given a label), `M3.busyWhile(button, promise)` on a refresh button.

## Loading

The page needs `tailwind.css`, Motion and the component files, in this order:

```html
<link rel="stylesheet" href="tailwind.css">
<script src="vendor/motion.js"></script>          <!-- main.js serves node_modules/motion -->
<script src="components/core.js"></script>         <!-- first: h, icon, animate, pressMorph, tooltip -->
<script src="components/buttons.js"></script>
<script src="components/chat.js"></script>
<script src="components/selection.js"></script>
<script src="components/navigation.js"></script>
<script src="components/surfaces.js"></script>
<script src="components/workflow.js"></script>         <!-- the rest: built from the others -->
<script src="components/search.js"></script>
<script src="components/pages.js"></script>
<script src="components/blockparts.js"></script>
<script src="components/blocks.js"></script>
```

The fonts come from `sloth://app/fonts/`. `main.js` serves `@fontsource` and `@material-symbols/font-400` there.
`gallery.html` shows every component in every state. It is for development only: open it as a file from this folder.

## Components

Every option is optional unless it is marked as required. `onClick`, `onChange` and the other callbacks are plain
functions.

### Chat

| Component | Options | Example |
|---|---|---|
| `messageBubble` | `from`: `'user'` (right, primary-container) or `'agent'` (left, surface-container-high). `content`: a string, or a list of strings and elements. `time`: the small dim time under it. `align: 'center'`: centred in its row, whoever sent it | `M3.messageBubble({ from: 'user', content: 'Go ahead', time: '10:43' })` |
| `chatThread` | a list of bubbles. `el.add(bubble, enter)` adds one, and with `enter` it rises in. Lines from one side are 8 px apart, 16 px where the side changes | `const t = M3.chatThread(); t.add(bubble, true)` |
| `approvalTick` | `label`: the tooltip text | `M3.approvalTick({ label: 'Approved by you at 10:43' })` |
| `linkChip` | `kind`: `'path'`, `'comment'`, `'note'`, `'doc'`, `'msg'` (a chat message by id, such as `u12`), `'decision'`, `'activity'` and `'progress'` (task colour), the records `'message'`, `'diff'`, `'error'`, `'review'`, `'terminal'`, `'chat'`, `'session'`, `'user'`, `'app'`, `'lint'`, `'secret'` (pink, name only, not clickable) or `'web'` (`label`, host shown dim unless `site: false`, the `open_in_new` icon; a commit address shows `commit` and its short hash). `ref`, for example `src/app.ts:42` or `118`. `quiet`: plain grey text in the line's own type, no icon or background, underlined on hover (an origin line). Carries `data-link`, the address or URL. A click calls the page's `M3.openLink({ kind, ref }, event)` and the tooltip is the page's `M3.linkSays(kind, ref)`: both come from `LINK_RULES` in `refs.js`, one row per kind. With no `label`, the page's `M3.linkName(kind, ref)` gives the shown name, so an id never shows | `M3.linkChip({ kind: 'path', ref: 'src/app.ts:42' })` |
| `activityLine` | `glyph`, `what` (text or nodes), `outcome` (coloured by `outcomeRole`: denied/rejected fail, changed info, else success), `time`, `link`, `onOpen` (makes it a button; none for plain text). `aria-current="true"` marks the one opened | `M3.activityLine({ glyph: 'assignment', what: 'Plan v2', outcome: 'Approved by you', time: '10:40', onOpen })` |
| `linkify` | `(text)`: returns the text split into strings and link chips | `M3.messageBubble({ content: M3.linkify(line) })` |
| `messageLink` | `(ref)`: the link chip to a chat message, such as `'u12'` for `msg:u12`; `linkify` finds `msg:` links too | `M3.messageLink('u12')` |
| `statusLine` | `author`. `time`. `text` (its references become link chips). A dim one-line progress update, not a bubble | `M3.statusLine({ author: 'Build', time: '10:44', text: 'Writing the 429 test (msg:u12)' })` |
| `taskMark` | `done`: a filled `check_box` when true, else `check_box_outline_blank`; named Done or Not done for screen readers. A chat message's `- [x]` / `- [ ]` line | `M3.taskMark({ done: true })` |
| `foldSection` | `title`. `body`: a list of elements. `open` (closed by default). An expandable section whose arrow turns when open. A chat message's `+++ Title` … `+++`. `icon`: an outlined row for a page, with this icon first and the arrow at its end | `M3.foldSection({ title: 'The raw log', body: [pre] })` |
| `inlineTable` | `columns`: a list of strings. `rows`: a list of rows, each a list of cells (a string or an element). `alignEnd`: the indexes of right-aligned columns, in equal-width digits | `M3.inlineTable({ columns: ['Check', 'Result'], rows: [['Lint', badge]] })` |
| `sourceRow` | `items`: a list, each a node or a list of nodes (link chips, or plain words). One row that starts with a small quiet "Sources" label, no bullets. A chat message's closing **Sources** list | `M3.sourceRow({ items: [chip, 'the test run at 15:10'] })` |
| `citation` | `sources`: a list of `{ kind, ref, title, quote, more }` as `MD.withSources` reads them from footnotes; `more` is a list of nodes, the other words of the footnote. A small label naming the first source, "+2" for the rest. Hover, focus or a click opens a card with each source's title, address and quoted words | `M3.citation({ sources: [{ kind: 'web', ref: 'https://m3.material.io/components/dialogs', title: 'Dialogs', quote: 'Esc closes it' }] })` |
| `quoteStrip` | `text`. `onClear` (the × button) | `M3.quoteStrip({ text: 'Tests pass', onClear })` |
| `replyLink` | `label`: the link's words, after an icon. `tip`: the tooltip (the label by default). `glyph`: the icon (`reply` by default). `onClick`. One small primary line with no box, as wide as its words, at the top of a message that answers another, or between a question card and its message | `M3.replyLink({ label: 'is the Test session idle?', tip: line, onClick: goTo })` |
| `chatInput` | `placeholder`. `quote`: text shown in a quote strip at the top. `sendIcon` (`'arrow_upward'`). `onSend(text, quote)`. Enter sends and Shift+Enter starts a new line. `el.input` is the textarea. `el.setQuote(text)` sets or (`null`) clears the quote | `M3.chatInput({ placeholder: 'Message', onSend: send })` |
| `composerBox` | `label` (the group's and the field's aria label). `placeholder`. `value`. `onInput(value)`. `start`: elements on a row under the field (a chip), no row when empty. `end`: elements on the field's last line, at its right (icon buttons). One slim rounded line that grows with its text. `el.input` is the textarea; the page adds its own keys | `M3.composerBox({ label: 'Commit message', end: [more, commit] })` |
| `statusBadge` | `role`: `'neutral'`, `'fail'`, `'warn'`, `'success'` or `'info'`. `label`. `icon` (`null` for none). `small` (18 px instead of 24 px) | `M3.statusBadge({ role: 'success', label: 'Tests passed' })` |
| `countBadge` | `count` (with none, a 6 px dot). `role`: `'fail'` (the default), `'error'` (M3's own error colours), `'tertiary'` (the deep orange of what waits for you), `'info'` or `'neutral'`. `label` | `M3.countBadge({ count: 3 })` |
| `snackbar` | none. `el.show(text, { action, onAction, ms })`: one line on the inverse surface at the window's bottom centre, gone after `ms` (3000); only the action takes clicks. `el.hide()` | `document.body.append(s = M3.snackbar()); s.show('Copied.')` |

### Buttons

| Component | Options | Example |
|---|---|---|
| `button` | `label`. `variant`: `'filled'`, `'tonal'`, `'elevated'`, `'outlined'`, `'text'`, `'quiet'` (a grey text button) or `'floating'` (a neutral pill over content). `icon`. `size`: 28, 32, 36 (a side bar's main action, full width), 40 or 48. `disabled`. `onClick`. `type`. `el.setLabel(text)` renames it | `M3.button({ label: 'Run', variant: 'tonal', icon: 'play_arrow' })` |
| `iconButton` | `icon` (required). `label` (the aria label and tooltip). `variant`: `'standard'`, `'filled'`, `'tonal'`, `'outlined'`, `'quiet'` (a plain icon that turns tonal when selected) or `'bar'` (the status bar's: 32 wide, 20 high, squarer when selected). `toggle`. `selected`. `size`: 20 (inside a search field), 28, 32, 36 (a split button's arrow: 36 px tall, 40 wide) or 48 (only in a button group). `disabled`. `badge`: a `countBadge` on its top right corner. `onClick`. `el.set({ selected, icon, label, disabled })` moves the same button to a new state | `M3.iconButton({ icon: 'refresh', label: 'Refresh' })` |
| `fullScreenButton` | `target`: the element that fills the screen, so it holds the button and every tool it needs. `size`, `variant` as `iconButton`. One click shows `target` with the platform's element full screen; the same button (`fullscreen_exit`) or Esc brings it back | `M3.fullScreenButton({ target: board })` |
| `fab` | `icon`, `label` (aria label and tooltip), `disabled`, `onClick`. M3's FAB: 56 px, the large corner, a surface colour so it is not highlighted at rest. `extended`: the label shows after the icon (no tooltip) and the corners morph on press | `M3.fab({ icon: 'add', label: 'New task', extended: true })` |
| `splitButton` | `label`, `icon`, `disabled`, `onClick`, `menuLabel`, `items` (`M3.menu` rows behind the arrow). `size`: 28 (the default), 36 or 48, as `button` | `M3.splitButton({ label: 'Commit', icon: 'check', items })` |
| `floatingToolbar` | `buttons`: 32 px icon buttons. `label`. M3's tonal floating toolbar: a 36 px pill in a quiet tone of the area's colour, its icons in the area's colour, a button whose menu is open filled with the primary container; ← → move along it. Every side bar's buttons sit in one, at the right end of its title row | `M3.floatingToolbar({ label: 'Explorer', buttons: [M3.iconButton({ icon: 'note_add', label: 'New File', size: 32 })] })` |
| `edgeTab` | `icon`, `label` (aria label and tooltip), `onClick`. A 6 × 64 px handle on a page's right edge that grows into a 24 × 80 px tab with its icon on hover or focus, and opens a pane from that side. | `M3.edgeTab({ icon: 'right_panel_open', label: 'Open Progress', onClick: open })` |
| `editActions` | `id` (the buttons' `data-act`: `<id>-edit`, `-save`, `-more`), `label`, `editing`, `disabled`, `saveTitle`, `onEdit`, `onSave`, `menu` (`M3.menu` items, plain: a negative action is red only in the `M3.choose` dialog it opens). At rest the edit FAB; editing, a filled Save and a ⋮ whose menu opens upward | `M3.editActions({ id: 'note', label: 'Edit', editing, onEdit, onSave, menu })` |
| `buttonGroup` | `buttons`: 48 px icon buttons. `label`. M3 Expressive's connected group: one elevated pill, inner corners tighter, a selected toggle squarer | `M3.buttonGroup({ buttons: [M3.iconButton({ icon: 'edit', label: 'Edit', toggle: true, size: 48 })] })` |
| `actionPill` | `actions`: `[{ id, icon, label, onClick }]`. `label`. A small floating bar of worded actions; a press keeps the page's selection | `M3.actionPill({ actions: [{ id: 'all', icon: 'content_copy', label: 'Copy all', onClick }] })` |

### Selection

| Component | Options | Example |
|---|---|---|
| `filterChip` | `label`. `selected`. `disabled`. `size`: `'small'` (24px, the default) or `'medium'` (28px). `onChange(selected)`. `menu`: a function giving `M3.menu` rows; the chip then shows ▾ and a click opens them, the page setting `selected` | `M3.filterChip({ label: 'Errors', onChange: filter })` |
| `assistChip` | `label`. `icon`. `elevated`. `disabled`. `onClick` | `M3.assistChip({ label: 'Open file', icon: 'description' })` |
| `inputChip` | `label`. `icon`. `onRemove` (its ×) | `M3.inputChip({ label: 'api', icon: 'folder', onRemove })` |
| `textField` | `label` (shown above it and naming it). `value`. `placeholder`. `icon` (at its end). `rows` (more than 1 makes it a textarea). `grow`: one line that grows with its text up to six lines, then scrolls. `mono`. `maxlength`. `variant`: `'outlined'`, `'filled'` (a pill with its label inside, for dialogs; `el.append(x)` puts `x` at its end), `'inline'` (a bare one-line field for renaming in a row), `'heading'` (a page title you can edit) or `'compact'` (one 32 px row on surface-container-high, its label before the text, for side bars; `el.append(x)` puts `x` at its end). Never a search: that is `searchField`. `onInput(value)`. `el.input` is the input | `M3.textField({ label: 'Task name', icon: 'link' })` |
| `colourPicker` | The platform's colour picker as a 48 × 32 px swatch. `value` (a hex). `label` (the aria label). `onInput(hex)` while picking. `onChange(hex)` when picked | `M3.colourPicker({ label: 'Primary', value: '#80d5cf', onChange: save })` |
| `filePicker` | A hidden file input: `el.click()` opens the system's file dialog. `multiple` (true). `onPick(files)` with the files picked, a list of `File` | `M3.filePicker({ onPick: attach })` |
| `chipField` | `label` (the aria label). `value`. `chips`: elements (input chips) shown inside it before the text. `end`: an element at its end, such as an icon button. `onInput(value)`. An outlined many-line field, 32 px tall when empty, that grows with its text and never scrolls. `el.input` is the textarea; `el.setChips(list)` replaces the chips | `M3.chipField({ label: 'Goal', end: M3.iconButton({ icon: 'attach_file', label: 'Attach files' }) })` |
| `dropdown` | M3's exposed dropdown menu, in place of a `<select>`. `options` (required): a list of `[value, words]`, or `[value, words, icon]` to show an icon on the option's row and at the field's start while it is picked. `value` (none: the first option). `label` (the aria label, the menu's label, and inside the `'filled'` field). `variant`: `'compact'` (32 px, for a form), `'pill'` (28 px outlined, at a settings row's end), `'outlined'` (beside an outlined text field) or `'filled'` (for dialogs). `icon` (at its start). `placeholder` (shown while the value is none of the options). `disabled`. `onChange(value)` on a pick. A click, ↓, ↑, Enter or Space opens a menu below it (above near the window's foot), the value's row in primary with a check; ↑ ↓ move, a letter jumps, Enter picks, Escape closes. `el.value` reads and sets it, and a pick also sends `input` and `change`, so a form reads it as a select | `M3.dropdown({ label: 'Model', options: [['opus', 'Opus'], ['sonnet', 'Sonnet']], value: 'sonnet', onChange: setModel })` |
| `statusChip` | `role` (one of the five status roles). `label`. `icon`. `onClick` | `M3.statusChip({ role: 'warn', label: '1 warning' })` |
| `switchControl` | `selected`. `disabled`. `label`. `onChange(selected)` | `M3.switchControl({ label: 'Wrap lines', onChange: wrap })` |
| `checkbox` | `checked`. `mixed`: in between (a dash, `aria-checked="mixed"`), for a partly ticked "Select all"; a click turns it on. `disabled`. `label`. `onChange(checked)`. `el.set({ checked, mixed })` | `M3.checkbox({ label: 'Include tests' })` |
| `radioList` | `options`: a list of words, one outlined row each with a radio dot. `selected`: an index (none: nothing picked). `label`: the group's aria label. `onChange(index)`; the picked row in primary on secondary-container. One Tab stop; the arrow keys move and pick (`onArrows`, vertical) | `M3.radioList({ label: 'Your answer', options: ['Yes', 'No'], onChange })` |
| `slider` | M3's slider with stops. `stops`: a list of `{ id, label }`, the labels under the track, the picked one in primary. `value` (an id; none: greyed, "None of these"). `label` (the aria label). `onChange(id)` on a drag, an arrow key or a click on a label. `el.input` is the range input (`data-value` is the id); `el.set(id)` moves it without `onChange`. The handle's gap shows `--slider-gap` (by default the dialog's surface) | `M3.slider({ label: 'Mode', stops: [{ id: 'hands', label: 'Babysit' }, { id: 'vibe', label: 'YOLO' }], value: 'hands', onChange })` |

### Navigation

| Component | Options | Example |
|---|---|---|
| `list` | `items`: a list of `{ id, label, title, icon, iconClass, depth, folder, expanded, trailing }` (`title` is the row's tooltip). `selected` (an id). `tree`: a folder has its arrow at the end and a quiet fill while open. The highlight starts at the row's indent and runs to the right edge. `roomy`: 40 px rows, for a short menu of pages. `label`. `onSelect(id, item, event)`, also when the selected row is picked again. `onToggle(id, open)`. `multi`: Ctrl+click adds or drops a row and, when nothing was picked before, calls `onSelect` with the click; Shift+click picks a range, Ctrl+A picks all, Esc clears; a picked row shows a check. `onPick(ids, el)` after each change, and `[]` once when built. `onOpen(ids)`: Enter with two or more picked. `el.select(id)` selects a row; `el.picked()` gives the picked ids | `M3.list({ items: files, selected: 'app', tree: true, onSelect: open })` |
| `rail` | `items`: a list of `{ id, icon, label, badge }` (`label` is the tooltip). `active`. `labels`: `true` shows `label` under each icon. `onChange(id)`. `el.setActive(id)`, `null` for none | `M3.rail({ items: views, active: 'files', onChange: show })` |
| `tabs` | `items`: a list of `{ id, label, icon, badge }`. `active`. `onChange(id)`. `el.setActive(id)` | `M3.tabs({ items: [{ id: 't', label: 'Terminal' }], active: 't' })` |
| `editorTab` | `label`. `icon` (a Material Symbol) or `chip`: `{ text, role }`, a short text chip such as `'TS'` in a status role. `active`. `onSelect`. `onHide`: the × (tooltip "Hide (keeps running)", or the Delete key) takes the tab out of the strip and moves focus to the next tab; what runs in it keeps running. `onClose`: takes the × over instead; the tab stays and the page redraws its strip. `closeLabel`, `closeIcon` (`'circle'` for edits not saved, `'keep'` for a pinned tab) and `closeShows: 'always'`. `onKeep`: a temporary tab; a `swap_horiz` button before the × (tooltip "Temporary: keep this tab") runs it, and the page redraws the tab kept, without it. `note`: grey words after the label. Parts carry `data-part`: `label`, `note`, `close`. `el.setActive(on)` | `M3.editorTab({ label: 'Build', icon: 'terminal', active: true, onHide })` |
| `indexList` | `groups`: a list of `{ id, label, items: [{ id, title, text }] }`. `selected` (an id; none: nothing picked). `label`. `onSelect(id)` on a click, Enter or Space; Up and Down move between rows. A listbox of two-line rows (the title, then `text` on one line) under small group headings. Each group is `[data-group-id]`, each row `[data-id]` | `M3.indexList({ label: 'Words', groups: [{ id: 'C', label: 'C', items }], onSelect })` |
| `jumpStrip` | `items`: a list of `{ id, label, enabled }`, one small button each, top to bottom; one not enabled is dimmed and takes no click. `label` (`'Jump to'`). `onJump(id)`. A strip beside a long grouped list, such as the letters A to Z | `M3.jumpStrip({ label: 'Jump to letter', items: letters, onJump })` |
| `chatChip` | `open`. `onToggle(open)`: a click opens the chat; the ×, shown only while open, closes it | `M3.chatChip({ onToggle: showChat })` |

### Surfaces

| Component | Options | Example |
|---|---|---|
| `header` | `title`. `size`: `'small'`, `'medium'`, `'large'` or `'headline'` (the emphasized styles). `actions`: a list of elements. `level` (h1 to h6) | `M3.header({ title: 'Explorer', actions: [refreshButton] })` |
| `brandTitle` | `title`. `src`: the icon's url from the page (by default `components/brand/icon-original.png`, the app's original square icon). `onClick(button)`: makes it a button with an arrow, for a menu | `M3.brandTitle({ title: 'ai_sloth' })` |
| `card` | `variant`: `'elevated'`, `'filled'`, `'filled-high'` (one tone lower, so neutral pills show), `'filled-low'` (two tones lower, so a filled card inside it shows) or `'outlined'`. `title`. `body`. `actions`. `children`. `selected` (a primary ring). `onClick` (makes it interactive, and it rises one level on hover) | `M3.card({ variant: 'elevated', title: 'Release', body: '2 of 6 done' })` |
| `foldCard` | `variant` as `card`. `icon`: a name or an icon element. `title`. `count`: the one line shown after the title while folded. `badges`: elements after the title. `action`: an element at the header's end. `children`. `open` (true). `onFold(open)`. A card whose header starts with an arrow that folds it to its header, turning on a spring; `el.setOpen(on)` does it too | `M3.foldCard({ icon: 'gavel', title: 'Decisions', count: '3', children })` |
| `floatingCard` | `icon`. `title`. `body`. `actions` | `M3.floatingCard({ title: 'Suggested', body, actions: [apply, dismiss] })` |
| `popover` | `(panel, anchor, { onClose, side, align, box, keep })`: springs `panel` open `'below'` or `'above'` `anchor` (or the rect `box`), lined up with its `'start'`, `'center'` or `'end'`, inside the window (on the other side when that has more room). Escape, a click outside, focus leaving it or a scroll that moves the anchor closes it; a click on its own anchor closes it too; `keep(el)` names elements that count as inside. Returns `close()` | `const close = M3.popover(panel, button)` |
| `menu` | `choices`: a list to pick from, so past five items it shows a search and five rows at a time (`dropdown` always does); leave it out for actions. `items`: a list of `{ label, icon, detail, shortcut, selected, value, disabled, onClick }` (`detail`: quiet words at the row's end, cut before the label is), `{ label, icon, items }` (a submenu, opened beside its row on hover, click or ArrowRight; ArrowLeft closes it), `{ heading }` (a quiet name above the rows after it) or `'divider'`. A row given `selected` (true or false) is a radio row, the selected one in primary with a check at its end; `value` is its `data-value`. `label`. `header`: an element shown above the rows, a divider under it (the profile's avatar and name). `onClose`. `el.open(anchor, { box })` springs it open under the anchor, or at the rect `box` (a right-click's point), the keyboard on the selected row (else the first); ↑ ↓ move and a letter jumps to the next row starting with it | `M3.menu({ items }).open(button)` |
| `dialog` | `icon` (24 px, left of the headline on one row; `dialogHeader({ icon, headline })` is that row alone, for a form dialog). `headline`. `label`: its name for a screen reader, the headline by default. `body`. `actions`. `fit`: as wide as what it holds, up to the window, for a picture. `onClose`. `el.openDialog()` and `el.closeDialog()`. `el.panel` is the dialog box alone. `DIALOG_PANEL` is that box's classes, for a dialog the page keeps in its own overlay (a form) | `const d = M3.dialog({ headline: 'Delete?', actions }); d.openDialog()` |
| `tooltip` | `(target, text, { side })`: adds a plain tooltip to `target` on hover and focus, below it or (`side: 'right'`) beside it; it goes when `target` leaves the page. `hideTooltip()` hides the one shown (the window calls it on a tab change). `tooltipEl(text)` is the bubble alone | `M3.tooltip(button, 'Refresh')` |
| `divider` | `vertical`. `inset` | `M3.divider({ inset: true })` |
| `avatar` | `initials`. `shape`: `'cookie9'` (the user's, by default), `'sunny'`, `'arch'` or `'circle'` (an agent's, by default). `size`: 24, 32 or 40. `agent`: a teal circle instead of the user's lime cookie. `label`. `onClick`: makes it a button, its label the tooltip | `M3.avatar({ initials: 'AS' })` |
| `shape` | `(name, cls)`: a MaterialShape that fills its box, coloured by the text colour | `h('span', { class: 'relative size-7 text-primary-container' }, M3.shape('sunny'))` |
| `elevation` | `level`: 0 to 5. A sample surface | `M3.elevation({ level: 3 })` |

### ai_sloth's parts (`workflow.js`)

`M3.ago(ms)` is a time in a few characters: now, 5m, 2h, Yesterday, 3 Dec.

| Component | Options | Example |
|---|---|---|
| `taskRow` | One row of the Tasks list. `title` (up to two lines). `path`: shown under it when the task has no title of its own, on one line cut in the middle (the last folder stays), the whole path in the tooltip. `about`: a supporting line, such as its number of chats. `at`: when it last changed. `waiting`, `running`, `archived`: a hand, a running mark, an Archived pill. `oneTime`: a dashed outline and a timer icon, for a one-time session; `daysLeft`: the days until it is deleted. `selected`: on the primary container. `onClick` | `M3.taskRow({ title: 'Brief posting retry', about: '2 chats', running: true })` |
| `statusBar` | In this order, each shown only when given: `folder` (a short path, cut so its last folder stays; `folderPath` is the whole one, in the tooltip), `branch`, or `more` (how many branches, for several repositories), `pulls` (a list of `{ number, title, state, url }`: one shows `#<n>` and its state, several show their count; `M3.pullWords(p)` is one in words), then on the right `session` and `week` (limits used, in %), `errors` and `blocking` (review comments that block; both counts, shown only when 1 or more), `terminal` (`{ show, hide, open }`: the Terminal icon's two tooltips and whether it is open; its `setOpen(open)` changes that). `onClick(name)`: the item's name, such as `'branch'` | `M3.statusBar({ folder: 'ai_sloth', branch: 'main', errors: 0, onClick: go })` |
| `searchField` (`search.js`) | M3's search bar, for every search and find box: a 40 px pill on surface-container-high. Its icon and outline take the area's primary colour when focused; a Clear (×) shows while it holds text. `placeholder`. `label` (the aria label; the placeholder by default). `value`. `small`: 32 px, for menus. `floating`: raised, for a bar over a page. `icon`: another icon, for a field that belongs to a search. `mono`. `toggles`: adds Match case, Whole word and Regular expression (Alt+C, Alt+W, Alt+R); `matchCase`, `wholeWord`, `regex`: their starting states. `onChange({ text, matchCase, wholeWord, regex })` on typing, Clear or a toggle. `onStep(by)`: adds the count and the two arrows, and Enter and Shift+Enter. `onSelection()`: adds Find in selection (Alt+L). `onClose(escaped)`: adds Close and Esc. `replace: { onReplace(all), onOpen(on), one, allLabel }`: adds the Replace button and the second bar; `one: false` leaves only the button for all. In a narrow place the buttons move under the text. `el.input`, `el.replacing` (the second input), `el.found(at, n)` paints the count, `el.busyWhile(promise)` shows the loader in place of the icon, `el.set({ text, matchCase, … })`, `el.canReplace(on)`, `el.openReplace(on)` | `M3.searchField({ placeholder: 'Search tasks', onChange: find })` |
| `ruleRow` | `rule`: the rule in the user's words. `language`: shown as a chip. `maps`: the linter rule it maps to, in code type | `M3.ruleRow({ rule: 'No console.log', language: 'TypeScript', maps: 'eslint no-console' })` |
| `ruleProposalCard` | `rule`, `language` and `maps`, as for `ruleRow`. `onApprove()`. `onReject()` | `M3.ruleProposalCard({ rule, language, maps, onApprove, onReject })` |
| `infoComment` | `author` (`'Reviewer'`). `icon` (`'info'`). `text`. `line`. `onDelete()`, its only action | `M3.infoComment({ text: 'Magic number 250.', line: 53, onDelete })` |
| `segmentedList` | `label`. `items`: a list of `{ icon, title, text, badge, id, onClick }`, the icon a name or an element, the badge an element at the row's end; a row with `onClick` is a button, and `id` is its `data-id`. M3 Expressive's segmented list: rows of 56 px or more, 2 px apart, large corners outside and 4 px inside, a 20 px icon, the name and a supporting line under it | `M3.segmentedList({ label: 'What comes over', items: [{ icon: 'dns', title: 'issues', text: 'connects to …' }] })` |
| `dockCard` | `kind`: the small label (`'Approval'`, `'Question'`). `title`: a string or element. `meta`: the words right of the title. `body`: an element or text. `actions`: buttons under the body. `folded`: starts folded (body hidden). `onFold(folded)`. The chevron folds and unfolds it, turning on a spring; `el.setFolded(on)` does it too. The card docked over the composer | `M3.dockCard({ kind: 'Approval', title: 'Case, plan and diff', meta: 'Build · 1 of 1', body, actions })` |
| `liveIsland` | `onClick`. The chat's live status label (`components/island.js`): a 40 px pill over the messages, always in the same grey; only its icon takes a colour. A click opens Progress; `onClick(kind)` gets the event it shows, if any. `el.set({ word, working, waiting, needsYou, since, more, unseen })`: a changing shape while `working`, a flipping hourglass and `since` while `waiting`, a blinking dot for `needsYou`; `more`: how many run in the background; `unseen`: a red dot. `el.tell([{ kind, text, count, words, icon }])` opens it for 6 seconds for each: `'started'`, `'done'`, `'checked'`, `'decided'`, `'parked'`, `'began'`, `'finished'` or `'failed'`; `el.hush()` drops them | `el.set({ word: 'Waiting for Window tests', waiting: true, since: '12:04' })` |
| `movingIcon` | `icon`. `size` (28). `still`. An icon on a tonal shape that changes as it turns, for something still running: `hourglass_top` flips, `science` tilts, `terminal` blinks, `smart_toy` nods. `still`: a circle, and the icon pops in once (`error` shakes). No movement under reduced motion | `M3.movingIcon({ icon: 'science' })` |
| `openRow` | `title`, `cls`, `more` (attributes), `onClick`, then its parts. A line of a card that opens something | `M3.openRow({ title: 'Open its output', onClick }, icon, name)` |
| `messageList` | `items`: a list of `{ role, icon, text, time, onClick, onClose }` (a status role and its circle; the × shows on hover). `more` (4): rows shown before an "N more" button that shows the rest. `onClear()`: the Clear all button. The panel above the status bar; place it with `popover` | `M3.popover(M3.messageList({ items, onClear }), bell, { side: 'above', align: 'end' })` |
| `sessionMark` | `status`: `'response'`, `'question'`, `'permission'`, `'plan'`, `'card'`, `'working'`, `'background'`, `'review'`, `'stopped'`, `'failed'`, `'done'`, `'unknown'` or `'ready'`. `more`: words added to its tooltip. A session's one icon in a row | `M3.sessionMark({ status: 'question' })` |
| `unreadDot` | A row's red dot, blinking until the row is opened. A read row has none | `M3.unreadDot()` |
| `wavyProgress` / `waveWhile` | `label`, `cls` (width and colour, `'w-16 text-primary'`). M3 Expressive's wavy progress line, flat and still under reduced motion; `waveWhile(el, promise)` runs it along `el`'s foot until the promise ends | `M3.waveWhile(push, gitDo(...))` |
| `linearProgress` | `value`, `max` (1), `label`. M3's linear progress line for a known amount: the done part in primary, the rest in secondary-container, ending in M3's stop dot | `M3.linearProgress({ value: 1, max: 3, label: 'Goal checks done' })` |
| `progressCircle` | `size` (24). `label`. M3's circular progress indicator: an arc in the primary that turns. Only for real progress; anything else that waits uses `loadingIndicator` | `M3.progressCircle({ label: 'Checking' })` |
| `loadingIndicator` | `size` (48). `contained` (on a primary-container circle). `label`. M3 Expressive's loading indicator: a shape that morphs through seven soft shapes as it turns; still when the system asks for less motion | `M3.loadingIndicator({ label: 'Reading the file' })` |
| `loadingBlock` / `loadingOver` / `busyWhile` | The indicator above a line of words; over a page after 50 ms while a promise runs, or at once with a line of words when given a label; in place of a button's icon while a promise runs | `M3.loadingOver(body, read(), 'Reading the file…')` |
| `connectedGroup` | `options`: `[{ id, label }]`. `selected` (an id). `label`. `onChange(id)`. M3 Expressive connected halves, extra small: 32 px tonal buttons 2 px apart, all the same shape (round outside, 8 px inside); the pick takes the main colour with a check before its label; arrows move it | `M3.connectedGroup({ label: 'Where', selected: 'all', options: [{ id: 'all', label: 'Every task' }, { id: 'task', label: 'This task only' }], onChange })` |

### Building blocks (`blocks.js`, `blockparts.js`, `pages.js`)

| Component | Options | Example |
|---|---|---|
| `codeBlock` | `text` (required). `language`: named in the top row ("Code" without one) and coloured by `M3.colourCode`. `marked`: numbers of the lines to look at. `role`: a status role for those lines. `numbers` (on): line numbers, never selected or copied. `short`: over 24 lines it is cut, with Show all. `actions`: more buttons, `[{ icon, label, onClick(text, box) }]`. `onCopy(text)`: adds a copy button. Long lines wrap. The one code card: a message, a doc and a block all use it | `M3.codeBlock({ text: 'a: 1\nb: null', marked: [2], role: 'fail' })` |
| `cutShort` | `(el, { label, height })`. Cuts `el` at `height` (`max-h-60`) and returns the "Show all" button that opens it | `[text, M3.cutShort(text)]` |
| `progressLine` | `label`, `value`, `of` (100, shown as %). A linear progress line with its words | `M3.progressLine({ label: 'Moving the rows', value: 1240, of: 1900 })` |
| `choiceField` | `label`, `options`. `many`: checkboxes, otherwise radio buttons. `picked`: only for settings, what is on today. `onPick(names)`: the picked ones after a change. `el.input.value`: the picked ones, or `none` | `M3.choiceField({ label: 'Tell me when', options: ['A run fails', 'A run is done'], many: true })` |
| `pages` | `pages`: elements shown one at a time, with arrows, dots and "2 of 3". The tallest page sets the height. A page's `show()` turns to it | `M3.pages({ pages: [first, second] })` |
| `answerPages` | Pages that each get an answer, sent together. `pages`: `[{ el, title, asks }]`, `asks` false for a page without a question. `answerOn(index)`: that page's `{ label, text }`. `declines(label)`: an answer that says no, shown without the green. `note`: the line under the list. `draft`: an object that keeps the open page. `onSend()`. Numbered dots show what is answered; "See all answers" opens the list, whose Send works once every page has its answer. `el.answered(index)` goes on to the next open page, `el.paint()` shows new answers, `el.lock()` takes Send away. `blocks` uses it by itself | `M3.answerPages({ pages, answerOn, onSend: send })` |
| `blocks` | `tree` (required): a list of blocks, as the "Building blocks" part of `skill/roles/writing.md` lists them; `skill/scripts/message_blocks.py` checks a tree before it gets here, and one with an unknown block throws. `words(text)`: the nodes for a piece of text, such as its inline markdown (the plain text by default). `picture(block)`: the element for an image block. `chart(picture)`: the element for a chart block (its summary by default). `copy(text)`: copies a code block (no copy button without it). `onAnswer(answers)`: `[{ picked, text }]`, the button pressed and what the text boxes and choices hold; may return a promise. With buttons on more than one page of a `pages` it holds one for each such page, sent together. `draft`: an object that keeps what was picked and typed, for a redraw. `declines`, `note`: as in `answerPages`. `el.settle(answers)`: the answers are in, as texts ("Fix it — in French as well"), one for each page: the text boxes go, no button takes a press, and the picked ones show a check | `M3.blocks({ tree: [{ type: 'row', items: [{ type: 'mark', text: '1' }, 'You press Connect.'] }], onAnswer: send })` |

### Shared helpers (`core.js`)

| Helper | What it does |
|---|---|
| `h(tag, props, ...kids)` | Builds an element. `class`, `text`, `style` and `on*` are treated specially, and every other prop is an attribute |
| `icon(name, { size, filled, cls })` | A Material Symbols Rounded glyph, at 12, 14, 16, 18, 20 or 24 px |
| `STATUS_ROLES` | The five status roles, each `{ box, tint, glyph }`: container and text classes, the icon's tint and its default icon |
| `animate(el, keyframes, spring, per)` | Animates CSS properties on an M3 spring (`'spatial-fast'`, `'effects-default'` and so on). `per` gives a property its own spring |
| `cornerRadius(el)` | The radius the corners show, a full pill counting as half its height |
| `morphCorners(el, change, also)` | Runs `change()`, which swaps corner classes, and springs the corners from the old radius to the new one |
| `pressMorph(el, px)` | The Expressive press. Corners go to `px` while held and spring back |
| `onPress(el, act)` | Runs `act` when the mouse goes down, not when it is let go; the keyboard and touch act as a click. For picking a place, never for deleting or sending |
| `painted()` | A promise that ends once the next frame is on screen, for heavy work that must come after it |
| `enter(el)` | A new element rises 8 px and fades in |
| `motion` | `enter`, `pop`, `grow` and the rest, plus: `into(rect, el)` grows `el` out of a rect (a dialog into its new row, a + into its form); `keyIn(el)` springs a mark in turning; `foldAway(el)` folds `el` to nothing and removes it; `growFrom(from, el)` unclips `el` out of the element `from` (full screen out of its button: a full-screen element ignores transforms); `burst(el, tone)` sends 6 dots out of `el`, in `tone` (a background class, default the text colour); `turn(el, deg)` turns it a notch (60°); `reveal(from, change)` runs `change` as a circle spreading from `from`. Each is instant or skipped under reduced motion |
| `onArrows(el, items, choose, { vertical })` | Left and Right move focus along `items` inside `el`, wrapping round, and call `choose(item)`; with `vertical`, Up and Down do too |
| `arrowTarget(items, i, step, wrap)` | The item an arrow key moves to from index `i`, wrapping round (the default) or stopping at the ends |
| `still()` | True when the system asks for reduced motion |

## Theme names

- Colours: `surface`, `surface-container-lowest`, `surface-container-low`, `surface-container`, `surface-container-high`
  and `surface-container-highest`; `on-surface`, `on-surface-variant`, `outline`, `outline-variant`; `primary`,
  `secondary`, `tertiary` and `error`, each with its `on-`, `-container` and `on-...-container` forms; `inverse-surface`,
  `inverse-on-surface`, `inverse-primary`, `scrim`. The status roles are `neutral`, `fail`, `warn`, `success` and
  `info`, each as `X-container`, `on-X-container` and `X-icon`.
- Area colours: each area's key colour is a `--sec-*` token (Files, Search, Source Control, Context, Rules, Skills,
  Settings) or `--theme-task`. An element with `data-area="<area>"` takes the primary roles built from it (`primary`,
  `on-primary`, `primary-container`, `on-primary-container`), so its components need no change; the editor area sets it
  from the shown tab's kind (`AREAS` in `docs.js`). A dialog, menu, popover or tooltip takes the area it was opened
  from by itself (`wearArea`: the opener's nearest `data-area`, else the open side bar part), so no caller passes a
  colour. `task` and `user-primary` (the avatar's green) keep their own
  `on-`, `-container` and `on-...-container` forms; `[data-task-area]` and the profile card take them as primary.
- Elevation: `shadow-level-1` to `shadow-level-5`, and the tone of each level as `bg-level-0` to `bg-level-5`.
- Corners: `rounded-extra-small` (4), `small` (8), `medium` (12), `large` (16), `large-increased` (20),
  `extra-large` (28), `extra-large-increased` (32), `extra-extra-large` (48), and `rounded-full`.
- Type: `text-headline-small`, then `text-title-large`, `-medium` and `-small`, then `text-label-large`, `-medium` and
  `-small`. Each of those has an `-emphasized` form. Then `text-body-large`, `-medium` and `-small`, and `text-code`.
- Motion: `ease-spatial-fast` (350 ms), `ease-spatial-default` (500 ms), `ease-spatial-slow` (650 ms),
  `ease-effects-fast` (150 ms), `ease-effects-default` (200 ms), `ease-effects-slow` (300 ms). These are M3's web curves
  for its springs, so pair each one with its duration. The springs themselves are `--spring-spatial-fast` and its
  siblings.
- State layer: the `state-layer` class gives an element M3's overlay (8% on hover, 10% on focus and press, 16% while
  dragged) and the focus ring. `data-state="hover"`, `"focus"`, `"pressed"` or `"dragged"` shows a state without a
  pointer.
- Surfaces: every surface colour comes from `--surface-base`, the background with `--surface-chroma` (all of it when dark, 10% when light) of its
  hue left, so any part a section does not tint reads as neutral dark.
- Section colours: each part of the icon strip has a colour, `--sec-chat`, `--sec-code`, `--sec-search`, `--sec-scm`,
  `--sec-notes`, `--sec-rules`, `--sec-skills`, `--sec-settings` (`--sec-ink` is the text on a filled one). The map
  under them sets `--sec` from a rail id (`data-sec`, which `body` carries for the open part) or a tab kind
  (`data-tab-kind`). To add a section: one `--sec-<id>` colour and one map line. How strong it shows is a token:
  `--tint-bar` (title bar, side bar, status bar), `--tint-page` and `--tint-card` (the Settings page), `--tint-pick`
  (a picked row), `--tint-tab` (the shown tab), `--tint-icon` (a rail circle). Small parts (chips, badges, a branch
  name) change only their text or icon colour, never their background.
