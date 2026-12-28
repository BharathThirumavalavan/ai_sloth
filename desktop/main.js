const { app, BrowserWindow, ipcMain, protocol, net, shell, dialog, Notification, clipboard, Menu } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const readline = require('node:readline');
const nodeNet = require('node:net');
const { spawn, execFile } = require('node:child_process');
const { pathToFileURL, fileURLToPath } = require('node:url');
const { randomUUID } = require('node:crypto');
const { watchHost } = require('./ptyhost');
const systems = require('./systems');
const inspector = require('./inspector/window');

if (process.argv.includes('--pty-host')) {
  app.disableHardwareAcceleration();
  return void require('./ptyhost').serve();
}
const { gather, GROUP_IGNORE, TREE_IGNORE, busyFolder, realFolder, subscribe, unsubscribe, unsubscribeAll } = require('./changes');
const perf = require('./perf');
const errors = require('./errors');
const browser = require('./browser');
const recentFolders = require('./recent_folders');
const droppedFiles = require('./dropped_files');

process.on('uncaughtException', (error) => { errors.record('uncaughtException', error); app.exit(1); });
process.on('unhandledRejection', (reason) => errors.record('unhandledRejection', reason));
app.on('child-process-gone', (_event, details) => errors.record('child-process-gone', details));
const { WINDOWS, MACOS, slashes, inside } = systems;
const ROOT = path.join(__dirname, '..');
const pythonNow = () => process.env.AI_SLOTH_PY || systems.pythonOf(ROOT);
if (app.isPackaged) process.env.AI_SLOTH_ELECTRON ||= process.env.APPIMAGE || process.execPath;
if (app.isPackaged) Object.assign(process.env, systems.ownFolders(app.getName(), process.env.LOCALAPPDATA || path.join(os.homedir(), '.local/share')));
const cliArgs = process.argv.slice(1).filter((a) => !/^--(no-sandbox|remote-debugging-port=\d+|ozone-platform=[a-z]+)$/.test(a));
if (app.isPackaged && cliArgs.length && !cliArgs.some((a) => a.startsWith('--group='))) {
  const [program, ...args] = systems.scriptCommand(pythonNow(), path.join(__dirname, 'cli.py'), ...cliArgs);
  process.exit(require('node:child_process').spawnSync(program, args, { stdio: 'inherit' }).status ?? 1);
}

function loginShellEnv() {
  if (WINDOWS) return;
  try {
    const out = require('node:child_process').execFileSync(process.env.SHELL || '/bin/bash', ['-ilc', `printf "\\0sloth-env\\0"; ${systems.printEnvironment(pythonNow())}`],
      { encoding: 'utf8', timeout: 10000, stdio: ['ignore', 'pipe', 'ignore'] });
    const vars = Object.fromEntries(out.split('\0sloth-env\0').pop().split('\0').filter((l) => l.includes('='))
      .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]).filter(([k]) => !['_', 'SHLVL', 'PWD', 'OLDPWD'].includes(k)));
    const dirs = [...new Set([...(vars.PATH || '').split(':'), ...(process.env.PATH || '').split(':')].filter(Boolean))];
    Object.assign(process.env, { ...vars, ...process.env, PATH: dirs.join(':') });
  } catch (error) {
    errors.record('login-shell-env', error);
  }
}
loginShellEnv();

const HOME = os.homedir();
const RENDERER = path.join(__dirname, 'renderer');
const FONTS = [...['jetbrains-mono', 'plus-jakarta-sans'].map((f) => path.join(__dirname, 'node_modules/@fontsource', f, 'files')),
  path.join(__dirname, 'node_modules/@material-symbols/font-400')];
const WHITEBOARD = path.join(RENDERER, 'vendor/whiteboard');
const MONACO = path.join(__dirname, 'monaco');
const MOTION = path.join(__dirname, 'node_modules/motion/dist/motion.js');
const MERMAID = path.join(__dirname, 'node_modules/mermaid/dist/mermaid.min.js');
const SKILL = process.env.CLAUDE_GROUP_SKILL || path.join(ROOT, 'skill');
const PYTHON = pythonNow();
const secrets = require('./secret_store')(PYTHON);
const [HC, ...HC_ARGS] = systems.terminalCommand(PYTHON, SKILL);
const WEB = /^https?:\/\//i;
const LINT_PICKS = { lint_choose_file: 'Your lint rules file', lint_rule_add: 'A lint rule to add (one .js file)' };
const SETUP_FILTERS = [{ name: 'ai_sloth setup', extensions: ['zip'] }];
const SETUP_PICKS = {
  setup_file_list: async (win) => (await dialog.showOpenDialog(win, { title: 'A setup file saved from ai_sloth', properties: ['openFile'], filters: SETUP_FILTERS })).filePaths[0],
  setup_export: async (win) => (await dialog.showSaveDialog(win, { title: 'Save the setup', defaultPath: 'ai_sloth-setup.zip', filters: SETUP_FILTERS })).filePath,
};
const setupFile = (win, cmd) => process.env.AI_SLOTH_PICK || SETUP_PICKS[cmd](win);
const COMMANDS = new Set(['models', 'taskdocs_list', 'taskdoc_read', 'taskdoc_add', 'taskdoc_save', 'files_exist', 'comments_list', 'comment_add', 'comment_do', 'review_submit', 'whiteboard_load', 'whiteboard_save', 'state', 'team', 'peek', 'diff', 'send', 'send_again', 'answer', 'card_answer', 'permission_answer', 'answer_question', 'pad_add', 'pad_remove', 'pad_edit', 'notepads_list', 'notepad_read', 'notepad_write', 'notepad_new', 'notepad_remove', 'notepad_rename', 'guideline_steps_set', 'taskdoc_rename', 'taskdoc_remove', 'notepad_check', 'rules_show', 'rule_level', 'lint_repo', 'skills_list', 'skill_read', 'skill_save', 'skill_new', 'skill_remove', 'import_list', 'import_run', 'skill_import_folder', 'restart_all', 'lint_settings', 'lint_builtin_switch', 'lint_choose_file', 'lint_convert', 'lint_rule_add', 'lint_plugin_add', 'lint_rule_switch', 'lint_rule_remove', 'lint_ignores', 'lint_ignore_remove', 'files_list', 'files_paths', 'files_read', 'files_write', 'files_new', 'files_move', 'files_delete', 'file_commits', 'file_last_changes', 'definitions_find', 'doc_read', 'search', 'replace', 'scm', 'commit_files', 'scm_pull', 'scm_sync', 'scm_fetch', 'scm_remotes', 'scm_push', 'scm_commit', 'scm_undo_commit', 'scm_rebase_abort', 'scm_merge_abort', 'scm_branches', 'scm_checkout', 'scm_rename_branch', 'scm_delete_branch', 'scm_delete_remote_branch', 'scm_merge', 'scm_rebase', 'scm_remote_add', 'scm_remote_remove', 'scm_tag', 'scm_tag_delete', 'scm_push_tags', 'scm_stashes', 'scm_stash', 'scm_stash_do', 'scm_stash_clear', 'scm_stash_files', 'scm_worktrees', 'scm_worktree_add', 'scm_worktree_remove', 'scm_stage', 'scm_unstage', 'scm_discard', 'scm_ignore', 'scm_stage_block', 'account_get', 'account_do', 'setup_rows', 'setup_do', 'setup_export', 'setup_file_list', 'setup_file_run', 'settings_get', 'settings_check', 'settings_do', 'mode_get', 'mode_set', 'yaana_get', 'yaana_set', 'yaana_open', 'progress_list', 'steps_catalog', 'step_save', 'step_remove', 'step_reset', 'publish_run', 'pull_requests', 'ask_cards', 'ask_answer', 'address_read', 'words_list', 'word_do', 'parked_list', 'parked_decide', 'decisions_list', 'decision_do', 'secrets_status', 'board', 'helper_new', 'session_name', 'helper_end', 'helper_rename', 'helper_handoff', 'handoff_give', 'sessions', 'agents_board', 'progress_answer', 'goal_send', 'goal_skip']);
const READS = new Set(['state', 'team', 'peek', 'tasks', 'comments_list', 'taskdocs_list']), READ_MS = 30000;
const ICON = path.join(__dirname, 'icon.png');
const OPENABLE = /\.(md|txt|log|json|jsonl|csv|diff|patch|html?|pdf|png|jpe?g|gif|webp|bmp|mp4|m4v|mov|webm|mkv|avi|ogv)$/i;
const { mediaKind } = require('./renderer/files.js');

