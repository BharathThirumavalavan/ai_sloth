module.exports = (step, T) => {
  const { assert, fs, path, fx } = T;
  const type = (q) => T.js(`const i = document.querySelector('#search-panel .sr-q'); i.value = ${JSON.stringify(q)}; i.dispatchEvent(new Event('input', { bubbles: true })); return 1`);
  const said = `document.querySelector('#search-panel .sr-said').textContent`;
  const box = `document.querySelector('#search-panel .sr-names [role=checkbox]')`;
  const dir = path.join(fx.repo, 'w113');

  step('W113 Filter files searches the names of files; a click opens one, and unticked it searches the text again', async () => {
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'kestrel-list.txt'), 'nothing here\n');
    fs.writeFileSync(path.join(dir, 'other.txt'), 'a kestrel in the text\n');
    await T.openTab('search');
    await type('kestrel');
    await T.until('the text found', `${said} === '1 result in 1 file' && document.querySelector('#search-panel .sr-name').textContent === 'other.txt'`);
    await T.click('#search-panel .sr-twist');
    await T.js(`document.querySelector('#search-panel .sr-names').click(); return 1`);
    await T.until('the name found', `${said} === '1 file' && document.querySelector('#search-panel .sr-name').textContent === 'kestrel-list.txt'`);
    assert.deepEqual(await T.js(`return [${box}.getAttribute('aria-checked'), document.querySelector('#search-panel .sr-match').textContent, document.querySelectorAll('#search-panel .sr-hit').length,
      document.querySelector('#search-panel .sr-twist').disabled, document.querySelector('#search-panel .sr-rep-row').hidden, SR.replacing]`), ['true', 'kestrel', 0, true, true, false], 'ticked, the match lit, no lines under it, Replace closed and off');
    assert.deepEqual(await T.js(`const side = document.querySelector('#side').getBoundingClientRect(); return ['.sr-twist', '.sr-more', '.sr-names'].map((s) => { const r = document.querySelector('#search-panel ' + s).getBoundingClientRect(); return r.width > 0 && r.left >= side.left && r.right <= side.right; })`),
      [true, true, true], 'the three controls whole in the side bar');
    await T.shot('w113-names');
    await T.click('#search-panel .sr-file');
    await T.until('it opens', `D.code?.getModel()?.uri.path === '/w113/kestrel-list.txt'`, 10000);
    await T.js(`document.querySelector('#search-panel .sr-names').click(); return 1`);
    await T.until('the text again', `${said} === '1 result in 1 file' && !document.querySelector('#search-panel .sr-twist').disabled`);
  });

  step('W113 "Searching…" shows while the first search runs, and a search that ran out of time says so', async () => {
    await type('');
    await T.until('empty', `document.querySelector('#search-panel .sr-message').hidden`);
    const [words, hidden] = await T.js(`SR.q = 'kestrel'; runSearch(); const m = document.querySelector('#search-panel .sr-message'); return [${said}, m.hidden]`);
    assert.deepEqual([words, hidden], ['Searching…', false]);
    await T.until('answered', `${said} === '1 result in 1 file'`);
    await T.js(`SR.res = { ...SR.res, unfinished: true }; paintResults(); return 1`);
    assert.equal(await T.js(`return ${said}`), '1 result in 1 file, stopped after 10 seconds');
    await T.shot('w113-out-of-time');
    await T.js(`SR.res = { results: [], unfinished: true }; paintResults(); return 1`);
    assert.equal(await T.js(`return ${said}`), 'Nothing found, stopped after 10 seconds');
    await type('');
    await T.closeAllTabs();
    fs.rmSync(dir, { recursive: true });
  });
};
