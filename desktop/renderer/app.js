'use strict';
const api = window.sloth;
const { markdown, inline, ansi, markColour, onLight, hm } = window.MD;
const $ = (s) => document.querySelector(s);
const moveInto = (host, el, before = null) => (el.isConnected && host.isConnected && host.moveBefore ? host.moveBefore(el, before) : host.insertBefore(el, before));
const msg = $('#msg');

const warnIcon = () => M3.icon('warning', { size: 16 });
const CARD_STATES = { waiting: ['pending', 'waiting for you'], approved: ['check_circle', 'Approved'], used: ['check_circle', 'Approved and done'], change: ['edit', 'Change asked'],
  rejected: ['cancel', 'Rejected'], replaced: ['history', 'Replaced'], invalid: ['error', 'Not a valid card'] };
const SETTLE_MS = 700;
const KEYS = [
  ['ctrl+shift+p', 'Show all commands', 'commands', () => Palette.open('>')],
  ['ctrl+p', 'Go to file', 'quickOpen', () => Palette.open('')],
  ['ctrl+`', 'Toggle the terminal', 'terminal', () => toggleTerminal()],
  ['ctrl+j', 'Toggle the panel', 'panel', () => Panel.toggle()],
  ['ctrl+b', 'Toggle the side bar', 'sideBar', () => toggleSide()],
  ['ctrl+alt+b', 'Toggle the Progress pane', 'progressPane', () => togglePane()],
  ['ctrl+alt+i', 'Show Chat', 'chat', () => showChat()],
  ['ctrl+shift+e', 'Show Explorer', 'explorer', () => showSidePart('code')],
  ['ctrl+shift+f', 'Search in files', 'search', () => focusSearch()],
  ['ctrl+shift+g', 'Show Source Control', 'scm', () => showSidePart('scm')],
  ['ctrl+a', 'Select all of the page', 'selectAll', () => selectPage()],
  ['ctrl+f', 'Find in the page', 'find', () => { const box = (VIEWS[S.view]?.find || Docs.pageFind)(); return box ? box.focus() : false; }],
  ['ctrl+s', 'Save the file', 'save', () => S.view === 'file' && save()],
  ['ctrl+w', 'Close the tab', 'closeTab', () => { const tab = activeTab(); if (tab) closeTab(tab.key); Docs.focus(); }],
  ['ctrl+shift+t', 'Reopen the closed tab', 'reopenTab', () => closedTabs.length > 0 && openTab(closedTabs.pop())],
  ['ctrl+tab', 'Open the tab shown before', 'recentTab', () => { showTab(Layout.recent(S.layout, false)); Docs.focus(); }],
  ['ctrl+shift+tab', 'Open the tab shown before, the other way', 'recentTabBack', () => { showTab(Layout.recent(S.layout, true)); Docs.focus(); }],
  ['alt+left', 'Go back to the page before', 'back', () => Trail.step(-1)],
  ['alt+right', 'Go forward again', 'forward', () => Trail.step(1)],
  ['ctrl+pagedown', 'Open the next tab', 'nextTab', () => stepTab(1)],
  ['ctrl+pageup', 'Open the previous tab', 'previousTab', () => stepTab(-1)],
  ['ctrl+\\', 'Split: the tab in a new group at the right', 'split', () => { const tab = activeTab(); return tab ? splitTab(S.layout.focus, tab.key, 'right') : false; }],
  ['ctrl+1', 'Focus the first group', 'group1', () => focusGroup(1)],
  ['ctrl+2', 'Focus the second group', 'group2', () => focusGroup(2)],
  ['ctrl+3', 'Focus the third group', 'group3', () => focusGroup(3)],
  ['ctrl+,', 'Open settings', 'settings', () => Settings.open()],
  ['ctrl+g', 'Go to a line of the open file, or to what waits for you', 'waiting', () => goToLine() || goWaiting()],
  ['ctrl+r', 'Refresh the tab or side bar part you are in', 'refresh', () => refreshHere()],
];

const S = {
  info: null, st: null, team: null,
  view: 'chat', role: null, diff: null, peek: null,
  rows: [],
  promptId: null, promptSince: 0,
  announced: null, stick: true, statusKind: '',
  cardKey: null, cardSince: 0, cardMode: null, cardOn: new Set(),
  padId: null, padEdit: null, padFiles: [], padText: null, terms: new Map(), termFocus: null, termsShown: [], tasks: [],
  attachments: [], history: [], histPos: 0, busy: {}, again: {}, stateAsked: 0, stateShown: 0, peekAsked: 0,
  held: {}, chatWith: null,
  doc: null, fileFind: null, finds: null, filesTree: null, treeDue: new Set(), treeAllDue: false, changedKey: null,
};
const prefs = Object.assign({ side: false, sideW: 300, folded: {}, foldedDirs: {}, split: true, layout: {}, compactFolders: true }, (() => {
  try { return JSON.parse(localStorage.getItem('sloth-prefs')) || {}; } catch { return {}; }
})());
const TORN = new URLSearchParams(location.search).get('tab');
const savePrefs = () => { if (!TORN) try { localStorage.setItem('sloth-prefs', JSON.stringify(prefs)); } catch {} };

const { h, link, dom } = Files;
function cssHex(name, at = document.body) {
  const probe = at.appendChild(h('i', { style: { color: `var(--${name})` } }));
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = getComputedStyle(probe).color;
  probe.remove();
  ctx.fillRect(0, 0, 1, 1);
  return `#${[...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}
const themeKey = () => ['primary', 'secondary', 'tertiary', 'background'].map((k) => document.documentElement.style.getPropertyValue(`--theme-${k}`)).join();
let themeWas = themeKey();
new MutationObserver(() => {
  if (themeKey() === themeWas) return;
  themeWas = themeKey();
  Editor.retheme();
  for (const f of document.querySelectorAll('iframe[src="term.html"]')) f.contentWindow?.termTheme?.();
}).observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });
function withMeaning(el, attrs) {
  const term = attrs['data-term'] !== undefined && S.st?.terms?.[Number(attrs['data-term'])];
  if (term) { el.dataset.term = attrs['data-term']; el.dataset.meaning = term[1]; el.setAttribute('aria-description', term[1]); el.tabIndex = 0; }
}
function copyText(text) { api.copy(text); status('Copied.', 'ok'); }
const CHAT_CODE = { short: true, actions: [{ icon: 'reply', label: 'Ask in chat', onClick: (text, box) => REPLY.ask(text, box.closest('.item')?.dataset.at || null) }] };
const md = (text) => MD.withSources(text, () => markdown(text)).map((node) => dom(node, withMeaning, CHAT_CODE));
function footnote(from) {
  const at = `[data-fn-id="${CSS.escape(from.dataset.fn)}"]`;
  let to = null;
  for (let el = from.parentElement; el && !to; el = el.parentElement) to = el.querySelector(at);
  to?.scrollIntoView({ block: 'center' });
  to?.querySelector('[data-fn]')?.focus({ preventScroll: true });
}
const pinIcon = () => M3.icon('keep', { size: 16, cls: 'pin-icon' });
function showMeaning(e) {
  const word = e.target.closest?.('[data-meaning]');
  let tip = $('#term-tip');
  if (!word) { if (tip) tip.hidden = true; return; }
  if (!tip) { tip = h('div', { id: 'term-tip', role: 'tooltip' }); document.body.append(tip); }
  tip.textContent = word.dataset.meaning; tip.hidden = false;
  const r = word.getBoundingClientRect(), t = tip.getBoundingClientRect();
  tip.style.left = `${Math.max(8, Math.min(r.left, innerWidth - t.width - 8))}px`;
  const floor = Math.min(innerHeight, ...['#working', '#composer'].map((s) => $(s)).filter((el) => el?.offsetParent)
    .map((el) => el.getBoundingClientRect().top).filter((y) => y >= r.bottom));
  tip.style.top = `${r.bottom + 6 + t.height > floor - 6 ? Math.max(8, r.top - 6 - t.height) : r.bottom + 6}px`;
}
for (const kind of ['mouseover', 'focusin']) document.addEventListener(kind, showMeaning);
document.addEventListener('scroll', () => { const tip = $('#term-tip'); if (tip) tip.hidden = true; }, true);

function morph(old, fresh) {
  if (old.nodeType !== fresh.nodeType || old.nodeName !== fresh.nodeName || old.childNodes.length !== fresh.childNodes.length) return old.replaceWith(fresh);
  if (old.nodeType === Node.TEXT_NODE) { if (old.nodeValue !== fresh.nodeValue) old.nodeValue = fresh.nodeValue; return null; }
  for (const a of [...old.attributes]) if (a.name !== 'style' && !fresh.hasAttribute(a.name)) old.removeAttribute(a.name);
  for (const a of [...fresh.attributes]) if (a.name !== 'style' && old.getAttribute(a.name) !== a.value) old.setAttribute(a.name, a.value);
  if (old.style.cssText !== fresh.style.cssText) old.style.cssText = fresh.style.cssText;
  const kids = [...fresh.childNodes];
  [...old.childNodes].forEach((c, i) => morph(c, kids[i]));
  return null;
}

function keyed(el, key, build, soft) {
  key = typeof key === 'string' ? key : JSON.stringify(key);
  if (el._key === key) return false;
  el._key = key;
  const kids = [build()].flat(Infinity).filter((x) => x != null && x !== false).map((x) => (typeof x === 'string' ? document.createTextNode(x) : x));
  if (soft && el.childNodes.length === kids.length) [...el.childNodes].forEach((c, i) => morph(c, kids[i]));
  else el.replaceChildren(...kids);
  return true;
}
function sideList(el, { items, selected = null, label, onPick, onOpen, multi = false, empty = null }) {
  keyed(el, [items, items.map((it) => it.trailing?.outerHTML), selected, empty?.outerHTML], () => (items.length ? M3.list({ items, selected, label, multi, onOpen, onSelect: onPick, onPick: multi ? pickedSum : null }) : empty));
}
function pickedSum(ids, list) {
  const title = list.closest('.group')?.querySelector('.side-title');
  title?.querySelector('[data-picked-sum]')?.remove();
  if (title && ids.length > 1) title.querySelector('.fold-name').after(h('span', { class: 'ml-2 shrink-0 font-sans text-label-medium text-primary', 'data-picked-sum': '', text: `${ids.length} of ${list.querySelectorAll('[data-id]:not([aria-expanded])').length} picked` }));
}
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const capital = (word) => word.charAt(0).toUpperCase() + word.slice(1);
const pointer = (part) => { const [where, line] = part.split('#L');
  if (part.startsWith('file:')) return [h('span', { class: 'fileref', 'data-path': where.slice(5), 'data-line': line || '1' }, part)];
  return /^(doc|comment):/.test(part) ? [h('span', { class: 'ref', 'data-ref': part }, part)] : inline(part).map((n) => dom(n)); };
const sessionRow = (role) => (S.team?.chats || []).find((c) => c.name === role);
const roleName = (role) => S.team?.names?.[role] || sessionRow(role)?.label || capital(String(role || '').replaceAll('-', ' '));
const byName = (by) => ({ user: 'You', app: 'ai_sloth' })[by] || roleName(String(by || '').replace(/^(agent|reviewer|session):/, ''));
const atBottom = (el) => { const last = $('#pending').lastElementChild || $('#goal-card').lastElementChild || $('#items');
  return el.scrollHeight - el.scrollTop - el.clientHeight < 24 || last.getBoundingClientRect().bottom <= el.getBoundingClientRect().bottom; };
const rolesAtPrompt = () => (S.team?.chats || []).filter((c) => c.state === 'waiting').map((c) => c.name);
const watchingSession = () => !!S.role;
const openChat = () => sessionRow(S.chatWith) || null;
const isSession = (role) => !!sessionRow(role);
const waitingCards = () => (S.st?.cards || []).filter((c) => c.state === 'waiting' && c.newest);
const waitingPerms = () => (S.st?.perms || []).filter((p) => p.state === 'waiting');

function iconBtn(name, data, label) {
  const { class: cls = 'icon-btn', disabled, ...rest } = data;
  const b = M3.iconButton({ icon: name, label, disabled });
  b.classList.add(...cls.split(' '));
  for (const [k, v] of Object.entries(rest)) if (k.startsWith('on')) b.addEventListener(k.slice(2), v); else if (v != null && v !== false) b.setAttribute(k, v);
  return b;
}

function wireFold(g) {
  const name = g.dataset.group, fold = g.querySelector('.fold');
  if (!fold) return;
  const show = () => { fold.setAttribute('aria-expanded', String(!prefs.folded[name])); g.classList.toggle('is-folded', !!prefs.folded[name]); };
  show();
  fold.addEventListener('click', () => { prefs.folded[name] = !prefs.folded[name]; show(); savePrefs(); if (S.st) paintSideBar(); refreshShownTree(); });
}

function foldSum(name, text, onlyFolded, count) {
  const el = document.querySelector(`.group[data-group="${name}"] .fold-sum`);
  el.parentElement.querySelector('.fold-count')?.remove();
  const badge = count && M3.countBadge({ count, role: 'neutral', label: text });
  if (badge) { badge.classList.add('fold-count', 'ml-auto'); el.before(badge); }
  el.textContent = text;
  el.classList.toggle('when-folded', !!onlyFolded);
  el.closest('.fold').title = onlyFolded ? text : '';
}

let statusTimer;
const STATUS_ROLE = { ok: 'success', bad: 'fail', err: 'fail', warn: 'warn', info: 'info' };
const STATUS_ICON = { success: 'check_circle', fail: 'error' };
function status(text, kind = '', action) {
  const el = $('#status'), role = STATUS_ROLE[kind] || 'info', icon = STATUS_ICON[role];
  S.statusKind = el.className = kind;
  el.replaceChildren(h('span', { class: 'min-w-0 truncate' }, ...(Array.isArray(text) ? text : [text || ''])));
  const said = el.title = el.textContent;
  if (!said) el.replaceChildren();
  if (said && icon) el.prepend(M3.icon(icon, { size: 14 }));
  const run = () => { status(''); action?.onAction?.(); };
  if (said) el.dataset.role = role; else delete el.dataset.role;
  if (action) el.append(' ', M3.barItem(null, action.action, action.action, 'link', run));
  el.onclick = said ? (e) => { if (!e.target.closest('button')) { if (action) run(); else Statusbar.toggleMessages(); } } : null;
  clearTimeout(statusTimer);
  if (action) Tabs.paint();
  if (said) M3.motion.fadeIn(el);
  if (said && role === 'fail') Statusbar.remember({ source: 'error', icon: 'error', title: 'Error', text: said });
  if (said && role !== 'fail' && !said.endsWith('…')) statusTimer = setTimeout(() => M3.motion.fadeOut(el).then(() => { if (el.title === said) status(''); }), action?.ms || 3000);
}

const say = (r) => status(r.error || r.status, r.ok ? 'ok' : 'bad');

async function once(name, fn) {
  if (S.busy[name]) { S.again[name] = fn; return; }
  S.busy[name] = true;
  try { await fn(); } finally { S.busy[name] = false; }
  const next = S.again[name];
  delete S.again[name];
  if (next) await once(name, next);
}

async function refreshState(force) {
  let asked, r;
  do {
    asked = ++S.stateAsked;
    r = await api.call('state', { since: force ? null : S.st?.stamp || null });
    if (asked < S.stateShown) return;
  } while (asked <= S.saidAfter);
  S.stateShown = asked;
  if (r.error) { status(`Could not read the group: ${r.error}`, 'bad'); return; }
  if (r.same) return;
  S.st = r;
  paintState();
  announceWaiting();
}

function drawSaid(item) {
  if (!S.st || S.st.items.some((it) => it.msg === item.msg)) return;
  S.saidAfter = S.stateAsked;
  const last = S.st.items.at(-1), repeats = last?.type === 'you' && last.text === item.asked;
  const answered = S.st.items.map((it) => (it.unanswered && chatOf(it) === chatOf(item) ? { ...it, unanswered: false } : it));
  S.st = { ...S.st, items: [...answered, { ...item, asked: repeats ? null : item.asked }] };
  paintItems();
}

const refreshTeam = (cachedGit = false) => {
  if (!cachedGit) S.teamGit = true;
  return once('team', readTeam);
};
const readTeam = async () => {
  const git = S.teamGit;
  S.teamGit = false;
  const r = await api.call('team', { cached_git: !git });
  Panes.said('team', r.error);
  S.teamError = r.error || null;
  if (r.error) { paintTop(); return status(`Could not read the team: ${r.error}`, 'bad'); }
  S.team = { ...r, chats: holdShortStops(r.chats || []) };
  syncChatTab();
  paintTeam();
  paintChats();
  repaintSessions();
  if (!S.peek) refreshPeek();
  readAsked().then(Island.follow);
  return announceWaiting();
};

const refreshPeek = () => once('peek', async () => {
  const role = S.role, asked = S.peekAsked;
  if (!watchingSession() || !isSession(role)) return null;
  const r = await api.call('peek', { role });
  if (asked !== S.peekAsked) return null;
  if (r.error) { S.peek = { lines: [], prompt: null, role, failed: r.error }; paintPeek(); return status(`Could not read the ${role}'s screen: ${r.error}`, 'bad'); }
  S.peek = r.lines.length || S.peek?.role !== role ? { ...r, role } : { ...S.peek, prompt: null };
  return paintPeek();
});

