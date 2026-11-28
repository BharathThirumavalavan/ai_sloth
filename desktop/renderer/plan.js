'use strict';
// The steps of the task and its plan: the side bar's Steps, a step's own card, and the plan as one foldable row. Loaded after app.js, whose names it uses.

function paintStages() {
  const { stages, stage, plan } = S.st;
  const cls = (i) => (i < stage ? 'done' : i === stage ? 'now' : 'later');
  const mark = (i) => (i < stage ? '✓' : i === stage ? '●' : '○');
  const isPlan = (i) => S.st.stage_when?.[i] === 'plan_agreed';  // the steps are the user's to set: Plan is found by its sign, not its place
  const go_ = (i) => (i > stage ? null : isPlan(i) ? 'Go to the plan in the chat' : i === 0 ? 'Go to the start of the chat' : `Go to where ${name_(i)} began in the chat`), name_ = (i) => stages[i].toLowerCase();
  // names only: "now" and the plan's version are in the tooltip
  const where = (i) => [i === stage ? 'The step now' : isPlan(i) && plan ? `Plan version ${plan.version}` : null, go_(i)].filter(Boolean).join(' · ') || null;
  const tags = stages.map((_, i) => approvalTag(S.st.stage_when?.[i]));
  keyed($('#grp-steps'), [stages, stage, plan?.version, S.st.stage_when, tags], () => stages.map((name, i) => h(i <= stage ? 'button' : 'div', { class: `row step ${cls(i)}${i === stage ? ' current' : ''}`, 'data-step': i <= stage ? i : null, title: where(i) },
    // an approved step says so by its green check and its tooltip; only "needs you" stays as words, since it asks for action
    h('span', { class: `mark${tags[i] && tags[i].cls !== 'needs' && i < stage ? ' approved' : ''}`, text: mark(i), title: tags[i] && tags[i].cls !== 'needs' ? tags[i].said : null }), h('span', { text: name }),
    tags[i]?.cls === 'needs' ? h('span', { class: 'step-needs s-waiting', text: '●', title: tags[i].title, 'aria-label': tags[i].title }) : null)));
  foldSum('steps', `${stage} of ${stages.length} done · ${stages[stage]} now`, true);
  Statusbar.paintBar();
}

// Asked for (design board 8): who let a step happen, read only from what is on record. Only two signs are an approval:
// the plan agreed (the plan's card, or a typed yes) and work approved for edits (a card for one piece, else the plan's
// card, which approves every piece). A card still waiting: "needs you"; approved by the user: "you · time"; approved by
// the window under "Approve always": "auto · time". Any other step: no tag.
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

// The newest plan cards that let the step with this sign happen: the plan's own card for Plan, the cards of each piece
// (else the plan's card) for Build.
function stepCards(sign) {
  const all = (S.st.cards || []).filter((c) => c.kind === 'implement' && c.newest), piece = all.filter((c) => c.exact?.point);
  return sign === 'plan_agreed' ? all.filter((c) => !c.exact?.point) : piece.length ? piece : all;
}

function light(el) {
  el.scrollIntoView({ block: 'start', behavior: 'smooth' });
  el.classList.remove('lit');
  void el.offsetWidth;  // restarts the animation
  el.classList.add('lit');
}

function showRow(row) {
  S.stick = false;
  light(row.el);
}

// A step that was reached: Plan goes to the plan's message in the chat, opened; the others go to the place in the chat
// where that step began and show the step's own card (what was said during it).
function onStepClick(e) {
  const el = e.target.closest('[data-step]');
  if (!el) return;
  const i = Number(el.dataset.step), at = S.st.stage_at?.[i], chat = $('#chat'), away = S.view !== 'chat';
  back();
  if (away) return;  // from another page a step only brings the chat back; a step opens only when clicked on the chat
  if (S.st.stage_when?.[i] === 'plan_agreed' && S.st.plan) {
    const plan = S.rows.findLast((r) => r.planRow);
    if (plan) { S.planRowOpen[plan.it.version] = true; paintPlanRow(plan); showRow(plan); }
    return;
  }
  S.stepShown = i;
  S.stepOpen = false;  // a step's card opens folded: its head line, its messages on a click
  paintStep();
  const row = at && S.rows.find((r) => r.it.at >= at);
  if (row) showRow(row);
  else { S.stick = false; chat.scrollTop = i === 0 ? 0 : chat.scrollHeight; }
}

