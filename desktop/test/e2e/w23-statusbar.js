module.exports = (step, T) => {
  const { assert, fs, path, fx } = T;
  const items = () => T.js(`return [...document.querySelectorAll('#statusbar [data-item]')].map((x) => x.id)`);
  const text = (id) => T.js(`const e = document.getElementById(${JSON.stringify(id)}); return e && e.getClientRects().length ? e.textContent.trim() : null`);
  const wait = async (what, f) => { for (let i = 0; i < 120; i++) { if (await f()) return; await T.sleep(100); } assert.fail(`timed out: ${what}`); };
  const errorsNow = () => T.js(`return PROBLEMS.list.filter((p) => p.error).length`);
  const said = (n) => (n ? `cancel${n} error${n === 1 ? '' : 's'}` : null);

  step('w23 the folder and the branch show; the pull requests and the limits are left out with nothing behind them', async () => {
    fs.writeFileSync(path.join(fx.g, 'comments.jsonl'), '');
    await T.until('the folder and the branch show', `!!document.getElementById('sb-folder') && !!document.getElementById('sb-branch')`, 15000);
    assert.equal(await text('sb-folder'), `folder_open${await T.js(`return Files.shortPath(S.st.cwd, S.info.home)`)}`, 'the task folder with the folders above it, after the icon');
    assert.ok((await text('sb-folder')).endsWith(`/${path.basename(fx.repo)}`), 'its own name comes last');
    assert.equal(await text('sb-branch'), `fork_right${path.basename(fx.repo)}/master`, 'the repository and its branch, after the icon');
    // a real refresh landing later would replace the fake repositories; a newer one makes any older answer dropped
    await T.until('no Source Control or team refresh waiting', '!Scm.waiting() && !S.busy.team');
    await T.js('return Scm.refreshCached()');
    await T.js(`SC.repos = [{ repo: '/r/a', name: 'a', branch: 'pla-2394-agent-studio-macrolaundry-5-minute-agent-ran-172', files: [], staged: [] }]; Statusbar.paintBar(); return 1`);
    assert.deepEqual(await T.js(`const s = document.querySelector('#sb-branch .truncate'); return [s.scrollWidth > s.clientWidth, s.title]`), [true, 'a/pla-2394-agent-studio-macrolaundry-5-minute-agent-ran-172'], 'a long branch cut with "…", whole on hover');
    await T.click('#sb-branch');
    await T.until('one repository: its item opens Source Control on it', `document.body.dataset.sec === 'scm' && prefs.scmRepo === '/r/a'`);
    await T.js(`SC.repos = ['a', 'b'].map((n) => ({ repo: '/r/' + n, name: n, branch: 'main', files: [], staged: [] })); Statusbar.paintBar(); return 1`);
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('#statusbar [id^="sb-branch"]')].map((e) => e.id + ' ' + e.textContent)`), ['sb-branches fork_right2 branches'], 'several repositories: one item, how many branches');
    await T.click('#sb-branches');
    await T.until('a menu of both', `[...document.querySelectorAll('[role=menu] [role=menuitem]')].map((m) => m.textContent).join() === 'fork_righta/main,fork_rightb/main'`);
    await T.shot('w23-branches');
    await T.js(`document.querySelectorAll('[role=menu] [role=menuitem]')[1].click(); return 1`);
    await T.until('a row opens Source Control on its repository', `document.body.dataset.sec === 'scm' && prefs.scmRepo === '/r/b'`);
    await T.js('return Scm.refresh()');
    await T.until('the real repository back', `!!document.getElementById('sb-branch') && !document.getElementById('sb-branches')`);
    await wait('no blocking comments left', async () => (await text('sb-blocking')) === null);
    assert.deepEqual([await text('sb-pulls'), await text('sb-limits')], [null, null],'nothing to show, nothing drawn: never a made-up number');
    assert.deepEqual(await items(), ['sb-folder', 'sb-branch', ...(await errorsNow() ? ['sb-problems'] : []), 'sb-terminal'], 'in the user\'s order, no step item, the errors only while there are some');
    await T.shot('w23-statusbar-basic');
  });

  step('w23 pull requests sit right after the branch: the one Publish opened, then also the ones GitHub\'s API finds by the branch; one opens, several list in a menu', async () => {
    const published = path.join(fx.g, 'published.json'), found = process.env.FAKE_GITHUB_PULLS, log = process.env.FAKE_GITHUB_LOG;
    const git = (...a) => require('node:child_process').execFileSync('git', ['-C', fx.repo, ...a]);
    const P9 = 'https://github.com/acme/app/pull/9', P12 = 'https://github.com/acme/app/pull/12';
    const ROWS = `[...document.querySelectorAll('[role=menu][aria-label="Pull requests"] [role=menuitem]')]`;
    const clickOpens = (el) => T.js(`window.__opened = []; window.__openLink = openLink; window.openLink = (u) => window.__opened.push(u); ${el}.click(); window.openLink = window.__openLink; return window.__opened`);
    if (await T.js(`return !!document.querySelector('[role=menu]')`)) T.key('Escape');
    await T.until('no menu left open', `!document.querySelector('[role=menu]')`);
    try {
      fs.rmSync(log, { force: true });
      git('remote', 'add', 'origin', 'https://github.com/acme/app.git');
      fs.writeFileSync(published, JSON.stringify({ at: '2026-12-16T09:00:00Z', pull_requests: [P9] }));
      await T.js('return Statusbar.readPulls()');
      await wait('no saved GitHub token: only the published one, no error', async () => (await text('sb-pulls')) === 'merge#9');
      assert.ok(!fs.existsSync(log), 'GitHub is not asked without a saved token');
      assert.equal((await items()).indexOf('sb-pulls'), (await items()).indexOf('sb-branch') + 1, 'right after the branch');
      assert.deepEqual(await clickOpens(`document.querySelector('#sb-pulls')`), [P9], 'one pull request: a click opens it');
      await T.shot('w23-pulls-one');
      assert.deepEqual(await T.js(`return window.sloth.saveSecret('GITHUB_TOKEN', 'tok-w23-NOT-A-REAL-ONE', false)`), { ok: true }, 'a GitHub token saved');
      fs.writeFileSync(found, JSON.stringify([{ title: 'Export button', state: 'closed', merged_at: '2026-12-16T09:00:00Z', html_url: P9 }, { title: 'Export follow-up', state: 'open', merged_at: null, html_url: P12 }]));
      await T.js(`Panes.reload('changes'); return 1`);
      await wait('the Source Control refresh asks GitHub again: two', async () => (await text('sb-pulls')) === 'merge2 pull requests');
      assert.ok(fs.readFileSync(log, 'utf8').includes('GET https://api.github.com/repos/acme/app/pulls?head=acme%3Amaster&state=all'), 'GitHub asked by the task branch');
      assert.deepEqual(JSON.parse(fs.readFileSync(path.join(fx.g, 'pull-requests-found.json'), 'utf8')).pull_requests.map((p) => p.number), [9, 12], 'the found ones kept in the task folder for the Tasks board card');
      await T.click('#sb-pulls');
      await T.until('a menu of both', `${ROWS}.length === 2`);
      assert.deepEqual(await T.js(`return ${ROWS}.map((m) => { const r = m.getBoundingClientRect(); return [m.textContent.replace('merge', ''), r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && m.scrollWidth <= m.clientWidth]; })`),
        [['#9 Export button · Merged', true], ['#12 Export follow-up · Open', true]], 'number, title and state, each whole on screen');
      await T.shot('w23-pulls-menu');
      assert.deepEqual(await clickOpens(`${ROWS}.at(-1)`), [P12], 'a row opens its pull request');
      await T.shot('w23-pulls-several');
    } finally {
      fs.rmSync(published, { force: true });
      fs.rmSync(found, { force: true });
      fs.rmSync(path.join(fx.g, 'pull-requests-found.json'), { force: true });
      await T.js(`return window.sloth.removeSecret('GITHUB_TOKEN', false)`);
      if (String(git('remote')).split('\n').includes('origin')) git('remote', 'remove', 'origin');
      await T.js('return Statusbar.readPulls()');
    }
    await wait('none left: no item', async () => (await text('sb-pulls')) === null);
  });

  step('w23 the limits read from a running session\'s own status line', async () => {
    const states = path.join(fx.hcDir, 'states.json'), st = JSON.parse(fs.readFileSync(states, 'utf8'));
    fs.writeFileSync(states, JSON.stringify({ ...st, [T.SESSION]: st[T.SESSION] || 'working' }));
    const was = fs.readFileSync(path.join(fx.hcDir, `${fx.issue}-${T.SESSION}.screen`), 'utf8');
    T.screen(T.SESSION, '$ working\nsession 42% resets 08:30 │ weekly 18% resets Wed 15:30\n');
    await T.js('return refreshTeam()');
    await wait('the limits', async () => (await text('sb-limits')) === 'Session 42% | Week 18%');
    T.screen(T.SESSION, was);
    await T.js('return refreshTeam()');
    await wait('unknown again, never an old number', async () => (await text('sb-limits')) === null);
  });

  step('w23 a blocking review comment has its own count, apart from the errors; a click opens the review comments', async () => {
    fs.appendFileSync(path.join(fx.g, 'comments.jsonl'), `${JSON.stringify({ id: 'k90', at: '2026-11-28T03:30:00Z', by: 'lint', file: 'app/names.js', line: 1, side: 'new', kind: 'review', rule: 'no-var',
      severity: 'minor', blocking: true, body: 'Use const.', status: 'open', assignee: null, replies: [] })}\n`);
    await wait('its count', async () => (await text('sb-blocking')) === 'rate_review1 blocking comment');
    assert.equal(await text('sb-problems'), said(await errorsNow()), 'the errors are only the editors\' own');
    assert.deepEqual((await items()).slice(-2), ['sb-blocking', 'sb-terminal'], 'before the Terminal icon');
    assert.equal(await T.js(`return document.getElementById('sb-terminal').nextElementSibling.id`), 'sb-messages', 'the Terminal icon sits beside the bell');
    assert.equal(await T.js(`return document.getElementById('sb-blocking').classList.contains('bg-fail-container')`), true, 'in the fail colours');
    await T.shot('w23-blocking');
    await T.click('#sb-blocking');
    await T.until('Review comments is open', `Tabs.active()?.kind === 'comments'`, 5000);
    fs.appendFileSync(path.join(fx.g, 'comments.jsonl'), `${JSON.stringify({ id: 'k90', at: '2026-11-28T03:31:00Z', by: 'lint', file: 'app/names.js', line: 1, side: 'new', kind: 'review', severity: 'minor', blocking: true, body: 'Use const.', status: 'closed', assignee: null, replies: [] })}\n`);
    await wait('gone once it is closed', async () => (await text('sb-blocking')) === null);
  });

  step('w23 on a narrow window the blocking comments, the Terminal icon and the bell are kept and the right end of the left side is cut', async () => {
    fs.appendFileSync(path.join(fx.g, 'comments.jsonl'), `${JSON.stringify({ id: 'k91', at: '2026-11-28T03:32:00Z', by: 'lint', file: 'app/names.js', line: 2, side: 'new', kind: 'review', severity: 'minor', blocking: true, body: 'x', status: 'open', assignee: null, replies: [] })}\n`);
    await wait('the count is back', async () => (await text('sb-blocking')) !== null);
    await T.js(`SC.repos = ['a', 'b', 'c', 'd', 'e'].map((n) => ({ repo: '/r/' + n, name: 'a-long-repository-' + n, branch: 'pla-2756', files: [], staged: [] })); Statusbar.paintBar(); return 1`);
    await T.size(640, 700);
    await T.sleep(300);
    assert.deepEqual(await T.js(`const bar = document.getElementById('statusbar'), b = bar.getBoundingClientRect(); return [...['sb-blocking', 'sb-terminal', 'sb-messages'].map((id) => { const e = document.getElementById(id).getBoundingClientRect(); return e.right <= b.right + 1 && e.left >= 0 && e.width > 0; }), bar.scrollWidth <= b.width + 1]`), [true, true, true, true], 'they stay inside the bar; nothing scrolls');
    await T.shot('w23-statusbar-narrow');
    await T.size(1600, 1000);
  });
};
