module.exports = (step, T) => {
  const { assert, fs, path, fx, tool } = T;
  const note = (title, line) => `**${title}**\n**What happened:**\n- ${line}\n**Nothing needed**`;
  const sent = () => fx.rows('talk-sent.jsonl').length;
  const ok = (r) => assert.ok(!r.error, r.text);
  const chip = (ref) => `[...document.querySelectorAll('#items button[data-kind]')].find((b) => b.dataset.link === ${JSON.stringify(ref)})`;

  step('w27 msg:u1 in a note is a link chip that scrolls to that message and lights it; an id not in the chat stays text', async () => {
    const group = path.join(fx.g, 'group.json');
    fs.writeFileSync(group, JSON.stringify({ ...JSON.parse(fs.readFileSync(group, 'utf8')), front: 'ai_sloth' }));
    fs.mkdirSync(path.join(fx.g, 'notes'), { recursive: true });
    ok(tool(T.SESSION,'send_message', { text: note('Retry: what you asked first', 'You said yes in msg:u1; msg:u99 is no message.'), reply_to: 'u2' }));
    await T.js(`go('chat')`);
    await T.until('the msg:u1 chip', `!!${chip('msg:u1')}`, 15000);
    assert.equal(await T.js(`return !!${chip('msg:u99')}`), false, 'msg:u99 is not a chip');
    assert.ok(await T.js(`return [...document.querySelectorAll('#items .note-body')].some((b) => b.textContent.includes('msg:u99 is no message'))`), 'msg:u99 stays as text');
    assert.ok(await T.js(`return ['u1', 'u2', 'n1'].every((id) => !!document.querySelector('#items [data-msg="' + id + '"]'))`), 'messages carry their ids');
    await T.js(`${chip('msg:u1')}.click()`);
    await T.until('the message u1 is lit', `document.querySelector('#items [data-msg="u1"]').classList.contains('lit')`, 3000);
    await T.shot('w27-msg-link');
  });

  step('w27 a progress update that answers a message is a dim status line in the chat, with a msg: link', async () => {
    fs.appendFileSync(path.join(fx.g, 'talk-sent.jsonl'), `${JSON.stringify({ at: fx.at(0), text: '> file:app.js#L2\n>   const x = 1;\nhow does the chief of staff call custom agents?', to: T.SESSION })}\n`);
    const id = `u${sent()}`;
    ok(tool(T.SESSION, 'progress_update', { agent: `${T.SESSION}/retry-tests`, working_on: 'Writing the 429 test', progress: 40, from_message: id }));
    await T.until('the status line', `[...document.querySelectorAll('#items .item.status')].some((s) => s.textContent.includes('Writing the 429 test'))`, 15000);
    assert.deepEqual(await T.js(`const s = [...document.querySelectorAll('#items .item.status')].at(-1), b = s.querySelector('button[data-kind="msg"]'); return [s.querySelector('[data-from="status"]') !== null, !s.querySelector('.bubble'), b?.dataset.link, b?.textContent.slice(4), b?.dataset.tip]`),
      [true, true, `msg:${id}`, 'your message: how does the chief of staff call custom…', 'Goes to your message in this chat'], 'a status line, not a bubble, linking to the message by its words without the quote, never its id');
    fs.appendFileSync(path.join(fx.g, 'inbox.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), from: T.SESSION, kind: 'info', by: 'test', report: null, text: note('The 429 test', `As you asked in msg:${id}, it retries once.`) })}\n`);
    const inNote = `[...document.querySelectorAll('#items .note-body button[data-link="msg:${id}"]')].at(-1)`;
    await T.until('the chip in the note', `!!${inNote}`, 15000);
    assert.deepEqual(await T.js(`const b = ${inNote}; return [b.textContent.slice(4), b.dataset.tip]`),
      ['your message: how does the chief of staff call custom…', 'Goes to your message in this chat'], 'the chip in a note reads the same');
    await T.js(`${inNote}.scrollIntoView({ block: 'center' })`);
    // near its end the chat settles at the end
    await T.sleep(400);
    const [x, y] = await T.js(`const b = ${inNote}, r = b.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2].map(Math.round)`);
    T.wc.sendInputEvent({ type: 'mouseMove', x, y });
    await T.until('the tooltip', `document.querySelector('[role="tooltip"]')?.textContent === 'Goes to your message in this chat'`);
    await T.shot('w27-msg-chip-named');
    T.wc.sendInputEvent({ type: 'mouseMove', x: 5, y: 5 });
  });

  step('w27 a line of the user\'s with no reply shows "no reply yet" after 30 s; a progress update tied to it clears it', async () => {
    fs.appendFileSync(path.join(fx.g, 'talk-sent.jsonl'), `${JSON.stringify({ at: fx.at(0), text: 'is the 429 test in?', to: T.SESSION })}\n`);
    const id = `u${sent()}`, mark = `document.querySelector('#items [data-msg="${id}"] .no-reply')`;
    await T.until('the mark after 30 s', `/^no reply yet · (\\d+ s|\\d+ min|\\d+ h \\d+ min)$/.test(${mark}?.textContent) && !${mark}.hidden`, 45000);
    await T.js(`${mark}.scrollIntoView({ block: 'center' })`);
    await T.shot('w27-no-reply');
    ok(tool(T.SESSION, 'progress_update', { agent: `${T.SESSION}/retry-tests`, working_on: 'The 429 test passes', progress: 100, from_message: id }));
    await T.until('the update takes the mark away', `${mark}.hidden`, 15000);
  });

  step('w27 show_file opens the file at its line beside the chat', async () => {
    ok(tool(T.SESSION, 'show_file', { path: 'app/names.js', line: 2 }));
    await T.until('app/names.js open beside the chat', `S.layout.groups.some((g) => g.active === 'file:app/names.js') && document.querySelector('#view-chat').getClientRects().length > 0`, 15000);
    await T.shot('w27-show-file');
  });

  step('w27 send_diagram draws its flowchart in the chat, with Open as whiteboard', async () => {
    ok(tool(T.SESSION,'send_diagram', { mermaid: 'flowchart LR\n  ask[Ask] --> build[Build]', caption: note('Retry: the ask flows into the build', 'The ask goes to the build.') }));
    const fig = `[...document.querySelectorAll('#items .item.note')].find((n) => n.textContent.includes('The ask goes to the build.'))?.querySelector('figure.mermaid')`;
    await T.until('the picture', `${fig}?.querySelector('img')?.naturalWidth > 0`, 20000);
    assert.ok(await T.js(`return [...${fig}.querySelectorAll('button')].some((b) => b.textContent.includes('Open as whiteboard'))`), 'a flowchart opens as a whiteboard');
  });

  step('w27 write_report waits in Docs with a count, and opens as a tab with its diagram; the user\'s comment on one of its lines shows beside the page', async () => {
    const r = tool('chat2', 'write_report', { title: 'Everything done in this session: retries for job updates', kind: 'report', markdown: '## For the human\nThe retry passes 3 of 3 cases.\n\n```mermaid\nflowchart LR\n  a[Ask] --> b[Pass]\n```\n' });
    ok(r);
    const slug = JSON.parse(r.text).slug;
    await T.until('it waits in Docs, counted on its icon', `TD.waiting.has('taskdoc:${slug}') && !Layout.groupOf(S.layout, 'taskdoc:${slug}')`, 15000);
    const row = `document.querySelector('.group[data-group="taskdocs:report"] [data-id="${slug}"]')`, isNew = `!!${row}?.querySelector('[data-role="info"][title="New"]')`;
    await T.openTab('notes');
    await T.until('its row says New', isNew, 5000);
    await T.js(`${row}.scrollIntoView({ block: 'center' })`);
    assert.ok(await T.js(`const b = ${row}.querySelector('[title="New"]').getBoundingClientRect(), row = ${row}.getBoundingClientRect(), name = ${row}.querySelector('.truncate').getBoundingClientRect(); return b.width > 30 && b.left >= name.right && b.right <= row.right && row.right <= document.querySelector('#side').getBoundingClientRect().right`), 'the New label is not cut off');
    assert.match(await T.js(`return document.querySelector('.group[data-group="taskdocs:report"] .fold-sum').textContent`), /, 1 new$/, 'folded, the section says so too');
    await T.shot('w27-new-report-row');
    await T.js(`openDoc('${slug}')`);
    await T.until('the report tab', `S.layout.groups.some((g) => g.active === 'taskdoc:${slug}')`, 15000);
    await T.until('opened, its row is no longer New', `!!${row} && !(${isNew})`, 5000);
    await T.until('its diagram', `document.querySelector('.fv-md figure.mermaid img')?.naturalWidth > 0`, 20000);
    const added = await T.call('comment_add', { file: `doc:${slug}`, line: 2, body: 'Name the three cases', to: T.SESSION });
    assert.ok(added.ok, added.error);
    await T.until('its count on the page\'s Comments button', `document.querySelector('#doc-head [data-action="taskdoc-comments"]')?.textContent.includes('1')`, 15000);
    await T.click('#doc-head [data-action="taskdoc-comments"]');
    await T.until('the comment beside the page', `[...document.querySelectorAll('[data-doc-comments="${slug}"] [data-line="2"] .cm-card')].some((c) => c.textContent.includes('Name the three cases'))`, 15000);
    await T.shot('w27-report-comments');
  });

  step('w27 ask_approval with a lint rule said in chat shows the New rule from chat card with its scope, plugin and options, in the chat and on the Rules page; Reject there answers it', async () => {
    const said = 'react: useEffect shouldn\'t be used without dependencies';
    ok(tool(T.SESSION,'ask_approval', { card: { type: 'approval', kind: 'lint-rule', title: 'Add the user\'s rule: useEffect needs dependencies', why: 'The user asked for it in chat',
      scope: 'main issue', what_will_happen: ['Edits in react repositories that leave out a dependency are refused'], what_else_changes: [], after_approve_you_will_be_asked: [],
      exact: { words: said, scope: 'react', enforce: { javascript: { linter: 'eslint', plugin: 'eslint-plugin-react-hooks', rule: 'react-hooks/exhaustive-deps', options: [{ additionalHooks: 'useMyEffect' }] } } } } }));
    await T.until('the rule card', `document.querySelector('#card')?.textContent.includes('New rule from chat') && !document.querySelector('#card').hidden`, 15000);
    assert.equal(await T.text('#card .flex-wrap'), `${said}·React·JavaScript·eslint react-hooks/exhaustive-deps from eslint-plugin-react-hooks [{"additionalHooks":"useMyEffect"}]`,
      'the user\'s words, the scope, the language, and the linter rule with its plugin and options');
    await T.shot('w27-rule-card');
    await T.openTab('rules');
    await T.click('#grp-notepads [data-id="lint"]');
    const proposal = `[...document.querySelectorAll('.view-rules .lint-rules h3')].find((x) => x.textContent === 'New rule from chat')?.parentElement`;
    await T.until('the Rules page has the card too', `${proposal}?.textContent.includes(${JSON.stringify(said)})`, 5000);
    await T.shot('w27-rule-card-rules-page');
    await T.sleep(900);
    await T.js(`[...${proposal}.querySelectorAll('button')].find((b) => b.textContent === 'Reject').click()`);
    await T.until('answered: gone from the Rules page', `!${proposal}`, 15000);
    await T.js(`go('chat')`);
    await T.until('and from the chat', `document.querySelector('#card').hidden`, 5000);
  });

  step('w27 doc:<slug>#L163 in a message opens that doc at that line', async () => {
    const d = await T.call('taskdoc_add', { title: 'Crews', text: `# Crews\n\n${'A line before it.\n\n'.repeat(80)}- Ask the **tester** about crews.` });
    assert.ok(d.ok, d.error);
    const ref = `doc:${d.doc.slug}#L163`;
    ok(tool(T.SESSION,'send_message', { text: note('Retry: a doc for later', `I kept ${ref} for the crews.`) }));
    await T.until('the doc chip', `!!${chip(ref)}`, 15000);
    await T.sleep(3500);
    await T.js(`${chip(ref)}.click()`);
    await T.until('the doc is in front', `activeTab()?.key === 'taskdoc:${d.doc.slug}'`, 5000);
    await T.until('the line is on screen', `(() => { const x = [...document.querySelectorAll('.view-taskdoc li')].find((e) => e.textContent.includes('Ask the tester')), r = x?.getBoundingClientRect(); return !!r && r.top > 0 && r.bottom < innerHeight; })()`, 5000);
  });

  step('w27 chat text is Plus Jakarta Sans; code and link chips are JetBrains Mono', async () => {
    await T.js(`go('chat')`);
    ok(tool(T.SESSION,'send_message', { text: note('Retry: the first wait', 'The retry waits `250 ms` first, as app/names.js:2 says.') }));
    await T.until('the note', `[...document.querySelectorAll('#items .note-body code')].some((c) => c.textContent === '250 ms')`, 15000);
    const font = (sel) => `getComputedStyle(${sel}).fontFamily.replace(/['"]/g, '').split(', ').find((f) => f !== 'Wider Space')`;
    assert.deepEqual(await T.js(`const n = [...document.querySelectorAll('#items .item.note')].at(-1);
      return [${font('n.querySelector(".note-body")')}, ${font('n.querySelector(".title")')}, ${font('n.querySelector("code")')}, ${font('document.querySelector("#items button[data-kind]")')}, ${font('document.querySelector("#working")')}]`),
    ['Plus Jakarta Sans', 'Plus Jakarta Sans', 'JetBrains Mono', 'JetBrains Mono', 'Plus Jakarta Sans']);
    await T.size(1600, 1000);
    await T.shot('w27-chat-fonts');
  });

  step('w27 a builder\'s note while another part is shown behind a side-by-side pair counts as unread, with a notice that names the session; the chat in front of an unfocused window counts it until the window gets the focus', async () => {
    const asked = [];
    T.wc.ipc.handle('notify', (e, title, body) => { asked.push([title, body]); });
    const builderNote = (title) => fs.appendFileSync(path.join(fx.g, 'inbox.jsonl'), `${JSON.stringify({ at: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), from: T.SESSION, kind: 'info', by: 'test', text: note(title, 'Built.') })}\n`);
    try {
      await T.js('openRules()');
      await T.until('the Rules page in front', `S.view === 'rules'`);
      const unread = await T.js(`return S.unread || 0`);
      builderNote('The retry is built');
      await T.until('the bell counts it, not the status line', `/unread/.test(document.querySelector('#sb-messages').getAttribute('aria-label')) && !document.querySelector('#status').textContent.startsWith('New from') && S.unread === ${unread + 1}`, 10000);
      await T.until('a notice in the window names the session', `[...document.querySelectorAll('.m3-float, [role=status], [role=alert]')].some((e) => e.textContent.includes(' replied') && e.textContent.includes('The retry is built'))`, 5000);
      assert.equal(asked.length, 0, 'no notice outside the window while it has the focus');
      await T.js(`document.hasFocus = () => false`);
      await T.js('showChat()');
      builderNote('The retry tests pass');
      await T.until('the chat in front of an unfocused window still counts', `S.unread === ${unread + 2} && document.querySelector('#activity [data-badge="chat"] > .unread-dot')?.getAttribute('aria-label') === '${unread + 2} new in the chat'`, 10000);
      assert.equal(asked.length, 1, 'one notice outside the window');
      assert.match(asked[0][0], / replied$/);
      await T.js(`document.hasFocus = () => true; dispatchEvent(new Event('focus'))`);
      await T.until('the focus clears the count', `!S.unread && !document.querySelector('#activity [data-badge="chat"] > .unread-dot')`, 3000);
    } finally {
      T.wc.ipc.removeHandler('notify');
      await T.js(`delete document.hasFocus`);
    }
  });
};
