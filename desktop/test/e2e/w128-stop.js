module.exports = (step, T) => {
  const { assert, fs, path, fx } = T;
  const S1 = T.SESSION, now = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const add = (file, ...rows) => fs.appendFileSync(path.join(fx.g, file), rows.map((r) => `${JSON.stringify(r)}\n`).join(''));
  const terminal = (state) => {
    const states = path.join(fx.hcDir, 'states.json');
    fs.writeFileSync(states, JSON.stringify({ ...JSON.parse(fs.readFileSync(states)), [S1]: state }));
    fs.writeFileSync(path.join(fx.hcDir, `${fx.issue}-${S1}.screen`), '');
  };
  const LOOK = `await new Promise((r) => setTimeout(r, 400)); const b = $('#send'), i = b.querySelector('.icon'), r = b.getBoundingClientRect(), at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { icon: i.textContent, filled: getComputedStyle(i).fontVariationSettings.includes('"FILL" 1'), label: b.getAttribute('aria-label'), tip: b.dataset.tip, on: !b.disabled,
      seen: r.left >= 0 && r.right <= $('#box').getBoundingClientRect().right && r.bottom <= innerHeight && b.contains(at), drawn: i.getBoundingClientRect().width === 20 }`;
  const STOP = { icon: 'stop', filled: true, label: 'Stop', tip: 'Stop', on: true, seen: true, drawn: true };
  const SEND = { icon: 'arrow_upward', filled: false, label: 'Send (Enter)', tip: 'Send (Enter)', on: true, seen: true, drawn: true };
  const type = (words) => T.js(`msg.value = ${JSON.stringify(words)}; msg.dispatchEvent(new Event('input')); return 1`);
  const escs = () => fx.calls().filter((c) => c[0] === 'keys' && c.at(-1) === 'esc').length;
  const works = async () => {
    terminal('working');
    await T.js('await refreshTeam(); return 1');
    await T.until('the session works', `openChat()?.state === 'working'`);
  };

  step('W128 while the session works and the box is empty, Send is Stop; words or a file make it Send again', async () => {
    await T.closeAllTabs();
    await T.openSession();
    terminal('idle');
    await T.js('await refreshTeam(); return 1');
    await T.until('the session is idle', `openChat()?.state === 'idle'`);
    await type('');
    assert.deepEqual(await T.js(LOOK), { ...SEND, on: false });
    await works();
    assert.deepEqual(await T.js(LOOK), STOP);
    await T.shot('w128-stop-dark');
    await type('one more thing');
    assert.deepEqual(await T.js(LOOK), SEND);
    await T.shot('w128-send-dark');
    await type('');
    assert.deepEqual(await T.js(LOOK), STOP);
    await T.js(`S.attachments = [{ name: 'a.txt', kind: 'file', frames: [] }]; paintTray(); return 1`);
    assert.equal((await T.js(LOOK)).label, SEND.label, 'a file waits to be sent');
    await T.js('S.attachments = []; paintTray(); return 1');
    await T.js(`Settings.applyTheme({ background: '#f8f9fa' }); return 1`);
    await T.sleep(400);
    await T.shot('w128-stop-light');
    await type('one more thing');
    await T.shot('w128-send-light');
    await type('');
    await T.js('Settings.applyTheme(); return 1');
    const win = T.wc.getOwnerBrowserWindow(), size = win.getContentSize();
    try {
      win.setContentSize(720, 640);
      await T.until('the window is narrow', 'innerWidth <= 720');
      await T.sleep(400);
      assert.deepEqual(await T.js(LOOK), STOP, 'whole in a narrow window');
      await T.shot('w128-stop-narrow');
    } finally { win.setContentSize(...size); }
  });

  step('W128 Stop presses Esc once; the chat says so, its steps close and nothing says it still works', async () => {
    await works();
    add('talk-sent.jsonl', { at: now(), text: 'work on this for a while', to: S1 });
    add('steps.jsonl', { role: S1, at: now(), turn: 'start' }, { role: S1, at: now(), id: 'w128-1', kind: 'command', what: 'Running the long tests', detail: '', state: 'running' });
    await T.until('its step runs', `liveList('${S1}')?.doing === 'Running the long tests'`, 15000);
    const before = escs();
    await T.js(`$('#send').focus(); return 1`);
    assert.equal(await T.js(`const b = $('#send'); b.click(); const off = b.disabled; b.click(); return off`), true, 'off at once');
    await T.until('Send again', `$('#send').getAttribute('aria-label') === 'Send (Enter)' && openChat().state === 'idle'`, 10000);
    assert.equal(escs() - before, 1, 'one Esc');
    assert.deepEqual(await T.js(`return [!!liveList('${S1}'), $('#working-text').textContent, document.querySelector('.isl-word').textContent, document.querySelectorAll('#items [data-step=running] [role=progressbar]').length]`),
      [false, '', 'Idle', 0]);
    assert.match(await T.js(`return [...document.querySelectorAll('#items .item.status')].at(-1).textContent`), /Build.*Stopped by you/);
    await T.js(`$('#chat').scrollTop = $('#chat').scrollHeight; return 1`);
    await T.sleep(400);
    await T.shot('w128-stopped');
    await type('and now this instead');
    assert.deepEqual(await T.js(LOOK), SEND, 'the next message can go at once');
    await type('');
  });

  step('W128 a session that asks something is not stopped: no key goes out and the reason is said', async () => {
    await works();
    const before = escs();
    terminal('blocked');
    await T.js(`$('#send').click(); return 1`);
    await T.until('the reason', `$('#status').textContent.includes('Not stopped: Build is waiting for your answer.')`, 8000);
    assert.equal(escs(), before);
    terminal('idle');
    await T.js(`status(''); await refreshTeam(); return 1`);
  });

  step('W128 the chat in its own window has the same Stop', async () => {
    const { windows } = require('../../main.js');
    await T.js(`const t = document.querySelector('#doc-head [data-key="chat"]'), dt = new DataTransfer();
      t.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
      t.dispatchEvent(new DragEvent('dragend', { bubbles: true, screenX: screenX + outerWidth + 240, screenY: screenY + 120, dataTransfer: dt })); return 1`);
    const torn = () => [...windows.values()].find((c) => c.torn);
    const inTorn = (code) => torn().win.webContents.executeJavaScript(`(async () => { ${code} })()`).catch(() => null);
    const tornUntil = (what, code) => T.until(what, async () => !!torn() && !!await inTorn(code), 15000);
    await tornUntil('its chat', `return S.chatWith === '${S1}' && !msg.disabled && !!S.team`);
    try {
      const before = escs();
      await works();
      await inTorn('await refreshTeam()');
      await tornUntil('Stop in the small window', `return $('#send').getAttribute('aria-label') === 'Stop' && !$('#send').disabled`);
      assert.deepEqual(await inTorn(LOOK), STOP);
      fs.writeFileSync(path.join(process.env.E2E_SHOTS || path.join(__dirname, '../shots'), 'w128-stop-own-window.png'), (await torn().win.webContents.capturePage()).toPNG());
      await inTorn(`$('#send').click()`);
      await tornUntil('Send again in the small window', `return $('#send').getAttribute('aria-label') === 'Send (Enter)'`);
      assert.equal(escs() - before, 1);
    } finally {
      torn().win.close();
      await T.until('the small window closed', () => !torn(), 8000);
    }
  });
};
