const assert = require('node:assert/strict');

module.exports = (step, T) => {
  const { fx, fs, path } = T;
  const sf = path.join(fx.hcDir, 'states.json'), sent = path.join(fx.g, 'talk-sent.jsonl'), gj = path.join(fx.g, 'group.json');
  const said = `document.querySelector('#working-text').textContent`, moving = `!document.querySelector('#working-wave').hidden`;
  const button = `document.querySelector('#working-action button')`, word = `document.querySelector('.isl-word')?.textContent`;
  const why = `document.querySelector('#grp-chats [data-chat="${T.SESSION}"] [data-mark]')?.dataset.mark`;
  const stop = async () => {
    const st = JSON.parse(fs.readFileSync(sf, 'utf8'));
    delete st[T.SESSION];
    fs.writeFileSync(sf, JSON.stringify(st));
    await T.js('return refreshTeam()');
    await T.until('the chat says the session is stopped', `${said} === 'Build is stopped' && ${word} === 'Stopped'`, 10000);
  };
  const cli = (body) => { process.env.AI_SLOTH_CLI = fx.fakeCommand('w101.py', path.join(fx.root, 'w101.log'), '" ".join(sys.argv[1:])', body); };

  step('W101 a stopped session says so in the chat, its label and its row, with Resume; a failed resume gives the reason and Try again', async () => {
    const was = fs.readFileSync(sf, 'utf8');
    await T.openSession();
    try {
      await stop();
      assert.deepEqual(await T.js(`return [${moving}, ${button}?.textContent.endsWith('Resume'), ${word}, ${why}]`), [false, true, 'Stopped', 'stopped'], 'nothing moves for a stopped session');
      await T.shot('w101-stopped');
      cli('import time; time.sleep(1.5); sys.exit("Claude is not signed in.")\n');
      const at = await T.js(`${button}.click(); await new Promise((r) => requestAnimationFrame(() => setTimeout(r))); return [${said}, ${moving}, !!${button}, ${word}, ${why}]`);
      assert.deepEqual(at, ['Bringing Build back…', true, false, 'Resuming', 'working'], 'the press shows in the next frame, everywhere the same');
      await T.until('the reason stays, with Try again', `/did not start.*not signed in/.test(${said}) && ${button}.textContent.endsWith('Try again')`, 10000);
      await T.shot('w101-failed');
      cli(`import json; p = ${JSON.stringify(sf)}; s = json.load(open(p)); s["${T.SESSION}"] = "idle"; json.dump(s, open(p, "w"))\n`);
      await T.js(`${button}.click()`);
      await T.until('back: no words left, its open question named', `${said} === '' && !${button} && ${word}.startsWith('Waiting for your answer: ')`, 10000);
    } finally {
      delete process.env.AI_SLOTH_CLI;
      fs.writeFileSync(sf, was);
      await T.js('RESUME.failed.clear(); return refreshTeam()');
    }
  });

  step('W101 at start, a session that does not come back says why', async () => {
    const was = fs.readFileSync(sf, 'utf8'), group = fs.readFileSync(gj, 'utf8');
    try {
      fs.writeFileSync(gj, JSON.stringify({ ...JSON.parse(group), sessions: { [T.SESSION]: 's1' } }));
      await stop();
      cli('sys.exit("Its folder is gone.")\n');
      await T.js('return bringSessionsBack()');
      await T.until('the reason in its chat', `/did not start.*Its folder is gone/.test(${said})`, 10000);
    } finally {
      delete process.env.AI_SLOTH_CLI;
      fs.writeFileSync(sf, was);
      fs.writeFileSync(gj, group);
      await T.js('RESUME.failed.clear(); return refreshTeam()');
    }
  });

  step('W101 a sent message shows at once that the session is awaited, until it works or the wait is over', async () => {
    const was = fs.readFileSync(sf, 'utf8'), lines = fs.readFileSync(sent, 'utf8');
    try {
      T.states({ [T.SESSION]: 'idle' });
      await T.js('return refreshTeam()');
      await T.until('idle and quiet', `openChat().state === 'idle' && ${said} === ''`, 10000);
      const at = await T.js(`msg.value = 'hi'; const done = submit(); await new Promise((r) => requestAnimationFrame(() => setTimeout(r))); const seen = [${said}, ${moving}]; await done; return [...seen, ${said}]`);
      assert.deepEqual(at, ['Waiting for Build to start…', true, 'Waiting for Build to start…'], 'from the press and after it is sent');
      await T.shot('w101-awaited');
      T.states({ [T.SESSION]: 'working' });
      await T.js('return refreshTeam()');
      await T.until('then it works', `${said} === 'Build is working'`, 10000);
      T.states({ [T.SESSION]: 'idle' });
      await T.js('return refreshTeam()');
      await T.until('its turn is over', `openChat().state === 'idle'`, 10000);
      await T.js(`S.st.items.filter((it) => it.unanswered).forEach((it) => { it.late_at = new Date(0).toISOString(); }); paintLate()`);
      assert.equal(await T.js(`return ${said}`), '', 'after the wait nothing moves: "no reply yet" under the message says it');
    } finally {
      fs.writeFileSync(sf, was);
      fs.writeFileSync(sent, lines);
      await T.js('await refreshState(true); return refreshTeam()');
    }
  });

  step('W101 the Terminal button on a session\'s card reads its screen: no endless "Reading its screen…"', async () => {
    await T.js(`openSession('${T.SESSION}')`);
    await T.until('the screen or its words', `!!document.querySelector('#peek-screen').textContent && !/Reading its screen/.test(document.querySelector('#peek-screen').textContent)`, 8000);
    await T.js(`hideSession('${T.SESSION}')`);
  });

  step('W101 the highlight of a picked row starts at its indent and runs to the right edge, whatever the length of its name', async () => {
    const edges = await T.js(`const box = document.body.appendChild(M3.h('div', { style: { position: 'fixed', inset: '0 auto auto 0', width: '280px' } }));
      const list = box.appendChild(M3.list({ label: 'w101', tree: true, items: [{ id: 'a', label: 'pack', folder: true, expanded: true }, { id: 'b', label: 'tdd', depth: 1 }, { id: 'c', label: 'a very long name '.repeat(8), depth: 1 }] }));
      const edge = (id) => { list.select(id); const r = list.querySelector('[data-id="' + id + '"]').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right)]; };
      const out = ['a', 'b', 'c'].map(edge); box.remove(); return out;`);
    assert.deepEqual(edges, [[8, 272], [24, 272], [24, 272]]);
    await T.openTab('code');
    await T.until('a file', `!!document.querySelector('.tree .ft-row')`, 8000);
    const file = await T.js(`const row = document.querySelector('.tree .ft-row'), text = () => Math.round(row.querySelector('.ft-name').getBoundingClientRect().left), end = () => Math.round(row.getBoundingClientRect().right);
      row.classList.remove('current'); const plain = [text(), end()]; row.classList.add('current'); return [plain, [text(), end()]];`);
    assert.deepEqual(file[1], file[0], 'picking a file moves neither its name nor its right edge');
    await T.shot('w101-files');
    await T.js(`await Settings.open('steps'); return 1`);
    await T.sleep(500);
    await T.shot('w101-settings');
  });

  step('W101 the window hears a session stop when the terminal host started after the window did', async () => {
    const was = fs.readFileSync(sf, 'utf8');
    fx.watchers = new Set();
    try {
      await T.js(`return api.call('models', {})`);
      await T.until('the window listens again', () => fx.watchers.size === 1, 5000);
      const st = JSON.parse(was);
      delete st[T.SESSION];
      fs.writeFileSync(sf, JSON.stringify(st));
      for (const sock of fx.watchers) sock.write(`${JSON.stringify({ changed: `${fx.issue}-${T.SESSION}` })}\n`);
      await T.until('the chat says stopped, with nothing read by hand', `${said} === 'Build is stopped' && ${word} === 'Stopped'`, 5000);
    } finally {
      for (const sock of fx.watchers) sock.destroy();
      delete fx.watchers;
      fs.writeFileSync(sf, was);
      await T.js('return refreshTeam()');
    }
  });

  step('W101 a list that cannot be read says so, keeps what it had, and is right again after Try again', async () => {
    const { bridge } = [...require('../../main.js').windows.values()][0], real = bridge.call;
    const failing = (on) => { bridge.call = on ? (cmd, args) => (cmd === 'decisions_list' ? Promise.resolve({ error: 'The record is locked.' }) : real.call(bridge, cmd, args)) : real; };
    const host = `document.querySelector('#w101-host')`, side = `document.querySelector('#side-scroll .group[data-group="notes:decisions"] .load-error')`;
    await T.openSession();
    try {
      failing(true);
      await T.js(`const kept = NOTES.lists.decisions; document.body.append(h('div', { id: 'w101-host' })); paneTile = 'decisions'; await paintProgress('${T.SESSION}', ${host}); await refreshNotes(); window.sameKept = JSON.stringify(kept || []) === JSON.stringify(NOTES.lists.decisions); return 1`);
      assert.deepEqual(await T.js(`return [${host}.querySelector('[data-unread] span').textContent, !!${host}.querySelector('[data-panel-card="decisions"]'), [...${host}.querySelectorAll('[data-pane-tile]')].map((t) => t.querySelector('.text-headline-small-emphasized').textContent === '–'), ${side}?.dataset.error, window.sameKept]`),
        ['Could not read: decisions.', false, [false, false, true], 'The record is locked.', true], 'the decisions tile shows a dash, never 0');
      failing(false);
      await T.js(`${host}.querySelector('[data-unread] button').click(); ${side}.querySelector('button').click()`);
      await T.until('both read again', `!${host}.querySelector('[data-unread]') && !!${host}.querySelector('[data-panel-card="decisions"]') && !${side}`, 5000);
    } finally {
      failing(false);
      await T.js(`paneTile = 'goal'; ${host}?.remove(); return 1`);
    }
  });

  step('W101 a reply that is drawn at once also ends the wait: no "Waiting", no "no reply yet", before any refresh', async () => {
    const was = fs.readFileSync(sf, 'utf8'), lines = fs.readFileSync(sent, 'utf8');
    try {
      T.states({ [T.SESSION]: 'idle' });
      await T.js('return refreshTeam()');
      await T.until('idle', `openChat().state === 'idle'`, 10000);
      await T.js(`msg.value = 'are we done'; return submit()`);
      assert.equal(await T.js(`return ${said}`), 'Waiting for Build to start…');
      const after = await T.js(`drawSaid({ ...S.st.items.find((it) => it.type === 'note'), type: 'note', at: new Date().toISOString(), msg: 'n999', from: S.chatWith, to: null, text: 'Yes, all done.', kind: 'info', form: 'plain' });
        S.st.items.forEach((it) => { if (it.late_at) it.late_at = new Date(0).toISOString(); }); paintLate();
        return [${said}, S.rows.filter((r) => r.noReply && !r.noReply.hidden && r.noReply.textContent).length, S.rows.at(-1).it.msg === 'n999']`);
      assert.deepEqual(after, ['', 0, true]);
      await T.shot('w101-answered');
    } finally {
      fs.writeFileSync(sf, was);
      fs.writeFileSync(sent, lines);
      await T.js('await refreshState(true); return refreshTeam()');
    }
  });
};
