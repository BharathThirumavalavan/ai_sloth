const assert = require('node:assert/strict');
const net = require('node:net');
const { windows } = require('../../main.js');

module.exports = (step, T) => {
  const { fx, fs, path } = T;
  const gj = path.join(fx.g, 'group.json'), sp = path.join(fx.g, 'stopped.json'), sf = path.join(fx.hcDir, 'states.json');
  const keep = () => [[gj, fs.readFileSync(gj, 'utf8')], [sf, fs.readFileSync(sf, 'utf8')], [sp, fs.existsSync(sp) ? fs.readFileSync(sp, 'utf8') : null]];
  const putBack = (kept) => kept.forEach(([f, text]) => (text === null ? fs.rmSync(f, { force: true }) : fs.writeFileSync(f, text)));
  const withSteps = (running, agents) => {
    const j = JSON.parse(fs.readFileSync(gj, 'utf8'));
    fs.writeFileSync(gj, JSON.stringify({ ...j, roles: [...j.roles, ...running], agents: { ...j.agents, ...agents } }));
  };
  const fakeCli = (name, body) => {
    const file = path.join(fx.root, name);
    fs.writeFileSync(file, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
    process.env.AI_SLOTH_CLI = file;
  };

  step('W58 on load, a step session that was running comes back with its history; one finished, stopped by the user or never started stays as it is', async () => {
    const kept = keep(), log = path.join(fx.root, 'w58-back.log');
    withSteps(['step2', 'step3'], { step1: { role: 'builder', step: 'brainstorm' }, step2: { role: 'builder', step: 'plan' }, step3: { role: 'builder', step: 'implement' } });
    fs.writeFileSync(sp, JSON.stringify(['step3']));
    fakeCli('w58-back.sh', `echo "$@" >> ${log}`);
    try {
      assert.deepEqual(await T.js('return window.sloth.sessionsBack()'), { ok: true, back: ['step2'] }, 'the running step comes back; the finished step1 and step3 the user stopped do not');
      assert.equal(fs.readFileSync(log, 'utf8'), `resume ${fx.issue} step2\n`, 'by the usual resume, which finds its session in the task database');
    } finally {
      delete process.env.AI_SLOTH_CLI;
      putBack(kept);
    }
  });

  step('W58 a step brought back outside the window, after the terminal watch failed at start: its page stops saying it is stopped, from the terminal event alone', async () => {
    const kept = keep(), where = path.join(fx.root, 'w58-watch.sock'), was = process.env.AI_SLOTH_PTY_SOCK, watching = [];
    const server = net.createServer((sock) => sock.once('data', (line) => {
      if (String(line).includes('"watch"')) watching.push(sock); else sock.end('{"ok":false}\n');
    })).listen(where);
    withSteps(['step1'], { step1: { role: 'builder', step: 'brainstorm' } });
    fakeCli('w58-quiet.sh', 'exit 0');
    try {
      await T.js('return refreshTeam()');
      await T.until('the step in the team, stopped', `S.team?.team?.step1?.state === 'stopped'`, 10000);
      await T.js(`showPeek('step1')`);
      await T.until('the stopped step\'s page', `S.role === 'step1' && !!document.querySelector('#resume-card')`, 10000);
      process.env.AI_SLOTH_PTY_SOCK = where;
      assert.equal((await T.js(`return window.sloth.restartSession('step1', null)`)).ok, true);
      await T.until('the window watches the terminals again once a session was started', () => watching.length > 0, 5000);
      await T.sleep(1500);
      assert.equal(await T.js(`return !!document.querySelector('#resume-card')`), true, 'nothing has started yet: still stopped');
      T.states({ step1: 'idle' });
      watching[0].write(`${JSON.stringify({ changed: `${fx.issue}-step1`, status: 'idle' })}\n`);
      await T.until('the page and the team agree it runs', `S.team.team.step1.state !== 'stopped' && !document.querySelector('#resume-card')`, 8000);
    } finally {
      process.env.AI_SLOTH_PTY_SOCK = was;
      delete process.env.AI_SLOTH_CLI;
      watching.forEach((s) => s.destroy());
      server.close();
      putBack(kept);
      await T.js(`hideSession('step1'); go('chat'); refreshTeam()`);
    }
  });

  step('W58 a team read the bridge never answers is given up after 30 s, so the next read runs and shows the team as it is', async () => {
    const kept = keep(), bridge = [...windows.values()][0].bridge.proc;
    await T.until('no team read under way', '!S.busy.team', 15000);
    process.kill(bridge.pid, 'SIGSTOP');
    try {
      const asked = await T.js('refreshTeam(); return S.teamAsked');
      await T.js('refreshTeam(); return null');
      assert.deepEqual(await T.js(`return [S.busy.team, Object.keys(S.again)]`), [true, ['team']], 'the second read waits behind the first');
      await T.until('the first given up within its bound, so the waiting read runs', `S.teamAsked > ${asked}`, 35000);
      assert.match(await T.js(`return document.querySelector('#status').textContent`), /did not answer/, 'said, not swallowed');
    } finally {
      process.kill(bridge.pid, 'SIGCONT');
    }
    try {
      T.states({ tester: 'working' });
      await T.js('refreshTeam(); return null');
      await T.until('the next read shows the team as it is', `S.team.team.tester.state === 'working'`, 40000);
    } finally {
      putBack(kept);
      await T.js('refreshTeam(); return null');
    }
  });
};
