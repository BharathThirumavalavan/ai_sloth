'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const { WINDOWS, LINUX, pythonOf, gpgHome } = require('../systems');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ai_sloth-secret-store-')), task = path.join(root, 'task-1');
// gpg talks through a socket in its own folder, and macOS takes a path of 104 bytes at most.
const gnupg = fs.mkdtempSync(WINDOWS ? path.join(root, 'gnupg-') : '/tmp/slg-');
const GPG = LINUX || spawnSync('gpg', ['--version'], { timeout: 60_000 }).status === 0;
const kept = (name) => (GPG ? [`${name}.gpg`, `${name}.keyring`] : [`${name}.keyring`]);
fs.mkdirSync(task);
Object.assign(process.env, { GNUPGHOME: gnupg, PYTHON_KEYRING_BACKEND: 'fake_keyring.Keyring', FAKE_KEYRING_FILE: path.join(root, 'keyring.json'),
  PYTHONPATH: [__dirname, process.env.PYTHONPATH].filter(Boolean).join(path.delimiter) });
const keyringHolds = () => { try { return JSON.parse(fs.readFileSync(process.env.FAKE_KEYRING_FILE, 'utf8')); } catch { return {}; } };
const decrypt = (file) => execFileSync('gpg', ['--quiet', '--batch', '--decrypt', file], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 60_000,
  env: { ...process.env, GNUPGHOME: gpgHome(gnupg) } });
const store = require('../secret_store')(pythonOf(path.join(__dirname, '../..')));

test.after(() => {
  if (GPG) execFileSync('gpgconf', ['--homedir', gpgHome(gnupg), '--kill', 'gpg-agent'], { stdio: 'ignore', timeout: 60_000 });
  for (const folder of [root, gnupg]) fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
});

test('the first save makes the missing gpg key itself, with no terminal and no passphrase prompt', async () => {
  assert.equal(fs.readdirSync(gnupg).some((f) => f.endsWith('.kbx')), false, 'no key before the save');
  assert.deepEqual(await store.save({ folder: task }, 'FIRST_TOKEN', 'first-value-123', false), { ok: true });
  assert.deepEqual(fs.readdirSync(path.join(task, 'credentials')).sort(), kept('FIRST_TOKEN'));
  if (GPG) assert.equal(decrypt(path.join(task, 'credentials', 'FIRST_TOKEN.gpg')), 'first-value-123');
  assert.equal(keyringHolds()['ai_sloth|task-1/FIRST_TOKEN'], 'first-value-123');
});

test('a save that fails at gpg leaves nothing in the keyring or the folder', { skip: !GPG && 'this computer has no gpg' }, async () => {
  const broken = path.join(root, 'not-a-gnupg-home');
  fs.writeFileSync(broken, '');
  process.env.GNUPGHOME = broken;
  const r = await store.save({ folder: task }, 'SECOND_TOKEN', 'second-value-456', true);
  process.env.GNUPGHOME = gnupg;
  assert.match(r.error, /^Could not (make the encryption key|encrypt it)/);
  assert.deepEqual(Object.keys(keyringHolds()).filter((k) => k.includes('SECOND_TOKEN')), [], 'nothing in the keyring');
  assert.deepEqual(fs.readdirSync(path.join(root, 'shared-secrets')), [], 'no .keyring, .gpg or .tmp file');
});

test('a keyring that refuses a value says why in its own words; one that crashes gets the usual words, and nothing is saved', async () => {
  const { PYTHONPATH } = process.env, long = 'x'.repeat(1281);
  fs.writeFileSync(path.join(root, 'Windows.py'), 'from fake_keyring import Keyring as Fake\nclass Keyring(Fake):\n    pass\n');
  fs.writeFileSync(path.join(root, 'crashing.py'), 'from fake_keyring import Keyring as Fake\nclass Keyring(Fake):\n    def set_password(self, service, username, password):\n        raise RuntimeError(password)\n');
  const saveWith = (backend, value) => {
    Object.assign(process.env, { PYTHONPATH: `${PYTHONPATH}${path.delimiter}${root}`, PYTHON_KEYRING_BACKEND: `${backend}.Keyring` });
    return store.save({ folder: task }, 'LONG_TOKEN', value, false);
  };
  const said = [await saveWith('Windows', long), await saveWith('crashing', 'crash-value-123')];
  Object.assign(process.env, { PYTHONPATH, PYTHON_KEYRING_BACKEND: 'fake_keyring.Keyring' });
  assert.deepEqual(said.map((r) => r.error), ['Windows keeps at most 1280 characters in one secret; this one is longer.',
    'The desktop keyring did not keep it, so nothing was saved. Is the keyring unlocked?']);
  assert.deepEqual(fs.readdirSync(path.join(task, 'credentials')).filter((f) => f.includes('LONG_TOKEN')), []);
  assert.equal(fs.existsSync(path.join(task, 'secrets.sh')), false, 'no helper is linked into the task');
});

test('removing a task deletes its own secrets from the keyring, hints too, and keeps the ones for every task', async () => {
  assert.deepEqual(await store.save({ folder: task }, 'TRIAL_TOKEN', 'trial-value-7890', false), { ok: true });
  assert.deepEqual(await store.save({ folder: task }, 'EVERY_TOKEN', 'every-value-7890', true), { ok: true });
  await store.removeTask({ folder: task });
  assert.deepEqual(Object.keys(keyringHolds()).sort(), ['ai_sloth|shared/EVERY_TOKEN', 'ai_sloth|shared/EVERY_TOKEN#hint']);
  assert.deepEqual(fs.readdirSync(path.join(task, 'credentials')), []);
});
