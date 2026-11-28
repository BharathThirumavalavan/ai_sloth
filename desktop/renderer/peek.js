'use strict';
// A team member's page in the panel: its session as a real terminal or as read text, its question card, its Agent Smith
// chat. One panel tab per Team row (term:<role>) and per Agent Smith chat opened (smith:<role>); the tabs share the one
// #view-peek, moved into the tab shown, and each terminal tab keeps its own terminal frame. Loaded after app.js and
// shell.js, whose names it uses.

const peekSession = document.getElementById('peek-session');  // the Restart bar: it lives in the panel's toolbar, out of the page

// ---- the panel's tabs: one per session and plain terminal, named by role ------------------------------------------
const peekId = (role, smith = false) => `${smith ? 'smith' : 'term'}:${role}`;
// The page the open panel shows: { role, smith }, or null (the panel shut, or on a tab that is no session's)
function peekShown() {
  const m = /^(term|smith):(.+)$/.exec(Panel.shown() || '');
  return m && { role: m[2], smith: m[1] === 'smith' };
}
const teamNames = () => [...Object.keys(S.team?.team || {}), ...(S.team?.terminals || []).map((t) => t.name)];

function peekTab(role, smith = false) {
  const id = peekId(role, smith), at = teamNames().indexOf(role);
  if (Panel.has(id)) return id;
  Panel.register({
    id, title: smith ? 'agent-smith' : role, order: 10 + (at < 0 ? 40 : at) + (smith ? 0.5 : 0),
    mount: (el) => {
      if (smith) return;  // the chat is read text only
      if (!shellOf(role)) el.append(h('div', { class: 'progress-line', 'data-role': role, 'aria-hidden': 'true' }, h('div', { class: 'progress-bit' })));
      el.append(h('iframe', { title: `The ${role}'s own terminal`, hidden: true }));
    },
    toolbar: (el) => el.append(peekSession),
    shown: (el) => {
      // the page goes before this tab's terminal; the terminal shown is the one called #peek-term
      document.getElementById('peek-term')?.removeAttribute('id');
      const frame = el.querySelector('iframe');
      if (frame) { frame.id = 'peek-term'; frame.before($('#view-peek')); } else el.append($('#view-peek'));
    },
  });
  return id;
}

// The tabs follow the Team: a new member or terminal gets one, one that left loses it. Called on each team read.
function syncPeekTabs() {
  const names = teamNames();
  let changed = false;
  for (const role of names) if (!Panel.has(peekId(role))) { peekTab(role); changed = true; }
  for (const id of [...document.querySelectorAll('#panel-tabs [data-panel]')].map((b) => b.dataset.panel)) {
    const m = /^(term|smith):(.+)$/.exec(id);
    if (!m || names.includes(m[2])) continue;
    $('#panel-body').append($('#view-peek'));  // its box goes: the page waits in the panel for the next tab
    Panel.unregister(id);
    changed = true;
  }
  if (changed) applyLayout();  // a tab kept from before the window opened can show its session now
}

// ---- a team member's page as a real terminal: the session itself, typed into directly -------------------------
// Until the terminal shows its first bytes (or when it cannot start, or ends) the page shows the session's screen
// as read text, as before. One terminal runs at a time: the tab shown has it.
function termLive(on) {
  S.termLive = on;
  const view = $('#view-peek'), frame = $('#peek-term');
  view.classList.toggle('term-live', on);
  view.hidden = on;
  if (frame) frame.hidden = !on;
  if (on) frame.contentWindow.termFocus();
}

async function openTerm(role) {
  const frame = $('#peek-term');
  if (!frame) return;
  if (!frame.getAttribute('src')) {
    frame.src = 'term.html';
    await new Promise((done) => frame.addEventListener('load', done, { once: true }));
  }
  const w = frame.contentWindow;
  if (!w.termWrite || frame !== $('#peek-term') || S.role !== role || S.smith) return;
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
  api.term.close();
}

