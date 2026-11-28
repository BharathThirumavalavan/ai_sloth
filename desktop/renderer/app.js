'use strict';
// The window: paints what the bridge reads from the group's files and sessions, and sends only what the user types or
// clicks. Every part repaints only when what it shows changed, so polls never flicker or move the scroll.
// This file holds what every part uses (the state S, the helpers, reading) and the frame around them: the title bar's
// task, the chat's rows, the side bar, the layout, the keys. The parts load after it and share its names: shell.js (the
// status bar, the panel, the menus), docs.js (the editor groups and their tabs), plan.js, cards.js, pad.js, skills.js, peek.js,
// tasks.js, composer.js, suggest.js.
const api = window.sloth;
const { markdown, inline, ansi, markColour, hm, firstChange } = window.MD;
const $ = (s) => document.querySelector(s);
const msg = $('#msg');

const STATES = { working: ['●', 'running'], idle: ['○', 'idle'], waiting: ['●', 'asks you'], stopped: ['●', 'stopped'] };
// a Team row's small icon, by the card it works under (files.js ICONS); a solo session leads, as a coordinator does
// where an approval card stands: [mark, words]
const CARD_STATES = { waiting: ['●', 'waiting for you'], approved: ['✅', 'Approved'], used: ['✅', 'Approved and done'], change: ['✏️', 'Change asked'],
  rejected: ['❌', 'Rejected'], replaced: ['○', 'Replaced'], invalid: ['○', 'Not a valid card'] };
// A question card or a plan that appeared this recently is not answered yet: a key already on its way (a digit or an
// Enter meant for something else) must never count as the user's answer to it.
const SETTLE_MS = 700;
// The keys, VS Code's where the window has the same command. A row with a command id is a command: onKey runs it on its
// key, the help lists it and the command palette runs it; its run answers false when it has nothing to do here.
const KEYS = [
  ['Enter', 'send · Shift+Enter: new line'],
  ['Paste, drop or the +', 'attach files'],
  ['↑ / ↓', 'bring back something you sent'],
  ['ctrl+shift+p', 'Show all commands', 'commands', () => Palette.open('>')],
  ['ctrl+p', 'Go to file', 'quickOpen', () => Palette.open('')],
  ['ctrl+`', 'Toggle the terminal panel', 'terminal', () => Panel.toggle()],
  ['ctrl+j', 'Toggle the panel', 'panel', () => Panel.toggle()],
  ['ctrl+b', 'Toggle the side bar', 'sideBar', () => toggleSide()],
  ['ctrl+alt+i', 'Show Chat', 'chat', () => showChat()],
  ['ctrl+shift+e', 'Show Explorer', 'explorer', () => showSidePart('code')],
  ['ctrl+shift+f', 'Search in files', 'search', () => focusSearch()],
  ['ctrl+shift+g', 'Show Source Control', 'scm', () => showSidePart('scm')],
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
  ['ctrl+l', 'Show links and servers', 'links', () => toggleLinks()],
  ['f1', 'Show the keys (also ? in an empty message box)', 'help', () => toggleHelp()],
  ['click', 'open a file, a change or a session as a tab; Chat, the first sidebar tab, opens the chat again'],
  ['1, 2, 3', 'pick that answer'],
  ['PgUp / PgDn', 'scroll'],
  ['ctrl + / − / 0', 'larger, smaller or normal text'],
];

const S = {
  info: null, st: null, team: null,
  // view, role and smith are set only by applyLayout(), so they always match the tab on screen
  view: 'chat', role: null, smith: false, diff: null, peek: null,
  rows: [],                                                         // the chat as painted: {key, el, head, it}
  mode: { vibe: false, level: 'hands', agreed_at: null, always: [] }, autoTried: {},
  planRowOpen: {}, stepShown: null, stepOpen: false, planKey: null, planSince: 0, promptId: null, promptSince: 0,
  announced: null, linksOpen: false, stick: true, statusKind: '',
  cardKey: null, cardSince: 0, cardMode: null,  // the approval card pinned above the input, and which step of answering it shows
  padId: null, padEdit: null, padAsk: null, padFiles: [], restartAsk: null, terms: new Map(), termFocus: null, tasks: [], taskAsk: null, taskPage: 0, newFolder: null,
  attachments: [], history: [], histPos: 0, busy: {}, stateAsked: 0, stateShown: 0, peekAsked: 0, teamAsked: 0, teamStale: 0, statusOf: null,
  held: {},  // the lists that wait to be sent, by kind and task (see held)
  doc: null, fileFind: null, finds: null, filesTree: null, changedKey: null,  // the file on the file page and its find box; the pad's and the diff's find boxes; the Files tree
};
const prefs = Object.assign({ side: false, sideW: 300, folded: {}, foldedRoles: {}, foldedDirs: {}, split: true, layout: {}, compactFolders: true }, (() => {
  try { return JSON.parse(localStorage.getItem('sloth-prefs')) || {}; } catch { return {}; }
})());
const savePrefs = () => { try { localStorage.setItem('sloth-prefs', JSON.stringify(prefs)); } catch { /* kept for this window only */ } };

// ---- small helpers ---------------------------------------------------------------------------------------------
const { h, link, dom } = Files;
// A colour variable as #rrggbb, for what reads only that (the editor, the terminal, a frame): the window's colours are
// made from the theme in oklch.
function cssHex(name) {
  const probe = document.body.appendChild(h('i', { style: { color: `var(--${name})` } }));
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = getComputedStyle(probe).color;
  probe.remove();
  ctx.fillRect(0, 0, 1, 1);
  return `#${[...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}
// Appearance sets the four theme colours on the page: open editors and terminals take them at once.
const themeKey = () => ['primary', 'secondary', 'tertiary', 'background'].map((k) => document.documentElement.style.getPropertyValue(`--theme-${k}`)).join();
let themeWas = themeKey();
new MutationObserver(() => {
  if (themeKey() === themeWas) return;
  themeWas = themeKey();
  Editor.retheme();
  for (const f of document.querySelectorAll('iframe[src="term.html"]')) f.contentWindow?.termTheme?.();
}).observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });
// A word the task gave a meaning: the meaning is shown by the page's own small card, not the desktop's tooltip.
function withMeaning(el, attrs) {
  const term = attrs['data-term'] !== undefined && S.st?.terms?.[Number(attrs['data-term'])];
  if (term) { el.dataset.term = attrs['data-term']; el.dataset.meaning = term[1]; el.setAttribute('aria-description', term[1]); el.tabIndex = 0; }
}
const md = (text) => markdown(text).map((node) => dom(node, withMeaning));
// A pin drawn as a pin: outlined when off, filled when on. Its words are in the button's label and tooltip.
function pinIcon() {
  const s = h('span', { class: 'pin-icon', 'aria-hidden': 'true' });
  s.innerHTML = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" stroke-linecap="round"><path d="M5.5 1.8h5l-.7 4.4 2.4 2.6H3.8l2.4-2.6z"/><path d="M8 8.8v5.4"/></svg>';
  return s;
}
function showMeaning(e) {  // under the word, or above it when there is no room below; always inside the window, never over the "…is working" line or the message box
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

// Make `old` look like `fresh` by changing only the texts and attributes that differ, so a row under the pointer
// stays the same element while its text updates. Only for parts whose clicks are handled by their container.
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

// Repaint an element only when what it shows changed. `soft`: update in place (see morph).
function keyed(el, key, build, soft) {
  key = typeof key === 'string' ? key : JSON.stringify(key);
  if (el._key === key) return false;
  el._key = key;
  const kids = [build()].flat(Infinity).filter((x) => x != null && x !== false).map((x) => (typeof x === 'string' ? document.createTextNode(x) : x));
  if (soft && el.childNodes.length === kids.length) [...el.childNodes].forEach((c, i) => morph(c, kids[i]));
  else el.replaceChildren(...kids);
  return true;
}
// Items hold plain values only, so they key the paint.
function sideList(el, { items, selected = null, label, onPick, empty = null }) {
  keyed(el, [items, selected, empty?.outerHTML], () => (items.length ? M3.list({ items, selected, label, onSelect: onPick }) : empty));
}
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const capital = (word) => word.charAt(0).toUpperCase() + word.slice(1);
const atBottom = (el) => el.scrollHeight - el.scrollTop - el.clientHeight < 24;
const rolesAtPrompt = () => Object.entries(S.team?.team || {}).filter(([, t]) => t.state === 'waiting').map(([r]) => r);
const watchingSession = () => !!S.role && !S.smith;
const isSession = (role) => !!S.team?.team?.[role];  // a Claude session of the team, not one of the user's plain shells
const shellOf = (name) => (S.team?.terminals || []).find((t) => t.name === name);
// The task's Linear issue as its key (ABC-12), read from its link; null without one.
const issueKey = () => /\/issue\/([A-Za-z]+-\d+)/.exec((S.team?.links || []).find(([n]) => n === 'LINEAR')?.[1][0]?.[1] || '')?.[1].toUpperCase() ?? null;
const waitingCards = () => (S.st?.cards || []).filter((c) => c.state === 'waiting' && c.newest);
const waitingPerms = () => (S.st?.perms || []).filter((p) => p.state === 'waiting');  // a session's permission prompt, answered in the chat

// A button that is only an icon: its name is in its label and its hint, never left to the picture alone.
function iconBtn(name, data, label) {
  const b = h('button', { class: 'icon-btn', 'aria-label': label, title: label, ...data });
  b.append(Files.icon(name));
  return b;
}
// The two answers to "delete this? / restart it?": a red tick that does it and a cross that leaves it as it is.
function confirmBtns(yes, yesData, noData) {
  const b = iconBtn('tick', yesData, yes);
  b.classList.add('danger');
  return [b, iconBtn('close', noData, 'No, keep it as it is')];
}

// A side bar group's fold, kept by its name.
function wireFold(g) {
  const name = g.dataset.group, fold = g.querySelector('.fold');
  if (!fold) return;  // Search has no fold
  const show = () => { fold.setAttribute('aria-expanded', String(!prefs.folded[name])); g.classList.toggle('is-folded', !!prefs.folded[name]); };
  show();
  fold.addEventListener('click', () => { prefs.folded[name] = !prefs.folded[name]; show(); savePrefs(); if (S.st) paintSideBar(); });
}

// The few words beside a side bar group's title; `onlyFolded`: shown only while the group is folded.
function foldSum(name, text, onlyFolded, count) {
  const el = document.querySelector(`.group[data-group="${name}"] .fold-sum`);
  el.parentElement.querySelector('.fold-count')?.remove();
  const badge = count && M3.countBadge({ count, role: 'neutral', label: text });
  if (badge) { badge.classList.add('fold-count', 'ml-auto'); el.before(badge); }
  el.textContent = text;
  el.classList.toggle('when-folded', !!onlyFolded);
  el.closest('.fold').title = onlyFolded ? text : '';  // hidden while open: the title's tooltip still says it
}

// The line under the input. A "sent" fades after a few seconds; a "not sent" stays until the user types again.
let statusTimer;
function status(text, kind = '') {
  const el = $('#status');
  S.statusKind = el.className = kind;
  S.statusOf = null;
  el.replaceChildren(...(Array.isArray(text) ? text : [text || '']));
  el.title = el.textContent;  // the line is cut to one row; all of it shows on hover
  clearTimeout(statusTimer);
  if (kind === 'ok' || (!kind && text)) statusTimer = setTimeout(() => status(''), 3000);  // a toast fades; an error stays until the next typing
}

const say = (r) => status(`${r.ok ? '✓' : '✗'} ${r.error || r.status}`, r.ok ? 'ok' : 'bad');  // what a request answered

// ---- reading: the group's files, the team, one session's screen ----------------------------------------------
async function once(name, fn) {  // one request of a kind at a time: a slow answer never stacks them up
  if (S.busy[name]) return;
  S.busy[name] = true;
  try { await fn(); } finally { S.busy[name] = false; }
}

async function refreshState(force) {
  const asked = ++S.stateAsked;
  const r = await api.call('state', { since: force ? null : S.st?.stamp || null });
  if (asked < S.stateShown) return;  // an older answer that arrived after a newer one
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

const refreshTeam = () => once('team', async () => {
  const asked = ++S.teamAsked, r = await api.call('team');
  if (r.error) return status(`Could not read the team: ${r.error}`, 'bad');
  if (asked <= S.teamStale) return null;  // asked before a terminal opened: it would close that terminal's tab
  S.team = r;
  // "not sent: answer its question first" goes once a team read asked after it shows that question gone
  if (S.statusOf && asked > S.statusOf.after && !rolesAtPrompt().includes(S.statusOf.role)) status('');
  paintTeam();
  return announceWaiting();
});

const refreshPeek = () => once('peek', async () => {
  const role = S.role, asked = S.peekAsked;
  if (!watchingSession() || !isSession(role)) return null;  // a plain shell has no screen to read: only its live terminal
  const r = await api.call('peek', { role });
  if (asked !== S.peekAsked) return null;  // the user answered or moved on meanwhile: this screen is already old
  if (r.error) return status(`Could not read the ${role}'s screen: ${r.error}`, 'bad');
  S.peek = r;
  return paintPeek();
});

