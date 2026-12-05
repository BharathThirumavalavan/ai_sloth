const assert = require('node:assert/strict');
const { ipcMain } = require('electron');

const PAGE = '#view-settings [data-lint]';
const REACT = `${PAGE} [data-lint-repo="sense-frontend"]`, PYTHON = `${PAGE} [data-lint-repo="agent-builder"]`;
const ADD_BUTTON = `[...document.querySelectorAll('${REACT} [data-lint-row="add-rule"] button')].at(-1)`;
const ANSWERS = {
  lint_settings: { ok: true, repos: [
    { name: 'sense-frontend', framework: 'react', builtin_on: true, repo_command: 'npm run lint', last: { builtin: 'clean', repo: 3, yours: 'clean' },
      yours: { rules_file: '~/.config/ai_sloth/lint/react/eslint.config.js', runs_file: '~/.config/ai_sloth/lint/react/generated.config.js', rules: [
        { name: 'no-todo', level: 'error', source: 'file', on: true },
        { name: 'react-hooks/rules-of-hooks', level: 'error', source: 'plugin:react-hooks', on: true },
        { name: 'no-console', level: 'warning', source: 'eslint', on: false }] } },
    { name: 'agent-builder', framework: 'python', builtin_on: true, repo_command: null, last: { builtin: 'clean', repo: null, yours: null },
      yours: { rules_file: '~/.config/ai_sloth/lint/python/ruff.toml', runs_file: null, rules: [
        { name: 'E501', level: 'warning', source: 'ruff', on: false },
        { name: 'F401', level: 'error', source: 'ruff', on: true }] } }] },
  lint_rule_add: { ok: true, status: 'Picked no-fetch-in-render.js', file: '/home/me/rules/no-fetch-in-render.js' },
  lint_choose_file: { ok: false, convert: true, status: 'ESLint 9 reads only JavaScript rules files', file: '/home/me/.eslintrc.json' },
};
const asked = [];
const asks = (cmd, test) => asked.some(([c, a]) => c === cmd && test(a));

function fakeBridge(T, answers) {
  const real = ipcMain._invokeHandlers.get('bridge');
  T.wc.ipc.removeHandler('bridge');
  T.wc.ipc.handle('bridge', (e, cmd, args) => {
    if (!cmd.startsWith('lint_')) return real(e, cmd, args);
    asked.push([cmd, args]);
    return answers[cmd] || (answers.lint_settings ? { ok: true, status: 'Done' } : { error: `unknown request: ${cmd}` });
  });
}
const words = (T, sel) => T.js(`return [...document.querySelectorAll(${JSON.stringify(sel)})].map((x) => x.textContent.trim())`);
async function press(T, sel, label) {
  assert.equal(await T.js(`const b = [...document.querySelectorAll(${JSON.stringify(`${sel} button`)})].find((x) => x.textContent.includes(${JSON.stringify(label)})); b?.click(); return !!b`), true, `${label} in ${sel}`);
}

async function opensFromTheMenu(T) {
  fakeBridge(T, {});
  await T.js(`await Settings.open('appearance')`);
  await T.until('Settings open', `document.querySelector('#view-settings h1')?.textContent === 'Appearance'`);
  await T.click('#side-settings [data-id="lint"]');
  await T.until('the empty Lint page while the backend has no answer', `document.querySelector('#view-settings h1')?.textContent === 'Lint' && !!document.querySelector('${PAGE} [data-lint-empty]')`);
  assert.equal(await T.js(`return document.querySelector('${PAGE} [data-lint-empty]').textContent`), 'Lint settings are not available yet');
}

async function showsTheReactGroup(T) {
  fakeBridge(T, ANSWERS);
  await T.click('#side-settings [data-id="appearance"]');
  await T.until('back on Appearance', `document.querySelector('#view-settings h1')?.textContent === 'Appearance'`);
  await T.click('#side-settings [data-id="lint"]');
  await T.until('both repository groups', `!!document.querySelector('${REACT}') && !!document.querySelector('${PYTHON}')`);
  assert.deepEqual(await words(T, `${REACT} h2`), ['sense-frontend · React']);
  assert.equal(await T.js(`return document.querySelector('${REACT}').firstChild.textContent.includes('Applies to every React repository')`), true, 'says it reaches every React repository');
  assert.deepEqual(await words(T, `${REACT} [data-lint-row="builtin"], ${REACT} [data-lint-row="repository"]`), ['Built inai_sloth rulescleancheck', 'Repositorynpm run lint3 new']);
  assert.equal(await T.js(`return document.querySelector('${REACT} [data-lint-row="yours"] input').value`), '~/.config/ai_sloth/lint/react/eslint.config.js');
  assert.deepEqual(await T.js(`return [...document.querySelectorAll('${REACT} [data-lint-rule]')].map((r) => [r.dataset.lintRule, !!r.querySelector('[aria-label^="Remove"]')])`),
    [['no-todo', true], ['react-hooks/rules-of-hooks', true], ['no-console', false]], 'delete only on your own file\'s rules and plugins');
  assert.equal(await T.js(`return getComputedStyle(document.querySelector('${REACT} [aria-label="Remove no-todo"]')).visibility`), 'hidden', 'delete hidden until pointed at');
  await T.shot('w42-lint-react');
  await press(T, `${REACT} [data-lint-row="yours"]`, 'Open');
  await T.until('the Open menu', `[...document.querySelectorAll('[role="menu"] [role^="menuitem"]')].length === 2`);
  assert.deepEqual((await words(T, '[role="menu"] [role^="menuitem"]')).map((w) => w.replace(/^description/, '')), ['Your rules file', 'The file ai_sloth runs'], 'both files');
  T.key('Escape');
}

