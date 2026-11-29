// W34: the keyboard shortcuts other parts leave, and the New task page's refusals. Up and Down in the empty message box
// walk back through what was sent; Ctrl+G goes to the first thing that waits (or says nothing does); Ctrl+1 and Ctrl+2
// move the keys between editor groups; Start on New task refuses a task with no name, then one with no repository,
// and makes nothing. Run alone: E2E_ONLY=w34-keys-newtask
module.exports = (step, T) => {
  const { assert, fs, path, fx } = T;
  const LINE = 'w34: is the crew test in?';

  step('w34 Up in the empty message box brings back the line just sent, and Down empties the box again', async () => {
    await T.js(`go('chat')`);
    const before = fx.rows('talk-sent.jsonl').length;
    await T.type(LINE);
    T.key('Enter');
    await T.until('the line is sent', () => fx.rows('talk-sent.jsonl').length === before + 1 && fx.rows('talk-sent.jsonl').at(-1).text.endsWith(LINE), 30000);
    await T.until('the box is empty', `document.querySelector('#msg').value === '' && document.activeElement === document.querySelector('#msg')`, 10000);
    T.key('Up');
    await T.until('Up brings the line back', `document.querySelector('#msg').value === ${JSON.stringify(LINE)}`, 3000);
    T.key('Down');
    await T.until('Down empties the box', `document.querySelector('#msg').value === ''`, 3000);
  });

  step('w34 Ctrl+G goes to the first thing that waits for the user, lit; with nothing waiting it says so', async () => {
    await T.js(`go('chat'); msg.focus()`);
    const bell = await T.js(`return document.querySelector('#bell').getAttribute('aria-label')`);
    await T.js(`window.w34lit = null; new MutationObserver((m) => { for (const r of m) if (r.target.classList?.contains('lit')) window.w34lit ??= r.target.textContent.slice(0, 200); }).observe(document.querySelector('#items'), { attributes: true, attributeFilter: ['class'], subtree: true })`);
    T.key('g', ['control']);
    const q = /wait(?:s)? for you: Q(\d+)/.exec(bell);
    if (q) {
      await T.until('the question is lit', `!!window.w34lit`, 5000);
      assert.match(await T.js(`return window.w34lit`), new RegExp(`Question ${q[1]}|Q${q[1]}`), 'the question the bell names first');
    } else if (bell === 'Nothing waits for you') {
      await T.until('it says nothing waits', `document.querySelector('#snackbar').textContent.startsWith('✓ Nothing waits for you.')`, 5000);
    } else {
      await T.until('something is lit', `!!window.w34lit || !document.querySelector('#panel').hidden || S.layout.groups.some((g) => g.active.startsWith('session:'))`, 5000);
    }
  });

  step('w34 Ctrl+1 and Ctrl+2 move the keys between the chat\'s group and the file\'s group beside it', async () => {
    await T.js(`openFileBeside('app/names.js', 1)`);
    await T.until('two groups', `S.layout.groups.length >= 2 && S.layout.groups.some((g) => g.active === 'file:app/names.js')`, 10000);
    const [first, second] = await T.js(`return [Layout.nth(S.layout, 1), Layout.nth(S.layout, 2)]`);
    await T.js(`document.activeElement?.blur()`);
    T.key('1', ['control']);
    await T.until('the first group has the keys', `S.layout.focus === ${JSON.stringify(first)} && document.querySelector('.egroup.focus')?.dataset.group === ${JSON.stringify(String(first))}`, 3000);
    T.key('2', ['control']);
    await T.until('the second group has the keys', `S.layout.focus === ${JSON.stringify(second)} && document.querySelector('.egroup.focus')?.dataset.group === ${JSON.stringify(String(second))}`, 3000);
    T.key('1', ['control']);
    await T.until('back to the first', `S.layout.focus === ${JSON.stringify(first)}`, 3000);
  });

  step('w34 New task: Start with no name says to give one; with a name but no repository says to choose one; nothing is made', async () => {
    const tasks = () => fs.readdirSync(fx.root).sort().join();
    // a saved group of two repositories, as the full run leaves one (e2e.js's tasks step): the page chooses it by itself
    const wtc = path.join(fx.root, 'worktree'), made = !fs.existsSync(path.join(wtc, 'groups'));
    if (made) {
      fs.mkdirSync(path.join(wtc, 'repos'), { recursive: true });
      fs.writeFileSync(path.join(wtc, 'groups'), 'grp web api\n');
      for (const r of ['web', 'api']) fs.writeFileSync(path.join(wtc, 'repos', `${r}.conf`), `URL=/nowhere/${r}.git\n`);
    }
    const kept = tasks();
    try {
      await T.js(`openNewTask()`);
      await T.until('the New task page', `!!document.querySelector('#nt-task') && !!document.querySelector('#nt-start') && document.querySelector('#nt-start').getClientRects().length > 0`, 10000);
      // its saved groups and folder arrive after it shows (the folder line is written then): wait, or they land after the chips are taken off
      await T.until('the page has read its saved groups', `document.querySelector('#nt-root').textContent !== ''`, 10000);
      await T.until('the saved group chosen', `document.querySelectorAll('#nt-repos [data-repo]').length > 0`, 5000);
      await T.click('#nt-start');
      await T.until('it asks for a name', `document.querySelector('#nt-said').textContent === 'Not started: give the task a name or its Linear link.'`, 10000);
      await T.js(`const i = document.querySelector('#nt-task'); i.value = 'PLA-4242'; i.dispatchEvent(new Event('input', { bubbles: true }))`);
      // each chosen repository's × takes it off
      for (let i = 0; i < 20 && await T.js(`return !!document.querySelector('#nt-repos [data-repo] button[aria-label^="Remove"]')`); i++) {
        await T.js(`document.querySelector('#nt-repos [data-repo] button[aria-label^="Remove"]').click()`);
        await T.sleep(100);
      }
      assert.equal(await T.js(`return document.querySelectorAll('#nt-repos [data-repo]').length`), 0, 'no repository chosen');
      await T.click('#nt-start');
      await T.until('it asks for a repository', `document.querySelector('#nt-said').textContent === 'Not started: choose at least one repository or group.'`, 10000);
      assert.equal(tasks(), kept, 'no task folder was made');
      await T.shot('w34-new-task-refused');
      await T.js(`S.layout.groups.filter((g) => g.tabs.some((t) => t.key === 'newtask')).forEach((g) => closeTab('newtask', g.id)); go('chat')`);
    } finally { if (made) fs.rmSync(wtc, { recursive: true, force: true }); }
  });
};
