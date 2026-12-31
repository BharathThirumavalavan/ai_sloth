const { execFileSync } = require('node:child_process');

module.exports = (step, T) => {
  const { fx, assert, fs, path } = T;
  const onScreen = (sel) => `(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; })()`;

  step('W92 a risky-command card shows the command, folder, risk, why and undo in the error colour, and approves once', async () => {
    fs.writeFileSync(path.join(fx.g, 'group.json'), JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(fx.g, 'group.json'))), front: 'ai_sloth' }));
    await T.until('the task reads as an ai_sloth one', 'S.st?.sloth === true', 8000);
    await T.openSession();
    const exact = { command: 'git reset --hard HEAD~3', cwd: fx.repo, risk: 'moves the branch back 3 commits; they stay only in the reflog for about 90 days',
      why: 'the last 3 commits were made on the wrong base', undo: 'cannot be undone once the reflog expires; until then git reset --hard ORIG_HEAD' };
    const spec = { type: 'approval', kind: 'risky-command', title: 'Move the branch back 3 commits', why: 'The last 3 commits sit on the wrong base', scope: 'main issue',
      what_will_happen: ['The command runs once, exactly as shown'], what_else_changes: [], after_approve_you_will_be_asked: [], exact };
    const file = path.join(fx.root, 'w92-spec.json'), cardsPy = path.join(process.env.CLAUDE_GROUP_SKILL || path.join(__dirname, '../../../skill'), 'scripts/cards.py');
    fs.writeFileSync(file, JSON.stringify(spec));
    const made = JSON.parse(fx.python([cardsPy, 'new', fx.g, file, '--by', T.SESSION]));
    fs.appendFileSync(path.join(fx.g, 'inbox.jsonl'), `${JSON.stringify({ at: fx.at(0), from: T.SESSION, kind: 'card', card: made.id, version: made.version })}\n`);
    await T.until('the risky-command card is pinned', `document.querySelector('#card .title')?.textContent === ${JSON.stringify(spec.title)} && !document.querySelector('#card').hidden`, 10000);
    await T.js(`document.querySelector('#card [aria-expanded="false"]')?.click()`);
    await T.until('the card is open', `!!document.querySelector('#card [data-risk]')?.offsetParent`);
    assert.deepEqual(await T.js(`return [document.querySelector('#card .ap-exact pre').textContent,
      [...document.querySelectorAll('#card .ap-exact .kv')].map((k) => [k.firstChild.textContent, k.lastChild.textContent]),
      document.querySelector('#card [data-risk]').dataset.risk, document.querySelector('#card [data-risk]').classList.contains('bg-error-container'),
      [...document.querySelectorAll('#card .ap-buttons button')].map((b) => b.textContent)]`),
    [exact.command, [['Folder', fx.repo], ['Risk', exact.risk], ['Why', exact.why], ['Undo', exact.undo]], 'lost', true, ['Reject', 'Approve once']],
    'the command boxed, then folder, risk, why and undo in the error colour; only Reject and Approve once');
    await T.js(`document.querySelector('#card [data-step="approve"]').scrollIntoView({ block: 'center' })`);
    assert.deepEqual(await T.js(`return [${onScreen('#card [data-step="reject"]')}, ${onScreen('#card [data-step="approve"]')}]`), [true, true], 'both buttons sit on screen');
    await T.shot('w92-risk-card');
    await T.sleep(800);
    await T.click('#card [data-step="approve"]');
    for (let i = 0; i < 100 && fx.rows('card-answers.jsonl').at(-1)?.id !== made.id; i++) await T.sleep(100);
    assert.deepEqual((({ id, choice }) => [id, choice])(fx.rows('card-answers.jsonl').at(-1)), [made.id, 'approve']);
  });

  step('W92 a push card shows where it goes, and one click on Approve is the whole answer', async () => {
    const git = (...a) => execFileSync('git', ['-C', fx.repo, ...a], { encoding: 'utf8' }).trim();
    const commit = git('rev-parse', 'HEAD'), branch = git('rev-parse', '--abbrev-ref', 'HEAD');
    const made = T.newCard({ type: 'approval', kind: 'push', title: 'Push the reminder fix', why: 'The work is committed and checked', scope: 'main issue',
      what_will_happen: ['The commit goes to GitHub'], what_else_changes: [], exact: { repo: fx.repo, remote: 'origin', commit, branch } });
    await T.until('the push card is pinned', `document.querySelector('#card .title')?.textContent === 'Push the reminder fix'`, 10000);
    await T.js(`document.querySelector('#card [aria-expanded="false"]')?.click()`);
    assert.deepEqual(await T.js(`return [[...document.querySelectorAll('#card .ap-exact .kv')].map((k) => k.lastChild.textContent),
      [...document.querySelectorAll('#card .ap-buttons button')].map((b) => b.textContent)]`), [[fx.repo, `${branch} → origin/${branch}`], ['Reject', 'Change', 'Approve']]);
    assert.ok((await T.js(`return document.querySelector('#card [data-commits-sent]').textContent`)).endsWith(` ${commit.slice(0, 7)}`), 'the commit it sends, by its message');
    assert.equal(await T.js(`return document.querySelectorAll('#card [role="switch"]').length`), 0, 'a card with one step has no switch');
    await T.sleep(800);
    await T.click('#card [data-step="approve"]');
    await T.until('approved by the one click', `S.st.cards.find((c) => c.id === '${made.id}')?.state === 'approved'`, 10000);
  });

  step('W92 one card holds commit, push and pull request: every switch starts off, each step shows what it does, See diff opens beside the chat, and one Approve sends what is on', async () => {
    const files = Array.from({ length: 10 }, (_, n) => (n ? `src/part-${n}.js` : 'reminder.js'));
    const body = ['## Why', 'The **saved copy** went stale.', '', ...Array.from({ length: 30 }, (_, n) => `- Case ${n + 1}: the reminder names the current technician`)].join('\n');
    const repos = ['api', 'web'].map((name) => path.join(fx.repo, name));
    const commits = repos.map((repo) => {
      const git = (...a) => execFileSync('git', ['-C', repo, ...a], { encoding: 'utf8' }).trim();
      execFileSync('git', ['init', '-q', '-b', 'fix', repo]);
      git('-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 'Read the technician from the booking');
      const changed = repo === repos[0] ? files : files.slice(0, 1);
      fs.mkdirSync(path.join(repo, 'src'));
      for (const file of changed) fs.writeFileSync(path.join(repo, file), 'send();\n');
      git('add', ...changed);
      return { repo, branch: 'fix', tree: git('write-tree'), message: 'Send the reminder to the current technician\n\nThe saved copy went stale when a job was reassigned.', files: changed.map((file) => ({ path: file, add: 1, del: 0 })) };
    });
    const made = T.newCard({ type: 'approval', kind: 'several-steps', title: 'Send the reminder fix out', why: 'Both repositories are checked', scope: 'main issue',
      what_will_happen: ['The steps you turn on run in this order'], what_else_changes: [], exact: { steps: [{ kind: 'commit', repositories: commits },
        { kind: 'push', repositories: repos.map((repo) => ({ repo, remote: 'origin', branch: 'fix' })) },
        { kind: 'pull-request', repositories: [{ repo: repos[0], base: 'main', head: 'fix', title: 'Send the reminder to the current technician', body }] }] } });
    await T.until('the card is pinned', `document.querySelector('#card .title')?.textContent === 'Send the reminder fix out'`, 10000);
    const shown = () => T.js(`return [...document.querySelectorAll('#card [data-card-step]')].map((s) => [s.dataset.cardStep, s.querySelector('[role="switch"]').getAttribute('aria-checked'), s.querySelector('[role="switch"]').disabled, s.querySelector('[role="status"]').textContent])`);
    const flip = (kind) => T.js(`document.querySelector('#card [data-card-step="${kind}"] [role="switch"]').click()`);
    const NONE_ON = [['commit', 'false', false, ''], ['push', 'false', true, 'Turn on Commit first'], ['pull-request', 'false', true, 'Turn on Push first']];
    const canApprove = () => T.js(`const why = document.querySelector('#card [data-nothing-on]'); return [!document.querySelector('#card [data-step="approve"]').disabled, why.offsetParent ? why.textContent : '']`);
    const buttonsShown = async (when) => assert.deepEqual(await T.js(`const inView = (step) => { const b = document.querySelector('#card [data-step="' + step + '"]'), r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); };
      const card = document.querySelector('#card'); return [...['reject', 'change', 'approve'].map(inView), card.scrollWidth <= card.clientWidth]`), [true, true, true, true], `${when}: the three buttons are in view and nothing scrolls sideways`);
    const goTo = async (sel) => { await T.js(`document.querySelector('#card ${sel}').scrollIntoView({ block: 'start' })`); await T.sleep(300); };
    const texts = (kind, sel) => T.js(`return [...document.querySelectorAll('#card [data-card-step="${kind}"] ${sel}')].map((x) => x.textContent)`);
    const showAll = (kind, sel) => T.js(`const s = document.querySelector('#card [data-card-step="${kind}"]'), b = [...s.querySelectorAll('button')].find((x) => x.textContent.startsWith('Show all')), size = () => s.querySelector('${sel}').offsetHeight, before = size(); b.click(); return [b.textContent, size() > before]`);
    assert.deepEqual(await shown(), NONE_ON, 'nothing is chosen for the user');
    assert.deepEqual(await canApprove(), [false, 'Turn on at least one step to approve.']);
    await buttonsShown('at first');
    await T.sleep(300);
    await T.shot('w92-steps-first');
    await goTo('[data-card-step="commit"]');
    await T.shot('w92-steps-commit');
    assert.deepEqual(await texts('commit', 'pre'), commits.map((c) => c.message), 'the whole message, with no click');
    assert.deepEqual(await texts('commit', '.kv'), repos.flatMap((repo) => [`Repository${repo}`, 'Branchfix']));
    assert.equal((await texts('commit', '[role="option"]')).length, 9, 'the first 8 files of one repository and the only one of the other');
    assert.deepEqual(await showAll('commit', '[data-commit-files]'), ['Show all 10 files', true]);
    assert.deepEqual(await texts('push', '.kv'), repos.flatMap((repo) => [`Repository${repo}`, 'Pushfix → origin/fix']));
    assert.deepEqual(await texts('push', '[data-commits-sent]'), ['The commit above', 'The commit above']);
    const older = await texts('push', '[data-older-commits] li');
    assert.deepEqual([older.length, older.every((li) => li.startsWith('Read the technician from the booking '))], [2, true], 'the older commit goes out too, by its message');
    await goTo('[data-card-step="push"]');
    await buttonsShown('at the push');
    await T.shot('w92-steps-push');
    assert.deepEqual((await texts('pull-request', '.kv')).slice(1), ['TitleSend the reminder to the current technician', 'Branchesfix → main', 'Opened asready for review']);
    assert.equal((await texts('pull-request', '[data-description] li')).length, 30, 'the description is drawn as markdown');
    await goTo('[data-card-step="pull-request"]');
    await T.shot('w92-steps-pull-request');
    assert.deepEqual(await showAll('pull-request', '[data-description]'), ['Show all', true]);
    await buttonsShown('with everything shown');

    await flip('commit');
    assert.deepEqual(await shown(), [['commit', 'true', false, ''], ['push', 'false', false, ''], ['pull-request', 'false', true, 'Turn on Push first']]);
    assert.deepEqual(await canApprove(), [true, '']);
    await flip('push');
    await flip('pull-request');
    assert.deepEqual((await shown()).map((s) => s[1]), ['true', 'true', 'true']);
    await flip('commit');
    assert.deepEqual([await shown(), (await canApprove())[0]], [NONE_ON, false], 'without its commit, the steps after it go off too');

    await flip('commit');
    fs.writeFileSync(path.join(repos[0], 'reminder.js'), 'changedSince();\n');
    const seeDiff = (n) => T.js(`document.querySelectorAll('#card [data-card-step="commit"] [role="option"]')[${n}].click()`);
    const open = (file) => T.until(`the diff of ${file}`, `S.diff?.path === '${file}' && !!S.diff.data && !!document.querySelector('#diff-body .code-host')`, 15000);
    const panes = () => T.js(`return S.layout.groups.map((g) => g.tabs.filter((t) => t.kind === 'chat' || t.kind === 'diff').map((t) => t.path || t.kind))`);
    await goTo('[data-commit-files]');
    await seeDiff(0);
    await open('reminder.js');
    await T.sleep(700);
    assert.deepEqual(await panes(), [['chat'], ['reminder.js']], 'the diff is in a pane beside the chat');
    assert.deepEqual(await T.js(`return [S.diff.data.before, S.diff.data.after]`), ['', 'send();\n'], 'what the card commits, not the edit made since');
    assert.equal(await T.js(`return S.diff.rel`), null, 'read only: nothing to stage or discard there');
    assert.deepEqual((await shown()).map((s) => s[1]), ['true', 'false', 'false'], 'the switches keep their state');
    await buttonsShown('with the diff beside it');
    await T.shot('w92-steps-diff-beside');
    await seeDiff(1);
    await open('src/part-1.js');
    assert.deepEqual(await panes(), [['chat'], ['src/part-1.js']], 'a second file opens in the same pane');
    await seeDiff(1);
    assert.deepEqual(await panes(), [['chat'], ['src/part-1.js']], 'the same file goes to the tab already open');
    await T.js(`const g = Layout.groupOf(S.layout, S.diff.key); setLayout(Layout.close(S.layout, g.id, S.diff.key))`);

    await T.js(`document.documentElement.dataset.scheme = 'light'; document.documentElement.style.setProperty('--theme-background', '#f4fbfa')`);
    await goTo('[data-card-step="commit"]');
    await T.sleep(500);
    await T.shot('w92-steps-light');
    await T.js(`delete document.documentElement.dataset.scheme; document.documentElement.style.removeProperty('--theme-background'); if (S.layout.sideOpen) toggleSide()`);
    await T.size(560, 900);
    await goTo('[data-card-step="commit"]');
    await T.sleep(500);
    await buttonsShown('in a narrow window');
    await T.shot('w92-steps-narrow');
    await goTo('[data-card-step="push"]');
    await T.shot('w92-steps-narrow-push');
    await seeDiff(0);
    await open('reminder.js');
    assert.deepEqual(await panes(), [['chat', 'reminder.js']], 'too narrow for two panes: a tab over the chat');
    await T.shot('w92-steps-narrow-diff');
    await T.click('#doc-head [data-key="chat"]');
    await T.until('back at the card', `!!document.querySelector('#card [data-card-step]')?.offsetParent`);
    assert.deepEqual((await shown()).map((s) => s[1]), ['true', 'false', 'false'], 'going back shows the card as it was');
    await T.size(1280, 760);
    await T.sleep(300);
    await T.click('#card [data-step="approve"]');
    await T.until('approved', `S.st.cards.find((c) => c.id === '${made.id}')?.state === 'approved'`, 10000);
    assert.deepEqual(fx.rows('card-answers.jsonl').at(-1).steps, ['commit']);
    const git = (...a) => execFileSync('git', ['-C', repos[0], ...a], { encoding: 'utf8' }).trim();
    git('-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', commits[0].message);
    const commit = git('rev-parse', 'HEAD');
    fs.appendFileSync(path.join(fx.g, 'card-used.jsonl'), `${JSON.stringify({ id: made.id, version: made.version, used_at: fx.at(0), step: 'commit', repo: repos[0], commit })}\n`);
    const row = `[...document.querySelectorAll('.card-row')].findLast((r) => r.querySelector('.title').textContent === 'Send the reminder fix out')`;
    const steps = `[...${row}.querySelectorAll('[data-card-step] [role="status"]')].map((s) => s.textContent).join('; ')`;
    await T.until('the row in the chat says what is done', `${steps} === 'Done in 1 of 2 repositories; Left out; Left out'`, 10000);
    assert.equal(await T.js(`return ${row}.querySelectorAll('[role="switch"]').length`), 0, 'an answered card has no switches');
    fs.appendFileSync(path.join(fx.g, 'card-used.jsonl'), `${JSON.stringify({ id: made.id, version: made.version, used_at: fx.at(0), step: 'commit', repo: repos[1], commit: 'x' })}\n`);
    await T.until('the row names the done step', `${row}.querySelector('.right').textContent.endsWith('done: Commit')`, 10000);
    await T.js(`${row}.querySelector('.ap-head').click()`);
    await T.sleep(300);
    await T.shot('w92-steps-done');
    await T.js(`${row}.querySelector('[data-card-step="commit"] [data-fold]').click(); ${row}.querySelector('[data-card-step="commit"] [role="option"]').click()`);
    await T.until('the diff of the commit that was made', `S.diff?.data?.after === 'send();\\n' && activeTab()?.commit === '${commit}'`, 15000);
    for (const repo of repos) fs.rmSync(repo, { recursive: true });
  });
};
