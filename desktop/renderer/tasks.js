'use strict';
// The tasks of this app: the command center's list and the Tasks box. Loaded after app.js, whose names it uses.

// ---- tasks: the ones opened in this app (the title bar's command center, shell.js), and all of them (the Tasks box) ----
// A task's state said as a session's: [mark, words, class]. An unknown one reads as idle.
function taskState(t) {
  const s = { running: 'working', asks: 'waiting', stopped: 'stopped' }[t.state] || 'idle';
  return [...STATES[s], `s-${s}`];
}

async function refreshTasks() {
  const r = await api.tasks.list();
  Panes.said('tasks', r.error);
  if (r.error) return;
  S.tasks = r.tasks || [];
  paintTasks();
}

function paintTasks() {
  const listed = S.tasks.filter((t) => t.shown);
  keyed($('#grp-tasks'), listed.map((t) => [t.issue, t.state, t.current]), () => listed.map((t) => {
    const [mark, word, cls] = taskState(t);
    return h('button', { class: `${QUICK_ROW} task-row${t.current ? ' current' : ''}`, 'data-task': t.issue, title: [t.title, t.cwd].filter(Boolean).join('\n') || t.id },
      h('span', { class: `dot-only ${cls}`, text: mark, title: word, 'aria-label': word }), h('span', { class: 'task-id w-28 shrink-0 truncate text-label-large-emphasized', text: t.id }),
      h('span', { class: 'min-w-0 flex-1 truncate text-body-small text-on-surface-variant', text: t.title || '' }),
      t.stage && M3.statusBadge({ role: t.current ? 'info' : 'neutral', label: t.stage, icon: null, small: true }), M3.icon('check', { size: 18, cls: t.current ? 'text-tertiary' : 'invisible' }));
  }), true);
  if (!$('#tasks').hidden) paintTasksBox();
}

const TASKS_A_PAGE = 6;
function paintTasksBox() {
  const pages = Math.max(1, Math.ceil(S.tasks.length / TASKS_A_PAGE));
  S.taskPage = Math.min(S.taskPage, pages - 1);
  const from = S.taskPage * TASKS_A_PAGE, onPage = S.tasks.slice(from, from + TASKS_A_PAGE);
  $('#tasks-box').classList.toggle('paged', pages > 1);  // with pages the box keeps one size, also on a short last page
  keyed($('#tasks-pages'), [S.taskPage, pages, S.tasks.length], () => (pages > 1 ? [
    iconBtn('back', { 'data-page': '-1', disabled: S.taskPage === 0 }, 'The page before'),
    `tasks ${from + 1} to ${from + onPage.length} of ${S.tasks.length}`,
    iconBtn('chevron', { 'data-page': '1', disabled: S.taskPage === pages - 1 }, 'The next page')] : []));
  keyed($('#tasks-list'), [onPage, S.taskAsk], () => onPage.map((t) => {
    const [mark, word, cls] = taskState(t), act = (name, icon, label) => iconBtn(icon, { 'data-act': name }, label);
    return h('div', { class: 'task-line', 'data-line': t.issue },
      h('div', { class: 'task-what' }, h('b', { text: t.id }), h('span', { class: cls, text: `${mark} ${word}` }), t.current ? h('span', { class: 'label', text: 'open here' }) : null,
        h('div', { class: 'label', text: [t.title, t.cwd].filter(Boolean).join(' · ') })),
      S.taskAsk === t.issue
        ? h('div', { class: 'task-acts ask' }, `Remove ${t.id}? Its notes, plan, attachments and saved secrets are deleted. The folder it works in is not touched.`, confirmBtns(`Yes, remove ${t.id}`, { 'data-act': 'remove' }, { 'data-act': 'keep' }))
        : h('div', { class: 'task-acts' }, !t.current && act('open', 'open', 'Open this task here'), act('logs', 'logs', 'Show its log'), t.state === 'stopped' ? iconBtn('play', { 'data-act': 'resume' }, 'Resume this task') : iconBtn('stop', { 'data-act': 'stop' }, 'Stop this task. Everything is kept'),
          !t.current && (t.shown ? act('hide', 'eye-off', 'Hide from the side bar') : act('show', 'eye', 'Show in the side bar')), !t.current && iconBtn('trash', { 'data-act': 'ask' }, 'Remove this task')));
  }));
}

