const assert = require('node:assert/strict');
const { ipcMain } = require('electron');

const PAGE = '#view-settings [data-import]';
const GROUP = (id) => `${PAGE} [data-import-group="${id}"]`;
const ITEM = (id, name) => `${GROUP(id)} [data-import-item="${name}"]`;
const RUN = `${PAGE} [data-import-run] button`;
const item = ({ group, name, from, about, state, secrets }) => ({ group, name, from, about, state, ...(secrets ? { secrets } : {}) });
const LIST = { ok: true, status: 'Found 5 items', groups: {
  skills: [item({ group: 'skills', name: 'graphify', from: '~/.claude/skills', about: 'Turns any input into a knowledge graph', state: 'changed' }),
    item({ group: 'skills', name: 'pr-review', from: '~/.claude/skills', about: 'Code review for one pull request', state: 'imported' }),
    item({ group: 'skills', name: 'ship-check', from: '~/.claude/skills', about: 'Checks a branch before a pull request', state: 'new' })],
  subagents: [item({ group: 'subagents', name: 'deep-think', from: '~/.claude/agents', about: 'Read-only analysis agent', state: 'new' })],
  servers: [item({ group: 'servers', name: 'figma', from: '~/.claude.json', about: 'npx figma-mcp', state: 'new', secrets: [{ name: 'FIGMA_KEY', set: true }] }),
    item({ group: 'servers', name: 'docs-server', from: '~/.claude.json', about: 'npx docs-mcp', state: 'new', secrets: [{ name: 'API_TOKEN', set: false }] })],
  hooks: [],
  never: [item({ group: 'never', name: 'Bash(git clean *)', from: '~/.claude/settings.json', about: 'Sessions may never do this', state: 'new' })] } };
const RUN_ANSWER = { ok: true, status: '2 items imported; running sessions see them after a restart.', imported: 2, items: [
  { group: 'skills', name: 'graphify', ok: true, status: 'Imported' },
  { group: 'skills', name: 'pr-review', ok: true, status: 'Imported' },
  { group: 'skills', name: 'ship-check', ok: false, status: 'Copy failed: file is locked' }] };
const asked = [];

function fakeBridge(T, answers) {
  const real = ipcMain._invokeHandlers.get('bridge');
  T.wc.ipc.removeHandler('bridge');
  T.wc.ipc.handle('bridge', (e, cmd, args) => {
    if (!cmd.startsWith('import_') && cmd !== 'restart_all') return real(e, cmd, args);
    asked.push([cmd, args]);
    return answers[cmd] || { error: `unknown request: ${cmd}` };
  });
}
const states = (T, sel) => T.js(`return [...document.querySelectorAll(${JSON.stringify(`${sel} [role="checkbox"]`)})].map((c) => c.getAttribute('aria-checked'))`);
const runButton = (T) => T.js(`const b = document.querySelector('${RUN}'); return [b.textContent, b.disabled]`);
const badges = (T, sel) => T.js(`return [...document.querySelectorAll(${JSON.stringify(`${sel} [data-role]`)})].map((b) => [b.dataset.role, b.textContent])`);

async function opensEmptyWithoutBackend(T) {
  fakeBridge(T, {});
  await T.js(`await Settings.open('appearance')`);
  await T.until('Settings open', `document.querySelector('#view-settings h1')?.textContent === 'Appearance'`);
  await T.click('#side-settings [data-import-open]');
  await T.until('the empty page while the backend has no answer', `document.querySelector('#view-settings h1')?.textContent === 'Import' && !!document.querySelector('${PAGE} [data-import-empty]')`);
  assert.equal(await T.js(`return document.querySelector('${PAGE} [data-import-empty]').textContent`), 'unknown request: import_list');
  assert.equal(await T.js(`return document.querySelector('#side-settings [data-import-open]').getAttribute('aria-pressed')`), 'true', 'the download button is selected while the page is open');
}

async function startsWithNothingTicked(T) {
  fakeBridge(T, { import_list: LIST, import_run: RUN_ANSWER, restart_all: { ok: true, status: 'Restarting' } });
  await T.click('#side-settings [data-id="appearance"]');
  await T.until('back on Appearance', `document.querySelector('#view-settings h1')?.textContent === 'Appearance'`);
  await T.click('#side-settings [data-import-open]');
  await T.until('the seven groups', `document.querySelectorAll('${PAGE} [data-import-group]').length === 7`);
  assert.deepEqual(await T.js(`return [...document.querySelectorAll('${PAGE} [data-import-group] h2')].map((x) => x.textContent)`), ['Skills', 'Subagents', 'Commands', 'Instructions', 'Tool servers', 'Hooks', 'Never allow']);
  assert.deepEqual([...new Set(await states(T, PAGE))], ['false'], 'nothing ticked at first');
  assert.deepEqual(await runButton(T), ['Pick items', true], 'the main button is off until something is ticked');
  assert.equal(await T.js(`return document.querySelector('${ITEM('skills', 'graphify')} .st-sub').textContent`), '~/.claude/skills · Turns any input into a knowledge graph');
  assert.deepEqual(await badges(T, GROUP('skills')), [['info', 'Changed'], ['neutral', 'Imported'], ['info', 'New']], 'imported before: New, Changed and Imported');
  assert.equal(await T.js(`return document.querySelector('${GROUP('hooks')} .st-list').textContent + ' ' + document.querySelector('${GROUP('hooks')} .st-dim').textContent`), 'No hooks on this computer 0 of 0');
}

