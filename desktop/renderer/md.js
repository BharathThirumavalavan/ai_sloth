(function (root) {
  const LINK = /(?<![\w/.:-])(?:file:)?((?:[\w.-]+\/)*[\w.-]*[\w-]\.[A-Za-z][A-Za-z0-9]{0,7})(?::|#L)(\d+)(?:-L?(\d+))?(?![\w:])|(?<![\w/-])(comment|note|msg):([a-z]\d+)(?![\w-])|(?<![\w/-])doc:([a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:#L\d+(?:-L?\d+)?)?)(?![\w-])|(?<![\w/-])((?:decision|activity|progress):[a-z]-\d+|secret:[A-Z][A-Z0-9_]*|(?:message|error|review|terminal|chat):[\w-]*\w|diff:[\w.-]+\/[\w./-]*[\w-](?:#[0-9a-f]{7,40}(?:\.\.[0-9a-f]{7,40})?)?(?:@(?:L\d+|h\d+))?)(?![\w-])/g;
  const ADDRESS = /^(?:(?:comment|note|msg|decision|activity|progress|message|error|review|terminal|chat|session|user|app):[\w-]+|doc:[\w-]+(?:#L\d+(?:-L?\d+)?)?|settings:(?:connections|import|secrets)|diff:\S+)$/;
  const STATUS_ROLE = { passed: 'success', done: 'success', failed: 'fail', blocked: 'fail', waiting: 'warn', skipped: 'warn' };
  const STATUS = /(?:✅|❌|⏳|⚠️?|✔️?|⛔|➖)\s*([Pp]assed|[Ff]ailed|[Ww]aiting|[Bb]locked|[Dd]one|[Ss]kipped)(?![\w-])/;
  const INLINE = new RegExp(/\*\*(.+?)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)|(https?:\/\/[^\s<>)\]]+)|/.source + LINK.source + '|' + STATUS.source + /|\[\^([^\]\s]+)\]|(?<![\w*])\*(?![\s*])([^*\n]+?)(?<![\s*])\*(?![\w*])/.source, 'g');
  const FOOTNOTE = /^ {0,3}\[\^([^\]\s]+)\]:\s*(.*)$/;
  let notes = null;
  const FILE_ONLY = /^(?:file:)?((?:[\w.-]+\/)*[\w.-]*[\w-]\.[A-Za-z][A-Za-z0-9]{0,7})(?::|#L)(\d+)(?:-L?(\d+))?$/;
  const statusNode = (word) => ['status', { role: STATUS_ROLE[word.toLowerCase()] }, word];
  const fileNode = ([, path, line, end], text) => ['span', { class: 'fileref', 'data-path': path, 'data-line': line, ...(end && Number(end) >= Number(line) ? { 'data-end': end } : {}) }, text];

  function inline(text, statuses = true) {
    const out = [];
    let pos = 0;
    for (const m of text.matchAll(INLINE)) {
      if (m.index > pos) out.push(text.slice(pos, m.index));
      if (m[1] !== undefined) out.push(['strong', {}, ...inline(m[1])]);
      else if (m[2] !== undefined) {
        const file = FILE_ONLY.exec(m[2]);
        out.push(file ? fileNode(file, m[2]) : ['code', {}, m[2]]);
      }
      else if (m[3] !== undefined) {
        const file = FILE_ONLY.exec(m[4]);
        out.push(file ? fileNode(file, m[3])
          : m[4].startsWith('term:') ? ['span', { class: 'term', 'data-term': m[4].slice(5) }, m[3]]
          : ADDRESS.test(m[4]) ? ['span', { class: 'ref', 'data-ref': m[4] }, m[3]] : ['a', { href: m[4] }, ...inline(m[3])]);
      } else if (m[5] !== undefined) {
        const url = m[5].replace(/[.,;:!?]+$/, '');
        out.push(['a', { href: url }, url], m[5].slice(url.length));
      } else if (m[6] !== undefined) {
        out.push(fileNode([m[0], m[6], m[7], m[8]], m[0]));
      } else if (m[13] !== undefined) out.push(statuses ? statusNode(m[13]) : m[0]);
      else if (m[14] !== undefined) {
        if (!notes?.text.has(m[14])) out.push(m[0]);
        else {
          if (!notes.n.has(m[14])) notes.n.set(m[14], notes.n.size + 1);
          out.push(['sup', { class: 'fn-ref px-px text-label-small leading-none', 'data-fn-id': `ref-${m[14]}` }, ['fn', { to: `def-${m[14]}` }, String(notes.n.get(m[14]))]]);
        }
      }
      else if (m[15] !== undefined) out.push(['em', {}, ...inline(m[15])]);
      else {
        out.push(['span', { class: 'ref', 'data-ref': m[9] !== undefined ? `${m[9]}:${m[10]}` : m[11] !== undefined ? `doc:${m[11]}` : m[12] }, m[0]]);
      }
      pos = m.index + m[0].length;
    }
    if (pos < text.length) out.push(text.slice(pos));
    return out.filter((x) => x !== '');
  }

  const cells = (line) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
  const isRule = (line) => /^[\s|:-]+$/.test(line) && line.includes('-');
  const bullet = (line) => /^\s*([-*]|\d+[.)])\s+/.exec(line);
  const QUOTE = /^\s*>\s?/;
  const TASK = /^\[([ xX])\]\s+/;
  const FOLD = /^\+\+\+\s*(.*)$/;
  const NUMBER = /^[~≈<>]?\d[\d,.:]*\s*(?:%|[a-zµ]{1,8})?(?:(?:\s*(?:of|to|\/|–|-)\s*|\s+)\d[\d,.:]*\s*(?:%|[a-zµ]{1,8})?)*$/i;
  const cellNodes = (cell) => (STATUS_ROLE[cell.toLowerCase()] ? [statusNode(cell)] : inline(cell));

  function numberColumns(grid) {
    const width = Math.max(0, ...grid.map((row) => row.length));
    return Array.from({ length: width }, (_, i) => grid.map((row) => row[i] || '').filter(Boolean))
      .map((column) => column.length > 0 && column.filter((cell) => NUMBER.test(cell)).length * 2 > column.length);
  }

  function table(rows) {
    const head = rows.length > 1 && isRule(rows[1]) ? cells(rows[0]) : null;
    const grid = rows.slice(head ? 2 : 0).filter((r) => !isRule(r)).map(cells), numbers = numberColumns(grid);
    const align = (i) => (numbers[i] ? { class: 'num' } : {});
    return ['div', { class: 'table-scroll' }, ['table', {},
      ...(head ? [['thead', {}, ['tr', {}, ...head.map((c, i) => ['th', align(i), ...inline(c, false)])]]] : []),
      ['tbody', {}, ...grid.map((row) => ['tr', {}, ...row.map((c, i) => ['td', align(i), ...cellNodes(c)])])]]];
  }

  const STATE = /^(?:\*\*)?(Done|Now|Next|Blocked|When|Then|Understood|Yaana)(?::\*\*|\*\*:|:)\s+(.+)$/;
  const QUIET = /^-#\s+(.+)$/;
  const STAGE_MARK = /\s*(✅|⏳)️?\s*/;
  const UNCHECKED = /^(?:\*\*)?(?:Not checked\b|Not (?:done|tested)(?:\*\*)?:)/i;
  const LINE_LOOK = { When: 'state cue', Then: 'state cue', Understood: 'state understood', Yaana: 'state yaana' };

  function stages(line) {
    const parts = line.split('→').map((part) => part.trim());
    const fits = parts.length >= 3 && parts.every((part) => part && part.split(/\s+/).length <= 5);
    if (!fits || !STAGE_MARK.test(line)) return null;
    const stage = (part) => {
      const mark = STAGE_MARK.exec(part)?.[1];
      return ['span', { class: `stage ${mark === '✅' ? 'done' : mark === '⏳' ? 'now' : 'later'}` }, part.replace(STAGE_MARK, ' ').trim()];
    };
    return ['div', { class: 'stages' }, ...parts.flatMap((part, i) => (i ? [['span', { class: 'stage-arrow' }, '→'], stage(part)] : [stage(part)]))];
  }

  function paragraph(text) {
    const state = STATE.exec(text);
    const quiet = QUIET.exec(text);
    if (quiet) return ['p', { class: 'quiet-line' }, ...inline(quiet[1])];
    if (state) return ['p', { class: LINE_LOOK[state[1]] || 'state' }, ['strong', { class: `state-label ${state[1].toLowerCase()}` }, state[1]], ' ', ...inline(state[2])];
    if (UNCHECKED.test(text)) return ['p', { class: 'unchecked' }, ...inline(text)];
    return stages(text) || ['p', {}, ...inline(text)];
  }

  function listItem(text) {
    const task = TASK.exec(text);
    return task ? ['li', { class: 'list-none' }, ['checkbox', { checked: task[1] !== ' ' }], ...inline(text.slice(task[0].length))] : ['li', {}, ...inline(text)];
  }

  function markdown(text) {
    let fenced = false;
    const said = new Map(), lines = String(text || '').split('\n').filter((line) => {
      if (line.trim().startsWith('```')) fenced = !fenced;
      const note = !fenced && FOOTNOTE.exec(line);
      if (note && !said.has(note[1])) said.set(note[1], note[2]);
      return !note;
    });
    notes = { text: said, n: new Map() };
    try {
      const blocks = blocksOf(lines), items = [];
      for (const label of notes.n.keys()) items.push(['li', { 'data-fn-id': `def-${label}` }, ...inline(said.get(label)), ' ', ['fn', { to: `ref-${label}`, label: 'Back to the text' }, '↩']]);
      return items.length ? [...blocks, ['ol', { class: 'footnotes m-0 mt-2 border-0 border-t border-solid border-outline-variant pl-5 pt-2 text-body-small text-on-surface-variant' }, ...items]] : blocks;
    } finally { notes = null; }
  }

  function blocksOf(lines) {
    const blocks = [], open = [blocks];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i], out = open[open.length - 1];
      if (!line.trim()) continue;
      const fold = FOLD.exec(line.trim());
      if (fold?.[1]) {
        const box = ['fold', {}, ['summary', {}, ...inline(fold[1])]];
        out.push(box);
        open.push(box);
      } else if (fold && open.length > 1) open.pop();
      else if (line.trim().startsWith('```')) {
        const code = [], lang = /^```\s*([\w+#.-]{1,20})/.exec(line.trim())?.[1].toLowerCase();
        for (i++; i < lines.length && !lines[i].trim().startsWith('```'); i++) code.push(lines[i]);
        out.push(lang === 'mermaid' ? ['figure', { class: 'mermaid' }, code.join('\n')] : ['pre', lang ? { lang } : {}, code.join('\n')]);
      } else if (line.trim().startsWith('|')) {
        const rows = [];
        for (; i < lines.length && lines[i].trim().startsWith('|'); i++) rows.push(lines[i]);
        i--;
        out.push(table(rows));
      } else if (bullet(line)) {
        const numbered = /\d/.test(bullet(line)[1]);
        const items = [];
        for (; i < lines.length && bullet(lines[i]); i++) items.push(listItem(lines[i].replace(bullet(lines[i])[0], '')));
        i--;
        out.push([numbered ? 'ol' : 'ul', {}, ...items]);
      } else if (QUOTE.test(line)) {
        const quoted = [];
        for (; i < lines.length && QUOTE.test(lines[i]); i++) quoted.push(lines[i].replace(QUOTE, '').trim());
        i--;
        out.push(['blockquote', {}, ...quoted.filter(Boolean).map((said) => ['p', {}, ...inline(said)])]);
      } else {
        const h = /^(#{1,4})\s+(.*)$/.exec(line.trim()) || /^(\*\*)([^*]+)\*\*$/.exec(line.trim());
        out.push(h ? ['h4', h[1][0] === '#' ? { level: String(h[1].length) } : {}, ...inline(h[2])] : paragraph(line.trim()));
      }
    }
    return blocks;
  }

  const TERMINAL_ROLES = ['error', 'success-icon', 'warn-icon', 'info-icon', 'tertiary', 'primary'].map((role) => `var(--color-${role})`);
  const BASE = ['var(--color-surface-container-highest)', ...TERMINAL_ROLES, 'var(--color-on-surface-variant)',
    'var(--color-outline)', ...TERMINAL_ROLES, 'var(--color-on-surface)'];

  function colour256(n) {
    if (n < 16) return BASE[n];
    if (n > 231) { const v = 8 + (n - 232) * 10; return `rgb(${v},${v},${v})`; }
    const c = n - 16, level = (x) => (x ? 55 + x * 40 : 0);
    return `rgb(${level(Math.floor(c / 36))},${level(Math.floor(c / 6) % 6)},${level(c % 6)})`;
  }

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

  function onLight(colour) {
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(colour || '') || /^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/.exec(colour || '');
    if (!m) return colour;
    let rgb = m.slice(1).map((x) => (colour[0] === '#' ? parseInt(x, 16) : Number(x)));
    const lum = (c) => c.map((v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
    while (lum(rgb) > 0.183) rgb = rgb.map((v) => Math.floor(v * 0.9));
    return `rgb(${rgb.join(',')})`;
  }

  function markColour(line) {
    const s = line.trimStart();
    return s.startsWith('❯') || s.startsWith('●') ? BASE[15] : s.startsWith('✻') ? BASE[3]
      : s.startsWith('✓') ? BASE[2] : s.startsWith('⎿') ? BASE[8] : BASE[7];
  }

  function hm(at, now = new Date()) {
    const d = new Date(at);
    if (!at || isNaN(d)) return at || '';
    const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    return d.toDateString() === now.toDateString() ? time
      : `${d.getDate()} ${d.toLocaleString('en', { month: 'short' })} ${time}`;
  }

  function firstChange(shown, keys) {
    let i = 0;
    while (i < shown.length && i < keys.length && shown[i] === keys[i]) i++;
    return i;
  }

  function firstWords(text, n = 40) {
    const flat = String(text).replace(/\s+/g, ' ').trim();
    const words = flat.slice(0, n + 1).replace(/\s+\S*$/, '');
    return flat.length > n ? `${(words.length > n / 2 ? words : flat).slice(0, n)}…` : flat;
  }

  function refName(kind, { mine = false, who = '', said = '' } = {}) {
    const thing = mine ? 'your message' : `${who ? `${who}'s ` : ''}${kind === 'msg' ? 'message' : kind}`;
    return { label: said ? `${thing}: ${firstWords(said)}` : thing, tip: `Goes to ${mine || who ? thing : `this ${thing}`}` };
  }

  const api = { markdown, inline, ansi, markColour, onLight, hm, firstChange, firstWords, refName, LINK };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MD = api;
})(typeof window !== 'undefined' ? window : globalThis);
