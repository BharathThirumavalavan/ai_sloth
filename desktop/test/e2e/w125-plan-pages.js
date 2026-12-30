const text = (words, role, tone) => ({ type: 'text', text: words, role, ...(tone && { tone }) });
const step = (words, n, bad) => ({ type: 'row', items: [{ type: 'mark', text: String(n + 1), ...(bad && { tone: 'bad' }) }, words] });
const steps = (bad, ...lines) => ({ type: 'column', items: [text('What happens', 'label'), ...lines.map((line, n) => step(line, n, n >= bad))] });
const side = (name, icon, tone, inside) => ({ type: 'card', items: [{ type: 'row', gap: 'small', items: [{ type: 'icon', name: icon, tone }, text(name, 'label', tone)] }, inside] });
const compare = (today, after) => ({ type: 'row', equal: true, items: [side('Today', 'close', 'bad', today), side('After the fix', 'check', 'good', after)] });

const SLACK = [compare({ type: 'flow', boxes: ['Priya connects Slack', 'Arun connects too', { text: 'Agent posts as Arun', tone: 'bad' }] },
  { type: 'flow', boxes: ['Priya connects Slack', 'Arun is told it is taken', { text: 'Agent posts as Priya', tone: 'good' }] }),
steps(2, 'Priya connects her Slack to the agent.', 'Arun presses Connect at the same moment.', 'Arun’s account silently replaces Priya’s.', 'The next message goes out in Arun’s name.')];
const DRIVE = [compare('The page shows our saved note: Connected.', 'The page asks Google, and shows Disconnected with a Connect button.'),
  steps(2, 'You connected Google Drive last week.', 'Google ends the sign-in. Nobody tells us.', 'You open the agent. It still says connected.', 'The 9:00 run fails, and you don’t know why.')];
const plain = (change, today, after) => ({ change, size: 'Minor', how: 'The page says what went wrong, in one line under the button.', example: `Today: ${today}. After: ${after}.`, why: 'People ask support about it every week.' });
const HEADING = 'How I will fix it';
// The first two are written as a session writes them now; `plain` ones are in the parts older cards hold.
const AREAS = [
  { change: 'The page says connected when the sign-in is gone', text: `We save a note the day you connect, and\nnever ask Google again.\n\n**${HEADING}**\nEach time the page opens, we ask Google whether the sign-in still works.`, also: 'The page takes a moment longer to open.', blocks: DRIVE },
  { change: 'A second person can take over the Slack account', text: `Whoever connects last wins, without a word to the first.\n\n### ${HEADING}\nThe first account that works is kept. The second person sees whose account is used, and theirs is not linked.`,
    also: 'To switch accounts, the owner disconnects first.', blocks: SLACK },
  plain('Disconnect does not say which agents will stop', 'it asks “Are you sure?”', 'it names the two agents that stop'),
  plain('The same event starts the agent twice', 'one job sends two emails', 'one job sends one'),
  plain('Deploy allows an agent that can never post', 'Deploy works and every run fails', 'Deploy says Slack is missing'),
  plain('The settings say disconnect, but have no button', 'the text says Disconnect and nothing is there', 'a Disconnect button is there'),
  plain('A blocked sign-in window gives no reason', 'nothing happens', 'it says your browser blocked the window'),
  plain('An empty agent name gives no reason', 'Save does nothing', 'the field says a name is needed'),
  plain('Chat shows a message as sent when it was not', 'it shows a tick', 'it shows Not sent, with Send again'),
  plain('The same file can be sent twice', 'two copies arrive', 'one copy arrives')];
const DIFFERS = 'You decided on 12 Dec to keep the saved note; this asks Google each time, because the note goes stale';