async function ticksAndSelectsAll(T) {
  await T.click(`${ITEM('skills', 'graphify')} [role="checkbox"]`);
  assert.deepEqual(await states(T, GROUP('skills')), ['mixed', 'true', 'false', 'false'], 'one ticked: Select all in between');
  assert.equal(await T.js(`return document.querySelector('${GROUP('skills')} .st-dim').textContent`), '1 of 3');
  assert.deepEqual(await runButton(T), ['Import 1', false]);
  await T.click(`${GROUP('skills')} [data-import-all] [role="checkbox"]`);
  assert.deepEqual(await states(T, GROUP('skills')), ['true', 'true', 'true', 'true'], 'Select all ticks the whole group');
  assert.deepEqual(await runButton(T), ['Import 3', false]);
}

async function showsSecrets(T) {
  assert.deepEqual(await badges(T, ITEM('servers', 'figma')), [['success', 'FIGMA_KEY'], ['info', 'New']]);
  assert.deepEqual(await badges(T, ITEM('servers', 'docs-server')), [['warn', 'API_TOKEN missing'], ['info', 'New']]);
  assert.equal(await T.js(`return [...document.querySelectorAll('${ITEM('servers', 'docs-server')} button')].some((b) => b.textContent === 'Add in Secrets')`), true, 'a missing secret offers Add in Secrets');
  await T.shot('w43-import-picked');
}

async function importsAndOffersRestart(T) {
  await T.click(RUN);
  await T.until('the results on the rows', `!!document.querySelector('${PAGE} [data-import-restart]')`);
  assert.deepEqual(asked.find(([c]) => c === 'import_run')[1].items, [{ group: 'skills', name: 'graphify' }, { group: 'skills', name: 'pr-review' }, { group: 'skills', name: 'ship-check' }]);
  assert.deepEqual(await badges(T, ITEM('skills', 'graphify')), [['success', 'Imported']]);
  assert.deepEqual(await badges(T, ITEM('skills', 'ship-check')), [['fail', 'Copy failed: file is locked']]);
  assert.equal(await T.js(`return [...document.querySelectorAll('${ITEM('skills', 'ship-check')} button')].some((b) => b.textContent === 'Try again')`), true);
  assert.equal(await T.js(`return document.querySelector('${PAGE} [data-import-restart]').textContent`), 'restart_alt2 items imported; running sessions see them after a restart.LaterRestart ai_sloth');
  assert.deepEqual(await runButton(T), ['Import 1', false], 'only the failed one stays ticked');
  await T.shot('w43-import-done');
}

async function laterLeavesAReminder(T) {
  await T.js(`[...document.querySelectorAll('${PAGE} [data-import-restart] button')].find((b) => b.textContent === 'Later').click()`);
  await T.until('the row gone, the reminder in the status bar', `!document.querySelector('${PAGE} [data-import-restart]') && !!document.querySelector('#statusbar #sb-restart')`);
  assert.equal(await T.js(`return document.querySelector('#sb-restart').textContent`), 'restart_altRestart to load 2 imported items');
  await T.js(`document.querySelector('#statusbar').dataset.key = ''; Statusbar.paintBar()`);
  assert.equal(await T.js(`return !!document.querySelector('#statusbar #sb-restart')`), true, 'the reminder stays when the bar repaints');
  await T.shot('w43-import-reminder');
  await T.click('#sb-restart');
  await T.until('restart asked', () => asked.some(([c]) => c === 'restart_all'));
  await T.js(`document.querySelector('#sb-restart').remove()`);
}

module.exports = (step, T) => {
  step('W43 Settings › Import from this device (screen only, fake bridge — not proof the backend works): the download button opens the page; nothing ticked and the button off; one tick puts Select all in between; Select all ticks the group; a missing secret offers Add in Secrets; import shows a badge per row and the restart row; Later leaves a status-bar reminder; no hooks says so', async () => {
    try {
      await opensEmptyWithoutBackend(T);
      await startsWithNothingTicked(T);
      await ticksAndSelectsAll(T);
      await showsSecrets(T);
      await importsAndOffersRestart(T);
      await laterLeavesAReminder(T);
    } finally {
      T.wc.ipc.removeHandler('bridge');
    }
  });
};
