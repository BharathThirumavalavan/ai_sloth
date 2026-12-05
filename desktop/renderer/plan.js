'use strict';

function paintStages() {
  if (S.st.sloth) readSteps();
  if (paintSteps()) { Statusbar.paintBar(); return; }
  const { stages, stage, plan } = S.st;
  const isPlan = (i) => S.st.stage_when?.[i] === 'plan_agreed';
  const go_ = (i) => (i > stage ? null : isPlan(i) ? 'Go to the plan in the chat' : i === 0 ? 'Go to the start of the chat' : `Go to where ${name_(i)} began in the chat`), name_ = (i) => stages[i].toLowerCase();
  const tags = stages.map((_, i) => approvalTag(S.st.stage_when?.[i]));
  const where = (i) => [i === stage ? 'The step now' : isPlan(i) && plan ? `Plan version ${plan.version}` : null, tags[i]?.cls === 'needs' ? tags[i].title : null, go_(i)].filter(Boolean).join(' · ') || null;
  keyed($('#grp-steps'), [stages, stage, plan?.version, S.st.stage_when, tags, S.st.agent_sign],() => M3.stageList({ stages: stageMarks().map((m, i) => ({ ...m, title: where(i) })), current: stage, onSelect: openStep }));
  foldSum('steps', `${stage} of ${stages.length} done · ${stages[stage]} now`, true);
  Statusbar.paintBar();
}

function stageMarks() {
  const { stages, stage, stage_when: when = [], agent_sign: signed } = S.st;
  return stages.map((name, k) => {
    const t = approvalTag(when[k]);
    return { name, you: (t && t.cls !== 'needs' && (t.said || t.title)) || k < stage, agent: k < stage || (k === stage && signed) || false };
  });
}

function approvalTag(sign) {
  if (sign !== 'plan_agreed' && sign !== 'building') return null;
  const cards = stepCards(sign);
  if (cards.some((c) => c.state === 'waiting')) return { cls: 'needs', text: 'needs you', title: 'An approval card waits for you' };
  const ok = cards.filter((c) => (c.state === 'approved' || c.state === 'used') && c.answered_at).sort((a, b) => (a.answered_at < b.answered_at ? 1 : -1))[0];
  if (ok) return ok.auto ? { cls: 'auto', text: `auto · ${hm(ok.answered_at)}`, title: `Approved by the window (Approve always), card ${ok.id}`, said: `Approved by the window (Approve always) at ${hm(ok.answered_at)}` }
    : { cls: 'you', text: `you · ${hm(ok.answered_at)}`, title: `Approved by you, card ${ok.id}`, said: `You've approved at ${hm(ok.answered_at)}` };
  const p = S.st.plan;
  return sign === 'plan_agreed' && p?.agreed ? { cls: 'you', text: `you · ${hm(p.agreed)}`, title: 'You agreed to the plan' } : null;
}

function stepCards(sign) {
  const all = (S.st.cards || []).filter((c) => c.kind === 'implement' && c.newest), piece = all.filter((c) => c.exact?.point);
  return sign === 'plan_agreed' ? all.filter((c) => !c.exact?.point) : piece.length ? piece : all;
}

function showRow(row) {
  S.stick = false;
  lightUp(row.el, 'start');
}

function openStep(i) {
  const at = S.st.stage_at?.[i], chat = $('#chat'), away = S.view !== 'chat', when = S.st.stage_when || [];
  back();
  if (away) return;
  if (S.st.plan && (when[i] === 'plan_agreed' || (i === S.st.stage && when[i] === 'building'))) {
    const plan = S.rows.findLast((r) => r.planRow);
    if (plan) showRow(plan);
    return;
  }
  S.stepShown = i;
  S.stepOpen = false;
  paintStep();
  const row = at && S.rows.find((r) => r.it.at >= at);
  if (row) showRow(row);
  else { S.stick = false; chat.scrollTop = i === 0 ? 0 : chat.scrollHeight; }
}

