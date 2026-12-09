'use strict';
const api = window.sloth;
const { markdown, inline, ansi, markColour, onLight, hm, firstChange } = window.MD;
const $ = (s) => document.querySelector(s);
const moveInto = (host, el, before = null) => (el.isConnected && host.isConnected && host.moveBefore ? host.moveBefore(el, before) : host.insertBefore(el, before));
const msg = $('#msg');

const warnIcon = () => M3.icon('warning', { size: 16 });
const STATES = { working: ['●', 'running'], idle: ['○', 'idle'], waiting: ['●', 'asks you'], stopped: ['●', 'stopped'] };
const CARD_STATES = { waiting: ['pending', 'waiting for you'], approved: ['check_circle', 'Approved'], used: ['check_circle', 'Approved and done'], change: ['edit', 'Change asked'],
  rejected: ['cancel', 'Rejected'], replaced: ['history', 'Replaced'], invalid: ['error', 'Not a valid card'] };
const SETTLE_MS = 700;
const KEYS = [
  ['Enter', 'send · Shift+Enter: new line'],
  ['Paste, drop or the +', 'attach files'],
  ['↑ / ↓', 'bring back something you sent'],
  ['ctrl+shift+p', 'Show all commands', 'commands', () => Palette.open('>')],
  ['ctrl+p', 'Go to file', 'quickOpen', () => Palette.open('')],
  ['ctrl+`', 'Toggle the terminal', 'terminal', () => toggleTerminal()],
  ['ctrl+j', 'Toggle the panel', 'panel', () => Panel.toggle()],
  ['ctrl+b', 'Toggle the side bar', 'sideBar', () => toggleSide()],
  ['ctrl+alt+i', 'Show Chat', 'chat', () => showChat()],
  ['ctrl+shift+e', 'Show Explorer', 'explorer', () => showSidePart('code')],
  ['ctrl+shift+f', 'Search in files', 'search', () => focusSearch()],
  ['ctrl+shift+g', 'Show Source Control', 'scm', () => showSidePart('scm')],
  ['ctrl+a', 'Select all of the page', 'selectAll', () => selectPage()],
  ['ctrl+f', 'Find in the page', 'find', () => { const box = VIEWS[S.view]?.find?.(); return box ? box.focus() : false; }],
  ['ctrl+s', 'Save the file', 'save', () => S.view === 'file' && save()],
  ['ctrl+w', 'Close the tab', 'closeTab', () => { const tab = activeTab(); if (tab) closeTab(tab.key); Docs.focus(); }],
  ['ctrl+shift+t', 'Reopen the closed tab', 'reopenTab', () => closedTabs.length > 0 && openTab(closedTabs.pop())],
  ['ctrl+tab', 'Open the tab shown before', 'recentTab', () => { showTab(Layout.recent(S.layout, false)); Docs.focus(); }],
  ['ctrl+shift+tab', 'Open the tab shown before, the other way', 'recentTabBack', () => { showTab(Layout.recent(S.layout, true)); Docs.focus(); }],
  ['ctrl+pagedown', 'Open the next tab', 'nextTab', () => stepTab(1)],
  ['ctrl+pageup', 'Open the previous tab', 'previousTab', () => stepTab(-1)],
  ['ctrl+\\', 'Split: the tab in a new group at the right', 'split', () => { const tab = activeTab(); return tab ? splitTab(S.layout.focus, tab.key, 'right') : false; }],
  ['ctrl+1', 'Focus the first group', 'group1', () => focusGroup(1)],
  ['ctrl+2', 'Focus the second group', 'group2', () => focusGroup(2)],
  ['ctrl+3', 'Focus the third group', 'group3', () => focusGroup(3)],
  ['ctrl+,', 'Open settings', 'settings', () => Settings.open()],
  ['ctrl+g', 'Jump to what waits for you', 'waiting', () => goWaiting()],
  ['ctrl+l', 'Show links', 'links', () => toggleLinks()],
  ['f1', 'Open Help at the page for the part in focus (? in an empty message box shows these keys)', 'help', () => openHelp(helpPageInFocus(), null, { fallback: true })],
  ['click', 'open a file, a change or a session as a tab; Chat, the first sidebar tab, opens the chat again'],
  ['1, 2, 3', 'pick that answer'],
  ['PgUp / PgDn', 'scroll'],
  ['ctrl + / − / 0', 'larger, smaller or normal text'],
];

const S = {
  info: null, st: null, team: null,
  view: 'chat', role: null, diff: null, peek: null,
  rows: [],
  mode: { vibe: false, level: 'hands', agreed_at: null, always: [] }, autoTried: {},
  planRowOpen: {}, stepShown: null, stepOpen: false, planKey: null, planSince: 0, promptId: null, promptSince: 0,
  announced: null, linksOpen: false, stick: true, statusKind: '',
  cardKey: null, cardSince: 0, cardMode: null,
  padId: null, padEdit: null, padFiles: [], padText: null, restartAsk: null, terms: new Map(), termFocus: null, termsShown: [], tasks: [], taskAsk: null, taskPage: 0, newFolder: null,
  attachments: [], history: [], histPos: 0, busy: {}, again: {}, stateAsked: 0, stateShown: 0, peekAsked: 0, teamAsked: 0, statusOf: null,
  held: {}, chatWith: 'sloth',
  noticeHidden: {},
  doc: null, fileFind: null, finds: null, filesTree: null, changedKey: null,
};
const prefs = Object.assign({ side: false, sideW: 300, folded: {}, foldedRoles: {}, foldedDirs: {}, split: true, layout: {}, compactFolders: true }, (() => {
  try { return JSON.parse(localStorage.getItem('sloth-prefs')) || {}; } catch { return {}; }
})());
const savePrefs = () => { try { localStorage.setItem('sloth-prefs', JSON.stringify(prefs)); } catch {} };

