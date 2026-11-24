'use strict';
// The window: paints what the bridge reads from the group's files and sessions, and sends only what the user types or
// clicks. Every part repaints only when what it shows changed, so polls never flicker or move the scroll.
// This file holds what every part uses (the state S, the helpers, reading) and the frame around them: the header, the
// chat's rows, the side bar, the pages, the keys. The parts load after it and share its names: plan.js, cards.js,
// pad.js, peek.js, tasks.js, composer.js, suggest.js.
const api = window.sloth;
const { markdown, inline, ansi, markColour, hm, firstChange } = window.MD;
const $ = (s) => document.querySelector(s);
const msg = $('#msg');

const STATES = { working: ['●', 'running'], idle: ['○', 'idle'], waiting: ['●', 'asks you'], stopped: ['●', 'stopped'] };
// a Team row's small icon, by the card it works under (files.js ICONS); a solo session leads, as a coordinator does
const ROLE_ICONS = { coordinator: 'flag', solo: 'flag', builder: 'code', tester: 'flask', readonly: 'eye', terminal: 'terminal' };
// where an approval card stands: [mark, words]
const CARD_STATES = { waiting: ['●', 'waiting for you'], approved: ['✅', 'Approved'], used: ['✅', 'Approved and done'], change: ['✏️', 'Change asked'],
  rejected: ['❌', 'Rejected'], replaced: ['○', 'Replaced'], invalid: ['○', 'Not a valid card'] };
// A question card or a plan that appeared this recently is not answered yet: a key already on its way (a digit or an
// Enter meant for something else) must never count as the user's answer to it.
const SETTLE_MS = 700;
const HELP = [
  ['Enter', 'send · Shift+Enter: new line'],
  ['Paste, drop or the clip', 'attach files'],
  ['↑ / ↓', 'bring back something you sent'],
  ['ctrl+g', 'jump to what waits for you'],
  ['ctrl+b', 'side bar'],
  ['ctrl+,', 'settings'],
  ['click', 'open a file\'s change or a session; Esc goes back'],
  ['1, 2, 3', 'pick that answer'],
  ['ctrl+l', 'links and servers'],
  ['PgUp / PgDn', 'scroll'],
  ['ctrl + / − / 0', 'larger, smaller or normal text'],
  ['? or F1', 'this help'],
];

const S = {
  info: null, st: null, team: null,
  view: 'chat', role: null, smith: false, diff: null, peek: null,  // what the main area shows; set only by go()
  rows: [],                                                         // the chat as painted: {key, el, head, it}
  mode: { vibe: false, level: 'hands', agreed_at: null, always: [] }, autoTried: {},
  planOpen: null, planRowOpen: {}, stepShown: null, stepOpen: false, planKey: null, planSince: 0, promptId: null, promptSince: 0,
  announced: null, linksOpen: false, stick: true, statusKind: '', since: {},
  cardKey: null, cardSince: 0, cardMode: null,  // the approval card pinned above the input, and which step of answering it shows
  padId: null, padEdit: null, padAsk: null, padFiles: [], restartAsk: null, term: null, termLive: false, tasks: [], taskAsk: null, taskPage: 0, newFolder: null,
  attachments: [], history: [], histPos: 0, busy: {}, stateAsked: 0, stateShown: 0, peekAsked: 0, teamAsked: 0, statusOf: null,
  held: {},  // the lists that wait to be sent, by kind and task (see held)
  doc: null, fileFind: null, finds: null, filesTree: null, changedKey: null,  // the file on the file page and its find box; the pad's and the diff's find boxes; the Files tree
};
const prefs = Object.assign({ side: false, sideW: 300, folded: {}, foldedRoles: {}, foldedDirs: {}, split: true }, (() => {
  try { return JSON.parse(localStorage.getItem('sloth-prefs')) || {}; } catch { return {}; }
})());
const savePrefs = () => { try { localStorage.setItem('sloth-prefs', JSON.stringify(prefs)); } catch { /* kept for this window only */ } };

// ---- small helpers ---------------------------------------------------------------------------------------------
const { h, link, dom } = Files;
// A word the task gave a meaning: the meaning is shown by the page's own small card, not the desktop's tooltip.
function withMeaning(el, attrs) {
  const term = attrs['data-term'] !== undefined && S.st?.terms?.[Number(attrs['data-term'])];
  if (term) { el.dataset.term = attrs['data-term']; el.dataset.meaning = term[1]; el.setAttribute('aria-description', term[1]); el.tabIndex = 0; }
}
const md = (text) => markdown(text).map((node) => dom(node, withMeaning));
// A line the window writes itself (what a session works on now): the task's words in it carry their meaning, as in a
// note (first use only). A click on the word says its meaning and does not also press the bar it sits in.
function withWords(text) {
  const terms = S.st?.terms || [];
  if (!terms.length || !text) return [text];
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), byName = new Map(terms.map(([w], i) => [w.toLowerCase(), i]));
  const re = new RegExp(`(?<![\\w\\[/-])(${[...byName.keys()].sort((a, b) => b.length - a.length).map(esc).join('|')})(?![\\w\\]-])`, 'gi');
  const out = [], seen = new Set();
  let at = 0;
  for (const m of text.matchAll(re)) {
    const i = byName.get(m[1].toLowerCase());
    if (seen.has(i)) continue;
    seen.add(i);
    const el = h('span', { class: 'term', text: m[0], onclick: (e) => { e.stopPropagation(); status([h('b', { text: `${terms[i][0]}: ` }), terms[i][1]]); } });
    withMeaning(el, { 'data-term': String(i) });
    out.push(text.slice(at, m.index), el);
    at = m.index + m[0].length;
  }
  return [...out, text.slice(at)];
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
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const atBottom = (el) => el.scrollHeight - el.scrollTop - el.clientHeight < 24;
const tilde = (p) => (p && S.info && p.startsWith(S.info.home) ? `~${p.slice(S.info.home.length)}` : p || '');
// A long path shows its end: the last folders say where the session works; the full path is in the tooltip.
const shortPath = (p) => (p.length > 44 ? `…/${p.split('/').slice(-2).join('/')}` : p);
const rolesAtPrompt = () => Object.entries(S.team?.team || {}).filter(([, t]) => t.state === 'waiting').map(([r]) => r);
const watchingSession = () => S.view === 'peek' && !S.smith;  // a team member's live screen, not its Agent Smith chat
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

// The few words beside a side bar group's title; `onlyFolded`: shown only while the group is folded.
function foldSum(name, text, onlyFolded) {
  const el = document.querySelector(`.group[data-group="${name}"] .fold-sum`);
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
  S.team = r;
  // "not sent: answer its question first" goes once a team read asked after it shows that question gone
  if (S.statusOf && asked > S.statusOf.after && !rolesAtPrompt().includes(S.statusOf.role)) status('');
  paintTeam();
  return announceWaiting();
});

const refreshPeek = () => once('peek', async () => {
  if (S.termLive) return;  // the session's own terminal is on screen: no need to read its screen as text as well
  const role = S.role, asked = S.peekAsked;
  if (!watchingSession() || !isSession(role)) return null;  // a plain shell has no screen to read: only its live terminal
  const r = await api.call('peek', { role });
  if (asked !== S.peekAsked) return null;  // the user answered or moved on meanwhile: this screen is already old
  if (r.error) return status(`Could not read the ${role}'s screen: ${r.error}`, 'bad');
  S.peek = r;
  return paintPeek();
});