function paintStep() {
  const i = S.stepShown, box = $('#step-notes'), at = S.st.stage_at || [];
  if (i == null || i > S.st.stage) { S.stepShown = null; keyed(box, 'none', () => []); return; }
  if (i === S.st.stage) { paintStageCard(box); return; }
  const from = i === 0 ? '' : at[i], to = at.slice(i + 1).find(Boolean);
  const rows = from == null ? [] : S.rows.filter((r) => !r.planRow && r.it.at >= from && (!to || r.it.at < to));
  const says = (it) => (it.type === 'you' ? `You: ${it.text || plural((it.files || []).length, 'file')}` : it.type === 'card' ? 'An approval card' : it.title);
  const open = S.stepOpen, agreed = !!S.st.plan?.agreed;
  keyed(box, [i, from, rows.map((r) => r.key), open, agreed], () => h('div', { class: `plan-box${agreed ? ' approved' : ''}` },
    h('div', { class: 'plan-line' }, M3.pressMorph(h('button', { class: 'plan-head', 'aria-expanded': String(open), title: open ? 'Fold this step' : 'Open this step\'s messages',
      onclick: () => { S.stepOpen = !S.stepOpen; paintStep(); } }, h('span', { class: 'arrow' }), h('span', { class: 'eyebrow', text: S.st.stages[i] }),
      from ? h('span', { class: 'agreed', text: `began ${hm(from)}` }) : null, h('span', { class: 'sep', text: '·' }),
      h('span', { class: 'count', text: plural(rows.length, 'message') }))),
    withId(M3.iconButton({ icon: Files.icon('close'), label: 'Close this step', onClick: () => { S.stepShown = null; paintStep(); } }), null, { class: 'pin' })),
    open ? h('div', { class: 'plan-detail' }, rows.length ? rows.map((r) => M3.pressMorph(h('button', { class: 'step-note', title: 'Go to this message', onclick: () => showRow(r) },
      h('span', { class: 'when', text: hm(r.it.at) }), h('span', { class: 'said', text: says(r.it) }))))
      : h('div', { class: 'plan-hint', text: 'Nothing was said during this step yet.' })) : null));
}

function stageActions() {
  const sign = S.st.stage_when?.[S.st.stage], p = S.st.plan;
  const waiting = ['plan_agreed', 'building'].includes(sign) ? stepCards(sign).find((c) => c.state === 'waiting') : null;
  if (!waiting) return { waiting, blocked: p && !p.agreed && !S.st.sloth ? 'Type yes in the message box to agree the plan' : 'Nothing in this step waits for your approval' };
  return { waiting, onApprove: () => answerCard(waiting, 'approve'), onSendBack: (reason) => answerCard(waiting, 'change', undefined, reason) };
}

function paintStageCard(box) {
  const { stages, stage, stage_when: when = [] } = S.st, act = stageActions(), waiting = act.waiting;
  const needs = waiting ? [{ label: `Your approval: ${waiting.title}`, done: false }] : [{ label: 'Nothing waits for your approval', done: true }];
  keyed(box, ['stage', stages, stage, when, S.st.agent_sign, waiting && `${waiting.id}.${waiting.version}`],() => h('div', { class: 'relative min-h-0 overflow-y-auto' },
    M3.stageCard({ stages: stageMarks(), current: stage, needs, ...act }),
    h('span', { class: 'absolute right-4 top-4' }, M3.iconButton({ icon: 'close', label: 'Close this step', onClick: () => { S.stepShown = null; paintStep(); } }))));
}

