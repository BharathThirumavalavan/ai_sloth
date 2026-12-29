module.exports = (step, T) => {
  const { assert, fs, path, fx } = T;
  const S1 = T.SESSION, ago = (s) => new Date(Date.now() - s * 1000).toISOString().replace(/\.\d+Z$/, 'Z');
  const add = (file, ...rows) => fs.appendFileSync(path.join(fx.g, file), rows.map((r) => `${JSON.stringify(r)}\n`).join(''));
  const did = (n, kind, what, detail, state, at) => ({ role: S1, at, id: `w118-${n}`, kind, what, detail, state });
  const terminal = (state) => {
    const states = path.join(fx.hcDir, 'states.json');
    fs.writeFileSync(states, JSON.stringify({ ...JSON.parse(fs.readFileSync(states)), [S1]: state }));
  };
  const FOLD = `[...document.querySelectorAll('#items .item.steps details')].at(-1)`;
  const look = () => T.js(`const f = ${FOLD}; return { open: f.open, title: f.querySelector('[data-steps-title]').textContent, lines: [...f.querySelectorAll('[data-step]')].map((l) => l.dataset.step + ' ' + l.lastChild.textContent) }`);

  step('W118 while a session works its steps show live under the message; the answer folds them into one line in the same place', async () => {
    await T.closeAllTabs();
    await T.openSession();
    terminal('working');
    await T.js('await refreshTeam(); return 1');
    await T.until('the session works', `openChat()?.state === 'working'`);
    add('talk-sent.jsonl', { at: ago(0), text: 'can you work on this', to: S1 });
    add('steps.jsonl', { role: S1, at: ago(0), turn: 'start' }, did(1, 'read', 'Read', 'composio.ts', 'done', ago(0)), did(2, 'read', 'Read', 'apps.ts', 'done', ago(0)),
      did(3, 'said', 'Agent Smith is checking the logs while I read the code.', '', 'done', ago(0)), did(4, 'tool', 'Linear', 'retrieve entities', 'failed', ago(0)),
      did(5, 'command', 'Checking the four repositories', '', 'running', ago(0)));
    await T.until('the live list, with no refresh asked for', `${FOLD}?.querySelectorAll('[data-step]').length === 4`, 15000);
    assert.deepEqual(await look(), { open: true, title: 'Working on it', lines: ['done Readcomposio.ts, apps.ts', 'done Agent Smith is checking the logs while I read the code.',
      'failed Linearretrieve entities', 'running Checking the four repositories'] });
    await T.js(`$('#chat').scrollTop = $('#chat').scrollHeight; return 1`);
    await T.sleep(500);
    await T.shot('w118-live');
    add('inbox.jsonl', { at: ago(0), from: S1, kind: 'info', text: 'Understood: You want the handoff written.\nNow: I\'ll read the four repositories, then write the handoff. No code changes.' });
    await T.until('Understood in the chat', `[...document.querySelectorAll('#items .note')].at(-1)?.textContent.includes('You want the handoff written')`, 15000);
    assert.equal((await look()).open, true, 'Understood does not fold it');
    assert.equal((await look()).title, 'I\'ll read the four repositories, then write the handoff', 'the live list is headed by what the session is about to do');
    const boxes = (words) => T.js(`const n = [...document.querySelectorAll('#items .note')].find((x) => x.textContent.includes(${JSON.stringify(words)})), fill = (el) => el && getComputedStyle(el).backgroundColor;
      return { now: fill(n.querySelector('p.intent')), understood: fill(n.querySelector('p.understood')), icon: getComputedStyle(n.querySelector('.state-label.now'), '::before').content }`);
    const both = await boxes('You want the handoff written'), NONE = 'rgba(0, 0, 0, 0)';
    assert.ok(both.now !== NONE && both.now !== both.understood, 'Now has a box in its own colour');
    assert.equal(both.icon, '"arrow_forward"');
    add('inbox.jsonl', { at: ago(0), from: S1, kind: 'info', text: 'Now: I\'ll write the handoff.' });
    await T.until('the heading follows a new Now', `${FOLD}.querySelector('[data-steps-title]').textContent === "I'll write the handoff"`, 15000);
    assert.equal((await boxes('ll write the handoff.')).now, both.now, 'a message that is only Now has the same box');
    await T.js(`$('#chat').scrollTop = $('#chat').scrollHeight; return 1`);
    await T.sleep(500);
    await T.shot('w118-now');
    const order = () => T.js(`return S.st.items.slice(S.st.items.findIndex((x) => x.text === 'can you work on this')).map((x) => x.type)`);
    assert.deepEqual(await order(), ['you', 'steps', 'note', 'note'], 'it stays at the top of the reply while the session works');
    add('steps.jsonl', did(5, 'command', '', '', 'done', ago(0)));
    add('inbox.jsonl', { at: ago(0), from: S1, kind: 'info', text: 'The handoff to Plan is ready.' });
    await T.until('folded', `${FOLD} && !${FOLD}.open`, 15000);
    assert.deepEqual(await order(), ['you', 'steps', 'note', 'note', 'note'], 'and after the answer too');
    assert.equal((await look()).title, 'Read 2 files, ran 1 command, used Linear');
    assert.match(await T.js(`return ${FOLD}.querySelector('summary').textContent`), /1 failed(\d+ min )?\d+ s$/, 'a failed step shows on the folded line');
    await T.js(`$('#chat').scrollTop = $('#chat').scrollHeight; return 1`);
    await T.sleep(500);
    await T.shot('w118-folded');
    await T.js(`${FOLD}.querySelector('summary').click(); return 1`);
    await T.js('paintItems(); return 1');
    assert.equal((await look()).open, true, 'opened by hand, it stays open');
    assert.equal(await T.js(`const c = $('#chat'); return c.scrollWidth <= c.clientWidth`), true, 'nothing scrolls sideways');
  });

  step('W118 an answered cases card opens with each case in words', async () => {
    await T.js(`const card = openedCard({ module: 'activity', activity: { id: 'a-9', kind: 'cases', what: 'Cases', answer: 'Approve the cases', session: '${S1}', at: '${ago(5)}' },
      card: { title: 'Are these the cases?', body: { show: 4, cases: [{ title: 'Drive without its permission', input: 'The box is not ticked', expected: 'Connected with missing permissions' }] } } });
      card.id = 'w118-card'; $('#items').append(card); card.scrollIntoView({ block: 'center' }); return 1`);
    const text = await T.js(`return document.querySelector('#w118-card').textContent`);
    await T.shot('w118-cases');
    await T.js(`document.querySelector('#w118-card').remove(); return 1`);
    assert.match(text, /Drive without its permission.*The box is not ticked.*Connected with missing permissions/);
    assert.doesNotMatch(text, /object Object|show/);
  });
};
