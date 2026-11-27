// Chips, switch and checkbox (FilterChipTokens, AssistChipTokens, SwitchTokens, CheckboxTokens), sized for a desktop.
// Chips keep their 8px corners when pressed: M3 morphs buttons, not chips.
(function (root) {
  const { h, icon, animate } = root.M3;

  // M3 chips are 32px with 8px corners; here 24px. Selected filter chips take secondary-container, lose their outline,
  // gain a check that grows in from nothing, and rise one level on hover (FlatSelectedHoverContainerElevation).
  const CHIP = 'state-layer m-0 inline-flex h-6 shrink-0 cursor-pointer select-none items-center rounded-small font-sans text-label-medium transition duration-150 ease-effects-fast disabled:cursor-default disabled:text-on-surface/38';

  // filterChip({ label, selected, disabled, onChange(selected) })
  function filterChip({ label, selected = false, disabled, onChange } = {}) {
    const check = h('span', { class: 'inline-flex shrink-0 justify-start overflow-hidden', style: { width: selected ? '18px' : '0px' } }, icon('check', { size: 14 }));
    const el = h('button', { type: 'button', disabled, 'aria-pressed': String(selected),
      class: `${CHIP} border border-outline-variant bg-transparent pl-2 pr-3 text-on-surface-variant aria-pressed:border-transparent aria-pressed:bg-secondary-container aria-pressed:text-on-secondary-container aria-pressed:hover:shadow-level-1 disabled:border-on-surface/12 aria-pressed:disabled:bg-on-surface/12 aria-pressed:disabled:text-on-surface/38` },
    check, h('span', { class: 'px-1', text: label }));
    el.addEventListener('click', () => {
      const on = el.getAttribute('aria-pressed') !== 'true';
      el.setAttribute('aria-pressed', String(on));
      animate(check, { width: on ? ['0px', '18px'] : '0px' });
      onChange?.(on);
    });
    return el;
  }

  // assistChip({ label, icon, elevated, disabled, onClick })
  // An assist chip: a leading icon in primary; flat (outlined) or elevated (level 1, hover 2).
  function assistChip({ label, icon: name, elevated = false, disabled, onClick } = {}) {
    const el = h('button', { type: 'button', disabled, onclick: onClick,
      class: `${CHIP} gap-1 pl-2 pr-3 text-on-surface ${elevated ? 'border-0 bg-surface-container-low shadow-level-1 hover:shadow-level-2 disabled:bg-on-surface/12 disabled:shadow-none' : 'border border-outline-variant bg-transparent disabled:border-on-surface/12'}` },
    name && icon(name, { size: 14, cls: 'text-primary' }), label);
    return el;
  }

  // statusChip({ role: 'neutral'|'fail'|'warn'|'success'|'info', label, icon, onClick })
  // A status chip: a chip in one of the five status roles (the pill form is M3.statusBadge).
  const STATUS = {
    neutral: ['bg-neutral-container text-on-neutral-container', 'text-neutral-icon', 'pause_circle'],
    fail: ['bg-fail-container text-on-fail-container', 'text-fail-icon', 'error'],
    warn: ['bg-warn-container text-on-warn-container', 'text-warn-icon', 'warning'],
    success: ['bg-success-container text-on-success-container', 'text-success-icon', 'check_circle'],
    info: ['bg-info-container text-on-info-container', 'text-info-icon', 'info'],
  };
  function statusChip({ role = 'neutral', label, icon: name, onClick } = {}) {
    const [box, tint, glyph] = STATUS[role];
    const el = h('button', { type: 'button', onclick: onClick, 'data-role': role, class: `${CHIP} gap-1 border-0 pl-2 pr-3 text-label-medium-emphasized ${box}` },
      icon(name || glyph, { size: 14, filled: true, cls: tint }), label);
    return el;
  }

  // switchControl({ selected, disabled, label, onChange(selected) })
  // The switch: M3's 52x32 track with 16 / 24 / 28px handles (off, on, pressed), here 40x24 with 12 / 16 / 20. The
  // handle's place and size move on the fast spatial spring; its colours fade on the effects curve.
  const SW = { inner: 20, off: 12, on: 16, pressed: 20, xOff: 10, xOn: 26 };
  function switchControl({ selected = false, disabled, label, onChange } = {}) {
    const glyph = icon('check', { size: 12, cls: 'opacity-0 transition-opacity duration-150 ease-effects-fast' });
    const handle = h('span', { class: 'absolute flex items-center justify-center rounded-full bg-outline text-on-primary-container transition-colors duration-150 ease-effects-fast' }, glyph);
    const el = h('button', { type: 'button', role: 'switch', disabled, 'aria-label': label,
      class: 'relative m-0 box-border inline-block h-6 w-10 shrink-0 cursor-pointer rounded-full border-2 border-outline bg-surface-container-highest p-0 outline-none transition-colors duration-150 ease-effects-fast focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-secondary aria-checked:border-primary aria-checked:bg-primary disabled:cursor-default disabled:opacity-38' },
    handle);
    let on = selected, pressed = false;
    const place = (instant) => {
      const d = pressed ? SW.pressed : on ? SW.on : SW.off, x = on ? SW.xOn : SW.xOff;
      const to = { left: `${x - d / 2}px`, top: `${SW.inner / 2 - d / 2}px`, width: `${d}px`, height: `${d}px` };
      if (instant) Object.assign(handle.style, to); else animate(handle, to);
    };
    const paint = () => {
      el.setAttribute('aria-checked', String(on));
      handle.classList.toggle('bg-outline', !on);
      handle.classList.toggle('bg-on-primary', on);
      glyph.classList.toggle('opacity-0', !on);
    };
    el.addEventListener('pointerdown', () => { if (!el.disabled) { pressed = true; place(); } });
    for (const e of ['pointerup', 'pointerleave', 'pointercancel']) el.addEventListener(e, () => { if (pressed) { pressed = false; place(); } });
    el.addEventListener('click', () => { on = !on; paint(); place(); onChange?.(on); });
    paint();
    place(true);
    el.showPressed = () => { pressed = true; place(true); };  // the gallery's pressed sample
    return el;
  }

  // checkbox({ checked, disabled, label, onChange(checked) })
  // The checkbox: an 18px box with 2px corners in a 28px round state layer (M3: 40px); checked, it fills with primary
  // and its tick is drawn in on the effects spring.
  function checkbox({ checked = false, disabled, label, onChange } = {}) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 18 18');
    svg.setAttribute('class', 'size-4');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    for (const [k, v] of Object.entries({ d: 'M4 9.4l3.2 3.1L14 5.6', pathLength: '1', fill: 'none', stroke: 'currentColor', 'stroke-width': '2.2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'stroke-dasharray': '1' })) path.setAttribute(k, v);
    svg.append(path);
    const box = h('span', { class: 'box-border flex size-4.5 items-center justify-center rounded-xs border-2 border-on-surface-variant text-on-primary transition-colors duration-150 ease-effects-fast group-hover:border-on-surface group-aria-checked:border-primary group-aria-checked:bg-primary group-disabled:border-on-surface/38 group-aria-checked:group-disabled:border-transparent group-aria-checked:group-disabled:bg-on-surface/38 group-aria-checked:group-disabled:text-surface' }, svg);
    const el = h('button', { type: 'button', role: 'checkbox', disabled, 'aria-label': label,
      class: 'group state-layer m-0 inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 text-on-surface aria-checked:text-primary disabled:cursor-default' }, box);
    let on = checked;
    const paint = (instant) => {
      el.setAttribute('aria-checked', String(on));
      if (instant) path.style.strokeDashoffset = on ? '0' : '1';
      else animate(path, { strokeDashoffset: on ? [1, 0] : 1 }, 'effects-default');
    };
    el.addEventListener('click', () => { on = !on; paint(); onChange?.(on); });
    paint(true);
    return el;
  }

  Object.assign(root.M3, { filterChip, assistChip, statusChip, switchControl, checkbox });
})(window);
