module.exports = (step, T) => {
  const { assert, fs, path, fx } = T;
  const DOCS = path.join(fx.g, 'docs'), VIEW = `document.querySelector('.egroup.focus .view-taskdoc')`, FRAME = `${VIEW}?.querySelector('iframe.pad-html')`;
  const BAR = `document.querySelector('.egroup.focus .page-over .fv-find')`;
  const press = (on = 'document') => T.js(`${on}.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', code: 'KeyF', ctrlKey: true, bubbles: true, cancelable: true })); return 1`);
  const type = (words, bar = BAR) => T.js(`const i = ${bar}.querySelector('input'); i.value = ${JSON.stringify(words)}; i.dispatchEvent(new Event('input', { bubbles: true })); return 1`);
  const marked = (win = 'window') => `[...(${win}.CSS.highlights.get('fv-hit') || [])].map(String)`;
  const now = (win = 'window') => `[...(${win}.CSS.highlights.get('fv-cur') || [])].map((r) => r.startContainer.data)[0]`;
  const addDoc = (slug, title, file, text) => {
    fs.mkdirSync(DOCS, { recursive: true });
    fs.writeFileSync(path.join(DOCS, file), text);
    fx.taskDb('INSERT INTO docs (slug, title, kind, path, summary, by, at) VALUES (?, ?, ?, ?, ?, ?, ?)', [slug, title, 'doc', `docs/${file}`, '', 'agent:builder', '2026-11-28T03:30:00Z']);
  };

  step('W120 Ctrl+F finds words in an open doc, steps through them, and closes with the tab', async () => {
    addDoc('w120-notes', 'Heron notes', 'w120-notes.md', '# Heron notes\n\nThe heron waits.\n\nA second Heron flies.\n');
    addDoc('w120-page', 'Heron page', 'w120-page.html', '<style>.heron{color:red}</style><h1>Egret page</h1><p>One egret here.</p><p>Last egret there.</p>');
    await T.openTab('notes');
    await T.until('both listed', `!!document.querySelector('#grp-taskdocs [data-id="w120-notes"]') && !!document.querySelector('#grp-taskdocs [data-id="w120-page"]')`, 15000);
    await T.js(`openDoc('w120-notes'); return 1`);
    await T.until('the doc is drawn', `${VIEW}?.querySelector('.fv-md')?.textContent.includes('second Heron')`, 10000);
    await press();
    await T.until('Find is open with the cursor in it', `${BAR}?.classList.contains('open') && ${BAR}.contains(document.activeElement)`);
    await type('heron');
    await T.until('every match is marked', `${marked()}.length >= 3`);
    assert.equal(await T.js(`return ${marked()}.every((w) => /^heron$/i.test(w))`), true);
    const first = await T.js(`return ${now()}`);
    await T.js(`${BAR}.querySelector('input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return 1`);
    assert.notEqual(await T.js(`return ${now()}`), first, 'Enter goes to the next match');
    assert.equal(await T.js(`const b = ${BAR}.getBoundingClientRect(), t = ${VIEW}.querySelector('.fv-md').getBoundingClientRect(); return b.bottom <= t.top && b.right <= innerWidth && b.width > 200`), true, 'the bar is whole and covers no text');
    await T.shot('w120-doc');
  });

  step('W120 Ctrl+F finds words in a web page doc, also when the page itself has the cursor', async () => {
    await T.js(`openDoc('w120-page'); return 1`);
    await T.until('the page is drawn', `!!${FRAME}?.contentDocument?.querySelector('h1')`, 10000);
    assert.deepEqual(await T.js(`return [${BAR}.classList.contains('open'), ${marked()}.length]`), [false, 0], 'another tab starts with Find closed and no marks left');
    await press(`${FRAME}.contentDocument.body`);
    await T.until('Find is open', `${BAR}.classList.contains('open')`);
    await type('egret');
    await T.until('the matches in the page are marked', `${marked(`${FRAME}.contentWindow`)}.length === 3`);
    assert.equal(await T.js(`return ${FRAME}.contentWindow.getComputedStyle(${FRAME}.contentDocument.body, '::highlight(fv-hit)').backgroundColor !== 'rgba(0, 0, 0, 0)'`), true, 'the marks have a colour inside the page');
    await T.shot('w120-page');
    await type('heron');
    await T.until('none', `${marked(`${FRAME}.contentWindow`)}.length === 0`);
    assert.equal(await T.js(`return ${now(`${FRAME}.contentWindow`)} ?? null`), null, 'the page\'s own style text is never a match');
  });

  step('W120 Ctrl+F still finds words in a rendered file and in the chat', async () => {
    fs.writeFileSync(path.join(fx.repo, 'w120.md'), '# Stork\n\nA stork stands.\n');
    await T.js(`openFile('w120.md'); return 1`);
    await T.until('the file is drawn', `!!document.querySelector('.egroup.focus .fv-body .fv-md h4, .egroup.focus .fv-body .fv-md h1')`, 10000);
    await press();
    await type('stork', `document.querySelector('.egroup.focus .fv > .fv-float .fv-find')`);
    await T.until('marked in the file', `${marked()}.length === 2`);
    await T.openSession();
    await press();
    await T.until('Find opens in the chat', `document.querySelector('#chat-find .fv-find').classList.contains('open')`);
  });
};
