// W19: the Skills part. The skills folder beside the test's settings file (CLAUDE_GROUP_CONFIG) holds a section per
// plugin folder, the user's own first; Claude Code's bundled skills a preset turns on are listed read only. A skill
// opens as a tab: who uses it at the top (skills.py usage), its SKILL.md as a preview, Edit and Ctrl+S to change it.
// ~/.claude is the test's own too (AI_SLOTH_CLAUDE_HOME), and so are the session histories "who uses it" reads.
module.exports = (step, T) => {
  const { fx, assert, fs, path } = T;
  const SKD = path.join(fx.root, 'skills'), HOME = process.env.AI_SLOTH_CLAUDE_HOME;
  const ACT = (id) => `.egroup.focus .group-actions [data-action="${id}"]`;
  const TAB = '.egroup.focus .doc-tab.on';
  const PAGE = '.egroup.focus .view-skill';
  const REVIEW = '---\nname: review-notes\ndescription: Read the task\'s notes before a review.\n---\n# Review notes\n\nRead the notes first.\n';
  const WHEN = 'A save or an import reaches a session when it starts or restarts.';
  const put = (f, text) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
  const shots = async (name) => { for (const [w, h] of [[1600, 1000], [1100, 800]]) { await T.size(w, h); await T.shot(`${name}-${w}`); } await T.size(1600, 1000); };
  const shownGroups = () => T.js(`return [...document.querySelectorAll('#side-scroll .group')].filter((g) => g.getClientRects().length)
    .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top).map((g) => g.dataset.group)`);
  const rows = (group) => T.js(`return [...document.querySelectorAll('#side-scroll .group[data-group="${group}"] :is([role=option], .skill-row)')].map((r) => r.querySelector('.truncate').textContent)`);
  const ROW = (full) => `#side-scroll [role=option][data-id="${full}"]`;
  const openSkillsPart = async () => { await T.openTab('steps'); await T.openTab('skills'); };
  const openSkill = async (full) => {
    await T.click(ROW(full));
    await T.until(`${full} opens with who uses it`, `document.querySelector(${JSON.stringify(TAB)})?.dataset.key === ${JSON.stringify(`skill:${full}`)} && !!document.querySelector(${JSON.stringify(`${PAGE} .skill-uses`)})`);
  };

  step('W19 the Skills part: a section per skills folder, the user\'s own first and the others A to Z, then Claude Code\'s own, read only', async () => {
    put(path.join(SKD, 'aisloth/skills/review-notes/SKILL.md'), REVIEW);
    put(path.join(SKD, 'acme/skills/lint/SKILL.md'), '---\nname: lint\ndescription: Lints.\n---\n');
    // a preset whose builder names the skill and turns on one of Claude Code's own; its build reports must name the skill
    put(path.join(fx.root, 'presets/w19team/preset.json'), JSON.stringify({ agents: [{ role: 'coordinator' }, { role: 'builder', skills: ['aisloth:review-notes', 'claude-in-chrome'] }],
      report_rules: [{ reports: ['*-build.md'], pattern: 'aisloth:review-notes', say: 'name review-notes' }] }));
    await openSkillsPart();
    await T.until('the folders are listed', `!!document.querySelector(${JSON.stringify(ROW('acme:lint'))}) && !!document.querySelector('#grp-builtin .skill-row')`, 8000);
    assert.deepEqual(await shownGroups(), ['skills:aisloth', 'skills:acme', 'skills:ponytail', 'builtin'], 'the user\'s own first, though acme comes before it A to Z');
    assert.deepEqual([await rows('skills:aisloth'), await rows('skills:acme'), await rows('skills:ponytail'), await rows('builtin')],
      [['review-notes'], ['lint'], ['ponytail'], ['claude-in-chrome']], 'one row per skill; of Claude Code\'s own only the one a preset turns on');
    assert.deepEqual(await T.js(`return [document.querySelector('#side-name').textContent, [...document.querySelectorAll('#side-scroll .group[data-group^="skills:"] .fold-name, #side-scroll .group[data-group="builtin"] .fold-name')].map((n) => n.textContent),
      [...document.querySelectorAll('#side-scroll [data-skill-new]')].map((b) => b.closest('.group').dataset.group), document.querySelector('#grp-builtin .skill-row').tagName, document.querySelector('#grp-builtin .skill-row').title,
      document.querySelector(${JSON.stringify(`${ROW('aisloth:review-notes')} .skill-roles`)})?.textContent, document.querySelector('#skills-import-open').hidden]`),
    ['Skills', ['aisloth', 'acme', 'ponytail', 'Built into Claude Code'], ['skills:aisloth'], 'DIV', 'claude-in-chrome: turned on by w19team (builder). Read only', '1 role', false],
    'only the user\'s own section has a +; a built-in skill is a plain line, not a button; Import shows at the side bar\'s title');
    await shots('w19-skills');
    await T.openTab('rules');
    assert.equal(await T.js(`return document.querySelector('#skills-import-open').getClientRects().length`), 0, 'Import belongs to the Skills part only');
    await T.openTab('skills');
  });

  step('W19 a skill opens as a tab: who uses it at the top, the restart note, then its SKILL.md as a preview', async () => {
    await openSkill('aisloth:review-notes');
    await T.until('the preview renders', `document.querySelector(${JSON.stringify(`${PAGE} .fv-md h4[data-level="1"]`)})?.textContent === 'Review notes'`);
    assert.deepEqual(await T.js(`const p = document.querySelector(${JSON.stringify(PAGE)}), u = p.querySelector('.skill-uses');
      return [document.querySelector(${JSON.stringify(TAB)}).querySelector('[data-part=label]').textContent, document.querySelector(${JSON.stringify(TAB)}).querySelector('[data-part=note]').textContent,
        p.querySelector('.skill-page').firstElementChild === u, u.getBoundingClientRect().bottom <= p.querySelector('.skill-body').getBoundingClientRect().top,
        [...u.querySelectorAll('.skill-named button')].map((b) => b.lastChild.textContent), u.querySelector('.skill-required').textContent, u.querySelector('.skill-called').textContent,
        u.querySelector('.skill-when').textContent, [...p.querySelectorAll('.skill-head h1, .skill-head p')].map((x) => x.textContent), p.querySelector('.skill-body').textContent.includes('name:'),
        document.querySelector(${JSON.stringify(ROW('aisloth:review-notes'))}).getAttribute('aria-selected')]`),
    ['review-notes', 'aisloth', true, true, ['w19team (builder)'], 'Required by w19team: *-build.md must name it', 'No session of a task here has called it yet.', WHEN,
      ['review-notes', 'Read the task\'s notes before a review.'], false, 'true'],
    'its name and folder on the tab; who uses it first, each preset a chip; the front matter as the title and the line under it, never as YAML; its row lit');
    assert.deepEqual(await T.js(`return [...document.querySelectorAll(${JSON.stringify('.egroup.focus .group-actions button')})].map((b) => b.dataset.action).filter((a) => a.startsWith('skill-'))`),
      ['skill-remove', 'skill-edit']);
    await shots('w19-skill-tab');
  });

  step('W19 Edit shows the SKILL.md\'s text; a save the engine refuses says why; Ctrl+S writes the file and the preview shows the change', async () => {
    await T.click(ACT('skill-edit'));
    const BOX = `${PAGE} textarea`;
    await T.until('the box holds the file\'s text', `document.querySelector(${JSON.stringify(BOX)})?.value === ${JSON.stringify(REVIEW)}`);
    assert.equal(await T.js(`return document.querySelector(${JSON.stringify(ACT('skill-edit'))}).getAttribute('aria-pressed')`), 'true');
    const write = (text) => T.js(`const t = document.querySelector(${JSON.stringify(BOX)}); t.value = ${JSON.stringify(text)}; t.dispatchEvent(new Event('input')); t.focus(); return 1`);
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
    assert.deepEqual(await T.js(`return [document.querySelector('#status').textContent, document.querySelector(${JSON.stringify(TAB)}).classList.contains('dirty')]`),
      [`✓ Saved aisloth:review-notes. ${WHEN}`, false]);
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
    await T.until('made and opened with its text in the box', `document.querySelector(${JSON.stringify(TAB)})?.dataset.key === 'skill:aisloth:w19-new' && document.querySelector(${JSON.stringify(`${PAGE} textarea`)})?.value.startsWith('---\\nname: w19-new\\n')`);
    assert.equal(fs.existsSync(path.join(SKD, 'aisloth/skills/w19-new/SKILL.md')), true);
    assert.deepEqual(await rows('skills:aisloth'), ['review-notes', 'w19-new']);
    await T.click(`${PAGE} .fv-foot [data-variant="quiet"]`);
    await T.until('Cancel shows the preview', `!document.querySelector(${JSON.stringify(`${PAGE} textarea`)}) && !!document.querySelector(${JSON.stringify(`${PAGE} .fv-md`)})`);
  });

  step('W19 who uses it: a session of a task here that called the skill shows with its task, role, count and last time', async () => {
    // a task of this app beside the open one, whose builder's history (where skills.py usage reads) has two calls
    const last = fx.at(-5);
    put(path.join(fx.root, 'sloth-w19use/group.json'), JSON.stringify({ front: 'ai_sloth', sessions: { builder: 'w19-builder' } }));
    put(path.join(fx.projects, '-w19', 'w19-builder.jsonl'), [fx.at(-30), last].map((at) => `${JSON.stringify({ timestamp: at, message: { content: [{ type: 'tool_use', name: 'Skill', input: { skill: 'aisloth:review-notes' } }] } })}\n`).join(''));
    try {
      await openSkill('aisloth:review-notes');
      await T.until('the call shows', `!!document.querySelector(${JSON.stringify(`${PAGE} .skill-used td`)})`);
      assert.deepEqual(await T.js(`return [[...document.querySelectorAll(${JSON.stringify(`${PAGE} .skill-used th`)})].map((c) => c.textContent), [...document.querySelectorAll(${JSON.stringify(`${PAGE} .skill-used td`)})].map((c) => c.textContent), hm(${JSON.stringify(last)})]`)
        .then(([head, cells, at]) => [head, cells.slice(0, 3), cells[3] === at && at.length > 0]), [['Task', 'Session', 'Calls', 'Last'], ['w19use', 'builder', '2'], true]);
    } finally { fs.rmSync(path.join(fx.root, 'sloth-w19use'), { recursive: true, force: true }); }
  });

  step('W19 Import from Claude Code: what it has, the usual one not here yet ticked; Import copies the ticked ones', async () => {
    put(path.join(HOME, 'skills/kickoff/SKILL.md'), '---\nname: kickoff\ndescription: Starts a session.\n---\n');
    put(path.join(HOME, 'skills/graphify/SKILL.md'), '---\nname: graphify\ndescription: Draws a graph.\n---\n');
    await T.click('#skills-import-open');
    await T.until('the list of what Claude Code has', `document.querySelectorAll('.egroup.focus .view-skill-import .import-row').length === 2`);
    assert.deepEqual(await T.js(`return [document.querySelector(${JSON.stringify(TAB)}).querySelector('[data-part=label]').textContent, [...document.querySelectorAll('.egroup.focus .import-row')].map((r) => [r.dataset.import, r.querySelector('[role=checkbox]').getAttribute('aria-checked') === 'true', r.querySelector('.import-desc').textContent]),
      document.querySelector('.egroup.focus .view-skill-import .import-foot button').lastChild.textContent, document.querySelector('.egroup.focus .view-skill-import .import-said').textContent.endsWith(${JSON.stringify(WHEN)})]`),
    ['Import from Claude Code', [['graphify', false, 'Draws a graph.'], ['kickoff', true, 'Starts a session.']], 'Import 1', true]);
    await T.click('.egroup.focus .view-skill-import .import-foot button');
    await T.until('copied: the skill is in the user\'s own section', `!!document.querySelector(${JSON.stringify(ROW('aisloth:kickoff'))})`);
    assert.equal(fs.readFileSync(path.join(SKD, 'aisloth/skills/kickoff/SKILL.md'), 'utf8'), '---\nname: kickoff\ndescription: Starts a session.\n---\n');
    assert.equal(fs.existsSync(path.join(SKD, 'aisloth/skills/graphify')), false, 'only the ticked one');
    assert.equal(await T.text('#status'), `✓ Import: copied 1 skill. ${WHEN}`);
    await T.until('the list says it is here now, its tick taken and fixed', `((r) => r?.querySelector('[data-here]')?.lastChild.textContent === 'Here' && r.querySelector('[data-here]').disabled && getComputedStyle(r.querySelector('.import-name')).opacity === '0.38' && r.querySelector('[role=checkbox]:disabled')?.getAttribute('aria-checked') === 'true')
      ([...document.querySelectorAll('.egroup.focus .import-row')].find((x) => x.dataset.import === 'kickoff'))`);
  });

  step('W19 Remove asks first, and its yes names the presets that still name the skill; yes moves it out of what sessions load', async () => {
    await openSkill('aisloth:review-notes');
    await T.click(ACT('skill-remove'));
    await T.until('asks first', `!!document.querySelector(${JSON.stringify(ACT('skill-remove-yes'))}) && !document.querySelector(${JSON.stringify(ACT('skill-remove'))})`);
    assert.deepEqual(await T.js(`return [document.querySelector(${JSON.stringify(`${PAGE} .skill-asking`)}).textContent, document.querySelector(${JSON.stringify(ACT('skill-remove-yes'))}).title]`),
      ['Remove aisloth:review-notes? Still named by w19team (builder): those sessions start without it.', 'Yes, remove it: still named by w19team (builder)']);
    assert.equal(fs.existsSync(path.join(SKD, 'aisloth/skills/review-notes/SKILL.md')), true, 'nothing removed before the yes');
    await T.click(ACT('skill-remove-yes'));
    await T.until('removed: its tab and row are gone', `!document.querySelector(${JSON.stringify(ROW('aisloth:review-notes'))}) && !document.querySelector('.doc-tab[data-key="skill:aisloth:review-notes"]')`);
    assert.deepEqual([fs.existsSync(path.join(SKD, 'aisloth/skills/review-notes')), fs.existsSync(path.join(SKD, '.prev/aisloth/review-notes/SKILL.md'))], [false, true], 'moved to .prev');
  });
};
