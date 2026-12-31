'use strict';

const SHELL_ICONS = {
  chat: 'M2.5 3h11v8H7.5l-3 2.5V11h-2z',
  settings: 'M2 4.5h7M12 4.5h2M9 4.5a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0M2 11.5h2M7 11.5h7M4 11.5a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0',
  'split-down': 'M3 2.5h10a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1zM2 8h12',
  plus: 'M8 3v10M3 8h10',
};
function shellIcon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  for (const [k, v] of Object.entries({ viewBox: '0 0 16 16', width: 16, height: 16, 'aria-hidden': 'true', fill: 'none', stroke: 'currentColor',
    'stroke-width': 1.3, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })) svg.setAttribute(k, v);
  path.setAttribute('d', SHELL_ICONS[name]);
  svg.append(path);
  return svg;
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
    Statusbar.paintTerminal();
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

const oneTimeChip = () => M3.statusBadge({ role: 'info', label: 'One-time', icon: 'timer' });
const folderName = (st) => (st.cwd || '').split('/').filter(Boolean).pop() || '';
function paintCommandCenter() {
  const st = S.st;
  if (!st) return;
  const cwd = st.cwd || '', key = st.name;
  $('#folder').textContent = folderName(st);
  $('#issue-key').textContent = key;
  $('#issue-key').hidden = !!st.task;
  $('#task').textContent = !st.draft ? st.task || '' : StartPage.on() ? '' : 'No task open';
  $('#task').hidden = !$('#task').textContent;
  const dots = document.querySelectorAll('#command-center .cc-dot');
  dots[0].hidden = !$('#folder').textContent || StartPage.on();
  dots[1].hidden = true;
  $('#one-time').hidden = !st.one_time || st.draft;
  keyed($('#one-time'), 'chip', oneTimeChip);
  $('#command-center').title = [st.draft ? 'No task open' : `Task: ${st.task || st.name}`, `Works in ${cwd || 'an unknown folder'}`, 'Click to switch task'].join('\n');
}


