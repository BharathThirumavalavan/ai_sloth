module.exports = (step, T) => {
  const { assert, fs, path, fx, tool } = T;
  const S1 = T.SESSION, now = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const note = (words) => `[...document.querySelectorAll('#items .item.note')].findLast((n) => n.textContent.includes(${JSON.stringify(words)}))`;
  const say = async (text, words) => {
    fs.appendFileSync(path.join(fx.g, 'inbox.jsonl'), `${JSON.stringify({ at: now(), from: S1, kind: 'info', by: 'test', text })}\n`);
    await T.until(words, `!!${note(words)}`, 15000);
  };
  const look = async (words, name) => {
    await T.js(`S.stick = false; ${note(words)}.scrollIntoView({ block: 'center' }); return 1`);
    await T.sleep(500);
    await T.shot(`w129-${name}`);
  };
  const fits = (words) => T.js(`const chat = $('#chat'), box = ${note(words)}, edge = box.getBoundingClientRect().right + 1;
    return [chat.scrollWidth <= chat.clientWidth, [...box.querySelectorAll('[data-code-box], [data-code-box] *, [data-cites]')].filter((el) => el.getBoundingClientRect().right > edge).length]`);
  const mouse = (x, y) => T.wc.sendInputEvent({ type: 'mouseMove', x: Math.round(x), y: Math.round(y) });
  const middle = (el) => T.js(`const r = ${el}.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]`);
  const PILL = (words, n = 0) => `${note(words)}.querySelectorAll('[data-cites]')[${n}]`, CARD = `document.querySelector('[data-source-card]:not([inert])')`;
  const closed = () => T.until('the card is gone', `!document.querySelector('[data-source-card]')`, 4000);
  const looks = async (words, name) => {
    const win = T.wc.getOwnerBrowserWindow(), size = win.getContentSize();
    await look(words, `${name}-dark`);
    try {
      await T.js(`Settings.applyTheme({ background: '#f8f9fa' }); return 1`);
      await look(words, `${name}-light`);
      await T.js('Settings.applyTheme(); return 1');
      win.setContentSize(720, 760);
      await T.until('the window is narrow', 'innerWidth <= 720');
      await look(words, `${name}-narrow`);
      assert.deepEqual(await fits(words), [true, 0], `${name} in a narrow window: nothing passes the edge`);
    } finally {
      await T.js('Settings.applyTheme(); return 1');
      win.setContentSize(...size);
      await T.sleep(400);
    }
  };

  const LONG = `const long = '${'wide '.repeat(60)}';`;
  const CODE = `const retries = 3; // times\n\n\tif (retries > 2) greet('crew');\n${LONG}`;

  step('W129 code in a message is one card: its language, numbers that are not copied, colours, wrapped lines', async () => {
    await T.closeAllTabs();
    await T.openSession();
    await say('Install Dialog, then open it from `site-header.tsx`.\n\n```bash\nnpx shadcn@latest add dialog\n```\n\nWrap the button in a `DialogTrigger` and put the form in `DialogContent`.', 'Install Dialog');
    await say(`The retry rule is short\n\n\`\`\`ts\n${CODE}\n\`\`\`\n\nWithout a language:\n\n\`\`\`\nplain words\n\`\`\``, 'The retry rule is short');
    await T.until('both coloured', `${note('Install Dialog')}.querySelectorAll('pre.coloured').length === 1 && ${note('The retry rule is short')}.querySelectorAll('pre.coloured').length === 1`, 15000);
    const BOX = `${note('The retry rule is short')}.querySelector('[data-code-box]')`;
    const seen = await T.js(`const box = ${BOX}, pre = box.querySelector('pre'), rows = [...pre.children], spans = [...pre.querySelectorAll('span span span')];
      return { names: [...document.querySelectorAll('#items [data-code-box]')].slice(-3).map((b) => b.firstChild.firstChild.textContent), text: pre.textContent,
        numbers: rows.map((r) => getComputedStyle(r, '::before').content.split(' / ')[0]), colours: new Set(spans.map((s) => getComputedStyle(s).color)).size,
        tall: rows.at(-1).getBoundingClientRect().height > rows[0].getBoundingClientRect().height * 1.5, empty: rows[1].getBoundingClientRect().height === rows[0].getBoundingClientRect().height,
        font: getComputedStyle(pre).fontFamily.startsWith('"JetBrains Mono"') }`);
    assert.deepEqual(seen.names, ['bash', 'TypeScript', 'Code']);
    assert.equal(seen.text, CODE, 'the card holds the exact text, without the numbers');
    assert.deepEqual(seen.numbers, ['"1"', '"2"', '"3"', '"4"'], 'a wrapped line has one number');
    assert.ok(seen.colours >= 3, `${seen.colours} colours`);
    assert.deepEqual([seen.tall, seen.empty, seen.font], [true, true, true], 'the long line wraps, an empty one keeps its height');
    assert.ok(await T.js(`return new Set([...${note('Install Dialog')}.querySelectorAll('pre span span span')].map((s) => getComputedStyle(s).color)).size >= 2`), 'a one-line command is coloured');
    assert.equal(await T.js(`return new Set([...${note('Install Dialog')}.querySelectorAll('code')].map((c) => getComputedStyle(c).backgroundColor)).size`), 1, 'inline code has its chip in the first line too');
    assert.deepEqual(await fits('The retry rule is short'), [true, 0]);
    const copied = await T.js(`getSelection().selectAllChildren(${BOX}.querySelector('pre')); const said = String(getSelection()); getSelection().removeAllRanges(); return said`);
    assert.equal(copied.trimEnd(), CODE, 'a selection has no numbers and no extra lines');
  });

  step('W129 Copy gives the exact code and says Copied for a moment', async () => {
    const BOX = `${note('The retry rule is short')}.querySelector('[data-code-box]')`, given = [];
    T.wc.ipc.handle('copy', (_e, text) => { given.push(text); });
    try {
      await look('The retry rule is short', 'before-copy');
      await T.js(`${BOX}.scrollIntoView({ block: 'center' }); ${BOX}.querySelector('[aria-label="Copy code"]').click(); return 1`);
      await T.until('Copied', `!!${BOX}.querySelector('[aria-label="Copied"]')`, 2000);
      assert.equal(await T.js(`return ${BOX}.querySelector('[aria-label="Copied"] .icon').textContent`), 'check');
      await T.shot('w129-copied');
      await T.until('Copy again', `!!${BOX}.querySelector('[aria-label="Copy code"]')`, 4000);
    } finally { T.wc.ipc.removeHandler('copy'); }
    assert.deepEqual(given, [CODE]);
  });

  step('W129 the code card in dark, light and a narrow window; its words read on both', async () => {
    const contrast = () => T.js(`const seen = (c) => { const x = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d'); x.fillStyle = c; x.fillRect(0, 0, 1, 1); return [...x.getImageData(0, 0, 1, 1).data].slice(0, 3); };
      const lum = (c) => seen(c).map((v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
      const box = ${note('The retry rule is short')}.querySelector('[data-code-box]'), back = lum(getComputedStyle(box).backgroundColor);
      return Math.min(...[...box.querySelectorAll('pre span span span')].map((s) => { const f = lum(getComputedStyle(s).color); return (Math.max(f, back) + 0.05) / (Math.min(f, back) + 0.05); }))`);
    const dark = await contrast();
    await T.js(`Settings.applyTheme({ background: '#f8f9fa' }); return 1`);
    const light = await contrast();
    await T.js('Settings.applyTheme(); return 1');
    assert.ok(light >= 4.5, `light ${light}`);
    assert.ok(dark >= 3, `dark ${dark}, a comment is the quietest`);
    await looks('Install Dialog', 'command');
    await looks('The retry rule is short', 'code');
  });

  step('W129 over 24 lines are cut with Show all; a doc shows the same card, whole', async () => {
    const lines = Array.from({ length: 40 }, (_, i) => `row_${i + 1} = ${i}`).join('\n');
    await say(`A long file\n\n\`\`\`python\n${lines}\n\`\`\``, 'A long file');
    const PRE = `${note('A long file')}.querySelector('pre')`, MORE = `[...${note('A long file')}.querySelectorAll('button')].find((b) => b.textContent === 'Show all 40 lines')`;
    await look('A long file', 'long');
    assert.equal(await T.js(`return ${PRE}.scrollHeight > ${PRE}.clientHeight && !!${MORE}`), true);
    await T.js(`${MORE}.click(); return 1`);
    assert.equal(await T.js(`return ${PRE}.scrollHeight === ${PRE}.clientHeight && !${MORE}`), true);
    assert.ok(!tool(S1, 'add_doc', { title: 'Code in a doc', text: `# Code\n\n\`\`\`python\n${lines}\n\`\`\`\n` }).error);
    await T.until('listed', `!!document.querySelector('#grp-taskdocs [data-id="code-in-a-doc"]')`, 10000);
    await T.js(`openDoc('code-in-a-doc'); return 1`);
    const DOC = `document.querySelector('.view-taskdoc [data-doc="code-in-a-doc"]')`;
    await T.until('coloured in the doc', `!!${DOC}?.querySelector('[data-code-box] pre.coloured')`, 15000);
    assert.deepEqual(await T.js(`return [${DOC}.querySelector('[data-code-box]').firstChild.firstChild.textContent, [...${DOC}.querySelectorAll('[data-code-box] button')].map((b) => b.getAttribute('aria-label'))]`), ['Python', ['Copy code']]);
    await T.shot('w129-doc');
    await T.js(`showTab('chat'); return 1`);
  });

  const CITED = ['Dialogs keep the focus until they close[^m3].', '', 'Esc closes one, and a click outside too[^m3][^file] [^plan]. The rest of this line only shows that the text goes on after the label.', '',
    'The staging run agrees[^run]. This one has no note[^none], this one an empty note[^void].', '', '**Sources**', '- https://m3.material.io/components/dialogs', '- https://example.com/more', '',
    '[^m3]: [Dialogs, Material 3](https://m3.material.io/components/dialogs) "Dialogs hold focus until dismissed"', '[^file]: w129.ts:2 "greet(crew)"', '[^plan]: doc:code-in-a-doc', '[^run]: Seen in the **staging** run at 15:10', '[^void]:'].join('\n');

  step('W129 a footnote is a small label after its words; those together are one with +2; a broken one stays text', async () => {
    fs.writeFileSync(path.join(fx.repo, 'w129.ts'), 'const a = 1;\ngreet(crew);\n');
    await say(`How a dialog closes[^m3]\n\n${CITED}`, 'How a dialog closes');
    await look('How a dialog closes', 'cite');
    const N = note('How a dialog closes');
    assert.deepEqual(await T.js(`return [...${N}.querySelectorAll('[data-cites]')].map((p) => [...p.children].map((c) => c.textContent).join(' '))`),
      ['m3.material.io', 'm3.material.io', 'm3.material.io +2', 'Seen in the staging run at 15:10']);
    assert.deepEqual(await T.js(`const n = ${N}; return [n.querySelectorAll('.footnotes, sup').length, n.textContent.includes('[^none]'), n.textContent.includes('[^void]'), n.textContent.includes('[^m3]'), n.querySelector('[data-sources]').textContent.includes('example.com'), n.querySelector('[data-sources]').textContent.includes('m3.material')]`),
      [0, true, true, false, true, false], 'Sources keeps only what no label names');
    assert.deepEqual(await T.js(`const p = ${PILL('How a dialog closes', 2)}, line = document.createRange(); line.selectNodeContents(p.previousSibling); const a = [...line.getClientRects()].at(-1), b = p.getBoundingClientRect();
      return [b.height, a.top < b.bottom && b.top < a.bottom || b.top >= a.bottom, p.getAttribute('aria-label')]`), [20, true, 'Source: m3.material.io and 2 more']);
    await looks('How a dialog closes', 'cite');
  });

  step('W129 the mouse opens a label\'s card, which stays while the mouse is on it; its title opens the source', async () => {
    const opened = [];
    await look('How a dialog closes', 'cite');
    mouse(...await middle(PILL('How a dialog closes', 1)));
    await T.until('the card', `!!${CARD}`, 4000);
    await T.sleep(400);
    assert.deepEqual(await T.js(`return [...${CARD}.querySelector('[data-source]').children].map((c) => c.textContent)`), ['Dialogs, Material 3', 'https://m3.material.io/components/dialogs', '“Dialogs hold focus until dismissed”']);
    await T.shot('w129-card-web');
    mouse(...await middle(`${CARD}.querySelector('[data-quote]')`));
    await T.sleep(600);
    assert.ok(await T.js(`return !!${CARD}`), 'still open under the mouse');
    await T.js(`window.w129open = M3.openSource; return 1`);
    try {
      await T.js(`window.w129got = []; M3.openSource = (s) => window.w129got.push(s.kind + ' ' + s.ref); ${CARD}.querySelector('button').click(); return 1`);
      opened.push(...await T.js('return window.w129got'));
    } finally { await T.js('M3.openSource = window.w129open; return 1'); }
    assert.deepEqual(opened, ['web https://m3.material.io/components/dialogs']);
    await closed();
    mouse(...await middle(PILL('How a dialog closes', 3)));
    await T.until('the plain note', `${CARD}?.textContent === 'Seen in the staging run at 15:10'`, 4000);
    mouse(5, 5);
    await closed();
  });

  step('W129 the keyboard: focus shows the card, Enter goes into it, next and previous turn, Esc closes; a file opens at its line', async () => {
    await T.js(`${PILL('How a dialog closes', 1)}.focus(); return 1`);
    T.key('Tab');
    await T.until('the label has the focus and its card', `document.activeElement === ${PILL('How a dialog closes', 2)} && !!${CARD}`, 4000);
    T.key('Enter');
    await T.until('the focus is in the card', `${CARD}?.contains(document.activeElement)`, 4000);
    await T.sleep(400);
    assert.deepEqual(await T.js(`return [${CARD}.getAttribute('role'), ${CARD}.getAttribute('aria-label'), ${CARD}.querySelector('[role=status]').textContent, ${PILL('How a dialog closes', 2)}.getAttribute('aria-expanded')]`), ['dialog', 'Sources', '1 of 3', 'true']);
    await T.shot('w129-card-many');
    await T.js(`${CARD}.querySelector('[aria-label="Next page"]').click(); return 1`);
    await T.sleep(400);
    assert.deepEqual(await T.js(`const page = [...${CARD}.querySelectorAll('[data-page]')].find((p) => !p.classList.contains('invisible')); return [${CARD}.querySelector('[role=status]').textContent, [...page.querySelector('[data-source]').children].map((c) => c.textContent)]`), ['2 of 3', ['w129.ts:2', '“greet(crew)”']]);
    await T.shot('w129-card-file');
    await T.js(`${CARD}.querySelector('[aria-label="Next page"]').focus(); return 1`);
    T.key('Escape');
    await closed();
    await T.sleep(400);
    assert.equal(await T.js(`return document.activeElement === ${PILL('How a dialog closes', 2)} && !${CARD}`), true, 'back on the label, and the card stays closed');
    await T.js(`Settings.applyTheme({ background: '#f8f9fa' }); ${PILL('How a dialog closes', 2)}.click(); return 1`);
    await T.until('the card again', `!!${CARD}`, 4000);
    await T.shot('w129-card-light');
    await T.js(`Settings.applyTheme(); ${CARD}.querySelectorAll('[data-page]')[1].querySelector('button').click(); return 1`);
    await closed();
    await T.until('the file at line 2', `D.code?.getModel()?.uri.path === '/w129.ts' || [...G.values()].some((g) => g.code?.getModel()?.uri.path.endsWith('w129.ts') && g.code.getPosition().lineNumber === 2)`, 10000);
  });

  step('W129 building blocks: a code block is the same card, and a footnote of the message shows in a text block', async () => {
    const sent = tool(S1, 'send_message', { text: 'The request in blocks\n\n[^1]: https://example.com/spec "email is required"', blocks: [{ type: 'text', text: 'The address must be there[^1].' },
      { type: 'code', text: 'a: 1\nemail: null', language: 'yaml', marked: [2], tone: 'bad' }] });
    assert.ok(!sent.error, sent.text);
    await T.until('drawn', `!!${note('The request in blocks')}?.querySelector('[data-blocks] pre.coloured')`, 15000);
    await look('The request in blocks', 'blocks');
    assert.deepEqual(await T.js(`const b = ${note('The request in blocks')}.querySelector('[data-blocks]'); return [b.querySelector('[data-cites]')?.textContent, b.querySelector('[data-code-box]').firstChild.firstChild.textContent, b.querySelectorAll('[data-marked]').length]`), ['example.com', 'YAML', 1]);
  });
};
