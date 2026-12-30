'use strict';

const TD = { docs: [], folders: [], dirs: new Set(), key: '', open: new Map(), seen: null, naming: null, waiting: new Set() };
const TD_KINDS = ['plan', 'report', 'goal', 'handoff', 'doc'];
const TD_HEAD = () => $('#side-scroll .group[data-group="taskdocs"] > .side-title');
const TD_TITLE = TD_HEAD().cloneNode(true);
const tdStamp = (by, at) => [by && byName(by), MD.hm(at)].filter(Boolean).join(' · ');
const tdDoc = (slug) => TD.docs.find((d) => d.slug === slug);
const tdKind = (d) => (TD_KINDS.includes(d.kind) ? d.kind : 'doc');
const tdGroup = (kind) => (kind === 'doc' ? 'taskdocs' : `taskdocs:${kind}`);
const tdWaits = (d) => TD.waiting.has(`taskdoc:${d.slug}`);
const tdWritable = (t) => !!tdDoc(t.slug)?.indexed;

async function refreshTaskDocs() {
  if (document.hidden) return;
  const d = await api.call('taskdocs_list', {});
  Panes.said('taskdocs', d?.ok ? null : d?.error || 'Could not read the docs.');
  if (!d?.ok) return;
  const key = JSON.stringify([d.docs, d.folders]);
  if (key === TD.key) return;
  TD.key = key;
  const was = new Map(TD.docs.map((x) => [x.slug, JSON.stringify(x)]));
  TD.docs = d.docs;
  TD.folders = d.folders || [];
  for (const [slug, s] of TD.open) if (s.draft == null && !s.saving && was.get(slug) !== JSON.stringify(tdDoc(slug))) s.text = null;
  const fresh = TD.seen ? d.docs.filter((x) => ['report', 'plan'].includes(x.kind) && !['user', 'app'].includes(x.by) && !TD.seen.has(x.slug)) : [];
  TD.seen = new Set(d.docs.map((x) => x.slug));
  for (const x of fresh) waitInDocs(`taskdoc:${x.slug}`);
  paintTaskDocs();
  paintReviewComments();
  for (const t of TD.open.keys()) Tabs.repaint(`taskdoc:${t}`);
}

function waitInDocs(key) {
  TD.waiting.add(key);
  paintWaitingDocs();
}
function paintWaitingDocs() {
  const before = TD.waiting.size, gone = (key) => key.startsWith('taskdoc:') && !tdDoc(key.slice('taskdoc:'.length));
  for (const key of TD.waiting) if (Layout.groupOf(S.layout, key) || gone(key)) TD.waiting.delete(key);
  const n = TD.waiting.size;
  railBadge('notes', n ? M3.countBadge({ count: n, role: 'attention', label: `${n} new in Docs` }) : null);
  if (n < before) paintTaskDocs();
}

function paintTaskDocs() {
  const shown = Tabs.active()?.kind === 'taskdoc' ? Tabs.active().slug : null;
  const newest = TD.docs.toSorted((a, b) => String(b.updated_at || b.at).localeCompare(String(a.updated_at || a.at))).filter(tdPicked);
  placeDocSections();
  TD_HEAD().querySelector('[data-filter]')?.remove();
  if (TD.docs.length) TD_HEAD().append(docFilter());
  for (const kind of TD_KINDS) paintDocKind(kind, newest.filter((d) => tdKind(d) === kind), shown);
}

