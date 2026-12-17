(function (root) {
  const { h, icon, morphCorners, pressMorph, tooltip, onArrows, SHAPE } = root.M3;

  const BUTTON = {
    filled: 'border-0 bg-primary text-on-primary hover:shadow-level-1',
    tonal: 'border-0 bg-primary-container text-on-primary-container hover:shadow-level-1',
    elevated: 'border-0 bg-surface-container-low text-primary shadow-level-1 hover:shadow-level-2',
    outlined: 'border border-outline-variant bg-transparent text-on-surface-variant disabled:border-on-surface/12',
    error: 'border border-error bg-transparent text-error disabled:border-on-surface/12',
    text: 'border-0 bg-transparent text-primary',
    quiet: 'border-0 bg-transparent text-on-surface-variant',
    floating: 'border-0 bg-surface-container-highest text-on-surface shadow-level-2 hover:shadow-level-3',
  };
  const FILLED_DISABLED = 'disabled:bg-on-surface/12 disabled:shadow-none';
  const BASE = 'state-layer m-0 inline-flex shrink-0 cursor-pointer select-none items-center justify-center font-sans transition duration-200 ease-effects-default disabled:cursor-default disabled:text-on-surface/38';

  const BUTTON_SIZE = { 28: { box: 'h-7 px-3', withIcon: 'pl-2', withTrailing: 'pr-2' }, 32: { box: 'h-8 px-4', withIcon: 'pl-3', withTrailing: 'pr-3' },
    36: { box: 'h-9 px-4', withIcon: 'pl-3', withTrailing: 'pr-3' }, 40: { box: 'h-10 px-6', withIcon: 'pl-4', withTrailing: 'pr-4' },
    48: { box: 'h-12 px-6', withIcon: 'pl-4', withTrailing: 'pr-4' } };

  function button({ label, variant = 'filled', icon: name, trailing, size = 28, disabled, onClick, type = 'button' } = {}) {
    const sized = BUTTON_SIZE[size >= 48 ? 48 : size >= 40 ? 40 : size >= 36 ? 36 : size >= 32 ? 32 : 28];
    const disabledLook = ['outlined', 'error', 'text', 'quiet'].includes(variant) ? '' : FILLED_DISABLED;
    const text = document.createTextNode(label ?? '');
    const el = h('button', { type, disabled, onclick: onClick, 'data-variant': variant,
      class: `${BASE} ${BUTTON[variant]} ${disabledLook} ${variant === 'floating' ? SHAPE.floating : SHAPE.rest} gap-2 text-label-large ${sized.box} ${name ? sized.withIcon : ''} ${trailing ? sized.withTrailing : ''}` },
    name && icon(name, { size: 18 }), text, trailing && icon(trailing, { size: 18 }));
    el.setLabel = (next) => { text.textContent = next; };
    return variant === 'floating' ? el : pressMorph(el);
  }

  const ICON_BUTTON = {
    standard: { off: 'border-0 bg-transparent text-on-surface-variant', on: 'border-0 bg-transparent text-primary', disabled: 'disabled:border-on-surface/12' },
    filled: { off: 'border-0 bg-surface-container-highest text-primary', on: 'border-0 bg-primary text-on-primary', plain: 'border-0 bg-primary text-on-primary', disabled: FILLED_DISABLED },
    tonal: { off: 'border-0 bg-surface-container-highest text-on-surface-variant', on: 'border-0 bg-primary-container text-on-primary-container', plain: 'border-0 bg-primary-container text-on-primary-container', disabled: FILLED_DISABLED },
    outlined: { off: 'border border-outline-variant bg-transparent text-on-surface-variant', on: 'border-0 bg-inverse-surface text-inverse-on-surface', disabled: 'disabled:border-on-surface/12' },
    quiet: { off: 'border-0 bg-transparent text-on-surface-variant', on: 'border-0 bg-primary-container text-on-primary-container', disabled: 'disabled:border-on-surface/12' },
  };
  function iconButton({ icon: name, label, variant = 'standard', toggle = false, selected = false, size = 28, disabled, badge, onClick } = {}) {
    const look = ICON_BUTTON[variant];
    const glyphOf = (n) => (typeof n === 'string' ? icon(n, { size: size >= 48 ? 24 : size >= 32 ? 20 : size >= 28 ? 18 : 16 }) : n);
    let glyph = glyphOf(name), shown = name;
    const el = h('button', { type: 'button', disabled, 'aria-label': label, 'data-variant': variant,
      class: `${BASE} ${size >= 48 ? 'size-12' : size >= 36 ? 'h-9 w-10' : size >= 32 ? 'size-8' : size >= 28 ? 'size-7' : 'size-5'} ${look.disabled}` }, glyph,
    badge && h('span', { class: 'pointer-events-none absolute -right-0.5 -top-0.5 flex' }, badge));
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
    el.set = ({ selected: on, icon: next, label: words, disabled: off } = {}) => {
      if (next != null && next !== shown) {
        if (typeof next === 'string' && typeof shown === 'string') glyph.textContent = next; else { const g2 = glyphOf(next); glyph.replaceWith(g2); glyph = g2; }
        shown = next;
      }
      if (words != null) { el.setAttribute('aria-label', words); tooltip(el, words); }
      if (off != null) el.disabled = off;
      if (toggle && on != null && String(on) !== el.getAttribute('aria-pressed')) morphCorners(el, () => paint(on));
    };
    if (label) tooltip(el, label);
    return pressMorph(el);
  }

  const buttonGroup = ({ buttons = [], label } = {}) =>
    h('div', { role: 'group', 'aria-label': label, class: 'button-group inline-flex items-center gap-0.5 rounded-full bg-surface-container-high p-1 shadow-level-2' }, buttons);

  function splitButton({ label, icon: name, disabled, onClick, menuLabel, items = [], size = 28, wide = false } = {}) {
    const lead = pressMorph(button({ label, icon: name, disabled, onClick, size }), ['14px', '8px', '8px', '14px']);
    const arrow = pressMorph(iconButton({ icon: 'keyboard_arrow_down', label: menuLabel, variant: 'filled', disabled: disabled && items.every((it) => it.disabled), size,
      onClick: () => root.M3.menu({ label: menuLabel, items }).open(arrow, { align: 'end' }) }), ['8px', '14px', '14px', '8px']);
    arrow.setAttribute('aria-haspopup', 'menu');
    if (wide) lead.classList.add('flex-1');
    return h('div', { class: `split-button flex gap-0.5 ${wide ? 'w-full' : ''}` }, lead, arrow);
  }

  function floatingToolbar({ label, buttons = [] } = {}) {
    const el = h('div', { role: 'toolbar', 'aria-label': label, class: 'floating-toolbar inline-flex items-center gap-0.5 rounded-full bg-primary-container px-1 py-2 shadow-level-3' }, buttons);
    onArrows(el, buttons, () => {});
    return el;
  }

  function actionPill({ actions = [], label } = {}) {
    const el = h('div', { role: 'toolbar', 'aria-label': label, class: 'inline-flex h-8 items-center gap-0.5 rounded-full bg-surface-container-high px-1 font-sans shadow-level-2' },
      actions.flatMap((a) => {
        const b = iconButton({ label: a.label, icon: a.icon, onClick: a.onClick });
        b.dataset.act = a.id;
        b.addEventListener('mousedown', (e) => e.preventDefault());
        return [a.split ? h('span', { class: 'mx-0.5 h-4 w-px bg-outline-variant', 'aria-hidden': 'true' }) : null, b];
      }));
    return el;
  }

  function fab({ icon: name, label, extended = false, disabled, onClick } = {}) {
    const glyph = icon(name, { size: 24 });
    const el = h('button', { type: 'button', disabled, 'aria-label': label, onclick: onClick, 'data-variant': 'fab',
      class: `${BASE} ${SHAPE.floating} ${extended ? 'h-14 gap-3 pl-4 pr-5 text-label-large' : 'size-14'} border-0 bg-primary text-on-primary shadow-level-3 hover:shadow-level-4 ${FILLED_DISABLED}` },
    glyph, extended && label);
    if (extended) return pressMorph(el);
    if (label) tooltip(el, label);
    return el;
  }

  function edgeTab({ icon: name, label, onClick } = {}) {
    const dot = h('span', { class: 'absolute -left-1 -top-1 size-2 rounded-full bg-error-container', hidden: true });
    const glyph = icon(name, { size: 18, cls: 'opacity-0 transition-opacity group-hover/edge:opacity-100 group-focus-visible/edge:opacity-100' });
    const el = h('button', { type: 'button', 'aria-label': label, onclick: onClick, 'data-variant': 'edge',
      class: `${BASE} group/edge relative h-16 w-1.5 rounded-l-small rounded-r-none border-0 bg-surface-container-highest p-0 text-on-surface-variant transition-all hover:h-20 hover:w-6 hover:shadow-level-2 focus-visible:h-20 focus-visible:w-6` }, glyph, dot);
    el.setCount = (n, words) => {
      dot.hidden = !n;
      const said = n ? `${label}, ${words}` : label;
      el.setAttribute('aria-label', said);
      tooltip(el, said);
    };
    if (label) tooltip(el, label);
    return el;
  }
  function editActions({ id, label, editing = false, disabled, saveTitle, onEdit, onSave, menu: items = [] } = {}) {
    if (!editing) { const f = fab({ icon: 'edit', label, disabled, onClick: onEdit }); f.dataset.act = `${id}-edit`; return f; }
    const save = button({ label: 'Save', icon: 'check', size: 48, onClick: onSave });
    save.dataset.act = `${id}-save`;
    save.classList.add('shadow-level-3');
    if (saveTitle) tooltip(save, saveTitle);
    const more = iconButton({ icon: 'more_vert', label: 'More actions', size: 48, onClick: () => root.M3.menu({ label: 'More actions', items }).open(more, { side: 'above', align: 'end' }) });
    more.dataset.act = `${id}-more`;
    more.setAttribute('aria-haspopup', 'menu');
    return h('div', { class: 'flex items-center gap-3' }, save, buttonGroup({ buttons: [more] }));
  }

  const fullScreenLook = (on) => ({ icon: on ? 'fullscreen_exit' : 'fullscreen', label: on ? 'Leave full screen (Esc)' : 'Full screen' });
  function fullScreenButton({ target, size = 28, variant } = {}) {
    const grow = () => target.requestFullscreen().then(() => new Promise(requestAnimationFrame)).then(() => root.M3.motion.growFrom(el, target));
    const el = iconButton({ ...fullScreenLook(document.fullscreenElement === target), size, variant, onClick: () => (document.fullscreenElement === target ? document.exitFullscreen() : grow()) });
    el.dataset.fullScreen = '';
    el.paintFullScreen = () => el.set(fullScreenLook(document.fullscreenElement === target));
    return el;
  }
  document.addEventListener('fullscreenchange', () => { for (const b of document.querySelectorAll('[data-full-screen]')) b.paintFullScreen(); });

  Object.assign(root.M3, { button, iconButton, buttonGroup, splitButton, floatingToolbar, actionPill, fab, edgeTab, editActions, fullScreenButton });
})(window);
