module.exports = (step, T) => {
  const { assert, fs, path, fx, tool } = T;
  const ok = (r) => { assert.ok(!r.error, r.text); return r.text; };

  step('w33 list_messages gives the agent the chat\'s messages by the ids the chat shows, the user\'s lines among them', async () => {
    const group = path.join(fx.g, 'group.json');
    fs.writeFileSync(group, JSON.stringify({ ...JSON.parse(fs.readFileSync(group, 'utf8')), front: 'ai_sloth' }));
    await T.js(`go('chat')`);
    await T.until('the chat\'s messages carry ids', `document.querySelectorAll('#items [data-msg]').length >= 4`, 15000);
    const shown = await T.js(`return [...document.querySelectorAll('#items [data-msg]')].map((m) => m.dataset.msg)`);
    const listed = JSON.parse(ok(tool(T.SESSION, 'list_messages', { limit: 100 })));
    assert.deepEqual(listed.map((m) => m.id).filter((id) => /^[un]\d+$/.test(id)).sort(), shown.filter((id) => /^[un]\d+$/.test(id)).sort(), 'the same ids');
    const u1 = listed.find((m) => m.id === 'u1');
    assert.deepEqual([u1.author, u1.text], ['user', 'yes'], 'the user\'s first line is u1, as the chat shows it');
    assert.equal(await T.js(`return document.querySelector('#items [data-msg="u1"]').textContent.includes('yes')`), true);
  });

  step('w33 progress_board lists a background agent with who started it; set_reminder takes background agents only', async () => {
    const S1 = T.SESSION;
    ok(tool(S1, 'progress_update', { agent: `${S1}/w33-check`, working_on: 'Checking the crews', progress: 20 }));
    const board = JSON.parse(ok(tool(S1, 'progress_board', {}))).board;
    const row = board.find((b) => b.agent === `${S1}/w33-check`);
    assert.ok(row && row.working_on === 'Checking the crews', JSON.stringify(board));
    assert.match(ok(tool(S1, 'set_reminder', { agent: `${S1}/w33-check`, every_minutes: 5 })), /reminded every 5 min/);
    const onSession = tool(S1, 'set_reminder', { agent: S1, every_minutes: 5 });
    assert.ok(onSession.error, `a session itself is never reminded: ${onSession.text}`);
  });
};
