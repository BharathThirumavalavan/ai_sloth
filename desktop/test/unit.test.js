const test = require('node:test');
const assert = require('node:assert/strict');
const { markdown, withSources, inline, ansi, onLight, hm, refName } = require('../renderer/md.js');

test('a link chip to a message, comment, chat or record is named in words, never by its id', () => {
  assert.deepEqual(refName('msg', { mine: true, said: 'can you give me the system architecture of the chief of staff' }),
    { label: 'your message: can you give me the system architecture…', tip: 'Goes to your message' });
  assert.deepEqual(refName('msg', { who: 'Scout', said: 'The build is green' }), { label: 'Scout\'s message: The build is green', tip: 'Goes to Scout\'s message' });
  assert.deepEqual(refName('comment', { said: 'Retry once only' }), { label: 'comment: Retry once only', tip: 'Goes to this comment' });
  assert.deepEqual(refName('chat', { who: 'Scout' }), { label: 'Scout\'s chat', tip: 'Goes to Scout\'s chat' });
  assert.deepEqual(refName('decision'), { label: 'decision', tip: 'Goes to this decision' });
  assert.deepEqual(refName('msg'), { label: 'message', tip: 'Goes to this message' });
});

test('italic, a quiet line and When / Then lines get their own look; stars that are not italic stay as typed', () => {
  assert.deepEqual(markdown('It is *only* the side bar')[0], ['p', {}, 'It is ', ['em', {}, 'only'], ' the side bar']);
  assert.deepEqual(markdown('**bold** and *soft*')[0], ['p', {}, ['strong', {}, 'bold'], ' and ', ['em', {}, 'soft']]);
  assert.deepEqual(markdown('2*3*4 and a * b * c')[0], ['p', {}, '2*3*4 and a * b * c']);
  assert.deepEqual(markdown('* one\n* two')[0], ['ul', {}, ['li', {}, 'one'], ['li', {}, 'two']]);
  assert.deepEqual(markdown('-# Checked on staging only')[0], ['p', { class: 'quiet-line' }, 'Checked on staging only']);
  assert.deepEqual(markdown('When: you press Send\nThen: it goes at once').slice(0, 2), [
    ['p', { class: 'state cue' }, ['strong', { class: 'state-label when' }, 'When'], ' ', 'you press Send'],
    ['p', { class: 'state cue' }, ['strong', { class: 'state-label then' }, 'Then'], ' ', 'it goes at once']]);
});

test('a status line, a stage strip and a not-checked line each get their own coloured part; plain lines stay plain', () => {
  assert.deepEqual(markdown('Done: the web app starts.\n**Blocked:** browser tables')[0], ['p', { class: 'state' }, ['strong', { class: 'state-label done' }, 'Done'], ' ', 'the web app starts.']);
  assert.deepEqual(markdown('**Blocked:** browser tables')[0][2], ['strong', { class: 'state-label blocked' }, 'Blocked']);
  assert.deepEqual(markdown('Plan ✅ → Build ✅ → Test ⏳ → Merge')[0], ['div', { class: 'stages' },
    ['span', { class: 'stage done' }, 'Plan'], ['span', { class: 'stage-arrow' }, '→'], ['span', { class: 'stage done' }, 'Build'],
    ['span', { class: 'stage-arrow' }, '→'], ['span', { class: 'stage now' }, 'Test'], ['span', { class: 'stage-arrow' }, '→'], ['span', { class: 'stage later' }, 'Merge']]);
  assert.deepEqual(markdown('Not checked: which reason is the real one.')[0][1], { class: 'unchecked' });
  for (const line of ['Not done: the Mac build', '**Not tested:** on a phone']) assert.deepEqual(markdown(line)[0][1], { class: 'unchecked' });
  assert.deepEqual(markdown('Not done yet, still building')[0], ['p', {}, 'Not done yet, still building'], 'Not done without a colon is prose');
  assert.deepEqual(markdown('Understood: you want the cause only.')[0], ['p', { class: 'state understood' }, ['strong', { class: 'state-label understood' }, 'Understood'], ' ', 'you want the cause only.']);
  assert.deepEqual(markdown('Now: I\'ll read the list.')[0], ['p', { class: 'state intent' }, ['strong', { class: 'state-label now' }, 'Now'], ' ', 'I\'ll read the list.']);
  assert.deepEqual(markdown('Gap: You think it was slow.')[0], ['p', { class: 'state gap' }, ['strong', { class: 'state-label gap' }, 'Gap'], ' ', 'You think it was slow.']);
  assert.deepEqual(markdown('**Yaana:** I add screenshots.')[0],['p', { class: 'state yaana' }, ['strong', { class: 'state-label yaana' }, 'Yaana'], ' ', 'I add screenshots.']);
  assert.deepEqual(markdown('Yaana is on')[0], ['p', {}, 'Yaana is on'], 'its name without a colon is prose');
  assert.deepEqual(markdown('Read a → b → c in the logs')[0], ['p', {}, 'Read a → b → c in the logs'], 'arrows with no stage mark are prose');
  assert.deepEqual(markdown('Done and dusted, nothing more')[0], ['p', {}, 'Done and dusted, nothing more'], 'Done without a colon is prose');
});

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
  const num = { class: 'num' };
  assert.deepEqual(tree[2][2], ['table', {}, ['thead', {}, ['tr', {}, ['th', num, 'A'], ['th', num, 'B']]], ['tbody', {}, ['tr', {}, ['td', num, '1'], ['td', num, '2']]]]);
});

test('a table column of mostly numbers, counts, times or durations is marked num, its header too; a text column is not', () => {
  const table = markdown('| Suite | Passed | Time | Ends |\n|---|---|---|---|\n| Engine | 37 of 40 | 2.4 s | 14:02 |\n| Backend | 1,286 of 1,286 | 2 min 14 s | 22:00 – 02:10 |\n| Window | none | 41 s | later |')[0][2];
  const marks = (row) => row.slice(2).map((cell) => cell[1].class || '');
  assert.deepEqual(marks(table[2][2]), ['', 'num', 'num', 'num'], 'the header follows its column');
  assert.deepEqual(marks(table[3][2]), ['', 'num', 'num', 'num'], '2 of 3 numbers is mostly numbers');
  assert.deepEqual(marks(markdown('| Try | Waits |\n|---|---|\n| 1st retry | 2 seconds |\n| 2nd retry | 4 seconds |')[0][2][3][2]), ['', 'num']);
});

test('a status word after its icon, or alone in a table cell, becomes a status; inside a sentence it stays a word', () => {
  assert.deepEqual(inline('Engine ✅ passed, readers ❌ Failed (2 s), docs ⏳ waiting'), ['Engine ', ['status', { role: 'success' }, 'passed'], ', readers ',
    ['status', { role: 'fail' }, 'Failed'], ' (2 s), docs ', ['status', { role: 'warn' }, 'waiting']]);
  assert.deepEqual(inline('all 40 passed and the push is done'), ['all 40 passed and the push is done']);
  assert.deepEqual(inline('⛔ blocked, ➖ skipped, ✔️ done').filter((n) => typeof n !== 'string').map((n) => n[1].role), ['fail', 'warn', 'success'], 'the icons the chat reader adds count too');
  assert.deepEqual(markdown('| Test | Result |\n|---|---|\n| Engine | blocked |\n| Docs | not done |')[0][2][3].slice(2).map((row) => row[3].slice(2)),
    [[['status', { role: 'fail' }, 'blocked']], ['not done']]);
  assert.deepEqual(markdown('| Suite | ✅ Passed |\n|---|---|\n| Engine | ✅ passed |')[0][2][2][2][3], ['th', {}, '✅ Passed'], 'a header names its column, it is no status');
  assert.deepEqual(markdown('✅ Passed\n❌ Failed: the crew list drops a name'), [['p', {}, ['status', { role: 'success' }, 'Passed']],
    ['p', {}, ['status', { role: 'fail' }, 'Failed'], ': the crew list drops a name']], 'alone on a line, or leading one');
});

test('numbered lines make a numbered list; fenced code keeps its line breaks', () => {
  assert.deepEqual(markdown('1. first\n2. second')[0], ['ol', {}, ['li', {}, 'first'], ['li', {}, 'second']]);
  assert.deepEqual(markdown('```\na\n  b\n```'), [['pre', {}, 'a\n  b']]);
});

test('footnotes: each [^label] becomes a numbered superscript link in reading order, and the notes a list at the end that links back', () => {
  const sup = (label, n) => ['sup', { class: 'fn-ref px-px text-label-small leading-none', 'data-fn-id': `ref-${label}` }, ['fn', { to: `def-${label}` }, n]];
  const back = (label) => ['fn', { to: `ref-${label}`, label: 'Back to the text' }, '↩'];
  const tree = markdown('First[^b] then **second**[^a].\n\n[^a]: The **a** note.\n[^b]: See doc:plan-1\nAgain[^b].');
  assert.deepEqual(tree[0], ['p', {}, 'First', sup('b', '1'), ' then ', ['strong', {}, 'second'], sup('a', '2'), '.']);
  assert.deepEqual(tree[1], ['p', {}, 'Again', sup('b', '1'), '.'], 'a second reference keeps its number');
  assert.deepEqual(tree[2], ['ol', { class: 'footnotes m-0 mt-2 border-0 border-t border-solid border-outline-variant pl-5 pt-2 text-body-small text-on-surface-variant' },
    ['li', { 'data-fn-id': 'def-b' }, 'See ', ['span', { class: 'ref', 'data-ref': 'doc:plan-1' }, 'doc:plan-1'], ' ', back('b')],
    ['li', { 'data-fn-id': 'def-a' }, 'The ', ['strong', {}, 'a'], ' note.', ' ', back('a')]]);
  assert.equal(tree.length, 3, 'definition lines are not shown where they were written');
});

