const { execFileSync } = require('node:child_process');
const { WINDOWS, slashes } = require('../../systems');

module.exports = (step, T) => {
  const { fx, assert, fs, path } = T;
  const bare = path.join(fx.root, 'w28-remote.git'), other = path.join(fx.root, 'w28-other');
  const git = (repo, ...a) => execFileSync('git', ['-C', repo, '-c', 'user.name=test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8' }).trim();
  const otherPushes = (name) => {
    git(other, 'pull', '-q', '--no-rebase', '--no-edit');
    fs.writeFileSync(path.join(other, name), `${name}\n`);
    git(other, 'add', name);
    git(other, 'commit', '-q', '-m', name);
    git(other, 'push', '-q');
  };
  const dialog = (hook) => `document.querySelector('[data-scm-dialog="${hook}"]')`;
  const statusSays = (start) => T.until(`the status line says ${start}`, `document.querySelector('#status').title.startsWith(${JSON.stringify(start)})`, 20000);
  const MENU = (label) => `[role=menu][aria-label=${JSON.stringify(label)}]`;
  const labelsIn = (label) => T.js(`return [...document.querySelector('${MENU(label)}').children].map((c) => c.getAttribute('role') === 'separator' ? '-' : c.querySelector('span.flex-1').textContent)`);
  const pickIn = async (label, item) => {
    await T.until(`the ${label} menu`, `!!document.querySelector('${MENU(label)}')`);
    await T.js(`[...document.querySelectorAll('${MENU(label)} [role=menuitem]')].find((b) => b.querySelector('span.flex-1').textContent === ${JSON.stringify(item)}).click()`);
  };
  const menu = async (...items) => {
    await T.js(`document.querySelector('#grp-repos [data-repo-menu]').click()`);
    let at = 'Git actions on work';
    for (const item of items) { await pickIn(at, item); at = item; }
    await T.until('every menu closes once an action is picked', `!document.querySelector('[role=menu]')`);
  };
  const yes = (hook) => T.js(`${dialog(hook)}.querySelector('[data-yes]').click()`);
  const pick = async (hook, id) => {
    await T.until(`the ${hook} picker`, `!!${dialog(hook)}?.querySelector('[data-id=${JSON.stringify(id)}]')`, 10000);
    await T.js(`${dialog(hook)}.querySelector('[data-id=${JSON.stringify(id)}]').click()`);
  };
  const words = async (hook, ...texts) => {
    await T.until(`the ${hook} dialog`, `!!${dialog(hook)}?.querySelector('[data-word]')`);
    await T.js(`${dialog(hook)}.querySelectorAll('[data-word]').forEach((f, i) => { f.value = ${JSON.stringify(texts)}[i] ?? f.value; }); ${dialog(hook)}.querySelector('[data-yes]').click()`);
  };
  const file = (rel, stage = 'changes') => `#grp-changes .scm-file[data-stage="${stage}"][data-path="${rel}"]`;
  const rightClick = async (sel) => {
    await T.until('the last menu gone', `!document.querySelector('[role=menu]')`);
    await T.js(`const el = document.querySelector('${sel}'), r = el.getBoundingClientRect(); el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: r.top + r.height / 2 }))`);
    await T.until('the right-click menu', `!!document.querySelector('${MENU('Source Control actions')}')`);
    return labelsIn('Source Control actions');
  };
  const focusWindow = () => T.js(`dispatchEvent(new Event('focus'))`);
  let branch, first, changesBefore;
  const keyframeWarnings = [];

  step('w28 the commit box has ⋮ and ✓ Commit; its ⋮ holds Commit & Push, Commit & Sync, Open pull request and Refresh, then VS Code\'s header and submenus in its order, View & Sort first; the row\'s "..." the same without the commit items and View & Sort', async () => {
    T.wc.on('console-message', (e) => { if (/Invalid keyframe/.test(e.message)) keyframeWarnings.push(e.message); });
    for (const [k, v] of [['user.name', 'test'], ['user.email', 'test@example.com'], ['commit.gpgsign', 'false']]) git(fx.repo, 'config', k, v);
    first = git(fx.repo, 'rev-parse', 'HEAD');
    changesBefore = git(fx.repo, 'status', '--porcelain').split('\n').map((l) => l.trim()).sort();
    branch = git(fx.repo, 'branch', '--show-current');
    git(fx.root, 'init', '-q', '--bare', bare);
    git(fx.repo, 'remote', 'add', 'origin', bare);
    await T.openTab('scm');
    await focusWindow();
    await T.until('the repository row and its commit input', `!!document.querySelector('#grp-repos [data-repo-menu]') && !!document.querySelector('#scm-message')`, 10000);
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('.group[data-group="changes"] > [data-part="scm"] button[aria-label]')].map((b) => b.getAttribute('aria-label'))`), ['More Actions…', 'Commit']);
    const SUBS = ['Commit', 'Changes', 'Pull, Push', 'Branch', 'Remote', 'Stash', 'Tags', 'Worktrees'];
    await T.click('#scm-more');
    await T.until('the box\'s menu', `!!document.querySelector('${MENU('Git actions on work')}')`);
    const labels = await labelsIn('Git actions on work');
    assert.match(labels[2], /^(Open pull request|Resolve \d+ review comments?)$/, 'Open pull request, or why it waits');
    assert.deepEqual([...labels.slice(0, 2), ...labels.slice(3)], ['Commit & Push', 'Commit & Sync', '-', 'Refresh', '-', 'View & Sort', '-', 'Pull', 'Push', 'Checkout to…', 'Fetch', '-', ...SUBS]);
    assert.ok(await T.js(`return [...document.querySelectorAll('${MENU('Git actions on work')} [aria-haspopup="menu"]')].length === 9`), 'View & Sort and the eight submenus open menus of their own');
    await T.until('the menu in place', `!document.querySelector('${MENU('Git actions on work')}').getAnimations({ subtree: true }).length`);
    const [x, y] = await T.js(`const r = [...document.querySelectorAll('${MENU('Git actions on work')} [role=menuitem]')].find((b) => b.querySelector('span.flex-1').textContent === 'Pull, Push').getBoundingClientRect(); return [Math.round(r.left + 30), Math.round(r.top + r.height / 2)]`);
    T.wc.sendInputEvent({ type: 'mouseMove', x, y });
    await T.until('the pointer on Pull, Push opens it beside its row', `!!document.querySelector('${MENU('Pull, Push')}')`);
    assert.deepEqual(await labelsIn('Pull, Push'), ['Sync', 'Sync (Rebase)', '-', 'Pull', 'Pull (Rebase)', 'Pull from…', '-', 'Push', 'Push (Force)…', 'Push to…', 'Push to… (Force)', '-', 'Fetch', 'Fetch (Prune)', 'Fetch From All Remotes']);
    assert.ok(await T.js(`const s = document.querySelector('${MENU('Pull, Push')}').getBoundingClientRect(), p = document.querySelector('${MENU('Git actions on work')}').getBoundingClientRect(); return s.left >= p.right - 8`), 'beside its parent, not over it');
    await T.shot('w28-submenu');
    await T.js(`document.querySelector('${MENU('Git actions on work')} [aria-haspopup="menu"][aria-expanded="true"]')?.focus()`);
    T.key('Escape');
    await T.until('Escape closes the submenu', `!document.querySelector('${MENU('Pull, Push')}')`);
    if (await T.js(`return !!document.querySelector('[role=menu]')`)) T.key('Escape');
    await T.until('Escape again closes the menu', `!document.querySelector('[role=menu]')`);
    await T.js(`document.querySelector('#grp-repos [data-repo-menu]').click()`);
    await T.until('the row\'s menu', `!!document.querySelector('${MENU('Git actions on work')}')`);
    assert.deepEqual(await labelsIn('Git actions on work'), ['Pull', 'Push', 'Checkout to…', 'Fetch', '-', ...SUBS]);
    for (const [sub, want] of [['Commit', ['Commit', 'Commit Staged', 'Commit All', 'Undo Last Commit', 'Abort Rebase', 'Abort Merge', '-', 'Commit (Amend)', 'Commit Staged (Amend)', 'Commit All (Amend)', '-', 'Commit (Signed Off)', 'Commit Staged (Signed Off)', 'Commit All (Signed Off)']],
      ['Branch', ['Merge…', 'Rebase Branch…', '-', 'Create Branch…', 'Create Branch From…', '-', 'Rename Branch…', 'Delete Branch…', 'Delete Remote Branch…', '-', 'Publish Branch…']],
      ['Stash', ['Stash', 'Stash (Include Untracked)', 'Stash Staged', '-', 'Apply Latest Stash', 'Apply Stash…', '-', 'Pop Latest Stash', 'Pop Stash…', '-', 'Drop Stash…', 'Drop All Stashes…', '-', 'View Stash…']],
      ['Tags', ['Create Tag…', 'Delete Tag…', 'Delete Remote Tag…', '-', 'Push Tags']], ['Remote', ['Add Remote…', 'Remove Remote']], ['Worktrees', ['Create Worktree…', 'Open Worktree…', 'Delete Worktree…']]]) {
      await T.js(`[...document.querySelectorAll('${MENU('Git actions on work')} [role=menuitem]')].find((b) => b.querySelector('span.flex-1').textContent === ${JSON.stringify(sub)}).click()`);
      await T.until(`the ${sub} submenu`, `!!document.querySelector('${MENU(sub)}')`);
      assert.deepEqual(await labelsIn(sub), want, `${sub}: VS Code's items, groups and order`);
    }
    assert.equal(await T.js(`return [...document.querySelectorAll('${MENU('Commit')} [role=menuitem]')].find((b) => b.textContent === 'Abort Rebase').disabled`), true, 'Abort Rebase is off with no rebase stopped');
    T.key('Escape');
    T.key('Escape');
    await T.until('closed', `!document.querySelector('[role=menu]')`);
  });

  step('w28 the commit input is one line in the composer\'s rounded box that grows with its text up to six lines, then scrolls; an empty message is refused; Ctrl+Enter commits every change listed', async () => {
    const input = `document.querySelector('#scm-message')`;
    assert.deepEqual(await T.js(`const m = ${input}, f = m.closest('[role=group]'); return [m.tagName, m.rows, m.placeholder, getComputedStyle(m).resize, getComputedStyle(f).backgroundColor !== 'rgba(0, 0, 0, 0)', parseFloat(getComputedStyle(f).borderTopLeftRadius) >= 16]`),
      ['TEXTAREA', 1, 'Commit message', 'none', true, true], 'one row, no resize handle, the composer\'s rounded box');
    const height = (text) => T.js(`const m = ${input}; m.value = ${JSON.stringify(text)}; m.dispatchEvent(new Event('input', { bubbles: true })); return [Math.round(m.getBoundingClientRect().height), m.scrollHeight > m.clientHeight + 1]`);
    const [one, three, six, ten] = [await height('one'), await height('1\n2\n3'), await height('1\n2\n3\n4\n5\n6'), await height('1\n2\n3\n4\n5\n6\n7\n8\n9\n10')];
    assert.deepEqual([one, three[0] - one[0], six[0], ten], [[30, false], 44, 140, [140, true]], 'a 22 px line in 8 px of padding; it grows a line at a time to six, then scrolls');
    await T.shot('w28-input-grown');
    await height('');
    await T.click('#scm-commit-button');
    await statusSays('Not committed: write a message first.');
    fs.writeFileSync(path.join(fx.repo, 'app', 'w28.txt'), 'w28\n');
    await T.js(`const m = ${input}; m.value = 'w28 work'; m.dispatchEvent(new Event('input', { bubbles: true }));
      m.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }))`);
    await statusSays('work: committed.');
    assert.equal(git(fx.repo, 'log', '-1', '--format=%s'), 'w28 work');
    await T.until('no changes left, the input empty', `document.querySelectorAll('#grp-changes .scm-file').length === 0 && ${input}.value === ''`, 10000);
  });

  step('w28 a file row: Open File, Discard and Stage under the pointer, Unstage when staged; right-click menus on a file, a folder and a group as VS Code\'s; Discard asks first; Commit with something staged commits only that', async () => {
    const labels = (rel, stage) => T.js(`return [...document.querySelectorAll('${file(rel, stage)} .scm-act')].map((b) => b.getAttribute('aria-label'))`);
    const hoverAct = async (rel, stage, label) => {
      const [x, y] = await T.js(`const r = document.querySelector('${file(rel, stage)}').getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]`);
      T.wc.sendInputEvent({ type: 'mouseMove', x, y });
      await T.until(`${label} shown under the pointer`, `[...document.querySelectorAll('${file(rel, stage)} .scm-act')].some((b) => b.getAttribute('aria-label') === '${label}' && b.getBoundingClientRect().width > 0)`);
      await T.js(`[...document.querySelectorAll('${file(rel, stage)} .scm-act')].find((b) => b.getAttribute('aria-label') === '${label}').click()`);
    };
    const tracked = path.join(fx.repo, 'app', 'w28.txt'), loose = path.join(fx.repo, 'app', 'w28-loose.txt');
    fs.writeFileSync(tracked, 'w28 changed\n');
    fs.writeFileSync(loose, 'loose\n');
    await focusWindow();
    await T.until('both in Changes', `!!document.querySelector('${file('app/w28.txt')}') && !!document.querySelector('${file('app/w28-loose.txt')}')`, 10000);
    assert.deepEqual(await labels('app/w28.txt'), ['Open File', 'Discard Changes', 'Stage Changes'], 'VS Code\'s three, in its order');
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('#changes-acts .scm-act')].map((b) => b.getAttribute('aria-label'))`), ['Discard All Changes', 'Stage All Changes'], 'the Changes header has Discard All and Stage All');
    assert.deepEqual(await rightClick(file('app/w28.txt')), ['Open Changes', 'Open File', '-', 'Stage Changes', 'Discard Changes', 'Add to .gitignore', '-', 'Open Containing Folder', 'Reveal in Explorer View', 'Open to the side', 'Save a copy…'], 'a changed file\'s right-click menu');
    await T.shot('w28-file-menu');
    await pickIn('Source Control actions', 'Stage Changes');
    await T.until('under Staged Changes, above Changes', `!!document.querySelector('${file('app/w28.txt', 'staged')}') && !document.querySelector('${file('app/w28.txt')}')
      && [...document.querySelectorAll('#grp-changes .scm-part')].map((p) => p.querySelector('span.flex-1').textContent).join() === 'Staged Changes,Changes'`, 10000);
    assert.equal(git(fx.repo, 'diff', '--cached', '--name-only'), 'app/w28.txt');
    assert.deepEqual(await labels('app/w28.txt', 'staged'), ['Open File', 'Unstage Changes']);
    assert.deepEqual(await rightClick(file('app/w28.txt', 'staged')), ['Open Changes', 'Open File', '-', 'Unstage Changes', '-', 'Open Containing Folder', 'Reveal in Explorer View', 'Open to the side', 'Save a copy…'], 'a staged file\'s right-click menu');
    await pickIn('Source Control actions', 'Reveal in Explorer View');
    await T.until('Reveal in Explorer View opens Files at the file', `S.layout.activity === 'code' && document.activeElement?.closest('#grp-files [data-path]')?.dataset.path === taskPath(${JSON.stringify(fx.repo)}, 'app/w28.txt')`, 10000);
    await T.js(`setLayout({ ...S.layout, activity: 'scm' }); return 1`);
    await T.until('back on Source Control', `!!document.querySelector('${file('app/w28.txt', 'staged')}')`, 10000);
    assert.deepEqual(await rightClick('#grp-changes [data-fold="scm:staged"]'), ['Unstage All Changes'], 'the Staged Changes group');
    T.key('Escape');
    assert.deepEqual(await rightClick('#grp-changes [data-fold="scm:unstaged"]'), ['Stage All Changes', 'Discard All Changes'], 'the Changes group');
    T.key('Escape');
    assert.deepEqual(await rightClick(`#grp-changes .scm-dir-row[data-fold^="${fx.repo}:"]`), ['Stage Changes', 'Discard Changes', 'Add to .gitignore'], 'a folder in Changes');
    T.key('Escape');
    await T.until('closed', `!document.querySelector('[role=menu]')`);
    await T.shot('w28-staged');
    await hoverAct('app/w28.txt', 'staged', 'Unstage Changes');
    await T.until('back in Changes, no Staged Changes', `!!document.querySelector('${file('app/w28.txt')}') && !document.querySelector('[data-fold="scm:staged"]')`, 10000);
    assert.equal(git(fx.repo, 'diff', '--cached', '--name-only'), '');
    await hoverAct('app/w28.txt', 'changes', 'Discard Changes');
    await T.until('Discard asks first, naming the file', `${dialog('discard')}?.querySelector('h2').textContent === 'Discard changes in w28.txt?' && ${dialog('discard')}.textContent.includes("can't be undone")`);
    await T.shot('w28-discard');
    await T.js(`[...${dialog('discard')}.querySelectorAll('button')].find((b) => b.textContent === 'Cancel').click()`);
    await T.until('closed', `!${dialog('discard')}`);
    assert.equal(fs.readFileSync(tracked, 'utf8'), 'w28 changed\n', 'Cancel keeps the change');
    await hoverAct('app/w28.txt', 'changes', 'Discard Changes');
    await T.until('asked again', `!!${dialog('discard')}`);
    await yes('discard');
    await statusSays('work: discarded.');
    assert.equal(fs.readFileSync(tracked, 'utf8'), 'w28\n', 'Discard restores the committed file');
    await hoverAct('app/w28-loose.txt', 'changes', 'Discard Changes');
    await T.until('an untracked file: Delete', `${dialog('discard')}?.querySelector('h2').textContent === 'Delete w28-loose.txt?'`);
    await yes('discard');
    await T.until('gone from Changes', `!document.querySelector('${file('app/w28-loose.txt')}')`, 10000);
    assert.equal(fs.existsSync(loose), false, 'the untracked file is deleted');
    fs.writeFileSync(tracked, 'w28 staged\n');
    fs.writeFileSync(loose, 'not staged\n');
    await focusWindow();
    await T.until('both in Changes again', `!!document.querySelector('${file('app/w28.txt')}') && !!document.querySelector('${file('app/w28-loose.txt')}')`, 10000);
    await hoverAct('app/w28.txt', 'changes', 'Stage Changes');
    await T.until('staged', `!!document.querySelector('${file('app/w28.txt', 'staged')}')`, 10000);
    await T.js(`const m = document.querySelector('#scm-message'); m.value = 'w28 staged only'; m.dispatchEvent(new Event('input', { bubbles: true }))`);
    await T.click('#scm-commit-button');
    await statusSays('work: committed.');
    assert.deepEqual([git(fx.repo, 'log', '-1', '--format=%s'), git(fx.repo, 'show', '--name-only', '--format=', 'HEAD')], ['w28 staged only', 'app/w28.txt'], 'only the staged file went in');
    await T.until('the other file still in Changes, nothing staged', `!!document.querySelector('${file('app/w28-loose.txt')}') && !document.querySelector('[data-fold="scm:staged"]')`, 10000);
    fs.rmSync(loose);
  });

  step('w28 Undo Last Commit puts the commit back in Staged Changes and its message in the input; ⋮ opens inside the side bar; the round ✓ commits, and with nothing left it is off and says why', async () => {
    await menu('Commit', 'Undo Last Commit');
    await statusSays('work: undid the last commit.');
    await T.until('the message back, the file staged', `document.querySelector('#scm-message').value === 'w28 staged only' && !!document.querySelector('${file('app/w28.txt', 'staged')}')`, 10000);
    await T.click('#scm-more');
    await T.until('the menu in place', `!!document.querySelector('${MENU('Git actions on work')}') && !document.querySelector('${MENU('Git actions on work')}').getAnimations().length`);
    assert.deepEqual(await T.js(`const m = document.querySelector('${MENU('Git actions on work')}').getBoundingClientRect(), side = document.querySelector('#side').getBoundingClientRect(); return m.left >= side.left && m.right <= side.right`), true, 'the menu stays inside the side bar');
    T.key('Escape');
    await T.until('closed, the last commit\'s Committed gone', `!document.querySelector('[role=menu]') && document.querySelector('#scm-commit-button').dataset.tip === 'Commit'`);
    assert.deepEqual(await T.js(`const c = document.querySelector('#scm-commit-button'), r = c.getBoundingClientRect(), s = getComputedStyle(c);
      return [c.getAttribute('aria-label'), c.dataset.tip, c.disabled, Math.round(r.width), Math.round(r.height), parseFloat(s.borderTopLeftRadius) >= 16, s.backgroundColor !== 'rgba(0, 0, 0, 0)']`),
    ['Commit', 'Commit', false, 32, 32, true, true], 'a round 32 px filled ✓ named Commit');
    await T.click('#scm-commit-button');
    await statusSays('work: committed.');
    assert.equal(git(fx.repo, 'log', '-1', '--format=%s'), 'w28 staged only');
    await T.until('nothing to commit: the ✓ is off and its tooltip says why', `document.querySelector('#scm-commit-button').disabled && document.querySelector('#scm-commit-button').dataset.tip === 'Nothing to commit'`, 10000);
    const [cx, cy] = await T.js(`const r = document.querySelector('#scm-commit-button').getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]`);
    T.wc.sendInputEvent({ type: 'mouseMove', x: cx - 40, y: cy });
    T.wc.sendInputEvent({ type: 'mouseMove', x: cx, y: cy });
    await T.until('the tooltip shows on the pointer though the ✓ is off', `[...document.querySelectorAll('[role=tooltip]')].some((t) => t.textContent === 'Nothing to commit')`, 3000);
    await T.shot('w28-nothing-to-commit');
  });

  step('w28 Push is a plain git push: with no upstream the row and the box\'s chip offer Publish, a push fails with git\'s words and offers Publish too; then nothing to push shows no chip; Sync shows the counts and syncs', async () => {
    await T.until('the row\'s Publish, and the Publish branch chip in the box', `!!document.querySelector('#grp-repos .scm-publish') && document.querySelector('#scm-chip')?.textContent.includes('Publish branch')`, 10000);
    await menu('Push');
    await T.until('the error dialog with git\'s words and Publish', `${dialog('publish')}?.querySelector('h2').textContent === 'Push did not go through' && ${dialog('publish')}.querySelector('.scm-said').textContent.includes('has no upstream branch')`, 10000);
    await T.shot('w28-publish');
    await T.js(`${dialog('publish')}.querySelector('[data-publish="once"]').click()`);
    await statusSays('work: pushed.');
    assert.equal(git(fx.repo, 'rev-parse', '--abbrev-ref', '@{upstream}'), `origin/${branch}`);
    await T.until('the row now has Sync in place of Publish, and nothing to push leaves no chip in the box', `!!document.querySelector('#grp-repos .scm-sync') && !document.querySelector('#grp-repos .scm-publish') && !document.querySelector('#scm-chip')`, 10000);
    git(fx.root, 'clone', '-q', bare, other);
    await menu('Pull, Push', 'Fetch (Prune)');
    await statusSays('work: fetched.');
    otherPushes('teammate-0.txt');
    await menu('Fetch');
    await T.until('one to pull: the row\'s Sync and the box\'s chip count it', `document.querySelector('#grp-repos .scm-sync').textContent.endsWith('1↓') && document.querySelector('#scm-chip')?.textContent.includes('Sync 1↓')`, 10000);
    await T.shot('w28-sync');
    await T.click('#scm-chip');
    await statusSays('work: synced.');
    assert.equal(git(fx.repo, 'log', '-1', '--format=%s'), 'teammate-0.txt', 'a plain git pull brought the teammate\'s commit');
  });

  step('w28 a push the remote refuses fails with git\'s words and only Close; Pull (Rebase) then Push go through; Sync over branches that went apart fails with git\'s words, Sync (Rebase) goes', async () => {
    otherPushes('teammate.txt');
    fs.writeFileSync(path.join(fx.repo, 'mine.txt'), 'mine\n');
    git(fx.repo, 'add', 'mine.txt');
    git(fx.repo, 'commit', '-q', '-m', 'mine');
    await focusWindow();
    await T.until('one to push: the box shows Push 1↑', `document.querySelector('#scm-chip')?.textContent.includes('Push 1↑')`, 10000);
    await menu('Push');
    await T.until('the error dialog with git\'s words', `${dialog('failed')}?.querySelector('.scm-said').textContent.includes('rejected')`, 20000);
    assert.deepEqual(await T.js(`return [...${dialog('failed')}.querySelectorAll('button')].map((b) => b.textContent)`), ['Close'], 'nothing done for the user: only Close');
    await T.shot('w28-push-refused');
    await T.js(`${dialog('failed')}.querySelector('button').click()`);
    await menu('Pull, Push', 'Pull (Rebase)');
    await statusSays('work: pulled.');
    await menu('Push');
    await statusSays('work: pushed.');
    assert.deepEqual(git(bare, 'log', '-2', '--format=%s', branch).trim().split('\n'), ['mine', 'teammate.txt'], 'mine went up on top of the teammate\'s commit');
    otherPushes('teammate-2.txt');
    git(fx.repo, 'commit', '-q', '--allow-empty', '-m', 'mine again');
    await menu('Pull, Push', 'Sync');
    await T.until('the failure dialog with git\'s words', `${dialog('failed')}?.querySelector('h2').textContent === 'Sync did not go through' && !!${dialog('failed')}.querySelector('.scm-said').textContent`, 20000);
    await T.js(`${dialog('failed')}.querySelector('button').click()`);
    await T.until('closed', `!${dialog('failed')}`);
    await menu('Pull, Push', 'Sync (Rebase)');
    await statusSays('work: synced.');
    assert.equal(git(bare, 'log', '-1', '--format=%s', branch), 'mine again');
  });

  step('w28 Push (Force) asks first, names the branch and says it overwrites the remote; main or master also needs the box ticked', async () => {
    git(fx.repo, 'commit', '-q', '--amend', '--allow-empty', '-m', 'mine, reworded');
    await menu('Pull, Push', 'Push (Force)…');
    await T.until('the force dialog', `${dialog('force')}?.querySelector('h2').textContent === 'Force push ${branch}?' && ${dialog('force')}.textContent.includes('overwrites ${branch} on the remote')`);
    const guarded = ['main', 'master'].includes(branch);
    assert.equal(await T.js(`return ${dialog('force')}.querySelector('[data-yes]').disabled`), guarded, 'on main or master the button waits for the box');
    if (guarded) await T.js(`${dialog('force')}.querySelector('[data-force="sure"]').click()`);
    await T.shot('w28-force');
    await yes('force');
    await statusSays('work: force pushed.');
    assert.equal(git(bare, 'rev-parse', branch), git(fx.repo, 'rev-parse', 'HEAD'));
  });

  step('w28 Branch: Create Branch makes and checks out a branch; Checkout refuses over changes not committed and offers Stash; Delete Branch asks first; Create Tag and Add Remote take their words', async () => {
    git(fx.repo, 'branch', 'w28-gone');
    await menu('Branch', 'Delete Branch…');
    await pick('ref', 'w28-gone');
    await T.until('Delete Branch asks first', `${dialog('delete-branch')}?.querySelector('h2').textContent === 'Delete w28-gone?'`);
    await yes('delete-branch');
    await statusSays('work: deleted w28-gone.');
    await menu('Tags', 'Create Tag…');
    await words('tag', 'w28-tag', 'a tag of w28');
    await statusSays('work: tagged w28-tag.');
    assert.equal(git(fx.repo, 'cat-file', '-t', 'w28-tag'), 'tag', 'with a message: an annotated tag');
    await menu('Remote', 'Add Remote…');
    await words('add-remote', 'w28-second', bare);
    await statusSays('work: added the remote w28-second.');
    await menu('Remote', 'Remove Remote');
    await pick('remote', 'w28-second');
    await statusSays('work: removed the remote w28-second.');
    fs.writeFileSync(path.join(fx.repo, 'app', 'reminders.js'), `${fs.readFileSync(path.join(fx.repo, 'app', 'reminders.js'), 'utf8')}// w28\n`);
    await menu('Branch', 'Create Branch…');
    await T.until('the picker, the name field first', `document.activeElement?.hasAttribute('data-new-branch')`);
    await T.js(`const f = document.activeElement; f.value = 'w28-side'; f.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`);
    await statusSays('work: made w28-side.');
    assert.equal(git(fx.repo, 'branch', '--show-current'), 'w28-side');
    git(fx.repo, 'commit', '-qam', 'w28 side');
    fs.appendFileSync(path.join(fx.repo, 'app', 'reminders.js'), '// w28 again\n');
    await menu('Checkout to…');
    await T.until('every branch, local and remote, then the tags', `[...${dialog('branches')}?.querySelectorAll('[role=option]') || []].map((o) => o.dataset.id).join() === ${JSON.stringify([branch, 'w28-side', `origin/${branch}`, 'w28-tag'].join())}`, 10000);
    await T.shot('w28-checkout');
    await T.js(`${dialog('branches')}.querySelector('[data-id="${branch}"]').click()`);
    await T.until('refused only because git would overwrite them, with Stash offered', `${dialog('branches')}.querySelector('[data-branch-said]').textContent.startsWith('Not checked out: work has changes that checking out') && !!${dialog('branches')}.querySelector('[data-branch-stash]')`);
    await T.js(`${dialog('branches')}.querySelector('[data-branch-stash]').click()`);
    await T.until('the stash dialog', `!!${dialog('stash')}?.querySelector('[data-word]')`);
  });

  step('w28 Stash saves the changes with a message; Pop Latest, Include Untracked, View, Apply and Drop (asking first) from the Stash submenu; Drop All with none says so', async () => {
    await words('stash', 'w28 wip');
    await statusSays('work: stashed.');
    assert.equal(git(fx.repo, 'stash', 'list', '--format=%gs'), 'On w28-side: w28 wip');
    await menu('Stash', 'Pop Latest Stash');
    await statusSays('work: popped stash@{0}.');
    assert.ok(fs.readFileSync(path.join(fx.repo, 'app', 'reminders.js'), 'utf8').endsWith('// w28 again\n'), 'the change is back');
    const loose = path.join(fx.repo, 'app', 'w28-new.txt');
    fs.writeFileSync(loose, 'not tracked\n');
    await menu('Stash', 'Stash (Include Untracked)');
    await words('stash', '');
    await statusSays('work: stashed.');
    assert.equal(fs.existsSync(loose), false, 'the untracked file went into it');
    const hash = git(fx.repo, 'rev-parse', 'stash@{0}');
    await menu('Stash', 'View Stash…');
    await pick('stash-pick', hash);
    await T.until('the stash\'s files, its untracked one too', `[...${dialog('stash-view')}?.querySelectorAll('[role=option]') || []].map((o) => o.dataset.id + ':' + o.querySelector('.scm-letter').textContent).join() === 'app/reminders.js:M,app/w28-new.txt:U'`);
    await T.shot('w28-stash-view');
    await T.js(`${dialog('stash-view')}.querySelector('[role=option]').click()`);
    await T.until('its diff, named by the stash\'s short hash', `document.querySelector('.doc-tab:not([data-tab-kind="chat"]).on [data-part=note]')?.textContent === ${JSON.stringify(hash.slice(0, 7))}`, 10000);
    await T.openTab('scm');
    await menu('Stash', 'Apply Stash…');
    await pick('stash-pick', hash);
    await statusSays('work: applied stash@{0}.');
    assert.ok(fs.existsSync(loose), 'apply brings it back');
    await menu('Stash', 'Drop Stash…');
    await pick('stash-pick', hash);
    await T.until('drop asks first', `${dialog('drop')}?.querySelector('h2').textContent === 'Drop stash@{0}?'`);
    await yes('drop');
    await statusSays('work: dropped stash@{0}.');
    await menu('Stash', 'Drop All Stashes…');
    await statusSays('There are no stashes in the repository.');
  });

  step('w28 Worktrees: Create Worktree on a new branch in the folder offered, Open says where one outside the task is, Delete asks first (again with force when it has changes)', async () => {
    const tree = slashes(path.join(path.dirname(fx.repo), `${path.basename(fx.repo)}.worktrees`, 'w28-tree'));
    await menu('Worktrees', 'Create Worktree…');
    await pick('worktree-ref', ' new');
    await words('worktree-branch', 'w28-tree');
    await T.until('the folder offered: beside the repository, as VS Code\'s', `${dialog('worktree-path')}?.querySelector('[data-word]').value === ${JSON.stringify(tree)}`);
    await yes('worktree-path');
    await statusSays('work: created the worktree w28-tree.');
    assert.equal(git(tree, 'branch', '--show-current'), 'w28-tree');
    await menu('Worktrees', 'Open Worktree…');
    await pick('worktree-pick', tree);
    await statusSays(`${tree} is outside this task's folder`);
    fs.writeFileSync(path.join(tree, 'dirty.txt'), 'x\n');
    await menu('Worktrees', 'Delete Worktree…');
    await pick('worktree-pick', tree);
    await T.until('Delete asks first', `${dialog('delete-worktree')}?.querySelector('h2').textContent === 'Delete the worktree w28-tree?'`);
    await yes('delete-worktree');
    await T.until('it has changes: asked again', `!!${dialog('delete-worktree-force')}`, 10000);
    await yes('delete-worktree-force');
    await statusSays('work: deleted the worktree w28-tree.');
    assert.equal(fs.existsSync(tree), false);
    git(fx.repo, 'branch', '-q', '-D', 'w28-tree');
  });

  step('w28 a merge that stops: git\'s words keep their lines, the input holds git\'s merge message and Continue ends it; a rebase that stops shows "<branch> (Rebasing)"; Checkout to (Detached) takes a commit hash; the row\'s right-click opens a terminal there; a repository git cannot read is its own row', async () => {
    const chip = `document.querySelector('#grp-repos .scm-branch')`, input = `document.querySelector('#scm-message')`, x = path.join(fx.repo, 'app', 'w28.txt');
    const commitX = (text, msg) => { fs.writeFileSync(x, text); git(fx.repo, 'add', 'app/w28.txt'); git(fx.repo, 'commit', '-q', '-m', msg); };
    git(fx.repo, 'stash', '-q', '-u');
    try {
      git(fx.repo, 'branch', 'w28-clash');
      commitX('side\n', 'w28 side');
      git(fx.repo, 'checkout', '-q', 'w28-clash');
      commitX('clash\n', 'w28 clash');
      git(fx.repo, 'checkout', '-q', 'w28-side');
      await focusWindow();
      await menu('Branch', 'Merge…');
      await pick('ref', 'w28-clash');
      await T.until('the failure keeps git\'s line breaks', `${dialog('failed')}?.querySelector('.scm-said').textContent.includes('\\nCONFLICT')`, 20000);
      await T.shot('w28-merge-failed');
      await T.js(`${dialog('failed')}.querySelector('button').click()`);
      await T.until('git\'s merge message in the input, Continue under it', `${input}.value.startsWith("Merge branch 'w28-clash'") && !${input}.value.includes('#') && document.querySelector('#scm-commit-button').getAttribute('aria-label') === 'Continue'`, 10000);
      fs.writeFileSync(x, 'both\n');
      git(fx.repo, 'add', 'app/w28.txt');
      await focusWindow();
      await T.until('the conflict resolved', `!document.querySelector('#grp-changes .scm-file[data-letter="C"]')`, 10000);
      await T.click('#scm-commit-button');
      await statusSays('work: committed.');
      assert.equal(git(fx.repo, 'log', '-1', '--format=%s'), "Merge branch 'w28-clash' into w28-side");
      await T.until('the input empty again', `${input}.value === ''`, 10000);
      git(fx.repo, 'branch', 'w28-onto');
      commitX('side 2\n', 'w28 side 2');
      git(fx.repo, 'checkout', '-q', 'w28-onto');
      commitX('onto\n', 'w28 onto');
      git(fx.repo, 'checkout', '-q', 'w28-side');
      try { git(fx.repo, 'rebase', 'w28-onto'); } catch {}
      await focusWindow();
      await T.until('the branch chip names the branch being rebased', `${chip}.textContent.includes('w28-side* (Rebasing)')`, 10000);
      await T.shot('w28-rebasing');
      git(fx.repo, 'rebase', '--abort');
      await focusWindow();
      await T.until('the chip as before', `${chip}.textContent.endsWith('w28-side')`, 10000);
      await T.js(`SC.repos[0].name = 'a-long-repository-name'; paintScm()`);
      assert.equal(await T.js(`return S.layout.sideWidth`), 300, 'the side bar at its usual width');
      assert.deepEqual(await T.js(`const l = document.querySelector('#grp-repos .scm-branch-name'); return [l.textContent, l.scrollWidth <= l.clientWidth]`), ['w28-side', true],
        'beside a long repository name, the branch\'s name shows whole');
      await T.shot('w28-branch-whole');
      await T.js(`await Scm.refresh()`);
      await T.until('the row\'s own name back', `document.querySelector('#grp-repos .scm-repo-name').textContent === 'work'`);
      const back = git(fx.repo, 'rev-parse', 'HEAD~2');
      await menu('Checkout to…');
      await T.until('Checkout detached… in the picker', `!!${dialog('branches')}?.querySelector('[data-branch-detached]')`);
      await T.js(`${dialog('branches')}.querySelector('[data-branch-detached]').click()`);
      await T.until('the detached picker, the field first', `${dialog('branches')}?.querySelector('h2').textContent === 'Checkout to (Detached)…' && document.activeElement?.hasAttribute('data-new-branch')`);
      await T.js(`const f = document.activeElement; f.value = ${JSON.stringify(back.slice(0, 8))}; f.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`);
      await statusSays(`work: checked out ${back.slice(0, 8)} detached.`);
      assert.deepEqual([git(fx.repo, 'rev-parse', 'HEAD'), git(fx.repo, 'branch', '--show-current')], [back, '']);
      git(fx.repo, 'checkout', '-q', 'w28-side');
      await focusWindow();
      assert.deepEqual(await rightClick('#grp-repos .scm-repo'), ['Open in Integrated Terminal'], 'VS Code\'s repository menu, the items that work here');
      await pickIn('Source Control actions', 'Open in Integrated Terminal');
      await T.until('a terminal opened in the repository', `Panel.shown()?.startsWith('term:terminal-')`, 8000);
      const run = T.lastCall();
      assert.deepEqual([run[0], run[run.indexOf('--cwd') + 1]], ['run', fx.repo]);
      await T.js(`closeShell(${JSON.stringify(run[run.indexOf('--name') + 1].slice(fx.issue.length + 1))}); Panel.toggle(false)`);
      await T.js(`SC.repos = [{ repo: '/w28/gone', name: 'gone', short: '…/w28', error: 'git cannot read gone.', files: [], staged: [] }, ...SC.repos]; paintScm()`);
      assert.deepEqual(await T.js(`return [...document.querySelectorAll('#grp-repos .scm-repo')].map((r) => r.querySelector('.scm-repo-error')?.textContent || r.querySelector('.scm-repo-name').textContent)`),
        ['git cannot read gone.', 'work'], 'the unreadable repository says so on its row; the others show as ever');
      await T.shot('w28-repo-error');
      await T.js(`Scm.refresh()`);
      await T.until('the rows as git reads them', `document.querySelectorAll('#grp-repos .scm-repo').length === 1`);
      assert.deepEqual(keyframeWarnings, [], 'no animation keyframe without its unit');
    } finally {
      for (const b of ['w28-clash', 'w28-onto']) try { git(fx.repo, 'branch', '-q', '-D', b); } catch {}
      git(fx.repo, 'stash', 'pop', '-q');
    }
  });

  step('w28 Refresh in the commit box\'s ⋮ reads the repository again at once: a file changed outside the window shows after the pick alone; Ctrl+R does the same; a read git fails shows its error with Retry in place of the rows, and Retry works once the cause is gone', async () => {
    const changes = '.group[data-group="changes"]', dotGit = path.join(fx.repo, '.git');
    const config = path.join(dotGit, 'config'), kept = fs.readFileSync(config);
    // Windows has no mode that keeps git out of a folder, so there its settings file is broken instead.
    const readable = () => (WINDOWS ? fs.writeFileSync(config, kept) : fs.chmodSync(dotGit, 0o755));
    const row = `!!document.querySelector('#grp-changes .scm-file[data-path="app/w28-outside.txt"]')`, outside = path.join(fx.repo, 'app', 'w28-outside.txt');
    await T.openTab('scm');
    await T.until('the repository read', `!!document.querySelector('#grp-repos [data-repo-menu]')`, 10000);
    await T.sleep(1000);
    assert.equal(await T.js(`return document.querySelectorAll('#side-scroll .group:is([data-group="changes"], [data-group="repos"]) [data-refresh]').length`), 0, 'no second Refresh on the section headers');
    await T.js(`window.w28Scm = { ...Scm }; Scm.refresh = Scm.refreshCached = () => Promise.resolve()`);
    try {
      fs.writeFileSync(outside, 'outside\n');
      await T.sleep(1500);
      assert.equal(await T.js(`return ${row}`), false, 'not listed before the click: nothing else read the repository');
      await T.click('#scm-more');
      await pickIn('Git actions on work', 'Refresh');
      await T.until('the file changed outside listed', row, 10000);
      await T.shot('w28-refresh');
      fs.rmSync(outside);
      await T.js(`refreshHere()`);
      await T.until('Ctrl+R\'s refresh drops it again', `!${row}`, 10000);
      if (WINDOWS) fs.writeFileSync(config, '[broken'); else fs.chmodSync(dotGit, 0);
      await T.js(`refreshHere()`);
      await T.until('the error in one line with Retry, the rows hidden', `document.querySelector('${changes} > .load-error')?.textContent === 'git cannot read ${path.basename(fx.repo)}.Retry'
        && getComputedStyle(document.querySelector('${changes} > .pane-body')).display === 'none' && !!document.querySelector('.group[data-group="repos"] > .load-error')`, 10000);
      await T.shot('w28-refresh-failed');
      readable();
      await T.js(`document.querySelector('${changes} > .load-error [data-retry]').click()`);
      await T.until('Retry reads again: the rows back, no error line', `!document.querySelector('#side .load-error') && getComputedStyle(document.querySelector('${changes} > .pane-body')).display !== 'none'
        && !${row} && document.querySelectorAll('#grp-repos [data-repo-menu]').length === 1`, 10000);
    } finally {
      readable();
      await T.js(`Object.assign(Scm, window.w28Scm)`);
    }
  });

  step('w28 the task\'s repository as it was: its branch, its first commit, no remote, no tag, its two changes', async () => {
    const reminders = path.join(fx.repo, 'app', 'reminders.js'), edited = fs.readFileSync(reminders, 'utf8');
    git(fx.repo, 'checkout', '-q', '-f', branch);
    git(fx.repo, 'reset', '-q', first);
    git(fx.repo, 'remote', 'remove', 'origin');
    git(fx.repo, 'branch', '-q', '-D', 'w28-side');
    git(fx.repo, 'tag', '-d', 'w28-tag');
    fs.rmSync(path.join(path.dirname(fx.repo), `${path.basename(fx.repo)}.worktrees`), { recursive: true, force: true });
    for (const f of ['mine.txt', 'teammate.txt', 'teammate-0.txt', 'teammate-2.txt', 'app/w28.txt', 'app/w28-new.txt']) fs.rmSync(path.join(fx.repo, f), { force: true });
    fs.writeFileSync(reminders, edited.replace(/\/\/ w28\n$/, ''));
    assert.deepEqual(git(fx.repo, 'status', '--porcelain').split('\n').map((l) => l.trim()).sort(), changesBefore, 'the changes it found, earlier parts\' included');
  });
};
