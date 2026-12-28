module.exports = (step, T) => {
  const { assert } = T;
  const onScreen = (sel) => `[...document.querySelectorAll(${JSON.stringify(sel)})].every((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; })`;

  step('W72 Open pull request in Source control\'s Commit menu: an open review comment on the code holds it, the reason in its label; without one it pushes, opens the pull request, and the task moves to Done; Sessions has no Publish button', async () => {
    const { fx, fs, path } = T, { execFileSync } = require('node:child_process');
    const git = (...a) => execFileSync('git', ['-C', fx.repo, '-c', 'user.name=test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8' }).trim();
    const comments = path.join(fx.g, 'comments.jsonl'), had = fs.existsSync(comments), was = had ? fs.readFileSync(comments, 'utf8') : '';
    const gj = path.join(fx.g, 'group.json'), group = fs.readFileSync(gj, 'utf8'), published = path.join(fx.g, 'published.json');
    const bare = path.join(fx.root, 'w72-remote.git'), before = git('branch', '--show-current'), origin = git('remote').split('\n').includes('origin') ? git('remote', 'get-url', 'origin') : null;
    const URL = 'https://github.com/acme/app/pull/21', MENU = '[role=menu][aria-label^="Git actions on "]';
    const item = (label) => `[...document.querySelectorAll('${MENU} [role=menuitem]')].find((m) => m.querySelector('span.flex-1')?.textContent === ${JSON.stringify(label)})`;
    const openMenu = async () => {
      if (await T.js(`return !!document.querySelector('${MENU}')`)) T.key('Escape');
      await T.until('no Commit menu open', `!document.querySelector('${MENU}')`);
      await T.click('#scm-more');
      await T.until('the Commit menu, settled', `!!document.querySelector('${MENU}') && !document.querySelector('${MENU}').getAnimations().length`);
    };
    const open = { id: 'k901', at: '2026-12-16T09:00:00Z', by: 'user', file: 'app/reminders.js', line: 2, end_line: 2, kind: 'review', status: 'open', blocking: false, text: 'x', body: 'Use the current technician' };
    try {
      execFileSync('git', ['init', '-q', '--bare', bare]);
      git('remote', ...(origin ? ['set-url'] : ['add']), 'origin', 'https://github.com/acme/app.git');
      git('remote', 'set-url', '--push', 'origin', bare);
      git('checkout', '-q', '-b', 'w72-export');
      git('push', '-q', '-u', 'origin', 'w72-export');
      git('commit', '-q', '--allow-empty', '-m', 'W72 export button');
      fs.writeFileSync(gj, JSON.stringify({ ...JSON.parse(group), front: 'ai_sloth' }));
      fs.writeFileSync(comments, `${was}${JSON.stringify(open)}\n`);
      await T.js(`setLayout({ ...S.layout, activity: 'scm', sideOpen: true }); return Promise.all([Scm.refresh(), refreshComments()]).then(() => 1)`);
      await T.until('Source control on the task branch', `!!document.querySelector('#grp-repos .scm-branch-name')?.textContent.startsWith('w72-export')`, 10000);
      await openMenu();
      await T.until('Open pull request held, the reason in its label', `${item('Resolve 1 review comment')}?.disabled === true && !${item('Open pull request')}`, 10000);
      await T.shot('no-publish-held');

      fs.writeFileSync(comments, was);
      await T.js('return refreshComments().then(() => 1)');
      await openMenu();
      await T.until('Open pull request on once the comment is gone', `${item('Open pull request')}?.disabled === false`, 10000);
      assert.ok(await T.js(`return ${onScreen(`${MENU} [role=menuitem]`)}`), 'every row of the Commit menu is on screen');
      await T.shot('no-publish-menu');
      assert.deepEqual(await T.js(`return window.sloth.saveSecret('GITHUB_TOKEN', 'tok-w72-NOT-A-REAL-ONE', false)`), { ok: true }, 'a GitHub token saved');
      fs.writeFileSync(process.env.FAKE_GITHUB_PULLS, JSON.stringify({ html_url: URL }));
      fs.rmSync(process.env.FAKE_GITHUB_LOG, { force: true });
      await T.js(`${item('Open pull request')}.click(); return 1`);
      const opened = () => fs.existsSync(published) && JSON.parse(fs.readFileSync(published, 'utf8')).pull_requests?.includes(URL);
      for (let i = 0; i < 200 && !opened(); i++) await T.sleep(50);
      assert.ok(opened(), 'the pull request\'s link recorded in published.json');
      assert.equal(execFileSync('git', ['-C', bare, 'rev-parse', 'w72-export'], { encoding: 'utf8' }).trim(), git('rev-parse', 'HEAD'), 'the unpushed commit reached the remote first');
      const asked = fs.readFileSync(process.env.FAKE_GITHUB_LOG, 'utf8');
      assert.ok(asked.includes('POST https://api.github.com/repos/acme/app/pulls'), 'GitHub asked to open the pull request');

      await T.js('Board.toggle(true); return 1');
      await T.until('the task in Done with its pull request', `[...document.querySelectorAll('#board [data-board-task] [data-pull-request="21"]')].some((c) => c.closest('section[aria-label="Done"]'))`, 10000);
      await T.js('Board.toggle(false); return 1');

      await T.js(`setLayout({ ...S.layout, activity: 'chat', sideOpen: true }); showChat(); return readTeam()`);
      await T.until('the Sessions header on screen', `${onScreen('#chat-board')} && ${onScreen('#chat-new')}`, 8000);
      assert.deepEqual(await T.js(`return [...document.querySelector('#chat-new').closest('.side-title').querySelectorAll('button')].map((b) => b.getAttribute('aria-label') || b.textContent.trim())`),
        ['Sessions', 'Sessions board: what each session is working on', 'Start a session'], 'the Sessions header holds the fold, the board and +; no Publish');
      await T.shot('no-publish-sessions-header');
    } finally {
      if (had) fs.writeFileSync(comments, was); else fs.rmSync(comments, { force: true });
      fs.writeFileSync(gj, group);
      for (const f of [published, path.join(fx.g, 'pull-requests-found.json'), process.env.FAKE_GITHUB_PULLS, process.env.FAKE_GITHUB_LOG, bare]) fs.rmSync(f, { recursive: true, force: true });
      await T.js(`return window.sloth.removeSecret('GITHUB_TOKEN', false)`);
      git('checkout', '-q', before);
      git('branch', '-q', '-D', 'w72-export');
      if (origin) { git('remote', 'set-url', 'origin', origin); git('config', '--unset-all', 'remote.origin.pushurl'); } else git('remote', 'remove', 'origin');
      if (await T.js('return Board.isOpen()')) await T.js('Board.toggle(false); return 1');
      await T.js('return Promise.all([Scm.refresh(), Statusbar.readPulls(), refreshComments()]).then(() => 1)');
    }
  });

  step('W72b a pull request opened from Source control is a link chip on the task\'s card in Tasks, not in the Sessions board header; a click opens it in the browser, not the task', async () => {
    const { fx, fs, path } = T, gj = path.join(fx.g, 'group.json'), was = fs.readFileSync(gj, 'utf8'), file = path.join(fx.g, 'published.json');
    const { shell } = require('electron'), real = shell.openExternal, opened = [], url = 'https://github.com/acme/app/pull/9';
    const CHIP = '[data-pull-request="9"]';
    shell.openExternal = async (u) => { opened.push(u); };
    try {
      fs.writeFileSync(gj, JSON.stringify({ ...JSON.parse(was), front: 'ai_sloth' }));
      fs.writeFileSync(file, JSON.stringify({ at: '2026-12-16T09:00:00Z', pull_requests: [url] }));
      await T.js('Board.toggle(true); return 1');
      await T.until('the chip on the task\'s card in Done', `[...document.querySelectorAll('#board [data-board-task] ${CHIP}')].some((c) => c.closest('section[aria-label="Done"]'))`, 10000);
      assert.deepEqual(await T.js(`const c = document.querySelector('#board ${CHIP}'), s = c.querySelector('span'); c.scrollIntoView({ inline: 'center' }); return [c.textContent.trim(), s.scrollWidth <= s.clientWidth, ${onScreen(`#board ${CHIP}`)}]`),
        ['open_in_newPull request #9', true, true], 'it says Pull request #9 in full and sits on screen');
      await T.shot('w72b-tasks-card');
      await T.js(`document.querySelector('#board ${CHIP}').click(); return 1`);
      for (let i = 0; i < 40 && !opened.length; i++) await T.sleep(50);
      assert.deepEqual([opened, await T.js('return Board.isOpen()')], [[url], true], 'the link opens in the browser and the board stays as it was');
      await T.js('Board.toggle(false); openSessions(); Tabs.repaint("sessions"); return 1');
      await T.until('the Sessions board', `!!document.querySelector('#sessions-refresh')`, 10000);
      assert.equal(await T.js(`return document.querySelectorAll('div:has(> #sessions-refresh) ${CHIP}').length`), 0, 'no pull request chip in the Sessions board header: the status bar has it');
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
      await T.until('the side bar rows under inbox headings, as drawn', `[...document.querySelectorAll('#grp-chats [data-session-group]')].map((x) => x.textContent).join('|') === 'Ready to review|Working'`, 10000);
      assert.deepEqual(await T.js(`return [[...document.querySelectorAll('#grp-chats [data-chat]')].map((r) => r.dataset.chat), document.querySelector('#grp-chats [data-chat="chat1"] [data-mark]')?.title.split(', ').at(-1), document.querySelector('#grp-chats [data-chat="chat2"] [data-mark]')?.dataset.mark, !!document.querySelector('#grp-chats [data-chat="sloth"]'), ${onScreen('#grp-chats [data-chat]')}]`),
        [['chat2', 'chat1'], '1 of 2 goal checks done', 'review', false, true], 'Ready to review before Working, its icon says so, the goal checks in the tooltip, no Sloth row; every row on screen');
      await T.shot('w73-sidebar-groups');
      await T.click('#chat-board');
      await T.until('a card per session', `Tabs.active()?.key === 'sessions' && !!${card('chat1')} && !!${card('chat2')}`, 10000);
      assert.equal(await T.js(`return [...document.querySelectorAll('[data-board-group] h3')].map((x) => x.textContent).join('|')`), 'Ready to review1|Working1', 'the board has the same sections, in the same order, with counts');
      const text = (n) => T.js(`return ${card(n)}.textContent`);
      const plan = await text('chat1'), build = await text('chat2');
      for (const w of ['Plan', 'Working', 'Opus · medium', 'the reminder names the right technician', '1 of 2 checks done', 'the reminder test passes', 'Reading how the reminder picks the technician', 'Terminal']) assert.ok(plan.includes(w), `the Plan card says ${w}`);
      for (const w of ['Build', 'Idle', 'No goal yet', 'Handoff ready', 'Terminal']) assert.ok(build.includes(w), `the Build card says ${w}`);
      const cardIcon = (n) => `${card(n)}.querySelector('.text-title-medium-emphasized').previousElementSibling.textContent`;
      assert.deepEqual(await T.js(`return [${cardIcon('chat1')}, ${cardIcon('chat2')}]`), ['checklist', 'build'], 'each card shows its type\'s icon before its name');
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
      for (const [f, v] of Object.entries(keep)) if (v === null) fs.rmSync(path.join(fx.g, f), { force: true }); else fs.writeFileSync(path.join(fx.g, f), v);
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
      for (const [f, v] of Object.entries(keep)) if (v === null) fs.rmSync(path.join(fx.g, f), { force: true }); else fs.writeFileSync(path.join(fx.g, f), v);
      await T.js('return readTeam()');
    }
  });

  step('W75 Commit stops at a file that looks like it holds a key: the dialog names it; Cancel commits nothing, Commit commits it', async () => {
    const { fx, fs, path } = T, { execFileSync } = require('node:child_process');
    const git = (...a) => execFileSync('git', ['-C', fx.repo, '-c', 'user.name=test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8' }).trim();
    const D = `document.querySelector('[data-scm-dialog="commit-key"]')`, head = git('rev-parse', 'HEAD');
    const press = (label) => T.js(`[...${D}.querySelectorAll('button')].find((b) => b.textContent.trim() === '${label}').click(); return 1`);
    try {
      fs.writeFileSync(path.join(fx.repo, 'w75.pem'), 'not a real key\n');
      git('add', 'w75.pem');
      await T.js(`setLayout({ ...S.layout, activity: 'scm', sideOpen: true }); return Scm.refresh().then(() => 1)`);
      await T.until('the key-like file staged', `JSON.stringify(SC.repos || []).includes('w75.pem')`, 10000);
      await T.js(`setMessage(shownRepo(), 'w75 key'); document.querySelector('#scm-commit-button').click(); return 1`);
      await T.until('the dialog names the file', `${D}?.textContent.includes('This file looks like it holds a key: w75.pem')`, 10000);
      assert.ok(await T.js(`return ${onScreen('[data-scm-dialog="commit-key"] button')}`), 'Cancel and Commit sit on screen');
      await T.shot('w75-commit-key');
      await press('Cancel');
      await T.until('Cancel closes it', `!${D}`);
      assert.equal(git('rev-parse', 'HEAD'), head, 'nothing committed');
      await T.js(`document.querySelector('#scm-commit-button').click(); return 1`);
      await T.until('asked again', `!!${D}`, 10000);
      await press('Commit');
      for (let i = 0; i < 100 && git('rev-parse', 'HEAD') === head; i++) await T.sleep(100);
      assert.deepEqual([git('log', '-1', '--format=%s'), git('show', '--name-only', '--format=', 'HEAD')], ['w75 key', 'w75.pem']);
    } finally {
      if (git('rev-parse', 'HEAD') !== head) git('reset', '-q', head);
      fs.rmSync(path.join(fx.repo, 'w75.pem'), { force: true });
      await T.js('return Scm.refresh().then(() => 1)');
    }
  });
};
