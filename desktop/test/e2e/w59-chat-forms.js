const FREE = ['**Yes.** The retry fix is built and its three cases pass', '- [x] The wait before a retry is 2 seconds', '- [ ] Push, once you approve its card',
  '+++ The three cases, with their times', '| Case | Result | Time |', '|---|---|---|', '| A reminder that gets a 429 | ✅ passed | 2 s |',
  '| A reminder that gets a 500 | ✅ passed | 1 s |', '| A reminder that times out | ✅ passed | 9 s |', '+++', 'The push waits for your yes on its card.'].join('\n');
const ASK = { question: 'Which reminders get the retry: emails only, or emails and texts?', why: 'Texts cost money per message, so a retry can double the bill.',
  changes: 'Emails only: texts never retry. Emails and texts: every reminder retries once.', if_no_answer: 'Emails only; nothing is pushed until you answer.',
  choices: ['Emails only', 'Emails and texts'], answer: 'one' };
const ASK2 = { question: 'What should the retry branch be called?', why: 'It is your repository.', changes: 'The fix goes on that branch.', if_no_answer: 'Nothing is pushed until you answer.', answer: 'text' };
const ASK3 = { question: 'Who reviews the retry?', why: 'Only you know who is free.', changes: 'That person gets the review.', if_no_answer: 'Nobody is asked until you answer.', answer: 'text' };
const SOURCED = ['The retry waits 2 seconds before it tries again', 'The wait is set in the reminder sender, and the plan agreed on it.', '**Sources**',
  '- review/sources.js:2', '- file:review/sources.js#L3', '- doc:design-notes', '- https://example.com/retry-guide', '- https://github.com/acme/booking/commit/4f2c9d1e',
  '- The plan, agreed at 10:05'].join('\n');
const RUN = ['**2 of 4 reminder checks fail: the retry and the Spanish greeting**', 'The run for the retry fix is done; the two failures go back to the build.',
  '| Check | Result | Cases | Time |', '|---|---|---|---|', '| Sending | ✅ passed | 12 | 2.4 s |', '| Retry on a 429 | ❌ failed | 3 | 14.0 s |',
  '| Spanish greeting | ❌ failed | 1 | 0.2 s |', '| Time zones | ⏳ waiting | 24 | 1 min 3 s |', 'All four passed on the main branch, so both failures are new and both are caused by this change.',
  '+++ The 12 cases the retry run covered', ...Array.from({ length: 12 }, (_, i) => `- Case ${i + 1} of the retry run covered one more reminder path`), '+++',
  '+++ The exact error from the 429 case', '```', 'AssertionError: expected 2 tries, got 1', '```', '+++',
  'Nothing is needed from you; the build takes both failures next.', '**Sources**', '- doc:retry-run'].join('\n');

