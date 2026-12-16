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
  return [...SESSION_TYPES.map((id) => kept.find((x) => x.step.id === id)).filter(Boolean), ...kept.filter((x) => x.made_by === 'user' && !SESSION_TYPES.includes(x.step.id))].map((x) => x.step);
}

async function typeMenu(anchor, label, start) {
  return M3.menu({ label, items: (await sessionTypes()).map((step) => ({ label: step.name, value: step.id, onClick: () => start(step) })) }).open(anchor);
}

const SESSION_STATES = { working: ['success', 'Working'], waiting: ['warn', 'Waiting for you'], idle: ['neutral', 'Idle'], stopped: ['neutral', 'Stopped'] };
const openSessions = () => Tabs.open({ kind: 'sessions', key: 'sessions' });
const repaintSessions = () => { if (Layout.groupOf(S.layout, 'sessions')) Tabs.repaint('sessions'); };

function sessionCard(s) {
  const [role, word] = SESSION_STATES[s.state] || ['neutral', capital(String(s.state || 'not known'))];
  const checks = s.goal?.checks || [], done = checks.filter((c) => c.done).length;
  const line = (icon, text, cls = 'text-on-surface-variant') => h('div', { class: `flex items-start gap-1.5 text-body-small ${cls}` }, M3.icon(icon, { size: 16, cls: 'shrink-0' }), h('span', { class: 'min-w-0 line-clamp-2', text }));
  const card = M3.card({ variant: 'outlined', onClick: () => { pickChat(s.name); showChat(); }, children: [
    h('div', { class: 'flex items-center gap-2' }, h('span', { class: 'min-w-0 flex-1 truncate text-title-medium-emphasized text-on-surface', text: s.label }),
      M3.statusBadge({ role, label: word, icon: null, small: true })),
    h('span', { class: 'text-body-small text-on-surface-variant', text: s.model || '' }),
    h('div', { class: 'text-body-medium text-on-surface', text: s.goal ? s.goal.by_end : 'No goal yet: it asks for one first.' }),
    checks.length > 0 && h('div', { class: 'flex flex-col gap-0.5' }, h('span', { class: 'text-label-medium text-on-surface-variant', text: `${done} of ${plural(checks.length, 'check')} done` }),
      checks.slice(0, 4).map((c) => line(c.done ? 'check_circle' : 'radio_button_unchecked', c.text, c.done ? 'text-on-surface' : 'text-on-surface-variant'))),
    s.now && h('div', { class: 'mt-1 flex flex-col gap-0.5' }, h('span', { class: 'text-label-medium text-on-surface-variant', text: 'Last update' }),
      h('span', { class: 'line-clamp-2 text-body-small text-on-surface', text: s.now })),
    s.handoff && h('div', { class: 'mt-1 flex' }, M3.statusBadge({ role: 'success', label: 'Handoff ready', icon: null, small: true })),
    h('div', { class: 'mt-1 flex' }, withId(M3.button({ label: 'Terminal', icon: 'terminal', variant: 'text', size: 32, onClick: (e) => { e.stopPropagation(); openSession(s.name); } }), null, { 'data-session-terminal': s.name }))] });
  card.classList.add('w-72');
  card.dataset.session = s.name;
  return card;
}

const pullRequestChips = (prs) => (prs || []).map((pr) => withId(M3.linkChip({ kind: 'web', ref: pr.url, label: `Pull request #${pr.number}`, site: false,
  onClick: (_, e) => { e.stopPropagation(); openLink(pr.url); } }), null, { 'data-pull-request': pr.number }));

