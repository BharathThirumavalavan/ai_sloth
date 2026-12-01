'use strict';
// The editor groups: everything read or edited is a tab in a group, the chat too. What an open tab holds (its text,
// its model, its change) lives in D.open by the tab's key, shared by every group that shows it.

const D = { open: new Map(), diff: null, diffEl: null, diffFor: null, zones: [], comment: null, reveal: null, drag: null, fileGroup: null, newStart: '' };
// What each group has on the page, by its id: { id, el, strip, actions, crumbs, body, views (its own pages, by name),
// code (its editor), doc and find (the file it shows and that file's find box) }.
const G = new Map();
// the editor of the file page the window goes by (the focused group's, else the one a file was shown in last)
Object.defineProperty(D, 'code', { get: () => G.get(D.fileGroup)?.code ?? null });
const base = (p) => String(p).split('/').pop();
const folderOf = (p) => p.slice(0, p.lastIndexOf('/') + 1);
const STAGES = { staged: 'Index', changes: 'Working Tree' };
const noteTitle = (id) => (!id ? 'Notepad' : id === 'words' ? 'Words used in this task' : S.st?.pad?.find((e) => e.id === id)?.title || 'Note');
// A file's or a change's path inside the task's folder, or null when it is outside it (a report in the notes folder).
const inFolder = (abs) => { const root = `${S.st?.cwd || ''}/`; return root !== '/' && abs.startsWith(root) ? abs.slice(root.length) : null; };
const diffRel = (t) => (t.repo === S.st?.cwd ? t.path : inFolder(`${t.repo}/${t.path}`));
const crumbsOf = (rel) => rel.split('/').map((text, i, all) => ({ text, reveal: all.slice(0, i + 1).join('/') }));

// Each kind of tab. view: the name the window knows its page by (S.view). page: the one element of the window that
// shows it, moved into the group whose tab is shown; without one the group makes a page of its own for the kind.
// name, note (grey words after the name), cls (classes on its tab: a file with errors is red), title (its tooltip),
// icon. glyph: its tab's Material Symbol (a file's tab without one shows its type). hides: its × only hides the tab. paint(tab, { group, host }): draws it. path and
// rel: what Copy Path and Copy Relative Path copy. text: what Copy all copies, else the page's words. crumbs: its breadcrumbs, [{ text, reveal (a path in Files) }].
// reveal(tab): Reveal in Side Bar. dirty(tab): edits not saved, for a kind that is not a Monaco model (settings).
// A kind on the file page (view 'file') that is no file: read(tab) gives { r, editable }, write(tab, text) saves it
// ({ ok, error, text: the text as saved when it changed }), changed(tab, rt) hears each edit.
const TABS = {
  chat: { view: 'chat', page: '#page-chat', glyph: 'forum', name: () => 'Chat', title: () => 'The chat with the coordinator (ctrl+alt+i)', icon: () => shellIcon('chat'), paint: () => {} },
  settings: { view: 'settings', page: '#view-settings', glyph: 'settings', name: () => 'Settings', title: () => 'Settings (ctrl+,)', icon: () => shellIcon('settings'), paint: () => paintSettingsTab(), dirty: () => Settings.dirty() },
  file: { view: 'file', name: (t) => (t.path ? base(t.path) : 'New file'), title: (t) => t.path || 'New file', icon: (t) => Files.iconFor(t.path ? base(t.path) : 'new.txt'), paint: (t, at) => paintFileTab(t, at),
    text: (t) => D.open.get(t.key)?.r?.text, path: (t) => t.path && `${S.st?.cwd || ''}/${t.path}`, rel: (t) => t.path, crumbs: (t) => (t.path ? crumbsOf(t.path) : null), reveal: (t) => t.path && revealInFiles(t.path) },
  doc: { view: 'file', name: (t) => base(t.href), title: (t) => t.href, icon: (t) => Files.iconFor(base(t.href)), paint: (t, at) => paintFileTab(t, at),
    text: (t) => D.open.get(t.key)?.r?.text, path: (t) => t.href, rel: (t) => inFolder(t.href) || t.href, crumbs: (t) => t.href.split('/').filter(Boolean).slice(-3).map((text) => ({ text })) },
  diff: { view: 'diff', page: '#view-diff', name: (t) => base(t.path), note: (t) => (t.commit ? t.commit.slice(0, 7) : STAGES[t.stage || 'changes']),
    title: (t) => `${base(t.repo)}/${t.path}`, icon: (t) => Files.iconFor(base(t.path)), paint: (t) => paintDiffTab(t),
    path: (t) => `${t.repo}/${t.path}`, rel: (t) => diffRel(t) || `${base(t.repo)}/${t.path}`,
    crumbs: (t) => (diffRel(t) ? crumbsOf(diffRel(t)) : [base(t.repo), ...t.path.split('/')].map((text) => ({ text }))), reveal: (t) => diffRel(t) && revealInFiles(diffRel(t)) },
  note: { view: 'pad', page: '#view-pad', glyph: 'sticky_note_2', name: (t) => noteTitle(t.id), title: (t) => noteTitle(t.id), icon: () => Files.iconFor('note.md'), paint: (t) => paintNoteTab(t),
    reveal: () => setLayout({ ...S.layout, activity: 'notes', sideOpen: true }) },
};
// a kind the layout knows and no part has registered yet (results, graph): its tab opens on a quiet page
const NO_KIND = { view: 'none', name: (t) => t.kind[0].toUpperCase() + t.kind.slice(1), title: (t) => t.kind, icon: () => Files.icon('list'),
  paint: (t, { host }) => host.replaceChildren(h('div', { class: 'empty', text: 'Nothing to show here yet.' })) };
const tabKind = (tab) => TABS[tab.kind] || NO_KIND;
const viewOf = (tab) => (tab ? tabKind(tab).view : 'none');  // no tab: every tab of the window is closed
const activeTab = (gid = S.layout.focus) => { const g = Layout.group(S.layout, gid); return g?.tabs.find((t) => t.key === g.active) || null; };
const isDirty = (key) => {
  const tab = S.layout && Layout.groupOf(S.layout, key)?.tabs.find((t) => t.key === key);
  if (tab && tabKind(tab).dirty) return tabKind(tab).dirty(tab);
  const rt = D.open.get(key); return !!rt?.model && !rt.model.isDisposed() && rt.model.getAlternativeVersionId() !== rt.saved; };
// a page of the window (the chat's, a change's) is on screen: in a group, as that group's shown tab
const shownPage = (sel) => !$(sel).hidden && !!$(sel).closest('.group-body');

// A tab's actions: { id, kind, place ('top' on the strip, 'float' in a bottom-right group, 'centre' worded), group, title, icon, text,
// variant ('filled' only for Save), tone, question (a group asked in words), edit (place 'edit'), order, run, when, pressed, disabled }; nothing is highlighted at rest.
let ACTIONS = [
  // VS Code's markdown preview: one plain button, its icon the view shown
  { id: 'md-view', kind: '*', place: 'float', group: 'view', order: 30, when: (t) => !!mdMode(t),
    icon: (t) => (mdMode(t) === 'rendered' ? 'visibility' : 'code'), title: (t) => (mdMode(t) === 'rendered' ? 'Preview: click for the source' : 'Source: click for the preview'),
    run: (t) => mdShow(t, mdMode(t) === 'rendered' ? 'raw' : 'rendered') },
  { id: 'review', kind: 'diff', place: 'centre', order: 20, icon: 'send', tone: 'send', run: () => submitReview(), when: () => review().length > 0, disabled: () => !review().length,
    text: () => `Submit review · ${review().length}`, title: 'Send every comment to the coordinator, to be fixed' },
  // the margin discards a change; with Review on it comments on a line instead
  { id: 'diff-review', kind: 'diff', place: 'float', group: 'view', order: 20, icon: 'rate_review', pressed: () => !!D.reviewing,
    title: () => (D.reviewing ? 'Review: on, the margin comments on a line. Click to discard changes there instead' : 'Review: click to comment on lines'), run: () => setReviewing(!D.reviewing) },
  { id: 'diff-view', kind: 'diff', place: 'float', group: 'view', order: 30, icon: () => (prefs.split ? 'vertical_split' : 'view_agenda'),
    title: () => (prefs.split ? 'Side by side: click for one column' : 'One column: click for side by side'), run: () => diffSplit(!prefs.split) },
  // Settings' Save shows only while something is not saved, and saves the page shown
  { id: 'settings-save', kind: 'settings', place: 'float', group: 'save', order: 10, icon: 'save', text: 'Save', title: 'Save your changes', when: () => Settings.canSave(), run: () => Settings.save() },
  { id: 'split', kind: '*', place: 'top', order: 900, title: (t, gid) => splitStuck(gid, t.key) || 'Split Right (ctrl+\\)', icon: 'split-right', disabled: (t, gid) => !!splitStuck(gid, t.key), run: (t, gid) => splitTab(gid, t.key, 'right') },
  { id: 'tabs', kind: '*', place: 'top', order: 1000, title: 'Show the open tabs', icon: 'more', run: (t, gid, b) => tabList(gid, b) },
  { id: 'shell-rename', kind: 'shell', place: 'top', order: 950, title: 'Rename the terminal', icon: 'edit', run: (t) => renameShell(t.name) },
  { id: 'new-terminal', kind: '*', place: 'top', order: 1100, title: 'New terminal', icon: 'plus', run: () => openShell() },
];