// ---- the task in the title bar, what waits (the bell), and the alerts over the chat -----------------------------
function paintTop() {
  const st = S.st;
  if (!st) return;
  document.title = `${S.info?.app || 'ai_sloth'} · ${st.name}`;
  paintCommandCenter();
  const roles = rolesAtPrompt(), waits = waitingItems(), n = waits.length;
  const bell = $('#bell');
  const named = waits.map((w) => w.name).filter(Boolean);
  const said = n ? `${n} wait${n === 1 ? 's' : ''} for you${named.length ? `: ${named.join(', ')}` : ''}. Click to see ${n === 1 ? 'it' : 'them'}` : 'Nothing waits for you';
  bell.querySelector('.count').replaceChildren(...(n ? [M3.countBadge({ count: n, role: 'warn', label: said })] : []));
  bell.setAttribute('aria-label', said);
  bell.title = said;
  bell.classList.toggle('waits', n > 0);
  bell.classList.toggle('none', !n);  // nothing waits: nothing to click, and its place stays so the title never moves
  const restart = { ai_sloth: `${S.info?.app || 'ai_sloth'} resume ${st.name}`, 'ai-plier': 'ai-plier (in its folder)' }[st.brand] || `claude-group resume ${st.issue}`;
  const notices = Object.entries(S.team?.team || {}).filter(([, m]) => m.notice).map(([r, m]) => `⚠ The ${r}'s own screen says: ${m.notice}`);
  keyed($('#alerts'), [roles, S.team?.ok, S.team?.team?.coordinator?.state, !S.team, restart, notices, st.settings_problem, S.restartAsk], () => [
    st.settings_problem ? h('div', { class: 'alert-amber', title: 'ai_sloth settings says where the settings file is and what it may hold', text: `⚠ A setting cannot be used, so the usual steps and side bar show. ${st.settings_problem}` }) : null,
    notices.map((text) => h('div', { class: 'alert-amber', text })),
    roles.map((r) => withId(M3.statusChip({ role: 'warn', label: `The ${r} waits for your answer.`, onClick: () => showPeek(r) }), null, { title: 'Click to see it', class: 'self-start' })),
    !S.team ? h('div', { class: 'alert-dim', text: '… checking the team' })
      : !S.team.ok ? h('div', { class: 'alert-red', text: '⚠ The sessions cannot be reached: the team\'s state is unknown and lines cannot be sent.' })
        : S.team.team.coordinator?.state === 'stopped' && h('div', { class: 'alert-red' }, ...(S.restartAsk?.role === 'coordinator'
          ? ['Restart the coordinator? It keeps its history.', ...confirmBtns('Yes, restart the coordinator', { onclick: () => restartCoordinator(true) }, { onclick: () => restartCoordinator(false) })]
          : ['■ The coordinator is stopped. ',
            st.brand === 'ai-plier' ? null : h('button', { class: 'alert-restart', text: 'Restart', title: 'Restart the coordinator (asks first)', onclick: () => restartCoordinator() }),
            st.brand === 'ai-plier' ? 'Start a new one with: ' : ' or in a terminal: ',
          h('code', { class: 'alert-cmd', title: 'Copy the command', onclick: () => { api.copy(restart); status('Copied the command.', 'ok'); }, text: restart }, Files.icon('copy'))])),
  ]);
}

// Restart on the stopped coordinator's alert: asks first (as a session's own page does), then restarts it with its history.
async function restartCoordinator(yes) {
  S.restartAsk = yes === undefined ? { role: 'coordinator', model: null } : null;
  if (yes) {
    status('Restarting the coordinator…');
    say(await api.restartSession('coordinator', null));
    refreshTeam();
  }
  paintTop();
}

// Something new waits for the user: the bell lights and, when the window is not in front, the desktop says so.
function announceWaiting() {
  const st = S.st;
  if (!st || !S.team) return;  // only once both are read, so opening the window announces nothing
  const now = new Set([...st.waiting.map((q) => `Q${q}`), ...rolesAtPrompt().map((r) => `prompt:${r}`), ...waitingCards().map((c) => `card:${c.id}.${c.version}`), ...waitingPerms().map((p) => `perm:${p.id}`)]);
  const fresh = S.announced ? [...now].filter((k) => !S.announced.has(k)) : [];
  S.announced = now;
  if (!fresh.length) return;
  const bell = $('#bell'), k = fresh[fresh.length - 1];
  bell.classList.remove('ring');
  void bell.offsetWidth;  // restarts the animation
  bell.classList.add('ring');
  api.notify(`${st.name}: waiting for you`, k.startsWith('Q') ? st.asks[k.slice(1)]?.question || 'A question waits for you'
    : k.startsWith('card:') ? `Approval: ${waitingCards().find((c) => `card:${c.id}.${c.version}` === k)?.title || 'a card waits for your answer'}`
    : k.startsWith('perm:') ? ((p) => (p ? `The ${p.role} asks to use ${p.tool}: ${p.what.slice(0, 120)}` : 'A session asks for a permission'))(waitingPerms().find((x) => `perm:${x.id}` === k))
      : `The ${k.slice(7)} asks you something`);
}

// ---- the chat: notes and the user's own lines, in time order ---------------------------------------------------
const itemKey = (it) => (it.type === 'plan' ? `plan|${it.at}|${it.version}` : it.type === 'permission' ? `permission|${it.at}|${it.id}` : it.type === 'card' ? `card|${it.at}|${it.card}|${it.version}` : it.type === 'report' ? `report|${it.at}|${it.report}`
  : it.type === 'said' ? `said|${it.at}|${it.text.length}` : it.type === 'status' ? `status|${it.msg}` : `${it.type}|${it.at}|${it.type === 'you' ? it.text : `${it.title}|${it.body.length}`}|${(it.files || []).length}`);

function attachmentUrl(p) {
  const dir = `${S.info.folder}/attachments/`;
  return p && p.startsWith(dir) ? `sloth://att/${encodeURIComponent(S.info.issue)}/${encodeURIComponent(p.slice(dir.length))}` : null;
}

