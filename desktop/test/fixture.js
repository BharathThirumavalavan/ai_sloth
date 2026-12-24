const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { WINDOWS, gpgHome, pythonOf, scriptCommand, slashes } = require('../systems');

const SCRIPTS = path.join(__dirname, '../../skill/scripts'), PYTHON = pythonOf(path.join(__dirname, '../..'));
// Git for Windows comes with settings that rewrite line ends.
if (WINDOWS) Object.assign(process.env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' });

function python(args, options = {}) {
  const [program, ...rest] = scriptCommand(PYTHON, ...args);
  return execFileSync(program, rest, { encoding: 'utf8', timeout: 60_000, ...options }).replaceAll('\r\n', '\n');
}

const STAND_IN = 'import sys; from pathlib import Path; from stand_in_program import stand_in_program; stand_in_program(Path(sys.argv[1]), sys.stdin.read())';
const standIn = (file, script) => python(['-c', STAND_IN, file], { cwd: SCRIPTS, input: script });

const at = (minutes) => new Date(Date.now() + minutes * 60000).toISOString().replace(/\.\d+Z$/, 'Z');
const TASK = 'Reminder emails name the wrong technician';
const PLAN = `**What I understood:** Reminder emails show whoever was first assigned, not the technician now on the job.
**Main issue or side work:** The email reads the name from a stale copy.
**Rules:** Local edits only. No commit, push or post without its own yes.
| What changes | Why | Side effect |
|---|---|---|
| Reminder reads the current technician | The saved copy goes stale on reassignment | None for jobs never reassigned |
| Several technicians: all names listed | A job can have a crew | Longer emails for crews |
| Shared name lookup used by the email | One place decides how a name is shown | The calendar view shows names the same way |
**Row details:**
1. The reminder now asks the job for its technician at send time. Touches: reminder email builder
2. Crew jobs list every assigned technician, first one first. Touches: reminder email builder, email template
3. The email and the calendar call one shared name lookup. Touches: shared name lookup, calendar view`;

const TASK_DB_QUERY = [
  'import json, sys, db',
  'con = db.task_db(sys.argv[1])',
  'with con:',
  '    found = db.rows(con, sys.argv[2], json.loads(sys.argv[3]))',
  'print(json.dumps(found))',
].join('\n');

function makeFixture() {
  // The window names every folder with forward slashes and by its long name, on Windows too.
  const root = slashes(fs.realpathSync.native(fs.mkdtempSync(path.join(process.env.SLOTH_TEST_TMP || os.tmpdir(), 'sloth-test-'))));
  const issue = 'sloth-e2e';
  const g = `${root}/${issue}`, repo = `${root}/work`, hc = `${root}/hc`;
  for (const d of [g, repo, hc, path.join(g, 'points'), path.join(g, 'reports'), path.join(g, 'plans'), path.join(repo, 'app')]) fs.mkdirSync(d, { recursive: true });
  const git = (...a) => execFileSync('git', ['-C', repo, '-c', 'user.name=test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...a]);
  git('init', '-q');
  fs.writeFileSync(path.join(repo, 'app/reminders.js'), 'function buildReminder(job) {\n  const tech = job.createdWith.technician;\n  return template(\'reminder\', {\n    technician: tech.name,\n    date: job.scheduledFor,\n  });\n}\n');
  git('add', '.');
  git('commit', '-q', '-m', 'start');
  fs.writeFileSync(path.join(repo, 'app/reminders.js'), 'function buildReminder(job) {\n  const techs = currentTechnicians(job);\n  const names = techs.map(t => t.name).join(\', \');\n  return template(\'reminder\', {\n    technician: names || \'your technician\',\n    date: job.scheduledFor,\n  });\n}\n');
  fs.writeFileSync(path.join(repo, 'app/names.js'), 'export function currentTechnicians(job) {\n  return job.assignments.filter(a => a.active).map(a => a.technician);\n}\n');

  const cwd = Object.fromEntries(['coordinator', 'builder', 'tester'].map((r) => [r, repo]));
  fs.writeFileSync(path.join(g, 'group.json'), JSON.stringify({ created: at(-120), front: 'ai_sloth', task_title: TASK, cwd,
    agents: { chat1: { helper: true, label: 'Build', step: 'implement', model: 'opus' } }, models: { chat1: { model: 'opus', effort: 'high' } } }));
  const projects = path.join(root, 'projects');
  const note = (m, kind, text, extra = {}) => ({ at: at(m), from: 'chat1', kind, text, report: null, by: 'test', ...extra });
  const jl = (name, rows) => fs.writeFileSync(path.join(g, name), rows.map((r) => `${JSON.stringify(r)}\n`).join(''));
  jl('inbox.jsonl', [
    note(-110, 'info', `**${TASK}: I understood the problem, no plan yet**\n**What happened:**\n- Reminder emails show the first technician assigned.\n- Main issue: the email reads a stale saved name.\n**Nothing needed**`),
    note(-100, 'question', `**${TASK}: the plan is ready for your yes**\n**What happened:**\n- I wrote the plan: 3 changes. Nothing is built yet.\n**What I need from you:**\n| Question | Why I ask | Answer changes | Default |\n|---|---|---|---|\n| 1. Go with this plan? | Nothing is built without your yes | Yes: the team starts on these changes. No: tell me what to change | Wait; nothing is built |`, { plan: 1 }),
    note(-80, 'info', `**${TASK}: all three changes are built**\n**What happened:**\n- Built on this machine. Test: 6 of 6 passed.\n- See https://example.com/run/42 for the run.\n**Nothing needed**`),
    note(-10, 'question', `**${TASK}: the change is ready, one decision for you**\n**What happened:**\n- All three changes are built, tested and reviewed. Nothing is committed.\n**What I need from you:**\n| Question | Why I ask | Answer changes | Default |\n|---|---|---|---|\n| 1. Commit and open a pull request? | Committing leaves this machine | Yes: I commit and open a pull request. No: the change stays on this machine | Wait; nothing is committed |`),
  ]);
  jl('talk-sent.jsonl', [{ at: at(-98), text: 'yes', to: 'chat1' }, { at: at(-90), text: 'what does shared name lookup mean?', to: 'chat1' }]);
  jl('plan-approvals.jsonl', [{ version: 1, at: at(-98), text: 'yes' }]);
  fs.writeFileSync(path.join(g, 'plan.md'), `version: 1\nwritten: ${at(-100)}\n---\n${PLAN}\n`);
  fs.writeFileSync(path.join(g, 'points/1.md'), 'Approved for local edits\n');
  fs.writeFileSync(path.join(g, 'reports/point-1-build.md'), 'built\n');
  fs.writeFileSync(path.join(g, 'reports/point-1-test.md'), 'tested\n');

  fs.writeFileSync(path.join(hc, 'states.json'), JSON.stringify({ chat1: 'working', builder: 'blocked', tester: 'idle' }));
  fs.writeFileSync(path.join(hc, `${issue}-chat1.screen`),
    '❯ [from the user] yes\n\n\x1b[1m● I\'ll commit the three changes.\x1b[0m\n\n● Bash(git diff --stat)\n  ⎿  \x1b[32m3 files changed\x1b[0m, 61 insertions(+), \x1b[31m8 deletions(-)\x1b[0m\n\n\x1b[38;5;215m✻ Writing the pull request summary…\x1b[0m (esc to interrupt)\n  ◯ general-purpose  review the change for mistakes\n');
  fs.writeFileSync(path.join(hc, `${issue}-builder.screen`),
    '● Edit app/names.js\n  +9 −2\n● Bash(npm install date-fns)\n  Do you want to proceed?\n  ❯ 1. Yes\n    2. Yes, and don\'t ask again for npm install\n    3. No\n');
  fs.writeFileSync(path.join(hc, `${issue}-tester.screen`), '● Bash npm test reminders\n  6 passed, 0 failed\n✓ Re-test done.\n');
  fs.mkdirSync(path.join(root, 'gnupg'), { mode: 0o700 });
  const gnupg = gpgHome(path.join(root, 'gnupg'));
  execFileSync('gpg', ['--homedir', gnupg, '--batch', '--passphrase', '', '--quick-gen-key', 'ai_sloth-secrets', 'default', 'default', 'never'],
    { stdio: ['ignore', 'ignore', 'pipe'], timeout: 60_000 });
  const calls = () => (fs.existsSync(path.join(hc, 'calls.jsonl')) ? fs.readFileSync(path.join(hc, 'calls.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  const rows = (name) => (fs.existsSync(path.join(g, name)) ? fs.readFileSync(path.join(g, name), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  const taskDb = (sql, params = []) => JSON.parse(python(['-c', TASK_DB_QUERY, g, sql, JSON.stringify(params)], { cwd: SCRIPTS }));
  const hostAddress = (name) => (WINDOWS ? `\\\\.\\pipe\\${path.basename(root)}-${name}` : path.join(root, `${name}.sock`));
  function fakeCommand(name, log = `${root}/${name}.log`, said = 'args', more = '') {
    const file = `${root}/${name}`;
    fs.writeFileSync(file, `import os, sys\nargs, env = " ".join(sys.argv[1:]), lambda name: os.environ.get(name, "")\nwith open(${JSON.stringify(log)}, "a", encoding="utf-8", newline="\\n") as log:\n    log.write(${said} + "\\n")\n${more}`);
    return file;
  }
  return { root, issue, g, repo, projects, gnupg, hcDir: hc, fakeHc: path.join(__dirname, 'fake_hc.py'), calls, rows, at, taskDb,
    pythonProgram: PYTHON, python, standIn, fakeCommand, hostAddress };
}

function fakePtyHost(fx, where = fx.hostAddress('pty')) {
  const net = require('node:net'), { spawn } = require('node:child_process');
  net.createServer((sock) => {
    let buf = '', child = null;
    const send = (o) => { if (!sock.destroyed) sock.write(`${JSON.stringify(o)}\n`); };
    sock.setEncoding('utf8');
    sock.on('error', () => {});
    sock.on('close', () => child?.kill());
    sock.on('data', (chunk) => {
      buf += chunk;
      for (let i; (i = buf.indexOf('\n')) >= 0;) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        let msg;
        try { msg = JSON.parse(line); } catch { continue; }
        if (child) { if (typeof msg.i === 'string') child.stdin.write(msg.i.replace(/\r/g, '\n')); continue; }
        if (msg.cmd === 'watch' && fx.watchers) { fx.watchers.add(sock); sock.on('close', () => fx.watchers?.delete(sock)); continue; }
        if (msg.cmd !== 'attach' || !fs.existsSync(path.join(fx.hcDir, 'attach.txt'))) { send({ ok: false }); sock.end(); return; }
        const [program, ...args] = scriptCommand(PYTHON, fx.fakeHc, 'attach', String(msg.name));
        child = spawn(program, args, { env: { ...process.env, FAKE_HC_DIR: fx.hcDir } });
        child.stdin.on('error', () => {});
        send({ ok: true });
        child.stdout.setEncoding('utf8').on('data', (o) => send({ o: o.replace(/\r?\n/g, '\r\n') }));
        child.on('exit', (code) => { send({ x: code ?? 1 }); sock.end(); });
      }
    });
  }).listen(where);
  return where;
}

module.exports = { makeFixture, fakePtyHost };
