module.exports = (step, T) => {
  const { assert, fs, path, fx } = T;
  const FOLD = '.group[data-group="files"] .fold', NEW = '#grp-files [data-path="while-folded.txt"]';

  step('W92 With the window visible but not in use, a new file shows in the Explorer within two seconds', async () => {
    await T.openTab('code');
    await T.until('the Explorer lists the folder', `!!document.querySelector('#grp-files .tree-row')`, 15000);
    T.win.blur();
    fs.writeFileSync(path.join(fx.repo, 'while-away.txt'), 'new\n');
    await T.until('the file shows', `!!document.querySelector('#grp-files [data-path="while-away.txt"]')`, 2000);
    fs.rmSync(path.join(fx.repo, 'while-away.txt'));
  });

  step('W92 A folded Explorer, or one whose side bar is closed, keeps up: what it lists is right the moment it opens', async () => {
    await T.js(`document.querySelector('${FOLD}').click()`);
    fs.writeFileSync(path.join(fx.repo, 'while-folded.txt'), 'new\n');
    await T.until('the new file is listed while folded', `!!document.querySelector('${NEW}')`, 5000);
    await T.js(`document.querySelector('${FOLD}').click()`);
    await T.js(`setLayout({ ...S.layout, sideOpen: false })`);
    fs.rmSync(path.join(fx.repo, 'while-folded.txt'));
    await T.until('the deleted file is gone while the side bar is closed', `!document.querySelector('${NEW}')`, 5000);
    await T.js(`setLayout({ ...S.layout, sideOpen: true })`);
  });

  step('W92 Files picked with Ctrl+click stay picked when the Explorer redraws', async () => {
    const FILES = ['pick-1.txt', 'pick-2.txt'], row = (f) => `document.querySelector('#grp-files [data-path="${f}"]')`, picked = () => T.js('return S.filesTree.picked()');
    for (const f of FILES) fs.writeFileSync(path.join(fx.repo, f), 'pick\n');
    await T.until('both files listed', FILES.map(row).map((r) => `!!${r}`).join(' && '), 5000);
    for (const f of FILES) await T.js(`${row(f)}.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }))`);
    const before = await picked();
    assert.deepEqual(before, FILES);
    await T.js('return S.filesTree.refresh().then(() => 1)');
    assert.deepEqual(await picked(), before, 'after a full redraw');
    fs.writeFileSync(path.join(fx.repo, 'beside-picked.txt'), 'new\n');
    await T.until('the new file shows', `!!document.querySelector('#grp-files [data-path="beside-picked.txt"]')`, 5000);
    assert.deepEqual(await picked(), before, 'after one folder is listed again');
    for (const f of [...FILES, 'beside-picked.txt']) fs.rmSync(path.join(fx.repo, f));
  });
};
