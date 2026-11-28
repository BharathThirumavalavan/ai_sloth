'use strict';
// The notepad: the global notepads every task shares and this task's own entries, listed in the side bar; the page of
// the one shown; the box to write or change one. What can be done with the one shown (copy, delete, edit) is in its
// tab's title actions: the page has no header row. Loaded after app.js and docs.js, whose names it uses.

// A global notepad is a Markdown or HTML file in the settings folder's notepads/ (bridge.py notepads_list), shared by
// every task, written only by the user from here. Its tab's id is "global:<file name>".
const GLOBAL = 'global:';
const globalName = (id) => (String(id || '').startsWith(GLOBAL) ? id.slice(GLOBAL.length) : null);
const globalTitle = (name) => name.replace(/\.(md|html)$/, '');
// list: [{ name, title, kind, rules }] A to Z (null until read); rules: rules.py show ({ rules, problems }); shown: the
// text read last, { name, kind, text } or { name, error }
const GP = { list: null, folder: '', rules: null, shown: null, reading: null, making: false };

function paintPad() {
  const pad = S.st.pad, words = S.st.words || [];
  foldSum('pad', pad.length ? plural(pad.length, 'note') : '', true);
  keyed($('#grp-pad'), [pad.map((e) => [e.id, e.title]), words.length], () => (pad.length ? [...pad].reverse().map((e) => h('button', { class: 'row pad-row', 'data-pad': e.id, title: e.title },
    h('span', { class: 'grow', text: e.title })))
    : []).concat(words.length ? h('button', { class: 'row pad-row', 'data-pad': 'words', title: `What each of the team's own words means in this task · ${plural(words.length, 'word')}` },
    h('span', { class: 'grow', text: 'Words used in this task' })) : []), true);
  paintPadView();
}

// ---- the Rules part: the global notepads (A to Z, + makes one) and the rules the engine reads in them ---------------
function paintGlobals() {
  const globals = GP.list || [], rules = GP.rules?.rules || [], problems = GP.rules?.problems || [];
  foldSum('notepads', globals.length ? plural(globals.length, 'notepad') : '', true);
  keyed($('#grp-notepads'), [globals, GP.folder, GP.list === null], () => [
    globals.map((n) => h('button', { class: 'row pad-row', 'data-pad': GLOBAL + n.name, title: `${n.name}: shared by every task${n.rules ? ` · ${plural(n.rules, 'rule')}` : ''}` },
      h('span', { class: 'grow', text: n.title }), n.kind === 'html' ? h('span', { class: 'pad-kind', text: 'html' }) : null)),
    GP.list && !globals.length ? h('div', { class: 'quiet pad-none', title: GP.folder, text: 'No notepads yet.' }) : null]);
  foldSum('rules', rules.length ? plural(rules.length, 'rule') : '', true);
  keyed($('#grp-rules'), [rules, problems, !!GP.rules], () => [
    problems.length ? h('button', { class: 'row rule-problems', 'data-rules': '', title: problems.join('\n') }, h('span', { class: 'grow', text: `${plural(problems.length, 'line')} not checked: see why` })) : null,
    rules.map((r) => h('button', { class: 'row rule-row', 'data-rules': r.id, title: `${r.id} (${r.notepad}): ${r.words}` },
      h('span', { class: 'rule-id', text: r.id }), h('span', { class: 'grow', text: r.words }))),
    GP.rules && !rules.length && !problems.length ? h('div', { class: 'quiet pad-none', text: 'No rules: a notepad line that ends in a check: tag is one.' }) : null]);
  if (S.layout?.groups.some((g) => g.active === 'rules')) Tabs.repaint('rules');
}

async function refreshGlobals() {
  const [list, rules] = await Promise.all([api.call('notepads_list', {}), api.call('rules_show', {})]);
  GP.list = list.notepads || [];
  GP.folder = list.folder || '';
  GP.rules = rules.error ? { rules: [], problems: [rules.error] } : rules;
  paintGlobals();
}

