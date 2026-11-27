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
  S.tasks = r.tasks || [];
  paintTasks();
}

function paintTasks() {
  const listed = S.tasks.filter((t) => t.shown);
  keyed($('#grp-tasks'), listed.map((t) => [t.issue, t.state, t.current]), () => listed.map((t) => {
    const [mark, word, cls] = taskState(t);
    return h('button', { class: `row task-row${t.current ? ' current' : ''}`, 'data-task': t.issue, title: [t.title, t.cwd].filter(Boolean).join('\n') || t.id },
      h('span', { class: 'task-id', text: t.id }), h('span', { class: 'ed-dir', text: t.title || '' }), h('span', { class: `right dot-only ${cls}`, text: mark, title: word, 'aria-label': word }));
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
  if (!show) return msg.focus();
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
      h('div', { class: 'st-actions' },
        h('button', { class: 'st-btn', type: 'button', 'data-start': 'cancel', text: 'Cancel', onclick: () => $('#tasks-said').replaceChildren() }),
        h('button', { type: 'button', 'data-start': 'anyway', text: 'Start without them', onclick: (ev) => { S.startAnyway = true; startTask(ev); } }))));
  }
  $('#tasks-said').className = '';
  $('#tasks-said').textContent = 'Starting the sessions there… this takes a few seconds.';
  const r = await api.tasks.new(S.newFolder, $('#task-id').value, preset);
  return r.ok ? null : tasksSaid(r);  // started: the window loads again on the new task
}

// ---- a new task's folder, made by the app (init_worktree's questions as a form) ------------------------------------
// 2: each saved group is a preset (its repositories in one tick), then the single repositories. 3: each chosen
// repository's settings files, copied from a file (the saved default), pasted, or skipped. 4: start the services.
const WT_ROOT_KEY = 'sloth-wt-root';
const wtChosen = () => [...document.querySelectorAll('#wt-repos input:checked')].map((i) => i.value);

async function loadWorktreePresets() {
  const p = await api.worktree.presets();
  const tick = (value, text, title) => h('label', { class: 'check', title }, h('input', { type: 'checkbox', value }), text);
  $('#wt-repos').replaceChildren(...(p.groups || []).map((g) => tick(g.name, `${g.name} (group)`, g.repos.join(', '))),
    ...(p.repos || []).map((r) => tick(r.name, r.name, `${r.url} (${r.base})${r.frontend ? ', the frontend' : ''}`)));
  if (!S.wtRoot) try { S.wtRoot = localStorage.getItem(WT_ROOT_KEY); } catch { /* asked for instead */ }
  $('#wt-root').textContent = S.wtRoot || 'not chosen yet';
}

async function loadWorktreeFiles() {
  const chosen = wtChosen();
  const files = chosen.length ? await api.worktree.files(chosen.join(',')) : [];
  $('#wt-files').replaceChildren(...(Array.isArray(files) ? files : []).map((f) => {
    const key = `${f.repo}/${f.file}`, how = h('select', { 'aria-label': `How to get ${key}` },
      ...[['copy', 'copy from a file'], ['paste', 'paste it'], ['skip', 'skip']].map(([v, t]) => h('option', { value: v, text: t })));
    const from = h('input', { spellcheck: 'false', value: f.from || '', placeholder: 'the file to copy, from the folder below' });
    const text = h('textarea', { spellcheck: 'false', placeholder: 'its content (kept only in the task folder, never shown again)' });
    how.value = f.from ? 'copy' : 'skip';
    const show = () => { from.hidden = how.value !== 'copy'; text.hidden = how.value !== 'paste'; };
    how.addEventListener('change', show); show();
    return h('div', { class: 'wt-file', 'data-key': key }, h('span', { text: key }), how, from, text);
  }));
}

async function makeTask() {
  const files = Object.fromEntries([...document.querySelectorAll('#wt-files .wt-file')].map((row) => {
    const how = row.querySelector('select').value;
    return [row.dataset.key, how === 'copy' ? { from: row.querySelector('input').value } : how === 'paste' ? { text: row.querySelector('textarea').value } : 'skip'];
  }));
  $('#tasks-said').className = '';
  $('#tasks-said').textContent = 'Making the task\'s folder (worktrees, settings files, installs), then starting the sessions… this can take minutes.';
  const r = await api.tasks.make({ task: $('#wt-task').value, repos: wtChosen().join(','), files, services: $('#wt-services').checked, root: S.wtRoot, preset: Settings.pickedPreset() });
  return r.ok ? null : tasksSaid(r);  // made: the window loads again on the new task
}

function wireTasks() {
  $('#wt-form').addEventListener('toggle', () => $('#wt-form').open && loadWorktreePresets());
  $('#wt-repos').addEventListener('change', loadWorktreeFiles);
  $('#wt-root-pick').addEventListener('click', async () => {
    const f = await api.tasks.pick();
    if (!f) return;
    S.wtRoot = f; $('#wt-root').textContent = f;
    try { localStorage.setItem(WT_ROOT_KEY, f); } catch { /* chosen again next time */ }
  });
  $('#wt-start').addEventListener('click', makeTask);
  addEventListener('focus', refreshTasks);
  $('#grp-tasks').addEventListener('click', (e) => { const r = e.target.closest('[data-task]'); if (r && !r.classList.contains('current') && Docs.leaveOk()) api.tasks.switch(r.dataset.task); });
  $('#task-manage').addEventListener('click', () => toggleTasks(true));
  $('#task-new').addEventListener('click', () => { toggleTasks(true); pickTaskFolder(); });
  $('#task-pick').addEventListener('click', pickTaskFolder);
  $('#task-form').addEventListener('submit', startTask);
  $('#tasks-list').addEventListener('click', onTasksClick);
  $('#tasks-close').addEventListener('click', () => toggleTasks(false));
  $('#tasks-pages').addEventListener('click', (e) => { const b = e.target.closest('[data-page]'); if (b) { S.taskPage += Number(b.dataset.page); paintTasksBox(); } });
  $('#tasks').addEventListener('mousedown', (e) => e.target === $('#tasks') && toggleTasks(false));
}
