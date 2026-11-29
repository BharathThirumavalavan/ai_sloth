(function (root) {
  const ROW = 28, MOST = 5;

  // el becomes a row at depth (0 at the top); open: true or false for a row that folds, null for one that does not.
  // arrow: false for a row of a list that never folds, which keeps no room for the fold arrow.
  function row(el, depth, open = null, arrow = true) {
    if (arrow) el.prepend(Object.assign(document.createElement('span'), { className: 'tree-twisty icon text-lg' }));
    el.classList.add('tree-row', 'state-layer', 'cursor-pointer', 'select-none', 'font-sans', 'text-label-large');
    el.style.setProperty('--depth', depth);
    if (open !== null) el.setAttribute('aria-expanded', String(open));
    return el;
  }

  // el becomes the list of a folder's rows, which sit at depth; each of them draws the folder's guide (files.css).
  function kids(el, depth) {
    el.classList.add('tree-kids');
    el.setAttribute('role', 'group');
    el.style.setProperty('--depth', depth);
    return el;
  }

  // The folder rows a row sits in, the outermost first.
  function parents(tree, r) {
    const out = [];
    for (let g = r.parentElement.closest('.tree-kids'); g && tree.contains(g); g = g.parentElement.closest('.tree-kids')) {
      if (g.previousElementSibling?.classList.contains('tree-row')) out.unshift(g.previousElementSibling);
    }
    return out;
  }

  function scroller(tree) {
    for (let p = tree.parentElement; p; p = p.parentElement) {
      if (/auto|scroll/.test(getComputedStyle(p).overflowY) && p.scrollHeight > p.clientHeight) return p;
    }
    return null;
  }

  // tree: the element that holds the rows (it may be filled again at any time). below(): where the stuck rows start,
  // when something of the page already sticks over the top of the scrolling box. Returns tree.
  function mount(tree, { below } = {}) {
    tree.classList.add('tree');
    const top = document.createElement('div');
    top.className = 'tree-sticky';
    top.setAttribute('aria-hidden', 'true');
    let shown = [], frame = 0;

    const light = () => {
      const r = document.activeElement?.closest?.('.tree-row');
      if (!r || !tree.contains(r) || top.contains(r)) return;
      const own = r.getAttribute('aria-expanded') === 'true' && r.nextElementSibling?.classList.contains('tree-kids') && r.nextElementSibling;
      const g = own || r.parentElement.closest('.tree-kids');
      tree.querySelectorAll('.tree-kids.lit').forEach((x) => x !== g && x.classList.remove('lit'));
      if (g && tree.contains(g)) g.classList.add('lit');
    };

    // A click on a stuck folder scrolls its own row back to where it would stick: right under its parents.
    const jump = (r) => {
      const sc = scroller(tree);
      if (!sc) return;
      sc.scrollTop += r.getBoundingClientRect().top - (below ? below() : sc.getBoundingClientRect().top) - Math.min(parents(tree, r).length, MOST) * ROW;
      r.focus({ preventScroll: true });
    };

    const update = () => {
      frame = 0;
      if (top.parentNode !== tree) tree.append(top);
      const sc = scroller(tree), edge = sc ? (below ? below() : sc.getBoundingClientRect().top) : 0;
      let stick = [];
      if (sc && tree.getBoundingClientRect().top < edge) {
        const rows = [...tree.querySelectorAll('.tree-row')].filter((r) => r.offsetParent !== null && !top.contains(r));
        const at = (y) => {
          let lo = 0, hi = rows.length;
          while (lo < hi) { const m = (lo + hi) >> 1; if (rows[m].getBoundingClientRect().bottom <= y + 1) lo = m + 1; else hi = m; }
          return rows[lo];
        };
        for (let pass = 0; pass < 2; pass++) {  // the stuck rows cover the top: the row under them decides, once more
          const first = at(edge + stick.length * ROW);
          stick = [];
          for (const p of first ? parents(tree, first) : []) {
            if (stick.length === MOST || p.getBoundingClientRect().top >= edge + stick.length * ROW) break;
            stick.push(p);
          }
        }
      }
      if (stick.length !== shown.length || stick.some((r, i) => r !== shown[i])) {
        shown = stick;
        top.replaceChildren(...stick.map((r) => {
          const c = r.cloneNode(true);
          c.removeAttribute('id');
          c.tabIndex = -1;
          c.classList.remove('current');
          c.addEventListener('click', (e) => { e.stopPropagation(); jump(r); });
          return c;
        }));
      }
      top.style.top = `${edge - tree.getBoundingClientRect().top}px`;
      // the last one is pushed up by the next folder, as its own rows end
      const last = top.lastElementChild, end = shown.at(-1)?.nextElementSibling;
      if (last && end) last.style.transform = `translateY(${Math.min(0, Math.round(end.getBoundingClientRect().bottom - edge - shown.length * ROW))}px)`;
    };
    const later = () => { if (!frame) frame = requestAnimationFrame(update); };

    tree.addEventListener('focusin', light);
    tree.addEventListener('click', light);
    document.addEventListener('scroll', (e) => { if (e.target === document || e.target.contains?.(tree)) later(); }, true);
    addEventListener('resize', later);
    new MutationObserver((list) => { if (list.some((m) => m.target !== top && !top.contains(m.target))) later(); })
      .observe(tree, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'aria-expanded'] });
    later();
    return tree;
  }

  // A folder's rows open or close with no overshoot: their height (standard) and their fade (standard-fade).
  function fold(el, open) {
    el._open = open;
    el.hidden = false;
    const h = el.scrollHeight;
    el.style.overflow = 'hidden';
    return root.M3.animate(el, { height: open ? ['0px', `${h}px`] : [`${h}px`, '0px'], opacity: open ? [0, 1] : [1, 0] }, 'standard', { opacity: 'standard-fade' }).then(() => {
      if (el._open !== open) return;  // folded the other way meanwhile
      el.style.height = el.style.overflow = el.style.opacity = '';
      el.hidden = !open;
    });
  }

  const api = { row, kids, mount, fold, ROW };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Tree = api;
})(typeof window !== 'undefined' ? window : globalThis);
