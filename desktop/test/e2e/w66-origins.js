const { execFileSync } = require('node:child_process');

module.exports = (step, T) => {
  const { assert, fx } = T;
  const words = (sel) => T.js(`const el = document.querySelector(${JSON.stringify(sel)}).cloneNode(true); el.querySelectorAll('.icon').forEach((i) => i.remove()); return el.textContent`);
  const onScreen = (sel) => T.js(`return [...document.querySelectorAll(${JSON.stringify(sel)})].map((el) => { const r = el.getBoundingClientRect();
    return r.width > 0 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; })`);
  const madeIn = (slug) => fx.taskDb('SELECT m.kind, m.handle FROM docs d JOIN entities e ON e.id = d.entity JOIN entities m ON m.id = e.made_in WHERE d.slug = ?', [slug]);
  const V = '.egroup.focus .view-taskdoc', LINE = `${V} .doc-meta [data-origin]`;
  const openDocAt = async (slug) => {
    await T.js(`openDoc('${slug}'); return 1`);
    await T.until(`the doc ${slug} with its origin line`, `Tabs.active()?.key === 'taskdoc:${slug}' && !!document.querySelector('${LINE}')`, 15000);
  };
  const chipIn = (link) => `${V} .fv-md p [data-link="${link}"]`;
  const listed = () => T.js(`return [...document.querySelectorAll('#side-scroll .group[data-group^="taskdocs"] .fold-inner [data-id]')].map((r) => r.dataset.id)`);
  const openFilter = async (filter, value) => {
    await T.until('the last menu gone', `!document.querySelector('[role=menu]')`);
    await T.click('#side-scroll [data-filter]');
    await T.until('the filter menu', `!!document.querySelector('[role=menu] [data-value="${filter}"]')`);
    await T.click(`[role=menu] [data-value="${filter}"]`);
    await T.until(`the ${filter} choices`, `!!document.querySelector('[role=menu] [data-value="${value}"]')`);
    assert.ok((await onScreen('[role=menu] [role^=menuitem]')).every(Boolean), 'every row of both menus is on screen');
  };
  const pickIn = async (filter, value) => {
    await openFilter(filter, value);
    await T.js(`document.querySelector('[role=menu] [data-value="${value}"]').click(); return 1`);
  };
  const filterOn = () => T.js(`return document.querySelector('#side-scroll [data-filter]').dataset.variant === 'tonal'`);
  let agentDoc, shell;

  const S1 = T.SESSION, CHAT = `chat:${S1}`;
  step('w66 a doc you make is yours alone, though a session\'s chat is open: "You · <time>", with no chat or terminal', async () => {
    await T.closeAllTabs();
    await T.openSession();
    await T.openTab('notes');
    await T.click('#taskdoc-add');
    await T.until('the New document dialog', `!!document.querySelector('#newdoc-path')`);
    await T.js(`const i = document.querySelector('#newdoc-path'); i.value = 'Origin check'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return 1`);
    await T.until('it opens for writing', `Tabs.active()?.key === 'taskdoc:origin-check'`, 10000);
    await T.js(`editDoc('origin-check', false); return 1`);
    await openDocAt('origin-check');
    assert.match(await words(LINE), /^You · \d/);
    assert.deepEqual(fx.taskDb('SELECT e.made_in FROM docs d JOIN entities e ON e.id = d.entity WHERE d.slug = ?', ['origin-check']), [{ made_in: null }], 'no place is kept for it');
    assert.ok((await onScreen(`${LINE} [data-link]`)).every(Boolean), 'each part of the line is on screen');
    await T.shot('w66-doc-you');
  });

  step('w66 a doc an agent writes names the session\'s chat; the chat part opens it', async () => {
    agentDoc = execFileSync('python3', ['-c', `import sys, task_docs; print(task_docs.add(sys.argv[1], "agent:${S1}", "Agent findings", "# Agent findings\\n\\nThe retry waits twice.\\n")[0]["slug"])`, fx.g],
      { cwd: T.path.join(__dirname, '../../../skill/scripts') }).toString().trim();
    await T.js(`TD.key = ''; await refreshTaskDocs(); return 1`);
    await openDocAt(agentDoc);
    assert.match(await words(LINE), /^Agent in chat Build · \d/);
    assert.deepEqual(madeIn(agentDoc), [{ kind: 'chat', handle: S1 }], 'a session\'s doc keeps its chat');
    await T.shot('w66-doc-agent');
    await T.js(`S.chatWith = null; return 1`);
    await T.click(`${LINE} [data-link="${CHAT}"]`);
    await T.until('the session\'s chat opens', `S.chatWith === '${S1}' && chatShown()`, 10000);
  });

  step('w66 each address kind opens its spot: message, diff, error, review, terminal and chat', async () => {
    const you = await T.js(`return S.st.items.filter((it) => it.type === 'you' && chatOf(it) === '${S1}').at(-1)`);
    const n = Date.now() % 1e9, msg = `m-${n}`, rev = `r${n}`;
    fx.taskDb(`INSERT INTO entities (uid, kind, handle, by, made_in, at) VALUES (randomblob(16), 'message', ?, 1, (SELECT id FROM entities WHERE kind = 'chat' AND handle = ?), ?)`, [msg, S1, you.at]);
    fx.taskDb(`INSERT INTO messages (id, uuid, transcript) VALUES ((SELECT id FROM entities WHERE kind = 'message' AND handle = ?), ?, '/dev/null')`, [msg, `u-${n}`]);
    const kept = T.tool(S1, 'add_error', { source: 'test', summary: '2 of 9 cases fail', file: 'app/reminders.js', line: 3, pointer: 'evidence:e-1' });
    assert.ok(!kept.error, kept.text);
    const err = kept.text.match(/error:(err-\d+)/)[1], CARD = `[data-opened="error:${err}"]`;
    const k = await T.call('comment_add', { file: 'doc:origin-check', line: 1, body: 'Say why', kind: 'review', to: S1 });
    fx.taskDb(`INSERT INTO entities (uid, kind, handle, by, at) VALUES (randomblob(16), 'review', ?, 1, ?)`, [rev, you.at]);
    fx.taskDb(`INSERT INTO reviews (id, round) VALUES ((SELECT id FROM entities WHERE kind = 'review' AND handle = ?), 1)`, [rev]);
    fx.taskDb(`UPDATE comments SET review = (SELECT id FROM entities WHERE kind = 'review' AND handle = ?) WHERE id = (SELECT id FROM entities WHERE kind = 'comment' AND handle = ?)`, [rev, k.comment.id]);
    await T.js(`await openShell(); return 1`);
    shell = await T.js(`return shellShown()`);
    const terms = () => fx.taskDb('SELECT e.handle FROM terminals t JOIN entities e ON e.id = t.id WHERE t.name = ?', [shell]);
    for (let i = 0; i < 50 && !terms().length; i++) await T.sleep(100);
    const term = terms()[0].handle;
    const text = [`message:${msg}`, 'diff:work/app/reminders.js@L2', `error:${err}`, `review:${rev}`, `terminal:${term}`, CHAT].join(' and ');
    const made = await T.call('taskdoc_add', { title: 'Addresses', text: `# Addresses\n\n${text}\n` });
    await T.js(`TD.key = ''; await refreshTaskDocs(); return 1`);
    const back = async () => {
      await openDocAt(made.doc.slug);
      await T.until('six link chips', `document.querySelectorAll('${V} .fv-md p button[data-link]').length === 6`, 10000);
    };
    await back();
    assert.ok((await onScreen(`${V} .fv-md p button[data-link]`)).every(Boolean), 'every chip is on screen');
    await T.shot('w66-address-chips');

    await T.click(chipIn(`message:${msg}`));
    await T.until('the chat message is lit', `document.querySelector('#items [data-msg="${you.msg}"]')?.classList.contains('lit')`, 10000);
    await back();
    await T.click(chipIn('diff:work/app/reminders.js@L2'));
    await T.until('the diff, at line 2', `Tabs.active()?.kind === 'diff' && S.diff.path === 'app/reminders.js' && D.diff?.getModifiedEditor().getPosition()?.lineNumber === 2`, 15000);
    await T.shot('w66-diff-at-line');
    await back();
    await T.click(chipIn(`error:${err}`));
    await T.until('the error card in Progress', `!!document.querySelector('${CARD}')`, 10000);
    assert.match(await words(CARD), /2 of 9 cases fail.*Agent in chat Build/);
    assert.equal(await T.js(`return !!document.querySelector('${CARD} [data-link="evidence:e-1"]') && !!document.querySelector('${CARD} [data-link="app/reminders.js:3"]')`), true, 'its line and its pointer are links');
    await T.shot('w66-error-card');
    await back();
    await T.click(chipIn(`review:${rev}`));
    await T.until('the review card lists its finding', `!!document.querySelector('[data-opened="review:${rev}"] [data-link="comment:${k.comment.id}"]')`, 10000);
    await T.click(`[data-opened="review:${rev}"] [data-link="comment:${k.comment.id}"]`);
    await T.until('the finding opens its doc line', `Tabs.active()?.key === 'taskdoc:origin-check' && !!document.querySelector('[data-doc-comments="origin-check"] [data-line="1"]')`, 10000);
    await back();
    await T.click(chipIn(`terminal:${term}`));
    await T.until('the open terminal is shown', `shellShown() === ${JSON.stringify(shell)}`, 10000);
    await back();
    await T.js(`S.chatWith = null; return 1`);
    await T.click(chipIn(CHAT));
    await T.until('the session\'s chat is shown', `S.chatWith === '${S1}' && chatShown()`, 10000);
  });

  step('w66 a terminal opened and closed in the window is one record with two events', async () => {
    await T.js(`await closeShell(${JSON.stringify(shell)}); return 1`);
    const events = () => fx.taskDb('SELECT ev.type FROM events ev JOIN terminals t ON t.id = ev.entity WHERE t.name = ? ORDER BY ev.id', [shell]).map((r) => r.type);
    for (let i = 0; i < 50 && events().length < 2; i++) await T.sleep(100);
    assert.deepEqual(events(), ['opened', 'closed']);
    const term = fx.taskDb('SELECT e.handle FROM terminals t JOIN entities e ON e.id = t.id WHERE t.name = ?', [shell])[0].handle;
    await T.js(`openRef('terminal:${term}'); return 1`);
    await T.until('the closed terminal opens as its record', `!!document.querySelector('[data-opened="terminal:${term}"]')`, 10000);
    assert.match(await words(`[data-opened="terminal:${term}"]`), /closedYou · \d.*opened \S+.* · closed /);
    await T.shot('w66-terminal-record');
  });

  step('w66 the Docs list filters by who made a doc and where', async () => {
    await T.closeAllTabs();
    await T.openTab('notes');
    await T.until('one filter button', `document.querySelectorAll('#side-scroll [data-filter]').length === 1`, 10000);
    assert.ok((await onScreen('#side-scroll [data-filter]')).every(Boolean), 'the filter button is on screen');
    assert.equal(await T.js(`return document.querySelector('#side-scroll [data-filter]').parentElement === document.querySelector('#side-scroll .group[data-group="taskdocs"] > .side-title')`), true, 'it sits in the Docs header');
    assert.equal(await filterOn(), false, 'no filter on: the button is plain');
    await pickIn('by', 'session');
    await T.until('agents only', `!document.querySelector('#side-scroll [data-id="origin-check"]')`);
    assert.ok((await listed()).includes(agentDoc), 'the agent doc stays');
    assert.equal(await filterOn(), true, 'a filter on: the button shows it');
    await openFilter('by', 'session');
    assert.equal(await words('[role=menu] [data-value="by"]'), 'Made by: Agents');
    await T.shot('w66-filter-menu');
    await T.js(`document.querySelector('[role=menu] [data-value="session"]').click(); return 1`);
    await pickIn('in', CHAT);
    await T.until('made in the session\'s chat only: your docs have no place', `!!document.querySelector('#side-scroll [data-id="${agentDoc}"]') && !document.querySelector('#side-scroll [data-id="origin-check"]')`);
    await T.shot('w66-filter-made-in');
    await pickIn('in', CHAT);
    await T.until('the filter off shows both', `!!document.querySelector('#side-scroll [data-id="${agentDoc}"]') && !!document.querySelector('#side-scroll [data-id="origin-check"]')`);
    assert.equal(await filterOn(), false, 'every filter off: the button is plain again');
  });
};