test('footnotes: a reference with no note, a note nobody cites and a note inside code stay as they are or go', () => {
  assert.deepEqual(markdown('Lone[^x] ref.'), [['p', {}, 'Lone', '[^x]', ' ref.']]);
  assert.deepEqual(markdown('Plain text.\n[^y]: unused'), [['p', {}, 'Plain text.']], 'a note nobody cites is not listed');
  assert.deepEqual(markdown('```\n[^z]: code\n```\nUse[^z]'), [['pre', {}, '[^z]: code'], ['p', {}, 'Use', '[^z]']], 'a fenced line is code, not a note');
  assert.deepEqual(inline('Outside[^1]'), ['Outside', '[^1]'], 'a line read alone has no notes');
});

const cited = (text) => withSources(text, () => markdown(text));
const sourceSaid = (note) => cited(`Said[^1].\n[^1]: ${note}`)[0][3][1].sources[0];

test('footnotes in a message: those beside each other make one label, in the order written, and no list follows', () => {
  const tree = cited('One[^a][^b], [^c] two[^a] and *three*[^c][^c].\n\n[^a]: https://a.test/x\n[^b]: app/b.ts:4\n[^c]: doc:plan');
  const refs = (line) => line.filter((node) => node[0] === 'cite').map((node) => node[1].sources.map((s) => s.ref));
  assert.deepEqual(refs(tree[0]), [['https://a.test/x', 'app/b.ts:4', 'plan'], ['https://a.test/x'], ['plan']]);
  assert.equal(tree.length, 1);
  assert.deepEqual(withSources('[^1]: https://a.test/x', () => inline('A title[^1]', false))[1][0], 'cite', 'a title finds the notes of its message');
  assert.deepEqual(inline('After[^1]'), ['After', '[^1]'], 'and they are forgotten after it');
});

test('footnotes in a message: the address, title and quoted words are read from the note', () => {
  assert.deepEqual(sourceSaid('https://m3.material.io/dialogs "Esc closes it"'), { kind: 'web', ref: 'https://m3.material.io/dialogs', title: '', quote: 'Esc closes it', more: [] });
  assert.deepEqual(sourceSaid('**[Dialogs](https://m3.material.io/dialogs)**, the Anatomy part — “Esc closes it”'),
    { kind: 'web', ref: 'https://m3.material.io/dialogs', title: 'Dialogs', quote: 'Esc closes it', more: ['the Anatomy part'] });
  assert.deepEqual(sourceSaid('The retry rule: `app/retry.ts:42-44`.'), { kind: 'path', ref: 'app/retry.ts:42-44', title: 'The retry rule', quote: '', more: [] });
  assert.deepEqual(sourceSaid('See doc:plan-1#L88'), { kind: 'doc', ref: 'plan-1#L88', title: '', quote: '', more: [] });
  assert.deepEqual(sourceSaid('See https://a.test and https://b.test').more.filter((n) => n[0] === 'a').length, 2, 'a second address stays a link in the card');
});

test('footnotes in a message: a note with no text, no address or a broken one never breaks the message', () => {
  assert.deepEqual(cited('Said[^1].\n[^1]:  '), [['p', {}, 'Said', '[^1]', '.']]);
  assert.deepEqual(cited('Said[^1].'), [['p', {}, 'Said', '[^1]', '.']]);
  assert.deepEqual(sourceSaid('From the **staging** run.'), { title: 'From the staging run.', quote: '', more: ['From the staging run.'] });
  assert.deepEqual(sourceSaid('see [^1]'), { title: 'see [^1]', quote: '', more: ['see ', '[^1]'] }, 'a note that cites itself');
  for (const bad of ['http://[bad', '[x](javascript:alert) y', '"only words"', '((', '"', '<img src=x onerror=alert(1)>']) assert.equal(sourceSaid(bad).kind, undefined, bad);
});

test('lines starting with > make one quote, a paragraph per line', () => {
  assert.deepEqual(markdown('> first **one**\n>\n>second\nafter'),
    [['blockquote', {}, ['p', {}, 'first ', ['strong', {}, 'one']], ['p', {}, 'second']], ['p', {}, 'after']]);
});

test('a checklist line becomes a list item with a ticked or empty box; a plain bullet in the same list stays plain', () => {
  assert.deepEqual(markdown('- [x] tests pass\n- [ ] **push** it\n- note'), [['ul', {},
    ['li', { class: 'list-none' }, ['checkbox', { checked: true }], 'tests pass'],
    ['li', { class: 'list-none' }, ['checkbox', { checked: false }], ['strong', {}, 'push'], ' it'],
    ['li', {}, 'note']]]);
});

test('a +++ fold holds the lines up to its closing +++, title first; one left open ends with the message', () => {
  assert.deepEqual(markdown('Answer\n+++ The **raw** log\n- a\n```\nx\n```\n+++\nafter'),
    [['p', {}, 'Answer'], ['fold', {}, ['summary', {}, 'The ', ['strong', {}, 'raw'], ' log'], ['ul', {}, ['li', {}, 'a']], ['pre', {}, 'x']], ['p', {}, 'after']]);
  assert.deepEqual(markdown('+++ Outer\n+++ Inner\nin\n+++\nout'), [['fold', {}, ['summary', {}, 'Outer'], ['fold', {}, ['summary', {}, 'Inner'], ['p', {}, 'in']], ['p', {}, 'out']]]);
  assert.deepEqual(markdown('+++'), [['p', {}, '+++']], 'a closing mark with nothing open stays text');
});

test('a mermaid fence becomes a figure holding its source as text, and is drawn with no markup path', () => {
  assert.deepEqual(markdown('```mermaid\nflowchart LR\n  a["<img src=x onerror=alert(1)>"] --> b\n```'),
    [['figure', { class: 'mermaid' }, 'flowchart LR\n  a["<img src=x onerror=alert(1)>"] --> b']]);
  const src = require('node:fs').readFileSync(require.resolve('../renderer/figure.js'), 'utf8');
  assert.doesNotMatch(src, /innerHTML|outerHTML|insertAdjacentHTML|document\.write/, 'figure.js never writes markup into the page');
});

test('step markers cut a diagram into frames: each frame is everything before the next marker', () => {
  const { frames } = require('../renderer/figure.js');
  assert.deepEqual(frames('flowchart LR\n%% step\na --> b\n%% step\nb --> c\n%% step\nc --> d'),
    ['flowchart LR\n%% step\na --> b', 'flowchart LR\n%% step\na --> b\n%% step\nb --> c', 'flowchart LR\n%% step\na --> b\n%% step\nb --> c\n%% step\nc --> d']);
  assert.deepEqual(frames('pie\n"a" : 1'), ['pie\n"a" : 1'], 'no markers: one frame, the whole diagram');
});

