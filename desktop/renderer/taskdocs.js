'use strict';

const TD = { docs: [], folders: [], dirs: new Set(), key: '', open: new Map(), seen: null, naming: null, more: new Set() };
const TD_KINDS = ['plan', 'report', 'goal', 'handoff', 'doc'];
const TD_TITLE = $('#taskdoc-add').parentElement.cloneNode(true);
const tdWho = (by) => (by === 'user' ? 'You' : String(by).replace(/^(agent|reviewer):/, ''));
const tdStamp = (by, at) => [tdWho(by), MD.hm(at)].filter(Boolean).join(' · ');
const tdDoc = (slug) => TD.docs.find((d) => d.slug === slug);
const tdKind = (d) => (TD_KINDS.includes(d.kind) ? d.kind : 'doc');
const tdGroup = (kind) => (kind === 'doc' ? 'taskdocs' : `taskdocs:${kind}`);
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
  for (const [slug, s] of TD.open) if (s.draft == null && was.get(slug) !== JSON.stringify(tdDoc(slug))) s.text = null;
  const fresh = TD.seen ? d.docs.filter((x) => ['report', 'plan'].includes(x.kind) && !['user', 'app'].includes(x.by) && !TD.seen.has(x.slug)) : [];
  TD.seen = new Set(d.docs.map((x) => x.slug));
  for (const x of fresh) openBeside({ kind: 'taskdoc', key: `taskdoc:${x.slug}`, slug: x.slug });
  paintTaskDocs();
  paintReviewComments();
  for (const t of TD.open.keys()) Tabs.repaint(`taskdoc:${t}`);
}

function paintTaskDocs() {
  const shown = Tabs.active()?.kind === 'taskdoc' ? Tabs.active().slug : null;
  const newest = TD.docs.toSorted((a, b) => String(b.updated_at || b.at).localeCompare(String(a.updated_at || a.at))).filter(tdPicked);
  placeDocSections();
  $('#taskdoc-add').parentElement.querySelector('[data-filter]')?.remove();
  if (TD.docs.length) $('#taskdoc-add').before(docFilter());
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
  const title = TD_TITLE.cloneNode(true), add = title.querySelector('.add'), inner = h('div', { class: 'fold-inner plain-list', 'data-empty': 'None yet.' });
  title.querySelector('.fold-name').textContent = `${capital(kind)}s`;
  add.removeAttribute('id');
  if (kind === 'handoff' || kind === 'goal') add.remove();
  else { add.setAttribute('aria-label', `New ${kind}`); add.title = `New ${kind}`; wireDocAdd(add, kind); }
  inner.addEventListener('contextmenu', docMenu);
  const g = h('section', { class: 'group', 'data-group': tdGroup(kind) }, title, h('div', { class: 'fold-body pane-body' }, inner));
  wireFold(g);
  Panes.adopt(g);
  return g;
}