function thumbs(files) {
  return h('div', { class: 'thumbs' }, files.map((f) => {
    const still = f.kind === 'image' ? attachmentUrl(f.path) : f.kind === 'video' ? attachmentUrl((f.frames || [])[0]) : null;
    return h('button', { class: 'thumb', title: f.kind === 'image' ? `${f.name} · click to enlarge` : `${f.name} · click to open`,
      onclick: () => (f.kind === 'image' ? showPicture(still) : api.open(f.path)) },
    still ? h('img', { src: still, alt: f.name, loading: 'lazy' }) : h('span', { class: 'file-name', text: f.name }),
    f.kind === 'video' && h('span', { class: 'play', text: '▶ video' }));
  }));
}

const reportSaid = (it) => `The ${it.who} ${it.did} piece of work ${it.point}${it.summary ? `: ${it.summary}` : ''}`;

// One chat row: {el, head}. `head` is a note's title line, repainted when its question is answered.
function buildItem(it) {
  if (it.type === 'you') {
    const ticks = h('span', { class: 'ticks', 'data-at': it.at || '' }), noReply = h('div', { class: 'no-reply', role: 'status', hidden: true });
    const { quote, rest } = splitQuote(it.text);
    const bubble = M3.messageBubble({ from: 'user', content: [quote ? quoteNode(quote) : null,
      ...rest.split(/(https?:\/\/[^\s<>)\]]+)/).map((part, i) => (i % 2 ? inline(part).map((n) => dom(n)) : part)).flat(), ticks] });
    bubble.firstChild.classList.add('bubble');
    return { noReply, el: h('div', { class: 'item you', 'data-at': it.at || null, 'data-time': it.at ? hm(it.at) : null }, it.files?.length ? thumbs(it.files) : null, bubble, noReply) };
  }
  if (it.type === 'card') return buildCardRow();
  if (it.type === 'permission') return buildPermRow();
  if (it.type === 'plan') return { planRow: true, el: h('div', { class: 'item plan-item' }) };
  if (it.type === 'status') return { el: h('div', { class: 'item status' }, M3.statusLine({ author: it.author, time: hm(it.at), text: `${it.text} msg:${it.reply_to}`, onLink: openChip })) };
  // a point report the builder or tester just wrote (bridge.py report_events): one quiet line, the report a click away
  if (it.type === 'report') {
    const what = h('span', { class: 'what' });
    return { what, el: h('div', { class: 'item report-line' }, h('span', { class: 'dot', text: '✓' }), what, link('report', it.report)) };
  }
  // the coordinator answered in its own terminal, not with a note (bridge.py add_said): its words, quietly
  if (it.type === 'said') {
    return { el: h('div', { class: 'item said', 'data-at': it.at || null }, h('div', { class: 'said-label px-1 text-label-small text-on-surface-variant' }, 'The coordinator said in its terminal', h('span', { class: 'msg-time', text: ` · ${hm(it.at)}` })),
      M3.messageBubble({ from: 'agent', content: h('div', { class: 'note-body md' }, md(it.text)) })) };
  }
  const badge = withId(M3.statusBadge({ role: 'fail', icon: null, small: true }), null, { class: 'mr-2', hidden: true });
  const head = h('div', { class: 'head' }, h('span', { class: 'dot' }), h('span', { class: 'title' }, badge, it.title), h('span', { class: 'meta' }),
    h('button', { class: 'pin', 'data-pin': it.at }, pinIcon()));
  return { head, el: h('div', { class: 'item note', 'data-at': it.at || null }, it.asked && h('div', { class: 'asked', text: `You asked: "${it.asked}"` }), head,
    noteBody(h('div', { class: 'note-body md' }, md(it.body), it.mermaid && md(`\`\`\`mermaid\n${it.mermaid}\n\`\`\``),
      it.picture && h('div', { class: 'note-picture', role: 'button', tabindex: 0, title: 'Click to see it larger' }),
      it.files?.length ? thumbs(it.files) : null, it.report && h('p', {}, 'Full report: ', link(it.report, it.report)))),
    h('div', { class: 'answer' })) };
}

// The note form's own labels stay out of sight (the bold first line and the body carry them), and its tables are
// Material inline tables that keep the wide table's sideways wheel.
const FORM_LABEL = /^(What happened|What I need from you):?$/;
function noteBody(body) {
  for (const label of body.querySelectorAll(':scope > h4')) if (FORM_LABEL.test(label.textContent.trim())) label.remove();
  for (const box of body.querySelectorAll(':scope > .table-scroll')) {
    const t = box.querySelector('table');
    box.replaceWith(withId(M3.inlineTable({ columns: [...t.querySelectorAll('thead th')].map((th) => th.textContent),
      rows: [...t.querySelectorAll('tbody tr')].map((tr) => [...tr.children].map((td) => h('span', {}, ...td.childNodes))) }), null, { class: 'table-scroll w-fit rounded-medium bg-surface-container-low' }));
  }
  return body;
}

function paintHead({ head, it, el }) {
  const waiting = S.st.waiting.includes(it.q);
  paintAnswer(el.querySelector(':scope > .answer'), it.q, waiting && S.st.asks[it.q]);
  head.classList.toggle('waiting', waiting);
  head.classList.toggle('asked-q', !!it.q && !waiting);
  head.children[0].textContent = it.q && !waiting ? '✓' : '●';
  const badge = head.querySelector('[data-role]');
  badge.textContent = waiting ? `Question ${it.q}` : '';
  badge.hidden = !waiting;
  keyed(head.children[2], [it.q, waiting, hm(it.at)], () => (it.q
    ? [`Q${it.q} · `, waiting ? h('b', { text: 'waiting for you' }) : '✓ answered', h('span', { class: 'msg-time', text: ` · ${hm(it.at)}` })] : h('span', { class: 'msg-time', text: hm(it.at) })));
  const pinned = S.st.pad.some((e) => e.source?.note === it.at);
  head.children[3].classList.toggle('on', pinned);
  for (const [k, v] of [['aria-label', pinned ? 'Pinned on the notepad' : 'Pin this note to the notepad'], ['aria-pressed', String(pinned)],
    ['title', pinned ? 'This note is on the notepad' : 'Keep this note on the notepad']]) head.children[3].setAttribute(k, v);
}

// The newest "Build: changed from the plan" note stays at the top of the chat, under the plan, until the user unpins
// it (remembered per note); an "as planned" note stays in the chat only (coordinator.md, step 6).
function paintBuildPin() {
  const it = [...(S.st?.items || [])].reverse().find((x) => x.type === 'note' && /^Build: changed from the plan/i.test(x.title || ''));
  const key = it && `${S.st.issue}|${it.at}`, on = !!it && !prefs.buildUnpinned?.[key];
  const unpin = () => { prefs.buildUnpinned = { ...prefs.buildUnpinned, [key]: true }; savePrefs(); paintBuildPin(); };
  keyed($('#build-pin'), on ? [it, S.st?.terms?.length] : 'none', () => (on ? h('div', { class: 'plan-box build-box' },
    h('div', { class: 'plan-line' }, h('div', { class: 'plan-head' }, h('span', { class: 'eyebrow', text: 'Build' }), h('span', { class: 'build-title', text: it.title.replace(/^Build:\s*/i, '') })),
      h('button', { class: 'pin on', 'aria-label': 'Unpin the build message', 'aria-pressed': 'true', title: 'Unpin: the message stays in the chat, not at the top', onclick: unpin }, pinIcon())),
    h('div', { class: 'plan-detail md' }, md(it.body))) : []));
}

// Your lines get WhatsApp's marks: one grey tick once the coordinator has it (only a delivered line is kept), two
// green ticks once it is working on it (it worked since, or anything came back after the line).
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

