const { clipboard } = require('electron');

module.exports = (step, T) => {
  const { fx, assert, fs, path } = T;
  const G = '.egroup.focus';
  const ACT = (id) => `${G} :is([data-action="${id}"], [data-act="${id}"])`;
  const menu = () => T.js(`return [...document.querySelectorAll('${G} [data-edit] [data-act]')].map((b) => b.dataset.act + ':' + b.dataset.variant)`);
  const ROW = (v) => `[role=menu][aria-label="More actions"] [data-value="${v}"]`;
  const pick = async (pre, v) => { await T.click(ACT(`${pre}-more`)); await T.until('the ⋮ menu', `!!document.querySelector('${ROW(v)}')`); await T.click(ROW(v)); };
  const topBar = () => T.js(`return [...document.querySelectorAll('${G} .tab-bar [data-action]')].map((b) => b.dataset.action)`);
  const look = (id) => T.js(`return [document.querySelector('${ACT(id)}')?.dataset.variant, document.querySelector('${ACT(id)} .icon')?.textContent, document.querySelector('${ACT(id)}')?.dataset.tip]`);
  const filled = () => T.js(`return [...document.querySelectorAll('${G} .page-actions button[data-variant="filled"]')].map((b) => b.dataset.action || b.dataset.act || b.id)`);
  const floats = () => T.js(`return [...document.querySelectorAll('${G} .page-actions [data-group]')].map((g) => [...g.querySelectorAll('[data-action]')].map((b) => b.dataset.action))`);
  const NOTE = { id: 'n37', at: fx.at(0), by: 'you', title: 'Graph layout', text: 'Lay the nodes out left to right by stage.\n\nLong chains wrap onto a second row.' };
  const openNote = async () => {
    if (!fx.rows('notepad.jsonl').some((r) => r.id === NOTE.id)) fs.appendFileSync(path.join(fx.g, 'notepad.jsonl'), `${JSON.stringify(NOTE)}\n`);
    await T.js(`return refreshState(true)`);
    await T.js(`showPad('n37')`);
    await T.until('the note', `document.querySelector('#pad-body .pad-entry')?.dataset.entry === 'n37' && !!document.querySelector('${ACT('note-edit')}')`);
  };
  const MD = path.join(fx.repo, 'w37-guide.md');

  step('W37 the top bar holds only Split Right and the open tabs, on the chat and on a note', async () => {
    await T.click('.egroup [data-key="chat"]');
    assert.deepEqual(await topBar(), ['split', 'tabs', 'new-terminal'], 'the chat');
    await openNote();
    assert.deepEqual(await topBar(), ['split', 'tabs', 'new-terminal'], 'a note');
    assert.deepEqual([await floats(), await menu()], [[], ['note-edit:fab']], 'the M3 FAB, Edit, alone');
    await T.until('risen in', `((b, g) => Math.round(g.bottom - b.bottom) === 24)(document.querySelector('${ACT('note-edit')}').getBoundingClientRect(), document.querySelector('${G} .group-body').getBoundingClientRect())`);
    assert.deepEqual(await T.js(`const b = document.querySelector('${ACT('note-edit')}').getBoundingClientRect(), g = document.querySelector('${G} .group-body').getBoundingClientRect(); return [g.right - b.right, g.bottom - b.bottom, b.height].map(Math.round)`),
      [24, 24, 56], 'a 56px FAB at the page\'s bottom right');
    await T.shot('w37-note');
  });

  step('W37 every other page keeps the top bar to Split Right and the open tabs: a file, the Rules page, search results, Import from Claude Code, Settings, a session', async () => {
    const pages = [['a file', `openFile('app/names.js')`, 'file:app/names.js'], ['the Rules page', 'openRules()', 'rules'], ['search results', 'openResults()', 'results'],
      ['Import from Claude Code', 'openImport()', 'skill-import'], ['Settings', 'Settings.open()', 'settings'], ['a session', `go('peek', { role: 'builder' })`, 'session:builder']];
    for (const [name, open, key] of pages) {
      await T.js(open);
      await T.until(name, `activeTab()?.key === ${JSON.stringify(key)}`, 10000);
      assert.deepEqual(await topBar(), ['split', 'tabs', 'new-terminal'], name);
    }
    await T.js(`hideSession('builder'); go('chat')`);
  });

  step('W37 notepad: the edit FAB at rest opens the note in the editor; there a filled Save and a ⋮ menu with Revert changes and Delete, both plain; Delete asks above a red ✓ and a plain ×; Keep, Revert, Save and Ctrl+S', async () => {
    await openNote();
    assert.deepEqual(await look('note-edit'), ['fab', 'edit', 'Edit this note']);
    assert.deepEqual(await filled(), [], 'nothing highlighted at rest');
    await T.click(ACT('note-edit'));
    const ED = `window.monaco?.editor.getEditors().find((e) => e.getModel()?.uri.scheme === 'note-edit' && e.getDomNode().isConnected)`, dirty = `document.querySelector('.doc-tab[data-key="note-edit:n37"]').classList.contains('dirty')`;
    await T.until('editing, in an editor tab', `activeTab()?.key === 'note-edit:n37' && document.querySelector('#pad-box').hidden && ${ED}?.getValue() === ${JSON.stringify(NOTE.text)} && !!document.querySelector('${ACT('note-save')}')`, 10000);
    assert.deepEqual(await menu(), ['note-save:filled', 'note-more:standard'], 'the editor tab\'s spot: a filled Save and a ⋮');
    assert.deepEqual(await filled(), ['note-save'], 'Save is the only filled button');
    await T.click(ACT('note-more'));
    await T.until('the ⋮ menu, above it', `((m, b) => m && m.getBoundingClientRect().bottom <= b.getBoundingClientRect().top)(document.querySelector('[role=menu][aria-label="More actions"]'), document.querySelector('${ACT('note-more')}'))`);
    assert.deepEqual(await T.js(`const m = document.querySelector('[role=menu][aria-label="More actions"]'); return [[...m.querySelectorAll('[role=menuitem]')].map((r) => r.dataset.value + ':' + r.textContent + ':' + r.classList.contains('text-error')), !!m.querySelector('[role=separator]')]`),
      [['note-revert:undoRevert changes:false', 'note-delete:deleteDelete:false'], true], 'Revert changes, then Delete below a divider, both plain: only the question\'s ✓ is red');
    await T.shot('w37-note-editing');
    await T.click(ROW('note-delete'));
    await T.until('asks', `!!document.querySelector('${ACT('note-delete-yes')}')`);
    assert.deepEqual(await T.js(`const q = document.querySelector('${G} [data-edit] [role=group]'), [yes, no] = q.querySelectorAll('.button-group button'), bg = (b) => getComputedStyle(b).backgroundColor;
      return [q.firstElementChild.textContent, q.firstElementChild.getBoundingClientRect().bottom <= yes.getBoundingClientRect().top, [yes, no].map((b) => [b.dataset.act, b.querySelector('.icon').textContent, b.getAttribute('aria-label'), b.dataset.tip]),
        bg(yes) !== 'rgba(0, 0, 0, 0)', bg(no) === 'rgba(0, 0, 0, 0)', document.querySelectorAll('${G} [data-edit] button').length]`),
      ['Delete this note?', true, [['note-delete-yes', 'check', 'Yes, delete this note', 'Yes, delete this note'], ['note-delete-no', 'close', 'No, keep it', 'No, keep it']], true, true, 2],
      'the question\'s words above one joined pill: a filled red ✓ and a plain ×, nothing else in the spot');
    await T.shot('w37-note-delete-ask');
    await T.click(ACT('note-delete-no'));
    await T.until('Keep: back to editing', `!!document.querySelector('${ACT('note-save')}')`);
    await T.js(`${ED}.setValue('thrown away')`);
    await T.until('not saved', dirty);
    await pick('note', 'note-revert');
    await T.until('Revert: the text as it was, saved', `${ED}?.getValue() === ${JSON.stringify(NOTE.text)} && !${dirty}`);
    await T.js(`${ED}.setValue(${JSON.stringify(`${NOTE.text}\n\nSaved from W37.`)})`);
    await T.click(ACT('note-save'));
    await T.until('saved: the dot goes, the note shows it', `!${dirty} && document.querySelector('#pad-body .pad-text').textContent.includes('Saved from W37.')`);
    assert.equal(fx.rows('notepad.jsonl').filter((r) => r.id === NOTE.id).at(-1).text.endsWith('Saved from W37.'), true);
    await T.js(`${ED}.setValue(${JSON.stringify(NOTE.text)}); ${ED}.focus()`);
    T.key('s', ['control']);
    await T.until('Ctrl+S saves: put back', `!${dirty} && !document.querySelector('#pad-body .pad-text').textContent.includes('Saved from W37.')`);
    await T.js(`Tabs.close('note-edit:n37')`);
  });

  step('W37 a selection on a note shows Copy all and Copy to notepad at the page\'s top centre; Ctrl+A selects the note only; it hides when the selection clears', async () => {
    await openNote();
    const PILL = `${G} .sel-pill`;
    assert.equal(await T.js(`return document.querySelector('${PILL}').hidden`), true, 'hidden with nothing selected');
    await T.js(`document.activeElement?.blur(); const p = document.querySelector('#pad-body .pad-text p'); getSelection().selectAllChildren(p)`);
    await T.until('the pill shows', `!document.querySelector('${PILL}').hidden`);
    assert.deepEqual(await T.js(`const p = document.querySelector('${PILL}'), b = p.getBoundingClientRect(), g = document.querySelector('${G} .group-body').getBoundingClientRect();
      return [[...p.querySelectorAll('button')].map((x) => x.lastChild.textContent), Math.abs((b.left + b.right) / 2 - (g.left + g.right) / 2) <= 1, b.top - g.top]`),
    [['Copy all', 'Copy to notepad'], true, 12], 'its two actions, at the top centre');
    await T.shot('w37-selection');
    await T.js(`status('')`);
    await T.click(`${PILL} [data-act="copy-all"]`);
    await T.until('copied', async () => (await clipboard.readText()) === NOTE.text, 3000).catch(async () => assert.equal(await clipboard.readText(), NOTE.text, 'the whole note, as Markdown'));
    assert.equal(await T.js(`return document.querySelector('#status').textContent`), '', 'a copy is silent: nothing is said');
    const rows = fx.rows('notepad.jsonl').length;
    await T.click(`${PILL} [data-act="copy-pad"]`);
    await T.until('the selection added to the notepad', () => fx.rows('notepad.jsonl').length === rows + 1);
    assert.deepEqual((({ title, text }) => [title, text])(fx.rows('notepad.jsonl').at(-1)), ['From Graph layout', 'Lay the nodes out left to right by stage.']);
    await T.js(`getSelection().removeAllRanges()`);
    await T.until('hidden again', `document.querySelector('${PILL}').hidden`);
    T.key('a', ['control']);
    await T.until('Ctrl+A selects the note only', `getSelection().toString().trim() === document.querySelector('#pad-body').innerText.trim() && getSelection().getRangeAt(0).commonAncestorContainer.closest?.('#pad-body') !== null`);
    await T.js(`getSelection().removeAllRanges()`);
  });

  step('W37 Ctrl+F opens the find pill on a note: the count, next and previous, no matches, and Esc clears then closes', async () => {
    await openNote();
    const BAR = '#view-pad .fv-find';
    assert.equal(await T.js(`return document.querySelector('${BAR}').getClientRects().length`), 0, 'nothing shows while closed');
    T.key('f', ['control']);
    await T.until('open, the keyboard in it', `document.activeElement.matches('${BAR} .fv-find-text') && document.querySelector('${BAR}').classList.contains('open')`);
    const type = (q) => T.js(`const i = document.querySelector('${BAR} .fv-find-text'); i.value = ${JSON.stringify(q)}; i.dispatchEvent(new Event('input'))`);
    const count = () => T.text(`${BAR} .fv-find-count`);
    await type('o');
    assert.match(await count(), /^1 of \d+$/);
    const total = Number((await count()).split(' of ')[1]);
    await T.click(`${BAR} [aria-label="The next match (Enter)"]`);
    assert.equal(await count(), `2 of ${total}`);
    await T.click(`${BAR} [aria-label="The match before (Shift+Enter)"]`);
    await T.click(`${BAR} [aria-label="The match before (Shift+Enter)"]`);
    assert.equal(await count(), `${total} of ${total}`, 'wraps round');
    await T.js(`document.querySelector('${BAR} .fv-find-text').focus()`);
    await T.shot('w37-find-open');
    await type('zoom level');
    assert.deepEqual([await count(), await T.js(`return document.querySelector('${BAR}').classList.contains('none')`)], ['No results', true]);
    await T.shot('w37-find-none');
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('${BAR} .fv-find-box button')].map((b) => [b.textContent, b.getAttribute('aria-label'), b.getAttribute('aria-pressed')])`),
      [['Aa', 'Match case (Alt+C)', 'false'], ['ab', 'Match whole word (Alt+W)', 'false'], ['.*', 'Use regular expression (Alt+R)', 'false']]);
    await type('o');
    const words = Number((await count()).split(' of ')[1]);
    await T.js(`document.querySelector('${BAR} .fv-find-text').focus()`);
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
    await T.until('the first Esc clears', `document.querySelector('${BAR} .fv-find-text').value === '' && document.querySelector('${BAR}').classList.contains('open')`);
    T.key('Escape');
    await T.until('the second closes', `!document.querySelector('${BAR}').classList.contains('open')`);
  });

  step('W37 Ctrl+F opens the same pill on a Markdown preview and on the chat', async () => {
    fs.writeFileSync(MD, '# Guide\n\nThe crew lead reads **this** first.\n');
    await T.js(`openFile('w37-guide.md')`);
    await T.until('the preview', `document.querySelector('#view-file .fv-md strong')?.textContent === 'this'`, 10000);
    await T.js(`document.activeElement?.blur()`);
    T.key('f', ['control']);
    await T.until('the preview\'s pill', `document.activeElement.matches('#view-file .fv-find.open .fv-find-text')`);
    await T.js(`const i = document.activeElement; i.value = 'crew'; i.dispatchEvent(new Event('input'))`);
    assert.equal(await T.text('#view-file .fv-find-count'), '1 of 1');
    T.key('Escape');
    T.key('Escape');
    await T.click('.egroup [data-key="chat"]');
    await T.until('the chat', `document.querySelector('#view-chat').getClientRects().length > 0`);
    await T.js(`document.activeElement?.blur()`);
    T.key('f', ['control']);
    await T.until('the chat\'s pill', `document.activeElement.matches('#chat-find .fv-find.open .fv-find-text')`);
    await T.js(`const i = document.activeElement; i.value = 'the'; i.dispatchEvent(new Event('input'))`);
    assert.match(await T.text('#chat-find .fv-find-count'), /^1 of \d+$/);
    await T.shot('w37-find-chat');
    T.key('Escape');
    T.key('Escape');
    await T.until('closed', `!document.querySelector('#chat-find .fv-find').classList.contains('open')`);
  });

  step('W37 Markdown: one plain floating button switches preview and source; the same button changes its icon in place', async () => {
    await T.js(`openFile('w37-guide.md')`);
    await T.until('the preview', `!!document.querySelector('${ACT('md-view')}') && !!document.querySelector('#view-file .fv-md')`, 10000);
    assert.deepEqual(await topBar(), ['split', 'tabs', 'new-terminal']);
    assert.deepEqual(await look('md-view'), ['standard', 'visibility', 'Preview: click for the source']);
    assert.deepEqual(await filled(), [], 'nothing highlighted at rest');
    await T.shot('w37-md-preview');
    await T.js(`document.querySelector('${ACT('md-view')}')._w37 = 1`);
    await T.click(ACT('md-view'));
    await T.until('the source', `!!document.querySelector('#file-body .monaco-editor') && document.querySelector('${ACT('md-view')} .icon').textContent === 'code'`, 10000);
    assert.deepEqual(await look('md-view'), ['standard', 'code', 'Source: click for the preview']);
    assert.equal(await T.js(`return document.querySelector('${ACT('md-view')}')._w37`), 1, 'the same button, moved to its new state');
    await T.shot('w37-md-raw');
    await T.click(ACT('md-view'));
    await T.until('the preview again', `!!document.querySelector('#view-file .fv-md')?.getClientRects().length`);
    await T.js(`Tabs.close('file:w37-guide.md')`);
    fs.rmSync(MD);
  });

  step('W37 diff: the view toggle floats at the bottom right; Submit review shows at the bottom centre only once a comment exists, with its count', async () => {
    const file = path.join(fx.repo, 'app/reminders.js'), was = fs.readFileSync(file, 'utf8');
    fs.writeFileSync(file, `${was}// w37\n`);
    try {
      await T.openTab('scm');
      await T.js(`dispatchEvent(new Event('focus'))`);
      await T.until('listed', `!!document.querySelector('#grp-changes .scm-file[data-path="app/reminders.js"]')`, 15000);
      await T.click('#grp-changes .scm-file[data-path="app/reminders.js"]');
      await T.until('the diff', `!!document.querySelector('${ACT('diff-view')}') && D.diff?.getLineChanges()?.length > 0`, 15000);
      assert.deepEqual(await topBar(), ['split', 'tabs', 'new-terminal']);
      assert.equal(await T.js(`return !!document.querySelector('${ACT('review')}')`), false, 'no Submit review without a comment');
      const on = await T.js(`return prefs.split`);
      assert.deepEqual(await look('diff-view'), on ? ['standard', 'vertical_split', 'Side by side: click for one column'] : ['standard', 'view_agenda', 'One column: click for side by side']);
      assert.deepEqual(await filled(), [], 'nothing highlighted at rest');
      await T.shot('w37-diff-none');
      await T.click(ACT('diff-view'));
      await T.until('switched', `document.querySelector('#diff-body .monaco-diff-editor').classList.contains('side-by-side') === ${!on}`);
      assert.equal((await look('diff-view'))[1], on ? 'view_agenda' : 'vertical_split');
      await T.click(ACT('diff-view'));
      const line = await T.js(`return D.diff.getLineChanges()[0].modifiedStartLineNumber`);
      await T.click(ACT('diff-review'));
      await T.js(`const ed = D.diff.getModifiedEditor(); ed.setPosition({ lineNumber: ${line}, column: 1 }); ed.focus(); return ed.getAction('sloth.comment').run()`);
      await T.until('the box, with the keyboard in it', `!!document.querySelector('.rv-in') && document.activeElement === document.querySelector('.rv-in')`);
      await T.js(`const t = document.querySelector('.rv-in'); t.value = 'w37 note'; t.dispatchEvent(new Event('input'))`);
      T.key('Enter', ['control']);
      await T.until('Submit review shows', `!!document.querySelector('${ACT('review')}')`);
      assert.deepEqual(await T.js(`const b = document.querySelector('${ACT('review')}'), r = b.getBoundingClientRect(), g = document.querySelector('${G} .group-body').getBoundingClientRect();
        return [b.lastChild.textContent, b.querySelector('.icon').textContent, b.getAttribute('aria-label'), b.dataset.tip, Math.abs((r.left + r.right) / 2 - (g.left + g.right) / 2) <= 1]`),
      ['Submit review · 1', 'send', 'Send every comment to the coordinator, to be fixed', 'Send every comment to the coordinator, to be fixed', true]);
      await T.shot('w37-diff-review');
      await T.click(ACT('review'));
      await T.until('sent: Submit review gone', `!document.querySelector('${ACT('review')}')`, 10000);
      await T.click(ACT('diff-review'));
      assert.deepEqual(await look('diff-review'), ['tonal', 'rate_review', 'Review: click to comment on lines'], 'Review is its own tinted button beside the pill');
      assert.deepEqual(await look('diff-more'), ['standard', 'more_vert', 'More actions'], 'Discard sits behind ⋮ in the pill');
      await T.click(ACT('diff-more'));
      await T.until('the menu', `!!document.querySelector('[role="menu"] [data-value="diff-discard"]')`);
      await T.js(`document.querySelector('[role="menu"] [data-value="diff-discard"]').click(); return 1`);
      await T.until('Discard asks first, naming the file', `document.querySelector('[data-scm-dialog="discard"] h2')?.textContent === 'Discard changes in reminders.js?'`);
      await T.shot('w37-diff-discard');
      await T.js(`document.querySelector('[data-scm-dialog="discard"] [data-yes]').click()`);
      await T.until('discarded: the change tab closes', `!document.querySelector('${ACT('diff-more')}')`, 10000);
      const kept = require('node:child_process').execFileSync('git', ['-C', fx.repo, 'show', ':app/reminders.js'], { encoding: 'utf8' });
      assert.equal(fs.readFileSync(file, 'utf8'), kept, 'the file is back as git has it');
    } finally { fs.writeFileSync(file, was); }
  });

  step('W37 Settings: Save floats at the bottom right only while a change is not saved; saving hides it again', async () => {
    const SAVE = ACT('settings-save'), box = '.st-row.static [role=switch]';
    await T.js(`Settings.open('tasks')`);
    await T.until('the Tasks page', `activeTab()?.key === 'settings' && !!document.querySelector('[data-row="bar"]')`, 10000);
    await T.click('[data-row="bar"]');
    await T.until('its switches', `!!document.querySelector('${box}')`);
    assert.equal(await T.js(`return !!document.querySelector('${SAVE}')`), false, 'no Save with nothing changed');
    const was = await T.js(`return document.querySelector('${box}').getAttribute('aria-checked')`);
    await T.click(box);
    await T.until('a change brings Save', `!!document.querySelector('${SAVE}')`);
    assert.deepEqual(await T.js(`const b = document.querySelector('${SAVE}'); return [b.querySelector('.icon').textContent, b.lastChild.textContent, b.dataset.variant]`), ['save', 'Save', 'filled']);
    await T.shot('w37-settings-save');
    await T.click(SAVE);
    await T.until('saved: Save hides', `!document.querySelector('${SAVE}') && !!document.querySelector('.st-said.ok')`);
    await T.click(box);
    await T.until('changed back: Save again', `!!document.querySelector('${SAVE}')`);
    await T.click(SAVE);
    await T.until('saved again', `!document.querySelector('${SAVE}')`);
    assert.equal(await T.js(`return document.querySelector('${box}').getAttribute('aria-checked')`), was);
    await T.js(`go('chat')`);
  });

  step('W37 a task with steps has no agents chip and no bell in the title bar; messages sit in the status bar; the steps list holds the sessions', async () => {
    await T.js(`go('chat')`);
    await T.until('the steps list', `!!document.querySelector('#grp-steps [role=list]')`, 15000);
    assert.deepEqual(await T.js(`return [!!document.querySelector('#title-tools #agents-chip')?.getClientRects().length, !!document.querySelector('#bell'), !!document.querySelector('#statusbar #sb-messages')]`), [false, false, true]);
    await T.shot('w37-no-agents-chip');
  });

  step('W37 skill: the edit FAB at rest; editing, Save and a ⋮ menu with Revert changes and Remove; Remove asks in words; Esc reverts', async () => {
    await T.openTab('skills');
    await T.js(`Tabs.open({ kind: 'skill', key: 'skill:ponytail:ponytail', full: 'ponytail:ponytail' })`);
    await T.until('the skill', `!!document.querySelector('${ACT('skill-edit')}') && !document.querySelector('${ACT('skill-edit')}').disabled`, 10000);
    assert.deepEqual(await topBar(), ['split', 'tabs', 'new-terminal']);
    assert.deepEqual([await floats(), await menu()], [[], ['skill-edit:fab']]);
    assert.deepEqual(await filled(), []);
    await T.click(ACT('skill-edit'));
    await T.until('editing', `!!document.querySelector('${ACT('skill-save')}')`);
    assert.deepEqual(await menu(), ['skill-save:filled', 'skill-more:standard']);
    assert.deepEqual(await filled(), ['skill-save'], 'Save is the only filled button');
    await pick('skill', 'skill-remove');
    await T.until('asks', `!!document.querySelector('${ACT('skill-remove-yes')}')`);
    assert.deepEqual(await T.js(`const q = document.querySelector('${G} [data-edit] [role=group]'); return [q.firstElementChild.textContent, [...q.querySelectorAll('.button-group button')].map((b) => b.dataset.act + ':' + b.querySelector('.icon').textContent), document.querySelectorAll('${G} [data-edit] button').length]`),
      ['Remove this skill?', ['skill-remove-yes:check', 'skill-remove-no:close'], 2]);
    await T.shot('w37-skill-remove-ask');
    await T.click(ACT('skill-remove-no'));
    await T.until('Keep: back to editing', `!!document.querySelector('${ACT('skill-save')}')`);
    await T.js(`document.querySelector('${G} .skill-form textarea').focus()`);
    T.key('Escape');
    await T.until('Esc reverts: Edit again', `!!document.querySelector('${ACT('skill-edit')}') && !document.querySelector('${G} .skill-form')`);
    await T.js(`Tabs.close('skill:ponytail:ponytail')`);
    await T.js(`go('chat')`);
  });
};
