// M3 has no chat bubble or table, so these are built from its colour roles, corner scale and type.
(function (root) {
  const { h, icon, STATUS_ROLES, tooltip, button, iconButton } = root.M3;

  function messageBubble({ from = 'agent', content = '', time } = {}) {
    const user = from === 'user';
    return h('div', { 'data-from': from, class: `flex max-w-4/5 flex-col gap-0.5 font-sans ${user ? 'self-end items-end' : 'self-start items-start'}` },
      h('div', { class: `whitespace-pre-wrap break-words rounded-t-large-increased px-3 py-2 text-body-medium ${user
        ? 'rounded-bl-large-increased rounded-br-extra-small bg-primary-container text-on-primary-container'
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
      class: 'inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-success-container text-success-icon outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-secondary' },
    icon('check', { size: 12, cls: 'font-bold' })), label);
  }

  const LINK_ICON = { path: 'description', comment: 'chat_bubble', note: 'sticky_note_2', doc: 'article', msg: 'chat' };
  function linkChip({ kind, ref, onClick } = {}) {
    const shown = kind === 'path' ? ref.split('/').pop() : ref;
    return h('button', { type: 'button', title: kind === 'path' ? ref : `${kind}:${ref}`, 'data-kind': kind, onclick: onClick && ((e) => onClick({ kind, ref }, e)),
      onmousedown: (e) => { if (e.ctrlKey || e.metaKey) e.preventDefault(); },  // a ctrl+click opens in the background: the keyboard stays where it was
      class: 'state-layer mx-0.5 my-0 inline-flex h-5 max-w-full cursor-pointer select-none items-center gap-1 rounded-small border border-outline-variant bg-transparent px-1.5 align-middle font-mono text-label-small font-normal text-on-surface transition duration-150 ease-effects-fast' },
    icon(LINK_ICON[kind], { size: 12, cls: 'text-primary' }), h('span', { class: 'truncate', text: shown }));
  }

  // path:line needs a file name with an extension.
  const REF = /\b(comment|note|doc|msg):([\w-]+(?:\.[\w-]+)*)|((?:[\w.-]+\/)*[\w-][\w.-]*\.\w+:\d+)/g;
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

  const messageLink = (ref, onClick) => linkChip({ kind: 'msg', ref, onClick });

  function statusLine({ author, time, text = '', onLink } = {}) {
    return h('div', { 'data-from': 'status', class: 'flex min-w-0 items-center gap-2 self-stretch px-1 font-sans text-body-small text-on-surface-variant' },
      icon('update', { size: 14 }),
      h('span', { class: 'shrink-0 text-label-small-emphasized', text: author }),
      h('span', { class: 'min-w-0 flex-1 truncate' }, linkify(text, onLink)),
      time && h('time', { class: 'shrink-0 text-label-small text-on-surface-variant/60', text: time }));
  }

  function inlineTable({ columns = [], rows = [], alignEnd = [] } = {}) {
    const align = (i) => (alignEnd.includes(i) ? 'text-right' : '');
    return h('div', { class: 'my-1 max-w-full overflow-x-auto font-sans' },
      h('table', { class: 'w-full border-collapse text-left' },
        h('thead', {}, h('tr', {}, columns.map((c, i) => h('th', { scope: 'col', class: `h-7 whitespace-nowrap px-3 text-label-medium-emphasized text-on-surface-variant ${align(i)}`, text: c })))),
        h('tbody', {}, rows.map((r) => h('tr', { class: 'border-t border-outline-variant' },
          r.map((cell, i) => h('td', { class: `h-7 px-3 text-body-medium text-on-surface ${align(i)}` }, cell)))))));
  }

  function replyPill({ onReply } = {}) {
    const pill = () => {
      const el = button({ label: 'Reply', icon: 'reply', variant: 'floating' });
      el.addEventListener('mousedown', (e) => e.preventDefault());  // a click on the pill must not clear the selection
      return el;
    };
    const el = pill();
    el.watch = (area) => {
      let close = null;
      const show = () => {
        const sel = getSelection(), text = sel.toString().trim();
        close?.();
        if (!text || !area.contains(sel.anchorNode)) return;
        const shown = pill();
        shown.addEventListener('click', () => { onReply?.(text); close(); getSelection().removeAllRanges(); });
        close = root.M3.popover(shown, area, { side: 'above', align: 'center', box: sel.getRangeAt(0).getBoundingClientRect() });
      };
      area.addEventListener('pointerup', show);
      area.addEventListener('keyup', (e) => { if (e.key !== 'Escape') show(); });
      document.addEventListener('selectionchange', () => { if (getSelection().isCollapsed) close?.(); });
      return el;
    };
    return el;
  }

  function quoteStrip({ text = '', onClear } = {}) {
    return h('div', { class: 'flex min-w-0 items-center gap-2 rounded-large bg-surface-container-highest py-0.5 pl-3 pr-0.5 font-sans text-body-medium text-on-surface-variant' },
      icon('reply', { size: 18 }), h('span', { class: 'min-w-0 flex-1 truncate', text: `“${text}”` }),
      iconButton({ icon: 'close', label: 'Clear the quote', onClick: () => onClear?.() }));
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

  function statusBadge({ role = 'neutral', label, icon: name, small = false } = {}) {
    const r = STATUS_ROLES[role];
    return h('span', { 'data-role': role, class: `inline-flex shrink-0 items-center rounded-full font-sans ${r.box} ${small ? 'h-4.5 gap-1 px-2 text-label-small' : 'h-6 gap-1 px-2.5 text-label-medium-emphasized'}` },
      name !== null && icon(name || r.glyph, { size: small ? 12 : 14, filled: true, cls: r.tint }), label);
  }

  function countBadge({ count, role = 'fail', label } = {}) {
    const look = role === 'error' ? 'bg-error text-on-error' : STATUS_ROLES[role].box;
    if (count == null) return h('span', { role: 'status', 'aria-label': label, class: `inline-block size-1.5 shrink-0 rounded-full ${look}` });
    return h('span', { role: 'status', 'aria-label': label, class: `inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full px-1 font-sans text-label-small-emphasized ${look}`,
      text: count > 999 ? '999+' : String(count) });
  }

  Object.assign(root.M3, { messageBubble, chatThread, approvalTick, linkChip, linkify, messageLink, statusLine, inlineTable, replyPill, quoteStrip, chatInput, statusBadge, countBadge });
})(window);
