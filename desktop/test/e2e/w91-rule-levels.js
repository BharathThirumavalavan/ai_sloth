const columnsReadable = async (T) => {
  const { assert } = T;
  assert.deepEqual(await T.js(`const row = document.querySelector('.view-rules [data-rule="C1"]'), words = row.children[1], head = row.previousElementSibling;
    return [words.clientWidth >= 256, words.scrollWidth <= words.clientWidth, [...row.children].every((c, i) => Math.abs(c.getBoundingClientRect().left - head.children[i].getBoundingClientRect().left) < 1)]`),
  [true, true, true], 'what the rule says has room to be read, each column under its heading');
  assert.deepEqual(await T.js(`const link = document.querySelector('.view-rules [data-rule="C1"]').children[2].querySelector('button'), cell = link.parentElement.getBoundingClientRect(); return [getComputedStyle(link).textOverflow, link.getBoundingClientRect().right <= cell.right + 1, link.dataset.tip]`),
    ['ellipsis', true, 'Code guidelines'], 'a guideline name too long for its column ends in an ellipsis, whole in its tooltip');
};

module.exports = (step, T) => {
  const { fx, assert, fs, path } = T;
  const NP = path.join(fx.root, 'notepads');
  const CODE = path.join(NP, 'Code guidelines.md'), LINT = path.join(NP, 'Lint rules.json');
  const CHIP = (id) => `.view-rules [data-level="${id}"]`;
  const onScreen = (sel) => `(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; })()`;
  const pick = async (id, word) => {
    await T.until('the last menu is gone', `!document.querySelector('[role=menu]')`);
    await T.click(CHIP(id));
    await T.click(`[role=menu] [data-value="${word}"]`);
    await T.until(`${id} shows ${word}`, `document.querySelector('${CHIP(id)}')?.textContent.includes(${JSON.stringify(word === 'block' ? 'Blocks' : 'Warns')})`, 8000);
  };

  step('W91 each rule on the Rules page shows Warns until the user picks Blocks, and the pick is saved in its own file', async () => {
    fs.mkdirSync(NP, { recursive: true });
    fs.writeFileSync(CODE, '# Code guidelines\n\n- C1 A comment is one line at most. `check: comment-lines 1`\n');
    fs.writeFileSync(LINT, JSON.stringify({ version: 1, rules: [{ id: 'L1', words: 'No console output', scope: 'global', approved: 'w91', enforce: { javascript: { linter: 'eslint', rule: 'no-console' } } }] }));
    await T.openTab('rules');
    await T.js('openRules(); refreshGlobals()');
    await T.until('both rules have a level control', `!!document.querySelector('${CHIP('C1')}') && !!document.querySelector('${CHIP('L1')}')`, 8000);
    assert.deepEqual(await T.js(`return ['C1', 'L1'].map((id) => document.querySelector('.view-rules [data-level="' + id + '"] span.px-1').textContent)`), ['Warns', 'Warns'], 'every rule Warns by default');
    await pick('C1', 'block');
    assert.ok(fs.readFileSync(CODE, 'utf8').includes('`check: block comment-lines 1`'), 'Blocks is the word block in the notepad line');
    await pick('L1', 'block');
    assert.equal(JSON.parse(fs.readFileSync(LINT, 'utf8')).rules[0].level, 'block', 'Blocks is "level": "block" in Lint rules.json');
    assert.deepEqual(await T.js(`return [${onScreen(CHIP('C1'))}, ${onScreen(CHIP('L1'))}]`), [true, true], 'both controls sit on screen, not cut off');
    await columnsReadable(T);
    await T.shot('w91-rule-levels');
    await pick('C1', 'warn');
    assert.ok(fs.readFileSync(CODE, 'utf8').includes('`check: comment-lines 1`'), 'back to Warns, the word block is gone');
  });

  step('W91 a grouped waiver card names its rule and reason, lists three breaks with the rest folded, and approves', async () => {
    fs.writeFileSync(path.join(fx.g, 'group.json'), JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(fx.g, 'group.json'))), front: 'ai_sloth' }));
    await T.until('the task reads as an ai_sloth one', 'S.st?.sloth === true', 8000);
    await T.openSession();
    const findings = [1, 2, 3, 4, 5].map((n) => ({ path: `app/part${n}.js`, text: `// licence line one\n// licence line ${n}` }));
    const spec = { type: 'approval', kind: 'waiver', title: 'Let five licence headers through C1', why: 'Each file must open with the two-line licence', scope: 'main issue',
      what_will_happen: ['The five headers are written as they are'], what_else_changes: [], after_approve_you_will_be_asked: [],
      exact: { rule: 'C1', repo: fx.repo, reason: 'no way around it', findings, why: 'The licence text is fixed by the client' } };
    const file = path.join(fx.root, 'w91-spec.json'), cardsPy = path.join(process.env.CLAUDE_GROUP_SKILL || path.join(__dirname, '../../../skill'), 'scripts/cards.py');
    fs.writeFileSync(file, JSON.stringify(spec));
    const made = JSON.parse(fx.python([cardsPy, 'new', fx.g, file, '--by', T.SESSION]));
    fs.appendFileSync(path.join(fx.g, 'inbox.jsonl'), `${JSON.stringify({ at: fx.at(0), from: T.SESSION, kind: 'card', card: made.id, version: made.version })}\n`);
    await T.until('the grouped waiver card is pinned', `document.querySelector('#card .title')?.textContent === ${JSON.stringify(spec.title)} && !document.querySelector('#card').hidden`, 10000);
    assert.deepEqual(await T.js(`return [[...document.querySelectorAll('#card .kv')].map((k) => [k.firstChild.textContent, k.lastChild.textContent]).slice(1),
      document.querySelectorAll('#card [data-waived] tbody tr').length, document.querySelector('#card [data-waived] th').textContent]`),
    [[['Reason', 'Real, no way around it'], ['Repository', fx.repo], ['Why', spec.exact.why]], 3, '5 breaks'], 'reason, repository, three of five breaks and why');
    await T.js(`document.querySelector('#card [aria-expanded="false"]')?.click()`);
    await T.until('the card is open', `!!document.querySelector('#card [data-waived]')?.offsetParent`);
    await T.js(`document.querySelector('#card [data-waived]').scrollIntoView({ block: 'center' })`);
    await T.shot('w91-grouped-waiver');
    await T.js(`[...document.querySelectorAll('#card button')].find((b) => b.textContent === 'and 2 more').click()`);
    await T.until('every break shows', `document.querySelectorAll('#card [data-waived] tbody tr').length === 5`);
    assert.equal(await T.js(`return ${onScreen('#card [data-step="approve"]')}`), true, 'Approve sits on screen');
    await T.sleep(800);
    await T.click('#card [data-step="approve"]');
    for (let i = 0; i < 100 && fx.rows('card-answers.jsonl').at(-1)?.id !== made.id; i++) await T.sleep(100);
    assert.deepEqual((({ id, choice }) => [id, choice])(fx.rows('card-answers.jsonl').at(-1)), [made.id, 'approve']);
  });
};
