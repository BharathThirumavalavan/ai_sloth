// W35: the Rules page's lint rules grouped by scope (Global, then each framework), and Run a lint check: every rule that
// holds run over the task's repository by a stand-in ESLint kept above it (never in the repository), its findings listed.
module.exports = (step, T) => {
  const { fx, assert, fs, path } = T;
  const { execFileSync } = require('child_process');
  const NP = path.join(fx.root, 'notepads'), BIN = path.join(fx.root, 'node_modules', '.bin');
  const RULES = { version: 1, rules: [
    { id: 'L1', words: 'No console output', scope: 'global', approved: 'w35', enforce: { javascript: { linter: 'eslint', rule: 'no-console' } } },
    { id: 'L2', words: 'Don\'t use useEffect without dependencies', scope: 'react', approved: 'w35',
      enforce: { javascript: { linter: 'eslint', plugin: 'eslint-plugin-react-hooks', rule: 'react-hooks/exhaustive-deps' } } },
    { id: 'L3', words: 'No print calls', approved: 'w35', enforce: { python: { linter: 'ruff', rule: 'T201' } } }] };
  const ESLINT = `#!/bin/sh\ncat <<'EOF'\n${JSON.stringify([{ filePath: path.join(fx.repo, 'app/reminders.js'),
    messages: [{ ruleId: 'no-console', message: 'Unexpected console statement.', line: 2, endLine: 2 }] }])}\nEOF\n`;

  step('W35 the lint rules grouped by scope, one line each; Run a lint check lists every finding of the repository and adds a report notepad', async () => {
    fs.mkdirSync(NP, { recursive: true });
    fs.writeFileSync(path.join(NP, 'Lint rules.json'), JSON.stringify(RULES));
    fs.mkdirSync(BIN, { recursive: true });
    fs.writeFileSync(path.join(BIN, 'eslint'), ESLINT, { mode: 0o755 });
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
        if (b?.disabled && b.querySelector('svg[role="progressbar"]') && document.querySelector('.view-rules .lint-checking')?.textContent === 'Checking…') window.__spun = true; })
        .observe(document.body, { subtree: true, childList: true, attributes: true })`);
      await T.click(BTN);
      await T.until('the check ran and its findings show', `document.querySelectorAll('.view-rules .lint-repo [data-finding]').length === 1`, 20000);
      assert.equal(await T.js(`return window.__spun`), true, 'while it ran: the button disabled with a progress circle for its icon, and "Checking…" by the Lint header');
      await T.until('the snackbar says the report is in Notepads', `document.querySelector('#snackbar')?.textContent === 'Your lint report was added to NotepadsOpen'`);
      const report = fs.readdirSync(NP).find((n) => /^lint-check-repo-\d{4}-\d{2}-\d{2}-\d{4}\.md$/.test(n));
      assert.ok(report, 'the report is a new global notepad, named lint-check-repo-<date-time>');
      const text = fs.readFileSync(path.join(NP, report), 'utf8');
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
      await T.click('#snackbar button');
      await T.until('Open shows the report', `document.querySelector('#pad-body')?.textContent.includes('Findings')`, 10000);
      // a repository without ESLint: what is missing shows first, above every result, its install command whole
      fs.rmSync(path.join(BIN, 'eslint'));
      await T.js(`openRules()`);
      await T.click(BTN);
      await T.until('the missing ESLint said first', `document.querySelector('.view-rules .lint-repo > .lint-missing [data-role="warn"]')?.textContent.includes('npm install --save-dev eslint')`, 20000);
      assert.match(await T.js(`return document.querySelector('.view-rules .lint-missing [data-role="warn"] span.flex-1').textContent`), /Install it in .+ with:$/);
      await T.until('a second report', `document.querySelector('#snackbar')?.textContent.startsWith('Your lint report')`);
      const second = fs.readdirSync(NP).filter((n) => n.startsWith('lint-check-repo-')).map((n) => fs.readFileSync(path.join(NP, n), 'utf8')).find((t) => t.includes('npm install'));
      assert.ok(second && second.indexOf('## Missing') < second.indexOf('```sh\nnpm install --save-dev eslint\n```') && second.indexOf('```sh') < second.indexOf('## Findings'), 'Missing holds the install command in a code block');
      fs.writeFileSync(path.join(BIN, 'eslint'), ESLINT, { mode: 0o755 });
      await T.js(`openRules()`);
      await T.click(BTN);
      await T.until('found again', `document.querySelectorAll('.view-rules .lint-repo [data-finding]').length === 1`, 20000);
      await T.click('.view-rules .lint-repo [data-finding]');
      await T.until('the finding opens its file at the line', `D.code?.getModel()?.uri.path === '/app/reminders.js' && D.code.getPosition()?.lineNumber === 2`, 10000);
    } finally {
      fs.rmSync(path.join(NP, 'Lint rules.json'), { force: true });  // the folder is shared with later parts, whose edits these rules would check
      fs.rmSync(path.join(fx.root, 'node_modules'), { recursive: true, force: true });
      fs.rmSync(path.join(fx.g, 'lint-repo.json'), { force: true });
      for (const n of fs.readdirSync(NP).filter((x) => x.startsWith('lint-check-repo-'))) fs.rmSync(path.join(NP, n));
    }
  });
};
