module.exports = (step, T) => {
  const { assert, fx, fs, path } = T;
  const buttons = () => T.js(`return [...document.querySelectorAll('dialog[open] button')].map((b) => b.textContent)`);
  const press = (label) => T.js(`[...document.querySelectorAll('dialog[open] button')].find((b) => b.textContent === ${JSON.stringify(label)}).click(); return 1`);
  const CARD = `document.querySelector('#board-sloth-w62')`;
  const menuOn = async () => {
    const [x, y] = await T.js(`const r = ${CARD}.getBoundingClientRect(); return [Math.round(r.left + 12), Math.round(r.top + r.height / 2)]`);
    T.wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'right', clickCount: 1 });
    T.wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'right', clickCount: 1 });
    await T.until('its menu', `!!document.querySelector('[role=menu]')`);
  };
  const items = () => T.js(`return [...[...document.querySelectorAll('[role=menu]')].at(-1).querySelectorAll('[role=menuitem]')].map((r) => r.querySelector('.flex-1')?.textContent || r.textContent)`);
  const remove = async () => {
    await menuOn();
    await T.js(`[...[...document.querySelectorAll('[role=menu]')].at(-1).querySelectorAll('[role=menuitem]')].find((r) => r.textContent.includes('Remove task')).click(); return 1`);
  };

  step('W62 the task board: a card has no buttons; right click holds open, sessions, stop, hide, remove and copy, and the menu floats; Remove asks in a dialog, Cancel keeps the task, the yes removes it', async () => {
    const task = path.join(fx.root, 'sloth-w62'), cwd = path.join(fx.root, 'checkouts', 'w62'), fake = path.join(fx.root, 'w62-cli.sh');
    fs.mkdirSync(task, { recursive: true });
    fs.mkdirSync(cwd, { recursive: true });
    fs.writeFileSync(path.join(task, 'group.json'), JSON.stringify({ front: 'ai_sloth', task_title: 'A task to remove', cwd: { coordinator: cwd }, sessions: {} }));
    fs.writeFileSync(fake, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    const cli = process.env.AI_SLOTH_CLI;
    process.env.AI_SLOTH_CLI = fake;
    try {
      await T.js(`refreshTasks().then(() => Board.toggle(true)); return 1`);
      await T.until('the board shows the task', `!!${CARD}`, 10000);
      assert.equal(await T.js(`return ${CARD}.querySelectorAll('button').length`), 0, 'no buttons on the card');
      const before = await T.js(`return [...document.querySelectorAll('#board-columns [id^="board-"]')].map((c) => Math.round(c.getBoundingClientRect().top))`);
      await menuOn();
      assert.deepEqual(await items(), ['Open this task', 'Show its sessions','Stop this task. Everything is kept', 'Show in the side bar', 'Remove task…', 'Copy task key']);
      assert.deepEqual(await T.js(`return [...document.querySelectorAll('#board-columns [id^="board-"]')].map((c) => Math.round(c.getBoundingClientRect().top))`), before, 'the menu floats: no card moves');
      await T.shot('w62-board-menu');
      T.key('Escape');
      await T.until('the menu closes', `!document.querySelector('[role=menu]')`);

      await remove();
      await T.until('it asks in a dialog', `document.querySelector('dialog[open] h2')?.textContent === 'Remove w62?'`);
      assert.ok((await T.js(`return document.querySelector('dialog[open]').textContent`)).includes('The folder it works in is not touched.'));
      assert.deepEqual(await buttons(), ['Cancel', 'Yes, remove'], 'Cancel, then the red yes');
      await T.shot('w62-tasks-remove-asks');
      await press('Cancel');
      await T.until('Cancel closes it and keeps the task', `!document.querySelector('dialog[open]') && !!${CARD}`);
      assert.ok(fs.existsSync(task), 'nothing removed before the yes');

      await remove();
      await T.until('asked again', `!!document.querySelector('dialog[open] h2')`);
      await press('Yes, remove');
      await T.until('removed and said', `document.querySelector('#status').textContent.includes('Removed w62') && !${CARD}`, 10000);
      assert.equal(fs.existsSync(task), false, 'the task is gone');
      assert.ok(fs.existsSync(cwd), 'the folder it worked in is untouched');
    } finally {
      process.env.AI_SLOTH_CLI = cli;
      fs.rmSync(task, { recursive: true, force: true });
      await T.js(`Board.toggle(false); return 1`);
    }
  });
};