// "no reply yet" under a line of the user's that no note answered in time (bridge.py chat_items: late_at). Painted
// with each team read too, since the state is read again only when a file changes.
function paintUnanswered() {
  if (!S.st) return;
  const stopped = S.team?.team?.coordinator?.state === 'stopped';
  S.rows.forEach((r, i) => {
    const it = S.st.items[i];
    if (!r.noReply || !it) return;
    const late = it.unanswered && Date.now() >= Date.parse(it.late_at), secs = Math.floor((Date.now() - Date.parse(it.at)) / 1000), mins = Math.floor(secs / 60);
    const text = !late ? '' : `no reply yet · ${stopped ? 'the coordinator is not running' : secs < 60 ? `${secs} s` : mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h ${mins % 60} min`}`;
    if (r.noReply.textContent !== text) { r.noReply.textContent = text; r.noReply.hidden = !text; }
  });
}

// A note answering "explain in detail", "again" or "how did it happen" (its form): its report, which the notepad
// holds under the report's file name, opens as a tab beside the chat when the note arrives. Once per note
// (remembered); the notes already there when the window opens stay shut.
const REPORT_FORMS = new Set(['detail', 'again', 'how']);
function openReports(firstPaint) {
  for (const it of S.st.items) {
    const key = `${S.st.issue}|${it.at}`;
    if (it.type !== 'note' || !REPORT_FORMS.has(it.form) || !it.report || prefs.reportOpened?.[key]) continue;
    const entry = S.st.pad.find((e) => e.title === it.report.split('/').pop());
    if (!firstPaint && !entry) continue;  // the report reaches the notepad just after its note: a later read has it
    prefs.reportOpened = { ...prefs.reportOpened, [key]: true };
    savePrefs();
    if (!firstPaint) openBesideChat({ kind: 'note', key: `note:${entry.id}`, id: entry.id });
  }
}
function openBesideChat(tab) {
  const chat = Layout.groupOf(S.layout, 'chat'), other = S.layout.groups.find((g) => g !== chat);
  if (!chat) return Tabs.open(tab);  // the chat is closed: nothing to stay beside
  if (other) Tabs.open(tab, { group: other.id });
  else {
    Tabs.open(tab, { group: chat.id });
    Tabs.split(chat.id, tab.key, 'right', { moveIt: true });
  }
  Tabs.show('chat', chat.id);  // beside the chat: the chat shows too, whatever its group showed before
}
// An agent's show_file: each new row opens its file at the line beside the chat, once (remembered per task)
function openShownFiles() {
  const rows = S.st.files_shown || [], seen = prefs.filesShown?.[S.st.issue];
  if (seen === rows.length) return;
  prefs.filesShown = { ...prefs.filesShown, [S.st.issue]: rows.length };
  savePrefs();
  if (seen !== undefined) for (const e of rows.slice(seen)) openFileBeside(e.path, e.line);
}

// A message the chat holds, scrolled to and lit for a moment, as a quote or a msg: link reaches it
function lightUp(el, block = 'center') {
  el.scrollIntoView({ block, behavior: 'smooth' });
  el.classList.remove('lit');
  void el.offsetWidth;  // restarts the animation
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

function paintItems() {
  paintBuildPin();
  const items = S.st.items, keys = items.map(itemKey), firstPaint = !S.rows.length;
  const from = firstChange(S.rows.map((r) => r.key), keys);
  if (from < S.rows.length || from < keys.length) {
    $('#chat').classList.toggle('jump', firstPaint);  // the first paint shows everything at once, without the arrival fade
    for (const r of S.rows.splice(from)) r.el.remove();
    const fresh = items.slice(from).map((it, i) => ({ key: keys[from + i], it, ...buildItem(it) }));
    $('#items').append(...fresh.map((r) => r.el));
    for (const r of fresh) {  // a note's picture is drawn once the note is on the page: its width decides the layout
      if (r.it.msg) r.el.dataset.msg = r.it.msg;
      const box = r.it.picture && r.el.querySelector('.note-picture');
      if (box) Viz.draw(box, r.it.picture);  // a flow of boxes and arrows, or a bar or line chart
      if (r.head) Figure.drawAll(r.el);  // its Mermaid diagrams and charts
    }
    S.rows.push(...fresh);
    if (firstPaint || S.stick) toBottom();
    else paintNewHint(true);
  }
  S.rows.forEach((r, i) => (r.head ? paintHead(r) : r.planRow ? paintPlanRow(r) : r.cardRow ? paintCardRow(r) : r.permRow ? paintPermRow(r)
    : r.what && (r.what.textContent = reportSaid(items[i]))));  // a rewritten report: its summary changes where it stands
  paintUnanswered();
  openReports(firstPaint);
  openShownFiles();
  paintStep();
}

// The chat stays at its newest line until the user scrolls up; then new notes wait behind a hint.
function toBottom() {
  const chat = $('#chat');
  S.stick = true;
  chat.scrollTop = chat.scrollHeight;
  paintNewHint(false);
}
// The way down while the chat is scrolled up: "Latest", or "New messages" once something new came meanwhile.
function paintNewHint(came) {
  const b = $('#new-hint');
  S.newBelow = !S.stick && (came || !!S.newBelow);
  b.hidden = S.stick;
  b.classList.toggle('new', S.newBelow);
  b.querySelector('.label').textContent = S.newBelow ? 'New messages' : 'Latest';
}

// A question that waits is answered in its own message: the choices it offers (one, or several) and a box to type in.
// It is not repeated anywhere else; a plain reply in the message box still answers the newest one.
function paintAnswer(slot, q, a) {
  keyed(slot, a ? [q, a.answer] : 'none', () => (!a ? [] : h('div', { class: 'answer-form mt-2 flex max-w-3xl flex-col gap-3 rounded-large bg-surface-container-high p-4 font-sans', 'data-q': String(q) },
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
      withId(M3.button({ label: 'Reject', icon: 'close', variant: 'outlined', size: 32, onClick: () => answerQuestion(q, true) }), null, { class: 'ask-reject', title: 'Not answering this one: the team stops waiting for it and carries on' })),
    h('div', { class: 'ask-error text-body-small text-error', role: 'alert' }))));  // what went wrong with this answer shows in its own form
}

async function answerQuestion(q, reject = false) {
  const form = document.querySelector(`#items .answer-form[data-q="${q}"]`);
  if (!form) return;
  const picked = [...form.querySelectorAll('.ask-choice input:checked')].map((i) => i.value);
  const r = await api.call('answer_question', reject ? { q, reject } : { q, picked, text: form.querySelector('.ask-text').value });
  form.querySelector('.ask-error').textContent = r.ok ? '' : `✗ ${r.error || r.status}`;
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

// ---- the side bar: changes and the team ------------------------------------------------------------------------
// The side bar shows the groups the task's settings list, in that order. A group left out is not drawn at all; one
// that has nothing to show (no changed files) still hides itself.
// The side bar's parts, picked in the activity strip at the window's left edge (as in VS Code), and the groups each
// holds. A part shows only its own groups; a part none of whose groups the side bar setting shows has no icon. Open
// Editors, Search and the commit graph are not settings: they come with Files, the Search part and Changes. Nor is the
// Rules part (the global notepads and their rules), nor the Skills part (one section per skills folder, skills:<plugin>,
// then Claude Code's own): they are every task's, so they always show.
const SIDE_TABS = { steps: 'chat', team: 'team', editors: 'code', files: 'code', search: 'search', repos: 'scm', changes: 'scm', graph: 'scm', pad: 'notes', secrets: 'notes', taskdocs: 'notes', tasknotes: 'notes',
  notepads: 'rules', rules: 'rules', skills: 'skills', builtin: 'skills' };
const WITH = { editors: ['files', -1], repos: ['changes', -1], graph: ['changes', 1] };  // shown, just before or after, wherever that group is
const ALWAYS = { search: 0, notepads: 0, rules: 1, skills: 2, builtin: 3, taskdocs: 1, tasknotes: 2 };  // groups no setting lists, and their place in their part
const SIDE_NAMES = { chat: 'Chat', team: 'Team', code: 'Explorer', search: 'Search', scm: 'Source Control', notes: 'Notes', rules: 'Rules', skills: 'Skills' };  // the side bar card's title
const ALWAYS_SHOWN = ['chat', 'search', 'rules', 'skills', 'notes'];  // Chat opens the chat's tab; the Notes part always has the task's docs and notes
function sideTab() {
  const order = S.st.side_bar || [], shown = Layout.ACTIVITIES.filter((t) => ALWAYS_SHOWN.includes(t) || order.some((n) => SIDE_TABS[n] === t));
  return [shown.includes(S.layout.activity) ? S.layout.activity : shown[0], shown];
}
const showSideTab = (tab) => {  // over Settings' side bar, the part under it shows rather than folding, as another part would
  const l = S.sideSettings ? { ...S.layout, sideOpen: false } : S.layout;
  S.sideSettings = false;
  if (tab === 'chat' && !chatShown()) showChat();  // the chat closed or behind another tab: Chat brings it, and only then folds as the others
  else setLayout(Layout.pick(l, tab));
};
const CHAT_TAB = { kind: 'chat', key: 'chat' };
const showChat = () => { S.sideSettings = false; setLayout(Layout.open({ ...S.layout, activity: 'chat', sideOpen: true }, CHAT_TAB)); };

function paintSideBar() {
  const order = S.st.side_bar || [], [tab, shown] = sideTab();
  paintRail(tab, shown);
  $('#side-name').textContent = SIDE_NAMES[tab] || '';
  const at = (n) => (order.includes(n) ? order.indexOf(n) * 10 + 5 : -1);
  const place = (name) => (name in ALWAYS ? ALWAYS[name] : !(name in WITH) ? at(name) : at(WITH[name][0]) < 0 ? -1 : at(WITH[name][0]) + WITH[name][1]);
  document.querySelectorAll('#side .group').forEach((g) => {
    const name = g.dataset.group.split(':')[0], at = place(name);
    g.classList.toggle('off', at < 0);
    g.classList.toggle('tab-off', name in SIDE_TABS && SIDE_TABS[name] !== tab);
    g.style.order = at < 0 ? '' : String(at);
  });
  const groups = [...document.querySelectorAll('#side-scroll .group')].filter((g) => !g.classList.contains('off') && !g.classList.contains('tab-off') && !g.hidden);
  // a part of one section shows its header as the side bar's title, open, as VS Code does for a single view
  const solo = groups.length === 1 && groups[0].querySelector(':scope > .fold, :scope > .side-title > .fold') ? groups[0] : null;
  solo?.classList.remove('is-folded');
  document.querySelectorAll('#side .group').forEach((g) => g.classList.toggle('solo', g === solo));
  $('#side').classList.toggle('solo', !!solo);
  const [first] = Panes.paint(groups.sort((a, b) => a.style.order - b.style.order), tab);
  document.querySelectorAll('#side .group').forEach((g) => g.classList.toggle('first', g === first));
  $('#side').classList.toggle('empty', !order.length);
}

// ---- the window's layout: one plain object per task (layout.js), changed only through setLayout ---------------------
function setLayout(next) {
  S.layout = next;
  prefs.layout = { ...prefs.layout, [S.info.issue]: next };
  savePrefs();
  applyLayout();
}
// What the page shows of the layout: the side bar, its part and its width, the editor groups with their tabs
// (docs.js), the panel (shell.js). It also says which page has the keys (S.view): the focused group's shown tab.
let shownAs = '';
function applyLayout() {
  const l = S.layout, tab = activeTab(), was = shownAs.split('|')[0];
  S.view = viewOf(tab);
  $('#app').classList.toggle('side-hidden', !l.sideOpen);
  $('#side-toggle').setAttribute('aria-pressed', String(l.sideOpen));
  document.documentElement.style.setProperty('--side-w', `${l.sideWidth}px`);
  $('#app').dataset.view = S.view;
  paintGroups();
  // Settings is a side bar view as the rail's parts are (docs.js openTab, showTab): a rail part replaces it, its tab
  // stays; another tab shown (the chat) gives the side bar its part back
  S.sideSettings &&= S.view === 'settings';
  $('#app').dataset.side = S.sideSettings ? 'settings' : '';
  Panel.paint();
  const shown = peekShown();
  Object.assign(S, { role: shown?.role ?? null, smith: !!shown?.smith });
  syncTerms();
  markCurrent();
  if (S.st) paintSideBar();
  const peek = shown ? `${S.role}|${S.smith}` : '', now = `${S.view}|${peek}`;
  if (now === shownAs) return;
  const peekMoved = peek !== shownAs.slice(shownAs.indexOf('|') + 1);
  shownAs = now;
  viewChanged(was, peekMoved);
}
// Another page has the keys: nothing is left over from the page before.
function viewChanged(was, peekMoved) {
  status('');  // a word about an earlier page's action stays with that page
  if (was !== S.view && document.querySelector('.sg-box, .sg-note')) closeEditor();  // a report's suggestion box stays with its page
  if (!chatShown() && S.stepShown != null) { S.stepShown = null; paintStep(); }  // coming back to the chat opens no step box
  markCurrent();
  if (peekMoved) peekChanged();
  paintPrompt();
  if (S.st) { paintCard(); paintComposer(); }
}
const chatShown = () => shownPage('#page-chat');

// A sash, as in VS Code: drag it to resize, double-click for the usual size. set(x, y) takes the pointer's place;
// rows: it divides two parts one above the other.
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
// the side bar's sash, and the settings menu's: both set the one width, measured from the left edge of what they resize
const dragSide = (e) => { const r = e.currentTarget.previousElementSibling.getBoundingClientRect(), grip = e.clientX - r.right; drag(e, (x) => sideWidth(x - grip - r.left)); };
function sideWidth(w) {
  S.layout.sideWidth = Layout.sideWidth(w);
  document.documentElement.style.setProperty('--side-w', `${S.layout.sideWidth}px`);
}

function paintCards() {
  const team = S.team.team, states = Object.values(team).map((m) => m.state);
  const working = Object.values(team).some((m) => m.state === 'working' || m.helpers?.some((x) => x.running));
  railBadge('team', working && M3.countBadge({ role: 'success', label: 'a session is running' }));
  foldSum('team', Object.keys(STATES).filter((s) => states.includes(s)).map((s) => `${states.filter((x) => x === s).length} ${STATES[s][1]}`).join(' · '), true);  // only while folded
  // The three sessions sit side by side at one level, set in under the Team title. A line opens that session's own
  // terminal. Under a session, as a small tree: the helper agents it started and its Agent Smith chat.
  // A member the user added reads like the others; its card and model are in its tooltip. The user's plain shells come last,
  // each with a terminal's mark where a fold arrow would be.
  // A session's row starts with its state dot, a terminal's with a terminal icon. Only what the user added (a member, a
  // terminal) has a bin, asked first.
  const shells = S.team.terminals || [];
  const bin = (name, what, card) => (S.teamAsk === name  // asked: "Delete docs?" and its two answers take the row's place
    ? h('span', { class: 'team-ask' }, h('span', { class: 'grow', text: `Delete ${name}?` }), confirmBtns(`Yes, delete ${what}`, { 'data-remove': name }, { 'data-keep': name }))
    : [card, iconBtn('trash', { 'data-ask': name }, `Delete ${what} (asks first)`)]);
  keyed($('#grp-team'), [team, shells, prefs.foldedRoles, S.teamAsk], () => Object.entries(team).map(([role, m]) => h('div', { class: `member state-${m.state}${prefs.foldedRoles[role] ? ' folded' : ''}` },
    h('div', { class: 'member-line' },
      m.helpers.length || m.smith ? h('button', { class: 'twist', 'data-twist': role, 'aria-label': `Show or hide the ${role}'s own agents`, title: `Show or hide the ${role}'s own agents` }) : h('span', { class: 'twist none' }),
      ((card) => (m.member ? bin(role, `the member ${role}`, card) : card))(h('button', { class: 'row card', 'data-role': role, title: `Open the ${role}'s terminal${m.member ? ` · allowed to: ${(BASES[m.kind] || m.kind).toLowerCase()}${m.model ? ` · ${m.model}` : ''}` : ''}` },
        h('span', { class: `dot-only s-${m.state}`, text: STATES[m.state][0], title: STATES[m.state][1], 'aria-label': STATES[m.state][1] }), h('span', { class: 'who', text: role })))),
    h('div', { class: 'member-kids' },
      m.helpers.map((x, i) => h('div', { class: 'row helper' },
        h('span', { class: `dot-only ${x.running ? 's-working' : 's-idle'}`, text: x.running ? '●' : '○', title: x.running ? `running${x.ago ? ` · ${x.ago}` : ''}` : 'done' }),
        h('span', { class: 'grow', title: x.what, text: `helper ${i + 1}` }))),
      m.smith && h('button', { class: 'row card smith', 'data-role': role, 'data-smith': 'yes' },
        h('span', { text: 'agent-smith', title: `Agent Smith, asked ${m.smith.length} time${m.smith.length === 1 ? '' : 's'}` })))))
    .concat(shells.map((t) => h('div', { class: 'member' }, h('div', { class: 'member-line' },
      h('span', { class: 'twist none' }),
      bin(t.name, `the terminal ${t.name}`, h('button', { class: 'row card shell', 'data-role': t.name, 'data-shell': t.state, title: t.state === 'running' ? `Open the terminal ${t.name}` : `Open the terminal ${t.name} again` },
        M3.icon('terminal', { size: 18, cls: 'role-icon' }), h('span', { class: 'who', text: t.name }))))))), true);
}

function paintLinks() {
  const sections = Object.fromEntries(S.team.links), of = (name) => sections[name] || [];
  const one = Object.keys(S.team.team).length === 1;
  const named = (text, url) => (url ? link(text, url) : h('span', { class: 'none', text }));
  keyed($('#links-panel'), S.team.links, () => [iconBtn('close', { class: 'icon-btn close', onclick: () => toggleLinks(false) }, 'Close the links (Esc)'),
  ...S.team.links.filter(([, items]) => items.length).flatMap(([name, items]) => [
    h('div', { class: 'section-label', text: name[0] + name.slice(1).toLowerCase() }),
    items.map(([l, u, up]) => h('div', { class: 'link-row' },
      up !== null && h('span', { class: up ? 'plus' : 'what', text: up ? '● up' : '○ down' }), h('span', { class: 'what', text: `${l}:` }), named(u, u))),
  ])]);
  const any = S.team.links.some(([, items]) => items.length);
  $('#statusbar').classList.toggle('no-links', !any);
  if (!any) toggleLinks(false);
}

// What each session is on is in the status bar (statusbar.js); here only the line under the newest message.
function paintNow() {
  const team = S.team?.team || {};
  const rows = Object.entries(team).filter(([, m]) => m.state === 'working').map(([role]) => ({ role }));
  // under the newest message: someone is working, so an answer is on its way
  const names = rows.map((r) => `the ${r.role}`), listed = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] || '',
    said = listed ? `${listed.replace(/^t/, 'T')} ${names.length > 1 ? 'are' : 'is'} working` : '';
  if ($('#working-text').textContent !== said) $('#working-text').textContent = said;  // empty, the row keeps its place (app.css)
}

function paintTeam() {
  paintNow();
  Statusbar.paint();
  Settings.sessionsChanged();
  paintUnanswered();
  const changed = JSON.stringify(S.team?.changes ?? null);  // a file was changed, added or removed: read the tree again
  if (changed !== S.changedKey) { S.changedKey = changed; S.filesTree?.refresh(); Scm.refresh(); }
  if (S.st) paintSideBar();  // the Changes group shows and hides with the changed files: the first group's line follows
  paintCards();
  if (S.st) { paintPlan(); paintTicks(); }  // a row's progress and your lines' ticks follow what each session is doing now
  paintLinks();
  paintTop();
  markCurrent();
  syncPeekTabs();
  if (S.role) (S.smith ? paintSmith : paintPeek)();
}

function markCurrent() {
  const file = shownPage('#view-diff') && S.diff && `${S.diff.repo}\n${S.diff.path}`;
  document.querySelectorAll('#side .scm-file').forEach((el) => el.classList.toggle('current', el.dataset.file === file));
  document.querySelectorAll('#side .card').forEach((el) => {
    const on = el.dataset.shell ? el.dataset.role === shellShown() : !!S.role && el.dataset.role === S.role && !!el.dataset.smith === S.smith;
    el.classList.toggle('current', on);
  });
}

// ---- secrets: names only. A value is typed once into a hidden field and goes straight to encrypted storage. --------
// A secret's mark, drawn: a key for this task's own, a globe for one every task can use. Its words are in the row's tooltip.
function secretMark(shared) {
  const s = h('span', { class: 'mark', 'data-kind': shared ? 'shared' : 'own', 'aria-hidden': 'true' });
  s.innerHTML = `<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round">${shared
    ? '<circle cx="8" cy="8" r="6"/><path d="M2 8h12M8 2c-2.4 2-2.4 10 0 12M8 2c2.4 2 2.4 10 0 12"/>'
    : '<circle cx="4.8" cy="8" r="3.3"/><path d="M8.1 8h6.6M11.4 8v3M14.4 8v2.2"/>'}</svg>`;
  return s;
}

async function paintSecrets() {
  const list = await api.secrets();
  foldSum('secrets', list.length ? `${list.length} saved` : '', true, list.length);
  S.secretList = list;
  keyed($('#grp-secrets'), [list], () => list.map((s) => h('div', { class: `row secret${s.shared ? ' shared' : ''}`, title: `Sessions use it as $${s.name}` },
    secretMark(s.shared), h('span', { class: 'grow', text: s.name }), iconBtn('eye', { 'data-view': `${s.shared ? 'all' : 'one'}:${s.name}` }, `Show ${s.name}`))));
}

// One saved secret, opened from its eye: whom it is for, when it was saved, and Delete (asked first). All of it shows at
// once: nothing is decrypted here (gpg may wait for a passphrase). shortcut: no value preview until its hint lives in the keyring.
function openSecret(key) {
  const s = S.secretList.find((x) => `${x.shared ? 'all' : 'one'}:${x.name}` === key);
  if (!s) return;
  $('#sv-name').textContent = s.name;
  $('#secret-view').hidden = false;
  // the preview is the 4 characters kept beside the value in the keyring: nothing is unlocked to show it
  const peek = s.hint ? `${s.hint}••••` : s.stuck ? 'could not be moved to the keyring (gpg could not unlock it)' : 'no preview';
  $('#sv-facts').replaceChildren(h('dt', { text: 'Value' }), h('dd', { 'data-peek': '', text: peek }),
    h('dt', { text: 'For' }), h('dd', { text: s.shared ? 'every task' : 'this task' }), h('dt', { text: 'Saved' }), h('dd', { text: hm(s.saved) }));
  const btn = (sv, text, onclick, danger) => h('button', { type: 'button', class: `st-btn${danger ? ' danger' : ''}`, 'data-sv': sv, text, onclick });
  const paint = (asking) => {
    $('#sv-buttons').replaceChildren(...(asking
      ? [h('span', { class: 'ask', text: s.shared ? `Delete ${s.name} for every task?` : `Delete ${s.name}?` }), btn('keep', 'Cancel', () => paint(false)), btn('remove', 'Yes, delete', () => deleteSecret(s), true)]
      : [btn('ask', 'Delete', () => paint(true), true)]));  // the × at the top right is the one way to close
    (asking ? $('#sv-buttons [data-sv="keep"]') : $('#sv-close')).focus();
  };
  paint(false);
}

function toggleSecretView(show) {
  $('#secret-view').hidden = !show;
  if (!show) $('#sv-facts').replaceChildren();
}

async function deleteSecret(s) {
  await api.removeSecret(s.name, s.shared);
  toggleSecretView(false);
  status(`✓ Deleted the secret ${s.name}${s.shared ? ' for every task' : ''}.`, 'ok');
  return paintSecrets();
}

// The secret and member dialogs are built fresh each time they open, so nothing typed before is still in them.
const dialogField = (id, options) => {
  const f = M3.textField({ variant: 'filled', ...options });
  f.input.id = id;
  return f;
};
const dialogHead = (glyph, title, line) => [h('span', { class: 'flex size-10 items-center justify-center rounded-full bg-secondary-container text-primary' }, M3.icon(glyph, { size: 24, filled: true })),
  h('div', { class: 'flex flex-col gap-2' }, h('h2', { class: 'm-0 text-headline-small text-on-surface', text: title }), h('p', { class: 'm-0 text-body-medium text-on-surface-variant', text: line }))];
const dialogError = (id) => h('div', { id, role: 'alert', class: 'text-body-small text-error empty:hidden' });
const dialogButtons = (prefix, cancel, label) => h('div', { class: 'buttons mt-2 flex justify-end gap-2' },
  withId(M3.button({ label: 'Cancel', variant: 'text', size: 32, onClick: cancel }), `${prefix}-no`), withId(M3.button({ label, type: 'submit', size: 32 }), `${prefix}-save`));

function secretForm() {
  const error = dialogError('secret-error'), quiet = () => { error.textContent = ''; };  // an old refusal must not sit under a corrected name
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
    dialogHead('lock', 'Save a secret for this task', 'A token, password or API key. Saved encrypted on this machine. Never shown again.'),
    name, h('div', { class: 'flex flex-col gap-1' }, value, h('span', { class: 'px-4 text-label-small text-on-surface-variant', text: 'pasted value stays hidden' })),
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
  status(`✓ Saved ${name}.`, 'ok');
  paintSecrets();
}

// ---- the Team's +: a member for this task only, or a plain shell in the task's folder ---------------------------
const BASES = { readonly: 'Read and report', tester: 'Test', builder: 'Change code (after your approval)' };
// what each choice lets the member do, with an example of a job that fits it
const BASE_SAYS = {
  readonly: 'Reads the code and the team\'s notes and writes what it finds on the notepad. Changes no code. Example: "read the payments code and explain how refunds work".',
  tester: 'Runs the app and the tests, and reports what passes and fails. Changes no code. Example: "run the checkout tests on staging every time the builder finishes".',
  builder: 'Changes code, only after you approve, like the builder. Example: "build the frontend half while the builder does the backend".',
};
function toggleTeamMenu(show = $('#team-menu').hidden) {
  $('#team-menu').hidden = !show;
  $('#team-add').setAttribute('aria-expanded', String(show));
  if (show) $('#team-menu button').focus();
}

function memberForm() {
  const error = dialogError('member-error'), count = h('span', { class: 'shrink-0 text-label-small text-on-surface-variant', text: '0/11' });
  // a name is small letters and digits: capitals become small letters as they are typed, anything else is left out
  const name = dialogField('member-name', { label: 'Name', placeholder: 'docs', maxlength: '11', onInput: (v) => {
    const clean = v.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (v !== clean) name.input.value = clean;
    count.textContent = `${clean.length}/11`;
    error.textContent = '';
  } });
  name.append(count);
  const says = h('p', { id: 'member-base-says', class: 'm-0 -mt-2 px-4 text-label-small text-on-surface-variant', text: BASE_SAYS.readonly });
  const base = dialogField('member-base', { label: 'Allowed to', options: Object.entries(BASES), value: 'readonly', onInput: (v) => { says.textContent = BASE_SAYS[v]; } });
  const model = dialogField('member-model', { label: 'Model', options: [['opus', 'Opus'], ['sonnet', 'Sonnet'], ['haiku', 'Haiku']], value: 'sonnet' });
  const role = dialogField('member-role', { label: 'Its job, in your words', rows: 5, maxlength: '4000', placeholder: 'What this member is for', onInput: () => { error.textContent = ''; } });
  return h('form', { id: 'member-box', class: M3.DIALOG_PANEL, role: 'dialog', 'aria-modal': 'true', 'aria-label': 'New team member', autocomplete: 'off', novalidate: true, onsubmit: addMember },
    dialogHead('person_add', 'New team member', 'Works on this task only and reports to the coordinator.'),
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
  const taken = [...Object.keys(S.team?.team || {}), ...(S.team?.terminals || []).map((t) => t.name), 'conversation'];
  const wrong = !/^[a-z][a-z0-9]{0,10}$/.test(name) ? 'A name is 1 to 11 small letters and digits, starting with a letter.'
    : taken.includes(name) ? `${name} is taken in this task; pick another name.`
      : !text.trim() ? 'Say what this member is for.' : '';
  $('#member-error').textContent = wrong;
  if (wrong) return;
  $('#member-save').disabled = true;  // a second click must not add it twice
  const r = await api.addMember(name, $('#member-base').value, $('#member-model').value, text);
  $('#member-save').disabled = false;
  if (!r.ok) { $('#member-error').textContent = r.status; return; }
  toggleMember(false);
  status(`✓ Added ${name} to the team. The coordinator was told.`, 'ok');
  refreshTeam();
}

// The bin on a member's or terminal's row, after its yes: the session or shell stops and leaves the task.
async function removeFromTeam(name) {
  if (S.role === name) Panel.toggle(false);  // its terminal would be on a session that is gone
  const r = await api.removeFromTeam(name);
  if (!r.ok) { paintCards(); return status(`Not deleted: ${r.status}`, 'bad'); }
  status(`✓ Deleted ${name} from the team.`, 'ok');
  return refreshTeam();
}

async function openShell(name) {  // no name: a new terminal; a name: that closed one again. Its panel tab opens at once.
  const r = await api.openShell(name);
  if (!r.ok) return status(`Not opened: ${r.status}`, 'bad');
  S.teamStale = S.teamAsked;
  Panel.show(shellPanelTab(r.name));
  return refreshTeam();
}

async function onSecretsClick(e) {
  const d = e.target.closest('button')?.dataset || {};
  if (d.view) openSecret(d.view);
}

// ---- pages: the chat, one file's diff, one team member -------------------------------------------------------
// The pages a tab can show, listed once: the box Page Up and Page Down scroll, and the page's own find box.
const VIEWS = {
  chat: { scroll: '#chat' },
  diff: { page: (way) => Docs.page(way), find: () => Docs.find() },
  pad: { scroll: '#pad-body', find: () => S.finds.pad },
  file: { scroll: '#file-body .fv-body', page: (way) => Docs.page(way), find: () => Docs.find() || S.fileFind },
  settings: { scroll: '#view-settings' },
  peek: { scroll: '#peek-screen' },
};

// For the parts that know pages but not tabs; a team member's page is its session's tab.
function go(view, { role = null, smith = false } = {}) {
  if (view === 'settings') openTab({ kind: 'settings', key: 'settings' });
  else if (view === 'pad') { if (S.view !== 'pad') openTab({ kind: 'note', key: 'note:', id: '' }); }
  else if (view === 'peek') openSession(role, smith);
  else setLayout(Layout.open(S.layout, CHAT_TAB));  // where it is, or opened again when it was closed
  return true;
}
const back = () => go('chat');  // the chat shown: what its tab does

// ---- files: the task's folder as a tree (one level read at a time), and one file shown read-only ----------------
async function filesLevel(sub) {
  const r = await api.call('files_list', { sub, compact: prefs.compactFolders });
  if (r.error) throw new Error(r.error);
  return r.entries;
}

// ---- comments that wait in the window until one message sends them all: a code review on the diff (as on GitHub)
// and suggestions on a report or note (suggest.js). Kept per task in this window's storage, so moving between files,
// pages or tasks loses nothing.
function held(kind) {
  const key = `${kind}:${S.info?.folder || ''}`;
  if (!S.held[key]) try { S.held[key] = JSON.parse(localStorage.getItem(key) || '[]'); } catch { S.held[key] = []; }
  return S.held[key];
}
function saveHeld(kind) {
  try { localStorage.setItem(`${kind}:${S.info?.folder || ''}`, JSON.stringify(held(kind))); } catch { /* kept for this window only */ }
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
// The button that sends a held list: off and without a count while the list is empty; its room is kept by its style.
function paintCount(b, n, words, on, off) {
  b.disabled = !n;
  b.textContent = words;  // the count is a badge on its corner (data-count): the button never changes width
  if (n) b.dataset.count = n > 99 ? '99+' : String(n); else delete b.dataset.count;
  b.title = n ? `${on} (${n})` : off;
  b.setAttribute('aria-label', n ? `${words} (${n})` : words);
}

// A box to write one comment in: the words, then Cancel and the main action at its bottom right. Enter adds,
// Shift+Enter is a new line, Esc cancels. `top`: what shows above the words (the quoted text of a suggestion).
function commentBox(placeholder, ok, onAdd, top = null) {
  const box = h('textarea', { class: 'rv-in', rows: 3, placeholder });
  const add = () => { const text = box.value.trim(); if (!text) return box.focus(); return onAdd(text); };
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); add(); } });
  return h('div', { class: 'rv-edit' }, top, box, h('div', { class: 'rv-btns' },
    h('button', { type: 'button', class: 'st-btn', text: 'Cancel', title: 'Cancel (Esc)', onclick: closeEditor }),
    h('button', { type: 'button', class: 'st-save rv-ok', text: ok, title: `${ok} (Enter)`, onclick: add })));
}

