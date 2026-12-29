'use strict';

const SR = { q: '', rep: '', case: false, word: false, regex: false, names: false, include: '', exclude: '', replacing: false, at: null, res: null, folded: {}, gone: new Set(),
  timer: 0, asked: Date.now(), editors: new Set(), places: new Set(['editor']), found: [] };

const allowReplace = () => SR.field.canReplace(!SR.names && SR.places.has('editor'));
const namesChip = (run) => M3.tooltip(withId(M3.filterChip({ label: 'Filter files', size: 'medium', onChange: (on) => {
  SR.names = on;
  allowReplace();
  run(true);
} }), null, { class: 'sr-names' }), 'Search the names of files instead of the text in them');

function filtersFold(run) {
  const box = (icon, words, cls) => { const f = M3.searchField({ icon, placeholder: words, mono: true }); f.input.classList.add('sr-in', cls); return f; };
  const details = h('div', { class: 'sr-details flex flex-col gap-2', hidden: !prefs.searchDetails }, box('folder', 'Files to include', 'sr-inc'), box('folder_off', 'Files to exclude', 'sr-exc'));
  const more = withId(M3.filterChip({ label: 'Include or exclude', selected: !!prefs.searchDetails, size: 'medium',
    onChange: (on) => { more.setAttribute('aria-expanded', String(on)); details.hidden = !on; prefs.searchDetails = on; savePrefs(); } }), null, { class: 'sr-more', 'aria-expanded': String(!!prefs.searchDetails) });
  const el = searchFold('File filters', 'filters', [h('div', { class: 'flex flex-wrap items-center gap-x-2 gap-y-1' }, more, namesChip(run)), details]);
  el.says(filtersSaid());
  return el;
}

function searchPanel() {
  const panel = $('#search-panel');
  const run = (now) => { SR.gone.clear(); filters.says(filtersSaid()); clearTimeout(SR.timer); SR.timer = setTimeout(runSearch, now ? 0 : 300); };
  const field = SR.field = M3.searchField({ toggles: true, onChange: ({ text, matchCase, wholeWord, regex }) => {
    const typed = text !== SR.q;
    Object.assign(SR, { q: text, case: matchCase, word: wholeWord, regex });
    run(!typed);
  }, replace: { one: false, allLabel: 'Replace all', onReplace: () => replaceAll(), onOpen: (on) => { SR.replacing = on; paintResults(); } } });
  field.input.classList.add('sr-in', 'sr-q');
  field.replacing.classList.add('sr-in', 'sr-rep');
  field.replacing.nextElementSibling.classList.add('sr-all');
  field.replacing.parentElement.classList.add('sr-rep-row');
  field.querySelector('[aria-label="Replace"]').classList.add('sr-twist');
  ['case', 'word', 'regex'].forEach((opt, i) => { field.querySelectorAll('[aria-pressed]')[i].dataset.opt = opt; });
  const open = withId(M3.button({ label: 'Open in editor', variant: 'text', size: 28 }), null, { class: 'sr-open' });
  const filters = filtersFold(run);
  const places = placesFold(() => { filters.hidden = !SR.places.has('editor'); allowReplace(); run(true); });
  const head = h('div', { class: 'sr-head sticky top-0 z-4 flex flex-col gap-2 bg-side px-2 pt-1 pb-2' }, field, places, filters,
    h('div', { class: 'sr-message flex min-h-7 min-w-0 items-center gap-2 whitespace-nowrap text-label-medium text-on-surface-variant', hidden: true },
      h('span', { class: 'sr-said min-w-0 whitespace-normal', role: 'status' }), h('span', { class: 'flex-1' }), open));
  const results = h('div', { class: 'sr-results m-0', 'data-loads': 'results' });
  $('#side-head').append(sideBar('Search', [Panes.tool('results', null, 32)], 'search'));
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
    if (b === open) return openResults();
    const place = e.target.closest('.sr-place');
    if (place) return openPlace(place.dataset.open, howOpened(e, 'side'));
    const act = e.target.closest('[data-act]');
    if (act) {
      e.stopPropagation();
      const { path, line, start } = act.dataset;
      if (act.dataset.act === 'dismiss') { SR.gone.add(line ? `${path}:${line}:${start}` : path); return paintResults(); }
      return act.dataset.act === 'file' ? replaceIn(path) : replaceIn(path, Number(line), Number(start));
    }
    const file = e.target.closest('.sr-file');
    if (file && SR.res.names) return openFile(file.dataset.path);
    if (file) { SR.folded[file.dataset.path] = !SR.folded[file.dataset.path]; return paintResults(); }
    const hit = e.target.closest('.sr-hit');
    if (!hit) return null;
    SR.at = `${hit.dataset.path}:${hit.dataset.line}`;
    panel.querySelectorAll('.sr-hit.current').forEach((x) => x.classList.remove('current'));
    hit.classList.add('current');
    return openFile(hit.dataset.path, Number(hit.dataset.line));
  });
}

