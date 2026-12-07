module.exports = (step, T) => {
  const { assert, fs, path, fx } = T;
  const DOCS = path.join(fx.g, 'docs');
  const index = () => fx.taskDb('SELECT slug, title, by, at, summary, kind, updated_by, updated_at FROM docs ORDER BY rowid');
  const addDoc = (d) => fx.taskDb('INSERT INTO docs (slug, title, kind, path, summary, by, at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [d.slug, d.title, 'doc', `docs/${d.slug}.md`, d.summary, d.by, d.at]);
  const wait = async (what, f) => { for (let i = 0; i < 120; i++) { if (await f()) return; await T.sleep(100); } assert.fail(`timed out: ${what}`); };
  const FILE = 'review/notes-target.js';
  const DOC = '# Design notes\n\nThe retry waits twice.\n\n```mermaid\nflowchart LR\n  a[Ask] --> b[Retry]\n```\n';
  const TABKEY = 'taskdoc:design-notes';

  step('w24 a doc an agent wrote is listed in the Docs part with who and when; there is no list of task notes', async () => {
    fs.mkdirSync(DOCS, { recursive: true });
    fs.writeFileSync(path.join(DOCS, 'design-notes.md'), DOC);
    addDoc({ slug: 'design-notes', title: 'Design notes', by: 'agent:builder', at: '2026-11-28T03:30:00Z', summary: 'How the retry works' });
    fs.mkdirSync(path.join(fx.repo, 'review'), { recursive: true });
    fs.writeFileSync(path.join(fx.repo, FILE), Array.from({ length: 30 }, (_, i) => `const n${i + 1} = ${i + 1};\n`).join(''));
    await T.openTab('notes');
    await T.until('the doc is listed', `!!document.querySelector('#grp-taskdocs [data-id="design-notes"]')`, 15000);
    assert.match(await T.text('#grp-taskdocs [data-id="design-notes"]'), /Design notes.*builder · 11-28 03:30$/);
    assert.equal(await T.js(`return !!document.querySelector('#grp-tasknotes, #tasknote-add, #grp-pad')`), false, 'no task notes list and no notepad list');
    await T.shot('w24-docs-part');
  });

  step('w24 a doc opens as a tab, rendered, its Mermaid drawn', async () => {
    await T.click('#grp-taskdocs [data-id="design-notes"]');
    await T.until('the doc is open', `!!document.querySelector('.doc-tab[data-key="${TABKEY}"]') && !!document.querySelector('.view-taskdoc .fv-md h4')`, 15000);
    assert.equal(await T.text('.view-taskdoc .fv-md h4'), 'Design notes');
    await T.until('its diagram is drawn', `document.querySelector('.view-taskdoc figure.mermaid img.on')?.naturalWidth > 0`, 20000);
    assert.match(await T.text('.view-taskdoc .fv-md .doc-meta'), /builder · 11-28 03:30/);
    assert.deepEqual(await T.js(`const acts = [...document.querySelectorAll('.egroup.focus .page-actions :is([data-action^="taskdoc-"], [data-act^="taskdoc-"])')];
      return [[...document.querySelectorAll('.egroup.focus .tab-bar [data-action]')].map((b) => b.dataset.action), acts.map((t) => (t.dataset.action || t.dataset.act) + ':' + t.querySelector('.icon')?.textContent), document.querySelector('.view-taskdoc .title-line input').readOnly]`),
      [['split', 'tabs'], ['taskdoc-comments:rate_review', 'taskdoc-edit:edit'], true], 'a comments button and the pencil float at the doc\'s bottom right, no eye; the title reads until clicked');
    await T.js(`[...document.querySelectorAll('.view-taskdoc .title-line input')].find((i) => i.offsetParent).focus()`);
    assert.equal(await T.js(`return [...document.querySelectorAll('.view-taskdoc .title-line input')].find((i) => i.offsetParent).readOnly`), false, 'clicking the title turns it into a box to rename it');
    await T.js(`document.activeElement.blur()`);
    await T.shot('w24-doc-tab');
  });

  step('w24 Edit shows the source, Save writes it back and says who changed it', async () => {
    await T.click('.egroup.focus [data-act="taskdoc-edit"]');
    const ED = T.writer('.view-taskdoc');
    await T.until('the source is in the code editor, under the doc\'s title', `${ED}?.getValue().startsWith('# Design notes') && document.querySelector('.view-taskdoc .title-line input')?.value === 'Design notes'`, 10000);
    assert.deepEqual(await T.js(`const o = ${ED}.getRawOptions(); return [o.lineNumbers ?? 'on', ${ED}.getModel().getLanguageId(), !!document.querySelector('.view-taskdoc .title-line input')]`), ['on', 'markdown', true],
      'the same editor a .md file gets, under the title');
    await T.js(`const t = ${ED}; t.setValue(t.getValue().replace('twice', 'three times')); return 1`);
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('.egroup.focus .page-actions [data-act^="taskdoc-"]')].map((t) => t.dataset.act + ':' + (t.dataset.variant || ''))`),
      ['taskdoc-save:filled', 'taskdoc-more:standard'], 'the pencil turned into a filled Save and a ⋮');
    await T.click('.egroup.focus [data-act="taskdoc-more"]');
    await T.until('the ⋮ menu: Discard and Delete', `[...document.querySelectorAll('[role=menu] [role=menuitem]')].map((r) => r.dataset.value).join() === 'taskdoc-discard,taskdoc-delete'`);
    T.key('Escape');
    await T.click('.egroup.focus [data-act="taskdoc-save"]');
    await wait('saved', () => fs.readFileSync(path.join(DOCS, 'design-notes.md'), 'utf8').includes('three times') && index()[0].updated_by === 'user');
    await T.until('the page shows the change', `document.querySelector('.view-taskdoc .fv-md')?.textContent.includes('three times')`, 10000);
  });

  step('w24 + makes a doc, opened for writing', async () => {
    await T.click('#taskdoc-add');
    await T.until('the title box', `!!document.querySelector('#grp-taskdocs input')`);
    await T.js(`const i = document.querySelector('#grp-taskdocs input'); i.value = 'How to test'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`);
    await wait('the doc kept', () => fs.existsSync(path.join(DOCS, 'how-to-test.md')) && index().some((e) => e.slug === 'how-to-test' && e.by === 'user'));
    await T.until('it opens for writing', `${T.writer('.view-taskdoc')}?.getValue() === '# How to test\\n\\n'`, 10000);
  });

  step('w24 what an agent adds appears without a reload', async () => {
    fs.writeFileSync(path.join(DOCS, 'late.md'), '# Late\n');
    addDoc({ slug: 'late', title: 'Late doc', by: 'agent:tester', at: '2026-11-28T03:41:00Z', summary: '' });
    await T.until('the new doc shows', `!!document.querySelector('#grp-taskdocs [data-id="late"]')`, 10000);
  });

  let info = null;
  step('w24 the editor menu has no Add note; Add info leaves an information comment on the line; source control lists it under Comments and badges its file', async () => {
    await T.openTab('code');
    await T.js(`openFile(${JSON.stringify(FILE)}, 1, { preview: false })`);
    const ED = `[...CM.editors.keys()].find((e) => e.getModel() && /notes-target/.test(e.getModel().uri.path))`;
    await T.until('the file is open', `!!${ED}`, 15000);
    assert.deepEqual(await T.js(`const ed = ${ED}; return [!!ed.getAction('sloth.note-add'), !!ed.getAction('sloth.comment-info')]`), [false, true]);
    await T.js(`const ed = ${ED}; ed.setPosition({ lineNumber: 15, column: 1 }); ed.getAction('sloth.comment-info').run();`);
    await T.until('the box under line 15', `!!document.querySelector('.monaco-editor .rv-edit textarea')`);
    assert.equal(await T.js(`return document.querySelector('.monaco-editor .rv-edit textarea').placeholder`), 'Leave information: no action needed, never blocks');
    await T.js(`const t = document.querySelector('.monaco-editor .rv-edit textarea'); t.value = 'Check the bounds'; t.dispatchEvent(new Event('input')); [...document.querySelectorAll('.monaco-editor .rv-edit .rv-ok')].at(-1).click()`);
    await T.until('kept as an information comment', `CM.list.some((c) => c.body === 'Check the bounds' && c.file === ${JSON.stringify(FILE)} && c.line === 15 && c.kind === 'info' && !c.blocking)`, 10000);
    info = await T.js(`return CM.list.find((c) => c.body === 'Check the bounds').id`);
    await T.openTab('scm');
    await T.until('listed under Comments', `!!document.querySelector('#grp-comments [data-id="${info}"]')`, 10000);
    assert.match(await T.text(`#grp-comments [data-id="${info}"]`), /Check the bounds.*notes-target\.js:15$/);
    await T.until('its file in Changes has a count badge', `document.querySelector('.scm-file[data-path$="notes-target.js"] .scm-comments')?.textContent === '1'`, 15000);
    await T.shot('w24-scm-comments');
    await T.js(`G.forEach((g) => { if (g.codeKey === 'file:${FILE}') g.code.setPosition({ lineNumber: 1, column: 1 }); }); return 1`);
    await T.click(`#grp-comments [data-id="${info}"]`);
    await T.until('clicking it opens its line', `[...G.values()].some((g) => g.codeKey === 'file:${FILE}' && g.code?.getPosition().lineNumber === 15)`, 10000);
  });

  step('w24 a selection in the code editor shows the icon toolbar (Copy, Cut, Add comment, Add info, Ask in chat); Ask asks from a box at the selection and the question lands in the chat; your comment avatar shows your initial', async () => {
    await T.openTab('code');
    await T.js(`openFile(${JSON.stringify(FILE)}, 1, { preview: false })`);
    const ED = `[...CM.editors.keys()].find((e) => e.getModel() && /notes-target/.test(e.getModel().uri.path) && e.getDomNode().isConnected)`;
    await T.until('the file is open', `!!${ED}`, 15000);
    await T.js(`const ed = ${ED}; ed.focus(); ed.setSelection(new monaco.Range(2, 1, 3, 17)); codePill(ed); return 1`);
    await T.until('the toolbar', `!!document.querySelector('#reply-pill')`);
    const acts = await T.js(`return [...document.querySelectorAll('#reply-pill button')].map((b) => b.dataset.act)`);
    assert.deepEqual(acts.filter((a) => a !== 'cut'), ['copy', 'comment', 'info', 'ask'], 'Copy first, the place\'s own actions, Ask in chat last');
    await T.sleep(600);
    assert.equal(await T.js(`return !!document.querySelector('#reply-pill')`), true, 'the toolbar stays while the selection does, even with the file open in a second editor');
    await T.shot('w24-code-toolbar');
    await T.click('#reply-pill [data-act="ask"]');
    await T.until('the box at the selection, with the address', `document.querySelector('.ask-inline')?.textContent.includes('file:${FILE}#L2-L3') && document.activeElement === document.querySelector('.ask-inline textarea')`);
    await T.js(`const t = document.querySelector('.ask-inline textarea'); t.value = 'Why two constants here?'; t.dispatchEvent(new Event('input')); document.querySelector('.ask-inline .rv-ok').click(); return 1`);
    // the fake task can't start a real Q&A session; a sent one says so with Show in chat
    await T.until('the box closes, you stay in the file, and it says where it went', `!document.querySelector('.ask-inline') && activeTab()?.key === 'file:${FILE}' && /Sent: you can see it in the chat.*Show in chat|Not sent/.test(document.querySelector('#status')?.textContent || '')`, 15000);
    await T.js(`const ed = [...CM.editors.keys()].find((e) => e.getModel() && /notes-target/.test(e.getModel().uri.path) && !!e.getDomNode().offsetParent); ed.setPosition({ lineNumber: 4, column: 1 }); startComment(ed, 'review'); return 1`);
    await T.until('the new comment box', `!!document.querySelector('.monaco-editor .rv-edit')`);
    assert.equal(await T.js(`return document.querySelector('.monaco-editor .rv-edit').textContent.trim().startsWith(initialsOf(S.user?.name || 'You'))`), true, 'the avatar shows the profile picture\'s initial');
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('.monaco-editor .rv-edit .rv-btns button')].map((b) => b.textContent.trim())`), ['Cancel', 'Comment'], 'Cancel beside Comment');
    await T.until('the box and its buttons sit inside the editor\'s visible part', `(() => { const e = document.querySelector('.monaco-editor .rv-edit'), ed = e.closest('.monaco-editor').getBoundingClientRect();
      return [e, e.querySelector('.rv-cancel'), e.querySelector('.rv-ok')].every((x) => { const r = x.getBoundingClientRect(); return r.width > 0 && r.left >= ed.left && r.right <= ed.right && r.top >= ed.top && r.bottom <= ed.bottom; }); })()`);
    await T.shot('w24-comment-box');
    const [cx, cy] = await T.js(`const r = document.querySelector('.monaco-editor .rv-edit .rv-cancel').getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]`);
    for (const type of ['mouseDown', 'mouseUp']) T.wc.sendInputEvent({ type, x: cx, y: cy, button: 'left', clickCount: 1 });
    await T.until('Cancel closes the box, nothing kept', `!document.querySelector('.monaco-editor .rv-edit')`);
  });

  step('w24 a learning card: Keep sits at the card\'s right edge; the from line reads "from … · date"', async () => {
    const got = await T.js(`const host = h('div', { id: 'w24-learn' }); host.style.width = '720px'; document.body.append(host);
      host.append(...NOTE_PAINT.learnings([{ id: 1, body: 'The crew is read from the job.', from_address: 'lint:f-1', at: '2026-12-05T15:03:00Z', state: 'new' }]));
      const card = host.firstElementChild.getBoundingClientRect(), keep = [...host.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Keep')?.getBoundingClientRect();
      const out = [keep ? Math.round(card.right - keep.right) : null, host.querySelector('.pl-6\\\\.5')?.textContent]; host.remove(); return out`);
    assert.ok(got[0] !== null && got[0] <= 20, `Keep ${got[0]}px from the card's right edge`);
    assert.match(got[1], /^from lint:f-1 · \S/);
  });

  step('w24 comment: and doc: links in the chat open them', async () => {
    const text = ['**ai_sloth: where things are**', '**What happened:**', `- See comment:${info} and doc:design-notes.`, '**Nothing needed**'].join('\n');
    fs.appendFileSync(path.join(fx.g, 'inbox.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), from: 'coordinator', kind: 'info', text, report: null, by: 'test' })}\n`);
    await T.js(`document.querySelector('.egroup [data-tab-kind="chat"]')?.click()`);
    await T.until('the links show', `['doc:design-notes', 'comment:${info}'].every((r) => [...document.querySelectorAll('#chat button.ref')].some((e) => e.dataset.ref === r))`, 20000);
    await T.js(`[...document.querySelectorAll('#chat button.ref')].find((e) => e.dataset.ref === 'doc:design-notes').click()`);
    await T.until('the doc is in front', `document.querySelector('.egroup.focus .doc-tab.on')?.dataset.key === '${TABKEY}'`, 10000);
    await T.js(`document.querySelector('.egroup [data-tab-kind="chat"]')?.click()`);
    await T.js(`G.forEach((g) => { if (g.codeKey === 'file:${FILE}') g.code.setPosition({ lineNumber: 1, column: 1 }); }); return 1`);
    await T.js(`[...document.querySelectorAll('#chat button.ref')].find((e) => e.dataset.ref === 'comment:${info}').click()`);
    await T.until('the comment\'s file is open at its line', `[...G.values()].some((g) => g.codeKey === 'file:${FILE}' && g.code?.getPosition().lineNumber === 15)`, 15000);
  });

  step('w24 a side bar row looks selected only while its tab is the one on screen', async () => {
    const SEL = `[...document.querySelectorAll('#grp-taskdocs [aria-selected="true"], #grp-notekinds [aria-selected="true"]')].map((r) => r.dataset.id)`;
    await T.click('#grp-taskdocs [data-id="design-notes"]');
    await T.until('the doc row is selected', `JSON.stringify(${SEL}) === '["design-notes"]'`, 10000);
    await T.js(`go('chat'); return 1`);
    await T.until('on the chat no row is selected', `${SEL}.length === 0`);
    await T.click('#grp-notekinds [data-id="notes"]');
    await T.until('the Notes row is selected', `JSON.stringify(${SEL}) === '["notes"]'`, 10000);
    await T.js(`await closeTab('notes', Layout.groupOf(S.layout, 'notes').id); return 1`);
    await T.until('its tab closed, nothing is selected', `${SEL}.length === 0`);
  });
};
