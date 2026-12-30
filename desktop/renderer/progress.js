'use strict';

const bridgeGot = async (cmd, args) => {
  const r = await api.call(cmd, args).catch(() => null);
  return r && !r.error && r.ok !== false ? r : null;
};

const STEP_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'].map((e) => [e, e === 'xhigh' ? 'Extra high' : capital(e)]);

const SESSION_TYPES = ['normal', 'brainstorm', 'research', 'identify', 'plan', 'implement', 'test', 'review', 'write-up', 'setup'];

async function sessionTypes() {
  const rows = (await bridgeGot('steps_catalog'))?.steps || [], kept = rows.filter((x) => !x.removed && x.step.kind !== 'app');
  return [...SESSION_TYPES.map((id) => kept.find((x) => x.step.id === id)).filter(Boolean), ...kept.filter((x) => x.made_by === 'user' && !SESSION_TYPES.includes(x.step.id))].map((x) => ({ ...x.step, icon: x.icon }));
}

const openSessions = () => Tabs.open({ kind: 'sessions', key: 'sessions' });
const paneShown = () => !!prefs.paneOpen && isSession(S.chatWith);
const openProgress = (role) => { pickChat(role); return setPane(true); };
function openChatProgress() {
  if (isSession(S.chatWith)) { showChat(); return setPane(true); }
  status('Open a session\'s chat first: its Progress shows this', 'bad');
  return null;
}
const togglePane = () => (paneShown() && !paneShutting ? setPane(false) : openChatProgress());

// The sheet covers the chat, so it never opens by itself at start.
prefs.paneOpen = false;
const PANE_NEW = new Map();
let paneAsks = 0, paneShutting = false, paneTile = 'goal', paneFrom = null;
async function setPane(open) {
  const pane = $('#progress-pane'), was = !pane.hidden, asked = ++paneAsks;
  paneShutting = !open && was;
  if (!open && was) await M3.motion.slide(pane, { marginRight: `-${pane.offsetWidth + 32}px` });
  pane.style.marginRight = '';
  if (asked !== paneAsks) return;
  paneShutting = false;
  prefs.paneOpen = open;
  if (open && !was) paneFrom = document.activeElement;
  if (!open) PANE_NEW.clear();
  paintPane(open);
  if (open && !was && !pane.hidden) $('#pane-close').focus();
  if (!open && was && paneFrom?.isConnected) paneFrom.focus();
  if (open && !was) pane.lastElementChild.scrollTop = 0;
  if (open && !was && !pane.hidden) M3.motion.slide(pane, { marginRight: [`-${pane.offsetWidth + 32}px`, '0px'] });
}

function paintPane(fresh = false) {
  const on = paneShown(), pane = $('#progress-pane');
  pane.hidden = $('#pane-scrim').hidden = !on;
  $('#chat-col').inert = on;
  if (on && (fresh || pane.dataset.who !== S.chatWith)) paintPaneBody(pane.dataset.who = S.chatWith);
  if (!on) delete pane.dataset.who;
  $('#pane-toggle')?.setAttribute('aria-pressed', String(on));
  const edge = $('#pane-edge');
  if (!edge.firstChild) edge.append(withId(M3.edgeTab({ icon: 'right_panel_open', label: Shortcuts.say('Open Progress', 'progressPane'), onClick: () => setPane(true) }), 'pane-open'));
  edge.hidden = on || !isSession(S.chatWith);
  Island.follow();
}

$('#pane-scrim').addEventListener('click', () => setPane(false));

function paintPaneBody(who) {
  $('#pane-head').replaceChildren(M3.header({ title: `Progress: ${roleName(who)}`, actions: [
    withId(M3.iconButton({ icon: 'refresh', label: 'Refresh', onClick: () => paintPane(true) }), null, { 'data-progress-refresh': who }),
    withId(M3.iconButton({ icon: 'close', label: Shortcuts.say('Close Progress', 'progressPane'), onClick: () => setPane(false) }), 'pane-close')] }));
  paintProgress(who, $('#pane-progress'));
}

