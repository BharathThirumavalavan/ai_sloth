'use strict';

const bridgeGot = async (cmd, args) => {
  const r = await api.call(cmd, args).catch(() => null);
  return r && !r.error && r.ok !== false ? r : null;
};

const modelName = (m) => (m ? capital(String(m).replace(/^claude-/, '').split('-')[0]) : '');
const STEP_MODELS = [['opus', 'Opus'], ['sonnet', 'Sonnet'], ['haiku', 'Haiku']];
const STEP_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'].map((e) => [e, e === 'xhigh' ? 'Extra high' : capital(e)]);

const SESSION_TYPES = ['normal', 'brainstorm', 'research', 'identify', 'plan', 'implement', 'test', 'review', 'write-up'];

async function sessionTypes() {
  const rows = (await bridgeGot('steps_catalog'))?.steps || [], kept = rows.filter((x) => !x.removed && x.step.kind !== 'app');
  return [...SESSION_TYPES.map((id) => kept.find((x) => x.step.id === id)).filter(Boolean), ...kept.filter((x) => x.made_by === 'user' && !SESSION_TYPES.includes(x.step.id))].map((x) => ({ ...x.step, icon: x.icon }));
}

const SESSION_STATES = { working: ['success', 'Working'], waiting: ['warn', 'Waiting for you'], idle: ['neutral', 'Idle'], stopped: ['neutral', 'Stopped'], ended: ['neutral', 'Ended'] };
const openSessions = () => Tabs.open({ kind: 'sessions', key: 'sessions' });
const paneShown = () => !!prefs.paneOpen && isSession(S.chatWith);
const openProgress = (role) => { pickChat(role); return setPane(true); };
function openChatProgress() {
  if (isSession(S.chatWith)) { showChat(); return setPane(true); }
  status('Open a session\'s chat first: its Progress shows this', 'bad');
  return null;
}
const togglePane = () => (paneShown() ? setPane(false) : openChatProgress());

async function setPane(open) {
  const pane = $('#progress-pane'), was = !pane.hidden;
  if (!open && was) await M3.motion.slide(pane, { marginRight: `-${pane.offsetWidth}px` });
  pane.style.marginRight = '';
  prefs.paneOpen = open;
  savePrefs();
  paintPane(open);
  if (open && !was) pane.lastElementChild.scrollTop = 0;
  if (open && !was && !pane.hidden) M3.motion.slide(pane, { marginRight: [`-${pane.offsetWidth}px`, '0px'] });
}

const waitingSlots = () => S.rows.filter((r) => r.slot?.querySelector('.answer-form') && chatOf(r.it) === S.chatWith).map((r) => r.slot);
function paintPane(fresh = false) {
  const on = paneShown(), card = $('#card'), slots = waitingSlots(), pane = $('#progress-pane');
  pane.hidden = !on;
  if (on && (fresh || pane.dataset.who !== S.chatWith)) paintPaneBody(pane.dataset.who = S.chatWith);
  if (!on) delete pane.dataset.who;
  $('#pane-toggle')?.setAttribute('aria-pressed', String(on));
  for (const r of S.rows) if (r.slot && r.slot.parentElement !== r.el && !(on && slots.includes(r.slot))) r.el.append(r.slot);
  if (!on && card.parentElement !== $('#chat-col')) $('#composer').before(card);
  const needs = $('#needs-list'), want = on ? [...slots, card] : [];
  if (want.length !== needs.children.length || want.some((el, i) => needs.children[i] !== el)) needs.replaceChildren(...want);
  const asked = slots.reduce((n, s) => n + s.querySelectorAll('.ask-row').length, 0), words = plural(asked, 'open question');
  $('#needs-you').hidden = !on || (!slots.length && card.hidden);
  $('#needs-head').replaceChildren(h('h3', { class: 'm-0 text-title-small-emphasized text-on-surface', text: 'Needs you' }), ...[asked > 0 && M3.countBadge({ count: asked, role: 'attention', label: words })].filter(Boolean));
  const edge = $('#pane-edge');
  if (!edge.firstChild) edge.append(withId(M3.edgeTab({ icon: 'right_panel_open', label: 'Open Progress (ctrl+alt+b)', onClick: () => setPane(true) }), 'pane-open'));
  edge.hidden = on || !isSession(S.chatWith);
  edge.firstChild.setCount(asked, words);
}

