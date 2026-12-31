'use strict';

const StartPage = (() => {
  let normal = null;
  const on = () => !TORN && !!(S.st ? S.st.draft : S.info?.draft) && !S.layout.groups.some((g) => g.tabs.length);
  const layout = () => Layout.layoutOf(null, { activity: 'code', sideOpen: true, sideWidth: prefs.sideW });

  async function open(folder) {
    if (!folder || !await Docs.leaveOk()) return;
    if (S.st.draft && folder === S.st.cwd) { setLayout(layout()); return; }
    const opened = api.folders.start(folder).then((r) => { if (!r.ok) say(r); return r.reloads ? new Promise(() => {}) : r; });
    M3.loadingOver($('#groups'), opened, `Opening ${Files.shortPath(folder, S.info.home)}…`);
  }

  async function readType() {
    const type = (await sessionTypes()).find((t) => t.id === 'normal');
    normal = { name: type?.name || 'Normal', ...typeDefaults(type || {}) };
    paintComposer();
    return normal;
  }

  async function begin() {
    if (S.opening) return false;
    const { name, model, effort, code } = normal || await readType();
    const r = await startChat(name, { model, effort, type: 'normal', code: code ? 'on' : 'off' });
    if (!r.ok) {
      if (on()) setLayout(layout());
      AccountRow.notStarted(r);
      return false;
    }
    await refreshState(true);
    refreshTasks();
    return true;
  }

  function tune(to) {
    Object.assign(normal, to);
    paintComposer();
  }

  function build(page) {
    page.append(h('div', { class: 'flex-1' }), h('div', { class: 'mx-auto box-border flex w-full max-w-2xl shrink-0 flex-col gap-6 p-6' },
      h('div', { class: 'flex flex-col gap-1' }, h('h1', { id: 'start-folder', class: 'm-0 break-words text-headline-small text-on-surface' }),
        h('span', { id: 'start-path', class: 'break-all text-body-medium text-on-surface-variant' })),
      h('div', { id: 'start-composer' }),
      h('div', { 'data-task-area': '', class: 'flex flex-col gap-2' }, h('div', { class: 'flex items-center justify-between' },
        h('h2', { class: 'm-0 text-title-small-emphasized text-on-surface-variant', text: 'Tasks in this folder' }),
        withId(M3.button({ label: 'New task', icon: 'add', variant: 'text', size: 32, onClick: () => openTaskForm({ folder: S.st?.cwd }) }), 'start-new-task')),
      h('div', { id: 'start-tasks' })),
      h('div', { id: 'start-once', class: 'empty:hidden' })), h('div', { class: 'flex-2' }));
    readType();
  }

  const taskItem = (t) => ({ icon: M3.icon('view_kanban', { size: 20, cls: 'shrink-0 text-task' }), title: t.title, text: Board.aboutOf(t), id: t.issue, onClick: () => switchTask(t.issue),
    badge: Board.needsYou(t) ? M3.statusBadge({ role: 'warn', label: 'Needs you', icon: 'front_hand' }) : h('span', { class: 'shrink-0 text-label-medium text-on-surface-variant', text: M3.ago(t.at) }) });

  function paintLists() {
    const of = (list) => { const issues = new Set(list.map((t) => t.issue)); return Board.tasks().filter((t) => issues.has(t.issue) && !t.archived).sort((a, b) => b.at - a.at); };
    const tasks = of(tasksHere()), once = of(S.tasks.filter((t) => t.one_time && t.cwd === S.st.cwd));
    keyed($('#start-tasks'), tasks, () => tasks.length > 0 && M3.segmentedList({ label: 'Tasks in this folder', items: tasks.map(taskItem) }));
    keyed($('#start-once'), once, () => once.length > 0 && M3.foldSection({ title: plural(once.length, 'one-time session'), icon: 'timer', open: !!$('#start-once details')?.open,
      body: once.map((t) => Board.oneTimeRow(t, false, () => switchTask(t.issue))) }));
  }

  function paint() {
    const here = on(), page = $('#page-start');
    if (here && !page.firstChild) build(page);
    if (here && S.st) {
      $('#start-folder').textContent = folderName(S.st);
      $('#start-path').textContent = Files.shortPath(S.st.cwd, S.info.home);
      paintLists();
    }
    const home = here ? $('#start-composer') : $('#chat-col');
    if ($('#composer').parentElement !== home) moveInto(home, $('#composer'), here ? null : $('#pane-edge'));
    paintCommandCenter();
  }

  return { on, open, layout, begin, paint, tune, picked: () => normal || {} };
})();