function repaintSessions() {
  if ((S.layout?.groups || []).some((g) => g.tabs.some((t) => t.kind === 'sessions'))) Tabs.repaint('sessions');
  if (paneShown()) paintProgress(S.chatWith, $('#pane-progress'));
}
const countLine = (s) => (s.decisions || s.parked) ? h('div', { class: 'flex items-center gap-3 text-label-medium text-on-surface-variant', 'data-session-counts': s.name },
  [['gavel', s.decisions, 'decision'], ['inventory_2', s.parked, 'parked item']].filter(([, n]) => n).map(([icon, n, word]) =>
    h('span', { class: 'flex items-center gap-1', title: plural(n, word) }, M3.icon(icon, { size: 16 }), String(n)))) : null;

function cardActions(s) {
  const stopped = stateOf(s) === 'stopped', pressed = (run) => (e) => { e.stopPropagation(); run(s.name); };
  const open = (label, icon, run) => (stopped ? M3.iconButton({ icon, label, onClick: pressed(run) }) : M3.button({ label, icon, variant: 'text', size: 32, onClick: pressed(run) }));
  return h('div', { class: 'mt-1 flex items-center gap-2' },
    stopped && withId(M3.button({ label: 'Resume', icon: 'play_arrow', size: 32, onClick: pressed(resumeSession) }), null, { 'data-session-resume': s.name }),
    withId(open('Terminal', 'terminal', openSession), null, { 'data-session-terminal': s.name }),
    withId(open('Progress', 'timeline', openProgress), null, { 'data-session-progress': s.name }));
}

function sessionCard(s) {
  const [role, word] = sessionLook(s);
  const checks = s.goal?.checks || [], done = checks.filter((c) => c.done).length;
  const line = (icon, text, cls = 'text-on-surface-variant') => h('div', { class: `flex items-start gap-1.5 text-body-small ${cls}` }, M3.icon(icon, { size: 16, cls: 'shrink-0' }), h('span', { class: 'min-w-0 line-clamp-2', text }));
  const ended = s.state === 'ended';
  const card = M3.card({ variant: 'outlined', onClick: ended ? undefined : () => { pickChat(s.name); showChat(); }, children: [
    h('div', { class: 'flex items-center gap-2' }, M3.icon(s.icon, { size: 20, cls: 'shrink-0 text-on-surface-variant' }), h('span', { class: 'min-w-0 flex-1 truncate text-title-medium-emphasized text-on-surface', text: s.label }),
      M3.statusBadge({ role, label: word, icon: null, small: true })),
    h('span', { class: 'text-body-small text-on-surface-variant', text: sessionModel(s.model) }),
    h('div', { class: 'text-body-medium text-on-surface', text: s.goal ? s.goal.by_end : 'No goal yet.' }),
    checks.length > 0 && h('div', { class: 'flex flex-col gap-0.5' }, h('span', { class: 'text-label-medium text-on-surface-variant', text: `${done} of ${plural(checks.length, 'check')} done` }),
      checks.slice(0, 4).map((c) => line(c.done ? 'check_circle' : 'radio_button_unchecked', c.text, c.done ? 'text-on-surface' : 'text-on-surface-variant'))),
    s.now && h('div', { class: 'mt-1 flex flex-col gap-0.5' }, h('span', { class: 'text-label-medium text-on-surface-variant', text: 'Last update' }),
      h('span', { class: 'line-clamp-2 text-body-small text-on-surface', text: s.now })),
    countLine(s),
    s.handoff && h('div', { class: 'mt-1 flex' }, M3.statusBadge({ role: 'success', label: 'Handoff ready', icon: null, small: true })),
    !ended && cardActions(s)] });
  card.classList.add('w-72');
  card.dataset.session = s.name;
  return card;
}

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
  changed: ['check_circle', 'text-success-icon'], dropped: ['cancel', 'text-outline'], assumed: ['help', 'text-secondary'] };
