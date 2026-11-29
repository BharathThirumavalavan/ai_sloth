// M3 buttons scaled down for a desktop: 28px buttons and icon buttons; 48px ones only in a page's floating button groups.
(function (root) {
  const { h, icon, morphCorners, pressMorph, tooltip, SHAPE } = root.M3;

  const BUTTON = {
    filled: 'border-0 bg-primary text-on-primary hover:shadow-level-1',
    tonal: 'border-0 bg-secondary-container text-on-secondary-container hover:shadow-level-1',
    elevated: 'border-0 bg-surface-container-low text-primary shadow-level-1 hover:shadow-level-2',
    outlined: 'border border-outline-variant bg-transparent text-on-surface-variant disabled:border-on-surface/12',
    error: 'border border-error bg-transparent text-error disabled:border-on-surface/12',
    text: 'border-0 bg-transparent text-primary',
    quiet: 'border-0 bg-transparent text-on-surface-variant',
    floating: 'border-0 bg-surface-container-highest text-on-surface shadow-level-2 hover:shadow-level-3',
  };
  const FILLED_DISABLED = 'disabled:bg-on-surface/12 disabled:shadow-none';
  const BASE = 'state-layer m-0 inline-flex shrink-0 cursor-pointer select-none items-center justify-center font-sans transition duration-200 ease-effects-default disabled:cursor-default disabled:text-on-surface/38';

  const BUTTON_SIZE = { 28: { box: 'h-7 px-3', withIcon: 'pl-2' }, 32: { box: 'h-8 px-4', withIcon: 'pl-3' }, 40: { box: 'h-10 px-6', withIcon: 'pl-4' }, 48: { box: 'h-12 px-6', withIcon: 'pl-4' } };

  function button({ label, variant = 'filled', icon: name, size = 28, disabled, onClick, type = 'button' } = {}) {
    const sized = BUTTON_SIZE[size >= 48 ? 48 : size >= 40 ? 40 : size >= 32 ? 32 : 28];
    const disabledLook = ['outlined', 'error', 'text', 'quiet'].includes(variant) ? '' : FILLED_DISABLED;
    const text = document.createTextNode(label ?? '');
    const el = h('button', { type, disabled, onclick: onClick, 'data-variant': variant,
      class: `${BASE} ${BUTTON[variant]} ${disabledLook} ${variant === 'floating' ? SHAPE.floating : SHAPE.rest} gap-2 text-label-large ${sized.box} ${name ? sized.withIcon : ''}` },
    name && icon(name, { size: 18 }), text);
    el.setLabel = (next) => { text.textContent = next; };
    return variant === 'floating' ? el : pressMorph(el);  // a floating button keeps its shape, as a FAB does
  }

  const ICON_BUTTON = {
    standard: { off: 'border-0 bg-transparent text-on-surface-variant', on: 'border-0 bg-transparent text-primary', disabled: 'disabled:border-on-surface/12' },
    filled: { off: 'border-0 bg-surface-container-highest text-primary', on: 'border-0 bg-primary text-on-primary', plain: 'border-0 bg-primary text-on-primary', disabled: FILLED_DISABLED },
    tonal: { off: 'border-0 bg-surface-container-highest text-on-surface-variant', on: 'border-0 bg-secondary-container text-on-secondary-container', plain: 'border-0 bg-secondary-container text-on-secondary-container', disabled: FILLED_DISABLED },
    outlined: { off: 'border border-outline-variant bg-transparent text-on-surface-variant', on: 'border-0 bg-inverse-surface text-inverse-on-surface', disabled: 'disabled:border-on-surface/12' },
    quiet: { off: 'border-0 bg-transparent text-on-surface-variant', on: 'border-0 bg-secondary-container text-on-secondary-container', disabled: 'disabled:border-on-surface/12' },
  };
  function iconButton({ icon: name, label, variant = 'standard', toggle = false, selected = false, size = 28, disabled, onClick } = {}) {
    const look = ICON_BUTTON[variant];
    const glyph = typeof name === 'string' ? icon(name, { size: size >= 48 ? 24 : size >= 32 ? 20 : 18 }) : name;  // or a drawing of its own (the window's buttons)
    const el = h('button', { type: 'button', disabled, 'aria-label': label, 'data-variant': variant,
      class: `${BASE} ${size >= 48 ? 'size-12' : size >= 32 ? 'size-8' : 'size-7'} ${look.disabled}` }, glyph);
    let painted = '';
    const paint = (on) => {
      const picked = toggle && on;
      const classes = `${toggle ? (on ? look.on : look.off) : (look.plain || look.off)} ${picked ? SHAPE.selected : SHAPE.rest}`;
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
    // the same button in a new state: its corners and colours move there instead of a new button jumping in
    el.set = ({ selected: on, icon: next, label: words, disabled: off } = {}) => {
      if (next != null) glyph.textContent = next;
      if (words != null) { el.setAttribute('aria-label', words); tooltip(el, words); }
      if (off != null) el.disabled = off;
      if (toggle && on != null && String(on) !== el.getAttribute('aria-pressed')) morphCorners(el, () => paint(on));
    };
    if (label) tooltip(el, label);
    return pressMorph(el);
  }

  // M3 Expressive's connected button group: one elevated pill; the buttons touch, their inner corners tighter (theme.css).
  const buttonGroup = ({ buttons = [], label } = {}) =>
    h('div', { role: 'group', 'aria-label': label, class: 'button-group inline-flex items-center gap-0.5 rounded-full bg-surface-container-high p-1 shadow-level-2' }, buttons);

  // A small floating bar of worded actions, the chat's Latest pill's look (a selection's Copy all and Copy to notepad).
  // A press keeps the page's selection.
  function actionPill({ actions = [], label } = {}) {
    const el = h('div', { role: 'toolbar', 'aria-label': label, class: 'inline-flex h-8 items-center gap-0.5 rounded-small bg-surface-container-high px-1 font-sans shadow-level-2' },
      actions.flatMap((a, i) => {
        const b = button({ label: a.label, icon: a.icon, variant: 'quiet', onClick: a.onClick });
        b.dataset.act = a.id;
        b.addEventListener('mousedown', (e) => e.preventDefault());
        return [i ? h('span', { class: 'h-4 w-px bg-outline-variant', 'aria-hidden': 'true' }) : null, b];
      }));
    return el;
  }

  // M3's floating action button: 56px, the large corner, raised; a surface FAB, so nothing is highlighted at rest.
  function fab({ icon: name, label, disabled, onClick } = {}) {
    const glyph = icon(name, { size: 24 });
    const el = h('button', { type: 'button', disabled, 'aria-label': label, onclick: onClick, 'data-variant': 'fab',
      class: `${BASE} ${SHAPE.floating} size-14 border-0 bg-surface-container-high text-primary shadow-level-3 hover:shadow-level-4 ${FILLED_DISABLED}` }, glyph);
    if (label) tooltip(el, label);
    return el;
  }
  // M3's FAB menu: open, the FAB turns into a close button and the items stack above it, right-aligned, each a pill
  // with its icon and label. An item { question, answers } asks in its place: its words, then worded answers.
  function fabMenu({ id, icon: name, label, closeLabel = 'Close', open = false, disabled, items = [], onToggle } = {}) {
    const answer = (a) => {
      const b = button({ label: a.label, variant: a.variant || 'filled', size: 40, onClick: a.onClick });
      Object.assign(b.dataset, { act: a.id, ...(a.tone ? { tone: a.tone } : {}) });
      if (a.title) { b.setAttribute('aria-label', a.title); tooltip(b, a.title); }
      return b;
    };
    const item = (it) => {
      if (it.question) {
        return h('div', { role: 'group', 'aria-label': it.question, class: 'flex items-center gap-2 rounded-full bg-surface-container-high py-1 pl-5 pr-1 shadow-level-3' },
          h('span', { class: 'font-sans text-label-large text-on-surface', text: it.question }), it.answers.map(answer));
      }
      const b = button({ label: it.label, icon: it.icon, variant: it.variant || 'elevated', size: 48, onClick: it.onClick });
      b.dataset.act = it.id;
      b.setAttribute('role', 'menuitem');
      if (it.variant === 'filled') b.classList.add('shadow-level-3');
      return b;
    };
    const trigger = fab({ icon: open ? 'close' : name, label: open ? closeLabel : label, disabled, onClick: onToggle });
    trigger.setAttribute('aria-expanded', String(open));
    if (id) trigger.dataset.act = open ? `${id}-close` : `${id}-edit`;
    const menu = open ? h('div', { role: 'menu', 'aria-label': label, class: 'flex flex-col items-end gap-2' }, items.map(item)) : null;
    const el = h('div', { class: 'flex flex-col items-end gap-3' }, menu, trigger);
    if (menu) root.M3.enter(menu);
    return el;
  }

  Object.assign(root.M3, { button, iconButton, buttonGroup, actionPill, fab, fabMenu });
})(window);
