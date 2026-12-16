module.exports = (step, T) => {
  const { assert } = T;
  const DIALOG = `document.querySelector('[data-scm-dialog="chat-new"]')`;
  const onScreen = (sel) => `[...document.querySelectorAll(${JSON.stringify(sel)})].every((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; })`;

  step('W69 with no session the chat says how to start one with the + in Sessions, and the message box is off', async () => {
    const { fx, fs, path } = T, gj = path.join(fx.g, 'group.json'), was = fs.readFileSync(gj, 'utf8');
    const j = JSON.parse(was);
    try {
      fs.writeFileSync(gj, JSON.stringify({ ...j, front: 'ai_sloth', agents: Object.fromEntries(Object.entries(j.agents || {}).filter(([, a]) => !a?.helper)) }));
      await T.js(`setLayout({ ...S.layout, activity: 'chat', sideOpen: true }); showChat(); return readTeam()`);
      await T.until('no session open, the empty state shown', `S.chatWith === null && !document.querySelector('#chat-empty').hidden`, 8000);
      assert.deepEqual(await T.js(`const e = document.querySelector('#chat-empty'); return [e.textContent, msg.disabled, msg.placeholder, document.querySelector('#send')?.disabled, !!e.querySelector('button'), document.querySelectorAll('#grp-chats [data-chat]').length, ${onScreen('#chat-new')}, ${onScreen('#chat-empty')}]`),
        ['forumNo session yetStart one with + in Sessions.', true, 'Start a session with + in Sessions to write here.', true, false, 0, true, true],
        'the title and the way to start, no second start button, the box off with a hint; the + is on screen');
      await T.shot('w69-no-session');
    } finally {
      fs.writeFileSync(gj, was);
      await T.js('return readTeam()');
    }
  });

  step('W70 the one + in Sessions starts a session of a type: Plan opens with the Plan type\'s model and code switch, gets its own chat row named Plan', async () => {
    const { fx, fs, path } = T, gj = path.join(fx.g, 'group.json'), was = fs.readFileSync(gj, 'utf8');
    const statesFile = path.join(fx.hcDir, 'states.json'), statesWere = fs.readFileSync(statesFile, 'utf8');
    fs.writeFileSync(gj, JSON.stringify({ ...JSON.parse(was), front: 'ai_sloth' }));
    let name = null;
    try {
      await T.js(`setLayout({ ...S.layout, activity: 'chat', sideOpen: true }); showChat(); return readTeam()`);
      await T.until('the task reads as an ai_sloth one', 'S.st?.sloth === true', 8000);
      assert.equal(await T.js(`return document.querySelectorAll('#step-add, [data-group="steps"] [aria-label^="Start a session"]').length`), 0, 'Steps has no + of its own: one way to start a session');
      await T.until('the Sessions + on screen', onScreen('#chat-new'));
      await T.click('#chat-new');
      await T.until('the menu of types', `!!document.querySelector('[role=menu] [data-value="plan"]')`, 10000);
      assert.deepEqual(await T.js(`return [...document.querySelectorAll('[role=menu] [role=menuitem]')].map((m) => m.querySelector('.flex-1').textContent)`),
        ['Normal', 'Brainstorm', 'Research', 'Root cause', 'Plan', 'Build', 'Test', 'Review', 'Write-up'], 'Normal first, then the types in the user\'s words, in order; Publish is not a session');
      assert.ok(await T.js(`return ${onScreen('[role=menu] [role=menuitem]')}`), 'every row of the menu is on screen');
      await T.shot('w70-type-menu');
      await T.click('[role=menu] [data-value="plan"]');
      await T.until('the dialog for a Plan session', `${DIALOG}?.textContent.includes('New Plan session')`);
      assert.deepEqual(await T.js(`const d = ${DIALOG}, n = d.querySelector('#chat-new-name'), first = d.querySelector('input, [role=combobox], [role=switch], button[id^="chat-new"]'); return [n.value, n.placeholder, n.maxLength, first === n, d.textContent.includes('Left empty, the session is called Plan.')]`),
        ['', 'Plan', 40, true, true], 'Name comes first, empty, with the type\'s name as its placeholder and helper text saying so');
      const read = (id) => `d.querySelector('#chat-new-${id}').textContent.replace('expand_more', '').trim()`;
      assert.deepEqual(await T.js(`const d = ${DIALOG}; return [${read('model')}, d.querySelector('#chat-new-code').getAttribute('aria-checked'), d.textContent.includes('It reads the code and never changes it.'), !!d.querySelector('#chat-new-after'), ${onScreen('[data-scm-dialog="chat-new"] button')}]`),
        ['ModelOpus', 'false', true, false, true], 'the Plan type\'s own model, May change code off as Plan never changes code, no Start from with no handoff yet; every control on screen');
      await T.click('#chat-new-code');
      assert.ok(await T.js(`return ${DIALOG}.textContent.includes('It changes code only after you approve the plan card.')`), 'switched on, it says when the session may change code');
      await T.click('#chat-new-code');
      await T.shot('w70-plan-dialog');
      await T.js(`${DIALOG}.querySelector('[data-yes]').click()`);
      await T.until('the Plan chat picked', `/^chat\\d+$/.test(S.chatWith) && document.querySelector('#grp-chats [data-chat="' + S.chatWith + '"] .truncate')?.textContent === 'Plan'`, 20000);
      name = await T.js('return S.chatWith');
      const agent = JSON.parse(fs.readFileSync(gj, 'utf8')).agents[name];
      assert.deepEqual([agent.step, agent.label, agent.model], ['plan', 'Plan', 'opus'], 'the task keeps the session\'s type, so it comes back after a restart');
      await T.shot('w70-plan-chat');
    } finally {
      fs.writeFileSync(gj, was);
      fs.writeFileSync(statesFile, statesWere);
      if (name) fs.rmSync(path.join(fx.g, 'docs', 'handoffs', `${name}.md`), { force: true });
      await T.js('return readTeam()');
    }
  });

  step('W71 a session\'s handoff is a card in its chat: Open edits it as a doc, Send to starts a Build session from it or gives it to a running one', async () => {
    const { fx, fs, path } = T, gj = path.join(fx.g, 'group.json'), was = fs.readFileSync(gj, 'utf8');
    const inbox = path.join(fx.g, 'inbox.jsonl'), inboxWas = fs.readFileSync(inbox, 'utf8');
    const statesFile = path.join(fx.hcDir, 'states.json'), statesWere = fs.readFileSync(statesFile, 'utf8');
    const file = path.join(fx.g, 'docs', 'handoffs', 'chat1.md'), typed = (step, label) => ({ role: 'helper', helper: true, model: 'opus', effort: 'medium', label, step, handoff: path.join(fx.g, 'docs', 'handoffs', `chat${label === 'Plan' ? 1 : 2}.md`) });
    const j = JSON.parse(was);
    fs.writeFileSync(gj, JSON.stringify({ ...j, front: 'ai_sloth', agents: { ...j.agents, chat1: typed('plan', 'Plan'), chat2: typed('implement', 'Build') },
      cwd: { ...j.cwd, chat1: j.cwd.coordinator, chat2: j.cwd.coordinator }, sessions: { ...j.sessions, chat1: 's1', chat2: 's2' } }));
    const write = `import handoffs, sys
h, _ = handoffs.headings()
print(handoffs.write(sys.argv[1], "chat1", {"sections": {x["heading"]: "Change the reminder to read the current technician." for x in h["file_sections"]}}))`;
    let started = null;
    try {
      const said = require('node:child_process').execFileSync('python3', ['-c', write, fx.g], { cwd: path.join(__dirname, '../../../skill/scripts') }).toString();
      assert.match(said, /^\(True, ["']Handoff saved/,`the Plan session writes its handoff; it said: ${said}`);
      await T.js(`setLayout({ ...S.layout, activity: 'chat', sideOpen: true }); showChat(); return readTeam()`);
      await T.until('the Plan chat row', `!!document.querySelector('#grp-chats [data-chat="chat1"]')`, 8000);
      await T.js(`pickChat('chat1'); return 1`);
      const CARD = '.item.handoff';
      await T.until('the handoff card in the Plan chat', `document.querySelector('${CARD}')?.textContent.includes('Handoff from Plan')`, 10000);
      assert.ok(await T.js(`return ${onScreen(`${CARD} [data-handoff-open]`)} && ${onScreen(`${CARD} [data-handoff-send]`)}`), 'Open and Send to are on screen');
      await T.shot('w71-handoff-card');
      await T.click(`${CARD} [data-handoff-send]`);
      await T.until('the Send to menu', `!!document.querySelector('[role=menu] [data-value="chat:chat2"]')`, 10000);
      assert.deepEqual(await T.js(`return [...document.querySelectorAll('[role=menu] [role=menuitem]')].map((m) => m.querySelector('.flex-1').textContent)`),
        ['New Normal session', 'New Brainstorm session', 'New Research session', 'New Root cause session', 'New Plan session', 'New Build session', 'New Test session', 'New Review session', 'New Write-up session', 'Build, running'],
        'a new session of any type, or the session that is already running; never back to the Plan session itself');
      assert.ok(await T.js(`return ${onScreen('[role=menu] [role=menuitem]')}`), 'every row of the menu is on screen');
      await T.shot('w71-send-menu');
      await T.click('[role=menu] [data-value="type:implement"]');
      await T.until('the dialog for a Build session from the handoff', `${DIALOG}?.textContent.includes('New Build session') && /^Start fromHandoff from Plan · \\d\\d:\\d\\d$/.test(${DIALOG}.querySelector('#chat-new-after').textContent.replace('expand_more', '').trim())`);
      assert.equal(await T.js(`return ${DIALOG}.querySelector('#chat-new-code').getAttribute('aria-checked')`), 'true', 'a Build session may change code unless switched off');
      assert.ok(await T.js(`return ${onScreen('[data-scm-dialog="chat-new"] button')}`), 'the dialog buttons are on screen');
      await T.shot('w71-build-from-handoff');
      await T.js(`${DIALOG}.querySelector('[data-yes]').click()`);
      await T.until('the new Build chat picked', `/^chat\\d+$/.test(S.chatWith) && !['chat1', 'chat2'].includes(S.chatWith)`, 20000);
      started = await T.js('return S.chatWith');
      const agent = JSON.parse(fs.readFileSync(gj, 'utf8')).agents[started];
      assert.deepEqual([agent.step, agent.after], ['implement', fs.realpathSync(file)], 'the Build session starts from the handoff file and nothing else');
      await T.js(`pickChat('chat1'); return 1`);
      await T.until('the handoff card again', `!!document.querySelector('${CARD} [data-handoff-send]')`, 10000);
      await T.click(`${CARD} [data-handoff-send]`);
      await T.until('the Send to menu again', `!!document.querySelector('[role=menu] [data-value="chat:chat2"]')`, 10000);
      await T.click('[role=menu] [data-value="chat:chat2"]');
      await T.until('the running Build session picked', `S.chatWith === 'chat2'`, 10000);
      assert.deepEqual(T.lastCall(), ['send', `${fx.issue}-chat2`, `[from the user] Read this handoff in full: ${fs.realpathSync(file)}. Then tell me in a few lines what you take from it and what you will do next.`],
        'the running Build session is told to read the handoff in full');
      await T.js(`pickChat('chat1'); return 1`);
      await T.until('the handoff card again', `!!document.querySelector('${CARD} [data-handoff-open]')`, 10000);
      await T.click(`${CARD} [data-handoff-open]`);
      await T.until('the handoff opens as a doc, ready to edit', `Tabs.active()?.key === 'taskdoc:' + document.querySelector('${CARD}').dataset.handoff && TD.open.get(Tabs.active().slug)?.edit === true`, 10000);
      await T.until('the handoff\'s own words show, ready to edit', `(document.querySelector('[aria-label^="Edit the doc"] .view-lines')?.textContent || '').replace(/\\u00a0/g, ' ').includes('Change the reminder to read the current technician')`, 10000);
      await T.until('the doc offers to start a session from it',`${onScreen('.page-actions [data-action="taskdoc-start-session"]')} && !!document.querySelector('.page-actions [data-action="taskdoc-start-session"]')`, 10000);
      await T.shot('w71-handoff-doc');
      await T.click('.page-actions [data-action="taskdoc-start-session"]');
      await T.until('the menu of types for this doc', `!!document.querySelector('[role=menu] [data-value="review"]')`, 10000);
      await T.click('[role=menu] [data-value="review"]');
      await T.until('a Review session that starts from this doc', `${DIALOG}?.textContent.includes('New Review session') && ${DIALOG}.querySelector('#chat-new-after')?.textContent.includes('Handoff from Plan · ')`);
      await T.js(`[...${DIALOG}.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Cancel').click()`);
      await T.until('the dialog closed', `!${DIALOG}`);
    } finally {
      fs.writeFileSync(gj, was);
      fs.writeFileSync(inbox, inboxWas);
      fs.writeFileSync(statesFile, statesWere);
      for (const n of ['chat1', 'chat2', started].filter(Boolean)) fs.rmSync(path.join(fx.g, 'docs', 'handoffs', `${n}.md`), { force: true });
      fx.taskDb("DELETE FROM docs WHERE path = 'docs/handoffs/chat1.md'");
      await T.js('return readTeam()');
    }
  });
};
