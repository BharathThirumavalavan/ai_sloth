const MENU = '[role="menu"][aria-label="Change folder"]';
const TRUST = '[data-scm-dialog="folder-trust"]', BUSY = '[data-scm-dialog="folder-change"]', ALL = '#recent-folders';

function folderKit(T) {
  const { fs, path, fx } = T, record = path.join(fx.g, 'group.json');
  const made = (name) => { const p = path.join(fx.root, name); fs.mkdirSync(p, { recursive: true }); return p; };
  const kit = {
    record, was: fs.readFileSync(record, 'utf8'), other: made('code/kb'), third: made('code/a-client-with-a-very-long-folder-name/the-second-long-folder-name/website'),
    task: (more) => fs.writeFileSync(record, JSON.stringify({ ...JSON.parse(kit.was), cwd: JSON.parse(fs.readFileSync(record, 'utf8')).cwd, ...more })),
    cwds: () => [...new Set(Object.values(JSON.parse(fs.readFileSync(record, 'utf8')).cwd))],
    async build(state) {
      T.states({ chat1: state });
      await T.until(`Build is ${state}`, `readTeam().then(() => S.team.chats.some((c) => c.name === 'chat1' && (c.state === 'working') === ${state === 'working'}))`);
    },
    rows: () => T.js(`return [...document.querySelectorAll('${MENU} [data-value]')].map((b) => b.dataset.value)`),
    onScreen: (sel) => T.js(`const b = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return b.width > 0 && b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight`),
    async open() {
      await T.js(`document.querySelector('#sb-folder').click()`);
      await T.until('the folder menu', `!!document.querySelector('${MENU} [data-value="choose"]')`);
      await T.sleep(300);
    },
    async pick(value) {
      await kit.open();
      await T.js(`window.__before = true; [...document.querySelectorAll('${MENU} [data-value]')].find((b) => b.dataset.value === ${JSON.stringify(value)}).click()`);
    },
    moved: (folder) => T.until('the window back in the new folder', `window.__before === undefined && typeof S !== 'undefined' && S.st?.cwd === ${JSON.stringify(folder)} && !!document.querySelector('#sb-folder')`, 20000),
  };
  return kit;
}

module.exports = (step, T) => {
  let made;
  const kit = () => (made ??= folderKit(T));
  opening(step, T, kit);
  changing(step, T, kit);
  listing(step, T, kit);
  goingBack(step, T, kit);
};

