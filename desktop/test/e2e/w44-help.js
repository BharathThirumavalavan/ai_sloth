const assert = require('node:assert/strict');
const { ipcMain } = require('electron');

const PAGES = { ok: true, pages: [
  { name: 'index', title: 'Help', text: '# Help\n\nWhat each part of ai_sloth does.' },
  { name: 'lint', title: 'Lint', text: '# Lint\n\nThe checks run on each repository.\n\n## Your rules\n\nA rules file of your own.\n\n' + 'Filler line.\n\n'.repeat(40) + '## Pick a level\n\nError stops a step; warning only shows.' },
  { name: 'chat', title: 'Chat', text: '# Chat\n\nTalk to the coordinator here.' }] };
const SIDE = '[data-help-side]', BODY = '[data-help-body]';

function fakeBridge(T) {
  const real = ipcMain._invokeHandlers.get('bridge');
  T.wc.ipc.removeHandler('bridge');
  T.wc.ipc.handle('bridge', (e, cmd, args) => (cmd === 'help_pages' ? PAGES : real(e, cmd, args)));
}
const listed = (T) => T.js(`return [...document.querySelectorAll('${SIDE} [role="option"]')].map((r) => r.dataset.id)`);
const search = (T, text) => T.js(`const i = document.querySelector('${SIDE} [role="search"] input'); i.value = ${JSON.stringify(text)}; i.dispatchEvent(new Event('input'))`);

async function f1OpensLint(T) {
  await T.js(`await Settings.open('lint')`);
  await T.until('Settings › Lint', `document.querySelector('#view-settings h1')?.textContent === 'Lint'`);
  await T.js(`document.activeElement?.blur()`);
  T.key('F1');
  await T.until('Help at lint, from F1', `Tabs.active()?.kind === 'help' && !!document.querySelector('${BODY} [data-help-page="lint"]')`);
  assert.equal(await T.js(`return !!document.querySelector('${SIDE} [role="search"] input')`), true, 'the search field');
  assert.deepEqual(await listed(T), ['index', 'lint', 'chat', 'keys'], 'the page list, keys last');
  assert.equal(await T.js(`return document.querySelector('${SIDE} [aria-selected="true"]').dataset.id`), 'lint');
  await T.shot('w44-help-lint');
}

async function searchNarrows(T) {
  await search(T, 'pick a level');
  await T.until('only lint left', async () => JSON.stringify(await listed(T)) === '["lint"]');
  await T.until('jumped to the heading', `document.querySelector('${BODY} h4[data-heading="pick-a-level"]').classList.contains('lit')`);
  await T.shot('w44-help-search');
  await search(T, 'zzz-nothing');
  await T.until('no page matches', `document.querySelector('${SIDE}').textContent.includes('No page matches')`);
  await search(T, '');
  await T.until('every page back', async () => (await listed(T)).length === 4);
}

async function keysFromTheTable(T) {
  await T.click(`${SIDE} [data-id="keys"]`);
  await T.until('the keys page', `!!document.querySelector('${BODY} [data-help-page="keys"] table')`);
  const [rows, keys] = await T.js(`return [[...document.querySelectorAll('${BODY} tbody tr')].map((r) => r.cells[0].textContent), KEYS.map((k) => k[0])]`);
  assert.deepEqual(rows, keys, 'one row per KEYS entry, in order');
  assert.ok(rows.includes('ctrl+shift+p') && rows.includes('f1'));
  await T.shot('w44-help-keys');
}

async function questionMarkStillShowsKeys(T) {
  await T.js(`showChat(); document.querySelector('#msg').value = ''; document.querySelector('#msg').focus()`);
  T.key('?');
  await T.until('the keys box', `!document.querySelector('#help').hidden`);
  assert.equal(await T.js(`return document.querySelectorAll('#help-box .k').length`), await T.js(`return KEYS.length`), 'the same KEYS list');
  T.key('Escape');
  await T.until('keys box closed', `document.querySelector('#help').hidden`);
}

async function chatLinkOpensHeading(T) {
  await T.js(`closeTab('help'); const p = document.createElement('div'); p.id = 'w44-said'; p.className = 'note-body'; p.append(...MD.markdown('See help:lint#pick-a-level for levels.').map((n) => Files.dom(n))); document.querySelector('#items').append(p)`);
  await T.until('the help link chip', `!!document.querySelector('#w44-said [data-link="help:lint#pick-a-level"]')`);
  await T.click('#w44-said [data-link="help:lint#pick-a-level"]');
  await T.until('Help at lint, the heading lit', `Tabs.active()?.kind === 'help' && document.querySelector('${BODY} h4[data-heading="pick-a-level"]')?.classList.contains('lit')`);
  await T.js(`document.querySelector('#w44-said').remove(); closeTab('help')`);
}

module.exports = (step, T) => {
  step('W44 Help (screen only, fake bridge for help_pages — not proof the backend works): F1 in Settings › Lint opens Help at lint; the page list and search show; search narrows the list and jumps to the heading; the keys page comes from KEYS; ? in an empty message box still shows the keys; a help:lint#heading chat link opens that heading', async () => {
    fakeBridge(T);
    try {
      await f1OpensLint(T);
      await searchNarrows(T);
      await keysFromTheTable(T);
      await questionMarkStillShowsKeys(T);
      await chatLinkOpensHeading(T);
    } finally {
      T.wc.ipc.removeHandler('bridge');
    }
  });
};
