(function (root) {
  const ROW = 24, MOST = 5, BLOCK = 100;

  function row(el, depth, open = null, arrow = true) {
    if (arrow) el.prepend(Object.assign(document.createElement('span'), { className: 'tree-twisty icon text-lg' }));
    el.classList.add('tree-row', 'state-layer', 'cursor-pointer', 'select-none', 'font-sans', 'text-label-large');
    el.style.setProperty('--depth', depth);
    if (open !== null) el.setAttribute('aria-expanded', String(open));
    return el;
  }

  function kids(el, depth) {
    el.classList.add('tree-kids');
    el.setAttribute('role', 'group');
    el.style.setProperty('--depth', depth);
    return el;
  }

  function block(items) {
    const el = document.createElement('div');
    el.className = 'tree-block';
    el.style.setProperty('--rows', items.length);
    el.append(...items.flat().filter(Boolean));
    return el;
  }
  // The browser skips a block that is out of view. An item is a row, or a folder's row with its kids.
  function blocks(items) {
    if (items.length <= BLOCK) return items.flat();
    return Array.from({ length: Math.ceil(items.length / BLOCK) }, (_, i) => block(items.slice(i * BLOCK, (i + 1) * BLOCK)));
  }

  function rowAt(tree, y) {
    let at = tree;
    while (at && !at.classList.contains('tree-row')) {
      at = [...at.children].find((el) => !el.classList.contains('tree-sticky') && el.getBoundingClientRect().bottom > y + 1
        && (el.classList.contains('tree-row') || el.querySelector('.tree-row')));
    }
    return at;
  }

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
        for (let pass = 0; pass < 2; pass++) {
          const first = rowAt(tree, edge + stick.length * ROW);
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

  function fold(el, open) {
    el._open = open;
    el.hidden = !open;
    return Promise.resolve();
  }

  const api = { row, kids, block, blocks, mount, fold, ROW, BLOCK };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Tree = api;
})(typeof window !== 'undefined' ? window : globalThis);
