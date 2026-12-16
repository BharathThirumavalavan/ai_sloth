'use strict';

const NOTES = { lists: {}, open: new Map(), key: '' };
const NOTE_KINDS = [
  { id: 'words', label: 'Dictionary', cmd: 'words_list', icon: 'spellcheck' },
  { id: 'learnings', label: 'Learnings', cmd: 'learnings_list', icon: 'lightbulb' },
  { id: 'decisions', label: 'Decisions', cmd: 'decisions_list', icon: 'check_circle' }];
const noteKind = (id) => NOTE_KINDS.find((k) => k.id === id);
const noteKeyOf = (kind, x) => String(kind === 'words' ? x.word : x.id);
const noteName = (kind, x) => (kind === 'words' ? x.word : kind === 'learnings' ? x.body : x.what);
const noteItem = (t) => NOTES.lists[t.note]?.find((x) => noteKeyOf(t.note, x) === t.id);
const noteState = (t) => NOTES.open.get(t.key) || NOTES.open.set(t.key, { draft: null, said: '' }).get(t.key);
const noteSub = (...kids) => h('div', { class: 'flex min-h-7 flex-wrap items-center gap-1.5 text-label-medium text-on-surface-variant' }, ...kids);
const scopeOf = (x) => (!x.in_use ? 'stopped' : ['repository', 'everyone'].includes(x.scope) ? x.scope : 'task');
const noteText = (kind, x) => (kind === 'words' ? x.meaning : x.body);

function openNoteItem(kind, id) {
  Tabs.open({ kind: 'noteitem', key: `noteitem:${kind}:${id}`, note: kind, id: String(id) });
}

async function refreshNotes() {
  const got = await Promise.all(NOTE_KINDS.map((k) => api.call(k.cmd, {}).catch(() => null)));
  const lists = Object.fromEntries(NOTE_KINDS.map((k, i) => [k.id, got[i]?.ok ? got[i][k.id] : []]));
  if (!got[0]?.ok && S.st?.words?.length) lists.words = S.st.words.map((w) => ({ word: w.term, meaning: w.meaning, readOnly: true }));
  const key = JSON.stringify(lists);
  if (key === NOTES.key) return;
  NOTES.key = key;
  NOTES.lists = lists;
  paintNoteKinds();
  for (const [k, s] of NOTES.open) if (s.draft == null && Layout.groupOf(S.layout, k)) Tabs.repaint(k);
}

function noteRead(kind, x) {
  if (kind === 'words') return [h('h1', { class: 'm-0 text-headline-small', text: x.word }), h('p', { class: 'm-0 text-body-large', text: x.meaning })];
  if (kind === 'learnings') {
    const scope = scopeOf(x);
    return [noteSub(M3.icon('lightbulb', { size: 16, cls: scope === 'stopped' ? '' : 'text-task' }), [x.from_address && `From ${x.from_address}`, MD.hm(x.at)].filter(Boolean).join(' · '),
      scope === 'stopped' ? M3.statusBadge({ role: 'neutral', label: 'not used', icon: null, small: true })
        : scope !== 'task' && M3.statusBadge({ role: 'success', label: `kept · ${scope === 'everyone' ? 'everyone' : 'this repository'}`, icon: null, small: true })),
    h('p', { class: `m-0 text-body-large${scope === 'stopped' ? ' text-on-surface-variant' : ''}`, text: x.body })];
  }
  const mine = !!x.advice;
  return [noteSub(M3.icon(mine ? 'person' : 'check_circle', { size: 16, cls: mine ? 'text-primary' : 'text-success-icon' }), [x.by, MD.hm(x.at)].filter(Boolean).join(' · '),
    mine && M3.statusBadge({ role: 'warn', label: 'your choice', icon: null, small: true })),
  h('h1', { class: 'm-0 text-title-large', text: x.what }), h('p', { class: 'm-0 text-body-large', text: x.reason }),
  mine && noteSub(M3.icon('smart_toy', { size: 14 }), `Advised: ${x.advice}`)];
}

function noteForm(t, x, s) {
  const box = M3.textField({ label: t.note === 'words' ? `Meaning of ${x.word}` : 'Learning', value: s.draft.text, rows: 3, grow: true, onInput: (v) => { s.draft.text = v; } });
  box.input.id = 'note-text';
  const opts = [scopeOf(x) === 'task' || !['repository', 'everyone'].includes(x.scope) ? { id: 'task', label: 'This task' } : null, x.repository && { id: 'repository', label: 'This repository' },
    { id: 'everyone', label: 'Everyone' }, { id: 'stopped', label: 'Not used' }].filter(Boolean);
  const scope = t.note === 'learnings' && withId(M3.connectedGroup({ label: 'Kept for', selected: s.draft.scope, options: opts, onChange: (id) => { s.draft.scope = id; } }), 'note-scope');
  return [t.note === 'words' && h('h1', { class: 'm-0 text-headline-small', text: x.word }), box,
    scope && h('div', { class: 'flex flex-col gap-1.5 text-label-medium text-on-surface-variant' }, 'Kept for', scope),
    h('p', { class: 'm-0 text-body-small text-on-surface-variant', text: 'Ctrl+S saves · Esc discards' }),
    h('p', { class: 'm-0 text-body-small text-error empty:hidden', role: 'alert', text: s.said })];
}

