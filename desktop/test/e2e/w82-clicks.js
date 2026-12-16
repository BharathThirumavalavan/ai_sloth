module.exports = (step, T) => {
  const { assert, fs, path, fx } = T;
  const DOCS = path.join(fx.g, 'docs');
  const PLANS = '#side-scroll .group[data-group="taskdocs:plan"]';
  const ROW = (slug) => `${PLANS} [data-id="${slug}"]`;
  const press = (sel, how = {}) => T.js(`document.querySelector(${JSON.stringify(sel)}).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...${JSON.stringify(how)} })); return 1`);
  const rightClick = (sel) => T.js(`const el = document.querySelector(${JSON.stringify(sel)}), r = el.getBoundingClientRect(); el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: r.top + 10 })); return 1`);
  const menuRows = () => T.js(`return [...document.querySelectorAll('body > [role=menu] [role^=menuitem]')].map((r) => r.textContent)`);
  const tabs = () => T.js(`return S.layout.groups.map((g) => g.tabs.filter((t) => t.kind !== 'session').map((t) => t.key + (g.preview === t.key ? '~' : '')))`);
  const onScreen = (sel) => T.js(`const r = document.querySelector(${JSON.stringify(sel)})?.getBoundingClientRect(); return !!r && r.width > 0 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight`);
  const plans = Array.from({ length: 5 }, (_, i) => [`plan-${i + 1}`, `Plan ${i + 1}`, 'plan', `docs/plan-${i + 1}.md`, '', 'agent:builder', `2026-11-2${i + 1}T03:30:00Z`]);

  step('w82 a side bar row opens beside the chat as a temporary tab; the next click replaces it; a double click keeps it', async () => {
    fs.mkdirSync(DOCS, { recursive: true });
    for (const [slug, title] of plans) fs.writeFileSync(path.join(DOCS, `${slug}.md`), `# ${title}\n\nRetry a failed reminder email three times.\n`);
    fx.taskDb(`INSERT INTO docs (slug, title, kind, path, summary, by, at) VALUES ${plans.map(() => '(?, ?, ?, ?, ?, ?, ?)').join(', ')}`, plans.flat());
    await T.openTab('notes');
    await T.until('five plans listed', `document.querySelectorAll('${PLANS} [role=option]').length === 5`, 15000);
    await T.sleep(500);
    await T.closeAllTabs();
    await press(ROW('plan-4'));
    await T.until('Plan 4 opens beside the chat', `S.layout.groups.length === 2 && activeTab()?.key === 'taskdoc:plan-4'`);
    assert.deepEqual(await tabs(), [['chat'], ['taskdoc:plan-4~']], 'the chat stays in its group; Plan 4 is a temporary tab beside it');
    await press(ROW('plan-3'));
    await T.until('Plan 3 replaces it', `activeTab()?.key === 'taskdoc:plan-3'`);
    assert.deepEqual(await tabs(), [['chat'], ['taskdoc:plan-3~']], 'the next click replaces the temporary tab in place');
    await T.shot('w82-1-temporary-beside-chat');
    await T.js(`document.querySelector(${JSON.stringify(ROW('plan-3'))}).dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); return 1`);
    await T.until('kept', `!Layout.groupOf(S.layout, 'taskdoc:plan-3').preview`);
    await press(ROW('plan-2'));
    await T.until('Plan 2 opens next to the kept one', `activeTab()?.key === 'taskdoc:plan-2'`);
    assert.deepEqual(await tabs(), [['chat'], ['taskdoc:plan-3', 'taskdoc:plan-2~']], 'a double click kept Plan 3; Plan 2 is the new temporary tab');
  });

  step('w82 side lists take Ctrl+click, Shift+click and Ctrl+A; the row menu acts on all picked; Open puts them in one tab, one after another, with a jump list', async () => {
    await T.closeAllTabs();
    await press(ROW('plan-5'), { ctrlKey: true });
    await press(ROW('plan-3'), { ctrlKey: true });
    await T.until('two picked', `document.querySelectorAll('${PLANS} [data-picked]').length === 2`);
    assert.equal(await T.text(`${PLANS} [data-picked-sum]`), '2 of 5 picked');
    assert.deepEqual(await tabs(), [['chat'], ['taskdoc:plan-5', 'taskdoc:plan-3']], 'Ctrl+click also keeps each one open in the background');
    await press(ROW('plan-1'), { shiftKey: true });
    await T.until('a range', `document.querySelectorAll('${PLANS} [data-picked]').length === 3`);
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('${PLANS} [data-picked]')].map((r) => r.dataset.id)`), ['plan-3', 'plan-2', 'plan-1'], 'Shift+click picks from the last picked to here');
    await T.js(`document.querySelector(${JSON.stringify(ROW('plan-1'))}).focus(); document.querySelector(${JSON.stringify(ROW('plan-1'))}).dispatchEvent(new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, bubbles: true, cancelable: true })); return 1`);
    await T.until('all five', `document.querySelectorAll('${PLANS} [data-picked]').length === 5`);
    await T.js(`document.querySelector(${JSON.stringify(ROW('plan-1'))}).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); return 1`);
    await T.until('Esc clears', `!document.querySelector('${PLANS} [data-picked]') && !document.querySelector('${PLANS} [data-picked-sum]')`);
    for (const s of ['plan-4', 'plan-2', 'plan-1']) await press(ROW(s), { ctrlKey: true });
    await rightClick(ROW('plan-2'));
    await T.until('the row menu', `!!document.querySelector('body > [role=menu]')`);
    assert.deepEqual(await menuRows(), ['stacksOpen 3 in one tab', 'content_copyCopy 3 links', 'deleteDelete 3 docs'], 'the menu says the count');
    assert.ok(await onScreen('body > [role=menu]'), 'the menu sits on screen');
    await T.shot('w82-2-picked-and-menu');
    await T.click('body > [role=menu] [data-value="open"]');
    await T.until('one tab holds the three', `activeTab()?.kind === 'stack' && document.querySelectorAll('[data-stack] [data-stack-part]').length === 3 && !!document.querySelector('[data-stack] .fv-md')`, 10000);
    assert.deepEqual(await T.js(`const s = document.querySelector('[data-stack]'); return [[...s.querySelectorAll('nav button')].map((b) => b.textContent), [...s.querySelectorAll('[data-stack-part] h2')].map((x) => x.textContent), s.textContent.includes('Retry a failed reminder')]`),
      [['descriptionPlan 4', 'descriptionPlan 2', 'descriptionPlan 1'], ['Plan 4', 'Plan 2', 'Plan 1'], true], 'a jump list at the top, then each doc under its title');
    await T.shot('w82-2-three-in-one-tab');
    await T.click('[data-stack] nav button:last-child');
    await T.until('the jump list scrolls to Plan 1', `(() => { const s = document.querySelector('[data-stack]'), p = s.querySelector('[data-stack-part="doc:plan-1"]'); return Math.abs(p.getBoundingClientRect().top - s.getBoundingClientRect().top) < 40 || s.scrollTop + s.clientHeight >= s.scrollHeight - 2; })()`);
  });

  step('w82 the Files tree takes Ctrl+click and Shift+click too; Open puts the picked files in one tab', async () => {
    await T.closeAllTabs();
    fs.mkdirSync(path.join(fx.repo, 'w82'), { recursive: true });
    for (const n of ['a', 'b', 'c']) fs.writeFileSync(path.join(fx.repo, 'w82', `${n}.js`), `export const ${n} = '${n}';\n`);
    await T.openTab('code');
    await T.js(`S.filesTree.refresh(); return 1`);
    await T.until('the folder', `!!document.querySelector('#grp-files .ft-dir[data-path="w82"]')`, 10000);
    await press('#grp-files .ft-dir[data-path="w82"]');
    await T.until('its files', `document.querySelectorAll('#grp-files .ft-file[data-path^="w82/"]').length === 3`);
    await press('#grp-files .ft-file[data-path="w82/a.js"]');
    await press('#grp-files .ft-file[data-path="w82/c.js"]', { shiftKey: true });
    assert.deepEqual(await T.js(`return S.filesTree.picked()`), ['w82/a.js', 'w82/b.js', 'w82/c.js']);
    await rightClick('#grp-files .ft-file[data-path="w82/b.js"]');
    await T.until('the menu', `!!document.querySelector('body > [role=menu]')`);
    assert.deepEqual(await menuRows(), ['stacksOpen 3 in one tab', 'content_copyCopy 3 links']);
    await T.click('body > [role=menu] [data-value="open"]');
    await T.until('the three files in one tab', `document.querySelectorAll('[data-stack] [data-stack-part^="file:w82/"] .fv-body').length === 3`, 10000);
    await T.shot('w82-2-files-in-one-tab');
    fs.rmSync(path.join(fx.repo, 'w82'), { recursive: true });
  });

  step('w82 a review comment row in Source control has Resolve and Close under the pointer and in its menu; Close acts on the row', async () => {
    await T.closeAllTabs();
    const id = (await T.call('comment_add', { file: 'app/names.js', line: 1, body: 'Name the list', kind: 'review', to: T.SESSION })).comment.id;
    await T.openTab('scm');
    const row = `#grp-comments [data-id="${id}"]`;
    await T.until('the comment row', `!!document.querySelector('${row}')`, 10000);
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('${row} .row-acts button')].map((b) => b.getAttribute('aria-label'))`), ['Resolve', 'Close comment']);
    await T.js(`const g = document.querySelector('#side-scroll .group[data-group="comments"]'); if (g.classList.contains('is-folded')) g.querySelector('.fold').click(); return 1`);
    await T.until('the Comments section open', `document.querySelector('${row}').getClientRects().length > 0`);
    await T.js(`document.querySelector('${row}').scrollIntoView({ block: 'nearest' }); document.querySelector('${row}').focus(); return 1`);
    assert.ok(await onScreen(`${row} .row-acts button:last-child`), 'Close shows on the row, on screen');
    await T.shot('w82-3-comment-row-actions');
    await rightClick(row);
    await T.until('the menu', `!!document.querySelector('body > [role=menu]')`);
    assert.deepEqual(await menuRows(), ['checkResolve', 'closeClose comment']);
    T.key('Escape');
    await T.click(`${row} .row-acts button:last-child`);
    await T.until('the comment closed and off the list', `!document.querySelector('${row}')`, 10000);
  });

  step('w82 the Tasks board stays open when a card is clicked', async () => {
    await T.closeAllTabs();
    await T.js('Board.toggle(true); return 1');
    await T.until('this task\'s card', `!!document.querySelector('#board [data-board-task="${fx.g.split('/').pop()}"]')`, 10000);
    await press(`#board [data-board-task="${fx.g.split('/').pop()}"]`);
    await T.until('its page opens', `S.layout.groups.some((g) => g.tabs.some((t) => t.kind === 'issue'))`);
    assert.equal(await T.js('return Board.isOpen() && !!document.querySelector("#board").getClientRects().length'), true, 'the board is still open and on screen');
    await T.shot('w82-4-board-stays');
    await T.closeAllTabs();
  });

  step('w82 at 1600 px and wider the rail shows a word under each icon; below, icons only', async () => {
    const was = T.win.getContentSize();
    const rail = () => T.js(`const n = document.querySelector('#activity nav'); return [Math.round(n.getBoundingClientRect().width), [...n.querySelectorAll('[data-id]')].filter((b) => !b.hidden).map((b) => b.children[1]?.getClientRects().length ? b.children[1].textContent : null)]`);
    try {
      await T.size(1700, 1000);
      assert.deepEqual(await rail(), [72, ['Chats', 'Code', 'Search', 'Changes', 'Context', 'Rules', 'Skills']]);
      await T.shot('w82-7-rail-labels-1700');
      await T.size(1280, 800);
      assert.deepEqual(await rail(), [56, [null, null, null, null, null, null, null]]);
    } finally { await T.size(...was); }
  });

  step('w82 DESIGN.md carries the four new rules', async () => {
    const text = fs.readFileSync(path.join(__dirname, '../../../DESIGN.md'), 'utf8');
    for (const words of ['shows a chip and a badge, never an outline', 'Fields keep their own width', 'Each control names the one thing it runs', 'Every drag has a menu item'])
      assert.ok(text.includes(words), words);
    fx.taskDb(`DELETE FROM docs WHERE kind = 'plan'`);
  });
};
