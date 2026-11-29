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

// A part of an approach or deviation card as the session wrote it: one line, the word "none", lines, or a table whose
// columns are named here (any other keys a row has get a column too, so nothing on the card goes unseen).
const NONE = (v) => v == null || v === '' || v === 'none' || (Array.isArray(v) && (!v.length || (v.length === 1 && v[0] === 'none')));
const cell = (x) => (Array.isArray(x) && x.every((v) => v == null || typeof v !== 'object') ? x.join(', ')
  : x != null && typeof x === 'object' ? JSON.stringify(x) : String(x ?? ''));
function grid(cols, rows) {
  const named = cols.map(([k]) => k), all = [...cols, ...[...new Set(rows.flatMap((r) => Object.keys(r)))].filter((k) => !named.includes(k)).map((k) => [k, k])];
  return h('div', { class: 'table-scroll md' }, h('table', {}, h('thead', {}, h('tr', {}, all.map(([, name]) => h('th', { text: name })))),
    h('tbody', {}, rows.map((r) => h('tr', {}, all.map(([k]) => h('td', { text: cell(r[k]) })))))));
}
function field(label, v, cols = []) {
  if (NONE(v)) return kv(label, 'none');
  if (typeof v !== 'object') return kv(label, v);
  const body = !Array.isArray(v) ? Object.entries(v).map(([k, x]) => kv(k, cell(x)))
    : v.every((x) => x == null || typeof x !== 'object') ? h('ul', {}, v.map((l) => h('li', { text: cell(l) }))) : grid(cols, v.filter((x) => x && typeof x === 'object'));
  return h('div', { class: 'ap-field' }, h('span', { class: 'section-label', text: label }), body);
}
const stepId = (s, n) => String(s?.step ?? n);
const STEP_STATES = { approved: '✓ approved', rejected: '✗ rejected', waiting: 'waiting' };
function stepsTable(steps, states) {
  return h('div', { class: 'table-scroll md' }, h('table', {},
    h('thead', {}, h('tr', {}, h('th', { text: 'Step' }), h('th', { text: 'What' }), h('th', { text: 'How' }), states ? h('th', { text: 'Your answer' }) : null)),
    h('tbody', {}, steps.map((s, n) => h('tr', { 'data-step-id': stepId(s, n + 1) }, h('td', { text: stepId(s, n + 1) }), h('td', { text: s.what }), h('td', { text: s.how }),
      states ? h('td', { class: `ap-state st-${states[stepId(s, n + 1)] || 'waiting'}`, text: STEP_STATES[states[stepId(s, n + 1)]] || 'waiting' }) : null)))));
}

