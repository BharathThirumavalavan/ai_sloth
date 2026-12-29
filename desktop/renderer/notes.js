'use strict';

const NOTES = { lists: {}, key: '' };
const DICT = { find: { text: '' }, drafts: new Map(), open: null, adding: null, focus: false };
const NOTE_KINDS = [
  { id: 'words', label: 'Dictionary', cmd: 'words_list', icon: 'spellcheck' },
  { id: 'decisions', label: 'Decisions', cmd: 'decisions_list', icon: 'check_circle' }];
const noteKind = (id) => NOTE_KINDS.find((k) => k.id === id);
const noteKeyOf = (kind, x) => String(kind === 'words' ? x.word : x.id);
const noteName = (kind, x) => (kind === 'words' ? x.word : x.what);
const noteItem = (t) => NOTES.lists[t.note]?.find((x) => noteKeyOf(t.note, x) === t.id);
const noteSub = (...kids) => h('div', { class: 'flex min-h-7 flex-wrap items-center gap-1.5 text-label-medium text-on-surface-variant' }, ...kids);
const DICTIONARY = { kind: 'dictionary', key: 'dictionary' };
const DECISION_DRAFTS = new Map();
const DECIDERS_SHUT = new Set();
const decisionKey = (id) => `noteitem:decisions:${id}`;

function openNoteItem(kind, id, how = {}) {
  if (kind === 'words') return openWord(String(id));
  return openClicked({ kind: 'noteitem', key: `noteitem:${kind}:${id}`, note: kind, id: String(id) }, how);
}
const openDecisions = (ids) => openStack(ids.map((id) => `decision:${id}`));
function decisionMenu(e) {
  const row = e.target.closest('[data-id]'), ids = row && !row.dataset.id.startsWith('by:') ? pickedIds(row) : [];
  if (ids.length > 1) rowMenu(e, row, `Actions on ${ids.length} decisions`, manyItems(ids, { link: (id) => `decision:${id}` }));
  else if (ids.length) rowMenu(e, row, 'Actions on this decision', [{ value: 'change', label: 'Change', icon: 'edit', onClick: () => { openNoteItem('decisions', ids[0]); editDecision(ids[0], true); } },
    { value: 'delete', label: 'Delete', icon: 'delete', onClick: () => askDeleteDecision(ids[0]) }]);
}

async function refreshNotes() {
  const got = await Promise.all(NOTE_KINDS.map((k) => api.call(k.cmd, {}).catch(() => null)));
  const lists = Object.fromEntries(NOTE_KINDS.map((k, i) => [k.id, got[i]?.ok ? got[i][k.id] : NOTES.lists[k.id] || []]));
  Panes.said('notes:decisions', got[1]?.ok ? '' : got[1]?.error || 'Could not read the decisions.');
  if (!got[0]?.ok && !lists.words.length && S.st?.words?.length) lists.words = S.st.words.map((w) => ({ word: w.term, meaning: w.meaning, readOnly: true }));
  const key = JSON.stringify(lists);
  if (key === NOTES.key) return;
  NOTES.key = key;
  NOTES.lists = lists;
  for (const w of DICT.drafts.keys()) if (!wordOf(w)) DICT.drafts.delete(w);
  paintNoteKinds();
  for (const t of (S.layout?.groups || []).flatMap((g) => g.tabs)) if (['noteitem', 'dictionary'].includes(t.kind)) Tabs.repaint(t.key);
}

function noteRead(x) {
  const mine = !!x.advice;
  return [noteSub(M3.icon(mine ? 'person' : 'check_circle', { size: 16, cls: mine ? 'text-primary' : 'text-success-icon' }), [x.by, MD.hm(x.at)].filter(Boolean).join(' · '),
    mine && M3.statusBadge({ role: 'warn', label: 'your choice', icon: null, small: true })),
  h('h1', { class: 'm-0 text-title-large', text: x.what }), h('p', { class: 'm-0 text-body-large', text: x.reason }),
  mine && noteSub(M3.icon('smart_toy', { size: 14 }), `Advised: ${x.advice}`)];
}

