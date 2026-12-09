const { clipboard } = require('electron');

module.exports = (step, T) => {
  const { assert } = T;
  const clipIs = async (want) => {
    let got;
    for (let i = 0; i < 40; i++) { got = await clipboard.readText(); if (want instanceof RegExp ? want.test(got) : got === want) return; await T.sleep(50); }
    assert.fail(`the clipboard holds ${JSON.stringify(got)}, not ${want}`);
  };
  const WORDS = 'Built on this machine.';
  const NOTE = `[...document.querySelectorAll('#chat .item.note')].find((e) => e.textContent.includes(${JSON.stringify(WORDS)}))`;
  const MENU = `[...document.querySelectorAll('[role=menu] [role^=menuitem]')]`;
  const items = () => T.js(`return ${MENU}.map((r) => r.querySelector('.flex-1').textContent + (r.disabled ? ' (off)' : ''))`);
  const pick = async (label) => {
    assert.ok(await T.js(`const r = ${MENU}.find((x) => x.querySelector('.flex-1').textContent === ${JSON.stringify(label)} && !x.disabled); r?.click(); return !!r`), `the menu has ${label}`);
    await T.until('the menu closes', `!document.querySelector('[role=menu]')`);
  };
  const rightClickAt = async (where) => {
    if (await T.js(`return !!document.querySelector('[role=menu]')`)) T.key('Escape');
    await T.until('no menu open', `!document.querySelector('[role=menu]')`);
    await T.js(`${where}.scrollIntoView({ block: 'nearest' })`);
    await T.sleep(300);
    const [x, y] = await T.js(`const el = ${where}; const r = el.getBoundingClientRect(); return [Math.round(r.left + Math.min(12, r.width / 2)), Math.round(r.top + r.height / 2)]`);
    T.wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'right', clickCount: 1 });
    T.wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'right', clickCount: 1 });
    await T.until('a menu opens', `!!document.querySelector('[role=menu]')`);
  };
  const rightClick = (sel) => rightClickAt(`document.querySelector(${JSON.stringify(sel)})`);
  const selectWords = async () => {
    await T.js(`${NOTE}.scrollIntoView({ block: 'center' })`);
    await T.sleep(400);
    return T.js(`const host = ${NOTE};
    const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT); let n; while ((n = walker.nextNode()) && !n.textContent.includes(${JSON.stringify(WORDS)}));
    const at = n.textContent.indexOf(${JSON.stringify(WORDS)}); getSelection().setBaseAndExtent(n, at, n, at + ${JSON.stringify(WORDS)}.length);
    host.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })); return true`);
  };
  const strip = () => T.js(`return document.getElementById('reply-strip').hidden ? null : REPLY.take()?.text`);
  const clearStrip = () => T.js(`REPLY.clear(); getSelection().removeAllRanges()`);
  const toChat = async () => { await T.openTab('chat'); await T.until('notes in the chat', `document.querySelectorAll('#chat .item.note').length >= 2`, 15000); };

  step('w-inputs right click on a chat message: Copy puts its words on the clipboard, Ask in chat quotes it into the message box', async () => {
    await toChat();
    await clearStrip();
    await rightClickAt(`${NOTE}.querySelector('.note-body')`);
    const got = await items();
    assert.ok(['Copy', 'Ask in chat'].every((l) => got.includes(l)), `message menu: ${got}`);
    await T.shot('w-inputs-message-menu');
    await clipboard.writeText('-');
    await pick('Copy');
    await clipIs(new RegExp(WORDS.replace('.', '\\.')));
    await rightClickAt(`${NOTE}.querySelector('.note-body')`);
    await pick('Ask in chat');
    assert.ok((await strip())?.includes(WORDS), 'the message is quoted in the message box');
    assert.equal(await T.js(`return document.activeElement.id`), 'msg');
    await clearStrip();
  });

  step('w-inputs the selection toolbar: Copy, Search and Ask in chat each do their job', async () => {
    await toChat();
    await selectWords();
    await T.until('the toolbar shows', `!!document.getElementById('reply-pill')`);
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('#reply-pill button')].map((b) => b.dataset.act)`), ['copy', 'search', 'ask']);
    await T.shot('w-inputs-toolbar');
    await clipboard.writeText('-');
    await T.click('#reply-pill [data-act="copy"]');
    await clipIs(WORDS);
    await selectWords();
    await T.until('the toolbar shows', `!!document.getElementById('reply-pill')`);
    await T.click('#reply-pill [data-act="search"]');
    await T.until('Search shows the words', `S.layout.activity === 'search' && document.querySelector('#search-panel .sr-q').value === ${JSON.stringify(WORDS)}`);
    await toChat();
    await selectWords();
    await T.until('the toolbar shows', `!!document.getElementById('reply-pill')`);
    await T.click('#reply-pill [data-act="ask"]');
    assert.equal(await strip(), WORDS, 'Ask in chat');
    await clearStrip();
  });

  step('w-inputs right click on selected text: Copy, Search in the task, Ask in chat, Select all', async () => {
    await toChat();
    const onWords = `(() => { const r = getSelection().getRangeAt(0).getBoundingClientRect(); return { getBoundingClientRect: () => r, scrollIntoView() {} }; })()`;
    await selectWords();
    await rightClickAt(onWords);
    assert.deepEqual(await items(), ['Copy', 'Search in the task', 'Ask in chat', 'Select all']);
    await T.shot('w-inputs-selection-menu');
    await clipboard.writeText('-');
    await pick('Copy');
    await clipIs(WORDS);
    await selectWords();
    await rightClickAt(onWords);
    await pick('Search in the task');
    await T.until('Search shows the words', `S.layout.activity === 'search' && document.querySelector('#search-panel .sr-q').value === ${JSON.stringify(WORDS)}`);
    await toChat();
    await selectWords();
    await rightClickAt(onWords);
    await pick('Ask in chat');
    assert.equal(await strip(), WORDS);
    await clearStrip();
    await selectWords();
    await rightClickAt(onWords);
    await pick('Select all');
    assert.ok(await T.js(`const s = String(getSelection()); return s.length > ${WORDS.length} && s.includes(${JSON.stringify(WORDS)})`), 'the whole chat is selected');
    await T.js(`getSelection().removeAllRanges()`);
  });

  step('w-inputs right click in a text box: Copy, Cut, Paste and Select all work on the message box', async () => {
    await toChat();
    const set = `const m = document.querySelector('#msg'); m.focus(); m.value = 'hello world'; m.dispatchEvent(new Event('input', { bubbles: true })); m.setSelectionRange(0, 11);`;
    await T.js(set);
    await rightClick('#msg');
    assert.deepEqual(await items(), ['Cut', 'Copy', 'Paste', 'Select all']);
    await T.shot('w-inputs-textbox-menu');
    await clipboard.writeText('-');
    await pick('Copy');
    await clipIs('hello world');
    await T.js(set);
    await clipboard.writeText('-');
    await rightClick('#msg');
    await pick('Cut');
    await clipIs('hello world');
    assert.equal(await T.js(`return msg.value`), '');
    await clipboard.writeText('there');
    await rightClick('#msg');
    await pick('Paste');
    await T.until('pasted', `msg.value === 'there'`);
    await rightClick('#msg');
    await pick('Select all');
    assert.deepEqual(await T.js(`return [msg.selectionStart, msg.selectionEnd]`), [0, 5]);
    await T.js(`msg.value = ''; msg.setSelectionRange(0, 0); msg.dispatchEvent(new Event('input', { bubbles: true }))`);
    await rightClick('#msg');
    assert.deepEqual(await items(), ['Cut (off)', 'Copy (off)', 'Paste', 'Select all (off)'], 'nothing to cut, copy or select in an empty box');
    T.key('Escape');
    await T.until('Esc closes it', `!document.querySelector('[role=menu]')`);
  });

  step('w-inputs right click on a step row: Copy name, Open progress, Open terminal; Shift+F10 opens the same menu and Esc closes it', async () => {
    await toChat();
    const ROW = '#grp-steps [aria-current=step] > button';
    await T.until('the step now', `!!document.querySelector('${ROW}')`, 15000);
    const name = await T.js(`return document.querySelector('${ROW} .flex-1').textContent`);
    await rightClick(ROW);
    assert.deepEqual(await items(), ['Open terminal', 'Open progress', 'Copy name']);
    await T.shot('w-inputs-step-menu');
    await clipboard.writeText('-');
    await pick('Copy name');
    await clipIs(name);
    await rightClick(ROW);
    await pick('Open progress');
    await T.until('the progress tab', `!!Layout.groupOf(S.layout, 'progress')`);
    await toChat();
    const role = await T.js(`return stepRole(stepList().find((s) => s.state === 'now').id)`);
    await rightClick(ROW);
    await pick('Open terminal');
    await T.until('the step\'s terminal', `S.role === ${JSON.stringify(role)}`);
    await T.js(`hideSession(${JSON.stringify(role)}); go('chat')`);
    await toChat();
    await T.js(`document.querySelector('${ROW}').focus()`);
    T.key('F10', ['shift']);
    await T.until('Shift+F10 opens the menu', `!!document.querySelector('[role=menu]')`);
    assert.deepEqual(await items(), ['Open terminal', 'Open progress', 'Copy name']);
    T.key('Escape');
    await T.until('Esc closes it', `!document.querySelector('[role=menu]')`);
  });

  step('w-inputs right click on a Decision/Progress row opens the progress tab', async () => {
    await toChat();
    await T.js(`const g = Layout.groupOf(S.layout, 'progress'); if (g) closeTab('progress', g.id)`);
    await T.until('a decision row', `!!document.querySelector('#grp-steps [data-decision]')`, 15000);
    await rightClick('#grp-steps [data-decision]');
    assert.equal((await items())[0], 'Open progress');
    await pick('Open progress');
    await T.until('the progress tab', `!!Layout.groupOf(S.layout, 'progress')`);
    await toChat();
  });

  step('w-inputs right click on a docked card offers its buttons and Fold, and each one runs', async () => {
    await T.js(`window.__approved = 0; const c = M3.dockCard({ kind: 'Approval', title: 'Commit the changes', body: 'Two files', actions: [M3.button({ label: 'Approve', onClick: () => { window.__approved++; } })] });
      c.id = 'e2e-dock'; Object.assign(c.style, { position: 'fixed', left: '200px', top: '200px', width: '400px', zIndex: 50 }); document.body.append(c)`);
    await rightClick('#e2e-dock h3');
    assert.deepEqual(await items(), ['Approve', 'Fold']);
    await T.shot('w-inputs-card-menu');
    await pick('Approve');
    assert.equal(await T.js(`return window.__approved`), 1);
    await rightClick('#e2e-dock h3');
    await pick('Fold');
    assert.equal(await T.js(`return document.querySelector('#e2e-dock > div:nth-child(2)').hidden`), true, 'folded');
    await rightClick('#e2e-dock h3');
    assert.deepEqual(await items(), ['Approve', 'Unfold']);
    T.key('Escape');
    await T.js(`document.getElementById('e2e-dock').remove()`);
  });

  step('w-inputs right click on a review comment presses its own Reply, Resolve and Close buttons, and Copy copies it', async () => {
    await T.js(`const row = findingRow({ id: 'e2e-c', file: 'src/a.js', line: 3, body: 'The saved name goes stale.', status: 'open', severity: 'minor', by: 'reviewer' });
      row.id = 'e2e-finding'; Object.assign(row.style, { position: 'fixed', left: '200px', top: '200px', width: '500px', zIndex: 50 }); document.body.append(row);
      window.__pressed = []; row.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { __pressed.push(b.textContent); e.stopImmediatePropagation(); } }, true)`);
    await rightClick('#e2e-finding .md, #e2e-finding p');
    const got = await items();
    assert.deepEqual(got.slice(0, 3), ['Reply', await T.js(`return CM.canSubmit ? 'Resolve with comment' : 'Resolve'`), 'Close comment']);
    assert.equal(got.at(-1), 'Copy');
    await T.shot('w-inputs-comment-menu');
    for (const label of got.slice(0, 3)) {
      await rightClick('#e2e-finding .md, #e2e-finding p');
      await pick(label);
    }
    assert.deepEqual(await T.js(`return __pressed`), got.slice(0, 3), 'each item pressed its button');
    await clipboard.writeText('-');
    await rightClick('#e2e-finding .md, #e2e-finding p');
    await pick('Copy');
    await clipIs('The saved name goes stale.');
    await T.js(`document.getElementById('e2e-finding').remove()`);
  });

  step('w-inputs right click on a Notes row presses its Change button and copies the row', async () => {
    await T.js(`const host = document.createElement('div'); host.id = 'e2e-notes'; host.className = 'view-notes'; Object.assign(host.style, { position: 'fixed', left: '200px', top: '200px', width: '500px', zIndex: 50 });
      host.append(...NOTE_PAINT.words([{ word: 'stale', meaning: 'an old saved copy' }])); document.body.append(host);
      window.__pressed = []; host.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { __pressed.push(b.textContent); e.stopImmediatePropagation(); } }, true)`);
    await rightClick('#e2e-notes b');
    assert.deepEqual(await items(), ['Change', 'Copy']);
    await clipboard.writeText('-');
    await pick('Copy');
    await clipIs('stale\nan old saved copy');
    await rightClick('#e2e-notes b');
    await pick('Change');
    assert.deepEqual(await T.js(`return __pressed`), ['Change'], 'the item pressed the row\'s Change button');
    await T.js(`document.getElementById('e2e-notes').remove()`);
  });

  step('w-inputs right click on a secret row: the pencil\'s Edit and Delete, then Copy name; Edit opens its form, Delete asks first', async () => {
    assert.ok((await T.js(`return api.saveSecret('MENU_TOKEN', 'abc123', false)`))?.error == null, 'saved');
    await T.openTab('notes');
    await T.js(`paintSecrets()`);
    const ROW = '#grp-secrets .row.secret';
    await T.until('the secret row', `[...document.querySelectorAll('${ROW}')].some((r) => r.textContent.includes('MENU_TOKEN') && r.getClientRects().length)`, 15000);
    const row = `[...document.querySelectorAll('${ROW}')].find((r) => r.textContent.includes('MENU_TOKEN'))`;
    await rightClickAt(`${row}.querySelector('.grow')`);
    assert.deepEqual(await items(), ['Edit', 'Delete', 'Copy name']);
    await clipboard.writeText('-');
    await pick('Copy name');
    await clipIs('MENU_TOKEN');
    await rightClickAt(`${row}.querySelector('.grow')`);
    await pick('Delete');
    await T.until('it asks first', `document.querySelector('dialog[open] h2')?.textContent === 'Delete MENU_TOKEN?'`);
    await T.js(`[...document.querySelectorAll('dialog[open] button')].find((b) => b.textContent === 'Cancel').click()`);
    await T.until('kept', `!document.querySelector('dialog[open]') && ${row} !== undefined`);
    await rightClickAt(`${row}.querySelector('.grow')`);
    await pick('Edit');
    await T.until('its form opens', `S.secretFor === 'MENU_TOKEN' && !!document.querySelector('#secret-small-value')`);
    await T.js(`openSecretForm('MENU_TOKEN')`);
    await toChat();
  });

  step('w-inputs right click on a task row of the progress per task list: Copy task key and Open its progress', async () => {
    const ROW = '#e2e-issues [data-issue]';
    await T.js(`window.__tasks = S.tasks; S.tasks = [...S.tasks.filter((t) => t.issue !== S.info.issue), { issue: S.info.issue, id: 'PLA-9999', title: 'Reminder emails', state: 'running', step_name: 'Brainstorm', current: true }];
      const host = document.createElement('div'); host.id = 'e2e-issues'; Object.assign(host.style, { position: 'fixed', left: '200px', top: '120px', width: '700px', zIndex: 50 }); document.body.append(host); paintIssues(host)`);
    await T.until('a task row', `!!document.querySelector('${ROW}')`, 15000);
    const key = await T.js(`return document.querySelector('${ROW}').dataset.issue`);
    await rightClick(ROW);
    assert.deepEqual(await items(), ['Open its progress', 'Copy task key'], 'the task open here has no Open this task');
    await clipboard.writeText('-');
    await pick('Copy task key');
    await clipIs(key);
    await rightClick(ROW);
    await pick('Open its progress');
    await T.until('the task\'s progress tab', `!!Layout.groupOf(S.layout, 'issue:${key}')`);
    await T.js(`document.getElementById('e2e-issues').remove(); S.tasks = window.__tasks`);
    await toChat();
  });
};