const itemIcon = (state, words) => { const [glyph, cls] = ITEM_LOOK[state] || ITEM_LOOK.todo; return M3.icon(glyph || M3.runningGlyph(words), { size: 18, cls: `shrink-0 ${cls}` }); };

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
const HELD_ICONS = { stopped: 'stop_circle', waiting: 'front_hand', resuming: 'play_arrow', unknown: 'help' };
function doneBadge(who, now) {
  const row = sessionRow(who), [role, label] = sessionLook(row);
  if (HELD_ICONS[stateOf(row)]) return M3.statusBadge({ role, label, icon: null, small: true });
  const badge = M3.statusBadge({ role: now ? 'info' : 'success', label: now ? 'running' : 'done', icon: null, small: true });
  if (!now && WAS_RUNNING.get(who)) requestAnimationFrame(() => { M3.motion.pop(badge); M3.motion.burst(badge); });
  WAS_RUNNING.set(who, now);
  return badge;
}

const UNFOLDED = new Set();
function unfolds(key, more, ...parts) {
  const open = UNFOLDED.has(key), body = h('div', { class: 'flex flex-col gap-1 pb-1 pl-7', hidden: !open }, more);
  const arrow = M3.icon('chevron_right', { size: 18, cls: `shrink-0 text-on-surface-variant ${open ? 'rotate-90' : ''}` });
  const line = M3.openRow({ title: 'Show or hide the details', cls: 'flex w-full items-start gap-2 py-1', more: { 'aria-expanded': String(open) }, onClick: () => {
    body.hidden = !body.hidden;
    if (body.hidden) UNFOLDED.delete(key); else UNFOLDED.add(key);
    arrow.classList.toggle('rotate-90', !body.hidden);
    line.setAttribute('aria-expanded', String(!body.hidden));
  } }, ...parts, arrow);
  return [line, body];
}

const FINISHED = ['done', 'changed'];
const turnOf = (x) => (x.state === 'assumed' && !x.answer ? 0 : x.state === 'doing' ? 1 : 2);
function workRow(x) {
  const parts = [itemIcon(x.state, x.title), h('span', { class: 'flex min-w-0 flex-1 flex-col' }, h('span', { class: 'text-pretty text-body-medium text-on-surface', text: x.title }),
    x.state === 'changed' && panelLine('Differs from the plan'))];
  const more = [x.note && panelLine(x.note), ...(x.evidence || []).map((e) => panelLine([e.kind, e.path, e.passed === 1 ? 'passed' : e.passed === 0 ? 'failed' : null].filter(Boolean).join(' · '), 'break-all font-mono text-label-medium text-on-surface-variant'))].filter(Boolean);
  const asks = x.state === 'assumed', plain = asks || !more.length;
  return h('div', { class: 'flex flex-col', 'data-progress-item': x.id },
    plain ? [h('span', { class: 'flex items-start gap-2 py-1' }, parts), h('div', { class: 'flex flex-col gap-1 pl-7' }, more)] : unfolds(x.id, more, ...parts),
    asks ? assumedAnswer(x) : x.answer && panelLine(`You answered: ${x.answer}`, 'pl-7 text-body-small text-on-surface-variant'));
}

const foldedList = (key, title, about, rows) => rows.length > 0 && h('div', { class: 'flex flex-col', 'data-work-fold': key }, unfolds(key, rows.map((r) => h('span', { class: 'break-words text-body-small text-on-surface-variant', title: r.whole, text: r.text })),
  h('span', { class: 'flex min-w-0 flex-1 flex-col' }, h('span', { class: 'text-body-medium text-on-surface', text: title }), about && panelLine(about))));

const APPROVED = [['commit', 'commit'], ['push', 'branch push', 'branch pushes'], ['pull-request', 'pull request'], ['', 'other']];
function approvedList(who) {
  const cards = (S.st?.cards || []).filter((c) => (c.state === 'approved' || c.state === 'used') && c.answered_at && sessionOf(c.by) === who);
  const stepsOf = (c) => c.exact.steps.filter((s) => c.on.includes(s.kind)).flatMap((s) => s.repositories.map(() => s.kind));
  const kinds = cards.flatMap((c) => (c.on ? stepsOf(c) : c.kind)).map((kind) => (APPROVED.some(([known]) => known === kind) ? kind : ''));
  const about = APPROVED.map(([kind, one, many]) => [kinds.filter((k) => k === kind).length, one, many]).filter(([n]) => n)
    .map(([n, one, many]) => (n > 1 && many ? `${n} ${many}` : plural(n, one))).join(', ');
  return foldedList(`${who}:approved`, `Approved: ${cards.length}`, about, cards.map((c) => ({ text: `${c.title || 'Approval'} · ${approvedBy(c)}` })));
}