function paintPaneBody(who) {
  $('#pane-head').replaceChildren(M3.header({ title: `Progress: ${roleName(who)}`, actions: [
    withId(M3.iconButton({ icon: 'refresh', label: 'Refresh', onClick: () => paintPane(true) }), null, { 'data-progress-refresh': who }),
    withId(M3.iconButton({ icon: 'close', label: 'Close Progress (ctrl+alt+b)', onClick: () => setPane(false) }), 'pane-close')] }));
  paintProgress(who, $('#pane-progress'));
}

function repaintSessions() {
  if ((S.layout?.groups || []).some((g) => g.tabs.some((t) => t.kind === 'sessions'))) Tabs.repaint('sessions');
  if (paneShown()) paintProgress(S.chatWith, $('#pane-progress'));
}
const countLine = (s) => (s.decisions || s.parked) ? h('div', { class: 'flex items-center gap-3 text-label-medium text-on-surface-variant', 'data-session-counts': s.name },
  [['gavel', s.decisions, 'decision'], ['inventory_2', s.parked, 'parked item']].filter(([, n]) => n).map(([icon, n, word]) =>
    h('span', { class: 'flex items-center gap-1', title: plural(n, word) }, M3.icon(icon, { size: 16 }), String(n)))) : null;

function sessionCard(s) {
  const [role, word] = SESSION_STATES[s.state] || ['neutral', capital(String(s.state || 'not known'))];
  const checks = s.goal?.checks || [], done = checks.filter((c) => c.done).length;
  const line = (icon, text, cls = 'text-on-surface-variant') => h('div', { class: `flex items-start gap-1.5 text-body-small ${cls}` }, M3.icon(icon, { size: 16, cls: 'shrink-0' }), h('span', { class: 'min-w-0 line-clamp-2', text }));
  const ended = s.state === 'ended';
  const card = M3.card({ variant: 'outlined', onClick: ended ? undefined : () => { pickChat(s.name); showChat(); }, children: [
    h('div', { class: 'flex items-center gap-2' }, M3.icon(s.icon, { size: 20, cls: 'shrink-0 text-on-surface-variant' }), h('span', { class: 'min-w-0 flex-1 truncate text-title-medium-emphasized text-on-surface', text: s.label }),
      M3.statusBadge({ role, label: word, icon: null, small: true })),
    h('span', { class: 'text-body-small text-on-surface-variant', text: s.model || '' }),
    h('div', { class: 'text-body-medium text-on-surface', text: s.goal ? s.goal.by_end : 'No goal yet.' }),
    checks.length > 0 && h('div', { class: 'flex flex-col gap-0.5' }, h('span', { class: 'text-label-medium text-on-surface-variant', text: `${done} of ${plural(checks.length, 'check')} done` }),
      checks.slice(0, 4).map((c) => line(c.done ? 'check_circle' : 'radio_button_unchecked', c.text, c.done ? 'text-on-surface' : 'text-on-surface-variant'))),
    s.now && h('div', { class: 'mt-1 flex flex-col gap-0.5' }, h('span', { class: 'text-label-medium text-on-surface-variant', text: 'Last update' }),
      h('span', { class: 'line-clamp-2 text-body-small text-on-surface', text: s.now })),
    countLine(s),
    s.handoff && h('div', { class: 'mt-1 flex' }, M3.statusBadge({ role: 'success', label: 'Handoff ready', icon: null, small: true })),
    !ended && h('div', { class: 'mt-1 flex gap-2' },
      withId(M3.button({ label: 'Terminal', icon: 'terminal', variant: 'text', size: 32, onClick: (e) => { e.stopPropagation(); openSession(s.name); } }), null, { 'data-session-terminal': s.name }),
      withId(M3.button({ label: 'Progress', icon: 'timeline', variant: 'text', size: 32, onClick: (e) => { e.stopPropagation(); openProgress(s.name); } }), null, { 'data-session-progress': s.name }))] });
  card.classList.add('w-72');
  card.dataset.session = s.name;
  return card;
}

