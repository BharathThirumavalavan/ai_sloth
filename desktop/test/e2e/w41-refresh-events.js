module.exports = (step, T) => {
  const { assert, fs, path } = T;
  const hidden = (on) => T.js(`Object.defineProperty(document, 'hidden', { configurable: true, get: () => ${on} }); dispatchEvent(new Event('visibilitychange'))`);
  const count = () => T.js(`return window.__w41`);

  step('w41 a hidden window refreshes nothing on a change, and on coming back refreshes the changed view once', async () => {
    const FILE = path.join(await T.js(`return S.info.folder`), 'comments.jsonl');
    await T.js(`window.__w41 = 0; const was = refreshComments; window.__w41Was = was; refreshComments = (...a) => { window.__w41++; return was(...a); }`);
    await hidden(true);
    fs.writeFileSync(FILE, fs.existsSync(FILE) ? fs.readFileSync(FILE) : '');
    await T.sleep(1800);
    assert.equal(await count(), 0, 'nothing runs while hidden');
    assert.ok((await T.js(`return S.router.due()`)).includes('comments'), 'marked due instead');
    await hidden(false);
    await T.until('the comments refresh ran', `window.__w41 >= 1`, 3000);
    await T.js(`dispatchEvent(new Event('focus'))`);
    await T.sleep(1500);
    assert.equal(await count(), 1, 'once, not again on focus');
    await T.js(`delete document.hidden; refreshComments = window.__w41Was`);
  });
};
