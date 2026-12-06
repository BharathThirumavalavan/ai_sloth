'use strict';

const bridgeGot = async (cmd, args) => {
  const r = await api.call(cmd, args).catch(() => null);
  return r && !r.error && r.ok !== false ? r : null;
};

const STEP_STATE = { running: 'now', done: 'done', skipped: 'done' };
function stepList() {
  const st = S.st, when = st?.stage_when || [], at = st?.stage_at || [];
  const listed = S.stepsList?.issue === st?.issue && S.stepsList?.steps.length ? S.stepsList.steps : null;
  if (listed) return listed.map((r, i) => ({ id: r.id, name: r.name, state: STEP_STATE[r.status] || 'off', model: r.model, at: at[i] || null }));
  if (!when.length || !when.every((w) => typeof w === 'string' && w.startsWith('step:'))) return null;
  return when.map((w, i) => ({ id: w.slice(5), name: st.stages[i], state: i < st.stage ? 'done' : i === st.stage ? 'now' : 'off', at: at[i] || null }));
}

function stepRole(id) {
  const own = (S.st?.steps || []).findLast((x) => (x.step || x.id) === id)?.session, team = S.team?.team || {};
  const named = Object.keys(team).find((r) => team[r].step === id);
  if (named) return named;
  if (own) return team[own] ? own : null;
  return [id, id === 'test' ? 'tester' : 'builder', 'coordinator'].find((r) => team[r]) || null;
}
const runningHelpers = (role) => (S.team?.team?.[role]?.helpers || []).filter((x) => x.running).length;
const modelName = (m) => (m ? capital(String(m).replace(/^claude-/, '').split('-')[0]) : '');

function stepApprovals(steps, i) {
  const from = steps[i].at, to = steps.slice(i + 1).find((s) => s.at)?.at;
  return (S.st?.cards || []).filter((c) => (c.state === 'approved' || c.state === 'used') && c.answered_at && (!from || c.answered_at >= from) && (!to || c.answered_at < to));
}
const approvedBy = (c) => `${c.auto ? 'Approved by the window' : 'You'} · ${hm(c.answered_at)}`;

function railRows(steps) {
  const waiting = (S.st?.waiting?.length || 0) > 0;
  return steps.map((s) => {
    const role = stepRole(s.id);
    return { name: s.name, state: s.state, app: s.id === 'publish', onOpen: role && (() => showPeek(role)),
      status: s.state === 'done' && s.at ? `done · ${hm(s.at)}` : s.state === 'now' && waiting && s.id !== 'publish' ? 'needs you' : undefined };
  });
}

function decisionRows(steps) {
  const waiting = (S.st?.waiting?.length || 0) > 0;
  return steps.map((s, i) => [s, i]).filter(([s]) => s.state !== 'off').map(([s, i]) => {
    if (s.state === 'done') {
      const ok = stepApprovals(steps, i).at(-1);
      return { name: s.name, tag: ok ? 'approved' : 'done', meta: ok ? approvedBy(ok) : null };
    }
    const n = runningHelpers(stepRole(s.id));
    return { name: s.name, now: true, tag: waiting ? 'waiting for you' : 'running', tagRole: waiting ? 'warn' : 'info',
      meta: [n ? plural(n, 'helper') : null, modelName(s.model)].filter(Boolean).join(' · ') || null };
  });
}

function readSteps() {
  const key = JSON.stringify([S.st.issue, S.st.stages, S.st.stage]);
  if (S.stepsKey === key) return;
  S.stepsKey = key;
  const issue = S.st.issue;
  bridgeGot('steps_list').then((r) => {
    if (S.st?.issue !== issue) return;
    S.stepsList = r && { issue, flow: r.flow, size: r.size, steps: r.steps || [] };
    paintSteps();
    paintSideBar();
    offerStart();
    for (const key of ['progress', `issue:${issue}`]) if (Layout.groupOf(S.layout, key)) Tabs.repaint(key);
  });
}

function paintSteps() {
  const steps = S.st && stepList();
  if (!steps) return false;
  const rail = railRows(steps), rows = decisionRows(steps), left = steps.filter((s) => s.state === 'off').length;
  const now = steps.findIndex((s) => s.state === 'now'), size = S.stepsList?.issue === S.st.issue ? S.stepsList.size : null;
  keyed($('#grp-steps'), [rail, rail.map((r) => !!r.onOpen), rows, left, size], () => h('div', { class: 'flex flex-col gap-1 font-sans' },
    size && h('span', { class: 'self-end' }, M3.statusBadge({ role: 'neutral', label: capital(size), icon: null, small: true })),
    M3.stepRail({ steps: rail }),
    rows.length > 0 && h('div', { class: 'mt-3 flex h-6 items-center gap-2 px-2 text-label-medium text-on-surface-variant' }, M3.icon('timeline', { size: 16 }), 'Decision/Progress'),
    rows.map((r) => M3.decisionRow({ ...r, onOpen: openProgress })),
    rows.length > 0 && left > 0 && h('span', { class: 'px-2 text-label-medium text-on-surface-variant', text: `${left} more not started` })));
  foldSum('steps', now >= 0 ? `${now + 1} of ${steps.length} · ${steps[now].name}` : plural(steps.length, 'step'), true);
  return true;
}

const openProgress = () => Tabs.open({ kind: 'progress', key: 'progress' });
const ITEM_LOOK = { done: ['check_circle', 'text-success-icon'], doing: ['progress_activity', 'text-primary'], todo: ['radio_button_unchecked', 'text-outline'],
  changed: ['change_circle', 'text-secondary'], dropped: ['cancel', 'text-outline'], assumed: ['help', 'text-secondary'] };
