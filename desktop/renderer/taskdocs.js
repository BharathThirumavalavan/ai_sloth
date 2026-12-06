'use strict';

const TD = { docs: [], key: '', open: new Map(), lines: new Map(), seen: null, naming: false };
const tdWho = (by) => (by === 'user' ? 'You' : String(by).replace(/^(agent|reviewer):/, ''));
const tdWhen = (at) => String(at || '').slice(5, 16).replace('T', ' ');
const tdDoc = (slug) => TD.docs.find((d) => d.slug === slug);

async function refreshTaskDocs() {
  if (document.hidden) return;
  const d = await api.call('taskdocs_list', {});
  Panes.said('taskdocs', d?.ok ? null : d?.error || 'Could not read the docs.');
  if (!d?.ok) return;
  const key = JSON.stringify(d.docs);
  if (key === TD.key) return;
  TD.key = key;
  const was = new Map(TD.docs.map((x) => [x.slug, JSON.stringify(x)]));
  TD.docs = d.docs;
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
  const shown = Tabs.active()?.kind === 'taskdoc' ? Tabs.active().slug : null, dim = 'shrink-0 text-label-small text-on-surface-variant';
  keyed($('#grp-taskdocs'), [TD.docs, TD.naming, shown], () => [TD.naming ? docNaming() : null,
    TD.docs.length ? M3.list({ label: 'Docs', selected: shown, onSelect: (slug) => openDoc(slug), items: TD.docs.map((d) => ({ id: d.slug, label: d.title, icon: 'description',
      title: `${d.title}${d.summary ? `: ${d.summary}` : ''}`, trailing: h('span', { class: dim, text: `${tdWho(d.updated_by || d.by)} · ${tdWhen(d.updated_at || d.at)}` }) })) })
      : TD.naming ? null : h('div', { class: 'quiet pad-none', text: 'None yet: + makes one.' })]);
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
function openDoc(slug, edit = false, how = null) {
  if (!tdDoc(slug)) return status('This doc is not there any more', 'bad');
  TD.open.set(slug, { edit, draft: null, said: '' });
  const tab = { kind: 'taskdoc', key: `taskdoc:${slug}`, slug };
  return how ? openBeside(tab, how) : Tabs.open(tab);
}
const tdState = (t) => TD.open.get(t.slug);
Tabs.action({ id: 'taskdoc-comments', kind: 'taskdoc', place: 'float', group: 'view', order: 10, icon: 'rate_review', when: (t) => tdState(t)?.text != null && tdState(t).draft == null, pressed: (t) => !!tdState(t).comments,
  title: (t) => (tdState(t).comments ? 'Comments: on, each line\'s comments show under it. Click for the page' : 'Comments: click to see and add comments on lines'),
  run: (t) => { tdState(t).comments = !tdState(t).comments; Tabs.repaint(`taskdoc:${t.slug}`); } });
const askRemoveDoc = (slug) => confirmDelete(tdDoc(slug)?.title || slug, 'It goes to ai_sloth\'s backups folder, out of the task\'s folder; nothing is erased.', () => removeDoc(slug));
Tabs.action({ id: 'taskdoc-edit-spot', kind: 'taskdoc', place: 'edit', when: (t) => tdState(t)?.text != null,
  edit: (t) => ({ id: 'taskdoc', label: 'Edit this doc', editing: tdState(t).draft != null, saveTitle: 'Save (ctrl+s)', onEdit: () => editDoc(t.slug, true), onSave: () => saveDoc(t.slug),
    menu: [{ value: 'taskdoc-discard', icon: 'undo', label: 'Discard', shortcut: 'Esc', onClick: () => editDoc(t.slug, false) }, 'divider', { value: 'taskdoc-delete', icon: 'delete', label: 'Delete', onClick: () => askRemoveDoc(t.slug) }] }) });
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
  if (s.comments) { host.replaceChildren(h('div', { class: 'flex min-h-0 flex-1 flex-col' }, title, await docLines(t.slug, s.text))); return; }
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
  const add = $('#taskdoc-add');
  add.append(M3.icon('add', { size: 18 }));
  add.addEventListener('click', (e) => { e.stopPropagation(); TD.naming = !TD.naming; paintTaskDocs(); });
  $('#grp-taskdocs').addEventListener('contextmenu', (e) => {
    const row = e.target.closest('[data-id]'), d = row && tdDoc(row.dataset.id);
    if (d) rowMenu(e, row, `Actions on ${d.title}`, [{ value: 'rename', label: 'Rename', icon: 'edit', onClick: () => { openDoc(d.slug); TD.open.get(d.slug).naming = true; } },
      { value: 'delete', label: 'Delete', icon: 'delete', onClick: () => askRemoveDoc(d.slug) }]);
  });
  REFS.open.doc = (slug, how) => openDoc(slug.split('#')[0], false, how);
  Panes.reloads(['taskdocs'], refreshTaskDocs);
  refreshTaskDocs();
});