// The rules tab: every rule of the notepads as one table (bridge rules_show, rules.py show), what cannot be checked above it.
function paintRulesTab(host) {
  const rules = GP.rules?.rules || [], problems = GP.rules?.problems || [], fileOf = (pad) => (GP.list || []).find((n) => n.title === pad)?.name;
  const cell = (text, cls) => h('td', { class: cls, text: String(text ?? '') });
  host.replaceChildren(h('div', { class: 'rules-page' },
    problems.length ? h('div', { class: 'rules-problems' }, h('span', { class: 'section-label', text: 'Not checked' }), h('ul', {}, problems.map((p) => h('li', { text: p })))) : null,
    lintSection(GP.rules?.lint),
    !GP.rules ? null : !rules.length ? h('div', { class: 'empty', text: 'No rules yet: a notepad line that ends in a check: tag is one.' })
      : h('div', { class: 'table-scroll md' }, h('table', {},
        h('thead', {}, h('tr', {}, ['Rule', 'Notepad', 'What it says', 'Checker', 'Checks', 'When'].map((t) => h('th', { text: t })))),
        h('tbody', {}, rules.map((r) => h('tr', { 'data-rule': r.id }, cell(r.id, 'rule-id'),
          h('td', {}, fileOf(r.notepad) ? h('button', { type: 'button', class: 'link', 'data-pad': GLOBAL + fileOf(r.notepad), title: `Open ${r.notepad}, line ${r.line}`, text: r.notepad,
            onclick: () => { GP.shown = null; showPad(GLOBAL + fileOf(r.notepad)); } }) : r.notepad),
          cell(r.words), cell([r.check, ...(r.args || [])].join(' ') + (r.langs ? ` (${r.langs.join(', ')})` : '')), cell(r.target), cell([r.when].flat().join(', ')))))))));
}
// The Lint section: only the user's lint rules (Lint rules.json, rules.py show "lint") and the warnings about them, such as a linter
// that is not installed. Errors of the code are review comments (comments.js), never rows here.
function lintSection(lint) {
  if (!lint) return null;
  const rules = lint.rules || [], warnings = lint.problems || [];
  const how = (r) => Object.entries(r.enforce || {}).map(([lang, e]) => `${lang}: ${e.linter} ${[e.rule].flat().join(', ')}`).join('; ');
  return h('section', { class: 'lint-rules mb-4 flex flex-col gap-2', 'aria-label': 'Lint' }, h('span', { class: 'section-label', text: 'Lint' }),
    warnings.length ? h('ul', { class: 'lint-warnings flex flex-col gap-1 text-xs text-amber' }, warnings.map((w) => h('li', { text: w }))) : null,
    rules.length ? h('div', { class: 'table-scroll md' }, h('table', {}, h('thead', {}, h('tr', {}, ['Rule', 'What it says', 'Enforced by'].map((t) => h('th', { text: t })))),
      h('tbody', {}, rules.map((r) => h('tr', { 'data-lint': r.id }, h('td', { class: 'rule-id', text: r.id }), h('td', { text: r.words }), h('td', { text: how(r) }))))))
      : h('div', { class: 'quiet', text: 'No lint rules yet: a card asks you before a new one is kept.' }));
}
Tabs.register('rules', { view: 'rules', name: () => 'Rules', title: () => 'Every rule of the global notepads', icon: () => Files.icon('list'), paint: (t, { host }) => paintRulesTab(host) });
const openRules = () => Tabs.open({ kind: 'rules', key: 'rules' });

async function readGlobal(name) {
  if (GP.reading === name) return;
  GP.reading = name;
  const r = await api.call('notepad_read', { name });
  GP.reading = null;
  GP.shown = r.error ? { name, error: r.error } : { name, kind: r.kind, text: r.text };
  paintPadView();
}

