const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const { LINUX, scriptCommand, gpgHome } = require('./systems');

const KEY = 'ai_sloth-secrets';
const SECRET_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
let PYTHON = process.env.AI_SLOTH_PY;

const gpgEnv = () => (process.env.GNUPGHOME ? { ...process.env, GNUPGHOME: gpgHome(process.env.GNUPGHOME) } : process.env);

function gpg(args, input) {
  return new Promise((resolve) => {
    const p = spawn('gpg', args, { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true, env: gpgEnv() });
    const stop = setTimeout(() => p.kill(), 20000);
    let err = '';
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', (e) => { clearTimeout(stop); resolve({ ok: false, err: e.message }); });
    p.on('exit', (code) => { clearTimeout(stop); resolve({ ok: code === 0, err: err.trim().split('\n').pop() || '' }); });
    p.stdin.on('error', () => {});
    p.stdin.end(input || '');
  });
}

const secretDir = (ctx, shared) => (shared ? path.join(path.dirname(ctx.folder), 'shared-secrets') : path.join(ctx.folder, 'credentials'));

function keyring(args, input) {
  return new Promise((resolve) => {
    const [python, ...helper] = scriptCommand(PYTHON, path.join(__dirname, 'keyring_helper.py'), ...args);
    const p = spawn(python, helper, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }), out = [], err = [];
    const stop = setTimeout(() => p.kill(), 20000);
    p.stdout.on('data', (d) => out.push(d));
    p.stderr.on('data', (d) => err.push(d));
    p.on('error', () => { clearTimeout(stop); resolve({ ok: false, out: '', said: '' }); });
    p.on('close', (code) => {
      clearTimeout(stop);
      const said = Buffer.concat(err).toString().trim();
      // The helper says one line; anything longer is a Python crash, which is not for the user.
      resolve({ ok: code === 0, out: Buffer.concat(out).toString(), said: said.includes('\n') ? '' : said });
    });
    p.stdin.on('error', () => {});
    p.stdin.end(input || '');
  });
}
let keyringUp = null;
const hasKeyring = () => (keyringUp ??= keyring(['available']).then((r) => r.ok));
const account = (ctx, shared, name) => `${shared ? 'shared' : path.basename(ctx.folder)}/${name}`;
const HINT_FROM = 12;
const NOT_KEPT = 'The desktop keyring did not keep it, so nothing was saved. Is the keyring unlocked?';

async function toKeyring(ctx, shared, name, value, saved = new Date().toISOString()) {
  const acct = account(ctx, shared, name);
  const put = await keyring(['set', acct], value);
  if (!put.ok || (await keyring(['get', acct])).out !== value) return (!put.ok && put.said) || NOT_KEPT;
  if (value.length >= HINT_FROM) await keyring(['set', `${acct}#hint`], value.slice(0, 4));
  else await keyring(['delete', `${acct}#hint`]);
  await fs.promises.writeFile(path.join(secretDir(ctx, shared), `${name}.keyring`), JSON.stringify({ saved }), { mode: 0o600 });
  return null;
}

function decrypt(file) {
  return new Promise((resolve) => {
    const p = spawn('gpg', ['--quiet', '--batch', '--decrypt', file], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, env: gpgEnv() }), out = [];
    const stop = setTimeout(() => p.kill(), 20000);
    p.stdout.on('data', (d) => out.push(d));
    p.on('error', () => { clearTimeout(stop); resolve(null); });
    p.on('exit', (code) => { clearTimeout(stop); resolve(code === 0 ? Buffer.concat(out).toString() : null); });
  });
}

