'use strict';

const GLOBAL = 'global:';
const globalName = (id) => (String(id || '').startsWith(GLOBAL) ? id.slice(GLOBAL.length) : null);
const globalTitle = (name) => name.replace(/\.(md|html)$/, '');
const GP = { list: null, folder: '', rules: null, shown: null, reading: null, making: false, cards: '', repoCheck: null, checking: false, naming: null, steps: [], map: {}, newSteps: [] };

const stepNameOf = (id) => GP.steps.find((s) => s.id === id)?.name || id;
const usedInWords = (ids) => (ids?.length ? ids.map(stepNameOf).join(', ') : 'Every step');
function usedInChip(ids, onPick, where) {
  const toggle = (id) => onPick(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);
  const chip = withId(M3.assistChip({ label: `Used in: ${usedInWords(ids)}`, icon: 'account_tree', onClick: () => M3.menu({ label: 'Used in', choices: true, items: [
    { label: 'Every step', value: 'every', selected: !ids.length, onClick: () => onPick([]) }, 'divider',
    ...GP.steps.map((s) => ({ label: s.name, value: s.id, selected: ids.includes(s.id), disabled: ids.length === 1 && ids[0] === s.id, onClick: () => toggle(s.id) }))] }).open(chip) }), null, { 'data-used-in': where, 'aria-haspopup': 'menu' });
  return M3.tooltip(chip, 'Which steps get this guideline');
}
async function setUsedIn(name, ids) {
  const r = await api.call('guideline_steps_set', { name, steps: ids });
  say(r);
  if (!r.ok) return;
  await refreshGlobals();
  paintPadView();
}
function paintNewUsed() {
  $('#pad-new-used').hidden = !GP.making;
  $('#pad-new-used').replaceChildren(GP.making ? usedInChip(GP.newSteps, pickNewSteps, 'new') : '');
}
const pickNewSteps = (ids) => { GP.newSteps = ids; paintNewUsed(); };

function paintPad() {
  paintPadView();
  followLintCards();
}

function paintGlobals() {
  const globals = GP.list || [];
  foldSum('notepads', globals.length ? plural(globals.length, 'guideline') : '', true, globals.length);
  paintRulesSide();
  if (S.layout?.groups.some((g) => g.active === 'rules')) Tabs.repaint('rules');
}

function paintRulesSide() {
  const lint = GP.rules?.lint?.rules.length || 0;
  const lintRow = { id: 'lint', label: 'Lint rules', icon: 'gavel', title: `${plural(lint, 'lint rule')}: each in your words, its language and the linter rule it maps to`,
    trailing: lint ? M3.countBadge({ count: lint, role: 'neutral', label: plural(lint, 'lint rule') }) : null };
  const usedIn = (n) => GP.map[n.title] && h('span', { class: 'max-w-32 truncate text-label-small text-on-surface-variant', 'data-used-in-side': n.title, text: usedInWords(GP.map[n.title]) });
  const pads = (GP.list || []).map((n) => ({ id: GLOBAL + n.name, label: n.title, icon: n.kind === 'html' ? 'html' : 'description', trailing: usedIn(n),
    title: `${n.name}: shared by every task${n.rules ? ` · ${plural(n.rules, 'rule')}` : ''} · used in ${usedInWords(GP.map[n.title]).toLowerCase()}` }));
  sideList($('#grp-notepads'), { label: 'Guidelines', selected: S.view === 'rules' ? 'lint' : S.view === 'pad' ? S.padId : null,
    onPick: (id) => { if (id === 'lint') return openRules(); GP.shown = null; showPad(id); },
    items: [...pads, lintRow].sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' })),
    empty: GP.list ? h('div', { class: 'side-empty', title: GP.folder, text: 'No guidelines yet.' }) : null });
}

const lintCards = () => waitingCards().filter((c) => c.kind === 'lint-rule' && !c.invalid);
function followLintCards() {
  const key = lintCards().map((c) => `${c.id}.${c.version}`).join();
  if (key === GP.cards) return;
  GP.cards = key;
  refreshGlobals();
}

