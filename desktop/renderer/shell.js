'use strict';

const SHELL_ICONS = {
  chat: 'M2.5 3h11v8H7.5l-3 2.5V11h-2z',
  settings: 'M2 4.5h7M12 4.5h2M9 4.5a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0M2 11.5h2M7 11.5h7M4 11.5a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0',
  'split-right': 'M3 2.5h10a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1zM8 2.5v11',
  'split-down': 'M3 2.5h10a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1zM2 8h12',
  more: 'M3.5 8h.01M8 8h.01M12.5 8h.01',
  plus: 'M8 3v10M3 8h10',
  edit: 'M3 13l.6-2.6L11 3l2 2-7.4 7.4L3 13z',
};
function shellIcon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  for (const [k, v] of Object.entries({ viewBox: '0 0 16 16', width: 16, height: 16, 'aria-hidden': 'true', fill: 'none', stroke: 'currentColor',
    'stroke-width': name === 'more' ? 2 : 1.3, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })) svg.setAttribute(k, v);
  path.setAttribute('d', SHELL_ICONS[name]);
  svg.append(path);
  return svg;
}
function arrowKeys(e, box, rows) {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  const all = [...box.querySelectorAll(rows)].filter((b) => !b.disabled), at = all.indexOf(document.activeElement);
  e.preventDefault();
  e.stopPropagation();
  all[(at + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus();
}

const Panel = (() => {
  const tabs = new Map();
  let painted = null;
  const sorted = () => [...tabs.values()].sort((a, b) => a.order - b.order);
  const shownTab = () => tabs.get(S.layout.panelTab) || sorted()[0] || null;
  function paint() {
    if (!S.layout) return;
    const l = S.layout, list = sorted(), shown = shownTab();
    $('#panel').hidden = !l.panelOpen;
    $('#panel-sash').hidden = !l.panelOpen || l.panelMax;
    $('#main').classList.toggle('panel-max', l.panelOpen && l.panelMax);
    $('#panel-max')?.set({ icon: l.panelMax ? 'expand_more' : 'expand_less', label: l.panelMax ? 'Restore the panel size' : 'Maximise the panel' });
    $('#panel-toggle').setAttribute('aria-pressed', String(l.panelOpen));
    document.documentElement.style.setProperty('--panel-h', `${l.panelHeight}px`);
    keyed($('#panel-tabs'), [list.map((t) => [t.id, t.title]), shown?.id], () => [...list.map((t) => M3.pressMorph(h('button', { type: 'button', role: 'tab', 'aria-selected': String(t === shown), 'data-panel': t.id, ...(t.drag && { draggable: 'true' }),
      class: `panel-tab state-layer relative inline-flex h-7 shrink-0 cursor-pointer items-center gap-2 rounded-full border-0 bg-transparent px-3 font-sans text-label-large text-on-surface-variant aria-selected:bg-primary-container aria-selected:text-label-large-emphasized aria-selected:text-on-primary-container${t === shown ? ' on' : ''}` },
    t.icon && M3.icon(t.icon, { size: 16 }), h('span', { class: 'panel-name', text: t.title }),
    t.close && h('span', { role: 'button', tabindex: 0, 'data-close': t.id, 'aria-label': `Close ${t.title}`, title: 'Close and end the terminal',
      class: 'state-layer -mr-1.5 inline-flex size-5 items-center justify-center rounded-full text-on-surface-variant',
      onclick: (e) => { e.stopPropagation(); t.close(); }, onkeydown: (e) => { if (e.key === 'Enter') { e.stopPropagation(); t.close(); } } }, M3.icon('close', { size: 14 }))))),
    withId(M3.iconButton({ icon: 'add', label: 'New terminal', onClick: () => openShell() }), 'panel-add')]);
    if (!l.panelOpen) { painted = null; return; }
    if (shown && !shown.el) {
      shown.el = h('div', { class: 'panel-view', 'data-panel': shown.id });
      $('#panel-body').append(shown.el);
      shown.mount?.(shown.el);
    }
    for (const t of list) if (t.el) t.el.hidden = t !== shown;
    if (painted === (shown?.id ?? '')) return;
    painted = shown?.id ?? '';
    $('#panel-tools').replaceChildren();
    shown?.toolbar?.($('#panel-tools'));
    shown?.shown?.(shown.el);
  }
  function register(tab) {
    tabs.set(tab.id, { order: 50, ...tabs.get(tab.id), ...tab });
    if (painted === tab.id) painted = null;
    paint();
  }
  function unregister(id) {
    tabs.get(id)?.el?.remove();
    tabs.delete(id);
    paint();
  }
  const toggle = (open = !S.layout.panelOpen) => setLayout({ ...S.layout, panelOpen: open });
  const show = (id) => { if (tabs.has(id)) setLayout({ ...S.layout, panelOpen: true, panelTab: id }); };
  const height = (px) => {
    S.layout.panelHeight = Layout.panelHeight(Math.min(px, $('#main').clientHeight - Layout.PANEL.min));
    document.documentElement.style.setProperty('--panel-h', `${S.layout.panelHeight}px`);
  };
  return { register, unregister, show, toggle, paint, height, has: (id) => tabs.has(id), shown: () => (S.layout.panelOpen ? shownTab()?.id ?? null : null) };
})();

function paintCommandCenter() {
  const st = S.st;
  if (!st) return;
  const cwd = st.cwd || '', key = st.name;
  $('#folder').textContent = cwd.split('/').filter(Boolean).pop() || '';
  $('#issue-key').textContent = key;
  $('#task').textContent = st.task || '';
  const dots = document.querySelectorAll('#command-center .cc-dot');
  dots[0].hidden = !$('#folder').textContent;
  dots[1].hidden = !st.task;
  $('#command-center').title = [`Task ${st.name}${st.task ? `: ${st.task}` : ''}`, `Works in ${cwd || 'an unknown folder'}`, 'Click to switch task'].join('\n');
}
function toggleTaskQuick(show = $('#task-quick').hidden) {
  $('#task-quick').hidden = !show;
  $('#command-center').setAttribute('aria-expanded', String(show));
  if (!show) return;
  const cc = $('#command-center').getBoundingClientRect();
  $('#task-quick').style.left = `${cc.left + cc.width / 2}px`;
  const aim = () => { if (!$('#task-quick').hidden) ($('#task-quick .current') || $('#task-quick button')).focus(); };
  aim();
  refreshTasks().then(aim);
}


const RAIL = [
  { id: 'chat', icon: 'forum', label: 'Chats: the chat with the coordinator, the task\'s steps and its members (ctrl+alt+i)' },
  { id: 'code', icon: 'folder_open', label: 'Code: changes and files' },
  { id: 'search', icon: 'search', label: 'Search: find and replace in the task\'s files (ctrl+shift+f)' },
  { id: 'scm', icon: 'fork_right', label: 'Source control: changes and commits' },
  { id: 'notes', icon: 'description', label: 'Docs: the task\'s docs and secrets' },
  { id: 'rules', icon: 'gavel', label: 'Rules: the lint rules, and the guidelines every task follows' },
  { id: 'skills', icon: 'psychology', label: 'Skills: what the team\'s sessions know how to do' },
];
const initialsOf = (name) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';
function paintUser(user) {
  S.user = user;
  const open = (e) => openProfile(e.currentTarget);
  $('#user-slot').replaceChildren(withId(M3.avatar({ initials: initialsOf(user.name), label: user.name ? `${user.name}: your profile` : 'Your profile', onClick: open }), 'user-open', { 'aria-haspopup': 'dialog' }));
}
function openProfile(anchor) {
  const u = { ...S.user };
  const field = (key, label, type) => M3.h('label', { class: 'flex flex-col gap-1 text-label-medium text-on-surface-variant' }, label,
    M3.h('input', { type, value: u[key], 'data-field': key, spellcheck: 'false', oninput: (e) => { u[key] = e.target.value; },
      class: 'm-0 h-9 rounded-small border border-solid border-outline-variant bg-transparent px-3 font-sans text-body-medium text-on-surface outline-primary focus:outline-2' }));
  const said = M3.h('div', { role: 'status', class: 'text-body-small text-error empty:hidden' });
  let close = () => {};
  const save = async () => {
    const r = await api.call('settings_do', { action: 'user', data: u });
    if (!r.ok) { said.textContent = r.status; return; }
    paintUser(r.settings.user);
    close();
  };
  const row = (glyph, label, onClick, trailing) => M3.pressMorph(M3.h('button', { type: 'button', onclick: onClick, 'data-act': glyph,
    class: 'state-layer m-0 flex h-10 w-full cursor-pointer items-center gap-3 rounded-medium border-0 bg-transparent px-3 text-left font-sans text-label-large text-on-surface' },
  M3.icon(glyph, { size: 20, cls: 'text-on-surface-variant' }), M3.h('span', { class: 'flex-1', text: label }), trailing));
  const edit = M3.h('div', { hidden: true, class: 'flex flex-col gap-3 px-1' }, field('name', 'Name', 'text'), field('email', 'Email', 'email'), field('about', 'About you', 'text'), said,
    M3.h('div', { class: 'flex justify-end gap-2' }, M3.button({ label: 'Cancel', variant: 'text', onClick: () => close() }), M3.button({ label: 'Save', onClick: save })));
  const saved = M3.h('span', { class: 'rounded-small bg-surface-container-highest px-2 font-mono text-label-small text-on-surface-variant empty:hidden' });
  api.secrets().then((list) => { saved.textContent = list.length ? `${list.length} saved` : ''; });
  const panel = M3.card({ variant: 'elevated', children: [
    M3.h('div', { class: 'flex items-center gap-3' }, M3.avatar({ initials: initialsOf(u.name), size: 40 }),
      M3.h('div', { class: 'min-w-0' }, M3.h('div', { class: 'truncate text-title-medium text-on-surface', text: u.name || 'Your name' }),
        M3.h('div', { class: 'truncate text-body-small text-on-surface-variant', text: u.email }))),
    M3.divider(),
    row('person', 'Edit profile', () => { edit.hidden = !edit.hidden; if (!edit.hidden) edit.querySelector('input').focus(); }), edit,
    row('key', 'Secrets', () => { close(); showSideTab('notes'); }, saved)] });
  withId(panel, 'profile', { class: 'w-72' });
  close = M3.popover(panel, anchor, { side: 'above', align: 'start' });
  panel.querySelector('button').focus();
}

const WIN_SHAPE = { min: '<path d="M0 5.5h10"/>', max: '<rect x=".5" y=".5" width="9" height="9"/>', close: '<path d="M.5.5l9 9m0-9l-9 9"/>' };
function winGlyph(win) {
  const box = M3.h('span', { class: 'flex', 'aria-hidden': 'true' });
  box.innerHTML = `<svg viewBox="0 0 10 10" width="10" height="10" fill="none" stroke="currentColor" stroke-width="1">${WIN_SHAPE[win]}</svg>`;
  return box.firstChild;
}

const withId = (el, id, attrs = {}) => {
  if (id) el.id = id;
  for (const [k, v] of Object.entries(attrs)) if (v != null) { if (k === 'class') el.classList.add(...v.split(' ')); else el.setAttribute(k, v); }
  return el;
};
const pageHead = (title, sub) => M3.h('div', { class: '-mx-4' }, M3.header({ title, size: 'headline', level: 1 }), sub && M3.h('p', { class: 'm-0 px-4 text-body-small text-on-surface-variant', text: sub }));

function buildShell() {
  $('#brand').replaceChildren(M3.brandTitle({ title: S.info?.app || 'ai_sloth' }));
  $('#title-center').append(tasksButton(false));
  S.agentsSlot = withId(M3.buttonGroup({ label: 'Agents' }), 'agents-slot');
  S.agentsSlot.hidden = true;
  $('#title-tools').replaceChildren(S.agentsSlot);
  $('#layout-ctl').replaceChildren(withId(M3.iconButton({ icon: 'left_panel_open', label: 'Side bar (ctrl+b)' }), 'side-toggle', { 'aria-pressed': 'false' }),
    withId(M3.iconButton({ icon: 'bottom_panel_open', label: 'Panel (ctrl+j)' }), 'panel-toggle', { 'aria-pressed': 'false' }));
  $('#win-ctl').replaceChildren(...[['min', 'Minimise'], ['max', 'Maximise or restore'], ['close', 'Close']]
    .map(([win, label]) => withId(M3.iconButton({ icon: winGlyph(win), label, onClick: () => api.win(win) }), `win-${win}`, { 'data-win': win })));
  const rail = M3.rail({ items: RAIL.map((it) => ({ ...it, badge: M3.h('span', { 'data-badge': it.id }) })) });
  rail.classList.add('flex-1', 'min-h-0', 'overflow-y-auto');
  $('#activity').replaceChildren(rail, M3.h('span', { id: 'user-slot', class: 'mb-2 flex' }), withId(M3.iconButton({ icon: 'settings', label: 'Settings (ctrl+,)', onClick: () => Settings.open() }), 'settings-open'));
  paintUser({ name: '', email: '', about: '' });
  api.call('settings_get').then((o) => { if (o?.user) paintUser(o.user); Settings.applyTheme(o?.theme); });
}

const taskIcon = (b) => { b.querySelector('.icon').classList.add('text-task'); return b; };
const tasksButton = (open) => M3.tooltip(withId(M3.iconButton({ icon: 'view_kanban', label: 'Task board', toggle: true, selected: open, onClick: () => Board.toggle() }), 'tasks-open', { 'data-task-area': '' }), 'Task board');

function paintRail(tab, shown) {
  const rail = $('#activity nav');
  for (const b of rail.querySelectorAll('[data-id]')) Object.assign(b, { hidden: !shown.includes(b.dataset.id) }).dataset.sec = b.dataset.id;
  const sec = S.layout.activity === 'settings' ? 'settings' : S.layout.sideOpen ? tab : null;
  rail.setActive(sec === 'settings' ? null : sec);
  if (sec) document.body.dataset.sec = sec; else delete document.body.dataset.sec;
}
function railBadge(part, badge) {
  const slot = $(`#activity [data-badge="${part}"]`), appears = !!badge && !slot.childElementCount;
  slot.replaceChildren(...(badge ? [badge] : []));
  if (appears) M3.motion.pop(badge);
}


function showInTeam(role) {
  showSidePart('team');
  $(`#grp-team .card[data-role="${CSS.escape(role)}"]`)?.focus({ focusVisible: true });
}

function paintAgentsChip() {
  if (S.st && stepList()) { S.agentsSlot.hidden = true; return; }
  const lines = Statusbar.agentLines(S.team?.progress || [], (S.st?.waiting.length || 0) > 0);
  const background = (role) => (S.team?.board || []).filter((r) => r.parent === role && !['done', 'closed'].includes(r.state));
  const agents = lines.map((l) => ({ role: l.role, name: roleName(l.role), doing: l.doing, children: background(l.role),
    status: { working: 'working', waiting: 'working', question: 'working', stopped: 'closed' }[l.state] || 'idle',
    tools: [{ icon: 'terminal', label: `Open the ${l.role}'s terminal`, onClick: () => go('peek', { role: l.role }) },
      { icon: 'left_panel_open', label: `Show the ${l.role} in the side bar`, onClick: () => showInTeam(l.role) }] }));
  const key = JSON.stringify(agents), slot = S.agentsSlot;
  if (!agents.length) return;
  slot.hidden = false;
  if (slot.dataset.key === key) return;
  slot.dataset.key = key;
  const open = $('#agents-chip')?.getAttribute('aria-expanded') === 'true';
  $('#agents-chip')?.close();
  const session = (a) => go('peek', { role: a.role });
  slot.replaceChildren(withId(M3.agentsChip({ agents, onSelect: session, onLink: openChip }), 'agents-chip'));
  if (open) $('#agents-chip').open();
}

const TASK_STATUS = { running: { role: 'info', label: 'Working' }, asks: { role: 'warn', label: 'Waiting' }, stopped: { role: 'neutral', label: 'Stopped' }, idle: { role: 'neutral', label: 'Idle' } };
const Board = (() => {
  const isOpen = () => !$('#board').hidden;
  let back = null, read = { steps: [], tasks: [], archived_count: 0 }, archived = false;
  function frame() {
    $('#board').replaceChildren(M3.h('div', { class: 'absolute inset-0 bg-scrim/32' }),
      M3.h('div', { class: 'relative flex min-w-0 flex-1 flex-col rounded-large bg-surface-container-low font-sans shadow-level-3' },
        M3.h('div', { class: 'flex shrink-0 items-center gap-2 py-2 pl-6 pr-3' }, M3.h('h2', { class: 'm-0 flex-1 text-title-large text-on-surface', text: 'Tasks' }),
          M3.h('span', { id: 'board-archived', class: 'flex' }),
          Panes.tool('tasks'),
          taskIcon(withId(M3.iconButton({ icon: 'timeline', label: 'Progress per task', onClick: () => { toggle(false); openIssues(); } }), 'board-progress')),
          taskIcon(withId(M3.iconButton({ icon: 'add', label: 'New task', onClick: () => { toggle(false); openNewTask(); } }), 'board-new')),
          withId(M3.iconButton({ icon: 'close', label: 'Close (Esc)', onClick: () => toggle(false) }), 'board-close')),
        M3.h('div', { id: 'board-columns', 'data-loads': 'tasks', class: 'flex min-h-0 flex-1 gap-2 overflow-x-auto px-2 pb-2' })));
  }
  async function load() {
    const r = await api.call('board');
    Panes.said('tasks', r?.ok ? '' : r?.error || 'The board could not be read.');
    if (!r?.ok) return;
    read = r;
    paint();
  }
  function paint() {
    const shown = read.tasks.filter((t) => archived || !t.archived), current = new Set((S.tasks || []).filter((t) => t.current).map((t) => t.issue));
    const open = (t) => { toggle(false); if (current.has(t.issue)) openIssue(t.issue); else switchTask(t.issue); };
    const card = (t) => withId(M3.taskCard({ id: t.id, title: t.title, path: t.folder, current: current.has(t.issue),
      step: ['chat', 'done'].includes(t.column) ? null : t.step_name, stepOf: t.step_count ? `Step ${t.step_index} of ${t.step_count}` : null,
      status: t.waiting_for_you > 0 ? { role: 'warn', label: 'Waiting for you' } : t.archived ? { role: 'neutral', label: 'Archived' } : null,
      onClick: () => open(t) }), `board-${t.issue}`);
    const column = (key, title) => M3.boardColumn({ title, cards: shown.filter((t) => t.column === key).map(card) });
    $('#board-columns').replaceChildren(column('chat', 'Chat'), ...read.steps.filter((s) => shown.some((t) => t.column === s.id)).map((s) => column(s.id, s.name)), column('done', 'Done'));
    $('#board-archived').replaceChildren(...(read.archived_count ? [M3.button({ label: `${archived ? 'Hide' : 'Show'} archived (${read.archived_count})`, variant: 'text', onClick: flipArchived })] : []));
  }
  function flipArchived() {
    archived = !archived;
    paint();
  }
  function toggle(show = !isOpen()) {
    const was = isOpen();
    if (show && !was) back = document.activeElement;
    $('#board').hidden = !show;
    $('#tasks-open').replaceWith(tasksButton(show));
    if (show) {
      if (!$('#tasks').hidden) toggleTasks(false);
      if (!$('#board-columns')) frame();
      paint();
      $('#board').focus();
      refreshTasks();
    } else {
      if (was && back?.isConnected) back.focus();
    }
  }
  Panes.reloads('tasks', () => refreshTasks());
  return { toggle, isOpen, load };
})();

const QUICK_ROW = 'state-layer m-0 flex min-h-10 w-full shrink-0 cursor-pointer items-center gap-3 rounded-medium border-0 bg-transparent px-3 text-left font-sans text-body-medium text-on-surface';
function wireShell() {
  for (const [id, name] of [['task-new', 'add'], ['task-board', 'view_kanban'], ['task-manage', 'tune']]) withId($(`#${id}`), null, { class: QUICK_ROW }).prepend(M3.icon(name, { cls: 'text-task' }));
  $('#task-board').addEventListener('click', () => Board.toggle(true));
  $('#command-center').addEventListener('click', () => toggleTaskQuick());
  $('#task-quick').addEventListener('click', (e) => { if (e.target.closest('button')) toggleTaskQuick(false); });
  $('#task-quick').addEventListener('keydown', (e) => arrowKeys(e, $('#task-quick'), 'button'));
  document.addEventListener('mousedown', (e) => { if (!$('#task-quick').hidden && !e.target.closest('#task-quick, #command-center')) toggleTaskQuick(false); });
  $('#activity').addEventListener('click', (e) => { const b = e.target.closest('nav [data-id]'); if (b) showSideTab(b.dataset.id); });
  $('#side-toggle').addEventListener('click', () => toggleSide());
  const had = (r) => (r.oldValue || '').split(' ').includes('current');
  new MutationObserver((recs) => {
    const won = recs.find((r) => !had(r) && r.target.classList.contains('current'))?.target;
    const lost = won && recs.find((r) => had(r) && !r.target.classList.contains('current') && r.target.closest('.group') === won.closest('.group'))?.target;
    if (lost?.isConnected) M3.motion.highlight(lost, won);
  }).observe($('#side'), { subtree: true, attributes: true, attributeFilter: ['class'], attributeOldValue: true });
  $('#panel-toggle').addEventListener('click', () => Panel.toggle());
  $('#panel-close').addEventListener('click', () => Panel.toggle(false));
  $('#panel-close').before(withId(M3.iconButton({ icon: 'expand_less', label: 'Maximise the panel', onClick: () => setLayout({ ...S.layout, panelMax: !S.layout.panelMax }) }), 'panel-max'));
  $('#panel-tabs').addEventListener('click', (e) => { const t = e.target.closest('[data-panel]'); if (t) Panel.show(t.dataset.panel); });
  $('#panel-tabs').addEventListener('dragstart', (e) => {
    const t = e.target.closest?.(`[data-panel^="${SHELL_TAB}"]`);
    if (!t) return;
    D.drag = { shell: shellName(t.dataset.panel) };
    e.dataTransfer?.setData('text/plain', t.dataset.panel);
    document.body.classList.add('tab-dragging');
  });
  const dragged = () => D.drag?.shell || (D.drag?.key?.startsWith('shell:') ? D.drag.key.slice('shell:'.length) : null);
  $('#panel-tabs').addEventListener('dragover', (e) => {
    if (!dragged()) return;
    e.preventDefault();
    clearDrop();
    const tabs = [...$('#panel-tabs').querySelectorAll(`[data-panel^="${SHELL_TAB}"]`)];
    const el = tabs.find((t) => { const r = t.getBoundingClientRect(); return e.clientX < r.left + r.width / 2; });
    (el || tabs.at(-1))?.classList.add(el ? 'drop-before' : 'drop-after');
    D.drag.before = el ? shellName(el.dataset.panel) : null;
  });
  $('#panel-tabs').addEventListener('drop', (e) => {
    const name = dragged();
    if (!name) return;
    e.preventDefault();
    const { before } = D.drag;
    endDrag();
    shellToPanel(name, before);
  });
  $('#panel-tabs').addEventListener('dblclick', (e) => { const t = e.target.closest(`[data-panel^="${SHELL_TAB}"]`); if (t) renameShell(shellName(t.dataset.panel)); });
  $('#panel-sash').addEventListener('mousedown', (e) => { const foot = e.clientY + S.layout.panelHeight; drag(e, (x, y) => Panel.height(foot - y), true); });
  $('#panel-sash').addEventListener('dblclick', () => setLayout({ ...S.layout, panelHeight: Layout.PANEL.start }));
}
