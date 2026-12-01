// One real terminal, inside a small page of its own. The window's page hands it what the session prints
// (window.termWrite) and takes what the user types and the size it has (window.onTermInput, window.onTermSize).
// It behaves as VS Code's terminal does (the same engine, xterm.js): its colours (the window's background), a block
// cursor that does not blink, links that open on a click, Ctrl+F to find, wide characters measured right.
(function () {
  // VS Code's terminal colours (its dark theme), on the window's own background, text and teal (app.css :root)
  // The window's colours, also set on this page for term.css; a page opened on its own keeps term.css's fallbacks.
  const colours = () => {
    if (parent === window) return {};
    const c = Object.fromEntries(['bg', 'side', 'band', 'edge', 'text', 'body', 'dim', 'accent'].map((n) => [n, parent.cssHex(n)]));
    for (const [n, v] of Object.entries(c)) document.documentElement.style.setProperty(`--${n}`, v);
    return c;
  };
  const themeOf = (c) => ({ background: c.bg || '#1a1b1e', foreground: '#cccccc', cursor: '#2fb3c7', cursorAccent: c.bg || '#1a1b1e', selectionBackground: '#167d8d88',
    black: '#000000', red: '#cd3131', green: '#0dbc79', yellow: '#e5e510', blue: '#2472c8', magenta: '#bc3fbc', cyan: '#11a8cd', white: '#e5e5e5',
    brightBlack: '#666666', brightRed: '#f14c4c', brightGreen: '#23d18b', brightYellow: '#f5f543', brightBlue: '#3b8eea', brightMagenta: '#d670d6', brightCyan: '#29b8db', brightWhite: '#e5e5e5' });
  const theme = themeOf(colours());
  const open = (uri) => window.onTermLink && window.onTermLink(uri);
  const term = new Terminal({ fontFamily: '"JetBrains Mono", monospace', fontSize: 15, lineHeight: 1, scrollback: 5000, allowProposedApi: true, theme,
    cursorBlink: false, cursorStyle: 'block', cursorInactiveStyle: 'outline', drawBoldTextInBrightColors: true, minimumContrastRatio: 4.5,
    fastScrollModifier: 'alt', fastScrollSensitivity: 5, scrollSensitivity: 1, smoothScrollDuration: 0, rightClickSelectsWord: false,
    // a link the session prints (as a link, or as a plain address): a click hands it to the window, which opens it in the browser
    linkHandler: { activate: (e, uri) => open(uri) } });
  const fit = new FitAddon.FitAddon();
  term.loadAddon(fit);
  const unicode = new Unicode11Addon.Unicode11Addon();
  term.loadAddon(unicode);
  term.unicode.activeVersion = '11';  // emoji and East Asian letters take two columns, as in VS Code
  const register = term.registerLinkProvider.bind(term);
  let webLinks = null;
  term.registerLinkProvider = (p) => { webLinks = p; return register(p); };  // kept for termLinksOn (the test)
  term.loadAddon(new WebLinksAddon.WebLinksAddon((e, uri) => open(uri)));
  term.registerLinkProvider = register;
  const search = new SearchAddon.SearchAddon();
  term.loadAddon(search);
  term.open(document.getElementById('term'));
  // Drawn by the graphics card: Claude Code repaints much of its screen on every key, and drawing that with page
  // elements falls behind the typing. Where it cannot start, or the card drops it, the plain drawing takes over.
  try {
    const gl = new WebglAddon.WebglAddon();
    gl.onContextLoss(() => gl.dispose());
    term.loadAddon(gl);
    window.termDrawnBy = 'graphics card';
  } catch { window.termDrawnBy = 'page elements'; }

  // Find, as VS Code's terminal: Ctrl+F (or Ctrl+Shift+F) opens a box at the top right; Enter and Shift+Enter move
  // through the matches, every one marked; Escape closes it and gives the keyboard back to the terminal.
  const $ = (id) => document.getElementById(id), box = $('find'), input = $('find-text'), count = $('find-count');
  const marks = { matchBackground: '#167d8d55', matchOverviewRuler: '#167d8d', activeMatchBackground: '#167d8dcc', activeMatchColorOverviewRuler: '#2fb3c7' };
  const find = (back = false, incremental = false) => (back ? search.findPrevious : search.findNext).call(search, input.value, { decorations: marks, incremental });
  search.onDidChangeResults(({ resultIndex, resultCount }) => {
    count.textContent = !input.value ? '' : resultCount ? `${resultIndex + 1} of ${resultCount}` : 'No results';
    window.termFound = resultCount;
  });
  const showFind = () => { box.hidden = false; input.focus(); input.select(); if (input.value) find(false, true); };
  const hideFind = () => { box.hidden = true; search.clearDecorations(); term.focus(); };
  term.attachCustomKeyEventHandler((e) => {
    if (e.type === 'keydown' && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); showFind(); return false; }
    if (e.type === 'keydown' && parent.passKey?.(e)) { e.preventDefault(); return false; }
    return true;
  });
  input.addEventListener('input', () => find(false, true));  // as typed: the match stays where it is while it still fits
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); find(e.shiftKey); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); hideFind(); }
  });
  $('find-next').addEventListener('click', () => find(false));
  $('find-prev').addEventListener('click', () => find(true));
  $('find-close').addEventListener('click', hideFind);

  const size = () => { try { fit.fit(); } catch { /* not laid out yet */ } if (window.onTermSize) window.onTermSize(term.cols, term.rows); };
  new ResizeObserver(size).observe(document.body);
  term.onData((d) => window.onTermInput && window.onTermInput(d));
  term.onSelectionChange(() => { if (term.hasSelection()) parent.sloth?.copy(term.getSelection()); });  // copy on select, as VS Code's copyOnSelection
  window.termWrite = (bytes) => term.write(bytes);
  window.termReset = () => { term.reset(); size(); };
  window.termFocus = () => term.focus();
  window.termTheme = () => { term.options.theme = themeOf(colours()); };
  window.termSize = () => [term.cols, term.rows];
  window.termText = () => {  // what the terminal holds, as text (a test reads it: the graphics card draws no page elements)
    const b = term.buffer.active, out = [];
    for (let i = 0; i < b.length; i++) out.push(b.getLine(i).translateToString(true));
    return out.join('\n');
  };
  // for the window test: find as the user does, and the addresses on one line (1-based) that a click would open
  window.termFind = (text) => { showFind(); input.value = text; find(false, true); return new Promise((done) => setTimeout(() => done({ open: !box.hidden, found: window.termFound || 0 }), 150)); };
  window.termLinksOn = (y) => new Promise((done) => webLinks.provideLinks(y, (links) => done((links || []).map((l) => l.text))));
  window.termUnicode = () => term.unicode.activeVersion;
  size();
  // Nothing on this page asks for the font file until the terminal draws, so the first drawing uses the fallback.
  // Once the file is in, setting the font again makes the terminal measure and draw with it.
  const family = term.options.fontFamily;
  Promise.all(['400', '700'].map((w) => document.fonts.load(`${w} 14px "JetBrains Mono"`))).then(() => {
    term.options.fontFamily = 'monospace';
    term.options.fontFamily = family;
    size();
  }).catch(() => { /* the fallback font stays */ });
})();
