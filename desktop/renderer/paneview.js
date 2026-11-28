'use strict';
// The side bar's sections as VS Code's pane view (base/browser/ui/splitview/paneview.ts, splitview.ts): every section is
// a pane, its 22px header on top and its rows scrolling in their own box under it, so a header never scrolls away.
// The sections stack from the top in their order; a folded one is its one-line header there, and the open panes share
// the rest of the height, none shorter than 120px of rows (VS Code's minimumBodySize); the line between two open panes
// drags to resize both, the sizes kept for each part of the side bar (prefs.paneSizes).
const Panes = (() => {
  const MIN_BODY = 120;
  let part = null, open = [], frame = 0;
  const body = (g) => g.querySelector(':scope > .pane-body');
  const isOpen = (g) => !g.classList.contains('is-folded');
  const sizes = () => { prefs.paneSizes ||= {}; return (prefs.paneSizes[part] ||= {}); };

  // An open pane is never shorter than 120px of its rows (fewer rows: all of them); Open Editors, as VS Code's, is
  // never taller than its rows.
  function fit() {
    frame = 0;
    for (const g of open) {
      const inner = g.querySelector('.fold-inner'), b = body(g);
      if (!inner || !b) continue;
      const fixed = g.offsetHeight - b.offsetHeight, rows = inner.offsetHeight;
      g.style.minHeight = `${fixed + Math.min(MIN_BODY, rows)}px`;
      g.style.maxHeight = g.dataset.group === 'editors' ? `${fixed + rows}px` : '';
    }
    // more rows below a pane's edge: its last rows fade out, none at the end
    for (const b of document.querySelectorAll('#side .pane-body')) b.classList.toggle('more', b.scrollTop + b.clientHeight < b.scrollHeight - 1);
  }
  const later = () => { if (!frame) frame = requestAnimationFrame(fit); };

  // groups: the sections the part shows, in the settings' order, which is the order they are drawn in.
  function paint(groups, tab) {
    part = tab;
    const opened = groups.filter(isOpen), folded = groups.filter((g) => !isOpen(g)), own = sizes();
    const known = opened.map((g) => own[g.dataset.group]).filter((n) => n > 0);
    const usual = known.length ? known.reduce((a, b) => a + b) / known.length : 1;  // a pane not sized yet: as big as the others
    opened.forEach((g, i) => {
      g.style.flexGrow = String(own[g.dataset.group] > 0 ? own[g.dataset.group] : usual);
      g.classList.remove('docked');
      g.classList.toggle('sash-above', i > 0);
    });
    for (const g of folded) {
      g.style.flexGrow = g.style.minHeight = g.style.maxHeight = '';
      g.classList.add('docked');
      g.classList.remove('sash-above');
    }
    open = opened;
    fit();  // now, not on the next frame: a part is never drawn with its panes at the wrong heights, even once
    return groups;
  }

  // The line above an open pane: dragged, it and the open pane above it change height, each within its limits;
  // every open pane's height is kept, so the next paint draws them as they are now.
  function grab(e, g) {
    const list = open.slice(), i = list.indexOf(g);
    if (i < 1) return;
    const h = list.map((x) => x.getBoundingClientRect().height), y0 = e.clientY, total = h[i - 1] + h[i];
    const min = (x) => parseFloat(x.style.minHeight) || x.firstElementChild.offsetHeight;
    const [minA, minB] = [min(list[i - 1]), min(g)];
    drag(e, (x, y) => {
      const a = Math.min(Math.max(h[i - 1] + y - y0, minA), total - minB), own = sizes();
      list.forEach((p, k) => { own[p.dataset.group] = Math.round(k === i - 1 ? a : k === i ? total - a : h[k]); p.style.flexGrow = String(own[p.dataset.group]); });
    }, true);
  }

  // A section on the side bar is a pane: its sash, and its sizes followed. One a part adds later (a skills folder) too.
  const watch = new ResizeObserver(later);
  function adopt(g) {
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

  return { paint, adopt };
})();
