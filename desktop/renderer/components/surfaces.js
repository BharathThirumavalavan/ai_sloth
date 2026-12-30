(function (root) {
  const { h, icon, animate, motion, arrowTarget, wearArea, onTop } = root.M3;
  const svgEl = (tag, attrs) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };

  const SHAPES = {
    gem: 'M0.2799 0.9226L0.1841 0.8787Q-0.0050 0.7920 0.0251 0.5862L0.0400 0.4836Q0.0730 0.2580 0.2530 0.1290Q0.4330 0.0000 0.5000 0.0000Q0.5670 0.0000 0.7470 0.1290Q0.9270 0.2580 0.9600 0.4836L0.9749 0.5862Q1.0050 0.7920 0.8158 0.8784L0.7182 0.9229Q0.4990 1.0230 0.2799 0.9226Z',
    circle: 'M0 0.5A0.5 0.5 0 1 1 1 0.5A0.5 0.5 0 1 1 0 0.5Z',
    arch: 'M0 0.5A0.5 0.5 0 0 1 1 0.5V0.8586A0.1414 0.1414 0 0 1 0.8586 1H0.1414A0.1414 0.1414 0 0 1 0 0.8586Z',
    cookie9: 'M0.3823 0.0665A0.1375 0.1375 0 0 1 0.6177 0.0665A0.0600 0.0600 0 0 0 0.6885 0.0922A0.1375 0.1375 0 0 1 0.8688 0.2435A0.0600 0.0600 0 0 0 0.9065 0.3088A0.1375 0.1375 0 0 1 0.9474 0.5406A0.0600 0.0600 0 0 0 0.9343 0.6148A0.1375 0.1375 0 0 1 0.8166 0.8187A0.0600 0.0600 0 0 0 0.7589 0.8671A0.1375 0.1375 0 0 1 0.5377 0.9477A0.0600 0.0600 0 0 0 0.4623 0.9477A0.1375 0.1375 0 0 1 0.2411 0.8671A0.0600 0.0600 0 0 0 0.1834 0.8187A0.1375 0.1375 0 0 1 0.0657 0.6148A0.0600 0.0600 0 0 0 0.0526 0.5406A0.1375 0.1375 0 0 1 0.0935 0.3088A0.0600 0.0600 0 0 0 0.1312 0.2435A0.1375 0.1375 0 0 1 0.3115 0.0922A0.0600 0.0600 0 0 0 0.3823 0.0665Z',
    sunny: 'M0.9784 0.4492Q1.0216 0.5000 0.9784 0.5508L0.9020 0.6404Q0.8855 0.6597 0.8835 0.6849L0.8741 0.8024Q0.8688 0.8688 0.8024 0.8741L0.6849 0.8835Q0.6597 0.8855 0.6404 0.9020L0.5508 0.9784Q0.5000 1.0216 0.4492 0.9784L0.3596 0.9020Q0.3403 0.8855 0.3151 0.8835L0.1976 0.8741Q0.1312 0.8688 0.1259 0.8024L0.1165 0.6849Q0.1145 0.6597 0.0980 0.6404L0.0216 0.5508Q-0.0216 0.5000 0.0216 0.4492L0.0980 0.3596Q0.1145 0.3403 0.1165 0.3151L0.1259 0.1976Q0.1312 0.1312 0.1976 0.1259L0.3151 0.1165Q0.3403 0.1145 0.3596 0.0980L0.4492 0.0216Q0.5000 -0.0216 0.5508 0.0216L0.6404 0.0980Q0.6597 0.1145 0.6849 0.1165L0.8024 0.1259Q0.8688 0.1312 0.8741 0.1976L0.8835 0.3151Q0.8855 0.3403 0.9020 0.3596L0.9784 0.4492Z',
  };

  function shape(name, cls = '') {
    const s = svgEl('svg', { viewBox: '0 0 1 1', class: `pointer-events-none absolute inset-0 size-full fill-current ${cls}`, 'aria-hidden': 'true' });
    s.append(svgEl('path', { d: SHAPES[name] }));
    return s;
  }

  const HEADER = { small: 'text-title-small-emphasized', medium: 'text-title-medium-emphasized', large: 'text-title-large-emphasized', headline: 'text-headline-medium-emphasized' };
  function progressCircle({ size = 24, label = 'Working' } = {}) {
    const svg = svgEl('svg', { viewBox: '0 0 24 24', width: size, height: size, role: 'progressbar', 'aria-label': label, class: 'shrink-0 animate-spin text-primary' });
    svg.append(svgEl('circle', { cx: 12, cy: 12, r: 9, fill: 'none', stroke: 'currentColor', 'stroke-width': 3, 'stroke-linecap': 'round', 'stroke-dasharray': '42 57' }));
    return svg;
  }

  const WAVE = `M0 6 q4 -6 8 0${' t8 0'.repeat(100)}`;
  function wavyProgress({ label = 'Working', cls = 'w-16 text-primary' } = {}) {
    const svg = svgEl('svg', { viewBox: '0 0 808 12', width: 808, height: 12, 'aria-hidden': 'true', class: 'm3-wave block max-w-none' });
    svg.append(svgEl('path', { d: WAVE, fill: 'none', stroke: 'currentColor', 'stroke-width': 3, 'stroke-linecap': 'round' }));
    return h('span', { role: 'progressbar', 'aria-label': label, class: `block h-3 shrink-0 overflow-hidden ${cls}` }, svg);
  }
  function linearProgress({ value = 0, max = 1, label } = {}) {
    return h('span', { role: 'progressbar', 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': max, 'aria-valuenow': value, class: 'flex h-1 w-full gap-1' },
      value > 0 && h('span', { class: 'rounded-full bg-primary', style: { flexGrow: value } }), value < max && h('span', { class: 'flex justify-end rounded-full bg-secondary-container', style: { flexGrow: max - value } }, h('span', { class: 'size-1 rounded-full bg-primary' })));
  }
  function waveWhile(el, work) {
    const wave = wavyProgress({ label: 'Running', cls: 'pointer-events-none absolute inset-x-1.5 -bottom-1 text-primary' });
    if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
    el.ariaBusy = 'true';
    el.append(wave);
    const done = () => { el.ariaBusy = 'false'; wave.remove(); };
    Promise.resolve(work).then(done, done);
    return work;
  }

  const lobes = (n, depth) => (t) => 1 - depth * (1 - Math.cos(n * t)) / 2;
  const ellipse = (b, turn = 0) => (t) => 1 / Math.hypot(Math.cos(t - turn), Math.sin(t - turn) / b);
  const LOADER = [lobes(10, 0.16), lobes(9, 0.12), lobes(5, 0.14), ellipse(0.62), lobes(8, 0.14), lobes(4, 0.1), ellipse(0.78, Math.PI / 4)];
  const outline = (r) => {
    const pts = Array.from({ length: 72 }, (_, i) => { const t = (i / 72) * 2 * Math.PI; return [Math.cos(t) * r(t), Math.sin(t) * r(t)]; });
    const far = Math.max(...pts.map(([x, y]) => Math.hypot(x, y)));
    return `polygon(${pts.map(([x, y]) => `${(50 + (50 * x) / far).toFixed(2)}% ${(50 + (50 * y) / far).toFixed(2)}%`).join(', ')})`;
  };
  const LOADER_FRAMES = [...LOADER, LOADER[0]].map((r, i) => ({ clipPath: outline(r), transform: `rotate(${(i * 1080) / LOADER.length}deg)`, easing: 'cubic-bezier(0.42, 1.67, 0.21, 0.9)' }));

  function changeShape(shape) {
    if (root.matchMedia?.('(prefers-reduced-motion: reduce)').matches) shape.style.clipPath = LOADER_FRAMES[0].clipPath;
    else shape.animate(LOADER_FRAMES, { duration: 650 * LOADER.length, iterations: Infinity });
  }
  function movingIcon({ icon: glyph, size = 28, still = false, quiet = false } = {}) {
    const back = h('span', { class: `absolute inset-0 bg-current opacity-20 ${still ? 'rounded-full' : ''}` });
    if (!still) changeShape(back);
    return h('span', { class: `moving-icon relative grid shrink-0 place-items-center${still && !quiet ? ' still' : ''}`, 'data-icon': glyph, 'aria-hidden': 'true', style: { width: `${size}px`, height: `${size}px` } }, back, icon(glyph, { size: Math.round(size * 0.64), filled: true }));
  }
  const openRow = ({ title, cls = '', more = {}, onClick }, ...parts) => h('button', { ...more, type: 'button', title, onclick: onClick,
    class: `state-layer m-0 cursor-pointer rounded-small border-0 bg-transparent p-0 text-left font-sans text-inherit ${cls}` }, ...parts);
  function loadingIndicator({ contained = false, label = 'Loading', size = 48 } = {}) {
    const shape = h('span', { class: `block ${contained ? 'bg-on-primary-container' : 'bg-primary'}`, style: { width: `${size * 0.79}px`, height: `${size * 0.79}px` } });
    changeShape(shape);
    return h('span', { role: 'progressbar', 'aria-label': label, class: `inline-grid shrink-0 place-items-center rounded-full ${contained ? 'bg-primary-container' : ''}`, style: { width: `${size}px`, height: `${size}px` } }, shape);
  }
  const loadingBlock = (label) => h('div', { role: 'status', class: 'flex flex-col items-center gap-3 px-6 py-10 text-center font-sans text-body-medium text-on-surface-variant' }, loadingIndicator({ label }), label);
  function busyWhile(button, work) {
    const shown = loadingIndicator({ size: 20, label: 'Refreshing' });
    button.classList.add('spinning'); button.ariaBusy = 'true'; button.append(shown);
    const done = () => { button.classList.remove('spinning'); button.ariaBusy = 'false'; shown.remove(); };
    Promise.resolve(work).then(done, done);
    return work;
  }
  function loadingOver(host, work, label) {
    const veil = h('div', { 'data-loading': '', class: `absolute inset-0 z-10 grid place-items-center ${label ? 'bg-surface' : ''}` }, label ? loadingBlock(label) : loadingIndicator({ contained: true }));
    const show = () => { if (getComputedStyle(host).position === 'static') host.style.position = 'relative'; host.append(veil); };
    const timer = label ? show() : setTimeout(show, 50);
    const done = () => { clearTimeout(timer); veil.remove(); };
    Promise.resolve(work).then(done, done);
    return work;
  }

  function header({ title, size = 'small', actions = [], level = 2 } = {}) {
    return h('div', { class: `flex min-h-9 items-center gap-1 font-sans ${size === 'headline' || size === 'large' ? 'px-4' : 'px-3'}` },
      h(`h${level}`, { class: `m-0 min-w-0 flex-1 truncate text-on-surface ${HEADER[size]}`, text: title }), ...actions);
  }

  function brandTitle({ title = 'ai_sloth', src = 'components/brand/ai-sloth.svg', onClick } = {}) {
    const logo = h('img', { src, alt: '', class: 'size-5 shrink-0' }), look = 'inline-flex items-center gap-2 font-sans text-title-small-emphasized text-on-surface';
    if (!onClick) return h('span', { class: look }, logo, title);
    return h('button', { type: 'button', 'aria-haspopup': 'menu', onclick: (e) => onClick(e.currentTarget),
      class: `state-layer m-0 h-7 shrink-0 cursor-pointer select-none rounded-full border-0 bg-transparent pl-2 pr-1 ${look}` }, logo, h('span', { text: title }), icon('expand_more', { size: 18, cls: 'text-on-surface-variant' }));
  }

  const CARD = {
    elevated: 'bg-surface-container-low shadow-level-1',
    filled: 'bg-surface-container-highest',
    'filled-low': 'bg-surface-container',
    'filled-high': 'bg-surface-container-high',
    outlined: 'border border-outline-variant bg-surface',
  };
  const RISE = 'hover:shadow-level-1 data-hovered:shadow-level-1';
  const CARD_HOVER = { elevated: 'hover:shadow-level-2 data-hovered:shadow-level-2', filled: RISE, 'filled-high': RISE, outlined: RISE };
  function card({ variant = 'filled', title, body, actions = [], children = [], selected = false, onClick } = {}) {
    const el = h('div', { 'data-variant': variant, onclick: onClick, role: onClick ? 'button' : null, tabindex: onClick ? '0' : null,
      class: `box-border flex flex-col gap-1 rounded-medium p-4 font-sans transition-shadow duration-200 ease-effects-default data-dragged:shadow-level-4 ${CARD[variant]} ${selected ? 'ring-1 ring-primary' : ''} ${onClick ? `state-layer cursor-pointer text-on-surface ${CARD_HOVER[variant]}` : ''}` },
    title && h('div', { class: 'text-title-medium-emphasized text-on-surface', text: title }),
    body && h('div', { class: 'text-body-medium text-on-surface-variant', text: body }),
    ...children,
    actions.length > 0 && h('div', { class: 'mt-3 flex justify-end gap-2' }, ...actions));
    if (onClick) el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(e); } });
    return el;
  }

  function segmentedList({ label, items = [] } = {}) {
    const row = 'm-0 box-border flex min-h-14 w-full items-center gap-3 rounded-extra-small border-0 bg-surface-container-high px-4 py-2.5 text-left font-sans';
    return h('ul', { 'aria-label': label, class: 'm-0 flex list-none flex-col gap-0.5 overflow-hidden rounded-large p-0 font-sans' }, items.map((it) => h('li', { class: 'flex' },
      h(it.onClick ? 'button' : 'div', { type: it.onClick ? 'button' : null, 'data-id': it.id, onclick: it.onClick, class: it.onClick ? `state-layer cursor-pointer ${row}` : row },
        it.icon instanceof Node ? it.icon : it.icon && icon(it.icon, { size: 20, cls: 'shrink-0 text-on-surface-variant' }),
        h('div', { class: 'flex min-w-0 flex-1 flex-col' }, h('span', { class: 'break-words text-body-large text-on-surface', text: it.title }),
          it.text && h('span', { class: 'whitespace-pre-line break-words text-body-medium text-on-surface-variant', text: it.text })), it.badge))));
  }

  const TILE = { primary: 'bg-primary-container text-on-primary-container', secondary: 'bg-secondary-container text-on-secondary-container', tertiary: 'bg-tertiary-container text-on-tertiary-container', warn: 'bg-warn-container text-on-warn-container' };
  function statTile({ icon: name, value, label, tone = 'secondary', selected = false, onClick } = {}) {
    return h('button', { type: 'button', onclick: onClick, 'aria-pressed': String(selected),
      class: `state-layer m-0 box-border flex min-w-0 flex-1 cursor-pointer flex-col items-start gap-2 rounded-large border-0 p-3 text-left font-sans focus-visible:outline-3 focus-visible:outline-primary ${TILE[tone]} ${selected ? 'ring-2 ring-current' : ''}` },
    icon(name, { size: 20, filled: selected }),
    h('span', { class: 'flex max-w-full flex-wrap items-baseline gap-x-1.5' }, h('span', { class: 'text-headline-small-emphasized', text: value }), h('span', { class: 'truncate text-label-medium', text: label })));
  }

  function foldCard({ variant = 'outlined', icon: name, title, count, badges = [], action, open = true, onFold, children = [] } = {}) {
    const body = h('div', { class: 'flex flex-col gap-2 pb-1 pl-9', hidden: !open }, children);
    const sum = h('span', { class: 'min-w-0 truncate text-label-medium text-on-surface-variant', 'data-fold-count': '', text: count ? `· ${count}` : '', hidden: open });
    const fold = root.M3.iconButton({ icon: 'chevron_right', label: open ? 'Fold' : 'Unfold', onClick: () => setOpen(body.hidden) });
    const turn = (on) => animate(fold.firstChild, { transform: on ? 'rotate(90deg)' : 'rotate(0deg)' }, 'standard-spatial-fast');
    const setOpen = (on) => { body.hidden = !on; sum.hidden = on; fold.setAttribute('aria-expanded', String(on)); fold.set({ label: on ? 'Fold' : 'Unfold' }); turn(on); onFold?.(on); };
    fold.setAttribute('aria-expanded', String(open));
    fold.dataset.fold = '';
    if (open) fold.firstChild.style.transform = 'rotate(90deg)';
    const el = h('div', { 'data-variant': variant, class: `box-border flex flex-col gap-1 rounded-medium px-2 py-1.5 font-sans ${CARD[variant]}` },
      h('div', { class: 'flex min-h-8 min-w-0 items-center gap-2' }, fold, typeof name === 'string' ? icon(name, { size: 20, cls: 'shrink-0 text-on-surface-variant' }) : name,
        h('h3', { class: 'm-0 shrink-0 text-title-small-emphasized text-on-surface', text: title }), ...badges, sum, h('span', { class: 'flex-1' }), action),
      body);
    el.setOpen = setOpen;
    return el;
  }

  function floatingCard({ icon: name = 'auto_awesome', title, body, actions = [] } = {}) {
    return h('div', { role: 'dialog', 'aria-label': title, class: 'box-border flex w-75 flex-col gap-2 rounded-extra-large bg-surface-container-highest p-4 font-sans shadow-level-3' },
      h('div', { class: 'flex items-center gap-3' },
        h('span', { class: 'relative flex size-7 shrink-0 items-center justify-center text-primary-container' }, shape('sunny'), icon(name, { size: 16, cls: 'relative text-on-primary-container' })),
        h('span', { class: 'text-title-medium-emphasized text-paper', text: title })),
      body && h('div', { class: 'line-clamp-2 text-body-medium text-on-surface-variant', text: body }),
      actions.length > 0 && h('div', { class: 'mt-1 flex gap-2' }, ...actions));
  }

  const ORIGIN_X = { start: 'left', center: 'center', end: 'right' };
  function place(panel, box, side, align) {
    const w = panel.offsetWidth, h = Math.min(panel.offsetHeight, innerHeight - 8);
    const room = { below: innerHeight - box.bottom, above: box.top }, other = side === 'above' ? 'below' : 'above';
    if (room[side] < h + 8 && room[other] > room[side]) side = other;
    const x = { start: box.left, center: box.left + box.width / 2 - w / 2, end: box.right - w }[align];
    const top = side === 'above' ? box.top - h - 4 : box.bottom + 4;
    Object.assign(panel.style, { left: `${Math.max(4, Math.min(x, innerWidth - w - 4))}px`, top: `${Math.max(4, Math.min(top, innerHeight - h - 4))}px`,
      maxHeight: `${innerHeight - 8}px`, overflowY: 'auto', transformOrigin: `${side === 'above' ? 'bottom' : 'top'} ${ORIGIN_X[align]}` });
  }

  function popover(panel, anchor, { onClose, side = 'below', align = 'start', box, keep } = {}) {
    panel.classList.add('fixed', 'z-50');
    onTop(panel, anchor);
    const replace = () => place(panel, box || anchor.getBoundingClientRect(), side, align);
    replace();
    const grown = new ResizeObserver(replace);
    grown.observe(panel);
    const outside = (e) => { if (!panel.contains(e.target) && !anchor.contains(e.target) && !keep?.(e.target)) close(); };
    const escape = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
    const scrolled = (e) => { if (e.target === document || (e.target !== anchor && e.target.contains?.(anchor))) close(); };
    const leave = () => setTimeout(() => { const at = document.activeElement; if (document.hasFocus() && !panel.contains(at) && !anchor.contains(at) && !keep?.(at)) close(); }, 0);
    const again = (e) => { e.stopImmediatePropagation(); e.preventDefault(); close(); };
    const listen = (on) => {
      const method = on ? 'addEventListener' : 'removeEventListener';
      document[method]('scroll', scrolled, true);
      panel[method]('keydown', escape);
      panel[method]('focusout', leave);
      anchor[method]('keydown', escape);
    };
    let closed = false;
    listen(true);
    if (anchor.hasAttribute?.('aria-haspopup')) anchor.setAttribute('aria-expanded', 'true');
    if (!box) anchor.setAttribute('data-state', 'pressed');
    setTimeout(() => {
      if (closed) return;
      document.addEventListener('pointerdown', outside);
      if (!box) anchor.addEventListener('click', again, true);
    }, 0);
    function close() {
      if (closed) return;
      closed = true;
      grown.disconnect();
      listen(false);
      document.removeEventListener('pointerdown', outside);
      anchor.removeEventListener('click', again, true);
      if (anchor.hasAttribute?.('aria-haspopup')) anchor.setAttribute('aria-expanded', 'false');
      if (!box) anchor.removeAttribute('data-state');
      if (panel.contains(document.activeElement)) anchor.focus?.({ preventScroll: true });
      panel.inert = true;
      motion.menuClose(panel).then(() => { panel.remove(); panel.inert = false; Object.assign(panel.style, { opacity: '', transform: '' }); });
      onClose?.();
    }
    motion.menuOpen(panel);
    return close;
  }

  const SHOWN_WITHOUT_SEARCH = 5;
  const wordsOf = (row) => row.querySelector('.flex-1').textContent.toLowerCase();
  function searchOver(rows, wordsIn = wordsOf) {
    const none = h('div', { class: 'flex h-7 items-center px-3 text-label-large text-on-surface-variant', role: 'status', hidden: true, text: 'Nothing matches.' });
    const narrow = ({ text }) => {
      const words = text.toLowerCase().split(/\s+/).filter(Boolean);
      for (const r of rows) r.hidden = !words.every((w) => wordsIn(r).includes(w));
      none.hidden = rows.some((r) => !r.hidden);
    };
    const find = root.M3.searchField({ placeholder: `Search all ${rows.length}`, label: 'Search the list', small: true, onChange: narrow });
    find.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); rows.find((r) => !r.hidden && !r.disabled)?.click(); } });
    return { find, none };
  }
  function searchedRows(rows) {
    const { find, none } = searchOver(rows);
    return [h('div', { class: 'shrink-0 p-1 pb-2', 'data-menu-search': '' }, find), h('div', { class: 'flex h-35 flex-col overflow-y-auto', 'data-menu-list': '' }, rows, none)];
  }

  const betweenRows = (heading) => (heading
    ? h('div', { role: 'presentation', class: 'px-3 pb-1 pt-2 text-label-medium text-on-surface-variant', text: heading })
    : h('div', { role: 'separator', class: 'mx-2 my-1 h-px shrink-0 bg-outline-variant' }));
  const rowWords = ({ label, detail, shortcut }) => [
    h('span', { class: `${detail ? 'max-w-64 shrink-0' : 'min-w-0 flex-1'} truncate`, title: label, text: label }),
    detail && h('span', { class: 'ml-auto min-w-0 truncate text-label-medium text-on-surface-variant', title: detail, text: detail }),
    shortcut && h('span', { class: 'text-label-medium text-on-surface-variant', text: shortcut })];

  function menuRow(it) {
    const radio = (it.selected ?? null) !== null;
    return h('button', { type: 'button', role: radio ? 'menuitemradio' : 'menuitem', disabled: it.disabled, 'aria-checked': radio ? String(it.selected) : null, 'data-value': it.value, 'aria-haspopup': it.items ? 'menu' : null,
      class: `state-layer m-0 flex h-7 shrink-0 cursor-pointer items-center gap-3 rounded-extra-small border-0 first-of-type:rounded-medium last-of-type:rounded-medium bg-transparent px-3 text-left font-sans text-label-large disabled:cursor-default disabled:text-on-surface/38 aria-expanded:bg-on-surface/8 ${it.selected ? 'text-label-large-emphasized text-primary' : 'text-on-surface'}` },
    it.icon instanceof Node ? it.icon : it.icon && icon(it.icon, { size: 18, cls: it.selected ? '' : 'text-on-surface-variant' }), ...rowWords(it),
    it.selected && icon('check', { size: 18 }),
    it.items && icon('chevron_right', { size: 18, cls: '-mr-1 text-on-surface-variant' }));
  }

  // choices: a list to pick from, which gets a search past five; a list of actions never does.
  function menu({ items = [], label, header, choices = false, onClose, onPick } = {}) {
    const el = h('div', { role: 'menu', 'aria-label': label, tabindex: '-1',
      class: 'box-border flex min-w-44 max-w-md flex-col rounded-large bg-surface-container-highest p-1 font-sans shadow-level-2 outline-none' },
    header && h('div', { class: 'flex min-w-0 items-center gap-3 px-3 pb-2 pt-2' }, header), header && h('div', { role: 'separator', class: 'mx-2 mb-1 h-px shrink-0 bg-outline-variant' }));
    const rows = [], searched = choices && items.filter((it) => it !== 'divider').length > SHOWN_WITHOUT_SEARCH;
    let sub = null;
    const closeSub = () => { sub?.close?.(); sub = null; };
    const picked = () => { el.close?.(); onPick?.(); };
    const openSub = (row, it) => {
      if (sub?.row === row) return;
      closeSub();
      const r = row.getBoundingClientRect();
      sub = menu({ items: it.items, label: it.label, onPick: picked, onClose: () => row.setAttribute('aria-expanded', 'false') });
      sub.row = row;
      sub.open(row, { box: { left: r.right, right: r.right, top: r.top - 4, bottom: r.top - 4, width: 0, height: 0 } });
      row.setAttribute('aria-expanded', 'true');
    };
    for (const it of items) {
      if (it === 'divider' && searched) continue;
      if (it === 'divider' || it.heading) { el.append(betweenRows(it.heading)); continue; }
      const row = menuRow(it);
      if (it.items) {
        row.addEventListener('click', () => { openSub(row, it); sub?.querySelector('[role^=menuitem]:not(:disabled)')?.focus(); });
        row.addEventListener('pointerenter', () => openSub(row, it));
      } else {
        row.addEventListener('click', () => { it.onClick?.(); picked(); });
        row.addEventListener('pointerenter', closeSub);
      }
      rows.push(row);
      el.append(row);
    }
    if (searched) el.append(...searchedRows(rows));
    el.addEventListener('keydown', (e) => {
      const live = rows.filter((r) => !r.disabled && !r.hidden), i = live.indexOf(document.activeElement);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); arrowTarget(live, i, e.key === 'ArrowDown' ? 1 : -1)?.focus(); }
      else if (e.key === 'ArrowRight' && document.activeElement?.getAttribute('aria-haspopup') === 'menu') { e.preventDefault(); document.activeElement.click(); }
      else if (e.key === 'ArrowLeft' && onPick) { e.preventDefault(); el.close?.(); }
      else if (e.key.length === 1 && !e.target.matches('input') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const letter = e.key.toLowerCase();
        [...live.slice(i + 1), ...live.slice(0, i + 1)].find((r) => wordsOf(r).startsWith(letter))?.focus();
      }
    });
    el.open = (anchor, opts = {}) => {
      el.keeps = (t) => !!sub && (sub.contains(t) || !!sub.keeps?.(t));
      el.close = popover(el, anchor, { ...opts, onClose: () => { closeSub(); onClose?.(); }, keep: el.keeps });
      const current = rows.find((x) => !x.disabled && x.getAttribute('aria-checked') === 'true');
      current?.scrollIntoView({ block: 'nearest' });
      (el.querySelector('[data-menu-search] input') || current || rows.find((x) => !x.disabled))?.focus();
    };
    return el;
  }

  const atPointer = (e) => ({ box: { left: e.clientX, right: e.clientX, top: e.clientY - 4, bottom: e.clientY - 4, width: 0, height: 0 } });

  const actionWords = (b) => b.getAttribute('aria-label') || [...b.childNodes].filter((n) => !n.classList?.contains('icon')).map((n) => n.textContent).join('').trim();
  function actionsOf(el) {
    const seen = new Set();
    return el ? [...el.querySelectorAll('button')].filter((b) => !b.disabled && b.getClientRects().length)
      .map((b) => ({ label: actionWords(b), icon: b.querySelector('.icon')?.textContent || undefined, onClick: () => b.click() }))
      .filter((it) => it.label && !seen.has(it.label) && seen.add(it.label)) : [];
  }
  const tidy = (items) => items.filter(Boolean).filter((it, i, all) => it !== 'divider' || (i > 0 && i < all.length - 1 && all[i - 1] !== 'divider'));

  const MENUS = [];
  const contextMenu = (scope, selector, itemsFor) => { MENUS.push({ scope, selector, itemsFor }); };
  const pickedIn = (t) => { const s = getSelection(); return !!String(s).trim() && s.containsNode(t, true); };
  addEventListener('contextmenu', (e) => {
    const t = e.target instanceof Element ? e.target : null;
    if (!t || pickedIn(t) || t.closest('input, textarea, [contenteditable="true"], .monaco-editor, .xterm')) return;
    for (let el = t; el; el = el.parentElement) {
      for (const m of MENUS) {
        if (!el.matches(m.selector) || !m.scope.contains(el)) continue;
        const items = tidy(m.itemsFor(el, e) || []);
        if (!items.some((it) => it !== 'divider')) continue;
        e.preventDefault();
        e.stopPropagation();
        menu({ label: 'Actions', items }).open(el, atPointer(e));
        return;
      }
    }
  }, true);
  addEventListener('keydown', (e) => {
    if (e.key !== 'ContextMenu' && !(e.key === 'F10' && e.shiftKey)) return;
    const s = getSelection(), picked = !!String(s).trim() && s.rangeCount, at = document.activeElement;
    const target = at && at !== document.body ? at : picked ? s.getRangeAt(0).startContainer.parentElement : null;
    if (!target || target.closest('.monaco-editor, .xterm')) return;
    e.preventDefault();
    const r = (picked && !target.matches('input, textarea') ? s.getRangeAt(0) : target).getBoundingClientRect();
    target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 8, clientY: r.bottom + 4 }));
  }, true);

  const DIALOG_BOX = 'relative box-border flex flex-col gap-4 rounded-extra-large bg-surface-container-high font-sans shadow-level-3';
  const DIALOG_PANEL = `${DIALOG_BOX} w-full min-w-70 max-w-md p-6`, DIALOG_FIT = `${DIALOG_BOX} min-w-70 max-w-full p-4`;
  const dialogHeader = ({ icon: name, headline }) => h('div', { class: 'flex items-start gap-3' },
    name && icon(name, { size: 24, cls: 'mt-0.5 shrink-0 text-primary' }),
    headline && h('h2', { class: 'm-0 text-headline-small font-semibold text-on-surface', text: headline }));
  function dialog({ icon: name, headline, label = headline, body, actions = [], fit = false, onClose } = {}) {
    const panel = h('div', { class: `${fit ? DIALOG_FIT : DIALOG_PANEL} outline-none`, tabindex: '-1' },
      (name || headline) && dialogHeader({ icon: name, headline }),
      body && h('div', { class: 'whitespace-pre-line text-body-medium text-on-surface-variant', text: body }),
      actions.length > 0 && h('div', { class: 'mt-2 flex justify-end gap-2' }, ...actions));
    const scrim = h('div', { class: 'absolute inset-0 bg-scrim/60' });
    const el = h('dialog', { 'aria-label': label, class: 'm-0 box-border h-full max-h-none w-full max-w-none border-0 bg-transparent p-0 backdrop:bg-transparent' },
      h('div', { class: 'relative flex size-full items-center justify-center p-6' }, scrim, panel));
    el.panel = panel;
    el.openDialog = () => {
      if (!el.isConnected) document.body.append(el);
      wearArea(el);
      el.showModal();
      panel.focus();
      animate(scrim, { opacity: [0, 1] }, 'effects-default');
      animate(panel, { transform: ['translateY(-12px) scale(0.85)', 'translateY(0px) scale(1)'], opacity: [0, 1] }, 'spatial-default', { opacity: 'effects-default' });
    };
    el.closeDialog = () => {
      animate(scrim, { opacity: 0 }, 'effects-fast');
      animate(panel, { transform: 'scale(0.95)', opacity: 0 }, 'effects-fast').then(() => { el.close(); onClose?.(); });
    };
    el.addEventListener('cancel', (e) => { e.preventDefault(); el.closeDialog(); });
    scrim.addEventListener('click', () => el.closeDialog());
    return el;
  }

  const divider = ({ vertical = false, inset = false } = {}) => h('div', { role: 'separator', 'aria-orientation': vertical ? 'vertical' : null,
    class: vertical ? 'w-px shrink-0 self-stretch bg-outline-variant' : `h-px shrink-0 bg-outline-variant ${inset ? 'ml-4' : ''}` });

  const AVATAR_SIZE = { 24: 'size-6 text-label-small-emphasized', 32: 'size-8 text-label-medium-emphasized', 40: 'size-10 text-label-large-emphasized' };
  function avatar({ initials = '', agent = false, shape: name = agent ? 'circle' : 'cookie9', size = 32, label, onClick } = {}) {
    const look = `relative inline-flex shrink-0 items-center justify-center font-sans ${AVATAR_SIZE[size]} ${agent ? 'text-primary-container' : 'text-green'}`;
    const kids = [shape(name), h('span', { class: `relative ${agent ? 'text-on-primary-container' : 'text-on-green'}`, text: initials })];
    if (!onClick) return h('span', { role: 'img', 'aria-label': label || initials, class: look }, kids);
    return root.M3.tooltip(h('button', { type: 'button', 'aria-label': label || initials, onclick: onClick,
      class: `state-layer m-0 cursor-pointer rounded-full border-0 bg-transparent p-0 ${look}` }, kids), label || initials, { side: 'right' });
  }

  const LEVEL = ['bg-level-0', 'bg-level-1 shadow-level-1', 'bg-level-2 shadow-level-2', 'bg-level-3 shadow-level-3', 'bg-level-4 shadow-level-4', 'bg-level-5 shadow-level-5'];
  const SHADOW_DP = [0, 1, 3, 6, 8, 12];
  const elevation = ({ level = 0 } = {}) => h('div', { class: `box-border flex size-24 flex-col items-center justify-center gap-0.5 rounded-medium font-sans ${LEVEL[level]}` },
    h('span', { class: 'text-title-small-emphasized text-on-surface', text: `Level ${level}` }), h('span', { class: 'text-label-small text-on-surface-variant', text: `${SHADOW_DP[level]} dp` }));

  function choose({ icon: name, headline, body, choices = [] } = {}) {
    return new Promise((resolve) => {
      let answer = null;
      const buttons = choices.map(({ label, value, variant }) => root.M3.button({ label, variant, onClick: () => { answer = value; d.closeDialog(); } }));
      const d = dialog({ icon: name, headline, body, actions: buttons, onClose: () => { d.remove(); resolve(answer); } });
      const main = buttons[choices.findIndex((c) => !c.variant || c.variant === 'filled')];
      d.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.target.closest('button')) { e.preventDefault(); main?.click(); } });
      d.openDialog();
    });
  }
  Object.assign(root.M3, { SHAPES, shape, header, progressCircle, wavyProgress, linearProgress, waveWhile, loadingIndicator, movingIcon, openRow, loadingBlock, loadingOver, busyWhile, brandTitle, card, statTile, foldCard, segmentedList, floatingCard, popover, menu, searchOver, SHOWN_WITHOUT_SEARCH, atPointer, contextMenu, actionsOf, dialog, choose, dialogHeader, DIALOG_PANEL, divider, avatar, elevation });
})(window);
