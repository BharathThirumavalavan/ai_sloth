'use strict';
// The editor groups, as in VS Code: everything read or edited is a tab in a group, the chat too (pinned, first, never
// closed). Each group is a card with its tab strip, its title actions at the strip's right, the breadcrumbs of the
// file or change shown, and the page of the tab shown. The groups and their tabs are the task's layout (layout.js,
// app.js setLayout); what a tab holds while open (its text, its model, its change) lives here, in D.open, by the tab's
// key, shared by every group that shows it. A file opens in VS Code's editor (Monaco, editor.js), one editor per
// group, so two groups show two files; Ctrl+S saves it through the bridge's rules (filetree.py). A change opens in
// Monaco's diff editor with the review's comments under their lines; a note on the notepad page; settings on its
// page. Other parts add their own through Tabs. Loaded after app.js and shell.js.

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
// rel: what Copy Path and Copy Relative Path copy. crumbs: its breadcrumbs, [{ text, reveal (a path in Files) }].
// reveal(tab): Reveal in Side Bar. dirty(tab): edits not saved, for a kind that is not a Monaco model (settings).
const TABS = {
  chat: { view: 'chat', page: '#page-chat', name: () => 'Chat', title: () => 'The chat with the coordinator (ctrl+1 when it is the first group)', icon: () => shellIcon('chat'), paint: () => {},
    crumbs: () => (S.st ? [base(S.st.cwd || ''), issueKey() || S.st.name, S.st.task].filter(Boolean).map((text) => ({ text })) : null) },
  settings: { view: 'settings', page: '#view-settings', glyph: 'settings', name: () => 'Settings', title: () => 'Settings (ctrl+,)', icon: () => shellIcon('settings'), paint: () => paintSettingsTab(), dirty: () => Settings.dirty() },
  file: { view: 'file', name: (t) => (t.path ? base(t.path) : 'New file'), title: (t) => t.path || 'New file', icon: (t) => Files.iconFor(t.path ? base(t.path) : 'new.txt'), paint: (t, at) => paintFileTab(t, at),
    path: (t) => t.path && `${S.st?.cwd || ''}/${t.path}`, rel: (t) => t.path, crumbs: (t) => (t.path ? crumbsOf(t.path) : null), reveal: (t) => t.path && revealInFiles(t.path) },
  doc: { view: 'file', name: (t) => base(t.href), title: (t) => t.href, icon: (t) => Files.iconFor(base(t.href)), paint: (t, at) => paintFileTab(t, at),
    path: (t) => t.href, rel: (t) => inFolder(t.href) || t.href, crumbs: (t) => t.href.split('/').filter(Boolean).slice(-3).map((text) => ({ text })) },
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
const viewOf = (tab) => tabKind(tab).view;
const activeTab = (gid = S.layout.focus) => { const g = Layout.group(S.layout, gid); return g?.tabs.find((t) => t.key === g.active) || null; };
const isDirty = (key) => {
  const tab = S.layout && Layout.groupOf(S.layout, key)?.tabs.find((t) => t.key === key);
  if (tab && tabKind(tab).dirty) return tabKind(tab).dirty(tab);
  const rt = D.open.get(key); return !!rt?.model && !rt.model.isDisposed() && rt.model.getAlternativeVersionId() !== rt.saved; };
// a page of the window (the chat's, a change's) is on screen: in a group, as that group's shown tab
const shownPage = (sel) => !$(sel).hidden && !!$(sel).closest('.group-body');

// The icons at the right of a group's tab strip, for the tab it shows: the kind's own, then Split and the list of
// tabs. One: { id, kind (a tab kind, or '*' for every tab), title (or title(tab, group)), icon (a files.js or shell.js icon name) or text (a
// worded button), order (low first), run(tab, group, button), when(tab, group), pressed(tab, group), disabled(tab, group) }.
let ACTIONS = [
  // VS Code's markdown preview: Show Source on the preview, Open Preview on the source
  { id: 'md-source', kind: '*', order: 30, title: 'Show source', icon: 'go-file', when: (t) => mdMode(t) === 'rendered', run: (t) => mdShow(t, 'raw') },
  { id: 'md-preview', kind: '*', order: 30, title: 'Open preview', icon: 'eye', when: (t) => mdMode(t) === 'raw', run: (t) => mdShow(t, 'rendered') },
  { id: 'review', kind: 'diff', order: 20, run: () => submitReview(), disabled: () => !review().length,
    get text() { const n = review().length; return n ? `Submit review (${n})` : 'Submit review'; },
    get title() { return review().length ? 'Send every comment to the coordinator, to be fixed' : 'Add a comment with the + beside a line first'; } },
  { id: 'diff-inline', kind: 'diff', order: 30, title: 'One column', icon: 'one-column', when: () => prefs.split, run: () => diffSplit(false) },
  { id: 'diff-split', kind: 'diff', order: 30, title: 'Side by side', icon: 'side-by-side', when: () => !prefs.split, run: () => diffSplit(true) },
  { id: 'split', kind: '*', order: 900, title: 'Split Right (ctrl+\\)', icon: 'split-right', run: (t, gid) => splitTab(gid, t.key, 'right') },
  { id: 'tabs', kind: '*', order: 1000, title: 'Show the open tabs', icon: 'more', run: (t, gid, b) => tabList(gid, b) },
];

// ---- the tabs ---------------------------------------------------------------------------------------------------
// A tab opened from anywhere: shown in the focused group (or opts.group), made there when it is not open yet.
// opts.preview: as the group's one preview tab (a single click in a tree), which the next preview replaces.
function openTab(tab, opts = {}) {
  repaint(tab.key);
  if (tab.key === 'settings') S.sideSettings = true;  // Settings' tab brings its side bar, as a rail part does
  setLayout(Layout.open(S.layout, tab, opts));
  return null;
}
function showTab(key, gid = S.layout.focus) {
  if (key === 'chat') return go('chat');  // the chat's tab is the way back from a session's page too
  if (key === 'settings') S.sideSettings = true;
  return setLayout(Layout.activate(S.layout, gid, key));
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
function closeTab(key, gid = S.layout.focus) {
  const tab = Layout.group(S.layout, gid)?.tabs.find((t) => t.key === key);
  if (!tab || tab.kind === 'chat') return;
  const next = Layout.close(S.layout, gid, key);
  if (isDirty(key) && !Layout.groupOf(next, key) && !confirm(`Close ${tabKind(tab).name(tab)} without saving your edits?`)) return;
  setLayout(next);
}
// Close Others, Close to the Right, Close Saved, Close All: pinned tabs stay; edits not saved are asked about once.
function closeMany(gid, which, key) {
  const next = Layout.closeMany(S.layout, gid, which, key, isDirty);
  const kept = new Set((Layout.group(next, gid)?.tabs || []).map((t) => t.key));
  const lost = Layout.group(S.layout, gid).tabs.filter((t) => !kept.has(t.key) && isDirty(t.key) && !Layout.groupOf(next, t.key));
  if (lost.length && !confirm(`${lost.length === 1 ? `${tabKind(lost[0]).name(lost[0])} has` : `${lost.length} files have`} edits that are not saved. Close without saving?`)) return;
  setLayout(next);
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
  const path = T.path?.(t), stuck = l.groups.length >= Layout.MAX_GROUPS || (lg.tabs.length === 1 && Layout.SINGLE.has(t.kind));
  const copy = (text) => { api.copy(text); status('✓ Copied.', 'ok'); };
  Menu.open([
    { id: 'close', label: 'Close', key: 'Ctrl+W', disabled: chat, run: () => closeTab(key, gid) },
    { id: 'close-others', label: 'Close Others', run: () => closeMany(gid, 'others', key) },
    { id: 'close-right', label: 'Close to the Right', run: () => closeMany(gid, 'right', key) },
    { id: 'close-saved', label: 'Close Saved', run: () => closeMany(gid, 'saved', key) },
    { id: 'close-all', label: 'Close All', run: () => closeMany(gid, 'all', key) },
    'sep',
    { id: 'copy-path', label: 'Copy Path', disabled: !path, run: () => copy(path) },
    { id: 'copy-rel', label: 'Copy Relative Path', disabled: !path, run: () => copy(T.rel(t)) },
    'sep',
    { id: 'reveal', label: 'Reveal in Side Bar', disabled: !T.reveal || (T.path && !T.rel(t)), run: () => T.reveal(t) },
    'sep',
    { id: 'keep', label: 'Keep Open', disabled: lg.preview !== key, run: () => setLayout(Layout.keepOpen(S.layout, gid, key)) },
    { id: 'pin', label: t.pinned ? 'Unpin' : 'Pin', disabled: chat, run: () => setLayout(Layout.pin(S.layout, gid, key, !t.pinned)) },
    'sep',
    { id: 'split-right', label: 'Split Right', key: 'Ctrl+\\', disabled: stuck, run: () => splitTab(gid, key, 'right') },
    { id: 'split-down', label: 'Split Down', disabled: stuck, run: () => splitTab(gid, key, 'down') },
  ], { x: e.clientX, y: e.clientY }, { label: `The tab ${T.name(t)}` });
}
// "..." at a strip's right: every tab of the group, also the ones scrolled out of the strip.
function tabList(gid, button) {
  const lg = Layout.group(S.layout, gid), r = button.getBoundingClientRect();
  Menu.open(lg.tabs.map((t) => ({ id: t.key, label: tabKind(t).name(t), icon: tabKind(t).icon(t), on: t.key === lg.active, run: () => showTab(t.key, gid) })),
    { x: r.right - 220, y: r.bottom + 4 }, { label: 'Open tabs', anchor: button });
}

// ---- a group on the page ---------------------------------------------------------------------------------------
function groupOnPage(id) {
  let g = G.get(id);
  if (g) return g;
  const strip = h('div', { class: 'doc-tabs', role: 'tablist', 'aria-label': 'Open tabs' }), actions = h('span', { class: 'group-actions' });
  const crumbs = h('div', { class: 'crumbs', 'aria-label': 'Where this file is', hidden: true }), body = h('div', { class: 'group-body' });
  g = { id, strip, actions, crumbs, body, views: {}, busy: null, overlay: null, code: null, codeEl: null, codeFor: null, codeKey: null, viewStates: {}, doc: null, find: null,
    el: h('section', { class: 'egroup', 'data-group': id, 'aria-label': 'Editor group' }, h('div', { class: 'tab-bar' }, strip, actions), crumbs, body) };
  G.set(id, g);
  wireGroup(g);
  return g;
}
// A group that left the layout: the window's own pages it held wait in #pages again, and its editor goes.
function dropGroup(g) {
  const own = new Set([g.busy, g.overlay, ...Object.values(g.views)]);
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
    paintCrumbs(g, tab);
    showPage(g, tab, owner);
  }
  for (const key of [...D.open.keys()]) if (!Layout.groupOf(l, key)) drop(key);  // closed everywhere: its text and models go
  paintTabs();
  theFilePage();
}
function showPage(g, tab, owner) {
  const T = tab && tabKind(tab), page = T?.page && $(T.page);
  let host = null;
  if (page && owner.get(page) !== g.id) {
    host = g.busy || (g.busy = g.body.appendChild(h('section', { class: 'view view-busy' }, h('span', { text: 'This shows in another group.' }),
      h('button', { type: 'button', class: 'st-btn', text: 'Show it here', onclick: () => setLayout({ ...S.layout, focus: g.id }) }))));
  } else if (page) {
    if (page.parentElement !== g.body) g.body.append(page);
    host = page;
  } else if (T) host = g.views[T.view] || (g.views[T.view] = g.body.appendChild(h('section', { class: `view view-${T.view}` })));
  for (const el of g.body.children) if (el !== g.overlay) el.hidden = el !== host;
  if (!host || host === g.busy || (host._tab === tab.key && host._group === g.id)) return;
  host._tab = tab.key;
  host._group = g.id;
  T.paint(tab, { group: g.id, host });
}

// Every strip, each group's title actions, and the side bar's Open Editors: the tabs, drawn where they show.
function paintTabs() {
  const l = S.layout, rows = [];
  for (const id of Layout.order(l)) {
    const g = G.get(id), lg = Layout.group(l, id);
    if (!g) continue;
    const tabs = lg.tabs.map((t) => ({ t, gid: id, T: tabKind(t), name: tabKind(t).name(t), note: tabKind(t).note?.(t), cls: tabKind(t).cls?.(t), on: t.key === lg.active, dirty: isDirty(t.key), preview: lg.preview === t.key }));
    keyed(g.strip, [l.groups.length, tabs.map((r) => [r.t.key, r.name, r.note, r.cls, r.on, r.dirty, r.preview, !!r.t.pinned])], () => tabs.map(tabOnStrip));
    paintActions(g, activeTab(id));
    paintCrumbs(g, activeTab(id));  // the chat's follow the task's name
    rows.push(...tabs.filter((r) => r.t.kind !== 'chat'));
  }
  paintFacts();
  placeAgentsChip();
  foldSum('editors', rows.length ? `${rows.length} open` : '', true);
  keyed($('#grp-editors'), rows.map((r) => [r.gid, r.t.key, r.name, r.on && r.gid === l.focus, r.dirty]), () => (rows.length ? rows.map(({ t, gid, T, name, on, dirty }) => h('div', {
    class: `ed-row group/ed state-layer mx-2 flex h-7 shrink-0 cursor-pointer select-none items-center gap-2 rounded-full pr-0.5 pl-3 font-sans text-label-large text-on-surface current:bg-primary-container current:text-label-large-emphasized current:text-on-primary-container${on && gid === l.focus ? ' current' : ''}${dirty ? ' dirty' : ''}`,
    role: 'button', tabindex: 0, 'data-key': t.key, 'data-group': gid, title: T.title(t) }, T.icon(t), h('span', { class: 'ed-name min-w-0 shrink truncate', text: name }),
  h('span', { class: 'ed-dir min-w-0 flex-1 truncate text-label-small text-on-surface-variant', text: t.kind === 'note' ? 'notepad' : t.kind === 'diff' ? `${base(t.repo)} · ${T.note(t)}` : T.path ? folderOf(T.title(t)).replace(/\/$/, '') : '' }),
  withId(M3.iconButton({ icon: dirty ? 'circle' : 'close', label: dirty ? `Close ${name}: not saved, asks first` : `Close ${name} (ctrl+w)` }), null, { 'data-close': t.key, class: dirty ? null : 'invisible group-hover/ed:visible group-focus-within/ed:visible' })))
    : h('div', { class: 'px-5 py-1 text-body-small text-on-surface-variant', text: 'No open editors' })));
}
function chatHead(gid, on) {
  const lg = Layout.group(S.layout, gid), next = lg.mru.find((k) => k !== 'chat') || lg.tabs.find((t) => t.key !== 'chat')?.key;
  const other = Layout.order(S.layout).find((id) => id !== gid);
  const close = () => (next ? showTab(next, gid) : setLayout(Layout.activate(Layout.move(S.layout, 'chat', gid, other, 0), other, Layout.group(S.layout, other).active)));
  const chip = withId(M3.chatChip({ open: on, onToggle: (open) => (open ? go('chat') : close()) }), null, { ...pillAttrs({ key: 'chat', kind: 'chat' }, on), title: TABS.chat.title() });
  chip.querySelector('[data-part=close]').hidden = !next && !other;
  return chip;
}
const pillAttrs = (t, on) => ({ 'data-key': t.key, 'data-tab-kind': t.kind, draggable: 'true', class: `mx-1 self-center${on ? ' on' : ''}` });
function tabLead(T, name) {
  const chip = Files.typeChip(name);
  return T.glyph || !chip ? { icon: T.glyph || 'description' } : { chip };
}
function tabOnStrip({ t, gid, T, name, note, cls, on, dirty, preview }) {
  if (T.hides) return withId(M3.editorTab({ label: name, icon: T.glyph, active: on, onHide: () => closeTab(t.key, gid) }), null, pillAttrs(t, on));
  if (t.kind === 'chat') return chatHead(gid, on);
  const tab = M3.editorTab({ label: name, ...tabLead(T, name), note, active: on,
    closeLabel: t.pinned ? `Pinned. Unpin ${name}` : dirty ? `Close ${name}: not saved, asks first` : `Close ${name} (ctrl+w)`,
    closeIcon: t.pinned ? 'keep' : dirty ? 'circle' : 'close',
    onClose: () => (t.pinned ? setLayout(Layout.pin(S.layout, gid, t.key, false)) : closeTab(t.key, gid)) });
  const attrs = pillAttrs(t, on);
  return withId(tab, null, { ...attrs, class: [attrs.class, 'doc-tab', cls, dirty && 'dirty', preview && 'preview', t.pinned && 'pinned'].filter(Boolean).join(' '), title: T.title(t) });
}
const actionsFor = (tab, gid) => ACTIONS.filter((a) => (a.kind === '*' || a.kind === tab.kind) && (!a.when || a.when(tab, gid))).sort((a, b) => a.order - b.order);
function paintActions(g, tab) {
  const list = tab ? actionsFor(tab, g.id).map((a) => ({ a, title: typeof a.title === 'function' ? a.title(tab, g.id) : a.title, pressed: a.pressed ? !!a.pressed(tab, g.id) : null, off: !!a.disabled?.(tab, g.id) })) : [];
  keyed(g.actions, [tab?.key, list.map(({ a, title, pressed, off }) => [a.id, title, a.text, a.icon, pressed, off])], () => list.map(({ a, title, pressed, off }) => (a.text
    ? withId(M3.button({ label: a.text, variant: 'tonal', disabled: off }), null, { class: 'worded', 'data-action': a.id, 'aria-label': title, title })
    : h('button', { type: 'button', 'data-action': a.id, 'aria-label': title, title, 'aria-pressed': pressed === null ? null : String(pressed), disabled: off },
      a.icon && (SHELL_ICONS[a.icon] ? shellIcon(a.icon) : Files.icon(a.icon))))));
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
  g.actions.addEventListener('click', (e) => {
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
    const tabs = [...g.strip.children], at = tabs.findIndex((el) => { const r = el.getBoundingClientRect(); return e.clientX < r.left + r.width / 2; });
    (at < 0 ? tabs.at(-1) : tabs[at])?.classList.add(at < 0 ? 'drop-after' : 'drop-before');
    D.drag.at = at < 0 ? tabs.length : at;
  });
  g.strip.addEventListener('drop', (e) => {
    if (!D.drag) return;
    e.preventDefault();
    const { key, from, at = Infinity } = D.drag, was = Layout.group(S.layout, g.id).tabs.findIndex((t) => t.key === key);
    endDrag();
    setLayout(Layout.move(S.layout, key, from, g.id, from === g.id && was < at ? at - 1 : at, { copy: e.ctrlKey }));
  });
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
    rt.model.onDidChangeContent(() => { keepEdited(tab.key); paintTabs(); });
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
  markMatches(ed);  // search.js
  paintReviewComments();  // comments.js: the cards of the file now shown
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
      Menu.open([{ id: 'pad', label: 'Add to notepad', run: () => pinFile(g.doc, picked) }], { x: e.clientX, y: e.clientY }, { label: 'The selection' });
    });
  }
  g.doc = g.find = null;
  draw();
  D.fileShown = null;
  theFilePage();
  paintTabs();  // the file is read now: its title actions (preview or source) and its facts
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
  const float = on?.fileBody.querySelector('.fv-float');
  if (float && S.shareBtn) float.append(S.shareBtn);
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
  const reload = h('button', { type: 'button', class: 'st-btn', text: 'Reload', title: 'Reload: drop your edits and show the file as it is now', onclick: () => reloadFile(tab, rt) });
  const keep = h('button', { type: 'button', class: 'st-btn st-save', text: 'Keep mine', title: 'Keep mine: save your text over the file', onclick: () => save(true, gid) });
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
  const tab = activeTab(gid), rt = tab && D.open.get(tab.key);
  if (tab?.kind !== 'file' || !rt?.editable || !rt.model) return;
  const version = rt.model.getAlternativeVersionId();
  tellFoot(rt, 'saving…');
  const w = await api.call('files_write', { path: tab.path, text: rt.model.getValue(monaco.editor.EndOfLinePreference.LF), hash: rt.hash, force });
  if (w.ok) {
    Object.assign(rt, { hash: w.hash, saved: version });
    tellFoot(rt, '');
    paintTabs();
    S.filesTree.refresh();
    status('✓ Saved.', 'ok');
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
  const copy = (text) => { api.copy(text); status('✓ Copied.', 'ok'); }, at = folder ? `${path}/` : folderOf(path);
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
  const r = await api.call('pad_add', { title: `From ${f.name}`, text: /\.md$/i.test(f.name) ? picked : `\`\`\`\n${picked}\n\`\`\`` });
  if (r.ok) refreshState(true);
  return status(r.ok ? '✓ Added to the notepad.' : `Not added to the notepad: ${r.error || 'it was refused.'}`, r.ok ? 'ok' : 'bad');
}