function ranAs({ tool, what }) {
  if (!tool.startsWith('mcp__')) return `${tool}: ${what}`;
  const [, server, name] = tool.split('__');
  return `${capital(server.replaceAll('_', ' '))}: ${name.replace(/([a-z])([A-Z])/g, '$1 $2').replaceAll('_', ' ').toLowerCase()}`;
}
function ranList(who, allowed) {
  const calls = allowed.filter((a) => sessionOf(a.role) === who), times = Map.groupBy(calls, ranAs);
  return foldedList(`${who}:ran`, `Ran without asking: ${calls.length}`, 'You had allowed these',
    [...times].map(([text, same]) => ({ text: same.length > 1 ? `${text} · ${same.length} times` : text, whole: same.map((a) => a.what).join('\n') })));
}

function workCard(who, mine, allowed) {
  const assumed = mine.filter((x) => x.state === 'assumed').length, row = sessionRow(who), now = row?.state === 'working', held = HELD_ICONS[stateOf(row)];
  const rows = [...mine.toSorted((a, b) => turnOf(a) - turnOf(b)).map(workRow), approvedList(who), ranList(who, allowed)].filter(Boolean);
  const card = panelCard('work', M3.icon(now ? M3.runningGlyph() : held || 'check_circle', { size: 20, cls: `shrink-0 ${now ? 'text-primary' : held ? 'text-on-surface-variant' : 'text-success-icon'}` }), 'Work', rows,
  { empty: 'Nothing on its list yet.', variant: 'filled', count: mine.length ? `${mine.filter((x) => FINISHED.includes(x.state)).length} of ${mine.length} done` : '', badges: [
    doneBadge(who, now),
    assumed > 0 && M3.statusBadge({ role: 'warn', label: `${assumed} assumed`, icon: null, small: true })] });
  card.dataset.progressSession = who;
  return card;
}

function panelCard(id, icon, title, rows, { empty = '', variant = 'outlined', count, badges, action } = {}) {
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
      if (e.key === 'Escape' && onCancel) { e.stopPropagation(); onCancel(); }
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
  const checks = goal?.checks || [], done = checks.filter((c) => c.done).length;
  if (goal && GOAL_EDIT.has(who)) {
    const cancel = () => { GOAL_DRAFTS.delete(who); GOAL_EDIT.delete(who); repaintSessions(); };
    return panelCard('goal', 'flag', 'Goal checks', [goalForm(who, { by_end: goal.by_end, checks: checks.map((c) => c.text), not_touching: goal.not_touching || '' }, { onCancel: cancel })]);
  }
  const edit = goal && !ended && withId(M3.iconButton({ icon: 'edit', label: 'Edit the goal', onClick: () => { GOAL_EDIT.add(who); repaintSessions(); } }), null, { 'data-goal': 'edit' });
  return panelCard('goal', 'flag', 'Goal checks', goal ? [
    h('p', { class: 'm-0 text-body-medium text-on-surface', text: goal.by_end }),
    checks.length > 0 && M3.linearProgress({ value: done, max: checks.length, label: `${done} of ${plural(checks.length, 'goal check')} done` }),
    ...checks.map((c) => h('div', { class: 'flex flex-col', 'data-goal-check': c.done ? 'ticked' : 'open' },
      h('span', { class: `flex items-start gap-2 text-body-medium ${c.done ? 'text-on-surface' : 'text-on-surface-variant'}` },
        M3.icon(c.done ? 'check_circle' : 'radio_button_unchecked', { size: 18, cls: `shrink-0 ${c.done ? 'text-success-icon' : 'text-outline'}` }), c.text),
      c.proof && panelLine(`Proof: ${c.proof}`, 'pl-7 text-body-small text-on-surface-variant'))),
    goal.not_touching && h('div', { class: 'mt-1 flex flex-col' }, panelLine('Not touching', 'text-label-medium text-on-surface-variant'),
      panelLine(goal.not_touching, 'text-body-small text-on-surface')),
    fileLink(`docs/goals/${who}.md`, 'Open the goal file')] : [],
  { empty: 'No goal yet.', variant: 'filled-high', action: edit, count: checks.length ? `${done} of ${checks.length} checked` : '' });
}

