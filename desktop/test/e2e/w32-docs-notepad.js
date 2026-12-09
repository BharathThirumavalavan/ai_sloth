module.exports = (step, T) => {
  const { assert, fs, path, fx, tool } = T;
  const json = (r) => { assert.ok(!r.error, r.text); return JSON.parse(r.text); };
  const ok = (r) => { assert.ok(!r.error, r.text); return r.text; };
  const DOC = '# Retry design\n\nHow the retry waits.\n\n| Case | Wait | Tries |\n|---|---|---|\n| 429 | 2 s | 3 |\n| 500 | 1 s | 2 |\n\n```mermaid\nsequenceDiagram\n  App->>Api: send\n  Api-->>App: 429\n```\n\n```mermaid\nflowchart LR\n  a[Ask] --> b[Retry]\n```\n';
  let slug, pad;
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

  step('w32 a doc an agent writes is listed in Docs, renders its table and draws its Mermaid; its edit shows the new text', async () => {
    const text = 'The retry was built.\n\n| Step | State |\n|---|---|\n| Build | done |\n| Test | next |\n\n```mermaid\nflowchart LR\n  b[Build] --> t[Test]\n```';
    ok(tool('builder', 'write', { title: 'Build report', text }));
    await T.until('listed in Docs', `TD.docs.some((d) => d.title === 'Build report')`, 15000);
    pad = await T.js(`return TD.docs.find((d) => d.title === 'Build report').slug`);
    await T.click(`#grp-taskdocs [data-id="${pad}"]`);
    await T.until('the doc is open', `document.querySelector('${page}')?.textContent.includes('The retry was built.')`, 15000);
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('${page} table tbody tr')].map((r) => [...r.cells].map((c) => c.textContent))`), [['Build', 'check_circledone'], ['Test', 'next']], 'a status cell is a chip: its icon, then the word');
    await T.until('its diagram drawn', `document.querySelector('${page} figure.mermaid img')?.naturalWidth > 0`, 20000);
    await T.shot('w32-doc-written');
    ok(tool('builder', 'edit', { id: pad, text: 'The retry was built and tested.' }));
    await T.until('the page shows the edit', `document.querySelector('${page}')?.textContent.includes('The retry was built and tested.')`, 15000);
    assert.match(ok(tool('tester', 'read', {})), /The retry was built and tested\./, 'another session reads the same doc');
  });

  step('w32 an agent\'s update_doc reaches the doc that is open, and the page says who changed it', async () => {
    await T.openTab('notes');
    await T.click(`#grp-taskdocs [data-id="${slug}"]`);
    await T.until('the doc is in front, as first written', `document.querySelector('${page}')?.textContent.includes('How the retry waits.')`, 15000);
    json(tool('builder', 'update_doc', { slug, text: '# Retry design\n\nNow it waits three times.\n', summary: 'Three waits' }));
    await T.until('the open page shows the new text', `document.querySelector('${page}')?.textContent.includes('Now it waits three times.')`, 15000);
    assert.match(await T.text(`${page} .doc-meta`), /builder/, 'who changed it last');
  });

  step('w32 a long doc title is cut with "…" and shown whole in its tooltip; in Docs its name keeps more room than who wrote it; a long path in a table cell wraps in its column', async () => {
    const title = 'Retry design for the reminder email service when the mail provider rate limits our requests';
    const long = '/home/someone/Development/personal/worktree/projects/a/very/deep/folder/alpha-int/src/components/ReminderEmailTechnicianResolver.tsx';
    const made = json(tool('coordinator', 'add_doc', { title, text: `# Files\n\n| Case | File | Result |\n|---|---|---|\n| 429 | ${long} | passed |\n`, summary: 'Where each case lives' }));
    const was = T.win.getContentSize();
    try {
      await T.size(900, 700);
      await T.openTab('notes');
      await T.until('the doc is listed', `!!document.querySelector('#grp-taskdocs [data-id="${made.slug}"]')`, 15000);
      await T.click(`#grp-taskdocs [data-id="${made.slug}"]`);
      await T.until('the doc is open', `!!document.querySelector('${page} table')`, 15000);
      assert.deepEqual(await T.js(`const i = document.querySelector('.view-taskdoc .title-line input'), row = document.querySelector('#grp-taskdocs [data-id="${made.slug}"]'), name = row.querySelector('.truncate'), who = row.lastElementChild, cell = document.querySelector('${page} table').rows[1].cells[1];
        return [i.scrollWidth > i.clientWidth, getComputedStyle(i).textOverflow, i.title.startsWith(${JSON.stringify(title)}), name.clientWidth > who.clientWidth, cell.getBoundingClientRect().width <= 320]`),
      [true, 'ellipsis', true, true, true]);
      await T.shot('w32-doc-long-title');
    } finally { await T.size(...was); }
  });
};