// The notepad page shows one entry. Which one: the entry picked in the side bar (lit there), else the newest of the
// task's; the task's word list is one more entry. A global notepad is written by the user, so it takes no suggestions.
function padShown() {
  const pad = S.st?.pad || [], words = S.st?.words || [], name = globalName(S.padId);
  if (name) return { id: S.padId, global: name, title: globalTitle(name), by: 'you' };
  if (S.padId === 'words' && words.length) return { id: 'words' };
  return pad.find((e) => e.id === S.padId) || pad.at(-1) || (words.length ? { id: 'words' } : null);
}

// HTML is never markup of this page: it is drawn in a frame that may run nothing (sandbox with no permission: no
// scripts, forms, pop-ups or reach into the window), under the window's own content rules, so it loads nothing either.
function htmlFrame(text) {
  const css = getComputedStyle(document.documentElement), v = (n) => css.getPropertyValue(n).trim();
  const frame = h('iframe', { class: 'pad-html', sandbox: '', title: 'The notepad as HTML: shown only, nothing in it runs' });
  frame.srcdoc = `<!doctype html><meta charset="utf-8"><style>html{color-scheme:dark}body{margin:0;color:${v('--body')};font:13px/1.7 ${getComputedStyle(document.body).fontFamily}}`
    + `h1,h2,h3,h4{font-size:14px}h1,h2,h3,h4,b,strong,th{color:${v('--text')}}a{color:${v('--accent-text')}}table{border-collapse:collapse}th,td{border:1px solid ${v('--edge')};padding:4px 10px;text-align:left}</style>${text}`;
  return frame;
}

function paintPadView() {
  const words = S.st?.words || [], cell = (t) => String(t).replaceAll('|', '/'), e = padShown();
  S.padId = e ? e.id : null;
  if (e?.global && GP.shown?.name !== e.global) readGlobal(e.global);
  const g = e?.global && GP.shown?.name === e.global ? GP.shown : null;
  const padFresh = keyed($('#pad-body'), [e?.global ? [e.id, g] : e, e?.id === 'words' ? words : null], () => (!e
    ? h('div', { class: 'empty', text: 'Nothing here yet. Add a note with +, or pin one from the chat.' })
    : e.global ? (!g ? null : g.error ? h('div', { class: 'empty', text: g.error })
      : g.kind === 'html' ? htmlFrame(g.text)
        : h('div', { class: 'pad-entry open', 'data-entry': e.id }, h('div', { class: 'pad-text md fv-md' }, g.text.trim() ? md(g.text) : h('p', { class: 'quiet', text: 'This notepad is empty: Edit, at the top right, writes it.' }))))
      : e.id === 'words' ? h('div', { class: 'pad-entry open', 'data-entry': 'words' },
        h('div', { class: 'pad-text md' }, md(`| Word | What it means in this task |\n|---|---|\n${words.map((w) => `| ${cell(w.term)} | ${cell(w.meaning)} |`).join('\n')}`)))
        : h('div', { class: 'pad-entry open', 'data-entry': e.id },
          h('div', { class: 'pad-text md' }, md(e.text), e.files?.length ? thumbs(e.files) : null))));
  if (padFresh) S.finds?.pad.run();  // the text on the page changed: find again in what shows now
  if (S.view === 'pad') paintSuggest();  // the entry's waiting suggestions: their marks, and Share with team beside the find box
  for (const r of document.querySelectorAll('#grp-pad .pad-row, #grp-notepads .pad-row')) r.classList.toggle('current', S.view === 'pad' && r.dataset.pad === S.padId);
  Tabs.paint();  // the tab's name and its title actions follow the entry shown, the delete question and the box
}

// A note opens as a tab of the editor groups (docs.js), as a file does.
function showPad(id) {
  const shown = id || padShown()?.id;
  if (!shown) { go('pad'); return; }
  openTab({ kind: 'note', key: `note:${shown}`, id: shown });
}

