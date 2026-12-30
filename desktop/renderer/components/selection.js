(function (root) {
  const { h, icon, STATUS_ROLES, animate, onArrows } = root.M3;

  const CHIP = 'state-layer m-0 inline-flex h-6 shrink-0 cursor-pointer select-none items-center rounded-small font-sans text-label-medium transition duration-150 ease-effects-fast disabled:cursor-default disabled:text-on-surface/38';

  function filterChip({ label, icon: name, selected = false, disabled, size = 'small', onChange, menu } = {}) {
    const check = h('span', { class: 'inline-flex shrink-0 justify-start overflow-hidden', style: { width: selected ? '18px' : '0px' } }, icon('check', { size: 14 }));
    const el = h('button', { type: 'button', disabled, 'aria-pressed': String(selected), 'aria-haspopup': menu ? 'menu' : null,
      class: `${size === 'medium' ? CHIP.replace('h-6', 'h-7') : CHIP} border border-outline-variant bg-transparent pl-2 ${menu ? 'pr-1' : 'pr-3'} text-on-surface-variant aria-pressed:rounded-full aria-pressed:border-transparent aria-pressed:bg-primary-container aria-pressed:text-on-primary-container aria-pressed:hover:shadow-level-1 disabled:border-on-surface/12 aria-pressed:disabled:bg-on-surface/12 aria-pressed:disabled:text-on-surface/38` },
    check, name && icon(name, { size: 14 }), h('span', { class: 'px-1', text: label }), menu && icon('arrow_drop_down', { size: 18 }));
    if (menu) { el.addEventListener('click', () => root.M3.menu({ label, items: menu() }).open(el)); return el; }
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

  function inputChip({ label, icon: name, detail, onRemove, warn = false } = {}) {
    const remove = onRemove && h('button', { type: 'button', 'aria-label': `Remove ${label}`, onclick: onRemove,
      class: 'state-layer m-0 inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 text-on-surface-variant' },
    icon('close', { size: 14 }));
    return h('span', { class: `m-0 inline-flex h-6 shrink-0 select-none items-center gap-1 rounded-small border border-solid pl-2 pr-1 font-sans text-label-medium ${warn ? 'border-transparent bg-warn-container text-on-warn-container' : 'border-outline-variant text-on-surface-variant'}` },
      name && icon(name, { size: 14 }), h('span', { class: `px-1 ${warn ? '' : 'text-on-surface'}`, text: label }),
      detail && h('span', { class: 'text-label-small', text: detail }), remove);
  }

  function textField({ label, value = '', placeholder, icon: name, rows = 1, grow = false, mono = false, maxlength, variant = 'outlined', onInput } = {}) {
    const filled = variant === 'filled', heading = variant === 'heading', inline = variant === 'inline', compact = variant === 'compact';
    const look = filled ? 'border-0 bg-transparent p-0 placeholder:text-on-surface-variant/70' : compact ? 'min-w-0 flex-1 border-0 bg-transparent p-0' : inline ? 'h-6 rounded-extra-small border-0 bg-surface px-1 outline-1 outline-solid outline-primary' : heading ? 'border-0 bg-transparent px-0 py-1 text-ellipsis placeholder:text-on-surface-variant'
      : `rounded-large border border-outline bg-transparent px-3 py-2 placeholder:text-on-surface-variant hover:border-on-surface focus:border-primary focus:outline-1 focus:outline-primary ${name ? 'pr-10' : ''}`;
    const input = h(rows > 1 || grow ? 'textarea' : 'input', { rows: grow ? '1' : rows > 1 ? String(rows) : null, placeholder, maxlength, spellcheck: 'false', 'aria-label': label || placeholder,
      class: `box-border w-full text-on-surface ${inline ? '' : 'outline-none '}${look} ${mono ? 'font-mono text-code' : inline ? 'font-sans text-label-large' : heading ? 'font-sans text-headline-medium-emphasized' : 'font-sans text-body-large'} ${rows > 1 || grow ? 'resize-none' : ''} ${grow ? 'field-sizing-content max-h-30 overflow-y-auto placeholder:truncate placeholder-shown:max-h-5 placeholder-shown:overflow-hidden' : ''}` });
    input.defaultValue = input.value = value;
    if (onInput) input.addEventListener('input', () => onInput(input.value));
    const end = name && icon(name, { cls: `pointer-events-none text-on-surface-variant ${filled || compact ? '' : 'absolute right-3'}` });
    const el = heading || inline ? h('label', { class: `flex flex-col${inline ? ' min-w-0 flex-1' : ''}` }, h('span', { class: 'sr-only', text: label }), input) : compact
      ? h('label', { class: 'box-border flex h-8 shrink-0 cursor-text items-center gap-2 rounded-medium bg-surface-container-high px-3 font-sans text-label-medium text-on-surface-variant outline-primary focus-within:outline-2' }, label, input, end) : filled
      ? h('label', { class: 'box-border flex cursor-text items-center gap-2 bg-surface-container-highest py-2 pl-4 pr-3 font-sans outline-primary rounded-extra-large focus-within:outline-2' },
        h('span', { class: 'flex min-w-0 flex-1 flex-col gap-0.5 text-label-small text-on-surface-variant focus-within:text-primary' }, label, input), end)
      : h('label', { class: 'flex flex-col gap-2 font-sans text-label-large text-on-surface' }, label, h('span', { class: 'relative flex items-center' }, input, end));
    el.input = input;
    return el;
  }

  function chipField({ label, value = '', chips = [], end, onInput } = {}) {
    const input = h('textarea', { rows: '1', spellcheck: 'false', 'aria-label': label,
      class: 'field-sizing-content m-0 box-border min-w-24 flex-1 resize-none overflow-hidden border-0 bg-transparent px-0 py-1 font-sans text-body-medium text-on-surface outline-none' });
    input.defaultValue = input.value = value;
    if (onInput) input.addEventListener('input', () => onInput(input.value));
    const tray = h('span', { class: 'contents' });
    const row = h('div', { class: 'flex min-w-0 flex-1 flex-wrap items-center gap-1' }, tray, input);
    const el = h('div', { onclick: (e) => { if (e.target === el || e.target === row) input.focus(); },
      class: 'box-border flex min-h-8 cursor-text items-start gap-1 rounded-small border border-solid border-outline-variant py-px pl-2.5 pr-0.5 font-sans hover:border-outline focus-within:border-primary focus-within:outline-1 focus-within:outline-primary' },
    row, end);
    el.input = input;
    el.setChips = (list) => tray.replaceChildren(...list);
    el.setChips(chips);
    return el;
  }

  const DROPDOWN = {
    compact: 'h-8 rounded-large border-0 bg-surface-container-highest pl-3 pr-2 text-label-large',
    pill: 'h-7 min-w-35 rounded-full border border-solid border-outline-variant bg-transparent pl-3 pr-2 text-label-large',
    outlined: 'rounded-large border border-solid border-outline bg-transparent py-2 pl-3 pr-2 text-body-large hover:border-on-surface aria-expanded:border-primary',
    filled: 'rounded-extra-large border-0 bg-surface-container-highest py-2 pl-4 pr-3 text-body-large',
  };
  function dropdown({ label, options = [], value, variant = 'compact', icon: name, placeholder = '', disabled, onChange } = {}) {
    const words = h('span', { class: 'min-h-lh min-w-0 flex-1 truncate' });
    const lead = (n) => n && icon(n, { size: 18, cls: 'shrink-0 text-primary' });
    let glyph = lead(name);
    const el = h('button', { type: 'button', disabled, 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': label,
      class: `group/dropdown state-layer m-0 box-border inline-flex min-w-0 cursor-pointer items-center gap-2 text-left font-sans text-on-surface outline-primary focus-visible:outline-2 disabled:cursor-default disabled:text-on-surface/38 ${DROPDOWN[variant]}` },
    glyph,
    variant === 'filled' ? h('span', { class: 'flex min-w-0 flex-1 flex-col gap-0.5' }, h('span', { class: 'text-label-small text-on-surface-variant group-aria-expanded/dropdown:text-primary', text: label }), words) : words,
    icon('expand_more', { cls: 'shrink-0 text-on-surface-variant transition-transform duration-150 ease-effects-fast group-aria-expanded/dropdown:rotate-180' }));
    const find = (v) => options.find(([x]) => String(x) === String(v));
    let current, open = null;
    Object.defineProperty(el, 'value', { get: () => current, set: (v) => {
      current = find(v)?.[0] ?? '';
      words.textContent = find(current)?.[1] ?? placeholder;
      words.classList.toggle('text-on-surface-variant', !find(current));
      const now = lead(find(current)?.[2] || name);
      if (glyph) glyph.remove();
      if (now) el.prepend(now);
      glyph = now;
    } });
    el.value = value === undefined ? options[0]?.[0] : value;
    const choose = (v) => {
      if (String(v) === String(current)) return;
      el.value = v;
      for (const type of ['input', 'change']) el.dispatchEvent(new Event(type, { bubbles: true }));
      onChange?.(current);
    };
    const show = () => {
      if (open) return open.close();
      open = root.M3.menu({ label, choices: true, items: options.map(([v, w, i]) => ({ label: w, value: String(v), icon: i, selected: String(v) === String(current), onClick: () => choose(v) })),
        onClose: () => { open = null; el.setAttribute('aria-expanded', 'false'); } });
      open.style.minWidth = `${el.offsetWidth}px`;
      el.setAttribute('aria-expanded', 'true');
      open.open(el);
    };
    el.addEventListener('click', show);
    el.addEventListener('keydown', (e) => { if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !open) { e.preventDefault(); show(); } });
    return el;
  }

  function statusChip({ role = 'neutral', label, icon: name, onClick } = {}) {
    const { box, tint, glyph } = STATUS_ROLES[role];
    const el = h('button', { type: 'button', onclick: onClick, 'data-role': role, class: `${CHIP} max-w-md gap-1 border-0 pl-2 pr-3 text-label-medium-emphasized ${box}` },
      icon(name || glyph, { size: 14, filled: true, cls: tint }), h('span', { class: 'min-w-0 truncate', title: typeof label === 'string' ? label : null }, label));
    return el;
  }

  const SWITCH_SIZE = { inner: 20, off: 12, on: 16, pressed: 20, xOff: 10, xOn: 26 };
  function switchControl({ selected = false, disabled, label, onChange } = {}) {
    const glyph = icon('check', { size: 12, cls: 'opacity-0 transition-opacity duration-150 ease-effects-fast' });
    const handle = h('span', { class: 'absolute flex items-center justify-center rounded-full bg-outline text-on-primary-container ring-8 ring-transparent transition duration-150 ease-effects-fast group-hover/switch:ring-on-surface/8 group-aria-checked/switch:group-hover/switch:ring-primary/8 group-disabled/switch:ring-transparent' }, glyph);
    const el = h('button', { type: 'button', role: 'switch', disabled, 'aria-label': label,
      class: 'group/switch relative m-0 box-border inline-block h-6 w-10 shrink-0 cursor-pointer rounded-full border-2 border-outline bg-surface-container-highest p-0 outline-none transition-colors duration-150 ease-effects-fast focus-visible:outline-solid focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-primary aria-checked:border-primary aria-checked:bg-primary disabled:cursor-default disabled:opacity-38' },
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
    el.showPressed = () => { pressed = true; place(true); };
    el.set = (next) => { on = next; paint(); place(); };
    return el;
  }

  function checkbox({ checked = false, mixed = false, disabled, label, onChange } = {}) {
    const tick = icon('check', { size: 14, cls: 'font-bold' });
    const box = h('span', { class: 'box-border flex size-4.5 items-center justify-center rounded-extra-small border-2 border-on-surface-variant text-on-primary transition-colors duration-150 ease-effects-fast group-hover:border-on-surface group-aria-checked:border-primary group-aria-checked:bg-primary group-disabled:border-on-surface/38 group-aria-checked:group-disabled:border-transparent group-aria-checked:group-disabled:bg-on-surface/38 group-aria-checked:group-disabled:text-surface' }, tick);
    const el = h('button', { type: 'button', role: 'checkbox', disabled, 'aria-label': label,
      class: 'group state-layer m-0 inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 text-on-surface aria-checked:text-primary disabled:cursor-default' }, box);
    let on = checked, part = mixed;
    const paint = (instant) => {
      el.setAttribute('aria-checked', part ? 'mixed' : String(on));
      tick.textContent = part ? 'remove' : 'check';
      box.classList.toggle('border-primary', part);
      box.classList.toggle('bg-primary', part);
      const shown = on || part;
      if (instant) tick.style.opacity = shown ? '1' : '0';
      else if (shown) animate(tick, { transform: ['scale(0.4)', 'scale(1)'], opacity: [0, 1] }, 'spatial-fast', { opacity: 'effects-fast' });
      else animate(tick, { opacity: 0 }, 'effects-fast');
    };
    el.addEventListener('click', () => { on = part || !on; part = false; paint(); onChange?.(on); });
    el.set = ({ checked: next = on, mixed: half = false } = {}) => {
      const was = on || part;
      on = next;
      part = half;
      paint((on || part) === was);
    };
    paint(true);
    return el;
  }

  function radioList({ label, options = [], selected = null, onChange } = {}) {
    const rows = options.map((words, i) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(selected === i), tabindex: (selected ?? 0) === i ? 0 : -1, onclick: () => pick(i),
      class: 'group state-layer m-0 flex min-h-10 w-full cursor-pointer items-center gap-3 rounded-medium border border-solid border-outline-variant bg-transparent px-3 py-2 text-left font-sans text-body-medium text-on-surface aria-checked:border-primary aria-checked:bg-secondary-container aria-checked:text-on-secondary-container' },
    h('span', { class: 'box-border grid size-5 shrink-0 place-items-center rounded-full border-2 border-solid border-on-surface-variant group-aria-checked:border-primary' },
      h('span', { class: 'size-2.5 scale-0 rounded-full bg-primary transition-transform duration-150 ease-effects-fast group-aria-checked:scale-100' })), words));
    const pick = (i) => { rows.forEach((r, n) => { r.setAttribute('aria-checked', String(n === i)); r.tabIndex = n === i ? 0 : -1; }); onChange?.(i); };
    const el = h('div', { role: 'radiogroup', 'aria-label': label, class: 'flex flex-col gap-2' }, rows);
    onArrows(el, rows, (r) => pick(rows.indexOf(r)), { vertical: true });
    return el;
  }

  function slider({ label, stops = [], value = null, onChange } = {}) {
    const last = stops.length - 1, place = (k) => (k === 0 ? '4px' : k === last ? 'calc(100% - 4px)' : `${(k / last) * 100}%`);
    const input = h('input', { type: 'range', min: '0', max: String(last), step: '1', 'aria-label': label, class: 'm-0 w-full' });
    const words = stops.map((s, k) => h('span', { text: s.label, onclick: () => { pick(k); input.focus(); }, class: `cursor-pointer ${k === 0 ? 'text-left' : k === last ? 'text-right' : 'text-center'}` }));
    const el = h('div', { class: 'm3-slider flex flex-col gap-2 font-sans' }, input,
      h('div', { 'data-stops': '', 'aria-hidden': 'true', class: 'grid text-label-medium text-on-surface-variant', style: { gridTemplateColumns: `repeat(${stops.length}, 1fr)` } }, words));
    const paint = (i) => {
      input.value = String(Math.max(i, 0));
      input.dataset.value = i < 0 ? 'none' : stops[i].id;
      input.setAttribute('aria-valuetext', i < 0 ? 'None of these' : stops[i].label);
      input.style.setProperty('--fill', `${(Math.max(i, 0) / last) * 100}%`);
      input.style.setProperty('--dots', stops.map((_, k) => `radial-gradient(circle closest-side, var(--color-${k < i ? 'on-primary' : 'primary'}) 90%, transparent) ${place(k)} 50% / 4px 4px no-repeat`).join(', '));
      el.classList.toggle('mix', i < 0);
      words.forEach((w, k) => { w.classList.toggle('text-primary', k === i); w.classList.toggle('font-semibold', k === i); });
    };
    const pick = (i) => { paint(i); onChange?.(stops[i].id); };
    input.addEventListener('input', () => pick(Number(input.value)));
    el.input = input;
    el.set = (id) => paint(stops.findIndex((s) => s.id === id));
    el.set(value);
    return el;
  }

  function colourPicker({ value, label, onInput, onChange } = {}) {
    const el = h('input', { type: 'color', value, 'aria-label': label, class: 'm-0 h-8 w-12 shrink-0 cursor-pointer rounded-small border-0 bg-transparent p-0' });
    if (onInput) el.addEventListener('input', () => onInput(el.value));
    if (onChange) el.addEventListener('change', () => onChange(el.value));
    return el;
  }

  function filePicker({ multiple = true, onPick } = {}) {
    const el = h('input', { type: 'file', multiple, hidden: true });
    el.addEventListener('change', () => { const files = [...el.files]; el.value = ''; onPick?.(files); });
    return el;
  }

  Object.assign(root.M3, { filterChip, assistChip, inputChip, textField, chipField, dropdown, statusChip, switchControl, checkbox, radioList, slider, colourPicker, filePicker });
})(window);