const APP_NAME = systems.appName();
const APP_TITLE = systems.appTitle(APP_NAME);
app.setName(APP_NAME);
if (WINDOWS) app.setAppUserModelId(APP_NAME);
app.setDesktopName?.(`${APP_NAME}.desktop`);
if (process.env.AI_SLOTH_USER_DATA) app.setPath('userData', process.env.AI_SLOTH_USER_DATA);
app.commandLine.appendSwitch('disable-features', 'IntensiveWakeUpThrottling');
protocol.registerSchemesAsPrivileged([{ scheme: 'sloth', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);

const sessionsIn = (folder) => {
  try { return Object.entries(JSON.parse(fs.readFileSync(path.join(folder, 'group.json'), 'utf8')).agents || {}).filter(([, a]) => a?.helper === true && !a.ended).map(([n]) => n); } catch { return []; }
};
const stoppedIn = (folder) => { try { const r = JSON.parse(fs.readFileSync(path.join(folder, 'stopped.json'), 'utf8')); return Array.isArray(r) ? r : []; } catch { return []; } };
// The sessions the user stopped on purpose; the rest come back when the task opens.
const markStopped = (folder, roles, on) => fs.writeFileSync(path.join(folder, 'stopped.json'),
  JSON.stringify(on ? [...new Set([...stoppedIn(folder), ...roles])] : stoppedIn(folder).filter((r) => !roles.includes(r))));
const repositories = (folder) => {
  if (!folder) return [];
  if (fs.existsSync(path.join(folder, '.git'))) return [folder];
  try { return fs.readdirSync(folder).map((n) => path.join(folder, n)).filter((d) => fs.existsSync(path.join(d, '.git'))); } catch { return []; }
};
const SHELL_PREFIX = 'terminal-', SHELL = new RegExp(`^(${SHELL_PREFIX}([1-9][0-9]{0,3}|[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})|run-[A-Za-z0-9-]{1,32})$`);
const groupOf = (argv) => {
  const a = argv.find((x) => x.startsWith('--group='));
  return a ? path.resolve(a.slice(8)) : null;
};
const SPACES = process.env.SHARED_SPACE_ROOT || path.join(HOME, '.claude/shared-spaces');
function lastTask() {
  const tasks = (fs.existsSync(SPACES) ? fs.readdirSync(SPACES) : []).filter((d) => d.startsWith('sloth-')).map((d) => path.join(SPACES, d, 'group.json')).filter((f) => {
    try { return JSON.parse(fs.readFileSync(f, 'utf8')).front === 'ai_sloth'; } catch { return false; }
  });
  return tasks.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs).map(path.dirname)[0] ?? null;
}
function startIn(folder) {
  if (!folder) return null;
  const [program, ...args] = systems.scriptCommand(PYTHON, path.join(__dirname, 'cli.py'), 'start', folder);
  require('node:child_process').spawnSync(program, args, { stdio: 'inherit', windowsHide: true, env: { ...process.env, AI_SLOTH_NO_WINDOW: '1' } });
  return lastTask();
}

class Bridge {
  constructor(issue, folder) {
    Object.assign(this, { issue, folder, pending: new Map(), quiet: [], n: 0, closed: false, restarts: 0 });
    this.start();
  }

  start() {
    const [program, ...args] = systems.scriptCommand(PYTHON, path.join(__dirname, 'bridge.py'), this.issue, this.folder);
    this.proc = spawn(program, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, env: { ...process.env, AI_SLOTH_BACKUPS: path.join(app.getPath('userData'), 'backups') } });
    this.proc.on('error', (e) => this.fail(`the bridge could not start: ${e.message}`));
    this.proc.stdin.on('error', () => {});
    this.proc.stderr.on('data', (d) => {
      const text = String(d);
      this.lastError = text.trim().split('\n').pop();
      if (text.includes('Traceback (most recent call last)')) errors.record('bridge', text);
    });
    readline.createInterface({ input: this.proc.stdout }).on('line', (line) => {
      let msg;
      try { msg = JSON.parse(line); } catch { return; }
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      this.restarts = 0;
      p(msg.result || { error: 'the bridge sent no answer' });
      if (!this.pending.size) this.quiet.splice(0).forEach((done) => done());
    });
    this.proc.on('exit', () => {
      this.fail(`the bridge stopped${this.lastError ? `: ${this.lastError}` : ''}`);
      if (!this.closed && this.restarts++ < 5) setTimeout(() => !this.closed && this.start(), 1000);
    });
  }

  fail(error) {
    for (const p of this.pending.values()) p({ error });
    this.pending.clear();
  }

  call(cmd, args = {}) {
    return new Promise((resolve) => {
      const id = ++this.n, asked = Date.now();
      this.pending.set(id, (answer) => { perf.record('bridge_ms', Date.now() - asked, { cmd }); resolve(answer); });
      if (READS.has(cmd)) setTimeout(() => this.pending.delete(id) && resolve({ error: `the bridge did not answer in ${READ_MS / 1000} s` }), READ_MS);
      this.proc.stdin.write(`${JSON.stringify({ id, cmd, args })}\n`, (e) => e && this.pending.delete(id) && resolve({ error: e.message }));
    });
  }

  whenQuiet() { return this.pending.size ? new Promise((done) => this.quiet.push(done)) : Promise.resolve(); }

  close() {
    this.closed = true;
    this.proc.kill();
  }
}

const windows = new Map();
let quitting = false;
const asks = new Map();
let askCount = 0;
function ask(ctx, what, ...args) {
  const wc = ctx.win.isDestroyed() ? null : ctx.win.webContents;
  if (!wc || ctx.resting || wc.isDestroyed() || wc.isCrashed() || wc.isLoading()) return Promise.resolve(what === 'leave');
  return new Promise((resolve) => {
    const id = ++askCount;
    asks.set(id, { resolve, wc, what });
    wc.send('ask', id, what, ...args);
  });
}
function answer(id, value) {
  asks.get(id)?.resolve(value);
  asks.delete(id);
}
const byFolder = (folder) => [...windows.values()].find((w) => w.folder === folder && !w.torn);
const ctxOf = (event) => windows.get(event.sender.id);

function desktopEntry() {
  if (!systems.LINUX || process.env.AI_SLOTH_USER_DATA) return;
  const file = path.join(process.env.XDG_DATA_HOME || path.join(HOME, '.local/share'), `applications/${APP_NAME}.desktop`);
  const image = process.env.APPIMAGE, icon = image ? path.join(path.dirname(file), '..', 'icons', `${APP_NAME}.png`) : ICON;
  const exec = image ? `"${image}" --no-sandbox` : APP_NAME === 'ai_sloth' ? path.join(__dirname, 'ai_sloth') : process.env.AI_SLOTH_BIN || path.join(__dirname, 'ai_sloth');
  const want = `[Desktop Entry]\nType=Application\nName=${APP_NAME}\nIcon=${icon}\nExec=${exec}\nStartupWMClass=${APP_NAME}\n`;
  try {
    if (image) { fs.mkdirSync(path.dirname(icon), { recursive: true }); fs.copyFileSync(ICON, icon); }
    if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === want) return;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, want);
  } catch {}
}

