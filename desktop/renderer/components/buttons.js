// M3 buttons scaled down for a desktop: 28px buttons and icon buttons; 48px ones only in a page's floating button groups.
(function (root) {
  const { h, icon, morphCorners, pressMorph, tooltip, SHAPE } = root.M3;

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
    tonal: { off: 'border-0 bg-surface-container-highest text-on-surface-variant', on: 'border-0 bg-primary-container text-on-primary-container', plain: 'border-0 bg-primary-container text-on-primary-container', disabled: FILLED_DISABLED },
    outlined: { off: 'border border-outline-variant bg-transparent text-on-surface-variant', on: 'border-0 bg-inverse-surface text-inverse-on-surface', disabled: 'disabled:border-on-surface/12' },
    quiet: { off: 'border-0 bg-transparent text-on-surface-variant', on: 'border-0 bg-primary-container text-on-primary-container', disabled: 'disabled:border-on-surface/12' },
  };
  function iconButton({ icon: name, label, variant = 'standard', toggle = false, selected = false, size = 28, disabled, onClick } = {}) {
    const look = ICON_BUTTON[variant];
    const glyphOf = (n) => (typeof n === 'string' ? icon(n, { size: size >= 48 ? 24 : size >= 32 ? 20 : 18 }) : n);  // or a drawing of its own (the window's buttons)
    let glyph = glyphOf(name), shown = name;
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
      if (next != null && next !== shown) {  // a name changes the glyph's text; a drawing (a progress circle) takes its place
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

  // M3 Expressive's connected button group: one elevated pill; the buttons touch, their inner corners tighter (theme.css).
  const buttonGroup = ({ buttons = [], label } = {}) =>
    h('div', { role: 'group', 'aria-label': label, class: 'button-group inline-flex items-center gap-0.5 rounded-full bg-surface-container-high p-1 shadow-level-2' }, buttons);

  // M3 Expressive's split button: the action and its menu's arrow 2px apart, outer corners round, inner ones 4px;
  // a press rounds the inner corners up, an open menu rounds the arrow and turns it over (theme.css).
  function splitButton({ label, icon: name, disabled, onClick, menuLabel, items = [] } = {}) {
    const lead = pressMorph(button({ label, icon: name, disabled, onClick }), ['14px', '8px', '8px', '14px']);
    const arrow = pressMorph(iconButton({ icon: 'keyboard_arrow_down', label: menuLabel, variant: 'filled', disabled,
      onClick: () => root.M3.menu({ label: menuLabel, items }).open(arrow, { align: 'end' }) }), ['8px', '14px', '14px', '8px']);
    arrow.setAttribute('aria-haspopup', 'menu');
    return h('div', { class: 'split-button flex gap-0.5' }, lead, arrow);
  }

  // A small floating bar of worded actions, the chat's Latest pill's look (a selection's Copy all and Copy to notepad).
  // A press keeps the page's selection.
  function actionPill({ actions = [], label } = {}) {
    const el = h('div', { role: 'toolbar', 'aria-label': label, class: 'inline-flex h-8 items-center gap-0.5 rounded-full bg-surface-container-high px-1 font-sans shadow-level-2' },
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
  // A page's edit spot (M3 menus): at rest the edit FAB; editing, a filled Save and a ⋮ whose menu (M3.menu items, plain)
  // opens upward; a question { text, answers: icon buttons } asks in the same spot, its words above one joined pill. id names the buttons' data-act: <id>-edit, -save, -more.
  function editActions({ id, label, editing = false, disabled, saveTitle, onEdit, onSave, menu: items = [], question } = {}) {
    if (question) {
      return h('div', { role: 'group', 'aria-label': question.text, class: 'flex flex-col items-end gap-2' },
        h('span', { class: 'rounded-small bg-surface-container-highest px-3 py-1.5 font-sans text-label-medium text-on-surface shadow-level-2', text: question.text }),
        buttonGroup({ buttons: question.answers.map((a) => {
          const b = iconButton({ icon: a.icon, label: a.title, size: 48, onClick: a.onClick });
          Object.assign(b.dataset, { act: a.id, ...(a.tone ? { tone: a.tone } : {}) });
          return b;
        }) }));
    }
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

  Object.assign(root.M3, { button, iconButton, buttonGroup, splitButton, actionPill, fab, editActions });
})(window);
