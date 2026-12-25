const AdditionRows = (() => {
  const KINDS = [['servers', 'Tool servers'], ['skills', 'Skills'], ['subagents', 'Subagents'], ['commands', 'Commands'], ['instructions', 'Instructions'], ['hooks', 'Hooks'], ['never', 'Never allow']];
  const AD = { host: null, rows: null, fault: '', busy: null, tested: new Map(), picking: null };
  const keyOf = (r) => `${r.kind}/${r.level}/${r.name}`;
  const badge = (role, label) => M3.statusBadge({ role, label, icon: null, small: true });
  const TESTED = { works: ['success', 'Works'], 'sign-in': ['warn', 'Needs a sign-in'], secret: ['warn', 'Secret missing'], program: ['fail', 'Program missing'], failed: ['fail', 'Not working'] };

  async function load() {
    const r = await api.call('setup_rows', {});
    AD.rows = r?.ok ? r.rows : null;
    AD.fault = r?.ok ? '' : r?.status || r?.error || 'No answer';
    paint();
  }

  async function act(row, action, more = {}) {
    AD.busy = `${action} ${keyOf(row)}`;
    paint();
    const r = await api.call('setup_do', { action, kind: row.kind, level: row.level, name: row.name, ...more });
    AD.busy = null;
    if (r?.state) AD.tested.set(keyOf(row), r.state);
    status(r?.status || r?.error || 'No answer', r?.ok ? 'ok' : 'bad');
    if (action === 'sign_in' && r?.ok) { AD.tested.delete(keyOf(row)); await syncShells(); }
    await load();
  }

  async function remove(row) {
    const yes = await askYes({ icon: 'delete', headline: `Remove ${row.name}?`, hook: 'addition-remove', yes: 'Remove',
      body: `Sessions of ${row.level === 'every' ? 'every task' : 'this task'} lose it when they next start.` });
    if (yes) act(row, 'remove');
  }

  async function addWithChat(words = '') {
    status('Starting an ai_sloth setup session…');
    const { model, effort } = typeDefaults((await sessionTypes()).find((t) => t.id === 'setup') || {});
    const r = await AccountRow.startChat({ model, effort, type: 'setup', code: 'off' });
    if (!r?.ok) return AccountRow.notStarted(r);
    status('');
    await readTeam();
    pickChat(r.name);
    if (words && !msg.value) { msg.value = words; msg.dispatchEvent(new Event('input')); }
    msg.focus();
  }

  async function saveFile() {
    const items = AD.rows.filter((r) => AD.picking.has(keyOf(r))).map(({ kind, level, name }) => ({ kind, level, name }));
    const r = await api.call('setup_export', { items });
    if (r?.status || r?.error) status(r.status || r.error, r.ok ? 'ok' : 'bad');
    if (r?.ok) AD.picking = null;
    paint();
  }

  function serverButtons(row) {
    const testing = AD.busy === `test ${keyOf(row)}`, state = TESTED[AD.tested.get(keyOf(row))];
    return [...row.secrets.filter((s) => !s.set).map((s) => M3.button({ label: `Add ${s.name}`, variant: 'text', size: 32, onClick: () => { showSideTab('notes'); openSecretForm({ name: s.name, missing: true }); } })),
      state && badge(...state),
      row.web && M3.button({ label: 'Sign in', variant: 'text', size: 32, disabled: !!AD.busy, onClick: () => act(row, 'sign_in') }),
      withId(M3.button({ label: testing ? 'Testing…' : 'Test', variant: 'text', size: 32, disabled: !!AD.busy, onClick: () => act(row, 'test') }), null, { 'data-test': '' })];
  }

  function rowOf(row) {
    const where = row.level === 'task' ? 'this task' : 'every task';
    const words = [row.about, `for ${where}`, row.types.length && `only ${row.types.join(', ')}`].filter(Boolean).join(' · ');
    const pick = AD.picking && M3.checkbox({ checked: AD.picking.has(keyOf(row)), label: row.name, onChange: (on) => { if (on) AD.picking.add(keyOf(row)); else AD.picking.delete(keyOf(row)); paint(); } });
    const controls = AD.picking ? [] : [...(row.kind === 'servers' ? serverButtons(row) : []),
      ['servers', 'skills'].includes(row.kind) && M3.switchControl({ selected: row.on, label: `${row.name} in this task`, onChange: (on) => act(row, 'switch', { on }) }),
      withId(M3.iconButton({ icon: 'delete', label: `Remove ${row.name}`, disabled: !!AD.busy, onClick: () => remove(row) }), null, { 'data-remove': '' })];
    return h('div', { class: 'st-row static', 'data-addition': row.name, 'data-level': row.level }, pick,
      h('div', { class: 'flex min-w-0 flex-1 flex-col' }, h('span', { text: row.name }), h('span', { class: 'st-sub small', text: words })), ...controls.filter(Boolean));
  }

  function actions() {
    if (AD.picking) return [withId(M3.button({ label: 'Select all', variant: 'text', size: 32, onClick: () => { AD.picking = new Set(AD.rows.map(keyOf)); paint(); } }), null, { 'data-export-all': '' }),
      M3.button({ label: 'Cancel', variant: 'text', size: 32, onClick: () => { AD.picking = null; paint(); } }),
      withId(M3.button({ label: `Save ${AD.picking.size} to a file`, variant: 'filled', size: 32, disabled: !AD.picking.size, onClick: saveFile }), null, { 'data-export-save': '' })];
    return [withId(M3.button({ label: 'Import', icon: 'upload_file', variant: 'text', size: 32, onClick: () => Settings.open('import') }), null, { 'data-additions-import': '' }),
      withId(M3.button({ label: 'Export', icon: 'download', variant: 'text', size: 32, disabled: !AD.rows?.length, onClick: () => { AD.picking = new Set(); paint(); } }), null, { 'data-export': '' }),
      withId(M3.button({ label: 'Add with a chat', icon: 'add', variant: 'tonal', size: 32, onClick: () => addWithChat() }), null, { 'data-additions-add': '' })];
  }

  function paint() {
    if (!AD.host) return;
    const quiet = (text) => h('div', { class: 'st-row static' }, h('span', { class: 'st-dim', text }));
    const groups = KINDS.map(([kind, title]) => [title, (AD.rows || []).filter((r) => r.kind === kind)]).filter(([, rows]) => rows.length);
    const body = AD.fault ? [h('div', { class: 'st-list' }, quiet(AD.fault))]
      : !AD.rows ? [h('div', { class: 'st-list' }, quiet('Reading what is set up'))]
        : !groups.length ? [h('div', { class: 'st-list' }, quiet('Nothing added yet. Add a tool server or a skill in a chat, or import what this computer has.'))]
          : groups.map(([title, rows]) => h('section', { class: 'flex flex-col gap-1' }, h('h3', { class: 'm-0 px-4 text-title-small text-on-surface-variant', text: title }), h('div', { class: 'st-list' }, ...rows.map(rowOf))));
    AD.host.replaceChildren(M3.header({ title: AD.picking ? 'Pick what to export' : 'Added to ai_sloth', size: 'small', actions: actions() }), ...body);
  }

  function section() {
    AD.host = h('section', { class: 'flex flex-col gap-3', 'data-additions': '' });
    AD.picking = null;
    paint();
    load();
    return AD.host;
  }

  return { section, addWithChat };
})();
