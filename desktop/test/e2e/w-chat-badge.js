module.exports = (step, T) => {
  const { assert } = T;
  const tabBadge = () => T.js(`return document.querySelector('[data-tab-kind="chat"] [aria-label$="new in the chat"]')?.textContent ?? null`);

  step('w-chat-badge the Chat tab shows the new-reply count while another tab is in front, and drops it once read', async () => {
    await T.openSession();
    await T.js(`openFile('app/names.js', 1)`);
    await T.until('another tab in front', `Tabs.active()?.kind !== 'chat'`, 5000);
    await T.js(`S.unread = 2; paintChatBadge()`);
    assert.equal(await tabBadge(), '2', 'the count beside the Chat label');
    await T.js(`S.unread = 0; paintChatBadge()`);
    assert.equal(await tabBadge(), null, 'gone once read');
  });
};
