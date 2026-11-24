'use strict';
// The notepad: its list in the side bar, its page, and the box to write or change a note. Loaded after app.js, whose names it uses.

function paintPad() {
  const pad = S.st.pad, words = S.st.words || [];
  foldSum('pad', pad.length ? plural(pad.length, 'note') : '', true);
  keyed($('#grp-pad'), [pad.map((e) => [e.id, e.title]), words.length], () => (pad.length ? [...pad].reverse().map((e) => h('button', { class: 'row pad-row', 'data-pad': e.id, title: e.title },
    h('span', { class: 'grow', text: e.title })))
    : []).concat(words.length ? h('button', { class: 'row pad-row', 'data-pad': 'words', title: `What each of the team's own words means in this task · ${plural(words.length, 'word')}` },
    h('span', { class: 'grow', text: 'Words used in this task' })) : []), true);
  paintPadView();
}

// The notepad page shows one entry: its heading at the top, its content below. Which one: the entry picked in the
// side bar (lit there), else the newest; the task's word list is one more entry.
function padShown() {
  const pad = S.st?.pad || [], words = S.st?.words || [];
  if (S.padId === 'words' && words.length) return { id: 'words' };
  return pad.find((e) => e.id === S.padId) || pad.at(-1) || (words.length ? { id: 'words' } : null);
}

function paintPadView() {
  const words = S.st?.words || [], cell = (t) => String(t).replaceAll('|', '/'), e = padShown(), writing = !$('#pad-box').hidden;
  S.padId = e ? e.id : null;
  $('#pad-title').textContent = !e ? 'Notepad' : e.id === 'words' ? 'Words used in this task' : e.title;
  $('#pad-title').hidden = writing;  // writing: the title is typed in the header itself, in the title's place (one header, as in the Files editor)
  $('#pad-new-title').hidden = !writing;
  // the delete question takes the details' place, so nothing at the right of the header moves while it asks
  const asking = !!e && S.padAsk === e.id;
  $('#pad-sub').classList.toggle('asking', asking);
  $('#pad-sub').textContent = writing ? 'editing' : !e ? '' : e.id === 'words' ? plural(words.length, 'word') : asking ? 'Delete this note?'
    : `${e.by} · ${hm(e.at)}${e.source ? ' · pinned from the chat' : ''}${e.edited ? ` · changed ${hm(e.edited)}` : ''}`;
  const padFresh = keyed($('#pad-body'), [e, S.padAsk, e?.id === 'words' ? words : null], () => (!e
    ? h('div', { class: 'empty', text: 'Nothing here yet. Add a note with +, or pin one from the chat.' })
    : e.id === 'words' ? h('div', { class: 'pad-entry open', 'data-entry': 'words' },
      h('div', { class: 'pad-text md' }, md(`| Word | What it means in this task |\n|---|---|\n${words.map((w) => `| ${cell(w.term)} | ${cell(w.meaning)} |`).join('\n')}`)))
      : h('div', { class: 'pad-entry open', 'data-entry': e.id },
        h('div', { class: 'pad-text md' }, md(e.text), e.files?.length ? thumbs(e.files) : null))));
  // what can be done with the note sits on its top line, always in view: copy, delete (asks first), then Edit at the
  // right end, the very place and look of a file's Edit (files.js view); the delete question takes copy and delete's place
  keyed($('#pad-actions'), [e?.id, S.padAsk, writing], () => (!e || e.id === 'words' || writing ? []
    : [...(asking ? confirmBtns('Yes, delete this note', { 'data-remove': e.id }, { 'data-keep': e.id })
      : [iconBtn('copy', { 'data-copy': e.id }, 'Copy this note'), iconBtn('trash', { 'data-ask': e.id }, 'Delete this note')]),
    h('button', { type: 'button', class: 'fv-act fv-edit-btn', 'data-edit': e.id, title: 'Edit this note' }, Files.icon('edit'), 'Edit')]));
  if (padFresh) S.finds?.pad.run();  // the text on the page changed: find again in what shows now
  if (S.view === 'pad') paintSuggest();  // the entry's waiting suggestions: their marks, and Share with team in the header
  for (const r of document.querySelectorAll('#grp-pad .pad-row')) r.classList.toggle('current', S.view === 'pad' && r.dataset.pad === S.padId);
}

function showPad(id) {
  if (id) S.padId = id;
  go('pad');
  $('#pad-body').scrollTop = 0;
}

