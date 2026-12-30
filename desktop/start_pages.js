'use strict';

const fs = require('node:fs');
const path = require('node:path');

const isDraft = (task) => { try { return JSON.parse(fs.readFileSync(path.join(task, 'group.json'), 'utf8')).draft === true; } catch { return false; } };

module.exports = ({ make, codeFolderOf, openTasks }) => {
  const unusedIn = (root, folder) => (fs.existsSync(root) ? fs.readdirSync(root) : []).filter((name) => name.startsWith('sloth-') && !openTasks().includes(name))
    .map((name) => path.join(root, name)).find((task) => isDraft(task) && codeFolderOf(task) === folder);
  let last = Promise.resolve();
  // One after the other, so two windows never take the same unused start page.
  const open = (root, folder, show) => {
    const opened = last.then(async () => show(unusedIn(root, folder) || path.join(root, path.basename(await make(root, folder)))));
    last = opened.catch(() => {});
    return opened;
  };
  return { open, isDraft };
};
