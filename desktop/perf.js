'use strict';

const fs = require('node:fs');
const path = require('node:path');

const file = process.env.AI_SLOTH_PERF_LOG;

function record(metric, value, extra = {}) {
  if (!file) return;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), metric, value, ...extra })}\n`);
  } catch {}
}

module.exports = { record };
