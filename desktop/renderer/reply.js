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

function hidePill() { REPLY.closePill?.(); REPLY.closePill = null; }
function showPill(range, item) {
  hidePill();
  const text = String(getSelection()).trim().slice(0, REPLY.QUOTE_MAX), pill = withId(M3.button({ label: 'Reply', icon: 'reply', variant: 'floating' }), 'reply-pill');
  pill.title = 'Reply to the selected words';
  pill.addEventListener('mousedown', (e) => e.preventDefault());  // the selection stays while it is pressed
  pill.addEventListener('click', () => { REPLY.quote = { text, at: item.dataset.at || null }; hidePill(); paintStrip(); getSelection().removeAllRanges(); msg.focus(); });
  // a closing pill fades out for a moment: it gives up its id at once, so the next pill is the only one by that id
  REPLY.closePill = M3.popover(pill, $('#chat'), { side: 'above', align: 'center', box: range.getBoundingClientRect(), onClose: () => pill.removeAttribute('id') });
}
function checkSelection() {
  const sel = getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return hidePill();
  const range = sel.getRangeAt(0), host = (range.commonAncestorContainer.nodeType === 1 ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement)?.closest('#chat .item.note, #chat .item.you, #chat .item.said');
  if (!host || !String(sel).trim() || host.closest('#pending') || range.commonAncestorContainer.parentElement?.closest('.reply-quote, .head, textarea')) return hidePill();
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
  document.addEventListener('mousedown', (e) => { if (!e.target.closest('#reply-pill')) hidePill(); }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#reply-pill')) { e.stopPropagation(); hidePill(); getSelection().removeAllRanges(); } }, true);
});
