'use strict';

const SR = { q: '', rep: '', case: false, word: false, regex: false, include: '', exclude: '', replacing: false, at: null, res: null, folded: {}, gone: new Set(),
  timer: 0, asked: 0, editors: new Set() };

function searchPanel() {
  const panel = $('#search-panel');
  const input = (cls, label) => h('input', { class: `sr-in ${cls} m-0 min-w-0 flex-1 border-0 bg-transparent p-0 font-mono text-code text-on-surface outline-none`, type: 'text', spellcheck: 'false', autocomplete: 'off', 'aria-label': label });
  const box = (label, ...kids) => h('label', { class: 'flex h-8 shrink-0 items-center gap-2 rounded-medium bg-surface-container-high px-3 text-label-medium text-on-surface-variant outline-primary focus-within:outline-2' }, label, ...kids);
  // a new question brings back what was dismissed; the same one asked again (after a replace) keeps it away
  const run = (now) => { SR.gone.clear(); clearTimeout(SR.timer); SR.timer = setTimeout(runSearch, now ? 0 : 300); };
  const field = M3.searchField({ onChange: ({ text, matchCase, wholeWord, regex }) => {
    const typed = text !== SR.q;
    Object.assign(SR, { q: text, case: matchCase, word: wholeWord, regex });
    run(!typed);
  } });
  field.input.classList.add('sr-in', 'sr-q');
  ['case', 'word', 'regex'].forEach((opt, i) => { field.querySelectorAll('button')[i].dataset.opt = opt; });
  const twist = withId(M3.iconButton({ icon: 'find_replace', label: 'Toggle Replace', variant: 'quiet', toggle: true }), null, { class: 'sr-twist', 'aria-expanded': 'false' });
  field.append(twist);
  const all = withId(M3.iconButton({ icon: 'done_all', label: 'Replace All', disabled: true }), null, { class: 'sr-all' });
  const replaceRow = withId(box('Replace', input('sr-rep', 'Replace'), all), null, { class: 'sr-rep-row pr-1', hidden: '' });
  const open = withId(M3.button({ label: 'Open in editor', variant: 'text', size: 28 }), null, { class: 'sr-open' });
  // as VS Code's "…": the include and exclude boxes stay folded until asked for, and stay as the user left them
  const details = h('div', { class: 'sr-details flex flex-col gap-2', hidden: !prefs.searchDetails }, box('Include', input('sr-inc', 'Files to include')), box('Exclude', input('sr-exc', 'Files to exclude')));
  const more = withId(M3.iconButton({ icon: 'more_horiz', label: 'Toggle Search Details', variant: 'quiet', toggle: true, selected: !!prefs.searchDetails,
    onClick: () => { prefs.searchDetails = !prefs.searchDetails; savePrefs(); details.hidden = !prefs.searchDetails; more.setAttribute('aria-expanded', String(!!prefs.searchDetails)); } }), null, { class: 'sr-more', 'aria-expanded': String(!!prefs.searchDetails) });
  const head = h('div', { class: 'sr-head sticky top-0 z-4 flex flex-col gap-2 bg-side px-2 pt-1 pb-2' }, field, replaceRow,
    h('div', { class: 'flex justify-end' }, more), details,
    h('div', { class: 'sr-message flex h-7 min-w-0 items-center gap-2 whitespace-nowrap text-label-medium text-on-surface-variant', hidden: true },
      h('span', { class: 'sr-said min-w-0 truncate', role: 'status' }), h('span', { class: 'flex-1' }), open));
  const results = h('div', { class: 'sr-results m-0', 'data-loads': 'results' });
  $('#side-head').append(h('span', { class: 'part-tools', 'data-part': 'search' }, Panes.tool('results', 'add')));
  Panes.reloads('results', runSearch);
  panel.replaceChildren(head, Tree.mount(results, { below: () => head.getBoundingClientRect().bottom }));
  panel.addEventListener('input', (e) => {
    const map = { 'sr-rep': 'rep', 'sr-inc': 'include', 'sr-exc': 'exclude' }, key = Object.keys(map).find((c) => e.target.classList.contains(c));
    if (!key) return;
    SR[map[key]] = e.target.value;
    if (key === 'sr-rep') paintResults(); else run();
  });
  panel.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('.sr-in')) { e.preventDefault(); if (e.target.classList.contains('sr-rep') && (e.ctrlKey || e.metaKey)) replaceAll(); else run(true); }
    if (e.key === 'Escape' && e.target.matches('.sr-in') && e.target.value) { e.stopPropagation(); e.target.value = ''; e.target.dispatchEvent(new Event('input', { bubbles: true })); }
  });
  panel.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b === twist) { SR.replacing = !SR.replacing; b.setAttribute('aria-expanded', String(SR.replacing)); replaceRow.hidden = !SR.replacing; return paintResults(); }
    if (b === all) return replaceAll();
    if (b === open) return openResults();
    const act = e.target.closest('[data-act]');
    if (act) {
      e.stopPropagation();
      const { path, line, start } = act.dataset;
      if (act.dataset.act === 'dismiss') { SR.gone.add(line ? `${path}:${line}:${start}` : path); return paintResults(); }
      return act.dataset.act === 'file' ? replaceIn(path) : replaceIn(path, Number(line), Number(start));
    }
    const file = e.target.closest('.sr-file');
    if (file) { SR.folded[file.dataset.path] = !SR.folded[file.dataset.path]; return paintResults(); }
    const hit = e.target.closest('.sr-hit');
    if (!hit) return null;
    SR.at = `${hit.dataset.path}:${hit.dataset.line}`;
    panel.querySelectorAll('.sr-hit.current').forEach((x) => x.classList.remove('current'));
    hit.classList.add('current');
    return openFile(hit.dataset.path, Number(hit.dataset.line));
  });
}

