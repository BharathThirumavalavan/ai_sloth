const { ipcMain } = require('electron');

module.exports = (step, T) => {
  const { assert, fs, path, fx } = T;
  const type = (q) => T.js(`const i = document.querySelector('#search-panel .sr-q'); i.value = ${JSON.stringify(q)}; i.dispatchEvent(new Event('input', { bubbles: true })); return 1`);
  const said = `document.querySelector('#search-panel .sr-said').textContent`;
  const chip = `document.querySelector('#search-panel .sr-names')`;
  const dir = path.join(fx.repo, 'w113');

  step('W113 Filter files searches the names of files; a click opens one, and unticked it searches the text again', async () => {
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'kestrel-list.txt'), 'nothing here\n');
    fs.writeFileSync(path.join(dir, 'other.txt'), 'a kestrel in the text\n');
    await T.openTab('search');
    await type('kestrel');
    await T.until('the text found', `${said} === '1 result in 1 file' && document.querySelector('#search-panel .sr-name').textContent === 'other.txt'`);
    await T.click('#search-panel .sr-twist');
    await T.click('#search-panel [data-fold="filters"] summary');
    await T.js(`document.querySelector('#search-panel .sr-names').click(); return 1`);
    await T.until('the name found', `${said} === '1 file' && document.querySelector('#search-panel .sr-name').textContent === 'kestrel-list.txt'`);
    assert.deepEqual(await T.js(`return [${chip}.getAttribute('aria-pressed'), document.querySelector('#search-panel .sr-match').textContent, document.querySelectorAll('#search-panel .sr-hit').length,
      document.querySelector('#search-panel .sr-twist').hidden,document.querySelector('#search-panel .sr-rep-row').hidden, SR.replacing]`), ['true', 'kestrel', 0, true, true, false], 'ticked, the match lit, no lines under it, Replace closed and gone');
    assert.deepEqual(await T.js(`const side = document.querySelector('#side').getBoundingClientRect(); return ['.sr-more', '.sr-names'].map((s) => { const r = document.querySelector('#search-panel ' + s).getBoundingClientRect(); return r.width > 0 && r.left >= side.left && r.right <= side.right; })`),
      [true, true], 'the two chips whole in the side bar');
    await T.sleep(300);
    await T.shot('w113-names');
    await T.js('sideWidth(400); return 1');
    await T.sleep(300);
    assert.equal(await T.js(`return new Set(['.sr-more', '.sr-names'].map((s) => Math.round(document.querySelector('#search-panel ' + s).getBoundingClientRect().top))).size`), 1, 'in one row in a wider side bar');
    await T.shot('w113-names-wide');
    await T.js('sideWidth(300); return 1');
    await T.click('#search-panel .sr-file');
    await T.until('it opens', `D.code?.getModel()?.uri.path === '/w113/kestrel-list.txt'`, 10000);
    await T.js(`document.querySelector('#search-panel .sr-names').click(); return 1`);
    await T.until('the text again', `${said} === '1 result in 1 file' && !document.querySelector('#search-panel .sr-twist').hidden`);
    await T.click('#search-panel [data-fold="filters"] summary');
  });

  step('W113 the loader in the search bar shows while a search runs, and a search that ran out of time says so', async () => {
    await type('');
    await T.until('empty', `document.querySelector('#search-panel .sr-message').hidden`);
    const loaders = `SR.field.querySelectorAll('[role=progressbar]').length`;
    assert.deepEqual(await T.js(`SR.q = 'kestrel'; runSearch(); runSearch(); return [${loaders}, document.querySelector('#search-panel .sr-open').hidden]`), [1, true], 'two searches, one loader');
    await T.shot('w113-loader');
    await T.until('answered', `${said} === '1 result in 1 file'`);
    await T.until('the loader is gone', `${loaders} === 0`);
    await type('kestrel in');
    await T.until('typing shows it too', `${loaders} === 1`);
    await type('kestrel');
    await T.until('and it ends', `${loaders} === 0 &&${said} === '1 result in 1 file'`);
    await T.js(`SR.res = { ...SR.res, unfinished: true }; paintResults(); return 1`);
    assert.equal(await T.js(`return ${said}`), '1 result in 1 file, stopped after 10 seconds');
    await T.shot('w113-out-of-time');
    await T.js(`SR.res = { results: [], unfinished: true }; paintResults(); return 1`);
    assert.equal(await T.js(`return ${said}`), 'Nothing found, stopped after 10 seconds');
    await type('');
  });

  step('W113 results show as they are found: the first ones while the search goes on, then the rest below them', async () => {
    const real = ipcMain._invokeHandlers.get('bridge'), asked = [], chunk = (n, next) => ({ count: 1000, files: 10, truncated: false, unfinished: false, next,
      results: Array.from({ length: 10 }, (_, f) => ({ path: `part${n}/f${f}.js`, matches: Array.from({ length: 100 }, (_x, i) => ({ line: i + 1, text: 'a heron', start: 0, ranges: [[2, 7]] })) })) });
    let more;
    T.wc.ipc.handle('bridge', (e, cmd, args) => {
      if (cmd !== 'search') return real(e, cmd, args);
      asked.push([args.skip, args.limit]);
      return args.skip ? new Promise((done) => { more = () => done(chunk(2)); }) : chunk(1, 40);
    });
    try {
      await type('heron');
      await T.until('the first ones', `${said} === '1000 results in 10 files'`);
      assert.equal(await T.js(`return SR.field.querySelectorAll('[role=progressbar]').length`), 1, 'still searching');
      await T.js(`$('#search-panel').scrollTop = 900; return 1`);
      const row = () => T.js(`return Math.round(document.querySelector('#search-panel .sr-hit[data-path="part1/f0.js"][data-line="50"]').getBoundingClientRect().top)`), before = await row();
      await T.until('the second part is asked for', () => !!more);
      more();
      await T.until('all of them', `${said} === '2000 results in 20 files'`);
      assert.deepEqual(asked, [[0, 2000], [40, 1000]], 'it goes on where it stopped, with what is left of the limit');
      assert.ok(Math.abs(await row() - before) <= 1, 'the rows being read do not move');
      const ms = await T.js(`const t = performance.now(); paintResults(); void $('#search-panel').scrollHeight; return Math.round(performance.now() - t)`);
      console.log(`     2000 results are drawn in ${ms} ms`);
    } finally {
      T.wc.ipc.removeHandler('bridge');
    }
    await type('');
    await T.closeAllTabs();
    fs.rmSync(dir, { recursive: true });
  });
};