test('terminal colours: basic, 256-colour and true colour, reset, and carried to the next line', () => {
  const first = ansi('\x1b[32mgreen\x1b[0m plain \x1b[1;38;5;215mbold orange');
  assert.deepEqual(first.spans, [{ fg: 'var(--color-success-icon)', text: 'green' }, { text: ' plain ' }, { bold: true, fg: 'rgb(255,175,95)', text: 'bold orange' }]);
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

const Layout = require('../renderer/layout.js');

const keys = (l, id) => Layout.group(l, id).tabs.map((t) => t.key).join();
const f = (k) => ({ kind: 'file', key: k, path: k });
const withChat = () => Layout.open(Layout.layoutOf({}), { kind: 'chat', key: 'chat' });

test('the activity strip: the picked icon again folds the side bar, another opens it there', () => {
  const l = Layout.layoutOf({ activity: 'code', sideOpen: true });
  assert.deepEqual([Layout.pick(l, 'code').sideOpen, Layout.pick(l, 'code').activity], [false, 'code']);
  assert.deepEqual([Layout.pick({ ...l, sideOpen: false }, 'code').sideOpen, Layout.pick(l, 'notes').activity, Layout.pick(l, 'notes').sideOpen], [true, 'notes', true]);
});

test('Settings is a side bar part over the one picked before it: off gives that part back; a click on that part opens rather than folds', () => {
  const l = Layout.layoutOf({ activity: 'code', sideOpen: true }), on = Layout.settingsSide(l, true);
  assert.deepEqual([on.activity, Layout.settingsSide(on, true), Layout.settingsSide(on, false).activity, Layout.settingsSide(l, false)], ['settings', on, 'code', l]);
  assert.deepEqual([Layout.pick(on, 'code').activity, Layout.pick(on, 'code').sideOpen], ['code', true]);
  assert.deepEqual([Layout.layoutOf(JSON.parse(JSON.stringify(on))).activity, Layout.layoutOf(JSON.parse(JSON.stringify(on))).under, Layout.layoutOf({ under: 'settings' }).under], ['settings', 'code', 'chat']);
});

test('the Rules part is kept as the side bar\'s part; its rules tab is one in the window and opens again from a saved layout', () => {
  assert.equal(Layout.layoutOf({ activity: 'rules' }).activity, 'rules');
  const tab = { kind: 'rules', key: 'rules' };
  let l = Layout.open(withChat(), tab, { group: 'g1' });
  l = Layout.split(l, 'g1', 'rules', 'right');
  assert.deepEqual([keys(l, 'g1'), keys(l, 'g2')], ['chat', 'rules'], 'a split moves it, as the settings tab');
  assert.deepEqual(keys(Layout.layoutOf(JSON.parse(JSON.stringify(l))), 'g2'), 'rules');
});

test('the Skills part is kept as the side bar\'s part; a skill\'s tab opens again from a saved layout; the rules page is one in the window', () => {
  assert.equal(Layout.layoutOf({ activity: 'skills' }).activity, 'skills');
  assert.deepEqual(Layout.ACTIVITIES.slice(-2), ['skills', 'settings'], 'the last part of the strip, after Rules; then the gear');
  let l = Layout.open(withChat(), { kind: 'skill', key: 'skill:aisloth:review', full: 'aisloth:review' });
  l = Layout.open(l, { kind: 'rules', key: 'rules' });
  l = Layout.split(l, 'g1', 'rules', 'right');
  const back = Layout.layoutOf(JSON.parse(JSON.stringify(l)));
  assert.deepEqual([back.groups[0].tabs[1], keys(back, 'g2')], [{ kind: 'skill', key: 'skill:aisloth:review', full: 'aisloth:review' }, 'rules']);
  assert.deepEqual(keys(Layout.layoutOf({ groups: [{ id: 'g1', tabs: [{ kind: 'skill', key: 'skill:x' }] }] }), 'g1'), '', 'a skill tab without its skill is dropped');
});

test('the Dictionary is one tab in the window; a saved layout with tabs of single words opens with the Dictionary in their place', () => {
  const word = (w) => ({ kind: 'noteitem', key: `noteitem:words:${w}`, note: 'words', id: w });
  const back = Layout.layoutOf({ groups: [{ id: 'g1', tabs: [{ kind: 'chat', key: 'chat' }, word('van'), word('crew')], active: 'noteitem:words:crew' },
    { id: 'g2', tabs: [word('slot'), { kind: 'noteitem', key: 'noteitem:decisions:3', note: 'decisions', id: '3' }], active: 'noteitem:words:slot' }] });
  assert.deepEqual(back.groups.map((g) => [keys(back, g.id), g.active]), [['chat,dictionary', 'dictionary'], ['noteitem:decisions:3', 'noteitem:decisions:3']]);
  const l = Layout.open(Layout.open(back, { kind: 'dictionary', key: 'dictionary' }, { group: 'g2' }), { kind: 'dictionary', key: 'dictionary' }, { group: 'g2' });
  assert.deepEqual([keys(l, 'g1'), keys(l, 'g2'), l.focus], ['chat,dictionary', 'noteitem:decisions:3', 'g1'], 'opening it again shows the one already open');
});

test('a search field\'s words become one pattern: plain text as typed, or a regular expression; whole word and case when asked; a broken expression is none', () => {
  const { findPattern } = require('../renderer/files.js');
  const hits = (q, text) => findPattern(q).test(text);
  assert.deepEqual([hits({ text: 'a.b' }, 'axb'), hits({ text: 'a.b', regex: true }, 'axb'), hits({ text: 'VAN' }, 'the van'), hits({ text: 'VAN', matchCase: true }, 'the van'),
    hits({ text: 'van', wholeWord: true }, 'vans'), hits({ text: 'van', wholeWord: true }, 'a van.')], [false, true, true, false, false, true]);
  assert.deepEqual([findPattern({ text: '(', regex: true }), findPattern({ text: 'x' }, 'g').flags], [null, 'gi']);
});

test('a folder reads as its name with up to three folders above it; the home folder itself reads in full', () => {
  const { shortPath } = require('../renderer/files.js');
  const read = (p) => shortPath(p, '/home/ada');
  assert.deepEqual(['/home/ada/Development/code/kb', '/home/ada/a/b/c/d', '/home/ada/a/b/c/d/e', '/home/ada', '/home/adam/kb', '/srv/a/b/c/d', '/'].map(read),
    ['~/Development/code/kb', '~/a/b/c/d', '…/b/c/d/e', '/home/ada', '/home/adam/kb', '…/a/b/c/d', '/']);
});

test('tabs of the old folder close and the others stay', () => {
  let l = withChat();
  for (const t of [{ kind: 'file', key: 'file:a.js', path: 'a.js' }, { kind: 'dictionary', key: 'dictionary' }, { kind: 'results', key: 'results' }]) l = Layout.open(l, t);
  const kinds = Layout.withoutKinds(l, ['file', 'diff', 'results']).groups.flatMap((g) => g.tabs.map((t) => t.kind));
  assert.deepEqual(kinds, ['chat', 'dictionary']);
});

test('a file path opens as a picture, a video or text by its extension, whatever folder or case', () => {
  const { mediaKind } = require('../renderer/files.js');
  assert.deepEqual(['shot.png', 'docs/a b.JPG', '/abs/x.jpeg', 'x.gif', 'x.webp', 'x.bmp', 'logo.svg', 'x.avif', 'file:///t/a.png', 'clip.mp4', 'clip.WEBM', 'a.png.txt', 'png', 'x.heic', 'main.js', '']
    .map(mediaKind), ['image', 'image', 'image', 'image', 'image', 'image', 'image', 'image', 'image', 'video', 'video', null, null, null, null, null]);
});

test('one tab header: the split is one group; a single tab shows on its own and the group brings the split back; dragging a screen out ends its place in the split', () => {
  let l = Layout.open(withChat(), f('a'));
  l = Layout.split(l, 'g1', 'a', 'right', { moveIt: true });
  assert.deepEqual([l.zoom, Layout.pairOf(l)], [null, { g1: 'chat', g2: 'a' }]);
  l = Layout.tidy(Layout.open(l, f('b')));
  assert.deepEqual([l.zoom, Layout.pairOf(l), Layout.group(l, 'g2').active], ['g2', { g1: 'chat', g2: 'a' }, 'b'], 'a new tab shows on its own; the split is kept');
  const back = Layout.tidy(Layout.activate(l, 'g1', 'chat'));
  assert.deepEqual([back.zoom, Layout.group(back, 'g2').active, back.focus], [null, 'a', 'g1'], 'the group\'s Chat brings the split back as it was');
  assert.deepEqual(Layout.layoutOf(JSON.parse(JSON.stringify(l))).zoom, 'g2', 'kept in the saved layout');
  assert.equal(Layout.tidy({ ...l, focus: 'g1' }).zoom, null, 'moving the keys to the other screen shows the split');
  const out = Layout.tidy(Layout.ungroup(back, 'g2'));
  assert.deepEqual([out.groups.length, keys(out, 'g1'), Layout.group(out, 'g1').active, out.zoom], [1, 'chat,a,b', 'chat', null], 'its tabs join the other screen, quietly');
});

test('a session\'s tab opens again from a saved layout, with its role', () => {
  const l = Layout.open(withChat(), { kind: 'session', key: 'session:builder', role: 'builder', extra: 1 });
  assert.deepEqual(Layout.layoutOf(JSON.parse(JSON.stringify(l))).groups[0].tabs.slice(1),
    [{ kind: 'session', key: 'session:builder', role: 'builder' }]);
  assert.deepEqual(keys(Layout.layoutOf({ groups: [{ id: 'g1', tabs: [{ kind: 'session', key: 'session:x' }] }] }), 'g1'), '', 'a session tab without its role is dropped');
});

test('an old layout becomes one group of its tabs, without a chat tab added', () => {
  const l = Layout.layoutOf({ split: true, splitRatio: 0.3, tabs: [f('a'), f('a'), { kind: 'diff', key: 'd' }], activeTab: 'a', sideOpen: true });
  assert.deepEqual([l.groups.map((g) => g.id), keys(l, 'g1'), l.grid, l.focus, l.panelTab, l.panelOpen], [['g1'], 'a', { group: 'g1' }, 'g1', 'problems', false]);
  assert.deepEqual(Layout.layoutOf({ groups: [{ id: 'g1', tabs: [{ kind: 'chat', key: 'chat', pinned: true }] }] }).groups[0].tabs, [{ kind: 'chat', key: 'chat' }], 'saved pinned, from when it could not be closed');
});

test('a first layout has no chat tab: the window opens it only while a session runs; a saved chat is there once and stays closed when it was closed', () => {
  const first = Layout.layoutOf({});
  assert.deepEqual([first.groups.map((g) => [g.id, g.tabs, g.active]), first.grid], [[['g1', [], null]], { group: 'g1' }], 'no session yet: no tab at all');
  assert.equal(keys(withChat(), 'g1'), 'chat');
  const l = Layout.layoutOf({ groups: [{ id: 'g1', tabs: [f('a')] }, { id: 'g2', tabs: [{ kind: 'chat', key: 'chat' }, { kind: 'chat', key: 'chat2' }] }] });
  assert.deepEqual([keys(l, 'g1'), keys(l, 'g2')], ['a', 'chat']);
  assert.equal(keys(Layout.layoutOf({ groups: [{ id: 'g1', tabs: [f('a')] }] }), 'g1'), 'a');
  const none = Layout.layoutOf(JSON.parse(JSON.stringify(Layout.close(withChat(), 'g1', 'chat'))));
  assert.deepEqual([none.groups.map((g) => [g.id, g.tabs, g.active]), none.grid, none.focus], [[['g1', [], null]], { group: 'g1' }, 'g1'], 'every tab closed: one empty group');
  const again = Layout.open(none, { kind: 'chat', key: 'chat' });
  assert.deepEqual([keys(again, 'g1'), Layout.group(again, 'g1').active], ['chat', 'chat'], 'and the chat opens in it again');
});

const shape = (l) => [l.groups.map((g) => `${g.id}:${g.tabs.map((t) => t.key + (t.temporary ? '~' : '')).join()}>${g.active}`), l.focus];
const LINK = { from: 'link' }, SIDE = { from: 'side' }, CTRL = { from: 'link', ctrl: true };

test('a temporary tab is a mark on the tab: kept with the swap icon, made temporary again, pinned kept; never the chat or a terminal; a restart keeps it', () => {
  let l = Layout.place(withChat(), f('a'), SIDE);
  l = Layout.place(Layout.activate(l, 'g1', 'chat'), f('b'), SIDE);
  assert.deepEqual(shape(l), [['g1:chat,a~,b~>b'], 'g1'], 'two temporary tabs in one pane: the hidden one was not replaced');
  assert.deepEqual(shape(Layout.keepOpen(l, 'g1', 'b')), [['g1:chat,a~,b>b'], 'g1']);
  assert.deepEqual(shape(Layout.makeTemporary(Layout.keepOpen(l, 'g1', 'b'), 'g1', 'b')), [['g1:chat,a~,b~>b'], 'g1']);
  assert.deepEqual(shape(Layout.pin(l, 'g1', 'b', true)), [['g1:b,chat,a~>b'], 'g1'], 'pinning keeps it');
  assert.deepEqual(shape(Layout.layoutOf(JSON.parse(JSON.stringify(l)))), shape(l), 'a restart keeps it temporary');
  for (const [k, why] of [['chat', 'the chat'], ['shell:t', 'a terminal']]) assert.equal(Layout.canBeTemporary({ kind: k === 'chat' ? 'chat' : 'shell', key: k }), false, why);
  assert.equal(Layout.canBeTemporary({ ...f('x'), pinned: true }), false, 'a pinned tab');
  assert.equal(Layout.makeTemporary(l, 'g1', 'chat'), l);
});

test('link rules: a new pane right of the chat, its temporary tab replaced, a kept one makes pane 3 under pane 2, then with all kept a new temporary tab in the bottom-right pane', () => {
  let l = Layout.place(withChat(), f('a'), LINK);
  assert.deepEqual([shape(l), l.grid], [[['g1:chat>chat', 'g2:a~>a'], 'g2'], { dir: 'row', kids: [{ group: 'g1' }, { group: 'g2' }], sizes: [0.5, 0.5] }], 'one pane: a new pane on the right');
  l = Layout.place({ ...l, focus: 'g1' }, f('b'), LINK);
  assert.deepEqual(shape(l), [['g1:chat>chat', 'g2:b~>b'], 'g2'], 'pane 2 temporary: replaced');
  l = Layout.place({ ...Layout.keepOpen(l, 'g2', 'b'), focus: 'g1' }, f('c'), LINK);
  assert.deepEqual([shape(l), l.grid], [[['g1:chat>chat', 'g2:b>b', 'g3:c~>c'], 'g3'],
    { dir: 'row', kids: [{ group: 'g1' }, { dir: 'col', kids: [{ group: 'g2' }, { group: 'g3' }], sizes: [0.5, 0.5] }], sizes: [0.5, 0.5] }], 'pane 2 kept: pane 3 stacks under pane 2, pane 1 keeps full height');
  l = Layout.place({ ...l, focus: 'g1' }, f('d'), LINK);
  assert.deepEqual(shape(l), [['g1:chat>chat', 'g2:b>b', 'g3:d~>d'], 'g3'], 'from pane 1: pane 3 replaced');
  l = Layout.place({ ...l, focus: 'g2' }, f('e'), LINK);
  assert.deepEqual(shape(l), [['g1:chat>chat', 'g2:b>b', 'g3:e~>e'], 'g3'], 'from pane 2: pane 3 replaced');
  l = Layout.place({ ...Layout.keepOpen(l, 'g3', 'e'), focus: 'g1' }, f('f'), LINK);
  assert.deepEqual([shape(l), l.zoom], [[['g1:chat>chat', 'g2:b>b', 'g3:e,f~>f'], 'g3'], null], 'three panes all kept: a new temporary tab in the bottom-right pane, all on screen');
  assert.deepEqual(shape(Layout.place({ ...Layout.keepOpen(l, 'g3', 'f'), focus: 'g3' }, f('g'), LINK)), [['g1:chat>chat', 'g2:b,g~>g', 'g3:e,f>f'], 'g2'], 'clicked in the bottom-right pane: the pane above it');
  assert.deepEqual(shape(Layout.place(l, f('b'), LINK)), [['g1:chat>chat', 'g2:b>b', 'g3:e,f~>f'], 'g2'], 'a link to an open tab shows it, no second tab');
});

test('Ask in chat opens the chat as a link does: a chat hidden behind the page moves to the right, one in another pane is shown there, and the page stays on screen', () => {
  const chat = { kind: 'chat', key: 'chat' }, page = Layout.keepOpen(Layout.place(withChat(), f('a'), SIDE), 'g1', 'a');
  const moved = Layout.placeBeside(page, chat);
  assert.deepEqual([shape(moved), moved.grid], [[['g1:a>a', 'g2:chat>chat'], 'g2'], { dir: 'row', kids: [{ group: 'g1' }, { group: 'g2' }], sizes: [0.5, 0.5] }], 'moved to a new pane on the right');
  assert.deepEqual(shape(Layout.placeBeside({ ...moved, focus: 'g1' }, chat)), [['g1:a>a', 'g2:chat>chat'], 'g2'], 'already beside: shown there');
  assert.deepEqual(shape(Layout.placeBeside(Layout.close(page, 'g1', 'chat'), chat)), [['g1:a>a', 'g2:chat>chat'], 'g2'], 'not open: opened on the right');
  const beside = { ...Layout.place({ ...page, focus: 'g1' }, f('b'), LINK), focus: 'g1' };
  assert.deepEqual(shape(Layout.placeBeside(beside, chat)), [['g1:a>a', 'g2:chat>chat'], 'g2'], 'a temporary tab on the right is replaced');
  assert.deepEqual(shape(Layout.placeBeside(withChat(), chat)), [['g1:chat>chat'], 'g1'], 'asked from the chat: nothing moves');
});

test('link rules: the other pane\'s temporary tab is replaced, never the page the link is on, nor one hidden or not on screen', () => {
  const two = (g1, g2, focus = 'g1') => Layout.layoutOf({ groups: [{ id: 'g1', ...g1 }, { id: 'g2', ...g2 }], grid: { dir: 'row', kids: [{ group: 'g1' }, { group: 'g2' }], sizes: [0.5, 0.5] }, focus });
  const t = (k, temporary = false) => ({ ...f(k), temporary });
  const both = { tabs: [t('x', true)], active: 'x' }, other = { tabs: [t('y', true)], active: 'y' };
  assert.deepEqual(shape(Layout.place(two(both, other, 'g1'), f('n'), LINK)), [['g1:x~>x', 'g2:n~>n'], 'g2'], 'both temporary, from pane 1: pane 2 replaced');
  assert.deepEqual(shape(Layout.place(two(both, other, 'g2'), f('n'), LINK)), [['g1:n~>n', 'g2:y~>y'], 'g1'], 'both temporary, from pane 2: pane 1 replaced');
  const hidden = two({ tabs: [t('k')], active: 'k' }, { tabs: [t('h', true), t('m')], active: 'm' });
  assert.deepEqual(shape(Layout.place(hidden, f('n'), LINK)), [['g1:k>k', 'g2:h~,m>m', 'g3:n~>n'], 'g3'], 'rule 4: hidden behind a kept tab: left alone, a new pane instead');
  const zoomed = { ...two({ tabs: [t('k'), t('z')], active: 'z' }, other), zoom: 'g1', pair: { g1: 'k', g2: 'y' } };
  assert.deepEqual(shape(Layout.place(zoomed, f('n'), LINK)), [['g1:k,z>k', 'g2:y~>y', 'g3:n~>n'], 'g3'], 'the stack with a temporary tab is not on screen: it stays, a new pane instead');
});

test('rules 5 and 6: a side bar click opens in the pane you are in and replaces only its temporary tab on screen; Ctrl+click adds a kept tab in the background there; no split', () => {
  let l = Layout.place(withChat(), f('a'), SIDE);
  assert.deepEqual(shape(l), [['g1:chat,a~>a'], 'g1'], 'a temporary tab in the pane, no split');
  l = Layout.place(l, f('b'), SIDE);
  assert.deepEqual(shape(l), [['g1:chat,b~>b'], 'g1'], 'the temporary tab on screen is replaced');
  l = Layout.place(l, f('c'), CTRL);
  assert.deepEqual(shape(l), [['g1:chat,b~,c>b'], 'g1'], 'Ctrl+click: a kept tab in the background, nothing replaced');
  assert.equal(Layout.place(l, f('c'), CTRL), l, 'Ctrl+click on an open item: no change');
  const two = Layout.place(withChat(), f('a'), LINK);
  assert.deepEqual(shape(Layout.place(two, f('s'), SIDE)), [['g1:chat>chat', 'g2:s~>s'], 'g2'], 'the pane you are in, after a link');
  assert.deepEqual(shape(Layout.place({ ...two, focus: 'g1' }, f('s'), CTRL)), [['g1:chat,s>chat', 'g2:a~>a'], 'g1'], 'Ctrl+click: the pane you are in, even beside a temporary tab');
});

test('closing a pane closes all its tabs, pinned ones too, and gives its room back', () => {
  let l = Layout.place(withChat(), f('a'));
  l = Layout.pin(Layout.open(l, f('b'), { group: 'g2' }), 'g2', 'b', true);
  const closed = Layout.closeGroup(l, 'g2');
  assert.deepEqual([closed.groups.map((g) => keys(closed, g.id)), closed.grid, closed.focus], [['chat'], { group: 'g1' }, 'g1']);
  assert.equal(Layout.closeGroup(l, 'g9'), l, 'a pane that is not there: no change');
});

test('temporary tabs split or dragged into another pane stay temporary there; kept tabs stay kept', () => {
  let l = Layout.place(Layout.open(withChat(), f('a')), f('b'), SIDE);
  l = Layout.split(l, 'g1', 'b', 'right');
  assert.deepEqual(shape(l), [['g1:chat,a,b~>b', 'g2:b~>b'], 'g2'], 'a split copy stays temporary in both panes');
  l = Layout.move(Layout.place(l, f('c'), SIDE), 'a', 'g1', 'g2', Infinity, { quiet: true });
  assert.deepEqual(shape(l), [['g1:chat,b~>b', 'g2:c~,a>c'], 'g2'], 'a kept tab dragged over stays kept');
});

test('close: the chat as any tab; the shown tab passes to the one shown before it, else right then left; close others, to the right, saved, all skip pinned', () => {
  let l = withChat();
  for (const k of ['a', 'b', 'c', 'd']) l = Layout.open(l, f(k));
  assert.equal(keys(Layout.close(l, 'g1', 'chat'), 'g1'), 'a,b,c,d');
  assert.equal(Layout.group(Layout.close(Layout.activate(l, 'g1', 'b'), 'g1', 'b'), 'g1').active, 'd');
  assert.equal(Layout.group(Layout.close(l, 'g1', 'd'), 'g1').active, 'c');
  assert.equal(Layout.group(Layout.close(Layout.open(Layout.activate(l, 'g1', 'chat'), f('s')), 'g1', 's'), 'g1').active, 'chat', 'a tab opened from the chat and closed gives the chat back');
  assert.equal(Layout.group(Layout.close({ ...l, groups: l.groups.map((g) => ({ ...g, active: 'b', mru: [] })) }, 'g1', 'b'), 'g1').active, 'c', 'no record: the right neighbour');
  l = Layout.pin(l, 'g1', 'c', true);
  assert.equal(keys(l, 'g1'), 'c,chat,a,b,d');
  assert.equal(keys(Layout.closeMany(l, 'g1', 'others', 'a'), 'g1'), 'c,a');
  assert.equal(keys(Layout.closeMany(l, 'g1', 'right', 'a'), 'g1'), 'c,chat,a');
  assert.equal(keys(Layout.closeMany(l, 'g1', 'saved', 'a', (k) => k === 'b'), 'g1'), 'c,b');
  assert.equal(keys(Layout.closeMany(l, 'g1', 'all', 'a'), 'g1'), 'c');
  assert.equal(keys(Layout.pin(l, 'g1', 'c', false), 'g1'), 'c,chat,a,b,d');
  assert.equal(Layout.pin(l, 'g1', 'chat', true), l, 'the chat is never pinned');
});

test('split right copies a file and moves the chat; three groups at most; an emptied group goes', () => {
  let l = Layout.open(withChat(), f('a'));
  l = Layout.split(l, 'g1', 'a', 'right');
  assert.deepEqual([keys(l, 'g1'), keys(l, 'g2'), l.focus, l.grid.dir], ['chat,a', 'a', 'g2', 'row']);
  l = Layout.split(l, 'g1', 'chat', 'down');
  assert.deepEqual([keys(l, 'g1'), keys(l, 'g3'), Layout.order(l), l.grid.kids[0].dir], ['a', 'chat', ['g1', 'g3', 'g2'], 'col']);
  assert.equal(Layout.split(l, 'g2', 'a', 'right'), l, 'a fourth group is refused');
  l = Layout.close(l, 'g1', 'a');
  assert.deepEqual([l.groups.map((g) => g.id), Layout.order(l), l.grid.sizes.map((x) => Math.round(x * 100))], [['g2', 'g3'], ['g3', 'g2'], [50, 50]]);
  assert.equal(Layout.nth(l, 1), 'g3');
  assert.equal(Layout.nth(l, 3), null);
});

test('a tab dropped on another group\'s edge makes the new group beside that one; with three groups a group\'s last tab may still move', () => {
  let l = Layout.open(withChat(), f('a'));
  l = Layout.split(l, 'g1', 'a', 'right');
  l = Layout.split(l, 'g1', 'chat', 'down', { moveIt: true, beside: 'g2' });
  assert.deepEqual([Layout.order(l), keys(l, 'g1'), keys(l, 'g3'), l.focus], [['g1', 'g2', 'g3'], 'a', 'chat', 'g3']);
  assert.equal(Layout.split(l, 'g1', 'a', 'right', { beside: 'g2' }), l, 'a copy would be a fourth group');
  const moved = Layout.split(l, 'g1', 'a', 'left', { moveIt: true, beside: 'g3' });
  assert.deepEqual([moved.groups.length, Layout.order(moved).length, keys(moved, moved.focus)], [3, 3, 'a'], 'g1 emptied and went, so the count stays three');
  assert.equal(Layout.split(l, 'g3', 'chat', 'right'), l, 'a group\'s only tab does not move beside itself');
});

test('drag: a tab onto another group moves there; the chat moves out and its emptied group goes; pinned stay first', () => {
  let l = Layout.open(withChat(), f('a'));
  l = Layout.split(l, 'g1', 'a', 'right');
  l = Layout.move(l, 'chat', 'g1', 'g2', 5);
  assert.deepEqual([keys(l, 'g1'), keys(l, 'g2'), Layout.group(l, 'g2').active], ['a', 'a,chat', 'chat']);
  l = Layout.move(l, 'a', 'g1', 'g2', 0);
  assert.deepEqual([l.groups.map((g) => g.id), keys(l, 'g2'), l.grid], [['g2'], 'a,chat', { group: 'g2' }]);
  l = Layout.open(Layout.pin(l, 'g2', 'a', true), f('b'));
  l = Layout.move(l, 'b', 'g2', 'g2', 0);
  assert.equal(keys(l, 'g2'), 'a,b,chat');
});

test('ctrl+tab goes by how recently a tab was shown', () => {
  let l = withChat();
  for (const k of ['a', 'b']) l = Layout.open(l, f(k));
  l = Layout.activate(l, 'g1', 'chat');
  assert.equal(Layout.recent(l), 'b');
  assert.equal(Layout.recent(l, true), 'a');
});

test('sash sizes keep every group visible', () => {
  let l = Layout.open(withChat(), f('a'));
  l = Layout.split(l, 'g1', 'a', 'right');
  l = Layout.withSizes(l, [], [0.99, 0.01]);
  assert.ok(l.grid.sizes[1] > 0.1);
  assert.deepEqual(Layout.layoutOf(JSON.parse(JSON.stringify(l))).grid, l.grid, 'kept across a reload');
});

test('the panel: shut at first, its height kept inside its limits, its tab any id a part registered, maximised only when asked', () => {
  const l = Layout.layoutOf({ panelOpen: true, panelHeight: 9000, panelTab: 'term:builder' });
  assert.deepEqual([l.panelOpen, l.panelHeight, l.panelTab, Layout.layoutOf({ panelTab: 'no spaces' }).panelTab], [true, 4000, 'term:builder', 'problems']);
  assert.deepEqual([l.panelMax, Layout.layoutOf({ panelMax: true }).panelMax, Layout.layoutOf({ panelMax: 'yes' }).panelMax], [false, true, false]);
});

test('a line of the file before a change finds its place in the file after it', () => {
  const changes = [{ originalStartLineNumber: 5, originalEndLineNumber: 5, modifiedStartLineNumber: 5, modifiedEndLineNumber: 6 },
    { originalStartLineNumber: 9, originalEndLineNumber: 0, modifiedStartLineNumber: 11, modifiedEndLineNumber: 11 },
    { originalStartLineNumber: 20, originalEndLineNumber: 21, modifiedStartLineNumber: 21, modifiedEndLineNumber: 0 }];
  assert.deepEqual([3, 5, 7, 9, 10, 20, 21, 30].map((n) => Layout.toModified(n, changes)), [3, 6, 8, 10, 12, 21, 21, 30]);
});

test('discarding one change puts back only its lines: changed, added or taken out', () => {
  const before = 'a\nb\nc\nd\ne\n', after = 'a\nB\nB2\nc\nnew\ne\n';
  const c = (oS, oE, mS, mE) => ({ originalStartLineNumber: oS, originalEndLineNumber: oE, modifiedStartLineNumber: mS, modifiedEndLineNumber: mE });
  assert.equal(Layout.revertChange(before, after, c(2, 2, 2, 3)), 'a\nb\nc\nnew\ne\n', 'one line became two: back to one');
  assert.equal(Layout.revertChange(before, after, c(4, 4, 5, 5)), 'a\nB\nB2\nc\nd\ne\n', 'a line replaced: the old one back');
  assert.equal(Layout.revertChange('a\nb\n', 'a\nx\nb\n', c(1, 0, 2, 2)), 'a\nb\n', 'an added line goes');
  assert.equal(Layout.revertChange('a\nb\nc\n', 'a\nc\n', c(2, 2, 1, 0)), 'a\nb\nc\n', 'a removed line comes back where it was');
  assert.equal(Layout.revertChange('a\nb\n', 'b\n', c(1, 1, 0, 0)), 'a\nb\n', 'removed from the very top');
});

const Statusbar = require('../renderer/statusbar.js');
test('no progress line over the chat: "is working" under the messages is the sign of work', () => {
  assert.equal(Statusbar.lineState, undefined);
  assert.ok(!require('node:fs').readFileSync(require.resolve('../renderer/index.html'), 'utf8').includes('progress-line'));
});

test('a path with a line becomes a file link: one line, a range, never a web address or a bare host', () => {
  const ref = (t) => inline(t).filter((n) => Array.isArray(n) && n[1].class === 'fileref').map((n) => [n[1]['data-path'], n[1]['data-line'], n[1]['data-end'], n[2]]);
  assert.deepEqual(ref('see src/a.ts:234 and (app/names.js:12-15).'), [['src/a.ts', '234', undefined, 'src/a.ts:234'], ['app/names.js', '12', '15', 'app/names.js:12-15']]);
  assert.deepEqual(ref('a.ts:12-3'), [['a.ts', '12', undefined, 'a.ts:12-3']], 'a range that runs backwards is the first line');
  assert.deepEqual(ref('https://example.com:8080/a.js:12 localhost:3000 v1.2:3 x/y.ts:abc'), [], 'not a web address, a host or a version');
  assert.deepEqual(ref('file:app/a.ts:4 and file:src/Login.tsx#L42-L44'), [['app/a.ts', '4', undefined, 'file:app/a.ts:4'], ['src/Login.tsx', '42', '44', 'file:src/Login.tsx#L42-L44']],
    'the file: address the app gives sessions is a file link too, with :N or #LN');
  assert.deepEqual(ref('Each one in [.claude/settings.local.json](.claude/settings.local.json:16-20) and [the readme](docs/a.md).'), [['.claude/settings.local.json', '16', '20', '.claude/settings.local.json']],
    'a written link to path:line is a file link that keeps its words; one with no line stays a link');
});

test('comment:, note: and doc: become links to the thing they name', () => {
  const ref = (t) => inline(t).filter((n) => Array.isArray(n) && n[1].class === 'ref').map((n) => n[1]['data-ref']);
  assert.deepEqual(ref('comment:k12, note:n4 and doc:design-notes.'), ['comment:k12', 'note:n4', 'doc:design-notes']);
  assert.deepEqual(ref('doc:crews#L2, doc:crews#L12-L20 and doc:crews#Why'), ['doc:crews#L2', 'doc:crews#L12-L20', 'doc:crews'], 'a line or a range of a doc stays in its link');
  assert.deepEqual(ref('[the crews](doc:crews#L2)'), ['doc:crews#L2'], 'under its own words too');
  assert.deepEqual(ref('x/comment:k1 comment:12 doc:Upper doc:-a'), [], 'a word inside a path, a bad id or a bad slug is plain text');
});

test('decision: and activity: become links too, with their dashed ids', () => {
  const ref = (t) => inline(t).filter((n) => Array.isArray(n) && n[1].class === 'ref').map((n) => n[1]['data-ref']);
  assert.deepEqual(ref('See decision:d-3 and activity:a-12.'), ['decision:d-3', 'activity:a-12']);
  assert.deepEqual(ref('decision:3 activity:a- x/decision:d-1'), []);
});

test('web links open in the normal browser, and only http and https ones', () => {
  const main = require('node:fs').readFileSync(require.resolve('../main.js'), 'utf8');
  const web = new RegExp(main.match(/const WEB = \/(.+)\/i;/)[1], 'i');
  assert.deepEqual(['https://x.test/a', 'HTTP://x.test', 'file:///etc/passwd', 'javascript:alert(1)', 'sloth://app/x'].map((u) => web.test(u)), [true, true, false, false, false]);
  assert.match(main, /setWindowOpenHandler\(\(\{ url \}\) => \{ if \(WEB\.test\(url\)\) shell\.openExternal\(url\); return \{ action: 'deny' \}; \}\)/);
  assert.match(main, /if \(WEB\.test\(link\)\) return shell\.openExternal\(link\.split\(\/\\s\/\)\[0\]\)\.then\(\(\) => true, \(\) => false\);/);
});

test('the session browser opens only http and https: a file address is refused before any window opens', async () => {
  const browser = require('../browser.js');
  assert.deepEqual(['http://localhost:5173/', 'https://x.test', 'file:///home/u/.env', 'javascript:alert(1)', 'data:text/html,x', ''].map(browser.isWeb),
    [true, true, false, false, false, false]);
  const task = { name: 't', win: null, console: [], network: [] };
  await assert.rejects(browser.act(task, '/tmp', { action: 'open', target: 'file:///home/u/credentials/tokens.env' }), /only http and https/);
  assert.equal(task.win, null);
  const source = require('node:fs').readFileSync(require.resolve('../browser.js'), 'utf8');
  assert.match(source, /setWindowOpenHandler\(\(\{ url \}\) => \{ if \(isWeb\(url\)\) wc\.loadURL\(url\);/);
  assert.match(source, /wc\.on\('will-navigate', stay\);\n {2}wc\.on\('will-redirect', stay\);/);
});

test('an old saved Steps, Work or Team part opens Chats, which has the steps and the team', () => {
  const Layout = require('../renderer/layout.js');
  assert.deepEqual(['steps', 'work', 'team', undefined].map((activity) => Layout.layoutOf({ activity }).activity), ['chat', 'chat', 'chat', 'chat']);
  assert.ok(Layout.ACTIVITIES.includes('chat') && !Layout.ACTIVITIES.includes('team') && !Layout.ACTIVITIES.includes('steps') && !Layout.ACTIVITIES.includes('work'));
});

test('terminal colours on a light screen: a light one darkens to 4.5:1 on white, a dark one and a colour name stay', () => {
  assert.equal(onLight('#e6e6e6'), 'rgb(108,108,108)');
  assert.equal(onLight('rgb(255,175,95)'), 'rgb(149,101,54)');
  assert.equal(onLight('#3b3d42'), 'rgb(59,61,66)');
  assert.equal(onLight('var(--screen)'), 'var(--screen)');
});

test('a folder in the Files tree opens and closes at once, with no animation to wait for', () => {
  const { fold } = require('../renderer/tree.js');
  const el = { hidden: true };
  fold(el, true);
  assert.equal(el.hidden, false);
  fold(el, false);
  assert.equal(el.hidden, true);
});

const source =(file) => require('node:fs').readFileSync(require.resolve(file), 'utf8');
const allowed = () => new Set([...source('../main.js').match(/const COMMANDS = new Set\(\[([^\]]*)\]/)[1].matchAll(/'(\w+)'/g)].map((m) => m[1]));

test('every bridge action the page reaches by name is one main lets through', () => {
  const named = [...source('../preload.js').matchAll(/invoke\('bridge', '(\w+)'/g)].map((m) => m[1]);
  assert.ok(named.length > 0, 'preload names its bridge actions');
  assert.deepEqual(named.filter((n) => !allowed().has(n)), []);
});

test('every bridge action is one main lets through, or one main calls itself and the page cannot reach', () => {
  const keys = (file) => [...source(file).match(/^COMMANDS = \{([\s\S]*?)\}\n/m)[1].matchAll(/"(\w+)":/g)].map((m) => m[1]);
  const actions = [...keys('../bridge.py'), ...keys('../calls.py'), ...keys('../task_steps.py'), ...keys('../lists.py')];
  const mainOwn = new Set([...source('../main.js').matchAll(/bridge\.call\('(\w+)'/g)].map((m) => m[1]).filter((n) => !allowed().has(n)));
  assert.ok(actions.includes('publish_run'), 'publish_run is a bridge action');
  assert.deepEqual([...mainOwn].sort(), ['dropped_read', 'dropped_save', 'files_copy_in', 'folder_change', 'media_path', 'one_time_over', 'tasks', 'terminal_record']);
  assert.deepEqual(actions.filter((n) => !mainOwn.has(n) && !allowed().has(n)), []);
});

const watchFolder = async (t, ignore, before = () => {}) => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'sloth-watch-')));
  const write = (rel, text = 'x') => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
  before(write);
  const sent = [], { gather, subscribe } = require('../changes.js');
  const sub = await subscribe(root, gather(root, (paths) => sent.push(paths)), { ignore });
  t.after(() => sub.unsubscribe());
  if (process.platform === 'darwin') {
    // macOS may still report the writes made just before the watching began.
    await new Promise((r) => setTimeout(r, 1000));
    sent.length = 0;
  }
  return { root, sent, write, sub };
};
const waitFor = async (check, ms = 2000) => { for (let t = 0; t < ms && !check(); t += 25) await new Promise((r) => setTimeout(r, 25)); };

test('a change in the group folder reaches the window as one event naming the changed paths', async (t) => {
  const w = await watchFolder(t, [], (write) => write('permissions/.keep'));
  w.write('comments.jsonl');
  await waitFor(() => w.sent.length);
  assert.deepEqual(w.sent, [['comments.jsonl']]);
  w.sent.length = 0;
  for (let i = 0; i < 20; i++) w.write(`permissions/p${i}.json`, String(i));
  await waitFor(() => w.sent.length);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(w.sent.length, 1, 'a burst of writes is one event');
  assert.equal(w.sent[0].filter((p) => p.startsWith('permissions/p')).length, 20);
});

test('writes that never stop (a dev server log) still reach the window, within the wait', async () => {
  const sent = [], cb = require('../changes.js').gather('/g', (paths) => sent.push(paths), 75);
  cb(null, [{ path: '/g/stage.json' }]);
  for (const end = Date.now() + 400; Date.now() < end;) {
    await new Promise((r) => setTimeout(r, 20));
    cb(null, [{ path: '/g/server.log' }]);
  }
  cb.stop();
  assert.ok(sent.length >= 3, `sent ${sent.length} times in 400 ms of steady writes`);
  assert.ok(sent[0].includes('stage.json'));
});

test('the group watcher skips big folders (node_modules, dist, build, .venv, .git) as VS Code does', async (t) => {
  const BIG = ['node_modules/pkg1', 'dist', 'build', '.venv', '.git'];
  const w = await watchFolder(t, require('../changes.js').GROUP_IGNORE, (write) => {
    for (let i = 0; i < 2000; i++) write(`repo/node_modules/pkg${i % 50}/f${i}.js`);
    for (const d of BIG) write(`repo/${d}/a.txt`);
  });
  for (const d of BIG) w.write(`repo/${d}/a.txt`, 'changed');
  w.write('progress.jsonl');
  await waitFor(() => w.sent.length);
  await new Promise((r) => setTimeout(r, 200));
  assert.deepEqual(w.sent, [['progress.jsonl']]);
});

test('when thousands of files change at once, a file edited among them is still named, and big folders stay out', async (t) => {
  const w = await watchFolder(t, require('../changes.js').GROUP_IGNORE, (write) => { write('open.txt'); write('node_modules/pkg/a.js'); });
  for (let i = 0; i < 3000; i++) w.write(`made/a-file-with-a-long-name-${i}.txt`);
  w.write('open.txt', 'edited');
  await waitFor(() => w.sent.flat().includes('open.txt'), 8000);
  assert.ok(w.sent.flat().includes('open.txt'));
  assert.deepEqual(w.sent.flat().filter((p) => p.startsWith('node_modules')), []);
});

test('folders are watched one at a time, so a slow one never holds up reading, saving or removing files', { skip: process.platform === 'win32' && 'on Windows Node watches the folder' }, async () => {
  const Parcel = require('@parcel/watcher'), Changes = require('../changes.js'), real = Parcel.subscribe;
  let atOnce = 0, most = 0, ended = 0;
  const slow = async () => { most = Math.max(most, ++atOnce); await new Promise((r) => setTimeout(r, 20)); atOnce--; };
  Parcel.subscribe = async (folder) => {
    await slow();
    if (folder === '/refused') throw new Error('refused');
    return { unsubscribe: async () => { await slow(); ended++; } };
  };
  try {
    const subs = await Promise.allSettled(['/a', '/refused', '/b', '/c'].map((folder) => Changes.subscribe(folder, () => {}, {})));
    assert.deepEqual(subs.map((s) => s.status), ['fulfilled', 'rejected', 'fulfilled', 'fulfilled'], 'one refused folder does not stop the next');
    await Promise.all(subs.map((s) => Changes.unsubscribe(s.value)));
    assert.deepEqual([most, ended], [1, 3]);
  } finally { Parcel.subscribe = real; }
});

test('the code folder\'s watcher leaves out busy folders, logs, credentials and .env files, and nothing else', () => {
  const [pattern] = require('../changes.js').TREE_IGNORE;
  const out = ['node_modules', 'a/node_modules/x.js', '.git/HEAD', 'a\\dist\\b.js', 'logs/a.txt', 'a/server.log', 'credentials/t', '.env', 'a/.env.local', 'env.sh'];
  const kept = ['src/app.js', 'builder/a.js', 'my-dist/a.js', 'a/environment.js', 'catalogs/a.txt', 'a.logs', 'x.git/a', 'a/env.d/b.txt'];
  assert.deepEqual([out.filter((p) => !pattern.test(p)), kept.filter((p) => pattern.test(p))], [[], []]);
});

test('deleting a watched folder is reported as its own delete, and ending that watch twice is safe', async (t) => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'sloth-gone-'))), seen = [];
  const sub = await require('../changes.js').subscribe(root, (err, events) => seen.push(...(events || [])));
  t.after(() => sub.unsubscribe());
  fs.rmSync(root, { recursive: true });
  await waitFor(() => seen.some((e) => e.path === root));
  assert.deepEqual(seen.filter((e) => e.path === root), [{ type: 'delete', path: root }]);
  await sub.unsubscribe();
  await sub.unsubscribe();
});