const moveTried = new Set();
const namesIn = (files) => [...new Set(files.filter((f) => /\.(gpg|keyring)$/.test(f)).map((f) => f.replace(/\.(gpg|keyring)$/, '')))].filter((n) => SECRET_NAME.test(n)).sort();
async function secretsOf(ctx) {
  const up = await hasKeyring();
  const list = async (shared) => {
    const dir = secretDir(ctx, shared), files = await fs.promises.readdir(dir).catch(() => []);
    const names = namesIn(files);
    return Promise.all(names.map(async (name) => {
      const old = path.join(dir, `${name}.gpg`), mark = path.join(dir, `${name}.keyring`);
      let stuck = false;
      if (up && files.includes(`${name}.gpg`) && !files.includes(`${name}.keyring`)) {
        if (!moveTried.has(old)) {
          moveTried.add(old);
          const value = await decrypt(old), saved = (await fs.promises.stat(old)).mtime.toISOString();
          if (value) await toKeyring(ctx, shared, name, value, saved);
        }
        stuck = !fs.existsSync(mark);
      }
      const inKeyring = fs.existsSync(mark);
      let saved = null;
      try { saved = inKeyring ? JSON.parse(await fs.promises.readFile(mark, 'utf8')).saved : (await fs.promises.stat(old)).mtime.toISOString(); } catch {}
      const hint = inKeyring && up ? (await keyring(['get', `${account(ctx, shared, name)}#hint`])).out.slice(0, 4) : '';
      return { name, saved, shared, hint, stuck };
    }));
  };
  return [...await list(false), ...await list(true)];
}

async function encrypt(value, tmp) {
  if (!(await gpg(['--list-keys', KEY])).ok) {
    const made = await gpg(['--batch', '--passphrase', '', '--quick-gen-key', KEY, 'default', 'default', 'never']);
    if (!made.ok) return `Could not make the encryption key: ${made.err}`;
  }
  const done = await gpg(['--batch', '--yes', '--trust-model', 'always', '-e', '-r', KEY, '-o', tmp], value);
  if (done.ok) return null;
  await fs.promises.rm(tmp, { force: true });
  return `Could not encrypt it: ${done.err}`;
}

async function save(ctx, name, value, shared) {
  const dir = secretDir(ctx, !!shared);
  name = String(name || '').trim();
  value = String(value ?? '').replace(/\r?\n$/, '');
  if (!SECRET_NAME.test(name)) return { error: 'Use letters, digits and _ only, starting with a letter.' };
  if (!value) return { error: 'Nothing to save: the value is empty.' };
  await fs.promises.mkdir(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, `${name}.gpg`), tmp = `${file}.${process.pid}.tmp`;
  const keyed = await hasKeyring();
  // Windows and macOS come without gpg: their own keyring holds the secret alone there.
  const copied = LINUX || !keyed || (await gpg(['--version'])).ok, error = copied && await encrypt(value, tmp);
  if (error) return { error };
  const refused = keyed && await toKeyring(ctx, !!shared, name, value);
  if (refused) {
    await fs.promises.rm(tmp, { force: true });
    return { error: refused };
  }
  if (copied) {
    await fs.promises.chmod(tmp, 0o600);
    await fs.promises.rename(tmp, file);
  } else await fs.promises.rm(file, { force: true });
  if (!keyed) await fs.promises.rm(path.join(dir, `${name}.keyring`), { force: true });
  return { ok: true };
}

async function remove(ctx, name, shared) {
  if (!SECRET_NAME.test(String(name))) return { error: 'No such secret.' };
  const dir = secretDir(ctx, !!shared), acct = account(ctx, !!shared, name);
  if (await hasKeyring()) { await keyring(['delete', acct]); await keyring(['delete', `${acct}#hint`]); }
  for (const f of [`${name}.gpg`, `${name}.keyring`]) await fs.promises.rm(path.join(dir, f), { force: true });
  return { ok: true };
}

async function removeTask(ctx) {
  for (const name of namesIn(await fs.promises.readdir(secretDir(ctx, false)).catch(() => []))) await remove(ctx, name, false);
}

async function cli([verb, folder, ...rest]) {
  const ctx = { folder: path.resolve(folder || '.') }, shared = rest.includes('--shared'), name = rest.find((a) => a !== '--shared');
  if (verb === 'list') {
    for (const s of await secretsOf(ctx)) console.log(`${s.name}${s.shared ? '  (for every task)' : ''}`);
    return 0;
  }
  const r = verb === 'add' ? await save(ctx, name, fs.readFileSync(0, 'utf8'), shared) : verb === 'rm' ? await remove(ctx, name, shared) : { error: 'add, list or rm' };
  if (r.error) console.error(r.error);
  return r.error ? 1 : 0;
}

module.exports = (python) => { PYTHON = python; return { list: secretsOf, save, remove, removeTask }; };
if (require.main === module) cli(process.argv.slice(2)).then((code) => process.exit(code));
