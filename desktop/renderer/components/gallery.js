(function (M3) {
  const { h } = M3;
  const main = document.getElementById('gallery');
  const STATES = ['enabled', 'hover', 'focus', 'pressed', 'disabled'];

  const section = (name, title, ...rows) => main.append(h('section', { id: `sec-${name}`, 'data-component': name, class: 'flex flex-col gap-3' },
    h('h2', { class: 'text-title-medium-emphasized text-on-surface', text: title }), ...rows));
  const row = (...kids) => h('div', { class: 'flex flex-wrap items-center gap-4' }, ...kids);
  const cell = (caption, el) => h('div', { class: 'flex flex-col items-center gap-1.5' }, el,
    h('span', { class: 'text-label-small text-on-surface-variant', text: caption }));
  const inState = (el, st) => { el.dataset.state = st; return el; };
  const withClass = (el, ...classes) => { el.classList.add(...classes); return el; };
  const FOCUS_RING = ['outline-2', 'outline-offset-2', 'outline-primary'];
  const ROLES = ['neutral', 'fail', 'warn', 'success', 'info'];
  const states = (make, pressedRadius = 8) => row(...STATES.map((s) => {
    const el = make(s === 'disabled');
    if (s !== 'enabled' && s !== 'disabled') el.dataset.state = s;
    if (s === 'pressed' && pressedRadius != null) el.style.borderRadius = `${pressedRadius}px`;
    return cell(s, el);
  }));

  const open = (x) => console.log('open', x.kind, x.ref);
  M3.openLink = open;
  section('bubble', 'Message bubble',
    h('div', { class: 'w-full max-w-xl rounded-large bg-surface-container-low p-4' }, M3.chatThread([
      M3.messageBubble({ from: 'agent', content: 'The plan has 2 changes. The first one is in the reminder job.', time: '10:42' }),
      M3.messageBubble({ from: 'agent', content: 'Shall I start with it?', time: '10:42' }),
      M3.messageBubble({ from: 'user', content: 'Looks good, go ahead with the first one.', time: '10:43' }),
      M3.messageBubble({ from: 'agent', time: '10:45',
        content: M3.linkify('Changed src/jobs/reminder.ts:42 as in note:n4, see comment:k118 and doc:release-steps.') })])));
  section('approval', 'Approval tick',
    row(cell('enabled', M3.approvalTick({ label: 'Approved by you at 10:43' })),
      cell('tooltip', h('div', { class: 'flex flex-col items-center gap-1' },
        M3.approvalTick({ label: 'Approved by you at 10:43' }), M3.tooltipEl('Approved by you at 10:43'))),
      cell('focus', withClass(M3.approvalTick({ label: 'Approved' }), ...FOCUS_RING))));
  section('link-chip', 'Link chips',
    row(...Object.entries({ path: 'src/jobs/reminder.ts:42', comment: '118', note: '3f2a', doc: 'release-steps', msg: 'u12', decision: 'd-12', activity: 'a-7', progress: 'p-2', secret: 'SMTP_TEST_PASSWORD' })
      .map(([kind, ref]) => cell(kind, M3.linkChip({ kind, ref }))),
    cell('web', M3.linkChip({ kind: 'web', ref: 'https://docs.python.org/3/library/stdtypes.html', label: 'str.join' })),
    cell('citation', M3.citation({ sources: [{ kind: 'web', ref: 'https://m3.material.io/components/dialogs', title: 'Dialogs', quote: 'Esc closes it' }, { kind: 'path', ref: 'src/app.ts:7' }] }))),
    states(() => M3.linkChip({ kind: 'path', ref: 'src/app.ts:7' }), null));
  section('activity-line', 'Activity lines',
    h('div', { class: 'flex flex-col gap-2' },
      M3.activityLine({ glyph: 'assignment', what: 'Plan v2', outcome: 'Approved by you', time: '10:40', link: 'activity:a-2', onOpen: open }),
      M3.activityLine({ glyph: 'terminal', what: 'Bash rm -rf node_modules requested', outcome: 'Denied', time: '10:41' })));
  section('table', 'Inline table',
    h('div', { class: 'max-w-xl' }, M3.inlineTable({ columns: ['Check', 'Result', 'Time'], rows: [
      ['Unit tests', M3.statusBadge({ role: 'success', label: 'Passed', small: true }), '2.4 s'],
      ['Lint', M3.statusBadge({ role: 'warn', label: '1 warning', small: true }), '0.8 s'],
      ['End to end', M3.statusBadge({ role: 'fail', label: 'Failed', small: true }), '41 s']] })));
  section('chat-input', 'Chat input',
    h('div', { class: 'flex max-w-xl flex-col gap-3' }, M3.chatInput({ placeholder: 'Message the session', onSend: (t) => console.log('send', t) }),
      (() => {
        const c = M3.chatInput({ placeholder: 'Message the session' });
        c.input.value = 'Run the end to end tests again';
        c.input.dispatchEvent(new Event('input'));
        return c;
      })()));
  const quoted = M3.chatInput({ placeholder: 'Write a message…', onSend: (t, q) => console.log('send', t, q) });
  const selectable = M3.messageBubble({ from: 'agent', content: 'Opening pull request. Tests pass on all three retry cases.' });
  section('reply', 'Reply to a selection',
    row(cell('quote strip', h('div', { class: 'w-96' }, M3.quoteStrip({ text: 'Tests pass on all three retry cases. Opening the pull request' })))),
    h('div', { id: 'reply-demo', class: 'flex max-w-xl flex-col gap-3' }, M3.chatThread([selectable]),
      M3.chatInput({ placeholder: 'Write a message…', quote: 'Tests pass on all three retry cases. Opening the pull request' }), quoted));
  section('badges', 'Status and count badges',
    row(...ROLES.map((role, i) => cell(role, M3.statusBadge({ role, label: ['main', '2 errors', '1 warning', 'Tests passed', 'Indexing'][i] })))),
    row(...ROLES.map((role, i) => cell(`${role} small`,
      M3.statusBadge({ role, small: true, label: ['main', '0 errors', '1 warning', 'PASS', 'Indexed'][i] })))),
    row(cell('count', M3.countBadge({ count: 3 })), cell('count 2 digits', M3.countBadge({ count: 42 })), cell('999+', M3.countBadge({ count: 1200 })),
      cell('M3 error', M3.countBadge({ count: 3, role: 'error' })), cell('waits for you', M3.countBadge({ count: 2, role: 'secondary' })), cell('dot', M3.countBadge({ role: 'error' }))));

  section('button', 'Buttons',
    ...['filled', 'tonal', 'elevated', 'outlined', 'text', 'quiet', 'floating']
      .map((v) => states((d) => M3.button({ label: v[0].toUpperCase() + v.slice(1), variant: v, disabled: d }))),
    row(M3.button({ label: 'Run', variant: 'tonal', icon: 'play_arrow' }), M3.button({ label: 'Apply', variant: 'filled', icon: 'check' })));
  const fullScreenBox = h('div', { class: 'rounded-medium bg-surface-container p-2' });
  fullScreenBox.append(M3.fullScreenButton({ target: fullScreenBox }));
  section('icon-button', 'Icon buttons',
    ...['standard', 'filled', 'tonal', 'outlined'].map((v) => states((d) => M3.iconButton({ icon: 'refresh', label: 'Refresh', variant: v, disabled: d }))),
    row(...['standard', 'filled', 'tonal', 'outlined'].flatMap((v) => [
      cell(`${v} off`, M3.iconButton({ icon: 'star', label: 'Star', variant: v, toggle: true })),
      cell(`${v} on`, M3.iconButton({ icon: 'star', label: 'Star', variant: v, toggle: true, selected: true }))])),
    row(cell('with a count badge', M3.iconButton({ icon: 'comment', label: 'Show comments', toggle: true, badge: M3.countBadge({ count: 3, role: 'secondary' }) })),
      cell('full screen of its box', fullScreenBox),
      cell('edge tab', M3.edgeTab({ icon: 'right_panel_open', label: 'Open Progress' }))));
  section('fab-menu', 'Floating action button and the edit spot',
    row(cell('extended FAB', M3.fab({ icon: 'add', label: 'New task', extended: true })),
      cell('floating toolbar in a side bar title row', h('div', { 'data-area': 'code', class: 'flex h-11 w-64 items-center justify-between rounded-large bg-surface-container pl-3 pr-2 text-label-large-emphasized text-primary' },
        'Explorer', M3.floatingToolbar({ label: 'Explorer', buttons: ['note_add', 'create_new_folder', 'more_vert'].map((g) => M3.iconButton({ icon: g, label: g, size: 32 })) }))),
      cell('linear progress', M3.linearProgress({ value: 2, max: 3, label: '2 of 3 done' })),
      cell('wavy progress', M3.wavyProgress({ label: 'Working' })),
      cell('session marks', h('span', { class: 'flex items-center gap-3' }, ['response', 'question', 'permission', 'plan', 'card', 'working', 'background', 'review', 'stopped', 'failed', 'done'].map((status) => M3.sessionMark({ status })), M3.unreadDot()))),
    row(cell('FAB at rest', M3.fab({ icon: 'edit', label: 'Edit this note' })),
      cell('editing', h('div', { id: 'edit-spot-demo' }, M3.editActions({ id: 'demo', label: 'Edit this note', editing: true, saveTitle: 'Save (ctrl+s)',
        menu: [{ value: 'revert', icon: 'undo', label: 'Revert changes' }, 'divider', { value: 'delete', icon: 'delete', label: 'Delete' }] })))));
  section('button-group', 'Button groups, the split button and the action pill',
    row(cell('one toggle', M3.buttonGroup({ buttons: [M3.iconButton({ icon: 'edit', label: 'Edit this note', toggle: true, size: 48 })] })),
      cell('connected, one selected', M3.buttonGroup({ label: 'View', buttons: [M3.iconButton({ icon: 'code', label: 'Source', toggle: true, size: 48 }),
        M3.iconButton({ icon: 'visibility', label: 'Preview', toggle: true, selected: true, size: 48 }), M3.iconButton({ icon: 'more_horiz', label: 'More', size: 48 })] })),
      cell('connected halves, pick one', M3.connectedGroup({ label: 'Where this applies', selected: 'all', options: [{ id: 'all', label: 'Preset work' }, { id: 'task', label: 'This task only' }], onChange: () => {} })),
      cell('split button', M3.splitButton({ label: 'Commit', icon: 'check', menuLabel: 'Commit actions', items: [{ label: 'Commit & Push', icon: 'upload' }, { label: 'Commit & Sync', icon: 'sync' }] })),
      cell('action pill', M3.actionPill({ label: 'The selection', actions: [{ id: 'all', icon: 'content_copy', label: 'Copy all' }, { id: 'pad', icon: 'note_stack_add', label: 'Copy to notepad' }] }))));
  section('chip-filter', 'Filter chips',
    states((d) => M3.filterChip({ label: 'Terminal', disabled: d }), null),
    states((d) => M3.filterChip({ label: 'Terminal', selected: true, disabled: d }), null),
    states((d) => M3.filterChip({ label: 'Made by', disabled: d, menu: () => [{ label: 'You', selected: false }, { label: 'Agents', selected: false }] }), null));
  section('chip-assist', 'Assist chips',
    states((d) => M3.assistChip({ label: 'Open file', icon: 'description', disabled: d }), null),
    states((d) => M3.assistChip({ label: 'Open file', icon: 'description', elevated: true, disabled: d }), null));
  section('chip-input', 'Input chips',
    row(cell('with icon', M3.inputChip({ label: 'api', icon: 'folder' })), cell('plain', M3.inputChip({ label: 'web-frontend' }))));
  section('text-field', 'Text field',
    row(cell('empty', M3.textField({ label: 'Task name', placeholder: 'reminder-fix', icon: 'link' })),
      cell('with a value', M3.textField({ label: 'File to copy', value: 'saved/app.cfg' })),
      cell('multiline, code', M3.textField({ label: 'Its content', rows: 3, mono: true, value: 'TOKEN_NAME=x' }))),
    row(cell('filled', M3.textField({ variant: 'filled', label: 'Name', placeholder: 'docs' })),
      cell('filled multiline', M3.textField({ variant: 'filled', label: 'Its job, in your words', rows: 3, placeholder: 'What this session is for' })),
      cell('compact, code', M3.textField({ variant: 'compact', label: 'Include', mono: true, value: 'app/*.ts' }))),
    row(cell('colour picker', M3.colourPicker({ value: getComputedStyle(document.documentElement).getPropertyValue('--theme-primary').trim(), label: 'Primary' })),
      cell('file picker, opened by a chip', (() => { const pick = M3.filePicker({ onPick: (files) => console.log('picked', files) });
        return h('span', {}, M3.assistChip({ label: 'Attach', icon: 'attach_file', onClick: () => pick.click() }), pick); })())));
  const attachEnd = () => M3.iconButton({ icon: 'attach_file', label: 'Attach files' });
  section('chip-field', 'Chip field',
    row(cell('empty', M3.chipField({ label: 'Output', end: attachEnd() })),
      cell('with a chip and text', M3.chipField({ label: 'Context', value: 'The retry lives here.', chips: [M3.inputChip({ label: 'session.ts', icon: 'description', onRemove: () => {} })], end: attachEnd() }))));
  const MODELS = [['opus', 'Opus'], ['sonnet', 'Sonnet'], ['haiku', 'Haiku']];
  section('dropdown', 'Dropdown',
    row(cell('compact', M3.dropdown({ label: 'Effort', options: [['low', 'low'], ['medium', 'medium'], ['high', 'high']], value: 'medium' })),
      cell('pill', M3.dropdown({ variant: 'pill', label: 'Commit', options: [['ask', 'Ask me'], ['allow', 'Allowed'], ['deny', 'Never']], value: 'ask' })),
      cell('pill with icon', M3.dropdown({ variant: 'pill', icon: 'terminal', label: 'Sessions start with', options: [['claude', 'claude'], ['ccs claude', 'ccs claude']], value: 'claude' })),
      cell('outlined', M3.dropdown({ variant: 'outlined', label: 'Kind of notepad', options: [['md', '.md: Markdown'], ['html', '.html: HTML']] })),
      cell('filled', M3.dropdown({ variant: 'filled', label: 'Model', options: MODELS, value: 'sonnet' })),
      cell('placeholder', M3.dropdown({ label: 'Type', options: [['plan', 'Plan'], ['implement', 'Implement']], value: '', placeholder: 'Choose a type…' })),
      cell('disabled', M3.dropdown({ label: 'Model', options: MODELS, disabled: true }))));
  section('chip-status', 'Status chips',
    row(...ROLES.map((role, i) => cell(role, M3.statusChip({ role, label: ['Idle', 'Failing', '1 warning', 'Tests passed', 'Watching'][i] })))));
  section('switch', 'Switch',
    row(cell('off', M3.switchControl({ label: 'Wrap lines' })), cell('on', M3.switchControl({ label: 'Wrap lines', selected: true })),
      cell('pressed', (() => { const s = M3.switchControl({ label: 'Wrap lines', selected: true }); s.showPressed(); return s; })()),
      cell('focus', withClass(M3.switchControl({ label: 'Wrap lines', selected: true }), 'outline-3', 'outline-offset-2', 'outline-primary')),
      cell('off disabled', M3.switchControl({ label: 'Wrap lines', disabled: true })),
      cell('on disabled', M3.switchControl({ label: 'Wrap lines', selected: true, disabled: true }))));
  section('checkbox', 'Checkbox',
    states((d) => M3.checkbox({ label: 'Include tests', disabled: d }), null),
    states((d) => M3.checkbox({ label: 'Include tests', checked: true, disabled: d }), null),
    states((d) => M3.checkbox({ label: 'Select all', mixed: true, disabled: d }), null));
  section('radio-list', 'Radio list',
    row(cell('nothing picked', M3.radioList({ label: 'Lint finding', options: ['Add an ignore line for this rule', 'Fix it another way', 'Leave it'] })),
      cell('one picked', M3.radioList({ label: 'Lint finding', options: ['Add an ignore line for this rule', 'Fix it another way', 'Leave it'], selected: 1 }))));
  const LEVELS = [{ id: 'hands', label: 'Babysit' }, { id: 'moderate', label: 'LGTM' }, { id: 'vibe', label: 'YOLO' }];
  const stops = (value) => withClass(M3.slider({ label: 'How much the team does by itself', stops: LEVELS, value }), 'w-72');
  section('slider', 'Slider',
    h('div', { class: 'flex flex-wrap items-center gap-4', style: { cssText: '--slider-gap: var(--color-surface)' } },
      cell('first stop', stops('hands')), cell('middle stop', stops('moderate')), cell('last stop', stops('vibe')), cell('none of these', stops(null))));

  const files = [
    { id: 'ws', label: 'ai_sloth_workbench', icon: 'folder_open', iconClass: 'text-mist', folder: true, expanded: true },
    { id: 'src', label: 'src', icon: 'folder_open', iconClass: 'text-mist', folder: true, expanded: true, depth: 1 },
    { id: 'app', label: 'app.ts', icon: 'description', iconClass: 'text-info-icon', depth: 2,
      trailing: h('span', { class: 'text-label-large-emphasized', text: 'M' }) },
    { id: 'types', label: 'types.ts', icon: 'description', iconClass: 'text-info-icon', depth: 2 },
    { id: 'tokens', label: 'tokens.json', icon: 'data_object', iconClass: 'text-warn-icon', depth: 2 },
    { id: 'scripts', label: 'scripts', icon: 'folder', iconClass: 'text-mist', folder: true, depth: 1 },
    { id: 'readme', label: 'DESIGN.md', icon: 'article', iconClass: 'text-on-surface-variant', depth: 1 },
  ];
  section('list', 'List and tree rows',
    row(h('div', { class: 'w-64 rounded-large bg-surface-container-low', id: 'tree-demo' },
      M3.list({ items: files, selected: 'app', tree: true, multi: true, label: 'Files' })),
      h('div', { class: 'w-64 rounded-large bg-surface-container-low' }, (() => {
        const items = ['Enabled', 'Hover', 'Focus', 'Pressed', 'Selected'].map((name) => ({ id: name, label: `${name} row`, icon: 'chat' }));
        const l = M3.list({ items, selected: 'Selected', label: 'States' });
        ['', 'hover', 'focus', 'pressed'].forEach((st, i) => { if (st) l.children[i].dataset.state = st; });
        return l;
      })())));
  const railItems = [{ id: 'files', icon: 'folder', label: 'Files' }, { id: 'search', icon: 'search', label: 'Search' },
    { id: 'scm', icon: 'commit', label: 'Source control', badge: M3.countBadge({ role: 'error', label: 'Changes' }) },
    { id: 'run', icon: 'play_circle', label: 'Run' }, { id: 'ext', icon: 'extension', label: 'Extensions' }];
  section('rail', 'Navigation rail',
    row(h('div', { class: 'rounded-large bg-surface-container-high', id: 'rail-demo' }, M3.rail({ items: railItems, active: 'files' })),
      h('div', { class: 'rounded-large bg-surface-container-high' }, M3.rail({ items: railItems, active: 'search', labels: true })),
      h('div', { class: 'rounded-large bg-surface-container-high' }, (() => {
        const r = M3.rail({ items: railItems.slice(0, 3), active: 'files' });
        inState(r.children[1].firstChild, 'hover');
        inState(r.children[2].firstChild, 'focus');
        return r;
      })())));
  section('tabs', 'Tabs',
    h('div', { class: 'max-w-xl rounded-large bg-surface-container', id: 'tabs-demo' }, M3.tabs({ active: 'app', items: [
      { id: 'app', label: 'app.ts', icon: 'description' }, { id: 'engine', label: 'engine.py', icon: 'description' },
      { id: 'tokens', label: 'tokens.json', icon: 'data_object' }, { id: 'design', label: 'DESIGN.md', icon: 'article' }] })),
    h('div', { class: 'max-w-xl rounded-large bg-surface-container' }, (() => {
      const t = M3.tabs({ active: 't', items: [{ id: 't', label: 'Terminal', icon: 'terminal' },
        { id: 'p', label: 'Problems', badge: M3.countBadge({ count: 1 }) },
        { id: 'o', label: 'Output' }, { id: 'd', label: 'Debug console' }] });
      inState(t.children[2], 'hover');
      return t;
    })()));

  const hidden = (name) => () => console.log('hidden', name);
  section('editor-tab', 'Editor tabs and chat chip',
    h('div', { id: 'editor-tab-demo', role: 'tablist', class: 'flex h-10 max-w-xl items-center gap-1 rounded-large bg-surface-container px-1' },
      M3.editorTab({ label: 'app.ts', icon: 'description', onHide: hidden('app.ts') }),
      M3.editorTab({ label: 'stages.md', icon: 'description', onHide: hidden('stages.md') }),
      M3.editorTab({ label: 'Builder', icon: 'terminal', active: true, onHide: hidden('Builder') })),
    row(cell('hover', inState(M3.editorTab({ label: 'stages.md', icon: 'description' }), 'hover')),
      cell('focus', inState(M3.editorTab({ label: 'app.ts', icon: 'description' }), 'focus')),
      cell('temporary', M3.editorTab({ label: 'plan.md', icon: 'description', onKeep: () => console.log('kept') })),
      cell('the × tooltip', M3.tooltipEl('Hide (keeps running)')),
      cell('chat open', M3.chatChip({ onToggle: (on) => console.log('chat', on) })), cell('chat closed', M3.chatChip({ open: false }))));

  section('header', 'Headers',
    h('div', { class: 'flex max-w-xl flex-col gap-2 rounded-large bg-surface-container-low py-2' },
      M3.header({ title: 'Explorer', actions: ['note_add', 'create_new_folder', 'refresh', 'unfold_less'].map((i) => M3.iconButton({ icon: i, label: i })) }),
      M3.header({ title: 'Sloth suggests', size: 'medium' }), M3.header({ title: 'Release checklist', size: 'large' }),
      M3.header({ title: 'Settings', size: 'headline' })));
  section('brand', 'Top bar title',
    row(h('div', { class: 'flex h-10 items-center rounded-large bg-surface px-3 outline outline-outline-variant' },
      M3.brandTitle({ src: 'brand/ai-sloth.svg' }))));
  section('card', 'Cards',
    row(...['elevated', 'filled', 'filled-high', 'outlined']
      .map((v) => cell(v, M3.card({ variant: v, title: 'Release steps', body: 'Six steps, two done.', onClick: () => {} }))),
      cell('selected', M3.card({ title: 'Release steps', body: 'Six steps, two done.', selected: true, onClick: () => {} })),
      ...['elevated', 'filled', 'outlined'].map((v) => cell(`${v} hover`, (() => {
        const c = inState(M3.card({ variant: v, title: 'Release steps', body: 'Six steps, two done.', onClick: () => {} }), 'hover');
        c.dataset.hovered = '';
        return c;
      })())),
      cell('dragged', (() => {
        const c = inState(M3.card({ variant: 'elevated', title: 'Release steps', body: 'Six steps, two done.', onClick: () => {} }), 'dragged');
        c.dataset.dragged = '';
        return c;
      })())),
    row(...[true, false].map((open) => cell(open ? 'fold card, open' : 'fold card, folded', M3.foldCard({ icon: 'flag', title: 'Goal checks', count: '1 of 3 checked', open,
      children: [h('span', { class: 'text-body-medium text-on-surface', text: 'Reminder emails name the assigned person.' })] })))));
  section('floating-card', 'Floating card',
    M3.floatingCard({ title: 'Sloth suggests', body: 'Extract the palette into tokens.ts',
      actions: [M3.button({ label: 'Apply', variant: 'tonal' }), M3.button({ label: 'Dismiss', variant: 'text' })] }));
  section('menu', 'Menu',
    row(M3.menu({ label: 'File', items: [{ icon: 'visibility', label: 'Preview' }, { icon: 'content_copy', label: 'Copy path', shortcut: 'Ctrl+C' },
      { icon: 'edit', label: 'Rename', selected: true }, 'divider', { icon: 'delete', label: 'Delete', disabled: true }] }),
    (() => {
      const m = M3.menu({ label: 'States', items: [{ label: 'Enabled' }, { label: 'Hover' }, { label: 'Focus' }, { label: 'Pressed' }] });
      ['hover', 'focus', 'pressed'].forEach((st, i) => inState(m.children[i + 1], st));
      return m;
    })(),
    h('div', { id: 'menu-anchor' }, M3.button({ label: 'Open menu', variant: 'outlined', icon: 'expand_more',
      onClick: (e) => M3.menu({ label: 'Demo', items: [{ icon: 'chat', label: 'New chat' }, { icon: 'description', label: 'New note' }] })
        .open(e.currentTarget) }))));
  const deleteDialog = (close) => M3.dialog({ icon: 'delete', headline: 'Delete this note?', body: 'The note and its comments go to the bin.',
    actions: [M3.button({ label: 'Cancel', variant: 'text', onClick: close }), M3.button({ label: 'Delete', variant: 'text', onClick: close })] });
  section('dialog', 'Dialog',
    row(h('div', { class: 'relative flex h-80 w-md items-center justify-center overflow-hidden rounded-large bg-surface-container-lowest' },
      h('div', { class: 'absolute inset-0 bg-scrim/32' }),
      deleteDialog().panel),
    M3.button({ label: 'Open dialog', variant: 'tonal', onClick: () => {
      const d = deleteDialog(() => d.closeDialog());
      d.id = 'live-dialog';
      d.openDialog();
    } })));
  section('tooltip', 'Tooltip',
    row(cell('plain', M3.tooltipEl('Refresh the tree')), cell('on hover', M3.iconButton({ icon: 'refresh', label: 'Refresh the tree' }))));
  section('divider', 'Divider',
    h('div', { class: 'flex h-24 w-md gap-4 rounded-large bg-surface-container-low p-4' },
      h('div', { class: 'flex flex-1 flex-col justify-around' },
        h('span', { class: 'text-body-medium', text: 'Full width' }), M3.divider(),
        h('span', { class: 'text-body-medium', text: 'Inset' }), M3.divider({ inset: true })),
      M3.divider({ vertical: true }), h('span', { class: 'self-center text-body-medium', text: 'Vertical' })));
  const commitEnd = (off) => [M3.iconButton({ icon: 'more_vert', label: 'More Actions…', size: 32 }), M3.iconButton({ icon: 'check', label: 'Commit', variant: 'tonal', size: 32, disabled: off })];
  section('composer-box', 'Composer box',
    row(cell('empty, nothing to push', h('div', { class: 'w-72' }, M3.composerBox({ label: 'Commit message', placeholder: 'Commit message', end: commitEnd(true) }))),
      cell('typed, one to push', h('div', { class: 'w-72' }, M3.composerBox({ label: 'Commit message', placeholder: 'Commit message', value: 'Fix side bar foot layout',
        start: [h('span', { class: 'flex py-1' }, M3.assistChip({ label: 'Push 1↑', icon: 'cloud_upload' }))], end: commitEnd(false) })))));
  section('avatar', 'Avatar (MaterialShapes)',
    row(cell('cookie 32', M3.avatar({ initials: 'AS', label: 'Account' })), cell('cookie 40', M3.avatar({ initials: 'AS', size: 40 })),
      cell('sunny badge', h('span', { class: 'relative flex size-7 items-center justify-center text-primary-container' },
        M3.shape('sunny'), M3.icon('auto_awesome', { size: 16, cls: 'relative text-on-primary-container' }))),
      cell('arch', h('span', { class: 'relative block size-10 text-primary' }, M3.shape('arch')))));
  section('elevation', 'Elevation',
    h('div', { class: 'flex flex-wrap gap-6 rounded-large bg-surface p-6' }, ...[0, 1, 2, 3, 4, 5].map((l) => M3.elevation({ level: l }))),
    row(cell('card: hover me', M3.card({ variant: 'elevated', title: 'Level 1', body: 'Hover: level 2', onClick: () => {} }))));
  section('index-list', 'Index list and jump strip',
    h('div', { id: 'index-list-demo', class: 'flex w-85 gap-1 rounded-extra-large bg-surface-container-low p-3' },
      M3.jumpStrip({ label: 'Jump to letter', onJump: (id) => console.log('jump', id), items: [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((l) => ({ id: l, label: l, enabled: 'CDS'.includes(l) })) }),
      h('div', { class: 'min-w-0 flex-1' }, M3.indexList({ label: 'Words', selected: 'dispatch', onSelect: (id) => console.log('pick', id), groups: [
        { id: 'C', label: 'C', items: [{ id: 'callback', title: 'callback', text: 'a second call about the same fault' }, { id: 'crew', title: 'crew', text: 'the technicians sent to one job' }] },
        { id: 'D', label: 'D', items: [{ id: 'dispatch', title: 'dispatch', text: 'sending a person to a job' }] },
        { id: 'S', label: 'S', items: [{ id: 'sla', title: 'sla', text: 'the promised response time' }, { id: 'slot', title: 'slot', text: 'an hour a customer can book' }] }] }))));

  const task = (id, title, about, more = {}) =>
    M3.taskRow({ title, about, at: Date.now() - 120000, ...more, onClick: () => console.log('task', id) });
  section('board', 'Task rows',
    h('div', { id: 'board-demo', class: 'flex w-xl flex-col gap-1 rounded-large bg-surface-container p-2' },
      task('ABC-2230', 'Map webhook retries', '1 chat', { waiting: true }), task('ABC-2216', 'Brief posting retry', '2 chats, 3 pull requests', { running: true, selected: true }),
      inState(task('ABC-2221', 'Rate limit banner', '1 chat'), 'hover'),
      M3.taskRow({ title: 'Sleepy Otter', about: '3 chats · What does the export script skip?', oneTime: true, daysLeft: 26 }),
      M3.foldSection({ title: '1 one-time session', icon: 'timer', body: [M3.taskRow({ title: 'Brave Lemon', about: '1 chat', oneTime: true, daysLeft: 1 })] })),
    row(cell('agent avatar 24', M3.avatar({ initials: 'B', size: 24, agent: true })), cell('agent avatar 32', M3.avatar({ initials: 'B', agent: true }))));
  const bar = { folder: 'ai_sloth', branch: 'abc-2216-retry', pulls: [{ number: 31, title: 'Brief posting retry', state: 'open', url: 'https://github.com/acme/app/pull/31' }],
    session: 42, week: 18, errors: 0 };
  section('status-bar', 'Status bar',
    h('div', { id: 'status-bar-demo', class: 'flex flex-col gap-3' }, M3.statusBar({ ...bar, onClick: (name) => console.log('status bar', name) }),
      M3.statusBar({ folder: 'ai_sloth', branch: 'main', errors: 2 }),
      (() => {
        const b = M3.statusBar(bar);
        inState(b.querySelector('[data-item=pulls]'), 'hover');
        inState(b.querySelector('[data-item=folder]'), 'focus');
        return b;
      })()));
  section('search-field', 'Search field',
    h('div', { id: 'search-field-demo', class: 'flex w-80 flex-col gap-3 rounded-large bg-surface-container-low p-3' },
      M3.searchField({ placeholder: 'Search tasks', onChange: (q) => console.log('search', q) }),
      M3.searchField({ placeholder: 'Search tasks', value: 'reminder' }),
      M3.searchField({ placeholder: 'Search', value: 'retry', toggles: true, wholeWord: true }),
      M3.searchField({ placeholder: 'Search', value: 'retr(y|ies)', toggles: true, matchCase: true, regex: true }),
      M3.searchField({ placeholder: 'Search the menu', small: true }),
      M3.searchField({ placeholder: 'Find', value: 'retry', toggles: true, floating: true, onStep: (by) => console.log('step', by), onClose: () => console.log('close'), replace: { onReplace: (all) => console.log('replace', all) } })));
  const RULES = [['No camelCase variables', 'Python', 'ruff N806'], ['No console.log', 'TypeScript', 'eslint no-console'],
    ['Max 300 lines per file', 'TypeScript', 'eslint max-lines'], ['No unused imports', 'Python', 'ruff F401']];
  section('rules', 'Lint rules',
    h('div', { id: 'rules-demo', class: 'flex max-w-3xl flex-col gap-4' },
      h('div', {}, ...RULES.map(([rule, language, maps]) => M3.ruleRow({ rule, language, maps }))),
      M3.ruleProposalCard({ rule: 'No default exports', scope: 'Global', language: 'TypeScript', maps: 'eslint import/no-default-export from eslint-plugin-import',
        onApprove: () => console.log('approve rule'), onReject: () => console.log('reject rule') })));
  section('review-comment', 'Review comments',
    h('div', { id: 'review-comment-demo', class: 'flex max-w-xl flex-col gap-3' },
      M3.infoComment({ text: 'Magic number 250.', line: 53, onDelete: () => console.log('delete') })));
  section('status-line', 'Status line and message link',
    h('div', { id: 'status-line-demo', class: 'flex max-w-xl flex-col gap-3 rounded-large bg-surface-container-low p-4' }, M3.chatThread([
      M3.messageBubble({ from: 'user', content: 'Add retry with backoff to brief posting', time: '10:41' }),
      M3.statusLine({ author: 'builder/retry-tests', time: '10:44', text: 'Writing the 429 test, 40% (from msg:u12)' }),
      M3.messageBubble({ from: 'agent', content: M3.linkify('Done, as asked in msg:u12.'), time: '10:46' })])),
    row(cell('message link', M3.messageLink('u12'))));
  const say = (what) => () => console.log(what);
  const dock = (folded) => M3.dockCard({ kind: 'Approval', title: 'Case, plan and diff', meta: 'Speedrun · 1 of 1', folded, onFold: (f) => console.log('folded', f),
    body: 'The reminder names everyone on the job.',
    actions: [M3.button({ label: 'Deny', variant: 'text' }), M3.button({ label: 'Change', variant: 'tonal' }), M3.button({ label: 'Approve' })] });
  section('dock-card', 'Docked card',
    row(cell('open', h('div', { class: 'w-xl' }, dock(false))), cell('folded', h('div', { class: 'w-xl' }, dock(true)))));
  const MSGS = [['chat', 'forum', 'Implement replied', 'The retry is built and the tests pass.', 2], ['chat', 'forum', 'Plan replied', 'Two choices are waiting for you.', 14],
    ['words', 'dictionary', '2 new words', 'card row, step session', 50], ['waiting', 'key', 'Permission needed', 'Bash: npm test', 130]]
    .map(([source, icon, title, text, mins]) => ({ source, icon, title, text, at: Date.now() - mins * 60000, onClick: say(`go ${title}`), onClose: say(`close ${title}`) }));
  section('segmented-list', 'Segmented list',
    row(cell('icon, name, supporting text', h('div', { class: 'w-xl' }, M3.segmentedList({ label: 'What comes over', items: [
      { icon: 'dns', title: 'issues', text: 'connects to https://issues.example' }, { icon: 'psychology', title: 'meeting-notes' }] })))));
  section('notice-list', 'Notifications',
    row(cell('grouped', M3.noticeList({ items: MSGS, onClear: say('clear') })),
      cell('one card with buttons', M3.noticeCard({ ...MSGS[3], buttons: ['Allow', 'Deny'], onButton: say('button') })),
      cell('empty', M3.noticeList())));
  const TREE = [
    { type: 'pages', items: [
      { type: 'card', items: [{ type: 'text', role: 'title', text: 'The first page' }, { type: 'row', items: [{ type: 'mark', text: '1' }, 'You press Connect.'] },
        { type: 'row', items: [{ type: 'mark', text: '2', tone: 'bad' }, 'Your browser blocks the window.'] }, { type: 'divider' }, { type: 'text', role: 'quiet', text: 'Nothing else changes.' }] },
      { type: 'card', surface: 'outlined', items: [{ type: 'row', items: [{ type: 'icon', name: 'check', tone: 'good' }, { type: 'text', role: 'label', tone: 'good', text: 'The second page' }, { type: 'label', text: 'Minor' }] }] }] },
    { type: 'flow', boxes: ['Job done', [{ text: 'Email', arrow: 'has email' }, { text: 'Text', arrow: 'no email' }], { text: 'Closed', tone: 'good' }] },
    { type: 'table', columns: ['Way', 'Cost'], rows: [['Ask Google', { type: 'label', text: 'Slower', tone: 'warning' }]] },
    { type: 'row', items: [{ type: 'textbox', text: 'Anything to add?' }, { type: 'button', text: 'Leave it' }, { type: 'button', text: 'Fix it', main: true, icon: 'build' }] }];
  const answered = M3.blocks({ tree: TREE.slice(-1) });
  answered.settle(['Fix it']);
  const PARTS = [
    { type: 'code', text: 'POST /jobs\n{\n  "email": null\n}', marked: [3], tone: 'bad' }, { type: 'progress', text: 'Moving the rows', value: 1240, of: 1900 },
    { type: 'fold', text: 'The full list', items: ['Every warning, one by one.'] },
    { type: 'choice', text: 'Which should I fix?', options: ['The sign-in', 'The empty name'], many: true },
    { type: 'choice', text: 'How often may I write?', options: ['Each time', 'Once a day'], picked: ['Once a day'] }, { type: 'button', text: 'Fix these', main: true }];
  section('blocks', 'Building blocks',
    h('div', { class: 'max-w-xl' }, M3.blocks({ tree: TREE, onAnswer: say('answered') })), h('div', { class: 'max-w-xl' }, M3.blocks({ tree: PARTS, copy: say('copied'), onAnswer: say('answered') })), row(cell('answered', answered)));
  const ASKED = [{ type: 'pages', items: ['Connect shows no error', 'The bell stays dark', 'A wrong name on the slip'].map((text) => (
    { type: 'column', items: [{ type: 'text', role: 'title', text }, 'What happens today, and after.', TREE[3]] })) }];
  const paged = (draft) => h('div', { class: 'max-w-3xl' }, M3.blocks({ tree: ASKED, declines: (label) => label === 'Leave it', note: 'Click a row to change it.', draft, onAnswer: say('answered') }));
  section('answer-pages', 'Pages with an answer each', paged({}),
    paged({ list: true, picked: { 0: 'Fix it', 1: 'Leave it' }, typed: { '0:0': 'in French as well' } }));
})(window.M3);
