const { execFileSync } = require('node:child_process');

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
    const py = (code) => execFileSync('python3', ['-c', `import sys; sys.path.insert(0, sys.argv[1]); g = sys.argv[2]\nimport db\n${code}`, scripts, fx.g], { env: process.env, encoding: 'utf8' }).trim();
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
      await T.js(`for (const k of ['progress:chat1', 'sessions']) if (Layout.groupOf(S.layout, k)) await closeTab(k, Layout.groupOf(S.layout, k).id); return 1`);
      for (const [f, v] of Object.entries(keep)) if (v == null) fs.rmSync(path.join(fx.g, f), { force: true }); else fs.writeFileSync(path.join(fx.g, f), v);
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

  step('W75 Progress on a card opens that session\'s panel: goal checks with their proof, its decisions, its parked items, side by side and stacked on a narrow window, then where its work is', async () => withTask(async (rows) => {
    await T.click('#chat-board');
    await T.until('the board', `!!document.querySelector('[data-session-progress="chat1"]')`, 10000);
    await T.click('[data-session-progress="chat1"]');
    await T.until('the Plan session\'s Progress tab', `Tabs.active()?.key === 'progress:chat1' && !!document.querySelector('${PANEL} [data-progress-session]') && document.querySelector('${PANEL} [data-panel-card="parked"]')?.textContent.includes('the retry sends twice')`, 10000);
    assert.deepEqual(await T.js(`const pill = document.querySelector('[data-key="progress:chat1"][data-tab-kind]');
      return [pill?.textContent.includes('Progress: Plan'), document.querySelector('${PANEL} h2').textContent, [...document.querySelectorAll('${PANEL} [data-panel-card]')].map((c) => c.dataset.panelCard), pill?.dataset.area]`),
    [true, 'Progress: Plan', ['goal', 'decisions', 'parked'], 'chat'], 'the tab is named for the session, sits in the Chat area, and shows the three cards in order');
    const text = (id) => T.js(`return document.querySelector('${PANEL} [data-panel-card="${id}"]').textContent`);
    const goal = await text('goal');
    for (const w of ['the reminder names the right technician', 'the reminder test passes', 'Proof: npm test reminders, 12 passed', 'the email shows Dana', 'Not touching', 'the email layout']) assert.ok(goal.includes(w), `Goal checks says ${w}`);
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('${PANEL} [data-goal-check]')].map((c) => c.dataset.goalCheck)`), ['ticked', 'open']);
    const said = await text('decisions');
    assert.ok(said.includes('Read the technician when the reminder is sent') && said.includes('The saved copy goes stale after a reassignment'), 'the decision with its why');
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('${PANEL} [data-parked]')].map((p) => [p.dataset.parked, p.textContent])`),
      [['open', 'the retry sends twiceto decide'], ['decided', 'lint is slowDropped']], 'Plan\'s parked items only: the undecided first, the decided with its outcome');
    const work = await T.js(`return document.querySelector('${PANEL} [data-progress-session]').textContent`);
    assert.ok(work.includes('Reminder reads the current technician') && work.includes('Times are in the technician time zone') && !work.includes('A Build item'), 'its own items only, below the three cards');
    const wide = await T.js(`return [...document.querySelectorAll('${PANEL} [data-panel-card]')].map((c) => Math.round(c.getBoundingClientRect().top))`);
    assert.ok(wide[0] === wide[1] && wide[1] === wide[2], `side by side on a wide window: ${wide}`);
    assert.ok(await T.js(`return ${onScreen(`${PANEL} [data-panel-card]`)} && ${onScreen(`${PANEL} [data-progress-refresh]`)}`), 'the three cards and Refresh are on screen');
    await T.shot('w75-panel-wide');
    const [w, h] = T.win.getContentSize();
    try {
      await T.size(760, h);
      await T.until('the cards stacked', `(() => { const t = [...document.querySelectorAll('${PANEL} [data-panel-card]')].map((c) => c.getBoundingClientRect().top); return t[0] < t[1] && t[1] < t[2]; })()`, 5000);
      assert.ok(await T.js(`return [...document.querySelectorAll('${PANEL} [data-panel-card]')].every((c) => { const r = c.getBoundingClientRect(); return r.width > 0 && r.right <= innerWidth; })`), 'nothing cut off on the right');
      await T.shot('w75-panel-narrow');
    } finally { await T.size(w, h); }
    assert.equal(rows.items.length, 3);
  }));

  step('W75 an assumed item in the panel takes an answer: Send gives it to the session, the item keeps it and says "You answered"', async () => withTask(async (rows, py) => {
    await T.js(`openProgress('chat1'); return 1`);
    const field = `document.querySelector('${PANEL} [data-assumed-answer="${rows.items[0]}"]')`;
    await T.until('the answer field under the assumed item', `!!${field}`, 10000);
    assert.equal(await T.js(`return ${field}.querySelector('button').disabled`), true, 'Send waits for words');
    await T.js(`const i = ${field}.querySelector('input, textarea'); i.focus(); i.value = ${JSON.stringify(ANSWER)}; i.dispatchEvent(new Event('input', { bubbles: true })); return 1`);
    await T.js(`Tabs.repaint('progress:chat1'); return 1`);
    await T.until('the typed answer kept through a repaint, Send on', `${field}?.querySelector('input, textarea').value === ${JSON.stringify(ANSWER)} && !${field}.querySelector('button').disabled`, 5000);
    assert.ok(await T.js(`return ${onScreen(`${PANEL} [data-assumed-answer] button`)}`), 'Send is on screen');
    await T.shot('w75-assumed-typed');
    await T.js(`${field}.querySelector('button').click(); return 1`);
    await T.until('the item says what you answered', `document.querySelector('${PANEL} [data-progress-item="${rows.items[0]}"]')?.textContent.includes(${JSON.stringify(`You answered: ${ANSWER}`)})`, 10000);
    assert.deepEqual(JSON.parse(py(`import json\nx = db.with_task(g, lambda c: db.rows(c, "SELECT state, answer FROM progress WHERE id = ?", ('${rows.items[0]}',)))[0]\nprint(json.dumps([x['state'], x['answer']]))`)),
      ['assumed', ANSWER], 'the answer is kept on the item, which stays assumed until the session updates it');
    assert.ok(await T.js(`return /Plan/.test(document.querySelector('#status').textContent)`), 'the status bar says where the answer went');
    await T.shot('w75-assumed-answered');
  }));
};