const pullRequestChips = (prs) => (prs || []).map((pr) => withId(M3.linkChip({ kind: 'web', ref: pr.url, label: `Pull request #${pr.number}`, site: false,
  onClick: (_, e) => { e.stopPropagation(); openLink(pr.url); } }), null, { 'data-pull-request': pr.number }));

async function paintSessions(host) {
  const list = (await bridgeGot('sessions'))?.sessions || [];
  const [ticked, all] = list.reduce(([t, a], s) => [t + (s.checks?.[0] || 0), a + (s.checks?.[1] || 0)], [0, 0]);
  host.replaceChildren(h('div', { class: 'min-h-0 flex-1 overflow-y-auto bg-surface' }, h('div', { class: 'flex flex-col gap-4 p-6 font-sans' },
    h('div', { class: 'flex items-center gap-2' }, h('h2', { class: 'm-0 flex-1 text-title-large-emphasized text-on-surface', text: 'Sessions' }),
      all > 0 && h('span', { class: 'text-body-medium text-on-surface-variant', 'data-task-checks': '', text: `Task: ${ticked} of ${plural(all, 'check')}` }),
      withId(M3.iconButton({ icon: 'refresh', label: 'Refresh', onClick: () => Tabs.repaint('sessions') }), 'sessions-refresh')),
    list.length ? inGroups(list).map(([id, label, rows]) => h('section', { class: 'flex flex-col gap-2', 'data-board-group': id },
      h('h3', { class: 'm-0 flex items-center gap-2 text-title-small-emphasized text-on-surface' }, h('span', { text: label }), h('span', { class: 'text-on-surface-variant', text: String(rows.length) })),
      h('div', { class: 'flex flex-wrap items-start gap-3' }, rows.map(sessionCard))))
      : h('div', { class: 'empty', text: 'No sessions yet. Start one with + in Sessions.' }))));
}
Tabs.register('sessions', { view: 'sessions', glyph: 'dashboard', name: () => 'Sessions', title: () => 'Sessions: what each one is working on',
  icon: () => M3.icon('dashboard', { size: 16 }), paint: (t, { host }) => paintSessions(host) });

const ITEM_LOOK = { done: ['check_circle', 'text-success-icon'], doing: [null, 'text-primary'], todo: ['radio_button_unchecked', 'text-outline'],
  changed: ['change_circle', 'text-secondary'], dropped: ['cancel', 'text-outline'], assumed: ['help', 'text-secondary'] };
const itemIcon = (state, words) => { const [glyph, cls] = ITEM_LOOK[state] || ITEM_LOOK.todo; return M3.icon(glyph || M3.runningGlyph(words), { size: 18, cls }); };

const sessionOf = (by) => String(by || '').replace(/^agent:/, '');
const approvedBy = (c) => `${c.auto ? 'Approved by the window' : 'You'} · ${hm(c.answered_at)}`;

const panelLine = (text, cls = 'text-body-small text-on-surface-variant') => h('span', { class: cls, text });

async function answerAssumed(x, answer) {
  const r = await api.call('progress_answer', { id: x.id, answer });
  status(r.status || r.error || 'No answer', r.ok ? 'ok' : 'bad');
  if (r.ok) { ANSWER_DRAFTS.delete(x.id); repaintSessions(); }
}

