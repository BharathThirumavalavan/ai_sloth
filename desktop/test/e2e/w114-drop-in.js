module.exports = (step, T) => {
  const { assert, fs, path, fx } = T, os = require('node:os');
  const reset = () => T.js(`setLayout(Layout.layoutOf({ groups: [{ id: 'g1', tabs: [CHAT_TAB] }] }, { activity: 'code', sideOpen: true })); return 1`);
  const placeOf = (sel, fx_ = 0.5, fy = 0.5) => T.js(`const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.left + r.width * ${fx_}, r.top + r.height * ${fy}]`);
  async function dropFiles(files, at, during = async () => {}) {
    const dbg = T.wc.debugger, [x, y] = await at, data = { items: [], files, dragOperationsMask: 1 };
    if (!dbg.isAttached()) dbg.attach('1.3');
    try {
      for (const type of ['dragEnter', 'dragOver']) await dbg.sendCommand('Input.dispatchDragEvent', { type, x, y, data });
      await T.sleep(250);
      await during();
      await dbg.sendCommand('Input.dispatchDragEvent', { type: 'drop', x, y, data });
    } finally { dbg.detach(); }
  }
  const nothingLeft = `!document.querySelector('.drop-overlay, #grp-files [data-drop], #grp-files[data-drop]') && document.querySelector('#drop').hidden`;

  step('W114 a file dropped from outside: on the editor it opens and Ctrl+S saves the original, on a folder in Files it is copied there and asks before it replaces, on the chat it is attached', async () => {
    const out = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'w114-'))), note = path.join(out, 'w114-note.md'), dir = path.join(fx.repo, 'w114-dir');
    fs.writeFileSync(note, '# Dropped\nfirst line\n');
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'w114-note.md'), 'the old one\n');
    fs.writeFileSync(path.join(fx.repo, 'w114-in.txt'), 'inside\n');
    const key = `doc:${note}`;
    try {
      await T.openSession();
      await reset();
      await T.openTab('code');
      await T.js('S.filesTree.refresh(); return 1');
      await T.until('the folder in Files', `!!document.querySelector('#grp-files .ft-dir[data-path="w114-dir"]')`, 15000);

      await dropFiles([note], placeOf('#page-chat', 0.5, 0.3), async () => {
        assert.equal(await T.js(`return !document.querySelector('#drop').hidden && document.querySelector('#drop').innerText.includes('Drop to attach')`), true, 'over the chat it says it attaches');
        await T.shot('w114-chat');
      });
      await T.until('attached, no tab opened', `document.querySelector('#composer').innerText.includes('w114-note.md') && !Layout.groupOf(S.layout, ${JSON.stringify(key)}) && ${nothingLeft}`, 10000);

      await T.js(`openFile('w114-in.txt'); return 1`);
      await T.until('a file open in the editor', `D.code?.getModel()?.uri.path === '/w114-in.txt'`, 15000);
      await dropFiles([note], placeOf('.monaco-editor'), async () => {
        assert.equal(await T.js(`return !!document.querySelector('.drop-overlay') && document.querySelector('#drop').hidden`), true, 'over the editor it shows where the tab goes');
        await T.shot('w114-editor');
      });
      await T.until('open in a tab', `Tabs.active()?.key === ${JSON.stringify(key)} && document.querySelector('.fv-md h1, .fv-md h4, .fv-md strong')?.textContent === 'Dropped' && ${nothingLeft}`, 15000);
      assert.equal(await T.js(`return D.open.get('file:w114-in.txt').model.getValue()`), 'inside\n', 'no path is typed into the file under the pointer');
      await T.shot('w114-opened');
      await T.js(`[...document.querySelectorAll('[data-action="md-view"]')].find((b) => b.getClientRects().length).click(); return 1`);
      await T.until('its text in the editor', `D.code.getValue().startsWith('# Dropped')`, 8000);
      await T.js(`D.code.executeEdits('t', [{ range: new monaco.Range(2, 1, 2, 1), text: 'edited: ' }]); return 1`);
      await T.sleep(400);
      assert.equal(fs.readFileSync(note, 'utf8'), '# Dropped\nfirst line\n', 'not saved by itself');
      await T.js(`return save()`);
      assert.equal(fs.readFileSync(note, 'utf8'), '# Dropped\nedited: first line\n', 'the original file is saved');
      assert.equal(await T.js(`return isDirty(${JSON.stringify(key)})`), false);
      assert.deepEqual(await T.js(`return [await api.dropped.read(${JSON.stringify(path.join(out, 'other.md'))}, true), await api.dropped.save('/etc/hostname', 'x', null, true)]`), [null, null], 'only a file the user dropped in');

      await dropFiles([path.join(fx.repo, 'w114-in.txt')], placeOf('.monaco-editor'));
      await T.until('a file of the task opens as its own tab', `Tabs.active()?.key === 'file:w114-in.txt'`, 10000);

      await dropFiles([note], placeOf('#grp-files .ft-dir[data-path="w114-dir"]'), async () => {
        assert.equal(await T.js(`return document.querySelector('#grp-files .ft-dir[data-path="w114-dir"]').hasAttribute('data-drop')`), true, 'the folder is marked');
        await T.shot('w114-folder');
      });
      await T.until('it asks before it replaces', `[...document.querySelectorAll('dialog[open]')].some((d) => d.innerText.includes('Replace w114-note.md?'))`, 8000);
      await T.shot('w114-replace');
      assert.equal(fs.readFileSync(path.join(dir, 'w114-note.md'), 'utf8'), 'the old one\n', 'not replaced yet');
      await T.js(`[...document.querySelectorAll('dialog[open] button')].find((b) => b.textContent.trim() === 'Replace').click(); return 1`);
      await T.until('replaced', async () => fs.readFileSync(path.join(dir, 'w114-note.md'), 'utf8').includes('edited:'), 8000);
      await dropFiles([out], placeOf('#grp-files .ft-file[data-path="w114-in.txt"]'));
      await T.until('a folder is copied beside the file it was dropped on', async () => fs.existsSync(path.join(fx.repo, path.basename(out), 'w114-note.md')), 8000);
    } finally {
      await T.js(`for (const d of document.querySelectorAll('dialog[open]')) d.close(); for (const b of document.querySelectorAll('#composer [aria-label^="Remove"]')) b.click(); return 1`);
      await reset();
      for (const f of [out, dir, path.join(fx.repo, 'w114-in.txt'), path.join(fx.repo, path.basename(out))]) fs.rmSync(f, { recursive: true, force: true });
    }
  });
};
