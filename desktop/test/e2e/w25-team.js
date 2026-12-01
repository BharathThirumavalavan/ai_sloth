// W25: Chat (the steps) and Team are two parts of the side bar, each with its own icon and its own list. The Team part lists the agents,
// each with a dot: a running one green and blinking (not with reduced motion), an idle one a hollow ring, a stopped one red; a click
// opens that agent's terminal (as before). At its top an "N agents" chip opens a small box listing each agent and what it is doing.
// The stand-in for the agents' states is the file the fake herdr reads (states.json), as the older tests do.
module.exports = (step, T) => {
  const { assert, fs, path, fx } = T;
  const SF = path.join(fx.hcDir, 'states.json');
  const states = (change) => fs.writeFileSync(SF, JSON.stringify({ ...JSON.parse(fs.readFileSync(SF)), ...change }));
  const stop = (role) => { const st = JSON.parse(fs.readFileSync(SF)); delete st[role]; fs.writeFileSync(SF, JSON.stringify(st)); };  // its terminal gone: stopped
  const dot = (role) => T.js(`const d = document.querySelector('#grp-team .card[data-role="${role}"]:not(.smith) .dot-only'); const c = getComputedStyle(d); return [d.textContent, c.color, c.animationName]`);

  step('w25 one Chats icon holds the steps and the team: the steps with your and the agent\'s sign-offs, then the members', async () => {
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('#activity [data-id="chat"], #activity [data-id="team"], #activity [data-id="steps"]')].map((b) => [b.dataset.id, b.getAttribute('aria-label').split(':')[0]])`), [['chat', 'Chats']], 'one Chats icon; no Steps or Team icon');
    await T.openTab('chat');
    assert.equal(await T.text('#side-name'), 'Chats');
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('#side-scroll .group')].filter((g) => g.getClientRects().length).map((g) => g.dataset.group)`), ['steps', 'team'], 'the Chats part: the steps, then the team');
    assert.deepEqual(await T.js(`const s = document.querySelector('.group[data-group="steps"]'), list = document.querySelector('#grp-steps');
      return [s.querySelector('.fold-name').textContent, !!s.querySelector(':scope > .pane-body').contains(list), list.querySelectorAll('li').length === S.st.stages.length, ['You', 'Agent'].every((w) => list.textContent.includes(w)), document.querySelector('#view-chat').getClientRects().length > 0]`),
    ['Steps', true, true, true, true], 'the steps as a section of the shared side bar layout, every stage with both sign-offs, and the chat\'s tab in front');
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
    await T.until('the dots follow the states', `(() => { const b = document.querySelector('#grp-team .card[data-role="builder"]:not(.smith) .dot-only'), c = document.querySelector('#grp-team .card[data-role="coordinator"]:not(.smith) .dot-only'), t = document.querySelector('#grp-team .card[data-role="tester"]:not(.smith) .dot-only'); return !!b && !!c && !!t && getComputedStyle(b).color === 'rgb(255, 178, 187)' && c.textContent === '●' && t.textContent === '○'; })()`, 15000);
    const [working, idle, stopped] = [await dot('coordinator'), await dot('tester'), await dot('builder')];
    assert.deepEqual([working[0], working[1], working[2]], ['●', 'rgb(82, 223, 154)', 'agent-blink'], 'running: a green dot that blinks');
    assert.deepEqual([idle[0], idle[2]], ['○', 'none'], 'idle: a hollow ring, still');
    assert.deepEqual([stopped[0], stopped[1], stopped[2]], ['●', 'rgb(255, 178, 187)', 'none'], 'stopped: a red dot, still');
    await T.shot('w25-team');
    // reduced motion: no blinking
    if (!T.wc.debugger.isAttached()) T.wc.debugger.attach('1.3');
    await T.wc.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    assert.equal((await dot('coordinator'))[2], 'none', 'with reduced motion the dot does not blink');
    await T.wc.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [] });
    states({ builder: 'idle' });  // its terminal back
  });

  step('w25 the chip at the chat\'s bottom names how many agents there are; a click lists each one and what it is doing, one line each; picking one opens its screen', async () => {
    const pop = `document.querySelector('[role=dialog][aria-label=Agents]')`;
    await T.js('return openShell()');  // a plain terminal in the panel is never an agent
    await T.js('Panel.toggle(false); return refreshTeam()');
    await T.js(`go('chat')`);  // a file left focused by an earlier part would take the focus back and close the box
    await T.until('the chat in front', `S.view === 'chat'`);
    await T.sleep(500);  // the chip is drawn again as the chat comes forward: a click on the one about to go is lost
    assert.equal(await T.text('#agents-chip'), 'groups3 agents', 'its icon, then the count');
    assert.deepEqual(await T.js(`const c = document.querySelector('#agents-chip'), r = c.getBoundingClientRect(), m = document.querySelector('#composer').getBoundingClientRect();
      return [!!c.closest('.page-actions [role=group]'), c.getClientRects().length > 0, !c.closest('.tab-bar, #titlebar'), r.bottom <= m.top && m.top - r.bottom <= 24]`), [true, true, true, true], 'floating at the chat\'s bottom in its own group pill, just above the message box, not on the top bar');
    const chip = await T.js(`const r = document.querySelector('#agents-chip').getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]`);
    T.mouseClick(...chip);
    await T.until('a click opens the box', `!!${pop} && document.getElementById('agents-chip').getAttribute('aria-expanded') === 'true'`);
    assert.equal(await T.js(`return ${pop}.getBoundingClientRect().bottom <= document.getElementById('agents-chip').getBoundingClientRect().top`), true, 'it opens upward from the chip');
    await T.js(`document.querySelector('#chat').scrollTop -= 40`);
    await T.sleep(300);
    assert.ok(await T.js(`return !!${pop}`), 'the chat scrolling under it, as it does while agents work, leaves it open');
    const lines = await T.js(`return [...${pop}.querySelectorAll('button[data-status]')].map((l) => [l.textContent, l.getClientRects()[0].height < 40])`);
    assert.deepEqual(lines.map(([text]) => ['Coordinator', 'Builder', 'Tester'].find((n) => text.startsWith(n))), ['Coordinator', 'Builder', 'Tester'], `every agent: ${JSON.stringify(lines)}`);
    assert.ok(lines.every(([, oneLine]) => oneLine), 'each fits one line');
    await T.shot('w25-agents-box');
    T.mouseClick(...chip);
    await T.until('a second click on the chip closes it', `!${pop} && document.getElementById('agents-chip').getAttribute('aria-expanded') === 'false'`);
    await T.sleep(400);
    assert.ok(await T.js(`return !${pop}`), 'and it stays closed');
    T.mouseClick(...chip);
    await T.until('a third click opens it again', `!!${pop}`);
    T.key('Escape');
    await T.until('Esc closes it', `!${pop}`);
    const bell = await T.js(`const b = document.querySelector('#bell'); if (!b.getClientRects().length) return null; const r = b.getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]`);
    if (bell && await T.js(`return !!waitingItems().length`)) {
      T.mouseClick(...bell);
      await T.until('the bell opens its box', `!!document.querySelector('#waiting')`);
      T.mouseClick(...bell);
      await T.until('the bell clicked again closes it', `!document.querySelector('#waiting') && document.querySelector('#bell').getAttribute('aria-expanded') === 'false'`);
    }
    await T.click('#agents-chip');
    await T.until('open again', `!!${pop}`);
    const [x, y] = await T.js(`const r = document.querySelector('.group[data-group="team"] .fold-name').getBoundingClientRect(); return [Math.round(r.left + 4), Math.round(r.top + r.height / 2)]`);
    T.mouseClick(x, y);
    await T.until('a click elsewhere closes it', `!${pop}`);
    await T.click('#agents-chip');
    await T.until('open once more', `!!${pop}`);
    await T.js(`[...${pop}.querySelectorAll('button')].find((b) => b.textContent.startsWith('Builder')).click()`);
    await T.until('picking the builder opens its screen and closes the box', `!${pop} && S.role === 'builder'`);
    await T.js(`return Promise.all([...document.querySelectorAll('#panel-tabs [data-panel^="term:"]')].map((b) => closeShell(b.dataset.panel.slice(5))))`);
  });

  step('w25 an agent picked from the chip opens its live terminal at once, the side bar staying open; each row has Open terminal and Show in side bar', async () => {
    const pop = `document.querySelector('[role=dialog][aria-label=Agents]')`, attach = path.join(fx.hcDir, 'attach.txt');
    const row = (name) => T.js(`const r = [...${pop}.querySelectorAll('button[data-status]')].find((b) => b.textContent.startsWith('${name}')).getBoundingClientRect(); return [Math.round(r.left + 20), Math.round(r.top + r.height / 2)]`);
    const openChip = async () => {
      await T.sleep(500);  // the chip is drawn again as the chat comes forward
      const r = await T.js(`const r = document.querySelector('#agents-chip').getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]`);
      T.mouseClick(...r);
      await T.until('the agents box', `!!${pop}`);
    };
    fs.writeFileSync(attach, 'TERMINAL OF THE COORDINATOR\r\n');
    await T.js(`go('chat'); showSidePart('team')`);
    await T.until('the chat, the Team part open', `S.view === 'chat' && S.layout.sideOpen && S.layout.activity === 'team'`);
    await openChip();
    // every frame from here on: is the side bar shown, is the session's facts panel shown
    await T.js(`window.__seen = []; const look = () => { __seen.push([document.querySelector('#side').getClientRects().length > 0, document.querySelector('#peek-info').getClientRects().length > 0]); if (!window.__seenStop) requestAnimationFrame(look); }; window.__seenStop = false; look();`);
    T.mouseClick(...await row('Coordinator'));
    await T.until('the coordinator\'s live terminal', `!${pop} && S.role === 'coordinator' && document.querySelector('#view-peek').classList.contains('term-live') && (document.querySelector('#peek-term')?.contentWindow.termText?.() || '').includes('TERMINAL OF THE COORDINATOR')`, 15000);
    await T.sleep(500);
    const seen = await T.js(`window.__seenStop = true; return __seen`);
    assert.ok(seen.length > 5 && seen.every(([side]) => side), `the side bar stays open on every frame: ${JSON.stringify(seen)}`);
    assert.ok(seen.every(([, info]) => !info), `no facts panel showing for a moment and vanishing as the terminal starts: ${JSON.stringify(seen)}`);
    await T.js(`hideSession('coordinator'); go('chat')`);
    await T.until('the chat again', `S.view === 'chat'`);
    await openChip();
    assert.deepEqual(await T.js(`return [...${pop}.querySelectorAll('[data-agent]')].map((r) => [...r.querySelectorAll('button[aria-label]:not([data-status])')].map((b) => [b.querySelector('.icon').textContent, b.getAttribute('aria-label')]))[0]`),
      [['terminal', 'Open the coordinator\'s terminal'], ['left_panel_open', 'Show the coordinator in the side bar']], 'each row: its two buttons, named for the agent');
    await T.shot('w25-agents-row-tools');
    await T.js(`${pop}.querySelector('[data-agent="Builder"] [aria-label="Open the builder\\'s terminal"]').click()`);
    await T.until('Open terminal: the builder\'s terminal in front, the box closed', `!${pop} && S.role === 'builder' && S.layout.groups.some((g) => g.active === 'session:builder')`, 15000);
    await T.js(`hideSession('builder'); go('chat'); toggleSide(false)`);
    await T.until('the chat, the side bar shut', `S.view === 'chat' && !S.layout.sideOpen`);
    await openChip();
    await T.js(`${pop}.querySelector('[data-agent="Tester"] [aria-label="Show the tester in the side bar"]').click()`);
    await T.until('Show in side bar: the Team part open, the tester\'s row picked', `!${pop} && S.layout.sideOpen && S.layout.activity === 'team' && document.activeElement?.matches('#grp-team .card[data-role="tester"]:not(.smith)')`);
    assert.equal(await T.js(`return S.view`), 'chat', 'no terminal opened: the chat stays in front');
    await T.shot('w25-agents-show-in-side');
    fs.rmSync(attach);
  });

  step('w25 the chip shows only on the chat and on a team member\'s page', async () => {
    const shown = () => T.js(`const c = document.querySelector('#agents-chip'); return !!c && c.getClientRects().length > 0`);
    await T.js(`hideSession('builder'); go('chat')`);
    await T.until('the chat focused', `S.view === 'chat'`);
    await T.js(`Settings.open()`);  // in the chat's own group, so the chat is out of sight
    await T.until('another tab, no session page: no chip', async () => !(await shown()));
    await T.js(`go('peek', { role: 'builder' })`);
    await T.until('a team member\'s page: the chip floating on it', `!!document.querySelector('[data-key="session:builder"][aria-selected="true"]')?.closest('.egroup')?.querySelector('.page-actions #agents-chip')?.getClientRects().length`);
    await T.js(`hideSession('builder'); go('chat')`);
    await T.until('the chat again: the chip floating on it', `!!document.querySelector('.egroup:has([data-key="chat"][aria-selected="true"]) .page-actions #agents-chip')?.getClientRects().length`);
  });

  step('w25 the Chats icon has the dot while someone works', async () => {
    assert.equal(await T.js(`return document.querySelector('#activity [data-badge="chat"]').children.length`), 1, 'someone is working');
  });
};