// Ctrl+Shift+F, as in VS Code: the Search part, its box selected.
function focusSearch() {
  if (!S.layout.sideOpen || S.layout.activity !== 'search') setLayout({ ...S.layout, activity: 'search', sideOpen: true });
  const q = $('#search-panel .sr-q');
  q.focus();
  q.select();
}

async function runSearch() {
  const asked = ++SR.asked;
  if (!SR.q) { SR.res = null; return paintResults(); }
  $('#search-panel .sr-said').textContent = 'Searching…';
  const r = await api.call('search', { query: SR.q, regex: SR.regex, case: SR.case, word: SR.word, include: SR.include, exclude: SR.exclude });
  if (asked !== SR.asked) return null;  // a newer search is on its way
  SR.res = r;
  return paintResults();
}

// One matching line: the words before, the match (struck through, the replacement after it, while replacing), the rest.
function hitLine(m, replacing = SR.replacing) {
  const out = [];
  let at = Math.min(m.text.length - m.text.trimStart().length, m.ranges[0]?.[0] ?? 0);  // the line's indent is not shown, as in VS Code
  for (const [a, b] of m.ranges) {
    out.push(m.text.slice(at, a), h('span', { class: replacing ? 'sr-match sr-old rounded-extra-small bg-fail-container text-on-fail-container line-through' : 'sr-match rounded-extra-small bg-warn-container font-bold text-on-warn-container', text: m.text.slice(a, b) }));
    if (replacing) out.push(h('span', { class: 'sr-new rounded-extra-small bg-success-container text-on-success-container', text: SR.rep }));
    at = b;
  }
  return [...out, m.text.slice(at)];
}
const hitKey = (path, m) => `${path}:${m.line}:${(m.start || 0) + m.ranges[0][0]}`;
const hits = (f) => f.matches.reduce((n, m) => n + m.ranges.length, 0);
// The results less what was dismissed, and what they count.
function shown() {
  const files = (SR.res?.results || []).filter((f) => !SR.gone.has(f.path)).map((f) => ({ ...f, matches: f.matches.filter((m) => !SR.gone.has(hitKey(f.path, m))) })).filter((f) => f.matches.length);
  return { files, count: files.reduce((n, f) => n + hits(f), 0) };
}
const resultsSaid = (r, { files, count }) => (count ? `${plural(count, 'result')} in ${plural(files.length, 'file')}${r.truncated ? ' (the first ones only)' : ''}` : 'No results found.');

