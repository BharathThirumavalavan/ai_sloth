// W32: what agents write for the user to read, rendered. A stand-in session calls the engine's real tools through its own
// tool server: add_doc with a table and two Mermaid diagrams, update_doc while the doc is open, add_note and
// mark_note_done, and the notepad's write and edit with a table and a diagram. Covers what W24 leaves: tables and
// several diagram types in a doc, an agent's update reaching an open doc, an agent closing a note, and the notepad
// drawing Markdown and Mermaid. Run alone: E2E_ONLY=w32-docs-notepad
module.exports = (step, T) => {
  const { assert, fs, path, fx, tool } = T;
  const json = (r) => { assert.ok(!r.error, r.text); return JSON.parse(r.text); };
  const ok = (r) => { assert.ok(!r.error, r.text); return r.text; };
  const DOC = '# Retry design\n\nHow the retry waits.\n\n| Case | Wait | Tries |\n|---|---|---|\n| 429 | 2 s | 3 |\n| 500 | 1 s | 2 |\n\n```mermaid\nsequenceDiagram\n  App->>Api: send\n  Api-->>App: 429\n```\n\n```mermaid\nflowchart LR\n  a[Ask] --> b[Retry]\n```\n';
  let slug, note, pad;
  const page = '.view-taskdoc .fv-md';

  step('w32 an agent\'s add_doc renders in its tab: the table in cells, the sequence diagram a picture, the flowchart a picture with Open as whiteboard', async () => {
    const group = path.join(fx.g, 'group.json');
    fs.writeFileSync(group, JSON.stringify({ ...JSON.parse(fs.readFileSync(group, 'utf8')), front: 'ai_sloth' }));
    ({ slug } = json(tool('coordinator', 'add_doc', { title: 'Retry design', text: DOC, summary: 'How the retry waits' })));
    await T.openTab('notes');
    await T.until('the doc is listed', `!!document.querySelector('#grp-taskdocs [data-id="${slug}"]')`, 15000);
    await T.click(`#grp-taskdocs [data-id="${slug}"]`);
    await T.until('the doc is open', `!!document.querySelector('${page} table')`, 15000);
    assert.deepEqual(await T.js(`const t = document.querySelector('${page} table'); return [[...t.querySelectorAll('th')].map((c) => c.textContent), [...t.querySelectorAll('tbody tr')].map((r) => [...r.cells].map((c) => c.textContent))]`),
      [['Case', 'Wait', 'Tries'], [['429', '2 s', '3'], ['500', '1 s', '2']]]);
    await T.until('both diagrams drawn', `[...document.querySelectorAll('${page} figure.mermaid')].filter((f) => f.querySelector('img')?.naturalWidth > 0).length === 2`, 30000);
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('${page} figure.mermaid')].map((f) => [...f.querySelectorAll('button')].some((b) => b.textContent.includes('Open as whiteboard')))`), [false, true], 'the sequence stays a picture, the flowchart can be a board');
    assert.equal(await T.js(`return document.querySelector('${page}').textContent.includes('sequenceDiagram')`), false, 'no diagram source left as text');
    await T.shot('w32-doc-rendered');
  });

  step('w32 an agent\'s add_note is listed in Notes; its mark_note_done shows it done, struck through', async () => {
    ok(tool('builder', 'add_note', { text: 'Ask about crews of one' }));
    await T.until('the note is listed', `[...document.querySelectorAll('#grp-tasknotes .note-row')].some((r) => r.textContent.includes('Ask about crews of one'))`, 15000);
    note = await T.js(`return [...document.querySelectorAll('#grp-tasknotes .note-row')].find((r) => r.textContent.includes('Ask about crews of one')).dataset.note`);
    assert.equal(await T.js(`return document.querySelector('#grp-tasknotes [data-note="${note}"]').dataset.status`), 'open');
    ok(tool('builder', 'mark_note_done', { id: note }));
    await T.until('it shows done', `document.querySelector('#grp-tasknotes [data-note="${note}"]')?.dataset.status === 'done'`, 15000);
    assert.deepEqual(await T.js(`const r = document.querySelector('#grp-tasknotes [data-note="${note}"]'); return [r.querySelector('button').classList.contains('line-through'), [...r.querySelectorAll('[aria-label]')].map((b) => b.getAttribute('aria-label'))]`),
      [true, ['Open it again', 'Delete the note']], 'struck through, and it can be opened again');
  });

  step('w32 a notepad entry an agent writes renders its table and draws its Mermaid; its edit shows the new text', async () => {
    const text = 'The retry was built.\n\n| Step | State |\n|---|---|\n| Build | done |\n| Test | next |\n\n```mermaid\nflowchart LR\n  b[Build] --> t[Test]\n```';
    pad = /as (n\d+)/.exec(ok(tool('builder', 'write', { title: 'Build report', text })))[1];
    await T.until('listed in the Notepad part', `!!document.querySelector('#grp-pad .pad-row[data-pad="${pad}"]')`, 15000);
    await T.click(`#grp-pad .pad-row[data-pad="${pad}"]`);
    await T.until('the entry is open', `document.querySelector('.pad-entry.open .pad-text')?.textContent.includes('The retry was built.')`, 15000);
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('.pad-entry.open .pad-text table tbody tr')].map((r) => [...r.cells].map((c) => c.textContent))`), [['Build', 'done'], ['Test', 'next']]);
    await T.until('its diagram drawn', `document.querySelector('.pad-entry.open figure.mermaid img')?.naturalWidth > 0`, 20000);
    await T.shot('w32-notepad-rendered');
    ok(tool('builder', 'edit', { id: pad, text: 'The retry was built and tested.' }));
    await T.until('the page shows the edit', `document.querySelector('.pad-entry.open .pad-text')?.textContent.includes('The retry was built and tested.')`, 15000);
    const read = ok(tool('tester', 'read', {}));
    assert.match(read, new RegExp(`## Build report +\\(${pad}, by builder, .*\\)\\nThe retry was built and tested\\.`), 'another session reads the same entry');
  });

  step('w32 an agent\'s update_doc reaches the doc that is open, and the page says who changed it', async () => {
    await T.openTab('notes');
    await T.click(`#grp-taskdocs [data-id="${slug}"]`);
    await T.until('the doc is in front, as first written', `document.querySelector('${page}')?.textContent.includes('How the retry waits.')`, 15000);
    json(tool('builder', 'update_doc', { slug, text: '# Retry design\n\nNow it waits three times.\n', summary: 'Three waits' }));
    await T.until('the open page shows the new text', `document.querySelector('${page}')?.textContent.includes('Now it waits three times.')`, 15000);
    assert.match(await T.text(`${page} .doc-meta`), /builder/, 'who changed it last');
  });
};
