module.exports = (step, T) => {
  const { assert, fs, path, fx } = T, { windows } = require('../../main.js');
  const S1 = T.SESSION, ago = (s) => new Date(Date.now() - s * 1000).toISOString().replace(/\.\d+Z$/, 'Z');
  const add = (file, ...rows) => fs.appendFileSync(path.join(fx.g, file), rows.map((r) => `${JSON.stringify(r)}\n`).join(''));
  const did = (n, state) => ({ role: S1, at: ago(0), id: `w123-${n}`, kind: 'read', what: 'Read', detail: `${n}.ts`, state });
  const PROMPT = '● Bash(npm test)\n  Do you want to proceed?\n  ❯ 1. Yes\n    2. No\n', WORKING = '✻ Working… (esc to interrupt)\n';
  const terminal = async (state, screen = WORKING) => {
    const states = path.join(fx.hcDir, 'states.json');
    fs.writeFileSync(path.join(fx.hcDir, `${fx.issue}-${S1}.screen`), screen);
    fs.writeFileSync(states, JSON.stringify({ ...JSON.parse(fs.readFileSync(states)), [S1]: state }));
    await T.js('await refreshTeam(); return 1');
  };
  const NOTE = (n) => `[...document.querySelectorAll('#items .item.note')].at(${n})`;
  const STEPS = `[...document.querySelectorAll('#items .item.steps')].at(-1)`;
  const newest = (words) => T.until(words, `${NOTE(-1)}?.textContent.includes(${JSON.stringify(words)})`, 15000);
  const say = async (text, words) => { add('inbox.jsonl', { at: ago(0), from: S1, kind: 'info', text }); await newest(words); await T.sleep(400); };
  const tops = () => T.js(`return [...document.querySelectorAll('#items .item')].filter((e) => e.offsetParent && e.getBoundingClientRect().bottom > 60 && e.getBoundingClientRect().top < innerHeight).map((e) => Math.round(e.getBoundingClientRect().top))`);
  const topOf = (el) => T.js(`return Math.round(${el}.getBoundingClientRect().top)`);
  const near = (a, b, why) => assert.ok(Math.abs(a - b) <= 1, `${why}: ${a} and ${b}`);
  const select = (el) => T.js(`getSelection().selectAllChildren(${el}.querySelector('.note-body p')); checkSelection(); return 1`);

  step('W123 a click on a message and a selection move nothing in the chat', async () => {
    await T.closeAllTabs();
    await T.openSession();
    await T.sleep(1100);
    const began = Date.now(), at = (ms) => new Date(began + ms).toISOString();
    for (let i = 0; i < 14; i++) {
      add('talk-sent.jsonl', { at: at(i * 2), text: `Question ${i} from me`, to: S1 });
      add('inbox.jsonl', { at: at(i * 2 + 1), from: S1, kind: 'info', text: `Reply ${i} with a title\n\n${'Some words here that make a paragraph to read.\n\n'.repeat(i % 5 + 2)}` });
    }
    await newest('Reply 13');
    await T.js('toBottom(); return 1');
    await T.sleep(600);
    const start = await tops();
    for (const el of [`[...document.querySelectorAll('#items .item.you')].at(-1)`, NOTE(-1)]) {
      await T.js(`${el}.click(); return 1`);
      await T.sleep(300);
      assert.deepEqual(await tops(), start, 'a click shows the time and moves nothing');
    }
    await T.shot('w123-times');
    await select(NOTE(-1));
    await T.sleep(300);
    assert.deepEqual(await tops(), start, 'a selection moves nothing');
  });

  step('W123 a reply that comes while text is selected does not scroll; it is offered as New messages', async () => {
    const reading = await topOf(NOTE(-1));
    await T.js(`window.w123read = ${NOTE(-1)}; return 1`);
    await say('A new reply came\n\nWhile you were selecting text.', 'A new reply came');
    near(await topOf('window.w123read'), reading, 'the text being selected stays');
    await say('A second one came\n\nStill selecting.', 'A second one came');
    near(await topOf('window.w123read'), reading, 'and stays for the next one');
    assert.deepEqual(await T.js(`return [String(getSelection()).length > 10, $('#new-hint').hidden, $('#new-hint .label').textContent]`), [true, false, 'New messages']);
    await T.shot('w123-selecting');
    await T.js(`getSelection().removeAllRanges(); hidePill(); $('#new-hint').click(); return 1`);
    await say('And another\n\nWith nothing selected.', 'And another');
    assert.equal(await T.js(`return S.stick && atBottom($('#chat'))`), true, 'with nothing selected the chat follows again');
  });

  step('W123 the tool summary stands right under your message from its first step to after the answer, and the rows around it are never rebuilt', async () => {
    await terminal('working');
    add('talk-sent.jsonl', { at: ago(0), text: 'please go', to: S1 });
    add('steps.jsonl', { role: S1, at: ago(0), turn: 'start' }, did('a', 'running'));
    await T.until('the live list', `S.st.items.at(-1).type === 'steps' && S.st.items.at(-2).text === 'please go'`, 15000);
    const kinds = () => T.js(`return S.st.items.slice(S.st.items.findIndex((x) => x.text === 'please go')).map((x) => x.type)`);
    assert.deepEqual(await kinds(), ['you', 'steps']);
    await T.js(`window.w123rows = [${STEPS}, ${NOTE(-1)}]; return 1`);
    await say('Understood: You want it done.\nNow: I\'ll do it.', 'You want it done');
    assert.deepEqual(await kinds(), ['you', 'steps', 'note']);
    await T.shot('w123-summary-on-top');
    add('steps.jsonl', did('a', 'done'), did('b', 'done'));
    await say('It is done.\n\nBoth files are read.', 'It is done');
    add('steps.jsonl', { role: S1, at: ago(0), turn: 'end' });
    assert.deepEqual(await kinds(), ['you', 'steps', 'note', 'note']);
    assert.deepEqual(await T.js(`return window.w123rows.map((el) => el.isConnected)`), [true, true], 'the same rows all along');
    await T.until('folded', `!${STEPS}.querySelector('details').open`);
  });

  step('W123 calls that are already allowed never show as waiting, and the live list stays open through them', async () => {
    add('talk-sent.jsonl', { at: ago(0), text: 'and again', to: S1 });
    add('steps.jsonl', { role: S1, at: ago(0), turn: 'start' }, did('c0', 'running'));
    await T.until('a live list', `S.st.items.at(-1).type === 'steps' && S.st.items.at(-1).live`, 15000);
    await T.sleep(400);
    await T.js(`window.w123 = []; const look = () => {
        if (!$('#card').hidden) window.w123.push('card');
        if (rolesAtPrompt().length) window.w123.push('waiting');
        if (!${STEPS}.querySelector('details').open) window.w123.push('folded');
        if (!$('#working-text').textContent) window.w123.push('no working line'); };
      window.w123seen = new MutationObserver(look); window.w123seen.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true }); return 1`);
    const before = await tops(), began = Date.now();
    for (let i = 1; Date.now() - began < 4000; i++) {
      await terminal('blocked', PROMPT);
      await T.js('refreshTasks(); return 1');
      add('steps.jsonl', did(`c${i - 1}`, 'done'), did(`c${i}`, 'running'));
      await T.until('the next step', `JSON.stringify(S.st.items.at(-1).steps).includes('c${i}.ts')`);
      if (i === 2) await terminal('idle', '❯ \n');
    }
    assert.deepEqual(await T.js('window.w123seen.disconnect(); return [...new Set(window.w123)]'), [], 'nothing came and went in 4 seconds of allowed calls');
    assert.deepEqual(await tops(), before, 'and nothing moved');
    await terminal('blocked', PROMPT);
    await T.until('a question that stays is shown', `rolesAtPrompt().length === 1`, 8000);
    await terminal('working');
    await T.until('and gone once answered', `rolesAtPrompt().length === 0`);
  });

  step('W123 while you read further up, nothing that is added or removed below or above moves what you read', async () => {
    await T.js(`$('#chat').scrollTop -= 60; window.w123near = ${NOTE(-1)}; return 1`);
    await T.sleep(400);
    const nearEnd = await topOf('window.w123near');
    await say('Come while a little up\n\nShort.', 'Come while a little up');
    near(await topOf('window.w123near'), nearEnd, 'a reply while you are only a little up');
    await T.js(`$('#chat').scrollTop -= 500; return 1`);
    await T.sleep(400);
    await T.js(`window.w123read = [...document.querySelectorAll('#items .item.note')].find((e) => e.getBoundingClientRect().top > 80); return 1`);
    const at = await topOf('window.w123read');
    const id = `p${Date.now()}-${S1}`, file = path.join(fx.g, 'permissions', `${id}.json`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ id, role: S1, tool: 'Bash', what: 'npm test', description: '', at: ago(0), wait: 50, kind: 'Bash: npm' }));
    await T.until('the permission card', `!$('#card').hidden && $('#card').textContent.includes('npm test')`, 10000);
    await T.sleep(400);
    near(await topOf('window.w123read'), at, 'a permission card');
    await T.js(`[...document.querySelectorAll('#card button')].find((b) => b.textContent.includes('This task')).click(); return 1`);
    await T.sleep(300);
    near(await topOf('window.w123read'), at, 'a choice picked on the card');
    await T.shot('w123-permission');
    await T.js(`document.querySelector('#card [data-perm="allow"]').click(); return 1`);
    await T.until('answered', `$('#card').hidden`, 10000);
    await T.until('its pop-up goes with it', `!document.querySelector('[data-notice-pop]')`, 2000);
    await T.sleep(400);
    near(await topOf('window.w123read'), at, 'the card gone');
    await say('One more reply\n\nBelow.', 'One more reply');
    near(await topOf('window.w123read'), at, 'a reply below');
    await T.js(`const rows = S.st.items; S.st.items = [...rows.slice(0, 2), { ...rows.find((x) => x.type === 'note'), at: '2026-01-01T00:00:00Z', msg: 'n9999' }, ...rows.slice(2)]; paintItems(); return 1`);
    await T.sleep(400);
    near(await topOf('window.w123read'), at, 'a row added above');
    await T.js(`S.st.items = S.st.items.filter((x) => x.msg !== 'n9999'); paintItems(); return 1`);
    await T.sleep(400);
    near(await topOf('window.w123read'), at, 'and removed again');
    await T.js('toBottom(); return 1');
  });

  step('W123 scrolled up, the chat stays there when the task\'s newest message is from another session', async () => {
    add('inbox.jsonl', { at: ago(0), from: 'another-session', kind: 'info', text: 'Said in another chat' });
    await T.until('a hidden last message', `$('#items').lastElementChild.classList.contains('chat-other')`, 15000);
    await T.js(`window.w123goal = [...$('#goal-card').children]; $('#goal-card').replaceChildren(); toBottom(); return 1`);
    await T.sleep(400);
    await T.js(`$('#chat').scrollTop -= 500; return 1`);
    await T.sleep(400);
    const top = await T.js(`return Math.round($('#chat').scrollTop)`);
    assert.deepEqual(await T.js(`return [S.stick, $('#new-hint').hidden]`), [false, false], 'not at the bottom, and Latest is offered');
    await T.js(`$('#items').style.paddingBottom = '40px'; return 1`);
    await T.sleep(400);
    near(await T.js(`return Math.round($('#chat').scrollTop)`), top, 'a row that grows does not pull the chat down');
    await T.js(`$('#items').style.paddingBottom = ''; $('#goal-card').replaceChildren(...window.w123goal); toBottom(); return 1`);
  });

  step('W123 code in a reply has its own Copy and Ask in chat, on the block; Copy takes the whole code and nothing else', async () => {
    const code = `const a = 1;\nconst long = '${'x'.repeat(200)}';`, BOX = `${NOTE(-1)}.querySelector('[data-code-box]')`;
    await say(`Here is the code\n\n\`\`\`js\n${code}\n\`\`\`\n\nAnd one line:\n\n\`\`\`\nnpm test\n\`\`\``, 'Here is the code');
    await T.js('toBottom(); return 1');
    await T.sleep(400);
    assert.deepEqual(await T.js(`const b = ${BOX}.getBoundingClientRect(), chat = $('#chat'); return [[...${BOX}.querySelectorAll('button')].map((x) => x.getAttribute('aria-label')),
      [...${NOTE(-1)}.querySelectorAll('[data-code-box]')].every((box) => { const r = box.getBoundingClientRect(); return [...box.querySelectorAll('button')].every((x) => { const q = x.getBoundingClientRect(); return q.top >= r.top && q.right <= r.right && q.bottom <= r.bottom; }); }),
      chat.scrollWidth <= chat.clientWidth]`), [['Ask in chat', 'Copy code'], true, true], 'inside the block, on screen, and the chat does not scroll sideways');
    await T.shot('w123-code');
    const copied = [];
    T.wc.ipc.handle('copy', (_e, text) => { copied.push(text); });
    await T.js(`${BOX}.querySelector('[aria-label="Copy code"]').click(); return 1`);
    await T.until('copied', () => copied[0] === code);
    T.wc.ipc.removeHandler('copy');
    await T.js(`${BOX}.querySelector('[aria-label="Ask in chat"]').click(); return 1`);
    await T.until('quoted in the message box', `!$('#reply-strip').hidden && REPLY.quote.text.startsWith('const a = 1;') && document.activeElement === msg`);
    await T.js('REPLY.clear(); return 1');
  });

  step('W123 the ai_sloth button opens a menu: a new task, a new window, or a folder', async () => {
    await T.js(`$('#brand button').click(); return 1`);
    await T.until('the menu', `!!document.querySelector('[role=menu]')`);
    assert.deepEqual((await T.js(`return [...document.querySelectorAll('[role=menu] [role=menuitem]')].map((r) => r.textContent)`)).slice(0, 3).map((t, i) => t.includes(['New task…', 'New window', 'Open folder…'][i])), [true, true, true]);
    assert.equal(await T.js(`const m = document.querySelector('[role=menu]').getBoundingClientRect(); return m.left >= 0 && m.top >= 0 && m.right <= innerWidth && m.bottom <= innerHeight`), true, 'all on screen');
    await T.shot('w123-app-menu');
    T.key('Escape');
    await T.until('closed', `!document.querySelector('[role=menu]')`);
  });

  step('W123 a task opens in a second window and this one stays; a second time that window comes to the front', async () => {
    const issue = 'sloth-w123', folder = path.join(path.dirname(fx.g), issue), before = windows.size;
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, 'group.json'), JSON.stringify({ front: 'ai_sloth', task_title: 'Second window', cwd: { coordinator: fx.g }, sessions: {} }));
    const other = () => [...windows.values()].find((w) => w.issue === issue);
    try {
      await T.js('await refreshTasks(); return 1');
      assert.deepEqual(await T.js(`return [inNewWindow('${issue}').label, inNewWindow(S.info.issue)]`), ['Open in new window', false], 'not offered for the task open here');
      await T.js(`inNewWindow('${issue}').onClick(); return 1`);
      await T.until('a second window', () => windows.size === before + 1, 10000);
      assert.equal(await T.js('return S.info.issue'), fx.issue, 'this window keeps its task');
      const first = other().win.id;
      await T.js(`await openTaskWindow('${issue}'); return 1`);
      assert.deepEqual([windows.size, other().win.id], [before + 1, first], 'no third window');
    } finally {
      other()?.win.destroy();
      await T.until('closed', () => windows.size === before, 10000);
      fs.rmSync(folder, { recursive: true, force: true });
    }
  });
};