const TD_BY = [['user', 'You'], ['session', 'Agents'], ['app', 'ai_sloth']];
const tdMadeBy = (d) => String(d.origin?.by || (d.by === 'user' ? 'user:' : String(d.by).startsWith('agent:') ? 'session:' : 'app:')).split(':')[0];
const tdPicked = (d) => (!TD.by || tdMadeBy(d) === TD.by) && (!TD.in || d.origin?.made_in === TD.in);
function docFilter() {
  const places = () => [...new Set([...(S.team?.chats || []).map((c) => `chat:${c.name}`), ...TD.docs.map((d) => d.origin?.made_in).filter(Boolean)])];
  const pick = (key, value) => () => { TD[key] = TD[key] === value ? null : value; paintTaskDocs(); };
  const choice = (key, label, rows) => {
    const on = rows.find(([value]) => value === TD[key]);
    return { label: on ? `${label}: ${on[1]}` : label, value: key, items: rows.map(([value, words]) => ({ label: words, value, selected: TD[key] === value, onClick: pick(key, value) })) };
  };
  const items = () => [choice('by', 'Made by', TD_BY), choice('in', 'Made in', places().map((p) => [p, placeWords(p)]))];
  const button = withId(M3.iconButton({ icon: 'filter_list', label: 'Filter the docs', variant: TD.by || TD.in ? 'tonal' : 'standard',
    onClick: (e) => { e.stopPropagation(); M3.menu({ label: 'Filter the docs', items: items() }).open(button); } }), null, { class: 'add', 'data-filter': '', 'aria-haspopup': 'menu' });
  return button;
}

function placeDocSections() {
  const wanted = TD_KINDS.filter((kind) => kind !== 'doc' && TD.docs.some((d) => tdKind(d) === kind)), names = wanted.map(tdGroup);
  const docs = $('#side-scroll .group[data-group="taskdocs"]'), had = [...document.querySelectorAll('#side-scroll .group[data-group^="taskdocs:"]')];
  if (had.map((g) => g.dataset.group).join() === names.join()) return;
  had.filter((g) => !names.includes(g.dataset.group)).forEach((g) => g.remove());
  for (const kind of wanted) docs.before(had.find((g) => g.dataset.group === tdGroup(kind)) || docSection(kind));
  if (S.st) paintSideBar();
}

function docSection(kind) {
  const title = TD_TITLE.cloneNode(true), inner = h('div', { class: 'fold-inner plain-list', 'data-empty': 'None yet.' });
  title.querySelector('.fold-name').textContent = `${capital(kind)}s`;
  if (kind !== 'handoff' && kind !== 'goal') title.append(withId(M3.iconButton({ icon: 'add', label: `New ${kind}`, onClick: (e) => { e.stopPropagation(); TD.naming = TD.naming === kind ? null : kind; paintTaskDocs(); } }), null, { class: 'add' }));
  inner.addEventListener('contextmenu', docMenu);
  const g = h('section', { class: 'group', 'data-group': tdGroup(kind) }, title, h('div', { class: 'fold-body pane-body' }, inner));
  wireFold(g);
  Panes.adopt(g);
  return g;
}

function paintDocKind(kind, docs, shown) {
  const name = tdGroup(kind), naming = TD.naming === kind, inner = $(`#side-scroll .group[data-group="${name}"] .fold-inner`);
  if (!inner) return;
  const dirs = kind === 'doc' ? docDirs(docs) : [];
  const unopened = docs.filter(tdWaits).length, picked = inner.querySelector('[aria-multiselectable]')?.picked();
  foldSum(name, docs.length ? `${plural(docs.length, kind)}${unopened ? `, ${unopened} new` : ''}` : '', true, docs.length);
  keyed(inner, [docs, docs.map((d) => d.by && byName(d.by)), docs.map(tdWaits), naming, shown, dirs, [...TD.dirs], TD.by, TD.in], () => [naming ? docNaming(kind) : null,
    dirs.length ? M3.list({ label: 'Docs', tree: true, multi: true, picked, selected: shown, onSelect: pickDoc, onPick: pickedSum, onOpen: openDocs, onToggle: toggleDir, items: docTree(docs, dirs) })
      : docs.length ? M3.list({ label: `${capital(kind)}s`, multi: true, picked, selected: shown, onSelect: pickDoc, onPick: pickedSum, onOpen: openDocs, items: docs.map(docItem) })
        : naming ? null : h('div', { class: 'side-empty', text: TD.by || TD.in ? 'None made there.' : kind === 'doc' ? 'None yet: + above adds one.' : 'None yet: + makes one.' })]);
}

