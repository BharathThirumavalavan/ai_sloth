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

  return { routesOf, router };
})();

if (typeof module === 'object') module.exports = Refresh;
