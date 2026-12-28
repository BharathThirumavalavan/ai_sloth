const assert = require('node:assert/strict');

module.exports = (step, T) => {
  const titles = () => T.js(`return [...document.querySelectorAll('#chat-prompt [data-section] > div:first-child > span')].map((s) => s.textContent)`);
  const section = (title) => `[...document.querySelectorAll('#chat-prompt [data-section]')].find((s) => s.querySelector('div:first-child > span')?.textContent === ${JSON.stringify(title)})`;
  const key = (target, k) => T.js(`${target}.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, bubbles: true, cancelable: true })); return 1`);
  const write = (target, text) => T.js(`const t = ${target}; t.focus(); t.value = ${JSON.stringify(text)}; t.dispatchEvent(new Event('input')); return 1`);
  const menuRows = () => T.js(`return [...document.querySelectorAll('[aria-label="Section titles"] [role=menuitem]')].map((r) => r.textContent.replace(/^add/, ''))`);
  const onScreen = (sel) => T.js(`return [...document.querySelectorAll(${JSON.stringify(sel)})].map((e) => {
    const r = e.getBoundingClientRect(), hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
    return r.width > 4 && r.top >= 0 && r.bottom <= innerHeight && r.right <= innerWidth && (hit === e || e.contains(hit)) ? '' : (e.getAttribute('aria-label') || e.textContent.trim());
  }).filter(Boolean)`);

  const pressCard = async (open) => {
    await T.click('#attach');
    const row = `document.querySelector('[role=menu][aria-label="Add to the message"] [data-value="prompt-card"]')`;
    await T.until('the menu says whether the card is open', `${row}?.getAttribute('aria-checked') === '${open}'`);
    await T.js(`${row}.click(); return 1`);
  };

  step('W61 the prompt card: opens above the chat box from the + menu, Goal is fixed, titles rename in place, sections delete and add from suggestions or typed', async () => {
    await T.js(`go('chat'); msg.value = 'typed in the box'; sendReady(); return 1`);
    await pressCard(false);
    await T.until('the card open', `!!document.querySelector('#chat-prompt')`);
    assert.deepEqual(await titles(), ['Goal', 'Context', 'Output']);
    assert.deepEqual(await T.js(`const g = ${section('Goal')}; return [!!g.querySelector('[aria-label="Delete section"]'), g.querySelector('span').getAttribute('role')]`), [false, null], 'Goal has no delete and a fixed title');
    assert.equal(await T.js(`return document.activeElement === ${section('Goal')}.querySelector('textarea')`), true, 'Goal takes the focus');
    assert.equal(await T.js(`return PC.send.disabled`), true, 'Send is off while every section is empty');
    const place = await T.js(`const c = document.querySelector('#chat-prompt').getBoundingClientRect(), b = document.querySelector('#box').getBoundingClientRect();
      return [c.bottom <= b.top, b.top - c.bottom < 16, Math.round(c.width) === Math.round(b.width) || [c.left, c.width, b.left, b.width], msg.value]`);
    assert.deepEqual(place, [true, true, true, 'typed in the box'], 'right above the chat box, as wide, and the typed message stays');
    assert.equal(await T.js(`return getComputedStyle(${section('Goal')}.querySelector('textarea').parentElement.parentElement).height`), '32px', 'an empty field is 32 px tall');

    await T.js(`addFiles([new File(['the notes'], 'notes.txt', { type: 'text/plain' })], pcTo(PC.sections[1])); return 1`);
    await T.until('the file is a chip inside the Context field', `${section('Context')}.querySelector('[aria-label="Remove notes.txt"]') && !PC.sections[1].files[0].busy`);
    await T.js(`addFiles([new File(['x'], 'extra.txt', { type: 'text/plain' })], pcTo(PC.sections[1])); addFiles([new File(['y'], 'tray.txt', { type: 'text/plain' })]); return 1`);
    await T.until('one more chip in the field, one in the chat box tray', `PC.sections[1].files.length === 2 && !PC.sections[1].files[1].busy && document.querySelectorAll('#tray .chip:not(.busy)').length === 1`);
    await T.js(`${section('Context')}.querySelector('[aria-label="Remove extra.txt"]').click(); document.querySelector('#tray .chip .remove').click(); return 1`);
    assert.deepEqual(await T.js(`return [PC.sections[1].files.map((a) => a.name), S.attachments.length, document.querySelector('#tray').hidden]`), [['notes.txt'], 0, true], 'each chip removes only its own file');
    await write(`${section('Goal')}.querySelector('textarea')`, 'Retry the login once when the token has expired.');
    assert.equal(await T.js(`return PC.send.disabled`), false, 'Send is on once a section has text');
    await T.js(`${section('Output')}.querySelector('[aria-label="Delete section"]').focus(); return 1`);
    await T.until('delete shows on focus', `getComputedStyle(${section('Output')}.querySelector('[aria-label="Delete section"]')).opacity === '1'`);
    assert.equal(await T.js(`return getComputedStyle(${section('Context')}.querySelector('[aria-label="Delete section"]')).opacity`), '0', 'and stays hidden elsewhere');
    assert.deepEqual(await onScreen('#chat-prompt button, #chat-prompt textarea, #attach'), [], 'every control is whole on screen');
    await T.shot('w61-prompt-card-open');

    await T.js(`${section('Context')}.querySelector('[role=button]').click(); return 1`);
    await write(`document.querySelector('#chat-prompt input')`, 'Background');
    await key(`document.querySelector('#chat-prompt input')`, 'Enter');
    assert.deepEqual(await titles(), ['Goal', 'Background', 'Output'], 'renamed in place');
    await T.js(`${section('Background')}.querySelector('[role=button]').click(); return 1`);
    await write(`document.querySelector('#chat-prompt input')`, 'Ignored');
    await key(`document.querySelector('#chat-prompt input')`, 'Escape');
    assert.deepEqual(await titles(), ['Goal', 'Background', 'Output'], 'Esc keeps the old title');
    assert.equal(await T.js(`return !!document.querySelector('#chat-prompt')`), true, 'Esc in a title does not close the card');

    await T.js(`${section('Output')}.querySelector('[aria-label="Delete section"]').click(); return 1`);
    assert.deepEqual(await titles(), ['Goal', 'Background'], 'deleted');

    await T.js(`[...document.querySelectorAll('#chat-prompt button')].find((b) => b.textContent.includes('Add section')).click(); return 1`);
    await write(`document.querySelector('#chat-prompt input')`, 'Do');
    await T.until('the suggestions', `document.querySelectorAll('[aria-label="Section titles"] [role=menuitem]').length === 2`);
    assert.deepEqual(await menuRows(), ['Done when', 'Add “Do” as a new section']);
    assert.deepEqual(await onScreen('[aria-label="Section titles"] [role=menuitem]'), [], 'the suggestions are whole on screen');
    await T.shot('w61-prompt-card-add-section');
    await key(`document.querySelector('#chat-prompt input')`, 'Enter');
    assert.deepEqual(await titles(), ['Goal', 'Background', 'Done when'], 'Enter picks the highlighted suggestion');
    await T.until('the new field takes the focus, the menu is gone', `document.activeElement === ${section('Done when')}.querySelector('textarea') && !document.querySelector('[aria-label="Section titles"]')`);

    await T.js(`[...document.querySelectorAll('#chat-prompt button')].find((b) => b.textContent.includes('Add section')).click(); return 1`);
    await write(`document.querySelector('#chat-prompt input')`, '');
    assert.deepEqual(await menuRows(), ['Case', 'Scope', 'Constraints', 'Examples', 'Out of scope'], 'suggestions leave out the sections already there');
    await write(`document.querySelector('#chat-prompt input')`, 'Risks');
    assert.deepEqual(await menuRows(), ['Add “Risks” as a new section']);
    await key(`document.querySelector('#chat-prompt input')`, 'Enter');
    assert.deepEqual(await titles(), ['Goal', 'Background', 'Done when', 'Risks'], 'a typed heading becomes a section');
    await write(`${section('Done when')}.querySelector('textarea')`, '  An expired token retries once.  ');
  });

  step('W61 the prompt card sends Markdown of the filled sections with their files through the chat\'s send, then closes and resets; Esc and the + menu close it', async () => {
    T.fs.writeFileSync(T.path.join(T.fx.hcDir, 'fail'), '');
    await T.js(`PC.send.click(); return 1`);
    await T.statusIs('says not sent', 'Not sent');
    assert.deepEqual(await T.js(`return [!!document.querySelector('#chat-prompt'), PC.sections.map((s) => [s.title, s.text.trim(), s.files.length]), PC.send.disabled, msg.value, S.attachments.length]`),
      [true, [['Goal', 'Retry the login once when the token has expired.', 0], ['Background', '', 1], ['Done when', 'An expired token retries once.', 0], ['Risks', '', 0]], false, 'typed in the box', 0],
      'a failed send keeps the card as it was and leaves the chat box alone');
    T.fs.rmSync(T.path.join(T.fx.hcDir, 'fail'));
    const before = T.fx.calls().length;
    await T.js(`PC.send.click(); return 1`);
    await T.until('sent', `!document.querySelector('#chat-prompt')`, 10000);
    const sends = T.fx.calls().slice(before).filter((c) => c[0] === 'send');
    assert.equal(sends.length, 1);
    assert.match(sends[0][2], /\] ## Goal\nRetry the login once when the token has expired\.\n\n## Done when\nAn expired token retries once\.\n\[attached by the user, [^\]]*-notes\.txt\]\nWorking mode: Hands on$/,
      'empty sections left out, the Background file attached');
    assert.equal(await T.js(`return msg.value`), 'typed in the box', 'the chat box keeps its own text');

    await pressCard(false);
    await T.until('open again', `!!document.querySelector('#chat-prompt')`);
    assert.deepEqual(await titles(), ['Goal', 'Context', 'Output'], 'reset to the three defaults');
    assert.equal(await T.js(`return PC.sections.every((s) => !s.text && !s.files.length)`), true);
    await key(`document.activeElement`, 'Escape');
    await T.until('Esc closes it', `!document.querySelector('#chat-prompt')`);
    await pressCard(false);
    await T.until('open', `!!document.querySelector('#chat-prompt')`);
    await pressCard(true);
    await T.until('the menu closes it', `!document.querySelector('#chat-prompt')`);
    await pressCard(false);
    await T.until('open once more', `!!document.querySelector('#chat-prompt')`);
    await T.js(`PC.sections[0].text = 'kept words'; return 1`);
    await T.shot('w61-close');
    T.mouseClick(...await T.js(`const r = document.querySelector('#chat-prompt [aria-label="Close (Esc)"]').getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]`));
    await T.until('its × closes it', `!document.querySelector('#chat-prompt')`);
    assert.equal(await T.js(`const kept = PC.sections[0].text; PC.sections = pcFresh(); return kept`), 'kept words', 'what was typed stays for the next time');
    await T.js(`msg.value = ''; sendReady(); return 1`);
  });
};
