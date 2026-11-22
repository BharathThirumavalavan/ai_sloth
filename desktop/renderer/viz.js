// Pictures in the window: a flow (boxes and arrows) or a chart (bars or lines), drawn as SVG from a small spec that
// viz.py has checked. Elements are made with createElementNS and every label goes in as a text node, so nothing a session
// writes can run as markup. Colours come only from the classes in viz.css; there is no style attribute.
(function (root) {
  const CH = 7.8;                 // width of one character: the font is monospace, 0.6 of the 13px drawn here
  const BOX_H = 36, BOX_PAD = 14, BOX_MIN = 72, MARK_W = 18;
  const LABEL_H = 18, LABEL_PAD = 5;
  const HEAD = 8;                 // length of an arrow head
  const EDGE = 12;                // free space around the whole picture
  const SVG = 'http://www.w3.org/2000/svg';

  const r1 = (n) => Math.round(n * 10) / 10;
  const say = (n) => n.toLocaleString('en-US', { maximumFractionDigits: 4 });  // 12000 → "12,000"
  // One line of text. textLength keeps it to the width worked out from its characters, even when the window falls
  // back to a font with other character widths.
  const label = (cls, x, y, words, anchor = 'middle') => ['text', {
    class: cls, x: r1(x), y: r1(y), 'text-anchor': anchor, 'dominant-baseline': 'central',
    textLength: r1(words.length * CH), lengthAdjust: 'spacingAndGlyphs',
  }, words];
  const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;

  // Where every box, arrow and arrow label goes. Pure: numbers in, numbers out.
  // "m" is the position along the way the flow runs (down, or right for LR), "c" the position across it.
  // shortcut: rows by distance from the start and one pass to line boxes up; a tangled flow can get more crossing
  // arrows than a layout library would give, swap this function for one if flows grow past 8 boxes.
  function layout(spec) {
    const lr = spec.direction === 'LR';
    const boxes = spec.nodes.map((n) => {
      const w = Math.max(BOX_MIN, n.label.length * CH + 2 * BOX_PAD + (n.mark ? MARK_W : 0));
      return { id: n.id, label: n.label, mark: n.mark || null, w, h: BOX_H, along: lr ? w : BOX_H, across: lr ? BOX_H : w, rank: 0 };
    });
    const by = new Map(boxes.map((b) => [b.id, b]));
    const outs = new Map(boxes.map((b) => [b.id, []]));
    const pointedAt = new Set();
    for (const e of spec.edges) { outs.get(e.from).push(e); pointedAt.add(e.to); }

    // Rows: walk from the boxes nothing points to. An arrow that leads back into the path being walked closes a
    // loop; it is left out here and drawn around the side later.
    const state = new Map(), finished = [], loop = new Set();
    const walk = (id) => {
      state.set(id, 'open');
      for (const e of outs.get(id)) {
        if (state.get(e.to) === 'open') loop.add(e);
        else if (!state.has(e.to)) walk(e.to);
      }
      state.set(id, 'done');
      finished.push(id);
    };
    for (const b of [...boxes.filter((x) => !pointedAt.has(x.id)), ...boxes]) if (!state.has(b.id)) walk(b.id);
    const onward = (id) => outs.get(id).filter((e) => !loop.has(e));
    for (const id of finished.reverse()) for (const e of onward(id)) by.get(e.to).rank = Math.max(by.get(e.to).rank, by.get(id).rank + 1);
    // A start box sits one row before the nearest box it points to, not always in the first row.
    const entered = new Set(spec.edges.filter((e) => !loop.has(e)).map((e) => e.to));
    for (const b of boxes) if (!entered.has(b.id) && onward(b.id).length) b.rank = Math.min(...onward(b.id).map((e) => by.get(e.to).rank)) - 1;

    const rows = [];
    for (const b of boxes) (rows[b.rank] = rows[b.rank] || []).push(b);
    const near = new Map(boxes.map((b) => [b.id, []]));  // boxes one row away, joined by an arrow
    const arrows = spec.edges.map((e) => {
      const a = by.get(e.from), b = by.get(e.to);
      if (Math.abs(a.rank - b.rank) === 1) { near.get(a.id).push(b); near.get(b.id).push(a); }
      const text = e.label || null, w = text ? text.length * CH + 2 * LABEL_PAD : 0;
      return { a, b, span: b.rank - a.rank, text, dashed: !!e.dashed, w, along: lr ? w : LABEL_H, across: lr ? LABEL_H : w };
    });

    // Order in a row: next to the boxes it is joined to in the row before, then the row after, twice.
    const sortRow = (row, other) => {
      const key = new Map(row.map((b, i) => {
        const at = near.get(b.id).filter((n) => n.rank === other).map((n) => rows[other].indexOf(n));
        return [b, at.length ? mean(at) : i];
      }));
      row.sort((p, q) => key.get(p) - key.get(q));
    };
    for (let round = 0; round < 2; round++) {
      for (let r = 1; r < rows.length; r++) sortRow(rows[r], r - 1);
      for (let r = rows.length - 2; r >= 0; r--) sortRow(rows[r], r + 1);
    }

    // Across: a box goes under the middle of the boxes that lead to it; boxes that would overlap are pushed apart
    // and the row is then moved back so that it stays centred on where its boxes wanted to be.
    const gapAcross = lr ? 20 : 28;
    rows.forEach((row, r) => {
      const want = row.map((b) => {
        const before = near.get(b.id).filter((n) => n.rank === r - 1);
        return before.length ? mean(before.map((n) => n.c)) : null;
      });
      if (want.every((w) => w == null)) want[0] = 0;
      const step = (i) => (row[i - 1].across + row[i].across) / 2 + gapAcross;
      row.forEach((b, i) => {
        const least = i && row[i - 1].c != null ? row[i - 1].c + step(i) : null;
        b.c = want[i] == null ? least : least == null ? want[i] : Math.max(want[i], least);
      });
      for (let i = row.length - 2; i >= 0; i--) if (row[i].c == null) row[i].c = row[i + 1].c - step(i + 1);
      const off = mean(row.map((b, i) => (want[i] == null ? null : b.c - want[i])).filter((d) => d != null));
      for (const b of row) b.c -= off;
    });

    // Arrows between neighbouring rows are straight lines through the space between the rows. Two arrows that join
    // the same two boxes in opposite directions are moved 6 apart so both can be seen.
    const straight = arrows.filter((x) => Math.abs(x.span) === 1);
    for (const x of straight) {
      x.shift = arrows.some((o) => o.a === x.b && o.b === x.a) ? -6 * x.span : 0;
      x.gap = Math.min(x.a.rank, x.b.rank);
    }
    // The space after each row is as large as its arrow labels need. Labels that would overlap side by side each
    // get a place of their own along the space instead.
    const band = rows.map((row) => Math.max(...row.map((b) => b.along)));
    const start = [0];
    for (let g = 0; g < rows.length - 1; g++) {
      const mid = (x) => (x.a.c + x.b.c) / 2 + x.shift;
      const here = straight.filter((x) => x.gap === g && x.text).sort((p, q) => mid(p) - mid(q));
      const crowded = here.some((x, i) => i && mid(x) - mid(here[i - 1]) < (x.across + here[i - 1].across) / 2 + 6);
      const need = crowded ? here.reduce((s, x) => s + x.along + 8, 0) : Math.max(0, ...here.map((x) => x.along + 8));
      const size = Math.max(lr ? 56 : 48, need + 28);
      let used = (size - need) / 2;
      for (const x of here) {
        x.at = start[g] + band[g] + (crowded ? used + (x.along + 8) / 2 : size / 2);
        used += x.along + 8;
      }
      start.push(start[g] + band[g] + size);
    }
    for (const b of boxes) b.m = start[b.rank] + band[b.rank] / 2;

    let lo = Math.min(...boxes.map((b) => b.c - b.across / 2)), hi = Math.max(...boxes.map((b) => b.c + b.across / 2));
    for (const x of straight) {
      const dir = x.span;  // 1: to the next row, -1: back to the row before
      x.points = [[x.a.m + dir * x.a.along / 2, x.a.c + x.shift], [x.b.m - dir * x.b.along / 2, x.b.c + x.shift]];
      if (!x.text) continue;
      const [[m0, c0], [m1, c1]] = x.points;
      x.labelAt = [x.at, c0 + (x.at - m0) / (m1 - m0) * (c1 - c0)];
      lo = Math.min(lo, x.labelAt[1] - x.across / 2);
      hi = Math.max(hi, x.labelAt[1] + x.across / 2);
    }

    // Arrows that skip a row or go back more than one row run around the outside in a lane of their own: forward
    // ones on the far side, backward ones on the near side. They leave and arrive through the space between rows,
    // so they never cross a box.
    arrows.filter((y) => Math.abs(y.span) > 1).forEach((x, k) => {
      const dir = Math.sign(x.span);
      const room = x.text ? x.across + 12 : 14;
      const lane = (dir > 0 ? hi : lo) + dir * (12 + room / 2);
      if (dir > 0) hi += 12 + room; else lo -= 12 + room;
      const out = 14 + 4 * k;  // how far from the rows this arrow turns: each its own, so two never share a line
      const leave = dir > 0 ? start[x.a.rank] + band[x.a.rank] + out : start[x.a.rank] - out;
      const arrive = dir > 0 ? start[x.b.rank] - out : start[x.b.rank] + band[x.b.rank] + out;
      const ca = x.a.c + dir * 12, cb = x.b.c + dir * 12;
      x.points = [[x.a.m + dir * x.a.along / 2, ca], [leave, ca], [leave, lane], [arrive, lane], [arrive, cb], [x.b.m - dir * x.b.along / 2, cb]];
      if (x.text) x.labelAt = [(leave + arrive) / 2, lane];
    });

    const xy = ([m, c]) => (lr ? [r1(m), r1(c)] : [r1(c), r1(m)]);
    const end = start[rows.length - 1] + band[rows.length - 1];
    const [x, y] = xy([-EDGE, lo - EDGE]);
    const [width, height] = xy([end + 2 * EDGE, hi - lo + 2 * EDGE]);
    return {
      x, y, width, height,
      boxes: boxes.map((b) => {
        const [cx, cy] = xy([b.m, b.c]);
        return { id: b.id, label: b.label, mark: b.mark, x: r1(cx - b.w / 2), y: r1(cy - b.h / 2), w: r1(b.w), h: b.h };
      }),
      arrows: arrows.map((a) => {
        const at = a.text && xy(a.labelAt);
        return {
          from: a.a.id, to: a.b.id, label: a.text, dashed: a.dashed, points: a.points.map(xy),
          labelBox: at ? { x: r1(at[0] - a.w / 2), y: r1(at[1] - LABEL_H / 2), w: r1(a.w), h: LABEL_H } : null,
        };
      }),
    };
  }

  // A line through the points with rounded corners, and the arrow head at its end. The line stops at the back of
  // the head, so its square end never shows past the tip.
  function trace(points) {
    const f = ([x, y]) => `${r1(x)} ${r1(y)}`;
    const toward = ([x, y], [tx, ty], d) => { const len = Math.hypot(tx - x, ty - y); return [x + (tx - x) / len * d, y + (ty - y) / len * d]; };
    const pts = points.slice(), n = pts.length, tip = pts[n - 1];
    const [ux, uy] = toward([0, 0], [tip[0] - pts[n - 2][0], tip[1] - pts[n - 2][1]], 1);
    const back = [tip[0] - ux * HEAD, tip[1] - uy * HEAD];
    pts[n - 1] = back;
    let line = `M${f(pts[0])}`;
    for (let i = 1; i < n - 1; i++) {
      const r = Math.min(5, Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]) / 2, Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]) / 2);
      line += ` L${f(toward(pts[i], pts[i - 1], r))} Q${f(pts[i])} ${f(toward(pts[i], pts[i + 1], r))}`;
    }
    line += ` L${f(back)}`;
    const half = HEAD / 2;
    const head = `M${f(tip)} L${f([back[0] - uy * half, back[1] + ux * half])} L${f([back[0] + uy * half, back[1] - ux * half])} Z`;
    return { line, head };
  }

  const CHART_W = 560, ROW = 28;
  const svg = (spec, height, kids) => ['svg', { class: 'viz-pic', viewBox: `0 0 ${CHART_W} ${height}`, width: CHART_W, height, 'font-size': 13, role: 'img', 'aria-label': spec.title }, ...kids];
  const line = (cls, x1, y1, x2, y2) => ['path', { class: cls, d: `M${r1(x1)} ${r1(y1)} L${r1(x2)} ${r1(y2)}` }];

  // Bars lie on their side, one row each: the name on the left, the number at the end of the bar. Every bar starts
  // at zero. Names keep their order when they are steps or dates, otherwise the largest comes first.
  function bars(spec) {
    const { x, y } = spec.encoding, note = spec.note, rule = spec.rule;
    let rows = spec.data.values.map((r) => ({ name: String(r[x.field]), v: r[y.field], end: say(r[y.field]) + (note && note.x === r[x.field] ? `  ${note.text}` : '') }));
    if (x.type === 'nominal') rows = rows.slice().sort((a, b) => b.v - a.v);
    const all = rows.map((r) => r.v).concat(rule ? [rule.y] : []);
    const lo = Math.min(0, ...all), hi = Math.max(0, ...all);
    const endW = Math.max(...rows.map((r) => r.end.length)) * CH + 8;
    const left = EDGE + Math.max(x.title.length, ...rows.map((r) => r.name.length)) * CH + 10;
    const from = left + (lo < 0 ? endW : 0), to = CHART_W - EDGE - endW;
    const sx = (v) => from + (v - lo) / (hi - lo || 1) * (to - from);
    const top = 30, bottom = top + rows.length * ROW;
    const kids = [label('viz-axis-title', EDGE, 14, x.title, 'start'), label('viz-axis-title', from, 14, y.title, 'start')];
    rows.forEach((r, i) => {
      const mid = top + i * ROW + ROW / 2, a = sx(Math.min(0, r.v)), b = sx(Math.max(0, r.v));
      kids.push(label('viz-tick', left - 10, mid, r.name, 'end'),
        ['rect', { class: 'viz-bar', x: r1(a), y: mid - 9, width: r1(b - a), height: 18, rx: 2 }],
        r.v < 0 ? label('viz-value', a - 6, mid, r.end, 'end') : label('viz-value', b + 6, mid, r.end, 'start'));
    });
    kids.push(line('viz-axis', sx(0), top, sx(0), bottom));
    if (rule) kids.push(line('viz-rule', sx(rule.y), top - 4, sx(rule.y), bottom + 4), label('viz-rule-label', sx(rule.y), bottom + 14, rule.label, sx(rule.y) > CHART_W / 2 ? 'end' : 'start'));
    return svg(spec, bottom + (rule ? 24 : 0) + EDGE, kids);
  }

  // Round numbers for the side of a line chart, about four steps: 9…60 → 0, 20, 40, 60.
  function ticks(lo, hi) {
    if (lo === hi) { lo -= 1; hi += 1; }
    const raw = (hi - lo) / 4, mag = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 5, 10].find((s) => s * mag >= raw) * mag;
    const out = [];
    for (let i = Math.floor(lo / step); i <= Math.ceil(hi / step); i++) out.push(+(i * step).toPrecision(12));
    return out;
  }

  // One or two lines. Each line is named at its end, so there is no legend; the second line is dashed, so the two
  // are never told apart by colour alone.
  function lines(spec) {
    const { x, y, color } = spec.encoding, rows = spec.data.values, note = spec.note, rule = spec.rule;
    const names = color ? [...new Set(rows.map((r) => r[color.field]))] : [null];
    const numeric = x.type === 'quantitative';
    const xs = [...new Set(rows.map((r) => r[x.field]))];
    if (numeric) xs.sort((a, b) => a - b);
    const pos = (v) => (numeric ? v : xs.indexOf(v));
    const first = pos(xs[0]), last = pos(xs[xs.length - 1]);
    const t = ticks(...[Math.min, Math.max].map((f) => f(...rows.map((r) => r[y.field]), ...(rule ? [rule.y] : []))));
    const show = (v) => (numeric ? say(v) : String(v));
    const height = 280, top = 44, bottom = height - EDGE - 40;
    const left = EDGE + Math.max(...t.map((v) => say(v).length)) * CH + 8;
    const right = CHART_W - EDGE - Math.max(color ? Math.max(...names.map((n) => n.length)) * CH + 10 : 0, show(xs[xs.length - 1]).length * CH / 2);
    const sx = (v) => left + (pos(v) - first) / (last - first || 1) * (right - left);
    const sy = (v) => bottom - (v - t[0]) / (t[t.length - 1] - t[0]) * (bottom - top);
    const kids = [label('viz-axis-title', EDGE, 14, y.title, 'start'), label('viz-axis-title', (left + right) / 2, height - EDGE - 8, x.title)];
    for (const v of t) kids.push(line(v === 0 ? 'viz-axis' : 'viz-grid', left, sy(v), right, sy(v)), label('viz-tick', left - 8, sy(v), say(v), 'end'));
    const every = Math.ceil(xs.length / 8);
    xs.forEach((v, i) => { if (i % every === 0 || i === xs.length - 1 && every === 1) kids.push(label('viz-tick', sx(v), bottom + 14, show(v))); });
    if (rule) kids.push(line('viz-rule', left, sy(rule.y), right, sy(rule.y)), label('viz-rule-label', left + 6, sy(rule.y) - 10, rule.label, 'start'));
    const ends = [];
    names.forEach((name, i) => {
      const pts = rows.filter((r) => !color || r[color.field] === name).sort((a, b) => pos(a[x.field]) - pos(b[x.field])).map((r) => [sx(r[x.field]), sy(r[y.field])]);
      kids.push(['path', { class: `viz-line viz-s${i + 1}`, d: pts.map(([px, py], j) => `${j ? 'L' : 'M'}${r1(px)} ${r1(py)}`).join(' ') }],
        ...pts.map(([px, py]) => ['circle', { class: `viz-dot viz-s${i + 1}`, cx: r1(px), cy: r1(py), r: 3 }]));
      if (color) ends.push({ name, i, at: pts[pts.length - 1][1] });
    });
    // two names that end at nearly the same height are moved apart, so both can be read
    if (ends.length === 2 && Math.abs(ends[0].at - ends[1].at) < 16) {
      const [up, down] = ends[0].at <= ends[1].at ? ends : [ends[1], ends[0]], mid = (up.at + down.at) / 2;
      up.at = mid - 8; down.at = mid + 8;
    }
    for (const e of ends) kids.push(label(`viz-end viz-s${e.i + 1}`, right + 8, e.at, e.name, 'start'));
    const marked = note && rows.find((r) => r[x.field] === note.x && (!color || r[color.field] === note.series));
    if (marked) {
      const px = sx(marked[x.field]), py = sy(marked[y.field]);
      kids.push(['circle', { class: 'viz-note-ring', cx: r1(px), cy: r1(py), r: 6 }], label('viz-note', px, py - 16, note.text, px > (left + right) / 2 ? 'end' : 'start'));
    }
    return svg(spec, height, kids);
  }

  // The picture as plain data, [tag, attributes, ...children] with labels as strings, the way md.js gives notes.
  function tree(spec) {
    if (spec.type === 'chart') return spec.mark === 'bar' ? bars(spec) : lines(spec);
    const p = layout(spec);
    const text = label;
    const kids = [];
    for (const a of p.arrows) {
      const t = trace(a.points);
      kids.push(['path', { class: `viz-arrow${a.dashed ? ' viz-dashed' : ''}`, d: t.line }], ['path', { class: 'viz-head', d: t.head }]);
    }
    for (const { label, labelBox: b } of p.arrows) {
      if (b) kids.push(['rect', { class: 'viz-arrow-bg', x: b.x, y: b.y, width: b.w, height: b.h, rx: 3 }], text('viz-arrow-label', b.x + b.w / 2, b.y + b.h / 2, label));
    }
    for (const b of p.boxes) {
      const ix = b.x + BOX_PAD + 5, iy = b.y + b.h / 2;  // middle of the tick or cross
      const mark = b.mark === 'good' ? `M${r1(ix - 5)} ${r1(iy + 0.5)} l3.5 3.5 l6.5 -8`
        : b.mark === 'bad' ? `M${r1(ix - 4)} ${r1(iy - 4)} l8 8 M${r1(ix + 4)} ${r1(iy - 4)} l-8 8` : null;
      kids.push(['g', { class: `viz-box${b.mark ? ` viz-${b.mark}` : ''}`, 'data-id': b.id },
        ['rect', { x: b.x, y: b.y, width: b.w, height: b.h, rx: 6 }],
        ...(mark ? [['path', { class: 'viz-mark', d: mark }]] : []),
        text('viz-label', b.x + (b.w + (b.mark ? MARK_W : 0)) / 2, iy, b.label)]);
    }
    return ['svg', { class: 'viz-pic', viewBox: `${p.x} ${p.y} ${p.width} ${p.height}`, width: p.width, height: p.height, 'font-size': 13, role: 'img', 'aria-label': spec.title }, ...kids];
  }

  function dom(node) {
    if (typeof node === 'string') return document.createTextNode(node);
    const [tag, attrs, ...kids] = node;
    const el = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    el.append(...kids.map(dom));
    return el;
  }

  // Draws one checked spec (a flow or a chart) into the container: its children are replaced by one
  // <figure class="viz"> holding the title, the picture, the summary and, for a chart, where its numbers come from. The container's own classes are left alone. Returns the figure.
  // A left-to-right flow wider than the container would be shrunk until it is hard to read, so it is drawn top to
  // bottom instead (only when the container is already on the page, so that its width is known).
  function draw(container, spec) {
    const part = (tag, cls, words) => { const el = document.createElement(tag); el.className = cls; el.textContent = words; return el; };
    const fig = part('figure', 'viz', '');
    try {
      let pic = tree(spec);
      if (spec.direction === 'LR' && container.clientWidth && pic[1].width > container.clientWidth) pic = tree({ ...spec, direction: 'TB' });
      fig.append(part('div', 'viz-title', spec.title), dom(pic), part('figcaption', 'viz-summary', spec.summary));
      if (spec.tag) fig.append(part('div', 'viz-tag', spec.source ? `${spec.tag}: ${spec.source}` : spec.tag));
    } catch {
      fig.replaceChildren(part('div', 'viz-error', 'This picture could not be shown.'));
      if (spec && typeof spec.summary === 'string') fig.append(part('figcaption', 'viz-summary', spec.summary));
    }
    container.replaceChildren(fig);
    return fig;
  }

  const api = { draw, flow: draw, tree, layout };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Viz = api;
})(typeof window !== 'undefined' ? window : globalThis);
