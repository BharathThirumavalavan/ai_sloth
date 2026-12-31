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

  const refNode = (to, text) => ['span', { class: 'ref', 'data-ref': to }, text];
  const addressOf = (m) => (m[9] !== undefined ? `${m[9]}:${m[10]}` : m[11] !== undefined ? `doc:${m[11]}` : m[12]);
  function codeNode(text) {
    const file = FILE_ONLY.exec(text);
    return file ? fileNode(file, text) : ['code', {}, text];
  }
  function linkNode(text, to) {
    const file = FILE_ONLY.exec(to);
    if (file) return fileNode(file, text);
    if (to.startsWith('term:')) return ['span', { class: 'term', 'data-term': to.slice(5) }, text];
    return ADDRESS.test(to) ? refNode(to, text) : ['a', { href: to }, ...inline(text)];
  }
  function webNodes(said) {
    const url = said.replace(/[.,;:!?]+$/, '');
    return [['a', { href: url }, url], said.slice(url.length)];
  }
  const QUOTED = /(?:^|[\s(:—–-])(?:"([^"]+)"|“([^”]+)”)(?=[\s.,;:)—–-]|$)/;
  const LABELLED = /\[([^\]]+)\]\(([^)\s]+)\)/g;
  const EDGES = /^[\s,;:.—–-]+|[\s,;:—–-]+$/g;
  const plainWords = (text) => text.replace(LABELLED, '$1').replace(/\*\*|`/g, '');
  function placeOf(to) {
    const web = /^https?:\/\/.*[^.,;:!?]/i.exec(to)?.[0], file = FILE_ONLY.exec(to), split = to.indexOf(':');
    if (web) return URL.canParse(web) ? { kind: 'web', ref: web } : null;
    if (file) return { kind: 'path', ref: `${file[1]}:${file[2]}${file[3] ? `-${file[3]}` : ''}` };
    if (ADDRESS.test(to)) return { kind: to.slice(0, split), ref: to.slice(split + 1) };
    return /^[\w~./-]+\.\w+$/.test(to) ? { kind: 'path', ref: to } : null;
  }
  function firstAddress(said) {
    for (const m of said.matchAll(LABELLED)) if (placeOf(m[2])) return { place: placeOf(m[2]), label: plainWords(m[1]), said: m[0] };
    for (const m of said.matchAll(INLINE)) {
      const place = placeOf(m[2] || m[0]);
      if (place) return { place, label: '', said: m[0] };
    }
    return null;
  }
  const without = (words, part) => words.replace(part, () => ' ').replace(/\(\s*\)|<\s*>/, ' ').replace(EDGES, '');
  function sourceOf(text) {
    const said = text.trim().replace(/(\*\*?)(\S(?:.*?\S)?)\1/g, '$2'), quote = QUOTED.exec(said), words = quote ? without(said, quote[0]) : said;
    const found = firstAddress(words), quoted = quote ? plainWords(quote[1] || quote[2]) : '';
    if (!found) return { title: firstWords(plainWords(words || quoted), 32), quote: quoted, more: inline(words) };
    const rest = without(words, found.said).replace(/^(?:see|from|source|at|in)$/i, '');
    if (firstAddress(rest)) return { ...found.place, title: found.label, quote: quoted, more: inline(words) };
    return { ...found.place, title: found.label || plainWords(rest).replace(/[\s.:,]+$/, ''), quote: quoted, more: found.label ? inline(rest) : [] };
  }
  function withSources(text, read) {
    const said = [...splitNotes(text).said].filter(([, words]) => words.trim());
    notes = { sources: new Map(said.map(([label, words]) => [label, sourceOf(words)])) };
    try { return read(); } finally { notes = null; }
  }
  const isCite = (node) => node?.[0] === 'cite';
  function joinCites(nodes) {
    const out = [];
    for (const node of nodes) {
      const between = typeof out.at(-1) === 'string' && /^[\s,]*$/.test(out.at(-1)), before = out.at(between ? -2 : -1);
      if (!isCite(node) || !isCite(before)) { out.push(node); continue; }
      if (between) out.pop();
      out[out.length - 1] = ['cite', { sources: [...new Set([...before[1].sources, ...node[1].sources])] }];
    }
    return out;
  }
  function footnoteNode(label, text) {
    if (notes?.sources) return notes.sources.has(label) ? ['cite', { sources: [notes.sources.get(label)] }] : text;
    if (!notes?.text.has(label)) return text;
    if (!notes.n.has(label)) notes.n.set(label, notes.n.size + 1);
    return ['sup', { class: 'fn-ref px-px text-label-small leading-none', 'data-fn-id': `ref-${label}` }, ['fn', { to: `def-${label}` }, String(notes.n.get(label))]];
  }

  function inlineNodes(m, statuses) {
    if (m[1] !== undefined) return [['strong', {}, ...inline(m[1])]];
    if (m[2] !== undefined) return [codeNode(m[2])];
    if (m[3] !== undefined) return [linkNode(m[3], m[4])];
    if (m[5] !== undefined) return webNodes(m[5]);
    if (m[6] !== undefined) return [fileNode([m[0], m[6], m[7], m[8]], m[0])];
    if (m[13] !== undefined) return [statuses ? statusNode(m[13]) : m[0]];
    if (m[14] !== undefined) return [footnoteNode(m[14], m[0])];
    if (m[15] !== undefined) return [['em', {}, ...inline(m[15])]];
    return [refNode(addressOf(m), m[0])];
  }

  function inline(text, statuses = true) {
    const out = [];
    let pos = 0;
    for (const m of text.matchAll(INLINE)) {
      if (m.index > pos) out.push(text.slice(pos, m.index));
      out.push(...inlineNodes(m, statuses));
      pos = m.index + m[0].length;
    }
    if (pos < text.length) out.push(text.slice(pos));
    return joinCites(out.filter((x) => x !== ''));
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

  const STATE = /^(?:\*\*)?(Done|Now|Next|Blocked|When|Then|Understood|Gap|Yaana)(?::\*\*|\*\*:|:)\s+(.+)$/;
  const QUIET = /^-#\s+(.+)$/;
  const STAGE_MARK = /\s*(✅|⏳)️?\s*/;
  const UNCHECKED = /^(?:\*\*)?(?:Not checked\b|Not (?:done|tested)(?:\*\*)?:)/i;
  const LINE_LOOK = { When: 'state cue', Then: 'state cue', Now: 'state intent', Understood: 'state understood', Gap: 'state gap', Yaana: 'state yaana' };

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

  function splitNotes(text) {
    let fenced = false;
    const said = new Map(), lines = String(text || '').split('\n').filter((line) => {
      if (line.trim().startsWith('```')) fenced = !fenced;
      const note = !fenced && FOOTNOTE.exec(line);
      if (note && !said.has(note[1])) said.set(note[1], note[2]);
      return !note;
    });
    return { said, lines };
  }
  function markdown(text) {
    const { said, lines } = splitNotes(text);
    if (notes) return blocksOf(lines);
    notes = { text: said, n: new Map() };
    try {
      const blocks = blocksOf(lines), items = [];
      for (const label of notes.n.keys()) items.push(['li', { 'data-fn-id': `def-${label}` }, ...inline(said.get(label)), ' ', ['fn', { to: `ref-${label}`, label: 'Back to the text' }, '↩']]);
      return items.length ? [...blocks, ['ol', { class: 'footnotes m-0 mt-2 border-0 border-t border-solid border-outline-variant pl-5 pt-2 text-body-small text-on-surface-variant' }, ...items]] : blocks;
    } finally { notes = null; }
  }

  const isFence = (line) => line.trim().startsWith('```');
  const isTableRow = (line) => line.trim().startsWith('|');
  function linesWhile(lines, from, fits) {
    let end = from;
    while (end < lines.length && fits(lines[end])) end++;
    return lines.slice(from, end);
  }

  function codeBlock(fence, code) {
    const lang = /^```\s*([\w+#.-]{1,20})/.exec(fence)?.[1].toLowerCase();
    return lang === 'mermaid' ? ['figure', { class: 'mermaid' }, code.join('\n')] : ['pre', lang ? { lang } : {}, code.join('\n')];
  }
  const listBlock = (rows) => [/\d/.test(bullet(rows[0])[1]) ? 'ol' : 'ul', {}, ...rows.map((row) => listItem(row.replace(bullet(row)[0], '')))];
  const quoteBlock = (rows) => ['blockquote', {}, ...rows.map((row) => row.replace(QUOTE, '').trim()).filter(Boolean).map((said) => ['p', {}, ...inline(said)])];
  function lineBlock(line) {
    const h = /^(#{1,4})\s+(.*)$/.exec(line) || /^(\*\*)([^*]+)\*\*$/.exec(line);
    return h ? ['h4', h[1][0] === '#' ? { level: String(h[1].length) } : {}, ...inline(h[2])] : paragraph(line);
  }

  function blockAt(lines, i) {
    const line = lines[i];
    if (isFence(line)) {
      const code = linesWhile(lines, i + 1, (l) => !isFence(l));
      return [codeBlock(line.trim(), code), code.length + 2];
    }
    for (const [fits, make] of [[isTableRow, table], [bullet, listBlock], [(l) => QUOTE.test(l), quoteBlock]]) {
      if (!fits(line)) continue;
      const rows = linesWhile(lines, i, fits);
      return [make(rows), rows.length];
    }
    return [lineBlock(line.trim()), 1];
  }

  function blocksOf(lines) {
    const blocks = [], open = [blocks];
    let used = 1;
    for (let i = 0; i < lines.length; i += used) {
      const line = lines[i].trim(), fold = FOLD.exec(line), out = open.at(-1);
      used = 1;
      if (!line) continue;
      if (fold?.[1]) {
        const box = ['fold', {}, ['summary', {}, ...inline(fold[1])]];
        out.push(box);
        open.push(box);
      } else if (fold && open.length > 1) open.pop();
      else {
        const [block, lineCount] = blockAt(lines, i);
        out.push(block);
        used = lineCount;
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

  const MARKS_ON = { 1: 'bold', 2: 'dim', 3: 'italic', 4: 'underline', 7: 'inverse' };
  const MARKS_OFF = { 22: ['bold', 'dim'], 23: ['italic'], 24: ['underline'], 27: ['inverse'], 39: ['fg'], 49: ['bg'] };
  const COLOUR_CODES = [[30, 'fg', 0], [90, 'fg', 8], [40, 'bg', 0], [100, 'bg', 8]];
  function longColour(codes, at) {
    if (codes[at] === 5) return [colour256(codes[at + 1] || 0), 2];
    if (codes[at] === 2) return [`rgb(${codes[at + 1] || 0},${codes[at + 2] || 0},${codes[at + 3] || 0})`, 4];
    return [null, 0];
  }
  function styleAfter(style, codes) {
    let s = { ...style };
    for (let i = 0; i < codes.length; i++) {
      const c = codes[i], short = COLOUR_CODES.find(([first]) => c >= first && c <= first + 7);
      if (c === 0) s = {};
      else if (MARKS_ON[c]) s[MARKS_ON[c]] = true;
      else if (MARKS_OFF[c]) for (const mark of MARKS_OFF[c]) delete s[mark];
      else if (short) s[short[1]] = BASE[c - short[0] + short[2]];
      else if (c === 38 || c === 48) {
        const [colour, used] = longColour(codes, i + 1);
        if (used) s[c === 38 ? 'fg' : 'bg'] = colour;
        i += used;
      }
    }
    return s;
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
      s = styleAfter(s, (m[1] || '0').split(';').map((x) => parseInt(x || '0', 10)));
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

  function firstWords(text, n = 40) {
    const flat = String(text).replace(/\s+/g, ' ').trim();
    const words = flat.slice(0, n + 1).replace(/\s+\S*$/, '');
    return flat.length > n ? `${(words.length > n / 2 ? words : flat).slice(0, n)}…` : flat;
  }

  function refName(kind, { mine = false, who = '', said = '' } = {}) {
    const thing = mine ? 'your message' : `${who ? `${who}'s ` : ''}${kind === 'msg' ? 'message' : kind}`;
    return { label: said ? `${thing}: ${firstWords(said)}` : thing, tip: `Goes to ${mine || who ? thing : `this ${thing}`}` };
  }

  const api = { markdown, withSources, inline,ansi, markColour, onLight, hm, firstWords, refName, LINK };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MD = api;
})(typeof window !== 'undefined' ? window : globalThis);
