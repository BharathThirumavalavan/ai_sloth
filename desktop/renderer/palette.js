'use strict';
const Palette = (() => {
  function fuzzy(text, query) {
    const t = text.toLowerCase();
    let at = -1, first = -1, skipped = 0;
    for (const c of query.toLowerCase()) {
      const i = t.indexOf(c, at + 1);
      if (i < 0) return -1;
      if (first < 0) first = i; else skipped += i - at - 1;
      at = i;
    }
    return skipped * 2 + Math.max(first, 0);
  }
  const commands = () => KEYS.filter((k) => k[2]).map(([key, words, id, run]) => ({ id, label: words, run,
    trailing: key && h('span', { class: 'text-label-medium text-on-surface-variant', text: key }) }));

  function pick({ id, label, fieldLabel, start = '', view }) {
    let at = 0, shown = [], picked = null;
    const field = M3.searchField({ label: fieldLabel, value: start });
    const box = h('div', { class: 'max-h-80 overflow-y-auto' });
    const d = M3.dialog({ label, onClose: () => { d.remove(); picked?.run(); } });
    d.id = id;
    d.firstElementChild.classList.replace('items-center', 'items-start');
    d.panel.prepend(field, box);
    const run = (row) => { picked = row; d.closeDialog(); };
    function paint() {
      const { placeholder, query, rows, listLabel, quiet } = view(field.input.value);
      field.input.placeholder = placeholder;
      shown = rows.map((r) => [fuzzy(r.words || r.label, query), r]).filter(([n]) => n >= 0).sort((a, b) => a[0] - b[0]).slice(0, 100).map(([, r]) => r);
      at = Math.max(0, Math.min(at, shown.length - 1));
      box.replaceChildren(shown.length
        ? M3.list({ label: listLabel, selected: shown[at].id, onSelect: (picks) => run(shown.find((r) => r.id === picks)), items: shown })
        : h('p', { class: 'm-0 px-4 py-2 text-body-medium text-on-surface-variant', text: quiet }));
      box.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
    }
    field.input.addEventListener('input', () => { at = 0; paint(); });
    field.input.addEventListener('keydown', (e) => {
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && shown.length) { e.preventDefault(); at = (at + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length; paint(); }
      else if (e.key === 'Enter' && shown[at]) { e.preventDefault(); run(shown[at]); }
    });
    paint();
    d.openDialog();
    field.input.focus();
    return { paint, focus: () => field.input.focus() };
  }

  const RECENT = 50;
  function opened(path) {
    const file = `${S.st?.cwd || ''}/${path}`, was = prefs.recentFiles || [];
    if (was[0] === file) return;
    prefs.recentFiles = [file, ...was.filter((f) => f !== file)].slice(0, RECENT);
    savePrefs();
  }
  function recentFirst(files) {
    const all = new Set(files), shown = activeTab()?.path;
    const recent = (prefs.recentFiles || []).map(inFolder).filter((p) => p !== shown && all.has(p));
    return [...new Set([...recent, ...files])].map((p, i) => ({ path: p, recent: i < recent.length }));
  }
  function fileRows(files, line) {
    return files.map(({ path, recent }) => ({ id: path, label: path, run: () => openFile(path, line),
      trailing: recent && h('span', { class: 'shrink-0 text-label-medium text-on-surface-variant', text: 'Opened lately' }) }));
  }

  function open(start) {
    let files = [], filesSaid = 'Reading the files…';
    const filesView = (text) => {
      const [, name, line] = /^(.*?)(?::(\d*))?$/.exec(text.trim());
      return { placeholder: 'A file by name, :120 for a line; > for commands', query: name, rows: fileRows(files, Number(line) || null), listLabel: 'Files', quiet: filesSaid };
    };
    const { paint } = pick({ id: 'palette', label: 'Go to a file or run a command', fieldLabel: 'Command palette', start, view: (text) => (text.startsWith('>')
      ? { placeholder: 'A command to run', query: text.slice(1).trim(), rows: commands(), listLabel: 'Commands', quiet: 'No command matches.' }
      : filesView(text)) });
    api.call('files_paths').then((r) => { files = recentFirst(r.paths || []); filesSaid = r.error || 'No file matches.'; paint(); });
  }
  return { open, pick, opened };
})();