function paintNoteItem(t, host) {
  const x = noteItem(t), s = noteState(t);
  paintNoteKinds();
  if (!x) { host.replaceChildren(h('div', { class: 'empty', text: NOTES.key ? 'This note is not there any more.' : 'Reading the notes…' })); if (!NOTES.key) refreshNotes(); return; }
  const page = h('article', { class: 'mx-auto box-border flex w-full max-w-180 flex-col gap-4 px-6 py-5 font-sans text-on-surface', 'data-note': t.key },
    ...(s.draft != null ? noteForm(t, x, s) : noteRead(t.note, x)));
  page.addEventListener('keydown', (e) => {
    if (s.draft == null) return;
    if (e.key === 'Escape') { e.stopPropagation(); editNote(t, false); }
    if (e.key.toLowerCase() === 's' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); saveNote(t); }
  });
  host.replaceChildren(h('div', { class: 'flex min-h-0 flex-1', 'data-note-row': '' }, h('div', { class: 'min-h-0 flex-1 overflow-y-auto', 'data-notes-scroll': '' }, page), noteComments(t)));
  host.querySelector('textarea')?.focus();
}

const noteTabOf = (key) => { const [, note, ...id] = key.split(':'); return { key, note, id: id.join(':') }; };
const noteWhere = (t) => (t.note === 'words' ? `the Dictionary word "${t.id}"`
  : `the ${t.note === 'learnings' ? 'learning' : 'decision'} "${(noteItem(t) ? noteName(t.note, noteItem(t)) : t.id).slice(0, 40)}"`);
const noteComments = (t) => pageComments(`note:${t.note}:${t.id}`, t.key, noteWhere(t));
const notePill = (t, words, anchor, box) => selectionPill([COPY(words),
  { id: 'comment', icon: 'add_comment', label: 'Add comment', onClick: () => commentAt({ file: `note:${t.note}:${t.id}`, line: 1, key: t.key, where: noteWhere(t) }, words, anchor, box) },
  { id: 'ask', icon: 'reply', label: 'Ask in chat', split: true, onClick: () => askInline(anchor, box, `note:${t.note}:${t.id}`, words) }], anchor, box, `note|${t.key}|${words}`);
function paintNoteComments() {
  for (const row of document.querySelectorAll('[data-note-row]')) {
    const page = row.querySelector('[data-note]');
    row.querySelector(':scope > aside')?.remove();
    const side = page && noteComments(noteTabOf(page.dataset.note));
    if (side) row.append(side);
  }
}

function editNote(t, on) {
  const x = noteItem(t), s = noteState(t);
  Object.assign(s, { draft: on && x ? { text: noteText(t.note, x), scope: t.note === 'learnings' ? scopeOf(x) : null } : null, said: '' });
  Tabs.repaint(t.key);
}
const noteDirty = (t) => { const x = noteItem(t), d = NOTES.open.get(t.key)?.draft;
  return !!x && !!d && (d.text.trim() !== noteText(t.note, x) || (t.note === 'learnings' && d.scope !== scopeOf(x))); };

function scopeCalls(x, want) {
  const was = scopeOf(x);
  if (want === was) return [];
  if (want === 'stopped') return [['learning_do', { id: x.id, action: 'stop' }]];
  return [was === 'stopped' && ['learning_do', { id: x.id, action: 'keep' }], want !== 'task' && ['learning_do', { id: x.id, action: 'keep', scope: want }]].filter(Boolean);
}

async function saveNote(t) {
  const x = noteItem(t), s = noteState(t), d = s.draft;
  if (!x || !d) return;
  const text = d.text.trim();
  const calls = t.note === 'words' ? [text !== x.meaning && ['word_do', { word: x.word, action: 'change', meaning: text }]]
    : [text !== x.body && ['learning_do', { id: x.id, action: 'edit', body: text }], ...scopeCalls(x, d.scope)];
  for (const [cmd, args] of calls.filter(Boolean)) {
    const r = await api.call(cmd, args).catch((e) => ({ ok: false, status: e.message }));
    if (!r?.ok) { s.said = `Not saved: ${r?.error || r?.status || 'it could not be written.'}`; Tabs.repaint(t.key); return; }
  }
  Object.assign(s, { draft: null, said: '' });
  status('Saved.', 'ok');
  NOTES.key = '';
  await refreshNotes();
  Tabs.repaint(t.key);
}