const RAIL = [
  { id: 'chat', icon: 'forum', label: Shortcuts.say('Chats: the task\'s sessions', 'chat') },
  { id: 'code', icon: 'folder_open', label: 'Code: changes and files' },
  { id: 'search', icon: 'search', label: Shortcuts.say('Search: find and replace in the task\'s files', 'search') },
  { id: 'scm', icon: 'fork_right', label: 'Source control: changes and commits' },
  { id: 'notes', icon: 'description', label: 'Context: the task\'s notes, docs and secrets' },
  { id: 'rules', icon: 'gavel', label: 'Rules: the lint rules, and the guidelines every task follows' },
  { id: 'skills', icon: 'psychology', label: 'Skills: what the team\'s sessions know how to do' },
];
const initialsOf = (name) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';
function paintUser(user) {
  S.user = user;
  const open = (e) => openProfile(e.currentTarget);
  $('#user-slot').replaceChildren(withId(M3.avatar({ initials: initialsOf(user.name), label: user.name ? `${user.name}: your profile` : 'Your profile', onClick: open }), 'user-open', { 'aria-haspopup': 'menu' }));
}
async function openProfile(anchor) {
  const u = S.user, list = await api.secrets();
  const header = [M3.avatar({ initials: initialsOf(u.name), size: 40 }), M3.h('div', { class: 'min-w-0' },
    M3.h('div', { class: 'truncate text-title-medium text-on-surface', text: u.name || 'Your name' }), M3.h('div', { class: 'truncate text-body-small text-on-surface-variant', text: u.email }))];
  withId(M3.menu({ label: 'Your profile', header, items: [{ label: 'Edit profile', icon: 'person', value: 'person', onClick: editProfile },
    { label: 'Secrets', icon: 'key', value: 'key', shortcut: list.length ? `${list.length} saved` : '', onClick: () => showSideTab('notes') }] }), 'profile', { class: 'w-72' })
    .open(anchor, { side: 'above', align: 'start' });
}
function editProfile() {
  const u = { ...S.user };
  const field = (key, label, type) => {
    const f = M3.textField({ label, value: u[key] || '', variant: 'filled', onInput: (v) => { u[key] = v; } });
    Object.assign(f.input, { type });
    f.input.dataset.field = key;
    return f;
  };
  const said = M3.h('div', { role: 'status', class: 'text-body-small text-error empty:hidden' });
  const save = async () => {
    const r = await api.call('settings_do', { action: 'user', data: u });
    if (!r.ok) { said.textContent = r.status; return; }
    paintUser(r.settings.user);
    d.closeDialog();
  };
  const d = M3.dialog({ icon: 'person', headline: 'Your profile', onClose: () => d.remove(),
    actions: [M3.button({ label: 'Cancel', variant: 'text', onClick: () => d.closeDialog() }), M3.button({ label: 'Save', onClick: save })] });
  d.panel.lastChild.before(M3.h('div', { class: 'flex flex-col gap-3' }, field('name', 'Name', 'text'), field('email', 'Email', 'email'), field('about', 'About you', 'text'), said));
  withId(d.panel, 'profile-edit');
  d.openDialog();
  d.panel.querySelector('input').focus();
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
  $('#brand').replaceChildren(M3.brandTitle({ title: S.info?.app || 'ai_sloth', onClick: TORN ? null : appMenu }));
  $('#trail').replaceChildren(...Trail.buttons());
  $('#title-center').append(tasksButton());
  $('#layout-ctl').replaceChildren(withId(M3.iconButton({ icon: 'left_panel_open', label: Shortcuts.say('Side bar', 'sideBar') }), 'side-toggle', { 'aria-pressed': 'false' }),
    withId(M3.iconButton({ icon: 'bottom_panel_open', label: Shortcuts.say('Panel', 'panel') }), 'panel-toggle', { 'aria-pressed': 'false' }),
    withId(M3.iconButton({ icon: 'right_panel_open', label: Shortcuts.say('Progress', 'progressPane'), onClick: () => togglePane() }), 'pane-toggle', { 'aria-pressed': 'false' }));
  $('#win-ctl').replaceChildren(...(TORN ? [withId(M3.iconButton({ icon: 'keep', label: 'Always on top', toggle: true, onClick: () => api.win('top') }), 'win-top')] : []), ...[['min', 'Minimise'], ['max', 'Maximise or restore'], ['close', 'Close']]
    .map(([win, label]) => withId(M3.iconButton({ icon: winGlyph(win), label, onClick: () => api.win(win) }), `win-${win}`, { 'data-win': win })));
  const rail = M3.rail({ items: RAIL.map((it) => ({ ...it, badge: M3.h('span', { 'data-badge': it.id }) })) });
  rail.classList.add('flex-1', 'min-h-0', 'overflow-y-auto');
  $('#activity').replaceChildren(rail, M3.h('span', { id: 'user-slot', class: 'mb-2 flex' }), withId(M3.iconButton({ icon: 'settings', label: Shortcuts.say('Settings', 'settings'), onClick: () => Settings.open() }), 'settings-open'));
  paintUser({ name: '', email: '', about: '' });
  paintSettings();
}
async function paintSettings() {
  const o = await api.call('settings_get');
  if (o?.user) paintUser(o.user);
  Settings.applyTheme(o?.theme);
}

const sideTool = (icon, label, id, onClick) => withId(M3.iconButton({ icon, label, size: 32, onClick }), id);
const sideBar = (label, buttons, part) => withId(M3.floatingToolbar({ label, buttons }), null, { 'data-part': part });
function sideMenuTool(icon, label, id, items) {
  const b = withId(sideTool(icon, label, id, () => M3.menu({ label, items: items() }).open(b, { align: 'end' })), null, { 'aria-haspopup': 'menu' });
  return b;
}
const openFolders = () => [...document.querySelectorAll('#grp-files .ft-dir[aria-expanded="true"]')].filter((r) => !r.closest('.tree-sticky'));

