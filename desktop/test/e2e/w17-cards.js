// W17: the approach card (how one point is built) and the deviation card (the build differs from it), as the user
// sees and answers them. The cards are issued by the engine (cards.py kinds approach and deviation).
const SETTLE = 800;

module.exports = (step, T) => {
  const { fx, assert, sleep, fs, path, newCard, statusIs, lastCall } = T;
  const chip = `document.querySelector('#mode-chip').textContent`;
  const buttons = `[...document.querySelectorAll('#card .ap-buttons button')].map((b) => b.textContent)`;
  const answers = () => fx.rows('card-answers.jsonl');
  const coordinator = `${fx.issue}-coordinator`;
  const issue = (spec) => {
    try { return newCard(spec); } catch (e) {
      return assert.fail(`the engine does not issue ${spec.kind} cards yet: skill/scripts/cards.py needs the kind "${spec.kind}" (it said: ${String(e.stdout || e.message).trim()})`);
    }
  };
  const planVersion = () => Number(/^version: (\d+)/m.exec(fs.readFileSync(path.join(fx.g, 'plan.md'), 'utf8'))[1]);
  const approach = (title, test_data) => ({ type: 'approval', kind: 'approach', title, why: 'Nothing is edited before you approve how', scope: 'main issue',
    what_will_happen: ['The builder edits app/reminders.js in the steps below'], what_else_changes: [], after_approve_you_will_be_asked: [],
    exact: { plan_version: planVersion(), point: 1, rows: [1],
      steps: [{ step: 1, what: 'Read the current technicians', how: 'reminders.js calls currentTechnicians(job)' },
        { step: 2, what: 'Name all of them in the email', how: 'reminders.js joins their names with a comma' },
        { step: 3, what: 'Fall back when there is none', how: "reminders.js says 'your technician'" }],
      files: [{ repo: '.', path: 'app/reminders.js', change: 'edit', why: 'builds the reminder email', step: [1, 2, 3] }],
      commands: [{ cmd: 'curl -X POST http://localhost:4100/jobs', where: 'the task\'s own server', effect: 'write', count: 1, ids_saved_to: 'notes/tester.md' }],
      systems: [{ name: 'MySQL reminders @127.0.0.1:3306', shared_with: 'nobody', access: 'read and write' }],
      constants: 'none', data_changed: ['1 test job is created'], data_deleted: ['none'], ...(test_data ? { test_data } : {}),
      undo: 'git restore app/reminders.js; the test job stays',
      check: [1, 2, 3].map((n) => ({ case: `step ${n}`, input: 'a job with two technicians', expected: 'both names in the email' })),
      effort: 'S: one file, three small changes', blast_radius: 'customers: reminder emails only', untouched: 'text messages and the calendar' } });

  step('the engine\'s model checks reach the test\'s stand-in only: a new card\'s rule notes come from it, never from a real model', async () => {
    const log = process.env.MODEL_STUB_LOG, calls = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean) : []);
    const before = calls().length;
    const a = issue(approach('Point 9: a card only for the model check'));
    const notes = JSON.parse(fs.readFileSync(path.join(fx.g, 'cards', `${a.id}.v1.rules.json`), 'utf8'));
    assert.equal(calls().length - before, Object.keys(notes.models).length, 'every model the engine asked was the stand-in');
    assert.ok(Object.keys(notes.models).length >= 1 && Object.values(notes.models).every((m) => m.ok), 'the stand-in answered for each model');
    assert.deepEqual(notes.items, [], 'the stand-in finds nothing');
    await sleep(SETTLE);
    assert.equal((await T.call('card_answer', { id: a.id, version: 1, hash: a.hash, choice: 'reject' })).ok, true, 'the card is put away');
  });

  step('W17 an approach card shows how the point is built, step by step; no Approve always in Vibe frenzy; Approve answers the whole card', async () => {
    fs.writeFileSync(path.join(fx.g, 'group.json'), JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(fx.g, 'group.json'))), front: 'ai_sloth' }));
    await T.click('#mode-chip');
    await T.click('#mode-box input[value="vibe"]');
    await T.click('#mode-box [data-mode="vibe"]');
    await T.until('Vibe frenzy shows in the footer', `${chip} === 'VIBE FRENZY'`);
    const a = issue(approach('Point 1: how the reminder names the technicians'));
    await T.until('the approach card is pinned above the input', `document.querySelector('#card .title')?.textContent === 'Point 1: how the reminder names the technicians' && !document.querySelector('#card').hidden`);
    const shown = await T.text('#card');
    for (const words of ['Steps: what is done and how', 'Read the current technicians', 'reminders.js calls currentTechnicians(job)', 'Files touched', 'app/reminders.js',
      'Tools and commands', 'curl -X POST http://localhost:4100/jobs', 'Systems', 'MySQL reminders @127.0.0.1:3306', 'Data changed', '1 test job is created',
      'Data deleted', 'Undo', 'git restore app/reminders.js', 'How the code is confirmed', 'both names in the email', 'Effort', 'S: one file', 'Blast radius',
      'customers: reminder emails only', 'Untouched', 'text messages and the calendar']) assert.ok(shown.includes(words), `the card shows "${words}"`);
    assert.equal(await T.js(`return [...document.querySelectorAll('#card .kv')].find((k) => k.firstChild.textContent === 'Test data')?.lastChild.textContent`), 'keep',
      'test data the card does not mention is kept');
    assert.deepEqual(await T.js(`return ${buttons}`), ['Approve', 'Answer each step', 'Change', 'Reject'], 'no Approve always on an approach card, in Vibe frenzy too');
    assert.equal(await T.js(`return document.querySelectorAll('#card .ap-decide').length`), 0, 'folded, the steps have no tick or cross');
    const buttonsShow = `(() => { const c = document.querySelector('#card').getBoundingClientRect(), b = document.querySelector('#card .ap-body');
      return [b.scrollHeight > b.clientHeight, [...document.querySelectorAll('#card .ap-buttons button')].every((x) => { const r = x.getBoundingClientRect(); return r.top >= c.top && r.bottom <= c.bottom; })]; })()`;
    for (const [w, h] of [[1600, 1000], [1100, 800]]) {
      await T.size(w, h);
      const [scrolls, show] = await T.js(`return ${buttonsShow}`);
      assert.ok(show && (scrolls || w > 1100), `at ${w}x${h} the card's words scroll (${scrolls}) and its buttons show without a scroll (${show})`);
      await T.shot(`w17-approach-collapsed-${w}`); await T.js(`document.querySelector('#card .ap-body').scrollTop = 1e6; return 1`); await T.shot(`w17-approach-collapsed-${w}-end`);
    }
    await T.size(1600, 1000);
    await sleep(SETTLE);
    await T.click('#card [data-step="approve"]');
    await statusIs('approved', '✓ Approved: Point 1: how the reminder names the technicians.');
    const r = answers().at(-1);
    assert.deepEqual([r.id, r.choice, r.by, r.steps], [a.id, 'approve', 'window', undefined]);
    assert.deepEqual(lastCall(), ['send', coordinator, `[from the user, card ${a.id} version 1 (approach)] Approve`]);
  });

  step('W17 an approach card opened step by step: one step rejected with its cross, Send decisions records every step', async () => {
    const a = issue(approach('Point 2: how the names are looked up', 'keep'));
    await T.until('the second approach card is pinned', `document.querySelector('#card .title')?.textContent === 'Point 2: how the names are looked up'`);
    await T.click('#card [data-step="steps"]');
    await T.until('each step has its tick and cross', `document.querySelectorAll('#card .ap-decide').length === 3`);
    assert.deepEqual(await T.js(`return [${buttons}, [...document.querySelectorAll('#card tr[data-step-id]')].map((r) => [r.dataset.stepId, ...[...r.querySelectorAll('.ap-decide button')].map((b) => b.getAttribute('aria-label') + ':' + b.getAttribute('aria-pressed'))])]`),
      [['Send decisions', 'Back'], [['1', 'Approve step 1:true', 'Reject step 1:false'], ['2', 'Approve step 2:true', 'Reject step 2:false'], ['3', 'Approve step 3:true', 'Reject step 3:false']]],
      'every step starts approved; the main button sends the decisions');
    await T.click('#card tr[data-step-id="2"] [data-step-answer="reject"]');
    await T.until('step 2 shows its cross picked', `document.querySelector('#card tr[data-step-id="2"] [data-step-answer="reject"]').getAttribute('aria-pressed') === 'true'`);
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('#card .ap-decide [aria-pressed="true"]')].map((b) => [b.getAttribute('aria-label'), getComputedStyle(b).color])`),
      [['Approve step 1', 'rgb(127, 191, 143)'], ['Reject step 2', 'rgb(224, 138, 122)'], ['Approve step 3', 'rgb(127, 191, 143)']], 'a picked tick is green, a picked cross red');
    for (const [w, h] of [[1600, 1000], [1100, 800]]) { await T.size(w, h); await T.shot(`w17-approach-steps-${w}`); await T.js(`document.querySelector('#card .ap-body').scrollTop = 1e6; return 1`); await T.shot(`w17-approach-steps-${w}-end`); }
    await T.size(1600, 1000);
    await T.click('#card [data-answer="steps"]');
    await statusIs('approved', '✓ Approved: Point 2: how the names are looked up.');
    const r = answers().at(-1);
    assert.deepEqual([r.id, r.choice, r.steps], [a.id, 'approve', { 1: 'approve', 2: 'reject', 3: 'approve' }]);
    assert.deepEqual(lastCall(), ['send', coordinator, `[from the user, card ${a.id} version 1 (approach)] Approve: steps 1, 3 approved; step 2 rejected, revise it before work on it starts`]);
    // the card's row in the chat, opened, shows each step's standing as the engine reads the answer
    await T.until('the answered card has its row in the chat', `[...document.querySelectorAll('#items .card-row .title')].some((t) => t.textContent === 'Point 2: how the names are looked up')`);
    await T.js(`[...document.querySelectorAll('#items .card-row')].find((r) => r.querySelector('.title').textContent === 'Point 2: how the names are looked up').querySelector('.ap-head').click(); return 1`);
    await T.until('each step shows where it stands', `[...document.querySelectorAll('#items .card-row')].find((r) => r.querySelector('.title').textContent === 'Point 2: how the names are looked up').querySelectorAll('.ap-state').length === 3`);
    assert.deepEqual(await T.js(`return [...[...document.querySelectorAll('#items .card-row')].find((r) => r.querySelector('.title').textContent === 'Point 2: how the names are looked up').querySelectorAll('.ap-state')].map((s) => s.textContent)`),
      ['✓ approved', '✗ rejected', '✓ approved']);
  });

  step('W17 a deviation card shows what differs with exactly Accept and Reject; Reject leaves the work paused', async () => {
    const d = issue({ type: 'approval', kind: 'deviation', title: 'The build differs from the approved approach', why: '2 differences found after a build step', scope: 'main issue',
      what_will_happen: ['Accept: what differs joins the approved approach, and building goes on'], what_else_changes: [], after_approve_you_will_be_asked: [],
      exact: { check: 1, approach: ['c1'], items: [
        { kind: 'file', what: 'app/names.js new, not on the approach', evidence: 'app/names.js', approach_row: 'none' },
        { kind: 'constant', what: 'the reminder lead time goes from 24 to 48 hours', evidence: 'app/reminders.js line 4', approach_row: 'step 2' }] } });
    await T.until('the deviation card is pinned', `document.querySelector('#card .title')?.textContent === 'The build differs from the approved approach'`);
    const shown = await T.text('#card');
    for (const words of ['What differs from the approved approach', 'Kind', 'What', 'Evidence', 'Approach row', 'app/names.js new, not on the approach',
      'the reminder lead time goes from 24 to 48 hours', 'app/reminders.js line 4', 'step 2']) assert.ok(shown.includes(words), `the card shows "${words}"`);
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('#card button')].map((b) => b.textContent)`), ['Accept', 'Reject'], 'exactly two buttons, in Vibe frenzy too');
    for (const [w, h] of [[1600, 1000], [1100, 800]]) { await T.size(w, h); await T.shot(`w17-deviation-${w}`); }
    await T.size(1600, 1000);
    await sleep(SETTLE);
    await T.click('#card [data-answer="reject"]');
    await statusIs('rejected', '✓ Rejected: The build differs from the approved approach. The builder is asked to put back the files listed; the work stays paused.');
    assert.deepEqual([answers().at(-1).id, answers().at(-1).choice], [d.id, 'reject']);
    assert.deepEqual(lastCall(), ['send', coordinator, `[from the user, card ${d.id} version 1 (deviation)] Reject`]);
    await T.click('#mode-chip');
    await T.click('#mode-box input[value="hands"]');
    await T.click('#mode-box [data-mode="hands"]');
    await T.until('hands on again', `${chip} === 'HANDS-ON'`);
  });
};
