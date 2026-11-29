'use strict';
// The task's docs and notes, as the engine's tools write them (<group>/docs/<slug>.md with docs/index.json, and notes.jsonl; bridge
// taskdocs_*, notes_*): two sections of the Notes part. Docs are listed (title, who, when) and a click opens one in an editor tab, the
// markdown drawn with its Mermaid, an Edit toggle showing the source; + makes one. Task notes are listed, task-wide or on a file's
// line (a click on those opens the file at the line, a marker sits in the margin); + makes one, and the editor menu's Add note does
// the same on a line; a note is marked done or deleted. note:n4 and doc:the-slug in the chat open them (refs.js). The lists are read
// again every few seconds, so what agents add shows without a reload. Loaded after refs.js and comments.js.

const TD = { docs: [], notes: [], key: '', open: new Map(), lines: new Map(), seen: null, naming: false, adding: false, timer: 0 };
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
  if (key === TD.key) return;  // nothing new: nothing is drawn again, so what is being typed stays
  TD.key = key;
  const was = new Map(TD.docs.map((x) => [x.slug, JSON.stringify(x)]));
  TD.docs = d.docs;
  TD.notes = n.notes;
  for (const [slug, s] of TD.open) if (s.draft == null && was.get(slug) !== JSON.stringify(tdDoc(slug))) s.text = null;  // changed elsewhere: read again
  const fresh = TD.seen ? d.docs.filter((x) => ['report', 'plan'].includes(x.kind) && !TD.seen.has(x.slug)) : [];
  TD.seen = new Set(d.docs.map((x) => x.slug));
  for (const x of fresh) openBeside({ kind: 'taskdoc', key: `taskdoc:${x.slug}`, slug: x.slug });  // an agent's new report or plan
  paintTaskDocs();
  paintReviewComments();  // the notes' marks in the editors' margins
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
  // a note row holds its own Done and Delete, so it is a row of buttons rather than one option of a list
  keyed($('#grp-tasknotes'), [TD.notes, TD.adding], () => [TD.adding ? noteAdding() : null,
    TD.notes.map((n) => { const done = n.status === 'done';
      return h('div', { class: 'note-row mx-2 flex h-7 shrink-0 items-center gap-2 rounded-full pl-3 font-sans text-label-large', 'data-note': n.id, 'data-status': n.status, title: `${n.id}: ${n.body}` },
        M3.icon(done ? 'task_alt' : 'sticky_note_2', { size: 18, cls: done ? 'text-success-icon' : 'text-warn-icon' }),
        h('button', { type: 'button', class: `min-w-0 flex-1 cursor-pointer truncate border-0 bg-transparent p-0 text-left font-sans text-label-large ${done ? 'text-on-surface-variant line-through' : 'text-on-surface'}`, text: n.body.split('\n')[0], onclick: () => openNote(n.id) }),
        n.file ? h('span', { class: `${dim} font-mono`, text: `${n.file.split('/').pop()}:${n.line}` }) : null,
        M3.iconButton({ icon: done ? 'undo' : 'check', label: done ? 'Open it again' : 'It is dealt with', onClick: () => noteAct(n.id, done ? 'reopen' : 'done') }),
        M3.iconButton({ icon: 'close', label: 'Delete the note', onClick: () => noteAct(n.id, 'delete') })); }),
    TD.notes.length || TD.adding ? null : h('div', { class: 'quiet pad-none', text: 'None yet: + makes one.' })]);
}

// + on Docs: the title asked in place; Enter makes the doc and opens it for writing, Esc gives up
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
    if (!r?.ok) { status(`✗ ${r?.error || 'The doc was not kept.'}`, 'bad'); return; }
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
    if (!r?.ok) { status(`✗ ${r?.error || 'The note was not kept.'}`, 'bad'); return; }
    TD.adding = false;
    TD.key = '';
    await refreshTaskDocs();
    status(`✓ Note ${r.note.id} added.`, 'ok');
  });
  requestAnimationFrame(() => box.focus());
  return box;
}
async function noteAct(id, action) {
  const r = await api.call('note_do', { id, action });
  if (!r?.ok) { status(`✗ ${r?.error || 'That did not work.'}`, 'bad'); return; }
  TD.key = '';
  refreshTaskDocs();
}

// a note's link or click: a note on a line opens the file there; a note with no file is lit in the Notes part
function openNote(id, how = {}) {
  const n = TD.notes.find((x) => x.id === id);
  if (!n) return status(`✗ Note ${id} is not there.`, 'bad');
  if (n.file) openFileBeside(n.file, n.line, null, how);
  else {
    setLayout({ ...S.layout, activity: 'notes', sideOpen: true });
    requestAnimationFrame(() => { const row = $(`#grp-tasknotes [data-note="${id}"]`); if (row) lightUp(row); });
  }
  status(`${n.id}${n.file ? ` (${n.file}:${n.line})` : ''}: ${n.body}`);
}

// ---- a doc's tab: rendered markdown with its Mermaid, or its source to write, Save and Cancel ----------------------------------
// how: opened from a link (refs.js openRef), so beside the chat, maybe in the background
function openDoc(slug, edit = false, how = null) {
  if (!tdDoc(slug)) return status(`✗ Doc ${slug} is not there.`, 'bad');
  TD.open.set(slug, { edit, draft: null, said: '' });
  const tab = { kind: 'taskdoc', key: `taskdoc:${slug}`, slug };
  return how ? openBeside(tab, how) : Tabs.open(tab);
}
// The doc's floating actions: its comments on and off, and Edit, which turns in place into Save and Cancel
const tdState = (t) => TD.open.get(t.slug);
Tabs.action({ id: 'taskdoc-comments', kind: 'taskdoc', place: 'float', group: 'view', order: 10, when: (t) => tdState(t)?.text != null && tdState(t).draft == null,
  icon: (t) => (tdState(t).comments ? 'comment' : 'visibility'), title: (t) => (tdState(t).comments ? 'Comments: click for the preview' : 'Preview: click for the comments'),
  run: (t) => { tdState(t).comments = !tdState(t).comments; Tabs.repaint(`taskdoc:${t.slug}`); } });
