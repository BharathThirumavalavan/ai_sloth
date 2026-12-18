const LONG = 'Claude.ai and ChatGPT — I would say, we need to compare the chat experience, mostly on how to make it readable, from the LLM point of view how to create a output from LLM that is easy to reach and does not bloat the user with context.';
const ASKS = [
  { question: 'Which chats should I compare ai_sloth with?', choices: ['Claude.ai and ChatGPT', 'Something else (type it)'], answer: 'one' },
  { question: 'What part of the chat matters most?', choices: ['Readability', 'Speed'], answer: 'one' },
  { question: 'Is there a screen showing the problem?', choices: [], answer: 'text' },
  { question: 'Which copy do I change?', choices: ['alpha-int', 'Another folder'], answer: 'one' },
];

module.exports = (step, T) => {
  const { assert, fs, path, tool } = T;
  const SHOTS = process.env.PANE_SHOTS;
  const shot = async (name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); fs.writeFileSync(path.join(SHOTS, `${name}.png`), (await T.wc.capturePage()).toPNG()); } };
  const NOTE = `[...document.querySelectorAll('#items .item.note')].find((n) => n.textContent.includes('Four questions before I plan'))`;

  step('W84 questions stay in the chat with the Progress pane open, and answered rows fit their width', async () => {
    await T.closeAllTabs();
    await T.openSession();
    await T.js('await setPane(true); return 1');
    assert.ok(!tool(T.SESSION, 'send_message', { text: 'Four questions before I plan.', ask: ASKS }).error);
    await T.until('the questions under the message', `!!${NOTE}?.querySelector('.answer-form')`, 15000);
    await T.js(`${NOTE}.scrollIntoView({ block: 'start' }); return 1`);
    await T.sleep(400);
    await shot('w84-open-asked');
    const asked = await T.js(`return [!!document.querySelector('#progress-pane .answer-form'), !!document.querySelector('#needs-you')]`);
    assert.deepEqual(asked, [false, false], 'no question form in the pane and no Needs you section');
    await T.js(`const f = ${NOTE}.querySelector('.answer-form'); f.querySelector('.ask-choice').click(); f.querySelector('.ask-text').value = ${JSON.stringify(LONG)}; f.dispatchEvent(new Event('input')); return 1`);
    await T.js(`${NOTE}.querySelector('.ask-send').click(); return 1`);
    const LINE = `[...document.querySelectorAll('#items [data-activity]')].find((a) => a.textContent.includes('Claude.ai and ChatGPT'))`;
    await T.until('the answered activity line', `!!${LINE}`, 15000);
    await T.js(`${LINE}.scrollIntoView({ block: 'center' }); return 1`);
    await T.sleep(600);
    await shot('w84-open-answered');
    const fits = (box) => T.js(`const b = document.querySelector('${box}').getBoundingClientRect(), bad = []; for (const el of document.querySelectorAll('${box} *')) { const r = el.getBoundingClientRect();
      if (r.width && el.textContent.trim() && (r.right > b.right + 1 || (r.width < 16 && r.height > 120))) bad.push(el.tagName + '.' + el.className.slice(0, 40) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height)); } return bad.slice(0, 5)`);
    const chat = await T.js(`const c = document.querySelector('#chat'); return c.scrollWidth <= c.clientWidth`);
    assert.deepEqual([chat, await fits('#chat')], [true, []], 'the chat never scrolls sideways and nothing passes its right edge');
    if (await T.js(`return ${LINE}.tagName === 'BUTTON'`)) {
      await T.js(`${LINE}.click(); return 1`);
      await T.sleep(800);
      await shot('w84-pane-opened');
      assert.deepEqual(await fits('#progress-pane'), [], 'the opened answer in the pane: no letter-per-line title, nothing past its edge');
    }
  });
};
