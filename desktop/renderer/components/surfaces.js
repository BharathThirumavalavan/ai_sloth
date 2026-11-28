// Headers, the top-bar title, cards, the floating card, menu, dialog, divider, the MaterialShapes avatar and badge, and
// the elevation sample. Elevation follows M3: tone first (bg-level-N or a surface-container role), a shadow only on
// floating things (shadow-level-N), one level up on hover, level changes on the effects curve.
(function (root) {
  const { h, icon, animate } = root.M3;
  const svgEl = (tag, attrs) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };

  // MaterialShapes in a 0..1 box. Arch is exact (MaterialShapes.arch: two corners fully rounded, two at 0.2, turned
  // -135 degrees). Cookie9Sided is nine round lobes (circles through radius-0.8 valleys and the rim) with rounded
  // valleys; Sunny is RoundedPolygon.star(8, 0.8, rounding 0.15) with one quadratic per corner (shortcut: both drawn
  // to match m3.material.io's shape chart by eye, not graphics-shapes' exact curves; port it if a shape must morph).
  const SHAPES = {
    arch: 'M0 0.5A0.5 0.5 0 0 1 1 0.5V0.8586A0.1414 0.1414 0 0 1 0.8586 1H0.1414A0.1414 0.1414 0 0 1 0 0.8586Z',
    cookie9: 'M0.3823 0.0665A0.1375 0.1375 0 0 1 0.6177 0.0665A0.0600 0.0600 0 0 0 0.6885 0.0922A0.1375 0.1375 0 0 1 0.8688 0.2435A0.0600 0.0600 0 0 0 0.9065 0.3088A0.1375 0.1375 0 0 1 0.9474 0.5406A0.0600 0.0600 0 0 0 0.9343 0.6148A0.1375 0.1375 0 0 1 0.8166 0.8187A0.0600 0.0600 0 0 0 0.7589 0.8671A0.1375 0.1375 0 0 1 0.5377 0.9477A0.0600 0.0600 0 0 0 0.4623 0.9477A0.1375 0.1375 0 0 1 0.2411 0.8671A0.0600 0.0600 0 0 0 0.1834 0.8187A0.1375 0.1375 0 0 1 0.0657 0.6148A0.0600 0.0600 0 0 0 0.0526 0.5406A0.1375 0.1375 0 0 1 0.0935 0.3088A0.0600 0.0600 0 0 0 0.1312 0.2435A0.1375 0.1375 0 0 1 0.3115 0.0922A0.0600 0.0600 0 0 0 0.3823 0.0665Z',
    sunny: 'M0.9784 0.4492Q1.0216 0.5000 0.9784 0.5508L0.9020 0.6404Q0.8855 0.6597 0.8835 0.6849L0.8741 0.8024Q0.8688 0.8688 0.8024 0.8741L0.6849 0.8835Q0.6597 0.8855 0.6404 0.9020L0.5508 0.9784Q0.5000 1.0216 0.4492 0.9784L0.3596 0.9020Q0.3403 0.8855 0.3151 0.8835L0.1976 0.8741Q0.1312 0.8688 0.1259 0.8024L0.1165 0.6849Q0.1145 0.6597 0.0980 0.6404L0.0216 0.5508Q-0.0216 0.5000 0.0216 0.4492L0.0980 0.3596Q0.1145 0.3403 0.1165 0.3151L0.1259 0.1976Q0.1312 0.1312 0.1976 0.1259L0.3151 0.1165Q0.3403 0.1145 0.3596 0.0980L0.4492 0.0216Q0.5000 -0.0216 0.5508 0.0216L0.6404 0.0980Q0.6597 0.1145 0.6849 0.1165L0.8024 0.1259Q0.8688 0.1312 0.8741 0.1976L0.8835 0.3151Q0.8855 0.3403 0.9020 0.3596L0.9784 0.4492Z',
  };

  // shape(name, cls): an svg of a MaterialShape filling its box, coloured by its text colour (fill-current)
  function shape(name, cls = '') {
    const s = svgEl('svg', { viewBox: '0 0 1 1', class: `pointer-events-none absolute inset-0 size-full fill-current ${cls}`, 'aria-hidden': 'true' });
    s.append(svgEl('path', { d: SHAPES[name] }));
    return s;
  }

  // header({ title, size: 'small'|'medium'|'large'|'headline', actions: [elements] }): a header in the emphasized type
  // styles, sentence case; actions sit at its end.
  const HEADER = { small: 'text-title-small-emphasized', medium: 'text-title-medium-emphasized', large: 'text-title-large-emphasized', headline: 'text-headline-small-emphasized' };
  function header({ title, size = 'small', actions = [], level = 2 } = {}) {
    return h('div', { class: `flex min-h-9 items-center gap-1 font-sans ${size === 'headline' || size === 'large' ? 'px-4' : 'px-3'}` },
      h(`h${level}`, { class: `m-0 min-w-0 flex-1 truncate text-on-surface ${HEADER[size]}`, text: title }), ...actions);
  }

  // brandTitle({ title, src }): the top bar's name, the app's original square icon at 20px (brand/icon-original.png,
  // a copy of desktop/icon-original.png) then the name in Quicksand bold. src is the icon's url from the page.
  function brandTitle({ title = 'ai_sloth', src = 'components/brand/icon-original.png' } = {}) {
    return h('span', { class: 'inline-flex items-center gap-2 font-sans text-title-small-emphasized text-on-surface' },
      h('img', { src, alt: '', width: '20', height: '20', class: 'size-5 shrink-0' }), title);
  }

  // card({ variant: 'elevated'|'filled'|'outlined', title, body, actions, onClick }): M3 cards (12px corners). Elevated
  // rests at level 1, filled and outlined at 0; with onClick the card is interactive and rises one level on hover.
  const CARD = {
    elevated: 'bg-surface-container-low shadow-level-1',
    filled: 'bg-surface-container-highest',
    outlined: 'border border-outline-variant bg-surface',
  };
  const CARD_HOVER = { elevated: 'hover:shadow-level-2', filled: 'hover:shadow-level-1', outlined: 'hover:shadow-level-1' };
  function card({ variant = 'filled', title, body, actions = [], children = [], onClick } = {}) {
    const el = h('div', { 'data-variant': variant, onclick: onClick, role: onClick ? 'button' : null, tabindex: onClick ? '0' : null,
      class: `box-border flex flex-col gap-1 rounded-medium p-4 font-sans transition-shadow duration-200 ease-effects-default data-dragged:shadow-level-4 ${CARD[variant]} ${onClick ? `state-layer cursor-pointer text-on-surface ${CARD_HOVER[variant]}` : ''}` },
    title && h('div', { class: 'text-title-medium-emphasized text-on-surface', text: title }),
    body && h('div', { class: 'text-body-medium text-on-surface-variant', text: body }),
    ...children,
    actions.length > 0 && h('div', { class: 'mt-3 flex justify-end gap-2' }, ...actions));
    if (onClick) el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(e); } });
    return el;
  }

  // floatingCard({ icon, title, body, actions }): the one floating panel (DESIGN.md 2.6): 28px corners,
  // surface-container-highest, level 3, a Sunny badge in primary-container. M3.enter(el) brings it in.
  function floatingCard({ icon: name = 'auto_awesome', title, body, actions = [] } = {}) {
    return h('div', { role: 'dialog', 'aria-label': title, class: 'box-border flex w-75 flex-col gap-2 rounded-extra-large bg-surface-container-highest p-4 font-sans shadow-level-3' },
      h('div', { class: 'flex items-center gap-3' },
        h('span', { class: 'relative flex size-7 shrink-0 items-center justify-center text-primary-container' }, shape('sunny'), icon(name, { size: 16, cls: 'relative text-on-primary-container' })),
        h('span', { class: 'text-title-medium-emphasized text-paper', text: title })),
      body && h('div', { class: 'line-clamp-2 text-body-medium text-on-surface-variant', text: body }),
      actions.length > 0 && h('div', { class: 'mt-1 flex gap-2' }, ...actions));
  }

  // popover(panel, anchor, { onClose }) -> close(): springs a floating panel open under its anchor, inside the window.
  // It closes on Escape or a click outside it and the anchor; close() also closes it.
  function popover(panel, anchor, { onClose } = {}) {
    const r = anchor.getBoundingClientRect();
    panel.classList.add('fixed', 'z-50');
    document.body.append(panel);
    const left = Math.max(4, Math.min(r.left, innerWidth - panel.offsetWidth - 4));
    Object.assign(panel.style, { left: `${left}px`, top: `${r.bottom + 4}px`, transformOrigin: left < r.left ? 'top right' : 'top left' });
    const outside = (e) => { if (!panel.contains(e.target) && !anchor.contains(e.target)) close(); };
    const escape = (e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } };
    setTimeout(() => document.addEventListener('pointerdown', outside), 0);
    panel.addEventListener('keydown', escape);
    let closed = false;
    function close() {
      if (closed) return;
      closed = true;
      document.removeEventListener('pointerdown', outside);
      panel.removeEventListener('keydown', escape);
      animate(panel, { opacity: 0 }, 'effects-fast').then(() => { panel.remove(); panel.style.opacity = ''; });
      anchor.focus?.();
      onClose?.();
    }
    animate(panel, { transform: ['scaleY(0.6)', 'scaleY(1)'], opacity: [0, 1] }, 'spatial-fast', { opacity: 'effects-fast' });
    return close;
  }

  // menu({ items: [{ label, icon, shortcut, selected, disabled, onClick } | 'divider'], onClose }): the M3 Expressive
  // menu: 16px corners, 4px padding, 12px item corners, level 2. open(anchor) springs it open under the anchor (and
  // closes on a pick, Escape or a click outside); the element alone is the static menu.
  function menu({ items = [], label, onClose } = {}) {
    const el = h('div', { role: 'menu', 'aria-label': label, tabindex: '-1',
      class: 'box-border flex min-w-44 flex-col rounded-large bg-surface-container-highest p-1 font-sans shadow-level-2 outline-none' });
    const rows = [];
    for (const it of items) {
      if (it === 'divider') { el.append(h('div', { role: 'separator', class: 'mx-2 my-1 h-px shrink-0 bg-outline-variant' })); continue; }
      const row = h('button', { type: 'button', role: 'menuitem', disabled: it.disabled, 'aria-checked': it.selected ? 'true' : null,
        class: `state-layer m-0 flex h-7 shrink-0 cursor-pointer items-center gap-3 rounded-medium border-0 px-3 text-left font-sans text-label-large disabled:cursor-default disabled:text-on-surface/38 ${it.selected ? 'bg-secondary-container text-label-large-emphasized text-on-secondary-container' : 'bg-transparent text-on-surface'}` },
      it.icon && icon(it.icon, { size: 18, cls: it.selected ? '' : 'text-on-surface-variant' }), h('span', { class: 'flex-1', text: it.label }),
      it.shortcut && h('span', { class: 'text-label-medium text-on-surface-variant', text: it.shortcut }));
      row.addEventListener('click', () => { it.onClick?.(); el.close?.(); });
      rows.push(row);
      el.append(row);
    }
    el.addEventListener('keydown', (e) => {
      const live = rows.filter((r) => !r.disabled), i = live.indexOf(document.activeElement);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); live[(i + (e.key === 'ArrowDown' ? 1 : -1) + live.length) % live.length]?.focus(); }
    });
    el.open = (anchor) => {
      el.close = popover(el, anchor, { onClose });
      rows.find((x) => !x.disabled)?.focus();
    };
    return el;
  }

  // dialog({ icon, headline, body, actions, onClose }): the M3 basic dialog: surface-container-high, 28px corners,
  // level 3, 24px padding, headline small, over a 32% scrim. openDialog() springs it in (scale and fade); closeDialog()
  // fades it out. A native <dialog> shown modally, so focus stays inside and Escape closes it (its own open and close
  // stay as the browser has them).
  function dialog({ icon: name, headline, body, actions = [], onClose } = {}) {
    const panel = h('div', { class: 'relative box-border flex w-full min-w-70 max-w-md flex-col gap-4 rounded-extra-large bg-surface-container-high p-6 font-sans shadow-level-3' },
      name && icon(name, { size: 24, cls: 'self-center text-secondary' }),
      headline && h('h2', { class: `m-0 text-headline-small text-on-surface ${name ? 'text-center' : ''}`, text: headline }),
      body && h('div', { class: 'text-body-medium text-on-surface-variant', text: body }),
      actions.length > 0 && h('div', { class: 'mt-2 flex justify-end gap-2' }, ...actions));
    const scrim = h('div', { class: 'absolute inset-0 bg-scrim/32' });
    const el = h('dialog', { class: 'm-0 box-border h-full max-h-none w-full max-w-none border-0 bg-transparent p-0 backdrop:bg-transparent' },
      h('div', { class: 'relative flex size-full items-center justify-center p-6' }, scrim, panel));
    el.panel = panel;
    el.openDialog = () => {
      if (!el.isConnected) document.body.append(el);
      el.showModal();
      animate(scrim, { opacity: [0, 1] }, 'effects-default');
      animate(panel, { transform: ['translateY(-12px) scale(0.85)', 'translateY(0) scale(1)'], opacity: [0, 1] }, 'spatial-default', { opacity: 'effects-default' });
    };
    el.closeDialog = () => {
      animate(scrim, { opacity: 0 }, 'effects-fast');
      Promise.resolve(animate(panel, { transform: 'scale(0.95)', opacity: 0 }, 'effects-fast')).then(() => { el.close(); onClose?.(); });
    };
    el.addEventListener('cancel', (e) => { e.preventDefault(); el.closeDialog(); });
    scrim.addEventListener('click', () => el.closeDialog());
    return el;
  }

  // divider({ vertical, inset }): M3's 1px outline-variant line; inset leaves 16px at the start.
  const divider = ({ vertical = false, inset = false } = {}) => h('div', { role: 'separator', 'aria-orientation': vertical ? 'vertical' : null,
    class: vertical ? 'w-px shrink-0 self-stretch bg-outline-variant' : `h-px shrink-0 bg-outline-variant ${inset ? 'ml-4' : ''}` });

  // avatar({ initials, shape: 'cookie9'|'sunny'|'arch', size: 24|32|40, agent, label }): initials on a MaterialShape.
  // The user's is lime (tertiary), the one playful colour; an agent's is teal (primary-container).
  const AVATAR_SIZE = { 24: 'size-6 text-label-small-emphasized', 32: 'size-8 text-label-medium-emphasized', 40: 'size-10 text-label-large-emphasized' };
  function avatar({ initials = '', shape: name = 'cookie9', size = 32, agent = false, label } = {}) {
    return h('span', { role: 'img', 'aria-label': label || initials, class: `relative inline-flex shrink-0 items-center justify-center font-sans ${AVATAR_SIZE[size]} ${agent ? 'text-primary-container' : 'text-tertiary'}` },
      shape(name), h('span', { class: `relative ${agent ? 'text-on-primary-container' : 'text-on-tertiary'}`, text: initials }));
  }

  // elevation({ level: 0..5 }): a sample surface at one M3 level, its tone (bg-level-N) and its shadow (shadow-level-N).
  const LEVEL = ['bg-level-0', 'bg-level-1 shadow-level-1', 'bg-level-2 shadow-level-2', 'bg-level-3 shadow-level-3', 'bg-level-4 shadow-level-4', 'bg-level-5 shadow-level-5'];
  const DP = [0, 1, 3, 6, 8, 12];
  const elevation = ({ level = 0 } = {}) => h('div', { class: `box-border flex size-24 flex-col items-center justify-center gap-0.5 rounded-medium font-sans ${LEVEL[level]}` },
    h('span', { class: 'text-title-small-emphasized text-on-surface', text: `Level ${level}` }), h('span', { class: 'text-label-small text-on-surface-variant', text: `${DP[level]} dp` }));

  Object.assign(root.M3, { SHAPES, shape, header, brandTitle, card, floatingCard, popover, menu, dialog, divider, avatar, elevation });
})(window);
