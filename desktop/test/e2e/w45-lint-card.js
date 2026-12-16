const { ipcMain } = require('electron');

const CARD = { id: 'q7', kind: 'lint', title: 'Can\'t fix a lint finding', by: 'agent:chat1', answer: null,
  options: ['Add an ignore line for this rule', 'Fix it another way', 'Leave it'],
  body: { finding: 'lf-3', rule: 'no-explicit-any', path: 'src/reminder.ts', line: 42, message: 'Unexpected any. Specify a different type.', set: 'built_in',
    repository: 'sense-frontend', why: 'Fixing this changes the reminder API other screens call.', session: 'chat1' } };
const LINE = { type: 'activity', at: '2026-12-06T14:02:00Z', id: 'a-91', kind: 'question', line: 'Lint no-explicit-any at src/reminder.ts:42: Fix it another way',
  opens: 'activity:a-91', points_to: 'lint:lf-3' };

function fakeBridge(T, asked) {
  const real = ipcMain._invokeHandlers.get('bridge');
  T.wc.ipc.removeHandler('bridge');
  T.wc.ipc.handle('bridge', async (e, cmd, args) => {
    if (cmd === 'ask_cards') return { ok: true, cards: asked.length ? [] : [CARD] };
    if (cmd === 'ask_answer') { asked.push(args); return { ok: true, said: 'Answered' }; }
    const r = await real(e, cmd, args);
    if (cmd === 'state' && asked.length && Array.isArray(r.items)) r.items = [...r.items, LINE];
    return r;
  });
}

const CARD_SEL = '#card [data-dock-card]';
const rows = (T) => T.js(`return [...document.querySelectorAll('${CARD_SEL} [role="radio"]')].filter((r) => !r.hidden).map((r) => [r.textContent, r.getAttribute('aria-checked')])`);
const sendButton = `[...document.querySelectorAll('${CARD_SEL} button')].at(-1)`;

