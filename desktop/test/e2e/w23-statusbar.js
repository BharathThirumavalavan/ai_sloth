// W23: the lowest bar, in the user's order: HANDS-ON, the folder, the step, the branch, the Linear task, the board, the ports
// that are up; on the right the session and weekly limit, then the errors. Each item at most three words (the limits apart),
// hidden when there is nothing to show; the limits say "unknown" rather than a made-up number. The data comes from stand-ins for
// the engine's files: group.json's links, services.json, the coordinator's status line on its screen, comments.jsonl.
const net = require('node:net');
module.exports = (step, T) => {
  const { assert, fs, path, fx } = T;
  const GROUP = path.join(fx.g, 'group.json'), SERVICES = path.join(fx.g, 'services.json');
  const visible = (side) => T.js(`return [...document.querySelectorAll('#sb-${side} > *')].filter((x) => x.getClientRects().length).sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left).map((x) => x.id)`);
  const text = (id) => T.js(`const e = document.getElementById(${JSON.stringify(id)}); return e && e.getClientRects().length ? e.textContent.trim() : null`);
  const group = (change) => { const j = JSON.parse(fs.readFileSync(GROUP, 'utf8')); fs.writeFileSync(GROUP, JSON.stringify(change(j))); };
  const wait = async (what, f) => { for (let i = 0; i < 120; i++) { if (await f()) return; await T.sleep(100); } assert.fail(`timed out: ${what}`); };
  let server, base = 0;

  // other parts of this run leave their own comments and files with errors in the task: the bar counts those too, so the tests
  // clear the comments and count the editors' errors themselves
  const errorsNow = () => T.js(`return PROBLEMS.list.filter((p) => p.error).length`);
  const said = (n) => (n ? `${n} error${n === 1 ? '' : 's'}` : null);

  step('w23 the folder, the step, the branch and the Linear task show; the board, the ports, the errors are hidden with nothing behind them; the limits say unknown', async () => {
    fs.writeFileSync(path.join(fx.g, 'comments.jsonl'), '');
    await T.until('the folder and the branch show', `!!document.getElementById('sb-folder') && !!document.getElementById('sb-branch') && !!document.getElementById('sb-linear')`, 15000);
    assert.equal(await text('sb-folder'), path.basename(fx.repo), 'the task folder\'s name');
    assert.equal(await T.js(`return document.getElementById('sb-folder').title`), fx.repo, 'its full path on hover');
    assert.equal(await text('sb-branch'), 'master', 'the git branch');
    assert.equal(await text('sb-linear'), 'Linear PLA-9999', 'the issue key, as a link chip');
    assert.equal(await T.js(`return document.getElementById('sb-linear').classList.contains('sb-link')`), true);
    await wait('no comment errors left', async () => (await text('sb-problems')) === said(await errorsNow()));
    assert.deepEqual([await text('sb-board'), await text('sb-ports')], [null, null], 'nothing to show, nothing drawn');
    assert.equal(await text('usage'), 'Limits unknown', 'the limits are not known, so it says so');
    assert.ok((await text('step-chip')).length > 0, 'the step');
    const left = await visible('left');
    assert.deepEqual(left.slice(0, 6), ['mode-chip', 'sb-folder', 'step-chip', 'sb-branch', 'sb-linear', 'links-open'], 'in the user\'s order');
    assert.ok(left.slice(6).every((id) => id.startsWith('sb-agent-')), `then what each session is on: ${left.slice(6)}`);
    await T.shot('w23-statusbar-basic');
  });

  step('w23 the board and the ports that are up show; they go when the data goes', async () => {
    server = net.createServer().listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    const port = server.address().port;
    group((j) => ({ ...j, board: 'https://claude.ai/artifact/board-demo' }));
    fs.writeFileSync(SERVICES, JSON.stringify([{ role: 'builder', service: 'frontend', port, address: `http://localhost:${port}` }, { role: 'builder', service: 'api', port: 1, address: 'http://localhost:1' }]));
    await wait('the board chip', async () => (await text('sb-board')) === 'Board');
    await wait('the port that is up', async () => (await text('sb-ports')) === `:${port} up`);
    assert.deepEqual((await visible('left')).filter((id) => ['sb-linear', 'sb-board', 'sb-ports'].includes(id)), ['sb-linear', 'sb-board', 'sb-ports'], 'Linear, board, ports in that order');
    await T.js(`window.__opened = []; window.openLink = (u) => window.__opened.push(u); document.getElementById('sb-board').click(); document.getElementById('sb-linear').click();`);
    assert.deepEqual(await T.js(`return window.__opened`), ['https://claude.ai/artifact/board-demo', 'https://example.com/demo/issue/PLA-9999 (DEMO link, not a real issue)'], 'the two chips open their links (the fixture\'s Linear text carries a note)');
    await T.shot('w23-statusbar-full');
    await new Promise((r) => server.close(r));
    group((j) => { const { board, ...rest } = j; return rest; });
    await wait('the port is gone', async () => (await text('sb-ports')) === null);
    await wait('the board chip is gone', async () => (await text('sb-board')) === null);
  });

  step('w23 the limits read from the coordinator\'s own status line', async () => {
    T.screen('coordinator', '$ working\nsession 42% resets 08:30 │ weekly 18% resets Wed 15:30\n');
    await wait('the limits', async () => (await text('usage')) === 'Session 42% | Week 18%');
    T.screen('coordinator', '$ working\n');
    await wait('unknown again, never an old number', async () => (await text('usage')) === 'Limits unknown');
  });

  step('w23 a blocking review comment counts as an error at the right end; a click opens Problems', async () => {
    fs.appendFileSync(path.join(fx.g, 'comments.jsonl'), `${JSON.stringify({ id: 'k90', at: '2026-11-28T03:30:00Z', by: 'lint', file: 'app/names.js', line: 1, side: 'new', kind: 'review', rule: 'no-var',
      severity: 'minor', blocking: true, body: 'Use const.', status: 'open', assignee: null, replies: [] })}\n`);
    base = await errorsNow();
    await wait('one more error', async () => (await text('sb-problems')) === said(base + 1));
    assert.deepEqual((await visible('right')).filter((id) => ['usage', 'sb-problems', 'bell'].includes(id)), ['usage', 'sb-problems', 'bell'], 'the limits, then the errors, then the bell');
    assert.equal(await T.js(`return getComputedStyle(document.getElementById('sb-problems')).color`), 'rgb(224, 138, 122)', 'in the fail colour');
    await T.click('#sb-problems');
    await T.until('Problems is open', `Panel.shown() === 'problems'`, 5000);
    fs.appendFileSync(path.join(fx.g, 'comments.jsonl'), `${JSON.stringify({ id: 'k90', at: '2026-11-28T03:31:00Z', by: 'lint', file: 'app/names.js', line: 1, side: 'new', kind: 'review', severity: 'minor', blocking: true, body: 'Use const.', status: 'closed', assignee: null, replies: [] })}\n`);
    await wait('back to the editors\' own errors', async () => (await text('sb-problems')) === said(base));
  });

  step('w23 a click on the step opens the steps; on a narrow window the errors are kept and the right end of the left side is cut', async () => {
    await T.click('#step-chip');
    await T.until('the Steps part is shown', `S.layout.activity === 'steps' && S.layout.sideOpen`, 5000);
    fs.appendFileSync(path.join(fx.g, 'comments.jsonl'), `${JSON.stringify({ id: 'k91', at: '2026-11-28T03:32:00Z', by: 'lint', file: 'app/names.js', line: 2, side: 'new', kind: 'review', severity: 'minor', blocking: true, body: 'x', status: 'open', assignee: null, replies: [] })}\n`);
    await wait('the error is back', async () => (await text('sb-problems')) === said(base + 1));
    await T.size(640, 700);
    await T.sleep(300);
    assert.equal(await T.js(`const e = document.getElementById('sb-problems').getBoundingClientRect(), b = document.getElementById('statusbar').getBoundingClientRect(); return e.right <= b.right + 1 && e.left >= 0 && e.width > 0 && document.getElementById('statusbar').scrollWidth <= b.width + 1`), true, 'the errors stay inside the bar; nothing scrolls');
    await T.shot('w23-statusbar-narrow');
    await T.size(1600, 1000);
  });
};
