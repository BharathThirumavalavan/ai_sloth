const { execFileSync } = require('child_process');

module.exports = (step, T) => {
  const { assert, fs, path, fx } = T;
  const git = (...a) => execFileSync('git', ['-C', fx.repo, '-c', 'user.name=test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8' });
  const FILE = 'sync/open.txt', DEEP = 'sync/deep/inner/t.txt';
  const model = `D.open.get('file:${FILE}')?.model`;

  step('W52 an open file follows the disk: with no edits it reloads at once and undo brings the old text back; with edits it says the file changed and offers Reload or Keep mine', async () => {
    fs.mkdirSync(path.join(fx.repo, 'sync/deep/inner'), { recursive: true });
    fs.writeFileSync(path.join(fx.repo, FILE), 'first\n');
    fs.writeFileSync(path.join(fx.repo, DEEP), 'one\n');
    git('add', 'sync'); git('commit', '-qm', 'sync files');
    await T.openTab('code');
    await T.js(`openFile('${FILE}'); return 1`);
    await T.until('open', `${model}?.getValue() === 'first\\n'`, 10000);
    fs.writeFileSync(path.join(fx.repo, FILE), 'second\n');
    await T.until('reloaded from disk, not marked unsaved', `${model}.getValue() === 'second\\n' && !isDirty('file:${FILE}')`, 3000);
    await T.js(`${model}.undo(); return 1`);
    assert.equal(await T.js(`return ${model}.getValue()`), 'first\n', 'undo goes back across the reload');
    await T.js(`${model}.redo(); ${model}.setValue('mine\\n'); return 1`);
    fs.writeFileSync(path.join(fx.repo, FILE), 'third\n');
    await T.until('edits kept, the foot says so with Reload and Keep mine', `${model}.getValue() === 'mine\\n' && [...document.querySelectorAll('.fv-foot:not([hidden])')].some((f) => /changed on disk/.test(f.textContent) && /Reload/.test(f.textContent))`, 3000);
    await T.shot('w52-changed-on-disk');
    await T.js(`[...document.querySelectorAll('.fv-foot:not([hidden]) button')].find((b) => b.textContent === 'Reload').click(); return 1`);
    await T.until('Reload shows the disk', `${model}.getValue() === 'third\\n' && !isDirty('file:${FILE}')`, 3000);
  });

  step('W52 Source Control sees an edit in a folder never opened in Files, within two seconds, with the window not focused', async () => {
    await T.openTab('scm');
    await T.js(`window.__focus = document.hasFocus; document.hasFocus = () => false; return 1`);
    const t0 = Date.now();
    fs.writeFileSync(path.join(fx.repo, DEEP), 'two\n');
    await T.until('listed in Changes', `!!document.querySelector('#grp-changes .scm-file[data-path="${DEEP}"]')`, 4000);
    const took = Date.now() - t0;
    await T.js(`document.hasFocus = window.__focus; return 1`);
    assert.ok(took < 2000, `took ${took} ms`);
  });

  step('W52 an open diff follows the disk and git: an outside edit shows in it, git add moves the left side to the staged text', async () => {
    await T.js(`showDiff({ repo: SC.repos[0].repo, path: '${DEEP}', letter: 'M', stage: 'changes' }); return 1`);
    const after = `D.open.get(S.diff?.key)?.models?.modified.getValue()`;
    await T.until('the diff shows two', `${after} === 'two\\n'`, 10000);
    fs.writeFileSync(path.join(fx.repo, DEEP), 'three\n');
    await T.until('the diff shows three', `${after} === 'three\\n'`, 4000);
    git('add', DEEP);
    await T.until('staged: the working tree side equals the index', `D.open.get(S.diff?.key)?.models?.original.getValue() === 'three\\n'`, 4000);
    git('reset', '-q', 'HEAD', '--', DEEP);
    fs.rmSync(path.join(fx.repo, 'sync'), { recursive: true, force: true });
    git('commit', '-qam', 'drop sync');
  });
};
