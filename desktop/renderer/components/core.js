// Size, place and corners move on springs through Motion; colours fade as CSS transitions.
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
  const icon = (name, { size = 20, filled = false, cls = '' } = {}) =>
    h('span', { class: `icon leading-none ${ICON_SIZE[size]} ${filled ? 'icon-filled' : ''} ${cls}`, 'aria-hidden': 'true', text: name });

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

  // The default is the smooth one; a bouncy spring is asked for by name, only where M3 Expressive means it (shape morphs, menus, dialogs).
  function animate(el, keyframes, name = 'standard', per = {}) {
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
  const CORNERS = ['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomRightRadius', 'borderBottomLeftRadius'];
  const corners = (el) => { const s = getComputedStyle(el); return CORNERS.map((k) => `${Math.min(parseFloat(s[k]), el.offsetHeight / 2)}px`); };
  const cornersTo = (el, from, to) => animate(el, Object.fromEntries(CORNERS.map((k, i) => [k, [from[i], Array.isArray(to) ? to[i] : to]])), SHAPE.spring);
  const loose = (el) => { el.style.borderRadius = ''; for (const k of CORNERS) el.style[k] = ''; };

  // M3 Expressive's button shapes, one rule for every button: round at rest, the medium corner while a toggle is
  // selected, the small corner while pressed, on the fast effects spring with no bounce; a floating button keeps the large corner.
  const SHAPE = { rest: 'rounded-full', selected: 'rounded-medium', floating: 'rounded-large', pressed: '8px', spring: 'effects-fast' };
  // A connected button group (.button-group) tightens its buttons' inner corners: theme.css.

  // The corners of one element or several spring from the old shape to the new one, then the classes own it again.
  function morphCorners(els, change) {
    const list = [].concat(els), from = list.map(corners);
    change();
    return Promise.all(list.map((el, i) => cornersTo(el, from[i], corners(el)).then(() => loose(el))));
  }
  // A toggle's shape: round, or the medium corner while selected.
  const selectShape = (el, on) => { el.classList.remove(SHAPE.rest, SHAPE.selected); el.classList.add(on ? SHAPE.selected : SHAPE.rest); };

  // pressed: one corner for all four, or four (a split button's halves); a later call changes it
  const pressing = new WeakMap();
  function pressMorph(el, pressed = SHAPE.pressed) {
    const wired = pressing.has(el);
    pressing.set(el, [].concat(pressed));
    if (wired) return el;
    let held = false;
    const shape = () => { const p = pressing.get(el); return CORNERS.map((_, i) => p[i] ?? p[0]); };
    const down = () => {
      if (el.disabled || el.getAttribute('aria-disabled') === 'true' || held) return;
      held = true;
      cornersTo(el, corners(el), shape());
    };
    const up = () => {
      if (!held) return;
      held = false;
      loose(el);
      const to = corners(el);  // the shape the classes give now: a toggle pressed into selected rests square
      cornersTo(el, shape(), to).then(() => { if (!held) loose(el); });
    };
    el.addEventListener('pointerdown', down);
    for (const e of ['pointerup', 'pointerleave', 'pointercancel', 'blur']) el.addEventListener(e, up);
    el.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') down(); });
    el.addEventListener('keyup', (e) => { if (e.key === ' ' || e.key === 'Enter') up(); });
    return el;
  }
  // Buttons made by hand rather than by M3.button take the same press, from their first touch.
  const pressShapes = (selector) => document.addEventListener('pointerdown', (e) => { const el = e.target.closest?.(selector); if (el) pressMorph(el); }, true);

  const enter = (el) => animate(el, { transform: ['translateY(8px)', 'translateY(0px)'], opacity: [0, 1] }, 'standard', { opacity: 'standard-fade' });

  // The app's named motions: each moment moves the same way everywhere. Content never waits on one: it is there and
  // usable at once, and with reduced motion none runs and no style is left behind.
  const moving = () => !still() && !!root.Motion;
  const fadeIn = (el) => (moving() ? animate(el, { opacity: [0, 1] }, 'effects-fast').then(() => { el.style.opacity = ''; }) : Promise.resolve());
  const fadeOut = (el) => (moving() ? animate(el, { opacity: 0 }, 'effects-fast') : Promise.resolve());
  const menuOpen = (el) => animate(el, { transform: ['scale(0.8)', 'scale(1)'], opacity: [0, 1] }, 'standard-spatial-fast', { opacity: 'effects-fast' });
  const menuClose = (el) => animate(el, { transform: 'scale(0.8)', opacity: 0 }, 'standard-spatial-fast', { opacity: 'effects-fast' });
  const pop = (el) => (moving() ? animate(el, { transform: ['scale(0)', 'scale(1)'], opacity: [0, 1] }, 'standard-spatial-fast', { opacity: 'effects-fast' }) : Promise.resolve());
  // a selected pill grows from its middle, an unselected one shrinks back
  const grow = (pill, on) => (on
    ? animate(pill, { width: ['0%', '100%'], opacity: [0, 1] }, 'standard-spatial-default', { opacity: 'effects-fast' })
    : animate(pill, { width: '0%', opacity: 0 }, 'effects-fast'));
  // an indicator that lives in its strip slides to its new place and size
  const slide = (el, to) => animate(el, to, 'standard-spatial-default');

  // A selection's highlight slides from the row it left to the row now picked. Both rows are there at once: only a
  // copy of the highlight moves, under them, while the picked row's own fill waits. from: the old row or its box.
  function highlight(from, to, mark = to) {
    const box = to?.parentElement;
    if (!from || !box || !moving()) return;
    const running = box.slideStop;
    const a = running ? running.ghost.getBoundingClientRect() : from instanceof Element ? from.getBoundingClientRect() : from;
    running?.();
    const b = mark.getBoundingClientRect(), c = box.getBoundingClientRect(), look = getComputedStyle(mark);
    if (!a.width || !b.width || look.backgroundColor === 'rgba(0, 0, 0, 0)' || (a.left === b.left && a.top === b.top)) return;
    const kept = { position: box.style.position, isolation: box.style.isolation, fill: mark.style.backgroundColor };
    if (getComputedStyle(box).position === 'static') box.style.position = 'relative';
    box.style.isolation = 'isolate';
    const ghost = h('span', { 'data-slide': '', 'aria-hidden': 'true', style: { position: 'absolute', zIndex: '-1', pointerEvents: 'none',
      left: `${b.left - c.left - box.clientLeft + box.scrollLeft}px`, top: `${b.top - c.top - box.clientTop + box.scrollTop}px`,
      width: `${b.width}px`, height: `${b.height}px`, borderRadius: look.borderRadius, backgroundColor: look.backgroundColor } });
    box.prepend(ghost);
    mark.style.backgroundColor = 'transparent';
    const stop = () => {
      if (box.slideStop !== stop) return;
      box.slideStop = null;
      run.stop?.();
      ghost.remove();
      mark.style.backgroundColor = kept.fill;
      Object.assign(box.style, { position: kept.position, isolation: kept.isolation });
    };
    stop.ghost = ghost;
    box.slideStop = stop;
    const run = animate(ghost, { transform: [`translate(${a.left - b.left}px, ${a.top - b.top}px)`, 'translate(0px, 0px)'],
      width: [`${a.width}px`, `${b.width}px`], height: [`${a.height}px`, `${b.height}px`] }, 'standard-spatial-default');
    run.then(stop, stop);
    setTimeout(stop, 1000);  // a window that draws no frames never ends the run, and the copy must not stay among the rows
  }
  const motion = { enter, fadeIn, fadeOut, menuOpen, menuClose, pop, grow, slide, highlight };

  function arrowTarget(items, i, step, wrap = true) {
    const j = i + step;
    return items[wrap ? (j + items.length) % items.length : Math.max(0, Math.min(items.length - 1, j))];
  }

  function onArrows(el, items, choose) {
    el.addEventListener('keydown', (e) => {
      const i = items.indexOf(document.activeElement);
      if (i < 0 || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft')) return;
      const next = arrowTarget(items, i, e.key === 'ArrowRight' ? 1 : -1);
      next.focus();
      choose(next);
    });
  }

  function tooltipEl(text) {
    return h('div', { role: 'tooltip', class: 'pointer-events-none min-h-6 max-w-80 rounded-extra-small bg-inverse-surface px-2 py-1 font-sans text-body-small text-inverse-on-surface' }, text);
  }
  // The words live in data-tip: a caller changes them there or calls this again, and a test reads them there.
  function tooltip(target, text, { side = 'below' } = {}) {
    const wired = 'tip' in target.dataset;
    target.dataset.tip = text ?? '';
    target.removeAttribute('title');  // the browser's own would show at once
    if (wired) return target;
    let tip = null, timer = 0;
    const show = (ms) => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (tip || !target.dataset.tip || !target.isConnected || target.querySelector('[data-tip]:hover')) return;  // a tab's × has its own
        tip = tooltipEl(target.dataset.tip);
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
      }, ms);
    };
    const hide = () => { clearTimeout(timer); tip?.remove(); tip = null; };
    target.addEventListener('pointerenter', () => show(1500));  // only a pointer that rests on it
    target.addEventListener('focus', () => { if (target.matches(':focus-visible')) show(0); });
    for (const e of ['pointerleave', 'blur', 'pointerdown']) target.addEventListener(e, hide);
    return target;
  }

  Object.assign(M3, { h, icon, STATUS_ROLES, still, spring, animate, motion, cornerRadius, SHAPE, selectShape, morphCorners, pressMorph, pressShapes, enter, arrowTarget, onArrows, tooltip, tooltipEl });
})(window);
