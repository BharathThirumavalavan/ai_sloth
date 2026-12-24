'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { getMainFileMatchers, getNodeModuleFileMatcher } = require('app-builder-lib/out/fileMatcher');

const ROOT = path.join(__dirname, '..'), { build, dependencies } = require('../package.json');
const asPackagerReadsIt = (files) => [{ filter: files }];
const config = { files: asPackagerReadsIt(build.files) }, windows = { files: asPackagerReadsIt(build.win.files) };
const info = { config, isPrepackedAppAsar: false, projectDir: ROOT, buildResourcesDir: 'build', debugLogger: { isEnabled: false } };
const same = (text) => text, FILE = { isDirectory: () => false };
const isShipped = getNodeModuleFileMatcher(ROOT, ROOT, same, windows, info).createFilter();
const ownLists = getMainFileMatchers(ROOT, ROOT, same, windows, { info }, path.join(ROOT, 'dist'), false), ownFiles = ownLists.map((list) => list.createFilter());
const library = (file) => isShipped(path.join(ROOT, 'node_modules', file), FILE);
const own = (file) => ownFiles.some((takes) => takes(path.join(ROOT, file), FILE));
const READY_MADE = { mermaid: 'dist/mermaid.min.js', motion: 'dist/motion.js' }, BUILD_ONLY = ['node-addon-api'];

const withNeeded = (names, found = new Set()) => {
  for (const name of names) {
    const file = path.join(ROOT, 'node_modules', name, 'package.json');
    if (found.has(name) || BUILD_ONLY.includes(name) || !fs.existsSync(file)) continue;
    found.add(name);
    const facts = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!READY_MADE[name]) withNeeded(Object.keys({ ...facts.dependencies, ...facts.optionalDependencies }), found);
  }
  return [...found];
};

test('the Windows package keeps every library the app loads, with the libraries those need', () => {
  const needed = withNeeded(Object.keys(dependencies));
  assert.ok(needed.includes('@lydell/node-pty') && needed.includes('picomatch'));
  assert.deepEqual(needed.filter((name) => !library(`${name}/package.json`) || !library(`${name}/${READY_MADE[name] ?? 'package.json'}`)), []);
});

test('the Windows package leaves out the libraries and builds that the app never loads', () => {
  assert.deepEqual(['lodash-es/lodash.js', 'd3/dist/d3.js', '@chevrotain/gast/lib/src/api.js', 'mermaid/dist/mermaid.js', 'mermaid/dist/chunks/a.mjs', 'motion/dist/es/index.mjs'].filter(library), []);
});

test('the Windows package holds the app itself, without tests, tools and earlier installers', () => {
  assert.ok(ownLists.every((list) => !list.containsOnlyIgnore()), 'the packager adds every file to a list that only leaves files out');
  assert.deepEqual(['main.js', 'renderer/app.js', 'package.json'].filter((f) => !own(f)), []);
  assert.deepEqual(['test/e2e.js', 'tools/run-tests.js', 'build/x.js', 'icon-original.png'].filter(own), []);
});

test('a build whose package lacks a library the terminal needs is refused', (t) => {
  const { missingFrom } = require('../tools/check-package.js');
  const packed = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'sloth-packed-'));
  t.after(() => fs.rmSync(packed, { recursive: true, force: true }));
  const terminal = `@lydell/node-pty-${process.platform}-${process.arch}`, put = (name) => { fs.mkdirSync(path.join(packed, name), { recursive: true }); fs.writeFileSync(path.join(packed, name, 'package.json'), '{}'); };
  put('@lydell/node-pty');
  assert.deepEqual(missingFrom(packed, ['@lydell/node-pty']), [terminal]);
  put(terminal);
  assert.deepEqual(missingFrom(packed, ['@lydell/node-pty']), []);
});