function paintTop() {
  const st = S.st;
  if (!st) return;
  document.title = `${S.info?.app || 'ai_sloth'} · ${st.draft ? folderName(st) : st.task || st.name}`;
  paintCommandCenter();
  const unread = askedBy(), asks = unread && !unread.prompt && openChat();
  keyed($('#alerts'), [asks?.label, S.team?.ok, !S.team, !S.team && S.teamError, st.settings_problem], () => [
    st.settings_problem ? h('div', { class: 'alert-amber flex items-center gap-1', title: 'ai_sloth settings says where the settings file is and what it may hold' }, warnIcon(), `A setting cannot be used, so the usual steps and side bar show. ${st.settings_problem}`) : null,
    asks && M3.tooltip(withId(M3.statusChip({ role: 'warn', label: `${asks.label} asks something the chat cannot show. Open its terminal.`, onClick: () => openSession(asks.name) }), null, { class: 'self-start' }), 'Click to see it'),
    !S.team && !S.teamError && teamNotice('alert-dim', 'hourglass_empty', 'Checking the team…'),
    !S.team && S.teamError && teamNotice('alert-red', 'error', `The sessions could not be read: ${S.teamError}`, true),
    S.team && !S.team.ok && teamNotice('alert-red', 'error', 'The sessions cannot be reached: whether they run is not known, and lines cannot be sent.', true),
  ]);
}

const teamNotice = (cls, glyph, words, retry = false) => h('div', { class: `${cls} flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 rounded-large bg-surface-container-high py-2 pl-4 pr-2 font-sans text-body-medium text-on-surface` },
  M3.icon(glyph, { size: 20, cls: 'shrink-0' }), h('span', { class: 'min-w-0 flex-1', text: words }),
  retry && M3.button({ label: 'Try again', icon: 'refresh', variant: 'text', onClick: (e) => M3.busyWhile(e.currentTarget, readTeam()) }));

function announceWaiting() {
  const st = S.st;
  if (!st || !S.team) return;
  const waits = waitingItems();
  const fresh = S.announced ? waits.filter((w) => !S.announced.has(w.key)) : [];
  const before = S.announced || new Set();
  S.announced = new Set(waits.map((w) => w.key));
  Statusbar.settled([...before.difference(S.announced)]);
  for (const w of fresh.slice(0, -1)) Statusbar.remember({ key: w.key, source: 'waiting', icon: w.glyph, title: w.title, text: w.detail, onClick: w.go });
  const last = fresh.at(-1);
  if (!last) return;
  if (last.perm) Statusbar.desktop({ key: last.key, source: 'waiting', icon: 'key', title: 'Permission needed', body: last.perm.what || last.perm.tool, buttons: ['Allow', 'Deny'], onClick: last.go, onButton: (i) => answerPerm(last.perm, i === 0 ? 'allow' : 'deny') });
  else Statusbar.desktop({ key: last.key, source: last.chat && last.chat === S.chatWith ? 'chat' : 'waiting', icon: last.glyph, title: last.title, body: last.detail, onClick: last.go });
}

const itemKey = (it) => (it.type === 'permission' ? `permission|${it.at}|${it.id}` : it.type === 'card' ? `card|${it.at}|${it.card}|${it.version}` : it.type === 'report' ? `report|${it.at}|${it.report}`
  : ['activity', 'calls', 'steps'].includes(it.type) ? `${it.type}|${it.id}` : it.type === 'status' ? `status|${it.msg}` : `${it.type}|${it.at}|${it.type === 'you' ? it.text : `${it.title}|${(it.body || '').length}`}|${(it.files || []).length}`);

function attachmentUrl(p) {
  const dir = `${S.info.folder}/attachments/`;
  return p && p.startsWith(dir) ? `sloth://att/${encodeURIComponent(S.info.issue)}/${encodeURIComponent(p.slice(dir.length))}` : null;
}

function showPicture(url, name) {
  const d = M3.dialog({ label: name, fit: true, onClose: () => d.remove() });
  const openTab = () => { d.closeDialog(); Tabs.open({ kind: 'image', key: `image:${url}`, url, name }); };
  const picture = h('img', { src: url, alt: name, class: 'picture-large self-center rounded-medium',
    onerror: () => picture.replaceWith(h('div', { class: 'empty', text: `${name} could not be shown.` })) });
  d.panel.append(h('div', { class: 'flex items-center gap-2 text-on-surface' }, M3.icon('image', { size: 20, cls: 'shrink-0 text-primary' }),
    h('span', { class: 'min-w-0 flex-1 truncate text-title-medium-emphasized', text: name }),
    M3.iconButton({ icon: 'open_in_new', label: 'Open in a tab', size: 36, onClick: openTab }),
    M3.iconButton({ icon: 'close', label: 'Close', size: 36, onClick: () => d.closeDialog() })), picture);
  d.openDialog();
}

function thumbs(files) {
  return h('div', { class: 'thumbs' }, files.map((f) => {
    const still = f.kind === 'image' ? attachmentUrl(f.path) : f.kind === 'video' ? attachmentUrl((f.frames || [])[0]) : null;
    return M3.pressMorph(h('button', { class: 'thumb state-layer', title: f.kind === 'image' ? `${f.name} · click to see it larger` : `${f.name} · click to open`,
      onclick: () => (f.kind === 'image' ? still && showPicture(still, f.name) : api.open(f.path)) },
    still ? h('img', { src: still, alt: f.name, loading: 'lazy' }) : h('span', { class: 'file-name', text: f.name }),
    f.kind === 'video' && h('span', { class: 'play', text: '▶ video' })));
  }));
}

const reportSaid = (it) => `The ${it.who} ${it.did} piece of work ${it.point}${it.summary ? `: ${it.summary}` : ''}`;

const ACTIVITY_GLYPH = { permission: 'terminal', plan: 'assignment', question: 'quiz', cases: 'checklist' };
function activityParts(it) {
  const line = String(it.line || ''), at = line.includes(' requested: ') ? line.indexOf(' requested: ') + 10 : line.lastIndexOf(': ');
  return at < 0 ? [line, ''] : [line.slice(0, at), line.slice(at + 2)];
}
function activityLine(it) {
  const [what, outcome] = activityParts(it);
  const lint = String(it.points_to || '').startsWith('lint:'), opens = lint ? it.points_to : it.opens;
  return M3.activityLine({ glyph: lint ? 'rule' : ACTIVITY_GLYPH[it.kind] || 'history', what: inline(what).map((n) => dom(n)), outcome, time: hm(it.at), link: opens || null,
    onOpen: opens && (() => (lint ? Settings.open('lint') : openAddress(opens))) });
}

