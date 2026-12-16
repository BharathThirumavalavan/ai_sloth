module.exports = (step, T) => {
  const { assert, fx, tool } = T;
  const ADD = (title, text, format) => {
    const group = `${fx.g}/group.json`;
    T.fs.writeFileSync(group, JSON.stringify({ ...JSON.parse(T.fs.readFileSync(group, 'utf8')), front: 'ai_sloth' }));
    const r = tool(T.SESSION, 'add_doc', { title, text, ...(format ? { format } : {}) });
    assert.ok(!r.error, r.text);
    return JSON.parse(r.text).slug;
  };
  const openDocTab = async (slug) => {
    await T.openTab('notes');
    await T.until('the doc is listed', `!!document.querySelector('#grp-taskdocs [data-id="${slug}"]')`, 15000);
    await T.click(`#grp-taskdocs [data-id="${slug}"]`);
    await T.until('the doc is open', `Tabs.active()?.key === 'taskdoc:${slug}' && !!document.querySelector('.egroup.focus .view-taskdoc [data-doc]')`, 15000);
  };
  const fills = (el) => `(() => { const b = ${el}.getBoundingClientRect(); return document.fullscreenElement === ${el} && b.left === 0 && b.top === 0 && b.width === innerWidth && b.height === innerHeight; })()`;
  const buttonState = (button) => T.js(`const b = ${button}; return [b.querySelector('.icon')?.textContent, b.getAttribute('aria-label')]`);
  const escapeOut = async (el, what) => {
    T.key('Escape');
    await T.until(`Esc brings ${what} back`, `!document.fullscreenElement && ${el}.getBoundingClientRect().height < innerHeight`, 8000);
  };
  const GROUP = 'Tabs.group().body', TAB_BUTTON = `${GROUP}.querySelector('[data-full-screen]')`;

  step('w79 a whiteboard in a doc fills the screen from its own Full screen button, still draws there, and Esc puts it back', async () => {
    const slug = ADD('Board in a doc', '# Board in a doc\n\nThe flow.\n\n```mermaid\nflowchart LR\n  a[Ask] --> b[Build]\n```\n');
    await openDocTab(slug);
    const fig = `document.querySelector('.egroup.focus .view-taskdoc figure.mermaid')`;
    await T.until('the picture', `${fig}?.querySelector('img')?.naturalWidth > 0`, 30000);
    await T.js(`[...${fig}.querySelectorAll('button')].find((b) => b.textContent.includes('Open as whiteboard')).click()`);
    await T.until('the board with its Full screen button', `!!${fig}.board?.api && ${fig}.board.api.getSceneElements().length > 1 && !!${fig}.querySelector('.fig-bar [data-full-screen]')`, 30000);
    const button = `${fig}.querySelector('.fig-bar [data-full-screen]')`;
    assert.deepEqual(await buttonState(button), ['fullscreen', 'Full screen']);
    await T.js(`${fig}.scrollIntoView({ block: 'center' })`);
    await T.sleep(400);
    assert.ok(await T.js(`const b = ${button}.getBoundingClientRect(); return ${button}.contains(document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2))`), 'the button is on screen, not under the page tools');
    await T.shot('w78-board-before');
    await T.js(`${button}.click()`);
    await T.until('the board fills the screen', fills(fig), 8000);
    await T.until('the drawing area grows with it', `${fig}.querySelector('.fig-board').getBoundingClientRect().height > innerHeight * 0.8`, 8000);
    assert.deepEqual(await buttonState(button), ['fullscreen_exit', 'Leave full screen (Esc)']);
    const before = await T.js(`return ${fig}.board.api.getSceneElements().length`);
    await T.js(`const api = ${fig}.board.api;
      api.updateScene({ elements: [...api.getSceneElements(), { id: 'w78box', type: 'rectangle', x: 40, y: 200, width: 120, height: 60, angle: 0, strokeColor: '#e6e6e6', backgroundColor: 'transparent',
        fillStyle: 'solid', strokeWidth: 1, strokeStyle: 'solid', roughness: 0, opacity: 100, groupIds: [], frameId: null, roundness: null, seed: 1, version: 1, versionNonce: 1, isDeleted: false,
        boundElements: null, updated: 1, link: null, locked: false }] });`);
    assert.equal(await T.js(`return ${fig}.board.api.getSceneElements().length`), before + 1, 'the board still takes a drawing in full screen');
    await T.sleep(600);
    await T.shot('w78-board-full-screen');
    await escapeOut(fig, 'the board');
    assert.deepEqual(await buttonState(button), ['fullscreen', 'Full screen']);
    assert.equal(await T.js(`return !!${fig}.board.api.getSceneElements().find((e) => e.id === 'w78box')`), true, 'the drawing stays after full screen');
    await T.sleep(400);
    await T.shot('w78-board-after');
  });

  step('w79 an HTML page fills the screen from the Full screen button in its tool row, its text still picks for a comment, and Esc puts it back', async () => {
    const slug = ADD('Full page', '<h1>Full page</h1>\n<p>The first try waits a minute.</p>\n', 'html');
    await openDocTab(slug);
    await T.until('the page frame and the button', `!!${GROUP}.querySelector('iframe.pad-html') && !!${TAB_BUTTON}`, 10000);
    assert.deepEqual(await buttonState(TAB_BUTTON), ['fullscreen', 'Full screen']);
    await T.js(`${TAB_BUTTON}.click()`);
    await T.until('the page fills the screen', fills(GROUP), 8000);
    assert.ok(await T.js(`const f = ${GROUP}.querySelector('iframe.pad-html').getBoundingClientRect(); return f.width > innerWidth * 0.5 && f.bottom <= innerHeight`), 'the page sits in the full screen');
    assert.deepEqual(await buttonState(TAB_BUTTON), ['fullscreen_exit', 'Leave full screen (Esc)']);
    await T.js(`const d = ${GROUP}.querySelector('iframe.pad-html').contentDocument, r = d.createRange();
      r.selectNodeContents(d.querySelector('p')); d.getSelection().removeAllRanges(); d.getSelection().addRange(r); d.dispatchEvent(new MouseEvent('mouseup'))`);
    await T.until('the selection pill', `!!document.querySelector('#reply-pill [data-act="comment"]')`, 8000);
    await T.sleep(500);
    const [left, top, right, bottom] = (await T.boxes(['#reply-pill [data-act="comment"]']))[0];
    T.mouseClick(Math.round((left + right) / 2), Math.round((top + bottom) / 2));
    await T.until('a mouse click on Add comment opens the comment box over the full screen page', `!!document.querySelector('[data-page-comment] textarea')`, 8000);
    await T.shot('w78-html-full-screen');
    await T.js(`document.querySelector('[data-page-comment] .rv-cancel').click()`);
    await T.until('the comment box closes', `!document.querySelector('[data-page-comment]')`, 8000);
    await escapeOut(GROUP, 'the page');
    assert.deepEqual(await buttonState(TAB_BUTTON), ['fullscreen', 'Full screen']);
  });

  step('w79 a doc fills the screen, keeps its tool row and scrolls there; the same button puts it back', async () => {
    const lines = Array.from({ length: 80 }, (_, i) => `Line ${i + 1} of the long doc.`).join('\n\n');
    const slug = ADD('Long doc', `# Long doc\n\n${lines}\n`);
    await openDocTab(slug);
    const page = `${GROUP}.querySelector('.view-taskdoc [data-doc]')`;
    await T.until('the button', `!!${TAB_BUTTON}`, 10000);
    await T.js(`${TAB_BUTTON}.click()`);
    await T.until('the doc fills the screen', fills(GROUP), 8000);
    await T.js(`${page}.scrollTop = 600`);
    assert.ok(await T.js(`return ${page}.scrollTop > 0`), 'the doc scrolls in full screen');
    assert.ok(await T.js(`const b = ${TAB_BUTTON}.getBoundingClientRect(); return b.width > 0 && b.bottom <= innerHeight && b.right <= innerWidth`), 'the button stays on screen');
    await T.shot('w78-doc-full-screen');
    await T.js(`${TAB_BUTTON}.click()`);
    await T.until('the same button puts it back', `!document.fullscreenElement && ${GROUP}.getBoundingClientRect().height < innerHeight`, 8000);
    assert.deepEqual(await buttonState(TAB_BUTTON), ['fullscreen', 'Full screen']);
  });
};
