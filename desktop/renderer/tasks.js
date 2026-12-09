'use strict';

function taskState(t) {
  const s = { running: 'working', asks: 'waiting', stopped: 'stopped' }[t.state] || 'idle';
  return [...STATES[s], `s-${s}`];
}

async function refreshTasks() {
  const r = await api.tasks.list();
  Panes.said('tasks', r.error);
  if (r.error) return;
  announceTasks(r.tasks || []);
  S.tasks = r.tasks || [];
  paintTasks();
  if (Board.isOpen()) await Board.load();
}

function announceTasks(now) {
  const was = Object.fromEntries(S.tasks.map((t) => [t.issue, t.waiting || 0]));
  const t = now.find((x) => x.shown && !x.current && (x.waiting || 0) > (was[x.issue] ?? Infinity));
  if (!t) return;
  status(`${t.id} waits for you`, 'ok', { action: 'Open', ms: 8000, onAction: () => Docs.leaveOk().then((ok) => ok && api.tasks.switch(t.issue)) });
  api.notify(`${t.id}: waiting for you`, t.title || 'A session asks you something');
}

function paintTasks() {
  const listed = S.tasks.filter((t) => t.shown);
  keyed($('#grp-tasks'), listed.map((t) => [t.issue, t.state, t.current]), () => listed.map((t) => {
    const [mark, word, cls] = taskState(t);
    return M3.pressMorph(h('button', { class: `${QUICK_ROW} task-row${t.current ? ' current' : ''}`, 'data-task': t.issue, title: [t.title, t.cwd].filter(Boolean).join('\n') || t.id },
      h('span', { class: `dot-only ${cls}`, text: mark, title: word, 'aria-label': word }), h('span', { class: 'task-id w-28 shrink-0 truncate text-label-large-emphasized', text: t.id }),
      h('span', { class: 'min-w-0 flex-1 truncate text-body-small text-on-surface-variant', text: t.title || '' }),
      t.stage && M3.statusBadge({ role: t.current ? 'info' : 'neutral', label: t.stage, icon: null, small: true }), M3.icon('check', { size: 18, cls: t.current ? 'text-task' : 'invisible' })));
  }), true);
  if (!$('#tasks').hidden) paintTasksBox();
  repaintTaskTabs();
}

const TASKS_A_PAGE = 6;
function paintTasksBox() {
  const pages = Math.max(1, Math.ceil(S.tasks.length / TASKS_A_PAGE));
  S.taskPage = Math.min(S.taskPage, pages - 1);
  const from = S.taskPage * TASKS_A_PAGE, onPage = S.tasks.slice(from, from + TASKS_A_PAGE);
  $('#tasks-box').classList.toggle('paged', pages > 1);
  keyed($('#tasks-pages'), [S.taskPage, pages, S.tasks.length], () => (pages > 1 ? [
    iconBtn('chevron_left', { 'data-page': '-1', disabled: S.taskPage === 0 }, 'The page before'),
    `tasks ${from + 1} to ${from + onPage.length} of ${S.tasks.length}`,
    iconBtn('chevron_right', { 'data-page': '1', disabled: S.taskPage === pages - 1 }, 'The next page')] : []));
  keyed($('#tasks-list'), [onPage, S.taskAsk], () => onPage.map((t) => {
    const [mark, word, cls] = taskState(t), act = (name, icon, label) => iconBtn(icon, { 'data-act': name }, label);
    return h('div', { class: 'task-line', 'data-line': t.issue },
      h('div', { class: 'task-what' }, h('b', { text: t.id }), h('span', { class: cls, text: `${mark} ${word}` }), t.current ? h('span', { class: 'label', text: 'open here' }) : null,
        h('div', { class: 'label', text: [t.title, t.cwd].filter(Boolean).join(' · ') })),
      S.taskAsk === t.issue
        ? h('div', { class: 'task-acts ask' }, `Remove ${t.id}? Its notes, plan, attachments and saved secrets are deleted. The folder it works in is not touched.`, confirmBtns(`Yes, remove ${t.id}`, { 'data-act': 'remove' }, { 'data-act': 'keep' }))
        : h('div', { class: 'task-acts' }, !t.current && act('open', 'open_in_new', 'Open this task here'), act('logs', 'receipt_long', 'Show its log'), t.state === 'stopped' ? iconBtn('play_arrow', { 'data-act': 'resume' }, 'Resume this task') : iconBtn('stop', { 'data-act': 'stop' }, 'Stop this task. Everything is kept'),
          !t.current && (t.shown ? act('hide', 'visibility_off', 'Hide from the side bar') : act('show', 'visibility', 'Show in the side bar')), !t.current && iconBtn('delete', { 'data-act': 'ask' }, 'Remove this task')));
  }));
}