function exactBlock(c) {
  const e = c.exact || {};
  if (c.kind === 'approach') {
    return [kv('Plan', `version ${e.plan_version}, point ${e.point}, rows ${(e.rows || []).join(', ')}`),
      h('div', { class: 'ap-field' }, h('span', { class: 'section-label', text: 'Steps: what is done and how' }),
        stepsTable(e.steps || [], c.state !== 'waiting' && c.step_states ? c.step_states : null)),
      field('Files touched', e.files, [['repo', 'Repository'], ['path', 'File'], ['change', 'Change'], ['why', 'Why'], ['step', 'Step']]),
      field('Tools and commands', e.commands, [['cmd', 'Command'], ['where', 'Where'], ['effect', 'Effect'], ['count', 'Times'], ['ids_saved_to', 'Ids saved to']]),
      field('Systems', e.systems, [['name', 'System'], ['shared_with', 'Shared with'], ['access', 'Access']]),
      field('Constants', e.constants, [['name', 'Name'], ['old', 'Now'], ['new', 'After']]),
      field('Data changed', e.data_changed), field('Data deleted', e.data_deleted), kv('Test data', e.test_data || 'keep'),
      field('Undo', e.undo), field('How the code is confirmed', e.check, [['case', 'Case'], ['input', 'Input'], ['expected', 'Expected']]),
      kv('Effort', e.effort), kv('Blast radius', e.blast_radius), kv('Untouched', e.untouched)];
  }
  if (c.kind === 'deviation') {
    // a broken rule of the notepads is one item each, read as a whole; the other differences stay one table
    const items = Array.isArray(e.items) ? e.items : [], broken = items.filter((x) => x?.kind === 'rule'), rest = items.filter((x) => x?.kind !== 'rule');
    return [rest.length || !broken.length ? field('What differs from the approved approach', Array.isArray(e.items) ? rest : e.items,
      [['kind', 'Kind'], ['what', 'What'], ['evidence', 'Evidence'], ['approach_row', 'Approach row']]) : null, broken.map((x) => ruleItem(x, 'Breaks'))];
  }
  // a rule's finding the session says is a false alarm: the rule, where, the very lines, and why it may stand
  if (c.kind === 'waiver') return [kv('Rule', ruleName(e.rule)), kv('File', `${e.path} in ${e.repo}`), boxed('The lines, exactly', e.text), kv('Why it is a false alarm', e.why)];
  if (c.kind === 'implement') {
    // what is being approved, in the plan's own words: each change, why it is needed, what else it touches
    return [h('div', { class: 'table-scroll md' }, h('table', {},
      h('thead', {}, h('tr', {}, h('th', { text: '#' }), h('th', { text: 'What changes' }), h('th', { text: 'Why' }), h('th', { text: 'What else it changes' }))),
      h('tbody', {}, (e.areas || []).map((a, i) => h('tr', {}, h('td', { text: String(i + 1) }), h('td', { text: a.change }), h('td', { text: a.why || '' }), h('td', { text: a.also || 'Nothing else' })))))),
    h('span', { class: 'label', text: `Plan version ${e.plan_version}${e.point ? `, point ${e.point}` : ''}. A changed plan asks again.` })];
  }
  if (c.kind === 'commit') return [kv('Repository', e.repo), kv('Branch', e.branch), boxed('The commit message, exactly', e.message), filesTable(e.files || [])];
  if (c.kind === 'push') return [kv('Repository', e.repo), kv('Pushed to', `${e.remote} / ${e.branch}`), kv('Commit', e.commit)];
  if (c.kind === 'pull-request') return [kv('Repository', e.repo), kv('From the branch', e.head), kv('Into the branch', e.base), e.draft ? kv('Opened as', 'a draft') : null, boxed('The title, exactly', e.title), boxed('The description, exactly', e.body)];
  if (c.kind === 'pull-request-edit') return [kv('Repository', e.repo), kv('Pull request', `#${e.number}`), boxed('The new title, exactly', e.title), boxed('The new description, exactly', e.body)];
  if (c.kind === 'linear-comment') return [kv('Issue', e.issue), called(e.issue_title, 'the issue is the one with the key above'), kv('Posted from', e.account), boxed('The comment, exactly', e.body)];
  if (c.kind === 'secret-use') return [kv('Secrets', (e.secrets || []).join(', ')), kv('Programs', (e.programs || []).join(', ')), boxed('The command that asked, exactly', e.command)];
  if (c.kind === 'slack-message') return [kv('Sent to', `the channel with the id ${e.channel}`), called(e.channel_name, 'the message goes to the id above'), kv('Sent from', e.account), e.thread_ts ? kv('In the thread', e.thread_ts) : null, boxed('The message, exactly', e.text)];
  return [];
}

// what two models found when they read the card against the notepads: for the user to weigh, never a stop
const ruleNotes = (c) => (c.rule_notes?.items?.length ? h('div', { class: 'ap-part ap-notes' }, h('span', { class: 'section-label', text: 'Rule notes' }),
  h('div', { class: 'label', text: 'Checked against your notepads; never blocks' }), c.rule_notes.items.map((x) => ruleItem(x, 'Rule'))) : null);

