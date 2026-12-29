'use strict';

const Refresh = (() => {
  const ROUTES = [
    [/^(permissions(\/|$)|inbox\.jsonl$)/, 'asking'],
    [/^ask-cards(\/|$)/, 'cards'],
    [/^ai_sloth\.db/, 'db'],
    [/^steps/, 'steps'],
    [/^comments\.jsonl$/, 'comments'],
    [/^(docs\/|notes\.jsonl$)/, 'taskdocs'],
  ];
  const forTerminal = ({ name, status }, issue) => (!name.startsWith(`${issue}-`) ? 'tasks' : !status ? 'terminals' : status === 'working' ? 'working' : 'stopped');
  const AT_ONCE = ['asking', 'cards', 'stopped'];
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
      timer ??= setTimeout(flush, wait);
    };
    return { changed: (paths) => mark(...routesOf(paths)), mark, cameBack: flush, due: () => [...due] };
  }

  function paced({ run, shown, gather = 300, rest = 1000, now = Date.now }) {
    let timer = null, due = false, running = false, ended = 0;
    const go = () => {
      clearTimeout(timer);
      timer = null;
      if (!due || running || !shown()) return;
      due = false;
      running = true;
      run();
    };
    const plan = () => { timer ??= setTimeout(go, Math.max(gather, ended + rest - now())); };
    return {
      changed: () => { due = true; if (!running) plan(); },
      finished: () => { ended = now(); running = false; if (due) plan(); },
      cameBack: go,
      waiting: () => due || running,
    };
  }

  return { routesOf, router, forTerminal, paced };
})();

if (typeof module === 'object') module.exports = Refresh;
