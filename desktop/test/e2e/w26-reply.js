module.exports = (step, T) => {
  const { assert, fs, path, fx } = T;
  const WORDS = 'Built on this machine.';
  const CLEAR = '#reply-strip button[aria-label="Clear the quote"]';
  const select = async (inside, words) => {
    await T.js(`[...document.querySelectorAll(${JSON.stringify(inside)})].find((e) => e.textContent.includes(${JSON.stringify(words)})).scrollIntoView({ block: 'center' })`);
    await T.sleep(400);
    return T.js(`const host = [...document.querySelectorAll(${JSON.stringify(inside)})].find((e) => e.textContent.includes(${JSON.stringify(words)}));
      const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT); let n; while ((n = walker.nextNode()) && !n.textContent.includes(${JSON.stringify(words)}));
      const at = n.textContent.indexOf(${JSON.stringify(words)});
      getSelection().setBaseAndExtent(n, at, n, at + ${JSON.stringify(words)}.length); host.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      return true`);
  };
  const pill = () => T.js(`const p = document.getElementById('reply-pill'); if (!p) return null; const r = p.getBoundingClientRect(), s = getSelection().rangeCount ? getSelection().getRangeAt(0).getBoundingClientRect() : null; return [[...p.querySelectorAll('button')].at(-1).dataset.tip === 'Ask in chat', r.bottom <= (s ? s.top : 1e9) + 1, !!p.querySelector('.icon')]`);

  step('w26 message times are hidden; a click on a message shows its time and a second click hides it; messages are closer together', async () => {
    await T.js(`document.querySelector('.egroup [data-tab-kind="chat"]')?.click()`);
    await T.until('notes are in the chat', `document.querySelectorAll('#chat .item.note').length >= 2`, 15000);
    await T.js(`document.querySelectorAll('#chat .item.show-time').forEach((e) => e.classList.remove('show-time'))`);
    assert.equal(await T.js(`return [...document.querySelectorAll('#chat .item .msg-time')].filter((e) => e.getClientRects().length).length`), 0, 'no time shows');
    assert.ok(await T.js(`return document.querySelectorAll('#chat .item.note .msg-time').length > 0`), 'the times are there, only hidden');
    await T.js(`const i = [...document.querySelectorAll('#chat .item.note')].find((e) => e.textContent.includes('${WORDS}')); i.scrollIntoView({ block: 'center' }); i.querySelector('.note-body').click()`);
    await T.until('its time shows', `[...document.querySelectorAll('#chat .item.note')].find((e) => e.textContent.includes('${WORDS}')).querySelector('.msg-time').getClientRects().length > 0`);
    await T.js(`[...document.querySelectorAll('#chat .item.note')].find((e) => e.textContent.includes('${WORDS}')).querySelector('.note-body').click()`);
    await T.until('a second click hides it', `[...document.querySelectorAll('#chat .item.note')].find((e) => e.textContent.includes('${WORDS}')).querySelector('.msg-time').getClientRects().length === 0`);
    await T.js(`const y = document.querySelector('#chat .item.you[data-time]'); y.scrollIntoView({ block: 'center' })`);
    assert.equal(await T.js(`return getComputedStyle(document.querySelector('#chat .item.you[data-time]'), '::after').content`), 'none', 'a line of yours shows no time');
    await T.js(`document.querySelector('#chat .item.you[data-time] .bubble').click()`);
    assert.match(await T.js(`return getComputedStyle(document.querySelector('#chat .item.you[data-time]'), '::after').content`), /^"\d{1,2}:\d{2}/, 'a click shows it');
    await T.js(`document.querySelector('#chat .item.you[data-time] .bubble').click()`);
    assert.equal(await T.js(`return getComputedStyle(document.querySelector('#chat .item.you[data-time]'), '::after').content`), 'none', 'and a second click hides it');
    assert.equal(await T.js(`return getComputedStyle(document.querySelector('#chat')).rowGap`), '8px', 'eight pixels between messages');
  });

  step('w26 selecting words in a note shows the selection toolbar above them; Esc hides it', async () => {
    await select('#chat .item.note', WORDS);
    await T.until('the pill shows', `!!document.getElementById('reply-pill')`);
    assert.deepEqual(await pill(), [true, true, true], 'the selection toolbar with its icons, above the words');
    await T.shot('w26-reply-pill');
    await T.js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
    await T.until('Esc hides it', `!document.getElementById('reply-pill')`);
  });

  step('w26 Ask in chat puts the words in a strip inside the top of the chat box, with an arrow, quotation marks and an x', async () => {
    await select('#chat .item.note', WORDS);
    await T.until('the pill shows', `!!document.getElementById('reply-pill')`);
    await T.click('#reply-pill [data-act="ask"]');
    await T.until('the strip shows', `!document.getElementById('reply-strip').hidden`);
    await T.until('the message box gets the keys', `document.activeElement.id === 'msg'`);
    assert.ok(await T.js(`return [...document.querySelectorAll('#reply-strip span')].some((s) => s.textContent === '“${WORDS}”')`), 'the words in quotation marks');
    assert.deepEqual(await T.js(`const s = document.getElementById('reply-strip').getBoundingClientRect(), b = document.getElementById('box').getBoundingClientRect(), m = document.getElementById('msg').getBoundingClientRect();
      return [!!document.querySelector('#reply-strip .icon'), !!document.querySelector(${JSON.stringify(CLEAR)}), s.top >= b.top, s.bottom <= m.top + 1, document.activeElement.id]`), [true, true, true, true, 'msg'], 'inside the top of the box, above the input, the input has the keys');
    await T.shot('w26-reply-strip');
    await T.click(CLEAR);
    await T.until('the x takes it away', `document.getElementById('reply-strip').hidden`);
  });

  step('w26 a message sent with the quote carries it first; the chat shows the quote as a small block; a click on it goes to the quoted message', async () => {
    await select('#chat .item.note', WORDS);
    await T.until('the pill shows', `!!document.getElementById('reply-pill')`);
    await T.click('#reply-pill [data-act="ask"]');
    await T.js(`msg.value = 'what does that mean?'; msg.dispatchEvent(new Event('input', { bubbles: true }))`);
    T.key('Enter');
    await T.until('the strip is empty again', `document.getElementById('reply-strip').hidden`);
    const sent = path.join(fx.g, 'talk-sent.jsonl');
    for (let i = 0; i < 60 && !(fs.existsSync(sent) && fs.readFileSync(sent, 'utf8').includes('what does that mean?')); i++) await T.sleep(100);
    assert.equal(fx.rows('talk-sent.jsonl').at(-1).text, `> ${WORDS}\nwhat does that mean?`, 'the quote first, then the user\'s words');
    await T.until('the sent message shows its quote', `[...document.querySelectorAll('#chat .item.you .reply-quote')].some((q) => q.textContent === '${WORDS}')`, 15000);
    assert.equal(await T.js(`const b = [...document.querySelectorAll('#chat .item.you')].find((e) => e.querySelector('.reply-quote')).querySelector('.bubble'); return b.textContent.includes('> ')`), false, 'the quote is a block, not "> " text');
    await T.js(`document.querySelector('#chat').scrollTop = document.querySelector('#chat').scrollHeight; [...document.querySelectorAll('#chat .reply-quote')].at(-1).click()`);
    await T.until('the quoted message is lit', `[...document.querySelectorAll('#chat .item.note')].some((e) => e.classList.contains('lit') && e.textContent.includes('${WORDS}'))`, 5000);
    await T.shot('w26-reply-sent');
  });

  step('w26 the pill shows in the user\'s own message too', async () => {
    await select('#chat .item.you', 'what does that mean?');
    await T.until('the pill shows', `!!document.getElementById('reply-pill')`);
    await T.js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  });

  step('w26 the chat box in focus has a thin, soft outline; Send is off while the box is empty or only spaces, and Enter sends nothing', async () => {
    const set = (v) => T.js(`const m = document.querySelector('#msg'); m.focus(); m.value = ${JSON.stringify(v)}; m.dispatchEvent(new Event('input', { bubbles: true }))`);
    await set('');
    assert.deepEqual(await T.js(`const s = getComputedStyle(document.querySelector('#box')); return [s.outlineWidth, s.outlineStyle, /0\\.4\\)$/.test(s.outlineColor)]`), ['1px', 'solid', true], 'focus: 1px of primary at 40%, no thick ring');
    assert.deepEqual(await T.js(`await document.fonts.load('500 14px Quicksand'); const m = getComputedStyle(document.querySelector('#msg')), n = getComputedStyle(document.querySelector('#chat .item.note .note-body')), on = getComputedStyle(document.body).getPropertyValue('--color-on-surface').trim();
      return [m.fontWeight, n.fontWeight, [...document.fonts].some((f) => f.family.replace(/'/g, '') === 'Quicksand' && f.weight === '500' && f.status === 'loaded'), getComputedStyle(document.querySelector('#chat .item.note .head .title')).fontWeight]`),
    ['500', '500', true, '600'], 'the chat box and an agent\'s note in Quicksand 500 (its own file loaded, not faked), the note\'s first line 600');
    assert.equal(await T.js(`const probe = document.createElement('span'); probe.style.color = 'var(--color-on-surface)'; document.body.append(probe); const c = getComputedStyle(probe).color; probe.remove(); return getComputedStyle(document.querySelector('#msg')).color === c`), true, 'the chat box\'s words in on-surface, full contrast');
    const calls = fx.calls().length;
    for (const v of ['', '   ']) {
      await set(v);
      assert.equal(await T.js(`return document.querySelector('#send').disabled`), true, `Send off for ${JSON.stringify(v)}`);
      T.key('Enter');
      await T.sleep(300);
      assert.deepEqual([fx.calls().length, await T.js(`return document.querySelector('#pending').childElementCount`)], [calls, 0], 'Enter sends nothing');
    }
    await set('a line');
    assert.equal(await T.js(`return document.querySelector('#send').disabled`), false, 'Send on once there is text');
    await set('');
    assert.equal(await T.js(`return document.querySelector('#send').disabled`), true);
  });

  step('w26 on a wide window the messages and the message box are one centred column of 800px at most; a session\'s warning is a small line that wraps', async () => {
    const size = T.win.getContentSize(), side = await T.js(`return S.layout.sideOpen`);
    const column = `const c = document.querySelector('#chat-box').getBoundingClientRect(), items = document.querySelector('#items').getBoundingClientRect(), box = document.querySelector('#composer').getBoundingClientRect();
      return [Math.round(items.width), Math.round(items.left - box.left), Math.round(items.right - box.right), Math.round((items.left - c.left) - (c.right - items.right))]`;
    const notice = 'Transcript saving is off, inherited CLAUDE_CODE_CHILD_SESSION marker · restart with CLAUDE_CODE_FORCE_SESSION_PERSISTENCE=1 to keep future transcripts';
    await T.size(1600, 1000);
    await T.js(`setLayout(Layout.layoutOf({ activity: S.layout.activity, sideOpen: false }))`);
    await T.until('the chat wider than the column', `document.querySelector('#chat-box').getBoundingClientRect().width > 900`);
    assert.deepEqual(await T.js(column), [800, 0, 0, 0], 'at 1600: the messages 800px wide, centred, the message box under them edge to edge');
    const warn = `S.team.team.coordinator.notice = ${JSON.stringify(notice)}; paintTop();`;
    assert.deepEqual(await T.js(`${warn}
      const a = document.querySelector('#alerts .alert-amber'), s = getComputedStyle(a), r = a.getBoundingClientRect(), items = document.querySelector('#items').getBoundingClientRect();
      return [s.fontSize, s.lineHeight, a.firstChild.textContent.endsWith('future transcripts'), a.scrollWidth <= a.clientWidth, Math.round(r.left - items.left)]`),
    ['13px', '20px', true, true, 0], 'the warning in the main screen window\'s body-small (a step under its 14px text), whole, inside the column');
    await T.shot('w26-chat-1600');
    await T.size(1100, 800);
    assert.ok(await T.js(`${warn} return document.querySelector('#alerts .alert-amber').getBoundingClientRect().height >= 32`), 'at 1100 the warning wraps to a second line');
    await T.shot('w26-chat-1100');
    await T.js(`delete S.team.team.coordinator.notice; paintTop(); setLayout({ ...S.layout, sideOpen: ${side} })`);
    await T.size(size[0], size[1]);
  });

  step('W26 a session\'s warning has a × ("Hide this warning"): it hides that warning, the same text stays hidden on the next refresh, and a new text shows again', async () => {
    const LINE = '#alerts [data-notice="coordinator"]';
    const warn = (text) => T.js(`S.team.team.coordinator.notice = ${JSON.stringify(text)}; paintTop(); return !!document.querySelector('${LINE}')`);
    assert.equal(await warn('Transcript saving is off'), true, 'the warning shows');
    assert.equal(await T.js(`return document.querySelector('${LINE} button').dataset.tip`), 'Hide this warning');
    await T.click(`${LINE} button`);
    await T.until('the warning hidden', `!document.querySelector('${LINE}')`);
    await T.js(`refreshTeam()`);
    await T.sleep(800);
    assert.equal(await warn('Transcript saving is off'), false, 'the same text stays hidden after a refresh');
    assert.equal(await warn('Transcript saving is off again'), true, 'a new text shows again');
    await T.js(`delete S.team.team.coordinator.notice; paintTop()`);
  });

  step('w26 a note that answers a long message of yours starts with a small reply link, the whole message in its tooltip; a click goes to that message and lights it up', async () => {
    const LOG = `here is the log from the retry run: ${'error at line 12 of the retry code, the request gave up after one try. '.repeat(30)}`;
    const at = (s) => new Date(Date.now() + s * 1000).toISOString().replace(/\.\d+Z$/, 'Z');
    const row = (r) => `${JSON.stringify(r)}\n`;
    fs.appendFileSync(path.join(fx.g, 'talk-sent.jsonl'), row({ at: at(1), text: LOG }) + row({ at: at(2), text: 'and the tests?' }));
    const n = fx.rows('talk-sent.jsonl').length - 1, BAR = `#chat .item.note [data-reply-to="u${n}"]`;
    const body = '**The retry log: one cause**\n**What happened:**\n- The retry gives up after one try.\n**Nothing needed**';
    fs.appendFileSync(path.join(fx.g, 'inbox.jsonl'), row({ at: at(3), from: 'coordinator', kind: 'info', by: 'test', re: n, asked: LOG, text: body })
      + row({ at: at(4), from: 'coordinator', kind: 'info', by: 'test', asked: 'an old question', text: body.replace('one cause', 'an old answer') }));
    await T.until('the reply link shows', `!!document.querySelector('${BAR}')`, 15000);
    await T.js(`document.querySelector('${BAR}').scrollIntoView({ block: 'start' })`);
    await T.sleep(400);
    assert.deepEqual(await T.js(`const bar = document.querySelector('${BAR}'), [glyph, words] = bar.children, r = bar.getBoundingClientRect(), c = document.querySelector('#chat').getBoundingClientRect();
      const card = bar.closest('.item.note'), k = card.getBoundingClientRect(), s = getComputedStyle(card), probe = document.createElement('span');
      probe.style.color = 'var(--color-primary)'; document.body.append(probe); const primary = getComputedStyle(probe).color; probe.remove();
      return [glyph.textContent, words.textContent, card.firstElementChild === bar ? 'top' : 'not top', r.height <= 20, getComputedStyle(bar).backgroundColor, getComputedStyle(bar).color === primary,
        r.width <= words.scrollWidth + glyph.getBoundingClientRect().width + 8, r.left >= k.left + parseFloat(s.paddingLeft) - 1 && r.right <= k.right - parseFloat(s.paddingRight) + 1,
        r.top >= c.top - 1 && r.bottom <= c.bottom + 1, bar.dataset.tip.includes(${JSON.stringify(`Your message ${n}: "${LOG}"`)}), bar.dataset.tip.startsWith('Click to go to your message')]`),
    ['reply', 'here is the log from the retry run:…', 'top', true, 'rgba(0, 0, 0, 0)', true, true, true, true, true, true],
    'a reply icon and the message\'s whole words within 40 characters, then "…", on one line, primary, no box, as wide as its words, inside the card, on screen; the number, the whole message and what a click does in the tooltip');
    assert.equal(await T.js(`return !!document.querySelector('${BAR}').closest('.item.note').textContent.includes('You asked')`), false, 'no "You asked" text in the card');
    await T.shot('w26-reply-bar');
    await T.js(`document.querySelector('${BAR}').click()`);
    const lit = `const m = document.querySelector('#chat [data-msg="u${n}"]'), r = m.getBoundingClientRect(), c = document.querySelector('#chat').getBoundingClientRect();
      return m.classList.contains('lit') && r.bottom > c.top && r.top < c.bottom`;
    await T.until('the message is lit and in view', () => T.js(lit), 5000);
    await T.shot('w26-reply-bar-lit');
    const old = `[...document.querySelectorAll('#chat .item.note')].find((e) => e.textContent.includes('an old answer')).querySelector('[data-tip]')`;
    assert.deepEqual(await T.js(`const b = ${old}; return [b.children[1].textContent, b.dataset.tip.startsWith('Your message is not loaded in this chat, so a click does nothing.')]`), ['an old question', true], 'a link with no message number shows the first words and says a click does nothing');
    await T.js(`document.querySelectorAll('#chat .item.lit').forEach((e) => e.classList.remove('lit')); ${old}.click()`);
    await T.sleep(300);
    assert.equal(await T.js(`return document.querySelectorAll('#chat .item.lit').length`), 0, 'and it does nothing');
  });
};
