const { execFileSync } = require('node:child_process');

module.exports = (step, T) => {
  const { assert, fs, path, fx, tool } = T;
  const DOCS = path.join(fx.g, 'docs');
  const onScreen = (sel) => T.js(`return [...document.querySelectorAll(${JSON.stringify(sel)})].map((el) => { const r = el.getBoundingClientRect();
    return r.width > 0 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; })`);
  const typeIn = (value) => T.js(`const i = document.querySelector('#newdoc-path'); i.value = ${JSON.stringify(value)}; i.dispatchEvent(new Event('input', { bubbles: true })); return 1`);
  const rows = () => T.js(`return [...document.querySelectorAll('#grp-taskdocs [data-id]')].map((r) => r.dataset.id)`);
  const open = async () => {
    await T.click('#taskdoc-add');
    await T.until('the New document dialog', `!!document.querySelector('#newdoc-path')`);
  };
  const commentOn = async (slug, where, words) => {
    await T.until('the selection pill', `!!document.querySelector('#reply-pill [data-act="comment"]')`);
    assert.equal(await T.js(`return document.querySelector('.page-actions [data-action="taskdoc-comments"]')`), null, 'no Comments button on a page with no comment');
    await T.click('#reply-pill [data-act="comment"]');
    await T.until('the comment box', `!!document.querySelector('[data-page-comment="${slug}"] textarea')`);
    assert.ok((await T.js(`return document.querySelector('[data-page-comment="${slug}"]').textContent`)).includes(where), `it names ${where}`);
    const picked = await T.js(`return document.querySelector('[data-page-comment="${slug}"] [data-goes-to]').value`);
    await T.js(`const t = document.querySelector('[data-page-comment="${slug}"] textarea'); t.value = ${JSON.stringify(words)}; t.dispatchEvent(new Event('input', { bubbles: true }));
      const d = document.querySelector('[data-page-comment="${slug}"] [data-goes-to]'); if (!d.value) { d.value = '${T.SESSION}'; d.dispatchEvent(new Event('change')); }
      document.querySelector('[data-page-comment="${slug}"] .rv-ok').click(); return 1`);
    return picked;
  };
  const sideList = async (slug, words) => {
    const card = `[...document.querySelectorAll('.egroup.focus [data-doc-comments="${slug}"] [data-line]')].find((c) => c.textContent.includes(${JSON.stringify(words)}))`;
    await T.until('the comment beside the page', `!!${card}`, 10000);
    const buttons = await T.js(`return [...${card}.querySelectorAll('button')].map((b) => b.textContent.trim())`);
    assert.ok(buttons.includes('Reply') && buttons.includes('Resolve'), buttons.join());
    assert.ok((await onScreen(`.egroup.focus [data-doc-comments="${slug}"] button`)).every(Boolean), 'its buttons sit on screen');
    return card;
  };

  step('w69 Docs + opens New document: path and name, folders below, the file it makes, Kind, Cancel and Create', async () => {
    fs.mkdirSync(path.join(DOCS, 'report/20261209'), { recursive: true });
    fs.mkdirSync(path.join(DOCS, 'notes'), { recursive: true });
    await T.closeAllTabs();
    await T.openTab('notes');
    await T.js(`TD.key = ''; await refreshTaskDocs(); return 1`);
    await open();
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('#newdoc-folders [data-id]')].map((r) => r.dataset.id)`).then((ids) => ids.filter((f) => ['notes', 'report', 'report/20261209'].includes(f))), ['notes', 'report', 'report/20261209']);
    await typeIn('rep');
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('#newdoc-folders [data-id]')].map((r) => r.dataset.id)`), ['report', 'report/20261209'], 'typing narrows the folders');
    await T.click('#newdoc-folders [data-id="report/20261209"]');
    assert.equal(await T.js(`return document.querySelector('#newdoc-path').value`), 'report/20261209/', 'a folder fills the path');
    await typeIn('report/20261209/howitworks.doc');
    assert.equal(await T.text('#newdoc-where'), 'Creates docs/report/20261209/howitworks.md');
    assert.ok((await onScreen('#newdoc-box button, #newdoc-path, #newdoc-kind')).every(Boolean), 'every button and field is on screen');
    await T.shot('w69-new-document');
    await T.js(`document.querySelector('#newdoc-path').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return 1`);
    await T.until('it opens for writing', `Tabs.active()?.key === 'taskdoc:howitworks'`, 10000);
    assert.equal(fs.readFileSync(path.join(DOCS, 'report/20261209/howitworks.md'), 'utf8'), '', 'a new doc starts empty: no heading copied from its name');
    await T.js(`await saveDoc('howitworks'); return 1`);
    await T.until('the empty doc saves and shows as a page under its title', `TD.open.get('howitworks').draft === null && !!document.querySelector('.egroup.focus .view-taskdoc .fv-md') && !TD.open.get('howitworks').said`, 10000);
    assert.equal(await T.js(`return document.querySelector('.egroup.focus .view-taskdoc .fv-md').innerText.includes('howitworks')`), false, 'the title is not repeated in the page');
    await T.shot('w69-empty-doc');
  });

  step('w69 a new plan made from its + starts empty: the title names it, the text is not a copy', async () => {
    await T.js(`const f = docNaming('plan'); window.w69Field = f; document.body.append(f); f.input.value = 'Launch plan';
      f.input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return 1`);
    await T.until('it opens', `Tabs.active()?.key === 'taskdoc:launch-plan'`, 10000);
    assert.equal(fs.readFileSync(path.join(DOCS, 'launch-plan.md'), 'utf8'), '', 'no heading copied from the title');
    await T.js(`window.w69Field.remove(); editDoc('launch-plan', false); await removeDoc('launch-plan'); return 1`);
  });

  step('w69 the Docs list is a tree: folders, then docs; the new doc\'s folders are open', async () => {
    await T.until('the tree', `!!document.querySelector('#grp-taskdocs [role=tree] [data-id="howitworks"]')`, 10000);
    const ids = await rows();
    assert.ok(ids.indexOf('dir:report') < ids.indexOf('dir:report/20261209') && ids.indexOf('dir:report/20261209') < ids.indexOf('howitworks'), ids.join());
    assert.ok(ids.includes('dir:notes'), 'an empty folder shows');
    await T.shot('w69-tree');
  });

  step('w69 a folder\'s hover + opens the dialog with its path; HTML adds .html; a taken name is refused in words', async () => {
    const plus = '#grp-taskdocs [data-id="dir:notes"] .dir-add';
    assert.equal(await T.js(`return getComputedStyle(document.querySelector('${plus}')).opacity`), '0', 'the + hides at rest');
    await T.js(`document.querySelector('#grp-taskdocs [data-id="dir:notes"]').focus(); return 1`);
    await T.until('the + shows on a focused or hovered folder', `getComputedStyle(document.querySelector('${plus}')).opacity === '1'`);
    assert.ok((await onScreen(plus)).every(Boolean), 'the + is on screen');
    await T.js(`document.querySelector('${plus}').click(); return 1`);
    await T.until('the dialog with notes/', `document.querySelector('#newdoc-path')?.value === 'notes/'`);
    await typeIn('notes/Meeting one');
    await T.click('#newdoc-kind');
    await T.until('the Kind menu', `!!document.querySelector('[role=menu] [data-value="html"]')`);
    await T.js(`document.querySelector('[role=menu] [data-value="html"]').click(); return 1`);
    await T.until('the html line', `document.querySelector('#newdoc-where').textContent === 'Creates docs/notes/Meeting one.html'`);
    await T.shot('w69-folder-add');
    await T.click('#newdoc-create');
    await T.until('it opens', `Tabs.active()?.key === 'taskdoc:meeting-one'`, 10000);
    await T.until('the dialog closes', `!document.querySelector('#newdoc-path')`);
    assert.equal(fs.readFileSync(path.join(DOCS, 'notes/Meeting one.html'), 'utf8'), '', 'a new doc starts empty: no heading copied from its name');
    await T.js(`editDoc('meeting-one', false); return 1`);
    await T.until('drawn as HTML', `!!document.querySelector('.egroup.focus .view-taskdoc iframe.pad-html')`, 10000);
    await open();
    await typeIn('notes/Meeting one');
    await T.click('#newdoc-create');
    await T.until('the reason', `document.querySelector('#newdoc-error')?.textContent.includes('already has a document named Meeting one')`, 10000);
    await typeIn('../up');
    await T.click('#newdoc-create');
    await T.until('the path rule', `document.querySelector('#newdoc-error')?.textContent.startsWith('A path is folders')`);
    await T.shot('w69-refused');
    await T.click('#newdoc-cancel');
    await T.until('the dialog closes', `!document.querySelector('#newdoc-path')`);
  });

  step('w69 the agent writes a web page doc; text picked on the page opens a comment kept on the HTML line it came from', async () => {
    const group = path.join(fx.g, 'group.json');
    fs.writeFileSync(group, JSON.stringify({ ...JSON.parse(fs.readFileSync(group, 'utf8')), front: 'ai_sloth' }));
    const PAGE = '<h1>Retry page</h1>\n<p>The first try waits a minute.</p>\n<p>The third try waits <b>five</b> minutes.</p>\n';
    assert.ok(!tool(T.SESSION,'add_doc', { title: 'Retry page', text: PAGE, format: 'html' }).error, 'the agent writes it');
    assert.equal(fs.readFileSync(path.join(DOCS, 'retry-page.html'), 'utf8').trimEnd(), PAGE.trimEnd());
    await T.until('it is listed', `!!document.querySelector('#grp-taskdocs [data-id="retry-page"]')`, 10000);
    await T.js(`openDoc('retry-page'); return 1`);
    const FRAME = `document.querySelector('.egroup.focus .view-taskdoc iframe.pad-html')`;
    await T.until('drawn as a page', `!!${FRAME}?.contentDocument?.querySelector('b')`, 10000);
    await T.js(`const d = ${FRAME}.contentDocument, p = d.querySelectorAll('p')[1], r = d.createRange(); r.selectNodeContents(p);
      d.getSelection().removeAllRanges(); d.getSelection().addRange(r); d.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })); return 1`);
    assert.equal(await commentOn('retry-page', 'line 3', 'Say why five'), T.SESSION, 'Goes to starts on the session that made the page');
    await T.until('kept on line 3 with the words picked, sent to that session', `CM.list.some((c) => c.file === 'doc:retry-page' && c.line === 3 && c.body.includes('The third try waits five minutes.') && c.body.endsWith('Say why five') && c.delivered_to === '${T.SESSION}')`, 10000);
    await sideList('retry-page', 'Say why five');
    await T.until('a mark on the words inside the page', `!!${FRAME}.contentDocument.querySelector('.cm-qmark')`, 10000);
    await T.shot('w69-page-comment');
  });

  step('w69 text picked on a Markdown doc opens a comment on its source line; Comment hands it to the session picked; Resolve clears it', async () => {
    const MDTEXT = '# Retry notes\n\nThe first try waits a minute.\n\n| Try | Wait |\n|---|---|\n| 3 | **five** minutes |\n';
    assert.ok(!tool(T.SESSION,'add_doc', { title: 'Retry notes', text: MDTEXT }).error, 'the agent writes it');
    await T.until('it is listed', `!!document.querySelector('#grp-taskdocs [data-id="retry-notes"]')`, 10000);
    await T.js(`openDoc('retry-notes'); return 1`);
    const CELL = `[...document.querySelectorAll('.egroup.focus .view-taskdoc .fv-md td')].find((c) => c.textContent.includes('five'))`;
    await T.until('drawn as a page', `!!${CELL}`, 10000);
    await T.js(`const r = document.createRange(); r.selectNodeContents(${CELL}); getSelection().removeAllRanges(); getSelection().addRange(r);
      document.dispatchEvent(new Event('selectionchange')); ${CELL}.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })); return 1`);
    const sentBefore = fx.rows('talk-sent.jsonl').length;
    await commentOn('retry-notes', 'line 7', 'Why five?');
    const card = await sideList('retry-notes', 'Why five?');
    await T.shot('w69-markdown-comment');
    await T.until('sent to the chat', `CM.list.some((c) => c.file === 'doc:retry-notes' && c.delivered_to === '${T.SESSION}')`, 10000);
    const id = await T.js(`return CM.list.find((c) => c.file === 'doc:retry-notes' && c.delivered_to === '${T.SESSION}').id`);
    for (let i = 0; i < 50 && fx.rows('talk-sent.jsonl').length <= sentBefore; i++) await T.sleep(200);
    assert.equal(fx.rows('talk-sent.jsonl').at(-1).text, `Read my comment ${id} on line 7 of the doc "Retry notes".`);
    await T.js(`[...${card}.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Resolve').click(); return 1`);
    await T.until('resolved: gone from beside the page', `!document.querySelector('.egroup.focus [data-doc-comments="retry-notes"]')`, 10000);
  });

  step('w69 Made by keeps only folders that hold a picked doc', async () => {
    execFileSync('python3', ['-c', 'import sys, task_docs; task_docs.add(sys.argv[1], "agent:builder", "Agent folder doc", "# A\\n", "", "doc", "agents/Agent folder doc")', fx.g],
      { cwd: T.path.join(__dirname, '../../../skill/scripts') });
    await T.js(`TD.dirs.add('agents'); TD.key = ''; await refreshTaskDocs(); return 1`);
    const madeByAgents = async () => {
      await T.until('the last menu gone', `!document.querySelector('[role=menu]')`);
      await T.click('#side-scroll [data-filter]');
      await T.until('the filter menu', `!!document.querySelector('[role=menu] [data-value="by"]')`);
      await T.click('[role=menu] [data-value="by"]');
      await T.until('the Made by choices', `!!document.querySelector('[role=menu] [data-value="session"]')`);
      await T.js(`document.querySelector('[role=menu] [data-value="session"]').click(); return 1`);
    };
    await madeByAgents();
    await T.until('only the agents folder', `!document.querySelector('#grp-taskdocs [data-id="dir:report"]')`);
    const ids = await rows();
    assert.ok(ids.includes('dir:agents') && ids.includes('agent-folder-doc') && !ids.includes('howitworks') && !ids.includes('dir:notes'), ids.join());
    await T.shot('w69-filtered');
    await madeByAgents();
    await T.until('every folder again', `!!document.querySelector('#grp-taskdocs [data-id="dir:report"]')`);
  });
};
