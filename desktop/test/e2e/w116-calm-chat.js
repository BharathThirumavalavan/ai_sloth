module.exports = (step, T) => {
  const { assert, fs, path, fx } = T;
  const S1 = T.SESSION, PROMPT = '● Bash(npm test)\n  Do you want to proceed?\n  ❯ 1. Yes\n    2. No\n', WORKING = '✻ Working… (esc to interrupt)\n';
  const terminal = (state, screen) => {
    const states = path.join(fx.hcDir, 'states.json');
    fs.writeFileSync(path.join(fx.hcDir, `${fx.issue}-${S1}.screen`), screen);
    fs.writeFileSync(states, JSON.stringify({ ...JSON.parse(fs.readFileSync(states)), [S1]: state }));
  };
  const call = (i, line) => ({ type: 'activity', from: S1, at: `2026-12-29T05:${19 + i}:00Z`, id: `c-${i}`, kind: 'permission', line, opens: null, points_to: null });
  const CALLS = [call(0, 'mcp__linear__DescribeEntityTypes `{"types": ["Issue"]}` requested: Allowed for this task'),
    call(1, 'mcp__linear__RetrieveEntities `{"id": "QA-1"}`: Allowed for this task'), call(2, 'mcp__linear__RetrieveEntities `{"id": "QA-2"}`: Allowed for this task')];
  const show = (calls) => T.js(`S.st.items = [...S.st.items.filter((i) => i.type !== 'calls'), ${JSON.stringify({ type: 'calls', from: S1, at: CALLS[0].at, id: 'c-0', calls })}]; paintItems(); return 1`);
  const FOLD = `document.querySelector('#items .item.calls details')`;

  step('W116 a question the terminal shows for a moment never becomes a card; one that stays does', async () => {
    await T.closeAllTabs();
    await T.openSession();
    terminal('working', WORKING);
    await T.js('await refreshTeam(); return 1');
    await T.until('the session works', `openChat()?.state === 'working'`);
    await T.js(`window.w116 = []; const look = () => { if (!document.querySelector('#card').hidden) window.w116.push('card'); if (rolesAtPrompt().length) window.w116.push('waiting'); };
      window.w116seen = new MutationObserver(look); window.w116seen.observe(document.body, { subtree: true, childList: true, attributes: true }); return 1`);
    for (let i = 0; i < 3; i++) {
      terminal('blocked', PROMPT);
      await T.js('await refreshTeam(); return 1');
      await T.sleep(300);
      terminal('working', WORKING);
      await T.js('await refreshTeam(); return 1');
    }
    await T.sleep(1500);
    assert.deepEqual(await T.js('window.w116seen.disconnect(); return [...new Set(window.w116)]'), [], 'no card and no waiting mark came and went');
    terminal('blocked', PROMPT);
    await T.js('await refreshTeam(); return 1');
    await T.until('the question that stays, as a card', `!!document.querySelector('#card [data-dock-card] [data-choice="1"]')`, 10000);
    await T.shot('w116-question-that-stays');
    terminal('working', WORKING);
    await T.js('await refreshTeam(); return 1');
    await T.until('the card gone', `document.querySelector('#card').hidden`);
  });

  step('W116 allowed tool calls in a row are one line that opens to each call and stays open when one is added', async () => {
    await show(CALLS.slice(0, 2));
    assert.deepEqual(await T.js(`const f = ${FOLD}; return [f.open, f.querySelector('[data-calls-title]').textContent, f.querySelector('[data-role]').textContent.includes('Allowed for this task')]`),
      [false, 'Linear: 2 tool calls', true]);
    await T.js(`${FOLD}.scrollIntoView({ block: 'center' }); return 1`);
    await T.shot('w116-calls-folded');
    await T.js(`${FOLD}.querySelector('summary').click(); return 1`);
    await show(CALLS);
    assert.deepEqual(await T.js(`const f = ${FOLD}; return [f.open, f.querySelector('[data-calls-title]').textContent, f.querySelectorAll('[data-activity]').length]`), [true, 'Linear: 3 tool calls', 3]);
    assert.ok(await T.js(`const f = ${FOLD}; return f.scrollWidth <= f.clientWidth && document.querySelector('#chat').scrollWidth <= document.querySelector('#chat').clientWidth`), 'nothing scrolls sideways');
    await T.js(`${FOLD}.scrollIntoView({ block: 'center' }); return 1`);
    await T.shot('w116-calls-open');
  });

  step('W116 the message you jump to gets a tint in its own shape, not a box around its row', async () => {
    await T.js(`goToMessage('u1'); return 1`);
    const look = await T.js(`const row = document.querySelector('#items [data-msg="u1"]'), bubble = row.querySelector('.bubble'), tint = getComputedStyle(bubble, '::after');
      return { outline: getComputedStyle(row).outlineStyle, content: tint.content, tint: tint.borderRadius, bubble: getComputedStyle(bubble).borderRadius, width: tint.width, of: getComputedStyle(bubble).width }`);
    assert.deepEqual([look.outline, look.content, look.tint, look.width], ['none', '""', look.bubble, look.of]);
    await T.sleep(500);
    await T.shot('w116-jumped-to');
  });
};
