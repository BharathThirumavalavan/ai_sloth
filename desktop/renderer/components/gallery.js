// The gallery's content: one section per component (id sec-<name>), each state side by side. data-state shows a state
// without the pointer (theme.css), so a screenshot can hold hover, focus and pressed at once.
(function (M3) {
  const { h } = M3;
  const main = document.getElementById('gallery');
  const STATES = ['enabled', 'hover', 'focus', 'pressed', 'disabled'];

  const section = (name, title, ...rows) => main.append(h('section', { id: `sec-${name}`, 'data-component': name, class: 'flex flex-col gap-3' },
    h('h2', { class: 'text-title-medium-emphasized text-on-surface', text: title }), ...rows));
  const row = (...kids) => h('div', { class: 'flex flex-wrap items-center gap-4' }, ...kids);
  const cell = (caption, el) => h('div', { class: 'flex flex-col items-center gap-1.5' }, el, h('span', { class: 'text-label-small text-on-surface-variant', text: caption }));
  // the same control in each state; pressed also shows the pressed corner
  const states = (make, pressedRadius = 8) => row(...STATES.map((s) => {
    const el = make(s === 'disabled');
    if (s !== 'enabled' && s !== 'disabled') el.dataset.state = s;
    if (s === 'pressed' && pressedRadius != null) el.style.borderRadius = `${pressedRadius}px`;
    return cell(s, el);
  }));

  // the chat page's parts
  const open = (x) => console.log('open', x.kind, x.ref);
  section('bubble', 'Message bubble',
    h('div', { class: 'w-full max-w-xl rounded-large bg-surface-container-low p-4' }, M3.chatThread([
      M3.messageBubble({ from: 'agent', content: 'The plan has 2 changes. The first one is in the reminder job.', time: '10:42' }),
      M3.messageBubble({ from: 'agent', content: 'Shall I start with it?', time: '10:42' }),
      M3.messageBubble({ from: 'user', content: 'Looks good, go ahead with the first one.', time: '10:43' }),
      M3.messageBubble({ from: 'agent', content: M3.linkify('Changed src/jobs/reminder.ts:42 as in note:3f2a, see comment:118 and doc:release-steps.', open), time: '10:45' })])));
  section('approval', 'Approval tick',
    row(cell('enabled', M3.approvalTick({ label: 'Approved by you at 10:43' })),
      cell('tooltip', h('div', { class: 'flex flex-col items-center gap-1' }, M3.approvalTick({ label: 'Approved by you at 10:43' }), M3.tooltipEl('Approved by you at 10:43'))),
      cell('focus', (() => { const t = M3.approvalTick({ label: 'Approved' }); t.classList.add('outline-2', 'outline-offset-2', 'outline-secondary'); return t; })())));
  section('link-chip', 'Link chips',
    row(...['path', 'comment', 'note', 'doc'].map((k) => cell(k, M3.linkChip({ kind: k, ref: { path: 'src/jobs/reminder.ts:42', comment: '118', note: '3f2a', doc: 'release-steps' }[k], onClick: open })))),
    states(() => M3.linkChip({ kind: 'path', ref: 'src/app.ts:7' }), 6));
  section('table', 'Inline table',
    h('div', { class: 'max-w-xl' }, M3.inlineTable({ columns: ['Check', 'Result', 'Time'], rows: [
      ['Unit tests', M3.statusBadge({ role: 'success', label: 'Passed', small: true }), '2.4 s'],
      ['Lint', M3.statusBadge({ role: 'warn', label: '1 warning', small: true }), '0.8 s'],
      ['End to end', M3.statusBadge({ role: 'fail', label: 'Failed', small: true }), '41 s']] })));
  section('chat-input', 'Chat input',
    h('div', { class: 'flex max-w-xl flex-col gap-3' }, M3.chatInput({ placeholder: 'Message the coordinator', onSend: (t) => console.log('send', t) }),
      (() => { const c = M3.chatInput({ placeholder: 'Message the coordinator' }); c.input.value = 'Run the end to end tests again'; c.input.dispatchEvent(new Event('input')); return c; })()));
  section('badges', 'Status and count badges',
    row(...['neutral', 'fail', 'warn', 'success', 'info'].map((r) => cell(r, M3.statusBadge({ role: r, label: { neutral: 'main', fail: '2 errors', warn: '1 warning', success: 'Tests passed', info: 'Indexing' }[r] })))),
    row(...['neutral', 'fail', 'warn', 'success', 'info'].map((r) => cell(`${r} small`, M3.statusBadge({ role: r, small: true, label: { neutral: 'main', fail: '0 errors', warn: '1 warning', success: 'PASS', info: 'Indexed' }[r] })))),
    row(cell('count', M3.countBadge({ count: 3 })), cell('count 2 digits', M3.countBadge({ count: 42 })), cell('999+', M3.countBadge({ count: 1200 })),
      cell('M3 error', M3.countBadge({ count: 3, role: 'error' })), cell('dot', M3.countBadge({ role: 'error' }))));

  // buttons
  section('button', 'Buttons',
    ...['filled', 'tonal', 'elevated', 'outlined', 'text'].map((v) => states((d) => M3.button({ label: v[0].toUpperCase() + v.slice(1), variant: v, disabled: d }))),
    row(M3.button({ label: 'Run', variant: 'tonal', icon: 'play_arrow' }), M3.button({ label: 'Apply', variant: 'filled', icon: 'check' })));
  section('icon-button', 'Icon buttons',
    ...['standard', 'filled', 'tonal', 'outlined'].map((v) => states((d) => M3.iconButton({ icon: 'refresh', label: 'Refresh', variant: v, disabled: d }))),
    row(...['standard', 'filled', 'tonal', 'outlined'].flatMap((v) => [cell(`${v} off`, M3.iconButton({ icon: 'star', label: 'Star', variant: v, toggle: true })),
      cell(`${v} on`, M3.iconButton({ icon: 'star', label: 'Star', variant: v, toggle: true, selected: true }))])));
  section('fab', 'Floating action buttons',
    row(cell('fab', M3.fab({ icon: 'edit', label: 'New task' })), cell('medium', M3.fab({ icon: 'edit', label: 'New task', size: 'medium' })),
      cell('large', M3.fab({ icon: 'edit', label: 'New task', size: 'large' })), cell('tertiary', M3.fab({ icon: 'auto_awesome', label: 'Suggest', color: 'tertiary-container' })),
      cell('secondary', M3.fab({ icon: 'add', label: 'Add', color: 'secondary-container' }))),
    states((d) => M3.fab({ icon: 'edit', label: 'New task', disabled: d }), null),
    row(cell('extended', M3.extendedFab({ icon: 'edit', label: 'New task' })), cell('extended tertiary', M3.extendedFab({ icon: 'auto_awesome', label: 'Suggest', color: 'tertiary-container' }))));
  const menuItems = [{ icon: 'chat', label: 'New chat' }, { icon: 'description', label: 'New note' }, { icon: 'terminal', label: 'New terminal' }];
  section('fab-menu', 'FAB menu',
    row(cell('closed', h('div', { class: 'flex h-48 items-end' }, M3.fabMenu({ items: menuItems }))),
      cell('open', h('div', { class: 'flex h-48 items-end', id: 'fab-menu-open' }, M3.fabMenu({ items: menuItems, open: true })))));
})(window.M3);
