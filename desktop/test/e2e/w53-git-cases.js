const { execFileSync } = require('child_process');

module.exports = (step, T) => {
  const { assert, fs, path, fx } = T;
  const git = (...a) => execFileSync('git', ['-C', fx.repo, '-c', 'user.name=test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8' }).trim();
  const DIALOG = (hook) => `document.querySelector('[data-scm-dialog="${hook}"]')`;
  const repo = 'SC.repos[0]';

  step('W53 a merge that stops on a conflict: the file is listed, staging it with its markers asks first, Abort Merge ends the merge', async () => {
    const was = git('branch', '--show-current'), file = path.join(fx.repo, 'w53.txt');
    fs.writeFileSync(file, 'base\n'); git('add', 'w53.txt'); git('commit', '-qm', 'w53 base');
    git('checkout', '-qb', 'w53-other'); fs.writeFileSync(file, 'theirs\n'); git('commit', '-qam', 'w53 theirs');
    git('checkout', '-q', was); fs.writeFileSync(file, 'ours\n'); git('commit', '-qam', 'w53 ours');
    assert.throws(() => git('merge', 'w53-other'), 'the merge stops on the conflict');
    await T.openTab('scm');
    await T.until('the conflict is listed', `${repo}?.state === 'merge' && !!document.querySelector('.scm-file[data-path="w53.txt"]')`, 10000);
    await T.js(`stageFiles(${repo}, ${repo}.files.filter((f) => f.path === 'w53.txt')); return 1`);
    await T.until('asked first', `${DIALOG('stage-markers')}?.textContent.includes('Conflict markers left')`, 5000);
    await T.shot('w53-stage-markers');
    await T.js(`[...${DIALOG('stage-markers')}.querySelectorAll('button')].find((b) => b.textContent === 'Cancel').click(); return 1`);
    assert.ok(git('status', '--porcelain').includes('UU w53.txt'), 'Cancel stages nothing');
    assert.equal(await T.js(`return GIT.mergeAbort[2](${repo})`), false, 'Abort Merge is offered during a merge');
    await T.js(`GIT.mergeAbort[1](${repo}); return 1`);
    await T.until('the merge is over', () => !git('status', '--porcelain').includes('w53.txt') && !fs.existsSync(path.join(fx.repo, '.git', 'MERGE_HEAD')), 10000);
    git('reset', '-q', '--hard', 'HEAD~1'); git('branch', '-qD', 'w53-other');
  });

  step('W53 a staged rename: its diff compares the old name in the last commit with the new name', async () => {
    fs.writeFileSync(path.join(fx.repo, 'w53-old.txt'), 'one\ntwo\n'); git('add', 'w53-old.txt'); git('commit', '-qm', 'w53 old');
    git('mv', 'w53-old.txt', 'w53-new.txt'); fs.appendFileSync(path.join(fx.repo, 'w53-new.txt'), 'three\n'); git('add', 'w53-new.txt');
    await T.until('listed as a rename', `!!document.querySelector('.scm-file[data-path="w53-new.txt"][data-from="w53-old.txt"]')`, 10000);
    await T.js(`document.querySelector('.scm-file[data-path="w53-new.txt"]').click(); return 1`);
    await T.until('the left side is the old file', `D.open.get(S.diff?.key)?.models?.original.getValue() === 'one\\ntwo\\n' && D.open.get(S.diff?.key)?.models?.modified.getValue() === 'one\\ntwo\\nthree\\n'`, 10000);
    git('reset', '-q', '--hard', 'HEAD~1');
  });
};
