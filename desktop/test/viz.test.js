const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { layout, tree, flow } = require('../renderer/viz.js');

const chain = {
  type: 'flow', question: 'Where does the name come from?', title: 'The name comes from the job', summary: 'The reminder job reads the job record.',
  nodes: [{ id: 'cron', label: 'Reminder job' }, { id: 'job', label: 'Job record' }, { id: 'tpl', label: 'Email template' }],
  edges: [{ from: 'cron', to: 'job' }, { from: 'job', to: 'tpl', label: '2 first technician' }],
};
const loop = {
  ...chain,
  nodes: [{ id: 'a', label: 'Queue' }, { id: 'b', label: 'Worker' }, { id: 'c', label: 'Result', mark: 'good' }, { id: 'd', label: 'Failed', mark: 'bad' }],
  edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }, { from: 'a', to: 'c', label: 'skip' }, { from: 'c', to: 'a', label: 'again', dashed: true },
    { from: 'b', to: 'd' }, { from: 'd', to: 'b', label: 'retry' }],
};

test('top to bottom: one box per row, each 7.8 wide per character plus 28, rows 48 apart or more when a label needs it', () => {
  assert.deepEqual(layout(chain), {
    x: -87.2, y: -12, width: 174.4, height: 234,
    boxes: [
      { id: 'cron', label: 'Reminder job', mark: null, x: -60.8, y: 0, w: 121.6, h: 36 },
      { id: 'job', label: 'Job record', mark: null, x: -53, y: 84, w: 106, h: 36 },
      { id: 'tpl', label: 'Email template', mark: null, x: -68.6, y: 174, w: 137.2, h: 36 }],
    arrows: [
      { from: 'cron', to: 'job', label: null, dashed: false, points: [[0, 36], [0, 84]], labelBox: null },
      { from: 'job', to: 'tpl', label: '2 first technician', dashed: false, points: [[0, 120], [0, 174]], labelBox: { x: -75.2, y: 138, w: 150.4, h: 18 } }],
  });
});

test('left to right: the same flow runs along x, and the space after a box is as wide as its arrow label needs', () => {
  const p = layout({ ...chain, direction: 'LR' });
  assert.deepEqual([p.x, p.y, p.width, p.height], [-12, -30, 631.2, 60]);
  assert.deepEqual(p.boxes.map((b) => [b.x, b.y]), [[0, -18], [177.6, -18], [470, -18]]);
  assert.deepEqual(p.arrows[1].points, [[283.6, 0], [470, 0]]);
  assert.deepEqual(p.arrows[1].labelBox, { x: 301.6, y: -9, w: 150.4, h: 18 });
});

test('the picture is plain data: every label is a string, never markup', () => {
  const [tag, attrs, ...kids] = tree(chain);
  assert.equal(tag, 'svg');
  assert.deepEqual(attrs, { class: 'viz-pic', viewBox: '-87.2 -12 174.4 234', width: 174.4, height: 234, 'font-size': 13, role: 'img', 'aria-label': 'The name comes from the job' });
  assert.deepEqual(kids.slice(0, 2), [['path', { class: 'viz-arrow', d: 'M0 36 L0 76' }], ['path', { class: 'viz-head', d: 'M0 84 L-4 76 L4 76 Z' }]]);
  assert.deepEqual(kids.slice(4, 6), [
    ['rect', { class: 'viz-arrow-bg', x: -75.2, y: 138, width: 150.4, height: 18, rx: 3 }],
    ['text', { class: 'viz-arrow-label', x: 0, y: 147, 'text-anchor': 'middle', 'dominant-baseline': 'central', textLength: 140.4, lengthAdjust: 'spacingAndGlyphs' }, '2 first technician']]);
  assert.deepEqual(kids[6], ['g', { class: 'viz-box', 'data-id': 'cron' },
    ['rect', { x: -60.8, y: 0, width: 121.6, height: 36, rx: 6 }],
    ['text', { class: 'viz-label', x: 0, y: 18, 'text-anchor': 'middle', 'dominant-baseline': 'central', textLength: 93.6, lengthAdjust: 'spacingAndGlyphs' }, 'Reminder job']]);
  assert.equal(kids.length, 9);
});

test('markup in a label, an arrow label or the title stays text', () => {
  const bad = { ...chain, title: '<b>t</b>',
    nodes: [{ id: 'a', label: '<img src=x onerror=alert(1)>' }, { id: 'b', label: '</svg><script>' }, { id: 'c', label: 'Plain' }],
    edges: [{ from: 'a', to: 'b', label: '<i>x</i>' }, { from: 'b', to: 'c' }] };
  const tags = new Set(), texts = [];
  (function walk([tag, , ...kids]) { tags.add(tag); for (const k of kids) if (typeof k === 'string') texts.push(k); else walk(k); })(tree(bad));
  assert.deepEqual([...tags].sort(), ['g', 'path', 'rect', 'svg', 'text']);
  assert.deepEqual(texts, ['<i>x</i>', '<img src=x onerror=alert(1)>', '</svg><script>', 'Plain']);
  assert.equal(tree(bad)[1]['aria-label'], '<b>t</b>');
});

