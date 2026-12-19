(function (root) {
  const { h, icon, progressCircle } = root.M3;

  const EVENTS = { started: ['smart_toy', 'Agent started'], done: ['task_alt', 'Agent done'], decided: ['gavel', 'Decision logged'], parked: ['bookmark', 'Parked'] };

  const islandRow = ({ lead, text, meta, when, action, quiet }) => h('div', { class: `isl-row${meta ? ' isl-tall' : ''}` }, lead,
    h('span', { class: 'isl-what' }, h('span', { class: `isl-text${quiet ? ' isl-empty' : ''}`, text, title: text }), meta && h('span', { class: 'isl-meta', text: meta, title: meta })),
    when && h('span', { class: 'isl-when', text: when }), action);

  function liveIsland({ label = 'What is going on in this chat' } = {}) {
    let open = false, flip = 'b', up = 'b', state = { title: '', working: 0, checks: null };
    const fold = (cls, ...kids) => h('span', { class: `isl-fold ${cls}` }, h('span', { class: 'isl-in' }, ...kids));
    const rule = () => h('span', { class: 'isl-rule' });
    const badge = h('span', { class: 'isl-badge' }), kind = h('span', { class: 'isl-kind' }), said = h('span', { class: 'isl-said' });
    const title = h('span', { class: 'isl-title' }), hint = h('span', { class: 'isl-hint' }), chev = icon('expand_more', { size: 20, cls: 'isl-chev' });
    const number = h('span', { class: 'isl-n' });
    const spin = h('span', { class: 'isl-spin' }, progressCircle({ size: 24, label: 'Agents working' }), number), idle = icon('check', { size: 20, cls: 'isl-idle' });
    const goal = h('span', { class: 'isl-goal' });
    const head = h('button', { type: 'button', class: 'isl-head', 'aria-expanded': 'false', onclick: () => setOpen(!open) },
      h('span', { class: 'isl-shine', 'aria-hidden': 'true' }),
      fold('isl-toast', badge, h('span', { class: 'isl-two' }, kind, said), rule()),
      fold('isl-a', title, rule()), spin, idle, fold('isl-b', hint), goal, fold('isl-c', chev));
    const body = h('div', { class: 'isl-body', role: 'region', 'aria-label': label, hidden: true });
    const surface = h('div', { class: 'isl' }, head, body);
    const live = h('span', { class: 'isl-sr', 'aria-live': 'polite' });
    const el = h('div', { class: 'isl-dock font-sans', 'data-island': '' }, surface, live);

    const paintLabel = () => head.setAttribute('aria-label', `${state.title}. ${state.working} working. ${state.checks ? `${state.checks[0]} of ${state.checks[1]} goal checks done. ` : ''}${open ? 'Close' : 'Open'} details`);
    const outside = (e) => { if (!el.contains(e.target)) setOpen(false); };
    function setOpen(on) {
      open = on;
      surface.toggleAttribute('data-open', on);
      head.setAttribute('aria-expanded', String(on));
      body.hidden = !on;
      chev.textContent = on ? 'expand_less' : 'expand_more';
      document[on ? 'addEventListener' : 'removeEventListener']('pointerdown', outside, true);
      paintLabel();
    }
    el.addEventListener('keydown', (e) => { if (e.key === 'Escape' && open) { setOpen(false); head.focus(); } });

    el.set = (s) => {
      state = s;
      title.textContent = s.title;
      hint.textContent = s.hint;
      number.textContent = String(s.working);
      spin.hidden = !s.working;
      idle.hidden = !!s.working;
      goal.replaceChildren(icon('flag', { size: 16, filled: true }), s.checks ? `${s.checks[0]}/${s.checks[1]}` : '');
      goal.hidden = !s.checks;
      if (s.up) { up = up === 'a' ? 'b' : 'a'; goal.className = `isl-goal isl-up-${up}`; }
      body.replaceChildren(...s.sections.flatMap((rows, i) => (i ? [h('div', { class: 'isl-div' }), ...rows] : rows)));
      paintLabel();
    };
    el.tell = (what, text) => {
      const [glyph, words] = EVENTS[what];
      flip = flip === 'a' ? 'b' : 'a';
      badge.replaceChildren(icon(glyph, { size: 16, filled: true }));
      kind.textContent = words;
      said.textContent = text;
      Object.assign(surface.dataset, { kind: what, ev: flip });
      live.textContent = `${words}: ${text}`;
    };
    el.setOpen = setOpen;
    return el;
  }

  Object.assign(root.M3, { liveIsland, islandRow });
})(window);
