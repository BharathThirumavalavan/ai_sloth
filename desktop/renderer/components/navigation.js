(function (root) {
  const { h, icon, animate, motion, arrowTarget, onArrows, tooltip } = root.M3;

  const indicator = (color, on) => {
    const pill = h('span', { class: `h-full shrink-0 rounded-full ${color}`, style: { width: on ? '100%' : '0%' } });
    return [h('span', { class: 'pointer-events-none absolute inset-0 -z-20 flex justify-center' }, pill), pill];
  };

  function focusRow(all, target) {
    for (const r of all) r.row.tabIndex = -1;
    target.row.tabIndex = 0;
    target.row.focus();
  }

  function listKey(key, all, i, { select, toggle }) {
    const here = all[i], open = here.row.getAttribute('aria-expanded');
    if (key === 'ArrowDown' || key === 'ArrowUp') focusRow(all, arrowTarget(all, i, key === 'ArrowDown' ? 1 : -1, false));
    else if (key === 'Enter' || key === ' ') select(here.it.id);
    else if ((key === 'ArrowRight' && open === 'false') || (key === 'ArrowLeft' && open === 'true')) toggle(here.it.id);
    else return false;
    return true;
  }

  function listRow(it, { on, tabStop, tree, roomy }) {
    const [layer, pill] = indicator('bg-primary-container', on);
    const chevron = tree && it.folder ? icon('arrow_drop_down', { size: 18, cls: 'ml-auto shrink-0 text-on-surface-variant' }) : null;
    if (chevron && it.expanded) chevron.style.transform = 'rotate(180deg)';
    const glyph = it.icon ? icon(it.icon, { size: 18, cls: `shrink-0 ${it.iconClass || ''}` }) : null;
    const row = h('div', { role: tree ? 'treeitem' : 'option', 'aria-selected': String(on), tabindex: tabStop ? '0' : '-1',
      'aria-expanded': tree && it.folder ? String(!!it.expanded) : null, 'data-id': it.id, title: it.title,
      class: `state-layer relative mr-2 flex ${roomy ? 'h-10' : 'h-7'} shrink-0 cursor-pointer select-none items-center gap-2 rounded-full px-3 text-label-large text-on-surface-variant aria-expanded:bg-surface-container-high aria-selected:text-label-large-emphasized aria-selected:text-on-primary-container`,
      style: { marginLeft: `calc(var(--list-pad, 12px) + ${(it.depth || 0) * 16 - 4}px)` } },
    layer, glyph, h('span', { class: 'min-w-0 flex-auto truncate', text: it.label }), it.trailing, chevron);
    return { row, pill, chevron, it, glyph };
  }
  function lightRow(r, on) {
    r.row.setAttribute('aria-selected', String(on));
    Object.assign(r.pill.style, { width: on ? '100%' : '0%', opacity: on ? '1' : '0' });
  }
  function tickRow(r, on) {
    r.row.toggleAttribute('data-picked', on);
    if (!r.glyph) return;
    const next = icon(on ? 'check' : r.it.icon, { size: 18, cls: `shrink-0 ${on ? '' : r.it.iconClass || ''}` });
    r.glyph.replaceWith(next);
    r.glyph = next;
  }
  function foldRow(r) {
    const open = r.row.getAttribute('aria-expanded') !== 'true';
    r.row.setAttribute('aria-expanded', String(open));
    animate(r.chevron, { transform: open ? 'rotate(180deg)' : 'rotate(0deg)' });
    return open;
  }

  function list({ items = [], selected = null, tree = false, multi = false, roomy = false, picked = [], label, onSelect, onToggle, onPick, onOpen } = {}) {
    const el = h('div', { role: tree ? 'tree' : 'listbox', 'aria-label': label, 'aria-multiselectable': multi ? 'true' : null, class: 'flex flex-col gap-0.5 py-1 font-sans' });
    const rows = new Map(), picks = new Set(), pickable = (r) => !r.it.folder;
    let anchor = null;
    for (const it of items) {
      const on = it.id === selected, r = listRow(it, { on, tabStop: on || (selected === null && it === items[0]), tree, roomy });
      rows.set(it.id, r);
      r.row.addEventListener('click', (e) => {
        if (multi && !it.folder && e.shiftKey) pickRange(it.id);
        else if (multi && !it.folder && (e.ctrlKey || e.metaKey)) { if (flip(it.id) && picks.size === 1) onSelect?.(it.id, it, e); }
        else { pickNone(); select(it.id, e); if (r.chevron) toggle(it.id); }
      });
      el.append(r.row);
    }
    const paintPick = (id, on) => { lightRow(rows.get(id), on || id === selected); tickRow(rows.get(id), on); };
    function setPicks(ids) {
      for (const k of rows.keys()) if (ids.has(k) !== picks.has(k)) { if (ids.has(k)) picks.add(k); else picks.delete(k); paintPick(k, ids.has(k)); }
      onPick?.([...picks], el);
    }
    function flip(id) {
      const next = new Set(picks), on = !next.has(id);
      if (on) next.add(id); else next.delete(id);
      anchor = id;
      setPicks(next);
      return on;
    }
    function pickRange(id) {
      const ids = [...rows.values()].filter(pickable).map((r) => r.it.id), from = Math.max(0, ids.indexOf(anchor ?? selected)), to = ids.indexOf(id);
      setPicks(new Set(ids.slice(Math.min(from, to), Math.max(from, to) + 1)));
    }
    const pickNone = () => { if (picks.size) setPicks(new Set()); };
    const pickAll = () => setPicks(new Set([...rows.values()].filter(pickable).map((r) => r.it.id)));
    function select(id, e) {
      if (id === selected) { onSelect?.(id, rows.get(id).it, e); return; }
      const was = rows.get(selected), now = rows.get(id), from = was?.pill.getBoundingClientRect();
      if (was) { lightRow(was, false); was.row.tabIndex = -1; }
      lightRow(now, true);
      now.row.tabIndex = 0;
      motion.highlight(from, now.row, now.pill);
      selected = id;
      onSelect?.(id, now.it, e);
    }
    function toggle(id) {
      const r = rows.get(id);
      if (!r.chevron) return;
      const open = foldRow(r);
      onToggle?.(id, open);
    }
    el.addEventListener('keydown', (e) => {
      const all = [...rows.values()], i = all.findIndex((r) => r.row === document.activeElement);
      const picking = multi && ((e.key === 'a' && (e.ctrlKey || e.metaKey)) || (['Escape', 'Enter'].includes(e.key) && picks.size > (e.key === 'Enter' ? 1 : 0)));
      if (picking) { e.stopPropagation(); if (e.key === 'Escape') pickNone(); else if (e.key === 'Enter') onOpen?.([...picks]); else pickAll(); }
      if (picking || (i >= 0 && listKey(e.key, all, i, { select, toggle }))) e.preventDefault();
    });
    el.select = select;
    el.picked = () => [...picks];
    if (multi) queueMicrotask(() => setPicks(new Set([...picks, ...picked.filter((id) => rows.has(id))])));
    return el;
  }

  function lit({ word }, on) {
    for (const c of ['text-label-small-emphasized', 'text-on-surface']) word?.classList.toggle(c, on);
    word?.classList.toggle('text-on-surface-variant', !on);
  }

  function rail({ items = [], active = null, labels = false, onChange } = {}) {
    const el = h('nav', { class: 'flex w-14 flex-col items-center gap-2 py-3 font-sans' });
    const entries = new Map();
    for (const it of items) {
      const on = it.id === active;
      const [layer, pill] = indicator('bg-primary-container', on);
      const glyph = icon(it.icon, { size: 20, filled: on });
      const box = h('span', { class: `state-layer relative flex h-7 w-10 items-center justify-center rounded-full transition-colors duration-150 ease-effects-fast group-focus-visible:outline-3 group-focus-visible:outline-offset-2 group-focus-visible:outline-primary ${on ? 'text-on-primary-container' : 'text-on-surface-variant'}` },
        layer, glyph, it.badge && h('span', { class: 'absolute left-1/2 top-1.5 ml-1 flex' }, it.badge));
      const btn = h('button', { type: 'button', 'aria-label': it.label, 'aria-current': on ? 'page' : null, 'data-id': it.id,
        class: 'group m-0 flex cursor-pointer flex-col items-center gap-1 border-0 bg-transparent p-0 font-sans outline-none' },
      box, labels && h('span', { class: 'text-label-small', text: it.label }));
      if (labels !== true) tooltip(btn, it.label, { side: 'right' });
      root.M3.onPress(btn, () => set(it.id));
      entries.set(it.id, { btn, box, pill, glyph, word: btn.children[1] });
      lit(entries.get(it.id), on);
      el.append(btn);
    }
    function set(id) {
      if (id === active) return;
      const was = entries.get(active), now = entries.get(id);
      if (was) {
        was.btn.removeAttribute('aria-current');
        was.box.classList.replace('text-on-primary-container', 'text-on-surface-variant');
        was.glyph.classList.remove('icon-filled');
        lit(was, false);
        motion.grow(was.pill, false);
      }
      active = id;
      if (!now) return;
      now.btn.setAttribute('aria-current', 'page');
      now.box.classList.replace('text-on-surface-variant', 'text-on-primary-container');
      now.glyph.classList.add('icon-filled');
      lit(now, true);
      motion.grow(now.pill, true);
      onChange?.(id);
    }
    el.setActive = set;
    return el;
  }

  function tabs({ items = [], active = null, onChange } = {}) {
    const pill = h('span', { class: 'pointer-events-none absolute left-0 top-1.5 -z-20 h-7 rounded-full bg-primary-container' });
    const el = h('div', { role: 'tablist', class: 'relative isolate flex h-10 items-center gap-1 px-1 font-sans' }, pill);
    const btns = items.map((it) => {
      const on = it.id === active;
      const b = h('button', { type: 'button', role: 'tab', 'aria-selected': String(on), tabindex: on ? '0' : '-1', 'data-id': it.id,
        class: 'state-layer m-0 inline-flex h-7 shrink-0 cursor-pointer select-none items-center gap-1.5 rounded-full border-0 bg-transparent px-3 font-sans text-label-large text-on-surface-variant transition-colors duration-150 ease-effects-fast aria-selected:text-label-large-emphasized aria-selected:text-on-primary-container' },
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
      else { moving = true; motion.slide(pill, to).then(() => { moving = false; }); }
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
    const ro = new ResizeObserver(() => { if (!moving) place(true); });
    for (const b of [el, ...btns]) ro.observe(b);
    el.setActive = set;
    return el;
  }

  const CLOSE_SHOWS = {
    hover: { close: 'inline-flex opacity-0 transition-opacity duration-150 ease-effects-fast group-hover:opacity-100 group-focus-within:opacity-100 group-aria-selected:opacity-100', tab: 'pr-1' },
    active: { close: 'hidden group-aria-selected:inline-flex', tab: 'pr-3 aria-selected:pr-1' },
    always: { close: 'inline-flex', tab: 'pr-1' },
  };

  const PILL_BUTTON = 'state-layer m-0 size-5 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 text-current';
  function pillButton(part, label, glyph, cls, run) {
    const b = h('button', { type: 'button', 'aria-label': label, 'data-part': part, class: `${PILL_BUTTON} ${cls}` }, glyph);
    tooltip(b, label);
    b.addEventListener('click', (e) => { e.stopPropagation(); run(); });
    return b;
  }
  function tabPill({ label, icon: glyph, picture, note, tip, active = false, closeLabel, closeIcon = 'close', closeShows = 'hover', onClick, onClose, onKeep }) {
    const shows = CLOSE_SHOWS[closeShows];
    const close = pillButton('close', closeLabel, icon(closeIcon, { size: closeIcon === 'circle' ? 12 : 14, filled: closeIcon === 'circle' }), shows.close, onClose);
    const keep = onKeep && pillButton('keep', 'Temporary: keep this tab', icon('swap_horiz', { size: 14 }), 'inline-flex', onKeep);
    const lead = picture || (glyph && icon(glyph, { size: 16 }));
    const el = h('div', { role: 'tab', tabindex: '0', 'aria-selected': String(active), onclick: onClick,
      class: `group state-layer inline-flex h-7 shrink-0 cursor-pointer select-none items-center gap-2 rounded-full pl-3 font-sans text-label-large text-on-surface-variant aria-selected:bg-primary-container aria-selected:text-label-large-emphasized aria-selected:text-on-primary-container ${shows.tab}` },
    lead, h('span', { 'data-part': 'label', class: 'max-w-48 truncate', text: label }),
    note && h('span', { 'data-part': 'note', class: 'text-label-small text-on-surface-variant', text: note }), keep, close);
    el.addEventListener('keydown', (e) => {
      if (e.target !== el) return;
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } else if (e.key === 'Delete') onClose();
    });
    el.setActive = (on) => el.setAttribute('aria-selected', String(on));
    if (tip) tooltip(el, tip);
    return el;
  }

  function editorTab({ label, icon: glyph, picture, note, tip, active, closeLabel = 'Hide (keeps running)', closeIcon, closeShows, onSelect, onHide, onClose, onKeep } = {}) {
    const hide = () => {
      const neighbour = [el.nextElementSibling, el.previousElementSibling].find((x) => x?.getAttribute('role') === 'tab');
      el.remove();
      neighbour?.focus();
      onHide?.();
    };
    const el = tabPill({ label, icon: glyph, picture, note, tip, active, closeLabel, closeIcon, closeShows, onKeep, onClick: () => onSelect?.(), onClose: onClose || hide });
    return el;
  }

  function chatChip({ open = true, tip, onToggle } = {}) {
    const set = (on) => {
      if (on === open) return;
      open = on;
      el.setActive(on);
      onToggle?.(on);
    };
    const el = tabPill({ label: 'Chat', icon: 'forum', tip, active: open, closeLabel: 'Close the chat', closeShows: 'active', onClick: () => set(true), onClose: () => set(false) });
    return el;
  }

  function indexList({ groups = [], selected = null, label, onSelect } = {}) {
    const row = (x) => h('div', { role: 'option', 'aria-selected': String(x.id === selected), tabindex: x.id === selected ? '0' : '-1', 'data-id': x.id, title: x.text ? `${x.title}: ${x.text}` : x.title,
      onclick: () => onSelect?.(x.id),
      class: 'state-layer box-border flex min-w-0 cursor-pointer select-none flex-col gap-0.5 rounded-medium px-3.5 py-2 text-on-surface aria-selected:rounded-large-increased aria-selected:bg-primary-container aria-selected:text-on-primary-container' },
    h('span', { class: 'truncate text-title-medium-emphasized', text: x.title }), x.text && h('span', { class: 'truncate text-label-small opacity-85', text: x.text }));
    const el = h('div', { role: 'listbox', 'aria-label': label, class: 'flex flex-col font-sans' }, groups.map((g) => h('div', { role: 'group', 'aria-label': g.label, 'data-group-id': g.id, class: 'flex flex-col' },
      h('div', { class: 'px-3.5 pt-2.5 pb-1 text-label-small-emphasized text-primary', 'aria-hidden': 'true', text: g.label }), g.items.map(row))));
    const rows = [...el.querySelectorAll('[role=option]')];
    if (rows.length && selected === null) rows[0].tabIndex = 0;
    el.addEventListener('keydown', (e) => {
      const i = rows.indexOf(e.target);
      if (i < 0) return;
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect?.(e.target.dataset.id); return; }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      const all = rows.map((r) => ({ row: r }));
      focusRow(all, arrowTarget(all, i, e.key === 'ArrowDown' ? 1 : -1, false));
    });
    return el;
  }

  function jumpStrip({ items = [], label = 'Jump to', onJump } = {}) {
    return h('nav', { 'aria-label': label, class: 'flex shrink-0 flex-col items-center' }, items.map((x) => h('button', { type: 'button', disabled: !x.enabled, 'data-jump': x.id,
      'aria-label': `${label} ${x.label}`, onclick: () => onJump?.(x.id),
      class: 'state-layer m-0 flex h-4 w-6 cursor-pointer items-center justify-center rounded-extra-small border-0 bg-transparent p-0 font-sans text-label-small-emphasized text-on-surface disabled:cursor-default disabled:font-medium disabled:text-outline-variant',
      text: x.label })));
  }

  Object.assign(root.M3, { list, rail, tabs, editorTab, chatChip, indexList, jumpStrip });
})(window);
