'use strict';
const fs = require('node:fs');
const path = require('node:path');

const OWN = path.join(__dirname, '..', 'node_modules');
const BUILT_IN_ONE_FILE = new Set(['mermaid', 'motion']), BUILD_ONLY = new Set(['node-addon-api']);
const read = (folder, name) => JSON.parse(fs.readFileSync(path.join(folder, name, 'package.json'), 'utf8'));
const has = (folder, name) => fs.existsSync(path.join(folder, name, 'package.json'));

function missingFrom(packed, wanted, own = OWN) {
  const seen = new Set(), missing = [], queue = [...wanted];
  while (queue.length) {
    const name = queue.pop();
    if (seen.has(name) || BUILD_ONLY.has(name) || !has(own, name)) continue;
    seen.add(name);
    if (!has(packed, name)) missing.push(name);
    const { dependencies, optionalDependencies } = read(own, name);
    if (!BUILT_IN_ONE_FILE.has(name)) queue.push(...Object.keys({ ...dependencies, ...optionalDependencies }));
  }
  return missing.sort();
}

async function afterPack({ appOutDir, packager }) {
  const packed = path.join(packager.getResourcesDir(appOutDir), 'app', 'node_modules');
  const missing = missingFrom(packed, Object.keys(require('../package.json').dependencies));
  if (missing.length) throw new Error(`The package has no ${missing.join(', ')}. Build it where node_modules is a real folder, not a link.`);
}

module.exports = { default: afterPack, missingFrom };
