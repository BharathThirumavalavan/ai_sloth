'use strict';

const ProgressSeen = (() => {
  const seenBySession = () => { prefs.seen ||= {}; const task = (prefs.seen[S.info.issue] ||= {}); return (task.progress ||= {}); };
  const keysOf = ({ s, agents, decisions, parked }) => [...(s?.goal?.checks || []).filter((c) => c.done).map((c) => `check:${c.text}`), ...decisions.map((d) => `decision:${d.id}`),
    ...parked.map((p) => `parked:${p.text}`), ...agents.filter((r) => r.state === 'done').map((r) => `agent:${r.agent}:${r.at}`)];
  function unseen(now) {
    const seen = seenBySession(), keys = keysOf(now);
    if (!seen[now.who]) { seen[now.who] = keys; savePrefs(); }
    return keys.filter((key) => !seen[now.who].includes(key));
  }
  function look(now) {
    const fresh = unseen(now);
    seenBySession()[now.who] = keysOf(now);
    if (fresh.length) savePrefs();
    return fresh;
  }
  return { unseen, look };
})();

const Island = (() => {
  const WATCHED = /^(progress\.jsonl$|docs\/parked\.md$|docs\/goals\/|ai_sloth\.db)/;
  let el = null, was = null, shown = '', asked = 0, drawnState = null;

  async function read(who) {
    const [team, dec, park, board] = await Promise.all([bridgeGot('sessions'), bridgeGot('decisions_list'), bridgeGot('parked_list'), bridgeGot('agents_board', { role: who })]);
    const last = was?.who === who ? was : null, s = team ? team.sessions.find((x) => x.name === who) : last?.s, label = s?.label || roleName(who);
    return { who, s, whole: !!(team && dec && park && board), agents: board?.agents || last?.agents || [], decisions: dec ? dec.decisions.filter((d) => sessionOf(d.by) === who) : last?.decisions || [],
      parked: park ? park.items.filter((p) => p.by === label) : last?.parked || [] };
  }

  const ticked = (x) => (x.s?.goal?.checks || []).filter((c) => c.done).map((c) => c.text);
  const agentsIn = (x, state) => x.agents.filter((r) => r.state === state);

  function news(a, b) {
    if (a?.who !== b.who) return [];
    const before = new Map(a.agents.map((r) => [r.agent, r.state])), said = new Set(a.decisions.map((d) => d.id)), kept = new Set(a.parked.map((p) => p.text)), done = new Set(ticked(a));
    const turned = (state) => agentsIn(b, state).filter((r) => before.get(r.agent) !== state).map((r) => r.working_on);
    return [['started', turned('working')], ['done', turned('done')], ['checked', ticked(b).filter((text) => !done.has(text))],
      ['decided', b.decisions.filter((d) => !said.has(d.id)).map((d) => d.what)], ['parked', b.parked.filter((p) => !kept.has(p.text)).map((p) => p.text)]]
      .filter(([, texts]) => texts.length).map(([kind, texts]) => ({ kind, count: texts.length, text: texts.at(-1) }));
  }

  function draw(now) {
    const state = drawnState = stateOf(openChat()), agents = agentsIn(now, 'working');
    const working = ['working', 'resuming'].includes(state) || (agents.length > 0 && state !== 'stopped' && state !== 'waiting');
    const named = now.s?.goal?.by_end || taskOf(S.info?.issue)?.title || agents.at(-1)?.working_on || roleName(now.who);
    const word = state === 'waiting' ? 'Needs you' : working && state !== 'resuming' ? named : sessionLook(openChat())[1];
    el.set({ word, working, needsYou: state === 'waiting', unseen: now.whole ? ProgressSeen.unseen(now).length : 0 });
  }

  const chipShown = () => isSession(S.chatWith) && !paneShown();

  async function paint() {
    const who = S.chatWith, on = chipShown(), mine = ++asked;
    shown = `${who}|${on}`;
    if (!el) $('#chat-col').append(el = M3.liveIsland({ onClick: () => setPane(true) }));
    el.hidden = !on || was?.who !== who;
    if (el.hidden) el.hush();
    if (!on) { was = null; return; }
    const now = await read(who);
    if (mine !== asked) return;
    const told = news(was, now);
    was = now;
    draw(now);
    el.hidden = false;
    el.tell(told);
  }

  function follow() {
    if (shown !== `${S.chatWith}|${chipShown()}`) paint();
    else if (was && drawnState !== stateOf(openChat())) draw(was);
  }

  return {
    follow,
    changed: (paths) => { if (paths.some((p) => WATCHED.test(p))) paint(); },
  };
})();