function paintNoteItem(t, host) {
  const x = noteItem(t);
  paintNoteKinds();
  if (!x) { host.replaceChildren(h('div', { class: 'empty', text: NOTES.key ? 'This note is not there any more.' : 'Reading the notes…' })); if (!NOTES.key) refreshNotes(); return; }
  const d = DECISION_DRAFTS.get(t.id);
  const page = h('article', { class: 'mx-auto box-border flex w-full max-w-180 flex-col gap-4 px-6 py-5 font-sans text-on-surface', 'data-note': t.key }, ...(d ? decisionForm(t.id, d) : noteRead(x)));
  host.replaceChildren(h('div', { class: 'flex min-h-0 flex-1', 'data-note-row': '' }, h('div', { class: 'min-h-0 flex-1 overflow-y-auto', 'data-notes-scroll': '' }, page), noteComments(t)));
  markQuotes(page, pageRows(`note:${t.note}:${t.id}`));
}

function decisionForm(id, d) {
  const what = M3.textField({ variant: 'heading', label: 'Decided', value: d.what, maxlength: '300', onInput: (v) => { d.what = v; } });
  const reason = M3.textField({ label: 'Why', value: d.reason, rows: 3, grow: true, maxlength: '1000', onInput: (v) => { d.reason = v; } });
  what.input.id = 'decision-what';
  reason.input.id = 'decision-reason';
  if (d.focus) { d.focus = false; requestAnimationFrame(() => what.input.focus()); }
  const keys = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); editDecision(id, false); }
    if (e.key.toLowerCase() === 's' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); saveDecision(id); }
  };
  return [h('div', { class: 'flex flex-col gap-4', onkeydown: keys }, what, reason, h('p', { class: 'm-0 text-body-small text-error empty:hidden', role: 'alert', text: d.said }))];
}

function editDecision(id, on) {
  const x = noteItem({ note: 'decisions', id });
  if (on && x) { DECISION_DRAFTS.set(id, { what: x.what, reason: x.reason, said: '', focus: true }); keepEdited(decisionKey(id)); } else DECISION_DRAFTS.delete(id);
  Tabs.repaint(decisionKey(id));
}

async function saveDecision(id) {
  const d = DECISION_DRAFTS.get(id);
  if (!d) return;
  const r = await api.call('decision_do', { action: 'change', id, what: d.what, reason: d.reason }).catch(wordCallFailed);
  if (!r?.ok) { d.said = r?.status || r?.error || 'Not saved.'; Tabs.repaint(decisionKey(id)); return; }
  DECISION_DRAFTS.delete(id);
  status(r.status, 'ok');
  NOTES.key = '';
  await refreshNotes();
}

const askDeleteDecision = (id) => confirmDelete(`"${noteItem({ note: 'decisions', id })?.what.slice(0, 40) || id}"`, 'Sessions no longer get it; it is not kept in backups.', () => deleteDecision(id));
async function deleteDecision(id) {
  const r = await api.call('decision_do', { action: 'delete', id }).catch(wordCallFailed);
  if (!r?.ok) { status(`Not deleted: ${r?.status || r?.error}`, 'bad'); return; }
  DECISION_DRAFTS.delete(id);
  const at = Layout.groupOf(S.layout, decisionKey(id));
  if (at) setLayout(Layout.close(S.layout, at.id, decisionKey(id)));
  status(r.status, 'ok');
  NOTES.key = '';
  await refreshNotes();
}

const noteTabOf = (key) => { const [, note, ...id] = key.split(':'); return { key, note, id: id.join(':') }; };
const noteLabel = (file) => { const t = noteTabOf(file), x = noteItem(t); return x ? noteName(t.note, x) : t.id; };
const noteWhere = (t) => `the decision "${(noteItem(t) ? noteName(t.note, noteItem(t)) : t.id).slice(0, 40)}"`;
const noteComments = (t) => pageComments(`note:${t.note}:${t.id}`, t.key, noteWhere(t));
const notePill = (t, words, anchor, box) => selectionPill([COPY(words),
  { id: 'comment', icon: 'add_comment', label: 'Add comment', onClick: () => commentAt({ file: `note:${t.note}:${t.id}`, line: 1, key: t.key, where: noteWhere(t) }, words, anchor, box) },
  { id: 'ask', icon: 'forum', label: 'Ask in chat', split: true, onClick: () => askInline(anchor, box, `note:${t.note}:${t.id}`, words) }], anchor, box, `note|${t.key}|${words}`);
