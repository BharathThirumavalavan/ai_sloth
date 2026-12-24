'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ParcelWatcher = require('@parcel/watcher');
const { subscribe, unsubscribeAll } = require('../changes');

test("watching a folder names the system's own watcher, so no program is started to look for another", { skip: process.platform === 'win32' && 'on Windows Node watches the folder' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sloth-watch-')), real = ParcelWatcher.subscribe;
  let asked;
  ParcelWatcher.subscribe = (folder, heard, options) => { asked = options; return real(folder, heard, options); };
  try {
    await subscribe(dir, () => {}, { ignore: ['kept/**'] });
  } finally {
    ParcelWatcher.subscribe = real;
    await unsubscribeAll();
    fs.rmSync(dir, { recursive: true });
  }
  assert.deepEqual(asked, { ignore: ['kept/**'], backend: process.platform === 'darwin' ? 'fs-events' : 'inotify' });
});

test('every script of the window is deferred, so they are fetched together and not one after another', () => {
  const page = fs.readFileSync(path.join(__dirname, '../renderer/index.html'), 'utf8');
  const scripts = page.match(/<script\b[^>]*>/g);
  assert.deepEqual(scripts.filter((tag) => !/ defer /.test(tag)), []);
});
