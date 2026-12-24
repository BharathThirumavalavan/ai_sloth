'use strict';

const Rest = (() => {
  const KEPT = 'sloth-rest';
  // The editor's own hidden text box holds the line it is on; unsaved() answers for edits.
  const typedIn = (e) => e.value !== e.defaultValue && !e.closest('.monaco-editor') && !['checkbox', 'radio', 'range'].includes(e.type);
  const unsent = () => S.attachments.length > 0 || [...document.querySelectorAll('textarea, input')].some(typedIn);
  const unsaved = () => (S.layout?.groups || []).some((g) => g.tabs.some((t) => Tabs.isDirty(t.key)));
  const ticked = () => !!document.querySelector('.ask-choice[aria-checked="true"]');
  const busy = () => !!TORN || !S.st || !S.announced || !!overlay() || [...document.querySelectorAll('dialog, [role=dialog]')].some((e) => e.checkVisibility()) || unsent() || ticked() || unsaved();

  const before = (() => {
    const text = sessionStorage.getItem(KEPT);
    sessionStorage.removeItem(KEPT);
    return text ? JSON.parse(text) : null;
  })();
  const seen = before && new Set(before.seen);

  function keep() {
    sessionStorage.setItem(KEPT, JSON.stringify({ seen: S.rows.map((r) => r.key), announced: [...S.announced], team: S.team, tasks: S.tasks, chatWith: S.chatWith, unread: S.unread || 0,
      scroll: S.stick ? null : $('#chat').scrollTop, notices: Statusbar.kept() }));
  }

  function start(after) {
    if (before) {
      S.announced = new Set(before.announced);
      S.team = before.team;
      S.tasks = before.tasks;
      S.chatWith = before.chatWith;
      S.unread = before.unread;
      Statusbar.restore(before.notices);
    }
    let timer = null;
    const turned = () => {
      clearTimeout(timer);
      if (document.hidden) timer = setTimeout(() => api.rest(), after);
    };
    addEventListener('visibilitychange', turned);
    turned();
  }

  function painted() {
    if (!before) return;
    if (before.scroll !== null) { S.stick = false; $('#chat').scrollTop = before.scroll; }
    paintChatBadge();
  }

  function ready() {
    if (!document.hidden || busy()) return false;
    keep();
    return true;
  }

  return { woke: !!before, start, ready, painted, busy, missed: (key) => !!seen && !seen.has(key) };
})();
