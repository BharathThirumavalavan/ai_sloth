const text = (words, role, tone) => ({ type: 'text', text: words, ...(role && { role }), ...(tone && { tone }) });
const icon = (name, tone) => ({ type: 'icon', name, ...(tone && { tone }) });
const step = (n, words, tone) => ({ type: 'row', items: [{ type: 'mark', text: String(n), ...(tone && { tone }) }, words] });
const side = (name, glyph, tone, ...items) => ({ type: 'card', items: [{ type: 'row', gap: 'small', items: [icon(glyph, tone), text(name, 'label', tone)] }, ...items] });

const EXAMPLE = [
  { type: 'card', surface: 'outlined', items: [{ type: 'row', gap: 'small', items: [icon('movie', 'primary'), text('Example', 'label', 'primary')] },
    step(1, 'You connected Google Drive last week.'), step(2, 'Google ends the sign-in. Nobody tells us.'),
    step(3, 'You open the agent. It still says connected.', 'bad'), step(4, 'The 9:00 run fails, and you don’t know why.', 'bad')] },
  { type: 'row', equal: true, items: [side('Today', 'close', 'bad', 'The page shows our saved note: Connected.'),
    side('After the fix', 'check', 'good', 'The page asks if it still works, and shows Disconnected with a Connect button.')] }];

const ISSUE = [
  { type: 'row', items: [text('A second person can take over the Slack account', 'title'), { type: 'label', text: 'Major', tone: 'bad' }, text('2 of 10', 'quiet')] },
  { type: 'row', equal: true, items: [
    side('Today', 'close', 'bad', { type: 'flow', boxes: ['Priya connects Slack', 'Arun connects too', { text: 'Agent posts as Arun', tone: 'bad' }] }),
    side('After the fix', 'check', 'good', { type: 'flow', boxes: ['Priya connects Slack', 'Arun is told it is taken', { text: 'Agent posts as Priya', tone: 'good' }] })] },
  { type: 'row', equal: true, gap: 'large', items: [
    { type: 'column', items: [text('What happens', 'label'), step(1, 'Priya connects her Slack to the agent.'), step(2, 'Arun presses Connect at the same moment.'),
      step(3, 'Arun’s account silently replaces Priya’s.', 'bad'), step(4, 'The next message goes out in Arun’s name.', 'bad')] },
    { type: 'column', items: [text('How I will fix it', 'label'), 'The first account that works is kept. The second person sees whose account is used, and theirs is not linked.',
      { type: 'row', gap: 'small', items: [icon('info'), text('To switch accounts, the owner disconnects first.', 'quiet')] }] }] }];

const screenOf = (top, below) => ({ type: 'card', items: [{ type: 'row', items: [icon('open_in_new', 'primary'), { type: 'column', gap: 'small', items: [text(top, 'label'), text(below, 'quiet')] }] }] });
const PAGES = [{ type: 'pages', items: [
  { type: 'card', items: [text('A blocked sign-in window gives no reason', 'title'), screenOf('Could not connect', 'Try again.')] },
  { type: 'card', items: [text('An empty agent name gives no reason', 'title'), step(1, 'You clear the name and press Save.')] },
  { type: 'card', items: [text('The same file can be sent twice', 'title'), { type: 'image', path: 'w124.png', text: 'The channel with two files' }] }] }];

const PRESS = [{ type: 'table', columns: ['Way', 'What it costs'], rows: [['Ask Google each time', { type: 'label', text: 'Slower', tone: 'warning' }], ['Read our saved note', { type: 'label', text: 'Can be wrong', tone: 'bad' }]] },
  { type: 'row', items: [{ type: 'textbox', text: 'Anything to add?', hint: 'Optional' }, { type: 'button', text: 'Keep the saved note' }, { type: 'button', text: 'Ask Google', main: true, icon: 'build' }] }];

