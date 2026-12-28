const WorkMode = (() => {
  const MO = { data: null, fault: '', button: null, panel: null, wanted: null, turn: Promise.resolve() };
  const inTurn = (work) => (MO.turn = MO.turn.then(work));
  const settled = () => MO.turn;
  const modeOf = (id) => MO.data?.modes.find((m) => m.id === id);
  const names = (list) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`);

  function take(overview) {
    if (overview?.modes) MO.data = overview;
    paintButton();
    paintPanel();
  }

  const read = (role = null) => inTurn(async () => {
    const r = await api.call('mode_get', role ? { role } : {});
    if (role && MO.panel) MO.panel.session.textContent = r.session_changes_code === false ? `${roleName(role)} cannot change code in any mode.` : '';
    if (!r.modes) MO.data = null;
    MO.fault = r.modes ? '' : `The working mode could not be read: ${r.error || r.status || 'no answer'}`;
    take(r);
  });

  function pick(id) {
    MO.wanted = id;
    MO.fault = '';
    paintPanel();
    inTurn(async () => {
      if (MO.wanted !== id) return;
      const r = await api.call('mode_set', { mode: id });
      const newest = MO.wanted === id;
      if (newest) MO.wanted = null;
      if (!r.ok) MO.fault = r.status || `Not changed: ${r.error || 'no answer'}`;
      take(r.mode);
      if (newest || !r.ok) status(r.ok ? r.status : MO.fault, r.ok ? 'ok' : 'bad');
    });
  }

  function paintButton() {
    const label = modeOf(MO.data?.mode)?.label;
    MO.button.setLabel(label || 'Mode');
    MO.button.setAttribute('aria-label', label ? `Working mode: ${label}` : 'Working mode, not known');
  }

  function paintPanel() {
    const p = MO.panel;
    if (!p) return;
    const shown = MO.wanted || MO.data?.mode, on = MO.data?.projects || [];
    if (MO.data && !p.slider) {
      p.slider = M3.slider({ label: 'Working mode', stops: MO.data.modes, value: shown, onChange: pick });
      p.slot.replaceChildren(p.slider);
      p.slider.input.focus();
    }
    p.slider?.set(shown);
    p.about.textContent = modeOf(shown)?.about || '';
    p.where.textContent = on.length ? `Applies to every task in ${names(on)}` : '';
    p.fault.textContent = MO.fault || MO.data?.problem || '';
  }

  function open() {
    const line = (attrs) => h('p', { class: 'm-0 empty:hidden', ...attrs });
    const p = { slider: null, slot: h('div', {}, M3.loadingBlock('Reading the mode…')),
      about: line({ class: 'm-0 min-h-10 text-body-medium text-on-surface empty:hidden', 'aria-live': 'polite', 'data-mode-about': '' }),
      where: line({ class: 'm-0 text-label-medium text-on-surface-variant empty:hidden', 'data-mode-where': '' }),
      session: line({ class: 'm-0 text-body-medium text-on-surface empty:hidden', 'data-mode-session': '' }),
      fault: line({ class: 'm-0 text-body-medium text-error empty:hidden', role: 'alert', 'data-mode-fault': '' }) };
    MO.panel = p;
    const panel = h('div', { id: 'mode-panel', role: 'dialog', 'aria-label': 'Working mode', class: 'box-border flex w-80 flex-col gap-3 rounded-large bg-surface-container-high p-4 font-sans shadow-level-2' },
      p.slot, p.about, p.session, p.where, p.fault);
    M3.popover(panel, MO.button, { side: 'above', onClose: () => { if (MO.panel === p) MO.panel = null; } });
    paintPanel();
    read(S.chatWith).then(() => { if (!MO.data && MO.panel === p) p.slot.replaceChildren(); });
  }

  function button() {
    MO.button = withId(M3.button({ label: 'Mode', variant: 'quiet', trailing: 'expand_more', onClick: open }), 'chat-mode', { 'aria-haspopup': 'dialog', 'aria-expanded': 'false' });
    read();
    addEventListener('focus', () => read());
    return MO.button;
  }

  return { button, settled };
})();
