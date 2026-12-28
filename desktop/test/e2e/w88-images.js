module.exports = (step, T) => {
  const { assert, fs, path, fx } = T;
  const SHOWN = `(() => { const i = document.querySelector('.egroup.focus [data-image-tab]'); return !!i && !i.closest('[hidden]') && i.naturalWidth > 0; })()`;
  const NOTE = `[...document.querySelectorAll('#items .note')].find((n) => n.textContent.includes('The new logo'))`;
  const CHIP = `${NOTE}?.querySelector('[data-sources] [data-kind="path"]')`;

  step('w88 a PNG clicked in the Files tree opens as a picture in its tab', async () => {
    fs.copyFileSync(path.join(__dirname, '..', '..', 'icon.png'), path.join(fx.repo, 'w88-logo.png'));
    await T.closeAllTabs();
    await T.js(`dispatchEvent(new Event('focus'))`);
    await T.until('the PNG listed', `!!document.querySelector('#grp-files .ft-file[data-path="w88-logo.png"]')`, 10000);
    await T.js(`document.querySelector('#grp-files .ft-file[data-path="w88-logo.png"]').click()`);
    await T.until('the picture shows in the tab', SHOWN, 10000);
    assert.equal(await T.js(`return activeTab().key`), 'file:w88-logo.png');
    await T.shot('w88-png-open-in-a-tab');
  });

  step('w88 a PNG path chip in a chat reply opens the same picture', async () => {
    await T.closeAllTabs();
    await T.openSession();
    const text = ['The new logo', 'It replaces the old one.', '**Sources**', '- w88-logo.png:1'].join('\n');
    fs.appendFileSync(path.join(fx.g, 'inbox.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), from: T.SESSION, kind: 'info', text, by: 'test' })}\n`);
    await T.js(`document.querySelector('#doc-head [data-tab-kind="chat"]')?.click()`);
    await T.until('the path chip in the Sources row', `!!${CHIP}`, 20000);
    await T.js(`${CHIP}.click()`);
    await T.until('the picture shows in the tab', SHOWN, 10000);
    await T.shot('w88-png-from-chat-chip');
  });
};
