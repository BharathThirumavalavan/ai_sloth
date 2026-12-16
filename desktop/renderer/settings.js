const labelled = (control, words, hooks) => h('label', { class: 'flex min-h-10 cursor-pointer items-center gap-3' }, withId(control, null, hooks), words);
const Settings = (() => {
  const SS = { data: null, page: 'part', preset: null, scope: 'all', draft: null, every: null, task: null, said: null, sub: null };
  const PAGES = [['part', 'Human intervention', 'back_hand'], ['steps', 'Steps', 'checklist'], ['connections', 'Connections', 'link']];
  const presetWords = (p) => p.words || p.name;
  const GROUP_WORDS = { changes: 'Changed files', secrets: 'Secrets', pad: 'Guidelines', files: 'Files', tasks: 'Tasks' };
  const KIND_LABELS = { implement: 'Starting work on a plan', commit: 'A commit', push: 'A push', 'pull-request': 'Opening a pull request', 'pull-request-edit': 'Changing a pull request\'s title and description' };
  const copy = (x) => JSON.parse(JSON.stringify(x));
  const edited = () => JSON.stringify({ draft: SS.draft, every: SS.every, task: SS.task });
  const dirty = () => !!SS.data && edited() !== SS.saved;
  function markSave() {
    const changed = dirty();
    if (SS.dotShown !== changed) { SS.dotShown = changed; Tabs.paint(); }
  }
  for (const kind of ['input', 'change', 'click']) document.addEventListener(kind, (e) => { if (e.target.closest?.('#view-settings')) queueMicrotask(markSave); });
  const cur = () => SS.data.presets.find((p) => p.name === SS.preset) || SS.data.presets[0];
  const hasTask = () => !!SS.data.task;

  function drafts() {
    const d = SS.data, p = cur();
    SS.preset = p.name;
    SS.draft = { connections: copy(p.connections || { tools: [] }) };
    const enforced = d.problem ? Object.fromEntries(d.kinds.map((k) => [k, 'ask'])) : d.permissions;
    SS.every = { default: d.default, side_bar: copy(d.side_bar), permissions: copy(enforced), pull_requests: copy(d.pull_requests), artifacts: copy(d.artifacts), session_command: d.session_command };
    SS.task = d.task ? { side_bar: copy(d.task.side_bar), permissions: copy(d.task.permissions) } : null;
    SS.saved = edited();
  }

  async function open(page) {
    SS.data = await api.call('settings_get');
    if (SS.data.error) return status(`Could not read the settings: ${SS.data.error}`, 'bad');
    if (Layout.groupOf(S.layout, 'settings') && dirty()) SS.page = page || SS.page;
    else {
      Object.assign(SS, { page: page || SS.page, sub: null, said: null, cat: null, step: null });
      if (!SS.data.presets.some((p) => p.name === SS.preset)) SS.preset = SS.data.task?.preset && SS.data.presets.some((p) => p.name === SS.data.task.preset) ? SS.data.task.preset : SS.data.default;
      drafts();
    }
    if (!S.layout.sideOpen) setLayout({ ...S.layout, sideOpen: true });
    go('settings');
  }

  async function act(action, data, then) {
    const r = await api.call('settings_do', { action, data });
    if (r.error) { SS.said = { ok: false, text: `Not saved: ${r.error}` }; return paint(); }
    SS.said = { ok: r.ok, text: r.status };
    status(r.status, r.ok ? 'ok' : 'bad');
    if (r.ok) {
      SS.data = r.settings;
      then?.();
      if (!SS.data.presets.some((p) => p.name === SS.preset)) SS.preset = SS.data.default;
      drafts();
      refreshState(true);
    }
    paint();
  }

  let ids = 0;
  function field(label, control, cls) {
    const id = `st-${++ids}`;
    control.id = id;
    return h('div', { class: `st-fld${cls ? ` ${cls}` : ''}` }, h('label', { for: id, text: label }), control);
  }
  const input = (value, on, attrs) => h('input', { class: 'st-in', value: value ?? '', spellcheck: 'false', ...attrs, oninput: (e) => on(e.target.value) });
  const select = (value, options, on, { variant = 'compact', icon, placeholder, disabled, ...attrs } = {}) =>
    withId(M3.dropdown({ value: value ?? '', options, variant, icon, placeholder, disabled, label: attrs['aria-label'], onChange: on }), null, { class: variant === 'compact' ? 'w-full' : null, ...attrs });
  const row = (i, parts, expanded, on) => M3.pressMorph(h('button', { class: `st-row${expanded ? ' open' : ''}`, type: 'button', 'aria-expanded': String(!!expanded), 'data-row': String(i), onclick: on }, parts));
  const btn = (label, onClick, hooks, variant = 'outlined') => withId(M3.button({ label, variant, onClick }), null, hooks);
  const tool = (icon, label, onClick, hooks, disabled) => withId(M3.iconButton({ icon, label, onClick, disabled }), null, hooks);
  const saveBar = (hint, on) => { SS.save = on; return h('div', { class: 'st-actions st-savebar' }, h('span', { class: 'st-hint', text: hint })); };
  const repaint = (change) => () => { change(); paint(); };
  function scopeSwitch(allWords) {
    if (!hasTask()) return null;
    const own = SS.data.task.own, part = { part: 'permissions', tasks: 'side_bar' }[SS.page];
    return h('div', { class: 'st-scope' }, M3.connectedGroup({ label: 'Where this applies', selected: SS.scope, options: [{ id: 'all', label: allWords }, { id: 'task', label: `This task only (${SS.data.task.id})` }],
      onChange: (v) => repaint(() => { SS.scope = v; })() }),
    SS.scope === 'task' ? h('span', { class: 'st-hint', text: own.includes(part) ? 'This task has its own.' : 'Same as every task until you save.' }) : null,
    SS.scope === 'task' && own.includes(part) ? tool('restart_alt', 'Reset to every task', () => act('task', { [part]: null }), { 'data-task-reset': part }) : null);
  }

  const have = (kind) => SS.data.installed?.[kind] || [];
  function chips(list, kind, what, locked) {
    const missing = (n) => !have(kind).includes(n);
    return h('div', { class: 'st-chips', 'data-chips': kind },
      list.map((n, i) => M3.tooltip(withId(M3.inputChip({ label: n, detail: missing(n) ? 'not installed' : null, warn: missing(n), onRemove: locked ? null : repaint(() => { list.splice(i, 1); }) }),
        null, { 'data-chip': n, 'data-missing': missing(n) ? '' : null }), missing(n) ? 'Not installed on this computer' : '')),
      locked ? null : addChip(kind, what, list));
  }
  function addChip(kind, what, list) {
    const more = have(kind).filter((n) => !list.includes(n));
    const add = withId(M3.button({ label: `Add ${what}`, icon: 'add', size: 32, disabled: !more.length,
      onClick: () => M3.menu({ label: `Add a ${what}`, items: more.map((n) => ({ label: n, value: n, onClick: repaint(() => { list.push(n); }) })) }).open(add) }), null, { 'data-add-chip': kind });
    return add;
  }

  function pagePart() {
    const mine = SS.scope === 'task' && SS.task ? SS.task.permissions : SS.every.permissions;
    const live = SS.data.kinds.filter((k) => mine[k] !== 'deny');
    return [pageHead('Human intervention', 'What a task may do without asking'), scopeSwitch('Every task'),
      h('div', { class: 'st-list' },
        row('kinds', [M3.icon('tune', { size: 20, cls: 'text-primary' }), h('span', { text: 'For each kind of approval' }), h('span', { class: 'st-v st-badge', 'data-level-words': '', text: live.length ? 'Asks you' : 'Nothing is allowed' })], SS.sub === 'kinds', repaint(() => { SS.sub = SS.sub === 'kinds' ? null : 'kinds'; })),
        SS.sub === 'kinds' ? [SS.data.kinds.map((k) => h('div', { class: 'st-row static' }, h('span', { text: KIND_LABELS[k] }),
          withId(M3.switchControl({ selected: mine[k] !== 'deny', label: `${KIND_LABELS[k]}: may ask you`, onChange: (on) => { mine[k] = on ? 'ask' : 'deny'; paint(); document.querySelector(`[data-kind="${k}"]`)?.focus(); } }), null, { 'data-kind': k }))),
        ] : null,
        h('div', { class: 'st-row static' }, M3.icon('lock', { size: 20, cls: 'text-warn-icon' }), h('span', { text: 'A push to a repository\'s main branch' }), M3.statusBadge({ role: 'warn', label: 'Always asks you', icon: 'shield' }))),
      saveBar('Can change while a task runs.', () => act(SS.scope === 'task' ? 'task' : 'every_task', { permissions: SS.scope === 'task' ? Object.fromEntries(Object.entries(mine).filter(([k, v]) => v !== SS.data.permissions[k])) : mine }))];
  }

  const HARNESS_TOOLS = ['Read', 'Grep', 'Glob', 'Edit', 'Write', 'Bash', 'Agent', 'WebSearch', 'WebFetch'];
  const NEW_STEP = { name: '', kind: 'builder', goal: '', pushes_back_when: [], instruction: [], custom_instruction: '', skills: [], mcp_tools: [], tools: ['Read', 'Grep', 'Glob'],
    app_tools: ['progress', 'push_back', 'handoff_read', 'handoff_write', 'add_word', 'decision_add'], model: '', effort: 'medium', may_change_code: false, checks: [], done_when: [] };
  const NEW_ID = '\0new';
  const stepTag = (r) => (r.removed ? ['Removed', 'neutral'] : r.edited ? ['Edited', 'info'] : r.made_by === 'user' ? ['Yours', 'success'] : ['Shipped', 'neutral']);
  const kindWords = (s) => (s.kind === 'app' ? 'Done by the app' : `${modelName(s.model) || 'No model'} · ${STEP_EFFORTS.find(([v]) => v === (s.effort || 'medium'))?.[1] || s.effort} effort`);
  const stem = (file) => file.replace(/\.(md|html)$/, '');
  const lines = (v) => v.split('\n').map((x) => x.trim()).filter(Boolean);

  async function loadCatalog() {
    const r = await api.call('steps_catalog');
    SS.cat = r.ok ? r : { error: r.error || r.status || 'The steps could not be read.' };
    paint();
  }
  function pickChips(field, items, { words = (x) => x, choices = [], add, onAdd, onRemove, locked = () => false, note = () => null }) {
    const more = choices.filter((c) => !items.includes(c));
    const button = withId(M3.button({ label: add, icon: 'add', variant: 'text', size: 28, disabled: !more.length,
      onClick: () => M3.menu({ label: add, items: more.map((c) => ({ label: words(c), value: c, onClick: () => onAdd(c) })) }).open(button) }), null, { 'data-add-chip': field });
    return h('div', { class: 'st-chips', 'data-chips': field },
      items.map((x) => withId(M3.inputChip({ label: words(x), detail: note(x), onRemove: locked(x) ? null : () => onRemove(x) }), null, { 'data-chip': x })), button);
  }
  const openStep = (r) => { SS.step = SS.step?.id === r.step.id ? null : { id: r.step.id, row: r, draft: copy(r.step), map: copy(SS.cat.guideline_steps), said: null }; paint(); };
  function newStep() {
    const used = {};
    for (const r of SS.cat.steps) if (r.step.model) used[r.step.model] = (used[r.step.model] || 0) + 1;
    const model = Object.keys(used).sort((a, b) => used[b] - used[a])[0] || '';
    SS.step = { id: null, isNew: true, row: null, draft: { ...copy(NEW_STEP), model }, map: copy(SS.cat.guideline_steps), said: null };
    paint();
    document.querySelector('#view-settings [data-step-editor="new"] input')?.focus();
  }

  async function saveStep() {
    const st = SS.step, s = { ...st.draft, name: st.draft.name.trim() };
    if (!s.name) { st.said = 'A step needs a name.'; return paint(); }
    if (st.isNew) s.id = s.name.toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-+|-+$/g, '');
    const r = await api.call('step_save', { step: s, new: !!st.isNew });
    if (!r.ok) { st.said = r.status || r.error; return paint(); }
    const files = Object.fromEntries(SS.cat.guidelines.map((g) => [stem(g), g]));
    for (const [g, ids] of Object.entries(st.map)) {
      const now = ids.map((x) => (x === NEW_ID ? s.id : x));
      if (JSON.stringify(now) === JSON.stringify(SS.cat.guideline_steps[g] || [])) continue;
      const done = await api.call('guideline_steps_set', { name: files[g], steps: now });
      if (!done.ok) status(done.status, 'bad');
    }
    status(r.status, 'ok');
    SS.step = null;
    return loadCatalog();
  }
  async function stepAction(r, call, ask) {
    if (ask && !(await M3.choose(ask))) return;
    const done = await call();
    say(done);
    if (done.ok) SS.step = null;
    await loadCatalog();
  }
  async function removeStep(r) {
    const id = r.step.id, had = Object.entries(SS.cat.guideline_steps).filter(([, ids]) => ids.includes(id)), files = SS.cat.guidelines;
    const done = await api.call('step_remove', { step: id });
    if (!done.ok) return say(done);
    SS.step = null;
    await loadCatalog();
    return status(done.status, 'ok', { action: 'Undo', ms: 10000, onAction: async () => {
      const { removed, ...s } = r.step;
      say(await api.call(r.made_by === 'user' ? 'step_save' : 'step_reset', { step: r.made_by === 'user' ? s : id }));
      for (const [g, ids] of had) await api.call('guideline_steps_set', { name: files.find((f) => stem(f) === g), steps: ids });
      await loadCatalog();
    } });
  }
  const askReset = (r) => stepAction(r, () => api.call('step_reset', { step: r.step.id }), { icon: 'restart_alt', headline: `Reset ${r.step.name} to the shipped step?`,
    body: 'Your changes to this step go, and ai_sloth\'s own version is used from its next session.', choices: [{ label: 'Cancel', value: false, variant: 'text' }, { label: 'Reset', value: true, variant: 'filled' }] });
  const putBack = (r) => stepAction(r, () => { const { removed, ...s } = r.step; return api.call('step_save', { step: s }); });

  function stepEditor() {
    const st = SS.step, s = st.draft, r = st.row, cat = SS.cat, app = s.kind === 'app', me = st.id || NEW_ID;
    const redo = (change) => () => { change(); paint(); };
    const text = (key, label, value, on, opts) => withId(M3.textField({ label, value, onInput: on, ...opts }), null, { 'data-field': key });
    const listChips = (key, list, choices, add) => pickChips(key, list, { choices, add, onAdd: (x) => redo(() => list.push(x))(), onRemove: (x) => redo(() => list.splice(list.indexOf(x), 1))() });
    const skillChip = (n, own) => withId(M3.inputChip({ label: n, detail: own ? 'you install it' : null, onRemove: redo(() => { const l = own ? s.user_skills : s.skills; l.splice(l.indexOf(n), 1); }) }), null, { 'data-chip': n });
    const addSkill = withId(M3.iconButton({ icon: 'add', label: 'Add an installed skill', onClick: () => M3.menu({ label: 'Add a skill',
      items: cat.skills.filter((n) => !s.skills.includes(n)).map((n) => ({ label: n, value: n, onClick: redo(() => s.skills.push(n)) })) }).open(addSkill) }), null, { 'data-add-chip': 'skills' });
    const skills = withId(M3.chipField({ label: 'Skills', chips: [...s.skills.map((n) => skillChip(n, false)), ...(s.user_skills || []).map((n) => skillChip(n, true))], end: addSkill }), null, { 'data-chips': 'skills' });
    skills.input.placeholder = 'A skill you install yourself';
    skills.input.addEventListener('keydown', (e) => {
      const n = skills.input.value.trim();
      if (e.key !== 'Enter' || !n) return;
      e.preventDefault();
      const list = cat.skills.includes(n) ? s.skills : (s.user_skills ||= []);
      if (!list.includes(n)) list.push(n);
      paint();
      document.querySelector('#view-settings [data-chips="skills"] textarea')?.focus();
    });
    const reaching = cat.guidelines.filter((g) => !st.map[stem(g)] || st.map[stem(g)].includes(me));
    const guides = pickChips('guidelines', reaching, { words: stem, choices: cat.guidelines.filter((g) => st.map[stem(g)]), add: 'Add a guideline',
      note: (g) => (st.map[stem(g)] ? null : 'every step'), locked: (g) => !st.map[stem(g)] || st.map[stem(g)].join() === me,
      onAdd: (g) => redo(() => { st.map[stem(g)] = [...st.map[stem(g)], me]; })(), onRemove: (g) => redo(() => { st.map[stem(g)] = st.map[stem(g)].filter((x) => x !== me); })() });
    const models = [...new Set([s.model, ...cat.steps.map((x) => x.step.model)].filter(Boolean))];
    const more = r && withId(M3.iconButton({ icon: 'more_vert', label: 'More actions', onClick: () => M3.menu({ label: `Actions on ${r.step.name}`, items: [
      r.removed ? { label: 'Put back', icon: 'undo', value: 'put-back', onClick: () => putBack(r) } : { label: 'Remove', icon: 'delete', value: 'remove', onClick: () => removeStep(r) },
      r.edited && { label: 'Reset to shipped', icon: 'restart_alt', value: 'reset', onClick: () => askReset(r) }].filter(Boolean) }).open(more) }), null, { 'data-step-more': '' });
    return h('div', { class: 'st-edit flex flex-col gap-4', 'data-step-editor': st.id || 'new', onkeydown: (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) saveStep(); } },
      h('div', { class: 'flex gap-3' }, withId(text('name', 'Name', s.name, (v) => { s.name = v; }, { maxlength: 40 }), null, { class: 'min-w-0 flex-1' }),
        field('Kind', select(s.kind, app ? [['app', 'Done by the app']] : [['builder', 'Builder: thinks, may change code'], ['tester', 'Tester: runs cases, never changes code']],
          (v) => { s.kind = v; }, { disabled: app, 'aria-label': 'Kind' }), 'w-72')),
      text('goal', 'Goal', s.goal, (v) => { s.goal = v; }, { rows: 2 }),
      text('instruction', 'Instruction', [s.instruction].flat().join('\n\n'), (v) => { s.instruction = v.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean); }, { rows: 6 }),
      text('custom', 'Your own instructions', s.custom_instruction || '', (v) => { s.custom_instruction = v; }, { rows: 3 }),
      field('Skills', skills),
      field('Guidelines', guides),
      app ? null : h('div', { class: 'flex flex-col gap-2', 'data-permissions': '' }, h('span', { class: 'text-label-large-emphasized text-on-surface', text: 'Permissions' }),
        labelled(M3.switchControl({ selected: s.may_change_code, label: 'May change code', onChange: (v) => { s.may_change_code = v; } }), 'May change code', { 'data-may-change-code': '' }),
        field('Tools it may use', listChips('tools', s.tools, [...new Set([...HARNESS_TOOLS, ...cat.steps.flatMap((x) => x.step.tools || [])])], 'Add a tool')),
        field('ai_sloth tools', listChips('app-tools', s.app_tools, cat.app_tools, 'Add an ai_sloth tool'))),
      app ? null : h('div', { class: 'flex gap-3' },
        field('Model', select(s.model, models.map((m) => [m, m]), (v) => { s.model = v; }, { 'aria-label': 'Model' }), 'flex-1'),
        field('Effort', select(s.effort, SS.data.efforts.map((e) => [e, capital(e)]), (v) => { s.effort = v; }, { 'aria-label': 'Effort' }), 'flex-1')),
      text('done', 'Done when (one per line)', s.done_when.join('\n'), (v) => { s.done_when = lines(v); }, { rows: 3 }),
      st.said ? h('div', { class: 'st-said bad', role: 'alert', text: st.said }) : null,
      h('div', { class: 'st-actions' }, more, h('span', { class: 'ml-auto' }),
        withId(M3.button({ label: 'Cancel', variant: 'text', onClick: redo(() => { SS.step = null; }) }), null, { 'data-step-cancel': '' }),
        withId(M3.button({ label: 'Save', variant: 'filled', icon: 'check', onClick: saveStep }), null, { 'data-step-save': '' })));
  }

  function pageSteps() {
    const head = pageHead('Steps', 'Shipped with ai_sloth, edited by you, or yours.');
    if (!SS.cat) {
      if (!SS.catLoading) { SS.catLoading = true; loadCatalog().finally(() => { SS.catLoading = false; }); }
      return [head, M3.loadingBlock('Reading the steps…')];
    }
    if (SS.cat.error) return [head, h('div', { class: 'st-alert', role: 'alert', text: SS.cat.error })];
    return [head, SS.cat.problems.length ? h('div', { class: 'st-alert', role: 'alert', text: SS.cat.problems.join(' ') }) : null,
      h('div', { class: 'st-list', 'data-step-list': '' }, SS.cat.steps.flatMap((r) => {
        const [tag, role] = stepTag(r);
        return [withId(row(r.step.id, [h('b', { class: r.removed ? 'text-outline' : null, text: r.step.name || r.step.id }), tag === 'Shipped' ? null : M3.statusBadge({ role, label: tag, icon: null, small: true }),
          r.newer ? M3.statusBadge({ role: 'warn', label: 'Newer version', icon: 'update', small: true }) : null,
          h('span', { class: 'st-v', text: kindWords(r.step) })], SS.step?.id === r.step.id, () => openStep(r)), null, { 'data-step': r.step.id, 'data-tag': tag }),
        SS.step?.id === r.step.id ? stepEditor() : null];
      }), SS.step?.isNew ? stepEditor() : null),
      h('div', { class: 'st-actions' }, withId(M3.button({ label: 'Add a step', icon: 'add', variant: 'outlined', disabled: !!SS.step?.isNew, onClick: newStep }), null, { 'data-add': 'step' }))];
  }

  function pageTasks() {
    const e = SS.every, bar = SS.scope === 'task' && SS.task ? SS.task.side_bar : e.side_bar;
    const offered = (g) => g !== 'tasks', shown = bar.filter(offered), groups = SS.data.groups.filter(offered);
    const order = [...shown, ...groups.filter((g) => !bar.includes(g))];
    const shift = (g, by) => repaint(() => { const i = bar.indexOf(g), j = bar.indexOf(shown[shown.indexOf(g) + by]); [bar[i], bar[j]] = [bar[j], bar[i]]; });
    const sideBar = h('div', { class: 'st-groups' }, order.map((g) => {
      const on = bar.includes(g), i = shown.indexOf(g);
      return h('div', { class: `flex items-center gap-2 ${on ? 'text-on-surface' : 'text-on-surface-variant'}` },
        labelled(M3.checkbox({ checked: on, label: GROUP_WORDS[g], onChange: repaint(() => { if (on) bar.splice(bar.indexOf(g), 1); else bar.push(g); }) }), GROUP_WORDS[g], { 'data-group-toggle': g }),
        on ? h('span', { class: 'ml-auto flex gap-1' }, tool('keyboard_arrow_up', `Move ${GROUP_WORDS[g]} up`, shift(g, -1), {}, i === 0),
          tool('keyboard_arrow_down', `Move ${GROUP_WORDS[g]} down`, shift(g, 1), {}, i === shown.length - 1)) : null);
    }));
    const pr = e.pull_requests;
    return [pageHead('Tasks', 'For every task.'), scopeSwitch('Every task'),
      h('div', { class: 'st-list' },
        h('div', { class: 'st-row static' }, h('span', { text: 'New tasks start with' }),
          select(e.default, SS.data.presets.map((p) => [p.name, presetWords(p)]), (v) => { e.default = v; }, { variant: 'pill', 'aria-label': 'New tasks start with', 'data-default': '' })),
        row('bar', [h('span', { text: 'Side bar shows' }), h('span', { class: 'st-v st-pill', text: `${shown.length} of ${groups.length} groups` })], SS.sub === 'bar', repaint(() => { SS.sub = SS.sub === 'bar' ? null : 'bar'; })),
        SS.sub === 'bar' ? sideBar : null,
        row('pr', [h('span', { text: 'Pull requests shown for a task' }), h('span', { class: 'st-v st-pill', text: pr.match_task_id ? 'Ones that name the task' : 'Only ones made in the task' })], SS.sub === 'pr', repaint(() => { SS.sub = SS.sub === 'pr' ? null : 'pr'; })),
        SS.sub === 'pr' ? h('div', { class: 'st-edit' },
          labelled(M3.switchControl({ selected: pr.match_task_id, label: 'Pull requests that name the task', onChange: (on) => { pr.match_task_id = on; } }), 'Pull requests that name the task'),
          h('div', { class: 'st-grid3' },
            field('Pull requests opened during the task', select(pr.made_in_task, [['mine', 'Only mine'], ['anyone', 'Anyone\'s'], ['off', 'None']], (v) => { pr.made_in_task = v; })),
            field('Branches to leave out', input(pr.ignore_branches.join(', '), (v) => { pr.ignore_branches = v.split(',').map((x) => x.trim()).filter(Boolean); }, { class: 'st-in mono' }), 'wide'))) : null,
        h('div', { class: 'st-row static' }, h('span', { text: 'Keep links to the pages a task makes' }),
          M3.switchControl({ selected: e.artifacts.record, label: 'Keep links to the pages a task makes', onChange: (on) => { e.artifacts.record = on; } })),
        h('div', { class: 'st-row static' }, h('span', { text: 'Sessions start with' }),
          select(e.session_command, [['claude', 'claude'], ['ccs claude', 'ccs claude']], (v) => { e.session_command = v; }, { variant: 'pill', 'aria-label': 'Sessions start with', 'data-session-command': '' }))),
      saveBar('', async () => {
          if (e.default !== SS.data.default) { const r = await api.call('settings_do', { action: 'default', data: { name: e.default } }); if (!r.ok) { SS.said = { ok: false, text: r.status }; return paint(); } }
          if (SS.scope !== 'task') return act('every_task', { side_bar: e.side_bar, pull_requests: pr, artifacts: e.artifacts, session_command: e.session_command });
          const r = await api.call('settings_do', { action: 'every_task', data: { pull_requests: pr, artifacts: e.artifacts, session_command: e.session_command } });
          if (!r.ok) { SS.said = { ok: false, text: r.status }; return paint(); }
          const words = 'Saved: the side bar for this task only, the rest for every task.';
          return act('task', { side_bar: bar }, () => { SS.said.text = words; status(words, 'ok'); });
        })];
  }

  function pageConnections() {
    const c = SS.draft.connections;
    return [pageHead('Connections', 'Outside services this preset may use.'),
      h('div', { class: 'st-list st-conn' },
        h('div', { class: 'st-row static flex-col items-start gap-2 py-3' }, field('Other tools', chips(c.tools, 'tools', 'tool'), 'w-full'))),
      saveBar('Applies to tasks you start next.', () => act('preset_save', { name: SS.preset, connections: c }))];
  }

  const COLOURS = [['primary', 'Primary'], ['secondary', 'Secondary'], ['tertiary', 'Tertiary'], ['background', 'Background']];
  const HEX = /^#[0-9a-f]{6}$/i;
  function applyTheme(theme = {}) {
    for (const [k] of COLOURS) {
      if (theme[k]) document.documentElement.style.setProperty(`--theme-${k}`, theme[k]);
      else document.documentElement.style.removeProperty(`--theme-${k}`);
    }
    if (isLight(theme.background)) document.documentElement.dataset.scheme = 'light';
    else delete document.documentElement.dataset.scheme;
    if (S.role) paintPeek();
  }
  function isLight(hex) {
    if (!HEX.test(hex || '')) return false;
    const lin = (i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * lin(1) + 0.7152 * lin(3) + 0.0722 * lin(5) > 0.216;
  }
  const colourOf = (k) => getComputedStyle(document.documentElement).getPropertyValue(`--theme-${k}`).trim();
  function pageAppearance() {
    const chosen = { ...SS.data.theme };
    const save = () => act('theme', chosen);
    const pick = (k, v) => {
      const ok = HEX.test(v);
      if (ok) { chosen[k] = v.toLowerCase(); applyTheme(chosen); }
      return ok;
    };
    const colourRow = ([k, words]) => {
      const picker = h('input', { type: 'color', value: colourOf(k), 'aria-label': words, 'data-colour': k, onchange: save,
        class: 'm-0 h-8 w-12 cursor-pointer rounded-small border-0 bg-transparent p-0' });
      const field = M3.textField({ value: colourOf(k), mono: true, maxlength: 7, onInput: (v) => { if (pick(k, v)) picker.value = v.toLowerCase(); } });
      const hex = withId(field.input, null, { 'aria-label': `${words}, hex`, 'data-hex': k });
      hex.addEventListener('change', save);
      picker.addEventListener('input', () => { pick(k, picker.value); hex.value = picker.value; });
      return h('div', { class: 'st-row static' }, h('span', { text: words }), h('span', { class: 'flex w-48 items-center gap-3' }, withId(field, null, { class: 'min-w-0 flex-1' }), picker));
    };
    const chip = M3.filterChip({ label: 'Tonal chip', selected: true, size: 'medium' }), bubble = M3.messageBubble({ from: 'user', content: 'Your chat message', align: 'center' });
    const preview = h('div', { class: 'flex items-center gap-4 overflow-x-auto rounded-large bg-surface p-4', 'data-preview': '' },
      M3.button({ label: 'Filled button' }), chip, M3.card({ variant: 'filled', title: 'A card', body: 'On the background' }), bubble);
    return [pageHead('Appearance'),
      h('div', { class: 'st-list' }, COLOURS.map(colourRow)), preview,
      h('div', { class: 'st-list' }, h('div', { class: 'st-row static' }, h('span', { text: 'Compact folders in Files' }),
        withId(M3.switchControl({ selected: prefs.compactFolders, label: 'Compact folders in Files', onChange: (on) => { prefs.compactFolders = on; savePrefs(); S.filesTree?.refresh(); } }), null, { 'data-compact-folders': '' })),
      h('div', { class: 'st-row static' }, h('span', { text: 'Desktop notifications' }),
        withId(M3.switchControl({ selected: prefs.desktopNotices !== false, label: 'Desktop notifications', onChange: (on) => { prefs.desktopNotices = on; savePrefs(); } }), null, { 'data-desktop-notices': '' }))),
      h('div', { class: 'st-actions' }, btn('Reset to default', () => { applyTheme(); act('theme', {}); }, { 'data-reset-theme': '' }))];
  }

  function paint() {
    if (!SS.data) return;
    if (!hasTask()) SS.scope = 'all';
    const usesPreset = SS.page === 'connections';
    const links = (pages, label) => M3.list({ label, selected: SS.page, items: pages.map(([id, words, icon]) => ({ id, label: words, icon, iconClass: id === 'tasks' ? 'text-task' : '' })),
      onSelect: (id) => { if (id !== SS.page) showPage(id); } });
    const showPage = (id) => { Object.assign(SS, { page: id, sub: null, said: null, scope: 'all', cat: null, step: null }); paint(); };
    const importButton = withId(M3.iconButton({ icon: 'download', label: 'Import from this device', variant: 'quiet', toggle: true, selected: SS.page === 'import', onClick: () => showPage('import') }), null, { 'data-import-open': '' });
    $('#side-settings').replaceChildren(h('div', { class: 'flex h-9 items-center gap-1 px-1' }, h('span', { class: 'flex-1 text-title-small-emphasized text-primary', text: 'Settings' }), importButton),
      field('Preset', select(SS.preset, SS.data.presets.map((p) => [p.name, presetWords(p) + (p.name === SS.data.default ? ' · new tasks' : '')]), (v) => { SS.preset = v; Object.assign(SS, { sub: null, said: null }); drafts(); paint(); },
        { 'aria-label': 'Preset', 'data-preset-pick': '', disabled: !usesPreset, title: usesPreset ? 'The preset these pages show' : 'This page is not about one preset' })),
      links(PAGES, 'Settings for a preset'),
      h('div', { class: 'st-menu-label px-2 pt-4 text-label-medium text-on-surface-variant', text: 'For every task' }), links([['tasks', 'Tasks', 'task_alt'], ['appearance', 'Appearance', 'palette'], ['lint', 'Lint', 'rule']], 'Settings for every task'));
    SS.save = null;
    $('#view-settings').replaceChildren(
      h('main', { class: 'st-main' }, h('div', { class: 'st-page' },
        SS.data.problem ? h('div', { class: 'st-alert', role: 'alert', text: `The settings file cannot be used as it is, so the usual settings show. ${SS.data.problem}` }) : null,
        { part: pagePart, steps: pageSteps, connections: pageConnections, tasks: pageTasks, appearance: pageAppearance, lint: LintSettings.page, import: ImportSettings.page }[SS.page](),
        SS.said ? h('div', { class: SS.said.ok ? 'st-said ok' : 'st-said bad', role: SS.said.ok ? 'status' : 'alert', text: SS.said.text }) : null)));
    const bar = $('#view-settings .st-savebar'), said = $('#view-settings .st-said');
    if (bar) bar.parentElement.append(bar);
    if (bar && said) bar.lastChild.replaceWith(said);
    markSave();
    Tabs.paint();
  }

  async function presetChoices(sel) {
    const d = await api.call('settings_get');
    if (d.error || !d.presets) return;
    const ok = d.presets.filter((p) => !p.problem), value = ok.some((p) => p.name === d.default) ? d.default : undefined;
    sel.replaceWith(withId(M3.dropdown({ label: sel.getAttribute('aria-label'), value, variant: 'pill', options: ok.map((p) => [p.name, presetWords(p)]) }), sel.id));
  }
  const pickedPreset = () => document.querySelector('#task-preset')?.value || null;

  return { open, paint, dirty, page: () => SS.page, canSave: () => dirty() && !!SS.save, save: () => SS.save?.(), presetChoices, pickedPreset, applyTheme };
})();