function cardBody(c) {
  if (c.invalid) return [h('div', { class: 'ap-why', text: 'This card is not a valid card (its file was changed or is damaged), so it cannot be answered.' })];
  const part = (label, lines, tag) => (lines?.length ? h('div', { class: 'ap-part' }, h('span', { class: 'section-label', text: label }), h(tag, {}, lines.map((l) => h('li', { text: l })))) : null);
  return [h('div', { class: 'ap-why', text: c.why }), part('What will happen', c.what_will_happen, 'ol'),
    c.what_else_changes?.length ? part('What else changes', c.what_else_changes, 'ul') : null,
    part('Asked next', c.after_approve_you_will_be_asked, 'ul'),
    h('div', { class: 'ap-exact' }, exactBlock(c)), ruleNotes(c)];
}

// The words of the notepads' rules by id (bridge rules_show), read the first time a card names a rule, and again for
// an id not known yet (a rule written since).
const CR = { words: null, asking: false, tried: new Set() };
function ruleName(id) {
  if (!CR.asking && (!CR.words || (!(id in CR.words) && !CR.tried.has(id)))) {
    CR.asking = true;
    CR.tried.add(id);
    api.call('rules_show').then((r) => { CR.words = Object.fromEntries((r.rules || []).map((x) => [x.id, x.words])); CR.asking = false; if (S.st) paintCard(); });
  }
  return CR.words?.[id] ? `${id}: ${CR.words[id]}` : String(id ?? '');
}
// One rule item of a deviation card or of rule notes: which rule, where and the very lines (from the rule check), or
// what a model saw.
const ruleItem = (x, head) => h('div', { class: 'ap-field ap-rule' }, h('span', { class: 'section-label', text: `${head} ${ruleName(x.rule)}` }),
  x.what ? kv('What', x.what) : null,
  x.path ? kv('File', `${x.path}${x.lines ? (x.lines[0] === x.lines[1] ? `, line ${x.lines[0]}` : `, lines ${x.lines[0]} to ${x.lines[1]}`) : ''}${x.repo ? ` in ${x.repo}` : ''}`) : null,
  x.text ? boxed('The lines, exactly', x.text) : null, x.evidence ? kv('Evidence', x.evidence) : null,
  x.source ? kv('Found by', x.source === 'rules' ? 'the rule check' : x.source) : null);

// The card's label, the same in its chat row and on the card that waits.
const cardBadge = (label) => M3.statusBadge({ role: 'warn', label, icon: null, small: true });

// A card's row in the chat: its title and where it stands; a click opens what exactly was (or will be) done.
function buildCardRow() {
  const details = h('div', { class: 'ap-details', hidden: true });
  const head = h('div', { class: 'ap-head', role: 'button', tabindex: 0, title: 'Click to see exactly what this card covers',
    onclick: () => { details.hidden = !details.hidden; } },
  h('span', { class: 'dot' }), cardBadge('Approval'), h('span', { class: 'title' }), h('span', { class: 'right' }));
  return { cardRow: { head, details }, el: h('div', { class: 'item card-row' }, head, details) };
}

function paintCardRow({ el, it, cardRow: { head, details } }) {
  const versions = S.st.cards.filter((c) => c.id === it.card), c = versions.find((x) => x.version === it.version);
  const state = c ? c.state : 'invalid', [mark, words] = CARD_STATES[state];
  el.className = `item card-row state-${state}`;
  head.children[2].textContent = c?.title || `card ${it.card}`;
  head.children[3].className = `right st-${state}`;
  const ok = state === 'approved' || state === 'used', ref = `card ${it.card} · version ${it.version}`;
  const who = ok && `${c.auto ? 'approved automatically' : 'approved by you'}${c.answered_at ? ` · ${hm(c.answered_at)}` : ''}`;
  keyed(head.children[0], [who || mark], () => (ok ? M3.approvalTick({ label: who[0].toUpperCase() + who.slice(1) }) : mark));
  // an approved card is one line: who approved it and when; which card and version is in its tooltip
  head.children[3].textContent = ok ? `${who}${state === 'used' ? ' · done' : ''}`
    : `${ref} · ${state === 'replaced' ? `Replaced by version ${Math.max(...versions.map((x) => x.version))}` : words}` + (c?.answered_at ? ` ${hm(c.answered_at)}` : '')
      + (c?.kind === 'deviation' && state === 'rejected' ? ' · the builder is asked to put back the files listed' : '');
  head.title = ok ? `${ref}. Click to see exactly what was approved` : 'Click to see exactly what this card covers';
  keyed(details, [c || 'gone', CR.words], () => (c ? cardBody(c) : h('div', { class: 'ap-why', text: 'This card is no longer in the task\'s folder.' })));
}

