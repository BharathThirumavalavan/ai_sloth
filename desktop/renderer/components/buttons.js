// Buttons (M3 Expressive, ButtonSmallTokens / IconButtonSmallTokens / Fab*Tokens), sized for a desktop: 28px common
// buttons and icon buttons, 40px FAB. Every one is a full pill or circle that morphs to 8px corners while pressed and
// springs back, with the state layer of theme.css and M3's elevation per state.
(function (root) {
  const { h, icon, animate, pressMorph, tooltip } = root.M3;

  // container + label per variant; hover lifts the elevated, filled and tonal buttons one level (M3: "All Material
  // buttons increase elevation by 1 level when hovered")
  const BUTTON = {
    filled: 'border-0 bg-primary text-on-primary hover:shadow-level-1',
    tonal: 'border-0 bg-secondary-container text-on-secondary-container hover:shadow-level-1',
    elevated: 'border-0 bg-surface-container-low text-primary shadow-level-1 hover:shadow-level-2',
    outlined: 'border border-outline-variant bg-transparent text-on-surface-variant disabled:border-on-surface/12',
    text: 'border-0 bg-transparent text-primary',
  };
  const FILLED_DISABLED = 'disabled:bg-on-surface/12 disabled:shadow-none';
  const BASE = 'state-layer m-0 inline-flex shrink-0 cursor-pointer select-none items-center justify-center rounded-full font-sans transition duration-200 ease-effects-default disabled:cursor-default disabled:text-on-surface/38';

  // button({ label, variant: 'filled'|'tonal'|'elevated'|'outlined'|'text', icon, size: 28|32, disabled, onClick, type })
  // A common button; `icon` is a leading Material Symbol.
  function button({ label, variant = 'filled', icon: name, size = 28, disabled, onClick, type = 'button' } = {}) {
    const el = h('button', { type, disabled, onclick: onClick, 'data-variant': variant,
      class: `${BASE} ${BUTTON[variant]} ${variant === 'outlined' || variant === 'text' ? '' : FILLED_DISABLED} gap-2 text-label-large ${size >= 32 ? 'h-8 px-4' : 'h-7 px-3'} ${name ? (size >= 32 ? 'pl-3' : 'pl-2.5') : ''}` },
    name && icon(name, { size: 18 }), label);
    return pressMorph(el);
  }

  // iconButton({ icon, label, variant: 'standard'|'filled'|'tonal'|'outlined', toggle, selected, size: 28|32, disabled, onClick })
  // An icon button; with `toggle` it keeps a selected state, shown by its colours,
  // a filled glyph and the square-ish selected shape (SelectedContainerShapeRound = CornerMedium).
  const ICON_BUTTON = {
    standard: { off: 'border-0 bg-transparent text-on-surface-variant', on: 'border-0 bg-transparent text-primary' },
    filled: { off: 'border-0 bg-surface-container-highest text-primary', on: 'border-0 bg-primary text-on-primary', plain: 'border-0 bg-primary text-on-primary' },
    tonal: { off: 'border-0 bg-surface-container-highest text-on-surface-variant', on: 'border-0 bg-secondary-container text-on-secondary-container', plain: 'border-0 bg-secondary-container text-on-secondary-container' },
    outlined: { off: 'border border-outline-variant bg-transparent text-on-surface-variant', on: 'border-0 bg-inverse-surface text-inverse-on-surface' },
  };
  function iconButton({ icon: name, label, variant = 'standard', toggle = false, selected = false, size = 28, disabled, onClick } = {}) {
    const look = ICON_BUTTON[variant];
    const glyph = icon(name, { size: size >= 32 ? 20 : 18 });
    const el = h('button', { type: 'button', disabled, 'aria-label': label, 'data-variant': variant,
      class: `${BASE} ${size >= 32 ? 'size-8' : 'size-7'} ${variant !== 'standard' && variant !== 'outlined' ? FILLED_DISABLED : 'disabled:border-on-surface/12'}` }, glyph);
    const paint = (on) => {
      for (const c of [look.off, look.on, look.plain].filter(Boolean).join(' ').split(' ')) el.classList.remove(c);
      el.classList.add(...(toggle ? (on ? look.on : look.off) : (look.plain || look.off)).split(' '));
      el.classList.toggle('rounded-medium', toggle && on);
      el.classList.toggle('rounded-full', !(toggle && on));
      glyph.classList.toggle('icon-filled', toggle && on);
      if (toggle) el.setAttribute('aria-pressed', String(on));
    };
    paint(selected);
    el.addEventListener('click', (e) => {
      if (toggle) {
        const from = getComputedStyle(el).borderTopLeftRadius;
        paint(el.getAttribute('aria-pressed') !== 'true');
        const to = Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius), el.offsetHeight / 2);
        animate(el, { borderRadius: [`${Math.min(parseFloat(from), el.offsetHeight / 2)}px`, `${to}px`] }).then?.(() => { el.style.borderRadius = ''; });
      }
      onClick?.(e);
    });
    if (label) tooltip(el, label);
    return pressMorph(el);
  }

  // FAB colours (FabPrimaryContainerTokens and its siblings); resting level 3, hover 4, pressed back to 3.
  const FAB_COLOR = {
    'primary-container': 'bg-primary-container text-on-primary-container',
    'secondary-container': 'bg-secondary-container text-on-secondary-container',
    'tertiary-container': 'bg-tertiary-container text-on-tertiary-container',
    primary: 'bg-primary text-on-primary',
  };
  // M3 Expressive sizes 56 / 80 / 96 with corners large / large-increased / extra-large, scaled to 40 / 56 / 72.
  const FAB_SIZE = { fab: 'size-10 rounded-medium', medium: 'size-14 rounded-large', large: 'size-18 rounded-large-increased' };
  const FAB_ICON = { fab: 20, medium: 24, large: 24 };
  const FAB_BASE = 'state-layer m-0 inline-flex border-0 shrink-0 cursor-pointer select-none items-center justify-center font-sans shadow-level-3 transition duration-200 ease-effects-default hover:shadow-level-4 active:shadow-level-3 disabled:cursor-default disabled:bg-on-surface/12 disabled:text-on-surface/38 disabled:shadow-none';
  // the pressed corner: one step down the scale
  const FAB_PRESSED = { fab: 8, medium: 12, large: 16 };

  // fab({ icon, label, size: 'fab'|'medium'|'large', color: 'primary-container'|'secondary-container'|'tertiary-container'|'primary', disabled, onClick })
  function fab({ icon: name, label, size = 'fab', color = 'primary-container', disabled, onClick } = {}) {
    const el = h('button', { type: 'button', disabled, onclick: onClick, 'aria-label': label, 'data-size': size,
      class: `${FAB_BASE} ${FAB_SIZE[size]} ${FAB_COLOR[color]}` }, icon(name, { size: FAB_ICON[size], filled: true }));  // M3 draws FAB icons filled
    if (label) tooltip(el, label);
    return pressMorph(el, FAB_PRESSED[size]);
  }

  // extendedFab({ icon, label, color, disabled, onClick }): icon and label, 40px tall (ExtendedFabSmall 56), 12px corners, label large emphasized.
  function extendedFab({ icon: name, label, color = 'primary-container', disabled, onClick } = {}) {
    const el = h('button', { type: 'button', disabled, onclick: onClick,
      class: `${FAB_BASE} ${FAB_COLOR[color]} h-10 gap-2 rounded-medium pl-3 pr-4 text-label-large-emphasized` },
    icon(name, { size: 20, filled: true }), label);
    return pressMorph(el, 8);
  }

  // fabMenu({ icon, label, items: [{ icon, label, onClick }], open }); el.setOpen(bool). The FAB menu (M3 Expressive): the FAB turns into a round close button in primary and its items, pills in
  // primary-container, spring up from it one after another. FabMenuBaselineTokens: close button 56 (here 40),
  // items 56 tall (here 40) with 24 leading and trailing space (here 16), 4px between, title medium labels.
  function fabMenu({ icon: name = 'add', label = 'Open menu', items = [], open = false } = {}) {
    const list = h('div', { role: 'menu', class: 'flex flex-col items-end gap-1' });
    const glyph = icon(name, { size: 20 });
    const toggleBtn = h('button', { type: 'button', 'aria-label': label, 'aria-haspopup': 'menu', 'aria-expanded': 'false',
      class: `${FAB_BASE} size-10 rounded-medium` }, glyph);
    const el = h('div', { class: 'inline-flex flex-col items-end gap-2 font-sans' }, list, toggleBtn);
    const rows = items.map((it) => {
      const row = h('button', { type: 'button', role: 'menuitem', onclick: () => { it.onClick?.(); set(false); },
        class: 'state-layer m-0 inline-flex h-10 cursor-pointer select-none items-center gap-2 rounded-full border-0 bg-primary-container px-4 text-title-medium text-on-primary-container' },
      icon(it.icon, { size: 20, filled: true }), it.label);
      return pressMorph(row);
    });
    let isOpen = null;
    function set(on, instant = false) {
      if (on === isOpen) return;
      isOpen = on;
      toggleBtn.setAttribute('aria-expanded', String(on));
      toggleBtn.classList.remove(...FAB_COLOR[on ? 'primary-container' : 'primary'].split(' '));
      toggleBtn.classList.add(...FAB_COLOR[on ? 'primary' : 'primary-container'].split(' '));
      glyph.textContent = on ? 'close' : name;
      const from = parseFloat(getComputedStyle(toggleBtn).borderTopLeftRadius);
      toggleBtn.classList.toggle('rounded-full', on);
      toggleBtn.classList.toggle('rounded-medium', !on);
      if (!instant) animate(toggleBtn, { borderRadius: [`${Math.min(from, 20)}px`, on ? '20px' : '12px'], transform: ['rotate(-45deg)', 'rotate(0deg)'] }).then?.(() => { toggleBtn.style.borderRadius = ''; });
      if (on) {
        list.replaceChildren(...rows);
        rows.slice().reverse().forEach((row, i) => {
          row.style.opacity = '0';
          setTimeout(() => animate(row, { transform: ['translateY(12px) scale(0.6)', 'translateY(0) scale(1)'], opacity: [0, 1] }, 'spatial-fast', { opacity: 'effects-fast' }), instant ? 0 : i * 30);
        });
        if (instant) rows.forEach((r) => { r.style.opacity = '1'; r.style.transform = 'none'; });
      } else list.replaceChildren();
    }
    toggleBtn.addEventListener('click', () => set(!isOpen));
    el.addEventListener('keydown', (e) => { if (e.key === 'Escape' && isOpen) { set(false); toggleBtn.focus(); } });
    pressMorph(toggleBtn, 8);
    set(open, true);
    el.setOpen = set;
    return el;
  }

  Object.assign(root.M3, { button, iconButton, fab, extendedFab, fabMenu });
})(window);