function paintNoteComments() {
  for (const row of document.querySelectorAll('[data-note-row]')) {
    const page = row.querySelector('[data-note]');
    row.querySelector(':scope > aside')?.remove();
    if (!page) continue;
    const t = noteTabOf(page.dataset.note), side = noteComments(t);
    if (side) row.append(side);
    markQuotes(page, pageRows(`note:${t.note}:${t.id}`));
  }
}
function paintCommentList() {
  const open = (c) => CM_SHOWN.includes(c.status);
  const rows = CM.list.filter((c) => c.kind !== 'info' && ['resolved', ...CM_SHOWN].includes(c.status)).sort((a, b) => open(b) - open(a) || a.file.localeCompare(b.file) || a.line - b.line);
  const n = rows.filter(open).length;
  foldSum('notes:comments', rows.length ? String(n) : '', true, rows.length);
  sideList($('#grp-notes-comments'), { label: 'Comments', onPick: (id, it, e) => showComment(CM.list.find((c) => c.id === id), howOpened(e, 'side')),
    items: rows.map((c) => ({ id: c.id, label: commentPlace(c), title: splitQuote(c.body).rest.trim(),
      icon: c.file.startsWith('doc:') ? 'description' : c.file.startsWith('note:') ? 'sticky_note_2' : c.side === 'old' ? 'difference' : 'code',
      trailing: h('span', { class: `shrink-0 text-label-small ${open(c) ? 'text-warn-icon' : 'text-on-surface-variant'}`, text: open(c) ? 'open' : 'resolved' }) })) });
}

const wordOf = (w) => NOTES.lists.words?.find((x) => x.word === w);
const wordHit = (x) => { const re = DICT.find.text && Files.findPattern(DICT.find); return !DICT.find.text || (!!re && (re.test(x.word) || re.test(x.meaning))); };
const shownWords = () => (NOTES.lists.words || []).filter(wordHit);
const letterOf = (w) => { const c = [...w][0]?.toUpperCase() || '#'; return /\p{L}/u.test(c) ? c : '#'; };
const ALPHABET = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
const discardButton = (onClick) => M3.tooltip(withId(M3.button({ label: 'Discard', variant: 'text', onClick }), 'word-discard'), 'Discard (Esc)');
const wordDates = (x) => [x.at && `Added ${MD.hm(x.at)}`, x.edited && `edited ${MD.hm(x.edited)}`].filter(Boolean).join(' · ');