test('a change reported under the real address of a linked folder keeps its short name', async (t) => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  const top = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'sloth-link-')));
  t.after(() => fs.rmSync(top, { recursive: true, force: true }));
  const real = path.join(top, 'real'), link = path.join(top, 'link'), sent = [];
  fs.mkdirSync(real);
  fs.symlinkSync(real, link, 'junction');
  require('../changes.js').gather(link, (paths) => sent.push(paths), 1)(null, [{ path: path.join(real, 'comments.jsonl') }]);
  await waitFor(() => sent.length);
  assert.deepEqual(sent, [['comments.jsonl']]);
});

test('reading the task database is no change: its temporary files are skipped, a write to the database still counts', async (t) => {
  const w = await watchFolder(t, require('../changes.js').GROUP_IGNORE, (write) => write('ai_sloth.db'));
  for (const f of ['ai_sloth.db-wal', 'ai_sloth.db-shm', 'ai_sloth.db-journal']) w.write(f);
  await new Promise((r) => setTimeout(r, 300));
  assert.deepEqual(w.sent, [], 'a read makes and removes these on every open: counting them refreshed the window about once a second, forever');
  w.write('ai_sloth.db', 'written');
  await waitFor(() => w.sent.length);
  assert.deepEqual(w.sent, [['ai_sloth.db']]);
});

