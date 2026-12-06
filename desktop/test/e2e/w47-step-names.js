const assert = require('node:assert/strict');
const { ipcMain } = require('electron');

function fakeBridge(T, answer) {
  const real = ipcMain._invokeHandlers.get('bridge');
  T.wc.ipc.removeHandler('bridge');
  T.wc.ipc.handle('bridge', async (e, cmd, args) => answer(cmd, args, () => real(e, cmd, args)) ?? real(e, cmd, args));
  return () => { T.wc.ipc.removeHandler('bridge'); T.wc.ipc.handle('bridge', real); };
}

module.exports = (step, T) => {
  step('W47 Settings › Steps names a "step:<id>" trigger in words, never "undefined" (fake settings_get)', async () => {
    const restore = fakeBridge(T, (cmd, args, real) => (cmd === 'settings_get' ? real().then((d) => {
      for (const p of d.presets) p.steps = [{ name: 'Brainstorm', when: 'start' }, { name: 'Plan', when: 'step:plan' }];
      return d;
    }) : undefined));
    try {
      await T.js(`Settings.open('steps')`);
      await T.until('the steps page', `document.querySelectorAll('#view-settings [data-row] .st-v').length === 2`);
      assert.deepEqual(await T.js(`return [...document.querySelectorAll('#view-settings [data-row] .st-v')].map((x) => x.textContent)`), ['From the start', 'When the Plan step starts']);
      await T.click('#view-settings [data-row="1"]');
      await T.until('its editor', `!!document.querySelector('#view-settings .st-edit')`);
      assert.equal(await T.js(`return document.querySelector('#view-settings .st-edit').textContent.includes('undefined')`), false, 'the dropdown shows words too');
      await T.shot('w47-steps-words');
    } finally { restore(); }
  });

  step('W47 Settings › Team stays, marked "Not in use" beside its title and beside Team in the page list', async () => {
    await T.js(`Settings.open('team')`);
    await T.until('the Team page', `document.querySelector('#view-settings h1')?.textContent.startsWith('Team')`);
    assert.deepEqual(await T.js(`return [document.querySelector('#view-settings h1 [data-not-in-use]')?.textContent, [...document.querySelectorAll('#side-settings [data-not-in-use]')].map((b) => b.closest('[role="option"], li, button')?.textContent)]`),
      ['Not in use', ['groupsTeamNot in use']]);
    await T.shot('w47-team-not-in-use');
    await T.js(`closeTab('settings')`);
  });

  step('W47 the stopped bar: hidden while a step session works; named "ai_sloth"; its tick and cross take the bar\'s own colour', async () => {
    await T.until('a task open, so the bar can paint', '!!S.st', 15000);
    const r = await T.js(`const was = S.team, ask = S.restartAsk;
      const team = (step) => ({ ok: true, team: { coordinator: { state: 'stopped', label: 'ai_sloth', step: null }, step2: { state: step, label: 'Plan', step: 'plan' } } });
      try {
        S.team = team('working'); paintTop();
        const hidden = !document.querySelector('#alerts .alert-red');
        S.team = team('idle'); paintTop();
        const words = document.querySelector('#alerts .alert-red')?.textContent.split('.')[0];
        S.restartAsk = { role: 'coordinator' }; paintTop();
        const bar = document.querySelector('#alerts .alert-red'), [yes, no] = bar.querySelectorAll('.icon-btn'), colour = (el) => getComputedStyle(el).color;
        return [hidden, words, bar.textContent.startsWith('Restart ai_sloth? It keeps its history.'), yes.getAttribute('aria-label'), colour(yes) === colour(bar), colour(no) === colour(bar)];
      } finally { S.team = was; S.restartAsk = ask; paintTop(); }`);
    assert.deepEqual(r, [true, '■ ai_sloth is stopped', true, 'Yes, restart ai_sloth', true, true]);
  });

  step('W47 a step session is named after its step: the working line, its terminal tab name, and the step it opens (team rows with label and step)', async () => {
    assert.deepEqual(await T.js(`const was = S.team;
      S.team = { ok: true, team: { coordinator: { state: 'idle', label: 'ai_sloth', step: null }, step2: { state: 'working', label: 'Plan', step: 'plan' } } };
      paintNow();
      const out = [document.querySelector('#working-text').textContent, roleName('coordinator'), roleName('step2'), stepRole('plan'), roleName('builder')];
      S.team = was; paintNow();
      return out`), ['Plan is working', 'ai_sloth', 'Plan', 'step2', 'Builder']);
  });

  step('W47 "Waiting for you" on a question with no answer box (step sessions) lights the question and puts the cursor in the message box, saying what it answers', async () => {
    assert.deepEqual(await T.js(`const head = h('div', { class: 'item', 'data-w47': '', text: 'Question 7: which page?' }); $('#items').append(head);
      S.rows.push({ key: 'w47', head, it: { q: 7 } });
      const was = S.st; S.st = { ...was, waiting: [7], asks: {} };
      try { waitingItems().find((w) => w.key === 'Q7').go(); } finally { S.st = was; }
      return [head.classList.contains('lit'), document.activeElement.id, $('#msg').placeholder]`), [true, 'msg', 'Your answer to question 7']);
    await T.js(`$('#msg').blur(); S.rows = S.rows.filter((r) => r.key !== 'w47'); document.querySelector('[data-w47]').remove()`);
    assert.notEqual(await T.js(`return $('#msg').placeholder`), 'Your answer to question 7', 'the usual words come back when the box loses focus');
  });
};
