// W14: a session's live terminal is an editor tab in the group it opens in; the panel holds the plain terminals.
// Shots at 1600x1000 and 1100x800: w14-panel.
module.exports = (step, T) => {
  const { fx, assert, fs, path } = T;
  const attach = (text) => fs.writeFileSync(path.join(fx.hcDir, 'attach.txt'), text);
  const rows = `(document.querySelector('#peek-term')?.contentWindow.termText?.() || '')`;
  const ctrlJ = async () => { await T.js('msg.focus()'); T.key('j', ['control']); };  // the keys on the window's page, not in a terminal
  const tabOf = (role) => `.egroup [data-key="session:${role}"]`;

  step('W14 ctrl+j opens and shuts the panel, which holds no session; a Team row opens that session\'s live terminal as a tab in the chat\'s group, filling the window; what is typed there goes to that session only', async () => {
    await T.until('the team', `!!document.querySelector('#grp-team .card[data-role="builder"]')`, 15000);
    await T.js('if (S.layout.panelOpen) Panel.toggle(false)');
    await ctrlJ();
    await T.until('ctrl+j opens the panel', `!document.querySelector('#panel').hidden && document.querySelector('#panel-toggle').getAttribute('aria-pressed') === 'true'`);
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('#panel-tabs .panel-tab')].map((t) => t.dataset.panel).filter((id) => !id.startsWith('term:') && id !== 'problems')`), [], 'no session in the panel');
    await ctrlJ();
    await T.until('ctrl+j shuts it', `document.querySelector('#panel').hidden && !S.layout.panelOpen`);

    attach('TERMINAL OF THE BUILDER\r\nthe run log is at https://example.com/run/77 now\r\n');
    T.screen('builder', '● Edit app/names.js\n  +9 −2\n');  // nothing asked: a question on its screen would bring the read screen and its card instead
    T.states({ builder: 'working' });
    await T.openTab('team');
    await T.click('#grp-team .card[data-role="builder"]:not(.smith)');
    await T.until('the builder\'s live terminal on its tab', `!!document.querySelector('${tabOf('builder')}[aria-selected="true"]') && document.querySelector('#view-peek').classList.contains('term-live') && ${rows}.includes('TERMINAL OF THE BUILDER')`, 15000);
    assert.deepEqual(await T.js(`return [document.querySelector('${tabOf('builder')} span:not(.icon)').textContent, document.querySelector('#peek-term').closest('#page-session') !== null, document.querySelector('#grp-team .card.current')?.dataset.role,
      document.querySelector('#view-chat').getClientRects().length > 0, document.querySelector('#panel').hidden, document.querySelectorAll('.egroup').length]`),
    ['Builder', true, 'builder', false, true, 1], 'its tab named Builder in the chat\'s own group, filling the window, its terminal on the page; the panel stays shut');
    const sent = fx.rows('talk-sent.jsonl').length;
    await T.until('the terminal has the keys', `document.activeElement === document.querySelector('#peek-term')`);
    for (const k of ['o', 'k', 'Enter']) T.key(k);
    await T.until('what is typed reaches the builder\'s session', `${rows}.includes('got:ok')`, 8000);
    assert.deepEqual([fx.rows('talk-sent.jsonl').length, await T.js('return msg.value')], [sent, ''], 'nothing went to the coordinator, nor into the chat\'s box');
  });

  step('W14 the panel\'s + opens a plain terminal in the task\'s folder straight from the pty host (no engine, not in the Team); Kill the terminal ends it', async () => {
    attach('A PLAIN SHELL\r\n');
    const team = `[...document.querySelectorAll('#grp-team .card:not(.smith)')].map((c) => c.dataset.role).join()`, team0 = await T.js(`return ${team}`);
    await T.js('Panel.toggle(true)');
    await T.click('#panel-add');
    const frame = (n) => `document.querySelector('iframe[data-term="terminal-${n}"]')`, text = `(${frame(1)}?.contentWindow.termText?.() || '')`;
    const on = `document.querySelector('#panel-tabs .panel-tab.on')`, name = `${on}?.querySelector('.panel-name').textContent`;
    await T.until('its tab opens on its live terminal', `${on}?.dataset.panel === 'term:terminal-1' && !${frame(1)}.hidden && ${text}.includes('A PLAIN SHELL')`, 15000);
    await T.js('return refreshTeam()');
    const cwd = JSON.parse(fs.readFileSync(path.join(fx.g, 'group.json'))).cwd.coordinator;
    assert.deepEqual([fx.calls().filter((c) => c[0] === 'run').at(-1), await T.js(`return [${name}, document.querySelector('[data-shell-note="terminal-1"]').hidden, ${team}, S.team.terminals]`)],
      [['run', '--bg', '--no-parent', '--name', `${fx.issue}-terminal-1`, '--label', `shell=${fx.issue}`, '--cwd', cwd, process.env.SHELL || 'bash'], ['Terminal', true, team0, undefined]],
      'a shell in the task\'s folder under its own label, its tab named Terminal; the Team and its read unchanged');
    await T.js(`${frame(1)}.contentWindow.onTermInput('ls\\r')`);
    await T.until('what is typed reaches the shell', `${text}.includes('got:ls')`, 8000);
    await T.click('#panel-add');
    await T.until('a second one: Terminal 2, shown', `${on}?.dataset.panel === 'term:terminal-2' && ${name} === 'Terminal 2'`, 8000);
    await T.shot('w14-terminals');
    await T.click('#shell-kill');
    await T.until('Kill the terminal: its tab gone', `!document.querySelector('[data-panel="term:terminal-2"]')`);
    await T.until('the shell is ended in the pty host', async () => JSON.stringify(fx.calls().at(-1)) === JSON.stringify(['rm', `${fx.issue}-terminal-2`]));
    await T.js(`Panel.unregister('term:terminal-1'); return syncShells()`);
    await T.until('the pty host still lists the first: its tab back', `!!document.querySelector('[data-panel="term:terminal-1"]')`);
    assert.deepEqual(await T.js(`return Promise.all([window.sloth.term.open('nobody', 80, 24), window.sloth.shells.close('builder')])`), [{ ok: false }, { ok: false, status: 'There is no such terminal.' }],
      'only a session of the task or a panel terminal opens; a session is never ended from the panel');
    await T.js(`closeShell('terminal-1'); Panel.toggle(false)`);
    await T.until('no terminal left', `!document.querySelector('#panel-tabs [data-panel^="term:"]') && document.querySelector('#panel').hidden`);
    fs.rmSync(path.join(fx.hcDir, 'attach.txt'));
  });

  step('W14 the tabs switch between the builder and the tester: each has its own terminal, the one shown is attached', async () => {
    attach('TERMINAL OF THE TESTER\r\n');
    await T.click('#grp-team .card[data-role="tester"]:not(.smith)');
    await T.until('the tester\'s terminal', `activeTab()?.key === 'session:tester' && S.terms.has('tester') && !S.terms.has('builder') && ${rows}.includes('TERMINAL OF THE TESTER')`, 15000);
    assert.deepEqual(await T.js(`return [document.querySelector('#peek-term').dataset.term, document.querySelector('iframe[data-term="builder"]').hidden, document.querySelector('#grp-team .card.current')?.dataset.role]`),
      ['tester', true, 'tester']);
    attach('TERMINAL OF THE BUILDER\r\n');
    await T.click(tabOf('builder'));
    await T.until('the builder\'s terminal again, attached anew', `activeTab()?.key === 'session:builder' && S.terms.has('builder') && ${rows}.includes('TERMINAL OF THE BUILDER') && !${rows}.includes('TESTER')`, 15000);
    assert.deepEqual(await T.js(`return ['builder', 'tester'].map((r) => document.querySelectorAll('#page-session iframe[data-term="' + r + '"]').length)`), [1, 1], 'a terminal per session shown so far (one each), kept when hidden');
  });

  step('W14 the × hides a session\'s tab and the session keeps running; its Team row opens it again', async () => {
    await T.click(`${tabOf('builder')} button`);
    await T.until('the tab gone, the terminal let go', `!document.querySelector('${tabOf('builder')}') && !S.terms.has('builder')`);
    // the team is read again every few seconds: in the full run an earlier step's stand-in session file may be read last
    await T.until('the builder still runs', `!!S.team?.team?.builder && S.team.team.builder.state !== 'stopped'`, 10000);
    await T.click('#grp-team .card[data-role="builder"]:not(.smith)');
    await T.until('open again on its live terminal', `activeTab()?.key === 'session:builder' && ${rows}.includes('TERMINAL OF THE BUILDER')`, 15000);
  });

  step('W14 Claude Code\'s "trust this folder?" on a session with a live terminal brings the answer card; the choice goes to that session only, then its terminal is back', async () => {
    const sf = path.join(fx.hcDir, `${fx.issue}-builder.screen`), was = fs.existsSync(sf) ? fs.readFileSync(sf, 'utf8') : '', states = fs.readFileSync(path.join(fx.hcDir, 'states.json'), 'utf8');
    T.screen('builder', `${'─'.repeat(80)}\n Accessing workspace:\n\n /home/someone/project\n\n Quick safety check: Is this a project you created or one you trust? (Like your own code, a well-known open source project, or work from your team). If not, take a moment to review what's in this\n folder first.\n\n Claude Code'll be able to read, edit, and execute files here.\n\n Security guide\n\n ❯ No, exit\n   Yes, I trust this folder\n\n Enter to confirm · Esc to cancel\n`);
    T.states({ builder: 'blocked' });
    await T.until('the card beside the builder\'s page', `S.terms.get('builder')?.live && !document.querySelector('#prompt-card').hidden && document.querySelector('#prompt-card').getClientRects().length > 0 && document.querySelectorAll('#prompt-card .choices button').length === 2`, 15000);
    assert.match(await T.text('#prompt-card'), /builder asks you to choose.*Is this a project you created or one you trust\?.*1 No, exit.*2 Yes, I trust this folder/s);
    await T.shot('w14-trust-card');
    await T.sleep(900);
    await T.click('#prompt-card .choices button[data-choice="2"]');
    await T.statusIs('answered', '✓ You answered: 2. Yes, I trust this folder');
    assert.deepEqual(T.lastCall(), ['keys', `${fx.issue}-builder`, 'down', 'enter'], 'the keys that reach "Yes", to the builder only');
    fs.writeFileSync(sf, was);
    fs.writeFileSync(path.join(fx.hcDir, 'states.json'), states);
    await T.until('the prompt gone: the builder\'s live terminal again', `document.querySelector('#prompt-card').hidden && document.querySelector('#view-peek').classList.contains('term-live') && !document.querySelector('#peek-term').hidden`, 8000);
  });

  step('W14 a stopped session\'s page has a Resume card with its own model picked; a running one\'s is its terminal alone', async () => {
    const sf = path.join(fx.hcDir, 'states.json'), was = fs.readFileSync(sf, 'utf8'), st = JSON.parse(was);
    delete st.tester;  // its terminal gone: stopped
    fs.writeFileSync(sf, JSON.stringify(st));
    fs.rmSync(path.join(fx.hcDir, 'attach.txt'));
    await T.click(tabOf('tester'));
    await T.until('stopped: the Resume card, the tester\'s sonnet picked', `activeTab()?.key === 'session:tester' && document.querySelector('#resume-card [aria-haspopup=menu]')?.value === 'sonnet'`, 8000);
    assert.equal(await T.js(`return document.querySelector('#view-peek .view-head, #view-peek #resume-card')`), null, 'no header on the screen itself, the card beside it');
    await T.shot('w14-stopped');
    await T.click(tabOf('builder'));
    await T.until('a running session\'s page: no card', `activeTab()?.key === 'session:builder' && !document.querySelector('#resume-card')`);
    assert.equal(await T.js(`return document.querySelector('#peek-say').getClientRects().length`), 0, 'no message box');
    fs.writeFileSync(sf, was);
  });

  step('W14 the panel\'s height drags on its sash, and a double click gives the usual height', async () => {
    await T.js('if (!S.layout.panelOpen) Panel.toggle(true)');
    const [x, y, h] = await T.js(`const s = document.querySelector('#panel-sash').getBoundingClientRect(); return [Math.round(s.left + s.width / 2), Math.round(s.top + s.height / 2), Math.round(document.querySelector('#panel').getBoundingClientRect().height)]`);
    T.wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
    for (let i = 1; i <= 4; i++) T.wc.sendInputEvent({ type: 'mouseMove', x, y: y - 30 * i, modifiers: ['leftButtonDown'] });
    T.wc.sendInputEvent({ type: 'mouseUp', x, y: y - 120, button: 'left', clickCount: 1 });
    await T.until('120px taller, and kept', `Math.round(document.querySelector('#panel').getBoundingClientRect().height) === ${h + 120} && S.layout.panelHeight === ${h + 120}`);
    await T.js(`document.querySelector('#panel-sash').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
    await T.until('the usual height', `Math.round(document.querySelector('#panel').getBoundingClientRect().height) === 240 && S.layout.panelHeight === 240`);
    await T.js('Panel.toggle(false)');
  });

  step('W14 shots: the chat beside the builder\'s session tab', async () => {
    attach('TERMINAL OF THE BUILDER\r\nthe run log is at https://example.com/run/77 now\r\n');
    // the terminal opened at each size: in the hidden test window a terminal made wider draws nothing until its next byte
    const was = T.win.getContentSize();
    for (const [w, h] of [[1600, 1000], [1100, 800]]) {
      await T.size(w, h);
      await T.js(`hideSession('builder')`);
      await T.until('hidden', `!document.querySelector('${tabOf('builder')}')`);
      await T.click('#grp-team .card[data-role="builder"]:not(.smith)');
      await T.until('the builder\'s live terminal, attached again', `activeTab()?.key === 'session:builder' && S.terms.get('builder')?.live && ${rows}.includes('TERMINAL OF THE BUILDER')`, 15000);
      await T.shot(`w14-panel-${w}`);
    }
    await T.size(...was);
    await T.js(`window.confirm = () => true; ['builder', 'tester'].forEach((r) => hideSession(r))`);
    await T.until('the chat alone, the terminals let go', `document.querySelectorAll('.egroup').length === 1 && document.querySelector('#panel').hidden && !S.terms.size`);
    fs.rmSync(path.join(fx.hcDir, 'attach.txt'));
  });
};
