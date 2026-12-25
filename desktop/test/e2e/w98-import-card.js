const assert = require('node:assert/strict');
const { ipcMain } = require('electron');

module.exports = (step, T) => {
  step('W98 an import card lists each thing on a row of its own, and one click on a choice answers it (screen only, fake bridge)', async () => {
    const real = ipcMain._invokeHandlers.get('bridge'), asked = [], pick = (n) => `#card [data-dock-card] [data-pick="${n}"]`;
    const card = { id: 'a1', kind: 'setup_import', title: 'Bring over 2 items from your own Claude Code?', by: 'agent:chat1', answer: null, about: 'All of it in words', why: 'You asked for them',
      options: ['For this task only', 'For every task', 'Do not import'], changes: ['one', 'two', 'three'],
      body: { items: [], rows: [{ kind: 'servers', name: 'issues', about: 'connects to https://issues.example' }, { kind: 'skills', name: 'meeting-notes', about: '' }] } };
    T.wc.ipc.removeHandler('bridge');
    T.wc.ipc.handle('bridge', (e, cmd, args) => {
      if (cmd === 'ask_cards') return { ok: true, cards: asked.length ? [] : [card] };
      if (cmd !== 'ask_answer') return real(e, cmd, args);
      asked.push(args);
      return { ok: true, said: 'Answered' };
    });
    try {
      await T.openSession();
      await T.js(`reloadDock(); await refreshState(true)`);
      await T.until('the card', `!!document.querySelector('${pick(2)}')`);
      assert.deepEqual(await T.js(`return [...document.querySelectorAll('#card li')].map((li) => [...li.querySelectorAll('div > span, [data-role]')].map((s) => s.textContent))`),
        [['issues', 'connects to https://issues.example', 'MCP server'], ['meeting-notes', 'Skill']]);
      assert.deepEqual(await T.js(`return [...document.querySelectorAll('#card [data-pick]')].map((b) => b.textContent)`), [card.options[2], card.options[0], card.options[1]]);
      const [box, no, all] = await T.boxes(['#card', pick(3), pick(2)]);
      assert.ok(no[0] >= box[0] && all[2] <= box[2] && all[3] <= box[3], 'the choices sit inside the card');
      await T.shot('w98-import-card');
      await T.click(pick(2));
      await T.until('answered once', () => asked.length === 1);
      assert.deepEqual(asked[0], { card: 'a1', option: 2, typed: '' });
    } finally {
      T.wc.ipc.removeHandler('bridge');
      await T.js(`reloadDock(); await refreshState(true)`);
    }
  });
};