module.exports = (step, T) => {
  const { assert, fs, path, fx, tool } = T;
  const ok = (r) => assert.ok(!r.error, r.text);
  const noteWith = (words) => `[...document.querySelectorAll('#items .item.note')].find((n) => n.textContent.includes(${JSON.stringify(words)}))`;
  const zoom = async (sel, name) => {
    const r = await T.js(`const r = ${sel}.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(Math.round)`);
    fs.writeFileSync(path.join(process.env.E2E_SHOTS || path.join(__dirname, '..', 'shots'), `${name}.png`),
      (await T.wc.capturePage({ x: Math.max(0, r[0] - 8), y: Math.max(0, r[1] - 8), width: r[2] + 16, height: r[3] + 16 })).toPNG());
  };

  step('W59 a free-form message: its first line is the title, a checklist shows ticked and empty boxes, a fold is closed with its title and opens on a click', async () => {
    const group = path.join(fx.g, 'group.json');
    fs.writeFileSync(group, JSON.stringify({ ...JSON.parse(fs.readFileSync(group, 'utf8')), front: 'ai_sloth' }));
    ok(tool(T.SESSION,'send_message', { text: FREE }));
    await T.openSession();
    await T.openTab('chat');
    const NOTE = noteWith('The wait before a retry is 2 seconds');
    await T.until('the message in the chat', `!!${NOTE}?.querySelector('details.fold-section')`, 15000);
    await T.js(`${NOTE}.scrollIntoView({ block: 'center' })`);
    await T.sleep(400);
    const seen = await T.js(`const n = ${NOTE}, f = n.querySelector('details.fold-section'), body = f.querySelector(':scope > div');
      return { title: n.querySelector('.head .title').textContent, marks: [...n.querySelectorAll('li .task-mark')].map((m) => [m.getAttribute('aria-label'), m.textContent]),
        bullets: [...n.querySelectorAll('li')].filter((li) => li.querySelector('.task-mark')).map((li) => getComputedStyle(li).listStyleType),
        open: f.open, summary: f.querySelector('summary').textContent, bodyShown: body.checkVisibility({ contentVisibilityAuto: true }), after: n.querySelector('.note-body').textContent.includes('The push waits') }`);
    assert.equal(seen.title, 'Yes. The retry fix is built and its three cases pass', 'the first line is the title, its bold marks gone');
    assert.deepEqual(seen.marks, [['Done', 'check_box'], ['Not done', 'check_box_outline_blank']], 'a ticked box and an empty one, Material Symbols, named for screen readers');
    assert.deepEqual(seen.bullets, ['none', 'none'], 'no bullet beside a box');
    assert.deepEqual([seen.open, seen.summary, seen.bodyShown, seen.after], [false, 'chevron_rightThe three cases, with their times', false, true], 'the fold is closed, its title shown, the text after it outside');
    await T.shot('w59-fold-closed');
    await zoom(NOTE, 'w59-fold-closed-zoom');
    const [summary] = await T.boxes([`#items .item.note details.fold-section > summary`]);
    T.wc.sendInputEvent({ type: 'mouseDown', x: Math.round((summary[0] + summary[2]) / 2), y: summary[5], button: 'left', clickCount: 1 });
    T.wc.sendInputEvent({ type: 'mouseUp', x: Math.round((summary[0] + summary[2]) / 2), y: summary[5], button: 'left', clickCount: 1 });
    await T.until('the fold opens on a click', `${NOTE}.querySelector('details.fold-section').open`);
    await T.sleep(300);
    const opened = await T.js(`const f = ${NOTE}.querySelector('details.fold-section');
      return [[...f.querySelectorAll('tbody tr')].map((r) => r.cells[0].textContent), getComputedStyle(f.querySelector('summary .icon')).rotate]`);
    assert.deepEqual(opened, [['A reminder that gets a 429', 'A reminder that gets a 500', 'A reminder that times out'], '90deg'], 'its table shows and the arrow turns');
    const inside = await T.js(`const n = ${NOTE}, d = n.querySelector('details.fold-section'), f = d.getBoundingClientRect(), b = n.querySelector('.note-body').getBoundingClientRect(),
        s = d.querySelector('summary').getBoundingClientRect(), t = d.querySelector('table').getBoundingClientRect(), p = [...n.querySelectorAll('.note-body > p')].at(-1).getBoundingClientRect();
      return [f.left >= b.left - 1 && f.right <= b.right + 1 && t.top >= s.bottom - 1 && t.bottom <= f.bottom + 1 && p.top >= f.bottom - 1, [f.left, f.right, f.bottom, b.left, b.right, s.bottom, t.top, t.bottom, p.top].map(Math.round)]`);
    assert.ok(inside[0], `the open fold grows: its table sits under its title, inside it, and the text after it moves down: ${inside[1]}`);
    await T.shot('w59-fold-open');
    await zoom(NOTE, 'w59-fold-open-zoom');
  });

  step('W59 Reply length (Auto, Short, Medium, Long) sits in the Model and effort menu, not the chat box; Auto by default and sending no line; Short sends "Reply length: short" to the session, not into the bubble; the pick survives a restart; back on Auto the line stops', async () => {
    const group = path.join(fx.g, 'group.json');
    fs.writeFileSync(group, JSON.stringify({ ...JSON.parse(fs.readFileSync(group, 'utf8')), front: 'ai_sloth' }));
    ok(tool(T.SESSION,'send_message', { text: FREE }));
    await T.openSession();
    await T.openTab('chat');
    const NOTE = noteWith('The wait before a retry is 2 seconds');
    await T.until('the reply in the chat', `!!${NOTE}`, 15000);
    assert.equal(await T.js(`return document.querySelectorAll('#items .note-sizes').length`), 0, 'no size buttons under replies');
    assert.equal(await T.js(`return document.querySelector('#reply-length')`), null, 'no length buttons in the chat box');
    const menuLine = async () => {
      await T.click('#chat-tune');
      const line = await T.js(`return [...document.querySelectorAll('[role=menu] [role=menuitem]')].map((m) => m.textContent).filter((t) => t.includes('Reply length')).at(-1) || ''`);
      await T.js(`document.querySelectorAll('[role=menu]').forEach((m) => m.remove()); return 1`);
      return line;
    };
    await T.js(`delete prefs.replyLength; savePrefs(); return 1`);
    assert.match(await menuLine(), /Reply length: Auto/, 'Auto by default, in the menu');
    const sent = path.join(fx.g, 'talk-sent.jsonl');
    const ask = async (words) => {
      await T.js(`msg.value = ${JSON.stringify(words)}; msg.dispatchEvent(new Event('input')); submit(); return 1`);
      for (let i = 0; i < 60 && !(fs.existsSync(sent) && fs.readFileSync(sent, 'utf8').includes(words)); i++) await T.sleep(100);
      return T.lastCall()[2];
    };
    assert.match(await ask('Is the retry on?'), /^\[from the user, message \d+\] Is the retry on\?$/, 'Auto sends no Reply length line');
    const size = T.win.getContentSize();
    for (const w of [1400, 1000]) {
      await T.size(w, 800);
      assert.ok(await T.js(`const box = document.querySelector('#box').getBoundingClientRect();
        return [...document.querySelectorAll('#box-tools button')].every((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.left >= box.left && r.right <= box.right && r.bottom <= innerHeight; })`), `every button of the chat box's bottom row is on screen at ${w} px`);
      await zoom(`document.querySelector('#composer')`, `w59-reply-length-${w}`);
    }
    await T.size(size[0], size[1]);
    await T.js(`setReplyLength('short'); return 1`);
    assert.match(await menuLine(), /Reply length: Short/);
    assert.match(await ask('How long is the wait?'), /^\[from the user, message \d+\] How long is the wait\?\nReply length: short$/, 'the session gets the length');
    assert.equal(fx.rows('talk-sent.jsonl').at(-1).text, 'How long is the wait?', 'the user\'s line keeps only what they typed');
    await T.until('the bubble shows only the question', `[...document.querySelectorAll('#items .you .bubble')].at(-1)?.textContent.includes('How long is the wait?') && ![...document.querySelectorAll('#items .you .bubble')].some((b) => b.textContent.includes('Reply length'))`);
    await T.js(`location.reload()`);
    await T.until('the window back', `!!document.querySelector('#chat-tune')`, 15000);
    assert.match(await menuLine(), /Reply length: Short/, 'Short survives a restart');
    await T.js(`setReplyLength('auto'); return 1`);
    assert.match(await ask('And the backoff?'), /^\[from the user, message \d+\] And the backoff\?$/, 'back on Auto the line stops');
  });

  step('W59 questions asked together make one card under the message: numbered, each said once with its answer box, why folded behind "Why?", one Send off until an answer, and the pin', async () => {
    ok(tool(T.SESSION,'send_message', { text: 'The retry works for emails; three questions for you, on the card below.', ask: [ASK, ASK2, ASK3] }));
    const NOTE = noteWith('three questions for you, on the card below');
    const CARD = `${NOTE}?.querySelector('.answer > [data-q]')`;
    await T.until('the questions with their card', `${CARD}?.querySelectorAll('.ask-question').length === 3`, 15000);
    await T.js(`${NOTE}.scrollIntoView({ block: 'start' })`);
    await T.sleep(400);
    const card = await T.js(`const f = ${CARD};
      return [[...f.querySelectorAll('.ask-question')].map((p) => p.textContent), f.querySelectorAll('.ask-text').length, [...f.querySelectorAll('.ask-why')].map((w) => w.hidden),
        !!f.querySelector('.ask-choice[aria-checked="true"]'), f.querySelector('.ask-send').disabled, f.querySelector('.ask-send').textContent,
        f.textContent.split(${JSON.stringify(ASK.question)}).length - 1, f.textContent.includes('three questions for you'),
        waitingItems().filter((w) => w.key.startsWith('Q')).map((w) => w.detail).at(-1)]`);
    assert.deepEqual(card, [[`1. ${ASK.question}`, `2. ${ASK2.question}`, `3. ${ASK3.question}`], 3, [true, true, true], false, true, 'checkWrite an answer', 1, false,
      `3 questions: ${ASK.question}`], 'three numbered questions, each once with its box; why closed; nothing picked; Send off saying what is missing; the message is not repeated; the pin names them');
    await T.js(`${CARD}.querySelector('.ask-row button').click()`);
    assert.deepEqual(await T.js(`const w = ${CARD}.querySelector('.ask-why'); return [w.hidden, [...w.querySelectorAll('p')].map((p) => p.textContent)]`),
      [false, [`Why I ask: ${ASK.why}`, `What each answer changes: ${ASK.changes}`, `With no answer: ${ASK.if_no_answer}`]], '"Why?" opens why, what each answer changes and what happens with no answer');
    const was = T.win.getContentSize();
    try {
      await T.size(was[0], 1400);
      await T.js(`${CARD}.scrollIntoView({ block: 'start' })`);
      await T.sleep(400);
      const inside = await T.js(`const f = ${CARD}.getBoundingClientRect(), c = document.querySelector('#chat').getBoundingClientRect(); return [f.right <= c.right + 1, f.top >= c.top - 1 && f.bottom <= c.bottom + 1, [f.top, f.bottom, c.top, c.bottom].map(Math.round)]`);
      assert.ok(inside[0] && inside[1], `the card sits whole in the chat column: ${inside[2]}`);
      await T.shot('w59-question-card');
      await zoom(CARD, 'w59-question-card-zoom');
    } finally { await T.size(...was); }
  });

  step('W59 the answers to a card go to the session as one message numbered to match, and the chat keeps the message and shows each question with its answer', async () => {
    const NOTE = noteWith('three questions for you, on the card below'), CARD = `${NOTE}.querySelector('.answer > [data-q]')`;
    assert.equal(await T.js(`return ${NOTE}.querySelector('.answer > button')`), null, 'the message has no link while it waits');
    const q = await T.js(`return S.st.items.find((x) => x.type === 'note' && x.title.startsWith('The retry works for emails; three')).q`);
    await T.js(`const f = ${CARD}; f.querySelector('.ask-choice').click(); const t = f.querySelectorAll('.ask-text')[1]; t.value = 'fix/retry'; t.dispatchEvent(new Event('input', { bubbles: true }))`);
    assert.equal(await T.js(`return ${CARD}.querySelector('.ask-send').textContent`), 'checkSend answers');
    await T.js(`${CARD}.querySelector('.ask-send').click()`);
    const LINE = `${NOTE}.querySelector('.answer [data-answers]')`;
    await T.until('the answers in the chat', `!!${LINE}?.textContent.includes('fix/retry')`, 10000);
    assert.deepEqual(await T.js(`return [...${LINE}.children].map((row) => [...row.children].map((x) => x.textContent))`),
      [[`1. ${ASK.question}`, 'checkEmails only'], [`2. ${ASK2.question}`, 'checkfix/retry'], [`3. ${ASK3.question}`, 'removeNot answered']], 'each question with its own answer, under the message that asked');
    assert.deepEqual(await T.js(`const box = (s) => ${NOTE}.querySelector(s).getBoundingClientRect(), chip = box('.head .meta'), title = box('.head .title'), card = box('.answer > [data-msg]');
      return [chip.bottom <= title.top + 1, Math.abs(chip.left - title.left) < 2, title.bottom <= card.top, !!${NOTE}.querySelector('.answer .ticks'), [...document.querySelectorAll('#items .item.you')].filter((x) => x.getClientRects().length && x.textContent.includes('fix/retry')).length]`),
    [true, true, true, true, 0], 'number and status on top, then the title, then the answers; no second copy as a bubble');
    assert.deepEqual(await T.js(`return [!!${NOTE}, !!${NOTE}.querySelector('.answer-form'), ${NOTE}.textContent.includes('Answered'), !!${NOTE}.querySelector('[data-asked]')]`), [true, false, true, false], 'the message that asked stays, marked Answered, its questions not said twice');
    assert.equal(fx.rows('talk-sent.jsonl').at(-1).text, `Q${q}:\n1. Emails only\n2. fix/retry\n3. no answer`, 'one message, numbered to match the card');
    await T.js(`${LINE}.scrollIntoView({ block: 'center' })`);
    await T.sleep(300);
    await T.shot('w59-questions-answered');
  });

  step('W59 a question answered in the message box: the message\'s link says the answer and goes to it', async () => {
    ok(tool(T.SESSION,'send_message', { text: 'The retry works for emails; one question for you, on the card below.', ask: [ASK] }));
    const NOTE = noteWith('one question for you, on the card below'), END = `${NOTE}?.querySelector('.answer > button')`;
    await T.until('the question with its card', `!!${NOTE}?.querySelector('.answer > [data-q] .ask-question')`, 15000);
    assert.equal(await T.js(`return ${NOTE}.querySelector('.answer > [data-q] .ask-question').textContent`), ASK.question, 'one question is not numbered');
    const q = await T.js(`return S.st.items.find((x) => x.type === 'note' && x.title.startsWith('The retry works for emails; one')).q`);
    fs.appendFileSync(path.join(fx.g, 'talk-sent.jsonl'), `${JSON.stringify({ at: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), text: `Q${q}: Emails only` })}\n`);
    await T.js(`await refreshState(true)`);
    await T.until('the form leaves once answered, with no "Answered" chip in its place', `!${NOTE}.querySelector('.answer > [data-q]') && !${END}`, 10000);
    await T.js(`${NOTE}.scrollIntoView({ block: 'center' })`);
    await T.sleep(300);
    await zoom(NOTE, 'w59-question-answered-zoom');
  });

  step('W59 a long test-run message shows whole: its table\'s statuses are chips with the word, its number columns sit right in equal-width digits, its named folds stay closed under their headings', async () => {
    ok(tool(T.SESSION,'send_message', { text: RUN }));
    const NOTE = noteWith('the two failures go back to the build');
    await T.until('the message with its folds and sources', `!!${NOTE}?.querySelector('details.fold-section') && !!${NOTE}.querySelector('[data-sources]')`, 20000);
    await T.js(`${NOTE}.scrollIntoView({ block: 'start' })`);
    await T.sleep(400);
    const seen = await T.js(`const n = ${NOTE}, rows = [...n.querySelectorAll('tbody tr')], cell = (r, i) => rows[r].cells[i], style = (el) => getComputedStyle(el);
      const chips = rows.map((r) => { const c = r.cells[1].querySelector('[data-role]'); return c && [c.dataset.role, c.lastChild.textContent, c.querySelector('.icon').textContent]; });
      const pad = (el) => parseFloat(style(el).paddingRight), rightEdge = (el) => el.getBoundingClientRect().right - pad(el);
      const ends = rows.map((r) => [...r.cells[2].firstChild.getClientRects()].at(-1).right);
      return { chips, emoji: /[✅❌⏳]/.test(n.querySelector('tbody').textContent), align: [0, 1, 2, 3].map((i) => style(cell(0, i)).textAlign), head: [...n.querySelectorAll('thead th')].map((th) => style(th).textAlign),
        digits: style(cell(0, 3)).fontVariantNumeric, flush: ends.every((x) => Math.abs(x - rightEdge(cell(0, 2))) < 1.5),
        hidden: n.querySelectorAll('.note-body [hidden]').length, show: [...n.querySelectorAll('button')].filter((b) => /^Show/.test(b.textContent)).length,
        folds: [...n.querySelectorAll('details.fold-section')].map((f) => [f.open, f.querySelector('summary').checkVisibility(), f.querySelector('summary').textContent.replace('chevron_right', '')]),
        closing: [...n.querySelectorAll('.note-body > p')].at(-1).textContent, sources: n.querySelector('[data-sources]').checkVisibility() }`);
    assert.deepEqual(seen.chips, [['success', 'passed', 'check_circle'], ['fail', 'failed', 'error'], ['fail', 'failed', 'error'], ['warn', 'waiting', 'warning']], 'each status is a coloured chip that shows its word');
    assert.equal(seen.emoji, false, 'the status icons become the chips\' own icons');
    assert.deepEqual([seen.align, seen.head, seen.digits, seen.flush], [['left', 'left', 'right', 'right'], ['left', 'left', 'right', 'right'], 'tabular-nums', true], 'the Cases and Time columns and their headers sit right, digits of equal width');
    assert.deepEqual([seen.hidden, seen.show, seen.folds, seen.closing, seen.sources],
      [0, 0, [[false, true, 'The 12 cases the retry run covered'], [false, true, 'The exact error from the 429 case']], 'Nothing is needed from you; the build takes both failures next.', true],
      'nothing is folded away by the app and there is no Show button: the named folds stay closed with their headings shown, the closing line and the Sources row show');
    await T.shot('w59-test-run');
    await zoom(NOTE, 'w59-test-run-zoom');
  });

  step('W59 a message with a Sources list: one row of link chips under a quiet label, an icon by kind, a plain line stays words, and a click on a file line opens it beside the chat', async () => {
    fs.mkdirSync(path.join(fx.repo, 'review'), { recursive: true });
    fs.writeFileSync(path.join(fx.repo, 'review/sources.js'), 'const wait = 2000;\nconst tries = 2;\nexport { wait, tries };\n');
    ok(tool(T.SESSION,'send_message', { text: SOURCED }));
    const NOTE = noteWith('the plan agreed on it'), ROW = `${NOTE}.querySelector('[data-sources]')`;
    await T.until('every source is a chip in the row', `${NOTE}?.querySelectorAll('[data-sources] button').length === 5 && !!${NOTE}.querySelector('[data-sources] button[data-line="2"]')`, 20000);
    await T.js(`${NOTE}.scrollIntoView({ block: 'center' })`);
    await T.sleep(300);
    const links = await T.js(`const row = ${ROW}, chat = document.querySelector('#chat').getBoundingClientRect(), label = getComputedStyle(row.firstChild);
      return [row.firstChild.textContent, [label.fontSize, label.color] + '', ${NOTE}.querySelectorAll('li, ul, h4').length, getComputedStyle(row).flexDirection,
        [...row.querySelectorAll('button')].map((b) => [b.dataset.path || b.dataset.ref || b.dataset.kind, b.dataset.line || null, b.querySelector('.icon').textContent]),
        row.textContent.includes('The plan, agreed at 10:05'),
        [...row.querySelectorAll('button')].every((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.left >= chat.left && r.right <= chat.right + 1 && r.bottom <= innerHeight; })]`);
    const quiet = await T.js(`const p = document.createElement('span'); p.className = 'text-label-small text-on-surface-variant'; ${ROW}.append(p); const s = getComputedStyle(p), out = [s.fontSize, s.color] + ''; p.remove(); return out`);
    assert.deepEqual(links, ['Sources', quiet, 0, 'row', [['review/sources.js', '2', 'description'], ['review/sources.js', '3', 'description'], ['doc:design-notes', null, 'article'],
      ['web', null, 'open_in_new'], ['web', null, 'commit']], true, true],
    'a quiet Sources label, no bullets or heading, one row: file lines, a document, a web page and a commit, each a chip with its icon on screen; the plain line stays words');
    await T.shot('w59-sources');
    await zoom(NOTE, 'w59-sources-zoom');
    const [cx, cy] = await T.js(`const r = ${ROW}.querySelector('button[data-line="2"]').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2].map(Math.round)`);
    T.wc.sendInputEvent({ type: 'mouseMove', x: cx, y: cy });
    await T.sleep(250);
    assert.equal(await T.js(`return getComputedStyle(${ROW}.querySelector('button[data-line="2"]')).textDecorationLine`), 'none', 'a hovered chip is never underlined');
    T.wc.sendInputEvent({ type: 'mouseMove', x: 5, y: 5 });
    await T.js(`${ROW}.querySelector('button[data-line="3"]').click()`);
    await T.until('the file opens beside the chat', `!!document.querySelector('.doc-tab[data-key="file:review/sources.js"]')`, 15000);
  });

  step('W59 a link on a message\'s first line is a chip that opens, not the raw [words](address)', async () => {
    await T.js(`document.querySelector('#doc-head [data-tab-kind="chat"]')?.click()`);
    ok(tool(T.SESSION,'send_message', { text: 'Here is the page: [What the two agents share](https://example.com/page).\nIt has one diagram.' }));
    const NOTE = noteWith('It has one diagram'), TITLE = `${NOTE}.querySelector('.head .title')`;
    await T.until('the first line is drawn', `!!${NOTE}?.querySelector('.head .title')`, 20000);
    const got = await T.js(`const t = ${TITLE}, b = t.querySelector('button[data-kind="web"]'); return [t.textContent.includes(']('), b?.dataset.link, b?.textContent.includes('What the two agents share')]`);
    assert.deepEqual(got, [false, 'https://example.com/page', true], 'the first line shows the link\'s words as a web chip with its address, and no markdown');
    await T.js(`${NOTE}.scrollIntoView({ block: 'center' })`);
    await T.sleep(300);
    await zoom(NOTE, 'w59-title-link-zoom');
  });

  step('W59 labelled lines have their own colour and icon, on a message\'s first line too: Understood a teal box, Gap an amber box, Yaana a badge, Done green, Not tested amber', async () => {
    await T.js(`document.querySelector('#doc-head [data-tab-kind="chat"]')?.click()`);
    ok(tool(T.SESSION,'send_message', { text: 'Gap: You think the customer list has the wrong name. It has the right one; only the email shows an old name.\nShould I look at the email instead?',
      blocks: [{ type: 'row', equal: true, items: [
        { type: 'card', items: [{ type: 'text', role: 'label', tone: 'bad', text: 'What you thought' }, { type: 'flow', boxes: ['Wrong name in the customer list', 'Wrong name in the email'] }] },
        { type: 'card', items: [{ type: 'text', role: 'label', tone: 'good', text: 'What happens' }, { type: 'flow', boxes: ['Right name in the customer list', { text: 'Old copy of the name', tone: 'bad' }, 'Wrong name in the email'] }] }] }] }));
    ok(tool(T.SESSION,'send_message', { text: ['Understood: You want to know why the reminder emails show the wrong name. I\'ll only look, and change nothing.',
      'Yaana: I\'ll draw the steps, because you ask for a diagram when I explain how parts work together.'].join('\n') }));
    ok(tool(T.SESSION,'send_message', { text: ['Done: the name is looked up when the email is sent, and the test email says Ravi', 'Done: the 38 waiting reminders are corrected',
      'Not tested: on a phone', 'Not done: the commit, it waits for your yes', 'Blocked: the staging check, because the server is down', 'Next: the same fix for text messages'].join('\n') }));
    const GAP = noteWith('You think the customer list'), START = noteWith('I\'ll only look'), END = noteWith('the 38 waiting reminders');
    await T.until('the messages are drawn', `!!${GAP} && !!${START} && !!${END}`, 20000);
    const got = await T.js(`const fill = (el) => getComputedStyle(el).backgroundColor, icon = (el) => { const s = getComputedStyle(el, '::before'); return [s.content, s.fontFamily.includes('Material Symbols')]; };
      const box = ${START}.querySelector('.head .title p.understood'), gap = ${GAP}.querySelector('.head .title p.gap'), badge = ${START}.querySelector('.state-label.yaana'), done = ${END}.querySelector('.head .title .state-label.done');
      return { boxes: new Set([box, gap, badge].map(fill)).size === 3 && ![box, gap, badge].map(fill).includes('rgba(0, 0, 0, 0)'), icons: [box.firstChild, gap.firstChild, badge, done].map(icon), amber: ${END}.querySelectorAll('.unchecked').length,
        labels: [...${END}.querySelectorAll('.state-label')].map((x) => x.textContent) }`);
    assert.deepEqual(got, { boxes: true, icons: [['"lightbulb"', true], ['"compare_arrows"', true], ['"psychology"', true], ['"check_circle"', true]], amber: 2, labels: ['Done', 'Done', 'Blocked', 'Next'] });
    await T.js(`${END}.scrollIntoView({ block: 'end' })`);
    await T.sleep(400);
    await T.shot('w59-labelled-lines');
    await zoom(START, 'w59-labelled-start-zoom');
    await zoom(END, 'w59-labelled-end-zoom');
    await T.js(`${GAP}.scrollIntoView({ block: 'center' })`);
    await T.sleep(400);
    await zoom(GAP, 'w59-gap-zoom');
  });

  step('W59 a chart sent with send_message is drawn under its message', async () => {
    const chart = { type: 'chart', question: 'Which lookup is slowest?', title: 'Custom fields take most of the time', summary: 'Custom fields take 1,840 ms.',
      tag: 'illustrative', mark: 'bar', data: { values: [{ part: 'Job', ms: 120 }, { part: 'Custom fields', ms: 1840 }, { part: 'Customer', ms: 310 }] },
      encoding: { x: { field: 'part', type: 'nominal', title: 'Lookup' }, y: { field: 'ms', type: 'quantitative', title: 'Milliseconds' } } };
    await T.js(`document.querySelector('#doc-head [data-tab-kind="chat"]')?.click()`);
    ok(tool(T.SESSION,'send_message', { text: 'Custom fields make the reminder slow', chart }));
    const NOTE = noteWith('Custom fields make the reminder slow');
    await T.until('the chart is drawn', `!!${NOTE}?.querySelector('.note-picture svg')`, 20000);
    await T.js(`${NOTE}.scrollIntoView({ block: 'center' })`);
    await zoom(NOTE, 'w59-chart-zoom');
  });
};
