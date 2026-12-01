// One task's window layout as plain data, and the pure steps that change it. app.js keeps one per task
// (prefs.layout[task]) and its applyLayout() is the one place a layout reaches the page.
//   activity     the side bar's part picked in the activity strip: 'chat' | 'code' | 'search' | 'scm' | 'notes' | 'rules' | 'skills',
//                or 'settings' while Settings' tab is shown; under: the part Settings covers
//   sideOpen     whether the side bar shows (a click on the picked icon, or ctrl+b, folds it)
//   sideWidth    the side bar's width in px
//   panelOpen    whether the bottom panel shows (ctrl+j); panelHeight its height in px; panelTab what it shows:
//                the id of a tab a part registered with the panel ('problems', 'term:<name>' for a terminal)
//   groups       the editor groups, as in VS Code: [{ id, tabs, active, preview, mru }]. tabs left to right, pinned ones
//                first; active: the key shown; preview: the one italic tab a single click replaces; mru: keys, most
//                recent first (ctrl+tab)
//   grid         where the groups sit (VS Code's grid): { group: id } or { dir: 'row' | 'col', kids: [node], sizes: [share] }
//   focus        the id of the group the keys go to
// A tab: { kind, key, pinned?, ...where }. The chat is a tab too: open in a task's first layout, then closed and opened as any other.
(function (root) {
  const ACTIVITIES = ['chat', 'code', 'search', 'scm', 'notes', 'rules', 'skills', 'settings'];
  // what each kind of tab needs to open again
  const KINDS = { chat: [], settings: [], results: [], rules: [], 'skill-import': [], newtask: [], file: ['path'], doc: ['href'], diff: ['repo', 'path', 'letter'], note: ['id'], 'note-edit': ['id'], skill: ['full'], taskdoc: ['slug'], session: ['role'], smith: ['role'], shell: ['name'] };
  const MAYBE = { diff: ['stage', 'commit'], settings: ['page'] };  // and what it may carry
  const SINGLE = new Set(['chat', 'settings', 'results', 'rules', 'skill-import', 'newtask']);  // at most one tab of these in the window: a split moves it
  const MOVES = (kind) => SINGLE.has(kind) || kind === 'shell';  // a terminal shows in one place only: a split or a drop moves it too
  const CHAT = { kind: 'chat', key: 'chat' };
  const MAX_GROUPS = 3;
  const SIDE = { min: 200, max: 560, start: 300 };
  const PANEL = { min: 120, max: 600, start: 240 };
  const SHARE_MIN = 0.15;
  const clamp = (v, lo, hi, start) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : start);
  const sideWidth = (w) => Math.round(clamp(w, SIDE.min, SIDE.max, SIDE.start));
  const panelHeight = (h) => Math.round(clamp(h, PANEL.min, PANEL.max, PANEL.start));
  const isTab = (t) => !!t && typeof t.key === 'string' && t.kind in KINDS && KINDS[t.kind].every((k) => typeof t[k] === 'string');
  const cleanTab = (t) => Object.fromEntries([...['kind', 'key', ...KINDS[t.kind]].map((k) => [k, t[k]]),
    ...(MAYBE[t.kind] || []).filter((k) => typeof t[k] === 'string').map((k) => [k, t[k]]), ...(t.pinned && t.kind !== 'chat' ? [['pinned', true]] : [])]);  // the chat was saved pinned while it could not be closed

  // ---- the grid ------------------------------------------------------------------------------------------------
  const ids = (node) => (node.group ? [node.group] : node.kids.flatMap(ids));  // left to right, top to bottom
  const even = (n) => Array.from({ length: n }, () => 1 / n);
  function dropFromGrid(node, id) {  // the grid without that group; a branch left with one kid becomes that kid
    if (node.group) return node.group === id ? null : node;
    const kept = node.kids.map((k, i) => [dropFromGrid(k, id), node.sizes[i]]).filter(([k]) => k);
    if (kept.length === 1) return kept[0][0];
    const total = kept.reduce((s, [, x]) => s + x, 0);
    return { dir: node.dir, kids: kept.map(([k]) => k), sizes: kept.map(([, x]) => x / total) };
  }
  function besideInGrid(node, id, fresh, dir, after) {  // a new group beside id: in id's own row (or column) when it runs that way
    if (node.group) return node.group === id ? { dir, kids: after ? [node, fresh] : [fresh, node], sizes: [0.5, 0.5] } : node;
    const at = node.kids.findIndex((k) => k.group === id);
    if (at >= 0 && node.dir === dir) {
      const kids = [...node.kids], sizes = [...node.sizes], half = sizes[at] / 2;
      kids.splice(after ? at + 1 : at, 0, fresh);
      sizes.splice(at, 1, half, half);
      return { ...node, kids, sizes };
    }
    return { ...node, kids: node.kids.map((k) => besideInGrid(k, id, fresh, dir, after)) };
  }
  function gridOf(saved, groupIds) {  // a saved grid that names exactly these groups, else one row of them
    const ok = (n) => (n && typeof n === 'object' && (typeof n.group === 'string' || (['row', 'col'].includes(n.dir) && Array.isArray(n.kids) && n.kids.length > 1
      && Array.isArray(n.sizes) && n.sizes.length === n.kids.length && n.sizes.every((x) => Number.isFinite(x) && x > 0) && n.kids.every(ok))));
    if (ok(saved) && JSON.stringify([...ids(saved)].sort()) === JSON.stringify([...groupIds].sort())) return saved;
    return groupIds.length === 1 ? { group: groupIds[0] } : { dir: 'row', kids: groupIds.map((group) => ({ group })), sizes: even(groupIds.length) };
  }
  // The shares of the branch at path (kid indexes from the top), as a sash drag sets them: none under SHARE_MIN.
  function withSizes(l, path, sizes) {
    const set = (node, rest) => (!rest.length ? { ...node, sizes: sizes.map((x) => Math.max(SHARE_MIN, x)).map((x, _, a) => x / a.reduce((s, y) => s + y, 0)) }
      : { ...node, kids: node.kids.map((k, i) => (i === rest[0] ? set(k, rest.slice(1)) : k)) });
    return { ...l, grid: set(l.grid, path) };
  }

  // ---- a group's tabs --------------------------------------------------------------------------------------------
  const group = (l, id) => l.groups.find((g) => g.id === id);
  const order = (l) => ids(l.grid);
  const groupOf = (l, key) => l.groups.find((g) => g.tabs.some((t) => t.key === key)) || null;
  const putGroup = (l, g) => ({ ...l, groups: l.groups.map((x) => (x.id === g.id ? g : x)) });
  const pinnedFirst = (tabs) => [...tabs.filter((t) => t.pinned), ...tabs.filter((t) => !t.pinned)];
  const shown = (g, key) => ({ ...g, active: key, mru: key ? [key, ...g.mru.filter((k) => k !== key)] : g.mru });
  const freshId = (l) => ['g1', 'g2', 'g3', 'g4'].find((id) => !group(l, id));

  // The saved layout made whole: anything missing takes its starting value. One from before editor groups (tabs,
  // activeTab, split) becomes the chat's group, with the file tabs in a second group when it was side by side.
  function layoutOf(saved, start = {}) {
    const s = { ...start, ...(saved && typeof saved === 'object' ? saved : {}) };
    let groups = Array.isArray(s.groups) ? s.groups : null;
    let grid = s.grid;
    if (!groups) {
      const old = Array.isArray(s.tabs) ? s.tabs : [];
      const beside = !!s.split && old.length > 0;
      groups = beside ? [{ id: 'g1', tabs: [CHAT], active: 'chat' }, { id: 'g2', tabs: old, active: s.activeTab }]
        : [{ id: 'g1', tabs: [CHAT, ...old], active: 'chat' }];
      const r = clamp(s.splitRatio, 0.2, 0.8, 0.5);
      if (beside) grid = { dir: 'row', kids: [{ group: 'g1' }, { group: 'g2' }], sizes: [r, 1 - r] };
    }
    const seen = new Set();
    groups = groups.filter((g) => g && typeof g.id === 'string' && /^g\d$/.test(g.id)).slice(0, MAX_GROUPS).map((g) => {
      const tabs = (Array.isArray(g.tabs) ? g.tabs : []).filter(isTab).filter((t) => {
        const id = SINGLE.has(t.kind) ? t.kind : `${g.id}\n${t.key}`;  // a single kind once in the window; any other once per group
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
      }).map(cleanTab);
      const keys = tabs.map((t) => t.key);
      return { id: g.id, tabs: pinnedFirst(tabs), active: keys.includes(g.active) ? g.active : keys[0] ?? null,
        preview: keys.includes(g.preview) ? g.preview : null, mru: (Array.isArray(g.mru) ? g.mru : []).filter((k) => keys.includes(k)) };
    }).filter((g) => g.tabs.length);
    if (!groups.length) groups = [{ id: 'g1', tabs: [], active: null, preview: null, mru: [] }];
    const groupIds = groups.map((g) => g.id);
    return {
      activity: ACTIVITIES.includes(s.activity) ? s.activity : 'chat',  // an old saved 'steps', 'work' or 'team' opens Chats, which has the steps and the team now
      under: ACTIVITIES.includes(s.under) && s.under !== 'settings' ? s.under : 'chat',
      sideOpen: s.sideOpen === true,
      sideWidth: sideWidth(s.sideWidth),
      panelOpen: s.panelOpen === true,
      panelHeight: panelHeight(s.panelHeight),
      panelTab: typeof s.panelTab === 'string' && /^[\w:.-]{1,64}$/.test(s.panelTab) ? s.panelTab : 'problems',
      groups,
      grid: gridOf(grid, groupIds),
      focus: groupIds.includes(s.focus) ? s.focus : groupIds[0],
    };
  }

  // A click on an activity icon, as in VS Code: the picked one again folds the side bar; any other opens it there.
  const pick = (l, activity) => (l.sideOpen && l.activity === activity ? { ...l, sideOpen: false } : { ...l, activity, sideOpen: true });
  // Settings' side bar covers the part picked before it; off gives that part back, and off on another part changes nothing.
  const settingsSide = (l, on) => (on === (l.activity === 'settings') ? l : on ? { ...l, activity: 'settings', under: l.activity } : { ...l, activity: l.under });

  // A tab shown in its group, and that group given the keys.
  function activate(l, id, key) {
    const g = group(l, id);
    if (!g || !g.tabs.some((t) => t.key === key)) return l;
    return { ...putGroup(l, shown(g, key)), focus: id };
  }

  // A tab opened, as VS Code opens an editor: in the focused group (or the one named), shown there. One already open in
  // that group is shown; a chat, settings or results tab open in another group is shown where it is. preview:
  // the group's one preview tab, which the next preview replaces in its place; opened again without preview it stays.
  function open(l, tab, { group: id = l.focus, preview = false } = {}) {
    if (!isTab(tab)) return l;
    const there = SINGLE.has(tab.kind) ? l.groups.find((g) => g.tabs.some((t) => t.kind === tab.kind)) : null;
    if (there) return activate(l, there.id, there.tabs.find((t) => t.kind === tab.kind).key);
    const g = group(l, id) || group(l, l.focus);
    if (g.tabs.some((t) => t.key === tab.key)) {
      const kept = !preview && g.preview === tab.key ? { ...g, preview: null } : g;
      return { ...putGroup(l, shown(kept, tab.key)), focus: g.id };
    }
    const t = cleanTab(tab);
    let tabs = [...g.tabs, t], mru = g.mru;
    if (preview && g.preview) {  // the preview tab's place, not a new one
      tabs = g.tabs.map((x) => (x.key === g.preview ? t : x));
      mru = mru.filter((k) => k !== g.preview);
    }
    return { ...putGroup(l, shown({ ...g, tabs: pinnedFirst(tabs), mru, preview: preview ? t.key : g.preview }, t.key)), focus: g.id };
  }
  const keepOpen = (l, id, key) => { const g = group(l, id); return g && g.preview === key ? putGroup(l, { ...g, preview: null }) : l; };

  // Tabs taken out of one group: the tab shown before takes over, else the right neighbour, else the left one.
  // A group left empty goes, unless it is the last one.
  function take(l, id, keys) {
    const g = group(l, id), gone = new Set(keys);
    if (!g || !g.tabs.some((t) => gone.has(t.key))) return l;
    const tabs = g.tabs.filter((t) => !gone.has(t.key));
    let active = g.active;
    if (gone.has(g.active)) {
      const at = g.tabs.findIndex((t) => t.key === g.active);
      active = g.mru.find((k) => tabs.some((t) => t.key === k))
        ?? (g.tabs.slice(at + 1).find((t) => !gone.has(t.key)) || g.tabs.slice(0, at).reverse().find((t) => !gone.has(t.key)))?.key ?? null;
    }
    const next = { ...g, tabs, active, preview: gone.has(g.preview) ? null : g.preview, mru: g.mru.filter((k) => !gone.has(k)) };
    if (tabs.length || l.groups.length === 1) return putGroup(l, next);
    const left = order(l).filter((x) => x !== id), was = order(l).indexOf(id);
    return { ...l, groups: l.groups.filter((x) => x.id !== id), grid: dropFromGrid(l.grid, id), focus: l.focus === id ? left[Math.max(0, was - 1)] : l.focus };
  }
  const close = (l, id, key) => take(l, id, [key]);
  // Close Others, Close to the Right, Close Saved, Close All: pinned tabs stay, as VS Code's excludeSticky.
  // isDirty(key): a tab with edits not saved; Close Saved keeps those.
  function closeMany(l, id, which, key, isDirty = () => false) {
    const g = group(l, id);
    if (!g) return l;
    const at = g.tabs.findIndex((t) => t.key === key);
    const keep = { others: (t) => t.key === key, right: (t, i) => i <= at, saved: (t) => isDirty(t.key), all: () => false }[which];
    return take(l, id, g.tabs.filter((t, i) => !t.pinned && !keep(t, i)).map((t) => t.key));
  }

  // Pin or unpin: pinned tabs sit at the strip's left in the order they were pinned. The chat is never pinned.
  function pin(l, id, key, on) {
    const g = group(l, id), t = g?.tabs.find((x) => x.key === key);
    if (!t || key === 'chat') return l;
    const rest = g.tabs.filter((x) => x.key !== key), moved = on ? { ...t, pinned: true } : (({ pinned, ...x }) => x)(t);
    return putGroup(l, { ...g, tabs: [...rest.filter((x) => x.pinned), moved, ...rest.filter((x) => !x.pinned)], preview: on && g.preview === key ? null : g.preview });
  }

  // A tab dragged: within its strip it moves to index; onto another group it moves there and shows (a copy with
  // copy: true, which a single kind never makes). A pinned tab stays among the pinned ones, an unpinned one after them.
  function move(l, key, from, to, index = Infinity, { copy = false } = {}) {
    const a = group(l, from), b = group(l, to), t = a?.tabs.find((x) => x.key === key);
    if (!t || !b) return l;
    const place = (tabs) => {
      const pinned = tabs.filter((x) => x.pinned).length, lo = t.pinned ? 0 : pinned, hi = t.pinned ? pinned : tabs.length;
      const at = Math.max(lo, Math.min(hi, index));
      return [...tabs.slice(0, at), t, ...tabs.slice(at)];
    };
    if (from === to) return putGroup(l, { ...a, tabs: place(a.tabs.filter((x) => x.key !== key)) });
    const copying = copy && !MOVES(t.kind);
    if (b.tabs.some((x) => x.key === key)) return activate(copying ? l : take(l, from, [key]), to, key);
    const next = putGroup(l, shown({ ...b, tabs: place(b.tabs) }, key));
    return { ...(copying ? next : take(next, from, [key])), focus: to };
  }

  // Split Right / Split Down / a drop on a group's edge: a new group on that side of group id, showing the tab (a copy,
  // or the tab itself when moved or of a single kind). Refused, the layout unchanged, when there are MAX_GROUPS already
  // or when a group's only tab would move beside itself. beside: the group the new one sits next to, when a tab is
  // dropped on another group's edge; a tab that leaves its group empty then frees that group's place in the count.
  function split(l, id, key, side = 'right', { moveIt = false, beside = id } = {}) {
    const g = group(l, id), t = g?.tabs.find((x) => x.key === key);
    if (!t || !group(l, beside)) return l;
    const moving = moveIt || MOVES(t.kind), empties = moving && g.tabs.length === 1;
    if ((empties && beside === id) || l.groups.length - (empties ? 1 : 0) >= MAX_GROUPS) return l;
    const fresh = freshId(l), dir = side === 'right' || side === 'left' ? 'row' : 'col', after = side === 'right' || side === 'down';
    const next = { ...l, groups: [...l.groups, { id: fresh, tabs: [], active: null, preview: null, mru: [] }], grid: besideInGrid(l.grid, beside, { group: fresh }, dir, after) };
    return move(next, key, id, fresh, 0, { copy: !moving });
  }

  // Ctrl+1/2/3: the nth group on screen (left to right, top to bottom), or null when there is none.
  const nth = (l, n) => order(l)[n - 1] || null;
  // Ctrl+Tab / Ctrl+Shift+Tab: the key of the next tab in the focused group by how recently it was shown.
  function recent(l, back = false) {
    const g = group(l, l.focus), keys = [...g.mru, ...g.tabs.map((t) => t.key).filter((k) => !g.mru.includes(k))];
    if (keys.length < 2) return g.active;
    const at = Math.max(0, keys.indexOf(g.active));
    return keys[(at + (back ? -1 : 1) + keys.length) % keys.length];
  }

  // Where a line of the file before the change sits in the file after it, from Monaco's line changes, for a comment on
  // the before side shown in one column: a changed or removed line goes just after the place it was taken from.
  function toModified(n, changes) {
    let delta = 0;
    for (const c of changes || []) {
      const oS = c.originalStartLineNumber, oE = c.originalEndLineNumber, mS = c.modifiedStartLineNumber, mE = c.modifiedEndLineNumber;
      if (oE && n >= oS && n <= oE) return mE ? mE : mS;  // in the block taken out: under what replaced it, or where it was
      if ((oE || oS) < n) delta += (mE ? mE - mS + 1 : 0) - (oE ? oE - oS + 1 : 0);  // a block wholly above the line
    }
    return n + delta;
  }
  // The file after the change with one of Monaco's line changes put back as it was before (VS Code's Revert Change).
  function revertChange(before, after, c) {
    const old = c.originalEndLineNumber ? before.split('\n').slice(c.originalStartLineNumber - 1, c.originalEndLineNumber) : [], rows = after.split('\n');
    if (c.modifiedEndLineNumber) rows.splice(c.modifiedStartLineNumber - 1, c.modifiedEndLineNumber - c.modifiedStartLineNumber + 1, ...old);
    else rows.splice(c.modifiedStartLineNumber, 0, ...old);  // lines taken out: they go back after the line they followed
    return rows.join('\n');
  }

  const api = { ACTIVITIES, KINDS, SINGLE, MOVES, MAX_GROUPS, SIDE, PANEL, layoutOf, pick, settingsSide, sideWidth, panelHeight, group, groupOf, order, nth,
    open, activate, keepOpen, close, closeMany, pin, move, split, recent, withSizes, toModified, revertChange };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Layout = api;
})(typeof window !== 'undefined' ? window : globalThis);