function opening(step, T, kitOf) {
  const { assert, fs, path, fx } = T;

  step('W111 the bottom folder opens a menu: the current folder, the ones opened before, More and Choose folder', async () => {
    const kit = kitOf();
    await T.openSession();
    T.states({ chat1: 'idle' });
    fs.writeFileSync(path.join(process.env.AI_SLOTH_USER_DATA, 'recent-folders.json'), JSON.stringify([kit.other, kit.third, path.join(fx.root, 'gone')]));
    await kit.open();
    assert.deepEqual(await kit.rows(), [fx.repo, kit.other, kit.third, 'more', 'choose']);
    assert.deepEqual(await T.js(`return ['Current', 'Recently opened'].map((w) => document.querySelector('${MENU}').innerText.includes(w))`), [true, true]);
    assert.equal(await kit.onScreen(MENU), true, 'the whole menu is on screen');
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('${MENU} [data-value] span[title]:first-of-type')].filter((n) => n.scrollWidth > n.clientWidth).map((n) => n.title)`), [], 'a long path is cut, never the name');
    await T.shot('w111-menu-from-the-bottom-bar');
    T.key('Escape');
    await T.until('closed', `!document.querySelector('${MENU}')`);
  });

  step('W111 a working session is asked about first; Cancel moves nothing', async () => {
    const kit = kitOf();
    await kit.build('working');
    await kit.pick(kit.other);
    await T.until('the question', `!!document.querySelector('${BUSY}')`);
    await T.sleep(300);
    await T.shot('w111-a-session-is-working');
    await T.js(`[...document.querySelectorAll('${BUSY} button')].find((b) => b.textContent === 'Cancel').click(); return 1`);
    await T.until('closed', `!document.querySelector('${BUSY}')`);
    assert.deepEqual(kit.cwds(), [fx.repo]);
    await kit.build('idle');
  });
}

function changing(step, T, kitOf) {
  const { assert, fx } = T;

  step('W111 a folder new to Claude needs a yes; then the task works there, its chat stays, and the old folder\'s file tab is gone', async () => {
    const kit = kitOf();
    await T.js(`Tabs.open({ kind: 'file', key: 'file:app/reminders.js', path: 'app/reminders.js' }); return 1`);
    await T.until('the file tab', `!!Layout.groupOf(S.layout, 'file:app/reminders.js')`);
    const said = await T.js(`return document.querySelectorAll('#items > *').length`);
    kit.task({ claude_folder: process.env.AI_SLOTH_CLAUDE_HOME });
    await kit.pick(kit.other);
    await T.until('the trust question', `!!document.querySelector('${TRUST}')`, 15000);
    assert.deepEqual(kit.cwds(), [fx.repo], 'nothing moves before the yes');
    await T.sleep(300);
    await T.shot('w111-trust');
    await T.click(`${TRUST} [data-yes]`);
    await kit.moved(kit.other);
    assert.deepEqual(kit.cwds(), [kit.other]);
    assert.equal(await T.js(`return !!Layout.groupOf(S.layout, 'file:app/reminders.js')`), false);
    await T.until('the chat with its messages', `document.querySelectorAll('#items > *').length >= ${Math.min(said, 5)}`, 15000);
    assert.equal(await kit.onScreen('#sb-folder'), true);
    await T.shot('w111-after-the-change');
  });
}

function listing(step, T, kitOf) {
  const { assert, fs, fx } = T;

  step('W111 the task name at the top has Change folder, which opens the same menu; the folder left behind is first in it', async () => {
    const kit = kitOf();
    await T.click('#command-center');
    await T.until('the task list', `!document.querySelector('#task-quick').hidden`);
    await T.sleep(300);
    assert.equal(await kit.onScreen('#task-folder'), true);
    await T.shot('w111-task-name-list');
    await T.click('#task-folder');
    await T.until('the folder menu', `!!document.querySelector('${MENU}')`);
    assert.deepEqual((await kit.rows()).slice(0, 2), [kit.other, fx.repo]);
    await T.sleep(300);
    await T.shot('w111-menu-from-the-task-name');
    T.key('Escape');
    await T.until('closed', `!document.querySelector('${MENU}')`);
  });

  step('W111 More lists every folder with a search; remove takes one off the list only', async () => {
    const kit = kitOf();
    await kit.pick('more');
    await T.until('the list', `document.querySelectorAll('${ALL} [role="option"]').length === 2`);
    await T.sleep(300);
    await T.shot('w111-more');
    await T.js(`const f = document.querySelector('${ALL} input'); f.value = 'website'; f.dispatchEvent(new Event('input')); return 1`);
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('${ALL} [role="option"]')].map((r) => r.dataset.id)`), [kit.third]);
    await T.js(`document.querySelector('${ALL} [role="option"] button').click(); return 1`);
    await T.until('it is off the list', `document.querySelectorAll('${ALL} [role="option"]').length === 0`);
    assert.ok(fs.existsSync(kit.third), 'the folder itself is untouched');
    T.key('Escape');
    await T.until('closed', `!document.querySelector('${ALL}')`);
  });
}

function goingBack(step, T, kitOf) {
  const { assert, fs, path, fx } = T;

  step('W111 Choose folder goes back to the first folder and the session starts there by itself; a narrow window keeps the folder name', async () => {
    const kit = kitOf();
    const agent = { role: 'helper', helper: true, label: 'Build', step: 'implement', model: 'opus', effort: 'high', code: true, handoff: path.join(fx.g, 'docs/handoffs/chat1.md') };
    kit.task({ sessions: { chat1: '11111111-2222-4333-8444-555555555555' }, agents: { chat1: agent }, cwd: { coordinator: kit.other, chat1: kit.other } });
    await kit.build('idle');
    process.env.AI_SLOTH_PICK = fx.repo;
    const startedIn = () => fx.calls().filter((c) => c[0] === 'run' && c[c.indexOf('--name') + 1] === `${fx.issue}-chat1`).map((c) => c[c.indexOf('--cwd') + 1]);
    try {
      await kit.pick('choose');
      await kit.moved(fx.repo);
      assert.deepEqual(kit.cwds(), [fx.repo]);
      await T.until('the session starts in the folder', () => startedIn().at(-1) === fx.repo, 20000);
      const [w, h] = T.win.getContentSize();
      await T.size(760, h);
      assert.equal(await T.js(`const n = document.querySelector('#sb-folder [data-path]').lastChild; return n.scrollWidth <= n.clientWidth && n.textContent`), path.basename(fx.repo));
      await T.shot('w111-narrow');
      await T.size(w, h);
    } finally {
      delete process.env.AI_SLOTH_PICK;
      fs.writeFileSync(kit.record, kit.was);
    }
  });
}