const ANSWER_DRAFTS = new Map();
let answerTyping = null;
function assumedAnswer(x) {
  if (x.answer) return panelLine(`You answered: ${x.answer}`, 'pl-6 text-body-small text-on-surface');
  const draft = ANSWER_DRAFTS.get(x.id) || '';
  const send = M3.button({ label: 'Send', icon: 'send', size: 32, disabled: !draft.trim(), onClick: () => answerAssumed(x, typed.input.value) });
  const typed = M3.textField({ placeholder: 'Your answer', value: draft, onInput: (v) => { ANSWER_DRAFTS.set(x.id, v); send.disabled = !v.trim(); } });
  typed.input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !send.disabled) send.click(); });
  typed.input.addEventListener('focus', () => { answerTyping = x.id; });
  typed.input.addEventListener('blur', () => { answerTyping = null; });
  if (answerTyping === x.id) requestAnimationFrame(() => typed.input.focus());
  return h('div', { class: 'flex items-center gap-2 pl-6', 'data-assumed-answer': x.id }, h('span', { class: 'min-w-0 flex-1' }, typed), send);
}

const WAS_RUNNING = new Map();
function doneBadge(who, now) {
  const badge = M3.statusBadge({ role: now ? 'info' : 'success', label: now ? 'running' : 'done', icon: null, small: true });
  if (!now && WAS_RUNNING.get(who)) requestAnimationFrame(() => { M3.motion.pop(badge); M3.motion.burst(badge); });
  WAS_RUNNING.set(who, now);
  return badge;
}

function workCard(who, mine, allowed) {
  const assumed = mine.filter((x) => x.state === 'assumed').length, now = sessionRow(who)?.state === 'working';
  const ran = allowed.filter((a) => sessionOf(a.role) === who);
  const approvals = (S.st?.cards || []).filter((c) => (c.state === 'approved' || c.state === 'used') && c.answered_at && sessionOf(c.by) === who);
  const card = panelCard('work', M3.icon(now ? M3.runningGlyph() : 'check_circle', { size: 20, cls: `shrink-0 ${now ? 'text-primary' : 'text-success-icon'}` }), now ? 'Where it is' : 'What was done', [
    ...approvals.map((c) => panelLine(`${c.title || 'Approval'} · ${approvedBy(c)}`, 'text-body-medium text-on-surface-variant')),
    ...mine.map((x) => h('div', { class: 'flex flex-col gap-1', 'data-progress-item': x.id },
      h('span', { class: 'flex items-center gap-2 text-body-medium text-on-surface' }, itemIcon(x.state, x.title), x.title),
      x.note && panelLine(x.note, 'pl-6 text-body-small text-on-surface-variant'),
      (x.evidence || []).map((e) => panelLine([e.kind, e.path, e.passed === 1 ? 'passed' : e.passed === 0 ? 'failed' : null].filter(Boolean).join(' · '), 'pl-6 font-mono text-label-medium text-on-surface-variant')),
      x.state === 'assumed' ? assumedAnswer(x) : x.answer && panelLine(`You answered: ${x.answer}`, 'pl-6 text-body-small text-on-surface-variant'))),
    ...ran.map((a) => h('span', { class: 'flex items-center gap-2 text-body-small text-on-surface-variant' }, M3.icon('verified_user', { size: 16 }),
      h('span', { class: 'min-w-0 truncate font-mono', title: a.command, text: a.command }), [a.scope && (a.scope === 'once' ? 'allowed once' : `allowed for this ${a.scope}`), a.grant].filter(Boolean).join(' · ')))],
  'Nothing on its list yet.', { variant: 'filled', count: mine.length ? `${mine.filter((x) => x.state === 'done').length} of ${mine.length} done` : '', badges: [
    doneBadge(who, now),
    assumed > 0 && M3.statusBadge({ role: 'warn', label: `${assumed} assumed`, icon: null, small: true })] });
  card.dataset.progressSession = who;
  return card;
}

function panelCard(id, icon, title, rows, empty, { variant = 'outlined', count, badges, action } = {}) {
  const card = M3.foldCard({ variant, icon, title, count, badges, action, open: !prefs.paneFolded?.[id],
    onFold: (open) => { prefs.paneFolded = { ...prefs.paneFolded, [id]: !open }; savePrefs(); },
    children: rows.length ? rows : [panelLine(empty, 'text-body-medium text-on-surface-variant')] });
  card.dataset.panelCard = id;
  return card;
}

