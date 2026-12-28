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

  step('W49 a task doc: typing a new title renames it; right-click Delete asks first and the doc goes to the backups folder', async () => {
    const add = await T.js(`return api.call('taskdoc_add', { title: 'Spare doc', text: '# Spare doc\\n\\nGone soon.' })`);
    assert.equal(add.ok, true, JSON.stringify(add));
    const SLUG = JSON.stringify(add.doc.slug), TITLE = `[...document.querySelectorAll('.view-taskdoc .title-line input')].find((i) => i.offsetParent)`;
    await T.js(`TD.key = ''; await refreshTaskDocs(); openDoc(${SLUG}); return 1`);
    await T.until('the doc under its title', `${TITLE}?.value === 'Spare doc'`, 10000);
    await T.sleep(500);
    await T.js(`const i = ${TITLE}; i.focus(); i.value = 'Spare doc, renamed'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return 1`);
    await T.until('renamed in the list', `tdDoc(${SLUG})?.title === 'Spare doc, renamed'`, 10000);
    await T.js(`const r = document.querySelector('#grp-taskdocs [data-id=' + JSON.stringify(${SLUG}) + ']'), b = r.getBoundingClientRect(); r.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 8, clientY: b.top + 8 })); return 1`);
    await T.until('the row menu', `!!document.querySelector('[role="menu"] [data-value="delete"]')`);
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('[role="menu"] [role="menuitem"]')].map((b) => [b.dataset.value, b.disabled])`), [['side', false], ['save-copy', false], ['rename', false], ['delete', false]]);
    await T.js(`document.querySelector('[role="menu"] [data-value="delete"]').click(); return 1`);
    await T.until('asks first', `[...document.querySelectorAll('dialog[open]')].some((d) => d.textContent.includes('backups folder'))`);
    assert.equal(await T.js(`return document.querySelector('dialog[open] h2').textContent`), 'Delete Spare doc, renamed?');
    await T.js(`[...document.querySelectorAll('dialog[open] button')].find((b) => b.textContent.trim() === 'Cancel').click(); return 1`);
    await T.until('cancelled', `!document.querySelector('dialog[open]')`);
    const LONG = 'Yes, the test session is met: your message got a reply in this chat, which was its only check';
    await T.js(`confirmDelete(${JSON.stringify(LONG)}, TD_BACKUP, () => {}, 'doc'); return 1`);
    await T.sleep(400);
    await T.shot('w49-long-name');
    assert.deepEqual(await T.js(`const d = document.querySelector('dialog[open]'), i = d.querySelector('.icon').getBoundingClientRect(), t = d.querySelector('h2').getBoundingClientRect(); return [d.querySelector('h2').textContent, d.textContent.includes(${JSON.stringify(LONG)}), Math.abs(i.top + i.height / 2 - t.top - t.height / 2) <= 3]`),
      ['Delete this doc?', true, true], 'a long name is in the words, not the headline; the icon sits on the headline\'s line');
    await T.js(`[...document.querySelectorAll('dialog[open] button')].find((b) => b.textContent.trim() === 'Cancel').click(); return 1`);
    await T.until('cancelled again', `!document.querySelector('dialog[open]')`);
    await T.js(`askRemoveDoc(${SLUG}); return 1`);
    await T.until('asks again', `!!document.querySelector('dialog[open]')`);
    await T.js(`[...document.querySelectorAll('dialog[open] button')].find((b) => b.textContent.trim() === 'Delete').click(); return 1`);
    await T.until('removed from the list and its tab closed', `!tdDoc(${SLUG}) && !Layout.groupOf(S.layout, 'taskdoc:' + ${SLUG})`, 10000);
  });
};
