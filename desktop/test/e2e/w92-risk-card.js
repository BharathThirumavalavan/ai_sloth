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
    const made = JSON.parse(require('child_process').execFileSync('python3', [cardsPy, 'new', fx.g, file, '--by', T.SESSION], { encoding: 'utf8' }));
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
};