const toolSource = (it) => { const tool = it.line.split(' ')[0]; return tool.startsWith('mcp__') ? capital(tool.split('__')[1].replaceAll('_', ' ')) : tool; };
function callsTitle(calls) {
  const sources = [...new Set(calls.map(toolSource))], count = plural(calls.length, 'tool call');
  return sources.length === 1 ? `${sources[0]}: ${count}` : `${count}: ${sources.join(', ')}`;
}
function buildCallsRow() {
  const title = h('span', { class: 'flex min-w-0 items-center gap-2' }), list = h('div', { class: 'flex min-w-0 flex-col gap-1' });
  return { callsRow: { title, list }, el: h('div', { class: 'item calls' }, withId(M3.foldSection({ title, body: list }), null, { class: 'w-fit max-w-full' })) };
}
function paintCallsRow({ it: { calls }, callsRow: { title, list } }) {
  keyed(title, String(calls.length), () => {
    const outcomes = new Set(calls.map((c) => activityParts(c)[1])), times = [...new Set([hm(calls[0].at), hm(calls.at(-1).at)])];
    return [h('span', { class: 'min-w-0 truncate', 'data-calls-title': '', text: callsTitle(calls) }),
      M3.statusBadge({ role: 'success', label: outcomes.size === 1 ? [...outcomes][0] : 'Allowed', small: true }),
      h('time', { class: 'shrink-0 text-label-medium text-on-surface-variant', text: times.join(' to ') })];
  });
  list.append(...calls.slice(list.childElementCount).map(activityLine));
}

const titleParts = (title) => title.split(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/).flatMap((part, i, all) => (i % 3 === 0 ? inline(part, false).map((n) => dom(n))
  : i % 3 === 1 ? [M3.linkChip({ kind: 'web', ref: all[i + 1], label: part })] : []));

function messageTitle(it) {
  return MD.withSources(it.body, () => {
    const line = markdown(it.title)[0], labelled = /\b(state|unchecked)\b/.test(line?.[1].class);
    return h('span', { class: `title text-on-surface ${it.heading ? 'text-title-large' : 'plain'} ${labelled ? 'md' : ''}` }, ...(labelled ? [dom(line)] : titleParts(it.title)));
  });
}

const chatItemTypes = {};
window.addChatItemType = (type, build) => { chatItemTypes[type] = build; };

function undeliveredLine(it) {
  const again = M3.button({ label: 'Send again', variant: 'text', size: 32, onClick: () => M3.busyWhile(again, sendAgain(it)) });
  return h('div', { class: 'flex items-center justify-end gap-1 text-label-medium text-error', role: 'status', hidden: true, 'data-undelivered': '' },
    M3.icon('error', { size: 16 }), 'Not received by the session', again,
    M3.button({ label: 'Open terminal', variant: 'text', size: 32, onClick: () => openSession(it.to) }));
}

async function sendAgain(it) {
  const r = await api.call('send_again', { n: Number(it.msg.slice(1)) });
  say(r);
  if (r.ok) await refreshState(true);
}

