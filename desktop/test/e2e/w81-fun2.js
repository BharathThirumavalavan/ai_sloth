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
  const GROUP = 'Tabs.group().body', TAB_BUTTON = `${GROUP}.querySelector('[data-full-screen]')`, PAGE = '.egroup.focus .view-taskdoc .fv-md';
  const watch = (sel) => T.js(`window.__seen = { wave: false, dots: 0 }; const el = ${sel};
    new MutationObserver(() => { if (el.querySelector('[role=progressbar] .m3-wave')) window.__seen.wave = true; window.__seen.dots = Math.max(window.__seen.dots, el.querySelectorAll('span.size-1.rounded-full').length); })
      .observe(el, { childList: true, subtree: true }); return 1`);

  step('W81 full screen grows out of its own button, then fills the screen; the same button puts it back', async () => {
    const lines = Array.from({ length: 40 }, (_, i) => `Line ${i + 1} of the grow doc.`).join('\n\n');
    const slug = ADD('Grow doc', `# Grow doc\n\n${lines}\n`);
    await openDocTab(slug);
    await T.until('the button', `!!${TAB_BUTTON}`, 10000);
    await T.js(`window.__grow = []; const g = ${GROUP}; const tick = () => { window.__grow.push(getComputedStyle(g).clipPath); if (window.__grow.length < 120) requestAnimationFrame(tick); }; ${TAB_BUTTON}.click(); requestAnimationFrame(tick); return 1`);
    await T.until('the page clipped to the button\'s spot', `getComputedStyle(${GROUP}).clipPath.startsWith('inset')`, 8000);
    await T.sleep(60);
    await T.shot('fun2-6-growing');
    await T.until('the doc fills the screen with nothing clipped', `(() => { const b = ${GROUP}.getBoundingClientRect(); return document.fullscreenElement === ${GROUP} && b.width === innerWidth && b.height === innerHeight && getComputedStyle(${GROUP}).clipPath === 'none'; })()`, 8000);
    const first = await T.js(`return window.__grow.find((c) => c.startsWith('inset'))`);
    const [top, right, bottom, left] = first.match(/-?[\d.]+px/g).map(parseFloat);
    assert.ok(top > 500 && left > 1000 && right < 100 && bottom < 100, `it starts at the button in the lower right: ${first}`);
    await T.shot('fun2-6-full');
    await T.js(`${TAB_BUTTON}.click()`);
    await T.until('the same button puts it back', `!document.fullscreenElement && ${GROUP}.getBoundingClientRect().height < innerHeight`, 8000);
  });

  step('W81 every doc and HTML page ends in a still wavy line', async () => {
    const md = ADD('End line', '# End line\n\nThe retry waits twice.\n');
    await openDocTab(md);
    const mask = (sel) => T.js(`return getComputedStyle(document.querySelector(${JSON.stringify(sel)}), '::after').maskImage`);
    assert.match(await mask(PAGE), /svg/, 'the Markdown doc has the wavy end mask');
    await T.shot('fun2-5-doc-end');
    const html = ADD('End page', '<h1>End page</h1>\n<p>The first try waits a minute.</p>\n', 'html');
    await openDocTab(html);
    assert.match(await mask(PAGE), /svg/, 'the HTML page has it too');
  });

  step('W81 a saved doc: the status bar says Saved and the pencil springs back with a burst', async () => {
    const slug = ADD('Save me', '# Save me\n\nThe retry waits twice.\n');
    await openDocTab(slug);
    await T.click('.egroup.focus [data-act="taskdoc-edit"]');
    const ED = T.writer('.view-taskdoc');
    await T.until('the writer', `!!${ED}`, 10000);
    await T.js(`const t = ${ED}; t.setValue(t.getValue().replace('twice', 'three times')); return 1`);
    await watch(`document.querySelector('.egroup.focus')`);    await T.click('.egroup.focus [data-act="taskdoc-save"]');
    await T.until('the pencil back', `!!document.querySelector('.egroup.focus [data-act="taskdoc-edit"]')`, 10000);
    await T.sleep(380);
    await T.shot('fun2-1-saved');
    await T.statusIs('the Saved status', 'Saved.');
    await T.until('six burst dots on the pencil', `window.__seen.dots === 6`, 3000);
  });

  step('W81 Resolve folds the comment card away with a green burst, then the list drops it', async () => {
    const slug = ADD('Resolve me', '# Resolve me\n\nThe third try waits five minutes.\n');
    await openDocTab(slug);
    await T.js(`showPageComments('doc:x', true); const r = await api.call('comment_add', { file: 'doc:${slug}', line: 3, body: '> The third try waits five minutes.\\n\\nSay why five', kind: 'review', side: 'new', hold: true }); CM.key = ''; await refreshComments(); return r.ok`);
    const side = `document.querySelector('.egroup.focus [data-doc-comments="${slug}"]')`;
    await T.until('the card beside the doc', `!!${side}`, 10000);
    await T.shot('fun2-2-before');
    const resolve = `[...${side}.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Resolve comment')`;
    await watch(resolve);
    await T.js(`${resolve}.click(); return 1`);
    await T.sleep(180);
    await T.shot('fun2-2-folding');
    await T.until('gone from beside the doc', `!${side}`, 10000);
    assert.equal((await T.js(`return window.__seen`)).dots, 6, 'six burst dots on Resolve');
  });

  step('W81 the Dictionary: the empty state springs in on the cookie shape; a new word lands under its letter and the letter pops', async () => {
    fx.taskDb('DELETE FROM words');
    await T.openTab('notes');
    await T.js(`NOTES.key = ''; await refreshNotes(); return 1`);
    await T.click('#grp-notes-words [data-id="dictionary"]');
    await T.until('the empty Dictionary', `document.querySelector('[data-dictionary] [data-word-detail] .empty')?.textContent === 'No words yet.'`, 10000);
    const look = await T.js(`const s = getComputedStyle(document.querySelector('[data-dictionary] .empty'), '::before'); return [/svg/.test(s.maskImage), s.animationName]`);
    assert.deepEqual(look, [true, 'm3-spring-in'], 'the cookie mask and the spring');
    await T.sleep(600);
    await T.shot('fun2-7-empty');
    await T.js(`document.querySelector('#word-new').click(); return 1`);
    await T.until('the form', `!!document.querySelector('#word-box')`, 5000);
    await T.js(`for (const [id, v] of [['word-name', 'Callback'], ['word-meaning', 'a second visit for the same fault']]) { const i = document.getElementById(id); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); } return 1`);
    await T.js(`window.__row = []; const tick = () => { const r = document.querySelector('[data-notes-scroll] [data-id="callback"]'); window.__row.push(r ? getComputedStyle(r).transform.replace(/^matrix\\(1, 0, 0, 1, 0, 0\\)$/, 'none') : 'none'); if (window.__row.length < 180) requestAnimationFrame(tick); }; requestAnimationFrame(tick);
      document.querySelector('#word-save').click(); return 1`);
    await T.until('the word picked', `document.querySelector('[data-dictionary] [data-word] h1')?.textContent === 'callback'`, 10000);
    await T.sleep(150);
    await T.shot('fun2-3-word-lands');
    await T.sleep(800);
    const row = await T.js(`return window.__row`);
    assert.ok(row.some((t) => t.startsWith('matrix')), `the row grew in from the form: ${row.slice(0, 8).join(' | ')}`);
    assert.equal(await T.js(`return document.querySelector('[data-word-jump] [data-jump="C"]').disabled`), false, 'C is lit');
    fx.taskDb("DELETE FROM words WHERE word = 'callback'");
  });

  step('W81 Send to session runs the wavy line under the button while it sends, then bursts', async () => {
    await T.openSession();
    const slug = ADD('Board send', '# Board send\n\n```mermaid\nflowchart LR\n  a[Ask] --> b[Retry]\n```\n');
    await openDocTab(slug);
    const fig = `document.querySelector('.egroup.focus .view-taskdoc figure.mermaid')`;
    await T.until('the picture', `${fig}?.querySelector('img')?.naturalWidth > 0`, 30000);
    await T.js(`[...${fig}.querySelectorAll('button')].find((b) => b.textContent.includes('Open as whiteboard')).click()`);
    await T.until('the board', `!!${fig}.board?.api && !!${fig}.querySelector('.fig-bar button')`, 30000);
    const send = `[...${fig}.querySelectorAll('.fig-bar button')].find((b) => b.textContent.includes('Send to session'))`;
    await T.js(`${fig}.scrollIntoView({ block: 'center' })`);
    await watch(send);
    await T.js(`${send}.click(); return 1`);
    await T.until('sent to the session', `document.querySelector('#status').title.startsWith('Sent to')`, 10000);
    await T.sleep(100);
    await T.shot('fun2-4-sent');
    assert.deepEqual(await T.js(`return window.__seen`), { wave: true, dots: 6 }, 'the wave ran, then the burst');
  });
};
