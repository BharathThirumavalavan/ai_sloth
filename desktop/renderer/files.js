// The Files part of the window: a folder tree that starts closed and loads one level at a time, and a read-only view
// of one file. Elements are built with createElement and textContent only, so nothing a file holds can run as markup.
(function (root) {
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'style') Object.assign(el.style, v);
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) el.append(kid);
    return el;
  }

  // 0 → '0 B', 1536 → '1.5 KB', 1048576 → '1 MB'. One decimal below 10, none above; '' for a folder (no size).
  function humanSize(bytes) {
    if (typeof bytes !== 'number' || !(bytes >= 0)) return '';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let v = bytes, i = 0;
    while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
    if (Math.round(v) >= 1024 && i < units.length - 1) { v = 1; i++; }
    return `${i && v < 9.95 ? v.toFixed(1).replace(/\.0$/, '') : Math.round(v)} ${units[i]}`;
  }

  function tree(container, { load, onOpen, onLocked }) {
    const open = new Set();        // paths of the folders that are open
    const loaded = new WeakSet();  // child lists already filled
    let current = null;            // path of the file opened last
    let changes = 0;               // counts opens and closes, so a reload that raced one is done again
    let refreshing = null;
    const list = h('div', { class: 'ft' });

    function note(text, depth, extra) {
      const el = h('div', { class: `ft-note${extra ? ` ${extra}` : ''}` }, text);
      el.style.setProperty('--depth', depth);
      return el;
    }

    function row(entry, depth, kind) {
      const el = h('button', { type: 'button', class: `ft-row ${kind}`, 'data-path': entry.path, title: entry.path },
        h('span', { class: 'ft-arrow' }), h('span', { class: 'ft-name' }, entry.name));
      el.style.setProperty('--depth', depth);
      return el;
    }

    function file(entry, depth) {
      const el = row(entry, depth, 'ft-file');
      el.append(h('span', { class: 'ft-size' }, humanSize(entry.size)));
      if (entry.path === current) el.classList.add('current');
      el.addEventListener('click', () => {
        list.querySelector('.ft-row.current')?.classList.remove('current');
        el.classList.add('current');
        current = entry.path;
        onOpen(entry.path);
      });
      return el;
    }

    // There, but closed: it looks like a secret, so it is named and never opened (a locked folder does not unfold).
    function locked(entry, depth) {
      const el = row(entry, depth, 'ft-locked');
      el.title = `${entry.path}\nLocked: it looks like a secret. It is not shown here, and no Claude session of this task may read it.`;
      el.setAttribute('aria-disabled', 'true');
      el.append(h('span', { class: 'ft-size' }, 'locked'));
      el.addEventListener('click', () => onLocked && onLocked(entry.path));
      return el;
    }

    async function folder(entry, depth) {
      const el = row(entry, depth, 'ft-dir');
      const kids = h('div', { class: 'ft-kids', role: 'group' });
      const show = async (want) => {
        if (want === open.has(entry.path)) return;
        changes++;
        if (want) open.add(entry.path); else open.delete(entry.path);
        el.setAttribute('aria-expanded', String(want));
        kids.hidden = !want;
        if (!want || loaded.has(kids)) return;
        kids.replaceChildren(note('…', depth + 1));
        await fill(kids, entry.path, depth + 1);
      };
      el.addEventListener('click', () => show(!open.has(entry.path)));
      el.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        show(e.key === 'ArrowRight');
      });
      const isOpen = open.has(entry.path);
      el.setAttribute('aria-expanded', String(isOpen));
      kids.hidden = !isOpen;
      if (isOpen) await fill(kids, entry.path, depth + 1);
      return [el, kids];
    }

    // Fills one folder's child list, its open folders included. A failed load shows its error there and is tried
    // again the next time the folder opens.
    async function fill(kids, sub, depth) {
      try {
        const entries = await load(sub);
        const rows = await Promise.all(entries.map((e) => (e.locked ? locked(e, depth) : e.dir ? folder(e, depth) : file(e, depth))));
        kids.replaceChildren(...(rows.length ? rows.flat() : [note('empty', depth)]));
        loaded.add(kids);
      } catch (e) {
        kids.replaceChildren(note(String((e && e.message) || e), depth, 'ft-error'));
      }
    }

    // Loads the top level and every open folder again, off screen, then swaps the rows in one go: nothing closes,
    // nothing flickers, and the keyboard stays on the row it was on.
    function refresh() {
      refreshing = refreshing || (async () => {
        const fresh = h('div');
        let seen;
        do { seen = changes; await fill(fresh, '', 0); } while (seen !== changes);
        const focused = list.contains(document.activeElement) ? document.activeElement.dataset.path : undefined;
        list.replaceChildren(...fresh.childNodes);
        if (focused !== undefined) [...list.querySelectorAll('.ft-row')].find((r) => r.dataset.path === focused)?.focus();
      })().finally(() => { refreshing = null; });
      return refreshing;
    }

    list.append(note('…', 0));
    container.replaceChildren(list);
    refresh();
    return { refresh };
  }

  const TAGS = new Set(['p', 'ul', 'ol', 'li', 'strong', 'code', 'pre', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'div', 'span', 'h4']);
  const link = (text, href) => h('span', { class: 'link', role: 'link', tabindex: 0, 'data-href': href }, text);
  // One node of MD.markdown's tree → an element. A link becomes a span the window's own click handler opens.
  // `each(el, attrs)`: what the caller adds to an element from the node's own attributes.
  function dom(node, each) {
    if (typeof node === 'string') return document.createTextNode(node);
    const [tag, attrs, ...kids] = node, inner = kids.map((kid) => dom(kid, each));
    if (tag === 'a') return link(inner, attrs.href);
    const el = h(TAGS.has(tag) ? tag : 'span', { class: attrs.class }, inner);
    if (each) each(el, attrs);
    return el;
  }

  // One element per line. The number is drawn by the style sheet, so a selection copies the text alone; each line
  // keeps its line break so copying keeps blank lines.
  function raw(text) {
    const rows = text.split('\n');
    if (text.endsWith('\n')) rows.pop();
    const box = h('div', { class: 'fv-lines' }, rows.map((line) => h('div', { class: 'fv-l' }, `${line.replace(/\r$/, '')}\n`)));
    box.style.setProperty('--digits', String(rows.length).length);
    return box;
  }

  // A small drawn icon: shapes given as [tag, attributes]. Drawn with the text's own colour, no styles written in.
  function icon(shapes) {
    const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
    for (const [k, v] of Object.entries({ viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(k, v);
    for (const [tag, attrs] of shapes) {
      const el = document.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
      svg.append(el);
    }
    return svg;
  }
  const MAGNIFIER = [['circle', { cx: 7, cy: 7, r: 4.5 }], ['line', { x1: 10.5, y1: 10.5, x2: 14, y2: 14 }]];
  const CLIPBOARD = [['rect', { x: 3.5, y: 3, width: 9, height: 11, rx: 1.5 }], ['rect', { x: 6, y: 1.5, width: 4, height: 3, rx: 1 }]];
  // the window's other small icons, kept in one place so every page draws the same ones
  const ICONS = { magnifier: MAGNIFIER, copy: CLIPBOARD,
    restart: [['path', { d: 'M13 8a5 5 0 1 1-1.5-3.5' }], ['polyline', { points: '13 2.2 13 5 10.2 5' }]],
    stop: [['rect', { x: 4, y: 4, width: 8, height: 8, rx: 1.2 }]],
    play: [['path', { d: 'M5.5 3.5l7 4.5-7 4.5z' }]],
    close: [['path', { d: 'M4 4l8 8M12 4l-8 8' }]],
    edit: [['path', { d: 'M3 13l.6-2.6L11 3l2 2-7.4 7.4L3 13z' }]],
    trash: [['path', { d: 'M3.5 4.5h9M6.5 4.5V3h3v1.5M5 4.5l.5 8.5h5l.5-8.5' }]] };

  // Search inside the file on screen, the way an editor does it: every match is marked, one is the current one,
  // Enter and the arrows move through them. The marks are the browser's own text highlights (CSS.highlights), so the
  // file's elements are not rewritten: a file of thousands of lines stays as fast as before.
  function finder(body) {
    const input = h('input', { class: 'fv-find-text', type: 'text', spellcheck: 'false', placeholder: 'Find on this page  (Ctrl+F)', 'aria-label': 'Find on this page' });
    const count = h('span', { class: 'fv-find-count' });
    const btn = (label, text, title) => h('button', { type: 'button', 'aria-label': label, title }, text);
    const prev = btn('The match before', '↑', 'The match before (Shift+Enter)'), next = btn('The next match', '↓', 'The next match (Enter)');
    const cased = btn('Match upper and lower case', 'Aa', 'Match upper and lower case');
    cased.setAttribute('aria-pressed', 'false');
    // At rest the search is one magnifier icon. A click on it, or Ctrl+F, opens it into the bar: the box to type in,
    // the count, the arrows. It folds back when it is left empty.
    const opener = btn('Find on this page', '', 'Find on this page (Ctrl+F)');
    opener.classList.add('fv-find-open');
    opener.append(icon(MAGNIFIER));
    const bar = h('span', { class: 'fv-find' }, opener, input, count, prev, next, cased);
    const open = (on) => bar.classList.toggle('open', on);
    opener.addEventListener('click', () => { open(true); input.focus(); });
    input.addEventListener('blur', () => { if (!input.value) open(false); });
    let hits = [], at = 0;
    const marks = typeof CSS !== 'undefined' && CSS.highlights;
    const show = () => {
      count.textContent = !input.value ? '' : hits.length ? `${at + 1} of ${hits.length}` : 'no match';
      bar.classList.toggle('none', !!input.value && !hits.length);
      if (!marks) return;
      marks.delete('fv-cur');
      if (!hits.length) return;
      marks.set('fv-cur', new Highlight(hits[at]));
      hits[at].startContainer.parentElement.scrollIntoView({ block: 'center', inline: 'nearest' });
    };
    const run = () => {
      hits = [];
      at = 0;
      if (marks) marks.delete('fv-hit');
      const exact = cased.getAttribute('aria-pressed') === 'true', q = exact ? input.value : input.value.toLowerCase();
      if (q) {
        const walk = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
        for (let node = walk.nextNode(); node && hits.length < 5000; node = walk.nextNode()) {
          const text = exact ? node.data : node.data.toLowerCase();
          for (let i = text.indexOf(q); i !== -1 && hits.length < 5000; i = text.indexOf(q, i + q.length)) {
            const r = document.createRange();
            r.setStart(node, i);
            r.setEnd(node, i + q.length);
            hits.push(r);
          }
        }
        if (marks && hits.length) marks.set('fv-hit', new Highlight(...hits));
      }
      show();
    };
    const step = (by) => { if (hits.length) { at = (at + by + hits.length) % hits.length; show(); } };
    input.addEventListener('input', run);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); step(e.shiftKey ? -1 : 1); }
      else if (e.key === 'Escape') { e.stopPropagation(); if (input.value) { input.value = ''; run(); } else { open(false); input.blur(); } }  // Escape clears, then folds the bar; the next one leaves the page
    });
    prev.addEventListener('click', () => step(-1));
    next.addEventListener('click', () => step(1));
    cased.addEventListener('click', () => { cased.setAttribute('aria-pressed', String(cased.getAttribute('aria-pressed') !== 'true')); run(); });
    return { bar, run, focus: () => { open(true); input.focus(); input.select(); } };
  }

  function view(container, file, { onCopy } = {}) {
    const count = `${file.lines} ${file.lines === 1 ? 'line' : 'lines'}`;
    const head = h('div', { class: 'fv-head' },
      h('span', { class: 'fv-path', title: file.path }, file.path),
      h('span', { class: 'fv-meta' }, humanSize(file.size) + (file.binary || file.truncated ? '' : ` · ${count}`)),
      file.truncated && h('span', { class: 'fv-cut' }, `showing the first ${count}`),
      file.hidden > 0 && h('span', { class: 'fv-cut fv-hidden' }, `${file.hidden} ${file.hidden === 1 ? 'value' : 'values'} hidden: ${file.hidden === 1 ? 'it looks' : 'they look'} like a secret`));
    const body = h('div', { class: 'fv-body' });
    const quiet = (text) => body.replaceChildren(h('div', { class: 'fv-quiet' }, text));

    const find = !file.binary && file.text ? finder(body) : null;
    if (find) head.append(find.bar);  // first of the things on the right: the switch and the buttons follow it closely
    if (file.binary) quiet('This is a binary file, so it cannot be shown.');
    else if (!file.text) quiet('This file is empty.');
    else if (/\.md$/i.test(file.name) && root.MD) {
      const seg = h('div', { class: 'seg fv-switch' }, ['rendered', 'raw'].map((mode) => h('button', { type: 'button', 'data-mode': mode }, mode)));
      const show = (mode) => {
        body.replaceChildren(mode === 'raw' ? raw(file.text) : h('div', { class: 'fv-md md' }, root.MD.markdown(file.text).map((node) => dom(node))));
        for (const b of seg.children) {
          b.classList.toggle('on', b.dataset.mode === mode);
          b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
        }
        find.run();  // the text on screen changed: find again in what shows now
      };
      seg.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) show(b.dataset.mode); });
      head.append(seg);
      show('rendered');
    } else body.replaceChildren(raw(file.text));

    if (!file.binary && file.text && onCopy) {
      const copy = h('button', { type: 'button', class: 'fv-copy', 'aria-label': 'Copy the whole file', title: 'Copy the whole file' }, h('span', { class: 'fv-said' }, 'copy'));
      copy.prepend(icon(CLIPBOARD));
      copy.addEventListener('click', async () => {
        let said = 'copied';
        try { await onCopy(file.text); } catch { said = 'not copied'; }
        const word = copy.querySelector('.fv-said');  // the icon stays; the word shows only as the answer
        word.textContent = said;
        copy.classList.add('said');
        setTimeout(() => { word.textContent = 'copy'; copy.classList.remove('said'); }, 1200);
      });
      head.append(copy);
    }
    container.replaceChildren(h('div', { class: 'fv' }, head, body));
    if (find) find.run();
    return find;  // the page's Ctrl+F puts the keyboard in its box
  }

  const api = { h, link, dom, tree, view, humanSize, finder, icon: (name) => icon(ICONS[name]) };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Files = api;
})(typeof window !== 'undefined' ? window : globalThis);
