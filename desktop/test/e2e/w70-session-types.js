const { slashes } = require('../../systems');

module.exports = (step, T) => {
  const { assert } = T;
  const DIALOG = `document.querySelector('[data-scm-dialog="chat-new"]')`;
  const onScreen = (sel) => `[...document.querySelectorAll(${JSON.stringify(sel)})].every((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; })`;

  step('W69 with no session the chat tab closes and the empty window says how to start one with the + in Sessions; the words go once a session runs', async () => {
    const { fx, fs, path } = T, gj = path.join(fx.g, 'group.json'), was = fs.readFileSync(gj, 'utf8');
    const j = JSON.parse(was);
    await T.closeAllTabs();
    try {
      fs.writeFileSync(gj, JSON.stringify({ ...j, front: 'ai_sloth', agents: Object.fromEntries(Object.entries(j.agents || {}).filter(([, a]) => !a?.helper)) }));
      await T.js(`setLayout({ ...S.layout, activity: 'chat', sideOpen: true }); showChat(); return readTeam()`);
      await T.until('no session open, no chat tab', `S.chatWith === null && !document.querySelector('#view-chat').getClientRects().length`, 8000);
      assert.deepEqual(await T.js(`const e = document.querySelector('[data-no-session]'); return [e.textContent, e.getClientRects().length > 0, document.querySelectorAll('#grp-chats [data-chat]').length, ${onScreen('#chat-new')}, ${onScreen('[data-no-session]')}]`),
        ['No session running. Start one with + in Sessions.', true, 0, true, true], 'the way to start, in place of the chat; the + is on screen');
      await T.js('location.reload()');
      await T.until('a window that starts with no session says it too', `S.team?.chats.length === 0 && ${onScreen('[data-no-session]')} && !!document.querySelector('[data-no-session]')?.getClientRects().length`, 20000);
      await T.shot('w69-no-session');
    } finally {
      fs.writeFileSync(gj, was);
      await T.js('return readTeam()');
    }
    await T.until('a session runs again: the words are gone', `!document.querySelector('[data-no-session]')?.getClientRects().length`, 8000);
  });

  const pickType = async (id) => {
    await T.click(`[data-scm-dialog="chat-new"] #chat-new-type`);
    await T.until(`the Type menu with ${id}`, `!!document.querySelector('[role=menu] [data-value="${id}"]')`, 10000);
    await T.click(`[role=menu] [data-value="${id}"]`);
    await T.until('the Type menu closed', `!document.querySelector('[role=menu]')`);
  };
  const readDialog = `const d = ${DIALOG}, read = (id) => d.querySelector('#chat-new-' + id).textContent.replace('expand_more', '').trim(), go = d.querySelector('[data-yes]');
    return [read('type'), read('model'), read('effort'), d.querySelector('#chat-new-code').getAttribute('aria-checked'), d.querySelector('#chat-new-name').placeholder, go.textContent.trim(), go.disabled]`;
  const named = async (id) => {
    const names = JSON.parse(T.fs.readFileSync(T.path.join(__dirname, '../../../skill/steps', `${id}.json`), 'utf8')).names;
    await T.until(`the Name field shows the ${id} name it will use`, `${JSON.stringify(names)}.includes(${DIALOG}.querySelector('#chat-new-name').placeholder)`, 10000);
    return T.js(`return ${DIALOG}.querySelector('#chat-new-name').placeholder`);
  };

  step('W70 the one + in Sessions opens the start dialog with no type picked; picking a type fills its model, effort, code switch and the name it will use; Plan gets its own chat row under that name', async () => {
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
      await T.until('the start dialog, no menu of types', `!!${DIALOG}?.querySelector('#chat-new-type') && !document.querySelector('[role=menu]')`, 10000);
      assert.deepEqual(await T.js(`const d = ${DIALOG}; return [d.querySelector('h2, [class*=headline]')?.textContent.trim() || d.textContent.slice(0, 40), d.querySelector('button[id^="chat-new"], input') === d.querySelector('#chat-new-type'), ['Left empty', 'You talk to it directly', 'It reads the code', 'It changes code only'].some((w) => d.textContent.includes(w)), !!d.querySelector('#chat-new-after'), ${onScreen('[data-scm-dialog="chat-new"] button, [data-scm-dialog="chat-new"] input')}]`),
        ['New session', true, false, false, true], 'headline New session, Type is the first field, no helper sentences, no Start from with no handoff yet; every field and button on screen');
      assert.deepEqual(await T.js(readDialog), ['TypePick a type', 'ModelSonnet', 'EffortMedium', 'false', '', 'Pick a type', true], 'nothing picked: the main button is off and says what is missing');
      await T.shot('w70-start-dialog');
      await T.click('[data-scm-dialog="chat-new"] #chat-new-type');
      await T.until('the Type menu', `!!document.querySelector('[role=menu] [data-value="plan"]')`, 10000);
      assert.deepEqual(await T.js(`return [...document.querySelectorAll('[role=menu] [role^=menuitem]')].map((m) => m.firstChild.textContent + ' ' + m.querySelector('.flex-1').textContent)`),
        ['chat Normal', 'lightbulb Brainstorm', 'travel_explore Research', 'troubleshoot Root cause', 'checklist Plan', 'build Build', 'science Test', 'rate_review Review', 'article Write-up', 'extension ai_sloth setup'],
        'Normal first, then the types in the user\'s words, in order, each with its icon; Publish is not a session');
      assert.ok(await T.js(`return ${onScreen('[role=menu] [role^=menuitem]')}`), 'every row of the menu is on screen');
      await T.shot('w70-type-menu');
      await T.click('[role=menu] [data-value="normal"]');
      await T.until('the Type menu closed', `!document.querySelector('[role=menu]')`);
      const normalName = await named('normal');
      assert.deepEqual(await T.js(readDialog), ['chatTypeNormal', 'ModelSonnet', 'EffortMedium', 'false', normalName, 'Start session', false], 'Normal fills its own model, effort, code switch and one of its names; the button reads Start session');
      await pickType('implement');
      const buildName = await named('implement');
      assert.deepEqual(await T.js(readDialog), ['buildTypeBuild', 'ModelOpus', 'EffortMedium', 'true', buildName, 'Start session', false], 'Build switches to its icon, model and names and turns May change code on');
      assert.ok(await T.js(`return ${onScreen('[data-scm-dialog="chat-new"] button, [data-scm-dialog="chat-new"] input')}`), 'every field and button on screen');
      await T.shot('w70-build-picked');
      await pickType('plan');
      const planName = await named('plan');
      assert.deepEqual(await T.js(readDialog), ['checklistTypePlan', 'ModelOpus', 'EffortMedium', 'false', planName, 'Start session', false], 'Plan never changes code: the switch goes back off');
      await T.shot('w70-plan-dialog');
      await T.js(`${DIALOG}.querySelector('[data-yes]').click()`);
      await T.until('the Plan chat picked, under the name the field showed', `/^chat\\d+$/.test(S.chatWith) && document.querySelector('#grp-chats [data-chat="' + S.chatWith + '"] .truncate')?.textContent === ${JSON.stringify(planName)}`, 20000);
      name = await T.js('return S.chatWith');
      const agent = JSON.parse(fs.readFileSync(gj, 'utf8')).agents[name];
      assert.deepEqual([agent.step, agent.label, agent.model], ['plan', planName, 'opus'], 'the task keeps the session\'s type and name, so they come back after a restart');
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
    fs.writeFileSync(statesFile, JSON.stringify({ ...JSON.parse(statesWere), chat1: 'idle', chat2: 'idle' }));
    let started = null;
    try {
      const said = fx.python(['-c', write, fx.g], { cwd: path.join(__dirname, '../../../skill/scripts') });
      assert.match(said, /^\(True, ["']Handoff saved/,`the Plan session writes its handoff; it said: ${said}`);
      await T.js(`setLayout({ ...S.layout, activity: 'chat', sideOpen: true }); showChat(); return readTeam()`);
      await T.until('the Plan chat row', `!!document.querySelector('#grp-chats [data-chat="chat1"]')`, 8000);
      await T.js(`pickChat('chat1'); return 1`);
      assert.deepEqual(await T.js(`return [...['chat1', 'chat2'].map((n) => document.querySelector('#grp-chats [data-chat="' + n + '"] [data-mark]').title.match(/(\\w+) session/)?.[1]), document.querySelector('#doc-head [data-key="chat"]')?.textContent.includes('checklist'), ${onScreen('#grp-chats [data-chat]')}]`),
        ['plan', 'implement', true, true], 'each row in Sessions names its type in the tooltip, and the chat tab the open session\'s; the rows are on screen');
      await T.shot('w71-sidebar-types');
      const CARD = '.item.handoff';
      await T.until('the handoff card in the Plan chat', `document.querySelector('${CARD}')?.textContent.includes('Handoff from Plan')`, 10000);
      assert.ok(await T.js(`return ${onScreen(`${CARD} [data-handoff-open]`)} && ${onScreen(`${CARD} [data-handoff-send]`)}`), 'Open and Send to are on screen');
      await T.shot('w71-handoff-card');
      await T.click(`${CARD} [data-handoff-send]`);
      await T.until('the Send to menu', `!!document.querySelector('[role=menu] [data-value="chat:chat2"]')`, 10000);
      assert.deepEqual(await T.js(`return [...document.querySelectorAll('[role=menu] [role=menuitem]')].map((m) => m.querySelector('.flex-1').textContent)`),
        ['New session…', 'Build, idle'],
        'a new session, or the session that is already running; never back to the Plan session itself');
      assert.ok(await T.js(`return ${onScreen('[role=menu] [role=menuitem]')}`), 'every row of the menu is on screen');
      await T.shot('w71-send-menu');
      await T.click('[role=menu] [data-value="new"]');
      await T.until('the start dialog from the handoff', `/^Start fromHandoff from Plan · \\d\\d:\\d\\d$/.test(${DIALOG}?.querySelector('#chat-new-after')?.textContent.replace('expand_more', '').trim())`);
      await pickType('implement');
      assert.equal(await T.js(`return ${DIALOG}.querySelector('#chat-new-code').getAttribute('aria-checked')`), 'true', 'a Build session may change code unless switched off');
      assert.ok(await T.js(`return ${onScreen('[data-scm-dialog="chat-new"] button')}`), 'the dialog buttons are on screen');
      await T.shot('w71-build-from-handoff');
      await T.js(`${DIALOG}.querySelector('[data-yes]').click()`);
      await T.until('the new Build chat picked', `/^chat\\d+$/.test(S.chatWith) && !['chat1', 'chat2'].includes(S.chatWith)`, 20000);
      started = await T.js('return S.chatWith');
      const agent = JSON.parse(fs.readFileSync(gj, 'utf8')).agents[started];
      assert.deepEqual([agent.step, slashes(agent.after)], ['implement', slashes(fs.realpathSync(file))], 'the Build session starts from the handoff file and nothing else');
      await T.js(`pickChat('chat1'); return 1`);
      await T.until('the handoff card again', `!!document.querySelector('${CARD} [data-handoff-send]')`, 10000);
      await T.click(`${CARD} [data-handoff-send]`);
      await T.until('the Send to menu again', `!!document.querySelector('[role=menu] [data-value="chat:chat2"]')`, 10000);
      await T.click('[role=menu] [data-value="chat:chat2"]');
      await T.until('the running Build session picked', `S.chatWith === 'chat2'`, 10000);
      assert.deepEqual(T.lastCall().map((word) => slashes(word)), ['send', `${fx.issue}-chat2`, `[from the user] Read this handoff in full: ${slashes(fs.realpathSync(file))}. Then tell me in a few lines what you take from it and what you will do next.`],
        'the running Build session is told to read the handoff in full');
      await T.js(`pickChat('chat1'); return 1`);
      await T.until('the handoff card again', `!!document.querySelector('${CARD} [data-handoff-open]')`, 10000);
      await T.click(`${CARD} [data-handoff-open]`);
      await T.until('the handoff opens as a doc, ready to edit', `Tabs.active()?.key === 'taskdoc:' + document.querySelector('${CARD}').dataset.handoff && TD.open.get(Tabs.active().slug)?.edit === true`, 10000);
      await T.until('the handoff\'s own words show, ready to edit', `(document.querySelector('[aria-label^="Edit the doc"] .view-lines')?.textContent || '').replace(/\\u00a0/g, ' ').includes('Change the reminder to read the current technician')`, 10000);
      await T.until('the doc offers to start a session from it',`${onScreen('.page-actions [data-action="taskdoc-start-session"]')} && !!document.querySelector('.page-actions [data-action="taskdoc-start-session"]')`, 10000);
      await T.shot('w71-handoff-doc');
      await T.click('.page-actions [data-action="taskdoc-start-session"]');
      await T.until('the start dialog from this doc, no menu of types', `!document.querySelector('[role=menu]') && !!${DIALOG}?.querySelector('#chat-new-after')?.textContent.includes('Handoff from Plan · ')`, 10000);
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

  step('W71b once a session hands off or stops, its chat asks about what it parked: Drop marks it, Start a session gives it as the goal, New task as the title; a decided item never shows again', async () => {
    const { fx, fs, path } = T, gj = path.join(fx.g, 'group.json'), was = fs.readFileSync(gj, 'utf8');
    const inbox = path.join(fx.g, 'inbox.jsonl'), inboxWas = fs.readFileSync(inbox, 'utf8');
    const statesFile = path.join(fx.hcDir, 'states.json'), statesWere = fs.readFileSync(statesFile, 'utf8');
    const list = path.join(fx.g, 'docs', 'parked.md'), typed = (step, label) => ({ role: 'helper', helper: true, model: 'opus', effort: 'medium', label, step });
    const j = JSON.parse(was), CARD = '#card:not([hidden]) [data-parked]', row = (n) => `document.querySelector('#card:not([hidden]) [data-parked="${n}"]')`;
    const button = (n, words) => `[...${row(n)}.querySelectorAll('button')].find((b) => b.textContent.trim() === '${words}')`;
    let started = null;
    try {
      fs.writeFileSync(gj, JSON.stringify({ ...j, front: 'ai_sloth', agents: { ...j.agents, chat1: typed('plan', 'Plan'), chat2: typed('implement', 'Build') },
        cwd: { ...j.cwd, chat1: j.cwd.coordinator, chat2: j.cwd.coordinator }, sessions: { ...j.sessions, chat1: 's1', chat2: 's2' } }));
      fs.mkdirSync(path.dirname(list), { recursive: true });
      fs.writeFileSync(list, '# Parked\n\nOff the goal, kept for later.\n\n- 2026-12-16 · Plan: the retry sends twice\n- 2026-12-16 · Build: lint is slow\n- 2026-12-16 · Plan: the email footer is wrong\n');
      T.states({ chat1: 'idle', chat2: 'idle' });
      await T.js(`setLayout({ ...S.layout, activity: 'chat', sideOpen: true }); showChat(); await readTeam(); pickChat('chat1'); reloadDock(); return 1`);
      await T.sleep(1500);
      assert.equal(await T.js(`return document.querySelectorAll('${CARD}').length`), 0, 'no card while the Plan session works on: it has not handed off or stopped');
      fs.appendFileSync(inbox, `${JSON.stringify({ at: '2026-12-16T09:05:00Z', from: 'chat1', kind: 'handoff', file: path.join(fx.g, 'docs', 'handoffs', 'chat1.md'), doc: 'handoffs-chat1', label: 'Plan' })}\n`);
      await T.js('await readTeam(); reloadDock(); return 1');
      await T.until('the parked card in the Plan chat with the Plan items only', `[...document.querySelectorAll('${CARD}')].map((r) => r.dataset.parked).join() === '5,7'`, 10000);
      assert.ok(await T.js(`return ${onScreen('#card [data-parked] button')}`), 'every Drop, Start a session and New task button is on screen');
      assert.deepEqual(await T.js(`return [...${row(5)}.querySelectorAll('button')].map((b) => b.textContent.trim())`), ['Drop', 'Start a session', 'New task']);
      await T.shot('w71b-parked-card');
      await T.js(`${button(5, 'Drop')}.click(); return 1`);
      await T.until('the dropped item leaves the card', `[...document.querySelectorAll('${CARD}')].map((r) => r.dataset.parked).join() === '7'`, 10000);
      assert.ok(fs.readFileSync(list, 'utf8').includes('- ~~2026-12-16 · Plan: the retry sends twice~~ dropped'), 'the parked list marks it dropped');
      await T.js(`${button(7, 'New task')}.click(); return 1`);
      await T.until('the new task page with the item as its title', `Tabs.active()?.key === 'newtask' && document.querySelector('#task-name')?.value === 'the email footer is wrong'`, 10000);
      assert.ok(await T.js(`return ${onScreen('#task-start')} && ${onScreen('#task-name')}`), 'the title and Start task are on screen');
      await T.shot('w71b-new-task-title');
      await T.click('#new-task-cancel');
      await T.js(`showChat(); pickChat('chat1'); return 1`);
      await T.until('cancelled, the item still waits', `!!${row(7)}`, 10000);
      await T.js(`${button(7, 'Start a session')}.click(); return 1`);
      await T.until('the start dialog with the item as the goal', `${DIALOG}?.querySelector('#chat-new-goal')?.value === 'the email footer is wrong'`, 10000);
      await pickType('plan');
      assert.ok(await T.js(`return ${onScreen('[data-scm-dialog="chat-new"] button')}`), 'the dialog buttons are on screen');
      await T.shot('w71b-goal-dialog');
      await T.js(`${DIALOG}.querySelector('[data-yes]').click()`);
      await T.until('the new session picked', `/^chat\\d+$/.test(S.chatWith) && !['chat1', 'chat2'].includes(S.chatWith)`, 20000);
      started = await T.js('return S.chatWith');
      assert.equal(JSON.parse(fs.readFileSync(gj, 'utf8')).agents[started].goal, 'the email footer is wrong', 'the new session keeps the item as its goal text');
      await T.until('the parked list says a session was started for it', async () => fs.readFileSync(list, 'utf8').includes('- ~~2026-12-16 · Plan: the email footer is wrong~~ a session was started for it'), 10000);
      await T.js(`pickChat('chat1'); return 1`);
      await T.sleep(1000);
      assert.equal(await T.js(`return document.querySelectorAll('${CARD}').length`), 0, 'nothing undecided for Plan: no card');
      T.states({ chat1: 'idle', chat2: undefined });
      await T.js(`await readTeam(); pickChat('chat2'); reloadDock(); return 1`);
      await T.until('the stopped Build session asks about its own item', `[...document.querySelectorAll('${CARD}')].map((r) => r.dataset.parked).join() === '6'`, 10000);
    } finally {
      fs.writeFileSync(gj, was);
      fs.writeFileSync(inbox, inboxWas);
      fs.writeFileSync(statesFile, statesWere);
      fs.rmSync(list, { force: true });
      if (started) fs.rmSync(path.join(fx.g, 'docs', 'handoffs', `${started}.md`), { force: true });
      await T.js('return readTeam()');
    }
  });
};
