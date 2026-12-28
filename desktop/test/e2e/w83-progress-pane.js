const ASK = { question: 'Which name goes in the email when a crew has two technicians?', why: 'The template has room for one name.', choices: ['The lead technician', 'Both names', 'The one on the first stop'], answer: 'one' };
const ASK2 = { question: 'Send a corrected email for the visits already reminded today?', choices: ['Yes, to the 14 customers', 'No'], answer: 'one' };
const SAID = ['Found it: the email takes the first name on the crew', '**Done:** traced the reminder to send.js', '**Now:** writing the plan for the fix', '**Next:** your 2 answers, then I build it',
  'Two questions for you, on the card below.'].join('\n');

module.exports = (step, T) => {
  const { assert, fs, path, fx, tool } = T;
  const ok = (r) => assert.ok(!r.error, r.text);
  const NOTE = `[...document.querySelectorAll('#items .item.note')].find((n) => n.textContent.includes('Found it: the email takes'))`;
  const FORM = `document.querySelector('.answer-form[data-q="' + ${NOTE}?.dataset.q + '"]')`;
  const SHOTS = process.env.PANE_SHOTS;
  const shot = async (name) => { await T.shot(name); if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); fs.writeFileSync(path.join(SHOTS, `${name}.png`), (await T.wc.capturePage()).toPNG()); } };
  const onScreen = (expr) => `(() => { const r = (${expr}).getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; })()`;

  step('W83 a question card in the chat: no amber outline, library radio rows, the note box only after a pick and at most 448 px, "Why?" on the question\'s line only when it has a why, Done Now Next 4 px apart, no pop-up for the open chat', async () => {
    const group = path.join(fx.g, 'group.json');
    fs.writeFileSync(group, JSON.stringify({ ...JSON.parse(fs.readFileSync(group, 'utf8')), front: 'ai_sloth' }));
    await T.closeAllTabs();
    await T.openSession();
    await T.js('await setPane(false); prefs.paneFolded = {}; return 1');
    ok(tool(T.SESSION, 'send_message', { text: SAID, ask: [ASK, ASK2] }));
    await T.until('the question card under the message', `!!${NOTE}?.querySelector('.answer > .answer-form')`, 15000);
    await T.js(`${NOTE}.dataset.q = ${NOTE}.querySelector('.answer-form').dataset.q; ${NOTE}.scrollIntoView({ block: 'end' }); return 1`);
    await T.sleep(400);
    const seen = await T.js(`const n = ${NOTE}, f = ${FORM}, rows = [...f.querySelectorAll('.ask-row')], states = [...n.querySelectorAll('.note-body > p.state')];
      const line = (r) => { const q = r.querySelector('.ask-question').getBoundingClientRect(), w = [...r.querySelectorAll('button')].find((b) => b.textContent.includes('Why?')); return w ? Math.abs(w.getBoundingClientRect().bottom - q.bottom) < 12 : null; };
      return [getComputedStyle(n).outlineStyle, rows.map((r) => r.querySelectorAll('[role=radio].ask-choice').length), rows.map((r) => r.querySelector('.ask-text').hidden), rows.map(line),
        states.slice(1).map((p, i) => Math.round(p.getBoundingClientRect().top - states[i].getBoundingClientRect().bottom)), !!document.querySelector('[data-notice-pop]')]`);
    assert.deepEqual(seen, ['none', [3, 2], [true, true], [true, null], [4, 4], false],
      'no outline; radio rows from the library; note boxes wait for a pick; Why? on question 1\'s line and none on question 2; Done Now Next 4 px apart; no pop-up');
    await T.js(`${FORM}.querySelector('.ask-choice').click(); return 1`);
    const after = await T.js(`const f = ${FORM}, t = f.querySelector('.ask-text'); return [t.hidden, Math.round(t.getBoundingClientRect().width) <= 448, f.querySelector('.ask-send').disabled]`);
    assert.deepEqual(after, [false, true, false], 'a pick shows its note box, at most 448 px wide, and turns Send on');
    await T.js(`${NOTE}.scrollIntoView({ block: 'start' }); return 1`);
    await shot('w83-question-card');
  });

  step('W83 the edge button opens the Progress pane: the question card stays in the thread, one copy only, and the pane has no Needs you; the X closes it', async () => {
    await T.until('the edge handle', `!document.querySelector('#pane-edge').hidden && document.querySelector('#pane-open').getAttribute('aria-label') === 'Open Progress (ctrl+alt+b)'`, 10000);
    assert.ok(await T.js(`return ${onScreen("document.querySelector('#pane-open')")}`), 'the edge handle is on screen');
    const look = () => T.js(`const b = document.querySelector('#pane-open'), r = b.getBoundingClientRect(), main = document.querySelector('#main').getBoundingClientRect();
      return [Math.round(r.width), Math.round(r.height), getComputedStyle(b.querySelector('.icon')).opacity, Math.round(r.right) <= Math.round(main.right), b.dataset.tip]`);
    await T.sleep(400);
    assert.deepEqual(await look(), [6, 64, '0', true, 'Open Progress (ctrl+alt+b)'], 'at rest a 6 × 64 px handle, named Open Progress');
    await shot('w83-pane-closed');
    const [hx, hy] = await T.js(`const r = document.querySelector('#pane-open').getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]`);
    T.wc.sendInputEvent({ type: 'mouseMove', x: hx, y: hy });
    await T.sleep(400);
    assert.deepEqual((await look()).slice(0, 3), [24, 80, '1'], 'the pointer grows it into the 24 × 80 px button with its icon');
    await shot('w83-pane-handle-hovered');
    T.wc.sendInputEvent({ type: 'mouseMove', x: hx - 300, y: hy });
    await T.js(`document.querySelector('#pane-open').focus(); return 1`);
    T.key('Tab', ['shift']);
    T.key('Tab');
    await T.sleep(400);
    assert.deepEqual([...(await look()).slice(0, 3), await T.js(`return document.activeElement.id`)], [24, 80, '1', 'pane-open'], 'keyboard focus grows it too');
    await shot('w83-pane-handle-focused');
    T.key('Enter');
    await T.until('Enter opens the pane', `!document.querySelector('#progress-pane').hidden`, 5000);
    await T.js(`await setPane(false); return 1`);
    await T.click('#pane-open');
    await T.until('the pane with its cards', `!document.querySelector('#progress-pane').hidden && !!document.querySelector('#pane-progress [data-panel-card="work"]')`, 10000);
    const open = await T.js(`const f = ${FORM}; return [f.parentElement.parentElement === ${NOTE}, document.querySelectorAll('.answer-form[data-q="' + f.dataset.q + '"]').length, !!document.querySelector('#progress-pane .answer-form, #needs-you'),
      f.querySelector('.ask-choice[aria-checked="true"]')?.dataset.value, document.querySelector('#pane-edge').hidden, prefs.paneOpen,
      document.querySelector('#progress-pane h2').textContent.startsWith('Progress: '), document.querySelector('#pane-toggle').getAttribute('aria-pressed')]`);
    assert.deepEqual(open, [true, 1, false, ASK.choices[0], true, true, true, 'true'], 'the card stays at its message, one copy, none in the pane, keeps its pick; the edge button goes');
    await T.until('Refresh and the X on screen once the pane has slid in', `${onScreen("document.querySelector('#pane-close')")} && ${onScreen("document.querySelector('#progress-pane [data-progress-refresh]')")}`, 5000);
    await shot('w83-pane-open');
    await T.click('#pane-close');
    await T.until('the pane closed', `document.querySelector('#progress-pane').hidden && !document.querySelector('#pane-edge').hidden`, 5000);
    assert.deepEqual(await T.js(`const f = ${FORM}; return [f.parentElement.parentElement === ${NOTE}, document.querySelectorAll('.answer-form[data-q="' + f.dataset.q + '"]').length, prefs.paneOpen]`),
      [true, 1, false], 'the card is back at its message, one copy, and closed is remembered');
    await T.js('togglePane(); return 1');
    await T.until('ctrl+alt+b\'s command opens it again', `!document.querySelector('#progress-pane').hidden`, 5000);
  });

  step('W83 with the pane open and closed: the Sessions list shows the session, its terminal opens from its board card, and its Progress opens from the board card, the edge button and the title bar', async () => {
    const row = `document.querySelector('#grp-chats [data-chat="${T.SESSION}"]')`;
    try {
      for (const open of [true, false]) {
        await T.js(`await setPane(${open}); return 1`);
        assert.ok(await T.js(`return !!${row} && ${onScreen(row)}`), `the Sessions list shows the session, pane ${open ? 'open' : 'closed'}`);
        await T.click('#chat-board');
        await T.until('the Sessions board', `!!document.querySelector('[data-session-terminal="${T.SESSION}"]')`, 10000);
        await T.click(`[data-session-terminal="${T.SESSION}"]`);
        await T.until('the session\'s terminal tab', `!!Layout.groupOf(S.layout, sessionTab('${T.SESSION}').key)`, 10000);
        await T.js(`hideSession('${T.SESSION}'); return 1`);
        await T.click('#chat-board');
        await T.until('the Sessions board again', `!!document.querySelector('[data-session-progress="${T.SESSION}"]')`, 10000);
        await T.click(`[data-session-progress="${T.SESSION}"]`);
        await T.until('the Progress pane from the board card', `S.chatWith === '${T.SESSION}' && !document.querySelector('#progress-pane').hidden`, 10000);
        await T.js(`await setPane(false); return 1`);
        await T.click('#pane-toggle');
        await T.until('the Progress pane from the title bar', `!document.querySelector('#progress-pane').hidden`, 5000);
        await T.js(`await setPane(false); return 1`);
        await T.click('#pane-open');
        await T.until('the Progress pane from the edge button', `!document.querySelector('#progress-pane').hidden`, 5000);
        const g = await T.js(`return Layout.groupOf(S.layout, 'sessions')?.id || null`);
        if (g) await T.js(`await closeTab('sessions', '${g}'); return 1`);
      }
    } finally { await T.js('await setPane(false); return 1'); }
  });

  step('W83 Progress opened again while it still slides shut stays open', async () => {
    try {
      for (const again of ['setPane(true)', 'togglePane()']) {
        await T.js(`await setPane(true); const shutting = setPane(false); await ${again}; await shutting; return 1`);
        await T.sleep(600);
        assert.deepEqual(await T.js(`const p = document.querySelector('#progress-pane'), r = p.getBoundingClientRect(); return [p.hidden, prefs.paneOpen, r.right <= innerWidth]`), [false, true, true], `${again}: open, and wholly on screen`);
      }
    } finally { await T.js('await setPane(false); return 1'); }
  });

  step('W83 each pane card folds to its title and a count, and the fold is remembered through a repaint', async () => {
    const scripts = path.join(process.env.CLAUDE_GROUP_SKILL || path.join(__dirname, '../../../skill'), 'scripts');
    const py = (code) => fx.python(['-c', `import sys; sys.path.insert(0, sys.argv[1]); g = sys.argv[2]\nimport db\n${code}`, scripts, fx.g]).trim();
    const item = py(`print(db.add_progress(g, kind='slice', title='W83 reminder reads the assigned technician', state='done', session='${T.SESSION}'))`);
    try {
      await T.js('showChat(); await setPane(true); return 1');
      await T.until('the goal and work cards', `!!document.querySelector('#pane-progress [data-panel-card="goal"] [data-fold]') && !!document.querySelector('#pane-progress [data-panel-card="work"] [data-fold]')`, 10000);
      await T.js(`document.querySelector('#pane-progress [data-panel-card="goal"] [data-fold]').click(); document.querySelector('#pane-progress [data-panel-card="work"] [data-fold]').click(); return 1`);
      assert.deepEqual(await T.js('return [prefs.paneFolded.goal, prefs.paneFolded.work, !!prefs.paneFolded.decisions]'), [true, true, false], 'the folds are saved');
      await T.js('paintPane(true); return 1');
      await T.until('the repaint', `!!document.querySelector('#pane-progress [data-panel-card="work"]') && !document.querySelector('#pane-progress [data-panel-card="work"] [data-fold-count]').hidden && document.querySelector('#pane-progress [data-panel-card="work"] [data-fold-count]').textContent.includes(' of ')`, 10000);
      const folded = await T.js(`const c = (id) => document.querySelector('#pane-progress [data-panel-card="' + id + '"]');
        return [c('goal').lastElementChild.hidden, c('work').lastElementChild.hidden, c('work').querySelector('[data-fold-count]').textContent.includes(' of '), c('work').querySelector('[data-fold]').getAttribute('aria-expanded')]`);
      assert.deepEqual(folded, [true, true, true, 'false'], 'folded cards show the title and a count');
      const [w, h] = T.win.getContentSize();
      try {
        for (const width of [1400, 1000]) {
          await T.size(width, h);
          assert.ok(await T.js(`const p = document.querySelector('#progress-pane').getBoundingClientRect(), c = document.querySelector('#chat').getBoundingClientRect(); return p.right <= innerWidth + 1 && c.width >= 300`), `the pane fits and the chat keeps its width at ${width}`);
          await shot(`w83-pane-${width}`);
        }
        await T.js('await setPane(false); return 1');
        for (const width of [1400, 1000]) { await T.size(width, h); await shot(`w83-closed-${width}`); }
      } finally { await T.size(w, h); }
    } finally {
      py(`c = db.task_db(g)\nc.execute("DELETE FROM progress WHERE id = ?", ('${item}',))\nc.commit()`);
      await T.js('await setPane(false); prefs.paneFolded = {}; savePrefs(); return 1');
    }
  });
};
