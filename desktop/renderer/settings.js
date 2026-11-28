// The settings pages: one short page per topic, as a view of the window like the notepad or a file.
//   Team       the open task's sessions, each on or off; the sessions of a preset: name, role, model, effort, their instructions and skills
//   Human intervention  what you are asked to approve: one of three positions, or each kind of approval card by itself
//   Steps      the steps the window lists, each with the sign that the task reached it
//   Connections  the task platform, the messages and the other tools a preset's sessions may use
//   Tasks      what holds for every task: the preset new tasks start with, the side bar, pull requests, page links
//   Appearance  the window's four base colours, a preview of them, and a way back to the default
// Every rule is checked where the settings are read (settings.py, through the bridge): a change that is wrong in one
// part saves nothing, and the page says which part. This file only draws, and keeps what is being typed until Save.
// It uses app.js's own helpers (h, $, api, status); it is loaded before app.js and runs only when a page is opened.
// M3's own checkbox and switch take their words from the label around them, so a click on the words works too
const labelled = (control, words, hooks) => h('label', { class: 'flex min-h-10 cursor-pointer items-center gap-3' }, withId(control, null, hooks), words);
const Settings = (() => {
  const SS = { data: null, page: 'team', preset: null, open: null, big: false, scope: 'all', draft: null, every: null, task: null, said: null, sub: null };
  const PAGES = [['team', 'Team', 'groups'], ['part', 'Human intervention', 'back_hand'], ['steps', 'Steps', 'checklist'], ['connections', 'Connections', 'link']];
  const presetWords = (p) => p.words || p.name;  // a built-in preset is called by its size; the file and the command keep its name
  // Human intervention, as one choice that sets every kind of approval at once. A kind this list does not know asks every time,
  // on purpose: only work and commits, which stay on this machine, may be approved once for a run under Overview.
  const ON_THIS_MACHINE = new Set(['implement', 'commit']);
  const LEVELS = [
    { id: 'hands', words: 'Hands on', about: 'Asks you for everything, every time.', want: () => 'ask-each-time' },
    { id: 'moderate', words: 'Moderate', about: 'Approves the plan and commits for you; how each point is built still waits for your click. Asks before sending anything outside.', want: (k) => (ON_THIS_MACHINE.has(k) ? 'ask' : 'ask-each-time') },
    { id: 'vibe', words: 'Vibe frenzy', about: 'Approves the plan and commits for you; how each point is built still waits for your click. Sends outside after you approve the first of each kind.', want: () => 'ask' }];
  const SIGN_WORDS = { start: 'From the start', plan_agreed: 'When you approve the plan', building: 'When work is approved', built: 'When every piece of work is built',
    tested: 'When every piece of work is checked', done: 'When the full run passes, or a pull request is merged', pull_request_open: 'When the task has a pull request',
    pull_request_merged: 'When a pull request is merged', file: 'When a file appears' };
  const GROUP_WORDS = { steps: 'Steps', changes: 'Changed files', team: 'Team', secrets: 'Secrets', pad: 'Notepad', files: 'Files', tasks: 'Tasks' };
  const KIND_LABELS = { implement: 'Starting work on a plan', commit: 'A commit', push: 'A push', 'pull-request': 'Opening a pull request', 'pull-request-edit': 'Changing a pull request\'s title and description', 'linear-comment': 'A comment on the task platform', 'slack-message': 'A message' };
  const SERVICE_WORDS = { linear: 'Linear', slack: 'Slack' };
  const SERVICE_ICONS = { linear: 'adjust', slack: 'tag' };
  // The two kinds that reach an outside service belong to the Connections of the preset in use (the open task's, else
  // the one new tasks start with): a row shows only when that service is connected, named after it. Only what is
  // shown changes; the kinds underneath, their values and the slider's reach stay as they are.
  const SERVICE_OF = { 'linear-comment': 'task_platform', 'slack-message': 'messages' };
  function inUse() {
    const name = SS.data.task?.preset || SS.data.default;
    return SS.data.presets.find((p) => p.name === name)?.connections || {};
  }
  const kindShown = (k, conn) => !SERVICE_OF[k] || !!conn[SERVICE_OF[k]];
  const kindWords = (k, conn) => (SERVICE_OF[k] ? `${KIND_LABELS[k]} (${SERVICE_WORDS[conn[SERVICE_OF[k]]] || conn[SERVICE_OF[k]]})` : KIND_LABELS[k]);
  const PERMISSION_WORDS = { ask: 'Follows the slider', 'ask-each-time': 'Always ask me', deny: 'Never allow' };
  const SOURCE_WORDS = { yours: 'made by you' };  // where a preset comes from, as the Team page says it
  const copy = (x) => JSON.parse(JSON.stringify(x));
  // Save is on only while what the pages edit differs from what was last read or saved
  const edited = () => JSON.stringify({ draft: SS.draft, every: SS.every, task: SS.task });
  const dirty = () => !!SS.data && edited() !== SS.saved;  // the Settings tab's dot, as an unsaved file's (docs.js isDirty)
  function markSave() {
    const same = !dirty();
    document.querySelectorAll('#view-settings [data-save]').forEach((b) => { b.disabled = same; b.title = same ? 'Nothing changed yet' : ''; });
    if (SS.dotShown !== !same) { SS.dotShown = !same; Tabs.paint(); }
  }
  for (const kind of ['input', 'change', 'click']) document.addEventListener(kind, (e) => { if (e.target.closest?.('#view-settings')) queueMicrotask(markSave); });
  const cur = () => SS.data.presets.find((p) => p.name === SS.preset) || SS.data.presets[0];
  const hasTask = () => !!SS.data.task;

  function drafts() {  // what the pages edit: copies, so nothing changes until Save
    const d = SS.data, p = cur();
    SS.preset = p.name;
    SS.draft = { agents: copy(p.agents), steps: copy(p.steps), connections: copy(p.connections || { task_platform: null, messages: null, tools: [] }) };
    for (const a of SS.draft.agents) a.card0 = a.role_text;
    const enforced = d.problem ? Object.fromEntries(d.kinds.map((k) => [k, 'ask-each-time'])) : d.permissions;  // settings.py for_task: unreadable settings ask every time
    SS.every = { default: d.default, side_bar: copy(d.side_bar), permissions: copy(enforced), pull_requests: copy(d.pull_requests), artifacts: copy(d.artifacts) };
    SS.task = d.task ? { steps: copy(d.task.steps), side_bar: copy(d.task.side_bar), permissions: copy(d.task.permissions) } : null;
    SS.saved = edited();
  }

  async function open(page) {
    SS.data = await api.call('settings_get');
    if (SS.data.error) return status(`✗ Could not read the settings: ${SS.data.error}`, 'bad');
    Object.assign(SS, { page: page || SS.page, open: null, sub: null, said: null, big: false });
    if (!SS.data.presets.some((p) => p.name === SS.preset)) SS.preset = SS.data.task?.preset && SS.data.presets.some((p) => p.name === SS.data.task.preset) ? SS.data.task.preset : SS.data.default;
    drafts();
    if (!S.layout.sideOpen) setLayout({ ...S.layout, sideOpen: true });  // its sections are in the side bar
    go('settings');
  }

  async function act(action, data, then) {
    const half = action === 'preset_save' && (data.agents || []).find((a) => !a.name || !a.role);
    if (half) { SS.said = { ok: false, text: `Not saved: a new session needs ${!half.name && !half.role ? 'a name and a role' : !half.name ? 'a name' : 'a role'}.` }; return paint(); }
    const r = await api.call('settings_do', { action, data });
    if (r.error) { SS.said = { ok: false, text: `Not saved: ${r.error}` }; return paint(); }
    SS.said = { ok: r.ok, text: r.status };
    status(`${r.ok ? '✓' : '✗'} ${r.status}`, r.ok ? 'ok' : 'bad');
    if (r.ok) {
      SS.data = r.settings;
      then?.();
      if (!SS.data.presets.some((p) => p.name === SS.preset)) SS.preset = SS.data.default;
      drafts();
      refreshState(true);  // the steps and the side bar of the open task may just have changed
    }
    paint();
  }

  // ---- small pieces every page is made of ----------------------------------------------------------------------
  let ids = 0;
  function field(label, control, cls) {
    const id = `st-${++ids}`;
    control.id = id;
    return h('div', { class: `st-fld${cls ? ` ${cls}` : ''}` }, h('label', { for: id, text: label }), control);
  }
  const input = (value, on, attrs) => h('input', { class: 'st-in', value: value ?? '', spellcheck: 'false', ...attrs, oninput: (e) => on(e.target.value) });
  function select(value, options, on, attrs) {
    const s = h('select', { class: 'st-in', ...attrs, onchange: (e) => on(e.target.value) }, options.map(([v, words]) => h('option', { value: v, text: words })));
    s.value = value;
    return s;
  }
  const iconed = (icon, control) => h('span', { class: 'st-iconed' }, icon ? M3.icon(icon, { size: 18 }) : null, control);
  const row = (i, parts, expanded, on) => h('button', { class: `st-row${expanded ? ' open' : ''}`, type: 'button', 'aria-expanded': String(!!expanded), 'data-row': String(i), onclick: on }, parts);
  const btn = (label, onClick, hooks, variant = 'outlined') => withId(M3.button({ label, variant, onClick }), null, hooks);
  const tool = (icon, label, onClick, hooks, disabled) => withId(M3.iconButton({ icon, label, onClick, disabled }), null, hooks);
  const saveBar = (hint, on) => h('div', { class: 'st-actions st-savebar' },
    withId(M3.button({ label: 'Save changes', icon: 'check', size: 32, onClick: on }), null, { 'data-save': SS.page }), h('span', { class: 'st-hint', text: hint }));
  const repaint = (change) => () => { change(); paint(); };
  function scopeSwitch(allWords) {  // a page that may also be set for the open task only
    if (!hasTask()) return null;
    const own = SS.data.task.own, part = { steps: 'steps', part: 'permissions', tasks: 'side_bar' }[SS.page];
    return h('div', { class: 'st-scope' }, h('div', { class: 'seg', role: 'group', 'aria-label': 'Where this applies' },
      [['all', allWords], ['task', `This task only (${SS.data.task.id})`]].map(([v, words]) => h('button', { class: SS.scope === v ? 'on' : null, type: 'button', 'data-scope': v, 'aria-pressed': String(SS.scope === v), text: words, onclick: repaint(() => { SS.scope = v; SS.open = null; }) }))),
    SS.scope === 'task' ? h('span', { class: 'st-hint', text: own.includes(part) ? 'This task has its own.' : 'Same as every task until you save.' }) : null,
    SS.scope === 'task' && own.includes(part) ? tool('restart_alt', 'Reset to every task', () => act('task', { [part]: null }), { 'data-task-reset': part }) : null);
  }

  // An open row's title follows what is typed in it. Not a repaint: that would take the keyboard's place away.
  function retitle(i, name, words) {
    const r = document.querySelector(`#view-settings [data-row="${i}"]`);
    r.querySelector('b').textContent = name;
    r.querySelector('.st-v').textContent = words;
  }
  const sessionWords = (a) => (a.role ? `${a.role} · ${a.model || 'no model yet'}, ${a.effort} effort` : 'no role yet');
  // Members of one role share one card, so a change to one is a change to all of them.
  function setCard(a, text, edited) {
    for (const b of SS.draft.agents) if (b.role === a.role) Object.assign(b, { role_text: text, edited });
  }

  // A member's instructions, large: a box over the page with its own way out, so its buttons are never below the fold.
  function bigEditor(a) {
    const counted = (t) => `${t.length} characters`;
    const close = (keep) => { if (!keep) setCard(a, SS.big.was, SS.big.edited); SS.big = null; paint(); document.querySelector('[data-big="open"]')?.focus(); };
    const count = h('span', { class: 'st-hint', text: counted(a.role_text || '') });
    const box = h('div', { class: 'st-big-box', role: 'dialog', 'aria-modal': 'true', 'aria-label': `Instructions for ${a.name}` },
      h('div', { class: 'st-actions' }, h('h1', { class: 'm-0 text-title-medium-emphasized text-on-surface', text: `Instructions for ${a.name}` }), count),
      h('textarea', { class: 'st-in st-text', 'aria-label': `Instructions for ${a.name}`, text: a.role_text || '', oninput: (e) => { setCard(a, e.target.value, true); count.textContent = counted(e.target.value); } }),
      h('div', { class: 'st-actions' }, h('span', { class: 'st-hint' }),
        btn('Cancel', () => close(false), { 'data-big': 'cancel' }, 'quiet'),
        btn('Done', () => close(true), { 'data-big': 'use' }, 'filled')));
    return h('div', { class: 'st-big', onkeydown: (e) => {  // Escape and Tab belong to the box while it is open, not to the window behind it
      if (e.key === 'Escape') { e.stopPropagation(); return close(false); }
      if (e.key !== 'Tab') return;
      const stops = [...box.querySelectorAll('textarea, button')];
      e.preventDefault(); e.stopPropagation();
      stops[(stops.indexOf(document.activeElement) + (e.shiftKey ? -1 : 1) + stops.length) % stops.length].focus();
    } }, box);
  }

  // A member as saved: its card goes back only when it was edited here, since a card turns a preset into a folder of its own.
  // A member whose role no other member has yet: its card as a session would get it (the preset folder's own, else the
  // built-in), so its instructions show before any save.
  async function cardOf(a, p) {
    if (a.role_text != null || !a.role) return;
    const role = a.role, r = await api.call('settings_card', { role, folder: p.folder });
    if (a.role !== role || a.role_text != null || typeof r?.text !== 'string') return;
    Object.assign(a, { role_text: r.text, card0: r.text, edited: false, instructions_changed: !!r.changed });
    paint();
  }
  const agentsOut = (list) => list.map(({ role_text, instructions_full, instructions_changed, edited, card0, ...a }) => (edited && role_text !== card0 ? { ...a, role_text } : a));
  const builtIn = (p) => p.source === 'built in';
  const have = (kind) => SS.data.installed?.[kind] || [];
  // A list of names as chips, each with ×; one not on this computer is amber. New ones come from what is installed.
  function chips(list, kind, what, locked) {
    const missing = (n) => !have(kind).includes(n);
    return h('div', { class: 'st-chips', 'data-chips': kind },
      list.map((n, i) => h('span', { class: `st-chip${missing(n) ? ' missing' : ''}`, title: missing(n) ? 'Not installed on this computer' : null },
        n, missing(n) ? h('span', { class: 'st-chip-note', text: 'not installed' }) : null,
        locked ? null : h('button', { type: 'button', 'aria-label': `Remove ${n}`, title: `Remove ${n}`, onclick: repaint(() => { list.splice(i, 1); }) }, Files.icon('close')))),
      locked ? null : iconed('add', select('', [['', `Add ${what}`], ...have(kind).filter((n) => !list.includes(n)).map((n) => [n, n])], (v) => { if (v) { list.push(v); paint(); } },
        { class: 'st-in st-add', 'aria-label': `Add a ${what}`, 'data-add-chip': kind })));
  }

  // A preset as text: what Copy as JSON gives and Import takes. Only what a preset holds; the size word and where it
  // comes from are the window's, not the file's.
  const presetJson = (p) => JSON.stringify({ name: p.name, about: p.about, agents: p.agents.map((a) => Object.fromEntries(Object.entries(a).filter(([k, v]) => ['name', 'role', 'model', 'effort', 'instructions', 'skills'].includes(k) && (!['instructions', 'skills'].includes(k) || v.length)))), steps: p.steps, side_bar: p.side_bar }, null, 2);
  function importPreset() {
    let preset;
    try { preset = JSON.parse(SS.importText || ''); } catch (e) {
      SS.said = { ok: false, text: `Not imported: the text is not valid JSON (${e.message}).` };
      return paint();
    }
    return act('preset_import', { preset }, () => { SS.preset = preset.name; SS.importText = ''; SS.sub = null; });
  }

  // ---- Team: the open task's sessions, each on or off, then the sessions of a preset --------------------------------
  async function switchSession(role, on) {
    SS.switching = role;
    paint();
    say(await (on ? api.restartSession(role, null) : api.stopSession(role)));
    await refreshTeam();
    SS.switching = null;
    paint();
  }
  function taskSessions() {
    const team = S.team?.ok && S.team.team;
    if (!hasTask() || !team) return null;
    const on = (role) => team[role].state !== 'stopped';
    return [h('p', { class: 'st-sub', text: `In this task (${SS.data.task.id})` }), h('div', { class: 'st-list', 'data-sessions': '' }, Object.keys(team).map((role) => {
      const alone = role === 'coordinator' && on(role) && !Object.keys(team).some((r) => r !== role && on(r));
      const row = h('div', { class: 'st-row static', 'data-session': role }, h('span', { text: capital(role) }),
        withId(M3.switchControl({ selected: on(role), disabled: alone || !!SS.switching, label: `${capital(role)}: on or off`, onChange: (v) => switchSession(role, v) }), null, { 'data-session-switch': role }));
      if (alone) M3.tooltip(row, 'The coordinator is the only session running: turned off, nobody would be left on the task. Stop the whole task from the task list instead.');
      return row;
    }))];
  }

  // A session that stops or starts by itself turns its switch too: only the list is drawn again, and only on a change.
  function sessionsChanged() {
    const box = document.querySelector('#view-settings [data-sessions]'), fresh = box && taskSessions()?.[1];
    if (fresh && fresh.innerHTML !== box.innerHTML) box.replaceWith(fresh);
  }

  function pageTeam() {
    const p = cur(), d = SS.draft;
    const sessions = d.agents.flatMap((a, i) => [
      row(i, [h('b', { text: a.name || '(no name)' }), i === 0 ? h('span', { class: 'st-dim', text: 'talks to you' }) : null,
        h('span', { class: 'st-v mono', text: sessionWords(a) })], SS.open === i, repaint(() => { SS.open = SS.open === i ? null : i; SS.big = null; })),
      SS.open === i ? h('div', { class: 'st-edit' },
        h('div', { class: 'st-grid4' },
          field('Name', input(a.name, (v) => { a.name = v; retitle(i, v || '(no name)', sessionWords(a)); }, { maxlength: 11, disabled: i === 0, title: i === 0 ? 'The session that talks to you is always named coordinator' : '1 to 11 small letters and digits' })),
          field('Role', select(a.role, [...(a.role ? [] : [['', 'Choose a role…']]), ...(i === 0 ? ['coordinator', 'solo'] : ['builder', 'tester']).map((r) => [r, r])], (v) => {
            const same = d.agents.find((b) => b !== a && b.role === v);  // a member takes its new role's card
            Object.assign(a, { role: v, role_text: same ? same.role_text : undefined, card0: same?.card0, edited: same ? same.edited : false, instructions_changed: same ? same.instructions_changed : false });
            paint();
            cardOf(a, p);
          })),
          field('Model', input(a.model, (v) => { a.model = v; retitle(i, a.name || '(no name)', sessionWords(a)); }, { list: 'st-models' })),
          field('Effort', select(a.effort, SS.data.efforts.map((e) => [e, e]), (v) => { a.effort = v; retitle(i, a.name || '(no name)', sessionWords(a)); }))),
        // a new member shows its instructions and skills once it has a role
        !a.role ? h('p', { class: 'st-sub small', text: 'Choose a role to see its instructions and skills.' }) : [field('Instructions', h('textarea', { class: 'st-in st-text', rows: 6, 'data-card': a.role, readonly: builtIn(p) || a.role_text == null, text: a.role_text ?? '',
          oninput: (e) => setCard(a, e.target.value, true) })),
        h('span', { class: 'st-hint', text: builtIn(p) ? 'Built in. Copy this preset to change its instructions.' : a.role_text == null ? 'Loading the instructions…'
          : d.agents.filter((b) => b.role === a.role).length > 1 ? `Every ${a.role} shares these.` : '' }),
        field('Added for this member only (optional)', h('textarea', { class: 'st-in st-text', rows: 2, maxlength: 4000, 'data-extra': '', text: a.instructions || '', oninput: (e) => { a.instructions = e.target.value; } })),
        field('Skills', chips(a.skills || (a.skills = []), 'skills', 'skill'))],
        h('div', { class: 'st-actions' }, builtIn(p) || a.role_text == null ? null : tool('open_in_full', 'Open in a large editor', () => { SS.big = { was: a.role_text, edited: !!a.edited }; paint(); document.querySelector('.st-big textarea').focus(); }, { 'data-big': 'open' }),
          a.instructions_changed && !a.edited ? tool('restart_alt', 'Reset to built in', () => act('instructions_reset', { name: SS.preset, role: a.role }), { 'data-card-reset': a.role }) : null,
          i > 0 ? h('span', { class: 'ml-auto' }, tool('delete', `Remove ${a.name || 'this session'}`, repaint(() => { d.agents.splice(i, 1); SS.open = null; }), { 'data-remove': String(i) })) : null)) : null]);
    const nameBox = (key, placeholder) => input(SS[key] || '', (v) => { SS[key] = v; }, { maxlength: 24, placeholder, 'data-name': key });
    return [pageHead('Team', 'Who works on a task that starts with this preset.'), taskSessions(), SS.big && d.agents[SS.open] ? bigEditor(d.agents[SS.open]) : null,
      p.problem ? h('div', { class: 'st-alert', role: 'alert', text: `This preset cannot be used as it is written in the settings file: ${p.problem}` }) : null,
      h('div', { class: 'st-list' }, sessions),
      h('datalist', { id: 'st-models' }, ['opus', 'sonnet', 'haiku'].map((m) => h('option', { value: m }))),
      h('div', { class: 'st-actions' },
        btn('Add a session', repaint(() => {
          // asked for: an empty member; it gets its name, role and model from the user, and saves only with a name and a role
          d.agents.push({ name: '', role: '', model: '', effort: 'medium', instructions: '', skills: [] });
          SS.open = d.agents.length - 1;
        }), { 'data-add': 'session' })),
      saveBar(d.agents.length > 5 ? 'More than 5 sessions: each is a real Claude session in one folder.' : 'Applies to tasks you start next.',
        () => act('preset_save', { name: SS.preset, agents: agentsOut(d.agents), steps: SS.draft.steps })),
      h('div', { class: 'st-list' },
        row('manage', [h('span', { text: 'Rename, copy or delete this preset' }), h('span', { class: 'st-v', text: SOURCE_WORDS[p.source] || p.source })], SS.sub === 'manage', repaint(() => { SS.sub = SS.sub === 'manage' ? null : 'manage'; })),
        SS.sub === 'manage' ? h('div', { class: 'st-edit' }, field('New name', nameBox('newName', 'small letters, digits, dashes')),
          h('div', { class: 'st-actions' },
            tool('content_copy', 'Copy as a new preset with this name', () => act('preset_copy', { from: SS.preset, name: SS.newName }, () => { SS.preset = SS.newName; SS.newName = ''; }), { 'data-preset': 'copy' }),
            p.source === 'yours' ? tool('edit', 'Rename to this name', () => act('preset_rename', { from: SS.preset, name: SS.newName }, () => { SS.preset = SS.newName; SS.newName = ''; }), { 'data-preset': 'rename' }) : null,
            SS.data.default !== SS.preset ? tool('star', 'Use for new tasks', () => act('default', { name: SS.preset }), { 'data-preset': 'default' })
              : tool('star', 'New tasks start with this one', null, { 'data-preset': 'default' }, true),
            tool('share', 'Copy to share: this preset as text you can keep, share and import again', () => { api.copy(presetJson(p)); status('Copied the preset as JSON.', 'ok'); }, { 'data-preset': 'json' }),
            p.source !== 'built in' ? h('span', { class: 'ml-auto' }, tool(p.source === 'yours' ? 'delete' : 'restart_alt', p.source === 'yours' ? 'Delete this preset' : 'Reset to built in', () => act('preset_delete', { name: SS.preset }), { 'data-preset': 'delete' })) : null)) : null,
        row('import', [h('span', { text: 'Import a preset' })], SS.sub === 'import', repaint(() => { SS.sub = SS.sub === 'import' ? null : 'import'; })),
        SS.sub === 'import' ? h('div', { class: 'st-edit' },
          field('Paste the preset here', h('textarea', { class: 'st-in st-text st-import mono', spellcheck: 'false', 'data-import': '', text: SS.importText || '', placeholder: '{ "name": "mine", "agents": [ { "role": "coordinator" }, { "role": "builder" } ] }', oninput: (e) => { SS.importText = e.target.value; } })),
          h('div', { class: 'st-actions' },
            btn('Choose a file…', (e) => e.currentTarget.nextSibling.click()),
            h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: async (e) => { const f = e.target.files[0]; if (f) { SS.importText = await f.text(); paint(); } } }),
            btn('Import', importPreset, { 'data-preset': 'import' }, 'filled'))) : null,
        hasTask() ? row('from-task', [h('span', { text: `Save the team of this task (${SS.data.task.id}) as a preset` })], SS.sub === 'from', repaint(() => { SS.sub = SS.sub === 'from' ? null : 'from'; })) : null,
        hasTask() && SS.sub === 'from' ? h('div', { class: 'st-edit' }, field('Name of the new preset', nameBox('fromName', 'small letters, digits, dashes')),
          h('div', { class: 'st-actions' }, btn('Save as a preset', () => act('preset_from_task', { name: SS.fromName }, () => { SS.preset = SS.fromName; SS.fromName = ''; }), { 'data-preset': 'from-task' }))) : null)];
  }

  // ---- Human intervention: what you are asked to approve ---------------------------------------------------------------------
  function pagePart() {
    const mine = SS.scope === 'task' && SS.task ? SS.task.permissions : SS.every.permissions, mode = S.mode || { vibe: false };
    const live = SS.data.kinds.filter((k) => mine[k] !== 'deny');  // a kind that is never allowed stays so, whatever the position
    const conn = inUse();
    // The position shown is the strictest one the kinds fit (LEVELS runs from strict to wide); with every kind denied, none.
    const level = live.length ? LEVELS.find((l) => live.every((k) => mine[k] === l.want(k))) : null;
    return [pageHead('Human intervention', 'The most a task may do without asking you.'), scopeSwitch('Every task'),
      // one slider with three stops; a mix of your own has no stop, so the slider is dimmed and the line under it says so
      h('div', { class: `st-slider${level ? '' : ' mix'}` },
        h('input', { type: 'range', min: '0', max: String(LEVELS.length - 1), step: '1', value: String(level ? LEVELS.indexOf(level) : 0), 'data-level-slider': '', 'data-level': level ? level.id : 'none',
          'aria-label': 'The most a task may do by itself', 'aria-valuetext': level ? level.words : 'Your own mix',
          oninput: (e) => { const l = LEVELS[Number(e.target.value)]; for (const k of live) mine[k] = l.want(k); paint(); document.querySelector('[data-level-slider]').focus(); } }),
        h('div', { class: 'st-stops', 'aria-hidden': 'true' }, LEVELS.map((l) => h('span', { class: level === l ? 'on' : null, text: l.words }))),
        h('p', { class: 'st-sub', text: level ? level.about : live.length ? 'Your own mix, set for each kind below.' : 'Nothing is allowed.' })),
      h('div', { class: 'st-list' },
        row('kinds', [M3.icon('tune', { size: 20, cls: 'text-primary' }), h('span', { text: 'For each kind of approval' }), h('span', { class: 'st-v st-badge', 'data-level-words': '', text: level ? level.words : live.length ? 'Your own mix' : 'Nothing is allowed' })], SS.sub === 'kinds', repaint(() => { SS.sub = SS.sub === 'kinds' ? null : 'kinds'; })),
        SS.sub === 'kinds' ? [SS.data.kinds.filter((k) => kindShown(k, conn)).map((k) => h('div', { class: 'st-row static' }, h('span', { text: kindWords(k, conn) }),
          select(mine[k], SS.data.permission_values.map((v) => [v, PERMISSION_WORDS[v]]), (v) => { mine[k] = v; paint(); document.querySelector(`[data-kind="${k}"]`)?.focus(); }, { class: 'st-in st-narrow', 'aria-label': kindWords(k, conn), 'data-kind': k }))),
        ] : null,
        h('div', { class: 'st-row static locked' }, M3.icon('lock', { size: 18, cls: 'text-warn-icon' }), h('span', { text: 'A push to a repository\'s main branch' }), M3.statusBadge({ role: 'warn', label: 'Always asks you', icon: 'shield' }))),
      saveBar('Can change while a task runs.', () => act(SS.scope === 'task' ? 'task' : 'every_task', { permissions: SS.scope === 'task' ? Object.fromEntries(Object.entries(mine).filter(([k, v]) => v !== SS.data.permissions[k])) : mine }))];
  }

  // ---- Steps: the stages a task moves through ----------------------------------------------------------------------
  function pageSteps() {
    const list = SS.scope === 'task' && SS.task ? SS.task.steps : SS.draft.steps;
    const signOf = (s) => (typeof s.when === 'string' ? s.when : 'file');
    const stepWords = (s) => SIGN_WORDS[signOf(s)] + (signOf(s) === 'file' ? `: ${s.when.file || ''}` : '');
    const move = (i, by) => repaint(() => { const [x] = list.splice(i, 1); list.splice(i + by, 0, x); SS.open = i + by; });
    return [pageHead('Steps', 'The stages a task moves through, in order.'), scopeSwitch(`Preset ${presetWords(cur())}`),
      h('div', { class: 'st-list' }, list.flatMap((s, i) => [
        row(i, [h('span', { class: 'st-n', text: String(i + 1) }), h('b', { text: s.name || '(no name)' }), h('span', { class: 'st-v', text: stepWords(s) })],
          SS.open === i, repaint(() => { SS.open = SS.open === i ? null : i; })),
        SS.open === i ? h('div', { class: 'st-edit' },
          h('div', { class: 'st-grid3' },
            field('Name', input(s.name, (v) => { s.name = v; retitle(i, v || '(no name)', stepWords(s)); }, { maxlength: 24 })),
            field('Reached when', select(signOf(s), Object.entries(SIGN_WORDS), (v) => { s.when = v === 'file' ? { file: 'reports/' } : v; paint(); }), signOf(s) === 'file' ? '' : 'wide'),
            signOf(s) === 'file' && field('File in the task\'s notes', input(s.when.file, (v) => { s.when.file = v; retitle(i, s.name || '(no name)', stepWords(s)); }, { class: 'st-in mono', placeholder: 'reports/staging.md' }))),
          h('div', { class: 'st-actions' },
            tool('arrow_upward', 'Move up', move(i, -1), {}, i === 0),
            tool('arrow_downward', 'Move down', move(i, 1), {}, i === list.length - 1),
            h('span', { class: 'ml-auto' }, tool('delete', 'Remove step', repaint(() => { list.splice(i, 1); SS.open = null; }), { 'data-remove': String(i) }, list.length === 1)))) : null])),
      h('div', { class: 'st-actions' },
        withId(M3.button({ label: 'Add a step', icon: 'add', variant: 'tonal', onClick: repaint(() => { list.push({ name: 'New step', when: { file: 'reports/' } }); SS.open = list.length - 1; }) }), null, { 'data-add': 'step' }),
        btn('Reset the steps', repaint(() => { list.splice(0, list.length, ...copy(SS.data.usual_steps)); SS.open = null; }), { 'data-usual': 'steps' })),
      saveBar('Can change while a task runs.', () => (SS.scope === 'task' ? act('task', { steps: list }) : act('preset_save', { name: SS.preset, agents: agentsOut(SS.draft.agents), steps: list })))];
  }

  // ---- Tasks: what holds for every task ---------------------------------------------------------------------------
  function pageTasks() {
    const e = SS.every, bar = SS.scope === 'task' && SS.task ? SS.task.side_bar : e.side_bar;
    // shortcut: settings.py still lists Tasks, which moved to the command center; hidden here, kept in the saved list, until settings.py drops it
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
          select(e.default, SS.data.presets.map((p) => [p.name, presetWords(p)]), (v) => { e.default = v; }, { class: 'st-in st-narrow mono', 'aria-label': 'New tasks start with', 'data-default': '' })),
        row('bar', [h('span', { text: 'Side bar shows' }), h('span', { class: 'st-v st-pill', text: `${shown.length} of ${groups.length} groups` })], SS.sub === 'bar', repaint(() => { SS.sub = SS.sub === 'bar' ? null : 'bar'; })),
        SS.sub === 'bar' ? sideBar : null,
        row('pr', [h('span', { text: 'Pull requests shown for a task' }), h('span', { class: 'st-v st-pill', text: pr.match_task_id ? 'Ones that name the task' : 'Only ones made in the task' })], SS.sub === 'pr', repaint(() => { SS.sub = SS.sub === 'pr' ? null : 'pr'; })),
        SS.sub === 'pr' ? h('div', { class: 'st-edit' },
          labelled(M3.switchControl({ selected: pr.match_task_id, label: 'Pull requests that name the task', onChange: (on) => { pr.match_task_id = on; } }), 'Pull requests that name the task'),
          h('div', { class: 'st-grid3' },
            field('Pull requests opened during the task', select(pr.made_in_task, [['mine', 'Only mine'], ['anyone', 'Anyone\'s'], ['off', 'None']], (v) => { pr.made_in_task = v; })),
            field('Branches to leave out', input(pr.ignore_branches.join(', '), (v) => { pr.ignore_branches = v.split(',').map((x) => x.trim()).filter(Boolean); }, { class: 'st-in mono' }), 'wide'))) : null,
        h('div', { class: 'st-row static' }, h('span', { text: 'Keep links to the pages a task makes' }),
          M3.switchControl({ selected: e.artifacts.record, label: 'Keep links to the pages a task makes', onChange: (on) => { e.artifacts.record = on; } }))),
      saveBar('', async () => {
          if (e.default !== SS.data.default) { const r = await api.call('settings_do', { action: 'default', data: { name: e.default } }); if (!r.ok) { SS.said = { ok: false, text: r.status }; return paint(); } }
          if (SS.scope !== 'task') return act('every_task', { side_bar: e.side_bar, pull_requests: pr, artifacts: e.artifacts });
          // "This task only" is picked: the side bar goes to this task, the rest of the page holds for every task; the words say both
          const r = await api.call('settings_do', { action: 'every_task', data: { pull_requests: pr, artifacts: e.artifacts } });
          if (!r.ok) { SS.said = { ok: false, text: r.status }; return paint(); }
          const words = 'Saved: the side bar for this task only, the rest for every task.';
          return act('task', { side_bar: bar }, () => { SS.said.text = words; status(`✓ ${words}`, 'ok'); });
        })];
  }

  // ---- Connections: the services a preset's sessions may use ----------------------------------------------------
  function pageConnections() {
    const c = SS.draft.connections;  // every preset may take connections; a built-in keeps them in the settings file
    const choice = (key, label, options) => h('div', { class: 'st-row static' }, h('span', { text: label }),
      iconed(SERVICE_ICONS[c[key]], select(c[key] || '', [['', 'None'], ...options], (v) => { c[key] = v || null; paint(); document.querySelector(`[data-connection="${key}"]`).focus(); },
        { class: 'st-in st-narrow', 'aria-label': label, 'data-connection': key })));
    return [pageHead('Connections', 'Outside services this team may use.'),
      h('div', { class: 'st-list st-conn' }, choice('task_platform', 'Task platform', [['linear', 'Linear']]), choice('messages', 'Messages', [['slack', 'Slack']]),
        h('div', { class: 'st-row static flex-col items-start gap-2 py-3' }, field('Other tools', chips(c.tools, 'tools', 'tool'), 'w-full'))),
      saveBar('Applies to tasks you start next.', () => act('preset_save', { name: SS.preset, agents: agentsOut(SS.draft.agents), steps: SS.draft.steps, connections: c }))];
  }

  // ---- Appearance: the window's four base colours; a change shows at once and is kept when the picker closes --------
  const COLOURS = [['primary', 'Primary'], ['secondary', 'Secondary'], ['tertiary', 'Tertiary (accent)'], ['background', 'Background (neutral)']];
  const HEX = /^#[0-9a-f]{6}$/i;
  function applyTheme(theme = {}) {
    for (const [k] of COLOURS) {
      if (theme[k]) document.documentElement.style.setProperty(`--theme-${k}`, theme[k]);
      else document.documentElement.style.removeProperty(`--theme-${k}`);
    }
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
      const hex = input(colourOf(k), (v) => { if (pick(k, v)) picker.value = v.toLowerCase(); }, { class: 'st-in mono', maxlength: 7, 'aria-label': `${words}, hex`, 'data-hex': k, onchange: save });
      picker.addEventListener('input', () => { pick(k, picker.value); hex.value = picker.value; });
      return h('div', { class: 'st-row static' }, h('span', { text: words }), h('span', { class: 'flex w-48 items-center gap-3' }, hex, picker));
    };
    const preview = h('div', { class: 'flex flex-wrap items-center gap-4 rounded-large bg-surface p-4', 'data-preview': '' },
      M3.button({ label: 'Filled button' }), M3.filterChip({ label: 'Tonal chip', selected: true }),
      M3.card({ variant: 'filled', title: 'A card', body: 'On the background' }), M3.messageBubble({ from: 'user', content: 'Your chat message' }));
    return [pageHead('Appearance', 'The window\'s four base colours. Every other colour is made from them, and text keeps a readable contrast.'),
      h('div', { class: 'st-list' }, COLOURS.map(colourRow)), preview,
      h('div', { class: 'st-list' }, h('div', { class: 'st-row static' }, h('span', { text: 'Compact folders in Files: a folder that holds only one folder is one row (src/lib), as in VS Code' }),
        withId(M3.switchControl({ selected: prefs.compactFolders, label: 'Compact folders in Files', onChange: (on) => { prefs.compactFolders = on; savePrefs(); S.filesTree?.refresh(); } }), null, { 'data-compact-folders': '' }))),
      h('div', { class: 'st-actions' }, btn('Reset to default', () => { applyTheme(); act('theme', {}); }, { 'data-reset-theme': '' }))];
  }

  function paint() {
    if (!SS.data) return;
    if (!hasTask()) SS.scope = 'all';
    const usesPreset = SS.page === 'team' || SS.page === 'connections' || (SS.page === 'steps' && SS.scope !== 'task');
    const links = (pages, label) => M3.list({ label, selected: SS.page, items: pages.map(([id, words, icon]) => ({ id, label: words, icon })),
      onSelect: (id) => { Object.assign(SS, { page: id, open: null, sub: null, said: null, big: false, scope: 'all' }); paint(); } });
    $('#side-settings').replaceChildren(h('div', { class: 'flex h-9 items-center px-3 text-title-small-emphasized text-on-surface', text: 'Settings' }),
      field('Preset', select(SS.preset, SS.data.presets.map((p) => [p.name, presetWords(p) + (p.name === SS.data.default ? ' · new tasks' : '')]), (v) => { SS.preset = v; Object.assign(SS, { open: null, sub: null, said: null }); drafts(); paint(); },
        { class: 'st-in mono', 'data-preset-pick': '', disabled: !usesPreset, title: usesPreset ? 'The preset these pages show' : 'This page is not about one preset' })),
      links(PAGES, 'Settings for a preset'),
      h('div', { class: 'st-menu-label px-4 pt-4 text-label-medium text-on-surface-variant', text: 'For every task' }), links([['tasks', 'Tasks', 'task_alt'], ['appearance', 'Appearance', 'palette']], 'Settings for every task'));
    $('#view-settings').replaceChildren(
      h('main', { class: 'st-main' }, h('div', { class: 'st-page' },
        SS.data.problem ? h('div', { class: 'st-alert', role: 'alert', text: `The settings file cannot be used as it is, so the usual settings show. ${SS.data.problem}` }) : null,
        { team: pageTeam, part: pagePart, steps: pageSteps, connections: pageConnections, tasks: pageTasks, appearance: pageAppearance }[SS.page](),
        SS.said ? h('div', { class: SS.said.ok ? 'st-said ok' : 'st-said bad', role: SS.said.ok ? 'status' : 'alert', text: SS.said.text }) : null)));
    const bar = $('#view-settings .st-savebar'), said = $('#view-settings .st-said');
    if (bar) bar.parentElement.append(bar);  // last on the page
    if (bar && said) bar.lastChild.replaceWith(said);  // the bar stays in view at the page's foot: what the save said goes in it
    markSave();
  }

  // The new-task line's preset: a dropdown of preset names, on the preset new tasks start with. Filled anew at every
  // opening.
  async function presetChoices(sel) {
    const d = await api.call('settings_get');
    if (d.error || !d.presets) return;
    sel.replaceChildren(...d.presets.filter((p) => !p.problem).map((p) => h('option', { value: p.name, selected: p.name === d.default, text: presetWords(p) })));
  }
  const pickedPreset = () => document.querySelector('#task-preset')?.value || null;

  return { open, paint, dirty, presetChoices, pickedPreset, sessionsChanged, applyTheme };
})();
