// List and tree rows, the navigation rail and tabs, each showing its selection as a pill that grows from its centre:
// 28px rows inset 8px, a 40x28 rail indicator, 28px tab pills in a 40px strip.
(function (root) {
  const { h, icon, STATUS_ROLES, animate, arrowTarget, onArrows, tooltip } = root.M3;

  // The indicator: a centred pill whose width springs from 0 to 100% and back, so it grows from the middle with M3's
  // overshoot. It sits under the state layer, which is at z -1.
  const indicator = (color, on) => {
    const pill = h('span', { class: `h-full shrink-0 rounded-full ${color}`, style: { width: on ? '100%' : '0%' } });
    return [h('span', { class: 'pointer-events-none absolute inset-0 -z-20 flex justify-center' }, pill), pill];
  };
  const grow = (pill, on) => on
    ? animate(pill, { width: ['0%', '100%'], opacity: [0, 1] }, 'spatial-fast', { opacity: 'effects-fast' })
    : animate(pill, { width: '0%', opacity: 0 }, 'effects-fast');

  // focusRow(all, target): the one tab stop of a list moves to `target`, which takes focus.
  function focusRow(all, target) {
    for (const r of all) r.row.tabIndex = -1;
    target.row.tabIndex = 0;
    target.row.focus();
  }

  // listKey(key, all, i, { select, toggle }): Up and Down move, stopping at the ends; Enter or Space selects; Right and
  // Left open and close a folder. False for any other key.
  function listKey(key, all, i, { select, toggle }) {
    const here = all[i], open = here.row.getAttribute('aria-expanded');
    if (key === 'ArrowDown' || key === 'ArrowUp') focusRow(all, arrowTarget(all, i, key === 'ArrowDown' ? 1 : -1, false));
    else if (key === 'Enter' || key === ' ') select(here.it.id);
    else if ((key === 'ArrowRight' && open === 'false') || (key === 'ArrowLeft' && open === 'true')) toggle(here.it.id);
    else return false;
    return true;
  }

  // list({ items: [{ id, label, title, icon, iconClass, depth, folder, expanded, trailing }], selected, tree, label, onSelect(id, item), onToggle(id, open) }); el.select(id)
  // A list, or with tree a tree. The selected row takes primary-container and a bold label; picked again, it reaches
  // onSelect again, so a page closed since opens again.
  function list({ items = [], selected = null, tree = false, label, onSelect, onToggle } = {}) {
    const el = h('div', { role: tree ? 'tree' : 'listbox', 'aria-label': label, class: 'flex flex-col gap-0.5 py-1 font-sans' });
    const rows = new Map();
    for (const it of items) {
      const on = it.id === selected;
      const tabStop = on || (selected == null && it === items[0]);
      const [layer, pill] = indicator('bg-primary-container', on);
      const chevron = tree && it.folder ? icon('chevron_right', { size: 18, cls: 'shrink-0 text-on-surface-variant' }) : null;
      if (chevron && it.expanded) chevron.style.transform = 'rotate(90deg)';
      const row = h('div', { role: tree ? 'treeitem' : 'option', 'aria-selected': String(on), tabindex: tabStop ? '0' : '-1',
        'aria-expanded': tree && it.folder ? String(!!it.expanded) : null, 'data-id': it.id, title: it.title,
        class: 'state-layer relative mx-2 flex h-7 shrink-0 cursor-pointer select-none items-center gap-2 rounded-full pr-3 text-label-large text-on-surface-variant aria-selected:text-label-large-emphasized aria-selected:text-on-primary-container',
        style: { paddingLeft: `${(tree && !it.folder ? 30 : 12) + (it.depth || 0) * 16}px` } },
      layer, chevron, it.icon && icon(it.icon, { size: 18, cls: `shrink-0 ${it.iconClass || ''}` }),
      h('span', { class: 'min-w-0 flex-1 truncate', text: it.label }), it.trailing);
      rows.set(it.id, { row, pill, chevron, it });
      row.addEventListener('click', () => { select(it.id); if (chevron) toggle(it.id); });
      el.append(row);
    }
    function select(id) {
      if (id === selected) { onSelect?.(id, rows.get(id).it); return; }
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
      if (i >= 0 && listKey(e.key, all, i, { select, toggle })) e.preventDefault();
    });
    el.select = select;
    return el;
  }

  // rail({ items: [{ id, icon, label, badge }], active, labels, onChange(id) }); el.setActive(id), null for none
  // 56px wide; the active item has a primary pill and a filled icon. A label sits under its pill, or is the tooltip.
  function rail({ items = [], active = null, labels = false, onChange } = {}) {
    const el = h('nav', { class: 'flex w-14 flex-col items-center gap-2 py-3 font-sans' });
    const entries = new Map();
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
      entries.set(it.id, { btn, box, pill, glyph });
      el.append(btn);
    }
    function set(id) {
      if (id === active) return;
      const was = entries.get(active), now = entries.get(id);
      if (was) {
        was.btn.removeAttribute('aria-current');
        was.box.classList.replace('text-on-primary', 'text-on-surface-variant');
        was.glyph.classList.remove('icon-filled');
        grow(was.pill, false);
      }
      active = id;
      if (!now) return;  // null: none is active
      now.btn.setAttribute('aria-current', 'page');
      now.box.classList.replace('text-on-surface-variant', 'text-on-primary');
      now.glyph.classList.add('icon-filled');
      grow(now.pill, true);
      onChange?.(id);
    }
    el.setActive = set;
    return el;
  }

  // tabs({ items: [{ id, label, icon, badge }], active, onChange(id) }); el.setActive(id)
  // One pill slides and stretches to the active tab, whose label is bold. Left and Right move between tabs.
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
      else { moving = true; animate(pill, to).then(() => { moving = false; }); }
    };
    let moving = false;
    function set(id) {
      if (id === active) return;
      for (const b of btns) { const on = b.dataset.id === String(id); b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; }
      active = id;
      place(false);
      onChange?.(id);
    }
    onArrows(el, btns, (b) => set(b.dataset.id));
    const ro = new ResizeObserver(() => { if (!moving) place(true); });  // the tab widths settle once the font loads
    for (const b of [el, ...btns]) ro.observe(b);
    el.setActive = set;
    return el;
  }

  // When a tab's × shows: on hover, focus or while active; or only while active, for a × that only closes the active one.
  const CLOSE_SHOWS = {
    hover: { close: 'inline-flex opacity-0 transition-opacity duration-150 ease-effects-fast group-hover:opacity-100 group-focus-within:opacity-100 group-aria-selected:opacity-100', tab: 'pr-1' },
    active: { close: 'hidden group-aria-selected:inline-flex', tab: 'pr-3 aria-selected:pr-1' },
  };

  // tabPill({ label, icon, chip: { text, role }, active, closeLabel, closeShows, onClick, onClose }); el.setActive(on)
  // A tab as a pill: an icon or a short text chip, the label and a ×. Active, it fills.
  function tabPill({ label, icon: glyph, chip, active = false, closeLabel, closeShows = 'hover', onClick, onClose }) {
    const shows = CLOSE_SHOWS[closeShows];
    const close = h('button', { type: 'button', 'aria-label': closeLabel,
      class: `state-layer m-0 size-5 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 text-current ${shows.close}` },
    icon('close', { size: 14 }));
    tooltip(close, closeLabel);
    close.addEventListener('click', (e) => { e.stopPropagation(); onClose(); });
    const lead = chip
      ? h('span', { class: `rounded-extra-small px-1 font-mono text-label-small-emphasized ${STATUS_ROLES[chip.role || 'neutral'].box}`, text: chip.text })
      : glyph && icon(glyph, { size: 16 });
    const el = h('div', { role: 'tab', tabindex: '0', 'aria-selected': String(active), onclick: onClick,
      class: `group state-layer inline-flex h-7 shrink-0 cursor-pointer select-none items-center gap-2 rounded-full pl-3 font-sans text-label-large text-on-surface-variant aria-selected:bg-secondary-container aria-selected:text-label-large-emphasized aria-selected:text-on-secondary-container ${shows.tab}` },
    lead, h('span', { text: label }), close);
    el.addEventListener('keydown', (e) => {
      if (e.target !== el) return;
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } else if (e.key === 'Delete') onClose();
    });
    el.setActive = (on) => el.setAttribute('aria-selected', String(on));
    return el;
  }

  // editorTab({ label, icon, chip: { text, role }, active, onSelect, onHide }); el.setActive(on)
  // An editor tab whose × only hides it, whatever runs in it keeps running: the tab leaves the strip and onHide fires.
  function editorTab({ label, icon: glyph, chip, active, onSelect, onHide } = {}) {
    const hide = () => {
      const neighbour = [el.nextElementSibling, el.previousElementSibling].find((x) => x?.getAttribute('role') === 'tab');
      el.remove();
      neighbour?.focus();  // keyboard users stay in the strip
      onHide?.();
    };
    const el = tabPill({ label, icon: glyph, chip, active, closeLabel: 'Hide (keeps running)', onClick: () => onSelect?.(), onClose: hide });
    return el;
  }

  // chatChip({ open, onToggle(open) }): "Chat" heading the chat pane; a click opens the chat, and the ×, shown while open, closes it.
  function chatChip({ open = true, onToggle } = {}) {
    const set = (on) => {
      if (on === open) return;
      open = on;
      el.setActive(on);
      onToggle?.(on);
    };
    const el = tabPill({ label: 'Chat', icon: 'forum', active: open, closeLabel: 'Close the chat', closeShows: 'active', onClick: () => set(true), onClose: () => set(false) });
    return el;
  }

  Object.assign(root.M3, { list, rail, tabs, editorTab, chatChip });
})(window);
