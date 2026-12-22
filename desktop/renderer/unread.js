'use strict';

const Unread = (() => {
  const seen = () => { prefs.seen ||= {}; return (prefs.seen[S.info.issue] ||= {}); };
  const saidBySessions = (c) => [c, ...(c.replies || [])].filter((x) => x.by !== 'user').length;
  const countsNow = () => Object.fromEntries(CM.list.map((c) => [c.id, saidBySessions(c)]));
  const newSince = (counts, c) => !!counts && saidBySessions(c) > (counts[c.id] || 0);
  const isNew = (c) => !!S.info && newSince(seen().opened, c);
  const scmInView = () => document.hasFocus() && S.layout.sideOpen && S.layout.activity === 'scm';

  function railDot(part, label, count) {
    const was = $(`#activity [data-badge="${part}"] > .unread-dot`);
    if (was && count <= Number(was.dataset.count)) return was.setAttribute('aria-label', label);
    return railBadge(part, withId(M3.countBadge({ role: 'unread', label }), null, { class: 'blinks', 'data-count': count }));
  }

  function firstLook(s) {
    if (CM.key) { s.opened ||= countsNow(); s.listed ||= countsNow(); }
    s.touched ??= SC.touched;
  }
  function paint() {
    if (!S.info || !S.layout) return;
    const s = seen(), was = JSON.stringify(s);
    firstLook(s);
    if (scmInView()) {
      if (CM.key) s.listed = countsNow();
      s.touched = Math.max(s.touched || 0, SC.touched || 0);
    }
    if (JSON.stringify(s) !== was) savePrefs();
    const said = shownComments().filter((c) => newSince(s.listed, c)).length, changed = SC.touched > s.touched;
    if (said || changed) railDot('scm', [changed && 'Files changed', said && plural(said, 'new comment')].filter(Boolean).join(', '), said);
    else railBadge('scm', null);
    paintScmComments();
  }

  function opened(id) {
    const c = CM.list.find((x) => x.id === id), s = seen();
    if (!c || !newSince(s.opened, c)) return;
    s.opened = { ...s.opened, [id]: saidBySessions(c) };
    savePrefs();
    paintScmComments();
  }

  return { paint, railDot, isNew, opened };
})();
