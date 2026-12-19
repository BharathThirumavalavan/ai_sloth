const { execFileSync } = require('node:child_process');

module.exports = (step, T) => {
  const { assert, fx, path } = T;
  const SCRIPTS = path.join(__dirname, '../../../skill/scripts');
  const CHAT = `chat:${T.SESSION}`;
  step('w68 a finding the user resolved says "sent to chat · waiting" only until the chat has it, then "resolved"', async () => {
    const k = (await T.call('comment_add', { file: 'app/reminders.js', line: 2, body: 'Run fixes: name the list', kind: 'review', to: T.SESSION })).comment.id;
    assert.ok((await T.call('comment_do', { id: k, action: 'resolve' })).ok);
    const chip = `document.querySelector('[data-finding="${k}"] [data-role]')?.textContent`;
    await T.js(`openFindings(); await refreshComments(); return 1`);
    await T.until('queued for the chat', `${chip} === 'sent to chat · waiting'`, 10000);
    execFileSync('python3', ['-c', 'import sys, comments; comments.take_delivered(__import__("pathlib").Path(sys.argv[1]), sys.argv[2])', fx.g, T.SESSION], { cwd: SCRIPTS });
    await T.js(`CM.key = ''; await refreshComments(); return 1`);
    await T.until('the chat has it: resolved', `${chip} === 'resolved'`, 10000);
    await T.shot('w68-10b-finding-resolved');
  });

  step('w68 the Docs side bar and the Notes rows show local time, as the doc header does', async () => {
    const made = await T.call('taskdoc_add', { title: 'Local time', text: '# Local time\n' });
    await T.openTab('notes');
    await T.js(`TD.key = ''; await refreshTaskDocs(); return 1`);
    const row = `#side-scroll [data-id="${made.doc.slug}"]`;
    await T.until('the doc in the side bar', `!!document.querySelector('${row}')`, 10000);
    assert.equal(await T.js(`return document.querySelector('${row}').textContent.endsWith('You · ' + MD.hm(${JSON.stringify(made.doc.at)}))`), true, 'the row ends with the local time');
    const at = '2026-03-04T23:30:00Z';
    assert.equal(await T.js(`return noteRead('decisions', { what: 'W', reason: 'R', by: 'user', at: '${at}' })[0].textContent.endsWith('user · ' + MD.hm('${at}'))`), true, 'a decision too');
  });

  step('w68 the Context rail button and its side bar title use the same word', async () => {
    await T.openTab('notes');
    assert.deepEqual(await T.js(`return [document.querySelector('#activity [data-id="notes"]').getAttribute('aria-label').split(':')[0], document.querySelector('#side-name').textContent]`), ['Context', 'Context']);
  });

  step('w68 the origin line is one quiet grey line: its links are plain text in the line\'s type, no chip background or icon', async () => {
    const slug = execFileSync('python3', ['-c', 'import sys, task_docs; print(task_docs.add(sys.argv[1], "agent:" + sys.argv[2], "Quiet origin", "# Quiet origin\\n\\nText.\\n")[0]["slug"])', fx.g, T.SESSION],
      { cwd: SCRIPTS }).toString().trim();
    await T.js(`TD.key = ''; await refreshTaskDocs(); openDoc('${slug}'); return 1`);
    const LINE = `.egroup.focus .view-taskdoc .doc-meta [data-origin]`;
    await T.until('the origin line', `!!document.querySelector('${LINE} [data-link="${CHAT}"]')`, 15000);
    const look = await T.js(`const line = document.querySelector('${LINE}'), l = getComputedStyle(line);
      return [...line.querySelectorAll('[data-link]')].map((a) => { const c = getComputedStyle(a);
        return [a.textContent, c.backgroundColor, c.color === l.color, c.fontFamily === l.fontFamily, c.fontSize === l.fontSize, c.textDecorationLine, !!a.querySelector('.icon')]; })`);
    assert.deepEqual(look, [['Agent', 'rgba(0, 0, 0, 0)', true, true, true, 'none', false], ['chat Build', 'rgba(0, 0, 0, 0)', true, true, true, 'none', false]]);
    const { x, y } = await T.js(`const r = document.querySelector('${LINE} [data-link="${CHAT}"]').getBoundingClientRect(); return { x: Math.round(r.left + 4), y: Math.round(r.top + r.height / 2) }`);
    T.wc.sendInputEvent({ type: 'mouseMove', x, y });
    const still = `getComputedStyle(document.querySelector('${LINE} [data-link="${CHAT}"]'))`;
    await T.until('brighter on hover, never underlined', `${still}.color !== ${JSON.stringify(await T.js(`return getComputedStyle(document.querySelector('${LINE}')).color`))} && ${still}.textDecorationLine === 'none'`, 5000);
    await T.shot('w68-10e-origin-quiet');
  });
};
