'use strict';

const D = { open: new Map(), diff: null, diffEl: null, diffFor: null, zones: [], comment: null, reveal: null, drag: null, fileGroup: null };
const G = new Map();
Object.defineProperty(D, 'code', { get: () => G.get(D.fileGroup)?.code ?? null });
const base = (p) => String(p).split('/').pop();
const folderOf = (p) => p.slice(0, p.lastIndexOf('/') + 1);
const STAGES = { staged: 'Index', changes: 'Working Tree' };
const noteTitle = (id) => (!id ? 'Docs' : id === 'words' ? 'Words used in this task' : S.st?.pad?.find((e) => e.id === id)?.title || 'Doc');
const inFolder = (abs) => { const root = `${S.st?.cwd || ''}/`; return root !== '/' && abs.startsWith(root) ? abs.slice(root.length) : null; };
const diffRel = (t) => (t.repo === S.st?.cwd ? t.path : inFolder(`${t.repo}/${t.path}`));
const crumbsOf = (rel) => rel.split('/').map((text, i, all) => ({ text, reveal: all.slice(0, i + 1).join('/') }));

const TABS = {
  chat: { view: 'chat', page: '#page-chat', picture: () => M3.icon((S.team?.chats || []).find((c) => c.name === S.chatWith)?.icon || 'forum', { size: 16 }), name: () => (S.chatWith ? roleName(S.chatWith) : 'Chat'), title: () => (S.chatWith ? `The chat with ${roleName(S.chatWith)} (ctrl+alt+i)` : 'Chat (ctrl+alt+i)'), icon: () => shellIcon('chat'), paint: () => {} },
  settings: { view: 'settings', page: '#view-settings', glyph: 'settings', name: () => 'Settings', title: () => 'Settings (ctrl+,)', icon: () => shellIcon('settings'), paint: (t) => paintSettingsTab(t), dirty: () => Settings.dirty() },
  file: { view: 'file', name: (t) => (t.path ? base(t.path) : 'New file'), title: (t) => t.path || 'New file', icon: (t) => Files.iconFor(t.path ? base(t.path) : 'new.txt'), paint: (t, at) => paintFileTab(t, at),
    text: (t) => D.open.get(t.key)?.r?.text, path: (t) => t.path && `${S.st?.cwd || ''}/${t.path}`, rel: (t) => t.path, crumbs: (t) => (t.path ? crumbsOf(t.path) : null), reveal: (t) => t.path && revealInFiles(t.path), badge: (t) => t.path && saidCount(t.path) },
  doc: { view: 'file', name: (t) => base(t.href), title: (t) => t.href, icon: (t) => Files.iconFor(base(t.href)), paint: (t, at) => paintFileTab(t, at),
    text: (t) => D.open.get(t.key)?.r?.text, path: (t) => t.href, rel: (t) => inFolder(t.href) || t.href, crumbs: (t) => t.href.split('/').filter(Boolean).slice(-3).map((text) => ({ text })) },
  diff: { view: 'diff', page: '#view-diff', name: (t) => base(t.path), note: (t) => (t.commit ? t.commit.slice(0, 7) : STAGES[t.stage || 'changes']),
    title: (t) => `${base(t.repo)}/${t.path}`, icon: (t) => Files.iconFor(base(t.path)), paint: (t) => paintDiffTab(t),
    path: (t) => `${t.repo}/${t.path}`, rel: (t) => diffRel(t) || `${base(t.repo)}/${t.path}`,
    crumbs: (t) => (diffRel(t) ? crumbsOf(diffRel(t)) : [base(t.repo), ...t.path.split('/')].map((text) => ({ text }))), reveal: (t) => diffRel(t) && revealInFiles(diffRel(t)) },
  note: { view: 'pad', page: '#view-pad', glyph: 'sticky_note_2', name: (t) => noteTitle(t.id), title: (t) => noteTitle(t.id), icon: () => Files.iconFor('note.md'), paint: (t) => paintNoteTab(t),
    reveal: () => setLayout({ ...S.layout, activity: 'notes', sideOpen: true }) },
  image: { view: 'image', name: (t) => t.name, title: (t) => t.name, icon: (t) => Files.iconFor(t.name),
    paint: (t, { host }) => host.replaceChildren(mediaView(t.url, t.name)) },
};
const mediaUrl = (file) => `sloth://media/${encodeURIComponent(S.info.issue)}?path=${encodeURIComponent(file)}`;
function mediaView(src, name, kind = 'image') {
  const unread = () => shown.replaceWith(h('div', { class: 'empty', text: `${name} could not be shown.` }));
  const shown = kind === 'video' ? h('video', { class: 'max-w-full', src, controls: true, 'data-image-tab': '', onerror: unread })
    : h('img', { class: 'max-w-none', src, alt: name, 'data-image-tab': '', onerror: unread });
  return h('div', { class: 'h-full overflow-auto p-4' }, shown);
}
const fileOfTab = (tab) => (tab.kind === 'file' ? tab.path : tab.kind === 'doc' ? tab.href : null);
const fileMedia = (tab) => !!fileOfTab(tab) && Files.mediaKind(fileOfTab(tab));
const MEDIA_TABS = Object.fromEntries(['file', 'doc'].map((kind) => [kind, { ...TABS[kind], view: 'image',
  paint: (t, { host }) => host.replaceChildren(mediaView(mediaUrl(fileOfTab(t)), base(fileOfTab(t)), Files.mediaKind(fileOfTab(t)))) }]));
const NO_KIND = { view: 'none', name: (t) => t.kind[0].toUpperCase() + t.kind.slice(1), title: (t) => t.kind, icon: () => Files.icon('list'),
  paint: (t, { host }) => host.replaceChildren(h('div', { class: 'empty', text: 'Nothing to show here yet.' })) };
const AREAS = { chat: 'chat', sessions: 'chat', image: 'chat', session: 'chat', file: 'code', doc: 'code', shell: 'code', diff: 'scm', comments: 'scm', results: 'search',
  notes: 'notes', noteitem: 'notes', dictionary: 'notes', note: 'notes', 'note-edit': 'notes', 'note-new': 'notes', taskdoc: 'notes', rules: 'rules', skill: 'skills', settings: 'settings',
  issue: 'task', issues: 'task', newtask: 'task' };
const setupChat = (name) => (S.team?.chats || []).some((c) => c.name === name && c.type === 'setup');
const areaOf = (tab) => (tab?.kind === 'chat' && setupChat(S.chatWith) ? 'setup' : AREAS[tab?.kind]);
const paintArea = (g, tab) => { if (areaOf(tab)) g.el.dataset.area = areaOf(tab); else delete g.el.dataset.area; };
const tabKind = (tab) => (fileMedia(tab) ? MEDIA_TABS[tab.kind] : TABS[tab.kind]) || NO_KIND;
const viewOf = (tab) => (tab ? tabKind(tab).view : 'none');
const activeTab = (gid = S.layout?.focus) => { const g = S.layout && Layout.group(S.layout, gid); return g?.tabs.find((t) => t.key === g.active) || null; };
const isDirty = (key) => {
  const tab = S.layout && Layout.groupOf(S.layout, key)?.tabs.find((t) => t.key === key);
  if (tab && tabKind(tab).dirty) return tabKind(tab).dirty(tab);
  const rt = D.open.get(key); return !!rt?.model && !rt.model.isDisposed() && rt.model.getAlternativeVersionId() !== rt.saved; };
const shownPage = (sel) => !$(sel).hidden && !!$(sel).closest('.group-body');

let ACTIONS = [
  { id: 'md-view', kind: '*', place: 'float', group: 'view', order: 30, when: (t) => !!mdMode(t),
    icon: (t) => (mdMode(t) === 'rendered' ? 'code' : 'visibility'), title: (t) => (mdMode(t) === 'rendered' ? 'Show the source' : 'Show the preview'),
    run: (t) => mdShow(t, mdMode(t) === 'rendered' ? 'raw' : 'rendered') },
  { id: 'review', kind: 'diff', place: 'centre', order: 20, icon: 'send', tone: 'send', run: () => submitReview(), when: () => review().length > 0, disabled: () => !review().length,
    text: () => `Send comments · ${review().length}`, title: 'Send every comment to a session, to be fixed' },
  { id: 'diff-menu', kind: 'diff', place: 'float', group: 'review', order: 30, menu: true, text: 'Review', title: 'Review: the diff view, and discarding the changes',
    run: (t, gid, b) => M3.menu({ label: 'Review', items: diffMenu(t, gid) }).open(b, { side: 'above', align: 'end' }) },
  { id: 'diff-review', kind: 'diff', place: 'float', group: 'review', order: 60, icon: 'rate_review', variant: 'quiet', pressed: () => !!D.reviewing,
    title: () => (D.reviewing ? 'Comments: on, the margin comments on a line. Click to discard changes there instead' : 'Comments: click to comment on lines'), run: () => setReviewing(!D.reviewing) },
  { id: 'full-screen', kind: '*', place: 'float', group: 'view', order: 40, when: (t) => t.kind === 'taskdoc' || t.kind === 'note', part: (t, gid) => M3.fullScreenButton({ target: G.get(gid).body, size: 48 }) },
  { id: 'settings-save', kind: 'settings', place: 'float', group: 'save', order: 10, icon: 'save', text: 'Save', title: 'Save your changes', when: () => Settings.canSave(), run: () => Settings.save() },
  { id: 'split', kind: '*', place: 'top', order: 900, title: (t, gid) => splitStuck(gid, t.key) || 'Split Right (ctrl+\\)', icon: 'vertical_split', disabled: (t, gid) => !!splitStuck(gid, t.key), run: (t, gid) => splitTab(gid, t.key, 'right') },
  { id: 'tabs', kind: '*', place: 'top', order: 1000, title: 'Show the open tabs', icon: 'more_horiz', run: (t, gid, b) => tabList(gid, b) },
  { id: 'close-pane', kind: '*', place: 'top', order: 1100, title: 'Close this pane', icon: 'close', when: (t, gid) => S.layout.groups.length > 1 && Layout.groupOf(S.layout, 'chat')?.id !== gid,
    run: (t, gid) => closePane(gid) },
  { id: 'shell-rename', kind: 'shell', place: 'top', order: 950, title: 'Rename the terminal', icon: 'edit', run: (t) => renameShell(t.name) },
];

