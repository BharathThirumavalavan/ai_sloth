'use strict';

const newIn = (at, folder = false) => S.filesTree.create(at, folder, async (path) => {
  const r = await api.call('files_new', { path, folder });
  if (r.error) return r;
  S.filesTree.refresh();
  if (!folder) {
    const key = `file:${r.path}`;
    drop(key);
    D.open.set(key, { r, editable: true, hash: r.hash });
    D.reveal = { key, line: 1 };
    setLayout(Layout.open(S.layout, { kind: 'file', key, path: r.path }, { group: S.layout.focus }));
  }
  return r;
});
const focusedFolder = () => { const r = $('#grp-files .ft-row:focus') || $('#grp-files .ft-row.current'); return !r ? '' : r.classList.contains('ft-dir') ? r.dataset.path : folderOf(r.dataset.path).replace(/\/$/, ''); };

const filesUnder = (path) => S.layout.groups.flatMap((g) => g.tabs.filter((t) => t.key === `file:${path}` || t.key.startsWith(`file:${path}/`)).map((t) => [g.id, t.key]));
const unsaved = (path) => filesUnder(path).some(([, key]) => isDirty(key)) && `${path} has edits that are not saved. Save or close it first.`;
function closeUnder(path) {
  const shut = filesUnder(path);
  if (shut.length) setLayout(shut.reduce((l, [gid, key]) => Layout.close(l, gid, key), S.layout));
}
const cancelButton = (dialog) => M3.button({ label: 'Cancel', variant: 'text', onClick: () => dialog().closeDialog() });

async function moveFile(path, to) {
  await Promise.all(filesUnder(path).map(([, key]) => D.open.get(key)?.saving));
  const r = await api.call('files_move', { path, to });
  if (r.error) return r;
  for (const key of new Set(filesUnder(path).map(([, k]) => k))) {
    const rt = D.open.get(key), next = `${r.path}${key.slice(5 + path.length)}`;
    D.open.delete(key);
    if (rt) D.open.set(`file:${next}`, Object.assign(rt, { key: `file:${next}` }, rt.r && { r: { ...rt.r, path: next } }));
  }
  setLayout(Layout.renamed(S.layout, path, r.path));
  S.filesTree.refresh();
  return r;
}
const renameFile = (path) => S.filesTree.rename(path, (to) => moveFile(path, to));
const dropFile = async (path, folder) => { const r = await moveFile(path, `${folder}/${base(path)}`); if (r.error) status(`Not moved: ${r.error}`, 'bad'); };

const HEADLINE_NAME_MAX = 40;
function confirmDelete(name, body, run, kind = 'file') {
  const long = name.length > HEADLINE_NAME_MAX;
  const d = M3.dialog({ icon: 'delete', headline: `Delete ${long ? `this ${kind}` : name}?`, body: long ? `"${name}"\n\n${body}` : body, onClose: () => d.remove(),
    actions: [cancelButton(() => d), M3.button({ label: 'Delete', onClick: () => { d.closeDialog(); return run(); } })] });
  d.openDialog();
}
function deleteFile(path, folder) {
  const busy = unsaved(path);
  if (busy) return status(`Not deleted: ${busy}`, 'bad');
  return confirmDelete(base(path), `${folder ? 'The folder and all it holds go' : 'It goes'} to ai_sloth's backups folder, out of the task's folder; nothing is erased.`, async () => {
    const r = await api.call('files_delete', { path });
    if (r.error) return status(`Not deleted: ${r.error}`, 'bad');
    closeUnder(path);
    S.filesTree.refresh();
    return status(`Deleted ${path}. Kept in ${r.kept}.`, 'ok');
  });
}
const rowMenu = (e, row, label, items) => { e.preventDefault(); M3.menu({ label, items: pickedIds(row).length > 1 ? items : [...rowItems(row), ...items] }).open(row, M3.atPointer(e)); };
const pickedIds = (row) => { const all = row.closest('[aria-multiselectable]')?.picked() || []; return all.includes(row.dataset.id) ? all : [row.dataset.id]; };
const manyItems = (ids, { noun, link, copy = link, remove }) => [
  { value: 'open', label: `Open ${ids.length} in one tab`, icon: 'stacks', onClick: () => openStack(ids.map(link)) },
  { value: 'copy', label: `Copy ${ids.length} links`, icon: 'content_copy', onClick: () => api.copy(ids.map(copy).join('\n')) },
  remove && 'divider', remove && { value: 'delete', label: `Delete ${ids.length} ${noun}`, icon: 'delete', onClick: () => remove(ids) }].filter(Boolean);

const openFiles = (paths) => openStack(paths.map((p) => `file:${p}`));
function fileMenu(path, folder, row, e) {
  const many = S.filesTree.picked();
  if (many.length > 1 && many.includes(path)) { M3.menu({ label: `Actions on ${many.length} files`, items: manyItems(many, { link: (p) => `file:${p}`, copy: (p) => p }) }).open(row, M3.atPointer(e)); return; }
  const copy = (text) => api.copy(text), at = folder ? path : folderOf(path).replace(/\/$/, '');
  M3.menu({ label: path ? `Actions on ${path}` : 'Actions on the task folder', items: [
    { label: 'New File', icon: 'note_add', onClick: () => setTimeout(() => newIn(at)) },
    { label: 'New Folder', icon: 'create_new_folder', onClick: () => setTimeout(() => newIn(at, true)) },
    'divider',
    { label: 'Copy Path', icon: 'content_copy', onClick: () => copy(path ? `${S.st?.cwd || ''}/${path}` : S.st?.cwd || '') },
    ...(path ? [
      { label: 'Copy Relative Path', icon: 'link', onClick: () => copy(path) },
      'divider',
      { label: 'Rename', icon: 'edit', onClick: () => setTimeout(() => renameFile(path)) },
      { label: 'Delete', icon: 'delete', onClick: () => deleteFile(path, folder) },
    ] : []),
    ...(path && !folder ? ['divider', ...FileHistory.items(path), 'divider', ...rowItems(row)] : []),
  ] }).open(row, M3.atPointer(e));
}