const STEP = { planned: ['Next', 'next'], planning: ['Planning', 'now'], building: ['Building', 'now'], testing: ['Testing', 'now'], done: ['Done', 'done'] };
const LIVE_STEP = { PLAN: 'planning', REPLAN: 'planning', BUILD: 'building', FIX: 'building', TEST: 'testing' };
function liveByPoint() {
  const out = {};
  for (const [role, m] of Object.entries(S.team?.team || {})) {
    const k = m.state === 'working' && /^(PLAN|REPLAN|BUILD|FIX|TEST) Point (\d+)/.exec(m.asked?.[1] || '');
    if (k) out[k[2]] = { step: LIVE_STEP[k[1]], who: role };
  }
  return out;
}

function paintPlan() {
  const p = S.st.plan, planKey = p && `${p.version} ${!!p.agreed}`;
  if (p && S.planKey !== planKey) Object.assign(S, { planKey, planSince: Date.now() });
  const r = S.rows.findLast((x) => x.planRow);
  if (r) paintPlanRow(r);
  paintNow();
}

const IS_PATH = /\/|\.\w+(:\d+)?$/;
function planChanges(p) {
  return p.rows.map(([title, why, also], i) => {
    const [said, list = ''] = (p.details[i + 1] || '').split(/\s*Touches:\s*/), touches = list.split(',').map((t) => t.trim()).filter(Boolean);
    const words = touches.filter((t) => !IS_PATH.test(t));
    return { title, why, also, detail: words.length ? `${said} Touches: ${words.join(', ')}` : said, files: touches.filter((t) => IS_PATH.test(t)) };
  });
}

function planWork(p) {
  const working = liveByPoint();
  return planChanges(p).map((c, i) => {
    const s = p.steps?.[i] || { step: 'planned', latest: '' }, now = s.point != null && working[s.point], step = now ? now.step : s.step;
    return { title: c.title, why: c.why, latest: s.latest, who: now?.who, state: STEP[step][1], label: STEP[step][0] };
  });
}

const openTouched = (ref) => { const [, path, line] = /^(.*?)(?::(\d+))?$/.exec(ref); openFileBeside(path, line ? Number(line) : null); };

function paintPlanRow(r) {
  const current = r.it.version === S.st.plan?.version, p = current ? S.st.plan : S.st.plans.find((v) => v.version === r.it.version);
  r.el.hidden = !p || !!stepList();
  if (r.el.hidden) return;
  const open = !!S.planRowOpen[p.version];
  if (!current) {
    const toggle = () => { S.planRowOpen[p.version] = !open; paintPlanRow(r); };
    keyed(r.el, [p, open, S.st.plan?.version], () => h('div', { class: 'flex flex-col gap-2' },
      M3.pressMorph(h('button', { type: 'button', class: 'plan-old state-layer flex h-8 w-fit cursor-pointer items-center gap-2 rounded-full border-0 bg-transparent pl-1 pr-3 font-sans text-label-large text-on-surface-variant', 'aria-expanded': String(open), onclick: toggle },
        M3.icon(open ? 'expand_more' : 'chevron_right', { size: 20 }), h('span', { class: 'text-on-surface', text: `Plan v${p.version}` }), `replaced by version ${S.st.plan.version}`)),
      open ? M3.planList({ rows: planChanges(p), onFile: openTouched }) : null));
    return;
  }
  const work = p.agreed ? planWork(p) : null, act = stageActions();
  keyed(r.el, [p, S.st.stage, S.st.stages, S.st.stage_when, stageMarks(), work, act.waiting && `${act.waiting.id}.${act.waiting.version}`, S.st.sloth], () => withId(M3.stageCard({
    stages: stageMarks(), current: S.st.stage, ...act, onFile: openTouched,
    history: p.version > 1 ? `Replaced v${p.version - 1} at ${hm(p.at)}` : null,
    ...(work ? { work, badge: `Plan v${p.version}`, meta: `${work.filter((w) => w.state === 'done').length} of ${work.length} done` }
      : { plan: planChanges(p), badge: `v${p.version}`, note: `written ${hm(p.at)}`, lead: 'Nothing is built until you approve' }) }), null, { class: 'max-w-3xl' }));
}