function openTab(tab, opts = {}) {
  repaint(tab.key);
  setLayout(Layout.open(sideFor(tab.key), tab, opts));
  return null;
}
const sideFor = (key) => (key === 'settings' ? Layout.settingsSide(S.layout, true) : S.layout);
function showTab(key, gid = S.layout.focus) {
  return setLayout(Layout.activate(sideFor(key), gid, key));
}
function repaint(key) {
  for (const g of G.values()) for (const el of g.body.children) if (el._tab === key) el._tab = null;
}
function drop(key) {
  const rt = D.open.get(key);
  if (rt?.model) {
    for (const g of G.values()) if (g.codeFor === rt) { g.code.setModel(null); g.codeFor = null; }
    rt.model.dispose();
  }
  if (rt?.models) { if (D.diffFor === rt) { D.diff.setModel(null); D.diffFor = null; } rt.models.original.dispose(); rt.models.modified.dispose(); }
  D.open.delete(key);
}
const closedTabs = [];
async function askUnsaved(keys, names) {
  const answer = await M3.choose({ icon: 'warning', headline: keys.length === 1 ? `Save changes to ${names[0]}?` : `${keys.length} files have changes that are not saved`,
    body: "Your edits are lost if you don't save them.",
    choices: [{ label: 'Cancel', variant: 'text', value: null }, { label: "Don't save", variant: 'text', value: 'discard' }, { label: 'Save', value: 'save' }] });
  if (answer !== 'save') return answer === 'discard';
  for (const key of keys) {
    const g = Layout.groupOf(S.layout, key);
    if (g && activeTab(g.id)?.key !== key) showTab(key, g.id);
    await save(false, g?.id);
    if (isDirty(key)) return false;
  }
  return true;
}
async function closeTab(key, gid = S.layout.focus) {
  const tab = Layout.group(S.layout, gid)?.tabs.find((t) => t.key === key);
  if (!tab) return;
  if (isDirty(key) && !Layout.groupOf(Layout.close(S.layout, gid, key), key) && !await askUnsaved([key], [tabKind(tab).name(tab)])) return;
  setLayout(Layout.close(S.layout, gid, key));
  closedTabs.push(tab);
}
async function closeWith(gid, make) {
  const next = make();
  const kept = new Set((Layout.group(next, gid)?.tabs || []).map((t) => t.key));
  const lost = Layout.group(S.layout, gid).tabs.filter((t) => !kept.has(t.key) && isDirty(t.key) && !Layout.groupOf(next, t.key));
  if (lost.length && !await askUnsaved(lost.map((t) => t.key), lost.map((t) => tabKind(t).name(t)))) return;
  setLayout(make());
}
const closeMany = (gid, which, key) => closeWith(gid, () => Layout.closeMany(S.layout, gid, which, key, isDirty));
const closePane = (gid) => closeWith(gid, () => Layout.closeGroup(S.layout, gid));
function splitStuck(gid, key) {
  const lg = Layout.group(S.layout, gid), t = lg?.tabs.find((x) => x.key === key);
  if (S.layout.groups.length >= Layout.MAX_GROUPS) return `Split Right: ${Layout.MAX_GROUPS} groups at most, close one first`;
  return t && lg.tabs.length === 1 && Layout.MOVES(t.kind) ? `Split Right: ${tabKind(t).name(t)} is the only tab here, so it stays` : null;
}
function splitTab(gid, key, side, opts) {
  const next = Layout.split(S.layout, gid, key, side, opts);
  if (next !== S.layout) return setLayout(next);
  return status(S.layout.groups.length >= Layout.MAX_GROUPS ? `${Layout.MAX_GROUPS} groups at most: close one first.` : 'A group\'s only tab stays where it is.');
}
const TAB_DATA = 'application/x-sloth-tab';
async function release(gid, key) {
  const tab = Layout.group(S.layout, gid)?.tabs.find((t) => t.key === key);
  if (!tab) return false;
  if (tab.kind === 'chat') { status('The chat stays in this window.'); return false; }
  if (isDirty(key) && !Layout.groupOf(Layout.close(S.layout, gid, key), key) && !await askUnsaved([key], [tabKind(tab).name(tab)])) return false;
  if (tab.kind === 'shell') letShellGo(tab.name);
  setLayout(Layout.close(S.layout, gid, key));
  if (!Layout.groupOf(S.layout, key)) drop(key);
  return true;
}
async function tearOut(gid, key, at) {
  const tab = Layout.group(S.layout, gid)?.tabs.find((t) => t.key === key);
  if (tab?.kind === 'chat') return api.tabWindow({ ...tab, who: S.chatWith }, at);
  const page = tab?.kind === 'settings' && { page: Settings.page() };
  if (tab && await release(gid, key)) api.tabWindow({ ...tab, ...page }, at);
}
async function takeTab(data, gid, at = Infinity) {
  let p = null;
  try { p = JSON.parse(data); } catch { return; }
  if (!Layout.KINDS[p?.tab?.kind] || p.tab.kind === 'chat' || p.win === S.info.id || await api.tabTake(p.win, p.from, p.tab.key) !== true) return;
  repaint(p.tab.key);
  setLayout(Layout.move(Layout.open(S.layout, p.tab, { group: gid }), p.tab.key, gid, gid, at));
}
const leaveOk = () => {
  const tabs = [...D.open.keys()].filter(isDirty).map((k) => Layout.groupOf(S.layout, k)?.tabs.find((t) => t.key === k)).filter(Boolean);
  return tabs.length ? askUnsaved(tabs.map((t) => t.key), tabs.map((t) => tabKind(t).name(t))) : Promise.resolve(true);
};

function tabMenu(gid, key, e) {
  const l = S.layout, lg = Layout.group(l, gid), t = lg.tabs.find((x) => x.key === key), T = tabKind(t), chat = t.kind === 'chat';
  const path = T.path?.(t), stuck = !!splitStuck(gid, key);
  const copy = (text) => api.copy(text);
  M3.menu({ label: `The tab ${T.name(t)}`, items: [
    { value: 'close', label: 'Close', shortcut: 'Ctrl+W', onClick: () => closeTab(key, gid) },
    { value: 'close-others', label: 'Close others', onClick: () => closeMany(gid, 'others', key) },
    { value: 'close-right', label: 'Close to the right', onClick: () => closeMany(gid, 'right', key) },
    { value: 'close-saved', label: 'Close saved', onClick: () => closeMany(gid, 'saved', key) },
    { value: 'close-all', label: 'Close all', onClick: () => closeMany(gid, 'all', key) },
    'divider',
    { value: 'copy-path', label: 'Copy path', disabled: !path, onClick: () => copy(path) },
    { value: 'copy-rel', label: 'Copy relative path', disabled: !path, onClick: () => copy(T.rel(t)) },
    'divider',
    ...(t.kind === 'shell' ? [{ value: 'rename', label: 'Rename', onClick: () => renameShell(t.name) }] : []),
    { value: 'reveal', label: 'Reveal in side bar', disabled: !T.reveal || (T.path && !T.rel(t)), onClick: () => T.reveal(t) },
    'divider',
    { value: 'temporary', label: 'Make temporary', disabled: !!t.temporary || !Layout.canBeTemporary(t) || isDirty(key), onClick: () => setLayout(Layout.makeTemporary(S.layout, gid, key)) },
    { value: 'pin', label: t.pinned ? 'Unpin' : 'Pin', disabled: chat, onClick: () => setLayout(Layout.pin(S.layout, gid, key, !t.pinned)) },
    'divider',
    { value: 'split-right', label: 'Split right', shortcut: 'Ctrl+\\', disabled: stuck, onClick: () => splitTab(gid, key, 'right') },
    { value: 'split-down', label: 'Split down', disabled: stuck, onClick: () => splitTab(gid, key, 'down') },
    { value: 'new-window', label: chat ? 'Open in a new window' : 'Move to a new window', onClick: () => tearOut(gid, key) },
  ] }).open(e.target.closest('[data-key]'), M3.atPointer(e));
}
function tabList(gid, button) {
  const lg = Layout.group(S.layout, gid);
  M3.menu({ label: 'Open tabs', choices: true, items: lg.tabs.map((t) => ({ value: t.key, label: tabKind(t).name(t), icon: tabKind(t).icon(t), selected: t.key === lg.active, onClick: () => showTab(t.key, gid) })) })
    .open(button, { align: 'end' });
}