const pointers = (text) => text.split(/(https?:\/\/[^\s<>)\]]+|(?:doc|comment):[\w-]+(?:#L\d+)?|file:[^\s#]+(?:#L\d+(?:-L\d+)?)?)/).flatMap((part, i) => (i % 2 ? pointer(part) : part));

function answeredList(answers) {
  return h('div', { class: 'flex flex-col', 'data-answers': '' }, answers.map(({ question, answer }, i) => h('div', { class: `flex flex-col gap-1 py-3 ${i ? 'border-0 border-t border-solid border-outline-variant' : ''}` },
    h('span', { class: 'text-body-medium text-on-surface-variant', text: answers.length > 1 ? `${i + 1}. ${question}` : question }),
    h('div', { class: 'flex items-start gap-2' }, h('span', { class: `flex h-6 shrink-0 items-center ${answer ? 'text-success-icon' : 'text-on-surface-variant'}` }, M3.icon(answer ? 'check' : 'remove', { size: 18 })),
      h('span', { class: `min-w-0 whitespace-pre-wrap wrap-anywhere ${answer ? 'text-title-medium-emphasized text-on-surface' : 'text-body-large text-on-surface-variant'}` }, answer ? pointers(answer) : 'Not answered')))));
}
const answerTo = (q) => (q ? S.st.items.findLast((x) => x.answers && x.answers_q === q) : null);
const underItsQuestion = (it) => !!it.answers && S.st.items.some((x) => x.type === 'note' && x.q === it.answers_q);
const yourAnswers = (it) => h('div', { class: 'relative ml-auto mt-1 max-w-3xl rounded-large bg-surface-container py-1 pl-4 pr-10 font-sans', 'data-msg': it.msg }, answeredList(it.answers),
  h('span', { class: 'absolute bottom-3 right-4 flex' }, h('span', { class: 'ticks', 'data-at': it.at || '' })));

const bubbleWords = (it, rest) => (it.answers ? [answeredList(it.answers)] : pointers(rest));

function buildYourRow(it) {
  const ticks = h('span', { class: 'ticks', 'data-at': it.at || '' }), noReply = h('div', { class: 'no-reply', role: 'status', hidden: true });
  const undelivered = undeliveredLine(it);
  const { quote, rest } = splitQuote(it.text);
  const bubble = underItsQuestion(it) ? null : M3.messageBubble({ from: 'user', content: [quote ? quoteNode(quote) : null,
    ...bubbleWords(it, rest), ticks] });
  bubble?.firstChild.classList.add('bubble');
  return { noReply, undelivered, el: h('div', { class: 'item you', 'data-at': it.at || null, 'data-time': it.at ? hm(it.at) : null }, it.files?.length ? thumbs(it.files) : null, bubble,
    it.words?.length ? h('div', { class: 'text-label-medium text-on-surface-variant', 'data-meanings': '', text: `Meanings added: ${it.words.join(', ')}` }) : null, undelivered, noReply) };
}
function buildReportRow(it) {
  const what = h('span', { class: 'what' });
  return { what, el: h('div', { class: 'item report-line' }, M3.icon('check_circle', { size: 14, cls: 'dot' }), what, link('report', it.report)) };
}
function buildItem(it) {
  if (chatItemTypes[it.type]) return chatItemTypes[it.type](it);
  if (it.type === 'you') return buildYourRow(it);
  if (it.type === 'activity') return { el: h('div', { class: 'item activity flex', 'data-at': it.at || null }, activityLine(it)) };
  if (it.type === 'calls') return buildCallsRow();
  if (it.type === 'steps') return buildStepsRow(it);
  if (it.type === 'card') return buildCardRow();
  if (it.type === 'permission') return buildPermRow();
  if (it.type === 'status') return { el: h('div', { class: 'item status' }, M3.statusLine({ author: it.author && it.author.replace(/^[^/]+/, roleName), time: hm(it.at), text: `${it.text} msg:${it.reply_to}` })) };
  if (it.type === 'report') return buildReportRow(it);
  return buildNoteRow(it);
}
function buildNoteRow(it) {
  const head = h('div', { class: 'head' }, h('span', { class: 'dot' }), messageTitle(it), h('span', { class: 'meta' }),
    withId(M3.iconButton({ icon: pinIcon(), label: 'Keep this note as a doc' }), null, { class: 'pin', 'data-pin': it.at }));
  const slot = h('div', { class: 'answer' }), blocks = it.blocks && MD.withSources(it.body, () => messageBlocks(it));
  return { head, slot, blocks, el: h('div', { class: 'item note', 'data-at': it.at || null, 'data-from': it.from || null },
    it.asked && askedBar(it), head,
    noteBody(h('div', { class: 'note-body md text-body-medium' },md(it.body), blocks, it.mermaid && md(`\`\`\`mermaid\n${it.mermaid}\n\`\`\``),
      it.picture && h('div', { class: 'note-picture', role: 'button', tabindex: 0, title: 'Click to see it larger' }),
      it.files?.length ? thumbs(it.files) : null, it.report && h('p', {}, 'Full report: ', link(it.report, it.report))), head),
    slot) };
}

const addressIn = ({ dataset: { href, ref, path, line, end } }) => href || ref || `${path}:${line}${end ? `-${end}` : ''}`;
function notYetCited(items, parts) {
  const cited = new Set(parts.flatMap((part) => [...part.querySelectorAll('[data-cites]')]).flatMap((pill) => pill.dataset.cites.split(' ')));
  return items.filter((item) => {
    const links = [...item.querySelectorAll('[data-href], [data-ref], [data-path]')];
    return !links.length || links.some((el) => !cited.has(addressIn(el)));
  });
}
function noteBody(body, head) {
  for (const box of body.querySelectorAll('.table-scroll')) {
    const t = box.querySelector('table'), numbers = [...(t.querySelector('tr')?.children || [])].flatMap((cell, i) => (cell.classList.contains('num') ? [i] : []));
    box.replaceWith(withId(M3.inlineTable({ columns: [...t.querySelectorAll('thead th')].map((th) => th.textContent), alignEnd: numbers,
      rows: [...t.querySelectorAll('tbody tr')].map((tr) => [...tr.children].map((td) => h('span', {}, ...td.childNodes))) }), null, { class: 'table-scroll w-fit rounded-medium bg-surface-container-low' }));
  }
  const label = [...body.children].find((el) => el.tagName === 'H4' && /^sources:?$/i.test(el.textContent.trim()) && /^[OU]L$/.test(el.nextElementSibling?.tagName));
  if (label) {
    const list = label.nextElementSibling, left = notYetCited([...list.children], [head, body]);
    if (left.length) list.replaceWith(M3.sourceRow({ items: left.map((item) => [...item.childNodes]) })); else list.remove();
    label.remove();
  }
  return body;
}

function paintHead({ head, it, slot, blocks }) {
  const waiting = S.st.waiting.includes(it.q);
  if (blocks?.settle) paintPressed({ it, slot, blocks }, waiting);
  else paintAnswer(slot, it, waiting && S.st.asks[it.q]);
  head.classList.toggle('waiting', waiting);
  head.classList.toggle('asked-q', !!it.q && !waiting);
  head.classList.toggle('question', !!it.q);
  keyed(head.children[2], [it.q, waiting, hm(it.at)], () => (it.q
    ? [M3.statusBadge({ role: 'neutral', label: `Question ${it.q}`, icon: null, small: true }),
      M3.statusChip(waiting ? { role: 'warn', label: 'Waiting for you', onClick: goWaiting } : { role: 'success', label: 'Answered' }), h('span', { class: 'text-label-medium', text: hm(it.at) })] : h('span', { class: 'msg-time', text: hm(it.at) })));
  const pinned = S.st.pad.some((e) => e.title === it.title);
  head.children[3].classList.toggle('on', pinned);
  for (const [k, v] of [['aria-label', pinned ? 'Kept as a doc' : 'Keep this note as a doc'], ['aria-pressed', String(pinned)]]) head.children[3].setAttribute(k, v);
  M3.tooltip(head.children[3], pinned ? 'This note is kept as a doc' : 'Keep this note as a doc');
}

function paintBuildPin() {
  const it = [...(S.st?.items || [])].reverse().find((x) => x.type === 'note' && /^Build: changed from the plan/i.test(x.title || ''));
  const key = it && `${S.st.issue}|${it.at}`, on = !!it && !prefs.buildUnpinned?.[key];
  const unpin = () => { prefs.buildUnpinned = { ...prefs.buildUnpinned, [key]: true }; savePrefs(); paintBuildPin(); };
  keyed($('#build-pin'), on ? [it, S.st?.terms?.length] : 'none', () => (on ? h('div', { class: 'plan-box build-box' },
    h('div', { class: 'plan-line' }, h('div', { class: 'plan-head' }, h('span', { class: 'eyebrow', text: 'Build' }), h('span', { class: 'build-title', text: it.title.replace(/^Build:\s*/i, '') })),
      M3.tooltip(withId(M3.iconButton({ icon: pinIcon(), label: 'Unpin the build message', onClick: unpin }), null, { class: 'pin on', 'aria-pressed': 'true' }), 'Unpin: the message stays in the chat, not at the top')),
    h('div', { class: 'plan-detail md' }, md(it.body))) : []));
}

const tickWords = (it, seen, who) => (it.received ? `${who} received it` : it.received === false ? `not confirmed by ${who} yet` : seen ? `${who} is working on it` : `delivered to ${who}`);

function paintTicks() {
  const items = (S.st?.items || []).filter((it) => S.chatWith && chatOf(it) === S.chatWith), me = openChat();
  const lastYou = items.map((x) => x.type).lastIndexOf('you');
  items.forEach((it, i) => {
    if (it.type !== 'you') return;
    const el = [...document.querySelectorAll('#items .ticks')].find((t) => t.dataset.at === it.at);
    if (!el) return;
    const seen = it.received ?? (items.slice(i + 1).some((x) => x.type !== 'you') || (i === lastYou && me?.state === 'working'));
    if (el.dataset.seen === String(seen)) return;
    el.dataset.seen = String(seen);
    el.className = `ticks ${seen ? 'seen' : 'sent'}`;
    el.title = `${hm(it.at)} · ${tickWords(it, seen, me?.label || 'the session')}`;
    el.setAttribute('aria-label', el.title);
  });
}

function paintUnanswered() {
  if (!S.st) return;
  (S.lateTimers || []).forEach(clearTimeout);
  S.lateTimers = S.st.items.flatMap((it) => [it.unanswered && it.late_at, it.flag_at]).filter((at) => at && Date.parse(at) > Date.now())
    .map((at) => setTimeout(paintLate, Date.parse(at) - Date.now() + 50));
  paintLate();
}

function paintUndelivered() {
  S.rows.forEach((r, i) => {
    const it = S.st.items[i];
    if (r.undelivered) r.undelivered.hidden = it?.received !== false || Date.now() < Date.parse(it.flag_at);
  });
}

function paintLate() {
  if (!S.st) return;
  paintNow();
  paintUndelivered();
  const stopped = openChat()?.state === 'stopped';
  const late = S.rows.map((r, i) => (r.noReply && S.st.items[i]?.unanswered && S.st.items[i].received !== false && chatOf(S.st.items[i]) === S.chatWith && Date.now() >= Date.parse(S.st.items[i].late_at) ? i : -1)).filter((i) => i >= 0);
  const secs = late.length ? Math.floor((Date.now() - Date.parse(S.st.items[late[0]].at)) / 1000) : 0, mins = Math.floor(secs / 60);
  S.rows.forEach((r, i) => {
    if (!r.noReply || !S.st.items[i]) return;
    const text = i !== late.at(-1) ? '' : `no reply yet · ${stopped ? 'the session is not running' : secs < 60 ? `${secs} s` : mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h ${mins % 60} min`}`;
    if (r.noReply.textContent !== text) { r.noReply.textContent = text; r.noReply.hidden = !text; }
  });
}

const REPORT_FORMS = new Set(['detail', 'again', 'how']);
function openReports(firstPaint) {
  for (const it of S.st.items) {
    const key = `${S.st.issue}|${it.at}`;
    if (it.type !== 'note' || !REPORT_FORMS.has(it.form) || !it.report || prefs.reportOpened?.[key]) continue;
    const entry = S.st.pad.find((e) => e.title === it.report.split('/').pop());
    if (!firstPaint && !entry) continue;
    prefs.reportOpened = { ...prefs.reportOpened, [key]: true };
    savePrefs();
    if (!firstPaint) waitInDocs(`note:${entry.id}`);
  }
}
function openShownFiles() {
  const rows = S.st.files_shown || [], seen = prefs.filesShown?.[S.st.issue];
  if (seen === rows.length) return;
  prefs.filesShown = { ...prefs.filesShown, [S.st.issue]: rows.length };
  savePrefs();
  if (seen !== undefined) for (const e of rows.slice(seen)) openFile(e.path, e.line, null, {});
}

function lightUp(el, block = 'center') {
  const at = el.getBoundingClientRect(), view = $('#chat').getBoundingClientRect(), away = at.top < view.top || at.bottom > view.bottom;
  if (away) S.stick = false;
  el.scrollIntoView({ block, behavior: away ? 'instant' : 'smooth' });
  el.classList.remove('lit');
  void el.offsetWidth;
  el.classList.add('lit');
  clearTimeout(el.unlit);
  el.unlit = setTimeout(() => el.classList.remove('lit'), 1800);
}
function goToMessage(id) {
  const el = $(`#items [data-msg="${id}"]`);
  if (!el) return status(`That message (${id}) is not in the chat.`);
  go('chat');
  lightUp(el);
}
function answerInBox(q) {
  const box = $('#msg'), was = box.placeholder;
  box.placeholder = `Your answer to question ${q}`;
  box.addEventListener('blur', () => { box.placeholder = was; }, { once: true });
  box.focus();
}

// The browser holds the chat's end still while it is on screen, so a new reply would push up the text being read.
const markEnd = () => { const chat = $('#chat'); chat.classList.toggle('end-shown', $('#items').getBoundingClientRect().bottom <= chat.getBoundingClientRect().bottom); };
function placeRows(items, keys) {
  markEnd();
  const host = $('#items'), before = new Set(S.rows), kept = Map.groupBy(S.rows, (r) => r.key);
  S.rows = items.map((it, i) => kept.get(keys[i])?.shift() || { key: keys[i], it, ...buildItem(it) });
  const now = new Set(S.rows), gone = [...before].filter((r) => !now.has(r));
  for (const r of gone) r.el.remove();
  let next = host.firstElementChild;
  for (const { el } of S.rows) {
    if (el === next) next = next.nextElementSibling;
    else moveInto(host, el, next);
  }
  return { fresh: S.rows.filter((r) => !before.has(r)), known: new Set(gone.map((r) => r.it.msg).filter(Boolean)) };
}

function paintItems() {
  paintBuildPin();
  const items = S.st.items, keys = items.map(itemKey), firstPaint = !S.rows.length;
  if (keys.length !== S.rows.length || keys.some((key, i) => key !== S.rows[i].key)) {
    $('#chat').classList.toggle('jump', firstPaint);
    const { fresh, known } = placeRows(items, keys);
    for (const r of fresh) {
      if (r.it.msg) r.el.dataset.msg = r.it.msg;
      if (known.has(r.it.msg)) r.el.style.animation = 'none';
      const box = r.it.picture && r.el.querySelector('.note-picture');
      if (box) Viz.draw(box, r.it.picture);
      if (r.head) Figure.drawAll(r.el);
    }
    newMessages(fresh.filter((r) => !known.has(r.it.msg) && (!firstPaint || Rest.missed(r.key))).map((r) => r.it));
    if (firstPaint) toBottom();
    else if (S.stick) followChat();
    if (firstPaint) Rest.painted();
    else paintNewHint(true);
  }
  S.rows.forEach((r, i) => { r.it = items[i]; });
  S.rows.forEach((r, i) => (r.head ? paintHead(r) : r.cardRow ? paintCardRow(r) : r.permRow ? paintPermRow(r) : r.callsRow ? paintCallsRow(r) : r.stepsRow ? paintStepsRow(r)
    : r.what && (r.what.textContent = reportSaid(items[i]))));
  for (const r of S.rows) r.el.classList.toggle('chat-other', !S.chatWith || chatOf(r.it) !== S.chatWith);
  $('#chat-empty').hidden = !!S.chatWith;
  if (S.paintedChat && S.paintedChat !== S.chatWith) toBottom();
  S.paintedChat = S.chatWith;
  paintUnanswered();
  openReports(firstPaint);
  openShownFiles();
  paintPane();
}

const chatSeen = () => document.hasFocus() && $('#page-chat').checkVisibility();
function newMessages(items) {
  const said = items.filter((it) => it.type === 'note' && chatOf(it));
  if (!said.length || chatSeen()) return;
  S.unread = (S.unread || 0) + said.length;
  paintChatBadge();
  const it = said.at(-1), what = it.title || String(it.text).split('\n')[0], who = roleName(it.from);
  const open = () => pickChat(chatOf(it));
  Statusbar.desktop({ source: 'chat', icon: 'forum', title: `${who} replied`, body: what, buttons: ['Open chat'], onClick: open, onButton: open });
}
const readChat = () => {
  if (!chatSeen()) return;
  if (S.unread) { S.unread = 0; paintChatBadge(); }
  if ($(`#grp-chats [data-chat="${S.chatWith}"] [data-unread]`)) paintChats();
};
const paintChatBadge = () => {
  if (S.unread) Unread.railDot('chat', `${S.unread} new in the chat`, S.unread);
  else railBadge('chat', null);
  if (S.layout) paintTabs();
};

function toBottom() {
  const chat = $('#chat');
  S.stick = true;
  chat.scrollTop = chat.scrollHeight;
  paintNewHint(false);
}
const selectingInChat = () => { const s = getSelection(); return !s.isCollapsed && $('#chat').contains(s.anchorNode); };
function followChat() {
  if (!selectingInChat()) return toBottom();
  S.stick = atBottom($('#chat'));
  return paintNewHint(false);
}
function paintNewHint(came) {
  const b = $('#new-hint');
  S.newBelow = !S.stick && (came || !!S.newBelow);
  b.hidden = S.stick;
  $('#chat').classList.toggle('hinted', !S.stick);
  b.classList.toggle('new', S.newBelow);
  b.querySelector('.label').textContent = S.newBelow ? 'New messages' : 'Latest';
}

const questionField = (label, text) => text && h('p', { class: 'm-0 text-body-medium text-on-surface-variant' }, h('span', { class: 'text-label-large text-on-surface', text: `${label}: ` }), text);
function askWhy(row) {
  const why = h('div', { class: 'ask-why flex flex-col gap-1', hidden: true },
    questionField('Why I ask', row.why), questionField('What each answer changes', row.changes), questionField('With no answer', row.if_no_answer));
  return row.why ? [M3.replyLink({ glyph: 'help', label: 'Why?', tip: 'Why this is asked', onClick: () => { why.hidden = !why.hidden; } }), why] : [null, null];
}

function askChoices(row, ready) {
  const { choices, type } = row.answer;
  const mark = (el, value) => { el.classList.add('ask-choice'); el.dataset.value = value; return el; };
  if (type !== 'many') {
    const list = M3.radioList({ label: row.question, options: choices, onChange: ready });
    list.querySelectorAll('[role=radio]').forEach((b, i) => mark(b, choices[i]));
    return list;
  }
  return h('div', { class: 'flex flex-col gap-0.5' }, choices.map((c) => h('label', { class: 'flex min-h-7 cursor-pointer items-center gap-1 text-body-medium text-on-surface' },
    mark(M3.checkbox({ label: c, onChange: ready }), c), h('span', { text: c }))));
}

const QUESTION_BOX = 'mt-2 flex max-w-3xl flex-col gap-3 rounded-large bg-surface-container-high p-4 font-sans';

function paintAnswer(slot, it, a) {
  const q = it.q;
  if (!a) {
    const asked = it.questions || [], reply = answerTo(q);
    keyed(slot, ['none', asked, reply?.msg, reply?.answers], () => (reply ? [yourAnswers(reply)] : asked.length ? [h('ol', { class: 'm-0 mt-2 pl-5 text-body-medium text-on-surface-variant', 'data-asked': '' }, asked.map((question) => h('li', { text: question })))] : []));
    return;
  }
  const many = a.questions.length > 1;
  keyed(slot, [q, a.questions, a.on_card, it.title], () => {
    const send = withId(M3.button({ label: 'Write an answer', icon: 'check', size: 32, disabled: true, onClick: () => answerQuestion(q) }), null, { class: 'ask-send' });
    const ready = () => {
      const rows = answerRows(form), on = rows.some((x) => x.picked.length || x.text.trim());
      form.querySelectorAll('.ask-row').forEach((el, i) => { const t = el.querySelector('.ask-text'); if (el.querySelector('.ask-choice')) t.hidden = !rows[i].picked.length && !t.value; });
      send.disabled = !on;
      send.setLabel(on ? 'Send answers' : 'Write an answer');
    };
    const form = h('div', { class: `answer-form ${QUESTION_BOX}`, 'data-q': String(q), oninput: ready, onchange: ready },
      a.questions.map((row, i) => {
        const [whyLink, why] = a.on_card ? askWhy(row) : [null, null], choosing = row.answer.choices.length > 0;
        return h('div', { class: 'ask-row flex flex-col gap-1.5', 'data-row': String(i + 1) },
          h('div', {},
            h('p', { class: `ask-question m-0 inline text-title-small text-on-surface ${a.on_card ? '' : 'off-card'}`, text: many ? `${i + 1}. ${row.question}` : row.question }),
            whyLink && withId(whyLink, null, { class: 'ml-3 inline-flex align-baseline' })),
          why,
          choosing && askChoices(row, ready),
          h('textarea', { class: 'ask-text field-sizing-content m-0 max-h-40 min-h-10 w-full max-w-md resize-none rounded-extra-large border-0 bg-surface-container-highest px-4 py-2.5 font-sans text-body-large text-on-surface outline-primary placeholder:text-on-surface-variant focus:outline-2',
            rows: 1, hidden: choosing, 'aria-label': many ? `Your answer to question ${q}, part ${i + 1}` : `Your answer to question ${q}`, placeholder: choosing ? 'Add a note to your answer (optional)' : 'Type your answer here',
            onkeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!e.repeat && !send.disabled) answerQuestion(q); } } }));
      }),
      h('div', { class: 'flex gap-2' }, send,
        withId(M3.button({ label: 'Reject', icon: 'close', variant: 'error', size: 32, onClick: () => answerQuestion(q, true) }), null, { class: 'ask-reject', title: 'Not answering this one: the team stops waiting for it and carries on' })),
      h('div', { class: 'ask-error text-body-small text-error', role: 'alert' }));
    return [form];
  });
}

