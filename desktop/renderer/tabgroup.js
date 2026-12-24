'use strict';

const HEAD = { strip: h('div', { class: 'doc-tabs', role: 'tablist', 'aria-label': 'Open tabs' }), slot: h('div', { class: 'contents' }), shown: '' };
$('#groups').before(h('div', { id: 'doc-head', class: 'tab-bar' }, HEAD.strip, HEAD.slot));
function wireStrip(strip) {
  const from = (t) => t.dataset.from;
  const inPill = (t) => !!t.closest('.tab-group');
  strip.addEventListener('click', (e) => {
    const t = e.target.closest('[data-key]') || e.target.closest('.tab-group')?.querySelector('.tab-half.focus, .tab-half');
    if (t) showTab(t.dataset.key, from(t));
  });
  strip.addEventListener('dblclick', (e) => {
    const t = e.target.closest('[data-key]');
    if (t?.dataset.tabKind === 'shell') renameShell(t.dataset.key.slice('shell:'.length));
    else if (t) setLayout(Layout.keepOpen(S.layout, from(t), t.dataset.key));
  });
  strip.addEventListener('auxclick', (e) => { const t = e.target.closest('[data-key]'); if (e.button === 1 && t && !inPill(t)) { e.preventDefault(); closeTab(t.dataset.key, from(t)); } });
  strip.addEventListener('keydown', (e) => {
    const t = e.target.dataset?.key && e.target;
    if (t && e.key === 'Delete' && inPill(t)) e.stopPropagation();
    else if (t && e.key === 'Enter') { e.preventDefault(); showTab(t.dataset.key, from(t)); }
  }, true);
  strip.addEventListener('contextmenu', (e) => { const t = e.target.closest('[data-key]'); if (t) { e.preventDefault(); tabMenu(from(t), t.dataset.key, e); } });
  strip.addEventListener('wheel', (e) => { if (!e.deltaX) strip.scrollLeft += e.deltaY; }, { passive: true });
  strip.addEventListener('dragstart', (e) => {
    const t = e.target.closest?.('[data-key]');
    if (!t) return;
    D.drag = { key: t.dataset.key, from: from(t), half: inPill(t) };
    const tab = Layout.group(S.layout, from(t))?.tabs.find((x) => x.key === t.dataset.key);
    if (e.dataTransfer) {
      e.dataTransfer.setData('text/plain', t.dataset.key);
      e.dataTransfer.setData(TAB_DATA, JSON.stringify({ win: S.info.id, from: from(t), tab }));
      e.dataTransfer.effectAllowed = 'copyMove';
    }
    document.body.classList.add('tab-dragging');
  });
  strip.addEventListener('dragend', (e) => {
    const x = e.screenX - window.screenX, y = e.screenY - window.screenY, out = x < 0 || y < 0 || x > window.outerWidth || y > window.outerHeight;
    if (D.drag?.key && !D.drag.half && e.dataTransfer?.dropEffect === 'none' && (e.screenX || e.screenY) && out) tearOut(D.drag.from, D.drag.key, { x: e.screenX, y: e.screenY });
  });
  strip.addEventListener('dragover', (e) => {
    if (!D.drag) return;
    e.preventDefault();
    clearDrop();
    const tabs = [...strip.querySelectorAll('[role=tab]')], at = tabs.findIndex((el) => { const r = el.getBoundingClientRect(); return e.clientX < r.left + r.width / 2; });
    const el = at < 0 ? tabs.at(-1) : tabs[at];
    el?.classList.add(at < 0 ? 'drop-after' : 'drop-before');
    D.drag.to = el && { el, after: at < 0 };
  });
  strip.addEventListener('drop', (e) => {
    if (!D.drag) return;
    e.preventDefault();
    const { key, from: was, shell, file, half, to, foreign } = D.drag, pill = strip.querySelector('.tab-group')?.getBoundingClientRect();
    const intoPill = pill && e.clientX >= pill.left && e.clientX <= pill.right;
    endDrag();
    const gid = to?.el.dataset.from || S.layout.focus, tabs = Layout.group(S.layout, gid).tabs;
    const at = to ? tabs.findIndex((t) => t.key === to.el.dataset.key) + (to.after ? 1 : 0) : Infinity, now = tabs.findIndex((t) => t.key === key);
    if (foreign) return takeTab(e.dataTransfer.getData(TAB_DATA), gid, at);
    if (shell) return shellToEditor(shell, gid, at);
    if (file) return openDropped(file, gid, at);
    if (half) return intoPill ? null : setLayout(Layout.ungroup(S.layout, was));
    if (intoPill) return null;
    return setLayout(Layout.move(S.layout, key, was, gid, was === gid && now >= 0 && now < at ? at - 1 : at, { quiet: true }));
  });
}
wireStrip(HEAD.strip);
document.addEventListener('dragenter', (e) => { if (!D.drag && e.dataTransfer?.types.includes(TAB_DATA)) D.drag = { foreign: true }; });
document.addEventListener('dragleave', (e) => { if (D.drag?.foreign && !e.relatedTarget) endDrag(); });
document.addEventListener('dragstart', (e) => {
  const r = e.target.closest?.('#grp-files .ft-file');
  if (!r) return;
  D.drag = { file: r.dataset.path };
  const name = r.dataset.path.split('/').pop(), ghost = withId(M3.editorTab({ label: name, picture: Files.picture(name), active: true }), null, { class: 'fixed -top-20 left-0 shadow-level-2' });
  document.body.append(ghost);
  e.dataTransfer?.setDragImage(ghost, 16, 14);
  setTimeout(() => ghost.remove());
});