module.exports = (step, T) => {
  const { assert } = T;
  step('W45 Can\'t fix a lint finding (screen only, fake bridge — not proof the backend works): the card shows the finding and three choices with none picked; Fix it another way opens a text field and Send; the answer goes through ask_answer and comes back as one activity line that opens Settings › Lint', async () => {
    const asked = [];
    try {
      fakeBridge(T, asked);
      await T.openTab('chat');
      await T.js(`go('chat'); reloadDock(); await refreshState(true)`);
      await T.until('the lint card', `document.querySelector('${CARD_SEL}')?.getAttribute('aria-label') === "Can't fix a lint finding"`);
      assert.deepEqual(await T.js(`const c = document.querySelector('${CARD_SEL}'); return [c.querySelector('h3').textContent, c.querySelector('[data-link]').dataset.link, c.querySelector('div.font-mono').textContent, c.querySelector('p').textContent]`),
        ['Can\'t fix a lint finding', 'src/reminder.ts:42', 'no-explicit-any · Unexpected any. Specify a different type.', 'Fixing this changes the reminder API other screens call.']);
      assert.deepEqual(await rows(T), CARD.options.map((o) => [o, 'false']), 'three choices, nothing picked');
      assert.deepEqual(await T.js(`return [${sendButton}.textContent, ${sendButton}.disabled, !!document.querySelector('${CARD_SEL} textarea:not([hidden])')?.offsetParent]`), ['Pick one', true, false]);
      await T.js(`const box = document.querySelector('#card');
        box.append(withId(permDock({ id: 'p9', role: 'chat1', tool: 'Bash', description: 'Run the tests', what: 'npm test' }), null, { 'data-other': 'perm' }),
          withId(dock({ kind: 'Approval', title: 'Commit the fix', meta: null, body: h('div', { class: 'ap-body' }, cardBody({ kind: 'push', why: 'The fix is ready to go out', exact: { repo: 'web', remote: 'origin', branch: 'fix', commit: 'abc123' } })),
            actions: [M3.button({ label: 'Approve', size: 32 })] }), null, { 'data-other': 'approval' }))`);
      const look = (sel) => T.js(`const el = document.querySelector(${JSON.stringify(sel)}), s = getComputedStyle(el); return [s.fontSize, s.fontWeight, s.lineHeight]`);
      const lint = (sel) => look(`#card [aria-label="Can't fix a lint finding"] ${sel}`);
      const [permTitle, apTitle, apBody, apButton] = [await look('#card [data-other="perm"] h3'), await look('#card [data-other="approval"] h3'), await look('#card [data-other="approval"] .ap-why'), await look('#card [data-other="approval"] button[data-variant="filled"]')];
      assert.deepEqual(permTitle, apTitle, 'the permission and approval titles match');
      assert.deepEqual(await lint('h3'), apTitle, 'title like the approval and permission cards');
      assert.deepEqual(await lint('p'), apBody, 'body line like the approval card\'s why');
      assert.deepEqual(await lint('[role="radio"]'), apBody, 'choice words like body text, not bigger');
      assert.deepEqual(await lint('button[data-variant="filled"]'), apButton, 'button like the approval button');
      assert.equal(await T.js(`return document.querySelector('#card [aria-label="Can\\'t fix a lint finding"] button[data-variant="filled"]').offsetHeight`), await T.js(`return document.querySelector('#card [data-other="approval"] button[data-variant="filled"]').offsetHeight`));
      await T.shot('w45-lint-card');
      await T.js(`document.querySelectorAll('#card [data-other]').forEach((x) => x.remove())`);
      await T.js(`const r = document.querySelectorAll('${CARD_SEL} [role="radio"]')[0]; r.focus(); r.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }))`);
      assert.deepEqual(await T.js(`return [document.activeElement.textContent, !!document.querySelector('${CARD_SEL} textarea').offsetParent]`), ['Fix it another way', true], 'Down from the first choice picks Fix it another way and shows the field');
      assert.deepEqual(await rows(T), [['Add an ignore line for this rule', 'false'], ['Fix it another way', 'true'], ['Leave it', 'false']], 'all three choices stay');
      assert.equal(await T.js(`const t = document.querySelector('${CARD_SEL} textarea').closest('label'); return t.previousElementSibling.textContent + ' | ' + t.nextElementSibling.textContent`), 'Fix it another way | Leave it', 'the field sits under the picked choice');
      assert.deepEqual(await T.js(`return [${sendButton}.textContent, ${sendButton}.disabled, !!document.querySelector('${CARD_SEL} textarea').offsetParent]`), ['Send', true, true], 'Send waits for the words');
      await T.js(`const t = document.querySelector('${CARD_SEL} textarea'); t.value = 'Write a small type for the three fields we use'; t.dispatchEvent(new Event('input'))`);
      assert.equal(await T.js(`return ${sendButton}.disabled`), false);
      await T.js(`document.querySelectorAll('${CARD_SEL} [role="radio"]')[2].click()`);
      assert.deepEqual(await T.js(`return [!!document.querySelector('${CARD_SEL} textarea').offsetParent, ${sendButton}.disabled]`), [false, false], 'another choice hides the field');
      await T.js(`const r = document.querySelectorAll('${CARD_SEL} [role="radio"]')[2]; r.focus(); r.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))`);
      assert.deepEqual(await T.js(`return [document.querySelector('${CARD_SEL} textarea').value, !!document.querySelector('${CARD_SEL} textarea').offsetParent, document.activeElement.textContent]`),
        ['Write a small type for the three fields we use', true, 'Fix it another way'], 'back by the arrow key: the field and its words return');
      await T.shot('w45-lint-card-another-way');
      await T.js(`${sendButton}.click()`);
      await T.until('answered through ask_answer', () => asked.length === 1);
      assert.deepEqual(asked[0], { card: 'q7', option: 2, typed: 'Write a small type for the three fields we use' });
      await T.until('the card gone', `document.querySelector('#card').hidden`);
      await T.js(`await refreshState(true)`);
      const LINK = '#items [data-activity][data-link="lint:lf-3"]';
      await T.until('one activity line', `document.querySelectorAll('${LINK}').length === 1`);
      assert.match(await T.js(`return document.querySelector('${LINK}').textContent`), /^ruleLint no-explicit-any at .*src\/reminder\.ts:42.*Fix it another way/);
      await T.shot('w45-lint-card-answered');
      await T.js(`document.querySelector('${LINK}').click()`);
      await T.until('Settings › Lint open', `document.querySelector('#view-settings h1')?.textContent === 'Lint'`);
    } finally {
      T.wc.ipc.removeHandler('bridge');
    }
  });
};