const answerRows = (form) => [...form.querySelectorAll('.ask-row')].map((row) => ({
  picked: [...row.querySelectorAll('.ask-choice[aria-checked="true"]')].map((b) => b.dataset.value), text: row.querySelector('.ask-text').value }));

async function answerQuestion(q, reject = false) {
  const form = document.querySelector(`.answer-form[data-q="${q}"]`);
  if (!form) return;
  const pressed = form.querySelector(reject ? '.ask-reject' : '.ask-send');
  if (pressed.ariaBusy === 'true') return;
  const r = await M3.waveWhile(pressed, api.call('answer_question', reject ? { q, reject } : { q, answers: answerRows(form) }));
  form.querySelector('.ask-error').textContent = r.ok ? '' : r.error || r.status;
  if (r.ok) { await refreshState(true); toBottom(); refreshTeam(); }
}

function paintState() {
  paintTop();
  Statusbar.paintBar();
  paintSideBar();
  paintChats();
  paintItems();
  paintTicks();
  paintCard();
  paintPad();
  paintComposer();
  StartPage.paint();
}

const SIDE_TABS = { chats: 'chat', editors: 'code', files: 'code', search: 'search', repos: 'scm', changes: 'scm', comments: 'scm', secrets: 'notes', taskdocs: 'notes', notes: 'notes',
  notepads: 'rules', skills: 'skills', bundled: 'skills', builtin: 'skills' };
const WITH = { editors: ['files', -1], repos: ['changes', -1] };
const ALWAYS = { chats: 0, search: 0, notepads: 0, skills: 2, bundled: 3, builtin: 4, notes: 0, taskdocs: 1 };
const SIDE_NAMES = { chat: 'Chats', code: 'Explorer', search: 'Search', scm: 'Source Control', notes: 'Context', rules: 'Rules', skills: 'Skills' };
const SIDE_ORDER = ['changes', 'comments', 'secrets', 'pad', 'files', 'tasks'];
function sideTab() {
  const shown = Layout.ACTIVITIES.filter((t) => t !== 'settings');
  const part = S.layout.activity === 'settings' ? S.layout.under : S.layout.activity;
  return [shown.includes(part) ? part : shown[0], shown];
}
const showSideTab = (tab) => setLayout(Layout.pick(S.layout, tab));
const CHAT_TAB = { kind: 'chat', key: 'chat' };
const sessionsRun = () => !!S.opening || (S.team?.chats || []).length > 0;
const withChat = (l) => (sessionsRun() ? Layout.open(l, CHAT_TAB) : l);
const showChat = () => setLayout(withChat({ ...S.layout, activity: 'chat', sideOpen: true }));
const showChatBeside = () => sessionsRun() && setLayout(Layout.placeBeside(S.layout, CHAT_TAB));
function syncChatTab() {
  const ran = S.sessionsRan, running = sessionsRun(), g = Layout.groupOf(S.layout, CHAT_TAB.key);
  S.sessionsRan = running;
  paintNoSession();
  if (TORN) return;
  if (!running && g) setLayout(Layout.close(S.layout, g.id, CHAT_TAB.key));
  else if (running && !g && (ran === false || (ran === undefined && !S.layout.groups.some((x) => x.tabs.length)))) setLayout(withChat(S.layout));
}

function paintSideBar() {
  const [tab, shown] = sideTab();
  paintRail(tab, shown);
  $('#side').dataset.tab = tab;
  $('#side-name').textContent = SIDE_NAMES[tab] || '';
  if (paintSideBar.tab && paintSideBar.tab !== tab) M3.motion.fadeIn($('#side-scroll'));
  paintSideBar.tab = tab;
  const at = (n) => (SIDE_ORDER.includes(n) ? SIDE_ORDER.indexOf(n) * 10 + 5 : -1);
  const place = (name) => (name in ALWAYS ? ALWAYS[name] : !(name in WITH) ? at(name) : at(WITH[name][0]) < 0 ? -1 : at(WITH[name][0]) + WITH[name][1]);
  document.querySelectorAll('#side .group[data-group]').forEach((g) => {
    const name = g.dataset.group.split(':')[0], at = place(name);
    g.classList.toggle('off', at < 0);
    g.classList.toggle('tab-off', name in SIDE_TABS && SIDE_TABS[name] !== tab);
    g.style.order = at < 0 ? '' : String(at);
  });
  const groups = [...document.querySelectorAll('#side-scroll .group[data-group]')].filter((g) => !g.classList.contains('off') && !g.classList.contains('tab-off') && !g.hidden);
  const solo = groups.length === 1 && groups[0].querySelector(':scope > .fold, :scope > .side-title > .fold') ? groups[0] : null;
  solo?.classList.remove('is-folded');
  document.querySelectorAll('#side .group[data-group]').forEach((g) => { g.classList.toggle('solo', g === solo); g.querySelector('.fold')?.setAttribute('tabindex', g === solo ? '-1' : '0'); });
  $('#side').classList.toggle('solo', !!solo);
  const [first] = Panes.paint(groups.sort((a, b) => a.style.order - b.style.order), tab);
  document.querySelectorAll('#side .group[data-group]').forEach((g) => g.classList.toggle('first', g === first));
}

function setLayout(next) {
  next = Layout.tidy(next);
  S.layout = next;
  if (TORN && !next.groups.some((g) => g.tabs.length)) return api.win('close');
  prefs.layout = { ...prefs.layout, [S.info.issue]: next };
  savePrefs();
  M3.hideTooltip();
  applyLayout();
}
let shownAs = '';
function applyLayout() {
  const l = S.layout, tab = activeTab(), was = shownAs.split('|')[0];
  S.view = viewOf(tab);
  if (l.activity === 'settings' && S.view !== 'settings') return setLayout(Layout.settingsSide(l, false));
  $('#app').classList.toggle('side-hidden', !l.sideOpen);
  $('#side-toggle').setAttribute('aria-pressed', String(l.sideOpen));
  document.documentElement.style.setProperty('--side-w', `${l.sideWidth}px`);
  $('#app').dataset.view = S.view;
  paintGroups();
  $('#app').dataset.side = l.activity === 'settings' ? 'settings' : '';
  Panel.paint();
  const shown = peekShown();
  S.role = shown?.role ?? null;
  syncTerms();
  markCurrent();
  paintWaitingDocs();
  if (S.st) paintSideBar();
  refreshShownTree();
  readChat();
  Unread.paint();
  Trail.visit();
  const peek = shown ? S.role : '', now = `${S.view}|${peek}`;
  if (now === shownAs) return;
  const peekMoved = peek !== shownAs.slice(shownAs.indexOf('|') + 1);
  shownAs = now;
  viewChanged(was, peekMoved);
}
function viewChanged(was, peekMoved) {
  if (!['ok', 'info'].includes(S.statusKind) && STATUS_ROLE[S.statusKind] !== 'fail') status('');
  if (was !== S.view && document.querySelector('.sg-box, .sg-note')) closeEditor();
  markCurrent();
  if (peekMoved) peekChanged();
  paintPrompt();
  if (S.st) { paintCard(); paintComposer(); }
}
const chatShown = () => shownPage('#page-chat');

function drag(e, set, rows = false) {
  e.preventDefault();
  const bar = e.currentTarget, cls = rows ? ['dragging', 'rows'] : ['dragging'];
  $('#app').classList.add(...cls);
  bar.classList?.add('active');
  const move = (ev) => set(ev.clientX, ev.clientY);
  const up = () => { $('#app').classList.remove(...cls); bar.classList?.remove('active'); removeEventListener('mousemove', move); removeEventListener('mouseup', up); setLayout(S.layout); };
  addEventListener('mousemove', move);
  addEventListener('mouseup', up);
}
const dragSide = (e) => { const r = e.currentTarget.previousElementSibling.getBoundingClientRect(), grip = e.clientX - r.right; drag(e, (x) => sideWidth(x - grip - r.left)); };
function sideWidth(w) {
  S.layout.sideWidth = Layout.sideWidth(w);
  document.documentElement.style.setProperty('--side-w', `${S.layout.sideWidth}px`);
}

function paintCards() {
  paintChatBadge();
}

const chatOf = (it) => { const n = it.type === 'you' || it.type === 'comment' ? it.to : it.from; return /^chat\d+$/.test(n || '') ? n : null; };
const SESSION_GROUPS = [['needs_you', 'Needs you'], ['review', 'Ready to review'], ['working', 'Working'], ['done', 'Done']];
const inGroups = (list) => SESSION_GROUPS.map(([id, label]) => [id, label, list.filter((s) => SessionStatus.groupOf(s) === id)]).filter(([, , rows]) => rows.length);
function chatRow(c) {
  const on = S.chatWith === c.name, unread = SessionStatus.unread(c);
  const ink = on ? (c.type === 'setup' ? 'text-on-primary-container' : 'text-on-secondary-container') : c.group === 'done' ? 'text-on-surface-variant' : 'text-on-surface';
  const setup = c.type === 'setup';
  return h('div', { role: 'listitem', draggable: 'true', 'data-chat': c.name, 'data-area': setup ? 'setup' : null, tabindex: '0', 'aria-current': on ? 'true' : null,
    class: `group/row state-layer m-0 flex h-8 w-full shrink-0 cursor-pointer items-center gap-2 rounded-medium pl-3 pr-1 text-left font-sans${on ? (setup ? ' bg-primary-container' : ' bg-secondary-container') : ''}` },
  SessionStatus.mark(c),
  h('span', { class: `min-w-0 flex-1 truncate ${unread ? 'text-label-large-emphasized' : 'text-label-large'} ${ink}`, text: c.ending ? `${c.label} (writing its handoff)` : c.label }),
  unread && h('span', { class: 'flex shrink-0 px-2' }, M3.unreadDot()),
  h('span', { class: `${on ? 'flex' : 'hidden group-hover/row:flex group-focus-within/row:flex'} shrink-0` },
    withId(M3.iconButton({ icon: 'more_vert', label: `More for ${c.label}` }), null, { 'data-row-menu': '', 'aria-haspopup': 'menu' })));
}
const openingRow = (label) => h('div', { role: 'status', 'data-opening': '', class: 'flex h-8 shrink-0 items-center gap-2 px-3 font-sans' },
  M3.loadingIndicator({ size: 20, label: `Opening ${label}` }), h('span', { class: 'min-w-0 flex-1 truncate text-label-large text-on-surface-variant', text: `Opening ${label}…` }));
