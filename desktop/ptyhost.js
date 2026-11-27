// The pty host: every session's terminal lives here, in its own process, the way VS Code keeps its terminals in a
// "pty host" apart from its windows. A window reload or a closed window never ends a session; quitting the app does
// (main.js sends shutdown), and the next start brings each session back with claude --resume (ai_sloth resume).
// Each terminal is a node-pty process (Linux pty, Windows ConPTY) plus a headless xterm.js that keeps its screen and
// history, so `read` gives plain text and `attach` replays the screen before live output.
//
// One local socket (ptySocket below), one JSON request per line. The engine reaches it through skill/scripts/hc
// (ptyctl.py), whose commands are the ones herdr had: run, get, ls, send, keys, read, attach, kill, rm.
//   {"cmd":"run","name","argv":[...],"cwd","env":{...},"labels":{...},"cols","rows"}  {"cmd":"get","name"}
//   {"cmd":"ls","label":"k=v","all":true}  {"cmd":"send","name","text"}  {"cmd":"keys","name","keys":[...]}
//   {"cmd":"read","name","lines"}  {"cmd":"kill","name"}  {"cmd":"rm","name"}  {"cmd":"ping"}  {"cmd":"shutdown"}
//   {"cmd":"attach","name","history","cols","rows"}: answered {"ok":true}, then {"o": output} lines from the host and
//   {"i": input} or {"r": [cols, rows]} lines from the client, until {"x": exit code} or either side closes.
// Run: ELECTRON_RUN_AS_NODE=1 electron ptyhost.js, or main.js --pty-host (the AppImage, which has one program).
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
const SCROLLBACK = 5000;
// A session is working while Claude Code shows its interrupt hint; anything else running is idle. Waiting at a
// question is read from the screen by the engine (group_read.at_prompt).
const WORKING = /(esc|ctrl\+c) to interrupt/i;
const KEYS = { enter: '\r', esc: '\x1b', tab: '\t', space: ' ', backspace: '\x7f', up: 'A', down: 'B', right: 'C', left: 'D' };

// The socket every caller finds the host at: one per app name (ai_sloth, ai_sloth_alpha ...) and user. ptyctl.py has
// the same rule. AI_SLOTH_PTY_SOCK names another one (tests).
function ptySocket(env = process.env) {
  if (env.AI_SLOTH_PTY_SOCK) return env.AI_SLOTH_PTY_SOCK;
  const app = /^[a-z][a-z0-9_]{0,31}$/.test(env.AI_SLOTH_APP_NAME || '') ? env.AI_SLOTH_APP_NAME : 'ai_sloth';
  if (process.platform === 'win32') return `\\\\.\\pipe\\${app}-pty-${os.userInfo().username}`;
  const dir = env.XDG_RUNTIME_DIR || path.join(os.tmpdir(), `ai_sloth-${process.getuid()}`);
  return path.join(dir, `${app}-pty.sock`);
}

// One key as the program in the terminal wants it: arrows follow its cursor-key mode, ctrl+<letter> is that control
// character, anything else is typed as it is (a digit that picks an option, for one).
function keyBytes(key, appCursor) {
  const k = String(key).toLowerCase();
  if (/^(up|down|left|right)$/.test(k)) return (appCursor ? '\x1bO' : '\x1b[') + KEYS[k];
  if (Object.hasOwn(KEYS, k)) return KEYS[k];
  const ctrl = /^ctrl\+([a-z\\\]])$/.exec(k);
  if (ctrl) return String.fromCharCode(ctrl[1].toUpperCase().charCodeAt(0) - 64);
  return String(key);
}

class Host {
  constructor() {
    this.pty = require('@lydell/node-pty');
    ({ Terminal: this.Terminal } = require('@xterm/headless'));
    ({ SerializeAddon: this.Serialize } = require('@xterm/addon-serialize'));
    this.terms = new Map();  // name → terminal
  }

