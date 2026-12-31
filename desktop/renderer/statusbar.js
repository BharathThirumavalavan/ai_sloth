'use strict';
(function (root) {
  const USAGE = /session\s+(\d+)%.*?weekly\s+(\d+)%/i;
  const limitsOf = (usage) => { const m = USAGE.exec(usage || ''); return m ? { session: Number(m[1]), week: Number(m[2]) } : {}; };
  const IDS = { errors: 'sb-problems' };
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

  const repoBranch = (r) => `${r.name}/${r.branch}${r.state === 'rebase' ? ' (Rebasing)' : ''}`;
  const pick = (r) => () => { prefs.scmRepo = r.repo; savePrefs(); if (!S.layout.sideOpen || S.layout.activity !== 'scm') showSideTab('scm'); paintScm(); };
  function branchMenu(repos) {
    M3.menu({ label: 'Repositories and their branches', choices: true, items: repos.map((r) => ({ label: repoBranch(r), icon: 'fork_right', onClick: pick(r) })) }).open(document.querySelector('#sb-branches'));
  }

  const PULLS = [], PULLS_SEEN = { urls: null };
  async function readPulls() {
    const r = await root.sloth.call('pull_requests', {}).catch(() => null);
    if (r?.ok) PULLS.splice(0, PULLS.length, ...r.pull_requests);
    const fresh = PULLS_SEEN.urls && PULLS.some((p) => !PULLS_SEEN.urls.has(p.url));
    if (r?.ok) PULLS_SEEN.urls = new Set(PULLS.map((p) => p.url));
    paintBar();
    const item = fresh && document.querySelector('#sb-pulls');
    if (item) M3.motion.pop(item);
  }
  function pullMenu() {
    M3.menu({ label: 'Pull requests', choices: true, items: PULLS.map((p) => ({ label: M3.pullWords(p), icon: 'merge', onClick: () => openLink(p.url) })) }).open(document.querySelector('#sb-pulls'));
  }

  const paintTerminal = () => document.querySelector('#sb-terminal')?.setOpen(!!shellShown());

  function paintBar(force) {
    const repos = Array.isArray(SC?.repos) ? SC.repos.filter((r) => r.branch) : [], [repo] = repos, more = repos.length > 1 ? repos.length : 0;
    const items = { folder: S.st?.cwd && root.Files.shortPath(S.st.cwd, S.info?.home), folderPath: S.st?.cwd,
      branch: repo && !more ? repoBranch(repo) : '', more, pulls: PULLS, terminal: { show: Shortcuts.say('Show the terminal', 'terminal'), hide: Shortcuts.say('Hide the terminal', 'terminal') },
      ...limitsOf(S.team?.usage), errors: S.errors || 0, blocking: S.blocking || 0 };
    const bar = document.querySelector('#statusbar'), key = JSON.stringify(items);
    if (bar.dataset.key === key && !force) return;
    bar.dataset.key = key;
    const actions = { branch: () => pick(repo)(), branches: () => branchMenu(repos), folder: () => Folders.menu(document.querySelector('#sb-folder'), { side: 'above', align: 'start' }),
      terminal: () => Promise.resolve(toggleTerminal()).finally(paintTerminal), pulls: () => (PULLS.length === 1 ? openLink(PULLS[0].url) : pullMenu()), errors: () => Panel.show('problems'), blocking: () => openFindings() };
    const made = M3.statusBar({ ...items, terminal: { ...items.terminal, open: !!S.layout && !!shellShown() }, onClick: (name) => actions[name]?.() });
    for (const el of made.querySelectorAll('[data-item]')) el.id = IDS[el.dataset.item] || `sb-${el.dataset.item}`;
    made.querySelector('.flex-1').after(document.querySelector('#sb-file-facts'), ...PINNED.values());
    made.querySelector('[data-item="terminal"]').before(document.querySelector('#status'));
    made.append(bellEl());
    bar.className = made.className;
    bar.replaceChildren(...made.childNodes);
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
  const listEl = () => M3.noticeList({ onClear: clearMessages,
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
    status('Notifications cleared', '', { action: 'Undo', ms: 10000, onAction: () => { MSG.list = [...MSG.list, ...saved].slice(0, KEEP); paintMessages(); } });
  }

  function remember({ key, source, icon, title, text, buttons, onClick, onButton }) {
    const m = { key, source, icon, title, text, buttons, onClick, onButton, at: Date.now(), unread: !MSG.close };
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

  function settled(keys) {
    if (!keys.length) return;
    if (POP.el && keys.includes(POP.key)) closePop();
    for (const m of MSG.list) if (keys.includes(m.key)) m.buttons = [];
    paintMessages();
  }

  function popUp(m) {
    const n = POP.el ? POP.n + 1 : 1;
    closePop();
    Object.assign(POP, { n, key: m.key });
    const off = (fn) => fn && ((...a) => { closePop(); fn(...a); });
    const arm = () => { clearTimeout(POP.timer); POP.timer = setTimeout(closePop, POP_MS); };
    POP.el = M3.h('div', { role: 'status', 'data-notice-pop': '', class: 'fixed bottom-9 right-3 z-50 w-90 rounded-large shadow-level-3',
      onmouseenter: () => clearTimeout(POP.timer), onmouseleave: arm },
    M3.noticeCard({ ...m, count: n, onClick: off(m.onClick), onButton: off(m.onButton), onClose: closePop }));
    document.body.append(POP.el);
    M3.motion.enter(POP.el);
    arm();
  }

  // An old alert outlives a reload; its number must never match a new one.
  const NOTE = { n: Date.now(), of: new Map() };
  const clip = (text, n) => { const s = String(text || '').trim().replace(/\s+/g, ' '); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };

  function desktop({ key, source, icon, title, body, buttons = [], onClick, onButton }) {
    const m = remember({ key, source, icon, title, text: body, buttons, onClick, onButton }), seen = source === 'chat' && chatSeen();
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

  const kept = () => MSG.list.map(({ source, icon, title, text, at, unread }) => ({ source, icon, title, text, at, unread }));
  function restore(notices) {
    if (!notices.length) return;
    MSG.list = notices.map((m) => ({ ...m, buttons: [], onClick: () => go('chat') }));
    bellEl();
    paintMessages();
  }

  const api = { paintBar, paintTerminal, readPulls, kept, restore, remember, settled, toggleMessages, desktop, pin, unpin };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else {
    root.Statusbar = api;
    root.sloth?.onNotify?.(picked);
    root.addEventListener('DOMContentLoaded', () => Tabs.register('chat', { badge: () => S.unread && Tabs.active()?.kind !== 'chat' && M3.countBadge({ count: S.unread, role: 'secondary', label: `${S.unread} new in the chat` }) }));
  }
})(typeof window !== 'undefined' ? window : globalThis);