async function paintSessions(host) {
  const got = await bridgeGot('sessions'), list = got?.sessions || [];
  host.replaceChildren(h('div', { class: 'min-h-0 flex-1 overflow-y-auto bg-surface' }, h('div', { class: 'flex flex-col gap-4 p-6 font-sans' },
    h('div', { class: 'flex items-center gap-2' }, h('h2', { class: 'm-0 flex-1 text-title-large-emphasized text-on-surface', text: 'Sessions' }), pullRequestChips(got?.pull_requests),
      withId(M3.iconButton({ icon: 'refresh', label: 'Refresh', onClick: () => Tabs.repaint('sessions') }), 'sessions-refresh')),
    list.length ? inGroups(list).map(([id, label, rows]) => h('section', { class: 'flex flex-col gap-2', 'data-board-group': id },
      h('h3', { class: 'm-0 flex items-center gap-2 text-title-small-emphasized text-on-surface' }, h('span', { text: label }), h('span', { class: 'text-on-surface-variant', text: String(rows.length) })),
      h('div', { class: 'flex flex-wrap items-start gap-3' }, rows.map(sessionCard))))
      : h('div', { class: 'empty', text: 'No sessions yet. Start one with + in Sessions.' }))));
}
Tabs.register('sessions', { view: 'sessions', glyph: 'dashboard', name: () => 'Sessions', title: () => 'Sessions: what each one is working on',
  icon: () => M3.icon('dashboard', { size: 16 }), paint: (t, { host }) => paintSessions(host) });

const openProgress = () => Tabs.open({ kind: 'progress', key: 'progress' });
const ITEM_LOOK = { done: ['check_circle', 'text-success-icon'], doing: [null, 'text-primary'], todo: ['radio_button_unchecked', 'text-outline'],
  changed: ['change_circle', 'text-secondary'], dropped: ['cancel', 'text-outline'], assumed: ['help', 'text-secondary'] };
const itemIcon = (state, words) => { const [glyph, cls] = ITEM_LOOK[state] || ITEM_LOOK.todo; return M3.icon(glyph || M3.runningGlyph(words), { size: 18, cls }); };

const sessionOf = (by) => String(by || '').replace(/^agent:/, '');
const approvedBy = (c) => `${c.auto ? 'Approved by the window' : 'You'} · ${hm(c.answered_at)}`;

function progressCard(who, mine, decisions, allowed) {
  const assumed = mine.filter((x) => x.state === 'assumed').length, now = sessionRow(who)?.state === 'working';
  const ran = allowed.filter((a) => sessionOf(a.role) === who), said = decisions.filter((d) => sessionOf(d.by) === who);
  const approvals = (S.st?.cards || []).filter((c) => (c.state === 'approved' || c.state === 'used') && c.answered_at && sessionOf(c.by) === who);
  const line = (text, cls = 'text-on-surface-variant') => h('p', { class: `m-0 text-body-medium ${cls}`, text });
  return M3.card({ variant: 'filled', children: [h('div', { class: 'flex flex-col gap-2', 'data-progress-session': who },
    h('div', { class: 'flex items-center gap-2' }, M3.icon(now ? M3.runningGlyph() : 'check_circle', { size: 20, cls: now ? 'text-primary' : 'text-success-icon' }),
      h('h3', { class: 'm-0 text-title-small-emphasized text-on-surface', text: who ? roleName(who) : 'This task' }),
      M3.statusBadge({ role: now ? 'info' : 'success', label: now ? 'running' : 'done', icon: null, small: true }),
      assumed > 0 && M3.statusBadge({ role: 'warn', label: `${assumed} assumed`, icon: null, small: true })),
    approvals.map((c) => line(`${c.title || 'Approval'} · ${approvedBy(c)}`)),
    said.map((d) => h('div', { class: 'flex flex-col' }, line([d.by, d.at && hm(d.at), `Decided: ${d.what}`].filter(Boolean).join(' · '), 'text-on-surface'),
      d.reason && line(d.reason), d.advice && line(`Your choice over the advice: ${d.advice}`))),
    mine.length > 0 && h('span', { class: 'mt-1 text-label-medium text-on-surface-variant', text: now ? 'Where we are' : 'What was done' }),
    mine.map((x) => h('div', { class: 'flex flex-col' },
      h('span', { class: 'flex items-center gap-2 text-body-medium text-on-surface' }, itemIcon(x.state, x.title), x.title),
      x.note && h('span', { class: 'pl-6 text-body-small text-on-surface-variant', text: x.note }),
      (x.evidence || []).map((e) => h('span', { class: 'pl-6 font-mono text-label-medium text-on-surface-variant', text: [e.kind, e.path, e.passed === 1 ? 'passed' : e.passed === 0 ? 'failed' : null].filter(Boolean).join(' · ') })))),
    ran.map((a) => h('span', { class: 'flex items-center gap-2 text-body-small text-on-surface-variant' }, M3.icon('verified_user', { size: 16 }),
      h('span', { class: 'min-w-0 truncate font-mono', title: a.command, text: a.command }), [a.scope && (a.scope === 'once' ? 'allowed once' : `allowed for this ${a.scope}`), a.grant].filter(Boolean).join(' · '))))] });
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
    h('span', { class: 'text-body-small text-on-surface-variant', text: [row.by || row.session, hm(row.at)].filter(Boolean).join(' · ') }),
    decision && [label('Why'), md(row.reason), row.advice && [label('Your choice over the advice'), md(row.advice)]],
    card?.text && h('div', { class: 'md text-body-medium' }, md(card.text)),
    body && h('div', { class: 'md text-body-medium' }, body))] });
}

