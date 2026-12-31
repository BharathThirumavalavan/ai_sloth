'use strict';

const taskName = (t) => t.title || t.id;

const tasksHere = () => S.tasks.filter((t) => t.shown && !t.one_time && t.cwd === S.st?.cwd).sort((a, b) => b.at - a.at);

async function refreshTasks() {
  const r = await api.tasks.list();
  Panes.said('tasks', r.error);
  if (r.error) return;
  announceTasks(r.tasks || []);
  S.tasks = r.tasks || [];
  repaintTaskTabs();
  if (Board.isOpen() || StartPage.on()) await Board.load();
}

function announceTasks(now) {
  const was = Object.fromEntries(S.tasks.map((t) => [t.issue, t.waiting || 0]));
  const t = now.find((x) => x.shown && !x.current && (x.waiting || 0) > (was[x.issue] ?? Infinity));
  if (!t) return;
  status(`${taskName(t)} waits for you`, 'ok', { action: 'Open', ms: 8000, onAction: () => switchTask(t.issue) });
  api.notify(`${taskName(t)}: waiting for you`, 'A session asks you something');
}

function openTitleMenu() {
  const { st } = S, folder = folderName(st), icon = (name) => M3.icon(name, { size: 18, cls: 'text-task' }), once = S.tasks.filter((t) => t.one_time).length;
  const row = (t) => ({ label: taskName(t), icon: icon('view_kanban'), value: t.issue, selected: t.current || null, shortcut: { waiting: 'Needs you', working: 'Working' }[taskLook(t)] || M3.ago(t.at),
    onClick: () => t.current || switchTask(t.issue) });
  withId(M3.menu({ label: 'Switch task', items: [
    ...(st.draft ? [] : [{ label: st.one_time ? 'Name this task…' : 'Rename task…', icon: icon('edit'), value: 'name',
      onClick: () => nameTask({ issue: st.issue, title: st.task || st.name, one_time: st.one_time }, (S.team?.chats || []).length) }, 'divider']),
    { heading: `Tasks in ${folder}` }, ...tasksHere().map(row),
    { label: 'New task…', icon: icon('add'), value: 'new', onClick: () => openTaskForm({ folder: st.cwd }) }, 'divider',
    ...(once ? [{ label: 'One-time sessions', icon: 'timer', value: 'one-time', shortcut: String(once), onClick: Board.showOneTime }] : []),
    { label: 'New one-time session', icon: 'add', value: 'new-one-time', onClick: () => StartPage.open(st.cwd) }, 'divider',
    { label: 'Open another folder…', icon: 'folder_open', value: 'folder', onClick: () => api.tasks.pick().then(StartPage.open) },
  ] }), 'title-menu', { 'data-task-area': '', class: 'w-md' }).open($('#command-center'), { align: 'center' });
}

function nameTask(t, chats) {
  const name = dialogField('name-task-name', { label: 'Name or issue', value: t.one_time ? '' : t.title, maxlength: '300', onInput: (v) => { save.disabled = !v.trim(); } });
  const said = dialogError('name-task-said'), moved = chats ? `${chats === 1 ? 'The chat' : `All ${chats} chats`} and the notes move` : 'The notes move';
  const run = async () => {
    if (save.disabled) return;
    save.disabled = true;
    const r = await api.tasks.name(t.issue, name.input.value.trim());
    save.disabled = false;
    if (!r.ok) { said.textContent = r.status; return; }
    d.closeDialog();
    refreshState(true);
    refreshTasks();
  };
  const save = withId(M3.button({ label: 'Save', size: 36, disabled: true, onClick: run }), 'name-task-save');
  const d = M3.dialog({ headline: t.one_time ? 'Name this task' : 'Rename task', onClose: () => d.remove(),
    actions: [M3.button({ label: 'Cancel', variant: 'text', size: 36, onClick: () => d.closeDialog() }), save] });
  d.panel.lastChild.before(h('div', { class: 'flex flex-col gap-4' }, name,
    t.one_time && h('p', { class: 'm-0 text-body-medium text-on-surface', text: `${moved} under this name, and it is no longer deleted after 30 days.` }), said));
  withId(d.panel, 'name-task', { 'data-task-area': '' });
  name.input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); run(); } });
  d.openDialog();
  name.input.select();
}

