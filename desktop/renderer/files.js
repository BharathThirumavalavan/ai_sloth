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

  function humanSize(bytes) {
    if (typeof bytes !== 'number' || !(bytes >= 0)) return '';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let v = bytes, i = 0;
    while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
    if (Math.round(v) >= 1024 && i < units.length - 1) { v = 1; i++; }
    return `${i && v < 9.95 ? v.toFixed(1).replace(/\.0$/, '') : Math.round(v)} ${units[i]}`;
  }

  function nameField({ label, name, select = name.length, keepEmpty, home, run, end }) {
    const field = root.M3.textField({ label, value: name, variant: 'inline' }), input = field.input;
    input.classList.add('ft-rename');
    const said = h('div', { class: 'ft-rename-error mx-2 rounded-extra-small bg-error-container px-2 py-1 text-body-small text-on-error-container', role: 'alert', hidden: true });
    let done = false;
    const stop = () => { done = true; said.remove(); end(); };
    const commit = async () => {
      const to = input.value.trim();
      if (done) return;
      if ((!to && !keepEmpty) || to === name) return stop();
      done = true;
      const r = await run(to);
      if (!r?.error) return stop();
      done = false;
      Object.assign(said, { hidden: false, textContent: r.error });
      input.focus();
    };
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); commit(); }
      if (e.key === 'Escape') { e.preventDefault(); stop(); home?.focus(); }
    });
    input.addEventListener('blur', () => { if (said.hidden) commit(); });
    return { field, said, start: () => { input.focus(); input.setSelectionRange(0, select); } };
  }

  const GIT_WORDS = { M: 'Modified', A: 'Added', D: 'Deleted', R: 'Renamed', U: 'Untracked', C: 'Conflict', ignored: 'Ignored by git' };
  function tree(container, { load, onOpen, onOpenMany, onMenu, onMove, onRename }) {
    const open = new Set();
    const loaded = new WeakSet();
    const listed = new Map();
    let current = null;
    const holds = (path) => current !== null && path === current.slice(0, Math.max(0, current.lastIndexOf('/')));
    const markHolder = () => list.querySelectorAll('.ft-dir').forEach((r) => r.toggleAttribute('data-holds', holds(r.dataset.path)));
    let changes = 0;
    let refreshing = null, queued = null, rowsBusy = null, renaming = false, missed = false;
    const list = h('div', { class: 'ft' });

    function note(text, depth, extra) {
      const el = h('div', { class: `ft-note${extra ? ` ${extra}` : ''}` }, text);
      el.style.setProperty('--depth', depth);
      return el;
    }

    const leaf = (entry) => entry.name.split('/').pop();
    const HIDDEN = 'Hidden from sessions: it looks like a secret, so no agent session of this task can read it or be sent it. Only you can open it here.';
    const hiddenMark = () => h('span', { class: 'ft-hidden inline-flex shrink-0 self-center text-on-surface-variant', role: 'img', 'aria-label': HIDDEN, title: HIDDEN }, root.M3.icon('visibility_off', { size: 14 }));
    const row = (entry, depth, kind) => root.M3.pressMorph(Tree.row(h('button', { type: 'button', draggable: 'true', 'data-path': entry.path, 'data-git': entry.git, title: entry.private ? `${entry.path}\n${HIDDEN}` : entry.path,
      class: `ft-row ${kind} border-0 bg-transparent font-sans text-on-surface data-holds:bg-surface-container-highest current:bg-primary-container current:text-label-large-emphasized current:text-on-primary-container data-picked:bg-primary-container data-picked:text-on-primary-container data-drop:bg-primary-container data-drop:text-on-primary-container data-drop:outline-2 data-drop:outline-primary` },
    iconFor(leaf(entry), kind === 'ft-dir'), h('span', { class: 'ft-name min-w-0 truncate' }, entry.name), ...(entry.private ? [hiddenMark()] : [])), depth, kind === 'ft-dir' ? false : null));
    const mark = (entry) => h('span', { class: 'ft-git w-4 shrink-0 text-center text-label-small', title: GIT_WORDS[entry.git] }, entry.dir || entry.git === 'ignored' ? '' : entry.git);

    let errorsOf = () => 0, commentsOf = () => 0;
    const said = (el) => { const n = commentsOf(el.dataset.path, el.classList.contains('ft-dir'));
      el.querySelector('.ft-said').replaceChildren(...(n ? [root.M3.icon('chat_bubble', { size: 14 }), String(n)] : [])); };
    const saidBox = (dir) => h('span', { class: `ft-said flex shrink-0 items-center gap-0.5 text-label-small text-warn-icon empty:hidden${dir ? ' ml-auto' : ''}` });
    const flag = (el) => { const n = errorsOf(el.dataset.path); el.classList.toggle('ft-problem', n > 0); el.querySelector('.ft-count').textContent = n || ''; };

    let anchor = null;
    const shownFiles = () => [...list.querySelectorAll('.ft-file')].filter((r) => !r.closest('[hidden]'));
    function pickRange(el) {
      const all = shownFiles(), to = all.indexOf(el), from = Math.max(0, all.findIndex((r) => r.dataset.path === anchor));
      all.forEach((r, i) => r.toggleAttribute('data-picked', i >= Math.min(from, to) && i <= Math.max(from, to)));
    }
    const picked = () => [...list.querySelectorAll('.ft-file[data-picked]')].map((r) => r.dataset.path);
    const redraw = (kids, rows) => {
      const kept = new Set(picked());
      kids.replaceChildren(...rows);
      list.querySelectorAll('.ft-file').forEach((r) => r.toggleAttribute('data-picked', kept.has(r.dataset.path)));
    };
    const pickNone = () => list.querySelectorAll('.ft-file[data-picked]').forEach((r) => r.removeAttribute('data-picked'));

    function file(entry, depth) {
      const el = row(entry, depth, 'ft-file');
      el.append(h('span', { class: 'ft-size ml-auto shrink-0 whitespace-nowrap text-label-small text-on-surface-variant' }, humanSize(entry.size)), h('span', { class: 'ft-count shrink-0 text-label-small empty:hidden' }), saidBox(false), mark(entry));
      flag(el);
      said(el);
      if (entry.path === current) el.classList.add('current');
      el.addEventListener('click', (e) => {
        if (e.shiftKey) return pickRange(el);
        if (e.ctrlKey || e.metaKey) { anchor = entry.path; if (el.toggleAttribute('data-picked') && picked().length === 1) onOpen(entry.path, e); return null; }
        pickNone();
        list.querySelector('.ft-row.current')?.classList.remove('current');
        el.classList.add('current');
        current = anchor = entry.path;
        markHolder();
        return M3.answerFirst(el, () => onOpen(entry.path, e));
      });
      return el;
    }

    async function folder(entry, depth) {
      const el = row(entry, depth, 'ft-dir');
      el.append(saidBox(true), mark(entry));
      el.toggleAttribute('data-holds', holds(entry.path));
      said(el);
      const kids = Tree.kids(h('div', { class: 'ft-kids' }), depth + 1);
      let shown = null;
      const show = (want, drawn = () => {}) => (want === open.has(entry.path) ? shown : (shown = turn(want, drawn)));
      async function turn(want, drawn) {
        changes++;
        if (want) open.add(entry.path); else open.delete(entry.path);
        el.setAttribute('aria-expanded', String(want));
        el.querySelector('.ft-icon')?.replaceWith(iconFor(leaf(entry), true, want));
        // A redraw reads what is open, so that is set before the first wait.
        await drawn();
        if (!el.isConnected) return;
        if (want && !loaded.has(kids)) await sayReading(kids, entry.path, depth + 1, fill(kids, entry.path, depth + 1));
        if (want === open.has(entry.path)) Tree.fold(kids, want);
      }
      el.showKids = show;
      el.addEventListener('click', () => show(!open.has(entry.path), () => M3.answerFirst(el, () => {})));
      el.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        show(e.key === 'ArrowRight');
      });
      const isOpen = open.has(entry.path);
      el.setAttribute('aria-expanded', String(isOpen));
      if (isOpen) el.querySelector('.ft-icon')?.replaceWith(iconFor(leaf(entry), true, true));
      kids.hidden = !isOpen;
      if (isOpen) await fill(kids, entry.path, depth + 1);
      return [el, kids];
    }

    function readingLine(words, depth) {
      const line = note(words, depth, 'gap-2');
      line.setAttribute('role', 'status');
      line.prepend(root.M3.loadingIndicator({ size: 16, label: words }));
      return line;
    }
    function sayReading(kids, path, depth, work) {
      const timer = setTimeout(() => {
        if (!open.has(path) || kids.querySelector('.ft-row')) return;
        kids.replaceChildren(readingLine('Reading the folder…', depth));
        Tree.fold(kids, true);
      }, 50);
      return work.finally(() => clearTimeout(timer));
    }

    const rowsFor = (entries, depth) => Promise.all(entries.map((e) => (e.dir ? folder(e, depth) : file(e, depth))));
    async function* chunksOf(entries, depth) {
      for (let i = 0; i < entries.length; i += Tree.BLOCK) {
        if (i) await root.scheduler.yield();
        yield rowsFor(entries.slice(i, i + Tree.BLOCK), depth);
      }
    }
    async function rowsOf(entries, depth) {
      const rows = [];
      for await (const chunk of chunksOf(entries, depth)) rows.push(...chunk);
      return rows.length ? Tree.blocks(rows) : [note('empty', depth)];
    }

    const setMark = (el, entry) => { if (entry.git) { el.dataset.git = entry.git; el.querySelector('.ft-git').replaceWith(mark(entry)); } };
    async function fillInChunks(kids, sub, depth, start) {
      const rows = await rowsFor(start.entries, depth), end = readingLine(`Reading the rest of ${start.total.toLocaleString()} items…`, depth);
      redraw(kids, [Tree.block(rows), end]);
      Tree.fold(kids, open.has(sub));
      const { entries } = await load(sub), shown = start.entries.length;
      if (end.parentNode !== kids) return;
      if (start.entries.some((e, i) => e.path !== entries[i]?.path)) { redraw(kids, await rowsOf(entries, depth)); return; }
      rows.forEach((r, i) => setMark([r].flat()[0], entries[i]));
      for await (const chunk of chunksOf(entries.slice(shown), depth)) {
        if (end.parentNode !== kids) return;
        end.before(Tree.block(chunk));
      }
      end.remove();
    }

    const filling = new Set();
    function fill(kids, sub, depth) {
      const p = fillKids(kids, sub, depth);
      filling.add(p);
      return p.finally(() => filling.delete(p));
    }
    async function fillKids(kids, sub, depth) {
      listed.set(sub, { kids, depth });
      try {
        const got = await load(sub, kids.isConnected && !loaded.has(kids));
        loaded.add(kids);
        if (got.total) await fillInChunks(kids, sub, depth, got);
        else redraw(kids, await rowsOf(got.entries, depth));
      } catch (e) {
        loaded.delete(kids);
        kids.replaceChildren(note(String((e && e.message) || e), depth, 'ft-error'));
      }
    }

    function refreshRows(paths) {
      return (rowsBusy = Promise.resolve(rowsBusy).catch(() => {}).then(() => fillRows(paths)));
    }
    async function fillRows(paths) {
      const parents = [...new Set(paths.map((p) => p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : ''))]
        .filter((p) => listed.has(p)).sort((a, b) => a.split('/').length - b.split('/').length);
      const targets = parents.filter((p, i) => !parents.slice(0, i).some((up) => p.startsWith(`${up}/`)));
      for (const p of targets) {
        const at = listed.get(p);
        if (at) await fill(at.kids, p, at.depth);
      }
    }

    function refresh(paths) {
      if (renaming) { missed = true; return Promise.resolve(); }
      if (Array.isArray(paths)) return refreshRows(paths);
      if (refreshing) return (queued ||= refreshing.catch(() => {}).then(() => { queued = null; return refresh(); }));
      refreshing = (async () => {
        const fresh = h('div');
        listed.clear();
        let seen;
        do { seen = changes; await fill(fresh, '', 0); } while (seen !== changes);
        const focused = list.contains(document.activeElement) ? document.activeElement.dataset.path : undefined;
        redraw(list, fresh.childNodes);
        listed.set('', { kids: list, depth: 0 });
        if (focused !== undefined) [...list.querySelectorAll('.ft-row')].find((r) => r.dataset.path === focused)?.focus();
      })().finally(() => { refreshing = null; });
      return refreshing;
    }

    container.addEventListener('contextmenu', (e) => {
      const r = e.target.closest('.ft-row:not(.ft-renaming)');
      if (!onMenu || e.target.closest('.ft-renaming')) return;
      e.preventDefault();
      if (r) onMenu(r.dataset.path, r.classList.contains('ft-dir'), r, e); else onMenu('', true, list, e);
    });

    let dragged = null, lit = null;
    const light = (r) => { if (r === lit) return; lit?.removeAttribute('data-drop'); lit = r; r?.setAttribute('data-drop', ''); };
    const into = (e) => {
      const r = e.target.closest('.ft-dir'), from = dragged?.dataset.path;
      return r && from && r.dataset.path !== from && !r.dataset.path.startsWith(`${from}/`) && from !== `${r.dataset.path}/${from.split('/').pop()}` ? r : null;
    };
    list.addEventListener('dragstart', (e) => {
      dragged = e.target.closest('.ft-row');
      if (!dragged || !onMove) return;
      const name = dragged.dataset.path.split('/').pop(), M3 = root.M3;
      const pill = M3.h('div', { class: 'fixed -top-20 left-0 flex h-8 items-center gap-2 rounded-full bg-surface-container-highest px-3 font-sans text-label-large-emphasized text-on-surface shadow-level-2' },
        iconFor(name, dragged.classList.contains('ft-dir')), name);
      document.body.append(pill);
      e.dataTransfer.effectAllowed = 'copyMove';
      e.dataTransfer.setData('text/plain', dragged.dataset.path);
      e.dataTransfer.setDragImage(pill, 12, 16);
      setTimeout(() => pill.remove());
      dragged.classList.add('opacity-38');
    });
    list.addEventListener('dragover', (e) => { const r = into(e); light(r); if (r) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; } });
    list.addEventListener('dragleave', (e) => { if (!list.contains(e.relatedTarget)) light(null); });
    list.addEventListener('drop', (e) => { const r = into(e); light(null); if (r) { e.preventDefault(); onMove(dragged.dataset.path, r.dataset.path); } });
    list.addEventListener('dragend', () => { dragged?.classList.remove('opacity-38'); dragged = null; light(null); });

    const rowOf = (path) => [...list.querySelectorAll('.ft-row')].find((r) => r.dataset.path === path);
    const settled = () => Promise.all([refreshing, rowsBusy, ...filling].map((p) => Promise.resolve(p).catch(() => {})));
    function askName({ label, name, dir, icon, depth, place, home, run }) {
      const dot = name.lastIndexOf('.');
      const ask = nameField({ label, name, home, run, select: dir || dot <= 0 ? name.length : dot,
        end: () => { renaming = false; box.remove(); back(); if (missed) { missed = false; refresh(); } } });
      const box = Tree.row(h('div', { class: 'ft-row ft-renaming' }, icon, ask.field), depth);
      const back = place(box);
      box.after(ask.said);
      ask.start();
    }

    async function rename(path, run) {
      renaming = true;
      await settled();
      const el = rowOf(path);
      if (!el) { renaming = false; return; }
      const name = leaf({ name: path }), dir = el.classList.contains('ft-dir');
      askName({ label: `Rename ${name}`, name, dir, icon: iconFor(name, dir, el.getAttribute('aria-expanded') === 'true'), depth: el.style.getPropertyValue('--depth'), home: el,
        place: (box) => { el.before(box); el.hidden = true; return () => { el.hidden = false; }; },
        run: (to) => run(path.slice(0, path.length - name.length) + to) });
    }

    async function create(at, dir, run) {
      renaming = true;
      await settled();
      const el = at ? rowOf(at) : null;
      if (at && !el) { renaming = false; return; }
      if (el) await el.showKids(true);
      const { kids, depth } = listed.get(at) || { kids: list, depth: 0 };
      askName({ label: dir ? 'New folder name' : 'New file name', name: '', dir, icon: iconFor('', dir), depth, home: el,
        place: (box) => { const empty = kids.querySelector(':scope > .ft-note'); kids.prepend(box); if (empty) empty.hidden = true; return () => { if (empty) empty.hidden = false; }; },
        run: (name) => run(at ? `${at}/${name}` : name) });
    }
    list.addEventListener('keydown', (e) => {
      const r = e.key === 'F2' && e.target.closest('.ft-row');
      if (r && onRename) { e.preventDefault(); onRename(r.dataset.path); }
      if (e.key === 'Enter' && picked().length > 1 && onOpenMany) { e.preventDefault(); e.stopPropagation(); onOpenMany(picked()); }
      if (e.key === 'Escape' && picked().length) { e.stopPropagation(); pickNone(); }
    });

    list.append(note('…', 0));
    container.replaceChildren(Tree.mount(list));
    refresh();
    return { refresh, rename, create, picked, problems: (fn) => { errorsOf = fn; list.querySelectorAll('.ft-file').forEach(flag); },
      comments: (fn) => { commentsOf = fn; list.querySelectorAll('.ft-row[data-path]').forEach(said); } };
  }

  const TAGS = new Set(['p', 'ul', 'ol', 'li', 'strong', 'em', 'code', 'pre', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'div', 'span', 'h4', 'figure', 'blockquote', 'sup']);
  const link = (text, href) => h('span', { class: 'link', role: 'link', tabindex: 0, 'data-href': href }, text);
  function dom(node, each) {
    if (typeof node === 'string') return document.createTextNode(node);
    const [tag, attrs, ...kids] = node, inner = kids.map((kid) => dom(kid, each));
    if (tag === 'a') return link(inner, attrs.href);
    if (tag === 'fn') return h('span', { class: 'link', role: 'link', tabindex: 0, 'data-fn': attrs.to, 'aria-label': attrs.label || `Footnote ${kids[0]}` }, inner);
    if (tag === 'checkbox') return root.M3.taskMark({ done: attrs.checked });
    if (tag === 'fold') return root.M3.foldSection({ title: inner[0], body: inner.slice(1) });
    if (tag === 'status') return root.M3.statusBadge({ role: attrs.role, label: kids[0], small: true });
    const el = h(TAGS.has(tag) ? tag : 'span', { class: attrs.class, 'data-lang': attrs.lang, 'data-level': attrs.level, 'data-path': attrs['data-path'], 'data-line': attrs['data-line'], 'data-end': attrs['data-end'], 'data-ref': attrs['data-ref'], 'data-fn-id': attrs['data-fn-id'] }, inner);
    if (each) each(el, attrs);
    return el;
  }

  function raw(text) {
    const rows = text.split('\n');
    if (text.endsWith('\n')) rows.pop();
    const box = h('div', { class: 'fv-lines' }, rows.map((line) => h('div', { class: 'fv-l' }, `${line.replace(/\r$/, '')}\n`)));
    box.style.setProperty('--digits', String(rows.length).length);
    return box;
  }

  const TYPE_ROLE = { ts: 'info', tsx: 'info', py: 'info', go: 'info', js: 'warn', jsx: 'warn', json: 'warn', html: 'fail', rs: 'fail', css: 'success', sh: 'success' };
  function typeChip(name) {
    const ext = /\.(\w{1,4})$/.exec(name)?.[1].toLowerCase();
    return ext ? { text: ext.toUpperCase(), role: TYPE_ROLE[ext] || 'neutral' } : null;
  }

  const SETTINGS_FILE = /^\.env(\.|$)|\.env$/;
  function iconFor(name, dir = false, open = false) {
    if (dir) return root.M3.icon(open ? 'folder_open' : 'folder', { size: 16, cls: `ft-icon ${open ? 'text-primary' : 'text-on-surface-variant'}` });
    const chip = typeChip(name);
    if (chip?.text.length === 2) return h('span', { class: `ft-icon ft-chip rounded-extra-small font-mono text-label-small-emphasized ${root.M3.STATUS_ROLES[chip.role].box}`, 'aria-hidden': 'true', text: chip.text });
    return picture(name);
  }
  function picture(name) {
    const t = root.ICON_TABLE, low = String(name).toLowerCase();
    let id = 'file';
    if (t) {
      const parts = low.split('.'), ext = parts.slice(1).map((_, i) => parts.slice(i + 1).join('.')).find((e) => t.ext[e]);
      id = t.names[low] || (SETTINGS_FILE.test(low) ? 'tune' : ext ? t.ext[ext] : 'file');
    }
    return h('img', { class: 'ft-icon', src: `icons/${id}.svg`, alt: '', 'aria-hidden': 'true', draggable: 'false' });
  }

  const PATH_PARTS = 4;
  function shortPath(path, home) {
    const inHome = !!home && path.startsWith(`${home}/`), parts = (inHome ? path.slice(home.length) : path).split('/').filter(Boolean);
    if (parts.length > PATH_PARTS) return `…/${parts.slice(-PATH_PARTS).join('/')}`;
    return inHome ? `~/${parts.join('/')}` : path;
  }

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
  const ICONS = { magnifier: MAGNIFIER, copy: CLIPBOARD,
    restart: [['path', { d: 'M13 8a5 5 0 1 1-1.5-3.5' }], ['polyline', { points: '13 2.2 13 5 10.2 5' }]],
    stop: [['rect', { x: 4, y: 4, width: 8, height: 8, rx: 1.2 }]],
    terminal: [['rect', { x: 1.5, y: 2.5, width: 13, height: 11, rx: 1.5 }], ['path', { d: 'M4.5 6l2 2-2 2M8.5 10.5h3' }]],
    play: [['path', { d: 'M5.5 3.5l7 4.5-7 4.5z' }]],
    compare: [['circle', { cx: 4, cy: 4, r: 1.5 }], ['circle', { cx: 12, cy: 12, r: 1.5 }], ['path', { d: 'M4 5.5V10a2 2 0 0 0 2 2h3.5M12 10.5V6a2 2 0 0 0-2-2H6.5' }]],
    'go-file': [['path', { d: 'M9 1.5H4a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V5.5L9 1.5zM9 1.5v4h4M6 10h4M8.5 8.5L10 10l-1.5 1.5' }]],
    flag: [['path', { d: 'M4 14V2.5M4 3h8l-2 2.5L12 8H4' }]],
    code: [['path', { d: 'M5.5 4.5L2 8l3.5 3.5M10.5 4.5L14 8l-3.5 3.5' }]],
    flask: [['path', { d: 'M6.5 2.5h3M7 2.5v4l-3.5 6.1a1 1 0 0 0 .9 1.4h7.2a1 1 0 0 0 .9-1.4L9 6.5v-4M5 10.5h6' }]],
    close: [['path', { d: 'M4 4l8 8M12 4l-8 8' }]],
    tick: [['path', { d: 'M3.5 8.5l3 3 6-7' }]],
    edit: [['path', { d: 'M3 13l.6-2.6L11 3l2 2-7.4 7.4L3 13z' }]],
    trash: [['path', { d: 'M3.5 4.5h9M6.5 4.5V3h3v1.5M5 4.5l.5 8.5h5l.5-8.5' }]],
    plus: [['path', { d: 'M8 3v10M3 8h10' }]],
    replace: [['path', { d: 'M2.5 5.5h7.5l-2-2M13.5 10.5H6l2 2' }]],
    'replace-all': [['path', { d: 'M2.5 4.5h7.5l-2-2M13.5 9.5H6l2 2M2.5 13.5h11' }]],
    branch: [['circle', { cx: 4.5, cy: 3.5, r: 1.5 }], ['circle', { cx: 4.5, cy: 12.5, r: 1.5 }], ['circle', { cx: 11.5, cy: 5.5, r: 1.5 }], ['path', { d: 'M4.5 5v6M11.5 7c0 2.5-2 3-7 4' }]],
    chevron: [['path', { d: 'M6 3.5l4.5 4.5L6 12.5' }]],
    back: [['path', { d: 'M10 3.5L5.5 8l4.5 4.5' }]],
    up: [['path', { d: 'M3.5 10l4.5-4.5 4.5 4.5' }]],
    down: [['path', { d: 'M3.5 6l4.5 4.5 4.5-4.5' }]],
    list: [['path', { d: 'M6 4h7.5M6 8h7.5M6 12h7.5M2.5 4h.5M2.5 8h.5M2.5 12h.5' }]],
    open: [['path', { d: 'M12.5 9v3.5a1 1 0 0 1-1 1h-8a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1H7M9.5 2.5h4v4M13.5 2.5L8 8' }]],
    logs: [['path', { d: 'M3 4h10M3 7h10M3 10h7M3 13h5' }]],
    star: [['path', { d: 'M8 2.5l1.7 3.5 3.8.5-2.8 2.6.7 3.8L8 11.1l-3.4 1.8.7-3.8-2.8-2.6 3.8-.5z' }]],
    eye: [['path', { d: 'M1.5 8s2.5-4.5 6.5-4.5S14.5 8 14.5 8s-2.5 4.5-6.5 4.5S1.5 8 1.5 8z' }], ['circle', { cx: 8, cy: 8, r: 2 }]],
    'eye-off': [['path', { d: 'M1.5 8s2.5-4.5 6.5-4.5S14.5 8 14.5 8s-2.5 4.5-6.5 4.5S1.5 8 1.5 8zM2.5 2.5l11 11' }], ['circle', { cx: 8, cy: 8, r: 2 }]],
    expand: [['path', { d: 'M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5L9 7M2.5 13.5L7 9' }]],
    error: [['circle', { cx: 8, cy: 8, r: 6 }], ['path', { d: 'M5.8 5.8l4.4 4.4M10.2 5.8l-4.4 4.4' }]],
    warning: [['path', { d: 'M8 2.2l6 10.8H2zM8 6.5v3M8 11.2v.1' }]],
    'one-column': [['rect', { x: 2, y: 2.5, width: 12, height: 11, rx: 1.5 }], ['path', { d: 'M4.5 6h7M4.5 8.5h7M4.5 11h4' }]],
    'side-by-side': [['rect', { x: 2, y: 2.5, width: 12, height: 11, rx: 1.5 }], ['path', { d: 'M8 2.5v11M4 6h2.5M4 8.5h2.5M9.5 6h2.5M9.5 8.5h2.5' }]],
    pin: [['path', { d: 'M5.5 1.8h5l-.7 4.4 2.4 2.6H3.8l2.4-2.6zM8 8.8v5.4' }]],
    share: [['circle', { cx: 4, cy: 8, r: 1.8 }], ['circle', { cx: 12, cy: 4, r: 1.8 }], ['circle', { cx: 12, cy: 12, r: 1.8 }], ['path', { d: 'M5.6 7.2l4.8-2.4M5.6 8.8l4.8 2.4' }]] };

  function finder(body) {
    const M3 = root.M3;
    let opts = {};
    const box = M3.searchField({ placeholder: 'Find', label: 'Find on this page', toggles: true, onChange: (o) => { opts = o; run(); } }), input = box.input;
    box.classList.add('fv-find-box', 'w-72');
    input.classList.add('fv-find-text');
    const count = h('span', { class: 'fv-find-count min-w-16 whitespace-nowrap px-1 font-sans text-label-small text-on-surface-variant' });
    const small = (name, label) => M3.iconButton({ icon: name, label });
    const prev = small('arrow_upward', 'The match before (Shift+Enter)'), next = small('arrow_downward', 'The next match (Enter)'), close = small('close', 'Close (Esc)');
    const bar = h('div', { class: 'fv-find h-10 items-center gap-0.5 rounded-full bg-surface-container-highest px-1 shadow-level-2' }, box, count, prev, next, close);
    for (const b of [prev, next]) b.dataset.step = '';
    const open = (on) => bar.classList.toggle('open', on);
    bar.addEventListener('focusout', (e) => { if (!input.value && !bar.contains(e.relatedTarget)) open(false); });
    let hits = [], at = 0;
    const marks = typeof CSS !== 'undefined' && CSS.highlights;
    const show = () => {
      count.textContent = !input.value ? '' : hits.length ? `${at + 1} of ${hits.length}` : 'No results';
      bar.classList.toggle('none', !!input.value && !hits.length);
      if (!marks) return;
      marks.delete('fv-cur');
      if (!hits.length) return;
      marks.set('fv-cur', new Highlight(hits[at]));
      hits[at].startContainer.parentElement.scrollIntoView({ block: 'center', inline: 'nearest' });
    };
    const pattern = () => findPattern({ ...opts, text: input.value }, 'g');
    const run = () => {
      hits = [];
      at = 0;
      if (marks) marks.delete('fv-hit');
      const re = input.value && pattern();
      if (re) {
        const walk = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
        for (let node = walk.nextNode(); node && hits.length < 5000; node = walk.nextNode()) {
          re.lastIndex = 0;
          for (let m = re.exec(node.data); m && hits.length < 5000; m = re.exec(node.data)) {
            if (!m[0]) { re.lastIndex++; continue; }
            const r = document.createRange();
            r.setStart(node, m.index);
            r.setEnd(node, m.index + m[0].length);
            hits.push(r);
          }
        }
        if (marks && hits.length) marks.set('fv-hit', new Highlight(...hits));
      }
      show();
    };
    const step = (by) => { if (hits.length) { at = (at + by + hits.length) % hits.length; show(); } };
    const clear = () => { input.value = ''; input.dispatchEvent(new Event('input')); };
    bar.addEventListener('keydown', (e) => {
      if (e.target !== input) return;
      if (e.key === 'Enter') { e.preventDefault(); step(e.shiftKey ? -1 : 1); }
      else if (e.key === 'Escape') { e.stopPropagation(); if (input.value) clear(); else { open(false); input.blur(); } }
    });
    prev.addEventListener('click', () => step(-1));
    next.addEventListener('click', () => step(1));
    close.addEventListener('click', () => { clear(); open(false); });
    return { bar, run, focus: () => { open(true); input.focus(); input.select(); } };
  }

  const named = (cls, shape, word, label) => h('button', { type: 'button', class: cls, title: label || word, 'aria-label': label }, shape && icon(ICONS[shape]), word);

  const MEDIA = { image: /\.(png|jpe?g|gif|webp|bmp|svg|avif)$/i, video: /\.(mp4|m4v|mov|webm|mkv|avi|ogv)$/i };
  const mediaKind = (name) => Object.keys(MEDIA).find((kind) => MEDIA[kind].test(String(name))) || null;

  const previews = (file) => !file.binary && /\.md$/i.test(file.name) && !!root.MD && !!file.text;

  function view(container, file, { code, onPreview, mode = 'rendered' } = {}) {
    const body = h('div', { class: 'fv-body' });
    const quiet = (text) => body.replaceChildren(h('div', { class: 'fv-quiet' }, text));
    let find = null;
    if (file.binary) quiet('This is a binary file, so it cannot be shown.');
    else if (previews(file) && mode !== 'raw') {
      find = finder(body);
      const md = h('div', { class: 'fv-md md' }, root.MD.markdown(file.text).map((node) => dom(node)));
      body.replaceChildren(md);
      if (onPreview) onPreview(md);
    } else {
      body.classList.toggle('fv-code', !!code);
      if (code) code(body); else if (file.text) body.replaceChildren(raw(file.text)); else quiet('This file is empty.');
    }
    container.replaceChildren(h('div', { class: 'fv' }, find && h('div', { class: 'fv-float' }, find.bar), body));
    if (find) find.run();
    return find;
  }

  function findPattern({ text, regex, wholeWord, matchCase }, flags = '') {
    const src = regex ? text : text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    try { return new RegExp(wholeWord ? `\\b(?:${src})\\b` : src, matchCase ? flags : `${flags}i`); } catch { return null; }
  }

  const api = { h, link, dom, tree, nameField, view, previews, mediaKind, humanSize, finder, findPattern, shortPath, iconFor, picture, icon: (name) => icon(ICONS[name]) };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Files = api;
})(typeof window !== 'undefined' ? window : globalThis);