const tdUnder = (f, d) => d.folder === f || String(d.folder).startsWith(`${f}/`);
const tdOnlyElsewhere = (f) => { const under = TD.docs.filter((d) => tdUnder(f, d)); return under.length && !under.some((d) => tdKind(d) === 'doc'); };
const docDirs = (docs) => TD.folders.filter((f) => (TD.by || TD.in ? docs.some((d) => tdUnder(f, d)) : !tdOnlyElsewhere(f)));

function docTree(docs, dirs) {
  const ups = (f) => f.split('/').slice(0, -1).map((_, i, all) => all.slice(0, i + 1).join('/'));
  const rows = [...dirs.map((f) => ({ key: `${f}/`, at: f, row: { id: `dir:${f}`, label: f.split('/').pop(), icon: 'folder', folder: true, expanded: TD.dirs.has(f), trailing: dirAdd(f) } })),
    ...docs.map((d, i) => ({ key: `${d.folder ? `${d.folder}/` : ''}￿${String(i).padStart(5, '0')}`, at: d.folder ? `${d.folder}/x` : 'x', row: docItem(d) }))];
  return rows.toSorted((a, b) => (a.key < b.key ? -1 : 1)).filter((r) => ups(r.at).every((f) => TD.dirs.has(f)))
    .map((r) => ({ ...r.row, depth: ups(r.at).length }));
}

const dirAdd = (f) => {
  const b = M3.iconButton({ icon: 'add', label: `New document in ${f}`, size: 28, onClick: (e) => { e.stopPropagation(); newDocDialog(f); } });
  b.classList.add('dir-add');
  return b;
};

function toggleDir(id, open) {
  const f = id.slice(4);
  if (open) TD.dirs.add(f); else TD.dirs.delete(f);
  paintTaskDocs();
}

function newDocDialog(at = '') {
  const said = dialogError('newdoc-error'), where = h('p', { id: 'newdoc-where', class: 'm-0 text-body-small text-on-surface-variant' });
  const field = dialogField('newdoc-path', { label: 'Path and name', value: at ? `${at}/` : '', placeholder: 'report/20261209/howitworks', onInput: () => paint() });
  const kind = dialogDropdown('newdoc-kind', { label: 'Kind', options: [['md', 'Markdown'], ['html', 'HTML']], onChange: () => paint() });
  const dirs = h('div', { id: 'newdoc-folders' });
  const create = withId(M3.button({ label: 'Create', onClick: () => make() }), 'newdoc-create');
  const d = M3.dialog({ icon: 'note_add', headline: 'New document', onClose: () => d.remove(),
    actions: [withId(M3.button({ label: 'Cancel', variant: 'text', onClick: () => d.closeDialog() }), 'newdoc-cancel'), create] });
  const typed = () => {
    const text = field.input.value.trim(), ext = (text.match(/\.([^./]*)$/)?.[1] || '').toLowerCase();
    const stem = text.replace(/\.[^./]*$/, '');
    return { stem, name: stem.split('/').pop(), ext: ['md', 'html'].includes(ext) ? ext : kind.value };
  };
  function paint() {
    const { stem, ext } = typed(), q = field.input.value.trim().toLowerCase();
    where.textContent = stem ? `Creates docs/${stem}.${ext}` : '';
    const near = TD.folders.filter((f) => f.toLowerCase().startsWith(q) && f.toLowerCase() !== q.replace(/\/$/, '')).slice(0, 6);
    dirs.replaceChildren(near.length ? M3.list({ label: 'Folders', items: near.map((f) => ({ id: f, label: f, icon: 'folder' })),
      onSelect: (f) => { field.input.value = `${f}/`; field.input.focus(); field.input.dispatchEvent(new Event('input', { bubbles: true })); } }) : '');
  }
  async function make() {
    const { stem, name, ext } = typed();
    if (!stem) return field.input.focus();
    const r = await api.call('taskdoc_add', { title: name, text: '', path: `${stem}.${ext}` });
    if (!r?.ok) { said.textContent = r?.error || 'The doc was not kept.'; return; }
    d.closeDialog();
    stem.split('/').slice(0, -1).forEach((_, i, all) => TD.dirs.add(all.slice(0, i + 1).join('/')));
    TD.key = '';
    await refreshTaskDocs();
    openDoc(r.doc.slug, true);
  }
  d.panel.lastChild.before(h('div', { class: 'flex flex-col gap-3' }, field, dirs, where, kind, said));
  d.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.defaultPrevented && !e.target.closest('button, [role=option]')) { e.preventDefault(); make(); } });
  withId(d.panel, 'newdoc-box');
  paint();
  d.openDialog();
  field.input.focus();
  const end = field.input.value.length;
  field.input.setSelectionRange(end, end);
}