Tabs.action({ id: 'taskdoc-edit', kind: 'taskdoc', place: 'float', group: 'edit', order: 20, icon: 'edit', title: 'Edit this doc', when: (t) => tdState(t)?.text != null && tdState(t).draft == null, run: (t) => editDoc(t.slug, true) });
Tabs.action({ id: 'taskdoc-cancel', kind: 'taskdoc', place: 'float', group: 'edit', order: 20, icon: 'close', title: 'Cancel: drop the edits (Esc)', when: (t) => tdState(t)?.draft != null, run: (t) => editDoc(t.slug, false) });
Tabs.action({ id: 'taskdoc-save', kind: 'taskdoc', place: 'float', group: 'edit', order: 21, icon: 'check', variant: 'filled', title: 'Save (ctrl+s)', when: (t) => tdState(t)?.draft != null, run: (t) => saveDoc(t.slug) });
// the doc's markdown lines, read only, with the user's comments under their lines (Add comment is on the right-click menu)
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
    Tabs.repaint(`taskdoc:${t.slug}`);  // the tab's actions (Edit) know the text is there now
    return;
  }
  if (s.draft != null) { host.replaceChildren(h('div', { class: 'flex min-h-0 flex-1 flex-col' }, docWriter(t.slug, s))); return; }
  if (s.comments) { host.replaceChildren(h('div', { class: 'flex min-h-0 flex-1 flex-col' }, await docLines(t.slug, s.text))); return; }
  const d = tdDoc(t.slug);
  const page = h('div', { class: 'fv-md md min-h-0 flex-1 overflow-auto' }, h('div', { class: 'doc-meta mb-2 font-sans text-label-small text-on-surface-variant', text: d ? `${tdWho(d.by)} · ${tdWhen(d.at)}${d.updated_by ? ` · changed by ${tdWho(d.updated_by)} ${tdWhen(d.updated_at)}` : ''}` : '' }),
    MD.markdown(s.text).map((n) => Files.dom(n)));
  host.replaceChildren(h('div', { class: 'flex min-h-0 flex-1 flex-col' }, page));
  Figure.drawAll(page);  // its Mermaid fences: pictures, and boards for the four types
}
function docWriter(slug, s) {
  const text = h('textarea', { class: 'fv-edit', spellcheck: 'false', wrap: 'soft', 'aria-label': `The text of the doc ${slug}` });
  text.value = s.draft;
  text.addEventListener('input', () => { s.draft = text.value; });
  text.addEventListener('keydown', (e) => {
    const save = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's';
    if (save || e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (save) saveDoc(slug); else editDoc(slug, false); }
  });
  requestAnimationFrame(() => text.focus({ preventScroll: true }));
  return h('form', { class: 'fv fv-form', 'aria-label': `Edit the doc ${slug}`, onsubmit: (e) => { e.preventDefault(); saveDoc(slug); } },
    h('div', { class: 'fv-body fv-edit-box' }, text),
    h('div', { class: 'fv-foot' }, h('span', { class: 'fv-said-line bad', role: 'alert', text: s.said || '' })));  // Save and Cancel float on the page
}
function editDoc(slug, on) {
  const s = TD.open.get(slug);
  Object.assign(s, { draft: on ? s.text : null, said: '' });
  Tabs.repaint(`taskdoc:${slug}`);
}
async function saveDoc(slug) {
  const s = TD.open.get(slug);
  if (s?.draft == null) return;
  const r = await api.call('taskdoc_save', { slug, text: s.draft });
  if (!r?.ok) { s.said = `Not saved: ${r?.error || 'it could not be written.'}`; Tabs.repaint(`taskdoc:${slug}`); return; }
  Object.assign(s, { text: s.draft, draft: null, said: '' });
  status(`✓ Saved ${slug}.`, 'ok');
  Tabs.repaint(`taskdoc:${slug}`);
  TD.key = '';
  refreshTaskDocs();
}

Tabs.register('taskdoc', { view: 'taskdoc', glyph: 'article', name: (t) => tdDoc(t.slug)?.title || t.slug, title: (t) => `The doc ${t.slug}`, icon: () => Files.iconFor('doc.md'), paint: (t, { host }) => paintDocTab(t, host),
  reveal: () => setLayout({ ...S.layout, activity: 'notes', sideOpen: true }) });

addEventListener('DOMContentLoaded', () => {
  for (const [id, f] of [['taskdoc-add', () => { TD.naming = !TD.naming; paintTaskDocs(); }], ['tasknote-add', () => { TD.adding = !TD.adding; paintTaskDocs(); }]]) {
    const b = $(`#${id}`);
    b.append(M3.icon('add', { size: 18 }));
    b.addEventListener('click', (e) => { e.stopPropagation(); f(); });
  }
  REFS.open.note = openNote;  // the chat's note:n4 and doc:the-slug
  REFS.open.doc = (slug, how) => openDoc(slug, false, how);
  Panes.reloads(['taskdocs', 'tasknotes'], refreshTaskDocs);
  refreshTaskDocs();
  TD.timer = setInterval(refreshTaskDocs, 3000);
});
