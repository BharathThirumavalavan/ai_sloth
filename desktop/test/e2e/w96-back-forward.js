const assert = require('node:assert/strict');

const HEAD = '#view-settings h1';
const BUTTONS = `['trail-back', 'trail-forward'].map((id) => document.getElementById(id).disabled)`;

module.exports = (step, T) => {
  const page = (title) => T.until(`the ${title} page`, `S.view === 'settings' && document.querySelector('${HEAD}')?.textContent === '${title}'`);

  const dictionary = () => T.until('the dictionary', `activeTab()?.kind === 'dictionary'`);
  const openDictionary = async () => { await T.js(`openTab({ kind: 'dictionary', key: 'dictionary' })`); await dictionary(); };
  const menu = (id) => T.js(`document.querySelector('#side-settings [data-id="${id}"]').click()`);
  const closeAll = async () => {
    await T.js(`for (const id of Layout.order(S.layout)) for (const tab of [...Layout.group(S.layout, id).tabs]) closeTab(tab.key, id)`);
    await T.until('nothing open', `!activeTab()`);
  };

  step('W96 Back and Forward in the title bar go between tabs, by click, by alt+left and alt+right and by a mouse\'s side buttons; Settings is one stop, on the page left open; a new tab ends the way forward', async () => {
    await closeAll();
    await T.js('Trail.forget()');
    await openDictionary();
    await T.js(`await Settings.open('connections')`);
    await page('Connections');
    await T.click('[data-additions-import]');
    await page('Import');
    assert.deepEqual(await T.js(`return ${BUTTONS}`), [false, true], 'Back on, Forward off');
    await T.shot('w96-back-forward');
    await T.click('#trail-back');
    await dictionary();
    await T.click('#trail-forward');
    await page('Import');
    await T.key('Left', ['alt']);
    await dictionary();
    await T.js(`dispatchEvent(new MouseEvent('mouseup', { button: 4 }))`);
    await page('Import');
    await T.js(`closeTab('dictionary', Layout.groupOf(S.layout, 'dictionary').id)`);
    await T.click('#trail-back');
    await dictionary();
    await closeAll();
    await T.js(`Trail.forget(); await Settings.open('connections')`);
    await page('Connections');
    await T.click('#trail-back');
    await T.until('with nothing before, Settings closes and its side list is gone', `!activeTab() && S.layout.activity !== 'settings'`);
  });

  step('W96 the Back arrow beside the word Settings goes only through Settings pages, ends on the first one, and never leaves Settings', async () => {
    const BACK = '#side-settings [data-settings-back]', off = () => T.js(`return document.querySelector('${BACK}').disabled`);
    await openDictionary();
    await T.js(`await Settings.open('connections')`);
    await page('Connections');
    await T.click('[data-additions-import]');
    await page('Import');
    await menu('appearance');
    await page('Appearance');
    await T.shot('w96-settings-back');
    const fill = () => T.js(`return getComputedStyle(document.querySelector('${BACK}')).backgroundColor`), usable = await fill();
    for (const title of ['Import', 'Connections', 'Human intervention']) {
      assert.equal(await off(), false);
      await T.click(BACK);
      await page(title);
    }
    assert.equal(await off(), true, 'the first page is the end');
    assert.notEqual(await fill(), usable, 'an arrow that is off does not look like one that works');
    await T.shot('w96-settings-back-off');
    await T.click('#trail-back');
    await dictionary();
  });
};
