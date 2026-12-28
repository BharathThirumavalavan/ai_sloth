module.exports = (step, T) => {
  const { assert, fs, path, fx } = T;
  const FILE = 'w90/asked.js', KEY = `file:${FILE}`, ASK = '[data-ask-box]';
  const panes = () => T.js(`return Layout.order(S.layout).map((id) => Layout.group(S.layout, id)).map((g) => [g.tabs.map((t) => t.key).join(' '), g.active])`);
  const onScreen = `['chat', '${KEY}'].every((k) => { const g = Layout.groupOf(S.layout, k); return g?.active === k && document.querySelector('.egroup[data-group="' + g.id + '"]')?.getClientRects().length; })`;

  step('W90 Ask in chat on a file whose pane also holds the chat: once sent, the chat of the session picked moves to the right, the file stays on screen, the message box has the keys', async () => {
    fs.mkdirSync(path.join(fx.repo, 'w90'), { recursive: true });
    fs.writeFileSync(path.join(fx.repo, FILE), 'const one = 1;\nconst two = 2;\n');
    await T.closeAllTabs();
    await T.openSession();
    await T.js(`document.querySelector('#doc-head [data-tab-kind="chat"]')?.click(); openFile('${FILE}', 1); return 1`);
    const ED = `[...CM.editors.keys()].find((e) => e.getModel()?.uri.path.endsWith('${FILE}') && e.getDomNode()?.offsetParent)`;
    await T.until('the file is open over the chat', `!!${ED}`, 15000);
    assert.deepEqual(await panes(), [[`chat ${KEY}`, KEY]], 'one pane: the chat hidden behind the file');
    await T.js(`const ed = ${ED}; ed.focus(); ed.setSelection(new monaco.Range(1, 1, 2, 5)); askInChat(ed); return 1`);
    await T.until('the ask box', `!!document.querySelector('${ASK} textarea')`);
    await T.js(`const t = document.querySelector('${ASK} textarea'); t.value = 'Why two constants?'; t.dispatchEvent(new Event('input')); return 1`);
    await T.click(`${ASK} [data-goes-to]`);
    await T.until('the sessions to pick from', `!!document.querySelector('[role=menu] [data-value="${T.SESSION}"]')`);
    await T.click(`[role=menu] [data-value="${T.SESSION}"]`);
    await T.until('picked', `document.querySelector('${ASK} [data-goes-to]')?.value === '${T.SESSION}' && !document.querySelector('${ASK} .rv-ok').disabled`);
    await T.js(`document.querySelector('${ASK} .rv-ok').click(); return 1`);
    await T.until('both on screen, the message box has the keys', `!document.querySelector('${ASK}') && ${onScreen} && S.chatWith === '${T.SESSION}' && document.activeElement?.id === 'msg'`, 15000);
    assert.deepEqual(await panes(), [[KEY, KEY], ['chat', 'chat']], 'the file on the left, the chat on the right');
    assert.match(fx.rows('talk-sent.jsonl').at(-1).text, /w90\/asked\.js#L1-L2[\s\S]*Why two constants\?$/, 'the question went out with its lines');
    await T.sleep(300);
    await T.shot('w90-chat-beside');
  });
};
