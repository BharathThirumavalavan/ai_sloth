module.exports = (step, T) => {
  const { assert, fx } = T;
  const LIST = '#grp-notes-decisions', CHAT = `agent:${T.SESSION}`, ROW = (id) => `${LIST} [data-id="${id}"]`;
  const add = (id, what, by) => fx.taskDb('INSERT INTO decisions (id, what, reason, by, at) VALUES (?, ?, ?, ?, ?)', [id, what, 'Asked for', by, '2026-12-29T00:00:00Z']);
  const rows = () => T.js(`return [...document.querySelectorAll('${LIST} [data-id]')].map((r) => r.dataset.id)`);
  const press = (id, type, held = '') => T.js(`document.querySelector('${ROW(id)}').dispatchEvent(new MouseEvent('${type}', { bubbles: true, cancelable: true${held} })); return 1`);

  step('W119 decisions sit under the chat session that made them', async () => {
    fx.taskDb('DELETE FROM decisions');
    add('d1', 'Fix the sign-in first', CHAT);
    add('d2', 'Keep the old name', 'user');
    add('d3', 'Say why the wait ran out', CHAT);
    await T.closeAllTabs();
    await T.js(`setLayout({ ...S.layout, activity: 'notes', sideOpen: true }); NOTES.key = ''; await refreshNotes(); return 1`);
    await T.until('three decisions', `document.querySelectorAll('${LIST} [data-id]:not([aria-expanded])').length === 3`);
    assert.deepEqual(await rows(), [`by:${CHAT}`, 'd1', 'd3', 'by:user', 'd2'], 'one heading a session, its decisions under it in order');
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('${LIST} [aria-expanded]')].map((r) => r.querySelector('.truncate').textContent)`),
      [await T.js(`return roleName('${T.SESSION}')`), 'You'], 'a heading reads the session\'s name');
    assert.equal(await T.js(`const s = document.querySelector('#side-scroll').getBoundingClientRect(); return [...document.querySelectorAll('${LIST} [data-id]')].every((r) => { const a = r.getBoundingClientRect(); return a.width > 0 && a.left >= s.left && a.right <= s.right; })`), true, 'no row is cut off');
    await T.shot('w119-decisions-by-chat');
  });

  step('W119 a heading folds only its own decisions; opening and picking decisions still work', async () => {
    await press(`by:${CHAT}`, 'contextmenu');
    assert.equal(await T.js(`return !!document.querySelector('[role=menu]')`), false, 'a heading has no decision menu');
    await T.click(ROW(`by:${CHAT}`));
    await T.until('folded', `document.querySelector('${ROW(`by:${CHAT}`)}').getAttribute('aria-expanded') === 'false'`);
    assert.deepEqual(await rows(), [`by:${CHAT}`, 'by:user', 'd2'], 'only its own decisions fold away');
    assert.equal(await T.js(`return Tabs.active()?.kind === 'noteitem'`), false, 'folding opens nothing');
    await T.click(ROW(`by:${CHAT}`));
    await T.until('open again', `!!document.querySelector('${ROW('d3')}')`);
    await press('d1', 'click', ', ctrlKey: true');
    await press('d2', 'click', ', shiftKey: true');
    assert.deepEqual(await T.js(`return document.querySelector('${LIST} [role=tree]').picked()`), ['d1', 'd3', 'd2'], 'a range never picks a heading');
    await T.click(ROW('d3'));
    await T.until('its page opens', `document.querySelector('[data-note="noteitem:decisions:d3"] h1')?.textContent === 'Say why the wait ran out'`);
    fx.taskDb('DELETE FROM decisions');
    await T.closeAllTabs();
    await T.js(`NOTES.key = ''; await refreshNotes(); return 1`);
  });
};
