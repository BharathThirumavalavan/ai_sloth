const { defaultShell } = require('../../systems');

module.exports = (step, T) => {
  const { fx, assert, fs, path } = T;
  const attach = (text) => fs.writeFileSync(path.join(fx.hcDir, 'attach.txt'), text);
  const rows = `(document.querySelector('#peek-term')?.contentWindow.termText?.() || '')`;
  const ctrlJ = async () => { await T.js('msg.focus()'); T.key('j', ['control']); };
  const tabOf = (role) => `#doc-head [data-key="session:${role}"]`;
  const UUID = /^terminal-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
  const newShell = async (but = '') => {
    await T.click('#panel-add');
    await T.until('a new terminal in the panel', `(Panel.shown() || '').startsWith('term:terminal-') && Panel.shown() !== 'term:${but}'`, 15000);
    const name = await T.js(`return Panel.shown().slice('term:'.length)`);
    assert.match(name, UUID, 'a new terminal is named by a unique id');
    return name;
  };
  const frameOf = (name) => `document.querySelector('iframe[data-term="${name}"]')`, textOf = (name) => `(${frameOf(name)}?.contentWindow.termText?.() || '')`;

  const S1 = T.SESSION, S2 = 'chat2', open = (role) => T.js(`showPeek(${JSON.stringify(role)})`);
  const chatOf = (role) => `S.team?.chats?.find((c) => c.name === ${JSON.stringify(role)})`;

  step('W14 ctrl+j opens and shuts the panel, which holds no session; a session\'s live terminal opens as a tab in the chat\'s group, filling the window; what is typed there goes to that session only', async () => {
    await T.until('the session listed', `!!${chatOf(S1)}`, 15000);
    await T.js('if (S.layout.panelOpen) Panel.toggle(false)');
    await ctrlJ();
    await T.until('ctrl+j opens the panel', `!document.querySelector('#panel').hidden && document.querySelector('#panel-toggle').getAttribute('aria-pressed') === 'true'`);
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('#panel-tabs .panel-tab')].map((t) => t.dataset.panel).filter((id) => !id.startsWith('term:') && id !== 'problems')`), [], 'no session in the panel');
    await ctrlJ();
    await T.until('ctrl+j shuts it', `document.querySelector('#panel').hidden && !S.layout.panelOpen`);

    attach('TERMINAL OF THE BUILDER\r\nthe run log is at https://example.com/run/77 now\r\n');
    await T.openTab('chat');
    await open(S1);
    await T.until('the session\'s live terminal on its tab', `!!document.querySelector('${tabOf(S1)}[aria-selected="true"]') && document.querySelector('#view-peek').classList.contains('term-live') && ${rows}.includes('TERMINAL OF THE BUILDER')`, 15000);
    assert.deepEqual(await T.js(`return [document.querySelector('${tabOf(S1)} [data-part=label]').textContent, document.querySelector('#peek-term').closest('#page-session') !== null,
      document.querySelector('#view-chat').getClientRects().length > 0, document.querySelector('#panel').hidden, document.querySelectorAll('.egroup').length]`),
    ['Build', true, false, true, 1], 'its tab named Build in the chat\'s own group, filling the window, its terminal on the page; the panel stays shut');
    const sent = fx.rows('talk-sent.jsonl').length;
    await T.until('the terminal has the keys', `document.activeElement === document.querySelector('#peek-term')`);
    for (const k of ['o', 'k', 'Enter']) T.key(k);
    await T.until('what is typed reaches the session', `${rows}.includes('got:ok')`, 8000);
    assert.deepEqual([fx.rows('talk-sent.jsonl').length, await T.js('return msg.value')], [sent, ''], 'nothing went to the chat, nor into the chat\'s box');
  });

  step('W14 the panel\'s + opens a plain terminal in the task\'s folder straight from the pty host (no engine, not a session); Kill the terminal ends it', async () => {
    attach('A PLAIN SHELL\r\n');
    const team = `S.team.chats.map((c) => c.name).join()`, team0 = await T.js(`return ${team}`);
    await T.js('Panel.toggle(true)');
    const t1 = await newShell(), text = textOf(t1);
    const on = `document.querySelector('#panel-tabs .panel-tab.on')`, name = `${on}?.querySelector('.panel-name').textContent`;
    await T.until('its tab opens on its live terminal', `!${frameOf(t1)}.hidden && ${text}.includes('A PLAIN SHELL')`, 15000);
    await T.js('return refreshTeam()');
    const cwd = JSON.parse(fs.readFileSync(path.join(fx.g, 'group.json'))).cwd.coordinator;
    assert.deepEqual([fx.calls().filter((c) => c[0] === 'run').at(-1), await T.js(`return [${name}, document.querySelector('[data-shell-note="${t1}"]').hidden, ${team}, S.team.terminals]`)],
      [['run', '--bg', '--no-parent', '--name', `${fx.issue}-${t1}`, '--label', `shell=${fx.issue}`, '--cwd', cwd, defaultShell()], ['Terminal', true, team0, undefined]],
      'a shell in the task\'s folder under its own label, its tab named Terminal; the sessions unchanged');
    await T.js(`${frameOf(t1)}.contentWindow.onTermInput('ls\\r')`);
    await T.until('what is typed reaches the shell', `${text}.includes('got:ls')`, 8000);
    const t2 = await newShell(t1);
    await T.until('a second one: Terminal 2, shown', `${name} === 'Terminal 2'`, 8000);
    await T.shot('w14-terminals');
    await T.click(`[data-close="term:${t2}"]`);
    await T.until('Kill the terminal: its tab gone', `!document.querySelector('[data-panel="term:${t2}"]')`);
    await T.until('the shell is ended in the pty host', async () => JSON.stringify(fx.calls().at(-1)) === JSON.stringify(['rm', `${fx.issue}-${t2}`]));
    const t3 = await newShell(t1);
    assert.notEqual(t3, t2, 'a terminal opened after one was closed never takes its id');
    await T.until('its own label, not the closed one\'s mixed in', `${name} === 'Terminal 2' && !!${frameOf(t3)} && !${frameOf(t2)}`, 8000);
    await T.click(`[data-close="term:${t3}"]`);
    await T.until('the closed one\'s tab gone, the first untouched', `!document.querySelector('[data-panel="term:${t3}"]') && !!document.querySelector('[data-panel="term:${t1}"]')`);
    await T.until('only that one ended in the pty host', async () => JSON.stringify(fx.calls().at(-1)) === JSON.stringify(['rm', `${fx.issue}-${t3}`]));
    await T.js(`Panel.unregister('term:${t1}'); return syncShells()`);
    await T.until('the pty host still lists the first: its tab back', `!!document.querySelector('[data-panel="term:${t1}"]')`);
    assert.deepEqual(await T.js(`return Promise.all([window.sloth.term.open('nobody', 80, 24), window.sloth.shells.close(${JSON.stringify(S1)})])`), [{ ok: false }, { ok: false, status: 'There is no such terminal.' }],
      'only a session of the task or a panel terminal opens; a session is never ended from the panel');
    await T.js(`closeShell('${t1}'); Panel.toggle(false)`);
    await T.until('no terminal left', `!document.querySelector('#panel-tabs [data-panel^="term:"]') && document.querySelector('#panel').hidden`);
    fs.rmSync(path.join(fx.hcDir, 'attach.txt'));
  });

  step('W14 a terminal in the panel: text selected in it is copied; its tab renamed keeps its name; the panel\'s sash drags over the terminal', async () => {
    const { clipboard } = require('electron');
    attach('A PLAIN SHELL\r\nCOPY ME PLEASE\r\n');
    const on = `document.querySelector('#panel-tabs .panel-tab.on')`, name = `${on}?.querySelector('.panel-name').textContent`;
    await T.js('Panel.toggle(true)');
    const t1 = await newShell(), frame = frameOf(t1), text = textOf(t1);
    await T.until('the panel opens on a new live terminal', `!${frame}.hidden && ${text}.includes('COPY ME PLEASE')`, 15000);
    await T.shot('terminal-new');

    await clipboard.writeText('');
    const [x0, y0, cw, ch] = await T.js(`const f = ${frame}, r = f.getBoundingClientRect(), s = f.contentWindow.document.querySelector('.xterm-screen').getBoundingClientRect(), [c, n] = f.contentWindow.termSize();
      return [r.left + s.left, r.top + s.top, s.width / c, s.height / n]`);
    const y = Math.round(y0 + ch * 1.5), from = Math.round(x0 + cw * 0.2), to = Math.round(x0 + cw * 13.8);
    T.wc.sendInputEvent({ type: 'mouseDown', x: from, y, button: 'left', clickCount: 1 });
    for (const x of [from + 20, from + 60, to]) T.wc.sendInputEvent({ type: 'mouseMove', x, y, modifiers: ['leftButtonDown'] });
    T.wc.sendInputEvent({ type: 'mouseUp', x: to, y, button: 'left', clickCount: 1 });
    await T.until('the selection is on the clipboard', async () => (await clipboard.readText()) === 'COPY ME PLEASE', 5000);
    await T.shot('terminal-copied');

    const [tx, ty] = await T.js(`const r = ${on}.getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]`);
    T.mouseClick(tx, ty, 1);
    T.mouseClick(tx, ty, 2);
    await T.until('the rename box, holding its name', `document.querySelector('[data-scm-dialog="rename"] input')?.value === 'Terminal'`);
    await T.js(`const i = document.querySelector('[data-scm-dialog="rename"] input'); i.value = 'build log'; document.querySelector('[data-scm-dialog="rename"] [data-yes]').click()`);
    await T.until('its tab says the name', `${name} === 'build log'`);
    assert.equal(await T.js(`return document.querySelector('#shell-rename').getAttribute('aria-label')`), 'Rename the terminal', 'its toolbar renames it too');
    await T.shot('terminal-renamed');
    await T.js(`Panel.unregister('term:${t1}'); return syncShells()`);
    await T.until('drawn anew from the pty host, still named', `document.querySelector('[data-panel="term:${t1}"] .panel-name')?.textContent === 'build log'`);

    await T.js(`Panel.show('term:${t1}')`);
    await T.until('the terminal shown', `!${frame}.hidden`, 8000);
    const [sx, sy, h] = await T.js(`const s = document.querySelector('#panel-sash').getBoundingClientRect(); return [Math.round(s.left + s.width / 2), Math.round(s.top + s.height / 2), Math.round(document.querySelector('#panel').getBoundingClientRect().height)]`);
    T.wc.sendInputEvent({ type: 'mouseDown', x: sx, y: sy, button: 'left', clickCount: 1 });
    for (const dy of [50, 100]) T.wc.sendInputEvent({ type: 'mouseMove', x: sx, y: sy + dy, modifiers: ['leftButtonDown'] });
    T.wc.sendInputEvent({ type: 'mouseUp', x: sx, y: sy + 100, button: 'left', clickCount: 1 });
    await T.until('100px lower, and kept', `Math.round(document.querySelector('#panel').getBoundingClientRect().height) === ${h - 100} && S.layout.panelHeight === ${h - 100} && !document.querySelector('#app').classList.contains('dragging')`);
    await T.shot('terminal-moved');
    await T.js(`setLayout({ ...S.layout, panelHeight: Layout.PANEL.start }); closeShell('${t1}'); Panel.toggle(false)`);
    await T.until('no terminal left', `!document.querySelector('#panel-tabs [data-panel^="term:"]') && document.querySelector('#panel').hidden`);
    fs.rmSync(path.join(fx.hcDir, 'attach.txt'));
  });

  step('W14 a terminal a session opened (open_terminal) shows as a tab named for it, opening the shut panel with the keys left where they were; closed, its tab goes', async () => {
    attach('A SESSION SHELL\r\n');
    const shells = path.join(fx.hcDir, 'shells.json'), list = () => (fs.existsSync(shells) ? JSON.parse(fs.readFileSync(shells, 'utf8')) : []);
    const tab = `document.querySelector('#panel-tabs [data-panel="term:run-dev-server"]')`, frame = `document.querySelector('iframe[data-term="run-dev-server"]')`;
    await T.until('the window has listed the terminals once (those found then open no panel)', 'shellsSynced');
    await T.js('if (S.layout.panelOpen) Panel.toggle(false); msg.focus(); window.keysAt = document.activeElement');
    fs.writeFileSync(shells, JSON.stringify([...list(), `${fx.issue}-run-dev-server`]));
    await T.until('its tab, named as the session named it', `${tab}?.querySelector('.panel-name').textContent === 'dev-server'`, 25000);
    await T.until('the shut panel opened on it, its terminal live', `!document.querySelector('#panel').hidden && ${tab}.classList.contains('on') && (${frame}?.contentWindow.termText?.() || '').includes('A SESSION SHELL')`, 8000);
    assert.equal(await T.js(`return document.activeElement === window.keysAt && document.activeElement !== ${frame}`), true, 'the keys stay where they were, not in the new terminal');
    await T.shot('terminal-session');
    fs.writeFileSync(shells, JSON.stringify(list().filter((n) => n !== `${fx.issue}-run-dev-server`)));
    await T.until('closed by the session: its tab gone', `!${tab}`, 25000);
    await T.js('Panel.toggle(false)');
    fs.rmSync(path.join(fx.hcDir, 'attach.txt'));
  });

  step('W14 a terminal\'s panel tab dragged onto the editor strip becomes an editor tab there: live, it takes input, keeps its name, can be pinned; closing that tab ends it', async () => {
    attach('A DRAGGED SHELL\r\n');
    await T.js('Panel.toggle(true)');
    const t1 = await newShell(), frame = frameOf(t1), text = textOf(t1), tab = `document.querySelector('#doc-head [data-key="shell:${t1}"]')`;
    await T.until('a live terminal in the panel', `${text}.includes('A DRAGGED SHELL')`, 15000);
    const n = await T.js('return Layout.group(S.layout, S.layout.focus).tabs.length');
    await T.js(`const from = document.querySelector('#panel-tabs [data-panel="term:${t1}"]'), strip = document.querySelector('#doc-head .doc-tabs'), r = strip.getBoundingClientRect(), dt = new DataTransfer();
      const at = { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.right - 2, clientY: r.top + r.height / 2 };
      from.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
      strip.dispatchEvent(new DragEvent('dragover', at));
      strip.dispatchEvent(new DragEvent('drop', at));
      from.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: dt }));`);
    await T.until('an editor tab in the focused group, shown, named as before; gone from the panel', `${tab}?.dataset.from === S.layout.focus && activeTab()?.key === 'shell:${t1}' && ${tab}.querySelector('[data-part=label]').textContent === 'Terminal'
      && Layout.group(S.layout, S.layout.focus).tabs.length === ${n + 1} && !document.querySelector('#panel-tabs [data-panel="term:${t1}"]')`, 8000);
    await T.until('its terminal live in the editor group', `!!${frame}?.closest('.egroup.focus') && !${frame}.hidden && ${text}.includes('A DRAGGED SHELL')`, 15000);
    await T.js(`${frame}.contentWindow.onTermInput('pwd\\r')`);
    await T.until('what is typed reaches the shell', `${text}.includes('got:pwd')`, 8000);
    await T.shot('terminal-dragged');
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('#doc-head [data-action]')].map((b) => b.dataset.action)`), ['split', 'shell-rename', 'tabs'], 'its strip: Split, Rename the terminal, the tab list');
    await T.js(`setLayout(Layout.pin(S.layout, S.layout.focus, 'shell:${t1}', true))`);
    await T.until('pinned, first on the strip', `${tab}.classList.contains('pinned') && Layout.group(S.layout, S.layout.focus).tabs[0].key === 'shell:${t1}'`);
    await T.js(`return syncShells()`);
    assert.equal(await T.js(`return !document.querySelector('#panel-tabs [data-panel="term:${t1}"]') && !!${tab}`), true, 'the pty host\'s list keeps it in the editor, not back in the panel');
    await T.js(`setLayout(Layout.pin(S.layout, S.layout.focus, 'shell:${t1}', false))`);
    await T.click(`#doc-head [data-key="shell:${t1}"] [data-part=close]`);
    await T.until('its × closes the tab and ends the shell in the pty host', async () => !(await T.js(`return !!${tab}`)) && JSON.stringify(fx.calls().at(-1)) === JSON.stringify(['rm', `${fx.issue}-${t1}`]));
    await T.js('Panel.toggle(false)');
    fs.rmSync(path.join(fx.hcDir, 'attach.txt'));
  });

  step('W14 the tabs switch between two sessions: each has its own terminal, the one shown is attached; stopped, its page has a Resume card with its own model picked', async () => {
    const gj = path.join(fx.g, 'group.json'), was = fs.readFileSync(gj, 'utf8'), j = JSON.parse(was), sf = path.join(fx.hcDir, 'states.json'), statesWere = fs.readFileSync(sf, 'utf8');
    fs.writeFileSync(gj, JSON.stringify({ ...j, agents: { ...j.agents, [S2]: { helper: true, label: 'Review', step: 'review', model: 'sonnet' } }, models: { ...j.models, [S2]: { model: 'sonnet', effort: 'medium' } } }));
    T.states({ [S2]: 'idle' });
    try {
      await T.js('refreshTeam()');
      await T.until('the second session listed', `!!${chatOf(S2)}`, 10000);
      attach('TERMINAL OF THE REVIEW\r\n');
      await open(S2);
      await T.until('the second session\'s terminal', `activeTab()?.key === 'session:${S2}' && S.terms.has('${S2}') && !S.terms.has('${S1}') && ${rows}.includes('TERMINAL OF THE REVIEW')`, 15000);
      assert.deepEqual(await T.js(`return [document.querySelector('#peek-term').dataset.term, document.querySelector('iframe[data-term="${S1}"]').hidden]`), [S2, true]);
      attach('TERMINAL OF THE BUILDER\r\n');
      await T.click(tabOf(S1));
      await T.until('the first one\'s terminal again, attached anew', `activeTab()?.key === 'session:${S1}' && S.terms.has('${S1}') && ${rows}.includes('TERMINAL OF THE BUILDER') && !${rows}.includes('REVIEW')`, 15000);
      assert.deepEqual(await T.js(`return ['${S1}', '${S2}'].map((r) => document.querySelectorAll('#page-session iframe[data-term="' + r + '"]').length)`), [1, 1], 'a terminal per session shown so far (one each), kept when hidden');
      const st = JSON.parse(fs.readFileSync(sf, 'utf8'));
      delete st[S2];
      fs.writeFileSync(sf, JSON.stringify(st));
      fs.rmSync(path.join(fx.hcDir, 'attach.txt'));
      await T.click(tabOf(S2));
      await T.until('stopped: the Resume card, its sonnet picked', `activeTab()?.key === 'session:${S2}' && document.querySelector('#resume-card [aria-haspopup=menu]')?.value === 'sonnet'`, 8000);
      assert.equal(await T.js(`return document.querySelector('#view-peek .view-head, #view-peek #resume-card')`), null, 'no header on the screen itself, the card beside it');
      await T.shot('w14-stopped');
      await T.click(tabOf(S1));
      await T.until('a running session\'s page: no card', `activeTab()?.key === 'session:${S1}' && !document.querySelector('#resume-card')`);
      assert.equal(await T.js(`return document.querySelector('#peek-say').getClientRects().length`), 0, 'no message box');
      await T.js(`hideSession('${S2}')`);
    } finally {
      fs.writeFileSync(gj, was);
      fs.writeFileSync(sf, statesWere);
      await T.js('refreshTeam()');
    }
  });

  step('W14 the × hides a session\'s tab and the session keeps running; it opens again', async () => {
    attach('TERMINAL OF THE BUILDER\r\n');
    await T.click(`${tabOf(S1)} button`);
    await T.until('the tab gone, the terminal let go', `!document.querySelector('${tabOf(S1)}') && !S.terms.has('${S1}')`);
    await T.until('the session still runs', `!!${chatOf(S1)} && ${chatOf(S1)}.state !== 'stopped'`, 10000);
    await open(S1);
    await T.until('open again on its live terminal', `activeTab()?.key === 'session:${S1}' && ${rows}.includes('TERMINAL OF THE BUILDER')`, 15000);
  });

  step('W14 Claude Code\'s "trust this folder?" on a session with a live terminal brings the answer card; the choice goes to that session only, then its terminal is back', async () => {
    const sf = path.join(fx.hcDir, `${fx.issue}-${S1}.screen`), was = fs.existsSync(sf) ? fs.readFileSync(sf, 'utf8') : '', states = fs.readFileSync(path.join(fx.hcDir, 'states.json'), 'utf8');
    T.screen(S1, `${'─'.repeat(80)}\n Accessing workspace:\n\n /home/someone/project\n\n Quick safety check: Is this a project you created or one you trust? (Like your own code, a well-known open source project, or work from your team). If not, take a moment to review what's in this\n folder first.\n\n Claude Code'll be able to read, edit, and execute files here.\n\n Security guide\n\n ❯ No, exit\n   Yes, I trust this folder\n\n Enter to confirm · Esc to cancel\n`);
    T.states({ [S1]: 'blocked' });
    await T.until('the card beside the session\'s page', `S.terms.get('${S1}')?.live && !document.querySelector('#prompt-card').hidden && document.querySelector('#prompt-card').getClientRects().length > 0 && document.querySelectorAll('#prompt-card .choices button').length === 2`, 15000);
    assert.match(await T.text('#prompt-card'), /Build asks you to choose.*Is this a project you created or one you trust\?.*1 No, exit.*2 Yes, I trust this folder/s);
    await T.shot('w14-trust-card');
    await T.sleep(900);
    await T.click('#prompt-card .choices button[data-choice="2"]');
    await T.statusIs('answered', 'You answered: 2. Yes, I trust this folder');
    assert.deepEqual(T.lastCall(), ['keys', `${fx.issue}-${S1}`, 'down', 'enter'], 'the keys that reach "Yes", to that session only');
    fs.writeFileSync(sf, was);
    fs.writeFileSync(path.join(fx.hcDir, 'states.json'), states);
    await T.until('the prompt gone: the live terminal again', `document.querySelector('#prompt-card').hidden && document.querySelector('#view-peek').classList.contains('term-live') && !document.querySelector('#peek-term').hidden`, 8000);
  });

  step('W14 the panel\'s height drags on its sash, and a double click gives the usual height', async () => {
    await T.js('if (!S.layout.panelOpen) Panel.toggle(true)');
    const [x, y, h] = await T.js(`const s = document.querySelector('#panel-sash').getBoundingClientRect(); return [Math.round(s.left + s.width / 2), Math.round(s.top + s.height / 2), Math.round(document.querySelector('#panel').getBoundingClientRect().height)]`);
    T.wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
    for (let i = 1; i <= 4; i++) T.wc.sendInputEvent({ type: 'mouseMove', x, y: y - 30 * i, modifiers: ['leftButtonDown'] });
    T.wc.sendInputEvent({ type: 'mouseUp', x, y: y - 120, button: 'left', clickCount: 1 });
    await T.until('120px taller, and kept', `Math.round(document.querySelector('#panel').getBoundingClientRect().height) === ${h + 120} && S.layout.panelHeight === ${h + 120}`);
    await T.js(`document.querySelector('#panel-sash').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
    await T.until('the usual height', `Math.round(document.querySelector('#panel').getBoundingClientRect().height) === 240 && S.layout.panelHeight === 240`);
    T.wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
    for (const to of [y - 300, 0]) T.wc.sendInputEvent({ type: 'mouseMove', x, y: to, modifiers: ['leftButtonDown'] });
    T.wc.sendInputEvent({ type: 'mouseUp', x, y: 0, button: 'left', clickCount: 1 });
    await T.until('taller than the old 600px top, the groups still showing', `((m) => S.layout.panelHeight === m - 120 && m - 120 > 600 && document.querySelector('#groups').getBoundingClientRect().height > 0)(document.querySelector('#main').clientHeight)`);

    const look = `[document.querySelector('#panel-max').getAttribute('aria-label'), document.querySelector('#panel-max .icon').textContent, document.querySelector('#groups').getClientRects().length, document.querySelector('#panel-sash').hidden]`;
    assert.deepEqual(await T.js(`return ${look}`), ['Maximise the panel', 'expand_less', 1, false]);
    await T.click('#panel-max');
    await T.until('maximised', `S.layout.panelMax && Math.abs(document.querySelector('#panel').getBoundingClientRect().bottom - document.querySelector('#main').getBoundingClientRect().bottom) < 2`);
    assert.deepEqual(await T.js(`return ${look}`), ['Restore the panel size', 'expand_more', 0, true], 'the groups and the sash hide; the button says restore');
    await T.shot('w14-panel-max');
    await T.click('#panel-max');
    await T.until('restored', `!S.layout.panelMax && document.querySelector('#groups').getClientRects().length === 1`);
    await T.js(`setLayout({ ...S.layout, panelHeight: Layout.PANEL.start }); Panel.toggle(false)`);
  });

  step('W14 the editor strip has no + ; a terminal still opens as a tab of a group, an empty one too', async () => {
    attach('A PLAIN SHELL\r\n');
    const before = await T.js('return S.layout'), gid = before.focus;
    const shells = (g) => `(Layout.group(S.layout, '${g}')?.tabs || []).filter((t) => t.kind === 'shell').map((t) => t.name)`;
    assert.equal(await T.js(`return !!document.querySelector(':is(#doc-head, .egroup.focus) [data-action="new-terminal"]')`), false, 'no + on the strip');
    await T.js(`setLayout({ ...S.layout, groups: S.layout.groups.map((g) => g.id === '${gid}' ? { ...g, tabs: [], active: null, preview: null, mru: [] } : g) })`);
    await T.until('the empty group shows no tab and no button', `[...document.querySelectorAll('.egroup[data-group="${gid}"] .tab-bar [role=tab], .egroup[data-group="${gid}"] .tab-bar [data-action]')].length === 0`);
    await T.js(`openShell(undefined, '${gid}'); return 1`);
    await T.until('a terminal tab in the empty group', `${shells(gid)}.length === 1`, 15000);
    await T.js(`setLayout(${JSON.stringify(before)})`);
    await T.until('the layout back, the strip terminal ended', `${shells(gid)}.length === 0`);
    fs.rmSync(path.join(fx.hcDir, 'attach.txt'));
  });

  step('W14 shots: the chat beside the session\'s tab', async () => {
    attach('TERMINAL OF THE BUILDER\r\nthe run log is at https://example.com/run/77 now\r\n');
    const was = T.win.getContentSize();
    for (const [w, h] of [[1600, 1000], [1100, 800]]) {
      await T.size(w, h);
      await T.js(`hideSession('${S1}')`);
      await T.until('hidden', `!document.querySelector('${tabOf(S1)}')`);
      await open(S1);
      await T.until('the live terminal, attached again', `activeTab()?.key === 'session:${S1}' && S.terms.get('${S1}')?.live && ${rows}.includes('TERMINAL OF THE BUILDER')`, 15000);
      await T.shot(`w14-panel-${w}`);
    }
    await T.size(...was);
    await T.js(`window.confirm = () => true; hideSession('${S1}')`);
    await T.until('the chat alone, the terminals let go', `document.querySelectorAll('.egroup').length === 1 && document.querySelector('#panel').hidden && !S.terms.size`);
    fs.rmSync(path.join(fx.hcDir, 'attach.txt'));
  });
};
