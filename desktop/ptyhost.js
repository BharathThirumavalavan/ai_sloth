const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');

const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
const SCROLLBACK = 5000;
const WORKING = /(esc|ctrl\+c) to interrupt/i;
const KEYS = { enter: '\r', esc: '\x1b', tab: '\t', space: ' ', backspace: '\x7f', up: 'A', down: 'B', right: 'C', left: 'D' };

function ptySocket(env = process.env) {
  if (env.AI_SLOTH_PTY_SOCK) return env.AI_SLOTH_PTY_SOCK;
  const app = /^[a-z][a-z0-9_]{0,31}$/.test(env.AI_SLOTH_APP_NAME || '') ? env.AI_SLOTH_APP_NAME : 'ai_sloth';
  if (process.platform === 'win32') return `\\\\.\\pipe\\${app}-pty-${os.userInfo().username}`;
  const dir = env.XDG_RUNTIME_DIR || path.join(os.tmpdir(), `ai_sloth-${process.getuid()}`);
  return path.join(dir, `${app}-pty.sock`);
}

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
    this.terms = new Map();
    this.watchers = new Set();
  }

  changed(name, status) {
    for (const c of this.watchers) c.send({ changed: name, ...(status && { status }) });
  }

  status(t) {
    return t.state === 'live' ? (WORKING.test(this.lines(t, 20).join('\n')) ? 'working' : 'idle') : 'done';
  }

  flipped(t) {
    const now = this.status(t);
    if (now === t.status || now === 'done') return;
    t.status = now;
    this.changed(t.name, now);
  }

  watch(conn) {
    this.watchers.add(conn);
    conn.onClose = () => this.watchers.delete(conn);
    conn.send({ ok: true });
  }

  info(t) {
    return { name: t.name, address: t.name, state: t.state, status: this.status(t),
      agent: path.basename(t.argv[0] || '') === 'claude' ? 'claude-code' : path.basename(t.argv[0] || ''),
      argv: t.argv, cwd: t.cwd, labels: t.labels, pid: t.pid, exit_code: t.exitCode, created: t.created };
  }

  lines(t, last) {
    const b = t.term.buffer.active, out = [], text = (i) => b.getLine(i)?.translateToString(true) ?? '';
    let end = b.length;
    while (end > 0 && !text(end - 1)) end--;
    for (let i = Number.isInteger(last) && last > 0 ? Math.max(0, end - last) : 0; i < end; i++) out.push(text(i));
    return out;
  }

  run({ name, argv, cwd, env, labels, cols = 120, rows = 40 }) {
    if (!NAME.test(String(name))) throw new Error(`not a terminal name: ${name}`);
    if (!Array.isArray(argv) || !argv.length) throw new Error('nothing to run');
    if (this.terms.get(name)?.state === 'live') throw new Error(`${name} is already running`);
    const term = new this.Terminal({ cols, rows, scrollback: SCROLLBACK, allowProposedApi: true });
    const serialize = new this.Serialize();
    term.loadAddon(serialize);
    const childEnv = { ...(env || process.env), TERM: 'xterm-256color', COLORTERM: 'truecolor' };
    delete childEnv.ELECTRON_RUN_AS_NODE;
    const p = this.pty.spawn(argv[0], argv.slice(1), { name: 'xterm-256color', cols, rows, cwd: cwd || os.homedir(), env: childEnv });
    const t = { name, argv, cwd, labels: labels || {}, term, serialize, proc: p, pid: p.pid, state: 'live', status: 'idle', exitCode: null,
      created: new Date().toISOString(), clients: new Set() };
    this.terms.set(name, t);
    p.onData((d) => { term.write(d, () => this.flipped(t)); for (const c of t.clients) c.send({ o: d }); });
    p.onExit(({ exitCode }) => {
      Object.assign(t, { state: 'exited', exitCode });
      for (const c of t.clients) { c.send({ x: exitCode }); c.end(); }
      t.clients.clear();
      for (const w of t.waiters || []) w();
      this.changed(name);
    });
    this.changed(name);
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

  async kill({ name }) {
    const t = this.live(name);
    const gone = new Promise((r) => { (t.waiters ||= []).push(r); });
    try { t.proc.kill(process.platform === 'win32' ? undefined : 'SIGHUP'); } catch {}
    const late = setTimeout(() => { try { t.proc.kill('SIGKILL'); } catch {} }, 3000);
    await Promise.race([gone, new Promise((r) => setTimeout(r, 5000))]);
    clearTimeout(late);
    return {};
  }

  async rm({ name }) {
    if (this.find(name).state === 'live') await this.kill({ name });
    this.terms.get(name)?.term.dispose();
    this.terms.delete(name);
    this.changed(name);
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
    if (t.state === 'live') { try { t.proc.resize(cols, rows); } catch {} }
    t.term.resize(cols, rows);
  }

  shutdown() {
    for (const t of this.terms.values()) if (t.state === 'live') { try { t.proc.kill('SIGHUP'); } catch {} }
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
      case 'attach': this.attach(conn, req); return null;
      case 'watch': this.watch(conn); return null;
      case 'shutdown': return this.shutdown();
      default: throw new Error(`unknown command: ${req.cmd}`);
    }
  }
}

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

function watchHost(where, onMessage, onError) {
  const socket = net.createConnection(where);
  readline.createInterface({ input: socket })
    .on('line', (line) => { try { onMessage(JSON.parse(line)); } catch (e) { onError(e); } })
    .on('error', onError);
  socket.on('connect', () => socket.write(`${JSON.stringify({ cmd: 'watch' })}\n`));
  return socket;
}

function serve(where = ptySocket()) {
  const host = new Host();
  if (process.platform !== 'win32') fs.mkdirSync(path.dirname(where), { recursive: true, mode: 0o700 });
  const server = net.createServer((s) => connection(s, host));
  const listen = (retry) => server.listen(where, () => {
    if (process.platform !== 'win32') fs.chmodSync(where, 0o600);
    process.stdout.write(`pty host ${process.pid} on ${where}\n`);
  });
  server.on('error', (e) => {
    if (e.code !== 'EADDRINUSE') throw e;
    const probe = net.connect(where);
    probe.on('connect', () => { probe.end(); process.stdout.write(`pty host already running on ${where}\n`); process.exit(0); });
    probe.on('error', () => { try { fs.unlinkSync(where); } catch {} listen(); });
  });
  listen();
  for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(sig, () => host.shutdown());
  return server;
}

module.exports = { ptySocket, keyBytes, serve, watchHost };
if (require.main === module) serve();
