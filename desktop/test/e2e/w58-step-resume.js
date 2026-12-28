const assert = require('node:assert/strict');
const net = require('node:net');
const { windows } = require('../../main.js');
const { WINDOWS } = require('../../systems');

module.exports = (step, T) => {
  const { fx, fs, path } = T;
  const gj = path.join(fx.g, 'group.json'), sp = path.join(fx.g, 'stopped.json'), sf = path.join(fx.hcDir, 'states.json');
  const keep = () => [[gj, fs.readFileSync(gj, 'utf8')], [sf, fs.readFileSync(sf, 'utf8')], [sp, fs.existsSync(sp) ? fs.readFileSync(sp, 'utf8') : null]];
  const putBack = (kept) => kept.forEach(([f, text]) => (text === null ? fs.rmSync(f, { force: true }) : fs.writeFileSync(f, text)));
  const chat = (step) => ({ helper: true, label: step, step, model: 'opus' });
  const withChats = (started, agents) => {
    const j = JSON.parse(fs.readFileSync(gj, 'utf8'));
    fs.writeFileSync(gj, JSON.stringify({ ...j, agents: { ...j.agents, ...agents }, sessions: { ...j.sessions, ...Object.fromEntries(started.map((n) => [n, `s-${n}`])) } }));
  };
  const chatOf = (n) => `S.team?.chats?.find((c) => c.name === '${n}')`;
  // Windows has no signal that pauses a program, so there the bridge is not told of the reads instead.
  const pause = (proc) => (WINDOWS ? Object.assign(proc.stdin, { write: () => true }) : proc.kill('SIGSTOP'));
  const goOn = (proc) => (WINDOWS ? delete proc.stdin.write : proc.kill('SIGCONT'));

  step('W58 on load, a session that was running comes back with its history; one stopped by the user or never started stays as it is', async () => {
    const kept = keep(), log = path.join(fx.root, 'w58-back.log');
    withChats(['chat2', 'chat3'], { chat2: chat('plan'), chat3: chat('implement'), chat4: chat('review') });
    fs.writeFileSync(sp, JSON.stringify(['chat3']));
    process.env.AI_SLOTH_CLI = fx.fakeCommand('w58-back.py', log);
    try {
      assert.deepEqual(await T.js('const { away } = await window.sloth.sessionsAway(); await bringSessionsBack(); return away'), ['chat2'], 'the running session comes back; chat3 the user stopped and chat4 never started do not');
      assert.equal(fs.readFileSync(log, 'utf8'), `resume ${fx.issue} chat2\n`, 'by the usual resume, which finds its session in the task database');
    } finally {
      delete process.env.AI_SLOTH_CLI;
      putBack(kept);
    }
  });

  step('W58 a session brought back outside the window, after the terminal watch failed at start: its page stops saying it is stopped, from the terminal event alone', async () => {
    const kept = keep(), where = fx.hostAddress('w58-watch'), was = process.env.AI_SLOTH_PTY_SOCK, watching = [];
    const server = net.createServer((sock) => sock.once('data', (line) => {
      if (String(line).includes('"watch"')) watching.push(sock); else sock.end('{"ok":false}\n');
    })).listen(where);
    withChats(['chat2'], { chat2: chat('plan') });
    process.env.AI_SLOTH_CLI = fx.fakeCommand('w58-quiet.py');
    try {
      await T.js('return refreshTeam()');
      await T.until('the session listed, stopped', `${chatOf('chat2')}?.state === 'stopped'`, 10000);
      await T.js(`showPeek('chat2')`);
      await T.until('the stopped session\'s page', `S.role === 'chat2' && !!document.querySelector('#resume-card')`, 10000);
      process.env.AI_SLOTH_PTY_SOCK = where;
      assert.equal((await T.js(`return window.sloth.restartSession('chat2', null)`)).ok, true);
      await T.until('the window watches the terminals again once a session was started', () => watching.length > 0, 5000);
      await T.sleep(1500);
      assert.equal(await T.js(`return !!document.querySelector('#resume-card')`), true, 'nothing has started yet: still stopped');
      T.states({ chat2: 'idle' });
      watching[0].write(`${JSON.stringify({ changed: `${fx.issue}-chat2`, status: 'idle' })}\n`);
      await T.until('the page and the list agree it runs', `${chatOf('chat2')}.state !== 'stopped' && !document.querySelector('#resume-card')`, 8000);
    } finally {
      process.env.AI_SLOTH_PTY_SOCK = was;
      delete process.env.AI_SLOTH_CLI;
      watching.forEach((s) => s.destroy());
      server.close();
      putBack(kept);
      await T.js(`hideSession('chat2'); go('chat'); refreshTeam()`);
    }
  });

  step('W58 a sessions read the bridge never answers is given up after 30 s, so the next read runs and shows the sessions as they are', async () => {
    const kept = keep(), bridge = [...windows.values()][0].bridge.proc;
    await T.until('no team read under way', '!S.busy.team', 15000);
    pause(bridge);
    try {
      await T.js('refreshTeam(); return null');
      await T.js('refreshTeam(); return null');
      assert.deepEqual(await T.js(`return [S.busy.team, Object.keys(S.again)]`), [true, ['team']], 'the second read waits behind the first');
      await T.until('the first given up within its bound, so the waiting read runs', `S.busy.team && !('team' in S.again)`, 35000);
      assert.match(await T.js(`return document.querySelector('#status').textContent`), /did not answer/, 'said, not swallowed');
    } finally {
      goOn(bridge);
    }
    try {
      T.states({ [T.SESSION]: 'idle' });
      await T.js('refreshTeam(); return null');
      await T.until('the next read shows the sessions as they are', `${chatOf(T.SESSION)}?.state === 'idle'`, 40000);
    } finally {
      putBack(kept);
      await T.js('refreshTeam(); return null');
    }
  });
};