// A step's card, in the plan's box: the notes and the user's own lines from when the step began until the next one did.
// Folded it is its head line; a click opens the list, each line going to its message. "close" takes it away.
function paintStep() {
  const i = S.stepShown, box = $('#step-notes'), at = S.st.stage_at || [];
  if (i == null || i > S.st.stage) { S.stepShown = null; keyed(box, 'none', () => []); return; }
  if (i === S.st.stage) { paintStageCard(box); return; }
  const from = i === 0 ? '' : at[i], to = at.slice(i + 1).find(Boolean);
  const rows = from == null ? [] : S.rows.filter((r) => !r.planRow && r.it.at >= from && (!to || r.it.at < to));
  const says = (it) => (it.type === 'you' ? `You: ${it.text || plural((it.files || []).length, 'file')}` : it.type === 'card' ? 'An approval card' : it.title);
  const open = S.stepOpen, agreed = !!S.st.plan?.agreed;  // neutral until the plan is agreed, then green like it
  keyed(box, [i, from, rows.map((r) => r.key), open, agreed], () => h('div', { class: `plan-box${agreed ? ' approved' : ''}` },
    h('div', { class: 'plan-line' }, h('button', { class: 'plan-head', 'aria-expanded': String(open), title: open ? 'Fold this step' : 'Open this step\'s messages',
      onclick: () => { S.stepOpen = !S.stepOpen; paintStep(); } }, h('span', { class: 'arrow' }), h('span', { class: 'eyebrow', text: S.st.stages[i] }),
      from ? h('span', { class: 'agreed', text: `began ${hm(from)}` }) : null, h('span', { class: 'sep', text: '·' }),
      h('span', { class: 'count', text: plural(rows.length, 'message') })),
    h('button', { class: 'pin', 'aria-label': 'Close this step', title: 'Close this step', onclick: () => { S.stepShown = null; paintStep(); } }, Files.icon('close'))),
    open ? h('div', { class: 'plan-detail' }, rows.length ? rows.map((r) => h('button', { class: 'step-note', title: 'Go to this message', onclick: () => showRow(r) },
      h('span', { class: 'when', text: hm(r.it.at) }), h('span', { class: 'said', text: says(r.it) })))
      : h('div', { class: 'plan-hint', text: 'Nothing was said during this step yet.' })) : null));
}

// The step now, as a card: every step in a strip, what this one needs, both sign-offs, Approve and Send back. Only a
// plan card waiting for this step can be approved or sent back (with the reason as the change asked); with none the
// buttons say that nothing waits.
function paintStageCard(box) {
  const { stages, stage, stage_when: when = [], plan } = S.st;
  const sign = when[stage], waiting = ['plan_agreed', 'building'].includes(sign) ? stepCards(sign).find((c) => c.state === 'waiting') : null;
  const signed = (k) => k < stage || ['you', 'auto'].includes(approvalTag(when[k])?.cls);
  const rows = sign === 'building' && plan?.agreed ? plan.rows.map((r, n) => ({ label: r[0], done: plan.steps?.[n]?.step === 'done' })) : [];
  const needs = [waiting && { label: `Your approval: ${waiting.title}`, done: false }, ...rows].filter(Boolean);
  const none = () => status('Nothing in this step waits for your approval.');
  keyed(box, ['stage', stages, stage, when, waiting && `${waiting.id}.${waiting.version}`, needs], () => h('div', { class: 'relative min-h-0 overflow-y-auto' },
    M3.stageCard({ stages: stages.map((name, k) => ({ name, you: signed(k), agent: k < stage })), current: stage,
      needs: needs.length ? needs : [{ label: 'Nothing waits for your approval', done: true }],
      onApprove: waiting ? () => answerCard(waiting, 'approve') : none,
      onSendBack: waiting ? (reason) => answerCard(waiting, 'change', undefined, reason) : none }),
    h('span', { class: 'absolute right-2 top-2' }, M3.iconButton({ icon: 'close', label: 'Close this step', onClick: () => { S.stepShown = null; paintStep(); } }))));
}

// ---- the plan: one foldable row, open by itself only while it waits for a yes ----------------------------------
// The plan and the work are one list: each row of the plan is a piece of work, with how far it got. Folded it is one
// line (the plan's version and state, a bar per row, the piece moving now); opened, the plan's lead and its table with
// each row's step. No plan: nothing at all. A plan waiting for the user's Approve is amber; its card is in the chat.
const STEP = { planned: ['next', 'step-planned'], planning: ['planning', 'step-building'], building: ['building', 'step-building'], testing: ['testing', 'step-testing'], done: ['✓ done', 'step-done'] };
const TRACK = ['planned', 'building', 'testing', 'done'];
// What each working session does now, by point: its last hand-off ("TEST Point 1 …") while it works. It wins over
// what the files say, so a row shows what the team is doing at this moment (a checked point being tested again
// shows testing).
const LIVE_STEP = { PLAN: 'planning', REPLAN: 'planning', BUILD: 'building', FIX: 'building', TEST: 'testing' };
function liveByPoint() {
  const out = {};
  for (const [role, m] of Object.entries(S.team?.team || {})) {
    const k = m.state === 'working' && /^(PLAN|REPLAN|BUILD|FIX|TEST) Point (\d+)/.exec(m.asked?.[1] || '');
    if (k) out[k[2]] = { step: LIVE_STEP[k[1]], who: role };
  }
  return out;
}