addEventListener('DOMContentLoaded', buildSideTools);
function buildSideTools() {
  const contextNew = sideMenuTool('add', 'New in Context', 'context-new', () => [
    { label: 'New doc', icon: 'description', value: 'doc', onClick: () => newDocDialog() },
    { label: 'New secret', icon: 'key', value: 'secret', onClick: () => openSecretForm() },
    { label: 'New word', icon: 'spellcheck', value: 'word', onClick: () => startWordAdd(contextNew) }]);
  $('#chat-tools').replaceWith(sideBar('Sessions', [sideTool('dashboard', 'Sessions board: what each session is working on', 'chat-board', () => openSessions()),
    sideTool('add', 'Start a session', 'chat-new', () => newChat())]));
  $('#notepad-tools').replaceWith(sideBar('Guidelines', [sideTool('add', 'New guideline', 'notepad-add', () => togglePadNew(true, true)), Panes.tool('notepads', null, 32)]));
  $('#side-head').append(
    sideBar('Explorer', [sideTool('note_add', 'New File', 'files-add'), sideTool('create_new_folder', 'New Folder', 'files-folder'),
      withId(sideMenuTool('more_vert', 'More actions', 'files-more', () => [
        { label: 'Refresh', icon: 'refresh', shortcut: Shortcuts.inMenu('refresh'), value: 'refresh', onClick: () => Panes.reload('files') },
        { label: 'Collapse All', icon: 'unfold_less', value: 'collapse', disabled: !openFolders().length, onClick: () => openFolders().reverse().forEach((r) => r.click()) }]),
      null, { 'data-reloads': 'files' })], 'code'),
    sideBar('Context', [contextNew], 'notes'),
    sideBar('Skills', [sideMenuTool('download', 'Import skills', 'skills-import-open', () => [
      { label: 'From Claude Code', icon: 'terminal', value: 'claude', onClick: () => Settings.open('import') },
      { label: 'From a folder', icon: 'folder_open', value: 'folder', shortcut: 'SKILL.md', onClick: importSkillFolder }])], 'skills'));
}

const tasksButton = () => M3.tooltip(withId(M3.iconButton({ icon: 'view_kanban', label: 'Task board', onClick: () => Board.toggle(true) }), 'tasks-open', { 'data-task-area': '' }), 'Task board');

function paintRail(tab, shown) {
  const rail = $('#activity nav');
  for (const b of rail.querySelectorAll('[data-id]')) Object.assign(b, { hidden: !shown.includes(b.dataset.id) }).dataset.sec = b.dataset.id;
  const sec = S.layout.activity === 'settings' ? 'settings' : S.layout.sideOpen ? tab : null;
  rail.setActive(sec === 'settings' || StartPage.on() ? null : sec);
  if (sec) document.body.dataset.sec = $('#panel').dataset.area = sec;
  else { delete document.body.dataset.sec; delete $('#panel').dataset.area; }
}
async function pressRail(id) {
  $('#activity nav').setActive(Layout.pick(S.layout, id).sideOpen && !StartPage.on() ? id : null);
  await M3.painted();
  showSideTab(id);
}
function railBadge(part, badge) {
  const slot = $(`#activity [data-badge="${part}"]`), appears = !!badge && !slot.childElementCount;
  slot.replaceChildren(...(badge ? [badge] : []));
  if (appears) M3.motion.pop(badge);
}


