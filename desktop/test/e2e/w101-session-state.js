const assert = require('node:assert/strict');

module.exports = (step, T) => {
  const { fx, fs, path } = T;
  const sf = path.join(fx.hcDir, 'states.json'), sent = path.join(fx.g, 'talk-sent.jsonl'), gj = path.join(fx.g, 'group.json');
  const said = `document.querySelector('#working-text').textContent`, moving = `!document.querySelector('#working-wave').hidden`;
  const button = `document.querySelector('#working-action button')`, word = `document.querySelector('.isl-word')?.textContent`;
  const why = `document.querySelector('#grp-chats [data-chat="${T.SESSION}"] [data-why]')?.textContent`;
  const stop = async () => {
    const st = JSON.parse(fs.readFileSync(sf, 'utf8'));
    delete st[T.SESSION];
    fs.writeFileSync(sf, JSON.stringify(st));
    await T.js('return refreshTeam()');
    await T.until('the chat says the session is stopped', `${said} === 'Build is stopped'`, 10000);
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
      assert.deepEqual(at, ['Bringing Build back…', true, false, 'Resuming', 'resuming'], 'the press shows in the next frame, everywhere the same');
      await T.until('the reason stays, with Try again', `/did not start.*not signed in/.test(${said}) && ${button}.textContent.endsWith('Try again')`, 10000);
      await T.shot('w101-failed');
      cli(`import json; p = ${JSON.stringify(sf)}; s = json.load(open(p)); s["${T.SESSION}"] = "idle"; json.dump(s, open(p, "w"))\n`);
      await T.js(`${button}.click()`);
      await T.until('back: idle, no words left', `${said} === '' && !${button} && ${word} === 'Idle'`, 10000);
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

  step('W101 the highlight of a picked row ends with its words; a long name stays inside the list, a row with something at its end keeps the full width', async () => {
    const widths = await T.js(`const box = document.body.appendChild(M3.h('div', { style: { position: 'fixed', inset: '0 auto auto 0', width: '280px' } }));
      const list = box.appendChild(M3.list({ label: 'w101', items: [{ id: 'a', label: 'tdd', icon: 'bolt' }, { id: 'b', label: 'a very long name '.repeat(8), icon: 'bolt' }, { id: 'c', label: 'c', trailing: M3.h('span', { text: '3' }) }] }));
      const width = (id) => { list.select(id); return Math.round(list.querySelector('[data-id="' + id + '"]').getBoundingClientRect().width); };
      const out = ['a', 'b', 'c'].map(width); box.remove(); return out;`);
    assert.ok(widths[0] < 100, `a short name has a short highlight: ${widths[0]} px`);
    assert.deepEqual(widths.slice(1), [264, 264]);
  });
};
