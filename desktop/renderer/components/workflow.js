(function (root) {
  const { h, icon, onArrows, morphCorners, tooltip, button, iconButton, statusBadge, countBadge, card, animate } = root.M3;

  const count = (n, word) => `${n} ${n === 1 ? word : `${word}s`}`;

  function cutPath(path, cls = '') {
    const p = path.replace(/\/+$/, ''), cut = p.lastIndexOf('/') + 1;
    return h('span', { 'data-path': '', class: `flex min-w-0 whitespace-nowrap ${cls}` },
      h('span', { class: 'truncate', text: p.slice(0, cut) }), h('span', { class: 'max-w-full shrink-0 truncate', text: p.slice(cut) }));
  }
  function pathLine(path) {
    return tooltip(cutPath(path, 'text-body-large text-on-surface'), path);
  }

  function taskCard({ title, path, step, at, waiting = false, running = false, done = false, archived = false, current = false, links = [], onClick } = {}) {
    const el = card({ variant: 'filled-high', selected: current, onClick, children: [
      h('div', { class: 'flex items-center gap-1.5' }, h('span', { class: 'line-clamp-2 min-w-0 flex-1 text-pretty text-body-medium text-on-surface', text: title }),
        waiting && h('span', { role: 'img', 'aria-label': 'Waiting for you', title: 'Waiting for you', 'data-waiting': '', class: 'flex text-warn-icon' }, icon('front_hand', { size: 18 })),
        running && !waiting && h('span', { role: 'img', 'aria-label': 'Working', title: 'Working', class: 'flex text-primary' }, icon(runningGlyph(''), { size: 18 })),
        done && !waiting && !running && h('span', { role: 'img', 'aria-label': 'Done', title: 'Done', 'data-done': '', class: 'flex text-success-icon' }, icon('check', { size: 18 })),
        at && h('span', { class: 'shrink-0 text-label-small text-on-surface-variant', text: ago(at) })),
      path && pathLine(path),
      step && h('span', { 'data-step': '', class: 'mt-1 truncate text-label-medium text-on-surface-variant', text: step }),
      archived && h('span', { class: 'mt-1 self-start' }, statusBadge({ role: 'neutral', label: 'Archived', icon: null, small: true })),
      links.length > 0 && h('div', { class: 'mt-1 flex flex-wrap gap-1' }, links),
    ] });
    if (running && !waiting) {
      el.classList.add('relative', 'overflow-hidden');
      el.append(root.M3.wavyProgress({ label: 'Working', cls: 'pointer-events-none absolute inset-x-0 bottom-0 text-primary' }));
    }
    return el;
  }

  function stateMark({ state } = {}) {
    if (state === 'working') return h('span', { role: 'status', 'aria-label': 'Working', title: 'Working', 'data-mark': state, class: 'm3-turn relative block size-3 shrink-0 text-primary' }, root.M3.shape('cookie9'));
    if (state === 'waiting') return h('span', { role: 'status', 'aria-label': 'Waits for you', title: 'Waits for you', 'data-mark': state, class: 'relative block size-3.5 shrink-0 text-tertiary' }, root.M3.shape('sunny'));
    return null;
  }

  function boardColumn({ title, icon: glyph, cards = [] } = {}) {
    return h('section', { 'aria-label': title, class: 'box-border flex min-w-48 flex-1 flex-col gap-2 overflow-y-auto rounded-large bg-surface-container p-2 font-sans' },
      h('div', { class: 'flex min-h-8 items-center gap-2 py-1 pl-2 pr-1' }, glyph && icon(glyph, { size: 18, cls: 'text-on-surface-variant' }),
        h('h3', { class: 'm-0 min-w-0 flex-1 text-pretty text-title-small-emphasized text-on-surface', text: title }),
        countBadge({ count: cards.length, role: 'neutral', label: count(cards.length, 'task') })),
      ...cards);
  }

  const BAR_LOOK = {
    plain: 'bg-transparent text-on-surface-variant',
    link: 'bg-info-container text-on-info-container',
    errors: 'bg-fail-container text-label-small-emphasized text-on-fail-container',
  };
  const barItem = (name, label, kids, look, onClick) => h('button', { type: 'button', 'aria-label': label, 'data-item': name, onclick: () => onClick?.(name),
    class: `state-layer m-0 inline-flex h-5 max-w-md shrink-0 cursor-pointer select-none items-center gap-1 rounded-full border-0 px-2 font-sans text-label-small ${BAR_LOOK[look]}` },
  [kids].flat().map((k) => (typeof k === 'string' ? h('span', { class: 'min-w-0 truncate', title: k, text: k }) : k)));

  const pullState = (p) => (p.state ? p.state[0].toUpperCase() + p.state.slice(1) : '');
  const pullWords = (p) => [`#${p.number} ${p.title || ''}`.trim(), pullState(p)].filter(Boolean).join(' · ');

  function statusBar({ folder, folderPath = folder, branch, more = 0, pulls = [], terminal, session, week, errors, onClick } = {}) {
    const limits = [session != null && `Session ${session}%`, week != null && `Week ${week}%`].filter(Boolean).join(' | ');
    const item = (name, label, kids, look = 'plain') => barItem(name, label, kids, look, onClick);
    const [pull] = pulls;
    return h('footer', { class: 'flex h-6 items-center gap-1 bg-surface-container px-2' },
      folder && tooltip(item('folder', `Folder: ${folderPath}. Change folder`, [icon('folder_open', { size: 14 }), cutPath(folder)]), folderPath),
      [branch || []].flat().map((b, i) => item(i ? `branch-${i}` : 'branch', `Branch: ${b}`, [icon('fork_right', { size: 14 }), h('span', { class: 'max-w-48 truncate', title: b, text: b })])),
      more > 0 && item('branches', `${more} branches: show them`, [icon('fork_right', { size: 14 }), `${more} branches`]),
      pulls.length === 1 && item('pulls', `Pull request ${pullWords(pull)}: open it`, [icon('merge', { size: 14 }), [`#${pull.number}`, pullState(pull)].filter(Boolean).join(' ')], 'link'),
      pulls.length > 1 && item('pulls', `${pulls.length} pull requests: show them`, [icon('merge', { size: 14 }), `${pulls.length} pull requests`], 'link'),
      terminal && tooltip(item('terminal', terminal, [icon('terminal', { size: 14 }), 'Terminal']), terminal),
      h('span', { class: 'flex-1' }),
      limits && item('limits', `Limits used: ${limits}`, limits),
      errors > 0 && item('errors', count(errors, 'error'), [icon('cancel', { size: 14, filled: true, cls: 'text-fail-icon' }), count(errors, 'error')], 'errors'));
  }

  const SEARCH_TOGGLES = [['matchCase', 'match_case', 'Match case (Alt+C)', 'c'], ['wholeWord', 'match_word', 'Whole word (Alt+W)', 'w'], ['regex', 'regular_expression', 'Regular expression (Alt+R)', 'r']];
  function searchField({ placeholder = 'Search', label = placeholder, value = '', icon: name = 'search', mono: code = false, large = false, end, toggles = false, matchCase = false, wholeWord = false, regex = false, onChange } = {}) {
    const input = h('input', { type: 'text', placeholder, 'aria-label': label, spellcheck: 'false', autocomplete: 'off',
      class: `m-0 min-w-0 flex-1 border-0 bg-transparent p-0 text-on-surface outline-none placeholder:font-sans placeholder:text-body-medium placeholder:text-on-surface-variant ${code ? 'font-mono text-code' : 'font-sans text-body-medium'}` });
    input.value = value;
    const options = { matchCase, wholeWord, regex };
    const clear = iconButton({ icon: 'close', label: 'Clear', variant: 'quiet', size: 20, onClick: () => { input.value = ''; input.focus(); input.dispatchEvent(new Event('input', { bubbles: true })); } });
    clear.hidden = !value;
    const report = () => onChange?.({ text: input.value, ...options });
    const keys = toggles ? SEARCH_TOGGLES.map(([key, glyph, words, letter]) => {
      const b = iconButton({ icon: glyph, label: words, variant: 'quiet', size: 20, toggle: true, selected: options[key], onClick: () => { options[key] = !options[key]; report(); } });
      b.dataset.key = letter;
      return b;
    }) : [];
    input.addEventListener('input', () => { clear.hidden = !input.value; report(); });
    const el = h('div', { role: name === 'search' ? 'search' : null, class: `flex min-w-0 shrink-0 items-center rounded-full bg-surface-container-high font-sans ${large ? 'h-10 gap-1.5 pl-3 pr-1 outline-primary focus-within:outline-2' : 'h-8 gap-0.5 pl-1.5 pr-1'}` },
      icon(name, { size: large ? 18 : 16, cls: 'shrink-0 text-on-surface-variant' }), input, h('span', { class: 'flex shrink-0 items-center' }, clear, ...keys, end));
    el.addEventListener('keydown', (e) => { const b = e.altKey && keys.find((k) => k.dataset.key === e.key.toLowerCase()); if (b) { e.preventDefault(); b.click(); } });
    el.input = input;
    return el;
  }

  const mono = (text, cls = '') => h('span', { class: `font-mono text-code ${cls}`, text });

  const languageChip = (language) => statusBadge({ role: 'neutral', label: language, icon: null, small: true });

  function ruleRow({ rule, language, maps } = {}) {
    return h('div', { class: 'flex h-10 items-center gap-4 border-b border-outline-variant px-3 font-sans text-body-medium text-on-surface' },
      tooltip(h('span', { class: 'min-w-0 flex-1 truncate', text: rule }), rule),
      h('span', { class: 'w-32 shrink-0' }, languageChip(language)),
      h('span', { class: 'w-56 shrink-0 truncate' }, mono(maps)));
  }

  function ruleProposalCard({ rule, scope, language, maps, onApprove, onReject } = {}) {
    const dot = () => h('span', { 'aria-hidden': 'true', class: 'text-on-surface-variant', text: '·' });
    return card({ variant: 'elevated', children: [h('div', { class: 'flex flex-col gap-3' },
      h('h3', { class: 'm-0 text-label-large-emphasized text-primary', text: 'New rule from chat' }),
      h('div', { class: 'flex flex-wrap items-center gap-2 text-body-medium text-on-surface' }, rule, scope && dot(), scope && languageChip(scope), dot(), languageChip(language),
        h('span', { class: 'min-w-0 break-words' }, h('span', { 'aria-hidden': 'true', class: 'mr-2 text-on-surface-variant', text: '·' }), mono(maps))),
      h('div', { class: 'flex gap-2' },
        button({ label: 'Approve', onClick: () => onApprove?.() }),
        button({ label: 'Reject', variant: 'quiet', onClick: () => onReject?.() })))] });
  }

  function pickOne(el, buttons, selected, onChange) {
    const set = (b) => {
      for (const x of buttons) {
        x.setAttribute('role', 'radio');
        x.setAttribute('aria-checked', String(x === b));
        x.tabIndex = x === b ? 0 : -1;
      }
    };
    const choose = (b) => { morphCorners(buttons, () => set(b)); onChange(b.dataset.id); };
    for (const b of buttons) b.addEventListener('click', () => choose(b));
    set(buttons.find((b) => b.dataset.id === selected));
    onArrows(el, buttons, choose);
    return el;
  }

  function connectedGroup({ options, selected, label, onChange }) {
    const buttons = options.map((o) => {
      const b = button({ label: o.label, variant: 'tonal', size: 32 });
      b.dataset.id = o.id;
      b.classList.add('group');
      b.prepend(icon('check', { size: 18, cls: 'hidden group-aria-checked:inline-block' }));
      return b;
    });
    return pickOne(h('div', { role: 'radiogroup', 'aria-label': label, class: 'button-group halves inline-flex self-start gap-0.5' }, buttons), buttons, selected, onChange);
  }

  function commentShell({ author, icon: glyph, badge, line, text }, actions) {
    return h('article', { 'aria-label': `Comment by ${author}`,
      class: 'box-border flex flex-col gap-2 rounded-large border border-outline-variant bg-surface-container-low p-3 font-sans' },
    h('div', { class: 'flex items-center gap-2' },
      h('span', { class: 'inline-flex h-6 items-center gap-1 rounded-full bg-surface-container-highest px-2 text-label-medium text-on-surface' }, icon(glyph, { size: 14, cls: 'text-primary' }), author),
      badge,
      line != null && h('span', { class: 'ml-auto font-mono text-label-small text-on-surface-variant', text: `line ${line}` })),
    h('p', { class: 'm-0 text-body-medium text-on-surface', text }), actions);
  }

  function infoComment({ author = 'Reviewer', icon: glyph = 'info', text = '', line, onDelete } = {}) {
    return commentShell({ author, icon: glyph, line, text, badge: statusBadge({ role: 'info', label: 'Info', icon: null, small: true }) },
      h('div', {}, button({ label: 'Delete', icon: 'delete', variant: 'quiet', onClick: () => onDelete?.() })));
  }

  function dockCard({ kind, title, meta, body, actions = [], folded = false, onFold } = {}) {
    const bd = h('div', { class: 'mt-1.5 text-body-medium text-on-surface', hidden: folded }, body);
    const fold = iconButton({ icon: 'expand_more', label: folded ? 'Unfold' : 'Fold', onClick: () => setFolded(!bd.hidden) });
    const turn = (on) => animate(fold.firstChild, { transform: on ? 'rotate(180deg)' : 'rotate(0deg)' }, 'standard-spatial-fast');
    const setFolded = (on) => { bd.hidden = on; fold.setAttribute('aria-expanded', String(!on)); fold.set({ label: on ? 'Unfold' : 'Fold' }); turn(on); onFold?.(on); };
    fold.setAttribute('aria-expanded', String(!folded));
    if (folded) fold.firstChild.style.transform = 'rotate(180deg)';
    const el = h('section', { 'aria-label': `${kind}: ${typeof title === 'string' ? title : ''}`, 'data-dock-card': '', class: 'box-border flex flex-col rounded-extra-large bg-surface-container p-4 font-sans' },
      h('div', { class: 'flex min-w-0 items-center gap-2' },
        kind && h('span', { class: 'shrink-0 rounded-small bg-primary-container px-2 text-label-small-emphasized text-on-primary-container', text: kind }),
        h('h3', { class: 'm-0 min-w-0 truncate text-title-small-emphasized text-on-surface' }, title),
        h('span', { class: 'ml-auto flex shrink-0 items-center gap-2 text-label-medium text-on-surface-variant' }, meta, fold)),
      bd, actions.length > 0 && h('div', { class: 'mt-2.5 flex items-center gap-2' }, actions));
    el.setFolded = setFolded;
    return el;
  }

  const runningGlyph = (words) => (/waiting for (the )?(user|you)/i.test(words || '') ? 'hourglass_top' : 'clock_loader_40');

  const ago = (at) => {
    const m = Math.round((Date.now() - at) / 60000);
    if (m < 1) return 'now';
    if (m < 60) return `${m}m`;
    if (m < 1440) return `${Math.round(m / 60)}h`;
    return m < 2880 ? 'Yesterday' : new Date(at).toLocaleDateString([], { day: 'numeric', month: 'short' });
  };

  function noticeCard({ icon: glyph = 'notifications', title, text, at, buttons = [], onButton, onClick, onClose, closeLabel = 'Dismiss', count = 1, expanded, onExpand, full, shape = 'rounded-large' }) {
    const close = onClose && iconButton({ icon: 'close', label: closeLabel, onClick: () => onClose() });
    if (close) close.classList.add('opacity-0', 'group-hover/card:opacity-100', 'group-focus-within/card:opacity-100');
    const corner = (count > 1 || close) && h('span', { class: 'absolute right-2 top-2 flex items-center gap-0.5' },
      count > 1 && countBadge({ count, role: 'secondary', label: `${count} notifications` }),
      count > 1 && onExpand && iconButton({ icon: expanded ? 'expand_less' : 'expand_more', label: expanded ? 'Fold them' : 'Show each of them', onClick: () => onExpand() }), close);
    return h('div', { class: `group/card relative flex gap-3 bg-surface-container-high px-4 py-3 font-sans ${shape}` },
      h('span', { class: 'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-primary text-on-primary' }, icon(glyph, { size: 14 })),
      h('div', { class: 'flex min-w-0 flex-1 flex-col gap-0.5' },
        h('button', { type: 'button', onclick: onClick, class: 'm-0 flex min-w-0 cursor-pointer flex-col gap-0.5 border-0 bg-transparent p-0 pr-16 text-left font-sans' },
          h('span', { class: 'flex min-w-0 items-center gap-1' }, h('span', { class: 'min-w-0 truncate text-label-large text-on-surface', text: title }),
            at && h('span', { class: 'shrink-0 text-label-small text-on-surface-variant', title: new Date(at).toLocaleString(), text: `· ${ago(at)}` })),
          text && h('span', { class: `text-body-medium text-on-surface-variant ${full ? 'line-clamp-6' : 'line-clamp-2'}`, text })),
        buttons.length > 0 && h('div', { class: '-ml-3 flex gap-1 pt-1' }, buttons.slice(0, 2).map((label, i) => button({ label, variant: 'text', size: 28, onClick: () => onButton?.(i) })))),
      corner);
  }

  const GROUP_SHOWN = 5;
  const shapeAt = (i, n) => (n === 1 ? 'rounded-large' : i === 0 ? 'rounded-t-large rounded-b-extra-small' : i === n - 1 ? 'rounded-b-large rounded-t-extra-small' : 'rounded-extra-small');

  function noticeList({ items = [], onClear } = {}) {
    const open = new Set(), all = new Set();
    const body = h('div', { class: 'flex min-h-0 flex-col gap-2 overflow-y-auto', tabindex: '-1' }), wraps = new Map();
    const repaint = (key) => { paint(); (wraps.get(key)?.querySelector('[aria-label="Fold them"], [aria-label="Show each of them"]') || body).focus({ preventScroll: true }); };
    const groupEl = ([key, list]) => {
      const opened = open.has(key), shown = opened ? list.slice(0, all.has(key) ? list.length : GROUP_SHOWN) : list.slice(0, 1);
      const cards = shown.map((it, i) => noticeCard({ ...it, full: opened, shape: shapeAt(i, shown.length),
        ...(i === 0 && { count: list.length, expanded: opened, onExpand: () => { if (opened) open.delete(key); else open.add(key); repaint(key); } }),
        ...(i === 0 && !opened && list.length > 1 && { closeLabel: `Dismiss these ${list.length}`, onClose: () => list.forEach((x) => x.onClose?.()) }) }));
      const rest = opened && list.length > shown.length && button({ label: `Show all ${list.length}`, variant: 'text', size: 28, onClick: () => { all.add(key); repaint(key); } });
      wraps.set(key, h('div', { class: 'flex flex-col gap-0.5' }, cards, rest));
      return wraps.get(key);
    };
    const groups = () => [...items.reduce((m, it) => m.set(it.source || it.title, [...(m.get(it.source || it.title) || []), it]), new Map())];
    const empty = h('div', { class: 'empty', text: 'No notifications' });
    empty.style.setProperty('--empty-icon', '"notifications_off"');
    const paint = () => body.replaceChildren(...(items.length ? groups().map(groupEl) : [empty]));
    paint();
    const clear = items.length > 0 && onClear && button({ label: 'Clear all', variant: 'tonal', size: 32, onClick: () => onClear() });
    if (clear) clear.classList.add('self-center');
    return h('div', { role: 'region', 'aria-label': 'Notifications', style: { maxHeight: '70vh' }, class: 'box-border flex w-90 flex-col gap-2 rounded-extra-large bg-surface-container p-2 font-sans shadow-level-3' },
      h('div', { class: 'flex min-h-10 items-center pl-3' }, h('h3', { class: 'm-0 flex-1 text-title-small text-on-surface', text: 'Notifications' })),
      body, clear);
  }

  Object.assign(root.M3, { taskCard, stateMark, boardColumn, statusBar, pullWords, barItem, searchField, ruleRow, ruleProposalCard, infoComment, connectedGroup, dockCard, noticeCard, noticeList, runningGlyph });
})(window);