function fillWordList(root) {
  const byLetter = Map.groupBy(shownWords(), (x) => letterOf(x.word)), scroll = root.querySelector('[data-notes-scroll]');
  scroll.replaceChildren(byLetter.size ? M3.indexList({ label: 'Words', selected: DICT.open, onSelect: openWord,
    groups: [...byLetter].map(([id, xs]) => ({ id, label: id, items: xs.map((x) => ({ id: x.word, title: x.word, text: x.meaning })) })) })
    : h('div', { class: 'side-empty px-3.5 py-2', 'data-words-none': '', text: NOTES.lists.words?.length ? `No word or meaning matches "${DICT.find.text}".` : 'No words yet: + adds one.' }));
  root.querySelector('[data-word-jump]').replaceChildren(M3.jumpStrip({ label: 'Jump to letter', onJump: (id) => scroll.querySelector(`[data-group-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'start' }),
    items: [...new Set([...ALPHABET, ...byLetter.keys()])].map((l) => ({ id: l, label: l, enabled: byLetter.has(l) })) }));
  const picked = DICT.open && scroll.querySelector(`[data-id="${CSS.escape(DICT.open)}"]`);
  picked?.scrollIntoView({ block: 'nearest' });
  if (picked && DICT.focus && !DICT.drafts.has(DICT.open)) picked.focus({ preventScroll: true });
}

function meaningField(d, onInput) {
  const box = M3.textField({ value: d.text, rows: 3, grow: true, maxlength: '500', onInput });
  return [box, h('p', { class: 'm-0 text-body-small text-error empty:hidden', role: 'alert', text: d.said })];
}

function wordDetail(w) {
  const x = wordOf(w), d = DICT.drafts.get(w);
  const actions = x.readOnly ? [] : d
    ? [discardButton(() => editWord(w, false)), M3.tooltip(withId(M3.button({ label: 'Save', icon: 'check', size: 40, onClick: () => saveWord(w) }), 'word-save'), 'Save (ctrl+s)')]
    : [withId(M3.button({ label: 'Edit', icon: 'edit', variant: 'tonal', size: 40, onClick: () => editWord(w, true) }), 'word-edit'),
      withId(M3.button({ label: 'Delete', icon: 'delete', variant: 'outlined', size: 40, onClick: () => deleteWord(w) }), 'word-delete')];
  const meaning = d ? meaningField(d, (v) => { d.text = v; }) : [h('p', { class: 'm-0 max-w-140 break-words text-title-large', 'data-meaning': '', text: x.meaning })];
  if (d) Object.assign(meaning[0].input, { ariaLabel: `Meaning of ${w}` });
  const pane = h('section', { class: 'flex min-w-0 flex-1 flex-col gap-4 rounded-extra-large bg-surface-container px-4 py-6', 'aria-label': w, 'data-word': w },
    M3.header({ title: w, size: 'headline', level: 1, actions: [h('span', { class: 'flex shrink-0 items-center gap-2' }, actions)] }),
    h('div', { class: 'flex flex-col gap-4 px-4' }, meaning, h('div', { class: 'text-label-small text-on-surface-variant', 'data-dates': '', text: wordDates(x) })));
  pane.addEventListener('keydown', (e) => {
    if (!d) return;
    if (e.key === 'Escape') { e.stopPropagation(); editWord(w, false); }
    if (e.key.toLowerCase() === 's' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); saveWord(w); }
  });
  if (d && DICT.focus) requestAnimationFrame(() => meaning[0].input.focus());
  return pane;
}

function wordAddForm() {
  const a = DICT.adding, ready = () => { save.disabled = !(a.word.trim() && a.text.trim()); };
  const save = withId(M3.button({ label: 'Add', icon: 'check', size: 40, onClick: addWord }), 'word-save');
  const word = M3.textField({ variant: 'heading', label: 'Word', placeholder: 'Word', value: a.word, maxlength: '60', onInput: (v) => { a.word = v; ready(); } });
  word.input.id = 'word-name';
  const meaning = meaningField(a, (v) => { a.text = v; ready(); });
  Object.assign(meaning[0].input, { id: 'word-meaning', ariaLabel: 'Meaning', placeholder: 'Meaning' });
  ready();
  const pane = h('section', { class: 'flex min-w-0 flex-1 flex-col gap-4 rounded-extra-large bg-surface-container px-8 py-6', 'aria-label': 'New word', id: 'word-box' },
    h('div', { class: 'flex items-center gap-2' }, h('div', { class: 'min-w-0 flex-1' }, word), discardButton(closeWordAdd), save), ...meaning);
  pane.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeWordAdd(); } });
  if (DICT.focus) requestAnimationFrame(() => word.input.focus());
  return pane;
}

function paintWordDetail(root) {
  const open = DICT.open && wordOf(DICT.open);
  root.querySelector('[data-word-detail]').replaceChildren(DICT.adding ? wordAddForm() : open ? wordDetail(DICT.open)
    : h('section', { class: 'empty min-w-0 flex-1 rounded-extra-large bg-surface-container', text: NOTES.lists.words?.length ? 'Pick a word to read its meaning.' : 'No words yet.' }));
}

function paintWordPanes(root) {
  fillWordList(root);
  paintWordDetail(root);
}

function paintDictionary(host) {
  paintNoteKinds();
  if (!NOTES.key) { host.replaceChildren(M3.loadingBlock('Reading the words…')); refreshNotes(); return; }
  const root = h('div', { class: 'flex min-h-0 flex-1 gap-3 p-3 font-sans text-on-surface', 'data-dictionary': '' });
  const find = M3.searchField({ placeholder: 'Search', ...DICT.find, value: DICT.find.text, onChange: (q) => { DICT.find = q; fillWordList(root); } });
  find.input.id = 'word-find';
  root.append(h('section', { class: 'flex w-85 shrink-0 flex-col overflow-hidden rounded-extra-large bg-surface-container-low', 'aria-label': 'Words' },
    h('div', { class: 'flex items-center gap-2 px-3 pt-3 pb-1.5' }, h('div', { class: 'min-w-0 flex-1' }, find),
      withId(M3.iconButton({ icon: 'add', label: 'New word', variant: 'filled', size: 32, onClick: (e) => startWordAdd(e.currentTarget) }), 'word-new')),
    h('div', { class: 'flex min-h-0 flex-1 gap-1 pl-1' }, h('div', { class: 'pt-2', 'data-word-jump': '' }), h('div', { class: 'min-h-0 min-w-0 flex-1 overflow-y-auto pr-2.5 pb-3', 'data-notes-scroll': '' }))),
  h('div', { class: 'flex min-w-0 flex-1', 'data-word-detail': '' }));
  host.replaceChildren(root);
  paintWordPanes(root);
  DICT.focus = false;
}

function showWords(state) {
  Object.assign(DICT, state, { focus: true });
  const shown = [...document.querySelectorAll('[data-dictionary]')];
  if (Tabs.active()?.kind !== 'dictionary' || !shown.length) { Tabs.open(DICTIONARY); return; }
  shown.forEach(paintWordPanes);
  DICT.focus = false;
  Tabs.paint();
}

function openWord(w) {
  if (wordOf(w) && !wordHit(wordOf(w))) DICT.find = { ...DICT.find, text: '' };
  showWords({ open: w, adding: null });
}
const closeWordAdd = () => showWords({ adding: null });
function startWordAdd(from) {
  const box = from?.getBoundingClientRect?.();
  showWords({ adding: DICT.adding || { word: '', text: '', said: '' } });
  M3.motion.into(box, $('#word-box'));
}

function editWord(w, on) {
  if (on) DICT.drafts.set(w, { text: wordOf(w)?.meaning ?? '', said: '' }); else DICT.drafts.delete(w);
  showWords({});
}

const wordCallFailed = (e) => ({ ok: false, status: e.message });
async function saveWord(w) {
  const x = wordOf(w), d = DICT.drafts.get(w), text = d?.text.trim();
  if (!x || !d) return;
  if (text !== x.meaning) {
    const r = await api.call('word_do', { word: w, action: 'change', meaning: text }).catch(wordCallFailed);
    if (!r?.ok) { d.said = `Not saved: ${r?.error || r?.status || 'it could not be written.'}`; showWords({}); return; }
  }
  DICT.drafts.delete(w);
  status('Saved.', 'ok');
  NOTES.key = '';
  await refreshNotes();
  Tabs.repaint('dictionary');
}

async function addWord() {
  const a = DICT.adding, box = $('#word-box')?.getBoundingClientRect();
  const r = await api.call('word_do', { word: a.word, action: 'add', meaning: a.text }).catch(wordCallFailed);
  if (!r?.ok) { a.said = r?.error || r?.status || 'Not added.'; showWords({}); return; }
  status(r.status, 'ok');
  DICT.adding = null;
  NOTES.key = '';
  await refreshNotes();
  const w = a.word.trim().toLowerCase();
  openWord(w);
  M3.motion.into(box, $(`[data-notes-scroll] [data-id="${CSS.escape(w)}"]`));
  const letter = $(`[data-word-jump] [data-jump="${CSS.escape(letterOf(w))}"]`);
  if (letter) M3.motion.pop(letter);
}

async function deleteWord(w) {
  const x = wordOf(w), list = shownWords(), i = list.indexOf(x);
  const r = await api.call('word_do', { word: w, action: 'delete' }).catch(wordCallFailed);
  if (!r?.ok) { status(`Not deleted: ${r?.error || r?.status || 'it could not be written.'}`, 'bad'); return; }
  DICT.drafts.delete(w);
  DICT.open = (list[i + 1] || list[i - 1])?.word ?? null;
  status(r.status, 'ok', { action: 'Undo', ms: 10000, onAction: async () => {
    const back = await api.call('word_do', { word: w, action: 'add', meaning: x.meaning }).catch(wordCallFailed);
    if (!back?.ok) { status(`Not put back: ${back?.error || back?.status}`, 'bad'); return; }
    NOTES.key = '';
    await refreshNotes();
    openWord(w);
  } });
  NOTES.key = '';
  await refreshNotes();
}

Tabs.register('noteitem', { view: 'notes', glyph: 'sticky_note_2', name: (t) => { const x = noteItem(t); return x ? noteName(t.note, x).slice(0, 40) : noteKind(t.note)?.label || 'Note'; },
  title: (t) => `${noteKind(t.note)?.label}: ${noteItem(t) ? noteName(t.note, noteItem(t)) : t.id}`, icon: (t) => M3.icon(noteKind(t.note)?.icon || 'sticky_note_2', { size: 16 }),
  paint: (t, { host }) => paintNoteItem(t, host), badge: (t) => saidCount(`note:${t.note}:${t.id}`), reveal: () => setLayout({ ...S.layout, activity: 'notes', sideOpen: true }),
  dirty: (t) => { const d = DECISION_DRAFTS.get(t.id), x = noteItem(t); return !!d && !!x && (d.what !== x.what || d.reason !== x.reason); } });
Tabs.action({ id: 'decision-edit-spot', kind: 'noteitem', place: 'edit', when: (t) => t.note === 'decisions' && !!noteItem(t),
  edit: (t) => ({ id: 'decision', label: 'Change this decision', editing: DECISION_DRAFTS.has(t.id), saveTitle: 'Save (ctrl+s)', onEdit: () => editDecision(t.id, true), onSave: () => saveDecision(t.id),
    menu: [{ value: 'decision-discard', icon: 'undo', label: 'Discard', shortcut: 'Esc', onClick: () => editDecision(t.id, false) }, 'divider',
      { value: 'decision-delete', icon: 'delete', label: 'Delete', onClick: () => askDeleteDecision(t.id) }] }) });
Tabs.register('dictionary', { view: 'notes', glyph: 'spellcheck', name: () => 'Dictionary', title: () => 'Dictionary', icon: () => M3.icon('spellcheck', { size: 16 }),
  paint: (t, { host }) => paintDictionary(host),
  dirty: () => !!(DICT.adding?.word.trim() || DICT.adding?.text.trim()) || [...DICT.drafts].some(([w, d]) => d.text.trim() !== wordOf(w)?.meaning),
  reveal: () => setLayout({ ...S.layout, activity: 'notes', sideOpen: true }) });

const dictionaryRow = h('section', { class: 'group', 'data-group': 'notes:words', style: { flex: 'none' } }, h('div', { class: 'plain-list', 'data-empty': 'No words yet.', id: 'grp-notes-words' }));
const noteSections = [['decisions', 'Decisions'], ['comments', 'Comments']].map(([id, label]) => h('section', { class: 'group', 'data-group': `notes:${id}` },
  h('div', { class: 'side-title' }, M3.pressMorph(h('button', { class: 'fold', 'aria-expanded': 'true' }, h('span', { class: 'arrow' }), h('span', { class: 'fold-name', text: label }), h('span', { class: 'fold-sum' })))),
  h('div', { class: 'fold-body pane-body' }, h('div', { class: 'fold-inner plain-list', 'data-empty': 'Nothing saved yet.', id: `grp-notes-${id}` }))));
$('#side-scroll .group[data-group="taskdocs"]').after(dictionaryRow, ...noteSections);
function paintNoteKinds() {
  const on = Tabs.active(), words = NOTES.lists.words?.length || 0, decisions = NOTES.lists.decisions || [], picked = on?.kind === 'dictionary';
  keyed($('#grp-notes-words'), ['dictionary', words, picked], () => M3.list({ label: 'Dictionary', selected: picked ? 'dictionary' : null, onSelect: () => Tabs.open(DICTIONARY),
    items: [{ id: 'dictionary', label: 'Dictionary', icon: 'spellcheck', trailing: words ? M3.countBadge({ count: words, role: 'neutral', label: `${words} words` }) : null }] }));
  paintDecisions(decisions, on?.kind === 'noteitem' ? on.id : null);
}
function decisionTree(decisions) {
  return [...Map.groupBy(decisions, (x) => x.by)].flatMap(([by, made]) => {
    const open = !DECIDERS_SHUT.has(by), name = byName(by);
    return [{ id: `by:${by}`, label: name, title: name, icon: by === 'user' ? 'person' : 'forum', folder: true, expanded: open,
      trailing: M3.countBadge({ count: made.length, role: 'neutral', label: plural(made.length, 'decision') }) },
    ...(open ? made.map((x) => ({ id: noteKeyOf('decisions', x), label: noteName('decisions', x), icon: 'check_circle', depth: 1 })) : [])];
  });
}
function paintDecisions(decisions, selected) {
  foldSum('notes:decisions', decisions.length ? `${decisions.length}` : '', true, decisions.length);
  keyed($('#grp-notes-decisions'), [decisions, decisions.map((x) => byName(x.by)), [...DECIDERS_SHUT], selected], () => decisions.length > 0 && M3.list({
    label: 'Decisions', tree: true, multi: true, selected, items: decisionTree(decisions), onPick: pickedSum, onOpen: openDecisions,
    onSelect: (id, it, e) => { if (!it.folder) openNoteItem('decisions', id, howOpened(e, 'side')); },
    onToggle: (id, open) => { DECIDERS_SHUT[open ? 'delete' : 'add'](id.slice(3)); paintNoteKinds(); } }));
}
paintNoteKinds();
paintCommentList();
noteSections.forEach((s) => Panes.adopt(s));
Panes.reloads('notes:decisions', refreshNotes);
noteSections[0].addEventListener('contextmenu', decisionMenu);

addEventListener('DOMContentLoaded', () => refreshNotes());
addEventListener('focus', () => refreshNotes());
