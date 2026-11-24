'use strict';
// Suggestions on a report or a note, without editing it: select text on the rendered page, write a suggestion or an
// answer, and it waits there, marked, until "Share with team" sends every one on that page as one message to the
// coordinator. Loaded after app.js, whose names it uses (held, commentBox, closeEditor, sendHeld in composer.js).

// The rendered report or note on screen, or null: where its words are, what scrolls, and the name the team knows it by.
// Only what the team wrote takes suggestions: a report in the task's notes (reports/), or a note the user did not write
// (theirs they change themselves); any other file, a README too, does not.
function suggestTarget() {
  if (S.view === 'file') return S.doc?.report && !S.doc.private && /\.md$/i.test(S.doc.name) ? { where: S.doc.path, root: $('#file-body .fv-md'), scroll: $('#file-body .fv-body'), find: S.fileFind?.bar } : null;
  const e = S.view === 'pad' && padShown();
  if (!e || e.by === 'you') return null;
  return { where: e.id === 'words' ? 'the word list on the notepad' : `the note "${e.title}" on the notepad`, root: $('#pad-body .pad-text'), scroll: $('#pad-body'), find: S.finds?.pad.bar };
}

const clip = (t, n) => { const one = t.replace(/\s+/g, ' ').trim(); return one.length > n ? `${one.slice(0, n)}…` : one; };

// Where a suggestion's quote is in the page's words: at the place it was taken from, else its first match, else nowhere
// (the report changed: the suggestion still counts and is still sent, it is only not marked).
function quoteRange(root, c) {
  const flat = root.textContent, from = flat.substr(c.at, c.quote.length) === c.quote ? c.at : flat.indexOf(c.quote);
  if (from < 0) return null;
  const r = document.createRange(), walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), to = from + c.quote.length;
  let seen = 0, started = false;
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const end = seen + n.length;
    if (!started && from < end) { r.setStart(n, from - seen); started = true; }
    if (started && to <= end) { r.setEnd(n, to - seen); return r; }
    seen = end;
  }
  return null;
}

// Share with team in the page's header, right after its find box, and the marks on the page's text.
function paintSuggest() {
  const t = suggestTarget(), b = S.shareBtn;
  b.hidden = !t;
  if (!t) return;
  if (t.find && t.find.nextElementSibling !== b) t.find.after(b);
  const mine = held('suggest').filter((c) => c.where === t.where);
  paintCount(b, mine.length, 'Share with team', 'Send every comment on this page to the coordinator, in one message', 'Select text on this page to add a comment first');
  if (!t.root) return;  // the raw text of a report: no marks, the count stays
  const key = JSON.stringify(mine);
  if (t.root._sg !== key) {  // drawn again only when the page or its suggestions changed
    t.root._sg = key;
    t.root.querySelectorAll('.sg-mark').forEach((m) => m.remove());
    t.root._marks = mine.map((c, i) => {
      const r = quoteRange(t.root, c);
      if (!r) return null;
      // the number is drawn by the style sheet: the mark adds no words, so finding, copying and quoting are as before
      const m = h('span', { class: 'sg-mark', role: 'button', tabindex: 0, 'data-n': i + 1, title: c.comment, 'aria-label': `Comment ${i + 1}: ${c.comment}` });
      m.item = c;
      const end = r.cloneRange();
      end.collapse(false);
      end.insertNode(m);
      return r;
    }).filter(Boolean);
  }
  if (typeof CSS !== 'undefined' && CSS.highlights) CSS.highlights.set('sg-mark', new Highlight(...t.root._marks));
}

// A box or a note that floats under a place on the page and scrolls with it.
function float(el, rect, box) {
  box.append(el);
  const b = box.getBoundingClientRect();
  el.style.top = `${rect.bottom - b.top + box.scrollTop + 6}px`;
  el.style.left = `${Math.max(8, Math.min(rect.left - b.left + box.scrollLeft, box.clientWidth - el.offsetWidth - 8))}px`;
  el.scrollIntoView({ block: 'nearest' });
}