// Without a menu, copy, paste and quit have no shortcuts on macOS. It has no "Close": Cmd+W closes a tab in the page.
function macMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' },
    { label: 'Window', submenu: [{ role: 'minimize' }, { role: 'zoom' }, { type: 'separator' }, { role: 'front' }] }]));
}

function boundsFile() { return path.join(app.getPath('userData'), 'window.json'); }
function savedBounds() {
  try { return JSON.parse(fs.readFileSync(boundsFile(), 'utf8')); } catch { return { width: 1280, height: 800 }; }
}

function shownFile() { return path.join(app.getPath('userData'), 'tasks.json'); }
function shown() {
  try { return JSON.parse(fs.readFileSync(shownFile(), 'utf8')).filter((f) => typeof f === 'string'); } catch { return []; }
}
function setShown(folder, on) {
  const list = shown().filter((f) => f !== folder);
  try { fs.writeFileSync(shownFile(), JSON.stringify(on ? [...list, folder] : list)); } catch {}
}

const codeFolderOf = (task) => { try { return JSON.parse(fs.readFileSync(path.join(task, 'group.json'), 'utf8')).cwd?.coordinator || null; } catch { return null; } };
const recent = recentFolders(() => path.join(app.getPath('userData'), 'recent-folders.json'),
  () => (fs.existsSync(SPACES) ? fs.readdirSync(SPACES) : []).filter((d) => d.startsWith('sloth-')).map((d) => codeFolderOf(path.join(SPACES, d))).filter(Boolean));
const dropped = droppedFiles(() => path.join(app.getPath('userData'), 'dropped-files.json'));
function openedTask(task) {
  setShown(task, true);
  const folder = codeFolderOf(task);
  if (folder) recent.add(folder);
}

const tellWindows = (channel, ...args) => { for (const w of windows.values()) if (!w.win.webContents.isDestroyed()) w.win.webContents.send(channel, ...args); };
function watchTasksList() {
  const dir = path.dirname(shownFile());
  const changed = gather(dir, (paths) => {
    if (!paths.includes('tasks.json')) return;
    watchShownTasks();
    tellWindows('tasks:changed');
  });
  subscribe(dir, changed, { ignore: ['**/*/**'] }).catch((e) => errors.record('watch tasks list', e));
  watchShownTasks();
}
const taskWatches = new Map();
function endTaskWatch(folder) {
  taskWatches.get(folder)?.then(unsubscribe);
  taskWatches.delete(folder);
}
function watchShownTasks() {
  const wanted = new Set(shown().filter((f) => fs.existsSync(f)));
  for (const folder of taskWatches.keys()) if (!wanted.has(folder)) endTaskWatch(folder);
  for (const folder of wanted) {
    if (taskWatches.has(folder)) continue;
    const told = gather(folder, (paths) => {
      const removed = paths.includes('');
      if (removed) endTaskWatch(folder);
      if (removed || paths.some((p) => ASKS_OR_SAYS.test(p))) tellWindows('tasks:changed');
    });
    taskWatches.set(folder, subscribe(folder, told, { ignore: GROUP_IGNORE }).catch((e) => { taskWatches.delete(folder); errors.record('watch a task', e); }));
  }
}

function terminalChanged(name, status) {
  tellWindows('terminals:changed', { name, status });
  if (status !== 'working') for (const ctx of windows.values()) if (name.startsWith(`${ctx.issue}-`)) wake(ctx);
}

function chatSaid({ folder, item }) {
  const from = realFolder(folder);
  for (const ctx of windows.values()) if (!ctx.resting && !ctx.win.webContents.isDestroyed() && realFolder(ctx.folder) === from) ctx.win.webContents.send('said', item);
}

let terminalWatch = null;
function watchTerminals() {
  if (terminalWatch) return;
  const socket = terminalWatch = watchHost(systems.terminalHostAddress(),
    (m) => (m.said ? chatSaid(m.said) : m.changed && terminalChanged(m.changed, m.status || null)),
    (e) => errors.record('terminal watch', e));
  socket.on('close', () => { if (terminalWatch === socket) terminalWatch = null; });
}

function watch(ctx) {
  const wc = ctx.win.webContents;
  let fileTimer, groupSubscription, closed = false;
  const files = new Map(), fileEvents = new Set(), gitSubs = [];
  const codeFolder = codeFolderOf(ctx.folder) || ctx.folder;
  const groupChanged = gather(ctx.folder, (paths) => {
    if (closed || wc.isDestroyed()) return;
    if (!ctx.resting) wc.send('changed', paths);
    else if (paths.some((p) => ASKS_OR_SAYS.test(p))) wake(ctx);
  });
  subscribe(ctx.folder, groupChanged, { ignore: GROUP_IGNORE })
    .then((sub) => closed ? unsubscribe(sub) : (groupSubscription = sub)).catch(() => {});
  const filesChanged = () => {
    clearTimeout(fileTimer);
    fileTimer = setTimeout(() => {
      const changed = [...fileEvents];
      fileEvents.clear();
      if (!closed && !wc.isDestroyed()) wc.send('files:changed', changed);
    }, 75);
  };

  const gitChanged = (err, events) => { if (!err && events.length) filesChanged(); };
  for (const repo of repositories(codeFolder)) {
    execFile('git', ['-C', repo, 'rev-parse', '--git-dir', '--git-common-dir'], { windowsHide: true }, (err, out) => {
      if (err || closed) return;
      for (const dir of new Set(String(out).trim().split('\n').map((d) => path.resolve(repo, d)))) {
        subscribe(dir, gitChanged, { ignore: ['objects', 'logs', 'worktrees', 'modules', 'lfs', 'hooks'] })
          .then((sub) => closed ? unsubscribe(sub) : gitSubs.push(sub)).catch(() => {});
      }
    });
  }

  const watchTree = async (dir, root) => {
    const real = await fs.promises.realpath(dir).catch(() => null);
    if (!real || closed || files.has(real)) return;
    files.set(real, null);
    const sub = await subscribe(real, (err, events) => {
      if (err || closed) return;
      for (const event of events) {
        const file = root && path.relative(root, event.path).split(path.sep).join('/');
        if (file && !file.startsWith('..')) fileEvents.add(file);
        // the Linux watcher does not follow folders made after it started: watch each new one too
        if (event.type === 'delete' && files.get(event.path)) { unsubscribe(files.get(event.path)); files.delete(event.path); }
        if (!WINDOWS && event.type === 'create' && !busyFolder.test(slashes(event.path))) {
          fs.promises.stat(event.path).then((st) => st.isDirectory() && watchTree(event.path, root)).catch(() => {});
        }
      }
      filesChanged();
    }, { ignore: TREE_IGNORE }).catch(() => null);
    if (sub && closed) unsubscribe(sub);
    else if (sub) files.set(real, sub);
  };
  fs.promises.realpath(codeFolder).then((root) => watchTree(root, root)).catch(() => {});

  ctx.watcher = {
    close: () => {
      closed = true;
      groupChanged.stop();
      clearTimeout(fileTimer);
      for (const sub of [groupSubscription, ...files.values(), ...gitSubs]) unsubscribe(sub);
      files.clear();
    },
  };
}

function killTerm(ctx, role) {
  for (const [name, p] of ctx.terms) if (role == null || name === role) { ctx.terms.delete(name); p.close(); }
}

const ASKS_OR_SAYS = /^(permissions|ask-cards)(\/|$)|^inbox\.jsonl$/;
const REST_AFTER = Number(process.env.AI_SLOTH_REST_MS) || 5 * 60_000;