function paintChats() {
  const groups = inGroups(S.team?.chats || []), first = groups[0]?.[2][0]?.name || null;
  if (S.team && !groups.some(([, , rows]) => rows.some((c) => c.name === S.chatWith)) && S.chatWith !== first) { S.chatWith = first; if (S.st) { paintItems(); paintCard(); paintTop(); paintNow(); paintComposer(); } }
  paintGoalCard();
  Island.follow();
  if (S.chatNaming) return;
  const why = groups.map(([, , rows]) => rows.map((c) => [SessionStatus.of(c), SessionStatus.unread(c)]));
  keyed($('#grp-chats'), [S.chatWith, groups, why, S.opening], () => (S.opening || groups.length > 0) && h('div', { class: 'flex flex-col gap-0.5 px-2 pb-3' },
    S.opening && openingRow(S.opening), groups.map(([id, label, rows]) => [h('div', { class: 'px-3 pb-0.5 pt-2 text-label-medium text-on-surface-variant', 'data-session-group': id, text: label }),
      h('div', { role: 'list', 'aria-label': label, class: 'flex flex-col gap-0.5' }, rows.map(chatRow))])));
  if (S.layout) paintTabs();
}
function renameChat(name) {
  const row = $(`#grp-chats [data-chat="${name}"]`), c = (S.team?.chats || []).find((x) => x.name === name), shown = row?.querySelector('.truncate');
  if (!c || !shown || S.chatNaming) return;
  S.chatNaming = name;
  const ask = Files.nameField({ label: `Rename ${c.label}`, name: c.label, keepEmpty: true, home: row,
    run: async (label) => { const r = await api.call('helper_rename', { name, label }); if (!r.ok) return { error: r.status }; await readTeam(); return r; },
    end: () => { S.chatNaming = null; ask.field.replaceWith(shown); paintChats(); } });
  shown.replaceWith(ask.field);
  row.after(ask.said);
  ask.start();
}
function pickChat(name, show = showChat) {
  S.openingShown = false;
  $('#page-chat > [data-loading]')?.remove();
  S.chatWith = name;
  paintChats();
  if (S.st) { paintItems(); paintCard(); paintTop(); paintNow(); paintComposer(); }
  readAsked();
  show();
}
async function pressChat(name) {
  S.chatWith = name;
  paintChats();
  await M3.painted();
  if (S.chatWith === name) pickChat(name);
}
const typeDefaults = (type) => ({ model: modelPick(type.model) || 'sonnet',
  effort: STEP_EFFORTS.some(([id]) => id === type.effort) ? type.effort : 'medium', code: !!type.may_change_code });
async function startChat(label, args) {
  S.opening = label;
  S.openingShown = true;
  paintChats();
  showChat();
  const started = AccountRow.startChat(args).then(async (r) => { if (r.ok) await readTeam(); return r; });
  const r = await M3.loadingOver($('#page-chat'), started, `Opening ${label}, a new Claude session…`).finally(() => { S.opening = null; });
  syncChatTab();
  paintChats();
  if (r.ok && S.openingShown) pickChat(r.name);
  return r;
}
function startChoices(docs, after) {
  const handoffs = docs.filter((d) => d.kind === 'handoff' && d.path)
    .sort((a, b) => String(b.updated_at || b.at).localeCompare(String(a.updated_at || a.at)));
  const same = handoffs.find((d) => after && (after === d.path || after.endsWith(`/${d.path}`)));
  return { from: same?.path || after || '',
    starts: [['', 'Nothing: start clean'], ...(after && !same ? [[after, after.split('/').pop()]] : []), ...handoffs.map((d) => [d.path, `${d.title} · ${hm(d.updated_at || d.at)}`])] };
}
async function settleParked(parked) {
  if (!parked) return;
  const decided = await api.call('parked_decide', { n: parked.n, text: parked.text, how: 'session' });
  if (decided && !decided.ok) say(decided);
  if (decided) reloadDock();
}
async function newChat(after, parked = null) {
  let type = null, go = null;
  const form = h('div', { class: 'flex flex-col gap-3' }, M3.loadingBlock('Reading the session types…'));
  const confirmed = askYes({ icon: 'add_comment', headline: 'New session', hook: 'chat-new', yes: 'Pick a type', ready: false, content: [(b) => { go = b; return form; }] });
  const [types, listed] = await Promise.all([sessionTypes(), api.call('taskdocs_list', {})]);
  if (!types.length) { form.replaceChildren(dialogText('The session types could not be read.')); return null; }
  const { from, starts } = startChoices(listed?.docs || [], after), pick = { type: '', ...typeDefaults({}), after: from };
  const field = (key, label, options, then, placeholder) => dialogDropdown(`chat-new-${key}`, { label, options, value: pick[key], placeholder, onChange: (v) => { pick[key] = v; then?.(); } });
  const name = dialogField('chat-new-name', { label: 'Name', maxlength: '40' });
  const goal = parked && dialogField('chat-new-goal', { label: 'Goal', value: parked.text, rows: 2, maxlength: '300' });
  const model = field('model', 'Model', modelOptions()), effort = field('effort', 'Effort', STEP_EFFORTS);
  const codeSwitch = withId(M3.switchControl({ selected: pick.code, label: 'May change code', onChange: (on) => { pick.code = on; } }), 'chat-new-code');
  const kind = field('type', 'Type', types.map((t) => [t.id, t.name, t.icon]), () => {
    type = types.find((t) => t.id === pick.type);
    Object.assign(pick, typeDefaults(type));
    model.value = pick.model;
    effort.value = pick.effort;
    if (codeSwitch.getAttribute('aria-checked') !== String(pick.code)) codeSwitch.click();
    const asked = pick.type;
    name.input.placeholder = '';
    api.call('session_name', { type: asked }).then((r) => { if (pick.type === asked && r?.ok) name.input.placeholder = r.name; });
    go.disabled = false;
    go.setLabel('Start session');
  }, 'Pick a type');
  const code = h('div', { class: 'flex items-center gap-3' }, codeSwitch, h('span', { class: 'text-body-large text-on-surface', text: 'May change code' }));
  form.replaceChildren(...[kind, goal, name, model, effort, code, starts.length > 1 && field('after', 'Start from', starts)].filter(Boolean));
  if (!await confirmed) return null;
  const label = name.input.value.trim() || name.input.placeholder;
  const goalText = goal ? goal.input.value.trim() : '';
  const r = await startChat(label || type.name, { model: pick.model, effort: pick.effort, type: type.id, code: pick.code ? 'on' : 'off', ...(pick.after ? { after: pick.after } : {}), ...(label ? { label } : {}),
    ...(goalText ? { goal: goalText } : {}) });
  if (!r.ok) return AccountRow.notStarted(r);
  if (r.status) status(r.status, 'bad');
  await settleParked(parked);
  return null;
}
async function sendHandoff(anchor, it) {
  const others = (S.team?.chats || []).filter((c) => c.name !== it.from && !c.ending);
  const give = async (c) => { const r = await api.call('handoff_give', { name: c.name, file: it.file }); say(r); if (r.ok) pickChat(c.name); };
  return M3.menu({ label: 'Send the handoff to', choices: true, items: [
    { label: 'New session…', value: 'new', onClick: () => newChat(it.file) },
    ...(others.length ? ['divider'] : []),
    ...others.map((c) => ({ label: `${c.label}, ${sessionLook(c)[1].toLowerCase()}`, disabled: c.state === 'stopped', value: `chat:${c.name}`, onClick: () => give(c) }))] }).open(anchor);
}
addChatItemType('handoff', (it) => {
  const label = it.label || it.from;
  const open = async () => {
    if (!tdDoc(it.doc)) { const d = await api.call('taskdocs_list', {}); if (d?.ok) TD.docs = d.docs; }
    return tdDoc(it.doc) ? openDoc(it.doc, true) : status('The handoff is not among the docs any more.', 'bad');
  };
  return { el: h('div', { class: 'item handoff rounded-large bg-surface-container-low px-3 py-2', 'data-at': it.at || null, 'data-handoff': it.doc || '' },
    M3.icon('move_up', { size: 20, cls: 'shrink-0 text-primary' }),
    h('div', { class: 'flex min-w-0 flex-1 flex-col' }, h('span', { class: 'text-title-small text-on-surface', text: `Handoff from ${label}` }),
      h('span', { class: 'text-body-small text-on-surface-variant', text: 'Read or edit it, then send it to a new session or a running one.' })),
    withId(M3.button({ label: 'Open', variant: 'text', icon: 'edit_document', onClick: open }), null, { 'data-handoff-open': '' }),
    withId(M3.button({ label: 'Send to…', variant: 'tonal', icon: 'send', onClick: (e) => sendHandoff(e.currentTarget, it) }), null, { 'data-handoff-send': '', 'aria-haspopup': 'menu' })) };
});
async function endChat(name) {
  const c = (S.team?.chats || []).find((x) => x.name === name);
  if (!c) return;
  let write = true;
  const box = M3.checkbox({ checked: true, label: 'Write the handoff before ending', onChange: (v) => { write = v; } });
  if (!await askYes({ icon: 'logout', headline: `End "${c.label}"?`, hook: 'chat-end', yes: 'End session',
    body: `The session ends for good and is not brought back. Its handoff is written to ${c.handoff}, which you can give to another session.`,
    content: [() => h('label', { class: 'flex cursor-pointer items-center gap-2 text-body-medium text-on-surface' }, box, 'Write the handoff before ending')] })) return;
  say(await api.call('helper_end', { name, handoff: write }));
  readTeam();
}
async function sessionToSend() {
  const chats = S.team?.chats || [];
  if (!chats.length) { status('Start a session with + in Sessions first.', 'bad'); return null; }
  if (S.chatWith && Layout.groupOf(S.layout, 'chat')) return S.chatWith;
  return pickOne({ headline: 'Send it to which session?', hook: 'session-pick', items: chats.map((c) => ({ id: c.name, label: c.label, icon: 'chat_bubble' })) });
}

function paintTeam() {
  paintNow();
  S.rows.forEach((r) => r.stepsRow && paintStepsRow(r));
  Statusbar.paintBar();
  paintUnanswered();
  const names = JSON.stringify(S.team?.names ?? null);
  if (names !== S.namesKey) { S.namesKey = names; paintTaskDocs(); }
  const changed = JSON.stringify(S.team?.changes ?? null);
  if (changed !== S.changedKey) { S.changedKey = changed; S.treeAllDue = true; refreshShownTree(); Scm.refreshCached(); }
  if (S.st) paintSideBar();
  paintCards();
  paintFixers();
  if (S.st) { paintTicks(); paintCard(); }
  paintTop();
  markCurrent();
  syncPeekTabs();
  if (S.role) paintPeek();
}

function markCurrent() {
  const file = shownPage('#view-diff') && S.diff && `${S.diff.repo}\n${S.diff.path}`;
  document.querySelectorAll('#side .scm-file').forEach((el) => el.classList.toggle('current', el.dataset.file === file));
  document.querySelectorAll('#side .card').forEach((el) => el.classList.toggle('current', !!S.role && el.dataset.role === S.role));
  for (const paint of ['paintTaskDocs', 'paintRulesSide', 'paintNoteKinds']) if (typeof globalThis[paint] === 'function') globalThis[paint]();
  dropStalePick();
}
const dropStalePick = () => { if (!document.querySelector('.sg-box') && typeof CSS !== 'undefined' && CSS.highlights) CSS.highlights.delete('sg-pick'); };
addEventListener('pointerdown', () => setTimeout(dropStalePick));

const secretKey = (s) => `${s.shared ? 'all' : 'one'}:${s.name}`;

const SECRET_LOOK = { missing: ['warn', 'missing'], expired: ['fail', 'expired'] };
async function paintSecrets() {
  const [list, st] = await Promise.all([api.secrets(), api.call('secrets_status', {}).catch(() => null)]);
  const state = Object.fromEntries((st?.ok ? st.secrets : []).map((s) => [s.name, s.status]));
  const missing = Object.keys(state).filter((n) => state[n] === 'missing' && !list.some((s) => s.name === n)).map((name) => ({ name, missing: true }));
  const rows = [...list, ...missing], look = (n) => SECRET_LOOK[state[n]];
  foldSum('secrets', list.length ? `${list.length} saved` : '', true, list.length);
  S.secretList = list;
  keyed($('#grp-secrets'), [rows, state], () => rows.map((s) => h('div', { class: `row secret${s.shared ? ' shared' : ''}${s.missing ? ' missing' : ''}`, title: `Sessions use it as $${s.name}`, 'data-key': s.missing ? null : secretKey(s) },
    M3.icon(s.missing ? 'key_off' : 'key', { size: 16, cls: 'mark' }), M3.pressMorph(h('button', { type: 'button', class: `grow cursor-pointer truncate border-0 bg-transparent p-0 text-left font-mono text-code ${s.missing ? 'text-on-surface-variant' : 'text-on-surface'}`, text: s.name,
      'aria-label': `${s.missing ? 'Add' : 'Replace'} ${s.name}`, onclick: () => openSecretForm(s) })),
    look(s.name) && M3.statusBadge({ role: look(s.name)[0], label: look(s.name)[1], icon: null, small: true }),
    s.shared && M3.tooltip(withId(M3.icon('public', { size: 16, cls: 'mark every-task' }), null, { role: 'img', 'aria-label': 'For every task' }), 'For every task'))));
}

