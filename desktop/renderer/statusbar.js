'use strict';
// What each session is on, in the status bar, and the 2px progress lines. After VS Code (MIT): statusbarpart.css and
// statusbarItem.ts for the items, progressbar.css and progressbar.ts for the line. The rows are group_read.progress's,
// read with the team every 2.5 s (bridge.py team). Loaded after shell.js, whose Status it fills.
(function (root) {
  const WORDS = 6, HELPERS = 2, TIP_MS = 500, DONE_MS = 200, LONG_MS = 10000;
  const STATES = { working: 'working', waiting: 'waiting for your approval', question: 'asks you a question', idle: 'idle', stopped: 'not running' };
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const short = (text) => { const w = String(text || '').trim().split(/\s+/).filter(Boolean); return w.length > WORDS ? `${w.slice(0, WORDS).join(' ')}…` : w.join(' '); };
  // the coordinator's count is plan rows done: it goes on the right side, not on its own item
  const count = (r) => (r.kind === 'session' && r.who !== 'coordinator' && Number.isInteger(r.step) && r.total ? `${r.step} of ${r.total}` : '');
  const busy = (state) => state === 'working' || state === 'waiting';
  // asks: a question of the team waits for the user; a coordinator not at work is then waiting for that answer
  const stateOf = (r, asks) => (r.who === 'coordinator' && asks && (r.state === 'idle' || r.state === 'waiting') ? 'question' : r.state);

  // The bar's items: one per session, then at most two of its helpers and "+n"; plan: the right side's words.
  function statusItems(progress, asks = false) {
    const left = [];
    for (const r of progress.filter((x) => x.kind === 'session')) {
      const state = stateOf(r, asks), n = count(r);
      const what = busy(state) ? r.doing : STATES[state];
      left.push({ id: `agent-${r.who}`, role: r.who, state, text: [cap(r.who), short(what)].filter(Boolean).join(' · '), count: n && ` · ${n}`,
        tip: [cap(r.who), what, n].filter(Boolean).join(' · '),
        label: [cap(r.who), STATES[state], busy(state) && r.doing, n && `step ${n}`].filter(Boolean).join(', ') });
      const helpers = progress.filter((x) => x.kind === 'helper' && x.parent === r.who);
      helpers.slice(0, HELPERS).forEach((x, i) => left.push({ id: `agent-${r.who}-${i}`, role: r.who, helper: true, text: `↳ ${short(x.doing)}`,
        tip: `A helper of the ${r.who}: ${x.doing}`, label: `A helper of the ${r.who}, ${x.doing}` }));
      if (helpers.length > HELPERS) {
        const more = helpers.length - HELPERS;
        left.push({ id: `agent-${r.who}-more`, role: r.who, helper: true, text: `+${more}`, tip: `${more} more helpers of the ${r.who}`, label: `${more} more helpers of the ${r.who}` });
      }
    }
    const c = progress.find((x) => x.kind === 'session' && x.who === 'coordinator');
    return { left, plan: c && Number.isInteger(c.step) && c.total ? `Plan ${c.step} of ${c.total} rows done` : null };
  }

  // What a line shows for some rows: discrete (step of total, while that session works or waits), infinite (someone
  // works, no count) or done (no one works).
  function lineState(rows) {
    const counted = rows.find((r) => count(r) && (r.state === 'working' || r.state === 'waiting'));
    if (counted) return { state: 'discrete', width: Math.min(100, (100 * counted.step) / counted.total) };
    return rows.some((r) => r.state === 'working') ? { state: 'infinite' } : { state: 'done' };
  }

  // ProgressBar's states on one .progress-line: done fills it and hides it after 200 ms; running for 10 s switches
  // to steps(100), VS Code's LONG_RUNNING_INFINITE_THRESHOLD.
  function paintLine(el, next) {
    const bit = el.querySelector('.progress-bit') || el.appendChild(Object.assign(document.createElement('div'), { className: 'progress-bit' }));
    const was = el.dataset.state || 'off';
    if (next.state === 'done') {
      if (was === 'off' || was === 'done') return;
      el.dataset.state = 'done';
      el.classList.remove('infinite', 'long', 'discrete');
      el.classList.add('done');
      bit.style.width = '';
      clearTimeout(el._hide);
      el._hide = setTimeout(() => { el.dataset.state = 'off'; el.classList.remove('done'); }, DONE_MS);
      return;
    }
    clearTimeout(el._hide);
    el.classList.remove('done');
    if (next.state === 'infinite') {
      if (was !== 'infinite') el._since = Date.now();
      el.classList.remove('discrete');
      el.classList.add('infinite');
      el.classList.toggle('long', Date.now() - el._since > LONG_MS);
      bit.style.width = '';
    } else {
      el.classList.remove('infinite', 'long');
      el.classList.add('discrete');
      bit.style.width = `${next.width}%`;
    }
    el.dataset.state = next.state;
  }

  const ago = (at) => {
    const m = Math.max(0, Math.floor((Date.now() - Date.parse(at)) / 60000));
    return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ${m % 60} min ago`;
  };

  // One line per session for the Team part's "N agents" popup: who and what it is doing now (statusItems' own words, helpers left out).
  const agentLines = (progress, asks = false) => statusItems(progress, asks).left.filter((it) => !it.helper).map((it) => ({ role: it.role, state: it.state, line: it.tip }));

  // ---- the bar's own items, in the user's order: HANDS-ON · folder · step · branch · Linear · board · ports on the left; the
  // limits and the errors on the right. Each is at most three words and is left out when there is nothing to say (the limits
  // say "unknown" instead: never a made-up number). The words are made here, apart from the page, so a test can read them.
  const USAGE = /session\s+(\d+)%.*?weekly\s+(\d+)%/i;
  const limitsText = (usage) => { const m = USAGE.exec(usage || ''); return m ? `Session ${m[1]}% | Week ${m[2]}%` : 'Limits unknown'; };
  // one ":12002 up", two ":12002 :14002 up", more "3 ports up"; services is the links' SERVICES: [[label, address, up]]
  function portsText(services) {
    const ports = (services || []).filter(([, , up]) => up).map(([label]) => /(\d{2,5})$/.exec(String(label).trim())?.[1]).filter(Boolean);
    return !ports.length ? '' : ports.length > 2 ? `${ports.length} ports up` : `${ports.map((p) => `:${p}`).join(' ')} up`;
  }
  const errorsText = (n) => (n ? `${n} error${n === 1 ? '' : 's'}` : '');

  function paintBar() {
    const sections = Object.fromEntries(S.team?.links || []), of = (name) => sections[name] || [];
    const set = (id, text, item = {}) => (text ? Status.set(id, { text, ...item }) : Status.remove(id));
    const cwd = S.st?.cwd || '';
    set('folder', cwd.split('/').filter(Boolean).at(-1), { order: 10, title: cwd });
    const branch = Array.isArray(SC?.repos) && SC.repos[0]?.branch;
    set('branch', branch, { order: 30, icon: 'branch', title: `The branch of ${SC?.repos?.[0]?.name || 'the folder'}` });
    const chip = (url, title) => ({ cls: 'sb-link text-teal-text underline', title, onClick: () => openLink(url) });
    const linear = of('LINEAR')[0], board = of('ARTIFACTS').find(([l]) => l === 'board');
    set('linear', linear && `Linear ${issueKey() || 'issue'}`, { order: 40, ...(linear && chip(linear[1], 'Open the Linear issue')) });
    set('board', board && 'Board', { order: 50, ...(board && chip(board[1], 'Open the task board')) });
    set('ports', portsText(of('SERVICES')), { order: 60, title: 'The task servers that are up' });
    $('#usage').textContent = limitsText(S.team?.usage);
  }

  // ---- the window ------------------------------------------------------------------------------------------------
  let ids = [], tip = null, tipTimer = null, pop = null, popAnchor = null;

  function paint() {
    const progress = S.team?.progress || [];
    const { left, plan } = statusItems(progress, (S.st?.waiting.length || 0) > 0);
    left.forEach((it, i) => {
      const kind = S.team?.team?.[it.role]?.kind;
      const el = Status.set(it.id, { order: 70 + i, text: it.text, count: it.count, ariaLabel: it.label, compact: !!it.helper,
        icon: it.helper ? null : ROLE_ICONS[kind] || 'code', cls: it.helper ? 'sb-agent sb-helper' : `sb-agent s-${it.state}`,
        onClick: (e) => togglePop(it.role, e.currentTarget) });
      el.dataset.tip = it.tip;
      el.dataset.role = it.role;
    });
    for (const id of ids) if (!left.some((it) => it.id === id)) Status.remove(id);
    ids = left.map((it) => it.id);
    if (plan) Status.set('plan', { side: 'right', order: 70, text: plan, title: 'Plan rows checked, out of all rows' });
    else Status.remove('plan');
    paintBar();
    paintLine(document.querySelector('#view-chat > .progress-line'), lineState(progress));
    for (const el of document.querySelectorAll('.progress-line[data-role]')) {
      paintLine(el, lineState(progress.filter((r) => (r.kind === 'session' && r.who === el.dataset.role) || (r.kind === 'helper' && r.parent === el.dataset.role))));
    }
    if (pop) fillPop(pop.dataset.role);
    const agents = document.getElementById('agents-pop');
    if (agents) agentsFill(agents);  // the box stays true while it is open
  }

  // A one-line tooltip after 500 ms, as VS Code's hover delegate.
  function showTip(el) {
    tip ||= document.body.appendChild(Object.assign(document.createElement('div'), { id: 'sb-tip', role: 'tooltip' }));
    tip.textContent = el.dataset.tip;
    tip.hidden = false;
    const r = el.getBoundingClientRect(), w = tip.offsetWidth;
    tip.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2))}px`;
    tip.style.bottom = `${innerHeight - r.top + 6}px`;
  }
  function hideTip() {
    clearTimeout(tipTimer);
    if (tip) tip.hidden = true;
  }

  // The box above an item, with VS Code's 10×5 beak: what the session is on, and its live screen a click away.
  function fillPop(role) {
    const progress = S.team?.progress || [], r = progress.find((x) => x.kind === 'session' && x.who === role);
    if (!r) return closePop();
    const helpers = progress.filter((x) => x.kind === 'helper' && x.parent === role), n = count(r);
    const state = stateOf(r, (S.st?.waiting.length || 0) > 0);
    const row = (label, value) => [h('dt', { text: label }), h('dd', {}, value)];
    return keyed(pop, [r, helpers, state, Math.floor(Date.now() / 60000)], () => [
      h('div', { class: 'sb-pop-head' }, h('span', { class: `role-dot s-${state}` }, Files.icon(ROLE_ICONS[S.team?.team?.[role]?.kind] || 'code')), `${cap(role)} · ${STATES[state]}`),
      h('dl', {},
        row('Doing', r.doing || 'nothing handed yet'),
        row('Plan row', r.rows.length ? r.rows.map(([k, what]) => `${k} · ${what}`).join('; ') : 'none'),
        row('Step', n || (role === 'coordinator' && r.total ? `plan: ${r.step} of ${r.total} rows done` : 'not counted')),
        row('Last update', r.at ? `${hm(r.at)} (${ago(r.at)})` : 'none yet'),
        row('Helpers', helpers.length ? helpers.map((x) => h('div', { text: `↳ ${x.doing}${x.at ? ` · started ${ago(x.at)}` : ''}` })) : 'none')),
      h('div', { class: 'sb-pop-foot' }, h('button', { type: 'button', class: 'tiny', text: 'Open live screen', onclick: () => { closePop(); go('peek', { role }); } })),
    ]);
  }
  function placePop() {
    const r = popAnchor.getBoundingClientRect(), w = pop.offsetWidth, x = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2));
    pop.style.left = `${x}px`;
    pop.style.bottom = `${innerHeight - r.top + 6}px`;
    pop.style.setProperty('--beak', `${r.left + r.width / 2 - x}px`);
  }
  function togglePop(role, anchor) {
    if (pop?.dataset.role === role) return closePop();
    closePop();
    hideTip();
    pop = document.body.appendChild(h('div', { id: 'sb-pop', class: 'sb-pop', role: 'dialog', 'aria-label': `What the ${role} is on`, 'data-role': role }));
    popAnchor = anchor;
    anchor.setAttribute('aria-expanded', 'true');
    fillPop(role);
    placePop();
    return pop.querySelector('button')?.focus();
  }
  function closePop() {
    popAnchor?.removeAttribute('aria-expanded');
    pop?.remove();
    pop = popAnchor = null;
  }

  function wire() {
    const bar = document.querySelector('#statusbar');
    bar.addEventListener('mouseover', (e) => {
      const el = e.target.closest('.sb-agent');
      if (!el || el.contains(e.relatedTarget)) return;
      hideTip();
      if (!pop) tipTimer = setTimeout(() => showTip(el), TIP_MS);
    });
    bar.addEventListener('mouseout', (e) => { const el = e.target.closest('.sb-agent'); if (el && !el.contains(e.relatedTarget)) hideTip(); });
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || !pop) return;
      e.stopPropagation();
      const back = popAnchor;
      closePop();
      back?.focus();
    }, true);
    document.addEventListener('mousedown', (e) => { if (pop && !pop.contains(e.target) && !popAnchor.contains(e.target)) closePop(); }, true);
    addEventListener('resize', () => { hideTip(); if (pop) placePop(); });
  }

  // The chip at the top of the Team part: "3 agents". A click opens a small box under it listing each agent and what it is doing now.
  const agentsFill = (pop) => {
    const lines = agentLines(S.team?.progress || [], (S.st?.waiting.length || 0) > 0);
    pop.replaceChildren(h('div', { class: 'sb-pop-head' }, `${lines.length} agent${lines.length === 1 ? '' : 's'}`),
      ...lines.map((l) => h('div', { class: 'agent-line flex items-center gap-2 py-0.5 text-xs', 'data-role': l.role },
        h('span', { class: `agent-dot s-${l.state}`, text: l.state === 'idle' ? '○' : '●' }), h('span', { class: 'min-w-0 truncate text-body', title: l.line, text: l.line }))));
  };
  function agentsClose() { document.getElementById('agents-pop')?.remove(); document.getElementById('agents-chip')?.setAttribute('aria-expanded', 'false'); }
  function agentsToggle(chip) {
    if (document.getElementById('agents-pop')) return agentsClose();
    const pop = document.body.appendChild(h('div', { id: 'agents-pop', class: 'sb-pop agents-pop', role: 'dialog', 'aria-label': 'What each agent is doing now' }));
    agentsFill(pop);
    const r = chip.getBoundingClientRect();
    pop.style.left = `${Math.max(8, Math.min(r.left, innerWidth - pop.offsetWidth - 8))}px`;
    pop.style.top = `${r.bottom + 6}px`;
    chip.setAttribute('aria-expanded', 'true');
  }
  function wireAgents() {
    const chip = document.getElementById('agents-chip');
    chip.addEventListener('click', () => agentsToggle(chip));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && document.getElementById('agents-pop')) { e.stopPropagation(); agentsClose(); chip.focus(); } }, true);
    for (const kind of ['mousedown', 'click']) document.addEventListener(kind, (e) => { if (document.getElementById('agents-pop') && !e.target.closest('#agents-pop, #agents-chip')) agentsClose(); }, true);
  }

  const api = { statusItems, lineState, paint, wire, limitsText, portsText, errorsText, agentLines, wireAgents, agentsFill };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Statusbar = api;
})(typeof window !== 'undefined' ? window : globalThis);