const tabGroup = (pill) => h('div', { class: `tab-group${pill[0].on ? ' on' : ''}`, role: 'group', 'aria-label': `Side by side: ${pill.map((r) => r.name).join(', ')}` },
  pill.flatMap((r, i) => [i ? h('span', { class: 'tab-group-line', 'aria-hidden': 'true' }) : null,
    withId(tabOnStrip(r), null, { class: `tab-half${r.on && r.gid === S.layout.focus ? ' focus' : ''}` })]).filter(Boolean));

function paintDocHead(all) {
  const l = S.layout, pair = Layout.pairOf(l), split = l.groups.length > 1;
  const member = (r) => split && pair[r.gid] === r.t.key;
  const grouped = all.filter(member).length > 1;
  const inPill = (r) => grouped && member(r);
  const rows = all.map((r) => ({ ...r, on: !split ? r.on : inPill(r) ? !l.zoom : l.zoom === r.gid && r.on }));
  const was = HEAD.strip.querySelector('.on')?.getBoundingClientRect(), shown = JSON.stringify(rows.filter((r) => r.on).map((r) => r.t.key));
  keyed(HEAD.strip, [l.focus, rows.map((r) => [r.gid, r.t.key, areaOf(r.t), r.name, r.note, r.cls, r.on, r.dirty, !!r.t.temporary, !!r.t.pinned, r.badge?.textContent, inPill(r)])], () => {
    const pill = rows.filter(inPill);
    return rows.flatMap((r) => (!inPill(r) ? [tabOnStrip(r)] : r === pill[0] ? [tabGroup(pill)] : []));
  });
  if (HEAD.shown !== shown) {
    HEAD.shown = shown;
    showSelectedTab();
    M3.motion.highlight(was, HEAD.strip.querySelector('.on'));
  }
  const acts = G.get(l.focus)?.actions;
  if (acts && HEAD.slot.firstChild !== acts) HEAD.slot.replaceChildren(acts);
}
function showSelectedTab() {
  const s = HEAD.strip, on = s.querySelector('.on');
  if (!on) return;
  const r = on.getBoundingClientRect(), box = s.getBoundingClientRect(), before = r.left - box.left - 24, after = r.right - box.right + 24;
  s.scrollLeft += before < 0 ? before : Math.max(0, after);
}
new ResizeObserver(showSelectedTab).observe(HEAD.strip);
