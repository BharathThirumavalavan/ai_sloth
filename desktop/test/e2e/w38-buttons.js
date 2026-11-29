// W38: every control on every page does something. Each scene opens a page; each visible control in it is clicked
// with the mouse from that scene, and counts as alive when within 1.5 s the page changes, the app is asked something,
// focus moves, a dialog asks, or storage changes. A menu or dialog a click opens is swept the same way.
const { ipcMain, shell, dialog } = require('electron');

// Controls that do nothing on purpose: [scene, label, why]. A row already picked, picked again, counts as fine anyway.
const ALLOWED = [
  [/Appearance$/, 'Filled button', 'a sample in the colour preview'],
  [/Appearance$/, 'Tonal chip', 'a sample in the colour preview: it only shows its picked look'],
];

module.exports = (step, T) => {
  const { assert, fs, path, fx } = T;
  const OUT = process.env.BUTTONS_OUT;  // a JSON file for the full table, when a run wants one
  const calls = [];
  let wired = false;
  function wireMain() {
    if (wired) return;
    wired = true;
    for (const [ch, fn] of ipcMain._invokeHandlers) ipcMain._invokeHandlers.set(ch, (e, ...a) => { calls.push({ at: Date.now(), what: ch === 'bridge' ? `bridge:${a[0]}` : ch }); return fn(e, ...a); });
    for (const ch of ['term:input', 'term:size']) ipcMain.on(ch, () => calls.push({ at: Date.now(), what: ch }));
    ipcMain.removeAllListeners('win');  // the window's own buttons are seen, never obeyed: the run keeps its window
    ipcMain.on('win', (e, what) => calls.push({ at: Date.now(), what: `win:${what}` }));
    for (const k of ['openExternal', 'openPath', 'showItemInFolder']) shell[k] = async () => { calls.push({ at: Date.now(), what: `shell:${k}` }); return ''; };
    dialog.showOpenDialog = async () => { calls.push({ at: Date.now(), what: 'dialog:open' }); return { canceled: true, filePaths: [] }; };
  }
  // reads the window makes on its own timers: never a click's effect
  const POLLS = new Set(['tasks:list', 'bridge:team', 'bridge:state', 'bridge:peek', 'bridge:comments_list', 'bridge:taskdocs_list', 'bridge:notes_list', 'shell:list', 'secrets:list', 'term:size', 'syntax:check', 'mode:get', 'notify']);

  const PAGE = `window.__bt = window.__bt || (() => {
    const CLICKABLE = 'button, [role=button], [role^=menuitem], a, [role=tab], [role=option], [role=switch], [role=checkbox], [role=radio], [role=treeitem], summary, input[type=checkbox], input[type=radio], input[type=color], select, [data-href]';
    const log = [];
    window.confirm = (m) => { log.push('confirm: ' + m); return false; };
    window.alert = (m) => { log.push('alert: ' + m); };
    window.prompt = (m) => { log.push('prompt: ' + m); return null; };
    const click = HTMLInputElement.prototype.click;  // a file box's picker is the system's, outside the page: seen, never opened
    HTMLInputElement.prototype.click = function () { if (this.type === 'file') return void log.push('picker: files'); return click.call(this); };
    addEventListener('error', (e) => log.push('error: ' + e.message + ' @ ' + String(e.error?.stack || '').split('\\n').slice(1, 4).map((s) => s.trim()).join(' < ')));
    addEventListener('unhandledrejection', (e) => log.push('error: ' + (e.reason?.message || e.reason) + ' @ ' + String(e.reason?.stack || '').split('\\n').slice(1, 4).map((s) => s.trim()).join(' < ')));
    const tipNode = (n) => n.nodeType === 1 && n.getAttribute('role') === 'tooltip';
    const inside = (el) => el.closest('.monaco-editor, .xterm') && !el.closest('.cm-card, .monaco-editor .zone-widget, .monaco-editor .overlayWidgets [data-tip]');
    function pathOf(el) {
      if (el && el.nodeType !== 1) return pathOf(el.parentElement) + ' > #text';
      if (!el || el === document.body) return 'body';
      if (el === document.documentElement) return 'html';
      if (el.id && document.querySelectorAll('#' + CSS.escape(el.id)).length === 1) return '#' + CSS.escape(el.id);
      const p = el.parentElement;
      if (!p) return el.tagName.toLowerCase();
      return pathOf(p) + ' > ' + el.tagName.toLowerCase() + ':nth-child(' + ([...p.children].indexOf(el) + 1) + ')';
    }
    const words = (el) => { const c = el.cloneNode(true); c.querySelectorAll('.icon').forEach((i) => i.remove()); return c.textContent.replace(/\\s+/g, ' ').trim().slice(0, 50); };
    const labelOf = (el) => el.getAttribute('aria-label') || el.dataset.tip || words(el) || el.title || el.getAttribute('placeholder') || '';
    function shown(el) {
      if (!el.isConnected || el.closest('[hidden], [inert]')) return false;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return false;
      const s = getComputedStyle(el);
      return s.visibility !== 'hidden' && s.display !== 'none' && s.pointerEvents !== 'none' && Number(s.opacity) > 0.05;  // pointer-events none: a heading, not a control
    }
    // A point of the control that the mouse reaches (nothing over it), or null
    function spot(el) {
      const r = el.getBoundingClientRect();
      for (const [fx, fy] of [[0.5, 0.5], [0.2, 0.5], [0.8, 0.5], [0.5, 0.25], [0.5, 0.75], [0.1, 0.5]]) {
        const x = r.left + r.width * fx, y = r.top + r.height * fy;
        if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
        const at = document.elementFromPoint(x, y);
        if (at && (el === at || el.contains(at))) return [Math.round(x), Math.round(y)];
      }
      return null;
    }
    function list(within) {
      const box = within ? document.querySelector(within) : document;
      if (!box) return [];
      const all = [...box.querySelectorAll('*')].filter((el) => !tipNode(el) && !inside(el));
      const picked = new Set();
      for (const el of all) {
        if (el.matches(CLICKABLE)) { picked.add(el); continue; }
        if (getComputedStyle(el).cursor !== 'pointer') continue;
        if (el.parentElement && getComputedStyle(el.parentElement).cursor === 'pointer') continue;  // a part of a pointer box, not a control of its own
        if (el.closest(CLICKABLE)) continue;
        picked.add(el);
      }
      return [...picked].filter((el) => shown(el) && !(el.tagName === 'INPUT' && el.closest('label'))).map((el) => ({
        path: pathOf(el), label: labelOf(el), icon: el.querySelector('.icon')?.textContent || '', tag: el.tagName.toLowerCase(), role: el.getAttribute('role') || '',
        cls: String(el.className).split(' ').filter((c) => c && !/[:\\/\\[]/.test(c)).slice(0, 4).join('.'),
        type: el.type || '', picked: el.matches('[aria-selected=true], [aria-checked=true], [aria-current=page]') || !!el.querySelector('input:checked'),
        row: el.matches('[role=treeitem], [role=tab], [role=option], .tree-row, .scm-file, .egroup .tab') ,
        disabled: !!el.disabled || el.getAttribute('aria-disabled') === 'true', looksOff: ['default', 'not-allowed'].includes(getComputedStyle(el).cursor) || Number(getComputedStyle(el).opacity) < 0.6,
      }));
    }
    let mo = null, muts = [], before = null, clicked = null, scrolled = false;
    // a box scrolled that does not hold the control (scrolling the control into view is the test's own)
    addEventListener('scroll', (e) => { if (clicked && e.target.nodeType === 1 && !e.target.contains(clicked)) scrolled = true; }, true);
    function surfaces() {
      return [...document.querySelectorAll('[role=menu], [role=listbox], dialog[open], [role=dialog], #tasks, #secret, #member, #secret-view, #mode, #help, #viewer, #links-panel')]
        .filter((el) => shown(el)).map(pathOf);
    }
    const beyondLayout = () => JSON.stringify(Object.entries(localStorage).map(([k, v]) => (k === 'sloth-prefs' ? [k, { ...JSON.parse(v), layout: null, sideTab: null, side: null }] : [k, v])));
    const snap = () => ({ focus: document.activeElement, ls: JSON.stringify(Object.entries(localStorage)), more: beyondLayout(), log: log.length, surfaces: surfaces(), tabs: JSON.stringify(S.layout) });
    const sig = (m) => m.type + '|' + pathOf(m.target) + '|' + (m.attributeName || '');
    function watch(el) {
      muts = [];
      scrolled = false;
      clicked = el || null;
      before = snap();
      mo?.disconnect();
      mo = new MutationObserver((ms) => {
        for (const m of ms) {
          if (m.type === 'childList' && [...m.addedNodes, ...m.removedNodes].every(tipNode)) continue;
          if (tipNode(m.target) || m.target.closest?.('[role=tooltip]')) continue;
          if (m.type === 'attributes' && ['data-tip', 'style', 'title'].includes(m.attributeName)) continue;  // springs, fades and "3 min ago" run on their own
          muts.push({ sig: sig(m), self: !!clicked && clicked.contains(m.target) });
        }
      });
      mo.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
    }
    function take() {
      mo?.disconnect();
      const now = snap();
      return { muts, focus: now.focus !== before.focus ? pathOf(now.focus) : null, scrolled, ls: now.ls !== before.ls, lsMore: now.more !== before.more, layout: now.tabs !== before.tabs,
        said: log.slice(before.log), opened: now.surfaces.filter((s) => !before.surfaces.includes(s)) };
    }
    const peek = () => muts.map((m) => m.sig);
    const find = (p) => { try { return document.querySelector(p); } catch { return null; } };
    function aim(p) {
      const el = find(p);
      if (!el || !shown(el)) return null;
      if (!spot(el)) el.scrollIntoView({ block: 'center', inline: 'nearest' });  // clear of a sticky bar at a page's foot
      const at = spot(el);
      if (!at) { const r = el.getBoundingClientRect(); return 'covered by ' + pathOf(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }
      watch(el);
      return at;
    }
    return { list, watch, take, peek, aim, surfaces, find, shown };
  })(); true`;

  const js = (code) => T.js(code);
  let LS = null, LAYOUT = null;
  const snapRepo = path.join(fx.root, 'w38-repo'), snapGroup = path.join(fx.root, 'w38-group'), snapHc = path.join(fx.root, 'w38-hc');
  const copyDir = (from, to) => { fs.rmSync(to, { recursive: true, force: true }); fs.cpSync(from, to, { recursive: true }); };

  async function hardReset() {
    await js(`localStorage.clear(); for (const [k, v] of ${LS}) localStorage.setItem(k, v);`);
    T.wc.reload();
    await T.sleep(600);
    await T.until('the window back after a reset', () => js(`try { return typeof __bt === 'undefined' && !!S.st } catch { return false }`).catch(() => false), 20000);
    await js(PAGE);
  }
  async function base() {
    for (let i = 0; i < 2; i++) { T.key('Escape'); await T.sleep(40); }
    await js(`document.querySelectorAll('dialog[open]').forEach((d) => d.close());
      for (const f of [toggleTasks, toggleMode, toggleHelp, toggleSecret, toggleMember, toggleSecretView, toggleLinks]) { try { f(false); } catch {} }
      document.getElementById('viewer').hidden = true;
      try { if (Board.isOpen()) Board.toggle(false); } catch {}
      document.querySelectorAll('body > [role=menu]').forEach((m) => m.remove());
      setLayout(${LAYOUT}); document.activeElement?.blur?.();`);
    await T.sleep(150);
  }

  // A real mouse click on a point of the control nothing covers; then the pointer leaves for the title bar's corner.
  async function press(p, button = 'left') {
    const at = await js(`return __bt.aim(${JSON.stringify(p)})`);
    if (!Array.isArray(at)) return at;
    const [x, y] = at;
    T.wc.sendInputEvent({ type: 'mouseMove', x, y });
    T.wc.sendInputEvent({ type: 'mouseDown', x, y, button, clickCount: 1 });
    T.wc.sendInputEvent({ type: 'mouseUp', x, y, button, clickCount: 1 });
    return at;
  }
  const away = () => T.wc.sendInputEvent({ type: 'mouseMove', x: 2, y: 2 });

  // What the page does on its own over a while: those changes never count as a click's effect.
  async function idle(ms) {
    await js(`__bt.watch(null)`);
    await T.sleep(ms);
    return new Set((await js(`return __bt.take().muts.map((m) => m.sig)`)));
  }

  // One control, clicked from its scene: what it did.
  async function tryOne(c, noise, button = 'left') {
    let t0 = Date.now(), at = await press(c.path, button);
    for (let i = 0; !at && i < 12; i++) {  // a page drawn again after the reset may take a moment, or put the control elsewhere
      await T.sleep(200);
      const like = await js(`return __bt.list(null).find((x) => x.label === ${JSON.stringify(c.label)} && x.tag === ${JSON.stringify(c.tag)})?.path || null`);
      t0 = Date.now();
      at = await press(like || c.path, button);
    }
    if (!at) return { result: 'gone', effects: [] };
    if (!Array.isArray(at)) return { result: 'covered', effects: [at] };
    const asked = () => [...new Set(calls.filter((x) => x.at >= t0 && !POLLS.has(x.what)).map((x) => x.what))];
    const end = Date.now() + 1500;
    while (Date.now() < end) {
      await T.sleep(120);
      const fresh = (await js(`return __bt.peek()`)).filter((s) => !noise.has(s));
      if ((fresh.length || asked().length) && Date.now() - t0 > 350) break;
    }
    const seen = await js(`return __bt.take()`);
    away();
    const muts = seen.muts.filter((m) => !noise.has(m.sig)), other = muts.filter((m) => !m.self), self = muts.filter((m) => m.self);
    const errors = seen.said.filter((s) => s.startsWith('error'));
    const effects = [];
    if (asked().length) effects.push(`asks ${asked().join(', ')}`);
    if (seen.opened.length) effects.push(`opens ${seen.opened.join(', ')}`);
    if (seen.said.length) effects.push(seen.said.join('; '));
    if (seen.focus) effects.push(`focus ${seen.focus}`);
    if (seen.layout) effects.push('layout');
    if (seen.scrolled) effects.push('scrolls');
    if (seen.ls) effects.push('storage');
    if (other.length) effects.push(`page (${other.length}: ${[...new Set(other.map((m) => m.sig))].slice(0, 3).join(' ; ')})`);
    if (self.length) effects.push(`itself (${[...new Set(self.map((m) => m.sig.split('|').pop() || m.sig.split('|')[0]))].join(',')})`);
    const busy = self.some((m) => /\|aria-(busy|expanded)$/.test(m.sig));  // a Refresh that shows it reads again, or a box it unfolds
    const real = busy || seen.scrolled || asked().length || seen.opened.length || seen.said.length || seen.layout || seen.ls || other.length;
    const field = /^(switch|checkbox|radio)$/.test(c.role) || /^(input|select|label)$/.test(c.tag);  // a form's value, read when it is sent
    const native = c.tag === 'input' && /^(color|file)$/.test(c.type);  // the system's own picker opens, outside the page
    const result = errors.length ? 'throws' : real || (field && self.length) || native ? 'alive' : c.picked ? 'picked' : self.length ? 'self-only' : seen.focus ? 'focus-only' : 'dead';
    return { result, effects, opened: seen.opened, errors, changed: asked().some((w) => !/^bridge:(scm|scm_branches|scm_remotes|scm_stashes|scm_worktrees|files_list|search|skills_import_list|settings_get|notepads_list|rules_show|lint_repo)$/.test(w)), ls: seen.lsMore };
  }

  const results = [];
  const done = new Set();  // a control seen in an earlier scene (the title bar, the rail, the status bar) is swept once
  const keyOf = (c) => `${c.path}|${c.label}`;
  // the whole sweep, menus and dialogs too, takes about 11 minutes: a run of this part or of every part makes it; the
  // usual run clicks each page's own controls only
  const DEPTH = process.env.E2E_ALL || process.env.E2E_ONLY?.split(',').includes('w38-buttons') ? 2 : 0;

  async function sweep(scene, depth = 0) {
    await base();
    try { await scene.open(); } catch (e) {
      console.log(`  [w38] ${scene.name}: the scene did not open: ${e.message}`);
      results.push({ scene: scene.name, path: '', label: '(scene)', result: 'no-scene', effects: [e.message] });
      return;
    }
    await T.sleep(400);
    away();
    const noise = new Set([...GLOBAL, ...await idle(1500)]);
    const controls = (await js(`return __bt.list(${JSON.stringify(scene.within || null)})`)).filter((c) => !done.has(keyOf(c)));
    controls.forEach((c) => done.add(keyOf(c)));
    console.log(`  [w38] ${scene.name}: ${controls.length} controls (${Math.round((Date.now() - START) / 1000)} s in)`);
    const children = [];
    const again = async (r) => {
      if (r?.changed) { copyDir(snapRepo, fx.repo); copyDir(snapGroup, fx.g); copyDir(snapHc, fx.hcDir); await js(`scmRefresh?.()`).catch(() => {}); }
      if (r?.ls || r?.result === 'throws') await hardReset();
      await base();
      await scene.open();
      await T.sleep(150);
    };
    for (const c of controls) {
      let r;
      if (c.disabled) r = { result: c.looksOff ? 'disabled' : 'disabled-looks-on', effects: [] };
      else {
        r = await tryOne(c, noise);
        if (r.opened?.length && depth < DEPTH) children.push({ name: `${scene.name} › ${c.label || c.icon || c.path}`, within: r.opened[0], open: async () => { await scene.open(); await T.sleep(250); await press(c.path); await T.sleep(450); } });
      }
      results.push({ scene: scene.name, ...c, ...r });
      log(scene, c, r);
      if (!['disabled', 'disabled-looks-on'].includes(r.result)) await again(r);
      // a row's right-click menu, as VS Code's
      if (c.row && depth === 0 && DEPTH > 0 && !c.disabled) {
        const m = await tryOne(c, noise, 'right');
        if (m.opened?.length) {
          results.push({ scene: scene.name, ...c, label: `${c.label} (right-click)`, ...m });
          log(scene, { ...c, label: `${c.label} (right-click)` }, m);
          children.push({ name: `${scene.name} › right-click ${c.label}`, within: m.opened[0], open: async () => { await scene.open(); await T.sleep(250); await press(c.path, 'right'); await T.sleep(450); } });
        }
        await again(m);
      }
    }
    for (const ch of children) await sweep(ch, depth + 1);
    if (OUT) fs.writeFileSync(OUT, JSON.stringify(results, null, 1));
  }
  const log = (scene, c, r) => process.env.BUTTONS_LOG && console.log(`    ${r.result.padEnd(10)} ${scene.name.slice(0, 30).padEnd(30)} ${(c.label || c.icon || c.path).slice(0, 40).padEnd(40)} ${c.path.slice(-50)}  ${(r.effects || []).join(' | ').slice(0, 200)}`);

  let GLOBAL = new Set(), START = Date.now();
  const tab = (name) => () => T.openTab(name);
  const rowClick = async (sel) => { await T.until(`a row ${sel}`, `!!document.querySelector(${JSON.stringify(sel)})`, 8000); await T.click(sel); await T.sleep(400); };
  const SETTINGS = [['team', 'Team'], ['part', 'Human intervention'], ['steps', 'Steps'], ['connections', 'Connections'], ['tasks', 'Tasks'], ['appearance', 'Appearance']];
  const search = async () => { await T.openTab('search'); await js(`SR.folded = {}; SR.gone.clear(); const i = document.querySelector('#search-panel input'); i.value = 'technician'; i.dispatchEvent(new Event('input', { bubbles: true }))`); await T.sleep(900); };
  const SCENES = [
    { name: 'chat', open: tab('chat') },
    { name: 'code', open: tab('code') },
    { name: 'search', open: search },
    { name: 'scm', open: tab('scm') },
    { name: 'team', open: tab('team') },
    { name: 'notes', open: tab('notes') },
    { name: 'rules', open: tab('rules') },
    { name: 'skills', open: tab('skills') },
    { name: 'file', open: async () => { await T.openTab('code'); await js(`openFile('app/reminders.js', null, { preview: false })`); await T.until('the file', `!!document.querySelector('.egroup.focus .monaco-editor')`, 10000); } },
    { name: 'diff', open: async () => { await T.openTab('scm'); await rowClick('#grp-changes .scm-file[data-path="app/reminders.js"]'); await T.until('the diff', `!!document.querySelector('.egroup.focus [data-action]')`, 10000); } },
    { name: 'session', open: async () => { await T.openTab('team'); await js(`showPeek('builder')`); await T.sleep(800); } },
    { name: 'note', open: async () => { await T.openTab('notes'); await rowClick('#grp-pad [data-pad]:not([data-pad="words"])'); } },
    { name: 'doc', open: async () => { await T.openTab('notes'); await js(`openDoc(TD.docs[0].slug)`); await T.sleep(600); } },
    { name: 'rules page', open: async () => { await T.openTab('rules'); await js(`openRules()`); await T.sleep(800); } },
    { name: 'skill page', open: async () => { await T.openTab('skills'); await rowClick('[data-group^="skills:"] [role=option], #side-scroll .skill-row'); } },
    { name: 'new task', open: async () => { await js(`openNewTask()`); await T.sleep(800); } },
    { name: 'tasks board', open: async () => { await js(`Board.toggle(true)`); await T.sleep(800); } },
    { name: 'results', open: async () => { await search(); await js(`openResults()`); await T.sleep(600); } },
    { name: 'panel', open: async () => { await js(`setLayout({ ...S.layout, panelOpen: true })`); await T.sleep(800); } },
    ...SETTINGS.map(([id, words]) => ({ name: `settings: ${words}`, open: async () => {
      await js(`await Settings.open(${JSON.stringify(id)})`);
      await T.until('settings', `!!document.querySelector('#view-settings .st-page') && document.querySelector('#side-settings [aria-selected=true]')?.textContent.trim().endsWith(${JSON.stringify(words)})`, 10000);
      await T.sleep(300);
    } })),
  ];

  // ---- the controls this sweep found doing nothing, each now acting or plainly off with its reason ----
  const tipOf = (sel) => js(`return document.querySelector(${JSON.stringify(sel)})?.dataset.tip ?? null`);
  const opacity = (sel) => js(`return getComputedStyle(document.querySelector(${JSON.stringify(sel)})).opacity`);

  step('w38 the mode box: Use for the level in use is off and says why; another level turns it on', async () => {
    await T.openTab('chat');
    await T.click('#mode-chip');
    const use = '#mode-box .ap-buttons button:last-child';
    await T.until('the mode box', `!document.querySelector('#mode').hidden && !!document.querySelector(${JSON.stringify(use)})`);
    assert.deepEqual(await js(`const b = document.querySelector(${JSON.stringify(use)}); return [b.disabled, b.dataset.variant, getComputedStyle(b).cursor]`), [true, 'filled', 'default'], 'off, in the filled button\'s off colours');
    assert.match(await tipOf(use), /is the mode now: pick another level to switch$/);
    await T.click('#mode-box .mode-level:nth-child(2)');
    await T.until('another level picked', `!document.querySelector(${JSON.stringify(use)}).disabled`);
    assert.deepEqual([await opacity(use), await tipOf(use)], ['1', ''], 'on, with no reason to give');
    await T.click('#mode-box [data-mode="cancel"]');
    await T.until('the mode box closed', `document.querySelector('#mode').hidden`);
  });

  step('w38 Checkout to…: picking the branch it is on closes the picker, as VS Code\'s does', async () => {
    await T.openTab('scm');
    await T.until('the repository row', `!!document.querySelector('#grp-repos .scm-branch')`, 10000);
    await T.click('#grp-repos .scm-branch');
    const current = 'dialog[open] [role=option][aria-selected=true]';
    await T.until('the picker', `!!document.querySelector(${JSON.stringify(current)})`, 10000);
    await T.click(current);
    await T.until('the picker closed', `!document.querySelector('dialog[open]')`);
  });

  step('w38 Collapse Folders is disabled and says why while no folder is open, as VS Code\'s, and on once one is, folding it', async () => {
    await T.openTab('code');
    await js(`[...document.querySelectorAll('#grp-files .ft-dir[aria-expanded="true"]')].reverse().forEach((r) => r.click())`);
    await T.until('every folder closed', `!document.querySelector('#grp-files .ft-dir[aria-expanded="true"]')`);
    assert.deepEqual([await js(`return document.querySelector('#files-collapse').disabled`), await opacity('#files-collapse'), await tipOf('#files-collapse')], [true, '0.38', 'No folder is open: nothing to collapse']);
    await T.click('#grp-files .ft-dir');
    await T.until('a folder open', `!!document.querySelector('#grp-files .ft-dir[aria-expanded="true"]')`, 8000);
    assert.deepEqual([await js(`return document.querySelector('#files-collapse').disabled`), await opacity('#files-collapse'), await tipOf('#files-collapse')], [false, '1', 'Collapse all folders']);
    await T.click('#files-collapse');
    await T.until('folded again', `!document.querySelector('#grp-files .ft-dir[aria-expanded="true"]')`);
  });

  step('w38 Split Right is off with the reason while the chat is its group\'s only tab, and on beside a file', async () => {
    await T.openTab('chat');
    await js(`setLayout(Layout.layoutOf(null))`);
    const split = '.egroup.focus .group-actions [data-action="split"]';
    await T.until('the chat alone', `Layout.group(S.layout, S.layout.focus)?.tabs.length === 1 && !!document.querySelector(${JSON.stringify(split)})`);
    assert.deepEqual([await js(`return document.querySelector(${JSON.stringify(split)}).disabled`), await tipOf(split)], [true, 'Split Right: Chat is the only tab here, so it stays']);
    await js(`openFile('app/reminders.js', null, { preview: false })`);
    await T.until('a file beside it, Split Right on', `document.querySelector(${JSON.stringify(split)})?.disabled === false`, 10000);
    assert.equal(await tipOf(split), 'Split Right (ctrl+\\)');
    await js(`closeTab('file:app/reminders.js')`);
  });

  step('w38 the stage card: with nothing waiting, Approve and Send back are off and say why', async () => {
    await T.openTab('chat');
    const buttons = `[...document.querySelectorAll('#items .plan-item button')].filter((b) => ['Approve', 'Send back'].includes(b.textContent.replace(b.querySelector('.icon')?.textContent || '', '')))`;
    await T.until('the stage card', `${buttons}.length === 2`, 10000);
    const got = await js(`return ${buttons}.map((b) => [b.disabled, b.dataset.tip])`);
    assert.deepEqual(got.map(([off]) => off), [true, true]);
    for (const [, tip] of got) assert.match(tip, /^(Nothing in this step waits for your approval|Type yes in the message box to agree the plan)$/);
  });

  step('w38 buttons made by hand take the M3 shape: round at rest, 8px corners while pressed', async () => {
    const shape = (sel) => js(`const b = document.querySelector(${JSON.stringify(sel)}); return [Math.min(parseFloat(getComputedStyle(b).borderTopLeftRadius), b.offsetHeight / 2), b.offsetHeight / 2]`);
    const press = async (sel, on) => { await js(`document.querySelector(${JSON.stringify(sel)}).dispatchEvent(new PointerEvent(${JSON.stringify(on ? 'pointerdown' : 'pointerup')}, { bubbles: true }))`); await T.sleep(900); };
    await T.openTab('code');
    await T.click('#mode-chip');
    await T.until('the mode box', `!document.querySelector('#mode').hidden`);
    for (const sel of ['#files-add', '#mode-box [data-mode="cancel"]']) {
      const [rest, half] = await shape(sel);
      assert.equal(rest, half, `${sel} is round at rest`);
      await press(sel, true);
      assert.equal((await shape(sel))[0], 8, `${sel} takes 8px corners while pressed`);
      await press(sel, false);
      assert.equal((await shape(sel))[0], half, `${sel} is round again`);
    }
    await T.click('#mode-box [data-mode="cancel"]');
  });

  step('w38 every button, chip, tab, row and menu item does something', async () => {
    wireMain();
    START = Date.now();
    await T.until('the task read', '!!S.st');
    await js(PAGE);
    LS = await js(`return JSON.stringify(Object.entries(localStorage))`);
    LAYOUT = await js(`return JSON.stringify(S.layout)`);
    for (const [cmd, args] of [['pad_add', { title: 'w38 note', text: 'A note to open' }], ['taskdoc_add', { title: 'w38 doc', text: '# w38 doc\n\nA doc to open\n' }], ['note_add', { body: 'A task note to open' }]]) await T.call(cmd, args);
    await js(`await refreshState(true); await refreshTaskDocs?.()`).catch(() => {});
    copyDir(fx.repo, snapRepo);
    copyDir(fx.g, snapGroup);
    copyDir(fx.hcDir, snapHc);
    GLOBAL = await idle(6000);
    const only = process.env.BUTTONS_SCENES?.split(',');
    for (const s of SCENES) if (!only || only.some((o) => s.name.startsWith(o))) await sweep(s);
    if (OUT) fs.writeFileSync(OUT, JSON.stringify(results, null, 1));
    const dead = results.filter((r) => ['dead', 'throws', 'disabled-looks-on', 'self-only', 'focus-only'].includes(r.result) && !ALLOWED.some(([scene, label]) => scene.test(r.scene) && r.label === label));
    console.log(`  [w38] ${results.length} controls, ${results.filter((r) => !['disabled', 'disabled-looks-on', 'gone', 'covered'].includes(r.result)).length} clicked, ${dead.length} dead`);
    assert.deepEqual(dead.map((r) => `${r.scene} | ${r.label || r.icon} | ${r.path} | ${r.result}`), [], 'controls that do nothing');
  });
};