async function openNoteFile(path) {
  const find = () => TD.docs.find((d) => d.path === path)?.slug;
  await setPane(false);
  if (!find()) await refreshTaskDocs();
  return openDoc(find());
}
const fileLink = (path, label) => h('div', { class: 'flex' }, withId(M3.button({ label, icon: 'article', variant: 'text', size: 32,
  onClick: () => openNoteFile(path) }), null, { 'data-note-file': path }));

function nowCard(who, agents) {
  const row = sessionRow(who), state = stateOf(row), running = agents.filter((r) => r.state === 'working'), moving = running.length > 0 || state === 'working' || state === 'resuming';
  const words = state === 'working' ? liveList(who)?.doing : SessionStatus.waitsFor(who);
  return h('section', { class: `flex flex-col gap-2 rounded-large-increased p-4 ${moving ? 'bg-primary-container text-on-primary-container' : 'bg-surface-container-high text-on-surface'}`, 'data-happening': moving ? 'running' : state },
    h('h3', { class: 'm-0 text-label-medium-emphasized', text: 'Happening now' }),
    h('div', { class: 'flex items-center gap-3' }, moving ? M3.progressCircle({ size: 24, label: 'Working' }) : M3.icon(HELD_ICONS[state] || 'bedtime', { size: 24 }),
      h('span', { class: 'min-w-0 flex-1 text-title-medium-emphasized', text: !running.length ? sessionLook(row)[1] : running.some((r) => r.job) ? `${running.length} in the background` : plural(running.length, 'agent') + ' working' })),
    words && h('span', { class: 'text-body-medium', 'data-doing': '', text: words }),
    running.map((r) => jobRow(r, 'flex w-full items-center gap-2 text-body-medium', { 'data-agent': 'working' }, M3.movingIcon({ icon: Jobs.icon(r) }), h('span', { class: 'min-w-0 flex-1', text: r.working_on }), h('span', { class: 'shrink-0 text-label-medium', text: hm(Jobs.start(r)) }))));
}
const jobRow = (r, cls, more, ...parts) => (r?.job?.output ? M3.openRow({ title: 'Open its output', cls, more, onClick: () => Jobs.open(r) }, ...parts) : h('span', { ...more, class: cls }, ...parts));

function paneTiles({ s, parked, decisions, unread }) {
  const checks = s?.goal?.checks || [], read = (what, value) => (unread.includes(what) ? '–' : value);
  const tile = (id, icon, value, label, tone) => withId(M3.statTile({ icon, value, label, tone, selected: paneTile === id, onClick: () => { paneTile = id; repaintSessions(); } }), null, { 'data-pane-tile': id });
  return h('div', { class: 'flex gap-2', role: 'group', 'aria-label': 'Show' },
    tile('goal', 'flag', read('goal', checks.length ? `${checks.filter((c) => c.done).length}/${checks.length}` : '0'), 'done', 'secondary'),
    tile('parked', 'inventory_2', read('parked items', String(parked.length)), 'parked', 'warn'), tile('decisions', 'gavel', read('decisions', String(decisions.length)), 'decided', 'tertiary'));
}

