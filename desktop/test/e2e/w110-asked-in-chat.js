module.exports = (step, T) => {
  const { assert, fs, path, fx } = T;
  const CARD = '#card [data-dock-card]', S1 = T.SESSION, RULE = '─'.repeat(60);
  const screen = (words) => fs.writeFileSync(path.join(fx.hcDir, `${fx.issue}-${S1}.screen`), words);
  const state = (word) => { const f = path.join(fx.hcDir, 'states.json'); fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f)), [S1]: word })); };
  const asks = async (words, first) => {
    screen(words);
    state('blocked');
    await T.js('refreshTeam(); return 1');
    await T.until('the question as a card in the chat', `!document.querySelector('#card').hidden && document.querySelector('${CARD} [data-choice="1"]')?.textContent.includes(${JSON.stringify(first)})`, 15000);
  };
  const inside = (what, box) => T.js(`const b = document.querySelector('${box}').getBoundingClientRect(); return [...document.querySelectorAll('${what}')].every((e) => {
    const r = e.getBoundingClientRect(); return r.width > 0 && r.left >= b.left && r.right <= b.right && r.top >= 0 && r.bottom <= innerHeight; })`);

  step('W110 a question a session asks in its terminal is a card in its chat, answered there without opening the terminal', async () => {
    await T.closeAllTabs();
    await T.openSession();
    const before = fx.calls().length;
    await asks(`${RULE}\n Accessing workspace:\n /home/someone/project\n Is this a project you created or one you trust?\n\n ❯ No, exit\n   Yes, I trust this folder\n\n Enter to confirm · Esc to cancel\n`, 'No, exit');
    assert.match(await T.text(CARD), /asks you to choose.*\/home\/someone\/project.*one you trust\?.*2 Yes, I trust this folder/s);
    assert.equal(await T.text('#alerts'), '', 'nothing sends the user to the terminal');
    assert.ok(await inside(`${CARD} [data-choice]`, '#card'), 'every answer is on screen');
    assert.equal(fx.calls().length, before, 'nothing is answered for the user');
    await T.shot('w110-trust-in-chat');
    await T.sleep(800);
    await T.click(`${CARD} [data-choice="2"]`);
    await T.until('the keys that reach the answer', () => fx.calls().length > before, 15000);
    assert.deepEqual(fx.calls().at(-1), ['keys', `${fx.issue}-${S1}`, 'down', 'enter']);
    await T.until('the card gone', `document.querySelector('#card').hidden`, 15000);
  });

  step('W110 a permission asked there says what for, and a question without a list offers the keys it names', async () => {
    await asks('● Bash(npm install date-fns)\n  Do you want to proceed?\n  ❯ 1. Yes\n    2. Yes, and don\'t ask again for npm install\n    3. No\n', 'Yes');
    assert.match(await T.text(CARD), /asks permission.*npm install date-fns.*Do you want to proceed\?/s);
    await T.shot('w110-permission-in-chat');
    await asks(`${RULE}\n A notice to read\n ❯ Only one\n Enter to confirm · Esc to cancel\n`, 'Confirm');
    assert.match(await T.text(CARD), /A notice to read.*2 Cancel/s);
    await T.sleep(800);
    await T.click(`${CARD} [data-choice="2"]`);
    await T.until('Esc pressed', () => fx.calls().at(-1).at(-1) === 'esc', 15000);
  });

  step('W110 the message box has +, the working mode, the model in words and Send, whole in a narrow window too; + attaches files', async () => {
    const was = T.win.getContentSize();
    await T.until('the model and effort in words', `document.querySelector('#chat-tune').innerText.includes('Opus') && document.querySelector('#chat-tune').innerText.includes('High')`);
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('#box-tools button')].map((b) => b.id)`), ['attach', 'chat-mode', 'chat-tune', 'send']);
    try {
      for (const width of [1280, 760]) {
        await T.size(width, was[1]);
        assert.ok(await inside('#box-tools button', '#box'), `every button of the message box fits at ${width}`);
        await T.shot(`w110-message-box-${width}`);
      }
    } finally { await T.size(...was); }
    await T.click('#attach');
    await T.until('the menu', `!!document.querySelector('[role=menu][aria-label="Add to the message"]')`);
    await T.sleep(300);
    await T.shot('w110-add-menu');
    await T.js(`window.__picked = 0; document.querySelector('#file').click = () => { window.__picked++; }; document.querySelector('[role=menu] [data-value="files"]').click(); return 1`);
    assert.equal(await T.js(`delete document.querySelector('#file').click; return window.__picked`), 1, 'the file picker opens');
  });

  step('W110 the menu on a session in the side bar opens its Progress and its terminal, beside what right-click offers', async () => {
    const row = `#grp-chats [data-chat="${S1}"]`, items = `[...document.querySelectorAll('[role=menu][aria-label="Actions"] [role=menuitem]')]`;
    const pick = async (label) => {
      await T.until('the menu button of the open session, without pointing at it', `document.querySelector('${row} [data-row-menu]')?.getClientRects().length === 1`);
      assert.ok(await inside(`${row} [data-row-menu]`, '#grp-chats'), 'the button is not cut off');
      await T.click(`${row} [data-row-menu]`);
      await T.until('the menu', `${items}.length > 0`);
      await T.shot('w110-sidebar-menu');
      const labels = await T.js(`return ${items}.map((b) => b.querySelector('.truncate').textContent)`);
      assert.deepEqual([labels.slice(0, 2), labels.includes('Rename'), labels.includes('End session')], [['Progress', 'Terminal'], true, true]);
      await T.js(`${items}.find((b) => b.textContent.includes('${label}')).click(); return 1`);
    };
    await T.openSession();
    await pick('Progress');
    await T.until('Progress', `!document.querySelector('#progress-pane').hidden`);
    await T.js('await setPane(false); return 1');
    await pick('Terminal');
    await T.until('its terminal', `activeTab()?.key === 'session:${S1}'`);
    await T.closeAllTabs();
  });
};
