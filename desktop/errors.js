'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = process.env.XDG_STATE_HOME || path.join(os.homedir(), '.local/state');
const file = path.join(root, 'ai_sloth/errors.log');
const MAX = 1024 * 1024;

function describe(error) {
  if (error instanceof Error) return error.stack || error.message;
  if (typeof error?.stack === 'string' && error.stack) return error.stack;
  if (error && typeof error === 'object') { try { return JSON.stringify(error); } catch {} }
  return String(error ?? 'unknown error');
}

function record(source, error) {
  const line = `${new Date().toISOString()} [${source}] ${describe(error).trim()}\n`;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    if ((fs.statSync(file, { throwIfNoEntry: false })?.size || 0) > MAX) fs.renameSync(file, `${file}.1`);
    fs.appendFileSync(file, line, { mode: 0o600 });
  } catch {}
}

module.exports = { record, describe };
