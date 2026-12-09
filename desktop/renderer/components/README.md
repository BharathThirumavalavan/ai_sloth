# Material 3 Expressive components

The window's Material components. Each one is a plain function on `window.M3` that returns a DOM element, with its
hover, focus, pressed and disabled states and its motion already wired in. Pages build with them and never restyle them.

- Look: the M3 dark scheme of seed `#167D8D`, the corner scale, elevation levels 0 to 5, the type scale at desktop size
  and the five status roles. All of it is in `theme.css`, imported by `tw.src.css`, so every look is a Tailwind class
  such as `bg-primary-container`, `rounded-large`, `shadow-level-3`, `text-label-large` or `ease-spatial-fast`.
- Feel: corners, size and position move on M3's springs (`--spring-*` in `theme.css`, run by Motion). Colour and
  opacity fade on M3's effects curves. The press morph takes a pill to 8 px corners while held, then springs back.
  When the system asks for reduced motion, every change is instant.
- Fonts: Quicksand for the interface, JetBrains Mono for code. Icons are Material Symbols Rounded, by name (`'send'`).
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
  stays (it appears only after 200 ms, so fast work never flashes), `M3.busyWhile(button, promise)` on a refresh button.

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
<script src="components/workflow.js"></script>         <!-- last: built from the others -->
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
| `linkChip` | `kind`: `'path'`, `'comment'`, `'note'`, `'doc'`, `'msg'` (a chat message by id, such as `u12`), `'decision'`, `'activity'`, `'progress'` (task colour), `'secret'` (pink, name only, not clickable) or `'web'` (`label`, host shown dim; a commit address shows `commit` and its short hash). `ref`, for example `src/app.ts:42` or `118`. `onClick({ kind, ref })`. Carries `data-link`, the address or URL | `M3.linkChip({ kind: 'path', ref: 'src/app.ts:42', onClick: open })` |
| `activityLine` | `glyph`, `what` (text or nodes), `outcome` (coloured by `outcomeRole`: denied/rejected fail, changed info, else success), `time`, `link`, `onOpen` (makes it a button; none for plain text). `aria-current="true"` marks the one opened | `M3.activityLine({ glyph: 'assignment', what: 'Plan v2', outcome: 'Approved by you', time: '10:40', onOpen })` |
| `linkify` | `(text, onClick)`: returns the text split into strings and link chips | `M3.messageBubble({ content: M3.linkify(line, open) })` |
| `messageLink` | `(ref, onClick)`: the link chip to a chat message, such as `'u12'` for `msg:u12`; `linkify` finds `msg:` links too | `M3.messageLink('u12', goTo)` |
| `statusLine` | `author`. `time`. `text` (its references become link chips). `onLink({ kind, ref })`. A dim one-line progress update, not a bubble | `M3.statusLine({ author: 'builder/retry-tests', time: '10:44', text: 'Writing the 429 test (msg:u12)' })` |
| `taskMark` | `done`: a filled `check_box` when true, else `check_box_outline_blank`; named Done or Not done for screen readers. A chat message's `- [x]` / `- [ ]` line | `M3.taskMark({ done: true })` |
| `foldSection` | `title`. `body`: a list of elements. `open` (closed by default). An expandable section whose arrow turns when open. A chat message's `+++ Title` … `+++` | `M3.foldSection({ title: 'The raw log', body: [pre] })` |
| `inlineTable` | `columns`: a list of strings. `rows`: a list of rows, each a list of cells (a string or an element). `alignEnd`: the indexes of right-aligned columns, in equal-width digits | `M3.inlineTable({ columns: ['Check', 'Result'], rows: [['Lint', badge]] })` |
| `sourceRow` | `items`: a list, each a node or a list of nodes (link chips, or plain words). One row that starts with a small quiet "Sources" label, no bullets. A chat message's closing **Sources** list | `M3.sourceRow({ items: [chip, 'the test run at 15:10'] })` |
| `quoteStrip` | `text`. `onClear` (the × button) | `M3.quoteStrip({ text: 'Tests pass', onClear })` |
| `replyLink` | `label`: the link's words, after an icon. `tip`: the tooltip (the label by default). `glyph`: the icon (`reply` by default). `onClick`. One small primary line with no box, as wide as its words, at the top of a message that answers another, or between a question card and its message | `M3.replyLink({ label: 'is the tester idle?', tip: line, onClick: goTo })` |
| `chatInput` | `placeholder`. `quote`: text shown in a quote strip at the top. `sendIcon` (`'arrow_upward'`). `onSend(text, quote)`. Enter sends and Shift+Enter starts a new line. `el.input` is the textarea. `el.setQuote(text)` sets or (`null`) clears the quote | `M3.chatInput({ placeholder: 'Message', onSend: send })` |
| `statusBadge` | `role`: `'neutral'`, `'fail'`, `'warn'`, `'success'` or `'info'`. `label`. `icon` (`null` for none). `small` (18 px instead of 24 px) | `M3.statusBadge({ role: 'success', label: 'Tests passed' })` |
| `countBadge` | `count` (with none, a 6 px dot). `role`: `'fail'` (the default), `'error'` (M3's own error colours), `'tertiary'` (the deep orange of what waits for you), `'info'` or `'neutral'`. `label` | `M3.countBadge({ count: 3 })` |
| `snackbar` | none. `el.show(text, { action, onAction, ms })`: one line on the inverse surface at the window's bottom centre, gone after `ms` (3000); only the action takes clicks. `el.hide()` | `document.body.append(s = M3.snackbar()); s.show('Copied.')` |

### Buttons

| Component | Options | Example |
|---|---|---|
| `button` | `label`. `variant`: `'filled'`, `'tonal'`, `'elevated'`, `'outlined'`, `'text'`, `'quiet'` (a grey text button) or `'floating'` (a neutral pill over content). `icon`. `size`: 28, 32, 40 or 48. `disabled`. `onClick`. `type`. `el.setLabel(text)` renames it | `M3.button({ label: 'Run', variant: 'tonal', icon: 'play_arrow' })` |
| `iconButton` | `icon` (required). `label` (the aria label and tooltip). `variant`: `'standard'`, `'filled'`, `'tonal'`, `'outlined'` or `'quiet'` (a plain icon that turns tonal when selected). `toggle`. `selected`. `size`: 28, 32 or 48 (only in a button group). `disabled`. `onClick`. `el.set({ selected, icon, label, disabled })` moves the same button to a new state | `M3.iconButton({ icon: 'refresh', label: 'Refresh' })` |
| `fab` | `icon`, `label` (aria label and tooltip), `disabled`, `onClick`. M3's FAB: 56 px, the large corner, a surface colour so it is not highlighted at rest | `M3.fab({ icon: 'edit', label: 'Edit' })` |
| `editActions` | `id` (the buttons' `data-act`: `<id>-edit`, `-save`, `-more`), `label`, `editing`, `disabled`, `saveTitle`, `onEdit`, `onSave`, `menu` (`M3.menu` items, plain: a negative action is red only in its question), `question` (`{ text, answers: [{ id, icon, tone, title, onClick }] }`: its words above one joined pill of icon buttons). At rest the edit FAB; editing, a filled Save and a ⋮ whose menu opens upward; a question asks in the same spot | `M3.editActions({ id: 'note', label: 'Edit', editing, onEdit, onSave, menu })` |
| `buttonGroup` | `buttons`: 48 px icon buttons. `label`. M3 Expressive's connected group: one elevated pill, inner corners tighter, a selected toggle squarer | `M3.buttonGroup({ buttons: [M3.iconButton({ icon: 'edit', label: 'Edit', toggle: true, size: 48 })] })` |
| `actionPill` | `actions`: `[{ id, icon, label, onClick }]`. `label`. A small floating bar of worded actions; a press keeps the page's selection | `M3.actionPill({ actions: [{ id: 'all', icon: 'content_copy', label: 'Copy all', onClick }] })` |

### Selection

| Component | Options | Example |
|---|---|---|
| `filterChip` | `label`. `selected`. `disabled`. `size`: `'small'` (24px, the default) or `'medium'` (28px). `onChange(selected)` | `M3.filterChip({ label: 'Errors', onChange: filter })` |
| `assistChip` | `label`. `icon`. `elevated`. `disabled`. `onClick` | `M3.assistChip({ label: 'Open file', icon: 'description' })` |
| `inputChip` | `label`. `icon`. `onRemove` (its ×) | `M3.inputChip({ label: 'api', icon: 'folder', onRemove })` |
| `textField` | `label` (shown above it and naming it). `value`. `placeholder`. `icon` (at its end). `rows` (more than 1 makes it a textarea). `grow`: one line that grows with its text up to six lines, then scrolls. `mono`. `maxlength`. `variant`: `'outlined'` or `'filled'` (a pill with its label inside, for dialogs; `el.append(x)` puts `x` at its end). `onInput(value)`. `el.input` is the input | `M3.textField({ label: 'Task name', icon: 'link' })` |
| `dropdown` | M3's exposed dropdown menu, in place of a `<select>`. `options` (required): a list of `[value, words]`. `value` (none: the first option). `label` (the aria label, the menu's label, and inside the `'filled'` field). `variant`: `'compact'` (32 px, for a form), `'pill'` (28 px outlined, at a settings row's end), `'outlined'` (beside an outlined text field) or `'filled'` (for dialogs). `icon` (at its start). `placeholder` (shown while the value is none of the options). `disabled`. `onChange(value)` on a pick. A click, ↓, ↑, Enter or Space opens a menu below it (above near the window's foot), the value's row in primary with a check; ↑ ↓ move, a letter jumps, Enter picks, Escape closes. `el.value` reads and sets it, and a pick also sends `input` and `change`, so a form reads it as a select | `M3.dropdown({ label: 'Model', options: [['opus', 'Opus'], ['sonnet', 'Sonnet']], value: 'sonnet', onChange: setModel })` |
| `statusChip` | `role` (one of the five status roles). `label`. `icon`. `onClick` | `M3.statusChip({ role: 'warn', label: '1 warning' })` |
| `switchControl` | `selected`. `disabled`. `label`. `onChange(selected)` | `M3.switchControl({ label: 'Wrap lines', onChange: wrap })` |
| `checkbox` | `checked`. `mixed`: in between (a dash, `aria-checked="mixed"`), for a partly ticked "Select all"; a click turns it on. `disabled`. `label`. `onChange(checked)`. `el.set({ checked, mixed })` | `M3.checkbox({ label: 'Include tests' })` |
| `radioList` | `options`: a list of words, one outlined row each with a radio dot. `selected`: an index (none: nothing picked). `label`: the group's aria label. `onChange(index)`; the picked row in primary on secondary-container. One Tab stop; the arrow keys move and pick (`onArrows`, vertical) | `M3.radioList({ label: 'Your answer', options: ['Yes', 'No'], onChange })` |

### Navigation

| Component | Options | Example |
|---|---|---|
| `list` | `items`: a list of `{ id, label, title, icon, iconClass, depth, folder, expanded, trailing }` (`title` is the row's tooltip). `selected` (an id). `tree`. `label`. `onSelect(id, item)`, also when the selected row is picked again. `onToggle(id, open)`. `el.select(id)` selects a row | `M3.list({ items: files, selected: 'app', tree: true, onSelect: open })` |
| `rail` | `items`: a list of `{ id, icon, label, badge }`. `active`. `labels`. `onChange(id)`. `el.setActive(id)`, `null` for none | `M3.rail({ items: views, active: 'files', onChange: show })` |
| `tabs` | `items`: a list of `{ id, label, icon, badge }`. `active`. `onChange(id)`. `el.setActive(id)` | `M3.tabs({ items: [{ id: 't', label: 'Terminal' }], active: 't' })` |
| `editorTab` | `label`. `icon` (a Material Symbol) or `chip`: `{ text, role }`, a short text chip such as `'TS'` in a status role. `active`. `onSelect`. `onHide`: the × (tooltip "Hide (keeps running)", or the Delete key) takes the tab out of the strip and moves focus to the next tab; what runs in it keeps running. `onClose`: takes the × over instead; the tab stays and the page redraws its strip. `closeLabel`, `closeIcon` (`'circle'` for edits not saved, `'keep'` for a pinned tab) and `closeShows: 'always'`. `note`: grey words after the label. Parts carry `data-part`: `label`, `note`, `close`. `el.setActive(on)` | `M3.editorTab({ label: 'Builder', icon: 'terminal', active: true, onHide })` |
| `chatChip` | `open`. `onToggle(open)`: a click opens the chat; the ×, shown only while open, closes it | `M3.chatChip({ onToggle: showChat })` |

### Surfaces

| Component | Options | Example |
|---|---|---|
| `header` | `title`. `size`: `'small'`, `'medium'`, `'large'` or `'headline'` (the emphasized styles). `actions`: a list of elements. `level` (h1 to h6) | `M3.header({ title: 'Explorer', actions: [refreshButton] })` |
| `brandTitle` | `title`. `src`: the icon's url from the page (by default `components/brand/icon-original.png`, the app's original square icon) | `M3.brandTitle({ title: 'ai_sloth' })` |
| `card` | `variant`: `'elevated'`, `'filled'`, `'filled-high'` (one tone lower, so neutral pills show) or `'outlined'`. `title`. `body`. `actions`. `children`. `selected` (a primary ring). `onClick` (makes it interactive, and it rises one level on hover) | `M3.card({ variant: 'elevated', title: 'Release', body: '2 of 6 done' })` |
| `floatingCard` | `icon`. `title`. `body`. `actions` | `M3.floatingCard({ title: 'Sloth suggests', body, actions: [apply, dismiss] })` |
| `popover` | `(panel, anchor, { onClose, side, align, box, keep })`: springs `panel` open `'below'` or `'above'` `anchor` (or the rect `box`), lined up with its `'start'`, `'center'` or `'end'`, inside the window (on the other side when that has more room). Escape, a click outside, focus leaving it or a scroll that moves the anchor closes it; a click on its own anchor closes it too; `keep(el)` names elements that count as inside. Returns `close()` | `const close = M3.popover(panel, button)` |
| `menu` | `items`: a list of `{ label, icon, shortcut, selected, value, disabled, onClick }`, `{ label, icon, items }` (a submenu, opened beside its row on hover, click or ArrowRight; ArrowLeft closes it) or `'divider'`. A row given `selected` (true or false) is a radio row, the selected one in primary with a check at its end; `value` is its `data-value`. `label`. `header`: an element shown above the rows, a divider under it (the profile's avatar and name). `onClose`. `el.open(anchor, { box })` springs it open under the anchor, or at the rect `box` (a right-click's point), the keyboard on the selected row (else the first); ↑ ↓ move and a letter jumps to the next row starting with it | `M3.menu({ items }).open(button)` |
| `dialog` | `icon` (24 px, left of the headline on one row; `dialogHeader({ icon, headline })` is that row alone, for a form dialog). `headline`. `body`. `actions`. `onClose`. `el.openDialog()` and `el.closeDialog()`. `el.panel` is the dialog box alone. `DIALOG_PANEL` is that box's classes, for a dialog the page keeps in its own overlay (a form) | `const d = M3.dialog({ headline: 'Delete?', actions }); d.openDialog()` |
| `tooltip` | `(target, text, { side })`: adds a plain tooltip to `target` on hover and focus, below it or (`side: 'right'`) beside it; it goes when `target` leaves the page. `hideTooltip()` hides the one shown (the window calls it on a tab change). `tooltipEl(text)` is the bubble alone | `M3.tooltip(button, 'Refresh')` |
| `divider` | `vertical`. `inset` | `M3.divider({ inset: true })` |
| `avatar` | `initials`. `shape`: `'cookie9'` (the user's, by default), `'sunny'`, `'arch'` or `'circle'` (an agent's, by default). `size`: 24, 32 or 40. `agent`: a teal circle instead of the user's lime cookie. `label`. `onClick`: makes it a button, its label the tooltip | `M3.avatar({ initials: 'AS' })` |
| `shape` | `(name, cls)`: a MaterialShape that fills its box, coloured by the text colour | `h('span', { class: 'relative size-7 text-primary-container' }, M3.shape('sunny'))` |
| `elevation` | `level`: 0 to 5. A sample surface | `M3.elevation({ level: 3 })` |

### ai_sloth's parts (`workflow.js`)

| Component | Options | Example |
|---|---|---|
| `stageList` | `stages`: a list of `{ name, you, agent, title }`, where `you` and `agent` say who has signed it off (a text is the mark's tooltip) and `title` is the row's tooltip. `current`: the index of the current stage. `backReason`: a line under the current stage saying why the work came back. `onSelect(i)`: the stages reached so far become buttons (`data-step` is their index) | `M3.stageList({ stages, current: 2, backReason: 'Back from Testing: 503 not retried' })` |
| `agentRow` | `name`. `doing` (with none, the status shows). `status`: `'working'` (green dot with a blinking glow), `'idle'` (hollow ring) or `'closed'` (red dot). `children`: the background agents it started, rows of the progress board `{ agent, working_on, progress, from_message }`, one indented line each. `onClick`. `tools`: `{ icon, label, onClick }` icon buttons after the row. `onDetail()` adds a More detail button. `onLink({ kind, ref })` for the `msg:` link | `M3.agentRow({ name: 'Builder', doing: 'Add retry loop', status: 'working', onClick })` |
| `agentsChip` | `agents`: a list of `{ name, doing, status, children, tools }`; a tool's click closes the popup too. `size`: as a button's. `onSelect(agent)`. `onDetail(agent)`. `onLink({ kind, ref })`. A click opens the popup of agent rows, lined up with the button's right edge; a scroll or Escape closes it. `el.open()` and `el.close()` do it too | `M3.agentsChip({ agents: team, onSelect: show })` |
| `stageCard` | `stages` and `current`, as for `stageList`. `meta`: the words right of the strip (else "Stage n of m"). `badge`, `note`, `history`, `lead`: the words by and under the title. `plan`: a waiting plan's changes, `{ title, files, detail, why, also }`, each folding open, a file chip calling `onFile(path)`. `work`: an agreed plan's changes, `{ title, state: 'done' \| 'now' \| 'next', label, latest, who, why }`, with a dash each under the title. Neither: `needs`, a list of `{ label, done }`. `onApprove()`. `onSendBack(reason)`: Send back opens a reason box, and sending it calls this | `M3.stageCard({ stages, current: 2, needs, onApprove, onSendBack })` |
| `planList` | `rows`, as `stageCard`'s `plan`, and `onFile` | `M3.planList({ rows, onFile })` |
| `taskCard` | `id`. `title` (shown whole, wrapped at word ends). `path`: shown in its place when there is no title, on one line cut in the middle (the last folder stays), the whole path in the tooltip. `agents`: a list of initials, shown as agent avatars. `status`: `{ role, label }`, a status pill. `step`: the step name, a chip; `stepOf`: beside it, as 'Step 2 of 6'. `current`: a dot and a primary ring. `onClick` | `M3.taskCard({ id: 'PLA-2216', title: 'Brief posting retry', agents: ['B', 'T'], status: { role: 'info', label: 'Working' } })` |
| `boardColumn` | `title`. `cards`: a list of task cards; their count shows beside the title | `M3.boardColumn({ title: 'Plan', cards: [card] })` |
| `statusBar` | In this order, each shown only when given: `mode` (`'HANDS-ON'`), `folder`, `step`, `branch`, `board` (the board chip's label), `session` and `week` (limits used, in %), `errors` (a count, shown only when 1 or more). `onClick(name)`: the item's name, such as `'branch'` | `M3.statusBar({ mode: 'HANDS-ON', branch: 'main', errors: 0, onClick: go })` |
| `searchField` | `placeholder`. `value`. `matchCase`, `wholeWord`, `regex`: the toggles' starting states. `onChange({ text, matchCase, wholeWord, regex })` on typing or a toggle. `el.input` is the input | `M3.searchField({ wholeWord: true, onChange: find })` |
| `approvalCard` | `title` (`'Approve plan'`). `steps`: a list of strings, each with a tick and a cross; a second click undoes a pick. `actions`: more buttons, before Send. `onSend(decisions)`: one per step, `true`, `false` or `null` | `M3.approvalCard({ steps: plan, onSend: reply })` |
| `deviationCard` | `title` (`'Deviation'`). `findings`: a list of `{ kind, what, file }`, shown as a table. `details`: a list of elements shown under it. `paused` (the default) shows the Paused pill. `onAccept()`. `onReject()` | `M3.deviationCard({ findings, onAccept, onReject })` |
| `ruleRow` | `rule`: the rule in the user's words. `language`: shown as a chip. `maps`: the linter rule it maps to, in code type | `M3.ruleRow({ rule: 'No console.log', language: 'TypeScript', maps: 'eslint no-console' })` |
| `ruleProposalCard` | `rule`, `language` and `maps`, as for `ruleRow`. `onApprove()`. `onReject()` | `M3.ruleProposalCard({ rule, language, maps, onApprove, onReject })` |
| `reviewComment` | `author` (`'Code review'`). `icon`. `severity` (`'Blocking'`). `text`. `line`. `assignees`: names for the picker. `onAction({ action, comment, assignee })`: Assign, Resolve and Close open a composer (the choice, "How to fix (optional)", the assignee for Assign) whose button sends `'assign'`, `'resolve'` or `'close'` with the typed `comment`; Cancel and Reply send `'cancel'` and `'reply'` at once | `M3.reviewComment({ text, line: 44, assignees: ['Builder'], onAction })` |
| `infoComment` | `author` (`'Reviewer'`). `icon` (`'info'`). `text`. `line`. `onDelete()`, its only action | `M3.infoComment({ text: 'Magic number 250.', line: 53, onDelete })` |
| `dockCard` | `kind`: the small label (`'Approval'`, `'Question'`). `title`: a string or element. `meta`: the words right of the title. `body`: an element or text. `actions`: buttons under the body. `folded`: starts folded (body hidden). `onFold(folded)`. The chevron folds and unfolds it, turning on a spring; `el.setFolded(on)` does it too. The card docked over the composer | `M3.dockCard({ kind: 'Approval', title: 'Case, plan and diff', meta: 'Breeze · 1 of 1', body, actions })` |
| `stepRow` | `name`. `state`: `'done'` (check), `'now'` (terminal, primary tint) or `'off'` (dashed circle with `n`). `status`: the small words at its end (by default done, running, not started; by the app). `onOpen()`: a done or running row becomes a button with an open icon on hover. `app`: a step the app does itself (cloud icon, no terminal, never opens). `n`: the number shown while off | `M3.stepRow({ name: 'Implement', state: 'now', onOpen })` |
| `stepRail` | `steps`: a list of `stepRow` options; numbered from 1 and joined by a line, green between done steps | `M3.stepRail({ steps: [{ name: 'Plan', state: 'done', onOpen }, { name: 'Implement', state: 'now', onOpen }] })` |
| `decisionRow` | `name`. `tag`: a small pill, `tagRole` its status role (`'success'`). `meta`: a dim line under it. `now`: the step working now (primary tint, progress icon; else a green check). `onOpen()` makes it a button | `M3.decisionRow({ name: 'Plan', tag: 'approved', meta: 'You · 10:40' })` |
| `segmentBar` | `total`: one segment per step. `done`: how many are filled. `now`: the running step's index, striped (none: no step running). `label`: after "Step n of m · " | `M3.segmentBar({ total: 6, done: 2, now: 2, label: 'Implement' })` |
| `messageList` | `items`: a list of `{ role, icon, text, time, onClick, onClose }` (a status role and its circle; the × shows on hover). `more` (4): rows shown before an "N more" button that shows the rest. `onClear()`: the Clear all button. The panel above the status bar; place it with `popover` | `M3.popover(M3.messageList({ items, onClear }), bell, { side: 'above', align: 'end' })` |
| `progressCircle` | `size` (24). `label`. M3's circular progress indicator: an arc in the primary that turns. Only for real progress; anything else that waits uses `loadingIndicator` | `M3.progressCircle({ label: 'Checking' })` |
| `loadingIndicator` | `size` (48). `contained` (on a primary-container circle). `label`. M3 Expressive's loading indicator: a shape that morphs through seven soft shapes as it turns; still when the system asks for less motion | `M3.loadingIndicator({ label: 'Reading the file' })` |
| `loadingBlock` / `loadingOver` / `busyWhile` | The indicator above a line of words; over a page after 200 ms while a promise runs; in place of a button's icon while a promise runs | `M3.loadingOver(body, read())` |
| `connectedGroup` | `options`: `[{ id, label }]`. `selected` (an id). `label`. `onChange(id)`. M3 Expressive connected halves, extra small: 32 px grey buttons 2 px apart, all the same shape (round outside, 8 px inside); the pick turns soft teal with a check before its label; arrows move it | `M3.connectedGroup({ label: 'Where', selected: 'all', options: [{ id: 'all', label: 'Every task' }, { id: 'task', label: 'This task only' }], onChange })` |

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
| `enter(el)` | A new element rises 8 px and fades in |
| `onArrows(el, items, choose, { vertical })` | Left and Right move focus along `items` inside `el`, wrapping round, and call `choose(item)`; with `vertical`, Up and Down do too |
| `arrowTarget(items, i, step, wrap)` | The item an arrow key moves to from index `i`, wrapping round (the default) or stopping at the ends |
| `still()` | True when the system asks for reduced motion |

## Theme names

- Colours: `surface`, `surface-container-lowest`, `surface-container-low`, `surface-container`, `surface-container-high`
  and `surface-container-highest`; `on-surface`, `on-surface-variant`, `outline`, `outline-variant`; `primary`,
  `secondary`, `tertiary` and `error`, each with its `on-`, `-container` and `on-...-container` forms; `inverse-surface`,
  `inverse-on-surface`, `inverse-primary`, `scrim`. The status roles are `neutral`, `fail`, `warn`, `success` and
  `info`, each as `X-container`, `on-X-container` and `X-icon`.
- Area colours: each area's key colour is a `--sec-*` token (Files, Search, Source Control, Notes, Rules, Skills,
  Settings) or `--theme-task`. An element with `data-area="<area>"` takes the primary roles built from it (`primary`,
  `on-primary`, `primary-container`, `on-primary-container`), so its components need no change; the editor area sets it
  from the shown tab's kind (`AREAS` in `docs.js`). `task` and `user-primary` (the avatar's green) keep their own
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
- Surfaces: every surface colour comes from `--surface-base`, the background with only `--surface-chroma` (10%) of its
  hue left, so any part a section does not tint reads as neutral dark.
- Section colours: each part of the icon strip has a colour, `--sec-chat`, `--sec-code`, `--sec-search`, `--sec-scm`,
  `--sec-notes`, `--sec-rules`, `--sec-skills`, `--sec-settings` (`--sec-ink` is the text on a filled one). The map
  under them sets `--sec` from a rail id (`data-sec`, which `body` carries for the open part) or a tab kind
  (`data-tab-kind`). To add a section: one `--sec-<id>` colour and one map line. How strong it shows is a token:
  `--tint-bar` (title bar, side bar, status bar), `--tint-page` and `--tint-card` (the Settings page), `--tint-pick`
  (a picked row), `--tint-tab` (the shown tab), `--tint-icon` (a rail circle). Small parts (chips, badges, a branch
  name) change only their text or icon colour, never their background.
