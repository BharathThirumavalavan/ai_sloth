const fs = require('node:fs');
const path = require('node:path');

const BUTTON = '#chat-mode', RANGE = '#mode-panel input[type=range]';
const FITS = `const inside = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && e.scrollWidth <= e.clientWidth; };
          const box = document.querySelector('#box').getBoundingClientRect();
          return [inside(document.querySelector('#mode-panel')), [...document.querySelectorAll('#box-tools button')].every((b) => { const r = b.getBoundingClientRect(); return r.left >= box.left && r.right <= box.right; })]`;

function chatBox(T) {
  const { fx } = T;
  const FILE = path.join(path.dirname(process.env.CLAUDE_GROUP_CONFIG), 'work-modes.json'), LOCK = path.join(path.dirname(FILE), '.work-modes.lock');
  const label = () => T.js(`return document.querySelector('${BUTTON}').getAttribute('aria-label')`);
  const labelIs = (name) => T.until(`the button says ${name}`, `document.querySelector('${BUTTON}')?.getAttribute('aria-label') === 'Working mode: ${name}'`, 15000);
  const saved = () => (fs.existsSync(FILE) ? Object.values(JSON.parse(fs.readFileSync(FILE, 'utf8')).projects).map((p) => p.mode) : []);
  const line = (words) => T.js(`return document.querySelector('#mode-panel [data-mode-${words}]').textContent`);
  const open = async () => {
    await T.click(BUTTON);
    await T.until('the panel with its slider, the keys on it', `document.activeElement === document.querySelector('${RANGE}')`);
  };
  const close = async () => {
    T.key('Escape');
    await T.until('the panel closed, the keys back on the button', `!document.querySelector('#mode-panel') && document.activeElement?.id === 'chat-mode'`);
  };
  const ask = async (words) => {
    const before = fx.rows('talk-sent.jsonl').length;
    await T.js(`msg.value = ${JSON.stringify(words)}; msg.dispatchEvent(new Event('input')); submit(); return 1`);
    await T.until('sent', () => fx.rows('talk-sent.jsonl').length > before, 15000);
    return fx.calls().filter((c) => c[0] === 'send').at(-1)[2];
  };
  return { label, labelIs, saved, line, open, close, ask, LOCK };
}

function picking(step, T) {
  const { assert, fx } = T, { labelIs, saved, line, open, close, ask } = chatBox(T);

  step('W108 The chat box says the working mode, Hands on at first; the slider changes it with the keys or a click on a label, the next message carries it, the bubble does not', async () => {
    await T.openSession();
    await T.openTab('chat');
    await labelIs('Hands on');
    assert.match(await ask('Is it on?'), /Is it on\?\nWorking mode: Hands on$/);
    await open();
    assert.deepEqual([await line('about'), await line('where'), await line('fault'), saved()],
      ['Shows a plan and waits for your yes. Small steps, asks when unsure.', 'Applies to every task in work', '', []], 'opening picks no mode');
    assert.deepEqual(await T.js(`const i = document.querySelector('${RANGE}'); return [i.getAttribute('aria-label'), i.getAttribute('aria-valuetext'), document.querySelector('#mode-panel').getAttribute('role'), document.querySelector('${BUTTON}').getAttribute('aria-expanded')]`),
      ['Working mode', 'Hands on', 'dialog', 'true']);
    T.key('Right');
    await labelIs('Balanced');
    assert.deepEqual([await line('about'), saved()], ['You approve the plan once, then it carries on without asking.', ['balanced']]);
    await T.js(`[...document.querySelectorAll('#mode-panel [data-stops] span')].at(-1).click()`);
    await labelIs('Break and fix');
    assert.match(await ask('Try it'), /Try it\nWorking mode: Break and fix$/);
    assert.equal(fx.rows('talk-sent.jsonl').at(-1).text, 'Try it');
    await T.until('the bubble shows only what was typed', `[...document.querySelectorAll('#items .you .bubble')].at(-1)?.textContent.includes('Try it')`);
    assert.equal(await T.js(`return document.querySelector('#items').textContent.includes('Working mode')`), false);
  });

  step('W108 The panel says when the chat\'s session cannot change code in any mode, and says nothing for one that can', async () => {
    const file = path.join(fx.g, 'group.json'), was = fs.readFileSync(file, 'utf8'), task = JSON.parse(was);
    const said = `document.querySelector('#mode-panel [data-mode-session]')?.textContent`;
    assert.equal(await T.js(`return ${said}`), '', 'Build may change code');
    await close();
    task.agents.chat1.code = false;
    fs.writeFileSync(file, JSON.stringify(task));
    try {
      await open();
      await T.until('the line', `${said} === 'Build cannot change code in any mode.'`);
      await T.shot('w108-cannot-change-code');
      await close();
    } finally { fs.writeFileSync(file, was); }
  });

  step('W108 The mode survives a reload', async () => {
    await T.js(`window.__before = true; return 1`);
    T.wc.reload();
    await T.until('the new page', `window.__before === undefined && !!document.querySelector('${BUTTON}')`, 15000);
    await labelIs('Break and fix');
    assert.deepEqual(saved(), ['free']);
  });
}

function sendingAndFailing(step, T) {
  const { assert } = T, { label, labelIs, saved, line, open, close, ask, LOCK } = chatBox(T);

  step('W108 Pick and send at once: the message waits for the mode; a pick that cannot be saved goes back and says why', async () => {
    await T.openSession();
    await open();
    await T.js(`[...document.querySelectorAll('#mode-panel [data-stops] span')][1].click()`);
    assert.match(await ask('Right after'), /\nWorking mode: Balanced$/);
    fs.rmSync(LOCK, { force: true, recursive: true });
    fs.mkdirSync(LOCK);
    try {
      T.key('Left');
      await T.until('the reason, in the panel', `document.querySelector('#mode-panel [data-mode-fault]').textContent.startsWith('Not changed: ')`, 15000);
      assert.deepEqual([await T.js(`return document.querySelector('${RANGE}').dataset.value`), await label(), saved()], ['balanced', 'Working mode: Balanced', ['balanced']]);
      await T.shot('w108-not-saved');
    } finally { fs.rmdirSync(LOCK); }
    T.key('Left');
    await labelIs('Hands on');
    assert.equal(await line('fault'), '');
    await close();
  });
}

function fitting(step, T) {
  const { assert } = T, { open, close } = chatBox(T);

  step('W108 The button and the panel fit in a 1000px window, in dark and light', async () => {
    const was = T.win.getContentSize();
    await T.js(`[...document.querySelectorAll('.snackbar')].forEach((s) => s.remove()); return 1`);
    try {
      await T.size(1000, 700);
      for (const scheme of ['dark', 'light']) {
        await T.js(`Settings.applyTheme(${scheme === 'light' ? `{ background: '#f8f9fa' }` : ''}); return 1`);
        await open();
        const fits = await T.js(FITS);
        await T.shot(`w108-panel-${scheme}`);
        assert.deepEqual(fits, [true, true]);
        await close();
      }
    } finally {
      await T.js(`Settings.applyTheme(); return 1`);
      await T.size(...was);
    }
  });
}

module.exports = (step, T) => { for (const part of [picking, sendingAndFailing, fitting]) part(step, T); };