async function refreshGlobals() {
  const [list, rules, repo, cat] = await Promise.all([api.call('notepads_list', {}), api.call('rules_show', {}), api.call('lint_repo', {}), api.call('steps_catalog', {})]);
  Panes.said('notepads', list.error);
  GP.steps = (cat.steps || []).filter((r) => !r.removed && r.step.kind !== 'app').map((r) => r.step);
  GP.map = cat.guideline_steps || {};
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
    link.classList.add('-ml-3', 'block!', 'max-w-full', 'truncate', 'leading-7!');
    return M3.tooltip(link, r.notepad);
  };
  host.replaceChildren(h('div', { class: 'flex flex-col gap-6 p-6 pb-24 font-sans' },
    problems.length ? h('section', { class: 'flex flex-col gap-2', 'aria-label': 'Not checked' }, M3.header({ title: 'Not checked' }),
      h('ul', { class: 'm-0 flex flex-col gap-1 pl-8 text-body-medium text-warn-icon' }, problems.map((p) => h('li', { text: p })))) : null,
    lintSection(GP.rules?.lint),
    !GP.rules ? null : h('section', { class: 'flex flex-col gap-2', 'aria-label': 'Guideline rules' }, M3.header({ title: 'Guideline rules', size: 'medium' }),
      !rules.length ? quietLine('No rules yet: a guideline line that ends in a check: tag is one.')
        : h('div', { class: 'flex flex-col' }, ruleLine(['Rule', 'What it says', 'Guideline', 'Checker', 'Checks', 'When', 'Level'], 'h-8 text-label-medium-emphasized text-on-surface-variant'),
          rules.map((r) => withId(ruleLine([r.id, M3.tooltip(h('span', { text: r.words }), r.words), notepad(r),
            [r.check, ...(r.args || [])].join(' ') + (r.langs ? ` (${r.langs.join(', ')})` : ''), r.target, [r.when].flat().join(', '), levelChip(r)],
          'h-10 border-0 border-b border-solid border-outline-variant text-body-medium text-on-surface'), null, { 'data-rule': r.id }))))));
}
const RULE_COLUMNS = ['w-12 shrink-0 font-mono', 'min-w-64 flex-1', 'w-36 min-w-0', 'w-44 min-w-0 font-mono', 'w-28 min-w-0', 'w-28 min-w-0', 'w-32 shrink-0'];
function levelChip(r) {
  const pick = async (level) => {
    const said = await api.call('rule_level', { rule: r.id, level });
    status(said.status, said.ok ? 'ok' : 'bad');
    if (said.ok) await refreshGlobals();
  };
  const levels = Object.entries({ block: 'Blocks', warn: 'Warns', ...(r.enforce ? { off: 'Off' } : {}) });
  return withId(M3.filterChip({ label: Object.fromEntries(levels)[r.level] || 'Warns', selected: r.level === 'block',
    menu: () => levels.map(([value, label]) => ({ label, value, selected: value === r.level, onClick: () => pick(value) })) }), null, { 'data-level': r.id });
}
const ruleLine = (cells, cls) => h('div', { class: `flex items-center gap-4 px-3 ${cls}` },
  cells.map((c, i) => h('span', { class: `${RULE_COLUMNS[i]} truncate` }, c)));
function warnBanner(text) {
  return h('div', { 'data-role': 'warn', class: 'flex min-h-10 w-full items-center gap-3 rounded-medium border border-warn-container bg-warn-container/40 px-4 py-2 text-body-medium text-on-warn-container' },
    M3.icon('warning', { size: 18, cls: 'text-warn-icon' }), h('span', { class: 'flex-1', text }));
}
function lintSection(lint) {
  if (!lint) return null;
  const rules = lint.rules || [], warnings = lint.problems || [];
  const row = (r, lang, e) => {
    const el = M3.ruleRow({ rule: r.words, language: languageName(lang), maps: lintMaps(e) });
    el.dataset.lint = el.title = r.id;
    el.append(h('span', { class: 'w-32 shrink-0' }, levelChip(r)));
    return el;
  };
  const scopes = [...new Set(rules.map((r) => r.scope || 'global'))].sort((a, b) => (b === 'global') - (a === 'global') || a.localeCompare(b));
  const group = (scope) => h('div', { class: 'flex flex-col', 'data-scope': scope }, M3.header({ title: scopeName(scope), level: 3 }),
    rules.filter((r) => (r.scope || 'global') === scope).flatMap((r) => Object.entries(r.enforce || {}).map(([lang, e]) => row(r, lang, e))));
  const busy = GP.checking ? [h('span', { class: 'lint-checking text-body-medium text-on-surface-variant', role: 'status', text: 'Checking…' })] : [];
  return h('section', { class: 'lint-rules flex flex-col gap-2', 'aria-label': 'Lint' }, M3.header({ title: 'Lint', size: 'medium', actions: busy }),
    rules.length ? h('div', { class: 'flex flex-col' },
      h('div', { class: 'flex h-8 items-center gap-4 px-3 text-label-medium-emphasized text-on-surface-variant' }, h('span', { class: 'flex-1', text: 'Rule' }), h('span', { class: 'w-32', text: 'Language' }), h('span', { class: 'w-56', text: 'Maps to' }), h('span', { class: 'w-32', text: 'Level' })),
      scopes.map(group))
      : quietLine('No lint rules yet: a card asks you before a new one is kept.'),
    S.st ? lintCards().map(rulePinned) : null,
    warnings.length ? h('div', { class: 'lint-warnings flex flex-col gap-2' }, warnings.map(warnBanner)) : null,
    repoSection(GP.repoCheck));
}

