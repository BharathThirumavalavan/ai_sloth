'use strict';
// A team member's page: its session as a real terminal or as read text, its question card, its Agent Smith chat. Loaded after app.js, whose names it uses.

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
    say(r);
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

function wirePeek() {
  api.term.onData((bytes) => { if (!S.term) return; if (!S.termLive) termLive(true); $('#peek-term').contentWindow.termWrite(bytes); });
  api.term.onEnd(() => { if (S.term) { S.term = null; termLive(false); } });
  $('#peek-session').addEventListener('click', onSessionClick);
}
