module.exports = (step, T) => {
  const { fx, assert, fs, path } = T;
  const { execFileSync } = require('child_process');
  const NP = path.join(fx.root, 'notepads'), BIN = path.join(fx.root, 'node_modules', '.bin');
  const RULES = { version: 1, rules: [
    { id: 'L1', words: 'No console output', scope: 'global', approved: 'w35', enforce: { javascript: { linter: 'eslint', rule: 'no-console' } } },
    { id: 'L2', words: 'Don\'t use useEffect without dependencies', scope: 'react', approved: 'w35',
      enforce: { javascript: { linter: 'eslint', plugin: 'eslint-plugin-react-hooks', rule: 'react-hooks/exhaustive-deps' } } },
    { id: 'L3', words: 'No print calls', approved: 'w35', enforce: { python: { linter: 'ruff', rule: 'T201' } } }] };
  const SAYS = JSON.stringify([{ filePath: path.join(fx.repo, 'app/reminders.js'),
    messages: [{ ruleId: 'no-console', message: 'Unexpected console statement.', line: 2, endLine: 2 }] }]);
  const installEslint = () => {
    const pack = path.join(BIN, '..', 'eslint');
    for (const dir of [BIN, pack]) fs.mkdirSync(dir, { recursive: true });
    fx.standIn(path.join(BIN, 'eslint'), `#!/bin/sh\ncat <<'EOF'\n${SAYS}\nEOF\n`);
    // Windows starts the package's own script.
    fs.writeFileSync(path.join(pack, 'package.json'), '{"bin": "eslint.js"}');
    fs.writeFileSync(path.join(pack, 'eslint.js'), `console.log(${JSON.stringify(SAYS)});`);
  };

  step('W35 the lint rules grouped by scope, one line each; Run a lint check lists every finding of the repository and adds a report notepad', async () => {
    fs.mkdirSync(NP, { recursive: true });
    fs.writeFileSync(path.join(NP, 'Lint rules.json'), JSON.stringify(RULES));
    installEslint();
    fs.rmSync(path.join(fx.g, 'lint-repo.json'), { force: true });
    try {
      await T.openTab('rules');
      await T.js(`openRules(); refreshGlobals()`);
      await T.until('the lint rules are read', `document.querySelectorAll('.view-rules .lint-rules [data-lint]').length === 3`, 8000);
      assert.deepEqual(await T.js(`return [...document.querySelectorAll('.view-rules .lint-rules [data-scope]')].map((g) => [g.dataset.scope, g.querySelector('h3').textContent, [...g.querySelectorAll('[data-lint]')].map((r) => r.dataset.lint)])`),
        [['global', 'Global', ['L1', 'L3']], ['react', 'React', ['L2']]], 'Global first (a rule with no scope counts as global), then each framework');
      assert.deepEqual(await T.js(`return [...new Set([...document.querySelectorAll('.view-rules .lint-rules [data-lint]')].map((r) => Math.round(r.getBoundingClientRect().height)))]`), [40], 'every rule one 40px line');
      assert.equal(await T.js(`return document.querySelector('.view-rules .lint-repo')`), null, 'no check has run yet');
      const BTN = '.egroup:has(.view-rules) .page-actions [data-action="lint-repo"]';
      assert.equal(await T.js(`return document.querySelector('${BTN}').getAttribute('aria-label')`), 'Run a lint check: every lint rule over all files of each repository of this task, not only the changed lines');
      await T.js(`window.__spun = false; new MutationObserver(() => { const b = document.querySelector('${BTN}');
        if (b?.disabled && b.querySelector('[role="progressbar"]') && document.querySelector('.view-rules .lint-checking')?.textContent === 'Checking…') window.__spun = true; })
        .observe(document.body, { subtree: true, childList: true, attributes: true })`);
      await T.click(BTN);
      await T.until('the check ran and its findings show', `document.querySelectorAll('.view-rules .lint-repo [data-finding]').length === 1`, 20000);
      assert.equal(await T.js(`return window.__spun`), true, 'while it ran: the button disabled with a progress circle for its icon, and "Checking…" by the Lint header');
      await T.until('the status bar speaks of the report', `document.querySelector('#status').textContent.includes('lint report')`);
      assert.equal(await T.js(`return document.querySelector('#status').textContent.replace(/^check_circle/, '')`), 'Your lint report was added to the task\'s Docs Open', 'the status bar says the report is in the task\'s Docs');
      const DOCS = path.join(fx.g, 'docs'), reports = () => fs.readdirSync(DOCS).filter((n) => /^lint-report-\d{4}-\d{2}-\d{2}-\d{4}/.test(n));
      assert.equal(reports().length, 1, 'the report is a task doc, named Lint report <date-time>');
      assert.equal(fs.readdirSync(NP).some((n) => n.startsWith('lint-check-repo-')), false, 'nothing written to Guidelines');
      const text = fs.readFileSync(path.join(DOCS, reports()[0]), 'utf8');
      assert.ok(text.indexOf('## Checked') < text.indexOf('## Missing') && text.indexOf('## Missing') < text.indexOf('## Findings') && text.includes('branch `') && text.includes('- `app/reminders.js:2` L1 '),
        'what was checked first (branch and last commit), then Missing, then the findings as file:line');
      const name = path.basename(fx.repo);
      const files = execFileSync('git', ['-C', fx.repo, 'ls-files', '--cached', '--others', '--exclude-standard']).toString().trim().split('\n').length;
      assert.deepEqual(await T.js(`const r = document.querySelector('.view-rules .lint-repo [data-repo]'); return [r.dataset.repo, r.querySelector('p').textContent,
        [...r.querySelector('[data-finding]').children].map((c) => c.textContent), [...r.querySelectorAll('[data-role="warn"]')].length]`),
      [name, `${name}: 1 finding in ${files} files · rules L1`, ['L1', 'no-console: Unexpected console statement.', 'app/reminders.js:2'], 0],
      'the repository\'s line, then each finding (rule, what, where); no react rule in a repository without react, no Ruff asked for with no Python file');
      assert.equal(await T.js(`return document.querySelector('.egroup:has(.view-rules) .page-actions [data-action="lint-repo"]').disabled`), false, 'the button is back once the check is done');
      assert.ok(fs.existsSync(path.join(fx.g, 'lint-repo.json')), 'the answer is kept for the agents\' tool and the next look');
      await T.shot('w35-lint-rules');
      await T.click('#status button');
      await T.until('Open shows the report', `document.querySelector('.view-taskdoc .fv-md')?.textContent.includes('Findings')`, 10000);
      assert.deepEqual(await T.js(`return TD.docs.filter((d) => d.title.startsWith('Lint report')).map((d) => [d.kind, d.by])`), [['report', 'app']], 'listed under Reports, written by the app');
      fs.rmSync(path.dirname(BIN), { recursive: true });
      await T.js(`openRules()`);
      await T.click(BTN);
      const said = `eslint isn't installed, so ${name} wasn't checked. Install it to check this repository.`;
      await T.until('the missing ESLint said first', `document.querySelector('.view-rules .lint-repo > .lint-missing [data-role="warn"]')?.textContent.includes(${JSON.stringify(said)})`, 20000);
      assert.deepEqual(await T.js(`const w = document.querySelector('.view-rules .lint-missing [data-role="warn"]'), r = w.getBoundingClientRect();
        return [w.querySelector('span.flex-1').textContent, w.querySelectorAll('button').length, r.width > 0 && r.right <= innerWidth && r.bottom <= innerHeight]`),
      [said, 0, true], 'one plain warning line, on screen, with no install button');
      await T.shot('w35-lint-missing');
      for (let i = 0; i < 100 && reports().length < 2; i++) await T.sleep(100);
      const second = reports().map((n) => fs.readFileSync(path.join(DOCS, n), 'utf8')).find((t) => t.includes(said));
      assert.ok(second && second.indexOf('## Missing') < second.indexOf(said) && second.indexOf(said) < second.indexOf('## Findings'), 'Missing says the same line');
      installEslint();
      await T.js(`openRules()`);
      await T.click(BTN);
      await T.until('found again', `document.querySelectorAll('.view-rules .lint-repo [data-finding]').length === 1`, 20000);
      await T.click('.view-rules .lint-repo [data-finding]');
      await T.until('the finding opens its file at the line', `D.code?.getModel()?.uri.path === '/app/reminders.js' && D.code.getPosition()?.lineNumber === 2`, 10000);
    } finally {
      fs.rmSync(path.join(NP, 'Lint rules.json'), { force: true });
      fs.rmSync(path.join(fx.root, 'node_modules'), { recursive: true, force: true });
      fs.rmSync(path.join(fx.g, 'lint-repo.json'), { force: true });
      for (const n of fs.readdirSync(NP).filter((x) => x.startsWith('lint-check-repo-'))) fs.rmSync(path.join(NP, n));
    }
  });
};
