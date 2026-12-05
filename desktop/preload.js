const { contextBridge, ipcRenderer, webUtils } = require('electron');

addEventListener('error', (event) => ipcRenderer.send('renderer:error', { message: event.message, stack: event.error?.stack }));
addEventListener('unhandledrejection', (event) => ipcRenderer.send('renderer:error', { message: String(event.reason), stack: event.reason?.stack }));

const pathOf = (file) => { try { return webUtils.getPathForFile(file); } catch { return ''; } };

contextBridge.exposeInMainWorld('sloth', {
  info: () => ipcRenderer.invoke('info'),
  call: (cmd, args) => ipcRenderer.invoke('bridge', cmd, args || {}),
  onChanged: (fn) => ipcRenderer.on('changed', (_e, paths) => fn(Array.isArray(paths) ? paths : [])),
  onTasksChanged: (fn) => ipcRenderer.on('tasks:changed', () => fn()),
  onTerminalsChanged: (fn) => ipcRenderer.on('terminals:changed', (_e, t) => fn({ name: String(t?.name || ''), status: t?.status || null })),
  files: {
    watch: (folders) => ipcRenderer.send('files:watch', folders),
    onChanged: (fn) => ipcRenderer.on('files:changed', (_e, paths) => fn(paths)),
  },
  pathOf,
  attachFile: (file) => { const src = pathOf(file); return src ? ipcRenderer.invoke('attach:path', src) : null; },
  attachBytes: (name, bytes) => ipcRenderer.invoke('attach:bytes', name, bytes),
  removeAttachment: (file) => ipcRenderer.invoke('attach:remove', file),
  clipboardImage: () => ipcRenderer.invoke('clipboard:image'),
  open: (link) => ipcRenderer.invoke('open', link),
  copy: (text) => ipcRenderer.invoke('copy', text),
  reveal: (repo, file) => ipcRenderer.invoke('reveal', repo, file),
  checkSyntax: (lang, text) => ipcRenderer.invoke('syntax:check', lang, text),
  win: (what) => ipcRenderer.send('win', what === 'min' || what === 'max' ? what : 'close'),
  notify: (title, body, buttons, id) => ipcRenderer.invoke('notify', title, body, buttons, id),
  onNotify: (fn) => ipcRenderer.on('notify:pick', (_e, id, index) => fn(id, index)),
  secrets: () => ipcRenderer.invoke('secrets:list'),
  secretsStatus: () => ipcRenderer.invoke('bridge', 'secrets_status', {}),
  saveSecret: (name, value, shared) => ipcRenderer.invoke('secrets:save', name, value, shared),
  removeSecret: (name, shared) => ipcRenderer.invoke('secrets:remove', name, shared),
  mode: { get: () => ipcRenderer.invoke('mode:get'), set: (on, agreed) => ipcRenderer.invoke('mode:set', on, agreed) },
  cardAlways: (id, version, hash) => ipcRenderer.invoke('card:always', id, version, hash),
  cardAuto: (id, version, hash) => ipcRenderer.invoke('card:auto', id, version, hash),
  restartSession: (role, model) => ipcRenderer.invoke('session:restart', role, model),
  stopSession: (role) => ipcRenderer.invoke('session:stop', role),
  addMember: (name, base, model, text) => ipcRenderer.invoke('team:add', name, base, model, text),
  removeFromTeam: (name) => ipcRenderer.invoke('team:remove', name),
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
  tasks: Object.fromEntries(['list', 'switch', 'show', 'pick', 'new', 'make', 'stop', 'resume', 'remove'].map((n) => [n, (...a) => ipcRenderer.invoke(`tasks:${n}`, ...a)])),
  worktree: { presets: () => ipcRenderer.invoke('worktree:presets'), files: (repos) => ipcRenderer.invoke('worktree:files', repos) },
  taskSteps: {
    list: (flow, size) => ipcRenderer.invoke('bridge', 'steps_list', flow ? { flow, size } : {}),
    add: (step, after) => ipcRenderer.invoke('bridge', 'step_edit', { action: 'add', step, index: after }),
    remove: (index) => ipcRenderer.invoke('bridge', 'step_edit', { action: 'remove', index }),
    model: (index, model) => ipcRenderer.invoke('bridge', 'step_edit', { action: 'model', index, model }),
    progress: () => ipcRenderer.invoke('bridge', 'progress_list', {}),
  },
  permissions: {
    answer: (id, choice, scope) => ipcRenderer.invoke('bridge', 'permission_answer', { id, choice, scope: scope || 'once' }),
  },
  steps: {
    flow: (flow, size) => ipcRenderer.invoke('bridge', 'step_flow', { flow, size }),
    start: (step) => ipcRenderer.invoke('bridge', 'step_start', { step }),
    back: (to, why) => ipcRenderer.invoke('bridge', 'step_back', { to, why }),
    glance: () => ipcRenderer.invoke('bridge', 'step_glance', {}),
    buildCheck: (run) => ipcRenderer.invoke('bridge', 'build_check', { run: run === true }),
  },
  askCards: {
    list: () => ipcRenderer.invoke('bridge', 'ask_cards', {}),
    answer: (card, option, typed) => ipcRenderer.invoke('bridge', 'ask_answer', { card, option, typed: typed || '' }),
  },
  words: {
    list: () => ipcRenderer.invoke('bridge', 'words_list', {}),
    keep: (word) => ipcRenderer.invoke('bridge', 'word_do', { word, action: 'keep' }),
    drop: (word) => ipcRenderer.invoke('bridge', 'word_do', { word, action: 'drop' }),
    change: (word, meaning) => ipcRenderer.invoke('bridge', 'word_do', { word, action: 'change', meaning }),
    in: (text) => ipcRenderer.invoke('bridge', 'words_in', { text: String(text || '') }),
  },
  publish: {
    card: () => ipcRenderer.invoke('bridge', 'publish_card', {}),
    run: (choices) => ipcRenderer.invoke('bridge', 'publish_run', { choices }),
  },
  linear: {
    refresh: () => ipcRenderer.invoke('bridge', 'board_refresh', {}),
    write: (event, confirmed) => ipcRenderer.invoke('bridge', 'linear_write', { event, confirmed: confirmed === true }),
  },
  ownComment: {
    edit: (id, text) => ipcRenderer.invoke('bridge', 'comment_do', { id, action: 'edit', text: String(text || '') }),
    remove: (id) => ipcRenderer.invoke('bridge', 'comment_do', { id, action: 'delete' }),
    undelete: (id) => ipcRenderer.invoke('bridge', 'comment_do', { id, action: 'undelete' }),
  },
  linearTeamIssues: (after) => ipcRenderer.invoke('bridge', 'linear_team_issues', after ? { after: String(after) } : {}),
  decisions: () => ipcRenderer.invoke('bridge', 'decisions_list', {}),
  address: (address) => ipcRenderer.invoke('bridge', 'address_read', { address: String(address || '') }),
  learnings: {
    list: () => ipcRenderer.invoke('bridge', 'learnings_list', {}),
    keep: (id, scope) => ipcRenderer.invoke('bridge', 'learning_do', { id, action: 'keep', scope }),
    stop: (id) => ipcRenderer.invoke('bridge', 'learning_do', { id, action: 'stop' }),
    edit: (id, body) => ipcRenderer.invoke('bridge', 'learning_do', { id, action: 'edit', body: String(body || '') }),
  },
});
