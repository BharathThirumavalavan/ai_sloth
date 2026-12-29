module.exports = (step, T) => {
  const { assert, fs, path, fx } = T;
  const SHOTS = process.env.ISLAND_SHOTS;
  const shot = async (name) => { await T.shot(name); if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); fs.writeFileSync(path.join(SHOTS, `${name}.png`), (await T.wc.capturePage()).toPNG()); } };
  const GOAL = 'Research what is the best chat experience that we are missing out on';
  const ISL = `document.querySelector('[data-island]')`;
  const row = (at, agent, working_on, state) => `${JSON.stringify({ at, agent, parent: 'chat1', working_on, progress: null, from_message: null, state })}\n`;

  step('W89 the live island names the work while the session itself works, says Needs you while it waits, and Idle once it stops', async () => {
    const says = (word, spins) => async () => {
      await T.js('return refreshTeam(true)');
      return T.js(`const e = ${ISL}; return !!e && !e.hidden && e.querySelector('.isl-word').textContent === '${word}' && e.querySelector('.isl-spin').hidden === ${!spins} && e.querySelector('.isl-idle').hidden === ${spins}`);
    };
    await T.openSession();
    try {
      T.states({ [T.SESSION]: 'idle' });
      await T.until('Idle with its dot at first', says('Idle', false), 10000);
      T.states({ [T.SESSION]: 'working' });
      await T.until('the name of the work with the spinner, with no helper agent', async () => (await says('Idle', false)()) === false && T.js(`const e = ${ISL}; return !e.querySelector('.isl-spin').hidden && !['', 'Working', 'Idle'].includes(e.querySelector('.isl-word').textContent)`), 10000);
      T.states({ [T.SESSION]: 'blocked' });
      await T.until('Needs you while it waits', says('Needs you', false), 10000);
      await shot('w89-island-working');
      T.states({ [T.SESSION]: 'idle' });
      await T.until('Idle again', says('Idle', false), 10000);
    } finally {
      T.states({ [T.SESSION]: 'idle' });
    }
  });

  step('W89 a test and a script in the background: the island says what it waits for and since when, tells when each starts, finishes or fails, and Needs you blinks until answered', async () => {
    const file = path.join(fx.g, 'progress.jsonl'), kept = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null, output = path.join(fx.g, 'w89-output.txt');
    const button = `${ISL}.querySelector('.isl')`, at = (min) => new Date(Date.now() - min * 60000).toISOString().replace(/\.\d+Z$/, 'Z');
    const job = (id, name, state, more, when = 0) => fs.appendFileSync(file, `${JSON.stringify({ at: at(when), agent: `${T.SESSION}/${id}`, parent: T.SESSION, working_on: name, progress: null, from_message: null, state, job: { id, what: name, kind: 'test', output, started: at(6), ...more } })}\n`);
    const opens = (kind, words) => T.until(`opens for ${kind}`, `${button}.dataset.kind === '${kind}' && ${button}.querySelector('.isl-kind').textContent === '${words}'`, 15000);
    const small = () => T.until('small again', `!${button}.dataset.kind`, 15000);
    const says = (words) => T.until(words, `${ISL}.querySelector('.isl-word')?.textContent === ${JSON.stringify(words)}`, 10000);
    fs.writeFileSync(output, 'running 12 tests\n');
    try {
      await T.openSession();
      T.states({ [T.SESSION]: 'idle' });
      await T.js('return refreshTeam(true)');
      job('b1', 'Window tests', 'working', {}, 6);
      await opens('began', 'Started in the background');
      await shot('w89-job-started');
      await small();
      await says('Waiting for Window tests');
      await T.sleep(700);
      assert.deepEqual(await T.js(`const e = ${ISL}, q = (c) => e.querySelector(c); return [q('.isl-since').textContent.startsWith('since '), q('.isl-spin').hidden, q('.isl-wait').hidden, q('.isl-more').hidden, q('.isl-wait [data-icon] > .icon') && getComputedStyle(q('.isl-wait [data-icon] > .icon')).animationName, q('.isl').getBoundingClientRect().height]`), [true, true, false, true, 'icon-flip', 40]);
      await shot('w89-job-waiting');
      job('b2', 'Build the app', 'working', { kind: 'script' });
      await says('Waiting for 2 things');
      T.states({ [T.SESSION]: 'working' });
      await T.until('its own work, and what runs beside it', async () => { await T.js('return refreshTeam(true)'); return T.js(`const m = ${ISL}.querySelector('.isl-more'); return !!m && !m.hidden && m.textContent.includes('2 in background')`); }, 10000);
      await small();
      await shot('w89-job-beside');
      await T.click('[data-island] .isl');
      await T.until('both under Happening now', `document.querySelectorAll('#pane-progress button[data-agent="working"]').length === 2`, 8000);
      await shot('w89-job-sheet');
      await T.js(`document.querySelector('#pane-progress button[data-agent="working"]').click(); return 1`);
      await T.until('its output opens', `Tabs.active()?.key === ${JSON.stringify(`doc:${output}`)} && D.code?.getValue()?.includes('running 12 tests')`, 15000);
      await T.openSession();
      job('b1', 'Window tests', 'done', {});
      await opens('finished', 'Finished in 6 min');
      await shot('w89-job-finished');
      job('b2', 'Build the app', 'done', { kind: 'script', failed: true });
      await opens('failed', 'Failed after 6 min');
      await shot('w89-job-failed');
      await small();
      T.states({ [T.SESSION]: 'blocked' });
      await T.js('return refreshTeam(true)');
      await says('Needs you');
      assert.deepEqual(await T.js(`const s = getComputedStyle(${ISL}.querySelector('.isl-idle')), r = getComputedStyle(${ISL}.querySelector('.isl-idle'), '::after'); return [s.animationName, s.animationIterationCount, r.animationName, r.animationIterationCount]`), ['unread-blink', 'infinite', 'blink-ring', 'infinite']);
      await shot('w89-needs-you');
    } finally {
      T.states({ [T.SESSION]: 'idle' });
      if (kept === null) fs.rmSync(file, { force: true }); else fs.writeFileSync(file, kept);
      fs.rmSync(output, { force: true });
      await T.js(`await setPane(false); return closeTab(${JSON.stringify(`doc:${output}`)})`);
    }
  });

  step('W89 the status card: small at rest; an agent, a goal check, a decision or a parked item opens it for 6 seconds, then it shrinks with a red dot; a click opens the Progress sheet over the chat and clears the dot', async () => {
    const keep = {}, files = ['group.json', 'progress.jsonl', 'docs/parked.md', 'docs/goals/chat1.md'];
    for (const f of files) keep[f] = fs.existsSync(path.join(fx.g, f)) ? fs.readFileSync(path.join(fx.g, f), 'utf8') : null;
    const scripts = path.join(process.env.CLAUDE_GROUP_SKILL || path.join(__dirname, '../../../skill'), 'scripts');
    const py = (code) => fx.python(['-c', `import sys; sys.path.insert(0, sys.argv[1]); g = sys.argv[2]\nimport db\n${code}`, scripts, fx.g]).trim();
    let decision = null;
    try {
      const j = JSON.parse(keep['group.json']);
      fs.writeFileSync(path.join(fx.g, 'group.json'), JSON.stringify({ ...j, front: 'ai_sloth', agents: { ...j.agents, chat1: { role: 'helper', helper: true, label: 'Plan', step: 'plan' } } }));
      // The file watcher misses a folder made inside a folder it has not seen yet, so docs comes first.
      fs.mkdirSync(path.join(fx.g, 'docs'), { recursive: true });
      await T.sleep(300);
      fs.mkdirSync(path.join(fx.g, 'docs', 'goals'), { recursive: true });
      fs.writeFileSync(path.join(fx.g, 'docs', 'goals', 'chat1.md'), `# Goal\n**By the end:** ${GOAL}\n**How we'll know:**\n- [ ] a list of three ideas\n`);
      fs.writeFileSync(path.join(fx.g, 'docs', 'parked.md'), '# Parked\n\n- 2026-12-19 · Plan: Second question card style\n');
      const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
      fs.writeFileSync(path.join(fx.g, 'progress.jsonl'), row(now, 'chat1/look', 'checking the card closes', 'working') + row(now, 'chat1/read', 'read composer.js', 'done'));
      decision = py(`print(db.add_decision(g, what='A comment answers the card', reason='The session keeps waiting otherwise', by='agent:chat1'))`);
      T.states({ [T.SESSION]: 'working' });
      await T.closeAllTabs();
      await T.js('return readTeam()');
      await T.openSession();
      const button = `${ISL}.querySelector('.isl')`, dot = `${ISL}.querySelector('.unread-dot')`, PANEL = `document.querySelector('#pane-progress')`;
      await T.js(`await setPane(false); ProgressSeen.look({ who: 'chat1', s: null, agents: [], decisions: [], parked: [] }); return 1`);
      await T.until('the small card names the goal', `!${ISL}.hidden && !${button}.dataset.kind && ${ISL}.querySelector('.isl-word').textContent === ${JSON.stringify(GOAL)} && !${ISL}.querySelector('.isl-spin').hidden`, 32000);
      const place = () => T.js(`const r = ${button}.getBoundingClientRect(), c = document.querySelector('#chat-col').getBoundingClientRect(); return [Math.round(r.height), Math.round(c.right - r.right), Math.round(r.top - c.top), r.width < 380]`);
      await T.sleep(700);
      assert.deepEqual(await place(), [40, 16, 8, true], 'a 40 px card at the chat\'s top right, a long goal cut');
      await shot('w89-small');

      const goal = path.join(fx.g, 'docs', 'goals', 'chat1.md'), parked = path.join(fx.g, 'docs', 'parked.md');
      const opens = (kind, words, text) => T.until(`opens for ${kind}`, `${button}.dataset.kind === '${kind}' && ${button}.querySelector('.isl-kind').textContent === '${words}' && ${button}.querySelector('.isl-said').textContent === '${text}'`, 15000);
      const shrinks = () => T.until('small again', `!${button}.dataset.kind`, 9000);
      fs.appendFileSync(path.join(fx.g, 'progress.jsonl'), row(now, 'chat1/late', 'a later agent', 'working'));
      await opens('started', 'Agent started', 'a later agent');
      const from = Date.now();
      await T.sleep(800);
      assert.equal((await place())[0] >= 52, true, 'the full card is taller');
      assert.equal(await T.js(`return ${ISL}.querySelector('[aria-live]').textContent`), 'Agent started: a later agent', 'the event is announced');
      await shot('w89-agent-started');
      await shrinks();
      assert.ok(Date.now() - from > 4500, 'it stays full for about 6 seconds');
      fs.appendFileSync(parked, '- 2026-12-19 · Plan: Dark mode for the panel\n');
      fs.writeFileSync(goal, `# Goal\n**By the end:** ${GOAL}\n**How we'll know:**\n- [x] a list of three ideas\n  Proof: listed in notes\n`);
      await T.until('both events, one after the other', `(window.__kinds ||= new Set()).add(${button}.dataset.kind) && ['checked', 'parked'].every((k) => window.__kinds.has(k))`, 25000);
      await shot('w89-parked');
      await shrinks();
      await T.until('the red dot', `!!${dot} && !${dot}.parentElement.hidden`, 3000);
      assert.deepEqual(await T.js(`const s = getComputedStyle(${dot}); return [s.width, s.animationName, s.animationIterationCount, ${button}.getAttribute('aria-label').includes('Something new')]`), ['6px', 'unread-blink', '5', true], 'Material\'s small badge, five blinks');
      await T.js(`${dot}.getAnimations().forEach((a) => a.finish()); return 1`);
      assert.equal(await T.js(`return getComputedStyle(${dot}).opacity`), '1', 'then it stays');
      await shot('w89-dot');

      const box = () => T.js(`const r = document.querySelector('#chat').getBoundingClientRect(); return [r.left, r.top, r.width, r.height]`), before = await box();
      await T.click('[data-island] .isl');
      await T.until('the sheet', `!document.querySelector('#progress-pane').hidden && document.activeElement.id === 'pane-close' && !!${PANEL}.querySelector('[data-pane-tile]')`, 8000);
      await T.sleep(700);
      assert.deepEqual(await box(), before, 'the chat under the sheet does not move or shrink');
      assert.deepEqual(await T.js(`const p = document.querySelector('#progress-pane').getBoundingClientRect(), c = document.querySelector('#page-chat').getBoundingClientRect(); return [p.width <= 400, Math.round(c.right - p.right), Math.round(p.top - c.top), document.querySelector('#chat-col').inert, !document.querySelector('#pane-scrim').hidden, ${ISL}.hidden]`),
        [true, 16, 16, true, true, true], 'Material\'s modal side sheet, 16 px from the edges, over a dimmed chat');
      assert.deepEqual(await T.js(`return [...${PANEL}.querySelectorAll('[data-pane-tile]')].map((t) => [t.dataset.paneTile, t.getAttribute('aria-pressed'), t.lastElementChild.textContent])`), [['goal', 'true', '1/1done'], ['parked', 'false', '2parked'], ['decisions', 'false', '1decided']]);
      assert.equal(await T.js(`return ${PANEL}.querySelector('[data-happening="running"]').textContent.includes('a later agent')`), true, 'the running agent under Happening now');
      const happened = await T.js(`return [...${PANEL}.querySelectorAll('[data-happened]')].map((r) => [r.dataset.happened, r.textContent, 'new' in r.dataset])`);
      assert.ok(happened.some(([k, t, fresh]) => k === 'parked' && t.includes('Dark mode for the panel') && fresh) && happened.some(([k, , fresh]) => k === 'check' && fresh), `what came since is marked New: ${JSON.stringify(happened)}`);
      await shot('w89-sheet-goal');
      for (const [tile, words] of [['decisions', 'A comment answers the card'], ['parked', 'Second question card style']]) {
        await T.click(`[data-pane-tile="${tile}"]`);
        await T.until(`${tile} shown`, `${PANEL}.querySelector('[data-panel-card="${tile}"]')?.textContent.includes('${words}')`, 8000);
      }
      await shot('w89-sheet-parked');
      T.key('Escape');
      await T.until('Escape closes it; the card is back with no dot', `document.querySelector('#progress-pane').hidden && !document.querySelector('#chat-col').inert && !${ISL}.hidden && !${dot}`, 8000);
      await T.js(`await setPane(true); return 1`);
      await T.sleep(600);
      const [x, y] = await T.js(`const r = document.querySelector('#page-chat').getBoundingClientRect(); return [Math.round(r.left + 60), Math.round(r.top + 200)]`);
      for (const type of ['mouseDown', 'mouseUp']) T.wc.sendInputEvent({ type, x, y, button: 'left', clickCount: 1 });
      await T.until('a click beside the sheet closes it', `document.querySelector('#progress-pane').hidden`, 8000);
      await T.js(`await setPane(true); return 1`);
      for (const [tile, file, words] of [['parked', 'docs/parked.md', 'Dark mode for the panel'], ['goal', 'docs/goals/chat1.md', 'a list of three ideas']]) {
        await T.js(`await setPane(true); return 1`);
        await T.click(`[data-pane-tile="${tile}"]`);
        await T.until(`the ${tile} file button`, `!!${PANEL}.querySelector('[data-note-file="${file}"]')`, 8000);
        await T.js(`${PANEL}.querySelector('[data-note-file="${file}"]').click(); return 1`);
        await T.until(`${file} open and readable, the sheet closed`, `document.querySelector('#progress-pane').hidden && Tabs.active()?.kind === 'taskdoc' && document.querySelector('#main').innerText.includes('${words}')`, 10000);
        await shot(`w89-file-${tile}`);
        await T.openSession('chat1');
      }
      await T.js(`paneTile = 'goal'; return 1`);
    } finally {
      await T.js('return setPane(false)');
      if (decision) py(`c = db.task_db(g)\nc.execute("DELETE FROM decisions WHERE id = '${decision}'")\nc.commit()`);
      for (const [f, v] of Object.entries(keep)) if (v === null) fs.rmSync(path.join(fx.g, f), { force: true }); else fs.writeFileSync(path.join(fx.g, f), v);
      await T.js('return readTeam()');
    }
  });
};
