(function (root) {
  const M3 = (root.M3 = root.M3 || {});

  const missing = (v) => v === null || v === undefined;

  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (missing(v) || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'style') Object.assign(el.style, v);
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat(Infinity)) if (!missing(kid) && kid !== false) el.append(kid);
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

  // Reading a style makes the browser work out the whole page's styles, and a spring never changes.
  const springs = new Map();
  function spring(name) {
    if (!springs.has(name)) springs.set(name, readSpring(name));
    return { ...springs.get(name) };
  }
  function readSpring(name) {
    const [stiffness, ratio] = getComputedStyle(document.documentElement).getPropertyValue(`--spring-${name}`).trim().split(/\s+/).map(Number);
    if (!stiffness) throw new Error(`no M3 spring --spring-${name}: is tailwind.css loaded?`);
    return { type: 'spring', stiffness, damping: 2 * ratio * Math.sqrt(stiffness), mass: 1 };
  }

  function animate(el, keyframes, name = 'standard', per = {}) {
    if (still() || !root.Motion) {
      for (const [k, v] of Object.entries(keyframes)) el.style[k] = Array.isArray(v) ? v.at(-1) : v;
      return Promise.resolve();
    }
    const opts = spring(name);
    for (const [k, n] of Object.entries(per)) opts[k] = spring(n);
    return root.Motion.animate(el, keyframes, opts);
  }

  const cornerRadius = (el) => Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius), el.offsetHeight / 2);
  const CORNERS = ['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomRightRadius', 'borderBottomLeftRadius'];
  const corners = (el) => { const s = getComputedStyle(el); return CORNERS.map((k) => `${Math.min(parseFloat(s[k]), el.offsetHeight / 2)}px`); };
  const cornersTo = (el, from, to) => animate(el, Object.fromEntries(CORNERS.map((k, i) => [k, [from[i], Array.isArray(to) ? to[i] : to]])), SHAPE.spring);
  const loose = (el) => { el.style.borderRadius = ''; for (const k of CORNERS) el.style[k] = ''; };

  const SHAPE = { rest: 'rounded-full', selected: 'rounded-medium', floating: 'rounded-large', pressed: '8px', spring: 'effects-fast' };

  function morphCorners(els, change) {
    const list = [].concat(els), from = list.map(corners);
    change();
    return Promise.all(list.map((el, i) => cornersTo(el, from[i], corners(el)).then(() => loose(el))));
  }
  const selectShape = (el, on) => { el.classList.remove(SHAPE.rest, SHAPE.selected); el.classList.add(on ? SHAPE.selected : SHAPE.rest); };

  function ripple(el, e) {
    if (still()) return;
    const box = el.getBoundingClientRect(), size = Math.max(box.width, box.height) * 2;
    const x = missing(e?.clientX) ? box.width / 2 : e.clientX - box.left, y = missing(e?.clientY) ? box.height / 2 : e.clientY - box.top;
    const clip = h('span', { class: 'm3-ripple-clip', 'aria-hidden': 'true' }), dot = h('span', { class: 'm3-ripple' });
    Object.assign(dot.style, { width: `${size}px`, height: `${size}px`, left: `${x - size / 2}px`, top: `${y - size / 2}px` });
    clip.append(dot);
    if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
    el.append(clip);
    dot.addEventListener('animationend', () => clip.remove());
  }

  const pressing = new WeakMap();
  function pressMorph(el, pressed = SHAPE.pressed) {
    const wired = pressing.has(el);
    pressing.set(el, [].concat(pressed));
    if (wired) return el;
    let held = false;
    const shape = () => { const p = pressing.get(el); return CORNERS.map((_, i) => p[i] ?? p[0]); };
    const down = (e) => {
      if (el.disabled || el.getAttribute('aria-disabled') === 'true' || held) return;
      held = true;
      cornersTo(el, corners(el), shape());
      ripple(el, e);
    };
    const up = () => {
      if (!held) return;
      held = false;
      loose(el);
      const to = corners(el);
      cornersTo(el, shape(), to).then(() => { if (!held) loose(el); });
    };
    el.addEventListener('pointerdown', down);
    for (const e of ['pointerup', 'pointerleave', 'pointercancel', 'blur']) el.addEventListener(e, up);
    el.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') down(); });
    el.addEventListener('keyup', (e) => { if (e.key === ' ' || e.key === 'Enter') up(); });
    return el;
  }
  function onPress(el, act) {
    el.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse' && e.button === 0) act(e); });
    el.addEventListener('click', (e) => { if (e.pointerType !== 'mouse') act(e); });
  }
  // A hidden window draws no frames, so the timer ends the wait there.
  const painted = () => new Promise((done) => { requestAnimationFrame(() => setTimeout(done)); setTimeout(done, 50); });
  async function answerFirst(el, work) {
    el.dataset.state = 'pressed';
    await painted();
    delete el.dataset.state;
    return work();
  }
  const pressShapes = (selector) => document.addEventListener('pointerdown', (e) => { const el = e.target.closest?.(selector); if (el) pressMorph(el); }, true);

  const enter = (el) => animate(el, { transform: ['translateY(8px)', 'translateY(0px)'], opacity: [0, 1] }, 'standard', { opacity: 'standard-fade' });

  const moving = () => !still() && !!root.Motion;
  const fadeIn = (el) => (moving() ? animate(el, { opacity: [0, 1] }, 'effects-fast').then(() => { el.style.opacity = ''; }) : Promise.resolve());
  const fadeOut = (el) => (moving() ? animate(el, { opacity: 0 }, 'effects-fast') : Promise.resolve());
  const menuOpen = (el) => animate(el, { transform: ['scale(0.8)', 'scale(1)'], opacity: [0, 1] }, 'standard-spatial-fast', { opacity: 'effects-fast' });
  const menuClose = (el) => animate(el, { transform: 'scale(0.8)', opacity: 0 }, 'standard-spatial-fast', { opacity: 'effects-fast' });
  const pop = (el) => (moving() ? animate(el, { transform: ['scale(0)', 'scale(1)'], opacity: [0, 1] }, 'standard-spatial-fast', { opacity: 'effects-fast' }) : Promise.resolve());
  const grow = (pill, on) => (on
    ? animate(pill, { width: ['0%', '100%'], opacity: [0, 1] }, 'standard-spatial-default', { opacity: 'effects-fast' })
    : animate(pill, { width: '0%', opacity: 0 }, 'effects-fast'));
  const slide = (el, to) => animate(el, to, 'standard-spatial-default');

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
    setTimeout(stop, 1000);
  }
  function into(from, el) {
    const to = el?.getBoundingClientRect();
    if (!from || !to?.width || !to.height || !moving()) return Promise.resolve();
    el.style.transformOrigin = 'top left';
    const start = `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})`;
    return animate(el, { transform: [start, 'translate(0px, 0px) scale(1, 1)'], opacity: [0.3, 1] }, 'standard-spatial-default', { opacity: 'effects-default' })
      .then(() => { Object.assign(el.style, { transform: '', transformOrigin: '', opacity: '' }); });
  }
  function growFrom(from, el) {
    const a = from?.getBoundingClientRect(), b = el?.getBoundingClientRect();
    if (!a?.width || !b?.width || !moving()) return Promise.resolve();
    const start = `inset(${a.top - b.top}px ${b.right - a.right}px ${b.bottom - a.bottom}px ${a.left - b.left}px round 28px)`;
    return animate(el, { clipPath: [start, 'inset(0px 0px 0px 0px round 0px)'] }, 'standard-spatial-default').then(() => requestAnimationFrame(() => { el.style.clipPath = ''; }));
  }
  const keyIn = (el) => (moving() ? animate(el, { transform: ['scale(0.2) rotate(-40deg)', 'scale(1) rotate(0deg)'] }, 'spatial-fast') : Promise.resolve());
  function foldAway(el) {
    if (!moving()) { el.remove(); return Promise.resolve(); }
    el.style.transformOrigin = 'left center';
    return animate(el, { transform: ['scaleX(1)', 'scaleX(0)'], opacity: [1, 0] }, 'standard-spatial-default', { opacity: 'effects-slow' }).then(() => el.remove());
  }
  function burst(el, tone = 'bg-current') {
    if (!moving() || !el?.isConnected) return;
    const w = el.offsetWidth / 2 + 8, ht = el.offsetHeight / 2 + 8;
    if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * 2 * Math.PI, dot = h('span', { 'aria-hidden': 'true', class: `pointer-events-none absolute left-1/2 top-1/2 size-1 rounded-full ${tone}` });
      el.append(dot);
      animate(dot, { transform: ['translate(-50%, -50%) scale(1)', `translate(${Math.cos(a) * w - 2}px, ${Math.sin(a) * ht - 2}px) scale(0.4)`], opacity: [1, 0] }, 'standard-spatial-default', { opacity: 'effects-slow' })
        .then(() => dot.remove(), () => dot.remove());
    }
  }
  function turn(el, by = 60) {
    if (!el || !moving()) return Promise.resolve();
    const from = Number(el.dataset.turned || 0);
    el.dataset.turned = String(from + by);
    return animate(el, { rotate: [`${from}deg`, `${from + by}deg`] }, 'spatial-fast');
  }
  function reveal(from, change) {
    if (!from?.isConnected || !moving() || !document.startViewTransition) { change(); return Promise.resolve(); }
    const r = from.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    const far = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    const run = document.startViewTransition(change);
    return run.ready.then(() => document.documentElement.animate({ clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${far}px at ${x}px ${y}px)`] },
      { duration: 500, easing: getComputedStyle(document.documentElement).getPropertyValue('--ease-spatial-default').trim() || 'ease-out', pseudoElement: '::view-transition-new(root)' }).finished, () => {});
  }
  const motion = { enter, fadeIn, fadeOut, menuOpen, menuClose, pop, grow, slide, highlight, into, growFrom, keyIn, foldAway, burst, turn, reveal };

  function arrowTarget(items, i, step, wrap = true) {
    const j = i + step;
    return items[wrap ? (j + items.length) % items.length : Math.max(0, Math.min(items.length - 1, j))];
  }

  function onArrows(el, items, choose, { vertical = false } = {}) {
    const steps = { ArrowRight: 1, ArrowLeft: -1, ...(vertical ? { ArrowDown: 1, ArrowUp: -1 } : {}) };
    el.addEventListener('keydown', (e) => {
      const i = items.indexOf(document.activeElement);
      if (i < 0 || !steps[e.key]) return;
      if (vertical) e.preventDefault();
      const next = arrowTarget(items, i, steps[e.key]);
      next.focus();
      choose(next);
    });
  }

  let hideTooltip = () => {}, touched = null;
  for (const type of ['pointerdown', 'focusin', 'keydown']) root.addEventListener(type, (e) => { touched = e.target; }, true);
  const opener = () => (touched?.isConnected ? touched : document.activeElement);
  function wearArea(el, from = opener()) {
    const at = from?.closest?.('[data-area], [data-task-area]'), area = at ? at.dataset.area || 'task' : document.body.dataset.sec;
    if (area) el.dataset.area = area; else delete el.dataset.area;
  }
  function onTop(el, anchor) {
    const full = document.fullscreenElement;
    (anchor?.closest?.('dialog[open]') || (full?.contains(anchor) ? full : document.body)).append(el);
    wearArea(el, anchor);
    el.popover = 'manual';
    el.classList.add('m3-float');
    if (!el.matches(':popover-open')) el.showPopover();
  }
  function tooltipEl(text) {
    return h('div', { role: 'tooltip', class: 'pointer-events-none min-h-6 max-w-80 break-words rounded-extra-small bg-inverse-surface px-2 py-1 font-sans text-body-small text-inverse-on-surface' }, text);
  }
  function tooltip(target, text, { side = 'below' } = {}) {
    const wired = 'tip' in target.dataset;
    target.dataset.tip = text ?? '';
    target.removeAttribute('title');
    if (wired) return target;
    let tip = null, timer = 0, gone = null;
    const show = (ms) => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (tip || !target.dataset.tip || !target.isConnected || target.querySelector('[data-tip]:hover')) return;
        tip = tooltipEl(target.dataset.tip);
        tip.classList.add('fixed', 'z-50', 'transition-opacity', 'duration-150', 'ease-effects-fast');
        tip.style.opacity = '0';
        onTop(tip, target);
        const r = target.getBoundingClientRect(), t = tip.getBoundingClientRect();
        if (side === 'right') {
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
        gone = new MutationObserver(() => { if (!target.isConnected) hide(); });
        gone.observe(document.body, { childList: true, subtree: true });
        hideTooltip = hide;
      }, ms);
    };
    const hide = () => { clearTimeout(timer); tip?.remove(); tip = null; gone?.disconnect(); gone = null; };
    target.addEventListener('pointerenter', () => show(500));
    target.addEventListener('focus', () => { if (target.matches(':focus-visible')) show(0); });
    for (const e of ['pointerleave', 'blur', 'pointerdown']) target.addEventListener(e, hide);
    return target;
  }

  Object.assign(M3, { h, icon, STATUS_ROLES, still, spring, animate, motion, cornerRadius, SHAPE, selectShape, morphCorners, pressMorph, onPress, painted, answerFirst, pressShapes, enter, arrowTarget, onArrows, wearArea, onTop, tooltip, tooltipEl, hideTooltip: () => hideTooltip() });
})(window);