const itemIcon = (state) => { const [glyph, cls] = ITEM_LOOK[state] || ITEM_LOOK.todo; return M3.icon(glyph, { size: 18, cls }); };
const stepFileOf = (row) => (S.st?.steps || []).find((x) => x.id === row)?.step || row;

function progressCard(s, i, steps, items, decisions, allowed) {
  const mine = items.filter((x) => stepFileOf(x.step) === s.id || (!x.step && s.state === 'now')), assumed = mine.filter((x) => x.state === 'assumed').length;
  const role = stepRole(s.id), ran = allowed.filter((a) => a.step === s.id || (!a.step && s.state === 'now' && (!a.role || a.role === role)));
  const approvals = stepApprovals(steps, i), said = decisions.filter((d) => stepFileOf(d.step) === s.id), now = s.state === 'now';
  const line = (text, cls = 'text-on-surface-variant') => h('p', { class: `m-0 text-body-medium ${cls}`, text });
  return M3.card({ variant: 'filled', children: [h('div', { class: 'flex flex-col gap-2' },
    h('div', { class: 'flex items-center gap-2' }, M3.icon(now ? 'progress_activity' : 'check_circle', { size: 20, cls: now ? 'text-primary' : 'text-success-icon' }),
      h('h3', { class: 'm-0 text-title-small-emphasized text-on-surface', text: s.name }),
      M3.statusBadge({ role: now ? 'info' : 'success', label: now ? 'running' : approvals.length ? 'approved' : 'done', icon: null, small: true }),
      assumed > 0 && M3.statusBadge({ role: 'warn', label: `${assumed} assumed`, icon: null, small: true })),
    approvals.map((c) => line(`${c.title || 'Approval'} · ${approvedBy(c)}`)),
    said.map((d) => h('div', { class: 'flex flex-col' }, line([d.by, d.at && hm(d.at), `Decided: ${d.what}`].filter(Boolean).join(' · '), 'text-on-surface'),
      d.reason && line(d.reason), d.advice && line(`Your choice over the advice: ${d.advice}`))),
    mine.length > 0 && h('span', { class: 'mt-1 text-label-medium text-on-surface-variant', text: now ? 'Where we are' : 'What was done' }),
    mine.map((x) => h('div', { class: 'flex flex-col' },
      h('span', { class: 'flex items-center gap-2 text-body-medium text-on-surface' }, itemIcon(x.state), x.title),
      x.note && h('span', { class: 'pl-6 text-body-small text-on-surface-variant', text: x.note }),
      (x.evidence || []).map((e) => h('span', { class: 'pl-6 font-mono text-label-medium text-on-surface-variant', text: [e.kind, e.path, e.passed === 1 ? 'passed' : e.passed === 0 ? 'failed' : null].filter(Boolean).join(' · ') })))),
    ran.map((a) => h('span', { class: 'flex items-center gap-2 text-body-small text-on-surface-variant' }, M3.icon('verified_user', { size: 16 }),
      h('span', { class: 'min-w-0 truncate font-mono', title: a.command, text: a.command }), [a.scope && (a.scope === 'once' ? 'allowed once' : `allowed for this ${a.scope}`), a.grant].filter(Boolean).join(' · '))))] });
}

const OPENED_GLYPH = { plan: 'assignment', question: 'quiz', cases: 'checklist' };
function openedCard({ module, decision, activity, card }) {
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
  const steps = (S.st && stepList()) || [], items = prog?.items || [], decisions = dec?.decisions || [];
  const asks = items.filter((x) => x.state === 'assumed');
  host.replaceChildren(h('div', { class: 'min-h-0 flex-1 overflow-y-auto bg-surface' }, h('div', { class: 'flex max-w-5xl items-start gap-4 p-6 font-sans' },
    h('div', { class: 'flex min-w-0 flex-1 flex-col gap-3' },
      h('div', { class: 'flex items-center gap-2' }, h('h2', { class: 'm-0 flex-1 text-title-large-emphasized text-on-surface', text: 'Progress' }),
        withId(M3.iconButton({ icon: 'refresh', label: 'Refresh', onClick: () => Tabs.repaint('progress') }), 'progress-refresh')),
      REFS.opened && openedCard(REFS.opened),
      prog?.doing_now && h('p', { class: 'm-0 flex items-center gap-2 text-body-medium text-on-surface' }, itemIcon('doing'), prog.doing_now),
      steps.map((s, i) => [s, i]).filter(([s]) => s.state !== 'off').map(([s, i]) => progressCard(s, i, steps, items, decisions, prog?.allowed || []))),
    asks.length > 0 && h('div', { class: 'flex w-80 shrink-0 flex-col gap-3' }, asks.map((x) => M3.card({ variant: 'filled', children: [h('div', { class: 'flex flex-col gap-1' },
      h('div', { class: 'flex items-center gap-2' }, h('h3', { class: 'm-0 flex-1 text-title-small-emphasized text-on-surface', text: 'Assumed' }),
        M3.statusBadge({ role: 'warn', label: 'waiting for you', icon: null, small: true })),
      h('p', { class: 'm-0 text-body-medium text-on-surface', text: x.title }),
      x.note && h('span', { class: 'text-body-small text-on-surface-variant', text: x.note }))] }))))));
}

Tabs.register('progress', { view: 'progress', glyph: 'timeline', name: () => 'Progress', title: () => 'Progress: steps, approvals, decisions and where the work is',
  icon: () => M3.icon('timeline', { size: 16 }), paint: (t, { host }) => paintProgress(host) });
