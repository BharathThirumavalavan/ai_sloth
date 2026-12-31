(function (root) {
  const ACTIVITIES = ['chat', 'code', 'search', 'scm', 'notes', 'rules', 'skills', 'settings'];
  const KINDS = { chat: [], settings: [], results: [], rules: [], file: ['path'], doc: ['href'], diff: ['repo', 'path', 'letter'], note: ['id'], 'note-edit': ['id'], 'note-new': ['id'], skill: ['full'], taskdoc: ['slug'], session: ['role'], shell: ['name'],
    sessions: [], newtask: [], issue: ['issue'], issues: [], comments: [], noteitem: ['note', 'id'], image: ['url', 'name'], dictionary: [], stack: ['items'], board: [] };
  const MAYBE = { diff: ['stage', 'commit', 'parent', 'old'], settings: ['page'] };
  const SINGLE = new Set(['chat', 'settings', 'results', 'rules', 'comments', 'dictionary', 'board', 'note-new']);
  const DICTIONARY = { kind: 'dictionary', key: 'dictionary' };
  const wordTab = (t) => (t?.kind === 'noteitem' && t.note === 'words' ? DICTIONARY : t);
  const MOVES = (kind) => SINGLE.has(kind) || kind === 'shell';
  const MAX_GROUPS = 3;
  const SIDE = { min: 200, max: 560, start: 300 };
  const PANEL = { min: 120, max: 4000, start: 240 };
  const SHARE_MIN = 0.15;
  const clamp = (v, lo, hi, start) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : start);
  const sideWidth = (w) => Math.round(clamp(w, SIDE.min, SIDE.max, SIDE.start));
  const panelHeight = (h) => Math.round(clamp(h, PANEL.min, PANEL.max, PANEL.start));
  const isTab = (t) => !!t && typeof t.key === 'string' && t.kind in KINDS && KINDS[t.kind].every((k) => typeof t[k] === 'string');
  const canBeTemporary = (t) => !!t && !t.pinned && t.kind !== 'chat' && t.kind !== 'shell';
  const cleanTab = (t) => Object.fromEntries([...['kind', 'key', ...KINDS[t.kind]].map((k) => [k, t[k]]),
    ...(MAYBE[t.kind] || []).filter((k) => typeof t[k] === 'string').map((k) => [k, t[k]]), ...(t.pinned && t.kind !== 'chat' ? [['pinned', true]] : []),
    ...(t.temporary && canBeTemporary(t) ? [['temporary', true]] : [])]);

  const ids = (node) => (node.group ? [node.group] : node.kids.flatMap(ids));
  const even = (n) => Array.from({ length: n }, () => 1 / n);
  function dropFromGrid(node, id) {
    if (node.group) return node.group === id ? null : node;
    const kept = node.kids.map((k, i) => [dropFromGrid(k, id), node.sizes[i]]).filter(([k]) => k);
    if (kept.length === 1) return kept[0][0];
    const total = kept.reduce((s, [, x]) => s + x, 0);
    return { dir: node.dir, kids: kept.map(([k]) => k), sizes: kept.map(([, x]) => x / total) };
  }
  function besideInGrid(node, id, fresh, dir, after) {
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
  function gridOf(saved, groupIds) {
    const ok = (n) => (n && typeof n === 'object' && (typeof n.group === 'string' || (['row', 'col'].includes(n.dir) && Array.isArray(n.kids) && n.kids.length > 1
      && Array.isArray(n.sizes) && n.sizes.length === n.kids.length && n.sizes.every((x) => Number.isFinite(x) && x > 0) && n.kids.every(ok))));
    if (ok(saved) && JSON.stringify([...ids(saved)].sort()) === JSON.stringify([...groupIds].sort())) return saved;
    return groupIds.length === 1 ? { group: groupIds[0] } : { dir: 'row', kids: groupIds.map((group) => ({ group })), sizes: even(groupIds.length) };
  }
  function withSizes(l, path, sizes) {
    const set = (node, rest) => (!rest.length ? { ...node, sizes: sizes.map((x) => Math.max(SHARE_MIN, x)).map((x, _, a) => x / a.reduce((s, y) => s + y, 0)) }
      : { ...node, kids: node.kids.map((k, i) => (i === rest[0] ? set(k, rest.slice(1)) : k)) });
    return { ...l, grid: set(l.grid, path) };
  }

  const group = (l, id) => l.groups.find((g) => g.id === id);
  const order = (l) => ids(l.grid);
  const groupOf = (l, key) => l.groups.find((g) => g.tabs.some((t) => t.key === key)) || null;
  const putGroup = (l, g) => ({ ...l, groups: l.groups.map((x) => (x.id === g.id ? g : x)) });
  const pinnedFirst = (tabs) => [...tabs.filter((t) => t.pinned), ...tabs.filter((t) => !t.pinned)];
  const shown = (g, key) => ({ ...g, active: key, mru: key ? [key, ...g.mru.filter((k) => k !== key)] : g.mru });
  const freshId = (l) => ['g1', 'g2', 'g3', 'g4'].find((id) => !group(l, id));

  function layoutOf(saved, start = {}) {
    const s = { ...start, ...(saved && typeof saved === 'object' ? saved : {}) };
    let groups = Array.isArray(s.groups) ? s.groups : [{ id: 'g1', tabs: Array.isArray(s.tabs) ? s.tabs : [], active: s.activeTab }];
    const seen = new Set();
    groups = groups.filter((g) => g && typeof g.id === 'string' && /^g\d$/.test(g.id)).slice(0, MAX_GROUPS).map((g) => {
      const tabs = (Array.isArray(g.tabs) ? g.tabs : []).map(wordTab).filter(isTab).filter((t) => {
        const id = SINGLE.has(t.kind) ? t.kind : `${g.id}\n${t.key}`;
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
      }).map(cleanTab);
      const keys = tabs.map((t) => t.key);
      const active = /^noteitem:words:/.test(g.active) ? DICTIONARY.key : g.active;
      return { id: g.id, tabs: pinnedFirst(tabs), active: keys.includes(active) ? active : keys[0] ?? null,
        mru: (Array.isArray(g.mru) ? g.mru : []).filter((k) => keys.includes(k)) };
    }).filter((g) => g.tabs.length);
    if (!groups.length) groups = [{ id: 'g1', tabs: [], active: null, mru: [] }];
    const groupIds = groups.map((g) => g.id), zoom = groupIds.includes(s.zoom) ? s.zoom : null;
    const pair = zoom && s.pair && typeof s.pair === 'object' ? Object.fromEntries(Object.entries(s.pair).filter(([id, k]) => groups.find((g) => g.id === id)?.tabs.some((t) => t.key === k))) : null;
    return tidy({
      activity: ACTIVITIES.includes(s.activity) ? s.activity : 'chat',
      under: ACTIVITIES.includes(s.under) && s.under !== 'settings' ? s.under : 'chat',
      sideOpen: s.sideOpen === true,
      sideWidth: sideWidth(s.sideWidth),
      panelOpen: s.panelOpen === true,
      panelMax: s.panelMax === true,
      panelHeight: panelHeight(s.panelHeight),
      panelTab: typeof s.panelTab === 'string' && /^[\w:.-]{1,64}$/.test(s.panelTab) ? s.panelTab : 'problems',
      groups,
      grid: gridOf(s.grid, groupIds),
      focus: groupIds.includes(s.focus) ? s.focus : groupIds[0],
      zoom,
      pair,
    });
  }

  const actives = (l) => Object.fromEntries(l.groups.map((g) => [g.id, g.active]));
  const pairOf = (l) => (l.zoom ? l.pair : actives(l));
  function unzoom(l, id = l.focus) {
    const back = (g) => (g.tabs.some((t) => t.key === l.pair?.[g.id]) ? shown(g, l.pair[g.id]) : g);
    return { ...l, groups: l.groups.map(back), zoom: null, pair: null, focus: id };
  }
  function tidy(l) {
    if (l.groups.length < 2 || !group(l, l.zoom)) return l.zoom || l.pair ? { ...l, zoom: null, pair: null } : l;
    return l.focus === l.zoom ? l : unzoom(l, l.focus);
  }
  function framed(was, next, id, key) {
    if (next.groups.length < 2) return next;
    const pair = pairOf(was);
    if (pair[id] === key) return was.zoom ? unzoom({ ...next, pair }, id) : next;
    return { ...next, zoom: id, pair };
  }

  const pick = (l, activity) => (l.sideOpen && l.activity === activity ? { ...l, sideOpen: false } : { ...l, activity, sideOpen: true });
  const settingsSide = (l, on) => (on === (l.activity === 'settings') ? l : on ? { ...l, activity: 'settings', under: l.activity } : { ...l, activity: l.under });

  function activate(l, id, key) {
    const g = group(l, id);
    if (!g || !g.tabs.some((t) => t.key === key)) return l;
    return framed(l, { ...putGroup(l, shown(g, key)), focus: id }, id, key);
  }

  function open(l, tab, { group: id = l.focus } = {}) {
    if (!isTab(tab)) return l;
    const there = SINGLE.has(tab.kind) ? l.groups.find((g) => g.tabs.some((t) => t.kind === tab.kind)) : null;
    if (there) return activate(l, there.id, there.tabs.find((t) => t.kind === tab.kind).key);
    const g = group(l, id) || group(l, l.focus);
    const tabs = g.tabs.some((t) => t.key === tab.key) ? g.tabs : pinnedFirst([...g.tabs, cleanTab(tab)]);
    return framed(l, { ...putGroup(l, shown({ ...g, tabs }, tab.key)), focus: g.id }, g.id, tab.key);
  }
  function renamed(l, from, to) {
    const k = (key) => (key === `file:${from}` || key?.startsWith(`file:${from}/`) ? `file:${to}${key.slice(5 + from.length)}` : key);
    return { ...l, pair: l.pair && Object.fromEntries(Object.entries(l.pair).map(([id, x]) => [id, k(x)])), groups: l.groups.map((g) => ({ ...g, active: k(g.active), mru: g.mru.map(k),
      tabs: g.tabs.map((t) => (k(t.key) === t.key ? t : { ...t, key: k(t.key), path: k(t.key).slice(5) })) })) };
  }
  function markTemporary(l, id, key, on) {
    const g = group(l, id), t = g?.tabs.find((x) => x.key === key);
    if (!t || !!t.temporary === on || (on && !canBeTemporary(t))) return l;
    return putGroup(l, { ...g, tabs: g.tabs.map((x) => (x === t ? cleanTab({ ...x, temporary: on }) : x)) });
  }
  const keepOpen = (l, id, key) => markTemporary(l, id, key, false);
  const makeTemporary = (l, id, key) => markTemporary(l, id, key, true);

  const activeOf = (g) => g.tabs.find((t) => t.key === g.active);
  function replaceShown(l, g, t) {
    const tabs = g.tabs.map((x) => (x.key === g.active ? t : x));
    return { ...putGroup(l, shown({ ...g, tabs, mru: g.mru.filter((k) => k !== g.active) }, t.key)), focus: g.id };
  }
  function addTab(l, id, t, show = true) {
    const g = group(l, id), next = { ...g, tabs: pinnedFirst([...g.tabs, t]) };
    return show ? { ...putGroup(l, shown(next, t.key)), focus: id } : putGroup(l, g.active ? next : shown(next, t.key));
  }
  function newPane(was, t) {
    const l = was.zoom ? unzoom(was) : was, id = freshId(l), alone = l.groups.length === 1, beside = alone ? l.focus : order(l).at(-1);
    return { ...l, groups: [...l.groups, { id, tabs: [t], active: t.key, mru: [t.key] }], grid: besideInGrid(l.grid, beside, { group: id }, alone ? 'row' : 'col', true), focus: id };
  }
  function place(l, tab, { from = 'link', ctrl = false } = {}) {
    if (!isTab(tab)) return l;
    const there = groupOf(l, tab.key);
    if (there) return ctrl ? l : activate(l, there.id, tab.key);
    const t = cleanTab({ ...tab, temporary: !ctrl }), here = group(l, l.focus);
    if (ctrl) return addTab(l, here.id, t, false);
    if (from === 'side' || !here.tabs.length) return activeOf(here)?.temporary ? replaceShown(l, here, t) : addTab(l, here.id, t);
    const others = (l.zoom ? [l.zoom] : order(l)).filter((id) => id !== here.id), temporary = others.filter((id) => activeOf(group(l, id))?.temporary).at(-1);
    if (temporary) return replaceShown(l, group(l, temporary), t);
    if (l.groups.length < MAX_GROUPS) return newPane(l, t);
    const last = order(l).filter((id) => id !== here.id).at(-1);
    return addTab(l.zoom ? unzoom(l, last) : l, last, t);
  }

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
    const next = { ...g, tabs, active, mru: g.mru.filter((k) => !gone.has(k)) };
    if (tabs.length || l.groups.length === 1) return putGroup(l, next);
    const left = order(l).filter((x) => x !== id), was = order(l).indexOf(id);
    return { ...l, groups: l.groups.filter((x) => x.id !== id), grid: dropFromGrid(l.grid, id), focus: l.focus === id ? left[Math.max(0, was - 1)] : l.focus };
  }
  function placeBeside(l, tab) {
    const here = group(l, l.focus), covered = here.active !== tab.key && here.tabs.some((t) => t.key === tab.key);
    return place(covered ? take(l, here.id, [tab.key]) : l, tab);
  }
  const close = (l, id, key) => take(l, id, [key]);
  const withoutKinds = (l, kinds) => l.groups.reduce((acc, g) => take(acc, g.id, g.tabs.filter((t) => kinds.includes(t.kind)).map((t) => t.key)), l);
  const closeGroup = (l, id) => take(l, id, group(l, id)?.tabs.map((t) => t.key) || []);
  function closeMany(l, id, which, key, isDirty = () => false) {
    const g = group(l, id);
    if (!g) return l;
    const at = g.tabs.findIndex((t) => t.key === key);
    const keep = { others: (t) => t.key === key, right: (t, i) => i <= at, saved: (t) => isDirty(t.key), all: () => false }[which];
    return take(l, id, g.tabs.filter((t, i) => !t.pinned && !keep(t, i)).map((t) => t.key));
  }

  function pin(l, id, key, on) {
    const g = group(l, id), t = g?.tabs.find((x) => x.key === key);
    if (!t || key === 'chat') return l;
    const rest = g.tabs.filter((x) => x.key !== key), moved = cleanTab({ ...t, pinned: on });
    return putGroup(l, { ...g, tabs: [...rest.filter((x) => x.pinned), moved, ...rest.filter((x) => !x.pinned)] });
  }

  function move(l, key, from, to, index = Infinity, { copy = false, quiet = false } = {}) {
    const a = group(l, from), b = group(l, to), t = a?.tabs.find((x) => x.key === key);
    if (!t || !b) return l;
    const insert = (tabs) => {
      const pinned = tabs.filter((x) => x.pinned).length, lo = t.pinned ? 0 : pinned, hi = t.pinned ? pinned : tabs.length;
      const at = Math.max(lo, Math.min(hi, index));
      return [...tabs.slice(0, at), t, ...tabs.slice(at)];
    };
    if (from === to) return putGroup(l, { ...a, tabs: insert(a.tabs.filter((x) => x.key !== key)) });
    const copying = copy && !MOVES(t.kind);
    if (b.tabs.some((x) => x.key === key)) return quiet ? take(l, from, [key]) : activate(copying ? l : take(l, from, [key]), to, key);
    const into = { ...b, tabs: insert(b.tabs) };
    if (quiet) return take(putGroup(l, into), from, [key]);
    const next = putGroup(l, shown(into, key));
    return { ...(copying ? next : take(next, from, [key])), focus: to };
  }
  function ungroup(l, id) {
    const g = group(l, id), to = order(l).find((x) => x !== id);
    if (!g || !to) return l;
    return g.tabs.reduce((acc, t) => move(acc, t.key, id, to, Infinity, { quiet: true }), l.zoom ? unzoom(l, to) : { ...l, focus: to });
  }

  function split(was, id, key, side = 'right', { moveIt = false, beside = id } = {}) {
    const l = was.zoom ? unzoom(was, id) : was, g = group(l, id), t = g?.tabs.find((x) => x.key === key);
    if (!t || !group(l, beside)) return was;
    const moving = moveIt || MOVES(t.kind), empties = moving && g.tabs.length === 1;
    if ((empties && beside === id) || l.groups.length - (empties ? 1 : 0) >= MAX_GROUPS) return was;
    const fresh = freshId(l), dir = side === 'right' || side === 'left' ? 'row' : 'col', after = side === 'right' || side === 'down';
    const next = { ...l, groups: [...l.groups, { id: fresh, tabs: [], active: null, mru: [] }], grid: besideInGrid(l.grid, beside, { group: fresh }, dir, after) };
    return move(next, key, id, fresh, 0, { copy: !moving });
  }

  const nth = (l, n) => order(l)[n - 1] || null;
  function recent(l, back = false) {
    const g = group(l, l.focus), keys = [...g.mru, ...g.tabs.map((t) => t.key).filter((k) => !g.mru.includes(k))];
    if (keys.length < 2) return g.active;
    const at = Math.max(0, keys.indexOf(g.active));
    return keys[(at + (back ? -1 : 1) + keys.length) % keys.length];
  }

  function toModified(n, changes) {
    let delta = 0;
    for (const c of changes || []) {
      const oS = c.originalStartLineNumber, oE = c.originalEndLineNumber, mS = c.modifiedStartLineNumber, mE = c.modifiedEndLineNumber;
      if (oE && n >= oS && n <= oE) return mE ? mE : mS;
      if ((oE || oS) < n) delta += (mE ? mE - mS + 1 : 0) - (oE ? oE - oS + 1 : 0);
    }
    return n + delta;
  }
  function revertChange(before, after, c) {
    const old = c.originalEndLineNumber ? before.split('\n').slice(c.originalStartLineNumber - 1, c.originalEndLineNumber) : [], rows = after.split('\n');
    if (c.modifiedEndLineNumber) rows.splice(c.modifiedStartLineNumber - 1, c.modifiedEndLineNumber - c.modifiedStartLineNumber + 1, ...old);
    else rows.splice(c.modifiedStartLineNumber, 0, ...old);
    return rows.join('\n');
  }

  const api = { ACTIVITIES, KINDS, SINGLE, MOVES, MAX_GROUPS, SIDE, PANEL, layoutOf, pick, settingsSide, sideWidth, panelHeight, group, groupOf, order, nth,
    open, place, placeBeside, activate, keepOpen, canBeTemporary, makeTemporary, renamed, close, withoutKinds, closeGroup, closeMany, pin, move, ungroup, split, pairOf, tidy, recent, withSizes, toModified, revertChange };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Layout = api;
})(typeof window !== 'undefined' ? window : globalThis);