module.exports = (step_, T) => {
  const { assert, fs, path, fx, tool } = T;
  const row = (title) => `[...document.querySelectorAll('#items .item.note')].findLast((n) => n.textContent.includes(${JSON.stringify(title)}))`;
  const send = (title, blocks) => tool(T.SESSION, 'send_message', { text: title, blocks });
  const shown = async (title, blocks) => {
    const sent = send(title, blocks);
    assert.ok(!sent.error, sent.text);
    await T.until(`the blocks of "${title}"`, `!!${row(title)}?.querySelector('[data-blocks]')`, 15000);
  };
  const look = async (title, name) => {
    await T.js(`S.stick = false; ${row(title)}.scrollIntoView({ block: 'center' })`);
    await T.sleep(900);
    await T.shot(`w124-${name}`);
  };
  const outside = (title) => T.js(`const box = ${row(title)}.querySelector('[data-blocks]'), edge = box.getBoundingClientRect(), chat = document.querySelector('#chat');
    const over = [...box.querySelectorAll('*')].filter((el) => { const r = el.getBoundingClientRect(); return r.width && (r.right > edge.right + 1 || r.left < edge.left - 1); }).map((el) => el.className + ': ' + el.textContent.slice(0, 40));
    const inside = document.createRange();
    const cut = [...box.querySelectorAll('button')].filter((b) => { inside.selectNodeContents(b); return inside.getBoundingClientRect().width > b.clientWidth + 1; }).map((b) => b.textContent);
    return [over, cut, chat.scrollWidth <= chat.clientWidth]`);
  const fits = async (title) => assert.deepEqual(await outside(title), [[], [], true], `"${title}": nothing passes the edge, no button is cut, the chat does not scroll sideways`);
  const TITLES = ['Your saved sign-in to Google Drive no longer works', 'I found an issue in the Slack tool', 'Three small issues, one page each', 'Which way should the page check the sign-in?'];

  step_('W124 a message shows an example in steps and a today and after beside each other, built from blocks', async () => {
    fs.writeFileSync(path.join(fx.g, 'group.json'), JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(fx.g, 'group.json'))), front: 'ai_sloth' }));
    await T.until('the task reads as an ai_sloth one', 'S.st?.sloth === true', 8000);
    await T.closeAllTabs();
    await T.openSession();
    await T.js('showChat()');
    await T.size(1280, 760);
    await shown(TITLES[0], EXAMPLE);
    await look(TITLES[0], 'example');
    await fits(TITLES[0]);
    const [today, after] = await T.js(`return [...${row(TITLES[0])}.querySelectorAll('[data-blocks] [data-variant="filled-low"]')].map((c) => { const r = c.getBoundingClientRect(); return [r.top, r.width].map(Math.round); })`);
    assert.deepEqual(await T.js(`return [...${row(TITLES[0])}.querySelectorAll('[data-blocks] .icon')].map((i) => i.textContent)`), ['movie', 'close', 'check']);
    assert.deepEqual(await T.js(`return ['movie', 'no_such_icon'].map((name) => M3.blocks({ tree: [{ type: 'icon', name }] }).textContent)`), ['movie', ''], 'a name the font does not know draws nothing');
    assert.deepEqual(today, after, 'today and after stand beside each other, equally wide');
  });

  step_('W124 the inside of a large issue card, with a flow on each side', async () => {
    await shown(TITLES[1], ISSUE);
    await look(TITLES[1], 'issue');
    await fits(TITLES[1]);
    const tops = await T.js(`return [...${row(TITLES[1])}.querySelector('[data-flow]').children].map((b) => Math.round(b.getBoundingClientRect().top))`);
    assert.equal(new Set(tops).size, 1, 'three boxes stand on one line');
  });

  step_('W124 pages show one at a time, moved with the arrows and the dots; a picture opens', async () => {
    fs.copyFileSync(path.join(__dirname, '../../icon.png'), path.join(fx.repo, 'w124.png'));
    await shown(TITLES[2], PAGES);
    const at = () => T.js(`return [...${row(TITLES[2])}.querySelectorAll('[data-page]')].map((p) => getComputedStyle(p).visibility === 'visible')`);
    const press = (label) => T.js(`${row(TITLES[2])}.querySelector('[aria-label="${label}"]').click()`);
    assert.deepEqual(await at(), [true, false, false]);
    await look(TITLES[2], 'pages');
    await press('Next page');
    assert.deepEqual(await at(), [false, true, false]);
    await press('Page 3 of 3');
    assert.deepEqual(await at(), [false, false, true]);
    assert.equal(await T.js(`return ${row(TITLES[2])}.querySelector('[aria-label="Next page"]').disabled`), true);
    await T.until('the picture', `${row(TITLES[2])}.querySelector('[data-page] img')?.naturalWidth > 0`, 8000);
    await look(TITLES[2], 'pages-last');
    await fits(TITLES[2]);
  });

  step_('W124 a button sends its words and what was typed as the user\'s answer, once, also after a reload', async () => {
    await shown(TITLES[3], PRESS);
    const button = (words) => `[...${row(TITLES[3])}.querySelectorAll('[data-blocks] button')].find((b) => b.textContent.includes('${words}'))`;
    await T.until('it waits for the user', `${row(TITLES[3])}.textContent.includes('Waiting for you') && S.st.waiting.length > 0`, 8000);
    assert.equal(await T.js(`return ${row(TITLES[3])}.querySelectorAll('.answer-form').length`), 0, 'no second form under the blocks');
    await look(TITLES[3], 'buttons');
    await fits(TITLES[3]);
    const typed = `(() => { const f = ${row(TITLES[3])}.querySelector('[data-blocks] input'); f.value = 'Only for Drive'; f.dispatchEvent(new Event('input', { bubbles: true })); })()`;
    await T.js(typed);
    const before = await T.js('return S.st.items.filter((x) => x.type === "you").length');
    await T.js(`const b = ${button('Ask Google')}; b.click(); b.click(); ${button('Keep the saved note')}.click()`);
    const SETTLED = `${button('Ask Google')}?.getAttribute('aria-pressed') === 'true' && ${button('Keep the saved note')}.disabled && !${row(TITLES[3])}.querySelector('[data-blocks] input')`;
    await T.until('the choice shown', SETTLED, 15000);
    assert.equal(await T.js('return S.st.items.filter((x) => x.type === "you").length'), before + 1, 'one answer, not three');
    assert.match(await T.js('return S.st.items.findLast((x) => x.type === "you").text'), /^Q\d+: Ask Google — Only for Drive$/);
    assert.ok(T.lastCall().some((word) => String(word).includes('Ask Google — Only for Drive')), 'the session was told');
    await look(TITLES[3], 'answered');
    T.wc.reload();
    await T.until('the page loaded anew', `document.readyState === 'complete' && typeof S !== 'undefined' && !!S.st`, 30000);
    await T.openSession();
    await T.until('the choice still shown', SETTLED, 15000);
    await T.js(`${button('Ask Google')}.click()`);
    assert.equal(await T.js('return S.st.items.filter((x) => x.type === "you").length'), before + 1);
    assert.ok(await T.js(`return ${row(TITLES[3])}.textContent.includes('Only for Drive')`), 'what was typed stays readable');
    await look(TITLES[3], 'answered-after-reload');
  });

  step_('W124 a broken tree and an Approve button are refused; a tree the window cannot draw shows its words', async () => {
    const broken = send('A broken one', [{ type: 'row', items: [{ type: 'issue' }] }]), approve = send('May I?', [{ type: 'button', text: 'Approve' }]);
    assert.ok(broken.error && broken.text.includes('blocks[0].items[0]: there is no block called "issue"'), broken.text);
    assert.ok(approve.error && approve.text.includes('ask_approval'), approve.text);
    const title = 'A block from a newer ai_sloth', words = 'What the block says in words.';
    fs.appendFileSync(path.join(fx.g, 'inbox.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), from: T.SESSION, kind: 'info', text: `${title}\n\n${words}`, blocks: { tree: [{ type: 'gauge' }], from: title.length } })}\n`);
    await T.until('the words instead', `${row(title)}?.querySelector('[data-not-drawn]')?.textContent.includes('${words}')`, 15000);
  });

  step_('W124 HTML in a block shows as text, inline markdown as in any message', async () => {
    const title = 'Text stays text', html = '<img src=x onerror="window.hacked=1"><b>bold</b>';
    await shown(title, [html, { type: 'flow', boxes: [html] }, { type: 'table', columns: [html], rows: [[html]] }, { type: 'button', text: '<b>Go</b>' }, 'A **strong** word']);
    const found = await T.js(`const b = ${row(title)}.querySelector('[data-blocks]'); return [b.querySelectorAll('img, b').length, !!window.hacked, b.textContent.split(${JSON.stringify(html)}).length - 1, b.querySelector('strong').textContent]`);
    assert.deepEqual(found, [0, false, 4, 'strong']);
  });

  step_('W124 a narrow window stacks and wraps the blocks: no sideways scroll, no button cut off', async () => {
    await T.js('if (S.layout.sideOpen) toggleSide()');
    await T.size(560, 900);
    for (const [i, name] of [[0, 'example'], [1, 'issue'], [2, 'pages'], [3, 'answered']]) {
      await look(TITLES[i], `narrow-${name}`);
      await fits(TITLES[i]);
    }
    const again = 'Which way, asked in a narrow window?';
    await shown(again, PRESS);
    await look(again, 'narrow-buttons');
    await fits(again);
    await T.size(1280, 760);
  });

  step_('W124 the blocks follow the light scheme', async () => {
    await T.js(`document.documentElement.dataset.scheme = 'light'; document.documentElement.style.setProperty('--theme-background', '#f4fbfa')`);
    await look(TITLES[1], 'light-issue');
    await T.js(`delete document.documentElement.dataset.scheme; document.documentElement.style.removeProperty('--theme-background')`);
  });
};
