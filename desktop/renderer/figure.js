(function (root) {
  const STEP = /^\s*%%\s*step\b/i;

  function frames(source) {
    const lines = String(source).split('\n');
    const marks = lines.flatMap((line, i) => (STEP.test(line) ? [i] : []));
    return [...marks.slice(1).map((i) => lines.slice(0, i).join('\n')), String(source)];
  }

  const FONT = "'Plus Jakarta Sans', sans-serif";
  const C = { bg: '#141517', box: '#222327', band: '#2b2d31', edge: '#5a5d63', line: '#33353a', text: '#e6e6e6', body: '#b8bbc0', dim: '#8a8d93' };
  const PALETTE = ['#2ba3b7', '#d9b25f', '#7fbf8f', '#e08a7a', '#b9e4e8', '#9699a0'];
  const CONFIG = {
    startOnLoad: false, securityLevel: 'strict', htmlLabels: false, flowchart: { htmlLabels: false }, suppressErrorRendering: true,
    fontFamily: FONT, theme: 'base', xyChart: { titleFontSize: 14 },
    themeCSS: '.flowchart-link { stroke-width: 1.5px; } .node rect { rx: 12px; ry: 12px; } .edgeLabel rect { opacity: 1; }',
    themeVariables: {
      darkMode: true, background: C.bg, fontFamily: FONT, fontSize: '13px',
      primaryColor: C.box, primaryTextColor: C.text, primaryBorderColor: C.edge, secondaryColor: C.band, tertiaryColor: C.bg,
      lineColor: C.dim, textColor: C.body, clusterBkg: '#17181b', clusterBorder: C.line, edgeLabelBackground: C.bg,
      pieOpacity: '1', pieStrokeColor: C.bg, pieOuterStrokeColor: C.line, pieSectionTextColor: C.bg, pieTitleTextColor: C.text, pieLegendTextColor: C.body,
      pieTitleTextSize: '14px', pieSectionTextSize: '13px', pieLegendTextSize: '13px',
      ...Object.fromEntries(PALETTE.map((c, i) => [`pie${i + 1}`, c])),
      xyChart: { backgroundColor: C.bg, titleColor: C.text, plotColorPalette: PALETTE.join(','),
        xAxisLabelColor: C.body, xAxisTitleColor: C.dim, xAxisTickColor: C.edge, xAxisLineColor: C.edge,
        yAxisLabelColor: C.body, yAxisTitleColor: C.dim, yAxisTickColor: C.edge, yAxisLineColor: C.edge },
    },
  };

  const CARD = '#272b2b';
  const ON_CARD = { ...CONFIG, themeVariables: { ...CONFIG.themeVariables, primaryColor: CARD, primaryBorderColor: C.text, lineColor: C.text, edgeLabelBackground: CARD } };

  let lib = null, font = null, seq = 0;
  const load = () => (lib ||= new Promise((ok, fail) => {
    const s = Object.assign(document.createElement('script'), { src: 'vendor/mermaid.min.js' });
    s.onload = () => { root.mermaid.initialize(CONFIG); ok(root.mermaid); };
    s.onerror = () => { lib = null; fail(new Error('the diagram library did not load')); };
    document.head.append(s);
  }));
  const fontFace = () => (font ||= fetch('fonts/plus-jakarta-sans-latin-500-normal.woff2')
    .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject()))
    .then((b) => `@font-face { font-family: 'Plus Jakarta Sans'; font-weight: 500; src: url(data:font/woff2;base64,${btoa(String.fromCharCode(...new Uint8Array(b)))}); }`)
    .catch(() => ''));

  async function picture(mermaid, source) {
    mermaid.initialize(BOARD.test(source) ? ON_CARD : CONFIG);
    const { svg } = await mermaid.render(`fig-${++seq}`, source);
    const el = new DOMParser().parseFromString(svg, 'text/html').querySelector('svg');
    const [, , w, h] = (el.getAttribute('viewBox') || '').split(/[\s,]+/).map(Number);
    if (w && h) { el.setAttribute('width', w); el.setAttribute('height', h); el.style.maxWidth = ''; }
    const style = el.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'style');
    style.textContent = await fontFace();
    el.prepend(style);
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(el))}`;
  }

  const BOARD = /^\s*(?:%%[^\n]*\n\s*)*(flowchart|graph|stateDiagram(?:-v2)?|classDiagram(?:-v2)?|erDiagram)\b/;
  function key16(text) {
    let a = 0x811c9dc5, b = 0x01000193;
    for (let i = 0; i < text.length; i++) { a = Math.imul(a ^ text.charCodeAt(i), 0x01000193) >>> 0; b = Math.imul(b ^ text.charCodeAt(i), 0x85ebca6b) >>> 0; }
    return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
  }
  let board = null;
  const loadBoard = () => (board ||= Promise.resolve((root.EXCALIDRAW_ASSET_PATH = new URL('vendor/whiteboard/', document.baseURI).href)).then(() => import('./vendor/whiteboard/whiteboard.js')).then((m) => {
    document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: 'vendor/whiteboard/whiteboard.css' }));
    return m;
  }).catch((e) => { board = null; throw e; }));

  async function openBoard(fig, source) {
    const key = key16(source), host = make('div', 'fig-board h-120 w-full'), before = [...fig.childNodes];
    let timer = null, last = '', unsaved = null;
    const write = () => {
      clearTimeout(timer);
      const scene = unsaved;
      unsaved = null;
      return scene && root.sloth.call('whiteboard_save', { key, scene, outline: root.Outline.outline(scene.elements) });
    };
    const close = async () => {
      if (document.fullscreenElement === fig) await document.exitFullscreen();
      const r = await write();
      if (r && !r.ok) return say(r);
      fig.board?.destroy();
      delete fig.board;
      delete fig.dataset.board;
      fig.replaceChildren(...before);
      fig.querySelector('.fig-bar button')?.focus();
    };
    const closeButton = () => make('span', 'ml-auto flex', [root.M3.iconButton({ icon: 'close', label: 'Close whiteboard', size: 32, onClick: close })]);
    fig.replaceChildren(host);
    try {
      const [{ open }, kept] = await Promise.all([loadBoard(), root.sloth.call('whiteboard_load', { key })]);
      const save = (els) => {
        const scene = { elements: els.filter((e) => !e.isDeleted) }, text = JSON.stringify(scene);
        if (text === last) return;
        last = text;
        unsaved = scene;
        clearTimeout(timer);
        timer = setTimeout(write, 800);
      };
      fig.board = await open(host, { source, saved: kept.scene, onChange: save });
      fig.dataset.board = key;
      fig.append(make('div', 'fig-bar mt-2 flex items-center gap-2', [root.M3.button({ label: 'Send to session', icon: 'send', variant: 'tonal', onClick: (e) => sendBoard(fig, e.currentTarget, close) }),
        root.M3.fullScreenButton({ target: fig, size: 32 }), closeButton()]));
    } catch (e) {
      fig.replaceChildren(make('pre', 'fig-source', [source]), make('p', 'fig-error', [`The whiteboard could not open: ${String(e?.message || e).split('\n')[0]}`]),
        make('div', 'fig-bar mt-2 flex', [closeButton()]));
    }
  }

  async function sendBoard(fig, button, close) {
    if (button.dataset.sending) return;
    button.dataset.sending = '';
    try {
      const from = fig.closest('[data-from]')?.dataset.from;
      const to = (S.team?.chats || []).some((c) => c.name === from) ? from : await sessionToSend();
      if (!to) return;
      const line = `My version of your diagram:\n${root.Outline.outline(fig.board.api.getSceneElements())}`;
      const r = await root.M3.waveWhile(button, root.sloth.call('send', { line, files: [], role: to, plan_version: null }));
      if (!r.ok) return say(r);
      root.M3.motion.burst(button, 'bg-primary');
      status(`Sent to ${roleName(to)}`, 'ok');
      refreshTeam();
      await close();
    } finally { delete button.dataset.sending; }
  }

  const make = (tag, cls, kids = []) => { const e = document.createElement(tag); e.className = cls; e.append(...kids); return e; };
  const button = (label, onclick) => Object.assign(make('button', 'tiny', [label]), { type: 'button', onclick });

  function steps(imgs) {
    const n = imgs.length, still = root.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let at = 0, timer = null;
    const count = make('span', 'fig-count');
    const show = (k) => {
      at = Math.max(0, Math.min(n - 1, k));
      imgs.forEach((img, i) => img.classList.toggle('on', i === at));
      count.textContent = `${at + 1} of ${n}`;
      back.disabled = at === 0;
      next.disabled = at === n - 1;
    };
    const stop = () => { clearInterval(timer); timer = null; play.textContent = 'Play'; };
    const start = () => {
      if (at === n - 1) show(0);
      play.textContent = 'Pause';
      timer = setInterval(() => {
        if (!count.isConnected) return stop();
        show(at + 1);
        if (at === n - 1) stop();
      }, 1500);
    };
    const back = button('Back', () => { stop(); show(at - 1); });
    const next = button('Next', () => { stop(); show(at + 1); });
    const play = button('Play', () => (timer ? stop() : start()));
    play.disabled = still;
    if (still) play.title = 'Your system asks for reduced motion';
    show(still ? n - 1 : 0);
    return make('div', 'fig-steps', [back, count, next, play]);
  }

  async function draw(fig) {
    const source = fig.textContent, parts = frames(source);
    try {
      const mermaid = await load();
      const imgs = [];
      for (const [i, part] of parts.entries()) {
        imgs.push(Object.assign(document.createElement('img'), { src: await picture(mermaid, part),
          alt: parts.length > 1 ? `Diagram, step ${i + 1} of ${parts.length}` : 'Diagram' }));
      }
      fig.replaceChildren(make('div', 'fig-stage', imgs));
      if (imgs.length > 1) fig.append(steps(imgs));
      else {
        imgs[0].classList.add('on');
        if (BOARD.test(source) && root.sloth) fig.append(make('div', 'fig-bar mt-2', [root.M3.button({ label: 'Open as whiteboard', icon: 'draw', variant: 'tonal', onClick: () => openBoard(fig, source) })]));
      }
    } catch (e) {
      const why = String(e?.message || e).split('\n')[0].replace(/:$/, '');
      fig.replaceChildren(make('pre', 'fig-source', [source]), make('p', 'fig-error', [`This diagram could not be drawn: ${why}`]));
    }
  }

  function drawAll(within = document) {
    const figs = [...within.querySelectorAll('figure.mermaid:not([data-drawn])')];
    for (const f of figs) f.dataset.drawn = '';
    return Promise.all(figs.map(draw));
  }

  const api = { drawAll, frames };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Figure = api;
})(typeof window !== 'undefined' ? window : globalThis);