const docItem = (d) => {
  const stamp = tdStamp(d.updated_by || d.by, d.updated_at || d.at), isNew = tdWaits(d);
  return { id: d.slug, label: d.title, icon: 'description', title: `${d.title}${d.summary ? `: ${d.summary}` : ''}${isNew ? ` (${stamp})` : ''}`,
    trailing: isNew ? M3.statusBadge({ role: 'info', label: 'New', icon: null, small: true })
      : h('span', { class: 'min-w-0 truncate text-label-small text-on-surface-variant', text: stamp }) };
};

const openDocs = (ids) => openStack(ids.map((id) => `doc:${id}`));
function pickDoc(id, it, e) {
  if (!id.startsWith('dir:')) openDoc(id, false, howOpened(e, 'side'));
}

function docMenu(e) {
  const row = e.target.closest('[data-id]'), d = row && tdDoc(row.dataset.id), ids = d?.indexed ? pickedIds(row).filter((id) => tdDoc(id)?.indexed) : [];
  if (ids.length > 1) rowMenu(e, row, `Actions on ${ids.length} docs`, manyItems(ids, { noun: 'docs', link: (id) => `doc:${id}`, remove: askRemoveDocs }));
  else if (d?.indexed) rowMenu(e, row, `Actions on ${d.title}`, [{ value: 'rename', label: 'Rename', icon: 'edit', onClick: () => { openDoc(d.slug); TD.open.get(d.slug).naming = true; } },
    { value: 'delete', label: 'Delete', icon: 'delete', onClick: () => askRemoveDoc(d.slug) }]);
}

function docNaming(kind) {
  const field = withId(M3.textField({ label: `Title of the new ${kind}`, placeholder: `Title of the ${kind}`, variant: 'inline' }), null, { class: 'mx-2 my-1' }), input = field.input;
  input.addEventListener('keydown', async (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') { TD.naming = null; paintTaskDocs(); return; }
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const title = input.value.trim();
    if (!title) return;
    const r = await api.call('taskdoc_add', { title, text: '', kind });
    if (!r?.ok) { status(r?.error || 'The doc was not kept.', 'bad'); return; }
    TD.naming = null;
    TD.key = '';
    await refreshTaskDocs();
    openDoc(r.doc.slug, true);
  });
  requestAnimationFrame(() => input.focus());
  return field;
}
function openDoc(slug, edit = false, how = null) {
  if (!tdDoc(slug)) return status('This doc is not there any more', 'bad');
  TD.open.set(slug, { edit, draft: null, said: '' });
  const tab = { kind: 'taskdoc', key: `taskdoc:${slug}`, slug };
  return how ? openClicked(tab, how) : Tabs.open(tab);
}
const tdState = (t) => TD.open.get(t.slug);
const TD_BACKUP = 'It goes to ai_sloth\'s backups folder, out of the task\'s folder; nothing is erased.';
const askRemoveDoc = (slug) => confirmDelete(tdDoc(slug)?.title || slug, TD_BACKUP, () => removeDoc(slug), 'doc');
const askRemoveDocs = (ids) => confirmDelete(`${ids.length} docs`, TD_BACKUP.replace('It goes', 'They go'), async () => { for (const id of ids) await removeDoc(id); });
Tabs.action({ id: 'taskdoc-edit-spot', kind: 'taskdoc', place: 'edit', when: (t) => tdState(t)?.text != null && tdWritable(t),
  edit: (t) => ({ id: 'taskdoc', label: 'Edit this doc', editing: tdState(t).draft != null, saveTitle: 'Save (ctrl+s)', onEdit: () => editDoc(t.slug, true), onSave: () => saveDoc(t.slug),
    menu: [{ value: 'taskdoc-discard', icon: 'undo', label: 'Discard', shortcut: 'Esc', onClick: () => editDoc(t.slug, false) }, 'divider', { value: 'taskdoc-delete', icon: 'delete', label: 'Delete', onClick: () => askRemoveDoc(t.slug) }] }) });