function focusSearch() {
  if (!S.layout.sideOpen || S.layout.activity !== 'search') setLayout({ ...S.layout, activity: 'search', sideOpen: true });
  const q = $('#search-panel .sr-q');
  q.focus();
  q.select();
}

const FIRST_CHUNK_S = 0.2, MOST_HITS = 2000;
async function searchFiles(asked, wanted) {
  const all = { results: [], count: 0, names: wanted.names };
  for (let skip = 0, seconds = FIRST_CHUNK_S; skip !== undefined; seconds *= 2) {
    const r = await api.call('search', { ...wanted, limit: MOST_HITS - all.count, skip, seconds, turn: asked });
    if (asked !== SR.asked) return;
    SR.res = { ...all, ...r, results: all.results.concat(r.results || []), count: all.count + (r.count || 0) };
    Object.assign(all, { results: SR.res.results, count: SR.res.count });
    skip = r.next;
    if (skip !== undefined && r.count) paintResults();
  }
}

async function runSearch() {
  const asked = ++SR.asked;
  if (!SR.q) { SR.res = null; SR.found = []; return paintResults(); }
  $('#search-panel .sr-said').textContent = '';
  $('#search-panel .sr-open').hidden = true;
  const { names } = SR, wanted = { query: SR.q, regex: SR.regex, case: SR.case, word: SR.word }, places = [...SR.places].filter((p) => p !== 'editor');
  SR.res = { results: [], names };
  SR.found = [];
  const answer = Promise.all([SR.places.has('editor') && searchFiles(asked, { ...wanted, include: SR.include, exclude: SR.exclude, names }),
    places.length ? api.call('places_search', { ...wanted, places }) : {}]);
  SR.field.busyWhile(Promise.all([answer, new Promise((done) => setTimeout(done, 400))]));
  const [, more] = await answer;
  if (asked !== SR.asked) return null;
  SR.res.error ||= more.error;
  SR.found = (more.found || []).filter((f) => f.count);
  return paintResults();
}

function hitLine(m, replacing = SR.replacing) {
  const out = [];
  let at = Math.min(m.text.length - m.text.trimStart().length, m.ranges[0]?.[0] ?? 0);
  for (const [a, b] of m.ranges) {
    out.push(m.text.slice(at, a), h('span', { class: replacing ? 'sr-match sr-old rounded-extra-small bg-fail-container text-on-fail-container line-through' : 'sr-match rounded-extra-small bg-warn-container font-bold text-on-warn-container', text: m.text.slice(a, b) }));
    if (replacing) out.push(h('span', { class: 'sr-new rounded-extra-small bg-success-container text-on-success-container', text: SR.rep }));
    at = b;
  }
  return [...out, m.text.slice(at)];
}
const hitKey = (path, m) => `${path}:${m.line}:${(m.start || 0) + m.ranges[0][0]}`;
const hits = (f) => f.matches.reduce((n, m) => n + m.ranges.length, 0);
function shown() {
  const files = (SR.res?.results || []).filter((f) => !SR.gone.has(f.path)).map((f) => ({ ...f, matches: f.matches.filter((m) => !SR.gone.has(hitKey(f.path, m))) })).filter((f) => f.matches.length);
  return { files, count: files.reduce((n, f) => n + hits(f), 0) };
}
function resultsSaid(r, { files, count }) {
  if (!count) return r.unfinished ? 'Nothing found, stopped after 10 seconds' : 'No results found.';
  const found = r.names ? plural(files.length, 'file') : `${plural(count, 'result')} in ${plural(files.length, 'file')}`;
  return `${found}${cutShort(r)}`;
}
const cutShort = (r) => (r.truncated ? ' (the first ones only)' : r.unfinished ? ', stopped after 10 seconds' : '');
function panelSaid(r, now) {
  if (!SR.found.length) return resultsSaid(r, now);
  const total = SR.found.reduce((n, f) => n + f.count, now.count), places = SR.found.length + (now.count ? 1 : 0);
  return `${plural(total, 'result')} in ${plural(places, 'place')}${cutShort(r)}`;
}

