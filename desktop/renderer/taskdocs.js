'use strict';

const TD = { docs: [], notes: [], key: '', open: new Map(), lines: new Map(), seen: null, naming: false, adding: false };
const tdWho = (by) => (by === 'user' ? 'You' : String(by).replace(/^(agent|reviewer):/, ''));
const tdWhen = (at) => String(at || '').slice(5, 16).replace('T', ' ');
const tdDoc = (slug) => TD.docs.find((d) => d.slug === slug);

async function refreshTaskDocs() {
  if (document.hidden) return;
  const [d, n] = await Promise.all([api.call('taskdocs_list', {}), api.call('notes_list', {})]);
  Panes.said('taskdocs', d?.ok ? null : d?.error || 'Could not read the docs.');
  Panes.said('tasknotes', n?.ok ? null : n?.error || 'Could not read the notes.');
  if (!d?.ok || !n?.ok) return;
  const key = JSON.stringify([d.docs, n.notes]);
  if (key === TD.key) return;
  TD.key = key;
  const was = new Map(TD.docs.map((x) => [x.slug, JSON.stringify(x)]));
  TD.docs = d.docs;
  TD.notes = n.notes;
  for (const [slug, s] of TD.open) if (s.draft == null && was.get(slug) !== JSON.stringify(tdDoc(slug))) s.text = null;
  const fresh = TD.seen ? d.docs.filter((x) => ['report', 'plan'].includes(x.kind) && !TD.seen.has(x.slug)) : [];
  TD.seen = new Set(d.docs.map((x) => x.slug));
  for (const x of fresh) openBeside({ kind: 'taskdoc', key: `taskdoc:${x.slug}`, slug: x.slug });
  paintTaskDocs();
  paintReviewComments();
  for (const t of TD.open.keys()) Tabs.repaint(`taskdoc:${t}`);
}

function paintTaskDocs() {
  foldSum('taskdocs', TD.docs.length ? plural(TD.docs.length, 'doc') : '', true, TD.docs.length);
  const openNotes = TD.notes.filter((n) => n.status !== 'done');
  foldSum('tasknotes', openNotes.length ? `${openNotes.length} open` : '', true, openNotes.length);
  const shown = Tabs.active()?.kind === 'taskdoc' ? Tabs.active().slug : null, dim = 'shrink-0 text-label-small text-on-surface-variant';
  keyed($('#grp-taskdocs'), [TD.docs, TD.naming, shown], () => [TD.naming ? docNaming() : null,
    TD.docs.length ? M3.list({ label: 'Docs', selected: shown, onSelect: (slug) => openDoc(slug), items: TD.docs.map((d) => ({ id: d.slug, label: d.title, icon: 'description',
      title: `${d.title}${d.summary ? `: ${d.summary}` : ''}`, trailing: h('span', { class: dim, text: `${tdWho(d.updated_by || d.by)} · ${tdWhen(d.updated_at || d.at)}` }) })) })
      : TD.naming ? null : h('div', { class: 'quiet pad-none', text: 'None yet: + makes one.' })]);
  keyed($('#grp-tasknotes'), [TD.notes, TD.adding], () => [TD.adding ? noteAdding() : null,
    TD.notes.map((n) => { const done = n.status === 'done';
      return h('div', { class: 'note-row mx-2 flex h-7 shrink-0 items-center gap-2 rounded-full pl-3 font-sans text-label-large', 'data-note': n.id, 'data-status': n.status, title: `${n.id}: ${n.body}` },
        M3.icon(done ? 'task_alt' : 'sticky_note_2', { size: 18, cls: done ? 'text-success-icon' : 'text-warn-icon' }),
        M3.pressMorph(h('button', { type: 'button', class: `state-layer min-w-0 flex-1 cursor-pointer truncate border-0 bg-transparent p-0 text-left font-sans text-label-large ${done ? 'text-on-surface-variant line-through' : 'text-on-surface'}`, text: n.body.split('\n')[0], onclick: () => openNote(n.id) })),
        n.file ? h('span', { class: `${dim} font-mono`, text: `${n.file.split('/').pop()}:${n.line}` }) : null,
        M3.iconButton({ icon: done ? 'undo' : 'check', label: done ? 'Open it again' : 'It is dealt with', onClick: () => noteAct(n.id, done ? 'reopen' : 'done') }),
        M3.iconButton({ icon: 'close', label: 'Delete the note', onClick: () => noteAct(n.id, 'delete') })); }),
    TD.notes.length || TD.adding ? null : h('div', { class: 'quiet pad-none', text: 'None yet: + makes one.' })]);
}

