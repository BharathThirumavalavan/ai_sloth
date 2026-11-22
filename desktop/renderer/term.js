// One real terminal, inside a small page of its own. The window's page hands it what the session prints
// (window.termWrite) and takes what the user types and the size it has (window.onTermInput, window.onTermSize).
(function () {
  const term = new Terminal({ fontFamily: '"JetBrains Mono", monospace', fontSize: 14, cursorBlink: true, scrollback: 5000, allowProposedApi: true,
    // a link the session prints: a click hands it to the window, which opens it in the browser (no question box first)
    linkHandler: { activate: (e, uri) => window.onTermLink && window.onTermLink(uri) },
    theme: { background: '#1a1b1e', foreground: '#d7d9dc', cursor: '#2fb3c7', selectionBackground: '#167d8d88' } });
  const fit = new FitAddon.FitAddon();
  term.loadAddon(fit);
  term.open(document.getElementById('term'));
  // Drawn by the graphics card: Claude Code repaints much of its screen on every key, and drawing that with page
  // elements falls behind the typing. Where it cannot start, or the card drops it, the plain drawing takes over.
  try {
    const gl = new WebglAddon.WebglAddon();
    gl.onContextLoss(() => gl.dispose());
    term.loadAddon(gl);
    window.termDrawnBy = 'graphics card';
  } catch { window.termDrawnBy = 'page elements'; }
  const size = () => { try { fit.fit(); } catch { /* not laid out yet */ } if (window.onTermSize) window.onTermSize(term.cols, term.rows); };
  new ResizeObserver(size).observe(document.body);
  term.onData((d) => window.onTermInput && window.onTermInput(d));
  window.termWrite = (bytes) => term.write(bytes);
  window.termReset = () => { term.reset(); size(); };
  window.termFocus = () => term.focus();
  window.termSize = () => [term.cols, term.rows];
  window.termText = () => {  // what the terminal holds, as text (a test reads it: the graphics card draws no page elements)
    const b = term.buffer.active, out = [];
    for (let i = 0; i < b.length; i++) out.push(b.getLine(i).translateToString(true));
    return out.join('\n');
  };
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
