'use strict';

const copyUrl = (path) => `sloth://app/copy/${encodeURIComponent(S.info.issue)}?path=${encodeURIComponent(path)}`;
const docFile = (slug) => { const d = tdDoc(slug); return d?.path && `${S.info.folder}/${d.path}`; };
const changeFile = (d) => (d.letter !== 'D' && taskPath(d.repo, d.path)) || null;
const DRAG_ROWS = [
  ['#grp-chats [data-chat]', (d) => ({ open: (how) => openClicked(sessionTab(d.chat), how) })],
  ['#grp-files .ft-file', (d) => ({ open: (how) => openFile(d.path, null, null, how), copy: d.path })],
  ['.sr-file, .sr-hit', (d) => ({ open: (how) => openFile(d.path, Number(d.line) || null, null, how), copy: d.path })],
  ['.scm-file', (d) => ({ open: (how) => showDiff({ repo: d.repo, path: d.path, letter: d.letter, stage: d.stage || null, from: d.from || null }, how), copy: changeFile(d) })],
  [':is(#grp-comments, #grp-notes-comments) [data-id]', (d) => ({ open: (how) => openRef(`comment:${d.id}`, how) })],
  ['.group[data-group^="taskdocs"] [data-id]:not([data-id^="dir:"])', (d) => ({ open: (how) => openDoc(d.id, false, how), copy: docFile(d.id) })],
  ['#grp-notes-words [data-id]', () => ({ open: (how) => openClicked(DICTIONARY, how) })],
  ['#grp-notes-decisions [data-id]:not([data-id^="by:"])', (d) => ({ open: (how) => openNoteItem('decisions', d.id, how) })],
  ['#grp-notepads [data-id]', (d) => ({ open: (how) => (d.id === 'lint' ? openClicked({ kind: 'rules', key: 'rules' }, how) : showPad(d.id, how)) })],
  ['.group:is([data-group^="skills:"], [data-group="bundled"]) [data-id]:not([data-id^="source:"])', (d) => ({ open: (how) => openSkill(d.id, false, how) })],
  ['#side-settings [data-id]', (d) => ({ open: async (how) => { await Settings.open(d.id); openClicked({ kind: 'settings', key: 'settings' }, how); } })],
  ['#grp-editors [data-key]', (d) => ({ key: d.key, from: d.group })],
];

function dragOf(target) {
  for (const [rows, says] of DRAG_ROWS) {
    const row = target.closest?.(rows);
    if (row) return { row, ...says(row.dataset) };
  }
  return null;
}

function rowItems(target) {
  const { open, copy } = dragOf(target) || {};
  return [open && { value: 'side', label: 'Open to the side', icon: 'vertical_split', onClick: () => open({ drop: { group: S.layout.focus, zone: 'right' } }) },
    copy && { value: 'save-copy', label: 'Save a copy…', icon: 'download', onClick: () => h('a', { href: copyUrl(copy), download: base(copy) }).click() }].filter(Boolean);
}
M3.contextMenu(document, '.sr-file, .sr-hit, #grp-notes-comments [data-id], #grp-notes-words [data-id], #side-settings [data-id]', rowItems);

function dragPicture(row, copy) {
  const label = copy ? base(copy) : (row.querySelector('.truncate') || row).textContent.trim();
  const ghost = withId(M3.editorTab({ label, ...(copy ? { picture: Files.picture(label) } : { icon: 'tab' }), active: true }), null, { class: 'fixed -top-20 left-0 shadow-level-2' });
  document.body.append(ghost);
  setTimeout(() => ghost.remove());
  return ghost;
}

document.addEventListener('pointerdown', (e) => {
  const drag = dragOf(e.target);
  if (drag) drag.row.draggable = !e.target.closest('input, textarea');
}, true);
document.addEventListener('dragstart', (e) => {
  const drag = dragOf(e.target);
  if (!drag) return;
  const { row, ...what } = drag;
  D.drag = what;
  document.body.classList.add('tab-dragging');
  if (!e.dataTransfer) return;
  e.dataTransfer.effectAllowed = 'copyMove';
  e.dataTransfer.setData('application/x-sloth-row', '1');
  // The system fetches this address only when the drop is outside the window, so a file there is always a copy.
  if (what.copy) e.dataTransfer.setData('DownloadURL', `application/octet-stream:${base(what.copy)}:${copyUrl(what.copy)}`);
  e.dataTransfer.setDragImage(dragPicture(row, what.copy), 16, 14);
});
// A row redrawn during its drag never says that the drag ended; the pointer moves again only after it.
document.addEventListener('pointermove', () => { if (D.drag) endDrag(); });
