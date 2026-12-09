const path = require('node:path');

const GROUP_IGNORE = ['**/credentials/**', '**/.git/**', '**/node_modules/**', '**/dist/**', '**/build/**', '**/.venv/**', '**/*.db-wal', '**/*.db-shm', '**/*.db-journal'];

function gather(root, send, ms = 75) {
  const paths = new Set();
  let timer = null;
  const flush = () => { timer = null; const list = [...paths]; paths.clear(); send(list); };
  const callback = (err, events) => {
    if (err || !events?.length) return;
    for (const e of events) paths.add(path.relative(root, e.path).split(path.sep).join('/'));
    clearTimeout(timer);
    timer = setTimeout(flush, ms);
  };
  callback.stop = () => { clearTimeout(timer); timer = null; paths.clear(); };
  return callback;
}

module.exports = { gather, GROUP_IGNORE };
