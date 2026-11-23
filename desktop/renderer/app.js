'use strict';
// The window: paints what the bridge reads from the group's files and sessions, and sends only what the user types or
// clicks. Every part repaints only when what it shows changed, so polls never flicker or move the scroll.
const api = window.sloth;
const { markdown, ansi, markColour, hm, firstChange } = window.MD;
const $ = (s) => document.querySelector(s);
const msg = $('#msg');

const STATES = { working: ['●', 'running'], idle: ['○', 'idle'], waiting: ['▲', 'asks you'], stopped: ['■', 'stopped'] };
// where an approval card stands: [mark, words]
const CARD_STATES = { waiting: ['●', 'waiting for you'], approved: ['✅', 'Approved'], used: ['✅', 'Approved and done'], change: ['✏️', 'Change asked'],
  rejected: ['❌', 'Rejected'], replaced: ['○', 'Replaced'], invalid: ['○', 'Not a valid card'] };
// A question card or a plan that appeared this recently is not answered yet: a key already on its way (a digit or an
// Enter meant for something else) must never count as the user's answer to it.
const SETTLE_MS = 700;
const HELP = [
  ['Enter', 'send to the coordinator (yes or go agrees to a waiting plan; Q2 … answers question 2). Shift+Enter starts a new line'],
  ['Paste, drop or the clip', 'attach images, videos or other files to your message; pasted text keeps its lines'],
  ['↑ / ↓', 'on an empty line: bring back something you sent earlier'],
  ['ctrl+g', 'jump to the newest thing waiting for you (a question, or a session at a prompt)'],
  ['ctrl+b', 'show or hide the side bar: steps, changed files, the team'],
  ['ctrl+,', 'settings: the teams a task can start with, the steps, what you approve, the side bar'],
  ['click', 'a changed file shows its diff; a team member shows its live session; Esc goes back to the chat'],
  ['1, 2, 3', 'on an empty line, while a session asks you something: choose that answer'],
  ['ctrl+l', 'show or hide the links and servers (or click the footer)'],
  ['PgUp / PgDn', 'scroll; new notes follow only when you are at the bottom'],
  ['ctrl + / − / 0', 'larger, smaller or normal text'],
  ['? or F1', 'this help (? on an empty line); Esc closes it'],
  ['Secrets (side bar)', 'save a token or password for this task: stored encrypted, usable by every session, never shown again'],
  ['Closing the window', 'the sessions keep running; ai_sloth in the same folder opens them again'],
];

const S = {
  info: null, st: null, team: null,
  view: 'chat', role: null, smith: false, diff: null, peek: null,  // what the main area shows; set only by go()
  rows: [],                                                         // the chat as painted: {key, el, head, it}
  mode: { vibe: false, agreed_at: null, always: [] }, autoTried: {},
  askI: 0, planOpen: null, planRowOpen: {}, stepShown: null, planKey: null, planSince: 0, promptId: null, promptSince: 0,
  announced: null, linksOpen: false, stick: true, statusKind: '', secretAsk: null, since: {},
  cardKey: null, cardSince: 0, cardMode: null,  // the approval card pinned above the input, and which step of answering it shows
  padId: null, padEdit: null, padAsk: null, padFiles: [], restartAsk: null, term: null, termLive: false, tasks: [], taskAsk: null, taskPage: 0, newFolder: null,
  attachments: [], history: [], histPos: 0, busy: {}, stateAsked: 0, stateShown: 0, peekAsked: 0,
};
const prefs = Object.assign({ side: false, sideW: 300, folded: {}, foldedRoles: {}, split: false }, (() => {
  try { return JSON.parse(localStorage.getItem('sloth-prefs')) || {}; } catch { return {}; }
})());
const savePrefs = () => { try { localStorage.setItem('sloth-prefs', JSON.stringify(prefs)); } catch { /* kept for this window only */ } };

// ---- small helpers ---------------------------------------------------------------------------------------------
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k === 'style') Object.assign(el.style, v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) el.append(kid);
  return el;
}

const TAGS = new Set(['p', 'ul', 'ol', 'li', 'strong', 'code', 'pre', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'div', 'span', 'h4']);
const link = (text, href) => h('span', { class: 'link', role: 'link', tabindex: 0, 'data-href': href }, text);
function dom(node) {
  if (typeof node === 'string') return document.createTextNode(node);
  const [tag, attrs, ...kids] = node;
  if (tag === 'a') return link(kids.map(dom), attrs.href);
  const el = h(TAGS.has(tag) ? tag : 'span', { class: attrs.class }, kids.map(dom));
  if (attrs['data-term'] !== undefined) {
    const term = S.st?.terms?.[Number(attrs['data-term'])];
    if (term) { el.dataset.term = attrs['data-term']; el.dataset.meaning = term[1]; el.setAttribute('aria-description', term[1]); el.tabIndex = 0; }  // shown by the page's own small card, not the desktop's tooltip
  }
  return el;
}
const md = (text) => markdown(text).map(dom);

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
const waitingCards = () => (S.st?.cards || []).filter((c) => c.state === 'waiting' && c.newest);

// The line under the input. A "sent" fades after a few seconds; a "not sent" stays until the user types again.
let statusTimer;
function status(text, kind = '') {
  const el = $('#status');
  S.statusKind = el.className = kind;
  el.replaceChildren(...(Array.isArray(text) ? text : [text || '']));
  clearTimeout(statusTimer);
  if (kind === 'ok') statusTimer = setTimeout(() => status(''), 6000);
}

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
  const r = await api.call('team');
  if (r.error) return status(`Could not read the team: ${r.error}`, 'bad');
  S.team = r;
  paintTeam();
  return announceWaiting();
});