  info(t) {
    const live = t.state === 'live';
    const screen = live ? this.lines(t, 20).join('\n') : '';
    return { name: t.name, address: t.name, state: t.state, status: live ? (WORKING.test(screen) ? 'working' : 'idle') : 'done',
      agent: path.basename(t.argv[0] || '') === 'claude' ? 'claude-code' : path.basename(t.argv[0] || ''),
      argv: t.argv, cwd: t.cwd, labels: t.labels, pid: t.pid, exit_code: t.exitCode, created: t.created };
  }

  lines(t, last) {
    const b = t.term.buffer.active, out = [];
    for (let i = 0; i < b.length; i++) out.push(b.getLine(i)?.translateToString(true) ?? '');
    while (out.length && !out[out.length - 1]) out.pop();
    return last ? out.slice(-last) : out;
  }

  run({ name, argv, cwd, env, labels, cols = 120, rows = 40 }) {
    if (!NAME.test(String(name))) throw new Error(`not a terminal name: ${name}`);
    if (!Array.isArray(argv) || !argv.length) throw new Error('nothing to run');
    if (this.terms.get(name)?.state === 'live') throw new Error(`${name} is already running`);
    const term = new this.Terminal({ cols, rows, scrollback: SCROLLBACK, allowProposedApi: true });
    const serialize = new this.Serialize();
    term.loadAddon(serialize);
    const childEnv = { ...(env || process.env), TERM: 'xterm-256color', COLORTERM: 'truecolor' };
    delete childEnv.ELECTRON_RUN_AS_NODE;  // the host's own way of running; never a session's
    const p = this.pty.spawn(argv[0], argv.slice(1), { name: 'xterm-256color', cols, rows, cwd: cwd || os.homedir(), env: childEnv });
    const t = { name, argv, cwd, labels: labels || {}, term, serialize, proc: p, pid: p.pid, state: 'live', exitCode: null,
      created: new Date().toISOString(), clients: new Set() };
    this.terms.set(name, t);
    p.onData((d) => { term.write(d); for (const c of t.clients) c.send({ o: d }); });
    p.onExit(({ exitCode }) => {
      Object.assign(t, { state: 'exited', exitCode });
      for (const c of t.clients) { c.send({ x: exitCode }); c.end(); }
      t.clients.clear();
      for (const w of t.waiters || []) w();
    });
    return { name, pid: p.pid };
  }

  find(name) {
    const t = this.terms.get(String(name));
    if (!t) throw new Error(`no terminal ${name}`);
    return t;
  }

  live(name) {
    const t = this.find(name);
    if (t.state !== 'live') throw new Error(`${name} is not running`);
    return t;
  }

  // Text and Enter, the way a person pastes a line: bracketed when the program asked for that, so a multi-line
  // message stays one message; Enter a moment later, once the program has taken the paste in.
  async send({ name, text }) {
    const t = this.live(name);
    t.proc.write(t.term.modes.bracketedPasteMode ? `\x1b[200~${text}\x1b[201~` : String(text));
    await new Promise((r) => setTimeout(r, 60));
    if (t.state === 'live') t.proc.write('\r');
    return {};
  }

  async keys({ name, keys }) {
    const t = this.live(name);
    for (const k of keys || []) {
      t.proc.write(keyBytes(k, t.term.modes.applicationCursorKeysMode));
      await new Promise((r) => setTimeout(r, 30));
    }
    return {};
  }

  // End its program: a hang-up and a stop signal, then a kill if it has not gone in 3 seconds.
  async kill({ name }) {
    const t = this.live(name);
    const gone = new Promise((r) => { (t.waiters ||= []).push(r); });
    try { t.proc.kill(process.platform === 'win32' ? undefined : 'SIGHUP'); } catch { /* already going */ }
    const late = setTimeout(() => { try { t.proc.kill('SIGKILL'); } catch { /* gone */ } }, 3000);
    await Promise.race([gone, new Promise((r) => setTimeout(r, 5000))]);
    clearTimeout(late);
    return {};
  }

  async rm({ name }) {
    if (this.find(name).state === 'live') await this.kill({ name });
    this.terms.get(name)?.term.dispose();
    this.terms.delete(name);
    return {};
  }

