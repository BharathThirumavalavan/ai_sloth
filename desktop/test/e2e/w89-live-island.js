module.exports = (step, T) => {
  const { assert, fs, path, fx } = T;
  const SHOTS = process.env.ISLAND_SHOTS;
  const shot = async (name) => { await T.shot(name); if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); fs.writeFileSync(path.join(SHOTS, `${name}.png`), (await T.wc.capturePage()).toPNG()); } };
  const GOAL = 'Research what is the best chat experience that we are missing out on';
  const ISL = `document.querySelector('[data-island]')`;
  const row = (at, agent, working_on, state) => `${JSON.stringify({ at, agent, parent: 'chat1', working_on, progress: null, from_message: null, state })}\n`;

  step('W89 the live island says Working while the session itself works, and Idle once it stops', async () => {
    const says = (word, spins) => async () => {
      await T.js('return refreshTeam(true)');
      return T.js(`const e = ${ISL}; return !!e && !e.hidden && e.querySelector('.isl-word').textContent === '${word}' && e.querySelector('.isl-spin').hidden === ${!spins} && e.querySelector('.isl-idle').hidden === ${spins}`);
    };
    await T.openSession();
    try {
      T.states({ [T.SESSION]: 'idle' });
      await T.until('Idle with its dot at first', says('Idle', false), 10000);
      T.states({ [T.SESSION]: 'working' });
      await T.until('Working with the spinner, with no helper agent', says('Working', true), 10000);
      await shot('w89-island-working');
      T.states({ [T.SESSION]: 'idle' });
      await T.until('Idle again', says('Idle', false), 10000);
    } finally {
      T.states({ [T.SESSION]: 'idle' });
    }
  });

  step('W89 the live island: a pill at the chat\'s top right; hover shows the goal; a click opens goal, agents, last decision and last parked; a parked line pops it out', async () => {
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
      await T.closeAllTabs();
      await T.js('return readTeam()');
      await T.openSession();
      await T.until('the island with one agent working and the goal checks 0/1', `!${ISL}.hidden && ${ISL}.querySelector('.isl-word').textContent === '1 agent working' && ${ISL}.querySelector('.isl-goal').textContent === 'flag0/1'`, 10000);
      const rest = await T.js(`const r = ${ISL}.querySelector('.isl').getBoundingClientRect(), c = document.querySelector('#chat-col').getBoundingClientRect();
        return [${ISL}.querySelector('.isl').offsetHeight, c.right - r.right <= 24 && c.right - r.right >= 8, r.top - c.top <= 16, getComputedStyle(${ISL}.querySelector('.isl-a')).opacity, ${ISL}.querySelector('.isl-head').getAttribute('aria-expanded'),
          ${ISL}.querySelector('.isl-head').getAttribute('aria-label').includes('0 of 1 goal checks done')]`);
      assert.deepEqual(rest, [32, true, true, '0', 'false', true], 'a 32 px chip at the top right of the chat, the title folded away, the goal checks in its name');
      const look = await T.js(`const s = getComputedStyle(${ISL}.querySelector('.isl')), f = getComputedStyle(document.querySelector('#chat-box'), '::before');
        return [s.borderRadius, s.backdropFilter, s.backgroundColor.includes('/'), f.content, f.height, f.pointerEvents, getComputedStyle(document.querySelector('#chat')).paddingTop !== '60px']`);
      assert.deepEqual(look, ['8px', 'none', false, '""', '28px', 'none', true], 'M3\'s elevated chip: 8 px corners on a solid surface, and a 28 px fade at the chat top; no room kept above the messages');
      const shows = (part) => T.js(`const e = ${ISL}.querySelector('${part}'), r = e.getBoundingClientRect(), b = ${ISL}.querySelector('.isl').getBoundingClientRect(); return getComputedStyle(e).display !== 'none' && r.width > 0 && r.left >= b.left && r.right <= b.right`);
      assert.deepEqual([await shows('.isl-spin'), await shows('.isl-word'), await shows('.isl-chev'), await shows('.isl-idle')], [true, true, true, false], 'with no pointer on it: the spinner, the words and the arrow, all inside the chip');
      await shot('w89-island-rest');
      const under = await T.js(`const ch = document.querySelector('#chat'), b = ${ISL}.querySelector('.isl').getBoundingClientRect();
        const m = document.querySelector('#items table'); ch.scrollTop += m.getBoundingClientRect().top - b.top - 10;
        const r = m.getBoundingClientRect(); return r.top < b.bottom && r.bottom > b.top && r.right > b.left && document.elementFromPoint(b.left + 10, b.top + 16).closest('[data-island]') != null`);
      assert.equal(under, true, 'a message table scrolls under the pill, and the pill stays on top');
      await T.sleep(300);
      await shot('w89-island-scrolled');
      await T.js(`document.querySelector('#chat').scrollTop = 0; return 1`);

      const [x, y] = await T.js(`const r = ${ISL}.querySelector('.isl-head').getBoundingClientRect(); return [Math.round(r.right - 20), Math.round(r.top + r.height / 2)]`);
      T.wc.sendInputEvent({ type: 'mouseMove', x, y });
      await T.sleep(700);
      const hover = await T.js(`const t = ${ISL}.querySelector('.isl-title'); return [t.textContent, getComputedStyle(${ISL}.querySelector('.isl-a')).opacity, t.getBoundingClientRect().width > 100,
        ${ISL}.querySelector('.isl-hint').textContent, Math.round(${ISL}.querySelector('.isl').getBoundingClientRect().height)]`);
      assert.deepEqual(hover, [GOAL, '1', true, 'checking the card closes', 32], 'hover widens it in place to the full goal and what the agent works on');
      await shot('w89-island-hover');

      await T.click('[data-island] .isl-head');
      await T.until('the card open', `${ISL}.querySelector('.isl-head').getAttribute('aria-expanded') === 'true' && !${ISL}.querySelector('.isl-body').hidden`, 5000);
      const open = await T.js(`const b = ${ISL}.querySelector('.isl-body'); return [b.querySelectorAll('.isl-div').length, [...b.querySelectorAll('.isl-text')].map((t) => t.textContent),
        b.querySelector('[aria-label="Open the goal file"]') != null, b.querySelector('[aria-label="Open all decisions"]') != null, b.querySelector('[aria-label="Open all parked items"]') != null,
        Math.round(${ISL}.querySelector('.isl').getBoundingClientRect().width) >= 480, b.firstChild.nodeType]`);
      assert.deepEqual(open, [2, ['Goal · 0 of 1 check', 'checking the card closes', 'read composer.js', 'A comment answers the card', 'Second question card style'], true, true, true, true, 1],
        'goal row, the running and the done agent, the last decision and the last parked item, each with its open button');
      await shot('w89-island-open');
      await T.js(`${ISL}.querySelector('[aria-label="Open the goal file"]').focus(); return 1`);
      T.key('Escape');
      await T.until('Escape folds it', `${ISL}.querySelector('.isl-head').getAttribute('aria-expanded') === 'false'`, 3000);
      T.wc.sendInputEvent({ type: 'mouseMove', x: x - 600, y: y + 300 });
      await T.js('document.activeElement.blur(); return 1');
      await T.js(`${ISL}.querySelector('.isl-head').click(); return 1`);
      await T.until('the card opens again', `!!${ISL}.querySelector('[aria-label="Open all decisions"]')`, 3000);
      await T.js(`${ISL}.querySelector('[aria-label="Open all decisions"]').click(); return 1`);
      const DEC = `document.querySelector('#pane-progress [data-panel-card="decisions"]')`;
      await T.until('Open all decisions lands on the Decisions card, flashed', `${DEC}?.classList.contains('isl-flash')`, 8000);
      await T.until('the Decisions card is scrolled into view', `(() => { const r = ${DEC}.getBoundingClientRect(), p = document.querySelector('#progress-pane').getBoundingClientRect(); return r.top >= p.top - 1 && r.top < p.bottom; })()`, 3000);
      await shot('w89-island-decisions');
      await T.js('setPane(false); return 1');

      fs.appendFileSync(path.join(fx.g, 'docs', 'parked.md'), '- 2026-12-19 · Plan: Dark mode for the panel\n');
      await T.until('the parked pop-out', `${ISL}.querySelector('.isl').dataset.kind === 'parked' && ${ISL}.querySelector('.isl-said').textContent === 'Dark mode for the panel'`, 10000);
      await T.sleep(900);
      await shot('w89-island-parked');
      assert.equal(await T.js(`return ${ISL}.querySelector('[aria-live]').textContent`), 'Parked: Dark mode for the panel', 'the event is announced');

      fs.writeFileSync(path.join(fx.g, 'docs', 'goals', 'chat1.md'), `# Goal\n**By the end:** ${GOAL}\n**How we'll know:**\n- [x] a list of three ideas\n  Proof: listed in notes\n`);
      await T.until('the goal chip at 1/1', `${ISL}.querySelector('.isl-goal').textContent === 'flag1/1'`, 10000);
      assert.match(await T.js(`return ${ISL}.querySelector('.isl-goal').className`), /isl-up-[ab]/, 'the chip bumps once when a check is ticked');

      // The session's Agent tool hooks, run through the real handler with the payloads Claude Code sends.
      const hook = (e) => py(`import activity, json\nfrom pathlib import Path\nactivity.hook(Path(g), 'chat1', json.loads(${JSON.stringify(JSON.stringify(e))}))`);
      const args = { description: 'Check the island in the window', prompt: 'Look at the island', run_in_background: true };
      hook({ hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_input: args, tool_use_id: 'toolu_w89' });
      await T.until('the hook\'s agent counted and shown as the hint', `${ISL}.querySelector('.isl-word').textContent === '2 agents working' && ${ISL}.querySelector('.isl-hint').textContent === 'Check the island in the window' && ${ISL}.querySelector('.isl-said').textContent === 'Check the island in the window'`, 10000);
      hook({ hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_input: args, tool_response: { isAsync: true, status: 'async_launched', agentId: 'aw89' } });
      hook({ hook_event_name: 'SubagentStop', agent_id: 'aw89', agent_type: 'general-purpose' });
      await T.until('its stop marks it done', `${ISL}.querySelector('.isl-word').textContent === '1 agent working' && ${ISL}.querySelector('.isl-kind').textContent === 'Agent done'`, 10000);
      await T.click('[data-island] .isl-head');
      await T.until('the done row in the card', `[...${ISL}.querySelectorAll('.isl-row')].some((r) => r.textContent.includes('Check the island in the window') && r.querySelector('[aria-label^="Remove"]'))`, 5000);
      await shot('w89-island-agent-done');
      hook({ hook_event_name: 'SessionEnd', reason: 'other' });
      await T.until('the session\'s end closes its last working agent', `${ISL}.querySelector('.isl-idle') && !${ISL}.querySelector('.isl-idle').hidden`, 10000);
      T.key('Escape');
      fs.writeFileSync(path.join(fx.g, 'docs', 'goals', 'chat1.md'), `# Goal\n**By the end:** ${GOAL}\n`);
      await T.until('a goal with no checks says so', `${ISL}.querySelector('.isl-text')?.textContent === 'Goal · no checks yet' && ${ISL}.querySelector('.isl-goal').hidden`, 10000);
      T.wc.sendInputEvent({ type: 'mouseMove', x: x - 600, y: y + 300 });
      await T.js(`${ISL}.setOpen(false); document.activeElement.blur(); return 1`);
      await T.until('the chip at rest', `${ISL}.querySelector('.isl').getBoundingClientRect().width < 120`, 8000);
      assert.deepEqual([await T.js(`return ${ISL}.querySelector('.isl-word').textContent`), await shows('.isl-idle'), await shows('.isl-word'), await shows('.isl-chev'), await shows('.isl-spin'), await T.js(`return ${ISL}.querySelector('.isl-head').textContent.includes('check')`)],
        ['Idle', true, true, true, false, false], 'idle, with no pointer on it: a dot, the word Idle and the arrow, never a tick');
      await shot('w89-island-idle');
    } finally {
      if (decision) py(`c = db.task_db(g)\nc.execute("DELETE FROM decisions WHERE id = '${decision}'")\nc.commit()`);
      for (const [f, v] of Object.entries(keep)) if (v == null) fs.rmSync(path.join(fx.g, f), { force: true }); else fs.writeFileSync(path.join(fx.g, f), v);
      await T.js('return readTeam()');
    }
  });
};