function sealSecret(row, from) {
  if (!row) return;
  const dots = h('span', { class: 'shrink-0 font-mono text-code text-on-surface-variant', 'aria-hidden': 'true', text: '••••••••' });
  row.querySelector('button.grow').after(dots);
  M3.motion.into(from, row);
  M3.motion.keyIn(row.querySelector('.mark'));
  M3.motion.foldAway(dots);
}

function openSecretForm(row) {
  const said = dialogError('secret-error'), changed = () => { said.textContent = ''; uses.textContent = `Sessions use it as $${row?.name || name.input.value.trim() || 'NAME'}`; ready(); };
  const name = !row && dialogField('secret-name', { label: 'Name', mono: true, onInput: changed });
  const uses = h('p', { class: 'm-0 -mt-2 px-4 text-body-small text-on-surface-variant', id: 'secret-uses' });
  const value = dialogField('secret-value', { label: 'Value', mono: true, onInput: changed });
  Object.assign(value.input, { type: 'password', autocomplete: 'off' });
  let every = false;
  const scope = (!row || row.missing) && withId(M3.connectedGroup({ label: 'For', selected: 'one', options: [{ id: 'one', label: 'This task' }, { id: 'all', label: 'Every task' }], onChange: (id) => { every = id === 'all'; } }), 'secret-shared');
  const save = withId(M3.button({ label: row && !row.missing ? 'Replace' : 'Add', disabled: true, onClick: () => submit() }), 'secret-save');
  const drop = row && !row.missing && withId(M3.button({ label: 'Delete', variant: 'error', onClick: () => { d.closeDialog(); askDeleteSecret(row); } }), 'secret-delete', { class: 'mr-auto' });
  const ready = () => { save.disabled = !(value.input.value && (row || name.input.value.trim())); };
  const submit = async () => {
    const n = row ? row.name : name.input.value.trim();
    save.disabled = true;
    const r = await api.saveSecret(n, value.input.value, row && !row.missing ? !!row.shared : every);
    if (r.error) { said.textContent = r.error; ready(); return; }
    const from = d.panel.getBoundingClientRect();
    d.closeDialog();
    status(`Saved ${n}.`, 'ok');
    await paintSecrets();
    sealSecret($(`#grp-secrets [data-key="${CSS.escape(secretKey({ name: n, shared: row && !row.missing ? !!row.shared : every }))}"]`), from);
  };
  const d = M3.dialog({ icon: 'key', headline: row ? `${row.missing ? 'Add' : 'Replace'} ${row.name}` : 'Add a secret', onClose: () => d.remove(),
    actions: [drop, M3.button({ label: 'Cancel', variant: 'text', onClick: () => d.closeDialog() }), save].filter(Boolean) });
  changed();
  d.panel.lastChild.before(h('div', { class: 'flex flex-col gap-3' }, name, name && uses, value, !name && uses,
    scope && h('div', { class: 'flex flex-col gap-1.5 text-label-medium text-on-surface-variant' }, 'For', scope), said));
  d.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.target.closest('button')) { e.preventDefault(); save.click(); } });
  withId(d.panel, 'secret-box');
  d.openDialog();
  (name || value).input.focus();
}

async function askDeleteSecret(s) {
  const yes = await M3.choose({ icon: 'delete', headline: `Delete ${s.name}?`,
    body: `Used by ${s.shared ? 'every task' : 'this task'}.${s.stuck ? ' It could not be moved to the keyring.' : ''}`,
    choices: [{ label: 'Cancel', variant: 'text', value: false }, { label: 'Delete', variant: 'error', value: true }] });
  if (yes) await deleteSecret(s);
}

async function deleteSecret(s) {
  await api.removeSecret(s.name, s.shared);
  status(`Deleted the secret ${s.name}${s.shared ? ' for every task' : ''}.`, 'ok');
  return paintSecrets();
}

const dialogField = (id, options) => {
  const f = M3.textField({ variant: 'filled', ...options });
  f.input.id = id;
  return f;
};
const dialogDropdown = (id, options) => withId(M3.dropdown({ variant: 'filled', ...options }), id);
const dialogError = (id) => h('div', { id, role: 'alert', class: 'text-body-small text-error empty:hidden' });

const VIEWS = {
  chat: { scroll: '#chat', find: () => S.finds.chat },
  diff: { page: (way) => Docs.page(way), find: () => Docs.find() },
  pad: { scroll: '#pad-body', find: () => S.finds.pad },
  file: { scroll: '#file-body .fv-body', page: (way) => Docs.page(way), find: () => Docs.find() || S.fileFind },
  settings: { scroll: '#view-settings' },
  peek: { scroll: '#peek-screen' },
};

function go(view, { role = null } = {}) {
  if (view === 'settings') openTab({ kind: 'settings', key: 'settings' });
  else if (view === 'pad') { if (S.view !== 'pad') openTab({ kind: 'note', key: 'note:', id: '' }); }
  else if (view === 'peek') openSession(role);
  else setLayout(withChat(S.layout));
  return true;
}
const back = () => go('chat');

function refreshTree() {
  if (!S.filesTree || !(S.treeAllDue || S.treeDue.size)) return;
  const paths = S.treeAllDue ? undefined : [...S.treeDue];
  S.treeAllDue = false;
  S.treeDue.clear();
  S.filesTree.refresh(paths);
}
const refreshShownTree = () => $('#grp-files').checkVisibility() && refreshTree();

async function filesLevel(sub, first = false) {
  const r = await api.call('files_list', { sub, compact: prefs.compactFolders, first });
  if (!sub) Panes.said('files', r.error);
  if (r.error) throw new Error(r.error);
  return r;
}

function held(kind) {
  const key = `${kind}:${S.info?.folder || ''}`;
  if (!S.held[key]) try { S.held[key] = JSON.parse(localStorage.getItem(key) || '[]'); } catch { S.held[key] = []; }
  return S.held[key];
}
function saveHeld(kind) {
  try { localStorage.setItem(`${kind}:${S.info?.folder || ''}`, JSON.stringify(held(kind))); } catch {}
  if (kind === 'review') paintDiffHead(); else paintSuggest();
}
function unhold(kind, items) {
  const list = held(kind);
  for (const c of items) if (list.includes(c)) list.splice(list.indexOf(c), 1);
  saveHeld(kind);
}
const review = () => held('review');
const sameLine = (c, where, l) => c.where === where && c.n === l.n && !!c.before === !!l.before;
function addComment(p, comment) {
  review().push({ where: p.where, n: p.n, before: !!p.before, text: p.text, comment });
  saveHeld('review');
}
function commentBox(placeholder, ok, onAdd, top = null) {
  const box = h('textarea', { class: 'rv-in', rows: 3, placeholder });
  const add = () => { const text = box.value.trim(); if (!text) return box.focus(); return onAdd(text); };
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); add(); } });
  return h('div', { class: 'rv-edit' }, top, box, h('div', { class: 'rv-btns' },
    withId(M3.button({ label: 'Cancel', variant: 'text', onClick: closeEditor }), null, { title: 'Cancel (Esc)', 'data-act': 'cancel' }),
    withId(M3.button({ label: ok, onClick: add }), null, { title: `${ok} (Enter)`, class: 'rv-ok' })));
}

function savedCard(text, on, cls = '') {
  const words = h('div', { class: 'rv-text md', title: 'Click to edit', onclick: (e) => { if (!e.target.closest('.link')) edit(); } },
    MD.markdown(text).map((n) => Files.dom(n)));
  const box = h('textarea', { class: 'rv-in', rows: 3, 'aria-label': 'Your comment' });
  const btn = (act, label, onclick, variant = 'outlined', icon) => withId(M3.button({ label, variant, icon, onClick: onclick }), null, { 'data-act': act, class: act === 'save' ? 'rv-ok' : null });
  const save = btn('save', 'Save', () => { const t = box.value.trim(); if (t && t !== text) on.save(t); }, 'filled');
  const editBtn = btn('edit', 'Edit', () => edit(), 'outlined', 'edit');
  const plain = [btn('cancel', 'Cancel', () => on.close()), editBtn, btn('delete', 'Delete', () => ask(true), 'error', 'delete'), save];
  const foot = h('div', { class: 'rv-btns' });
  const ask = (yes) => foot.replaceChildren(...(yes ? [h('span', { class: 'rv-ask', text: 'Delete this comment?' }), btn('cancel', 'Cancel', () => ask(false)), btn('delete', 'Yes, delete', () => on.remove(), 'error', 'delete')] : plain));
  function edit() {
    if (!box.isConnected) { box.value = text; words.replaceWith(box); editBtn.disabled = true; }
    box.focus();
  }
  save.disabled = true;
  box.addEventListener('input', () => { save.disabled = !box.value.trim() || box.value.trim() === text; });
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); save.click(); }
    else if (e.key === 'Escape') { e.stopPropagation(); on.close(); }
  });
  ask(false);
  return h('div', { class: `rv-card ${cls}`.trim() }, words, foot);
}

function closeEditor() {
  Docs.closeComment();
  document.querySelectorAll('.sg-box, .sg-note').forEach((x) => x.remove());
  if (typeof CSS !== 'undefined' && CSS.highlights) CSS.highlights.delete('sg-pick');
}

const toggleSide = (show) => setLayout({ ...S.layout, sideOpen: show ?? !S.layout.sideOpen });

function showChart(box) {
  $('#viewer-box').replaceChildren(...[...box.children].map((el) => el.cloneNode(true)));
  $('#viewer').hidden = false;
}

function waitingItems() {
  const lightRow = (find, head = (r) => r.head) => () => { back(); const row = find(); if (row) lightUp(head(row), 'start'); };
  return [
    ...waitingPerms().map((p) => ({ key: `perm:${p.id}`, perm: p, glyph: 'key', role: 'warn', title: `${roleName(p.role)} asks permission`, detail: p.what,
      go: lightRow(() => S.rows.find((r) => r.permRow && r.it.id === p.id), (r) => r.permRow.head) })),
    ...(S.st?.waiting || []).map((q) => ({ key: `Q${q}`, glyph: 'help', role: 'warn', title: `Question ${q}`, detail: S.st.asks[q]?.question || '',
      chat: chatOf(S.st.items.findLast((it) => it.q === q) || {}),
      go: () => {
        lightRow(() => [...S.rows].reverse().find((r) => r.head && r.it.q === q))();
        if (!document.querySelector(`.answer-form[data-q="${q}"]`)) answerInBox(q);
      } })),
    ...waitingCards().map((c) => ({ key: `card:${c.id}.${c.version}`, glyph: 'task_alt', role: 'info', title: `Approval card ${c.id}`, detail: c.title || '',
      go: lightRow(() => S.rows.find((r) => r.cardRow && r.it.card === c.id && r.it.version === c.version), (r) => r.cardRow.head) })),
    ...rolesAtPrompt().map((r) => ({ key: `prompt:${r}`, glyph: 'hourglass_top', role: 'warn', title: `${roleName(r)} waits for your answer`, detail: 'Its question is in its chat', go: () => pickChat(r) })),
  ];
}

function goWaiting() {
  const first = waitingItems()[0];
  if (first) first.go(); else status('Nothing waits for you.', 'ok');
}

function page(way) {
  if (VIEWS[S.view]?.page?.(way)) return;
  const box = VIEWS[S.view]?.scroll && $(VIEWS[S.view].scroll);
  box?.scrollBy({ top: way * box.clientHeight * 0.9, behavior: 'smooth' });
}

