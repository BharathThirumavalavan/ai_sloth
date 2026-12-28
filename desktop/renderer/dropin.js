'use strict';

const DropIn = (() => {
  const NO_FILE = 'It is not a file on this computer: save it first, then drop it.';
  const hasFiles = (e) => !D.drag && [...(e.dataTransfer?.types || [])].includes('Files');
  const filesPane = () => $('#grp-files').closest('.group');
  let lit = null;

  function placeOf(e) {
    const at = e.target instanceof Element ? e.target : document.body;
    if (filesPane().contains(at)) return folderUnder(at);
    const g = [...G.values()].find((x) => x.el.contains(at));
    if (at.closest('#page-chat') || (!g && chatShown())) return { kind: 'attach' };
    return { kind: 'open', g: g || G.get(S.layout.focus), zone: g?.body.contains(at) ? dropZone(g, e) : 'centre' };
  }
  function folderUnder(at) {
    const row = at.closest('.ft-row'), path = !row ? '' : row.classList.contains('ft-dir') ? row.dataset.path : folderOf(row.dataset.path).replace(/\/$/, '');
    return { kind: 'copy', into: path, mark: path ? [...document.querySelectorAll('#grp-files .ft-dir')].find((r) => r.dataset.path === path) : $('#grp-files') };
  }

  function clear() {
    $('#drop').hidden = true;
    lit?.removeAttribute('data-drop');
    lit = null;
    clearDrop();
  }
  function coverChat() {
    const chat = $('#page-chat').getBoundingClientRect();
    const bottom = $('#composer').getClientRects().length ? $('#composer').getBoundingClientRect().top : chat.bottom - 16;
    $('#drop').style.inset = `${chat.top + 16}px ${innerWidth - chat.right + 16}px ${innerHeight - bottom}px ${chat.left + 16}px`;
    $('#drop').hidden = false;
  }
  function show({ kind, g, zone, mark }) {
    if (kind !== 'attach') $('#drop').hidden = true;
    if (mark !== lit) { lit?.removeAttribute('data-drop'); lit = mark || null; lit?.setAttribute('data-drop', ''); }
    if (kind !== 'open' || !g.overlay) clearDrop();
    if (kind === 'attach') coverChat();
    if (kind === 'open') { g.overlay ||= g.body.appendChild(h('div', { class: 'drop-overlay' })); g.overlay.dataset.zone = zone; }
  }

  async function openFiles(files, { g, zone }) {
    let at = { group: g.id, zone };
    for (const file of files) {
      const r = await api.dropped.open(file) || { error: NO_FILE };
      if (r.error) { status(`Not opened: ${r.error}`, 'bad'); continue; }
      const tab = r.inside ? fileTab(r.inside) : { kind: 'doc', key: `doc:${r.path}`, href: r.path };
      if (!isDirty(tab.key)) drop(tab.key);
      openDropped(tab, at);
      at = { group: S.layout.focus, zone: 'centre' };
    }
  }

  const mayReplace = (name) => askYes({ icon: 'content_copy', hook: 'copy-in', headline: `Replace ${name}?`, body: 'A file with this name is already there. The old one is kept in the backups.', yes: 'Replace' });
  async function copyFiles(files, into) {
    let copied = 0;
    for (const file of files) {
      let r = await api.dropped.copy(file, into, false) || { error: NO_FILE };
      if (r.taken) { if (!await mayReplace(file.name)) continue; r = await api.dropped.copy(file, into, true); }
      if (r.error) status(`Not copied: ${r.error}`, 'bad'); else copied += 1;
    }
    if (!copied) return;
    S.filesTree.refresh();
    status(`Copied ${copied === 1 ? files.length === 1 ? files[0].name : '1 file' : `${copied} files`} to ${into || 'the task\'s folder'}.`, 'ok');
  }

  function take(e) {
    const place = placeOf(e), files = [...e.dataTransfer.files];
    clear();
    if (place.kind === 'attach') return addFiles(files);
    return place.kind === 'copy' ? copyFiles(files, place.into) : openFiles(files, place);
  }

  // Heard before the page under the pointer: the code editor would write the file's path into the text.
  for (const [type, act] of [['dragenter', null], ['dragover', (e) => show(placeOf(e))], ['drop', take]]) {
    addEventListener(type, (e) => { if (hasFiles(e)) { e.preventDefault(); e.stopPropagation(); act?.(e); } }, true);
  }
  addEventListener('dragleave', (e) => { if (hasFiles(e) && !e.relatedTarget) clear(); }, true);
})();
