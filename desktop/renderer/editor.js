// VS Code's own editor (Monaco), loaded from this app's folder the first time a file or a change is opened. The page
// around the text keeps the window's look (its backgrounds, read from app.css :root, and its font); the code itself is
// coloured as the user's VS Code colours it: the One Dark Pro Darker theme (MIT), its colours mapped onto Monaco's
// token names below. A change is coloured as VS Code colours one. docs.js uses it.
(function (root) {
  let loading = null;
  const FONT = "'JetBrains Mono', 'DejaVu Sans Mono', ui-monospace, monospace";
  // What every editor and diff of the window shares: 13px on a 20px line; VS Code's minimap, as blocks, its slider on hover.
  const OPTIONS = { theme: 'sloth', fontFamily: FONT, fontSize: 14, lineHeight: 20, automaticLayout: true, minimap: { enabled: true, renderCharacters: false, showSlider: 'mouseover' },
    scrollBeyondLastLine: false, fixedOverflowWidgets: true, padding: { top: 8, bottom: 8 }, renderLineHighlightOnlyWhenFocus: true, occurrencesHighlight: 'off',
    scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8, useShadows: false }, overviewRulerBorder: false };
  // The language services Monaco runs for TypeScript need a large helper this app does not ship (tsWorker.js, 5.7 MB):
  // TypeScript is only coloured, and JavaScript's syntax errors come from main.js.
  const NO_TS = { completionItems: false, hovers: false, documentSymbols: false, definitions: false, references: false, documentHighlights: false,
    rename: false, diagnostics: false, documentRangeFormattingEdits: false, signatureHelp: false, onTypeFormattingEdits: false, codeActions: false, inlayHints: false };

  // One Dark Pro Darker's colours (themes/OneDark-Pro-darker.json), by Monaco token name. A name matches its longer
  // forms too: "string" colours "string.js"; ".yaml" and the like are the language's own (YAML keys are "type.yaml").
  const ONE = { fg: '#abb2bf', red: '#e06c75', green: '#98c379', yellow: '#e5c07b', blue: '#61afef', purple: '#c678dd', cyan: '#56b6c2', orange: '#d19a66', grey: '#7f848e' };
  const RULES = {
    '': [ONE.fg], comment: [ONE.grey, 'italic'], keyword: [ONE.purple], 'keyword.flow': [ONE.purple], string: [ONE.green], 'string.escape': [ONE.cyan],
    number: [ONE.orange], regexp: [ONE.cyan], type: [ONE.yellow], 'type.identifier': [ONE.yellow], function: [ONE.blue], namespace: [ONE.yellow],
    identifier: [ONE.fg], 'identifier.js': [ONE.red], 'identifier.ts': [ONE.red], variable: [ONE.red], 'variable.predefined': [ONE.yellow],
    constant: [ONE.orange], predefined: [ONE.cyan], annotation: [ONE.yellow], operator: [ONE.cyan], delimiter: [ONE.fg], tag: [ONE.red],
    metatag: [ONE.red], 'attribute.name': [ONE.orange], 'attribute.value': [ONE.green], 'attribute.name.css': [ONE.fg], 'attribute.value.css': [ONE.orange],
    'type.yaml': [ONE.red], 'keyword.yaml': [ONE.orange], 'string.key.json': [ONE.red], 'string.value.json': [ONE.green], 'keyword.json': [ONE.cyan],
    'keyword.md': [ONE.red], 'string.link.md': [ONE.blue], 'variable.md': [ONE.green], strong: [ONE.orange, 'bold'], emphasis: [ONE.purple, 'italic'],
    'variable.sh': [ONE.red], 'key.toml': [ONE.red], 'key.ini': [ONE.red] };
  // The colour and style of one token name (the longest rule that is its start), for code coloured outside an editor.
  function styleOf(type) {
    for (let t = type; ; t = t.slice(0, Math.max(0, t.lastIndexOf('.')))) {
      if (RULES[t]) return RULES[t];
      if (!t) return RULES[''];
    }
  }
  // A change is a soft tint of the success and fail containers, with a thin mark in the gutter.
  const diffColours = (t) => ({ 'diffEditor.insertedLineBackground': `${t('color-success-container')}66`, 'diffEditor.insertedTextBackground': `${t('color-success-container')}66`,
    'diffEditor.removedLineBackground': `${t('color-fail-container')}66`, 'diffEditor.removedTextBackground': `${t('color-fail-container')}66`,
    'diffEditorGutter.insertedLineBackground': '#00000000', 'diffEditorGutter.removedLineBackground': '#00000000' });

  function theme(monaco) {
    const t = cssHex;
    const rules = Object.entries(RULES).map(([token, [colour, fontStyle]]) => ({ token, foreground: colour.slice(1), ...(fontStyle && { fontStyle }) }));
    monaco.editor.defineTheme('sloth', { base: 'vs-dark', inherit: true, rules, colors: { ...diffColours(t),
      'editor.background': t('bg'), 'editor.foreground': ONE.fg, 'editorGutter.background': t('bg'),
      'editorLineNumber.foreground': t('faint'), 'editorLineNumber.activeForeground': t('text'),
      'editor.lineHighlightBackground': t('ask'), 'editor.lineHighlightBorder': '#00000000',
      'editor.selectionBackground': '#167d8d88', 'editor.inactiveSelectionBackground': '#167d8d44', 'editor.selectionHighlightBackground': '#167d8d33',
      'editor.findMatchBackground': t('color-warn-container'), 'editor.findMatchHighlightBackground': `${t('color-warn-container')}99`, 'editorCursor.foreground': '#2fb3c7',
      'editorIndentGuide.background1': t('line'), 'editorIndentGuide.activeBackground1': t('edge'), 'editorWhitespace.foreground': t('edge'),
      'editorWidget.background': t('side'), 'editorWidget.border': t('edge'), 'editorHoverWidget.background': t('side'), 'editorHoverWidget.border': t('edge'),
      'menu.background': t('side'), 'menu.border': t('edge'), 'menu.selectionBackground': t('band'),
      'input.background': t('bg'), 'input.border': t('edge'), 'inputOption.activeBorder': t('accent'), 'focusBorder': t('accent'),
      'scrollbarSlider.background': '#5f626866', 'scrollbarSlider.hoverBackground': '#5f6268aa', 'scrollbarSlider.activeBackground': '#5f6268',
      'diffEditor.diagonalFill': '#00000000', 'diffEditor.unchangedRegionBackground': t('side'), 'diffEditor.unchangedRegionForeground': t('dim'),
      'diffEditor.border': t('line'), 'editorOverviewRuler.border': '#00000000',
      'editorError.foreground': t('red'), 'editorWarning.foreground': t('amber'),
      'editorOverviewRuler.errorForeground': t('red'), 'editorOverviewRuler.warningForeground': t('amber') } });
  }

  // Syntax errors, shown as VS Code shows them: a wavy underline, the message on hover, a mark beside the scroll bar.
  // JSON and CSS are checked by Monaco's own helpers (workers; its HTML helper has no check); these by main.js, after
  // each pause in typing.
  const CHECKED = new Set(['python', 'yaml', 'shell', 'javascript']), OWNER = 'syntax';
  function marker(monaco, model, { line, col, endLine, endCol, message, source }) {
    let l = Math.min(Math.max(1, line | 0), model.getLineCount());
    const at = l;
    while (l > 1 && !model.getLineContent(l).trim()) l--;  // the file ended too soon: its last line with text is marked
    const max = model.getLineMaxColumn(l);
    let start = Math.min(Math.max(1, col | 0), max), end = (endLine ?? line) === line && endCol > start ? Math.min(endCol, max) : start + 1;
    if (l !== at || !col || start >= max) [start, end] = [model.getLineFirstNonWhitespaceColumn(l) || 1, max];  // no place on the line: all of it
    return { severity: monaco.MarkerSeverity.Error, message, source, startLineNumber: l, startColumn: start, endLineNumber: l, endColumn: end };
  }
  function checkSyntax(monaco) {
    monaco.editor.onDidCreateModel((model) => {
      let timer = null;
      const run = async () => {
        const lang = model.getLanguageId(), version = model.getVersionId();
        if (!CHECKED.has(lang) || model.isDisposed()) return;
        const r = await root.sloth.checkSyntax(lang, model.getValue(monaco.editor.EndOfLinePreference.LF));
        if (model.isDisposed() || model.getVersionId() !== version) return;  // typed since: the next pause checks again
        monaco.editor.setModelMarkers(model, OWNER, (r?.markers || []).map((m) => marker(monaco, model, m)));
      };
      model.onDidChangeContent(() => { clearTimeout(timer); timer = setTimeout(run, 500); });
      model.onDidChangeLanguage(() => { monaco.editor.setModelMarkers(model, OWNER, []); run(); });
      model.onWillDispose(() => { clearTimeout(timer); monaco.editor.setModelMarkers(model, OWNER, []); });
      run();
    });
  }

  // How many errors and warnings a model has (its URI as a string), and a call when they change, with the URIs that did.
  const told = new Set();
  function problems(uri) {
    const monaco = root.monaco, all = monaco ? monaco.editor.getModelMarkers({ resource: monaco.Uri.parse(uri) }) : [];
    return { errors: all.filter((m) => m.severity === monaco.MarkerSeverity.Error).length, warnings: all.filter((m) => m.severity === monaco.MarkerSeverity.Warning).length };
  }
  const onProblems = (fn) => { told.add(fn); return () => told.delete(fn); };

  // VS Code colours a called name as a function; Monaco's own colouring of these languages does not tell it apart, so
  // one rule goes in front: a name followed by "(" is a function, a keyword stays a keyword. Set after Monaco's own
  // colouring is registered (a turn later), so it replaces that and is not replaced by it.
  const CALLS = { typescript: 'common', javascript: 'common', python: 'root' };
  function callsAsFunctions(monaco) {
    for (const [id, state] of Object.entries(CALLS)) {
      monaco.languages.onLanguage(id, () => root.require([`vs/basic-languages/${id}/${id}`], ({ language: l }) => setTimeout(() => {
        const call = [/#?[a-zA-Z_$][\w$]*(?=\s*\()/, { cases: { '@keywords': 'keyword', '@default': 'function' } }];
        monaco.languages.setMonarchTokensProvider(id, { ...l, tokenizer: { ...l.tokenizer, [state]: [call, ...l.tokenizer[state]] } });
      })));
    }
  }

  // Monaco itself, once: its loader, then the editor, then the font measured. Resolves to the monaco namespace.
  function load() {
    loading = loading || new Promise((done, fail) => {
      const s = document.createElement('script');
      s.src = 'monaco/vs/loader.js';
      s.onerror = () => fail(new Error('The editor could not be loaded.'));
      s.onload = () => {
        const base = new URL('monaco/', location.href).href;  // a full address: the editor's helpers run from it
        root.require.config({ paths: { vs: `${base}vs` } });
        // The helpers' workers start from a blob (the page's rules allow only those), which loads them from this folder.
        const worker = URL.createObjectURL(new Blob([`self.MonacoEnvironment = { baseUrl: '${base}' }; importScripts('${base}vs/base/worker/workerMain.js');`], { type: 'text/javascript' }));
        root.MonacoEnvironment = { getWorkerUrl: () => worker };
        root.require(['vs/editor/editor.main'], async () => {
          const { monaco } = root;
          for (const d of [monaco.languages.typescript.typescriptDefaults, monaco.languages.typescript.javascriptDefaults]) d.setModeConfiguration(NO_TS);
          theme(monaco);
          callsAsFunctions(monaco);
          checkSyntax(monaco);
          monaco.editor.onDidChangeMarkers((uris) => { const list = uris.map(String); told.forEach((fn) => fn(list)); });
          await document.fonts.load(`400 13px ${FONT}`).catch(() => {});
          monaco.editor.remeasureFonts();
          done(monaco);
        }, fail);
      };
      document.head.append(s);
    });
    return loading;
  }

  // A code block of a markdown preview, coloured as the editor colours that language: each line's tokens become spans
  // with their colour set (text through textContent only). False when the language is not one the editor knows.
  async function colourBlock(pre, name) {
    const monaco = await load(), want = String(name).toLowerCase();
    const lang = monaco.languages.getLanguages().find((l) => l.id === want || l.aliases?.some((a) => a.toLowerCase() === want) || l.extensions?.includes(`.${want}`));
    if (!lang) return false;
    await monaco.editor.colorize('', lang.id);  // the language's colouring is loaded on first use
    const text = pre.textContent, lines = text.split('\n'), tokens = monaco.editor.tokenize(text, lang.id);
    pre.replaceChildren(...lines.flatMap((line, i) => [...(tokens[i] || []).map((tk, j, all) => {
      const [colour, style] = styleOf(tk.type), span = document.createElement('span');
      span.textContent = line.slice(tk.offset, all[j + 1]?.offset ?? line.length);
      span.style.color = colour;
      if (style === 'italic') span.style.fontStyle = 'italic'; else if (style === 'bold') span.style.fontWeight = '600';
      return span;
    }), i < lines.length - 1 ? '\n' : '']));
    pre.classList.add('coloured');
    return true;
  }

  // the theme's colours changed: every open editor takes them at once
  const retheme = () => loading?.then((monaco) => { theme(monaco); monaco.editor.setTheme('sloth'); });

  // A Markdown text being written (a note, a skill): an editor of its own on the files' options, with no minimap.
  // Ctrl+S and Esc (no find or suggestion open) call onSave and onRevert; dispose() ends it with its model.
  function writer(host, text, { label, placeholder, focus = true, onChange, onSave, onRevert } = {}) {
    const w = { model: null, ed: null, gone: false, get value() { return w.model ? w.model.getValue() : text; },
      dispose() { w.gone = true; w.ed?.dispose(); w.model?.dispose(); } };
    load().then((monaco) => {
      if (w.gone) return;
      w.model = monaco.editor.createModel(text, 'markdown');
      w.ed = monaco.editor.create(host, { ...OPTIONS, model: w.model, minimap: { enabled: false }, wordWrap: 'on', ariaLabel: label, placeholder });
      w.ed.addAction({ id: 'sloth.save', label: 'Save', keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS], run: () => onSave?.() });
      w.ed.addAction({ id: 'sloth.revert', label: 'Revert changes', keybindings: [monaco.KeyCode.Escape], precondition: '!findWidgetVisible && !suggestWidgetVisible', run: () => onRevert?.() });
      w.model.onDidChangeContent(() => onChange?.(w.model.getValue()));
      if (focus) w.ed.focus();
    });
    return w;
  }

  // Room under the last line and quiet words saying the text ends there: a view zone, so it has no line number and
  // nothing in it is selected. Placed again when the editor gets a model or its lines change; no words: the room alone.
  function endMark(ed, words, icon) {
    const node = document.createElement('div'), row = document.createElement('div');  // Monaco sets the zone's own display
    row.className = 'end-mark flex select-none items-center gap-2 pl-4 pt-4 font-sans text-label-medium text-on-surface-variant';
    if (words) row.append(root.M3.icon(icon, { size: 18 }), words);
    node.append(row);
    let id = null, after = 0;
    const place = (again) => {
      const lines = ed.getModel()?.getLineCount() || 0;
      if (lines === after && !again) return;
      after = lines;
      ed.changeViewZones((a) => { if (id) a.removeZone(id); id = lines ? a.addZone({ afterLineNumber: lines, heightInPx: 72, domNode: node, showInHiddenAreas: true }) : null; });
    };
    ed.onDidChangeModel(() => place(true));
    ed.onDidChangeModelContent(() => place());
    place(true);
  }

  root.Editor = { load, OPTIONS, colourBlock, styleOf, problems, onProblems, retheme, writer, endMark };
})(window);