// ---- the tabs ---------------------------------------------------------------------------------------------------
// A tab opened from anywhere: shown in the focused group (or opts.group), made there when it is not open yet.
// opts.preview: as the group's one preview tab (a single click in a tree), which the next preview replaces.
function openTab(tab, opts = {}) {
  repaint(tab.key);
  setLayout(Layout.open(sideFor(tab.key), tab, opts));
  return null;
}
const sideFor = (key) => (key === 'settings' ? Layout.settingsSide(S.layout, true) : S.layout);  // Settings' tab brings its side bar
function showTab(key, gid = S.layout.focus) {
  return setLayout(Layout.activate(sideFor(key), gid, key));
}
// The page that shows a tab is drawn again the next time the layout reaches the page.
function repaint(key) {
  for (const g of G.values()) for (const el of g.body.children) if (el._tab === key) el._tab = null;
}
// What a tab holds while open, let go of (its editor models too).
function drop(key) {
  const rt = D.open.get(key);
  if (rt?.model) {
    for (const g of G.values()) if (g.codeFor === rt) { g.code.setModel(null); g.codeFor = null; }
    rt.model.dispose();
  }
  if (rt?.models) { if (D.diffFor === rt) { D.diff.setModel(null); D.diffFor = null; } rt.models.original.dispose(); rt.models.modified.dispose(); }
  D.open.delete(key);
}
const closedTabs = [];  // ctrl+shift+t opens the last one again
function closeTab(key, gid = S.layout.focus) {
  const tab = Layout.group(S.layout, gid)?.tabs.find((t) => t.key === key);
  if (!tab) return;
  const next = Layout.close(S.layout, gid, key);
  if (isDirty(key) && !Layout.groupOf(next, key) && !confirm(`Close ${tabKind(tab).name(tab)} without saving your edits?`)) return;
  setLayout(next);
  closedTabs.push(tab);
}
// Close Others, Close to the Right, Close Saved, Close All: pinned tabs stay; edits not saved are asked about once.
function closeMany(gid, which, key) {
  const next = Layout.closeMany(S.layout, gid, which, key, isDirty);
  const kept = new Set((Layout.group(next, gid)?.tabs || []).map((t) => t.key));
  const lost = Layout.group(S.layout, gid).tabs.filter((t) => !kept.has(t.key) && isDirty(t.key) && !Layout.groupOf(next, t.key));
  if (lost.length && !confirm(`${lost.length === 1 ? `${tabKind(lost[0]).name(lost[0])} has` : `${lost.length} files have`} edits that are not saved. Close without saving?`)) return;
  setLayout(next);
}
// Why this tab cannot go to a new group now, or null.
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
// Leaving the task (another task in this window): edits not saved are never dropped without a yes.
const leaveOk = () => ![...D.open.keys()].some(isDirty) || confirm('Some open files have edits that are not saved. Leave them?');

// A tab's right-click menu, VS Code's: the same for every tab; what a kind cannot do is greyed.
function tabMenu(gid, key, e) {
  const l = S.layout, lg = Layout.group(l, gid), t = lg.tabs.find((x) => x.key === key), T = tabKind(t), chat = t.kind === 'chat';
  const path = T.path?.(t), stuck = !!splitStuck(gid, key);
  const copy = (text) => api.copy(text);
  M3.menu({ label: `The tab ${T.name(t)}`, items: [
    { value: 'close', label: 'Close', shortcut: 'Ctrl+W', onClick: () => closeTab(key, gid) },
    { value: 'close-others', label: 'Close Others', onClick: () => closeMany(gid, 'others', key) },
    { value: 'close-right', label: 'Close to the Right', onClick: () => closeMany(gid, 'right', key) },
    { value: 'close-saved', label: 'Close Saved', onClick: () => closeMany(gid, 'saved', key) },
    { value: 'close-all', label: 'Close All', onClick: () => closeMany(gid, 'all', key) },
    'divider',
    { value: 'copy-path', label: 'Copy Path', disabled: !path, onClick: () => copy(path) },
    { value: 'copy-rel', label: 'Copy Relative Path', disabled: !path, onClick: () => copy(T.rel(t)) },
    'divider',
    { value: 'reveal', label: 'Reveal in Side Bar', disabled: !T.reveal || (T.path && !T.rel(t)), onClick: () => T.reveal(t) },
    'divider',
    { value: 'keep', label: 'Keep Open', disabled: lg.preview !== key, onClick: () => setLayout(Layout.keepOpen(S.layout, gid, key)) },
    { value: 'pin', label: t.pinned ? 'Unpin' : 'Pin (makes the tab small)', disabled: chat, onClick: () => setLayout(Layout.pin(S.layout, gid, key, !t.pinned)) },
    'divider',
    { value: 'split-right', label: 'Split Right', shortcut: 'Ctrl+\\', disabled: stuck, onClick: () => splitTab(gid, key, 'right') },
    { value: 'split-down', label: 'Split Down', disabled: stuck, onClick: () => splitTab(gid, key, 'down') },
  ] }).open(e.target.closest('[data-key]'), M3.atPointer(e));
}
// "..." at a strip's right: every tab of the group, also the ones scrolled out of the strip.
function tabList(gid, button) {
  const lg = Layout.group(S.layout, gid);
  M3.menu({ label: 'Open tabs', items: lg.tabs.map((t) => ({ value: t.key, label: tabKind(t).name(t), icon: tabKind(t).icon(t), selected: t.key === lg.active, onClick: () => showTab(t.key, gid) })) })
    .open(button, { align: 'end' });
}

// ---- a group on the page ---------------------------------------------------------------------------------------
function groupOnPage(id) {
  let g = G.get(id);
  if (g) return g;
  const strip = h('div', { class: 'doc-tabs', role: 'tablist', 'aria-label': 'Open tabs' }), actions = h('span', { class: 'group-actions' });
  const crumbs = h('div', { class: 'crumbs', 'aria-label': 'Where this file is', hidden: true }), body = h('div', { class: 'group-body' });
  const groups = h('div', { class: 'flex items-center gap-3' });
  const fab = h('div', { class: 'contents' });
  const float = h('div', { class: 'page-actions pointer-events-auto absolute bottom-6 right-6 flex items-end gap-3', role: 'toolbar', 'aria-label': 'Page actions' }, groups, fab);
  const centre = h('div', { class: 'page-actions pointer-events-auto absolute bottom-6 left-1/2 flex -translate-x-1/2' });
  const pill = withId(M3.actionPill({ label: 'The selection', actions: [{ id: 'copy-all', icon: 'content_copy', label: 'Copy all', onClick: () => copyAll(id) },
    { id: 'copy-pad', icon: 'note_stack_add', label: 'Copy to notepad', onClick: () => copyToPad(id) }] }), null, { class: 'sel-pill pointer-events-auto absolute top-3 left-1/2 -translate-x-1/2' });
  pill.hidden = true;
  const over = h('div', { class: 'page-over pointer-events-none absolute inset-0 z-10' }, pill, centre, float);
  body.append(over);
  g = { id, strip, actions, float, groups, fab, centre, pill, over, crumbs, body, views: {}, busy: null, overlay: null, code: null, codeEl: null, codeFor: null, codeKey: null, viewStates: {}, doc: null, find: null,
    el: h('section', { class: 'egroup', 'data-group': id, 'aria-label': 'Editor group' }, h('div', { class: 'tab-bar' }, strip, actions), crumbs, body) };
  G.set(id, g);
  wireGroup(g);
  return g;
}
// A group that left the layout: the window's own pages it held wait in #pages again, and its editor goes.
function dropGroup(g) {
  const own = new Set([g.busy, g.none, g.overlay, g.over, ...Object.values(g.views)]);
  for (const el of [...g.body.children]) if (!own.has(el)) { el.hidden = true; el._tab = null; $('#pages').append(el); }
  g.code?.dispose();
  g.el.remove();
  G.delete(g.id);
  if (D.fileGroup === g.id) D.fileGroup = null;
}