const Refresh = require('../renderer/refresh.js');
const routed = (shown = true) => {
  const ran = [], view = { shown };
  return { ran, view, r: Refresh.router({ run: (n) => ran.push(n), shown: () => view.shown, wait: 30 }) };
};

test('a changed path picks its refresh: comments, docs and notes, questions; anything else the group', () => {
  assert.deepEqual([...Refresh.routesOf(['comments.jsonl'])], ['comments']);
  assert.deepEqual([...Refresh.routesOf(['docs/plan.md', 'notes.jsonl'])], ['taskdocs']);
  assert.deepEqual([...Refresh.routesOf(['permissions/a.json', 'inbox.jsonl', 'permissions'])], ['asking']);
  assert.deepEqual([...Refresh.routesOf(['steps.jsonl', 'steps-read.json'])], ['steps'], 'a step of a session reads only the chat again');
  assert.deepEqual([...Refresh.routesOf(['progress.jsonl', 'group.json'])], ['group']);
  assert.deepEqual([...Refresh.routesOf(['ai_sloth.db', 'ai_sloth.db-wal'])], ['db'], 'the task database holds notes, docs and steps');
});

test('a session flipping working or idle refreshes the team at once while shown; a hidden window keeps it for coming back', () => {
  const { ran, view, r } = routed(false);
  r.mark('working');
  assert.deepEqual([ran, r.due()], [[], ['working']]);
  view.shown = true;
  r.cameBack();
  r.mark('working');
  assert.deepEqual([ran, r.due()], [['working', 'working'], []]);
});

