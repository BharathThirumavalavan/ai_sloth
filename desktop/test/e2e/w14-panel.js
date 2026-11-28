// W14: the sessions' terminals live in the panel under the editor groups (layout-research.md section 2, rule 9): one
// tab per Team row named by role, a Team row click opens its tab there, ctrl+j opens and shuts the panel, a stopped
// session's Restart is in the panel's toolbar, the panel's height drags. Shots at 1600x1000 and 1100x800: w14-panel.
module.exports = (step, T) => {
  const { fx, assert, fs, path } = T;
  const attach = (text) => fs.writeFileSync(path.join(fx.hcDir, 'attach.txt'), text);
  const rows = `(document.querySelector('#peek-term')?.contentWindow.termText?.() || '')`;
  const ctrlJ = async () => { await T.js('msg.focus()'); T.key('j', ['control']); };  // the keys on the window's page, not in a terminal
  const shownIn = `document.querySelector('#peek-term')?.closest('.panel-view')?.dataset.panel`;

  step('W14 ctrl+j opens and shuts the panel; a Team row opens that session\'s live terminal in it, one tab per session named by role; what is typed there goes to that session only', async () => {
    await T.until('the team', `!!document.querySelector('#grp-team .card[data-role="builder"]') && Panel.has('term:tester')`, 15000);
    await T.js('if (S.layout.panelOpen) Panel.toggle(false)');
    await ctrlJ();
    await T.until('ctrl+j opens the panel', `!document.querySelector('#panel').hidden && document.querySelector('#panel-toggle').getAttribute('aria-pressed') === 'true'`);
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('#panel-tabs .panel-tab')].filter((t) => t.dataset.panel.startsWith('term:')).map((t) => t.textContent)`),
      ['coordinator', 'builder', 'tester'], 'one tab per Team row, named by role, in the Team\'s order');
    await ctrlJ();
    await T.until('ctrl+j shuts it', `document.querySelector('#panel').hidden && !S.layout.panelOpen`);

    attach('TERMINAL OF THE BUILDER\r\nthe run log is at https://example.com/run/77 now\r\n');
    await T.openTab('team');
    await T.click('#grp-team .card[data-role="builder"]:not(.smith)');
    await T.until('the builder\'s live terminal in the panel', `!document.querySelector('#panel').hidden && Panel.shown() === 'term:builder' && document.querySelector('#view-peek').classList.contains('term-live') && ${rows}.includes('TERMINAL OF THE BUILDER')`, 15000);
    assert.deepEqual(await T.js(`const box = document.querySelector('.panel-view[data-panel="term:builder"]'), top = box.firstElementChild;
      return [document.querySelector('#panel-tabs .panel-tab.on').textContent, top.classList.contains('progress-line'), top.dataset.role, ${shownIn}, document.querySelector('#grp-team .card.current')?.dataset.role,
        document.querySelector('#view-chat').getClientRects().length > 0, document.querySelector('.egroup .doc-tab.on').dataset.key]`),
    ['builder', true, 'builder', 'term:builder', 'builder', true, 'chat'], 'its tab, a progress line on top (whatever the builder is doing), its terminal; the chat stays where it was');
    const sent = fx.rows('talk-sent.jsonl').length;
    await T.until('the terminal has the keys', `document.activeElement === document.querySelector('#peek-term')`);
    for (const k of ['o', 'k', 'Enter']) T.key(k);
    await T.until('what is typed reaches the builder\'s session', `${rows}.includes('got:ok')`, 8000);
    assert.deepEqual([fx.rows('talk-sent.jsonl').length, await T.js('return msg.value')], [sent, ''], 'nothing went to the coordinator, nor into the chat\'s box');
  });

  step('W14 the panel\'s tabs switch between the builder and the tester: each has its own terminal, the one shown is attached', async () => {
    attach('TERMINAL OF THE TESTER\r\n');
    await T.click('#panel-tabs [data-panel="term:tester"]');
    await T.until('the tester\'s terminal', `Panel.shown() === 'term:tester' && S.term === 'tester' && ${shownIn} === 'term:tester' && ${rows}.includes('TERMINAL OF THE TESTER')`, 15000);
    assert.deepEqual(await T.js(`return [document.querySelector('#panel-tabs .panel-tab.on').textContent, document.querySelector('.panel-view[data-panel="term:builder"]').hidden, document.querySelector('#grp-team .card.current')?.dataset.role]`),
      ['tester', true, 'tester']);
    attach('TERMINAL OF THE BUILDER\r\n');
    await T.click('#panel-tabs [data-panel="term:builder"]');
    await T.until('the builder\'s terminal again, attached anew', `Panel.shown() === 'term:builder' && S.term === 'builder' && ${shownIn} === 'term:builder' && ${rows}.includes('TERMINAL OF THE BUILDER') && !${rows}.includes('TESTER')`, 15000);
    assert.equal(await T.js(`return document.querySelectorAll('.panel-view[data-panel^="term:"] iframe').length`), 2, 'a terminal per tab shown so far, kept when hidden');
  });

  step('W14 a stopped session\'s tab has Restart and its models in the panel\'s toolbar; a running one\'s has none', async () => {
    const sf = path.join(fx.hcDir, 'states.json'), was = fs.readFileSync(sf, 'utf8'), st = JSON.parse(was);
    delete st.tester;  // its terminal gone: stopped
    fs.writeFileSync(sf, JSON.stringify(st));
    fs.rmSync(path.join(fx.hcDir, 'attach.txt'));
    await T.click('#panel-tabs [data-panel="term:tester"]');
    await T.until('stopped: Restart and the models in the toolbar', `Panel.shown() === 'term:tester' && [...document.querySelectorAll('#panel-tools #peek-session button')].map((b) => b.textContent).join('|') === 'Restart|opus|sonnet|haiku'`, 8000);
    assert.equal(await T.js(`return document.querySelector('#view-peek .view-head, #view-peek [data-restart]')`), null, 'no bar on the page itself');
    await T.shot('w14-stopped');
    await T.click('#panel-tools [data-restart][data-model="haiku"]');
    await T.until('it asks first', `document.querySelector('#panel-tools #peek-session .ask')?.textContent.startsWith('Restart the tester on haiku? It keeps its history')`);
    await T.click('#panel-tools [data-restart-no]');
    await T.until('not restarted: the buttons again', `!!document.querySelector('#panel-tools [data-restart]') && !S.restartAsk`);
    await T.click('#panel-tabs [data-panel="term:builder"]');
    await T.until('a running session\'s tab: no Restart', `Panel.shown() === 'term:builder' && !document.querySelector('#panel-tools [data-restart]')`);
    fs.writeFileSync(sf, was);
  });

  step('W14 the panel\'s height drags on its sash, and a double click gives the usual height', async () => {
    const [x, y, h] = await T.js(`const s = document.querySelector('#panel-sash').getBoundingClientRect(); return [Math.round(s.left + s.width / 2), Math.round(s.top + s.height / 2), Math.round(document.querySelector('#panel').getBoundingClientRect().height)]`);
    T.wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
    for (let i = 1; i <= 4; i++) T.wc.sendInputEvent({ type: 'mouseMove', x, y: y - 30 * i, modifiers: ['leftButtonDown'] });
    T.wc.sendInputEvent({ type: 'mouseUp', x, y: y - 120, button: 'left', clickCount: 1 });
    await T.until('120px taller, and kept', `Math.round(document.querySelector('#panel').getBoundingClientRect().height) === ${h + 120} && S.layout.panelHeight === ${h + 120}`);
    await T.js(`document.querySelector('#panel-sash').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
    await T.until('the usual height', `Math.round(document.querySelector('#panel').getBoundingClientRect().height) === 240 && S.layout.panelHeight === 240`);
  });

  step('W14 shots: the chat and a file side by side, the builder\'s terminal in the panel', async () => {
    attach('TERMINAL OF THE BUILDER\r\nthe run log is at https://example.com/run/77 now\r\n');
    await T.js(`openFile('app/names.js', null, { preview: false })`);
    await T.until('names.js open', `document.querySelector('.egroup.focus .doc-tab.on')?.dataset.key === 'file:app/names.js'`, 8000);
    await T.js(`Tabs.split(S.layout.focus, 'file:app/names.js', 'right', { moveIt: true })`);
    await T.until('two groups: the chat, then the file', `document.querySelectorAll('.egroup').length === 2`);
    // the terminal opened at each size: in the hidden test window a terminal made wider draws nothing until its next byte
    const was = T.win.getContentSize();
    for (const [w, h] of [[1600, 1000], [1100, 800]]) {
      await T.size(w, h);
      await T.js(`Panel.toggle(false)`);
      await T.click('#grp-team .card[data-role="builder"]:not(.smith)');
      await T.until('the builder\'s live terminal, attached again', `Panel.shown() === 'term:builder' && S.term === 'builder' && S.termLive && ${rows}.includes('TERMINAL OF THE BUILDER')`, 15000);
      await T.shot(`w14-panel-${w}`);
    }
    await T.size(...was);
    await T.js(`window.confirm = () => true; Panel.toggle(false)`);
    while (await T.js(`const x = document.querySelector('.doc-tab:not([data-tab-kind="chat"]) .doc-x'); if (x) x.click(); return !!x`)) await T.sleep(30);
    await T.until('the chat alone, the panel shut', `document.querySelectorAll('.egroup').length === 1 && document.querySelector('#panel').hidden && S.term === null`);
    fs.rmSync(path.join(fx.hcDir, 'attach.txt'));
  });
};