// The grid of groups: the cards in rows and columns as the layout's grid says, a sash in each gap. The elements are
// placed again only when the grid's shape changed; a sash drag changes shares only.
const nodeAt = (path) => path.reduce((n, i) => n.kids[i], S.layout.grid);
function paintGrid() {
  const l = S.layout, root = $('#groups'), shape = JSON.stringify(l.grid, (k, v) => (k === 'sizes' ? undefined : v));
  for (const g of [...G.values()]) if (!Layout.group(l, g.id)) dropGroup(g);
  if (root._shape !== shape) {
    root._shape = shape;
    const build = (node, path) => {
      if (node.group) return groupOnPage(node.group).el;
      const box = h('div', { class: `gsplit gsplit-${node.dir}` });
      node.kids.forEach((k, i) => box.append(...(i ? [sash(path, i, node.dir)] : []), build(k, [...path, i])));
      return box;
    };
    root.replaceChildren(build(l.grid, []));
  }
  const size = (node, el) => {
    if (node.group) return;
    const kids = [...el.children].filter((c) => !c.classList.contains('sash'));
    node.kids.forEach((k, i) => { kids[i].style.flex = `${node.sizes[i]} 1 0`; size(k, kids[i]); });
  };
  root.firstElementChild.style.flex = '';
  size(l.grid, root.firstElementChild);
}
// The sash between kid i - 1 and kid i of the branch at path: a drag moves the share between those two.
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

// What the page shows of the groups: called by app.js applyLayout, the one place a layout reaches the page.
function paintGroups() {
  const l = S.layout;
  paintGrid();
  // a page there is one of shows in one group: the focused one when its tab asks for it, else where it is, else the first
  const asks = new Map();
  for (const id of Layout.order(l)) { const t = activeTab(id), page = t && tabKind(t).page && $(tabKind(t).page); if (page) asks.set(page, [...(asks.get(page) || []), id]); }
  const owner = new Map([...asks].map(([page, ids]) => [page, ids.includes(l.focus) ? l.focus : ids.find((id) => G.get(id).body === page.parentElement) || ids[0]]));
  for (const id of Layout.order(l)) {
    const g = G.get(id), tab = activeTab(id);
    g.el.classList.toggle('focus', id === l.focus);
    g.el.classList.toggle('no-tabs', !tab);
    paintCrumbs(g, tab);
    showPage(g, tab, owner);
  }
  for (const key of [...D.open.keys()]) if (!Layout.groupOf(l, key)) drop(key);  // closed everywhere: its text and models go
  paintTabs();
  theFilePage();
}
// Every tab closed: the empty editor area, as VS Code's, saying what opens something again.
const NO_TABS_KEYS = ['chat', 'commands', 'quickOpen', 'search', 'terminal'];
const noTabs = () => h('section', { class: 'view view-none items-center justify-center gap-2 font-sans text-body-medium text-on-surface-variant', 'aria-label': 'No tab is open' },
  NO_TABS_KEYS.map((id) => KEYS.find((k) => k[2] === id)).map(([key, words]) => h('div', { class: 'flex w-72 items-center justify-between gap-4' }, words,
    h('span', { class: 'rounded-small bg-surface-container-highest px-2 text-label-medium', text: key }))));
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
  else host = g.none || (g.none = g.body.appendChild(noTabs()));
  for (const el of g.body.children) if (el !== g.overlay && el !== g.over) el.hidden = el !== host;
  if (g.shownKey !== undefined && g.shownKey !== tab?.key) M3.motion.fadeIn(host);
  g.shownKey = tab?.key;
  if (host === g.none || host === g.busy || (host._tab === tab.key && host._group === g.id)) return;
  host._tab = tab.key;
  host._group = g.id;
  T.paint(tab, { group: g.id, host });
}

