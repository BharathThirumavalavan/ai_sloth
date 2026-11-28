'use strict';
// The command palette, VS Code's: ctrl+shift+p lists the window's commands (app.js KEYS) with their keys, ctrl+p the
// task's files. What is typed filters the list; a leading ">" asks for commands, as in VS Code. ↑ and ↓ pick a row,
// Enter runs it, Esc closes the palette.
const Palette = (() => {
  // The query's letters in order in the text; lower is better: where the match starts, and the letters skipped inside it.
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
  const commands = () => KEYS.filter((k) => k[2]).map(([key, words, id, run]) => ({ id, label: words, key, run }));

  function open(start) {
    let files = null, filesSaid = 'Reading the files…', at = 0, shown = [], picked = null;
    const field = M3.textField({ variant: 'filled', label: 'Command palette', value: start, icon: 'search' });
    const box = h('div', { class: 'max-h-80 overflow-y-auto' });
    const d = M3.dialog({ onClose: () => { d.remove(); picked?.run(); } });
    d.id = 'palette';
    d.firstElementChild.classList.replace('items-center', 'items-start');  // at the top, under the title bar, as VS Code's
    d.panel.prepend(field, box);
    const run = (row) => { picked = row; d.closeDialog(); };
    function paint() {
      const text = field.input.value, asCommands = text.startsWith('>'), query = (asCommands ? text.slice(1) : text).trim();
      field.input.placeholder = asCommands ? 'A command to run' : 'A file by name; > for commands';
      const rows = asCommands ? commands() : (files || []).map((p) => ({ id: p, label: p, run: () => openFile(p) }));
      shown = rows.map((r) => [fuzzy(r.label, query), r]).filter(([n]) => n >= 0).sort((a, b) => a[0] - b[0]).slice(0, 100).map(([, r]) => r);
      at = Math.max(0, Math.min(at, shown.length - 1));
      const quiet = asCommands ? 'No command matches.' : filesSaid;
      box.replaceChildren(shown.length
        ? M3.list({ label: asCommands ? 'Commands' : 'Files', selected: shown[at].id, onSelect: (id) => run(shown.find((r) => r.id === id)),
          items: shown.map((r) => ({ id: r.id, label: r.label, trailing: r.key && h('span', { class: 'text-label-medium text-on-surface-variant', text: r.key }) })) })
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
    api.call('files_paths').then((r) => { files = r.paths || []; filesSaid = r.error || 'No file matches.'; paint(); });
  }
  return { open };
})();