// A link to a text file of this task (a report) opens inside the window, read only; every other link opens as before.
// how: a link in the chat (refs.js openBeside), so beside the chat, maybe in the background.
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
// A file's change against the last commit, or in one commit. Read again each time it is opened.
function showDiff({ repo, path, letter, commit = null }) {
  const tab = { kind: 'diff', key: `diff:${repo}|${path}||${commit || ''}`, repo, path, letter: { U: 'A', R: 'M', C: 'M' }[letter] || letter,
    ...(commit && { commit }) };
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
  D.diff.onDidUpdateDiff(() => { paintComments(); paintReviewComments(); });
  for (const [ed, side] of [[D.diff.getOriginalEditor(), 'old'], [D.diff.getModifiedEditor(), 'new']]) {  // comments.js
    watchComments(ed, () => (S.diff ? { names: [`${S.diff.name}/${S.diff.path}`, S.diff.path], side } : null));
  }
  return D.diff;
}

// A change has no header: its path is the breadcrumbs, its count the status bar's, Submit review and the view switch
// its title actions (they read the review and prefs.split when drawn).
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
  S.diff = { key: tab.key, repo: tab.repo, name: base(tab.repo), path: tab.path, letter: tab.letter, note: TABS.diff.note(tab), data: rt?.data || null };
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