// Every strip, each group's page actions, and the side bar's Open Editors: the tabs, drawn where they show.
function paintTabs() {
  const l = S.layout, rows = [];
  for (const id of Layout.order(l)) {
    const g = G.get(id), lg = Layout.group(l, id);
    if (!g) continue;
    const tabs = lg.tabs.map((t) => ({ t, gid: id, T: tabKind(t), name: tabKind(t).name(t), note: tabKind(t).note?.(t), cls: tabKind(t).cls?.(t), on: t.key === lg.active, dirty: isDirty(t.key), preview: lg.preview === t.key }));
    const was = g.shownTab !== lg.active && g.strip.querySelector('.on')?.getBoundingClientRect();
    keyed(g.strip, [l.groups.length, tabs.map((r) => [r.t.key, r.name, r.note, r.cls, r.on, r.dirty, r.preview, !!r.t.pinned])], () => tabs.map(tabOnStrip));
    if (g.shownTab !== lg.active) {
      g.shownTab = lg.active;
      const on = g.strip.querySelector('.on');
      on?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      M3.motion.highlight(was, on);
    }
    paintActions(g, activeTab(id));
    rows.push(...tabs.filter((r) => r.t.kind !== 'chat'));
  }
  paintFacts();
  placeAgentsChip();
  foldSum('editors', rows.length ? `${rows.length} open` : '', true);
  const wasRow = $('#grp-editors .current'), wasAt = wasRow?.getBoundingClientRect();
  keyed($('#grp-editors'), rows.map((r) => [r.gid, r.t.key, r.name, r.on && r.gid === l.focus, r.dirty]), () => (rows.length ? rows.map(({ t, gid, T, name, on, dirty }) => h('div', {
    class: `ed-row group/ed state-layer mx-2 flex h-7 shrink-0 cursor-pointer select-none items-center gap-2 rounded-full pr-0.5 pl-3 font-sans text-label-large text-on-surface current:bg-primary-container current:text-label-large-emphasized current:text-on-primary-container${on && gid === l.focus ? ' current' : ''}${dirty ? ' dirty' : ''}`,
    role: 'button', tabindex: 0, 'data-key': t.key, 'data-group': gid, title: T.title(t) }, T.icon(t), h('span', { class: 'ed-name min-w-0 shrink truncate', text: name }),
  h('span', { class: 'ed-dir min-w-0 flex-1 truncate text-label-small text-on-surface-variant', text: t.kind === 'note' ? 'notepad' : t.kind === 'diff' ? `${base(t.repo)} · ${T.note(t)}` : T.path ? folderOf(T.title(t)).replace(/\/$/, '') : '' }),
  withId(M3.iconButton({ icon: dirty ? 'circle' : 'close', label: dirty ? `Close ${name}: not saved, asks first` : `Close ${name} (ctrl+w)` }), null, { 'data-close': t.key, class: dirty ? null : 'invisible group-hover/ed:visible group-focus-within/ed:visible' })))
    : h('div', { class: 'px-5 py-1 text-body-small text-on-surface-variant', text: 'No open editors' })));
  const nowRow = $('#grp-editors .current');
  if (wasRow && nowRow && nowRow !== wasRow && nowRow.dataset.key !== wasRow.dataset.key) M3.motion.highlight(wasAt, nowRow);
}
const pillAttrs = (t, on) => ({ 'data-key': t.key, 'data-tab-kind': t.kind, draggable: 'true', class: `mx-1 self-center${on ? ' on' : ''}` });
function tabOnStrip({ t, gid, T, name, note, cls, on, dirty, preview }) {
  if (T.hides) return withId(M3.editorTab({ label: name, icon: T.glyph, active: on, onHide: () => closeTab(t.key, gid) }), null, pillAttrs(t, on));
  const tab = M3.editorTab({ label: name, ...(T.glyph ? { icon: T.glyph } : { picture: Files.picture(name) }), note, tip: T.title(t), active: on,
    closeLabel: dirty ? `Close ${name}: not saved, asks first` : `Close ${name} (ctrl+w)`,
    closeIcon: dirty ? 'circle' : 'close', closeShows: dirty ? 'always' : 'hover', onClose: () => closeTab(t.key, gid) });
  const attrs = pillAttrs(t, on);
  return withId(tab, null, { ...attrs, 'aria-label': t.pinned ? `${name}, pinned` : null, class: [attrs.class, 'doc-tab', cls, dirty && 'dirty', preview && 'preview', t.pinned && 'pinned'].filter(Boolean).join(' ') });
}
const actionsFor = (tab, gid) => ACTIONS.filter((a) => (a.kind === '*' || a.kind === tab.kind) && (!a.when || a.when(tab, gid))).sort((a, b) => a.order - b.order);
const valueOf = (v, tab, gid) => (typeof v === 'function' ? v(tab, gid) : v);
function paintActions(g, tab) {
  const list = tab ? actionsFor(tab, g.id).map((a) => ({ a, title: valueOf(a.title, tab, g.id), icon: valueOf(a.icon, tab, g.id), text: valueOf(a.text, tab, g.id),
    pressed: a.pressed ? !!a.pressed(tab, g.id) : null, off: !!a.disabled?.(tab, g.id) })) : [];
  const at = (place) => list.filter((x) => x.a.place === place);
  const top = at('top'), float = at('float'), centre = at('centre');
  keyed(g.actions, [tab?.key, top.map(({ a, title, icon, pressed, off }) => [a.id, title, icon, pressed, off])], () => top.map(({ a, title, icon, pressed, off }) => M3.tooltip(
    h('button', { type: 'button', 'data-action': a.id, 'aria-label': title, 'aria-pressed': pressed === null ? null : String(pressed), disabled: off },
      icon && (SHELL_ICONS[icon] ? shellIcon(icon) : Files.icon(icon))), title)));
  // a worded action is an M3 extended button: filled teal and raised
  const extended = ({ a, title, icon, text, off }) => M3.tooltip(withId(M3.button({ label: text, icon, size: 48, disabled: off }), null, { 'data-action': a.id, 'data-tone': a.tone, 'aria-label': title, class: 'shadow-level-3' }), title);
  keyed(g.centre, [tab?.key, centre.map(({ a, title, icon, text, off }) => [a.id, title, icon, text, off])], () => centre.map(extended));
  // the buttons stay while only their state changes, so a toggle morphs into its new state
  const names = [...new Set(float.map((x) => x.a.group))], was = new Set([...g.groups.children].map((el) => el.dataset.group));
  if (keyed(g.groups, [tab?.key, float.map(({ a, pressed, text }) => [a.id, a.group, pressed !== null, text])], () => names.map((name) => {
    const mine = float.filter((x) => x.a.group === name), ask = mine[0].a.question;
    // a question asked in place: its words, then its worded answers in one pill
    if (ask) {
      return withId(M3.buttonGroup({ label: ask, buttons: [h('span', { class: 'px-4 font-sans text-label-large text-on-surface', text: ask }),
        ...mine.map(({ a, title, text, off }) => M3.tooltip(withId(M3.button({ label: text, variant: a.variant || 'filled', size: 48, disabled: off }), null, { 'data-action': a.id, 'data-tone': a.tone, 'aria-label': title }), title))] }), null, { 'data-group': name });
    }
    return withId(mine[0].text ? extended(mine[0]) : M3.buttonGroup({ buttons: mine.map(({ a, title, icon, pressed, off }) => withId(M3.iconButton({ icon, label: title, variant: a.variant, toggle: pressed !== null, selected: !!pressed, size: 48, disabled: off }),
      null, { 'data-action': a.id, 'data-tone': a.tone })) }), null, { 'data-group': name });
  }))) {
    for (const el of g.groups.children) if (!was.has(el.dataset.group)) M3.enter(el);
  }
  // place 'edit': the page's edit spot (edit(tab) gives its state, Save, the ⋮ menu's items and a question)
  const spot = list.find((x) => x.a.place === 'edit'), spec = spot && { ...spot.a.edit(tab, g.id), disabled: spot.off };
  keyed(g.fab, [tab?.key, spec ?? null], () => (spec ? h('div', { class: 'contents', 'data-edit': spot.a.id }, M3.editActions(spec)) : []));
  for (const { a, title, icon, text, pressed, off } of float) if (!text) g.groups.querySelector(`[data-action="${a.id}"]`).set({ selected: pressed ?? undefined, icon, label: title, disabled: off });
}
function paintCrumbs(g, tab) {
  const segs = (tab && tabKind(tab).crumbs?.(tab)) || null;
  g.crumbs.hidden = !segs;
  keyed(g.crumbs, segs || 'none', () => (segs || []).flatMap((s, i) => [i ? h('span', { class: 'crumb-sep', 'aria-hidden': 'true', text: '›' }) : null,
    i < segs.length - 1 && s.reveal ? h('button', { type: 'button', class: 'crumb', 'data-reveal': s.reveal, title: `Show ${s.reveal} in Files`, text: s.text })
      : h('span', { class: `crumb${i === segs.length - 1 ? ' last' : ''}`, text: s.text })]));
}
// A folder or a file shown in the Files tree: the Code part opened, every folder on the way unfolded, its row in view.
// shortcut: it presses the tree's own rows (files.js gives no reveal); a tree with its own reveal takes this over.
async function revealInFiles(path) {
  if (!S.layout.sideOpen || S.layout.activity !== 'code') setLayout({ ...S.layout, activity: 'code', sideOpen: true });
  if (prefs.folded.files) document.querySelector('.group[data-group="files"] .fold').click();
  const parts = path.split('/');
  for (let i = 1; i <= parts.length; i++) {
    const p = parts.slice(0, i).join('/'), find = () => [...document.querySelectorAll('#grp-files [data-path]')].find((r) => r.dataset.path === p);
    let row = find();
    for (let n = 0; n < 40 && !row; n++) { await new Promise((r) => setTimeout(r, 50)); row = find(); }
    if (!row) return status(`${path} is not in Files.`);
    if (row.getAttribute('aria-expanded') === 'false') row.click();
    if (i === parts.length) { row.scrollIntoView({ block: 'nearest' }); row.focus(); }
  }
  return null;
}