function groupOnPage(id) {
  let g = G.get(id);
  if (g) return g;
  const actions = h('span', { class: 'group-actions' });
  const crumbs = h('div', { class: 'crumbs', 'aria-label': 'Where this file is', hidden: true }), body = h('div', { class: 'group-body' });
  const groups = h('div', { class: 'flex items-center gap-3' });
  const fab = h('div', { class: 'contents' });
  const float = h('div', { class: 'page-actions pointer-events-auto absolute bottom-6 right-6 flex items-end gap-3', role: 'toolbar', 'aria-label': 'Page actions' }, groups, fab);
  const centre = h('div', { class: 'page-actions pointer-events-auto absolute bottom-6 left-1/2 flex -translate-x-1/2' });
  const over = h('div', { class: 'page-over pointer-events-none absolute inset-0 z-10' }, centre, float);
  body.append(over);
  g = { id, actions, float, groups, fab, centre, over, crumbs, body, views: {}, busy: null, overlay: null, code: null, codeEl: null, codeFor: null, codeKey: null, viewStates: {}, doc: null, find: null,
    el: h('section', { class: 'egroup', 'data-group': id, 'aria-label': 'Editor group' }, crumbs, body) };
  G.set(id, g);
  wireGroup(g);
  return g;
}
function dropGroup(g) {
  const own = new Set([g.busy, g.none, g.overlay, g.over, ...Object.values(g.views)]);
  for (const el of [...g.body.children]) if (!own.has(el)) { el.hidden = true; el._tab = null; moveInto($('#pages'), el); }
  for (const box of g.el.querySelectorAll('[data-shell-box]')) moveInto($('#pages'), box);
  g.code?.dispose();
  g.el.remove();
  G.delete(g.id);
  if (D.fileGroup === g.id) D.fileGroup = null;
}

const nodeAt = (path) => path.reduce((n, i) => n.kids[i], S.layout.grid);
function paintGrid() {
  const l = S.layout, root = $('#groups'), shape = JSON.stringify(l.grid, (k, v) => (k === 'sizes' ? undefined : v));
  for (const g of [...G.values()]) if (!Layout.group(l, g.id)) dropGroup(g);
  if (root._shape !== shape) {
    root._shape = shape;
    const slots = [];
    const build = (node, path) => {
      if (node.group) return slots[slots.push([h('div'), groupOnPage(node.group).el]) - 1][0];
      const box = h('div', { class: `gsplit gsplit-${node.dir}` });
      node.kids.forEach((k, i) => box.append(...(i ? [sash(path, i, node.dir)] : []), build(k, [...path, i])));
      return box;
    };
    const tree = build(l.grid, []);
    for (const [, el] of slots) moveInto($('#pages'), el);
    root.replaceChildren(tree);
    for (const [slot, el] of slots) { moveInto(slot.parentElement, el, slot); slot.remove(); }
  }
  const size = (node, el) => {
    if (node.group) return;
    const kids = [...el.children].filter((c) => !c.classList.contains('sash'));
    node.kids.forEach((k, i) => { kids[i].style.flex = `${node.sizes[i]} 1 0`; size(k, kids[i]); });
  };
  root.firstElementChild.style.flex = '';
  size(l.grid, root.firstElementChild);
  const zoomed = l.zoom && G.get(l.zoom).el;
  for (const el of root.querySelectorAll('.gsplit, .egroup, .sash')) {
    el.style.display = zoomed && !el.contains(zoomed) ? 'none' : '';
    if (zoomed && el.contains(zoomed)) el.style.flex = '1 1 0';
  }
}
function sash(path, i, dir) {
  const row = dir === 'row';
  const el = h('div', { class: 'sash', role: 'separator', 'aria-orientation': row ? 'vertical' : 'horizontal', 'aria-label': 'Editor group sizes', title: 'Drag to resize; double-click for equal sizes' });
  el.addEventListener('mousedown', (e) => {
    const r = el.parentElement.getBoundingClientRect();
    drag(e, (x, y) => {
      const sizes = [...nodeAt(path).sizes], pair = sizes[i - 1] + sizes[i], before = sizes.slice(0, i - 1).reduce((a, b) => a + b, 0);
      sizes[i - 1] = Math.max(0, Math.min(pair, (row ? (x - r.left) / r.width : (y - r.top) / r.height) - before));
      sizes[i] = pair - sizes[i - 1];
      S.layout = Layout.withSizes(S.layout, path, sizes);
      paintGrid();
    }, !row);
  });
  el.addEventListener('dblclick', () => setLayout(Layout.withSizes(S.layout, path, nodeAt(path).sizes.map((_, n, all) => 1 / all.length))));
  return el;
}

function paintGroups() {
  const l = S.layout;
  paintGrid();
  const asks = new Map();
  for (const id of Layout.order(l)) { const t = activeTab(id), page = t && tabKind(t).page && $(tabKind(t).page); if (page) asks.set(page, [...(asks.get(page) || []), id]); }
  const owner = new Map([...asks].map(([page, ids]) => [page, ids.includes(l.focus) ? l.focus : ids.find((id) => G.get(id).body === page.parentElement) || ids[0]]));
  for (const id of Layout.order(l)) {
    const g = G.get(id), tab = activeTab(id);
    g.el.classList.toggle('focus', id === l.focus);
    g.el.classList.toggle('no-tabs', !tab);
    paintArea(g, tab);
    paintCrumbs(g, tab);
    showPage(g, tab, owner);
  }
  for (const key of [...D.open.keys()]) if (!Layout.groupOf(l, key)) drop(key);
  paintTabs();
  theFilePage();
}
const NO_TABS_KEYS = ['chat', 'commands', 'quickOpen', 'search', 'terminal'];
const noTabs = () => h('section', { class: 'view view-none items-center justify-center gap-2 font-sans text-body-medium text-on-surface-variant', 'aria-label': 'No tab is open' },
  h('div', { class: 'pb-4 text-title-medium text-on-surface', 'data-no-session': '', text: 'No session running. Start one with + in Sessions.' }),
  NO_TABS_KEYS.map((id) => KEYS.find((k) => k[2] === id)).map(([key, words]) => h('div', { class: 'flex w-72 items-center justify-between gap-4' }, words,
    h('span', { class: 'rounded-small bg-surface-container-highest px-2 text-label-medium', text: key }))));
const paintNoSession = () => { for (const el of document.querySelectorAll('[data-no-session]')) el.hidden = !S.team || sessionsRun(); };
function showPage(g, tab, owner) {
  const T = tab && tabKind(tab), page = T?.page && $(T.page);
  let host = null;
  if (page && owner.get(page) !== g.id) {
    host = g.busy || (g.busy = g.body.appendChild(h('section', { class: 'view view-busy' }, h('span', { text: 'This shows in another group.' }),
      M3.button({ label: 'Show it here', variant: 'outlined', onClick: () => setLayout({ ...S.layout, focus: g.id }) }))));
  } else if (page) {
    if (page.parentElement !== g.body) g.body.append(page);
    host = page;
  } else if (T) host = g.views[T.view] || (g.views[T.view] = g.body.appendChild(h('section', { class: `view view-${T.view}` })));
  else {
    host = g.none || (g.none = g.body.appendChild(noTabs()));
    paintNoSession();
  }
  for (const el of g.body.children) if (el !== g.overlay && el !== g.over && !el.classList.contains('m3-float')) el.hidden = el !== host;
  if (g.shownKey !== undefined && g.shownKey !== tab?.key) M3.motion.fadeIn(host);
  g.shownKey = tab?.key;
  if (host === g.none || host === g.busy || (host._tab === tab.key && host._group === g.id)) return;
  host._tab = tab.key;
  host._group = g.id;
  T.paint(tab, { group: g.id, host });
}