function docNaming() {
  const input = h('input', { class: 'mx-2 my-1 h-6.5 rounded-md border border-edge bg-ground px-2 text-ink outline-none focus:border-teal', type: 'text', spellcheck: 'false', autocomplete: 'off', 'aria-label': 'Title of the new doc', placeholder: 'Title of the doc' });
  input.addEventListener('keydown', async (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') { TD.naming = false; paintTaskDocs(); return; }
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const title = input.value.trim();
    if (!title) return;
    const r = await api.call('taskdoc_add', { title, text: `# ${title}\n\n` });
    if (!r?.ok) { status(r?.error || 'The doc was not kept.', 'bad'); return; }
    TD.naming = false;
    TD.key = '';
    await refreshTaskDocs();
    openDoc(r.doc.slug, true);
  });
  requestAnimationFrame(() => input.focus());
  return input;
}
function noteAdding() {
  const box = h('textarea', { class: 'rv-in mx-2 my-1', rows: 2, placeholder: 'A note for this task. Enter adds it', 'aria-label': 'New note' });
  box.addEventListener('keydown', async (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') { TD.adding = false; paintTaskDocs(); return; }
    if (e.key !== 'Enter' || e.shiftKey) return;
    e.preventDefault();
    const body = box.value.trim();
    if (!body) return;
    const r = await api.call('note_add', { body });
    if (!r?.ok) { status(r?.error || 'The note was not kept.', 'bad'); return; }
    TD.adding = false;
    TD.key = '';
    await refreshTaskDocs();
    status(`Note ${r.note.id} added.`, 'ok');
  });
  requestAnimationFrame(() => box.focus());
  return box;
}
async function noteAct(id, action) {
  const r = await api.call('note_do', { id, action });
  if (!r?.ok) { status(r?.error || 'That did not work.', 'bad'); return; }
  TD.key = '';
  refreshTaskDocs();
}

function openNote(id, how = {}) {
  const n = TD.notes.find((x) => x.id === id);
  if (!n) return status('This note is not there any more', 'bad');
  if (n.file) openFileBeside(n.file, n.line, null, how);
  else {
    setLayout({ ...S.layout, activity: 'notes', sideOpen: true });
    requestAnimationFrame(() => { const row = $(`#grp-tasknotes [data-note="${id}"]`); if (row) lightUp(row); });
  }
  status(`${n.id}${n.file ? ` (${n.file}:${n.line})` : ''}: ${n.body}`);
}

function openDoc(slug, edit = false, how = null) {
  if (!tdDoc(slug)) return status('This doc is not there any more', 'bad');
  TD.open.set(slug, { edit, draft: null, said: '' });
  const tab = { kind: 'taskdoc', key: `taskdoc:${slug}`, slug };
  return how ? openBeside(tab, how) : Tabs.open(tab);
}
const tdState = (t) => TD.open.get(t.slug);
Tabs.action({ id: 'taskdoc-comments', kind: 'taskdoc', place: 'float', group: 'view', order: 10, when: (t) => tdState(t)?.text != null && tdState(t).draft == null,
  icon: (t) => (tdState(t).comments ? 'comment' : 'visibility'), title: (t) => (tdState(t).comments ? 'Comments: click for the preview' : 'Preview: click for the comments'),
  run: (t) => { tdState(t).comments = !tdState(t).comments; Tabs.repaint(`taskdoc:${t.slug}`); } });