const BOARD = { kind: 'board', key: 'board' };
const Board = (() => {
  const isOpen = () => !!S.layout && !!Layout.groupOf(S.layout, BOARD.key);
  let read = { steps: [], tasks: [], archived_count: 0 }, archived = false, mine = false, oneTime = false, find = '', picked = null;
  const GROUPS = [['waiting', 'Needs you'], ['working', 'Working'], ['quiet', 'Not working'], ['one-time', 'One-time']];
  const chatState = (c) => ({ blocked: 'waiting', working: 'working', stopped: 'stopped', unknown: 'unknown' }[c.state] || 'idle');
  function groupOf(t) {
    const states = t.chats.map(chatState);
    if (t.waiting_for_you > 0 || states.includes('waiting')) return 'waiting';
    return states.includes('working') ? 'working' : 'quiet';
  }
  const isHere = (t) => t.issue === S.info.issue;
  const moreItems = () => [read.archived_count > 0 && { value: 'archived', label: `Show archived (${read.archived_count})`, icon: 'inventory_2', selected: archived, onClick: flipArchived },
    { value: 'progress', label: 'Progress per task', icon: 'timeline', onClick: openIssues },
    { value: 'refresh', label: 'Refresh', icon: 'refresh', shortcut: Shortcuts.inMenu('refresh'), onClick: () => Panes.reload('tasks') }].filter(Boolean);
  const PANE = 'box-border flex min-h-0 min-w-0 flex-col overflow-y-auto rounded-large bg-surface-container';
  function frame(host) {
    const search = withId(M3.searchField({ placeholder: 'Search tasks', value: find, onChange: ({ text }) => { find = text.trim().toLowerCase(); paint(); } }), 'board-search', { class: 'w-64 max-w-1/3' });
    const more = withId(M3.iconButton({ icon: 'more_vert', label: 'More', onClick: () => M3.menu({ label: 'More', items: moreItems() }).open(more) }), 'board-more', { 'aria-haspopup': 'menu' });
    host.replaceChildren(M3.h('div', { id: 'board', 'data-task-area': '', class: 'relative flex min-h-0 min-w-0 flex-1 flex-col bg-surface font-sans' },
      M3.h('div', { class: 'flex shrink-0 flex-wrap items-center gap-2 py-2 pl-6 pr-3' }, M3.h('h2', { class: 'm-0 mr-2 text-title-large text-on-surface', text: 'Tasks' }),
        search, withId(M3.filterChip({ label: 'Needs you only', selected: mine, size: 'medium', onChange: (on) => { mine = on; paint(); } }), 'board-mine'), M3.h('span', { id: 'board-one-time', class: 'flex' }),
        M3.h('div', { class: 'ml-auto flex items-center gap-2' }, withId(M3.button({ label: 'New task', icon: 'add', size: 36, onClick: openNewTask }), 'board-new'), more)),
      M3.h('div', { class: '@container flex min-h-0 flex-1 flex-col px-3 pb-3' },
        M3.h('div', { 'data-loads': 'tasks', class: 'flex min-h-0 flex-1 flex-col gap-3 @2xl:flex-row' },
          M3.h('nav', { id: 'board-list', 'aria-label': 'Tasks', class: `${PANE} flex-1 gap-1 p-2 @2xl:max-w-md` }),
          M3.h('section', { id: 'board-details', 'aria-label': 'The picked task', class: `${PANE} flex-2 gap-6 p-6` })))));
  }
  async function load() {
    const r = await api.call('board');
    Panes.said('tasks', r?.ok ? '' : r?.error || 'The board could not be read.');
    if (!r?.ok) return;
    read = r;
    paint();
    StartPage.paint();
  }
  const matches = (t) => !find || [t.id, t.title, ...t.chats.flatMap((c) => [c.label, c.type])].some((w) => String(w || '').toLowerCase().includes(find));
  const progressOf = (issue) => openClicked({ kind: 'issue', key: `issue:${issue}`, issue });
  function pick(issue) {
    picked = issue;
    paint();
    $(`#board-${CSS.escape(issue)}`)?.focus();
  }
  const aboutOf = (t) => [t.chats.length && plural(t.chats.length, 'chat'), t.pull_requests?.length && plural(t.pull_requests.length, 'pull request')].filter(Boolean).join(', ');
  function oneTimeRow(t, selected, onClick) {
    return withId(M3.taskRow({ title: t.title, about: [aboutOf(t), t.chats.at(-1)?.first].filter(Boolean).join(' · '), oneTime: true, archived: t.archived, selected,
      daysLeft: t.deleted_at && Math.max(0, Math.ceil((t.deleted_at - Date.now()) / 86400000)), waiting: groupOf(t) === 'waiting', running: groupOf(t) === 'working', onClick }), null, { 'data-board-task': t.issue });
  }
  function row(t, on) {
    if (t.one_time) return withId(oneTimeRow(t, on, () => pick(t.issue)), `board-${t.issue}`);
    const about = aboutOf(t);
    return withId(M3.taskRow({ title: t.title, path: t.title === t.id && t.cwd, about, at: t.at, archived: t.archived, selected: on, waiting: groupOf(t) === 'waiting', running: groupOf(t) === 'working',
      onClick: () => pick(t.issue) }), `board-${t.issue}`, { 'data-board-task': t.issue });
  }
  const heading = (text) => M3.h('h3', { class: 'm-0 text-title-small-emphasized text-on-surface', text });
  function chatItem(t, c) {
    const [role, label] = SESSION_STATES[chatState(c)];
    return { icon: c.icon, ...(t.one_time ? { title: c.type || c.label, text: c.first } : { title: c.label, text: c.type }), badge: M3.statusBadge({ role, label, icon: null, small: true }), id: c.name,
      onClick: () => { if (!isHere(t)) return follow(t.issue); pickChat(c.name); showChat(); } };
  }
  const pullItem = (pr) => ({ icon: 'merge', title: new URL(pr.url).pathname.split('/')[2], text: `Pull request #${pr.number}`, badge: M3.icon('open_in_new', { size: 18, cls: 'text-on-surface-variant' }), id: pr.number, onClick: () => openLink(pr.url) });
  function details(t) {
    const part = (title, items, none) => M3.h('div', { class: 'flex flex-col gap-3' }, heading(title),
      items.length ? M3.segmentedList({ label: title, items }) : M3.h('span', { class: 'text-body-medium text-on-surface-variant', text: none }));
    const open = isHere(t) ? M3.button({ label: 'Open its progress', icon: 'timeline', variant: 'tonal', size: 36, onClick: () => progressOf(t.issue) })
      : M3.button({ label: t.one_time ? 'Open' : 'Open task', icon: 'open_in_new', variant: t.one_time ? 'tonal' : 'filled', size: 36, onClick: () => follow(t.issue) });
    const chats = part(t.one_time && t.chats.length ? plural(t.chats.length, 'chat') : 'Chats', t.chats.map((c) => chatItem(t, c)), 'No chats yet.');
    return [M3.h('div', { class: 'flex flex-wrap items-start gap-3' },
      M3.h('div', { class: 'flex min-w-48 flex-1 flex-col gap-1' },
        M3.h('div', { class: 'flex flex-wrap items-center gap-3' }, M3.h('h2', { class: 'm-0 text-balance text-headline-small text-on-surface', text: t.title }), t.one_time && oneTimeChip()),
        t.cwd && M3.h('span', { class: 'break-all text-body-medium text-on-surface-variant', text: Files.shortPath(t.cwd, S.info.home) }),
        t.deleted_at && M3.h('span', { id: 'board-deleted', class: 'text-body-medium text-on-surface', text: `Deleted on ${new Date(t.deleted_at).toLocaleDateString([], { day: 'numeric', month: 'long' })} unless you name it` })), withId(open, 'board-open')),
    chats,
    (!t.one_time || t.pull_requests?.length > 0) && part('Pull requests', (t.pull_requests || []).map(pullItem), 'None opened yet.'),
    t.one_time && M3.h('div', { class: 'flex flex-1 items-end justify-end gap-2' },
      withId(M3.button({ label: 'Delete now', icon: 'delete', variant: 'error', size: 36, disabled: isHere(t), onClick: () => taskDo(t.issue, 'remove') }), 'board-delete', { title: isHere(t) ? 'Open another task first' : null }),
      withId(M3.button({ label: 'Name this task…', icon: 'edit', size: 36, onClick: () => nameTask(t, t.chats.length) }), 'board-name'))].filter(Boolean);
  }
  function paint() {
    const list = $('#board-list');
    if (!list) return;
    const once = read.tasks.filter((t) => t.one_time).length;
    keyed($('#board-one-time'), [once, oneTime], () => once > 0 && M3.filterChip({ label: `One-time (${once})`, selected: oneTime, size: 'medium', onChange: flipOneTime }));
    const shown = read.tasks.filter((t) => (!t.one_time || oneTime) && (archived || !t.archived) && (!mine || groupOf(t) === 'waiting') && matches(t)).sort((a, b) => b.at - a.at);
    const on = shown.find((t) => t.issue === picked) || shown.find(isHere) || shown[0];
    const group = ([key, title]) => {
      const tasks = shown.filter((t) => (t.one_time ? 'one-time' : groupOf(t)) === key);
      return tasks.length && M3.h('section', { 'aria-label': title, class: 'flex flex-col gap-1' },
        M3.h('h3', { class: 'm-0 px-4 pb-1 pt-3 text-title-small-emphasized text-on-surface-variant', text: title }), ...tasks.map((t) => row(t, t === on)));
    };
    const { scrollTop } = list;
    list.replaceChildren(...(shown.length ? GROUPS.map(group).filter(Boolean) : [M3.h('div', { class: 'empty', text: 'No tasks here.' })]));
    list.scrollTop = scrollTop;
    $('#board-details').hidden = !on;
    $('#board-details').replaceChildren(...(on ? details(on) : []));
  }
  function flipArchived() {
    archived = !archived;
    paint();
  }
  async function follow(issue) {
    if (!await Docs.leaveOk()) return;
    prefs.boardNext = true;
    savePrefs();
    goToTask(issue);
  }
  function toggle(show = !isOpen()) {
    if (show) { Tabs.open(BOARD); refreshTasks(); return; }
    const g = isOpen() && Layout.groupOf(S.layout, BOARD.key);
    if (g) Tabs.close(BOARD.key, g.id);
  }
  function flipOneTime(on) {
    oneTime = on;
    paint();
  }
  function showOneTime() {
    flipOneTime(true);
    toggle(true);
  }
  function reopen() {
    if (!prefs.boardNext) return;
    delete prefs.boardNext;
    savePrefs();
    toggle(true);
  }
  Panes.reloads('tasks', () => refreshTasks());
  addEventListener('DOMContentLoaded', () => Tabs.register('board', { view: 'board', glyph: 'view_kanban', name: () => 'Tasks', title: () => 'Every task, its chats and its pull requests',
    icon: () => M3.icon('view_kanban', { size: 16, cls: 'text-task' }), paint: (t, { host }) => { frame(host); paint(); } }));
  return { toggle, isOpen, load, reopen, follow, progressOf, showOneTime, tasks: () => read.tasks, aboutOf, oneTimeRow, needsYou: (t) => groupOf(t) === 'waiting' };
})();

