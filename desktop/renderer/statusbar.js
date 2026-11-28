'use strict';
// The status bar, what each session is on (for the agents chip) and the 2px progress lines. After VS Code (MIT):
// progressbar.css and progressbar.ts for the line. The rows are group_read.progress's, read with the team every 2.5 s
// (bridge.py team). Loaded after shell.js.
(function (root) {
  const WORDS = 6, HELPERS = 2, DONE_MS = 200, LONG_MS = 10000;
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
      left.push({ id: `agent-${r.who}`, role: r.who, state, doing: what, text: [cap(r.who), short(what)].filter(Boolean).join(' · '), count: n && ` · ${n}`,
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


  // One line per session for the "N agents" chip: who, its state and what it is doing now (helpers left out).
  const agentLines = (progress, asks = false) => statusItems(progress, asks).left.filter((it) => !it.helper).map((it) => ({ role: it.role, state: it.state, doing: it.doing }));

  // ---- the bar: M3's status bar with the user's nine items, in order; an item with nothing to say is left out. Before
  // the limits sit what an action answered (#status) and the shown file's facts (docs.js). -------------------------------
  const USAGE = /session\s+(\d+)%.*?weekly\s+(\d+)%/i;
  const limitsOf = (usage) => { const m = USAGE.exec(usage || ''); return m ? { session: Number(m[1]), week: Number(m[2]) } : {}; };
  // services is the links' SERVICES: [[label, address, up]]; a label ends with its port
  const portsOf = (services) => (services || []).filter(([, , up]) => up).map(([label]) => /(\d{2,5})$/.exec(String(label).trim())?.[1]).filter(Boolean);
  const IDS = { mode: 'mode-chip', step: 'step-chip', errors: 'sb-problems' };

  function paintBar() {
    const sections = Object.fromEntries(S.team?.links || []), of = (name) => sections[name] || [];
    const linear = of('LINEAR')[0], board = of('ARTIFACTS').find(([l]) => l === 'board');
    const items = { mode: S.mode && modeLevel().chip, folder: (S.st?.cwd || '').split('/').filter(Boolean).at(-1), step: S.st?.stages?.[S.st.stage],
      branch: Array.isArray(SC?.repos) ? SC.repos[0]?.branch : null, linear: linear && (issueKey() || 'Linear'), board: board && 'Board',
      ports: portsOf(of('SERVICES')), ...limitsOf(S.team?.usage), errors: S.errors || 0 };
    const bar = document.querySelector('#statusbar'), key = JSON.stringify(items);
    if (bar.dataset.key === key) return;
    bar.dataset.key = key;
    const actions = { mode: () => toggleMode(true), step: () => showSideTab('steps'), branch: () => showSideTab('scm'), folder: () => showSideTab('code'),
      linear: () => openLink(linear[1]), board: () => openLink(board[1]), errors: () => Panel.show('problems') };
    const made = M3.statusBar({ ...items, onClick: (name) => actions[name]?.() });
    for (const el of made.querySelectorAll('[data-item]')) el.id = IDS[el.dataset.item] || `sb-${el.dataset.item}`;
    made.querySelector('.flex-1').after(document.querySelector('#status'), document.querySelector('#sb-file-facts'));
    bar.className = made.className;
    bar.replaceChildren(...made.childNodes);
  }

  // The bar, the progress lines over the chat and each session's page, and the agents chip.
  function paint() {
    const progress = S.team?.progress || [];
    paintBar();
    paintAgentsChip();
    paintLine(document.querySelector('#view-chat > .progress-line'), lineState(progress));
    for (const el of document.querySelectorAll('.progress-line[data-role]')) {
      paintLine(el, lineState(progress.filter((r) => (r.kind === 'session' && r.who === el.dataset.role) || (r.kind === 'helper' && r.parent === el.dataset.role))));
    }
  }

  const api = { statusItems, lineState, paint, paintBar, agentLines };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Statusbar = api;
})(typeof window !== 'undefined' ? window : globalThis);
