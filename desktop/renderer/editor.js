(function (root) {
  let loading = null;
  const FONT = "'JetBrains Mono', 'DejaVu Sans Mono', ui-monospace, monospace";
  const OPTIONS = { theme: 'sloth', fontFamily: FONT, fontSize: 14, lineHeight: 21, automaticLayout: true, minimap: { enabled: true, renderCharacters: false, showSlider: 'mouseover' },
    scrollBeyondLastLine: false, fixedOverflowWidgets: true, padding: { top: 8, bottom: 8 }, renderLineHighlightOnlyWhenFocus: true, occurrencesHighlight: 'off',
    scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8, useShadows: false }, overviewRulerBorder: false, dropIntoEditor: { enabled: false }, colorDecorators: true, contextmenu: false };
  const NO_TS = { completionItems: false, hovers: false, documentSymbols: false, definitions: false, references: false, documentHighlights: false,
    rename: false, diagnostics: false, documentRangeFormattingEdits: false, signatureHelp: false, onTypeFormattingEdits: false, codeActions: false, inlayHints: false };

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
  function styleOf(type) {
    for (let t = type; ; t = t.slice(0, Math.max(0, t.lastIndexOf('.')))) {
      if (RULES[t]) return RULES[t];
      if (!t) return RULES[''];
    }
  }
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
      'editor.selectionBackground': `${t('color-primary')}55`, 'editor.inactiveSelectionBackground': `${t('color-primary')}33`, 'editor.selectionHighlightBackground': `${t('color-primary')}26`,
      'editor.findMatchBackground': `${t('color-primary')}66`, 'editor.findMatchBorder': t('color-primary'), 'editor.findMatchHighlightBackground': `${t('color-primary')}38`,
      'editorOverviewRuler.findMatchForeground': `${t('color-primary')}99`, 'minimap.findMatchHighlight': `${t('color-primary')}99`, 'editorOverviewRuler.selectionHighlightForeground': `${t('color-primary')}66`, 'editorCursor.foreground': '#2fb3c7',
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

  const CHECKED = new Set(['python', 'yaml', 'shell', 'javascript']), OWNER = 'syntax';
  function marker(monaco, model, { line, col, endLine, endCol, message, source }) {
    let l = Math.min(Math.max(1, line | 0), model.getLineCount());
    const at = l;
    while (l > 1 && !model.getLineContent(l).trim()) l--;
    const max = model.getLineMaxColumn(l);
    let start = Math.min(Math.max(1, col | 0), max), end = (endLine ?? line) === line && endCol > start ? Math.min(endCol, max) : start + 1;
    if (l !== at || !col || start >= max) [start, end] = [model.getLineFirstNonWhitespaceColumn(l) || 1, max];
    return { severity: monaco.MarkerSeverity.Error, message, source, startLineNumber: l, startColumn: start, endLineNumber: l, endColumn: end };
  }
  function checkSyntax(monaco) {
    monaco.editor.onDidCreateModel((model) => {
      let timer = null;
      const run = async () => {
        const lang = model.getLanguageId(), version = model.getVersionId();
        if (!CHECKED.has(lang) || model.isDisposed()) return;
        const r = await root.sloth.checkSyntax(lang, model.getValue(monaco.editor.EndOfLinePreference.LF));
        if (model.isDisposed() || model.getVersionId() !== version) return;
        monaco.editor.setModelMarkers(model, OWNER, (r?.markers || []).map((m) => marker(monaco, model, m)));
      };
      model.onDidChangeContent(() => { clearTimeout(timer); timer = setTimeout(run, 500); });
      model.onDidChangeLanguage(() => { monaco.editor.setModelMarkers(model, OWNER, []); run(); });
      model.onWillDispose(() => { clearTimeout(timer); monaco.editor.setModelMarkers(model, OWNER, []); });
      run();
    });
  }

  const COLOUR_CODE = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3})\b|\b(?:rgba?|hsla?)\([^()\n]*\)/gi, OWN_COLOURS = new Set(['css', 'scss', 'less']);
  const paint = document.createElement('canvas').getContext('2d');
  function colourOf(text) {
    if (!CSS.supports('color', text)) return null;
    paint.fillStyle = text;
    const said = paint.fillStyle, hex = /^#(..)(..)(..)$/.exec(said), parts = hex ? hex.slice(1).map((x) => parseInt(x, 16)) : said.match(/[\d.]+/g).map(Number);
    return { red: parts[0] / 255, green: parts[1] / 255, blue: parts[2] / 255, alpha: parts[3] ?? 1 };
  }
  function colourText({ red, green, blue, alpha }, asHex) {
    const [r, g, b] = [red, green, blue].map((v) => Math.round(v * 255)), a = Math.round(alpha * 100) / 100;
    if (!asHex) return `${a < 1 ? 'rgba' : 'rgb'}(${[r, g, b, ...(a < 1 ? [a] : [])].join(', ')})`;
    return `#${[r, g, b, ...(a < 1 ? [Math.round(alpha * 255)] : [])].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  }
  function colourSwatches(monaco) {
    const languages = monaco.languages.getLanguages().map((l) => l.id).filter((id) => !OWN_COLOURS.has(id));
    monaco.languages.registerColorProvider(languages, {
      provideDocumentColors: (model) => [...model.getValue().matchAll(COLOUR_CODE)].map((m) => {
        const color = colourOf(m[0]), from = model.getPositionAt(m.index), to = model.getPositionAt(m.index + m[0].length);
        return color && { color, range: { startLineNumber: from.lineNumber, startColumn: from.column, endLineNumber: to.lineNumber, endColumn: to.column } };
      }).filter(Boolean),
      provideColorPresentations: (model, { color, range }) => {
        const was = model.getValueInRange(range), locked = monaco.editor.getEditors().some((e) => e.getModel() === model && e.getOption(monaco.editor.EditorOption.readOnly));
        const label = locked ? was : colourText(color, was.startsWith('#'));
        return [{ label, textEdit: { range, text: label } }];
      },
    });
  }

  const MENU = [
    [['sloth.comment-add', 'add_comment'], ['sloth.ask-chat', 'forum'], ['sloth.comment', 'add_comment'], ['sloth.discard', 'undo'], ['sloth.definition', 'near_me'], ['editor.action.quickOutline', 'list', 'Go to symbol…']],
    [['editor.action.rename', 'edit', 'Rename symbol'], ['editor.action.changeAll', 'find_replace', 'Change all occurrences'], ['editor.action.formatDocument', 'format_align_left', 'Format document'], ['editor.action.formatSelection', 'format_align_left', 'Format selection']],
    [['editor.action.clipboardCutAction', 'content_cut', 'Cut'], ['editor.action.clipboardCopyAction', 'content_copy', 'Copy'], ['editor.action.clipboardPasteAction', 'content_paste', 'Paste']],
    [['editor.action.quickCommand', 'terminal', 'Command palette']],
  ];
  const NEEDS_WRITING = new Set(['editor.action.clipboardCutAction', 'editor.action.clipboardPasteAction']);
  function editorMenu(ed) {
    const locked = ed.getOption(root.monaco.editor.EditorOption.readOnly);
    const offers = (id) => (id.includes('clipboard') ? !(locked && NEEDS_WRITING.has(id)) : !!ed.getAction(id)?.isSupported());
    const keys = (id) => ed._standaloneKeybindingService?.lookupKeybinding(id)?.getLabel() || '';
    const items = MENU.map((group) => group.filter(([id]) => offers(id)).map(([id, icon, label]) =>
      ({ label: label || ed.getAction(id).label, icon, value: id, shortcut: keys(id), onClick: () => { ed.focus(); ed.trigger('menu', id); } })));
    return items.filter((group) => group.length).flatMap((group, i) => (i ? ['divider', ...group] : group));
  }
  function wireMenu(ed) {
    const open = (at) => {
      ed.focus();
      root.hidePill?.();
      root.M3.menu({ label: 'Editor', items: editorMenu(ed) }).open(ed.getDomNode().querySelector('textarea, .native-edit-context'), root.M3.atPointer(at));
    };
    ed.onContextMenu((e) => { e.event.preventDefault(); if (e.target.position) open({ clientX: e.event.browserEvent.clientX, clientY: e.event.browserEvent.clientY }); });
    const { KeyCode } = root.monaco;
    ed.onKeyDown((e) => {
      if (e.keyCode !== KeyCode.ContextMenu && !(e.keyCode === KeyCode.F10 && e.shiftKey)) return;
      e.preventDefault();
      e.stopPropagation();
      const caret = ed.getScrolledVisiblePosition(ed.getPosition()), box = ed.getDomNode().getBoundingClientRect();
      open({ clientX: box.left + (caret?.left || 0), clientY: box.top + (caret ? caret.top + caret.height : 0) });
    });
  }

  const told = new Set();
  function problems(uri) {
    const monaco = root.monaco, all = monaco ? monaco.editor.getModelMarkers({ resource: monaco.Uri.parse(uri) }) : [];
    return { errors: all.filter((m) => m.severity === monaco.MarkerSeverity.Error).length, warnings: all.filter((m) => m.severity === monaco.MarkerSeverity.Warning).length };
  }
  const onProblems = (fn) => { told.add(fn); return () => told.delete(fn); };

  const CALL = /#?[a-zA-Z_$][\w$]*(?=\s*\()/, COMMAND = /^[a-z][\w./-]*(?=\s|$)/;
  const CALLS = { typescript: ['common', CALL], javascript: ['common', CALL], python: ['root', CALL], shell: ['root', COMMAND] };
  const callsReady = {};
  const callsAsFunctions = (monaco, id) => (CALLS[id] ? callsReady[id] ??= new Promise((done, fail) => {
    const [state, name] = CALLS[id];
    root.require([`vs/basic-languages/${id}/${id}`], ({ language: l }) => setTimeout(() => {
      const call = [name, { cases: { '@keywords': 'keyword', '@default': 'function' } }];
      monaco.languages.setMonarchTokensProvider(id, { ...l, tokenizer: { ...l.tokenizer, [state]: [call, ...l.tokenizer[state]] } });
      done();
    }), fail);
  }) : null);

  function load() {
    loading = loading || new Promise((done, fail) => {
      const s = document.createElement('script');
      s.src = 'monaco/vs/loader.js';
      s.onerror = () => fail(new Error('The editor could not be loaded.'));
      s.onload = () => {
        const base = new URL('monaco/', location.href).href;
        root.require.config({ paths: { vs: `${base}vs` } });
        const worker = URL.createObjectURL(new Blob([`self.MonacoEnvironment = { baseUrl: '${base}' }; importScripts('${base}vs/base/worker/workerMain.js');`], { type: 'text/javascript' }));
        root.MonacoEnvironment = { getWorkerUrl: () => worker };
        root.require(['vs/editor/editor.main'], async () => {
          const { monaco } = root;
          for (const d of [monaco.languages.typescript.typescriptDefaults, monaco.languages.typescript.javascriptDefaults]) d.setModeConfiguration(NO_TS);
          theme(monaco);
          for (const id of Object.keys(CALLS)) monaco.languages.onLanguage(id, () => callsAsFunctions(monaco, id));
          colourSwatches(monaco);
          checkSyntax(monaco);
          monaco.editor.onDidCreateEditor((ed) => { wireMenu(ed); root.EditorFind.wire(ed); });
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

  const onBothThemes = (colour) => `light-dark(color-mix(in srgb, ${root.MD.onLight(colour)} 75%, black), ${colour})`;
  root.M3.colourCode = async (text, name) => {
    const monaco = await load(), want = String(name).toLowerCase();
    const lang = monaco.languages.getLanguages().find((l) => l.id === want || l.aliases?.some((a) => a.toLowerCase() === want) || l.extensions?.includes(`.${want}`));
    if (!lang) return null;
    await monaco.editor.colorize('', lang.id);
    await callsAsFunctions(monaco, lang.id);
    const tokens = monaco.editor.tokenize(text, lang.id);
    return text.split('\n').map((line, i) => (tokens[i] || []).map((tk, j, all) => {
      const [colour, style] = styleOf(tk.type), span = document.createElement('span');
      span.textContent = line.slice(tk.offset, all[j + 1]?.offset ?? line.length);
      span.style.color = onBothThemes(colour);
      if (style === 'italic') span.style.fontStyle = 'italic'; else if (style === 'bold') span.style.fontWeight = '600';
      return span;
    }));
  };

  const retheme = () => loading?.then((monaco) => { theme(monaco); monaco.editor.setTheme('sloth'); });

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

  function endMark(ed, words) {
    const node = document.createElement('div'), row = document.createElement('div');
    row.className = 'end-mark select-none';
    row.setAttribute('role', 'separator');
    if (words) row.setAttribute('aria-label', words);
    node.append(row);
    let id = null, after = 0;
    const place = (again) => {
      const lines = ed.getModel()?.getLineCount() || 0;
      if (lines === after && !again) return;
      after = lines;
      ed.changeViewZones((a) => { if (id) a.removeZone(id); id = lines ? a.addZone({ afterLineNumber: lines, heightInPx: 96, domNode: node, showInHiddenAreas: true }) : null; });
    };
    ed.onDidChangeModel(() => place(true));
    ed.onDidChangeModelContent(() => place());
    place(true);
  }

  root.Editor = { load, OPTIONS, styleOf, problems, onProblems, retheme, writer, endMark };
})(window);
