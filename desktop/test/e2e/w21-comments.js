// W21: review comments on the code (comments.js). A stand-in for the reviewers, the lint run and an agent writes the
// lines the engine's tools write (comments.jsonl in the task's folder); the real window shows them under their lines in the
// file editor and in the change, with a mark in the margin, and the user's buttons write back through the bridge.
module.exports = (step, T) => {
  const { assert, fs, path, fx } = T;
  const FILE = path.join(fx.g, 'comments.jsonl');
  const line = (o) => JSON.stringify({ at: '2026-11-28T03:30:00Z', end_line: null, side: 'new', commit: null, rule: null, replies: [], assignee: null, ...o });
  const rows = () => fs.readFileSync(FILE, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const now = (id) => rows().filter((r) => r.id === id).at(-1);
  const wait = async (what, f) => { for (let i = 0; i < 100; i++) { if (f()) return; await T.sleep(100); } assert.fail(`timed out: ${what}`); };
  const { commentCard: CARD, pressOnComment: press } = T;
  const cards = () => T.js(`return [...document.querySelectorAll('.monaco-editor .cm-card')].filter((c) => c.getClientRects().length).map((c) => c.dataset.comment).sort()`);
  const buttons = (id) => T.js(`return [...document.querySelectorAll('${CARD(id)} button')].map(${T.buttonWords})`);
  const target = path.join(fx.repo, 'review/target.js');

  step('w21 comments written by a reviewer, lint, an agent show under their lines with a mark, and each kind has its own buttons', async () => {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, Array.from({ length: 40 }, (_, i) => `const line${i + 1} = ${i + 1};\n`).join(''));
    fs.writeFileSync(FILE, [
      line({ id: 'k1', by: 'reviewer:thermos', file: 'review/target.js', line: 5, kind: 'review', severity: 'major', blocking: true, body: 'Why is **line5** not awaited?', status: 'open' }),
      line({ id: 'k2', by: 'lint', file: 'review/target.js', line: 9, kind: 'review', rule: 'no-var', severity: 'minor', blocking: true, body: 'Use const, not var.', status: 'open' }),
      line({ id: 'k3', by: 'agent:builder', file: 'review/target.js', line: 12, kind: 'review', severity: 'minor', body: 'Name this.', status: 'resolved_by_ai', replies: [{ by: 'agent:builder', at: '2026-11-28T03:31:00Z', body: 'Renamed to total.' }] }),
      line({ id: 'k4', by: 'agent:builder', file: 'review/target.js', line: 14, kind: 'info', severity: 'info', body: 'Generated below this line.', status: 'open' }),
      line({ id: 'k5', by: 'reviewer:thermos', file: 'review/target.js', line: 20, kind: 'review', severity: 'minor', body: 'Closed long ago.', status: 'closed' }),
    ].join('\n') + '\n');
    await T.openTab('code');
    await T.js(`dispatchEvent(new Event('focus'))`);
    await T.until('review is listed', `!!document.querySelector('#grp-files .ft-dir[data-path="review"]')`, 10000);
    await T.click('#grp-files .ft-dir[data-path="review"]');
    await T.until('the file is listed', `!!document.querySelector('#grp-files .ft-file[data-path="review/target.js"]')`);
    await T.click('#grp-files .ft-file[data-path="review/target.js"]');
    await T.until('the comments show under their lines', `[...document.querySelectorAll('.monaco-editor .cm-card')].filter((c) => c.getClientRects().length).length >= 4`, 15000);
    assert.deepEqual(await cards(), ['k1', 'k2', 'k3', 'k4'], 'the open and AI-fixed ones, not the closed one');
    assert.equal(await T.js(`return document.querySelector('${CARD('k1')} .md').textContent`), 'Why is line5 not awaited?', 'the words, formatted, never as markup');
    assert.deepEqual(await buttons('k1'), ['Resolve', 'Close', 'Cancel', 'Assign', 'Reply'], 'a review comment');
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('${CARD('k1')} article > div:first-child > :nth-child(2), ${CARD('k3')} article > div:first-child > :nth-child(2)')].map((b) => b.textContent)`), ['Blocking', 'Fixed by AI'], 'its severity, or that an agent fixed it');
    assert.deepEqual(await buttons('k4'), ['Delete'], 'an information comment: delete only');
    assert.equal(await T.js(`return [...document.querySelectorAll('.monaco-editor .cgmr.cm-mark')].map((m) => m.classList.contains('text-fail-icon')).sort().join()`), 'false,false,true,true', 'a mark per comment, red for the two that block');
    assert.deepEqual(await T.js(`const s = getComputedStyle(document.querySelector('.monaco-editor .cgmr.cm-mark'), '::before'); return [s.width, s.height, s.borderRadius]`), ['6px', '6px', '50%'], 'a small dot beside the line number (E06)');
    assert.equal(await T.js(`const c = document.querySelector('${CARD('k1')}'), code = c.closest('.monaco-editor').querySelector('.view-lines'); return Math.round(c.getBoundingClientRect().left - code.getBoundingClientRect().left)`), 0, 'the card starts at the code\'s left edge (E06)');
    assert.equal(await T.text(`${CARD('k3')} .border-l-2`), 'Builder: Renamed to total.', 'a reply');
    await T.shot('w21-comments-editor');
  });

  step('w21 Resolve, Accept AI fix and Delete write back and take the comment off its line', async () => {
    await press('k1', 'Resolve');
    await T.until('the composer', `!!document.querySelector('${CARD('k1')} textarea[aria-label="How to fix (optional)"]')`);
    await T.js(`document.querySelector('${CARD('k1')} textarea[aria-label="How to fix (optional)"]').value = 'Awaited now'`);
    await press('k1', 'Resolve');
    await wait('k1 resolved, with what was typed kept as a reply', () => now('k1').status === 'resolved' && now('k1').replies.at(-1)?.body === 'Awaited now');
    await press('k3', 'Resolve');
    await T.until('the composer', `!!document.querySelector('${CARD('k3')} textarea[aria-label="How to fix (optional)"]')`);
    await press('k3', 'Resolve');
    await wait('k3: the agent\'s fix accepted', () => now('k3').status === 'resolved');
    await press('k4', 'Delete');
    await wait('k4 deleted', () => now('k4').status === 'deleted');
    await T.until('only k2 is left on its line', `document.querySelectorAll('.monaco-editor .cm-card').length === 1`, 10000);
    assert.deepEqual(await cards(), ['k2']);
    assert.equal(rows().filter((r) => r.id === 'k4').length, 2, 'the history keeps the line that deleted it');
  });

  step('w21 a reply and an assignment are kept, and the assigned session is told', async () => {
    await press('k2', 'Reply');
    await T.until('the reply box', `!!document.querySelector('${CARD('k2')} textarea')`);
    await T.js(`const t = document.querySelector('${CARD('k2')} textarea'); t.value = 'Fixed in the next commit'; t.dispatchEvent(new Event('input', { bubbles: true })); [...document.querySelectorAll('${CARD('k2')} button')].find((b) => b.textContent === 'Send reply').click()`);
    await wait('the reply kept', () => now('k2').replies.at(-1)?.body === 'Fixed in the next commit' && now('k2').replies.at(-1).by === 'user');
    await T.until('the card shows the reply', `document.querySelector('${CARD('k2')}')?.textContent.includes('Fixed in the next commit')`, 10000);
    await press('k2', 'Assign');
    await T.until('the composer with its assignee', `document.querySelector('${CARD('k2')} [aria-haspopup=menu]')?.getAttribute('aria-label') === 'Assignee: Coordinator'`);
    await T.js(`document.querySelector('${CARD('k2')} textarea[aria-label="How to fix (optional)"]').value = 'Rename it'`);
    await press('k2', 'Assign');
    await wait('assigned, how to fix kept', () => now('k2').assignee === 'coordinator' && now('k2').replies.at(-1)?.body === 'Rename it');
    assert.equal(now('k2').status, 'open', 'assigning does not close it');
    await T.until('the card says who has it', `document.querySelector('${CARD('k2')}')?.textContent.includes('Assigned to Coordinator')`, 10000);
  });

  step('w21 Add comment in the editor menu keeps a comment by the user; the Problems tab lists the open ones, a click opens the line', async () => {
    await T.js(`const ed = [...CM.editors.keys()].find((e) => e.getModel() && /review\\/target\\.js/.test(e.getModel().uri.path)); ed.setPosition({ lineNumber: 20, column: 1 }); ed.getAction('sloth.comment-add').run();`);
    await T.until('the box under line 20', `!!document.querySelector('.monaco-editor .rv-edit textarea')`);
    await T.js(`const t = document.querySelector('.monaco-editor .rv-edit textarea'); t.value = 'Check the bounds here'; [...document.querySelectorAll('.monaco-editor .rv-edit .rv-ok')].at(-1).click()`);
    await wait('the user comment kept', () => rows().some((r) => r.by === 'user' && r.line === 20 && r.body === 'Check the bounds here' && r.kind === 'review' && r.status === 'open'));
    await T.until('it shows under line 20', `[...document.querySelectorAll('.monaco-editor .cm-card')].some((c) => c.textContent.includes('Check the bounds here'))`, 10000);
    // the menu item for an information comment is called Add info; it keeps a comment of kind info
    assert.equal(await T.js(`const ed = [...CM.editors.keys()].find((e) => e.getModel() && /review\\/target\\.js/.test(e.getModel().uri.path)); return ed.getAction('sloth.comment-add').label + ',' + ed.getAction('sloth.comment-info').label`), 'Add comment,Add info');
    await T.js(`const ed = [...CM.editors.keys()].find((e) => e.getModel() && /review\\/target\\.js/.test(e.getModel().uri.path)); ed.setPosition({ lineNumber: 30, column: 1 }); ed.getAction('sloth.comment-info').run();`);
    await T.until('the info box under line 30', `!!document.querySelector('.monaco-editor .rv-edit textarea')`);
    await T.js(`const t = document.querySelector('.monaco-editor .rv-edit textarea'); t.value = 'Generated code'; [...document.querySelectorAll('.monaco-editor .rv-edit .rv-ok')].at(-1).click()`);
    await wait('the info comment kept', () => rows().some((r) => r.line === 30 && r.kind === 'info' && r.by === 'user' && r.severity === 'info' && r.blocking === false));
    await T.js(`Panel.show('problems')`);
    await T.until('the Problems tab lists the two open comments', `document.querySelectorAll('.panel-view[data-panel="problems"] .pr-row.comment').length === 2`, 10000);
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('.panel-view[data-panel="problems"] .pr-row.comment')].map((r) => r.querySelector('.pr-where').textContent)`),
      ['review/target.js [Ln 9]', 'review/target.js [Ln 20]'], 'by file, then line');
    await T.shot('w21-comments-problems');
  });

  step('w21 comments show in the change too, on the side of the text they were made on', async () => {
    fs.appendFileSync(FILE, [
      line({ id: 'k20', by: 'reviewer:thermos', file: 'app/reminders.js', line: 1, side: 'new', kind: 'review', severity: 'major', blocking: true, body: 'New text, first line.', status: 'open' }),
      line({ id: 'k21', by: 'reviewer:sonarqube', file: 'app/reminders.js', line: 1, side: 'old', kind: 'review', severity: 'minor', body: 'Old text, first line.', status: 'open' }),
    ].join('\n') + '\n');
    await T.openTab('scm');
    await T.until('the changes are listed', `!!([...document.querySelectorAll('#grp-changes .scm-file')].find((f) => f.dataset.path === 'app/reminders.js'))`, 10000);
    await T.js(`[...document.querySelectorAll('#grp-changes .scm-file')].find((f) => f.dataset.path === 'app/reminders.js').click()`);
    await T.until('the change shows the new-side comment', `[...document.querySelectorAll('.monaco-diff-editor .cm-card')].some((c) => c.dataset.comment === 'k20')`, 15000);
    assert.equal(await T.js(`return [...document.querySelectorAll('.monaco-diff-editor .cm-card')].map((c) => c.dataset.comment).sort().join()`), 'k20,k21', 'one on each side');
    await T.shot('w21-comments-diff');
  });

  step('w21 the Rules page shows a Lint section of rules and warnings only, never errors', async () => {
    // the engine's answer for Lint rules.json (rules.py show "lint"), put where the page reads it, as the stand-in for the engine
    await T.js(`openRules(); await new Promise((r) => setTimeout(r, 400));
      GP.rules = { ...GP.rules, lint: { file: 'Lint rules.json', problems: ['lint rules were not checked for app/a.js: eslint is not installed'],
        rules: [{ id: 'L1', words: 'No var, use const', enforce: { javascript: { linter: 'eslint', rule: 'no-var' }, python: { linter: 'ruff', rule: ['E701', 'E702'] } } }] } };
      paintRulesTab(document.querySelector('.view-rules'));`);
    assert.equal(await T.text('.lint-rules h2'), 'Lint');
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('.lint-warnings [data-role]')].map((b) => [b.dataset.role, b.lastChild.textContent])`),
      [['warn', 'lint rules were not checked for app/a.js: eslint is not installed']], 'a missing linter only warns');
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('.lint-rules [data-lint="L1"]')].map((r) => r.textContent)`),
      ['No var, use constJavaScripteslint no-var', 'No var, use constPythonruff E701, E702'], 'one row for each language: the rule, its language, the linter rule');
    assert.equal(await T.js(`return document.querySelectorAll('.lint-rules .error, .lint-rules [data-comment]').length`), 0, 'no errors in the Lint section');
    await T.shot('w21-rules-lint');
  });
};
