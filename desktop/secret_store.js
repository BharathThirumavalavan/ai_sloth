// A task's saved secrets: in the desktop keyring (gpg files where there is none), for the window's Secrets dialog and
// the app's command (`ai_sloth secret add`) alike. A value goes in on standard input and is never printed.
//   ELECTRON_RUN_AS_NODE=1 electron secret_store.js add|list|rm <group folder> [NAME] [--shared]
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');

const KEY = 'ai_sloth-secrets';  // the app's own gpg key, made with the first secret saved here
const SECRET_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
let PYTHON = process.env.AI_SLOTH_PY;

// gpg with the value on its standard input: a secret never sits in a file, an argument or a log unencrypted.
function gpg(args, input) {
  return new Promise((resolve) => {
    const p = spawn('gpg', args, { stdio: ['pipe', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', (e) => resolve({ ok: false, err: e.message }));
    p.on('exit', (code) => resolve({ ok: code === 0, err: err.trim().split('\n').pop() || '' }));
    p.stdin.on('error', () => {});
    p.stdin.end(input || '');
  });
}

// A secret is kept for one task (in the task's own folder) or for every task (in one folder beside the tasks).
const secretDir = (ctx, shared) => (shared ? path.join(path.dirname(ctx.folder), 'shared-secrets') : path.join(ctx.folder, 'credentials'));

// The desktop keyring (the Secret Service, unlocked by the desktop login) through keyring_helper.py. A value goes in on
// standard input and comes back on standard output, to this process only: never an argument, a log or the page. A
// task's own secret is the account "<task folder>/<NAME>", one for every task "shared/<NAME>", its preview "<account>#hint".
// Beside each one a <NAME>.keyring file holds only when it was saved, so the secret can be listed without the keyring.
function keyring(args, input) {
  return new Promise((resolve) => {
    const p = spawn(PYTHON, [path.join(__dirname, 'keyring_helper.py'), ...args], { stdio: ['pipe', 'pipe', 'ignore'] }), out = [];
    const stop = setTimeout(() => p.kill(), 20000);  // a keyring that never answers is no keyring
    p.stdout.on('data', (d) => out.push(d));
    p.on('error', () => { clearTimeout(stop); resolve({ ok: false, out: '' }); });
    p.on('exit', (code) => { clearTimeout(stop); resolve({ ok: code === 0, out: Buffer.concat(out).toString() }); });
    p.stdin.on('error', () => {});
    p.stdin.end(input || '');
  });
}
let keyringUp = null;  // asked once a run: with no desktop keyring, secrets are kept in gpg files as before
const hasKeyring = () => (keyringUp ??= keyring(['available']).then((r) => r.ok));
const account = (ctx, shared, name) => `${shared ? 'shared' : path.basename(ctx.folder)}/${name}`;
const HINT_FROM = 12;  // a preview only for a value this long: 4 characters of a short one give too much away

// A value into the keyring, read back before it counts, with its preview. True once it is stored.
async function toKeyring(ctx, shared, name, value, saved = new Date().toISOString()) {
  const acct = account(ctx, shared, name);
  if (!(await keyring(['set', acct], value)).ok || (await keyring(['get', acct])).out !== value) return false;
  if (value.length >= HINT_FROM) await keyring(['set', `${acct}#hint`], value.slice(0, 4));
  else await keyring(['delete', `${acct}#hint`]);
  await fs.promises.writeFile(path.join(secretDir(ctx, shared), `${name}.keyring`), JSON.stringify({ saved }), { mode: 0o600 });
  return true;
}

// The value gpg decrypts, only to move it into the keyring once: held in this process, never written, logged or sent.
function decrypt(file) {
  return new Promise((resolve) => {
    const p = spawn('gpg', ['--quiet', '--batch', '--decrypt', file], { stdio: ['ignore', 'pipe', 'ignore'] }), out = [];
    const stop = setTimeout(() => p.kill(), 20000);
    p.stdout.on('data', (d) => out.push(d));
    p.on('error', () => { clearTimeout(stop); resolve(null); });
    p.on('exit', (code) => { clearTimeout(stop); resolve(code === 0 ? Buffer.concat(out).toString() : null); });
  });
}

const moveTried = new Set();  // a gpg secret is moved into the keyring the first time it is listed in a run, tried once
async function secretsOf(ctx) {
  const up = await hasKeyring();
  const list = async (shared) => {
    const dir = secretDir(ctx, shared), files = await fs.promises.readdir(dir).catch(() => []);
    const names = [...new Set(files.filter((f) => /\.(gpg|keyring)$/.test(f)).map((f) => f.replace(/\.(gpg|keyring)$/, '')))].filter((n) => SECRET_NAME.test(n)).sort();
    return Promise.all(names.map(async (name) => {
      const old = path.join(dir, `${name}.gpg`), mark = path.join(dir, `${name}.keyring`);
      let stuck = false;
      if (up && files.includes(`${name}.gpg`) && !files.includes(`${name}.keyring`)) {
        if (!moveTried.has(old)) {
          moveTried.add(old);
          const value = await decrypt(old), saved = (await fs.promises.stat(old)).mtime.toISOString();
          // shortcut: the gpg file stays after the copy (read back) into the keyring, because the installed app's
          // sessions still load secrets from gpg files only. Remove it here once every installed copy reads the keyring.
          if (value) await toKeyring(ctx, shared, name, value, saved);
        }
        stuck = !fs.existsSync(mark);
      }
      const inKeyring = fs.existsSync(mark);
      let saved = null;
      try { saved = inKeyring ? JSON.parse(await fs.promises.readFile(mark, 'utf8')).saved : (await fs.promises.stat(old)).mtime.toISOString(); } catch { /* listed without a date */ }
      const hint = inKeyring && up ? (await keyring(['get', `${account(ctx, shared, name)}#hint`])).out.slice(0, 4) : '';
      return { name, saved, shared, hint, stuck };
    }));
  };
  return [...await list(false), ...await list(true)];
}

// A value into the store: the keyring (read back) and a gpg copy. { ok } or { error } in words, never the value.
async function save(ctx, name, value, shared) {
  const dir = secretDir(ctx, !!shared);
  name = String(name || '').trim();
  value = String(value ?? '').replace(/\r?\n$/, '');
  if (!SECRET_NAME.test(name)) return { error: 'Use letters, digits and _ only, starting with a letter.' };
  if (!value) return { error: 'Nothing to save: the value is empty.' };
  await fs.promises.mkdir(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, `${name}.gpg`), keyed = await hasKeyring();
  if (keyed && !(await toKeyring(ctx, !!shared, name, value))) return { error: 'The desktop keyring did not keep it, so nothing was saved. Is the keyring unlocked?' };
  // shortcut: a gpg copy is written beside the keyring's too, because the installed app's sessions still load secrets
  // from gpg files only. Write it only without a keyring once every installed copy reads the keyring.
  if (!(await gpg(['--list-keys', KEY])).ok) {  // first secret on this machine: gpg asks for a passphrase in its own window
    const made = await gpg(['--quick-gen-key', KEY, 'default', 'default', 'never']);
    if (!made.ok) return { error: `Could not make the encryption key: ${made.err}` };
  }
  const tmp = `${file}.${process.pid}.tmp`;
  const done = await gpg(['--batch', '--yes', '--trust-model', 'always', '-e', '-r', KEY, '-o', tmp], value);
  if (!done.ok) { await fs.promises.rm(tmp, { force: true }); return { error: `Could not encrypt it: ${done.err}` }; }
  await fs.promises.chmod(tmp, 0o600);
  await fs.promises.rename(tmp, file);
  if (!keyed) await fs.promises.rm(path.join(dir, `${name}.keyring`), { force: true });  // the gpg copy is the only one now
  if (fs.existsSync(path.join(ctx.folder, 'group.json'))) await fs.promises.symlink(path.join(__dirname, 'secrets.sh'), path.join(ctx.folder, 'secrets.sh')).catch(() => {});  // there already
  return { ok: true };
}

async function remove(ctx, name, shared) {
  if (!SECRET_NAME.test(String(name))) return { error: 'No such secret.' };
  const dir = secretDir(ctx, !!shared), acct = account(ctx, !!shared, name);
  if (await hasKeyring()) { await keyring(['delete', acct]); await keyring(['delete', `${acct}#hint`]); }
  for (const f of [`${name}.gpg`, `${name}.keyring`]) await fs.promises.rm(path.join(dir, f), { force: true });
  return { ok: true };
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

module.exports = (python) => { PYTHON = python; return { list: secretsOf, save, remove }; };
if (require.main === module) cli(process.argv.slice(2)).then((code) => process.exit(code));
