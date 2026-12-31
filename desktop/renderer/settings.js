const labelled = (control, words, hooks) => h('label', { class: 'flex min-h-10 cursor-pointer items-center gap-3' }, withId(control, null, hooks), words);
const Settings = (() => {
  const SS = { data: null, page: 'part', preset: null, scope: 'all', draft: null, every: null, task: null, said: null, sub: null, past: [], shown: null };
  const PAGES = [['part', 'Human intervention', 'back_hand'], ['steps', 'Steps', 'checklist'], ['connections', 'Connections', 'link']];
  const presetWords = (p) => p.words || p.name;
  const KIND_LABELS = { implement: 'Starting work on a plan', commit: 'A commit', push: 'A push', 'pull-request': 'Opening a pull request', 'pull-request-edit': 'Changing a pull request\'s title and description' };
  const copy = (x) => JSON.parse(JSON.stringify(x));
  const edited = () => JSON.stringify({ draft: SS.draft, every: SS.every, task: SS.task });
  const dirty = () => !!SS.every && edited() !== SS.saved;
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
    SS.every = { default: d.default, permissions: copy(enforced), session_command: d.session_command };
    SS.task = d.task ? { permissions: copy(d.task.permissions) } : null;
    SS.saved = edited();
  }

  async function open(page) {
    SS.data = await api.call('settings_get');
    if (SS.data.error) return status(`Could not read the settings: ${SS.data.error}`, 'bad');
    if (!Layout.groupOf(S.layout, 'settings')) Object.assign(SS, { past: [], shown: null });
    if (Layout.groupOf(S.layout, 'settings') && dirty()) SS.page = page || SS.page;
    else {
      Object.assign(SS, { page: page || SS.page, sub: null, said: null, cat: null, step: null });
      if (!SS.data.presets.some((p) => p.name === SS.preset)) SS.preset = SS.data.task?.preset && SS.data.presets.some((p) => p.name === SS.data.task.preset) ? SS.data.task.preset : SS.data.default;
      drafts();
    }
    if (!S.layout.sideOpen) setLayout({ ...S.layout, sideOpen: true });
    if (S.view === 'settings') paint();
    go('settings');
  }

  const turnTo = (page) => Object.assign(SS, { page, sub: null, said: null, scope: 'all', cat: null, step: null });
  const pageBefore = () => SS.past.at(-1) || (SS.page === PAGES[0][0] ? null : PAGES[0][0]);
  function remember() {
    if (SS.shown && SS.shown !== SS.page) SS.past.push(SS.shown);
    SS.shown = SS.page;
  }
  function pageBack() {
    SS.shown = pageBefore();
    SS.past.pop();
    turnTo(SS.shown);
    paint();
  }

  async function act(action, data, then) {
    const r = await api.call('settings_do', { action, data });
    if (r.error) { SS.said = { ok: false, text: `Not saved: ${r.error}` }; return paint(); }
    SS.said = { ok: r.ok, text: r.status };
    status(r.status, r.ok ? 'ok' : 'bad');
    if (r.ok) {
      M3.motion.turn($('#settings-open .icon'));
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
  const select = (value, options, on, { variant = 'compact', icon, placeholder, disabled, ...attrs } = {}) =>
    withId(M3.dropdown({ value: value ?? '', options, variant, icon, placeholder, disabled, label: attrs['aria-label'], onChange: on }), null, { class: variant === 'compact' ? 'w-full' : null, ...attrs });
  const row = (i, parts, expanded, on) => M3.pressMorph(h('button', { class: `st-row${expanded ? ' open' : ''}`, type: 'button', 'aria-expanded': String(!!expanded), 'data-row': String(i), onclick: on }, parts));
  const btn = (label, onClick, hooks, variant = 'outlined') => withId(M3.button({ label, variant, onClick }), null, hooks);
  const tool = (icon, label, onClick, hooks, disabled) => withId(M3.iconButton({ icon, label, onClick, disabled }), null, hooks);
  const saveBar = (hint, on) => { SS.save = on; return h('div', { class: 'st-actions st-savebar' }, h('span', { class: 'st-hint', text: hint })); };
  const repaint = (change) => () => { change(); paint(); };
  function scopeSwitch(allWords) {
    if (!hasTask()) return null;
    const own = SS.data.task.own, part = 'permissions';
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
      onClick: () => M3.menu({ label: `Add a ${what}`, choices: true, items: more.map((n) => ({ label: n, value: n, onClick: repaint(() => { list.push(n); }) })) }).open(add) }), null, { 'data-add-chip': kind });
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

  const CLAUDE_TOOLS = [['From Claude Code', { Read: 'Read files', Grep: 'Search inside files', Glob: 'Find files by name', Edit: 'Change files', Write: 'Create files',
    Bash: 'Run commands (every session can)', Agent: 'Start helper agents', WebSearch: 'Search the web', WebFetch: 'Read a web page' }]];
  const APP_TOOLS = [
    ['Ask you on a card', { cases_card: 'Show the cases for you to approve', plan_card: 'Show the plan, and you pick a way', push_back: 'Say what is wrong with a choice and offer a better one',
      skill_request: 'Ask you to install a skill', request_throwaway: 'Ask for a throwaway branch to try something', lint_cant_fix: 'Ask about a lint finding it cannot fix' }],
    ['Keep track of the work', { progress: 'Update the "where we are" list', decision_add: 'Save a decision with its reason', add_word: 'Add words to the task\'s word list',
      evidence_add: 'Attach test evidence to a case', handoff_read: 'Read the previous step\'s handoff', handoff_write: 'Write a handoff for the next session' }],
    ['Documents and comments', { read: 'Read the task\'s documents', list: 'List the task\'s records', add_doc: 'Write a new document', update_doc: 'Replace a document\'s text',
      comment_add: 'Add a comment', comment_resolve: 'Mark a comment on a document resolved' }],
    ['Check the work', { browser: 'Test real screens in ai_sloth\'s browser', lint_run: 'Run the lint checks' }],
    ['Set up ai_sloth', { setup_list: 'See what is set up now', setup_find: 'Find what you already have on this computer', setup_import: 'Ask to bring over what it found',
      setup_add: 'Propose one addition', setup_test: 'Test an added tool server', setup_remove: 'Ask to remove an addition',
      setup_read: 'Read the guidelines, lint rules, session types and settings', setup_change: 'Ask to change one of them' }]];
  const NEW_STEP = { name: '', kind: 'builder', goal: '', pushes_back_when: [], instruction: [], custom_instruction: '', skills: [], mcp_tools: [], tools: ['Read', 'Grep', 'Glob', 'Bash'],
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
      onClick: () => M3.menu({ label: add, choices: true, items: more.map((c) => ({ label: words(c), value: c, onClick: () => onAdd(c) })) }).open(button) }), null, { 'data-add-chip': field });
    return h('div', { class: 'st-chips', 'data-chips': field },
      items.map((x) => withId(M3.inputChip({ label: words(x), detail: note(x), onRemove: locked(x) ? null : () => onRemove(x) }), null, { 'data-chip': x })), button);
  }
  const paintAt = (place) => { paint(); document.querySelector(`#view-settings ${place}`)?.focus(); };
  const stepRow = (id) => `[data-step="${id}"]`;
  const stepDraft = (row, draft) => ({ id: row?.step.id ?? null, isNew: !row, row, draft, map: copy(SS.cat.guideline_steps), said: null, open: new Set(), skillText: '' });
  const openStep = (r) => { SS.step = SS.step?.id === r.step.id ? null : stepDraft(r, copy(r.step)); paintAt(stepRow(r.step.id)); };
  function closeStep() {
    const { id, isNew } = SS.step;
    SS.step = null;
    paintAt(isNew ? '[data-add="step"]' : stepRow(id));
  }
  function newStep() {
    const used = {};
    for (const r of SS.cat.steps) if (r.step.model) used[r.step.model] = (used[r.step.model] || 0) + 1;
    const model = modelPick(Object.keys(used).sort((a, b) => used[b] - used[a])[0]) || '';
    SS.step = stepDraft(null, { ...copy(NEW_STEP), model });
    paintAt('[data-step-editor="new"] input');
  }

  async function saveStep() {
    const st = SS.step, s = { ...st.draft, name: st.draft.name.trim() };
    const typedIn = document.activeElement?.closest('[data-field]')?.dataset.field;
    if (!s.name) { st.said = 'A step needs a name.'; return paintAt('[data-field="name"] input'); }
    if (st.isNew) s.id = s.name.toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-+|-+$/g, '');
    const r = await api.call('step_save', { step: s, new: !!st.isNew });
    if (!r.ok) { st.said = r.status || r.error; return paintAt(typedIn ? `[data-field="${typedIn}"] :is(input, textarea)` : '[data-step-save]'); }
    const files = Object.fromEntries(SS.cat.guidelines.map((g) => [stem(g), g]));
    for (const [g, ids] of Object.entries(st.map)) {
      const now = ids.map((x) => (x === NEW_ID ? s.id : x));
      if (JSON.stringify(now) === JSON.stringify(SS.cat.guideline_steps[g] || [])) continue;
      const done = await api.call('guideline_steps_set', { name: files[g], steps: now });
      if (!done.ok) status(done.status, 'bad');
    }
    status(r.status, 'ok');
    SS.step = null;
    await loadCatalog();
    return paintAt(stepRow(s.id));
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
  const askDelete = (r) => stepAction(r, () => api.call('step_remove', { step: r.step.id }), { icon: 'delete', headline: `Delete ${r.step.name}?`,
    body: 'Sessions already using it keep it.', choices: [{ label: 'Cancel', value: false, variant: 'text' }, { label: 'Delete', value: true, variant: 'error' }] });

  function savedModelName(id) {
    const [, family, version] = /^claude-([a-z]+)-(\d+(?:-\d{1,2})?)(?=[-[]|$)/.exec(id) || [];
    return family ? `${capital(family)} ${version.replace('-', '.')}` : id;
  }
  function stepModels(saved) {
    if (!saved || MODELS.list.some((m) => m.id === saved)) return modelOptions();
    const own = savedModelName(saved), others = modelOptions().filter(([, name]) => name !== own);
    const starts = /\d/.test(modelName(saved)) && familyOf(saved) && others.length === MODELS.list.length ? ` · starts as ${modelName(saved)}` : '';
    return [[saved, own + starts], ...others];
  }
  const stepText = (key, label, value, on, opts) => withId(M3.textField({ label, value, onInput: on, ...opts }), null, { 'data-field': key });
  function stepBox(key, name, value, on, opts) {
    const box = stepText(key, null, value, on, opts);
    box.input.setAttribute('aria-label', name);
    return box;
  }
  const stepHint = (words) => h('p', { class: 'm-0 text-body-small text-on-surface-variant', text: words });
  const stepPart = (title, hint, ...body) => h('section', { class: 'flex flex-col gap-3', 'aria-label': title },
    h('div', { class: 'flex flex-col gap-1' }, h('h3', { class: 'm-0 text-title-small-emphasized text-on-surface', text: title }), stepHint(hint)), body);
  function stepFold(id, title, summary, hint, ...body) {
    const { open } = SS.step, words = h('span', { class: 'ml-2 text-label-medium text-on-surface-variant', text: summary() });
    const el = withId(M3.foldSection({ title: [title, words], body: [stepHint(hint), body], open: open.has(id) }), null, { 'data-fold-part': id });
    el.addEventListener('toggle', () => { if (el.open) open.add(id); else open.delete(id); });
    for (const kind of ['input', 'click']) el.addEventListener(kind, () => { words.textContent = summary(); });
    return el;
  }

  function toolTicks(key, groups, offered, allowed) {
    const names = [...new Set([...offered, ...allowed])], known = groups.flatMap(([, words]) => Object.keys(words));
    const tick = (name, words) => labelled(M3.checkbox({ checked: allowed.includes(name), label: words || name, onChange: (on) => { if (on) allowed.push(name); else allowed.splice(allowed.indexOf(name), 1); } }),
      h('span', { class: 'flex min-w-0 flex-col' }, h('span', { text: words || name }), words && h('span', { class: 'font-mono text-label-small text-on-surface-variant', text: name })), { 'data-chip': name });
    const rest = Object.fromEntries(names.filter((n) => !known.includes(n)).map((n) => [n, '']));
    return h('div', { class: 'flex flex-col gap-3', 'data-chips': key }, [...groups, ['Other', rest]].map(([title, words]) => {
      const rows = Object.keys(words).filter((n) => names.includes(n));
      return rows.length ? h('div', { role: 'group', 'aria-label': title }, h('div', { class: 'text-label-medium-emphasized text-on-surface-variant', text: title }),
        h('div', { class: 'st-tools' }, rows.map((n) => tick(n, words[n])))) : null;
    }));
  }
  function stepTools(s) {
    const fromClaude = [...Object.keys(CLAUDE_TOOLS[0][1]), ...SS.cat.steps.flatMap((x) => x.step.tools || [])];
    return stepFold('tools', 'Tools', () => `${s.tools.length} from Claude Code, ${s.app_tools.length} from ai_sloth`,
      'What the session can do by itself. While May change code is off, a change to the task\'s code is refused whatever is ticked here.',
      toolTicks('tools', CLAUDE_TOOLS, fromClaude, s.tools), toolTicks('app-tools', APP_TOOLS, SS.cat.app_tools, s.app_tools));
  }

  function stepSkills(st, s) {
    const mine = s.user_skills || [], typing = '[data-chips="skills"] textarea';
    const change = (then) => () => { then(); paintAt(typing); };
    const chip = (n, list, detail) => withId(M3.inputChip({ label: n, detail, onRemove: change(() => list.splice(list.indexOf(n), 1)) }), null, { 'data-chip': n });
    const add = withId(M3.iconButton({ icon: 'add', label: 'Add an installed skill', onClick: () => M3.menu({ label: 'Add a skill', choices: true,
      items: SS.cat.skills.filter((n) => !s.skills.includes(n)).map((n) => ({ label: n, value: n, onClick: change(() => s.skills.push(n)) })) }).open(add) }), null, { 'data-add-chip': 'skills' });
    const box = withId(M3.chipField({ label: 'Skills', value: st.skillText, onInput: (v) => { st.skillText = v; }, end: add,
      chips: [...s.skills.map((n) => chip(n, s.skills)), ...mine.map((n) => chip(n, mine, 'you install it'))] }), null, { 'data-chips': 'skills' });
    box.input.placeholder = 'A skill you install yourself';
    box.input.addEventListener('keydown', (e) => {
      const n = box.input.value.trim();
      if (e.key !== 'Enter' || !n) return;
      e.preventDefault();
      const list = SS.cat.skills.includes(n) ? s.skills : (s.user_skills ||= []);
      if (!list.includes(n)) list.push(n);
      st.skillText = '';
      paintAt(typing);
    });
    return stepFold('skills', 'Skills', () => `${s.skills.length + mine.length}`, 'Ready-made ways of working that the session uses in this step.', box);
  }

  function stepGuides(st) {
    const me = st.id || NEW_ID, { guidelines } = SS.cat, stepsOf = (g) => st.map[stem(g)];
    const reaching = guidelines.filter((g) => !stepsOf(g) || stepsOf(g).includes(me)), onlyHere = (g) => stepsOf(g)?.join() === me;
    const change = (g, ids) => { st.map[stem(g)] = ids; paintAt('[data-fold-part="guidelines"] summary'); };
    const chips = pickChips('guidelines', reaching, { words: stem, choices: guidelines.filter(stepsOf), add: 'Add a guideline',
      note: (g) => (!stepsOf(g) ? 'every step' : onlyHere(g) ? 'only this step' : null), locked: (g) => !stepsOf(g) || onlyHere(g),
      onAdd: (g) => change(g, [...stepsOf(g), me]), onRemove: (g) => change(g, stepsOf(g).filter((x) => x !== me)) });
    return stepFold('guidelines', 'Guidelines', () => `${reaching.length}`,
      'Your rules that sessions of this step follow. One marked "every step" or "only this step" is changed on its own page in Rules, with Used in.', chips);
  }

  function stepWords(s, own) {
    const paragraphs = [s.instruction].flat().join('\n\n');
    const instruction = (name, rows) => stepBox('instruction', name, paragraphs, (v) => { s.instruction = v.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean); }, { rows });
    const custom = (name) => stepBox('custom', name, s.custom_instruction || '', (v) => { s.custom_instruction = v; }, { rows: 3, placeholder: 'Such as: check the error messages too.' });
    if (own) {
      return [stepPart('Instructions', 'What a session of this step is told to do.', instruction('Instructions', 6)),
        stepFold('words', 'Extra instructions', () => (s.custom_instruction?.trim() ? 'Yours' : 'None'), 'Added after the instructions above.', custom('Extra instructions'))];
    }
    return [stepPart('Your own instructions', 'Added after ai_sloth\'s instruction. Write here what you want done differently.', custom('Your own instructions')),
      stepFold('words', 'ai_sloth\'s instruction', () => plural([s.instruction].flat().filter(Boolean).length, 'paragraph'),
        'What ai_sloth already tells the session. Change it only to replace those words; to add to them, use Your own instructions.', instruction('ai_sloth\'s instruction', 12))];
  }

  const KINDS = { builder: 'Builder: thinks, may change code', tester: 'Tester: runs cases, never changes code' };
  const stepKind = (s) => stepFold('kind', 'Kind', () => capital(s.kind), 'A label only. The May change code switch decides what the session may do.',
    select(s.kind, s.kind === 'app' ? [['app', 'Done by the app']] : Object.entries(KINDS), (v) => { s.kind = v; paintAt('[data-fold-part="kind"] [aria-haspopup]'); }, { disabled: s.kind === 'app', 'aria-label': 'Kind' }));
  const stepRuns = (s) => stepPart('How it runs', 'What a new session starts with. You can still change it when you start one.',
    h('div', { class: 'flex gap-3' },
      field('Model', select(s.model, stepModels(s.model), (v) => { s.model = v; }, { 'aria-label': 'Model', 'data-step-model': '' }), 'flex-1'),
      field('Effort', select(s.effort, STEP_EFFORTS, (v) => { s.effort = v; }, { 'aria-label': 'Effort' }), 'flex-1')),
    labelled(M3.switchControl({ selected: s.may_change_code, label: 'May change code', onChange: (v) => { s.may_change_code = v; } }), 'May change code', { 'data-may-change-code': '' }));

  function stepActions(r) {
    const more = r && withId(M3.iconButton({ icon: 'more_vert', label: 'More actions', onClick: () => M3.menu({ label: `Actions on ${r.step.name}`, items: [
      r.removed ? { label: 'Put back', icon: 'undo', value: 'put-back', onClick: () => putBack(r) }
        : r.made_by === 'user' && !r.edited ? { label: 'Delete', icon: 'delete', value: 'delete', onClick: () => askDelete(r) } : { label: 'Remove', icon: 'delete', value: 'remove', onClick: () => removeStep(r) },
      r.edited && { label: 'Reset to shipped', icon: 'restart_alt', value: 'reset', onClick: () => askReset(r) }].filter(Boolean) }).open(more) }), null, { 'data-step-more': '' });
    return h('div', { class: 'st-actions' }, more, h('span', { class: 'ml-auto' }),
      withId(M3.button({ label: 'Cancel', variant: 'text', onClick: closeStep }), null, { 'data-step-cancel': '' }),
      withId(M3.button({ label: 'Save', variant: 'filled', icon: 'check', onClick: saveStep }), null, { 'data-step-save': '' }));
  }

  function stepEditor() {
    const st = SS.step, s = st.draft, r = st.row, app = s.kind === 'app';
    const [words, extraWords] = stepWords(s, st.isNew || (r.made_by === 'user' && !r.edited));
    const saveOnCtrlEnter = (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); saveStep(); } };
    return h('div', { class: 'st-edit', 'data-step-editor': st.id || 'new', onkeydown: saveOnCtrlEnter },
      stepPart('What it is for', 'The session works towards this goal, and says so when a request goes against it.',
        stepText('name', 'Name', s.name, (v) => { s.name = v; }, { maxlength: 40 }),
        stepText('goal', 'Goal', s.goal, (v) => { s.goal = v; }, { rows: 3 })),
      app ? null : stepRuns(s),
      words,
      h('div', { class: 'flex flex-col gap-2' }, h('div', { class: 'text-label-medium text-on-surface-variant', text: 'Rarely changed' }),
        extraWords,
        stepFold('done', 'Done when', () => plural(s.done_when.length, 'condition'), 'What must be true before the session hands over, one per line. It never stops you.',
          stepBox('done', 'Done when, one per line', s.done_when.join('\n'), (v) => { s.done_when = lines(v); }, { rows: 5 })),
        app ? null : stepTools(s), stepSkills(st, s), stepGuides(st), stepKind(s)),
      st.said ? h('div', { class: 'st-said bad', role: 'alert', text: st.said }) : null,
      stepActions(r));
  }

  function pageSteps() {
    const head = pageHead('Steps', 'The types of session you can start.');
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
    const e = SS.every;
    return [pageHead('Tasks', 'For every task.'),
      h('div', { class: 'st-list' },
        h('div', { class: 'st-row static' }, h('span', { text: 'New tasks start with' }),
          select(e.default, SS.data.presets.map((p) => [p.name, presetWords(p)]), (v) => { e.default = v; }, { variant: 'pill', 'aria-label': 'New tasks start with', 'data-default': '' })),
        h('div', { class: 'st-row static' }, h('span', { text: 'Sessions start with' }),
          select(e.session_command, [['claude', 'claude'], ['ccs claude', 'ccs claude']], (v) => { e.session_command = v; }, { variant: 'pill', 'aria-label': 'Sessions start with', 'data-session-command': '' }))),
      saveBar('', async () => {
          if (e.default !== SS.data.default) { const r = await api.call('settings_do', { action: 'default', data: { name: e.default } }); if (!r.ok) { SS.said = { ok: false, text: r.status }; return paint(); } }
          return act('every_task', { session_command: e.session_command });
        })];
  }

  function pageConnections() {
    const c = SS.draft.connections;
    return [pageHead('Connections', 'The account and tools of ai_sloth.'),
      AccountRow.row(),
      YaanaRow.row(),
      AdditionRows.section(),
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
    const spread = (picker) => {
      applyTheme(SS.data.theme);
      M3.motion.reveal(picker, () => { applyTheme(chosen); save(); });
    };
    const pick = (k, v) => {
      const ok = HEX.test(v);
      if (ok) { chosen[k] = v.toLowerCase(); applyTheme(chosen); }
      return ok;
    };
    const colourRow = ([k, words]) => {
      const picker = withId(M3.colourPicker({ value: colourOf(k), label: words, onChange: () => spread(picker), onInput: (v) => { pick(k, v); hex.value = v; } }), null, { 'data-colour': k });
      const field = M3.textField({ value: colourOf(k), mono: true, maxlength: 7, onInput: (v) => { if (pick(k, v)) picker.value = v.toLowerCase(); } });
      const hex = withId(field.input, null, { 'aria-label': `${words}, hex`, 'data-hex': k });
      hex.addEventListener('change', save);
      return h('div', { class: 'st-row static' }, h('span', { text: words }), h('span', { class: 'flex w-48 items-center gap-3' }, withId(field, null, { class: 'min-w-0 flex-1' }), picker));
    };
    const chip = M3.filterChip({ label: 'Tonal chip', selected: true, size: 'medium' }), bubble = M3.messageBubble({ from: 'user', content: 'Your chat message', align: 'center' });
    const preview = h('div', { class: 'flex items-center gap-4 overflow-x-auto rounded-large bg-surface p-4', 'data-preview': '' },
      M3.button({ label: 'Filled button' }), chip, M3.card({ variant: 'filled', title: 'A card', body: 'On the background' }), bubble);
    return [pageHead('Appearance'),
      h('div', { class: 'st-list' }, COLOURS.map(colourRow)), preview,
      h('div', { class: 'st-list' }, h('div', { class: 'st-row static' }, h('span', { text: 'Compact folders in Files' }),
        withId(M3.switchControl({ selected: prefs.compactFolders, label: 'Compact folders in Files', onChange: (on) => { prefs.compactFolders = on; savePrefs(); S.filesTree?.refresh(); } }), null, { 'data-compact-folders': '' })),
      h('div', { class: 'st-row static' }, h('span', { text: 'Save a file when you leave it' }),
        withId(M3.switchControl({ selected: prefs.autoSave !== false, label: 'Save a file when you leave it', onChange: (on) => { prefs.autoSave = on; savePrefs(); Tabs.paint(); } }), null, { 'data-auto-save': '' })),
      h('div', { class: 'st-row static' }, h('span', { text: 'Desktop notifications' }),
        withId(M3.switchControl({ selected: prefs.desktopNotices !== false, label: 'Desktop notifications', onChange: (on) => { prefs.desktopNotices = on; savePrefs(); } }), null, { 'data-desktop-notices': '' }))),
      h('div', { class: 'st-actions' }, btn('Reset to default', () => { applyTheme(); act('theme', {}); }, { 'data-reset-theme': '' }))];
  }

  function paint() {
    if (!SS.data) return;
    const scrolled = SS.shown === SS.page ? $('#view-settings .st-main')?.scrollTop : 0;
    remember();
    if (!hasTask()) SS.scope = 'all';
    const usesPreset = SS.page === 'connections';
    const links = (pages, label) => M3.list({ label, roomy: true, selected: SS.page, items: pages.map(([id, words, icon]) => ({ id, label: words, icon, iconClass: id === 'tasks' ? 'text-task' : '' })),
      onSelect: (id) => { if (id !== SS.page) showPage(id); } });
    const showPage = (id) => { turnTo(id); paint(); };
    const importButton = withId(M3.iconButton({ icon: 'download', label: 'Import from this device', variant: 'quiet', toggle: true, selected: SS.page === 'import', onClick: () => showPage('import') }), null, { 'data-import-open': '' });
    const backButton = withId(M3.iconButton({ icon: 'arrow_back', label: 'Settings page before', variant: 'tonal', disabled: !pageBefore(), onClick: pageBack }), null, { 'data-settings-back': '' });
    $('#side-settings').replaceChildren(h('div', { class: 'flex h-9 items-center gap-1 px-1' }, backButton, h('span', { class: 'flex-1 text-title-small-emphasized text-primary', text: 'Settings' }), importButton),
      field('Preset', select(SS.preset, SS.data.presets.map((p) => [p.name, presetWords(p) + (p.name === SS.data.default ? ' · new tasks' : '')]), (v) => { SS.preset = v; Object.assign(SS, { sub: null, said: null }); drafts(); paint(); },
        { 'aria-label': 'Preset', 'data-preset-pick': '', disabled: !usesPreset, title: usesPreset ? 'The preset these pages show' : 'This page is not about one preset' })),
      links(PAGES, 'Settings for a preset'),
      h('div', { class: 'st-menu-label px-2 pt-4 text-label-medium text-on-surface-variant', text: 'For every task' }), links([['tasks', 'Tasks', 'task_alt'], ['appearance', 'Appearance', 'palette'], ['shortcuts', 'Shortcuts', 'keyboard'], ['lint', 'Lint', 'rule']], 'Settings for every task'));
    SS.save = null;
    $('#view-settings').replaceChildren(
      h('main', { class: 'st-main' }, h('div', { class: 'st-page' },
        SS.data.problem ? h('div', { class: 'st-alert', role: 'alert', text: `The settings file cannot be used as it is, so the usual settings show. ${SS.data.problem}` }) : null,
        { part: pagePart, steps: pageSteps, connections: pageConnections, tasks: pageTasks, appearance: pageAppearance, shortcuts: Shortcuts.page, lint: LintSettings.page, import: ImportSettings.page }[SS.page](),
        SS.said ? h('div', { class: SS.said.ok ? 'st-said ok' : 'st-said bad', role: SS.said.ok ? 'status' : 'alert', text: SS.said.text }) : null)));
    const bar = $('#view-settings .st-savebar'), said = $('#view-settings .st-said');
    if (bar) bar.parentElement.append(bar);
    if (bar && said) bar.lastChild.replaceWith(said);
    $('#view-settings .st-main').scrollTop = scrolled || 0;
    markSave();
    Tabs.paint();
    Trail.visit();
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
