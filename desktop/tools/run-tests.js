'use strict';
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const electron = require('electron');
const { LINUX, pythonOf, scriptCommand } = require('../systems');

const DESKTOP = path.join(__dirname, '..');
// GitHub's Linux computers have no graphics card, and drawing as if they had one crashes the window.
const WINDOW_FLAGS = LINUX ? ['--no-sandbox', '--ozone-platform=x11', ...(process.env.CI ? ['--disable-gpu'] : [])] : [];
const NODE_TESTS = ['unit', 'viz', 'no-arbitrary', 'readable-text', 'outline', 'code-rules', 'secret_store', 'recent-folders', 'start-pages', 'windows-package'];
const PYTHON_TESTS = ['test_bridge', 'test_p1_steps', 'test_calls', 'test_filetree', 'test_viz', 'test_cli', 'test_ptyhost', 'test_p1_lists', 'test_scm', 'test_account', 'test_setup_rows', 'test_inspector', 'test_requests'];
// Each is shorter than its step's limit in .github/workflows/tests.yml, so a hang is named before the step is stopped.
const UNIT_FILE_MINUTES = 3, COMPONENTS_MINUTES = 4, END_TO_END_MINUTES = 28;
const failed = [];

function run(program, args, minutes, env = {}) {
  const done = spawnSync(program, args, { cwd: DESKTOP, stdio: 'inherit', env: { ...process.env, ...env }, timeout: minutes * 60_000, killSignal: 'SIGKILL' });
  const late = done.error?.code === 'ETIMEDOUT', name = args.find((arg) => arg.startsWith('test/'));
  if (done.error && !late) throw done.error;
  if (late) console.error(`${name} did not end: stopped after ${minutes} minutes`);
  if (done.status !== 0) failed.push(name);
}

function unit() {
  // One program per file: under "node --test" a file that never ends has no limit.
  for (const name of NODE_TESTS) run(process.execPath, [`test/${name}.test.js`], UNIT_FILE_MINUTES);
  for (const name of PYTHON_TESTS) {
    const [python, ...args] = scriptCommand(pythonOf(path.join(DESKTOP, '..')), `test/${name}.py`);
    run(python, ['-u', ...args], UNIT_FILE_MINUTES);
  }
}

const hiddenWindow = (name, minutes, env) => run(electron, [...WINDOW_FLAGS, `test/${name}.js`], minutes, { AI_SLOTH_HIDDEN: '1', ...env });
const components = () => hiddenWindow('components', COMPONENTS_MINUTES);
const endToEnd = () => hiddenWindow('e2e', END_TO_END_MINUTES);
const endToEndToTheEnd = () => hiddenWindow('e2e', END_TO_END_MINUTES, { E2E_ALL: '1' });

const GROUPS = { every: [unit, components, endToEnd], unit: [unit], components: [components], 'e2e-all': [endToEndToTheEnd] };
const group = GROUPS[process.argv[2]];
if (!group) throw new Error(`run-tests.js takes one of: ${Object.keys(GROUPS).join(', ')}`);
for (const part of group) part();
if (failed.length) {
  console.error(`failed: ${failed.join('\nfailed: ')}`);
  process.exitCode = 1;
}