test('steady changes do not put a refresh off for good', async () => {
  const { ran, r } = routed();
  for (let i = 0; i < 8; i++) { r.mark('tasks'); await new Promise((done) => setTimeout(done, 10)); }
  assert.ok(ran.includes('tasks'), 'it ran while the changes kept coming');
});

test('a window reacts at once to its own sessions; another task\'s only updates the task list', () => {
  assert.equal(Refresh.forTerminal({ name: 'sloth-a-chat1', status: 'idle' }, 'sloth-a'), 'stopped');
  assert.equal(Refresh.forTerminal({ name: 'sloth-a-chat1', status: 'working' }, 'sloth-a'), 'working');
  assert.equal(Refresh.forTerminal({ name: 'sloth-a-terminal-1', status: null }, 'sloth-a'), 'terminals');
  assert.equal(Refresh.forTerminal({ name: 'sloth-b-chat1', status: 'working' }, 'sloth-a'), 'tasks');
});

const pacedAt = () => {
  const at = { now: 1e12, shown: true, ran: 0 };
  at.pace = Refresh.paced({ run: () => { at.ran++; }, shown: () => at.shown, gather: 1, now: () => at.now });
  at.change = async () => { at.pace.changed(); await new Promise((done) => setTimeout(done, 15)); };
  return at;
};