// ---- the header: who, what task, where it runs, what waits -----------------------------------------------------
function paintTop() {
  const st = S.st;
  if (!st) return;
  document.title = `${S.info?.app || 'ai_sloth'} · ${st.name}`;
  $('#name').textContent = st.name;
  // the id once: no separate name when the folder or the issue key already ends with it
  const tail = (x) => { const n = st.name.toLowerCase(), l = x.toLowerCase(); return l.endsWith(n) && /[^a-z0-9]/.test(l.at(-n.length - 1) || ''); };
  $('#name').hidden = [tilde(st.cwd || ''), issueKey() || ''].some(tail);
  $('#task').textContent = st.task || '';
  const key = issueKey();
  $('#issue-key').hidden = !key || key.toLowerCase() === st.name.toLowerCase();
  $('#issue-key').textContent = key || '';
  $('#folder').textContent = shortPath(tilde(st.cwd));
  $('#folder').title = `The folder this session works in: ${st.cwd || 'unknown'}`;
  const roles = rolesAtPrompt(), cards = waitingCards(), perms = waitingPerms();
  const n = st.waiting.length + roles.length + cards.length + perms.length;
  const bell = $('#bell');
  const named = [...st.waiting.map((q) => `Q${q}`), ...cards.map((c) => `card ${c.id}`), ...perms.map((p) => `the ${p.role}'s permission`)];
  const said = n ? `${n} wait${n === 1 ? 's' : ''} for you${named.length ? `: ${named.join(', ')}` : ''}. Click to go to it` : 'Nothing waits for you';
  bell.querySelector('.count').textContent = n ? String(n) : '';
  bell.setAttribute('aria-label', said);
  bell.title = said;
  bell.classList.toggle('waits', n > 0);
  bell.classList.toggle('none', !n);  // nothing waits: nothing to click, and its place stays so the title never moves
  const restart = { ai_sloth: `${S.info?.app || 'ai_sloth'} resume ${st.name}`, 'ai-plier': 'ai-plier (in its folder)' }[st.brand] || `claude-group resume ${st.issue}`;
  const notices = Object.entries(S.team?.team || {}).filter(([, m]) => m.notice).map(([r, m]) => `⚠ The ${r}'s own screen says: ${m.notice}`);
  keyed($('#alerts'), [roles, S.team?.ok, S.team?.team?.coordinator?.state, !S.team, restart, notices, st.settings_problem, S.restartAsk], () => [
    st.settings_problem ? h('div', { class: 'alert-amber', title: 'ai_sloth settings says where the settings file is and what it may hold', text: `⚠ A setting cannot be used, so the usual steps and side bar show. ${st.settings_problem}` }) : null,
    notices.map((text) => h('div', { class: 'alert-amber', text })),
    roles.map((r) => h('button', { class: 'alert-amber', onclick: () => showPeek(r), title: 'Click to see it', text: `▲ The ${r} waits for your answer.` })),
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
  : it.type === 'said' ? `said|${it.at}|${it.text.length}` : `${it.type}|${it.at}|${it.type === 'you' ? it.text : `${it.title}|${it.body.length}`}|${(it.files || []).length}`);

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
    const ticks = h('span', { class: 'ticks', 'data-at': it.at || '' });
    return { el: h('div', { class: 'item you' }, it.files?.length ? thumbs(it.files) : null, h('div', { class: 'bubble' }, ...(it.text || '').split(/(https?:\/\/[^\s<>)\]]+)/).map((part, i) => (i % 2 ? inline(part).map((n) => dom(n)) : part)).flat(), ticks)) };
  }
  if (it.type === 'card') return buildCardRow();
  if (it.type === 'permission') return buildPermRow();
  if (it.type === 'plan') return { planRow: true, el: h('div', { class: 'item plan-item' }) };
  // a point report the builder or tester just wrote (bridge.py report_events): one quiet line, the report a click away
  if (it.type === 'report') {
    const what = h('span', { class: 'what' });
    return { what, el: h('div', { class: 'item report-line' }, h('span', { class: 'dot', text: '✓' }), what, link('report', it.report)) };
  }
  // the coordinator answered in its own terminal, not with a note (bridge.py add_said): its words, quietly
  if (it.type === 'said') {
    return { el: h('div', { class: 'item said' }, h('div', { class: 'said-label', text: `The coordinator said in its terminal · ${hm(it.at)}` }),
      h('div', { class: 'note-body md' }, md(it.text))) };
  }
  const head = h('div', { class: 'head' }, h('span', { class: 'dot' }), h('span', { class: 'title' }, h('span', { class: 'pill question' }), it.title), h('span', { class: 'meta' }),
    h('button', { class: 'pin', 'data-pin': it.at }, pinIcon()));
  return { head, el: h('div', { class: 'item note' }, it.asked && h('div', { class: 'asked', text: `You asked: "${it.asked}"` }), head,
    h('div', { class: 'note-body md' }, md(it.body), it.picture && h('div', { class: 'note-picture', role: 'button', tabindex: 0, title: 'Click to see it larger' }),
      it.files?.length ? thumbs(it.files) : null, it.report && h('p', {}, 'Full report: ', link(it.report, it.report))),
    h('div', { class: 'answer' })) };
}

function paintHead({ head, it, el }) {
  const waiting = S.st.waiting.includes(it.q);
  paintAnswer(el.querySelector(':scope > .answer'), it.q, waiting && S.st.asks[it.q]);
  head.classList.toggle('waiting', waiting);
  head.classList.toggle('asked-q', !!it.q && !waiting);
  head.children[0].textContent = it.q && !waiting ? '✓' : '●';
  head.querySelector('.pill').textContent = waiting ? `Question ${it.q}` : '';
  keyed(head.children[2], [it.q, waiting, hm(it.at)], () => (it.q
    ? [`Q${it.q} · `, waiting ? h('b', { text: 'waiting for you' }) : '✓ answered', ` · ${hm(it.at)}`] : hm(it.at)));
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

function paintItems() {
  paintBuildPin();
  const items = S.st.items, keys = items.map(itemKey);
  const from = firstChange(S.rows.map((r) => r.key), keys);
  if (from < S.rows.length || from < keys.length) {
    const first = !S.rows.length;
    $('#chat').classList.toggle('jump', first);  // the first paint shows everything at once, without the arrival fade
    for (const r of S.rows.splice(from)) r.el.remove();
    const fresh = items.slice(from).map((it, i) => ({ key: keys[from + i], it, ...buildItem(it) }));
    $('#items').append(...fresh.map((r) => r.el));
    for (const r of fresh) {  // a note's picture is drawn once the note is on the page: its width decides the layout
      const box = r.it.picture && r.el.querySelector('.note-picture');
      if (box) Viz.draw(box, r.it.picture);  // a flow of boxes and arrows, or a bar or line chart
    }
    S.rows.push(...fresh);
    if (first || S.stick) toBottom();
    else paintNewHint(true);
  }
  S.rows.forEach((r, i) => (r.head ? paintHead(r) : r.planRow ? paintPlanRow(r) : r.cardRow ? paintCardRow(r) : r.permRow ? paintPermRow(r)
    : r.what && (r.what.textContent = reportSaid(items[i]))));  // a rewritten report: its summary changes where it stands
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
  b.querySelector('span').textContent = S.newBelow ? 'New messages' : 'Latest';
}

// A question that waits is answered in its own message: the choices it offers (one, or several) and a box to type in.
// It is not repeated anywhere else; a plain reply in the message box still answers the newest one.
function paintAnswer(slot, q, a) {
  keyed(slot, a ? [q, a.answer] : 'none', () => (!a ? [] : h('div', { class: 'answer-form', 'data-q': String(q) },
    h('div', { class: 'answer-label', text: 'Your answer' }),
    a.answer.choices.length ? h('div', { class: 'ask-choices' }, a.answer.choices.map((c) => h('label', { class: 'ask-choice' },
      h('input', { type: a.answer.type === 'many' ? 'checkbox' : 'radio', name: `ask-${q}`, value: c,
        onmousedown: (e) => { e.target.dataset.was = String(e.target.checked); },
        onclick: (e) => { if (e.target.type === 'radio' && e.target.dataset.was === 'true') e.target.checked = false; } }), h('span', { text: c })))) : null,
    h('div', { class: 'ask-row' },
      h('textarea', { class: 'ap-input ask-text', rows: 1, 'aria-label': `Your answer to question ${q}`,
        placeholder: a.answer.choices.length ? 'Add a note to your answer (optional)' : 'Type your answer here',
        onkeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!e.repeat) answerQuestion(q); } } }),
      h('button', { class: 'ask-send', text: 'Send answer', onclick: () => answerQuestion(q) }),
      h('button', { class: 'ask-reject', text: 'Reject', title: 'Not answering this one: the team stops waiting for it and carries on', onclick: () => answerQuestion(q, true) })),
    h('div', { class: 'ask-error', role: 'alert' }))));  // what went wrong with this answer shows in its own form
}

