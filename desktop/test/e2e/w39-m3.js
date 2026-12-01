// W39: the M3 pieces in place of hand-made ones: the mode dialog, a success said in the status bar, and the settings scope
// switch as a connected button group.
const { clipboard } = require('electron');

module.exports = (step, T) => {
  const { assert } = T;
  // a colour role as it resolves beside the element, so a scoped theme counts
  const ROLE = `const role = (el, n) => { const p = el.parentElement.appendChild(document.createElement('i')); p.style.color = 'var(--color-' + n + ')'; const c = getComputedStyle(p).color; p.remove(); return c; };`;

  step('W39 the mode dialog is the house M3 dialog: an icon and headline, the levels as radios, a text Cancel and one filled confirm; Escape closes it', async () => {
    await T.openTab('chat');
    await T.click('#mode-chip');
    await T.until('the dialog', `!document.querySelector('#mode').hidden && !!document.querySelector('#mode-box [data-mode="cancel"]')`);
    assert.deepEqual(await T.js(`const box = document.querySelector('#mode-box'), h2 = box.querySelector('h2'), cancel = box.querySelector('[data-mode="cancel"]'), use = box.querySelector('.ap-buttons button:last-child');
      return [parseFloat(getComputedStyle(box).borderTopLeftRadius), h2.previousElementSibling?.textContent, h2.textContent, [...box.querySelectorAll('.mode-level')].map((l) => l.textContent),
        [cancel.dataset.variant, cancel.textContent], use.dataset.variant, !!box.querySelector('.dlg-x'), box.querySelector('input:checked') === document.activeElement]`),
    [28, 'tune', 'How much the team does by itself', ['Hands on', 'Moderate', 'Vibe frenzy'], ['text', 'Cancel'], 'filled', false, true]);
    await T.click('#mode-box .mode-level:nth-child(3)');
    await T.until('the confirm names the pick', `document.querySelector('#mode-box .ap-buttons button:last-child').textContent === 'I accept: use Vibe frenzy'`);
    await T.shot('w39-mode-dialog');
    T.key('Escape');
    await T.until('Escape closes it', `document.querySelector('#mode').hidden && !document.querySelector('#mode-box')`);
  });

  step('W39 a copy is silent; news says so in the status bar, never in a toast, and it goes by itself', async () => {
    await T.js(`Settings.open('team')`);  // Ctrl+, opens the page shown last, which an earlier part may have changed
    await T.until('the Team page', `!document.querySelector('#view-settings').hidden && !!document.querySelector('[data-row="manage"]')`);
    await T.click('[data-row="manage"]');
    await T.until('its manage row open', `!!document.querySelector('[data-preset="json"]')`);
    await clipboard.writeText('');
    await T.js(`status('')`);  // what an earlier part said goes first
    await T.click('[data-preset="json"]');
    await T.until('the preset on the clipboard', async () => (await clipboard.readText()).startsWith('{'), 3000);
    assert.equal(await T.js(`return document.querySelector('#status').textContent`), '', 'the copy says nothing');
    await T.js(`status('Removed the preset w39.', 'ok')`);
    assert.deepEqual(await T.js(`const s = document.querySelector('#status'), r = s.getBoundingClientRect(), bar = document.querySelector('#statusbar').getBoundingClientRect();
      return [s.textContent, r.width > 0, r.top >= bar.top && r.bottom <= bar.bottom, !document.querySelector('#snackbar')]`),
    ['Removed the preset w39.', true, true, true], 'one line inside the status bar, no toast');
    await T.shot('w39-status');
    await T.until('it goes by itself', `document.querySelector('#status').textContent === ''`, 5000);
  });

  step('W39 Every task or This task only: an M3 connected button group, the pick filled in primary with a check; a click moves it', async () => {
    await T.js(`Settings.open()`);  // the part may start here, without the step before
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