const GOAL_DRAFTS = new Map();
const GOAL_EDIT = new Set();
function goalForm(name, goal, { onSkip, onCancel } = {}) {
  const was = GOAL_DRAFTS.get(name) || { by_end: goal.by_end, checks: goal.checks.join('\n'), not_touching: goal.not_touching };
  const field = (id, label, placeholder) => withId(M3.textField({ label, value: was[id], grow: true, placeholder, variant: 'filled' }), null, { 'data-goal-field': id });
  const end = field('by_end', 'By the end', 'What is true when the session ends'), know = field('checks', 'How we\'ll know', 'One check per line'), apart = field('not_touching', 'Not touching');
  const values = () => ({ by_end: end.input.value, checks: know.input.value, not_touching: apart.input.value });
  const send = withId(M3.button({ label: 'Set goal', size: 32, disabled: true, onClick: async () => {
    const r = await api.call('goal_send', { name, ...values() });
    status(r.ok ? 'Goal sent.' : r.status || r.error, r.ok ? 'ok' : 'bad');
    if (r.ok) { GOAL_DRAFTS.delete(name); GOAL_EDIT.delete(name); await refreshTeam(); repaintSessions(); await refreshState(true); }
  } }), null, { 'data-goal': 'send' });
  const ready = () => { const on = !!end.input.value.trim(); send.disabled = !on; M3.tooltip(send, on ? 'Set goal (Ctrl+Enter)' : 'Write By the end first'); };
  ready();
  const fields = h('div', { class: 'flex flex-col gap-2' }, end, know, was.not_touching ? apart : null);
  const more = !was.not_touching && withId(M3.button({ label: 'Not touching', icon: 'add', variant: 'text', size: 32,
    onClick: () => { fields.append(apart); more.remove(); apart.input.focus(); } }), null, { 'data-goal': 'not-touching' });
  return h('div', { class: 'flex flex-col gap-3', 'data-goal-form': name, oninput: () => { GOAL_DRAFTS.set(name, values()); ready(); },
    onkeydown: (e) => {
      if (e.key === 'Escape' && onCancel) onCancel();
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !send.disabled) { e.preventDefault(); send.click(); }
    } }, fields,
  h('div', { class: 'flex flex-wrap items-center gap-2' }, more,
    h('div', { class: 'ml-auto flex items-center gap-2' }, onSkip && withId(M3.button({ label: 'Skip', variant: 'text', size: 32, onClick: onSkip }), null, { 'data-goal': 'skip' }), send)));
}

async function skipGoal(name) {
  const r = await api.call('goal_skip', { name });
  status(r.ok ? 'Skipped: the session proposes the goal from your first message.' : r.status || r.error, r.ok ? 'ok' : 'bad');
  if (r.ok) { GOAL_DRAFTS.delete(name); await refreshTeam(); await refreshState(true); }
}

function paintGoalCard() {
  const card = (S.team?.chats || []).find((c) => c.name === S.chatWith)?.goal_card || null;
  keyed($('#goal-card'), [S.chatWith, card], () => card && h('div', { class: 'flex flex-col gap-4 rounded-extra-large bg-surface-container p-4 font-sans', 'data-goal-card': S.chatWith },
    h('div', { class: 'flex flex-col gap-1' }, h('h3', { class: 'm-0 text-title-medium text-on-surface', text: 'Set the goal' }),
      h('p', { class: 'm-0 text-body-small text-on-surface-variant', text: 'So you and the session agree on what done means.' })),
    goalForm(S.chatWith, card, { onSkip: () => skipGoal(S.chatWith) })));
}

