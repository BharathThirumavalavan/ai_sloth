module.exports = (step, T) => {
  const { assert, fs, path, fx, tool } = T;
  const SHOTS = process.env.E2E_SHOTS || path.join(__dirname, '..', 'shots');
  const { windows } = require('../../main.js');
  const torn = () => [...windows.values()].find((w) => w.torn);
  const inTorn = (code) => torn().win.webContents.executeJavaScript(`(() => { ${code} })()`);
  const tornUntil = async (what, code, ms = 15000) => {
    for (const end = Date.now() + ms; Date.now() < end; await T.sleep(150)) if (torn() && await inTorn(code).catch(() => false)) return;
    throw new Error(`timed out: ${what}`);
  };
  const dragOut = (key) => T.js(`const t = document.querySelector('#doc-head [data-key=${JSON.stringify(key)}]');
    t.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: new DataTransfer() }));
    t.dispatchEvent(new DragEvent('dragend', { bubbles: true, screenX: screenX + outerWidth + 240, screenY: screenY + 120, dataTransfer: new DataTransfer() })); return 1`);
  const strip = `[...document.querySelectorAll('#doc-head [role=tab][data-key]')].map((t) => t.dataset.key)`;
  const FRAME = `document.querySelector('.egroup.focus .view-taskdoc iframe.pad-html')`;

  step('W76 a tab dragged out of the window opens alone in its own ai_sloth window; unsaved edits ask first; closing that window leaves the main one as it was', async () => {
    fs.writeFileSync(path.join(fx.repo, 'w76-out.txt'), 'torn out\n');
    await T.openTab('code');
    await T.js(`prefs.autoSave = false; savePrefs(); openFile('w76-out.txt'); setLayout(Layout.keepOpen(S.layout, S.layout.focus, 'file:w76-out.txt'))`);
    await T.until('the file is open in the editor', `${strip}.includes('file:w76-out.txt') && !!D.open.get('file:w76-out.txt')?.model`, 10000);
    const saved = await T.js(`return localStorage.getItem('sloth-prefs')`);

    await T.js(`const rt = D.open.get('file:w76-out.txt'); rt.model.setValue('changed\\n'); return 1`);
    await T.until('the tab is unsaved', `isDirty('file:w76-out.txt')`);
    await dragOut('file:w76-out.txt');
    await T.until('it asks about the unsaved edit', `!!document.querySelector('dialog[open]')?.textContent.includes('Save changes to w76-out.txt?')`);
    await T.js(`[...document.querySelectorAll('dialog[open] button')].find((b) => b.textContent.trim() === 'Cancel').click(); return 1`);
    await T.until('Cancel keeps the tab here', `!document.querySelector('dialog[open]') && ${strip}.includes('file:w76-out.txt')`);
    assert.equal(torn(), undefined, 'no window opened');
    await T.js(`const rt = D.open.get('file:w76-out.txt'); rt.model.setValue('torn out\\n'); rt.saved = rt.model.getAlternativeVersionId(); return 1`);

    const before = windows.size, drop = await T.js(`return [screenX + outerWidth + 240, screenY + 120]`);
    await dragOut('file:w76-out.txt');
    await T.until('a second window', () => windows.size === before + 1, 10000);
    await tornUntil('the new window shows the file and nothing else', `return JSON.stringify(S.layout.groups.map((g) => g.tabs.map((t) => t.key))) === '[["file:w76-out.txt"]]'
      && !!document.querySelector('#view-file .code-host')?.getClientRects().length && D.code?.getModel()?.getValue() === 'torn out\\n'`);
    const box = torn().win.getBounds();
    assert.deepEqual([box.width, box.height, box.x, box.y], [720, 480, drop[0] - 80, drop[1] - 16], 'a small window where the tab was dropped');
    assert.deepEqual(await inTorn(`return ['#activity', '#side', '#title-center', '#title-tools', '#layout-ctl', '#doc-head', '#statusbar', '#win-top'].map((s) => document.querySelector(s)?.getClientRects().length || 0)`),
      [0, 0, 0, 0, 0, 1, 1, 1], 'a tab bar, the editor and the status bar; no rail, side bar or task switcher; the always-on-top pin');
    await T.until('the main window let it go', `!${strip}.includes('file:w76-out.txt')`);
    await inTorn(`prefs.w76 = 1; savePrefs(); return 1`);
    const kept = JSON.parse(await T.js(`return localStorage.getItem('sloth-prefs')`));
    assert.ok(saved.includes('w76-out.txt') && !JSON.stringify(kept.layout).includes('w76-out.txt') && !('w76' in kept),
      'the saved layout is the main window\'s, without the tab; the new window writes none of its own');

    await inTorn(`document.querySelector('#win-top').click(); return 1`);
    await T.until('the pin keeps it above other windows', () => torn().win.isAlwaysOnTop(), 5000);
    await inTorn(`document.querySelector('#win-top').click(); return 1`);
    await T.until('a second click lets it go', () => !torn().win.isAlwaysOnTop(), 5000);

    fs.writeFileSync(path.join(fx.repo, 'w76-two.txt'), 'second\n');
    await T.js(`openFile('w76-two.txt'); setLayout(Layout.keepOpen(S.layout, S.layout.focus, 'file:w76-two.txt'))`);
    await T.until('a second file in the main window', `${strip}.includes('file:w76-two.txt') && !!D.open.get('file:w76-two.txt')?.model`, 10000);
    const payload = (key) => `JSON.stringify({ win: S.info.id, from: Layout.groupOf(S.layout, '${key}').id, tab: Layout.groupOf(S.layout, '${key}').tabs.find((t) => t.key === '${key}') })`;
    const fromMain = await T.js(`return ${payload('file:w76-two.txt')}`);
    await inTorn(`takeTab(${JSON.stringify(fromMain)}, S.layout.focus); return 1`);
    await tornUntil('dropped into the small window, it joins its tab bar', `return JSON.stringify(S.layout.groups[0].tabs.map((t) => t.key)) === '["file:w76-out.txt","file:w76-two.txt"]'`);
    await T.until('and leaves the main window', `!${strip}.includes('file:w76-two.txt')`);
    await T.sleep(600);
    fs.mkdirSync(SHOTS, { recursive: true });
    fs.writeFileSync(path.join(SHOTS, `w76-small-window-${box.width}x${box.height}.png`), (await torn().win.webContents.capturePage()).toPNG());
    const main = T.win.getBounds();
    await T.shot(`w76-main-window-${main.width}x${main.height}`);

    const fromSmall = await inTorn(`return ${payload('file:w76-out.txt')}`);
    await T.js(`takeTab(${JSON.stringify(fromSmall)}, S.layout.focus); return 1`);
    await T.until('dragged back, the tab is in the main window again', `${strip}.includes('file:w76-out.txt')`, 10000);
    await tornUntil('and gone from the small one', `return JSON.stringify(S.layout.groups[0].tabs.map((t) => t.key)) === '["file:w76-two.txt"]'`);

    await inTorn(`D.open.get('file:w76-two.txt').model.setValue('edited\\n'); return 1`);
    T.win.close();
    await tornUntil('closing the main window asks about the small window\'s unsaved edit', `return !!document.querySelector('dialog[open]')?.textContent.includes('Save changes to w76-two.txt?')`);
    await inTorn(`[...document.querySelectorAll('dialog[open] button')].find((b) => b.textContent.trim() === 'Cancel').click(); return 1`);
    await T.sleep(800);
    assert.equal(windows.size, before + 1, 'Cancel keeps both windows open');
    await inTorn(`const rt = D.open.get('file:w76-two.txt'); rt.model.setValue('second\\n'); rt.saved = rt.model.getAlternativeVersionId(); return 1`);
    const last = await inTorn(`return ${payload('file:w76-two.txt')}`);
    await T.js(`takeTab(${JSON.stringify(last)}, S.layout.focus); return 1`);
    await T.until('its last tab taken, the small window closes', () => windows.size === before, 10000);
    assert.equal(await T.js(`return ['file:w76-out.txt', 'file:w76-two.txt'].every((k) => ${strip}.includes(k))`), true, 'the main window holds every tab');
    await T.js('prefs.autoSave = true; savePrefs(); return 1');
  });

  step('W76 an HTML doc follows its links inside the tab: another page, a heading on it, Back and Forward', async () => {
    const ONE = '<h1>Nav one</h1>\n<p><a href="nav-two.html#later">Go to two, later part</a></p>\n<p><a href="#end">Jump to the end</a></p>\n'
      + '<div style="height:1600px"></div>\n<h2 id="end">The end of one</h2>\n<div style="height:1600px"></div>\n';
    const TWO = '<h1>Nav two</h1>\n<div style="height:1600px"></div>\n<h2 id="later">Later part of two</h2>\n<p><a href="nav-one.html">Back to one</a></p>\n<div style="height:1600px"></div>\n';
    assert.ok(!tool(T.SESSION, 'add_doc', { title: 'Nav one', text: ONE, format: 'html' }).error);
    assert.ok(!tool(T.SESSION, 'add_doc', { title: 'Nav two', text: TWO, format: 'html' }).error);
    await T.until('both listed', `!!document.querySelector('#grp-taskdocs [data-id="nav-two"]')`, 10000);
    await T.js(`openDoc('nav-one'); return 1`);
    await T.until('page one drawn, no history bar yet', `${FRAME}?.contentDocument?.querySelector('h1')?.textContent === 'Nav one' && ${FRAME}.previousElementSibling.hidden`, 10000);
    const top = (id) => `${FRAME}.contentDocument.getElementById('${id}').getBoundingClientRect().top`;

    await T.js(`[...${FRAME}.contentDocument.querySelectorAll('a')].find((a) => a.textContent === 'Jump to the end').click(); return 1`);
    await T.until('the heading on the same page is in view', `Math.abs(${top('end')}) < 2`);
    await T.js(`[...${FRAME}.contentDocument.querySelectorAll('a')].find((a) => a.textContent.startsWith('Go to two')).click(); return 1`);
    await T.until('page two, scrolled to its later part', `${FRAME}.contentDocument.querySelector('h1')?.textContent === 'Nav two' && Math.abs(${top('later')}) < 2`, 10000);
    const bar = `${FRAME}.previousElementSibling`;
    assert.deepEqual(await T.js(`const b = ${bar}; return [b.hidden, [...b.querySelectorAll('button')].map((x) => [x.getAttribute('aria-label'), x.disabled]), b.lastElementChild.textContent]`),
      [false, [['Back (alt+left)', false], ['Forward (alt+right)', true]], 'docs/nav-two.html#later'], 'Back on, Forward off, the page named');
    assert.equal(await T.js(`return Tabs.active().key`), 'taskdoc:nav-one', 'still the same tab');
    await T.shot('w76-html-followed');

    await T.js(`${bar}.querySelector('button').click(); return 1`);
    await T.until('Back: page one at its end', `${FRAME}.contentDocument.querySelector('h1')?.textContent === 'Nav one' && ${top('end')} < 200`, 10000);
    await T.js(`${FRAME}.contentDocument.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', altKey: true })); return 1`);
    await T.until('alt+left: page one at the top', `${FRAME}.contentDocument.scrollingElement.scrollTop === 0`);
    await T.js(`${bar}.querySelectorAll('button')[1].click(); ${bar}.querySelectorAll('button')[1].click(); return 1`);
    await T.until('Forward twice: page two again', `${FRAME}.contentDocument.querySelector('h1')?.textContent === 'Nav two'`, 10000);
  });

  step('W76 footnotes: [^n] in a doc is a superscript link to a list at the end, each with a link back; in a chat message it is a label that names its source', async () => {
    const TEXT = '# Retry plan\n\nThe first retry waits a minute[^wait], the third five minutes[^cap].\n\nMore text.\n\n[^wait]: Measured on the **staging** queue.\n[^cap]: The cap the API allows.\n';
    assert.ok(!tool(T.SESSION, 'add_doc', { title: 'Footnote plan', text: TEXT }).error);
    await T.until('listed', `!!document.querySelector('#grp-taskdocs [data-id="footnote-plan"]')`, 10000);
    await T.js(`openDoc('footnote-plan'); return 1`);
    const PAGE = `document.querySelector('.egroup.focus .view-taskdoc [data-doc="footnote-plan"]')`;
    await T.until('drawn', `!!${PAGE}?.querySelector('.footnotes')`, 10000);
    assert.deepEqual(await T.js(`const p = ${PAGE}; return [[...p.querySelectorAll('sup.fn-ref')].map((s) => s.textContent), [...p.querySelectorAll('.footnotes li')].map((l) => l.textContent),
      p.textContent.includes('[^wait]')]`), [['1', '2'], ['Measured on the staging queue. ↩', 'The cap the API allows. ↩'], false]);
    await T.js(`${PAGE}.querySelector('sup.fn-ref [data-fn]').click(); return 1`);
    await T.until('the note has focus', `document.activeElement?.closest('[data-fn-id]')?.dataset.fnId === 'def-wait'`);
    await T.js(`document.activeElement.click(); return 1`);
    await T.until('back at the reference', `document.activeElement?.closest?.('[data-fn-id]')?.dataset.fnId === 'ref-wait'`);
    await T.shot('w76-footnotes-doc');

    fs.appendFileSync(path.join(fx.g, 'inbox.jsonl'), `${JSON.stringify({ at: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), from: T.SESSION, kind: 'info', by: 'test', text: 'Log check\n\nChecked the logs[^1].\n\n[^1]: From the staging run.' })}\n`);
    await T.openSession();
    await T.js(`showTab('chat'); return 1`);
    await T.until('the chat message names its source', `[...document.querySelectorAll('#items [data-cites]')].some((l) => l.textContent === 'From the staging run.')`, 10000);
    assert.equal(await T.js(`return document.querySelectorAll('#items .footnotes').length`), 0);
  });
};
