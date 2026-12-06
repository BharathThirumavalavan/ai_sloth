const assert = require('node:assert/strict');
const { ipcMain } = require('electron');

const task = (id, title, column, step, index, waiting = 0, archived = false) => ({ id: `PLA-${id}`, issue: `sloth-pla-${id}`, title, folder: `/work/pla-${id}`, column,
  step_id: step && step.toLowerCase(), step_name: step, step_index: index, step_count: index && 6, waiting_for_you: waiting, archived });
const BOARD = { ok: true, archived_count: 1,
  steps: [{ id: 'plan', name: 'Plan' }, { id: 'implement', name: 'Implement' }, { id: 'test', name: 'Test' }, { id: 'review', name: 'Review' }],
  tasks: [task(2298, 'Rename Members tab', 'chat', null, null), task(2244, 'Dark charts', 'test', 'Test', 4, 2), task(2215, 'Login page', 'implement', 'Implement', 3),
    task(2180, 'Sort tasks by date', 'done', 'Publish', 6), task(2101, 'Old export', 'review', 'Review', 5, 0, true)] };

function fakeBridge(T) {
  const real = ipcMain._invokeHandlers.get('bridge');
  T.wc.ipc.removeHandler('bridge');
  T.wc.ipc.handle('bridge', (e, cmd, args) => (cmd === 'board' ? BOARD : real(e, cmd, args)));
}
const columns = (T) => T.js(`return [...document.querySelectorAll('#board-columns > section')].map((s) => [s.getAttribute('aria-label'), [...s.querySelectorAll('[id^="board-"]')].map((c) => c.id)])`);
const archivedButton = (T) => T.js(`return document.querySelector('#board-archived button')?.textContent || null`);

module.exports = (step, T) => {
  step('W46 Task board (screen only, fake bridge for board — not proof the backend works): Chat first, used steps in order, Done last; a card shows its step and Step N of M; a waiting task shows its chip; archived tasks stay hidden until Show archived (N)', async () => {
    fakeBridge(T);
    try {
      await T.js(`Board.toggle(true)`);
      await T.until('the board columns', `!!document.querySelector('#board-sloth-pla-2215')`);
      assert.deepEqual(await columns(T), [['Chat', ['board-sloth-pla-2298']], ['Implement', ['board-sloth-pla-2215']], ['Test', ['board-sloth-pla-2244']], ['Done', ['board-sloth-pla-2180']]],
        'Plan has no task and Review only an archived one: both hidden');
      assert.equal(await T.js(`return document.querySelector('#board-sloth-pla-2215 [data-step]').textContent`), 'ImplementStep 3 of 6');
      assert.deepEqual(await T.js(`return ['2298', '2180'].map((n) => !!document.querySelector('#board-sloth-pla-' + n + ' [data-step]'))`), [false, false], 'no step chip in Chat or Done');
      assert.equal(await T.js(`return document.querySelector('#board-sloth-pla-2244 [data-role="warn"]')?.textContent`), 'Waiting for you');
      assert.equal(await T.js(`return document.querySelector('#board-sloth-pla-2215 [data-role="warn"]')`), null, 'no chip when nothing waits');
      assert.deepEqual([await archivedButton(T), await T.js(`return document.querySelector('#board-archived button').dataset.variant`)], ['Show archived (1)', 'text']);
      await T.shot('w46-board-default');
      await T.js(`document.querySelector('#board-archived button').click()`);
      await T.until('the archived task', `!!document.querySelector('#board-sloth-pla-2101')`);
      assert.deepEqual((await columns(T)).map(([name]) => name), ['Chat', 'Implement', 'Test', 'Review', 'Done'], 'Review shows for its archived task, in step order');
      assert.equal(await T.js(`return [...document.querySelectorAll('#board-sloth-pla-2101 [data-role]')].at(-1)?.textContent`), 'Archived');
      assert.equal(await archivedButton(T), 'Hide archived (1)');
      await T.shot('w46-board-archived');
      await T.js(`document.querySelector('#board-archived button').click()`);
      assert.equal(await T.js(`return document.querySelector('#board-sloth-pla-2101')`), null, 'hidden again');
    } finally {
      await T.js(`Board.toggle(false)`);
      T.wc.ipc.removeHandler('bridge');
    }
  });
};