async function rest(ctx) {
  if (ctx.resting || ctx.torn) return;
  do {
    await ctx.bridge.whenQuiet();
    if (ctx.resting || !await ask(ctx, 'rest')) return;
  } while (ctx.bridge.pending.size);
  ctx.resting = true;
  ctx.bridge.close();
  killTerm(ctx);
  // Its own host name, so the browser ends the process that held the page.
  ctx.win.loadURL('sloth://resting/resting.html');
}

function wake(ctx) {
  if (!ctx.resting || ctx.win.isDestroyed()) return;
  ctx.resting = false;
  ctx.bridge = new Bridge(ctx.issue, ctx.folder);
  ctx.win.loadURL('sloth://app/index.html');
}

function switchTo(ctx, folder) {
  if (ctx.torn) return !!openGroup(folder);
  const open = byFolder(folder);
  if (open && open !== ctx) { open.win.show(); open.win.focus(); return true; }
  if (open === ctx) return true;
  if (!fs.existsSync(path.join(folder, 'group.json'))) return false;
  ctx.bridge.close();
  ctx.watcher?.close();
  killTerm(ctx);
  const issue = path.basename(folder);
  Object.assign(ctx, { folder, issue, bridge: new Bridge(issue, folder), attachments: path.join(folder, 'attachments') });
  watch(ctx);
  openedTask(folder);
  ctx.win.setTitle(`${APP_TITLE} · ${issue.replace(/^(sloth|ai-plier)-/, '')}`);
  ctx.win.loadURL('sloth://app/index.html');
  return true;
}

function reopen(ctx) {
  if (ctx.win.isDestroyed()) return;
  ctx.watcher?.close();
  watch(ctx);
  if (ctx.resting) return;
  killTerm(ctx);
  ctx.bridge.close();
  ctx.bridge = new Bridge(ctx.issue, ctx.folder);
  ctx.win.webContents.reload();
}

async function changeFolder(ctx, folder) {
  const all = [...windows.values()].filter((w) => w.folder === ctx.folder);
  for (const w of all) if (!await ask(w, 'leave')) return { ok: false };
  const left = codeFolderOf(ctx.folder), r = await ctx.bridge.call('folder_change', { folder });
  if (!r.ok) return r;
  if (left) recent.add(left);
  recent.add(folder);
  for (const w of all) ask(w, 'folder').then(() => reopen(w));
  tellWindows('tasks:changed');
  return r;
}

function openGroup(folder) {
  const open = byFolder(folder);
  if (open) {
    if (open.win.isMinimized()) open.win.restore();
    open.win.show();
    open.win.focus();
    return open.win;
  }
  if (!fs.existsSync(path.join(folder, 'group.json'))) {
    dialog.showErrorBox('ai_sloth', `No session group at ${folder}.\nStart one with: ai_sloth <folder to work in>`);
    return null;
  }
  return makeWindow(folder);
}

function openToInspect(folder) {
  const win = openGroup(folder);
  if (win) inspector.turnOn(win, 'inspect');
  return win;
}

// A terminal moved to a small window shows only there, until that window closes.
function moveShell(key, from, to) {
  if (!key.startsWith('shell:')) return;
  const name = key.slice('shell:'.length);
  from?.shells.delete(name);
  to.shells.add(name);
  tellWindows('terminals:changed', { name: `${to.issue}-${name}` });
}
const showsShell = (ctx, name) => (ctx.torn ? ctx.shells.has(name) : ![...windows.values()].some((w) => w.torn && w.folder === ctx.folder && w.shells.has(name)));

function makeWindow(folder, torn = null) {
  const issue = path.basename(folder);
  const b = savedBounds(), at = torn?.at;
  const place = Number.isFinite(at?.x) && Number.isFinite(at?.y) ? { x: Math.round(at.x) - 80, y: Math.round(at.y) - 16 }
    : windows.size && b.x !== undefined ? { x: b.x + 28 * windows.size, y: b.y + 28 * windows.size } : {};
  const bridge = new Bridge(issue, folder);
  // Windows never tells the page of the first minimise when the window was created hidden.
  const shown = WINDOWS && !process.env.AI_SLOTH_HIDDEN;
  const win = new BrowserWindow({
    ...b, ...place,
    minWidth: 640, minHeight: 420, ...(torn ? { width: 720, height: 480, minWidth: 360, minHeight: 240 } : {}),
    backgroundColor: '#1a1b1e', show: shown, autoHideMenuBar: true, icon: ICON,
    titleBarStyle: 'hidden', enableLargerThanScreen: !!process.env.AI_SLOTH_HIDDEN,
    title: `${APP_TITLE} · ${issue.replace(/^(sloth|ai-plier)-/, '')}`,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false,
      backgroundThrottling: !process.env.AI_SLOTH_HIDDEN, spellcheck: false, offscreen: !!process.env.AI_SLOTH_HIDDEN },
  });
  // The page draws its own window buttons on every system.
  if (MACOS) win.setWindowButtonVisibility(false); else win.removeMenu();
  const wc = win.webContents;
  const ctx = { win, folder, issue, bridge, attachments: path.join(folder, 'attachments'), terms: new Map(), browser: torn ? null : browser.serve(folder), torn: !!torn, shells: new Set() };
  if (torn) moveShell(torn.tab.key, null, ctx);
  windows.set(wc.id, ctx);
  watch(ctx);
  if (!torn) openedTask(folder);
  wc.on('will-navigate', (e) => e.preventDefault());
  wc.on('render-process-gone', (_e, details) => {
    errors.record('render-process-gone', details);
    for (const [id, a] of asks) if (a.wc === wc) answer(id, a.what === 'leave');
  });
  wc.setWindowOpenHandler(({ url }) => { if (WEB.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  wc.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    const step = { '=': 0.5, '+': 0.5, '-': -0.5, '0': 0 }[input.key];
    if ((input.control || input.meta) && step !== undefined) { wc.setZoomLevel(step ? wc.getZoomLevel() + step : 0); e.preventDefault(); }
    else if (input.key === 'F12' && !app.isPackaged) wc.executeJavaScript(`!!document.activeElement?.closest('.monaco-editor')`).then((inFile) => inFile || wc.toggleDevTools());
  });
  win.once('ready-to-show', () => shown || process.env.AI_SLOTH_HIDDEN || win.show());
  win.on('close', (e) => {
    if (ctx.leaving) {
      if (!torn) try { fs.writeFileSync(boundsFile(), JSON.stringify(win.getNormalBounds())); } catch {}
      return;
    }
    e.preventDefault();
    const all = [ctx, ...(torn ? [] : [...windows.values()].filter((w) => w.torn && w.folder === ctx.folder))];
    (async () => {
      for (const w of all) if (!await ask(w, 'leave')) { quitting = false; return; }
      for (const w of all.reverse()) if (!w.win.isDestroyed()) { w.leaving = true; w.win.close(); }
    })();
  });
  win.on('closed', () => {
    ctx.bridge.close(); ctx.browser?.close(); ctx.watcher?.close(); killTerm(ctx); windows.delete(wc.id);
    if (ctx.shells.size) tellWindows('terminals:changed', { name: `${issue}-` });
  });
  win.loadURL(`sloth://app/index.html${torn ? `?tab=${encodeURIComponent(JSON.stringify(torn.tab))}` : ''}`);
  return win;
}

async function taskFile(issue, asked) {
  const ctx = [...windows.values()].find((w) => w.issue === issue);
  return (ctx && asked && await ctx.bridge.call('media_path', { path: asked }))?.path || null;
}
async function mediaFile(issue, asked) {
  const task = [...windows.values()].find((w) => w.issue === issue)?.folder;
  const found = asked && mediaKind(asked) && (await dropped.has(task, asked) ? asked : await taskFile(issue, asked));
  return found && mediaKind(found) ? found : null;
}

