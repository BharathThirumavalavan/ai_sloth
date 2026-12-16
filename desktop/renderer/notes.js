'use strict';

const NOTES = { seg: null, host: null, editing: null, box: null, lastSaid: undefined };
const NOTE_KINDS = [{ id: 'words', label: 'Words', cmd: 'words_list' }, { id: 'learnings', label: 'Learnings', cmd: 'learnings_list' }, { id: 'decisions', label: 'Decisions', cmd: 'decisions_list' }];
const noteWhen = (at) => String(at || '').slice(5, 16).replace('T', ' ');
const noteRow = (...kids) => h('div', { class: 'group/row flex flex-col gap-1 rounded-medium bg-surface-container px-4 py-3 font-sans text-body-medium text-on-surface' }, ...kids);
const noteSub = (...kids) => h('div', { class: 'flex min-h-7 items-center gap-1.5 pl-6.5 text-label-medium text-on-surface-variant' }, ...kids);
const onHover = (...kids) => h('span', { class: 'ml-auto flex shrink-0 gap-0.5 opacity-0 transition-opacity group-hover/row:opacity-100 group-focus-within/row:opacity-100' }, ...kids);
const noteEdit = (id) => () => { NOTES.editing = id; repaintNotes(true); };

function openNotes(seg = 'words') {
  NOTES.seg = seg;
  NOTES.editing = null;
  Tabs.open({ kind: 'notes', key: 'notes' });
}

async function paintNotes(host) {
  NOTES.host = host;
  const got = await Promise.all(NOTE_KINDS.map((k) => api.call(k.cmd, {}).catch(() => null)));
  const lists = Object.fromEntries(NOTE_KINDS.map((k, i) => [k.id, got[i]?.ok ? got[i][k.id] : null]));
  if (!lists.words && S.st?.words?.length) lists.words = S.st.words.map((w) => ({ word: w.term, meaning: w.meaning, readOnly: true }));
  const kinds = NOTE_KINDS.filter((k) => lists[k.id]);
  if (!kinds.some((k) => k.id === NOTES.seg)) NOTES.seg = kinds[0]?.id || null;
  const body = h('div', { class: 'flex flex-col gap-2.5' }, NOTES.seg ? NOTE_PAINT[NOTES.seg](lists[NOTES.seg]) : h('p', { class: 'm-0 text-body-medium text-on-surface-variant', text: 'No notes yet' }));
  host.replaceChildren(h('div', { class: 'mx-auto box-border flex w-full max-w-180 flex-col gap-3 p-4' },
    kinds.length > 1 && M3.segmented({ options: kinds, selected: NOTES.seg, label: 'Kind of note', onChange: (id) => { NOTES.seg = id; NOTES.editing = null; repaintNotes(true); } }), body));
  host.querySelector('textarea, input')?.focus();
}
const repaintNotes = (mine) => NOTES.host?.isConnected && (mine === true || !NOTES.editing) && paintNotes(NOTES.host);

async function noteDo(cmd, args, undo) {
  const r = await api.call(cmd, args).catch((e) => ({ ok: false, status: e.message }));
  if (!r?.ok) status(r?.error || r?.status || 'That did not work.', 'bad');
  else if (undo) status(r.status || 'Done', 'ok', { action: 'Undo', onAction: async () => { await api.call(cmd, undo); repaintNotes(true); } });
  else status(r.status || 'Saved.', 'ok');
  NOTES.editing = null;
  repaintNotes(true);
  paintWordsBadge();
}

function noteEditor(text, onSave) {
  const box = M3.textField({ value: text, rows: 2, grow: true });
  const save = () => onSave(box.input.value.trim());
  box.input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); NOTES.editing = null; repaintNotes(true); }
    if (e.key === 'Enter' && e.ctrlKey) save();
  });
  return [box, h('div', { class: 'flex justify-end' }, M3.button({ label: 'Save', size: 32, onClick: save }))];
}