// Another tab of the panel, or none: the page is drawn for it and its terminal started. Called by applyLayout.
function peekChanged() {
  S.peek = null;
  S.peekAsked++;
  closeTerm();
  if (!S.role) return;
  termLive(false);
  (S.smith ? paintSmith : paintPeek)();
  if (!S.smith) openTerm(S.role);
  if (S.smith || !shellOf(S.role)) $('#peek-say').focus();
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
    h('div', { class: 'info-block' }, h('span', { class: 'section-label', text: 'Last task given' }), h('span', { text: m ? (m.asked ? m.asked[1] : 'none yet') : '…' })),
    h('div', { class: 'info-block' }, h('span', { class: 'section-label', text: 'Doing now' }), h('span', { text: m ? m.glimpse : '…' })),
    (m?.helpers.length > 0 || services.length > 0) && h('div', { class: 'info-block' }, m?.helpers.length ? h('span', { class: 'section-label', text: 'Helper agents' }) : null,
      (m?.helpers || []).map((x) => h('div', { class: 'info-line' }, h('span', { class: x.running ? 's-working' : 'plus', text: x.running ? '●' : '✓' }),
        h('span', { text: x.what }), h('span', { class: 'right', text: x.running ? x.ago || '' : 'done' }))),
      services.map(([l, , up]) => h('div', { class: 'info-line' }, h('span', { class: up ? 'plus' : 'label', text: up ? '● up' : '○ down' }), h('span', { text: l.slice(role.length + 1) })))),
  ];
}

async function onSessionClick(e) {
  const d = e.target.closest('button')?.dataset || {};
  if (d.restart) S.restartAsk = { role: d.restart, model: d.model || null };
  else if (d.restartNo) S.restartAsk = null;
  else if (d.restartYes && S.restartAsk) {
    const { role, model } = S.restartAsk;
    S.restartAsk = null;
    status(`Restarting the ${role}…`);
    say(await api.restartSession(role, model));
    refreshTeam();
  } else return null;
  return paintPeek();
}

function paintPeek() {
  const role = S.role, m = S.team?.team?.[role], shell = !m && shellOf(role), state = m?.state;
  // only a stopped session has tools in the panel's toolbar: Restart, on a chosen model, after a yes
  keyed(peekSession, [role, state, S.restartAsk], () => (state !== 'stopped' ? [] : S.restartAsk?.role === role
    ? h('span', { class: 'ask' }, `Restart the ${role}${S.restartAsk.model ? ` on ${S.restartAsk.model}` : ''}? It keeps its history.`,
      confirmBtns(`Yes, restart the ${role}`, { 'data-restart-yes': '1' }, { 'data-restart-no': '1' }))
    : [h('button', { class: 'tiny', 'data-restart': role, title: 'Restart this session (asks first)', text: 'Restart' }),
      h('span', { class: 'label', text: 'on' }),
      ['opus', 'sonnet', 'haiku'].map((x) => h('button', { class: 'tiny', 'data-restart': role, 'data-model': x, text: x }))]));
  // a plain shell: its terminal only. What a session is doing can be closed; the Team part still shows it
  keyed($('#peek-info'), [role, m, !!shell, !!prefs.peekInfoClosed], () => (shell || prefs.peekInfoClosed ? [] : [...infoBlocks(role),
    withId(M3.iconButton({ icon: 'close', label: 'Close what the session is doing (the Team part still shows it)', onClick: () => { prefs.peekInfoClosed = true; savePrefs(); paintPeek(); } }), 'peek-info-close', { class: 'absolute top-2 right-4' })]));
  $('#peek-label').hidden = true;
  $('#peek-say').hidden = !!shell;
  $('#peek-say').placeholder = `Message the ${role} directly`;
  const box = $('#peek-screen'), follow = atBottom(box);
  const fresh = keyed(box, [role, S.peek ? S.peek.lines : null, shell?.state], () => (shell ? h('div', { class: 'label', text: shell.state === 'running' ? 'Opening the terminal…' : 'This terminal is closed. Click it under Team to open it again.' })
    : !S.peek ? h('div', { class: 'label', text: 'Reading its screen…' })
    : S.peek.lines.length ? screenLines(S.peek.lines) : h('div', { class: 'label', text: 'Nothing on its screen yet.' })));
  if (fresh && follow) box.scrollTop = box.scrollHeight;
  paintPrompt();
}