const overlay = () => (!$('#viewer').hidden ? $('#viewer') : null);
function keepTabInside(e, box) {
  const stops = [...box.querySelectorAll('button, input, select, textarea, [tabindex="0"]')].filter((x) => !x.disabled && x.getClientRects().length);
  const at = stops.indexOf(document.activeElement), next = stops[(at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length];
  e.preventDefault();
  if (at < 0) (stops[0] || box).focus(); else next.focus();
}

const KEY_NAMES = { Backquote: '`', Backslash: '\\', Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: '\'', BracketLeft: '[', BracketRight: ']',
  Minus: '-', Equal: '=', ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
function keyOf(e) {
  const c = e.code || '', name = KEY_NAMES[c] || (/^(Key|Digit)./.test(c) ? c.at(-1) : c || e.key);
  return [(e.ctrlKey || e.metaKey) && 'ctrl', e.shiftKey && 'shift', e.altKey && 'alt', name.toLowerCase()].filter(Boolean).join('+');
}
const commandOf = (e) => KEYS.find((k) => k[2] && k[0] === keyOf(e));
function passKey(e) {
  const c = commandOf(e);
  if (!['terminal', 'commands'].includes(c?.[2])) return false;
  c[3]();
  return true;
}
function stepTab(by) {
  const g = Layout.group(S.layout, S.layout.focus), i = g.tabs.findIndex((t) => t.key === g.active);
  if (i < 0) return;
  showTab(g.tabs[(i + by + g.tabs.length) % g.tabs.length].key);
  Docs.focus();
}
function focusGroup(n) {
  const id = Layout.nth(S.layout, n);
  if (id) { setLayout({ ...S.layout, focus: id }); Docs.focus(); }
}
const showSidePart = (activity) => setLayout({ ...S.layout, activity, sideOpen: true });
function refreshHere() {
  if (activeTab()?.kind === 'board') return Panes.reload('tasks');
  const b = [...document.querySelectorAll('#side :is([data-refresh], [data-reloads])')].find((x) => x.getClientRects().length);
  if (b?.dataset.reloads) return Panes.reload(b.dataset.reloads);
  return b ? b.click() : false;
}

function closeTopmost() {
  if (S.view === 'pad-new') Tabs.close(PAD_NEW);
  else if (!$('#viewer').hidden) $('#viewer').hidden = true;
  else if (paneShown()) setPane(false);
  else if (document.querySelector('.rv-edit, .sg-note')) closeEditor();
  else return false;
  return true;
}

function onKey(e) {
  if (document.querySelector('dialog[open]')) return null;
  const over = overlay();
  if (over && e.key === 'Tab') return keepTabInside(e, over);
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('[role="button"], [data-term]')) { e.preventDefault(); return e.target.click(); }
  const command = e.ctrlKey || e.metaKey, empty = !msg.value, bound = commandOf(e);
  if (bound && !over && bound[3]() !== false) return e.preventDefault();
  if (e.key === 'Escape') { if (!closeTopmost()) return null; }
  else if (e.key === 'PageUp' || e.key === 'PageDown') page(e.key === 'PageUp' ? -1 : 1);
  else if (command && empty && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && S.layout.sideOpen) { sideWidth(S.layout.sideWidth + (e.key === 'ArrowLeft' ? -16 : 16)); setLayout(S.layout); }
  else return onInputKey(e, empty);
  return e.preventDefault();
}

function typesInChat(e) {
  const letter = e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey;
  return letter && !overlay() && S.view === 'chat' && !e.target.closest?.('textarea, input, select, button, a[href], [tabindex]:not([tabindex="-1"]), .monaco-editor, .menu, #panel');
}
function onInputKey(e, empty) {
  if (e.target !== msg) {
    if (!typesInChat(e)) return;
    msg.focus();
  }
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!e.repeat) submit(); return; }
  stepHistory(e, empty);
}
function stepHistory(e, empty) {
  const atHistory = S.histPos < S.history.length ? msg.value === S.history[S.histPos] : empty;
  if (atHistory && e.key === 'ArrowUp' && S.histPos > 0) {
    e.preventDefault();
    msg.value = S.history[--S.histPos];
    sendReady();
  } else if (atHistory && e.key === 'ArrowDown' && S.histPos < S.history.length) {
    e.preventDefault();
    msg.value = S.history[++S.histPos] || '';
    sendReady();
  }
}

function wire() {
  document.addEventListener('keydown', onKey);
  for (const part of [wirePad, wireSkills, wirePeek, wireComposer, wireSuggest, wireShell]) part();
  $('#new-hint').addEventListener('click', () => toBottom());
  let lastTop = 0;
  $('#chat').addEventListener('scroll', () => {
    const chat = $('#chat');
    if (atBottom(chat)) S.stick = true;
    else if (chat.scrollTop < lastTop) S.stick = false;
    lastTop = chat.scrollTop;
    markEnd();
    paintNewHint(false);
  });
  const pin = new ResizeObserver(() => chatShown() && (S.stick || atBottom($('#chat'))) && followChat());
  for (const el of ['#chat', '#items', '#pending', '#working']) pin.observe($(el));
  $('#viewer').addEventListener('click', () => { $('#viewer').hidden = true; });
  $('#resizer').addEventListener('mousedown', dragSide);
  $('#resizer').addEventListener('dblclick', () => { sideWidth(Layout.SIDE.start); setLayout(S.layout); });
  $('#working-wave').append(M3.wavyProgress({ label: 'Working' }));
  $('#grp-chats').addEventListener('click', (e) => {
    const more = e.target.closest('[data-row-menu]');
    if (more) M3.menu({ label: 'Actions', items: sessionItems(more.closest('[data-chat]')).filter(Boolean) }).open(more);
  });
  M3.onPress($('#grp-chats'), (e) => { const row = e.target.closest('[data-chat]'); if (row && !e.target.closest('input, [data-row-menu]')) pressChat(row.dataset.chat); });
  $('#grp-chats').addEventListener('dblclick', (e) => { const row = e.target.closest('[data-chat]'); if (row && e.target.closest('.truncate')) renameChat(row.dataset.chat); });
  $('#grp-chats').addEventListener('keydown', (e) => {
    const row = e.target.closest?.('[data-chat]');
    if (!row || e.target !== row) return;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pickChat(row.dataset.chat); }
    if (e.key === 'F2') { e.preventDefault(); renameChat(row.dataset.chat); }
  });
  $('#items').addEventListener('click', (e) => { const b = e.target.closest('[data-pin]'), c = e.target.closest('.note-picture'); if (b) pinNote(b.dataset.pin); else if (c) showChart(c); });
  S.finds = { pad: Files.finder($('#pad-body')), chat: Files.finder($('#items')) };
  $('#view-pad .fv-float').append(S.finds.pad.bar);
  $('#chat-find').append(S.finds.chat.bar);
  S.filesTree = Files.tree($('#grp-files'), {
    load: filesLevel, onOpen: (path, e) => openFile(path, null, null, howOpened(e, 'side')), onOpenMany: openFiles, onMenu: fileMenu, onMove: dropFile, onRename: renameFile,
  });
  S.filesTree.comments(openUnder);
  api.files.onChanged((paths) => { paths.forEach((p) => S.treeDue.add(p)); refreshShownTree(); diskChanged(paths); Scm.changed(); });
  addEventListener('sloth:scm-updated', () => { refreshTeam(true); refreshDiffs(); });
  addEventListener('sloth:scm-refresh-needed', () => { refreshTree(); Scm.refresh().finally(Scm.refreshed); });
  document.querySelectorAll('.group').forEach(wireFold);
  document.querySelectorAll('button.add[title], button.icon-btn[title]').forEach((b) => M3.tooltip(b, b.title));
  M3.pressShapes(':is(.icon-btn, button.add, .pin, .tiny, button.crumb, .chip .remove):not(:disabled)');
  Panes.reloads('files', () => S.filesTree.refresh());
  Panes.reloads('team', refreshTeam);
  const follow = (e) => {
    const linked = e.target.closest?.('[data-href]'), term = e.target.closest?.('[data-term]'), note = e.target.closest?.('[data-fn]');
    if (linked) { e.preventDefault(); openLink(linked.dataset.href, howOpened(e)); }
    else if (term) { const [word, meaning] = S.st.terms[Number(term.dataset.term)]; status([h('b', { text: `${word}: ` }), meaning]); }
    else if (note) { e.preventDefault(); footnote(note); }
  };
  document.addEventListener('click', follow);
  document.addEventListener('keydown', (e) => e.key === 'Enter' && (e.target.dataset?.href || e.target.dataset?.fn) && follow(e));
  document.addEventListener('mouseup', (e) => {
    const sel = String(getSelection()).trim();
    if (sel && e.target.closest?.('#chat, .view-file, #view-pad, #build-pin') && !e.target.closest('textarea, input, .monaco-editor')) api.copy(sel);
  });

}

async function start() {
  api.onAsk({ leave: () => Docs.leaveOk(), rest: () => Rest.ready(), give: (gid, key) => release(gid, key), folder: () => Folders.dropTabs() });
  S.info = await api.info();
  buildShell();
  document.body.classList.toggle('torn', !!TORN);
  if (TORN) S.chatWith = JSON.parse(TORN).who || null;
  S.layout = TORN ? Layout.layoutOf({ groups: [{ id: 'g1', tabs: [JSON.parse(TORN)] }] })
    : S.info.draft && !Rest.woke ? StartPage.layout() : Layout.layoutOf(prefs.layout[S.info.issue], { activity: prefs.sideTab?.[S.info.issue], sideOpen: prefs.side, sideWidth: prefs.sideW });
  wire();
  applyLayout();
  Board.reopen();
  Rest.start(S.info.restAfter);
  refreshTasks();
  let peekChangeTimer;
  const cameBack = () => {
    if (document.hidden) return;
    S.router.mark('tasks', 'team');
    S.router.cameBack();
    S.filesTree.refresh();
    paintSecrets();
    readChat();
    if (S.st) S.rows.forEach((r) => r.head && paintHead(r));
  };
  S.router = Refresh.router({ run: (name) => { ROUTE_RUNS[name](); if (name === 'taskdocs') repaintSessions(); }, shown: () => !document.hidden });
  api.onChanged((paths) => { S.router.changed(paths); Island.changed(paths); });
  api.onSaid(drawSaid);
  api.onTasksChanged(() => refreshTasks());
  api.onTerminalsChanged((t) => {
    if (t.status === 'working') forgetStop(t.name.slice(S.info.issue.length + 1));
    S.router.mark(Refresh.forTerminal(t, S.info.issue));
  });
  await refreshState();
  refreshTeam();
  Statusbar.readPulls();
  syncShells();
  if (!Rest.woke) bringSessionsBack();
  readModels();
  paintSecrets();
  api.term.onData(() => {
    clearTimeout(peekChangeTimer);
    peekChangeTimer = setTimeout(refreshPeek, 150);
  });
  addEventListener('visibilitychange', cameBack);
  addEventListener('focus', cameBack);
}
const refreshAsking = () => { refreshTasks(); refreshState(); refreshTeam(true); };
const refreshWorking = () => { refreshTeam(true); S.router.mark('tasks'); };
const ROUTE_RUNS = {
  asking: refreshAsking,
  cards: () => { refreshState(); dispatchEvent(new Event('sloth:cards-changed')); },
  group: () => [refreshTasks, refreshState, refreshTeam, refreshPeek].forEach((f) => f()),
  tasks: () => refreshTasks(),
  team: () => refreshTeam(),
  terminals: () => { syncShells(); refreshTeam(); },
  steps: () => refreshState(),
  working: refreshWorking,
  stopped: refreshWorking,
  comments: () => once('comments', refreshComments),
  taskdocs: () => once('taskdocs', refreshTaskDocs),
  db: () => { ROUTE_RUNS.group(); ROUTE_RUNS.taskdocs(); repaintSessions(); paintSecrets(); },
};

window.__debug = () => ({ v: msg.value, since: Date.now() - S.promptSince, id: S.promptId, peek: S.peek?.prompt?.id, view: S.view, role: S.role,
  active: document.activeElement.id || document.activeElement.tagName, status: S.statusKind, says: $('#status').textContent, card: [S.cardMode, Date.now() - S.cardSince] });

addEventListener('DOMContentLoaded', start);
