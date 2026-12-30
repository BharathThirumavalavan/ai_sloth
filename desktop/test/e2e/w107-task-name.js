const assert = require('node:assert/strict');

module.exports = (step, T) => {
  const { fx, fs, path } = T;

  step('W107 New task takes any name, passes it on as typed, and an error goes as soon as you type', async () => {
    const log = path.join(fx.root, 'w107.log'), typed = 'Job hunting: résumé & cover letters!';
    process.env.AI_SLOTH_CLI = fx.fakeCommand('w107.py', log, 'ascii(sys.argv[1:])');
    try {
      await T.js('openNewTask()');
      await T.until('the page', `!!document.querySelector('#task-name')`);
      assert.equal(await T.js(`return document.querySelector('[data-task-area]').textContent.includes('issue id')`), false, 'no word about an id');
      await T.click('#task-start');
      await T.until('no folder: said in words', `document.querySelector('#new-task-said').textContent.startsWith('Choose the folder')`);
      await T.js(`const box = document.querySelector('#task-name'); box.value = ${JSON.stringify(typed)}; box.dispatchEvent(new Event('input', { bubbles: true }))`);
      await T.until('the old error is gone', `document.querySelector('#new-task-said').textContent === ''`);
      await T.shot('w107-new-task');
      await T.js(`NEW.folder = ${JSON.stringify(fx.repo)}`);
      await T.click('#task-start');
      for (let i = 0; i < 100 && !(fs.existsSync(log) && fs.readFileSync(log, 'utf8').includes('--name')); i++) await T.sleep(100);
      assert.ok(fs.readFileSync(log, 'utf8').includes("'--name', 'Job hunting: r\\xe9sum\\xe9 & cover letters!'"), fs.readFileSync(log, 'utf8'));
    } finally {
      delete process.env.AI_SLOTH_CLI;
      await T.click('#new-task-cancel');
    }
  });

  step('W107 the task shows by its name, not its id, in the title bar and the title menu', async () => {
    await T.click('#command-center');
    await T.until('the title menu', `!!document.querySelector('#title-menu')`);
    const shown = await T.js(`return [document.querySelector('#issue-key').getClientRects().length, document.querySelector('#task').textContent, document.querySelector('#title-menu [aria-checked="true"] .flex-1').textContent]`);
    assert.deepEqual(shown, [0, S_TASK, S_TASK]);
    T.key('Escape');
    await T.until('closed', `!document.querySelector('#title-menu')`);
  });
};
const S_TASK = 'Reminder emails name the wrong technician';
