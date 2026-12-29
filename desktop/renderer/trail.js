const Trail = (() => {
  const MOST = 50;
  const ONLY_IF_OPEN = new Set(['shell', 'session', 'note-new', 'note-edit', 'newtask', 'noteitem']);
  const T = { spots: [], at: -1 };
  const same = (a, b) => a.tab.key === b.tab.key && a.chat === b.chat;

  function here() {
    const tab = activeTab();
    if (!tab) return null;
    return { tab, chat: tab.kind === 'chat' ? S.chatWith : null };
  }

  function reachable(spot) {
    if (spot.tab.kind === 'chat') return (S.team?.chats || []).some((c) => c.name === spot.chat);
    return !ONLY_IF_OPEN.has(spot.tab.kind) || !!Layout.groupOf(S.layout, spot.tab.key);
  }

  function next(by) {
    const now = here();
    let i = T.at + by;
    while (T.spots[i] && (!reachable(T.spots[i]) || (now && same(T.spots[i], now)))) i += by;
    return T.spots[i] ? i : -1;
  }

  function paint() {
    for (const [id, by] of [['trail-back', -1], ['trail-forward', 1]]) { const b = $(`#${id}`); if (b) b.disabled = next(by) < 0 && !(by < 0 && here()?.tab.kind === 'settings'); }
  }

  function visit() {
    const spot = here(), last = T.spots[T.at];
    if (spot && !(spot.tab.kind === 'chat' && !spot.chat) && !(last && same(last, spot))) {
      T.spots = [...T.spots.slice(0, T.at + 1), spot].slice(-MOST);
      T.at = T.spots.length - 1;
    }
    paint();
  }

  function step(by) {
    const i = next(by);
    if (i >= 0) return goTo(i);
    if (by > 0 || here()?.tab.kind !== 'settings') return false;
    closeTab('settings');
    return true;
  }

  function goTo(i) {
    T.at = i;
    const { tab, chat } = T.spots[i], open = Layout.groupOf(S.layout, tab.key);
    if (chat) pickChat(chat);
    else if (open) showTab(tab.key, open.id);
    else openTab(tab);
    paint();
    return true;
  }

  function buttons() {
    addEventListener('mouseup', (e) => { if (e.button === 3 || e.button === 4) { e.preventDefault(); step(e.button === 3 ? -1 : 1); } });
    return [withId(M3.iconButton({ icon: 'arrow_back', label: Shortcuts.say('Back', 'back'), variant: 'quiet', disabled: true, onClick: () => step(-1) }), 'trail-back'),
      withId(M3.iconButton({ icon: 'arrow_forward', label: Shortcuts.say('Forward', 'forward'), variant: 'quiet', disabled: true, onClick: () => step(1) }), 'trail-forward')];
  }

  const forget = () => Object.assign(T, { spots: [], at: -1 });

  return { visit, step, buttons, forget };
})();
