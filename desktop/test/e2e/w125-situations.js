const text = (words, role, tone) => ({ type: 'text', text: words, ...(role && { role }), ...(tone && { tone }) });
const icon = (name, tone, says) => ({ type: 'icon', name, ...(tone && { tone }), ...(says && { says }) });
const label = (words, tone) => ({ type: 'label', text: words, tone });
const row = (...items) => ({ type: 'row', items }), equal = (...items) => ({ type: 'row', equal: true, items });
const column = (...items) => ({ type: 'column', items }), card = (...items) => ({ type: 'card', items });
const button = (words) => ({ type: 'button', text: words, main: true });
const head = (words, glyph, tone) => row(icon(glyph, tone), text(words, 'label', tone));
const flow = (...boxes) => ({ type: 'flow', boxes });
const pro = (words) => row(icon('add', 'good', 'For'), words), con = (words) => row(icon('remove', 'bad', 'Against'), words);
const file = (path, more, less) => row(icon('description'), path, text(`+${more} −${less}`, 'quiet'));
const at = (time, glyph, tone, words) => row(text(time, 'quiet'), icon(glyph, tone), words);
const YES = icon('check', 'good', 'Passed'), NO = icon('close', 'bad', 'Failed');
const FINDINGS = { type: 'choice', text: 'Which of these should I fix?', many: true,
  options: ['The page says connected when it is not', 'An empty name gives no reason', 'The same file can be sent twice'] };
const LOOP = { type: 'flow', question: 'What happens when a test fails?', title: 'A failed test goes back to the fix', summary: 'I fix, test, and fix again until every test passes. Then you see it.',
  nodes: [{ id: 'fix', label: 'Write the fix' }, { id: 'test', label: 'Run the tests' }, { id: 'show', label: 'Show you', mark: 'good' }],
  edges: [{ from: 'fix', to: 'test' }, { from: 'test', to: 'fix', label: 'a test fails' }, { from: 'test', to: 'show', label: 'all pass' }] };
const BARS = { type: 'chart', question: 'How long does a chat take to open?', title: 'Opening a chat is three times faster', summary: 'It took 1.2 s in October and takes 0.4 s now.', tag: 'illustrative', mark: 'bar',
  data: { values: [{ month: 'Oct', s: 1.2 }, { month: 'Nov', s: 0.9 }, { month: 'Dec', s: 0.4 }] },
  encoding: { x: { field: 'month', type: 'ordinal', title: 'Month' }, y: { field: 's', type: 'quantitative', title: 'Seconds' } } };

const SITUATIONS = {
  issue: ['Two people can link the same Slack', [card(row(text('Two people can link the same Slack', 'title'), label('Major', 'bad')),
    equal(card(head('Today', 'close', 'bad'), flow('Priya links', 'Arun links', { text: 'Posts as Arun', tone: 'bad' })),
      card(head('After the fix', 'check', 'good'), flow('Priya links', 'Arun is told', { text: 'Posts as Priya', tone: 'good' }))))]],
  screens: ['The new page, beside the old one', [equal(card(text('Before', 'label'), { type: 'image', path: 'w125.png', text: 'The old page' }), card(text('After', 'label'), { type: 'image', path: 'w125.png', text: 'The new page' }))]],
  options: ['Three ways to check the sign-in', [equal(card(text('Ask Google', 'title'), pro('Always right'), con('0.4 s slower')),
    card(text('Saved note', 'title'), pro('Instant'), con('Can be wrong')), card(text('Check daily', 'title'), pro('Cheap'), con('Up to a day late')))]],
  progress: ['Moving the old table is two thirds done', [row(icon('check_circle', 'good'), 'Read 212 files'),
    row(icon('pending', 'primary'), { type: 'progress', text: 'Moving the rows', value: 1240, of: 1900 }), row(icon('radio_button_unchecked'), text('Delete the old table', 'quiet'))]],
  matrix: ['One of nine tests fails, on Windows', [{ type: 'table', columns: ['Case', 'Linux', 'macOS', 'Windows'],
    rows: [['Sign in', YES, YES, YES], ['Reload', YES, YES, NO], ['A narrow window', YES, YES, YES]] }]],
  files: ['Three files change', [card(file('desktop/renderer/components/blocks.js', 120, 8), file('desktop/renderer/messageblocks.js', 4, 1),
    file('a/very/long/path/to/a/file/that/does/not/end/quickly/and/goes/on/a/bit/longer/message_blocks.py', '1,204', 380))]],
  timeline: ['Forty customers got no text message', [column(at('09:00', 'warning', 'warning', 'The queue grows past 1,000 jobs.'),
    at('09:12', 'error', 'bad', 'Workers restart and lose what they held, so 40 customers get no text message.'), at('10:05', 'check', 'good', 'The jobs run again.'))]],
  code: ['The request leaves the address empty', [equal(column(text('Request', 'label'), { type: 'code', text: 'POST /jobs\n{\n  "customer": 12,\n  "email": null\n}', marked: [4], tone: 'bad' }),
    column(text('Response', 'label'), { type: 'code', text: '422\n{ "error": "email is required", "why": "a_name_with_no_place_to_break_the_line_at_all_in_it" }' }))]],
  several: ['I found three problems', [FINDINGS, { type: 'textbox', text: 'Anything to add?', hint: 'Optional' }, button('Fix these')]],
  settings: ['When may I disturb you?', [{ type: 'choice', text: 'Tell me when', many: true, options: ['A run fails', 'A run is done', 'A session waits for me'], picked: ['A run fails', 'A session waits for me'] },
    { type: 'choice', text: 'How often?', options: ['Each time', 'Once a day'], picked: ['Once a day'] }, button('Save')]],
  numbers: ['Where the release stands', [equal(card(text('18 of 19', 'title'), text('tests pass', 'quiet')), card(text('0.4 s', 'title'), text('to open a chat', 'quiet')), card(text('3', 'title'), text('open problems', 'quiet'))), { type: 'chart', picture: BARS }]],
  long: ['Forty warnings, none new', [{ type: 'fold', text: 'The full list of 40 warnings', items: ['Two of them, as an example:', { type: 'code', text: 'a.js:12  unused name\nb.js:40  line too long' }] }]],
  loop: ['How I work through a fix', [flow('Write the fix', 'Run the tests', [{ text: 'Fix again', arrow: 'fail', tone: 'bad' }, { text: 'Show you', arrow: 'pass', tone: 'good' }]), { type: 'chart', picture: LOOP }]],
};

