module.exports = (step, T) => {
  const { assert, fs, path, fx, tool } = T, { windows } = require('../../main.js');
  const NAME = 'w103-drag.txt', BIG = '\u0000\u0001binary';
  const torn = () => [...windows.values()].find((w) => w.torn);
  const inTorn = (code) => torn().win.webContents.executeJavaScript(`(() => { ${code} })()`);
  const tornUntil = async (what, code, ms = 15000) => {
    for (const end = Date.now() + ms; Date.now() < end; await T.sleep(100)) if (torn() && await inTorn(code).catch(() => false)) return;
    throw new Error(`timed out waiting for: ${what}`);
  };
  const reset = () => T.js(`setLayout(Layout.layoutOf({ groups: [{ id: 'g1', tabs: [CHAT_TAB] }] }, { activity: S.layout.activity, sideOpen: true }))`);
  const drag = (row, onto, fx_, fy, end = '') => T.js(`const row = ${row}, to = document.querySelector(${JSON.stringify(onto)}), r = to.getBoundingClientRect(), dt = new DataTransfer();
    row.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 2 }));
    const can = row.draggable;
    row.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
    const at = { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.left + r.width * ${fx_}, clientY: r.top + r.height * ${fy} };
    const over = new DragEvent('dragover', at);
    to.dispatchEvent(over);
    const marked = !!document.querySelector('.drop-overlay, .drop-before, .drop-after');
    to.dispatchEvent(new DragEvent('drop', at)); ${end}
    row.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: dt }));
    return { can, taken: over.defaultPrevented, marked, left: [!!D.drag, document.body.classList.contains('tab-dragging'), !!document.querySelector('.drop-overlay')] }`);
  const GOOD = { can: true, taken: true, marked: true, left: [false, false, false] };
  const groups = `S.layout.groups.map((g) => g.tabs.map((t) => t.kind))`;
  const first = (sel) => `document.querySelector(${JSON.stringify(sel)})`;

  step('W103 a row of every side bar area drags onto the editor\'s edge and opens there in a screen beside, and onto the tab row as a tab', async () => {
    fs.writeFileSync(path.join(fx.repo, NAME), 'needle103\n');
    assert.ok(!tool(T.SESSION, 'add_doc', { title: 'Dragged doc', text: '# Dragged\n' }).error);
    fx.python(['-c', 'import sys; sys.path.insert(0, sys.argv[1]); import db; db.add_decision(sys.argv[2], what="Drag every row", reason="Asked for", by="agent:chat1")', path.join(__dirname, '../../../skill/scripts'), fx.g]);
    await T.js(`refreshTaskDocs(); refreshNotes(); return 1`);
    const areas = [
      ['chat', '#grp-chats [data-chat]', 'session'],
      ['code', `#grp-files .ft-file[data-path="${NAME}"]`, 'file'],
      ['search', '.sr-hit', 'file'],
      ['search', '.sr-file', 'file'],
      ['scm', '.scm-file', 'diff'],
      ['notes', '.group[data-group^="taskdocs"] [data-id]:not([data-id^="dir:"])', 'taskdoc'],
      ['notes', '#grp-notes-words [data-id]', 'dictionary'],
      ['notes', '#grp-notes-decisions [data-id]:not([data-id^="by:"])', 'noteitem'],
      ['rules', '#grp-notepads [data-id="lint"]', 'rules'],
      ['rules', '#grp-notepads [data-id]:not([data-id="lint"])', 'note'],
      ['skills', '.group[data-group^="skills:"] [data-id]', 'skill'],
      ['settings', '#side-settings [data-id]:not([aria-selected="true"])', 'settings'],
    ];
    const none = [];
    for (const [area, row, kind] of areas) {
      await reset();
      if (area === 'settings') await T.js(`return Settings.open('appearance')`); else await T.openTab(area);
      if (area === 'search') await T.js(`SR.q = 'needle103'; return runSearch()`);
      const there = await T.until(`${area}: ${row}`, `!!${first(row)}?.getClientRects().length`, 8000).catch(() => false);
      if (!there) { none.push(`${area}: ${row}`); continue; }
      assert.deepEqual(await drag(first(row), '.egroup .group-body', 0.95, 0.5), GOOD, `${area} ${kind}: the editor's right edge takes the row, marked at once, nothing left over`);
      await T.until(`${kind} in a screen beside`, `JSON.stringify(${groups}) === '[["chat"],["${kind}"]]'`, 8000).catch(async (e) => { throw new Error(`${row}: ${e.message}; now ${JSON.stringify(await T.js(`return ${groups}`))}`); });
      if (kind === 'file') await T.shot(`w103-${area}-beside`);
      await reset();
      if (kind === 'settings') continue;
      assert.deepEqual(await drag(first(row), '#doc-head [data-key="chat"]', 0.1, 0.5), GOOD, `${area} ${kind}: the tab row takes the row`);
      await T.until(`${kind} before the chat's tab`, `JSON.stringify(${groups}) === '[["${kind}","chat"]]'`, 8000);
    }
    console.log(`     no row of this kind in the sample task: ${none.join('; ') || 'none'}`);
    assert.deepEqual(none, [], 'every area was tried');
  });

  step('W103 with the real mouse: a session, a doc and a file are picked up and dropped beside the chat; the file offers its copy to the system', async () => {
    const dbg = T.wc.debugger;
    let data = null;
    const got = (_e, m, p) => { if (m === 'Input.dragIntercepted') data = p.data; };
    const mouse = (type, x, y, buttons = 1) => dbg.sendCommand('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: 1 });
    if (!dbg.isAttached()) dbg.attach('1.3');
    dbg.on('message', got);
    try {
      await dbg.sendCommand('Input.setInterceptDrags', { enabled: true });
      for (const [area, row, kind] of [['chat', '#grp-chats [data-chat]', 'session'], ['notes', '.group[data-group^="taskdocs"] [data-id]:not([data-id^="dir:"])', 'taskdoc'], ['code', `#grp-files .ft-file[data-path="${NAME}"]`, 'file']]) {
        await reset();
        await T.openTab(area);
        await T.until(row, `!!${first(row)}?.getClientRects().length`, 8000);
        await T.sleep(500);
        const [sx, sy, bx, by] = await T.js(`const r = ${first(row)}.getBoundingClientRect(), b = document.querySelector('.egroup .group-body').getBoundingClientRect();
          return [r.left + 60, r.top + r.height / 2, b.right - 20, b.top + b.height / 2].map(Math.round)`);
        data = null;
        await mouse('mouseMoved', sx, sy, 0);
        await mouse('mousePressed', sx, sy);
        for (let i = 1; i <= 10; i++) await mouse('mouseMoved', sx + (bx - sx) * i / 10, sy + (by - sy) * i / 10);
        for (let i = 0; i < 20 && !data; i++) await T.sleep(50);
        assert.ok(data, `${kind}: a real drag started`);
        assert.equal(JSON.stringify(data).includes('/copy/'), kind !== 'session', 'a file or a doc offers its copy, a session has none');
        for (const type of ['dragEnter', 'dragOver', 'drop']) await dbg.sendCommand('Input.dispatchDragEvent', { type, x: bx, y: by, data });
        await mouse('mouseReleased', bx, by, 0);
        await T.until(`${kind} beside the chat`, `JSON.stringify(${groups}) === '[["chat"],["${kind}"]]'`, 8000);
        console.log(`     ${kind}: offered types ${data.items.map((i) => i.mimeType).join(', ')}`);
      }
    } finally {
      dbg.removeListener('message', got);
      await dbg.sendCommand('Input.setInterceptDrags', { enabled: false }).catch(() => {});
      dbg.detach();
    }
  });

  step('W103 a folder, a repository and a secret open no tab, so they do not drag into the editor', async () => {
    assert.deepEqual(await T.js(`return ['#grp-files .ft-dir', '.scm-repo', '#grp-secrets .secret'].map((s) => document.querySelector(s)).filter(Boolean).map((el) => dragOf(el))`).then((r) => r.filter(Boolean)), []);
  });

  step('W103 an open tab\'s row in Open Editors drags like its tab: beside, and out into its own window', async () => {
    await reset();
    await T.openTab('code');
    await T.js(`openFile(${JSON.stringify(NAME)}); setLayout(Layout.keepOpen(S.layout, S.layout.focus, 'file:${NAME}'))`);
    await T.until('its row', `!!document.querySelector('#grp-editors [data-key="file:${NAME}"]')`);
    assert.deepEqual(await drag(`document.querySelector('#grp-editors [data-key="file:${NAME}"]')`, '.egroup .group-body', 0.95, 0.5), GOOD);
    await T.until('moved beside', `JSON.stringify(${groups}) === '[["chat"],["file"]]'`);
  });

  step('W103 a file row carries a copy of the file for other programs, never a move of it; a secret file is not given out; "Save a copy…" writes the same bytes', async () => {
    fs.writeFileSync(path.join(fx.repo, 'w103.bin'), BIG);
    const carried = await T.js(`const row = document.querySelector('#grp-files .ft-file[data-path="${NAME}"]'), dt = new DataTransfer();
      row.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt })); const said = dt.getData('DownloadURL');
      row.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: dt })); return [said, copyUrl('${NAME}')]`);
    assert.equal(carried[0], `application/octet-stream:${NAME}:${carried[1]}`);
    const read = (p) => T.js(`const r = await fetch(copyUrl(${JSON.stringify(p)})); return [r.status, r.ok ? await r.text() : '']`);
    assert.deepEqual(await read('w103.bin'), [200, BIG], 'any kind of file, byte for byte');
    fs.writeFileSync(path.join(fx.repo, 'id_rsa'), 'x');
    assert.deepEqual([(await read('id_rsa'))[0], (await read('../../outside.txt'))[0], (await read(__filename.replaceAll('\\', '/')))[0]], [404, 404, 404], 'a key, or a file outside the task');
    const to = path.join(fx.root, 'w103-saved.txt');
    const saved = new Promise((done) => T.wc.session.once('will-download', (_e, item) => { item.setSavePath(to); item.once('done', (_x, state) => done(state)); }));
    await T.js(`rowItems(document.querySelector('#grp-files .ft-file[data-path="${NAME}"]')).find((x) => x.value === 'save-copy').onClick()`);
    assert.equal(await Promise.race([saved, T.sleep(8000).then(() => 'no download')]), 'completed');
    assert.deepEqual([fs.readFileSync(to, 'utf8'), fs.existsSync(path.join(fx.repo, NAME))], ['needle103\n', true], 'the copy, and the file still in its place');
    for (const n of ['w103.bin', 'id_rsa']) fs.rmSync(path.join(fx.repo, n));
  });

  step('W103 a tab of any kind dragged out opens in its own window and shows its page; the chat opens in a small window and stays in the main one', async () => {
    const out = (key) => T.js(`const t = document.querySelector('#doc-head [data-key=${JSON.stringify(key)}]'), dt = new DataTransfer();
      t.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
      t.dispatchEvent(new DragEvent('dragend', { bubbles: true, screenX: screenX + outerWidth + 240, screenY: screenY + 120, dataTransfer: dt }))`);
    await reset();
    const open = {
      file: `openFile('${NAME}')`, taskdoc: `openDoc(TD.docs.find((d) => d.title === 'Dragged doc').slug)`, dictionary: `Tabs.open(DICTIONARY)`, rules: `openRules()`,
      skill: `openSkill(SK.list.plugins.flatMap((p) => p.skills)[0].full)`, session: `openSession(S.team.chats[0].name)`, settings: `return Settings.open('appearance')`,
      diff: `showDiff({ repo: SC.repos[0].repo, path: (SC.repos[0].files[0] || SC.repos[0].staged[0]).path, letter: (SC.repos[0].files[0] || SC.repos[0].staged[0]).letter, stage: 'changes' })`,
    };
    await T.js('return openShell()');
    const terminals = await T.js('return (await api.shells.list()).live');
    assert.equal(terminals.length, 1);
    for (const [kind, code] of Object.entries(open)) {
      await reset();
      await T.js(code);
      const key = await T.until(`${kind} open`, `S.layout.groups.flatMap((g) => g.tabs).find((t) => t.kind === '${kind}')?.key`, 8000);
      await out(key);
      await tornUntil(`${kind}: its page in the new window`, `return S.layout.groups[0].tabs[0]?.kind === '${kind}' && [...document.querySelectorAll('.group-body > :not([hidden])')].some((e) => e.getClientRects().length && (e.innerText.trim().length > 3 || e.querySelector('iframe')))`);
      await T.until(`${kind} left the main window`, `!S.layout.groups.some((g) => g.tabs.some((t) => t.kind === '${kind}'))`);
      if (kind === 'settings') assert.equal(await inTorn('return Settings.page()'), 'appearance', 'the page that was open');
      if (kind === 'session') await tornUntil('the session by its own name', `return document.querySelector('#doc-head [data-key]').innerText.includes(${JSON.stringify(await T.js('return roleName(S.team.chats[0].name)'))})`);
      if (kind === 'diff') await tornUntil('the change itself', `return !!document.querySelector('.group-body .view-line, .group-body .monaco-diff-editor, .group-body [data-line]')`);
      if (kind === 'session') await tornUntil('its screen', `return !document.querySelector('.group-body').innerText.includes('Reading its screen')`);
      await T.sleep(700);
      fs.writeFileSync(path.join(process.env.E2E_SHOTS || path.join(__dirname, '../shots'), `w103-torn-${kind}.png`), (await torn().win.webContents.capturePage()).toPNG());
      torn().win.close();
      await T.until(`${kind}: the small window closed`, () => !torn(), 8000);
    }
    assert.deepEqual(await T.js('return (await api.shells.list()).live'), terminals, 'moving a tab out starts no terminal');
    await T.js(`await closeShell('${terminals[0]}'); return 1`);
    await reset();
    await out('chat');
    const who = await T.js('return S.chatWith'), words = 'said from the small window', sent = path.join(fx.g, 'talk-sent.jsonl'), kept = fs.existsSync(sent) ? fs.readFileSync(sent, 'utf8') : '';
    try {
      await tornUntil('the same session\'s chat, ready to write in', `return S.chatWith === '${who}' && document.querySelector('#page-chat').getClientRects().length > 0 && !msg.disabled && [...document.querySelectorAll('#chat .item')].some((e) => e.getClientRects().length)`);
      await tornUntil('its status card', `const e = document.querySelector('[data-island]'); return !!e && !e.hidden && e.getClientRects().length > 0`);
      assert.equal(await T.js(`return !!Layout.groupOf(S.layout, 'chat') && S.chatWith`), who, 'the main window keeps its chat');
      await inTorn(`msg.value = '${words}'; submit(); return 1`);
      await T.until('the message is sent', () => fs.existsSync(sent) && fs.readFileSync(sent, 'utf8').includes(words), 8000);
      const has = `[...document.querySelectorAll('#chat .item')].some((e) => e.textContent.includes('${words}'))`;
      await tornUntil('it shows in the small window', `return ${has}`);
      await T.until('and in the main one', has, 10000);
      await T.sleep(700);
      fs.writeFileSync(path.join(process.env.E2E_SHOTS || path.join(__dirname, '../shots'), 'w103-torn-chat.png'), (await torn().win.webContents.capturePage()).toPNG());
    } finally {
      torn()?.win.close();
      await T.until('the small chat closed', () => !torn(), 8000);
      fs.writeFileSync(sent, kept);
    }
    await T.js(`tabMenu(S.layout.focus, 'chat', { target: document.querySelector('#doc-head [data-key="chat"]'), clientX: 200, clientY: 60 }); return 1`);
    await T.until('the tab\'s menu offers it', `[...document.querySelectorAll('[role=menuitem]')].some((e) => e.textContent.includes('Open in a new window') && e.getAttribute('aria-disabled') !== 'true' && !e.disabled)`, 5000);
    T.key('Escape');
  });

  step('W103 half of a grouped tab dragged out opens alone', async () => {
    await reset();
    await T.js(`openFile('${NAME}'); splitTab(S.layout.focus, 'file:${NAME}', 'right', { moveIt: true })`);
    await T.until('grouped', `!!document.querySelector('#doc-head .tab-half[data-key="file:${NAME}"]')`);
    await T.js(`const t = document.querySelector('#doc-head .tab-half[data-key="file:${NAME}"]'), dt = new DataTransfer();
      t.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
      t.dispatchEvent(new DragEvent('dragend', { bubbles: true, screenX: screenX + outerWidth + 240, screenY: screenY + 120, dataTransfer: dt }))`);
    await tornUntil('the file alone', `return S.layout.groups[0].tabs[0]?.kind === 'file'`);
    torn().win.close();
    await T.until('closed', () => !torn(), 8000);
  });

  step('W103 a terminal dragged out keeps running in its own window and comes back to the panel when that window closes', async () => {
    await reset();
    await T.js(`return openShell(null)`);
    const name = await T.until('a terminal', `[...shellTabs().map(shellName), ...shellsIn(S.layout)][0]`, 10000);
    await T.js(`shellToEditor('${name}', S.layout.focus, Infinity)`);
    await T.js(`tearOut(S.layout.focus, 'shell:${name}', { x: 100, y: 100 })`);
    await tornUntil('the terminal in the small window', `return shellsIn(S.layout).join() === '${name}'`);
    await T.sleep(1500);
    assert.deepEqual(await T.js(`return [shellTabs().includes('term:${name}'), shellsIn(S.layout), (await api.shells.list()).here]`), [false, [], []], 'not shown twice');
    assert.deepEqual(await torn().win.webContents.executeJavaScript('api.shells.list().then((l) => l.here)'), [name], 'still running');
    torn().win.close();
    await T.until('back in the panel', `shellTabs().includes('term:${name}')`, 10000);
    await T.js(`return api.shells.close('${name}')`);
    fs.rmSync(path.join(fx.repo, NAME));
  });
};