// The plan is a message in the chat, one for each version, at the time it was written. The current version is also
// kept at the top of the chat (pinned) until the user unpins it; that choice is remembered for each task.
const planPinned = () => !prefs.planUnpinned?.[S.st.issue];
function pinPlan(on) {
  prefs.planUnpinned = { ...prefs.planUnpinned, [S.st.issue]: !on };
  savePrefs();
  paintPlan();
  paintItems();
}
// A pin drawn as a pin: outlined when off, filled when on. Its words are in the button's label and tooltip.
function pinIcon() {
  const s = h('span', { class: 'pin-icon', 'aria-hidden': 'true' });
  s.innerHTML = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" stroke-linecap="round"><path d="M5.5 1.8h5l-.7 4.4 2.4 2.6H3.8l2.4-2.6z"/><path d="M8 8.8v5.4"/></svg>';
  return s;
}
const pinButton = () => h('button', { class: `pin${planPinned() ? ' on' : ''}`, 'aria-label': planPinned() ? 'Unpin the plan' : 'Pin the plan', 'aria-pressed': String(planPinned()), onclick: () => pinPlan(!planPinned()),
  title: planPinned() ? 'Unpin: the plan stays in the chat, not at the top' : 'Pin: keep the plan at the top of the chat' }, pinIcon());

function paintPlan() {
  const p = S.st.plan, box = $('#plan');
  if (!p) { keyed(box, 'none', () => []); paintNow(); return; }
  // a new version, or a yes: folded again; a plan waiting for a typed yes (not an ai_sloth card) opens so it is read first
  const planKey = `${p.version} ${!!p.agreed}`;
  if (S.planKey !== planKey) Object.assign(S, { planKey, planOpen: !p.agreed && !S.st.sloth, planSince: Date.now() });
  if (!planPinned()) { keyed(box, 'unpinned', () => []); paintNow(); return; }
  keyed(box, [p, S.st.sloth, S.planOpen, liveByPoint()], () => planParts(p, S.planOpen, () => { S.planOpen = !S.planOpen; paintPlan(); }, true));
  paintNow();  // the bar was drawn again, or pinned or unpinned: what runs now moves with it
}

// A plan's message in the chat. An earlier version shows what was planned then, and that a later one replaced it.
function paintPlanRow(r) {
  const p = S.st.plans.find((v) => v.version === r.it.version);
  if (!p) return;
  const open = !!S.planRowOpen[p.version], current = p.version === S.st.plan?.version;
  const toggle = () => { S.planRowOpen[p.version] = !open; paintPlanRow(r); };
  keyed(r.el, [p, S.st.sloth, open, current, planPinned(), current && liveByPoint()], () => (current && planPinned() && !open
    ? h('div', { class: 'plan-line' }, h('button', { class: 'plan-head plan-marker', 'aria-expanded': 'false', title: 'The plan is pinned at the top. Click to open it here too', onclick: toggle },
      h('span', { class: 'rule' }), h('span', { class: 'eyebrow', text: `Plan v${p.version}` }), h("span", { text: `written ${hm(r.it.at)} · pinned at the top` }), h('span', { class: 'rule' })), pinButton())
    : planParts(p, open, toggle, current)));
}

