const { clipboard } = require('electron');

module.exports = (step, T) => {
  const { assert } = T;
  const ROLE = `const role = (el, n) => { const p = el.parentElement.appendChild(document.createElement('i')); p.style.color = 'var(--color-' + n + ')'; const c = getComputedStyle(p).color; p.remove(); return c; };`;

  step('W39 a copy is silent; news says so in the status bar, never in a toast, and it goes by itself', async () => {
    await clipboard.writeText('');
    await T.js(`status('')`);
    await T.js(`api.copy('{"w39": true}')`);
    await T.until('the text on the clipboard', async () => (await clipboard.readText()).startsWith('{'), 3000);
    assert.equal(await T.js(`return document.querySelector('#status').textContent`), '', 'the copy says nothing');
    await T.js(`status('Removed the preset w39.', 'ok')`);
    assert.deepEqual(await T.js(`const s = document.querySelector('#status'), r = s.getBoundingClientRect(), bar = document.querySelector('#statusbar').getBoundingClientRect();
      return [s.title, r.width > 0, r.top >= bar.top && r.bottom <= bar.bottom, !document.querySelector('#snackbar')]`),
    ['Removed the preset w39.', true, true, true], 'one line inside the status bar, no toast');
    await T.shot('w39-status');
    await T.until('it goes by itself', `document.querySelector('#status').textContent === ''`, 5000);
  });

  step('W39 Every task or This task only: an M3 connected button group, the pick filled in primary with a check; a click moves it', async () => {
    await T.js(`Settings.open()`);
    await T.until('the Settings menu', `!!document.querySelector('#side-settings [data-id="part"]')?.offsetParent`);
    await T.click('#side-settings [data-id="part"]');
    await T.until('the switch', `!!document.querySelector('.st-scope [role=radiogroup] [data-id="task"]')`);
    const look = () => T.js(`${ROLE} return [...document.querySelectorAll('.st-scope [role=radio]')].map((b) => { const on = b.getAttribute('aria-checked') === 'true', st = getComputedStyle(b);
      return [b.dataset.id, on, b.offsetHeight, st.backgroundColor === role(b, on ? 'primary' : 'primary-container'), st.color === role(b, on ? 'on-primary' : 'on-primary-container'), !!b.querySelector('.icon')?.offsetWidth]; })`);
    assert.deepEqual(await look(), [['all', true, 32, true, true, true], ['task', false, 32, true, true, false]]);
    await T.click('.st-scope [data-id="task"]');
    await T.until('this task only', `document.querySelector('.st-scope [data-id="task"]')?.getAttribute('aria-checked') === 'true' && !!document.querySelector('.st-scope .st-hint')`);
    await T.shot('w39-scope');
    assert.deepEqual(await look(), [['all', false, 32, true, true, false], ['task', true, 32, true, true, true]]);
    await T.click('.st-scope [data-id="all"]');
    await T.until('every task again', `document.querySelector('.st-scope [data-id="all"]')?.getAttribute('aria-checked') === 'true'`);
    await T.openTab('chat');
  });
};
