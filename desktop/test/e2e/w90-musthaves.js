module.exports = (step, T) => {
  const { assert, fx } = T;
  const KEY = 'noteitem:decisions:d-w90', ROW = (id) => `#grp-notes-decisions [data-id="${id}"]`, ACT = (id) => `.egroup.focus .page-actions [data-act="${id}"]`;
  const menuRow = (word) => `[...document.querySelectorAll('[role=menu] [role=menuitem]')].find((c) => c.textContent.includes(${JSON.stringify(word)}))`;
  const rowMenu = (id) => T.js(`const el = document.querySelector('${ROW(id)}'), r = el.getBoundingClientRect(); el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: r.top + r.height / 2 })); return 1`);
  const onScreen = (sel) => T.js(`const r = document.querySelector('${sel}').getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight`);

  step('w90 Change on a decision\'s row menu opens its page with the text in fields; Save keeps the new words', async () => {
    fx.taskDb("INSERT INTO decisions (id, what, reason, by, at) VALUES ('d-w90', 'Retry twice', 'The service drops calls', 'user', '2026-12-19T00:00:00Z')");
    fx.taskDb("INSERT INTO decisions (id, what, reason, by, at) VALUES ('d-w90b', 'Keep the cache', 'Too soon to drop it', 'user', '2026-12-19T00:00:00Z')");
    await T.closeAllTabs();
    await T.js(`setLayout({ ...S.layout, activity: 'notes', sideOpen: true }); NOTES.key = ''; await refreshNotes(); return 1`);
    await T.until('both decisions listed', `!!document.querySelector('${ROW('d-w90')}') && !!document.querySelector('${ROW('d-w90b')}')`, 10000);
    await rowMenu('d-w90');
    await T.until('the row menu offers Change and Delete', `!!${menuRow('Change')} && !!${menuRow('Delete')}`);
    await T.js(`${menuRow('Change')}.click(); return 1`);
    await T.until('the page edits in place, the words in fields', `document.querySelector('#decision-what')?.value === 'Retry twice' && document.querySelector('#decision-reason')?.value === 'The service drops calls' && !!document.querySelector('${ACT('decision-save')}')`, 10000);
    assert.equal(await onScreen(ACT('decision-save')), true, 'Save is on screen, not cut off');
    await T.shot('w90-decision-editing');
    await T.js(`for (const [id, v] of [['decision-what', 'Retry three times'], ['decision-reason', 'One call in fifty drops']]) { const i = document.getElementById(id); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); } return 1`);
    await T.click(ACT('decision-save'));
    await T.until('saved: the page reads the new words', `document.querySelector('[data-note="${KEY}"] h1')?.textContent === 'Retry three times' && !document.querySelector('#decision-what')`, 10000);
    assert.deepEqual(fx.taskDb("SELECT what, reason FROM decisions WHERE id = 'd-w90'"), [{ what: 'Retry three times', reason: 'One call in fifty drops' }], 'the database holds the change');
  });

  step('w90 Delete on a decision asks first, then removes its row and closes its tab', async () => {
    await T.click(ACT('decision-edit'));
    await T.until('editing, with ⋮', `!!document.querySelector('${ACT('decision-more')}')`);
    await T.click(ACT('decision-more'));
    await T.until('the ⋮ menu offers Delete', `!!document.querySelector('[role=menu] [data-value="decision-delete"]')`);
    await T.click('[role=menu] [data-value="decision-delete"]');
    await T.until('asks first', `[...document.querySelectorAll('dialog[open]')].some((d) => d.textContent.includes('Delete "Retry three times"?'))`);
    assert.equal(fx.taskDb("SELECT count(*) AS n FROM decisions WHERE id = 'd-w90'")[0].n, 1, 'nothing deleted before the yes');
    assert.equal(await T.js(`return [...document.querySelectorAll('dialog[open] button')].every((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.right <= innerWidth && r.bottom <= innerHeight; })`), true, 'the dialog\'s buttons are on screen');
    await T.shot('w90-decision-delete-ask');
    await T.js(`[...document.querySelectorAll('dialog[open] button')].find((b) => b.textContent.trim() === 'Delete').click(); return 1`);
    await T.until('its row and tab gone, the other decision kept', `!document.querySelector('${ROW('d-w90')}') && !document.querySelector('.doc-tab[data-key="${KEY}"]') && !!document.querySelector('${ROW('d-w90b')}')`, 10000);
    assert.equal(fx.taskDb("SELECT count(*) AS n FROM decisions WHERE id = 'd-w90'")[0].n, 0);
    fx.taskDb("DELETE FROM decisions WHERE id = 'd-w90b'");
  });

  step('w90 a sent message using a saved word shows "Meanings added" under it, never the raw block; the session gets the meaning', async () => {
    fx.taskDb('INSERT INTO words (word, meaning, by, state, at) VALUES (?, ?, ?, ?, ?)', ['retry budget', 'how many times a call may be tried again', 'user', 'kept', '2026-12-19T00:00:00Z']);
    await T.closeAllTabs();
    await T.openSession();
    await T.js(`msg.focus(); msg.value = 'Is the retry budget enough?'; msg.dispatchEvent(new Event('input', { bubbles: true }))`);
    T.key('Enter');
    const YOU = `[...document.querySelectorAll('#chat .item.you')].find((e) => e.textContent.includes('Is the retry budget enough?') && e.querySelector('[data-meanings]'))`;
    await T.until('the message shows its meanings line', `!!${YOU}`, 15000);
    assert.equal(fx.rows('talk-sent.jsonl').at(-1).text, 'Is the retry budget enough?', 'the user\'s line is kept as typed');
    assert.deepEqual(await T.js(`const y = ${YOU}; return [y.querySelector('[data-meanings]').textContent, y.textContent.includes('[words from ai_sloth]'), parseFloat(getComputedStyle(y.querySelector('[data-meanings]')).fontSize) >= 12 && parseFloat(getComputedStyle(y.querySelector('[data-meanings]')).fontSize) <= 14]`),
      ['Meanings added: retry budget', false, true], 'one quiet line of 12 to 14 px, no raw block');
    assert.ok(fx.calls().some((c) => JSON.stringify(c).includes('Word: retry budget means how many times a call may be tried again')), 'the session got the meaning');
    await T.js(`${YOU}.scrollIntoView({ block: 'center' }); return 1`);
    await T.shot('w90-chat-meanings');
  });
};