module.exports = (step_, T) => {
  const { assert, fs, path, fx } = T;
  const CARD = '#card [data-blocks]', ROW = `[...document.querySelectorAll('#items .card-row')].at(-1)`;
  const page = `[...document.querySelectorAll('${CARD} [data-page]')].find((p) => getComputedStyle(p).visibility === 'visible')`;
  const press = (label, inside = page) => T.js(`[...${inside}.querySelectorAll('button')].find((b) => b.textContent.endsWith(${JSON.stringify(label)})).click()`);
  const title = () => T.js(`return ${page}.querySelector('[data-text="title"]').textContent`);
  const type = (words) => T.js(`const f = ${page}.querySelector('input'); f.value = ${JSON.stringify(words)}; f.dispatchEvent(new Event('input', { bubbles: true }))`);
  const whole = `document.querySelector('${CARD}')`;
  const issue = (areas, name, more) => {
    fs.writeFileSync(path.join(fx.g, 'plan.md'), `version: 7\nwritten: ${fx.at(0)}\n---\n**What I understood:** x\n`);
    return T.newCard({ type: 'approval', kind: 'implement', title: name, ...(areas.length > 1 && { why: 'I found these in the Slack and Drive tools. The missing calendar stays as it is.' }), exact: { plan_version: 7, areas, ...more } });
  };
  const opened = async (name) => {
    await T.until(`the card ${name}`, `!document.querySelector('#card').hidden && document.querySelector('#card .title')?.textContent === ${JSON.stringify(name)} && !!${whole}`, 10000);
    await T.sleep(900);
  };
  const fits = async (what) => assert.deepEqual(await T.js(`const box = ${whole}, edge = box.getBoundingClientRect(), card = document.querySelector('#card'), seen = card.getBoundingClientRect(), inBox = [...box.querySelectorAll('*')].filter((el) => el.checkVisibility({ visibilityProperty: true }));
    const over = inBox.filter((el) => { const r = el.getBoundingClientRect(); return r.width && (r.right > edge.right + 1 || r.left < edge.left - 1); }).map((el) => el.className);
    const cut = [...inBox].filter((b) => b.tagName === 'BUTTON' && b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent);
    return [over, cut, card.scrollWidth <= card.clientWidth, seen.right <= innerWidth && seen.left >= 0]`), [[], [], true, true], `${what}: nothing passes the edge, no button is cut, nothing scrolls sideways`);
  const onScreen = (label) => T.js(`const b = [...${whole}.querySelectorAll('button')].find((x) => x.checkVisibility({ visibilityProperty: true }) && x.textContent.trim().endsWith(${JSON.stringify(label)})), r = b.getBoundingClientRect(), hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return b === hit || b.contains(hit)`);

  step_('W125 a plan of ten changes shows one page each; nothing is picked, and answering goes to the next open one', async () => {
    fs.writeFileSync(path.join(fx.g, 'group.json'), JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(fx.g, 'group.json'))), front: 'ai_sloth' }));
    await T.until('the task reads as an ai_sloth one', 'S.st?.sloth === true', 8000);
    await T.closeAllTabs();
    await T.openSession();
    await T.js('showChat()');
    await T.size(1280, 900);
    issue(AREAS, 'Ten changes', { differs: DIFFERS });
    await opened('Ten changes');
    assert.equal(await title(), AREAS[0].change);
    const seen = await T.js(`return [document.querySelectorAll('${CARD} [aria-pressed="true"]').length, ${page}.textContent.includes('1 of 10'), ${page}.textContent.split('${HEADING}').length, document.querySelector('#card').textContent]`);
    assert.deepEqual(seen.slice(0, 3), [0, true, 2], 'nothing is picked, and the heading is there once, as it was written');
    for (const said of ['We save a note the day you connect, and never ask Google again.', 'we ask Google whether the sign-in still works', AREAS[0].also, 'The missing calendar stays as it is.']) assert.ok(seen[3].includes(said), said);
    for (const unsaid of ['**', '###', 'main issue', 'What will happen', 'Nothing else changes', 'Major']) assert.ok(!seen[3].includes(unsaid), `not on the card: ${unsaid}`);
    assert.ok(await T.js(`return document.querySelector('#card .ap-exact > [data-role="warn"]').textContent.endsWith(${JSON.stringify(DIFFERS)})`));
    await T.shot('w125-first');
    await fits('the first page');
    await press('Next page', whole).catch(() => {});
    await T.js(`document.querySelector('${CARD} [aria-label^="Page 2 of 10"]').click()`);
    await T.sleep(600);
    await T.shot('w125-second');
    await fits('the second page');
    assert.deepEqual([await onScreen('Leave it'), await onScreen('Fix it')], [true, true], 'both buttons sit on screen');
    await T.js(`document.querySelector('${CARD} [aria-label^="Page 1 of 10"]').click()`);
    await press('Fix it');
    assert.equal(await title(), AREAS[1].change, 'the next open page');
    await press('Fix it');
    await type('Only agents that have Slack');
    await T.sleep(500);
    await T.shot('w125-third');
    await press('Fix it');
    assert.deepEqual([fx.rows('card-answers.jsonl').filter((r) => r.answers).length, await T.js(`return ${whole}.querySelectorAll('[data-answer-pages] [aria-label$=", Fix it"]').length`)], [0, 3], 'three answered, nothing sent yet');
  });

  step_('W125 the list shows every answer, sends only when all are there, and a click on a row changes one', async () => {
    await T.js(`[...${whole}.querySelectorAll('button')].find((b) => b.textContent.startsWith('See all answers')).click()`);
    const send = `[...${whole}.querySelectorAll('button')].find((b) => b.textContent === 'Send 10 answers')`;
    assert.deepEqual(await T.js(`return [${send}.disabled, ${whole}.querySelectorAll('[data-answer-row]').length, ${whole}.textContent.split('Not answered').length - 1]`), [true, 10, 7]);
    await T.shot('w125-list-part');
    await T.js(`${whole}.querySelector('[data-answer-row="4"]').click()`);
    for (let n = 4; n <= 10; n++) {
      if (n === 7) await type('Fine for now');
      if (n === 9) await type('We can live with that');
      await press(n === 7 || n === 9 || n === 10 ? 'Leave it' : 'Fix it');
    }
    await T.until('all answered: the list', `${send}?.checkVisibility() && !${send}.disabled`);
    await T.js(`${whole}.querySelector('[data-answer-row="10"]').click()`);
    assert.equal(await title(), AREAS[9].change);
    assert.equal(await T.js(`return [...${page}.querySelectorAll('[aria-pressed="true"]')].map((b) => b.textContent).join()`), 'checkLeave it');
    await press('Fix it');
    await T.sleep(700);
    await T.shot('w125-list');
    await fits('the list');
    assert.equal(await onScreen('Send 10 answers'), true, 'Send sits on screen');
    await T.js(`${send}.click()`);
    await T.until('answered', `document.querySelector('#card').hidden`, 15000);
    const row = fx.rows('card-answers.jsonl').at(-1);
    assert.deepEqual([row.choice, row.answers.map((a) => a.answer[0]).join(''), row.answers.filter((a) => a.text).map((a) => a.text)], ['approve', 'fffffflflf', ['Only agents that have Slack', 'Fine for now', 'We can live with that']]);
    const told = T.lastCall().at(-1);
    assert.match(told, /\] Approve\nBuild: 1\. The page says connected/);
    assert.ok(told.includes('Build: 3. Disconnect does not say which agents will stop. The user adds: Only agents that have Slack')
      && told.includes('Leave out, do not build: 7. A blocked sign-in window gives no reason. The user says: Fine for now'), told);
  });

  step_('W125 the answered card stays in the chat with every answer, also after a reload', async () => {
    T.wc.reload();
    await T.until('the page loaded anew', `document.readyState === 'complete' && typeof S !== 'undefined' && !!S.st`, 30000);
    await T.openSession();
    await T.until('the summary', `${ROW}?.querySelector('[data-said]').textContent === 'You: 8 to fix, 2 left as they are'`, 15000);
    await T.js(`${ROW}.querySelector('.ap-head').click(); ${ROW}.scrollIntoView({ block: 'end' })`);
    await T.sleep(700);
    await T.shot('w125-answered');
    assert.deepEqual(await T.js(`const b = ${ROW}.querySelector('[data-blocks]'); return [b.querySelectorAll('[data-answer-row]').length, b.textContent.includes('Only agents that have Slack'), [...b.querySelectorAll('button')].some((x) => x.textContent.startsWith('Send ') && !x.hidden), b.querySelectorAll('input').length]`), [10, true, false, 0]);
  });

  step_('W125 one change has no dots and no paging, and its button sends at once', async () => {
    issue([{ change: 'The reminder names the wrong technician', size: 'Minor', how: 'Look the name up when the email is sent, not when the job is booked.', example: 'Today: the email says Ann. After: it says Bob, who has the job.', why: 'Customers open the door to a stranger.' }], 'One change');
    await opened('One change');
    assert.deepEqual(await T.js(`return [${whole}.querySelectorAll('[data-pages]').length, ${whole}.textContent.includes('1 of 1'), [...${whole}.querySelectorAll('button')].map((b) => b.textContent)]`), [0, false, ['Leave it', 'buildFix it']]);
    await T.shot('w125-one');
    await fits('one change');
    await T.js(`const f = ${whole}.querySelector('input'); f.value = 'in the text message too'; f.dispatchEvent(new Event('input', { bubbles: true }))`);
    await press('Fix it', whole);
    await T.until('answered', `document.querySelector('#card').hidden`, 15000);
    assert.match(T.lastCall().at(-1), /\] Approve\nBuild: 1\. The reminder names the wrong technician\. The user adds: in the text message too$/);
  });

  step_('W125 a narrow window and the light scheme', async () => {
    const { id, version, hash } = issue(AREAS, 'Ten again');
    await opened('Ten again');
    await T.js(`document.querySelector('${CARD} [aria-label^="Page 2 of 10"]').click()`);
    await T.js(`document.documentElement.dataset.scheme = 'light'; document.documentElement.style.setProperty('--theme-background', '#f4fbfa')`);
    await T.sleep(700);
    await T.shot('w125-light');
    await T.js(`delete document.documentElement.dataset.scheme; document.documentElement.style.removeProperty('--theme-background'); if (S.layout.sideOpen) toggleSide()`);
    await T.size(560, 900);
    await T.sleep(700);
    await T.shot('w125-narrow');
    await fits('a narrow window');
    await T.js(`[...${page}.querySelectorAll('button')].at(-1).scrollIntoView({ block: 'center' })`);
    assert.deepEqual([await onScreen('Leave it'), await onScreen('Fix it')], [true, true]);
    await T.js(`[...${whole}.querySelectorAll('button')].find((b) => b.textContent.startsWith('See all answers')).click()`);
    await T.sleep(500);
    await T.shot('w125-narrow-list');
    await fits('the list in a narrow window');
    await T.size(1280, 760);
    assert.equal((await T.call('card_answer', { id, version, hash, choice: 'reject' })).ok, true);
    await T.until('the card goes', `document.querySelector('#card').hidden`, 15000);
  });

  step_('W125 a message with buttons on several pages gets an answer for each, sent together', async () => {
    const name = 'Three questions about the reminders', rowOf = `[...document.querySelectorAll('#items .item.note')].findLast((n) => n.textContent.includes(${JSON.stringify(name)}))`, box = `${rowOf}?.querySelector('[data-blocks]')`;
    const asks = (words, ...labels) => ({ type: 'card', items: [text(words, 'title'), { type: 'row', items: [{ type: 'textbox', text: 'Anything to add?' }, ...labels.map((label) => ({ type: 'button', text: label }))] }] });
    const sent = T.tool(T.SESSION, 'send_message', { text: name, blocks: [{ type: 'pages', items: [asks('When should it go out?', 'The day before', 'One hour before'), asks('Who gets it?', 'The customer', 'Both'), asks('In which language?', 'English', 'The customer’s')] }] });
    assert.ok(!sent.error, sent.text);
    await T.until('the pages', `!!${box}`, 15000);
    const push = (label) => T.js(`[...${box}.querySelectorAll('[data-page]:not(.invisible) button')].find((b) => b.textContent === ${JSON.stringify(label)}).click()`);
    await T.js(`S.stick = false; ${rowOf}.scrollIntoView({ block: 'center' })`);
    await push('One hour before');
    await push('Both');
    await T.sleep(600);
    await T.shot('w125-message');
    await push('English');
    await T.js(`[...${box}.querySelectorAll('button')].find((b) => b.textContent === 'Send 3 answers').click()`);
    await T.until('sent', `S.st.items.findLast((x) => x.type === 'you')?.text.includes('One hour before')`, 15000);
    assert.match(await T.js(`return S.st.items.findLast((x) => x.type === 'you').text`), /^Q\d+:\n1\. One hour before\n2\. Both\n3\. English$/);
    await T.until('settled', `[...${box}.querySelectorAll('[data-answer-row]')].length === 3 && ![...${box}.querySelectorAll('button')].some((b) => b.textContent.startsWith('Send ') && !b.hidden)`, 15000);
    await T.sleep(500);
    await T.shot('w125-message-answered');
  });
};
