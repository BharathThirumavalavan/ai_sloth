const { shell } = require('electron');

module.exports = (step, T) => {
  const { assert, fs, path, fx } = T;
  const NOTE = `[...document.querySelectorAll('#items .note')].find((n) => n.textContent.includes('Where the settings live'))`;
  const WEB = `${NOTE}?.querySelector('[data-sources] [data-kind="web"]')`, FILE = `${NOTE}?.querySelector('[data-sources] [data-kind="path"]')`;
  const opened = [];
  const centre = (sel) => T.js(`const r = ${sel}.getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]`);
  const hover = async (sel, name) => {
    const [x, y] = await centre(sel);
    T.wc.sendInputEvent({ type: 'mouseMove', x, y });
    await T.until('the tooltip shows', `!!document.querySelector('[role="tooltip"]')`, 5000);
    await T.sleep(300);
    await T.shot(name);
    return T.js(`return document.querySelector('[role="tooltip"]').textContent`);
  };

  step('w84 a reply with a Sources row: each chip says where it goes, and a web chip shows it leaves the app', async () => {
    shell.openExternal = async (url) => { opened.push(url); };
    await T.closeAllTabs();
    await T.openSession();
    fs.mkdirSync(path.join(fx.repo, 'review'), { recursive: true });
    fs.writeFileSync(path.join(fx.repo, 'review/kinds.js'), 'const a = 1;\nconst b = 2;\n');
    const text = ['Where the settings live', 'The project file wins over the user file.', '**Sources**',
      '- https://docs.claude.com/en/docs/claude-code/settings', '- review/kinds.js:2'].join('\n');
    fs.appendFileSync(path.join(fx.g, 'inbox.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), from: T.SESSION, kind: 'info', text, by: 'test' })}\n`);
    await T.js(`document.querySelector('#doc-head [data-tab-kind="chat"]')?.click()`);
    await T.until('a web and a file chip in the Sources row', `!!${WEB} && !!${FILE}`, 20000);
    await T.js(`${NOTE}.scrollIntoView({ block: 'center' })`);
    await T.sleep(400);
    assert.deepEqual(await T.js(`return [...${WEB}.querySelectorAll('.icon')].map((i) => i.textContent)`), ['open_in_new']);
    assert.equal(await hover(WEB, 'w84-web-chip-tooltip'), 'Opens docs.claude.com in your browser');
    T.wc.sendInputEvent({ type: 'mouseMove', x: 1, y: 1 });
    await T.until('the tooltip goes', `!document.querySelector('[role="tooltip"]')`, 5000);
    assert.equal(await hover(FILE, 'w84-file-chip-tooltip'), 'Opens kinds.js in the editor');
  });

  step('w84 a real click on the web chip opens its address in the browser and says so', async () => {
    opened.length = 0;
    await T.js(`status('')`);
    T.mouseClick(...await centre(WEB));
    await T.until('the status line says where it went', `document.querySelector('#status .truncate')?.textContent === 'Opened docs.claude.com in your browser'`, 5000);
    assert.deepEqual(opened, ['https://docs.claude.com/en/docs/claude-code/settings']);
  });

  step('w84 when the browser cannot be started the chip says so instead of doing nothing', async () => {
    shell.openExternal = async () => { throw new Error('no browser'); };
    T.mouseClick(...await centre(WEB));
    await T.until('the status line says it failed', `document.querySelector('#status .truncate')?.textContent === 'docs.claude.com could not be opened in your browser'`, 5000);
  });
};
