const { drawnRgb } = require('../drive');

module.exports = (step, T) => {
  const { assert } = T;
  const keyOf = (v) => `(() => { const s = document.createElement('span'); s.style.color = 'var(${v})'; document.body.append(s); const c = ${drawnRgb}(getComputedStyle(s).color); s.remove(); return c; })()`;
  const dialogIcon = `(() => { const d = [...document.querySelectorAll('dialog[open]')].at(-1); const i = d?.querySelector('.icon'); return i && [d.dataset.area || null, ${drawnRgb}(getComputedStyle(i).color)]; })()`;
  const closeDialogs = async () => { await T.js(`document.querySelectorAll('dialog[open]').forEach((d) => d.closeDialog ? d.closeDialog() : d.close())`); await T.until('the dialogs closed', `!document.querySelector('dialog[open]')`); };
  const focusIn = (sel) => T.js(`const el = [...document.querySelectorAll(${JSON.stringify(`${sel} button, ${sel} [tabindex]`)})].find((x) => x.getClientRects().length); el.focus(); return !!el`);
  const choose = () => T.js(`M3.choose({ icon: 'delete', headline: 'Area probe', choices: [{ label: 'Cancel', variant: 'text', value: false }] }); return 1`);
  const menuCheck = (sel) => T.js(`const at = [...document.querySelectorAll(${JSON.stringify(`${sel} button`)})].find((x) => x.getClientRects().length);
    const m = M3.menu({ label: 'Area probe', items: [{ label: 'Picked', selected: true }, { label: 'Other', selected: false }] }); m.open(at);
    const c = ${drawnRgb}(getComputedStyle(m.querySelector('[aria-checked="true"] .icon:last-child')).color), area = m.dataset.area || null; m.close(); return [area, c]`);
  const SIDE = [['chat', '--sec-chat'], ['code', '--sec-code'], ['search', '--sec-search'], ['scm', '--sec-scm'], ['rules', '--sec-rules'], ['skills', '--sec-skills']];

  step('W77 the Search box in a 300px side bar shows at least 20 characters of the query; its fields share edges, and so do the ones in File filters', async () => {
    await T.openTab('search');
    await T.js(`sideWidth(300); const i = document.querySelector('#search-panel .sr-q'); i.value = 'technician'; i.dispatchEvent(new Event('input', { bubbles: true })); return 1`);
    await T.sleep(300);
    const [side, room, edges] = await T.js(`const i = document.querySelector('#search-panel .sr-q'), s = getComputedStyle(i), c = document.createElement('canvas').getContext('2d'); c.font = s.font;
      return [document.querySelector('#side').offsetWidth, Math.floor(i.clientWidth / c.measureText('x').width), (document.querySelector('#search-panel [data-fold="filters"]').open = true, document.querySelector('#search-panel .sr-twist').click(), document.querySelector('#search-panel .sr-more').click(), new Set([...document.querySelectorAll('#search-panel .sr-in')].map((x) => { const r = x.parentElement.getBoundingClientRect(); return r.left + ' ' + r.right; })).size)]`);
    await T.shot('w77-search');
    await T.js(`document.querySelector('#search-panel .sr-twist').click(); document.querySelector('#search-panel .sr-more').click(); document.querySelector('#search-panel [data-fold="filters"]').open = false; return 1`);
    assert.ok(side <= 302 && room >= 20 && edges === 2, `a ${side}px side bar holds ${room} characters of the query; its fields have ${edges} pair of edges`);
  });

  step('W77 a dialog or menu opened from an area wears that area\'s colour with no argument from its caller: Context\'s new-secret dialog is rose, Chats keeps the teal', async () => {
    await T.openSession();
    await T.openTab('notes');
    await T.newInContext('secret');
    await T.until('the new-secret dialog', `!!document.querySelector('dialog[open] #secret-box')`);
    await T.sleep(400);
    await T.shot('w76-secret-dialog-context');
    assert.deepEqual(await T.js(`return ${dialogIcon}`), ['notes', await T.js(`return ${keyOf('--sec-notes')}`)], 'the key icon of the new-secret dialog is Context\'s rose');
    await closeDialogs();
    for (const [area, key] of SIDE) {
      await T.openTab(area);
      assert.ok(await focusIn('#side'), `something to focus in ${area}`);
      await choose();
      await T.until(`a dialog from ${area}`, `!!document.querySelector('dialog[open]')`);
      const want = await T.js(`return ${keyOf(key)}`);
      assert.deepEqual(await T.js(`return ${dialogIcon}`), [area, want], `a dialog opened from ${area} has its icon in ${key}`);
      await closeDialogs();
      assert.deepEqual(await menuCheck('#side'), [area, want], `a menu opened from ${area} ticks its pick in ${key}`);
    }
    await T.js(`await Settings.open('tasks')`);
    await T.until('the Settings page', `!!document.querySelector('#side-settings [aria-selected="true"]')`);
    assert.ok(await focusIn('#view-settings'));
    await choose();
    await T.until('a dialog from Settings', `!!document.querySelector('dialog[open]')`);
    await T.sleep(400);
    await T.shot('w76-dialog-settings');
    assert.deepEqual(await T.js(`return ${dialogIcon}`), ['settings', await T.js(`return ${keyOf('--sec-settings')}`)], 'a dialog opened from Settings has its icon in Settings\' pink');
    await closeDialogs();
    assert.deepEqual(await menuCheck('#view-settings'), ['settings', await T.js(`return ${keyOf('--sec-settings')}`)], 'a menu opened from Settings ticks its pick in Settings\' pink');
    await T.js(`openIssues()`);
    await T.until('the Progress per task page', `!!document.querySelector('.egroup.focus [data-task-area]')`);
    assert.ok(await focusIn('.egroup.focus [data-task-area]'));
    await choose();
    await T.until('a dialog from a task page', `!!document.querySelector('dialog[open]')`);
    assert.deepEqual(await T.js(`return ${dialogIcon}`), ['task', await T.js(`return ${keyOf('--color-task')}`)], 'a dialog opened from a task page has its icon in the task colour');
    await closeDialogs();
    await T.click('#doc-head [data-key="chat"]');
    await T.until('the Chat tab picked', `!!document.querySelector('#doc-head [data-tab-kind="chat"][aria-selected="true"]')`);
    await T.js(`setLayout({ ...S.layout, sideOpen: false })`);
    assert.ok(await focusIn('.egroup.focus'));
    await choose();
    await T.until('a dialog from the chat', `!!document.querySelector('dialog[open]')`);
    assert.deepEqual(await T.js(`return ${dialogIcon}`), ['chat', await T.js(`return ${keyOf('--color-primary')}`)], 'a dialog opened from the chat keeps the teal');
    await closeDialogs();
  });
};