async function answerQuestion(q, reject = false) {
  const form = document.querySelector(`#items .answer-form[data-q="${q}"]`);
  if (!form) return;
  const picked = [...form.querySelectorAll('.ask-choice input:checked')].map((i) => i.value);
  const r = await api.call('answer_question', reject ? { q, reject } : { q, picked, text: form.querySelector('.ask-text').value });
  form.querySelector('.ask-error').textContent = r.ok ? '' : `✗ ${r.error || r.status}`;
  if (r.ok) { await refreshState(true); toBottom(); refreshTeam(); msg.focus(); }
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
// The side bar's three tabs and the groups each holds. A tab shows only its own groups; a tab none of whose groups the
// side bar setting shows is not drawn. The open tab is kept per task.
const SIDE_TABS = { steps: 'work', team: 'work', changes: 'code', files: 'code', pad: 'notes', secrets: 'notes' };
const SIDE_TABS_ON = true;  // false shows every group in one list, as before the tabs
function sideTab() {
  const order = S.st.side_bar || [], shown = ['work', 'code', 'notes'].filter((t) => order.some((n) => SIDE_TABS[n] === t));
  const want = prefs.sideTab?.[S.st.issue];
  return [shown.includes(want) ? want : shown[0], shown];
}
function showSideTab(tab) {
  prefs.sideTab = { ...prefs.sideTab, [S.st.issue]: tab };
  savePrefs();
  paintSideBar();
}

function paintSideBar() {
  const order = S.st.side_bar || [], [tab, shown] = SIDE_TABS_ON ? sideTab() : [null, []];
  $('#side-tabs').hidden = !shown.length;
  for (const b of document.querySelectorAll('#side-tabs [data-tab]')) {
    b.hidden = !shown.includes(b.dataset.tab);
    b.classList.toggle('on', b.dataset.tab === tab);
    b.setAttribute('aria-selected', String(b.dataset.tab === tab));
  }
  document.querySelectorAll('#side .group').forEach((g) => {
    const at = order.indexOf(g.dataset.group);
    g.classList.toggle('off', at < 0);
    g.classList.toggle('tab-off', !!tab && g.dataset.group in SIDE_TABS && SIDE_TABS[g.dataset.group] !== tab);
    g.style.order = at < 0 ? '' : String(at);
  });
  const first = order.find((n) => (!tab || SIDE_TABS[n] === tab) && !document.querySelector(`#side .group[data-group="${n}"]`)?.hidden);
  document.querySelectorAll('#side .group').forEach((g) => g.classList.toggle('first', g.dataset.group === first));
  $('#side').classList.toggle('empty', !order.length);
}

// The changes arrive as the rows of the tree (group_read.py tree_rows): a repository, its folders, its files.
function paintChanges() {
  const rows = S.team.changes;
  const files = (rows || []).filter((r) => r[0] === 'file');
  document.querySelector('.group[data-group="changes"]').hidden = !files.length;  // no changed file: nothing to open, so no group
  const sum = (i) => files.reduce((n, f) => n + (/^\d+$/.test(f[i]) ? Number(f[i]) : 0), 0);
  foldSum('changes', `${plural(files.length, 'file')} · +${sum(4)} −${sum(5)}`, true);
  // A folded repository or folder hides every row under it; each row's key is its path, so folds survive a repaint.
  const folded = prefs.foldedDirs, under = (key) => Object.keys(folded).some((k) => folded[k] && key.startsWith(`${k}/`));
  // the first 7 files; "Show all N" opens the rest
  const cap = S.changesAll ? Infinity : 7;
  let repoName = '', dirs = [], shownFiles = 0;
  keyed($('#grp-changes'), [rows, { ...folded }, cap], () => (rows || []).map(([kind, ...r]) => {
    const twist = (key) => h('span', { class: `arrow${folded[key] ? '' : ' open'}` });  // the arrow itself is drawn by app.css
    if (shownFiles >= cap) return null;
    if (kind === 'repo') { repoName = r[0]; dirs = []; return h('button', { type: 'button', class: 'row repo', 'data-fold': r[0], 'aria-expanded': String(!folded[r[0]]), title: `${r[0]} · ${plural(r[1], 'file')} changed` }, twist(r[0]), h('span', { class: 'grow', text: r[0] })); }
    if (kind === 'folder') {
      dirs = [...dirs.slice(0, r[1]), r[0]];
      const key = [repoName, ...dirs].join('/');
      return under(key) ? null : h('button', { type: 'button', class: 'row folder', 'data-fold': key, 'aria-expanded': String(!folded[key]), style: { paddingLeft: `${22 + r[1] * 14}px` } }, twist(key), h('span', { class: 'grow', text: r[0] }));
    }
    const [repo, file, letter, add, rem, depth] = r;
    if (under(`${repoName}/${file}`)) return null;  // a file row carries the repository's full path; folds use its name
    shownFiles++;
    return h('button', { class: 'row file', 'data-file': `${repo}\n${file}`, 'data-repo': repo, 'data-path': file, 'data-letter': letter,
      title: `${file} · +${add} −${rem}`, style: { paddingLeft: `${22 + depth * 14}px` } },  // names only: the line counts are in the tooltip
    h('span', { class: `letter ${letter}`, text: letter }), h('span', { class: 'grow', text: file.split('/').pop() }));
  }).concat(files.length > cap ? h('button', { type: 'button', class: 'row show-all', text: `Show all ${files.length}`, onclick: () => { S.changesAll = true; paintChanges(); } }) : []), true);
}

function paintCards() {
  const team = S.team.team, states = Object.values(team).map((m) => m.state);
  $('#side-tabs .tab-dot').hidden = !Object.values(team).some((m) => m.state === 'working' || m.helpers?.some((x) => x.running));  // Work: someone is at work
  foldSum('team', Object.keys(STATES).filter((s) => states.includes(s)).map((s) => `${states.filter((x) => x === s).length} ${STATES[s][1]}`).join(' · '), true);  // only while folded
  // The three sessions sit side by side at one level, set in under the Team title. A line opens that session's own
  // terminal. Under a session, as a small tree: the helper agents it started and its Agent Smith chat.
  // A member the user added reads like the others; its card and model are in its tooltip. The user's plain shells come last,
  // each with a terminal's mark where a fold arrow would be.
  // Every row starts with its kind's small icon. Only what the user added (a member, a terminal) has a bin, asked first;
  // a terminal shows no state, only a session does.
  const shells = S.team.terminals || [];
  const kindIcon = (kind) => h('span', { class: 'role-icon', 'aria-hidden': 'true' }, Files.icon(ROLE_ICONS[kind] || 'code'));
  const bin = (name, what, card) => (S.teamAsk === name  // asked: "Delete docs?" and its two answers take the row's place
    ? h('span', { class: 'team-ask' }, h('span', { class: 'grow', text: `Delete ${name}?` }), confirmBtns(`Yes, delete ${what}`, { 'data-remove': name }, { 'data-keep': name }))
    : [card, iconBtn('trash', { 'data-ask': name }, `Delete ${what} (asks first)`)]);
  keyed($('#grp-team'), [team, shells, prefs.foldedRoles, S.teamAsk], () => Object.entries(team).map(([role, m]) => h('div', { class: `member state-${m.state}${prefs.foldedRoles[role] ? ' folded' : ''}` },
    h('div', { class: 'member-line' },
      m.helpers.length || m.smith ? h('button', { class: 'twist', 'data-twist': role, 'aria-label': `Show or hide the ${role}'s own agents`, title: `Show or hide the ${role}'s own agents` }) : h('span', { class: 'twist none' }),
      ((card) => (m.member ? bin(role, `the member ${role}`, card) : card))(h('button', { class: 'row card', 'data-role': role, title: `Open the ${role}'s terminal${m.member ? ` · allowed to: ${(BASES[m.kind] || m.kind).toLowerCase()}${m.model ? ` · ${m.model}` : ''}` : ''}` }, kindIcon(m.kind), h('span', { class: 'who', text: role }),
        h('span', { class: `right dot-only s-${m.state}`, text: STATES[m.state][0], title: STATES[m.state][1], 'aria-label': STATES[m.state][1] })))),
    h('div', { class: 'member-kids' },
      m.helpers.map((x, i) => h('div', { class: 'row helper' }, h('span', { class: 'tree', text: i === m.helpers.length - 1 && !m.smith ? '└' : '├' }),
        h('span', { class: 'grow', title: x.what, text: `helper ${i + 1}` }),
        h('span', { class: `right dot-only ${x.running ? 's-working' : 's-idle'}`, text: x.running ? '●' : '○', title: x.running ? `running${x.ago ? ` · ${x.ago}` : ''}` : 'done' }))),
      m.smith && h('button', { class: 'row card smith', 'data-role': role, 'data-smith': 'yes' },
        h('span', { class: 'tree', text: '└' }), h('span', { text: 'agent-smith', title: `Agent Smith, asked ${m.smith.length} time${m.smith.length === 1 ? '' : 's'}` })))))
    .concat(shells.map((t) => h('div', { class: 'member' }, h('div', { class: 'member-line' },
      h('span', { class: 'twist none' }),
      bin(t.name, `the terminal ${t.name}`, h('button', { class: 'row card shell', 'data-role': t.name, 'data-shell': t.state, title: t.state === 'running' ? `Open the terminal ${t.name}` : `Open the terminal ${t.name} again` },
        kindIcon('terminal'), h('span', { class: 'who', text: t.name }))))))), true);
}

function paintLinks() {
  const sections = Object.fromEntries(S.team.links), of = (name) => sections[name] || [];
  const one = Object.keys(S.team.team).length === 1;
  const named = (text, url) => (url ? link(text, url) : h('span', { class: 'none', text }));
  keyed($('#links'), S.team.links, () => {
    const lin = of('LINEAR')[0];
    return [
      lin && named(`Linear ${issueKey() || 'issue'}`, lin[1]),
      of('PULL REQUESTS').slice(0, 3).map(([l, u]) => named(l.startsWith('#') ? `Pull request ${l.split(' ')[0]}` : 'Pull request', u)),
      of('PULL REQUESTS').length > 3 && h('button', { type: 'button', class: 'link', title: 'All of them', onclick: () => toggleLinks(true), text: `+${of('PULL REQUESTS').length - 3} more` }),
      of('ARTIFACTS').map(([l, u]) => named(l[0].toUpperCase() + l.slice(1), u)),
      of('SERVICES').map(([l, u, up]) => h('span', {}, named(`${one && l.includes(' ') ? l.slice(l.indexOf(' ') + 1) : l} `, u),
        h('span', { class: up ? 'up' : '', text: up ? '● up' : '○ down' }))),
    ];
  });
  keyed($('#links-panel'), S.team.links, () => [iconBtn('close', { class: 'icon-btn close', onclick: () => toggleLinks(false) }, 'Close the links (Esc)'),
  ...S.team.links.filter(([, items]) => items.length).flatMap(([name, items]) => [
    h('div', { class: 'section-label', text: name[0] + name.slice(1).toLowerCase() }),
    items.map(([l, u, up]) => h('div', { class: 'link-row' },
      up !== null && h('span', { class: up ? 'plus' : 'what', text: up ? '● up' : '○ down' }), h('span', { class: 'what', text: `${l}:` }), named(u, u))),
  ])]);
  const any = S.team.links.some(([, items]) => items.length);
  $('#foot').classList.toggle('no-links', !any);
  if (!any) toggleLinks(false);
}

// What is being worked on now: one line per session that is running, taken from the last step on its own screen.
// How long is counted only from a start this window saw; a click opens that session's live view.
// A session's last hand-off, said as work: "BUILD Point 2 (job links fix) …" reads "Building: job links fix (2)"; the
// coordinator handed the user's own words is answering them; nothing handed yet is starting up.
const HANDOFF = { PLAN: 'Planning', REPLAN: 'Planning again', BUILD: 'Building', FIX: 'Fixing', TEST: 'Testing' };
function workSaid(role, asked) {
  if (!asked) return role === 'coordinator' ? 'Starting up' : `The ${role} is starting up`;
  const m = /^(PLAN|REPLAN|BUILD|FIX|TEST) Point (\d+)(?: \(([^)]*)\))?/.exec(asked[1]);
  if (m) return `${HANDOFF[m[1]]}: ${m[3] ? `${m[3]} (${m[2]})` : `piece of work ${m[2]}`}`;
  return `${role === 'coordinator' ? 'Answering' : 'Working on'}: ${asked[1]}`;
}

