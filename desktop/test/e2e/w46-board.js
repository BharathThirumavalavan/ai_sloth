const assert = require('node:assert/strict');
const { ipcMain } = require('electron');

const NOW = Date.now();
const chat = (name, label, type, state) => ({ name, label, type, icon: 'construction', state });
const task = (id, title, chats, { waiting = 0, archived = false, ago = 5, pulls = [] } = {}) => ({ id: `PLA-${id}`, issue: `sloth-pla-${id}`, title, folder: `/work/pla-${id}`, cwd: `/work/pla-${id}`, chats,
  waiting_for_you: waiting, archived, at: NOW - ago * 60000, pull_requests: pulls.map(([repo, number]) => ({ number, url: `https://github.com/acme/${repo}/pull/${number}` })) });
const BOARD = { ok: true, archived_count: 1,
  tasks: [task(2298, 'Rename Members tab', []), task(2244, 'Dark charts', [chat('chat1', 'Test chat', 'Test', 'idle')], { waiting: 2, ago: 90 }),
    task(2215, 'Login page', [chat('chat2', 'Busy Beaver', 'Build', 'working'), chat('chat1', 'Big Thinker', 'Plan', 'stopped')], { pulls: [['web', 289], ['api', 281], ['api', 270]] }),
    task(2230, 'Retry webhooks', [chat('chat1', 'Chat', null, 'blocked')], { ago: 300 }), task(2180, 'Sort tasks by date', [chat('chat1', 'Chat', null, 'stopped')]), task(2101, 'Old export', [], { archived: true })] };

function fakeBridge(T) {
  const real = ipcMain._invokeHandlers.get('bridge');
  T.wc.ipc.removeHandler('bridge');
  T.wc.ipc.handle('bridge', (e, cmd, args) => (cmd === 'board' ? BOARD : real(e, cmd, args)));
}
const groups = (T) => T.js(`return [...document.querySelectorAll('#board-list > section')].map((s) => [s.getAttribute('aria-label'), [...s.querySelectorAll('[data-board-task]')].map((c) => c.id.slice(-4))])`);
const ids = async (T) => (await groups(T)).flatMap(([, tasks]) => tasks);
const details = (T) => T.js(`const d = document.querySelector('#board-details'), rows = (name) => [...(d.querySelector('ul[aria-label="' + name + '"]')?.querySelectorAll('button') || [])].map((b) => [...b.querySelectorAll('div > span'), ...b.querySelectorAll('[data-role]')].map((x) => x.textContent));
  return [d.querySelector('h2').textContent, rows('Chats'), rows('Pull requests')]`);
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
const layout = (T) => T.js(`const box = (s) => { const r = document.querySelector(s).getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; }; return [box('#board'), box('#board-list'), box('#board-details')]`);
const cutOff = (T) => T.js(`const b = document.querySelector('#board').getBoundingClientRect(); return ['#board-search', '#board-mine', '#board-new', '#board-more', '#board-open'].filter((s) => { const r = document.querySelector(s).getBoundingClientRect(); return !(r.width > 0 && r.left >= b.left && r.right <= b.right && r.top >= b.top); })`);

