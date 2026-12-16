const ImportSettings = (() => {
  const GROUPS = [['skills', 'Skills'], ['subagents', 'Subagents'], ['servers', 'Tool servers'], ['hooks', 'Hooks']];
  const STATE_BADGE = { new: ['info', 'New'], changed: ['info', 'Changed'], imported: ['neutral', 'Imported'] };
  const IS = { groups: null, host: null, picked: new Set(), results: new Map(), done: null, later: 0, running: false };
  const keyOf = (item) => `${item.group}/${item.name}`;
  const badge = (role, label) => M3.statusBadge({ role, label, icon: null, small: true });

  async function load() {
    const r = await api.call('import_list', {});
    IS.groups = r?.ok && r.groups ? r.groups : null;
    IS.picked.clear();
    IS.results.clear();
    paint();
  }

  async function run(items) {
    IS.running = true;
    paint();
    const r = await api.call('import_run', { items: items.map(({ group, name }) => ({ group, name })) });
    IS.running = false;
    status(r?.status || r?.error || 'No answer', r?.ok ? 'ok' : 'bad');
    for (const one of r?.items || []) {
      IS.results.set(keyOf(one), one);
      if (one.ok) IS.picked.delete(keyOf(one));
    }
    if (r?.imported) {
      IS.done = { count: (IS.done?.count || 0) + IS.later + r.imported, words: r.status };
      IS.later = 0;
      Statusbar.unpin('restart');
    }
    paint();
  }

  function addSecret(name) {
    showSideTab('notes');
    openSecretForm(S.secretList?.find((s) => s.name === name) ?? { name, missing: true });
  }

  async function restartAll() {
    const r = await api.call('restart_all', {});
    say(r || { error: 'Not restarted: no answer' });
  }

  function remindLater() {
    IS.later += IS.done.count;
    IS.done = null;
    const words = `Restart to load ${IS.later} imported items`;
    Statusbar.pin(M3.barItem('restart', words, [M3.icon('restart_alt', { size: 14 }), words], 'plain', restartAll));
    paint();
  }

  const restartRow = () => h('div', { class: 'st-list', 'data-import-restart': '' }, h('div', { class: 'st-row static' }, M3.icon('restart_alt', { size: 20 }),
    h('span', { class: 'flex-1', text: IS.done.words }),
    M3.button({ label: 'Later', variant: 'text', size: 32, onClick: remindLater }),
    M3.button({ label: 'Restart ai_sloth', variant: 'filled', size: 32, onClick: restartAll })));

  function trailing(item) {
    const result = IS.results.get(keyOf(item)), state = STATE_BADGE[item.state];
    const secrets = (item.secrets || []).flatMap((s) => (s.set ? [badge('success', s.name)]
      : [badge('warn', `${s.name} missing`), M3.button({ label: 'Add in Secrets', variant: 'text', onClick: () => addSecret(s.name) })]));
    if (result?.ok) return [...secrets, badge('success', 'Imported')];
    if (result) return [...secrets, badge('fail', result.status), M3.button({ label: 'Try again', variant: 'tonal', onClick: () => run([item]) })];
    return [...secrets, state && badge(...state)];
  }

  function itemRow(item, onTick) {
    const box = M3.checkbox({ checked: IS.picked.has(keyOf(item)), label: item.name, onChange: (on) => onTick(item, on) });
    const row = h('label', { class: 'st-row static', 'data-import-item': item.name }, box,
      h('div', { class: 'flex min-w-0 flex-1 flex-col' }, h('span', { text: item.name }), h('span', { class: 'st-sub small', text: [item.from, item.about].filter(Boolean).join(' · ') })),
      ...trailing(item));
    return { row, box };
  }

  function group([id, title], sync) {
    const items = IS.groups[id] || [];
    const count = h('span', { class: 'st-dim' });
    const all = M3.checkbox({ label: `Select all ${title}`, onChange: (on) => { for (const item of items) tick(item, on); for (const r of rows) r.box.set({ checked: on }); } });
    const tick = (item, on) => { if (on) IS.picked.add(keyOf(item)); else IS.picked.delete(keyOf(item)); refresh(); sync(); };
    const rows = items.map((item) => itemRow(item, tick));
    const refresh = () => {
      const n = items.filter((item) => IS.picked.has(keyOf(item))).length;
      count.textContent = `${n} of ${items.length}`;
      all.set({ checked: n > 0 && n === items.length, mixed: n > 0 && n < items.length });
    };
    refresh();
    return h('section', { class: 'flex flex-col gap-1', 'data-import-group': id }, M3.header({ title, size: 'small', actions: [count] }),
      h('div', { class: 'st-list' }, items.length ? h('label', { class: 'st-row static', 'data-import-all': '' }, all, h('span', { class: 'flex-1', text: 'Select all' })) : null,
        ...rows.map((r) => r.row),
        items.length ? null : h('div', { class: 'st-row static' }, h('span', { class: 'st-dim', text: `No ${title.toLowerCase()} on this device` }))));
  }

  function paint() {
    if (!IS.host?.isConnected) return;
    if (!IS.groups) return IS.host.replaceChildren(h('p', { class: 'm-0 px-4 text-body-medium text-on-surface-variant', 'data-import-empty': '', text: 'Import is not available yet' }));
    const go = M3.button({ label: 'Pick items', variant: 'filled', size: 40, disabled: true, onClick: () => run(GROUPS.flatMap(([id]) => (IS.groups[id] || []).filter((item) => IS.picked.has(keyOf(item))))) });
    const sync = () => {
      const n = IS.picked.size;
      go.disabled = !n || IS.running;
      go.setLabel(n ? `Import ${n}` : 'Pick items');
    };
    sync();
    IS.host.replaceChildren(IS.done ? restartRow() : '', ...GROUPS.map((g) => group(g, sync)),
      h('div', { class: 'st-actions flex justify-end gap-2', 'data-import-run': '' }, go));
  }

  function page() {
    IS.host = h('div', { class: 'flex flex-col gap-4', 'data-import': '' });
    load();
    return [pageHead('Import from this device'), IS.host];
  }

  return { page };
})();
