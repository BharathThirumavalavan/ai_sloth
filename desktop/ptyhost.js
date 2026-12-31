const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');
const { WINDOWS, terminalEnvironment, terminalHostAddress, programToStart } = require('./systems');

const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
const SCROLLBACK = 5000;
// A redraw clears the working line for a few milliseconds before it writes it again.
const IDLE_FOR = 500;
// Claude Code drops what is typed before it turns pasting on; one that never does is typed to after this long.
const INPUT_LIMIT = 15000;
const WORKING = /(esc|ctrl\+c) to interrupt/i;
const ASKING = /\besc to (cancel|exit)\b/i;
const STOP_LIMIT = 5000;
const KEYS = { enter: '\r', esc: '\x1b', tab: '\t', space: ' ', backspace: '\x7f', up: 'A', down: 'B', right: 'C', left: 'D' };

// node-pty on Windows ends the program without a signal, and refuses one that is named.
const end = (t, signal) => { try { t.proc.kill(WINDOWS ? undefined : signal); } catch {} };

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

  said({ folder, item }) {
    for (const c of this.watchers) c.send({ said: { folder, item } });
    return {};
  }

  status(t) {
    return t.state === 'live' ? (WORKING.test(this.lines(t, 20).join('\n')) ? 'working' : 'idle') : 'done';
  }

  flipped(t) {
    const now = this.status(t);
    if (now !== 'idle') { clearTimeout(t.settling); t.settling = null; }
    if (now === t.status || now === 'done') return;
    if (now === 'working') this.settle(t, now);
    else t.settling ??= setTimeout(() => { t.settling = null; if (this.status(t) === 'idle') this.settle(t, 'idle'); }, IDLE_FOR);
  }

  settle(t, status) {
    t.status = status;
    if (status === 'idle') t.stopped?.();
    this.changed(t.name, status);
  }

  // A session's first screen can already be a question, and no change of status tells the window of it.
  firstDrawn(t) {
    if (t.drawn || !this.lines(t, 1).length) return;
    t.drawn = true;
    t.sawScreen();
    if (t.status === 'idle') this.changed(t.name);
  }

  async inputOpen(t) {
    if (this.info(t).agent !== 'claude-code') return;
    const late = setTimeout(t.takesInput, INPUT_LIMIT);
    await t.input;
    clearTimeout(late);
  }

  watch(conn) {
    this.watchers.add(conn);
    conn.onClose = () => this.watchers.delete(conn);
    conn.send({ ok: true });
  }

  info(t) {
    const program = path.basename(t.argv[0] || '').replace(/\.(exe|cmd)$/i, '');
    return { name: t.name, address: t.name, state: t.state, status: t.state === 'live' ? t.status : 'done',
      agent: program === 'claude' ? 'claude-code' : program,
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
    const childEnv = terminalEnvironment(env || process.env);
    const p = this.pty.spawn(...programToStart(argv, { env: childEnv }), { name: 'xterm-256color', cols, rows, cwd: cwd || os.homedir(), env: childEnv });
    const t = { name, argv, cwd, labels: labels || {}, term, serialize, proc: p, pid: p.pid, state: 'live', status: 'idle', exitCode: null,
      created: new Date().toISOString(), clients: new Set() };
    t.firstScreen = new Promise((r) => { t.sawScreen = r; });
    t.input = new Promise((r) => { t.takesInput = r; });
    this.terms.set(name, t);
    p.onData((d) => { term.write(d, () => { this.flipped(t); this.firstDrawn(t); if (term.modes.bracketedPasteMode) t.takesInput(); }); for (const c of t.clients) c.send({ o: d }); });
    p.onExit(({ exitCode }) => {
      Object.assign(t, { state: 'exited', exitCode });
      for (const c of t.clients) { c.send({ x: exitCode }); c.end(); }
      t.clients.clear();
      for (const w of t.waiters || []) w();
      t.sawScreen();
      t.takesInput();
      this.changed(name);
      // On Windows node-pty keeps a thread for each ended terminal until it is told to end it.
      if (WINDOWS) end(t);
    });
    this.changed(name);
    return { name, pid: p.pid };
  }

  async read({ name, lines, drawn }) {
    const t = this.find(name);
    if (drawn > 0) await Promise.race([t.firstScreen, new Promise((r) => setTimeout(r, drawn * 1000))]);
    return { text: `${this.lines(t, lines | 0).join('\n')}\n` };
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
    await this.inputOpen(t);
    this.live(name);
    t.proc.write(t.term.modes.bracketedPasteMode ? `\x1b[200~${text}\x1b[201~` : String(text));
    await new Promise((r) => setTimeout(r, 60));
    if (t.state === 'live') t.proc.write('\r');
    return {};
  }

  // Esc on an idle Claude Code opens its rewind screen, and on a question it answers no.
  canStop(t) {
    return !t.stopped && this.status(t) === 'working' && !ASKING.test(this.lines(t, 20).join('\n'));
  }

  async stops(t) {
    let late;
    const inTime = await Promise.race([new Promise((r) => { t.stopped = () => r(true); }), new Promise((r) => { late = setTimeout(r, STOP_LIMIT, false); })]);
    clearTimeout(late);
    t.stopped = null;
    if (!inTime) throw new Error(`${t.name} is still working`);
  }

  async keys({ name, keys, stop }) {
    const t = this.live(name);
    if (stop && !this.canStop(t)) throw new Error(`${name} is not working`);
    const stopped = stop && this.stops(t);
    for (const k of keys || []) {
      t.proc.write(keyBytes(k, t.term.modes.applicationCursorKeysMode));
      await new Promise((r) => setTimeout(r, 30));
    }
    await stopped;
    return {};
  }

  async kill({ name }) {
    const t = this.live(name);
    const gone = new Promise((r) => { (t.waiters ||= []).push(r); });
    end(t, 'SIGHUP');
    const late = setTimeout(() => end(t, 'SIGKILL'), 3000);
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
    for (const t of this.terms.values()) if (t.state === 'live') end(t, 'SIGHUP');
    setTimeout(() => process.exit(0), 300);
    return {};
  }

  async handle(conn, req) {
    switch (req.cmd) {
      case 'ping': return { pid: process.pid };
      case 'run': return this.run(req);
      case 'get': return this.info(this.find(req.name));
      case 'ls': return this.ls(req);
      case 'read': return this.read(req);
      case 'send': return this.send(req);
      case 'keys': return this.keys(req);
      case 'kill': return this.kill(req);
      case 'rm': return this.rm(req);
      case 'attach': this.attach(conn, req); return null;
      case 'watch': this.watch(conn); return null;
      case 'said': return this.said(req);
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

function serve(where = terminalHostAddress()) {
  const host = new Host();
  if (!WINDOWS) fs.mkdirSync(path.dirname(where), { recursive: true, mode: 0o700 });
  const server = net.createServer((s) => connection(s, host));
  const listen = (retry) => server.listen(where, () => {
    if (!WINDOWS) fs.chmodSync(where, 0o600);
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

module.exports = { keyBytes, serve, watchHost };
if (require.main === module) serve();