async function serve(request) {
  const url = new URL(request.url);
  const parts = decodeURIComponent(url.pathname).split('/').filter(Boolean);
  let file = null;
  if (url.host === 'resting' && parts.length === 1) file = path.join(RENDERER, path.basename(parts[0]));
  else if (url.host === 'app' && parts[0] === 'fonts' && parts.length === 2) file = FONTS.map((d) => path.join(d, path.basename(parts[1]))).find((f) => fs.existsSync(f)) ?? null;
  else if (url.host === 'app' && parts.join('/') === 'vendor/mermaid.min.js') file = MERMAID;
  else if (url.host === 'app' && parts.join('/') === 'vendor/motion.js') file = MOTION;
  else if (url.host === 'app' && parts[0] === 'copy' && parts.length === 2) file = await taskFile(parts[1], url.searchParams.get('path'));
  else if (url.host === 'app' && parts[0] === 'components' && parts.length > 1) {
    const f = path.join(RENDERER, ...parts);
    if (f.startsWith(path.join(RENDERER, 'components') + path.sep)) file = f;
  }
  else if (url.host === 'app' && parts[0] === 'vendor' && parts[1] === 'whiteboard' && parts.length > 2) {
    const f = path.join(WHITEBOARD, ...parts.slice(2));
    if (f.startsWith(WHITEBOARD + path.sep)) file = f;
  } else if (url.host === 'app' && parts[0] === 'icons' && parts.length === 2) file = path.join(RENDERER, 'icons', path.basename(parts[1]));
  else if (url.host === 'app' && parts[0] === 'monaco' && parts.length > 1) {
    const f = path.join(MONACO, ...parts.slice(1));
    if (f.startsWith(MONACO + path.sep)) file = f;
  } else if (url.host === 'app' && parts.length === 1) file = parts[0] === 'icon.png' ? ICON : path.join(RENDERER, path.basename(parts[0]));
  else if (url.host === 'att' && parts.length === 2) {
    const ctx = [...windows.values()].find((w) => w.issue === parts[0]);
    file = ctx && path.join(ctx.attachments, path.basename(parts[1]));
  } else if (url.host === 'media' && parts.length === 1) file = await mediaFile(parts[0], url.searchParams.get('path'));
  if (!file || !fs.existsSync(file)) return new Response('not found', { status: 404 });
  return net.fetch(pathToFileURL(file).toString());
}

function entry(ctx, file) {
  const name = path.basename(file);
  const size = fs.statSync(file).size;
  const kind = mediaKind(name) || 'file';
  return { path: slashes(file), name: name.replace(/^\d+-\d+-/, ''), kind, size, url: `sloth://att/${encodeURIComponent(ctx.issue)}/${encodeURIComponent(name)}` };
}

const CHECK_MAX = 1024 * 1024;
const CHECK_PY = `import json, sys
src = sys.stdin.buffer.read().decode("utf-8", "replace")
if sys.argv[1] == "python":
    import ast
    try:
        ast.parse(src)
    except SyntaxError as e:
        print(json.dumps([e.lineno, e.offset, e.end_lineno, e.end_offset, e.msg]))
else:
    try:
        import yaml
    except ImportError:
        sys.exit(3)
    try:
        for _ in yaml.compose_all(src, Loader=yaml.SafeLoader):
            pass
    except yaml.MarkedYAMLError as e:
        m = e.problem_mark or e.context_mark
        print(json.dumps([m.line + 1 if m else 1, m.column + 1 if m else 1, None, None, e.problem or e.context]))
`;
function piped(file, args, text, env) {
  return new Promise((resolve) => {
    const p = spawn(file, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, env: { ...systems.systemVars(), ...env }, cwd: os.tmpdir() }), out = [], err = [];
    const stop = setTimeout(() => p.kill('SIGKILL'), 2000);
    p.stdout.on('data', (d) => out.push(d));
    p.stderr.on('data', (d) => err.push(d));
    p.on('error', () => { clearTimeout(stop); resolve(null); });
    p.on('close', (code, signal) => { clearTimeout(stop); resolve(signal ? null : { code, out: Buffer.concat(out).toString(), err: Buffer.concat(err).toString() }); });
    p.stdin.on('error', () => {});
    p.stdin.end(text);
  });
}
async function pyCheck(kind, text, source) {
  const r = await piped(PYTHON, ['-I', '-c', CHECK_PY, kind], text, { PATH: process.env.PATH });
  if (r?.code === 3) return { markers: [], skipped: 'YAML is not checked: the app\'s python has no PyYAML.' };
  try {
    const [line, col, endLine, endCol, message] = JSON.parse(r.out);
    return { markers: [{ line, col, endLine, endCol, message, source }] };
  } catch { return { markers: [] }; }
}
function v8Error(err) {
  const at = /^\[stdin\]:(\d+)\n.*\n( *)(\^*)/m.exec(err), said = /^SyntaxError: (.*)$/m.exec(err);
  return at && said && { line: +at[1], col: at[2].length + 1, endLine: +at[1], endCol: at[3] ? at[2].length + 1 + at[3].length : null, message: said[1], source: 'javascript' };
}
const CHECKS = {
  python: (text) => pyCheck('python', text, 'python'),
  yaml: (text) => pyCheck('yaml', text, 'yaml'),
  shell: async (text) => {
    const bash = systems.bashProgram();
    if (!bash) return { markers: [], skipped: 'Shell files are not checked: Git for Windows is not installed.' };
    const r = await piped(bash, ['--norc', '--noprofile', '-n'], text, { PATH: process.env.PATH, LC_ALL: 'C' });
    const m = /^(?:\S.*?)?bash(?:\.exe)?: line (\d+): (.*)$/m.exec(r?.err || '');
    if (!m) return { markers: [] };
    const opened = / command on line (\d+)$/.exec(m[2]);
    return { markers: [{ line: +(opened?.[1] || m[1]), message: m[2], source: 'bash -n' }] };
  },
  javascript: async (text) => {
    const errs = [];
    for (const type of ['module', 'commonjs']) {
      const r = await piped(process.execPath, ['--check', `--input-type=${type}`], text, { ELECTRON_RUN_AS_NODE: '1' });
      if (!r || r.code === 0) return { markers: [] };
      errs.push(v8Error(WINDOWS ? r.err.replaceAll('\r\n', '\n') : r.err));
    }
    const far = errs.filter(Boolean).sort((a, b) => b.line - a.line || b.col - a.col)[0];
    return { markers: far ? [far] : [] };
  },
};

let serial = 0;
function target(ctx, name) {
  fs.mkdirSync(ctx.attachments, { recursive: true });
  const safe = path.basename(String(name || 'file')).replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[-.]+/, '').slice(-80) || 'file';
  return path.join(ctx.attachments, `${Date.now()}-${++serial}-${safe}`);
}

