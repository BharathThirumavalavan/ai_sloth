// W24: the task's docs and notes (taskdocs.js): the Notes part lists them, a doc opens as a tab with its Mermaid drawn, Edit and Save
// write it back, + makes a doc or a note, a note on a line has a mark in the editor's margin and the menu's Add note makes one,
// Done and × close or delete a note, what an agent adds appears without a reload, and note: and doc: links in the chat open them.
// A stand-in for the agent writes the files the engine's tools write (docs/index.json, docs/<slug>.md, notes.jsonl).
module.exports = (step, T) => {
  const { assert, fs, path, fx } = T;
  const DOCS = path.join(fx.g, 'docs'), NOTES = path.join(fx.g, 'notes.jsonl');
  const rows = () => (fs.existsSync(NOTES) ? fs.readFileSync(NOTES, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  const now = (id) => rows().filter((r) => r.id === id).at(-1);
  const index = () => JSON.parse(fs.readFileSync(path.join(DOCS, 'index.json'), 'utf8'));
  const wait = async (what, f) => { for (let i = 0; i < 120; i++) { if (await f()) return; await T.sleep(100); } assert.fail(`timed out: ${what}`); };
  const FILE = 'review/notes-target.js';
  const DOC = '# Design notes\n\nThe retry waits twice.\n\n```mermaid\nflowchart LR\n  a[Ask] --> b[Retry]\n```\n';
  const TABKEY = 'taskdoc:design-notes';

  step('w24 docs and notes an agent wrote are listed in the Notes part with who and when', async () => {
    fs.mkdirSync(DOCS, { recursive: true });
    fs.writeFileSync(path.join(DOCS, 'design-notes.md'), DOC);
    fs.writeFileSync(path.join(DOCS, 'index.json'), JSON.stringify([{ slug: 'design-notes', title: 'Design notes', by: 'agent:builder', at: '2026-11-28T03:30:00Z', summary: 'How the retry works', updated_by: null, updated_at: null }]));
    fs.mkdirSync(path.join(fx.repo, 'review'), { recursive: true });
    fs.writeFileSync(path.join(fx.repo, FILE), Array.from({ length: 30 }, (_, i) => `const n${i + 1} = ${i + 1};\n`).join(''));
    fs.writeFileSync(NOTES, [{ id: 'n1', at: '2026-11-28T03:31:00Z', by: 'agent:builder', body: 'Remember the retry waits twice', status: 'open' },
      { id: 'n4', at: '2026-11-28T03:32:00Z', by: 'agent:tester', body: 'Look at this line', file: FILE, line: 6, status: 'open' }].map((r) => JSON.stringify(r)).join('\n') + '\n');
    await T.openTab('notes');
    await T.until('the doc and both notes are listed', `!!document.querySelector('#grp-taskdocs [data-id="design-notes"]') && document.querySelectorAll('#grp-tasknotes .note-row').length === 2`, 15000);
    assert.match(await T.text('#grp-taskdocs [data-id="design-notes"]'), /Design notes.*builder · 11-28 03:30$/);
    assert.deepEqual(await T.js(`const r = document.querySelector('#grp-tasknotes [data-note="n4"]'); return [r.querySelector('button').textContent, r.querySelector('.font-mono').textContent, [...r.querySelectorAll('[aria-label]')].map((b) => b.getAttribute('aria-label'))]`),
      ['Look at this line', 'notes-target.js:6', ['It is dealt with', 'Delete the note']], 'a note on a line names its file and line, then Done and Delete');
    await T.shot('w24-notes-part');
  });

  step('w24 a doc opens as a tab, rendered, its Mermaid drawn', async () => {
    await T.click('#grp-taskdocs [data-id="design-notes"]');
    await T.until('the doc is open', `!!document.querySelector('.doc-tab[data-key="${TABKEY}"]') && !!document.querySelector('.view-taskdoc .fv-md h4')`, 15000);
    assert.equal(await T.text('.view-taskdoc .fv-md h4'), 'Design notes');
    await T.until('its diagram is drawn', `document.querySelector('.view-taskdoc figure.mermaid img.on')?.naturalWidth > 0`, 20000);
    assert.match(await T.text('.view-taskdoc .fv-md .doc-meta'), /builder · 11-28 03:30/);
    assert.deepEqual(await T.js(`return [[...document.querySelectorAll('.egroup.focus .tab-bar [data-action]')].map((b) => b.dataset.action), [...document.querySelectorAll('.egroup.focus .page-actions [data-action^="taskdoc-"]')].map((t) => t.dataset.action + ':' + t.dataset.variant)]`),
      [['split', 'tabs', 'new-terminal'], ['taskdoc-comments:standard', 'taskdoc-edit:standard']], 'the comments switch and Edit float at the doc\'s bottom right, neither highlighted; the top bar holds Split and the tab list only');
    await T.shot('w24-doc-tab');
  });

  step('w24 Edit shows the source, Save writes it back and says who changed it', async () => {
    await T.click('.egroup.focus [data-action="taskdoc-edit"]');
    await T.until('the source is in a box', `document.querySelector('.view-taskdoc textarea')?.value.startsWith('# Design notes')`);
    await T.js(`const t = document.querySelector('.view-taskdoc textarea'); t.value = t.value.replace('twice', 'three times'); t.dispatchEvent(new Event('input', { bubbles: true }))`);
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('.egroup.focus .page-actions [data-action^="taskdoc-"]')].map((t) => t.dataset.action + ':' + t.dataset.variant)`),
      ['taskdoc-cancel:standard', 'taskdoc-save:filled'], 'Edit turned into Cancel and Save, Save the one filled button');
    await T.click('.egroup.focus [data-action="taskdoc-save"]');
    await wait('saved', () => fs.readFileSync(path.join(DOCS, 'design-notes.md'), 'utf8').includes('three times') && index()[0].updated_by === 'user');
    await T.until('the page shows the change', `document.querySelector('.view-taskdoc .fv-md')?.textContent.includes('three times')`, 10000);
  });

  step('w24 + makes a doc, opened for writing; + makes a note', async () => {
    await T.click('#taskdoc-add');
    await T.until('the title box', `!!document.querySelector('#grp-taskdocs input')`);
    await T.js(`const i = document.querySelector('#grp-taskdocs input'); i.value = 'How to test'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`);
    await wait('the doc kept', () => fs.existsSync(path.join(DOCS, 'how-to-test.md')) && index().some((e) => e.slug === 'how-to-test' && e.by === 'user'));
    await T.until('it opens for writing', `document.querySelector('.view-taskdoc textarea')?.value === '# How to test\\n\\n'`, 10000);
    await T.click('#tasknote-add');
    await T.until('the note box', `!!document.querySelector('#grp-tasknotes textarea')`);
    await T.js(`const t = document.querySelector('#grp-tasknotes textarea'); t.value = 'Ask the reviewer first'; t.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`);
    await wait('the note kept', () => rows().some((r) => r.body === 'Ask the reviewer first' && r.by === 'user' && r.status === 'open' && !r.file));
    await T.until('it is listed', `document.querySelectorAll('#grp-tasknotes .note-row').length === 3`, 10000);
  });

  step('w24 what an agent adds appears without a reload', async () => {
    fs.appendFileSync(NOTES, `${JSON.stringify({ id: 'n9', at: '2026-11-28T03:40:00Z', by: 'agent:coordinator', body: 'Added by the coordinator later', status: 'open' })}\n`);
    await T.until('the new note shows', `!!document.querySelector('#grp-tasknotes [data-note="n9"]')`, 10000);
    const idx = index();
    fs.writeFileSync(path.join(DOCS, 'late.md'), '# Late\n');
    fs.writeFileSync(path.join(DOCS, 'index.json'), JSON.stringify([...idx, { slug: 'late', title: 'Late doc', by: 'agent:tester', at: '2026-11-28T03:41:00Z', summary: '', updated_by: null, updated_at: null }]));
    await T.until('the new doc shows', `!!document.querySelector('#grp-taskdocs [data-id="late"]')`, 10000);
  });

  step('w24 a note on a line has a mark in the margin; Add note in the editor menu makes one; Done and × close and delete', async () => {
    await T.openTab('code');
    await T.js(`openFile(${JSON.stringify(FILE)}, 1, { preview: false })`);
    await T.until('the file shows its note mark', `document.querySelectorAll('.monaco-editor .cgmr.cm-mark.text-primary').length === 1`, 15000);
    await T.js(`const ed = [...CM.editors.keys()].find((e) => e.getModel() && /notes-target/.test(e.getModel().uri.path)); ed.setPosition({ lineNumber: 15, column: 1 }); ed.getAction('sloth.note-add').run();`);
    await T.until('the box under line 15', `!!document.querySelector('.monaco-editor .rv-edit textarea')`);
    await T.js(`const t = document.querySelector('.monaco-editor .rv-edit textarea'); t.value = 'Check the bounds'; [...document.querySelectorAll('.monaco-editor .rv-edit .rv-ok')].at(-1).click()`);
    await wait('the note on a line kept', () => rows().some((r) => r.body === 'Check the bounds' && r.file === FILE && r.line === 15 && r.by === 'user'));
    await T.until('two marks now', `document.querySelectorAll('.monaco-editor .cgmr.cm-mark.text-primary').length === 2`, 10000);
    await T.openTab('notes');
    await T.js(`document.querySelector('#grp-tasknotes [data-note="n1"] [aria-label="It is dealt with"]').click()`);
    await wait('n1 done', () => now('n1').status === 'done');
    await T.js(`document.querySelector('#grp-tasknotes [data-note="n9"] [aria-label="Delete the note"]').click()`);
    await wait('n9 deleted', () => now('n9').status === 'deleted');
    await T.until('n9 is gone and n1 shows done', `!document.querySelector('#grp-tasknotes [data-note="n9"]') && document.querySelector('#grp-tasknotes [data-note="n1"]').dataset.status === 'done'`, 10000);
    assert.equal(rows().filter((r) => r.id === 'n9').length, 2, 'the history keeps the line that deleted it');
  });

  step('w24 note: and doc: links in the chat open them', async () => {
    const text = ['**ai_sloth: where things are**', '**What happened:**', '- See note:n4 and doc:design-notes.', '**Nothing needed**'].join('\n');
    fs.appendFileSync(path.join(fx.g, 'inbox.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), from: 'coordinator', kind: 'info', text, report: null, by: 'test' })}\n`);
    await T.js(`document.querySelector('.egroup [data-tab-kind="chat"]')?.click()`);
    await T.until('the links show', `document.querySelectorAll('#chat button.ref').length >= 2`, 20000);
    await T.js(`[...document.querySelectorAll('#chat button.ref')].find((e) => e.dataset.ref === 'doc:design-notes').click()`);
    await T.until('the doc is in front', `document.querySelector('.egroup.focus .doc-tab.on')?.dataset.key === '${TABKEY}'`, 10000);
    await T.js(`document.querySelector('.egroup [data-tab-kind="chat"]')?.click()`);
    await T.js(`[...document.querySelectorAll('#chat button.ref')].find((e) => e.dataset.ref === 'note:n4').click()`);
    await T.until('the note\'s file is open at its line, beside the chat', `[...G.values()].find((g) => g.codeKey === 'file:${FILE}' && activeTab(g.id)?.key === 'file:${FILE}')?.code?.getPosition().lineNumber === 6 && activeTab(Layout.groupOf(S.layout, 'chat').id)?.key === 'chat'`, 15000);
  });
};