function paintNow() {
  const t = Date.now(), team = S.team?.team || {};
  for (const [role, m] of Object.entries(team)) {
    if (m.state !== 'working') S.since[role] = null;       // seen not working: the next start is one this window saw
    else if (S.since[role] === null) S.since[role] = t;
  }
  const rows = Object.entries(team).filter(([, m]) => m.state === 'working').map(([role, m]) => ({ role,
    what: m.glimpse.replace(/^[●✻*·\s]+/, ''), mins: S.since[role] ? Math.floor((t - S.since[role]) / 60000) : null, helpers: m.helpers.filter((x) => x.running) }));
  // under the newest message: someone is working, so an answer is on its way
  const names = rows.map((r) => `the ${r.role}`), listed = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] || '',
    said = listed ? `${listed.replace(/^t/, 'T')} ${names.length > 1 ? 'are' : 'is'} working` : '';
  if ($('#working-text').textContent !== said) $('#working-text').textContent = said;  // empty, the row keeps its place (app.css)
  // What is being worked on now, with or without a plan: the working session's last hand-off, said as work (who works
  // is in the side bar). Nothing running and no plan: that, and what waits for the user. A click opens the live screen.
  const handed = rows.filter((r) => team[r.role].asked), busy = handed.find((r) => r.role !== 'coordinator') || handed[0] || rows[0], waits = (S.st?.waiting.length || 0) + waitingCards().length + waitingPerms().length;
  const text = busy ? workSaid(busy.role, team[busy.role].asked) : null;
  const slot = $('#plan .plan-now');  // the pinned plan bar carries it: one bar at the top, not two
  if (slot) keyed(slot, busy ? [text, S.st?.terms?.length] : 'none', () => (busy ? [h('span', { class: 'dot s-working', text: '●' }), 'now: ', withWords(text)] : []));
  // where the line goes and what it says, chosen once: [what it shows, how it is drawn]
  let now = [['idle', waits], () => h('div', { class: 'now-line idle' }, h('span', { class: 'dot s-idle', text: '○' }), h('span', { class: 'eyebrow', text: 'Now' }),
    h('span', { class: 'what dim', text: 'Nothing running' }),
    waits ? [h('span', { class: 'sep', text: '·' }), h('span', { class: 'wait-you', text: `${plural(waits, 'thing')} ${waits > 1 ? 'wait' : 'waits'} for you` })] : null)];
  if (slot) now = ['in the plan bar', () => []];
  else if (busy) {
    now = [[busy.role, text, busy.mins, rows.length, S.st?.terms?.length], () => h('button', { class: 'now-line', 'data-role': busy.role, title: `Click for the live screen.${rows.length > 1 ? `\nAlso running: ${rows.filter((r) => r !== busy).map((r) => workSaid(r.role, team[r.role].asked)).join('; ')}` : ''}` },
      h('span', { class: 'dot s-working', text: '●' }), h('span', { class: 'eyebrow', text: 'Now' }), h('span', { class: 'what' }, withWords(text)),
      rows.length > 1 ? h('span', { class: 'tag', text: `+${rows.length - 1} more` }) : null, busy.mins ? h('span', { class: 'mins', text: `${busy.mins} min` }) : null)];
  } else if (S.st?.plan) now = ['none', () => []];
  keyed($('#now'), ...now, true);
}

