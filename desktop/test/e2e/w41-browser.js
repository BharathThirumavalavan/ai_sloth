module.exports = (step, T) => {
  const { assert, fs, path, fx } = T;
  const { spawn } = require('node:child_process');
  const { pathToFileURL } = require('node:url');
  const { scriptCommand } = require('../../systems');
  const SCRIPTS = path.join(__dirname, '..', '..', '..', 'skill', 'scripts');
  const PAGE = path.join(fx.root, 'browser-page.html');

  const browser = (args) => new Promise((resolve, reject) => {
    const msgs = [{ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
      { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'browser', arguments: args } }].map((m) => JSON.stringify(m)).join('\n') + '\n';
    const [program, ...words] = scriptCommand(fx.pythonProgram, path.join(SCRIPTS, 'notepad_mcp.py'), path.join(SCRIPTS, 'group.sh'), fx.issue, 'step4');
    const child = spawn(program, words, { env: { ...process.env, SHARED_SPACE_ROOT: fx.root } });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.on('error', reject);
    child.on('close', () => {
      const res = JSON.parse(out.trim().split('\n')[1]).result;
      resolve({ error: res.isError, text: res.content[0].text });
    });
    child.stdin.end(msgs);
  });
  const ok = async (args) => {
    const r = await browser(args);
    assert.ok(!r.error, r.text);
    return r.text;
  };

  step('w41 the Test step drives the window\'s own browser: open a local page, type, click, read, screenshot, console', async () => {
    fs.writeFileSync(PAGE, `<!doctype html><title>Sign in</title>
      <label>Name <input id="name"></label>
      <button onclick="document.querySelector('#out').textContent = 'Hello ' + document.querySelector('#name').value; console.log('greeted')">Greet</button>
      <p id="out">nobody yet</p>`);
    assert.match(await ok({ action: 'open', target: pathToFileURL(PAGE).href }), /Opened file:.*browser-page\.html: Sign in/);
    await ok({ action: 'type', target: 'Name', text: 'Ada' });
    await ok({ action: 'click', target: 'Greet' });
    assert.equal(await ok({ action: 'read', target: '#out' }), 'Hello Ada');
    assert.match(await ok({ action: 'read' }), /Greet/);
    const shot = (await ok({ action: 'screenshot' })).match(/evidence\/browser-[\w-]+\.png/)[0];
    assert.ok(fs.statSync(path.join(fx.g, shot)).size > 0, 'the screenshot is saved in the task folder');
    assert.match(await ok({ action: 'console' }), /greeted/);
  });

  step('w41 what the browser cannot do is said in words', async () => {
    const missing = await browser({ action: 'click', target: 'No such button' });
    assert.deepEqual([missing.error, /Nothing on file:.* matches No such button/.test(missing.text)], [true, true]);
    const unknown = await browser({ action: 'scroll' });
    assert.deepEqual([unknown.error, unknown.text.startsWith('action is one of')], [true, true]);
  });
};