// The matches in a file's editor while the file is among the results, marked as in the list (files.css .sr-mark).
const WORD_SEPARATORS = '`~!@#$%^&*()-=+[{]}\\|;:\'",.<>/?';  // Monaco's own, for Match Whole Word
function markMatches(ed) {
  const model = ed.getModel(), path = model?.uri.path.slice(1);
  let found = [];
  if (SR.q && SR.res?.results?.some((f) => f.path === path)) {
    try { found = model.findMatches(SR.q, false, SR.regex, SR.case, SR.word ? WORD_SEPARATORS : null, false); } catch { /* a pattern JavaScript cannot read: no marks */ }
  }
  ed.searchMarks ??= ed.createDecorationsCollection();
  ed.searchMarks.set(found.map((m) => ({ range: m.range, options: { inlineClassName: 'sr-mark' } })));
}

const tool = (glyph, label, data) => withId(M3.iconButton({ icon: glyph, label }), null, { class: 'sr-act', ...data });

function paintResults() {
  const r = SR.res, said = $('#search-panel .sr-said'), list = $('#search-panel .sr-results'), message = $('#search-panel .sr-message');
  const now = shown();
  $('#search-panel .sr-all').disabled = !now.count;
  for (const el of SR.editors) if (el.isConnected) paintEditor(el); else SR.editors.delete(el);
  if (SR.editors.size) Tabs.paint();  // its tab is named by what was searched
  for (const g of G.values()) if (g.code) markMatches(g.code);
  message.hidden = !r || !!r.error;
  $('#search-panel .sr-open').hidden = !now.count;
  Panes.said('results', r?.error);
  if (!r || r.error) { said.textContent = ''; list.replaceChildren(); return; }
  said.textContent = resultsSaid(r, now);
  const acts = (...kids) => h('span', { class: 'sr-acts hidden shrink-0 group-hover/row:flex group-focus-within/row:flex' }, kids);
  list.replaceChildren(...now.files.map((f) => {
    const name = f.path.split('/').pop(), dir = f.path.slice(0, -name.length - 1), open = !SR.folded[f.path];
    return h('div', { class: 'sr-group' },
      Tree.row(h('div', { class: 'sr-file group/row text-on-surface', role: 'button', tabindex: 0, 'data-path': f.path, title: f.path },
        Files.iconFor(name), h('span', { class: 'sr-name whitespace-nowrap text-label-large-emphasized', text: name }), h('span', { class: 'sr-dir min-w-0 flex-1 truncate text-label-small text-on-surface-variant', text: dir }),
        acts(SR.replacing && tool('find_replace', 'Replace All in this file', { 'data-act': 'file', 'data-path': f.path }), tool('close', 'Dismiss', { 'data-act': 'dismiss', 'data-path': f.path })),
        withId(M3.countBadge({ count: hits(f), role: 'neutral', label: plural(hits(f), 'result') }), null, { class: 'sr-count' })), 0, open),
      open && Tree.kids(h('div', {}, f.matches.map((m) => {
        const start = (m.start || 0) + m.ranges[0][0], current = SR.at === `${f.path}:${m.line}`;
        return Tree.row(h('div', { class: `sr-hit group/row text-on-surface-variant current:bg-primary-container current:text-on-primary-container${current ? ' current' : ''}`, role: 'button', tabindex: 0, 'data-path': f.path, 'data-line': m.line, title: `${f.path}:${m.line}` },
          h('span', { class: 'sr-n w-6 shrink-0 text-right text-label-small', text: String(m.line) }), h('span', { class: 'sr-text min-w-0 flex-1 truncate whitespace-pre font-mono text-code text-on-surface' }, hitLine(m)),
          acts(SR.replacing && tool('find_replace', 'Replace', { 'data-act': 'one', 'data-path': f.path, 'data-line': m.line, 'data-start': start }), tool('close', 'Dismiss', { 'data-act': 'dismiss', 'data-path': f.path, 'data-line': m.line, 'data-start': start }))), 1);
      })), 1));
  }));
}

