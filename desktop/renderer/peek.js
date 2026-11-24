'use strict';
// A team member's page: its session as a real terminal or as read text, its question card, its Agent Smith chat. Loaded after app.js, whose names it uses.

// ---- a team member's page as a real terminal: the session itself, typed into directly -------------------------
// Until the terminal shows its first bytes (or when it cannot start, or ends) the page shows the session's screen
// as read text, as before.
function termLive(on) {
  S.termLive = on;
  $('#view-peek').classList.toggle('term-live', on);
  $('#peek-term').hidden = !on;
  if (S.view === 'peek' && !S.smith) $('#composer').hidden = on || !isSession(S.role);  // typing goes into the terminal itself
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
  // no header while the session runs, and never on a plain terminal: only a stopped session gets a slim bar to restart it
  $('#view-peek > .view-head').hidden = state !== 'stopped';
  $('#peek-name').textContent = role;
  const st = $('#peek-state');
  st.className = state ? `s-${state}` : '';
  st.textContent = state ? `${STATES[state][0]} ${STATES[state][1]}` : '';
  $('#peek-mode').textContent = '';
  keyed($('#peek-session'), [role, state, S.restartAsk], () => (state !== 'stopped' ? [] : S.restartAsk?.role === role
    ? h('span', { class: 'ask' }, `Restart the ${role}${S.restartAsk.model ? ` on ${S.restartAsk.model}` : ''}? It keeps its history.`,
      confirmBtns(`Yes, restart the ${role}`, { 'data-restart-yes': '1' }, { 'data-restart-no': '1' }))
    : [h('button', { class: 'tiny', 'data-restart': role, title: 'Restart this session (asks first)', text: 'Restart' }),
      h('span', { class: 'label', text: 'on' }),
      ['opus', 'sonnet', 'haiku'].map((x) => h('button', { class: 'tiny', 'data-restart': role, 'data-model': x, text: x }))]));
  keyed($('#peek-info'), [role, m, !!shell], () => (shell ? [] : infoBlocks(role)));  // a plain shell: its terminal only
  $('#peek-label').hidden = true;
  const box = $('#peek-screen'), follow = atBottom(box);
  const fresh = keyed(box, [role, S.peek ? S.peek.lines : null, shell?.state], () => (shell ? h('div', { class: 'label', text: shell.state === 'running' ? 'Opening the terminal…' : 'This terminal is closed. Click it under Team to open it again.' })
    : !S.peek ? h('div', { class: 'label', text: 'Reading its screen…' })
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
      ),
      h('div', { class: 'card-text', text: p.question }),
      h('div', { class: 'choices' }, p.options.map(([n, label]) => h('button', { 'data-choice': n, onclick: () => answer(n), text: `${n} ${label}` }))),
      h('div', { class: 'card-hint', text: `or press ${p.options.map(([n]) => n).join(', ')}` }),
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
  say(r);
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
  $('#view-peek > .view-head').hidden = true;  // no header, as on a session's page: whose chat it is shows on its lit row under Team
  $('#peek-name').textContent = 'agent-smith';
  $('#peek-state').className = 'tag';
  $('#peek-state').textContent = `asked by the ${role}`;
  $('#peek-mode').textContent = '';
  $('#peek-session').replaceChildren();
  keyed($('#peek-info'), ['smith', role], () => []);
  $('#peek-label').hidden = false;
  $('#peek-label-left').textContent = '';
  $('#peek-label-right').textContent = plural(chat.length, 'question');
  keyed($('#peek-screen'), ['smith', role, chat], () => (chat.length ? screenLines(chat.flatMap(([q, a]) => [
    ...(q.split('\n').map((l, i) => (i ? `  ${l}` : `❯ ${l}`))),
    ...((a || '… waiting for the answer').split('\n').map((l, i) => (i ? `     ${l}` : `  ⎿  ${l}`))), '']))
    : h('div', { class: 'label', text: 'No chat yet.' })));
}

function wirePeek() {
  api.term.onData((bytes) => { if (!S.term) return; if (!S.termLive) termLive(true); $('#peek-term').contentWindow.termWrite(bytes); });
  api.term.onEnd(() => { if (S.term) { S.term = null; termLive(false); } });
  $('#peek-session').addEventListener('click', onSessionClick);
}
