module.exports = (step, T) => {
  const NOTE = `[...document.querySelectorAll('#items .note')].find((n) => n.textContent.includes('where the bug is'))`;
  const { assert, fs, path, fx } = T;
  const FILE = 'review/links.js';
  const LIT = '.monaco-editor .cdr.bg-deep';
  const editorOf = `[...G.values()].find((g) => g.codeKey === 'file:${FILE}' && activeTab(g.id)?.key === 'file:${FILE}')?.code`;

  step('w22 links in a chat message: a file that exists, a range and the comment, note and doc words are links; a missing file and web addresses are not', async () => {
    await T.closeAllTabs();
    await T.openSession();
    fs.mkdirSync(path.join(fx.repo, 'review'), { recursive: true });
    fs.writeFileSync(path.join(fx.repo, FILE), Array.from({ length: 30 }, (_, i) => `const line${i + 1} = ${i + 1};\n`).join(''));
    fs.appendFileSync(path.join(fx.g, 'comments.jsonl'), `${JSON.stringify({ id: 'k30', at: '2026-11-28T03:30:00Z', by: 'reviewer:thermos', file: FILE, line: 7, end_line: null, side: 'new', commit: null, kind: 'review',
      rule: null, severity: 'major', blocking: false, body: 'Name this constant.', status: 'open', assignee: null, replies: [] })}\n`);
    const text = ['**ai_sloth: where the bug is**', '**What happened:**', `- The bug is at ${FILE}:3 and the loop at ${FILE}:10-12.`, '- See comment:k30, note:n4 and doc:design-notes.',
      '- Not files: gone/missing.js:5, https://example.com:8080/a.js:12 and localhost:3000.', '**Nothing needed**'].join('\n');
    fs.appendFileSync(path.join(fx.g, 'inbox.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), from: T.SESSION, kind: 'info', text, report: null, by: 'test' })}\n`);
    await T.js(`document.querySelector('#doc-head [data-tab-kind="chat"]')?.click()`);
    await T.until('the message shows its links', `${NOTE}?.querySelectorAll('.fileref').length === 3`, 20000);
    await T.until('the paths are looked up', `${NOTE}.querySelectorAll('button.fileref').length === 2`, 10000);
    assert.deepEqual(await T.js(`return [...${NOTE}.querySelectorAll('.fileref')].map((e) => [e.dataset.path, e.dataset.line, e.dataset.end ?? null, e.tagName === 'BUTTON'])`),
      [[FILE, '3', null, true], [FILE, '10', '12', true], ['gone/missing.js', '5', null, false]], 'only the files that exist are links');
    assert.deepEqual(await T.js(`return [...${NOTE}.querySelectorAll('.ref')].map((e) => [e.dataset.ref, e.tagName === 'BUTTON'])`),
      [['comment:k30', true], ['note:n4', true], ['doc:design-notes', true]]);
    assert.deepEqual(await T.js(`return [...${NOTE}.querySelectorAll('[data-kind="web"], .fileref, .ref')].map((e) => e.dataset.link || e.textContent).filter((t) => /8080|localhost/.test(t))`), ['https://example.com:8080/a.js:12'], 'a web address stays one link; a bare host is plain text');
    assert.equal(await T.js(`return document.querySelector('#chat').textContent.includes('localhost:3000')`), true);
    await T.shot('w22-links-chat');
  });

  step('w22 a click on path:line opens the file beside the chat at that line, lit', async () => {
    await T.js(`[...${NOTE}.querySelectorAll('button.fileref')].find((e) => e.dataset.line === '3').click()`);
    await T.until('the file is open beside the chat', `!!document.querySelector('.doc-tab[data-key="file:${FILE}"]') && S.layout.groups.length >= 2`, 15000);
    await T.until('the cursor is on line 3', `${editorOf}?.getPosition().lineNumber === 3`, 10000);
    assert.deepEqual(await T.js(`const f = Layout.groupOf(S.layout, 'file:${FILE}'), c = Layout.groupOf(S.layout, 'chat'); return [f.id !== c.id, !!f.tabs.find((t) => t.key === 'file:${FILE}').temporary]`), [true, true], 'not in the chat\'s own group, and temporary there');
    await T.until('the line is lit, the caret in the editor', `document.querySelectorAll('${LIT}').length === 1 && ${editorOf}.hasTextFocus()`, 3000);
    await T.sleep(2500);
    assert.equal(await T.js(`return document.querySelectorAll('${LIT}').length`), 1, 'it stays lit while the caret is on it');
    await T.js(`${editorOf}.setPosition({ lineNumber: 1, column: 1 })`);
    await T.until('the caret moved away: it goes out', `document.querySelectorAll('${LIT}').length === 0`, 3000);
    await T.click('#doc-head [data-key="chat"] button');
    await T.until('the chat\'s × closed it; the file stays', `!Layout.groupOf(S.layout, 'chat') && !document.querySelector('#view-chat').getClientRects().length && !!document.querySelector('.doc-tab[data-key="file:${FILE}"]')`);
    await T.click('#activity [data-id="chat"]');
    await T.until('the Chats sidebar tab shows the Chats menu', `!!document.querySelector('#grp-chats [data-chat="${T.SESSION}"]')?.getClientRects().length`);
    await T.click(`#grp-chats [data-chat="${T.SESSION}"]`);
    await T.until('the session in the Chats menu opens it again', `activeTab()?.key === 'chat' && document.querySelector('#view-chat').getClientRects().length > 0`);
  });

  step('w22 a range lights all its lines', async () => {
    await T.js(`document.querySelector('#doc-head [data-tab-kind="chat"]')?.click()`);
    await T.js(`[...${NOTE}.querySelectorAll('button.fileref')].find((e) => e.dataset.end === '12').click()`);
    await T.until('the three lines are lit', `document.querySelectorAll('${LIT}').length === 3`, 10000);
    assert.equal(await T.js(`return ${editorOf}.getPosition().lineNumber`), 10);
  });

  step('w22 a ctrl+click opens the file as a new kept tab in the background in the pane you are in: the temporary tab stays, the shown tabs and the keyboard stay where they were', async () => {
    const OTHER = 'review/other.js', MORE = `[...document.querySelectorAll('#items .note')].find((n) => n.textContent.includes('one more file'))`;
    fs.writeFileSync(path.join(fx.repo, OTHER), 'const other = 1;\n');
    fs.appendFileSync(path.join(fx.g, 'inbox.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), from: T.SESSION, kind: 'info', text: `**ai_sloth: one more file**\n**What happened:**\n- Also ${OTHER}:1.\n**Nothing needed**`, report: null, by: 'test' })}\n`);
    await T.js(`document.querySelector('#doc-head [data-tab-kind="chat"]')?.click()`);
    await T.until('its link', `!!${MORE}?.querySelector('button.fileref')`, 20000);
    const shown = `JSON.stringify([S.layout.focus, S.layout.groups.filter((g) => g.tabs.some((t) => t.key !== 'file:${OTHER}')).map((g) => [g.id, g.active, g.tabs.filter((t) => t.temporary).map((t) => t.key)])])`;
    const before = await T.js(`${MORE}.querySelector('button.fileref').scrollIntoView({ block: 'center' }); msg.focus(); return ${shown}`);
    await T.sleep(400);
    const [x, y] = await T.js(`const r = ${MORE}.querySelector('button.fileref').getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]`);
    T.wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1, modifiers: ['control'] });
    T.wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1, modifiers: ['control'] });
    await T.until('its tab, in the pane you are in', `Layout.groupOf(S.layout, 'file:${OTHER}')?.id === S.layout.focus`, 10000);
    assert.deepEqual(await T.js(`return [${shown}, document.activeElement === msg, !Layout.groupOf(S.layout, 'file:${OTHER}').tabs.find((t) => t.key === 'file:${OTHER}').temporary]`), [before, true, true],
      'a new kept tab; no tab switched, the temporary tab is still there, the message box keeps the keyboard');
    T.wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1, modifiers: ['control'] });
    T.wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1, modifiers: ['control'] });
    await T.sleep(300);
    assert.deepEqual(await T.js(`return [document.querySelectorAll('#doc-head [data-key="file:${OTHER}"]').length, ${shown}]`), [1, before], 'again: already open, so nothing moves and no second tab');
    await T.js(`closeTab('file:${OTHER}', Layout.groupOf(S.layout, 'file:${OTHER}').id)`);
  });

  step('w22 a click on a card, a table, a link or plain text in the chat never puts the keyboard in the message box; a letter typed with nothing focused lands there', async () => {
    await T.js(`document.querySelector('#doc-head [data-tab-kind="chat"]')?.click(); document.activeElement?.blur()`);
    assert.notEqual(await T.js(`return document.activeElement?.id`), 'msg', 'the Chat tab does not take the keyboard to the box');
    for (const sel of [`${NOTE}.querySelector('p, li')`, `document.querySelector('#items .note')`, `document.querySelector('#items table, #items .bubble')`, `document.querySelector('#card:not([hidden])')`,
      `[...${NOTE}.querySelectorAll('button.fileref')].find((e) => e.dataset.line === '3')`]) {
      await T.js(`document.querySelector('#doc-head [data-tab-kind="chat"]')?.click()`);
      const at = await T.js(`const e = ${sel}; if (!e) return null; e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return [Math.round(r.left + Math.min(4, r.width / 2)), Math.round(r.top + r.height / 2)]`);
      if (!at) continue;
      T.mouseClick(...at);
      await T.sleep(300);
      assert.notEqual(await T.js(`return document.activeElement?.id`), 'msg', `a click on ${sel} took the keyboard to the message box`);
    }
    await T.js(`document.querySelector('#doc-head [data-tab-kind="chat"]')?.click(); msg.value = ''; document.activeElement?.blur()`);
    T.key('q');
    await T.until('the letter in the box, the box focused', `document.activeElement === msg && msg.value === 'q'`, 3000);
    await T.js(`msg.value = ''; msg.dispatchEvent(new Event('input', { bubbles: true })); msg.blur()`);
  });

  step('w22 comment:k30 opens the file at that comment, with the comment open on its line', async () => {
    await T.js(`document.querySelector('#doc-head [data-tab-kind="chat"]')?.click()`);
    await T.js(`[...${NOTE}.querySelectorAll('button.ref')].find((e) => e.dataset.ref === 'comment:k30').click()`);
    await T.until('the cursor is on line 7 with the comment card', `${editorOf}?.getPosition().lineNumber === 7 && !!document.querySelector('.monaco-editor .cm-card[data-comment="k30"]')`, 15000);
  });

  step('w22 note: and doc: go to what the Notes part registers', async () => {
    await T.js(`window.__opened = []; window.__kept = { note: LINK_RULES.note.opens, doc: LINK_RULES.doc.opens }; LINK_RULES.note.opens = (id) => window.__opened.push('note:' + id); LINK_RULES.doc.opens = (id) => window.__opened.push('doc:' + id);
      document.querySelector('#doc-head [data-tab-kind="chat"]')?.click();`);
    await T.js(`[...${NOTE}.querySelectorAll('button.ref')].filter((e) => !e.dataset.ref.startsWith('comment')).forEach((e) => e.click())`);
    await T.until('both links told where to go', `window.__opened.length === 2`, 3000);
    assert.deepEqual(await T.js(`return window.__opened`), ['note:n4', 'doc:design-notes']);
    await T.js(`LINK_RULES.note.opens = window.__kept.note; LINK_RULES.doc.opens = window.__kept.doc`);
  });

  step('w22 Ask in chat opens a box at the selection with the lines\' address; Esc closes it and the chat box is untouched', async () => {
    await T.click(`#doc-head [data-key="file:${FILE}"]`);
    await T.until('the file in front', `!!${editorOf}`, 5000);
    await T.js(`const ed = ${editorOf}; ed.setSelection(new monaco.Selection(5, 1, 7, 8)); msg.value = 'why'; ed.getAction('sloth.ask-chat').run();`);
    await T.until('the box with the address', `document.querySelector('[data-ask-box]')?.textContent.includes('file:${FILE}#L5-L7')`, 5000);
    await T.js(`document.querySelector('[data-ask-box] textarea').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return 1`);
    await T.until('closed', `!document.querySelector('[data-ask-box]')`);
    assert.equal(await T.js(`return msg.value`), 'why');
    await T.js(`msg.value = ''; msg.dispatchEvent(new Event('input', { bubbles: true }))`);
    fs.rmSync(path.join(fx.repo, 'review'), { recursive: true, force: true });
  });

  step('w22 the way agents write it: a bare file name, in backticks or not, is a link to the one file deep in the folder with that name', async () => {
    const DEEP = 'review/deep/tool-context.ts', BARE = `[...document.querySelectorAll('#items .note')].find((n) => n.textContent.includes('the bare name'))`;
    fs.mkdirSync(path.join(fx.repo, 'review', 'deep'), { recursive: true });
    fs.writeFileSync(path.join(fx.repo, DEEP), Array.from({ length: 50 }, (_, i) => `// line ${i + 1}\n`).join(''));
    fs.writeFileSync(path.join(fx.repo, 'review', 'deep', 'seed-master.ts'), 'x\n'.repeat(20));
    fs.appendFileSync(path.join(fx.g, 'inbox.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), from: T.SESSION, kind: 'info',
      text: '**ai_sloth: the bare name**\n**What happened:**\n- Found at `tool-context.ts:44` and seed-master.ts:9 in prose.\n**Nothing needed**', report: null, by: 'test' })}\n`);
    await T.js(`document.querySelector('#doc-head [data-tab-kind="chat"]')?.click()`);
    await T.until('both become links', `${BARE}?.querySelectorAll('button.fileref').length === 2`, 20000);
    assert.deepEqual(await T.js(`return [...${BARE}.querySelectorAll('button.fileref')].map((e) => [e.dataset.path, e.dataset.line])`),
      [[DEEP, '44'], ['review/deep/seed-master.ts', '9']], 'each opens the one file that ends with that name');
    await T.shot('w22-bare-name-link');
    await T.js(`${BARE}.querySelector('button.fileref').click()`);
    await T.until('the deep file opens at line 44', `[...G.values()].find((g) => g.codeKey === 'file:${DEEP}')?.code?.getPosition().lineNumber === 44`, 15000);
    fs.rmSync(path.join(fx.repo, 'review'), { recursive: true, force: true });
  });
};
