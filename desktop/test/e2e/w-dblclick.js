module.exports = (step, T) => {
  const { assert } = T;
  const row = (p) => `#grp-files [data-path="${p}"]`;
  const FILE_TAB = '.doc-tab:not([data-tab-kind="chat"])';
  const tabs = () => T.js(`return [...document.querySelectorAll('${FILE_TAB}')].map((t) => t.dataset.key + (t.classList.contains('preview') ? '~' : ''))`);
  const tabsAre = (what, want) => T.until(`${what}: ${JSON.stringify(want)}`, async () => JSON.stringify(await tabs()) === JSON.stringify(want)).catch(async (e) => { throw new Error(`${e.message}; the tabs are ${JSON.stringify(await tabs())}`); });

  step('Double click on a Files row keeps its tab; Enter on a focused row does the same; neither opens a second tab', async () => {
    await T.js(`window.confirm = () => true`);
    while (await T.js(`const x = document.querySelector('${FILE_TAB} [data-part=close]'); if (x) x.click(); return !!x`)) await T.sleep(30);
    await T.openTab('code');
    await T.until('the app folder is listed', `!!document.querySelector('${row('app')}')`);
    if (await T.js(`return document.querySelector('${row('app')}').getAttribute('aria-expanded') !== 'true'`)) await T.click(row('app'));
    await T.until('the files are listed', `!!document.querySelector('${row('app/names.js')}') && !!document.querySelector('${row('app/reminders.js')}')`);

    await T.js(`document.querySelector('${row('app/names.js')}').click()`);
    await tabsAre('a single click previews', ['file:app/names.js~']);
    await T.js(`const r = document.querySelector('${row('app/names.js')}'); r.click(); r.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
    await tabsAre('a double click keeps the same tab', ['file:app/names.js']);

    await T.js(`document.querySelector('${row('app/reminders.js')}').focus()`);
    T.key('Enter');
    await tabsAre('Enter opens the row as a kept tab', ['file:app/names.js', 'file:app/reminders.js']);
    await T.js(`document.querySelector('${row('app/reminders.js')}').focus()`);
    T.key('Enter');
    await T.sleep(200);
    await tabsAre('Enter again opens no second tab', ['file:app/names.js', 'file:app/reminders.js']);

    await T.js(`document.querySelector('${row('app')}').focus()`);
    T.key('Enter');
    await T.until('Enter on a folder folds it', `document.querySelector('${row('app')}').getAttribute('aria-expanded') === 'false'`);
    assert.deepEqual(await tabs(), ['file:app/names.js', 'file:app/reminders.js'], 'a folder opens no tab');
  });
};
