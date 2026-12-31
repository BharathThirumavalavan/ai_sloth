const { contextBridge, ipcRenderer, webUtils } = require('electron');

addEventListener('error', (event) => ipcRenderer.send('renderer:error', { message: event.message, stack: event.error?.stack }));
addEventListener('unhandledrejection', (event) => ipcRenderer.send('renderer:error', { message: String(event.reason), stack: event.reason?.stack }));

addEventListener('DOMContentLoaded', () => { document.documentElement.dataset.system = process.platform; });

const pathOf = (file) => { try { return webUtils.getPathForFile(file); } catch { return ''; } };

contextBridge.exposeInMainWorld('sloth', {
  info: () => ipcRenderer.invoke('info'),
  call: (cmd, args) => ipcRenderer.invoke('bridge', cmd, args || {}),
  onChanged: (fn) => ipcRenderer.on('changed', (_e, paths) => fn(Array.isArray(paths) ? paths : [])),
  onSaid: (fn) => ipcRenderer.on('said', (_e, item) => fn(item)),
  onTasksChanged: (fn) => ipcRenderer.on('tasks:changed', () => fn()),
  onTerminalsChanged: (fn) => ipcRenderer.on('terminals:changed', (_e, t) => fn({ name: String(t?.name || ''), status: t?.status || null })),
  files: {
    onChanged: (fn) => ipcRenderer.on('files:changed', (_e, paths) => fn(paths)),
  },
  inspector: (what, args) => ipcRenderer.invoke('inspector', what, args || {}),
  pathOf,
  attachFile: (file) => { const src = pathOf(file); return src ? ipcRenderer.invoke('attach:path', src) : null; },
  dropped: {
    open: (file) => { const src = pathOf(file); return src ? ipcRenderer.invoke('dropped:open', src) : null; },
    copy: (file, into, replace) => { const src = pathOf(file); return src ? ipcRenderer.invoke('dropped:copy', src, into, replace) : null; },
    read: (path, raw) => ipcRenderer.invoke('dropped:read', path, { raw }),
    save: (path, text, hash, force) => ipcRenderer.invoke('dropped:save', path, { text, hash, force }),
  },
  attachBytes: (name, bytes) => ipcRenderer.invoke('attach:bytes', name, bytes),
  removeAttachment: (file) => ipcRenderer.invoke('attach:remove', file),
  clipboardImage: () => ipcRenderer.invoke('clipboard:image'),
  open: (link) => ipcRenderer.invoke('open', link),
  copy: (text) => ipcRenderer.invoke('copy', text),
  reveal: (repo, file) => ipcRenderer.invoke('reveal', repo, file),
  checkSyntax: (lang, text) => ipcRenderer.invoke('syntax:check', lang, text),
  rest: () => ipcRenderer.send('rest'),
  wake: () => ipcRenderer.send('wake'),
  win: (what) => ipcRenderer.send('win', ['min', 'max', 'top'].includes(what) ? what : 'close'),
  tabWindow: (tab, at) => ipcRenderer.invoke('tab:window', tab, at),
  tabTake: (from, gid, key) => ipcRenderer.invoke('tab:take', from, gid, key),
  onAsk: (answers) => ipcRenderer.on('ask', (_e, id, what, ...args) => Promise.resolve().then(() => answers[what](...args))
    .then((value) => ipcRenderer.send('answer', id, value), () => ipcRenderer.send('answer', id, what === 'leave'))),
  notify: (title, body, buttons, id) => ipcRenderer.invoke('notify', title, body, buttons, id),
  onNotify: (fn) => ipcRenderer.on('notify:pick', (_e, id, index) => fn(id, index)),
  secrets: () => ipcRenderer.invoke('secrets:list'),
  saveSecret: (name, value, shared) => ipcRenderer.invoke('secrets:save', name, value, shared),
  removeSecret: (name, shared) => ipcRenderer.invoke('secrets:remove', name, shared),
  restartSession: (role, model, effort) => ipcRenderer.invoke('session:restart', role, model, effort),
  sessionsAway: () => ipcRenderer.invoke('sessions:away'),
  shells: { list: () => ipcRenderer.invoke('shell:list'), add: (folder) => ipcRenderer.invoke('shell:new', folder), close: (name) => ipcRenderer.invoke('shell:close', name) },
  term: {
    open: (role, cols, rows) => ipcRenderer.invoke('term:open', role, cols, rows),
    close: (role) => ipcRenderer.invoke('term:close', role),
    input: (role, data) => ipcRenderer.send('term:input', role, data),
    size: (role, cols, rows) => ipcRenderer.send('term:size', role, cols, rows),
    onData: (fn) => ipcRenderer.on('term:data', (e, role, bytes, at, count) => fn(role, bytes, at, count)),
    ack: (role, count) => ipcRenderer.send('term:ack', role, count),
    outputDelay: (ms) => ipcRenderer.send('perf:terminal', ms),
    onEnd: (fn) => ipcRenderer.on('term:end', (e, role) => fn(role)),
  },
  tasks: Object.fromEntries(['list', 'switch', 'window', 'show', 'pick', 'new', 'name', 'stop', 'resume', 'remove'].map((n) => [n, (...a) => ipcRenderer.invoke(`tasks:${n}`, ...a)])),
  folders: Object.fromEntries(['recent', 'forget', 'open', 'start'].map((n) => [n, (...a) => ipcRenderer.invoke(`folders:${n}`, ...a)])),
  address: (address) => ipcRenderer.invoke('bridge', 'address_read', { address: String(address || '') }),
});