function wireShell() {
  $('#command-center').addEventListener('click', () => S.st && openTitleMenu());
  M3.onPress($('#activity'), (e) => { const b = e.target.closest('nav [data-id]'); if (b) pressRail(b.dataset.id); });
  $('#side-toggle').addEventListener('click', () => toggleSide());
  const had = (r) => (r.oldValue || '').split(' ').includes('current');
  new MutationObserver((recs) => {
    const won = recs.find((r) => !had(r) && r.target.classList.contains('current'))?.target;
    const lost = won && recs.find((r) => had(r) && !r.target.classList.contains('current') && r.target.closest('.group') === won.closest('.group'))?.target;
    if (lost?.isConnected) M3.motion.highlight(lost, won);
  }).observe($('#side'), { subtree: true, attributes: true, attributeFilter: ['class'], attributeOldValue: true });
  $('#panel-toggle').addEventListener('click', () => Panel.toggle());
  $('#panel-bar').append(withId(M3.iconButton({ icon: 'expand_less', label: 'Maximise the panel', onClick: () => setLayout({ ...S.layout, panelMax: !S.layout.panelMax }) }), 'panel-max'),
    withId(M3.iconButton({ icon: 'close', label: Shortcuts.say('Close the panel', 'panel'), onClick: () => Panel.toggle(false) }), 'panel-close'));
  $('#panel-tabs').addEventListener('click', (e) => { const t = e.target.closest('[data-panel]'); if (t) Panel.show(t.dataset.panel); });
  $('#panel-tabs').addEventListener('dragstart', (e) => {
    const t = e.target.closest?.(`[data-panel^="${SHELL_TAB}"]`);
    if (!t) return;
    const shell = shellName(t.dataset.panel);
    D.drag = { shell, open: ({ drop }) => shellToEditor(shell, drop.group, drop.at, drop.zone) };
    e.dataTransfer?.setData('application/x-sloth-row', '1');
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