test('coming back to a window during its refresh does not stop the refreshes after it', async () => {
  const at = pacedAt();
  await at.change();
  at.pace.cameBack();
  at.now += 200;
  at.pace.finished();
  at.now += 1001;
  await at.change();
  assert.equal(at.ran, 2);
});

test('steady file changes do not put off a refresh; changes during one run once after it', async () => {
  const at = pacedAt();
  for (let i = 0; i < 5; i++) at.pace.changed();
  await at.change();
  await at.change();
  assert.equal(at.ran, 1, 'one at a time');
  assert.equal(at.pace.waiting(), true);
  at.pace.finished();
  at.pace.cameBack();
  assert.equal(at.ran, 2, 'the wait ends when you come back');
  at.pace.finished();
  assert.equal(at.pace.waiting(), false);
});

test('a hidden window does not refresh until it is shown', async () => {
  const at = pacedAt();
  at.shown = false;
  await at.change();
  assert.equal(at.ran, 0);
  at.shown = true;
  at.pace.cameBack();
  assert.equal(at.ran, 1);
});

test('a visible window refreshes one second after the last refresh, however long that took, with or without focus', async () => {
  const at = pacedAt();
  await at.change();
  at.now += 4000;
  at.pace.finished();
  at.now += 1001;
  await at.change();
  assert.equal(at.ran, 2);
});

test('a new ask card runs the cards refresh at once, with no pause, even in a hidden window', () => {
  const { ran, r } = routed(false);
  r.changed(['ask-cards/a3.json', 'ask-cards/.lock']);
  assert.deepEqual(ran, ['cards']);
  assert.deepEqual(r.due(), []);
});

test('a comments change runs the comments refresh once after the pause, and nothing else', async () => {
  const { ran, r } = routed();
  r.changed(['comments.jsonl']);
  r.changed(['comments.jsonl']);
  assert.deepEqual(ran, [], 'nothing runs before the pause');
  await new Promise((done) => setTimeout(done, 80));
  assert.deepEqual(ran, ['comments']);
});

test('a session that stops working is read at once in a hidden window: it may wait for an answer', () => {
  const { ran, r } = routed(false);
  r.mark(Refresh.forTerminal({ name: 't1-build', status: 'idle' }, 't1'));
  assert.deepEqual([ran, r.due()], [['stopped'], []]);
});

test('a hidden window runs nothing but questions; on coming back each due refresh runs once', async () => {
  const { ran, view, r } = routed(false);
  r.changed(['comments.jsonl', 'docs/a.md']);
  r.changed(['progress.jsonl', 'comments.jsonl']);
  r.changed(['permissions/p.json']);
  await new Promise((done) => setTimeout(done, 80));
  assert.deepEqual(ran, ['asking'], 'a question breaks through while hidden');
  assert.deepEqual(r.due().sort(), ['comments', 'group', 'taskdocs']);
  view.shown = true;
  r.cameBack();
  r.cameBack();
  assert.deepEqual(ran.slice(1).sort(), ['comments', 'group', 'taskdocs']);
});

test('the window refreshes from events: no repeating timer but the diagram player the user starts', () => {
  const fs = require('node:fs'), path = require('node:path'), dir = path.join(__dirname, '../renderer');
  const own = fs.readdirSync(dir).filter((f) => f.endsWith('.js') && !/^(xterm|whiteboard)/.test(f));
  const timed = own.filter((f) => /setInterval|pollEvery/.test(fs.readFileSync(path.join(dir, f), 'utf8')));
  assert.deepEqual(timed, ['figure.js'], 'only the user-started diagram player uses a repeating timer');
});

