module.exports = (step, T) => {
  const { assert, tool } = T;
  step('W90 The message box never shrinks shut when resized off screen, and ❌ in the chat draws as the colour emoji', async () => {
    await T.openSession();
    const box = await T.js(`const was = msg.value, col = document.querySelector('#box'); col.style.display = 'none';
      msg.value = 'a draft that came back'; col.style.display = '';
      const tall = msg.offsetHeight; msg.value = 'a line\\n'.repeat(4); const taller = msg.offsetHeight;
      msg.value = 'a line\\n'.repeat(60); const tallest = msg.offsetHeight; msg.value = was; return { tall, taller, tallest };`);
    assert.ok(box.tall >= 28, `the box stays at least one line tall (${box.tall}px)`);
    assert.ok(box.taller > box.tall, `more lines make it taller (${box.taller}px)`);
    assert.equal(box.tallest, 180, 'it stops growing at 180px and scrolls');
    const r = tool(T.SESSION, 'send_message', { text: 'Emoji check\n❌ Missing, ⚠️ Partly' });
    assert.ok(!r.error, r.text);
    const NOTE = `[...document.querySelectorAll('#items .item.note')].find((n) => n.textContent.includes('Emoji check'))`;
    await T.until('the note shows', `!!${NOTE}`, 15000);
    assert.equal(await T.js(`return (await document.fonts.load('16px Emoji', '❌')).length`), 1, 'the colour emoji face covers ❌');
    await T.js(`${NOTE}.scrollIntoView({ block: 'center' })`);
    await T.shot('w90-box-and-emoji');
  });
};