Tabs.action({ id: 'taskdoc-edit', kind: 'taskdoc', place: 'float', group: 'edit', order: 20, icon: 'edit', title: 'Edit this doc', when: (t) => tdState(t)?.text != null && tdState(t).draft == null, run: (t) => editDoc(t.slug, true) });
Tabs.action({ id: 'taskdoc-cancel', kind: 'taskdoc', place: 'float', group: 'edit', order: 20, icon: 'close', title: 'Cancel: drop the edits (Esc)', when: (t) => tdState(t)?.draft != null, run: (t) => editDoc(t.slug, false) });
Tabs.action({ id: 'taskdoc-save', kind: 'taskdoc', place: 'float', group: 'edit', order: 21, icon: 'check', variant: 'filled', title: 'Save (ctrl+s)', when: (t) => tdState(t)?.draft != null, run: (t) => saveDoc(t.slug) });
async function docLines(slug, text) {
  if (!TD.lines.has(slug)) {
    const monaco = await Editor.load(), el = h('div', { class: 'code-host' });
    const code = monaco.editor.create(el, { ...Editor.OPTIONS, readOnly: true, glyphMargin: true });
    watchComments(code, () => ({ names: [`doc:${slug}`], side: 'new' }));
    TD.lines.set(slug, { el, code });
  }
  const { el, code } = TD.lines.get(slug);
  if (code.getValue() !== text) code.setValue(text);
  paintReviewComments();
  return h('div', { class: 'relative min-h-0 flex-1' }, el);
}
async function paintDocTab(t, host) {
  paintTaskDocs();
  const s = TD.open.get(t.slug) || TD.open.set(t.slug, { edit: false, draft: null, said: '' }).get(t.slug);
  if (s.text == null) {
    host.replaceChildren(h('div', { class: 'empty', text: 'Reading the doc…' }));
    const r = await api.call('taskdoc_read', { slug: t.slug });
    if (!r?.ok) { host.replaceChildren(h('div', { class: 'empty', text: r?.error || 'That doc is not there.' })); return; }
    s.text = r.text;
    if (s.edit) s.draft = r.text;
    Tabs.repaint(`taskdoc:${t.slug}`);
    return;
  }
  const d = tdDoc(t.slug), title = titleLine(d?.title || t.slug, (to) => renameDoc(t.slug, to));
  if (s.naming) { s.naming = false; requestAnimationFrame(() => title.querySelector('input')?.select()); }
  if (s.draft != null) { host.replaceChildren(h('div', { class: 'flex min-h-0 flex-1 flex-col' }, title, docWriter(t.slug, s))); return; }
  if (s.comments) { host.replaceChildren(h('div', { class: 'flex min-h-0 flex-1 flex-col' }, await docLines(t.slug, s.text))); return; }
  const page = h('div', { class: 'fv-md md min-h-0 flex-1 overflow-auto' }, h('div', { class: 'doc-meta mb-2 font-sans text-label-small text-on-surface-variant', text: d ? `${tdWho(d.by)} · ${tdWhen(d.at)}${d.updated_by ? ` · changed by ${tdWho(d.updated_by)} ${tdWhen(d.updated_at)}` : ''}` : '' }),
    MD.markdown(s.text).map((n) => Files.dom(n)));
  host.replaceChildren(h('div', { class: 'flex min-h-0 flex-1 flex-col' }, title, page));
  Figure.drawAll(page);
}
function docWriter(slug, s) {
  if (!s.writer) {
    s.box = h('div', { class: 'min-h-0 flex-1 overflow-hidden' });
    s.writer = Editor.writer(s.box, s.draft, { label: `The text of the doc ${slug}`, onChange: (text) => { s.draft = text; }, onSave: () => saveDoc(slug), onRevert: () => editDoc(slug, false) });
  }
  return h('div', { class: 'flex min-h-0 flex-1 flex-col', 'aria-label': `Edit the doc ${slug}` }, s.box,
    h('div', { class: 'fv-foot' }, h('span', { class: 'fv-said-line bad', role: 'alert', text: s.said || '' })));
}
const endWriting = (s) => { s.writer?.dispose(); s.writer = s.box = null; };
function editDoc(slug, on) {
  const s = TD.open.get(slug);
  endWriting(s);
  Object.assign(s, { draft: on ? s.text : null, said: '' });
  Tabs.repaint(`taskdoc:${slug}`);
}
async function saveDoc(slug) {
  const s = TD.open.get(slug);
  if (s?.draft == null) return;
  const r = await api.call('taskdoc_save', { slug, text: s.draft });
  if (!r?.ok) { s.said = `Not saved: ${r?.error || 'it could not be written.'}`; Tabs.repaint(`taskdoc:${slug}`); return; }
  endWriting(s);
  Object.assign(s, { text: s.draft, draft: null, said: '' });
  Tabs.repaint(`taskdoc:${slug}`);
  TD.key = '';
  refreshTaskDocs();
}

