const { ipcMain } = require('electron');

module.exports = (step, T) => {
  const { assert, fs, path, fx } = T;
  const INBOX = path.join(fx.g, 'inbox.jsonl');
  const shown = (text) => `[...document.querySelectorAll('#items .note')].filter((n) => n.textContent.includes('${text}')).length`;
  const rowCount = () => fs.readFileSync(INBOX, 'utf8').split('\n').filter(Boolean).length;
  const now = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const itemOf = (row, n) => ({ ...row, type: 'note', msg: `n${n}`, title: row.text.split('\n')[0], body: row.text.split('\n').slice(1).join('\n'), heading: false, q: 0, files: [] });
  const rowOf = (text) => ({ at: now(), from: 'chat1', kind: 'info', report: null, text });
  const save = (row) => fs.appendFileSync(INBOX, `${JSON.stringify(row)}\n`);

  step('W99 A reply handed over shows before the file is read, and stays one reply with one notice after it', async () => {
    await T.openTab('chat');
    await T.js(`window.__told = 0; const real = Statusbar.desktop; Statusbar.desktop = (n) => { if (/Handed over/.test(n.title + n.body)) window.__told++; return real(n); }; window.__realTell = real; document.hasFocus = () => false; return 1`);
    try {
      const row = rowOf('Handed over reply\nIt came straight here.'), n = rowCount() + 1;
      T.wc.send('said', itemOf(row, n));
      await T.until('it shows with nothing in the file yet', `${shown('Handed over reply')} === 1`, 2000);
      save(row);
      await T.until('the file is read', `S.st.stamp !== undefined && S.st.items.some((it) => it.msg === 'n${n}' && Array.isArray(it.files) && 'asked' in it)`, 8000);
      await T.sleep(1500);
      assert.deepEqual(await T.js(`return [${shown('Handed over reply')}, window.__told]`), [1, 1]);
    } finally {
      await T.js(`Statusbar.desktop = window.__realTell; delete document.hasFocus; S.unread = 0; paintChatBadge(); return 1`);
    }
  });

  step('W99 A reply that is not handed over still shows, and a quiet moment changes nothing', async () => {
    const before = await T.js(`return document.querySelectorAll('#items .item').length`);
    await T.sleep(600);
    assert.equal(await T.js(`return document.querySelectorAll('#items .item').length`), before);
    save(rowOf('Only in the file'));
    await T.until('the file alone is enough', `${shown('Only in the file')} === 1`, 8000);
  });

  step('W99 An answer asked for before the reply does not take the reply away', async () => {
    const row = rowOf('Raced reply'), n = rowCount() + 1, real = ipcMain._invokeHandlers.get('bridge');
    let answered, release, held = false;
    const early = new Promise((r) => { answered = r; }), gate = new Promise((r) => { release = r; });
    T.wc.ipc.handle('bridge', async (e, cmd, args) => {
      const answer = await real(e, cmd, args);
      if (cmd === 'state' && !held) { held = true; answered(); await gate; }
      return answer;
    });
    try {
      await T.js(`window.__asked = refreshState(true).then(() => { window.__done = true; }); return 1`);
      await early;
      save(row);
      await T.js(`drawSaid(${JSON.stringify(itemOf(row, n))}); window.__seen = [${shown('Raced reply')}];
        window.__watch = new MutationObserver(() => __seen.push(${shown('Raced reply')})); __watch.observe(document.querySelector('#items'), { childList: true }); return 1`);
      release();
      await T.until('the early question is answered', `window.__done === true`, 8000);
      await T.sleep(500);
      assert.deepEqual(await T.js(`__watch.disconnect(); return [Math.min(...__seen), Math.max(...__seen)]`), [1, 1]);
    } finally {
      release();
      T.wc.ipc.removeHandler('bridge');
    }
  });
};