function toggleTasks(show) {
  $('#tasks').hidden = !show;
  if (!show) return;
  if (Board.isOpen()) Board.toggle(false);
  S.taskAsk = null;
  $('#tasks-said').textContent = '';
  paintTasksBox();
  Settings.presetChoices($('#task-preset'));  // which preset the new task starts with
  $('#task-pick').focus();
  return refreshTasks();
}

const tasksSaid = (r) => { $('#tasks-said').className = r.ok ? 'ok' : 'bad'; $('#tasks-said').textContent = r.status || ''; };

async function onTasksClick(e) {
  const b = e.target.closest('button[data-act]'), issue = b?.closest('[data-line]')?.dataset.line, t = S.tasks.find((x) => x.issue === issue);
  if (!t) return null;
  const act = b.dataset.act;
  if (act === 'ask' || act === 'keep') { S.taskAsk = act === 'ask' ? issue : null; return paintTasksBox(); }
  if (act === 'open') return Docs.leaveOk() && api.tasks.switch(issue);  // the window loads again on that task
  if (act === 'logs') {  // the coordinator's own screen, here or after the window has changed to that task
    if (t.current) { toggleTasks(false); return showPeek('coordinator'); }
    try { localStorage.setItem('sloth-open-screen', issue); } catch { /* it opens on the chat instead */ }
    return Docs.leaveOk() && api.tasks.switch(issue);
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
  // what the team is meant to use but this computer lacks: said before anything starts, and the user decides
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
  return r.ok ? null : tasksSaid(r);  // started: the window loads again on the new task
}

// ---- the New task page: a task's folder made by the app, init_worktree's questions as a form ------------------------
// A saved group is a preset: its chip adds or takes away all its repositories. Each chosen repository's settings files
// are copied from a file (the saved default), pasted, or skipped.
const WT_ROOT_KEY = 'sloth-wt-root';
const WT_HOW = { copy: 'Copy from a file', paste: 'Paste it', skip: 'Skip' };
const NT = { groups: [], repos: [], chosen: [] };
const ntSection = (title, ...body) => h('section', { class: 'flex flex-col gap-3', 'aria-label': title }, h('h2', { class: 'm-0 text-title-small text-on-surface', text: title }), ...body);
const ntEmpty = (text) => h('p', { class: 'm-0 text-body-medium text-on-surface-variant', text });
const ntSaid = (text, bad = false) => { $('#nt-said').className = `text-body-medium ${bad ? 'text-error' : 'text-on-surface-variant'}`; $('#nt-said').textContent = text; };
const openNewTask = () => Tabs.open({ kind: 'newtask', key: 'newtask' });

// what the command is given: a group whose repositories are all chosen by its name, every other repository by its own
function ntSpec() {
  const whole = NT.groups.filter((g) => g.repos.length && g.repos.every((r) => NT.chosen.includes(r)));
  const inGroups = new Set(whole.flatMap((g) => g.repos));
  return [...whole.map((g) => g.name), ...NT.chosen.filter((r) => !inGroups.has(r))].join(',');
}

function paintNewTask(host) {
  const task = M3.textField({ variant: 'filled', label: 'Task name or Linear link', icon: 'link', maxlength: '200', placeholder: 'PLA-123 or https://linear.app/…/issue/PLA-123/…' });
  task.input.id = 'nt-task';
  host.replaceChildren(h('div', { class: 'min-h-0 flex-1 overflow-y-auto bg-surface', 'data-task-area': '' }, h('div', { class: 'flex max-w-2xl flex-col gap-6 p-6 font-sans' },
    h('div', { class: '-mx-4' }, M3.header({ title: 'New task', size: 'large', level: 1 })),
    task,
    ntSection('Repositories', h('div', { id: 'nt-groups', class: 'flex flex-wrap gap-2', role: 'group', 'aria-label': 'Saved groups' }),
      h('div', { id: 'nt-repos', class: 'flex flex-wrap items-center gap-2', 'aria-label': 'The chosen repositories' })),
    ntSection('Settings files', h('div', { id: 'nt-files', class: 'flex flex-col gap-1' })),
    h('div', { class: 'flex items-center justify-between' }, h('span', { class: 'text-body-medium text-on-surface', text: 'Start services' }),
      withId(M3.switchControl({ selected: true, label: 'Start the services when ready' }), 'nt-services')),
    h('div', { class: 'flex items-center gap-3' }, withId(M3.button({ label: 'Choose the folder that holds tasks', icon: 'folder_open', variant: 'outlined', size: 40, onClick: pickWorktreeRoot }), 'nt-root-pick'),
      h('span', { id: 'nt-root', class: 'min-w-0 truncate text-body-medium text-on-surface-variant' })),
    h('div', { class: 'flex items-center gap-4 pt-4' }, withId(M3.button({ label: 'Start', icon: 'play_arrow', size: 40, onClick: makeTask }), 'nt-start'),
      h('span', { id: 'nt-said', role: 'status' })))));
  loadNewTask();
}

async function loadNewTask() {
  const p = await api.worktree.presets();
  Object.assign(NT, { groups: p.groups || [], repos: p.repos || [], chosen: [...(p.groups?.[0]?.repos || [])] });
  if (!S.wtRoot) try { S.wtRoot = localStorage.getItem(WT_ROOT_KEY); } catch { /* asked for instead */ }
  $('#nt-root').textContent = S.wtRoot || 'not chosen yet';
  paintRepos();
}

async function pickWorktreeRoot() {
  const f = await api.tasks.pick();
  if (!f) return;
  S.wtRoot = f; $('#nt-root').textContent = f;
  try { localStorage.setItem(WT_ROOT_KEY, f); } catch { /* chosen again next time */ }
}

function chooseRepos(names, on) {
  NT.chosen = on ? [...new Set([...NT.chosen, ...names])] : NT.chosen.filter((r) => !names.includes(r));
  paintRepos();
}

function paintRepos() {
  $('#nt-groups').replaceChildren(...NT.groups.map((g) => {
    const chip = withId(M3.filterChip({ label: g.name, selected: g.repos.every((r) => NT.chosen.includes(r)), onChange: (on) => chooseRepos(g.repos, on) }), null, { 'data-group': g.name });
    M3.tooltip(chip, g.repos.join(', '));
    return chip;
  }));
  const more = NT.repos.filter((r) => !NT.chosen.includes(r.name));
  const add = withId(M3.assistChip({ label: 'Add', icon: 'add', disabled: !more.length,
    onClick: () => M3.menu({ label: 'Add a repository', items: more.map((r) => ({ label: r.name, icon: 'folder', onClick: () => chooseRepos([r.name], true) })) }).open(add) }), 'nt-add');
  $('#nt-repos').replaceChildren(...NT.chosen.map((name) => withId(M3.inputChip({ label: name, icon: 'folder', onRemove: () => chooseRepos([name], false) }), null, { 'data-repo': name })), add);
  if (!NT.groups.length && !NT.repos.length) $('#nt-repos').replaceChildren(ntEmpty('No repositories or groups saved yet.'));
  loadNewTaskFiles();
}

function settingsFileRow(f) {
  const key = `${f.repo}/${f.file}`;
  const from = M3.textField({ label: 'File to copy, from the tasks folder', value: f.from || '' });
  const text = M3.textField({ label: 'Content, kept only in the task folder', rows: 3, mono: true });
  const choices = h('span', { class: 'flex gap-1', role: 'group', 'aria-label': `How to get ${key}` });
  const row = h('div', { class: 'nt-file flex flex-col gap-3 rounded-small bg-surface-container px-3 py-2', 'data-key': key },
    h('div', { class: 'flex items-center gap-3' }, h('span', { class: 'size-1.5 shrink-0 rounded-full bg-primary' }),
      h('span', { class: 'min-w-0 flex-1 truncate text-body-large text-on-surface', text: f.repo }),
      h('span', { class: 'rounded-extra-small bg-surface-container-highest px-2 py-1 font-mono text-code text-on-surface', text: f.file }), choices),
    from, text);
  const pick = (how) => {
    row.dataset.how = how;
    from.hidden = how !== 'copy';
    text.hidden = how !== 'paste';
    choices.replaceChildren(...Object.entries(WT_HOW).map(([v, label]) => withId(M3.filterChip({ label, selected: v === how, onChange: () => pick(v) }), null, { 'data-how': v })));
  };
  pick(f.from ? 'copy' : 'skip');
  row.answer = () => ({ copy: { from: from.input.value }, paste: { text: text.input.value }, skip: 'skip' })[row.dataset.how];
  return row;
}

async function loadNewTaskFiles() {
  const spec = ntSpec(), files = spec ? await api.worktree.files(spec) : [];
  if (spec !== ntSpec()) return;
  const rows = (Array.isArray(files) ? files : []).map(settingsFileRow);
  $('#nt-files').replaceChildren(...(rows.length ? rows : [ntEmpty('Choose repositories first; their settings files are asked here.')]));
}

async function makeTask() {
  const files = Object.fromEntries([...document.querySelectorAll('#nt-files .nt-file')].map((row) => [row.dataset.key, row.answer()]));
  ntSaid('Making the task\'s folder (worktrees, settings files, installs), then starting the sessions… this can take minutes.');
  const services = $('#nt-services').getAttribute('aria-checked') === 'true';
  const r = await api.tasks.make({ task: $('#nt-task').value, repos: ntSpec(), files, services, root: S.wtRoot, preset: Settings.pickedPreset() });
  return r.ok ? null : ntSaid(r.status || '', true);  // made: the window loads again on the new task
}

Tabs.register('newtask', { view: 'newtask', name: () => 'New task', title: () => 'A new task\'s folder: a worktree per repository', glyph: 'add_task', icon: () => M3.icon('add_task', { size: 16, cls: 'text-task-primary' }), paint: (t, { host }) => paintNewTask(host) });

function wireTasks() {
  $('#task-pick').replaceWith(withId(M3.button({ label: 'Choose a folder…', icon: 'folder_open', variant: 'outlined', onClick: pickTaskFolder }), 'task-pick'));
  $('#task-start').replaceWith(withId(M3.button({ label: 'Start', icon: 'play_arrow', type: 'submit' }), 'task-start'));
  $('#task-make').replaceWith(withId(M3.button({ label: 'Or make its folder: a worktree per repository', icon: 'add_task', variant: 'text', onClick: () => { toggleTasks(false); openNewTask(); } }), 'task-make'));
  addEventListener('focus', refreshTasks);
  $('#grp-tasks').addEventListener('click', (e) => { const r = e.target.closest('[data-task]'); if (r && !r.classList.contains('current') && Docs.leaveOk()) api.tasks.switch(r.dataset.task); });
  $('#task-manage').addEventListener('click', () => toggleTasks(true));
  $('#task-new').addEventListener('click', openNewTask);
  $('#task-form').addEventListener('submit', startTask);
  $('#tasks-list').addEventListener('click', onTasksClick);
  $('#tasks-close').addEventListener('click', () => toggleTasks(false));
  $('#tasks-pages').addEventListener('click', (e) => { const b = e.target.closest('[data-page]'); if (b) { S.taskPage += Number(b.dataset.page); paintTasksBox(); } });
  $('#tasks').addEventListener('mousedown', (e) => e.target === $('#tasks') && toggleTasks(false));
}
