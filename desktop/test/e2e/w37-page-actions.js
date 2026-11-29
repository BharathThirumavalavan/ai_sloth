// W37: the top bar holds only Split Right and the open tabs; every other page action floats at the page's bottom as
// M3 button groups. Ctrl+F opens the page's find pill; a selection on a page shows Copy all and Copy to notepad.
const { clipboard } = require('electron');

module.exports = (step, T) => {
  const { fx, assert, fs, path } = T;
  const G = '.egroup.focus';
  const ACT = (id) => `${G} [data-action="${id}"]`;
  const topBar = () => T.js(`return [...document.querySelectorAll('${G} .tab-bar [data-action]')].map((b) => b.dataset.action)`);
  const pressed = (id) => T.js(`return [document.querySelector('${ACT(id)}')?.getAttribute('aria-pressed'), document.querySelector('${ACT(id)} .icon')?.textContent, document.querySelector('${ACT(id)}')?.dataset.tip]`);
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
    assert.deepEqual(await topBar(), ['split', 'tabs'], 'the chat');
    await openNote();
    assert.deepEqual(await topBar(), ['split', 'tabs'], 'a note');
    assert.deepEqual(await floats(), [['note-edit']], 'only Edit floats on a note');
    assert.deepEqual(await T.js(`const b = document.querySelector('${ACT('note-edit')}').getBoundingClientRect(), g = document.querySelector('${G} .group-body').getBoundingClientRect(); return [g.right - b.right, g.bottom - b.bottom, b.height]`),
      [28, 28, 48], 'a 48px button in its group pill, at the page\'s bottom right');
    await T.shot('w37-note');
  });

  step('W37 every other page keeps the top bar to Split Right and the open tabs: a file, the Rules page, search results, a new task, Import from Claude Code, Settings, a session', async () => {
    const pages = [['a file', `openFile('app/names.js')`, 'file:app/names.js'], ['the Rules page', 'openRules()', 'rules'], ['search results', 'openResults()', 'results'],
      ['a new task', 'openNewTask()', 'newtask'], ['Import from Claude Code', 'openImport()', 'skill-import'], ['Settings', 'Settings.open()', 'settings'], ['a session', `go('peek', { role: 'builder' })`, 'session:builder']];
    for (const [name, open, key] of pages) {
      await T.js(open);
      await T.until(name, `activeTab()?.key === ${JSON.stringify(key)}`, 10000);
      assert.deepEqual(await topBar(), ['split', 'tabs'], name);
    }
    await T.js(`hideSession('builder'); go('chat')`);
  });

  step('W37 notepad: Edit is a toggle; while editing Delete shows apart, asks yes or no in place, and No keeps the note', async () => {
    await openNote();
    assert.deepEqual(await pressed('note-edit'), ['false', 'edit', 'Edit this note']);
    await T.click(ACT('note-edit'));
    await T.until('editing', `!document.querySelector('#pad-box').hidden && document.querySelector('${ACT('note-edit')}').getAttribute('aria-pressed') === 'true'`);
    assert.deepEqual(await floats(), [['note-delete'], ['note-edit']], 'Delete in its own group, apart from Edit');
    await T.shot('w37-note-editing');
    await T.click(ACT('note-delete'));
    await T.until('asks', `!!document.querySelector('${ACT('note-delete-yes')}')`);
    assert.deepEqual(await floats(), [['note-delete-yes', 'note-delete-no'], ['note-edit']]);
    assert.equal(await T.js(`return getComputedStyle(document.querySelector('${ACT('note-delete-yes')}')).backgroundColor !== 'rgba(0, 0, 0, 0)'`), true, 'the yes is filled');
    await T.shot('w37-note-delete-ask');
    await T.click(ACT('note-delete-no'));
    await T.until('kept, Delete back', `!!document.querySelector('${ACT('note-delete')}')`);
    await T.click(ACT('note-edit'));
    await T.until('not editing: Edit alone', `document.querySelector('#pad-box').hidden && !document.querySelector('${ACT('note-delete')}')`);
    assert.equal(fx.rows('notepad.jsonl').filter((r) => r.id === NOTE.id && r.removed).length, 0, 'nothing removed');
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
    await T.click(`${PILL} [data-act="copy-all"]`);
    await T.until('the whole note copied', () => clipboard.readText() === NOTE.text);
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
    assert.deepEqual([await count(), await T.js(`return document.querySelector('${BAR}').classList.contains('none')`)], ['No matches', true]);
    await T.shot('w37-find-none');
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

  step('W37 Markdown: one floating toggle switches preview and source; the same button changes its icon and stays pressed while previewing', async () => {
    await T.js(`openFile('w37-guide.md')`);
    await T.until('the preview', `!!document.querySelector('${ACT('md-view')}') && !!document.querySelector('#view-file .fv-md')`, 10000);
    assert.deepEqual(await topBar(), ['split', 'tabs']);
    assert.deepEqual(await pressed('md-view'), ['true', 'visibility', 'Preview: click for the source']);
    await T.shot('w37-md-preview');
    await T.js(`document.querySelector('${ACT('md-view')}')._w37 = 1`);
    await T.click(ACT('md-view'));
    await T.until('the source', `!!document.querySelector('#file-body .monaco-editor') && document.querySelector('${ACT('md-view')}').getAttribute('aria-pressed') === 'false'`, 10000);
    assert.deepEqual(await pressed('md-view'), ['false', 'code', 'Source: click for the preview']);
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
      assert.deepEqual(await topBar(), ['split', 'tabs']);
      assert.equal(await T.js(`return !!document.querySelector('${ACT('review')}')`), false, 'no Submit review without a comment');
      const on = await T.js(`return prefs.split`);
      assert.deepEqual(await pressed('diff-view'), on ? ['true', 'vertical_split', 'Side by side: click for one column'] : ['false', 'view_agenda', 'One column: click for side by side']);
      await T.shot('w37-diff-none');
      await T.click(ACT('diff-view'));
      await T.until('switched', `document.querySelector('#diff-body .monaco-diff-editor').classList.contains('side-by-side') === ${!on}`);
      assert.deepEqual((await pressed('diff-view'))[0], String(!on));
      await T.click(ACT('diff-view'));
      const line = await T.js(`return D.diff.getLineChanges()[0].modifiedStartLineNumber`);
      await T.js(`const ed = D.diff.getModifiedEditor(); ed.setPosition({ lineNumber: ${line}, column: 1 }); ed.focus(); return ed.getAction('sloth.comment').run()`);
      await T.until('the box', `!!document.querySelector('.rv-in')`);
      await T.js(`document.querySelector('.rv-in').value = 'w37 note'`);
      T.key('Enter');
      await T.until('Submit review shows', `!!document.querySelector('${ACT('review')}')`);
      assert.deepEqual(await T.js(`const b = document.querySelector('${ACT('review')}'), r = b.getBoundingClientRect(), g = document.querySelector('${G} .group-body').getBoundingClientRect();
        return [b.lastChild.textContent, b.querySelector('.icon').textContent, b.getAttribute('aria-label'), b.dataset.tip, Math.abs((r.left + r.right) / 2 - (g.left + g.right) / 2) <= 1]`),
      ['Submit review · 1', 'send', 'Send every comment to the coordinator, to be fixed', 'Send every comment to the coordinator, to be fixed', true]);
      await T.shot('w37-diff-review');
      await T.click(ACT('review'));
      await T.until('sent: Submit review gone', `!document.querySelector('${ACT('review')}')`, 10000);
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

  step('W37 the chat\'s agents chip floats at its bottom in its own pill and opens its list upward', async () => {
    await T.js(`go('chat')`);
    await T.until('the chip', `!!document.querySelector('.egroup:has([data-key="chat"][aria-selected="true"]) .page-actions #agents-chip')?.getClientRects().length`, 15000);
    await T.click('#agents-chip');
    await T.until('its list, above it', `((p, c) => p && p.getBoundingClientRect().bottom <= c.getBoundingClientRect().top)(document.querySelector('[role=dialog][aria-label=Agents]'), document.getElementById('agents-chip'))`);
    await T.shot('w37-agents-chip');
    await T.click('#agents-chip');
    await T.until('a second click closes it', `!document.querySelector('[role=dialog][aria-label=Agents]')`);
  });

  step('W37 skill: Edit floats alone; while editing Remove shows apart and asks first', async () => {
    await T.openTab('skills');
    await T.js(`Tabs.open({ kind: 'skill', key: 'skill:ponytail:ponytail', full: 'ponytail:ponytail' })`);
    await T.until('the skill', `!!document.querySelector('${ACT('skill-edit')}') && !document.querySelector('${ACT('skill-edit')}').disabled`, 10000);
    assert.deepEqual(await topBar(), ['split', 'tabs']);
    assert.deepEqual(await floats(), [['skill-edit']]);
    await T.click(ACT('skill-edit'));
    await T.until('editing: Remove shows', `!!document.querySelector('${ACT('skill-remove')}') && document.querySelector('${ACT('skill-edit')}').getAttribute('aria-pressed') === 'true'`);
    assert.deepEqual(await floats(), [['skill-remove'], ['skill-edit']]);
    await T.click(ACT('skill-remove'));
    await T.until('asks', `!!document.querySelector('${ACT('skill-remove-yes')}')`);
    await T.shot('w37-skill-remove-ask');
    await T.click(ACT('skill-remove-no'));
    await T.click(ACT('skill-edit'));
    await T.until('Edit alone again', `!document.querySelector('${ACT('skill-remove')}') && !document.querySelector('${ACT('skill-remove-yes')}')`);
    await T.js(`Tabs.close('skill:ponytail:ponytail')`);
    await T.js(`go('chat')`);
  });
};