// ---- permission cards: a session is about to ask in its terminal for a tool (Claude Code's PermissionRequest hook,
// cards.py permission). The card shows which session asks and the command or file exactly as given, with Deny and
// Allow. Its hook waits a short while for the click; with none, the session's own prompt in its terminal decides.
const PERM_STATES = { waiting: ['●', 'waiting for you'], allowed: ['✅', 'Allowed'], denied: ['✖', 'Denied'], timeout: ['○', 'Asked in its terminal: no answer here in time'] };

function buildPermRow() {
  const why = h('div', { class: 'ap-why' }), what = h('pre', { class: 'perm-what' }), acts = h('div', { class: 'perm-acts' });
  const details = h('div', { class: 'ap-details' }, why, what, acts);
  // answered, the card is one line; a click shows again what was asked
  const head = h('div', { class: 'ap-head', onclick: () => { if (!head.closest('.state-waiting')) details.hidden = !details.hidden; } },
    h('span', { class: 'dot' }), cardBadge('Permission'), h('span', { class: 'title' }), h('span', { class: 'right' }));
  return { permRow: { head, why, what, acts, details, shown: null }, el: h('div', { class: 'item card-row perm-row' }, head, details) };
}

function paintPermRow({ el, it, permRow }) {
  const { head, why, what, acts, details } = permRow;
  const p = (S.st.perms || []).find((x) => x.id === it.id), state = p ? p.state : 'timeout', [mark, words] = PERM_STATES[state];
  if (permRow.shown !== state) { details.hidden = state !== 'waiting'; permRow.shown = state; }  // open while it waits, closed once answered
  el.className = `item card-row perm-row state-${{ allowed: 'approved', denied: 'rejected' }[state] || state}`;
  head.children[0].textContent = mark;
  head.children[2].textContent = p ? `The ${p.role} asks to use ${p.tool}` : 'A permission request';
  head.children[3].textContent = words + (p?.answered_at && state !== 'timeout' ? ` · ${hm(p.answered_at)}` : '');
  why.textContent = p?.description || '';
  why.hidden = !p?.description;
  what.textContent = p?.what || '';  // as the session gave it: nothing is read from any file
  keyed(acts, [it.id, state], () => (state !== 'waiting' ? [] : [
    h('button', { type: 'button', class: 'st-btn', 'data-perm': 'deny', text: 'Deny', onclick: () => answerPerm(p, 'deny') }),
    h('button', { type: 'button', class: 'st-btn st-save', 'data-perm': 'allow', text: 'Allow', onclick: () => answerPerm(p, 'allow') })]));
}

async function answerPerm(p, choice) {
  for (const b of document.querySelectorAll(`.perm-row [data-perm]`)) b.disabled = true;  // one answer: the card stops taking clicks at once
  say(await api.call('permission_answer', { id: p.id, choice }));
  await refreshState(true);
}

// ---- hands-on and vibe mode: the chip in the footer, and the warning the user agrees to ---------------------------
const KIND_WORDS = { 'secret-use': 'use of saved secrets', implement: 'start of work on a plan', commit: 'commit', push: 'push', 'pull-request': 'pull request', 'pull-request-edit': 'pull request change', 'linear-comment': 'Linear comment', 'slack-message': 'Slack message' };

