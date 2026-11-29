'use strict';
// The side bar's sections as VS Code's pane view (base/browser/ui/splitview/paneview.ts, splitview.ts), the one layout
// every part of the side bar uses: each section is a pane, its 22px header on top and its rows scrolling in their own
// box under it, so a header never scrolls away. An open pane is as tall as its rows up to an even share of the side
// bar, or the height its sash gave it (prefs.paneSizes, per part), and never shorter than 120px of rows (fewer rows: all
// of them, its empty text included). Only an open pane marked data-fills (Changes, Files) takes what is left.
// When even that does not fit, every pane shrinks to its minimum before the side bar scrolls, so a
// pane below an open one stays on screen. A folded pane is its header, in its place. A pane opening or closing eases
// to its new height with no overshoot (standard) and the rows it opens fade in (standard-fade); with reduced motion, at once.
const Panes = (() => {
  const MIN_BODY = 120;
  const box = document.getElementById('side-scroll');
  let part = null, shown = [], open = [], auto = null, frame = 0, moving = 0, active = [], drawn = new Map();  // moving: the paint whose panes are easing, active: their runs, drawn: the heights fit last laid out
  const body = (g) => g.querySelector(':scope > .pane-body');
  const isOpen = (g) => !g.classList.contains('is-folded');
  const sizes = () => { prefs.paneSizes ||= {}; return (prefs.paneSizes[part] ||= {}); };

  function fit() {
    frame = 0;
    const own = sizes(), free = box.clientHeight - shown.filter((g) => !isOpen(g)).reduce((n, g) => n + g.offsetHeight, 0);
    for (const g of open) {
      const b = body(g), inner = g.querySelector('.fold-inner');
      if (!b) continue;
      const fixed = g.offsetHeight - b.offsetHeight, rows = inner ? inner.offsetHeight : b.scrollHeight, all = fixed + rows;
      const capped = g.dataset.group === 'editors' || (g !== auto && !(own[g.dataset.group] > 0));  // Open Editors, as VS Code's, is never taller than its rows
      g.style.minHeight = `${fixed + Math.min(MIN_BODY, rows)}px`;
      g.style.maxHeight = capped ? `${all}px` : '';
      g.style.flex = g === auto ? '1 1 0' : `${!auto && capped ? 1 : 0} 1 ${own[g.dataset.group] > 0 ? own[g.dataset.group] : Math.min(all, free / open.length)}px`;  // with no pane filling, one grows to its rows
    }
    // more rows below a pane's edge: its last rows fade out, none at the end
    for (const b of document.querySelectorAll('#side .pane-body')) b.classList.toggle('more', b.scrollTop + b.clientHeight < b.scrollHeight - 1);
    drawn = new Map(shown.map((g) => [g, g.offsetHeight]));
  }
  const later = () => { if (!frame && !moving) frame = requestAnimationFrame(fit); };

  // Each pane of the part whose height the paint changed springs there from the height it had; then fit takes over.
  function settle(was, wasOpen) {
    const mine = ++moving, runs = active = [];
    for (const [g, from] of was) {
      const to = g.offsetHeight;
      if (!shown.includes(g) || Math.abs(to - from) < 1) continue;
      Object.assign(g.style, { flex: 'none', minHeight: '0', maxHeight: 'none', height: `${from}px` });  // the frame before the run starts shows where it starts
      runs.push(M3.animate(g, { height: [`${from}px`, `${to}px`] }, 'standard'));
      if (isOpen(g) && !wasOpen.includes(g) && body(g)) M3.animate(body(g), { opacity: [0, 1] }, 'standard-fade');
    }
    box.classList.toggle('settling', runs.length > 0);
    if (!runs.length) { moving = 0; return; }
    Promise.all(runs).then(() => {
      if (mine !== moving) return;  // a later paint took over
      moving = 0;
      box.classList.remove('settling');
      for (const g of shown) g.style.height = '';
      fit();
    });
  }

  // groups: the sections the part shows, in the settings' order, which is the order they are drawn in.
  function paint(groups, tab) {
    // from the heights last drawn (a fold's click has already changed its class), or, while panes still ease, where they are now
    const was = tab === part ? new Map(shown.map((g) => [g, (!moving && drawn.get(g)) || g.offsetHeight])) : new Map(), wasOpen = open;
    for (const run of active) run.stop?.();
    for (const g of shown) g.style.height = '';
    part = tab;
    shown = groups;
    open = groups.filter(isOpen);
    auto = open.find((g) => 'fills' in g.dataset) || null;  // only a section marked data-fills (Changes, Files) takes the height left
    for (const g of groups) {
      g.classList.toggle('docked', !isOpen(g));
      g.classList.toggle('sash-above', open.indexOf(g) > 0);
      if (!isOpen(g)) g.style.flex = g.style.minHeight = g.style.maxHeight = '';
    }
    fit();  // now, not on the next frame: a part is never drawn with its panes at the wrong heights, even once
    settle(was, wasOpen);
    return groups;
  }

  // The line above an open pane: dragged, it and the open pane above it change height, each within its limits, and
  // keep that height (taller than their rows too, as in VS Code; Open Editors never is).
  function grab(e, g) {
    const i = open.indexOf(g);
    if (i < 1) return;
    const a = open[i - 1], [ha, hg] = [a, g].map((x) => x.getBoundingClientRect().height), y0 = e.clientY;
    const min = (x) => parseFloat(x.style.minHeight) || x.firstElementChild.offsetHeight;
    const max = (x) => (x.dataset.group === 'editors' ? parseFloat(x.style.maxHeight) : Infinity);
    const lo = Math.max(min(a) - ha, hg - max(g)), hi = Math.min(max(a) - ha, hg - min(g));
    drag(e, (x, y) => {
      const d = Math.min(Math.max(y - y0, lo), hi), own = sizes();
      own[a.dataset.group] = Math.round(ha + d);
      own[g.dataset.group] = Math.round(hg - d);
      fit();
    }, true);
  }

  // A section on the side bar is a pane: its sash, and its sizes followed. One a part adds later (a skills folder) too.
  const watch = new ResizeObserver(later);
  watch.observe(box);
  // a fold eases from the heights on screen as it is clicked, not from the last fit's (a resize or new rows since)
  box.addEventListener('click', () => { if (!moving) drawn = new Map(shown.map((g) => [g, g.offsetHeight])); }, true);
  // Refresh, as VS Code's: a section whose rows come from outside the window registers its loader once (reloads); its
  // header gets the Refresh tool, and a load that failed (said) shows its error in one line with Retry, not its rows.
  const loaders = {}, running = new Set();
  const named = (name) => `#side-scroll .group:is([data-group="${name}"], [data-group^="${name}:"])`;
  const tool = (name, cls) => withId(M3.iconButton({ icon: 'refresh', label: 'Refresh' }), null, { class: cls, 'data-refresh': name });
  function addTool(g) {
    const name = g.dataset.group.split(':')[0], fold = g.querySelector(':scope > .fold');
    if (!loaders[name] || g.querySelector('[data-refresh]') || document.querySelector(`#side-head [data-refresh="${name}"]`)) return;
    if (fold) { const title = h('div', { class: 'side-title' }); fold.replaceWith(title); title.append(fold); }
    g.querySelector(':scope > .side-title')?.append(tool(name, 'add'));
  }
  function reloads(names, load) {
    for (const name of [names].flat()) { loaders[name] = load; document.querySelectorAll(named(name)).forEach(addTool); }
  }
  async function reload(name) {
    const load = loaders[name], same = Object.keys(loaders).filter((n) => loaders[n] === load);
    if (!load || running.has(load)) return;
    running.add(load);
    const spin = (on) => same.forEach((n) => document.querySelectorAll(`[data-refresh="${n}"]`).forEach((b) => { b.classList.toggle('spinning', on); b.ariaBusy = String(on); }));
    spin(true);
    try {
      await Promise.all([load(), new Promise((done) => setTimeout(done, 400))]);  // a quick load still shows it ran
    } catch (e) {
      said(same, String(e?.message || e));
    } finally {
      running.delete(load);
      spin(false);
    }
  }
  function said(names, error) {
    const text = error ? String(error) : '';
    for (const name of [names].flat()) {
      for (const b of document.querySelectorAll(`[data-loads="${name}"], ${named(name)} > .pane-body`)) {
        const line = b.previousElementSibling?.matches('.load-error') ? b.previousElementSibling : null;
        b.classList.toggle('load-failed', !!text);
        if ((line?.dataset.error ?? '') === text) continue;
        line?.remove();
        if (text) b.before(h('div', { class: 'load-error flex shrink-0 items-center gap-2 pl-5 pr-2 font-sans text-body-small text-error', role: 'alert', 'data-error': text },
          h('span', { class: 'min-w-0 flex-1 truncate', text, title: text }), withId(M3.button({ label: 'Retry', variant: 'text', onClick: () => reload(name) }), null, { 'data-retry': name })));
      }
    }
    later();
  }
  document.addEventListener('click', (e) => { const b = e.target.closest('[data-refresh]'); if (b) reload(b.dataset.refresh); });

  function adopt(g) {
    addTool(g);
    const sash = document.createElement('div');
    sash.className = 'sash sash-h pane-sash';
    sash.setAttribute('role', 'separator');
    sash.setAttribute('aria-orientation', 'horizontal');
    sash.setAttribute('aria-label', 'Height of the sections above and below');
    sash.addEventListener('mousedown', (e) => grab(e, g));
    g.append(sash);
    const b = body(g);
    if (b) { watch.observe(b); b.addEventListener('scroll', later); }
    const inner = g.querySelector('.fold-inner');
    if (inner) watch.observe(inner);
  }
  document.querySelectorAll('#side-scroll > .group').forEach(adopt);

  return { paint, adopt, reloads, reload, said, tool };
})();