function goalCard(goal, who, ended) {
  const checks = goal?.checks || [];
  if (goal && GOAL_EDIT.has(who)) {
    const cancel = () => { GOAL_DRAFTS.delete(who); GOAL_EDIT.delete(who); repaintSessions(); };
    return panelCard('goal', 'flag', 'Goal checks', [goalForm(who, { by_end: goal.by_end, checks: checks.map((c) => c.text), not_touching: goal.not_touching || '' }, { onCancel: cancel })], '');
  }
  const edit = goal && !ended && withId(M3.iconButton({ icon: 'edit', label: 'Edit the goal', onClick: () => { GOAL_EDIT.add(who); repaintSessions(); } }), null, { 'data-goal': 'edit' });
  return panelCard('goal', 'flag', 'Goal checks', goal ? [
    h('p', { class: 'm-0 text-body-medium text-on-surface', text: goal.by_end }),
    ...checks.map((c) => h('div', { class: 'flex flex-col', 'data-goal-check': c.done ? 'ticked' : 'open' },
      h('span', { class: `flex items-start gap-2 text-body-medium ${c.done ? 'text-on-surface' : 'text-on-surface-variant'}` },
        M3.icon(c.done ? 'check_circle' : 'radio_button_unchecked', { size: 18, cls: `shrink-0 ${c.done ? 'text-success-icon' : 'text-outline'}` }), c.text),
      c.proof && panelLine(`Proof: ${c.proof}`, 'pl-7 text-body-small text-on-surface-variant'))),
    goal.not_touching && h('div', { class: 'mt-1 flex flex-col' }, panelLine('Not touching', 'text-label-medium text-on-surface-variant'),
      panelLine(goal.not_touching, 'text-body-small text-on-surface'))] : [], 'No goal yet.',
  { action: edit, count: checks.length ? `${checks.filter((c) => c.done).length} of ${checks.length} checked` : '' });
}

const decisionsCard = (said) => panelCard('decisions', 'gavel', 'Decisions', said.map((d) => h('div', { class: 'flex flex-col', 'data-decision': d.id },
  panelLine(d.what, 'text-body-medium text-on-surface'), d.reason && panelLine(d.reason), d.advice && panelLine(`Your choice over the advice: ${d.advice}`))), 'No decisions yet.',
{ count: said.length ? String(said.length) : '' });

const parkedCard = (open, done) => panelCard('parked', 'inventory_2', 'Parked', [
  ...open.map((p) => h('div', { class: 'flex items-start gap-2', 'data-parked': 'open' }, panelLine(p.text, 'min-w-0 flex-1 text-body-medium text-on-surface'),
    M3.statusBadge({ role: 'warn', label: 'to decide', icon: null, small: true }))),
  ...done.map((p) => h('div', { class: 'flex flex-col', 'data-parked': 'decided' }, panelLine(p.text, 'text-body-medium text-on-surface-variant line-through'), panelLine(capital(p.outcome))))], 'Nothing parked.',
{ count: open.length ? `${open.length} to decide` : done.length ? `${done.length} decided` : '' });

async function paintProgress(who, host) {
  const asked = host.progressAsked = (host.progressAsked || 0) + 1;
  const [team, prog, dec, park] = await Promise.all([bridgeGot('sessions'), bridgeGot('progress_list'), bridgeGot('decisions_list'), bridgeGot('parked_list')]);
  if (asked !== host.progressAsked) return;
  const s = (team?.sessions || []).find((x) => x.name === who), label = s?.label || roleName(who);
  const mine = (prog?.items || []).filter((x) => (x.session || x.step) === who), parkedBy = (p) => p.by === label;
  host.replaceChildren(h('div', { class: 'flex flex-col gap-2', 'data-progress-panel': who },
    REFS.opened && openedCard(REFS.opened),
    goalCard(s?.goal, who, s?.state === 'ended'),
    decisionsCard((dec?.decisions || []).filter((d) => sessionOf(d.by) === who)),
    parkedCard((park?.items || []).filter(parkedBy), (park?.decided || []).filter(parkedBy)),
    workCard(who, mine, prog?.allowed || [])));
}

