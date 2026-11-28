// Chips keep their corners when pressed: M3 morphs buttons, not chips.
(function (root) {
  const { h, icon, STATUS_ROLES, animate } = root.M3;

  // M3 chips are 32px; 24px here, for a desktop.
  const CHIP = 'state-layer m-0 inline-flex h-6 shrink-0 cursor-pointer select-none items-center rounded-small font-sans text-label-medium transition duration-150 ease-effects-fast disabled:cursor-default disabled:text-on-surface/38';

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

  function assistChip({ label, icon: name, elevated = false, disabled, onClick } = {}) {
    const el = h('button', { type: 'button', disabled, onclick: onClick,
      class: `${CHIP} gap-1 pl-2 pr-3 text-on-surface ${elevated ? 'border-0 bg-surface-container-low shadow-level-1 hover:shadow-level-2 disabled:bg-on-surface/12 disabled:shadow-none' : 'border border-outline-variant bg-transparent disabled:border-on-surface/12'}` },
    name && icon(name, { size: 14, cls: 'text-primary' }), label);
    return el;
  }

  function inputChip({ label, icon: name, detail, onRemove } = {}) {
    const remove = h('button', { type: 'button', 'aria-label': `Remove ${label}`, onclick: onRemove,
      class: 'state-layer m-0 inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 text-on-surface-variant' },
    icon('close', { size: 14 }));
    return h('span', { class: 'm-0 inline-flex h-6 shrink-0 select-none items-center gap-1 rounded-full bg-surface-container-highest pl-2 pr-1 font-sans text-label-medium text-on-surface-variant' },
      name && icon(name, { size: 14 }), h('span', { class: 'px-1 text-on-surface', text: label }),
      detail && h('span', { class: 'font-mono text-label-small', text: detail }), remove);
  }

  // M3's outlined text field with its label above it, as desktop forms show it; the filled one is a pill with its label inside.
  // grow: one line that grows as the text does, up to six, then scrolls.
  function textField({ label, value = '', placeholder, icon: name, rows = 1, grow = false, mono = false, maxlength, variant = 'outlined', options, onInput } = {}) {
    const filled = variant === 'filled';
    const look = filled ? 'border-0 bg-transparent p-0 placeholder:text-on-surface-variant/70'
      : `rounded-extra-small border border-outline bg-transparent px-3 py-2 placeholder:text-on-surface-variant hover:border-on-surface focus:border-primary focus:outline-1 focus:outline-primary ${name ? 'pr-10' : ''}`;
    const input = h(options ? 'select' : rows > 1 || grow ? 'textarea' : 'input', { rows: grow ? '1' : rows > 1 ? String(rows) : null, placeholder, maxlength, spellcheck: 'false', 'aria-label': label || placeholder,
      class: `box-border w-full text-on-surface outline-none ${look} ${mono ? 'font-mono text-code' : 'font-sans text-body-large'} ${rows > 1 || grow ? 'resize-none' : ''} ${grow ? 'field-sizing-content max-h-30 overflow-y-auto placeholder:truncate placeholder-shown:max-h-5 placeholder-shown:overflow-hidden' : ''}` },
    options?.map(([v, words]) => h('option', { value: v, text: words })));
    input.value = value || input.value;
    if (onInput) input.addEventListener('input', () => onInput(input.value));
    const end = name && icon(name, { cls: `pointer-events-none text-on-surface-variant ${filled ? '' : 'absolute right-3'}` });
    const el = filled
      ? h('label', { class: 'box-border flex cursor-text items-center gap-2 bg-surface-container-highest py-2 pl-4 pr-3 font-sans outline-primary rounded-extra-large focus-within:outline-2' },
        h('span', { class: 'flex min-w-0 flex-1 flex-col gap-0.5 text-label-small text-on-surface-variant focus-within:text-primary' }, label, input), end)
      : h('label', { class: 'flex flex-col gap-2 font-sans text-label-large text-on-surface' }, label, h('span', { class: 'relative flex items-center' }, input, end));
    el.input = input;
    return el;
  }

  function statusChip({ role = 'neutral', label, icon: name, onClick } = {}) {
    const { box, tint, glyph } = STATUS_ROLES[role];
    const el = h('button', { type: 'button', onclick: onClick, 'data-role': role, class: `${CHIP} gap-1 border-0 pl-2 pr-3 text-label-medium-emphasized ${box}` },
      icon(name || glyph, { size: 14, filled: true, cls: tint }), label);
    return el;
  }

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
    el.showPressed = () => { pressed = true; place(true); };  // lets the gallery show the pressed look without a pointer
    return el;
  }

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

  Object.assign(root.M3, { filterChip, assistChip, inputChip, textField, statusChip, switchControl, checkbox });
})(window);
