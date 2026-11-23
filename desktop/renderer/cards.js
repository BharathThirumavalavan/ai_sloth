'use strict';
// Approval cards: a card's row in the chat, and the card that waits for the user above the input. Loaded after app.js, whose names it uses.

// ---- approval cards: one exact action, shown word for word; it runs only for what the user approved ------------
const kv = (k, v) => h('div', { class: 'kv' }, h('span', { class: 'k', text: k }), h('span', { text: String(v ?? '') }));
const boxed = (label, text) => [h('span', { class: 'label', text: label }), h('pre', { text: String(text ?? '') })];

// What a card posts to is known here only by its id or key: that is what is checked when the post is made. The name
// beside it was written by the session and cannot be checked from this window, so the card says which is which.
const called = (name, real) => kv('Named', `${name} (the session's own words, not checked: ${real})`);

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
  if (c.kind === 'linear-comment') return [kv('Issue', e.issue), called(e.issue_title, 'the issue is the one with the key above'), kv('Posted from', e.account), boxed('The comment, exactly', e.body)];
  if (c.kind === 'slack-message') return [kv('Sent to', `the channel with the id ${e.channel}`), called(e.channel_name, 'the message goes to the id above'), kv('Sent from', e.account), e.thread_ts ? kv('In the thread', e.thread_ts) : null, boxed('The message, exactly', e.text)];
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

// The three positions, from asking everything to asking almost nothing. One line each: this box must read at a glance.
const MODE_LEVELS = [
  { id: 'hands', words: 'Hands on', chip: 'HANDS-ON', about: 'Asks you for everything, every time.' },
  { id: 'moderate', words: 'Moderate', chip: 'MODERATE', about: 'Builds and commits without asking. Asks before sending anything outside.',
    risk: 'Risk: work you have not read gets built and committed on this machine.' },
  { id: 'vibe', words: 'Vibe frenzy', chip: 'VIBE FRENZY', about: 'Builds and commits without asking. Sends outside after you approve the first of each kind.',
    risk: 'Risk: work you have not read gets built. After your first "Approve always", it is also pushed and sent as you. A sent message cannot be undone.' }];
const modeLevel = () => MODE_LEVELS.find((l) => l.id === S.mode.level) || MODE_LEVELS[0];

function paintMode() {
  const chip = $('#mode-chip'), m = S.mode, l = modeLevel();
  chip.textContent = l.chip;
  chip.classList.toggle('vibe', m.vibe);
  chip.title = `${l.words}: ${l.about}${m.vibe ? ` Since ${hm(m.agreed_at)}.` : ''} Click to change`;
  chip.setAttribute('aria-label', `${l.words}. Change how much the team does by itself`);
}

async function setMode(level, agreed) {
  const r = await api.mode.set(level, agreed);
  S.mode = { vibe: r.vibe, level: r.level, agreed_at: r.agreed_at, always: r.always };
  say(r);
  toggleMode(false);
  paintMode();
  if (S.st) paintCard();
}

function toggleMode(show) {
  const box = $('#mode');
  box.hidden = !(show ?? box.hidden);
  if (box.hidden) { msg.focus(); return; }
  const perms = S.st?.permissions || {}, held = Object.keys(KIND_WORDS).filter((k) => perms[k] === 'ask-each-time' || perms[k] === 'deny');
  let pick = modeLevel();
  const paintBox = () => {
    $('#mode-box').replaceChildren(
      h('h2', { text: 'How much the team does by itself' }),
      h('div', { class: 'mode-levels', role: 'radiogroup', 'aria-label': 'How much the team does by itself' }, MODE_LEVELS.map((l) => h('label', { class: `mode-level${pick === l ? ' on' : ''}` },
        h('input', { type: 'radio', name: 'mode-level', value: l.id, checked: pick === l, onchange: () => { pick = l; paintBox(); } }), h('span', { class: 'mode-name', text: l.words }), h('span', { class: 'label', text: l.about })))),
      pick.risk ? h('div', { class: 'risk', text: pick.risk }) : null,
      h('div', { class: 'label', text: `Lasts until the task is restarted or this window closes.${held.length ? ` Your settings still ask every time for: ${held.map((k) => KIND_WORDS[k]).join(', ')}.` : ''}` }),
      h('div', { class: 'ap-buttons' },
        h('button', { class: pick.risk ? 'go' : 'stay', 'data-mode': pick.id, disabled: pick === modeLevel(), text: pick.risk ? `I accept: use ${pick.words}` : `Use ${pick.words}`, onclick: () => setMode(pick.id, true) }),
        h('button', { class: 'stay', 'data-mode': 'stay', text: 'Cancel', onclick: () => toggleMode(false) })));
    $('#mode-box input:checked').focus();
  };
  paintBox();
}

const CONFIRM = {
  push: (e) => `Push this commit to ${e.remote} / ${e.branch}?`,
  'linear-comment': (e) => `Post this comment on ${e.issue} from your own Linear account?`,
  'slack-message': (e) => `Send this message to the channel with the id ${e.channel} (the session names it ${e.channel_name}) from your own Slack account?`,
};