function paintTabs() {
  const l = S.layout, all = [];
  for (const id of Layout.order(l)) {
    const g = G.get(id), lg = Layout.group(l, id);
    if (!g) continue;
    all.push(...lg.tabs.map((t) => ({ t, gid: id, T: tabKind(t), name: tabKind(t).name(t), note: tabKind(t).note?.(t), cls: tabKind(t).cls?.(t), badge: tabKind(t).badge?.(t), on: t.key === lg.active, dirty: isDirty(t.key) })));
    paintArea(g, activeTab(id));
    paintActions(g, activeTab(id));
  }
  paintDocHead(all);
  const rows = all.filter((r) => r.t.kind !== 'chat');
  paintFacts();
  foldSum('editors', rows.length ? `${rows.length} open` : '', true);
  const wasRow = $('#grp-editors .current'), wasAt = wasRow?.getBoundingClientRect();
  keyed($('#grp-editors'), rows.map((r) => [r.gid, r.t.key, r.name, r.on && r.gid === l.focus, r.dirty]), () => (rows.length ? rows.map(({ t, gid, T, name, on, dirty }) => h('div', {
    class: `ed-row group/ed state-layer mx-2 flex h-7 shrink-0 cursor-pointer select-none items-center gap-2 rounded-full pr-0.5 pl-3 font-sans text-label-large text-on-surface current:bg-primary-container current:text-label-large-emphasized current:text-on-primary-container${on && gid === l.focus ? ' current' : ''}${dirty ? ' dirty' : ''}`,
    role: 'button', tabindex: 0, 'data-key': t.key, 'data-group': gid, title: T.title(t) }, T.icon(t), h('span', { class: 'ed-name min-w-0 shrink truncate', text: name }),
  h('span', { class: 'ed-dir min-w-0 flex-1 truncate text-label-small text-on-surface-variant', text: t.kind === 'note' ? 'docs' : t.kind === 'diff' ? `${base(t.repo)} · ${T.note(t)}` : T.path ? folderOf(T.title(t)).replace(/\/$/, '') : '' }),
  withId(M3.iconButton({ icon: dirty ? 'circle' : 'close', label: dirty ? `Close ${name}: not saved, asks first` : `Close ${name} (ctrl+w)` }), null, { 'data-close': t.key, class: dirty ? null : 'invisible group-hover/ed:visible group-focus-within/ed:visible' })))
    : h('div', { class: 'side-empty', text: 'No open editors.' })));
  const nowRow = $('#grp-editors .current');
  if (wasRow && nowRow && nowRow !== wasRow && nowRow.dataset.key !== wasRow.dataset.key) M3.motion.highlight(wasAt, nowRow);
}
const pillAttrs = (t, on, gid) => ({ 'data-key': t.key, 'data-from': gid, 'data-tab-kind': t.kind, 'data-area': areaOf(t), draggable: 'true', class: `mx-1 self-center${on ? ' on' : ''}` });
function tabOnStrip({ t, gid, T, name, note, cls, badge, on, dirty }) {
  const own = T.picture?.(t), lead = own ? { picture: own } : T.glyph ? { icon: T.glyph } : { picture: Files.picture(name) };
  if (T.hides) return withId(M3.editorTab({ label: name, ...lead, active: on, onHide: () => closeTab(t.key, gid) }), null, pillAttrs(t, on, gid));
  const tab = M3.editorTab({ label: name, ...lead, note, tip: T.title(t), active: on, onKeep: t.temporary ? () => setLayout(Layout.keepOpen(S.layout, gid, t.key)) : null,
    closeLabel: dirty ? `Close ${name}: not saved, asks first` : `Close ${name} (ctrl+w)`,
    closeIcon: dirty ? 'circle' : 'close', closeShows: dirty ? 'always' : 'hover', onClose: () => closeTab(t.key, gid) });
  if (badge) tab.querySelector('[data-part="label"]')?.after(badge);
  const attrs = pillAttrs(t, on, gid);
  return withId(tab, null, { ...attrs, 'aria-label': t.pinned ? `${name}, pinned` : null, class: [attrs.class, 'doc-tab', cls, dirty && 'dirty', t.pinned && 'pinned'].filter(Boolean).join(' ') });
}
const actionsFor = (tab, gid) => ACTIONS.filter((a) => (a.kind === '*' || a.kind === tab.kind) && (!a.when || a.when(tab, gid))).sort((a, b) => a.order - b.order);
const valueOf = (v, tab, gid) => (typeof v === 'function' ? v(tab, gid) : v);
function paintActions(g, tab) {
  const list = (tab ? actionsFor(tab, g.id) : ACTIONS.filter((a) => a.empty)).map((a) => ({ a, title: valueOf(a.title, tab, g.id), icon: valueOf(a.icon, tab, g.id), text: valueOf(a.text, tab, g.id),
    pressed: a.pressed ? !!a.pressed(tab, g.id) : null, off: !!a.disabled?.(tab, g.id), count: valueOf(a.badge, tab, g.id) }));
  const at = (place) => list.filter((x) => x.a.place === place);
  const top = at('top'), float = at('float'), centre = at('centre');
  keyed(g.actions, [tab?.key, top.map(({ a, title, icon, pressed, off, count }) => [a.id, title, icon, pressed, off, count])], () => top.map(({ a, title, icon, pressed, off, count }) => withId(
    M3.iconButton({ icon, label: title, toggle: pressed !== null, selected: !!pressed, disabled: off, badge: count && M3.countBadge({ count, role: 'secondary', label: title }) }), null, { 'data-action': a.id })));
  const extended = ({ a, title, icon, text, off }) => M3.tooltip(withId(M3.button({ label: text, icon, size: 48, disabled: off }), null, { 'data-action': a.id, 'data-tone': a.tone, 'aria-label': title, class: 'shadow-level-3' }), title);
  keyed(g.centre, [tab?.key, centre.map(({ a, title, icon, text, off }) => [a.id, title, icon, text, off])], () => centre.map(extended));
  const inPill = ({ a, title, icon, text, pressed, off }) => (a.part ? a.part(tab, g.id) : a.menu
    ? M3.tooltip(withId(M3.button({ label: text, variant: 'quiet', size: 48, disabled: off, trailing: 'keyboard_arrow_down' }), null, { 'data-action': a.id, 'aria-haspopup': 'menu' }), title)
    : withId(M3.iconButton({ icon, label: title, variant: a.variant, toggle: pressed !== null, selected: !!pressed, size: 48, disabled: off }), null, { 'data-action': a.id, 'data-tone': a.tone }));
  const names = [...new Set(float.map((x) => x.a.group))], was = new Set([...g.groups.children].map((el) => el.dataset.group));
  if (keyed(g.groups, [tab?.key, float.map(({ a, pressed, text }) => [a.id, a.group, pressed !== null, text])], () => names.map((name) => {
    const mine = float.filter((x) => x.a.group === name), ask = mine[0].a.question;
    if (ask) {
      return withId(M3.buttonGroup({ label: ask, buttons: [h('span', { class: 'px-4 font-sans text-label-large text-on-surface', text: ask }),
        ...mine.map(({ a, title, text, off }) => M3.tooltip(withId(M3.button({ label: text, variant: a.variant || 'filled', size: 48, disabled: off }), null, { 'data-action': a.id, 'data-tone': a.tone, 'aria-label': title }), title))] }), null, { 'data-group': name });
    }
    return withId(mine[0].text && !mine[0].a.menu ? extended(mine[0]) : M3.buttonGroup({ buttons: mine.map(inPill) }), null, { 'data-group': name });
  }))) {
    for (const el of g.groups.children) if (!was.has(el.dataset.group)) M3.enter(el);
  }
  const spot = list.find((x) => x.a.place === 'edit'), spec = spot && { ...spot.a.edit(tab, g.id), disabled: spot.off };
  keyed(g.fab, [tab?.key, spec ?? null], () => (spec ? h('div', { class: 'contents', 'data-edit': spot.a.id }, M3.editActions(spec)) : []));
  for (const { a, title, icon, text, pressed, off } of float) if (!text && !a.part) g.groups.querySelector(`[data-action="${a.id}"]`).set({ selected: pressed ?? undefined, icon, label: title, disabled: off });
}
function paintCrumbs(g, tab) {
  const segs = (tab && tabKind(tab).crumbs?.(tab)) || null;
  g.crumbs.hidden = !segs;
  keyed(g.crumbs, segs || 'none', () => (segs || []).flatMap((s, i) => [i ? h('span', { class: 'crumb-sep', 'aria-hidden': 'true', text: '›' }) : null,
    i < segs.length - 1 && s.reveal ? M3.pressMorph(h('button', { type: 'button', class: 'crumb', 'data-reveal': s.reveal, title: `Show ${s.reveal} in Files`, text: s.text }))
      : h('span', { class: `crumb${i === segs.length - 1 ? ' last' : ''}`, text: s.text })]));
}
async function revealInFiles(path) {
  if (!S.layout.sideOpen || S.layout.activity !== 'code') setLayout({ ...S.layout, activity: 'code', sideOpen: true });
  if (prefs.folded.files) document.querySelector('.group[data-group="files"] .fold').click();
  const parts = path.split('/');
  for (let i = 1; i <= parts.length; i++) {
    const p = parts.slice(0, i).join('/'), find = () => [...document.querySelectorAll('#grp-files [data-path]')].find((r) => r.dataset.path === p && r.getClientRects().length);
    let row = find();
    for (let n = 0; n < 40 && !row; n++) { await new Promise((r) => setTimeout(r, 50)); row = find(); }
    if (!row) return status(`${path} is not in Files.`);
    if (row.getAttribute('aria-expanded') === 'false') row.click();
    if (i === parts.length) { row.scrollIntoView({ block: 'nearest' }); row.focus(); }
  }
  return null;
}

function clearDrop() {
  for (const el of document.querySelectorAll('.drop-before, .drop-after')) el.classList.remove('drop-before', 'drop-after');
  for (const g of G.values()) { g.overlay?.remove(); g.overlay = null; }
}
function endDrag() {
  D.drag = null;
  clearDrop();
  document.body.classList.remove('tab-dragging');
}
function dropZone(g, e) {
  const r = g.body.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
  return x < 1 / 3 ? 'left' : x > 2 / 3 ? 'right' : y < 1 / 3 ? 'up' : y > 2 / 3 ? 'down' : 'centre';
}
function wireGroup(g) {
  g.el.addEventListener('mousedown', () => { if (S.layout.focus !== g.id) setLayout({ ...S.layout, focus: g.id }); }, true);
  g.el.addEventListener('keydown', (e) => {
    const tab = activeTab(g.id);
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== 's' || !tab || viewOf(tab) !== 'file') return;
    e.preventDefault();
    e.stopPropagation();
    save(false, g.id);
  }, true);
  for (const el of [g.actions, g.float, g.centre]) el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-action]'), tab = activeTab(g.id);
    const a = b && ACTIONS.find((x) => x.id === b.dataset.action);
    if (a && (tab || a.empty)) a.run(tab, g.id, b);
  });
  g.crumbs.addEventListener('click', (e) => { const b = e.target.closest('[data-reveal]'); if (b) revealInFiles(b.dataset.reveal); });
  g.body.addEventListener('dragover', (e) => {
    if (!D.drag) return;
    e.preventDefault();
    const zone = dropZone(g, e);
    if (!g.overlay) { clearDrop(); g.overlay = g.body.appendChild(h('div', { class: 'drop-overlay' })); }
    g.overlay.dataset.zone = zone;
  });
  g.body.addEventListener('dragleave', (e) => { if (!g.body.contains(e.relatedTarget)) { g.overlay?.remove(); g.overlay = null; } });
  g.body.addEventListener('drop', (e) => {
    if (!D.drag) return;
    e.preventDefault();
    const { key, from, open, foreign } = D.drag, zone = dropZone(g, e);
    endDrag();
    if (foreign) takeTab(e.dataTransfer.getData(TAB_DATA), g.id);
    else if (open) open({ drop: { group: g.id, zone } });
    else if (zone !== 'centre') splitTab(from, key, zone, { moveIt: !(e.ctrlKey || e.metaKey), beside: g.id });
    else if (from !== g.id) setLayout(Layout.move(S.layout, key, from, g.id, Infinity, { copy: e.ctrlKey || e.metaKey }));
  });
}