function paintTeam() {
  paintNow();
  $('#usage').textContent = S.team?.usage || '';
  const changed = JSON.stringify(S.team?.changes ?? null);  // a file was changed, added or removed: read the tree again
  if (changed !== S.changedKey) { S.changedKey = changed; S.filesTree?.refresh(); }
  paintChanges();
  if (S.st) paintSideBar();  // the Changes group shows and hides with the changed files: the first group's line follows
  paintCards();
  if (S.st) { paintPlan(); paintTicks(); }  // a row's progress and your lines' ticks follow what each session is doing now
  paintLinks();
  paintTop();
  markCurrent();
  if (S.view === 'peek') (S.smith ? paintSmith : paintPeek)();
}

function markCurrent() {
  const file = S.diff && `${S.diff.repo}\n${S.diff.path}`;
  document.querySelectorAll('#side .file').forEach((el) => el.classList.toggle('current', el.dataset.file === file));
  document.querySelectorAll('#side .card').forEach((el) => {
    const on = S.view === 'peek' && el.dataset.role === S.role && !!el.dataset.smith === S.smith;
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
  foldSum('secrets', list.length ? `${list.length} saved` : '', true);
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
  if (!show) { $('#sv-facts').replaceChildren(); msg.focus(); }
}

async function deleteSecret(s) {
  await api.removeSecret(s.name, s.shared);
  toggleSecretView(false);
  status(`✓ Deleted the secret ${s.name}${s.shared ? ' for every task' : ''}.`, 'ok');
  return paintSecrets();
}

function toggleSecret(show) {
  $('#secret').hidden = !show;
  if (!show) return msg.focus();
  for (const id of ['#secret-name', '#secret-value']) $(id).value = '';
  $('#secret-shared').checked = false;
  $('#secret-error').textContent = '';
  return $('#secret-name').focus();
}

async function saveSecret(e) {
  e.preventDefault();
  const name = $('#secret-name').value.trim(), field = $('#secret-value');
  const shared = $('#secret-shared').checked, r = await api.saveSecret(name, field.value, shared);
  if (r.error) { $('#secret-error').textContent = r.error; return; }
  field.value = '';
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
const sayBase = () => { $('#member-base-says').textContent = BASE_SAYS[$('#member-base').value]; };
// a name is small letters and digits: capitals become small letters as they are typed, anything else is left out
document.addEventListener('input', (e) => {
  if (e.target.id !== 'member-name') return;
  const v = e.target.value, clean = v.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (v !== clean) e.target.value = clean;
});
document.addEventListener('change', (e) => { if (e.target.id === 'member-base') sayBase(); });
function toggleTeamMenu(show = $('#team-menu').hidden) {
  $('#team-menu').hidden = !show;
  $('#team-add').setAttribute('aria-expanded', String(show));
  if (show) $('#team-menu button').focus();
}

function toggleMember(show) {
  $('#member').hidden = !show;
  if (!show) return msg.focus();
  for (const id of ['#member-name', '#member-role']) $(id).value = '';
  $('#member-base').value = 'readonly';
  sayBase();
  $('#member-model').value = 'sonnet';
  $('#member-error').textContent = '';
  $('#member-save').disabled = false;
  return $('#member-name').focus();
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
  if (S.view === 'peek' && S.role === name) back();  // its page would be on a session that is gone
  const r = await api.removeFromTeam(name);
  if (!r.ok) { paintCards(); return status(`Not deleted: ${r.status}`, 'bad'); }
  status(`✓ Deleted ${name} from the team.`, 'ok');
  return refreshTeam();
}

async function openShell(name) {  // no name: a new terminal; a name: that closed one again. Its page opens once it runs.
  const r = await api.openShell(name);
  if (!r.ok) return status(`Not opened: ${r.status}`, 'bad');
  await refreshTeam();
  return r.name && showPeek(r.name);
}

async function onSecretsClick(e) {
  const d = e.target.closest('button')?.dataset || {};
  if (d.view) openSecret(d.view);
}

// ---- views: the chat, one file's diff, one team member -------------------------------------------------------
// The pages of the main area, listed once: the box Page Up and Page Down scroll, whether the message box shows (it
// belongs to the chat and to a team member's page), and the page's own find box.
const VIEWS = {
  chat: { scroll: '#chat', composer: true },
  diff: { scroll: '#diff-body', find: () => S.finds.diff },
  peek: { scroll: '#peek-screen', composer: true },
  pad: { scroll: '#pad-body', find: () => S.finds.pad },
  file: { scroll: '#file-body .fv-body', find: () => S.fileFind },
  settings: { scroll: '#view-settings' },
};

// The one place the main area changes: what it shows, and nothing left over from what it showed before.
function go(view, { role = null, smith = false, diff = null } = {}) {
  // the editor's text not saved yet is never dropped without a yes
  if (S.editing?.dirty() && !confirm(`Leave without saving your edits to ${S.editing.path}?`)) return false;
  S.editing = null;
  if (view !== S.view || role !== S.role || smith !== S.smith) status('');
  if (view !== S.view && document.querySelector('.sg-box, .sg-note')) closeEditor();  // a report's suggestion box stays with its page  // a word about an earlier page's action stays with that page
  Object.assign(S, { view, role, smith, diff, peek: null });
  if (view !== 'chat' && S.stepShown != null) { S.stepShown = null; paintStep(); }  // coming back to the chat opens no step box
  S.peekAsked++;
  for (const v of Object.keys(VIEWS)) $(`#view-${v}`).hidden = view !== v;
  $('#composer').hidden = !VIEWS[view].composer || (view === 'peek' && !smith && !isSession(role));  // a plain shell is typed into only
  markCurrent();
  if (view === 'diff') paintDiff();
  if (view === 'peek') (smith ? paintSmith : paintPeek)();
  closeTerm();
  if (view === 'peek' && !smith) openTerm(role);
  if (view === 'pad') paintPadView();
  if (view === 'settings') Settings.paint();
  paintPrompt();
  if (S.st) paintCard();
  msg.focus();
  return true;
}
const back = () => go('chat');

// ---- files: the task's folder as a tree (one level read at a time), and one file shown read-only ----------------
async function filesLevel(sub) {
  const r = await api.call('files_list', { sub });
  if (r.error) throw new Error(r.error);
  return r.entries;
}

// The file page: draw() fills #file-body (a file, the editor, the New file form). False when the user stayed where
// they were (edits not saved).
function filePage(draw) {
  const bar = $('#view-file > .view-head');
  bar.querySelector('.head-tools').append($('#file-pin'));
  if (!go('file')) return false;
  S.doc = S.fileFind = null;
  $('#file-pin').hidden = true;  // it shows only while some of the file's text is selected
  $('#file-pin .said').textContent = '';
  draw();
  // one header line: the file's own line carries "save to notepad" at its right; the page's bar shows only when no file could be shown
  const head = $('#file-body .fv-head');
  // Share with team too: it sat in the last file's header, just replaced; on a file the team did not write it stays there, hidden
  (head || bar).querySelector('.head-tools').append($('#file-pin'), S.shareBtn);
  bar.hidden = !!head;
  paintSuggest();  // a report's waiting suggestions: their marks, and Share with team in the header
  return true;
}

// r: one file as read, or { error }. own: a file of the task's folder (the Files tree), which the user may edit.
function showDoc(r, own = false) {
  const folderOf = (p) => p.slice(0, p.lastIndexOf('/') + 1);
  filePage(() => {
    S.doc = r.error || r.binary || !r.text ? null : r;
    if (r.error) $('#file-body').replaceChildren(h('div', { class: 'empty', text: r.error }));
    else S.fileFind = Files.view($('#file-body'), r, { onCopy: (text) => api.copy(text), onShow: paintSuggest,
      ...(own && { onEdit: () => editFile(r.path), onNew: () => newFile(folderOf(r.path)) }) });
  });
}
const showFile = async (path) => showDoc(await api.call('files_read', { path }), true);

// The user's own edit of a file of the task's folder: its text as it is on disk (nothing masked), written back only
// by their Save, and only over the very file they opened (the bridge checks its hash).
async function editFile(path) {
  const r = await api.call('files_read', { path, raw: true });
  filePage(() => {
    if (r.error) return $('#file-body').replaceChildren(h('div', { class: 'empty', text: r.error }));
    const done = () => { S.editing = null; return showFile(path); };
    S.editing = { path, ...Files.editor($('#file-body'), r, {
      onSave: async (text, force) => {
        const w = await api.call('files_write', { path, text, hash: r.hash, force });
        if (w.ok) { done(); S.filesTree.refresh(); }
        return w;
      },
      onCancel: done,
      onReload: () => { S.editing = null; editFile(path); },
    }) };
  });
}

// New file: its name first, then it opens empty in the editor. start: the folder it is offered in.
function newFile(start = '') {
  filePage(() => Files.namer($('#file-body'), start, {
    onCreate: async (name) => {
      const r = await api.call('files_new', { path: name });
      if (!r.error) { S.filesTree.refresh(); editFile(r.path); }
      return r;
    },
    onCancel: back,
  }));
}

// The part of the file the user selected goes on the notepad, named after the file. Never from a private file:
// the notepad is read by the sessions.
async function pinFile() {
  const f = S.doc, sel = getSelection(), picked = sel.rangeCount && $('#file-body').contains(sel.anchorNode) ? String(sel).trim() : '';
  if (!f || f.private) return;  // a file only the user sees (environment, credentials) never reaches the notepad
  const tell = (text) => { $('#file-pin .said').textContent = text; setTimeout(() => { $('#file-pin .said').textContent = ''; }, 1800); };  // the pin stays; its answer shows beside it
  if (!picked) { tell('select some text first'); return; }
  const r = await api.call('pad_add', { title: `From ${f.name}`, text: /\.md$/i.test(f.name) ? picked : `\`\`\`\n${picked}\n\`\`\`` });
  tell(r.ok ? 'saved on the notepad' : 'not saved');
  if (r.ok) refreshState(true);
}

// A link to a text file of this task (a report) opens inside the window; every other link opens as before.
const TEXT_FILE = /\.(md|txt|log|json|jsonl|csv|diff|patch)$/i;
async function openLink(href) {
  if (!/^https?:\/\//i.test(href) && TEXT_FILE.test(href)) {
    const r = await api.call('doc_read', { path: href });
    if (!r.error && !r.binary) return showDoc(r);
  }
  return api.open(href);
}

async function showDiff({ repo, path: file, letter }) {
  const d = { repo, name: repo.split('/').pop(), path: file, letter, data: null };
  go('diff', { diff: d });
  const r = await api.call('diff', { repo, path: file, letter });
  if (S.diff !== d) return;
  d.data = r.error ? { one: [], left: [], right: [], add: 0, rem: 0, error: r.error } : r;
  paintDiff();
  $('#diff-body').scrollTop = 0;
}

const SIGN = { '+': ['add', '+'], '-': ['del', '−'], '@': ['hunk', ''], ' ': ['', ''] };
function diffLine(r, before = false) {
  if (!r) return h('div', { class: 'dl filler' });
  const [n, s, t, cite = n] = r;  // a Before or After pane row cites the number it shows
  const el = h('div', { class: `dl ${SIGN[s][0]}` }, h('span', { class: 'n', text: n == null ? '' : String(n) }), h('span', { class: 'sign', text: SIGN[s][1] }), h('span', { class: 't', text: t }));
  if (s === '@') return el;
  const line = { n: cite, text: t, before: before || s === '-', where: `${S.diff.name}/${S.diff.path}` };
  el.prepend(iconBtn('plus', { type: 'button', class: 'icon-btn dl-add', onclick: () => openEditor(el, line) }, `Comment on line ${cite}`));
  const mine = review().filter((c) => sameLine(c, `${S.diff.name}/${S.diff.path}`, line));
  if (mine.length) el.classList.add('has-comment');
  // a saved comment shows under its line, its words formatted; a click opens it (savedCard) to change or delete it
  const shut = () => { S.openComment = null; paintDiff(); };
  return [el, mine.map((c) => (S.openComment === c
    ? savedCard(c.comment, { close: shut, save: (t) => { c.comment = t; saveHeld('review'); shut(); }, remove: () => { unhold('review', [c]); shut(); } }, 'rv-note-open')
    : h('div', { class: 'rv-note', role: 'button', tabindex: 0, title: 'Open this comment', onclick: () => { S.openComment = c; paintDiff(); }, onkeydown: (e) => { if (e.key === 'Enter') e.currentTarget.click(); } },
      h('div', { class: 'rv-text md' }, MD.markdown(c.comment).map((n) => Files.dom(n))))))];
}

// Side by side is one grid: each row is its Before cell then its After cell, so a wrapped line keeps both sides level;
// the row's comments follow it across the full width.
function splitRow(l, r) {
  const [le, ...ln] = [diffLine(l, true)].flat(2), [re, ...rn] = [diffLine(r)].flat(2);
  le.classList.add('side-l');
  re.classList.add('side-r');
  return [le, re, ...ln, ...rn];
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
  if (kind === 'review') paintReview(); else paintSuggest();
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
const paintReview = () => paintCount($('#review-submit'), review().length, 'Submit review', 'Send every comment to the coordinator, to be fixed', 'Add a comment with the + beside a line first');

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

// The + on a line opens a comment box under it, as on GitHub; the comment waits in the review until Submit review.
function openEditor(el, line) {
  closeEditor();
  const edit = commentBox(`Comment on line ${line.n}${line.before ? ' (before the change)' : ''}. Enter adds it, Shift+Enter a new line, Esc cancels`, 'Add to review',
    (text) => { addComment(line, text); closeEditor(); paintDiff(); status(`✓ Added to your review: ${plural(review().length, 'comment')}.`, 'ok'); });
  let after = el.classList.contains('side-l') ? el.nextElementSibling : el;  // side by side: under the whole row, past its After cell
  while (after.nextElementSibling?.matches('.rv-note, .rv-card')) after = after.nextElementSibling;
  after.after(edit);
  el.classList.add('editing');
  edit.querySelector('textarea').focus({ preventScroll: true });
  edit.scrollIntoView({ block: 'nearest' });  // the whole box, its buttons too, in view
}
function closeEditor() {  // the diff's comment box, or a report's suggestion box or opened suggestion
  document.querySelectorAll('.rv-edit, .sg-note').forEach((x) => x.remove());
  document.querySelector('#diff-body .dl.editing')?.classList.remove('editing');
  if (typeof CSS !== 'undefined' && CSS.highlights) CSS.highlights.delete('sg-pick');
}

function paintDiff() {
  const d = S.diff;
  paintReview();
  $('#diff-path').textContent = `${d.name}/${d.path}`;
  keyed($('#diff-count'), [d.data?.add, d.data?.rem], () => (d.data ? [h('span', { class: 'plus', text: `+${d.data.add}` }), ' ', h('span', { class: 'minus', text: `−${d.data.rem}` })] : ''));
  $('#diff-one-btn').classList.toggle('on', !prefs.split);
  $('#diff-two-btn').classList.toggle('on', prefs.split);
  const body = $('#diff-body');
  body.classList.toggle('split', prefs.split && !!d.data?.one.length);
  const diffFresh = keyed(body, [d.repo, d.path, prefs.split, d.data, review().filter((c) => c.where === `${d.name}/${d.path}`), review().indexOf(S.openComment)], () => (!d.data ? h('div', { class: 'empty', text: 'Reading the change…' })
    : d.data.error ? h('div', { class: 'empty', text: `Could not read this change: ${d.data.error}` })
      : !d.data.one.length ? h('div', { class: 'empty', text: 'No change in this file against the last commit.' })
        : prefs.split ? h('div', { class: 'lines two' }, h('div', { class: 'pane-title', text: 'Before' }), h('div', { class: 'pane-title side-r', text: 'After' }),
          d.data.left.map((l, i) => splitRow(l, d.data.right[i])))
          : h('div', { class: 'lines' }, d.data.one.map((r) => diffLine(r)))));
  if (diffFresh) S.finds?.diff.run();
}

// ---- side bar, overlays, keys ---------------------------------------------------------------------------------
function toggleSide(show) {
  prefs.side = show ?? !prefs.side;
  $('#app').classList.toggle('side-hidden', !prefs.side);
  savePrefs();
}

// The side bar's drag handle, and the settings menu's: both set the one width (both start at the window's left edge).
function dragSide(e) {
  e.preventDefault();
  $('#app').classList.add('dragging');
  const move = (ev) => sideWidth(ev.clientX);
  const up = () => { $('#app').classList.remove('dragging'); removeEventListener('mousemove', move); removeEventListener('mouseup', up); savePrefs(); };
  addEventListener('mousemove', move);
  addEventListener('mouseup', up);
}

function sideWidth(w) {
  prefs.sideW = Math.max(200, Math.min(560, Math.round(w)));
  document.documentElement.style.setProperty('--side-w', `${prefs.sideW}px`);
}

function toggleLinks(show) {
  S.linksOpen = show ?? !S.linksOpen;
  $('#links-panel').hidden = !S.linksOpen;
}

function toggleHelp(show) {
  const box = $('#help');
  box.hidden = !(show ?? box.hidden);
  keyed($('#help-box'), 'help', () => [h('h2', { text: 'ai_sloth · keys' }), iconBtn('close', { class: 'icon-btn dlg-x' }, 'Close (Esc)'), HELP.map(([k, d]) => [h('div', { class: 'k', text: k }), h('div', { class: 'd', text: d })])]);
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

// The newest thing waiting for the user: a question note (scrolled to and lit), else a session at a prompt.
function goWaiting() {
  const roles = rolesAtPrompt(), perm = waitingPerms()[0];
  if (perm) {  // a session's own prompt waits on it: the oldest first
    back();
    const row = S.rows.find((r) => r.permRow && r.it.id === perm.id);
    if (row) light(row.permRow.head);
  } else if (S.st?.waiting.length) {
    back();
    const row = [...S.rows].reverse().find((r) => r.head && S.st.waiting.includes(r.it.q));
    if (row) light(row.head);
  } else if (roles.length) showPeek(roles[0]);
  else status('✓ Nothing waits for you.', 'ok');
}

function page(way) {
  const box = $(VIEWS[S.view].scroll);  // none on the file page when the file could not be shown
  box?.scrollBy({ top: way * box.clientHeight * 0.9, behavior: 'smooth' });
}

// The box open over the window, if any. While one is open the keyboard stays inside it.
const overlay = () => ['#tasks', '#secret', '#member', '#secret-view', '#mode', '#help', '#viewer'].map($).find((m) => !m.hidden);
function keepTabInside(e, box) {
  const stops = [...box.querySelectorAll('button, input, select, textarea, [tabindex="0"]')].filter((x) => !x.disabled && x.getClientRects().length);
  const at = stops.indexOf(document.activeElement), next = stops[(at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length];
  e.preventDefault();
  if (at < 0) (stops[0] || box).focus(); else next.focus();
}

function onKey(e) {
  const over = overlay();
  if (over && e.key === 'Tab') return keepTabInside(e, over);
  // Enter or Space presses what acts as a button but is not one: a card's title line, a plan row, a picture, a word with a meaning
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('[role="button"], .plan-row, [data-term]')) { e.preventDefault(); return e.target.click(); }
  const command = e.ctrlKey || e.metaKey, empty = !msg.value;
  const find = VIEWS[S.view].find?.();
  if (command && e.key.toLowerCase() === 'f' && find) { e.preventDefault(); return find.focus(); }
  if (command && e.key === ',' && !overlay()) { e.preventDefault(); return S.view === 'settings' ? back() : Settings.open(); }
  if (e.key === 'Escape') {
    if (!$('#team-menu').hidden) toggleTeamMenu(false);
    else if (!$('#tasks').hidden) toggleTasks(false);
    else if (!$('#secret').hidden) toggleSecret(false);
    else if (!$('#member').hidden) toggleMember(false);
    else if (!$('#secret-view').hidden) toggleSecretView(false);
    else if (!$('#pad-box').hidden && S.view === 'pad') togglePadNew(false);
    else if (!$('#mode').hidden) toggleMode(false);
    else if (!$('#help').hidden) toggleHelp(false);
    else if (!$('#viewer').hidden) $('#viewer').hidden = true;
    else if (S.linksOpen) toggleLinks(false);
    else if (document.querySelector('.rv-edit, .sg-note')) closeEditor();
    else if (S.view !== 'chat') back();
    else msg.focus();
  } else if (command && e.key === 'b') toggleSide();
  else if (command && e.key === 'g') goWaiting();
  else if (command && e.key === 'l') toggleLinks();
  else if (e.key === 'F1') toggleHelp();
  else if (e.key === 'PageUp' || e.key === 'PageDown') page(e.key === 'PageUp' ? -1 : 1);
  else if (command && empty && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && prefs.side) { sideWidth(prefs.sideW + (e.key === 'ArrowLeft' ? -16 : 16)); savePrefs(); }
  else return onInputKey(e, empty);
  return e.preventDefault();
}

function onInputKey(e, empty) {
  const modified = e.ctrlKey || e.metaKey || e.altKey;
  if (e.target !== msg) {  // typing anywhere lands in the input; Enter and Space still press a focused button
    if (e.key.length === 1 && e.key !== ' ' && !modified && !overlay() && S.view !== 'settings' && !e.target.closest?.('textarea, input, select')) msg.focus();
    else return;
  }
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!e.repeat) submit(); return; }
  if (empty && !modified && e.key === '?') { e.preventDefault(); toggleHelp(true); return; }
  if (empty && !modified && watchingSession() && S.peek?.prompt?.options.some(([n]) => n === e.key)) {
    e.preventDefault();
    if (!e.repeat) answer(e.key);  // a key held down answers once, never the next question too
    return;
  }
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
  for (const part of [wirePlan, wirePad, wirePeek, wireTasks, wireComposer, wireSuggest]) part();
  $('#side-toggle').addEventListener('click', () => toggleSide());
  $('#step-chip').addEventListener('click', () => toggleSide());
  $('#bell').addEventListener('click', goWaiting);
  $('#new-hint').addEventListener('click', () => toBottom());
  $('#chat').addEventListener('scroll', () => { S.stick = atBottom($('#chat')); paintNewHint(false); });
  // the input growing, a picture loading or a note arriving changes the chat's height: stay at the newest line
  const pin = new ResizeObserver(() => S.stick && S.view === 'chat' && toBottom());
  for (const el of ['#chat', '#items', '#pending', '#working']) pin.observe($(el));
  $('#links-open').addEventListener('click', () => toggleLinks());  // only a real button opens the links, not any click on the footer
  $('#mode-chip').addEventListener('click', () => toggleMode(true));
  for (const b of [$('#settings-open'), $('#settings-open-foot')]) b.addEventListener('click', (e) => { e.stopPropagation(); Settings.open(); });  // under Tasks in the side bar; in the footer while the side bar is hidden
  $('#mode').addEventListener('click', (e) => { if (e.target === $('#mode')) toggleMode(false); });
  $('#help').addEventListener('click', () => toggleHelp(false));
  $('#viewer').addEventListener('click', () => { $('#viewer').hidden = true; });
  $('#diff-one-btn').addEventListener('click', () => { prefs.split = false; savePrefs(); paintDiff(); });
  $('#review-submit').addEventListener('click', () => submitReview());
  document.querySelectorAll('#win-ctl [data-win]').forEach((b) => b.addEventListener('click', () => api.win(b.dataset.win)));
  $('#diff-two-btn').addEventListener('click', () => { prefs.split = true; savePrefs(); paintDiff(); });
  $('#back-chat').addEventListener('click', back);
  for (const id of ['#secret-name', '#secret-value']) $(id).addEventListener('input', () => { $('#secret-error').textContent = ''; });  // an old refusal must not sit under a corrected name
  $('#grp-changes').addEventListener('click', (e) => {
    const d = e.target.closest('[data-fold]');
    if (d) { prefs.foldedDirs[d.dataset.fold] = !prefs.foldedDirs[d.dataset.fold]; savePrefs(); return paintChanges(); }
    const f = e.target.closest('.file'); if (f) showDiff(f.dataset);
  });
  // a click on the member already open, or on any step, goes back to the chat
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
    return c && (c.classList.contains('current') ? back : c.dataset.smith ? showSmith : showPeek)(c.dataset.role);
  });
  $('#now').addEventListener('click', (e) => { const b = e.target.closest('[data-role]'); if (b) showPeek(b.dataset.role); });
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
  $('#member-box').addEventListener('submit', addMember);
  for (const id of ['#member-x', '#member-no']) $(id).addEventListener('click', () => toggleMember(false));
  for (const id of ['#member-name', '#member-role']) $(id).addEventListener('input', () => { $('#member-error').textContent = ''; });
  $('#items').addEventListener('click', (e) => { const b = e.target.closest('[data-pin]'), c = e.target.closest('.note-picture'); if (b) pinNote(b.dataset.pin); else if (c) showChart(c); });
  $('#secret-box').addEventListener('submit', saveSecret);
  $('#secret-cancel').addEventListener('click', () => toggleSecret(false));
  $('#secret-no').addEventListener('click', () => toggleSecret(false));
  $('#secret').addEventListener('mousedown', (e) => e.target === $('#secret') && toggleSecret(false));
  $('#sv-close').addEventListener('click', () => toggleSecretView(false));
  $('#secret-view').addEventListener('mousedown', (e) => e.target === $('#secret-view') && toggleSecretView(false));
  // the notepad page and the changes page search the same way the file page does
  S.finds = { pad: Files.finder($('#pad-body')), diff: Files.finder($('#diff-body')) };
  // first in the header's group: opened, it grows to the left and nothing else in the header moves
  $('#view-pad .head-tools').prepend(S.finds.pad.bar);
  $('#view-diff .head-tools').prepend(S.finds.diff.bar);  // first: an opened find box grows into the empty space on its left
  $('#file-pin').addEventListener('mousedown', (e) => e.preventDefault());  // a click on it must not drop the selection
  $('#file-pin').addEventListener('click', pinFile);
  document.addEventListener('selectionchange', () => {
    const sel = getSelection(), picked = S.view === 'file' && !!S.doc && !S.doc.private && sel.rangeCount > 0 && $('#file-body').contains(sel.anchorNode) && String(sel).trim() !== '';
    if (!$('#file-pin .said').textContent) $('#file-pin').hidden = !picked;  // its answer ("saved") stays readable for a moment
  });
  // rows hidden under the Tasks group: a soft fade at the side bar's bottom while more is below, none at the end
  const sideBox = $('#side-scroll'), sideMore = () => sideBox.classList.toggle('more', sideBox.scrollTop + sideBox.clientHeight < sideBox.scrollHeight - 1);
  sideBox.addEventListener('scroll', sideMore);
  const sideSize = new ResizeObserver(sideMore);
  for (const el of [sideBox, ...sideBox.children]) sideSize.observe(el);
  $('#side-tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) showSideTab(b.dataset.tab); });
  S.filesTree = Files.tree($('#grp-files'), { load: filesLevel, onOpen: showFile });
  $('#files-add').addEventListener('click', () => newFile());
  addEventListener('focus', () => S.filesTree.refresh());  // files change outside the window too
  addEventListener('focus', paintSecrets);  // the ai_sloth command or another window may have changed them
  document.querySelectorAll('.group').forEach((g) => {
    const name = g.dataset.group, fold = g.querySelector('.fold');
    const show = () => { fold.setAttribute('aria-expanded', String(!prefs.folded[name])); g.classList.toggle('is-folded', !!prefs.folded[name]); };
    show();
    fold.addEventListener('click', () => { prefs.folded[name] = !prefs.folded[name]; show(); savePrefs(); });
  });
  // links in notes, the footer and the panel; a known term shows its meaning under the input
  const follow = (e) => {
    const linked = e.target.closest?.('[data-href]'), term = e.target.closest?.('[data-term]');
    if (linked) { e.preventDefault(); openLink(linked.dataset.href); }
    else if (term) { const [word, meaning] = S.st.terms[Number(term.dataset.term)]; status([h('b', { text: `${word}: ` }), meaning]); }
  };
  document.addEventListener('click', follow);
  document.addEventListener('keydown', (e) => e.key === 'Enter' && e.target.dataset?.href && follow(e));
  // a click that selects nothing gives the input its focus back, so typing always works
  // text selected in the chat, a note or a file is copied at once, as in a terminal
  document.addEventListener('mouseup', (e) => {
    const sel = String(getSelection()).trim();
    if (sel && e.target.closest?.('#chat, #view-file, #view-pad, #plan, #build-pin') && !e.target.closest('textarea, input')) { api.copy(sel); status('✓ Copied.', 'ok'); }
  });
  document.addEventListener('mouseup', (e) => { if (!String(getSelection()) && !overlay() && S.view !== 'pad' && S.view !== 'settings' && !e.target.closest('button, textarea, input, select, label, [tabindex="0"]')) msg.focus(); });

  $('#resizer').addEventListener('mousedown', dragSide);
}

async function start() {
  S.info = await api.info();
  // a copy run under another name (ai_sloth_beta) shows "ai_sloth" with that name's last part as a badge
  const [brand, badge] = /^(ai_sloth)_(\w+)$/.exec(S.info.app || '')?.slice(1) || [S.info.app || 'ai_sloth'];
  $('#brand').replaceChildren(brand, ...(badge ? [h('span', { class: 'brand-badge', text: badge })] : []));
  sideWidth(prefs.sideW);
  toggleSide(prefs.side);
  wire();
  go('chat');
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
