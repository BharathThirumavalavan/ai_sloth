const assert = require('node:assert/strict');
const { ipcMain } = require('electron');

const ROW = '#view-settings [data-account]';
const BUTTON = `${ROW} [data-account-do]`;
const SIGNED_OUT = { ok: true, folder: '~/.config/ai_sloth/claude', proxy: false, signed_in: false, email: '', plan: '' };
const SIGNED_IN = { ...SIGNED_OUT, signed_in: true, email: 'ada@example.com', plan: 'max' };

module.exports = (step, T) => {
  step('W94 Settings › Connections shows ai_sloth\'s own account (screen only, fake bridge): signed out says what does not work and offers Sign in; the end of the sign-in terminal shows who is signed in; Sign out goes back; a session that cannot start offers Sign in; ccs and a fault are said in words', async () => {
    const real = ipcMain._invokeHandlers.get('bridge'), asked = [];
    let answer = SIGNED_OUT;
    T.wc.ipc.removeHandler('bridge');
    T.wc.ipc.handle('bridge', (e, cmd, args) => {
      if (cmd === 'helper_new') return { ok: false, signed_out: true, status: 'Not signed in' };
      if (!cmd.startsWith('account_')) return real(e, cmd, args);
      asked.push([cmd, args.action]);
      if (cmd === 'account_do' && args.action === 'sign_out') answer = SIGNED_OUT;
      return cmd === 'account_get' ? answer : { ok: true, status: 'Done' };
    });
    const rowSays = (words) => T.until(`the row says ${words}`, `document.querySelector('${ROW}')?.textContent.includes(${JSON.stringify(words)})`);
    const buttonSays = () => T.js(`return document.querySelector('${BUTTON}')?.textContent ?? null`);
    const endOfTerminal = () => T.js(`AccountRow.terminalEnded('run-claude-sign-in')`);
    try {
      await T.js(`await Settings.open('connections')`);
      await rowSays('Not signed in');
      await rowSays('cannot start a session until you sign in');
      assert.equal(await buttonSays(), 'Sign in');
      await T.shot('w94-account-signed-out');
      await T.click(BUTTON);
      await T.until('the sign-in asked for', () => asked.some(([cmd, action]) => cmd === 'account_do' && action === 'sign_in'));
      answer = SIGNED_IN;
      await endOfTerminal();
      await rowSays('ada@example.com');
      assert.equal(await buttonSays(), 'Sign out');
      await T.shot('w94-account-signed-in');
      const reads = asked.length;
      await T.js(`await Settings.open('appearance')`);
      await T.until('Appearance', `document.querySelector('#view-settings h1')?.textContent === 'Appearance'`);
      await T.js(`await Settings.open('connections')`);
      await rowSays('ada@example.com');
      assert.equal(asked.length, reads, 'coming back to the page starts no program');
      await T.click(BUTTON);
      await rowSays('Not signed in');
      await T.click('#view-settings [data-additions-add]');
      await T.until('the sign-in question', `!!document.querySelector('[data-yes]')`);
      await T.shot('w94-account-question');
      const signIns = () => asked.filter(([cmd, action]) => cmd === 'account_do' && action === 'sign_in').length, before = signIns();
      await T.click('[data-yes]');
      await T.until('the sign-in opened again', () => signIns() === before + 1);
      answer = { ...SIGNED_OUT, proxy: true };
      await endOfTerminal();
      await rowSays('Signed in through ccs');
      assert.equal(await buttonSays(), null);
      answer = { ok: false, status: 'The account could not be read: no claude' };
      await endOfTerminal();
      await rowSays('The account could not be read: no claude');
    } finally {
      T.wc.ipc.removeHandler('bridge');
    }
  });

  step('W94 the first chat in a folder asks whether Claude may work there (screen only, fake bridge): No starts nothing; Yes is kept and the chat starts', async () => {
    const real = ipcMain._invokeHandlers.get('bridge'), asked = [];
    let trusted = false;
    T.wc.ipc.removeHandler('bridge');
    T.wc.ipc.handle('bridge', (e, cmd, args) => {
      if (cmd !== 'helper_new' && cmd !== 'account_do') return real(e, cmd, args);
      asked.push(cmd === 'helper_new' ? cmd : args.action);
      if (cmd === 'account_do') trusted = true;
      return trusted ? { ok: true, name: 'chat9' } : { ok: false, untrusted: 'C:/work/new-shop', status: 'The chat did not start' };
    });
    const start = () => T.js(`window.trying = AccountRow.startChat({ type: 'setup' }).then((r) => { window.tried = r; }); return 1`);
    const question = `document.querySelector('[data-scm-dialog="folder-trust"]')`;
    try {
      await start();
      await T.until('the folder question', `!!${question}`);
      assert.equal(await T.js(`return ${question}.innerText.includes('C:/work/new-shop\\n\\nFiles here')`), true, 'the folder is on a line of its own');
      await T.shot('w94-folder-question');
      await T.js(`[...${question}.querySelectorAll('button')].find((b) => b.textContent === 'Cancel').click(); await window.trying`);
      assert.deepEqual([asked.splice(0), await T.js('return window.tried.ok')], [['helper_new'], false]);
      await T.until('the question gone', `!${question}`);
      await start();
      await T.until('the folder question again', `!!${question}`);
      await T.click('[data-scm-dialog="folder-trust"] [data-yes]');
      await T.js('await window.trying');
      assert.deepEqual([asked, await T.js('return window.tried.name')], [['helper_new', 'trust', 'helper_new'], 'chat9']);
    } finally {
      T.wc.ipc.removeHandler('bridge');
    }
  });

  step('W94 a session that does not start says so in a dialog with the reason, not only in the status bar', async () => {
    const said = `document.querySelector('[data-scm-dialog="not-started"]')`;
    await T.js(`AccountRow.notStarted({ ok: false, status: 'The chat did not start: chat1 could not be started. The program that runs the terminals did not start.' }); return 1`);
    await T.until('the dialog', `${said}?.innerText.includes('The session did not start') && ${said}.innerText.includes('runs the terminals')`);
    await T.sleep(400);
    await T.shot('w94-not-started');
    await T.js(`[...${said}.querySelectorAll('button')].find((b) => b.textContent === 'Close').click()`);
    await T.until('closed', `!${said}`);
  });
};