// A tab dragged, as in VS Code: onto a strip it lands at the drop point; onto the outer tenth of a group's page it
// makes a new group on that edge; onto the middle it moves into that group. Ctrl copies. A teal mark shows where.
function clearDrop() {
  for (const el of document.querySelectorAll('.drop-before, .drop-after')) el.classList.remove('drop-before', 'drop-after');
  for (const g of G.values()) { g.overlay?.remove(); g.overlay = null; }
}
// The drag is over, dropped or given up. A drop ends it itself: the strip the tab came from may be drawn again by then,
// and a tab no longer on the page tells nobody its drag ended.
function endDrag() {
  D.drag = null;
  clearDrop();
  document.body.classList.remove('tab-dragging');
}
function dropZone(g, e) {
  const r = g.body.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
  return x < 0.1 ? 'left' : x > 0.9 ? 'right' : y < 0.1 ? 'up' : y > 0.9 ? 'down' : 'centre';
}
function wireGroup(g) {
  // a press anywhere in a group gives it the keys
  g.el.addEventListener('mousedown', () => { if (S.layout.focus !== g.id) setLayout({ ...S.layout, focus: g.id }); }, true);
  // Ctrl+S saves the file this group shows. Heard here, not as an editor command: Monaco keeps one handler per key
  // for all its editors, so a second group's editor would take the first one's.
  g.el.addEventListener('keydown', (e) => {
    const tab = activeTab(g.id);
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== 's' || !tab || viewOf(tab) !== 'file') return;
    e.preventDefault();
    e.stopPropagation();
    save(false, g.id);
  }, true);
  g.strip.addEventListener('click', (e) => {
    const tab = e.target.closest('[data-key]');
    if (tab) showTab(tab.dataset.key, g.id);
  });
  g.strip.addEventListener('dblclick', (e) => { const t = e.target.closest('[data-key]'); if (t) setLayout(Layout.keepOpen(S.layout, g.id, t.dataset.key)); });
  g.strip.addEventListener('auxclick', (e) => { const t = e.target.closest('[data-key]'); if (e.button === 1 && t) { e.preventDefault(); closeTab(t.dataset.key, g.id); } });  // the middle button closes, as in VS Code
  g.strip.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.dataset.key) { e.preventDefault(); showTab(e.target.dataset.key, g.id); } });
  g.strip.addEventListener('contextmenu', (e) => { const t = e.target.closest('[data-key]'); if (t) { e.preventDefault(); tabMenu(g.id, t.dataset.key, e); } });
  g.strip.addEventListener('wheel', (e) => { if (!e.deltaX) g.strip.scrollLeft += e.deltaY; }, { passive: true });  // the wheel scrolls a full strip sideways
  for (const el of [g.actions, g.float, g.centre]) el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-action]'), tab = activeTab(g.id);
    if (b && tab) ACTIONS.find((a) => a.id === b.dataset.action)?.run(tab, g.id, b);
  });
  g.crumbs.addEventListener('click', (e) => { const b = e.target.closest('[data-reveal]'); if (b) revealInFiles(b.dataset.reveal); });
  g.strip.addEventListener('dragstart', (e) => {
    const t = e.target.closest?.('[data-key]');
    if (!t) return;
    D.drag = { key: t.dataset.key, from: g.id };
    if (e.dataTransfer) { e.dataTransfer.setData('text/plain', t.dataset.key); e.dataTransfer.effectAllowed = 'copyMove'; }
    document.body.classList.add('tab-dragging');
  });
  g.strip.addEventListener('dragover', (e) => {
    if (!D.drag) return;
    e.preventDefault();
    clearDrop();
    const tabs = [...g.strip.querySelectorAll(':scope > [role=tab]')], at = tabs.findIndex((el) => { const r = el.getBoundingClientRect(); return e.clientX < r.left + r.width / 2; });
    (at < 0 ? tabs.at(-1) : tabs[at])?.classList.add(at < 0 ? 'drop-after' : 'drop-before');
    D.drag.at = at < 0 ? tabs.length : at;
  });
  g.strip.addEventListener('drop', (e) => {
    if (!D.drag) return;
    e.preventDefault();
    const { key, from, at = Infinity, shell } = D.drag, was = Layout.group(S.layout, g.id).tabs.findIndex((t) => t.key === key);
    endDrag();
    if (shell) return shellToEditor(shell, g.id, at);
    setLayout(Layout.move(S.layout, key, from, g.id, from === g.id && was < at ? at - 1 : at, { copy: e.ctrlKey }));
  });
  g.body.addEventListener('dragover', (e) => {
    if (!D.drag || D.drag.shell) return;  // a terminal from the panel drops on a strip only
    e.preventDefault();
    const zone = dropZone(g, e);
    if (!g.overlay) { clearDrop(); g.overlay = g.body.appendChild(h('div', { class: 'drop-overlay' })); }
    g.overlay.dataset.zone = zone;
  });
  g.body.addEventListener('dragleave', (e) => { if (!g.body.contains(e.relatedTarget)) { g.overlay?.remove(); g.overlay = null; } });
  g.body.addEventListener('drop', (e) => {
    if (!D.drag || D.drag.shell) return;
    e.preventDefault();
    const { key, from } = D.drag, zone = dropZone(g, e);
    endDrag();
    if (zone !== 'centre') splitTab(from, key, zone, { moveIt: !e.ctrlKey, beside: g.id });
    else if (from !== g.id) setLayout(Layout.move(S.layout, key, from, g.id, Infinity, { copy: e.ctrlKey }));
  });
}

// ---- a file: VS Code's editor in the group's own file page ---------------------------------------------------------
// A file of the task's folder opens for editing; one the bridge cannot hand over as text to edit (binary, over 1 MB,
// not UTF-8) and a report a note links to open read only.
async function readTab(tab) {
  if (tabKind(tab).read) return tabKind(tab).read(tab);
  if (tab.kind === 'doc') return { r: await api.call('doc_read', { path: tab.href }) };
  const raw = await api.call('files_read', { path: tab.path, raw: true });
  if (!raw.error) return { r: raw, editable: true, hash: raw.hash };
  const r = await api.call('files_read', { path: tab.path });
  return { r: r.error ? raw : r };
}
// A single click in a tree opens a file as the group's preview tab; a double click, an edit or Keep Open keeps it.
const openFile = (path, line = null, { preview = true } = {}) => { D.reveal = line && { key: `file:${path}`, line }; return openTab({ kind: 'file', key: `file:${path}`, path }, { preview }); };
function keepEdited(key) {
  const next = S.layout.groups.reduce((l, g) => Layout.keepOpen(l, g.id, key), S.layout);
  if (next !== S.layout) setLayout(next);
}

// A group's code editor, made on first use: each open file is a model in it (as in VS Code), shared with the other groups.
function codeEditor(g, monaco) {
  if (g.code) return g.code;
  g.codeEl = h('div', { class: 'code-host' });
  g.code = monaco.editor.create(g.codeEl, { ...Editor.OPTIONS, readOnly: true, glyphMargin: true });  // the margin holds the review comments' marks (comments.js)
  Editor.endMark(g.code, 'End of file', 'vertical_align_bottom');
  g.code.addAction({ id: 'sloth.pad', label: 'Add to notepad', contextMenuGroupId: '9_cutcopypaste', contextMenuOrder: 9, precondition: 'editorHasSelection',
    run: (ed) => pinFile(g.doc, ed.getModel().getValueInRange(ed.getSelection()).trim()) });
  watchComments(g.code, () => (g.codeKey?.startsWith('file:') ? { names: [g.codeKey.slice(5)], side: 'new' } : null));  // comments.js
  return g.code;
}
async function mountCode(g, body, tab, rt) {
  const monaco = await Editor.load();
  if (!body.isConnected) return;
  if (!rt.model) {
    rt.model = monaco.editor.createModel(rt.r.text, undefined, monaco.Uri.from({ scheme: tab.kind, path: `/${rt.r.path}` }));  // its name picks the colouring
    rt.saved = rt.model.getAlternativeVersionId();
    rt.model.onDidChangeContent(() => { keepEdited(tab.key); paintTabs(); tabKind(tab).changed?.(tab, rt); });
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
    if (top > 1) ed.setScrollTop(ed.getTopForLineNumber(top));  // the first line shown whole, not cut by the editor's top edge
    ed.focus();
  }
  markMatches(ed);
  paintReviewComments();
}

// A group's file page: the file alone (files.js view), no header; a right click on a preview's selected words offers
// "Add to notepad", as the editor's own menu does.
function filePage(g, draw) {
  if (!g.fileBody) {
    g.views.file.append(g.fileBody = h('div', { class: 'file-body' }));
    g.fileBody.addEventListener('contextmenu', (e) => {
      const picked = String(getSelection()).trim();
      if (!picked || !e.target.closest('.fv-md')) return;
      e.preventDefault();
      M3.menu({ label: 'The selection', items: [{ value: 'pad', label: 'Add to notepad', onClick: () => pinFile(g.doc, picked) }] }).open(g.fileBody, M3.atPointer(e));
    });
  }
  g.doc = g.find = null;
  draw();
  D.fileShown = null;
  theFilePage();
  paintTabs();  // the file is read now: its page actions (preview or source) and its facts
}
function paintFacts() {
  const tab = activeTab(), rt = tab && D.open.get(tab.key), r = tab && viewOf(tab) === 'file' && rt?.r, d = tab?.kind === 'diff' && rt?.data;
  const lines = r && plural(r.lines, 'line');
  const text = r && !r.error ? [Files.humanSize(r.size), !r.binary && (r.truncated ? `the first ${lines} shown` : lines), r.env ? 'environment file, never shown to a session' : !rt.editable && 'read only'].filter(Boolean).join(' · ')
    : d && !d.error && !d.binary ? `+${d.add} −${d.rem}` : '';
  const el = $('#sb-file-facts');
  el.textContent = text;
  el.title = d ? 'Lines added and taken out' : 'Size and lines of this file';
}
// The file page the window goes by: the focused group's when it shows a file, else the one that was it before. It has
// the ids the other parts look for (#view-file, #file-body), S.doc and S.fileFind are its file and find box, and its
// preview's floating find box carries a report's Share with team.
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
  if (tab.kind === 'file' && !tab.path) return paintNamer(g);
  let rt = D.open.get(tab.key);
  if (!rt) D.open.set(tab.key, rt = { r: null });
  if (!rt.r) await (rt.reading = rt.reading || readTab(tab).then((got) => { Object.assign(rt, got); }));  // read once, for every group that shows it
  if (!shows() || !rt.r) return null;
  const r = rt.r;
  return filePage(g, () => {
    if (r.error) return g.fileBody.replaceChildren(h('div', { class: 'empty', text: r.error }));
    g.doc = r.binary ? null : r;
    g.find = Files.view(g.fileBody, r, { code: r.binary ? null : (body) => mountCode(g, body, tab, rt), onPreview: colourPreview, mode: rt.mode });
    rt.foots = rt.foots || {};
    g.fileBody.querySelector('.fv').append(rt.foots[g.id] = rt.foots[g.id] || saveFoot(tab, rt, g.id));
    return null;
  });
}