async function renameDoc(slug, title) {
  const r = await api.call('taskdoc_rename', { slug, title });
  if (!r?.ok) { status(r?.error || 'The doc was not renamed.', 'bad'); return; }
  TD.key = '';
  await refreshTaskDocs();
}
async function removeDoc(slug) {
  const r = await api.call('taskdoc_remove', { slug });
  if (!r?.ok) { status(r?.error || 'The doc was not deleted.', 'bad'); return; }
  const at = Layout.groupOf(S.layout, `taskdoc:${slug}`);
  if (at) setLayout(Layout.close(S.layout, at.id, `taskdoc:${slug}`));
  TD.lines.get(slug)?.code.dispose();
  TD.lines.delete(slug);
  TD.open.delete(slug);
  TD.key = '';
  await refreshTaskDocs();
  status('The doc went to ai_sloth\'s backups folder.', 'ok');
}

Tabs.register('taskdoc', { view: 'taskdoc', glyph: 'article', name: (t) => tdDoc(t.slug)?.title || t.slug, title: (t) => `The doc ${t.slug}`, icon: () => Files.iconFor('doc.md'), paint: (t, { host }) => paintDocTab(t, host),
  reveal: () => setLayout({ ...S.layout, activity: 'notes', sideOpen: true }) });

addEventListener('DOMContentLoaded', () => {
  for (const [id, f] of [['taskdoc-add', () => { TD.naming = !TD.naming; paintTaskDocs(); }], ['tasknote-add', () => { TD.adding = !TD.adding; paintTaskDocs(); }]]) {
    const b = $(`#${id}`);
    b.append(M3.icon('add', { size: 18 }));
    b.addEventListener('click', (e) => { e.stopPropagation(); f(); });
  }
  $('#grp-taskdocs').addEventListener('contextmenu', (e) => {
    const row = e.target.closest('[data-id]'), d = row && tdDoc(row.dataset.id);
    if (d) rowMenu(e, row, `Actions on ${d.title}`, [{ value: 'rename', label: 'Rename', icon: 'edit', onClick: () => { openDoc(d.slug); TD.open.get(d.slug).naming = true; } },
      { value: 'delete', label: 'Delete', icon: 'delete', onClick: () => confirmDelete(d.title, 'It goes to ai_sloth\'s backups folder, out of the task\'s folder; nothing is erased.', () => removeDoc(d.slug)) }]);
  });
  REFS.open.note = openNote;
  REFS.open.doc = (slug, how) => openDoc(slug, false, how);
  Panes.reloads(['taskdocs', 'tasknotes'], refreshTaskDocs);
  refreshTaskDocs();
});
