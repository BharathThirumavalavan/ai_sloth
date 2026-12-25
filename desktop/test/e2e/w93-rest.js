module.exports = (step, T) => {
  const { assert } = T;
  const hide = `Object.defineProperty(document, 'hidden', { value: true, configurable: true }); dispatchEvent(new Event('visibilitychange')); sloth.rest();`;
  const loadedAgain = () => T.until('the page is loaded again', `typeof S !== 'undefined' && !window.__before && S.rows.length > 0`, 20000);

  step('W93 A window at rest gives up its page and comes back as it was: the same chat, the same notices, nothing announced twice', async () => {
    await T.until('the chat is read', `typeof S !== 'undefined' && S.rows.length > 0 && !!S.chatWith && !!S.announced`, 20000);
    const was = await T.js(`Statusbar.remember({ source: 'chat', icon: 'forum', title: 'Kept notice', text: 'still here' }); window.__before = true;
      return { chat: S.chatWith, rows: S.rows.length, notices: Statusbar.kept().length, busy: Rest.busy() }`);
    assert.equal(was.busy, false, 'nothing unsent, nothing unsaved');
    await T.js(`${hide} return 1`);
    await loadedAgain();
    await T.until('the chat it was on', `S.chatWith === ${JSON.stringify(was.chat)}`, 10000);
    const now = await T.js(`return { rows: S.rows.length, notices: Statusbar.kept().map((n) => n.title) }`);
    assert.equal(now.rows, was.rows);
    assert.equal(now.notices.length, was.notices, 'no notice lost and none added');
    assert.ok(now.notices.includes('Kept notice'));
  });

  step('W93 What happens while a window rests is told once when it wakes, by the session\'s own name, and an old alert\'s button does nothing', async () => {
    const { fs, path, fx } = T;
    const told = [];
    T.wc.ipc.handle('notify', (_e, title, body, buttons, id) => { told.push({ title, buttons, id }); });
    try {
      await T.until('the team is read', `!!S.announced && roleName('chat1') === 'Build'`, 20000);
      await T.js(`document.hasFocus = () => false; Statusbar.desktop({ source: 'waiting', icon: 'forum', title: 'Old alert', body: '', buttons: ['Open chat'], onButton: () => {} }); window.__before = true; ${hide} return 1`);
      await loadedAgain();
      await T.js(`document.hasFocus = () => false; return 1`);
      await T.until('the team is read again', `!!S.announced && !!S.team`, 20000);
      const waiting = await T.js(`return S.st.waiting.length`), old = told.find((n) => n.title === 'Old alert');
      assert.ok(waiting > 0, 'the task has a question that was announced before the rest');
      assert.deepEqual(told.filter((n) => n.title.startsWith('Question')), [], 'a question already announced is not told again');
      assert.equal(await T.js(`return roleName('chat1')`), 'Build');
      fs.mkdirSync(path.join(fx.g, 'permissions'), { recursive: true });
      fs.writeFileSync(path.join(fx.g, 'permissions', 'p930-chat1.json'), JSON.stringify({ id: 'p930-chat1', role: 'chat1', tool: 'Bash', what: 'npm test', description: '', at: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), wait: 60 }));
      await T.until('the permission alert', async () => told.some((n) => n.title === 'Permission needed'), 10000);
      T.wc.send('notify:pick', old.id, 0);
      await T.sleep(800);
      assert.equal(fx.rows('permission-answers.jsonl').some((a) => a.id === 'p930-chat1'), false, 'the old alert allows nothing');
      T.wc.send('notify:pick', told.find((n) => n.title === 'Permission needed').id, 0);
      await T.until('Allow is saved', async () => fx.rows('permission-answers.jsonl').some((a) => a.id === 'p930-chat1' && a.choice === 'allow'), 8000);
    } finally {
      T.wc.ipc.removeHandler('notify');
    }
  });

  step('W93 An open file and an open doc do not keep a window awake, an edit of the file does', async () => {
    T.fx.python(['-c', "import sys; from pathlib import Path; sys.path.insert(0, sys.argv[1]); import task_docs; task_docs.add(Path(sys.argv[2]), 'agent:chat1', 'Kept idea', '# Idea')",
      T.path.join(__dirname, '../../../skill/scripts'), T.fx.g]);
    await T.js(`await refreshTaskDocs(); await openDoc('kept-idea', true); return 1`);
    await T.until('the doc with its title field', `[...document.querySelectorAll('input')].some((i) => i.value === 'Kept idea')`, 10000);
    await T.js(`openFile('app/names.js', 1, null, {}); return 1`);
    await T.until('the file in the editor', `[...document.querySelectorAll('.monaco-editor .view-line')].some((l) => l.textContent.includes('currentTechnicians'))`, 20000);
    await T.js(`const box = document.querySelector('.monaco-editor textarea'); box.focus(); return 1`);
    await T.until('the editor holds its line in its own box', `[...document.querySelectorAll('.monaco-editor textarea')].some((b) => b.value)`, 5000);
    assert.equal(await T.js('return Rest.busy()'), false);
    await T.js(`D.open.get('file:app/names.js').model.setValue('changed'); return 1`);
    await T.until('an edit keeps it awake', 'Rest.busy()', 5000);
    await T.js(`D.open.get('file:app/names.js').model.undo(); const rt = D.open.get('file:app/names.js'); rt.saved = rt.model.getAlternativeVersionId(); return Tabs.close('file:app/names.js')`);
  });

  step('W93 A ticked answer keeps a window awake; a wake keeps the task list and starts no session', async () => {
    await T.js(`const b = document.createElement('button'); b.className = 'ask-choice w93'; b.setAttribute('aria-checked', 'true'); document.body.append(b); return 1`);
    assert.equal(await T.js('return Rest.busy()'), true, 'a ticked answer is not lost');
    await T.js(`document.querySelector('.w93').remove(); return 1`);
    assert.equal(await T.js('return Rest.busy()'), false);
    await T.js(`S.tasks = [{ issue: 'w93-other', id: 'w93-other', waiting: 0, shown: true }]; window.__before = true; ${hide} return 1`);
    await loadedAgain();
    assert.deepEqual(await T.js('return [Rest.woke, RESUME.going.size]'), [true, 0]);
    await T.js(`delete document.hidden; dispatchEvent(new Event('visibilitychange')); return 1`);
  });

  step('W93 A window with words not sent yet stays awake', async () => {
    await T.js(`window.__before = true; document.querySelector('#msg').value = 'half a thought'; ${hide} return 1`);
    await T.sleep(1500);
    assert.deepEqual(await T.js(`return [window.__before, document.querySelector('#msg').value, Rest.busy()]`), [true, 'half a thought', true]);
    await T.js(`document.querySelector('#msg').value = ''; delete document.hidden; dispatchEvent(new Event('visibilitychange')); return 1`);
  });
};