const HAPPENED = { check: ['flag', 'Goal check done', 'text-success-icon'], decision: ['gavel', 'Decided', 'text-tertiary'], parked: ['inventory_2', 'Parked', 'text-warn-icon'], agent: ['task_alt', 'Agent finished', 'text-primary'], finished: ['task_alt', '', 'text-success-icon'], failed: ['error', '', 'text-error'] };
const HAPPENED_SHOWN = 8;
function happenedRows({ s, agents, decisions, parked }, fresh) {
  const row = (kind, key, text, at) => ({ kind, text, at, isNew: fresh.has(`${kind}:${key}`) });
  const checks = (s?.goal?.checks || []).filter((c) => c.done && fresh.has(`check:${c.text}`)).map((c) => row('check', c.text, c.text, ''));
  const dated = [...decisions.map((d) => row('decision', d.id, d.what, d.at)), ...parked.map((p) => row('parked', p.text, p.text, p.at)),
    ...agents.filter((r) => r.state === 'done').map((r) => ({ ...row('agent', `${r.agent}:${r.at}`, r.working_on, r.at), ...(r.job && { kind: r.job.failed ? 'failed' : 'finished', of: r }) }))].sort((a, b) => b.at.localeCompare(a.at));
  return [...checks, ...dated].slice(0, HAPPENED_SHOWN);
}
function happenedList(rows) {
  const line = ({ kind, text, at, isNew, of }) => { const [glyph, word, tint] = HAPPENED[kind]; return h('li', { class: 'flex items-start gap-3', 'data-happened': kind, 'data-new': isNew ? '' : null },
    M3.icon(glyph, { size: 20, cls: `shrink-0 ${tint}` }), jobRow(of, 'flex min-w-0 flex-1 flex-col', {}, h('span', { class: 'text-body-medium text-on-surface', text }), panelLine(word || Jobs.ended(of), 'text-label-small text-on-surface-variant')),
    isNew && M3.statusBadge({ role: 'info', label: 'New', icon: null, small: true }), panelLine(at.includes('T') ? hm(at) : at.slice(5), 'shrink-0 text-label-medium text-on-surface-variant')); };
  return h('section', { class: 'flex flex-col gap-2 px-2' }, h('h3', { class: 'm-0 text-title-small-emphasized text-on-surface', text: 'What happened' }),
    rows.length ? h('ul', { class: 'm-0 flex list-none flex-col gap-3 p-0' }, rows.map(line)) : panelLine('Nothing yet.', 'text-body-medium text-on-surface-variant'));
}

const decisionsCard = (said) => panelCard('decisions', 'gavel', 'Decisions', said.toReversed().map((d) => h('div', { class: 'flex flex-col', 'data-decision': d.id },
  h('div', { class: 'flex items-baseline gap-2' }, panelLine(d.what, 'min-w-0 flex-1 text-body-medium text-on-surface'), panelLine(hm(d.at), 'shrink-0 text-label-medium text-on-surface-variant')), d.reason && panelLine(d.reason), d.advice && panelLine(`Your choice over the advice: ${d.advice}`))),
{ empty: 'No decisions yet.', variant: 'filled-high', count: said.length ? String(said.length) : '' });

const parkedCard = (open, done) => panelCard('parked', 'inventory_2', 'Parked', [
  ...open.map((p) => h('div', { class: 'flex items-start gap-2', 'data-parked': 'open' }, panelLine(p.text, 'min-w-0 flex-1 text-body-medium text-on-surface'),
    M3.statusBadge({ role: 'warn', label: 'to decide', icon: null, small: true }))),
  ...done.map((p) => h('div', { class: 'flex flex-col', 'data-parked': 'decided' }, panelLine(p.text, 'text-body-medium text-on-surface-variant line-through'), panelLine(capital(p.outcome)))),
  open.length + done.length > 0 && fileLink('docs/parked.md', 'Open the parked file')].filter(Boolean),
{ empty: 'Nothing parked.', variant: 'filled-high', count: open.length ? `${open.length} to decide` : done.length ? `${done.length} decided` : '' });

const unreadLine = (what, who, host) => h('div', { class: 'flex items-center gap-2 text-body-medium text-error', role: 'alert', 'data-unread': '' },
  h('span', { class: 'min-w-0 flex-1', text: `Could not read: ${what.join(', ')}.` }), M3.button({ label: 'Try again', variant: 'text', onClick: () => paintProgress(who, host) }));

async function readProgress(who) {
  const [team, prog, dec, park, board] = await Promise.all([bridgeGot('sessions'), bridgeGot('progress_list'), bridgeGot('decisions_list'), bridgeGot('parked_list'), bridgeGot('agents_board', { role: who })]);
  const unread = [[team, 'goal'], [prog, 'work'], [dec, 'decisions'], [park, 'parked items'], [board, 'agents']].filter(([r]) => !r).map(([, what]) => what);
  const s = (team?.sessions || []).find((x) => x.name === who), label = s?.label || roleName(who);
  const mine = (prog?.items || []).filter((x) => (x.session || x.step) === who), parkedBy = (p) => p.by === label;
  const agents = board?.agents || [], decisions = (dec?.decisions || []).filter((d) => sessionOf(d.by) === who), parked = (park?.items || []).filter(parkedBy);
  return { who, s, agents, decisions, parked, decided: (park?.decided || []).filter(parkedBy), mine, allowed: prog?.allowed || [], unread };
}

