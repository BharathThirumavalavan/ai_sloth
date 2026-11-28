// W28: Source Control's git actions, the user's own clicks: the commit box, the "..." menu on a repository (pull, push,
// fetch, publish, force push, checkout, create branch, stash) with its dialogs, and each agent's switch in Settings.
// The task's repository gets a bare remote beside it and a second clone that pushes, as a teammate would.
const { execFileSync } = require('node:child_process');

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
  const statusSays = (start) => T.until(`the status line says ${start}`, `document.querySelector('#status').textContent.startsWith(${JSON.stringify(start)})`, 20000);
  const MENU = `[role=menu][aria-label="Git actions on work"]`;
  const menu = async (label) => {
    await T.js(`document.querySelector('#grp-repos [data-repo-menu]').click()`);
    await T.until('the menu', `!!document.querySelector('${MENU}')`);
    await T.js(`[...document.querySelectorAll('${MENU} [role=menuitem]')].find((b) => b.textContent.endsWith(${JSON.stringify(label)})).click()`);
    await T.until('the menu closes once an action is picked', `!document.querySelector('${MENU}')`);
  };
  const press = (hook, attr) => T.js(`${dialog(hook)}.querySelector('[${attr}]').click()`);
  let branch, first, changesBefore;

  step('w28 the "..." on a repository row opens VS Code\'s git actions; Commit and Push are the user\'s own clicks', async () => {
    for (const [k, v] of [['user.name', 'test'], ['user.email', 'test@example.com'], ['commit.gpgsign', 'false']]) git(fx.repo, 'config', k, v);
    first = git(fx.repo, 'rev-parse', 'HEAD');
    changesBefore = git(fx.repo, 'status', '--porcelain').split('\n').map((l) => l.trim()).sort();
    branch = git(fx.repo, 'branch', '--show-current');
    git(fx.root, 'init', '-q', '--bare', bare);
    git(fx.repo, 'remote', 'add', 'origin', bare);
    await T.openTab('scm');
    await T.js(`dispatchEvent(new Event('focus'))`);
    await T.until('the repository row and its commit box', `!!document.querySelector('#grp-repos [data-repo-menu]') && !!document.querySelector('#scm-message')`, 10000);
    assert.equal(await T.js(`return document.querySelector('#scm-message').placeholder`), `Message (Ctrl+Enter to commit on ${branch})`);
    await T.js(`document.querySelector('#grp-repos [data-repo-menu]').click()`);
    await T.until('the menu', `!!document.querySelector('${MENU}')`);
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('${MENU} [role=menuitem]')].map((b) => b.querySelector('span.flex-1').textContent)`),
      ['Pull', 'Pull (Rebase)', 'Pull (Fast-forward Only)', 'Push', 'Force Push…', 'Fetch', 'Fetch (Prune)', 'Fetch From All Remotes', 'Checkout to…', 'Create Branch…', 'Stash…']);
    await T.shot('w28-menu');
    T.key('Escape');
    await T.until('closed', `!document.querySelector('${MENU}')`);
  });

  step('w28 Commit: an empty message is refused with its reason; Ctrl+Enter commits every change listed with the message', async () => {
    await T.click('#scm-commit-button');
    await statusSays('✗ Not committed: write a message first.');
    fs.writeFileSync(path.join(fx.repo, 'app', 'w28.txt'), 'w28\n');
    await T.js(`const m = document.querySelector('#scm-message'); m.value = 'w28 work'; m.dispatchEvent(new Event('input', { bubbles: true }));
      m.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }))`);
    await statusSays('✓ work: committed.');
    assert.equal(git(fx.repo, 'log', '-1', '--format=%s'), 'w28 work');
    await T.until('no changes left, the box empty', `document.querySelectorAll('#grp-changes .scm-file').length === 0 && document.querySelector('#scm-message').value === ''`, 10000);
  });

  step('w28 a file row under the pointer: Stage moves it to Staged Changes, Unstage back; Discard asks first (Cancel keeps, Discard restores, an untracked file is deleted); Commit with something staged commits only that', async () => {
    const file = (rel, stage = 'changes') => `#grp-changes .scm-file[data-stage="${stage}"][data-path="${rel}"]`;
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
    await T.js(`dispatchEvent(new Event('focus'))`);
    await T.until('both in Changes', `!!document.querySelector('${file('app/w28.txt')}') && !!document.querySelector('${file('app/w28-loose.txt')}')`, 10000);
    assert.deepEqual(await labels('app/w28.txt'), ['Open File', 'Discard Changes', 'Stage Changes'], 'VS Code\'s three, in its order');
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('#changes-acts .scm-act')].map((b) => b.getAttribute('aria-label'))`), ['Discard All Changes', 'Stage All Changes'], 'the Changes header has Discard All and Stage All');
    await hoverAct('app/w28.txt', 'changes', 'Stage Changes');
    await T.until('under Staged Changes, above Changes', `!!document.querySelector('${file('app/w28.txt', 'staged')}') && !document.querySelector('${file('app/w28.txt')}')
      && [...document.querySelectorAll('#grp-changes .scm-part')].map((p) => p.querySelector('span.flex-1').textContent).join() === 'Staged Changes,Changes'`, 10000);
    assert.equal(git(fx.repo, 'diff', '--cached', '--name-only'), 'app/w28.txt');
    assert.deepEqual(await labels('app/w28.txt', 'staged'), ['Open File', 'Unstage Changes']);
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
    await press('discard', 'data-discard="yes"');
    await statusSays('✓ work: discarded.');
    assert.equal(fs.readFileSync(tracked, 'utf8'), 'w28\n', 'Discard restores the committed file');
    await hoverAct('app/w28-loose.txt', 'changes', 'Discard Changes');
    await T.until('an untracked file: Delete', `${dialog('discard')}?.querySelector('h2').textContent === 'Delete w28-loose.txt?'`);
    await press('discard', 'data-discard="yes"');
    await T.until('gone from Changes', `!document.querySelector('${file('app/w28-loose.txt')}')`, 10000);
    assert.equal(fs.existsSync(loose), false, 'the untracked file is deleted');
    fs.writeFileSync(tracked, 'w28 staged\n');
    fs.writeFileSync(loose, 'not staged\n');
    await T.js(`dispatchEvent(new Event('focus'))`);
    await T.until('both in Changes again', `!!document.querySelector('${file('app/w28.txt')}') && !!document.querySelector('${file('app/w28-loose.txt')}')`, 10000);
    await hoverAct('app/w28.txt', 'changes', 'Stage Changes');
    await T.until('staged', `!!document.querySelector('${file('app/w28.txt', 'staged')}')`, 10000);
    await T.js(`const m = document.querySelector('#scm-message'); m.value = 'w28 staged only'; m.dispatchEvent(new Event('input', { bubbles: true }))`);
    await T.click('#scm-commit-button');
    await statusSays('✓ work: committed.');
    assert.deepEqual([git(fx.repo, 'log', '-1', '--format=%s'), git(fx.repo, 'show', '--name-only', '--format=', 'HEAD')], ['w28 staged only', 'app/w28.txt'], 'only the staged file went in');
    await T.until('the other file still in Changes, nothing staged', `!!document.querySelector('${file('app/w28-loose.txt')}') && !document.querySelector('[data-fold="scm:staged"]')`, 10000);
    fs.rmSync(loose);
  });

  step('w28 Push is a plain git push: with no upstream it fails with git\'s words and offers Publish, which pushes and tracks it; Fetch reports', async () => {
    await menu('Push');
    await T.until('the error dialog with git\'s words and Publish', `${dialog('publish')}?.querySelector('h2').textContent === 'Push did not go through' && ${dialog('publish')}.querySelector('.scm-said').textContent.includes('has no upstream branch')`, 10000);
    await T.shot('w28-publish');
    await press('publish', 'data-publish="once"');
    await statusSays('✓ work: pushed.');
    assert.equal(git(fx.repo, 'rev-parse', '--abbrev-ref', '@{upstream}'), `origin/${branch}`);
    git(fx.root, 'clone', '-q', bare, other);
    await menu('Fetch (Prune)');
    await statusSays('✓ work: fetched.');
    otherPushes('teammate-0.txt');
    await menu('Pull');
    await statusSays('✓ work: pulled.');
    assert.equal(git(fx.repo, 'log', '-1', '--format=%s'), 'teammate-0.txt', 'a plain git pull brought the teammate\'s commit');
  });

  step('w28 a push the remote refuses fails with git\'s words and only Close; Pull (Rebase) then Push go through', async () => {
    otherPushes('teammate.txt');
    fs.writeFileSync(path.join(fx.repo, 'mine.txt'), 'mine\n');
    git(fx.repo, 'add', 'mine.txt');
    git(fx.repo, 'commit', '-q', '-m', 'mine');
    await menu('Push');
    await T.until('the error dialog with git\'s words', `${dialog('failed')}?.querySelector('.scm-said').textContent.includes('rejected')`, 20000);
    assert.deepEqual(await T.js(`return [...${dialog('failed')}.querySelectorAll('button')].map((b) => b.textContent)`), ['Close'], 'nothing done for the user: only Close');
    await T.shot('w28-push-refused');
    await T.js(`${dialog('failed')}.querySelector('button').click()`);
    await menu('Pull (Rebase)');
    await statusSays('✓ work: pulled.');
    await menu('Push');
    await statusSays('✓ work: pushed.');
    assert.deepEqual(git(bare, 'log', '-2', '--format=%s', branch).trim().split('\n'), ['mine', 'teammate.txt'], 'mine went up on top of the teammate\'s commit');
  });

  step('w28 Force push asks first, names the branch and says it overwrites the remote; main or master also needs the box ticked', async () => {
    git(fx.repo, 'commit', '-q', '--amend', '-m', 'mine, reworded');
    await menu('Force Push…');
    await T.until('the force dialog', `${dialog('force')}?.querySelector('h2').textContent === 'Force push ${branch}?' && ${dialog('force')}.textContent.includes('overwrites ${branch} on the remote')`);
    const guarded = ['main', 'master'].includes(branch);
    assert.equal(await T.js(`return ${dialog('force')}.querySelector('[data-force="push"]').disabled`), guarded, 'on main or master the button waits for the box');
    if (guarded) await T.js(`${dialog('force')}.querySelector('[data-force="sure"]').click()`);
    await T.shot('w28-force');
    await press('force', 'data-force="push"');
    await statusSays('✓ work: force pushed.');
    assert.equal(git(bare, 'rev-parse', branch), git(fx.repo, 'rev-parse', 'HEAD'));
  });

  step('w28 what git refuses shows its own words and a next step in a dialog', async () => {
    otherPushes('teammate-2.txt');
    git(fx.repo, 'commit', '-q', '--allow-empty', '-m', 'mine again');
    await menu('Pull (Fast-forward Only)');
    await T.until('the failure dialog', `!!${dialog('failed')}?.querySelector('.scm-said').textContent`, 20000);
    assert.deepEqual(await T.js(`return [...${dialog('failed')}.querySelectorAll('button')].map((b) => b.textContent)`), ['Close'], 'git\'s words and Close');
    await T.shot('w28-failed');
    await T.js(`${dialog('failed')}.querySelector('button').click()`);
    await T.until('closed', `!${dialog('failed')}`);
    await menu('Pull (Rebase)');
    await statusSays('✓ work: pulled.');
  });

  step('w28 Create Branch makes and checks out a branch; Checkout refuses over changes not committed and offers Stash', async () => {
    fs.writeFileSync(path.join(fx.repo, 'app', 'reminders.js'), `${fs.readFileSync(path.join(fx.repo, 'app', 'reminders.js'), 'utf8')}// w28\n`);
    await menu('Create Branch…');
    await T.until('the picker, the name field first', `document.activeElement?.hasAttribute('data-new-branch')`);
    await T.js(`const f = document.activeElement; f.value = 'w28-side'; f.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`);
    await statusSays('✓ work: made w28-side.');
    assert.equal(git(fx.repo, 'branch', '--show-current'), 'w28-side');
    await menu('Checkout to…');
    await T.until('every branch, local and remote', `[...${dialog('branches')}?.querySelectorAll('[role=option]') || []].map((o) => o.dataset.id).join() === ${JSON.stringify([branch, 'w28-side', `origin/${branch}`].join())}`, 10000);
    await T.shot('w28-checkout');
    await T.js(`${dialog('branches')}.querySelector('[data-id="${branch}"]').click()`);
    await T.until('refused, with Stash offered', `${dialog('branches')}.querySelector('[data-branch-said]').textContent.startsWith('Not checked out: work has changes not committed') && !!${dialog('branches')}.querySelector('[data-branch-stash]')`);
    await press('branches', 'data-branch-stash');
    await T.until('the stash dialog', `!!${dialog('stash')}?.querySelector('[data-stash-message]')`);
  });

  step('w28 Stash saves the changes with a message; the list pops, applies and drops (drop asks first in the window)', async () => {
    await T.js(`const m = ${dialog('stash')}.querySelector('[data-stash-message]'); m.value = 'w28 wip'; ${dialog('stash')}.querySelector('[data-stash-save]').click()`);
    await statusSays('✓ work: stashed.');
    await T.until('listed', `${dialog('stash')}.querySelector('[role=option]')?.textContent.includes('On w28-side: w28 wip')`);
    await T.shot('w28-stash');
    await T.js(`${dialog('stash')}.querySelector('[data-stash-act="pop"]').click()`);
    await statusSays('✓ work: popped stash@{0}.');
    await T.until('none left', `${dialog('stash')}.textContent.includes('No stashes.')`);
    assert.ok(fs.readFileSync(path.join(fx.repo, 'app', 'reminders.js'), 'utf8').endsWith('// w28\n'), 'the change is back');
    const loose = path.join(fx.repo, 'app', 'w28-new.txt');
    fs.writeFileSync(loose, 'not tracked\n');
    await T.js(`${dialog('stash')}.querySelector('[data-stash-untracked]').click(); ${dialog('stash')}.querySelector('[data-stash-save]').click()`);
    await T.until('one stash, with the untracked files', `${dialog('stash')}.querySelectorAll('[role=option]').length === 1`, 10000);
    assert.equal(fs.existsSync(loose), false, 'the untracked file went into it');
    await T.js(`${dialog('stash')}.querySelector('[data-stash-act="apply"]').click()`);
    await statusSays('✓ work: applied stash@{0}.');
    assert.ok(fs.existsSync(loose), 'apply brings it back');
    await T.js(`${dialog('stash')}.querySelector('[data-stash-act="drop"]').click()`);
    await T.until('drop asks first', `${dialog('drop')}?.querySelector('h2').textContent === 'Drop stash@{0}?'`);
    await press('drop', 'data-drop="yes"');
    await T.until('dropped', `!${dialog('drop')} && ${dialog('stash')}.textContent.includes('No stashes.')`, 10000);
    await T.js(`[...${dialog('stash')}.querySelectorAll('button')].find((b) => b.textContent === 'Done').click()`);
    await T.until('closed', `!${dialog('stash')}`);
  });

  step('w28 Settings, Team: a switch per agent; off stops it and its dot turns red, on brings it back; the coordinator alone cannot be turned off', async () => {
    const sf = path.join(fx.hcDir, 'states.json'), was = fs.readFileSync(sf, 'utf8'), fake = path.join(fx.root, 'w28-group.sh');
    fs.writeFileSync(fake, `#!/usr/bin/env python3\nimport json, sys\nf = ${JSON.stringify(sf)}\ns = json.load(open(f))\ns[sys.argv[3]] = 'idle'\njson.dump(s, open(f, 'w'))\n`, { mode: 0o755 });
    process.env.AI_SLOTH_GROUP_SH = fake;
    const sw = (role) => `document.querySelector('#view-settings [data-session-switch="${role}"]')`;
    await T.js(`Settings.open('team')`);
    await T.until('a switch per agent, each on', `[...document.querySelectorAll('#view-settings [data-session-switch]')].map((s) => s.dataset.sessionSwitch + ':' + s.getAttribute('aria-checked')).join() === 'coordinator:true,builder:true,tester:true'`, 10000);
    await T.shot('w28-switches');
    await T.js(`${sw('builder')}.click()`);
    await statusSays('✓ The builder is stopped.');
    await T.until('its switch off, its dot red', `${sw('builder')}?.getAttribute('aria-checked') === 'false' && getComputedStyle(document.querySelector('#grp-team .card[data-role="builder"]:not(.smith) .dot-only')).color === 'rgb(255, 178, 187)'`, 15000);
    await T.js(`${sw('builder')}.click()`);
    await statusSays('✓ The builder was restarted. It keeps its history.');
    await T.until('on again', `${sw('builder')}?.getAttribute('aria-checked') === 'true'`, 15000);
    await T.js(`${sw('builder')}.click()`);
    await T.until('builder off', `${sw('builder')}?.getAttribute('aria-checked') === 'false'`, 15000);
    await T.js(`${sw('tester')}.click()`);
    await T.until('tester off; the coordinator, alone, cannot be turned off', `${sw('tester')}?.getAttribute('aria-checked') === 'false' && ${sw('coordinator')}.disabled`, 15000);
    const [x, y] = await T.js(`const r = document.querySelector('#view-settings [data-session="coordinator"]').getBoundingClientRect(); return [Math.round(r.left + 20), Math.round(r.top + r.height / 2)]`);
    T.wc.sendInputEvent({ type: 'mouseMove', x, y });
    await T.until('the tooltip says why', `[...document.querySelectorAll('[role=tooltip]')].some((t) => t.textContent.startsWith('The coordinator is the only session running'))`);
    await T.shot('w28-coordinator-alone');
    T.states({ builder: 'idle' });
    await T.until('the builder back by itself: its switch follows without reopening the page', `${sw('builder')}?.getAttribute('aria-checked') === 'true'`, 15000);
    fs.writeFileSync(sf, was);
  });

  step('w28 Refresh in a Source Control header reads the repository again at once: a file changed outside the window shows after the click alone; a read git fails shows its error with Retry in place of the rows, and Retry works once the cause is gone', async () => {
    const changes = '.group[data-group="changes"]', tool = `${changes} [data-refresh="changes"]`, dotGit = path.join(fx.repo, '.git');
    const row = `!!document.querySelector('#grp-changes .scm-file[data-path="app/w28-outside.txt"]')`, outside = path.join(fx.repo, 'app', 'w28-outside.txt');
    const center = (sel) => T.js(`const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]`);
    await T.openTab('scm');
    await T.js(`window.w28ScmRefresh = Scm.refresh; Scm.refresh = () => {}`);  // the team poll's own re-read kept out: only the click reads
    try {
      assert.deepEqual(await T.js(`return ['repos', 'changes', 'graph'].map((n) => document.querySelectorAll('.group[data-group="' + n + '"] > .side-title > [data-refresh]').length)`), [1, 1, 1], 'Repositories, Changes and Graph each have Refresh in their header');
      fs.writeFileSync(outside, 'outside\n');
      await T.sleep(1500);
      assert.equal(await T.js(`return ${row}`), false, 'not listed before the click: nothing else read the repository');
      const [hx, hy] = await center(`${changes} .fold-name`);
      T.wc.sendInputEvent({ type: 'mouseMove', x: hx, y: hy });
      await T.until('Refresh shown with the pointer on the pane', `getComputedStyle(document.querySelector('${tool}')).visibility === 'visible'`);
      T.mouseClick(...await center(tool));
      await T.until('the icon turns while it reads', `document.querySelector('${tool}').classList.contains('spinning')`, 2000);
      await T.until('the file changed outside listed', row, 10000);
      await T.until('the turning stops', `!document.querySelector('${tool}').classList.contains('spinning')`, 5000);
      await T.shot('w28-refresh');
      fs.rmSync(outside);
      fs.chmodSync(dotGit, 0);
      await T.js(`document.querySelector('${tool}').click()`);
      await T.until('the error in one line with Retry, the rows hidden', `document.querySelector('${changes} > .load-error')?.textContent === 'git cannot read ${path.basename(fx.repo)}.Retry'
        && getComputedStyle(document.querySelector('${changes} > .pane-body')).display === 'none' && !!document.querySelector('.group[data-group="repos"] > .load-error')`, 10000);
      await T.shot('w28-refresh-failed');
      fs.chmodSync(dotGit, 0o755);
      await T.js(`document.querySelector('${changes} > .load-error [data-retry]').click()`);
      await T.until('Retry reads again: the rows back, no error line', `!document.querySelector('#side .load-error') && getComputedStyle(document.querySelector('${changes} > .pane-body')).display !== 'none'
        && !${row} && document.querySelectorAll('#grp-repos [data-repo-menu]').length === 1`, 10000);
    } finally {
      fs.chmodSync(dotGit, 0o755);
      await T.js(`Scm.refresh = window.w28ScmRefresh`);
    }
  });

  step('w28 the task\'s repository as it was: its branch, its first commit, no remote, its two changes', async () => {
    git(fx.repo, 'checkout', '-q', branch);
    git(fx.repo, 'reset', '-q', first);
    git(fx.repo, 'remote', 'remove', 'origin');
    git(fx.repo, 'branch', '-q', '-D', 'w28-side');
    for (const f of ['mine.txt', 'teammate.txt', 'teammate-0.txt', 'teammate-2.txt', 'app/w28.txt', 'app/w28-new.txt']) fs.rmSync(path.join(fx.repo, f), { force: true });
    const reminders = path.join(fx.repo, 'app', 'reminders.js');
    fs.writeFileSync(reminders, fs.readFileSync(reminders, 'utf8').replace(/\/\/ w28\n$/, ''));
    assert.deepEqual(git(fx.repo, 'status', '--porcelain').split('\n').map((l) => l.trim()).sort(), changesBefore, 'the changes it found, earlier parts\' included');
  });
};
