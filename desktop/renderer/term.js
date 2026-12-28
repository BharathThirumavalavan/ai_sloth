(function () {
  const colours = () => {
    if (parent === window) return {};
    const bg = parent.cssHex('bg');
    document.documentElement.style.setProperty('--bg', bg);
    return { bg };
  };
  const themeOf = (c) => ({ background: c.bg || '#1a1b1e', foreground: '#cccccc', cursor: '#2fb3c7', cursorAccent: c.bg || '#1a1b1e', selectionBackground: '#167d8d88',
    black: '#000000', red: '#cd3131', green: '#0dbc79', yellow: '#e5e510', blue: '#2472c8', magenta: '#bc3fbc', cyan: '#11a8cd', white: '#e5e5e5',
    brightBlack: '#666666', brightRed: '#f14c4c', brightGreen: '#23d18b', brightYellow: '#f5f543', brightBlue: '#3b8eea', brightMagenta: '#d670d6', brightCyan: '#29b8db', brightWhite: '#e5e5e5' });
  const theme = themeOf(colours());
  const open = (uri) => window.onTermLink && window.onTermLink(uri);
  const term = new Terminal({ fontFamily: '"JetBrains Mono", monospace', fontSize: 14, fontWeight: 500, fontWeightBold: 700, lineHeight: 1, scrollback: 5000, allowProposedApi: true, theme,
    cursorBlink: false, cursorStyle: 'block', cursorInactiveStyle: 'outline', drawBoldTextInBrightColors: true, minimumContrastRatio: 4.5,
    fastScrollModifier: 'alt', fastScrollSensitivity: 5, scrollSensitivity: 1, smoothScrollDuration: 0, rightClickSelectsWord: false,
    linkHandler: { activate: (e, uri) => open(uri) } });
  const fit = new FitAddon.FitAddon();
  term.loadAddon(fit);
  const unicode = new Unicode11Addon.Unicode11Addon();
  term.loadAddon(unicode);
  term.unicode.activeVersion = '11';
  const register = term.registerLinkProvider.bind(term);
  let webLinks = null;
  term.registerLinkProvider = (p) => { webLinks = p; return register(p); };
  term.loadAddon(new WebLinksAddon.WebLinksAddon((e, uri) => open(uri)));
  term.registerLinkProvider = register;
  const search = new SearchAddon.SearchAddon();
  term.loadAddon(search);
  term.open(document.getElementById('term'));
  try {
    const gl = new WebglAddon.WebglAddon();
    gl.onContextLoss(() => gl.dispose());
    term.loadAddon(gl);
    window.termDrawnBy = 'graphics card';
  } catch { window.termDrawnBy = 'page elements'; }

  search.onDidChangeResults(({ resultIndex, resultCount }) => window.onTermFound?.(resultIndex, resultCount));
  window.termSearch = ({ text, matchCase, wholeWord, regex, colour, by = 0 }) => {
    if (!text) { search.clearDecorations(); term.clearSelection(); return; }
    const decorations = { matchBackground: `${colour}4d`, matchOverviewRuler: colour, activeMatchBackground: `${colour}99`, activeMatchColorOverviewRuler: colour };
    (by < 0 ? search.findPrevious : search.findNext).call(search, text, { decorations, incremental: !by, caseSensitive: matchCase, wholeWord, regex });
  };
  term.attachCustomKeyEventHandler((e) => {
    if (e.type === 'keydown' && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); window.onTermFind?.(); return false; }
    if (e.type === 'keydown' && parent.passKey?.(e)) { e.preventDefault(); return false; }
    return true;
  });

  const size = () => { try { fit.fit(); } catch {} if (window.onTermSize) window.onTermSize(term.cols, term.rows); };
  new ResizeObserver(size).observe(document.body);
  term.onData((d) => window.onTermInput && window.onTermInput(d));
  term.onSelectionChange(() => { if (term.hasSelection()) parent.sloth?.copy(term.getSelection()); });
  window.termWrite = (bytes, done) => term.write(bytes, done);
  window.termReset = () => { term.reset(); size(); };
  window.termFocus = () => term.focus();
  window.termLine = (n) => term.scrollToLine(Math.max(0, n - 1));
  window.termTheme = () => { term.options.theme = themeOf(colours()); };
  window.termSize = () => [term.cols, term.rows];
  window.termText = () => {
    const b = term.buffer.active, out = [];
    for (let i = 0; i < b.length; i++) out.push(b.getLine(i).translateToString(true));
    return out.join('\n');
  };
  window.termLinksOn = (y) => new Promise((done) => webLinks.provideLinks(y, (links) => done((links || []).map((l) => l.text))));
  window.termUnicode = () => term.unicode.activeVersion;
  size();
  const family = term.options.fontFamily;
  Promise.all(['400', '700'].map((w) => document.fonts.load(`${w} 14px "JetBrains Mono"`))).then(() => {
    term.options.fontFamily = 'monospace';
    term.options.fontFamily = family;
    size();
  }).catch(() => {});
})();
