'use strict';
// Problems, as VS Code shows them: the syntax errors and warnings of the open files (editor.js checks them) as a count
// on the status bar's left, each file's tab and Files row in red with its error count, and the panel's Problems tab,
// one row per problem; a click on a row puts the cursor on its line. Loaded after docs.js.

const PROBLEMS = { list: [], box: null };
// a file's URI as its editor model has it (docs.js mountCode); a change's two sides are not the file and not counted
const fileUri = (path) => monaco.Uri.from({ scheme: 'file', path: `/${path}` }).toString();
const errorsIn = (path) => (window.monaco && path ? Editor.problems(fileUri(path)).errors : 0);

function paintProblems() {
  const M = window.monaco?.MarkerSeverity;  // the editor may not be loaded yet: then only the comments count
  PROBLEMS.list = !M ? [] : monaco.editor.getModelMarkers({}).filter((m) => m.resource.scheme === 'file' && m.severity >= M.Warning)
    .map((m) => ({ path: m.resource.path.slice(1), line: m.startLineNumber, col: m.startColumn, message: m.message, error: m.severity === M.Error }))
    .sort((a, b) => b.error - a.error || a.path.localeCompare(b.path) || a.line - b.line);
  // the bar's last item: the editors' errors and the review comments that block, as "2 errors"; none, no item
  const errors = PROBLEMS.list.filter((p) => p.error).length + (typeof commentRows === 'function' ? commentRows().filter((c) => c.error).length : 0);
  if (errors) Status.set('problems', { side: 'right', order: 90, icon: 'error', text: Statusbar.errorsText(errors), cls: 'sb-fail text-red', title: 'Errors and blocking review comments: show them in the panel', onClick: () => Panel.show('problems') });
  else Status.remove('problems');
  S.filesTree?.problems(errorsIn);
  Tabs.paint();
  paintProblemRows();
}

function paintProblemRows() {
  const box = PROBLEMS.box;
  if (!box) return;
  const rows = [...PROBLEMS.list, ...commentRows()];  // the editors' problems, then the open review comments by file (comments.js)
  keyed(box, rows, () => (rows.length ? rows.map((p) => h('button', { type: 'button', class: `pr-row ${p.error ? 'error' : 'warning'}${p.comment ? ' comment' : ''}`, 'data-path': p.path, 'data-line': p.line,
    ...(p.comment ? { 'data-comment': p.comment } : {}), title: `${p.path}, line ${p.line}: ${p.message}` }, Files.icon(p.error ? 'error' : 'warning'),
  h('span', { class: 'pr-msg', text: p.comment ? `${p.comment}: ${p.message}` : p.message }),
  h('span', { class: 'pr-where', text: p.comment ? `${p.path} [Ln ${p.line}]` : `${p.path} [Ln ${p.line}, Col ${p.col}]` })))
    : h('div', { class: 'empty', text: 'No problems in the open files.' })));
}

Tabs.register('file', { note: (t) => errorsIn(t.path) || null, cls: (t) => (errorsIn(t.path) ? 'has-errors' : null) });
Panel.register({ id: 'problems', title: 'Problems', order: 10, mount(el) {
  PROBLEMS.box = el;
  el.addEventListener('click', (e) => { const r = e.target.closest('.pr-row'); if (r) openFile(r.dataset.path, Number(r.dataset.line), { preview: false }); });
  paintProblemRows();
} });
Editor.onProblems((uris) => { if (uris.some((u) => u.startsWith('file:'))) paintProblems(); });