  ls({ label, all }) {
    const [k, v] = label ? String(label).split('=') : [];
    return { terminals: [...this.terms.values()].filter((t) => (all || t.state === 'live') && (!label || t.labels[k] === v)).map((t) => this.info(t)) };
  }

  attach(conn, { name, history = 1000, cols, rows }) {
    const t = this.live(name);
    if (Number.isInteger(cols) && Number.isInteger(rows)) this.resize(t, cols, rows);
    conn.send({ ok: true });
    conn.send({ o: t.serialize.serialize({ scrollback: Math.max(0, Math.min(SCROLLBACK, history)) }) });
    t.clients.add(conn);
    conn.onFrame = (f) => {
      if (typeof f.i === 'string' && t.state === 'live') t.proc.write(f.i);
      else if (Array.isArray(f.r)) this.resize(t, f.r[0], f.r[1]);
    };
    conn.onClose = () => t.clients.delete(conn);
  }

  resize(t, cols, rows) {
    cols = Math.max(2, Math.min(1000, cols | 0)); rows = Math.max(2, Math.min(500, rows | 0));
    if (t.state === 'live') { try { t.proc.resize(cols, rows); } catch { /* exiting */ } }
    t.term.resize(cols, rows);
  }

  shutdown() {
    for (const t of this.terms.values()) if (t.state === 'live') { try { t.proc.kill('SIGHUP'); } catch { /* gone */ } }
    setTimeout(() => process.exit(0), 300);
    return {};
  }

  async handle(conn, req) {
    switch (req.cmd) {
      case 'ping': return { pid: process.pid };
      case 'run': return this.run(req);
      case 'get': return this.info(this.find(req.name));
      case 'ls': return this.ls(req);
      case 'read': return { text: `${this.lines(this.find(req.name), req.lines | 0).join('\n')}\n` };
      case 'send': return this.send(req);
      case 'keys': return this.keys(req);
      case 'kill': return this.kill(req);
      case 'rm': return this.rm(req);
      case 'attach': this.attach(conn, req); return null;  // answered inside, and the connection stays open
      case 'shutdown': return this.shutdown();
      default: throw new Error(`unknown command: ${req.cmd}`);
    }
  }
}

// A connection speaks JSON lines; the first is its request.
function connection(sock, host) {
  let buf = '', first = true;
  const conn = {
    send: (o) => { if (!sock.destroyed) sock.write(`${JSON.stringify(o)}\n`); },
    end: () => sock.end(),
    onFrame: null, onClose: null,
  };
  sock.setEncoding('utf8');
  sock.on('error', () => {});
  sock.on('close', () => conn.onClose?.());
  sock.on('data', async (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      let msg;
      try { msg = JSON.parse(line); } catch { continue; }
      if (!first) { conn.onFrame?.(msg); continue; }
      first = false;
      try {
        const out = await host.handle(conn, msg);
        if (out) { conn.send({ ok: true, ...out }); sock.end(); }
      } catch (e) { conn.send({ ok: false, error: e.message }); sock.end(); }
    }
  });
}

// Serve on the socket, unless another host already answers there: then this one leaves it to that one.
function serve(where = ptySocket()) {
  const host = new Host();
  if (process.platform !== 'win32') fs.mkdirSync(path.dirname(where), { recursive: true, mode: 0o700 });
  const server = net.createServer((s) => connection(s, host));
  const listen = (retry) => server.listen(where, () => {
    if (process.platform !== 'win32') fs.chmodSync(where, 0o600);  // this user's sessions only
    process.stdout.write(`pty host ${process.pid} on ${where}\n`);
  });
  server.on('error', (e) => {
    if (e.code !== 'EADDRINUSE') throw e;
    const probe = net.connect(where);
    probe.on('connect', () => { probe.end(); process.stdout.write(`pty host already running on ${where}\n`); process.exit(0); });
    probe.on('error', () => { try { fs.unlinkSync(where); } catch { /* gone */ } listen(); });  // left by a host that died
  });
  listen();
  for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(sig, () => host.shutdown());
  return server;
}

module.exports = { ptySocket, keyBytes, serve };
if (require.main === module) serve();