async function taskDo(issue, act) {
  const t = S.tasks.find((x) => x.issue === issue);
  if (!t) return null;
  if (act === 'remove' && !await M3.choose({ icon: 'delete', headline: 'Remove this task?', body: `${taskName(t)}: its notes, plan, attachments, saved secrets and tools added only for it are deleted. The folder it works in is not touched.`,
    choices: [{ label: 'Cancel', variant: 'text', value: false }, { label: 'Yes, remove', variant: 'error', value: true }] })) return null;
  if (act === 'sessions') return t.current ? openSessions() : switchTask(issue);
  if (act === 'hide' || act === 'show') await api.tasks.show(issue, act === 'show');
  else {
    status(`${taskName(t)}: working on it…`);
    const r = await api.tasks[act](issue);
    status(r.status || '', r.ok ? 'ok' : 'bad');
  }
  return refreshTasks();
}

function taskMenu(t) {
  const item = (act, icon, label) => ({ icon, label, onClick: () => taskDo(t.issue, act) });
  return [item('sessions', 'dashboard', 'Show its sessions'), t.state === 'stopped' ? item('resume', 'play_arrow', 'Resume this task') : item('stop', 'stop', 'Stop this task. Everything is kept'),
    t.shown ? item('hide', 'visibility_off', 'Hide from the side bar') : item('show', 'visibility', 'Show in the side bar'),
    'divider', t.current ? { icon: 'delete', label: 'Remove task: open another task first', disabled: true } : item('remove', 'delete', 'Remove task…')];
}

const NEW = { folder: null, parked: null };
const newSaid = (text, cls = '') => { const el = $('#new-task-said'); if (el) { el.className = `text-body-medium ${cls}`; el.replaceChildren(text); } };

function paintNewTask(host) {
  const label = (text, more) => h('span', { class: 'text-title-medium-emphasized text-on-surface' }, text, more && h('span', { class: 'text-body-medium text-on-surface-variant', text: ` ${more}` }));
  const folder = M3.textField({ placeholder: '/full/path/to/the/code', value: NEW.folder || '', mono: true });
  folder.input.id = 'new-task-folder';
  folder.input.addEventListener('input', () => { NEW.folder = folder.input.value.trim() || null; });
  const name = M3.textField({ placeholder: 'Any name, or an issue such as ABC-123', value: NEW.parked?.text || '', maxlength: 300 });
  name.input.id = 'task-name';
  for (const field of [folder, name]) field.input.addEventListener('input', () => newSaid(''));
  const pick = (f) => { NEW.folder = f; folder.input.value = f; };
  const recent = h('div', { class: 'flex flex-wrap items-center gap-2 text-body-medium text-on-surface-variant', hidden: true }, 'Recent:');
  api.folders.recent().then((list) => {
    recent.hidden = !list.length;
    recent.append(...list.slice(0, 4).map((f) => withId(M3.button({ label: f.split('/').slice(-2).join('/'), variant: 'tonal', onClick: () => pick(f) }), null, { title: f, 'data-recent': f })));
  });
  host.replaceChildren(taskPage(
    h('div', {}, withId(M3.button({ label: 'Tasks', icon: 'arrow_back', variant: 'text', onClick: () => Board.toggle(true) }), 'new-task-back')),
    h('h1', { class: 'm-0 text-headline-small text-on-surface', text: 'New task' }),
    h('div', { class: 'flex max-w-3xl flex-col gap-3' }, label('1. Where is the code?'),
      h('div', { class: 'flex items-center gap-3' }, withId(folder, null, { class: 'flex-1' }),
        withId(M3.button({ label: 'Choose folder…', icon: 'folder_open', variant: 'outlined', onClick: async () => { const f = await api.tasks.pick(); if (f) pick(f); } }), 'task-pick')),
      recent),
    h('div', { class: 'flex max-w-3xl items-end gap-4' },
      h('div', { class: 'flex flex-1 flex-col gap-2' }, label('2. Name', NEW.parked ? '(from the parked list)' : '(optional)'), name),
      h('div', { class: 'flex w-64 flex-col gap-2' }, label('Setup'), h('span', { id: 'task-preset', 'aria-label': 'Preset the new task starts with' }))),
    h('div', { class: 'flex items-center gap-3' }, withId(M3.button({ label: 'Start task', icon: 'play_arrow', onClick: () => startTask() }), 'task-start'),
      withId(M3.button({ label: 'Cancel', variant: 'text', onClick: closeNewTask }), 'new-task-cancel')),
    h('div', { id: 'new-task-said', role: 'status', class: 'text-body-medium' })));
  Settings.presetChoices($('#task-preset'));
}

