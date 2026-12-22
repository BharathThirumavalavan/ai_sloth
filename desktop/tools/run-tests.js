'use strict';
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const electron = require('electron');
const { LINUX, pythonOf, scriptCommand } = require('../systems');

const DESKTOP = path.join(__dirname, '..');
// GitHub's Linux computers have no graphics card, and drawing as if they had one crashes the window.
const WINDOW_FLAGS = LINUX ? ['--no-sandbox', '--ozone-platform=x11', ...(process.env.CI ? ['--disable-gpu'] : [])] : [];
const NODE_TESTS = ['unit', 'viz', 'no-arbitrary', 'readable-text', 'outline', 'code-rules', 'secret_store'];
const PYTHON_TESTS = ['test_bridge', 'test_p1_steps', 'test_calls', 'test_filetree', 'test_viz', 'test_cli', 'test_ptyhost', 'test_p1_lists', 'test_scm'];
const ONE_NODE_TEST_MS = 5 * 60_000, ONE_FILE_MS = 20 * 60_000;
const failed = [];

function run(program, args, env = {}, timeout = 0) {
  const done = spawnSync(program, args, { cwd: DESKTOP, stdio: 'inherit', env: { ...process.env, ...env }, timeout });
  const late = done.error?.code === 'ETIMEDOUT';
  if (done.error && !late) throw done.error;
  if (done.status !== 0) failed.push(args.filter((arg) => arg.startsWith('test/')).join(' ') + (late ? ` (stopped after ${timeout / 60_000} minutes)` : ''));
}

function unit() {
  run(process.execPath, ['--test', `--test-timeout=${ONE_NODE_TEST_MS}`, ...NODE_TESTS.map((name) => `test/${name}.test.js`)], {}, ONE_FILE_MS);
  for (const name of PYTHON_TESTS) {
    const [python, ...args] = scriptCommand(pythonOf(path.join(DESKTOP, '..')), `test/${name}.py`);
    run(python, args, {}, ONE_FILE_MS);
  }
}

const hiddenWindow = (name, env) => run(electron, [...WINDOW_FLAGS, `test/${name}.js`], { AI_SLOTH_HIDDEN: '1', ...env });
const components = () => hiddenWindow('components');
const endToEnd = () => hiddenWindow('e2e');
const endToEndToTheEnd = () => hiddenWindow('e2e', { E2E_ALL: '1' });

const GROUPS = { every: [unit, components, endToEnd], unit: [unit], components: [components], 'e2e-all': [endToEndToTheEnd] };
const group = GROUPS[process.argv[2]];
if (!group) throw new Error(`run-tests.js takes one of: ${Object.keys(GROUPS).join(', ')}`);
for (const part of group) part();
if (failed.length) {
  console.error(`failed: ${failed.join('\nfailed: ')}`);
  process.exitCode = 1;
}
