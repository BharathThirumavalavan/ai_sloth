// The chat page's parts: message bubble, approval tick, link chip (and linkify, which finds them in a line), inline
// table, chat input, status badge and count badge. M3 has no chat bubble or table component, so these are built from
// its roles, corner scale and type: bubbles take the large-increased corner with one extra-small corner on the
// sender's side; the table is an M3 list surface.
(function (root) {
  const { h, icon, tooltip, button, iconButton } = root.M3;

  // messageBubble({ from: 'user'|'agent', content: string | [strings and elements], time })
  // One message: the user's on the right in primary-container, an agent's on the left in surface-container-high.
  // No name; a tiny dim time under it. `content` is a string or a list of strings and elements (link chips, tables).
  function messageBubble({ from = 'agent', content = '', time } = {}) {
    const user = from === 'user';
    return h('div', { 'data-from': from, class: `flex max-w-4/5 flex-col gap-0.5 font-sans ${user ? 'self-end items-end' : 'self-start items-start'}` },
      h('div', { class: `whitespace-pre-wrap break-words rounded-t-large-increased px-3 py-2 text-body-medium ${user
        ? 'rounded-bl-large-increased rounded-br-extra-small bg-primary-container text-on-primary-container'
        : 'rounded-bl-extra-small rounded-br-large-increased bg-surface-container-high text-on-surface'}` }, content),
      time && h('time', { class: 'px-1 text-label-small text-on-surface-variant/60', text: time }));
  }

  // chatThread([bubbles]); el.add(bubble, enter)
  // The messages of one chat: 8px between lines from the same side, 16px where the side changes. `add` appends one
  // (with enter, the line rises in as it arrives).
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

  // approvalTick({ label })
  // A small green tick in a circle: something the user approved; the tooltip says what.
  function approvalTick({ label = 'Approved' } = {}) {
    return tooltip(h('span', { role: 'img', 'aria-label': label, tabindex: '0',
      class: 'inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-success-container text-success-icon outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-secondary' },
    icon('check', { size: 12, cls: 'font-bold' })), label);
  }

  // linkChip({ kind: 'path'|'comment'|'note'|'doc', ref, onClick({ kind, ref }) })
  // A link to something the chat names: path:line (a file), comment:id, note:id, doc:slug. An M3 assist chip, 20px here (11px code, 12px words).
  const LINK = {
    path: { icon: 'description', mono: true },
    comment: { icon: 'chat_bubble' },
    note: { icon: 'sticky_note_2' },
    doc: { icon: 'article' },
  };
  function linkChip({ kind, ref, onClick } = {}) {
    const k = LINK[kind];
    const shown = kind === 'path' ? ref.split('/').pop() : ref;
    return h('button', { type: 'button', title: kind === 'path' ? ref : `${kind}:${ref}`, 'data-kind': kind, onclick: onClick && (() => onClick({ kind, ref })),
      class: `state-layer mx-0.5 my-0 inline-flex h-5 max-w-full cursor-pointer select-none items-center gap-1 rounded-small border border-outline-variant bg-transparent px-1.5 align-middle text-on-surface transition duration-150 ease-effects-fast ${k.mono ? 'font-mono text-label-small font-normal' : 'font-sans text-label-medium'}` },
    icon(k.icon, { size: 12, cls: 'text-primary' }), h('span', { class: 'truncate', text: shown }));
  }

  // linkify(text, onClick) -> [strings and link chips]
  // A line of chat text with its references made into link chips. path:line needs a file name with an extension.
  const REF = /\b(comment|note|doc):([\w-]+(?:\.[\w-]+)*)|((?:[\w.-]+\/)*[\w-][\w.-]*\.\w+:\d+)/g;
  function linkify(text, onClick) {
    const out = [];
    let at = 0;
    for (const m of text.matchAll(REF)) {
      if (m.index > at) out.push(text.slice(at, m.index));
      out.push(m[1] ? linkChip({ kind: m[1], ref: m[2], onClick }) : linkChip({ kind: 'path', ref: m[3], onClick }));
      at = m.index + m[0].length;
    }
    if (at < text.length) out.push(text.slice(at));
    return out;
  }

  // inlineTable({ columns: [strings], rows: [[cells: string or element]] })
  // A small table inside a message: 28px rows, a quiet header, hairlines between rows, on surface-container-low.
  function inlineTable({ columns = [], rows = [] } = {}) {
    return h('div', { class: 'my-1 max-w-full overflow-x-auto rounded-medium bg-surface-container-low font-sans' },
      h('table', { class: 'w-full border-collapse text-left' },
        h('thead', {}, h('tr', {}, columns.map((c) => h('th', { scope: 'col', class: 'h-7 whitespace-nowrap px-3 text-label-medium-emphasized text-on-surface-variant', text: c })))),
        h('tbody', {}, rows.map((r) => h('tr', { class: 'border-t border-outline-variant' },
          r.map((cell) => h('td', { class: 'h-7 px-3 text-body-medium text-on-surface' }, cell)))))));
  }

  // replyPill({ onReply(text) }); el.watch(area)
  // A Reply pill that floats over text selected inside `area`; a click hands the selected text to onReply.
  function replyPill({ onReply } = {}) {
    const el = button({ label: 'Reply', icon: 'reply', variant: 'elevated' });
    let text = '';
    el.addEventListener('mousedown', (e) => e.preventDefault());  // a click on the pill must not clear the selection
    el.addEventListener('click', () => { onReply?.(text); getSelection().removeAllRanges(); el.remove(); });
    el.watch = (area) => {
      const show = () => {
        const sel = getSelection();
        text = sel.toString().trim();
        if (!text || !area.contains(sel.anchorNode)) { el.remove(); return; }
        const r = sel.getRangeAt(0).getBoundingClientRect();
        const arriving = !el.isConnected;
        el.classList.add('fixed', 'z-40');
        document.body.append(el);
        el.style.left = `${r.left + r.width / 2 - el.offsetWidth / 2}px`;
        el.style.top = `${r.top - el.offsetHeight - 8}px`;
        if (arriving) root.M3.enter(el);
      };
      area.addEventListener('pointerup', show);
      area.addEventListener('keyup', show);
      document.addEventListener('selectionchange', () => { if (getSelection().isCollapsed) el.remove(); });
      return el;
    };
    return el;
  }

  // quoteStrip({ text, onClear }): the quoted text at the top of the chat input, with a button that clears it.
  function quoteStrip({ text = '', onClear } = {}) {
    return h('div', { class: 'flex min-w-0 items-center gap-2 rounded-large bg-surface-container-highest py-0.5 pl-3 pr-0.5 font-sans text-body-medium text-on-surface-variant' },
      icon('reply', { size: 18 }), h('span', { class: 'min-w-0 flex-1 truncate', text: `“${text}”` }),
      iconButton({ icon: 'close', label: 'Clear the quote', onClick: () => onClear?.() }));
  }

  // chatInput({ placeholder, quote, onSend(text, quote) }); el.input is the textarea; el.setQuote(text or null)
  // A field that grows with its text and a send button, disabled while empty. Enter sends, Shift+Enter adds a line.
  function chatInput({ placeholder = 'Message', quote = null, onSend } = {}) {
    const box = h('textarea', { rows: '1', placeholder, 'aria-label': placeholder,
      class: 'field-sizing-content m-0 max-h-40 min-w-0 flex-1 resize-none border-0 bg-transparent px-0 py-1.5 font-sans text-body-medium text-on-surface outline-none placeholder:text-on-surface-variant' });
    const send = iconButton({ icon: 'arrow_upward', label: 'Send', variant: 'filled', size: 32, disabled: true });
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

  // statusBadge({ role: 'neutral'|'fail'|'warn'|'success'|'info', label, icon (null for none), small })
  // A status pill in one of the five status roles: neutral, fail, warn, success, info.
  const ROLE = {
    neutral: { box: 'bg-neutral-container text-on-neutral-container', icon: 'text-neutral-icon', glyph: 'pause_circle' },
    fail: { box: 'bg-fail-container text-on-fail-container', icon: 'text-fail-icon', glyph: 'error' },
    warn: { box: 'bg-warn-container text-on-warn-container', icon: 'text-warn-icon', glyph: 'warning' },
    success: { box: 'bg-success-container text-on-success-container', icon: 'text-success-icon', glyph: 'check_circle' },
    info: { box: 'bg-info-container text-on-info-container', icon: 'text-info-icon', glyph: 'info' },
  };
  function statusBadge({ role = 'neutral', label, icon: name, small = false } = {}) {
    const r = ROLE[role];
    return h('span', { 'data-role': role, class: `inline-flex shrink-0 items-center rounded-full font-sans ${r.box} ${small ? 'h-4.5 gap-1 px-2 text-label-small' : 'h-6 gap-1 px-2.5 text-label-medium-emphasized'}` },
      name !== null && icon(name || r.glyph, { size: small ? 12 : 14, filled: true, cls: r.icon }), label);
  }

  // countBadge({ count (none: a dot), role: 'fail'|'error'|'info'|'neutral', label })
  // M3's badge: a 16px pill with a count (999+ past 999), or a 6px dot with no count. Fail role by default
  // (DESIGN.md's Problems count); 'error' is M3's own error colours.
  const COUNT = { fail: 'bg-fail-container text-on-fail-container', error: 'bg-error text-on-error', info: 'bg-info-container text-on-info-container', neutral: 'bg-neutral-container text-on-neutral-container' };
  function countBadge({ count, role = 'fail', label } = {}) {
    if (count == null) return h('span', { role: 'status', 'aria-label': label, class: `inline-block size-1.5 shrink-0 rounded-full ${COUNT[role]}` });
    return h('span', { role: 'status', 'aria-label': label, class: `inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full px-1 font-sans text-label-small-emphasized ${COUNT[role]}`,
      text: count > 999 ? '999+' : String(count) });
  }

  Object.assign(root.M3, { messageBubble, chatThread, approvalTick, linkChip, linkify, inlineTable, replyPill, quoteStrip, chatInput, statusBadge, countBadge });
})(window);
