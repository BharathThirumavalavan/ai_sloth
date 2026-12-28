const { execFileSync, spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');

const SCRIPTS = path.join(__dirname, '../../../skill/scripts');
const now = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z');
const code = (lines) => `${Array.from({ length: lines }, (_, i) => `export const value${i} = compute(${i}, 'item ${i}');`).join('\n')}\n`;
const numbered = (name, i) => `${name}${String(i).padStart(4, '0')}.js`;

function repository(folder, files) {
  const put = (name, text) => { const to = path.join(folder, name); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, text); };
  const git = (...args) => execFileSync('git', ['-C', folder, '-c', 'user.name=test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args], { stdio: 'ignore' });
  for (const [name, text] of files) put(name, text);
  git('init', '-q');
  git('add', '.');
  git('commit', '-qm', 'start');
  return put;
}

function repositories(root) {
  const many = Array.from({ length: 5000 }, (_, i) => [`huge/${numbered('file', i)}`, `export const n = ${i};\n`]);
  const sources = Array.from({ length: 300 }, (_, i) => [`src/${numbered('part', i)}`, code(60)]);
  const alpha = repository(path.join(root, 'alpha'), [...many, ...sources, ['big-change.js', code(20000)], ['small.js', code(80)], ['large/one-mb.js', code(20000)], ['.gitignore', '*.log\n']]);
  alpha('large/forty-mb.log', code(800000));
  for (const [name, text] of sources) alpha(name, `${text}changed();\n`);
  alpha('big-change.js', code(20000).split('\n').map((line, i) => (i % 50 ? line : `${line} // changed`)).join('\n'));
  const beta = repository(path.join(root, 'beta'), [0, 1, 2].map((i) => [`page${i}.js`, code(120)]));
  for (const i of [0, 1, 2]) beta(`page${i}.js`, `${code(120)}changed();\n`);
}

const messageOf = (from, text) => `${JSON.stringify({ at: now(), from, kind: 'info', report: null, by: 'test', text })}\n`;
const say = (fx, from, text) => fs.appendFileSync(path.join(fx.g, 'inbox.jsonl'), messageOf(from, text));

function sample(fx) {
  const root = path.join(fx.root, 'repositories'), file = path.join(fx.g, 'group.json');
  repositories(root);
  const record = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const role of Object.keys(record.cwd)) record.cwd[role] = root;
  record.agents.chat2 = { ...record.agents.chat1, label: 'Review' };
  record.models.chat2 = record.models.chat1;
  fs.writeFileSync(file, JSON.stringify(record));
  fs.writeFileSync(path.join(fx.hcDir, 'states.json'), JSON.stringify({ chat1: 'idle', chat2: 'idle' }));
  const step = (_, i) => messageOf('chat2', `**Step ${i}** is done\n\n- The change is in \`src/a${i}.js\`\n- Test: 6 of 6 passed\n\n| Part | Result |\n|---|---|\n| Build | passes |`);
  fs.appendFileSync(path.join(fx.g, 'inbox.jsonl'), Array.from({ length: 600 }, step).join(''));
  say(fx, 'chat1', 'The build is ready.');
  say(fx, 'chat2', 'Files to look at\n- alpha/small.js:1\n- alpha/src/part0005.js:40\n- alpha/large/one-mb.js:9000');
  process.env.AI_SLOTH_PTY_SOCK = fx.hostAddress('line');
  require('../../ptyhost').serve(process.env.AI_SLOTH_PTY_SOCK);
}

const toolEnvironment = (fx, more = {}) => ({ ...process.env, SHARED_SPACE_ROOT: fx.root, PYTHONUTF8: '1', ...more });

function messageTool(fx, chat) {
  const child = spawn(process.env.AI_SLOTH_PY, [path.join(SCRIPTS, 'notepad_mcp.py'), path.join(SCRIPTS, 'group.sh'), fx.issue, chat],
    { env: toolEnvironment(fx), windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'] });
  const waiting = new Map();
  readline.createInterface({ input: child.stdout }).on('line', (line) => { const answer = JSON.parse(line); waiting.get(answer.id)?.(answer); });
  const ask = (method, params) => new Promise((done) => {
    const id = waiting.size + 1;
    waiting.set(id, done);
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });
  return { ready: () => ask('initialize', { protocolVersion: '2025-06-18' }), send: (text) => ask('tools/call', { name: 'send_message', arguments: { text } }), end: () => child.kill() };
}

function sendWithoutDirectLine(fx, chat, text) {
  const child = spawn(process.env.AI_SLOTH_PY, [path.join(SCRIPTS, 'run_group.py')],
    { env: toolEnvironment(fx, { AI_SLOTH_PTY_SOCK: fx.hostAddress('nobody') }), windowsHide: true, stdio: ['pipe', 'ignore', 'inherit'] });
  child.stdin.end(JSON.stringify(['note', fx.issue, chat, 'info', text]));
}

module.exports = { sample, say, messageTool, sendWithoutDirectLine };