const { h, link, dom } = Files;
function cssHex(name) {
  const probe = document.body.appendChild(h('i', { style: { color: `var(--${name})` } }));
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
const md = (text) => markdown(text).map((node) => dom(node, withMeaning));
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
function sideList(el, { items, selected = null, label, onPick, empty = null }) {
  keyed(el, [items, selected, empty?.outerHTML], () => (items.length ? M3.list({ items, selected, label, onSelect: onPick }) : empty));
}
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const capital = (word) => word.charAt(0).toUpperCase() + word.slice(1);
const pointer = (part) => { const [where, line] = part.split('#L');
  if (part.startsWith('file:')) return [h('span', { class: 'fileref', 'data-path': where.slice(5), 'data-line': line || '1' }, part)];
  return /^(doc|comment):/.test(part) ? [h('span', { class: 'ref', 'data-ref': part }, part)] : inline(part).map((n) => dom(n)); };
const stepNumber = (role) => /^step(\d+)$/.exec(role || '')?.[1];
const roleName = (role) => S.team?.team?.[role]?.label || S.team?.chats?.find((c) => c.name === role)?.label || (stepNumber(role) ? `Step ${stepNumber(role)}` : capital(role));
const roleSource = (role) => (stepNumber(role) ? [S.team?.team?.[role]?.step_name, `Step ${stepNumber(role)}`].filter(Boolean).join(' · ')
  : S.team?.chats?.find((c) => c.name === role)?.label || capital(role));
const atBottom = (el) => { const last = $('#pending').lastElementChild || $('#items').lastElementChild;
  return el.scrollHeight - el.scrollTop - el.clientHeight < 24 || (!!last && last.getBoundingClientRect().bottom <= el.getBoundingClientRect().bottom); };
const rolesAtPrompt = () => Object.entries(S.team?.team || {}).filter(([, t]) => t.state === 'waiting').map(([r]) => r);
const watchingSession = () => !!S.role;
const isSession = (role) => !!S.team?.team?.[role];
const waitingCards = () => (S.st?.cards || []).filter((c) => c.state === 'waiting' && c.newest);
const waitingPerms = () => (S.st?.perms || []).filter((p) => p.state === 'waiting');

function iconBtn(name, data, label) {
  const { class: cls = 'icon-btn', disabled, ...rest } = data;
  const b = M3.iconButton({ icon: name, label, disabled });
  b.classList.add(...cls.split(' '));
  for (const [k, v] of Object.entries(rest)) if (k.startsWith('on')) b.addEventListener(k.slice(2), v); else if (v != null && v !== false) b.setAttribute(k, v);
  return b;
}
function confirmBtns(yes, yesData, noData) {
  const b = iconBtn('check', yesData, yes);
  b.classList.add('danger');
  return [b, iconBtn('close', noData, 'No, keep it as it is')];
}

function wireFold(g) {
  const name = g.dataset.group, fold = g.querySelector('.fold');
  if (!fold) return;
  const show = () => { fold.setAttribute('aria-expanded', String(!prefs.folded[name])); g.classList.toggle('is-folded', !!prefs.folded[name]); };
  show();
  fold.addEventListener('click', () => { prefs.folded[name] = !prefs.folded[name]; show(); savePrefs(); if (S.st) paintSideBar(); });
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
  S.statusOf = null;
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
  if (said && role !== 'fail') statusTimer = setTimeout(() => M3.motion.fadeOut(el).then(() => { if (el.title === said) status(''); }), action?.ms || 3000);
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
  const asked = ++S.stateAsked;
  const r = await api.call('state', { since: force ? null : S.st?.stamp || null });
  if (asked < S.stateShown) return;
  S.stateShown = asked;
  if (r.error) { status(`Could not read the group: ${r.error}`, 'bad'); return; }
  const mode = await api.mode.get();
  const moved = JSON.stringify(mode) !== JSON.stringify(S.mode);
  S.mode = mode;
  if (r.same) { if (moved && S.st) { paintMode(); paintCard(); } return; }
  S.st = r;
  paintState();
  announceWaiting();
}

const refreshTeam = (cachedGit = false) => {
  if (!cachedGit) S.teamGit = true;
  return once('team', readTeam);
};
const readTeam = async () => {
  const git = S.teamGit;
  S.teamGit = false;
  const asked = ++S.teamAsked, r = await api.call('team', { cached_git: !git });
  Panes.said('team', r.error);
  if (r.error) return status(`Could not read the team: ${r.error}`, 'bad');
  S.team = r;
  if (S.statusOf && asked > S.statusOf.after && !rolesAtPrompt().includes(S.statusOf.role)) status('');
  paintTeam();
  paintChats();
  return announceWaiting();
};

const refreshPeek = () => once('peek', async () => {
  const role = S.role, asked = S.peekAsked;
  if (!watchingSession() || !isSession(role)) return null;
  const r = await api.call('peek', { role });
  if (asked !== S.peekAsked) return null;
  if (r.error) return status(`Could not read the ${role}'s screen: ${r.error}`, 'bad');
  S.peek = r.lines.length || S.peek?.role !== role ? { ...r, role } : { ...S.peek, prompt: null };
  return paintPeek();
});

function paintTop() {
  const st = S.st;
  if (!st) return;
  document.title = `${S.info?.app || 'ai_sloth'} · ${st.name}`;
  paintCommandCenter();
  const mine = (r) => chatOf({ from: r }) === S.chatWith, sloth = S.chatWith === 'sloth';
  const roles = stepList() ? [] : rolesAtPrompt().filter(mine);
  const restart = { ai_sloth: `${S.info?.app || 'ai_sloth'} resume ${st.name}`, 'ai-plier': 'ai-plier (in its folder)' }[st.brand] || `claude-group resume ${st.issue}`;
  const notices = Object.entries(S.team?.team || {}).filter(([r, m]) => mine(r) && m.notice && S.noticeHidden[`${st.issue}:${r}`] !== m.notice).map(([r, m]) => [r, m.notice]);
  const stepWorking = Object.values(S.team?.team || {}).some((m) => m.step && m.state === 'working');
  keyed($('#alerts'), [sloth, roles, S.team?.ok, S.team?.team?.coordinator?.state, stepWorking, roleName('coordinator'), !S.team, restart, notices, st.settings_problem, S.restartAsk], () => [
    st.settings_problem ? h('div', { class: 'alert-amber flex items-center gap-1', title: 'ai_sloth settings says where the settings file is and what it may hold' }, warnIcon(), `A setting cannot be used, so the usual steps and side bar show. ${st.settings_problem}`) : null,
    notices.map(([r, notice]) => h('div', { class: 'alert-amber flex items-center gap-1', 'data-notice': r }, warnIcon(), h('span', { class: 'min-w-0 flex-1', text: `The ${r}'s own screen says: ${notice}` }),
      M3.iconButton({ icon: 'close', label: 'Hide this warning', onClick: () => { S.noticeHidden[`${st.issue}:${r}`] = notice; paintTop(); } }))),
    roles.map((r) => M3.tooltip(withId(M3.statusChip({ role: 'warn', label: `The ${r} waits for your answer.`, onClick: () => showPeek(r) }), null, { class: 'self-start' }), 'Click to see it')),
    !S.team ? teamNotice('alert-dim', 'hourglass_empty', 'Checking the team…')
      : !S.team.ok ? teamNotice('alert-red', 'error', 'The sessions cannot be reached: the team\'s state is unknown and lines cannot be sent.')
        : sloth && S.team.team.coordinator?.state === 'stopped' && !stepWorking && stoppedNotice(st.brand, restart),
  ]);
}

const teamNotice = (cls, glyph, words, ...end) => h('div', { class: `${cls} flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 rounded-large bg-surface-container-high py-2 pl-4 pr-2 font-sans text-body-medium text-on-surface` },
  M3.icon(glyph, { size: 20, cls: 'shrink-0' }), h('span', { class: 'min-w-0 flex-1', text: words }), ...end);
function stoppedNotice(brand, restart) {
  const who = roleName('coordinator');
  if (S.restartAsk?.role === 'coordinator') return teamNotice('alert-red', 'restart_alt', `Restart ${who}? It keeps its history.`,
    withId(M3.button({ label: 'Cancel', variant: 'text', size: 32, onClick: () => restartCoordinator(false) }), null, { 'data-restart': 'no' }),
    withId(M3.button({ label: 'Restart', size: 32, onClick: () => restartCoordinator(true) }), null, { 'data-restart': 'yes', 'aria-label': `Yes, restart ${who}` }));
  const copy = M3.tooltip(withId(M3.assistChip({ label: restart, icon: 'content_copy', onClick: () => api.copy(restart) }), null, { class: 'alert-cmd max-w-md font-mono' }),
    brand === 'ai-plier' ? 'Copy the command that starts a new one' : 'Copy the command that resumes it in a terminal');
  return teamNotice('alert-red', 'stop_circle', `${who} is stopped.`, copy, brand === 'ai-plier' ? null
    : M3.tooltip(withId(M3.button({ label: 'Restart', icon: 'restart_alt', variant: 'tonal', size: 32, onClick: () => restartCoordinator() }), null, { class: 'alert-restart' }), `Restart ${who} (asks first)`));
}

async function restartCoordinator(yes) {
  S.restartAsk = yes === undefined ? { role: 'coordinator', model: null } : null;
  if (yes) {
    status('Restarting the coordinator…');
    say(await api.restartSession('coordinator', null));
    refreshTeam();
  }
  paintTop();
}

function announceWaiting() {
  const st = S.st;
  if (!st || !S.team) return;
  const waits = waitingItems();
  const fresh = S.announced ? waits.filter((w) => !S.announced.has(w.key)) : [];
  S.announced = new Set(waits.map((w) => w.key));
  for (const w of fresh.slice(0, -1)) Statusbar.remember({ source: 'waiting', icon: w.glyph, title: w.title, text: w.detail, onClick: w.go });
  const last = fresh.at(-1);
  if (!last) return;
  if (last.perm) Statusbar.desktop({ source: 'waiting', icon: 'key', title: 'Permission needed', body: last.perm.what || last.perm.tool, buttons: ['Allow', 'Deny'], onClick: last.go, onButton: (i) => answerPerm(last.perm, i === 0 ? 'allow' : 'deny') });
  else Statusbar.desktop({ source: 'waiting', icon: last.glyph, title: last.title, body: last.detail, onClick: last.go });
}

const itemKey = (it) => (it.type === 'plan' ? `plan|${it.at}|${it.version}` : it.type === 'permission' ? `permission|${it.at}|${it.id}` : it.type === 'card' ? `card|${it.at}|${it.card}|${it.version}` : it.type === 'report' ? `report|${it.at}|${it.report}`
  : it.type === 'said' ? `said|${it.at}|${it.text.length}` : it.type === 'activity' ? `activity|${it.id}` : it.type === 'status' ? `status|${it.msg}` : `${it.type}|${it.at}|${it.type === 'you' ? it.text : `${it.title}|${(it.body || '').length}`}|${(it.files || []).length}`);

function attachmentUrl(p) {
  const dir = `${S.info.folder}/attachments/`;
  return p && p.startsWith(dir) ? `sloth://att/${encodeURIComponent(S.info.issue)}/${encodeURIComponent(p.slice(dir.length))}` : null;
}

function thumbs(files) {
  return h('div', { class: 'thumbs' }, files.map((f) => {
    const still = f.kind === 'image' ? attachmentUrl(f.path) : f.kind === 'video' ? attachmentUrl((f.frames || [])[0]) : null;
    return M3.pressMorph(h('button', { class: 'thumb state-layer', title: f.kind === 'image' ? `${f.name} · click to enlarge` : `${f.name} · click to open`,
      onclick: () => (f.kind === 'image' ? showPicture(still) : api.open(f.path)) },
    still ? h('img', { src: still, alt: f.name, loading: 'lazy' }) : h('span', { class: 'file-name', text: f.name }),
    f.kind === 'video' && h('span', { class: 'play', text: '▶ video' })));
  }));
}

const reportSaid = (it) => `The ${it.who} ${it.did} piece of work ${it.point}${it.summary ? `: ${it.summary}` : ''}`;

const ACTIVITY_GLYPH = { permission: 'terminal', plan: 'assignment', question: 'quiz', cases: 'checklist' };
function activityLine(it) {
  const line = String(it.line || ''), at = line.includes(' requested: ') ? line.indexOf(' requested: ') + 10 : line.lastIndexOf(': ');
  const [what, outcome] = at < 0 ? [line, ''] : [line.slice(0, at), line.slice(at + 2)];
  const lint = String(it.points_to || '').startsWith('lint:'), opens = lint ? it.points_to : it.opens;
  return M3.activityLine({ glyph: lint ? 'rule' : ACTIVITY_GLYPH[it.kind] || 'history', what: inline(what).map((n) => dom(n)), outcome, time: hm(it.at), link: opens || null,
    onOpen: opens && (() => (lint ? Settings.open('lint') : openAddress(opens))) });
}

const chatItemTypes = {};
window.addChatItemType = (type, build) => { chatItemTypes[type] = build; };

function buildItem(it) {
  if (chatItemTypes[it.type]) return chatItemTypes[it.type](it);
  if (it.type === 'you') {
    const ticks = h('span', { class: 'ticks', 'data-at': it.at || '' }), noReply = h('div', { class: 'no-reply', role: 'status', hidden: true });
    const { quote, rest } = splitQuote(it.text);
    const bubble = M3.messageBubble({ from: 'user', content: [quote ? quoteNode(quote) : null,
      ...rest.split(/(https?:\/\/[^\s<>)\]]+|(?:doc|comment):[\w-]+(?:#L\d+)?|file:[^\s#]+(?:#L\d+(?:-L\d+)?)?)/).map((part, i) => (i % 2 ? pointer(part) : part)).flat(), ticks] });
    bubble.firstChild.classList.add('bubble');
    return { noReply, el: h('div', { class: 'item you', 'data-at': it.at || null, 'data-time': it.at ? hm(it.at) : null }, it.files?.length ? thumbs(it.files) : null, bubble, noReply) };
  }
  if (it.type === 'activity') return { el: h('div', { class: 'item activity flex', 'data-at': it.at || null }, activityLine(it)) };
  if (it.type === 'card') return buildCardRow();
  if (it.type === 'permission') return buildPermRow();
  if (it.type === 'plan') return { planRow: true, el: h('div', { class: 'item plan-item' }) };
  if (it.type === 'activity') return { el: h('div', { class: 'item activity', 'data-activity': it.id }, M3.statusLine({ author: 'Answered', time: hm(it.at), text: it.line, onLink: openChip })) };
  if (it.type === 'status') return { el: h('div', { class: 'item status' }, M3.statusLine({ author: it.author && it.author.replace(/^[^/]+/, roleSource), time: hm(it.at), text: `${it.text} msg:${it.reply_to}`, onLink: openChip })) };
  if (it.type === 'report') {
    const what = h('span', { class: 'what' });
    return { what, el: h('div', { class: 'item report-line' }, M3.icon('check_circle', { size: 14, cls: 'dot' }), what, link('report', it.report)) };
  }
  if (it.type === 'said') {
    return { el: h('div', { class: 'item said', 'data-at': it.at || null }, h('div', { class: 'said-label px-1 text-label-small text-on-surface-variant' }, 'The coordinator said', h('span', { class: 'msg-time', text: ` · ${hm(it.at)}` })),
      M3.messageBubble({ from: 'agent', content: h('div', { class: 'note-body md text-body-small' }, md(it.text)) })) };
  }
  const badge = withId(M3.statusBadge({ role: 'neutral', icon: null, small: true }), null, { class: 'mr-2', hidden: true });
  const head = h('div', { class: 'head' }, h('span', { class: 'dot' }), h('span', { class: 'title text-title-medium text-on-surface' }, badge, it.title), h('span', { class: 'meta' }),
    withId(M3.iconButton({ icon: pinIcon(), label: 'Keep this note as a doc' }), null, { class: 'pin', 'data-pin': it.at }));
  const qa = it.from === 'qa', toStep = qa && `${it.title} ${JSON.stringify(it.body)}`.includes('This is about the step\'s own work') && M3.button({ label: 'Send to step', icon: 'forward', variant: 'text',
    onClick: async () => { const r = await api.call('qa_forward', { n: Number(String(it.msg).slice(1)) }); status(r.ok ? 'Sent to the step.' : r.status || 'Not sent.', r.ok ? 'ok' : 'bad'); } });
  return { head, el: h('div', { class: `item note${qa ? ' note-qa border-0 border-l-2 border-solid border-primary pl-2' : ''}`, 'data-at': it.at || null, 'data-from': it.from || null },
    qa && h('div', { class: 'said-label px-1 text-label-small text-primary', text: 'Q&A agent' }), it.asked && askedBar(it),
    it.from && !['coordinator', 'qa'].includes(it.from) && h('div', { class: 'note-from text-label-medium text-on-surface-variant', text: roleSource(it.from) }), head,
    noteBody(h('div', { class: 'note-body md text-body-medium' },md(it.body), it.mermaid && md(`\`\`\`mermaid\n${it.mermaid}\n\`\`\``),
      it.picture && h('div', { class: 'note-picture', role: 'button', tabindex: 0, title: 'Click to see it larger' }),
      it.files?.length ? thumbs(it.files) : null, it.report && h('p', {}, 'Full report: ', link(it.report, it.report)))),
    toStep || null, h('div', { class: 'answer' })) };
}

function noteBody(body) {
  for (const box of body.querySelectorAll('.table-scroll')) {
    const t = box.querySelector('table'), numbers = [...(t.querySelector('tr')?.children || [])].flatMap((cell, i) => (cell.classList.contains('num') ? [i] : []));
    box.replaceWith(withId(M3.inlineTable({ columns: [...t.querySelectorAll('thead th')].map((th) => th.textContent), alignEnd: numbers,
      rows: [...t.querySelectorAll('tbody tr')].map((tr) => [...tr.children].map((td) => h('span', {}, ...td.childNodes))) }), null, { class: 'table-scroll w-fit rounded-medium bg-surface-container-low' }));
  }
  const label = [...body.children].find((el) => el.tagName === 'H4' && /^sources:?$/i.test(el.textContent.trim()) && /^[OU]L$/.test(el.nextElementSibling?.tagName));
  if (label) {
    const list = label.nextElementSibling;
    list.replaceWith(M3.sourceRow({ items: [...list.children].map((item) => [...item.childNodes]) }));
    label.remove();
  }
  return body;
}

function paintHead({ head, it, el }) {
  const waiting = S.st.waiting.includes(it.q);
  paintAnswer(el.querySelector(':scope > .answer'), it, waiting && S.st.asks[it.q], !stepList());
  head.classList.toggle('waiting', waiting);
  head.classList.toggle('asked-q', !!it.q && !waiting);
  const badge = head.querySelector('[data-role]');
  badge.textContent = it.q ? `Question ${it.q}` : '';
  badge.hidden = !it.q;
  keyed(head.children[2], [it.q, waiting, hm(it.at)], () => (it.q
    ? [M3.statusChip(waiting ? { role: 'warn', label: 'Waiting for you', onClick: goWaiting } : { role: 'success', label: 'Answered' }), h('span', { class: 'msg-time', text: ` · ${hm(it.at)}` })] : h('span', { class: 'msg-time', text: hm(it.at) })));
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

function paintTicks() {
  const items = S.st?.items || [], coordinator = S.team?.team?.coordinator;
  const lastYou = items.map((x) => x.type).lastIndexOf('you');
  items.forEach((it, i) => {
    if (it.type !== 'you') return;
    const el = [...document.querySelectorAll('#items .ticks')].find((t) => t.dataset.at === it.at);
    if (!el) return;
    const seen = items.slice(i + 1).some((x) => x.type !== 'you') || (i === lastYou && coordinator?.state === 'working');
    if (el.dataset.seen === String(seen)) return;
    el.dataset.seen = String(seen);
    el.className = `ticks ${seen ? 'seen' : 'sent'}`;
    el.title = seen ? `${hm(it.at)} · the coordinator is working on it` : `${hm(it.at)} · delivered to the coordinator`;
    el.setAttribute('aria-label', el.title);
  });
}

function paintUnanswered() {
  if (!S.st) return;
  (S.lateTimers || []).forEach(clearTimeout);
  S.lateTimers = S.st.items.filter((it) => it.unanswered && Date.parse(it.late_at) > Date.now())
    .map((it) => setTimeout(paintLate, Date.parse(it.late_at) - Date.now() + 50));
  paintLate();
}

function paintLate() {
  if (!S.st) return;
  const stopped = S.team?.team?.coordinator?.state === 'stopped';
  const late = S.rows.map((r, i) => (r.noReply && S.st.items[i]?.unanswered && Date.now() >= Date.parse(S.st.items[i].late_at) ? i : -1)).filter((i) => i >= 0);
  const secs = late.length ? Math.floor((Date.now() - Date.parse(S.st.items[late[0]].at)) / 1000) : 0, mins = Math.floor(secs / 60);
  S.rows.forEach((r, i) => {
    if (!r.noReply || !S.st.items[i]) return;
    const text = i !== late.at(-1) ? '' : `no reply yet · ${stopped ? 'the coordinator is not running' : secs < 60 ? `${secs} s` : mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h ${mins % 60} min`}`;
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
    if (!firstPaint) openBesideChat({ kind: 'note', key: `note:${entry.id}`, id: entry.id });
  }
}
function openBesideChat(tab) {
  const chat = Layout.groupOf(S.layout, 'chat'), other = S.layout.groups.find((g) => g !== chat);
  if (!chat) return Tabs.open(tab);
  if (other) Tabs.open(tab, { group: other.id });
  else {
    Tabs.open(tab, { group: chat.id });
    Tabs.split(chat.id, tab.key, 'right', { moveIt: true });
  }
  Tabs.show('chat', chat.id);
}
function openShownFiles() {
  const rows = S.st.files_shown || [], seen = prefs.filesShown?.[S.st.issue];
  if (seen === rows.length) return;
  prefs.filesShown = { ...prefs.filesShown, [S.st.issue]: rows.length };
  savePrefs();
  if (seen !== undefined) for (const e of rows.slice(seen)) openFileBeside(e.path, e.line);
}

function lightUp(el, block = 'center') {
  el.scrollIntoView({ block, behavior: 'smooth' });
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

function paintItems() {
  paintBuildPin();
  const items = S.st.items, keys = items.map(itemKey), firstPaint = !S.rows.length;
  const from = firstChange(S.rows.map((r) => r.key), keys);
  if (from < S.rows.length || from < keys.length) {
    $('#chat').classList.toggle('jump', firstPaint);
    for (const r of S.rows.splice(from)) r.el.remove();
    const fresh = items.slice(from).map((it, i) => ({ key: keys[from + i], it, ...buildItem(it) }));
    $('#items').append(...fresh.map((r) => r.el));
    for (const r of fresh) {
      if (r.it.msg) r.el.dataset.msg = r.it.msg;
      const box = r.it.picture && r.el.querySelector('.note-picture');
      if (box) Viz.draw(box, r.it.picture);
      if (r.head) Figure.drawAll(r.el);
    }
    S.rows.push(...fresh);
    if (!firstPaint) newMessages(fresh.map((r) => r.it));
    if (firstPaint || S.stick) toBottom();
    else paintNewHint(true);
  }
  S.rows.forEach((r, i) => (r.head ? paintHead(r) : r.planRow ? paintPlanRow(r) : r.cardRow ? paintCardRow(r) : r.permRow ? paintPermRow(r)
    : r.what && (r.what.textContent = reportSaid(items[i]))));
  for (const r of S.rows) r.el.classList.toggle('chat-other', chatOf(r.it) !== S.chatWith);
  paintUnanswered();
  openReports(firstPaint);
  openShownFiles();
  paintStep();
}

const chatSeen = () => document.hasFocus() && chatShown();
function newMessages(items) {
  const said = items.filter((it) => it.type === 'note' || it.type === 'said');
  if (!said.length || chatSeen()) return;
  S.unread = (S.unread || 0) + said.length;
  paintChatBadge();
  const it = said.at(-1), what = it.title || String(it.text).split('\n')[0], who = roleSource(it.from || 'coordinator');
  Statusbar.desktop({ source: 'chat', icon: 'forum', title: `${S.st?.stages?.[S.st.stage] || who} replied`, body: what, buttons: ['Open chat'], onClick: showChat, onButton: showChat });
}
const readChat = () => { if (S.unread && chatSeen()) { S.unread = 0; paintChatBadge(); } };
const paintChatBadge = () => {
  railBadge('chat', S.unread ? M3.countBadge({ count: S.unread, role: 'attention', label: `${S.unread} new in the chat` })
    : S.working && M3.countBadge({ role: 'success', label: 'a session is running' }));
  if (S.layout) paintTabs();
};

function toBottom() {
  const chat = $('#chat');
  S.stick = true;
  chat.scrollTop = chat.scrollHeight;
  paintNewHint(false);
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
const askAbout = (a) => h('div', { class: 'ask-about flex flex-col gap-1' }, h('p', { class: 'ask-question m-0 text-title-small text-on-surface', text: a.question }),
  questionField('Why I ask', a.why), questionField('What each answer changes', a.changes), questionField('With no answer', a.if_no_answer));

const QUESTION_BOX = 'mt-2 flex max-w-3xl flex-col gap-3 rounded-large bg-surface-container-high p-4 font-sans';

const cardLink = (it) => it.title && M3.replyLink({ label: firstWords(it.title), tip: `The message this question belongs to: "${it.title}". Click to go to it.`, onClick: () => lightUp($(`#items [data-msg="${it.msg}"]`), 'start') });

function answerOf(it) {
  const named = new RegExp(`^\\s*q${it.q}\\b[\\s:.,—-]*`, 'i');
  const after = S.st.items.filter((x) => x.type === 'you' && x.at >= it.at).map((x) => ({ msg: x.msg, said: splitQuote(x.text).rest }));
  const you = after.find((x) => named.test(x.said)) || after.find((x) => !x.said.trimEnd().endsWith('?'));
  return you && { msg: you.msg, said: you.said.replace(named, '') };
}

function questionLink(you) {
  return M3.replyLink({ glyph: 'check_circle', label: you.said ? `Answered: ${firstWords(you.said)}` : 'Answered',
    tip: you.msg ? `You answered: "${you.said}". Click to go to your answer.` : 'You answered this question.', onClick: () => you.msg && goToMessage(you.msg) });
}

function paintAnswer(slot, it, a, form = true) {
  const q = it.q;
  if (!a) { const you = (q && answerOf(it)) || {}; keyed(slot, q ? [q, 'answered', you] : 'none', () => (q ? questionLink(you) : [])); return; }
  if (!form) { keyed(slot, [q, 'card', a.on_card, it.title], () => [a.on_card && h('div', { class: `question-card ${QUESTION_BOX}`, 'data-q': String(q) }, cardLink(it), askAbout(a))]); return; }
  keyed(slot, [q, a.answer, a.on_card, it.title], () => [h('div', { class: `answer-form ${QUESTION_BOX}`, 'data-q': String(q) },
    a.on_card ? [cardLink(it), askAbout(a)] : null,
    h('div', { class: 'answer-label text-label-medium text-on-surface-variant', text: 'Your answer' }),
    a.answer.choices.length ? h('div', { class: 'flex flex-col gap-0.5' }, a.answer.choices.map((c) => h('label', { class: 'ask-choice state-layer flex min-h-7 cursor-pointer items-center gap-2 rounded-full px-3 text-body-medium text-on-surface' },
      h('input', { type: a.answer.type === 'many' ? 'checkbox' : 'radio', name: `ask-${q}`, value: c, class: 'm-0 size-4 accent-primary',
        onmousedown: (e) => { e.target.dataset.was = String(e.target.checked); },
        onclick: (e) => { if (e.target.type === 'radio' && e.target.dataset.was === 'true') e.target.checked = false; } }), h('span', { text: c })))) : null,
    h('textarea', { class: 'ask-text field-sizing-content m-0 max-h-40 min-h-10 w-full resize-none rounded-extra-large border-0 bg-surface-container-highest px-4 py-2.5 font-sans text-body-large text-on-surface outline-primary placeholder:text-on-surface-variant focus:outline-2',
      rows: 1, 'aria-label': `Your answer to question ${q}`, placeholder: a.answer.choices.length ? 'Add a note to your answer (optional)' : 'Type your answer here',
      onkeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!e.repeat) answerQuestion(q); } } }),
    h('div', { class: 'flex gap-2' },
      withId(M3.button({ label: 'Send answer', icon: 'check', size: 32, onClick: () => answerQuestion(q) }), null, { class: 'ask-send' }),
      withId(M3.button({ label: 'Reject', icon: 'close', variant: 'error', size: 32, onClick: () => answerQuestion(q, true) }), null, { class: 'ask-reject', title: 'Not answering this one: the team stops waiting for it and carries on' })),
    h('div', { class: 'ask-error text-body-small text-error', role: 'alert' }))]);
}

async function answerQuestion(q, reject = false) {
  const form = document.querySelector(`#items .answer-form[data-q="${q}"]`);
  if (!form) return;
  const picked = [...form.querySelectorAll('.ask-choice input:checked')].map((i) => i.value);
  const r = await api.call('answer_question', reject ? { q, reject } : { q, picked, text: form.querySelector('.ask-text').value });
  form.querySelector('.ask-error').textContent = r.ok ? '' : r.error || r.status;
  if (r.ok) { await refreshState(true); toBottom(); refreshTeam(); }
}

function paintState() {
  paintTop();
  paintMode();
  paintSideBar();
  paintStages();
  paintPlan();
  paintItems();
  paintTicks();
  paintCard();
  paintPad();
  paintComposer();
}

const SIDE_TABS = { chats: 'chat', steps: 'chat', team: 'chat', editors: 'code', files: 'code', search: 'search', repos: 'scm', changes: 'scm', comments: 'scm', secrets: 'notes', taskdocs: 'notes', notekinds: 'notes',
  notepads: 'rules', skills: 'skills', builtin: 'skills' };
const WITH = { editors: ['files', -1], repos: ['changes', -1] };
const ALWAYS = { chats: 0, search: 0, notepads: 0, skills: 2, builtin: 3, notekinds: 0, taskdocs: 1 };
const SIDE_NAMES = { chat: 'Chats', code: 'Explorer', search: 'Search', scm: 'Source Control', notes: 'Notes', rules: 'Rules', skills: 'Skills' };
const ALWAYS_SHOWN = ['chat', 'search', 'rules', 'skills', 'notes'];
function sideTab() {
  const order = S.st.side_bar || [], shown = Layout.ACTIVITIES.filter((t) => ALWAYS_SHOWN.includes(t) || order.some((n) => SIDE_TABS[n] === t));
  const part = S.layout.activity === 'settings' ? S.layout.under : S.layout.activity;
  return [shown.includes(part) ? part : shown[0], shown];
}
const showSideTab = (tab) => setLayout(Layout.pick(S.layout, tab));
const CHAT_TAB = { kind: 'chat', key: 'chat' };
const showChat = () => setLayout(Layout.open({ ...S.layout, activity: 'chat', sideOpen: true }, CHAT_TAB));

function paintSideBar() {
  const order = S.st.side_bar || [], [tab, shown] = sideTab();
  paintRail(tab, shown);
  $('#side-name').textContent = SIDE_NAMES[tab] || '';
  if (paintSideBar.tab && paintSideBar.tab !== tab) M3.motion.fadeIn($('#side-scroll'));
  paintSideBar.tab = tab;
  const at = (n) => (order.includes(n) ? order.indexOf(n) * 10 + 5 : -1);
  const steps = !!stepList();
  const place = (name) => (steps && name === 'team' ? -1 : name in ALWAYS ? ALWAYS[name] : !(name in WITH) ? at(name) : at(WITH[name][0]) < 0 ? -1 : at(WITH[name][0]) + WITH[name][1]);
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
  $('#side').classList.toggle('empty', !order.length);
}

function setLayout(next) {
  next = Layout.tidy(next);
  S.layout = next;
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
  if (S.st) paintSideBar();
  readChat();
  const peek = shown ? S.role : '', now = `${S.view}|${peek}`;
  if (now === shownAs) return;
  const peekMoved = peek !== shownAs.slice(shownAs.indexOf('|') + 1);
  shownAs = now;
  viewChanged(was, peekMoved);
}
function viewChanged(was, peekMoved) {
  if (!['ok', 'info'].includes(S.statusKind) && STATUS_ROLE[S.statusKind] !== 'fail') status('');
  if (was !== S.view && document.querySelector('.sg-box, .sg-note')) closeEditor();
  if (!chatShown() && S.stepShown != null) { S.stepShown = null; paintStep(); }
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
  const team = S.team.team, states = Object.values(team).map((m) => m.state);
  const working = Object.values(team).some((m) => m.state === 'working' || m.helpers?.some((x) => x.running));
  S.working = working;
  paintChatBadge();
  foldSum('team', Object.keys(STATES).filter((s) => states.includes(s)).map((s) => `${states.filter((x) => x === s).length} ${STATES[s][1]}`).join(' · '), true);
  const bin = (name, what, card) => (S.teamAsk === name
    ? h('span', { class: 'team-ask' }, h('span', { class: 'grow', text: `Delete ${name}?` }), confirmBtns(`Yes, delete ${what}`, { 'data-remove': name }, { 'data-keep': name }))
    : [card, iconBtn('delete', { 'data-ask': name }, `Delete ${what} (asks first)`)]);
  keyed($('#grp-team'), [team, prefs.foldedRoles, S.teamAsk], () => Object.entries(team).map(([role, m]) => h('div', { class: `member state-${m.state}${prefs.foldedRoles[role] ? ' folded' : ''}` },
    h('div', { class: 'member-line' },
      m.helpers.length ? M3.pressMorph(h('button', { class: 'twist', 'data-twist': role, 'aria-label': `Show or hide the ${role}'s own agents`, title: `Show or hide the ${role}'s own agents` })) : h('span', { class: 'twist none' }),
      ((card) => (m.member ? bin(role, `the member ${role}`, card) : card))(M3.pressMorph(h('button', { class: 'row card', 'data-role': role, title: `Open the ${role}'s terminal${m.member ? ` · allowed to: ${(BASES[m.kind] || m.kind).toLowerCase()}${m.model ? ` · ${m.model}` : ''}` : ''}` },
        h('span', { class: `dot-only s-${m.state}`, text: STATES[m.state][0], title: STATES[m.state][1], 'aria-label': STATES[m.state][1] }), h('span', { class: 'who', text: role }))))),
    h('div', { class: 'member-kids' },
      m.helpers.map((x, i) => h('div', { class: 'row helper' },
        h('span', { class: `dot-only ${x.running ? 's-working' : 's-idle'}`, text: x.running ? '●' : '○', title: x.running ? `running${x.ago ? ` · ${x.ago}` : ''}` : 'done' }),
        h('span', { class: 'grow', title: x.what, text: `helper ${i + 1}` })))))), true);
}

function paintLinks() {
  const sections = Object.fromEntries(S.team.links), of = (name) => sections[name] || [];
  const one = Object.keys(S.team.team).length === 1;
  const named = (text, url) => (url ? link(text, url) : h('span', { class: 'none', text }));
  keyed($('#links-panel'), S.team.links, () => [iconBtn('close', { class: 'icon-btn close', onclick: () => toggleLinks(false) }, 'Close the links (Esc)'),
  ...S.team.links.filter(([, items]) => items.length).flatMap(([name, items]) => [
    h('div', { class: 'section-label', text: name[0] + name.slice(1).toLowerCase() }),
    items.map(([l, u, up]) => h('div', { class: 'link-row' },
      up !== null && h('span', { class: up ? 'plus' : 'what', text: up ? 'up' : 'down' }), h('span', { class: 'what', text: `${l}:` }), named(u, u))),
  ])]);
  const any = S.team.links.some(([, items]) => items.length);
  $('#statusbar').classList.toggle('no-links', !any);
  if (!any) toggleLinks(false);
}

function paintNow() {
  const team = S.team?.team || {};
  const names = Object.entries(team).filter(([role, m]) => m.state === 'working' && chatOf({ from: role }) === S.chatWith).map(([role, m]) => m.label || `the ${role}`);
  const listed = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] || '',
    said = listed ? `${capital(listed)} ${names.length > 1 ? 'are' : 'is'} working` : '';
  if ($('#working-text').textContent !== said) $('#working-text').textContent = said;
}

const SLOTH_FACE = '<path fill="#fff" d="M168 470C184 360 270 284 370 284C440 284 485 312 512 332C539 312 584 284 654 284C754 284 840 360 856 470C870 700 720 823 512 823C304 823 154 700 168 470Z"/>'
  + '<path fill="#000" d="M169 469C220 420 280 386 341 386C390 386 428 420 428 461C428 500 410 520 380 540C330 572 250 600 214 686C185 640 165 600 165 540C165 515 166 490 169 469ZM855 469C804 420 744 386 683 386C634 386 596 420 596 461C596 500 614 520 644 540C694 572 774 600 810 686C839 640 859 600 859 540C859 515 858 490 855 469Z"/>'
  + '<ellipse cx="512" cy="581" rx="84" ry="60" fill="#000"/>'
  + '<g class="sloth-sleepy" fill="none" stroke-linecap="round"><path stroke="#fff" stroke-width="30" d="M274 473Q322 553 371 473M653 473Q702 553 750 473"/><path stroke="#000" stroke-width="52" d="M398 762Q512 654 626 762"/></g>'
  + '<g class="sloth-awake"><g class="sloth-eyes-open"><circle cx="318" cy="488" r="66" fill="#fff"/><circle cx="706" cy="488" r="66" fill="#fff"/><circle cx="326" cy="480" r="28" fill="#000"/><circle cx="714" cy="480" r="28" fill="#000"/></g>'
  + '<path fill="none" stroke="#000" stroke-width="52" stroke-linecap="round" d="M372 668Q512 808 652 668"/></g>';
let slothFaces = 0;
function slothFace(on, working) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), id = `sloth-face-${++slothFaces}`;
  s.setAttribute('viewBox', '150 270 724 570');
  s.setAttribute('aria-hidden', 'true');
  s.dataset.look = working ? 'working' : on ? 'focused' : 'sleepy';
  s.setAttribute('class', `sloth-face size-5 shrink-0 ${on ? 'text-primary' : 'text-on-surface'}`);
  s.innerHTML = `<mask id="${id}">${SLOTH_FACE}</mask><rect width="1024" height="1024" fill="currentColor" mask="url(#${id})"/>`;
  return s;
}
const ceEye = (id, cx, lid, edge, shut) => `<clipPath id="${id}"><circle cx="${cx}" cy="496" r="56"/></clipPath><g clip-path="url(#${id})"><circle cx="${cx}" cy="496" r="52" fill="#fff"/>
  <circle cx="${cx + (cx < 512 ? 6 : -6)}" cy="512" r="22" fill="#000"/><g class="ce-lid"><path fill="#000" d="${lid}"/><path fill="none" stroke="#fff" stroke-width="22" d="${edge}"/></g></g>
  <path class="ce-shut" fill="none" stroke="#fff" stroke-width="24" d="${shut}"/>`;
$('#chat-empty').innerHTML = `<svg class="ce-scene" viewBox="0 0 240 190" aria-hidden="true"><circle class="ce-disc" cx="120" cy="112" r="74"/>
  <path class="ce-branch" d="M14 44Q120 26 226 46"/><ellipse class="ce-leaf" cx="40" cy="33" rx="11" ry="5" transform="rotate(-25 40 33)"/><ellipse class="ce-leaf" cx="198" cy="31" rx="10" ry="4.5" transform="rotate(20 198 31)"/>
  <g class="ce-sloth"><path class="ce-arm" d="M100 112Q80 74 95 36M140 112Q160 74 145 36"/><path class="ce-claw" d="M88 34q6-10 14-2M138 32q8-8 14 2"/><ellipse class="ce-body" cx="120" cy="130" rx="46" ry="40"/>
  <svg class="sloth-face" data-look="sleepy" x="84" y="82" width="72" height="57" viewBox="150 270 724 570"><mask id="sloth-empty">${SLOTH_FACE}<g class="ce-asleep" stroke-linecap="round">${ceEye('ce-eye-l', 320, 'M240 300H400V476L240 494Z', 'M240 494L400 476', 'M262 526Q320 540 380 510')}${ceEye('ce-eye-r', 704, 'M624 300H784V494L624 476Z', 'M624 476L784 494', 'M644 510Q704 540 762 526')}
  <path fill="none" stroke="#000" stroke-width="44" d="M440 712Q512 768 584 712"/></g></mask><rect width="1024" height="1024" fill="currentColor" mask="url(#sloth-empty)"/></svg></g>
  <g class="ce-z"><text x="160" y="92">z</text><text x="160" y="92">z</text><text x="160" y="92">z</text></g></svg>
  <div class="ce-title">Nothing here yet</div><div class="ce-sub">Type what you need below. I'll wake up.</div>`;
msg.addEventListener('input', () => { $('#chat-empty .sloth-face').dataset.look = msg.value.trim() ? 'focused' : 'sleepy'; });
const chatOf = (it) => { const n = it.type === 'you' ? it.to : it.from; return /^chat\d+$/.test(n || '') ? n : 'sloth'; };
function chatRow(name, label, working, c) {
  const on = S.chatWith === name, main = name === 'sloth';
  return h('div', { role: 'listitem', 'data-chat': name, tabindex: '0', 'aria-current': on ? 'true' : null,
    class: `state-layer m-0 flex h-8 w-full shrink-0 cursor-pointer items-center gap-3 rounded-medium px-3 text-left font-sans${on ? ' bg-secondary-container' : ''}` },
  main ? slothFace(on, working) : M3.icon('chat_bubble', { size: 18, cls: on ? 'text-on-secondary-container' : 'text-on-surface-variant' }),
  h('span', { class: `min-w-0 flex-1 truncate ${main ? 'text-label-large-emphasized' : 'text-label-large'} ${on ? 'text-on-secondary-container' : 'text-on-surface'}`, text: label }),
  working ? h('span', { role: 'status', 'aria-label': 'Working', title: 'Working', class: 'inline-block size-1.5 shrink-0 rounded-full bg-primary' }) : null,
  c ? withId(M3.iconButton({ icon: 'close', label: `End ${c.label}` }), null, { 'data-end': name }) : null);
}
function paintChats() {
  const chats = S.team?.chats || [];
  if (S.chatWith !== 'sloth' && !chats.some((c) => c.name === S.chatWith)) { S.chatWith = 'sloth'; if (S.st) paintItems(); }
  if (S.chatNaming) return;
  keyed($('#grp-chats'), [S.chatWith, S.team?.team?.coordinator?.state, chats.map((c) => [c.name, c.label, c.state, c.ending])], () => h('div', { role: 'list', 'aria-label': 'Chats', class: 'flex flex-col gap-0.5 px-2 pb-3' },
    chatRow('sloth', 'Sloth', S.team?.team?.coordinator?.state === 'working'),
    chats.length ? h('div', { class: 'mx-3 my-1 h-px bg-outline-variant' }) : null,
    ...chats.map((c) => chatRow(c.name, c.ending ? `${c.label} (writing its handoff)` : c.label, c.state === 'working', c))));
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
function pickChat(name) {
  S.chatWith = name;
  paintChats();
  if (S.st) { paintItems(); paintCard(); paintTop(); paintNow(); paintComposer(); }
  showChat();
}
async function newChat() {
  const pick = { model: 'sonnet', effort: 'medium' };
  const field = (key, label, options) => dialogDropdown(`chat-new-${key}`, { label, options, value: pick[key], onChange: (v) => { pick[key] = v; } });
  if (!await askYes({ icon: 'add_comment', headline: 'New session', hook: 'chat-new', yes: 'Start session', body: 'A helper session to chat with beside Sloth, outside the steps. Pick the model and how hard it thinks.',
    content: [() => h('div', { class: 'flex flex-col gap-3' }, field('model', 'Model', STEP_MODELS), field('effort', 'Effort', STEP_EFFORTS))] })) return null;
  status('Starting a new session…');
  const r = await api.call('helper_new', pick);
  if (!r.ok) return say(r);
  status('');
  await readTeam();
  return pickChat(r.name);
}
async function endChat(name) {
  const c = (S.team?.chats || []).find((x) => x.name === name);
  if (!c) return;
  let write = true;
  const box = M3.checkbox({ checked: true, label: 'Write the handoff before ending', onChange: (v) => { write = v; } });
  if (!await askYes({ icon: 'logout', headline: `End "${c.label}"?`, hook: 'chat-end', yes: 'End session',
    body: `The session ends for good and is not brought back. Its handoff is written to ${c.handoff}, which you can point Sloth to.`,
    content: [() => h('label', { class: 'flex cursor-pointer items-center gap-2 text-body-medium text-on-surface' }, box, 'Write the handoff before ending')] })) return;
  say(await api.call('helper_end', { name, handoff: write }));
  readTeam();
}

function paintTeam() {
  paintNow();
  Statusbar.paint();
  Settings.sessionsChanged();
  paintUnanswered();
  const changed = JSON.stringify(S.team?.changes ?? null);
  if (changed !== S.changedKey) { S.changedKey = changed; S.filesTree?.refresh(); Scm.refreshCached(); }
  if (S.st) paintSideBar();
  paintCards();
  if (S.st) { paintPlan(); paintTicks(); }
  paintLinks();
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

function secretMark(shared) {
  const s = M3.icon(shared ? 'public' : 'key', { size: 16, cls: 'mark' });
  s.dataset.kind = shared ? 'shared' : 'own';
  return s;
}
const secretKey = (s) => `${s.shared ? 'all' : 'one'}:${s.name}`;
function secretItems(s) {
  return [{ label: 'Edit', icon: 'edit', value: 'edit', onClick: () => { if (S.secretFor !== s.name) openSecretForm(s.name); } },
    { label: 'Delete', icon: 'delete', value: 'delete', onClick: () => askDeleteSecret(s) }];
}

const SECRET_LOOK = { missing: ['warn', 'missing'], expired: ['fail', 'expired'] };
async function paintSecrets() {
  const [list, st] = await Promise.all([api.secrets(), api.call('secrets_status', {}).catch(() => null)]);
  const state = Object.fromEntries((st?.ok ? st.secrets : []).map((s) => [s.name, s.status]));
  const missing = Object.keys(state).filter((n) => state[n] === 'missing' && !list.some((s) => s.name === n)).map((name) => ({ name, missing: true }));
  const rows = [...list, ...missing], look = (n) => SECRET_LOOK[state[n]];
  foldSum('secrets', list.length ? `${list.length} saved` : '', true, list.length);
  S.secretList = list;
  const acts = (s) => secretItems(s).map((it) => withId(M3.iconButton({ icon: it.icon, label: `${it.label} ${s.name}`, onClick: it.onClick }), null, { class: 'icon-btn', [`data-${it.value}`]: secretKey(s) }));
  const fresh = keyed($('#grp-secrets'), [rows, state, S.secretFor ?? null], () => [rows.map((s) => h('div', { class: `row secret${s.shared ? ' shared' : ''}`, title: `Sessions use it as $${s.name}`, 'data-key': s.missing ? null : secretKey(s) },
    secretMark(s.shared), M3.pressMorph(h('button', { type: 'button', class: 'grow cursor-pointer truncate border-0 bg-transparent p-0 text-left font-mono text-code text-on-surface', text: s.name,
      'aria-label': `${s.missing ? 'Add' : 'Replace'} ${s.name}`, onclick: () => openSecretForm(s.name) })),
    look(s.name) && M3.statusBadge({ role: look(s.name)[0], label: look(s.name)[1], icon: null, small: true }),
    !s.missing && acts(s))),
  S.secretFor != null && secretSmallForm(rows.find((s) => s.name === S.secretFor))]);
  if (fresh && S.secretFor != null) $('#secret-small-name, #secret-small-value').focus();
}

function openSecretForm(name) {
  S.secretFor = S.secretFor === name ? null : name;
  paintSecrets();
}

function secretSmallForm(row) {
  const adding = !row, close = () => openSecretForm(S.secretFor);
  const name = adding && M3.textField({ label: 'Name', mono: true, onInput: () => ready() });
  const value = M3.textField({ label: 'Value', mono: true, onInput: () => ready() });
  if (name) { name.input.id = 'secret-small-name'; name.classList.add('flex-1'); }
  value.input.id = 'secret-small-value';
  value.input.type = 'password';
  value.input.autocomplete = 'off';
  const save = M3.button({ label: adding || row.missing ? 'Add' : 'Replace', type: 'submit', size: 32, disabled: true });
  const ready = () => { save.disabled = !(value.input.value && (!name || name.input.value.trim())); };
  return h('form', { class: 'mx-2 mt-1 flex flex-col gap-2 rounded-large bg-surface-container p-2.5', autocomplete: 'off',
    onkeydown: (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } },
    onsubmit: async (e) => {
      e.preventDefault();
      const n = adding ? name.input.value.trim() : row.name;
      const r = await api.saveSecret(n, value.input.value, !!row?.shared);
      if (r.error) return status(r.error, 'bad');
      S.secretFor = null;
      status(`Saved ${n}.`, 'ok');
      paintSecrets();
    } },
  name || h('span', { class: 'flex min-w-0 items-center gap-2 rounded-extra-small border border-dashed border-outline-variant px-3 py-2 font-mono text-code text-on-surface-variant' },
    M3.icon('lock', { size: 16 }), h('span', { class: 'truncate', text: row.name })),
  value, h('div', { class: 'flex justify-end gap-2' }, M3.button({ label: 'Cancel', variant: 'text', size: 32, onClick: close }), save));
}

async function askDeleteSecret(s) {
  const peek = s.hint ? ` It starts ${s.hint}••••.` : s.stuck ? ' It could not be moved to the keyring (gpg could not unlock it).' : '';
  const yes = await M3.choose({ icon: 'delete', headline: s.shared ? `Delete ${s.name} for every task?` : `Delete ${s.name}?`,
    body: `Saved ${hm(s.saved)} for ${s.shared ? 'every task' : 'this task'}.${peek}`,
    choices: [{ label: 'Cancel', variant: 'text', value: false }, { label: 'Yes, delete', variant: 'error', value: true }] });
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
const dialogHead = (glyph, title, line) => h('div', { class: 'flex flex-col gap-2' }, M3.dialogHeader({ icon: glyph, headline: title }), h('p', { class: 'm-0 text-body-medium text-on-surface-variant', text: line }));
const dialogDropdown = (id, options) => withId(M3.dropdown({ variant: 'filled', ...options }), id);
const dialogError = (id) => h('div', { id, role: 'alert', class: 'text-body-small text-error empty:hidden' });
const dialogButtons = (prefix, cancel, label) => h('div', { class: 'buttons mt-2 flex justify-end gap-2' },
  withId(M3.button({ label: 'Cancel', variant: 'text', size: 32, onClick: cancel }), `${prefix}-no`), withId(M3.button({ label, type: 'submit', size: 32 }), `${prefix}-save`));

function secretForm() {
  const error = dialogError('secret-error'), quiet = () => { error.textContent = ''; };
  const name = dialogField('secret-name', { label: 'Name', placeholder: 'ACCESS_TOKEN', mono: true, onInput: quiet });
  const value = dialogField('secret-value', { label: 'Value', placeholder: 'paste it here', mono: true, onInput: quiet });
  value.input.type = 'password';
  const eye = withId(M3.iconButton({ icon: 'visibility_off', label: 'Show or hide the value', toggle: true, onClick: () => {
    const shown = eye.getAttribute('aria-pressed') === 'true';
    value.input.type = shown ? 'text' : 'password';
    eye.querySelector('.icon').textContent = shown ? 'visibility' : 'visibility_off';
  } }), 'secret-show');
  value.append(eye);
  return h('form', { id: 'secret-box', class: M3.DIALOG_PANEL, role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Save a secret', autocomplete: 'off', onsubmit: saveSecret },
    dialogHead('lock', 'Save a secret for this task', 'Saved encrypted here; never shown again'),
    name, h('div', { class: 'flex flex-col gap-1' }, value, h('span', { class: 'px-4 text-body-small text-on-surface-variant', text: 'Pasted value stays hidden' })),
    h('label', { class: 'flex cursor-pointer items-center gap-2 text-body-medium text-on-surface' }, withId(M3.checkbox({ label: 'For every task, not only this one' }), 'secret-shared'), 'For every task, not only this one'),
    error, dialogButtons('secret', () => toggleSecret(false), 'Save'));
}

function toggleSecret(show) {
  $('#secret').hidden = !show;
  $('#secret').replaceChildren(...(show ? [secretForm()] : []));
  return (show ? $('#secret-name') : msg).focus();
}

async function saveSecret(e) {
  e.preventDefault();
  const name = $('#secret-name').value.trim(), shared = $('#secret-shared').getAttribute('aria-checked') === 'true';
  const r = await api.saveSecret(name, $('#secret-value').value, shared);
  if (r.error) { $('#secret-error').textContent = r.error; return; }
  toggleSecret(false);
  status(`Saved ${name}.`, 'ok');
  paintSecrets();
}

const BASES = { readonly: 'Read and report', tester: 'Test', builder: 'Change code (after your approval)' };
const BASE_SAYS = {
  readonly: 'Reads only; changes no code',
  tester: 'Runs the tests; changes no code',
  builder: 'Works like the builder, beside it',
};
function memberForm() {
  const error = dialogError('member-error'), count = h('span', { class: 'shrink-0 text-label-small text-on-surface-variant', text: '0/11' });
  const name = dialogField('member-name', { label: 'Name', placeholder: 'docs', maxlength: '11', onInput: (v) => {
    const clean = v.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (v !== clean) name.input.value = clean;
    count.textContent = `${clean.length}/11`;
    error.textContent = '';
  } });
  name.append(count);
  const says = h('p', { id: 'member-base-says', class: 'm-0 -mt-2 px-4 text-body-small text-on-surface-variant', text: BASE_SAYS.readonly });
  const base = dialogDropdown('member-base', { label: 'Allowed to', options: Object.entries(BASES), value: 'readonly', onChange: (v) => { says.textContent = BASE_SAYS[v]; } });
  const model = dialogDropdown('member-model', { label: 'Model', options: [['opus', 'Opus'], ['sonnet', 'Sonnet'], ['haiku', 'Haiku']], value: 'sonnet' });
  const role = dialogField('member-role', { label: 'Its job, in your words', rows: 5, maxlength: '4000', placeholder: 'What this member is for', onInput: () => { error.textContent = ''; } });
  return h('form', { id: 'member-box', class: M3.DIALOG_PANEL, role: 'dialog', 'aria-modal': 'true', 'aria-label': 'New team member', autocomplete: 'off', novalidate: true, onsubmit: addMember },
    dialogHead('person_add', 'New team member', 'This task only; reports to the coordinator'),
    name, h('div', { class: 'flex gap-2' }, withId(base, null, { class: 'flex-1' }), model), says, role,
    error, dialogButtons('member', () => toggleMember(false), 'Add member'));
}

function toggleMember(show) {
  $('#member').hidden = !show;
  $('#member').replaceChildren(...(show ? [memberForm()] : []));
  return (show ? $('#member-name') : msg).focus();
}

async function addMember(e) {
  e.preventDefault();
  const name = $('#member-name').value.trim(), text = $('#member-role').value;
  const taken = Object.keys(S.team?.team || {});
  const wrong = !/^[a-z][a-z0-9]{0,10}$/.test(name) ? 'A name is 1 to 11 small letters and digits, starting with a letter.'
    : taken.includes(name) ? `${name} is taken in this task; pick another name.`
      : !text.trim() ? 'Say what this member is for.' : '';
  $('#member-error').textContent = wrong;
  if (wrong) return;
  $('#member-save').disabled = true;
  const r = await api.addMember(name, $('#member-base').value, $('#member-model').value, text);
  $('#member-save').disabled = false;
  if (!r.ok) { $('#member-error').textContent = r.status; return; }
  toggleMember(false);
  status(`Added ${name} to the team. The coordinator was told.`, 'ok');
  refreshTeam();
}

async function removeFromTeam(name) {
  const r = await api.removeFromTeam(name);
  if (!r.ok) { paintCards(); return status(`Not deleted: ${r.status}`, 'bad'); }
  status(`Deleted ${name} from the team.`, 'ok');
  return refreshTeam();
}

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
  else setLayout(Layout.open(S.layout, CHAT_TAB));
  return true;
}
const back = () => go('chat');

async function filesLevel(sub) {
  const r = await api.call('files_list', { sub, compact: prefs.compactFolders });
  if (!sub) Panes.said('files', r.error);
  if (r.error) throw new Error(r.error);
  return r.entries;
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

function toggleLinks(show) {
  S.linksOpen = show ?? !S.linksOpen;
  $('#links-panel').hidden = !S.linksOpen;
}

function toggleHelp(show) {
  const box = $('#help');
  box.hidden = !(show ?? box.hidden);
  keyed($('#help-box'), 'help', () => [h('h2', { text: 'ai_sloth · keys' }), iconBtn('close', { class: 'icon-btn dlg-x' }, 'Close (Esc)'), KEYS.map(([k, d]) => [h('div', { class: 'k', text: k }), h('div', { class: 'd', text: d })])]);
  (box.hidden ? msg : $('#help-box')).focus();
}

function showPicture(url) {
  if (!url) return;
  $('#viewer img').src = url;
  $('#viewer img').hidden = false;
  $('#viewer-box').replaceChildren();
  $('#viewer').hidden = false;
}

function showChart(box) {
  $('#viewer img').hidden = true;
  $('#viewer-box').replaceChildren(...[...box.children].map((el) => el.cloneNode(true)));
  $('#viewer').hidden = false;
}

function waitingItems() {
  const lightRow = (find, head = (r) => r.head) => () => { back(); const row = find(); if (row) lightUp(head(row), 'start'); };
  return [
    ...waitingPerms().map((p) => ({ key: `perm:${p.id}`, perm: p, glyph: 'key', role: 'warn', title: `${p.role} asks permission`, detail: p.what,
      go: lightRow(() => S.rows.find((r) => r.permRow && r.it.id === p.id), (r) => r.permRow.head) })),
    ...(S.st?.waiting || []).map((q) => ({ key: `Q${q}`, glyph: 'help', role: 'warn', title: `Question ${q}`, detail: S.st.asks[q]?.question || '',
      go: () => {
        lightRow(() => [...S.rows].reverse().find((r) => r.head && r.it.q === q))();
        if (!document.querySelector(`#items .answer-form[data-q="${q}"]`)) answerInBox(q);
      } })),
    ...waitingCards().map((c) => ({ key: `card:${c.id}.${c.version}`, glyph: 'task_alt', role: 'info', title: `Approval card ${c.id}`, detail: c.title || '',
      go: lightRow(() => S.rows.find((r) => r.cardRow && r.it.card === c.id && r.it.version === c.version), (r) => r.cardRow.head) })),
    ...rolesAtPrompt().map((r) => ({ key: `prompt:${r}`, glyph: 'hourglass_top', role: 'warn', title: `The ${r} waits for your answer`, detail: 'At a prompt in its terminal', go: () => showPeek(r) })),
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

const overlay = () => ['#tasks', '#secret', '#member', '#mode', '#help', '#viewer', '#board'].map($).find((m) => !m.hidden);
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

function onKey(e) {
  if (document.querySelector('dialog[open]')) return null;
  const over = overlay();
  if (over && e.key === 'Tab') return keepTabInside(e, over);
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('[role="button"], [data-term]')) { e.preventDefault(); return e.target.click(); }
  const command = e.ctrlKey || e.metaKey, empty = !msg.value, bound = commandOf(e);
  if (bound && (!over || bound[2] === 'help') && bound[3]() !== false) return e.preventDefault();
  if (e.key === 'Escape') {
    if (!$('#task-quick').hidden) toggleTaskQuick(false);
    else if (!$('#tasks').hidden) toggleTasks(false);
    else if (!$('#secret').hidden) toggleSecret(false);
    else if (!$('#member').hidden) toggleMember(false);
    else if (!$('#pad-box').hidden && S.view === 'pad') togglePadNew(false);
    else if (!$('#mode').hidden) toggleMode(false);
    else if (!$('#help').hidden) toggleHelp(false);
    else if (!$('#viewer').hidden) $('#viewer').hidden = true;
    else if (Board.isOpen()) Board.toggle(false);
    else if (S.linksOpen) toggleLinks(false);
    else if (document.querySelector('.rv-edit, .sg-note')) closeEditor();
    else return null;
  } else if (e.key === 'PageUp' || e.key === 'PageDown') page(e.key === 'PageUp' ? -1 : 1);
  else if (command && empty && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && S.layout.sideOpen) { sideWidth(S.layout.sideWidth + (e.key === 'ArrowLeft' ? -16 : 16)); setLayout(S.layout); }
  else return onInputKey(e, empty);
  return e.preventDefault();
}

function onInputKey(e, empty) {
  const modified = e.ctrlKey || e.metaKey || e.altKey;
  if (e.target !== msg) {
    if (e.key.length === 1 && e.key !== ' ' && !modified && !overlay() && S.view === 'chat' && !e.target.closest?.('textarea, input, select, button, a[href], [tabindex]:not([tabindex="-1"]), .monaco-editor, .menu, #panel')) msg.focus();
    else return;
  }
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!e.repeat) submit(); return; }
  if (empty && !modified && e.key === '?') { e.preventDefault(); toggleHelp(true); return; }
  const atHistory = S.histPos < S.history.length ? msg.value === S.history[S.histPos] : empty;
  if (atHistory && e.key === 'ArrowUp' && S.histPos > 0) {
    e.preventDefault();
    msg.value = S.history[--S.histPos];
    grow();
  } else if (atHistory && e.key === 'ArrowDown' && S.histPos < S.history.length) {
    e.preventDefault();
    msg.value = S.history[++S.histPos] || '';
    grow();
  }
}

function wire() {
  document.addEventListener('keydown', onKey);
  for (const part of [wirePad, wireSkills, wirePeek,wireTasks, wireComposer, wireSuggest, wireShell]) part();
  $('#new-hint').addEventListener('click', () => toBottom());
  let lastTop = 0;
  $('#chat').addEventListener('scroll', () => {
    const chat = $('#chat');
    if (atBottom(chat)) S.stick = true;
    else if (chat.scrollTop < lastTop) S.stick = false;
    lastTop = chat.scrollTop;
    paintNewHint(false);
  });
  const pin = new ResizeObserver(() => chatShown() && (S.stick || atBottom($('#chat'))) && toBottom());
  for (const el of ['#chat', '#items', '#pending', '#working']) pin.observe($(el));
  $('#mode').addEventListener('click', (e) => { if (e.target === $('#mode')) toggleMode(false); });
  $('#help').addEventListener('click', () => toggleHelp(false));
  $('#viewer').addEventListener('click', () => { $('#viewer').hidden = true; });
  $('#resizer').addEventListener('mousedown', dragSide);
  $('#resizer').addEventListener('dblclick', () => { sideWidth(Layout.SIDE.start); setLayout(S.layout); });
  $('#grp-team').addEventListener('click', (e) => {
    const d = e.target.closest('[data-ask], [data-keep], [data-remove]')?.dataset;
    if (d) {
      S.teamAsk = d.ask ?? null;
      paintCards();
      return d.remove && removeFromTeam(d.remove);
    }
    const twist = e.target.closest('.twist');
    if (twist) { prefs.foldedRoles[twist.dataset.twist] = !prefs.foldedRoles[twist.dataset.twist]; savePrefs(); return paintCards(); }
    const c = e.target.closest('.card');
    if (!c) return null;
    return c.classList.contains('current') ? hideSession(c.dataset.role) : showPeek(c.dataset.role);
  });
  $('#secret-add').addEventListener('click', () => openSecretForm(''));
  $('#team-add').addEventListener('click', () => toggleMember(true));
  $('#chat-new').replaceWith(withId(M3.iconButton({ icon: 'add', label: 'New session', onClick: () => newChat() }), 'chat-new', { 'aria-haspopup': 'dialog' }));
  $('#grp-chats').addEventListener('click', (e) => { const end = e.target.closest('[data-end]'), row = e.target.closest('[data-chat]'); if (end) endChat(end.dataset.end); else if (row && !e.target.closest('input')) pickChat(row.dataset.chat); });
  $('#grp-chats').addEventListener('dblclick', (e) => { const row = e.target.closest('[data-chat]'); if (row && e.target.closest('.truncate')) renameChat(row.dataset.chat); });
  $('#grp-chats').addEventListener('keydown', (e) => {
    const row = e.target.closest?.('[data-chat]');
    if (!row || e.target !== row) return;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pickChat(row.dataset.chat); }
    if (e.key === 'F2') { e.preventDefault(); renameChat(row.dataset.chat); }
  });
  $('#items').addEventListener('click', (e) => { const b = e.target.closest('[data-pin]'), c = e.target.closest('.note-picture'); if (b) pinNote(b.dataset.pin); else if (c) showChart(c); });
  $('#secret').addEventListener('mousedown', (e) => e.target === $('#secret') && toggleSecret(false));
  S.finds = { pad: Files.finder($('#pad-body')), chat: Files.finder($('#items')) };
  $('#view-pad .fv-float').append(S.finds.pad.bar);
  $('#chat-find').append(S.finds.chat.bar);
  S.filesTree = Files.tree($('#grp-files'), {
    load: filesLevel, onOpen: (path) => openFile(path), onMenu: fileMenu, onMove: dropFile, onRename: renameFile,
  });
  api.files.onChanged((paths) => { S.filesTree?.refresh(paths); diskChanged(paths); Scm.changed(); });
  addEventListener('sloth:scm-updated', () => { refreshTeam(true); refreshDiffs(); });
  addEventListener('sloth:scm-refresh-needed', () => Scm.refresh().finally(Scm.refreshed));
  document.querySelectorAll('.group').forEach(wireFold);
  document.querySelectorAll('button.add[title], button.icon-btn[title]').forEach((b) => M3.tooltip(b, b.title));
  M3.pressShapes(':is(.icon-btn, button.add, .pin, .tiny, .alert-restart, #mode-box .ap-buttons button:not([data-variant]), #tasks-list button, #tasks-pages button, .member-line .twist, .plan-old, .alert-cmd, button.crumb, .chip .remove):not(:disabled)');
  $('#files-refresh').dataset.refresh = 'files';
  Panes.reloads('files', () => S.filesTree.refresh());
  Panes.reloads('team', refreshTeam);
  const openDirs = () => [...document.querySelectorAll('#grp-files .ft-dir[aria-expanded="true"]')].filter((r) => !r.closest('.tree-sticky'));
  $('#files-collapse').addEventListener('click', () => openDirs().reverse().forEach((r) => r.click()));
  const collapseOff = () => { const off = !openDirs().length; $('#files-collapse').disabled = off; $('#files-collapse').dataset.tip = off ? 'No folder is open: nothing to collapse' : 'Collapse all folders'; };
  new MutationObserver(collapseOff).observe($('#grp-files'), { childList: true, subtree: true, attributeFilter: ['aria-expanded'] });
  collapseOff();
  const follow = (e) => {
    const linked = e.target.closest?.('[data-href]'), term = e.target.closest?.('[data-term]');
    if (linked) { e.preventDefault(); openLink(linked.dataset.href, linked.closest('#chat') ? howOpened(e) : null); }
    else if (term) { const [word, meaning] = S.st.terms[Number(term.dataset.term)]; status([h('b', { text: `${word}: ` }), meaning]); }
  };
  document.addEventListener('click', follow);
  document.addEventListener('keydown', (e) => e.key === 'Enter' && e.target.dataset?.href && follow(e));
  document.addEventListener('mouseup', (e) => {
    const sel = String(getSelection()).trim();
    if (sel && e.target.closest?.('#chat, .view-file, #view-pad, #build-pin') && !e.target.closest('textarea, input, .monaco-editor')) api.copy(sel);
  });

}

async function start() {
  S.info = await api.info();
  buildShell();
  S.layout = Layout.layoutOf(prefs.layout[S.info.issue], { activity: prefs.sideTab?.[S.info.issue], sideOpen: prefs.side, sideWidth: prefs.sideW });
  wire();
  applyLayout();
  try {
    if (localStorage.getItem('sloth-open-screen') === S.info.issue) showPeek('coordinator');
    localStorage.removeItem('sloth-open-screen');
  } catch {}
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
  S.router = Refresh.router({ run: (name) => ROUTE_RUNS[name](), shown: () => !document.hidden });
  api.onChanged((paths) => S.router.changed(paths));
  api.onTasksChanged(() => S.router.mark('tasks'));
  api.onTerminalsChanged((t) => S.router.mark(t.status ? 'working' : 'terminals'));
  await refreshState();
  refreshTeam();
  syncShells();
  api.sessionsBack().then((r) => { if (r.back?.length) { status(`Resumed with their history: ${r.back.map(roleName).join(', ')}.`); refreshTeam(); } });
  paintSecrets();
  api.term.onData(() => {
    clearTimeout(peekChangeTimer);
    peekChangeTimer = setTimeout(refreshPeek, 150);
  });
  addEventListener('visibilitychange', cameBack);
  addEventListener('focus', cameBack);
}
const refreshAsking = () => { refreshTasks(); refreshState(); refreshTeam(true); };
const ROUTE_RUNS = {
  asking: refreshAsking,
  cards: () => { refreshState(); dispatchEvent(new Event('sloth:cards-changed')); },
  group: () => [refreshTasks, refreshState, refreshTeam, refreshPeek].forEach((f) => f()),
  tasks: () => refreshTasks(),
  team: () => refreshTeam(),
  terminals: () => { syncShells(); refreshTeam(); },
  working: () => { refreshTeam(true); refreshTasks(); },
  comments: () => once('comments', refreshComments),
  taskdocs: () => once('taskdocs', refreshTaskDocs),
  db: () => { ROUTE_RUNS.group(); ROUTE_RUNS.taskdocs(); },
};

window.__debug = () => ({ v: msg.value, since: Date.now() - S.promptSince, id: S.promptId, peek: S.peek?.prompt?.id, view: S.view, role: S.role,
  active: document.activeElement.id || document.activeElement.tagName, status: S.statusKind, says: $('#status').textContent, card: [S.cardMode, Date.now() - S.cardSince] });

addEventListener('DOMContentLoaded', start);