// The three positions, from asking everything to asking almost nothing. One line each: this box must read at a glance.
const MODE_LEVELS = [
  { id: 'hands', words: 'Hands on', chip: 'HANDS-ON', about: 'Asks you for everything, every time.' },
  { id: 'moderate', words: 'Moderate', chip: 'MODERATE', about: 'Approves plan and commits; asks before sending out', risky: true },
  { id: 'vibe', words: 'Vibe frenzy', chip: 'VIBE FRENZY', about: 'Approves plan and commits; asks once per kind', risky: true }];
const modeLevel = () => MODE_LEVELS.find((l) => l.id === S.mode.level) || MODE_LEVELS[0];

const paintMode = () => Statusbar.paintBar();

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
  if (box.hidden) return box.replaceChildren();
  let pick = modeLevel();
  const panel = h('div', { id: 'mode-box', class: M3.DIALOG_PANEL, role: 'dialog', 'aria-modal': 'true', 'aria-label': 'How much the team does by itself', tabindex: '-1' });
  box.replaceChildren(panel);
  // asked for: the rows are names only, and one line under them says what the picked one does
  const paintBox = () => {
    const now = pick === modeLevel();
    const use = withId(M3.button({ label: pick.risky ? `I accept: use ${pick.words}` : `Use ${pick.words}`, size: 32, disabled: now, onClick: () => setMode(pick.id, true) }), null, { 'data-mode': pick.id });
    panel.replaceChildren(
      M3.dialogHeader({ icon: 'tune', headline: 'How much the team does by itself' }),
      h('div', { class: 'mode-levels flex flex-col rounded-large bg-surface-container py-1', role: 'radiogroup', 'aria-label': 'How much the team does by itself' }, MODE_LEVELS.map((l) => h('label', { class: 'mode-level state-layer flex min-h-10 cursor-pointer items-center gap-3 px-4 text-body-large text-on-surface' },
        h('input', { type: 'radio', name: 'mode-level', value: l.id, checked: pick === l, class: 'm-0 size-4 accent-primary', onchange: () => { pick = l; paintBox(); } }), h('span', { text: l.words })))),
      h('p', { class: 'mode-about m-0 text-body-medium text-on-surface-variant', 'aria-live': 'polite', text: pick.about }),
      h('div', { class: 'ap-buttons mt-2 flex justify-end gap-2' }, withId(M3.button({ label: 'Cancel', variant: 'text', size: 32, onClick: () => toggleMode(false) }), null, { 'data-mode': 'cancel' }),
        M3.tooltip(use, now ? `${pick.words} is the mode now: pick another level to switch` : null)));
    panel.querySelector('input:checked').focus();
  };
  paintBox();
}

const CONFIRM = {
  push: (e) => `Push this commit to ${e.remote} / ${e.branch}?`,
  'pull-request': (e) => `Open this pull request on GitHub, from ${e.head} into ${e.base}${e.draft ? ', as a draft' : ''}, from your own account?`,
  'pull-request-edit': (e) => `Replace the title and description of pull request #${e.number} on GitHub with these, from your own account?`,
  'linear-comment': (e) => `Post this comment on ${e.issue} from your own Linear account?`,
  'slack-message': (e) => `Send this message to the channel with the id ${e.channel} (the session names it ${e.channel_name}) from your own Slack account?`,
};