async function readTab(tab) {
  if (tabKind(tab).read) return tabKind(tab).read(tab);
  if (tab.kind === 'doc') return { r: await api.call('doc_read', { path: tab.href }) };
  const raw = await api.call('files_read', { path: tab.path, raw: true });
  if (!raw.error) return { r: raw, editable: true, hash: raw.hash };
  const r = await api.call('files_read', { path: tab.path });
  return { r: r.error ? raw : r };
}
const fileTab = (path) => ({ kind: 'file', key: `file:${path}`, path });
function openDropped(tab, { group: gid, at = Infinity, zone: asked = 'centre' }) {
  const was = S.layout, { key } = tab, zone = Layout.group(was, gid).tabs.length ? asked : 'centre', opened = Layout.open(was, tab, { group: gid }), has = (l) => Layout.group(l, gid).tabs.findIndex((t) => t.key === key);
  const from = has(opened) < 0 ? Layout.groupOf(opened, key).id : gid, before = has(was) >= 0 && has(was) < at;
  const l = zone === 'centre' ? Layout.move(opened, key, from, gid, before ? at - 1 : at) : opened;
  setLayout(was.zoom ? l : { ...l, zoom: null, pair: null });
  if (zone !== 'centre') splitTab(from, key, zone, { moveIt: true, beside: gid });
}
function keepEdited(key) {
  const next = S.layout.groups.reduce((l, g) => Layout.keepOpen(l, g.id, key), S.layout);
  if (next !== S.layout) setLayout(next);
}

function codeEditor(g, monaco) {
  if (g.code) return g.code;
  g.codeEl = h('div', { class: 'code-host' });
  g.code = monaco.editor.create(g.codeEl, { ...Editor.OPTIONS, readOnly: true, glyphMargin: true });
  Editor.endMark(g.code, 'End of file');
  g.code.onDidAttemptReadOnlyEdit(() => status('This file can only be read here.'));
  watchComments(g.code, () => (g.codeKey?.startsWith('file:') ? { names: [g.codeKey.slice(5)], side: 'new' } : null));
  return g.code;
}
async function mountCode(g, body, tab, rt) {
  const monaco = await Editor.load();
  if (!body.isConnected || D.open.get(tab.key) !== rt) return;
  if (!rt.model) {
    rt.model = monaco.editor.createModel(rt.r.text, undefined, monaco.Uri.from({ scheme: tab.kind, path: `/${rt.r.path}` }));
    rt.saved = rt.model.getAlternativeVersionId();
    rt.model.onDidChangeContent(() => { if (!rt.syncing) keepEdited(rt.key || tab.key); paintTabs(); tabKind(tab).changed?.(tab, rt); });
  }
  const ed = codeEditor(g, monaco);
  if (g.codeFor && g.codeFor !== rt && g.codeFor.model && !g.codeFor.model.isDisposed()) g.viewStates[g.codeKey] = ed.saveViewState();
  body.replaceChildren(g.codeEl);
  ed.setModel(rt.model);
  ed.updateOptions({ readOnly: !rt.editable });
  if (g.viewStates[tab.key]) ed.restoreViewState(g.viewStates[tab.key]);
  g.codeFor = rt;
  g.codeKey = tab.key;
  const line = D.reveal?.key === tab.key && D.reveal.line;
  ed.layout();
  if (line) {
    D.reveal = null;
    ed.setPosition({ lineNumber: line, column: 1 });
    ed.revealLineInCenter(line);
    const top = ed.getVisibleRanges()[0]?.startLineNumber;
    if (top > 1) ed.setScrollTop(ed.getTopForLineNumber(top));
    ed.focus();
  }
  markMatches(ed);
  paintReviewComments();
}

function filePage(g, draw) {
  if (!g.fileBody) {
    g.views.file.append(g.fileBody = h('div', { class: 'file-body' }));
    g.fileBody.addEventListener('contextmenu', (e) => {
      const picked = String(getSelection()).trim();
      if (!picked || !e.target.closest('.fv-md')) return;
      e.preventDefault();
      M3.menu({ label: 'The selection', items: [{ value: 'pad', label: 'Keep as a doc', onClick: () => pinFile(g.doc, picked) }] }).open(g.fileBody, M3.atPointer(e));
    });
  }
  g.doc = g.find = null;
  draw();
  D.fileShown = null;
  theFilePage();
  paintTabs();
}
const ENCODINGS = { 'utf-8-sig': 'UTF-8 with BOM', 'utf-16-le': 'UTF-16 LE', 'utf-16-be': 'UTF-16 BE', cp1252: 'Windows 1252', 'latin-1': 'Latin-1' };
function paintFacts() {
  const tab = activeTab(), rt = tab && D.open.get(tab.key), r = tab && viewOf(tab) === 'file' && rt?.r, d = tab?.kind === 'diff' && rt?.data;
  const lines = r && plural(r.lines, 'line');
  const text = r && !r.error ? [Files.humanSize(r.size), !r.binary && (r.truncated ? `the first ${lines} shown` : lines), ENCODINGS[r.encoding], r.eol, r.env ? 'environment file, never shown to a session' : !rt.editable && 'read only'].filter(Boolean).join(' · ')
    : d && !d.error && !d.binary ? `+${d.add} −${d.rem}` : '';
  const el = $('#sb-file-facts');
  el.textContent = text;
  el.title = d ? 'Lines added and taken out' : 'Size and lines of this file';
}
function theFilePage() {
  const showsFile = (g) => !!g?.fileBody && !g.views.file.hidden;
  if (showsFile(G.get(S.layout.focus))) D.fileGroup = S.layout.focus;
  else if (!showsFile(G.get(D.fileGroup))) D.fileGroup = [...G.values()].find(showsFile)?.id ?? null;
  const on = G.get(D.fileGroup) || null, shown = on && `${on.id}\n${activeTab(on.id)?.key}`;
  for (const g of G.values()) if (g.fileBody) { g.views.file.id = g === on ? 'view-file' : ''; g.fileBody.id = g === on ? 'file-body' : ''; }
  S.doc = on?.doc ?? null;
  S.fileFind = on?.find ?? null;
  if (D.fileShown === shown) return;
  D.fileShown = shown;
  paintSuggest();
}

async function paintFileTab(tab, { group }) {
  const g = G.get(group), shows = () => G.get(group) === g && Layout.group(S.layout, group)?.active === tab.key;
  if (tab.kind === 'file' && !tab.path) return closeTab(tab.key, group);
  let rt = D.open.get(tab.key);
  if (!rt) D.open.set(tab.key, rt = { r: null });
  if (!rt.r) await (rt.reading = rt.reading || M3.loadingOver(g.body, readTab(tab).then((got) => { Object.assign(rt, got); })));
  await M3.painted();
  if (!shows() || !rt.r) return null;
  const r = rt.r;
  return filePage(g, () => {
    if (r.error) return g.fileBody.replaceChildren(h('div', { class: 'empty', text: r.error }));
    g.doc = r.binary ? null : r;
    g.find = Files.view(g.fileBody, r, { code: r.binary ? null : (body) => mountCode(g, body, tab, rt), onPreview: colourPreview, mode: rt.mode });
    const head = tabKind(tab).head?.(tab);
    if (head) g.fileBody.querySelector('.fv').prepend(head);
    rt.foots = rt.foots || {};
    g.fileBody.querySelector('.fv').append(rt.foots[g.id] = rt.foots[g.id] || saveFoot(tab, rt, g.id));
    return null;
  });
}

function saveFoot(tab, rt, gid) {
  const said = h('span', { class: 'fv-said-line', role: 'status' });
  const reload = withId(M3.button({ label: 'Reload', variant: 'outlined', onClick: () => reloadFile(tab, rt) }), null, { title: 'Reload: drop your edits and show the file as it is now' });
  const keep = withId(M3.button({ label: 'Keep mine', onClick: () => save(true, gid) }), null, { title: 'Keep mine: save your text over the file' });
  const foot = h('div', { class: 'fv-foot', hidden: true }, said, reload, keep);
  foot.tell = (text, bad = false, changed = false) => {
    said.textContent = text;
    said.classList.toggle('bad', bad);
    reload.hidden = keep.hidden = !changed;
    foot.hidden = !text;
  };
  return foot;
}
const tellFoot = (rt, ...said) => Object.values(rt.foots || {}).forEach((f) => f.tell(...said));
async function save(force = false, gid = S.layout.focus) {
  const tab = activeTab(gid), rt = tab && D.open.get(tab.key), own = tab && tabKind(tab).write;
  if (tab && tabKind(tab).save) return tabKind(tab).save(tab);
  if (viewOf(tab) !== 'file' || !rt?.editable || !rt.model) return;
  let version = rt.model.getAlternativeVersionId();
  const text = rt.model.getValue(monaco.editor.EndOfLinePreference.LF);
  tellFoot(rt, 'saving…');
  const w = own ? await own(tab, text) : await api.call('files_write', { path: tab.path, text, hash: rt.hash, force });
  if (w.ok) {
    if (w.text != null && w.text !== text && rt.model.getAlternativeVersionId() === version) { rt.model.setValue(w.text); version = rt.model.getAlternativeVersionId(); }
    Object.assign(rt, { hash: w.hash, saved: version });
    tellFoot(rt, '');
    paintTabs();
    S.filesTree.refresh();
    return;
  }
  tellFoot(rt, w.changed ? `${w.error || 'The file changed on disk.'} Reload it, or keep yours?` : w.error || 'Not saved.', true, !!w.changed);
}
async function reloadFile(tab, rt) {
  const r = await api.call('files_read', { path: tab.path, raw: true });
  if (r.error) return tellFoot(rt, r.error, true);
  rt.model.setValue(r.text);
  Object.assign(rt, { r, hash: r.hash, saved: rt.model.getAlternativeVersionId() });
  tellFoot(rt, '');
  return paintTabs();
}

