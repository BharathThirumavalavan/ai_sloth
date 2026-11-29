// W31: a code review from both ends. A stand-in tester calls the engine's real tools through its own tool server
// (submit_review, reply_to_comment, delete_comment, read_comments); the user acts on the comments in the change (the
// diff) with the editor's menu and the card's buttons. Covers what W21 leaves: Close and Cancel on a review comment,
// Add comment, Add info and Cancel in the diff, and what the agent reads back. Run alone: E2E_ONLY=w31-review
module.exports = (step, T) => {
  const { assert, fs, path, fx, tool } = T;
  const FILE = path.join(fx.g, 'comments.jsonl');
  const rows = () => (fs.existsSync(FILE) ? fs.readFileSync(FILE, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  const now = (id) => rows().filter((r) => r.id === id).at(-1);
  const wait = async (what, f) => { for (let i = 0; i < 150; i++) { if (f()) return; await T.sleep(100); } assert.fail(`timed out: ${what}`); };
  const { commentCard: CARD, pressOnComment: press } = T;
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
  // the editor's right-click menu item, on a line of one side of the change, then words typed into the box under it
  const fromMenu = async (action, line, words, before = false) => {
    await T.js(`const ed = ${diffSide(before)}; ed.revealLine(${line}); ed.setPosition({ lineNumber: ${line}, column: 1 }); ed.getAction('${action}').run()`);
    await T.until('the box under the line', `!!document.querySelector('.monaco-diff-editor .rv-edit textarea')`);
    if (words != null) await T.js(`const t = document.querySelector('.monaco-diff-editor .rv-edit textarea'); t.value = ${JSON.stringify(words)}; [...document.querySelectorAll('.monaco-diff-editor .rv-edit .rv-ok')].at(-1).click()`);
  };

  step('w31 an agent\'s submit_review puts each finding on its line in the change, the info one with Delete only', async () => {
    const group = path.join(fx.g, 'group.json');
    fs.writeFileSync(group, JSON.stringify({ ...JSON.parse(fs.readFileSync(group, 'utf8')), front: 'ai_sloth' }));
    fs.rmSync(FILE, { force: true });
    review = json(tool('tester', 'submit_review', { summary: 'Two findings on the reminder.', comments: [
      { file: 'app/reminders.js', line: 2, body: 'Name the list of technicians.', severity: 'major' },
      { file: 'app/reminders.js', line: 3, body: 'The names are joined for the email only.', kind: 'info' }] }));
    [k1, k2] = review.comments;
    assert.deepEqual([review.review, review.not_placed], ['r1', []]);
    await openChange();
    await T.until('both findings show in the change', `${inDiff(k1)} && ${inDiff(k2)}`, 15000);
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('${CARD(k1)} button, ${CARD(k2)} button')].map(${T.buttonWords})`),
      ['Resolve', 'Close', 'Cancel', 'Assign', 'Reply', 'Delete'], 'a review finding has the five actions, an info one Delete');
    assert.match(await T.text(CARD(k1)), /Tester.*Name the list of technicians\./s, 'who wrote it and its words');
    await T.shot('w31-review-in-diff');
  });

  step('w31 an agent\'s reply_to_comment shows under the comment; delete_comment takes its info comment off the line', async () => {
    json(tool('tester', 'reply_to_comment', { id: k1, body: 'It holds every active technician.' }));
    await T.until('the reply on the card', `document.querySelector('${CARD(k1)}')?.textContent.includes('Tester: It holds every active technician.')`, 15000);
    const other = tool('builder', 'delete_comment', { id: k2 });
    assert.ok(other.error && /who wrote it/.test(other.text), `only its writer deletes it: ${other.text}`);
    json(tool('tester', 'delete_comment', { id: k2 }));
    await T.until('the info comment leaves the change', `!${inDiff(k2)}`, 15000);
    assert.equal(now(k2).status, 'deleted');
  });

  step('w31 Close on a review comment asks for an optional note, then closes it and keeps the note as a reply; the agent reads both', async () => {
    await press(k1, 'Close');
    await T.until('the Close box', `!!document.querySelector('${CARD(k1)} textarea[aria-label="How to fix (optional)"]')`);
    await T.js(`document.querySelector('${CARD(k1)} textarea[aria-label="How to fix (optional)"]').value = 'Kept as it is: the name is clear'`);
    await press(k1, 'Close');
    await wait('closed with the note', () => now(k1).status === 'closed' && now(k1).replies.at(-1)?.body === 'Kept as it is: the name is clear');
    await T.until('it leaves its line', `!${inDiff(k1)}`, 15000);
    const read = json(tool('tester', 'read_comments', { target: 'r1' }));
    const seen = read.find((c) => c.id === k1);
    assert.deepEqual([seen.status, seen.replies.map((r) => [r.by, r.body])], ['closed', [['agent:tester', 'It holds every active technician.'], ['user', 'Kept as it is: the name is clear']]]);
  });

  step('w31 Add comment in the change\'s menu keeps a review comment on the new side; Cancel on its card cancels it at once', async () => {
    await fromMenu('sloth.comment-add', 4, 'Is an empty crew possible here?');
    await wait('kept by the user on the new side', () => rows().some((r) => r.by === 'user' && r.line === 4 && r.side === 'new' && r.kind === 'review' && r.body === 'Is an empty crew possible here?'));
    const id = rows().find((r) => r.body === 'Is an empty crew possible here?').id;
    await T.until('it shows in the change', inDiff(id), 15000);
    await press(id, 'Cancel');
    await wait('cancelled', () => now(id).status === 'cancelled');
    await T.until('it leaves its line', `!${inDiff(id)}`, 15000);
  });

  step('w31 Add info on the old side of the change keeps an information comment there; Delete removes it', async () => {
    await fromMenu('sloth.comment-info', 2, 'This read the first technician only.', true);
    await wait('an info comment on the old side', () => rows().some((r) => r.by === 'user' && r.side === 'old' && r.kind === 'info' && r.body === 'This read the first technician only.'));
    const id = rows().find((r) => r.body === 'This read the first technician only.').id;
    await T.until('it shows on the old side', `[...document.querySelectorAll('.monaco-diff-editor .editor.original .cm-card')].some((c) => c.dataset.comment === '${id}')`, 15000);
    assert.equal(await T.js(`return [...document.querySelectorAll('.monaco-diff-editor .cm-card')].find((c) => c.dataset.comment === '${id}').querySelector('article .icon').textContent`), 'info', 'the user\'s own info comment has the plain info icon, not SonarQube\'s');
    await T.shot('w31-info-old-side');
    await press(id, 'Delete');
    await wait('deleted', () => now(id).status === 'deleted');
    await T.until('it leaves the change', `!${inDiff(id)}`, 15000);
  });

  step('w31 Cancel in the box under a line keeps nothing and closes the box', async () => {
    const before = rows().length;
    await fromMenu('sloth.comment-add', 5, null);
    await T.js(`document.querySelector('.monaco-diff-editor .rv-edit textarea').value = 'Never kept'; document.querySelector('.monaco-diff-editor .rv-edit [data-act="cancel"]').click()`);
    await T.until('the box is gone', `!document.querySelector('.monaco-diff-editor .rv-edit')`, 5000);
    await T.sleep(800);
    assert.equal(rows().length, before, 'nothing written');
    fs.rmSync(FILE, { force: true });
  });
};
