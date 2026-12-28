'use strict';

const fs = require('node:fs');
const path = require('node:path');

const MOST = 50;
const isFolder = (folder) => !!fs.statSync(folder, { throwIfNoEntry: false })?.isDirectory();

module.exports = (file, foldersInUse) => {
  const saved = () => {
    try { return JSON.parse(fs.readFileSync(file(), 'utf8')).filter((f) => typeof f === 'string'); } catch { return [...new Set(foldersInUse())]; }
  };
  const save = (list) => {
    fs.mkdirSync(path.dirname(file()), { recursive: true });
    fs.writeFileSync(file(), JSON.stringify(list.slice(0, MOST)));
  };
  return {
    list: () => saved().filter(isFolder),
    add: (folder) => save([folder, ...saved().filter((f) => f !== folder)]),
    forget: (folder) => save(saved().filter((f) => f !== folder)),
  };
};
