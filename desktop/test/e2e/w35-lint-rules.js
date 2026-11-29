// W35: the Rules page's lint rules grouped by scope (Global, then each framework), and Check whole repo: every rule that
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

  step('W35 the lint rules grouped by scope, one line each; Check whole repo lists every finding of the repository', async () => {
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
      await T.click('.egroup:has(.view-rules) .page-actions [data-action="lint-repo"]');
      await T.until('the check ran and its findings show', `document.querySelectorAll('.view-rules .lint-repo [data-finding]').length === 1`, 20000);
      const name = path.basename(fx.repo);
      const files = execFileSync('git', ['-C', fx.repo, 'ls-files', '--cached', '--others', '--exclude-standard']).toString().trim().split('\n').length;
      assert.deepEqual(await T.js(`const r = document.querySelector('.view-rules .lint-repo [data-repo]'); return [r.dataset.repo, r.querySelector('p').textContent,
        [...r.querySelector('[data-finding]').children].map((c) => c.textContent), [...r.querySelectorAll('[data-role="warn"]')].length]`),
      [name, `${name}: 1 finding in ${files} files · rules L1`, ['L1', 'no-console: Unexpected console statement.', 'app/reminders.js:2'], 0],
      'the repository\'s line, then each finding (rule, what, where); no react rule in a repository without react, no Ruff asked for with no Python file');
      assert.equal(await T.js(`return document.querySelector('.egroup:has(.view-rules) .page-actions [data-action="lint-repo"]').disabled`), false, 'the button is back once the check is done');
      assert.ok(fs.existsSync(path.join(fx.g, 'lint-repo.json')), 'the answer is kept for the agents\' tool and the next look');
      await T.shot('w35-lint-rules');
      await T.click('.view-rules .lint-repo [data-finding]');
      await T.until('the finding opens its file at the line', `D.code?.getModel()?.uri.path === '/app/reminders.js' && D.code.getPosition()?.lineNumber === 2`, 10000);
    } finally {
      fs.rmSync(path.join(NP, 'Lint rules.json'), { force: true });  // the folder is shared with later parts, whose edits these rules would check
      fs.rmSync(path.join(fx.root, 'node_modules'), { recursive: true, force: true });
      fs.rmSync(path.join(fx.g, 'lint-repo.json'), { force: true });
    }
  });
};
