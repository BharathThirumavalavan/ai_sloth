'use strict';
// The notepad: the global notepads every task shares and this task's own entries, listed in the side bar; the page of
// the one shown; the box to write or change one. What can be done with the one shown (edit, delete) is in its
// page's floating actions: the page has no header row. Loaded after app.js and docs.js, whose names it uses.

// A global notepad is a Markdown or HTML file in the settings folder's notepads/ (bridge.py notepads_list), shared by
// every task, written only by the user from here. Its tab's id is "global:<file name>".
const GLOBAL = 'global:';
const globalName = (id) => (String(id || '').startsWith(GLOBAL) ? id.slice(GLOBAL.length) : null);
const globalTitle = (name) => name.replace(/\.(md|html)$/, '');
// list: [{ name, title, kind, rules }] A to Z (null until read); rules: rules.py show ({ rules, problems }); shown: the
// text read last, { name, kind, text } or { name, error }
const GP = { list: null, folder: '', rules: null, shown: null, reading: null, making: false, cards: '', repoCheck: null, checking: false };

function paintPad() {
  const pad = S.st.pad, words = S.st.words || [];
  foldSum('pad', pad.length ? plural(pad.length, 'note') : '', true, pad.length);
  keyed($('#grp-pad'), [pad.map((e) => [e.id, e.title]), words.length], () => (pad.length ? [...pad].reverse().map((e) => h('button', { class: 'row pad-row', 'data-pad': e.id, title: e.title },
    h('span', { class: 'grow', text: e.title })))
    : []).concat(words.length ? h('button', { class: 'row pad-row', 'data-pad': 'words', title: `What each of the team's own words means in this task · ${plural(words.length, 'word')}` },
    h('span', { class: 'grow', text: 'Words used in this task' })) : []), true);
  paintPadView();
  followLintCards();
}

// ---- the Rules part: the global notepads (A to Z, + makes one), Lint rules among them as the row that opens the Rules page --
function paintGlobals() {
  const globals = GP.list || [];
  foldSum('notepads', globals.length ? plural(globals.length, 'notepad') : '', true, globals.length);
  paintRulesSide();
  if (S.layout?.groups.some((g) => g.active === 'rules')) Tabs.repaint('rules');
}

function paintRulesSide() {
  const lint = GP.rules?.lint?.rules.length || 0;
  const lintRow = { id: 'lint', label: 'Lint rules', icon: 'gavel', title: `${plural(lint, 'lint rule')}: each in your words, its language and the linter rule it maps to`,
    trailing: lint ? M3.countBadge({ count: lint, role: 'neutral', label: plural(lint, 'lint rule') }) : null };
  const pads = (GP.list || []).map((n) => ({ id: GLOBAL + n.name, label: n.title, icon: n.kind === 'html' ? 'html' : 'description', title: `${n.name}: shared by every task${n.rules ? ` · ${plural(n.rules, 'rule')}` : ''}` }));
  sideList($('#grp-notepads'), { label: 'Notepads', selected: S.view === 'rules' ? 'lint' : S.view === 'pad' ? S.padId : null,
    onPick: (id) => { if (id === 'lint') return openRules(); GP.shown = null; showPad(id); },  // read again: the file may have changed
    items: [...pads, lintRow].sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' })),
    empty: GP.list ? h('div', { class: 'quiet pad-none', title: GP.folder, text: 'No notepads yet.' }) : null });
}

// A lint rule the user said in chat waits on the Rules page too; once answered, the lint rules are read again.
const lintCards = () => waitingCards().filter((c) => c.kind === 'lint-rule' && !c.invalid);
function followLintCards() {
  const key = lintCards().map((c) => `${c.id}.${c.version}`).join();
  if (key === GP.cards) return;
  GP.cards = key;
  refreshGlobals();
}

async function refreshGlobals() {
  const [list, rules, repo] = await Promise.all([api.call('notepads_list', {}), api.call('rules_show', {}), api.call('lint_repo', {})]);
  Panes.said('notepads', list.error);
  GP.repoCheck = repo.error ? null : repo;
  GP.list = list.notepads || [];
  GP.folder = list.folder || '';
  GP.rules = rules.error ? { rules: [], problems: [rules.error] } : rules;
  paintGlobals();
}

