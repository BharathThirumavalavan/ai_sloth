'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const startPages = require('../start_pages');

function setUp(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'start-pages-')), open = [], shown = [];
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const record = (task) => JSON.parse(fs.readFileSync(path.join(task, 'group.json'), 'utf8'));
  const save = (name, more) => { fs.mkdirSync(path.join(root, name), { recursive: true }); fs.writeFileSync(path.join(root, name, 'group.json'), JSON.stringify(more)); return path.join(root, name); };
  let made = 0;
  const pages = startPages({ codeFolderOf: (task) => record(task).cwd, openTasks: () => open,
    make: async (_root, folder) => save(`sloth-made-${++made}`, { draft: true, cwd: folder }) });
  const show = (task) => { open.push(path.basename(task)); shown.push(path.basename(task)); };
  return { open, shown, save, start: (folder) => pages.open(root, folder, show), pages };
}

test('two windows opened at once on one folder never share a start page', async (t) => {
  const { start, shown } = setUp(t);
  await Promise.all([start('/work'), start('/work')]);
  assert.deepEqual(shown, ['sloth-made-1', 'sloth-made-2']);
});

test('an unused start page of the folder is used again once its window is gone', async (t) => {
  const { start, shown, open } = setUp(t);
  await start('/work');
  open.length = 0;
  await start('/work');
  await start('/other');
  assert.deepEqual(shown, ['sloth-made-1', 'sloth-made-1', 'sloth-made-2']);
});

test('a real task or one-time session is never taken for a start page', async (t) => {
  const { start, shown, save, pages } = setUp(t);
  const once = save('sloth-once', { one_time: true, cwd: '/work' });
  assert.equal(pages.isDraft(once), false);
  await start('/work');
  assert.deepEqual(shown, ['sloth-made-1']);
});
