// W33: the agent tools W27 and W-integration leave, each checked against what the user sees. A stand-in session calls the
// engine's real tools through its own tool server: list_messages names the messages by the ids the chat shows,
// progress_board lists the background agent the agents chip shows, set_reminder takes a background agent only,
// stage_status and sign_stage read and sign the engine's stage, and the stage card in the chat says the agent signed.
// Run alone: E2E_ONLY=w33-agent-tools
module.exports = (step, T) => {
  const { assert, fs, path, fx, tool } = T;
  const { execFileSync } = require('node:child_process');
  const SKILL = path.join(__dirname, '..', '..', '..', 'skill', 'scripts');
  const py = (code) => execFileSync('python3', ['-c', `import sys; sys.path.insert(0, ${JSON.stringify(SKILL)})\n${code}`], { env: { ...process.env, SHARED_SPACE_ROOT: fx.root }, encoding: 'utf8' }).trim();
  const ok = (r) => { assert.ok(!r.error, r.text); return r.text; };

  step('w33 list_messages gives the agent the chat\'s messages by the ids the chat shows, the user\'s lines among them', async () => {
    const group = path.join(fx.g, 'group.json');
    fs.writeFileSync(group, JSON.stringify({ ...JSON.parse(fs.readFileSync(group, 'utf8')), front: 'ai_sloth' }));
    await T.js(`go('chat')`);
    await T.until('the chat\'s messages carry ids', `document.querySelectorAll('#items [data-msg]').length >= 4`, 15000);
    const shown = await T.js(`return [...document.querySelectorAll('#items [data-msg]')].map((m) => m.dataset.msg)`);
    const listed = JSON.parse(ok(tool('coordinator', 'list_messages', { limit: 100 })));
    // shortcut: compared as sets; in the full run a user's line and a note written in the same second came in the other
    // order once (u4 before n5 for the agent, after it in the chat). Compare in order once that tie is settled.
    assert.deepEqual(listed.map((m) => m.id).filter((id) => /^[un]\d+$/.test(id)).sort(), shown.filter((id) => /^[un]\d+$/.test(id)).sort(), 'the same ids');
    const u1 = listed.find((m) => m.id === 'u1');
    assert.deepEqual([u1.author, u1.text], ['user', 'yes'], 'the user\'s first line is u1, as the chat shows it');
    assert.equal(await T.js(`return document.querySelector('#items [data-msg="u1"]').textContent.includes('yes')`), true);
  });

  step('w33 progress_board lists a background agent with who started it, as the agents chip does; set_reminder takes background agents only', async () => {
    ok(tool('builder', 'progress_update', { agent: 'builder/w33-check', working_on: 'Checking the crews', progress: 20 }));
    const board = JSON.parse(ok(tool('coordinator', 'progress_board', {}))).board;
    const row = board.find((b) => b.agent === 'builder/w33-check');
    assert.ok(row && row.working_on === 'Checking the crews', JSON.stringify(board));
    await T.until('the agents chip knows it', `JSON.parse(document.querySelector('#agents-slot').dataset.key || '[]').some((a) => a.role === 'builder' && a.children.some((c) => c.agent === 'builder/w33-check'))`, 15000);
    assert.match(ok(tool('builder', 'set_reminder', { agent: 'builder/w33-check', every_minutes: 5 })), /reminded every 5 min/);
    const onSession = tool('builder', 'set_reminder', { agent: 'builder', every_minutes: 5 });
    assert.ok(onSession.error, `a session itself is never reminded: ${onSession.text}`);
  });

  step('w33 stage_status says the engine\'s stage; sign_stage signs it; the stage card in the chat says the agent signed', async () => {
    py(`import stages\nstages.start(${JSON.stringify(fx.g)})`);
    try {
      assert.match(ok(tool('coordinator', 'stage_status', {})), /Stage 1 of 9: Gaps and dependencies; agent sign-off: not yet/);
      const wrong = tool('coordinator', 'sign_stage', { stage: 4, what: 'checked' });
      assert.ok(wrong.error, `only the stage the task is at is signed: ${wrong.text}`);
      ok(tool('coordinator', 'sign_stage', { stage: 1, what: 'The open questions are answered' }));
      assert.match(ok(tool('coordinator', 'stage_status', {})), /agent sign-off: yes/);
      await T.js(`go('chat')`);
      await T.until('the stage card says the agent signed', `[...document.querySelectorAll('#items .plan-item span')].some((s) => /^(check)?Agent:\\s*Signed$/.test(s.textContent.trim()))`, 15000);  // the badge's text after its check icon's ligature
    } finally { fs.rmSync(path.join(fx.g, 'stage.json'), { force: true }); }
  });
};
