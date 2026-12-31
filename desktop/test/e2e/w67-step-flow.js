const assert = require('node:assert/strict');

module.exports = (step, T) => {
  const { fx, path } = T;
  const SCRIPTS = path.join(process.env.CLAUDE_GROUP_SKILL || path.join(__dirname, '../../../skill'), 'scripts');
  const py = (code) => fx.python(['-c', `import sys; sys.path.insert(0, sys.argv[1]); g = sys.argv[2]\n${code}`, SCRIPTS, fx.g]);
  const progressText = `(document.querySelector('[data-progress-panel="${T.SESSION}"]')?.textContent || '')`;

  step('W67 a change in the task database repaints the open Progress pane, with no click on Refresh', async () => {
    await T.openSession();
    await T.js(`await openProgress('${T.SESSION}'); return 1`);
    try {
      await T.until('the session\'s Progress pane', `!!document.querySelector('[data-progress-panel="${T.SESSION}"]')`, 10000);
      py(`import db\ndb.add_progress(g, kind='case', title='W67 empty list gives NaN', note='[] -> NaN', session='${T.SESSION}')`);
      await T.until('the new case shows in Progress', `(${progressText}).includes('W67 empty list gives NaN')`, 15000);
    } finally { await T.js(`await setPane(false); return 1`); }
  });

  step('W67 the cases card lists its cases, 4 at a time, the rest behind "N more"', async () => {
    const cases = [1, 2, 3, 4, 5].map((i) => ({ title: `W67 case ${i}`, input: `in ${i}`, expected: `out ${i}` }));
    py(`import json, card_tools\nprint(card_tools.cases_card(__import__('pathlib').Path(g), ${JSON.stringify(T.SESSION)}, json.loads(${JSON.stringify(JSON.stringify({ cases, about: 'The 5 cases', why: 'Testing checks them' }))})))`);
    const asks = path.join(fx.g, 'ask-cards');
    try {
      await T.openSession();
      await T.js(`reloadDock(); return 1`);
      await T.until('the cases card', `DOCK.asks.some((c) => c.kind === 'cases') && !!otherDock()`, 15000);
      const r = await T.js(`const el = otherDock()[1](), list = el.querySelector('[data-ask-rows]'), rows = () => list.querySelectorAll(':scope > div').length;
        const first = [rows(), list.querySelector('button')?.textContent];
        list.querySelector('button').click();
        return [first, [rows(), !!list.querySelector('button')]]`);
      assert.deepEqual(r, [[4, '1 more'], [5, false]]);
    } finally { T.fs.rmSync(asks, { recursive: true, force: true }); await T.js(`reloadDock(); return 1`); }
  });

  step('W67 a Plan session\'s card shows how each way works and what it costs; its parts and files are folded', async () => {
    const plan = { ways: [{ name: 'Retry in the page', how: 'The page sends it again', cost: 'half a day' }, { name: 'Retry in a queue', how: 'A queue sends it again', cost: 'three days' }],
      files: [{ address: 'file:review/sources.js#L2', why: 'the call' }], slices: [{ title: 'The first retry', cases: ['A lost upload'] }] };
    py(`import json, card_tools\nfrom pathlib import Path\nprint(card_tools.plan_card(Path(g), ${JSON.stringify(T.SESSION)}, json.loads(${JSON.stringify(JSON.stringify(plan))})))
made = Path(g, 'ask-cards/a1.json')\nmade.with_name('a67.json').write_text(json.dumps({**json.loads(made.read_text()), 'id': 'a67'}))\nmade.unlink()`);
    try {
      await T.openSession();
      await T.js(`reloadDock(); return 1`);
      await T.until('the plan card', `!!document.querySelector('#card [data-ask-rows]')?.textContent.includes('Retry in the page')`, 15000);
      const [words, folds] = await T.js(`return [document.querySelector('#card [data-ask-rows]').textContent, [...document.querySelectorAll('#card details')].map((d) => [d.open, d.querySelector('summary').textContent.replace('chevron_right', '')])]`);
      for (const said of ['Retry in the page', 'The page sends it again', 'half a day', 'A queue sends it again', 'three days']) assert.ok(words.includes(said), said);
      assert.deepEqual(folds.filter(([, name]) => /part|file/.test(name)), [[false, 'Built in 1 part'], [false, '1 file']]);
      await T.shot('w67-plan-ways');
    } finally { T.fs.rmSync(path.join(fx.g, 'ask-cards'), { recursive: true, force: true }); await T.js(`reloadDock(); return 1`); }
  });
};
