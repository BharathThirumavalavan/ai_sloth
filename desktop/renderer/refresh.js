'use strict';

const Refresh = (() => {
  const ROUTES = [
    [/^(permissions(\/|$)|inbox\.jsonl$)/, 'asking'],
    [/^ask-cards(\/|$)/, 'cards'],
    [/^ai_sloth\.db/, 'db'],
    [/^comments\.jsonl$/, 'comments'],
    [/^(docs\/|notes\.jsonl$)/, 'taskdocs'],
  ];
  const AT_ONCE = ['asking', 'cards'];
  const routesOf = (paths) => new Set(paths.map((p) => ROUTES.find(([re]) => re.test(p))?.[1] || 'group'));

  function router({ run, shown, wait = 1000 }) {
    const due = new Set();
    let timer = null;
    const flush = () => {
      clearTimeout(timer);
      timer = null;
      if (!shown()) return;
      const names = [...due];
      due.clear();
      names.forEach(run);
    };
    const now = (n) => AT_ONCE.includes(n) || (n === 'working' && shown());
    const mark = (...names) => {
      const later = names.filter((n) => !now(n));
      names.filter(now).forEach(run);
      later.forEach((n) => due.add(n));
      if (!later.length) return;
      clearTimeout(timer);
      timer = setTimeout(flush, wait);
    };
    return { changed: (paths) => mark(...routesOf(paths)), mark, cameBack: flush, due: () => [...due] };
  }

  function linear({ fetch, onStop = () => {}, now = () => Date.now() }) {
    let last = -Infinity, cool = 120000, focusRefresh = false, running = null;
    const pull = async () => {
      last = now();
      const r = await fetch();
      const t = r?.timing || {};
      cool = (t.focus_cooldown_seconds ?? 120) * 1000;
      focusRefresh = Boolean(t.auto_refresh?.on);
      if (!r?.ok && focusRefresh) { focusRefresh = false; onStop(r); }
      return r;
    };
    const run = () => (running ||= pull().finally(() => { running = null; }));
    return { open: run, press: run, focus: () => (focusRefresh && now() - last >= cool ? run() : null), close: () => undefined };
  }

  return { routesOf, router, linear };
})();

if (typeof module === 'object') module.exports = Refresh;
