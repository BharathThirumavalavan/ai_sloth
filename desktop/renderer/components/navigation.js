// List and tree rows, the navigation rail and tabs: each shows its selection as a full pill that grows out from its
// centre on the fast spatial spring (NavigationDrawerTokens / ListTokens / NavigationRail*Tokens), sized for a
// desktop: 28px rows inset 8px, a 40x28 rail indicator, 28px tab pills in a 40px strip.
(function (root) {
  const { h, icon, animate, tooltip } = root.M3;

  // The indicator: a pill centred in its box whose width springs from 0 to 100% (and back), so it grows from the middle
  // with M3's overshoot. It sits under the state layer and the content (theme.css: the layer is z -1).
  const indicator = (color, on) => {
    const pill = h('span', { class: `h-full shrink-0 rounded-full ${color}`, style: { width: on ? '100%' : '0%' } });
    return [h('span', { class: 'pointer-events-none absolute inset-0 -z-20 flex justify-center' }, pill), pill];
  };
  const grow = (pill, on) => on
    ? animate(pill, { width: ['0%', '100%'], opacity: [0, 1] }, 'spatial-fast', { opacity: 'effects-fast' })
    : animate(pill, { width: '0%', opacity: 0 }, 'effects-fast');

  // list({ items: [{ id, label, icon, iconClass, depth, folder, expanded, trailing }], selected, tree, label, onSelect(id, item), onToggle(id, open) }); el.select(id)
  // A list (or, with tree, a tree): rows of { id, label, icon, iconClass, depth, folder, expanded, trailing }. One row
  // is selected; it takes primary-container and a bold label (DESIGN.md 2.1). Up and Down move, Enter or Space
  // selects, Right and Left open and close a folder.
  function list({ items = [], selected = null, tree = false, label, onSelect, onToggle } = {}) {
    const el = h('div', { role: tree ? 'tree' : 'listbox', 'aria-label': label, class: 'flex flex-col gap-0.5 py-1 font-sans' });
    const rows = new Map();
    for (const it of items) {
      const on = it.id === selected;
      const [layer, pill] = indicator('bg-primary-container', on);
      const chevron = tree && it.folder ? icon('chevron_right', { size: 18, cls: 'shrink-0 text-on-surface-variant' }) : null;
      if (chevron && it.expanded) chevron.style.transform = 'rotate(90deg)';
      const row = h('div', { role: tree ? 'treeitem' : 'option', 'aria-selected': String(on), tabindex: on || (selected == null && it === items[0]) ? '0' : '-1',
        'aria-expanded': tree && it.folder ? String(!!it.expanded) : null, 'data-id': it.id,
        class: 'state-layer relative mx-2 flex h-7 shrink-0 cursor-pointer select-none items-center gap-2 rounded-full pr-3 text-label-large text-on-surface-variant aria-selected:text-label-large-emphasized aria-selected:text-on-primary-container',
        style: { paddingLeft: `${(tree && !it.folder ? 30 : 12) + (it.depth || 0) * 16}px` } },
      layer, chevron, it.icon && icon(it.icon, { size: 18, cls: `shrink-0 ${it.iconClass || ''}` }),
      h('span', { class: 'min-w-0 flex-1 truncate', text: it.label }), it.trailing);
      rows.set(it.id, { row, pill, chevron, it });
      row.addEventListener('click', () => { select(it.id); if (chevron) toggle(it.id); });
      el.append(row);
    }
    function select(id) {
      if (id === selected) return;
      const was = rows.get(selected), now = rows.get(id);
      if (was) { was.row.setAttribute('aria-selected', 'false'); was.row.tabIndex = -1; grow(was.pill, false); }
      now.row.setAttribute('aria-selected', 'true');
      now.row.tabIndex = 0;
      grow(now.pill, true);
      selected = id;
      onSelect?.(id, now.it);
    }
    function toggle(id) {
      const r = rows.get(id);
      if (!r.chevron) return;
      const open = r.row.getAttribute('aria-expanded') !== 'true';
      r.row.setAttribute('aria-expanded', String(open));
      animate(r.chevron, { transform: open ? 'rotate(90deg)' : 'rotate(0deg)' });
      onToggle?.(id, open);
    }
    el.addEventListener('keydown', (e) => {
      const all = [...rows.values()], i = all.findIndex((r) => r.row === document.activeElement);
      if (i < 0) return;
      const go = (j) => { const r = all[Math.max(0, Math.min(all.length - 1, j))]; all.forEach((x) => { x.row.tabIndex = -1; }); r.row.tabIndex = 0; r.row.focus(); };
      if (e.key === 'ArrowDown') go(i + 1);
      else if (e.key === 'ArrowUp') go(i - 1);
      else if (e.key === 'Enter' || e.key === ' ') select(all[i].it.id);
      else if (e.key === 'ArrowRight' && all[i].row.getAttribute('aria-expanded') === 'false') toggle(all[i].it.id);
      else if (e.key === 'ArrowLeft' && all[i].row.getAttribute('aria-expanded') === 'true') toggle(all[i].it.id);
      else return;
      e.preventDefault();
    });
    el.select = select;
    return el;
  }

  // rail({ items: [{ id, icon, label, badge }], active, labels, onChange(id) }); el.setActive(id)
  // The navigation rail: 56px wide, items of { id, icon, label, badge }. The active one has a 40x28 primary pill that
  // grows from its centre and a filled icon (DESIGN.md 2.2); the others show a hover pill (the state layer). With
  // labels, each label sits under its pill; without, it is the tooltip.
  function rail({ items = [], active = null, labels = false, onChange } = {}) {
    const el = h('nav', { class: 'flex w-14 flex-col items-center gap-2 py-3 font-sans' });
    const its = new Map();
    for (const it of items) {
      const on = it.id === active;
      const [layer, pill] = indicator('bg-primary', on);
      const glyph = icon(it.icon, { size: 20, filled: on });
      const box = h('span', { class: `state-layer relative flex h-7 w-10 items-center justify-center rounded-full transition-colors duration-150 ease-effects-fast group-focus-visible:outline-3 group-focus-visible:outline-offset-2 group-focus-visible:outline-secondary ${on ? 'text-on-primary' : 'text-on-surface-variant'}` },
        layer, glyph, it.badge && h('span', { class: 'absolute right-1 top-0.5' }, it.badge));
      const btn = h('button', { type: 'button', 'aria-label': it.label, 'aria-current': on ? 'page' : null, 'data-id': it.id,
        class: 'group m-0 flex cursor-pointer flex-col items-center gap-1 border-0 bg-transparent p-0 font-sans outline-none' },
      box, labels && h('span', { class: `text-label-small ${on ? 'text-label-small-emphasized text-on-surface' : 'text-on-surface-variant'}`, text: it.label }));
      if (!labels) tooltip(btn, it.label, { side: 'right' });
      btn.addEventListener('click', () => set(it.id));
      its.set(it.id, { btn, box, pill, glyph });
      el.append(btn);
    }
    function set(id) {
      if (id === active) return;
      const was = its.get(active), now = its.get(id);
      if (was) {
        was.btn.removeAttribute('aria-current');
        was.box.classList.replace('text-on-primary', 'text-on-surface-variant');
        was.glyph.classList.remove('icon-filled');
        grow(was.pill, false);
      }
      now.btn.setAttribute('aria-current', 'page');
      now.box.classList.replace('text-on-surface-variant', 'text-on-primary');
      now.glyph.classList.add('icon-filled');
      grow(now.pill, true);
      active = id;
      onChange?.(id);
    }
    el.setActive = set;
    return el;
  }

  // tabs({ items: [{ id, label, icon, badge }], active, onChange(id) }); el.setActive(id)
  // Tabs as pills (DESIGN.md 2.3): one secondary-container pill slides and stretches to the active tab on the fast
  // spatial spring; the active label is bold. Left and Right move between tabs.
  function tabs({ items = [], active = null, onChange } = {}) {
    const pill = h('span', { class: 'pointer-events-none absolute left-0 top-1.5 -z-20 h-7 rounded-full bg-secondary-container' });
    const el = h('div', { role: 'tablist', class: 'relative isolate flex h-10 items-center gap-1 px-1 font-sans' }, pill);
    const btns = items.map((it) => {
      const on = it.id === active;
      const b = h('button', { type: 'button', role: 'tab', 'aria-selected': String(on), tabindex: on ? '0' : '-1', 'data-id': it.id,
        class: 'state-layer m-0 inline-flex h-7 shrink-0 cursor-pointer select-none items-center gap-1.5 rounded-full border-0 bg-transparent px-3 font-sans text-label-large text-on-surface-variant transition-colors duration-150 ease-effects-fast aria-selected:text-label-large-emphasized aria-selected:text-on-secondary-container' },
      it.icon && icon(it.icon, { size: 16 }), it.label, it.badge);
      b.addEventListener('click', () => set(it.id));
      el.append(b);
      return b;
    });
    const place = (instant) => {
      const b = btns.find((x) => x.dataset.id === String(active));
      if (!b) { pill.style.width = '0px'; return; }
      const to = { transform: `translateX(${b.offsetLeft}px)`, width: `${b.offsetWidth}px` };
      if (instant) Object.assign(pill.style, to);
      else { moving = true; Promise.resolve(animate(pill, to)).then(() => { moving = false; }); }
    };
    let moving = false;
    function set(id) {
      if (id === active) return;
      for (const b of btns) { const on = b.dataset.id === String(id); b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; }
      active = id;
      place(false);
      onChange?.(id);
    }
    el.addEventListener('keydown', (e) => {
      const i = btns.indexOf(document.activeElement);
      if (i < 0 || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft')) return;
      const b = btns[(i + (e.key === 'ArrowRight' ? 1 : -1) + btns.length) % btns.length];
      b.focus();
      set(b.dataset.id);
    });
    const ro = new ResizeObserver(() => { if (!moving) place(true); });  // the tab widths settle once the font loads
    for (const b of [el, ...btns]) ro.observe(b);
    el.setActive = set;
    return el;
  }

  Object.assign(root.M3, { list, rail, tabs });
})(window);