async function startTask(anyway = false) {
  if (!NEW.folder) return newSaid('Choose the folder the task works in first.', 'text-error');
  const preset = Settings.pickedPreset(), lack = anyway ? null : await api.call('settings_check', { preset });
  const missing = (lack?.missing_tools || []).map((t) => `tool ${t}`);
  if (missing.length) {
    return newSaid(h('div', { class: 'st-warn', role: 'alert' }, h('span', { text: `Not on this computer: ${missing.join(', ')}. The sessions start without them.` }),
      h('div', { class: 'flex justify-end gap-2' },
        withId(M3.button({ label: 'Cancel', variant: 'text', onClick: () => newSaid('') }), null, { 'data-start': 'cancel' }),
        withId(M3.button({ label: 'Start without them', onClick: () => startTask(true) }), null, { 'data-start': 'anyway' }))));
  }
  newSaid('Starting the sessions there… this takes a few seconds.');
  const r = await api.tasks.new(NEW.folder, $('#task-name').value, preset, { parked: NEW.parked });
  return r.ok ? null : newSaid(r.status || 'Not started.', 'text-error');
}

const closeNewTask = () => { const g = Layout.groupOf(S.layout, 'newtask'); if (g) Tabs.close('newtask', g.id); };
function openTaskForm({ parked = null, folder = null } = {}) {
  Object.assign(NEW, { folder, parked });
  Tabs.open({ kind: 'newtask', key: 'newtask' });
  Tabs.repaint('newtask');
}
const openNewTask = () => openTaskForm();
const openTaskWindow = (issue) => api.tasks.window(issue).then((r) => { if (!r.ok) say(r); });
const inNewWindow = (issue) => !taskOf(issue)?.current && { label: 'Open in new window', icon: 'select_window', onClick: () => openTaskWindow(issue) };

async function appMenu(anchor) {
  const recent = (await api.folders.recent()).slice(0, 4);
  M3.menu({ label: S.info?.app || 'ai_sloth', items: [
    { label: 'New task…', icon: 'add', onClick: openNewTask },
    { label: 'New window', icon: 'select_window', value: 'new-window', onClick: () => api.folders.start(S.st.cwd, true).then((r) => { if (!r.ok) say(r); }) },
    'divider',
    { label: 'Open folder…', icon: 'folder_open', onClick: () => api.tasks.pick().then(StartPage.open) },
    ...(recent.length ? [{ heading: 'Recent folders' }, ...recent.map((f) => ({ label: f.split('/').at(-1), icon: 'folder', detail: Files.shortPath(f, S.info.home), value: f, onClick: () => StartPage.open(f) }))] : []),
  ] }).open(anchor);
}

const taskOf = (issue) => S.tasks.find((t) => t.issue === issue);
const issueName = (issue) => (taskOf(issue) ? taskName(taskOf(issue)) : issue);
const openIssue = (issue) => Tabs.open({ kind: 'issue', key: `issue:${issue}`, issue });
const openIssues = () => Tabs.open({ kind: 'issues', key: 'issues' });
const goToTask = (issue) => M3.loadingOver($('#groups'), api.tasks.switch(issue).then((r) => { if (!r.ok) say(r); return r.reloads ? new Promise(() => {}) : r; }), `Opening ${issueName(issue)}…`);
const switchTask = (issue) => Docs.leaveOk().then((ok) => ok && goToTask(issue));
const waitChip = (t) => t.waiting > 0 && M3.statusBadge({ role: 'warn', label: 'Waiting for you', icon: 'front_hand', small: true });
const taskPage = (...kids) => h('div', { class: 'min-h-0 flex-1 overflow-y-auto bg-surface', 'data-task-area': '' }, h('div', { class: 'flex max-w-4xl flex-col gap-4 p-6 font-sans' }, ...kids));
const taskHead = (glyph, title, sub, ...end) => h('div', { class: 'flex items-center gap-3' }, M3.icon(glyph, { size: 24, cls: 'text-task' }),
  h('div', { class: 'flex min-w-0 flex-1 flex-col' }, h('h1', { class: 'm-0 truncate text-title-large-emphasized text-on-surface', text: title }),
    h('span', { class: 'text-body-small text-on-surface-variant', text: sub })), ...end);

const stepOf = (t) => t.step_name || t.stage;
const taskStep = (t) => stepOf(t) && M3.statusBadge({ role: 'neutral', label: stepOf(t), icon: null, small: true });