function learningState(l) {
  const id = `learning:${l.id}`, editing = NOTES.editing === id, stopped = !l.in_use, kept = l.scope === 'repository' || l.scope === 'everyone';
  const keepScope = kept ? l.scope : l.repository ? 'repository' : 'everyone';
  const keep = (scope) => () => noteDo('learning_do', { id: l.id, action: 'keep', scope }, { id: l.id, action: 'stop' });
  return { id, editing, stopped, kept, keepScope, keep, canKeep: (stopped || !kept) && !editing, using: !stopped && !editing };
}

function learningMore(l, s) {
  const items = [s.canKeep && s.keepScope === 'repository' && !s.kept && { label: 'Keep for everyone', icon: 'public', onClick: s.keep('everyone') },
    s.using && { label: 'Edit', icon: 'edit', onClick: noteEdit(s.id) },
    s.using && { label: 'Stop keeping', icon: 'block', onClick: () => noteDo('learning_do', { id: l.id, action: 'stop' }, { id: l.id, action: 'keep' }) }].filter(Boolean);
  const more = items.length > 0 && M3.iconButton({ icon: 'more_vert', label: 'More actions', onClick: () => M3.menu({ label: 'Learning actions', items }).open(more) });
  return more;
}

function learningBody(l, s) {
  if (s.editing) return h('div', { class: 'flex flex-1 flex-col gap-2' }, noteEditor(l.body, (body) => noteDo('learning_do', { id: l.id, action: 'edit', body })));
  return h('span', { class: `flex-1${s.stopped ? ' text-on-surface-variant' : ''}`, text: l.body });
}

const NOTE_PAINT = {
  words: (words) => words.map((w) => {
    const id = `word:${w.word}`;
    return noteRow(h('b', { text: w.word }), NOTES.editing === id ? noteEditor(w.meaning, (meaning) => noteDo('word_do', { word: w.word, action: 'change', meaning }))
      : h('div', { class: 'flex items-center gap-2' }, h('span', { class: 'flex-1 text-on-surface-variant', text: w.meaning }),
        !w.readOnly && onHover(M3.button({ label: 'Change', variant: 'text', size: 28, onClick: noteEdit(id) }))));
  }),
  learnings: (rows) => rows.map((l) => {
    const s = learningState(l), more = learningMore(l, s);
    return noteRow(h('div', { class: 'flex items-start gap-2' }, M3.icon('lightbulb', { size: 18, cls: s.stopped ? 'text-on-surface-variant' : 'text-task' }),
      learningBody(l, s), more && onHover(more),
      s.kept && !s.stopped && !s.editing && M3.statusBadge({ role: 'success', label: `kept · ${l.scope === 'everyone' ? 'everyone' : 'this repository'}`, icon: null, small: true }),
      s.canKeep && M3.tooltip(M3.button({ label: 'Keep', variant: 'tonal', size: 28, onClick: s.keep(s.keepScope) }), s.keepScope === 'everyone' ? 'Keep for everyone' : 'Keep for this repository')),
    noteSub([l.from_address && `from ${l.from_address}`, l.at && noteWhen(l.at)].filter(Boolean).join(' · ')));
  }),
  decisions: (rows) => rows.map((d) => {
    const mine = !!d.advice;
    return noteRow(h('div', { class: 'flex items-center gap-2' }, M3.icon(mine ? 'person' : 'check_circle', { size: 18, cls: mine ? 'text-primary' : 'text-success-icon' }),
      h('b', { class: 'flex-1', text: d.what }), mine && M3.statusBadge({ role: 'warn', label: 'your choice', icon: null, small: true })),
    h('div', { class: 'pl-6.5', text: d.reason }),
    mine && noteSub(M3.icon('smart_toy', { size: 14 }), `Advised: ${d.advice}`),
    noteSub([d.step && stepFileOf(d.step), d.by, noteWhen(d.at)].filter(Boolean).join(' · ')));
  }),
};

Tabs.register('notes', { view: 'notes', glyph: 'sticky_note_2', name: () => 'Notes', title: () => 'Words, learnings and decisions of this task', icon: () => M3.icon('sticky_note_2', { size: 16 }),
  paint: (t, { host }) => paintNotes(host) });

