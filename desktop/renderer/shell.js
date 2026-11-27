'use strict';
// The window's shell around the editor groups, as VS Code lays it out: small menus, the status bar's items, the panel
// under the groups, the title bar's command center (the task switcher) and the Manage gear. Other parts put their
// things in through Menu, Status and Panel. Loaded after app.js, whose names it uses; docs.js draws the groups.

// The shell's own drawings, in the look of the window's others (files.js icon): 16px, a thin round stroke.
const SHELL_ICONS = {
  chat: 'M2.5 3h11v8H7.5l-3 2.5V11h-2z',
  settings: 'M2 4.5h7M12 4.5h2M9 4.5a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0M2 11.5h2M7 11.5h7M4 11.5a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0',
  'split-right': 'M3 2.5h10a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1zM8 2.5v11',
  'split-down': 'M3 2.5h10a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1zM2 8h12',
  more: 'M3.5 8h.01M8 8h.01M12.5 8h.01',
};
function shellIcon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  for (const [k, v] of Object.entries({ viewBox: '0 0 16 16', width: 16, height: 16, 'aria-hidden': 'true', fill: 'none', stroke: 'currentColor',
    'stroke-width': name === 'more' ? 2 : 1.3, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })) svg.setAttribute(k, v);
  path.setAttribute('d', SHELL_ICONS[name]);
  svg.append(path);
  return svg;
}
// Up and Down move through a list's rows, as in any menu.
function arrowKeys(e, box, rows) {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  const all = [...box.querySelectorAll(rows)].filter((b) => !b.disabled), at = all.indexOf(document.activeElement);
  e.preventDefault();
  e.stopPropagation();
  all[(at + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus();
}

// ---- a small menu: a tab's right-click menu, a group's list of tabs, the gear's ---------------------------------
// One at a time. items: { id, label, key (its shortcut, shown), icon, on (the current one), disabled, run } or 'sep'.
// at: { x, y } the corner it opens from; up: it opens above that point. anchor: the button that opened it (a press on
// it is the button's own to answer, so it can shut the menu). closed(): told when it goes.
const Menu = (() => {
  let box = null, onClosed = null, opener = null, before = null;
  function close() {
    if (!box) return;
    const held = box.contains(document.activeElement);
    box.remove();
    if (held && before?.isConnected) before.focus();  // the keys go back to where they were (an editor), not to nothing
    box = opener = before = null;
    const told = onClosed;
    onClosed = null;
    told?.();
  }
  function open(items, at, { up = false, label = 'Menu', anchor = null, closed = null } = {}) {
    close();
    opener = anchor;
    before = document.activeElement;
    box = h('div', { class: 'menu', role: 'menu', 'aria-label': label }, items.map((it) => (it === 'sep' ? h('div', { class: 'menu-sep', role: 'separator' })
      : h('button', { type: 'button', class: `menu-item${it.on ? ' on' : ''}`, role: 'menuitem', 'data-cmd': it.id, disabled: !!it.disabled, onclick: () => { close(); it.run(); } },
        it.icon, h('span', { class: 'menu-name', text: it.label }), it.key && h('span', { class: 'menu-key', text: it.key })))));
    box.addEventListener('keydown', (e) => arrowKeys(e, box, '.menu-item'));
    document.body.append(box);
    const r = box.getBoundingClientRect();
    box.style.left = `${Math.max(4, Math.min(at.x, innerWidth - r.width - 4))}px`;
    box.style.top = `${Math.max(4, Math.min(up ? at.y - r.height : at.y, innerHeight - r.height - 4))}px`;
    onClosed = closed;
    box.querySelector('.menu-item:not(:disabled)')?.focus();
  }
  document.addEventListener('mousedown', (e) => { if (box && !box.contains(e.target) && !opener?.contains(e.target)) close(); }, true);
  return { open, close, isOpen: () => !!box };
})();

// ---- the status bar: the task's state on the left, the shown tab's facts on the right, the bell last -------------
// set(id, item) makes or changes one item; only the fields given change. item: { side: 'left' | 'right', order (low
// first; the mode chip is 0, the bell 100), text, count (drawn after the text and never cut: the text is cut instead),
// icon (a files.js icon name or an element), title, ariaLabel, onClick (the item is then a button), compact (attached
// to the item before it), cls }. Its element is #sb-<id>.
const Status = (() => {
  const items = new Map();
  function set(id, item) {
    const it = { side: 'left', order: 50, ...items.get(id), ...item };
    items.set(id, it);
    const tag = it.onClick ? 'button' : 'span';
    let el = document.getElementById(`sb-${id}`);
    if (!el || el.localName !== tag) {
      const fresh = h(tag, { id: `sb-${id}`, type: it.onClick ? 'button' : null, onclick: (e) => items.get(id)?.onClick?.(e) });
      if (el) el.replaceWith(fresh);
      el = fresh;
    }
    el.className = ['sb-item', it.compact && 'compact', it.cls].filter(Boolean).join(' ');
    el.style.order = String(it.order);
    el.title = it.title || '';
    if (it.ariaLabel) el.setAttribute('aria-label', it.ariaLabel); else el.removeAttribute('aria-label');
    el.replaceChildren(...[typeof it.icon === 'string' ? Files.icon(it.icon) : it.icon, it.text ? h('span', { class: 'sb-text', text: it.text }) : null,
      it.count ? h('span', { class: 'sb-count', text: it.count }) : null].filter(Boolean));
    const side = $(it.side === 'right' ? '#sb-right' : '#sb-left');
    if (el.parentElement !== side) side.append(el);
    return el;
  }
  const remove = (id) => { items.delete(id); document.getElementById(`sb-${id}`)?.remove(); };
  return { set, remove, get: (id) => items.get(id) || null, el: (id) => document.getElementById(`sb-${id}`) };
})();

// ---- the panel under the editor groups (ctrl+j): terminals, problems ---------------------------------------------
// register(tab) adds or changes a tab: { id (letters, digits, : . - only: the layout keeps the one shown), title,
// order, mount(el) called once with the tab's own box the first time it shows, toolbar(el) called each time it shows
// with the panel's emptied tools slot, shown(el) called each time it shows }. show(id) opens the panel on that tab.
const Panel = (() => {
  const tabs = new Map();
  let painted = null;
  const sorted = () => [...tabs.values()].sort((a, b) => a.order - b.order);
  const shownTab = () => tabs.get(S.layout.panelTab) || sorted()[0] || null;
  function paint() {
    if (!S.layout) return;
    const l = S.layout, list = sorted(), shown = shownTab();
    $('#panel').hidden = $('#panel-sash').hidden = !l.panelOpen;
    $('#panel-toggle').setAttribute('aria-pressed', String(l.panelOpen));
    document.documentElement.style.setProperty('--panel-h', `${l.panelHeight}px`);
    keyed($('#panel-tabs'), [list.map((t) => [t.id, t.title]), shown?.id], () => list.map((t) => h('button', { type: 'button', class: `panel-tab${t === shown ? ' on' : ''}`, role: 'tab',
      'aria-selected': String(t === shown), 'data-panel': t.id, text: t.title })));
    if (!l.panelOpen) { painted = null; return; }
    if (shown && !shown.el) {
      shown.el = h('div', { class: 'panel-view', 'data-panel': shown.id });
      $('#panel-body').append(shown.el);
      shown.mount?.(shown.el);
    }
    for (const t of list) if (t.el) t.el.hidden = t !== shown;
    if (painted === (shown?.id ?? '')) return;
    painted = shown?.id ?? '';
    $('#panel-tools').replaceChildren();
    shown?.toolbar?.($('#panel-tools'));
    shown?.shown?.(shown.el);
  }
  function register(tab) {
    tabs.set(tab.id, { order: 50, ...tabs.get(tab.id), ...tab });
    if (painted === tab.id) painted = null;  // its tools are drawn again
    paint();
  }
  function unregister(id) {
    tabs.get(id)?.el?.remove();
    tabs.delete(id);
    paint();
  }
  const toggle = (open = !S.layout.panelOpen) => setLayout({ ...S.layout, panelOpen: open });
  const show = (id) => { if (tabs.has(id)) setLayout({ ...S.layout, panelOpen: true, panelTab: id }); };
  const height = (px) => {  // while its sash is dragged; setLayout keeps it at the drag's end
    S.layout.panelHeight = Layout.panelHeight(px);
    document.documentElement.style.setProperty('--panel-h', `${S.layout.panelHeight}px`);
  };
  return { register, unregister, show, toggle, paint, height, has: (id) => tabs.has(id), shown: () => (S.layout.panelOpen ? shownTab()?.id ?? null : null) };
})();

// ---- the command center: the task this window is on, and a click away the other tasks of this app ---------------
function paintCommandCenter() {
  const st = S.st;
  if (!st) return;
  const cwd = st.cwd || '', key = issueKey() || st.name;
  $('#folder').textContent = cwd.split('/').filter(Boolean).pop() || '';
  $('#issue-key').textContent = key;
  $('#task').textContent = st.task || '';
  const dots = document.querySelectorAll('#command-center .cc-dot');
  dots[0].hidden = !$('#folder').textContent;
  dots[1].hidden = !st.task;
  $('#command-center').title = [`Task ${st.name}${st.task ? `: ${st.task}` : ''}`, `Works in ${cwd || 'an unknown folder'}`, 'Click to switch task'].join('\n');
}
function toggleTaskQuick(show = $('#task-quick').hidden) {
  $('#task-quick').hidden = !show;
  $('#command-center').setAttribute('aria-expanded', String(show));
  if (!show) return;
  const aim = () => { if (!$('#task-quick').hidden) ($('#task-quick .row.current') || $('#task-quick .row')).focus(); };
  aim();
  refreshTasks().then(aim);  // the list as it is now: the task this window is on has the keys
}

// The gear at the activity strip's foot, as VS Code's Manage: a menu, not a page.
function openManage() {
  const gear = $('#settings-open'), r = gear.getBoundingClientRect();
  if (gear.getAttribute('aria-expanded') === 'true') return Menu.close();
  gear.setAttribute('aria-expanded', 'true');
  return Menu.open([{ id: 'settings', label: 'Settings', key: 'Ctrl+,', run: () => Settings.open() }, { id: 'help', label: 'Help', key: '?', run: () => toggleHelp(true) }],
    { x: r.right + 4, y: r.bottom, up: true }, { label: 'Manage', anchor: gear, closed: () => gear.setAttribute('aria-expanded', 'false') });
}

function wireShell() {
  $('#command-center').addEventListener('click', () => toggleTaskQuick());
  $('#task-quick').addEventListener('click', (e) => { if (e.target.closest('.row')) toggleTaskQuick(false); });
  $('#task-quick').addEventListener('keydown', (e) => arrowKeys(e, $('#task-quick'), '.row'));
  document.addEventListener('mousedown', (e) => { if (!$('#task-quick').hidden && !e.target.closest('#task-quick, #command-center')) toggleTaskQuick(false); });
  $('#settings-open').addEventListener('click', openManage);
  $('#side-toggle').addEventListener('click', () => toggleSide());
  $('#panel-toggle').addEventListener('click', () => Panel.toggle());
  $('#panel-close').addEventListener('click', () => Panel.toggle(false));
  $('#panel-tabs').addEventListener('click', (e) => { const t = e.target.closest('[data-panel]'); if (t) Panel.show(t.dataset.panel); });
  $('#panel-sash').addEventListener('mousedown', (e) => { const foot = e.clientY + S.layout.panelHeight; drag(e, (x, y) => Panel.height(foot - y), true); });
  $('#panel-sash').addEventListener('dblclick', () => setLayout({ ...S.layout, panelHeight: Layout.PANEL.start }));
}
