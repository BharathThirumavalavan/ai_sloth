const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');

module.exports = (step, T) => {
  const { fx, path } = T;
  const SCRIPTS = path.join(process.env.CLAUDE_GROUP_SKILL || path.join(__dirname, '../../../skill'), 'scripts');
  const py = (code) => execFileSync('python3', ['-c', `import sys; sys.path.insert(0, sys.argv[1]); g = sys.argv[2]\n${code}`, SCRIPTS, fx.g], { env: process.env, encoding: 'utf8' });
  const progressText = `(document.querySelector('[data-progress-panel="${T.SESSION}"]')?.textContent || '')`;

  step('W67 a change in the task database repaints an open session Progress tab, with no click on Refresh', async () => {
    await T.openSession();
    await T.js(`openProgress('${T.SESSION}'); return 1`);
    try {
      await T.until('the session\'s Progress tab', `!!document.querySelector('[data-progress-panel="${T.SESSION}"]')`, 10000);
      py(`import db\ndb.add_progress(g, kind='case', title='W67 empty list gives NaN', note='[] -> NaN', session='${T.SESSION}')`);
      await T.until('the new case shows in Progress', `(${progressText}).includes('W67 empty list gives NaN')`, 15000);
    } finally { await T.js(`const g = Layout.groupOf(S.layout, 'progress:${T.SESSION}'); if (g) await closeTab('progress:${T.SESSION}', g.id); return 1`); }
  });

  step('W67 the cases card lists its cases, 4 at a time, the rest behind "N more"', async () => {
    const cases = [1, 2, 3, 4, 5].map((i) => ({ title: `W67 case ${i}`, input: `in ${i}`, expected: `out ${i}` }));
    py(`import json, card_tools\nprint(card_tools.cases_card(__import__('pathlib').Path(g), ${JSON.stringify(T.SESSION)}, json.loads(${JSON.stringify(JSON.stringify({ cases, about: 'The 5 cases', why: 'Testing checks them' }))})))`);
    const asks = path.join(fx.g, 'ask-cards');
    try {
      await T.openSession();
      await T.js(`reloadDock(); return 1`);
      await T.until('the cases card', `DOCK.asks.some((c) => c.kind === 'cases') && !!otherDock()`, 15000);
      const r = await T.js(`const el = otherDock()[1](), list = el.querySelector('[data-cases]'), rows = () => list.querySelectorAll(':scope > div').length;
        const first = [rows(), list.querySelector('button')?.textContent];
        list.querySelector('button').click();
        return [first, [rows(), !!list.querySelector('button')]]`);
      assert.deepEqual(r, [[4, '1 more'], [5, false]]);
    } finally { T.fs.rmSync(asks, { recursive: true, force: true }); await T.js(`reloadDock(); return 1`); }
  });
};