function paintIssue(issue, host) {
  const t = taskOf(issue);
  if (!t) return host.replaceChildren(taskPage(h('p', { class: 'm-0 text-body-medium text-on-surface-variant', text: 'This task is not in the list any more.' })));
  return host.replaceChildren(taskPage(taskHead('view_kanban', taskName(t), t.cwd || ''),
    h('div', { class: 'flex items-start gap-4' },
      h('div', { class: 'min-w-0 flex-1' }, M3.card({ variant: 'filled', children: [h('div', { class: 'flex flex-col gap-2' },
        h('span', { class: 'flex items-center gap-2 text-label-large text-on-surface-variant' }, M3.icon('terminal', { size: 16 }), 'Newest session'),
        taskStep(t) || h('span', { class: 'text-body-medium text-on-surface-variant', text: 'No session yet' }))] })),
      h('div', { class: 'flex w-80 shrink-0 flex-col items-start gap-3' },
        t.waiting > 0 ? M3.card({ variant: 'filled', children: [h('span', { class: 'flex items-center gap-2 text-title-small-emphasized text-on-surface' },
          M3.icon('front_hand', { size: 20, cls: 'text-secondary' }), `${plural(t.waiting, 'thing')} waiting for you`)] })
          : t.state === 'running' && stepOf(t) && M3.card({ variant: 'filled', children: [h('span', { class: 'flex items-center gap-2 text-title-small-emphasized text-on-surface' },
            M3.icon(M3.runningGlyph(), { size: 20, cls: 'text-primary' }), `${stepOf(t)} is running`)] }),
        t.current ? M3.button({ label: 'Open its sessions', icon: 'dashboard', onClick: openSessions })
          : M3.button({ label: 'Open this task', icon: 'open_in_new', onClick: () => switchTask(t.issue) })))));
}

function paintIssues(host) {
  const list = S.tasks.filter((t) => t.state !== 'stopped' && stepOf(t));
  host.replaceChildren(taskPage(taskHead('timeline', 'Progress per task', `${list.filter((t) => !t.current).length} in the background`,
    withId(M3.iconButton({ icon: 'refresh', label: 'Refresh', onClick: (e) => M3.busyWhile(e.currentTarget, refreshTasks()) }), 'issues-refresh')),
  h('div', { class: 'flex flex-col gap-1' }, list.map((t) => M3.pressMorph(h('button', { type: 'button', 'data-issue': t.issue, onclick: () => openIssue(t.issue),
    class: 'state-layer m-0 grid w-full cursor-pointer grid-cols-3 items-center gap-4 rounded-medium border-0 bg-surface-container px-4 py-2 text-left font-sans' },
  h('span', { class: 'flex min-w-0 flex-col' }, h('span', { class: 'truncate text-label-large-emphasized text-on-surface', text: taskName(t) }),
    t.current && h('span', { class: 'text-label-medium text-on-surface-variant', text: 'Open here' })),
  taskStep(t), h('span', { class: 'justify-self-end' }, waitChip(t) || M3.statusBadge({ role: SESSION_STATES[taskLook(t)][0], label: SESSION_STATES[taskLook(t)][1], icon: null, small: true }))))))));
}

function repaintTaskTabs() {
  const key = JSON.stringify(S.tasks);
  if (key === S.taskTabsKey || !S.layout) return;
  S.taskTabsKey = key;
  for (const g of S.layout.groups) for (const t of g.tabs) if (t.kind === 'issue' || t.kind === 'issues') Tabs.repaint(t.key);
}

Tabs.register('issue', { view: 'issue', glyph: 'view_kanban', name: (t) => issueName(t.issue), title: (t) => issueName(t.issue),
  icon: () => M3.icon('view_kanban', { size: 16, cls: 'text-task' }), paint: (t, { host }) => paintIssue(t.issue, host) });
Tabs.register('issues', { view: 'issues', glyph: 'timeline', name: () => 'Progress per task', title: () => 'Where every task is: its newest session and what waits for you',
  icon: () => M3.icon('timeline', { size: 16, cls: 'text-task' }), paint: (t, { host }) => paintIssues(host) });
Tabs.register('newtask', { view: 'newtask', glyph: 'add', name: () => 'New task', title: () => 'Start a new task: its folder and name',
  icon: () => M3.icon('add', { size: 16, cls: 'text-task' }), paint: (t, { host }) => paintNewTask(host) });