// ---- the results in a tab, as VS Code's search editor: the query and its switches, the count, then each file and its
// matching lines with their numbers. mountResults(el) draws it in el (a tab's page) and keeps it fresh while el is on
// the page; a click on a line opens it.
function paintEditor(el) {
  const r = SR.res, now = shown(), flags = [SR.case && 'Match Case', SR.word && 'Whole Word', SR.regex && 'Regular Expression'].filter(Boolean);
  const dim = (text) => h('span', { class: 'text-label-medium text-on-surface-variant', text });
  el.replaceChildren(h('div', { class: 'sre h-full overflow-auto px-6 py-3 font-sans text-body-medium text-on-surface' },
    h('div', { class: 'flex flex-wrap items-center gap-2' }, dim('Search'), h('span', { class: 'whitespace-pre rounded-full bg-surface-container-high px-3 font-mono text-code leading-7', text: SR.q || '(nothing searched)' }),
      flags.length > 0 && dim(flags.join(' · ')), SR.include && dim(`including ${SR.include}`), SR.exclude && dim(`excluding ${SR.exclude}`)),
    h('div', { class: 'sre-said mt-2 mb-3 text-label-medium text-on-surface-variant', text: !r ? '' : r.error || resultsSaid(r, now) }),
    now.files.map((f) => h('div', { class: 'mb-3' },
      h('div', { class: 'flex h-7 items-center gap-2 text-label-large-emphasized' }, Files.iconFor(f.path.split('/').pop()), h('span', { text: f.path })),
      f.matches.map((m) => h('div', { class: 'sre-line state-layer flex h-7 cursor-pointer items-center whitespace-pre rounded-full text-on-surface-variant', role: 'button', tabindex: 0, 'data-path': f.path, 'data-line': m.line, title: `${f.path}:${m.line}` },
        h('span', { class: 'w-12 shrink-0 pr-3 text-right text-label-small', text: String(m.line) }), h('span', { class: 'min-w-0 truncate font-mono text-code' }, hitLine(m, false))))))));
}
function mountResults(el) {
  SR.editors.add(el);
  paintEditor(el);
  el.onclick = (e) => { const l = e.target.closest('.sre-line'); if (l) openFile(l.dataset.path, Number(l.dataset.line)); };
  el.onkeydown = (e) => { if (e.key === 'Enter' && e.target.matches('.sre-line')) e.target.click(); };
}
// "Open in editor": the results as a tab (layout.js kind "results"), named by what was searched, as VS Code's.
const openResults = () => Tabs.open({ kind: 'results', key: 'results' });
Tabs.register('results', { view: 'results', glyph: 'search', name: () => (SR.q ? `Search: ${SR.q}` : 'Search'), title: () => 'The search results', icon: () => Files.icon('magnifier'),
  paint: (t, { host }) => mountResults(host) });

// A replace goes to the file on disk, so a file open with edits not saved is left alone until those are saved.
async function replaceIn(path, line = null, start = null, again = true) {
  const key = `file:${path}`;
  if (isDirty(key)) return status(`Not replaced: ${path} has edits that are not saved. Save or close it first.`, 'bad');
  const r = await api.call('replace', { path, query: SR.q, replacement: SR.rep, regex: SR.regex, case: SR.case, word: SR.word, line, start });
  if (r.error) return status(`Not replaced: ${r.error}`, 'bad');
  const rt = D.open.get(key);
  if (rt?.model) await reloadFile({ path }, rt);  // the file open in a tab shows what is on disk now
  else drop(key);
  status(`✓ Replaced ${r.count} ${r.count === 1 ? 'match' : 'matches'} in ${path}.`, 'ok');
  return again ? runSearch() : null;
}
// What is still shown: a whole file at once, or, where some of its lines were dismissed, the shown matches one by one
// from its end (so the places of those before them do not move).
async function replaceAll() {
  const { files, count } = shown();
  if (!files.length || !confirm(`Replace ${count} ${count === 1 ? 'match' : 'matches'} in ${plural(files.length, 'file')} with "${SR.rep}"?`)) return;
  for (const f of files) {
    if (hits(SR.res.results.find((x) => x.path === f.path)) === hits(f)) await replaceIn(f.path, null, null, false);
    else for (const m of [...f.matches].reverse()) for (const [a] of [...m.ranges].reverse()) await replaceIn(f.path, m.line, (m.start || 0) + a, false);
  }
  runSearch();
}

const Search = { mountResults, openResults };
addEventListener('DOMContentLoaded', searchPanel);
