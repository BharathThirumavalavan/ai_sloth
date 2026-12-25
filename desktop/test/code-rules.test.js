'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const RENDERER = path.join(__dirname, '../renderer');
const BASELINE = path.join(__dirname, 'code-rules.baseline.json');
const VENDORED = /^(xterm|tailwind\.css)/;
const THEME_FILES = new Set(['components/theme.css', 'tw.src.css']);

const COMMENT = /^\s*(\/\/|\/\*|\*\s|\*\/|<!--)|\s\/\/\s|\/\*.*\*\//;
const HAND_MADE = /createElement\(\s*['"](button|input|select|textarea|dialog)['"]|\bh\(\s*['"](button|input|select|textarea|dialog)['"]|<(button|input|select|textarea|dialog)\b/;
const CSS_COLOUR = /#[0-9a-fA-F]{3}\b|#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{8}\b|\brgba?\(|\bhsla?\(/;
const SCRIPT_COLOUR = /['"`]#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?['"`]|\brgba?\(/;
const NAMED_FUNCTION = /function\s+(\w+)\s*\(|(?:const|let)\s+(\w+)\s*=\s*(?:async\s*)?(?:\([^)]*\)|\w+)\s*=>/g;

const SEARCH_LOOK = /icon:\s*['"]search['"]|placeholder:\s*['"`](Search|Find)/;

const ONE_LINE_WHY = /^\s*\/\/(?!.*\s\/\/\s)/;

const countLines = (text, rx) => text.split('\n').filter((line) => rx.test(line)).length;
const countComments = (text) => {
  const lines = text.split('\n'), comment = (i) => i >= 0 && i < lines.length && COMMENT.test(lines[i]);
  return lines.filter((line, i) => comment(i) && !(ONE_LINE_WHY.test(line) && !comment(i - 1) && !comment(i + 1))).length;
};
const countEach = (text, rx) => (text.match(new RegExp(rx.source, 'g')) || []).length;
const searchesAsTextField = (text) => text.split('\n').filter((line) => line.includes('textField(') && SEARCH_LOOK.test(line.slice(line.indexOf('textField(')))).length;

function bodyAfter(text, from) {
  const open = text.indexOf('{', from);
  const lineEnd = text.indexOf('\n', from);
  if (open === -1 || (lineEnd !== -1 && open > lineEnd && !/=>\s*$/.test(text.slice(from, lineEnd)))) {
    return text.slice(from, lineEnd === -1 ? text.length : lineEnd);
  }
  let depth = 0;
  for (let i = open; i < text.length; i += 1) {
    if (text[i] === '{') depth += 1;
    if (text[i] === '}') depth -= 1;
    if (depth === 0) return text.slice(open, i + 1);
  }
  return text.slice(open);
}

function functionsCallingThemselves(text) {
  return [...text.matchAll(NAMED_FUNCTION)].filter((m) => {
    const name = m[1] || m[2];
    const body = bodyAfter(text, m.index + m[0].length);
    return new RegExp(`(?<![.\\w])${name}\\s*\\(|setTimeout\\(\\s*${name}\\b`).test(body);
  }).length;
}

function countsFor(file, text) {
  const css = file.endsWith('.css');
  const inComponents = file.startsWith('components/');
  return {
    comments: countComments(text),
    'set-interval': countLines(text, /\bsetInterval\s*\(/),
    'calls-itself': css ? 0 : functionsCallingThemselves(text),
    'hand-made-control': inComponents || css ? 0 : countEach(text, HAND_MADE),
    'colour-outside-theme': THEME_FILES.has(file) ? 0 : countLines(text, css ? CSS_COLOUR : SCRIPT_COLOUR),
    'font-outside-theme': THEME_FILES.has(file) ? 0 : countLines(text, /font-family\s*:/),
  };
}

function windowFiles() {
  const top = fs.readdirSync(RENDERER);
  const components = fs.readdirSync(path.join(RENDERER, 'components')).map((f) => `components/${f}`);
  const inspector = ['card.js', 'page.js', 'tour/panel.js'].map((f) => `../inspector/${f}`);
  return [...top, ...components, ...inspector].filter((f) => /\.(js|css|html)$/.test(f) && !VENDORED.test(path.basename(f)));
}

function currentCounts() {
  const out = {};
  for (const file of windowFiles()) {
    const found = Object.entries(countsFor(file, fs.readFileSync(path.join(RENDERER, file), 'utf8'))).filter(([, n]) => n > 0);
    if (found.length) out[file] = Object.fromEntries(found);
  }
  return out;
}

function changes(now, before) {
  const files = new Set([...Object.keys(now), ...Object.keys(before)]);
  const pairs = [...files].flatMap((file) => {
    const rules = new Set([...Object.keys(now[file] || {}), ...Object.keys(before[file] || {})]);
    return [...rules].map((rule) => [file, rule, before[file]?.[rule] || 0, now[file]?.[rule] || 0]);
  });
  return {
    grown: pairs.filter(([, , was, is]) => is > was).map(([file, rule, was, is]) => `${file}: ${rule} ${was} -> ${is}`),
    shrunk: pairs.filter(([, , was, is]) => is < was).map(([file, rule, was, is]) => `${file}: ${rule} ${was} -> ${is}`),
  };
}

if (process.argv.includes('--baseline')) {
  fs.writeFileSync(BASELINE, `${JSON.stringify(currentCounts(), null, 2)}\n`);
} else {
  test('each check finds what it should and passes clean code', () => {
    assert.deepEqual(countsFor('a.js', 'const a = 1;\nconst b = 2;'), { comments: 0, 'set-interval': 0, 'calls-itself': 0, 'hand-made-control': 0, 'colour-outside-theme': 0, 'font-outside-theme': 0 });
    assert.equal(countsFor('a.js', '// note\nconst a = 1; // why').comments, 2);
    assert.equal(countsFor('a.js', 'const a = 1;\n// why: the server needs 30 s to restart\nconst b = 2;').comments, 0);
    assert.equal(countsFor('a.js', '// one\n// two\nconst a = 1;').comments, 2);
    assert.equal(countsFor('a.js', 'fetch("http://x");').comments, 0);
    assert.equal(countsFor('a.js', 'setInterval(f, 1000);')['set-interval'], 1);
    assert.equal(countsFor('a.js', 'function walk(n) {\n  n.kids.forEach((k) => walk(k));\n}')['calls-itself'], 1);
    assert.equal(countsFor('a.js', 'const tick = () => {\n  setTimeout(tick, 500);\n};')['calls-itself'], 1);
    assert.equal(countsFor('a.js', 'function save() {\n  store();\n}\nsave();')['calls-itself'], 0);
    assert.equal(countsFor('a.js', 'function save(x) {\n  return window.api.save(x);\n}')['calls-itself'], 0);
    assert.equal(countsFor('a.js', "h('button', {})")['hand-made-control'], 1);
    assert.equal(countsFor('components/buttons.js', "h('button', {})")['hand-made-control'], 0);
    assert.equal(countsFor('a.html', '<button id="a"></button><button id="b"></button>\n<input type="file">')['hand-made-control'], 3, 'each control counts, not each line');
    assert.deepEqual(["M3.textField({ placeholder: 'Search tasks' })", "M3.textField({ label: 'x', icon: 'search' })", 'M3.textField({ placeholder: `Find in ${f}` })',
      "M3.textField({ label: 'Name', icon: 'link' })", "M3.searchField({ placeholder: 'Search' })"].map(searchesAsTextField), [1, 1, 1, 0, 0]);
    assert.equal(countsFor('a.css', '.x { color: #167d8d; }')['colour-outside-theme'], 1);
    assert.equal(countsFor('components/theme.css', '--c: #167d8d;')['colour-outside-theme'], 0);
    assert.equal(countsFor('a.js', "$('#add')")['colour-outside-theme'], 0);
    assert.equal(countsFor('a.css', '.x { font-family: Arial; }')['font-outside-theme'], 1);
  });

  test('every search box is M3.searchField: no M3.textField with a search icon or a placeholder starting Search or Find', () => {
    const found = windowFiles().filter((f) => f.endsWith('.js')).filter((f) => searchesAsTextField(fs.readFileSync(path.join(RENDERER, f), 'utf8')) > 0);
    assert.deepEqual(found, []);
  });

  test('every side bar section says what it shows when it holds nothing', () => {
    const bare = [];
    for (const file of ['index.html', ...fs.readdirSync(RENDERER).filter((f) => f.endsWith('.js'))]) {
      const text = fs.readFileSync(path.join(RENDERER, file), 'utf8');
      const made = [...text.matchAll(/<div class="fold-inner[^>]*>|h\('div', \{ class: 'fold-inner[^}]*\}/g)].map((m) => m[0]);
      bare.push(...made.filter((m) => !/data-empty['"]?[:=] ?['"][^'"]+['"]/.test(m)).map((m) => `${file}: ${m}`));
    }
    assert.deepEqual(bare, [], 'add data-empty with the words to show, such as "No changes."');
  });

  test('no two window scripts declare the same top-level name: the later script would replace the earlier one', () => {
    const owners = new Map();
    for (const file of windowFiles().filter((f) => f.endsWith('.js'))) {
      for (const m of fs.readFileSync(path.join(RENDERER, file), 'utf8').matchAll(/^(?:async )?(?:function|const|let|class) (\w+)/gm)) owners.set(m[1], [...(owners.get(m[1]) || []), file]);
    }
    assert.deepEqual([...owners].filter(([, files]) => files.length > 1).map(([name, files]) => `${name}: ${files.join(', ')}`), []);
  });

  test('no window file breaks a code rule more than it did when the rule was added', () => {
    const before = fs.existsSync(BASELINE) ? JSON.parse(fs.readFileSync(BASELINE, 'utf8')) : {};
    const { grown, shrunk } = changes(currentCounts(), before);
    assert.deepEqual(grown, []);
    assert.deepEqual(shrunk, [], 'Fewer breaks than the baseline: run `node test/code-rules.test.js --baseline` to lock them in');
  });
}