// One plan as its line and, opened, its lead and table. `current`: the version in force (it can wait for a yes, it
// shows how far each row got, and it can be pinned).
function planParts(p, open, toggle, current) {
  const live = current && p.agreed;
  const working = live ? liveByPoint() : {};
  const n = p.rows.length, steps = p.rows.map((_, i) => {
    const s = (live && p.steps?.[i]) || { step: 'planned', latest: '' }, now = s.point != null && working[s.point];
    return now ? { ...s, step: now.step, who: now.who } : s;
  });
  const done = steps.filter((x) => x.step === 'done').length;
  const at = steps.findIndex((x) => x.step === 'planning' || x.step === 'building' || x.step === 'testing');
  const now = at >= 0 ? at : steps.findIndex((x) => x.step !== 'done');
  const track = (step, cls) => { const at = TRACK.indexOf(step === 'planning' ? 'building' : step);
    const said = ['Built', 'Tested', 'Done'].map((w, k) => `${w}: ${step === 'done' || at > k + 1 ? 'yes' : at === k + 1 ? 'now' : 'not yet'}`).join(' · ');
    return h('span', { class: `track ${cls}`, title: `The three dashes: built, tested, done. ${said}` }, TRACK.slice(1).map((t, k) => h('span', { class: step === 'done' || at > k + 1 ? 'seg on' : at === k + 1 ? 'seg at' : 'seg' }))); };
  const said = (st) => (st.who ? `${STEP[st.step][0]} · ${st.who}` : STEP[st.step][0]);  // a live step names who does it
  const labels = ['What changes', 'Why', 'What else it changes'], cols = Math.max(0, ...p.rows.map((r) => r.length));
  const table = !n ? null : h('div', { class: 'table-scroll md' }, h('table', {},
    h('thead', {}, h('tr', {}, h('th', { text: '#' }), labels.slice(0, cols).map((l) => h('th', { text: l })),
      live ? [h('th', { text: 'Progress' }), h('th', { text: 'Step' }), h('th', { text: 'Latest' })] : null)),
    h('tbody', {}, p.rows.map((cells, i) => {
      const why = p.details[i + 1], st = steps[i];
      const row = h('tr', { class: why ? 'plan-row' : '', title: why ? 'Click for why' : null, tabindex: why ? 0 : null, onclick: () => {
        if (!why) return;
        if (row.nextSibling?.classList?.contains('plan-why')) row.nextSibling.remove();
        else row.after(h('tr', { class: 'plan-why' }, h('td', {}), h('td', { colspan: cells.length + (live ? 3 : 0), text: why })));
      } }, h('td', { text: String(i + 1) }), cells.map((c) => h('td', { text: c })),
      live ? [h('td', {}, track(st.step, 'row-track')), h('td', { class: STEP[st.step][1], text: said(st) }), h('td', { class: 'latest', text: st.latest })] : null);
      return row;
    }))));
  const name = (i) => `${(p.rows[i][0] || '').replace(/\s+/g, ' ').slice(0, 60)} (${i + 1})`;
  const head = h('button', { class: `plan-head${!current ? '' : p.agreed ? ' approved' : ' waits'}`, 'aria-expanded': String(!!open),
    title: open ? 'Fold the plan' : 'Open the plan and every change', onclick: toggle },
  h('span', { class: 'arrow' }), h('span', { class: 'eyebrow', text: `Plan v${p.version}` }),
  p.agreed ? h('span', { class: 'ok', text: `✓ agreed ${hm(p.agreed)}` })
    : current ? h('span', { class: 'wait', text: S.st.sloth ? '⏳ waits for your Approve' : '⏳ waits for your yes' })
      : h('span', { class: 'agreed', text: 'not approved' }),
  h('span', { class: 'sep', text: '·' }),
  live && n ? [track(null, 'bar'), h('span', { class: 'count', text: `${done} of ${n} done` })]
    : h('span', { class: 'count', text: plural(n, 'change') }),
  !open && live && now >= 0 ? [h('span', { class: 'sep', text: '·' }), h('span', { class: 'piece', text: name(now) }),
    h('span', { class: STEP[steps[now].step][1], text: said(steps[now]) }),
    steps[now].latest ? h('span', { class: 'latest', text: `— ${steps[now].latest}` }) : null] : null,
  current && !p.agreed && !open ? [h('span', { class: 'sep', text: '·' }), h('span', { class: 'latest', text: 'nothing is built until you approve' })] : null,
  !current ? [h('span', { class: 'sep', text: '·' }), h('span', { class: 'latest', text: `replaced by version ${S.st.plan.version}` })] : null,
  current ? h('span', { class: 'plan-now' }) : null);
  if (live && n) head.querySelector('.bar').replaceChildren(...steps.map((x) => h('span', { class: `seg ${x.step === 'planning' ? 'building' : x.step}` })));
  if (live && n) head.querySelector('.bar').title = 'One dash per change in the plan: green done, blue being built or tested now, grey not started';
  // the plan is one box, its line and (opened) its detail inside, coloured as it stands: waiting amber, agreed green
  return h('div', { class: `plan-box${!current ? '' : p.agreed ? ' approved' : ' waits'}` }, h('div', { class: 'plan-line' }, head, current ? pinButton() : null),
    open ? h('div', { class: 'plan-detail' }, h('div', { class: 'md' }, md(p.lead)), n ? h('div', { class: 'plan-hint', text: 'Changes · click a row for why' }) : null, table) : null);
}

function wirePlan() {
  $('#grp-steps').addEventListener('click', onStepClick);
}