// What the pinned card shows under its text at each step of answering it: the choices first, then the chosen one's
// own step. `mode(m)` gives the click that goes to step m (null: back to the choices). `mayAlways`: vibe mode offers
// "Approve always" for this card's kind.
const cardAct = (label, variant, data, onClick, title) => {
  const b = M3.button({ label, variant, size: 32, onClick });
  Object.assign(b.dataset, data);
  if (title) b.title = title;
  return b;
};
const cardActs = (...buttons) => h('div', { class: 'ap-buttons shrink-0' }, buttons);
const cardInput = (placeholder) => h('textarea', { class: 'ap-input', id: 'card-text', rows: 2, placeholder });
const cardBack = (mode) => cardAct('Back', 'text', {}, mode(null), 'Back to the choices');
const CARD_STEPS = {
  choose: (c, mode, mayAlways) => cardActs(
    cardAct(mayAlways ? 'Approve this once' : 'Approve', 'filled', { step: 'approve' }, () => (c.confirm ? mode('confirm')() : answerCard(c, 'approve'))),
    mayAlways && cardAct('Approve always', 'tonal', { step: 'always' }, mode('always'), 'Vibe frenzy: approve this, and later cards of this kind without asking'),
    c.kind === 'approach' && cardAct('Answer each step', 'outlined', { step: 'steps' }, mode('steps'), 'Approve or reject the steps one by one'),
    cardAct('Change', 'outlined', { step: 'change' }, mode('change')), cardAct('Reject', 'text', { step: 'reject' }, mode('reject'))),
  // a waiver card: the finding stands as a false alarm, or not; there is nothing to change in it, and never "always"
  waiver: (c, mode) => cardActs(cardAct('Approve', 'filled', { step: 'approve' }, () => answerCard(c, 'approve')), cardAct('Reject', 'text', { step: 'reject' }, mode('reject'))),
  always: (c, mode) => [h('div', { class: 'ap-confirm', text: `Approve this one, and every later ${KIND_WORDS[c.kind]} of this task without asking, until the task is restarted or you switch back to hands-on?` }),
    cardActs(cardAct('Yes, approve always', 'tonal', { answer: 'always' }, () => answerCard(c, 'always')), cardBack(mode))],
  confirm: (c, mode) => [h('div', { class: 'ap-confirm', text: CONFIRM[c.kind](c.exact) }),
    cardActs(cardAct('Confirm', 'filled', { answer: 'approve' }, () => answerCard(c, 'approve')), cardBack(mode))],
  change: (c, mode) => [cardInput('What should change? Your words go to the coordinator, which must show a new version.'),
    cardActs(cardAct('Send the change', 'filled', { answer: 'change' }, () => answerCard(c, 'change')), cardBack(mode))],
  reject: (c, mode) => [cardInput('Why not? (you can leave this empty)'),
    cardActs(cardAct('Reject', 'filled', { answer: 'reject' }, () => answerCard(c, 'reject')), cardBack(mode))],
};

function deviationPinned(c) {
  const e = c.exact || {}, items = Array.isArray(e.items) ? e.items : [], what = (x) => (x.approach_row && x.approach_row !== 'none' ? `${x.what} (approach: ${x.approach_row})` : x.what);
  return M3.deviationCard({ title: c.title,
    findings: items.filter((x) => x && x.kind !== 'rule').map((x) => ({ kind: String(x.kind ?? '').replace(/^./, (k) => k.toUpperCase()), what: what(x), file: x.evidence || '' })),
    details: [h('div', { class: 'ap-why', text: c.why }), h('div', { class: 'ap-exact' }, Array.isArray(e.items) ? null : field('What differs from the approved approach', e.items),
      items.filter((x) => x?.kind === 'rule').map((x) => ruleItem(x, 'Breaks'))), ruleNotes(c)].filter((x) => x?.childNodes.length),
    onAccept: () => answerCard(c, 'approve'), onReject: () => answerCard(c, 'reject') });
}

// A lint rule the user said in chat: their words, each language, and the linter rule it maps to there.
const lintMaps = (e, whole = false) => [e.linter, [e.rule].flat().join(', '), whole && e.plugin && `from ${e.plugin}`, whole && e.options?.length && JSON.stringify(e.options)].filter(Boolean).join(' ');
const languageName = (lang) => ({ javascript: 'JavaScript', typescript: 'TypeScript' })[lang] || capital(lang);
const scopeName = (scope) => ({ global: 'Global', next: 'Next.js', fastapi: 'FastAPI' })[scope || 'global'] || capital(scope);
function rulePinned(c) {
  const enforce = Object.entries(c.exact.enforce || {});
  return M3.ruleProposalCard({ rule: c.exact.words, scope: scopeName(c.exact.scope), language: enforce.map(([lang]) => languageName(lang)).join(', '), maps: enforce.map(([, e]) => lintMaps(e, true)).join('; '),
    onApprove: () => answerCard(c, 'approve'), onReject: () => answerCard(c, 'reject') });
}

