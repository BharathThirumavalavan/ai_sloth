'use strict';

const REPLY = { quote: null, QUOTE_MAX: 400, closePill: null };

const quoteBlock = (text) => text.split('\n').map((l) => `> ${l}`).join('\n');
function splitQuote(text) {
  const lines = String(text || '').split('\n'), quoted = [];
  while (lines.length && /^> ?/.test(lines[0])) quoted.push(lines.shift().replace(/^> ?/, ''));
  return quoted.length && lines.length ? { quote: quoted.join('\n'), rest: lines.join('\n') } : { quote: null, rest: String(text || '') };
}
const cut = (text, n) => (text.length > n ? `${text.slice(0, n).trimEnd()}…` : text);

function paintStrip() {
  const strip = $('#reply-strip');
  strip.hidden = !REPLY.quote;
  if (!REPLY.quote) return strip.replaceChildren();
  strip.replaceChildren(M3.quoteStrip({ text: REPLY.quote.text.replace(/\s+/g, ' '), onClear: () => { REPLY.quote = null; paintStrip(); msg.focus(); } }));
}
REPLY.take = () => REPLY.quote;
REPLY.clear = () => { REPLY.quote = null; paintStrip(); };
REPLY.ask = (text, at = null) => {
  REPLY.quote = { text: String(text).trim().slice(0, REPLY.QUOTE_MAX), at };
  if (!msg.getClientRects().length) go('chat');
  paintStrip();
  getSelection().removeAllRanges();
  requestAnimationFrame(() => requestAnimationFrame(() => { msg.focus(); msg.scrollIntoView({ block: 'nearest' }); }));
};

const TEXT_HOSTS = '#chat .item.note, #chat .item.you, #chat .item.said, .file-body, #pad-body .pad-text, .view-taskdoc .fv-md';
const READ_ROOTS = '#items, .fv-md, .file-body, #pad-body, [data-task-area], .cm-card, .rv-held';
const docOf = (el) => el.closest('.fv-md') && [...G.values()].find((g) => g.fileBody?.contains(el))?.doc;
const pageAddress = (el) => (el.closest('.view-taskdoc') ? Tabs.active()?.slug && `doc:${Tabs.active().slug}` : docOf(el)?.path ? `file:${docOf(el).path}` : null);
function hidePill() { REPLY.closePill?.(); REPLY.closePill = null; REPLY.pillKey = null; }
const commentTarget = (range) => { const t = suggestTarget(); return t?.root?.contains(range.commonAncestorContainer) ? t : null; };
const COPY = (text) => ({ id: 'copy', icon: 'content_copy', label: 'Copy', onClick: () => { api.copy(text); status('Copied.', 'ok'); } });
function selectionPill(actions, anchor, box, key) {
  if (REPLY.closePill && REPLY.pillKey === key) return;
  hidePill();
  const bar = withId(M3.actionPill({ label: 'The selection', actions: actions.filter(Boolean).map((a) => ({ ...a, onClick: () => { hidePill(); a.onClick(); } })) }), 'reply-pill');
  REPLY.pillKey = key;
  REPLY.closePill = M3.popover(bar, anchor, { side: 'above', align: 'center', box, onClose: () => {
    bar.removeAttribute('id');
    if (REPLY.pillKey === key) Object.assign(REPLY, { closePill: null, pillKey: null });
  } });
}
function askInline(anchor, box, address, text) {
  const quote = (address ? `${address}\n${text}` : text).slice(0, REPLY.QUOTE_MAX);
  let close = null;
  const shut = () => { const c = close; close = null; c?.(); };
  const head = h('div', { class: 'flex min-w-0 flex-col gap-1 text-label-medium text-on-surface-variant' }, h('span', { text: address ? `Ask the Q&A agent about ${address}` : 'Ask the Q&A agent' }),
    h('div', { class: 'reply-quote border-0 border-l-2 border-solid border-primary px-2 font-mono text-body-small whitespace-pre-wrap line-clamp-4', text }));
  const panel = h('div', { class: 'ask-inline w-96 rounded-large bg-surface-container p-2 shadow-level-2' }, commentEditor({ head, label: 'Ask', placeholder: 'Your question for the Q&A agent; its answer comes in the chat',
    onCancel: shut, onSave: async (q) => {
      shut();
      const r = await api.call('send', { line: `${quoteBlock(quote)}\n${q}`, files: [], role: 'qa', plan_version: null });
      if (r.ok) status('Sent: you can see it in the chat.', 'ok', { action: 'Show in chat', onAction: () => go('chat'), ms: 8000 });
      else status(`Not sent: ${r.error || r.status || 'it was refused.'}`, 'bad');
      if (r.ok) refreshState(true);
    } }));
  close = M3.popover(panel, anchor, { side: 'below', align: 'start', box });
  requestAnimationFrame(() => panel.querySelector('textarea')?.focus());
}
function showPill(range, item) {
  const text = String(getSelection()).trim(), at = item.dataset.at || null, box = range.getBoundingClientRect(), target = commentTarget(range), inChat = !!item.closest('#chat');
  selectionPill([COPY(text),
    inChat && { id: 'search', icon: 'search', label: 'Search', onClick: () => Search.find(text) },
    target && { id: 'comment', icon: 'add_comment', label: 'Add comment', onClick: () => openSuggest(target) },
    { id: 'ask', icon: 'reply', label: 'Ask in chat', split: true, onClick: () => (inChat ? REPLY.ask(text, at) : askInline(item, box, pageAddress(item), text)) }], item, box, [text, box.left, box.top].join('|'));
}
function checkSelection() {
  if (document.activeElement?.closest('.monaco-editor')) return;
  const sel = getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return hidePill();
  const range = sel.getRangeAt(0), from = range.commonAncestorContainer.nodeType === 1 ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement;
  const host = from?.closest(TEXT_HOSTS) || (commentTarget(range) && from);
  if (!host || !String(sel).trim() || host.closest('#pending') || range.commonAncestorContainer.parentElement?.closest('.reply-quote, .head, textarea, input, .monaco-editor')) return hidePill();
  showPill(range, host);
}