async function diskChanged(paths) {
  const hit = new Set(paths);
  for (const [key, rt] of D.open) {
    if (!key.startsWith('file:') || !hit.has(key.slice(5)) || !rt.editable || !rt.model || rt.model.isDisposed()) continue;
    const r = await api.call('files_read', { path: key.slice(5), raw: true });
    if (r.hash && r.hash === rt.hash) continue;
    if (r.error) { tellFoot(rt, 'This file is no longer on disk.', true); continue; }
    if (isDirty(key)) { tellFoot(rt, 'The file changed on disk. Reload it, or keep yours?', true, true); continue; }
    const m = rt.model;
    rt.syncing = true;
    m.pushEditOperations([], [{ range: m.getFullModelRange(), text: r.text }], () => null);
    rt.syncing = false;
    Object.assign(rt, { r, hash: r.hash, saved: m.getAlternativeVersionId() });
    tellFoot(rt, '');
  }
  paintTabs();
}
async function refreshDiffs() {
  for (const t of S.layout.groups.flatMap((g) => g.tabs)) {
    const rt = t.kind === 'diff' && !t.commit && D.open.get(t.key);
    if (!rt?.models) continue;
    const r = await api.call('diff', { repo: t.repo, path: t.path, letter: t.letter, stage: t.stage ?? null, commit: null, old: t.old ?? null });
    if (r.error || (r.before === rt.data?.before && r.after === rt.data?.after)) continue;
    rt.data = r;
    for (const [side, text] of [['original', r.before], ['modified', r.after]]) if (rt.models[side].getValue() !== text) rt.models[side].setValue(text);
    if (S.diff?.key === t.key) { S.diff.data = r; paintDiffHead(); }
  }
}

const newIn = (at, folder = false) => S.filesTree.create(at, folder, async (path) => {
  const r = await api.call('files_new', { path, folder });
  if (r.error) return r;
  S.filesTree.refresh();
  if (!folder) {
    const key = `file:${r.path}`;
    drop(key);
    D.open.set(key, { r, editable: true, hash: r.hash });
    D.reveal = { key, line: 1 };
    setLayout(Layout.open(S.layout, { kind: 'file', key, path: r.path }, { group: S.layout.focus }));
  }
  return r;
});
const focusedFolder = () => { const r = $('#grp-files .ft-row:focus') || $('#grp-files .ft-row.current'); return !r ? '' : r.classList.contains('ft-dir') ? r.dataset.path : folderOf(r.dataset.path).replace(/\/$/, ''); };

const filesUnder = (path) => S.layout.groups.flatMap((g) => g.tabs.filter((t) => t.key === `file:${path}` || t.key.startsWith(`file:${path}/`)).map((t) => [g.id, t.key]));
const unsaved = (path) => filesUnder(path).some(([, key]) => isDirty(key)) && `${path} has edits that are not saved. Save or close it first.`;
function closeUnder(path) {
  const shut = filesUnder(path);
  if (shut.length) setLayout(shut.reduce((l, [gid, key]) => Layout.close(l, gid, key), S.layout));
}
const cancelButton = (dialog) => M3.button({ label: 'Cancel', variant: 'text', onClick: () => dialog().closeDialog() });

async function moveFile(path, to) {
  const r = await api.call('files_move', { path, to });
  if (r.error) return r;
  for (const key of new Set(filesUnder(path).map(([, k]) => k))) {
    const rt = D.open.get(key), next = `${r.path}${key.slice(5 + path.length)}`;
    D.open.delete(key);
    if (rt) D.open.set(`file:${next}`, Object.assign(rt, { key: `file:${next}` }, rt.r && { r: { ...rt.r, path: next } }));
  }
  setLayout(Layout.renamed(S.layout, path, r.path));
  S.filesTree.refresh();
  return r;
}
const renameFile = (path) => S.filesTree.rename(path, (to) => moveFile(path, to));
const dropFile = async (path, folder) => { const r = await moveFile(path, `${folder}/${base(path)}`); if (r.error) status(`Not moved: ${r.error}`, 'bad'); };

const HEADLINE_NAME_MAX = 40;
function confirmDelete(name, body, run, kind = 'file') {
  const long = name.length > HEADLINE_NAME_MAX;
  const d = M3.dialog({ icon: 'delete', headline: `Delete ${long ? `this ${kind}` : name}?`, body: long ? `"${name}"\n\n${body}` : body, onClose: () => d.remove(),
    actions: [cancelButton(() => d), M3.button({ label: 'Delete', onClick: () => { d.closeDialog(); return run(); } })] });
  d.openDialog();
}
function deleteFile(path, folder) {
  const busy = unsaved(path);
  if (busy) return status(`Not deleted: ${busy}`, 'bad');
  return confirmDelete(base(path), `${folder ? 'The folder and all it holds go' : 'It goes'} to ai_sloth's backups folder, out of the task's folder; nothing is erased.`, async () => {
    const r = await api.call('files_delete', { path });
    if (r.error) return status(`Not deleted: ${r.error}`, 'bad');
    closeUnder(path);
    S.filesTree.refresh();
    return status(`Deleted ${path}. Kept in ${r.kept}.`, 'ok');
  });
}
const rowMenu = (e, row, label, items) => { e.preventDefault(); M3.menu({ label, items: pickedIds(row).length > 1 ? items : [...rowItems(row), ...items] }).open(row, M3.atPointer(e)); };
const pickedIds = (row) => { const all = row.closest('[aria-multiselectable]')?.picked() || []; return all.includes(row.dataset.id) ? all : [row.dataset.id]; };
const manyItems = (ids, { noun, link, copy = link, remove }) => [
  { value: 'open', label: `Open ${ids.length} in one tab`, icon: 'stacks', onClick: () => openStack(ids.map(link)) },
  { value: 'copy', label: `Copy ${ids.length} links`, icon: 'content_copy', onClick: () => api.copy(ids.map(copy).join('\n')) },
  remove && 'divider', remove && { value: 'delete', label: `Delete ${ids.length} ${noun}`, icon: 'delete', onClick: () => remove(ids) }].filter(Boolean);

function titleLine(title, rename, inset = true) {
  const f = M3.textField({ label: 'Title', value: title, variant: 'heading' }), input = f.input;
  f.classList.add('title-line', 'shrink-0', 'pt-4', 'pb-2', ...(inset ? ['px-6'] : []));
  input.readOnly = true;
  input.title = title;
  if (!rename) return f;
  const box = ['-mx-2', 'px-2', 'rounded-extra-small', 'outline-1', 'outline-solid', 'outline-primary'], naming = (on) => { input.readOnly = !on; input.classList.toggle('cursor-pointer', !on); box.forEach((c) => input.classList.toggle(c, on)); };
  naming(false);
  input.title = `${title}\nClick to rename`;
  input.addEventListener('focus', () => naming(true));
  input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') input.value = title; if (e.key === 'Enter' || e.key === 'Escape') input.blur(); });
  input.addEventListener('blur', () => { naming(false); const to = input.value.trim(); if (to && to !== title) rename(to); else input.value = title; });
  return f;
}

const openFiles = (paths) => openStack(paths.map((p) => `file:${p}`));
function fileMenu(path, folder, row, e) {
  const many = S.filesTree.picked();
  if (many.length > 1 && many.includes(path)) { M3.menu({ label: `Actions on ${many.length} files`, items: manyItems(many, { link: (p) => `file:${p}`, copy: (p) => p }) }).open(row, M3.atPointer(e)); return; }
  const copy = (text) => api.copy(text), at = folder ? path : folderOf(path).replace(/\/$/, '');
  M3.menu({ label: path ? `Actions on ${path}` : 'Actions on the task folder', items: [
    { label: 'New File', icon: 'note_add', onClick: () => setTimeout(() => newIn(at)) },
    { label: 'New Folder', icon: 'create_new_folder', onClick: () => setTimeout(() => newIn(at, true)) },
    'divider',
    { label: 'Copy Path', icon: 'content_copy', onClick: () => copy(path ? `${S.st?.cwd || ''}/${path}` : S.st?.cwd || '') },
    ...(path ? [
      { label: 'Copy Relative Path', icon: 'link', onClick: () => copy(path) },
      'divider',
      { label: 'Rename', icon: 'edit', onClick: () => setTimeout(() => renameFile(path)) },
      { label: 'Delete', icon: 'delete', onClick: () => deleteFile(path, folder) },
    ] : []),
    ...(path && !folder ? ['divider', ...rowItems(row)] : []),
  ] }).open(row, M3.atPointer(e));
}

async function pinFile(f, picked) {
  if (!f || !picked) return null;
  if (f.private) return status('Not added: this file is never shown to a session.', 'bad');
  const r = await api.call('pad_add', { title: `From ${f.name}`, text: f.prose || /\.md$/i.test(f.name) ? picked : `\`\`\`\n${picked}\n\`\`\`` });
  if (r.ok) { refreshState(true); refreshTaskDocs(); }
  return status(r.ok ? 'Kept as a doc.' : `Not kept as a doc: ${r.error || 'it was refused.'}`, r.ok ? 'ok' : 'bad');
}

const TEXT_ROOT = { pad: '#pad-body', file: '.fv-md', chat: '#items' };
function pageText(gid = S.layout.focus) {
  const g = G.get(gid), sel = TEXT_ROOT[viewOf(activeTab(gid))], el = sel && g?.body.querySelector(sel);
  return el?.getClientRects().length ? el : null;
}
function selectPage() {
  const el = pageText(), at = document.activeElement;
  if (!el || at?.closest('input, textarea, select, [contenteditable], .monaco-editor, .xterm')) return false;
  getSelection().selectAllChildren(el);
  return true;
}

