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

const Jobs = (() => {
  const ICONS = { test: 'science', script: 'terminal' };
  const start = (r) => r.job?.started || r.at;
  function ended(r) {
    if (!r) return '';
    const minutes = Math.round((Date.parse(r.at) - Date.parse(start(r))) / 60000);
    return `${r.job.failed ? 'Failed after' : 'Finished in'} ${minutes < 1 ? 'under a minute' : minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`}`;
  }
  async function open(r) {
    const href = r.job.output, key = `doc:${href}`;
    await setPane(false);
    drop(key);
    openClicked({ kind: 'doc', key, href });
  }
  return { start, ended, open, icon: (r) => ICONS[r?.job?.kind] || 'smart_toy' };
})();

const Island = (() => {
  const WATCHED = /^(progress\.jsonl$|docs\/parked\.md$|docs\/goals\/|ai_sloth\.db)/;
  const TILE_OF = { decided: 'decisions', parked: 'parked', checked: 'goal' };
  let el = null, was = null, shown = '', asked = 0, drawn = null;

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
    const turned = (state) => agentsIn(b, state).filter((r) => before.get(r.agent) !== state);
    const names = (rows, isOne) => rows.filter(isOne).map((r) => r.working_on), agent = (r) => !r.job;
    const began = turned('working').filter((r) => r.job), over = turned('done').filter((r) => r.job);
    return [['started', names(turned('working'), agent)], ['began', names(began, Boolean), { icon: Jobs.icon(began.at(-1)) }], ['done', names(turned('done'), agent)],
      ...[['finished', (r) => !r.job.failed], ['failed', (r) => r.job.failed]].map(([kind, isOne]) => [kind, names(over, isOne), { words: Jobs.ended(over.findLast(isOne)) }]),
      ['checked', ticked(b).filter((text) => !done.has(text))],
      ['decided', b.decisions.filter((d) => !said.has(d.id)).map((d) => d.what)], ['parked', b.parked.filter((p) => !kept.has(p.text)).map((p) => p.text)]]
      .filter(([, texts]) => texts.length).map(([kind, texts, more]) => ({ kind, count: texts.length, text: texts.at(-1), ...more }));
  }

  function saysOf(who) {
    const state = stateOf(openChat()), asks = ['waiting', 'idle'].includes(state) ? SessionStatus.waitsFor(who) : '';
    return { state, asks, doing: state === 'working' ? liveList(who)?.doing : '' };
  }

  function draw(now) {
    const { state, asks, doing } = drawn = saysOf(now.who), behind = state === 'stopped' ? [] : agentsIn(now, 'working');
    const working = ['working', 'resuming'].includes(state), waiting = !asks && !working && behind.length > 0;
    const word = asks || (waiting ? `Waiting for ${behind.length > 1 ? `${behind.length} things` : behind[0].working_on}` : doing || sessionLook(openChat())[1]);
    el.set({ word, working, waiting, needsYou: !!asks, unseen: now.whole ? ProgressSeen.unseen(now).length : 0,
      since: waiting ? hm(behind.map(Jobs.start).sort()[0]) : '', more: waiting ? 0 : behind.length });
  }

  const chipShown = () => isSession(S.chatWith) && !paneShown();

  async function paint() {
    const who = S.chatWith, on = chipShown(), mine = ++asked;
    shown = `${who}|${on}`;
    if (!el) $('#chat-col').append(el = M3.liveIsland({ onClick: (kind) => { paneTile = TILE_OF[kind] || paneTile; setPane(true); } }));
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
    else if (was && JSON.stringify(drawn) !== JSON.stringify(saysOf(was.who))) draw(was);
  }

  return {
    follow,
    changed: (paths) => { if (paths.some((p) => WATCHED.test(p))) paint(); },
  };
})();