async function paintProgress(host) {
  const [prog, dec] = await Promise.all([bridgeGot('progress_list'), bridgeGot('decisions_list')]);
  const items = prog?.items || [], decisions = dec?.decisions || [], allowed = prog?.allowed || [];
  const asks = items.filter((x) => x.state === 'assumed');
  const who = [...new Set([...items.map((x) => x.step), ...decisions.map((d) => d.by), ...allowed.map((a) => a.role)].map(sessionOf))];
  host.replaceChildren(h('div', { class: 'min-h-0 flex-1 overflow-y-auto bg-surface' }, h('div', { class: 'flex max-w-5xl items-start gap-4 p-6 font-sans' },
    h('div', { class: 'flex min-w-0 flex-1 flex-col gap-3' },
      h('div', { class: 'flex items-center gap-2' }, h('h2', { class: 'm-0 flex-1 text-title-large-emphasized text-on-surface', text: 'Progress' }),
        withId(M3.iconButton({ icon: 'refresh', label: 'Refresh', onClick: () => Tabs.repaint('progress') }), 'progress-refresh')),
      REFS.opened && openedCard(REFS.opened),
      prog?.doing_now && h('p', { class: 'm-0 flex items-center gap-2 text-body-medium text-on-surface' }, itemIcon('doing', prog.doing_now), prog.doing_now),
      who.map((w) => progressCard(w, items.filter((x) => sessionOf(x.step) === w), decisions, allowed))),
    asks.length > 0 && h('div', { class: 'flex w-80 shrink-0 flex-col gap-3' }, asks.map((x) => M3.card({ variant: 'filled', children: [h('div', { class: 'flex flex-col gap-1' },
      h('div', { class: 'flex items-center gap-2' }, h('h3', { class: 'm-0 flex-1 text-title-small-emphasized text-on-surface', text: 'Assumed' }),
        M3.statusBadge({ role: 'warn', label: 'waiting for you', icon: null, small: true })),
      h('p', { class: 'm-0 text-body-medium text-on-surface', text: x.title }),
      x.note && h('span', { class: 'text-body-small text-on-surface-variant', text: x.note }))] }))))));
}

Tabs.register('progress', { view: 'progress', glyph: 'timeline', name: () => 'Progress', title: () => 'Progress: each session\'s approvals, decisions and where its work is',
  icon: () => M3.icon('timeline', { size: 16 }), paint: (t, { host }) => paintProgress(host) });
