// Material 3 Expressive components for the window: each is a function that returns a DOM element with its states and
// motion wired in. This file holds what they share: the element helper, icons, the M3 springs and the press morph.
// Spatial motion (size, position, corners) runs on M3's springs through Motion (window.Motion, node_modules/motion);
// colour and opacity run as CSS transitions on M3's effects curves (theme.css). With reduced motion asked for, every
// change is instant.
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
  // icon(name, { size: 12|14|16|18|20|24, filled, cls })
  // A Material Symbols Rounded glyph by its name ('check', 'send'); filled is the selected form.
  const icon = (name, { size = 20, filled = false, cls = '' } = {}) =>
    h('span', { class: `icon leading-none ${ICON_SIZE[size]} ${filled ? 'icon-filled' : ''} ${cls}`, 'aria-hidden': 'true', text: name });

  const still = () => !!root.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  // An M3 spring token ('spatial-fast') as Motion's spring: theme.css gives stiffness and damping ratio, Motion takes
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

  // The Expressive press: the corners morph to `pressed` px while held and spring back on release (fast spatial
  // spring). Works for pointer and for Space/Enter. The resting radius comes from the element's own classes.
  function pressMorph(el, pressed = 8) {
    let rest = null, held = false;
    const down = () => {
      if (el.disabled || el.getAttribute('aria-disabled') === 'true' || held) return;
      held = true;
      if (!el.style.borderRadius) rest = Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius), el.offsetHeight / 2);
      animate(el, { borderRadius: [el.style.borderRadius || `${rest}px`, `${pressed}px`] });
    };
    const up = () => {
      if (!held) return;
      held = false;
      Promise.resolve(animate(el, { borderRadius: `${rest}px` })).then(() => { if (!held) el.style.borderRadius = ''; });
    };
    el.addEventListener('pointerdown', down);
    for (const e of ['pointerup', 'pointerleave', 'pointercancel', 'blur']) el.addEventListener(e, up);
    el.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') down(); });
    el.addEventListener('keyup', (e) => { if (e.key === ' ' || e.key === 'Enter') up(); });
    return el;
  }

  // A new element arriving (a chat line, a card): rises 8px and fades in.
  const enter = (el) => animate(el, { transform: ['translateY(8px)', 'translateY(0)'], opacity: [0, 1] }, 'spatial-default', { opacity: 'effects-default' });

  // tooltip(target, text, { side: 'below'|'right' }) adds it to an element; tooltipEl(text) is the bubble alone
  // M3's plain tooltip (inverse surface, 4px corners, body small) on hover or keyboard focus of `target`.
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

  Object.assign(M3, { h, icon, still, spring, animate, pressMorph, enter, tooltip, tooltipEl });
})(window);
