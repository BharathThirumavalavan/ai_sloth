'use strict';

function suggestTarget() {
  if (S.view === 'file') return S.doc?.report && !S.doc.private && /\.md$/i.test(S.doc.name) ? { where: S.doc.path, root: $('#file-body .fv-md'), scroll: $('#file-body .fv-body'), find: S.fileFind?.bar } : null;
  const e = S.view === 'pad' && padShown();
  if (!e || e.by === 'you') return null;
  return { where: e.id === 'words' ? 'the word list on the notepad' : `the note "${e.title}" on the notepad`, root: $('#pad-body .pad-text'), scroll: $('#pad-body'), find: S.finds?.pad.bar };
}

const clip = (t, n) => { const one = t.replace(/\s+/g, ' ').trim(); return one.length > n ? `${one.slice(0, n)}…` : one; };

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

const suggestions = (t = suggestTarget()) => (t ? held('suggest').filter((c) => c.where === t.where) : []);
function paintSuggest() {
  const t = suggestTarget(), mine = suggestions(t);
  Tabs.paint();
  if (!t?.root) return;
  const key = JSON.stringify(mine);
  if (t.root._sg !== key) {
    t.root._sg = key;
    t.root.querySelectorAll('.sg-mark').forEach((m) => m.remove());
    t.root._marks = mine.map((c, i) => {
      const r = quoteRange(t.root, c);
      if (!r) return null;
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

function float(el, rect, box) {
  box.append(el);
  const b = box.getBoundingClientRect();
  el.style.top = `${rect.bottom - b.top + box.scrollTop + 6}px`;
  el.style.left = `${Math.max(8, Math.min(rect.left - b.left + box.scrollLeft, box.clientWidth - el.offsetWidth - 8))}px`;
  el.scrollIntoView({ block: 'nearest' });
}

function offerSuggest(t) {
  document.querySelector('.sg-plus')?.remove();
  const sel = getSelection(), r = sel.rangeCount ? sel.getRangeAt(0) : null;
  if (!r || r.collapsed || !t.root?.contains(r.commonAncestorContainer) || !r.toString().trim()) return;
  const plus = iconBtn('plus', { type: 'button', class: 'icon-btn sg-plus', onmousedown: (e) => e.preventDefault(),
    onclick: () => { plus.remove(); openSuggest(t); } }, 'Add a comment here');
  float(plus, r.getBoundingClientRect(), t.scroll);
}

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
  if (typeof CSS !== 'undefined' && CSS.highlights) CSS.highlights.set('sg-pick', new Highlight(pick));
  float(edit, rect, t.scroll);
  edit.querySelector('textarea').focus({ preventScroll: true });
}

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

function shareSuggestions() {
  const t = suggestTarget();
  if (!t) return null;
  const list = held('suggest').filter((c) => c.where === t.where);
  closeEditor();
  return sendHeld('suggest', list, [`Comments on ${t.where}: ${list.length}`, ...list.map((c, i) => `${i + 1}. "${clip(c.quote, 200)}" — ${c.comment}`)].join('\n'), 'comments', 'comment');
}

Tabs.action({ id: 'share', kind: '*', place: 'centre', order: 20, icon: 'send', when: () => suggestions().length > 0, text: () => `Share with team · ${suggestions().length}`,
  title: 'Send every comment on this page to the coordinator, in one message', run: () => shareSuggestions() });

function wireSuggest() {
  document.addEventListener('mouseup', (e) => {
    const t = suggestTarget();
    if (t?.scroll?.contains(e.target) && !e.target.closest('.sg-mark, .rv-edit, .sg-note, .sg-plus')) setTimeout(() => offerSuggest(t));
  });
  document.addEventListener('selectionchange', () => { if (!String(getSelection()).trim()) document.querySelector('.sg-plus')?.remove(); });
  const mark = (e) => {
    const m = e.target.closest?.('.sg-mark');
    if (m && (e.type === 'click' || e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); showSuggestion(m); }
  };
  document.addEventListener('click', mark);
  document.addEventListener('keydown', mark);
}