// The card waiting for the user, pinned above the input. Approve, Change or Reject; what leaves this machine asks once more.
function paintCard() {
  const box = $('#card'), all = waitingCards(), c = all[0];
  box.hidden = !c || !chatShown();
  const key = c ? `${c.id}.${c.version}.${c.hash}` : null;
  if (S.cardKey !== key) Object.assign(S, { cardKey: key, cardSince: Date.now(), cardMode: null });
  if (!c) return;
  const mode = (m) => () => { S.cardMode = m; paintCard(); $('#card-text')?.focus(); };
  const covered = S.mode.always.includes(c.kind);  // a kind the window approves by itself in this run
  // Vibe frenzy offers "Approve always" for the rest; never on the cards that hold how the work is done
  const mayAlways = !c.invalid && !['approach', 'deviation', 'waiver'].includes(c.kind) && S.st.permissions?.[c.kind] === 'ask' && (covered || S.mode.level === 'vibe');
  if (mayAlways && covered && !S.autoTried[key]) {  // the user approved this kind always: once per card, no click
    S.autoTried[key] = true;
    api.cardAuto(c.id, c.version, c.hash).then(async (r) => {
      say(r);
      if (r.ok) await refreshState(true);
    });
  }
  keyed(box, [c, S.cardMode, all.length, mayAlways, CR.words], () => {
    if (S.cardMode === 'steps') {
      return [M3.approvalCard({ title: c.title, steps: (c.exact.steps || []).map((s) => s.what), actions: [cardBack(mode)], onSend: (picked) => answerSteps(c, picked) })];
    }
    if (c.kind === 'deviation' && !c.invalid) return deviationPinned(c);
    if (c.kind === 'lint-rule' && !c.invalid) return rulePinned(c);
    const card = M3.card({ variant: 'elevated', children: [h('div', { class: 'flex min-h-0 flex-col gap-2' },
      h('div', { class: 'ap-head shrink-0' }, cardBadge('Approval'), h('h3', { class: 'title m-0 text-title-medium-emphasized text-on-surface', text: c.title }),
        h('span', { class: 'right', text: `card ${c.id} · version ${c.version} · ${c.scope}${all.length > 1 ? ` · ${all.length - 1} more after this` : ''}` })),
      // only the body scrolls in the card's capped height: its title and its buttons always show
      h('div', { class: 'ap-body' }, cardBody(c)),
      c.invalid ? null : CARD_STEPS[S.cardMode || (c.kind === 'waiver' ? 'waiver' : 'choose')](c, mode, mayAlways))] });
    card.classList.add('min-h-0');
    return card;
  });
}

function answerSteps(c, picked) {
  const steps = Object.fromEntries((c.exact.steps || []).map((s, n) => [stepId(s, n + 1), picked[n] === false ? 'reject' : 'approve']));
  return answerCard(c, Object.values(steps).includes('approve') ? 'approve' : 'reject', steps);
}

async function answerCard(c, choice, steps, typed) {
  if (Date.now() - S.cardSince < SETTLE_MS) return;  // the card appeared this instant: a click already on its way is not an answer
  const text = typed ?? ($('#card-text')?.value || '');
  const r = choice === 'always' ? await api.cardAlways(c.id, c.version, c.hash) : await api.call('card_answer', { id: c.id, version: c.version, hash: c.hash, choice, text, steps });
  say(r);
  if (r.ok) { S.cardMode = null; await refreshState(true); }
}