module.exports = (step, T) => {
  const { assert, fs, path, fx, tool } = T;
  const note = (title) => `[...document.querySelectorAll('#items .item.note')].findLast((n) => n.textContent.includes(${JSON.stringify(title)}))`;
  const box = (name) => `${note(SITUATIONS[name][0])}.querySelector('[data-blocks]')`;
  const look = async (name, shot) => {
    await T.js(`S.stick = false; ${box(name)}.closest('.item').scrollIntoView({ block: 'center' })`);
    await T.sleep(500);
    await T.shot(`w125-${shot}-${name}`);
  };
  const fits = async (name) => assert.deepEqual(await T.js(`const box = ${box(name)}, edge = box.getBoundingClientRect(), chat = document.querySelector('#chat');
    const over = [...box.querySelectorAll('*')].filter((el) => { const r = el.getBoundingClientRect(); return r.width && (r.right > edge.right + 1 || r.left < edge.left - 1) && !el.closest('.sr-only'); }).map((el) => el.className + ': ' + el.textContent.slice(0, 40));
    const scrolls = [...box.querySelectorAll('*')].filter((el) => el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(el).overflowX)).map((el) => el.className);
    return [over, scrolls, chat.scrollWidth <= chat.clientWidth]`), [[], [], true], `"${name}" fits, with nothing to scroll sideways`);
  // A colour is drawn on each fill beneath it, as the reader sees it.
  const faint = (name) => T.js(`const box = ${box(name)}, pen = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
    const drawn = (fills) => { pen.clearRect(0, 0, 1, 1); for (const f of fills) { pen.fillStyle = f; pen.fillRect(0, 0, 1, 1); } return [...pen.getImageData(0, 0, 1, 1).data].slice(0, 3); };
    const light = (rgb) => { const [r, g, b] = rgb.map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const words = [...box.querySelectorAll('*')].filter((el) => el.checkVisibility({ opacityProperty: true }) && !el.closest('svg, :disabled, .sr-only') && [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()));
    return words.flatMap((el) => { const fills = []; for (let at = el; at; at = at.parentElement) fills.unshift(getComputedStyle(at).backgroundColor);
      const ratio = [light(drawn(fills)), light(drawn([...fills, getComputedStyle(el).color]))].sort((a, b) => b - a), least = el.classList.contains('icon') ? 3 : 4.5;
      const contrast = (ratio[0] + 0.05) / (ratio[1] + 0.05); return contrast < least ? [el.textContent.slice(0, 30) + ' ' + contrast.toFixed(2)] : []; })`);
  const all = async (shot) => {
    for (const name of Object.keys(SITUATIONS)) {
      await look(name, shot);
      await fits(name);
      assert.deepEqual(await faint(name), [], `"${name}": words have a contrast of 4.5 and icons of 3 in ${shot}`);
    }
  };

  step('W125 thirteen situations of a working session can each be built from blocks', async () => {
    fs.writeFileSync(path.join(fx.g, 'group.json'), JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(fx.g, 'group.json'))), front: 'ai_sloth' }));
    fs.copyFileSync(path.join(__dirname, '../../icon.png'), path.join(fx.repo, 'w125.png'));
    await T.until('the task reads as an ai_sloth one', 'S.st?.sloth === true', 8000);
    await T.closeAllTabs();
    await T.openSession();
    await T.js('showChat()');
    await T.size(1280, 860);
    for (const [title, blocks] of Object.values(SITUATIONS)) {
      const sent = tool(T.SESSION, 'send_message', { text: title, blocks });
      assert.ok(!sent.error, sent.text);
    }
    await T.until('every message', Object.keys(SITUATIONS).map((name) => `!!${note(SITUATIONS[name][0])}?.querySelector('[data-blocks]')`).join(' && '), 20000);
    await T.until('the pictures', `document.querySelectorAll('[data-blocks] .viz svg').length === 2`, 8000);
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('[data-blocks] .viz text')].filter((t) => {
      const drawn = t.getBBox().width, own = t.cloneNode(true); own.removeAttribute('textLength'); t.after(own);
      const natural = own.getBBox().width; own.remove(); return drawn > natural + 0.5; }).map((t) => t.textContent)`), [], 'no word in a picture is stretched');
    await all('dark');
  });

  step('W125 a time before the words keeps its width, and a neutral box stands out from a card in a card', async () => {
    const lefts = await T.js(`return [...${box('timeline')}.querySelectorAll('.icon')].map((i) => Math.round(i.getBoundingClientRect().left))`);
    assert.ok(Math.max(...lefts) - Math.min(...lefts) <= 1 && lefts[0] < await T.js(`return ${box('timeline')}.getBoundingClientRect().left + 90`), `the icons stand in one line: ${lefts}`);
    const fills = await T.js(`const b = ${box('issue')}.querySelector('[data-flow] [role=listitem] > div'); return [b, b.closest('[data-variant]')].map((el) => getComputedStyle(el).backgroundColor)`);
    assert.notEqual(fills[0], fills[1]);
  });

  step('W125 the mouse reaches 48 px of every control, and a screen reader has its words', async () => {
    const small = await T.js(`S.stick = false; const missed = [];
      for (const b of [...document.querySelectorAll('[data-blocks] :is(button, summary):not(:disabled, [aria-disabled], :has(img))')].filter((x) => x.checkVisibility())) {
        b.scrollIntoView({ block: 'center' }); await new Promise((r) => requestAnimationFrame(r));
        const r = b.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
        for (const down of [-23, 23]) { const at = document.elementFromPoint(x, y + down); if (!b.contains(at)) missed.push(b.textContent + ' ' + down + ': ' + at?.className); }
      }
      return missed;`);
    assert.deepEqual(small, []);
    assert.deepEqual(await T.js(`return [...${box('matrix')}.querySelectorAll('td [role=img]')].map((i) => i.getAttribute('aria-label')).filter((w) => w === 'Failed').length`), 1);
    assert.deepEqual(await T.js(`return [${box('progress')}.querySelector('[role=progressbar]').getAttribute('aria-label'), ${box('several')}.querySelector('[role=group]').getAttribute('aria-label'), ${box('issue')}.querySelector('[role=heading]').textContent]`),
      ['Moving the rows: 1,240 of 1,900', 'Which of these should I fix?', 'Two people can link the same Slack']);
  });

  step('W125 a fold opens with the keyboard, the code copies as it was written, the picture opens large', async () => {
    await T.js(`${box('long')}.querySelector('summary').focus()`);
    await T.key('Enter');
    await T.until('it is open', `${box('long')}.querySelector('details').open`, 4000);
    await look('long', 'open');
    await fits('long');
    await T.js(`${box('code')}.querySelector('[aria-label="Copy code"]').click()`);
    await T.until('the code copied', `document.body.textContent.includes('Copied.')`, 4000);
    assert.equal(await require('electron').clipboard.readText(), 'POST /jobs\n{\n  "customer": 12,\n  "email": null\n}');
    await T.js(`${box('loop')}.querySelector('.note-picture').focus()`);
    await T.key('Enter');
    await T.until('the picture large', `!document.querySelector('#viewer').hidden && !!document.querySelector('#viewer-box svg')`, 4000);
    await T.js(`document.querySelector('#viewer').hidden = true`);
  });

  step('W125 the blocks follow the light scheme', async () => {
    await T.js(`document.documentElement.dataset.scheme = 'light'; document.documentElement.style.setProperty('--theme-background', '#f4fbfa')`);
    await all('light');
    await T.js(`delete document.documentElement.dataset.scheme; document.documentElement.style.removeProperty('--theme-background')`);
  });

  step('W125 in a narrow window nothing is cut and nothing scrolls sideways', async () => {
    await T.js('if (S.layout.sideOpen) toggleSide()');
    await T.size(520, 900);
    await all('narrow');
    await T.size(1280, 860);
  });

  step('W125 what is picked goes with the button, as one answer, and with nothing picked it says none', async () => {
    const said = () => T.js('return S.st.items.findLast((x) => x.type === "you")?.text');
    const press = (name, words) => T.js(`[...${box(name)}.querySelectorAll('button')].find((b) => b.textContent.includes('${words}')).click()`);
    assert.equal(await T.js(`return ${box('several')}.querySelectorAll('[role=checkbox][aria-checked=true]').length`), 0, 'a question starts with nothing picked');
    await T.js(`[...${box('several')}.querySelectorAll('label')].filter((l) => /connected|sent twice/.test(l.textContent)).forEach((l) => l.click())`);
    await press('several', 'Fix these');
    await T.until('the choice shown', `${box('several')}.querySelector('[aria-pressed="true"]')?.textContent.includes('Fix these') && !${box('several')}.querySelector('[role=checkbox]')`, 15000);
    assert.ok(await T.js(`return ${box('several')}.querySelector('[aria-pressed="true"]').offsetWidth < 200`), 'the answered button keeps its width');
    assert.match(await said(), /Fix these — Which of these should I fix\?: The page says connected when it is not, The same file can be sent twice$/);
    await T.js(`${box('settings')}.querySelectorAll('[role=checkbox][aria-checked=true]').forEach((b) => b.click()); ${box('settings')}.querySelector('[role=radio][aria-checked=true]').focus()`);
    await T.key('Up');
    await press('settings', 'Save');
    await T.until('the second answer', `S.st.items.findLast((x) => x.type === 'you')?.text.includes('Save')`, 15000);
    assert.match(await said(), /Save — Tell me when: none\nHow often\?: Each time$/);
    await look('several', 'answered');
  });

  step('W125 a choice on a page goes with that page’s answer, and what is picked stays when the chat is drawn again', async () => {
    const title = 'Two questions about the export', paged = `${note(title)}?.querySelector('[data-blocks]')`;
    const asks = (words, options, many, label) => card(text(words, 'title'), { type: 'choice', text: words, options, many }, button(label));
    const sent = tool(T.SESSION, 'send_message', { text: title, blocks: [{ type: 'pages', items: [asks('Which files?', ['The orders', 'The notes', 'The photos'], true, 'Use these'), asks('Which format?', ['CSV', 'Excel'], false, 'Use this one')] }] });
    assert.ok(!sent.error, sent.text);
    await T.until('the pages', `!!${paged}`, 15000);
    const pick = (words) => T.js(`[...${paged}.querySelectorAll('label, [role=radio]')].find((l) => l.textContent.includes('${words}')).click()`);
    const press = (words) => T.js(`[...${paged}.querySelectorAll('button')].find((b) => b.textContent.includes('${words}')).click()`);
    const on = () => T.js(`return [...${paged}.querySelectorAll('[role=checkbox][aria-checked=true], [role=radio][aria-checked=true]')].length`);
    await T.js(`S.stick = false; ${note(title)}.scrollIntoView({ block: 'center' })`);
    await pick('The orders');
    await pick('The photos');
    await pick('Excel');
    assert.ok(await T.js(`const old = ${paged}; document.querySelector('#items').replaceChildren(); S.rows = []; paintItems(); return !!${paged} && ${paged} !== old`), 'the chat is drawn again');
    assert.equal(await on(), 3, 'the picks are kept');
    await press('Use these');
    await press('Use this one');
    await T.sleep(600);
    await T.shot('w125-paged-choice');
    await press('Send 2 answers');
    await T.until('sent', `S.st.items.findLast((x) => x.type === 'you')?.text.includes('Use this one')`, 15000);
    assert.match(await T.js('return S.st.items.findLast((x) => x.type === "you").text'), /^Q\d+:\n1\. Use these — The orders, The photos\n2\. Use this one — Excel$/);
  });
};
