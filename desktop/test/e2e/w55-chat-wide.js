const assert = require('node:assert/strict');

module.exports = (step, T) => {
  const press = async (sel, what) => {
    const [x, y, ok] = await T.js(`const e = document.querySelector(${JSON.stringify(sel)}), r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      return [Math.round(x), Math.round(y), r.width > 0 && e.contains(document.elementFromPoint(x, y))]`);
    assert.equal(ok, true, `${what}: on screen and not covered`);
    T.mouseClick(x, y);
  };
  const PANEL = '[aria-label="Notifications"][role=region]';

  step('W55 the chat reads wide: its column grows with the window, 24px from each side on a narrow one, never past 1400px; Settings keeps its 800px page', async () => {
    await T.closeStart();
    await T.js(`showChat()`);
    const was = T.win.getContentSize(), widths = {};
    for (const [w, h] of [[1100, 800], [1600, 1000], [2400, 1200]]) {
      await T.size(w, h);
      widths[w] = await T.js(`const c = document.querySelector('#chat'), s = getComputedStyle(c), box = document.querySelector('#composer').getBoundingClientRect();
        return [Math.round(c.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight)), Math.round(c.clientWidth), Math.round(box.width)]`);
      await T.shot(`w55-chat-${w}`);
    }
    await T.size(...was);
    const [n, m, b] = [widths[1100], widths[1600], widths[2400]];
    assert.ok(n[0] >= n[1] - 2 * 24 - 8 - 2, `narrow: the messages use all but the side margins (${JSON.stringify(n)})`);
    assert.ok(m[0] > 800 && m[0] >= m[1] * 0.9, `wide: past the old 800px, about the whole width (${JSON.stringify(m)})`);
    assert.ok(b[0] <= 1400 && b[0] > m[0], `very wide: grows, up to 1400px (${JSON.stringify(b)})`);
    assert.ok(Math.abs(m[2] - m[0]) <= 10, `the message box as wide as the messages (${JSON.stringify(m)})`);
  });

  step('W55 a chat message while the chat is on screen raises no notification, even with the side bar on another part; the down arrow of a notification group opens it and the panel stays', async () => {
    await T.js(`document.hasFocus = () => true; Object.defineProperty(document, 'hidden', { get: () => false, configurable: true }); showChat()`);
    await T.openTab('code');
    await T.until('the chat on screen, the side bar on Files', `chatShown() && S.layout.activity === 'code' && S.layout.sideOpen`);
    const before = await T.js(`return [S.unread || 0, document.querySelector('#sb-messages').getAttribute('aria-label')]`);
    await T.js(`newMessages([{ type: 'note', from: 'coordinator', title: 'W55 note', text: 'seen already' }])`);
    await T.sleep(300);
    assert.deepEqual(await T.js(`return [S.unread || 0, document.querySelector('#sb-messages').getAttribute('aria-label'), !!document.querySelector('[data-notice-pop]')]`), [...before, false], 'no count, no pop-up');

    await T.js(`for (const n of [1, 2]) Statusbar.remember({ source: 'w55', icon: 'forum', title: 'Plan replied', text: 'Lint after the build step: not all checked ' + n }); document.querySelector('[data-notice-pop]')?.remove()`);
    await press('#sb-messages', 'the bell');
    await T.until('the panel', `!!document.querySelector('${PANEL}')?.checkVisibility()`);
    assert.equal(await T.js(`return !!document.querySelector('${PANEL} [aria-label="Notification settings"]')`), false, 'no settings gear in the panel');
    await press(`${PANEL} [aria-label="Show each of them"]`, 'the down arrow');
    await T.until('the group open, the panel still there', `!!document.querySelector('${PANEL} [aria-label="Fold them"]') && document.querySelector('${PANEL}').checkVisibility()`);
    await T.sleep(200);
    assert.equal(await T.js(`return !!document.querySelector('${PANEL}')?.checkVisibility() && document.querySelector('${PANEL}').contains(document.activeElement)`), true, 'it stays open, the keys on the arrow');
    await T.shot('w55-notice-open');
    await press(`${PANEL} [data-variant="tonal"]`, 'Clear all');
    await press('#sb-messages', 'the bell again');
    await T.until('the panel closed', `!document.querySelector('${PANEL}')?.checkVisibility()`);
    await T.js(`status('')`);
  });

  step('W55 a terminal in the editor is renamed from its tab: Rename in its right-click menu, or a double click', async () => {
    await T.js(`if (!S.layout.panelOpen) Panel.toggle(true)`);
    await T.click('#panel-add');
    await T.until('a terminal in the panel', `Panel.shown()?.startsWith('term:')`, 15000);
    const name = await T.js(`return Panel.shown().slice('term:'.length)`);
    await T.js(`shellToEditor(${JSON.stringify(name)}, S.layout.focus, Infinity)`);
    const tab = `#doc-head [data-key="shell:${name}"]`;
    await T.until('its editor tab', `!!document.querySelector('${tab}')`);
    await T.js(`const t = document.querySelector('${tab}'), r = t.getBoundingClientRect(); t.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 10, clientY: r.top + 10 }))`);
    await T.until('Rename in its menu', `[...document.querySelectorAll('[role=menu] [role=menuitem]')].some((m) => m.textContent.startsWith('Rename'))`);
    await T.js(`[...document.querySelectorAll('[role=menu] [role=menuitem]')].find((m) => m.textContent.startsWith('Rename')).click()`);
    await T.until('the rename box', `!!document.querySelector('dialog[open] input')`);
    await T.js(`const i = document.querySelector('dialog[open] input'); i.value = 'Build watch'; i.dispatchEvent(new InputEvent('input', { bubbles: true })); [...document.querySelectorAll('dialog[open] button')].find((b) => b.textContent.trim() === 'Rename').click()`);
    await T.until('the tab named so', `document.querySelector('${tab} [data-part=label]')?.textContent === 'Build watch'`);
    await T.js(`document.querySelector('${tab}').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
    await T.until('a double click asks for a name too', `!!document.querySelector('dialog[open] input')`);
    assert.equal(await T.js(`return document.querySelector('dialog[open] input').value`), 'Build watch');
    await T.js(`[...document.querySelectorAll('dialog[open] button')].find((b) => /cancel/i.test(b.textContent)).click()`);
    await T.js(`closeTab('shell:${name}', Layout.groupOf(S.layout, 'shell:${name}').id); Panel.toggle(false)`);
  });

  step('W55 a new terminal after one closed from an editor tab gets its own id and shows its own text, not a blank', async () => {
    const { fx, fs, path } = T, on = `document.querySelector('#panel-tabs .panel-tab.on')?.dataset.panel`;
    fs.writeFileSync(path.join(fx.hcDir, 'attach.txt'), 'A PLAIN SHELL\r\n');
    await T.js('Panel.toggle(true)');
    await T.click('#panel-add');
    await T.until('a terminal in the panel', `${on}?.startsWith('term:')`, 15000);
    const name = await T.js(`return Panel.shown().slice('term:'.length)`), frames = `[...document.querySelectorAll('iframe[data-term="${name}"]')]`;
    await T.until('it is live in the panel', `S.terms.get('${name}')?.live`, 8000);
    await T.js(`shellToEditor(${JSON.stringify(name)}, S.layout.focus, Infinity)`);
    await T.until('its editor tab, live', `S.terms.get('${name}')?.live`, 8000);
    await T.js(`closeTab('shell:${name}', Layout.groupOf(S.layout, 'shell:${name}').id); Panel.toggle(true)`);
    await T.until('closed', `!Layout.groupOf(S.layout, 'shell:${name}')`);
    await T.until('its page gone with it', `${frames}.length === 0`);
    await T.click('#panel-add');
    await T.until('a new terminal in the panel', `${on}?.startsWith('term:terminal-') && ${on} !== 'term:${name}'`, 8000);
    const again = await T.js(`return Panel.shown().slice('term:'.length)`), page = `[...document.querySelectorAll('iframe[data-term="${again}"]')]`;
    await T.until('one page for it, showing its text', `${page}.length === 1 && !${page}[0].hidden && ${page}[0].getBoundingClientRect().height > 50 && (${page}[0].contentWindow.termText?.() || '').includes('A PLAIN SHELL')`, 8000);
    await T.shot('w55-terminal-again');
    await T.js(`closeShell('${again}'); Panel.toggle(false)`);
    fs.rmSync(path.join(fx.hcDir, 'attach.txt'));
  });

  step('W55 a terminal moved to another screen and back shows its text; two terminals in one screen keep their pages when switched', async () => {
    const { fx, fs, path } = T;
    fs.writeFileSync(path.join(fx.hcDir, 'attach.txt'), 'A MOVED SHELL\r\n');
    const open = async () => {
      const was = await T.js('return Panel.shown()');
      await T.js('Panel.toggle(true)');
      await T.click('#panel-add');
      await T.until('a new terminal', `(Panel.shown() || '').startsWith('term:terminal-') && Panel.shown() !== ${JSON.stringify(was)}`, 15000);
      const n = await T.js(`return Panel.shown().slice('term:'.length)`);
      await T.until('live', `S.terms.get('${n}')?.live`, 8000);
      return n;
    };
    const drawn = (n) => `(() => { const f = [...document.querySelectorAll('iframe[data-term="${n}"]')].find((x) => x.getClientRects().length), r = f?.getBoundingClientRect();
      return !!r && r.width > 50 && r.height > 50 && (f.contentWindow.termText?.() || '').includes('A MOVED SHELL'); })()`;
    const a = await open(), b = await open(), key = `shell:${a}`;
    await T.js(`shellToEditor('${a}', S.layout.focus, Infinity)`);
    await T.until('A in the editor', drawn(a), 8000);
    const first = await T.js(`return Layout.groupOf(S.layout, '${key}').id`);
    await T.js(`splitTab('${first}', '${key}', 'right', { moveIt: true })`);
    await T.until('A split to the right', `Layout.groupOf(S.layout, '${key}').id !== '${first}' && ${drawn(a)}`, 8000);
    await T.js(`setLayout(Layout.move(S.layout, '${key}', Layout.groupOf(S.layout, '${key}').id, '${first}', Infinity))`);
    await T.until('A back in the screen it was first drawn in, drawn again, not blank', `Layout.groupOf(S.layout, '${key}').id === '${first}' && ${drawn(a)}`, 8000);
    await T.js(`shellToEditor('${b}', '${first}', Infinity)`);
    await T.until('B beside it, shown', drawn(b), 8000);
    await T.js(`document.querySelector('iframe[data-term="${a}"]').contentWindow.w55 = 'kept'`);
    await T.js(`showTab('${key}', '${first}')`);
    await T.until('A shown again', drawn(a), 8000);
    assert.equal(await T.js(`return document.querySelector('iframe[data-term="${a}"]').contentWindow.w55`), 'kept', 'switching tabs keeps the terminal page: no reload');
    await T.js(`showTab('shell:${b}', '${first}')`);
    await T.until('B shown again', drawn(b), 8000);
    await T.shot('w55-terminal-moved');
    for (const n of [a, b]) await T.js(`closeTab('shell:${n}', Layout.groupOf(S.layout, 'shell:${n}').id)`);
    fs.rmSync(path.join(fx.hcDir, 'attach.txt'));
  });

  step('W55 on load, terminals that were open come back with their names and places; sessions not running resume unless the user stopped them', async () => {
    const { fx, fs, path } = T, dead = (x) => `terminal-${x}0000000-0000-4000-8000-000000000000`, [ed, pn] = [dead('a'), dead('b')];
    await T.js(`prefs.shellNames = { ...prefs.shellNames, [shellKey('${ed}')]: 'claude', [shellKey('${pn}')]: 'server' }; setLayout(Layout.open(S.layout, shellTab('${ed}'), { group: S.layout.focus }))`);
    await T.js(`shellsBack = null; return syncShells()`);
    await T.until('the editor one reopened in its place under its name; the panel one in the panel', `!Layout.groupOf(S.layout, 'shell:${ed}') && S.layout.groups.some((g) => g.tabs.some((t) => t.kind === 'shell' && shellTitle(t.name) === 'claude'))
      && [...document.querySelectorAll('#panel-tabs .panel-name')].some((x) => x.textContent === 'server')`, 15000);
    const names = await T.js(`return [...S.layout.groups.flatMap((g) => g.tabs).filter((t) => t.kind === 'shell').map((t) => t.name), ...shellTabs().map(shellName)]`);
    assert.ok(names.every((n) => n !== ed && n !== pn && /^terminal-[0-9a-f-]{36}$/.test(n)), 'new shells, new ids');
    for (const n of names) await T.js(`closeShell('${n}')`);

    const log = path.join(fx.root, 'back.log'), fake = path.join(fx.root, 'fake-back.sh'), sf = path.join(fx.hcDir, 'states.json'), was = fs.readFileSync(sf, 'utf8');
    fs.writeFileSync(fake, `#!/bin/sh\necho "$@" >> ${log}\n`, { mode: 0o755 });
    process.env.AI_SLOTH_CLI = fake;
    fs.writeFileSync(sf, JSON.stringify({ ...JSON.parse(was), coordinator: undefined }));
    assert.deepEqual(await T.js(`return window.sloth.sessionsBack()`), { ok: true, back: ['coordinator'] }, 'a session that is not running comes back');
    assert.equal(fs.readFileSync(log, 'utf8'), `resume ${fx.issue} coordinator\n`, 'by the usual resume, with its history');
    await T.js(`return window.sloth.stopSession('coordinator')`);
    assert.deepEqual(await T.js(`return window.sloth.sessionsBack()`), { ok: true, back: [] }, 'one the user stopped stays stopped');
    await T.js(`return window.sloth.restartSession('coordinator', null)`);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(fx.g, 'stopped.json'), 'utf8')), [], 'resumed by hand, it is no longer held');
    delete process.env.AI_SLOTH_CLI;
    fs.writeFileSync(sf, was);
  });

  step('W55 a doc with long tables shows each table whole, one under the other, none squeezed', async () => {
    const rows = (n) => Array.from({ length: n }, (_, i) => `| row ${i} | value ${i} |`).join('\n');
    const text = ['# Tables', ...[30, 25, 20].map((n) => `| Name | Value |\n|---|---|\n${rows(n)}`)].join('\n\n'), page = '.view-taskdoc .fv-md';
    const group = T.path.join(T.fx.g, 'group.json');
    T.fs.writeFileSync(group, JSON.stringify({ ...JSON.parse(T.fs.readFileSync(group, 'utf8')), front: 'ai_sloth' }));
    const { slug } = JSON.parse(T.tool('coordinator', 'add_doc', { title: 'W55 tables', text, summary: 'Long tables' }).text);
    await T.openTab('notes');
    await T.until('listed', `!!document.querySelector('#grp-taskdocs [data-id="${slug}"]')`, 15000);
    await T.click(`#grp-taskdocs [data-id="${slug}"]`);
    await T.until('three tables', `document.querySelectorAll('${page} table').length === 3`, 15000);
    const boxes = await T.js(`return [...document.querySelectorAll('${page} > *')].map((e) => { const r = e.getBoundingClientRect(); return [e.className, Math.round(r.top), Math.round(r.bottom), e.scrollHeight - e.clientHeight]; })`);
    await T.shot('w55-doc-tables');
    assert.equal(boxes.filter((b) => b[0] === 'table-scroll').length, 3);
    for (const [i, b] of boxes.entries()) {
      assert.ok(b[3] <= 1, `part ${i} whole, nothing hidden inside it: ${JSON.stringify(b)}`);
      if (i) assert.ok(b[1] >= boxes[i - 1][2], `part ${i} under the one before: ${JSON.stringify([boxes[i - 1], b])}`);
    }
  });

  step('W55 selecting in the editor leaves the clipboard alone, so a copied word can replace a selection; selecting in a doc still copies', async () => {
    const { clipboard } = require('electron'), { fx, fs, path } = T;
    fs.writeFileSync(path.join(fx.repo, 'w55-paste.txt'), 'alpha beta gamma\n');
    await clipboard.writeText('KEPT');
    await T.openTab('code');
    await T.until('listed', `!!document.querySelector('#grp-files .ft-file[data-path="w55-paste.txt"]')`, 10000);
    await T.click('#grp-files .ft-file[data-path="w55-paste.txt"]');
    await T.until('in the editor', `D.code?.getModel()?.uri.path === '/w55-paste.txt' && !!document.querySelector('#view-file .view-line')`, 10000);
    const clip = async (want) => { for (let i = 0; i < 20 && (await clipboard.readText()) !== want; i++) await T.sleep(50); return clipboard.readText(); };
    assert.equal(await T.js(`D.code.focus(); D.code.setSelection(new monaco.Range(1, 7, 1, 11)); document.querySelector('#view-file .view-line').dispatchEvent(new MouseEvent('mouseup', { bubbles: true })); return String(getSelection())`), 'beta');
    assert.equal(await clip('beta'), 'KEPT', 'a selection in the editor is not copied');
    await T.js(`D.code.focus(); D.code.setSelection(new monaco.Range(1, 7, 1, 11)); D.code.trigger('keyboard', 'paste', { text: 'KEPT' })`);
    assert.equal(await T.js(`return D.code.getModel().getLinesContent()[0]`), 'alpha KEPT gamma', 'the paste replaces the selection');
    await T.js(`D.code.getModel().setValue('alpha beta gamma\\n'); closeTab('file:w55-paste.txt', S.layout.focus)`);
    await T.sleep(200);
    if (await T.js(`return !!document.querySelector('dialog[open]')`)) await T.js(`[...document.querySelectorAll('dialog[open] button')].find((b) => b.textContent.trim() === "Don't save").click()`);
    await T.js(`showChat(); document.activeElement.blur()`);
    await T.until('the chat on screen', `chatShown() && !document.querySelector('dialog[open]') && document.querySelector('#chat').getClientRects().length > 0`);
    await T.js(`const p = document.querySelector('#chat').appendChild(document.createElement('p')); p.textContent = 'W55 chat words';
      getSelection().selectAllChildren(p); p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })); p.remove()`);
    assert.equal(await clip('W55 chat words'), 'W55 chat words', 'in the chat a selection still copies');
    fs.rmSync(path.join(fx.repo, 'w55-paste.txt'));
  });

  step('W55 panel terminals reorder by dragging, the order kept; an editor terminal dragged onto the panel tabs goes back to the panel, still live; a file cannot', async () => {
    const open = async () => {
      const was = await T.js('return Panel.shown()');
      await T.js('Panel.toggle(true)');
      await T.click('#panel-add');
      await T.until('a new terminal', `(Panel.shown() || '').startsWith('term:terminal-') && Panel.shown() !== ${JSON.stringify(was)}`, 15000);
      return T.js(`return Panel.shown().slice('term:'.length)`);
    };
    const order = () => T.js('return shellTabs().map(shellName)'), screen = T.path.join(T.fx.hcDir, 'attach.txt');
    T.fs.writeFileSync(screen, 'A DRAGGED SHELL\r\n');
    const drop = (drag, on) => T.js(`D.drag = ${drag}; const t = document.querySelector('#panel-tabs [data-panel="term:${on}"]'), r = t.getBoundingClientRect(), o = { bubbles: true, cancelable: true, clientX: r.left + 2, clientY: r.top + 5 };
      t.dispatchEvent(new DragEvent('dragover', o)); const marked = t.classList.contains('drop-before'); t.dispatchEvent(new DragEvent('drop', o)); return marked`);
    const a = await open(), b = await open(), c = await open();
    assert.deepEqual(await order(), [a, b, c]);
    assert.equal(await drop(`{ shell: '${c}' }`, a), true, 'a drop marker before the tab under the mouse');
    await T.until('C first', `JSON.stringify(shellTabs().map(shellName)) === '${JSON.stringify([c, a, b])}'`);
    assert.equal(await T.js(`return prefs.shellOrder[shellKey('${c}')]`), 0, 'the order is saved');
    await T.js(`shellToEditor('${b}', S.layout.focus, Infinity)`);
    await T.until('B in the editor', `!!Layout.groupOf(S.layout, 'shell:${b}') && !Panel.has('term:${b}')`);
    await drop(`{ key: 'shell:${b}', from: S.layout.focus }`, a);
    await T.until('B back in the panel before A, out of the editor', `!Layout.groupOf(S.layout, 'shell:${b}') && JSON.stringify(shellTabs().map(shellName)) === '${JSON.stringify([c, b, a])}'`);
    await T.until('B live in the panel, its text shown', `Panel.shown() === 'term:${b}' && S.terms.get('${b}')?.live && (frameOf('${b}').contentWindow.termText?.() || '').includes('A DRAGGED SHELL')`, 8000);
    assert.ok((await T.js('return window.sloth.shells.list()')).includes(b), 'B was not ended');
    await T.shot('w55-panel-drag');
    await T.js(`D.drag = { key: 'file:README.md', from: S.layout.focus }; const t = document.querySelector('#panel-tabs [data-panel="term:${a}"]'); const e = new DragEvent('dragover', { bubbles: true, cancelable: true }); t.dispatchEvent(e); window.w55 = e.defaultPrevented; endDrag()`);
    assert.equal(await T.js('return window.w55'), false, 'a file is not taken by the panel');
    for (const n of [a, b, c]) await T.js(`closeShell('${n}')`);
    await T.js('Panel.toggle(false)');
    T.fs.rmSync(screen);
  });

  step('W55 the chat\'s tune button changes the session\'s model or effort: it restarts with its history; the start page has an Effort picker per step', async () => {
    const { fx, fs, path } = T, log = path.join(fx.root, 'tune.log'), fake = path.join(fx.root, 'fake-tune.sh');
    fs.writeFileSync(fake, `#!/bin/sh\necho "$@|$CLAUDE_GROUP_MODEL_COORDINATOR|$CLAUDE_GROUP_EFFORT_COORDINATOR" >> ${log}\n`, { mode: 0o755 });
    process.env.AI_SLOTH_CLI = fake;
    try {
      await T.until('the team read', `!!S.team?.team?.coordinator`, 10000);
      await T.js(`showChat(); S.team.team.coordinator ={ ...S.team.team.coordinator, model: 'opus · high', state: 'idle' }`);
      await press('#chat-tune', 'the tune button by +');
      const items = `[...document.querySelectorAll('[role=menu] [role^=menuitem]')]`;
      await T.until('the menu: Model and Effort, each saying what it is now', `${items}.map((b) => b.textContent).join('|').includes('Model: Opus') && ${items}.some((b) => b.textContent.includes('Effort: High'))`);
      await T.shot('w55-chat-tune');
      await T.js(`${items}.find((b) => b.textContent.includes('Effort:')).click()`);
      await T.until('the efforts, High checked', `${items}.some((b) => b.getAttribute('aria-checked') === 'true' && b.textContent.startsWith('High'))`);
      await T.js(`${items}.find((b) => b.textContent.startsWith('Max')).click()`);
      for (let i = 0; i < 50 && !fs.existsSync(log); i++) await T.sleep(100);
      assert.equal(fs.readFileSync(log, 'utf8'), `resume ${fx.issue} coordinator||max\n`, 'restarted with its history, on the new effort, the model kept');
      await T.js(`Tabs.open({ kind: 'start', key: 'start' })`);
      await T.until('the start page', `!!document.querySelector('#start-body [data-kind]')`);
      await T.js(`document.querySelector('#start-body [data-kind="feature"]').click()`);
      await T.js(`document.querySelector('#start-body [data-size="journey"]').click()`);
      await T.until('the steps', `!!document.querySelector('#start-advanced')`, 8000);
      await T.click('#start-advanced');
      await T.until('an Effort picker beside each Model picker', `document.querySelectorAll('#start-body [aria-label^="Effort for"]').length > 0 && document.querySelectorAll('#start-body [aria-label^="Effort for"]').length === document.querySelectorAll('#start-body [aria-label^="Model for"]').length`);
      await T.shot('w55-start-effort');
      await T.js(`Tabs.close('start', Layout.groupOf(S.layout, 'start').id)`);
    } finally {
      delete process.env.AI_SLOTH_CLI;
      fs.rmSync(log, { force: true });
    }
    assert.equal(await T.js(`Tabs.open({ kind: 'start', key: 'start' }); return document.querySelector('#start-body').textContent.includes('null')`), false, 'no stray "null" on the start page');
    await T.js(`Tabs.close('start', Layout.groupOf(S.layout, 'start').id)`);
  });

  step('W55 a file dragged from Files onto the tab row opens as a tab where it is dropped; onto the editor, it opens there', async () => {
    const { fx, fs, path } = T, names = ['w55-drag-a.txt', 'w55-drag-b.txt'];
    for (const n of names) fs.writeFileSync(path.join(fx.repo, n), `${n}\n`);
    await T.openTab('code');
    for (const n of names) await T.until(`${n} listed`, `!!document.querySelector('#grp-files .ft-file[data-path="${n}"]')`, 10000);
    const drag = (file, target, x) => T.js(`const row = document.querySelector('#grp-files .ft-file[data-path="${file}"]'), dt = new DataTransfer(), on = ${target}, r = on.getBoundingClientRect();
      row.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
      const o = { bubbles: true, cancelable: true, dataTransfer: dt, clientX: ${x}, clientY: r.top + r.height / 2 }, over = new DragEvent('dragover', o);
      on.dispatchEvent(over); const marked = !!document.querySelector('#doc-head .drop-after, #doc-head .drop-before, .drop-overlay');
      on.dispatchEvent(new DragEvent('drop', o)); row.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: dt })); return [over.defaultPrevented, marked]`);
    assert.deepEqual(await drag(names[0], `document.querySelector('#doc-head .doc-tabs [data-key="chat"]')`, 'r.right - 2'), [true, true], 'the tab row takes a file and marks where it lands');
    await T.until('A opened as a tab right after the chat', `(() => { const k = [...document.querySelectorAll('#doc-head [data-key]')].map((t) => t.dataset.key); return k[k.indexOf('chat') + 1] === 'file:${names[0]}'; })()`, 8000);
    assert.deepEqual(await drag(names[1], `document.querySelector('.egroup.focus .group-body')`, 'r.left + r.width / 2'), [true, true], 'the editor takes a file and shows where');
    await T.until('B opened in the editor', `!!Layout.groupOf(S.layout, 'file:${names[1]}') && activeTab(S.layout.focus)?.key === 'file:${names[1]}'`, 8000);
    assert.equal(await T.js(`return S.layout.groups.some((g) => [${JSON.stringify(names.map((n) => `file:${n}`))}].flat().includes(g.preview))`), false, 'both open as kept tabs, not temporary ones');
    const groups = await T.js('return S.layout.groups.length');
    await drag(names[0], `document.querySelector('.egroup.focus .group-body')`, 'r.left + r.width * 0.75');
    await T.until('dropped on the right third: A in a new group on the right', `S.layout.groups.length === ${groups + 1} && Layout.order(S.layout).at(-1) === Layout.groupOf(S.layout, 'file:${names[0]}').id`, 8000);
    await T.shot('w55-file-drag');
    for (const n of names) { await T.js(`closeTab('file:${n}', Layout.groupOf(S.layout, 'file:${n}').id)`); fs.rmSync(path.join(fx.repo, n)); }
  });

  step('W55 a real drag of a file onto an open file opens it as a tab; the open file\'s text is not changed', async () => {
    const { fx, fs, path } = T, dbg = T.wc.debugger, [open, dragged] = ['w55-open.txt', 'w55-dragged.txt'];
    fs.writeFileSync(path.join(fx.repo, open), 'line one\nline two\n');
    fs.writeFileSync(path.join(fx.repo, dragged), 'x\n');
    await T.openTab('code');
    await T.until('listed', `!!document.querySelector('#grp-files .ft-file[data-path="${dragged}"]')`, 10000);
    await T.js(`setLayout(Layout.open(S.layout, fileTab('${open}'), { group: S.layout.focus }))`);
    await T.until('the open file in the editor', `D.code?.getModel()?.uri.path === '/${open}'`, 10000);
    const [sx, sy, bx, by] = await T.js(`const r = document.querySelector('#grp-files .ft-file[data-path="${dragged}"]').getBoundingClientRect(), b = document.querySelector('.egroup.focus .view-file .view-line').getBoundingClientRect();
      return [r.left + 30, r.top + r.height / 2, b.left + 40, b.top + b.height / 2].map(Math.round)`);
    try { dbg.attach('1.3'); } catch {}
    let data = null;
    const got = (_e, m, p) => { if (m === 'Input.dragIntercepted') data = p.data; };
    dbg.on('message', got);
    try {
      await dbg.sendCommand('Input.setInterceptDrags', { enabled: true });
      const mouse = (type, x, y, buttons = 1) => dbg.sendCommand('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: 1 });
      await mouse('mouseMoved', sx, sy, 0);
      await mouse('mousePressed', sx, sy);
      for (let i = 1; i <= 10; i++) await mouse('mouseMoved', sx + (bx - sx) * i / 10, sy + (by - sy) * i / 10);
      for (let i = 0; i < 20 && !data; i++) await T.sleep(50);
      assert.ok(data, 'a real drag started');
      for (const type of ['dragEnter', 'dragOver', 'drop']) await dbg.sendCommand('Input.dispatchDragEvent', { type, x: bx, y: by, data });
      await mouse('mouseReleased', bx, by, 0);
    } finally {
      dbg.removeListener('message', got);
      await dbg.sendCommand('Input.setInterceptDrags', { enabled: false }).catch(() => {});
      dbg.detach();
    }
    await T.until('the dragged file opened as a tab', `!!Layout.groupOf(S.layout, 'file:${dragged}')`, 8000);
    await T.js(`showTab('file:${open}', Layout.groupOf(S.layout, 'file:${open}').id)`);
    await T.until('back on the open file', `D.code?.getModel()?.uri.path === '/${open}'`, 8000);
    assert.equal(await T.js('return D.code.getValue()'), 'line one\nline two\n', 'no path typed into the open file');
    for (const n of [open, dragged]) { await T.js(`closeTab('file:${n}', Layout.groupOf(S.layout, 'file:${n}').id)`); fs.rmSync(path.join(fx.repo, n)); }
  });

  step('W55 with three panes side by side, a file dropped on the third shows there and the panes stay side by side', async () => {
    const { fx, fs, path } = T, names = ['a', 'b', 'c', 'drop'].map((n) => `w55-pane-${n}.txt`);
    for (const n of names) fs.writeFileSync(path.join(fx.repo, n), 'x\n');
    await T.openTab('code');
    await T.until('listed', `!!document.querySelector('#grp-files .ft-file[data-path="${names[3]}"]')`, 10000);
    await T.js(`for (const n of ${JSON.stringify(names.slice(0, 3))}) setLayout(Layout.open(S.layout, fileTab(n), { group: S.layout.focus }))`);
    await T.js(`splitTab(S.layout.focus, 'file:${names[1]}', 'right', { moveIt: true })`);
    await T.js(`splitTab(Layout.groupOf(S.layout, 'file:${names[2]}').id, 'file:${names[2]}', 'right', { moveIt: true, beside: Layout.groupOf(S.layout, 'file:${names[1]}').id })`);
    const third = await T.js(`return Layout.groupOf(S.layout, 'file:${names[2]}').id`);
    await T.js(`const row = document.querySelector('#grp-files .ft-file[data-path="${names[3]}"]'), dt = new DataTransfer(), body = document.querySelector('.egroup[data-group="${third}"] .group-body'), b = body.getBoundingClientRect();
      row.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
      const o = { bubbles: true, cancelable: true, dataTransfer: dt, clientX: b.left + b.width / 2, clientY: b.top + b.height / 2 };
      body.dispatchEvent(new DragEvent('dragover', o)); body.dispatchEvent(new DragEvent('drop', o)); row.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: dt }))`);
    await T.until('in the third pane, shown there', `Layout.groupOf(S.layout, 'file:${names[3]}')?.id === '${third}' && activeTab('${third}')?.key === 'file:${names[3]}'`, 8000);
    assert.deepEqual(await T.js(`return [S.layout.zoom, [...document.querySelectorAll('.egroup')].filter((e) => e.getClientRects().length).length]`), [null, 3], 'not switched to one full-window pane: the three panes stay on screen');
    await T.shot('w55-drop-three-panes');
    for (const n of names) { await T.js(`const g = Layout.groupOf(S.layout, 'file:${n}'); if (g) closeTab('file:${n}', g.id)`); fs.rmSync(path.join(fx.repo, n)); }
  });

  step('W55 many tabs shrink to share the row, like Chrome: equal widths, names cut with "…" but their first letters kept', async () => {
    const { fx, fs, path } = T, names = Array.from({ length: 14 }, (_, i) => `w55-a-rather-long-file-name-${i}.txt`);
    for (const n of names) fs.writeFileSync(path.join(fx.repo, n), 'x\n');
    await T.closeAllTabs();
    await T.size(1100, 800);
    await T.js(`for (const n of ${JSON.stringify(names)}) setLayout(Layout.open(S.layout, fileTab(n), { group: S.layout.focus }))`);
    await T.until('all open', `document.querySelectorAll('#doc-head .doc-tab[data-key^="file:w55-a-"]').length === ${names.length}`, 8000);
    const shown = (n) => T.js(`const t = [...document.querySelectorAll('#doc-head .doc-tab[data-key^="file:w55-a-"]')];
      return t.slice(0, ${n}).map((x) => { const l = x.querySelector('[data-part=label]'); return [Math.round(x.getBoundingClientRect().width), l.clientWidth, l.scrollWidth > l.clientWidth]; })`);
    const all = await shown(names.length);
    await T.shot('w55-tabs-shrink');
    const ws = all.map((x) => x[0]);
    assert.ok(Math.max(...ws) - Math.min(...ws) <= 2, `equal widths: ${ws}`);
    assert.ok(all.every(([, label, cut]) => label >= 24 && cut), `each name cut but its first letters shown: ${JSON.stringify(all)}`);
    for (const n of names.slice(4)) await T.js(`closeTab('file:${n}', Layout.groupOf(S.layout, 'file:${n}').id)`);
    const few = await shown(4);
    assert.ok(few.every(([w, label]) => w > ws[0] && label > all[0][1]), `with fewer tabs, each is wider and shows more of its name: ${JSON.stringify(few)}`);
    for (const n of names.slice(0, 4)) await T.js(`closeTab('file:${n}', Layout.groupOf(S.layout, 'file:${n}').id)`);
    for (const n of names) fs.rmSync(path.join(fx.repo, n));
  });
};