test('a good box gets a tick and a bad box a cross, each with its own class', () => {
  const boxes = tree(loop).slice(2).filter((n) => n[0] === 'g');
  assert.deepEqual(boxes.map((g) => g[1].class), ['viz-box', 'viz-box', 'viz-box viz-good', 'viz-box viz-bad']);
  assert.deepEqual(boxes[2][3], ['path', { class: 'viz-mark', d: 'M-92.8 192.5 l3.5 3.5 l6.5 -8' }]);
  assert.deepEqual(boxes[3][3], ['path', { class: 'viz-mark', d: 'M29 188 l8 8 M37 188 l-8 8' }]);
  assert.deepEqual(boxes.map((g) => g.length), [4, 4, 5, 5]);
});

test('an arrow that skips a row or goes back runs around the outside, and a dashed one is marked', () => {
  const p = layout(loop);
  const arrow = (from, to) => p.arrows.find((a) => a.from === from && a.to === to);
  assert.deepEqual(arrow('a', 'c').points, [[12, 36], [12, 50], [145.4, 50], [145.4, 160], [-48.4, 160], [-48.4, 174]]);
  assert.deepEqual(arrow('c', 'a').points, [[-72.4, 174], [-72.4, 156], [-149.3, 156], [-149.3, 54], [-12, 54], [-12, 36]]);
  assert.deepEqual(arrow('c', 'a').labelBox, { x: -173.8, y: 96, w: 49, h: 18 });
  assert.deepEqual(tree(loop).slice(2).filter((n) => n[0] === 'path' && n[1].class.includes('viz-dashed')).map((n) => n[1].d),
    ['M-72.4 174 L-72.4 161 Q-72.4 156 -77.4 156 L-144.3 156 Q-149.3 156 -149.3 151 L-149.3 59 Q-149.3 54 -144.3 54 L-17 54 Q-12 54 -12 49 L-12 44']);
});

test('two arrows between the same boxes in opposite directions run 6 either side of the middle', () => {
  const p = layout(loop);
  assert.deepEqual(p.arrows.filter((a) => [a.from, a.to].sort().join() === 'b,d').map((a) => a.points),
    [[[-6, 120], [54.4, 174]], [[66.4, 174], [6, 120]]]);
});

test('a start box that only feeds a later box sits beside that box\'s other sources, not in the first row', () => {
  const p = layout({ ...chain, nodes: [...chain.nodes, { id: 'sched', label: 'Schedule', mark: 'bad' }], edges: [...chain.edges, { from: 'sched', to: 'tpl', dashed: true }] });
  const y = Object.fromEntries(p.boxes.map((b) => [b.id, b.y]));
  assert.deepEqual(y, { cron: 0, job: 84, tpl: 174, sched: 84 });
});