// A comment starts as on GitHub or in VS Code: a + in the margin of the line under the pointer, or "Comment on this
// line" in the editor's menu.
function wireComments(monaco, ed, before) {
  const hover = ed.createDecorationsCollection();
  ed.onMouseMove((e) => {
    const n = e.target.position?.lineNumber;
    hover.set(n ? [{ range: new monaco.Range(n, 1, n, 1), options: { glyphMarginClassName: 'rv-glyph', glyphMarginHoverMessage: { value: `Comment on line ${n}` } } }] : []);
  });
  ed.onMouseLeave(() => hover.clear());
  ed.onMouseDown((e) => { if (e.target.type === monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN && e.target.position) openComment(before, e.target.position.lineNumber); });
  ed.addAction({ id: 'sloth.comment', label: 'Comment on this line', contextMenuGroupId: 'navigation', run: (x) => openComment(before, x.getPosition().lineNumber) });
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
  // the keys go to what the focused group shows: the message box on the chat, the editor on a file or a change
  focus() { const ed = shownEditor(); if (ed) ed.focus(); else if (chatShown() && Layout.groupOf(S.layout, 'chat').id === S.layout.focus) msg.focus(); },
  closeComment, leaveOk,
};

// What the other parts use to put their own things in the editor groups.
//   Tabs.open(tab, { preview, group })   a tab opened from anywhere (openTab); a tab is { kind, key, ...its fields }
//   Tabs.register(kind, def)            how a kind of tab is named, drawn and shown (see TABS); adds to a kind there already
//   Tabs.action(action)                 an icon at the right of the strip for a kind of tab (see ACTIONS); the same id replaces
//   Tabs.paint()                        strips, title actions and Open Editors drawn again (a name, a dirty dot or a pressed icon changed)
//   Tabs.repaint(key)                   that tab's page drawn again where it shows
const Tabs = {
  open: openTab, show: showTab, close: closeTab, split: splitTab, active: activeTab, isDirty, reveal: revealInFiles, paint: () => S.layout && paintTabs(),
  register(kind, def) { TABS[kind] = { ...TABS[kind], ...def }; if (S.layout) applyLayout(); },
  action(action) { ACTIONS = [...ACTIONS.filter((a) => a.id !== action.id), { order: 50, kind: '*', ...action }]; if (S.layout) paintTabs(); },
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
  $('#files-add').addEventListener('click', () => newFile());
  $('#files-folder').addEventListener('click', () => newFolder(''));
}
addEventListener('DOMContentLoaded', wireDocs);
