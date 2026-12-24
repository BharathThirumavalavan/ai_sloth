'use strict';

const Island = (() => {
  const KEEP_DONE = 5 * 60000;
  const WATCHED = /^(progress\.jsonl$|docs\/parked\.md$|docs\/goals\/|ai_sloth\.db)/;
  const closed = new Set();
  let el = null, was = null, shown = '', asked = 0, drawnState = null;

  const agentKey = (r) => `${r.agent}@${r.at}`;
  const since = (at) => { const s = Math.max(0, Math.round((Date.now() - Date.parse(at)) / 1000)); return s < 60 ? `${s}s` : s < 3600 ? `${Math.round(s / 60)} min` : hm(at); };
  const openButton = (label, run) => M3.iconButton({ icon: 'open_in_new', label, size: 28, onClick: () => { el.setOpen(false); run(); } });
  const showDecisions = (card) => {
    card.scrollIntoView({ block: 'start', behavior: M3.still() ? 'auto' : 'smooth' });
    card.classList.remove('isl-flash'); void card.offsetWidth; card.classList.add('isl-flash');
  };
  const openDecisions = () => {
    prefs.paneFolded = { ...prefs.paneFolded, decisions: false };
    const host = $('#pane-progress'), seen = new MutationObserver(() => {
      const card = host.querySelector('[data-panel-card="decisions"]');
      if (card) { seen.disconnect(); showDecisions(card); }
    });
    seen.observe(host, { childList: true, subtree: true });
    openChatProgress();
  };

  async function read(who) {
    const [team, dec, park, board] = await Promise.all([bridgeGot('sessions'), bridgeGot('decisions_list'), bridgeGot('parked_list'), bridgeGot('agents_board', { role: who })]);
    const last = was?.who === who ? was : null, s = team ? team.sessions.find((x) => x.name === who) : last?.s, label = s?.label || roleName(who);
    return { who, s, agents: board?.agents || last?.agents || [], decisions: dec ? dec.decisions.filter((d) => sessionOf(d.by) === who) : last?.decisions || [],
      parked: park ? park.items.filter((p) => p.by === label) : last?.parked || [], unread: { goal: !team, agents: !board, decisions: !dec, parked: !park } };
  }

  function news(a, b) {
    if (a?.who !== b.who) return [];
    const before = new Map(a.agents.map((r) => [r.agent, r.state])), said = new Set(a.decisions.map((d) => d.id)), kept = new Set(a.parked.map((p) => p.text));
    return [...b.agents.filter((r) => r.state === 'working' && before.get(r.agent) !== 'working').map((r) => ['started', r.working_on]),
      ...b.agents.filter((r) => r.state === 'done' && before.get(r.agent) !== 'done').map((r) => ['done', r.working_on]),
      ...b.decisions.filter((d) => !said.has(d.id)).map((d) => ['decided', d.what]),
      ...b.parked.filter((p) => !kept.has(p.text)).map((p) => ['parked', p.text])];
  }

  function agentRow(r) {
    if (r.state === 'working') return M3.islandRow({ lead: M3.progressCircle({ size: 16, label: 'Working' }), text: r.working_on, when: since(r.at) });
    return M3.islandRow({ lead: M3.icon('check_circle', { size: 18, cls: 'text-primary' }), text: r.working_on, when: `${since(r.at)} ago`,
      action: M3.iconButton({ icon: 'close', label: `Remove ${r.working_on} from the list`, size: 28, onClick: () => { closed.add(agentKey(r)); draw(was); } }) });
  }

  const ticked = (x) => (x?.s?.goal?.checks || []).filter((c) => c.done).length;

  function doing(running) {
    const state = stateOf(openChat());
    if (running.length && state !== 'stopped') return { working: true, word: `${plural(running.length, 'agent')} working`, hint: running.at(-1).working_on || '' };
    return { working: ['working', 'resuming'].includes(state), word: sessionLook(openChat())[1], hint: '' };
  }

  function draw({ who, s, agents, decisions, parked, unread }, up = false) {
    drawnState = stateOf(openChat());
    const cut = Date.now() - KEEP_DONE, checks = s?.goal?.checks || [], d = decisions.at(-1), p = parked.at(-1);
    const running = agents.filter((r) => r.state === 'working');
    const listed = agents.filter((r) => r.state === 'working' || (r.state === 'done' && Date.parse(r.at) > cut && !closed.has(agentKey(r))));
    const none = (glyph, text, cls) => M3.islandRow({ lead: M3.icon(glyph, { size: 18, cls }), text, quiet: true });
    el.set({ title: s?.goal?.by_end || roleName(who), ...doing(running), checks: checks.length ? [ticked({ s }), checks.length] : null, up, sections: [
      [M3.islandRow({ lead: M3.icon('flag', { size: 18, cls: 'text-on-surface-variant' }), text: !s?.goal ? (unread.goal ? 'The goal could not be read' : 'No goal yet') : checks.length ? `Goal · ${ticked({ s })} of ${plural(checks.length, 'check')}` : 'Goal · no checks yet',
        action: s?.goal && openButton('Open the goal file', () => openLink(`docs/goals/${who}.md`)) })],
      listed.length ? listed.map(agentRow) : [none('smart_toy', unread.agents ? 'The agents could not be read' : 'No agents working', 'text-on-surface-variant')],
      [d ? M3.islandRow({ lead: M3.icon('gavel', { size: 18, cls: 'text-primary' }), text: d.what, meta: `${roleName(sessionOf(d.by))} · task ${S.st?.name || S.info.issue} · ${hm(d.at)}`,
        action: openButton('Open all decisions', openDecisions) }) : none('gavel', unread.decisions ? 'The decisions could not be read' : 'No decisions yet', 'text-primary'),
      p ? M3.islandRow({ lead: M3.icon('bookmark', { size: 18, filled: true, cls: 'text-warn-icon' }), text: p.text, meta: `${p.by} · ${p.at}`,
        action: openButton('Open all parked items', () => openLink('docs/parked.md')) }) : none('bookmark', unread.parked ? 'The parked items could not be read' : 'Nothing parked', 'text-warn-icon')]] });
  }

  async function paint() {
    const who = S.chatWith, on = isSession(who), mine = ++asked;
    shown = `${who}|${on}`;
    if (!el) $('#chat-col').append(el = M3.liveIsland());
    el.hidden = !on;
    if (!on) { was = null; return; }
    const now = await read(who);
    if (mine !== asked) return;
    const told = news(was, now).at(-1), up = was?.who === now.who && ticked(now) > ticked(was);
    was = now;
    draw(now, up);
    if (told) el.tell(...told);
  }

  function follow() {
    if (shown !== `${S.chatWith}|${isSession(S.chatWith)}`) paint();
    else if (was && drawnState !== stateOf(openChat())) draw(was);
  }

  return {
    follow,
    changed: (paths) => { if (paths.some((p) => WATCHED.test(p))) paint(); },
  };
})();
