const { execFileSync } = require('node:child_process');

module.exports = (step, T) => {
  const { assert, fx, fs, path } = T;
  const SCRIPTS = path.join(process.env.CLAUDE_GROUP_SKILL || path.join(__dirname, '../../../skill'), 'scripts');
  const MINE = path.join(fx.root, 'steps'), NP = path.join(fx.root, 'notepads'), MAP = path.join(NP, 'steps.json'), V = '#view-settings';
  const OURS = ['Planning guidelines.md', 'Code guidelines.md'].filter((n) => !fs.existsSync(path.join(NP, n)));
  const names = (stepId) => execFileSync('python3', [path.join(SCRIPTS, 'rules.py'), 'names', stepId], { encoding: 'utf8', env: process.env });
  const tag = (id) => T.js(`return document.querySelector('${V} [data-step="${id}"]')?.dataset.tag ?? null`);
  const typeIn = (sel, value) => T.js(`const el = document.querySelector(${JSON.stringify(sel)}); el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('input', { bubbles: true })); return 1`);
  const pickMenu = async (value) => {
    await T.until(`the menu row ${value}`, `!!document.querySelector('[role=menu] [data-value="${value}"]')`);
    await T.click(`[role=menu] [data-value="${value}"]`);
  };
  const whole = (sel) => T.js(`return [...document.querySelectorAll(${JSON.stringify(sel)})].map((b) => { b.scrollIntoView({ block: 'nearest' }); const r = b.getBoundingClientRect();
    return [b.dataset.step || b.dataset.addChip || b.getAttribute('aria-label') || b.textContent.trim(), r.width > 0 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && b.scrollWidth <= b.clientWidth + 1]; })`);
  const allWhole = async (sel, what) => {
    const got = await whole(sel);
    assert.ok(got.length > 0, `${what}: there are some`);
    assert.deepEqual(got.filter(([, ok]) => !ok), [], `${what}: each one on screen and not cut off`);
  };
  const confirm = async (label) => {
    await T.until('a dialog asks first', `!!document.querySelector('dialog[open]')`);
    await allWhole('dialog[open] button', 'the dialog buttons');
    await T.js(`[...document.querySelectorAll('dialog[open] button')].find((b) => b.textContent === ${JSON.stringify(label)}).click(); return 1`);
  };
  const openSteps = async () => {
    await T.js(`await Settings.open('steps'); return 1`);
    await T.until('the step list', `document.querySelectorAll('${V} [data-step]').length >= 9`, 15000);
  };

  step('W64 Settings › Steps: every step with its tag; a new step with a skill, a guideline and its own words saves, and the task\'s + offers it as a session type', async () => {
    fs.mkdirSync(NP, { recursive: true });
    for (const n of OURS) fs.writeFileSync(path.join(NP, n), `# ${n.slice(0, -3)}\n\n- G1 Name each part.\n`);
    assert.equal((await T.call('guideline_steps_set', { name: 'Planning guidelines.md', steps: ['plan'] })).ok, true);
    const skill = (await T.call('steps_catalog', {})).skills[0];
    assert.ok(skill, 'some skill is installed');
    await openSteps();
    assert.deepEqual([await tag('plan'), await tag('review'), await tag('test')], ['Shipped', 'Shipped', 'Shipped']);
    assert.deepEqual(await T.js(`return ['plan', 'test'].map((id) => document.querySelector('${V} [data-step="' + id + '"]').textContent)`),
      ['PlanOpus · Medium effort', 'TestSonnet · Medium effort'], 'shipped is the normal state: no badge; the model in words');
    await allWhole(`${V} [data-step], ${V} [data-add="step"]`, 'the step rows and Add a step');
    await T.js(`document.querySelector('${V} [data-step]').scrollIntoView({ block: 'start' }); return 1`);
    await T.shot('w64-step-list');
    await T.click(`${V} [data-add="step"]`);
    const ed = `${V} [data-step-editor="new"]`;
    await T.until('the new step\'s editor', `!!document.querySelector('${ed}')`);
    await typeIn(`${ed} [data-field="name"] input`, 'Security check');
    await typeIn(`${ed} [data-field="goal"] textarea`, 'No secret leaves in the diff.');
    await typeIn(`${ed} [data-field="instruction"] textarea`, 'Look for secrets in the diff.');
    await typeIn(`${ed} [data-field="custom"] textarea`, 'Name each file you read.');
    await T.click(`${ed} [data-add-chip="skills"]`);
    await pickMenu(skill);
    await T.click(`${ed} [data-add-chip="guidelines"]`);
    await pickMenu('Planning guidelines.md');
    await T.until('the skill and the guideline as chips; Code guidelines locked as every step', `!!document.querySelector('${ed} [data-chips="skills"] [data-chip="${skill}"]')
      && !!document.querySelector('${ed} [data-chip="Planning guidelines.md"] button') && !!document.querySelector('${ed} [data-chip="Code guidelines.md"]') && !document.querySelector('${ed} [data-chip="Code guidelines.md"] button')`);
    await allWhole(`${ed} button:not([disabled])`, 'every button in the editor');
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('${V} button[data-variant="filled"]')].map((b) => b.textContent)`), ['checkSave'], 'Save is the one solid button');
    await T.js(`document.querySelector('${ed}').scrollIntoView({ block: 'start' }); return 1`);
    await T.shot('w64-step-editor');
    await T.click(`${ed} [data-step-save]`);
    await T.until('saved as Yours', `document.querySelector('${V} [data-step="security-check"]')?.dataset.tag === 'Yours' && !document.querySelector('${ed}')`, 15000);
    const file = JSON.parse(fs.readFileSync(path.join(MINE, 'security-check.json'), 'utf8'));
    assert.deepEqual([file.name, file.kind, file.skills, file.instruction, file.custom_instruction, file.made_by, file.tools],
      ['Security check', 'builder', [skill], ['Look for secrets in the diff.'], 'Name each file you read.', 'user', ['Read', 'Grep', 'Glob', 'Bash']]);
    assert.deepEqual(JSON.parse(fs.readFileSync(MAP, 'utf8')).guidelines, { 'Planning guidelines': ['plan', 'security-check'] });

    await T.js(`go('chat'); return 1`);
    await allWhole('#chat-new', 'the Sessions + button');
    await T.click('#chat-new');
    await T.until('the start dialog', `!!document.querySelector('[data-scm-dialog="chat-new"] #chat-new-type')`, 10000);
    await T.click('[data-scm-dialog="chat-new"] #chat-new-type');
    await T.until('its Type menu offers the new step as a session type', `!!document.querySelector('[role=menu] [data-value="security-check"]')`, 10000);
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('[role=menu] [role^=menuitem]')].map((m) => [m.dataset.value, m.firstChild.textContent])`),
      [['normal', 'chat'], ['brainstorm', 'lightbulb'], ['research', 'travel_explore'], ['identify', 'troubleshoot'], ['plan', 'checklist'], ['implement', 'build'], ['test', 'science'], ['review', 'rate_review'], ['write-up', 'article'], ['security-check', 'chat_bubble']],
      'Normal and the eight types in order, each with its icon, then the user\'s own step with the plain chat icon');
    await allWhole('[role=menu] [role^=menuitem]', 'the Type menu rows');
    await T.shot('w64-step-add-menu');
    await pickMenu('security-check');
    await T.until('it picks that type', `document.querySelector('#chat-new-type')?.textContent.includes('Security check')`);
    await T.js(`[...document.querySelectorAll('[data-scm-dialog="chat-new"] button')].find((b) => b.textContent === 'Cancel').click(); return 1`);
    await T.until('Cancel starts nothing', `!document.querySelector('[data-scm-dialog="chat-new"]')`);
  });

  step('W64 Settings › Steps: a shipped step edited shows Edited, then Reset to shipped brings it back', async () => {
    await openSteps();
    await T.click(`${V} [data-step="review"]`);
    const ed = `${V} [data-step-editor="review"]`;
    await T.until('the review editor', `!!document.querySelector('${ed}')`);
    await typeIn(`${ed} [data-field="custom"] textarea`, 'Check the error messages too.');
    await T.click(`${ed} [data-step-save]`);
    await T.until('Edited', `document.querySelector('${V} [data-step="review"]')?.dataset.tag === 'Edited'`, 15000);
    const kept = JSON.parse(fs.readFileSync(path.join(MINE, 'review.json'), 'utf8'));
    assert.deepEqual([kept.custom_instruction, kept.made_by, typeof kept.based_on], ['Check the error messages too.', 'user', 'string']);
    await T.click(`${V} [data-step="review"]`);
    await T.until('the editor again', `!!document.querySelector('${ed} [data-step-more]')`);
    await T.click(`${ed} [data-step-more]`);
    await pickMenu('reset');
    await confirm('Reset');
    await T.until('Shipped again', `document.querySelector('${V} [data-step="review"]')?.dataset.tag === 'Shipped'`, 15000);
    assert.equal(fs.existsSync(path.join(MINE, 'review.json')), false);
  });

  step('W64 Settings › Steps: your own type has Delete, asked first, and leaves Settings and the start dialog; a shipped type has Remove, no Delete', async () => {
    const menuValues = () => T.js(`return [...document.querySelectorAll('[role=menu] [data-value]')].map((m) => m.dataset.value)`);
    await openSteps();
    await T.click(`${V} [data-step="plan"]`);
    await T.until('the plan editor', `!!document.querySelector('${V} [data-step-editor="plan"] [data-step-more]')`);
    await T.click(`${V} [data-step-editor="plan"] [data-step-more]`);
    await T.until('its menu', `!!document.querySelector('[role=menu] [data-value]')`);
    assert.deepEqual(await menuValues(), ['remove'], 'a shipped type cannot be deleted');
    T.key('Escape');
    await T.until('the menu closed', `!document.querySelector('[role=menu]')`);
    await T.click(`${V} [data-step="security-check"]`);
    await T.until('its editor', `!!document.querySelector('${V} [data-step-editor="security-check"] [data-step-more]')`);
    await T.click(`${V} [data-step-editor="security-check"] [data-step-more]`);
    await T.until('its menu', `!!document.querySelector('[role=menu] [data-value]')`);
    assert.deepEqual(await menuValues(), ['delete'], 'your own type: Delete only');
    await allWhole('[role=menu] [role^=menuitem]', 'the Delete row');
    await T.shot('w64-user-type-delete');
    await pickMenu('delete');
    await T.until('a dialog asks first', `document.querySelector('dialog[open]')?.textContent.includes('Delete Security check?')`);
    await T.shot('w64-user-type-delete-ask');
    await confirm('Delete');
    await T.until('gone from the list', `!document.querySelector('${V} [data-step="security-check"]') && document.querySelectorAll('${V} [data-step]').length >= 9`, 15000);
    assert.deepEqual(JSON.parse(fs.readFileSync(MAP, 'utf8')).guidelines, { 'Planning guidelines': ['plan'] }, 'the type left the guideline\'s list');
    assert.ok(execFileSync('python3', [path.join(SCRIPTS, 'steps.py'), 'prompt', 'security-check'], { encoding: 'utf8', env: process.env }).includes('## Your step: Security check\n\nLook for secrets in the diff.'),
      'a running session of the type still gets its prompt');
    await T.js(`go('chat'); setLayout({ ...S.layout, activity: 'chat', sideOpen: true }); return 1`);
    await T.click('#chat-new');
    await T.until('the start dialog', `!!document.querySelector('[data-scm-dialog="chat-new"] #chat-new-type')`, 10000);
    await T.click('[data-scm-dialog="chat-new"] #chat-new-type');
    await T.until('its Type menu', `!!document.querySelector('[role=menu] [data-value="plan"]')`, 10000);
    assert.equal(await T.js(`return !!document.querySelector('[role=menu] [data-value="security-check"]')`), false, 'the start dialog no longer offers it');
    await T.key('Escape');
    await T.js(`[...document.querySelectorAll('[data-scm-dialog="chat-new"] button')].find((b) => b.textContent === 'Cancel').click(); return 1`);
    await T.until('Cancel starts nothing', `!document.querySelector('[data-scm-dialog="chat-new"]')`);
  });

  step('W64 Guidelines › Used in: Review only goes to the review and not to Implement; the new-guideline box offers it too', async () => {
    try {
      await T.openTab('code');
      await T.openTab('rules');
      await T.js(`await refreshGlobals(); showPad('global:Code guidelines.md'); return 1`);
      await T.until('the Used in chip on the guideline', `document.querySelector('[data-used-in="page"]')?.textContent.includes('Every step')`, 15000);
      await allWhole('[data-used-in="page"]', 'the Used in chip');
      await T.click('[data-used-in="page"]');
      await T.until('the menu: Every step ticked, one row per step', `document.querySelector('[role=menu] [data-value="every"]')?.getAttribute('aria-checked') === 'true' && !!document.querySelector('[role=menu] [data-value="review"]')`);
      assert.equal(await T.js(`return !!document.querySelector('[role=menu] [data-value="publish"]')`), false, 'no row for Publish: the app does it, no session reads guidelines');
      await allWhole('[role=menu] [role=menuitemradio]', 'the Used in rows');
      await T.shot('w64-used-in-menu');
      await pickMenu('review');
      await T.until('Review only, on the page and in the side bar', `document.querySelector('[data-used-in="page"]')?.textContent.includes('Used in: Review')
        && document.querySelector('[data-used-in-side="Code guidelines"]')?.textContent === 'Review'`, 15000);
      assert.ok(names('review').includes('Code guidelines') && !names('implement').includes('Code guidelines'), 'the review gets it, Implement does not');
      await T.click('[data-used-in="page"]');
      await T.until('the only step ticked cannot be unticked', `document.querySelector('[role=menu] [data-value="review"]')?.disabled === true && !document.querySelector('[role=menu] [data-value="plan"]').disabled`);
      T.key('Escape');
      await T.until('the menu closed', `!document.querySelector('[role=menu]')`);
      await T.shot('w64-used-in-side');
      await T.js(`togglePadNew(true, true); return 1`);
      await T.until('the new-guideline box offers Used in, every step by default', `document.querySelector('[data-used-in="new"]')?.textContent.includes('Every step')`);
      await allWhole('[data-used-in="new"]', 'the new box\'s Used in chip');
    } finally {
      await T.js(`togglePadNew(false); return 1`).catch(() => {});
      fs.rmSync(MAP, { force: true });
      fs.rmSync(MINE, { recursive: true, force: true });
      for (const n of OURS) fs.rmSync(path.join(NP, n), { force: true });
      await T.js(`await refreshGlobals(); return 1`).catch(() => {});
    }
  });
};
