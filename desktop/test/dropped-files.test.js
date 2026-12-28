'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const droppedFiles = require('../dropped_files');

test('only a file dropped into this task is allowed, also after a restart, and never through a link put in its place', async (t) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dropped-files-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const [note, other] = ['note.md', 'other.md'].map((n) => { const f = path.join(root, n); fs.writeFileSync(f, n); return f; });
  const open = () => droppedFiles(() => path.join(root, 'saved/dropped-files.json'));
  open().add('task-a', note);
  assert.deepEqual(await Promise.all([open().has('task-a', note), open().has('task-b', note), open().has('task-a', other), open().has('task-a', undefined)]), [true, false, false, false]);
  fs.rmSync(note);
  fs.symlinkSync(other, note);
  assert.equal(await open().has('task-a', note), false);
});