const TEXT_FILE = /\.(md|txt|log|json|jsonl|csv|diff|patch)$/i;
async function openLink(href, how = {}) {
  if (/^https?:\/\//i.test(href)) return openWeb(href);
  const key = `doc:${href}`, open = () => openClicked({ kind: 'doc', key, href }, how);
  if (Files.mediaKind(href)) return open();
  if (TEXT_FILE.test(href)) {
    const r = await api.call('doc_read', { path: href });
    if (!r.error && !r.binary) {
      drop(key);
      D.open.set(key, { r });
      return open();
    }
  }
  if (!await api.open(href)) status(`${href} can't be opened: it is not a file in this task's folder`, 'bad');
}

function colourPreview(md) {
  for (const pre of md.querySelectorAll('pre[data-lang]')) Editor.colourBlock(pre, pre.dataset.lang).catch(() => {});
}

function paintNoteTab(tab) {
  if (tab.id) S.padId = tab.id;
  paintPadView();
  $('#pad-body').scrollTop = 0;
  Figure.drawAll($('#pad-body'));
}
function paintSettingsTab(tab) {
  Settings.paint();
  if (!$('#view-settings').firstChild) Settings.open(tab.page);
}

function showDiff({ repo, path, letter, stage = null, commit = null, from = null }, how = FROM_SIDE) {
  const tab = { kind: 'diff', key: `diff:${repo}|${path}|${stage || ''}|${commit || ''}`, repo, path, letter: { U: 'A', R: 'M', C: 'M' }[letter] || letter,
    ...(stage && { stage }), ...(commit && { commit }), ...(from && { old: from }), ...(letter === 'U' && { untracked: true }) };
  drop(tab.key);
  return openClicked(tab, how);
}

function blockButtons() {
  const mod = D.diff.getModifiedEditor(), bar = h('div', { class: 'diff-block absolute z-10 flex gap-1 rounded-full bg-surface-container-high p-1 shadow-level-2', role: 'group', 'aria-label': 'This change', hidden: true });
  let shown = null;
  const hide = () => { bar.hidden = true; shown = null; };
  const act = (icon, label, run) => withId(M3.iconButton({ icon, label, variant: icon === 'undo' ? 'standard' : 'filled', size: 32, onClick: () => { const c = shown; hide(); if (c) run(c); } }), null, { 'data-block': icon === 'undo' ? 'discard' : 'stage' });
  bar.append(act('undo', 'Discard block', discardChange), act('add', 'Stage block', stageChange));
  D.diffEl.append(bar);
  mod.onMouseMove((e) => {
    const n = e.target.position?.lineNumber, c = !D.reviewing && n && changeAt(false, n);
    if (!c) return hide();
    if (shown && shown.modifiedStartLineNumber === c.modifiedStartLineNumber) return;
    const host = D.diffEl.getBoundingClientRect(), box = mod.getDomNode().getBoundingClientRect(), first = Math.max(c.modifiedStartLineNumber, 1);
    shown = c;
    bar.hidden = false;
    const at = mod.getScrollTop(), top = Math.max(mod.getTopForLineNumber(first), at);
    const bottom = Math.min(mod.getBottomForLineNumber(Math.max(c.modifiedEndLineNumber, first)), at + mod.getLayoutInfo().height);
    bar.style.top = `${box.top - host.top + (top + bottom) / 2 - at - bar.offsetHeight / 2}px`;
    bar.style.left = `${box.left - host.left + (prefs.split ? -bar.offsetWidth / 2 : 4)}px`;
  });
  mod.onDidScrollChange(hide);
  D.diffEl.addEventListener('mouseleave', hide);
}
async function stageChange(c) {
  const { repo, path: file } = S.diff, span = (ed, s, e) => (e ? Array.from({ length: e - s + 1 }, (_, i) => ed.getModel().getLineContent(s + i)) : []);
  const r = await api.call('scm_stage_block', { repo, path: file, change: { originalStartLineNumber: c.originalStartLineNumber, originalEndLineNumber: c.originalEndLineNumber,
    modifiedStartLineNumber: c.modifiedStartLineNumber, modifiedEndLineNumber: c.modifiedEndLineNumber,
    before: span(D.diff.getOriginalEditor(), c.originalStartLineNumber, c.originalEndLineNumber), after: span(D.diff.getModifiedEditor(), c.modifiedStartLineNumber, c.modifiedEndLineNumber) } });
  if (r?.error) return status(r.error, 'bad');
  status(`Staged a block in ${base(file)}.`, 'ok');
  Scm.refresh();
}
function diffEditor(monaco) {
  if (D.diff) return D.diff;
  D.diffEl = h('div', { class: 'code-host' });
  D.diff = monaco.editor.createDiffEditor(D.diffEl, { ...Editor.OPTIONS, readOnly: true, originalEditable: false, renderSideBySide: prefs.split,
    useInlineViewWhenSpaceIsLimited: false, glyphMargin: true, wordWrap: 'on', diffWordWrap: 'on', hideUnchangedRegions: { enabled: true },
    renderMarginRevertIcon: false, renderGutterMenu: false, renderOverviewRuler: false, renderIndicators: false, minimap: { enabled: false }, ignoreTrimWhitespace: false });
  for (const [ed, before] of [[D.diff.getOriginalEditor(), true], [D.diff.getModifiedEditor(), false]]) {
    wireComments(monaco, ed, before);
    ed.onDidAttemptReadOnlyEdit(() => status('A change can only be read here: open the file to edit it.'));
  }
  blockButtons();
  Editor.endMark(D.diff.getModifiedEditor(), 'No more changes');
  Editor.endMark(D.diff.getOriginalEditor(), '');
  D.diff.onDidUpdateDiff(() => { paintComments(); paintReviewComments(); });
  for (const [ed, side] of [[D.diff.getOriginalEditor(), 'old'], [D.diff.getModifiedEditor(), 'new']]) {
    watchComments(ed, () => (S.diff ? { names: [`${S.diff.name}/${S.diff.path}`, S.diff.path], side } : null));
  }
  return D.diff;
}

function paintDiffHead() {
  if (S.diff && S.layout) paintTabs();
}
const diffSplit = (on) => { prefs.split = on; savePrefs(); paintDiff(); };
const diffMenu = (t, gid) => [
  { value: 'split', label: 'Side by side', icon: 'vertical_split', selected: !!prefs.split, onClick: () => diffSplit(true) },
  { value: 'inline', label: 'One column', icon: 'view_agenda', selected: !prefs.split, onClick: () => diffSplit(false) },
  ...(!t.commit && t.stage !== 'staged' ? ['divider', { value: 'discard', label: 'Discard all changes in this file', icon: 'undo',
    onClick: async () => { if (await Scm.discard(t.repo, { path: t.path, letter: t.untracked ? 'U' : t.letter })) closeTab(t.key, gid); } }] : [])];
const mdMode = (t) => { const r = viewOf(t) === 'file' && D.open.get(t.key)?.r; return r && !r.error && Files.previews(r) ? D.open.get(t.key).mode || 'rendered' : null; };
const mdShow = (t, mode) => { D.open.get(t.key).mode = mode; Tabs.repaint(t.key); };
function paintDiff() {
  paintDiffHead();
  if (!D.diff || !D.diffFor) return;
  D.diff.updateOptions({ renderSideBySide: prefs.split });
  paintComments();
}

async function paintDiffTab(tab) {
  let rt = D.open.get(tab.key);
  S.diff = { key: tab.key, repo: tab.repo, name: base(tab.repo), path: tab.path, letter: tab.letter, note: TABS.diff.note(tab), data: rt?.data || null,
    rel: !tab.commit && tab.stage !== 'staged' && tab.letter !== 'D' ? diffRel(tab) : null };
  markCurrent();
  paintDiffHead();
  if (!rt) {
    D.open.set(tab.key, rt = {});
    const r = await M3.loadingOver($('#diff-body'), api.call('diff', { repo: tab.repo, path: tab.path, letter: tab.letter, stage: tab.stage ?? null, commit: tab.commit ?? null, old: tab.old ?? null }));
    rt.data = r.error ? { error: r.error } : r;
  }
  if (S.diff.key !== tab.key || !rt.data) return;
  S.diff.data = rt.data;
  paintDiffHead();
  const d = rt.data, body = $('#diff-body');
  if (d.error || d.binary || (d.before === d.after && !d.add && !d.rem)) {
    body.replaceChildren(h('div', { class: 'empty', text: d.error ? `Could not read this change: ${d.error}` : d.binary ? 'A binary file: its change cannot be shown.' : 'No change in this file against the last commit.' }));
    return;
  }
  if (!body.querySelector('.code-host')) body.replaceChildren(M3.loadingBlock('Reading the change…'));
  const monaco = await Editor.load();
  if (S.diff.key !== tab.key || !D.open.has(tab.key)) return;
  const ed = diffEditor(monaco);
  const uri = (side) => monaco.Uri.from({ scheme: side, path: `/${tab.path}`, query: tab.key });
  rt.models = rt.models || { original: monaco.editor.createModel(d.before, undefined, uri('before')), modified: monaco.editor.createModel(d.after, undefined, uri('after')) };
  if (D.diffFor && D.diffFor !== rt && D.open.has(D.diffFor.key)) D.diffFor.viewState = ed.saveViewState();
  rt.key = tab.key;
  body.replaceChildren(D.diffEl);
  ed.setModel(rt.models);
  ed.updateOptions({ renderSideBySide: prefs.split });
  if (rt.viewState) ed.restoreViewState(rt.viewState);
  D.diffFor = rt;
  paintComments();
  paintReviewComments();
}

function wireComments(monaco, ed, before) {
  const hover = ed.createDecorationsCollection();
  D.reviewKeys = [...(D.reviewKeys || []), ed.createContextKey('slothReview', !!D.reviewing)];
  const glyph = (n) => D.reviewing && { glyphMarginClassName: 'rv-glyph', glyphMarginHoverMessage: { value: `Comment on line ${n}` } };
  ed.onMouseMove((e) => {
    const n = e.target.position?.lineNumber, o = n && glyph(n);
    hover.set(o ? [{ range: new monaco.Range(n, 1, n, 1), options: o }] : []);
  });
  ed.onMouseLeave(() => hover.clear());
  const act = (n) => (D.reviewing ? openComment(before, n) : changeAt(before, n) ? discardChange(changeAt(before, n))
    : status(S.diff?.rel ? 'No change on this line to discard.' : 'Only a change on disk in the task\'s folder can be discarded here.'));
  D.diffEl.addEventListener('pointerdown', (e) => {
    const n = e.button === 0 && e.target.closest('.rv-glyph') && ed.getDomNode()?.contains(e.target) && hover.getRange(0)?.startLineNumber;
    if (!n) return;
    e.stopPropagation();
    e.preventDefault();
    openComment(before, n);
  }, true);
  ed.addAction({ id: 'sloth.comment', label: 'Comment on this line', precondition: 'slothReview', contextMenuGroupId: 'navigation', run: (x) => openComment(before, x.getPosition().lineNumber) });
  ed.addAction({ id: 'sloth.discard', label: 'Discard this change', precondition: '!slothReview', contextMenuGroupId: 'navigation', run: (x) => act(x.getPosition().lineNumber) });
}
function setReviewing(on) {
  D.reviewing = on;
  for (const k of D.reviewKeys || []) k.set(on);
  if (!on) closeComment();
  paintTabs();
}
function changeAt(before, n) {
  if (!S.diff?.rel || !D.diff) return null;
  return (D.diff.getLineChanges() || []).find((c) => {
    const [s, e] = before ? [c.originalStartLineNumber, c.originalEndLineNumber] : [c.modifiedStartLineNumber, c.modifiedEndLineNumber];
    return e ? n >= s && n <= e : n === Math.max(s, 1);
  }) || null;
}
async function discardChange(c) {
  const { key, rel } = S.diff, rt = D.open.get(key), LF = monaco.editor.EndOfLinePreference.LF;
  if (!rel || !rt?.models || !await askYes({ icon: 'undo', hook: 'discard-change', headline: `Discard this change in ${base(rel)}?`, yes: 'Discard',
    body: 'Its lines go back to how they were before it. Undo on the message that follows puts them back.' })) return;
  const again = () => { drop(key); repaint(key); paintGroups(); Scm.refresh(); };
  const raw = await api.call('files_read', { path: rel, raw: true }), was = raw.text?.replace(/\r\n/g, '\n');
  if (raw.error || was !== rt.models.modified.getValue(LF)) { again(); return status(`Not discarded: ${raw.error || 'the file changed since this change was shown. It is shown again now.'}`, 'bad'); }
  const w = await api.call('files_write', { path: rel, text: Layout.revertChange(rt.models.original.getValue(LF), was, c), hash: raw.hash });
  if (w.error) return status(`Not discarded: ${w.error}`, 'bad');
  again();
  status(`Discarded a change in ${base(rel)}.`, 'ok', { action: 'Undo', ms: 10000, onAction: async () => {
    const u = await api.call('files_write', { path: rel, text: was, hash: w.hash });
    if (u.error) status(`Not undone: ${u.error}`, 'bad'); else again();
  } });
}
function openComment(before, n) {
  closeEditor();
  S.openComment = null;
  D.comment = { before, n };
  paintComments();
}
function closeComment() {
  if (!D.comment && !S.openComment) return;
  D.comment = S.openComment = null;
  paintComments();
}

function paintComments() {
  for (const z of D.zones) { z.ro.disconnect(); z.ed.changeViewZones((a) => a.removeZone(z.id)); }
  D.zones = [];
  if (!D.diff || !D.diffFor || !S.diff) return;
  paintTabs();
  const orig = D.diff.getOriginalEditor(), mod = D.diff.getModifiedEditor(), where = `${S.diff.name}/${S.diff.path}`;
  const changes = D.diff.getLineChanges() || [];
  const at = (before, n) => (!before ? [mod, n] : prefs.split ? [orig, n] : [mod, Layout.toModified(n, changes)]);
  const shut = () => { S.openComment = null; paintComments(); };
  for (const c of review().filter((x) => x.where === where)) {
    const remove = () => { unhold('review', [c]); shut(); status('Comment deleted.', 'ok', { action: 'Undo', ms: 10000, onAction: () => { review().push(c); saveHeld('review'); paintComments(); } }); };
    zone(...at(c.before, c.n), h('div', { class: 'rv-held my-1' }, commentView({ author: 'You', badge: M3.statusBadge({ label: 'pending', icon: null, small: true }), body: c.comment,
      onEdit: (t) => { c.comment = t; saveHeld('review'); shut(); }, onDelete: remove })));
  }
  if (D.comment) {
    const { before, n } = D.comment, [ed, after] = at(before, n), model = (before ? orig : mod).getModel();
    const head = h('div', { class: 'flex items-center gap-2 text-label-medium text-on-surface-variant' }, M3.avatar({ initials: myInitials(), size: 24 }), `New comment on line ${n}${before ? ' (before the change)' : ''}`);
    const box = commentEditor({ head, onCancel: closeEditor, onSave: (text) => {
      addComment({ n, text: model.getLineContent(n), before, where }, text);
      D.comment = null;
      paintComments();
      status(`Added to your review: ${plural(review().length, 'comment')}.`, 'ok');
    } });
    zone(ed, after, box);
    ed.revealLineInCenterIfOutsideViewport(after);
    requestAnimationFrame(() => box.querySelector('textarea')?.focus({ preventScroll: true }));
  }
}
function zone(ed, after, content) {
  const inner = h('div', { class: 'rv-zone-in' }, content), node = h('div', { class: 'rv-zone' }, inner);
  for (const kind of ['mousedown', 'mouseup', 'keydown', 'keypress', 'keyup', 'paste', 'copy', 'cut']) {
    node.addEventListener(kind, (e) => { if (kind === 'keydown' && e.key === 'Escape') closeEditor(); e.stopPropagation(); });
  }
  const spec = { afterLineNumber: after, heightInPx: 64, domNode: node };
  let id;
  ed.changeViewZones((a) => { id = a.addZone(spec); });
  const ro = new ResizeObserver(() => {
    const tall = Math.ceil(inner.getBoundingClientRect().height);
    if (tall && tall !== spec.heightInPx) { spec.heightInPx = tall; ed.changeViewZones((a) => a.layoutZone(id)); }
  });
  ro.observe(inner);
  D.zones.push({ ed, id, ro });
}

const shownEditor = () => {
  const g = G.get(S.layout.focus);
  return S.view === 'diff' && D.diffEl?.isConnected ? D.diff.getModifiedEditor() : S.view === 'file' && g?.codeEl?.isConnected ? g.code : null;
};
const Docs = {
  page(way) { const ed = shownEditor(); if (ed) ed.setScrollTop(ed.getScrollTop() + way * ed.getLayoutInfo().height * 0.9); return !!ed; },
  find() { const ed = shownEditor(); return ed && { focus: () => { ed.focus(); ed.getAction('actions.find').run(); } }; },
  focus() { shownEditor()?.focus(); },
  closeComment, leaveOk,
};

const Tabs = {
  open: openTab, show: showTab, close: closeTab, split: splitTab, active: activeTab, isDirty, reveal: revealInFiles, paint: () => S.layout && paintTabs(),
  register(kind, def) { TABS[kind] = { ...TABS[kind], ...def }; if (S.layout) applyLayout(); },
  action(action) { ACTIONS = [...ACTIONS.filter((a) => a.id !== action.id), { order: 50, kind: '*', place: 'float', group: 'page', ...action }]; if (S.layout) paintTabs(); },
  repaint(key) { repaint(key); applyLayout(); },
  group: (id = S.layout.focus) => G.get(id) || null,
};

function wireDocs() {
  const eds = $('#grp-editors'), row = (e) => e.target.closest('[data-key]');
  eds.addEventListener('click', (e) => { const r = row(e); if (!r) return; if (e.target.closest('[data-close]')) closeTab(r.dataset.key, r.dataset.group); else showTab(r.dataset.key, r.dataset.group); });
  eds.addEventListener('auxclick', (e) => { const r = row(e); if (e.button === 1 && r) { e.preventDefault(); closeTab(r.dataset.key, r.dataset.group); } });
  eds.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.dataset.key) { e.preventDefault(); showTab(e.target.dataset.key, e.target.dataset.group); } });
  const OPENS = '[data-path]:not([aria-expanded]):not([aria-disabled="true"]), [role=option][data-id], [role=treeitem][data-id]:not([aria-expanded])', keepOnceOpened = async () => {
    await M3.painted();
    const t = activeTab();
    if (t) setLayout(Layout.keepOpen(S.layout, S.layout.focus, t.key));
  };
  $('#side-scroll').addEventListener('dblclick', (e) => { if (e.target.closest(OPENS)) keepOnceOpened(); });
  $('#side-scroll').addEventListener('keydown', (e) => { if (e.key !== 'Enter' || !e.target.matches(OPENS)) return; if (!e.defaultPrevented) { e.preventDefault(); e.target.click(); } keepOnceOpened(); });
  document.addEventListener('dragend', endDrag);
  new ResizeObserver(() => document.documentElement.style.setProperty('--composer-h', `${$('#composer').offsetHeight}px`)).observe($('#composer'));
  $('#files-add').addEventListener('click', () => newIn(focusedFolder()));
  $('#files-folder').addEventListener('click', () => newIn(focusedFolder(), true));
  eds.addEventListener('contextmenu', (e) => { const r = row(e); if (r) { e.preventDefault(); tabMenu(r.dataset.group, r.dataset.key, e); } });
}
addEventListener('DOMContentLoaded', wireDocs);
