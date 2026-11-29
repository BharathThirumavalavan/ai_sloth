// Notes, plans and session screens as plain trees: ['tag', {attributes}, ...children], a string being text. The
// window turns a tree into elements with textContent only, so nothing a session writes can ever run as markup.
(function (root) {
  // The task's own links: path/to/file.ts:234 and :234-236 (1 to 3), comment:k12, note:n4 or msg:u12 (4, 5), doc:the-slug (6).
  const LINK = /(?<![\w/.:-])((?:[\w.-]+\/)*[\w.-]*[\w-]\.[A-Za-z][A-Za-z0-9]{0,7}):(\d+)(?:-(\d+))?(?![\w:])|(?<![\w/-])(comment|note|msg):([a-z]\d+)(?![\w-])|(?<![\w/-])doc:([a-z0-9](?:[a-z0-9-]*[a-z0-9])?)(?![\w-])/g;
  // bold, code, [text](address), a bare web address, then LINK's groups from 6
  const INLINE = new RegExp(/\*\*(.+?)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)|(https?:\/\/[^\s<>)\]]+)|/.source + LINK.source, 'g');

  function inline(text) {
    const out = [];
    let pos = 0;
    for (const m of text.matchAll(INLINE)) {
      if (m.index > pos) out.push(text.slice(pos, m.index));
      if (m[1] !== undefined) out.push(['strong', {}, ...inline(m[1])]);
      else if (m[2] !== undefined) out.push(['code', {}, m[2]]);
      else if (m[3] !== undefined) {
        out.push(m[4].startsWith('term:') ? ['span', { class: 'term', 'data-term': m[4].slice(5) }, m[3]]
          : ['a', { href: m[4] }, ...inline(m[3])]);
      } else if (m[5] !== undefined) {
        const url = m[5].replace(/[.,;:!?]+$/, '');
        out.push(['a', { href: url }, url], m[5].slice(url.length));
      } else if (m[6] !== undefined) {
        out.push(['span', { class: 'fileref', 'data-path': m[6], 'data-line': m[7], ...(m[8] && Number(m[8]) >= Number(m[7]) ? { 'data-end': m[8] } : {}) }, m[0]]);
      } else {
        out.push(['span', { class: 'ref', 'data-ref': m[9] !== undefined ? `${m[9]}:${m[10]}` : `doc:${m[11]}` }, m[0]]);
      }
      pos = m.index + m[0].length;
    }
    if (pos < text.length) out.push(text.slice(pos));
    return out.filter((x) => x !== '');
  }

  const cells = (line) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
  const isRule = (line) => /^[\s|:-]+$/.test(line) && line.includes('-');
  const bullet = (line) => /^\s*([-*]|\d+[.)])\s+/.exec(line);

  // Each line of a note is its own part; runs of table rows, of bullets and fenced code stay together.
  function markdown(text) {
    const lines = String(text || '').split('\n');
    const out = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line.trim()) continue;
      if (line.trim().startsWith('```')) {
        const code = [], lang = /^```\s*([\w+#.-]{1,20})/.exec(line.trim())?.[1].toLowerCase();  // a fence's language colours it in a file's preview
        for (i++; i < lines.length && !lines[i].trim().startsWith('```'); i++) code.push(lines[i]);
        // a mermaid fence stays text here; figure.js draws it into a picture, never into the page's markup
        out.push(lang === 'mermaid' ? ['figure', { class: 'mermaid' }, code.join('\n')] : ['pre', lang ? { lang } : {}, code.join('\n')]);
      } else if (line.trim().startsWith('|')) {
        const rows = [];
        for (; i < lines.length && lines[i].trim().startsWith('|'); i++) rows.push(lines[i]);
        i--;
        const head = rows.length > 1 && isRule(rows[1]) ? cells(rows[0]) : null;
        const body = rows.slice(head ? 2 : 0).filter((r) => !isRule(r));
        out.push(['div', { class: 'table-scroll' }, ['table', {},
          ...(head ? [['thead', {}, ['tr', {}, ...head.map((c) => ['th', {}, ...inline(c)])]]] : []),
          ['tbody', {}, ...body.map((r) => ['tr', {}, ...cells(r).map((c) => ['td', {}, ...inline(c)])])]]]);
      } else if (bullet(line)) {
        const numbered = /\d/.test(bullet(line)[1]);
        const items = [];
        for (; i < lines.length && bullet(lines[i]); i++) items.push(['li', {}, ...inline(lines[i].replace(bullet(lines[i])[0], ''))]);
        i--;
        out.push([numbered ? 'ol' : 'ul', {}, ...items]);
      } else {
        // a heading, or a line that is all bold ("**What happened:**", "**Nothing needed**"): a note's section header
        const h = /^(#{1,4})\s+(.*)$/.exec(line.trim()) || /^(\*\*)([^*]+)\*\*$/.exec(line.trim());
        out.push(h ? ['h4', h[1][0] === '#' ? { level: String(h[1].length) } : {}, ...inline(h[2])] : ['p', {}, ...inline(line.trim())]);
      }
    }
    return out;
  }

  const BASE = ['#3b3d42', '#e08a7a', '#7fbf8f', '#d9b25f', '#6f9fd8', '#b48ead', '#2aa3b5', '#b8bbc0',
    '#7a7d83', '#f0a091', '#9fd4ac', '#ecc97a', '#8fb8ea', '#c9a5c4', '#b9e4e8', '#e6e6e6'];

  function colour256(n) {
    if (n < 16) return BASE[n];
    if (n > 231) { const v = 8 + (n - 232) * 10; return `rgb(${v},${v},${v})`; }
    const c = n - 16, level = (x) => (x ? 55 + x * 40 : 0);
    return `rgb(${level(Math.floor(c / 36))},${level(Math.floor(c / 6) % 6)},${level(c % 6)})`;
  }

  // One screen line with terminal colour codes → [{text, fg, bg, bold, dim, italic, underline}]. `style` carries the
  // colours on from the line before, as a terminal does; other control codes are dropped.
  function ansi(line, style = {}) {
    const out = [];
    let s = { ...style };
    let pos = 0;
    const push = (text) => { if (text) out.push({ ...s, text }); };
    const re = /\x1b\[([0-9;?]*)([A-Za-z])|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[()][A-Za-z0-9]|\x1b[=>]/g;
    for (const m of line.matchAll(re)) {
      push(line.slice(pos, m.index));
      pos = m.index + m[0].length;
      if (m[2] !== 'm') continue;
      const p = (m[1] || '0').split(';').map((x) => parseInt(x || '0', 10));
      for (let i = 0; i < p.length; i++) {
        const c = p[i];
        if (c === 0) s = {};
        else if (c === 1) s.bold = true;
        else if (c === 2) s.dim = true;
        else if (c === 3) s.italic = true;
        else if (c === 4) s.underline = true;
        else if (c === 7) s.inverse = true;
        else if (c === 22) { delete s.bold; delete s.dim; }
        else if (c === 23) delete s.italic;
        else if (c === 24) delete s.underline;
        else if (c === 27) delete s.inverse;
        else if (c === 39) delete s.fg;
        else if (c === 49) delete s.bg;
        else if (c >= 30 && c <= 37) s.fg = BASE[c - 30];
        else if (c >= 90 && c <= 97) s.fg = BASE[c - 82];
        else if (c >= 40 && c <= 47) s.bg = BASE[c - 40];
        else if (c >= 100 && c <= 107) s.bg = BASE[c - 92];
        else if (c === 38 || c === 48) {
          const key = c === 38 ? 'fg' : 'bg';
          if (p[i + 1] === 5) { s[key] = colour256(p[i + 2] || 0); i += 2; }
          else if (p[i + 1] === 2) { s[key] = `rgb(${p[i + 2] || 0},${p[i + 3] || 0},${p[i + 4] || 0})`; i += 4; }
        }
      }
    }
    push(line.slice(pos));
    return { spans: out, style: s };
  }

  // A terminal colour made for a dark screen, darkened until it reads on a light one (WCAG 4.5:1 on white).
  function onLight(colour) {
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(colour || '') || /^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/.exec(colour || '');
    if (!m) return colour;
    let rgb = m.slice(1).map((x) => (colour[0] === '#' ? parseInt(x, 16) : Number(x)));
    const lum = (c) => c.map((v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
    while (lum(rgb) > 0.183) rgb = rgb.map((v) => Math.floor(v * 0.9));
    return `rgb(${rgb.join(',')})`;
  }

  // A screen that came without colour codes: colour by the mark a Claude Code line starts with.
  function markColour(line) {
    const s = line.trimStart();
    return s.startsWith('❯') || s.startsWith('●') ? '#e6e6e6' : s.startsWith('✻') ? '#d9a06a'
      : s.startsWith('✓') ? '#7fbf8f' : s.startsWith('⎿') ? '#7a7d83' : '#b8bbc0';
  }

  // '2026-11-18T09:29:59Z' → 'HH:MM' today, else '18 Nov 15:00', in the user's own time zone.
  function hm(at, now = new Date()) {
    const d = new Date(at);
    if (!at || isNaN(d)) return at || '';
    const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    return d.toDateString() === now.toDateString() ? time
      : `${d.getDate()} ${d.toLocaleString('en', { month: 'short' })} ${time}`;
  }

  // The first row where what is on screen differs from what the files now say: everything before it stays as it is.
  function firstChange(shown, keys) {
    let i = 0;
    while (i < shown.length && i < keys.length && shown[i] === keys[i]) i++;
    return i;
  }

  const api = { markdown, inline, ansi, markColour, onLight, hm, firstChange, LINK };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MD = api;
})(typeof window !== 'undefined' ? window : globalThis);
