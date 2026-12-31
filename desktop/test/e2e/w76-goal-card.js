module.exports = (step, T) => {
  const { assert } = T;
  const CARD = '#goal-card [data-goal-card="chat2"]';
  const onScreen = (sel) => `[...document.querySelectorAll(${JSON.stringify(sel)})].every((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; })`;

  async function withBrainstorm(run) {
    const { fx, fs, path } = T, keep = {};
    for (const f of ['group.json', 'talk-sent.jsonl']) keep[f] = fs.existsSync(path.join(fx.g, f)) ? fs.readFileSync(path.join(fx.g, f), 'utf8') : null;
    const statesFile = path.join(fx.hcDir, 'states.json'), statesWere = fs.readFileSync(statesFile, 'utf8');
    const goal = path.join(fx.g, 'docs', 'goals', 'chat2.md'), j = JSON.parse(keep['group.json']);
    try {
      fs.writeFileSync(path.join(fx.g, 'group.json'), JSON.stringify({ ...j, front: 'ai_sloth', agents: { ...j.agents,
        chat2: { role: 'helper', helper: true, model: 'opus', effort: 'medium', label: 'Brainstorm', step: 'brainstorm', handoff: path.join(fx.g, 'docs', 'handoffs', 'chat2.md') } },
      cwd: { ...j.cwd, chat2: j.cwd.coordinator }, sessions: { ...j.sessions, chat2: 's2' } }));
      T.states({ chat2: 'idle' });
      await T.js('return readTeam()');
      await T.openSession('chat2');
      await run(goal);
    } finally {
      for (const [f, v] of Object.entries(keep)) if (v === null) fs.rmSync(path.join(fx.g, f), { force: true }); else fs.writeFileSync(path.join(fx.g, f), v);
      fs.writeFileSync(statesFile, statesWere);
      fs.rmSync(goal, { force: true });
      await T.js('GOAL_DRAFTS.clear(); return readTeam()');
    }
  }

  step('W76 a session started plainly shows one empty Set the goal card in its chat: By the end, How we\'ll know, + Not touching, Set goal off saying what is missing, and Skip; filled, Set goal turns on; Ctrl+Enter writes the goal in the owner\'s words, tells the session once, and the card goes', async () => withBrainstorm(async (goal) => {
    await T.until('the Goal card in the chat', `!!document.querySelector('${CARD}')`, 10000);
    const empty = await T.js(`const c = document.querySelector('${CARD}'), send = c.querySelector('[data-goal="send"]'), s = getComputedStyle(c);
      return [c.querySelector('h3').textContent, [...c.querySelectorAll('[data-goal-field] textarea')].map((i) => [i.getAttribute('aria-label'), i.value]),
        c.querySelector('[data-goal="not-touching"]')?.textContent, send.disabled, send.textContent, send.dataset.tip, c.querySelector('[data-goal="skip"]')?.textContent,
        document.querySelectorAll('#goal-card [data-goal-card]').length, parseFloat(s.borderTopLeftRadius) >= 24, s.borderTopWidth]`);
    assert.deepEqual(empty, ['Set the goal', [['By the end', ''], ['How we\'ll know', '']], 'addNot touching', true, 'Set goal', 'Write By the end first', 'Skip', 1, true, '0px'],
      'two empty fields, Not touching behind its button, Set goal off saying what is missing, Skip beside it, one rounded card without an outline');
    const [w, h] = T.win.getContentSize();
    try {
      for (const target of [900, 400]) {
        const chat = await T.js(`return document.querySelector('#chat').clientWidth`);
        await T.size(w + target - chat, h);
        await T.until(`the chat at ${target} px`, `Math.abs(document.querySelector('#chat').clientWidth - ${target}) <= 2`, 5000);
        assert.ok(await T.js(`return ${onScreen(`${CARD} button`)} && document.querySelector('${CARD}').scrollWidth <= document.querySelector('${CARD}').clientWidth`), `Set goal, Skip and + Not touching are on screen and not cut off at a ${target} px chat`);
        if (target === 400) await T.shot('w76-goal-card-400');
      }
    } finally { await T.size(w, h); }
    await T.shot('w76-goal-card-empty');
    await T.js(`document.querySelector('${CARD} [data-goal="not-touching"]').click(); return 1`);
    assert.deepEqual(await T.js(`const c = document.querySelector('${CARD}'); return [!!c.querySelector('[data-goal="not-touching"]'), document.activeElement === c.querySelector('[data-goal-field="not_touching"] textarea')]`), [false, true], 'the button opens the Not touching field and puts the cursor in it');
    await T.js(`for (const [f, v] of [['by_end', 'Brainstorm the reminder retry'], ['checks', 'Five cases written\\nThe owner agrees with them'], ['not_touching', 'The code']]) {
      const i = document.querySelector('${CARD} [data-goal-field="' + f + '"] textarea'); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); } return 1`);
    assert.deepEqual(await T.js(`const s = document.querySelector('${CARD} [data-goal="send"]'); return [s.disabled, s.textContent, s.dataset.tip]`), [false, 'Set goal', 'Set goal (Ctrl+Enter)'], 'with By the end written, Set goal is on');
    await T.shot('w76-goal-card-filled');
    await T.js(`document.querySelector('${CARD} [data-goal-field="checks"] textarea').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true })); return 1`);
    await T.until('the card gone and the goal said once in the chat', `!document.querySelector('${CARD}') && [...document.querySelectorAll('#items .you .bubble')].some((b) => b.textContent.startsWith('My goal for this session'))`, 10000);
    assert.equal(T.fs.readFileSync(goal, 'utf8'), '**By the end:** Brainstorm the reminder retry\n**How we\'ll know:**\n- [ ] Five cases written\n- [ ] The owner agrees with them\n**Not touching:** The code\n', 'the goal file holds the owner\'s words');
    assert.equal(T.fx.rows('talk-sent.jsonl').filter((r) => r.to === 'chat2' && r.text.startsWith('My goal')).length, 1, 'one message to the session');
    await T.sleep(400);
    await T.shot('w76-goal-card-sent');
  }));

  step('W76 the goal page is filed under Goals in Docs, titled once with the session\'s name and made by it, its three labels in one style', async () => withBrainstorm(async (goal) => {
    T.fs.mkdirSync(T.path.dirname(goal), { recursive: true });
    T.fs.writeFileSync(goal, '**By the end:** Brainstorm the reminder retry\n**How we\'ll know:**\n- [ ] Five cases written\n**Not touching:** The code\n');
    await T.js(`setLayout({ ...S.layout, activity: 'notes', sideOpen: true }); TD.key = ''; await refreshTaskDocs(); return 1`);
    await T.until('a Goals section with the goal', `!!document.querySelector('[data-group="taskdocs:goal"] .fold-inner')?.textContent.includes('Goal: Brainstorm')`, 10000);
    const listed = await T.js(`const d = TD.docs.find((x) => x.path === 'docs/goals/chat2.md'); return [d.kind, d.title, byName(d.by), document.querySelector('[data-group="taskdocs:goal"] .fold-name').textContent,
      document.querySelector('[data-group="taskdocs:handoff"]')?.textContent.includes('Goal') || false]`);
    assert.deepEqual(listed, ['goal', 'Goal: Brainstorm', 'Brainstorm', 'Goals', false], 'under Goals, never Handoffs, named for the session, not its inner id');
    await T.js(`openDoc(TD.docs.find((x) => x.path === 'docs/goals/chat2.md').slug); return 1`);
    await T.until('the goal page open', `[...document.querySelectorAll('strong')].some((s) => s.textContent.startsWith('Not touching'))`, 10000);
    const page = await T.js(`const labels = [...document.querySelectorAll('.fv-md strong, .fv-md h4')].filter((s) => /^(By the end|How we'll know|Not touching):$/.test(s.textContent) && s.getClientRects().length);
      return [labels.map((s) => s.textContent), new Set(labels.map((s) => ['color', 'fontWeight', 'fontSize'].map((p) => getComputedStyle(s)[p]).join())).size,
        [...document.querySelectorAll('h1, h2, h3')].filter((x) => x.getClientRects().length && /goal/i.test(x.textContent)).length]`);
    assert.deepEqual(page.slice(0, 2), [['By the end:', 'How we\'ll know:', 'Not touching:'], 1], 'the three labels share one style');
    assert.ok(page[2] <= 1, `"Goal" heads the page once at most: ${page[2]}`);
    await T.shot('w76-goal-page');
  }));
};
