module.exports = (step, T) => {
  const { assert } = T;
  const row = (p) => `#grp-files [data-path="${p}"]`;
  const FILE_TAB = '.doc-tab:not([data-tab-kind="chat"])';
  const tabs = () => T.js(`return [...document.querySelectorAll('${FILE_TAB}')].map((t) => t.dataset.key + (t.querySelector('[data-part=keep]') ? '~' : ''))`);
  const tabsAre = (what, want) => T.until(`${what}: ${JSON.stringify(want)}`, async () => JSON.stringify(await tabs()) === JSON.stringify(want)).catch(async (e) => { throw new Error(`${e.message}; the tabs are ${JSON.stringify(await tabs())}`); });

  step('A double click or Enter on a Files row keeps that file\'s tab, as VS Code does: the file it replaced never comes back, and no second tab opens', async () => {
    await T.js(`window.confirm = () => true`);
    while (await T.js(`const x = document.querySelector('${FILE_TAB} [data-part=close]'); if (x) x.click(); return !!x`)) await T.sleep(30);
    await T.openTab('code');
    await T.until('the app folder is listed', `!!document.querySelector('${row('app')}')`);
    if (await T.js(`return document.querySelector('${row('app')}').getAttribute('aria-expanded') !== 'true'`)) await T.click(row('app'));
    await T.until('the files are listed', `!!document.querySelector('${row('app/names.js')}') && !!document.querySelector('${row('app/reminders.js')}')`);

    await T.js(`document.querySelector('${row('app/reminders.js')}').click()`);
    await tabsAre('a single click opens a temporary tab', ['file:app/reminders.js~']);
    await T.js(`document.querySelector('${row('app/names.js')}').click()`);
    await tabsAre('the next single click replaces it', ['file:app/names.js~']);

    await T.js(`document.querySelector('${row('app/reminders.js')}').focus()`);
    T.key('Enter');
    await tabsAre('Enter keeps reminders.js in the temporary tab\'s place; names.js, which it replaced, does not come back', ['file:app/reminders.js']);
    await T.js(`document.querySelector('${row('app/reminders.js')}').focus()`);
    T.key('Enter');
    await T.sleep(200);
    await tabsAre('Enter again opens no second tab', ['file:app/reminders.js']);
    await T.js(`document.querySelector('${row('app/names.js')}').click()`);
    await tabsAre('a single click beside a kept tab opens a new temporary tab', ['file:app/reminders.js', 'file:app/names.js~']);
    await T.js(`document.querySelector('${row('app/names.js')}').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
    await tabsAre('a double click on its row keeps it', ['file:app/reminders.js', 'file:app/names.js']);

    await T.js(`document.querySelector('${row('app')}').focus()`);
    T.key('Enter');
    await T.until('Enter on a folder folds it', `document.querySelector('${row('app')}').getAttribute('aria-expanded') === 'false'`);
    assert.deepEqual(await tabs(), ['file:app/reminders.js', 'file:app/names.js'], 'a folder opens no tab');
  });
};
