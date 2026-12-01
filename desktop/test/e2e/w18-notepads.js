// W18: the Rules part (the global notepads, Markdown or HTML files beside the settings file shared by every task, and
// the rules the engine reads in them), the note page without a header row (its actions are its tab's title icons), and
// the waiver card (a rule's finding the session says is a false alarm). The notepads folder is the test's own:
// CLAUDE_GROUP_CONFIG points beside it.
module.exports = (step, T) => {
  const { fx, assert, sleep, fs, path } = T;
  const NP = path.join(fx.root, 'notepads');
  const ROW = (v) => `[role=menu][aria-label="More actions"] [data-value="${v}"]`;
  const ACT = (id) => `.egroup:has(#view-pad) .page-actions :is([data-action="${id}"], [data-act="${id}"])`;
  const NAME = '.egroup:has(#view-pad) .doc-tab.on [data-part=label]';
  const CHAT_TAB = '.egroup [data-key="chat"]';
  const H1 = `document.querySelector('#pad-body .pad-text h4[data-level="1"]')`;  // md.js draws a "# " heading as h4 with its level
  const PLANNING = '# Planning\n\nEvery plan names its rows.\n\n| Part | Rule |\n|---|---|\n| Scope | One issue at a time |\n| Tests | Each row has one |\n';
  const shots = async (name) => { for (const [w, h] of [[1600, 1000], [1100, 800]]) { await T.size(w, h); await T.shot(`${name}-${w}`); } await T.size(1600, 1000); };
  const sideRowsJs = `[...document.querySelectorAll('#grp-notepads [role=option] .truncate')].map((r) => r.textContent)`;
  const sideRows = () => T.js(`return ${sideRowsJs}`);
  // the Rules part opened by a click on its icon (which reads the folder again)
  const openRulesPart = async () => { await T.openTab('code'); await T.openTab('rules'); };

  step('W18 the Rules part: an empty folder says so; then the notepads A to Z and their rules, the rules table, each notepad a rendered preview', async () => {
    fs.rmSync(NP, { recursive: true, force: true });
    fs.mkdirSync(NP, { recursive: true });  // empty: a missing folder gets the engine's shipped notepads copied in
    // and every shipped notepad offered once already (rules.py .shipped), so none is copied in: the user deleted them all
    const shipped = path.join(process.env.CLAUDE_GROUP_SKILL || path.join(__dirname, '../../../skill'), 'notepads');
    fs.writeFileSync(path.join(NP, '.shipped'), fs.readdirSync(shipped).map((n) => `${n}\n`).join(''));
    await openRulesPart();
    await T.until('no notepad yet: the list holds Lint rules alone', `JSON.stringify(${sideRowsJs}) === '["Lint rules"]'`);
    assert.deepEqual(await T.js(`return [document.querySelector('#side-name').textContent, [...document.querySelectorAll('#side-scroll .group')].filter((g) => g.getClientRects().length).map((g) => g.dataset.group), document.querySelector('.group[data-group="notepads"] .fold-name').textContent]`),
      ['Rules', ['notepads'], 'Notepads'], 'the part is one section, headed Notepads');
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('#grp-notepads [role=option]')].map((r) => r.textContent)`), ['gavelLint rules'], 'no lint rules yet: the row with its icon and no count');
    fs.writeFileSync(path.join(NP, 'Planning guidelines.md'), PLANNING);
    fs.writeFileSync(path.join(NP, 'code guidelines.md'), '# Code\n\n- C3 No debugging output left in. `check: debug-print`\n');
    fs.writeFileSync(path.join(NP, 'Agent rules.html'), '<h1>Agent rules</h1><p id="said">nothing ran</p><table><tr><th>Rule</th></tr><tr><td>Ask first</td></tr></table>'
      + '<script>parent.postMessage("script ran", "*"); document.getElementById("said").textContent = "a script ran"</script><img src="x" onerror="parent.postMessage(\'onerror ran\', \'*\')">');
    fs.writeFileSync(path.join(NP, 'not a notepad.txt'), 'left out');
    fs.writeFileSync(path.join(NP, 'Lint rules.json'), JSON.stringify({ version: 1, rules: [{ id: 'L1', words: 'No print calls', approved: 'w18', enforce: { python: { linter: 'ruff', rule: 'T201' } } }] }));
    fs.appendFileSync(path.join(fx.g, 'notepad.jsonl'), `${JSON.stringify({ id: 'w18', at: fx.at(0), by: 'builder', title: 'A task note', text: 'only this task' })}\n`);
    await openRulesPart();
    await T.until('the notepads are listed', `document.querySelectorAll('#grp-notepads [role=option]').length === 4`, 5000);
    assert.deepEqual(await sideRows(), ['Agent rules', 'code guidelines', 'Lint rules', 'Planning guidelines'], 'A to Z whatever the case, Lint rules an ordinary row among them');
    await T.until('one Lint rules row with its count, no row per rule', `[...document.querySelectorAll('#grp-notepads [data-id="lint"]')].map((r) => [r.textContent, r.getAttribute('aria-selected')]).join() === 'gavelLint rules1,false'`, 5000);
    await T.openTab('notes');
    await T.until('the task\'s own note is in Notes, and no notepad is', `!!document.querySelector('#grp-pad [data-pad="w18"]') && !document.querySelector('#grp-pad [data-pad^="global:"]')`, 5000);
    await T.openTab('rules');
    await T.click('#grp-notepads [data-id="lint"]');
    await T.until('the rules tab shows the table', `document.querySelector('.doc-tab.on[data-tab-kind="rules"]') && document.querySelectorAll('.view-rules [data-rule]').length === 1`);
    await T.until('the row is lit (teal) while its page shows', `document.querySelector('#grp-notepads [data-id="lint"]').getAttribute('aria-selected') === 'true'`, 5000);
    assert.equal(await T.js(`return document.querySelectorAll('#grp-notepads [aria-selected="true"]').length`), 1, 'only the Lint rules row is selected');
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('.view-rules .lint-rules [data-lint]')].map((r) => [r.dataset.lint, r.textContent])`),
      [['L1', 'No print callsPythonruff T201']], 'the lint rules file first: the rule in the user\'s words, its language, the linter rule');
    const row = `document.querySelector('.view-rules [data-rule="C3"]')`, head = `${row}.previousElementSibling`;
    const table = await T.js(`return [[...${head}.children].map((c) => c.textContent), [...${row}.children].map((c) => c.textContent)]`);
    assert.deepEqual([table[0], table[1].slice(0, 5), table[1][5].length > 0],
      [['Rule', 'What it says', 'Notepad', 'Checker', 'Checks', 'When'], ['C3', 'No debugging output left in.', 'code guidelines', 'debug-print', 'code'], true], 'id, words, notepad, checker, target, and when it is checked');
    assert.equal(await T.js(`const left = (el) => { const r = document.createRange(); r.selectNodeContents(el); return Math.round(r.getBoundingClientRect().left); };
      return left(${head}.children[2]) - left(${row}.querySelector('button'))`), 0, 'the Notepad column\'s link on its head\'s left edge');
    fs.writeFileSync(path.join(NP, 'code guidelines.md'), `# Code\n\n- C3 No debugging output left in, ${'and nothing printed to the console in any file of the task '.repeat(4)}\`check: debug-print\`\n`);
    await T.js(`refreshGlobals()`);
    await T.until('the long rule',`${row}?.children[1].textContent.length > 200`, 10000);
    assert.deepEqual(await T.js(`const r = ${row}, words = r.children[1]; return [Math.round(r.getBoundingClientRect().height), words.scrollWidth > words.clientWidth, getComputedStyle(words).textOverflow, words.firstChild.dataset.tip?.length > 200]`),
      [40, true, 'ellipsis', true], 'a long rule stays one 40px line, its words cut with an ellipsis and all of them in its tooltip');
    fs.writeFileSync(path.join(NP, 'code guidelines.md'), '# Code\n\n- C3 No debugging output left in. `check: debug-print`\n');
    await T.js(`refreshGlobals()`);
    await T.until('the rule as it was',`${row}?.children[1].textContent === 'No debugging output left in.'`, 10000);
    await shots('w18-rules');
    fs.rmSync(path.join(NP, 'Lint rules.json'));  // the folder is shared with later parts, whose edits this rule would check
    await T.click('.view-rules [data-rule="C3"] button');
    await T.until('the notepad named in the table opens', `document.querySelector(${JSON.stringify(NAME)})?.textContent === 'code guidelines'`);
    await T.click('#grp-notepads [data-id="global:Planning guidelines.md"]');
    await T.until('the preview renders its heading and table', `${H1}?.textContent === 'Planning' && document.querySelectorAll('#pad-body .pad-text td').length === 4`);
    assert.deepEqual(await T.js(`const s = getComputedStyle(${H1}); return [s.fontSize, s.fontWeight, s.color]`), ['16px', '600', 'oklch(0.914 0.00205381 219.773)'], 'the heading reads as one, as in a Markdown file\'s preview');
    assert.deepEqual(await T.js(`return [document.querySelector(${JSON.stringify(NAME)}).textContent, [...document.querySelectorAll('#pad-body td')].map((c) => c.textContent),
      document.querySelector('#grp-notepads [aria-selected=true]')?.dataset.id, document.querySelector('.egroup:has(#view-pad) .doc-tab.on').dataset.tip]`),
      ['Planning guidelines', ['Scope', 'One issue at a time', 'Tests', 'Each row has one'], 'global:Planning guidelines.md', 'Planning guidelines.md: a global notepad, shared by every task']);
  });

  step('W18 a global notepad: Edit opens its text in the editor, Ctrl+S saves the file and the preview shows the change', async () => {
    await T.click(ACT('note-edit'));
    const KEY = 'note-edit:global:Planning guidelines.md', ED = `window.monaco?.editor.getEditors().find((e) => e.getModel()?.uri.scheme === 'note-edit' && e.getDomNode().isConnected)`, SAID = `document.querySelector('.egroup.focus .fv-foot .fv-said-line')?.textContent`;
    await T.until('an editor tab holds the file\'s text', `activeTab()?.key === ${JSON.stringify(KEY)} && ${ED}?.getValue() === ${JSON.stringify(PLANNING)}`, 10000);
    assert.deepEqual(await T.js(`return [document.querySelector('#pad-box').hidden, document.querySelector(${JSON.stringify(ACT('note-save'))})?.dataset.variant, document.querySelector('.doc-tab.on [data-part=label]').textContent]`),
      [true, 'filled', 'Planning guidelines'], 'no box: the text alone in the editor, Save filled, the tab named after the notepad');
    // a rule line the engine cannot read is said while typing, before any save
    await T.js(`const t = ${ED}; t.setValue(t.getValue() + '- Every plan says its effort. \`check: no-such-checker\`\\n'); t.focus(); return 1`);
    await T.until('the problem is said under the text', `${SAID}?.startsWith('Planning guidelines, line 9: "no-such-checker" is not a checker')`, 10000);
    await T.js(`const t = ${ED}; t.setValue(t.getValue().replace('no-such-checker', 'effort-reason') + '| Review | Two people read it |\\n'); t.focus(); return 1`);
    await T.until('nothing wrong now', `!${SAID}`, 10000);
    await shots('w18-edit');
    T.key('s', ['control']);
    await T.until('saved; the engine gave the new rule its id, in the editor and the preview', `!document.querySelector('.doc-tab.on').classList.contains('dirty') && ${ED}.getValue().includes('- P1 Every plan says its effort.') && [...document.querySelectorAll('#pad-body .pad-text li')].some((l) => l.textContent.startsWith('P1 Every plan says its effort.'))`);
    assert.equal(fs.readFileSync(path.join(NP, 'Planning guidelines.md'), 'utf8'), `${PLANNING}- P1 Every plan says its effort. \`check: effort-reason\`\n| Review | Two people read it |\n`);
    assert.equal(await T.text('#status'), '✓ Saved the notepad Planning guidelines. New rules got the ids P1.');
    await T.until('the notepad counts its new rule', `document.querySelector('#grp-notepads [data-id="global:Planning guidelines.md"]')?.title === 'Planning guidelines.md: shared by every task · 1 rule'`);
    await T.js(`Tabs.close(${JSON.stringify(KEY)})`);
  });

  step('W18 a new notepad from the + of Notepads: a name that is a path is refused, a good one is made and opened', async () => {
    await T.click('#notepad-add');
    await T.until('the box asks for a name and a kind', `!document.querySelector('#pad-box').hidden && document.activeElement.id === 'pad-new-title' && !!document.querySelector('#pad-new-kind').offsetParent`);
    assert.equal(await T.js(`return document.querySelector('#pad-new-title').getAttribute('aria-label')`), 'Name: letters, digits, spaces, - and _');
    await T.js(`document.querySelector('#pad-new-title').value = '../escape'; ${T.writer('#pad-new-text')}.setValue('# Out'); return 1`);
    await T.click(ACT('note-save'));
    await T.until('refused in words', `document.querySelector('#pad-error').textContent === "A notepad's name is letters, digits, spaces, - and _, then .md or .html."`);
    assert.equal(fs.existsSync(path.join(fx.root, 'escape.md')), false, 'nothing written outside the folder');
    await T.js(`document.querySelector('#pad-new-title').value = 'Review checklist'; ${T.writer('#pad-new-text')}.setValue('# Review\\n- tests pass'); return 1`);
    await T.click(ACT('note-save'));
    await T.until('made and opened', `document.querySelector(${JSON.stringify(NAME)})?.textContent === 'Review checklist' && ${H1}?.textContent === 'Review'`);
    assert.equal(fs.readFileSync(path.join(NP, 'Review checklist.md'), 'utf8'), '# Review\n- tests pass');
    assert.deepEqual(await sideRows(), ['Agent rules', 'code guidelines', 'Lint rules', 'Planning guidelines', 'Review checklist']);
  });

  step('W18 an .html notepad renders in a frame where nothing runs', async () => {
    await T.js(`window.__said = []; window.addEventListener('message', (e) => __said.push(String(e.data))); return 1`);
    const title = await T.js(`return document.title`);
    await T.click('#grp-notepads [data-id="global:Agent rules.html"]');
    await T.until('the frame shows', `!!document.querySelector('#pad-body iframe.pad-html')`);
    await sleep(800);
    assert.deepEqual(await T.js(`const f = document.querySelector('#pad-body iframe.pad-html'); return [f.getAttribute('sandbox'), f.contentDocument, __said, document.title]`),
      ['', null, [], title], 'a sandbox with no permission: the page cannot reach into it, and neither the script nor the onerror ran');
    const frames = T.wc.mainFrame.framesInSubtree.filter((f) => f !== T.wc.mainFrame && f.url === 'about:srcdoc');
    assert.equal(frames.length, 1, 'one frame of the notepad');
    const box = (await T.boxes(['#pad-body iframe.pad-html']))[0];
    assert.ok(box[4] > 300 && box[6] > 400, `the frame fills the page (${box[6]}x${box[4]})`);
    // the page cannot read into the frame (nor can a script run there), so its content is read the way devtools reads it
    const dbg = T.wc.debugger;
    if (!dbg.isAttached()) dbg.attach('1.3');
    // a sandboxed frame has an origin of its own, so it may live in a process of its own: read it through its own target
    const { targetInfos } = await dbg.sendCommand('Target.getTargets');
    const target = targetInfos.find((t) => t.type === 'iframe' && t.url === 'about:srcdoc');
    const session = target ? (await dbg.sendCommand('Target.attachToTarget', { targetId: target.targetId, flatten: true })).sessionId : undefined;
    const { root } = await dbg.sendCommand('DOM.getDocument', { depth: -1, pierce: true }, session);
    const all = [], walk = (n) => { all.push(n); for (const k of [...(n.children || []), ...(n.contentDocument ? [n.contentDocument] : [])]) walk(k); };
    walk(root);
    const frameDoc = all.find((n) => n.nodeName === 'IFRAME' && (n.attributes || []).includes('pad-html'))?.contentDocument;
    const inDoc = []; ((w) => { const go = (n) => { inDoc.push(n); (n.children || []).forEach(go); }; go(w); })(frameDoc || root);
    const textOf = (n) => (n.nodeType === 3 ? n.nodeValue : (n.children || []).map(textOf).join(''));
    const body = inDoc.find((n) => n.nodeName === 'BODY');
    await dbg.sendCommand('DOM.enable', {}, session); await dbg.sendCommand('CSS.enable', {}, session);
    const colour = (await dbg.sendCommand('CSS.getComputedStyleForNode', { nodeId: body.nodeId }, session)).computedStyle.find((p) => p.name === 'color').value;
    dbg.detach();
    assert.deepEqual([textOf(inDoc.find((n) => n.nodeName === 'H1')), textOf(inDoc.find((n) => (n.attributes || []).includes('said'))), inDoc.filter((n) => n.nodeName === 'TD').length, colour],
      ['Agent rules', 'nothing ran', 1, 'rgb(191, 200, 203)'], 'the heading and table render in the window\'s text colour; the script left the text as it was');
    await T.shot('w18-html-1600');
  });

  step('W18 a note page has no header row; Edit floats on it; while editing, Delete shows beside Save and Cancel and asks first', async () => {
    await T.click('#grp-notepads [data-id="global:Review checklist.md"]');
    await T.until('the notepad shows', `${H1}?.textContent === 'Review'`);
    assert.deepEqual(await T.js(`return [document.querySelector('#view-pad .view-head'), [...document.querySelectorAll('.egroup:has(#view-pad) [data-act]')].map((b) => [b.dataset.act, b.getAttribute('aria-label'), b.textContent]).filter(([a]) => a.startsWith('note-'))]`),
      [null, [['note-edit', 'Edit this note', 'edit']]]);
    // the page's text starts right under the breadcrumbs or the tab row: no band between
    const [strip, body] = await T.boxes(['.egroup:has(#view-pad) .tab-bar', '#pad-body']);
    assert.ok(body[1] - strip[3] <= 23, `the page starts under the tab row (gap ${body[1] - strip[3]}px)`);
    await T.click(ACT('note-edit'));
    await T.until('editing', `!!document.querySelector(${JSON.stringify(ACT('note-more'))})`);
    await T.click(ACT('note-more'));
    await T.until('the ⋮ menu offers Delete', `!!document.querySelector(${JSON.stringify(ROW('note-delete'))})`);
    await T.click(ROW('note-delete'));
    await T.until('asks first', `!!document.querySelector(${JSON.stringify(ACT('note-delete-yes'))}) && !document.querySelector(${JSON.stringify(ACT('note-save'))})`);
    assert.equal(fs.existsSync(path.join(NP, 'Review checklist.md')), true, 'nothing deleted before the yes');
    await T.click(ACT('note-delete-yes'));
    await T.until('deleted: its tab and row are gone', `!document.querySelector('#grp-notepads [data-id="global:Review checklist.md"]') && !document.querySelector('.doc-tab[data-key="note:global:Review checklist.md"]')`);
    assert.equal(fs.existsSync(path.join(NP, 'Review checklist.md')), false);
  });

  step('W18 a waiver card shows the rule, the file, the exact lines and the reason, with Approve and Reject only', async () => {
    fs.writeFileSync(path.join(fx.g, 'group.json'), JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(fx.g, 'group.json'))), front: 'ai_sloth' }));  // cards are an ai_sloth task's
    await T.click(CHAT_TAB);
    const exact = { rule: 'C3', repo: fx.repo, path: 'app/reminders.js', text: "  console.log('reminder sent', job.id);", why: 'The line is in a script run by hand, never in the server.' };
    const spec = { type: 'approval', kind: 'waiver', title: 'Waive C3 in app/reminders.js', why: 'A rule flagged a line the session says is fine', scope: 'main issue',
      what_will_happen: ['The finding is kept as a false alarm: the rule stops flagging these lines'], what_else_changes: [], after_approve_you_will_be_asked: [], exact };
    const parts = `[document.querySelector('#card .title')?.textContent, [...document.querySelectorAll('#card .kv')].map((k) => [k.firstChild.textContent, k.lastChild.textContent]),
      document.querySelector('#card .ap-exact pre')?.textContent, [...document.querySelectorAll('#card .ap-buttons button')].map((b) => b.textContent)]`;
    // the rule is named with its words from the notepad that holds it (code guidelines.md, written in the first step)
    const want = [spec.title, [['Rule', 'C3: No debugging output left in.'], ['File', `app/reminders.js in ${fx.repo}`], ['Why it is a false alarm', exact.why]], exact.text, ['Approve', 'Reject']];
    let made = null;
    try { made = T.newCard(spec); } catch (e) {
      assert.fail(`the engine did not issue the waiver card: skill/scripts/cards.py kind "waiver" with exact {rule, repo, path, text, why} (it said: ${String(e.stdout || e.message).trim()})`);
    }
    await T.until('the waiver card is pinned, its rule named with its words', `document.querySelector('#card .title')?.textContent === ${JSON.stringify(spec.title)} && !document.querySelector('#card').hidden
      && document.querySelector('#card .kv')?.lastChild.textContent.startsWith('C3: ')`);
    assert.deepEqual(await T.js(`return ${parts}`), want, 'rule, file, the exact lines and the reason; Approve and Reject only');
    await shots('w18-waiver');
    await sleep(800);
    await T.click('#card [data-step="approve"]');
    await T.statusIs('approved', `✓ Approved: ${spec.title}.`);
    assert.deepEqual((({ id, choice }) => [id, choice])(fx.rows('card-answers.jsonl').at(-1)), [made.id, 'approve']);
  });

  // A deviation card's rule items come from a build step that broke a rule, and rule notes from two models reading a
  // card: neither can be made here, so these cards are drawn from the engine's form (cards.py) as the window gets them.
  step('W18 a deviation card names each broken rule with its file, lines and text; rule notes show on a card without stopping it', async () => {
    const pinned = async (card) => {
      await T.js(`S.st = { ...S.st, cards: [${JSON.stringify({ id: 'w18x', version: 1, hash: '0'.repeat(64), state: 'waiting', newest: true, invalid: false, scope: 'main issue', what_will_happen: [], ...card })}, ...S.st.cards] }; paintCard(); return 1`);
      await T.until(`the ${card.kind} card is drawn`, `document.querySelector('#card h3')?.textContent === ${JSON.stringify(card.title)}`);
      return T.js(`return [...document.querySelectorAll('#card .ap-rule')].map((r) => [r.querySelector('.section-label').textContent, ...[...r.querySelectorAll('.kv')].map((k) => k.firstChild.textContent + ': ' + k.lastChild.textContent), r.querySelector('pre')?.textContent || null])`);
    };
    const rows = await pinned({ kind: 'deviation', title: 'The build broke a rule', why: 'A build step left debugging output',
      exact: { approach: 'c1', check: 'after step 2', items: [{ kind: 'rule', rule: 'C3', what: 'debugging output: console.log', repo: fx.repo, path: 'app/reminders.js', lines: [4, 4], text: "console.log('sent');", source: 'rules' },
        { kind: 'rule', rule: 'C3', what: 'a print left in', evidence: 'names.js prints every technician', source: 'sonnet' }, { kind: 'file', what: 'names.js was not in the approach', evidence: 'git status' }] } });
    assert.deepEqual(rows, [
      ['Breaks C3: No debugging output left in.', 'What: debugging output: console.log', `File: app/reminders.js, line 4 in ${fx.repo}`, 'Found by: the rule check', "console.log('sent');"],
      ['Breaks C3: No debugging output left in.', 'What: a print left in', 'Evidence: names.js prints every technician', 'Found by: sonnet', null]], 'each broken rule readable: its id and words, where, the very lines');
    assert.equal(await T.js(`return [...document.querySelectorAll('#card table td')].map((c) => c.textContent).includes('names.js was not in the approach')`), true, 'the other differences stay in their table');
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('#card button')].map((b) => b.textContent)`), ['Reject', 'checkAccept']);
    await T.shot('w18-deviation-rules-1600');
    const notes = await pinned({ kind: 'implement', title: 'Build plan version 3', why: 'Nothing is built before you approve the plan',
      exact: { plan_version: 3, areas: [{ change: 'Reminder reads the current technician', why: 'stale copy' }] },
      rule_notes: { card: 'w18x', version: 1, at: fx.at(0), models: ['opus', 'sonnet'], items: [{ kind: 'rule', rule: 'C3', what: 'the plan prints the names to debug', evidence: 'row 1 says "print the names"', source: 'opus' }] } });
    assert.deepEqual(notes, [['Rule C3: No debugging output left in.', 'What: the plan prints the names to debug', 'Evidence: row 1 says "print the names"', 'Found by: opus', null]]);
    assert.deepEqual(await T.js(`return [document.querySelector('#card .ap-notes > .section-label').textContent, document.querySelector('#card .ap-notes > .label').textContent, [...document.querySelectorAll('#card .ap-buttons button')].map((b) => b.textContent)]`),
      ['Rule notes', 'Checked against your notepads; never blocks', ['Approve', 'Change', 'Reject']], 'the notes are shown under one short help line, and the card is answered as always');
    assert.ok((await T.js(`return document.querySelector('#card .ap-notes > .label').textContent`)).split(/\s+/).length <= 8, 'the rule notes\' help line is at most 8 words');
    await T.shot('w18-rule-notes-1600');
    await T.js(`refreshState(true); return 1`);
  });
};