// Text selected on a page the team wrote: only a small + beside it; the box opens when the + is clicked.
function offerSuggest(t) {
  document.querySelector('.sg-plus')?.remove();
  const sel = getSelection(), r = sel.rangeCount ? sel.getRangeAt(0) : null;
  if (!r || r.collapsed || !t.root?.contains(r.commonAncestorContainer) || !r.toString().trim()) return;
  const plus = iconBtn('plus', { type: 'button', class: 'icon-btn sg-plus', onmousedown: (e) => e.preventDefault(),  // keeps the selection
    onclick: () => { plus.remove(); openSuggest(t); } }, 'Add a comment here');
  float(plus, r.getBoundingClientRect(), t.scroll);
}

// Text selected on the page: a box under it with the quote, "Your suggestion or answer", Cancel and Add.
function openSuggest(t) {
  const sel = getSelection(), r = sel.rangeCount ? sel.getRangeAt(0) : null;
  if (!r || r.collapsed || !t.root?.contains(r.commonAncestorContainer)) return;
  const quote = r.toString();
  if (!quote.trim()) return;
  const upTo = document.createRange();
  upTo.setStart(t.root, 0);
  upTo.setEnd(r.startContainer, r.startOffset);
  const at = upTo.toString().length, pick = r.cloneRange(), rect = r.getBoundingClientRect();
  closeEditor();
  const edit = commentBox('Your comment or answer', 'Add', (comment) => {
    held('suggest').push({ where: t.where, at, quote, comment });
    closeEditor();
    saveHeld('suggest');
    status(`✓ Comment added: ${plural(held('suggest').filter((c) => c.where === t.where).length, 'comment')} on this page.`, 'ok');
  }, h('div', { class: 'sg-quote', text: clip(quote, 160) }));
  edit.classList.add('sg-box');
  if (typeof CSS !== 'undefined' && CSS.highlights) CSS.highlights.set('sg-pick', new Highlight(pick));  // the words stay lit while the box has the keyboard
  float(edit, rect, t.scroll);
  edit.querySelector('textarea').focus({ preventScroll: true });
}

// A mark clicked: its suggestion opens under it, as a saved diff comment does (savedCard). Clicked again, it closes.
function showSuggestion(m) {
  const t = suggestTarget(), c = m.item, again = document.querySelector('.sg-note')?.item === c;
  closeEditor();
  if (again || !t) return;
  const note = savedCard(c.comment, {
    close: closeEditor,
    save: (text) => { c.comment = text; closeEditor(); saveHeld('suggest'); status('✓ Comment saved.', 'ok'); },
    remove: () => { closeEditor(); unhold('suggest', [c]); status('✓ Comment deleted.', 'ok'); } }, 'sg-note');
  note.item = c;
  float(note, m.getBoundingClientRect(), t.scroll);
}

// Every suggestion on the page on screen, as one message: the page, then each quoted part and what the user wrote.
function shareSuggestions() {
  const t = suggestTarget();
  if (!t) return null;
  const list = held('suggest').filter((c) => c.where === t.where);
  closeEditor();
  return sendHeld('suggest', list, [`Comments on ${t.where}: ${list.length}`, ...list.map((c, i) => `${i + 1}. "${clip(c.quote, 200)}" — ${c.comment}`)].join('\n'), 'comments', 'comment');
}

function wireSuggest() {
  S.shareBtn = h('button', { id: 'suggest-share', class: 'rv-submit sg-share', type: 'button', hidden: true, onclick: shareSuggestions });
  document.addEventListener('mouseup', (e) => {
    const t = suggestTarget();
    if (t?.scroll?.contains(e.target) && !e.target.closest('.sg-mark, .rv-edit, .sg-note, .sg-plus')) setTimeout(() => offerSuggest(t));  // once the selection is final
  });
  document.addEventListener('selectionchange', () => { if (!String(getSelection()).trim()) document.querySelector('.sg-plus')?.remove(); });
  const mark = (e) => {
    const m = e.target.closest?.('.sg-mark');
    if (m && (e.type === 'click' || e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); showSuggestion(m); }
  };
  document.addEventListener('click', mark);
  document.addEventListener('keydown', mark);
}
