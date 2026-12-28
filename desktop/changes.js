const fs = require('node:fs');
const path = require('node:path');
const { WINDOWS, MACOS } = require('./systems');

const GROUP_IGNORE = ['**/credentials/**', '**/.git/**', '**/node_modules/**', '**/dist/**', '**/build/**', '**/.venv/**', '**/*.db-wal', '**/*.db-shm', '**/*.db-journal'];
const BUSY = ['.git', 'node_modules', '.next', 'dist', 'build', 'coverage', '.turbo', '.cache', '__pycache__', '.venv', 'logs'].map((name) => name.replace('.', '\\.')).join('|');
// One pattern, not a list: the watcher tests every file against each pattern, which took minutes on a home folder.
const TREE_IGNORE = [new RegExp(`(^|[\\\\/])((${BUSY}|credentials)([\\\\/]|$)|(\\.env|env\\.)[^\\\\/]*$)|\\.log$`)];
const busyFolder = new RegExp(`(^|/)(${BUSY})(/|$)`);

// macOS reports a change under the folder's real address, even when it is watched through a link.
function realFolder(dir) {
  try { return fs.realpathSync.native(dir); } catch { return dir; }
}

function gather(dir, send, ms = 75) {
  const root = realFolder(dir);
  const paths = new Set();
  let timer = null;
  const flush = () => { timer = null; const list = [...paths]; paths.clear(); send(list); };
  const callback = (err, events) => {
    if (err || !events?.length) return;
    for (const e of events) paths.add(path.relative(root, e.path).split(path.sep).join('/'));
    // never restart the wait: steady writes would hold the signal back for good
    timer ??= setTimeout(flush, ms);
  };
  callback.stop = () => { clearTimeout(timer); timer = null; paths.clear(); };
  return callback;
}

function ignores(dir, { ignorePaths = [], ignoreGlobs = [] }) {
  const globs = ignoreGlobs.map((glob) => new RegExp(`^(?:${glob})$`));
  const names = ignorePaths.map((folder) => path.relative(dir, folder));
  return (name) => globs.some((glob) => glob.test(name)) || names.some((n) => name === n || name.startsWith(n + path.sep));
}

async function filesUnder(dir, ignored) {
  const folders = [''], found = [];
  for (const folder of folders) {
    const entries = await fs.promises.readdir(path.join(dir, folder), { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      const name = path.join(folder, entry.name);
      if (ignored(name)) continue;
      if (entry.isDirectory()) folders.push(name);
      else found.push({ type: 'update', path: path.join(dir, name) });
    }
  }
  return found;
}

function watchWithNode(dir, callback, rules = {}) {
  const ignored = ignores(dir, rules);
  let closed = false, listing = false, missed = false;
  const close = async () => { closed = true; watcher.close(); };
  const tell = (error, events) => { if (!closed) callback(error, events); };
  const tellAll = async () => {
    missed = true;
    if (listing) return;
    listing = true;
    while (missed && !closed) {
      missed = false;
      tell(null, await filesUnder(dir, ignored));
    }
    listing = false;
  };
  const watcher = fs.watch(dir, { recursive: true }, async (kind, name) => {
    // Windows names no file when too many change at once.
    if (!name) return tellAll();
    if (ignored(name)) return;
    const file = path.join(dir, name), found = await fs.promises.stat(file).catch(() => null);
    // Windows names the watched folder by its full address once it is gone, even if a new one took its place.
    if (path.isAbsolute(name) || (!found && !fs.existsSync(dir))) {
      tell(null, [{ type: 'delete', path: dir }]);
      return close();
    }
    if (kind === 'change' && found?.isDirectory()) return;
    tell(null, [{ type: found ? 'update' : 'delete', path: file }]);
  });
  watcher.on('error', (error) => { tell(error); close(); });
  return close;
}

// @parcel/watcher crashes on Windows: it goes on using a watch it has ended. Its ignore rules are kept.
async function watchOnWindows(dir, callback, opts) {
  let unsubscribe;
  const subscribe = (...asked) => { unsubscribe = watchWithNode(...asked); };
  await require('@parcel/watcher/wrapper').createWrapper({ subscribe }).subscribe(dir, callback, opts);
  return { unsubscribe };
}
// Left unnamed, the watcher starts a program to look for Watchman at each folder and blocks the app meanwhile.
const watchByName = (dir, callback, opts) => require('@parcel/watcher').subscribe(dir, callback, { ...opts, backend: MACOS ? 'fs-events' : 'inotify' });
const startWatch = WINDOWS ? watchOnWindows : watchByName;

const live = new Set(), pending = new Set();
let ending = false;
function track(work) {
  pending.add(work);
  work.catch(() => {}).finally(() => pending.delete(work));
  return work;
}
let line = Promise.resolve();
// The watcher handles one folder at a time, and each one waiting for it holds one of the four workers all file work needs.
function inTurn(work) {
  const done = line.then(work);
  line = done.catch(() => {});
  return track(done);
}
function subscribe(dir, callback, opts) {
  return inTurn(async () => {
    if (ending) throw new Error('the app is quitting');
    const sub = await startWatch(realFolder(dir), callback, opts);
    live.add(sub);
    return sub;
  });
}
function unsubscribe(sub) {
  if (!sub || !live.delete(sub)) return Promise.resolve();
  return inTurn(() => sub.unsubscribe().catch(() => {}));
}
async function unsubscribeAll() {
  ending = true;
  while (pending.size || live.size) {
    await Promise.allSettled([...pending]);
    await Promise.all([...live].map(unsubscribe));
  }
}

module.exports = { gather, GROUP_IGNORE, TREE_IGNORE, busyFolder, realFolder, subscribe, unsubscribe, unsubscribeAll };
