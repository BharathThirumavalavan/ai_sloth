'use strict';
(function (root) {
  const WORDS = 6, HELPERS = 2;
  const STATES = { working: 'working', waiting: 'waiting for your approval', question: 'asks you a question', idle: 'idle', stopped: 'not running' };
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const short = (text) => { const w = String(text || '').trim().split(/\s+/).filter(Boolean); return w.length > WORDS ? `${w.slice(0, WORDS).join(' ')}…` : w.join(' '); };
  const count = (r) => (r.kind === 'session' && r.who !== 'coordinator' && Number.isInteger(r.step) && r.total ? `${r.step} of ${r.total}` : '');
  const busy = (state) => state === 'working' || state === 'waiting';
  const stateOf = (r, asks) => (r.who === 'coordinator' && asks && (r.state === 'idle' || r.state === 'waiting') ? 'question' : r.state);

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

  const agentLines = (progress, asks = false) => statusItems(progress, asks).left.filter((it) => !it.helper).map((it) => ({ role: it.role, state: it.state, doing: it.doing }));

  const USAGE = /session\s+(\d+)%.*?weekly\s+(\d+)%/i;
  const limitsOf = (usage) => { const m = USAGE.exec(usage || ''); return m ? { session: Number(m[1]), week: Number(m[2]) } : {}; };
  const IDS = { mode: 'mode-chip', step: 'step-chip', errors: 'sb-problems' };
  const PINNED = new Map();

  function pin(el) {
    PINNED.get(el.dataset.item)?.remove();
    PINNED.set(el.dataset.item, el);
    el.id = `sb-${el.dataset.item}`;
    document.querySelector('#sb-file-facts').after(el);
  }
  function unpin(name) {
    PINNED.get(name)?.remove();
    PINNED.delete(name);
  }

  const BRANCHES = 3;
  const repoBranch = (r) => `${r.name}/${r.branch}${r.state === 'rebase' ? ' (Rebasing)' : ''}`;
  const pick = (r) => () => { prefs.scmRepo = r.repo; savePrefs(); showSideTab('scm'); paintScm(); };
  function branchMenu(repos) {
    M3.menu({ label: 'Repositories and their branches', items: repos.map((r) => ({ label: repoBranch(r), icon: 'fork_right', onClick: pick(r) })) }).open(document.querySelector('#sb-branches'));
  }

  function paintBar() {
    const sections = Object.fromEntries(S.team?.links || []), of = (name) => sections[name] || [];
    const board = of('ARTIFACTS').find(([l]) => l === 'board');
    const repos = Array.isArray(SC?.repos) ? SC.repos.filter((r) => r.branch) : [], more = repos.length - BRANCHES;
    const items = { folder: (S.st?.cwd || '').split('/').filter(Boolean).at(-1), step: S.st?.stages?.[S.st.stage],
      branch: repos.slice(0, BRANCHES).map(repoBranch), more, board: board && 'Board',
      ...limitsOf(S.team?.usage), errors: S.errors || 0 };
    const bar = document.querySelector('#statusbar'), key = JSON.stringify(items);
    if (bar.dataset.key === key) return;
    bar.dataset.key = key;
    const actions = { step: () => showSideTab('chat'), branches: () => branchMenu(repos), folder: () => showSideTab('code'),
      board: () => openLink(board[1]), errors: () => Panel.show('problems'),
      ...Object.fromEntries(repos.slice(0, BRANCHES).map((r, i) => [i ? `branch-${i}` : 'branch', pick(r)])) };
    const made = M3.statusBar({ ...items, onClick: (name) => actions[name]?.() });
    for (const el of made.querySelectorAll('[data-item]')) el.id = IDS[el.dataset.item] || `sb-${el.dataset.item}`;
    made.querySelector('.flex-1').after(document.querySelector('#sb-file-facts'), ...PINNED.values());
    made.append(document.querySelector('#status'), bellEl());
    bar.className = made.className;
    bar.replaceChildren(...made.childNodes);
  }

  function paint() {
    paintBar();
    paintAgentsChip();
  }

  const MSG = { list: [], bell: null, panel: null, close: null }, KEEP = 50, POP_MS = 6000;
  const POP = { el: null, timer: 0, n: 0 };

  function bellEl() {
    if (!MSG.bell) {
      MSG.bell = M3.barItem('messages', 'Notifications', [], 'plain', toggleMessages);
      MSG.bell.id = 'sb-messages';
      MSG.bell.removeAttribute('data-item');
      paintMessages();
    }
    return MSG.bell;
  }

  function paintMessages() {
    const n = MSG.list.filter((m) => m.unread).length;
    MSG.bell.setAttribute('aria-label', n ? `Notifications: ${n} unread` : 'Notifications');
    MSG.bell.replaceChildren(M3.icon(n ? 'notifications_active' : 'notifications', { size: 16, filled: n > 0 }), n ? M3.countBadge({ count: n, role: 'attention', label: `${n} unread` }) : '');
    if (!MSG.panel) return;
    const kept = MSG.panel.contains(document.activeElement), list = listEl();
    list.tabIndex = -1;
    MSG.panel.replaceChildren(list);
    if (kept) list.focus({ preventScroll: true });
  }

  const drop = (m) => { MSG.list = MSG.list.filter((x) => x !== m); paintMessages(); };
  const leaving = (fn) => fn && ((...a) => { MSG.close?.(); fn(...a); });
  const listEl = () => M3.noticeList({ onClear: clearMessages, onSettings: () => { MSG.close?.(); showSideTab('settings'); },
    items: MSG.list.map((m) => ({ ...m, onClick: leaving(m.onClick), onButton: leaving(m.onButton), onClose: () => drop(m) })) });

  function toggleMessages() {
    if (MSG.close) return MSG.close();
    closePop();
    MSG.list.forEach((m) => { m.unread = false; });
    MSG.panel = document.createElement('div');
    MSG.panel.append(listEl());
    MSG.close = M3.popover(MSG.panel, bellEl(), { side: 'above', align: 'end', onClose: () => { MSG.panel = MSG.close = null; } });
    paintMessages();
  }

  function clearMessages() {
    const saved = MSG.list;
    MSG.list = [];
    paintMessages();
    status('Notifications cleared', '', { action: 'Undo', onAction: () => { MSG.list = [...MSG.list, ...saved].slice(0, KEEP); paintMessages(); } });
  }

  function remember({ source, icon, title, text, buttons, onClick, onButton }) {
    const m = { source, icon, title, text, buttons, onClick, onButton, at: Date.now(), unread: !MSG.close };
    MSG.list = [m, ...MSG.list].slice(0, KEEP);
    bellEl();
    paintMessages();
    return m;
  }

  function closePop() {
    clearTimeout(POP.timer);
    POP.el?.remove();
    POP.el = null;
    POP.n = 0;
  }

  function popUp(m) {
    const n = POP.el ? POP.n + 1 : 1;
    closePop();
    POP.n = n;
    const off = (fn) => fn && ((...a) => { closePop(); fn(...a); });
    const arm = () => { clearTimeout(POP.timer); POP.timer = setTimeout(closePop, POP_MS); };
    POP.el = M3.h('div', { role: 'status', 'data-notice-pop': '', class: 'fixed bottom-9 right-3 z-50 w-90 rounded-large shadow-level-3',
      onmouseenter: () => clearTimeout(POP.timer), onmouseleave: arm },
    M3.noticeCard({ ...m, count: n, onClick: off(m.onClick), onButton: off(m.onButton), onClose: closePop }));
    document.body.append(POP.el);
    M3.motion.enter(POP.el);
    arm();
  }

  const NOTE = { n: 0, of: new Map() };
  const clip = (text, n) => { const s = String(text || '').trim().replace(/\s+/g, ' '); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };

  function desktop({ source, icon, title, body, buttons = [], onClick, onButton }) {
    const m = remember({ source, icon, title, text: body, buttons, onClick, onButton }), seen = source === 'chat' && chatSeen();
    if (document.hasFocus() && !document.hidden) { if (!seen && !MSG.close) popUp(m); return; }
    if (prefs.desktopNotices === false || seen) return;
    const id = ++NOTE.n;
    NOTE.of.set(id, { onClick, onButton });
    if (NOTE.of.size > KEEP) NOTE.of.delete(NOTE.of.keys().next().value);
    root.sloth.notify(clip(title, 28), clip(body, 39), buttons, id);
  }

  function picked(id, index) {
    const n = NOTE.of.get(id);
    if (!n) return;
    NOTE.of.delete(id);
    if (Number.isInteger(index) && n.onButton) n.onButton(index);
    else n.onClick?.();
  }

  const api = { statusItems, paint, paintBar, agentLines, remember, toggleMessages, desktop, pin, unpin };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else {
    root.Statusbar = api;
    root.sloth?.onNotify?.(picked);
    root.addEventListener('DOMContentLoaded', () => Tabs.register('chat', { badge: () => S.unread && Tabs.active()?.kind !== 'chat' && M3.countBadge({ count: S.unread, role: 'secondary', label: `${S.unread} new in the chat` }) }));
  }
})(typeof window !== 'undefined' ? window : globalThis);
