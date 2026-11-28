'use strict';
// Reply to a selected part of a chat message, and the times of messages shown on a click. Select words inside one message (an
// agent's note or the user's own line): a small Reply pill appears by the selection (Esc or a click elsewhere hides it). Reply puts the
// words in a strip inside the top of the chat box, an arrow, the words in quotation marks cut with "…", an x. A message sent with
// the strip carries the quote first ("> words" lines, then the user's own); the chat shows that quote as a small block, and a click on
// it scrolls to the message it quotes and lights it. A message's time is hidden until the message is clicked, and hidden again by a
// second click. Loaded after composer.js, whose submit() asks for the quote.

const REPLY = { quote: null, QUOTE_MAX: 400, SHOW_MAX: 90 };
const replyArrow = () => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 16 16'); s.setAttribute('width', '12'); s.setAttribute('height', '12');
  s.setAttribute('aria-hidden', 'true'); s.innerHTML = '<path d="M6.5 3 2.5 6.5 6.5 10M2.5 6.5H9a4.5 4.5 0 0 1 4.5 4.5V13" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>'; return s; };

// the quote as lines of a message ("> words"), and a message's leading quote lines read back
const quoteBlock = (text) => text.split('\n').map((l) => `> ${l}`).join('\n');
function splitQuote(text) {
  const lines = String(text || '').split('\n'), quoted = [];
  while (lines.length && /^> ?/.test(lines[0])) quoted.push(lines.shift().replace(/^> ?/, ''));
  return quoted.length && lines.length ? { quote: quoted.join('\n'), rest: lines.join('\n') } : { quote: null, rest: String(text || '') };
}
const cut = (text, n) => (text.length > n ? `${text.slice(0, n).trimEnd()}…` : text);

// ---- the strip inside the top of the box
function paintStrip() {
  const strip = $('#reply-strip');
  strip.hidden = !REPLY.quote;
  if (!REPLY.quote) return strip.replaceChildren();
  const flat = REPLY.quote.text.replace(/\s+/g, ' ');
  strip.replaceChildren(h('span', { class: 'shrink-0 text-dim' }, replyArrow()), h('span', { class: 'reply-words min-w-0 flex-1 truncate text-body', title: REPLY.quote.text, text: `“${cut(flat, REPLY.SHOW_MAX)}”` }),
    h('button', { type: 'button', class: 'reply-x shrink-0 px-1 text-dim hover:text-ink', 'aria-label': 'Remove the quote', title: 'Remove the quote', text: '×', onclick: () => { REPLY.quote = null; paintStrip(); msg.focus(); } }));
}
REPLY.take = () => REPLY.quote;
REPLY.clear = () => { REPLY.quote = null; paintStrip(); };

// ---- the pill by a selection
function hidePill() { $('#reply-pill')?.remove(); }
function showPill(range, item) {
  hidePill();
  const r = range.getBoundingClientRect(), text = String(getSelection()).trim().slice(0, REPLY.QUOTE_MAX);
  const pill = h('button', { type: 'button', id: 'reply-pill', class: 'fixed z-50 flex h-6 items-center gap-1 rounded-full border border-edge bg-card px-3 text-xs text-ink', title: 'Reply to the selected words' }, replyArrow(), 'Reply');
  pill.addEventListener('mousedown', (e) => e.preventDefault());  // the selection stays while it is pressed
  pill.addEventListener('click', () => { REPLY.quote = { text, at: item.dataset.at || null }; hidePill(); paintStrip(); getSelection().removeAllRanges(); msg.focus(); });
  document.body.append(pill);
  const w = pill.offsetWidth;
  pill.style.left = `${Math.max(8, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 8))}px`;
  pill.style.top = `${Math.max(8, r.top - 30)}px`;
}
function checkSelection() {
  const sel = getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return hidePill();
  const range = sel.getRangeAt(0), host = (range.commonAncestorContainer.nodeType === 1 ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement)?.closest('#chat .item.note, #chat .item.you, #chat .item.said');
  if (!host || !String(sel).trim() || host.closest('#pending') || range.commonAncestorContainer.parentElement?.closest('.reply-quote, .head, textarea')) return hidePill();
  showPill(range, host);
}

// ---- the quote in a sent message: a click goes to the message it quotes
function scrollToQuote(text) {
  const flat = (s) => s.replace(/\s+/g, ' ').trim(), want = flat(text);
  const target = [...document.querySelectorAll('#chat .item.note, #chat .item.said, #chat .item.you')].find((el) => !el.querySelector('.reply-quote') && flat(el.textContent).includes(want))
    || [...document.querySelectorAll('#chat .item')].find((el) => !el.querySelector('.reply-quote') && flat(el.textContent).includes(want));
  if (!target) return status('That message is no longer in the chat.');
  target.scrollIntoView({ block: 'center', behavior: 'smooth' });
  target.classList.add('lit');
  setTimeout(() => target.classList.remove('lit'), 1800);
}
const quoteNode = (quote) => h('div', { class: 'reply-quote my-1 cursor-pointer rounded-sm border-l-2 border-teal px-2 text-xs text-dim hover:text-body', role: 'button', tabindex: 0, title: 'Go to the message it quotes',
  onclick: () => scrollToQuote(quote), onkeydown: (e) => { if (e.key === 'Enter') scrollToQuote(quote); } }, h('span', { class: 'line-clamp-2', text: cut(quote.replace(/\s+/g, ' '), 200) }));

// ---- times: hidden, a click on a message shows its time and a second click hides it
function toggleTime(e) {
  if (String(getSelection()).trim() || e.target.closest('a, button, input, textarea, select, [data-href], .reply-quote, .pin, .answer, .ap-head, .term, .fileref, .ref, [role="button"]')) return;
  e.target.closest('#chat .item.note, #chat .item.you, #chat .item.said')?.classList.toggle('show-time');
}

addEventListener('DOMContentLoaded', () => {
  paintStrip();
  const chat = $('#chat');
  chat.addEventListener('mouseup', () => setTimeout(checkSelection, 0));
  chat.addEventListener('keyup', (e) => { if (e.shiftKey) checkSelection(); });
  chat.addEventListener('click', toggleTime);
  chat.addEventListener('scroll', hidePill, { passive: true });
  document.addEventListener('mousedown', (e) => { if (!e.target.closest('#reply-pill')) hidePill(); }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#reply-pill')) { e.stopPropagation(); hidePill(); getSelection().removeAllRanges(); } }, true);
});