// What the pinned card shows under its text at each step of answering it: the choices first, then the chosen one's
// own step. `mode(m)` gives the click that goes to step m (null: back to the choices). `mayAlways`: vibe mode offers
// "Approve always" for this card's kind.
const cardInput = (placeholder) => h('textarea', { class: 'ap-input', id: 'card-text', rows: 2, placeholder });
const cardBack = (mode) => h('button', { text: 'Back', onclick: mode(null) });
const CARD_STEPS = {
  choose: (c, mode, mayAlways) => h('div', { class: 'ap-buttons' },
    h('button', { class: 'approve', 'data-step': 'approve', text: mayAlways ? 'Approve this once' : 'Approve', onclick: () => (c.confirm ? mode('confirm')() : answerCard(c, 'approve')) }),
    mayAlways ? h('button', { class: 'always', 'data-step': 'always', text: 'Approve always', title: 'Vibe mode: approve this, and later cards of this kind without asking', onclick: mode('always') }) : null,
    h('button', { 'data-step': 'change', text: 'Change', onclick: mode('change') }), h('button', { class: 'reject', 'data-step': 'reject', text: 'Reject', onclick: mode('reject') }),
    h('span', { class: 'hint', text: 'nothing happens until you choose' })),
  always: (c, mode) => [h('div', { class: 'ap-confirm', text: `Approve this one, and every later ${KIND_WORDS[c.kind]} of this task without asking, until the task is restarted or you switch back to hands-on?` }),
    h('div', { class: 'ap-buttons' }, h('button', { class: 'always', 'data-answer': 'always', text: 'Yes, approve always', onclick: () => answerCard(c, 'always') }), cardBack(mode))],
  confirm: (c, mode) => [h('div', { class: 'ap-confirm', text: CONFIRM[c.kind](c.exact) }),
    h('div', { class: 'ap-buttons' }, h('button', { class: 'approve', 'data-answer': 'approve', text: 'Confirm', onclick: () => answerCard(c, 'approve') }), cardBack(mode))],
  change: (c, mode) => [cardInput('What should change? Your words go to the coordinator, which must show a new version.'),
    h('div', { class: 'ap-buttons' }, h('button', { 'data-answer': 'change', text: 'Send the change', onclick: () => answerCard(c, 'change') }), cardBack(mode))],
  reject: (c, mode) => [cardInput('Why not? (you can leave this empty)'),
    h('div', { class: 'ap-buttons' }, h('button', { class: 'reject', 'data-answer': 'reject', text: 'Reject', onclick: () => answerCard(c, 'reject') }), cardBack(mode))],
};

// The card waiting for the user, pinned above the input. Approve, Change or Reject; what leaves this machine asks once more.
function paintCard() {
  const box = $('#card'), all = waitingCards(), c = all[0];
  box.hidden = !c || S.view !== 'chat';
  const key = c ? `${c.id}.${c.version}.${c.hash}` : null;
  if (S.cardKey !== key) Object.assign(S, { cardKey: key, cardSince: Date.now(), cardMode: null });
  if (!c) return;
  const mode = (m) => () => { S.cardMode = m; paintCard(); $('#card-text')?.focus(); };
  const covered = S.mode.always.includes(c.kind);  // a kind the window approves by itself in this run
  const mayAlways = !c.invalid && S.st.permissions?.[c.kind] === 'ask' && (covered || S.mode.level === 'vibe');  // Vibe frenzy offers "Approve always" for the rest
  if (mayAlways && covered && !S.autoTried[key]) {  // the user approved this kind always: once per card, no click
    S.autoTried[key] = true;
    api.cardAuto(c.id, c.version, c.hash).then(async (r) => {
      say(r);
      if (r.ok) await refreshState(true);
    });
  }
  keyed(box, [c, S.cardMode, all.length, mayAlways], () => [
    h('div', { class: 'ap-head' }, h('span', { class: 'pill approval', text: 'Approval' }), h('span', { class: 'title', text: c.title }),
      h('span', { class: 'right', text: `card ${c.id} · version ${c.version} · ${c.scope}${all.length > 1 ? ` · ${all.length - 1} more after this` : ''}` })),
    cardBody(c),
    c.invalid ? null : CARD_STEPS[S.cardMode || 'choose'](c, mode, mayAlways),
  ]);
}

async function answerCard(c, choice) {
  if (Date.now() - S.cardSince < SETTLE_MS) return;  // the card appeared this instant: a click already on its way is not an answer
  const text = $('#card-text')?.value || '';
  const r = choice === 'always' ? await api.cardAlways(c.id, c.version, c.hash) : await api.call('card_answer', { id: c.id, version: c.version, hash: c.hash, choice, text });
  say(r);
  if (r.ok) { S.cardMode = null; await refreshState(true); }
}
