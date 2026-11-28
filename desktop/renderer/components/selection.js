// Chips, switch and checkbox, sized for a desktop. Chips keep their 8px corners when pressed: M3 morphs buttons, not chips.
(function (root) {
  const { h, icon, STATUS_ROLES, animate } = root.M3;

  // M3 chips are 32px; here 24px. A selected filter chip takes secondary-container, loses its outline, grows a check
  // and rises one level on hover.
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

  // statusChip({ role: 'neutral'|'fail'|'warn'|'success'|'info', label, icon, onClick }): a chip in a status role.
  function statusChip({ role = 'neutral', label, icon: name, onClick } = {}) {
    const { box, tint, glyph } = STATUS_ROLES[role];
    const el = h('button', { type: 'button', onclick: onClick, 'data-role': role, class: `${CHIP} gap-1 border-0 pl-2 pr-3 text-label-medium-emphasized ${box}` },
      icon(name || glyph, { size: 14, filled: true, cls: tint }), label);
    return el;
  }

  // switchControl({ selected, disabled, label, onChange(selected) })
  // M3's 52x32 track with 16, 24 and 28px handles (off, on, pressed), here 40x24 with 12, 16 and 20.
  const SWITCH_SIZE = { inner: 20, off: 12, on: 16, pressed: 20, xOff: 10, xOn: 26 };
  function switchControl({ selected = false, disabled, label, onChange } = {}) {
    const glyph = icon('check', { size: 12, cls: 'opacity-0 transition-opacity duration-150 ease-effects-fast' });
    const handle = h('span', { class: 'absolute flex items-center justify-center rounded-full bg-outline text-on-primary-container transition-colors duration-150 ease-effects-fast' }, glyph);
    const el = h('button', { type: 'button', role: 'switch', disabled, 'aria-label': label,
      class: 'relative m-0 box-border inline-block h-6 w-10 shrink-0 cursor-pointer rounded-full border-2 border-outline bg-surface-container-highest p-0 outline-none transition-colors duration-150 ease-effects-fast focus-visible:outline-solid focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-secondary aria-checked:border-primary aria-checked:bg-primary disabled:cursor-default disabled:opacity-38' },
    handle);
    let on = selected, pressed = false;
    const place = (instant) => {
      const d = pressed ? SWITCH_SIZE.pressed : on ? SWITCH_SIZE.on : SWITCH_SIZE.off;
      const x = on ? SWITCH_SIZE.xOn : SWITCH_SIZE.xOff;
      const to = { left: `${x - d / 2}px`, top: `${SWITCH_SIZE.inner / 2 - d / 2}px`, width: `${d}px`, height: `${d}px` };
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
    el.showPressed = () => { pressed = true; place(true); };  // the pressed look without a pointer
    return el;
  }

  // checkbox({ checked, disabled, label, onChange(checked) })
  // An 18px box in a 28px round state layer; checked, it fills with primary and its tick springs in.
  function checkbox({ checked = false, disabled, label, onChange } = {}) {
    const tick = icon('check', { size: 14, cls: 'font-bold' });
    const box = h('span', { class: 'box-border flex size-4.5 items-center justify-center rounded-extra-small border-2 border-on-surface-variant text-on-primary transition-colors duration-150 ease-effects-fast group-hover:border-on-surface group-aria-checked:border-primary group-aria-checked:bg-primary group-disabled:border-on-surface/38 group-aria-checked:group-disabled:border-transparent group-aria-checked:group-disabled:bg-on-surface/38 group-aria-checked:group-disabled:text-surface' }, tick);
    const el = h('button', { type: 'button', role: 'checkbox', disabled, 'aria-label': label,
      class: 'group state-layer m-0 inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 text-on-surface aria-checked:text-primary disabled:cursor-default' }, box);
    let on = checked;
    const paint = (instant) => {
      el.setAttribute('aria-checked', String(on));
      if (instant) tick.style.opacity = on ? '1' : '0';
      else if (on) animate(tick, { transform: ['scale(0.4)', 'scale(1)'], opacity: [0, 1] }, 'spatial-fast', { opacity: 'effects-fast' });
      else animate(tick, { opacity: 0 }, 'effects-fast');
    };
    el.addEventListener('click', () => { on = !on; paint(); onChange?.(on); });
    paint(true);
    return el;
  }

  Object.assign(root.M3, { filterChip, assistChip, statusChip, switchControl, checkbox });
})(window);