function handlers() {
  const handle = (name, fn) => ipcMain.handle(name, (e, ...args) => (windows.has(e.sender.id) ? fn(e, ...args) : { ok: false, status: 'This window is no longer open.' }));
  handle('info', (e) => {
    const { folder, issue } = ctxOf(e);
    return { folder: slashes(folder), issue, home: slashes(HOME), app: APP_TITLE, id: e.sender.id, restAfter: REST_AFTER };
  });
  ipcMain.on('rest', (e) => { const ctx = ctxOf(e); if (ctx) rest(ctx); });
  ipcMain.on('wake', (e) => { const ctx = ctxOf(e); if (ctx) wake(ctx); });
  handle('bridge', async (e, cmd, args) => {
    const ctx = ctxOf(e);
    if (!ctx || !COMMANDS.has(cmd)) return { error: `unknown request: ${cmd}` };
    if (cmd === 'restart_all') return restartAll();
    if (LINT_PICKS[cmd] && !args.file) {
      const file = (await dialog.showOpenDialog(ctx.win, { title: LINT_PICKS[cmd], properties: ['openFile'] })).filePaths[0];
      if (!file) return { ok: false, status: 'No file was chosen.' };
      if (cmd === 'lint_rule_add') return { ok: true, file };
      args = { ...args, file };
    }
    if (SETUP_PICKS[cmd]) {
      const file = await setupFile(ctx.win, cmd);
      if (!file) return { ok: false };
      args = { ...args, file };
    }
    if (cmd === 'skill_import_folder') {
      const folder = process.env.AI_SLOTH_PICK || (await dialog.showOpenDialog(ctx.win, { title: 'A skill folder, or a folder of skill folders', properties: ['openDirectory'] })).filePaths[0];
      if (!folder) return { ok: false };
      args = { folder };
    }
    if (cmd === 'send' || (cmd === 'pad_add' && args.files)) {
      const paths = (args.files || []).flatMap((f) => [f.path, ...(f.frames || [])]);
      if (!paths.every((p) => typeof p === 'string' && inside(ctx.attachments, p))) return { ok: false, status: `Not ${cmd === 'send' ? 'sent' : 'saved'}: an attachment is not in this group's folder.` };
      args = { ...args, files: (args.files || []).map(({ path: p, name, kind, frames }) => ({ path: p, name, kind, frames: frames || [] })) };
    }
    // The first session starts the terminal host, which was not there to listen to when the window opened.
    return ctx.bridge.call(cmd, args).finally(() => READS.has(cmd) || watchTerminals());
  });
  ipcMain.on('renderer:error', (_e, detail) => errors.record('window', detail));
  handle('tab:window', (e, tab, at) => !!(tab && typeof tab === 'object' && typeof tab.key === 'string' && makeWindow(ctxOf(e).folder, { tab, at })));
  handle('tab:take', async (e, from, gid, key) => {
    const src = windows.get(from), ctx = ctxOf(e);
    const given = !!src && src !== ctx && src.folder === ctx.folder && !src.win.isDestroyed() && await ask(src, 'give', gid, key) === true;
    if (given) moveShell(key, src, ctx);
    return given;
  });
  ipcMain.on('answer', (_e, id, value) => answer(id, value));
  handle('dropped:open', async (e, src) => {
    const ctx = ctxOf(e);
    try {
      const real = await fs.promises.realpath(src), folder = codeFolderOf(ctx.folder), root = folder && await fs.promises.realpath(folder);
      if (!(await fs.promises.stat(real)).isFile()) return { error: `${path.basename(src)} is a folder: drop it on Files to copy it there` };
      if (root && inside(root, real)) return { inside: slashes(path.relative(root, real)) };
      dropped.add(ctx.folder, slashes(real));
      return { path: slashes(real) };
    } catch (err) { return { error: `could not open ${path.basename(String(src))}: ${err.code || err.message}` }; }
  });
  handle('dropped:read', async (e, file, args) => (await dropped.has(ctxOf(e).folder, file) ? ctxOf(e).bridge.call('dropped_read', { ...args, path: file }) : null));
  handle('dropped:save', async (e, file, args) => (await dropped.has(ctxOf(e).folder, file) ? ctxOf(e).bridge.call('dropped_save', { ...args, path: file }) : null));
  handle('dropped:copy', (e, source, into, replace) => ctxOf(e).bridge.call('files_copy_in', { source, into, replace }));
  handle('attach:path', async (e, src) => {
    const ctx = ctxOf(e);
    try {
      if (!(await fs.promises.stat(src)).isFile()) return { error: `${path.basename(src)} is not a file` };
      const to = target(ctx, path.basename(src));
      await fs.promises.copyFile(src, to);
      return entry(ctx, to);
    } catch (err) { return { error: `could not attach ${path.basename(String(src))}: ${err.code || err.message}` }; }
  });
  handle('attach:bytes', async (e, name, bytes) => {
    const ctx = ctxOf(e);
    try {
      const to = target(ctx, name);
      await fs.promises.writeFile(to, Buffer.from(bytes));
      return entry(ctx, to);
    } catch (err) { return { error: `could not save ${name}: ${err.code || err.message}` }; }
  });
  handle('attach:remove', async (e, file) => {
    const ctx = ctxOf(e);
    if (inside(ctx.attachments, file)) await fs.promises.rm(file, { force: true });
  });
  handle('clipboard:image', async (e) => {
    const ctx = ctxOf(e);
    for (const item of await clipboard.read().catch(() => [])) {
      const type = item.types.find((t) => /^image\/(png|jpeg|gif|webp|bmp)$/.test(t));
      if (!type) continue;
      const to = target(ctx, `pasted.${type.slice(6).replace('jpeg', 'jpg')}`);
      await fs.promises.writeFile(to, Buffer.from(await (await item.getType(type)).arrayBuffer()));
      return entry(ctx, to);
    }
    return null;
  });
  handle('open', async (e, link) => {
    const ctx = ctxOf(e);
    link = String(link || '').trim();
    if (WEB.test(link)) return shell.openExternal(link.split(/\s/)[0]).then(() => true, () => false);
    try {
      const named = link.startsWith('file://') ? fileURLToPath(`file://${new URL(link).pathname}`) : link;
      const file = await fs.promises.realpath(path.resolve(ctx.folder, named));
      if (!inside(await fs.promises.realpath(ctx.folder), file)) return null;
      if (OPENABLE.test(file)) return !(await shell.openPath(file));
      shell.showItemInFolder(file);
      return true;
    } catch { return null; }
  });
  const taskRepo = async (ctx, repo) => ((await ctx.bridge.call('scm', {})).repos || []).some((x) => x.repo === repo);
  handle('reveal', async (e, repo, file) => {
    const full = path.resolve(String(repo), String(file));
    return await taskRepo(ctxOf(e), repo) && inside(repo, full) ? shell.showItemInFolder(full) : null;
  });
  handle('copy', (e, text) => clipboard.writeText(String(text)));
  handle('syntax:check', (e, lang, text) => (typeof text === 'string' && text.length <= CHECK_MAX && Object.hasOwn(CHECKS, lang) ? CHECKS[lang](text) : { markers: [] }));
  handle('secrets:list', (e) => secrets.list(ctxOf(e)));
  handle('secrets:save', (e, name, value, shared) => secrets.save(ctxOf(e), name, value, shared));
  handle('secrets:remove', (e, name, shared) => secrets.remove(ctxOf(e), name, shared));
  handle('sessions:away', async (e) => {
    const ctx = ctxOf(e), held = ctx ? stoppedIn(ctx.folder) : [], away = [], group = ctx && groupOf(ctx.folder);
    if (!ctx || ctx.torn) return { away };
    for (const role of sessionsIn(ctx.folder).filter((r) => group?.sessions?.[r] && !held.includes(r))) {
      if (!(await hc('get', `${ctx.issue}-${role}`)).ok) away.push(role);
    }
    return { away };
  });
  handle('session:restart', async (e, role, model, effort) => {
    const ctx = ctxOf(e);
    if (!ctx || !sessionsIn(ctx.folder).includes(role) || (model != null && !/^(fable|opus|sonnet|haiku|claude-[a-z0-9-]{1,60}(\[1m\])?)$/.test(model))
      || (effort != null && !['low', 'medium', 'high', 'xhigh', 'max'].includes(effort))) {
      return { ok: false, status: 'Not restarted: this window does not know that session, model or effort.' };
    }
    await hc('kill', `${ctx.issue}-${role}`);
    const env = { ...(model && { [`CLAUDE_GROUP_MODEL_${role.toUpperCase()}`]: model }), ...(effort && { [`CLAUDE_GROUP_EFFORT_${role.toUpperCase()}`]: effort }) };
    const r = await cli(ctx, ['resume', ctx.issue, role], null, 60000, env);
    if (r.ok) markStopped(ctx.folder, [role], false);
    const on = [model, effort && `${effort} effort`].filter(Boolean).join(', ');
    return r.ok ? { ok: true, status: `The ${role} was restarted${on ? ` on ${on}` : ''}. It keeps its history.` } : { ok: false, status: `Not restarted: ${r.said}` };
  });
  const run = (file, args, env = {}, input = null, timeout = 180000) => new Promise((resolve) => {
    const p = execFile(file, args, { env: { ...process.env, ...env }, timeout, windowsHide: true, maxBuffer: 16 * 1024 * 1024 },
      (err, out, errOut) => resolve({ ok: !err, said: String(errOut || err?.message || out || '').trim().split('\n').pop(), out: String(out || '').trim().split('\n').pop() }));
    if (input != null) { p.stdin.on('error', () => {}); p.stdin.end(input); }
  });
  const hc = (...args) => run(HC, [...HC_ARGS, ...args]);
  const rootOf = (ctx) => path.dirname(ctx.folder);
  const cli = (ctx, args, input, timeout, env = {}) => {
    const [program, ...first] = systems.appCommand(PYTHON, __dirname);
    return run(program, [...first, ...args], { AI_SLOTH_NO_WINDOW: '1', SHARED_SPACE_ROOT: rootOf(ctx), ...env }, input, timeout).finally(watchTerminals);
  };
  const restartAll = async () => {
    for (const ctx of windows.values()) {
      if (ctx.torn) continue;
      for (const role of sessionsIn(ctx.folder)) {
        if ((await hc('kill', `${ctx.issue}-${role}`)).ok) await cli(ctx, ['resume', ctx.issue, role], null, 60000);
      }
    }
    setImmediate(() => { app.relaunch(); app.exit(0); });
    return { ok: true, status: 'Restarting ai_sloth; running sessions come back with their history.' };
  };
  const groupOf = (f) => { try { return JSON.parse(fs.readFileSync(path.join(f, 'group.json'), 'utf8')); } catch { return null; } };
  const taskFolder = (ctx, issue) => {
    const name = path.basename(String(issue || '')), folder = path.join(rootOf(ctx), name);
    return /^sloth-./.test(name) && groupOf(folder)?.front === 'ai_sloth' ? folder : null;
  };
  const named = (f) => groupOf(f)?.task_title || groupOf(f)?.name || path.basename(f).replace(/^sloth-/, '');
  handle('tasks:list', async (e) => {
    const ctx = ctxOf(e), r = await ctx.bridge.call('tasks'), listed = shown();
    return { error: r.error, tasks: (r.tasks || []).map((t) => {
      const folder = path.resolve(t.folder), current = folder === ctx.folder;
      return { ...t, current, shown: current || listed.includes(folder) };
    }) };
  });
  handle('tasks:switch', (e, issue) => {
    const ctx = ctxOf(e), f = taskFolder(ctx, issue), was = ctx.folder;
    return f ? { ok: switchTo(ctx, f), reloads: ctx.folder !== was } : { ok: false, status: 'There is no such task.' };
  });
  handle('tasks:show', (e, issue, on) => {
    const f = taskFolder(ctxOf(e), issue);
    if (f) setShown(f, !!on);
    return { ok: !!f };
  });
  handle('tasks:pick', async (e) => {
    if (process.env.AI_SLOTH_PICK) return process.env.AI_SLOTH_PICK;
    const r = await dialog.showOpenDialog(ctxOf(e).win, { title: 'Choose the folder to work in', properties: ['openDirectory'] });
    return r.canceled ? null : slashes(r.filePaths[0]);
  });
  handle('folders:recent', () => recent.list().map(slashes));
  handle('folders:forget', (_e, folder) => recent.forget(path.resolve(String(folder))));
  handle('folders:open', (e, folder) => changeFolder(ctxOf(e), path.resolve(String(folder))));
  handle('tasks:new', async (e, folder, name, preset, parked) => {
    const ctx = ctxOf(e);
    folder = String(folder || '');
    name = String(name || '').trim();
    if (name.length > 300) return { ok: false, status: 'Not started: a name is 300 characters at most.' };
    if (preset != null && !/^[a-z][a-z0-9-]{0,23}$/.test(String(preset))) return { ok: false, status: 'Not started: that is not a preset\'s name.' };
    if (!path.isAbsolute(folder) || !fs.statSync(folder, { throwIfNoEntry: false })?.isDirectory()) return { ok: false, status: 'Not started: choose a folder that exists.' };
    const before = new Set(fs.readdirSync(rootOf(ctx)));
    const r = await cli(ctx, ['start', folder, '--name', name, ...(preset ? ['--preset', String(preset)] : [])]);
    if (!r.ok) return { ok: false, status: `Not started: ${r.said}` };
    const made = fs.readdirSync(rootOf(ctx)).filter((n) => !before.has(n)).map((n) => taskFolder(ctx, n)).find(Boolean);
    if (!made) return { ok: false, status: 'The task was started, but this window could not find it. Look in the list.' };
    if (parked) await ctx.bridge.call('parked_decide', { n: parked.n, text: parked.text, how: 'task' });
    return { ok: switchTo(ctx, made) };
  });
  for (const [what, done] of [['stop', 'Stopped. Everything is kept; resume brings it back.'], ['resume', 'Resumed, with its history.']]) {
    handle(`tasks:${what}`, async (e, issue) => {
      const ctx = ctxOf(e), f = taskFolder(ctx, issue);
      if (!f) return { ok: false, status: 'There is no such task.' };
      const r = await cli(ctx, [what, path.basename(f)]);
      if (r.ok) markStopped(f, sessionsIn(f), what === 'stop');
      return r.ok ? { ok: true, status: `${named(f)}: ${done}` } : { ok: false, status: `${named(f)}: not done. ${r.said}` };
    });
  }
  handle('tasks:remove', async (e, issue) => {
    const ctx = ctxOf(e), f = taskFolder(ctx, issue);
    if (!f) return { ok: false, status: 'There is no such task.' };
    if (byFolder(f)) return { ok: false, status: `${named(f)} is open in a window. Switch to another task first.` };
    await cli(ctx, ['stop', path.basename(f)]);
    for (const role of sessionsIn(f)) await hc('rm', `${path.basename(f)}-${role}`);
    for (const t of await shellsOf(path.basename(f)) || []) await hc('rm', t.name);
    const cwd = groupOf(f)?.cwd?.coordinator || 'it worked in', name = named(f);
    await secrets.removeTask({ folder: f });
    await fs.promises.rm(f, { recursive: true, force: true });
    setShown(f, false);
    return { ok: true, status: `Removed ${name}. The folder ${cwd} is as it was.` };
  });
  const shellsOf = async (issue) => {
    let list = null;
    try { list = JSON.parse((await hc('ls', '--all', '--label', `shell=${issue}`)).out).terminals; } catch {}
    return Array.isArray(list) ? list.filter((t) => String(t.name).startsWith(`${issue}-`) && SHELL.test(t.name.slice(issue.length + 1))) : null;
  };
  handle('shell:list', async (e) => {
    const ctx = ctxOf(e), all = await shellsOf(ctx.issue);
    watchTerminals();
    if (!all) return null;
    for (const t of all.filter((x) => x.state !== 'live')) {
      await hc('rm', t.name);
      ctx.bridge.call('terminal_record', { name: t.name.slice(ctx.issue.length + 1), event: 'exited' });
    }
    const live = all.filter((t) => t.state === 'live').map((t) => t.name.slice(ctx.issue.length + 1));
    return { live, here: live.filter((name) => showsShell(ctx, name)) };
  });
  handle('shell:new', async (e, folder) => {
    const ctx = ctxOf(e), name = SHELL_PREFIX + randomUUID();
    if (folder != null && !await taskRepo(ctx, folder)) return { ok: false, status: 'that folder is not one of the task\'s repositories.' };
    const cwd = folder ?? (groupOf(ctx.folder)?.cwd?.coordinator || ctx.folder);
    const r = await hc('run', '--bg', '--no-parent', '--name', `${ctx.issue}-${name}`, '--label', `shell=${ctx.issue}`, '--cwd', cwd, systems.defaultShell());
    if (r.ok) { ctx.shells.add(name); ctx.bridge.call('terminal_record', { name, event: 'opened', cwd }); }
    return r.ok ? { ok: true, name } : { ok: false, status: r.said };
  });
  handle('shell:close', async (e, name) => {
    const ctx = ctxOf(e);
    if (!SHELL.test(String(name))) return { ok: false, status: 'There is no such terminal.' };
    killTerm(ctx, name);
    await hc('rm', `${ctx.issue}-${name}`);
    ctx.bridge.call('terminal_record', { name, event: 'closed' });
    return { ok: true };
  });
  handle('term:open', async (e, role, cols, rows) => {
    const ctx = ctxOf(e), wc = e.sender;
    killTerm(ctx, role);
    if (!sessionsIn(ctx.folder).includes(role) && !SHELL.test(String(role))) return { ok: false };
    const size = Number.isInteger(cols) && Number.isInteger(rows) ? { cols: Math.max(2, cols), rows: Math.max(2, rows) } : { cols: 80, rows: 24 };
    return new Promise((resolve) => {
      const socket = nodeNet.createConnection(systems.terminalHostAddress());
      const p = { socket, pending: 0, output: '', batch: null, ready: false, close: () => socket.destroy(),
        write: (data) => p.ready && socket.write(`${JSON.stringify({ i: String(data) })}\n`),
        resize: (c, r) => p.ready && socket.write(`${JSON.stringify({ r: [c, r] })}\n`),
        ack: (count) => { p.pending = Math.max(0, p.pending - count); if (p.pending <= 5000) socket.resume(); },
      };
      ctx.terms.set(role, p);
      let buffer = '';
      const finish = (ok) => { if (!p.ready) { p.ready = ok; resolve({ ok }); } };
      const flush = () => {
        p.batch = null;
        const bytes = p.output;
        p.output = '';
        if (!bytes || ctx.terms.get(role) !== p || wc.isDestroyed()) return;
        p.pending += bytes.length;
        wc.send('term:data', role, bytes, Date.now(), bytes.length);
        if (p.pending > 100000) socket.pause();
      };
      socket.setEncoding('utf8');
      socket.on('connect', () => socket.write(`${JSON.stringify({ cmd: 'attach', name: `${ctx.issue}-${role}`, history: 5000, ...size })}\n`));
      socket.on('data', (chunk) => {
        buffer += chunk;
        let end;
        while ((end = buffer.indexOf('\n')) >= 0) {
          let frame;
          try { frame = JSON.parse(buffer.slice(0, end)); } catch { buffer = buffer.slice(end + 1); continue; }
          buffer = buffer.slice(end + 1);
          if (!p.ready) { finish(frame.ok === true); if (!frame.ok) { socket.destroy(); return; } continue; }
          if (typeof frame.o === 'string') { p.output += frame.o; if (!p.batch) p.batch = setTimeout(flush, 5); }
          else if (typeof frame.x === 'number') {
            clearTimeout(p.batch); flush(); ctx.terms.delete(role); if (!wc.isDestroyed()) wc.send('term:end', role);
            if (SHELL.test(role)) ctx.bridge.call('terminal_record', { name: role, event: 'exited' });
          }
        }
      });
      socket.on('error', () => { finish(false); });
      socket.on('close', () => { finish(false); clearTimeout(p.batch); if (ctx.terms.get(role) === p) { ctx.terms.delete(role); if (p.ready && !wc.isDestroyed()) wc.send('term:end', role); } });
    });
  });
  ipcMain.on('term:input', (e, role, data) => ctxOf(e)?.terms.get(role)?.write(data));
  ipcMain.on('win', (e, what) => {
    const w = BrowserWindow.fromWebContents(e.sender);
    if (!w) return;
    if (what === 'min') w.minimize();
    else if (what === 'max') { if (w.isMaximized()) w.unmaximize(); else w.maximize(); }
    else if (what === 'close') w.close();
    else if (what === 'top') w.setAlwaysOnTop(!w.isAlwaysOnTop());
  });
  ipcMain.on('term:size', (e, role, cols, rows) => {
    const t = ctxOf(e)?.terms.get(role);
    if (t && Number.isInteger(cols) && Number.isInteger(rows)) { try { t.resize(Math.max(2, cols), Math.max(2, rows)); } catch {} }
  });
  ipcMain.on('term:ack', (e, role, count) => {
    const t = ctxOf(e)?.terms.get(role);
    if (t && Number.isInteger(count) && count > 0) t.ack(count);
  });
  ipcMain.on('perf:terminal', (_e, delay) => {
    if (Number.isFinite(delay) && delay >= 0) perf.record('terminal_output_delay_ms', Math.round(delay));
  });
  handle('term:close', (e, role) => { const ctx = ctxOf(e); if (ctx) killTerm(ctx, role); });
  handle('notify', (e, title, body, buttons, id) => {
    const ctx = ctxOf(e);
    const inUse = ctx && [...windows.values()].some((w) => w.folder === ctx.folder && w.win.isFocused());
    if (!ctx || ctx.torn || inUse || process.env.AI_SLOTH_HIDDEN) return;
    if (!ctx.flashing) {
      ctx.flashing = true;
      ctx.win.flashFrame(true);
      ctx.win.once('focus', () => { ctx.flashing = false; ctx.win.flashFrame(false); });
    }
    if (!Notification.isSupported()) return;
    const actions = (Array.isArray(buttons) ? buttons : []).slice(0, 2).map((text) => ({ type: 'button', text: String(text) }));
    const n = new Notification({ title: String(title), body: String(body || ''), icon: ICON, actions });
    const pick = (index) => {
      if (ctx.win.isDestroyed()) return;
      ctx.win.show();
      ctx.win.focus();
      ctx.win.webContents.send('notify:pick', id, index);
    };
    n.on('click', () => pick(null));
    n.on('action', (_e, index) => pick(index));
    n.show();
  });
}

