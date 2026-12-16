const { execFileSync } = require('node:child_process');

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
    const when = await T.js(`return MD.hm('2026-11-28T03:30:00Z')`);
    const row = await T.text('#grp-taskdocs [data-id="design-notes"]');
    assert.ok(row.endsWith(`Design notesbuilder · ${when}`), `who, and when in local time as the doc header says it: ${row}`);
    assert.equal(await T.js(`return !!document.querySelector('#grp-tasknotes, #tasknote-add, #grp-pad')`), false, 'no task notes list and no notepad list');
    await T.shot('w24-docs-part');
  });

  step('w24 docs fold by kind: Plans, Reports, Handoffs, then Docs; a long one shows three and "N more"; a handoff saved without the index is listed and read only', async () => {
    const plans = Array.from({ length: 5 }, (_, i) => [`plan-${i + 1}`, `Plan ${i + 1}`, 'plan', `docs/plan-${i + 1}.md`, '', 'agent:builder', `2026-11-2${i + 1}T03:30:00Z`]);
    const rows = [...plans, ['test-report', 'Test report', 'report', 'docs/test-report.md', '', 'agent:tester', '2026-11-28T04:00:00Z']];
    for (const [slug] of rows) fs.writeFileSync(path.join(DOCS, `${slug}.md`), `# ${slug}\n`);
    fx.taskDb(`INSERT INTO docs (slug, title, kind, path, summary, by, at) VALUES ${rows.map(() => '(?, ?, ?, ?, ?, ?, ?)').join(', ')}`, rows.flat());
    fs.mkdirSync(path.join(DOCS, 'handoffs'), { recursive: true });
    fs.writeFileSync(path.join(DOCS, 'handoffs', 'chat1.md'), '## Decisions\n\n- Kept the retry\n');
    fs.writeFileSync(path.join(DOCS, 'handoffs', 'chat1.log'), 'not a doc\n');
    const SECTIONS = `[...document.querySelectorAll('#side-scroll .group[data-group^="taskdocs"]')].map((g) => [g.querySelector('.fold-name').textContent, [...g.querySelectorAll('.fold-inner [data-id]')].map((r) => r.dataset.id), !!g.querySelector('.side-title > .add[aria-label^="New"]')])`;
    await T.until('three sections above Docs', `document.querySelectorAll('#side-scroll .group[data-group^="taskdocs:"]').length === 3`, 15000);
    assert.deepEqual(await T.js(`return ${SECTIONS}`), [['Plans', ['plan-5', 'plan-4', 'plan-3', 'more:plan'], true], ['Reports', ['test-report'], true],
      ['Handoffs', ['handoffs-chat1'], false], ['Docs', ['design-notes'], true]], 'newest first; Plans shows three and a row for the other two; Handoffs has no +; the log is not listed');
    assert.match(await T.text('#side-scroll .group[data-group="taskdocs:plan"] [data-id="more:plan"]'), /2 more$/);
    const edges = await T.js(`return [...document.querySelectorAll('#side-scroll .group:is([data-group^="taskdocs"], [data-group="secrets"], [data-group^="notes:"]):not(.tab-off) .fold')].map((f) => Math.round(f.getBoundingClientRect().left))`);
    assert.equal(new Set(edges).size, 1, `every fold starts at the same left edge as Secrets and Notes: ${edges}`);
    await T.shot('w24-docs-by-kind');
    await T.click('#side-scroll .group[data-group="taskdocs:plan"] [data-id="more:plan"]');
    await T.until('the other two plans unfold', `document.querySelectorAll('#side-scroll .group[data-group="taskdocs:plan"] [data-id^="plan-"]').length === 5`);
    await T.click('#side-scroll .group[data-group="taskdocs:handoff"] [data-id="handoffs-chat1"]');
    await T.until('the handoff opens', `document.querySelector('.view-taskdoc .fv-md')?.textContent.includes('Kept the retry')`, 10000);
    assert.deepEqual(await T.js(`return [[...document.querySelectorAll('.egroup.focus .page-actions [data-act^="taskdoc-"], .egroup.focus .page-actions [data-action^="taskdoc-"]')].map((b) => b.dataset.act || b.dataset.action), [...document.querySelectorAll('.view-taskdoc .title-line input')].find((i) => i.offsetParent).title]`),
      [['taskdoc-start-session'], 'chat1'], 'read only: no pencil, no comments button, the title cannot be renamed; only Start a session from it');
    await T.shot('w24-handoff-tab');
    await T.js(`await closeTab('taskdoc:handoffs-chat1', Layout.groupOf(S.layout, 'taskdoc:handoffs-chat1').id); return 1`);
    fx.taskDb(`DELETE FROM docs WHERE kind IN ('plan', 'report')`);
    for (const [slug] of rows) fs.rmSync(path.join(DOCS, `${slug}.md`));
    fs.rmSync(path.join(DOCS, 'handoffs'), { recursive: true });
    await T.until('the three sections go once empty', `!document.querySelector('#side-scroll .group[data-group^="taskdocs:"]')`, 15000);
  });

  step('w24 a doc opens as a tab, rendered, its Mermaid drawn', async () => {
    await T.click('#grp-taskdocs [data-id="design-notes"]');
    await T.until('the doc is open', `!!document.querySelector('.doc-tab[data-key="${TABKEY}"]') && !!document.querySelector('.view-taskdoc .fv-md h4')`, 15000);
    assert.equal(await T.text('.view-taskdoc .fv-md h4'), 'Design notes');
    await T.until('its diagram is drawn', `document.querySelector('.view-taskdoc figure.mermaid img.on')?.naturalWidth > 0`, 20000);
    assert.ok((await T.text('.view-taskdoc .fv-md .doc-meta')).includes(`builder · ${await T.js(`return MD.hm('2026-11-28T03:30:00Z')`)}`), 'the header in local time');
    assert.deepEqual(await T.js(`const acts = [...document.querySelectorAll('.egroup.focus .page-actions :is([data-action^="taskdoc-"], [data-act^="taskdoc-"])')];
      return [[...document.querySelectorAll('#doc-head [data-action]')].map((b) => b.dataset.action), acts.map((t) => (t.dataset.action || t.dataset.act) + ':' + t.querySelector('.icon')?.textContent), document.querySelector('.view-taskdoc .title-line input').readOnly]`),
      [['split', 'tabs'], ['taskdoc-start-session:move_up', 'taskdoc-edit:edit'], true], 'Start a session from it and the pencil float at the doc\'s bottom right (comments are always on), no eye; the title reads until clicked');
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
    await T.until('the New document dialog', `!!document.querySelector('#newdoc-path')`);
    await T.js(`const i = document.querySelector('#newdoc-path'); i.value = 'How to test'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`);
    await wait('the doc kept', () => fs.existsSync(path.join(DOCS, 'How to test.md')) && index().some((e) => e.slug === 'how-to-test' && e.by === 'user'));
    await T.until('it opens for writing', `${T.writer('.view-taskdoc')}?.getValue() === ''`, 10000);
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

  const WORDS = [['van', 'the technician\'s vehicle'], ['slot', 'an hour on the calendar a customer can book'], ['crew', 'the technicians sent to one job'],
    ['baseline', 'lint and build at the start of a task, so a failure seen later is known to be new and not something the task found already broken'],
    ['sla', 'the promised response time'], ['dispatch', 'sending a technician to a job, with the route, the parts list and the customer\'s notes'],
    ['work order', 'one job for one customer'], ['callback', 'a second visit for the same fault within thirty days'],
    ['interoperability checklist', `the list a partner fills in before their system may talk to ours: ${'each endpoint, its fields, the errors it returns, how it retries and who answers when it breaks; '.repeat(3)}signed by both sides`],
    ['eta', 'when the technician arrives'], ['geofence', 'the area around a job site; crossing it starts or stops the clock'],
    ['parts', 'what the van carries'], ['quote', 'the price offered before the work starts, valid for fourteen days'], ['zone', 'a group of postcodes one crew covers']];
  const listed = `[...document.querySelectorAll('[data-dictionary] [role="option"]')].map((r) => r.dataset.id)`;
  const headings = `[...document.querySelectorAll('[data-dictionary] [data-group-id]')].map((g) => g.dataset.groupId)`;
  const inView = (sel) => `(() => { const c = document.querySelector(${JSON.stringify(sel)}), box = c?.closest('[data-notes-scroll]').getBoundingClientRect(), r = c?.getBoundingClientRect();
    return !!r && r.width > 0 && r.top >= box.top && r.bottom <= box.bottom && r.left >= box.left && r.right <= box.right; })()`;
  const picked = (w) => `document.querySelector('[data-dictionary] [data-word] h1')?.textContent === ${JSON.stringify(w)}
    && JSON.stringify([...document.querySelectorAll('[data-dictionary] [role="option"][aria-selected="true"]')].map((r) => r.dataset.id)) === ${JSON.stringify(JSON.stringify([w]))}`;
  const nonePicked = `!document.querySelector('[data-dictionary] [data-word]') && !document.querySelector('[data-dictionary] [role="option"][aria-selected="true"]')`;
  const buttonsOf = (sel) => `[...document.querySelectorAll(${JSON.stringify(`${sel} button`)})].filter((b) => b.getClientRects().length).map((b) => b.getAttribute('aria-label') || (${T.buttonWords})(b).trim())`;
  const allOnScreen = (sel) => `[...document.querySelectorAll(${JSON.stringify(sel)})].filter((b) => b.getClientRects().length).every((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; })`;
  const typeFind = (text) => T.js(`const i = document.getElementById('word-find'); i.value = ${JSON.stringify(text)}; i.dispatchEvent(new Event('input', { bubbles: true })); return 1`);
  const sideCount = `document.querySelector('#grp-notes-words [data-id="dictionary"] [role="status"]')?.textContent`;
  const LETTERS_OF = (words) => [...new Set(words.map(([w]) => w[0].toUpperCase()))].sort();
  const listFits = `${allOnScreen('#word-new, #word-find, [data-dictionary] nav button, [data-dictionary] [data-word] button')} && (() => { const box = document.querySelector('[data-dictionary] [data-notes-scroll]').getBoundingClientRect();
    return [...document.querySelectorAll('[data-dictionary] [role="option"]')].every((t) => { const r = t.getBoundingClientRect(); return r.left >= box.left && r.right <= box.right; }); })()`;

  step('w24 the Dictionary is one side bar row with its count, beside Decisions; a click opens the Dictionary tab with nothing picked', async () => {
    for (const [w, m] of WORDS) fx.taskDb('INSERT INTO words (word, meaning, by, state, at) VALUES (?, ?, ?, ?, ?)', [w, m, 'agent:builder', 'kept', '2026-12-16T00:00:00Z']);
    await T.size(1280, 800);
    await T.openTab('notes');
    await T.js(`NOTES.key = ''; await refreshNotes(); return 1`);
    await T.until('one Dictionary row with the word count', `${sideCount} === '${WORDS.length}'`, 15000);
    assert.deepEqual(await T.js(`return [[...document.querySelectorAll('#grp-notes-words [data-id]')].map((r) => r.dataset.id), [...document.querySelectorAll('.group[data-group^="notes:"] .fold-name')].map((n) => n.textContent)]`),
      [['dictionary'], ['Decisions']], 'no row per word; Decisions keeps its section');
    await T.click('#grp-notes-words [data-id="dictionary"]');
    await T.until('the Dictionary tab, every word listed, nothing picked', `activeTab()?.key === 'dictionary' && ${listed}.length === ${WORDS.length} && ${nonePicked}`, 10000);
    assert.equal(await T.js(`return document.querySelector('[data-dictionary] [data-word-detail]').textContent`), 'Pick a word to read its meaning.');
    assert.equal(await T.js(`return document.querySelector('#grp-notes-words [aria-selected="true"]')?.dataset.id`), 'dictionary', 'the side bar row is selected while its tab shows');
  });

  step('w24 the list: letter headings, each word with its meaning on one line; the A to Z index beside it dims empty letters and jumps; it fits at 1280 and 1920', async () => {
    await T.size(1280, 800);
    assert.deepEqual(await T.js(`return ${listed}`), WORDS.map(([w]) => w).sort(), 'every word, A to Z');
    assert.deepEqual(await T.js(`return ${headings}`), LETTERS_OF(WORDS), 'a heading per letter');
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('[data-dictionary] [data-id="baseline"] span, [data-dictionary] [data-id="callback"] span')].map((s) => s.textContent)`),
      ['baseline', WORDS[3][1], 'callback', WORDS[7][1]], 'the word, its meaning under it');
    assert.ok(await T.js(`const m = document.querySelector('[data-dictionary] [data-id="interoperability checklist"]').lastElementChild; return m.scrollWidth > m.clientWidth && m.getClientRects().length === 1`), 'a long meaning stays on one line');
    const dimmed = await T.js(`return [...document.querySelectorAll('[data-dictionary] nav[aria-label="Jump to letter"] button')].filter((b) => b.disabled).map((b) => b.textContent).join('')`);
    assert.equal(dimmed, [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].filter((l) => !LETTERS_OF(WORDS).includes(l)).join(''), 'letters with no word are dimmed');
    assert.ok(await T.js(`return ${listFits}`), 'every control inside the window at 1280, no row wider than the list');
    await T.shot('dictionary-1280');
    await T.js(`document.querySelector('[data-dictionary] [data-jump="Z"]').click(); return 1`);
    await T.until('Z jumps to the last group', inView('[data-group-id="Z"]'), 5000);
    await T.size(1920, 1080);
    await T.until('the list still fits at 1920', listFits, 5000);
    await T.js(`document.querySelector('[data-dictionary] [data-notes-scroll]').scrollTop = 0; return 1`);
    await T.shot('dictionary-1920');
    await T.size(1280, 800);
  });

  step('w24 the search pill narrows the list by word or meaning as you type; empty letters go and dim on the index; nothing matching says so', async () => {
    assert.equal(await T.js(`return document.querySelectorAll('[data-dictionary] [aria-pressed]').length`), 0, 'no match toggles on the pill');
    await typeFind('technician');
    const hits = WORDS.filter(([w, m]) => /technician/i.test(w + m));
    await T.until('only the words with technician in the word or the meaning', `JSON.stringify(${listed}) === ${JSON.stringify(JSON.stringify(hits.map(([w]) => w).sort()))}`);
    assert.deepEqual(await T.js(`return ${headings}`), LETTERS_OF(hits), 'only the letters with a match');
    assert.equal(await T.js(`return [...document.querySelectorAll('[data-dictionary] nav button:not(:disabled)')].map((b) => b.textContent).join('')`), LETTERS_OF(hits).join(''));
    await T.shot('dictionary-search');
    await typeFind('zone');
    await T.until('a word matches as well as a meaning', `JSON.stringify(${listed}) === '["zone"]'`);
    await typeFind('no such thing');
    await T.until('nothing matches: no row and an empty state', `${listed}.length === 0 && document.querySelector('[data-words-none]')?.textContent === 'No word or meaning matches "no such thing".'`);
    await typeFind('');
    await T.until('every word back, the empty state gone', `${listed}.length === ${WORDS.length} && !document.querySelector('[data-words-none]')`);
  });

  step('w24 a click on a word picks it: the word large, its meaning, when it was added, Edit and Delete; no comments on words', async () => {
    await T.click('[data-dictionary] [data-id="geofence"]');
    await T.until('geofence picked', picked('geofence'), 5000);
    assert.deepEqual(await T.js(`return ${buttonsOf('[data-dictionary] [data-word]')}`), ['Edit', 'Delete']);
    assert.equal(await T.js(`return document.querySelector('[data-word] [data-meaning]').textContent`), WORDS[10][1]);
    assert.equal(await T.js(`return document.querySelector('[data-word] [data-dates]').textContent`), await T.js(`return 'Added ' + MD.hm('2026-12-16T00:00:00Z')`));
    assert.equal(await T.js(`return document.querySelectorAll('[data-dictionary] textarea, [data-dictionary] [data-line], [data-dictionary] aside').length`), 0, 'no comment box or comment');
    assert.ok(await T.js(`return ${listFits}`), 'every control on screen');
    await T.sleep(300);
    await T.shot('dictionary-picked');
    fx.taskDb(`DELETE FROM words WHERE word IN (${WORDS.map(() => '?').join(', ')})`, WORDS.map(([w]) => w));
  });

  step('w24 Edit turns the meaning into a field with Discard and Save: the unsaved dot; several words keep their own unsaved text; Esc discards one, Ctrl+S saves one and shows when it was edited', async () => {
    for (const [w, m] of [['stale', 'an old saved copy'], ['other', 'a second word']]) fx.taskDb('INSERT INTO words (word, meaning, by, state, at) VALUES (?, ?, ?, ?, ?)', [w, m, 'agent:builder', 'kept', '2026-12-16T00:00:00Z']);
    const nextPrompt = () => execFileSync('python3', [path.join(__dirname, '../../../skill/scripts/activity.py'), 'hook', fx.g, 'w24-words'],
      { input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', prompt: '<w24>' }), encoding: 'utf8' });
    assert.equal(nextPrompt(), '', 'a session\'s first prompt hears of no change: its start-up prompt had the list');
    await T.js(`NOTES.key = ''; await refreshNotes(); openNoteItem('words', 'stale'); return 1`);
    const box = `document.querySelector('[data-dictionary] [data-word] textarea')`, meaningOf = `document.querySelector('[data-word] [data-meaning]')?.textContent`;
    const typeIn = (text, save = false) => T.js(`const i = ${box}; i.value = ${JSON.stringify(text)}; i.dispatchEvent(new Event('input', { bubbles: true }));
      ${save ? "i.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true }));" : ''} return 1`);
    const press = (id) => T.js(`document.querySelector('#${id}').click(); return 1`);
    await T.until('stale picked', picked('stale'), 10000);
    await press('word-edit');
    await T.until('the meaning field, focused; Discard and Save in place of Edit and Delete', `document.activeElement === ${box} && ${box}.value === 'an old saved copy'
      && JSON.stringify(${buttonsOf('[data-dictionary] [data-word]')}) === '["Discard","Save"]'`);
    await typeIn('a copy that no longer matches');
    assert.equal(await T.js(`return isDirty('dictionary')`), true, 'a change marks the tab not saved');
    assert.ok(await T.js(`return ${allOnScreen('[data-word] button, [data-word] textarea')}`), 'Save, Discard and the field sit on screen');
    await T.sleep(300);
    await T.shot('dictionary-edit');
    await T.click('[data-dictionary] [data-id="other"]');
    await T.until('the other word, not in edit', `${picked('other')} && !${box}`);
    await press('word-edit');
    await T.until('other in edit', `document.activeElement === ${box}`);
    await typeIn('a second word, changed');
    await T.js(`openWord('stale'); return 1`);
    await T.until('stale keeps its unsaved text', `${picked('stale')} && ${box}?.value === 'a copy that no longer matches' && document.activeElement === ${box}`);
    T.key('Escape');
    await T.until('Esc discards that word only', `!${box} && ${meaningOf} === 'an old saved copy'`);
    assert.equal(await T.js(`return isDirty('dictionary')`), true, 'the other word is still not saved');
    await press('word-edit');
    await T.until('the field again', `document.activeElement === ${box}`);
    await typeIn('a copy that no longer matches', true);
    await T.until('saved and shown', `!${box} && ${meaningOf} === 'a copy that no longer matches'`, 10000);
    await T.until('the dates say it was edited', `/^Added .+ · edited .+$/.test(document.querySelector('[data-word] [data-dates]').textContent)`, 5000);
    assert.deepEqual(fx.taskDb("SELECT word, meaning FROM words WHERE word IN ('stale', 'other') ORDER BY word"), [{ word: 'other', meaning: 'a second word' }, { word: 'stale', meaning: 'a copy that no longer matches' }]);
    assert.equal(JSON.parse(nextPrompt()).hookSpecificOutput.additionalContext, 'Word: stale now means a copy that no longer matches.', 'the running session hears of it at its next prompt');
    assert.equal(nextPrompt(), '', 'once');
    await T.js(`openWord('other'); return 1`);
    await T.until('other still in edit with its text', `${picked('other')} && ${box}?.value === 'a second word, changed'`);
    await press('word-discard');
    await T.until('Discard ends the other edit', `!${box} && ${meaningOf} === 'a second word'`);
    assert.equal(await T.js(`return isDirty('dictionary')`), false);
    fx.taskDb("DELETE FROM words WHERE word = 'other'");
  });

  step('w24 Delete acts at once: the word is off the list and the count, the next word is picked, a running session hears of it once; Undo puts it back', async () => {
    fx.taskDb('INSERT INTO words (word, meaning, by, state, at) VALUES (?, ?, ?, ?, ?)', ['old term', 'a word nobody uses now', 'agent:builder', 'kept', '2026-12-16T00:00:00Z']);
    const nextPrompt = () => execFileSync('python3', [path.join(__dirname, '../../../skill/scripts/activity.py'), 'hook', fx.g, 'w24-delete'],
      { input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', prompt: '<w24>' }), encoding: 'utf8' });
    nextPrompt();
    await T.js(`NOTES.key = ''; await refreshNotes(); openNoteItem('words', 'old term'); return 1`);
    await T.until('old term picked, counted', `${picked('old term')} && ${sideCount} === '2'`, 10000);
    await T.js(`document.querySelector('#word-delete').click(); return 1`);
    await T.until('no question; the word gone from the list and the count, the next word picked', `!document.querySelector('dialog[open]') && ${picked('stale')} && JSON.stringify(${listed}) === '["stale"]' && ${sideCount} === '1'`, 10000);
    assert.deepEqual(fx.taskDb("SELECT word FROM words WHERE word = 'old term'"), []);
    assert.equal(JSON.parse(nextPrompt()).hookSpecificOutput.additionalContext, 'Word: old term is off the word list.');
    assert.equal(nextPrompt(), '', 'once');
    await T.js(`[...document.querySelectorAll('#status button')].find((b) => b.textContent.includes('Undo')).click(); return 1`);
    await T.until('Undo: the word back and picked', `${picked('old term')} && ${sideCount} === '2'`, 10000);
    assert.deepEqual(fx.taskDb("SELECT meaning FROM words WHERE word = 'old term'"), [{ meaning: 'a word nobody uses now' }]);
    fx.taskDb("DELETE FROM words WHERE word = 'old term'");
    nextPrompt();
  });

  step('w24 the + beside the search opens an empty word and meaning; Discard closes it; Add keeps it, picks it, counts it, and a running session hears of it once at its next prompt', async () => {
    const nextPrompt = () => execFileSync('python3', [path.join(__dirname, '../../../skill/scripts/activity.py'), 'hook', fx.g, 'w24-add'],
      { input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', prompt: '<w24>' }), encoding: 'utf8' });
    nextPrompt();
    try {
      await T.js(`document.querySelector('#word-new').click(); return 1`);
      await T.until('New word: the empty form, the Word box focused', `!!document.querySelector('#word-box') && document.activeElement?.id === 'word-name'`, 5000);
      await T.js(`document.querySelector('#word-discard').click(); return 1`);
      await T.until('Discard: the form gone', `!document.querySelector('#word-box') && !!document.querySelector('#word-new')`, 5000);
      await T.js(`document.querySelector('#word-new').click(); return 1`);
      await T.until('the form again', `!!document.querySelector('#word-box') && document.activeElement?.id === 'word-name'`, 5000);
      assert.deepEqual(await T.js(`return [document.querySelector('#word-save').disabled, ${allOnScreen('#word-box button, #word-box input, #word-box textarea')}]`), [true, true], 'Add is off until both are typed; every control on screen');
      await T.js(`for (const [id, v] of [['word-name', 'Van'], ['word-meaning', 'the technician\\'s vehicle']]) { const i = document.getElementById(id); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); } return 1`);
      await T.shot('w24-word-add');
      await T.click('#word-save');
      await T.until('the new word picked and listed, counted in the side bar', `${picked('van')} && ${sideCount} === '2'`, 10000);
      assert.deepEqual(fx.taskDb("SELECT meaning, by FROM words WHERE word = 'van'"), [{ meaning: 'the technician\'s vehicle', by: 'user' }]);
      assert.equal(JSON.parse(nextPrompt()).hookSpecificOutput.additionalContext, 'Word: van means the technician\'s vehicle.', 'the running session hears of the new word');
      assert.equal(nextPrompt(), '', 'once');
    } finally {
      fx.taskDb("DELETE FROM words WHERE word IN ('van', 'stale')");
    }
  });

  step('w24 comment: and doc: links in the chat open them', async () => {
    const text = ['**ai_sloth: where things are**', '**What happened:**', `- See comment:${info} and doc:design-notes.`, '**Nothing needed**'].join('\n');
    fs.appendFileSync(path.join(fx.g, 'inbox.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), from: T.SESSION, kind: 'info', text, report: null, by: 'test' })}\n`);
    await T.js(`document.querySelector('.egroup [data-tab-kind="chat"]')?.click()`);
    await T.until('the links show', `['doc:design-notes', 'comment:${info}'].every((r) => [...document.querySelectorAll('#chat button.ref')].some((e) => e.dataset.ref === r))`, 20000);
    await T.js(`[...document.querySelectorAll('#chat button.ref')].find((e) => e.dataset.ref === 'doc:design-notes').click()`);
    await T.until('the doc is in front', `document.querySelector('#doc-head .doc-tab.on')?.dataset.key === '${TABKEY}'`, 10000);
    await T.js(`document.querySelector('.egroup [data-tab-kind="chat"]')?.click()`);
    await T.js(`G.forEach((g) => { if (g.codeKey === 'file:${FILE}') g.code.setPosition({ lineNumber: 1, column: 1 }); }); return 1`);
    await T.js(`[...document.querySelectorAll('#chat button.ref')].find((e) => e.dataset.ref === 'comment:${info}').click()`);
    await T.until('the comment\'s file is open at its line', `[...G.values()].some((g) => g.codeKey === 'file:${FILE}' && g.code?.getPosition().lineNumber === 15)`, 15000);
  });

  step('w24 a side bar row looks selected only while its tab is the one on screen; the Dictionary row while the Dictionary is', async () => {
    fx.taskDb('INSERT INTO words (word, meaning, by, state, at) VALUES (?, ?, ?, ?, ?)', ['notes', 'a word for this check', 'agent:builder', 'kept', '2026-12-16T00:00:00Z']);
    await T.js(`NOTES.key = ''; await refreshNotes(); return 1`);
    await T.until('the Dictionary row', `!!document.querySelector('#grp-notes-words [data-id="dictionary"]')`, 10000);
    const SEL = `[...document.querySelectorAll('#grp-taskdocs [aria-selected="true"], #grp-notes-words [aria-selected="true"]')].map((r) => r.dataset.id)`;
    await T.click('#grp-taskdocs [data-id="design-notes"]');
    await T.until('the doc row is selected', `JSON.stringify(${SEL}) === '["design-notes"]'`, 10000);
    await T.js(`go('chat'); return 1`);
    await T.until('on the chat no row is selected', `${SEL}.length === 0`);
    await T.click('#grp-notes-words [data-id="dictionary"]');
    await T.until('the Dictionary row is selected', `JSON.stringify(${SEL}) === '["dictionary"]'`, 10000);
    await T.js(`await closeTab('dictionary', Layout.groupOf(S.layout, 'dictionary').id); return 1`);
    await T.until('its tab closed, nothing is selected', `${SEL}.length === 0`);
    fx.taskDb("DELETE FROM words WHERE word = 'notes'");
  });
};