test('no box overlaps another and no arrow passes through a box, in either direction', () => {
  const full = {
    ...chain,
    nodes: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((id) => ({ id, label: `Box ${id} with a name` })),
    edges: [['a', 'b'], ['a', 'c'], ['b', 'd'], ['c', 'd'], ['d', 'e'], ['a', 'e'], ['e', 'a'], ['e', 'f'], ['g', 'f'], ['f', 'h']]
      .map(([from, to], i) => ({ from, to, label: `${i + 1} goes on here` })),
  };
  for (const direction of ['TB', 'LR']) {
    const p = layout({ ...full, direction });
    const inside = (b, [x, y]) => x > b.x + 0.5 && x < b.x + b.w - 0.5 && y > b.y + 0.5 && y < b.y + b.h - 0.5;
    const overlaps = p.boxes.flatMap((a, i) => p.boxes.slice(i + 1).filter((b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h).map((b) => `${a.id}+${b.id}`));
    const crossings = p.arrows.flatMap((a) => a.points.slice(1).flatMap((to, i) => {
      const from = a.points[i], steps = Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / 2);
      const hit = p.boxes.find((b) => Array.from({ length: steps + 1 }, (_, s) => [from[0] + (to[0] - from[0]) * s / steps, from[1] + (to[1] - from[1]) * s / steps]).some((pt) => inside(b, pt)));
      return hit ? [`${a.from}>${a.to} through ${hit.id}`] : [];
    }));
    const labels = p.arrows.map((a) => a.labelBox);
    const labelOverlaps = labels.flatMap((a, i) => labels.slice(i + 1).filter((b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h)).length;
    assert.deepEqual({ direction, boxes: p.boxes.length, overlaps, crossings, labelOverlaps }, { direction, boxes: 8, overlaps: [], crossings: [], labelOverlaps: 0 });
  }
});

function fakeDocument() {
  const make = (tag) => ({
    tag, attrs: {}, kids: [], className: '',
    set textContent(v) { this.kids = v === '' ? [] : [String(v)]; },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    append(...kids) { this.kids.push(...kids); },
    replaceChildren(...kids) { this.kids = kids; },
    getAttribute(k) { return this.attrs[k]; },
    removeAttribute(k) { delete this.attrs[k]; },
    getComputedTextLength() { return this.kids[0].replace(/[^W]/g, '').length * 13 + this.kids[0].replace(/W/g, '').length * 6; },
    querySelectorAll(name) { return this.kids.flatMap((k) => (k.tag ? [...(k.tag === name ? [k] : []), ...k.querySelectorAll(name)] : [])); },
  });
  return { createElement: make, createElementNS: (ns, tag) => make(tag), createTextNode: (text) => text };
}

test('flow() replaces the container\'s children with one figure and leaves its classes alone', () => {
  globalThis.document = fakeDocument();
  const container = { ...document.createElement('div'), className: 'note-picture', clientWidth: 0 };
  container.kids = ['old'];
  const fig = flow(container, chain);
  assert.deepEqual([container.className, container.kids.length, container.kids[0] === fig], ['note-picture', 1, true]);
  assert.deepEqual(fig.kids.map((k) => [k.tag, k.className || k.attrs.class]), [['div', 'viz-title'], ['svg', 'viz-pic'], ['figcaption', 'viz-summary']]);
  assert.deepEqual([fig.tag, fig.className, fig.kids[0].kids, fig.kids[2].kids], ['figure', 'viz', ['The name comes from the job'], ['The reminder job reads the job record.']]);
  assert.deepEqual(fig.kids[1].kids.at(-1).kids.at(-1).kids, ['Email template']);
});

test('flow() never stretches a label, and fits in one that is wider than its room', () => {
  globalThis.document = fakeDocument();
  const fig = flow(document.createElement('div'), { ...chain, nodes: chain.nodes.map((n, i) => (i ? n : { ...n, label: 'WWWWWWWWWW' })) });
  const fitted = fig.querySelectorAll('text').filter((t) => t.attrs.textLength);
  assert.deepEqual(fitted.map((t) => [t.kids[0], t.attrs.textLength]), [['WWWWWWWWWW', '78']]);
});

test('flow() draws a left-to-right flow top to bottom when it is wider than its container', () => {
  globalThis.document = fakeDocument();
  const draw = (clientWidth) => flow({ ...document.createElement('div'), clientWidth }, { ...chain, direction: 'LR' }).kids[1].attrs.viewBox;
  assert.deepEqual([draw(700), draw(600), draw(0)], ['-12 -30 631.2 60', '-87.2 -12 174.4 234', '-12 -30 631.2 60']);
});

test('flow() shows one plain line and the summary for a spec it cannot draw', () => {
  globalThis.document = fakeDocument();
  const fig = flow(document.createElement('div'), { summary: 'Said in words.' });
  assert.deepEqual(fig.kids.map((k) => [k.className, k.kids]), [['viz-error', ['This picture could not be shown.']], ['viz-summary', ['Said in words.']]]);
});

test('viz.js never builds markup from text, runs text as code or sets a style attribute', () => {
  const source = fs.readFileSync(path.join(__dirname, '../renderer/viz.js'), 'utf8');
  assert.equal(source.match(/innerHTML|outerHTML|insertAdjacent|eval\(|new Function|\.style\b|setAttribute\('style'|document\.write/g), null);
});

const chartBase = { type: 'chart', question: 'Which part is largest?', title: 'B is the largest part', summary: 'B has 30, C 20 and A 10.', tag: 'inferred' };
const bar = { ...chartBase, mark: 'bar', data: { values: [{ p: 'A', n: 10 }, { p: 'B', n: 30 }, { p: 'C', n: 20 }] },
  encoding: { x: { field: 'p', type: 'nominal', title: 'Part' }, y: { field: 'n', type: 'quantitative', title: 'Count' } } };
const twoLines = { ...chartBase, mark: 'line',
  data: { values: [[10, 60, 9], [20, 60, 15], [31, 60, 22]].flatMap(([jobs, before, after]) => [{ jobs, steps: before, when: 'Before' }, { jobs, steps: after, when: 'After' }]) },
  encoding: { x: { field: 'jobs', type: 'quantitative', title: 'Jobs' }, y: { field: 'steps', type: 'quantitative', title: 'Steps' }, color: { field: 'when' } },
  rule: { y: 60, label: 'step limit 60' }, note: { x: 31, series: 'After', text: '22 steps' } };
const parts = (t, cls) => t.slice(2).filter((n) => String(n[1].class).split(' ').includes(cls));

test('bar chart: one row per bar, largest first, every bar starts at zero and carries its number', () => {
  const t = tree(bar);
  assert.deepEqual(t[1], { class: 'viz-pic', viewBox: '0 0 560 126', width: 560, height: 126, 'font-size': 13, role: 'img', 'aria-label': 'B is the largest part' });
  assert.deepEqual(parts(t, 'viz-tick').map((n) => n[2]), ['B', 'C', 'A']);
  assert.deepEqual(parts(t, 'viz-bar').map((n) => [n[1].x, n[1].y, n[1].width]), [[53.2, 35, 471.2], [53.2, 63, 314.1], [53.2, 91, 157.1]]);
  assert.deepEqual(parts(t, 'viz-value').map((n) => [n[1].x, n[2]]), [[530.4, '30'], [373.3, '20'], [216.3, '10']]);
  assert.deepEqual(parts(t, 'viz-axis-title').map((n) => n[2]), ['Part', 'Count']);
});

test('bar chart: steps and dates keep their order; a bar below zero goes left; the note and the limit line are drawn', () => {
  const t = tree({ ...bar, data: { values: [{ p: 'A', n: 10 }, { p: 'B', n: -30 }, { p: 'C', n: 20 }] }, encoding: { ...bar.encoding, x: { ...bar.encoding.x, type: 'ordinal' } },
    rule: { y: 15, label: 'limit 15' }, note: { x: 'C', text: 'new' } });
  assert.deepEqual(parts(t, 'viz-tick').map((n) => n[2]), ['A', 'B', 'C']);
  assert.deepEqual(parts(t, 'viz-value').map((n) => [n[2], n[1]['text-anchor']]), [['10', 'start'], ['-30', 'end'], ['20  new', 'start']]);
  assert.deepEqual([parts(t, 'viz-rule').length, parts(t, 'viz-rule-label')[0][2]], [1, 'limit 15']);
  const [a, b] = parts(t, 'viz-bar');
  assert.equal(r(b[1].x + b[1].width), a[1].x);
});
const r = (n) => Math.round(n * 10) / 10;

test('line chart: round numbers up the side, one path per line, each line named at its end, the second one dashed in the style sheet', () => {
  const t = tree(twoLines);
  assert.deepEqual(parts(t, 'viz-tick').map((n) => n[2]), ['0', '20', '40', '60', '10', '20', '31']);
  assert.deepEqual(parts(t, 'viz-line').map((n) => n[1].class), ['viz-line viz-s1', 'viz-line viz-s2']);
  assert.deepEqual(parts(t, 'viz-end').map((n) => [n[1].class, n[2]]), [['viz-end viz-s1', 'Before'], ['viz-end viz-s2', 'After']]);
  assert.deepEqual([parts(t, 'viz-dot').length, parts(t, 'viz-note-ring').length, parts(t, 'viz-note')[0][2], parts(t, 'viz-rule-label')[0][2]], [6, 1, '22 steps', 'step limit 60']);
  assert.equal(parts(t, 'viz-line')[0][1].d, 'M35.6 44 L252.6 44 L491.2 44');
});

test('line chart with names on x: points are evenly spaced in the order given', () => {
  const t = tree({ ...chartBase, mark: 'line', data: { values: [{ p: 'a', n: 0 }, { p: 'b', n: 50 }, { p: 'c', n: 100 }] },
    encoding: { x: { field: 'p', type: 'ordinal', title: 'Step' }, y: { field: 'n', type: 'quantitative', title: 'Count' } } });
  assert.equal(parts(t, 'viz-line')[0][1].d, 'M43.4 228 L293.8 136 L544.1 44');
  assert.deepEqual(parts(t, 'viz-tick').map((n) => n[2]), ['0', '50', '100', 'a', 'b', 'c']);
  assert.equal(parts(t, 'viz-end').length, 0);
});

test('chart: markup in a name stays text, and draw() adds where the numbers come from', () => {
  const t = tree({ ...bar, data: { values: [{ p: '<b>A</b>', n: 10 }, { p: 'B', n: 30 }, { p: 'C', n: 20 }] } });
  assert.deepEqual(parts(t, 'viz-tick').map((n) => n[2]), ['B', 'C', '<b>A</b>']);
  assert.deepEqual([...new Set(t.slice(2).map((n) => n[0]))].sort(), ['path', 'rect', 'text']);
  globalThis.document = fakeDocument();
  const fig = flow(document.createElement('div'), { ...bar, tag: 'measured', source: 'run of 18 Nov' });
  assert.deepEqual(fig.kids.map((k) => k.className || k.attrs.class), ['viz-title', 'viz-pic', 'viz-summary', 'viz-tag']);
  assert.deepEqual(fig.kids[3].kids, ['measured: run of 18 Nov']);
});
