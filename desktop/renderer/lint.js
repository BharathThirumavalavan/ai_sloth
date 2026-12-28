const LintSettings = (() => {
  const LS = { data: null, host: null, adding: {}, refused: {} };
  const FRAMEWORK_WORDS = { react: 'React', python: 'Python' };
  const SOURCE_WORDS = { eslint: 'ESLint', file: 'your file', ruff: 'Ruff' };
  const LEVELS = [{ id: 'error', label: 'Error' }, { id: 'warning', label: 'Warning' }];
  const HOVER_SHOWN = { class: 'opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100' };
  const sourceWords = (source) => (source.startsWith('plugin:') ? `plugin ${source.slice(7)}` : SOURCE_WORDS[source] || source);
  const removable = (rule) => rule.source === 'file' || rule.source.startsWith('plugin:');
  const trailing = (...parts) => h('span', { class: 'flex items-center gap-3' }, ...parts);
  const mono = (text) => h('span', { class: 'min-w-0 flex-1 truncate font-mono text-code', text });
  const titled = (title, detail) => h('span', { class: 'flex min-w-0 flex-col' }, h('span', { text: title }), h('span', { class: 'font-mono text-code text-on-surface-variant', text: detail }));

  function resultBadge(last) {
    if (last === 'clean') return M3.statusBadge({ role: 'success', label: 'clean', icon: null, small: true });
    if (typeof last === 'number') return M3.statusBadge({ role: 'warn', label: `${last} new`, icon: null, small: true });
    return M3.statusBadge({ role: 'neutral', label: 'not run', icon: null, small: true });
  }

  async function send(command, args) {
    const r = await api.call(command, args);
    status(r.status || r.error || 'No answer', r.ok ? 'ok' : 'bad');
    return r;
  }

  async function load() {
    const r = await api.call('lint_settings', {});
    LS.data = r.ok ? r : null;
    paint();
  }

  async function settle(command, args, clear) {
    const r = await send(command, args);
    if (!r.ok) return;
    clear?.();
    await load();
  }

  async function chooseFile(framework) {
    const r = await send('lint_choose_file', { framework });
    LS.refused[framework] = !r.ok && r.convert ? { status: r.status, file: r.file } : null;
    if (r.ok) return load();
    paint();
  }

  async function pickRule(repo) {
    const r = await send('lint_rule_add', { framework: repo.framework });
    if (!r.ok) return;
    LS.adding[repo.name] = { kind: 'rule', file: r.file, level: null };
    paint();
  }

  function startPlugin(repo) {
    LS.adding[repo.name] = { kind: 'plugin' };
    paint();
    LS.host.querySelector('[data-lint-row="add-plugin"] input')?.focus();
  }

  const openMenu = (yours, anchor) => M3.menu({ label: 'Open', items: [
    { label: 'Your rules file', icon: 'description', disabled: !yours.rules_file, onClick: () => openFile(yours.rules_file) },
    { label: 'The file ai_sloth runs', icon: 'description', disabled: !yours.runs_file, onClick: () => openFile(yours.runs_file) }] }).open(anchor);

  const builtinRow = (repo) => h('div', { class: 'st-row static', 'data-lint-row': 'builtin' }, titled('Built in', 'ai_sloth rules'),
    trailing(resultBadge(repo.last.builtin), M3.switchControl({ selected: repo.builtin_on, label: `Built-in rules for ${repo.name}`,
      onChange: (on) => settle('lint_builtin_switch', { repository: repo.name, on }) })));

  const repositoryRow = (repo) => h('div', { class: 'st-row static', 'data-lint-row': 'repository' },
    titled('Repository', repo.repo_command || 'None in this repository'), repo.repo_command ? resultBadge(repo.last.repo) : null);

  function fileRow(repo) {
    const yours = repo.yours, field = M3.textField({ value: yours.rules_file || '', placeholder: 'No rules file', mono: true });
    field.input.readOnly = true;
    const open = M3.button({ label: 'Open', variant: 'text', onClick: () => openMenu(yours, open) });
    return h('div', { class: 'st-row static flex-col gap-2 py-3', 'data-lint-row': 'yours' },
      h('span', { class: 'flex w-full items-center justify-between' }, h('span', { text: 'Yours' }), resultBadge(repo.last.yours)),
      h('span', { class: 'flex w-full items-center gap-2' }, h('span', { class: 'min-w-0 flex-1' }, field),
        M3.button({ label: 'Choose…', variant: 'tonal', onClick: () => chooseFile(repo.framework) }), open));
  }

  const refusalRow = (repo, refused) => h('div', { class: 'st-row static', 'data-lint-row': 'refused' }, M3.statusBadge({ role: 'fail', label: refused.status }),
    M3.button({ label: 'Convert', variant: 'tonal', onClick: () => settle('lint_convert', { framework: repo.framework, file: refused.file }, () => { LS.refused[repo.framework] = null; }) }));

  function ruleRow(repo, rule, react) {
    const remove = react && removable(rule) ? withId(M3.iconButton({ icon: 'delete', variant: 'quiet', label: `Remove ${rule.name}`,
      onClick: () => settle('lint_rule_remove', { framework: repo.framework, name: rule.name }) }), null, HOVER_SHOWN) : react && h('span', { class: 'size-7' });
    return h('div', { class: 'st-row static group/row', 'data-lint-rule': rule.name }, mono(rule.name),
      trailing(M3.statusChip({ role: rule.level === 'error' ? 'fail' : 'warn', label: rule.level === 'error' ? 'error' : 'warning' }),
        h('span', { class: 'w-24 text-body-small text-on-surface-variant', text: sourceWords(rule.source) }),
        M3.switchControl({ selected: rule.on, label: rule.name, onChange: (on) => settle('lint_rule_switch', { framework: repo.framework, name: rule.name, on }) }), remove));
  }

  const addRow = (repo) => h('div', { class: 'st-row static', 'data-lint-row': 'add' }, h('span', { class: 'flex gap-2' },
    M3.button({ label: 'Add rule', variant: 'tonal', icon: 'add', onClick: () => pickRule(repo) }),
    M3.button({ label: 'Add plugin', variant: 'tonal', icon: 'extension', onClick: () => startPlugin(repo) })));

  const ruffRow = () => h('div', { class: 'st-row static', 'data-lint-row': 'ruff' },
    h('span', { class: 'text-body-medium text-on-surface-variant', text: 'Ruff can\'t load rules you write; switch its own rules on or off' }));

  function levelRow(repo, adding) {
    const add = M3.button({ label: 'Pick a level', variant: 'filled', disabled: true,
      onClick: () => settle('lint_rule_add', { framework: repo.framework, file: adding.file, level: adding.level }, () => { LS.adding[repo.name] = null; }) });
    const pick = (level) => { adding.level = level; add.disabled = false; add.setLabel('Add'); };
    return h('div', { class: 'st-row static', 'data-lint-row': 'add-rule' }, mono(base(adding.file || '')),
      trailing(M3.connectedGroup({ label: 'Level', selected: null, options: LEVELS, onChange: pick }), add));
  }

  function pluginRow(repo) {
    const field = M3.textField({ placeholder: 'Plugin package name', mono: true, onInput: (v) => { add.disabled = !v.trim(); } });
    const add = M3.button({ label: 'Add', variant: 'filled', disabled: true,
      onClick: () => settle('lint_plugin_add', { framework: repo.framework, name: field.input.value.trim() }, () => { LS.adding[repo.name] = null; }) });
    field.input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !add.disabled) add.click();
      if (e.key === 'Escape') { LS.adding[repo.name] = null; paint(); }
    });
    return h('div', { class: 'st-row static', 'data-lint-row': 'add-plugin' }, h('span', { class: 'min-w-0 flex-1' }, field), add);
  }

  function yoursRows(repo) {
    const react = repo.framework === 'react', refused = LS.refused[repo.framework], adding = LS.adding[repo.name];
    return [fileRow(repo), refused ? refusalRow(repo, refused) : null, ...repo.yours.rules.map((rule) => ruleRow(repo, rule, react)),
      react ? addRow(repo) : ruffRow(), adding?.kind === 'rule' ? levelRow(repo, adding) : null, adding?.kind === 'plugin' ? pluginRow(repo) : null];
  }

  async function removeIgnore(repo, id) {
    const r = await send('lint_ignore_remove', { repo: repo.name, id });
    if (!r.ok) return;
    repo.ignores = r.ignores;
    paint();
  }

  const ignoreRow = (repo, ignore) => h('div', { class: 'st-row static group/row', 'data-lint-ignore': ignore.id },
    h('span', { class: 'shrink-0 font-mono text-code', text: `${ignore.path}:${ignore.line}` }),
    h('span', { class: 'shrink-0 text-body-small text-on-surface-variant', text: ignore.rule }), mono(ignore.code),
    withId(M3.iconButton({ icon: 'delete', variant: 'quiet', label: 'Remove ignore line', onClick: () => removeIgnore(repo, ignore.id) }),
      null, HOVER_SHOWN));

  const ignoreRows = (repo) => (repo.ignores?.length ? repo.ignores.map((ignore) => ignoreRow(repo, ignore))
    : [h('div', { class: 'st-row static', 'data-lint-row': 'no-ignores' }, h('span', { class: 'text-body-medium text-on-surface-variant', text: 'No ignored lines' }))]);

  function repoGroup(repo) {
    const words = FRAMEWORK_WORDS[repo.framework];
    const head = M3.header({ title: words ? `${repo.name} · ${words}` : repo.name, size: 'small',
      actions: words ? [h('span', { class: 'text-label-medium text-on-surface-variant', text: `Applies to every ${words} repository` })] : [] });
    return h('section', { class: 'flex flex-col gap-2', 'data-lint-repo': repo.name }, head,
      repo.missing?.length ? h('div', { class: 'flex flex-col gap-2', 'data-lint-missing': '' }, repo.missing.map(warnBanner)) : null,
      h('div', { class: 'st-list' }, builtinRow(repo), repositoryRow(repo), ...(words ? yoursRows(repo) : [])));
  }

  const ignoreGroup = (repo) => h('section', { class: 'flex flex-col gap-2', 'data-lint-repo': repo.name }, M3.header({ title: repo.name }),
    h('div', { class: 'st-list', 'data-lint-ignores': '' }, ...ignoreRows(repo)));

  const showIgnores = (on) => { LS.ignores = on; paint(); };

  const ignoresHead = () => h('div', { class: '-mx-4 flex items-center pl-2' },
    M3.iconButton({ icon: 'arrow_back', variant: 'quiet', label: 'Back to Lint', onClick: () => showIgnores(false) }), M3.header({ title: 'Ignored lines', size: 'headline', level: 1 }));

  const ignoresButton = () => h('div', { class: 'flex', 'data-lint-row': 'ignores-open' },
    M3.button({ label: 'Ignored lines', variant: 'text', onClick: () => showIgnores(true) }));

  function view() {
    const head = LS.ignores ? ignoresHead() : pageHead('Lint');
    if (!LS.data) return [head, h('p', { class: 'm-0 px-4 text-body-medium text-on-surface-variant', 'data-lint-empty': '', text: 'Lint settings are not available yet' })];
    return LS.ignores ? [head, ...LS.data.repos.map(ignoreGroup)] : [head, ...LS.data.repos.map(repoGroup), ignoresButton()];
  }

  function paint() {
    if (LS.host?.isConnected) LS.host.replaceChildren(...view());
  }

  function page() {
    if (!LS.host?.isConnected) LS.ignores = false;
    LS.host = h('div', { class: 'flex flex-col gap-4', 'data-lint': '' }, ...view());
    load();
    return [LS.host];
  }

  return { page };
})();
