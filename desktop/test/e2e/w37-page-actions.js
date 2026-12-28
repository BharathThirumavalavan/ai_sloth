const { clipboard } = require('electron');

module.exports = (step, T) => {
  const { fx, assert, fs, path } = T;
  const G = '.egroup.focus';
  const ACT = (id) => `${G} :is([data-action="${id}"], [data-act="${id}"])`;
  const menu = () => T.js(`return [...document.querySelectorAll('${G} [data-edit] [data-act]')].map((b) => b.dataset.act + ':' + b.dataset.variant)`);
  const ROW = (v) => `[role=menu][aria-label="More actions"] [data-value="${v}"]`;
  const REVIEW = '[role=menu][aria-label="Review"]';
  const pick = async (pre, v) => { await T.click(ACT(`${pre}-more`)); await T.until('the ⋮ menu', `!!document.querySelector('${ROW(v)}')`); await T.click(ROW(v)); };
  const topBar = () => T.js(`return [...document.querySelectorAll('#doc-head [data-action]')].map((b) => b.dataset.action)`);
  const look = (id) => T.js(`return [document.querySelector('${ACT(id)}')?.dataset.variant, document.querySelector('${ACT(id)} .icon')?.textContent, document.querySelector('${ACT(id)}')?.dataset.tip]`);
  const filled = () => T.js(`return [...document.querySelectorAll('${G} .page-actions button[data-variant="filled"]')].map((b) => b.dataset.action || b.dataset.act || b.id)`);
  const floats = () => T.js(`return [...document.querySelectorAll('${G} .page-actions [data-group]')].map((g) => [...g.querySelectorAll('[data-action]')].map((b) => b.dataset.action)).filter((g) => g.length)`);
  const NOTE = { id: 'global:Graph layout.md', title: 'Graph layout', text: 'Lay the nodes out left to right by stage.\n\nLong chains wrap onto a second row.' };
  const NOTE_FILE = path.join(fx.root, 'notepads', 'Graph layout.md'), saved = () => fs.readFileSync(NOTE_FILE, 'utf8');
  const openNote = async () => {
    if (!fs.existsSync(NOTE_FILE)) { fs.mkdirSync(path.dirname(NOTE_FILE), { recursive: true }); fs.writeFileSync(NOTE_FILE, NOTE.text); }
    await T.js(`await refreshGlobals(); return 1`);
    await T.js(`showPad(${JSON.stringify(NOTE.id)})`);
    await T.until('the guideline', `document.querySelector('#pad-body .pad-entry')?.dataset.entry === ${JSON.stringify(NOTE.id)} && !!document.querySelector('${ACT('note-edit')}:not([disabled])')`, 10000);
  };
  const MD = path.join(fx.repo, 'w37-guide.md');

  step('W37 the top bar holds only Split Right and the open tabs, on the chat and on a note', async () => {
    await T.click('#doc-head [data-key="chat"]');
    await T.until('the chat\'s top bar: Split Right and the open tabs', async () => JSON.stringify(await topBar()) === '["split","tabs"]', 5000);
    await openNote();
    assert.deepEqual(await topBar(), ['split', 'tabs'], 'a note');
    assert.deepEqual([await floats(), await menu()], [[], ['note-edit:fab']], 'the M3 FAB, Edit, alone');
    await T.until('risen in', `((b, g) => Math.round(g.bottom - b.bottom) === 24)(document.querySelector('${ACT('note-edit')}').getBoundingClientRect(), document.querySelector('${G} .group-body').getBoundingClientRect())`);
    assert.deepEqual(await T.js(`const b = document.querySelector('${ACT('note-edit')}').getBoundingClientRect(), g = document.querySelector('${G} .group-body').getBoundingClientRect(); return [g.right - b.right, g.bottom - b.bottom, b.height].map(Math.round)`),
      [24, 24, 56], 'a 56px FAB at the page\'s bottom right');
    await T.shot('w37-note');
  });

  step('W37 every other page keeps the top bar to Split Right and the open tabs: a file, the Rules page, search results, Import from this device, Settings, a session', async () => {
    const pages = [['a file', `openFile('app/names.js')`, 'file:app/names.js'], ['the Rules page', 'openRules()', 'rules'], ['search results', 'openResults()', 'results'],
      ['Import from this device', `Settings.open('import')`, 'settings'], ['Settings', 'Settings.open()', 'settings'], ['a session', `go('peek', { role: '${T.SESSION}' })`, `session:${T.SESSION}`]];
    for (const [name, open, key] of pages) {
      await T.js(open);
      await T.until(name, `activeTab()?.key === ${JSON.stringify(key)}`, 10000);
      assert.deepEqual(await topBar(), ['split', 'tabs'], name);
    }
    await T.js(`hideSession('${T.SESSION}'); go('chat')`);
  });

  step('W37 guideline: the edit FAB at rest opens it in the editor; there a filled Save and a ⋮ menu with Discard and Delete, both plain; Delete asks in the delete dialog; Cancel, Discard, Save and Ctrl+S', async () => {
    await openNote();
    assert.deepEqual(await look('note-edit'), ['fab', 'edit', 'Edit this guideline']);
    assert.deepEqual(await filled(), [], 'nothing highlighted at rest');
    await T.click(ACT('note-edit'));
    const ED = `window.monaco?.editor.getEditors().find((e) => e.getModel()?.uri.scheme === 'note-edit' && e.getDomNode().isConnected)`, dirty = `document.querySelector('.doc-tab[data-key="note-edit:${NOTE.id}"]').classList.contains('dirty')`;
    await T.until('editing, in an editor tab', `activeTab()?.key === 'note-edit:${NOTE.id}' && !document.querySelector('#pad-box').offsetParent && ${ED}?.getValue() === ${JSON.stringify(NOTE.text)} && !!document.querySelector('${ACT('note-save')}')`, 10000);
    assert.deepEqual(await menu(), ['note-save:filled', 'note-more:standard'], 'the editor tab\'s spot: a filled Save and a ⋮');
    assert.deepEqual(await filled(), ['note-save'], 'Save is the only filled button');
    await T.click(ACT('note-more'));
    await T.until('the ⋮ menu, above it', `((m, b) => m && m.getBoundingClientRect().bottom <= b.getBoundingClientRect().top)(document.querySelector('[role=menu][aria-label="More actions"]'), document.querySelector('${ACT('note-more')}'))`);
    assert.deepEqual(await T.js(`const m = document.querySelector('[role=menu][aria-label="More actions"]'); return [[...m.querySelectorAll('[role=menuitem]')].map((r) => r.dataset.value + ':' + r.textContent + ':' + r.classList.contains('text-error')), !!m.querySelector('[role=separator]')]`),
      [['note-discard:undoDiscard:false', 'note-delete:deleteDelete:false'], true], 'Discard, then Delete below a divider, both plain');
    await T.shot('w37-note-editing');
    await T.click(ROW('note-delete'));
    await T.until('asks in the delete dialog', `[...document.querySelectorAll('dialog[open]')].some((d) => d.textContent.includes('Delete Graph layout?'))`);
    await T.shot('w37-note-delete-ask');
    await T.js(`[...document.querySelectorAll('dialog[open] button')].find((b) => b.textContent.trim() === 'Cancel').click(); return 1`);
    await T.until('Cancel: back to editing, nothing removed', `!document.querySelector('dialog[open]') && !!document.querySelector('${ACT('note-save')}')`);
    assert.equal(fs.existsSync(NOTE_FILE), true, 'Cancel removes nothing');
    await T.js(`${ED}.setValue('thrown away')`);
    await T.until('not saved', dirty);
    await pick('note', 'note-discard');
    await T.until('Discard: the editor closes and the page shows the note as it was', `!Layout.groupOf(S.layout, 'note-edit:${NOTE.id}') && activeTab()?.key === 'note:${NOTE.id}' && !document.querySelector('#pad-body .pad-text').textContent.includes('thrown away')`);
    await T.click(ACT('note-edit'));
    await T.until('editing again, the saved text', `${ED}?.getValue() === ${JSON.stringify(NOTE.text)} && !!document.querySelector('${ACT('note-save')}')`, 10000);
    await T.js(`${ED}.setValue(${JSON.stringify(`${NOTE.text}\n\nSaved from W37.`)})`);
    await T.click(ACT('note-save'));
    await T.until('saved: the dot goes, the note shows it', `!${dirty} && document.querySelector('#pad-body .pad-text').textContent.includes('Saved from W37.')`);
    assert.equal(saved().endsWith('Saved from W37.'), true);
    await T.js(`${ED}.setValue(${JSON.stringify(NOTE.text)}); ${ED}.focus()`);
    T.key('s', ['control']);
    await T.until('Ctrl+S saves: put back', `!${dirty} && !document.querySelector('#pad-body .pad-text').textContent.includes('Saved from W37.')`);
    await T.js(`Tabs.close('note-edit:${NOTE.id}')`);
  });

  step('W37 a selection on a guideline shows the one icon toolbar (Copy, then Ask in chat); no Copy all pill; Ask opens the comment box at the selection; Ctrl+A selects the page only', async () => {
    await openNote();
    const PILL = '#reply-pill', P = '#pad-body .pad-text p';
    const select = () => T.js(`document.activeElement?.blur(); const p = document.querySelector('${P}'), r = document.createRange(); r.selectNodeContents(p); getSelection().removeAllRanges(); getSelection().addRange(r);
      const b = p.getBoundingClientRect(); p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: b.left + 4, clientY: b.top + 4 })); return 1`);
    assert.equal(await T.js(`return !!document.querySelector('${G} .sel-pill')`), false, 'no Copy all pill');
    await select();
    await T.until('the toolbar shows', `!!document.querySelector('${PILL}')`);
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('${PILL} button')].map((b) => [b.dataset.act, b.textContent, b.dataset.tip])`),
      [['copy', 'content_copy', 'Copy'], ['ask', 'forum', 'Ask in chat']], 'icons only, their names on hover');
    await T.shot('w37-selection');
    await T.click(`${PILL} [data-act="copy"]`);
    await T.until('copied', async () => (await clipboard.readText()) === NOTE.text.split('\n')[0]);
    await select();
    await T.until('the toolbar again', `!!document.querySelector('${PILL}')`);
    await T.click(`${PILL} [data-act="ask"]`);
    await T.until('the ask box at the selection, with the quote and a Goes to picker', `document.querySelector('[data-ask-box] .reply-quote')?.textContent === ${JSON.stringify(NOTE.text.split('\n')[0])} && !!document.querySelector('[data-ask-box] [data-goes-to]') && document.activeElement === document.querySelector('[data-ask-box] textarea')`);
    await T.shot('w37-ask-inline');
    T.key('Escape');
    await T.until('Esc closes it', `!document.querySelector('[data-ask-box]')`);
    await T.js(`getSelection().removeAllRanges()`);
    T.key('a', ['control']);
    await T.until('Ctrl+A selects the page only', `getSelection().toString().includes(document.querySelector('#pad-body .pad-text').innerText.trim()) && getSelection().getRangeAt(0).commonAncestorContainer.closest?.('#pad-body') !== null`);
    await T.js(`getSelection().removeAllRanges()`);
    await T.js(`REPLY.ask('from the note'); return 1`);
    await T.until('right-click Ask in chat opens the chat with the cursor in the message box', `document.activeElement === msg && msg.getClientRects().length > 0 && !!document.querySelector('#reply-strip:not([hidden])')`);
    await T.js(`REPLY.clear(); return 1`);
  });

  step('W37 Ctrl+F opens the find pill on a note: the count, next and previous, no matches, and Esc clears then closes', async () => {
    await openNote();
    const BAR = '#view-pad .fv-find';
    assert.equal(await T.js(`return document.querySelector('${BAR}').getClientRects().length`), 0, 'nothing shows while closed');
    T.key('f', ['control']);
    await T.until('open, the keyboard in it', `document.activeElement.matches('${BAR} input') && document.querySelector('${BAR}').classList.contains('open')`);
    const type = (q) => T.js(`const i = document.querySelector('${BAR} input'); i.value = ${JSON.stringify(q)}; i.dispatchEvent(new Event('input'))`);
    const count = () => T.text(`${BAR} [data-count]`);
    await type('o');
    assert.match(await count(), /^1 of \d+$/);
    const total = Number((await count()).split(' of ')[1]);
    await T.click(`${BAR} [aria-label="The next match (Enter)"]`);
    assert.equal(await count(), `2 of ${total}`);
    await T.click(`${BAR} [aria-label="The match before (Shift+Enter)"]`);
    await T.click(`${BAR} [aria-label="The match before (Shift+Enter)"]`);
    assert.equal(await count(), `${total} of ${total}`, 'wraps round');
    await T.js(`document.querySelector('${BAR} input').focus()`);
    await T.shot('w37-find-open');
    await type('zoom level');
    assert.deepEqual([await count(), await T.js(`return [...document.querySelectorAll('${BAR} button:disabled')].map((b) => b.textContent)`)], ['No results', ['arrow_upward', 'arrow_downward']]);
    await T.shot('w37-find-none');
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('${BAR} [aria-pressed]')].map((b) => [b.textContent, b.getAttribute('aria-label'), b.getAttribute('aria-pressed')])`),
      [['match_case', 'Match case (Alt+C)', 'false'], ['match_word', 'Whole word (Alt+W)', 'false'], ['regular_expression', 'Regular expression (Alt+R)', 'false']]);
    assert.equal(await T.js(`return document.querySelector('${BAR} [aria-label="Clear"]').hidden`), false, 'the search bar offers Clear while it holds text');
    await type('o');
    const words = Number((await count()).split(' of ')[1]);
    await T.js(`document.querySelector('${BAR} input').focus()`);
    T.key('w', ['alt']);
    await T.until('whole word on', `document.querySelector('${BAR} [data-key="w"]').getAttribute('aria-pressed') === 'true'`);
    assert.ok(/^1 of \d+$|^No results$/.test(await count()) && (await count()) !== `1 of ${words}`, 'a whole word "o" finds fewer than every "o"');
    T.key('w', ['alt']);
    await T.click(`${BAR} [data-key="r"]`);
    await type('l[ao]y');
    assert.match(await count(), /^1 of \d+$/, 'a regular expression finds');
    await type('l[ao');
    assert.equal(await count(), 'No results', 'one that cannot be read finds nothing');
    await T.click(`${BAR} [data-key="r"]`);
    await T.shot('w37-find-options');
    T.key('Escape');
    await T.until('the first Esc clears', `document.querySelector('${BAR} input').value === '' && document.querySelector('${BAR}').classList.contains('open')`);
    T.key('Escape');
    await T.until('the second closes', `!document.querySelector('${BAR}').classList.contains('open')`);
  });

  step('W37 Ctrl+F opens the same pill on a Markdown preview and on the chat', async () => {
    fs.writeFileSync(MD, '# Guide\n\nThe crew lead reads **this** first.\n');
    await T.js(`openFile('w37-guide.md')`);
    await T.until('the preview', `document.querySelector('#view-file .fv-md strong')?.textContent === 'this'`, 10000);
    await T.js(`document.activeElement?.blur()`);
    T.key('f', ['control']);
    await T.until('the preview\'s pill', `document.activeElement.matches('#view-file .fv-find.open input')`);
    await T.js(`const i = document.activeElement; i.value = 'crew'; i.dispatchEvent(new Event('input'))`);
    assert.equal(await T.text('#view-file .fv-find [data-count]'), '1 of 1');
    T.key('Escape');
    T.key('Escape');
    await T.click('#doc-head [data-key="chat"]');
    await T.until('the chat', `document.querySelector('#view-chat').getClientRects().length > 0`);
    await T.js(`document.activeElement?.blur()`);
    T.key('f', ['control']);
    await T.until('the chat\'s pill', `document.activeElement.matches('#chat-find .fv-find.open input')`);
    await T.js(`const i = document.activeElement; i.value = 'the'; i.dispatchEvent(new Event('input'))`);
    assert.match(await T.text('#chat-find .fv-find [data-count]'), /^1 of \d+$/);
    await T.shot('w37-find-chat');
    T.key('Escape');
    T.key('Escape');
    await T.until('closed', `!document.querySelector('#chat-find .fv-find').classList.contains('open')`);
  });

  step('W37 Markdown: one plain floating button switches preview and source; the same button changes its icon in place', async () => {
    await T.js(`openFile('w37-guide.md')`);
    await T.until('the preview', `!!document.querySelector('${ACT('md-view')}') && !!document.querySelector('#view-file .fv-md')`, 10000);
    assert.deepEqual(await topBar(), ['split', 'tabs']);
    assert.deepEqual(await look('md-view'), ['standard', 'code', 'Show the source']);
    assert.deepEqual(await filled(), [], 'nothing highlighted at rest');
    await T.shot('w37-md-preview');
    await T.js(`document.querySelector('${ACT('md-view')}')._w37 = 1`);
    await T.click(ACT('md-view'));
    await T.until('the source', `!!document.querySelector('#file-body .monaco-editor') && document.querySelector('${ACT('md-view')} .icon').textContent === 'visibility'`, 10000);
    assert.deepEqual(await look('md-view'), ['standard', 'visibility', 'Show the preview']);
    assert.equal(await T.js(`return document.querySelector('${ACT('md-view')}')._w37`), 1, 'the same button, moved to its new state');
    await T.shot('w37-md-raw');
    await T.click(ACT('md-view'));
    await T.until('the preview again', `!!document.querySelector('#view-file .fv-md')?.getClientRects().length`);
    await T.js(`Tabs.close('file:w37-guide.md')`);
    fs.rmSync(MD);
  });

  step('W37 diff: the Review menu (the view, Discard) and the comment toggle float at the bottom right; Send comments shows at the bottom centre only once a comment exists, with its count', async () => {
    const file = path.join(fx.repo, 'app/reminders.js'), was = fs.readFileSync(file, 'utf8');
    fs.writeFileSync(file, `${was}// w37\n`);
    try {
      await T.openTab('scm');
      await T.js(`dispatchEvent(new Event('focus'))`);
      await T.until('listed', `!!document.querySelector('#grp-changes .scm-file[data-path="app/reminders.js"]')`, 15000);
      await T.click('#grp-changes .scm-file[data-path="app/reminders.js"]');
      await T.until('the diff', `!!document.querySelector('${ACT('diff-menu')}') && D.diff?.getLineChanges()?.length > 0`, 15000);
      assert.deepEqual(await topBar(), ['split', 'tabs']);
      const firstLine = `D.diff.getModifiedEditor().getTopForLineNumber(1)`, topBefore = await T.js(`return ${firstLine}`);
      await T.js(`D.diff.getModifiedEditor().focus()`);
      T.key('f', ['control']);
      await T.until('the search bar on the change', `document.activeElement.matches('#diff-body .fv-find.open input')`);
      T.wc.insertText('w37');
      await T.until('its count', `document.querySelector('#diff-body .fv-find.open [data-count]').textContent === '1 of 1'`);
      await T.shot('w37-find-diff');
      assert.deepEqual(await T.js(`const bar = document.querySelector('#diff-body .fv-find.open'); return [document.querySelectorAll('.find-widget').length, bar.querySelector('[aria-label="Replace"]').getClientRects().length, cssHex('color-primary', bar) === cssHex('sec-scm')]`), [0, 0, true], 'no box of the editor\'s, no Replace, the Source Control colour');
      T.key('Escape');
      await T.until('closed, the lines back in their place', `!document.querySelector('#diff-body .fv-find.open') && ${firstLine} === ${topBefore}`);
      await T.sleep(300);
      const hover = `const ed = D.diff.getModifiedEditor(), n = ed.getModel().getLineCount() - 1; ed.revealLine(n); await new Promise((r) => requestAnimationFrame(r));
        const p = ed.getScrolledVisiblePosition({ lineNumber: n, column: 1 }), b = ed.getDomNode().getBoundingClientRect(), t = ed.getDomNode().querySelector('.view-lines');
        for (const k of ['pointermove', 'mousemove']) t.dispatchEvent(new MouseEvent(k, { bubbles: true, clientX: b.left + p.left + 60, clientY: b.top + p.top + p.height / 2 }));
        await new Promise((r) => setTimeout(r, 100)); const bar = document.querySelector('.diff-block');
        const r = bar.getBoundingClientRect(), mid = prefs.split ? Math.abs((r.left + r.right) / 2 - b.left) <= 1 : Math.abs(r.left - b.left - 4) <= 1;
        const c = changeAt(false, n), at = ed.getScrollTop(), s = Math.max(ed.getTopForLineNumber(Math.max(c.modifiedStartLineNumber, 1)), at);
        const e = Math.min(ed.getBottomForLineNumber(Math.max(c.modifiedEndLineNumber, c.modifiedStartLineNumber, 1)), at + ed.getLayoutInfo().height);
        return [!bar.hidden, [...bar.querySelectorAll('[data-block]')].map((x) => x.dataset.block + ':' + x.querySelector('.icon').textContent), mid, Math.abs((r.top + r.bottom) / 2 - (b.top + (s + e) / 2 - at)) <= 1]`;
      assert.deepEqual(await T.js(hover), [true, ['discard:undo', 'stage:add'], true, true], 'hovering a changed block shows Discard block and Stage block, centred on the line between the sides (left margin in one column), halfway down the block\'s visible part');
      await T.click('.diff-block [data-block="discard"]');
      await T.until('Discard block asks first', `!!document.querySelector('[data-scm-dialog="discard-change"]')`);
      await T.js(`[...document.querySelectorAll('[data-scm-dialog="discard-change"] button')].find((b) => b.textContent.trim() === 'Cancel').click(); return 1`);
      await T.until('cancelled: the change stays', `!document.querySelector('[data-scm-dialog="discard-change"]') && D.diff.getLineChanges().length > 0`);
      assert.equal(await T.js(`return !!document.querySelector('${ACT('review')}')`), false, 'no Send comments without a comment');
      const on = await T.js(`return prefs.split`);
      assert.deepEqual(await floats(), [['diff-menu', 'diff-review']], 'one pill: the Review menu, then the comment toggle');
      assert.deepEqual(await look('diff-menu'), ['quiet', 'keyboard_arrow_down', 'Review: the diff view, and discarding the changes']);
      assert.deepEqual(await look('diff-review'), ['quiet', 'rate_review', 'Comments: click to comment on lines']);
      assert.deepEqual(await filled(), [], 'nothing highlighted at rest');
      await T.shot('w37-diff-none');
      await T.click(ACT('diff-menu'));
      await T.until('the Review menu opens', `!!document.querySelector('${REVIEW} [data-value="discard"]')`);
      assert.deepEqual(await T.js(`return [...document.querySelectorAll('${REVIEW} [data-value]')].map((r) => [r.dataset.value, r.querySelector('.flex-1').textContent, r.querySelector('.icon').textContent, r.getAttribute('aria-checked')])`),
        [['split', 'Side by side', 'vertical_split', String(on)], ['inline', 'One column', 'view_agenda', String(!on)], ['discard', 'Discard all changes in this file', 'undo', null]], 'the two views, the one shown checked, then Discard');
      assert.deepEqual(await T.js(`const r = (e) => e.getBoundingClientRect(), fits = (b) => b.width > 0 && b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight;
        const m = r(document.querySelector('${REVIEW}')), b = r(document.querySelector('${ACT('diff-menu')}')); return [fits(m), fits(b), m.bottom <= b.top, document.querySelector('${ACT('diff-menu')}').getAttribute('aria-expanded')]`),
        [true, true, true, 'true'], 'the menu opens above its button; both lie fully inside the window');
      await T.shot('w37-diff-review-menu');
      await T.click(`${REVIEW} [data-value="${on ? 'inline' : 'split'}"]`);
      await T.until('switched, the menu closed', `document.querySelector('#diff-body .monaco-diff-editor').classList.contains('side-by-side') === ${!on} && !document.querySelector('${REVIEW}')`);
      await T.diffView(on);
      const line = await T.js(`return D.diff.getLineChanges()[0].modifiedStartLineNumber`);
      await T.click(ACT('diff-review'));
      const [gx, gy] = await T.js(`const ed = D.diff.getModifiedEditor(); ed.revealLine(${line}); await new Promise((r) => requestAnimationFrame(r));
        const p = ed.getScrolledVisiblePosition({ lineNumber: ${line}, column: 1 }), b = ed.getDomNode().getBoundingClientRect(), L = ed.getLayoutInfo();
        return [Math.round(b.left + L.glyphMarginLeft + L.glyphMarginWidth / 2), Math.round(b.top + p.top + p.height / 2)]`);
      T.wc.sendInputEvent({ type: 'mouseMove', x: gx, y: gy });
      await T.until('the + beside the line', `!!document.querySelector('#diff-body .rv-glyph')`);
      assert.deepEqual(await T.js(`const s = getComputedStyle(document.querySelector('#diff-body .rv-glyph'), '::before'); return [s.content, s.fontFamily, s.borderRadius]`),
        ['"add_comment"', '"Material Symbols Rounded"', '9999px'], 'the + is a Material Symbols icon in a round shape');
      await T.shot('w37-diff-plus');
      T.wc.sendInputEvent({ type: 'mouseMove', x: 5, y: 400 });
      await T.js(`const ed = D.diff.getModifiedEditor(); ed.setPosition({ lineNumber: ${line}, column: 1 }); ed.focus(); return ed.getAction('sloth.comment').run()`);
      await T.until('the box, with the keyboard in it', `!!document.querySelector('.rv-in') && document.activeElement === document.querySelector('.rv-in')`);
      await T.js(`const t = document.querySelector('.rv-in'); t.value = 'w37 note'; t.dispatchEvent(new Event('input'))`);
      T.key('Enter', ['control']);
      await T.until('Send comments shows', `!!document.querySelector('${ACT('review')}')`);
      assert.deepEqual(await T.js(`const b = document.querySelector('${ACT('review')}'), r = b.getBoundingClientRect(), g = document.querySelector('${G} .group-body').getBoundingClientRect();
        return [b.lastChild.textContent, b.querySelector('.icon').textContent, b.getAttribute('aria-label'), b.dataset.tip, Math.abs((r.left + r.right) / 2 - (g.left + g.right) / 2) <= 1]`),
      ['Send comments · 1', 'send', 'Send every comment to a session, to be fixed', 'Send every comment to a session, to be fixed', true]);
      await T.shot('w37-diff-review');
      await T.click(ACT('review'));
      await T.until('sent: Send comments gone', `!document.querySelector('${ACT('review')}')`, 10000);
      await T.click(ACT('diff-review'));
      await T.click(ACT('diff-menu'));
      await T.until('the Review menu', `!!document.querySelector('${REVIEW} [data-value="discard"]')`);
      await T.click(`${REVIEW} [data-value="discard"]`);
      await T.until('Discard asks first, naming the file', `document.querySelector('[data-scm-dialog="discard"] h2')?.textContent === 'Discard changes in reminders.js?'`);
      await T.shot('w37-diff-discard');
      await T.js(`document.querySelector('[data-scm-dialog="discard"] [data-yes]').click()`);
      await T.until('discarded: the change tab closes', `!document.querySelector('${ACT('diff-menu')}')`, 10000);
      const kept = require('node:child_process').execFileSync('git', ['-C', fx.repo, 'show', ':app/reminders.js'], { encoding: 'utf8' });
      assert.equal(fs.readFileSync(file, 'utf8'), kept, 'the file is back as git has it');
    } finally { fs.writeFileSync(file, was); }
  });

  step('W37 diff margin buttons: Discard block, Stage block and the comment + are round M3 icon buttons in the Source Control colour, with tooltips, and they work', async () => {
    const file = path.join(fx.repo, 'app/reminders.js'), was = fs.readFileSync(file, 'utf8');
    fs.writeFileSync(file, `${was}// w37 margin\n`);
    const paint = `const rgb = (c) => { const x = document.createElement('canvas').getContext('2d'); x.fillStyle = c; x.fillRect(0, 0, 1, 1); return [...x.getImageData(0, 0, 1, 1).data].slice(0, 3); };
      const over = (top, base, a) => top.map((v, i) => Math.round(v * a + base[i] * (1 - a)));
      const lum = (c) => c.map((v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }).reduce((t, v, i) => t + v * [0.2126, 0.7152, 0.0722][i], 0);
      const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return Math.round(((x + 0.05) / (y + 0.05)) * 10) / 10; };
      const probe = (css) => { const s = document.createElement('span'); s.style.color = css; D.diffEl.append(s); const c = rgb(getComputedStyle(s).color); s.remove(); return c; };
      const page = rgb(getComputedStyle(D.diff.getModifiedEditor().getDomNode()).backgroundColor);
      const alpha = (c) => { const m = c.match(/[\\d.]+/g); return c.startsWith('rgba') ? Number(m[3]) : 1; };
      const fill = (el, pseudo) => { let at = el, s = getComputedStyle(el, pseudo); while (!alpha(s.backgroundColor) && at.parentElement && at !== D.diffEl) { at = at.parentElement; s = getComputedStyle(at); }
        return alpha(s.backgroundColor) ? over(rgb(s.backgroundColor), page, alpha(s.backgroundColor)) : page; };
      const contrast = (el, pseudo, ink) => { const f = fill(el, pseudo); return [ratio(ink, f), ratio(ink, over(ink, f, 0.08))]; };`;
    try {
      await T.openTab('scm');
      await T.js(`dispatchEvent(new Event('focus'))`);
      await T.until('listed', `!!document.querySelector('#grp-changes .scm-file[data-path="app/reminders.js"]')`, 15000);
      await T.click('#grp-changes .scm-file[data-path="app/reminders.js"]');
      await T.until('the diff', `!!D.diffEl?.isConnected && D.diff?.getLineChanges()?.length > 0`, 15000);
      await T.js(`setReviewing(true); return 1`);
      const [gx, gy] = await T.js(`const ed = D.diff.getModifiedEditor(), n = ed.getModel().getLineCount() - 1; ed.revealLine(n); await new Promise((r) => requestAnimationFrame(r));
        const p = ed.getScrolledVisiblePosition({ lineNumber: n, column: 1 }), b = ed.getDomNode().getBoundingClientRect(), L = ed.getLayoutInfo();
        return [Math.round(b.left + L.glyphMarginLeft + L.glyphMarginWidth / 2), Math.round(b.top + p.top + p.height / 2)]`);
      T.wc.sendInputEvent({ type: 'mouseMove', x: gx, y: gy });
      await T.until('the + beside the line', `!!document.querySelector('#diff-body .rv-glyph')`);
      await T.until('its tooltip', `[...document.querySelectorAll('.monaco-hover')].some((h) => /Comment on line \\d+/.test(h.textContent))`, 5000);
      await T.shot('w37-diff-plus-tip');
      T.wc.sendInputEvent({ type: 'mouseMove', x: gx + 250, y: gy });
      await T.until('the tooltip gone, the + kept', `!!document.querySelector('#diff-body .rv-glyph') && ![...document.querySelectorAll('.monaco-hover')].some((h) => h.checkVisibility())`, 5000);
      await T.shot('w37-diff-plus-margin');
      const [plus, edge] = await T.js(`${paint} const g = document.querySelector('#diff-body .rv-glyph'), s = getComputedStyle(g, '::before'), ed = D.diff.getModifiedEditor(), box = ed.getDomNode().getBoundingClientRect();
        const r = g.getBoundingClientRect(), ink = rgb(s.color), line = [...ed.getDomNode().querySelectorAll('.line-numbers')].find((x) => Math.abs(x.getBoundingClientRect().top - r.top) <= 3);
        const digits = document.createRange(); digits.selectNodeContents(line); const d = digits.getBoundingClientRect(), text = ed.getDomNode().querySelector('.view-lines').getBoundingClientRect();
        return [[s.content, s.fontFamily, s.fontSize, s.width, s.height, Math.round(r.width), s.borderRadius, rgb(s.backgroundColor).join() === probe('var(--color-primary)').join(), ink.join() === probe('var(--color-on-primary)').join(),
          Math.min(...contrast(g, '::before', ink)) >= 3, r.left >= box.left, r.right <= d.left, r.right <= text.left], Math.round(r.right) - 2]`);
      assert.deepEqual(plus, ['"add_comment"', '"Material Symbols Rounded"', '18px', '24px', '24px', 26, '9999px', true, true, true, true, true, true],
        'the + is add_comment, 18px on a 24px round button in the Source Control green, 3:1 or better at rest and on hover, inside the editor and clear of the line number and the text');
      T.wc.sendInputEvent({ type: 'mouseMove', x: edge, y: gy });
      T.wc.sendInputEvent({ type: 'mouseDown', x: edge, y: gy, button: 'left', clickCount: 1 });
      T.wc.sendInputEvent({ type: 'mouseUp', x: edge, y: gy, button: 'left', clickCount: 1 });
      await T.until('the + opens the comment box', `!!document.querySelector('.rv-in')`);
      assert.equal(await T.js(`return D.diff.getModifiedEditor().getSelection().isEmpty()`), true, 'a press on the + edge over the line number opens the box without selecting the line');
      await T.js(`closeComment(); setReviewing(false); return 1`);
      const [lx, ly] = await T.js(`const ed = D.diff.getModifiedEditor(), n = ed.getModel().getLineCount() - 1; ed.revealLine(n); await new Promise((r) => requestAnimationFrame(r));
        const p = ed.getScrolledVisiblePosition({ lineNumber: n, column: 1 }), b = ed.getDomNode().getBoundingClientRect(); return [Math.round(b.left + p.left + 80), Math.round(b.top + p.top + p.height / 2)]`);
      T.wc.sendInputEvent({ type: 'mouseMove', x: lx, y: ly });
      await T.until('the block buttons', `!document.querySelector('.diff-block')?.hidden`);
      await T.shot('w37-diff-block');
      assert.deepEqual(await T.js(`${paint} return [D.diffEl.closest('[data-area]')?.dataset.area, probe('var(--color-primary)').join() !== probe('var(--sec-chat)').join(), [...document.querySelectorAll('.diff-block [data-block]')].map((b) => {
          const r = b.getBoundingClientRect(), i = b.querySelector('.icon'), ink = rgb(getComputedStyle(i).color), stage = b.dataset.block === 'stage';
          return [b.dataset.block, i.textContent, b.dataset.tip, b.getAttribute('aria-label'), Math.round(r.width), Math.round(r.height), getComputedStyle(i).fontSize, getComputedStyle(b).borderRadius !== '0px',
            stage ? rgb(getComputedStyle(b).backgroundColor).join() === probe('var(--color-primary)').join() && ink.join() === probe('var(--color-on-primary)').join() : ink.join() === probe('var(--color-on-surface-variant)').join(),
            Math.min(...contrast(b, null, ink)) >= 3];
        })]`),
      ['scm', true, [['discard', 'undo', 'Discard block', 'Discard block', 32, 32, '20px', true, true, true], ['stage', 'add', 'Stage block', 'Stage block', 32, 32, '20px', true, true, true]]],
      'Discard plain (a negative action is red only in its question) and Stage filled in the Source Control green, 20px icons in 32px round buttons, named in their tooltips, 3:1 or better at rest and on hover');
      assert.equal(await T.js(`const b = document.querySelector('.diff-block'), s = getComputedStyle(b); return s.backgroundColor !== 'rgba(0, 0, 0, 0)' && s.boxShadow !== 'none'`), true, 'the two sit on one raised pill, like the other floating actions');
      await T.click('.diff-block [data-block="discard"]');
      await T.until('Discard asks first', `!!document.querySelector('[data-scm-dialog="discard-change"]')`);
      await T.js(`document.querySelector('[data-scm-dialog="discard-change"] [data-yes]').click(); return 1`);
      await T.until('discarded: the file is back', () => fs.readFileSync(file, 'utf8') === was, 10000);
    } finally { fs.writeFileSync(file, was); }
  });

  step('W37 Settings: Save floats at the bottom right only while a change is not saved; saving hides it again', async () => {
    const SAVE = ACT('settings-save'), box = '[data-session-command]', MENU = '[role=menu][aria-label="Sessions start with"]';
    const flip = async () => {
      const to = (await T.js(`return document.querySelector('${box}').value`)) === 'claude' ? 'ccs claude' : 'claude';
      await T.click(box);
      await T.until('its menu', `!!document.querySelector('${MENU} [data-value="${to}"]')`);
      await T.click(`${MENU} [data-value="${to}"]`);
    };
    await T.js(`Settings.open('tasks')`);
    await T.until('the Tasks page', `activeTab()?.key === 'settings' && !!document.querySelector('${box}')`, 10000);
    assert.equal(await T.js(`return !!document.querySelector('${SAVE}')`), false, 'no Save with nothing changed');
    const was = await T.js(`return document.querySelector('${box}').value`);
    await flip();
    await T.until('a change brings Save', `!!document.querySelector('${SAVE}')`);
    assert.deepEqual(await T.js(`const b = document.querySelector('${SAVE}'); return [b.querySelector('.icon').textContent, b.lastChild.textContent, b.dataset.variant]`), ['save', 'Save', 'filled']);
    await T.shot('w37-settings-save');
    await T.click(SAVE);
    await T.until('saved: Save hides', `!document.querySelector('${SAVE}') && !!document.querySelector('.st-said.ok')`);
    await flip();
    await T.until('changed back: Save again', `!!document.querySelector('${SAVE}')`);
    await T.click(SAVE);
    await T.until('saved again', `!document.querySelector('${SAVE}')`);
    assert.equal(await T.js(`return document.querySelector('${box}').value`), was);
    await T.js(`go('chat')`);
  });

  step('W37 no agents chip and no bell in the title bar; messages sit in the status bar; the side bar lists the chats', async () => {
    await T.js(`go('chat')`);
    await T.until('the chats list', `!!document.querySelector('#grp-chats [data-chat]')`, 15000);
    assert.deepEqual(await T.js(`return [!!document.querySelector('#title-tools #agents-chip')?.getClientRects().length, !!document.querySelector('#bell'), !!document.querySelector('#statusbar #sb-messages')]`), [false, false, true]);
    await T.shot('w37-no-agents-chip');
  });

  step('W37 skill: the edit FAB at rest; editing, Save and a ⋮ menu with Revert changes and Remove; Remove asks in a dialog; Esc reverts', async () => {
    await T.openTab('skills');
    await T.js(`Tabs.open({ kind: 'skill', key: 'skill:ponytail:ponytail', full: 'ponytail:ponytail' })`);
    await T.until('the skill', `!!document.querySelector('${ACT('skill-edit')}') && !document.querySelector('${ACT('skill-edit')}').disabled`, 10000);
    assert.deepEqual(await topBar(), ['split', 'tabs']);
    assert.deepEqual([await floats(), await menu()], [[], ['skill-edit:fab']]);
    assert.deepEqual(await filled(), []);
    await T.click(ACT('skill-edit'));
    await T.until('editing', `!!document.querySelector('${ACT('skill-save')}')`);
    assert.deepEqual(await menu(), ['skill-save:filled', 'skill-more:standard']);
    assert.deepEqual(await filled(), ['skill-save'], 'Save is the only filled button');
    await pick('skill', 'skill-remove');
    await T.until('asks in a dialog', `document.querySelector('dialog[open] h2')?.textContent === 'Remove ponytail:ponytail?'`);
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('dialog[open] button')].map((b) => b.textContent + ':' + b.dataset.variant)`), ['Cancel:text', 'Yes, remove:error']);
    await T.shot('w37-skill-remove-ask');
    await T.js(`[...document.querySelectorAll('dialog[open] button')].find((b) => b.textContent === 'Cancel').click(); return 1`);
    await T.until('Cancel: back to editing', `!document.querySelector('dialog[open]') && !!document.querySelector('${ACT('skill-save')}')`);
    await T.js(`document.querySelector('${G} .skill-form textarea').focus()`);
    T.key('Escape');
    await T.until('Esc reverts: Edit again', `!!document.querySelector('${ACT('skill-edit')}') && !document.querySelector('${G} .skill-form')`);
    await T.js(`Tabs.close('skill:ponytail:ponytail')`);
    await T.js(`go('chat')`);
  });
};
