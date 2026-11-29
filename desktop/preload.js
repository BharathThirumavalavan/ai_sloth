// The only things the window's page may ask of the app. No file or process access reaches the page itself.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const pathOf = (file) => { try { return webUtils.getPathForFile(file); } catch { return ''; } };

contextBridge.exposeInMainWorld('sloth', {
  info: () => ipcRenderer.invoke('info'),
  call: (cmd, args) => ipcRenderer.invoke('bridge', cmd, args || {}),
  onChanged: (fn) => ipcRenderer.on('changed', () => fn()),
  pathOf,
  // A file on the disk is named by the File the user dropped, picked or pasted, never by a path the page writes:
  // null for a File with no place on disk (the page then sends its bytes).
  attachFile: (file) => { const src = pathOf(file); return src ? ipcRenderer.invoke('attach:path', src) : null; },
  attachBytes: (name, bytes) => ipcRenderer.invoke('attach:bytes', name, bytes),
  removeAttachment: (file) => ipcRenderer.invoke('attach:remove', file),
  clipboardImage: () => ipcRenderer.invoke('clipboard:image'),
  open: (link) => ipcRenderer.invoke('open', link),
  copy: (text) => ipcRenderer.invoke('copy', text),
  reveal: (repo, file) => ipcRenderer.invoke('reveal', repo, file),
  // the editor's text and its language, for its syntax errors: the app parses it and never runs it
  checkSyntax: (lang, text) => ipcRenderer.invoke('syntax:check', lang, text),
  win: (what) => ipcRenderer.send('win', what === 'min' || what === 'max' ? what : 'close'),
  notify: (title, body) => ipcRenderer.invoke('notify', title, body),
  secrets: () => ipcRenderer.invoke('secrets:list'),
  saveSecret: (name, value, shared) => ipcRenderer.invoke('secrets:save', name, value, shared),
  removeSecret: (name, shared) => ipcRenderer.invoke('secrets:remove', name, shared),
  mode: { get: () => ipcRenderer.invoke('mode:get'), set: (on, agreed) => ipcRenderer.invoke('mode:set', on, agreed) },
  cardAlways: (id, version, hash) => ipcRenderer.invoke('card:always', id, version, hash),
  cardAuto: (id, version, hash) => ipcRenderer.invoke('card:auto', id, version, hash),
  restartSession: (role, model) => ipcRenderer.invoke('session:restart', role, model),
  stopSession: (role) => ipcRenderer.invoke('session:stop', role),
  // the Team's +: a member for this task only (its role text goes to the command's stdin)
  addMember: (name, base, model, text) => ipcRenderer.invoke('team:add', name, base, model, text),
  removeFromTeam: (name) => ipcRenderer.invoke('team:remove', name),  // a member the user added
  // the bottom panel's plain terminals (no session, not in the Team)
  shells: { list: () => ipcRenderer.invoke('shell:list'), add: (folder) => ipcRenderer.invoke('shell:new', folder), close: (name) => ipcRenderer.invoke('shell:close', name) },
  term: {
    open: (role, cols, rows) => ipcRenderer.invoke('term:open', role, cols, rows),
    close: (role) => ipcRenderer.invoke('term:close', role),
    input: (role, data) => ipcRenderer.send('term:input', role, data),
    size: (role, cols, rows) => ipcRenderer.send('term:size', role, cols, rows),
    onData: (fn) => ipcRenderer.on('term:data', (e, role, bytes) => fn(role, bytes)),
    onEnd: (fn) => ipcRenderer.on('term:end', (e, role) => fn(role)),
  },
  tasks: Object.fromEntries(['list', 'switch', 'show', 'pick', 'new', 'make', 'stop', 'resume', 'remove'].map((n) => [n, (...a) => ipcRenderer.invoke(`tasks:${n}`, ...a)])),
  // a new task's folder (worktree.sh): the saved repositories and groups, and the settings files they need
  worktree: { presets: () => ipcRenderer.invoke('worktree:presets'), files: (repos) => ipcRenderer.invoke('worktree:files', repos) },
});