const RECORD_TITLE = { review: (x) => `Review ${x.handle}, round ${x.round}`, error: (x) => x.summary, terminal: (x) => `Terminal ${x.handle}`, chat: (x) => x.title,
  session: (x) => roleName(x.handle), user: () => 'You', app: () => 'ai_sloth', comment: (x) => x.record?.body || `Comment ${x.handle}`,
  message: (x) => `Message ${x.handle}` };
const VERDICT_ROLE = { approve: 'success', request_changes: 'warn', comment: 'neutral' };
function recordCard({ module, address, ...r }) {
  const x = r[module], chip = (link, label) => M3.linkChip({ kind: refParts(link)[0], ref: refParts(link)[1], label, onClick: openChip });
  const badge = module === 'terminal' ? [x.closed_at ? 'closed' : 'open', x.closed_at ? 'neutral' : 'info'] : x.verdict ? [x.verdict.replace('_', ' '), VERDICT_ROLE[x.verdict]] : x.source ? [x.source, 'neutral'] : null;
  const line = (...parts) => h('div', { class: 'text-body-small text-on-surface-variant' }, ...parts);
  return M3.card({ variant: 'filled', children: [h('div', { 'data-opened': address, class: 'flex flex-col gap-1' },
    h('div', { class: 'flex items-center gap-2' }, M3.icon(M3.LINK_ICON[module] || 'history', { size: 20, cls: 'text-task' }),
      h('h3', { class: 'm-0 min-w-0 flex-1 text-title-medium-emphasized text-on-surface', text: (RECORD_TITLE[module] || (() => address))(x) }),
      badge && M3.statusBadge({ role: badge[1], label: badge[0], icon: null, small: true })),
    originLine({ ...x.origin, isPlace: ['terminal', 'chat'].includes(module) }),
    x.cwd && line(h('span', { class: 'font-mono', text: x.cwd })),
    x.events?.length > 0 && line(x.events.map((e) => `${e.type} ${MD.hm(e.at)}`).join(' · ')),
    x.file && line(chip(`path:${x.file}:${x.line || 1}`)),
    x.pointer && line(chip(x.pointer)),
    x.findings?.length > 0 && line(x.findings.map((c) => chip(`comment:${c.id}`, `${c.id} · ${c.file.replace(/^doc:/, '')}:${c.line}`))))] });
}

const OPENED_GLYPH = { plan: 'assignment', question: 'quiz', cases: 'checklist' };
function openedCard(o) {
  const { module, decision, activity, card } = o;
  if (!decision && !activity) return recordCard(o);
  const row = decision || activity, said = decision ? 'decided' : row.answer;
  const label = (text) => h('span', { class: 'mt-2 text-label-large-emphasized text-on-surface', text });
  const value = (v) => (Array.isArray(v) ? h('ul', {}, v.map((x) => h('li', {}, inline(String(x)).map((n) => dom(n))))) : md(typeof v === 'object' ? JSON.stringify(v) : String(v ?? '')));
  const body = card?.body && (typeof card.body === 'object' ? Object.entries(card.body).map(([k, v]) => [label(k), value(v)]) : md(String(card.body)));
  return M3.card({ variant: 'filled', children: [h('div', { 'data-opened': `${module}:${row.id}`, class: 'flex flex-col gap-1' },
    h('div', { class: 'flex items-center gap-2' }, M3.icon(decision ? 'gavel' : OPENED_GLYPH[row.kind] || 'history', { size: 20, cls: 'text-task' }),
      h('h3', { class: 'm-0 min-w-0 flex-1 text-title-medium-emphasized text-on-surface' }, inline(decision ? row.what : card?.title || row.what).map((n) => dom(n))),
      M3.statusBadge({ role: M3.outcomeRole(said), label: said, icon: null, small: true })),
    h('span', { class: 'text-body-small text-on-surface-variant', text: [byName(row.by || row.session), hm(row.at)].filter(Boolean).join(' · ') }),
    decision && [label('Why'), md(row.reason), row.advice && [label('Your choice over the advice'), md(row.advice)]],
    card?.text && h('div', { class: 'md text-body-medium' }, md(card.text)),
    body && h('div', { class: 'md text-body-medium' }, body))] });
}
