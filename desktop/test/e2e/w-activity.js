module.exports = (step, T) => {
  const { assert, fs, path, fx, tool } = T;
  const { clipboard } = require('electron');
  const at = (m) => { const d = new Date(); d.setHours(10, m, 0, 0); return d.toISOString().replace(/\.\d+Z$/, 'Z'); };
  const ACTS = [
    { type: 'activity', from: T.SESSION, at: at(9), id: 'a-1', kind: 'question', line: 'Brainstorm questions: 3 answered', opens: 'activity:a-1', points_to: 'msg:n1' },
    { type: 'activity', from: T.SESSION, at: at(40), id: 'a-2', kind: 'plan', line: 'Plan v2: Approved by you', opens: 'activity:a-2', points_to: 'card:a2' },
    { type: 'activity', from: T.SESSION, at: at(41), id: 'a-3', kind: 'permission', line: 'Bash `rm -rf node_modules` requested: Denied', opens: null, points_to: null },
    { type: 'activity', from: T.SESSION, at: at(42), id: 'a-4', kind: 'permission', line: 'Bash `npm run dev` requested: Approved', opens: null, points_to: null },
    { type: 'activity', from: T.SESSION, at: at(55), id: 'a-5', kind: 'cases', line: 'Cases: Approved', opens: 'activity:a-5', points_to: 'card:a3' },
  ];
  const READ = { 'activity:a-2': { ok: true, module: 'activity', activity: { id: 'a-2', kind: 'plan', session: 'plan', what: 'Plan v2', answer: 'Approved by you', at: at(40) },
    card: { id: 'a2', kind: 'plan', title: 'Plan v2', body: { Decided: 'One shared name lookup used by the reminder, the job page and the invoice.', Slices: ['Slice 1: shared lookup', 'Slice 2: reminder uses it'] } } } };
  const LINE = (id) => `document.querySelector('#items [data-activity][data-link="activity:${id}"]')`;
  const NOTE = `[...document.querySelectorAll('#items .note')].find((n) => n.textContent.includes('Name joining follows'))`;
  const chip = (kind) => `${NOTE}?.querySelector('button[data-kind="${kind}"]')`;
  const menuWords = `[...document.querySelectorAll('[role=menu] [role=menuitem]')].map((b) => b.textContent)`;
  const rightClick = (sel) => T.js(`const el = ${sel}, r = el.getBoundingClientRect(); el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: r.bottom + 4 })); return true`);

  step('w-activity answered cards show as one quiet line each: icon, what, coloured answer, time; only cards that open are buttons', async () => {
    const group = path.join(fx.g, 'group.json');
    fs.writeFileSync(group, JSON.stringify({ ...JSON.parse(fs.readFileSync(group, 'utf8')), front: 'ai_sloth' }));
    await T.js(`go('chat')`);
    await T.js(`window.__acts = ${JSON.stringify(ACTS)};
      if (!window.__paintWas) { const was = window.__paintWas = paintState; paintState = () => { S.st.items = [...S.st.items.filter((i) => i.type !== 'activity'), ...window.__acts]; return was(); }; }
      await refreshState(true); return true`);
    await T.until('five activity lines', `document.querySelectorAll('#items [data-activity]').length === 5`, 15000);
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('#items [data-activity]')].map((l) => [l.tagName, l.querySelector('.icon').textContent, l.children[1].textContent, l.querySelector('[data-role]')?.dataset.role, l.querySelector('time').textContent])`),
      [['BUTTON', 'quiz', 'Brainstorm questions', 'success', '10:09'], ['BUTTON', 'assignment', 'Plan v2', 'success', '10:40'],
        ['DIV', 'terminal', 'Bash rm -rf node_modules requested', 'fail', '10:41'], ['DIV', 'terminal', 'Bash npm run dev requested', 'success', '10:42'], ['BUTTON', 'checklist', 'Cases', 'success', '10:55']]);
    assert.equal(await T.js(`return !!document.querySelector('#items [data-activity] code')`), true, 'the command shows as code');
    await T.js(`${LINE('a-2')}.scrollIntoView({ block: 'center' })`);
    await T.shot('w-activity-lines');
  });

  step('w-activity an activity the address reader does not know: a click says so in the status bar and opens nothing', async () => {
    const before = await T.js(`return S.layout.groups.length`);
    await T.js(`${LINE('a-2')}.click()`);
    await T.until('the status bar says it', `document.querySelector('#status').textContent.includes('There is no activity a-2 in this task.')`, 5000);
    assert.equal(await T.js(`return S.layout.groups.length`), before, 'no tab opened');
  });

  step('w-activity Tab reaches a line, Enter opens its card in the chat session\'s Progress beside the chat; the line stays marked', async () => {
    await T.js(`const read = ${JSON.stringify(READ)}, real = REFS.read;
      window.realRead = real; REFS.read = async (a) => read[a] || real(a); return true`);
    try {
      await T.js(`${LINE('a-1')}.focus()`);
      T.key('Tab');
      await T.until('Tab moved to the next line', `document.activeElement === ${LINE('a-2')}`, 3000);
      T.key('Enter');
      await T.until('the Progress pane opened beside the chat with the card', `!!document.querySelector('#progress-pane:not([hidden]) [data-opened="activity:a-2"]') && document.querySelector('#progress-pane').parentElement === document.querySelector('#page-chat')`, 10000);
      assert.deepEqual(await T.js(`const c = document.querySelector('[data-opened="activity:a-2"]'); return [c.querySelector('h3').textContent, c.textContent.includes('Approved by you'), c.textContent.includes('One shared name lookup'), c.textContent.includes('Slice 2: reminder uses it')]`),
        ['Plan v2', true, true, true]);
      assert.deepEqual(await T.js(`return [...document.querySelectorAll('#items [data-activity][aria-current="true"]')].map((l) => l.dataset.link)`), ['activity:a-2'], 'only the opened line is marked');
      await T.shot('w-activity-open');
    } finally {
      await T.js(`REFS.read = window.realRead; await setPane(false); return true`);
    }
  });

  step('w-activity an address the backend refuses shows its status as an error', async () => {
    await T.js(`window.__acts = [...window.__acts, { type: 'activity', at: '${at(58)}', id: 'a-9', kind: 'plan', line: 'Plan v3: Changed by you', opens: 'activity:a-9', points_to: null }]; await refreshState(true); return true`);
    await T.until('the new line', `!!${LINE('a-9')}`, 10000);
    assert.deepEqual(await T.js(`const b = ${LINE('a-9')}.querySelector('[data-role]'); return [b?.dataset.role, b?.lastChild.textContent]`), ['info', 'Changed by you'], 'a change is an info chip');
    await T.js(`${LINE('a-9')}.click()`);
    await T.until('the refusal in the status bar', `document.querySelector('#status').textContent.includes('There is no activity a-9 in this task.')`, 5000);
  });

  step('w-activity decision:, activity:, secret: and web links in a message are chips coloured by where they open', async () => {
    fs.mkdirSync(path.join(fx.g, 'notes'), { recursive: true });
    const sent = tool(T.SESSION,'send_message', { text: '**Retry: the links I used**\n**What happened:**\n- That follows decision:d-1 and the run is activity:a-2.\n- The test mail server uses secret:SMTP_TEST_PASSWORD. Name joining follows [str.join](https://docs.python.org/3/library/stdtypes.html#str.join).\n**Nothing needed**' });
    assert.ok(!sent.error, sent.text);
    await T.js(`go('chat')`);
    await T.until('the message', `!!${NOTE}`, 15000).catch(async (e) => { console.log(await T.js(`return [...document.querySelectorAll('#items .item')].map((i) => i.className + ': ' + i.textContent.slice(0, 80)).join('\\n')`)); throw e; });
    await T.until('the chips', `!!${chip('decision')} && !!${chip('web')}`, 15000);
    assert.deepEqual(await T.js(`return ['decision', 'activity', 'secret', 'web'].map((k) => { const c = ${NOTE}.querySelector('button[data-kind="' + k + '"]'); return [c.textContent, c.dataset.link, c.dataset.tip, /text-(task|fail-icon|on-surface-variant)/.exec(c.className)?.[1]]; })`), [
      ['gaveldecision', 'decision:d-1', 'Shows the decision in the chat\'s Progress', 'task'],
      ['historyPlan v2', 'activity:a-2', 'Shows the activity in the chat\'s Progress', 'task'],
      ['lockSMTP_TEST_PASSWORD', 'secret:SMTP_TEST_PASSWORD', 'Secret: name only', 'fail-icon'],
      ['open_in_newstr.joindocs.python.org', 'https://docs.python.org/3/library/stdtypes.html#str.join', 'Opens docs.python.org in your browser', 'on-surface-variant']]);
    await T.js(`${chip('activity')}.click()`);
    await T.until('the activity chip opens the same card', `!!document.querySelector('[data-opened="activity:a-2"]')`, 5000);
    await T.js(`go('chat'); ${NOTE}.scrollIntoView({ block: 'center' })`);
    await T.shot('w-activity-links');
  });

  step('w-activity right click on a chip: Open and Copy link; Shift+F10 on a line opens the same menu', async () => {
    await rightClick(chip('decision'));
    await T.until('the chip menu', `${menuWords}.length === 2`, 3000);
    assert.deepEqual(await T.js(`return ${menuWords}`), ['open_in_newOpen', 'linkCopy linkCtrl+C']);
    await T.shot('w-activity-links-menu');
    await T.js(`[...document.querySelectorAll('[role=menu] [role=menuitem]')][1].click()`);
    await T.sleep(300);
    assert.equal(await clipboard.readText(), 'decision:d-1');
    await rightClick(chip('secret'));
    await T.until('the secret menu', `${menuWords}.length === 1`, 3000);
    assert.deepEqual(await T.js(`return ${menuWords}`), ['linkCopy linkCtrl+C'], 'a secret does not open');
    T.key('Escape');
    await T.js(`${LINE('a-5')}.focus()`);
    T.key('F10', ['shift']);
    await T.until('the line menu', `${menuWords}.length === 2`, 3000);
    T.key('Escape');
    await rightClick(`document.querySelector('#items [data-activity]:not([data-link])')`);
    await T.until('a plain line offers Copy', `${menuWords}.join() === 'content_copyCopy'`, 3000);
    T.key('Escape');
  });

  step('w-activity: the chat shows the task\'s own activity lines again', async () => {
    await T.js(`if (window.__paintWas) { paintState = window.__paintWas; window.__paintWas = null; } await refreshState(true); return true`);
  }, true);
};
