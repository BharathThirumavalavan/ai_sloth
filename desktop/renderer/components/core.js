// What the Material components share: the element helper, icons, status roles, the M3 springs, the press morph and
// tooltips. Size, place and corners move on springs through Motion; colours fade as CSS transitions.
(function (root) {
  const M3 = (root.M3 = root.M3 || {});

  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'style') Object.assign(el.style, v);
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) el.append(kid);
    return el;
  }

  const ICON_SIZE = { 12: 'text-xs', 14: 'text-sm', 16: 'text-base', 18: 'text-lg', 20: 'text-xl', 24: 'text-2xl' };
  // icon(name, { size: 12|14|16|18|20|24, filled, cls }): a Material Symbols Rounded glyph; filled is the selected form.
  const icon = (name, { size = 20, filled = false, cls = '' } = {}) =>
    h('span', { class: `icon leading-none ${ICON_SIZE[size]} ${filled ? 'icon-filled' : ''} ${cls}`, 'aria-hidden': 'true', text: name });

  // The five status roles: container and text, the icon's tint, and the icon a badge or chip shows by default.
  const STATUS_ROLES = {
    neutral: { box: 'bg-neutral-container text-on-neutral-container', tint: 'text-neutral-icon', glyph: 'pause_circle' },
    fail: { box: 'bg-fail-container text-on-fail-container', tint: 'text-fail-icon', glyph: 'error' },
    warn: { box: 'bg-warn-container text-on-warn-container', tint: 'text-warn-icon', glyph: 'warning' },
    success: { box: 'bg-success-container text-on-success-container', tint: 'text-success-icon', glyph: 'check_circle' },
    info: { box: 'bg-info-container text-on-info-container', tint: 'text-info-icon', glyph: 'info' },
  };

  const still = () => !!root.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  // An M3 spring token ('spatial-fast') as Motion's spring: the token holds stiffness and damping ratio, Motion takes
  // the damping coefficient (2 * ratio * sqrt(stiffness * mass), mass 1).
  function spring(name) {
    const [stiffness, ratio] = getComputedStyle(document.documentElement).getPropertyValue(`--spring-${name}`).trim().split(/\s+/).map(Number);
    if (!stiffness) throw new Error(`no M3 spring --spring-${name}: is tailwind.css loaded?`);
    return { type: 'spring', stiffness, damping: 2 * ratio * Math.sqrt(stiffness), mass: 1 };
  }

  // Animate CSS properties on an M3 spring; `per` gives some properties their own spring ({ opacity: 'effects-fast' }).
  // Reduced motion, or no Motion on the page: the end values at once.
  function animate(el, keyframes, name = 'spatial-fast', per = {}) {
    if (still() || !root.Motion) {
      for (const [k, v] of Object.entries(keyframes)) el.style[k] = Array.isArray(v) ? v.at(-1) : v;
      return Promise.resolve();
    }
    const opts = spring(name);
    for (const [k, n] of Object.entries(per)) opts[k] = spring(n);
    return root.Motion.animate(el, keyframes, opts);
  }

  // The radius the corners show: a full pill's huge radius counts as half the height.
  const cornerRadius = (el) => Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius), el.offsetHeight / 2);

  // morphCorners(el, change, also): change() swaps the corner classes; the corners spring from the old radius to the
  // new one (with any other keyframes in `also`), then the classes own the radius again.
  function morphCorners(el, change, also = {}) {
    const from = cornerRadius(el);
    change();
    return animate(el, { borderRadius: [`${from}px`, `${cornerRadius(el)}px`], ...also }).then(() => { el.style.borderRadius = ''; });
  }

  // The Expressive press: the corners morph to `pressed` px while held, by pointer or Space and Enter, and spring back.
  function pressMorph(el, pressed = 8) {
    let rest = null, held = false;
    const down = () => {
      if (el.disabled || el.getAttribute('aria-disabled') === 'true' || held) return;
      held = true;
      if (!el.style.borderRadius) rest = cornerRadius(el);
      animate(el, { borderRadius: [el.style.borderRadius || `${rest}px`, `${pressed}px`] });
    };
    const up = () => {
      if (!held) return;
      held = false;
      animate(el, { borderRadius: `${rest}px` }).then(() => { if (!held) el.style.borderRadius = ''; });
    };
    el.addEventListener('pointerdown', down);
    for (const e of ['pointerup', 'pointerleave', 'pointercancel', 'blur']) el.addEventListener(e, up);
    el.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') down(); });
    el.addEventListener('keyup', (e) => { if (e.key === ' ' || e.key === 'Enter') up(); });
    return el;
  }

  // A new element arriving (a chat line, a card): rises 8px and fades in.
  const enter = (el) => animate(el, { transform: ['translateY(8px)', 'translateY(0)'], opacity: [0, 1] }, 'spatial-default', { opacity: 'effects-default' });

  // arrowTarget(items, i, step, wrap): the item an arrow key moves to from index i, wrapping round or stopping at the ends.
  function arrowTarget(items, i, step, wrap = true) {
    const j = i + step;
    return items[wrap ? (j + items.length) % items.length : Math.max(0, Math.min(items.length - 1, j))];
  }

  // onArrows(el, items, choose): Left and Right move focus along `items`, wrapping round, and choose the item reached.
  function onArrows(el, items, choose) {
    el.addEventListener('keydown', (e) => {
      const i = items.indexOf(document.activeElement);
      if (i < 0 || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft')) return;
      const next = arrowTarget(items, i, e.key === 'ArrowRight' ? 1 : -1);
      next.focus();
      choose(next);
    });
  }

  // tooltip(target, text, { side: 'below'|'right' }): M3's plain tooltip on hover or keyboard focus of `target`.
  // tooltipEl(text) is the bubble alone.
  function tooltipEl(text) {
    return h('div', { role: 'tooltip', class: 'pointer-events-none min-h-6 max-w-80 rounded-extra-small bg-inverse-surface px-2 py-1 font-sans text-body-small text-inverse-on-surface' }, text);
  }
  function tooltip(target, text, { side = 'below' } = {}) {
    let tip = null, timer = 0;
    const show = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        tip = tooltipEl(text);
        tip.classList.add('fixed', 'z-50', 'transition-opacity', 'duration-150', 'ease-effects-fast');
        tip.style.opacity = '0';
        document.body.append(tip);
        const r = target.getBoundingClientRect(), t = tip.getBoundingClientRect();
        if (side === 'right') {  // beside a rail item, so it never covers the next one
          tip.style.left = `${r.right + 4}px`;
          tip.style.top = `${r.top + r.height / 2 - t.height / 2}px`;
          tip.style.transformOrigin = 'left center';
        } else {
          const below = r.bottom + 4 + t.height < innerHeight;
          tip.style.left = `${Math.max(4, Math.min(innerWidth - t.width - 4, r.left + r.width / 2 - t.width / 2))}px`;
          tip.style.top = `${below ? r.bottom + 4 : r.top - 4 - t.height}px`;
          tip.style.transformOrigin = below ? 'top center' : 'bottom center';
        }
        requestAnimationFrame(() => { if (tip) tip.style.opacity = '1'; });
        animate(tip, { transform: ['scale(0.8)', 'scale(1)'] });
      }, 300);
    };
    const hide = () => { clearTimeout(timer); tip?.remove(); tip = null; };
    target.addEventListener('pointerenter', show);
    target.addEventListener('focus', show);
    for (const e of ['pointerleave', 'blur', 'pointerdown']) target.addEventListener(e, hide);
    return target;
  }

  Object.assign(M3, { h, icon, STATUS_ROLES, still, spring, animate, cornerRadius, morphCorners, pressMorph, enter, arrowTarget, onArrows, tooltip, tooltipEl });
})(window);
