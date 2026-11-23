'use strict';
// The window: paints what the bridge reads from the group's files and sessions, and sends only what the user types or
// clicks. Every part repaints only when what it shows changed, so polls never flicker or move the scroll.
// This file holds what every part uses (the state S, the helpers, reading) and the frame around them: the header, the
// chat's rows, the side bar, the pages, the keys. The parts load after it and share its names: plan.js, cards.js,
// pad.js, peek.js, tasks.js, composer.js.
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
  mode: { vibe: false, level: 'hands', agreed_at: null, always: [] }, autoTried: {},
  planOpen: null, planRowOpen: {}, stepShown: null, planKey: null, planSince: 0, promptId: null, promptSince: 0,
  announced: null, linksOpen: false, stick: true, statusKind: '', secretAsk: null, since: {},
  cardKey: null, cardSince: 0, cardMode: null,  // the approval card pinned above the input, and which step of answering it shows
  padId: null, padEdit: null, padAsk: null, padFiles: [], restartAsk: null, term: null, termLive: false, tasks: [], taskAsk: null, taskPage: 0, newFolder: null,
  attachments: [], history: [], histPos: 0, busy: {}, stateAsked: 0, stateShown: 0, peekAsked: 0,
  doc: null, fileFind: null, finds: null, filesTree: null, changedKey: null,  // the file on the file page and its find box; the pad's and the diff's find boxes; the Files tree
};
const prefs = Object.assign({ side: false, sideW: 300, folded: {}, foldedRoles: {}, split: false }, (() => {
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
// The task's Linear issue as its key (PLA-12), read from its link; null without one.
const issueKey = () => /\/issue\/([A-Za-z]+-\d+)/.exec((S.team?.links || []).find(([n]) => n === 'LINEAR')?.[1][0]?.[1] || '')?.[1].toUpperCase() ?? null;
const waitingCards = () => (S.st?.cards || []).filter((c) => c.state === 'waiting' && c.newest);

// A button that is only an icon: its name is in its label and its hint, never left to the picture alone.
function iconBtn(name, data, label) {
  const b = h('button', { class: 'icon-btn', 'aria-label': label, title: label, ...data });
  b.append(Files.icon(name));
  return b;
}

// The few words beside a side bar group's title; `onlyFolded`: shown only while the group is folded.
function foldSum(name, text, onlyFolded) {
  const el = document.querySelector(`.group[data-group="${name}"] .fold-sum`);
  el.textContent = text;
  el.classList.toggle('when-folded', !!onlyFolded);
}

// The line under the input. A "sent" fades after a few seconds; a "not sent" stays until the user types again.
let statusTimer;
function status(text, kind = '') {
  const el = $('#status');
  S.statusKind = el.className = kind;
  el.replaceChildren(...(Array.isArray(text) ? text : [text || '']));
  clearTimeout(statusTimer);
  if (kind === 'ok') statusTimer = setTimeout(() => status(''), 6000);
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
  const key = issueKey();
  $('#issue-key').hidden = !key || key.toLowerCase() === st.name.toLowerCase();
  $('#issue-key').textContent = key || '';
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

async function answerQuestion(q) {
  const form = document.querySelector(`#items .answer-form[data-q="${q}"]`);
  if (!form) return;
  const picked = [...form.querySelectorAll('.ask-choice input:checked')].map((i) => i.value);
  const r = await api.call('answer_question', { q, picked, text: form.querySelector('.ask-text').value });
  say(r);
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
  paintPad();
  paintComposer();
}

// ---- the side bar: changes and the team ------------------------------------------------------------------------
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

// The changes arrive as the rows of the tree (group_read.py tree_rows): a repository, its folders, its files.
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
    const lin = of('LINEAR')[0];
    return [
      lin && named(`Linear ${issueKey() || 'issue'}`, lin[1]),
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
  // where the line goes and what it says, chosen once: [what it shows, how it is drawn]
  let now = [['idle', waits], () => h('div', { class: 'now-line idle' }, h('span', { class: 'dot s-idle', text: '○' }), h('span', { class: 'eyebrow', text: 'NOW' }),
    h('span', { class: 'what dim', text: 'Nothing running' }),
    waits ? [h('span', { class: 'sep', text: '·' }), h('span', { class: 'wait-you', text: `${plural(waits, 'thing')} ${waits > 1 ? 'wait' : 'waits'} for you` })] : null)];
  if (slot) now = ['in the plan bar', () => []];
  else if (busy) {
    now = [[busy.role, text, busy.mins, rows.length], () => h('button', { class: 'now-line', 'data-role': busy.role, title: `Click for the live screen.${rows.length > 1 ? `\nAlso running: ${rows.filter((r) => r !== busy).map((r) => workSaid(r.role, team[r.role].asked)).join('; ')}` : ''}` },
      h('span', { class: 'dot s-working', text: '●' }), h('span', { class: 'eyebrow', text: 'NOW' }), h('span', { class: 'what', text }),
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
  Object.assign(S, { view, role, smith, diff, peek: null });
  S.peekAsked++;
  for (const v of Object.keys(VIEWS)) $(`#view-${v}`).hidden = view !== v;
  $('#composer').hidden = !VIEWS[view].composer;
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
}
const back = () => go('chat');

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
  const tell = (text) => { $('#file-pin').textContent = text; setTimeout(() => { $('#file-pin').textContent = 'copy selection to notepad'; }, 1800); };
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
    if (row) light(row.head);
  } else if (roles.length) showPeek(roles[0]);
  else status('✓ Nothing waits for you.', 'ok');
}

function page(way) {
  const box = $(VIEWS[S.view].scroll);  // none on the file page when the file could not be shown
  box?.scrollBy({ top: way * box.clientHeight * 0.9, behavior: 'smooth' });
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
  const find = VIEWS[S.view].find?.();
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
  for (const part of [wirePlan, wirePad, wirePeek, wireTasks, wireComposer]) part();
  $('#side-toggle').addEventListener('click', () => toggleSide());
  $('#step-chip').addEventListener('click', () => toggleSide());
  $('#bell').addEventListener('click', goWaiting);
  $('#new-hint').addEventListener('click', () => toBottom());
  $('#chat').addEventListener('scroll', () => { S.stick = atBottom($('#chat')); if (S.stick) $('#new-hint').hidden = true; });
  // the input growing, a picture loading or a note arriving changes the chat's height: stay at the newest line
  const pin = new ResizeObserver(() => S.stick && S.view === 'chat' && toBottom());
  for (const el of ['#chat', '#items', '#pending', '#working']) pin.observe($(el));
  $('#foot').addEventListener('click', (e) => { if (!e.target.closest('[data-href], #mode-chip, #settings-open-foot') && !$('#foot').classList.contains('no-links')) toggleLinks(); });
  $('#mode-chip').addEventListener('click', () => toggleMode(true));
  for (const b of [$('#settings-open'), $('#settings-open-foot')]) b.addEventListener('click', (e) => { e.stopPropagation(); Settings.open(); });  // under Tasks in the side bar; in the footer while the side bar is hidden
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
  $('#now').addEventListener('click', (e) => { const b = e.target.closest('[data-role]'); if (b) showPeek(b.dataset.role); });
  $('#grp-secrets').addEventListener('click', onSecretsClick);
  $('#secret-add').addEventListener('click', () => toggleSecret(true));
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
  S.filesTree = Files.tree($('#grp-files'), { load: filesLevel, onOpen: showFile,
    onLocked: (p) => status(`${p} is locked: it looks like a secret. It is not shown here, and no Claude session of this task may read it.`) });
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
  document.addEventListener('mouseup', (e) => { if (!String(getSelection()) && !overlay() && S.view !== 'pad' && S.view !== 'settings' && !e.target.closest('button, textarea, input, select, label, [tabindex="0"]')) msg.focus(); });

  $('#resizer').addEventListener('mousedown', (e) => {
    e.preventDefault();
    $('#app').classList.add('dragging');
    const move = (ev) => sideWidth(ev.clientX);
    const up = () => { $('#app').classList.remove('dragging'); removeEventListener('mousemove', move); removeEventListener('mouseup', up); savePrefs(); };
    addEventListener('mousemove', move);
    addEventListener('mouseup', up);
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
  setInterval(() => S.st && S.rows.forEach((r) => r.head && paintHead(r)), 60000);  // times roll over at midnight
}

// Where the page stands, for the window test's report of a failed step: the one thing a test reads from inside the page.
window.__debug = () => ({ v: msg.value, since: Date.now() - S.promptSince, id: S.promptId, peek: S.peek?.prompt?.id, view: S.view, role: S.role,
  active: document.activeElement.id || document.activeElement.tagName, status: S.statusKind, says: $('#status').textContent, card: [S.cardMode, Date.now() - S.cardSince] });

addEventListener('DOMContentLoaded', start);  // once the parts loaded after this file are there
