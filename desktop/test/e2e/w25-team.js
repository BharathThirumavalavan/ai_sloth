module.exports = (step, T) => {
  const { assert, fs, path, fx } = T;
  const SF = path.join(fx.hcDir, 'states.json');
  const states = (change) => fs.writeFileSync(SF, JSON.stringify({ ...JSON.parse(fs.readFileSync(SF)), ...change }));
  const stop = (role) => { const st = JSON.parse(fs.readFileSync(SF)); delete st[role]; fs.writeFileSync(SF, JSON.stringify(st)); };
  const dot = (role) => T.js(`const d = document.querySelector('#grp-team .card[data-role="${role}"]:not(.smith) .dot-only'); const c = getComputedStyle(d); return [d.textContent, c.color, c.animationName]`);

  step('w25 one Chats icon holds the steps: a task with steps shows the steps list with the step now marked, no Team list', async () => {
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('#activity [data-id="chat"], #activity [data-id="team"], #activity [data-id="steps"]')].map((b) => [b.dataset.id, b.getAttribute('aria-label').split(':')[0]])`), [['chat', 'Chats']], 'one Chats icon; no Steps or Team icon');
    await T.openTab('chat');
    assert.equal(await T.text('#side-name'), 'Chats');
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('#side-scroll .group')].filter((g) => g.getClientRects().length).map((g) => g.dataset.group)`), ['steps'], 'the Chats part: the steps list replaces the team');
    assert.deepEqual(await T.js(`const s = document.querySelector('.group[data-group="steps"]'), list = document.querySelector('#grp-steps');
      return [s.querySelector('.fold-name').textContent, !!s.querySelector(':scope > .pane-body').contains(list), list.querySelectorAll('[role=listitem]').length === stepList().length, list.querySelectorAll('[aria-current=step]').length === 1, document.querySelector('#view-chat').getClientRects().length > 0]`),
    ['Steps', true, true, true, true], 'the steps as a section of the shared side bar layout, one row per step, the step now marked, and the chat\'s tab in front');
    await T.shot('w25-chat-steps');
    const tabs = () => T.js(`return [S.layout.groups.map((g) => [g.active, g.tabs.map((t) => t.key)]), document.querySelector('#view-chat').getClientRects().length > 0]`), before = await tabs();
    await T.openTab('code');
    assert.deepEqual(await tabs(), before, 'another sidebar tab leaves the tabs as they are, the chat open');
    await T.click('#step-chip');
    assert.equal(await T.js(`return S.layout.activity`), 'chat', 'the status bar\'s step opens Chat, where the steps are');
  });

  step('w25 a running agent has a green blinking dot, an idle one a hollow ring, a stopped one a red dot', async () => {
    states({ coordinator: 'working', tester: 'idle' });
    stop('builder');
    await T.openTab('chat');
    await T.js('return refreshTeam()');
    await T.until('the dots follow the states', `(() => { const b = document.querySelector('#grp-team .card[data-role="builder"]:not(.smith) .dot-only'), c = document.querySelector('#grp-team .card[data-role="coordinator"]:not(.smith) .dot-only'), t = document.querySelector('#grp-team .card[data-role="tester"]:not(.smith) .dot-only'); return !!b && !!c && !!t && getComputedStyle(b).color === 'rgb(255, 178, 187)' && c.textContent === '●' && t.textContent === '○'; })()`, 15000);
    const [working, idle, stopped] = [await dot('coordinator'), await dot('tester'), await dot('builder')];
    assert.deepEqual([working[0], working[1], working[2]], ['●', 'rgb(82, 223, 154)', 'agent-blink'], 'running: a green dot that blinks');
    assert.deepEqual([idle[0], idle[2]], ['○', 'none'], 'idle: a hollow ring, still');
    assert.deepEqual([stopped[0], stopped[1], stopped[2]], ['●', 'rgb(255, 178, 187)', 'none'], 'stopped: a red dot, still');
    await T.shot('w25-team');
    if (!T.wc.debugger.isAttached()) T.wc.debugger.attach('1.3');
    await T.wc.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    assert.equal((await dot('coordinator'))[2], 'none', 'with reduced motion the dot does not blink');
    await T.wc.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [] });
    states({ builder: 'idle' });
  });

  step('w25 a task with steps has no agents chip on any page; the step rows say each step and its state', async () => {
    const chip = () => T.js(`const c = document.querySelector('#agents-chip'); return !!c && c.getClientRects().length > 0`);
    await T.js('Panel.toggle(false); return refreshTeam()');
    await T.js(`go('chat')`);
    await T.until('the chat in front', `S.view === 'chat'`);
    await T.sleep(500);
    assert.equal(await chip(), false, 'no chip in the title bar');
    const [rows, want] = await T.js(`return [[...document.querySelectorAll('#grp-steps [data-step-state]')].map((r) => r.dataset.stepState), stepList().map((s) => s.state)]`);
    assert.deepEqual(rows, want, 'one row per step, in its state');
    await T.js(`Settings.open()`);
    await T.sleep(300);
    assert.equal(await chip(), false, 'nor on another tab');
    await T.js(`go('chat')`);
  });

  step('w25 a started step\'s row opens its session\'s live terminal at once, the side bar staying open', async () => {
    const attach = path.join(fx.hcDir, 'attach.txt');
    fs.writeFileSync(attach, 'TERMINAL OF THE STEP\r\n');
    await T.openTab('chat');
    await T.until('the chat, the Chats part open', `S.view === 'chat' && S.layout.sideOpen && S.layout.activity === 'chat'`);
    const role = await T.js(`return stepRole(stepList().find((s) => s.state === 'now').id)`);
    assert.ok(role, 'the step now has a session');
    await T.js(`window.__seen = []; const look = () => { __seen.push([document.querySelector('#side').getClientRects().length > 0, document.querySelector('#peek-info').getClientRects().length > 0]); if (!window.__seenStop) requestAnimationFrame(look); }; window.__seenStop = false; look();`);
    await T.click('#grp-steps [aria-current=step] > button');    await T.until('the step\'s live terminal', `S.role === ${JSON.stringify(role)} && document.querySelector('#view-peek').classList.contains('term-live') && (document.querySelector('#peek-term')?.contentWindow.termText?.() || '').includes('TERMINAL OF THE STEP')`, 15000);
    await T.sleep(500);
    const seen = await T.js(`window.__seenStop = true; return __seen`);
    assert.ok(seen.length > 5 && seen.every(([side]) => side), `the side bar stays open on every frame: ${JSON.stringify(seen)}`);
    assert.ok(seen.every(([, info]) => !info), `no facts panel showing for a moment and vanishing as the terminal starts: ${JSON.stringify(seen)}`);
    assert.equal(await T.js(`return document.querySelectorAll('#grp-steps button[data-step-state="off"]').length`), 0, 'a step not started is no button: it has no terminal yet');
    await T.js(`hideSession(${JSON.stringify(role)}); go('chat')`);
    fs.rmSync(attach);
  });

  step('w25 the Chats icon has the dot while someone works', async () => {
    assert.equal(await T.js(`return document.querySelector('#activity [data-badge="chat"]').children.length`), 1, 'someone is working');
  });
};
