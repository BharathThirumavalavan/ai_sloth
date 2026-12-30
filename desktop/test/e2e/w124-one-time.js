const { driver } = require('../drive');

module.exports = (step, T) => {
  const { assert, fs, path, fx, sleep } = T, { windows } = require('../../main.js');
  const SHOTS = process.env.E2E_SHOTS || path.join(__dirname, '../shots');
  const MENU = '#title-menu', DAY = 1440;
  const record = (issue) => JSON.parse(fs.readFileSync(path.join(fx.root, issue, 'group.json'), 'utf8'));
  function makeTask(issue, title, chats, more = {}, said = []) {
    fs.mkdirSync(path.join(fx.root, issue));
    fs.writeFileSync(path.join(fx.root, issue, 'group.json'), JSON.stringify({ front: 'ai_sloth', task_title: title, cwd: { coordinator: fx.repo },
      agents: Object.fromEntries(chats.map((type, i) => [`w124-${i}`, { helper: true, label: `Chat ${i}`, step: type }])), ...more }));
    fs.writeFileSync(path.join(fx.root, issue, 'talk-sent.jsonl'), said.map(([days, text, to = 'w124-0']) => `${JSON.stringify({ at: fx.at(-days * DAY), text, to })}\n`).join(''));
  }
  // Made before the app is ready: what the clean-up at start finds.
  const OLD = 'sloth-w124-old', LEFT = 'sloth-w124-left', gone = path.join(fx.hcDir, 'gone.json');
  makeTask(OLD, 'Old Falcon', ['normal'], { one_time: true }, [[31, 'Is the limit still 500?']]);
  fs.mkdirSync(path.join(fx.root, LEFT));
  fs.writeFileSync(path.join(fx.root, LEFT, 'group.json'), JSON.stringify({ front: 'ai_sloth', one_time: true, draft: true, cwd: { coordinator: fx.repo } }));
  fs.writeFileSync(gone, JSON.stringify([OLD, LEFT]));

  const MADE = ['sloth-w124-export', 'sloth-w124-lemon', 'sloth-w124-comet'], FILES = ['README.md', 'package.json'];
  let W = null, ctx = null;
  const words = () => W.js(`return [...document.querySelector('${MENU}').children].map((r) => (r.getAttribute('role') === 'separator' ? '-' : r.querySelector('.flex-1, .shrink-0.truncate')?.textContent || r.textContent))`);
  const title = () => W.js(`return [...document.querySelectorAll('#command-center > span:not(.icon):not([hidden])')].map((s) => s.textContent).join(' ')`);
  const pickRow = (value) => W.click(`${MENU} [data-value="${value}"]`);
  const whole = async (selectors) => assert.deepEqual(await W.js(`return ${JSON.stringify(selectors)}.filter((s) => { const e = document.querySelector(s), r = e?.getBoundingClientRect();
    return !r || !r.width || r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight || !(e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)) || e.disabled); })`), [], 'on screen, not cut off or covered');
  const openMenu = async () => { await W.click('#command-center'); await W.until('the title menu', `!!document.querySelector('${MENU}')`); };

  step('W124 the clean-up at start removes an old one-time session and an unused start page', async () => {
    for (let i = 0; i < 150 && [OLD, LEFT].some((d) => fs.existsSync(path.join(fx.root, d))); i++) await sleep(100);
    assert.deepEqual([OLD, LEFT].filter((d) => fs.existsSync(path.join(fx.root, d))), []);
    assert.ok(fs.existsSync(path.join(fx.repo, 'app')), 'the folder they worked in is as it was');
    fs.rmSync(gone);
  });

  step('W124 New window opens the start page of the folder: no task, no side icon picked, the box, the tasks and the one-time row', async () => {
    fs.writeFileSync(path.join(fx.repo, 'README.md'), '# Work\n\nReads jobs and sends reminder emails.\n');
    fs.writeFileSync(path.join(fx.repo, 'package.json'), '{}\n');
    makeTask(MADE[0], 'Export fails for long invoices', ['normal']);
    makeTask(MADE[1], 'Brave Lemon', ['normal'], { one_time: true }, [[19, 'Read the release notes']]);
    makeTask(MADE[2], 'Quiet Comet', ['normal', 'review'], { one_time: true }, [[27, 'Which tests cover invoices?']]);
    fs.writeFileSync(gone, JSON.stringify(MADE));
    await T.js(`return api.tasks.show('${MADE[0]}', true)`);
    await T.click('#brand button');
    await T.until('the app menu', `!!document.querySelector('[role=menu] [data-value="new-window"]')`);
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('[role=menu] [role=menuitem]')].slice(0, 3).map((r) => r.querySelector('.flex-1, .truncate').textContent)`), ['New task…', 'New window', 'Open folder…']);
    await T.shot('w124-app-menu');
    const before = windows.size;
    await T.click('[role=menu] [data-value="new-window"]');
    await T.until('a second window', () => windows.size === before + 1, 15000);
    ctx = [...windows.values()].at(-1);
    if (ctx.win.webContents.isLoading()) await new Promise((r) => { ctx.win.webContents.once('did-finish-load', r); });
    W = driver(ctx.win.webContents, SHOTS);
    ctx.win.setContentSize(1280, 800);
    assert.equal(record(ctx.issue).draft, true);
    await W.until('the start page with its lists', `typeof S !== 'undefined' && !!S.st && StartPage.on() && document.querySelectorAll('#start-tasks button').length === 2 && !!document.querySelector('#start-once details') && document.querySelector('#chat-tune').textContent !== 'Model'`, 20000);
    assert.equal(await title(), 'work');
    assert.deepEqual(await W.js(`return [document.querySelectorAll('#activity [aria-current=page], #activity [aria-current=true]').length, document.querySelector('#start-folder').textContent, document.querySelector('#msg').placeholder,
      document.querySelector('#chat-one-time').textContent.replace('timer', ''), document.querySelector('#chat-mode').getClientRects().length, document.querySelector('#start-once summary').textContent.replace(/timer|expand_more/g, ''), S.tasks.length, document.querySelectorAll('dialog[open]').length]`),
    [0, 'work', 'Ask something, or start working…', 'One-time', 0, '2 one-time sessions', 4, 0], 'the start page itself is in no list');
    await W.until('the files of the folder', `!!document.querySelector('[data-path="README.md"]')`, 10000);
    await whole(['#start-folder', '#msg', '#attach', '#chat-one-time', '#chat-tune', '#send', '#start-new-task', '#start-tasks button', '#start-once summary']);
    await W.shot('w124-start-page');
    await W.click('#start-once summary');
    await W.shot('w124-start-page-one-time-open');
    await W.click('#start-once summary');
  });

  step('W124 a file opens with no question asked; the title menu then has no name row, and lists this folder\'s tasks', async () => {
    await W.click('[data-path="README.md"]');
    await W.until('the file', `Tabs.active()?.path === 'README.md' && !StartPage.on()`);
    assert.equal(await title(), 'work · No task open');
    assert.equal(await W.js(`return document.querySelectorAll('dialog[open]').length`), 0);
    await openMenu();
    assert.deepEqual(await words(), ['Tasks in work', 'Export fails for long invoices', 'Reminder emails name the wrong technician', 'New task…', '-', 'One-time sessions', 'New one-time session', '-', 'Open another folder…']);
    await whole([`${MENU} [data-value=new]`, `${MENU} [data-value=one-time]`, `${MENU} [data-value=new-one-time]`, `${MENU} [data-value=folder]`]);
    await W.shot('w124-title-menu-no-task');
    await pickRow('new-one-time');
    await W.until('the start page again', 'StartPage.on()');
    assert.equal(record(ctx.issue).draft, true, 'the same start page');
    const { over } = await ctx.bridge.call('one_time_over');
    assert.ok(over.includes(ctx.issue), `nothing a used window left stops the clean-up later: ${fs.readdirSync(path.join(fx.root, ctx.issue))}`);
  });

  step('W124 the first message starts a Normal chat in a one-time session with a two-word name and is delivered', async () => {
    fs.rmSync(gone);
    await W.type('What does the export script skip?');
    await W.click('#send');
    await W.until('signed out: it offers to sign in', `!!document.querySelector('[data-scm-dialog="account-sign-in"]')`, 20000);
    assert.deepEqual(await W.js(`return [StartPage.on(), document.querySelector('#msg').value, S.layout.activity]`), [true, 'What does the export script skip?', 'code'], 'nothing started: the start page and the words are kept');
    await W.js(`[...document.querySelectorAll('[data-scm-dialog="account-sign-in"] button')].find((b) => b.textContent === 'Cancel').click(); return 1`);
    // A task without ai_sloth's own Claude folder needs no sign-in: the stand-in for being signed in.
    fs.writeFileSync(path.join(fx.root, ctx.issue, 'group.json'), JSON.stringify({ ...record(ctx.issue), claude_folder: undefined }));
    await W.click('#send');
    await W.until('the message is in the chat', `!S.st.draft && S.view === 'chat' && S.st.items.some((it) => it.text === 'What does the export script skip?') && !document.querySelector('#pending').children.length`, 30000);
    const now = record(ctx.issue), [chat] = Object.values(now.agents);
    assert.deepEqual([now.draft, now.one_time, chat.step, Object.keys(now.agents).length], [undefined, true, 'normal', 1]);
    assert.match(now.task_title, /^[A-Z][a-z]+ [A-Z][a-z]+$/);
    assert.ok(fx.calls().some((c) => c[0] === 'send' && c.join(' ').includes('What does the export script skip?')), 'it reached the session');
    assert.equal(await title(), `work · ${now.task_title} timerOne-time`);
    assert.equal(await W.js(`return document.querySelector('#msg').value + document.querySelector('#composer').parentElement.id`), 'chat-col', 'the box is empty and back under the chat');
    fs.writeFileSync(gone, JSON.stringify(MADE));
    await openMenu();
    assert.deepEqual((await words()).slice(0, 3), ['Name this task…', '-', 'Tasks in work']);
    await whole(['#one-time', `${MENU} [data-value=name]`]);
    await W.shot('w124-title-menu-one-time');
  });

  step('W124 One-time sessions opens the Tasks page with its filter on; Delete now asks first', async () => {
    await pickRow('one-time');
    const heads = `[...document.querySelectorAll('#board-list h3')].map((e) => e.textContent)`;
    await W.until('three one-time sessions', `document.querySelector('#board-one-time')?.textContent.includes('One-time (3)') && ${heads}.includes('One-time')`, 10000);
    await W.click(`#board-${MADE[2]}`);
    await W.until('its details', `document.querySelector('#board-details h2').textContent === 'Quiet Comet'`);
    assert.deepEqual(await W.js(`const r = document.querySelector('#board-${MADE[2]}'); return [r.textContent, getComputedStyle(r).borderTopStyle, document.querySelector('#board-details h3').textContent]`),
      ['timerQuiet Comet2 chats · Which tests cover invoices?3 days left', 'dashed', '2 chats']);
    assert.match(await W.text('#board-deleted'), /^Deleted on .* unless you name it$/);
    await whole(['#board-one-time button', '#board-open', '#board-delete', '#board-name']);
    await W.shot('w124-tasks-page');
    await W.click('#board-delete');
    await W.until('it asks', `!!document.querySelector('dialog[open]')`);
    await W.js(`[...document.querySelectorAll('dialog[open] button')].at(-1).click()`);
    await W.until('gone', `document.querySelector('#board-one-time').textContent.includes('One-time (2)')`, 15000);
    assert.ok(!fs.existsSync(path.join(fx.root, MADE[2])));
    await W.click('#board-one-time button');
    await W.until('hidden with the filter off', `!${heads}.includes('One-time')`);
    await W.js('Board.toggle(false); return 1');
  });

  step('W124 a name makes it a normal task with its chat; the menu then says Rename', async () => {
    await openMenu();
    await pickRow('name');
    await W.until('the dialog', `!!document.querySelector('#name-task')`);
    await sleep(400);
    assert.equal(await W.text('#name-task p'), 'The chat and the notes move under this name, and it is no longer deleted after 30 days.');
    assert.equal(await W.js(`return document.querySelector('#name-task-save').disabled`), true);
    await W.js(`const f = document.querySelector('#name-task-name'); f.value = 'ABC-123'; f.dispatchEvent(new Event('input', { bubbles: true })); return 1`);
    await whole(['#name-task-name', '#name-task-save']);
    await W.shot('w124-name-it');
    await W.click('#name-task-save');
    await W.until('named', `S.st.task === 'ABC-123' && !S.st.one_time && !document.querySelector('#name-task')`, 10000);
    const now = record(ctx.issue);
    assert.deepEqual([now.task_title, now.title_by, 'one_time' in now, Object.keys(now.agents).length], ['ABC-123', 'user', false, 1]);
    assert.equal(await title(), 'work · ABC-123');
    await openMenu();
    await W.until('the named task is listed', `S.tasks.some((t) => t.title === 'ABC-123' && t.shown && !t.one_time)`);
    assert.equal((await words())[0], 'Rename task…');
    await pickRow('name');
    await W.until('the dialog', `!!document.querySelector('#name-task')`);
    assert.deepEqual(await W.js(`return [document.querySelector('#name-task h2').textContent, document.querySelector('#name-task-name').value, !!document.querySelector('#name-task p')]`), ['Rename task', 'ABC-123', false]);
    await W.key('Escape');
  });

  step('W124 the window closes and its folders go', async () => {
    const before = windows.size, { issue } = ctx;
    ctx.win.destroy();
    await T.until('closed', () => windows.size === before - 1, 10000);
    for (const d of [...MADE, issue]) fs.rmSync(path.join(fx.root, d), { recursive: true, force: true });
    for (const f of FILES) fs.rmSync(path.join(fx.repo, f), { force: true });
    fs.rmSync(gone, { force: true });
    await T.js('return refreshTasks()');
  }, true);
};