function scrollToQuote(text) {
  const flat = (s) => s.replace(/\s+/g, ' ').trim(), want = flat(text);
  const target = [...document.querySelectorAll('#chat .item.note, #chat .item.said, #chat .item.you')].find((el) => !el.querySelector('.reply-quote') && flat(el.textContent).includes(want))
    || [...document.querySelectorAll('#chat .item')].find((el) => !el.querySelector('.reply-quote') && flat(el.textContent).includes(want));
  if (!target) return status('That message is no longer in the chat.');
  lightUp(target);
}
const quoteNode = (quote) => h('div', { class: 'reply-quote my-1 cursor-pointer border-0 border-l-2 border-solid border-primary px-2 text-body-small text-on-primary-container/80 hover:text-on-primary-container', role: 'button', tabindex: 0, title: 'Go to the message it quotes',
  onclick: () => scrollToQuote(quote), onkeydown: (e) => { if (e.key === 'Enter') scrollToQuote(quote); } }, h('span', { class: 'line-clamp-2', text: cut(quote.replace(/\s+/g, ' '), 200) }));
function firstWords(text, n = 40) {
  const flat = String(text).replace(/\s+/g, ' ').trim();
  return flat.length > n ? `${flat.slice(0, n + 1).replace(/\s+\S*$/, '').slice(0, n)}…` : flat;
}
function askedBar(it) {
  const id = it.re ? `u${it.re}` : null, there = !!id && S.st.items.some((x) => x.msg === id);
  const how = there ? 'Click to go to your message in the chat.' : 'Your message is not loaded in this chat, so a click does nothing.';
  return withId(M3.replyLink({ label: firstWords(it.asked), tip: `${how} ${it.re ? `Your message ${it.re}` : 'You wrote'}: "${it.asked}"`,
    onClick: () => there && goToMessage(id) }), null, { 'data-reply-to': id });
}

function toggleTime(e) {
  if (String(getSelection()).trim() || e.target.closest('a, button, input, textarea, select, [data-href], .reply-quote, .pin, .answer, .ap-head, .term, .fileref, .ref, [role="button"]')) return;
  e.target.closest('#chat .item.note, #chat .item.you, #chat .item.said')?.classList.toggle('show-time');
}

function textItems(text, from) {
  const at = from.closest(TEXT_HOSTS)?.dataset.at || null, doc = docOf(from);
  return [
    { label: 'Copy', icon: 'content_copy', shortcut: 'Ctrl+C', onClick: () => api.copy(text) },
    { label: 'Search in the task', icon: 'search', onClick: () => Search.find(text) },
    { label: 'Ask in chat', icon: 'reply', onClick: () => REPLY.ask(text, at) },
    doc && { label: 'Keep as a doc', icon: 'push_pin', onClick: () => pinFile(doc, text) },
    'divider',
    { label: 'Select all', icon: 'select_all', shortcut: 'Ctrl+A', onClick: () => getSelection().selectAllChildren(from.closest(READ_ROOTS) || from.parentElement) },
  ].filter(Boolean);
}
function boxItems(box) {
  const picked = (box.selectionEnd ?? 0) > (box.selectionStart ?? 0), shut = box.readOnly || box.disabled, hidden = box.type === 'password';
  const run = (cmd) => () => { box.focus(); document.execCommand(cmd); };
  return [
    { label: 'Cut', icon: 'content_cut', shortcut: 'Ctrl+X', disabled: shut || hidden || !picked, onClick: run('cut') },
    { label: 'Copy', icon: 'content_copy', shortcut: 'Ctrl+C', disabled: hidden || !picked, onClick: run('copy') },
    { label: 'Paste', icon: 'content_paste', shortcut: 'Ctrl+V', disabled: shut, onClick: () => navigator.clipboard.readText().then((t) => { box.focus(); document.execCommand('insertText', false, t); }) },
    'divider',
    { label: 'Select all', icon: 'select_all', shortcut: 'Ctrl+A', disabled: !box.value, onClick: () => { box.focus(); box.select(); } },
  ];
}
const TEXT_BOX = 'textarea, input:not([type]), input[type="text"], input[type="search"], input[type="password"], input[type="url"], input[type="email"]';
function textMenu(e) {
  const t = e.target instanceof Element ? e.target : null;
  if (!t || (t.closest('.monaco-editor') && !t.closest('.cm-card, .rv-held')) || t.closest('.xterm')) return;
  const box = t.closest(TEXT_BOX), sel = getSelection(), text = String(sel).trim();
  const items = box ? boxItems(box) : text && sel.containsNode(t, true) ? textItems(text, t) : null;
  if (!items) return;
  e.preventDefault();
  e.stopPropagation();
  hidePill();
  M3.menu({ label: box ? 'Text box' : 'The selection', items }).open(box || t, M3.atPointer(e));
}

addEventListener('contextmenu', textMenu, true);
addEventListener('DOMContentLoaded', () => {
  paintStrip();
  const chat = $('#chat');
  document.addEventListener('mouseup', (e) => { if (e.button === 0) setTimeout(checkSelection, 0); });
  document.addEventListener('keyup', (e) => { if (e.shiftKey) checkSelection(); });
  chat.addEventListener('click', toggleTime);
  document.addEventListener('mousedown', (e) => { if (!e.target.closest('#reply-pill')) hidePill(); }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#reply-pill')) { e.stopPropagation(); hidePill(); getSelection().removeAllRanges(); } }, true);
});
