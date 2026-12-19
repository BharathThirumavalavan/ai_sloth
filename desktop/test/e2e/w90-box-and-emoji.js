module.exports = (step, T) => {
  const { assert, tool } = T;
  step('W90 The message box never shrinks shut when resized off screen, and ❌ in the chat draws as the colour emoji', async () => {
    await T.openSession();
    const box = await T.js(`const was = msg.value, col = document.querySelector('#box'); col.style.display = 'none';
      msg.value = 'a draft that came back'; grow(); col.style.display = '';
      const out = { inline: msg.style.height, tall: msg.offsetHeight }; msg.value = was; grow(); return out;`);
    assert.notEqual(box.inline, '0px', 'resizing while hidden leaves the height alone');
    assert.ok(box.tall >= 28, `the box stays at least one line tall (${box.tall}px)`);
    const r = tool(T.SESSION, 'send_message', { text: 'Emoji check\n❌ Missing, ⚠️ Partly' });
    assert.ok(!r.error, r.text);
    const NOTE = `[...document.querySelectorAll('#items .item.note')].find((n) => n.textContent.includes('Emoji check'))`;
    await T.until('the note shows', `!!${NOTE}`, 15000);
    assert.equal(await T.js(`return (await document.fonts.load('16px Emoji', '❌')).length`), 1, 'the colour emoji face covers ❌');
    await T.js(`${NOTE}.scrollIntoView({ block: 'center' })`);
    await T.shot('w90-box-and-emoji');
  });
};
