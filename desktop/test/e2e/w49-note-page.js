const assert = require('node:assert/strict');

module.exports = (step, T) => {
  step('W49 a new note: the big title line is the heading (no "New note" above it), the body the code editor a .md file gets', async () => {
    await T.js(`togglePadNew(true)`);
    await T.until('the body editor', `!!document.querySelector('#pad-new-text .monaco-editor .view-lines')`, 10000);
    const look = await T.js(`const t = document.querySelector('#pad-new-title'), s = getComputedStyle(t), body = document.querySelector('#pad-new-text');
      return [s.fontSize, s.borderTopWidth, t.placeholder, t.getAttribute('aria-label'), document.querySelectorAll('#pad-box h1').length, body.querySelectorAll('.line-numbers').length > 0, ${T.writer('#pad-new-text')}.getModel().getLanguageId()]`);
    assert.deepEqual(look, ['28px', '0px', 'Untitled note', 'Title (optional)', 0, true, 'markdown']);
    await T.shot('w49-new-note');
    await T.js(`togglePadNew(false)`);
  });

  step('W49 a saved note reads under its big title; typing a new title there renames it; right-click on its row offers Rename and Delete, Delete asks first', async () => {
    const add = await T.js(`return api.call('pad_add', { title: 'Retry plan', text: '## Why\\nWait 2 s.' })`);
    assert.equal(add.ok, true, JSON.stringify(add));
    await T.js(`await refreshState(true); showPad(${JSON.stringify(add.id)}); return 1`);
    const TITLE = `document.querySelector('#pad-body [data-entry="${add.id}"] .title-line input')`;
    await T.until('the read view under its title', `${TITLE}?.value === 'Retry plan' && !!document.querySelector('#pad-body .pad-text')?.textContent.includes('Wait 2 s.')`, 10000);
    await T.js(`const i = ${TITLE}; i.focus(); i.value = 'Retry plan, 3 tries'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return 1`);
    await T.until('renamed: the list row and the title say so', `S.st.pad.find((e) => e.id === ${JSON.stringify(add.id)})?.title === 'Retry plan, 3 tries' && document.querySelector('#grp-pad [data-pad="${add.id}"]')?.textContent === 'Retry plan, 3 tries'`, 10000);
    await T.js(`const r = document.querySelector('#grp-pad [data-pad="${add.id}"]'), b = r.getBoundingClientRect(); r.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 8, clientY: b.top + 8 })); return 1`);
    await T.until('the row menu', `!!document.querySelector('[role="menu"] [data-value="delete"]')`);
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('[role="menu"] [role="menuitem"]')].map((b) => [b.dataset.value, b.disabled])`), [['rename', false], ['delete', false]]);
    await T.shot('w49-row-menu');
    await T.js(`document.querySelector('[role="menu"] [data-value="delete"]').click(); return 1`);
    await T.until('asks first', `[...document.querySelectorAll('dialog[open]')].some((d) => d.textContent.includes('Delete Retry plan, 3 tries?') && d.textContent.includes('a copy is kept'))`);
    assert.ok(await T.js(`return S.st.pad.some((e) => e.id === ${JSON.stringify(add.id)})`), 'nothing removed before the yes');
    await T.js(`[...document.querySelectorAll('dialog[open] button')].find((b) => b.textContent.trim() === 'Delete').click(); return 1`);
    await T.until('removed', `!S.st.pad.some((e) => e.id === ${JSON.stringify(add.id)})`, 10000);
  });
  step('W49 a task doc: typing a new title renames it; right-click Delete asks first and the doc goes to the backups folder', async () => {
    const add = await T.js(`return api.call('taskdoc_add', { title: 'Spare doc', text: '# Spare doc\\n\\nGone soon.' })`);
    assert.equal(add.ok, true, JSON.stringify(add));
    const SLUG = JSON.stringify(add.doc.slug), TITLE = `[...document.querySelectorAll('.view-taskdoc .title-line input')].find((i) => i.offsetParent)`;
    await T.js(`TD.key = ''; await refreshTaskDocs(); openDoc(${SLUG}); return 1`);
    await T.until('the doc under its title', `${TITLE}?.value === 'Spare doc' && !${TITLE}.readOnly`, 10000);
    await T.sleep(500);
    await T.js(`const i = ${TITLE}; i.focus(); i.value = 'Spare doc, renamed'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return 1`);
    await T.until('renamed in the list', `tdDoc(${SLUG})?.title === 'Spare doc, renamed'`, 10000);
    await T.js(`const r = document.querySelector('#grp-taskdocs [data-id=' + JSON.stringify(${SLUG}) + ']'), b = r.getBoundingClientRect(); r.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 8, clientY: b.top + 8 })); return 1`);
    await T.until('the row menu', `!!document.querySelector('[role="menu"] [data-value="delete"]')`);
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('[role="menu"] [role="menuitem"]')].map((b) => [b.dataset.value, b.disabled])`), [['rename', false], ['delete', false]]);
    await T.js(`document.querySelector('[role="menu"] [data-value="delete"]').click(); return 1`);
    await T.until('asks first', `[...document.querySelectorAll('dialog[open]')].some((d) => d.textContent.includes('backups folder'))`);
    await T.js(`[...document.querySelectorAll('dialog[open] button')].find((b) => b.textContent.trim() === 'Delete').click(); return 1`);
    await T.until('removed from the list and its tab closed', `!tdDoc(${SLUG}) && !Layout.groupOf(S.layout, 'taskdoc:' + ${SLUG})`, 10000);
  });
};