// The tab says what the page no longer has a header for: its name, and in its tooltip who wrote it and when.
function padTip(id) {
  const name = globalName(id), e = !name && S.st?.pad?.find((x) => x.id === id);
  if (name) return `${name}: a global notepad, shared by every task`;
  return e ? `${e.title}\n${e.by} · ${hm(e.at)}${e.source ? ' · pinned from the chat' : ''}${e.edited ? ` · changed ${hm(e.edited)}` : ''}` : noteTitle(id);
}
Tabs.register('note', { name: (t) => (globalName(t.id) ? globalTitle(globalName(t.id)) : noteTitle(t.id)), title: (t) => padTip(t.id),
  icon: (t) => Files.iconFor(globalName(t.id) || 'note.md'), reveal: (t) => setLayout({ ...S.layout, activity: globalName(t.id) ? 'rules' : 'notes', sideOpen: true }) });

// The tab's title actions: copy, delete (asks first: a red tick does it, a cross keeps it, in the same place) and
// Edit, pressed while the box is open. The word list is the task's own reading: nothing to do with it.
const padWriting = () => !$('#pad-box').hidden;
const padActs = () => { const e = padShown(); return !!e && e.id !== 'words' && !padWriting(); };
const padAsking = () => padActs() && S.padAsk === padShown().id;
const padText = (e) => (e.global ? (GP.shown?.name === e.global ? GP.shown.text ?? '' : '') : e.text);
Tabs.action({ id: 'note-copy', kind: 'note', order: 10, icon: 'copy', title: 'Copy this note', when: () => padActs() && !padAsking(),
  run: () => { api.copy(padText(padShown())); status('✓ Copied.', 'ok'); } });
Tabs.action({ id: 'note-delete', kind: 'note', order: 20, icon: 'trash', title: 'Delete this note', when: () => padActs() && !padAsking(),
  run: () => { S.padAsk = padShown().id; paintPadView(); } });
Tabs.action({ id: 'note-delete-yes', kind: 'note', order: 20, icon: 'tick', title: 'Yes, delete this note', when: padAsking, run: () => removePad(padShown()) });
Tabs.action({ id: 'note-delete-no', kind: 'note', order: 21, icon: 'close', title: 'No, keep it as it is', when: padAsking, run: () => { S.padAsk = null; paintPadView(); } });
Tabs.action({ id: 'note-edit', kind: 'note', order: 30, icon: 'edit', title: 'Edit this note', when: () => padActs() || padWriting(), pressed: padWriting,
  disabled: () => { const e = padShown(); return !padWriting() && !!e?.global && !(GP.shown?.name === e.global && !GP.shown.error); },
  run: () => (padWriting() ? togglePadNew(false) : togglePadNew(true, padShown())) });

