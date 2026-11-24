// The pure parts of the window: notes as trees, terminal colours, times, and which chat rows to repaint.
const test = require('node:test');
const assert = require('node:assert/strict');
const { markdown, inline, ansi, hm, firstChange } = require('../renderer/md.js');

test('a note line becomes text with bold, code, links and known terms', () => {
  assert.deepEqual(inline('**Done:** see [the run](https://x.test/1), `npm test` and the [plan](term:3).'), [
    ['strong', {}, 'Done:'], ' see ', ['a', { href: 'https://x.test/1' }, 'the run'], ', ', ['code', {}, 'npm test'],
    ' and the ', ['span', { class: 'term', 'data-term': '3' }, 'plan'], '.']);
});

test('a bare address becomes a link, without the full stop after it', () => {
  assert.deepEqual(inline('Up at http://localhost:5199.'), ['Up at ', ['a', { href: 'http://localhost:5199' }, 'http://localhost:5199'], '.']);
});

test('markup a session writes stays text: it is never turned into elements', () => {
  assert.deepEqual(markdown('<img src=x onerror=alert(1)>'), [['p', {}, '<img src=x onerror=alert(1)>']]);
});

test('each line is its own part; table rows and bullets stay together', () => {
  const tree = markdown('**What happened:**\n- one\n- two\n| A | B |\n|---|---|\n| 1 | 2 |\nNothing needed');
  assert.deepEqual(tree.map((n) => n[0]), ['h4', 'ul', 'div', 'p']);
  assert.deepEqual(tree[0], ['h4', {}, 'What happened:'], 'a line that is all bold is a section header');
  assert.deepEqual(markdown('**Done** and more')[0][0], 'p', 'bold at the start of a line is not');
  assert.deepEqual(tree[1], ['ul', {}, ['li', {}, 'one'], ['li', {}, 'two']]);
  assert.deepEqual(tree[2][2], ['table', {}, ['thead', {}, ['tr', {}, ['th', {}, 'A'], ['th', {}, 'B']]], ['tbody', {}, ['tr', {}, ['td', {}, '1'], ['td', {}, '2']]]]);
});

test('numbered lines make a numbered list; fenced code keeps its line breaks', () => {
  assert.deepEqual(markdown('1. first\n2. second')[0], ['ol', {}, ['li', {}, 'first'], ['li', {}, 'second']]);
  assert.deepEqual(markdown('```\na\n  b\n```'), [['pre', {}, 'a\n  b']]);
});

test('terminal colours: basic, 256-colour and true colour, reset, and carried to the next line', () => {
  const first = ansi('\x1b[32mgreen\x1b[0m plain \x1b[1;38;5;215mbold orange');
  assert.deepEqual(first.spans, [{ fg: '#7fbf8f', text: 'green' }, { text: ' plain ' }, { bold: true, fg: 'rgb(255,175,95)', text: 'bold orange' }]);
  assert.deepEqual(ansi('still\x1b[0m', first.style).spans, [{ bold: true, fg: 'rgb(255,175,95)', text: 'still' }]);
  assert.deepEqual(ansi('\x1b[48;2;1;2;3mbg').spans, [{ bg: 'rgb(1,2,3)', text: 'bg' }]);
});

test('other control codes are dropped, not shown', () => {
  assert.deepEqual(ansi('a\x1b[2Kb\x1b]0;title\x07c\x1b[?25l').spans.map((s) => s.text).join(''), 'abc');
});

test('a time shows as HH:MM today and with its date on another day', () => {
  const now = new Date(2026, 10, 18, 23, 0), pad = (n) => String(n).padStart(2, '0');
  const today = new Date(2026, 10, 18, 9, 5), earlier = new Date(2026, 10, 3, 15, 0);
  assert.equal(hm(today.toISOString(), now), `${pad(today.getHours())}:05`);
  assert.equal(hm(earlier.toISOString(), now), '3 Nov 15:00');
  assert.equal(hm('not a time', now), 'not a time');
});

test('only the rows from the first difference on are repainted', () => {
  assert.equal(firstChange(['a', 'b'], ['a', 'b', 'c']), 2);   // one new row at the end
  assert.equal(firstChange(['a', 'c'], ['a', 'b', 'c']), 1);   // a row arrived in the middle
  assert.equal(firstChange(['a', 'b'], ['a', 'b']), 2);        // nothing new
  assert.equal(firstChange(['a', 'b'], []), 0);                // the group was reset
});
