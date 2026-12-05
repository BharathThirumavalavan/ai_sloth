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

  step('w41 Linear focus refresh waits for its cool-down; a failed refresh says why and Refresh still works', async () => {
    const count = await T.js(`let tick = 0, calls = 0;
      const focus = Refresh.linear({ fetch: async () => { calls++; return { ok: true, timing: { focus_cooldown_seconds: 120, auto_refresh: { on: true } } }; }, now: () => tick });
      await focus.open(); tick = 119999; await focus.focus(); const before = calls;
      tick = 120000; await focus.focus(); focus.close(); return [before, calls]`);
    assert.deepEqual(count, [1, 2], 'focus refreshes once after 120 seconds, with no interval refresh');
    const said = () => T.js(`return [document.querySelector('#status').textContent, document.querySelector('#status').className]`);
    const refresh = `document.querySelector('#status button[aria-label="Refresh"]')`;
    await T.js(`Board.toggle(true)`);
    await T.js(`Board.stopped({ ok: false, status: 'Linear answered 401.' })`);
    assert.deepEqual(await said(), ['Linear auto-refresh stopped: Linear answered 401. Refresh', 'bad'], 'it says why focus refresh stopped and offers Refresh');
    await T.js(`${refresh}.click()`);
    await T.until('the Refresh fetched and said the outcome', `/^✗ /.test(document.querySelector('#status').textContent)`, 10000);
    await T.js(`Board.toggle(false); Board.stopped({ ok: false, status: 'Linear answered 500.' })`);
    await T.js(`${refresh}.click()`);
    await T.until('with the board closed, Refresh opens it, which fetches', `!document.querySelector('#board').hidden && /^✗ /.test(document.querySelector('#status').textContent)`, 10000);
    await T.js(`Board.toggle(false)`);
  });
};
