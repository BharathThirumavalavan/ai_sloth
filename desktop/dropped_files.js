'use strict';

const fs = require('node:fs');
const path = require('node:path');

const MOST = 200;

module.exports = (file) => {
  const saved = () => {
    try { return JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { return {}; }
  };
  return {
    add(task, dropped) {
      const all = saved(), own = [dropped, ...(all[task] || []).filter((f) => f !== dropped)].slice(0, MOST);
      fs.mkdirSync(path.dirname(file()), { recursive: true });
      fs.writeFileSync(file(), JSON.stringify({ ...all, [task]: own }));
    },
    // A link put in the file's place later must not lead anywhere else.
    async has(task, asked) {
      return typeof asked === 'string' && (saved()[task] || []).includes(asked) && await fs.promises.realpath(asked).catch(() => null) === path.normalize(asked);
    },
  };
};
