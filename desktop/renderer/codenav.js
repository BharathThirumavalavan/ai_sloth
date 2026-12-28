'use strict';
const keyOfModel = (model) => (model && [...D.open].find(([, rt]) => rt.model === model)?.[0]) || '';
const pathOfModel = (model) => (keyOfModel(model).startsWith('file:') ? keyOfModel(model).slice('file:'.length) : null);

function goToLine() {
  const ed = G.get(S.layout.focus)?.code;
  if (S.view !== 'file' || !ed?.getDomNode()?.getClientRects().length) return false;
  ed.focus();
  ed.trigger('keyboard', 'editor.action.gotoLine');
  return true;
}

const Definitions = (() => {
  const known = new Map();
  let hovers = false;
  const find = (name) => {
    if (!known.has(name)) known.set(name, api.call('definitions_find', { name }).then((r) => r.found || []));
    return known.get(name);
  };
  const forget = () => known.clear();
  async function others(model, at) {
    const word = at && model.getWordAtPosition(at)?.word, path = pathOfModel(model);
    if (!word || !path) return { word, found: [] };
    const all = await find(word), found = all.filter((d) => d.path !== path || d.line !== at.lineNumber);
    return { word, found: found.sort((a, b) => (b.path === path) - (a.path === path)), here: all.length > found.length };
  }

  async function go(ed, at = ed.getPosition()) {
    const { word, found, here } = await others(ed.getModel(), at);
    if (!word) return null;
    if (!found.length) return status(here ? `${word} is defined here.` : `No place in this folder defines ${word}.`);
    if (found.length === 1) return openFile(found[0].path, found[0].line);
    return Palette.pick({ id: 'definitions', label: `Where ${word} is defined`, fieldLabel: 'Search the places', view: (text) => ({ placeholder: `${found.length} places define ${word}`, query: text.trim(),
      rows: found.map((d) => ({ id: `${d.path}:${d.line}`, label: `${d.path}:${d.line}`, words: `${d.path} ${d.text}`, trailing: h('span', { class: 'max-w-64 truncate font-mono text-code text-on-surface-variant', text: d.text }), run: () => openFile(d.path, d.line) })),
      listLabel: 'Places', quiet: 'No place matches.' }) });
  }

  async function hover(model, at) {
    const { found: [first, ...more] } = await others(model, at);
    if (!first) return null;
    return { contents: [{ value: `~~~~${model.getLanguageId()}\n${first.text}\n~~~~` }, { value: `${first.path}:${first.line}${more.length ? ` and ${plural(more.length, 'other place')}` : ''}`.replace(/[\\`*_[\]<>]/g, '\\$&') }] };
  }

  function wire(ed) {
    if (!hovers) hovers = !!monaco.languages.registerHoverProvider('*', { provideHover: hover });
    const link = ed.createDecorationsCollection(), held = (e) => e.event.ctrlKey || e.event.metaKey;
    const wordUnder = (e) => (held(e) && e.target.type === monaco.editor.MouseTargetType.CONTENT_TEXT ? ed.getModel()?.getWordAtPosition(e.target.position) : null);
    ed.addAction({ id: 'sloth.definition', label: 'Go to definition', keybindings: [monaco.KeyCode.F12], run: () => { go(ed); } });
    ed.onMouseMove((e) => {
      const word = wordUnder(e), n = e.target.position?.lineNumber;
      link.set(word ? [{ range: new monaco.Range(n, word.startColumn, n, word.endColumn), options: { inlineClassName: 'cursor-pointer underline' } }] : []);
    });
    ed.onKeyUp(() => link.clear());
    ed.onMouseUp((e) => { if (e.event.leftButton && wordUnder(e)) { link.clear(); go(ed, e.target.position); } });
  }
  return { wire, forget };
})();

const FileHistory = (() => {
  const CHANGED_BY = new Map(), NAME = 16;
  const editorsOf = (key) => [...G.values()].filter((g) => g.code && keyOfModel(g.code.getModel()) === key).map((g) => g.code);

  async function commits(path) {
    const r = await api.call('file_commits', { path });
    if (!r.ok) return status(r.error, 'bad');
    if (!r.commits.length) return status(`${base(path)} has no commits yet.`);
    return Palette.pick({ id: 'file-history', label: `Commits that changed ${base(path)}`, fieldLabel: 'Search the commits', view: (text) => ({ placeholder: `Commits that changed ${base(path)}: words, a person or a date`, query: text.trim(),
      rows: r.commits.map((c) => ({ id: c.commit, label: c.subject, words: `${c.subject} ${c.author} ${c.date} ${c.short}`, trailing: h('span', { class: 'shrink-0 text-label-medium text-on-surface-variant', text: `${c.author} · ${c.date}` }),
        run: () => showDiff({ repo: r.repo, path: c.path, letter: c.letter, commit: c.commit, from: c.from }) })),
      listLabel: 'Commits, the newest first', quiet: 'No commit matches.' }) });
  }

  const words = (line, n) => `${(line ? `${line[0].slice(0, NAME)} · ${line[1]}` : 'Not committed').padEnd(NAME + 14)} ${n}`;
  function paint(ed) {
    const lines = CHANGED_BY.get(keyOfModel(ed.getModel()));
    ed.updateOptions(lines ? { lineNumbers: (n) => (n <= lines.length ? words(lines[n - 1], n) : String(n)), lineNumbersMinChars: NAME + 20 } : { lineNumbers: 'on', lineNumbersMinChars: 5 });
  }
  function hide(key) {
    if (CHANGED_BY.delete(key)) editorsOf(key).forEach(paint);
  }
  async function showPeople(path) {
    const key = `file:${path}`;
    await saveByItself(key);
    if (isDirty(key)) return status(`Save ${base(path)} first: its lines have to match its commits.`, 'bad');
    const r = await api.call('file_last_changes', { path });
    if (!r.ok) return status(r.error, 'bad');
    CHANGED_BY.set(key, r.lines);
    openFile(path);
    if (D.open.has(key) && mdMode(tabOf(key)) !== 'raw') mdShow(tabOf(key), 'raw');
    return editorsOf(key).forEach(paint);
  }
  function wire(ed) {
    ed.onDidChangeModel(() => paint(ed));
    ed.onDidChangeModelContent(() => hide(keyOfModel(ed.getModel())));
  }
  const items = (path) => [{ label: 'File history', icon: 'history', value: 'history', onClick: () => commits(path) },
    CHANGED_BY.has(`file:${path}`) ? { label: 'Hide who changed each line', icon: 'person', value: 'people', onClick: () => hide(`file:${path}`) }
      : { label: 'Show who changed each line', icon: 'person', value: 'people', onClick: () => showPeople(path) }];
  return { items, wire };
})();