const quietLine = (text) => h('p', { class: 'm-0 px-3 text-body-medium text-on-surface-variant', text });
function paintRulesTab(host) {
  const rules = GP.rules?.rules || [], problems = GP.rules?.problems || [], fileOf = (pad) => (GP.list || []).find((n) => n.title === pad)?.name;
  const notepad = (r) => {
    if (!fileOf(r.notepad)) return r.notepad;
    const link = M3.button({ label: r.notepad, variant: 'text', size: 28, onClick: () => { GP.shown = null; showPad(GLOBAL + fileOf(r.notepad)); } });
    link.classList.add('-ml-3');  // its words on the column's edge, its padding in the cell's
    return link;
  };
  host.replaceChildren(h('div', { class: 'flex flex-col gap-6 p-6 font-sans' },
    problems.length ? h('section', { class: 'flex flex-col gap-2', 'aria-label': 'Not checked' }, M3.header({ title: 'Not checked' }),
      h('ul', { class: 'm-0 flex flex-col gap-1 pl-8 text-body-medium text-warn-icon' }, problems.map((p) => h('li', { text: p })))) : null,
    lintSection(GP.rules?.lint),
    !GP.rules ? null : h('section', { class: 'flex flex-col gap-2', 'aria-label': 'Notepad rules' }, M3.header({ title: 'Notepad rules', size: 'medium' }),
      !rules.length ? quietLine('No rules yet: a notepad line that ends in a check: tag is one.')
        : h('div', { class: 'flex flex-col' }, ruleLine(['Rule', 'What it says', 'Notepad', 'Checker', 'Checks', 'When'], 'h-8 text-label-medium-emphasized text-on-surface-variant'),
          rules.map((r) => withId(ruleLine([r.id, M3.tooltip(h('span', { text: r.words }), r.words), notepad(r),
            [r.check, ...(r.args || [])].join(' ') + (r.langs ? ` (${r.langs.join(', ')})` : ''), r.target, [r.when].flat().join(', ')],
          'h-10 border-0 border-b border-solid border-outline-variant text-body-medium text-on-surface'), null, { 'data-rule': r.id }))))));
}
// One rule on one line: the id, its words cut with an ellipsis (all of them on hover), then short columns.
const RULE_COLUMNS = ['w-12 font-mono', 'min-w-0 flex-1', 'w-36', 'w-44 font-mono', 'w-28', 'w-28'];
const ruleLine = (cells, cls) => h('div', { class: `flex items-center gap-4 px-3 ${cls}` },
  cells.map((c, i) => h('span', { class: `${RULE_COLUMNS[i]} shrink-0 truncate` }, c)));