function toggleTasks(show) {
  $('#tasks').hidden = !show;
  if (!show) return;
  if (Board.isOpen()) Board.toggle(false);
  S.taskAsk = null;
  $('#tasks-said').textContent = '';
  paintTasksBox();
  Settings.presetChoices($('#task-preset'));
  $('#task-pick').focus();
  return refreshTasks();
}

const tasksSaid = (r) => { $('#tasks-said').className = r.ok ? 'ok' : 'bad'; $('#tasks-said').textContent = r.status || ''; };

async function onTasksClick(e) {
  const b = e.target.closest('button[data-act]'), issue = b?.closest('[data-line]')?.dataset.line, t = S.tasks.find((x) => x.issue === issue);
  if (!t) return null;
  const act = b.dataset.act;
  if (act === 'ask' || act === 'keep') { S.taskAsk = act === 'ask' ? issue : null; return paintTasksBox(); }
  if (act === 'open') return Docs.leaveOk().then((ok) => ok && api.tasks.switch(issue));
  if (act === 'logs') {
    if (t.current) { toggleTasks(false); return showPeek('coordinator'); }
    try { localStorage.setItem('sloth-open-screen', issue); } catch {}
    return Docs.leaveOk().then((ok) => ok && api.tasks.switch(issue));
  }
  if (act === 'hide' || act === 'show') await api.tasks.show(issue, act === 'show');
  else {
    S.taskAsk = null;
    $('#tasks-said').className = '';
    $('#tasks-said').textContent = `${t.id}: working on it…`;
    tasksSaid(await api.tasks[act](issue));
  }
  return refreshTasks();
}

async function pickTaskFolder() {
  const f = await api.tasks.pick();
  if (f) { S.newFolder = f; $('#task-folder').textContent = f; $('#task-id').focus(); }
}

async function startTask(e) {
  e.preventDefault();
  if (!S.newFolder) return tasksSaid({ ok: false, status: 'Choose the folder the task works in first.' });
  const preset = Settings.pickedPreset(), lack = S.startAnyway ? null : await api.call('settings_check', { preset });
  S.startAnyway = false;
  const missing = [...(lack?.missing_skills || []).map((s) => `skill ${s}`), ...(lack?.missing_tools || []).map((t) => `tool ${t}`)];
  if (missing.length) {
    $('#tasks-said').className = '';
    return $('#tasks-said').replaceChildren(h('div', { class: 'st-warn', role: 'alert' },
      h('span', { text: `Not on this computer: ${missing.join(', ')}. The team starts without them.` }),
      h('div', { class: 'flex justify-end gap-2' },
        withId(M3.button({ label: 'Cancel', variant: 'text', onClick: () => $('#tasks-said').replaceChildren() }), null, { 'data-start': 'cancel' }),
        withId(M3.button({ label: 'Start without them', onClick: (ev) => { S.startAnyway = true; startTask(ev); } }), null, { 'data-start': 'anyway' }))));
  }
  $('#tasks-said').className = '';
  $('#tasks-said').textContent = 'Starting the sessions there… this takes a few seconds.';
  const r = await api.tasks.new(S.newFolder, $('#task-id').value, preset);
  return r.ok ? null : tasksSaid(r);
}

const openNewTask = () => toggleTasks(true);

