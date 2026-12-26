const YaanaRow = (() => {
  const BR = { host: null, data: null, busy: false, turn: 0 };

  async function ask(cmd, args) {
    const turn = ++BR.turn;
    BR.busy = cmd !== 'yaana_get';
    paint();
    const r = await api.call(cmd, args);
    if (turn !== BR.turn) return;
    BR.busy = false;
    BR.data = r.yaana || { problem: r.error || r.status || 'No answer.' };
    if (cmd !== 'yaana_get') status(r.status || r.error, r.ok && !r.yaana.problem ? 'ok' : 'bad');
    paint();
  }

  function state() {
    const d = BR.data;
    if (!d) return ['Checking', 'neutral', ''];
    if (d.installed === false) return ['Not installed', 'neutral', d.problem];
    if (d.problem) return ['Not answering', 'warn', d.problem];
    return d.on ? ['On', 'success', 'New sessions get what Yaana has learned.'] : ['Off', 'neutral', 'Sessions get nothing from Yaana.'];
  }

  function paint() {
    if (!BR.host) return;
    const [word, role, detail] = state(), { found, on } = BR.data || {}, had = document.activeElement?.closest?.('[data-yaana-do]')?.dataset.yaanaDo;
    BR.host.replaceChildren(h('div', { class: 'st-row static' }, M3.icon('psychology', { size: 20 }),
      h('div', { class: 'flex min-w-0 flex-1 flex-col' }, h('span', { class: 'flex items-center gap-2' }, 'Yaana', withId(M3.statusBadge({ role, label: word, icon: null, small: true }), null, { 'data-yaana-state': '' })),
        h('span', { class: 'st-sub small', text: detail })),
      withId(M3.iconButton({ icon: 'refresh', label: 'Check again', disabled: BR.busy, onClick: () => ask('yaana_get') }), null, { 'data-yaana-do': 'check' }),
      found && withId(M3.button({ label: 'Open', variant: 'outlined', disabled: BR.busy, onClick: () => ask('yaana_open') }), null, { 'data-yaana-do': 'open' }),
      (found || on) && withId(M3.switchControl({ selected: !!on, disabled: BR.busy, label: 'Use Yaana in new sessions', onChange: (want) => ask('yaana_set', { on: want }) }), null, { 'data-yaana-do': 'switch' })));
    if (had) BR.host.querySelector(`[data-yaana-do="${had}"]`)?.focus();
  }

  function row() {
    BR.host = h('div', { class: 'st-list', 'data-yaana': '' });
    paint();
    ask('yaana_get');
    return BR.host;
  }

  return { row };
})();