const first = groupOf(process.argv), inspecting = process.argv.includes(inspector.FLAG);
if (!app.requestSingleInstanceLock({ group: first, inspecting })) app.quit();
else {
  app.on('second-instance', (e, argv, cwd, data) => data?.group && (data.inspecting ? openToInspect : openGroup)(data.group));
  app.on('before-quit', () => { quitting = true; });
  app.on('window-all-closed', () => { if (!MACOS || quitting) app.quit(); });
  let watchesEnded = false;
  app.on('will-quit', (e) => {
    if (!watchesEnded) {
      e.preventDefault();
      return void unsubscribeAll().finally(() => { watchesEnded = true; app.quit(); });
    }
    if (!HC_ARGS.length) return;
    try { require('node:child_process').execFileSync(HC, [...HC_ARGS, 'shutdown'], { timeout: 5000, stdio: 'ignore', windowsHide: true }); } catch {}
  });
  app.whenReady().then(() => {
    protocol.handle('sloth', serve);
    handlers();
    desktopEntry();
    if (MACOS) macMenu();
    watchTasksList();
    const group = first || lastTask() || startIn(dialog.showOpenDialogSync({ title: `${APP_TITLE}: choose the folder to work in`, properties: ['openDirectory'] })?.[0]);
    if (!group) {
      dialog.showErrorBox(APP_NAME, `No task started. Start one with the folder to work in:\n\n  ${APP_NAME} <folder>     (or: cd <folder>, then ${APP_NAME})`);
      return app.quit();
    }
    if (!(inspecting ? openToInspect : openGroup)(group)) return app.quit();
    app.on('activate', () => { if (!windows.size) openGroup(lastTask() || group); });
  });
}

module.exports = { windows };
