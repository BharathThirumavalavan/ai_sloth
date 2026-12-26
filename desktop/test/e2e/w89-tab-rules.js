module.exports = (step, T) => {
  const { assert, fs, path, fx } = T;
  const names = ['one', 'two', 'three', 'four', 'five'].map((n) => `w89/${n}.js`);
  const NOTE = `[...document.querySelectorAll('#items .note')].find((n) => n.textContent.includes('Files to look at for w89'))`;
  const chip = (name) => `[...${NOTE}.querySelectorAll('[data-kind="path"]')].find((c) => c.dataset.link?.startsWith('${name}'))`;
  const panes = () => T.js(`return Layout.order(S.layout).map((id) => Layout.group(S.layout, id)).map((g) => g.tabs.filter((t) => t.kind !== 'session').map((t) => (t.path || t.key) + (t.temporary ? '~' : '')).join(' ') + ' > ' + (g.tabs.find((t) => t.key === g.active)?.path || g.active))`);
  const panesAre = (what, want) => T.until(`${what}: ${JSON.stringify(want)}`, async () => JSON.stringify(await panes()) === JSON.stringify(want), 10000)
    .catch(async (e) => { throw new Error(`${e.message}; the panes are ${JSON.stringify(await panes())}`); });
  const centre = (sel) => T.js(`const el = ${sel}; el.scrollIntoView({ block: 'center' }); const r = el.getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]`);
  const clickLink = async (name, modifiers = []) => {
    const [x, y] = await centre(chip(name));
    T.wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1, modifiers });
    T.wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1, modifiers });
  };
  const SWAP = (name) => `document.querySelector('#doc-head [data-key="file:${name}"] [data-part="keep"]')`;
  const keep = async (name) => {
    T.mouseClick(...await centre(SWAP(name)));
    await T.until(`${name} kept, its swap icon gone`, `!${SWAP(name)} && !Layout.groupOf(S.layout, 'file:${name}').tabs.find((t) => t.key === 'file:${name}').temporary`);
  };
  const press = (n, how = {}) => T.js(`document.querySelector('#grp-files .ft-file[data-path="${n}"]').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...${JSON.stringify(how)} })); return 1`);
  const toChat = () => T.js(`setLayout({ ...S.layout, focus: Layout.groupOf(S.layout, 'chat').id }); return 1`);

  step('w89 chat links: a new pane right of the chat, its temporary tab replaced, kept with the swap icon, pane 3 under pane 2 and replaced in turn, then with all kept a new temporary tab in the bottom-right pane', async () => {
    fs.mkdirSync(path.join(fx.repo, 'w89'), { recursive: true });
    for (const n of names) fs.writeFileSync(path.join(fx.repo, n), `export const name = '${n}';\n`);
    await T.closeAllTabs();
    await T.openSession();
    const text = ['Files to look at for w89', ...names.map((n) => `- ${n}:1`)].join('\n');
    fs.appendFileSync(path.join(fx.g, 'inbox.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), from: T.SESSION, kind: 'info', text, by: 'test' })}\n`);
    await T.js(`document.querySelector('#doc-head [data-tab-kind="chat"]')?.click()`);
    await T.until('five file links in the chat', `!!${NOTE} && ${NOTE}.querySelectorAll('[data-kind="path"]').length === 5`, 20000);
    await panesAre('the chat alone', ['chat > chat']);
    await clickLink(names[0]);
    await panesAre('rule 2: a new pane on the right, the link a temporary tab', ['chat > chat', `${names[0]}~ > ${names[0]}`]);
    await T.until('the swap icon on the temporary tab', `!!${SWAP(names[0])}?.getClientRects().length`);
    assert.deepEqual(await T.js(`const b = ${SWAP(names[0])}; return [b.textContent, b.getAttribute('aria-label'), !document.querySelector('#doc-head [data-key="chat"] [data-part="keep"]')]`),
      ['swap_horiz', 'Temporary: keep this tab', true], 'swap_horiz on the temporary tab, none on the kept chat tab');
    await T.shot('w89-1-temporary-tab-swap-icon');
    await toChat();
    await clickLink(names[1]);
    await panesAre('pane 2 temporary: replaced', ['chat > chat', `${names[1]}~ > ${names[1]}`]);
    await keep(names[1]);
    await toChat();
    await clickLink(names[2]);
    await panesAre('pane 2 kept: pane 3 stacks under pane 2', ['chat > chat', `${names[1]} > ${names[1]}`, `${names[2]}~ > ${names[2]}`]);
    const box = (key) => `document.querySelector('.egroup[data-group="' + Layout.groupOf(S.layout, '${key}').id + '"]')?.getBoundingClientRect()`;
    assert.deepEqual(await T.js(`const a = ${box('chat')}, b = ${box(`file:${names[1]}`)}, c = ${box(`file:${names[2]}`)};
      return [Math.abs(b.left - c.left) < 2, b.bottom <= c.top + 2, a.right <= b.left + 2, Math.abs(a.height - (b.height + c.height)) < 12, !S.layout.zoom]`),
    [true, true, true, true, true], 'pane 1 full height on the left, panes 2 and 3 stacked on the right, all on screen');
    await T.shot('w89-2-three-panes');
    await toChat();
    await clickLink(names[3]);
    await panesAre('from pane 1: pane 3 replaced', ['chat > chat', `${names[1]} > ${names[1]}`, `${names[3]}~ > ${names[3]}`]);
    await keep(names[3]);
    await toChat();
    await clickLink(names[4]);
    await panesAre('all kept: a new temporary tab in the bottom-right pane', ['chat > chat', `${names[1]} > ${names[1]}`, `${names[3]} ${names[4]}~ > ${names[4]}`]);
    assert.equal(await T.js('return S.layout.zoom'), null, 'all three panes still on screen');
  });

  step('w89 three panes: a side bar click and Ctrl+clicks land in the pane you clicked into, and every pane takes a 4th tab', async () => {
    const extra = Array.from({ length: 9 }, (_, i) => `w89/p${i + 1}.js`);
    for (const n of extra) fs.writeFileSync(path.join(fx.repo, n), `export const name = '${n}';\n`);
    await T.openTab('code');
    await T.js(`S.filesTree.refresh(); return 1`);
    if (!await T.js(`return document.querySelector('#grp-files .ft-dir[data-path="w89"]')?.getAttribute('aria-expanded') === 'true'`)) await T.click('#grp-files .ft-dir[data-path="w89"]');
    await T.until('the new files listed', `document.querySelectorAll('#grp-files .ft-file[data-path^="w89/p"]').length === 9`, 10000);
    const row = (n) => `document.querySelector('#grp-files .ft-file[data-path="${n}"]')`;
    const ctrlClick = async (sel) => {
      const [x, y] = await centre(sel);
      T.wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1, modifiers: ['control'] });
      T.wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1, modifiers: ['control'] });
    };
    const ids = await T.js('return Layout.order(S.layout)');
    assert.equal(ids.length, 3);
    for (const [i, id] of ids.entries()) {
      const [side, ...ctrl] = extra.slice(i * 3, i * 3 + 3);
      const [x, y] = await T.js(`const r = document.querySelector('.egroup[data-group="${id}"]').getBoundingClientRect(); return [Math.round(r.left + 8), Math.round(r.top + r.height / 2)]`);
      T.mouseClick(x, y);
      await T.until(`pane ${i + 1} in focus`, `S.layout.focus === '${id}'`);
      T.mouseClick(...await centre(row(side)));
      await T.until(`${side} lands in pane ${i + 1}, shown`, `Layout.groupOf(S.layout, 'file:${side}')?.id === '${id}' && Layout.group(S.layout, '${id}').active === 'file:${side}'`);
      for (const n of ctrl) {
        await ctrlClick(row(n));
        await T.until(`${n} lands in pane ${i + 1}, in the background`, `Layout.groupOf(S.layout, 'file:${n}')?.id === '${id}' && Layout.group(S.layout, '${id}').active === 'file:${side}'`);
        await T.js(`document.querySelector('#grp-files .ft-file[data-path="${n}"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return 1`);
      }
    }
    assert.deepEqual(await T.js('return Layout.order(S.layout).map((id) => Layout.group(S.layout, id).tabs.length >= 4)'), [true, true, true], 'each of the three panes holds 4 tabs or more');
    await T.shot('w89-2b-three-panes-four-tabs-each');
  });

  step('w89 side bar: a plain click opens a temporary tab in the pane you are in and replaces it, never one hidden behind another tab; Ctrl+click adds a kept tab in the background; no split', async () => {
    await T.closeAllTabs();
    await T.openTab('code');
    await T.js(`S.filesTree.refresh(); return 1`);
    await T.until('the folder', `!!document.querySelector('#grp-files .ft-dir[data-path="w89"]')`, 10000);
    if (!await T.js(`return document.querySelector('#grp-files .ft-dir[data-path="w89"]').getAttribute('aria-expanded') === 'true'`)) await T.click('#grp-files .ft-dir[data-path="w89"]');
    await T.until('its files', `${JSON.stringify(names)}.every((n) => !!document.querySelector('#grp-files .ft-file[data-path="' + n + '"]'))`);
    await press(names[0]);
    await panesAre('a temporary tab in the chat\'s pane', [`chat ${names[0]}~ > ${names[0]}`]);
    await press(names[1]);
    await panesAre('the next click replaces it', [`chat ${names[1]}~ > ${names[1]}`]);
    T.mouseClick(...await centre(`document.querySelector('#doc-head [data-key="chat"]')`));
    await panesAre('the chat shown, the temporary tab behind it', [`chat ${names[1]}~ > chat`]);
    await press(names[3]);
    await panesAre('rule 4: the hidden temporary tab is not replaced; a new one opens', [`chat ${names[1]}~ ${names[3]}~ > ${names[3]}`]);
    await press(names[2], { ctrlKey: true });
    await panesAre('Ctrl+click: a kept tab in the background', [`chat ${names[1]}~ ${names[3]}~ ${names[2]} > ${names[3]}`]);
    await T.js(`document.querySelector('#grp-files .ft-file[data-path="${names[2]}"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return 1`);
    await T.closeAllTabs();
  });

  step('w89 the Chat tab is there only while a session runs: none when no session runs, back when one starts', async () => {
    await T.closeAllTabs();
    await T.openTab('code');
    await press(names[0]);
    await panesAre('the chat and a file', [`chat ${names[0]}~ > ${names[0]}`]);
    await T.js(`window.w89team = S.team; S.team = { ...S.team, chats: [] }; syncChatTab(); return 1`);
    await panesAre('no session: no Chat tab among the file tabs', [`${names[0]}~ > ${names[0]}`]);
    assert.equal(await T.js(`go('chat'); showChat(); return !!Layout.groupOf(S.layout, 'chat')`), false, 'going to the chat opens no Chat tab while no session runs');
    await T.shot('w89-3-no-session-no-chat-tab');
    await T.js(`S.team = window.w89team; syncChatTab(); return 1`);
    await T.until('a session runs again: the Chat tab is back', `!!document.querySelector('#doc-head [data-key="chat"]')`);
    await T.shot('w89-4-session-chat-tab');
    await T.closeAllTabs();
    fs.rmSync(path.join(fx.repo, 'w89'), { recursive: true });
  });
};
