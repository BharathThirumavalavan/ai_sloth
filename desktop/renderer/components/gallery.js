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
  section('bubble', 'Message bubble',
    h('div', { class: 'w-full max-w-xl rounded-large bg-surface-container-low p-4' }, M3.chatThread([
      M3.messageBubble({ from: 'agent', content: 'The plan has 2 changes. The first one is in the reminder job.', time: '10:42' }),
      M3.messageBubble({ from: 'agent', content: 'Shall I start with it?', time: '10:42' }),
      M3.messageBubble({ from: 'user', content: 'Looks good, go ahead with the first one.', time: '10:43' }),
      M3.messageBubble({ from: 'agent', time: '10:45',
        content: M3.linkify('Changed src/jobs/reminder.ts:42 as in note:n4, see comment:k118 and doc:release-steps.', open) })])));
  section('approval', 'Approval tick',
    row(cell('enabled', M3.approvalTick({ label: 'Approved by you at 10:43' })),
      cell('tooltip', h('div', { class: 'flex flex-col items-center gap-1' },
        M3.approvalTick({ label: 'Approved by you at 10:43' }), M3.tooltipEl('Approved by you at 10:43'))),
      cell('focus', withClass(M3.approvalTick({ label: 'Approved' }), ...FOCUS_RING))));
  section('link-chip', 'Link chips',
    row(...Object.entries({ path: 'src/jobs/reminder.ts:42', comment: '118', note: '3f2a', doc: 'release-steps', msg: 'u12', decision: 'd-12', activity: 'a-7', progress: 'p-2', secret: 'SMTP_TEST_PASSWORD' })
      .map(([kind, ref]) => cell(kind, M3.linkChip({ kind, ref, onClick: open }))),
    cell('web', M3.linkChip({ kind: 'web', ref: 'https://docs.python.org/3/library/stdtypes.html', label: 'str.join', onClick: open }))),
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
    h('div', { class: 'flex max-w-xl flex-col gap-3' }, M3.chatInput({ placeholder: 'Message the coordinator', onSend: (t) => console.log('send', t) }),
      (() => {
        const c = M3.chatInput({ placeholder: 'Message the coordinator' });
        c.input.value = 'Run the end to end tests again';
        c.input.dispatchEvent(new Event('input'));
        return c;
      })()));
  const quoted = M3.chatInput({ placeholder: 'Write a message…', onSend: (t, q) => console.log('send', t, q) });
  const selectable = M3.messageBubble({ from: 'agent', content: 'Opening pull request. Tests pass on all three retry cases.' });
  M3.replyPill({ onReply: (t) => quoted.setQuote(t) }).watch(selectable);
  section('reply', 'Reply to a selection',
    row(cell('reply pill', M3.replyPill()),
      cell('quote strip', h('div', { class: 'w-96' }, M3.quoteStrip({ text: 'Tests pass on all three retry cases. Opening the pull request' })))),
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
  section('icon-button', 'Icon buttons',
    ...['standard', 'filled', 'tonal', 'outlined'].map((v) => states((d) => M3.iconButton({ icon: 'refresh', label: 'Refresh', variant: v, disabled: d }))),
    row(...['standard', 'filled', 'tonal', 'outlined'].flatMap((v) => [
      cell(`${v} off`, M3.iconButton({ icon: 'star', label: 'Star', variant: v, toggle: true })),
      cell(`${v} on`, M3.iconButton({ icon: 'star', label: 'Star', variant: v, toggle: true, selected: true }))])));
  section('fab-menu', 'Floating action button and the edit spot',
    row(cell('FAB at rest', M3.fab({ icon: 'edit', label: 'Edit this note' })),
      cell('editing', h('div', { id: 'edit-spot-demo' }, M3.editActions({ id: 'demo', label: 'Edit this note', editing: true, saveTitle: 'Save (ctrl+s)',
        menu: [{ value: 'revert', icon: 'undo', label: 'Revert changes' }, 'divider', { value: 'delete', icon: 'delete', label: 'Delete' }] }))),
      cell('asking', M3.editActions({ id: 'demo', question: { text: 'Delete this note?', answers: [{ id: 'yes', icon: 'check', tone: 'yes', title: 'Yes, delete this note' }, { id: 'no', icon: 'close', title: 'No, keep it' }] } }))));
  section('button-group', 'Button groups, the split button and the action pill',
    row(cell('one toggle', M3.buttonGroup({ buttons: [M3.iconButton({ icon: 'edit', label: 'Edit this note', toggle: true, size: 48 })] })),
      cell('connected, one selected', M3.buttonGroup({ label: 'View', buttons: [M3.iconButton({ icon: 'code', label: 'Source', toggle: true, size: 48 }),
        M3.iconButton({ icon: 'visibility', label: 'Preview', toggle: true, selected: true, size: 48 }), M3.iconButton({ icon: 'more_horiz', label: 'More', size: 48 })] })),
      cell('connected halves, pick one', M3.connectedGroup({ label: 'Where this applies', selected: 'all', options: [{ id: 'all', label: 'Preset zuper' }, { id: 'task', label: 'This task only' }], onChange: () => {} })),
      cell('split button', M3.splitButton({ label: 'Commit', icon: 'check', menuLabel: 'Commit actions', items: [{ label: 'Commit & Push', icon: 'upload' }, { label: 'Commit & Sync', icon: 'sync' }] })),
      cell('action pill', M3.actionPill({ label: 'The selection', actions: [{ id: 'all', icon: 'content_copy', label: 'Copy all' }, { id: 'pad', icon: 'note_stack_add', label: 'Copy to notepad' }] }))));
  section('chip-filter', 'Filter chips',
    states((d) => M3.filterChip({ label: 'Terminal', disabled: d }), null),
    states((d) => M3.filterChip({ label: 'Terminal', selected: true, disabled: d }), null));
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
      cell('filled multiline', M3.textField({ variant: 'filled', label: 'Its job, in your words', rows: 3, placeholder: 'What this member is for' }))));
  const MODELS = [['opus', 'Opus'], ['sonnet', 'Sonnet'], ['haiku', 'Haiku']];
  section('dropdown', 'Dropdown',
    row(cell('compact', M3.dropdown({ label: 'Effort', options: [['low', 'low'], ['medium', 'medium'], ['high', 'high']], value: 'medium' })),
      cell('pill', M3.dropdown({ variant: 'pill', label: 'Commit', options: [['ask', 'Ask me'], ['allow', 'Allowed'], ['deny', 'Never']], value: 'ask' })),
      cell('pill with icon', M3.dropdown({ variant: 'pill', icon: 'terminal', label: 'Sessions start with', options: [['claude', 'claude'], ['ccs claude', 'ccs claude']], value: 'claude' })),
      cell('outlined', M3.dropdown({ variant: 'outlined', label: 'Kind of notepad', options: [['md', '.md: Markdown'], ['html', '.html: HTML']] })),
      cell('filled', M3.dropdown({ variant: 'filled', label: 'Model', options: MODELS, value: 'sonnet' })),
      cell('placeholder', M3.dropdown({ label: 'Role', options: [['builder', 'builder'], ['tester', 'tester']], value: '', placeholder: 'Choose a role…' })),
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
      M3.list({ items: files, selected: 'app', tree: true, label: 'Files' })),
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
      })())));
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
  section('avatar', 'Avatar (MaterialShapes)',
    row(cell('cookie 32', M3.avatar({ initials: 'AS', label: 'Account' })), cell('cookie 40', M3.avatar({ initials: 'AS', size: 40 })),
      cell('sunny badge', h('span', { class: 'relative flex size-7 items-center justify-center text-primary-container' },
        M3.shape('sunny'), M3.icon('auto_awesome', { size: 16, cls: 'relative text-on-primary-container' }))),
      cell('arch', h('span', { class: 'relative block size-10 text-primary' }, M3.shape('arch')))));
  section('elevation', 'Elevation',
    h('div', { class: 'flex flex-wrap gap-6 rounded-large bg-surface p-6' }, ...[0, 1, 2, 3, 4, 5].map((l) => M3.elevation({ level: l }))),
    row(cell('card: hover me', M3.card({ variant: 'elevated', title: 'Level 1', body: 'Hover: level 2', onClick: () => {} }))));

  const team = [{ name: 'Coordinator', status: 'idle' }, { name: 'Builder', doing: 'Add retry loop', status: 'working' }, { name: 'Tester', status: 'closed' }];
  const background = [{ agent: 'builder/retry-tests', working_on: 'Writing the 429 test', progress: 40, from_message: 'u12' },
    { agent: 'builder/docs', working_on: 'Updating stages.md', progress: null, from_message: 'n3' }];
  const busyTeam = team.map((a) => (a.name === 'Builder' ? { ...a, children: background } : a));
  const panel = (...kids) => h('div', { class: 'flex w-80 flex-col gap-0.5 rounded-large bg-surface-container-low p-1' }, ...kids);
  section('agent-row', 'Agent rows',
    row(panel(...team.map((a) => M3.agentRow({ ...a, onClick: () => console.log('agent', a.name) }))),
      panel(...['hover', 'focus', 'pressed'].map((st) => {
        const r = M3.agentRow({ name: `Builder, ${st}`, doing: 'Add retry loop', status: 'working' });
        inState(r.querySelector('button'), st);
        return r;
      })),
      h('div', { id: 'agent-row-background', class: 'flex w-96 flex-col gap-0.5 rounded-large bg-surface-container-low p-1' },
        M3.agentRow({ ...busyTeam[1], onDetail: () => console.log('detail'), onLink: (x) => console.log('open', x.ref) }))));
  section('agents-chip', 'Agents chip',
    row(cell('closed: click to open', h('div', { id: 'agents-chip-demo',
      class: 'flex h-40 w-md items-start justify-end rounded-large bg-surface-container p-2' },
      M3.agentsChip({ agents: busyTeam, onSelect: (a) => console.log('agent', a.name), onDetail: (a) => console.log('detail', a.name), onLink: open }))),
    cell('hover', inState(M3.agentsChip({ agents: team }), 'hover')), cell('focus', inState(M3.agentsChip({ agents: team }), 'focus'))));
  const STAGES = ['Gaps and dependencies', 'Plan', 'Implementation', 'Testing', 'Revisions', 'Review', 'Publish', 'Deploy to staging', 'Deploy to live']
    .map((name, i) => ({ name, you: i < 2, agent: i < 3 }));
  section('stage-list', 'Stage list',
    row(h('div', { id: 'stage-list-demo', class: 'w-80 rounded-large bg-surface-container-low p-3' },
      M3.stageList({ stages: STAGES, current: 2, backReason: 'Back from Testing: 503 not retried' })),
      h('div', { class: 'w-80 rounded-large bg-surface-container-low p-3' }, M3.stageList({ stages: STAGES.slice(0, 4), current: 0 }))));
  const NEEDS = [{ label: 'Retry loop added', done: true }, { label: 'Unit tests pass', done: true }, { label: 'Draft pull request' }];
  section('stage-card', 'Stage card',
    row(h('div', { id: 'stage-card-demo', class: 'w-xl' }, M3.stageCard({ stages: STAGES, current: 2, needs: NEEDS,
      onApprove: () => console.log('approve'), onSendBack: (r) => console.log('send back', r) })),
    cell('send back clicked', h('div', { class: 'w-xl' }, (() => {
      const c = M3.stageCard({ stages: STAGES, current: 2, needs: NEEDS });
      [...c.querySelectorAll('button')].at(-1).click();
      return c;
    })()))));
  const task = (id, title, agents, role, label, current) =>
    M3.taskCard({ id, title, agents, current, status: { role, label }, onClick: () => console.log('task', id) });
  section('board', 'Board column and task card',
    h('div', { id: 'board-demo', class: 'flex items-start gap-2 overflow-x-auto' },
      M3.boardColumn({ title: 'Gaps and dependencies', cards: [task('PLA-2230', 'Map webhook retries', ['C'], 'neutral', 'Waiting')] }),
      M3.boardColumn({ title: 'Plan', cards: [task('PLA-2228', 'Split brief schema', ['C', 'B'], 'info', 'Working')] }),
      M3.boardColumn({ title: 'Implementation', cards: [inState(task('PLA-2216', 'Brief posting retry', ['B', 'T'], 'info', 'Working', true), 'hover'),
        task('PLA-2221', 'Rate limit banner', ['B'], 'fail', 'Blocked')] }),
      M3.boardColumn({ title: 'Revisions' })),
    row(cell('agent avatar 24', M3.avatar({ initials: 'B', size: 24, agent: true })), cell('agent avatar 32', M3.avatar({ initials: 'B', agent: true }))));
  const bar = { mode: 'HANDS-ON', folder: 'ai_sloth', step: 'Implementation', branch: 'pla-2216-retry', board: 'Board',
    session: 42, week: 18, errors: 0 };
  section('status-bar', 'Status bar',
    h('div', { id: 'status-bar-demo', class: 'flex flex-col gap-3' }, M3.statusBar({ ...bar, onClick: (name) => console.log('status bar', name) }),
      M3.statusBar({ folder: 'ai_sloth', branch: 'main', errors: 2 }),
      (() => {
        const b = M3.statusBar(bar);
        inState(b.querySelector('[data-item=board]'), 'hover');
        inState(b.querySelector('[data-item=step]'), 'focus');
        return b;
      })()));
  section('search-field', 'Search field',
    h('div', { id: 'search-field-demo', class: 'flex w-80 flex-col gap-3 rounded-large bg-surface-container-low p-3' },
      M3.searchField({ placeholder: 'Search', onChange: (q) => console.log('search', q) }),
      M3.searchField({ placeholder: 'Search', value: 'retry', wholeWord: true }),
      M3.searchField({ placeholder: 'Search', value: 'retr(y|ies)', matchCase: true, regex: true })));
  const PLAN = ['Add retry helper', 'Wrap postBrief in retry', 'Retry on 429 too', 'Add 3 tests'];
  const FINDINGS = [{ kind: 'Scope', what: 'Edited config', file: 'tsconfig.json' }, { kind: 'Rule', what: 'console.log added', file: 'src/app.ts' }];
  section('approval-card', 'Approval and deviation cards',
    row(h('div', { id: 'approval-card-demo', class: 'w-xl' }, M3.approvalCard({ steps: PLAN, onSend: (d) => console.log('send', d) })),
      cell('picked: two ticks, one cross', h('div', { class: 'w-xl' }, (() => {
        const c = M3.approvalCard({ steps: PLAN });
        const choices = c.querySelectorAll('li button');
        [0, 2, 5].forEach((i) => choices[i].click());
        return c;
      })()))),
    row(h('div', { id: 'deviation-card-demo', class: 'w-xl' },
      M3.deviationCard({ findings: FINDINGS, onAccept: () => console.log('accept'), onReject: () => console.log('reject') })),
      cell('not paused', h('div', { class: 'w-xl' }, M3.deviationCard({ findings: FINDINGS.slice(0, 1), paused: false })))));
  const RULES = [['No camelCase variables', 'Python', 'ruff N806'], ['No console.log', 'TypeScript', 'eslint no-console'],
    ['Max 300 lines per file', 'TypeScript', 'eslint max-lines'], ['No unused imports', 'Python', 'ruff F401']];
  section('rules', 'Lint rules',
    h('div', { id: 'rules-demo', class: 'flex max-w-3xl flex-col gap-4' },
      h('div', {}, ...RULES.map(([rule, language, maps]) => M3.ruleRow({ rule, language, maps }))),
      M3.ruleProposalCard({ rule: 'No default exports', scope: 'Global', language: 'TypeScript', maps: 'eslint import/no-default-export from eslint-plugin-import',
        onApprove: () => console.log('approve rule'), onReject: () => console.log('reject rule') })));
  const REVIEW = { text: 'Retry also fires on 400. Limit to 5xx.', line: 44, assignees: ['Builder', 'Tester'] };
  section('review-comment', 'Review comments',
    h('div', { id: 'review-comment-demo', class: 'flex max-w-xl flex-col gap-3' },
      M3.reviewComment({ ...REVIEW, onAction: (a) => console.log('review', a) }),
      (() => {
        const c = M3.reviewComment(REVIEW);
        [...c.querySelectorAll('button')].find((b) => b.textContent === 'Assign').click();
        return c;
      })(),
      M3.infoComment({ text: 'Magic number 250.', line: 53, onDelete: () => console.log('delete') })));
  section('status-line', 'Status line and message link',
    h('div', { id: 'status-line-demo', class: 'flex max-w-xl flex-col gap-3 rounded-large bg-surface-container-low p-4' }, M3.chatThread([
      M3.messageBubble({ from: 'user', content: 'Add retry with backoff to brief posting', time: '10:41' }),
      M3.statusLine({ author: 'builder/retry-tests', time: '10:44', text: 'Writing the 429 test, 40% (from msg:u12)', onLink: open }),
      M3.messageBubble({ from: 'agent', content: M3.linkify('Done, as asked in msg:u12.', open), time: '10:46' })])),
    row(cell('message link', M3.messageLink('u12', open))));
  const say = (what) => () => console.log(what);
  const dock = (folded) => M3.dockCard({ kind: 'Approval', title: 'Case, plan and diff', meta: 'Breeze · 1 of 1', folded, onFold: (f) => console.log('folded', f),
    body: 'The reminder names every technician on the job.',
    actions: [M3.button({ label: 'Deny', variant: 'text' }), M3.button({ label: 'Change', variant: 'tonal' }), M3.button({ label: 'Approve' })] });
  section('dock-card', 'Docked card',
    row(cell('open', h('div', { class: 'w-xl' }, dock(false))), cell('folded', h('div', { class: 'w-xl' }, dock(true)))));
  const STEPS = ['Brainstorm', 'Plan', 'Implement', 'Test', 'Review', 'Publish'];
  section('step-rail', 'Step rows and rail',
    row(cell('done, now, off, by the app', h('div', { class: 'flex w-72 flex-col gap-1' },
      M3.stepRow({ name: 'Plan', state: 'done', status: 'done · 10:40', onOpen: say('open plan') }),
      M3.stepRow({ name: 'Implement', state: 'now', onOpen: say('open implement') }),
      M3.stepRow({ name: 'Test', state: 'off', n: 4 }),
      M3.stepRow({ name: 'Publish', state: 'off', app: true }))),
    cell('rail, step 3 running', h('div', { class: 'w-72' }, M3.stepRail({ steps: STEPS.map((name, i) => ({ name, state: i < 2 ? 'done' : i === 2 ? 'now' : 'off', app: name === 'Publish', onOpen: say(`open ${name}`) })) })))));
  section('decision-row', 'Decision and progress rows',
    h('div', { class: 'flex w-72 flex-col gap-1' },
      M3.decisionRow({ name: 'Plan', tag: 'approved', meta: 'You · 10:40 · your choice', onOpen: say('open plan') }),
      M3.decisionRow({ name: 'Implement', tag: 'slice 2', tagRole: 'neutral', meta: 'Implement session', now: true, onOpen: say('open implement') }),
      M3.decisionRow({ name: 'Case, plan, diff', tag: 'waiting for you', tagRole: 'warn' })));
  section('segment-bar', 'Segment bar',
    row(cell('step 3 running', M3.segmentBar({ total: 6, done: 2, now: 2, label: 'Implement' })),
      cell('none started', M3.segmentBar({ total: 6, done: 0, now: 0, label: 'Brainstorm' })),
      cell('all done', M3.segmentBar({ total: 4, done: 4, label: 'Published' }))));
  const MSGS = [['fail', 'error', 'Push failed · backend', '11:58'], ['success', 'check_circle', 'frontend pushed', '11:57'], ['success', 'check_circle', 'Tests passed · 6 of 6', '11:52'],
    ['info', 'chat', 'Review: 2 comments', '11:45'], ['warn', 'key', 'JIRA_TOKEN expired', '11:30'], ['success', 'check_circle', 'Plan approved', '10:40']]
    .map(([role, icon, text, time]) => ({ role, icon, text, time, onClick: say(`go ${text}`), onClose: say(`close ${text}`) }));
  section('message-list', 'Status bar messages',
    row(cell('six, 2 more folded', M3.messageList({ items: MSGS, onClear: say('clear') })),
      cell('two', M3.messageList({ items: MSGS.slice(4), onClear: say('clear') })),
      cell('empty', M3.messageList())));
})(window.M3);
