// W14: a session's live terminal is its editor tab beside the chat (E02, E12): a Team row click opens its tab, the
// tab's × only hides it, a stopped session's Restart sits over its page. The panel under the groups holds the plain
// terminals: ctrl+j opens and shuts it, its height drags. Shots at 1600x1000 and 1100x800: w14-panel.
module.exports = (step, T) => {
  const { fx, assert, fs, path } = T;
  const attach = (text) => fs.writeFileSync(path.join(fx.hcDir, 'attach.txt'), text);
  const rows = `(document.querySelector('#peek-term')?.contentWindow.termText?.() || '')`;
  const ctrlJ = async () => { await T.js('msg.focus()'); T.key('j', ['control']); };  // the keys on the window's page, not in a terminal
  const tabOf = (role) => `.egroup [data-key="session:${role}"]`;

  step('W14 ctrl+j opens and shuts the panel, which holds no session; a Team row opens that session\'s live terminal as its editor tab beside the chat; what is typed there goes to that session only', async () => {
    await T.until('the team', `!!document.querySelector('#grp-team .card[data-role="builder"]')`, 15000);
    await T.js('if (S.layout.panelOpen) Panel.toggle(false)');
    await ctrlJ();
    await T.until('ctrl+j opens the panel', `!document.querySelector('#panel').hidden && document.querySelector('#panel-toggle').getAttribute('aria-pressed') === 'true'`);
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('#panel-tabs .panel-tab')].map((t) => t.dataset.panel).filter((id) => !id.startsWith('term:') && id !== 'problems')`), [], 'no session in the panel');
    await ctrlJ();
    await T.until('ctrl+j shuts it', `document.querySelector('#panel').hidden && !S.layout.panelOpen`);

    attach('TERMINAL OF THE BUILDER\r\nthe run log is at https://example.com/run/77 now\r\n');
    await T.openTab('team');
    await T.click('#grp-team .card[data-role="builder"]:not(.smith)');
    await T.until('the builder\'s live terminal on its tab', `!!document.querySelector('${tabOf('builder')}[aria-selected="true"]') && document.querySelector('#view-peek').classList.contains('term-live') && ${rows}.includes('TERMINAL OF THE BUILDER')`, 15000);
    assert.deepEqual(await T.js(`return [document.querySelector('${tabOf('builder')} span:not(.icon)').textContent, document.querySelector('#peek-term').closest('#page-session') !== null, document.querySelector('#grp-team .card.current')?.dataset.role,
      document.querySelector('#view-chat').getClientRects().length > 0, document.querySelector('#panel').hidden, document.querySelectorAll('.egroup').length]`),
    ['Builder', true, 'builder', true, true, 2], 'its tab named Builder in a group beside the chat, its terminal on the page; the panel stays shut');
    const sent = fx.rows('talk-sent.jsonl').length;
    await T.until('the terminal has the keys', `document.activeElement === document.querySelector('#peek-term')`);
    for (const k of ['o', 'k', 'Enter']) T.key(k);
    await T.until('what is typed reaches the builder\'s session', `${rows}.includes('got:ok')`, 8000);
    assert.deepEqual([fx.rows('talk-sent.jsonl').length, await T.js('return msg.value')], [sent, ''], 'nothing went to the coordinator, nor into the chat\'s box');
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
    assert.equal(await T.js(`return document.querySelectorAll('#page-session iframe[data-term]').length`), 2, 'a terminal per session shown so far, kept when hidden');
  });

  step('W14 the × hides a session\'s tab and the session keeps running; its Team row opens it again', async () => {
    await T.click(`${tabOf('builder')} button`);
    await T.until('the tab gone, the terminal let go', `!document.querySelector('${tabOf('builder')}') && !S.terms.has('builder')`);
    assert.equal(await T.js(`return S.team.team.builder.state !== 'stopped'`), true, 'the builder still runs');
    await T.click('#grp-team .card[data-role="builder"]:not(.smith)');
    await T.until('open again on its live terminal', `activeTab()?.key === 'session:builder' && ${rows}.includes('TERMINAL OF THE BUILDER')`, 15000);
  });

  step('W14 a stopped session\'s page has Restart and its models over it; a running one\'s has none', async () => {
    const sf = path.join(fx.hcDir, 'states.json'), was = fs.readFileSync(sf, 'utf8'), st = JSON.parse(was);
    delete st.tester;  // its terminal gone: stopped
    fs.writeFileSync(sf, JSON.stringify(st));
    fs.rmSync(path.join(fx.hcDir, 'attach.txt'));
    await T.click(tabOf('tester'));
    await T.until('stopped: Restart and the models over its page', `activeTab()?.key === 'session:tester' && [...document.querySelectorAll('#peek-session button')].map((b) => b.textContent).join('|') === 'Restart|opus|sonnet|haiku'`, 8000);
    assert.equal(await T.js(`return document.querySelector('#view-peek .view-head, #view-peek [data-restart]')`), null, 'no header on the screen itself');
    await T.shot('w14-stopped');
    await T.click('#peek-session [data-restart][data-model="haiku"]');
    await T.until('it asks first', `document.querySelector('#peek-session .ask')?.textContent.startsWith('Restart the tester on haiku? It keeps its history')`);
    await T.click('#peek-session [data-restart-no]');
    await T.until('not restarted: the buttons again', `!!document.querySelector('#peek-session [data-restart]') && !S.restartAsk`);
    await T.click(tabOf('builder'));
    await T.until('a running session\'s page: no Restart', `activeTab()?.key === 'session:builder' && !document.querySelector('#peek-session [data-restart]')`);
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
