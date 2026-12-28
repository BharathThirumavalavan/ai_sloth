'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const recentFolders = require('../recent_folders');

function setUp(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'recent-folders-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const made = (name) => { const p = path.join(root, name); fs.mkdirSync(p); return p; };
  const [a, b, c] = ['a', 'b', 'c'].map(made);
  const file = path.join(root, 'saved/recent-folders.json');
  return { a, b, c, file, open: () => recentFolders(() => file, () => [a, b, a]) };
}

test('before anything is saved the list is the folders tasks use, each once', (t) => {
  const { a, b, open } = setUp(t);
  assert.deepEqual(open().list(), [a, b]);
});

test('the folder opened last comes first, once, and is remembered after a restart', (t) => {
  const { a, b, c, open } = setUp(t);
  open().add(c);
  open().add(b);
  assert.deepEqual(open().list(), [b, c, a]);
});

test('a removed folder stays off the list, and the folder itself is untouched', (t) => {
  const { a, b, open } = setUp(t);
  open().forget(a);
  assert.deepEqual([open().list(), fs.existsSync(a)], [[b], true]);
});

test('a folder that no longer exists is not shown', (t) => {
  const { a, b, open } = setUp(t);
  open().add(a);
  fs.rmdirSync(b);
  assert.deepEqual(open().list(), [a]);
});
