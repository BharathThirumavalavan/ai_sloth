module.exports = (step, T) => {
  const { assert, tool } = T;
  step('W88 A page named in a message\'s first line is a link: doc:<name> in the title becomes the same page chip as in the body', async () => {
    const r = tool(T.SESSION, 'send_message', { text: 'Here\'s the page: doc:how-the-retry-works\nIt shows each idea twice.' });
    assert.ok(!r.error, r.text);
    await T.openSession();
    const TITLE = `[...document.querySelectorAll('#items .item.note .head .title')].find((t) => t.textContent.includes("Here's the page"))`;
    await T.until('the title shows the page as a chip', `!!${TITLE}?.querySelector('[data-ref="doc:how-the-retry-works"]:not(span.ref)')`, 15000);
    assert.equal(await T.js(`return ${TITLE}.textContent.includes('doc:how-the-retry-works')`), false, 'the raw doc: text is no longer shown');
    await T.js(`${TITLE}.scrollIntoView({ block: 'center' })`);
    await T.shot('w88-title-links');
  });
};