async function onPadClick(e) {
  const d = e.target.closest('button')?.dataset || {};
  if (d.edit) return togglePadNew(true, S.st.pad.find((x) => x.id === d.edit));
  if (d.copy) { api.copy(S.st.pad.find((x) => x.id === d.copy)?.text || ''); return status('✓ Copied.', 'ok'); }
  if (d.remove) { const r = await api.call('pad_remove', { id: d.remove }); say(r); }
  if (d.ask || d.keep || d.remove) { S.padAsk = d.ask || null; paintPadView(); if (d.remove) await refreshState(true); }
  return null;
}

// "pin" on a note in the chat: the note as it is goes on the notepad; pinned already: open it there.
async function pinNote(at) {
  const row = S.rows.find((r) => r.it.type === 'note' && r.it.at === at), kept = S.st.pad.find((e) => e.source?.note === at);
  if (kept) return showPad(kept.id);
  if (!row) return null;
  const r = await api.call('pad_add', { title: row.it.title, text: row.it.body.replace(/\[([^\]]+)\]\(term:\d+\)/g, '$1'), source: { note: at } });
  say(r);
  return r.ok && refreshState(true);
}

// "+" on the notepad: its page opens with a place to write or paste anything (text, markdown, pictures, files).
function togglePadNew(show, entry = null) {  // entry: change that one instead of writing a new one
  if (show && S.view !== 'pad') go('pad');
  $('#pad-box').hidden = !show;
  $('#pad-body').hidden = show;  // writing fills the page, as the Files editor does
  S.padEdit = show && entry ? entry.id : null;
  paintPadView();
  if (!show) return;
  $('#pad-new-title').value = entry ? entry.title : '';
  $('#pad-new-text').value = entry ? entry.text : '';
  $('#pad-error').textContent = '';
  S.padFiles = [];
  paintPadFiles();
  $('#pad-new-text').focus();
}

function paintPadFiles() {
  $('#pad-files').replaceChildren(...S.padFiles.map((f) => h('div', { class: 'chip' },
    f.kind === 'image' ? h('img', { src: f.url, alt: '' }) : h('span', { class: 'icon', text: '▤' }),
    h('span', {}, h('div', { class: 'chip-name', title: f.name, text: f.name }), h('div', { class: 'chip-kind', text: f.kind })),
    h('button', { type: 'button', class: 'remove', 'aria-label': `Remove ${f.name}`, title: `Remove ${f.name}`,
      onclick: () => { S.padFiles = S.padFiles.filter((x) => x !== f); api.removeAttachment(f.path); paintPadFiles(); } }, Files.icon('close')))));
}

// Pictures and files pasted or dropped into the notepad page are kept with the note; pasted text goes in as text.
async function padTakeFiles(files) {
  for (const f of files) {
    const saved = await saveFile(f);
    if (saved?.error) $('#pad-error').textContent = saved.error;
    else S.padFiles.push(saved);
  }
  paintPadFiles();
}

async function savePad(e) {
  e.preventDefault();
  const r = S.padEdit ? await api.call('pad_edit', { id: S.padEdit, title: $('#pad-new-title').value, text: $('#pad-new-text').value })
    : await api.call('pad_add', { title: $('#pad-new-title').value, text: $('#pad-new-text').value,
      files: S.padFiles.map(({ path: p, name, kind }) => ({ path: p, name, kind })) });
  if (!r.ok) { $('#pad-error').textContent = r.error || r.status; return; }
  S.padFiles = [];
  togglePadNew(false);
  status(`✓ ${r.status}`, 'ok');
  S.padId = r.id;
  await refreshState(true);
}

function wirePad() {
  $('#pad-add').addEventListener('click', () => togglePadNew(true));
  $('#grp-pad').addEventListener('click', (e) => { const r = e.target.closest('[data-pad]'); if (r) showPad(r.dataset.pad); });
  $('#pad-body').addEventListener('click', onPadClick);
  $('#pad-actions').addEventListener('click', onPadClick);
  $('#pad-box').addEventListener('submit', savePad);
  $('#pad-cancel').addEventListener('click', () => togglePadNew(false));
  for (const el of [$('#pad-new-title'), $('#pad-new-text')]) {
    el.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); $('#pad-box').requestSubmit(); } });
  }
  $('#pad-new-text').addEventListener('paste', (e) => { const files = pastedFiles(e.clipboardData); if (files.length) { e.preventDefault(); padTakeFiles(files); } });
}
