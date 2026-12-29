module.exports = (step, T) => {
  const { assert } = T;
  const onScreen = (sel) => `[...document.querySelectorAll(${JSON.stringify(sel)})].every((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; })`;
  const card = (n) => `document.querySelector('[data-session="${n}"]')`;
  const PANEL = '[data-progress-panel="chat1"]';
  const ANSWER = 'No, the office zone';

  async function withTask(run) {
    const { fx, fs, path } = T, keep = {};
    for (const f of ['group.json', 'inbox.jsonl', 'progress.jsonl', 'docs/parked.md']) keep[f] = fs.existsSync(path.join(fx.g, f)) ? fs.readFileSync(path.join(fx.g, f), 'utf8') : null;
    const statesFile = path.join(fx.hcDir, 'states.json'), statesWere = fs.readFileSync(statesFile, 'utf8');
    const goal = path.join(fx.g, 'docs', 'goals', 'chat1.md'), j = JSON.parse(keep['group.json']);
    const scripts = path.join(process.env.CLAUDE_GROUP_SKILL || path.join(__dirname, '../../../skill'), 'scripts');
    const py = (code) => fx.python(['-c', `import sys; sys.path.insert(0, sys.argv[1]); g = sys.argv[2]\nimport db\n${code}`, scripts, fx.g]).trim();
    const typed = (n, step, label) => ({ role: 'helper', helper: true, model: 'opus', effort: 'medium', label, step, handoff: path.join(fx.g, 'docs', 'handoffs', `${n}.md`) });
    let rows = null;
    try {
      fs.writeFileSync(path.join(fx.g, 'group.json'), JSON.stringify({ ...j, front: 'ai_sloth', models: {}, agents: { ...j.agents, chat1: typed('chat1', 'plan', 'Plan'), chat2: typed('chat2', 'implement', 'Build') },
        cwd: { ...j.cwd, chat1: j.cwd.coordinator, chat2: j.cwd.coordinator }, sessions: { ...j.sessions, chat1: 's1', chat2: 's2' } }));
      T.states({ chat1: 'working', chat2: 'idle' });
      fs.mkdirSync(path.dirname(goal), { recursive: true });
      fs.writeFileSync(goal, '# Goal\n**By the end:** the reminder names the right technician\n**How we\'ll know:**\n- [x] the reminder test passes\n  Proof: npm test reminders, 12 passed\n- [ ] the email shows Dana\n**Not touching:** the email layout\n');
      fs.writeFileSync(path.join(fx.g, 'docs', 'parked.md'), '# Parked\n\n- ~~2026-12-16 · Plan: lint is slow~~ dropped\n- 2026-12-16 · Plan: the retry sends twice\n- 2026-12-16 · Build: old copy of the list\n');
      rows = JSON.parse(py(`import json
d = db.add_decision(g, what='Read the technician when the reminder is sent', reason='The saved copy goes stale after a reassignment', by='agent:chat1')
a = db.add_progress(g, kind='case', title='Times are in the technician time zone', state='assumed', note='No word on time zones', session='chat1')
b = db.add_progress(g, kind='slice', title='Reminder reads the current technician', state='done', session='chat1')
c = db.add_progress(g, kind='case', title='A Build item that is not Plan work', state='todo', session='chat2')
print(json.dumps({'decision': d, 'items': [a, b, c]}))`));
      await T.js(`setLayout({ ...S.layout, activity: 'chat', sideOpen: true }); showChat(); return readTeam()`);
      await T.openSession();
      await run(rows, py);
    } finally {
      if (rows) py(`c = db.task_db(g)\nc.execute("DELETE FROM progress WHERE id IN (${rows.items.map((i) => `'${i}'`).join(', ')})")\nc.execute("DELETE FROM decisions WHERE id = '${rows.decision}'")\nc.commit()`);
      await T.js(`await setPane(false); if (Layout.groupOf(S.layout, 'sessions')) await closeTab('sessions', Layout.groupOf(S.layout, 'sessions').id); return 1`);
      for (const [f, v] of Object.entries(keep)) if (v === null) fs.rmSync(path.join(fx.g, f), { force: true }); else fs.writeFileSync(path.join(fx.g, f), v);
      fs.writeFileSync(statesFile, statesWere);
      fs.rmSync(goal, { force: true });
      await T.js('return readTeam()');
    }
  }

  step('W75 each Sessions board card has a Progress button beside Terminal and counts its decisions and parked items; the board header has the task\'s checks', async () => withTask(async () => {
    await T.click('#chat-board');
    await T.until('a card per session with its counts', `Tabs.active()?.key === 'sessions' && !!${card('chat1')}?.querySelector('[data-session-counts]')`, 10000);
    assert.deepEqual(await T.js(`const c = (n) => [...document.querySelector('[data-session="' + n + '"] [data-session-counts]').children].map((x) => [x.title, x.textContent]);
      return [c('chat1'), c('chat2'), document.querySelector('[data-task-checks]').textContent, ${card('chat2')}.querySelector('[data-session-counts]').children.length]`),
    [[['1 decision', 'gavel1'], ['1 parked item', 'inventory_21']], [['1 parked item', 'inventory_21']], 'Task: 1 of 2 checks', 1],
    'Plan counts its decision and its undecided parked item; Build only its parked item; the header sums the checks of every session');
    assert.deepEqual(await T.js(`const b = document.querySelector('[data-session-progress="chat1"]'), t = document.querySelector('[data-session-terminal="chat1"]');
      return [b.textContent, b.parentElement === t.parentElement, b.getBoundingClientRect().top === t.getBoundingClientRect().top]`), ['timelineProgress', true, true], 'Progress sits beside Terminal');
    assert.ok(await T.js(`return ${onScreen('[data-session-progress]')} && ${onScreen('[data-session-terminal]')} && ${onScreen('[data-task-checks]')}`), 'the new buttons and the header line are on screen');
    await T.shot('w75-board-progress-button');
  }));

  step('W75 Progress on a card opens that session\'s chat with its Progress pane: goal checks with their proof, its decisions, its parked items, then where its work is', async () => withTask(async (rows) => {
    await T.click('#chat-board');
    await T.until('the board', `!!document.querySelector('[data-session-progress="chat1"]')`, 10000);
    await T.click('[data-session-progress="chat1"]');
    await T.until('the Plan session\'s Progress pane', `S.chatWith === 'chat1' && !document.querySelector('#progress-pane').hidden && !!document.querySelector('${PANEL} [data-progress-session]') && !!document.querySelector('${PANEL} [data-panel-card="goal"]')`, 10000);
    const pick = async (id) => { await T.click(`${PANEL} [data-pane-tile="${id}"]`); await T.until(`${id} shown`, `!!document.querySelector('${PANEL} [data-panel-card="${id}"]')`, 5000); };
    assert.deepEqual(await T.js(`return [document.querySelector('#progress-pane h2').textContent, [...document.querySelectorAll('${PANEL} [data-panel-card]')].map((c) => c.dataset.panelCard), Layout.KINDS.progress]`),
      ['Progress: Plan', ['work', 'goal'], undefined], 'the pane is named for the session; work with an unanswered assumption comes first, then the picked tile\'s card; no Progress tab kind is left');
    const text = (id) => T.js(`return document.querySelector('${PANEL} [data-panel-card="${id}"]').textContent`);
    const goal = await text('goal');
    for (const w of ['the reminder names the right technician', 'the reminder test passes', 'Proof: npm test reminders, 12 passed', 'the email shows Dana', 'Not touching', 'the email layout']) assert.ok(goal.includes(w), `Goal checks says ${w}`);
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('${PANEL} [data-goal-check]')].map((c) => c.dataset.goalCheck)`), ['ticked', 'open']);
    await pick('decisions');
    const said = await text('decisions');
    assert.ok(said.includes('Read the technician when the reminder is sent') && said.includes('The saved copy goes stale after a reassignment'), 'the decision with its why');
    await pick('parked');
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('${PANEL} [data-parked]')].map((p) => [p.dataset.parked, p.textContent])`),
      [['open', 'the retry sends twiceto decide'], ['decided', 'lint is slowDropped']], 'Plan\'s parked items only: the undecided first, the decided with its outcome');
    const work = await T.js(`return document.querySelector('${PANEL} [data-progress-session]').textContent`);
    assert.ok(work.includes('Reminder reads the current technician') && work.includes('Times are in the technician time zone') && !work.includes('A Build item'), 'its own items only');
    assert.ok(await T.js(`return ${onScreen('#progress-pane [data-progress-refresh]')} && ${onScreen('#pane-close')} && [...document.querySelectorAll('${PANEL} [data-panel-card]')].every((c) => { const r = c.getBoundingClientRect(); return r.width > 0 && r.right <= innerWidth; })`),
      'Refresh and the close X are on screen; no card is cut off on the right');
    await T.shot('w75-pane');
    await pick('goal');
    assert.equal(rows.items.length, 3);
  }));

  step('W75 the Work card lists each change on one line, unfinished first; its note, what you approved and what ran without asking open on a click', async () => withTask(async () => {
    await T.js(`openProgress('chat1'); return 1`);
    await T.until('the work card', `!!document.querySelector('${PANEL} [data-progress-session]')`, 10000);
    const linear = (what) => ({ role: 'chat1', tool: 'mcp__linear__RetrieveEntities', what, scope: 'task', grant: 'p17-chat1' });
    const mine = [{ id: 't-1', title: 'Reads files up to 40 MB, and the upload box takes them', state: 'changed', note: 'Plan said in parts, I send the whole file' },
      { id: 't-2', title: 'Says "took too long to open" for a slow file, not "broken"', state: 'done' }, { id: 't-3', title: 'Names an email attachment it did not open', state: 'doing' }];
    const cards = [['commit', 'Commit the 40 MB limit'], ['commit', 'Commit the deploy block'], ['push', 'Push the web app branch'], ['implement', 'Code change approval']].map(([kind, title], i) => ({ id: `w${i}`, kind, title, by: 'agent:chat1', state: 'used', answered_at: '2026-12-29T15:14:00Z' }));
    await T.js(`const was = S.st.cards; S.st.cards = ${JSON.stringify(cards)};
      const made = workCard('chat1', ${JSON.stringify(mine)}, ${JSON.stringify([linear('{"id":"A"}'), linear('{"id":"B"}'), { role: 'chat1', tool: 'Bash', what: 'npm test', scope: 'task' }])}); S.st.cards = was;
      made.dataset.testWork = '';
      Object.assign(made.style, { position: 'fixed', right: '36px', top: '144px', width: document.querySelector('${PANEL}').offsetWidth + 'px', zIndex: 99 }); document.body.append(made); return 1`);
    const WORK = '[data-test-work]', lines = () => T.js(`const seen = (e) => e.getClientRects().length > 0; return [...document.querySelectorAll('${WORK} [data-progress-item], ${WORK} [data-work-fold]')].map((r) => [...r.querySelectorAll('span')].filter((s) => seen(s) && !s.children.length && !s.classList.contains('icon')).map((s) => s.textContent))`);
    const folded = [['Names an email attachment it did not open'], [mine[0].title, 'Differs from the plan'], [mine[1].title], ['Approved: 4', '2 commits, 1 branch push, 1 other'], ['Ran without asking: 3', 'You had allowed these']];
    assert.deepEqual(await lines(), folded, 'one line per change; the work comes before the approvals');
    await T.shot('w75-work-folded');
    for (const row of ['[data-progress-item="t-1"]', '[data-work-fold="chat1:approved"]', '[data-work-fold="chat1:ran"]']) await T.click(`${WORK} ${row} button`);
    const open = await lines();
    assert.ok(open[1].includes(mine[0].note) && open[3].some((t) => t.startsWith('Commit the 40 MB limit · You')), 'the note and the approvals');
    assert.deepEqual(open[4].slice(2), ['Linear: retrieve entities · 2 times', 'Bash: npm test'], 'what ran is named, the same call once with its count, no internal id');
    assert.ok(await T.js(`const c = document.querySelector('${WORK}'); return c.scrollWidth <= c.clientWidth && c.getBoundingClientRect().right <= innerWidth`), 'nothing is cut off on the right');
    await T.shot('w75-work-open');
    await T.click(`${WORK} [data-progress-item="t-1"] button`);
    assert.deepEqual((await lines())[1], folded[1], 'a second click folds it');
    await T.js(`UNFOLDED.clear(); document.querySelector('${WORK}').remove(); return 1`);
  }));

  step('W75 an assumed item in the panel takes an answer: Send gives it to the session, the item keeps it and says "You answered"', async () => withTask(async (rows, py) => {
    await T.js(`openProgress('chat1'); return 1`);
    const field = `document.querySelector('${PANEL} [data-assumed-answer="${rows.items[0]}"]')`;
    await T.until('the answer field under the assumed item', `!!${field}`, 10000);
    assert.equal(await T.js(`return ${field}.querySelector('button').disabled`), true, 'Send waits for words');
    await T.js(`const i = ${field}.querySelector('input, textarea'); i.focus(); i.value = ${JSON.stringify(ANSWER)}; i.dispatchEvent(new Event('input', { bubbles: true })); return 1`);
    await T.js(`paintPane(true); return 1`);
    await T.until('the typed answer kept through a repaint, Send on', `${field}?.querySelector('input, textarea').value === ${JSON.stringify(ANSWER)} && !${field}.querySelector('button').disabled`, 5000);
    assert.ok(await T.js(`return ${onScreen(`${PANEL} [data-assumed-answer] button`)}`), 'Send is on screen');
    await T.shot('w75-assumed-typed');
    await T.js(`${field}.querySelector('button').click(); return 1`);
    await T.until('the item says what you answered', `document.querySelector('${PANEL} [data-progress-item="${rows.items[0]}"]')?.textContent.includes(${JSON.stringify(`You answered: ${ANSWER}`)})`, 10000);
    assert.deepEqual(JSON.parse(py(`import json\nx = db.with_task(g, lambda c: db.rows(c, "SELECT state, answer FROM progress WHERE id = ?", ('${rows.items[0]}',)))[0]\nprint(json.dumps([x['state'], x['answer']]))`)),
      ['assumed', ANSWER], 'the answer is kept on the item, which stays assumed until the session updates it');
    await T.until('the status bar says where the answer went', `/Plan/.test(document.querySelector('#status').textContent)`, 15000);
    await T.shot('w75-assumed-answered');
  }));
};
