'use strict';

const PROBLEMS = { list: [], box: null };
const fileUri = (path) => monaco.Uri.from({ scheme: 'file', path: `/${path}` }).toString();
const errorsIn = (path) => (window.monaco && path ? Editor.problems(fileUri(path)).errors : 0);

function paintProblems() {
  const M = window.monaco?.MarkerSeverity;
  PROBLEMS.list = !M ? [] : monaco.editor.getModelMarkers({}).filter((m) => m.resource.scheme === 'file' && m.severity >= M.Warning)
    .map((m) => ({ path: m.resource.path.slice(1), line: m.startLineNumber, col: m.startColumn, message: m.message, error: m.severity === M.Error }))
    .sort((a, b) => b.error - a.error || a.path.localeCompare(b.path) || a.line - b.line);
  const errors = PROBLEMS.list.filter((p) => p.error).length + (typeof commentRows === 'function' ? commentRows().filter((c) => c.error).length : 0);
  S.errors = errors;
  Statusbar.paintBar();
  S.filesTree?.problems(errorsIn);
  Tabs.paint();
  paintProblemRows();
}

function paintProblemRows() {
  const box = PROBLEMS.box;
  if (!box) return;
  const rows = [...PROBLEMS.list, ...commentRows()];
  keyed(box, rows, () => (rows.length ? rows.map((p) => M3.pressMorph(h('button', { type: 'button', class: `pr-row ${p.error ? 'error' : 'warning'}${p.comment ? ' comment' : ''}`, 'data-path': p.path, 'data-line': p.line,
    ...(p.comment ? { 'data-comment': p.comment } : {}), title: `${p.path}, line ${p.line}: ${p.message}` }, Files.icon(p.error ? 'error' : 'warning'),
  h('span', { class: 'pr-msg', text: p.comment ? `${p.comment}: ${p.message}` : p.message }),
  h('span', { class: 'pr-where', text: p.comment ? `${p.path} [Ln ${p.line}]` : `${p.path} [Ln ${p.line}, Col ${p.col}]` }))))
    : h('div', { class: 'empty', text: 'No problems in the open files.' })));
}

Tabs.register('file', { note: (t) => errorsIn(t.path) || null, cls: (t) => (errorsIn(t.path) ? 'has-errors' : null) });
Panel.register({ id: 'problems', title: 'Problems', order: 90, mount(el) {
  PROBLEMS.box = el;
  el.addEventListener('click', (e) => { const r = e.target.closest('.pr-row'); if (r) openFile(r.dataset.path, Number(r.dataset.line), null, howOpened(e, 'side')); });
  paintProblemRows();
} });
Editor.onProblems((uris) => { if (uris.some((u) => u.startsWith('file:'))) paintProblems(); });
