module.exports = (step, T) => {
  const { assert, fs, path, fx, tool, commentCard: CARD } = T;
  const FILE = path.join(fx.g, 'comments.jsonl'), CODE = 'card/target.js', AUTHOR = 'chat2';
  const rows = () => fs.readFileSync(FILE, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const now = (id) => rows().filter((r) => r.id === id).at(-1);
  const say = (o) => fs.appendFileSync(FILE, `${JSON.stringify({ at: '2026-12-29T03:30:00Z', by: `agent:${AUTHOR}`, file: CODE, line: 5, end_line: null, side: 'new', commit: null, rule: null, replies: [], assignee: null, kind: 'review', severity: 'major', blocking: true, status: 'open', ...o })}\n`);
  const wait = async (what, f) => { for (let i = 0; i < 100; i++) { if (f()) return; await T.sleep(100); } assert.fail(`timed out: ${what}`); };
  const sends = () => fx.rows('talk-sent.jsonl').map(({ to, text }) => [to, text]);
  const press = (card, label) => T.js(`[...document.querySelectorAll('${card} button')].find((b) => (${T.buttonWords})(b) === ${JSON.stringify(label)}).click(); return 1`);
  const cutOff = (card) => T.js(`const el = document.querySelector('${card}'), box = (el.matches('[data-finding]') ? el : el.firstElementChild).getBoundingClientRect();
    return [...document.querySelectorAll('${card} button, ${card} input, ${card} textarea')].filter((b) => { const r = b.getBoundingClientRect(), top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !(r.width > 0 && r.left >= box.left && r.right <= box.right && r.bottom <= box.bottom && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && b.parentElement.contains(top)); }).map((b) => b.textContent || b.placeholder)`);
  const openCode = async (id) => {
    await T.js(`openFile('${CODE}', 1); return 1`);
    await T.until(`${id} on its line`, `!!document.querySelector('${CARD(id)}')?.getClientRects().length`, 15000);
    await T.sleep(300);
  };

  const keepsTyped = async (id, at) => {
    const card = at(id), kept = () => T.js(`const t = document.querySelector('${card} textarea'); return [t?.value, document.querySelector('${card} [data-goes-to]')?.value, document.activeElement === t, t?.selectionStart, t?.selectionEnd]`);
    await T.js(`if (!document.querySelector('${card} textarea')) document.querySelector('${card} [data-reply] input').focus(); return 1`);
    await T.click(`${card} [data-goes-to]`);
    await T.until('the sessions', `!!document.querySelector('[role=menu] [data-value="${T.SESSION}"]')`);
    await T.click(`[role=menu] [data-value="${T.SESSION}"]`);
    await T.until('picked', `document.querySelector('${card} [data-goes-to]').value === '${T.SESSION}'`);
    await T.js(`const t = document.querySelector('${card} textarea'); t.value = 'Half a reply'; t.dispatchEvent(new Event('input')); t.focus(); t.setSelectionRange(5, 5); return 1`);
    const typed = ['Half a reply', T.SESSION, true, 5, 5];
    assert.deepEqual(await kept(), typed);
    say({ id: `${id}-other`, file: now(id).file, line: 1, body: 'Another comment came in.' });
    await T.until('the other comment', `!!document.querySelector('${at(`${id}-other`)}')`, 10000);
    assert.deepEqual(await kept(), typed, 'another comment came in');
    say({ ...now(id), replies: [...now(id).replies, { by: `agent:${AUTHOR}`, at: '2026-12-29T03:40:00Z', body: 'One more thing.' }] });
    await T.until('the new reply on the card', `document.querySelector('${card}')?.textContent.includes('One more thing.')`, 10000);
    assert.deepEqual(await kept(), typed, 'this comment got a reply');
    say({ ...now(`${id}-other`), status: 'deleted' });
    await T.until('the other one gone', `!document.querySelector('${at(`${id}-other`)}')`, 10000);
    assert.deepEqual(await kept(), typed, 'the other comment left');
    await T.js(`document.querySelector('${card} .rv-cancel').click(); return 1`);
    await T.until('Cancel drops it', `!!document.querySelector('${card} [data-reply]') && !CM.replies.size`);
  };

  step('w127 a session\'s comment shows its lines, status, severity, a reply field, Fix and Resolve comment, all on screen', async () => {
    const group = path.join(fx.g, 'group.json');
    const j = JSON.parse(fs.readFileSync(group, 'utf8'));
    fs.writeFileSync(group, JSON.stringify({ ...j, front: 'ai_sloth', agents: { ...j.agents, [AUTHOR]: { role: 'helper', helper: true, model: 'opus', effort: 'medium', label: 'Review', step: 'review' } }, cwd: { ...j.cwd, [AUTHOR]: j.cwd.coordinator } }));
    T.states({ [T.SESSION]: 'idle', [AUTHOR]: 'idle' });
    await T.js('return readTeam().then(() => 1)');
    await T.until('the author is a running session', `liveChat('${AUTHOR}') === '${AUTHOR}'`, 15000);
    fs.mkdirSync(path.join(fx.repo, 'card'), { recursive: true });
    fs.writeFileSync(path.join(fx.repo, CODE), Array.from({ length: 40 }, (_, i) => `const line${i + 1} = ${i + 1};\n`).join(''));
    fs.writeFileSync(FILE, '');
    say({ id: 'w127a', end_line: 7, body: 'The list is **read before** it is filled, so the first email names nobody.', replies: [{ by: `agent:${AUTHOR}`, at: '2026-12-29T03:31:00Z', body: 'It happens on every first run.' }] });
    await T.openSession();
    await T.openTab('code');
    await openCode('w127a');
    const card = CARD('w127a');
    assert.match(await T.text(card), /Comment on lines 5 to 7.*open.*Major.*read before.*It happens on every first run\..*Fix.*Resolve comment/s);
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('${card} button')].filter((b) => !b.closest('[data-origin]')).map((b) => [b.getAttribute('aria-label') || b.textContent, b.dataset.variant])`),
      [['Fold to its mark', 'standard'], ['More actions', 'standard'], ['Fix', 'filled'], ['Resolve comment', 'outlined'], ['Fix goes to', undefined]], 'one filled button');
    assert.equal(await T.js(`return document.querySelector('${card} [data-reply] input').placeholder`), 'Write a reply…');
    assert.deepEqual(await cutOff(card), [], 'nothing cut off');
    await T.shot('w127-editor');
  });

  step('w127 a click in the reply field opens the box with Goes to on the author; Cancel closes it; Reply sends the words to the author', async () => {
    const card = CARD('w127a'), [box] = await T.boxes([`${card} [data-reply] input`]);
    T.mouseClick(box[0] + 40, box[5]);
    await T.until('the box, with the keyboard in it', `document.activeElement === document.querySelector('${card} textarea') && !document.querySelector('${card} [data-reply]')`);
    assert.equal(await T.js(`return document.querySelector('${card} [data-goes-to]').value`), AUTHOR);
    await T.sleep(300);
    assert.deepEqual(await cutOff(card), [], 'nothing cut off with the box open');
    await T.shot('w127-reply-open');
    await T.click(`${card} .rv-cancel`);
    await T.until('one line again', `!!document.querySelector('${card} [data-reply]') && !document.querySelector('${card} textarea')`);
    await T.js(`document.querySelector('${card} [data-reply] input').focus(); const t = document.querySelector('${card} textarea'); t.value = 'Only on the first run?'; t.dispatchEvent(new Event('input')); document.querySelector('${card} .cm-reply .rv-ok').click(); return 1`);
    await wait('the reply kept', () => now('w127a').replies.at(-1).body === 'Only on the first run?');
    await wait('the author told', () => sends().at(-1)[1] === 'Read my reply on comment w127a.');
    assert.equal(sends().at(-1)[0], AUTHOR);
    await T.until('the box closed after sending', `!!document.querySelector('${card} [data-reply]') && !CM.replies.size`);
  });

  step('w127 comments that change while you type a reply leave your words, the session you picked and the cursor alone', () => keepsTyped('w127a', CARD));

  const mayChangeCode = async (codes) => {
    const group = path.join(fx.g, 'group.json'), j = JSON.parse(fs.readFileSync(group, 'utf8'));
    for (const [name, code] of Object.entries(codes)) j.agents[name] = { ...j.agents[name], code };
    fs.writeFileSync(group, JSON.stringify(j));
    await T.js('return readTeam().then(() => 1)');
  };
  const fixer = (card) => T.js(`const el = document.querySelector('${card} [data-fixer]'); return [el.querySelector('[data-fix-to]').value, el.querySelector('[data-comment-acts] button').disabled, el.querySelector('[data-no-fix] span:last-child')?.textContent ?? null]`);

  step('w127 Fix starts on the author; while the author can\'t change code it is off and says why, and a session that can turns it on', async () => {
    const card = CARD('w127a'), before = sends().length;
    await mayChangeCode({ [AUTHOR]: false, [T.SESSION]: false });
    assert.deepEqual(await fixer(card), [AUTHOR, true, 'Review can\'t fix this: May change code is off for it. Start a Build session with + in Sessions.'], 'no session can');
    await mayChangeCode({ [T.SESSION]: true });
    assert.deepEqual(await fixer(card), [AUTHOR, true, 'Review can\'t fix this: May change code is off for it. Pick a session that can.'], 'another session can');
    assert.deepEqual(await cutOff(card), [], 'nothing cut off');
    await T.sleep(300);
    await T.shot('w127-cannot-fix');
    await press(card, 'Fix');
    await T.js(`return askToFix(CM.list.find((c) => c.id === 'w127a'), '${AUTHOR}').then(() => 1)`);
    assert.equal(sends().length, before, 'nothing is sent to a session that can\'t');
    await T.click(`${card} [data-fix-to]`);
    await T.until('the sessions', `!!document.querySelector('[role=menu] [data-value="${T.SESSION}"]')`);
    assert.match(await T.text(`[role=menu] [data-value="${AUTHOR}"]`), /Review \(can't change code\)/);
    await T.sleep(300);
    await T.shot('w127-fix-goes-to');
    await T.click(`[role=menu] [data-value="${T.SESSION}"]`);
    await T.until('on', `!document.querySelector('${card} [data-comment-acts] button').disabled`);
    assert.deepEqual(await fixer(card), [T.SESSION, false, null]);
    await press(card, 'Fix');
    await wait('sent to the one picked', () => sends().length === before + 1);
    assert.equal(sends().at(-1)[0], T.SESSION);
    await T.until('done', `!CM.fixing.size`, 10000);
    await T.js(`CM.fixTo.clear(); return 1`);
    await mayChangeCode({ [AUTHOR]: true });
    assert.deepEqual(await fixer(card), [AUTHOR, false, null], 'switched on, the author can fix it');
  });

  step('w127 Fix asks the author once, however often it is pressed, and leaves the status alone', async () => {
    const card = CARD('w127a'), before = sends().length;
    await T.until('the reply on the card', `document.querySelector('${card}')?.textContent.includes('Only on the first run?')`, 10000);
    await T.js(`const b = document.querySelector('${card} [data-comment-acts] button'); b.click(); b.click(); askToFix(CM.list.find((c) => c.id === 'w127a'), '${AUTHOR}'); return 1`);
    await T.statusIs('it says who was asked', 'Asked Review to fix comment w127a.');
    await T.until('sent', `!CM.fixing.size`, 10000);
    assert.deepEqual(sends().slice(before), [[AUTHOR, 'Fix comment w127a at card/target.js:5, then mark it resolved by AI.']], 'one message, to the session that wrote it, not the open chat');
    assert.equal(now('w127a').status, 'open');
  });

  step('w127 the menu closes the comment without fixing it, Undo brings it back; the user\'s own comment also has Delete there', async () => {
    const card = CARD('w127a'), menu = `[...document.querySelectorAll('[role=menu][aria-label="More actions"] [role=menuitem]')].map(${T.buttonWords})`;
    await T.click(`${card} [aria-label="More actions"]`);
    await T.until('the menu', `document.querySelector('[role=menu][aria-label="More actions"]')?.getClientRects().length > 0`);
    assert.deepEqual(await T.js(`return ${menu}`), ['Close without fixing']);
    await T.sleep(300);
    await T.shot('w127-menu');
    await T.js(`document.querySelector('[role=menu][aria-label="More actions"] [role=menuitem]').click(); return 1`);
    await wait('closed', () => now('w127a').status === 'closed');
    await T.until('off its line, with Undo', `!document.querySelector('${card}') && [...document.querySelectorAll('button')].some((b) => b.textContent === 'Undo')`, 10000);
    await T.js(`[...document.querySelectorAll('button')].filter((b) => b.textContent === 'Undo').at(-1).click(); return 1`);
    await T.until('back on its line', `!!document.querySelector('${card}')`, 10000);
    assert.equal(now('w127a').status, 'open');
    say({ id: 'w127b', by: 'user', line: 20, severity: 'minor', body: 'Is this still used?' });
    await T.until('the user\'s own comment', `!!CM.list.find((c) => c.id === 'w127b')`, 10000);
    await T.js(`[...CM.editors.keys()].find((e) => /card\\/target/.test(e.getModel()?.uri.path)).revealLineInCenter(20); return 1`);
    await T.until('drawn', `!!document.querySelector('${CARD('w127b')}')`, 10000);
    assert.equal(await T.js(`return !!document.querySelector('${CARD('w127b')} [aria-label="Delete comment"]')`), false, 'no second way to delete it');
    await T.fromMore(CARD('w127b'), 'Delete');
    await wait('deleted', () => now('w127b').status === 'deleted');
  });

  step('w127 Fix with no session to go to waits until you pick one', async () => {
    say({ id: 'w127c', by: 'lint', line: 9, severity: 'minor', body: 'Use const.' });
    await T.closeAllTabs();
    await openCode('w127c');
    const before = sends().length, card = CARD('w127c');
    await T.js(`S.chatWith = null; paintFixers(); return 1`);
    assert.deepEqual(await fixer(card), ['', true, null]);
    assert.match(await T.text(`${card} [data-fix-to]`), /Pick a session/);
    await T.click(`${card} [data-fix-to]`);
    await T.until('the sessions', `!!document.querySelector('[role=menu] [data-value="${T.SESSION}"]')`);
    await T.click(`[role=menu] [data-value="${T.SESSION}"]`);
    await T.until('on', `!document.querySelector('${card} [data-comment-acts] button').disabled`);
    await press(card, 'Fix');
    await wait('sent to the one picked', () => sends().length === before + 1);
    assert.equal(sends().at(-1)[0], T.SESSION);
  });

  step('w127 beside a doc the same card fits the narrow column, also in a light theme; Resolve comment there tells no session', async () => {
    const made = tool(T.SESSION, 'add_doc', { title: 'Card notes', text: '# Card notes\n\nThe first try waits a minute.\n' });
    assert.ok(!made.error, made.text);
    const { slug } = JSON.parse(made.text), card = `[data-doc-comments="${slug}"] .cm-card[data-comment="w127d"]`;
    say({ id: 'w127d', file: `doc:${slug}`, line: 3, severity: 'blocker', body: '> The first try waits a minute.\n\nA minute is too long: the page gives up after 30 seconds.' });
    await T.until('listed', `!!document.querySelector('#grp-taskdocs [data-id="${slug}"]') && CM.list.some((c) => c.id === 'w127d')`, 15000);
    await T.js(`openDoc('${slug}'); showPageComments('doc:x', true); return 1`);
    await T.until('the card beside the doc', `!!document.querySelector('${card}')`, 10000);
    await T.sleep(300);
    assert.deepEqual(await cutOff(card), [], 'nothing cut off');
    assert.equal(await T.js(`const a = document.querySelector('[data-doc-comments="${slug}"]'); return a.scrollWidth <= a.clientWidth`), true, 'no sideways scrolling');
    await T.shot('w127-doc');
    await T.js(`document.querySelector('${card} [data-reply] input').focus(); return 1`);
    await T.sleep(300);
    assert.deepEqual(await cutOff(card), [], 'nothing cut off with the reply box open');
    assert.equal(await T.js(`const a = document.querySelector('[data-doc-comments="${slug}"]'); return a.scrollWidth <= a.clientWidth`), true);
    await T.shot('w127-doc-reply');
    await T.js(`document.querySelector('${card} .rv-cancel').click(); Settings.applyTheme({ background: '#f8f9fa' }); return 1`);
    await T.sleep(400);
    await T.shot('w127-doc-light');
    await T.js(`Settings.applyTheme({}); return 1`);
    await keepsTyped('w127d', (id) => `[data-doc-comments="${slug}"] .cm-card[data-comment="${id}"]`);
    const before = sends().length;
    await press(card, 'Resolve comment');
    await wait('resolved', () => now('w127d').status === 'resolved');
    await T.until('gone from beside the doc', `!document.querySelector('${card}')`, 10000);
    assert.equal(sends().length, before, 'nothing sent');
  });

  step('w127 Review comments has the same buttons and words, and its own Resolve with comment in the menu; a resolved one has none', async () => {
    say({ id: 'w127e', line: 14, body: 'Fixed one.', status: 'resolved_by_ai' });
    await T.js(`openFindings(); return 1`);
    const row = (id) => `[data-finding="${id}"]`, own = (id) => T.js(`return [...document.querySelectorAll('${row(id)} button[data-variant]')].map((b) => b.getAttribute('aria-label') || b.textContent)`);
    await T.until('the rows', `!!document.querySelector('${row('w127e')}')`, 15000);
    assert.deepEqual(await own('w127a'), ['More actions', 'Fix', 'Resolve comment']);
    assert.deepEqual(await own('w127d'), [], 'a resolved comment needs nothing');
    assert.equal(await T.js(`return !!document.querySelector('${row('w127d')} [data-reply]')`), false);
    await T.js(`document.querySelector('${row('w127a')}').scrollIntoView({ block: 'nearest' }); return 1`);
    assert.deepEqual(await cutOff(row('w127a')), [], 'nothing cut off');
    await T.shot('w127-page');
    await T.click(`${row('w127a')} [aria-label="More actions"]`);
    await T.until('the menu', `!!document.querySelector('[role=menu][aria-label="More actions"]')`);
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('[role=menu][aria-label="More actions"] [role=menuitem]')].map(${T.buttonWords})`), ['Resolve with comment', 'Close without fixing']);
    T.js(`document.querySelector('[role=menu]').close(); return 1`);
    const before = sends().length;
    await press(row('w127e'), 'Resolve comment');
    await wait('the AI\'s fix accepted', () => now('w127e').status === 'resolved');
    assert.equal(sends().length, before, 'nothing sent');
    fs.writeFileSync(FILE, '');
    await T.closeAllTabs();
  });
};