Tabs.register('noteitem', { view: 'notes', glyph: 'sticky_note_2', name: (t) => { const x = noteItem(t); return x ? noteName(t.note, x).slice(0, 40) : noteKind(t.note)?.label || 'Note'; },
  title: (t) => `${noteKind(t.note)?.label}: ${noteItem(t) ? noteName(t.note, noteItem(t)) : t.id}`, icon: (t) => M3.icon(noteKind(t.note)?.icon || 'sticky_note_2', { size: 16 }),
  paint: (t, { host }) => paintNoteItem(t, host), dirty: noteDirty, reveal: () => setLayout({ ...S.layout, activity: 'notes', sideOpen: true }) });
Tabs.action({ id: 'noteitem-edit-spot', kind: 'noteitem', place: 'edit', when: (t) => t.note !== 'decisions' && !!noteItem(t) && !noteItem(t).readOnly,
  edit: (t) => ({ id: 'noteitem', label: t.note === 'words' ? 'Edit this word' : 'Edit this learning', editing: noteState(t).draft != null, saveTitle: 'Save (ctrl+s)',
    onEdit: () => editNote(t, true), onSave: () => saveNote(t), menu: [{ value: 'noteitem-discard', icon: 'undo', label: 'Discard', shortcut: 'Esc', onClick: () => editNote(t, false) }] }) });

function openWordForm() {
  const said = dialogError('word-error'), ready = () => { said.textContent = ''; save.disabled = !(word.input.value.trim() && meaning.input.value.trim()); };
  const word = dialogField('word-name', { label: 'Word', maxlength: '60', onInput: ready });
  const meaning = dialogField('word-meaning', { label: 'Meaning', rows: 3, maxlength: '500', onInput: ready });
  const save = withId(M3.button({ label: 'Add', disabled: true, onClick: () => submit() }), 'word-save');
  const submit = async () => {
    save.disabled = true;
    const r = await api.call('word_do', { word: word.input.value, action: 'add', meaning: meaning.input.value }).catch((e) => ({ ok: false, status: e.message }));
    if (!r?.ok) { said.textContent = r?.error || r?.status || 'Not added.'; return; }
    d.closeDialog();
    status(r.status, 'ok');
    NOTES.key = '';
    refreshNotes();
  };
  const d = M3.dialog({ icon: 'spellcheck', headline: 'Add a word', body: 'Running sessions get it at their next message.', onClose: () => d.remove(),
    actions: [M3.button({ label: 'Cancel', variant: 'text', onClick: () => d.closeDialog() }), save] });
  d.panel.lastChild.before(h('div', { class: 'flex flex-col gap-3' }, word, meaning, said));
  withId(d.panel, 'word-box');
  d.openDialog();
  word.input.focus();
}

const wordAdd = () => withId(M3.iconButton({ icon: 'add', label: 'Add a word', size: 28, onClick: (e) => { e.stopPropagation(); openWordForm(); } }), 'word-add', { class: 'add' });
const noteSections = NOTE_KINDS.map((k) => h('section', { class: 'group', 'data-group': `notes:${k.id}` },
  h('div', { class: 'side-title' }, M3.pressMorph(h('button', { class: 'fold', 'aria-expanded': 'true' }, h('span', { class: 'arrow' }), h('span', { class: 'fold-name', text: k.label }), h('span', { class: 'fold-sum' }))),
    k.id === 'words' && wordAdd()),
  h('div', { class: 'fold-body pane-body' }, h('div', { class: 'fold-inner plain-list', 'data-empty': 'Nothing saved yet.', id: `grp-notes-${k.id}` }))));
$('#side-scroll .group[data-group="taskdocs"]').after(...noteSections);
function paintNoteKinds() {
  const on = Tabs.active()?.kind === 'noteitem' ? Tabs.active() : null;
  for (const k of NOTE_KINDS) {
    const rows = NOTES.lists[k.id] || [];
    foldSum(`notes:${k.id}`, rows.length ? `${rows.length}` : '', true, rows.length);
    sideList($(`#grp-notes-${k.id}`), { label: k.label, selected: on?.note === k.id ? on.id : null, onPick: (id) => openNoteItem(k.id, id),
      items: rows.map((x) => ({ id: noteKeyOf(k.id, x), label: noteName(k.id, x), icon: k.id === 'learnings' && !x.in_use ? 'block' : k.icon })) });
  }
}
paintNoteKinds();
noteSections.forEach((s) => Panes.adopt(s));

addEventListener('DOMContentLoaded', () => refreshNotes());
addEventListener('focus', () => refreshNotes());