function paintDocKind(kind, docs, shown) {
  const name = tdGroup(kind), naming = TD.naming === kind, inner = $(`#side-scroll .group[data-group="${name}"] .fold-inner`);
  if (!inner) return;
  const hidesShown = docs.slice(3).some((d) => d.slug === shown);
  const cut = docs.length > 4 && !TD.more.has(kind) && !hidesShown ? 3 : docs.length;
  const more = cut < docs.length ? [{ id: `more:${kind}`, label: `${docs.length - cut} more`, icon: 'expand_more' }] : [];
  const dirs = kind === 'doc' ? docDirs(docs) : [];
  foldSum(name, docs.length ? plural(docs.length, kind) : '', true, docs.length);
  keyed(inner, [docs, naming, shown, cut, dirs, [...TD.dirs], TD.by, TD.in], () => [naming ? docNaming(kind) : null,
    dirs.length ? M3.list({ label: 'Docs', tree: true, selected: shown, onSelect: (id) => pickDoc(kind, id), onToggle: toggleDir, items: docTree(docs, dirs) })
      : docs.length ? M3.list({ label: `${capital(kind)}s`, selected: shown, onSelect: (id) => pickDoc(kind, id), items: [...docs.slice(0, cut).map(docItem), ...more] })
        : naming ? null : h('div', { class: 'side-empty', text: TD.by || TD.in ? 'None made there.' : 'None yet: + makes one.' })]);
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

const docItem = (d) => ({ id: d.slug, label: d.title, icon: 'description', title: `${d.title}${d.summary ? `: ${d.summary}` : ''}`,
  trailing: h('span', { class: 'min-w-0 truncate text-label-small text-on-surface-variant', text: tdStamp(d.updated_by || d.by, d.updated_at || d.at) }) });

function pickDoc(kind, id) {
  if (id === `more:${kind}`) { TD.more.add(kind); paintTaskDocs(); } else if (!id.startsWith('dir:')) openDoc(id);
}

function wireDocAdd(add, kind) {
  add.append(M3.icon('add', { size: 18 }));
  add.addEventListener('click', (e) => {
    e.stopPropagation();
    if (kind === 'doc') return newDocDialog();
    TD.naming = TD.naming === kind ? null : kind;
    paintTaskDocs();
  });
}

function docMenu(e) {
  const row = e.target.closest('[data-id]'), d = row && tdDoc(row.dataset.id);
  if (d?.indexed) rowMenu(e, row, `Actions on ${d.title}`, [{ value: 'rename', label: 'Rename', icon: 'edit', onClick: () => { openDoc(d.slug); TD.open.get(d.slug).naming = true; } },
    { value: 'delete', label: 'Delete', icon: 'delete', onClick: () => askRemoveDoc(d.slug) }]);
}

function docNaming(kind) {
  const input = h('input', { class: 'mx-2 my-1 h-6.5 rounded-md border border-edge bg-ground px-2 text-ink outline-none focus:border-primary', type: 'text', spellcheck: 'false', autocomplete: 'off', 'aria-label': `Title of the new ${kind}`, placeholder: `Title of the ${kind}` });
  input.addEventListener('keydown', async (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') { TD.naming = null; paintTaskDocs(); return; }
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const title = input.value.trim();
    if (!title) return;
    const r = await api.call('taskdoc_add', { title, text: `# ${title}\n\n`, kind });
    if (!r?.ok) { status(r?.error || 'The doc was not kept.', 'bad'); return; }
    TD.naming = null;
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
const askRemoveDoc = (slug) => confirmDelete(tdDoc(slug)?.title || slug, 'It goes to ai_sloth\'s backups folder, out of the task\'s folder; nothing is erased.', () => removeDoc(slug));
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
  const changed = d?.updated_by ? ` · changed by ${tdWho(d.updated_by)} ${MD.hm(d.updated_at)}` : '', open = tdWritable(t);
  const page = h('div', { class: 'fv-md md min-h-0 flex-1 overflow-auto', 'data-doc': open ? t.slug : null, 'data-kind': d?.kind }, h('div', { class: 'doc-meta mb-2 font-sans text-label-small text-on-surface-variant' },
    d?.origin ? originLine(d.origin, changed) : d ? `${tdStamp(d.by, d.at)}${changed}` : ''),
    /\.html$/.test(d?.path) ? htmlFrame(s.text, open ? (words, box) => pagePill(t.slug, words, page, box) : null) : MD.markdown(s.text).map((n) => Files.dom(n)));
  const side = open && docComments(t.slug);
  host.replaceChildren(h('div', { class: 'flex min-h-0 flex-1 flex-col' }, title, h('div', { class: 'flex min-h-0 flex-1' }, page, side || null)));
  Figure.drawAll(page);
  if (s.line && side) { side.querySelector(`[data-line="${s.line}"]`)?.scrollIntoView({ block: 'nearest' }); s.line = null; }
}
const unsent = (c) => c.by === 'user' && !c.delivered_to;
async function sendPageComments(what, list) {
  for (const c of list) if (!(await act(c.id, 'send'))) return;
  const r = await sendLine(`Read my ${list.length > 1 ? `${list.length} comments` : `comment ${list[0].id}`} on ${what}.`);
  status(r.ok ? 'Sent: the agent gets it with this message in the chat.' : `Not sent: ${r.error || r.status || 'it was refused.'}`, r.ok ? 'ok' : 'bad');
  if (r.ok) refreshState(true);
}
function pageComments(file, key, what) {
  const rows = CM.list.filter((c) => c.file === file && CM_SHOWN.includes(c.status)).sort((a, b) => a.line - b.line), waiting = rows.filter(unsent);
  if (!rows.length) return null;
  const note = (c) => (c.delivered ? 'Sent' : c.delivered_to ? 'Goes with your next message' : '');
  return h('aside', { class: 'flex w-96 shrink-0 flex-col gap-2 overflow-auto border-0 border-l border-solid border-surface-container-high py-2 pr-1', 'aria-label': `Comments on ${what}`, 'data-doc-comments': key },
    waiting.length > 1 && h('div', { class: 'ml-10 flex' }, M3.button({ label: `Send all ${waiting.length}`, icon: 'send', onClick: () => sendPageComments(what, waiting) })),
    rows.map((c) => h('div', { 'data-line': c.line }, commentCard(c), h('div', { class: 'ml-10 flex flex-wrap items-center gap-1.5' },
      unsent(c) ? M3.button({ label: 'Send', icon: 'send', variant: 'tonal', onClick: () => sendPageComments(what, [c]) }) : h('span', { class: 'text-label-small text-on-surface-variant', text: note(c) }),
      c.kind !== 'info' && M3.button({ label: 'Resolve', variant: 'text', onClick: () => act(c.id, c.status === 'resolved_by_ai' ? 'accept' : 'resolve') })))));
}
const docComments = (slug) => pageComments(`doc:${slug}`, slug, `the doc "${tdDoc(slug)?.title || slug}"`);
function paintDocComments() {
  for (const page of document.querySelectorAll('.view-taskdoc [data-doc]')) {
    page.nextElementSibling?.remove();
    const side = docComments(page.dataset.doc);
    if (side) page.after(side);
  }
}
const pagePill = (slug, words, anchor, box) => selectionPill([COPY(words), { id: 'comment', icon: 'add_comment', label: 'Add comment', onClick: () => commentOnPage(slug, words, anchor, box) },
  { id: 'ask', icon: 'reply', label: 'Ask in chat', split: true, onClick: () => askInline(anchor, box, `doc:${slug}`, words) }], anchor, box, `page|${slug}|${words}`);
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
  const line = lineOf(TD.open.get(slug)?.text || '', words), html = /\.html$/.test(tdDoc(slug)?.path);
  commentAt({ file: `doc:${slug}`, line, key: slug, where: `line ${line} of the ${html ? 'page\'s HTML' : 'doc\'s Markdown'}` }, words, anchor, box);
}
function commentAt({ file, line, key, where }, words, anchor, box) {
  let close = null;
  const shut = () => { const c = close; close = null; c?.(); };
  const head = h('div', { class: 'flex min-w-0 flex-col gap-1 text-label-medium text-on-surface-variant' }, h('span', { text: `New comment on ${where}` }),
    h('div', { class: 'reply-quote border-0 border-l-2 border-solid border-primary px-2 text-body-small line-clamp-3', text: words }));
  const panel = h('div', { class: 'w-96 rounded-large bg-surface-container p-2 shadow-level-2', 'data-page-comment': key }, commentEditor({ head, onCancel: shut, onSave: async (text) => {
    shut();
    const r = await api.call('comment_add', { file, line, body: `> ${words}\n\n${text}`, kind: 'review', side: 'new', hold: true });
    if (!r?.ok) { status(r?.error || 'The comment was not kept.', 'bad'); return; }
    CM.key = '';
    await refreshComments();
    status(`Comment ${r.comment.id} added on ${where}: press Send beside it when you want the agent to read it.`, 'ok');
  } }));
  close = M3.popover(panel, anchor, { side: 'below', align: 'start', box });
  requestAnimationFrame(() => panel.querySelector('textarea')?.focus());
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
  Tabs.repaint(`taskdoc:${slug}`);
}
async function saveDoc(slug) {
  const s = TD.open.get(slug);
  if (s?.draft == null) return;
  const r = await api.call('taskdoc_save', { slug, text: s.draft });
  if (!r?.ok) { s.said = `Not saved: ${r?.error || 'it could not be written.'}`; Tabs.repaint(`taskdoc:${slug}`); return; }
  endWriting(s);
  Object.assign(s, { text: s.draft, draft: null, said: '', edit: false });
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
  TD.open.delete(slug);
  TD.key = '';
  await refreshTaskDocs();
  status('The doc went to ai_sloth\'s backups folder.', 'ok');
}

Tabs.register('taskdoc', { view: 'taskdoc', glyph: 'article', name: (t) => tdDoc(t.slug)?.title || t.slug, title: (t) => `The doc ${t.slug}`, icon: (t) => Files.iconFor(tdDoc(t.slug)?.path || 'doc.md'), paint: (t, { host }) => paintDocTab(t, host),
  reveal: () => setLayout({ ...S.layout, activity: 'notes', sideOpen: true }) });

addEventListener('DOMContentLoaded', () => {
  wireDocAdd($('#taskdoc-add'), 'doc');
  $('#grp-taskdocs').addEventListener('contextmenu', docMenu);
  REFS.open.doc = (address, how) => {
    const [slug, line] = address.split('#L'), opened = openDoc(slug.split('#')[0], false, how);
    if (line && tdDoc(slug)?.indexed) TD.open.get(slug).line = Number(line);
    return opened;
  };
  Panes.reloads(['taskdocs'], refreshTaskDocs);
  refreshTaskDocs();
});
