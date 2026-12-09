module.exports = (step, T) => {
  const { assert, fs, path, fx } = T;
  const GROUP = path.join(fx.g, 'group.json');
  const items = () => T.js(`return [...document.querySelectorAll('#statusbar [data-item]')].map((x) => x.id)`);
  const text = (id) => T.js(`const e = document.getElementById(${JSON.stringify(id)}); return e && e.getClientRects().length ? e.textContent.trim() : null`);
  const group = (change) => { const j = JSON.parse(fs.readFileSync(GROUP, 'utf8')); fs.writeFileSync(GROUP, JSON.stringify(change(j))); };
  const wait = async (what, f) => { for (let i = 0; i < 120; i++) { if (await f()) return; await T.sleep(100); } assert.fail(`timed out: ${what}`); };
  let base = 0;

  const errorsNow = () => T.js(`return PROBLEMS.list.filter((p) => p.error).length`);
  const said = (n) => (n ? `cancel${n} error${n === 1 ? '' : 's'}` : null);

  step('w23 the folder, the step and the branch show; the board and the limits are left out with nothing behind them', async () => {
    fs.writeFileSync(path.join(fx.g, 'comments.jsonl'), '');
    await T.until('the folder and the branch show', `!!document.getElementById('sb-folder') && !!document.getElementById('sb-branch')`, 15000);
    assert.equal(await text('sb-folder'), path.basename(fx.repo), 'the task folder\'s name');
    assert.equal(await text('sb-branch'), `fork_right${path.basename(fx.repo)}/master`, 'the repository and its branch, after the icon');
    // a real refresh landing later would replace the fake repositories; a newer one makes any older answer dropped
    await T.until('no Source Control or team refresh waiting', '!changedPending && !changedRunning && !S.busy.team');
    await T.js('return Scm.refreshCached()');
    await T.js(`SC.repos = ['a', 'b', 'c', 'd', 'e'].map((n) => ({ repo: '/r/' + n, name: n, branch: 'main', files: [], staged: [] })); Statusbar.paintBar(); return 1`);
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('#statusbar [id^="sb-branch"]')].map((e) => e.textContent)`), ['a', 'b', 'c', 'd', 'e'].map((n) => `fork_right${n}/main`), 'up to five repositories, each its own item');
    await T.js(`SC.repos[1].branch = 'pla-2394-agent-studio-macrolaundry-5-minute-agent-ran-172'; Statusbar.paintBar(); return 1`);
    assert.deepEqual(await T.js(`const s = document.querySelector('#sb-branch-1 .truncate'); return [s.scrollWidth > s.clientWidth, s.title]`), [true, 'b/pla-2394-agent-studio-macrolaundry-5-minute-agent-ran-172'], 'a long branch cut with "…", whole on hover');
    await T.click('#sb-branch-2');
    await T.until('a repository\'s item opens Source Control on it', `document.body.dataset.sec === 'scm' && prefs.scmRepo === '/r/c'`);
    assert.deepEqual(await T.js(`const c = (id) => getComputedStyle(document.getElementById(id)).color; return ['sb-branch', 'sb-branch-1', 'sb-branch-2'].map((id) => c(id) === c('sb-folder'))`),
      [true, true, true], 'the branches keep the status bar\'s text colour, whichever sidebar tab is open');
    await T.js(`SC.repos = [...SC.repos, { repo: '/r/f', name: 'f', branch: 'main', files: [], staged: [] }]; Statusbar.paintBar(); return 1`);
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('#statusbar [id^="sb-branch"]')].map((e) => e.id + ' ' + e.textContent)`), ['sb-branches fork_right6 branches'], 'more than five: one item, how many branches');
    await T.click('#sb-branches');
    await T.until('a menu of all six', `document.querySelectorAll('[role=menu] [role=menuitem]').length === 6`);
    await T.shot('w23-branches');
    await T.js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return Scm.refresh()`);
    await T.until('the real repository back', `!!document.getElementById('sb-branch') && !document.getElementById('sb-branches')`);
    await wait('no comment errors left', async () => (await text('sb-problems')) === said(await errorsNow()));
    assert.deepEqual([await text('sb-board'), await text('sb-limits')], [null, null],'nothing to show, nothing drawn: never a made-up number');
    assert.ok((await text('step-chip')).length > 0, 'the step');
    assert.deepEqual(await items(), ['sb-folder', 'step-chip', 'sb-branch', ...(await errorsNow() ? ['sb-problems'] : [])], 'in the user\'s order, the errors only while there are some');
    assert.equal(await T.js(`return document.getElementById('sb-folder').nextElementSibling.id`), 'step-chip', 'the step right after the folder, no "/" between them');
    await T.shot('w23-statusbar-basic');
  });

  step('w23 the board shows; it goes when the data goes', async () => {
    group((j) => ({ ...j, board: 'https://claude.ai/artifact/board-demo' }));
    await wait('the board chip', async () => (await text('sb-board')) === 'view_kanbanBoard');
    assert.equal((await items()).indexOf('sb-board'), (await items()).indexOf('sb-branch') + 1, 'the board right after the branch');
    await T.js(`window.__opened = []; window.openLink = (u) => window.__opened.push(u); document.getElementById('sb-board').click();`);
    assert.deepEqual(await T.js(`return window.__opened`), ['https://claude.ai/artifact/board-demo'], 'the board chip opens its link');
    await T.shot('w23-statusbar-full');
    group((j) => { const { board, ...rest } = j; return rest; });
    await wait('the board chip is gone', async () => (await text('sb-board')) === null);
  });

  step('w23 the limits read from the coordinator\'s own status line', async () => {
    const states = path.join(fx.hcDir, 'states.json'), st = JSON.parse(fs.readFileSync(states, 'utf8'));
    fs.writeFileSync(states, JSON.stringify({ ...st, coordinator: st.coordinator || 'working' }));
    T.screen('coordinator', '$ working\nsession 42% resets 08:30 │ weekly 18% resets Wed 15:30\n');
    await T.js('return refreshTeam()');
    await wait('the limits', async () => (await text('sb-limits')) === 'Session 42% | Week 18%');
    T.screen('coordinator', '$ working\n');
    await T.js('return refreshTeam()');
    await wait('unknown again, never an old number', async () => (await text('sb-limits')) === null);
  });

  step('w23 a blocking review comment counts as an error at the right end; a click opens Problems', async () => {
    fs.appendFileSync(path.join(fx.g, 'comments.jsonl'), `${JSON.stringify({ id: 'k90', at: '2026-11-28T03:30:00Z', by: 'lint', file: 'app/names.js', line: 1, side: 'new', kind: 'review', rule: 'no-var',
      severity: 'minor', blocking: true, body: 'Use const.', status: 'open', assignee: null, replies: [] })}\n`);
    base = await errorsNow();
    await wait('one more error', async () => (await text('sb-problems')) === said(base + 1));
    assert.equal((await items()).at(-1), 'sb-problems', 'the errors last');
    assert.equal(await T.js(`return document.getElementById('sb-problems').classList.contains('bg-fail-container')`), true, 'in the fail colours');
    await T.click('#sb-problems');
    await T.until('Problems is open', `Panel.shown() === 'problems'`, 5000);
    fs.appendFileSync(path.join(fx.g, 'comments.jsonl'), `${JSON.stringify({ id: 'k90', at: '2026-11-28T03:31:00Z', by: 'lint', file: 'app/names.js', line: 1, side: 'new', kind: 'review', severity: 'minor', blocking: true, body: 'Use const.', status: 'closed', assignee: null, replies: [] })}\n`);
    await wait('back to the editors\' own errors', async () => (await text('sb-problems')) === said(base));
  });

  step('w23 a click on the step opens the steps; on a narrow window the errors are kept and the right end of the left side is cut', async () => {
    await T.openTab('code');
    await T.click('#step-chip');
    await T.until('the Chat part, which has the steps, is shown', `S.layout.activity === 'chat' && S.layout.sideOpen && document.querySelector('#grp-steps').getClientRects().length > 0`, 5000);
    fs.appendFileSync(path.join(fx.g, 'comments.jsonl'), `${JSON.stringify({ id: 'k91', at: '2026-11-28T03:32:00Z', by: 'lint', file: 'app/names.js', line: 2, side: 'new', kind: 'review', severity: 'minor', blocking: true, body: 'x', status: 'open', assignee: null, replies: [] })}\n`);
    await wait('the error is back', async () => (await text('sb-problems')) === said(base + 1));
    await T.size(640, 700);
    await T.sleep(300);
    assert.equal(await T.js(`const e = document.getElementById('sb-problems').getBoundingClientRect(), b = document.getElementById('statusbar').getBoundingClientRect(); return e.right <= b.right + 1 && e.left >= 0 && e.width > 0 && document.getElementById('statusbar').scrollWidth <= b.width + 1`), true, 'the errors stay inside the bar; nothing scrolls');
    await T.shot('w23-statusbar-narrow');
    await T.size(1600, 1000);
  });
};