// The amber card of a session waiting at a question of its own: the question and one button per option. An answer
// is sent only on a click or the option's own number key on its page, and only for the very question this card shows.
function paintPrompt() {
  const p = watchingSession() ? S.peek?.prompt : null, card = $('#prompt-card'), role = S.role;
  card.hidden = !p;
  if (S.promptId !== (p?.id ?? null)) Object.assign(S, { promptId: p?.id ?? null, promptSince: Date.now() });
  if (p) {
    keyed(card, [role, p], () => [
      h('div', { class: 'card-head' }, h('span', { class: 'dot', text: '●' }), h('span', { class: 'title', text: `${role} asks ${p.menu ? 'you to choose' : 'permission'}` }),
      ),
      h('div', { class: 'card-text', text: p.question }),
      h('div', { class: 'choices' }, p.options.map(([n, label]) => h('button', { 'data-choice': n, onclick: () => answer(n), text: `${n} ${label}` }))),
      h('div', { class: 'card-hint', text: `or press ${p.options.map(([n]) => n).join(', ')}` }),
    ]);
  }
}

async function answer(n) {
  const role = S.role, p = watchingSession() ? S.peek?.prompt : null;
  const option = p?.options.find(([k]) => k === String(n));
  if (!option || Date.now() - S.promptSince < SETTLE_MS) return;
  S.peek.prompt = null;
  S.peekAsked++;  // a screen read already on its way still shows this question: it must not bring the card back
  paintPrompt();
  const r = await api.call('answer', { role, n: option[0], prompt_id: p.id });
  say(r);
  refreshPeek();
  refreshTeam();
}

// A line typed under the screen goes to the session shown (or to its Agent Smith chat), never to the coordinator.
async function sayToSession(e) {
  if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
  e.preventDefault();
  const box = e.target, line = box.value.trim(), { role, smith } = S;
  if (!line || !role || e.repeat) return;
  box.value = '';
  status(`Sending to the ${smith ? `${role} for Agent Smith` : role}…`);
  const r = await api.call('send', { line, files: [], role, smith, plan_version: null });
  if (!r.ok && !box.value) box.value = line;  // not sent: the line is back to try again
  say(r);
  refreshTeam();
  refreshPeek();
}

function showSmith(role) {
  go('peek', { role, smith: true });
  const box = $('#peek-screen');
  box.scrollTop = box.scrollHeight;
}

function paintSmith() {
  const role = S.role, chat = S.team?.team?.[role]?.smith || [];
  keyed(peekSession, ['smith'], () => []);
  keyed($('#peek-info'), ['smith', role], () => []);
  $('#peek-label').hidden = false;
  $('#peek-label-left').textContent = `asked by the ${role}`;
  $('#peek-label-right').textContent = plural(chat.length, 'question');
  $('#peek-say').hidden = false;
  $('#peek-say').placeholder = 'Ask Agent Smith something';
  keyed($('#peek-screen'), ['smith', role, chat], () => (chat.length ? screenLines(chat.flatMap(([q, a]) => [
    ...(q.split('\n').map((l, i) => (i ? `  ${l}` : `❯ ${l}`))),
    ...((a || '… waiting for the answer').split('\n').map((l, i) => (i ? `     ${l}` : `  ⎿  ${l}`))), '']))
    : h('div', { class: 'label', text: 'No chat yet.' })));
}

function wirePeek() {
  api.term.onData((bytes) => { if (!S.term) return; if (!S.termLive) termLive(true); $('#peek-term').contentWindow.termWrite(bytes); });
  api.term.onEnd(() => { if (S.term) { S.term = null; termLive(false); } });
  peekSession.addEventListener('click', onSessionClick);
  $('#peek-say').addEventListener('keydown', sayToSession);
  // the card's number keys, on the page that shows it (the chat's own box keeps its digits)
  $('#view-peek').addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.value || !watchingSession() || !S.peek?.prompt?.options.some(([n]) => n === e.key)) return;
    e.preventDefault();
    if (!e.repeat) answer(e.key);
  });
}