async function paintProgress(who, host) {
  const asked = host.progressAsked = (host.progressAsked || 0) + 1, now = await readProgress(who);
  if (asked !== host.progressAsked) return;
  const { s, agents, decisions, parked, unread } = now, got = (what) => !unread.includes(what);
  if (!unread.length) PANE_NEW.set(who, new Set([...(PANE_NEW.get(who) || []), ...ProgressSeen.look(now)]));
  const detail = { goal: () => got('goal') && goalCard(s?.goal, who, s?.state === 'ended'), parked: () => got('parked items') && parkedCard(parked, now.decided), decisions: () => got('decisions') && decisionsCard(decisions) }[paneTile];
  const work = got('work') && workCard(who, now.mine, now.allowed), asksYou = now.mine.some((x) => x.state === 'assumed' && !x.answer);
  host.replaceChildren(h('div', { class: 'flex flex-col gap-3', 'data-progress-panel': who },
    REFS.opened && openedCard(REFS.opened), unread.length ? unreadLine(unread, who, host) : null, nowCard(who, agents), asksYou && work, paneTiles(now), detail(),
    happenedList(happenedRows(now, PANE_NEW.get(who) || new Set())), !asksYou && work));
}

const RECORD_TITLE = { review: (x) => `Review ${x.handle}, round ${x.round}`, error: (x) => x.summary, terminal: (x) => `Terminal ${x.handle}`, chat: (x) => x.title,
  session: (x) => roleName(x.handle), user: () => 'You', app: () => 'ai_sloth', comment: (x) => x.record?.body || `Comment ${x.handle}`,
  message: (x) => `Message ${x.handle}` };
const VERDICT_ROLE = { approve: 'success', request_changes: 'warn', comment: 'neutral' };
function recordCard({ module, address, ...r }) {
  const x = r[module], chip = (link, label) => M3.linkChip({ kind: refParts(link)[0], ref: refParts(link)[1], label });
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
const cardLabel = (text) => h('span', { class: 'mt-2 text-label-large-emphasized text-on-surface', text });
function openedBody(body) {
  if (!body || typeof body !== 'object') return body && md(String(body));
  if (Array.isArray(body.cases)) return caseList(body.cases, body.show || 4);
  const words = (x) => (x && typeof x === 'object' ? Object.values(x).join(' · ') : String(x));
  const value = (v) => (Array.isArray(v) ? h('ul', {}, v.map((x) => h('li', {}, inline(words(x)).map((n) => dom(n))))) : md(typeof v === 'object' ? JSON.stringify(v) : String(v ?? '')));
  return Object.entries(body).map(([k, v]) => [cardLabel(k), value(v)]);
}
function openedCard(o) {
  const { module, decision, activity, card } = o;
  if (!decision && !activity) return recordCard(o);
  const row = decision || activity, said = decision ? 'decided' : row.answer;
  const body = openedBody(card?.body);
  return M3.card({ variant: 'filled', children: [h('div', { 'data-opened': `${module}:${row.id}`, class: 'flex flex-col gap-1' },
    h('div', { class: 'flex items-center gap-2' }, M3.icon(decision ? 'gavel' : OPENED_GLYPH[row.kind] || 'history', { size: 20, cls: 'text-task' }),
      h('h3', { class: 'm-0 min-w-0 flex-1 text-title-medium-emphasized text-on-surface' }, inline(decision ? row.what : card?.title || row.what).map((n) => dom(n))),
      M3.statusBadge({ role: M3.outcomeRole(said), label: said, icon: null, small: true })),
    h('span', { class: 'text-body-small text-on-surface-variant', text: [byName(row.by || row.session), hm(row.at)].filter(Boolean).join(' · ') }),
    decision && [cardLabel('Why'), md(row.reason), row.advice && [cardLabel('Your choice over the advice'), md(row.advice)]],
    card?.text && h('div', { class: 'md text-body-medium' }, md(card.text)),
    body && h('div', { class: 'md text-body-medium' }, body))] });
}
