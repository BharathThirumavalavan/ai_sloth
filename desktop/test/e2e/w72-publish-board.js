module.exports = (step, T) => {
  const { assert } = T;
  const PUBLISH = `document.querySelector('[data-scm-dialog="publish"]')`;
  const onScreen = (sel) => `[...document.querySelectorAll(${JSON.stringify(sel)})].every((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; })`;

  step('W72 Publish beside the + in Sessions: an open review comment on the code holds it back and shows the comments; without one, ticking Commit turns Publish on', async () => {
    const { fx, fs, path } = T, file = path.join(fx.g, 'comments.jsonl'), had = fs.existsSync(file), was = had ? fs.readFileSync(file, 'utf8') : '';
    const open = { id: 'k901', at: '2026-12-16T09:00:00Z', by: 'user', file: 'app/reminders.js', line: 2, end_line: 2, kind: 'review', status: 'open', blocking: false, text: 'x', body: 'Use the current technician' };
    try {
      fs.writeFileSync(file, `${was}${JSON.stringify(open)}\n`);
      await T.js(`setLayout({ ...S.layout, activity: 'chat', sideOpen: true }); showChat(); return readTeam()`);
      await T.until('Publish beside the + in Sessions, on screen', `${onScreen('#chat-publish')} && ${onScreen('#chat-new')}`, 8000);
      await T.click('#chat-publish');
      await T.until('the Publish dialog, on hold', `${PUBLISH}?.querySelector('[data-publish-held]')?.textContent.includes('1 review comment on the code is still open')`, 10000);
      assert.deepEqual(await T.js(`const d = ${PUBLISH}; return [d.querySelector('[data-yes]').disabled, ${onScreen('[data-scm-dialog="publish"] button')}]`),
        [true, true], 'Publish stays off while the comment is open; every button is on screen');
      await T.shot('w72-publish-held');
      await T.js(`[...${PUBLISH}.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Show them').click()`);
      await T.until('the dialog closes and the review comments open', `!${PUBLISH} && Tabs.active()?.key === 'comments'`, 10000);

      fs.writeFileSync(file, was);
      await T.click('#chat-publish');
      await T.until('the Publish dialog with the task\'s repository', `!!${PUBLISH}?.querySelector('[role=checkbox][aria-label="Commit: work"]')`, 10000);
      assert.equal(await T.js(`return !!${PUBLISH}.querySelector('[data-publish-held]')`), false, 'nothing holds it back');
      await T.js(`${PUBLISH}.querySelector('[role=checkbox][aria-label="Commit: work"]').click()`);
      const yes = await T.js(`return ${PUBLISH}.querySelector('input')`);
      if (yes) await T.js(`const i = ${PUBLISH}.querySelector('input'); i.value = 'yes'; i.dispatchEvent(new Event('input', { bubbles: true }))`);
      await T.until('Publish turns on once Commit is ticked', `!${PUBLISH}.querySelector('[data-yes]').disabled`, 5000);
      assert.equal(await T.js(`return ${PUBLISH}.querySelector('[role=checkbox][aria-label="Push: work"]').disabled`), true, 'the base branch cannot be pushed');
      await T.shot('w72-publish-ready');
      await T.js(`[...${PUBLISH}.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Cancel').click()`);
      await T.until('the dialog closed, nothing run', `!${PUBLISH}`);
    } finally {
      if (had) fs.writeFileSync(file, was); else fs.rmSync(file, { force: true });
    }
  });

  step('W72b the pull request Publish opened is a link chip on the task\'s card in Tasks and in the Sessions board header; a click opens it in the browser, not the task', async () => {
    const { fx, fs, path } = T, gj = path.join(fx.g, 'group.json'), was = fs.readFileSync(gj, 'utf8'), file = path.join(fx.g, 'published.json');
    const { shell } = require('electron'), real = shell.openExternal, opened = [], url = 'https://github.com/acme/app/pull/9';
    const CHIP = '[data-pull-request="9"]';
    shell.openExternal = async (u) => { opened.push(u); };
    try {
      fs.writeFileSync(gj, JSON.stringify({ ...JSON.parse(was), front: 'ai_sloth' }));
      fs.writeFileSync(file, JSON.stringify({ at: '2026-12-16T09:00:00Z', pull_requests: [url] }));
      await T.js('Board.toggle(true); return 1');
      await T.until('the chip on the task\'s card in Done', `[...document.querySelectorAll('#board [data-board-task] ${CHIP}')].some((c) => c.closest('section[aria-label="Done"]'))`, 10000);
      assert.deepEqual(await T.js(`const c = document.querySelector('#board ${CHIP}'), s = c.querySelector('span'); return [c.textContent.trim(), s.scrollWidth <= s.clientWidth, ${onScreen(`#board ${CHIP}`)}]`),
        ['linkPull request #9', true, true], 'it says Pull request #9 in full and sits on screen');
      await T.shot('w72b-tasks-card');
      await T.js(`document.querySelector('#board ${CHIP}').click(); return 1`);
      for (let i = 0; i < 40 && !opened.length; i++) await T.sleep(50);
      assert.deepEqual([opened, await T.js('return Board.isOpen()')], [[url], true], 'the link opens in the browser and the board stays as it was');
      await T.js('Board.toggle(false); openSessions(); Tabs.repaint("sessions"); return 1');
      await T.until('the chip in the Sessions board header', `!!document.querySelector('#sessions-refresh')?.parentElement.querySelector('${CHIP}')`, 10000);
      assert.ok(await T.js(`return ${onScreen(`#sessions-refresh, div:has(> #sessions-refresh) ${CHIP}`)}`), 'the chip and Refresh are on screen');
      await T.shot('w72b-sessions-header');
      await T.js(`document.querySelector('#sessions-refresh').parentElement.querySelector('${CHIP}').click(); return 1`);
      for (let i = 0; i < 40 && opened.length < 2; i++) await T.sleep(50);
      assert.deepEqual(opened, [url, url], 'the header chip opens it too');
    } finally {
      shell.openExternal = real;
      fs.writeFileSync(gj, was);
      fs.rmSync(file, { force: true });
      if (await T.js('return Board.isOpen()')) await T.js('Board.toggle(false); return 1');
    }
  });

  step('W73 the side bar and the Sessions board group sessions like an inbox; each card shows type, state, goal checks, what it is on and a ready handoff, with a Terminal button; a ticked check repaints it; a card opens its chat', async () => {
    const { fx, fs, path } = T, keep = {};
    for (const f of ['group.json', 'inbox.jsonl', 'progress.jsonl']) keep[f] = fs.existsSync(path.join(fx.g, f)) ? fs.readFileSync(path.join(fx.g, f), 'utf8') : null;
    const statesFile = path.join(fx.hcDir, 'states.json'), statesWere = fs.readFileSync(statesFile, 'utf8');
    const goal = path.join(fx.g, 'docs', 'goals', 'chat1.md'), j = JSON.parse(keep['group.json']);
    const typed = (n, step, label) => ({ role: 'helper', helper: true, model: 'opus', effort: 'medium', label, step, handoff: path.join(fx.g, 'docs', 'handoffs', `${n}.md`) });
    const card = (n) => `document.querySelector('[data-session="${n}"]')`;
    try {
      fs.writeFileSync(path.join(fx.g, 'group.json'), JSON.stringify({ ...j, front: 'ai_sloth', models: {}, agents: { ...j.agents, chat1: typed('chat1', 'plan', 'Plan'), chat2: typed('chat2', 'implement', 'Build') },
        cwd: { ...j.cwd, chat1: j.cwd.coordinator, chat2: j.cwd.coordinator }, sessions: { ...j.sessions, chat1: 's1', chat2: 's2' } }));
      T.states({ chat1: 'working', chat2: 'idle' });
      fs.mkdirSync(path.dirname(goal), { recursive: true });
      fs.writeFileSync(goal, '# Goal\n**By the end:** the reminder names the right technician\n**How we\'ll know:**\n- [x] the reminder test passes\n- [ ] the email shows Dana\n**Not touching:** the email layout\n');
      fs.appendFileSync(path.join(fx.g, 'progress.jsonl'), `${JSON.stringify({ at: '2026-12-16T09:00:00Z', agent: 'chat1', working_on: 'Reading how the reminder picks the technician', progress: 40, state: 'working' })}\n`);
      fs.appendFileSync(path.join(fx.g, 'inbox.jsonl'), `${JSON.stringify({ at: '2026-12-16T09:05:00Z', from: 'chat2', kind: 'handoff', file: path.join(fx.g, 'docs', 'handoffs', 'chat2.md'), doc: 'handoffs-chat2', label: 'Build' })}\n`);
      await T.js(`setLayout({ ...S.layout, activity: 'chat', sideOpen: true }); showChat(); return readTeam()`);
      await T.until('the board button beside the + in Sessions, on screen', `${onScreen('#chat-board')} && ${onScreen('#chat-new')}`, 8000);
      await T.openSession();
      await T.until('the side bar rows under inbox headings, each with its count', `[...document.querySelectorAll('#grp-chats [data-session-group]')].map((x) => x.textContent).join('|') === 'Ready to review1|Working1'`, 10000);
      assert.deepEqual(await T.js(`return [[...document.querySelectorAll('#grp-chats [data-chat]')].map((r) => r.dataset.chat), document.querySelector('#grp-chats [data-chat="chat1"] [data-checks]')?.textContent, !!document.querySelector('#grp-chats [data-chat="sloth"]'), ${onScreen('#grp-chats [data-chat]')}]`),
        [['chat2', 'chat1'], '1/2', false, true], 'Ready to review before Working, the goal checks as 1/2, no Sloth row; every row on screen');
      await T.shot('w73-sidebar-groups');
      await T.click('#chat-board');
      await T.until('a card per session', `Tabs.active()?.key === 'sessions' && !!${card('chat1')} && !!${card('chat2')}`, 10000);
      assert.equal(await T.js(`return [...document.querySelectorAll('[data-board-group] h3')].map((x) => x.textContent).join('|')`), 'Ready to review1|Working1', 'the board has the same sections, in the same order, with counts');
      const text = (n) => T.js(`return ${card(n)}.textContent`);
      const plan = await text('chat1'), build = await text('chat2');
      for (const w of ['Plan', 'Working', 'opus · medium', 'the reminder names the right technician', '1 of 2 checks done', 'the reminder test passes', 'Reading how the reminder picks the technician', 'Terminal']) assert.ok(plan.includes(w), `the Plan card says ${w}`);
      for (const w of ['Build', 'Idle', 'No goal yet', 'Handoff ready', 'Terminal']) assert.ok(build.includes(w), `the Build card says ${w}`);
      assert.ok(await T.js(`return ${onScreen('[data-session]')} && ${onScreen('#sessions-refresh')} && ${onScreen('[data-session-terminal]')}`), 'the cards, their Terminal buttons and Refresh are on screen');
      await T.shot('w73-sessions-board');
      await T.click('[data-session-terminal="chat1"]');
      await T.until('Terminal opens the session\'s terminal, not its chat', `Tabs.active()?.key === 'session:chat1' && !chatShown()`, 10000);
      await T.click('#chat-board');
      await T.until('back on the board', `Tabs.active()?.key === 'sessions'`, 10000);
      fs.writeFileSync(goal, fs.readFileSync(goal, 'utf8').replace('- [ ] the email', '- [x] the email'));
      await T.until('the ticked check shows without a click: the folder change repaints the board', `${card('chat1')}?.textContent.includes('2 of 2 checks done')`, 10000);
      await T.js(`${card('chat2')}.click()`);
      await T.until('the card opens the Build chat', `S.chatWith === 'chat2'`, 10000);
    } finally {
      for (const [f, v] of Object.entries(keep)) if (v == null) fs.rmSync(path.join(fx.g, f), { force: true }); else fs.writeFileSync(path.join(fx.g, f), v);
      fs.writeFileSync(statesFile, statesWere);
      fs.rmSync(goal, { force: true });
      await T.js('return readTeam()');
    }
  });

  step('W74 a comment sent while a session\'s chat is open goes to that session, and its card shows in that chat only', async () => {
    const { fx, fs, path } = T, keep = {};
    for (const f of ['group.json', 'inbox.jsonl', 'comments.jsonl']) keep[f] = fs.existsSync(path.join(fx.g, f)) ? fs.readFileSync(path.join(fx.g, f), 'utf8') : null;
    const j = JSON.parse(keep['group.json']), card = { id: 'k902', file: 'app/reminders.js', line: 2, end_line: 2, level: 'minor', body: 'Name the technician here.', answer: null, status: 'open' };
    try {
      fs.writeFileSync(path.join(fx.g, 'group.json'), JSON.stringify({ ...j, front: 'ai_sloth', agents: { ...j.agents, chat2: { role: 'helper', helper: true, model: 'opus', effort: 'medium', label: 'Build', step: 'implement' },
        chat3: { role: 'helper', helper: true, model: 'opus', effort: 'medium', label: 'Plan', step: 'plan' } }, cwd: { ...j.cwd, chat2: j.cwd.coordinator, chat3: j.cwd.coordinator } }));
      fs.appendFileSync(path.join(fx.g, 'comments.jsonl'), `${JSON.stringify({ ...card, at: '2026-12-16T10:00:00Z', by: 'user', side: 'new', commit: null, kind: 'review', rule: null, severity: 'minor', blocking: false, replies: [], assignee: null })}\n`);
      await T.js('return readTeam()');
      await T.js(`pickChat('chat2'); showChat()`);
      await T.until('the Build chat is open', `S.chatWith === 'chat2'`);
      assert.ok(await T.js(`return act('k902', 'send')`), 'Send worked');
      const row = fs.readFileSync(path.join(fx.g, 'comments.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((r) => r.id === 'k902').at(-1);
      assert.equal(row.delivered_to, 'chat2', 'the comment waits for the Build session');
      fs.appendFileSync(path.join(fx.g, 'inbox.jsonl'), `${JSON.stringify({ at: '2026-12-16T10:01:00Z', from: 'ai_sloth', to: 'chat2', kind: 'comments', comments: [card] })}\n`);
      const seen = `document.querySelector('#items [data-comment="k902"]')?.checkVisibility()`;
      await T.until('its card shows in the Build chat', `${seen} === true`, 10000);
      await T.js(`pickChat('chat3')`);
      await T.until('and not in the Plan session\'s chat', `S.chatWith === 'chat3' && ${seen} === false`, 10000);
    } finally {
      for (const [f, v] of Object.entries(keep)) if (v == null) fs.rmSync(path.join(fx.g, f), { force: true }); else fs.writeFileSync(path.join(fx.g, f), v);
      await T.js('return readTeam()');
    }
  });
};