// rules.py names a lint tool's install command in backticks ("Install it in <folder> with `npm install …`."): its
// words stay whole, the command shown on a chip that copies it
function warnBanner(text) {
  const m = /^(.*?)\s*(Install it(?: in .+?)? with) `([^`]+)`\.?$/.exec(text), command = m?.[3];
  const said = m ? `${m[1]} ${m[2]}:` : text;
  const chip = command && M3.assistChip({ label: command, icon: 'content_copy', onClick: () => api.copy(command) });
  chip?.classList.replace('font-sans', 'font-mono');
  return h('div', { 'data-role': 'warn', class: 'flex min-h-10 w-full items-center gap-3 rounded-medium border border-warn-container bg-warn-container/40 px-4 py-2 text-body-medium text-on-warn-container' },
    M3.icon('warning', { size: 18, cls: 'text-warn-icon' }), h('span', { class: 'flex-1', text: said }), chip);
}
// Only the user's lint rules and warnings about them; errors of the code are review comments. Global rules first, then
// each framework's, which hold only in the repositories that use it.
function lintSection(lint) {
  if (!lint) return null;
  const rules = lint.rules || [], warnings = lint.problems || [];
  const row = (r, lang, e) => {
    const el = M3.ruleRow({ rule: r.words, language: languageName(lang), maps: lintMaps(e) });
    el.dataset.lint = el.title = r.id;
    return el;
  };
  const scopes = [...new Set(rules.map((r) => r.scope || 'global'))].sort((a, b) => (b === 'global') - (a === 'global') || a.localeCompare(b));
  const group = (scope) => h('div', { class: 'flex flex-col', 'data-scope': scope }, M3.header({ title: scopeName(scope), level: 3 }),
    rules.filter((r) => (r.scope || 'global') === scope).flatMap((r) => Object.entries(r.enforce || {}).map(([lang, e]) => row(r, lang, e))));
  const busy = GP.checking ? [h('span', { class: 'lint-checking text-body-medium text-on-surface-variant', role: 'status', text: 'Checking…' })] : [];
  return h('section', { class: 'lint-rules flex flex-col gap-2', 'aria-label': 'Lint' }, M3.header({ title: 'Lint', size: 'medium', actions: busy }),
    rules.length ? h('div', { class: 'flex flex-col' },
      h('div', { class: 'flex h-8 items-center gap-4 px-3 text-label-medium-emphasized text-on-surface-variant' }, h('span', { class: 'flex-1', text: 'Rule' }), h('span', { class: 'w-32', text: 'Language' }), h('span', { class: 'w-56', text: 'Maps to' })),
      scopes.map(group))
      : quietLine('No lint rules yet: a card asks you before a new one is kept.'),
    S.st ? lintCards().map(rulePinned) : null,
    warnings.length ? h('div', { class: 'lint-warnings flex flex-col gap-2' }, warnings.map(warnBanner)) : null,
    repoSection(GP.repoCheck));
}

// Run a lint check: the results show on this page, and its report is kept as a new global notepad
async function checkWholeRepo() {
  GP.checking = true;
  Tabs.repaint('rules');
  const r = await api.call('lint_repo', { run: true, report: true });
  GP.checking = false;
  if (r.error) status(r.error, 'err');
  else GP.repoCheck = r;
  Tabs.repaint('rules');
  if (r.report?.ok) {
    await refreshGlobals();
    status('Your lint report was added to Notepads', 'ok', { action: 'Open', ms: 8000, onAction: () => { GP.shown = null; showPad(GLOBAL + r.report.name); } });
  } else if (r.report) status(r.report.status, 'err');
}

// The last lint check, from this page or a session's lint_repo tool: per repository, its findings one per line.
function repoSection(check) {
  if (!check?.repos?.length) return null;
  const at = check.at ? ` · ${new Date(check.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : '';
  const finding = (repo, f) => {
    const path = repo.folder && repo.folder !== '.' ? `${repo.folder}/${f.path}` : f.path, where = `${f.path}:${f.lines[0]}`;
    const el = ruleLine([f.rule, M3.tooltip(h('span', { text: f.what }), f.what), where], 'h-10 cursor-pointer border-0 border-b border-solid border-outline-variant text-body-medium text-on-surface');
    el.dataset.finding = where;
    el.title = `Open ${path} at line ${f.lines[0]}`;
    el.addEventListener('click', () => openFile(path, f.lines[0], { preview: false }));
    return el;
  };
  const said = (r) => `${repoName(r)}: ${r.findings.length ? plural(r.findings.length, 'finding') : r.missing.length ? 'not all checked' : 'passed'} in ${plural(r.files, 'file')}`
    + (r.rules.length ? ` · rules ${r.rules.join(', ')}` : r.missing.length ? '' : ' · no lint rule holds here');
  const missing = check.repos.flatMap((r) => r.missing);
  return h('section', { class: 'lint-repo flex flex-col gap-2', 'aria-label': 'Whole repo check' }, M3.header({ title: `Whole repo check${at}`, level: 3 }),
    missing.length ? h('div', { class: 'lint-missing flex flex-col gap-2' }, missing.map(warnBanner)) : null,  // what to install first, above every result
    check.repos.map((r) => h('div', { class: 'flex flex-col gap-1', 'data-repo': repoName(r) }, quietLine(said(r)),
      r.findings.length ? h('div', { class: 'flex flex-col' }, r.findings.slice(0, 200).map((f) => finding(r, f))) : null,
      r.findings.length > 200 ? quietLine(`…and ${r.findings.length - 200} more.`) : null)));
}
const repoName = (r) => r.repo.split('/').pop();
const CHECKING = M3.progressCircle({ label: 'Checking' });  // one, so a repaint while it runs keeps it turning
Tabs.action({ id: 'lint-repo', kind: 'rules', place: 'float', group: 'check', order: 10, icon: () => (GP.checking ? CHECKING : 'fact_check'), when: () => !!GP.rules?.lint, disabled: () => GP.checking || !S.st, run: checkWholeRepo,
  title: () => (GP.checking ? 'Checking…' : 'Run a lint check: every lint rule over all files of each repository of this task, not only the changed lines') });
Tabs.register('rules', { view: 'rules', glyph: 'gavel', name: () => 'Rules', title: () => 'The lint rules and every rule of the global notepads', icon: () => Files.icon('list'), paint: (t, { host }) => paintRulesTab(host) });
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
  const v = cssHex;
  const frame = h('iframe', { class: 'pad-html', sandbox: '', title: 'The notepad as HTML: shown only, nothing in it runs' });
  frame.srcdoc = `<!doctype html><meta charset="utf-8"><style>html{color-scheme:dark}body{margin:0;color:${v('body')};font:13px/1.7 ${getComputedStyle(document.body).fontFamily}}`
    + `h1,h2,h3,h4{font-size:14px}h1,h2,h3,h4,b,strong,th{color:${v('text')}}a{color:${v('accent-text')}}table{border-collapse:collapse}th,td{border:1px solid ${v('edge')};padding:4px 10px;text-align:left}</style>${text}`;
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
  for (const r of document.querySelectorAll('#grp-pad .pad-row')) r.classList.toggle('current', S.view === 'pad' && r.dataset.pad === S.padId);
  paintRulesSide();
  Tabs.paint();  // the tab's name and its page actions follow the entry shown, the delete question and the box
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
const padName = (id) => (globalName(id) ? globalTitle(globalName(id)) : noteTitle(id));
Tabs.register('note', { text: () => { const e = padShown(); return e && e.id !== 'words' ? padText(e) : null; }, name: (t) => (padWriting() && activeTab()?.key === t.key ? (GP.making ? 'New notepad' : 'New note') : padName(t.id)), title: (t) => padTip(t.id),
  icon: (t) => Files.iconFor(globalName(t.id) || 'note.md'), reveal: (t) => setLayout({ ...S.layout, activity: globalName(t.id) ? 'rules' : 'notes', sideOpen: true }) });

// The page's edit spot: the edit FAB at rest, which opens the entry in the editor; while the box writes a new one, a
// filled Save and a ⋮ menu with Revert changes. Esc reverts.
const padWriting = () => !$('#pad-box').hidden;
const padActs = () => { const e = padShown(); return !!e && e.id !== 'words' && !padWriting(); };
const padText = (e) => (e.global ? (GP.shown?.name === e.global ? GP.shown.text ?? '' : '') : e.text);
Tabs.action({ id: 'note-edit-spot', kind: 'note', place: 'edit', when: () => padActs() || padWriting(),
  disabled: () => { const e = padShown(); return !padWriting() && !!e?.global && !(GP.shown?.name === e.global && !GP.shown.error); },
  edit: () => ({ id: 'note', label: 'Edit this note', editing: padWriting(), saveTitle: 'Save (ctrl+s)', onEdit: () => editPad(padShown().id), onSave: () => $('#pad-box').requestSubmit(),
    menu: [{ value: 'note-revert', icon: 'undo', label: 'Revert changes', shortcut: 'Esc', onClick: () => togglePadNew(false) }] }) });

// An entry edited opens in the editor, as a file does (docs.js reads and saves it through read and write below):
// Ctrl+S or Save saves it, its tab's dot says what is not saved, and closing it unsaved asks first.
const editPad = (id) => openTab({ kind: 'note-edit', key: `note-edit:${id}`, id });
async function readPadEdit(t) {
  const name = globalName(t.id), r = name ? await api.call('notepad_read', { name }) : { text: S.st?.pad?.find((e) => e.id === t.id)?.text };
  if (r.text == null) return { r: { error: r.error || 'This note is no longer on the notepad.' } };
  return { editable: true, r: { name: padName(t.id), path: name || `${t.id}.md`, text: r.text, size: new Blob([r.text]).size, lines: r.text.split('\n').length, prose: !name?.endsWith('.html') } };
}
async function writePad(t, text) {
  const name = globalName(t.id), r = name ? await api.call('notepad_write', { name, text }) : await api.call('pad_edit', { id: t.id, text });
  if (!r.ok) return { error: r.error || r.status };
  status(`✓ ${r.status}`, 'ok');
  if (!name) { await refreshState(true); return r; }
  GP.shown = null;  // read again: the engine gives a new rule line its id as it saves
  await refreshGlobals();
  paintPadView();
  return { ...r, text: (await api.call('notepad_read', { name })).text };
}
// while a global notepad is edited, the engine reads its rule lines as they would be saved: what is wrong shows under
// the text at once (rules.py check, nothing written)
let padChecks = 0, padWait;
function checkPadEdit(t, rt) {
  const name = globalName(t.id);
  if (!name) return;
  clearTimeout(padWait);
  padWait = setTimeout(async () => {
    if (rt.model.isDisposed()) return;
    const asked = ++padChecks, r = await api.call('notepad_check', { name, text: rt.model.getValue() });
    if (asked === padChecks) tellFoot(rt, (r.problems || []).join(' '), true);
  }, 400);
}
Tabs.register('note-edit', { view: 'file', glyph: 'edit_note', name: (t) => padName(t.id), title: (t) => padTip(t.id), icon: (t) => Files.iconFor(globalName(t.id) || 'note.md'),
  paint: (t, at) => paintFileTab(t, at), read: readPadEdit, write: writePad, changed: checkPadEdit, reveal: (t) => setLayout({ ...S.layout, activity: globalName(t.id) ? 'rules' : 'notes', sideOpen: true }) });
// its edit spot: a filled Save and a ⋮ menu with Revert changes and Delete, which asks in words in the same spot, its yes red
const askDelete = (id) => { S.padAsk = id; Tabs.paint(); };
Tabs.action({ id: 'note-file-spot', kind: 'note-edit', place: 'edit',
  edit: (t, gid) => ({ id: 'note', label: 'Edit this note', editing: true, saveTitle: 'Save (ctrl+s)', onSave: () => save(false, gid),
    menu: [{ value: 'note-revert', icon: 'undo', label: 'Revert changes', onClick: () => { drop(t.key); Tabs.repaint(t.key); } },
      'divider', { value: 'note-delete', icon: 'delete', label: 'Delete', onClick: () => askDelete(t.id) }],
    question: S.padAsk === t.id && { text: 'Delete this note?', answers: [{ id: 'note-delete-yes', icon: 'check', tone: 'yes', title: 'Yes, delete this note', onClick: () => removePad(globalName(t.id) ? { id: t.id, global: globalName(t.id) } : { id: t.id }) },
      { id: 'note-delete-no', icon: 'close', title: 'No, keep it', onClick: () => askDelete(null) }] } }) });

async function removePad(e) {
  const r = e.global ? await api.call('notepad_remove', { name: e.global }) : await api.call('pad_remove', { id: e.id });
  say(r);
  askDelete(null);
  const edited = r.ok && Layout.groupOf(S.layout, `note-edit:${e.id}`);
  if (edited) setLayout(Layout.close(S.layout, edited.id, `note-edit:${e.id}`));  // gone: its unsaved edits go with it, nothing to ask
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

// The box: "+" on the notepad writes a new task note, "+" on Global makes a new global notepad (its name and kind first).
function togglePadNew(show, makeGlobal = false) {
  if (show && S.view !== 'pad') go('pad');
  $('#pad-box').hidden = !show;
  $('#pad-body').hidden = show;  // writing fills the page, as the Files editor does
  GP.making = show && makeGlobal;
  S.padText?.dispose();
  S.padText = null;
  paintPadView();
  if (!show) return;
  const title = $('#pad-new-title'), named = GP.making ? 'Name: letters, digits, spaces, - and _' : 'Title (optional)';
  $('#pad-head').replaceChildren(pageHead(GP.making ? 'New notepad' : 'New note'));
  $('#pad-new-kind').hidden = !GP.making;
  $('#pad-new-kind').value = 'md';
  $('#pad-attach').hidden = GP.making;  // only a new task note keeps files beside it
  title.placeholder = GP.making ? 'e.g. Review checklist' : 'e.g. 429 retry backoff and its edge cases';
  title.setAttribute('aria-label', named);
  title.closest('label').firstChild.textContent = named;
  title.value = '';
  S.padText = Editor.writer($('#pad-new-text'), '', { label: 'Text', focus: !GP.making,
    placeholder: GP.making ? 'Guidelines and anything every task should follow: Markdown, or HTML when the kind is .html.' : 'Write or paste anything here: text, markdown, pictures, files.',
    onChange: () => $('#pad-new-text').dispatchEvent(new Event('input')), onSave: () => $('#pad-box').requestSubmit(), onRevert: () => togglePadNew(false) });
  $('#pad-error').textContent = '';
  S.padFiles = [];
  paintPadFiles();
  if (GP.making) title.focus();
}

function paintPadFiles() {
  $('#pad-files').replaceChildren(...S.padFiles.map((f) => M3.inputChip({ label: f.name, icon: f.kind === 'image' ? 'image' : 'description', detail: Files.humanSize(f.size),
    onRemove: () => { S.padFiles = S.padFiles.filter((x) => x !== f); api.removeAttachment(f.path); paintPadFiles(); } })));
}

function buildPadBox() {
  const field = (id, options, attrs) => { const f = M3.textField(options); withId(f.input, id, attrs); return f; };
  const pick = h('input', { type: 'file', multiple: true, hidden: true, onchange: (e) => { padTakeFiles([...e.target.files]); e.target.value = ''; } });
  $('#pad-box').replaceChildren(h('div', { id: 'pad-head' }),
    h('div', { class: 'pad-name flex items-end gap-2' }, withId(field('pad-new-title', { label: 'Title (optional)' }), null, { class: 'flex-1' }),
      withId(M3.dropdown({ variant: 'outlined', label: 'Kind of notepad', options: [['md', '.md: Markdown'], ['html', '.html: HTML']] }), 'pad-new-kind')),
    h('div', { id: 'pad-new-text', class: 'box-border min-h-64 flex-1 overflow-hidden rounded-extra-small border border-solid border-outline' }),
    h('div', { class: 'flex flex-wrap items-center gap-2' }, h('div', { id: 'pad-files', class: 'contents' }),
      M3.tooltip(withId(M3.assistChip({ label: 'Attach', icon: 'attach_file', onClick: () => pick.click() }), 'pad-attach'), 'Attach pictures or files (or paste them)'), pick),
    h('div', { id: 'pad-foot', class: 'flex items-center justify-end gap-2 border-0 border-t border-solid border-outline-variant pt-4' },
      h('span', { id: 'pad-error', class: 'fv-said-line bad', role: 'alert' })));  // Save and Cancel float at the page's bottom right
}

// Pictures and files pasted or dropped into the notepad page are kept with the note; pasted text goes in as text.
async function padTakeFiles(files) {
  for (const f of files) {
    const saved = await saveFile(f);
    if (saved?.error) $('#pad-error').textContent = saved.error;
    else S.padFiles.push({ ...saved, size: f.size });
  }
  paintPadFiles();
}

async function savePad(e) {
  e.preventDefault();
  const title = $('#pad-new-title').value, text = S.padText.value, made = GP.making;
  const r = made ? await api.call('notepad_new', { name: `${title.trim()}.${$('#pad-new-kind').value}`, text })
    : await api.call('pad_add', { title, text, files: S.padFiles.map(({ path: p, name: n, kind }) => ({ path: p, name: n, kind })) });
  if (!r.ok) { $('#pad-error').textContent = r.error || r.status; return; }
  S.padFiles = [];
  togglePadNew(false);
  status(`✓ ${r.status}`, 'ok');
  if (made) {
    GP.shown = null;  // read again: the engine gives a new rule line its id as it saves
    await refreshGlobals();
    showPad(GLOBAL + r.name);
    return;
  }
  S.padId = r.id;
  await refreshState(true);
}

function wirePad() {
  buildPadBox();
  $('#pad-add').addEventListener('click', () => togglePadNew(true));
  $('#notepad-add').addEventListener('click', () => togglePadNew(true, true));
  $('#grp-pad').addEventListener('click', (e) => { const r = e.target.closest('[data-pad]'); if (r) showPad(r.dataset.pad); });
  $('#activity [data-id="rules"]').addEventListener('click', refreshGlobals);  // read again: the notepads may have changed on disk
  $('#pad-box').addEventListener('submit', savePad);
  $('#pad-new-title').addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); $('#pad-box').requestSubmit(); } });
  // while a new global notepad is written, the engine reads its rule lines as they would be saved: what is wrong shows
  // at the box's foot at once (rules.py check, nothing written)
  let checking = 0;
  const check = async () => {
    const name = GP.making && `${$('#pad-new-title').value.trim()}.${$('#pad-new-kind').value}`;
    if (!name) return;
    const asked = ++checking, r = await api.call('notepad_check', { name, text: S.padText?.value ?? '' });
    if (asked === checking && !$('#pad-box').hidden) $('#pad-error').textContent = (r.problems || []).join(' ');
  };
  let wait;
  for (const el of [$('#pad-new-text'), $('#pad-new-title')]) el.addEventListener('input', () => { clearTimeout(wait); wait = setTimeout(check, 400); });
  $('#pad-new-text').addEventListener('paste', (e) => {
    if (GP.making) return;  // a global notepad is one text file: nothing is kept beside it
    const files = pastedFiles(e.clipboardData);
    if (files.length) { e.preventDefault(); e.stopPropagation(); padTakeFiles(files); }
  }, true);  // before the editor takes it as text
  Panes.reloads('notepads', refreshGlobals);
  refreshGlobals();
}