// A saved comment opened, as on GitHub (a diff comment and a report's suggestion alike): its words formatted, and at its
// bottom right Cancel (closes, changes nothing), Edit, Delete (asks first) and Save (on once the words changed). A click
// on the words or Edit puts them in a box to change; Enter saves, Shift+Enter is a new line, Esc cancels.
// on: { close(), save(text), remove() }.
function savedCard(text, on, cls = '') {
  const words = h('div', { class: 'rv-text md', title: 'Click to edit', onclick: (e) => { if (!e.target.closest('.link')) edit(); } },
    MD.markdown(text).map((n) => Files.dom(n)));
  const box = h('textarea', { class: 'rv-in', rows: 3, 'aria-label': 'Your comment' });
  const btn = (cl, label, onclick, icon) => { const b = h('button', { type: 'button', class: cl, text: label, onclick }); if (icon) b.prepend(Files.icon(icon)); return b; };
  const save = btn('st-save rv-ok', 'Save', () => { const t = box.value.trim(); if (t && t !== text) on.save(t); });
  const editBtn = btn('st-btn', 'Edit', () => edit(), 'edit');
  const plain = [btn('st-btn', 'Cancel', () => on.close()), editBtn, btn('st-btn danger', 'Delete', () => ask(true), 'trash'), save];
  const foot = h('div', { class: 'rv-btns' });
  const ask = (yes) => foot.replaceChildren(...(yes ? [h('span', { class: 'rv-ask', text: 'Delete this comment?' }), btn('st-btn', 'Cancel', () => ask(false)), btn('st-btn danger', 'Yes, delete', () => on.remove(), 'trash')] : plain));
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

function closeEditor() {  // the diff's comment box, or a report's suggestion box or opened suggestion
  Docs.closeComment();
  document.querySelectorAll('.sg-box, .sg-note').forEach((x) => x.remove());
  if (typeof CSS !== 'undefined' && CSS.highlights) CSS.highlights.delete('sg-pick');
}

// ---- side bar, overlays, keys ---------------------------------------------------------------------------------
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

// A note's chart, large: the same drawing again in the viewer, so it keeps the window's colours and stays sharp.
function showChart(box) {
  $('#viewer img').hidden = true;
  $('#viewer-box').replaceChildren(...[...box.children].map((el) => el.cloneNode(true)));
  $('#viewer').hidden = false;
}

// What waits for the user, the first to go to first: a session's permission prompt (the oldest first), a question, an
// approval card, a session at its own prompt. The bell counts them, its popup lists them and ctrl+g goes to the first.
function waitingItems() {
  const lightRow = (find, head = (r) => r.head) => () => { back(); const row = find(); if (row) lightUp(head(row), 'start'); };
  return [
    ...waitingPerms().map((p) => ({ name: `the ${p.role}'s permission`, glyph: 'key', role: 'warn', title: `${p.role} asks permission`, detail: p.what, mono: true,
      go: lightRow(() => S.rows.find((r) => r.permRow && r.it.id === p.id), (r) => r.permRow.head) })),
    ...(S.st?.waiting || []).map((q) => ({ name: `Q${q}`, glyph: 'help', role: 'warn', title: `Question ${q}`, detail: S.st.asks[q]?.question || '',
      go: lightRow(() => [...S.rows].reverse().find((r) => r.head && r.it.q === q)) })),
    ...waitingCards().map((c) => ({ name: `card ${c.id}`, glyph: 'task_alt', role: 'info', title: `Approval card ${c.id}`, detail: c.title || '',
      go: lightRow(() => S.rows.find((r) => r.cardRow && r.it.card === c.id && r.it.version === c.version), (r) => r.cardRow.head) })),
    ...rolesAtPrompt().map((r) => ({ glyph: 'hourglass_top', role: 'warn', title: `The ${r} waits for your answer`, detail: 'At a prompt in its terminal', go: () => showPeek(r) })),
  ];
}

function goWaiting() {
  const first = waitingItems()[0];
  if (first) first.go(); else status('✓ Nothing waits for you.', 'ok');
}

// The bell's popup: one row for each thing that waits; a click goes to it. A second click on the bell closes it.
function toggleWaiting() {
  if (S.closeWaiting) return S.closeWaiting();
  const waits = waitingItems();
  if (!waits.length) return null;
  const row = (w) => h('button', { type: 'button', onclick: () => { S.closeWaiting?.(); w.go(); },
    class: 'state-layer m-0 flex w-full cursor-pointer items-center gap-3 rounded-large border-0 bg-transparent p-2 text-left font-sans text-on-surface' },
  h('span', { class: `flex size-8 shrink-0 items-center justify-center rounded-full ${M3.STATUS_ROLES[w.role].box}` }, M3.icon(w.glyph, { size: 18, filled: true })),
  h('span', { class: 'flex min-w-0 flex-1 flex-col' }, h('span', { class: 'truncate text-label-large-emphasized', text: w.title }),
    h('span', { class: `truncate text-on-surface-variant ${w.mono ? 'font-mono text-label-small' : 'text-body-small'}`, text: w.detail })),
  M3.icon('chevron_right', { size: 18, cls: 'text-on-surface-variant' }));
  const panel = withId(M3.card({ variant: 'elevated', children: [
    h('div', { class: 'flex items-center justify-between px-2 pb-1' }, h('span', { class: 'text-title-small-emphasized text-on-surface', text: 'Waiting for you' }), M3.countBadge({ count: waits.length, role: 'warn' })),
    waits.map(row)] }), 'waiting', { class: 'w-96 p-2', role: 'dialog', 'aria-label': 'Waiting for you' });
  const lit = (on) => { $('#bell').setAttribute('aria-expanded', String(on)); $('#bell .icon').classList.toggle('icon-filled', on); };
  S.closeWaiting = M3.popover(panel, $('#bell'), { align: 'end', onClose: () => { S.closeWaiting = null; lit(false); } });
  lit(true);
  return panel.querySelector('button').focus();
}

function page(way) {
  if (VIEWS[S.view]?.page?.(way)) return;  // a file or a change in the editor scrolls itself
  const box = VIEWS[S.view]?.scroll && $(VIEWS[S.view].scroll);  // none on the file page when the file could not be shown
  box?.scrollBy({ top: way * box.clientHeight * 0.9, behavior: 'smooth' });
}

// The box open over the window, if any. While one is open the keyboard stays inside it.
const overlay = () => ['#tasks', '#secret', '#member', '#secret-view', '#mode', '#help', '#viewer', '#board'].map($).find((m) => !m.hidden);
function keepTabInside(e, box) {
  const stops = [...box.querySelectorAll('button, input, select, textarea, [tabindex="0"]')].filter((x) => !x.disabled && x.getClientRects().length);
  const at = stops.indexOf(document.activeElement), next = stops[(at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length];
  e.preventDefault();
  if (at < 0) (stops[0] || box).focus(); else next.focus();
}

// A key as VS Code writes it, by where it is on the keyboard: ctrl+shift+p, ctrl+`, ctrl+pagedown, f1.
const KEY_NAMES = { Backquote: '`', Backslash: '\\', Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: '\'', BracketLeft: '[', BracketRight: ']',
  Minus: '-', Equal: '=', ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
function keyOf(e) {
  const c = e.code || '', name = KEY_NAMES[c] || (/^(Key|Digit)./.test(c) ? c.at(-1) : c || e.key);
  return [(e.ctrlKey || e.metaKey) && 'ctrl', e.shiftKey && 'shift', e.altKey && 'alt', name.toLowerCase()].filter(Boolean).join('+');
}
const commandOf = (e) => KEYS.find((k) => k[2] && k[0] === keyOf(e));
// From a terminal: the shell keeps every key but these two, which no shell uses.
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
const showSidePart = (activity) => { S.sideSettings = false; setLayout({ ...S.layout, activity, sideOpen: true }); };

function onKey(e) {
  if (document.querySelector('dialog[open]')) return null;  // a dialog has the keyboard; its own Esc closes it
  const over = overlay();
  if (over && e.key === 'Tab') return keepTabInside(e, over);
  // Enter or Space presses what acts as a button but is not one: a card's title line, a plan row, a picture, a word with a meaning
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('[role="button"], [data-term]')) { e.preventDefault(); return e.target.click(); }
  const command = e.ctrlKey || e.metaKey, empty = !msg.value, bound = commandOf(e);
  if (bound && (!over || bound[2] === 'help') && bound[3]() !== false) return e.preventDefault();
  // Esc closes what is open over the page (a menu, a dialog, a box being written); it is no way back from a page: its tab is
  if (e.key === 'Escape') {
    if (Menu.isOpen()) Menu.close();
    else if (!$('#task-quick').hidden) toggleTaskQuick(false);
    else if (!$('#team-menu').hidden) toggleTeamMenu(false);
    else if (!$('#tasks').hidden) toggleTasks(false);
    else if (!$('#secret').hidden) toggleSecret(false);
    else if (!$('#member').hidden) toggleMember(false);
    else if (!$('#secret-view').hidden) toggleSecretView(false);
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
  if (e.target !== msg) {  // typing with nothing focused lands in the input; a focused button, link or field keeps its keys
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
  $('#bell').addEventListener('click', toggleWaiting);
  $('#bell').addEventListener('mousedown', (e) => e.preventDefault());  // focus stays in the open popup, so this click closes it rather than reopening it
  $('#new-hint').addEventListener('click', () => toBottom());
  $('#chat').addEventListener('scroll', () => { S.stick = atBottom($('#chat')); paintNewHint(false); });
  // the input growing, a picture loading or a note arriving changes the chat's height: stay at the newest line
  const pin = new ResizeObserver(() => S.stick && chatShown() && toBottom());
  for (const el of ['#chat', '#items', '#pending', '#working']) pin.observe($(el));
  $('#mode').addEventListener('click', (e) => { if (e.target === $('#mode')) toggleMode(false); });
  $('#help').addEventListener('click', () => toggleHelp(false));
  $('#viewer').addEventListener('click', () => { $('#viewer').hidden = true; });
  $('#resizer').addEventListener('mousedown', dragSide);
  $('#resizer').addEventListener('dblclick', () => { sideWidth(Layout.SIDE.start); setLayout(S.layout); });
  // hiding a member's tab leaves its session running
  $('#grp-team').addEventListener('click', (e) => {
    const d = e.target.closest('[data-ask], [data-keep], [data-remove]')?.dataset;
    if (d) {
      S.teamAsk = d.ask ?? null;
      paintCards();  // answered: the row is back at once, and goes only once the command has deleted it
      return d.remove && removeFromTeam(d.remove);
    }
    const twist = e.target.closest('.twist');
    if (twist) { prefs.foldedRoles[twist.dataset.twist] = !prefs.foldedRoles[twist.dataset.twist]; savePrefs(); return paintCards(); }
    const c = e.target.closest('.card');
    if (c?.dataset.shell === 'stopped' && !c.classList.contains('current')) return openShell(c.dataset.role);
    if (!c) return null;
    if (c.dataset.shell) return Panel.show(shellPanelTab(c.dataset.role));
    return c.classList.contains('current') ? hideSession(c.dataset.role, !!c.dataset.smith) : (c.dataset.smith ? showSmith : showPeek)(c.dataset.role);
  });
  $('#grp-secrets').addEventListener('click', onSecretsClick);
  $('#secret-add').addEventListener('click', () => toggleSecret(true));
  $('#team-add').addEventListener('click', () => toggleTeamMenu());
  $('#team-menu').addEventListener('click', (e) => {
    const b = e.target.closest('[data-add]');
    if (!b) return;
    toggleTeamMenu(false);
    if (b.dataset.add === 'member') toggleMember(true); else openShell();
  });
  document.addEventListener('mousedown', (e) => { if (!$('#team-menu').hidden && !e.target.closest('#team-menu, #team-add')) toggleTeamMenu(false); });
  $('#items').addEventListener('click', (e) => { const b = e.target.closest('[data-pin]'), c = e.target.closest('.note-picture'); if (b) pinNote(b.dataset.pin); else if (c) showChart(c); });
  $('#secret').addEventListener('mousedown', (e) => e.target === $('#secret') && toggleSecret(false));
  $('#sv-close').addEventListener('click', () => toggleSecretView(false));
  $('#secret-view').addEventListener('mousedown', (e) => e.target === $('#secret-view') && toggleSecretView(false));
  // the notepad page and the changes page search the same way the file page does
  S.finds = { pad: Files.finder($('#pad-body')) };
  // first in the header's group: opened, it grows to the left and nothing else in the header moves
  $('#view-pad .head-tools').prepend(S.finds.pad.bar);
  S.filesTree = Files.tree($('#grp-files'), { load: filesLevel, onOpen: (path) => openFile(path), onMenu: fileMenu, onMove: dropFile });
  addEventListener('focus', () => S.filesTree.refresh());  // files change outside the window too
  addEventListener('focus', paintSecrets);  // the ai_sloth command or another window may have changed them
  document.querySelectorAll('.group').forEach(wireFold);
  $('#files-refresh').addEventListener('click', () => S.filesTree.refresh());
  // deepest first, so every folder is closed, not only the outer ones (a stuck copy of a row is not the row)
  $('#files-collapse').addEventListener('click', () => [...document.querySelectorAll('#grp-files .ft-dir[aria-expanded="true"]')].filter((r) => !r.closest('.tree-sticky')).reverse().forEach((r) => r.click()));
  // links in notes, the footer and the panel; a known term shows its meaning under the input
  const follow = (e) => {
    const linked = e.target.closest?.('[data-href]'), term = e.target.closest?.('[data-term]');
    if (linked) { e.preventDefault(); openLink(linked.dataset.href, linked.closest('#chat') ? howOpened(e) : null); }
    else if (term) { const [word, meaning] = S.st.terms[Number(term.dataset.term)]; status([h('b', { text: `${word}: ` }), meaning]); }
  };
  document.addEventListener('click', follow);
  document.addEventListener('keydown', (e) => e.key === 'Enter' && e.target.dataset?.href && follow(e));
  // text selected in the chat, a note or a file is copied at once, as in a terminal
  document.addEventListener('mouseup', (e) => {
    const sel = String(getSelection()).trim();
    if (sel && e.target.closest?.('#chat, .view-file, #view-pad, #build-pin') && !e.target.closest('textarea, input')) { api.copy(sel); status('✓ Copied.', 'ok'); }
  });

}

async function start() {
  S.info = await api.info();
  buildShell();
  S.layout = Layout.layoutOf(prefs.layout[S.info.issue], { activity: prefs.sideTab?.[S.info.issue], sideOpen: prefs.side, sideWidth: prefs.sideW });  // a task seen before this version starts from its old side bar
  wire();
  applyLayout();  // the groups and tabs as they were left
  try {  // "logs" in the Tasks box of another task brought the window here: open the coordinator's screen
    if (localStorage.getItem('sloth-open-screen') === S.info.issue) showPeek('coordinator');
    localStorage.removeItem('sloth-open-screen');
  } catch { /* the chat is fine too */ }
  refreshTasks();
  setInterval(refreshTasks, 5000);
  api.onChanged(() => refreshState());
  await refreshState();
  refreshTeam();
  paintSecrets();
  setInterval(refreshState, 2000);
  setInterval(refreshTeam, 2500);
  setInterval(refreshPeek, 1000);
  setInterval(() => S.st && S.rows.forEach((r) => r.head && paintHead(r)), 60000);  // times roll over at midnight
}

// Where the page stands, for the window test's report of a failed step: the one thing a test reads from inside the page.
window.__debug = () => ({ v: msg.value, since: Date.now() - S.promptSince, id: S.promptId, peek: S.peek?.prompt?.id, view: S.view, role: S.role,
  active: document.activeElement.id || document.activeElement.tagName, status: S.statusKind, says: $('#status').textContent, card: [S.cardMode, Date.now() - S.cardSince] });

addEventListener('DOMContentLoaded', start);  // once the parts loaded after this file are there