module.exports = (step, T) => {
  step('W46 Tasks (screen only, fake bridge for board — not proof the backend works): the list groups tasks by Needs you, Working and Not working; the picked task shows its chats and pull requests beside it, or under it in a narrow window', async () => {
    fakeBridge(T);
    const was = T.win.getContentSize();
    try {
      await T.js(`setLayout({ ...S.layout, sideOpen: false }); Board.toggle(true)`);
      await T.until('the tasks', `!!document.querySelector('#board-sloth-pla-2215')`);
      assert.deepEqual(await groups(T), [['Needs you', ['2244', '2230']], ['Working', ['2215']], ['Not working', ['2298', '2180']]], 'by what is really happening; the newest first; no empty group');
      assert.equal(await T.js(`return document.querySelector('#doc-head [data-tab-kind="board"]').dataset.area`), 'task', 'its tab has the task colour');
      await T.click('#board-sloth-pla-2215');
      assert.deepEqual(await details(T), ['Login page', [['Busy Beaver', 'Build', 'Working'], ['Big Thinker', 'Plan', 'Stopped']],
        [['web', 'Pull request #289'], ['api', 'Pull request #281'], ['api', 'Pull request #270']]], 'its chats with their type and state, and each pull request with its repository');
      assert.deepEqual(await T.js(`return [document.activeElement.id, [...document.querySelectorAll('#board-list [aria-current="true"]')].map((x) => x.id), document.querySelector('#board-open').textContent, Board.isOpen()]`),
        ['board-sloth-pla-2215', ['board-sloth-pla-2215'], 'open_in_newOpen task', true], 'a click picks the task and keeps the focus; Open task opens it');
      assert.equal(await T.js(`return document.querySelector('#board-sloth-pla-2215 [data-about]').textContent`), '2 chats, 3 pull requests');
      assert.deepEqual(await T.js(`return ['2244', '2230', '2215'].map((n) => !!document.querySelector('#board-sloth-pla-' + n + ' [data-waiting]'))`), [true, true, false], 'a hand only where a task waits for you');
      assert.ok((await T.text('#board-sloth-pla-2244')).includes('2h'), 'when it last changed');
      await T.shot('w46-tasks');
      const [board, list, side] = await layout(T);
      assert.ok(list.right <= side.left && side.right <= board.right && side.bottom <= board.bottom && list.top === side.top, 'the list and the details stand side by side, all on screen');
      assert.deepEqual(await cutOff(T), [], 'the controls sit on screen');
      await T.size(640, 700);
      assert.deepEqual(await cutOff(T), [], 'and in the narrowest window');
      await T.size(700, 700);
      assert.deepEqual(await cutOff(T), [], 'and in a narrow window');
      const [small, above, below] = await layout(T);
      assert.ok(above.bottom <= below.top && below.right <= small.right && below.bottom <= small.bottom && below.bottom - below.top > 150, 'in a narrow window the details move under the list');
      await T.shot('w46-tasks-narrow');
      await T.size(...was);
      await T.click('#board-sloth-pla-2298');
      assert.deepEqual(await details(T), ['Rename Members tab', [], []]);
      assert.ok((await T.text('#board-details')).includes('No chats yet.') && (await T.text('#board-details')).includes('None opened yet.'), 'an empty part says so');
    } finally {
      await T.size(...was);
      await T.js(`Board.toggle(false)`);
      T.wc.ipc.removeHandler('bridge');
    }
  });

  step('W46 Tasks: Needs you only and search narrow the list; archived tasks stay hidden until Show archived (N)', async () => {
    fakeBridge(T);
    try {
      await T.js(`setLayout({ ...S.layout, sideOpen: false }); Board.toggle(true)`);
      await T.until('the tasks', `!!document.querySelector('#board-sloth-pla-2215')`);
      assert.deepEqual(await moreMenu(T), [['archived', 'inventory_2Show archived (1)', 'false'], ['progress', 'timelineProgress per task', null], ['refresh', 'refreshRefreshCtrl+R', null]],
        'Show archived, Progress per task and Refresh (Ctrl+R) in the ⋮ menu');
      await T.key('Escape');
      await T.until('the menu closed', `!document.querySelector('${MORE}')`);
      await T.click('#board-mine');
      assert.deepEqual(await ids(T), ['2244', '2230'], 'Needs you only keeps the waiting tasks');
      await T.click('#board-mine');
      await search(T, 'login');
      assert.deepEqual([await ids(T), (await details(T))[0]], [['2215'], 'Login page'], 'search finds by title and shows the task it found');
      await search(T, 'beaver');
      assert.deepEqual(await ids(T), ['2215'], 'and by a chat\'s name');
      await search(T, 'nothing like this');
      assert.deepEqual(await T.js(`return [document.querySelector('#board-list').textContent, document.querySelector('#board-details').getClientRects().length]`), ['No tasks here.', 0]);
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
