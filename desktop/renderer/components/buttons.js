// Buttons sized for a desktop: 28px buttons and icon buttons, 40px FABs. Each is a pill or circle whose corners go to
// 8px while pressed, with M3's state layer and its elevation per state.
(function (root) {
  const { h, icon, animate, morphCorners, pressMorph, tooltip } = root.M3;

  // Container and label per variant; hover lifts the filled, tonal, elevated and floating ones a level, as M3 asks.
  // quiet is a grey text button; floating is a neutral pill over content.
  const BUTTON = {
    filled: 'border-0 bg-primary text-on-primary hover:shadow-level-1',
    tonal: 'border-0 bg-secondary-container text-on-secondary-container hover:shadow-level-1',
    elevated: 'border-0 bg-surface-container-low text-primary shadow-level-1 hover:shadow-level-2',
    outlined: 'border border-outline-variant bg-transparent text-on-surface-variant disabled:border-on-surface/12',
    text: 'border-0 bg-transparent text-primary',
    quiet: 'border-0 bg-transparent text-on-surface-variant',
    floating: 'border-0 bg-surface-container-highest text-on-surface shadow-level-2 hover:shadow-level-3',
  };
  const FILLED_DISABLED = 'disabled:bg-on-surface/12 disabled:shadow-none';
  const BASE = 'state-layer m-0 inline-flex shrink-0 cursor-pointer select-none items-center justify-center rounded-full font-sans transition duration-200 ease-effects-default disabled:cursor-default disabled:text-on-surface/38';

  // Height and side padding per size, and the shorter leading padding beside an icon.
  const BUTTON_SIZE = { 28: { box: 'h-7 px-3', withIcon: 'pl-2.5' }, 32: { box: 'h-8 px-4', withIcon: 'pl-3' } };

  // button({ label, variant: 'filled'|'tonal'|'elevated'|'outlined'|'text'|'quiet'|'floating', icon, size: 28|32, disabled, onClick, type })
  // el.setLabel(text) renames it.
  function button({ label, variant = 'filled', icon: name, size = 28, disabled, onClick, type = 'button' } = {}) {
    const sized = BUTTON_SIZE[size >= 32 ? 32 : 28];
    const disabledLook = ['outlined', 'text', 'quiet'].includes(variant) ? '' : FILLED_DISABLED;
    const text = document.createTextNode(label ?? '');
    const el = h('button', { type, disabled, onclick: onClick, 'data-variant': variant,
      class: `${BASE} ${BUTTON[variant]} ${disabledLook} gap-2 text-label-large ${sized.box} ${name ? sized.withIcon : ''}` },
    name && icon(name, { size: 18 }), text);
    el.setLabel = (next) => { text.textContent = next; };
    return pressMorph(el);
  }

  // iconButton({ icon, label, variant: 'standard'|'filled'|'tonal'|'outlined'|'quiet', toggle, selected, size: 28|32, disabled, onClick })
  // A toggle shows its state by colour, a filled glyph and 12px corners; quiet is a plain icon until selected, then tonal.
  const ICON_BUTTON = {
    standard: { off: 'border-0 bg-transparent text-on-surface-variant', on: 'border-0 bg-transparent text-primary', disabled: 'disabled:border-on-surface/12' },
    filled: { off: 'border-0 bg-surface-container-highest text-primary', on: 'border-0 bg-primary text-on-primary', plain: 'border-0 bg-primary text-on-primary', disabled: FILLED_DISABLED },
    tonal: { off: 'border-0 bg-surface-container-highest text-on-surface-variant', on: 'border-0 bg-secondary-container text-on-secondary-container', plain: 'border-0 bg-secondary-container text-on-secondary-container', disabled: FILLED_DISABLED },
    outlined: { off: 'border border-outline-variant bg-transparent text-on-surface-variant', on: 'border-0 bg-inverse-surface text-inverse-on-surface', disabled: 'disabled:border-on-surface/12' },
    quiet: { off: 'border-0 bg-transparent text-on-surface-variant', on: 'border-0 bg-secondary-container text-on-secondary-container', disabled: 'disabled:border-on-surface/12' },
  };
  function iconButton({ icon: name, label, variant = 'standard', toggle = false, selected = false, size = 28, disabled, onClick } = {}) {
    const look = ICON_BUTTON[variant];
    const glyph = icon(name, { size: size >= 32 ? 20 : 18 });
    const el = h('button', { type: 'button', disabled, 'aria-label': label, 'data-variant': variant,
      class: `${BASE} ${size >= 32 ? 'size-8' : 'size-7'} ${look.disabled}` }, glyph);
    let painted = '';
    const paint = (on) => {
      const picked = toggle && on;
      const classes = `${toggle ? (on ? look.on : look.off) : (look.plain || look.off)} ${picked ? 'rounded-medium' : 'rounded-full'}`;
      if (painted) el.classList.remove(...painted.split(' '));
      el.classList.add(...classes.split(' '));
      painted = classes;
      glyph.classList.toggle('icon-filled', picked);
      if (toggle) el.setAttribute('aria-pressed', String(on));
    };
    paint(selected);
    el.addEventListener('click', (e) => {
      if (toggle) morphCorners(el, () => paint(el.getAttribute('aria-pressed') !== 'true'));
      onClick?.(e);
    });
    if (label) tooltip(el, label);
    return pressMorph(el);
  }

  // FAB colours; it rests at level 3, hovers at 4 and drops back to 3 while pressed.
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

  // extendedFab({ icon, label, color, disabled, onClick }): icon and label, 40px tall (M3: 56) with 12px corners.
  function extendedFab({ icon: name, label, color = 'primary-container', disabled, onClick } = {}) {
    const el = h('button', { type: 'button', disabled, onclick: onClick,
      class: `${FAB_BASE} ${FAB_COLOR[color]} h-10 gap-2 rounded-medium pl-3 pr-4 text-label-large-emphasized` },
    icon(name, { size: 20, filled: true }), label);
    return pressMorph(el, 8);
  }

  // fabMenu({ icon, label, items: [{ icon, label, onClick }], open }); el.setOpen(bool)
  // The FAB turns into a round close button and its items, 40px pills, spring up from it one after another.
  function fabMenu({ icon: name = 'add', label = 'Open menu', items = [], open = false } = {}) {
    const list = h('div', { role: 'menu', class: 'flex flex-col items-end gap-1' });
    const glyph = icon(name, { size: 20 });
    const toggleBtn = h('button', { type: 'button', 'aria-label': label, 'aria-haspopup': 'menu', 'aria-expanded': 'false',
      class: `${FAB_BASE} size-10 rounded-medium` }, glyph);
    const el = h('div', { class: 'inline-flex flex-col items-end gap-2 font-sans' }, list, toggleBtn);
    const rows = items.map((it) => {
      const row = h('button', { type: 'button', role: 'menuitem', onclick: () => { it.onClick?.(); set(false); },
        class: 'state-layer m-0 inline-flex h-10 cursor-pointer select-none items-center gap-2 rounded-full border-0 bg-primary-container px-4 font-sans text-title-medium text-on-primary-container' },
      icon(it.icon, { size: 20, filled: true }), it.label);
      return pressMorph(row);
    });
    const paintToggle = (on) => {
      toggleBtn.setAttribute('aria-expanded', String(on));
      toggleBtn.classList.remove(...FAB_COLOR[on ? 'primary-container' : 'primary'].split(' '));
      toggleBtn.classList.add(...FAB_COLOR[on ? 'primary' : 'primary-container'].split(' '));
      toggleBtn.classList.toggle('rounded-full', on);
      toggleBtn.classList.toggle('rounded-medium', !on);
      glyph.textContent = on ? 'close' : name;
    };
    // The items rise in one after another, the one nearest the button first, `gap` ms apart.
    const showItems = (gap) => {
      list.replaceChildren(...rows);
      rows.slice().reverse().forEach((row, i) => {
        row.style.opacity = '0';
        setTimeout(() => animate(row, { transform: ['translateY(12px) scale(0.6)', 'translateY(0) scale(1)'], opacity: [0, 1] }, 'spatial-fast', { opacity: 'effects-fast' }), i * gap);
      });
    };
    let isOpen = null;
    function set(on, instant = false) {
      if (on === isOpen) return;
      isOpen = on;
      if (instant) paintToggle(on);
      else morphCorners(toggleBtn, () => paintToggle(on), { transform: ['rotate(-45deg)', 'rotate(0deg)'] });
      if (on) showItems(instant ? 0 : 30);
      else list.replaceChildren();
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
