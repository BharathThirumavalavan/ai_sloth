module.exports = (step, T) => {
  const { fx, assert, fs, path } = T;
  const SKD = path.join(fx.root, 'skills'), HOME = process.env.AI_SLOTH_CLAUDE_HOME;
  const MENU_ROW = (v) => `[role=menu][aria-label="More actions"]:not([inert]) [data-value="${v}"]`;
  const ACT = (id) => `.egroup.focus .page-actions :is([data-action="${id}"], [data-act="${id}"])`;
  const TAB = '#doc-head .doc-tab.on[data-tab-kind="skill"]';
  const PAGE = '.egroup.focus .view-skill';
  const REVIEW = '---\nname: review-notes\ndescription: Read the task\'s notes before a review.\n---\n# Review notes\n\nRead the notes first.\n';
  const put = (f, text) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
  const shots = async (name) => { for (const [w, h] of [[1600, 1000], [1100, 800]]) { await T.size(w, h); await T.shot(`${name}-${w}`); } await T.size(1600, 1000); };
  const shownGroups = () => T.js(`return [...document.querySelectorAll('#side-scroll .group')].filter((g) => g.getClientRects().length)
    .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top).map((g) => g.dataset.group)`);
  const rows = (group) => T.js(`return [...document.querySelectorAll('#side-scroll .group[data-group="${group}"] :is([role=option], .skill-row)')].map((r) => r.querySelector('.truncate').textContent)`);
  const ROW = (full) => `#side-scroll [role=option][data-id="${full}"]`;
  const openSkillsPart = async () => { await T.openTab('code'); await T.openTab('skills'); };
  const openSkill = async (full) => {
    await T.click(ROW(full));
    await T.until(`${full} opens`, `document.querySelector(${JSON.stringify(TAB)})?.dataset.key === ${JSON.stringify(`skill:${full}`)} && !!document.querySelector(${JSON.stringify(`${PAGE} .skill-page`)})`);
  };

  step('W19 the Skills part: a section per skills folder, the user\'s own first and the others A to Z, then Claude Code\'s own, read only', async () => {
    put(path.join(SKD, 'aisloth/skills/review-notes/SKILL.md'), REVIEW);
    put(path.join(SKD, 'acme/skills/lint/SKILL.md'), '---\nname: lint\ndescription: Lints.\n---\n');
    await openSkillsPart();
    await T.until('the folders are listed', `!!document.querySelector(${JSON.stringify(ROW('acme:lint'))}) && !!document.querySelector('#grp-builtin .side-empty')`, 8000);
    assert.deepEqual(await shownGroups(), ['skills:aisloth', 'skills:acme', 'skills:ponytail', 'bundled', 'builtin'], 'the user\'s own first, though acme comes before it A to Z');
    assert.deepEqual([await rows('skills:aisloth'), await rows('skills:acme'), await rows('skills:ponytail'), await rows('builtin')],
      [['review-notes'], ['lint'], ['ponytail'], []], 'one row per skill; none of Claude Code\'s own, as no session type names one');
    assert.deepEqual(await T.js(`return [document.querySelector('#side-name').textContent, [...document.querySelectorAll('#side-scroll .group[data-group^="skills:"] .fold-name, #side-scroll .group[data-group="builtin"] .fold-name')].map((n) => n.textContent),
      [...document.querySelectorAll('#side-scroll [data-skill-new]')].map((b) => b.closest('.group').dataset.group), document.querySelector('#grp-builtin .side-empty').textContent, document.querySelector('#skills-import-open').hidden]`),
    ['Skills', ['aisloth', 'acme', 'ponytail', 'Built into Claude Code'], ['skills:aisloth'], 'None is on: a session type turns one on by naming it.', false],
    'only the user\'s own section has a +; the built-in section says how one is turned on; Import shows at the side bar\'s title');
    await shots('w19-skills');
    await T.openTab('rules');
    assert.equal(await T.js(`return document.querySelector('#skills-import-open').getClientRects().length`), 0, 'Import belongs to the Skills part only');
    await T.openTab('skills');
  });

  step('W19 the bundled skills sit in one read-only section, one sub-group per source; the filter finds across every section; a bundled skill\'s page says its source and the session types that load it', async () => {
    const TREE = '#side-scroll .group[data-group="bundled"] [role=tree]', BROW = (full) => `${TREE} [data-id="${full}"]`;
    const tree = () => T.js(`return [...document.querySelectorAll(${JSON.stringify(`${TREE} [role=treeitem]`)})].map((r) => (r.hasAttribute('aria-expanded') ? '> ' : '  ') + r.querySelector('.truncate').textContent)`);
    await T.until('the bundled skills are listed', `!!document.querySelector(${JSON.stringify(BROW('ai-sloth:writing-plans'))})`);
    const all = await tree();
    assert.deepEqual(all.filter((r) => r.startsWith('> ')), ['> pstack', '> ponytail', '> superpowers', '> mattpocock', '> ai_sloth'], 'one sub-group per source, in sources.json\'s order');
    assert.deepEqual(all.slice(all.indexOf('> superpowers') + 1, all.indexOf('> mattpocock')), ['  brainstorming', '  executing-plans', '  receiving-code-review', '  systematic-debugging', '  writing-plans'], 'superpowers by name');
    assert.equal(await T.js(`return !!document.querySelector('#side-scroll .group[data-group="bundled"] .skill-readonly')`), true, 'marked read only');
    await T.click(`${TREE} [data-id="source:pstack"]`);
    await T.until('pstack folds', `document.querySelector(${JSON.stringify(`${TREE} [data-id="source:pstack"]`)})?.getAttribute('aria-expanded') === 'false' && !document.querySelector(${JSON.stringify(BROW('ai-sloth:architect'))})`);
    await shots('w19-bundled');
    await T.js(`const i = document.querySelector('#skills-filter input'); i.value = 'writing-plans'; i.dispatchEvent(new Event('input')); return 1`);
    await T.until('the filter narrows every section', `document.querySelectorAll(${JSON.stringify(`${TREE} [role=treeitem]`)}).length === 2`);
    assert.deepEqual([await tree(), await T.js(`return [...document.querySelectorAll('#side-scroll .group[data-group="skills:aisloth"] [role=option]')].map((r) => r.hidden)`)],
      [['> superpowers', '  writing-plans'], [true]], 'only the match, under its source; the user\'s own rows hidden');
    await T.js(`const i = document.querySelector('#skills-filter input'); i.value = ''; i.dispatchEvent(new Event('input')); return 1`);
    await T.until('every row back, pstack still folded', `!!document.querySelector(${JSON.stringify(BROW('ai-sloth:handoff'))}) && !document.querySelector(${JSON.stringify(BROW('ai-sloth:architect'))})`);
    await T.click(`${TREE} [data-id="source:pstack"]`);
    await T.click(BROW('ai-sloth:writing-plans'));
    await T.until('writing-plans opens', `document.querySelector(${JSON.stringify(TAB)})?.dataset.key === 'skill:ai-sloth:writing-plans' && !!document.querySelector(${JSON.stringify(`${PAGE} .skill-facts`)})`);
    assert.deepEqual(await T.js(`const p = document.querySelector(${JSON.stringify(PAGE)});
      return [p.querySelector('[data-fact=source]').textContent, [...p.querySelectorAll('[data-fact=types] [data-role]')].map((b) => b.querySelector('.truncate').textContent), p.querySelector('.skill-head h1').textContent,
        document.querySelectorAll('.egroup.focus .page-actions [data-act]').length]`),
    ['superpowers', ['Plan'], 'writing-plans', 0], 'its source and the Plan type that loads it; no Edit, as bundled skills are read only');
    await shots('w19-bundled-page');
  });

  step('W19 a skill opens as a tab: its SKILL.md as a preview', async () => {
    await openSkill('aisloth:review-notes');
    await T.until('the preview renders', `document.querySelector(${JSON.stringify(`${PAGE} .fv-md h4[data-level="1"]`)})?.textContent === 'Review notes'`);
    assert.deepEqual(await T.js(`const p = document.querySelector(${JSON.stringify(PAGE)});
      return [document.querySelector(${JSON.stringify(TAB)}).querySelector('[data-part=label]').textContent, document.querySelector(${JSON.stringify(TAB)}).querySelector('[data-part=note]').textContent,
        p.querySelector('.skill-page').firstElementChild === p.querySelector('.skill-body'), [...p.querySelectorAll('.skill-head h1, .skill-head p')].map((x) => x.textContent), p.querySelector('.skill-body').textContent.includes('name:'),
        document.querySelector(${JSON.stringify(ROW('aisloth:review-notes'))}).getAttribute('aria-selected')]`),
    ['review-notes', 'aisloth', true, ['review-notes', 'Read the task\'s notes before a review.'], false, 'true'],
    'its name and folder on the tab; the front matter as the title and the line under it, never as YAML; its row lit');
    assert.deepEqual(await T.js(`return [...document.querySelectorAll(${JSON.stringify('.egroup.focus .page-actions [data-act]')})].map((b) => b.dataset.act + ':' + b.dataset.variant)`),
      ['skill-edit:fab'], 'the M3 FAB, Edit, floats on the page');
    await shots('w19-skill-tab');
  });

  step('W19 Edit shows the SKILL.md\'s text; a save the engine refuses says why; Ctrl+S writes the file and the preview shows the change', async () => {
    await T.click(ACT('skill-edit'));
    const BOX = `${PAGE} .monaco-editor`;
    await T.until('the box holds the file\'s text', `${T.writer(PAGE)}?.getValue() === ${JSON.stringify(REVIEW)}`);
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('.egroup.focus .page-actions [data-act]')].map((b) => b.dataset.act + ':' + b.dataset.variant)`),
      ['skill-save:filled', 'skill-more:standard'], 'Edit turned into a filled Save (the one filled button) and a ⋮');
    const write = (text) => T.js(`const t = ${T.writer(PAGE)}; t.setValue(${JSON.stringify(text)}); t.focus(); return 1`);
    await write(REVIEW.replace('name: review-notes', 'name: other'));
    await T.until('the tab shows edits not saved', `document.querySelector(${JSON.stringify(TAB)}).classList.contains('dirty')`);
    T.key('s', ['control']);
    await T.until('the refusal is said above Save', `document.querySelector(${JSON.stringify(`${PAGE} .fv-said-line`)})?.textContent === 'Not saved: Its name must be review-notes, the name of its folder.'`);
    assert.equal(fs.readFileSync(path.join(SKD, 'aisloth/skills/review-notes/SKILL.md'), 'utf8'), REVIEW, 'nothing written');
    const changed = `${REVIEW}- Then the plan.\n`;
    await write(changed);
    T.key('s', ['control']);
    await T.until('saved: the preview shows the new line', `!document.querySelector(${JSON.stringify(BOX)}) && [...document.querySelectorAll(${JSON.stringify(`${PAGE} .fv-md li`)})].some((l) => l.textContent === 'Then the plan.')`);
    assert.equal(fs.readFileSync(path.join(SKD, 'aisloth/skills/review-notes/SKILL.md'), 'utf8'), changed);
    assert.deepEqual(await T.js(`return [document.querySelector('#status').textContent.includes('review-notes'), document.querySelector(${JSON.stringify(TAB)}).classList.contains('dirty')]`),
      [false, false], 'a plain save pops nothing up: the tab\'s dot going says it');
  });

  step('W19 the + of the user\'s own section asks a name: a bad one is refused in words, a good one is made and opens to be written', async () => {
    await T.click('#side-scroll [data-skill-new]');
    const INPUT = '#side-scroll .skill-naming input';
    await T.until('the name box has the keys', `document.activeElement?.matches(${JSON.stringify(INPUT)})`);
    await T.js(`document.querySelector(${JSON.stringify(INPUT)}).value = 'Bad Name'; return 1`);
    T.key('Enter');
    await T.until('refused in words', `document.querySelector('#side-scroll .skill-problem')?.textContent === "A skill's name is 1 to 64 small letters, digits and dashes, starting with a letter or digit."`);
    assert.equal(await T.js(`return document.querySelector(${JSON.stringify(INPUT)}).value`), 'Bad Name', 'what was typed stays to be corrected');
    await T.js(`const i = document.querySelector(${JSON.stringify(INPUT)}); i.value = 'w19-new'; i.focus(); return 1`);
    T.key('Enter');
    await T.until('made and opened with its text in the box', `document.querySelector(${JSON.stringify(TAB)})?.dataset.key === 'skill:aisloth:w19-new' && ${T.writer(PAGE)}?.getValue().startsWith('---\\nname: w19-new\\n')`);
    assert.equal(fs.existsSync(path.join(SKD, 'aisloth/skills/w19-new/SKILL.md')), true);
    assert.deepEqual(await rows('skills:aisloth'), ['review-notes', 'w19-new']);
    await T.click(ACT('skill-more'));
    await T.until('the ⋮ menu', `!!document.querySelector(${JSON.stringify(MENU_ROW('skill-revert'))})`);
    await T.click(MENU_ROW('skill-revert'));
    await T.until('Cancel shows the preview', `!document.querySelector(${JSON.stringify(`${PAGE} .monaco-editor`)}) && !!document.querySelector(${JSON.stringify(`${PAGE} .fv-md`)})`);
  });

  step('W19 Import\'s From Claude Code opens Settings › Import, listing what this device has', async () => {
    put(path.join(HOME, 'skills/graphify/SKILL.md'), '---\nname: graphify\ndescription: Draws a graph.\n---\n');
    await T.click('#skills-import-open');
    await T.click('[role=menu][aria-label="Import skills"]:not([inert]) [data-value="claude"]');
    await T.until('Settings shows the import page with the device\'s skill', `Settings.page() === 'import' && !!document.querySelector('[data-import-group="skills"] [data-import-item="graphify"]')`);
  });

  step('W19 Remove asks first; yes moves it out of what sessions load', async () => {
    await openSkill('aisloth:review-notes');
    await T.click(ACT('skill-edit'));
    await T.until('editing', `!!document.querySelector(${JSON.stringify(ACT('skill-more'))})`);
    await T.click(ACT('skill-more'));
    await T.until('the ⋮ menu offers Remove', `!!document.querySelector(${JSON.stringify(MENU_ROW('skill-remove'))})`);
    await T.click(MENU_ROW('skill-remove'));
    await T.until('asks first, in a dialog', `document.querySelector('dialog[open] h2')?.textContent === 'Remove aisloth:review-notes?'`);
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('dialog[open] button')].map((b) => b.textContent)`), ['Cancel', 'Yes, remove']);
    assert.equal(fs.existsSync(path.join(SKD, 'aisloth/skills/review-notes/SKILL.md')), true, 'nothing removed before the yes');
    await T.js(`[...document.querySelectorAll('dialog[open] button')].find((b) => b.textContent === 'Yes, remove').click(); return 1`);
    await T.until('removed: its tab and row are gone', `!document.querySelector(${JSON.stringify(ROW('aisloth:review-notes'))}) && !document.querySelector('.doc-tab[data-key="skill:aisloth:review-notes"]')`);
    assert.deepEqual([fs.existsSync(path.join(SKD, 'aisloth/skills/review-notes')), fs.existsSync(path.join(SKD, '.prev/aisloth/review-notes/SKILL.md'))], [false, true], 'moved to .prev');
  });

  step('W19 every heading in Skills stays on one line, with its count whole, in a narrow side bar', async () => {
    await T.openTab('skills');
    await T.until('the bundled skills', `!!document.querySelector('.group[data-group="bundled"] .skill-readonly')?.getClientRects().length`, 15000);
    await T.shot('w19-open');
    await T.js(`document.querySelectorAll('#side-scroll .fold[aria-expanded="true"]').forEach((f) => f.click()); return 1`);
    await T.until('the count beside the folded name', `document.querySelector('.group[data-group="bundled"] .fold-sum').getClientRects().length > 0`);
    const broken = await T.js(`return [...document.querySelectorAll('#side-scroll .fold')].filter((f) => f.getClientRects().length).filter((f) => {
      const name = f.querySelector('.fold-name'), sum = f.querySelector('.fold-sum'); return name.offsetHeight > 20 || name.scrollWidth > name.clientWidth || sum.scrollWidth > sum.offsetWidth || sum.getBoundingClientRect().right > f.getBoundingClientRect().right + 1; }).map((f) => f.textContent)`);
    assert.deepEqual(broken, []);
    await T.shot('w19-headings');
  });
};