async function removePad(e) {
  const r = e.global ? await api.call('notepad_remove', { name: e.global }) : await api.call('pad_remove', { id: e.id });
  say(r);
  S.padAsk = null;
  if (!e.global) { paintPadView(); await refreshState(true); return; }
  if (r.ok) { S.padId = null; GP.shown = null; Tabs.close(`note:${e.id}`); }
  await refreshGlobals();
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

// The box: "+" on the notepad writes a new task note, Edit changes the entry shown, "+" on Global makes a new global
// notepad (its name and kind first). A global notepad's name is its file's, so changing one shows only its text.
function togglePadNew(show, entry = null, makeGlobal = false) {
  if (show && S.view !== 'pad') go('pad');
  $('#pad-box').hidden = !show;
  $('#pad-body').hidden = show;  // writing fills the page, as the Files editor does
  S.padEdit = show && entry ? entry.id : null;
  GP.making = show && makeGlobal;
  S.padAsk = null;
  paintPadView();
  if (!show) return;
  const title = $('#pad-new-title'), named = GP.making ? 'Name: letters, digits, spaces, - and _' : 'Title (optional)';
  $('#pad-box .pad-name').hidden = !!entry?.global;
  $('#pad-new-kind').hidden = !GP.making;
  $('#pad-new-kind').value = 'md';
  title.placeholder = named;
  title.setAttribute('aria-label', named);
  title.value = entry && !entry.global ? entry.title : '';
  $('#pad-new-text').value = entry ? padText(entry) : '';
  $('#pad-new-text').placeholder = GP.making ? 'Guidelines and anything every task should follow: Markdown, or HTML when the kind is .html.'
    : 'Write or paste anything here: text, markdown, pictures, files.';
  $('#pad-error').textContent = '';
  S.padFiles = [];
  paintPadFiles();
  (GP.making ? title : $('#pad-new-text')).focus();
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
  const title = $('#pad-new-title').value, text = $('#pad-new-text').value, name = globalName(S.padEdit), made = GP.making;
  const r = made ? await api.call('notepad_new', { name: `${title.trim()}.${$('#pad-new-kind').value}`, text })
    : name ? await api.call('notepad_write', { name, text })
      : S.padEdit ? await api.call('pad_edit', { id: S.padEdit, title, text })
        : await api.call('pad_add', { title, text, files: S.padFiles.map(({ path: p, name: n, kind }) => ({ path: p, name: n, kind })) });
  if (!r.ok) { $('#pad-error').textContent = r.error || r.status; return; }
  S.padFiles = [];
  togglePadNew(false);
  status(`✓ ${r.status}`, 'ok');
  if (made || name) {
    GP.shown = null;  // read again: the engine gives a new rule line its id as it saves
    await refreshGlobals();
    showPad(GLOBAL + r.name);
    return;
  }
  S.padId = r.id;
  await refreshState(true);
}

function wirePad() {
  $('#pad-add').addEventListener('click', () => togglePadNew(true));
  $('#notepad-add').addEventListener('click', () => togglePadNew(true, null, true));
  for (const list of [$('#grp-pad'), $('#grp-notepads')]) {
    list.addEventListener('click', (e) => {
      const r = e.target.closest('[data-pad]');
      if (!r) return;
      if (globalName(r.dataset.pad)) GP.shown = null;  // read again: the file may have changed since
      showPad(r.dataset.pad);
    });
  }
  $('#grp-rules').addEventListener('click', (e) => { if (e.target.closest('[data-rules]')) openRules(); });
  $('#rules-open').addEventListener('click', openRules);
  $('#activity [data-activity="rules"]').addEventListener('click', refreshGlobals);  // read again: the notepads may have changed on disk
  $('#pad-box').addEventListener('submit', savePad);
  $('#pad-cancel').addEventListener('click', () => togglePadNew(false));
  for (const el of [$('#pad-new-title'), $('#pad-new-text')]) {
    el.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); $('#pad-box').requestSubmit(); } });
  }
  // while a global notepad is written, the engine reads its rule lines as they would be saved: what is wrong shows
  // above Save at once (rules.py check, nothing written)
  let checking = 0;
  const check = async () => {
    const name = globalName(S.padEdit) || (GP.making && `${$('#pad-new-title').value.trim()}.${$('#pad-new-kind').value}`);
    if (!name) return;
    const asked = ++checking, r = await api.call('notepad_check', { name, text: $('#pad-new-text').value });
    if (asked === checking && !$('#pad-box').hidden) $('#pad-error').textContent = (r.problems || []).join(' ');
  };
  let wait;
  for (const el of [$('#pad-new-text'), $('#pad-new-title')]) el.addEventListener('input', () => { clearTimeout(wait); wait = setTimeout(check, 400); });
  $('#pad-new-text').addEventListener('paste', (e) => {
    if (GP.making || globalName(S.padEdit)) return;  // a global notepad is one text file: nothing is kept beside it
    const files = pastedFiles(e.clipboardData);
    if (files.length) { e.preventDefault(); padTakeFiles(files); }
  });
  refreshGlobals();
}
