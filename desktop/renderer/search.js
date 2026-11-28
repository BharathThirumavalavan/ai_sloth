'use strict';
// The Search part of the side bar, as VS Code's: a box with its three switches (match case, whole word, regular
// expression), a replace box behind the arrow, the files to include and exclude behind "…", the line that counts the
// results with "Open in editor", all of it staying at the top while the results scroll under it; then the results by
// file as a tree (tree.js), each matching line with its match lit, Replace and Dismiss under the pointer. A click opens
// the file at that line. The bridge searches the task's folder with the Files tree's rules (filetree.py search):
// nothing outside it, nothing that looks like a secret; a replace is written as the editor's save is (a backup kept, a
// file changed on disk meanwhile is not written over). "Open in editor" shows the results in a tab (mountResults).
// Loaded after app.js and docs.js, whose names it uses.

const SR = { q: '', rep: '', case: false, word: false, regex: false, include: '', exclude: '', replacing: false, more: false, res: null, folded: {}, gone: new Set(),
  timer: 0, asked: 0, editors: new Set() };

function searchPanel() {
  const input = (cls, label, place) => h('input', { class: `sr-in ${cls} h-full min-w-0 flex-1 border-0 bg-transparent px-1.5 text-ink outline-none`, type: 'text', spellcheck: 'false', autocomplete: 'off', 'aria-label': label, placeholder: place });
  const toggle = (key, text, label) => h('button', { type: 'button', class: 'sr-opt grid h-5 min-w-5 place-items-center rounded-sm border border-transparent px-0.5 text-xs text-dim hover:bg-band hover:text-ink aria-pressed:border-teal aria-pressed:bg-deep aria-pressed:text-ink',  'data-opt': key, 'aria-pressed': 'false', 'aria-label': label, title: label }, text);
  const panel = $('#search-panel');
  const head = h('div', { class: 'sr-head sticky top-0 z-4 flex flex-col gap-1.5 bg-side pt-1.5 pr-3 pl-2' },
    h('div', { class: 'sr-form flex items-start gap-0.5' },
      h('button', { type: 'button', class: 'sr-twist grid h-6.5 w-4.5 shrink-0 place-items-center rounded-sm text-dim hover:bg-band hover:text-ink', 'aria-label': 'Replace', title: 'Toggle Replace', 'aria-expanded': 'false' }, Files.icon('chevron')),
      h('div', { class: 'sr-boxes flex min-w-0 flex-1 flex-col gap-1' },
        h('div', { class: 'sr-field flex h-6.5 items-center gap-px rounded-md border border-edge bg-ground pr-0.5 focus-within:border-teal' }, input('sr-q', 'Search', 'Search'), toggle('case', 'Aa', 'Match Case'), toggle('word', 'ab', 'Match Whole Word'), toggle('regex', '.*', 'Use Regular Expression')),
        h('div', { class: 'sr-field sr-rep-row flex h-6.5 items-center gap-px rounded-md border border-edge bg-ground pr-0.5 focus-within:border-teal', hidden: true }, input('sr-rep', 'Replace', 'Replace'),
          h('button', { type: 'button', class: 'sr-opt sr-all grid h-5 min-w-5 place-items-center rounded-sm border border-transparent px-0.5 text-xs text-dim hover:bg-band hover:text-ink disabled:opacity-40', 'aria-label': 'Replace All', title: 'Replace All', disabled: true }, Files.icon('replace'))))),
    h('div', { class: 'sr-more-row flex justify-end' }, h('button', { type: 'button', class: 'sr-more flex items-center gap-1.5 rounded-sm px-1.5 text-xs text-dim hover:bg-band hover:text-ink', 'aria-label': 'Toggle Search Details', title: 'Toggle Search Details', 'aria-expanded': 'false' }, 'Search Filters', h('span', { class: 'sr-active text-teal-text empty:hidden' }))),
    h('div', { class: 'sr-globs flex flex-col gap-1 pl-5', hidden: true },
      h('label', { class: 'label flex flex-col gap-0.5 text-xs text-dim' }, 'files to include', input('sr-inc h-6.5 rounded-md border border-edge bg-ground', 'files to include', 'e.g. *.ts, src/**/include')),
      h('label', { class: 'label flex flex-col gap-0.5 text-xs text-dim' }, 'files to exclude', input('sr-exc h-6.5 rounded-md border border-edge bg-ground', 'files to exclude', 'e.g. *.ts, src/**/exclude'))),
    h('div', { class: 'sr-message mb-1 flex h-5.5 min-w-0 items-center gap-1.5 pl-5 text-xs whitespace-nowrap', hidden: true }, h('span', { class: 'sr-said shrink-0 text-xs text-dim', role: 'status' }),
      h('span', { class: 'sr-open link min-w-0 truncate text-teal-text hover:underline', role: 'link', tabindex: 0, title: 'Open the results in an editor tab' }, 'Open in editor')));
  const results = h('div', { class: 'sr-results m-0' });
  panel.replaceChildren(head, Tree.mount(results, { below: () => head.getBoundingClientRect().bottom }));
  // a new question brings back what was dismissed; the same one asked again (after a replace) keeps it away
  const run = (now) => { SR.gone.clear(); clearTimeout(SR.timer); SR.timer = setTimeout(runSearch, now ? 0 : 300); };
  panel.addEventListener('input', (e) => {
    const map = { 'sr-q': 'q', 'sr-rep': 'rep', 'sr-inc': 'include', 'sr-exc': 'exclude' }, key = Object.keys(map).find((c) => e.target.classList.contains(c));
    if (!key) return;
    SR[map[key]] = e.target.value;
    if (key === 'sr-rep') paintResults(); else run();
  });
  panel.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('.sr-in')) { e.preventDefault(); if (e.target.classList.contains('sr-rep') && (e.ctrlKey || e.metaKey)) replaceAll(); else run(true); }
    if (e.key === 'Enter' && e.target.matches('.sr-open')) openResults();
    if (e.key === 'Escape' && e.target.matches('.sr-in') && e.target.value) { e.stopPropagation(); e.target.value = ''; e.target.dispatchEvent(new Event('input', { bubbles: true })); }
  });
  panel.addEventListener('click', (e) => {
    const opt = e.target.closest('[data-opt]'), b = e.target.closest('button');
    if (opt) { SR[opt.dataset.opt] = !SR[opt.dataset.opt]; opt.setAttribute('aria-pressed', String(SR[opt.dataset.opt])); return run(true); }
    if (b?.classList.contains('sr-twist')) { SR.replacing = !SR.replacing; b.setAttribute('aria-expanded', String(SR.replacing)); panel.querySelector('.sr-rep-row').hidden = !SR.replacing; return paintResults(); }
    if (b?.classList.contains('sr-more')) { SR.more = !SR.more; b.setAttribute('aria-expanded', String(SR.more)); panel.querySelector('.sr-globs').hidden = !SR.more; return null; }
    if (b?.classList.contains('sr-all')) return replaceAll();
    if (e.target.closest('.sr-open')) return openResults();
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
    return hit ? openFile(hit.dataset.path, Number(hit.dataset.line)) : null;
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
    out.push(m.text.slice(at, a), h('span', { class: replacing ? 'sr-match sr-old rounded-xs bg-red/30 text-ink line-through' : 'sr-match rounded-xs bg-deep text-mist outline outline-teal', text: m.text.slice(a, b) }));
    if (replacing) out.push(h('span', { class: 'sr-new rounded-xs bg-green/30 text-ink', text: SR.rep }));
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

// the Search Filters row names how many of the two globs are set
const paintActive = () => { $('#search-panel .sr-active').textContent = [SR.include, SR.exclude].filter(Boolean).length ? `${[SR.include, SR.exclude].filter(Boolean).length} active` : ''; };

function paintResults() {
  const r = SR.res, said = $('#search-panel .sr-said'), list = $('#search-panel .sr-results'), message = $('#search-panel .sr-message');
  const now = shown();
  paintActive();
  $('#search-panel .sr-all').disabled = !now.count;
  for (const el of SR.editors) if (el.isConnected) paintEditor(el); else SR.editors.delete(el);
  if (SR.editors.size) Tabs.paint();  // its tab is named by what was searched
  message.hidden = !r;
  $('#search-panel .sr-open').hidden = !now.count;
  if (!r) { said.textContent = ''; list.replaceChildren(); return; }
  if (r.error) { said.textContent = r.error; said.classList.add('bad', 'text-red'); list.replaceChildren(); return; }
  said.classList.remove('bad', 'text-red');
  said.textContent = resultsSaid(r, now);
  const tool = (icon, label, data) => h('button', { type: 'button', class: 'sr-act grid size-5.5 shrink-0 place-items-center rounded-sm text-body hover:bg-band hover:text-ink', 'aria-label': label, title: label, ...data }, Files.icon(icon));
  list.replaceChildren(...now.files.map((f) => {
    const name = f.path.split('/').pop(), dir = f.path.slice(0, -name.length - 1), open = !SR.folded[f.path];
    return h('div', { class: 'sr-group' },
      Tree.row(h('div', { class: 'row sr-file group/row cursor-pointer hover:bg-card', role: 'button', tabindex: 0, 'data-path': f.path, title: f.path },
        Files.iconFor(name), h('span', { class: 'sr-name mr-1.5 whitespace-nowrap text-ink', text: name }), h('span', { class: 'sr-dir min-w-0 flex-1 truncate text-xs text-dim', text: dir }),
        h('span', { class: 'sr-acts ml-1 hidden shrink-0 gap-0.5 group-hover/row:flex group-focus-within/row:flex' }, SR.replacing && tool('replace-all', 'Replace All in this file', { 'data-act': 'file', 'data-path': f.path }), tool('close', 'Dismiss', { 'data-act': 'dismiss', 'data-path': f.path })),
        h('span', { class: 'sr-count ml-1.5 h-4.5 min-w-4.5 shrink-0 rounded-full bg-band px-1.5 text-center text-xs leading-4.5 text-body', text: String(hits(f)) })), 0, open),
      open && Tree.kids(h('div', {}, f.matches.map((m) => {
        const start = (m.start || 0) + m.ranges[0][0];
        return Tree.row(h('div', { class: 'row sr-hit group/row cursor-pointer text-body hover:bg-card', role: 'button', tabindex: 0, 'data-path': f.path, 'data-line': m.line, title: `${f.path}:${m.line}` },
          h('span', { class: 'sr-n w-7 shrink-0 pr-2 text-right text-xs text-dim', text: String(m.line) }), h('span', { class: 'sr-text min-w-0 flex-1 truncate whitespace-pre' }, hitLine(m)),
          h('span', { class: 'sr-acts ml-1 hidden shrink-0 gap-0.5 group-hover/row:flex group-focus-within/row:flex' }, SR.replacing && tool('replace', 'Replace', { 'data-act': 'one', 'data-path': f.path, 'data-line': m.line, 'data-start': start }),
            tool('close', 'Dismiss', { 'data-act': 'dismiss', 'data-path': f.path, 'data-line': m.line, 'data-start': start }))), 1);
      })), 1));
  }));
}

// ---- the results in a tab, as VS Code's search editor: the query and its switches, the count, then each file and its
// matching lines with their numbers. mountResults(el) draws it in el (a tab's page) and keeps it fresh while el is on
// the page; a click on a line opens it.
function paintEditor(el) {
  const r = SR.res, now = shown(), flags = [SR.case && 'Match Case', SR.word && 'Whole Word', SR.regex && 'Regular Expression'].filter(Boolean);
  el.replaceChildren(h('div', { class: 'sre' },
    h('div', { class: 'sre-head' }, h('span', { class: 'sre-label', text: 'Search' }), h('span', { class: 'sre-q', text: SR.q || '(nothing searched)' }),
      flags.length > 0 && h('span', { class: 'sre-flags', text: flags.join(' · ') }),
      SR.include && h('span', { class: 'sre-flags', text: `including ${SR.include}` }), SR.exclude && h('span', { class: 'sre-flags', text: `excluding ${SR.exclude}` })),
    h('div', { class: 'sre-said', text: !r ? '' : r.error || resultsSaid(r, now) }),
    now.files.map((f) => h('div', { class: 'sre-file' },
      h('div', { class: 'sre-path' }, Files.iconFor(f.path.split('/').pop()), h('span', { text: f.path })),
      f.matches.map((m) => h('div', { class: 'sre-line', role: 'button', tabindex: 0, 'data-path': f.path, 'data-line': m.line, title: `${f.path}:${m.line}` },
        h('span', { class: 'sre-n', text: String(m.line) }), h('span', { class: 'sre-text' }, hitLine(m, false))))))));
}
function mountResults(el) {
  SR.editors.add(el);
  paintEditor(el);
  el.onclick = (e) => { const l = e.target.closest('.sre-line'); if (l) openFile(l.dataset.path, Number(l.dataset.line)); };
  el.onkeydown = (e) => { if (e.key === 'Enter' && e.target.matches('.sre-line')) e.target.click(); };
}
// "Open in editor": the results as a tab (layout.js kind "results"), named by what was searched, as VS Code's.
const openResults = () => Tabs.open({ kind: 'results', key: 'results' });
Tabs.register('results', { view: 'results', name: () => (SR.q ? `Search: ${SR.q}` : 'Search'), title: () => 'The search results', icon: () => Files.icon('magnifier'),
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