async function addsARuleWithItsLevel(T) {
  await press(T, `${REACT} [data-lint-row="add"]`, 'Add rule');
  await T.until('the level row', `!!document.querySelector('${REACT} [data-lint-row="add-rule"]')`);
  assert.deepEqual(await T.js(`return [document.querySelector('${REACT} [data-lint-row="add-rule"]').textContent.includes('no-fetch-in-render.js'), ${ADD_BUTTON}.textContent, ${ADD_BUTTON}.disabled, document.querySelectorAll('${REACT} [data-lint-row="add-rule"] [aria-checked="true"]').length]`),
    [true, 'Pick a level', true, 0], 'nothing picked, Add off');
  await T.js(`document.querySelector('${REACT} [data-lint-row="add-rule"] [data-id="warning"]').click()`);
  assert.deepEqual(await T.js(`return [${ADD_BUTTON}.textContent, ${ADD_BUTTON}.disabled]`), ['Add', false], 'a level picked turns Add on');
  await T.shot('w42-lint-add-rule');
  await T.js(`${ADD_BUTTON}.click()`);
  await T.until('the rule sent with its level and the row gone', async () => asks('lint_rule_add', (a) => a.level === 'warning' && a.file.endsWith('no-fetch-in-render.js'))
    && await T.js(`return !document.querySelector('${REACT} [data-lint-row="add-rule"]')`));
}

async function offersConvertForJson(T) {
  await press(T, `${REACT} [data-lint-row="yours"]`, 'Choose');
  await T.until('the JSON refusal', `!!document.querySelector('${REACT} [data-lint-row="refused"]')`);
  assert.match(await T.js(`return document.querySelector('${REACT} [data-lint-row="refused"]').textContent`), /ESLint 9 reads only JavaScript rules files.*Convert/);
  assert.match(await T.js(`return document.querySelector('#status').title`), /ESLint 9/, 'the reason in the status bar');
  await T.shot('w42-lint-refused');
  await press(T, `${REACT} [data-lint-row="refused"]`, 'Convert');
  await T.until('converted: the refusal gone', async () => asks('lint_convert', (a) => a.file === '/home/me/.eslintrc.json')
    && await T.js(`return !document.querySelector('${REACT} [data-lint-row="refused"]')`));
  await press(T, `${REACT} [data-lint-row="add"]`, 'Add plugin');
  await T.until('the plugin row', `!!document.querySelector('${REACT} [data-lint-row="add-plugin"] input')`);
}

async function pythonOnlySwitches(T) {
  assert.deepEqual(await T.js(`const g = document.querySelector('${PYTHON}'); return [g.querySelector('h2').textContent, !!g.querySelector('[data-lint-row="add"]'), !!g.querySelector('[aria-label^="Remove"]'), g.querySelector('[data-lint-row="ruff"]')?.textContent, g.querySelectorAll('[data-lint-rule] [role="switch"]').length, g.querySelector('[data-lint-row="repository"]').textContent]`),
    ['agent-builder · Python', false, false, 'Ruff can\'t load rules you write; switch its own rules on or off', 2, 'RepositoryNone in this repository']);
  await T.js(`document.querySelector('${PYTHON}').scrollIntoView()`);
  await T.shot('w42-lint-python');
}

module.exports = (step, T) => {
  step('W42 Settings › Lint (screen only, fake bridge — not proof the backend works): the menu entry opens the page; a React group shows Built in, Repository and Yours with its rules; Open lists both files; Add rule needs a level; a JSON file offers Convert; a Python group has no Add rule, Add plugin or delete', async () => {
    try {
      await opensFromTheMenu(T);
      await showsTheReactGroup(T);
      await addsARuleWithItsLevel(T);
      await offersConvertForJson(T);
      await pythonOnlySwitches(T);
    } finally {
      T.wc.ipc.removeHandler('bridge');
    }
  });
};