// The line under an edited file: what its save said, and after a refusal because the file changed on disk, Reload
// (drop these edits, read the file again) or Keep mine (save over it).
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
const tellFoot = (rt, ...said) => Object.values(rt.foots || {}).forEach((f) => f.tell(...said));  // in every group that shows the file
async function save(force = false, gid = S.layout.focus) {
  const tab = activeTab(gid), rt = tab && D.open.get(tab.key), own = tab && tabKind(tab).write;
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

// New file: a tab that asks its name first, then becomes the file's tab in the editor. start: the folder offered.
const NEW_FILE = { kind: 'file', key: 'file:', path: '' };
function newFile(start = '') {
  D.newStart = start;
  openTab(NEW_FILE);
}
function paintNamer(g) {
  filePage(g, () => Files.namer(g.fileBody, D.newStart, {
    onCreate: async (name) => {
      const r = await api.call('files_new', { path: name });
      if (r.error) return r;
      S.filesTree.refresh();
      const key = `file:${r.path}`;
      drop(key);
      D.open.set(key, { r, editable: true, hash: r.hash });
      D.reveal = { key, line: 1 };
      setLayout(Layout.close(Layout.open(S.layout, { kind: 'file', key, path: r.path }, { group: g.id }), g.id, NEW_FILE.key));
      return r;
    },
    onCancel: () => closeTab(NEW_FILE.key, g.id),
  }));
}

// A move or a delete leaves alone a file open with unsaved edits, so no typing is lost.
const filesUnder = (path) => S.layout.groups.flatMap((g) => g.tabs.filter((t) => t.key === `file:${path}` || t.key.startsWith(`file:${path}/`)).map((t) => [g.id, t.key]));
const unsaved = (path) => filesUnder(path).some(([, key]) => isDirty(key)) && `${path} has edits that are not saved. Save or close it first.`;
function closeUnder(path) {
  const shut = filesUnder(path);
  if (shut.length) setLayout(shut.reduce((l, [gid, key]) => Layout.close(l, gid, key), S.layout));
}
const cancelButton = (dialog) => M3.button({ label: 'Cancel', variant: 'text', onClick: () => dialog().closeDialog() });

async function moveFile(path, to) {
  const busy = unsaved(path);
  if (busy) return { error: busy };
  const r = await api.call('files_move', { path, to });
  if (r.error) return r;
  const wasOpen = filesUnder(path).some(([, key]) => key === `file:${path}`);
  closeUnder(path);
  if (wasOpen) openFile(r.path);
  S.filesTree.refresh();
  return r;
}
const dropFile = async (path, folder) => { const r = await moveFile(path, `${folder}/${base(path)}`); if (r.error) status(`Not moved: ${r.error}`, 'bad'); };

const textField = (label, value = '', attrs = {}) => h('input', { type: 'text', value, spellcheck: 'false', 'aria-label': label, ...attrs,
  class: 'h-10 rounded-small border-0 bg-surface-container-highest px-3 font-mono text-code text-on-surface outline-primary focus:outline-2' });

// run(name) answers { error } to keep the dialog open with it.
function askName(headline, value, done, run) {
  const input = textField(headline, value);
  const said = h('div', { class: 'text-body-small text-error empty:hidden', role: 'status' });
  const go = async () => { const r = await run(input.value.trim()); if (r.error) said.textContent = r.error; else { d.closeDialog(); S.filesTree.refresh(); } };
  const d = M3.dialog({ headline, actions: [cancelButton(() => d), M3.button({ label: done, onClick: go })], onClose: () => d.remove() });
  d.panel.lastElementChild.before(h('div', { class: 'flex flex-col gap-2' }, input, said));
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
  d.openDialog();
  const name = value.lastIndexOf('/') + 1, dot = value.lastIndexOf('.');
  input.setSelectionRange(name, dot > name ? dot : value.length);
}
const newFolder = (at) => askName('New folder', at, 'Create', (name) => api.call('files_new', { path: name, folder: true }));

function deleteFile(path, folder) {
  const busy = unsaved(path);
  if (busy) return status(`Not deleted: ${busy}`, 'bad');
  const d = M3.dialog({ icon: 'delete', headline: `Delete ${base(path)}?`, onClose: () => d.remove(),
    body: `${folder ? 'The folder and all it holds go' : 'It goes'} to ai_sloth's backups folder, out of the task's folder; nothing is erased.`,
    actions: [cancelButton(() => d), M3.button({ label: 'Delete', onClick: async () => {
      const r = await api.call('files_delete', { path });
      d.closeDialog();
      if (r.error) return status(`Not deleted: ${r.error}`, 'bad');
      closeUnder(path);
      S.filesTree.refresh();
      return status(`✓ Deleted ${path}. Kept in ${r.kept}.`, 'ok');
    } })] });
  d.openDialog();
}

function fileMenu(path, folder, row) {
  const copy = (text) => api.copy(text), at = folder ? `${path}/` : folderOf(path);
  M3.menu({ label: `Actions on ${path}`, items: [
    { label: 'New File', icon: 'note_add', onClick: () => newFile(at) },
    { label: 'New Folder', icon: 'create_new_folder', onClick: () => newFolder(at) },
    'divider',
    { label: 'Copy Path', icon: 'content_copy', onClick: () => copy(`${S.st?.cwd || ''}/${path}`) },
    { label: 'Copy Relative Path', icon: 'link', onClick: () => copy(path) },
    'divider',
    { label: 'Rename', icon: 'edit', onClick: () => askName('Rename', path, 'Rename', (to) => moveFile(path, to)) },
    { label: 'Delete', icon: 'delete', onClick: () => deleteFile(path, folder) },
  ] }).open(row);
}

// "Add to notepad" (the editor's right-click menu, a preview's): the words picked go on the notepad, named after the
// file. Never from a private file: the notepad is read by the sessions.
async function pinFile(f, picked) {
  if (!f || !picked) return null;
  if (f.private) return status('Not added: this file is never shown to a session.', 'bad');
  const r = await api.call('pad_add', { title: `From ${f.name}`, text: f.prose || /\.md$/i.test(f.name) ? picked : `\`\`\`\n${picked}\n\`\`\`` });
  if (r.ok) refreshState(true);
  return status(r.ok ? '✓ Added to the notepad.' : `Not added to the notepad: ${r.error || 'it was refused.'}`, r.ok ? 'ok' : 'bad');
}

// The text of the page a group shows (a note, a preview, the chat): what select-all selects and Copy all copies.
const TEXT_ROOT = { pad: '#pad-body', file: '.fv-md', chat: '#items' };
function pageText(gid = S.layout.focus) {
  const g = G.get(gid), sel = TEXT_ROOT[viewOf(activeTab(gid))], el = sel && g?.body.querySelector(sel);
  return el?.getClientRects().length ? el : null;
}
// Ctrl+A on a page selects that page's text only, not the whole window; in a box or an editor it is theirs.
function selectPage() {
  const el = pageText(), at = document.activeElement;
  if (!el || at?.closest('input, textarea, select, [contenteditable], .monaco-editor, .xterm')) return false;
  getSelection().selectAllChildren(el);
  return true;
}
function copyAll(gid) {
  const tab = activeTab(gid), el = pageText(gid);
  api.copy(tabKind(tab).text?.(tab) ?? el?.innerText ?? '');
}
const copyToPad = (gid) => { const tab = activeTab(gid); pinFile(viewOf(tab) === 'file' ? G.get(gid).doc : { name: tabKind(tab).name(tab), prose: true }, String(getSelection()).trim()); };
// Text selected on a page shows that group's Copy all and Copy to notepad at the page's top centre, until it clears.
function paintSelectionPill() {
  const sel = getSelection(), node = !sel.isCollapsed && sel.anchorNode;
  const el = node && (node.nodeType === 1 ? node : node.parentElement);
  const inGroup = el && !el.closest('input, textarea, [contenteditable], .monaco-editor, .page-over') ? [...G.values()].find((g) => pageText(g.id)?.contains(el)) : null;
  for (const g of G.values()) g.pill.hidden = g !== inGroup || !String(sel).trim();
}

// A link to a text file of this task (a report) opens inside the window, read only; every other link opens as before.
// how: a link from the chat opens beside the chat, maybe in the background.
const TEXT_FILE = /\.(md|txt|log|json|jsonl|csv|diff|patch)$/i;
async function openLink(href, how = null) {
  if (!/^https?:\/\//i.test(href) && TEXT_FILE.test(href)) {
    const r = await api.call('doc_read', { path: href });
    if (!r.error && !r.binary) {
      const key = `doc:${href}`;
      drop(key);  // read again: the report may have changed
      D.open.set(key, { r });
      return how ? openBeside({ kind: 'doc', key, href }, how) : openTab({ kind: 'doc', key, href });
    }
  }
  return api.open(href);
}

// A markdown preview's code blocks, coloured by their language as the editor colours it (VS Code's preview does so).
function colourPreview(md) {
  for (const pre of md.querySelectorAll('pre[data-lang]')) Editor.colourBlock(pre, pre.dataset.lang).catch(() => {});
}

// ---- a note: the notepad page, one tab per note; settings: its page ------------------------------------------------
function paintNoteTab(tab) {
  if (tab.id) S.padId = tab.id;  // the Notepad tab (no note of its own) shows the note picked last, or the newest
  paintPadView();
  $('#pad-body').scrollTop = 0;
  Figure.drawAll($('#pad-body'));  // a report's Mermaid diagrams and charts
}
// The settings page draws itself (settings.js); a tab kept from the last time reads the settings first.
function paintSettingsTab() {
  Settings.paint();
  if (!$('#view-settings').firstChild) Settings.open();
}

// ---- a change: Monaco's diff editor, with the review's comments under their lines ----------------------------------
// A file's change: staged or on disk (stage "staged" or "changes"), against the last commit, or in one commit. Read
// again each time it is opened.
function showDiff({ repo, path, letter, stage = null, commit = null }) {
  const tab = { kind: 'diff', key: `diff:${repo}|${path}|${stage || ''}|${commit || ''}`, repo, path, letter: { U: 'A', R: 'M', C: 'M' }[letter] || letter,
    ...(stage && { stage }), ...(commit && { commit }) };
  drop(tab.key);
  return openTab(tab, { preview: true });
}

function diffEditor(monaco) {
  if (D.diff) return D.diff;
  D.diffEl = h('div', { class: 'code-host' });
  // long lines wrap, never a sideways scroll; the unchanged stretches fold away, as the old page showed only the changes
  D.diff = monaco.editor.createDiffEditor(D.diffEl, { ...Editor.OPTIONS, readOnly: true, originalEditable: false, renderSideBySide: prefs.split,
    useInlineViewWhenSpaceIsLimited: false, glyphMargin: true, wordWrap: 'on', diffWordWrap: 'on', hideUnchangedRegions: { enabled: true },
    renderMarginRevertIcon: false, renderGutterMenu: false, renderOverviewRuler: false, renderIndicators: false, minimap: { enabled: false }, ignoreTrimWhitespace: false });
  for (const [ed, before] of [[D.diff.getOriginalEditor(), true], [D.diff.getModifiedEditor(), false]]) wireComments(monaco, ed, before);
  Editor.endMark(D.diff.getModifiedEditor(), 'No more changes', 'done_all');
  Editor.endMark(D.diff.getOriginalEditor(), '');  // the same room on the left, so both sides end level
  D.diff.onDidUpdateDiff(() => { paintComments(); paintReviewComments(); });
  for (const [ed, side] of [[D.diff.getOriginalEditor(), 'old'], [D.diff.getModifiedEditor(), 'new']]) {  // comments.js
    watchComments(ed, () => (S.diff ? { names: [`${S.diff.name}/${S.diff.path}`, S.diff.path], side } : null));
  }
  return D.diff;
}

// A change has no header: its path is the breadcrumbs, its count the status bar's, Submit review and the view switch
// its page actions (they read the review and prefs.split when drawn).
function paintDiffHead() {
  if (S.diff && S.layout) paintTabs();
}
const diffSplit = (on) => { prefs.split = on; savePrefs(); paintDiff(); };
// a markdown file shows as its preview or its source (rt.mode), in every group that shows it
const mdMode = (t) => { const r = viewOf(t) === 'file' && D.open.get(t.key)?.r; return r && !r.error && Files.previews(r) ? D.open.get(t.key).mode || 'rendered' : null; };
const mdShow = (t, mode) => { D.open.get(t.key).mode = mode; Tabs.repaint(t.key); };
// The side by side switch and a review sent elsewhere (composer.js) draw the change again.
function paintDiff() {
  paintDiffHead();
  if (!D.diff || !D.diffFor) return;
  D.diff.updateOptions({ renderSideBySide: prefs.split });
  paintComments();
}

async function paintDiffTab(tab) {
  let rt = D.open.get(tab.key);
  S.diff = { key: tab.key, repo: tab.repo, name: base(tab.repo), path: tab.path, letter: tab.letter, note: TABS.diff.note(tab), data: rt?.data || null,
    rel: !tab.commit && tab.stage !== 'staged' && tab.letter !== 'D' ? diffRel(tab) : null };  // where Discard writes: the file on disk, in the task's folder
  markCurrent();
  paintDiffHead();
  if (!rt) {
    D.open.set(tab.key, rt = {});
    const r = await api.call('diff', { repo: tab.repo, path: tab.path, letter: tab.letter, stage: tab.stage ?? null, commit: tab.commit ?? null });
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
  if (!body.querySelector('.code-host')) body.replaceChildren(h('div', { class: 'empty', text: 'Reading the change…' }));
  const monaco = await Editor.load();
  if (S.diff.key !== tab.key || !D.open.has(tab.key)) return;
  const ed = diffEditor(monaco);
  // its name picks the colouring; the tab's key keeps two changes of one file apart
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

// The margin of the line under the pointer: with Review on, a + that starts a comment (as on GitHub); off, an undo
// beside a changed line that discards its change (VS Code's Revert Change). Both are in the editor's menu too.
function wireComments(monaco, ed, before) {
  const hover = ed.createDecorationsCollection();
  D.reviewKeys = [...(D.reviewKeys || []), ed.createContextKey('slothReview', !!D.reviewing)];
  const glyph = (n) => (D.reviewing ? { glyphMarginClassName: 'rv-glyph', glyphMarginHoverMessage: { value: `Comment on line ${n}` } }
    : changeAt(before, n) && { glyphMarginClassName: 'dc-glyph', glyphMarginHoverMessage: { value: 'Discard this change' } });
  ed.onMouseMove((e) => {
    const n = e.target.position?.lineNumber, o = n && glyph(n);
    hover.set(o ? [{ range: new monaco.Range(n, 1, n, 1), options: o }] : []);
  });
  ed.onMouseLeave(() => hover.clear());
  const act = (n) => (D.reviewing ? openComment(before, n) : changeAt(before, n) ? discardChange(changeAt(before, n))
    : status(S.diff?.rel ? 'No change on this line to discard.' : 'Only a change on disk in the task\'s folder can be discarded here.'));
  ed.onMouseDown((e) => { const n = e.target.position?.lineNumber; if (e.target.type === monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN && n && glyph(n)) act(n); });
  ed.addAction({ id: 'sloth.comment', label: 'Comment on this line', precondition: 'slothReview', contextMenuGroupId: 'navigation', run: (x) => openComment(before, x.getPosition().lineNumber) });
  ed.addAction({ id: 'sloth.discard', label: 'Discard this change', precondition: '!slothReview', contextMenuGroupId: 'navigation', run: (x) => act(x.getPosition().lineNumber) });
}
function setReviewing(on) {
  D.reviewing = on;
  for (const k of D.reviewKeys || []) k.set(on);
  if (!on) closeComment();
  paintTabs();
}
// The change a line of one side belongs to, when the file on disk can take a discard; a block taken out is found
// on the line it followed.
function changeAt(before, n) {
  if (!S.diff?.rel || !D.diff) return null;
  return (D.diff.getLineChanges() || []).find((c) => {
    const [s, e] = before ? [c.originalStartLineNumber, c.originalEndLineNumber] : [c.modifiedStartLineNumber, c.modifiedEndLineNumber];
    return e ? n >= s && n <= e : n === Math.max(s, 1);
  }) || null;
}
// Asks first; the file is saved as the editor saves (its backup kept, refused if it changed on disk), and the
// status bar's Undo writes it back.
async function discardChange(c) {
  const { key, rel } = S.diff, rt = D.open.get(key), LF = monaco.editor.EndOfLinePreference.LF;
  if (!rel || !rt?.models || !await askYes({ icon: 'undo', hook: 'discard-change', headline: `Discard this change in ${base(rel)}?`, yes: 'Discard',
    body: 'Its lines go back to how they were before it. Undo on the message that follows puts them back.' })) return;
  const again = () => { drop(key); repaint(key); paintGroups(); Scm.refresh(); };
  const raw = await api.call('files_read', { path: rel, raw: true }), was = raw.text?.replace(/\r\n/g, '\n');
  if (raw.error || was !== rt.models.modified.getValue(LF)) { again(); return status(`✗ Not discarded: ${raw.error || 'the file changed since this change was shown. It is shown again now.'}`, 'bad'); }
  const w = await api.call('files_write', { path: rel, text: Layout.revertChange(rt.models.original.getValue(LF), was, c), hash: raw.hash });
  if (w.error) return status(`✗ Not discarded: ${w.error}`, 'bad');
  again();
  status(`✓ Discarded a change in ${base(rel)}.`, 'ok', { action: 'Undo', ms: 10000, onAction: async () => {
    const u = await api.call('files_write', { path: rel, text: was, hash: w.hash });
    if (u.error) status(`✗ Not undone: ${u.error}`, 'bad'); else again();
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

// Every comment of this file under its line, in a view zone of the side it was made on (one column: a comment on the
// old text goes where that text was taken out), and the box being written, if any.
function paintComments() {
  for (const z of D.zones) { z.ro.disconnect(); z.ed.changeViewZones((a) => a.removeZone(z.id)); }
  D.zones = [];
  if (!D.diff || !D.diffFor || !S.diff) return;
  paintTabs();  // Submit review's count
  const orig = D.diff.getOriginalEditor(), mod = D.diff.getModifiedEditor(), where = `${S.diff.name}/${S.diff.path}`;
  const changes = D.diff.getLineChanges() || [];
  const at = (before, n) => (!before ? [mod, n] : prefs.split ? [orig, n] : [mod, Layout.toModified(n, changes)]);
  const shut = () => { S.openComment = null; paintComments(); };
  for (const c of review().filter((x) => x.where === where)) {
    zone(...at(c.before, c.n), S.openComment === c
      ? savedCard(c.comment, { close: shut, save: (t) => { c.comment = t; saveHeld('review'); shut(); }, remove: () => { unhold('review', [c]); shut(); } }, 'rv-note-open')
      : h('div', { class: 'rv-note', role: 'button', tabindex: 0, title: 'Open this comment', onclick: () => { S.openComment = c; paintComments(); },
        onkeydown: (e) => { if (e.key === 'Enter') e.currentTarget.click(); } }, h('div', { class: 'rv-text md' }, MD.markdown(c.comment).map((n) => Files.dom(n)))));
  }
  if (D.comment) {
    const { before, n } = D.comment, [ed, after] = at(before, n), model = (before ? orig : mod).getModel();
    const box = commentBox(`Comment on line ${n}${before ? ' (before the change)' : ''}. Enter adds it, Shift+Enter a new line, Esc cancels`, 'Add to review', (text) => {
      addComment({ n, text: model.getLineContent(n), before, where }, text);
      D.comment = null;
      paintComments();
      status(`✓ Added to your review: ${plural(review().length, 'comment')}.`, 'ok');
    });
    zone(ed, after, box);
    ed.revealLineInCenterIfOutsideViewport(after);
    requestAnimationFrame(() => box.querySelector('textarea')?.focus({ preventScroll: true }));
  }
}
// A comment's own box inside the editor: the editor's mouse and keys stay out of it (Esc still closes it).
function zone(ed, after, content) {
  const inner = h('div', { class: 'rv-zone-in' }, content), node = h('div', { class: 'rv-zone' }, inner);
  for (const kind of ['mousedown', 'mouseup', 'keydown', 'keypress', 'keyup', 'paste', 'copy', 'cut']) {
    node.addEventListener(kind, (e) => { if (kind === 'keydown' && e.key === 'Escape') closeEditor(); e.stopPropagation(); });
  }
  const spec = { afterLineNumber: after, heightInPx: 64, domNode: node };
  let id;
  ed.changeViewZones((a) => { id = a.addZone(spec); });
  const ro = new ResizeObserver(() => {  // its height follows its words: a longer comment, an opened card
    const tall = Math.ceil(inner.getBoundingClientRect().height);
    if (tall && tall !== spec.heightInPx) { spec.heightInPx = tall; ed.changeViewZones((a) => a.layoutZone(id)); }
  });
  ro.observe(inner);
  D.zones.push({ ed, id, ro });
}

// ---- what the window asks of the groups ----------------------------------------------------------------------------
// the editor that has the keys: the focused group's file, or the change when its page is in the focused group
const shownEditor = () => {
  const g = G.get(S.layout.focus);
  return S.view === 'diff' && D.diffEl?.isConnected ? D.diff.getModifiedEditor() : S.view === 'file' && g?.codeEl?.isConnected ? g.code : null;
};
const Docs = {
  page(way) { const ed = shownEditor(); if (ed) ed.setScrollTop(ed.getScrollTop() + way * ed.getLayoutInfo().height * 0.9); return !!ed; },
  find() { const ed = shownEditor(); return ed && { focus: () => { ed.focus(); ed.getAction('actions.find').run(); } }; },
  // the keys go to the editor the focused group shows; the chat's message box takes them only from the user
  focus() { shownEditor()?.focus(); },
  closeComment, leaveOk,
};

// What the other parts use to put their own things in the editor groups.
//   Tabs.open(tab, { preview, group })   a tab opened from anywhere (openTab); a tab is { kind, key, ...its fields }
//   Tabs.register(kind, def)            how a kind of tab is named, drawn and shown (see TABS); adds to a kind there already
//   Tabs.action(action)                 an action of a kind of tab, on the strip or floating on its page (see ACTIONS); the same id replaces
//   Tabs.paint()                        strips, page actions and Open Editors drawn again (a name, a dirty dot or a pressed icon changed)
//   Tabs.repaint(key)                   that tab's page drawn again where it shows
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
  // a double click on a tree's row keeps the tab its first click opened as a preview
  $('#side-scroll').addEventListener('dblclick', (e) => { const t = activeTab(); if (t && e.target.closest('[data-path]:not([aria-expanded])')) setLayout(Layout.keepOpen(S.layout, S.layout.focus, t.key)); });
  document.addEventListener('dragend', endDrag);
  document.addEventListener('selectionchange', paintSelectionPill);
  new ResizeObserver(() => document.documentElement.style.setProperty('--composer-h', `${$('#composer').offsetHeight}px`)).observe($('#composer'));
  $('#files-add').addEventListener('click', () => newFile());
  $('#files-folder').addEventListener('click', () => newFolder(''));
}
addEventListener('DOMContentLoaded', wireDocs);