const WORD_SEPARATORS = '`~!@#$%^&*()-=+[{]}\\|;:\'",.<>/?';
function markMatches(ed) {
  const model = ed.getModel(), path = model?.uri.path.slice(1);
  let found = [];
  if (SR.q && !SR.res?.names && SR.res?.results?.some((f) => f.path === path)) {
    try { found = model.findMatches(SR.q, false, SR.regex, SR.case, SR.word ? WORD_SEPARATORS : null, false); } catch {}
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
  if (SR.editors.size) Tabs.paint();
  for (const g of G.values()) if (g.code) markMatches(g.code);
  message.hidden = !r || !!r.error;
  $('#search-panel .sr-open').hidden = !now.count || r.names;
  Panes.said('results', r?.error);
  if (!r || r.error) { said.textContent = ''; list.replaceChildren(); return; }
  said.textContent = panelSaid(r, now);
  list.replaceChildren(...now.count ? [placeHead('editor', now.count)] : [], ...now.files.map((f) => fileGroup(f, r)), ...SR.found.map(placeGroup));
}

function fileGroup(f, r) {
  const acts = (...kids) => h('span', { class: 'sr-acts hidden shrink-0 group-hover/row:flex group-focus-within/row:flex' }, kids);
  const name = f.path.split('/').pop(), dir = f.path.slice(0, -name.length - 1), open = r.names ? null : !SR.folded[f.path];
  return h('div', { class: 'sr-group' },
    Tree.row(h('div', { class: 'sr-file group/row text-on-surface', role: 'button', tabindex: 0, 'data-path': f.path, title: f.path },
      Files.iconFor(name), h('span', { class: 'sr-name whitespace-nowrap text-label-large-emphasized' }, r.names ? hitLine(f.matches[0]) : name), h('span', { class: 'sr-dir min-w-0 flex-1 truncate text-label-small text-on-surface-variant', text: dir }),
      acts(SR.replacing && tool('find_replace', 'Replace All in this file', { 'data-act': 'file', 'data-path': f.path }), tool('close', 'Dismiss', { 'data-act': 'dismiss', 'data-path': f.path })),
      !r.names && withId(M3.countBadge({ count: hits(f), role: 'neutral', label: plural(hits(f), 'result') }), null, { class: 'sr-count' })), 0, open, !r.names),
    open && Tree.kids(h('div', {}, f.matches.map((m) => {
      const start = (m.start || 0) + m.ranges[0][0], current = SR.at === `${f.path}:${m.line}`;
      return Tree.row(h('div', { class: `sr-hit group/row text-on-surface-variant current:bg-primary-container current:text-on-primary-container${current ? ' current' : ''}`, role: 'button', tabindex: 0, 'data-path': f.path, 'data-line': m.line, title: `${f.path}:${m.line}` },
        h('span', { class: 'sr-n w-6 shrink-0 text-right text-label-small', text: String(m.line) }), h('span', { class: 'sr-text min-w-0 flex-1 truncate whitespace-pre font-mono text-code text-on-surface' }, hitLine(m)),
        acts(SR.replacing && tool('find_replace', 'Replace', { 'data-act': 'one', 'data-path': f.path, 'data-line': m.line, 'data-start': start }), tool('close', 'Dismiss', { 'data-act': 'dismiss', 'data-path': f.path, 'data-line': m.line, 'data-start': start }))), 1);
    })), 1));
}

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
const openResults = () => Tabs.open({ kind: 'results', key: 'results' });
Tabs.register('results', { view: 'results', glyph: 'search', name: () => (SR.q ? `Search: ${SR.q}` : 'Search'), title: () => 'The search results', icon: () => Files.icon('magnifier'),
  paint: (t, { host }) => mountResults(host) });

async function replaceIn(path, line = null, start = null, again = true) {
  const key = `file:${path}`;
  if (isDirty(key)) return status(`Not replaced: ${path} has edits that are not saved. Save or close it first.`, 'bad');
  const r = await api.call('replace', { path, query: SR.q, replacement: SR.rep, regex: SR.regex, case: SR.case, word: SR.word, line, start });
  if (r.error) return status(`Not replaced: ${r.error}`, 'bad');
  const rt = D.open.get(key);
  if (rt?.model) await reloadFile({ path }, rt);
  else drop(key);
  status(`Replaced ${r.count} ${r.count === 1 ? 'match' : 'matches'} in ${path}.`, 'ok');
  return again ? runSearch() : null;
}
async function replaceAll() {
  const { files, count } = shown();
  if (!files.length || !await M3.choose({ icon: 'find_replace', headline: `Replace ${count} ${count === 1 ? 'match' : 'matches'} in ${plural(files.length, 'file')}?`, body: `Each becomes "${SR.rep}".`,
    choices: [{ label: 'Cancel', variant: 'text', value: null }, { label: 'Replace', value: true }] })) return;
  for (const f of files) {
    if (hits(SR.res.results.find((x) => x.path === f.path)) === hits(f)) await replaceIn(f.path, null, null, false);
    else for (const m of [...f.matches].reverse()) for (const [a] of [...m.ranges].reverse()) await replaceIn(f.path, m.line, (m.start || 0) + a, false);
  }
  runSearch();
}

function findText(text) {
  focusSearch();
  const q = $('#search-panel .sr-q');
  q.value = text.replace(/\s+/g, ' ').trim();
  q.dispatchEvent(new Event('input', { bubbles: true }));
}

const Search = { mountResults, openResults, find: findText };
addEventListener('DOMContentLoaded', searchPanel);