async function checkWholeRepo() {
  GP.checking = true;
  Tabs.repaint('rules');
  const r = await api.call('lint_repo', { run: true, report: true });
  GP.checking = false;
  if (r.error) status(r.error, 'err');
  else GP.repoCheck = r;
  Tabs.repaint('rules');
  if (r.report?.ok) {
    TD.key = '';
    await refreshTaskDocs();
    status('Your lint report was added to the task\'s Docs', 'ok', { action: 'Open', ms: 8000, onAction: () => openDoc(r.report.id) });
  } else if (r.report) status(r.report.status, 'err');
}

function repoSection(check) {
  if (!check?.repos?.length) return null;
  const at = check.at ? ` · ${new Date(check.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : '';
  const finding = (repo, f) => {
    const path = repo.folder && repo.folder !== '.' ? `${repo.folder}/${f.path}` : f.path, where = `${f.path}:${f.lines[0]}`;
    const el = ruleLine([f.rule, M3.tooltip(h('span', { text: f.what }), f.what), where], 'h-10 cursor-pointer border-0 border-b border-solid border-outline-variant text-body-medium text-on-surface');
    el.dataset.finding = where;
    el.title = `Open ${path} at line ${f.lines[0]}`;
    el.addEventListener('click', (e) => openFile(path, f.lines[0], null, howOpened(e)));
    return el;
  };
  const said = (r) => `${repoName(r)}: ${r.findings.length ? plural(r.findings.length, 'finding') : r.missing.length ? 'not all checked' : 'passed'} in ${plural(r.files, 'file')}`
    + (r.rules.length ? ` · rules ${r.rules.join(', ')}` : r.missing.length ? '' : ' · no lint rule holds here');
  const missing = check.repos.flatMap((r) => r.missing);
  return h('section', { class: 'lint-repo flex flex-col gap-2', 'aria-label': 'Whole repo check' }, M3.header({ title: `Whole repo check${at}`, level: 3 }),
    missing.length ? h('div', { class: 'lint-missing flex flex-col gap-2' }, missing.map(warnBanner)) : null,
    check.repos.map((r) => h('div', { class: 'flex flex-col gap-1', 'data-repo': repoName(r) }, quietLine(said(r)),
      r.findings.length ? h('div', { class: 'flex flex-col' }, r.findings.slice(0, 200).map((f) => finding(r, f))) : null,
      r.findings.length > 200 ? quietLine(`…and ${r.findings.length - 200} more.`) : null)));
}
const repoName = (r) => r.repo.split('/').pop();
const CHECKING = M3.loadingIndicator({ size: 24, label: 'Checking' });
Tabs.action({ id: 'lint-repo', kind: 'rules', place: 'float', group: 'check', order: 10, icon: () => (GP.checking ? CHECKING : 'fact_check'), when: () => !!GP.rules?.lint, disabled: () => GP.checking || !S.st, run: checkWholeRepo,
  title: () => (GP.checking ? 'Checking…' : 'Run a lint check: every lint rule over all files of each repository of this task, not only the changed lines') });
Tabs.register('rules', { view: 'rules', glyph: 'gavel', name: () => 'Rules', title: () => 'The lint rules and every rule of the guidelines', icon: () => Files.icon('list'), paint: (t, { host }) => paintRulesTab(host) });
const openRules = () => Tabs.open({ kind: 'rules', key: 'rules' });

async function readGlobal(name) {
  if (GP.reading === name) return;
  GP.reading = name;
  const r = await api.call('notepad_read', { name });
  GP.reading = null;
  GP.shown = r.error ? { name, error: r.error } : { name, kind: r.kind, text: r.text };
  paintPadView();
}

function padShown() {
  const pad = S.st?.pad || [], words = S.st?.words || [], name = globalName(S.padId);
  if (name) return { id: S.padId, global: name, title: globalTitle(name), by: 'you' };
  if (S.padId === 'words' && words.length) return { id: 'words' };
  return pad.find((e) => e.id === S.padId) || pad.at(-1) || (words.length ? { id: 'words' } : null);
}

const pageNav = (path, text) => ({ pages: [{ path, text, hash: '' }], at: 0, read: (to) => api.call('doc_read', { path: to }) });
function pageAt(dir, rel) {
  const out = rel.startsWith('/') || !dir ? [] : dir.split('/');
  for (const part of rel.split('/')) if (part === '..') out.pop(); else if (part && part !== '.') out.push(part);
  return out.join('/');
}
function pageSource(text) {
  const v = cssHex;
  return `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="${new URL('tailwind.css', location.href)}"><style>html{color-scheme:dark}body{margin:0;color:${v('text')};font:500 15px/24px ${getComputedStyle(document.body).fontFamily}}`
    + `h1,h2,h3,h4{font-size:16px;font-weight:700}h1,h2,h3,h4,b,strong,th{color:${v('text')}}a{color:${v('accent-text')}}table{border-collapse:collapse}th,td{border:1px solid ${v('edge')};padding:4px 10px;text-align:left}`
    + `::highlight(cm-quote){text-decoration:underline 2px ${v('accent-text')};text-underline-offset:3px}.cm-qmark{display:inline-block;margin-left:2px;padding:0 4px;border-radius:4px;background:${v('band')};color:${v('accent-text')};font-size:12px;font-weight:600;line-height:16px;cursor:pointer;user-select:none}.cm-qmark::after{content:attr(data-n)}`
    + `::highlight(fv-hit){background-color:${v('color-primary')}4d}::highlight(fv-cur){background-color:${v('color-primary')};color:${v('color-on-primary')}}[data-lit]{background-color:${v('color-primary')}38;box-shadow:-3px 0 0 ${v('color-primary')}}</style>${text}`;
}
function findInFrame(frame) {
  const group = () => G.get(frame.closest('.egroup')?.dataset.group);
  frame.addEventListener('load', () => {
    S.finds?.pad.run();
    group()?.pageFind?.run();
    frame.contentDocument?.addEventListener('keydown', (e) => {
      if (commandOf(e)?.[2] !== 'find') return;
      if (group() && group().id !== S.layout.focus) setLayout({ ...S.layout, focus: group().id });
      onKey(e);
    });
  });
}
function htmlFrame(text) {
  const frame = h('iframe', { class: 'pad-html', sandbox: 'allow-same-origin', title: 'The guideline as HTML: shown only, nothing in it runs' });
  findInFrame(frame);
  frame.srcdoc = pageSource(text);
  return frame;
}
function scrollToHash(doc, id) {
  if (!doc) return;
  const to = id && (doc.getElementById(id) || doc.getElementsByName(id)[0]);
  if (to) to.scrollIntoView();
  else doc.scrollingElement?.scrollTo(0, 0);
}
function pickWords(frame, onPick) {
  const sel = frame.contentDocument.getSelection(), words = String(sel).trim();
  if (!words || !sel.rangeCount) return null;
  const r = sel.getRangeAt(0).getBoundingClientRect(), f = frame.getBoundingClientRect();
  return onPick(words, { left: f.left + r.left, top: f.top + r.top, right: f.left + r.right, bottom: f.top + r.bottom, width: r.width, height: r.height });
}
function htmlPage(nav, onPick = null) {
  const page = () => nav.pages[nav.at];
  const home = () => page().path === nav.pages[0].path;
  const frame = h('iframe', { class: 'pad-html', sandbox: 'allow-same-origin', title: onPick ? 'The doc as a web page: nothing in it runs; select text to comment' : 'The doc as a web page: nothing in it runs' });
  const back = M3.iconButton({ icon: 'arrow_back', label: 'Back (alt+left)', onClick: () => step(-1) });
  const ahead = M3.iconButton({ icon: 'arrow_forward', label: 'Forward (alt+right)', onClick: () => step(1) });
  const where = h('span', { class: 'min-w-0 truncate font-mono text-label-medium text-on-surface-variant' });
  const bar = h('div', { class: 'flex shrink-0 items-center gap-1 pb-1', role: 'toolbar', 'aria-label': 'Page history' }, back, ahead, where);
  const scroll = () => scrollToHash(frame.contentDocument, page().hash);
  const show = (was) => {
    bar.hidden = nav.pages.length < 2;
    back.disabled = nav.at === 0;
    ahead.disabled = nav.at === nav.pages.length - 1;
    where.textContent = `${page().path}${page().hash ? `#${page().hash}` : ''}`;
    frame.toggleAttribute('data-away', !home());
    if (was?.text === page().text) return scroll();
    frame.srcdoc = pageSource(page().text);
    return null;
  };
  const step = (by) => {
    const was = page();
    if (!nav.pages[nav.at + by]) return;
    nav.at += by;
    show(was);
  };
  const go = (entry) => {
    const was = page();
    nav.pages = [...nav.pages.slice(0, nav.at + 1), entry];
    nav.at += 1;
    show(was);
  };
  async function follow(href) {
    const [file, hash = ''] = href.split('#');
    if (/^[a-z][\w+.-]*:/i.test(href)) return api.open(href);
    if (!file) return go({ ...page(), hash });
    const path = pageAt(page().path.slice(0, Math.max(0, page().path.lastIndexOf('/'))), file);
    if (!/\.html?$/i.test(path)) return openLink(path);
    const r = await nav.read(path);
    return (r?.text ?? null) !== null ? go({ path, text: r.text, hash }) : status(r?.error || `${path} could not be read.`, 'bad');
  }
  findInFrame(frame);
  frame.addEventListener('load', () => {
    const doc = frame.contentDocument;
    scroll();
    doc.addEventListener('click', (e) => {
      const a = e.target.closest?.('a[href]');
      if (!a) return;
      e.preventDefault();
      follow(a.getAttribute('href'));
    });
    doc.addEventListener('keydown', (e) => { if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); step(e.key === 'ArrowLeft' ? -1 : 1); } });
    doc.addEventListener('mouseup', (e) => {
      if (e.button === 3 || e.button === 4) return step(e.button === 3 ? -1 : 1);
      return onPick && home() ? pickWords(frame, onPick) : null;
    });
  });
  show();
  return h('div', { class: 'pad-html-page flex min-h-0 flex-1 flex-col' }, bar, frame);
}

function paintPadView() {
  const words = S.st?.words || [], cell = (t) => String(t).replaceAll('|', '/'), e = padShown();
  S.padId = e ? e.id : null;
  if (e?.global && GP.shown?.name !== e.global) readGlobal(e.global);
  const g = e?.global && GP.shown?.name === e.global ? GP.shown : null;
  const usedRow = () => h('div', { class: 'flex pb-2' }, usedInChip(GP.map[e.title] || [], (ids) => setUsedIn(e.global, ids), 'page'));
  const padFresh = keyed($('#pad-body'), [e?.global ? [e.id, g, GP.map[e.title] || null, GP.steps.map((s) => s.name)] : e, e?.id === 'words' ? words : null], () => (!e
    ? h('div', { class: 'empty', text: 'Nothing here yet. Add a note with +, or pin one from the chat.' })
    : e.global ? (!g ? null : g.error ? h('div', { class: 'empty', text: g.error })
      : g.kind === 'html' ? [usedRow(), htmlFrame(g.text)]
        : h('div', { class: 'pad-entry open', 'data-entry': e.id }, titleLine(e.title, (to) => renameGlobal(e.global, to), false), usedRow(),
          h('div', { class: 'pad-text md fv-md' }, g.text.trim() ? md(g.text) : h('p', { class: 'quiet', text: 'This guideline is empty: the pencil writes it.' }))))
      : e.id === 'words' ? h('div', { class: 'pad-entry open', 'data-entry': 'words' },
        h('div', { class: 'pad-text md' }, md(`| Word | What it means in this task |\n|---|---|\n${words.map((w) => `| ${cell(w.term)} | ${cell(w.meaning)} |`).join('\n')}`)))
        : h('div', { class: 'pad-entry open', 'data-entry': e.id }, titleLine(e.title, (to) => renameNote(e, to), false),
          h('div', { class: 'pad-text md' }, md(e.text), e.files?.length ? thumbs(e.files) : null))));
  if (padFresh) S.finds?.pad.run();
  const naming = GP.naming === e?.id && $('#pad-body .title-line input');
  if (naming) { GP.naming = null; naming.select(); }
  if (S.view === 'pad') paintSuggest();
  paintRulesSide();
  Tabs.paint();
}

async function renameNote(e, title) {
  const r = await api.call('pad_edit', { id: e.id, title, text: e.text });
  say(r);
  if (r.ok) refreshState(true);
}
async function renameGlobal(name, title) {
  const r = await api.call('notepad_rename', { name, to: `${title}.${name.split('.').pop()}` });
  say(r);
  if (!r.ok) return;
  const edited = Layout.groupOf(S.layout, `note-edit:${GLOBAL}${name}`);
  if (edited) setLayout(Layout.close(S.layout, edited.id, `note-edit:${GLOBAL}${name}`));
  Tabs.close(`note:${GLOBAL}${name}`);
  GP.shown = null;
  await refreshGlobals();
  showPad(GLOBAL + r.name);
}
const noteRenamer = (id) => (globalName(id) ? (to) => renameGlobal(globalName(id), to) : (to) => { const e = S.st?.pad?.find((x) => x.id === id); if (e) renameNote(e, to); });
function renameFromList(id) {
  GP.naming = id;
  showPad(id);
  requestAnimationFrame(() => paintPadView());
}

function showPad(id, how = null) {
  const shown = id || padShown()?.id;
  if (!shown) { go('pad'); return; }
  const tab = { kind: 'note', key: `note:${shown}`, id: shown };
  if (how) openClicked(tab, how); else openTab(tab);
}

function padTip(id) {
  const name = globalName(id), e = !name && S.st?.pad?.find((x) => x.id === id);
  if (name) return `${name}: a guideline, shared by every task`;
  return e ? `${e.title}\n${e.by} · ${hm(e.at)}${e.source ? ' · pinned from the chat' : ''}${e.edited ? ` · changed ${hm(e.edited)}` : ''}` : noteTitle(id);
}
const padName = (id) => (globalName(id) ? globalTitle(globalName(id)) : noteTitle(id));
Tabs.register('note', { text: () => { const e = padShown(); return e && e.id !== 'words' ? padText(e) : null; }, name: (t) => padName(t.id), title: (t) => padTip(t.id),
  icon: (t) => Files.iconFor(globalName(t.id) || 'note.md'), reveal: (t) => setLayout({ ...S.layout, activity: globalName(t.id) ? 'rules' : 'notes', sideOpen: true }) });

const padActs = () => { const e = padShown(); return !!e && e.id !== 'words'; };
const padText = (e) => (e.global ? (GP.shown?.name === e.global ? GP.shown.text ?? '' : '') : e.text);
Tabs.action({ id: 'note-edit-spot', kind: 'note', place: 'edit', when: padActs,
  disabled: () => { const e = padShown(); return !!e?.global && !(GP.shown?.name === e.global && !GP.shown.error); },
  edit: () => ({ id: 'note', label: 'Edit this guideline', editing: false, onEdit: () => editPad(padShown().id) }) });

const PAD_NEW = 'note-new', newPadName = (t) => (t.id === 'guideline' ? 'New guideline' : 'New note');
const newPadTyped = () => !!S.padText && !!($('#pad-new-title').value.trim() || S.padText.value.trim() || S.padFiles.length);
Tabs.register(PAD_NEW, { view: 'pad-new', page: '#view-pad-new', glyph: 'note_add', name: newPadName, title: newPadName, icon: () => Files.iconFor('note.md'),
  paint: (t) => { if (!S.padText) startPadNew(t.id === 'guideline'); }, dirty: newPadTyped, save: () => savePad(),
  reveal: (t) => setLayout({ ...S.layout, activity: t.id === 'guideline' ? 'rules' : 'notes', sideOpen: true }) });
Tabs.action({ id: 'note-new-spot', kind: PAD_NEW, place: 'edit',
  edit: () => ({ id: 'note', label: 'Edit this guideline', editing: true, saveTitle: 'Save (ctrl+s)', onSave: () => savePad(),
    menu: [{ value: 'note-discard', icon: 'undo', label: 'Discard', onClick: () => togglePadNew(false) }] }) });

const editPad = (id) => openTab({ kind: 'note-edit', key: `note-edit:${id}`, id });
async function readPadEdit(t) {
  const name = globalName(t.id), r = name ? await api.call('notepad_read', { name }) : { text: S.st?.pad?.find((e) => e.id === t.id)?.text };
  if ((r.text ?? null) === null) return { r: { error: r.error || 'This is not there any more.' } };
  return { editable: true, r: { name: padName(t.id), path: name || `${t.id}.md`, text: r.text, size: new Blob([r.text]).size, lines: r.text.split('\n').length, prose: !name?.endsWith('.html') } };
}
async function writePad(t, text) {
  const name = globalName(t.id), r = name ? await api.call('notepad_write', { name, text }) : await api.call('pad_edit', { id: t.id, text });
  if (!r.ok) return { error: r.error || r.status };
  status(r.status, 'ok');
  if (!name) { await refreshState(true); return r; }
  GP.shown = null;
  await refreshGlobals();
  paintPadView();
  return { ...r, text: (await api.call('notepad_read', { name })).text };
}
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
  paint: (t, at) => paintFileTab(t, at), head: (t) => titleLine(padName(t.id), noteRenamer(t.id)), read: readPadEdit, write: writePad, changed: checkPadEdit, reveal: (t) => setLayout({ ...S.layout, activity: globalName(t.id) ? 'rules' : 'notes', sideOpen: true }) });
const askRemovePad = (id) => { const name = globalName(id);
  confirmDelete(padName(id), name ? 'It goes to ai_sloth\'s backups folder, out of the guidelines folder; nothing is erased.' : 'It goes to ai_sloth\'s backups folder; nothing is erased.', () => removePad(name ? { id, global: name } : { id }), 'note'); };
function discardPad(t) {
  drop(t.key);
  const at = Layout.groupOf(S.layout, t.key);
  if (at) setLayout(Layout.close(S.layout, at.id, t.key));
  showPad(t.id);
}
Tabs.action({ id: 'note-file-spot', kind: 'note-edit', place: 'edit',
  edit: (t, gid) => ({ id: 'note', label: 'Edit this guideline', editing: true, saveTitle: 'Save (ctrl+s)', onSave: () => save(false, gid),
    menu: [{ value: 'note-discard', icon: 'undo', label: 'Discard', onClick: () => discardPad(t) },
      'divider', { value: 'note-delete', icon: 'delete', label: 'Delete', onClick: () => askRemovePad(t.id) }] }) });

async function removePad(e) {
  const r = e.global ? await api.call('notepad_remove', { name: e.global }) : await api.call('pad_remove', { id: e.id });
  say(r);
  const edited = r.ok && Layout.groupOf(S.layout, `note-edit:${e.id}`);
  if (edited) setLayout(Layout.close(S.layout, edited.id, `note-edit:${e.id}`));
  if (!e.global) { paintPadView(); await refreshState(true); return; }
  if (r.ok) { S.padId = null; GP.shown = null; Tabs.close(`note:${e.id}`); }
  await refreshGlobals();
}

async function pinNote(at) {
  const row = S.rows.find((r) => r.it.type === 'note' && r.it.at === at), kept = row && S.st.pad.find((e) => e.title === row.it.title);
  if (kept) return openDoc(kept.id);
  if (!row) return null;
  const text = [row.it.body, row.it.blocks?.text].filter(Boolean).join('\n\n');
  const r = await api.call('pad_add', { title: row.it.title, text: text.replace(/\[([^\]]+)\]\(term:\d+\)/g, '$1') });
  say(r);
  if (!r.ok) return null;
  TD.key = '';
  await Promise.all([refreshState(true), refreshTaskDocs()]);
  return r.id && openDoc(r.id);
}

function togglePadNew(show, makeGlobal = false) {
  const at = Layout.groupOf(S.layout, PAD_NEW);
  if (show && at) { showTab(PAD_NEW, at.id); return; }
  S.padText?.dispose();
  S.padText = null;
  if (at) setLayout(Layout.close(S.layout, at.id, PAD_NEW));
  if (!show) return;
  openTab({ kind: PAD_NEW, key: PAD_NEW, id: makeGlobal ? 'guideline' : 'note' });
  if (makeGlobal) $('#pad-new-title').focus();
}

function startPadNew(makeGlobal) {
  GP.making = makeGlobal;
  const title = $('#pad-new-title'), named = GP.making ? 'Name: letters, digits, spaces, - and _' : 'Title (optional)';
  $('#pad-new-kind').hidden = !GP.making;
  $('#pad-new-kind').value = 'md';
  $('#pad-attach').hidden = GP.making;
  title.placeholder = GP.making ? 'e.g. Review checklist' : 'Untitled note';
  title.setAttribute('aria-label', named);
  title.closest('label').firstChild.textContent = named;
  title.value = '';
  S.padText = Editor.writer($('#pad-new-text'), '', { label: 'Text', focus: !GP.making,
    placeholder: GP.making ? 'Guidelines and anything every task should follow: Markdown, or HTML when the kind is .html.' : 'Write or paste anything here: text, markdown, pictures, files.',
    onChange: () => $('#pad-new-text').dispatchEvent(new Event('input')), onSave: () => savePad(), onRevert: () => Tabs.close(PAD_NEW) });
  $('#pad-error').textContent = '';
  S.padFiles = [];
  paintPadFiles();
  GP.newSteps = [];
  paintNewUsed();
}

function paintPadFiles() {
  $('#pad-files').replaceChildren(...S.padFiles.map((f) => M3.inputChip({ label: f.name, icon: f.kind === 'image' ? 'image' : 'description', detail: Files.humanSize(f.size),
    onRemove: () => { S.padFiles = S.padFiles.filter((x) => x !== f); api.removeAttachment(f.path); paintPadFiles(); } })));
}

function buildPadBox() {
  const field = (id, options, attrs) => { const f = M3.textField(options); withId(f.input, id, attrs); return f; };
  const pick = M3.filePicker({ onPick: padTakeFiles });
  $('#pad-box').replaceChildren(h('div', { class: 'pad-name flex items-end gap-2' }, withId(field('pad-new-title', { label: 'Title (optional)', variant: 'heading' }), null, { class: 'flex-1' }),
      withId(M3.dropdown({ variant: 'outlined', label: 'Kind of guideline', options: [['md', '.md: Markdown'], ['html', '.html: HTML']] }), 'pad-new-kind')),
    h('div', { id: 'pad-new-text', class: 'box-border min-h-64 flex-1 overflow-hidden' }),
    h('div', { class: 'flex flex-wrap items-center gap-2 border-0 border-t border-solid border-outline-variant pt-3' }, h('div', { id: 'pad-files', class: 'contents' }),
      M3.tooltip(withId(M3.assistChip({ label: 'Attach', icon: 'attach_file', onClick: () => pick.click() }), 'pad-attach'), 'Attach pictures or files (or paste them)'), pick,
      h('span', { id: 'pad-new-used' })),
    h('div', { id: 'pad-foot', class: 'flex items-center justify-end gap-2 border-0 border-t border-solid border-outline-variant pt-4' },
      h('span', { id: 'pad-error', class: 'fv-said-line bad', role: 'alert' })));
}

async function padTakeFiles(files) {
  for (const f of files) {
    const saved = await saveFile(f);
    if (saved?.error) $('#pad-error').textContent = saved.error;
    else S.padFiles.push({ ...saved, size: f.size });
  }
  paintPadFiles();
}

async function savePad() {
  const title = $('#pad-new-title').value, text = S.padText.value, made = GP.making, steps = GP.newSteps;
  const r = made ? await api.call('notepad_new', { name: `${title.trim()}.${$('#pad-new-kind').value}`, text })
    : await api.call('pad_add', { title, text, files: S.padFiles.map(({ path: p, name: n, kind }) => ({ path: p, name: n, kind })) });
  if (!r.ok) { $('#pad-error').textContent = r.error || r.status; return; }
  S.padFiles = [];
  togglePadNew(false);
  status(r.status, 'ok');
  if (made) {
    GP.shown = null;
    if (steps.length) say(await api.call('guideline_steps_set', { name: r.name, steps }));
    await refreshGlobals();
    showPad(GLOBAL + r.name);
    return;
  }
  await refreshState(true);
  showPad(r.id);
}

function wirePad() {
  buildPadBox();
  $('#grp-notepads').addEventListener('contextmenu', (e) => {
    const row = e.target.closest('[data-id]'), name = row && globalName(row.dataset.id);
    const html = GP.list?.find((n) => n.name === name)?.kind === 'html';
    if (name) rowMenu(e, row, `Actions on ${globalTitle(name)}`, [!html && { value: 'rename', label: 'Rename', icon: 'edit', onClick: () => renameFromList(row.dataset.id) },
      { value: 'delete', label: 'Delete', icon: 'delete', onClick: () => askRemovePad(row.dataset.id) }].filter(Boolean));
  });
  $('#activity [data-id="rules"]').addEventListener('click', refreshGlobals);
  $('#pad-box').addEventListener('submit', (e) => { e.preventDefault(); savePad(); });
  $('#pad-new-title').addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); $('#pad-box').requestSubmit(); } });
  let checking = 0;
  const check = async () => {
    Tabs.paint();
    const name = GP.making && `${$('#pad-new-title').value.trim()}.${$('#pad-new-kind').value}`;
    if (!name) return;
    const asked = ++checking, r = await api.call('notepad_check', { name, text: S.padText?.value ?? '' });
    if (asked === checking && S.padText) $('#pad-error').textContent = (r.problems || []).join(' ');
  };
  let wait;
  for (const el of [$('#pad-new-text'), $('#pad-new-title')]) el.addEventListener('input', () => { clearTimeout(wait); wait = setTimeout(check, 400); });
  $('#pad-new-text').addEventListener('paste', (e) => {
    if (GP.making) return;
    const files = pastedFiles(e.clipboardData);
    if (files.length) { e.preventDefault(); e.stopPropagation(); padTakeFiles(files); }
  }, true);
  Panes.reloads('notepads', refreshGlobals);
  refreshGlobals();
}
