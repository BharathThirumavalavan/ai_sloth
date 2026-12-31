(function (root) {
  const { h, icon, STATUS_ROLES, answerFirst, tooltip, button, iconButton } = root.M3;

  function messageBubble({ from = 'agent', content = '', time, align } = {}) {
    const user = from === 'user', self = align === 'center' ? 'self-center' : user ? 'self-end' : 'self-start';
    return h('div', { 'data-from': from, class: `flex max-w-4/5 flex-col gap-0.5 font-sans ${self} ${user ? 'items-end' : 'items-start'}` },
      h('div', { class: `whitespace-pre-wrap break-words rounded-t-large-increased px-3 py-2 text-body-medium ${user
        ? 'rounded-bl-large-increased rounded-br-extra-small bg-surface-container-highest text-on-surface'
        : 'rounded-bl-extra-small rounded-br-large-increased bg-surface-container-high text-on-surface'}` }, content),
      time && h('time', { class: 'px-1 text-label-small text-on-surface-variant/60', text: time }));
  }

  function chatThread(messages = []) {
    const el = h('div', { class: 'flex flex-col gap-2' });
    el.add = (bubble, enter = false) => {
      const last = el.lastElementChild;
      if (last && last.dataset.from !== bubble.dataset.from) bubble.classList.add('mt-2');
      el.append(bubble);
      if (enter) root.M3.enter(bubble);
      return bubble;
    };
    for (const m of messages) el.add(m);
    return el;
  }

  function approvalTick({ label = 'Approved' } = {}) {
    return tooltip(h('span', { role: 'img', 'aria-label': label, tabindex: '0',
      class: 'inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-success-container text-success-icon outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary' },
    icon('check', { size: 12, cls: 'font-bold' })), label);
  }

  const LINK_ICON = { path: 'description', comment: 'chat_bubble', note: 'sticky_note_2', doc: 'article', msg: 'chat',
    decision: 'gavel', activity: 'history', progress: 'task_alt', secret: 'lock', web: 'open_in_new', message: 'chat', diff: 'difference',
    error: 'error', review: 'rate_review', terminal: 'terminal', chat: 'forum', session: 'smart_toy', user: 'person', app: 'apps', evidence: 'fact_check', lint: 'rule', settings: 'settings' };
  const LINK_TONE = { decision: 'bg-task/15 text-task', activity: 'bg-task/15 text-task', progress: 'bg-task/15 text-task',
    secret: 'bg-fail-icon/15 text-fail-icon', web: 'bg-on-surface-variant/15 text-on-surface-variant' };
  const QUIET_LINK = 'm-0 inline cursor-pointer border-0 bg-transparent p-0 align-baseline font-sans text-label-small text-on-surface-variant outline-offset-1 hover:text-on-surface focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-current';
  function webWords(ref, label, { host, commit }) {
    if (label && label !== ref) return label;
    return commit ? commit.slice(0, 7) : host;
  }
  function chipWords({ kind, ref, label }, link, site) {
    if (kind === 'path') return (label || ref).split('/').pop();
    if (kind === 'web') return webWords(ref, label, site);
    if (kind === 'secret') return ref;
    return label || root.M3.linkName?.(kind, ref)?.label || (LINK_TONE[kind] ? link : ref);
  }
  const siteOf = (ref) => ({ host: URL.canParse(ref) ? new URL(ref).host : ref, commit: /\/commits?\/([0-9a-f]{7,40})(?![\w-])/.exec(ref)?.[1] });
  function linkChip({ kind, ref, label, quiet = false, site = true } = {}) {
    const web = kind === 'web', secret = kind === 'secret', link = kind === 'path' || web ? ref : `${kind}:${ref}`;
    const { host, commit } = web ? siteOf(ref) : {}, shown = chipWords({ kind, ref, label }, link, { host, commit });
    return tooltip(h('button', { type: 'button', 'data-kind': kind, 'data-link': link, 'data-quiet': quiet ? '' : null, onclick: secret ? null : (e) => { e.stopPropagation(); answerFirst(e.currentTarget, () => root.M3.openLink?.({ kind, ref }, e)); },
      onmousedown: (e) => { if (e.ctrlKey || e.metaKey) e.preventDefault(); },
      class: quiet ? QUIET_LINK : `${secret ? 'cursor-default' : 'state-layer cursor-pointer'} mx-0.5 my-0 inline-flex h-5 max-w-full select-none items-center gap-1 rounded-small border-0 py-0 pl-1 pr-1.5 align-middle font-mono text-label-small font-medium outline-offset-1 transition duration-150 ease-effects-fast focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-current ${LINK_TONE[kind] || 'bg-primary/15 text-primary'}` },
    !quiet && icon(commit ? 'commit' : LINK_ICON[kind], { size: 14 }), h('span', { class: quiet ? null : 'truncate', text: shown }),
    web && site && shown !== host && h('span', { class: 'text-on-surface-variant', text: host })), root.M3.linkSays?.(kind, ref) || link);
  }

  const outcomeRole = (said) => (/denied|rejected|refused|failed/i.test(said || '') ? 'fail' : /changed/i.test(said || '') ? 'info' : 'success');
  function activityLine({ glyph, what, outcome, time, link, onOpen } = {}) {
    const dot = () => h('span', { class: 'text-outline', text: '·' });
    const el = h(onOpen ? 'button' : 'div', { type: onOpen ? 'button' : null, 'data-activity': '', 'data-link': link, onclick: onOpen,
      class: `group/act m-0 flex max-w-full items-center gap-2 self-start rounded-full border-0 bg-transparent py-0.5 pl-1 pr-2.5 text-left font-sans text-label-medium text-on-surface-variant aria-current:bg-task/15 ${onOpen ? 'state-layer cursor-pointer outline-offset-1 focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-primary' : ''}` },
    h('span', { class: 'flex size-6 shrink-0 items-center justify-center rounded-full bg-surface-container group-hover/act:bg-surface-container-high group-aria-current/act:text-task' }, icon(glyph, { size: 16 })),
    h('span', { class: `min-w-0 truncate text-on-surface underline-offset-3 ${onOpen ? 'group-hover/act:underline' : ''}` }, what),
    outcome && statusBadge({ role: outcomeRole(outcome), label: outcome, small: true }),
    time && [dot(), h('time', { class: 'shrink-0 text-on-surface-variant', text: time })],
    onOpen && icon('open_in_new', { size: 16, cls: 'text-task opacity-0 group-hover/act:opacity-100 group-focus-visible/act:opacity-100' }));
    return onOpen ? root.M3.pressMorph(el) : el;
  }

  function linkify(text) {
    const out = [];
    let at = 0;
    for (const m of text.matchAll(root.MD.LINK)) {
      if (m.index > at) out.push(text.slice(at, m.index));
      const [kind, ref] = m[7] ? [m[7].slice(0, m[7].indexOf(':')), m[7].slice(m[7].indexOf(':') + 1)] : [m[4] || 'doc', m[5] || m[6]];
      out.push(m[1] ? linkChip({ kind: 'path', ref: `${m[1]}:${m[2]}${m[3] ? `-${m[3]}` : ''}` }) : linkChip({ kind, ref }));
      at = m.index + m[0].length;
    }
    if (at < text.length) out.push(text.slice(at));
    return out;
  }

  const messageLink = (ref) => linkChip({ kind: 'msg', ref });

  function statusLine({ author, time, text = '' } = {}) {
    return h('div', { 'data-from': 'status', class: 'flex min-w-0 items-center gap-2 self-stretch px-1 font-sans text-body-small text-on-surface-variant' },
      icon('update', { size: 14 }),
      h('span', { class: 'shrink-0 text-label-small-emphasized', text: author }),
      h('span', { class: 'min-w-0 flex-1 truncate' }, linkify(text)),
      time && h('time', { class: 'shrink-0 text-label-small text-on-surface-variant/60', text: time }));
  }

  function inlineTable({ columns = [], rows = [], alignEnd = [] } = {}) {
    const align = (i) => (alignEnd.includes(i) ? 'text-right tabular-nums' : '');
    return h('div', { class: 'my-1 max-w-full overflow-x-auto font-sans' },
      h('table', { class: 'w-full border-collapse text-left' },
        h('thead', {}, h('tr', { class: 'bg-surface-container-highest' }, columns.map((c, i) => h('th', { scope: 'col', class: `h-8 whitespace-nowrap px-3 text-label-small-emphasized text-on-surface-variant ${align(i)}`, text: c })))),
        h('tbody', {}, rows.map((r) => h('tr', { class: 'border-t border-outline-variant' },
          r.map((cell, i) => h('td', { class: `h-7 max-w-80 break-words px-3 text-body-medium text-on-surface ${align(i)}` }, cell)))))));
  }

  function sourceRow({ items = [] } = {}) {
    return h('div', { 'data-sources': '', class: 'flex flex-wrap items-center gap-x-2 gap-y-1 pt-1 font-sans' },
      h('span', { class: 'text-label-small text-on-surface-variant', text: 'Sources' }),
      items.map((item) => h('span', { class: 'inline-flex min-w-0 items-center text-body-small text-on-surface-variant' }, item)));
  }

  const sourceLink = ({ kind, ref }) => (kind === 'path' || kind === 'web' ? ref : `${kind}:${ref}`);
  function sourceName({ kind, ref, title }) {
    if (kind === 'web') return siteOf(ref).host.replace(/^www\./, '');
    if (kind === 'path') return ref.split('/').pop();
    return title || root.M3.sourceName?.(kind, ref) || ref;
  }
  function sourcePart(source, onOpen) {
    const { kind, title, quote, more = [] } = source, name = title || (kind && sourceName(source)), address = kind && sourceLink(source);
    return h('div', { 'data-source': '', class: 'flex min-w-0 flex-col gap-1' },
      kind && h('button', { type: 'button', onclick: (e) => onOpen(source, e), text: name,
        class: 'm-0 cursor-pointer self-start rounded-extra-small border-0 bg-transparent p-0 text-left font-sans text-title-small text-primary outline-offset-2 wrap-anywhere hover:underline focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-primary' }),
      address && address !== name && h('div', { class: 'text-body-small text-on-surface-variant wrap-anywhere', text: address }),
      more.length > 0 && h('div', { class: 'text-body-medium text-on-surface wrap-anywhere' }, more),
      quote && h('div', { 'data-quote': '', class: 'mt-1 border-0 border-l-4 border-solid border-outline-variant pl-3 text-body-medium text-on-surface wrap-anywhere', text: `“${quote}”` }));
  }

  const HOVER = { open: 250, close: 250 };
  function citation({ sources = [] } = {}) {
    const name = sourceName(sources[0]), more = sources.length - 1;
    let card = null, close = null, due = 0;
    const later = (run, ms) => { clearTimeout(due); due = setTimeout(run, ms); };
    const leave = () => later(() => { if (!card?.contains(document.activeElement)) close?.(); }, HOVER.close);
    const openSource = (source, e) => { close(); root.M3.openSource?.(source, e); };
    const open = () => {
      clearTimeout(due);
      if (close || !pill.isConnected) return;
      const parts = sources.map((source) => sourcePart(source, openSource));
      card = h('div', { role: 'dialog', 'aria-label': more ? 'Sources' : 'Source', tabindex: '-1', 'data-source-card': '', onpointerenter: () => clearTimeout(due), onpointerleave: leave,
        class: 'box-border w-80 max-w-full rounded-medium bg-surface-container px-4 py-3 font-sans text-on-surface shadow-level-2 outline-none' }, more ? root.M3.pages({ pages: parts }) : parts);
      close = root.M3.popover(card, pill, { box: pill.getBoundingClientRect(), onClose: () => { close = null; } });
    };
    const pill = h('button', { type: 'button', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-label': `Source: ${name}${more ? ` and ${more} more` : ''}`,
      'data-cites': sources.filter((source) => source.kind).map(sourceLink).join(' '),
      onclick: (e) => { e.stopPropagation(); open(); card.focus(); }, onpointerenter: () => later(open, HOVER.open), onpointerleave: leave,
      onfocus: () => { if (pill.matches(':focus-visible')) open(); }, onblur: leave,
      class: 'state-layer mx-0.5 my-0 inline-flex h-5 max-w-48 cursor-pointer select-none items-center gap-1 rounded-full border-0 bg-surface-container-highest px-2 py-0 align-middle font-sans text-label-small text-on-surface-variant' },
    h('span', { class: 'truncate', text: name }), more > 0 && h('span', { class: 'shrink-0', text: `+${more}` }));
    return pill;
  }

  function quoteStrip({ text = '', onClear } = {}) {
    return h('div', { class: 'flex min-w-0 items-center gap-2 rounded-large bg-surface-container-highest py-0.5 pl-3 pr-0.5 font-sans text-body-medium text-on-surface-variant' },
      icon('reply', { size: 18 }), h('span', { class: 'min-w-0 flex-1 truncate', text: `“${text}”` }),
      iconButton({ icon: 'close', label: 'Clear the quote', onClick: () => onClear?.() }));
  }

  function replyLink({ label = 'Your message', tip = label, glyph = 'reply', onClick } = {}) {
    return tooltip(h('button', { type: 'button', onclick: () => onClick?.(),
      class: 'm-0 inline-flex min-w-0 max-w-full cursor-pointer items-center gap-1 self-start rounded-extra-small border-0 bg-transparent p-0 font-sans text-label-small text-primary outline-offset-1 hover:text-on-surface focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-primary' },
    icon(glyph, { size: 14 }), h('span', { class: 'truncate', text: label })), tip);
  }

  function chatInput({ placeholder = 'Message', quote = null, sendIcon = 'arrow_upward', onSend } = {}) {
    const box = h('textarea', { rows: '1', placeholder, 'aria-label': placeholder,
      class: 'field-sizing-content m-0 max-h-40 min-w-0 flex-1 resize-none border-0 bg-transparent px-0 py-1.5 font-sans text-body-medium text-on-surface outline-none placeholder:text-on-surface-variant' });
    const send = iconButton({ icon: sendIcon, label: 'Send', variant: 'filled', size: 32, disabled: true });
    const el = h('form', { class: 'flex flex-col gap-1 rounded-extra-large bg-surface-container-high p-1 outline-primary transition duration-150 ease-effects-fast focus-within:outline-2' },
      h('div', { class: 'flex items-end gap-2 pl-3' }, box, send));
    let strip = null;
    el.setQuote = (text) => {
      strip?.remove();
      quote = text || null;
      strip = quote && quoteStrip({ text: quote, onClear: () => el.setQuote(null) });
      if (strip) el.prepend(strip);
    };
    const sync = () => { send.disabled = !box.value.trim(); };
    box.addEventListener('input', sync);
    box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); el.requestSubmit(); } });
    el.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = box.value.trim();
      if (!text) return;
      onSend?.(text, quote);
      box.value = '';
      el.setQuote(null);
      sync();
    });
    send.type = 'submit';
    el.input = box;
    el.setQuote(quote);
    return el;
  }

  function composerBox({ label, placeholder, value = '', onInput, start = [], end = [] } = {}) {
    const input = h('textarea', { rows: '1', placeholder, 'aria-label': label, oninput: () => onInput?.(input.value),
      class: 'field-sizing-content mx-0 my-px max-h-35 min-w-0 flex-1 resize-none overflow-y-auto border-0 bg-transparent px-1 py-1 font-sans text-body-medium text-on-surface outline-none placeholder:text-on-surface-variant placeholder-shown:truncate' });
    input.value = value;
    const el = h('div', { role: 'group', 'aria-label': label, class: 'box-border flex flex-col rounded-large bg-surface-container-high p-1 pl-2 font-sans outline-primary/40 transition duration-150 ease-effects-fast focus-within:bg-surface-container-highest focus-within:outline-1' },
      h('div', { class: 'flex min-w-0 items-end gap-1' }, input, end), h('div', { class: 'flex min-w-0 items-center gap-1' }, start));
    el.input = input;
    return el;
  }

  function statusBadge({ role = 'neutral', label, icon: name, small = false } = {}) {
    const r = STATUS_ROLES[role];
    return h('span', { 'data-role': role, title: label, class: `inline-flex max-w-48 shrink-0 items-center rounded-full font-sans ${r.box} ${small ? 'h-4.5 gap-1 px-2 text-label-small' : 'h-6 gap-1 px-2.5 text-label-medium-emphasized'}` },
      name !== null && icon(name || r.glyph, { size: small ? 12 : 14, filled: true, cls: r.tint }), h('span', { class: 'truncate' }, label));
  }

  function countBadge({ count, role = 'fail', label } = {}) {
    const look = { error: 'bg-error text-on-error', secondary: 'bg-secondary-container text-on-secondary-container', attention: 'bg-attention text-on-attention', unread: 'unread-dot' }[role] || STATUS_ROLES[role].box;
    if (count == null) return h('span', { role: 'status', 'aria-label': label, class: `inline-block size-1.5 shrink-0 rounded-full ${look}` });
    return h('span', { role: 'status', 'aria-label': label, class: `inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full px-1 font-sans text-label-small ${look}`,
      text: count > 999 ? '999+' : String(count) });
  }

  function snackbar() {
    const words = h('span', { class: 'min-w-0 flex-1 truncate py-3' });
    const el = h('div', { role: 'status', class: 'pointer-events-none invisible fixed bottom-10 left-1/2 z-50 box-border flex min-h-12 w-max max-w-xl -translate-x-1/2 items-center gap-2 rounded-extra-small bg-inverse-surface pl-4 pr-2 font-sans text-body-medium text-inverse-on-surface shadow-level-3' }, words);
    let timer;
    el.hide = () => { clearTimeout(timer); el.classList.add('invisible'); words.textContent = ''; el.querySelectorAll('button').forEach((b) => b.remove()); };
    el.show = (text, { action, onAction, ms = 3000 } = {}) => {
      el.hide();
      el.classList.remove('invisible');
      words.textContent = text;
      if (action) {
        const b = button({ label: action, variant: 'text', onClick: () => { el.hide(); onAction?.(); } });
        b.classList.replace('text-primary', 'text-inverse-primary');
        b.classList.add('pointer-events-auto');
        el.append(b);
      }
      root.M3.enter(el);
      if (ms) timer = setTimeout(el.hide, ms);
    };
    return el;
  }

  function taskMark({ done = false } = {}) {
    return h('span', { role: 'img', 'aria-label': done ? 'Done' : 'Not done', class: 'task-mark mr-1 inline-flex align-text-bottom' },
      icon(done ? 'check_box' : 'check_box_outline_blank', { size: 18, filled: done, cls: done ? 'text-success-icon' : 'text-on-surface-variant' }));
  }

  function foldSection({ title, body = [], open = false, icon: glyph } = {}) {
    const name = h('span', { class: 'min-w-0 flex-1' }, title);
    if (glyph) {
      return h('details', { class: 'fold-section group rounded-large border border-solid border-outline-variant', open },
        h('summary', { class: 'state-layer flex min-h-12 cursor-pointer list-none items-center gap-3 rounded-large px-4 text-label-large-emphasized text-on-surface' },
          icon(glyph, { size: 20, cls: 'text-on-surface-variant' }), name, icon('expand_more', { size: 20, cls: 'text-on-surface-variant transition-transform group-open:rotate-180' })),
        h('div', { class: 'flex flex-col gap-2 p-2' }, body));
    }
    return h('details', { class: 'fold-section group rounded-medium bg-surface-container-low', open },
      h('summary', { class: 'state-layer flex min-h-10 cursor-pointer list-none items-center gap-2 rounded-medium px-2 text-label-large-emphasized text-on-surface' },
        icon('chevron_right', { size: 20, cls: 'text-on-surface-variant transition-transform group-open:rotate-90' }), name),
      h('div', { class: 'flex flex-col gap-2 pb-3 pl-9 pr-3' }, body));
  }

  Object.assign(root.M3, { messageBubble, chatThread, approvalTick, linkChip, LINK_ICON, activityLine, outcomeRole, linkify, messageLink, statusLine, inlineTable, sourceRow, citation, quoteStrip, replyLink, chatInput, composerBox, statusBadge, countBadge, snackbar, taskMark, foldSection });
})(window);
