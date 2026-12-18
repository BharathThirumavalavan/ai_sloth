(function (root) {
  const ACTIVITIES = ['chat', 'code', 'search', 'scm', 'notes', 'rules', 'skills', 'settings'];
  const KINDS = { chat: [], settings: [], results: [], rules: [], file: ['path'], doc: ['href'], diff: ['repo', 'path', 'letter'], note: ['id'], 'note-edit': ['id'], skill: ['full'], taskdoc: ['slug'], session: ['role'], shell: ['name'],
    sessions: [], newtask: [], issue: ['issue'], issues: [], comments: [], noteitem: ['note', 'id'], image: ['url', 'name'], dictionary: [], stack: ['items'], board: [] };
  const MAYBE = { diff: ['stage', 'commit', 'old'], settings: ['page'] };
  const SINGLE = new Set(['chat', 'settings', 'results', 'rules', 'comments', 'dictionary', 'board']);
  const DICTIONARY = { kind: 'dictionary', key: 'dictionary' };
  const wordTab = (t) => (t?.kind === 'noteitem' && t.note === 'words' ? DICTIONARY : t);
  const MOVES = (kind) => SINGLE.has(kind) || kind === 'shell';
  const CHAT = { kind: 'chat', key: 'chat' };
  const MAX_GROUPS = 3;
  const SIDE = { min: 200, max: 560, start: 300 };
  const PANEL = { min: 120, max: 4000, start: 240 };
  const SHARE_MIN = 0.15;
  const clamp = (v, lo, hi, start) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : start);
  const sideWidth = (w) => Math.round(clamp(w, SIDE.min, SIDE.max, SIDE.start));
  const panelHeight = (h) => Math.round(clamp(h, PANEL.min, PANEL.max, PANEL.start));
  const isTab = (t) => !!t && typeof t.key === 'string' && t.kind in KINDS && KINDS[t.kind].every((k) => typeof t[k] === 'string');
  const cleanTab = (t) => Object.fromEntries([...['kind', 'key', ...KINDS[t.kind]].map((k) => [k, t[k]]),
    ...(MAYBE[t.kind] || []).filter((k) => typeof t[k] === 'string').map((k) => [k, t[k]]), ...(t.pinned && t.kind !== 'chat' ? [['pinned', true]] : [])]);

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
      const tabs = (Array.isArray(g.tabs) ? g.tabs : []).map(wordTab).filter(isTab).filter((t) => {
        const id = SINGLE.has(t.kind) ? t.kind : `${g.id}\n${t.key}`;
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
      }).map(cleanTab);
      const keys = tabs.map((t) => t.key);
      const active = /^noteitem:words:/.test(g.active) ? DICTIONARY.key : g.active;
      return { id: g.id, tabs: pinnedFirst(tabs), active: keys.includes(active) ? active : keys[0] ?? null,
        preview: keys.includes(g.preview) ? g.preview : null, mru: (Array.isArray(g.mru) ? g.mru : []).filter((k) => keys.includes(k)) };
    }).filter((g) => g.tabs.length);
    if (!groups.length) groups = [{ id: 'g1', tabs: [], active: null, preview: null, mru: [] }];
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
      grid: gridOf(grid, groupIds),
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

  function open(l, tab, { group: id = l.focus, preview = false } = {}) {
    if (!isTab(tab)) return l;
    const there = SINGLE.has(tab.kind) ? l.groups.find((g) => g.tabs.some((t) => t.kind === tab.kind)) : null;
    if (there) return activate(l, there.id, there.tabs.find((t) => t.kind === tab.kind).key);
    const g = group(l, id) || group(l, l.focus);
    if (g.tabs.some((t) => t.key === tab.key)) {
      const kept = !preview && g.preview === tab.key ? { ...g, preview: null } : g;
      return framed(l, { ...putGroup(l, shown(kept, tab.key)), focus: g.id }, g.id, tab.key);
    }
    const t = cleanTab(tab);
    let tabs = [...g.tabs, t], mru = g.mru, was = l;
    if (preview && g.preview) {
      const inPlace = (k) => (k === g.preview ? t.key : k);
      tabs = g.tabs.map((x) => (x.key === g.preview ? t : x));
      mru = mru.filter((k) => k !== g.preview);
      was = { ...l, pair: l.pair && { ...l.pair, [g.id]: inPlace(l.pair[g.id]) }, groups: l.groups.map((x) => (x.id === g.id ? { ...x, active: inPlace(x.active) } : x)) };
    }
    return framed(was, { ...putGroup(l, shown({ ...g, tabs: pinnedFirst(tabs), mru, preview: preview ? t.key : g.preview }, t.key)), focus: g.id }, g.id, t.key);
  }
  function renamed(l, from, to) {
    const k = (key) => (key === `file:${from}` || key?.startsWith(`file:${from}/`) ? `file:${to}${key.slice(5 + from.length)}` : key);
    return { ...l, pair: l.pair && Object.fromEntries(Object.entries(l.pair).map(([id, x]) => [id, k(x)])), groups: l.groups.map((g) => ({ ...g, active: k(g.active), preview: k(g.preview), mru: g.mru.map(k),
      tabs: g.tabs.map((t) => (k(t.key) === t.key ? t : { ...t, key: k(t.key), path: k(t.key).slice(5) })) })) };
  }
  const keepOpen = (l, id, key) => { const g = group(l, id); return g && g.preview === key ? putGroup(l, { ...g, preview: null }) : l; };
  const canBeTemporary = (t) => !!t && !t.pinned && t.kind !== 'chat' && t.kind !== 'shell';
  const makeTemporary = (l, id, key) => { const g = group(l, id); return canBeTemporary(g?.tabs.find((t) => t.key === key)) ? putGroup(l, { ...g, preview: key }) : l; };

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
    const rest = g.tabs.filter((x) => x.key !== key), moved = on ? { ...t, pinned: true } : (({ pinned, ...x }) => x)(t);
    return putGroup(l, { ...g, tabs: [...rest.filter((x) => x.pinned), moved, ...rest.filter((x) => !x.pinned)], preview: on && g.preview === key ? null : g.preview });
  }

  function move(l, key, from, to, index = Infinity, { copy = false, quiet = false } = {}) {
    const a = group(l, from), b = group(l, to), t = a?.tabs.find((x) => x.key === key);
    if (!t || !b) return l;
    const place = (tabs) => {
      const pinned = tabs.filter((x) => x.pinned).length, lo = t.pinned ? 0 : pinned, hi = t.pinned ? pinned : tabs.length;
      const at = Math.max(lo, Math.min(hi, index));
      return [...tabs.slice(0, at), t, ...tabs.slice(at)];
    };
    if (from === to) return putGroup(l, { ...a, tabs: place(a.tabs.filter((x) => x.key !== key)) });
    const copying = copy && !MOVES(t.kind);
    if (b.tabs.some((x) => x.key === key)) return quiet ? take(l, from, [key]) : activate(copying ? l : take(l, from, [key]), to, key);
    const into = { ...b, tabs: place(b.tabs), preview: a.preview === key ? key : b.preview };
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
    const next = { ...l, groups: [...l.groups, { id: fresh, tabs: [], active: null, preview: null, mru: [] }], grid: besideInGrid(l.grid, beside, { group: fresh }, dir, after) };
    return move(next, key, id, fresh, 0, { copy: !moving });
  }
  function openBeside(was, tab, { background = false, preview = false } = {}) {
    if (background && groupOf(was, tab.key)) return was;
    const chat = groupOf(was, 'chat'), other = was.groups.find((g) => g.id !== chat?.id), temporary = preview && !background;
    let next;
    if (other || !chat) next = open(was, tab, { ...(other && { group: other.id }), preview: temporary });
    else {
      const two = split(open(was, tab, { group: chat.id }), chat.id, tab.key, 'right', { moveIt: true });
      const fresh = temporary && !chat.tabs.some((t) => t.key === tab.key);
      next = { ...activate(fresh ? makeTemporary(two, two.focus, tab.key) : two, chat.id, chat.active), focus: two.focus };
    }
    return background ? { ...(other ? activate(next, other.id, other.active) : next), focus: was.focus } : next;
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
    open, activate, keepOpen, canBeTemporary, makeTemporary, renamed, close, closeGroup, closeMany, pin, move, ungroup, split, openBeside, pairOf, tidy, recent, withSizes, toModified, revertChange };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Layout = api;
})(typeof window !== 'undefined' ? window : globalThis);
