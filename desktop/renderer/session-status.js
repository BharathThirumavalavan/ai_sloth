'use strict';

const SessionStatus = (() => {
  const popped = new Map();
  const isBy = (name) => (by) => String(by || '').replace(/^agent:/, '') === name;

  function asksOf(name) {
    const mine = isBy(name), card = waitingCards().find((x) => mine(x.by)), perm = waitingPerms().find((p) => p.role === name);
    const asked = DOCK.asks.find((x) => mine(x.by)), written = Object.entries(S.st?.asks || {}).find(([, q]) => q.from === name);
    return { card, perm, question: asked ? `ask:${asked.id}` : written && `question:${written[0]}`, title: card?.title || perm?.what || asked?.title || written?.[1].question };
  }
  function waitsFor(name) {
    const title = asksOf(name).title || (ASKED.role === name && ASKED.prompt?.question);
    return title ? `Waiting for your answer: ${title}` : sessionRow(name)?.state === 'waiting' ? 'Waiting for your answer' : '';
  }
  const lastSaid = (name) => S.st?.items.findLast((it) => it.type === 'note' && chatOf(it) === name);

  function of(c) {
    const { card, perm, question } = asksOf(c.name), state = stateOf(c);
    if (state === 'resuming') return 'working';
    if (state === 'stopped' && c.group !== 'done') return RESUME.failed.has(c.name) ? 'failed' : 'stopped';
    if (c.group === 'done') return 'done';
    if (card) return card.kind === 'implement' ? 'plan' : 'card';
    if (perm) return 'permission';
    if (state === 'working') return 'working';
    if (question) return 'question';
    if (state === 'waiting') return 'permission';
    if (c.behind) return 'background';
    if (state === 'unknown') return 'unknown';
    if (c.group === 'review') return 'review';
    return lastSaid(c.name) ? 'response' : 'ready';
  }

  const groupOf = (c) => (['plan', 'card', 'permission', 'question'].includes(of(c)) ? 'needs_you' : c.group);

  function arrived(c) {
    const { card, perm, question } = asksOf(c.name), said = lastSaid(c.name);
    return [said && `said:${said.msg}`, card && `card:${card.id}:${card.hash || ''}`, perm && `perm:${perm.id}`, question, c.state === 'waiting' && 'waiting'].filter(Boolean);
  }
  const readSoFar = () => { prefs.seen ||= {}; const task = (prefs.seen[S.info.issue] ||= {}); return (task.chats ||= Object.fromEntries((S.team?.chats || []).map((c) => [c.name, arrived(c)]))); };
  function unread(c) {
    if (!S.info || !S.st || !S.team) return false;
    const read = readSoFar(), now = arrived(c), was = read[c.name] || [];
    const kept = S.chatWith === c.name && chatSeen() ? now : was.filter((key) => now.includes(key));
    if (!read[c.name] || kept.join() !== was.join()) { read[c.name] = kept; savePrefs(); }
    return now.some((key) => !kept.includes(key));
  }

  function mark(c) {
    const status = of(c), [done, total] = c.checks || [0, 0], was = popped.get(c.name);
    const el = M3.sessionMark({ status, more: [c.type && `${c.type} session`, total > 0 && `${done} of ${plural(total, 'goal check')} done`].filter(Boolean).join(', ') });
    popped.set(c.name, status);
    if (was && was !== status) M3.motion.pop(el);
    return el;
  }
  return { of, groupOf, unread, mark, waitsFor };
})();
