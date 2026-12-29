const assert = require('node:assert/strict');
const { ipcMain } = require('electron');

const NOW = Date.now();
const task = (id, title, stage, step, waiting = 0, archived = false, ago = 5) => ({ id: `PLA-${id}`, issue: `sloth-pla-${id}`, title, folder: `/work/pla-${id}`, stage, column: step ? step.toLowerCase() : stage,
  step_name: step, waiting_for_you: waiting, archived, at: NOW - ago * 60000 });
const BOARD = { ok: true, archived_count: 1, steps: [],
  tasks: [task(2298, 'Rename Members tab', 'chat', null), task(2244, 'Dark charts', 'test', 'Test', 2, false, 90), task(2215, 'Login page', 'build', 'Implement'),
    task(2230, 'Retry webhooks', 'build', 'Implement', 1, false, 300), task(2180, 'Sort tasks by date', 'done', 'Publish'), task(2101, 'Old export', 'review', 'Review', 0, true)] };

function fakeBridge(T) {
  const real = ipcMain._invokeHandlers.get('bridge');
  T.wc.ipc.removeHandler('bridge');
  T.wc.ipc.handle('bridge', (e, cmd, args) => (cmd === 'board' ? BOARD : real(e, cmd, args)));
}
const columns = (T) => T.js(`return [...document.querySelectorAll('#board-columns > section')].map((s) => [s.getAttribute('aria-label'), [...s.querySelectorAll('[id^="board-"]')].map((c) => c.id.slice(-4))])`);
const MORE = '[role=menu][aria-label="More"]';
async function moreMenu(T) {
  await T.click('#board-more');
  await T.until('the board\'s more menu', `!!document.querySelector('${MORE}')`);
  return T.js(`return [...document.querySelectorAll('${MORE} [role^=menuitem]')].map((r) => [r.dataset.value, r.textContent, r.getAttribute('aria-checked')])`);
}
async function pickMore(T, value) {
  await moreMenu(T);
  await T.click(`${MORE} [data-value="${value}"]`);
  await T.until('the menu closed', `!document.querySelector('${MORE}')`);
}
const search = (T, words) => T.js(`const i = document.querySelector('#board-search input'); i.value = ${JSON.stringify(words)}; i.dispatchEvent(new Event('input')); return 1`);

module.exports = (step, T) => {
  step('W46 Task board like Jira (screen only, fake bridge for board — not proof the backend works): always six columns Chat, Plan, Build, Test, Review, Done; waiting tasks first, marked with a hand; a card shows its step bar and when; Needs you only and search narrow it; archived tasks stay hidden until Show archived (N)', async () => {
    fakeBridge(T);
    try {
      await T.js(`setLayout({ ...S.layout, sideOpen: false }); Board.toggle(true)`);
      await T.until('the board columns', `!!document.querySelector('#board-sloth-pla-2215')`);
      assert.deepEqual(await columns(T), [['Chat', ['2298']], ['Plan', []], ['Build', ['2230', '2215']], ['Test', ['2244']], ['Review', []], ['Done', ['2180']]],
        'six columns always; in Build the waiting task comes first');
      assert.equal(await T.js(`return document.querySelector('#doc-head [data-tab-kind="board"]').dataset.area`), 'task', 'its tab has the task colour');
      await T.shot('w46-tab-colour');
      assert.equal(await T.js(`return document.querySelector('#board-sloth-pla-2215 [data-step]').textContent`), 'Implement');
      assert.deepEqual(await T.js(`return ['2298', '2180'].map((n) => !!document.querySelector('#board-sloth-pla-' + n + ' [data-step]'))`), [false, false], 'no step bar in Chat or Done');
      assert.deepEqual(await T.js(`return ['2244', '2215'].map((n) => { const c = document.querySelector('#board-sloth-pla-' + n); return [!!c.querySelector('[data-waiting]'), getComputedStyle(c).borderLeftWidth]; })`),
        [[true, '0px'], [false, '0px']], 'a hand only where a task waits for you, and no coloured edge');
      assert.ok((await T.text('#board-sloth-pla-2244')).includes('2h'), 'when it last changed');
      assert.ok(await T.js(`const b = document.querySelector('#board').getBoundingClientRect(); return [...document.querySelectorAll('#board-columns > section')].every((s) => { const r = s.getBoundingClientRect(); return r.left >= b.left && r.right <= b.right; })`),
        'all six columns fit across the board');
      assert.ok(await T.js(`const b = document.querySelector('#board').getBoundingClientRect(); return ['#board-search', '#board-mine', '#board-new', '#board-more'].every((s) => { const r = document.querySelector(s).getBoundingClientRect(); return r.width > 0 && r.right <= b.right && r.top >= b.top; })`),
        'the header controls sit on screen');
      assert.deepEqual(await T.js(`return [...document.querySelector('#board > div').querySelectorAll('button, input')].filter((x) => x.getClientRects().length && !x.closest('#board-search')).map((x) => x.id || x.closest('[id]').id)`),
        ['board-mine', 'board-more'], 'the header keeps search and Needs you only; New task is the FAB; the rest sit behind ⋮');
      await T.shot('w46-board-default');
      assert.deepEqual(await moreMenu(T), [['archived', 'inventory_2Show archived (1)', 'false'], ['progress', 'timelineProgress per task', null], ['refresh', 'refreshRefreshCtrl+R', null]],
        'Show archived, Progress per task and Refresh (Ctrl+R) moved into the ⋮ menu');
      await T.shot('w46-board-more-menu');
      await T.key('Escape');
      await T.until('the menu closed', `!document.querySelector('${MORE}')`);
      await T.click('#board-mine');
      assert.deepEqual((await columns(T)).flatMap(([, ids]) => ids), ['2230', '2244'], 'Needs you only keeps the waiting tasks');
      await T.shot('w46-board-needs-you');
      await T.click('#board-mine');
      await search(T, 'login');
      assert.deepEqual((await columns(T)).flatMap(([, ids]) => ids), ['2215'], 'search finds by title');
      await search(T, '');
      await pickMore(T, 'archived');
      await T.until('the archived task', `!!document.querySelector('#board-sloth-pla-2101')`);
      assert.ok((await T.text('#board-sloth-pla-2101')).includes('Archived'));
      assert.equal((await moreMenu(T))[0][2], 'true', 'Show archived is ticked while they show');
      await T.click(`${MORE} [data-value="archived"]`);
      await T.until('hidden again', `!document.querySelector('#board-sloth-pla-2101')`);
    } finally {
      await T.js(`Board.toggle(false)`);
      T.wc.ipc.removeHandler('bridge');
    }
  });
};
