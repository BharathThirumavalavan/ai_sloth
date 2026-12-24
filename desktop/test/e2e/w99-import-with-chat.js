const assert = require('node:assert/strict');
const { ipcMain } = require('electron');

module.exports = (step, T) => {
  step('W99 Import with a chat starts a setup session with the request already written, for the user to change and send (screen only, fake bridge)', async () => {
    const real = ipcMain._invokeHandlers.get('bridge'), asked = [];
    T.wc.ipc.removeHandler('bridge');
    T.wc.ipc.handle('bridge', (e, cmd, args) => {
      if (cmd !== 'helper_new') return real(e, cmd, args);
      asked.push(args.type);
      return { ok: true, name: 'chat1' };
    });
    try {
      await T.js(`msg.value = ''; await Settings.open('import')`);
      await T.until('the button', `!!document.querySelector('[data-import-chat]')`);
      await T.click('[data-import-chat]');
      await T.until('the request is in the chat box', `S.chatWith === 'chat1' && msg.value.startsWith('Show me what I can bring over')`);
      assert.deepEqual(asked, ['setup']);
      await T.shot('w99-import-chat');
    } finally {
      T.wc.ipc.removeHandler('bridge');
      await T.js(`msg.value = ''`);
    }
  });
};