const taskOf = (issue) => S.tasks.find((t) => t.issue === issue);
const openIssue = (issue) => Tabs.open({ kind: 'issue', key: `issue:${issue}`, issue });
const openIssues = () => Tabs.open({ kind: 'issues', key: 'issues' });
const switchTask = (issue) => Docs.leaveOk().then((ok) => ok && api.tasks.switch(issue));
const waitChip = (t) => t.waiting > 0 && M3.statusBadge({ role: 'warn', label: 'Waiting for you', icon: 'front_hand', small: true });
const taskPage = (...kids) => h('div', { class: 'min-h-0 flex-1 overflow-y-auto bg-surface', 'data-task-area': '' }, h('div', { class: 'flex max-w-4xl flex-col gap-4 p-6 font-sans' }, ...kids));
const taskHead = (glyph, title, sub, ...end) => h('div', { class: 'flex items-center gap-3' }, M3.icon(glyph, { size: 24, cls: 'text-task' }),
  h('div', { class: 'flex min-w-0 flex-1 flex-col' }, h('h1', { class: 'm-0 truncate text-title-large-emphasized text-on-surface', text: title }),
    h('span', { class: 'text-body-small text-on-surface-variant', text: sub })), ...end);

function taskSteps(t) {
  const name = t.step_name || t.stage;
  if (!t.step_total) return name && M3.statusBadge({ role: 'neutral', label: name, icon: null, small: true });
  const i = t.step_index - 1, over = i >= t.step_total;
  return M3.segmentBar({ total: t.step_total, done: over ? t.step_total : i, now: over ? undefined : i, label: name });
}

function issueAction(t) {
  if (!t.current) return M3.button({ label: 'Open this task', icon: 'open_in_new', onClick: () => switchTask(t.issue) });
  if (S.stepsList?.issue === t.issue && S.stepsList.flow === 'chat') return M3.button({ label: 'Pick a kind and a size', icon: 'play_arrow', onClick: () => Tabs.open({ kind: 'start', key: 'start' }) });
  const now = stepList()?.find((s) => s.state === 'now'), role = now && now.id !== 'publish' && stepRole(now.id);
  return role ? M3.button({ label: `Open the ${now.name} session`, icon: 'open_in_new', onClick: () => showPeek(role) }) : null;
}

function paintIssue(issue, host) {
  const t = taskOf(issue);
  if (!t) return host.replaceChildren(taskPage(h('p', { class: 'm-0 text-body-medium text-on-surface-variant', text: 'This task is not in the list any more.' })));
  const steps = t.current && S.st && stepList(), name = t.step_name || t.stage;
  return host.replaceChildren(taskPage(taskHead('view_kanban', t.title || t.id, t.id),
    h('div', { class: 'flex items-start gap-4' },
      h('div', { class: 'min-w-0 flex-1' }, M3.card({ variant: 'filled', children: [h('div', { class: 'flex flex-col gap-2' },
        h('span', { class: 'flex items-center gap-2 text-label-large text-on-surface-variant' }, M3.icon('terminal', { size: 16 }), 'Steps'),
        steps ? M3.stepRail({ steps: railRows(steps) }) : taskSteps(t))] })),
      h('div', { class: 'flex w-80 shrink-0 flex-col items-start gap-3' },
        t.waiting > 0 ? M3.card({ variant: 'filled', children: [h('span', { class: 'flex items-center gap-2 text-title-small-emphasized text-on-surface' },
          M3.icon('front_hand', { size: 20, cls: 'text-secondary' }), `${plural(t.waiting, 'thing')} waiting for you`)] })
          : t.state === 'running' && name && M3.card({ variant: 'filled', children: [h('span', { class: 'flex items-center gap-2 text-title-small-emphasized text-on-surface' },
            M3.icon(M3.runningGlyph(), { size: 20, cls: 'text-primary' }), `${name} is running`)] }),
        issueAction(t)))));
}