const hostAddress = (name) => {
  const fs = require('node:fs'), path = require('node:path');
  // A socket's path is 104 bytes at most on macOS, whose own temporary folder is already half of that.
  return process.platform === 'win32' ? `\\\\.\\pipe\\slp-${name}-${process.pid}` : path.join(fs.mkdtempSync('/tmp/slp-'), 'pty.sock');
};

test('the pty host tells a watcher when a terminal starts and when it ends', async () => {
  const net = require('node:net'), where = hostAddress('watched');
  const server = require('../ptyhost.js').serve(where);
  await new Promise((done) => server.once('listening', done));
  const said = [], watcher = net.createConnection(where);
  watcher.setEncoding('utf8').on('data', (d) => said.push(...d.trim().split('\n').map((l) => JSON.parse(l))));
  watcher.write(`${JSON.stringify({ cmd: 'watch' })}\n`);
  await waitFor(() => said.length);
  const runner = net.createConnection(where);
  runner.write(`${JSON.stringify({ cmd: 'run', name: 'w-test', argv: [process.execPath, '-e', '0'] })}\n`);
  await waitFor(() => said.filter((m) => m.changed).length >= 2, 5000);
  assert.deepEqual(said.map((m) => m.changed || m.ok), [true, 'w-test', 'w-test']);
  watcher.destroy();
  runner.destroy();
  server.close();
});

test('watching terminals with no pty host running reports the error instead of crashing', async () => {
  const where = hostAddress('missing'), crashes = [], said = [];
  const crash = (e) => crashes.push(e.message);
  process.on('uncaughtException', crash);
  require('../ptyhost.js').watchHost(where, () => {}, (e) => said.push(e.code));
  await waitFor(() => said.length);
  process.off('uncaughtException', crash);
  assert.deepEqual({ said, crashes }, { said: ['ENOENT'], crashes: [] });
});

const systems = require('../systems.js');
test('an app installed under another name keeps its own settings and tasks; ai_sloth itself, a name that cannot be used and a folder already chosen stay as they are', () => {
  const path = require('node:path');
  const own = systems.ownFolders('ai_sloth_split', '/data', { SHARED_SPACE_ROOT: '/mine' });
  assert.deepEqual(own, { AI_SLOTH_APP_NAME: 'ai_sloth_split', CLAUDE_GROUP_CONFIG: path.join('/data', 'ai_sloth_split', 'settings', 'config.json') });
  assert.equal(systems.ownFolders('ai_sloth_split', '/data', {}).SHARED_SPACE_ROOT, path.join('/data', 'ai_sloth_split', 'tasks'));
  assert.deepEqual(['ai_sloth', 'ai_sloth_alpha'].map(systems.appTitle), ['ai_sloth', 'ai_sloth alpha'], 'the name its window shows');
  assert.deepEqual([systems.ownFolders('ai_sloth', '/data', {}), systems.ownFolders('My App', '/data', {})], [{}, {}]);
});
const windowsWith = (files, env = {}) => ({ platform: 'win32', env: { Path: 'C:\\Windows;C:\\Git\\cmd;C:\\npm', PATHEXT: '.COM;.EXE;.BAT;.CMD', ...env }, isFile: (f) => files.includes(f) });

test('the terminal and app commands start Python itself; a program the tests or the user chose is kept, the launchers are not', () => {
  const path = require('node:path'), cli = ['py', '-X', 'utf8', path.join('app', 'cli.py')], hc = ['py', '-I', '-X', 'utf8', path.join('skill', 'scripts', 'ptyctl.py')];
  assert.deepEqual(['', '/x/skill/scripts/hc', 'C:\\x\\scripts\\hc', '/t/fake_hc.py'].map((v) => systems.terminalCommand('py', 'skill', v)), [hc, hc, hc, ['py', '-X', 'utf8', '/t/fake_hc.py']]);
  assert.deepEqual(['', '/x/desktop/ai_sloth', '/t/fake-cli'].map((v) => systems.appCommand('py', 'app', v)), [cli, cli, ['/t/fake-cli']]);
});

test('a terminal on Windows does not inherit PowerShell module folders; elsewhere they stay', () => {
  const env = { PSMODULEPATH: 'C:\\PowerShell\\7\\Modules', ELECTRON_RUN_AS_NODE: '1', HOME: '/h', TERM: 'dumb' };
  const shown = { HOME: '/h', TERM: 'xterm-256color', COLORTERM: 'truecolor' };
  assert.deepEqual(systems.terminalEnvironment(env, 'win32'), shown);
  assert.deepEqual(systems.terminalEnvironment(env, 'linux'), { PSMODULEPATH: env.PSMODULEPATH, ...shown });
});

test('gpg gets its folder the Unix way only from the gpg of Git for Windows', () => {
  const home = 'C:\\Users\\me\\gnupg', gits = 'C:\\Git\\cmd\\gpg.exe';
  assert.equal(systems.gpgHome(home, windowsWith([gits, 'C:\\Git\\cmd\\msys-2.0.dll'])), '/c/Users/me/gnupg');
  assert.deepEqual([[gits], []].map((files) => systems.gpgHome(home, windowsWith(files))), [home, home]);
  assert.deepEqual([systems.gpgHome('/h/.gnupg', { platform: 'linux' }), systems.gpgHome(undefined, windowsWith([]))], ['/h/.gnupg', undefined]);
});

test('a new terminal opens the user\'s shell, PowerShell on Windows', () => {
  assert.deepEqual([[{ SHELL: '/bin/zsh' }, 'darwin'], [{}, 'linux'], [{ SHELL: '/usr/bin/bash' }, 'win32']].map((a) => systems.defaultShell(...a)), ['/bin/zsh', 'bash', 'powershell.exe']);
});

test('a path is inside a folder whatever the slash or the drive\'s case; a neighbour, the folder itself or another drive is not', () => {
  const windows = ['C:/w/app/a.txt', 'c:\\W\\APP\\b', 'C:\\w\\app2\\a', 'C:\\w\\app', 'D:\\w\\app\\a', 'C:\\w\\app\\..\\x'].map((f) => systems.inside('C:\\w\\app', f, 'win32'));
  assert.deepEqual(windows, [true, true, false, false, false, false]);
  assert.deepEqual(['/w/app/a', '/w/app/..a', '/w/app2/a', '/w/app', '/w/app/../x'].map((f) => systems.inside('/w/app', f, 'linux')), [true, true, false, false, false]);
  assert.deepEqual([systems.slashes('C:\\w\\a', 'win32'), systems.slashes('/w/a\\b', 'linux'), systems.slashes(undefined, 'win32')], ['C:/w/a', '/w/a\\b', undefined]);
});

test('on Windows a program is found on Path with its ending, and a .cmd one goes through cmd.exe', () => {
  const from = windowsWith(['C:\\npm\\claude.cmd', 'C:\\Windows\\powershell.exe']);
  assert.deepEqual(systems.programToStart(['claude', '--x', 'a "b" c'], from), ['cmd.exe', '/d /s /c ""C:\\npm\\claude.cmd" "--x" "a ""b"" c""']);
  assert.deepEqual(systems.programToStart(['powershell.exe', '-NoLogo'], from), ['C:\\Windows\\powershell.exe', ['-NoLogo']]);
  assert.deepEqual(systems.programToStart(['C:\\py\\python.exe', 'a'], from), ['C:\\py\\python.exe', ['a']]);
  assert.deepEqual(systems.programToStart(['claude', 'a'], { platform: 'darwin' }), ['claude', ['a']]);
});

test('bash is Git for Windows\' own on Windows, found beside git, and never the one of WSL', () => {
  const git = ['C:\\Git\\cmd\\git.exe', 'C:\\Git\\bin\\bash.exe', 'C:\\Windows\\bash.exe'];
  assert.equal(systems.bashProgram(windowsWith(git)), 'C:\\Git\\bin\\bash.exe');
  assert.equal(systems.bashProgram(windowsWith(git, { CLAUDE_CODE_GIT_BASH_PATH: 'D:\\bash.exe' })), 'D:\\bash.exe');
  assert.equal(systems.bashProgram(windowsWith(['C:\\Windows\\bash.exe'])), null);
  assert.equal(systems.bashProgram({ platform: 'darwin' }), 'bash');
});

test('the login shell prints every variable, line breaks too, with what macOS and Linux each have', { skip: process.platform === 'win32' && 'Windows has no login shell' }, () => {
  const python = systems.pythonOf(require('node:path').join(__dirname, '../..')), { execFileSync } = require('node:child_process');
  // The Linux way is not tried on macOS: older versions have an env without -0.
  for (const platform of process.platform === 'darwin' ? ['darwin'] : ['darwin', 'linux']) {
    const out = execFileSync('/bin/sh', ['-c', systems.printEnvironment(python, platform)], { env: { PATH: '/usr/bin:/bin', TWO: 'a\nb=c' }, encoding: 'utf8', timeout: 60_000 });
    assert.ok(out.split('\0').includes('TWO=a\nb=c'), platform);
  }
});

test('Restart accepts the same model names as the engine', () => {
  const engine = source('../../skill/scripts/claude_models.py'), families = engine.match(/FAMILIES = \((.*)\)/)[1].replace(/[" ]/g, '').split(',');
  const full = engine.match(/FULL_NAME = re\.compile\(r"(.*)"\)/)[1];
  assert.ok(source('../main.js').includes(`/^(${families.join('|')}|${full})$/`));
});

test('a watched folder removed and made again at once ends its watch, with no flood of events', async () => {
  const fs = require('node:fs'), path = require('node:path'), Changes = require('../changes');
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'sloth-watch-'));
  let heard = 0;
  const sub = await Changes.subscribe(dir, (_, events) => { heard += events?.length || 0; }, {});
  try {
    fs.rmSync(dir, { recursive: true });
    fs.mkdirSync(dir);
    await new Promise((r) => setTimeout(r, 500));
    assert.ok(heard < 20, `${heard} events`);
  } finally { await Changes.unsubscribe(sub); fs.rmSync(dir, { recursive: true, force: true }); }
});