const refreshPeek = () => once('peek', async () => {
  if (S.termLive) return;  // the session's own terminal is on screen: no need to read its screen as text as well
  const role = S.role, asked = S.peekAsked;
  if (!watchingSession()) return null;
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
  $('#task').textContent = st.task || '';
  const issue = (S.team?.links || []).find(([n]) => n === 'LINEAR')?.[1][0], key = issue && /\/issue\/([A-Za-z]+-\d+)/.exec(issue[1]);
  $('#issue-key').hidden = !key || key[1].toLowerCase() === st.name.toLowerCase();
  $('#issue-key').textContent = key ? key[1].toUpperCase() : '';
  $('#folder').textContent = shortPath(tilde(st.cwd));
  $('#folder').title = `The folder this session works in: ${st.cwd || 'unknown'}`;
  const roles = rolesAtPrompt(), cards = waitingCards();
  const n = st.waiting.length + roles.length + cards.length;
  const bell = $('#bell');
  const named = [...st.waiting.map((q) => `Q${q}`), ...cards.map((c) => `card ${c.id}`)];
  bell.textContent = n ? `● ${n} wait${n === 1 ? 's' : ''} for you${named.length ? ` · ${named.join(', ')}` : ''}` : '○ nothing waits for you';
  bell.classList.toggle('waits', n > 0);
  bell.hidden = !n;  // nothing waits: nothing to show or to click
  const restart = { ai_sloth: `${S.info?.app || 'ai_sloth'} resume ${st.name}`, 'ai-plier': 'ai-plier (in its folder)' }[st.brand] || `claude-group resume ${st.issue}`;
  const notices = Object.entries(S.team?.team || {}).filter(([, m]) => m.notice).map(([r, m]) => `⚠ The ${r}'s own screen says: ${m.notice}`);
  keyed($('#alerts'), [roles, S.team?.ok, S.team?.team?.coordinator?.state, !S.team, restart, notices, st.settings_problem], () => [
    st.settings_problem ? h('div', { class: 'alert-amber', title: 'ai_sloth settings says where the settings file is and what it may hold', text: `⚠ A setting cannot be used, so the usual steps and side bar show. ${st.settings_problem}` }) : null,
    notices.map((text) => h('div', { class: 'alert-amber', text })),
    roles.map((r) => h('button', { class: 'alert-amber', onclick: () => showPeek(r), text: `▲ The ${r} asks you something and is stopped until you answer. Click to see it.` })),
    !S.team ? h('div', { class: 'alert-dim', text: '… checking the team' })
      : !S.team.ok ? h('div', { class: 'alert-red', text: '⚠ The sessions cannot be reached: the team\'s state is unknown and lines cannot be sent.' })
        : S.team.team.coordinator?.state === 'stopped' && h('div', { class: 'alert-red' },
          '■ Stopped: the coordinator is not running, so your lines cannot reach it. ',
          st.brand === 'ai-plier' ? 'Start a new one with: ' : 'Bring it back, with its history, with: ',
          h('span', { class: 'link', title: 'Click to copy', onclick: () => { api.copy(restart); status('Copied the command.', 'ok'); }, text: restart })),
  ]);
}

// Something new waits for the user: the bell lights and, when the window is not in front, the desktop says so.
function announceWaiting() {
  const st = S.st;
  if (!st || !S.team) return;  // only once both are read, so opening the window announces nothing
  const now = new Set([...st.waiting.map((q) => `Q${q}`), ...rolesAtPrompt().map((r) => `prompt:${r}`), ...waitingCards().map((c) => `card:${c.id}.${c.version}`)]);
  const fresh = S.announced ? [...now].filter((k) => !S.announced.has(k)) : [];
  S.announced = now;
  if (!fresh.length) return;
  const bell = $('#bell'), k = fresh[fresh.length - 1];
  bell.classList.remove('ring');
  void bell.offsetWidth;  // restarts the animation
  bell.classList.add('ring');
  api.notify(`${st.name}: waiting for you`, k.startsWith('Q') ? st.asks[k.slice(1)]?.question || 'A question waits for you'
    : k.startsWith('card:') ? `Approval: ${waitingCards().find((c) => `card:${c.id}.${c.version}` === k)?.title || 'a card waits for your answer'}`
      : `The ${k.slice(7)} asks you something`);
}

// The side bar shows the groups the task's settings list, in that order. A group left out is not drawn at all; one
// that has nothing to show (no changed files) still hides itself.
function paintSideBar() {
  const order = S.st.side_bar || [];
  document.querySelectorAll('#side .group').forEach((g) => {
    const at = order.indexOf(g.dataset.group);
    g.classList.toggle('off', at < 0);
    g.style.order = at < 0 ? '' : String(at);
  });
  const first = order.find((n) => !document.querySelector(`#side .group[data-group="${n}"]`)?.hidden);
  document.querySelectorAll('#side .group').forEach((g) => g.classList.toggle('first', g.dataset.group === first));
  $('#side').classList.toggle('empty', !order.length);
}

function paintStages() {
  const { stages, stage, plan } = S.st;
  const cls = (i) => (i < stage ? 'done' : i === stage ? 'now' : 'later');
  const mark = (i) => (i < stage ? '✓' : i === stage ? '●' : '○');
  const isPlan = (i) => S.st.stage_when?.[i] === 'plan_agreed';  // the steps are the user's to set: Plan is found by its sign, not its place
  const where = (i) => (i > stage ? null : isPlan(i) ? 'Go to the plan in the chat' : i === 0 ? 'Go to the start of the chat' : `Go to where ${name_(i)} began in the chat`), name_ = (i) => stages[i].toLowerCase();
  keyed($('#stages'), [stages, stage], () => stages.map((name, i) => h('span', { class: cls(i), 'data-step': i <= stage ? i : null, title: where(i) }, h('span', { class: 'mark', text: `${mark(i)} ` }), name)));
  keyed($('#grp-steps'), [stages, stage, plan?.version, S.st.stage_when], () => stages.map((name, i) => h(i <= stage ? 'button' : 'div', { class: `row step ${cls(i)}${i === stage ? ' current' : ''}`, 'data-step': i <= stage ? i : null, title: where(i) },
    h('span', { class: 'mark', text: mark(i) }), h('span', { text: name }),
    h('span', { class: 'right', text: i === stage ? 'now' : isPlan(i) && plan ? `v${plan.version}` : '' }))));
  foldSum('steps', `${stage} of ${stages.length} done · ${stages[stage]} now`, true);
  const chip = $('#step-chip');
  chip.textContent = stages[stage].toUpperCase();
  chip.setAttribute('aria-label', `Step now: ${stages[stage]}. Show all steps in the side bar`);
}

function showRow(row) {
  S.stick = false;
  row.el.scrollIntoView({ block: 'start', behavior: 'smooth' });
  row.el.classList.remove('lit');
  void row.el.offsetWidth;  // restarts the animation
  row.el.classList.add('lit');
}

// A step that was reached: Plan goes to the plan's message in the chat, opened; the others go to the place in the chat
// where that step began and show the step's own card (what was said during it).
function onStepClick(e) {
  const el = e.target.closest('[data-step]');
  if (!el) return;
  const i = Number(el.dataset.step), at = S.st.stage_at?.[i], chat = $('#chat');
  back();
  if (S.st.stage_when?.[i] === 'plan_agreed' && S.st.plan) {
    const plan = S.rows.findLast((r) => r.planRow);
    if (plan) { S.planRowOpen[plan.it.version] = true; paintPlanRow(plan); showRow(plan); }
    return;
  }
  S.stepShown = i;
  paintStep();
  const row = at && S.rows.find((r) => r.it.at >= at);
  if (row) showRow(row);
  else { S.stick = false; chat.scrollTop = i === 0 ? 0 : chat.scrollHeight; }
}

// A step's card: the notes and the user's own lines from when the step began until the next one did. Each line goes
// to its message. It is not kept: "close" takes it away.
function paintStep() {
  const i = S.stepShown, box = $('#step-notes'), at = S.st.stage_at || [];
  if (i == null || i > S.st.stage) { S.stepShown = null; keyed(box, 'none', () => []); return; }
  const from = i === 0 ? '' : at[i], to = at.slice(i + 1).find(Boolean);
  const rows = from == null ? [] : S.rows.filter((r) => !r.planRow && r.it.at >= from && (!to || r.it.at < to));
  const says = (it) => (it.type === 'you' ? `You: ${it.text || plural((it.files || []).length, 'file')}` : it.type === 'card' ? 'An approval card' : it.title);
  keyed(box, [i, from, rows.map((r) => r.key)], () => [
    h('div', { class: 'plan-line' }, h('div', { class: 'plan-head' }, h('span', { class: 'eyebrow', text: S.st.stages[i].toUpperCase() }),
      from ? h('span', { class: 'agreed', text: `began ${hm(from)}` }) : null, h('span', { class: 'sep', text: '·' }),
      h('span', { class: 'count', text: plural(rows.length, 'message') })),
    h('button', { class: 'pin', 'aria-label': 'Close this step', title: 'Close this step', onclick: () => { S.stepShown = null; paintStep(); } }, Files.icon('close'))),
    h('div', { class: 'plan-detail' }, rows.length ? rows.map((r) => h('button', { class: 'step-note', title: 'Go to this message', onclick: () => showRow(r) },
      h('span', { class: 'when', text: hm(r.it.at) }), h('span', { class: 'said', text: says(r.it) })))
      : h('div', { class: 'plan-hint', text: 'Nothing was said during this step yet.' }))]);
}

function foldSum(name, text, onlyFolded) {
  const el = document.querySelector(`.group[data-group="${name}"] .fold-sum`);
  el.textContent = text;
  el.classList.toggle('when-folded', !!onlyFolded);
}

// ---- the plan: one foldable row, open by itself only while it waits for a yes ----------------------------------
// The plan and the work are one list: each row of the plan is a piece of work, with how far it got. Folded it is one
// line (the plan's version and state, a bar per row, the piece moving now); opened, the plan's lead and its table with
// each row's step. No plan: nothing at all. A plan waiting for the user's Approve is amber; its card is in the chat.
const STEP = { planned: ['next', 'step-planned'], building: ['building', 'step-building'], testing: ['testing', 'step-testing'], done: ['✓ done', 'step-done'] };
const TRACK = ['planned', 'building', 'testing', 'done'];

// The plan is a message in the chat, one for each version, at the time it was written. The current version is also
// kept at the top of the chat (pinned) until the user unpins it; that choice is remembered for each task.
const planPinned = () => !prefs.planUnpinned?.[S.st.issue];
function pinPlan(on) {
  prefs.planUnpinned = { ...prefs.planUnpinned, [S.st.issue]: !on };
  savePrefs();
  paintPlan();
  paintItems();
}
// A pin drawn as a pin: outlined when off, filled when on. Its words are in the button's label and tooltip.
function pinIcon() {
  const s = h('span', { class: 'pin-icon', 'aria-hidden': 'true' });
  s.innerHTML = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" stroke-linecap="round"><path d="M5.5 1.8h5l-.7 4.4 2.4 2.6H3.8l2.4-2.6z"/><path d="M8 8.8v5.4"/></svg>';
  return s;
}
const pinButton = () => h('button', { class: `pin${planPinned() ? ' on' : ''}`, 'aria-label': planPinned() ? 'Unpin the plan' : 'Pin the plan', 'aria-pressed': String(planPinned()), onclick: () => pinPlan(!planPinned()),
  title: planPinned() ? 'Unpin: the plan stays in the chat, not at the top' : 'Pin: keep the plan at the top of the chat' }, pinIcon());

function paintPlan() {
  const p = S.st.plan, box = $('#plan');
  if (!p) { keyed(box, 'none', () => []); paintNow(); return; }
  // a new version, or a yes: folded again; a plan waiting for a typed yes (not an ai_sloth card) opens so it is read first
  const planKey = `${p.version} ${!!p.agreed}`;
  if (S.planKey !== planKey) Object.assign(S, { planKey, planOpen: !p.agreed && !S.st.sloth, planSince: Date.now() });
  if (!planPinned()) { keyed(box, 'unpinned', () => []); paintNow(); return; }
  keyed(box, [p, S.st.sloth, S.planOpen], () => planParts(p, S.planOpen, () => { S.planOpen = !S.planOpen; paintPlan(); }, true));
  paintNow();  // the bar was drawn again, or pinned or unpinned: what runs now moves with it
}

// A plan's message in the chat. An earlier version shows what was planned then, and that a later one replaced it.
function paintPlanRow(r) {
  const p = S.st.plans.find((v) => v.version === r.it.version);
  if (!p) return;
  const open = !!S.planRowOpen[p.version], current = p.version === S.st.plan?.version;
  const toggle = () => { S.planRowOpen[p.version] = !open; paintPlanRow(r); };
  keyed(r.el, [p, S.st.sloth, open, current, planPinned()], () => (current && planPinned() && !open
    ? h('div', { class: 'plan-line' }, h('button', { class: 'plan-head plan-marker', 'aria-expanded': 'false', title: 'The plan is pinned at the top. Click to open it here too', onclick: toggle },
      h('span', { class: 'rule' }), h('span', { class: 'eyebrow', text: `PLAN v${p.version}` }), h("span", { text: `written ${hm(r.it.at)} · pinned at the top` }), h('span', { class: 'rule' })), pinButton())
    : planParts(p, open, toggle, current)));
}

// One plan as its line and, opened, its lead and table. `current`: the version in force (it can wait for a yes, it
// shows how far each row got, and it can be pinned).
function planParts(p, open, toggle, current) {
  const live = current && p.agreed;
  const n = p.rows.length, steps = p.rows.map((_, i) => (live && p.steps?.[i]) || { step: 'planned', latest: '' });
  const done = steps.filter((x) => x.step === 'done').length;
  const at = steps.findIndex((x) => x.step === 'building' || x.step === 'testing');
  const now = at >= 0 ? at : steps.findIndex((x) => x.step !== 'done');
  const track = (step, cls) => h('span', { class: `track ${cls}`, 'aria-hidden': 'true' },
    TRACK.slice(1).map((t, k) => h('span', { class: step === 'done' || TRACK.indexOf(step) > k + 1 ? 'seg on' : TRACK.indexOf(step) === k + 1 ? 'seg at' : 'seg' })));
  const labels = ['What changes', 'Why', 'What else it changes'], cols = Math.max(0, ...p.rows.map((r) => r.length));
  const table = !n ? null : h('div', { class: 'table-scroll md' }, h('table', {},
    h('thead', {}, h('tr', {}, h('th', { text: '#' }), labels.slice(0, cols).map((l) => h('th', { text: l })),
      live ? [h('th', { text: 'Progress' }), h('th', { text: 'Step' }), h('th', { text: 'Latest' })] : null)),
    h('tbody', {}, p.rows.map((cells, i) => {
      const why = p.details[i + 1], st = steps[i];
      const row = h('tr', { class: why ? 'plan-row' : '', title: why ? 'Click for why' : null, tabindex: why ? 0 : null, onclick: () => {
        if (!why) return;
        if (row.nextSibling?.classList?.contains('plan-why')) row.nextSibling.remove();
        else row.after(h('tr', { class: 'plan-why' }, h('td', {}), h('td', { colspan: cells.length + (live ? 3 : 0), text: why })));
      } }, h('td', { text: String(i + 1) }), cells.map((c) => h('td', { text: c })),
      live ? [h('td', {}, track(st.step, 'row-track')), h('td', { class: STEP[st.step][1], text: STEP[st.step][0] }), h('td', { class: 'latest', text: st.latest })] : null);
      return row;
    }))));
  const name = (i) => `${(p.rows[i][0] || '').replace(/\s+/g, ' ').slice(0, 60)} (${i + 1})`;
  const head = h('button', { class: `plan-head${!current ? '' : p.agreed ? ' approved' : ' waits'}`, 'aria-expanded': String(!!open),
    title: open ? 'Fold the plan' : 'Open the plan and every change', onclick: toggle },
  h('span', { class: 'arrow', text: '▸' }), h('span', { class: 'eyebrow', text: `PLAN v${p.version}` }),
  p.agreed ? h('span', { class: 'ok', text: `✓ agreed ${hm(p.agreed)}` })
    : current ? h('span', { class: 'wait', text: S.st.sloth ? '⏳ waits for your Approve' : '⏳ waits for your yes' })
      : h('span', { class: 'agreed', text: 'not approved' }),
  h('span', { class: 'sep', text: '·' }),
  live && n ? [track(null, 'bar'), h('span', { class: 'count', text: `${done} of ${n} done` })]
    : h('span', { class: 'count', text: plural(n, 'change') }),
  !open && live && now >= 0 ? [h('span', { class: 'sep', text: '·' }), h('span', { class: 'piece', text: name(now) }),
    h('span', { class: STEP[steps[now].step][1], text: STEP[steps[now].step][0] }),
    steps[now].latest ? h('span', { class: 'latest', text: `— ${steps[now].latest}` }) : null] : null,
  current && !p.agreed && !open ? [h('span', { class: 'sep', text: '·' }), h('span', { class: 'latest', text: 'nothing is built until you approve' })] : null,
  !current ? [h('span', { class: 'sep', text: '·' }), h('span', { class: 'latest', text: `replaced by version ${S.st.plan.version}` })] : null,
  current ? h('span', { class: 'plan-now' }) : null);
  if (live && n) head.querySelector('.bar').replaceChildren(...steps.map((x) => h('span', { class: `seg ${x.step}` })));
  return [h('div', { class: 'plan-line' }, head, current ? pinButton() : null), open ? h('div', { class: 'plan-detail' }, h('div', { class: 'md' }, md(p.lead)),
    n ? h('div', { class: 'plan-hint', text: 'Changes · click a row for why' }) : null, table) : null];
}

// ---- the chat: notes and the user's own lines, in time order ---------------------------------------------------
const itemKey = (it) => (it.type === 'plan' ? `plan|${it.at}|${it.version}` : it.type === 'card' ? `card|${it.at}|${it.card}|${it.version}`
  : `${it.type}|${it.at}|${it.type === 'you' ? it.text : `${it.title}|${it.body.length}`}|${(it.files || []).length}`);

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

// One chat row: {el, head}. `head` is a note's title line, repainted when its question is answered.
function buildItem(it) {
  if (it.type === 'you') {
    return { el: h('div', { class: 'item you' }, it.files?.length ? thumbs(it.files) : null, it.text ? h('div', { class: 'bubble', text: it.text }) : null) };
  }
  if (it.type === 'card') return buildCardRow();
  if (it.type === 'plan') return { planRow: true, el: h('div', { class: 'item plan-item' }) };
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

// ---- approval cards: one exact action, shown word for word; it runs only for what the user approved ------------
const kv = (k, v) => h('div', { class: 'kv' }, h('span', { class: 'k', text: k }), h('span', { text: String(v ?? '') }));
const boxed = (label, text) => [h('span', { class: 'label', text: label }), h('pre', { text: String(text ?? '') })];

function filesTable(files) {
  const row = (f) => h('tr', {}, h('td', { text: f.path }), h('td', { class: 'plus', text: `+${f.add}` }), h('td', { class: 'minus', text: `−${f.del}` }));
  const body = h('tbody', {}, files.slice(0, 8).map(row));
  const more = files.length > 8 && h('button', { class: 'link', text: `and ${files.length - 8} more files`, onclick: () => { body.replaceChildren(...files.map(row)); more.remove(); } });
  return [h('div', { class: 'table-scroll md' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', { text: plural(files.length, 'file') }), h('th', { text: 'added' }), h('th', { text: 'removed' }))), body)), more];
}

function exactBlock(c) {
  const e = c.exact || {};
  if (c.kind === 'implement') {
    // what is being approved, in the plan's own words: each change, why it is needed, what else it touches
    return [h('div', { class: 'table-scroll md' }, h('table', {},
      h('thead', {}, h('tr', {}, h('th', { text: '#' }), h('th', { text: 'What changes' }), h('th', { text: 'Why' }), h('th', { text: 'What else it changes' }))),
      h('tbody', {}, (e.areas || []).map((a, i) => h('tr', {}, h('td', { text: String(i + 1) }), h('td', { text: a.change }), h('td', { text: a.why || '' }), h('td', { text: a.also || 'Nothing else' })))))),
    h('span', { class: 'label', text: `This is plan version ${e.plan_version}${e.point ? `, point ${e.point}` : ''}. A later change to the plan needs a new approval.` })];
  }
  if (c.kind === 'commit') return [kv('Repository', e.repo), kv('Branch', e.branch), boxed('The commit message, exactly', e.message), filesTable(e.files || [])];
  if (c.kind === 'push') return [kv('Repository', e.repo), kv('Pushed to', `${e.remote} / ${e.branch}`), kv('Commit', e.commit)];
  if (c.kind === 'linear-comment') return [kv('Issue', `${e.issue} · ${e.issue_title}`), kv('Posted from', e.account), boxed('The comment, exactly', e.body)];
  if (c.kind === 'slack-message') return [kv('Sent to', e.channel_name), kv('Sent from', e.account), e.thread_ts ? kv('In the thread', e.thread_ts) : null, boxed('The message, exactly', e.text)];
  return [];
}

function cardBody(c) {
  if (c.invalid) return [h('div', { class: 'ap-why', text: 'This card is not a valid card (its file was changed or is damaged), so it cannot be answered.' })];
  const part = (label, lines, tag) => (lines?.length ? h('div', { class: 'ap-part' }, h('span', { class: 'label', text: label }), h(tag, {}, lines.map((l) => h('li', { text: l })))) : null);
  return [h('div', { class: 'ap-why', text: c.why }), part('What will happen', c.what_will_happen, 'ol'),
    part('What else changes', c.what_else_changes?.length ? c.what_else_changes : ['Nothing else'], 'ul'),
    part('After you approve, you will be asked', c.after_approve_you_will_be_asked, 'ul'),
    h('div', { class: 'ap-exact' }, exactBlock(c))];
}

// A card's row in the chat: its title and where it stands; a click opens what exactly was (or will be) done.
function buildCardRow() {
  const details = h('div', { class: 'ap-details', hidden: true });
  const head = h('div', { class: 'ap-head', role: 'button', tabindex: 0, title: 'Click to see exactly what this card covers',
    onclick: () => { details.hidden = !details.hidden; } },
  h('span', { class: 'dot' }), h('span', { class: 'pill approval', text: 'Approval' }), h('span', { class: 'title' }), h('span', { class: 'right' }));
  return { cardRow: { head, details }, el: h('div', { class: 'item card-row' }, head, details) };
}

function paintCardRow({ el, it, cardRow: { head, details } }) {
  const versions = S.st.cards.filter((c) => c.id === it.card), c = versions.find((x) => x.version === it.version);
  const state = c ? c.state : 'invalid', [mark, words] = CARD_STATES[state];
  el.className = `item card-row state-${state}`;
  head.children[0].textContent = mark;
  head.children[2].textContent = c?.title || `card ${it.card}`;
  head.children[3].className = `right st-${state}`;
  head.children[3].textContent = `card ${it.card} · version ${it.version} · ${state === 'replaced' ? `Replaced by version ${Math.max(...versions.map((x) => x.version))}` : words}`
    + (c?.answered_at ? ` ${hm(c.answered_at)}` : '') + (c?.auto ? ' · automatic (vibe mode)' : '');
  keyed(details, c || 'gone', () => (c ? cardBody(c) : h('div', { class: 'ap-why', text: 'This card is no longer in the task\'s folder.' })));
}

// ---- hands-on and vibe mode: the chip in the footer, and the warning the user agrees to ---------------------------
const KIND_WORDS = { implement: 'start of work on a plan', commit: 'commit', push: 'push', 'linear-comment': 'Linear comment', 'slack-message': 'Slack message' };

function paintMode() {
  const chip = $('#mode-chip'), m = S.mode;
  chip.textContent = m.vibe ? `VIBE MODE${m.always.length ? ` · ${m.always.length} always` : ''}` : 'HANDS-ON';
  chip.classList.toggle('vibe', m.vibe);
  chip.title = m.vibe ? `Vibe mode since ${hm(m.agreed_at)}. Approved always: ${m.always.map((k) => KIND_WORDS[k]).join(', ') || 'nothing yet'}. Click to switch back to hands-on`
    : 'Hands-on: every approval is yours. Click to read about vibe mode';
  chip.setAttribute('aria-label', m.vibe ? 'Vibe mode is on. Switch back to hands-on' : 'Hands-on. Read about vibe mode');
}

async function setMode(on, agreed) {
  const r = await api.mode.set(on, agreed);
  S.mode = { vibe: r.vibe, agreed_at: r.agreed_at, always: r.always };
  status(`${r.ok ? '✓' : '✗'} ${r.status}`, r.ok ? 'ok' : 'bad');
  toggleMode(false);
  paintMode();
  if (S.st) paintCard();
}

function toggleMode(show) {
  const box = $('#mode');
  box.hidden = !(show ?? box.hidden);
  if (box.hidden) { msg.focus(); return; }
  const perms = S.st?.permissions || {}, each = Object.keys(KIND_WORDS).filter((k) => perms[k] === 'ask-each-time'), never = Object.keys(KIND_WORDS).filter((k) => perms[k] === 'deny');
  const said = (list) => list.map((k) => KIND_WORDS[k]).join(', ');
  keyed($('#mode-box'), [S.mode, perms, Date.now()], () => (S.mode.vibe ? [
    h('h2', { text: 'Vibe mode is on' }),
    h('div', { text: `Since ${hm(S.mode.agreed_at)}. Approved always in this run: ${said(S.mode.always) || 'nothing yet'}.` }),
    h('div', { text: 'Switching back takes effect at once: every card waits for your own click again.' }),
    h('div', { class: 'ap-buttons' }, h('button', { class: 'stay', 'data-mode': 'hands-on', text: 'Switch back to hands-on', onclick: () => setMode(false) }),
      h('button', { class: 'stay', text: 'Stay in vibe mode', onclick: () => toggleMode(false) })),
  ] : (() => {
    const tick = h('input', { type: 'checkbox', id: 'mode-agree' });
    const go = h('button', { class: 'go', 'data-mode': 'vibe', disabled: true, text: 'Switch to vibe mode', onclick: () => setMode(true, tick.checked) });
    tick.addEventListener('change', () => { go.disabled = !tick.checked; });
    return [
      h('h2', { text: 'Switch to vibe mode?' }),
      h('div', {}, h('span', { class: 'label', text: 'Hands-on (now): ' }), 'the team asks you before it starts work on a plan, commits, pushes, or posts anything. Nothing of that happens without your own click, every time.'),
      h('div', {}, h('span', { class: 'label', text: 'Vibe mode: ' }), 'each card gets one more answer, "Approve always". After you choose it for one kind of thing (a commit, a Slack message), the team does that kind of thing without asking again.'),
      h('div', { class: 'risk' }, h('div', { text: 'What you take on:' }), h('ul', {},
        h('li', { text: 'Work you have not read can be built, committed, pushed and sent. A mistake is then found later, by you or by someone else.' }),
        h('li', { text: 'A message or a comment sent in your name cannot be taken back.' }),
        h('li', { text: 'People trust work less when they learn afterwards that nobody checked it than when they are told up front.' }))),
      h('div', {}, h('span', { class: 'label', text: 'What stays as it is: ' }), `a push to a repository's main branch is asked every time. Environment files stay closed. Every automatic approval shows in the chat, marked "automatic".${each.length ? ` This task's permissions ask every time for: ${said(each)}.` : ''}${never.length ? ` Not allowed at all in this task: ${said(never)}.` : ''}`),
      h('div', {}, h('span', { class: 'label', text: 'It ends ' }), 'when you switch back, when the task is restarted, or when this window closes. A restarted task is hands-on again.'),
      h('label', { class: 'agree' }, tick, h('span', { text: 'I have read this, and I agree that the team may act without asking me for each kind of thing I approve always.' })),
      h('div', { class: 'ap-buttons' }, go, h('button', { class: 'stay', 'data-mode': 'stay', text: 'Stay hands-on', onclick: () => toggleMode(false) })),
    ];
  })()));
  $('#mode-box').focus();
}

const CONFIRM = {
  push: (e) => `Push this commit to ${e.remote} / ${e.branch}?`,
  'linear-comment': (e) => `Post this comment on ${e.issue} from your own Linear account?`,
  'slack-message': (e) => `Send this message to ${e.channel_name} from your own Slack account?`,
};

// The card waiting for the user, pinned above the input. Approve, Change or Reject; what leaves this machine asks once more.
function paintCard() {
  const box = $('#card'), all = waitingCards(), c = all[0];
  box.hidden = !c || S.view !== 'chat';
  const key = c ? `${c.id}.${c.version}.${c.hash}` : null;
  if (S.cardKey !== key) Object.assign(S, { cardKey: key, cardSince: Date.now(), cardMode: null });
  if (!c) return;
  const mode = (m) => () => { S.cardMode = m; paintCard(); $('#card-text')?.focus(); };
  const mayAlways = S.mode.vibe && !c.invalid && S.st.permissions?.[c.kind] === 'ask';
  if (mayAlways && S.mode.always.includes(c.kind) && !S.autoTried[key]) {  // the user approved this kind always: once per card, no click
    S.autoTried[key] = true;
    api.cardAuto(c.id, c.version, c.hash).then(async (r) => {
      status(`${r.ok ? '✓' : '✗'} ${r.error || r.status}`, r.ok ? 'ok' : 'bad');
      if (r.ok) await refreshState(true);
    });
  }
  const input = (placeholder) => h('textarea', { class: 'ap-input', id: 'card-text', rows: 2, placeholder });
  keyed(box, [c, S.cardMode, all.length, mayAlways], () => [
    h('div', { class: 'ap-head' }, h('span', { class: 'pill approval', text: 'Approval' }), h('span', { class: 'title', text: c.title }),
      h('span', { class: 'right', text: `card ${c.id} · version ${c.version} · ${c.scope}${all.length > 1 ? ` · ${all.length - 1} more after this` : ''}` })),
    cardBody(c),
    c.invalid ? null
      : S.cardMode === 'always' ? [h('div', { class: 'ap-confirm', text: `Approve this one, and every later ${KIND_WORDS[c.kind]} of this task without asking, until the task is restarted or you switch back to hands-on?` }),
        h('div', { class: 'ap-buttons' }, h('button', { class: 'always', 'data-answer': 'always', text: 'Yes, approve always', onclick: () => answerCard(c, 'always') }), h('button', { text: 'Back', onclick: mode(null) }))]
      : S.cardMode === 'confirm' ? [h('div', { class: 'ap-confirm', text: CONFIRM[c.kind](c.exact) }),
        h('div', { class: 'ap-buttons' }, h('button', { class: 'approve', 'data-answer': 'approve', text: 'Confirm', onclick: () => answerCard(c, 'approve') }), h('button', { text: 'Back', onclick: mode(null) }))]
        : S.cardMode === 'change' ? [input('What should change? Your words go to the coordinator, which must show a new version.'),
          h('div', { class: 'ap-buttons' }, h('button', { 'data-answer': 'change', text: 'Send the change', onclick: () => answerCard(c, 'change') }), h('button', { text: 'Back', onclick: mode(null) }))]
          : S.cardMode === 'reject' ? [input('Why not? (you can leave this empty)'),
            h('div', { class: 'ap-buttons' }, h('button', { class: 'reject', 'data-answer': 'reject', text: 'Reject', onclick: () => answerCard(c, 'reject') }), h('button', { text: 'Back', onclick: mode(null) }))]
            : h('div', { class: 'ap-buttons' },
              h('button', { class: 'approve', 'data-step': 'approve', text: mayAlways ? 'Approve this once' : 'Approve', onclick: () => (c.confirm ? mode('confirm')() : answerCard(c, 'approve')) }),
              mayAlways ? h('button', { class: 'always', 'data-step': 'always', text: 'Approve always', title: 'Vibe mode: approve this, and later cards of this kind without asking', onclick: mode('always') }) : null,
              h('button', { 'data-step': 'change', text: 'Change', onclick: mode('change') }), h('button', { class: 'reject', 'data-step': 'reject', text: 'Reject', onclick: mode('reject') }),
              h('span', { class: 'hint', text: 'nothing happens until you choose' })),
  ]);
}

async function answerCard(c, choice) {
  if (Date.now() - S.cardSince < SETTLE_MS) return;  // the card appeared this instant: a click already on its way is not an answer
  const text = $('#card-text')?.value || '';
  const r = choice === 'always' ? await api.cardAlways(c.id, c.version, c.hash) : await api.call('card_answer', { id: c.id, version: c.version, hash: c.hash, choice, text });
  status(`${r.ok ? '✓' : '✗'} ${r.error || r.status}`, r.ok ? 'ok' : 'bad');
  if (r.ok) { S.cardMode = null; await refreshState(true); }
}

function paintPad() {
  const pad = S.st.pad, words = S.st.words || [];
  foldSum('pad', pad.length ? plural(pad.length, 'note') : '');
  keyed($('#grp-pad'), [pad.map((e) => [e.id, e.title, e.by, !!e.source]), words.length], () => (pad.length ? [...pad].reverse().map((e) => h('button', { class: 'row pad-row', 'data-pad': e.id, title: e.title },
    h('span', { class: 'grow', text: e.title }), h('span', { class: 'right', text: e.source ? `pinned · ${e.by}` : e.by })))
    : []).concat(words.length ? h('button', { class: 'row pad-row', 'data-pad': 'words', title: 'What each of the team\'s own words means in this task' },
    h('span', { class: 'grow', text: 'Words used in this task' }), h('span', { class: 'right', text: plural(words.length, 'word') })) : []), true);
  paintPadView();
}

// The notepad page shows one entry: its heading at the top, its content below. Which one: the entry picked in the
// side bar (lit there), else the newest; the task's word list is one more entry.
function padShown() {
  const pad = S.st?.pad || [], words = S.st?.words || [];
  if (S.padId === 'words' && words.length) return { id: 'words' };
  return pad.find((e) => e.id === S.padId) || pad.at(-1) || (words.length ? { id: 'words' } : null);
}

function paintPadView() {
  const words = S.st?.words || [], cell = (t) => String(t).replaceAll('|', '/'), e = padShown();
  S.padId = e ? e.id : null;
  $('#pad-title').textContent = !e ? 'Notepad' : e.id === 'words' ? 'Words used in this task' : e.title;
  $('#pad-sub').textContent = !e ? '' : e.id === 'words' ? plural(words.length, 'word')
    : `${e.by} · ${hm(e.at)}${e.source ? ' · pinned from the chat' : ''}${e.edited ? ` · changed ${hm(e.edited)}` : ''}`;
  const padFresh = keyed($('#pad-body'), [e, S.padAsk, e?.id === 'words' ? words : null], () => (!e
    ? h('div', { class: 'empty', text: 'Nothing on the notepad yet. Use + beside Notepad in the side bar, or "pin" on a note in the chat. Sessions can write here too.' })
    : e.id === 'words' ? h('div', { class: 'pad-entry open', 'data-entry': 'words' },
      h('div', { class: 'pad-text md' }, md(`| Word | What it means in this task |\n|---|---|\n${words.map((w) => `| ${cell(w.term)} | ${cell(w.meaning)} |`).join('\n')}`)))
      : h('div', { class: 'pad-entry open', 'data-entry': e.id },
        h('div', { class: 'pad-text md' }, md(e.text), e.files?.length ? thumbs(e.files) : null))));
  // what can be done with the note sits on its top line, always in view: edit, copy, delete (delete asks first)
  keyed($('#pad-actions'), [e?.id, S.padAsk], () => (!e || e.id === 'words' ? []
    : S.padAsk === e.id ? [h('span', { class: 'ask', text: 'Delete this note?' }), h('button', { 'data-remove': e.id, text: 'yes' }), h('button', { 'data-keep': e.id, text: 'no' })]
      : [iconBtn('edit', { 'data-edit': e.id }, 'Edit this note'), iconBtn('copy', { 'data-copy': e.id }, 'Copy this note'), iconBtn('trash', { 'data-ask': e.id }, 'Delete this note')]));
  if (padFresh) S.finds?.pad.run();  // the text on the page changed: find again in what shows now
  for (const r of document.querySelectorAll('#grp-pad .pad-row')) r.classList.toggle('current', S.view === 'pad' && r.dataset.pad === S.padId);
}

function showPad(id) {
  if (id) S.padId = id;
  go('pad');
  $('#pad-body').scrollTop = 0;
}

async function onPadClick(e) {
  const d = e.target.closest('button')?.dataset || {};
  if (d.edit) return togglePadNew(true, S.st.pad.find((x) => x.id === d.edit));
  if (d.copy) { api.copy(S.st.pad.find((x) => x.id === d.copy)?.text || ''); return status('✓ Copied.', 'ok'); }
  if (d.remove) { const r = await api.call('pad_remove', { id: d.remove }); status(`${r.ok ? '✓' : '✗'} ${r.error || r.status}`, r.ok ? 'ok' : 'bad'); }
  if (d.ask || d.keep || d.remove) { S.padAsk = d.ask || null; paintPadView(); if (d.remove) await refreshState(true); }
  return null;
}

// "pin" on a note in the chat: the note as it is goes on the notepad; pinned already: open it there.
async function pinNote(at) {
  const row = S.rows.find((r) => r.it.type === 'note' && r.it.at === at), kept = S.st.pad.find((e) => e.source?.note === at);
  if (kept) return showPad(kept.id);
  if (!row) return null;
  const r = await api.call('pad_add', { title: row.it.title, text: row.it.body.replace(/\[([^\]]+)\]\(term:\d+\)/g, '$1'), source: { note: at } });
  status(`${r.ok ? '✓' : '✗'} ${r.error || r.status}`, r.ok ? 'ok' : 'bad');
  return r.ok && refreshState(true);
}

// "+" on the notepad: its page opens with a place to write or paste anything (text, markdown, pictures, files).
function togglePadNew(show, entry = null) {  // entry: change that one instead of writing a new one
  if (show && S.view !== 'pad') go('pad');
  $('#pad-box').hidden = !show;
  $('#pad-body').hidden = show && !!entry;  // the entry being changed is in the box: not shown twice
  S.padEdit = show && entry ? entry.id : null;
  $('#pad-save').textContent = S.padEdit ? 'Save the change' : 'Save on the notepad';
  if (!show) return;
  $('#pad-new-title').value = entry ? entry.title : '';
  $('#pad-new-text').value = entry ? entry.text : '';
  $('#pad-error').textContent = '';
  S.padFiles = [];
  paintPadFiles();
  $('#pad-new-text').focus();
}

function paintPadFiles() {
  $('#pad-files').replaceChildren(...S.padFiles.map((f) => h('div', { class: 'chip' },
    f.kind === 'image' ? h('img', { src: f.url, alt: '' }) : h('span', { class: 'icon', text: '▤' }),
    h('span', {}, h('div', { class: 'chip-name', title: f.name, text: f.name }), h('div', { class: 'chip-kind', text: f.kind })),
    h('button', { type: 'button', class: 'remove', 'aria-label': `Remove ${f.name}`, text: '×',
      onclick: () => { S.padFiles = S.padFiles.filter((x) => x !== f); api.removeAttachment(f.path); paintPadFiles(); } }))));
}

// Pictures and files pasted or dropped into the notepad page are kept with the note; pasted text goes in as text.
async function padTakeFiles(files) {
  for (const f of files) {
    const src = api.pathOf(f), name = f.name || `pasted.${(f.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`;
    const saved = src ? await api.attachPath(src) : await api.attachBytes(name, await f.arrayBuffer());
    if (saved?.error) $('#pad-error').textContent = saved.error;
    else S.padFiles.push(saved);
  }
  paintPadFiles();
}

async function savePad(e) {
  e.preventDefault();
  const r = S.padEdit ? await api.call('pad_edit', { id: S.padEdit, title: $('#pad-new-title').value, text: $('#pad-new-text').value })
    : await api.call('pad_add', { title: $('#pad-new-title').value, text: $('#pad-new-text').value,
      files: S.padFiles.map(({ path: p, name, kind }) => ({ path: p, name, kind })) });
  if (!r.ok) { $('#pad-error').textContent = r.error || r.status; return; }
  S.padFiles = [];
  togglePadNew(false);
  status(`✓ ${r.status}`, 'ok');
  S.padId = r.id;
  await refreshState(true);
}

function paintItems() {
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
    else $('#new-hint').hidden = false;
  }
  S.rows.forEach((r) => (r.head ? paintHead(r) : r.planRow ? paintPlanRow(r) : r.cardRow && paintCardRow(r)));
  paintStep();
}

// The chat stays at its newest line until the user scrolls up; then new notes wait behind a hint.
function toBottom() {
  const chat = $('#chat');
  S.stick = true;
  chat.scrollTop = chat.scrollHeight;
  $('#new-hint').hidden = true;
}

// A question that waits is answered in its own message: the choices it offers (one, or several) and a box to type in.
// It is not repeated anywhere else; a plain reply in the message box still answers the newest one.
function paintAnswer(slot, q, a) {
  keyed(slot, a ? [q, a.answer] : 'none', () => (!a ? [] : h('div', { class: 'answer-form', 'data-q': String(q) },
    h('div', { class: 'eyebrow', text: 'YOUR ANSWER' }),
    a.answer.choices.length ? h('div', { class: 'ask-choices' }, a.answer.choices.map((c) => h('label', { class: 'ask-choice' },
      h('input', { type: a.answer.type === 'many' ? 'checkbox' : 'radio', name: `ask-${q}`, value: c }), h('span', { text: c })))) : null,
    h('div', { class: 'ask-row' },
      h('textarea', { class: 'ap-input ask-text', rows: 1, 'aria-label': `Your answer to question ${q}`,
        placeholder: a.answer.choices.length ? 'Add a note to your answer (optional)' : 'Type your answer here',
        onkeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!e.repeat) answerQuestion(q); } } }),
      h('button', { class: 'ask-send', text: 'Send answer', onclick: () => answerQuestion(q) })))));
}

function paintAsk() { $('#ask').hidden = true; }  // the pinned copy is gone: the question's own message holds the answer form

async function answerQuestion(q) {
  const form = document.querySelector(`#items .answer-form[data-q="${q}"]`);
  if (!form) return;
  const picked = [...form.querySelectorAll('.ask-choice input:checked')].map((i) => i.value);
  const r = await api.call('answer_question', { q, picked, text: form.querySelector('.ask-text').value });
  status(`${r.ok ? '✓' : '✗'} ${r.error || r.status}`, r.ok ? 'ok' : 'bad');
  if (r.ok) { await refreshState(true); toBottom(); refreshTeam(); msg.focus(); }
}

function paintState() {
  paintTop();
  paintMode();
  paintSideBar();
  paintStages();
  paintPlan();
  paintItems();
  paintCard();
  paintAsk();
  paintPad();
  paintComposer();
}

// ---- the side bar: changes and the team ------------------------------------------------------------------------
// The changes arrive as the rows of the tree (talk.py tree_rows): a repository, its folders, its files.
function paintChanges() {
  const rows = S.team.changes;
  const files = (rows || []).filter((r) => r[0] === 'file');
  document.querySelector('.group[data-group="changes"]').hidden = !files.length;  // no changed file: nothing to open, so no group
  const sum = (i) => files.reduce((n, f) => n + (/^\d+$/.test(f[i]) ? Number(f[i]) : 0), 0);
  foldSum('changes', `${plural(files.length, 'file')} · +${sum(4)} −${sum(5)}`);
  keyed($('#grp-changes'), rows, () => (rows || []).map(([kind, ...r]) => {
    if (kind === 'repo') return h('div', { class: 'row repo' }, h('span', { class: 'arrow open', text: '›' }), h('span', { class: 'grow', text: r[0] }), h('span', { class: 'right', text: plural(r[1], 'file') }));
    if (kind === 'folder') return h('div', { class: 'row folder', style: { paddingLeft: `${22 + r[1] * 14}px` } }, h('span', { class: 'arrow open', text: '›' }), h('span', { class: 'grow', text: r[0] }));
    const [repo, file, letter, add, rem, depth] = r;
    return h('button', { class: 'row file', 'data-file': `${repo}\n${file}`, 'data-repo': repo, 'data-path': file, 'data-letter': letter,
      title: file, style: { paddingLeft: `${22 + depth * 14}px` } },
    h('span', { class: `letter ${letter}`, text: letter }), h('span', { class: 'grow', text: file.split('/').pop() }),
    h('span', { class: 'right plus', text: `+${add}` }), h('span', { class: 'minus', text: `−${rem}` }));
  }), true);
}

function paintCards() {
  const team = S.team.team, states = Object.values(team).map((m) => m.state);
  foldSum('team', Object.keys(STATES).filter((s) => states.includes(s)).map((s) => `${states.filter((x) => x === s).length} ${STATES[s][1]}`).join(' · '));
  // The three sessions sit side by side at one level, set in under the Team title. A line opens that session's own
  // terminal. Under a session, as a small tree: the helper agents it started and its Agent Smith chat.
  keyed($('#grp-team'), [team, prefs.foldedRoles], () => Object.entries(team).map(([role, m]) => h('div', { class: `member state-${m.state}${prefs.foldedRoles[role] ? ' folded' : ''}` },
    h('div', { class: 'member-line' },
      m.helpers.length || m.smith ? h('button', { class: 'twist', 'data-twist': role, 'aria-label': `Show or hide the ${role}'s own agents`, text: '›' }) : h('span', { class: 'twist none' }),
      h('button', { class: 'row card', 'data-role': role, title: `Open the ${role}'s terminal` }, h('span', { text: role }),
        h('span', { class: `right s-${m.state}`, text: `${STATES[m.state][1]} ${STATES[m.state][0]}` }))),
    h('div', { class: 'member-kids' },
      m.helpers.map((x, i) => h('div', { class: 'row helper' }, h('span', { class: 'tree', text: i === m.helpers.length - 1 && !m.smith ? '└' : '├' }),
        h('span', { class: 'grow', title: x.what, text: x.what }),
        h('span', { class: `right ${x.running ? 's-working' : ''}`, text: x.running ? `${x.ago || ''} ●` : 'done ○' }))),
      m.smith && h('button', { class: 'row card smith', 'data-role': role, 'data-smith': 'yes' },
        h('span', { class: 'tree', text: '└' }), h('span', { text: 'agent-smith' }), h('span', { class: 'tag', text: 'internal' }), h('span', { class: 'right', text: `${m.smith.length} asked` }))))), true);
}

function paintLinks() {
  const sections = Object.fromEntries(S.team.links), of = (name) => sections[name] || [];
  const one = Object.keys(S.team.team).length === 1;
  const named = (text, url) => (url ? link(text, url) : h('span', { class: 'none', text }));
  keyed($('#links'), S.team.links, () => {
    const lin = of('LINEAR')[0], key = lin && /\/issue\/([A-Za-z]+-\d+)/.exec(lin[1]);
    return [
      lin && named(`Linear ${key ? key[1].toUpperCase() : 'issue'}`, lin[1]),
      of('PULL REQUESTS').slice(0, 3).map(([l, u]) => named(l.startsWith('#') ? `Pull request ${l.split(' ')[0]}` : 'Pull request', u)),
      of('PULL REQUESTS').length > 3 && h('span', { title: 'Click for all of them', text: `+${of('PULL REQUESTS').length - 3} more` }),
      of('ARTIFACTS').map(([l, u]) => named(l[0].toUpperCase() + l.slice(1), u)),
      of('SERVICES').map(([l, u, up]) => h('span', {}, named(`${one && l.includes(' ') ? l.slice(l.indexOf(' ') + 1) : l} `, u),
        h('span', { class: up ? 'up' : '', text: up ? '● up' : '○ down' }))),
    ];
  });
  keyed($('#links-panel'), S.team.links, () => [h('button', { class: 'close', 'aria-label': 'Close the links', title: 'Close (esc)', text: '×', onclick: () => toggleLinks(false) }),
  ...S.team.links.filter(([, items]) => items.length).flatMap(([name, items]) => [
    h('div', { class: 'label', text: name[0] + name.slice(1).toLowerCase() }),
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
  if ($('#working-text').textContent !== said) { $('#working-text').textContent = said; $('#working').hidden = !said; }
  // What is being worked on now, with or without a plan: the working session's last hand-off, said as work (who works
  // is in the side bar). Nothing running and no plan: that, and what waits for the user. A click opens the live screen.
  const handed = rows.filter((r) => team[r.role].asked), busy = handed.find((r) => r.role !== 'coordinator') || handed[0] || rows[0], waits = (S.st?.waiting.length || 0) + waitingCards().length;
  const text = busy ? workSaid(busy.role, team[busy.role].asked) : null;
  const slot = $('#plan .plan-now');  // the pinned plan bar carries it: one bar at the top, not two
  if (slot) keyed(slot, busy ? [text] : 'none', () => (busy ? [h('span', { class: 'dot s-working', text: '●' }), `now: ${text}`] : []));
  keyed($('#now'), slot ? 'in the plan bar' : busy ? [busy.role, text, busy.mins, rows.length] : S.st?.plan ? 'none' : ['idle', waits], () => (slot ? [] : busy
    ? h('button', { class: 'now-line', 'data-role': busy.role, title: `Click for the live screen.${rows.length > 1 ? `\nAlso running: ${rows.filter((r) => r !== busy).map((r) => workSaid(r.role, team[r.role].asked)).join('; ')}` : ''}` },
      h('span', { class: 'dot s-working', text: '●' }), h('span', { class: 'eyebrow', text: 'NOW' }), h('span', { class: 'what', text }),
      rows.length > 1 ? h('span', { class: 'tag', text: `+${rows.length - 1} more` }) : null, busy.mins ? h('span', { class: 'mins', text: `${busy.mins} min` }) : null)
    : S.st?.plan ? [] : h('div', { class: 'now-line idle' }, h('span', { class: 'dot s-idle', text: '○' }), h('span', { class: 'eyebrow', text: 'NOW' }),
      h('span', { class: 'what dim', text: 'Nothing running' }),
      waits ? [h('span', { class: 'sep', text: '·' }), h('span', { class: 'wait-you', text: `${plural(waits, 'thing')} ${waits > 1 ? 'wait' : 'waits'} for you` })] : null)), true);
}

function paintTeam() {
  paintNow();
  $('#usage').textContent = S.team?.usage || '';
  const changed = JSON.stringify(S.team?.changes ?? null);  // a file was changed, added or removed: read the tree again
  if (changed !== S.changedKey) { S.changedKey = changed; S.filesTree?.refresh(); }
  paintChanges();
  if (S.st) paintSideBar();  // the Changes group shows and hides with the changed files: the first group's line follows
  paintCards();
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
  foldSum('secrets', list.length ? `${list.length} saved` : '');
  keyed($('#grp-secrets'), [list, S.secretAsk], () => [
    list.map((s) => { const key = `${s.shared ? 'all' : 'one'}:${s.name}`; return (S.secretAsk === key
      ? h('div', { class: 'row secret asking' }, h('span', { class: 'grow', text: s.shared ? `Delete ${s.name} for every task?` : `Delete ${s.name}?` }),
        h('button', { class: 'remove', 'data-remove': s.name, 'data-shared': s.shared ? 'yes' : null, text: 'yes' }), h('button', { class: 'remove', 'data-keep': s.name, text: 'no' }))
      : h('div', { class: `row secret${s.shared ? ' shared' : ''}`, title: `Saved ${hm(s.saved)}${s.shared ? ' for every task' : ''}. Sessions use it as $${s.name}` },
        secretMark(s.shared), h('span', { class: 'grow', text: s.name }),
        h('span', { class: 'right', text: hm(s.saved) }), h('button', { class: 'remove', 'aria-label': `Delete ${s.name}`, 'data-ask': key, text: '×' }))); }),
  ]);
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
  status(`✓ Saved ${name}, encrypted. Every session of ${shared ? 'every task' : 'this task'} can use it as $${name} (${r.use}).`, 'ok');
  paintSecrets();
}

async function onSecretsClick(e) {
  const d = e.target.closest('button')?.dataset || {};
  if (d.remove) { await api.removeSecret(d.remove, d.shared === 'yes'); status(`✓ Deleted the secret ${d.remove}${d.shared === 'yes' ? ' for every task' : ''}.`, 'ok'); }
  S.secretAsk = d.ask || null;
  return paintSecrets();
}

// ---- views: the chat, one file's diff, one team member -------------------------------------------------------
// The one place the main area changes: what it shows, and nothing left over from what it showed before.
function go(view, { role = null, smith = false, diff = null } = {}) {
  Object.assign(S, { view, role, smith, diff, peek: null });
  S.peekAsked++;
  for (const v of ['chat', 'diff', 'peek', 'pad', 'file', 'settings']) $(`#view-${v}`).hidden = view !== v;
  $('#composer').hidden = view === 'diff' || view === 'pad' || view === 'file' || view === 'settings';  // the message box belongs to the chat and to a team member's view
  markCurrent();
  if (view === 'diff') paintDiff();
  if (view === 'peek') (smith ? paintSmith : paintPeek)();
  closeTerm();
  if (view === 'peek' && !smith) openTerm(role);
  if (view === 'pad') paintPadView();
  if (view === 'settings') Settings.paint();
  paintPrompt();
  if (S.st) { paintAsk(); paintCard(); }
  msg.focus();
}
const back = () => go('chat');

// ---- a team member's page as a real terminal: the session itself, typed into directly -------------------------
// Until the terminal shows its first bytes (or when it cannot start, or ends) the page shows the session's screen
// as read text, as before.
function termLive(on) {
  S.termLive = on;
  $('#view-peek').classList.toggle('term-live', on);
  $('#peek-term').hidden = !on;
  if (S.view === 'peek' && !S.smith) $('#composer').hidden = on;  // typing goes into the terminal itself
  if (on) $('#peek-term').contentWindow.termFocus();
}

async function openTerm(role) {
  const frame = $('#peek-term');
  if (!frame.getAttribute('src')) {
    frame.src = 'term.html';
    await new Promise((done) => frame.addEventListener('load', done, { once: true }));
  }
  const w = frame.contentWindow;
  if (!w.termWrite || S.view !== 'peek' || S.role !== role || S.smith) return;
  w.termReset();
  w.onTermInput = (d) => api.term.input(d);
  w.onTermSize = (cols, rows) => api.term.size(cols, rows);
  w.onTermLink = (uri) => { if (/^https?:\/\//i.test(uri)) api.open(uri); };
  S.term = role;
  await api.term.open(role, ...w.termSize());
}

function closeTerm() {
  if (!S.term) return;
  S.term = null;
  termLive(false);
  api.term.close();
}

// ---- files: the task's folder as a tree (one level read at a time), and one file shown read-only ----------------
async function filesLevel(sub) {
  const r = await api.call('files_list', { sub });
  if (r.error) throw new Error(r.error);
  return r.entries;
}

function showDoc(r) {  // r: one file as read, or { error }
  const bar = $('#view-file > .view-head');
  bar.append($('#file-pin'), $('#view-file .back'));  // back home first: drawing the file replaces the line they sat on
  go('file');
  S.doc = r.error || r.binary || !r.text ? null : r;
  $('#file-pin').hidden = true;  // it shows only while some of the file's text is selected
  $('#file-pin').textContent = 'copy selection to notepad';
  if (r.error) $('#file-body').replaceChildren(h('div', { class: 'empty', text: r.error }));
  else S.fileFind = Files.view($('#file-body'), r, { onCopy: (text) => api.copy(text) });
  // one header line: the file's own line also carries "save to notepad" and the way back; the page's bar shows only when no file could be shown
  const head = $('#file-body .fv-head');
  (head || bar).append($('#file-pin'), $('#view-file .back'));
  bar.hidden = !!head;
}
const showFile = async (path) => showDoc(await api.call('files_read', { path }));

// The part of the file the user selected goes on the notepad, named after the file.
async function pinFile() {
  const f = S.doc, sel = getSelection(), picked = sel.rangeCount && $('#file-body').contains(sel.anchorNode) ? String(sel).trim() : '';
  if (!f) return;
  const say = (text) => { $('#file-pin').textContent = text; setTimeout(() => { $('#file-pin').textContent = 'copy selection to notepad'; }, 1800); };
  if (!picked) { say('select some text first'); return; }
  const r = await api.call('pad_add', { title: `From ${f.name}`, text: /\.md$/i.test(f.name) ? picked : `\`\`\`\n${picked}\n\`\`\`` });
  say(r.ok ? 'saved on the notepad' : 'not saved');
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
function diffLine(r) {
  if (!r) return h('div', { class: 'dl filler' });
  const [n, s, t] = r;
  return h('div', { class: `dl ${SIGN[s][0]}` }, h('span', { class: 'n', text: n == null ? '' : String(n) }), h('span', { class: 'sign', text: SIGN[s][1] }), h('span', { class: 't', text: t }));
}

function paintDiff() {
  const d = S.diff;
  $('#diff-path').textContent = `${d.name}/${d.path}`;
  keyed($('#diff-count'), [d.data?.add, d.data?.rem], () => (d.data ? [h('span', { class: 'plus', text: `+${d.data.add}` }), ' ', h('span', { class: 'minus', text: `−${d.data.rem}` })] : ''));
  $('#diff-one-btn').classList.toggle('on', !prefs.split);
  $('#diff-two-btn').classList.toggle('on', prefs.split);
  const body = $('#diff-body');
  body.classList.toggle('split', prefs.split && !!d.data?.one.length);
  const diffFresh = keyed(body, [d.repo, d.path, prefs.split, d.data], () => (!d.data ? h('div', { class: 'empty', text: 'Reading the change…' })
    : d.data.error ? h('div', { class: 'empty', text: `Could not read this change: ${d.data.error}` })
      : !d.data.one.length ? h('div', { class: 'empty', text: 'No change in this file against the last commit.' })
        : prefs.split ? [['Before', d.data.left], ['After', d.data.right]].map(([title, rows]) => h('div', { class: 'pane' },
          h('div', { class: 'pane-title', text: title }), h('div', { class: 'lines' }, rows.map(diffLine))))
          : h('div', { class: 'lines' }, d.data.one.map(diffLine))));
  if (diffFresh) S.finds?.diff.run();
}

function showPeek(role) {
  go('peek', { role });
  refreshPeek();
}

function screenLines(lines) {
  let style = {};
  return lines.map((l) => {
    const row = h('div', { class: 'sl' });
    if (l.includes('\x1b')) {
      const r = ansi(l, style);
      style = r.style;
      for (const s of r.spans) {
        const fg = s.inverse ? s.bg || 'var(--screen)' : s.fg, bg = s.inverse ? s.fg || 'var(--body)' : s.bg;
        row.append(h('span', { text: s.text, style: { color: fg || '', background: bg || '', fontWeight: s.bold ? '600' : '', opacity: s.dim ? '.65' : '',
          fontStyle: s.italic ? 'italic' : '', textDecoration: s.underline ? 'underline' : '' } }));
      }
    } else {
      row.textContent = l;
      row.style.color = markColour(l);
    }
    if (!row.textContent) row.textContent = ' ';
    return row;
  });
}

function infoBlocks(role) {
  const m = S.team?.team?.[role];
  const services = (S.team?.links || []).find(([n]) => n === 'SERVICES')?.[1].filter(([l]) => l.startsWith(`${role} `)) || [];
  return [
    h('div', { class: 'info-block' }, h('span', { class: 'label', text: 'Last handed' }), h('span', { text: m ? (m.asked ? m.asked[1] : 'nothing handed yet') : '…' })),
    h('div', { class: 'info-block' }, h('span', { class: 'label', text: 'Doing now' }), h('span', { text: m ? m.glimpse : '…' })),
    (m?.helpers.length > 0 || services.length > 0) && h('div', { class: 'info-block' }, m?.helpers.length ? h('span', { class: 'label', text: 'Helper agents' }) : null,
      (m?.helpers || []).map((x) => h('div', { class: 'info-line' }, h('span', { class: x.running ? 's-working' : 'plus', text: x.running ? '●' : '✓' }),
        h('span', { text: x.what }), h('span', { class: 'right', text: x.running ? x.ago || '' : 'done' }))),
      services.map(([l, , up]) => h('div', { class: 'info-line' }, h('span', { class: up ? 'plus' : 'label', text: up ? '● up' : '○ down' }), h('span', { text: l.slice(role.length + 1) })))),
  ];
}

// ---- tasks: the ones opened in this app (side bar), and all of them (the Tasks box) --------------------------
const TASK_STATES = { running: ['●', 'running', 's-working'], idle: ['○', 'idle', 's-idle'], asks: ['▲', 'asks you', 's-waiting'], stopped: ['■', 'stopped', 's-stopped'] };

async function refreshTasks() {
  const r = await api.tasks.list();
  S.tasks = r.tasks || [];
  paintTasks();
}

function paintTasks() {
  const listed = S.tasks.filter((t) => t.shown);
  keyed($('#grp-tasks'), listed.map((t) => [t.issue, t.state, t.current]), () => listed.map((t) => {
    const [mark, word, cls] = TASK_STATES[t.state] || TASK_STATES.idle;
    return h('button', { class: `row task-row${t.current ? ' current' : ''}`, 'data-task': t.issue, title: [t.title, t.cwd].filter(Boolean).join('\n') || t.id },
      h('span', { class: 'grow', text: t.id }), h('span', { class: `right ${cls}`, text: `${word} ${mark}` }));
  }), true);
  if (!$('#tasks').hidden) paintTasksBox();
}

const TASKS_A_PAGE = 6;
function paintTasksBox() {
  const pages = Math.max(1, Math.ceil(S.tasks.length / TASKS_A_PAGE));
  S.taskPage = Math.min(S.taskPage, pages - 1);
  const from = S.taskPage * TASKS_A_PAGE, onPage = S.tasks.slice(from, from + TASKS_A_PAGE);
  $('#tasks-box').classList.toggle('paged', pages > 1);  // with pages the box keeps one size, also on a short last page
  keyed($('#tasks-pages'), [S.taskPage, pages, S.tasks.length], () => (pages > 1 ? [
    h('button', { 'data-page': '-1', 'aria-label': 'The page before', disabled: S.taskPage === 0, text: '‹' }),
    `tasks ${from + 1} to ${from + onPage.length} of ${S.tasks.length}`,
    h('button', { 'data-page': '1', 'aria-label': 'The next page', disabled: S.taskPage === pages - 1, text: '›' })] : []));
  keyed($('#tasks-list'), [onPage, S.taskAsk], () => onPage.map((t) => {
    const [mark, word, cls] = TASK_STATES[t.state] || TASK_STATES.idle, act = (name, text) => h('button', { 'data-act': name, text });
    return h('div', { class: 'task-line', 'data-line': t.issue },
      h('div', { class: 'task-what' }, h('b', { text: t.id }), h('span', { class: cls, text: `${mark} ${word}` }), t.current ? h('span', { class: 'label', text: 'open here' }) : null,
        h('div', { class: 'label', text: [t.title, t.cwd].filter(Boolean).join(' · ') })),
      S.taskAsk === t.issue
        ? h('div', { class: 'task-acts ask' }, `Remove ${t.id}? Its notes, plan, attachments and saved secrets are deleted. The folder it works in is not touched.`, act('remove', 'yes'), act('keep', 'no'))
        : h('div', { class: 'task-acts' }, !t.current && act('open', 'open'), act('logs', 'logs'), t.state === 'stopped' ? iconBtn('play', { 'data-act': 'resume' }, 'Resume this task') : iconBtn('stop', { 'data-act': 'stop' }, 'Stop this task. Everything is kept'),
          !t.current && act(t.shown ? 'hide' : 'show', t.shown ? 'hide from side bar' : 'show in side bar'), !t.current && iconBtn('trash', { 'data-act': 'ask' }, 'Remove this task')));
  }));
}

function toggleTasks(show) {
  $('#tasks').hidden = !show;
  if (!show) return msg.focus();
  S.taskAsk = null;
  $('#tasks-said').textContent = '';
  paintTasksBox();
  Settings.presetChoices($('#task-presets'));  // which team the new task starts with
  $('#task-pick').focus();
  return refreshTasks();
}

const tasksSaid = (r) => { $('#tasks-said').className = r.ok ? 'ok' : 'bad'; $('#tasks-said').textContent = r.status || ''; };

async function onTasksClick(e) {
  const b = e.target.closest('button[data-act]'), issue = b?.closest('[data-line]')?.dataset.line, t = S.tasks.find((x) => x.issue === issue);
  if (!t) return null;
  const act = b.dataset.act;
  if (act === 'ask' || act === 'keep') { S.taskAsk = act === 'ask' ? issue : null; return paintTasksBox(); }
  if (act === 'open') return api.tasks.switch(issue);  // the window loads again on that task
  if (act === 'logs') {  // the coordinator's own screen, here or after the window has changed to that task
    if (t.current) { toggleTasks(false); return showPeek('coordinator'); }
    try { localStorage.setItem('sloth-open-screen', issue); } catch { /* it opens on the chat instead */ }
    return api.tasks.switch(issue);
  }
  if (act === 'hide' || act === 'show') await api.tasks.show(issue, act === 'show');
  else {
    S.taskAsk = null;
    $('#tasks-said').className = '';
    $('#tasks-said').textContent = `${t.id}: working on it…`;
    tasksSaid(await api.tasks[act](issue));
  }
  return refreshTasks();
}

async function pickTaskFolder() {
  const f = await api.tasks.pick();
  if (f) { S.newFolder = f; $('#task-folder').textContent = f; $('#task-id').focus(); }
}

async function startTask(e) {
  e.preventDefault();
  if (!S.newFolder) return tasksSaid({ ok: false, status: 'Choose the folder the task works in first.' });
  $('#tasks-said').className = '';
  $('#tasks-said').textContent = 'Starting the sessions there… this takes a few seconds.';
  const r = await api.tasks.new(S.newFolder, $('#task-id').value, Settings.pickedPreset());
  return r.ok ? null : tasksSaid(r);  // started: the window loads again on the new task
}

// A button that is only an icon: its name is in its label and its hint, never left to the picture alone.
function iconBtn(name, data, label) {
  const b = h('button', { class: 'icon-btn', 'aria-label': label, title: label, ...data });
  b.append(Files.icon(name));
  return b;
}

async function onSessionClick(e) {
  const d = e.target.closest('button')?.dataset || {};
  if (d.copyId) { api.copy(d.copyId); return status('✓ Session id copied.', 'ok'); }
  if (d.resume) { api.copy(`cd ${S.st.cwd} && claude --resume ${d.resume}`); return status('✓ Copied. Stop the session here first (a session runs in one place at a time).', 'ok'); }
  if (d.restart) S.restartAsk = { role: d.restart, model: d.model || null };
  else if (d.kill) S.restartAsk = { role: d.kill, stop: true };
  else if (d.restartNo) S.restartAsk = null;
  else if (d.restartYes && S.restartAsk) {
    const { role, model, stop } = S.restartAsk;
    S.restartAsk = null;
    status(stop ? `Stopping the ${role}…` : `Restarting the ${role}…`);
    const r = stop ? await api.stopSession(role) : await api.restartSession(role, model);
    status(`${r.ok ? '✓' : '✗'} ${r.status}`, r.ok ? 'ok' : 'bad');
    refreshTeam();
  } else return null;
  return paintPeek();
}

function paintPeek() {
  const role = S.role, m = S.team?.team?.[role];
  $('#peek-name').textContent = role;
  const st = $('#peek-state');
  st.className = m ? `s-${m.state}` : '';
  st.textContent = m ? `${STATES[m.state][0]} ${STATES[m.state][1]}` : '';
  $('#peek-mode').textContent = '';
  // on the head line: the session's id (a click copies it), the command that opens it in a terminal, and a restart
  keyed($('#peek-session'), [role, m?.session, S.restartAsk], () => (!m?.session ? [] : [
    h('button', { class: 'sid', 'data-copy-id': m.session, title: 'This session\'s id. Click to copy it', text: m.session }),
    iconBtn('copy', { 'data-resume': m.session }, 'Copy the command that opens this session in a terminal'),
    S.restartAsk?.role === role
      ? h('span', { class: 'ask' }, S.restartAsk.stop ? `Stop the ${role}? Its history is kept; restart brings it back.`
        : `Restart the ${role}${S.restartAsk.model ? ` on ${S.restartAsk.model}` : ''}? It keeps its history; work in progress is interrupted.`,
      h('button', { class: 'tiny', 'data-restart-yes': '1', text: 'yes' }), h('button', { class: 'tiny', 'data-restart-no': '1', text: 'no' }))
      : [iconBtn('restart', { 'data-restart': role }, 'Restart this session'), iconBtn('stop', { 'data-kill': role }, 'Stop this session'),
        h('span', { class: 'label', text: 'restart on' }),
        ['opus', 'sonnet', 'haiku'].map((x) => h('button', { class: 'tiny', 'data-restart': role, 'data-model': x, text: x }))]]));
  keyed($('#peek-info'), [role, m], () => infoBlocks(role));
  $('#peek-label').hidden = true;
  const box = $('#peek-screen'), follow = atBottom(box);
  const fresh = keyed(box, [role, S.peek ? S.peek.lines : null], () => (!S.peek ? h('div', { class: 'label', text: 'Reading its screen…' })
    : S.peek.lines.length ? screenLines(S.peek.lines) : h('div', { class: 'label', text: 'Nothing on its screen yet.' })));
  if (fresh && follow) box.scrollTop = box.scrollHeight;
  paintPrompt();
}

// The amber card of a session waiting at a question of its own: the question and one button per option. An answer
// is sent only on a click or the option's own number key, and only for the very question this card shows.
function paintPrompt() {
  const p = watchingSession() ? S.peek?.prompt : null, card = $('#prompt-card'), role = S.role;
  card.hidden = !p;
  if (S.promptId !== (p?.id ?? null)) Object.assign(S, { promptId: p?.id ?? null, promptSince: Date.now() });
  if (p) {
    keyed(card, [role, p], () => [
      h('div', { class: 'card-head' }, h('span', { class: 'dot', text: '●' }), h('span', { class: 'title', text: `${role} asks ${p.menu ? 'you to choose' : 'permission'}` }),
        h('span', { class: 'right', text: `your answer goes only to the ${role}` })),
      h('div', { class: 'card-text', text: p.question }),
      h('div', { class: 'choices' }, p.options.map(([n, label]) => h('button', { 'data-choice': n, onclick: () => answer(n), text: `${n} ${label}` }))),
      h('div', { class: 'card-hint', text: `or press ${p.options.map(([n]) => n).join(', ')} · nothing is sent until you choose` }),
    ]);
  }
  paintComposer();
}

async function answer(n) {
  const role = S.role, p = watchingSession() ? S.peek?.prompt : null;
  const option = p?.options.find(([k]) => k === String(n));
  if (!option || Date.now() - S.promptSince < SETTLE_MS) return;
  S.peek.prompt = null;
  S.peekAsked++;  // a screen read already on its way still shows this question: it must not bring the card back
  paintPrompt();
  const r = await api.call('answer', { role, n: option[0], prompt_id: p.id });
  status(`${r.ok ? '✓' : '✗'} ${r.error || r.status}`, r.ok ? 'ok' : 'bad');
  refreshPeek();
  refreshTeam();
}

function showSmith(role) {
  go('peek', { role, smith: true });
  const box = $('#peek-screen');
  box.scrollTop = box.scrollHeight;
}

function paintSmith() {
  const role = S.role, chat = S.team?.team?.[role]?.smith || [];
  $('#peek-name').textContent = 'agent-smith';
  $('#peek-state').className = 'tag';
  $('#peek-state').textContent = `internal · for the ${role}`;
  $('#peek-mode').textContent = 'from the saved transcript';
  $('#peek-session').replaceChildren();
  keyed($('#peek-info'), ['smith', role], () => h('span', { class: 'label', text: `Each question the ${role} asked Agent Smith, and its answer.` }));
  $('#peek-label').hidden = false;
  $('#peek-label-left').textContent = 'The chat';
  $('#peek-label-right').textContent = plural(chat.length, 'question');
  keyed($('#peek-screen'), ['smith', role, chat], () => (chat.length ? screenLines(chat.flatMap(([q, a]) => [
    ...(q.split('\n').map((l, i) => (i ? `  ${l}` : `❯ ${l}`))),
    ...((a || '… waiting for the answer').split('\n').map((l, i) => (i ? `     ${l}` : `  ⎿  ${l}`))), '']))
    : h('div', { class: 'label', text: 'No chat yet.' })));
}

// ---- the input: text, attachments, sending -------------------------------------------------------------------
function paintComposer() {
  const target = $('#target'), role = S.role, prompt = watchingSession() && !!S.peek?.prompt;
  target.hidden = S.view !== 'peek';
  target.className = prompt ? 'amber' : '';
  target.textContent = S.view !== 'peek' ? '' : S.smith ? `What you type here goes to Agent Smith through the ${role}. Esc goes back.`
    : prompt ? `▲ The ${role} waits for your choice: answer with a button above or its number key.`
      : `What you type here goes straight to the ${role}, not through the coordinator. Esc goes back.`;
  const st = S.st;
  msg.placeholder = S.view === 'peek' ? (S.smith ? 'Ask Agent Smith something' : `Message the ${role} directly`)
    : S.view === 'diff' ? 'Ask the coordinator about this change, e.g. "why line 14?"'
      : waitingCards().length ? 'Answer the card above with its buttons, or ask anything'
        : st?.plan && !st.plan.agreed && !st.sloth ? 'Type yes to agree the plan, or say what to change'
        : st?.waiting.length ? 'Reply to the question, or ask anything' : 'Tell the coordinator what you need';
}

function grow() {
  msg.style.height = 'auto';
  msg.style.height = `${Math.min(msg.scrollHeight, 180)}px`;
}

function paintTray() {
  const tray = $('#tray');
  tray.hidden = !S.attachments.length;
  tray.replaceChildren(...S.attachments.map((a) => h('div', { class: `chip${a.busy ? ' busy' : ''}` },
    a.preview ? h('img', { src: a.preview, alt: '' }) : h('span', { class: 'icon', text: a.kind === 'video' ? '▶' : a.kind === 'image' ? '▣' : '▤' }),
    h('span', {}, h('div', { class: 'chip-name', title: a.name, text: a.name }),
      h('div', { class: 'chip-kind', text: a.busy ? 'preparing…' : a.kind === 'video' ? `video · ${plural(a.frames.length, 'still')}` : a.kind })),
    h('button', { class: 'remove', 'aria-label': `Remove ${a.name}`, text: '×', onclick: () => removeAttachment(a) }))));
}

// An attachment that will not be sent: its copies in the group folder go, and so does its preview.
function discard(a) {
  a.discarded = true;
  for (const f of [a.entry, ...a.frames]) f && api.removeAttachment(f.path);
  if (a.preview?.startsWith('blob:')) URL.revokeObjectURL(a.preview);
}

function removeAttachment(a) {
  S.attachments = S.attachments.filter((x) => x !== a);
  discard(a);
  paintTray();
  msg.focus();
}

const wait = (target, event, ms) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error(`no ${event}`)), ms);
  target.addEventListener(event, () => { clearTimeout(timer); resolve(); }, { once: true });
  target.addEventListener('error', () => { clearTimeout(timer); reject(new Error('could not be read')); }, { once: true });
});

// A session cannot play a video, so up to four still pictures across its length go with it.
async function stills(blob, name) {
  const v = document.createElement('video'), out = [];
  v.muted = true;
  v.preload = 'auto';
  v.src = URL.createObjectURL(blob);
  try {
    await wait(v, 'loadeddata', 8000);
    const d = v.duration, times = Number.isFinite(d) && d > 1 ? [0.04, 0.35, 0.65, 0.95].map((f) => f * d) : [0];
    const scale = Math.min(1, 1280 / (v.videoWidth || 1280));
    const canvas = h('canvas', { width: Math.round((v.videoWidth || 1280) * scale), height: Math.round((v.videoHeight || 720) * scale) });
    for (const [i, t] of times.entries()) {
      if (i || t) { v.currentTime = t; await wait(v, 'seeked', 5000); }
      canvas.getContext('2d').drawImage(v, 0, 0, canvas.width, canvas.height);
      const jpg = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.82));
      const saved = jpg && await api.attachBytes(`${name.replace(/\.[^.]+$/, '')}-still-${i + 1}.jpg`, await jpg.arrayBuffer());
      if (saved && !saved.error) out.push(saved);
    }
  } catch (e) {  // a video this window cannot play, or a still it could not save: the video still goes, with the stills it has
    console.warn(`stills of ${name}: ${e.message}`);
  } finally { URL.revokeObjectURL(v.src); }
  return out;
}

// shortcut: a video given as a path is read into memory once for its stills; above 400 MB it goes without stills.
const MAX_STILLS_BYTES = 400 * 1024 * 1024;

async function attach(name, kindHint, save, blob) {
  const a = { name, kind: kindHint || 'file', busy: true, preview: kindHint === 'image' && blob ? URL.createObjectURL(blob) : null, entry: null, frames: [] };
  S.attachments.push(a);
  paintTray();
  try {
    const saved = await save();
    if (!saved || saved.error) throw new Error(saved?.error || 'nothing to attach');
    Object.assign(a, { entry: saved, name: saved.name, kind: kindHint || saved.kind });
    if (a.kind === 'image') a.preview = a.preview || saved.url;
    if (a.kind === 'video' && saved.size <= MAX_STILLS_BYTES) {
      a.frames = await stills(blob || await (await fetch(saved.url)).blob(), saved.name);
      a.preview = a.frames[0]?.url || null;
    }
    if (a.discarded) discard(a);  // taken back while it was being prepared: what was saved since goes too
  } catch (e) {
    S.attachments = S.attachments.filter((x) => x !== a);
    discard(a);
    status(`Not attached: ${e.message}`, 'bad');
  }
  a.busy = false;
  paintTray();
}

const kindOf = (type) => (type?.startsWith('image/') ? 'image' : type?.startsWith('video/') ? 'video' : null);
function addFiles(files) {
  for (const f of files) {
    const src = api.pathOf(f), name = f.name || `pasted.${(f.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`;
    attach(name, kindOf(f.type), async () => (src ? api.attachPath(src) : api.attachBytes(name, await f.arrayBuffer())), f);
  }
  msg.focus();
}
const addPaths = (paths) => paths.forEach((p) => attach(p.split('/').pop(), null, () => api.attachPath(p), null));

async function onPaste(e) {
  const dt = e.clipboardData, text = dt.getData('text/plain'), files = [...dt.files];
  // Cells copied from a spreadsheet, or text from some pages, also carry a picture of themselves (a file with no
  // place on disk): there the words are what was copied. A real file, or a picture alone, is an attachment.
  if (files.length && !(text && files.every((f) => !api.pathOf(f)))) { e.preventDefault(); return addFiles(files); }
  const uris = (dt.getData('text/uri-list') || text).split(/\r?\n/).map((s) => s.trim()).filter((s) => s && !s.startsWith('#'));
  if (uris.length && uris.every((u) => u.startsWith('file://'))) {  // files copied in a file manager
    e.preventDefault();
    return addPaths(uris.map((u) => decodeURIComponent(new URL(u).pathname)));
  }
  if (text) return setTimeout(grow);  // plain text: the input takes it as it is, line breaks kept
  e.preventDefault();  // a picture copied as a picture, which the page's own paste did not carry
  const saved = await api.clipboardImage();
  return saved && attach('pasted.png', 'image', async () => saved, null);
}

function remember(line) {
  if (line && S.history[S.history.length - 1] !== line) S.history.push(line);
  S.histPos = S.history.length;
}

async function submit() {
  const text = msg.value.trim();
  const role = S.view === 'peek' ? S.role : null, smith = S.view === 'peek' && S.smith;
  if (S.attachments.some((a) => a.busy)) return status('One moment: an attachment is still being prepared.');
  if (!text && !S.attachments.length) return null;
  // the plan row changed a moment ago (a new version, or it now waits): an Enter already on its way is not a yes to it
  // (not in an ai_sloth task: there a typed line never agrees a plan, only its card does)
  if (S.view === 'chat' && !S.st?.sloth && S.st?.plan && !S.st.plan.agreed && Date.now() - S.planSince < SETTLE_MS) return status('The plan just changed. Read it, then press Enter again.');
  const draft = { text: msg.value, attachments: S.attachments };
  const files = draft.attachments.map((a) => ({ path: a.entry.path, name: a.entry.name, kind: a.kind, frames: a.frames.map((f) => f.path) }));
  remember(text);
  msg.value = '';
  S.attachments = [];
  paintTray();
  grow();
  const pending = !role && $('#pending').appendChild(buildItem({ type: 'you', text, files }).el);
  if (pending) { pending.classList.add('sending'); toBottom(); }
  status(`Sending to the ${role ? (smith ? `${role} for Agent Smith` : role) : 'coordinator'}…`);
  // a yes agrees a plan only while that plan is on the screen: from a diff, no plan version goes with the line
  const r = await api.call('send', { line: text, files, role, smith, plan_version: S.view === 'chat' ? S.st?.plan?.version ?? null : null });
  if (r.ok) await refreshState(true);
  pending && pending.remove();
  if (r.ok) {
    draft.attachments.forEach((a) => a.preview?.startsWith('blob:') && URL.revokeObjectURL(a.preview));
    toBottom();
    refreshTeam();
    refreshPeek();
  } else if (!msg.value && !S.attachments.length) {  // not sent: the line and its files are back in the input
    msg.value = draft.text;
    S.attachments = draft.attachments;
    paintTray();
    grow();
  } else draft.attachments.forEach(discard);  // the user is already writing the next line: the unsent files are not kept
  return status(r.ok ? `✓ ${r.status}` : `✗ ${r.error || r.status}`, r.ok ? 'ok' : 'bad');
}

// ---- side bar, overlays, keys ---------------------------------------------------------------------------------
function toggleSide(show) {
  prefs.side = show ?? !prefs.side;
  $('#app').classList.toggle('side-hidden', !prefs.side);
  savePrefs();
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
  keyed($('#help-box'), 'help', () => [h('h2', { text: 'ai_sloth · keys' }), HELP.map(([k, d]) => [h('div', { class: 'k', text: k }), h('div', { class: 'd', text: d })])]);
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
  const roles = rolesAtPrompt();
  if (S.st?.waiting.length) {
    back();
    const row = [...S.rows].reverse().find((r) => r.head && S.st.waiting.includes(r.it.q));
    if (row) {
      row.head.scrollIntoView({ block: 'start', behavior: 'smooth' });
      row.head.classList.remove('lit');
      void row.head.offsetWidth;  // restarts the animation
      row.head.classList.add('lit');
    }
  } else if (roles.length) showPeek(roles[0]);
  else status('✓ Nothing waits for you.', 'ok');
}

function page(way) {
  const box = $({ chat: '#chat', diff: '#diff-body', peek: '#peek-screen', pad: '#pad-body' }[S.view]);
  box.scrollBy({ top: way * box.clientHeight * 0.9, behavior: 'smooth' });
}

// The box open over the window, if any. While one is open the keyboard stays inside it.
const overlay = () => ['#tasks', '#secret', '#mode', '#help', '#viewer'].map($).find((m) => !m.hidden);
function keepTabInside(e, box) {
  const stops = [...box.querySelectorAll('button, input, textarea, [tabindex="0"]')].filter((x) => !x.disabled && x.getClientRects().length);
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
  const find = { file: S.fileFind, pad: S.finds?.pad, diff: S.finds?.diff }[S.view];  // the page on screen and its own find box
  if (command && e.key.toLowerCase() === 'f' && find) { e.preventDefault(); return find.focus(); }
  if (command && e.key === ',' && !overlay()) { e.preventDefault(); return S.view === 'settings' ? back() : Settings.open(); }
  if (e.key === 'Escape') {
    if (!$('#tasks').hidden) toggleTasks(false);
    else if (!$('#secret').hidden) toggleSecret(false);
    else if (!$('#pad-box').hidden && S.view === 'pad') togglePadNew(false);
    else if (!$('#mode').hidden) toggleMode(false);
    else if (!$('#help').hidden) toggleHelp(false);
    else if (!$('#viewer').hidden) $('#viewer').hidden = true;
    else if (S.linksOpen) toggleLinks(false);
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
  msg.addEventListener('input', (e) => { grow(); if (e.isTrusted && S.statusKind === 'bad') status(''); });
  msg.addEventListener('paste', onPaste);
  $('#attach').addEventListener('click', () => $('#file').click());
  $('#file').addEventListener('change', (e) => { addFiles([...e.target.files]); e.target.value = ''; });
  $('#side-toggle').addEventListener('click', () => toggleSide());
  $('#step-chip').addEventListener('click', () => toggleSide());
  $('#bell').addEventListener('click', goWaiting);
  $('#new-hint').addEventListener('click', () => toBottom());
  $('#chat').addEventListener('scroll', () => { S.stick = atBottom($('#chat')); if (S.stick) $('#new-hint').hidden = true; });
  // the input growing, a picture loading or a note arriving changes the chat's height: stay at the newest line
  const pin = new ResizeObserver(() => S.stick && S.view === 'chat' && toBottom());
  for (const el of ['#chat', '#items', '#pending', '#working']) pin.observe($(el));
  $('#foot').addEventListener('click', (e) => { if (!e.target.closest('[data-href], #mode-chip, #settings-open') && !$('#foot').classList.contains('no-links')) toggleLinks(); });
  $('#mode-chip').addEventListener('click', () => toggleMode(true));
  $('#settings-open').addEventListener('click', (e) => { e.stopPropagation(); Settings.open(); });
  $('#mode').addEventListener('click', (e) => { if (e.target === $('#mode')) toggleMode(false); });
  $('#help').addEventListener('click', () => toggleHelp(false));
  $('#viewer').addEventListener('click', () => { $('#viewer').hidden = true; });
  $('#diff-one-btn').addEventListener('click', () => { prefs.split = false; savePrefs(); paintDiff(); });
  $('#diff-two-btn').addEventListener('click', () => { prefs.split = true; savePrefs(); paintDiff(); });
  document.querySelectorAll('.back').forEach((b) => b.addEventListener('click', back));
  for (const id of ['#secret-name', '#secret-value']) $(id).addEventListener('input', () => { $('#secret-error').textContent = ''; });  // an old refusal must not sit under a corrected name
  $('#grp-changes').addEventListener('click', (e) => { const f = e.target.closest('.file'); if (f) showDiff(f.dataset); });
  // a click on the member already open, or on any step, goes back to the chat
  $('#grp-team').addEventListener('click', (e) => {
    const twist = e.target.closest('.twist');
    if (twist) { prefs.foldedRoles[twist.dataset.twist] = !prefs.foldedRoles[twist.dataset.twist]; savePrefs(); return paintCards(); }
    const c = e.target.closest('.card');
    return c && (c.classList.contains('current') ? back : c.dataset.smith ? showSmith : showPeek)(c.dataset.role);
  });
  $('#grp-steps').addEventListener('click', onStepClick);
  $('#now').addEventListener('click', (e) => { const b = e.target.closest('[data-role]'); if (b) showPeek(b.dataset.role); });
  $('#grp-secrets').addEventListener('click', onSecretsClick);
  $('#secret-add').addEventListener('click', () => toggleSecret(true));
  $('#pad-add').addEventListener('click', () => togglePadNew(true));
  $('#grp-pad').addEventListener('click', (e) => { const r = e.target.closest('[data-pad]'); if (r) showPad(r.dataset.pad); });
  $('#pad-body').addEventListener('click', onPadClick);
  $('#pad-actions').addEventListener('click', onPadClick);
  $('#pad-box').addEventListener('submit', savePad);
  $('#pad-cancel').addEventListener('click', () => togglePadNew(false));
  $('#pad-new-text').addEventListener('paste', (e) => { const files = [...e.clipboardData.files]; if (files.length && !(e.clipboardData.getData('text/plain') && files.every((f) => !api.pathOf(f)))) { e.preventDefault(); padTakeFiles(files); } });
  $('#items').addEventListener('click', (e) => { const b = e.target.closest('[data-pin]'), c = e.target.closest('.note-picture'); if (b) pinNote(b.dataset.pin); else if (c) showChart(c); });
  $('#secret-box').addEventListener('submit', saveSecret);
  $('#secret-cancel').addEventListener('click', () => toggleSecret(false));
  $('#secret').addEventListener('mousedown', (e) => e.target === $('#secret') && toggleSecret(false));
  // the notepad page and the changes page search the same way the file page does
  S.finds = { pad: Files.finder($('#pad-body')), diff: Files.finder($('#diff-body')) };
  $('#view-pad .view-head .back').before(S.finds.pad.bar);
  $('#view-diff .view-head .back').before(S.finds.diff.bar);
  $('#file-pin').addEventListener('mousedown', (e) => e.preventDefault());  // a click on it must not drop the selection
  $('#file-pin').addEventListener('click', pinFile);
  document.addEventListener('selectionchange', () => {
    const sel = getSelection(), picked = S.view === 'file' && !!S.doc && sel.rangeCount > 0 && $('#file-body').contains(sel.anchorNode) && String(sel).trim() !== '';
    if ($('#file-pin').textContent === 'copy selection to notepad') $('#file-pin').hidden = !picked;  // its answer ("saved") stays readable for a moment
  });
  api.term.onData((bytes) => { if (!S.term) return; if (!S.termLive) termLive(true); $('#peek-term').contentWindow.termWrite(bytes); });
  api.term.onEnd(() => { if (S.term) { S.term = null; termLive(false); } });
  $('#peek-session').addEventListener('click', onSessionClick);
  S.filesTree = Files.tree($('#grp-files'), { load: filesLevel, onOpen: showFile,
    onLocked: (p) => status(`${p} is locked: it looks like a secret. It is not shown here, and no Claude session of this task may read it.`) });
  addEventListener('focus', () => S.filesTree.refresh());  // files change outside the window too
  addEventListener('focus', paintSecrets);  // the ai_sloth command or another window may have changed them
  addEventListener('focus', refreshTasks);
  $('#grp-tasks').addEventListener('click', (e) => { const r = e.target.closest('[data-task]'); if (r && !r.classList.contains('current')) api.tasks.switch(r.dataset.task); });
  $('#task-manage').addEventListener('click', () => toggleTasks(true));
  $('#task-new').addEventListener('click', () => { toggleTasks(true); pickTaskFolder(); });
  $('#task-pick').addEventListener('click', pickTaskFolder);
  $('#task-form').addEventListener('submit', startTask);
  $('#tasks-list').addEventListener('click', onTasksClick);
  $('#tasks-close').addEventListener('click', () => toggleTasks(false));
  $('#tasks-pages').addEventListener('click', (e) => { const b = e.target.closest('[data-page]'); if (b) { S.taskPage += Number(b.dataset.page); paintTasksBox(); } });
  $('#tasks').addEventListener('mousedown', (e) => e.target === $('#tasks') && toggleTasks(false));
  $('#stages').addEventListener('click', onStepClick);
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
  document.addEventListener('mouseup', (e) => { if (!String(getSelection()) && !overlay() && S.view !== 'pad' && S.view !== 'settings' && !e.target.closest('button, textarea, input, select, label, [tabindex="0"]')) msg.focus(); });

  $('#resizer').addEventListener('mousedown', (e) => {
    e.preventDefault();
    $('#app').classList.add('dragging');
    const move = (ev) => sideWidth(ev.clientX);
    const up = () => { $('#app').classList.remove('dragging'); removeEventListener('mousemove', move); removeEventListener('mouseup', up); savePrefs(); };
    addEventListener('mousemove', move);
    addEventListener('mouseup', up);
  });

  let depth = 0;  // dragenter and dragleave fire for every element the pointer crosses
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  addEventListener('dragenter', (e) => { if (hasFiles(e)) { depth++; $('#drop').hidden = false; } });
  addEventListener('dragleave', (e) => { if (hasFiles(e) && --depth <= 0) { depth = 0; $('#drop').hidden = true; } });
  addEventListener('dragover', (e) => hasFiles(e) && e.preventDefault());
  addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0;
    $('#drop').hidden = true;
    addFiles([...e.dataTransfer.files]);
  });
}

async function start() {
  S.info = await api.info();
  $('#brand').textContent = S.info.app || 'ai_sloth';  // a copy installed under another name (ai_sloth_beta) says so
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
  setInterval(() => S.st && (S.rows.forEach((r) => r.head && paintHead(r)), paintAsk()), 60000);  // times roll over at midnight
}

start();