Tabs.action({ id: 'taskdoc-start-session', kind: 'taskdoc', place: 'float', group: 'view', order: 30, icon: 'move_up', title: 'Start a session from this doc',
  when: (t) => !!tdDoc(t.slug)?.path, run: (t) => newChat(tdDoc(t.slug).path) });
async function paintDocTab(t, host) {
  paintTaskDocs();
  const s = TD.open.get(t.slug) || TD.open.set(t.slug, { edit: false, draft: null, said: '' }).get(t.slug);
  if (s.text == null) {
    host.replaceChildren(M3.loadingBlock('Reading the doc…'));
    const r = await api.call('taskdoc_read', { slug: t.slug });
    if (!r?.ok) { host.replaceChildren(h('div', { class: 'empty', text: r?.error || 'That doc is not there.' })); return; }
    s.text = r.text;
    if (s.edit) s.draft = r.text;
    Tabs.repaint(`taskdoc:${t.slug}`);
    return;
  }
  const d = tdDoc(t.slug), title = titleLine(d?.title || t.slug, tdWritable(t) ? (to) => renameDoc(t.slug, to) : null);
  if (s.naming) { s.naming = false; requestAnimationFrame(() => title.querySelector('input')?.select()); }
  if (s.draft != null) { host.replaceChildren(h('div', { class: 'flex min-h-0 flex-1 flex-col' }, title, docWriter(t.slug, s))); return; }
  const changed = d?.updated_by ? ` · changed by ${byName(d.updated_by)} ${MD.hm(d.updated_at)}` : '', open = tdWritable(t);
  const page = h('div', { class: 'fv-md md min-h-0 flex-1 overflow-auto', 'data-doc': open ? t.slug : null, 'data-kind': d?.kind }, h('div', { class: 'doc-meta mb-2 font-sans text-label-small text-on-surface-variant' },
    d?.origin ? originLine(d.origin, changed) : d ? `${tdStamp(d.by, d.at)}${changed}` : ''),
    /\.html$/.test(d?.path) ? htmlPage(s.nav?.pages[0].text === s.text ? s.nav : (s.nav = pageNav(d.path, s.text)), open ? (words, box) => pagePill(t.slug, words, page, box) : null)
      : MD.markdown(s.text).map((n) => Files.dom(n)));
  const side = open && docComments(t.slug);
  host.replaceChildren(h('div', { class: 'flex min-h-0 flex-1 flex-col' }, title, h('div', { class: 'flex min-h-0 flex-1' }, page, side || null)));
  Figure.drawAll(page);
  if (open) { markDoc(page); page.querySelector('iframe')?.addEventListener('load', () => markDoc(page)); }
  if (s.line) { showDocLine(page, side, s); s.line = null; }
}
const DOC_PARTS = 'h1, h2, h3, h4, h5, h6, p, li, tr, pre, dt, dd, blockquote, summary, figcaption, div';
const joined = (x) => flat(x).replace(/ /g, '');
const lineWords = (x) => joined(x.replace(/^\s*(?:[-+*]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, ''));
function partOfLine(parts, lines, at) {
  const said = lineWords(lines[at]);
  if (!said) return null;
  const same = parts.filter((p) => p.said === said), whole = same.filter((p) => !same.some((q) => q !== p && q.el.contains(p.el)));
  if (whole.length) return whole[Math.min(lines.slice(0, at).filter((l) => lineWords(l) === said).length, whole.length - 1)].el;
  for (const some of [said, lines[at].split(/<[^>]*>/).map(lineWords).find(Boolean), said.slice(0, 24)].filter(Boolean)) {
    const has = parts.filter((p) => p.said.includes(some)).sort((a, b) => a.said.length - b.said.length)[0];
    if (has) return has.el;
  }
  return null;
}
function lightDocLines(root, text, line, end) {
  const lines = text.split('\n'), parts = [...root.querySelectorAll(DOC_PARTS)].map((el) => ({ el, said: joined(el.textContent) })), lit = new Set();
  for (let i = Math.min(end, lines.length) - 1; i >= 0 && (i >= line - 1 || !lit.size); i--) lit.add(partOfLine(parts, lines, i)).delete(null);
  for (const el of lit) el.setAttribute('data-lit', '');
  [...lit].at(-1)?.scrollIntoView({ block: 'center' });
  root.addEventListener('pointerdown', () => lit.forEach((el) => el.removeAttribute('data-lit')), { once: true });
}
function showDocLine(page, side, { line, end, text }) {
  const frame = page.querySelector('iframe');
  if (frame) frame.addEventListener('load', () => lightDocLines(frame.contentDocument.body, text, line, end), { once: true });
  else lightDocLines(page, text, line, end);
  if (side) side.querySelector(`[data-line="${line}"]`)?.scrollIntoView({ block: 'nearest' });
}
function pageComments(file, key, what) {
  const rows = pageRows(file).filter((c) => !CM.folded.has(c.id));
  if (!rows.length) return null;
  return h('aside', { class: 'flex w-96 shrink-0 flex-col gap-2 overflow-auto border-0 border-l border-solid border-surface-container-high py-2 pr-1', 'aria-label': `Comments on ${what}`, 'data-doc-comments': key },
    rows.map((c) => h('div', { 'data-line': c.line }, commentCard(c))));
}
const docComments = (slug) => pageComments(`doc:${slug}`, slug, `the doc "${tdDoc(slug)?.title || slug}"`);
const markDoc = (page) => { const frame = page.querySelector('iframe'); markQuotes(frame ? frame.contentDocument?.body : page, frame?.hasAttribute('data-away') ? [] : pageRows(`doc:${page.dataset.doc}`)); };
function paintDocComments() {
  for (const page of document.querySelectorAll('.view-taskdoc [data-doc]')) {
    page.nextElementSibling?.remove();
    const side = docComments(page.dataset.doc);
    if (side) page.after(side);
    markDoc(page);
  }
}
const fileOf = (t) => (t.kind === 'taskdoc' ? `doc:${t.slug}` : `note:${t.note}:${t.id}`);
for (const kind of ['taskdoc', 'noteitem']) {
  Tabs.action({ id: `${kind}-comments`, kind, place: 'top', icon: 'comment', badge: (t) => commentsOn(fileOf(t)), pressed: (t) => commentsShown(fileOf(t)),
    title: (t) => (commentsShown(fileOf(t)) ? 'Hide comments' : 'Show comments'), when: (t) => commentsOn(fileOf(t)) > 0, run: (t) => showPageComments(fileOf(t), !commentsShown(fileOf(t))) });
}
const pagePill = (slug, words, anchor, box) => selectionPill([COPY(words), { id: 'comment', icon: 'add_comment', label: 'Add comment', onClick: () => commentOnPage(slug, words, anchor, box) },
  { id: 'ask', icon: 'forum', label: 'Ask in chat', split: true, onClick: () => askInline(anchor, box, `doc:${slug}`, words) }], anchor, box, `page|${slug}|${words}`);
const flat = (x) => x.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\]\([^)]*\)/g, ' ').replace(/[*_`~#>|[\]]/g, ' ').replace(/\s+/g, ' ').trim();
function lineOf(source, words) {
  const lines = source.split('\n').map(flat), want = flat(words);
  for (const probe of [want.slice(0, 60), want.split(' ').slice(0, 3).join(' '), want.split(' ')[0]]) {
    const i = probe ? lines.findIndex((l) => l.includes(probe)) : -1;
    if (i >= 0) return i + 1;
  }
  return 1;
}
function commentOnPage(slug, words, anchor, box) {
  const line = lineOf(TD.open.get(slug)?.text || '', words);
  commentAt({ file: `doc:${slug}`, line, key: slug, where: `line ${line} of the doc "${tdDoc(slug)?.title || slug}"` }, words, anchor, box);
}
function commentAt({ file, line, key, where }, words, anchor, box) {
  boxAt(anchor, box, { 'data-page-comment': key }, { head: quoteHead(where, words), to: liveChat(madeIn(file)),
    onSave: async (text, to) => { if (await keepComment({ file, line, body: `> ${words}\n\n${text}` }, to, where)) showPageComments(file, true); } });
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
  Object.assign(s, { draft: on ? s.text : null, said: '', edit: false });
  if (on) keepEdited(`taskdoc:${slug}`);
  Tabs.repaint(`taskdoc:${slug}`);
}
async function saveDoc(slug) {
  const s = TD.open.get(slug);
  if (s?.draft == null) return;
  const r = await api.call('taskdoc_save', { slug, text: s.draft });
  if (!r?.ok) { s.said = `Not saved: ${r?.error || 'it could not be written.'}`; Tabs.repaint(`taskdoc:${slug}`); return; }
  endWriting(s);
  Object.assign(s, { text: s.draft, draft: null, said: '', edit: false, saving: true });
  Tabs.repaint(`taskdoc:${slug}`);
  status('Saved.', 'ok');
  TD.key = '';
  try { await refreshTaskDocs(); } finally { s.saving = false; }
  const pencil = $('.egroup.focus [data-act="taskdoc-edit"]');
  if (pencil) M3.motion.keyIn(pencil).then(() => M3.motion.burst(pencil, 'bg-primary'));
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
  TD.open.delete(slug);
  TD.key = '';
  await refreshTaskDocs();
  status('The doc went to ai_sloth\'s backups folder.', 'ok');
}

Tabs.register('taskdoc', { view: 'taskdoc', glyph: 'article', name: (t) => tdDoc(t.slug)?.title || t.slug, badge: (t) => saidCount(`doc:${t.slug}`), title: (t) => `The doc ${t.slug}`, icon: (t) => Files.iconFor(tdDoc(t.slug)?.path || 'doc.md'), paint: (t, { host }) => paintDocTab(t, host),
  reveal: () => setLayout({ ...S.layout, activity: 'notes', sideOpen: true }) });

function openDocAt(address, how) {
  const [slug, lines] = address.split('#L'), opened = openDoc(slug.split('#')[0], false, how);
  const [line, end = line] = (lines || '').split(/-L?/).map(Number);
  if (line && tdDoc(slug)) Object.assign(TD.open.get(slug), { line, end });
  return opened;
}

addEventListener('DOMContentLoaded', () => {
  $('#grp-taskdocs').addEventListener('contextmenu', docMenu);
  Panes.reloads(['taskdocs'], refreshTaskDocs);
  refreshTaskDocs();
});