function closeWordBox() { NOTES.box?.remove(); NOTES.box = null; }
function showWordBox(words) {
  closeWordBox();
  NOTES.box = h('aside', { 'aria-label': 'New words', class: 'fixed right-4 top-14 z-40 box-border flex w-75 flex-col gap-1.5 rounded-large-increased bg-surface-container-high p-2.5 font-sans shadow-level-2' },
    h('div', { class: 'flex items-center gap-2 pl-1.5' }, M3.icon('menu_book', { size: 18, cls: 'text-on-surface-variant' }),
      h('b', { class: 'flex-1 text-title-small-emphasized text-on-surface', text: `${words.length} new word${words.length === 1 ? '' : 's'}` }),
      M3.iconButton({ icon: 'open_in_full', label: 'Open the word list', onClick: () => { closeWordBox(); openNotes('words'); } }),
      M3.iconButton({ icon: 'close', label: 'Close', onClick: closeWordBox })),
    words.map((w) => h('div', { class: 'flex flex-col rounded-medium bg-surface-container-highest px-3 py-2' },
      h('b', { class: 'text-label-large-emphasized text-on-surface', text: w.word }), h('span', { class: 'text-body-small text-on-surface-variant', text: w.meaning }))));
  document.body.append(NOTES.box);
  M3.motion.fadeIn(NOTES.box);
}

async function checkNewWords() {
  const it = (S.rows || []).map((r) => r.it).filter((x) => x && (x.type === 'note' || x.type === 'said')).at(-1);
  const key = it ? `${it.at}|${it.title || ''}|${String(it.text || it.body || '').length}` : '';
  const first = NOTES.lastSaid === undefined;
  if (key === NOTES.lastSaid) return;
  NOTES.lastSaid = key;
  if (first || !it) return;
  const r = await api.call('words_in', { text: [it.title, it.body, it.text].filter(Boolean).join('\n') }).catch(() => null);
  if (r?.ok && r.words?.length) {
    Statusbar.desktop({ source: 'words', icon: 'dictionary', title: plural(r.words.length, 'new word'), body: r.words.map((w) => w.word).join(', '),
      buttons: ['Show them'], onClick: () => showWordBox(r.words), onButton: () => showWordBox(r.words) });
  }
  paintWordsBadge();
}

const noteKindsSection = h('section', { class: 'group', 'data-group': 'notekinds' },
  h('div', { class: 'side-title' }, M3.pressMorph(h('button', { class: 'fold', 'aria-expanded': 'true' }, h('span', { class: 'arrow' }), h('span', { class: 'fold-name', text: 'Notes' }), h('span', { class: 'fold-sum' })))),
  h('div', { class: 'fold-body pane-body' }, h('div', { class: 'fold-inner plain-list', id: 'grp-notekinds', 'data-empty': 'No notes yet.' })));
$('#side-scroll .group[data-group="taskdocs"]').after(noteKindsSection);
function paintNoteKinds() {
  sideList($('#grp-notekinds'), { label: 'Notes', selected: Tabs.active()?.kind === 'notes' ? 'notes' : null, onPick: () => openNotes(NOTES.seg || 'words'),
    items: [{ id: 'notes', label: 'Words, learnings, decisions', icon: 'sticky_note_2' }] });
}
paintNoteKinds();
Panes.adopt(noteKindsSection);

async function paintWordsBadge() {
  const r = await api.call('words_list', {}).catch(() => null), n = r?.ok ? (r.words || []).filter((w) => w.state === 'new').length : 0;
  railBadge('notes', n > 0 && M3.countBadge({ count: n, role: 'attention', label: plural(n, 'new word') }));
}

addEventListener('DOMContentLoaded', () => {
  KEYS.push(['', 'Open notes: words, learnings, decisions', 'notes', () => openNotes(NOTES.seg || 'words')]);
  new MutationObserver(checkNewWords).observe($('#items'), { childList: true });
  addEventListener('focus', repaintNotes);
  addEventListener('focus', paintWordsBadge);
  paintWordsBadge();
});