function paintIssues(host) {
  const list = S.tasks.filter((t) => t.state !== 'stopped' && (t.step_total ? t.step_index <= t.step_total : t.step_name || t.stage));
  host.replaceChildren(taskPage(taskHead('timeline', 'Progress per task', `${list.filter((t) => !t.current).length} in the background`,
    withId(M3.iconButton({ icon: 'refresh', label: 'Refresh', onClick: (e) => M3.busyWhile(e.currentTarget, refreshTasks()) }), 'issues-refresh')),
  h('div', { class: 'flex flex-col gap-1' }, list.map((t) => M3.pressMorph(h('button', { type: 'button', 'data-issue': t.issue, onclick: () => openIssue(t.issue),
    class: 'state-layer m-0 grid w-full cursor-pointer grid-cols-3 items-center gap-4 rounded-medium border-0 bg-surface-container px-4 py-2 text-left font-sans' },
  h('span', { class: 'flex min-w-0 flex-col' }, h('span', { class: 'truncate text-label-large-emphasized text-on-surface', text: t.title || t.id }),
    h('span', { class: 'text-label-medium text-on-surface-variant', text: t.current ? `${t.id} · open here` : t.id })),
  taskSteps(t), h('span', { class: 'justify-self-end' }, waitChip(t) || M3.statusBadge({ ...(TASK_STATUS[t.state] || TASK_STATUS.idle), icon: null, small: true }))))))));
}

function repaintTaskTabs() {
  const key = JSON.stringify(S.tasks);
  if (key === S.taskTabsKey || !S.layout) return;
  S.taskTabsKey = key;
  for (const g of S.layout.groups) for (const t of g.tabs) if (t.kind === 'issue' || t.kind === 'issues') Tabs.repaint(t.key);
}

Tabs.register('issue', { view: 'issue', glyph: 'view_kanban', name: (t) => taskOf(t.issue)?.id || t.issue, title: (t) => taskOf(t.issue)?.title || t.issue,
  icon: () => M3.icon('view_kanban', { size: 16, cls: 'text-task' }), paint: (t, { host }) => paintIssue(t.issue, host) });
Tabs.register('issues', { view: 'issues', glyph: 'timeline', name: () => 'Progress per task', title: () => 'Where every task is: its step and what waits for you',
  icon: () => M3.icon('timeline', { size: 16, cls: 'text-task' }), paint: (t, { host }) => paintIssues(host) });

function wireTasks() {
  const taskId = M3.textField({ label: 'Task id (optional)', variant: 'filled', maxlength: 60 });
  $('#tasks-box').classList.add(...M3.DIALOG_PANEL.split(' '));
  $('#tasks-head').replaceWith(h('div', { class: 'flex items-center justify-between gap-3' }, M3.dialogHeader({ icon: 'task_alt', headline: 'Tasks' }),
    withId(M3.iconButton({ icon: 'close', label: 'Close (Esc)', onClick: () => toggleTasks(false) }), 'tasks-close')));
  $('#task-id').replaceWith(withId(taskId, null, { class: 'w-48' }));
  taskId.input.id = 'task-id';
  $('#task-pick').replaceWith(withId(M3.button({ label: 'Choose a folder…', icon: 'folder_open', variant: 'outlined', onClick: pickTaskFolder }), 'task-pick'));
  $('#task-start').replaceWith(withId(M3.button({ label: 'Start', icon: 'play_arrow', type: 'submit' }), 'task-start'));
  $('#grp-tasks').addEventListener('click', (e) => { const r = e.target.closest('[data-task]'); if (r && !r.classList.contains('current')) Docs.leaveOk().then((ok) => ok && api.tasks.switch(r.dataset.task)); });
  $('#task-manage').addEventListener('click', () => toggleTasks(true));
  $('#task-new').addEventListener('click', openNewTask);
  $('#task-form').addEventListener('submit', startTask);
  $('#tasks-list').addEventListener('click', onTasksClick);
  $('#tasks-pages').addEventListener('click', (e) => { const b = e.target.closest('[data-page]'); if (b) { S.taskPage += Number(b.dataset.page); paintTasksBox(); } });
  $('#tasks').addEventListener('mousedown', (e) => e.target === $('#tasks') && toggleTasks(false));
}
