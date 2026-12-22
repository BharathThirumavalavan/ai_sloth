const fs = require('node:fs');
const path = require('node:path');
const ParcelWatcher = require('@parcel/watcher');

const GROUP_IGNORE = ['**/credentials/**', '**/.git/**', '**/node_modules/**', '**/dist/**', '**/build/**', '**/.venv/**', '**/*.db-wal', '**/*.db-shm', '**/*.db-journal'];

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

const live = new Set(), pending = new Set();
let ending = false;
function track(work) {
  pending.add(work);
  work.catch(() => {}).finally(() => pending.delete(work));
  return work;
}
function subscribe(dir, callback, opts) {
  if (ending) return Promise.reject(new Error('the app is quitting'));
  return track(ParcelWatcher.subscribe(realFolder(dir), callback, opts).then((sub) => { live.add(sub); return sub; }));
}
function unsubscribe(sub) {
  if (!sub || !live.delete(sub)) return Promise.resolve();
  return track(sub.unsubscribe().catch(() => {}));
}
async function unsubscribeAll() {
  ending = true;
  while (pending.size || live.size) {
    await Promise.allSettled([...pending]);
    await Promise.all([...live].map(unsubscribe));
  }
}

module.exports = { gather, GROUP_IGNORE, subscribe, unsubscribe, unsubscribeAll };
