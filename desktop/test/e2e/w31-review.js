module.exports = (step, T) => {
  const { assert, fs, path, fx, tool } = T;
  const FILE = path.join(fx.g, 'comments.jsonl');
  const rows = () => (fs.existsSync(FILE) ? fs.readFileSync(FILE, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  const now = (id) => rows().filter((r) => r.id === id).at(-1);
  // a fresh comments file restarts at k1, so the index lets go of the old k-handles too
  const forget = () => { fs.rmSync(FILE, { force: true }); fx.taskDb(`UPDATE entities SET handle = 'gone' || id || '-' || handle WHERE kind = 'comment' AND handle GLOB 'k[0-9]*'`); };
  const wait = async (what, f) => { for (let i = 0; i < 150; i++) { if (f()) return; await T.sleep(100); } assert.fail(`timed out: ${what}`); };
  const { commentCard: CARD, pressOnComment: press } = T;
  const FINDING = (id) => `[data-finding="${id}"]`;
  const pressFinding = async (id, label) => {
    await T.js(`openFindings()`);
    await T.until(`finding ${id} in Review comments`, `!!CM.host?.querySelector('${FINDING(id)}')`, 10000);
    await T.js(`[...CM.host.querySelectorAll('${FINDING(id)} button')].find((b) => b.textContent === ${JSON.stringify(label)}).click()`);
  };
  const json = (r) => { assert.ok(!r.error, r.text); return JSON.parse(r.text); };
  const inDiff = (id) => `[...document.querySelectorAll('.monaco-diff-editor .cm-card')].some((c) => c.dataset.comment === '${id}' && c.getClientRects().length)`;
  const diffSide = (before) => `D.diff.${before ? 'getOriginalEditor' : 'getModifiedEditor'}()`;
  let review, k1, k2;

  const openChange = async () => {
    await T.openTab('scm');
    await T.js(`dispatchEvent(new Event('focus'))`);
    await T.until('app/reminders.js is listed', `!!([...document.querySelectorAll('#grp-changes .scm-file')].find((f) => f.dataset.path === 'app/reminders.js'))`, 15000);
    await T.js(`[...document.querySelectorAll('#grp-changes .scm-file')].find((f) => f.dataset.path === 'app/reminders.js').click()`);
    await T.until('its change shows', `!!D.diff?.getModifiedEditor().getModel()?.getValue().includes('currentTechnicians')`, 15000);
  };
  const fromMenu = async (action, line, words, before = false) => {
    await T.js(`const ed = ${diffSide(before)}; ed.revealLine(${line}); ed.setPosition({ lineNumber: ${line}, column: 1 }); ed.getAction('${action}').run()`);
    await T.until('the box under the line', `!!document.querySelector('.monaco-diff-editor .rv-edit textarea')`);
    if (words != null) await T.js(`const t = document.querySelector('.monaco-diff-editor .rv-edit textarea'); t.value = ${JSON.stringify(words)}; t.dispatchEvent(new Event('input'));
      const d = document.querySelector('.monaco-diff-editor .rv-edit [data-goes-to]'); d.value = '${T.SESSION}'; d.dispatchEvent(new Event('change')); [...document.querySelectorAll('.monaco-diff-editor .rv-edit .rv-ok')].at(-1).click()`);
  };

  step('w31 an agent\'s submit_review puts each finding on its line in the change, the info one with Delete only', async () => {
    const group = path.join(fx.g, 'group.json');
    fs.writeFileSync(group, JSON.stringify({ ...JSON.parse(fs.readFileSync(group, 'utf8')), front: 'ai_sloth' }));
    await T.until('the window has read the sessions as the task file names them', `roleName('chat2') === 'Chat2'`, 15000);
    forget();
    review = json(tool('chat2', 'submit_review', { summary: 'Two findings on the reminder.', comments: [
      { file: 'app/reminders.js', line: 2, body: 'Name the list of technicians.', severity: 'major' },
      { file: 'app/reminders.js', line: 3, body: 'The names are joined for the email only.', kind: 'info' }] }));
    [k1, k2] = review.comments;
    assert.deepEqual([review.review, review.not_placed], ['r1', []]);
    await openChange();
    await T.until('both findings show in the change', `${inDiff(k1)} && ${inDiff(k2)}`, 15000);
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('${CARD(k1)} button:not([data-origin] *, [data-fold]), ${CARD(k2)} button:not([data-origin] *, [data-fold])')].map(${T.buttonWords})`),
      ['Delete'], 'a review finding in the diff has no buttons (they are in Review comments), an info one Delete');
    const said = await T.text(CARD(k1));
    assert.match(said, /Chat2 · .*open.*Name the list of technicians\./s, `who wrote it, when, its status and its words: ${said}`);
    await T.shot('w31-review-in-diff');
  });

  step('w31 an agent\'s reply_to_comment shows under the comment; delete_comment takes its info comment off the line', async () => {
    json(tool('chat2', 'reply_to_comment', { id: k1, body: 'It holds every active technician.' }));
    await T.until('the reply on the card', `document.querySelector('${CARD(k1)}')?.textContent.includes('Chat2: It holds every active technician.')`, 15000);
    const other = tool(T.SESSION, 'delete_comment', { id: k2 });
    assert.ok(other.error && /who wrote it/.test(other.text), `only its writer deletes it: ${other.text}`);
    json(tool('chat2', 'delete_comment', { id: k2 }));
    await T.until('the info comment leaves the change', `!${inDiff(k2)}`, 15000);
    assert.equal(now(k2).status, 'deleted');
  });

  step('w31 Review comments opens beside the diff; Close comment there closes the finding; the agent reads it', async () => {
    await pressFinding(k1, 'Close comment');
    await wait('closed', () => now(k1).status === 'closed');
    await T.until('it leaves its line, its chip says closed', `!${inDiff(k1)} && CM.host?.querySelector('${FINDING(k1)} [data-role]')?.textContent === 'closed'`, 15000);
    assert.equal(await T.js(`return !!document.querySelector('#diff-body .monaco-diff-editor') && document.querySelector('#diff-body').getClientRects().length > 0`), true, 'the diff stays on screen beside the list');
    await T.shot('w31-review-list');
    const read = json(tool('chat2', 'read_comments', { target: 'r1' }));
    assert.equal(read.find((c) => c.id === k1).status, 'closed');
  });

  step('w31 Add comment in the change\'s menu keeps a review comment on the new side; Close comment in Review comments closes it', async () => {
    await fromMenu('sloth.comment-add', 4, 'Is an empty crew possible here?');
    await wait('kept by the user on the new side', () => rows().some((r) => r.by === 'user' && r.line === 4 && r.side === 'new' && r.kind === 'review' && r.body === 'Is an empty crew possible here?'));
    const id = rows().find((r) => r.body === 'Is an empty crew possible here?').id;
    await T.until('it shows in the change', inDiff(id), 15000);
    await pressFinding(id, 'Close comment');
    await wait('closed', () => now(id).status === 'closed');
    await T.until('it leaves its line', `!${inDiff(id)}`, 15000);
  });

  step('w31 a "comment" chat item is one line with a link that opens the comment in place, never a message bubble', async () => {
    const got = await T.js(`const el = buildItem({ type: 'comment', at: '2026-12-05T11:40:00Z', to: '${T.SESSION}', comments: [{ id: 'kx', by: 'user', file: 'app/reminders.js', line: 8, body: 'Unused import.', status: 'resolved',
      replies: [{ by: 'agent:${T.SESSION}', body: 'Removed it.' }] }] }).el;
      document.body.append(el); const c = el.querySelector('.cm-chat');
      const out = [c.textContent.replace(c.querySelector('.icon').textContent, ''), [...c.querySelectorAll('button')].map((b) => b.textContent), !!el.querySelector('.bubble'), Math.round(c.getBoundingClientRect().height) <= 40];
      el.remove(); return out;`);
    assert.deepEqual(got, [`${await T.js(`return byName('agent:${T.SESSION}')`)} replied on reminders.js:8Open`, ['Open'], false, true]);
  });

  step('w31 Add comment on the old side of the change keeps a review comment there; Delete removes it', async () => {
    await fromMenu('sloth.comment-add', 2, 'This read the first technician only.', true);
    await wait('a comment on the old side', () => rows().some((r) => r.by === 'user' && r.side === 'old' && r.kind === 'review' && r.body === 'This read the first technician only.'));
    const id = rows().find((r) => r.body === 'This read the first technician only.').id;
    await T.until('it shows on the old side', `[...document.querySelectorAll('.monaco-diff-editor .editor.original .cm-card')].some((c) => c.dataset.comment === '${id}')`, 15000);
    await T.shot('w31-comment-old-side');
    await T.js(`act('${id}', 'delete'); return 1`);
    await wait('deleted', () => now(id).status === 'deleted');
    await T.until('it leaves the change', `!${inDiff(id)}`, 15000);
  });

  step('w31 Cancel in the box under a line keeps nothing and closes the box', async () => {
    const before = rows().length;
    await fromMenu('sloth.comment-add', 5, null);
    await T.js(`const t = document.querySelector('.monaco-diff-editor .rv-edit textarea'); t.value = 'Never kept'; t.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
    await T.until('the box is gone', `!document.querySelector('.monaco-diff-editor .rv-edit')`, 5000);
    await T.sleep(800);
    assert.equal(rows().length, before, 'nothing written');
    forget();
  });
};
