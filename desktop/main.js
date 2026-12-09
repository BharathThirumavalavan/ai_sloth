const { app, BrowserWindow, ipcMain, protocol, net, shell, dialog, Notification, clipboard } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const readline = require('node:readline');
const nodeNet = require('node:net');
const { spawn, execFile } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const { randomUUID } = require('node:crypto');
const { ptySocket, watchHost } = require('./ptyhost');

if (process.argv.includes('--pty-host')) {
  app.disableHardwareAcceleration();
  return void require('./ptyhost').serve();
}
const ParcelWatcher = require('@parcel/watcher');
const { gather, GROUP_IGNORE } = require('./changes');
const perf = require('./perf');
const errors = require('./errors');
const browser = require('./browser');

process.on('uncaughtException', (error) => { errors.record('uncaughtException', error); app.exit(1); });
process.on('unhandledRejection', (reason) => errors.record('unhandledRejection', reason));
app.on('child-process-gone', (_event, details) => errors.record('child-process-gone', details));
if (app.isPackaged) process.env.AI_SLOTH_ELECTRON ||= process.env.APPIMAGE || process.execPath;
const cliArgs = process.argv.slice(1).filter((a) => !/^--(no-sandbox|remote-debugging-port=\d+|ozone-platform=[a-z]+)$/.test(a));
if (app.isPackaged && cliArgs.length && !cliArgs.some((a) => a.startsWith('--group='))) {
  const r = require('node:child_process').spawnSync('bash', [path.join(__dirname, 'ai_sloth'), ...cliArgs], { stdio: 'inherit' });
  process.exit(r.status ?? 1);
}

function loginShellEnv() {
  try {
    const out = require('node:child_process').execFileSync(process.env.SHELL || '/bin/bash', ['-ilc', 'printf "\\0sloth-env\\0"; command env -0'],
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
const FONTS = [...['jetbrains-mono', 'quicksand'].map((f) => path.join(__dirname, 'node_modules/@fontsource', f, 'files')),
  path.join(__dirname, 'node_modules/@material-symbols/font-400')];
const WHITEBOARD = path.join(RENDERER, 'vendor/whiteboard');
const MONACO = path.join(__dirname, 'monaco');
const MOTION = path.join(__dirname, 'node_modules/motion/dist/motion.js');
const MERMAID = path.join(__dirname, 'node_modules/mermaid/dist/mermaid.min.js');
const ROOT = path.join(__dirname, '..');
const SKILL = process.env.CLAUDE_GROUP_SKILL || path.join(ROOT, 'skill');
const PYTHON = process.env.AI_SLOTH_PY || [path.join(ROOT, 'python/bin/python3'), path.join(ROOT, '.venv/bin/python')].find((p) => fs.existsSync(p)) || path.join(ROOT, 'python/bin/python3');
const secrets = require('./secret_store')(PYTHON);
const HC = process.env.HC || path.join(SKILL, 'scripts/hc');
const WEB = /^https?:\/\//i;
const LINT_PICKS = { lint_choose_file: 'Your lint rules file', lint_rule_add: 'A lint rule to add (one .js file)' };
const COMMANDS = new Set(['taskdocs_list', 'taskdoc_read', 'taskdoc_add', 'taskdoc_save', 'files_exist', 'comments_list', 'comment_add', 'comment_do', 'review_submit', 'whiteboard_load', 'whiteboard_save', 'state', 'team', 'peek', 'diff', 'send', 'answer', 'card_answer', 'permission_answer', 'answer_question', 'pad_add', 'pad_remove', 'pad_edit', 'notepads_list', 'notepad_read', 'notepad_write', 'notepad_new', 'notepad_remove', 'notepad_rename', 'taskdoc_rename', 'taskdoc_remove', 'notepad_check', 'rules_show', 'lint_repo', 'skills_list', 'skill_read', 'skill_save', 'skill_new', 'skill_remove', 'skill_usage', 'import_list', 'import_run', 'restart_all', 'help_pages', 'lint_settings', 'lint_builtin_switch', 'lint_choose_file', 'lint_convert', 'lint_rule_add', 'lint_plugin_add', 'lint_rule_switch', 'lint_rule_remove', 'lint_ignores', 'lint_ignore_remove', 'files_list', 'files_paths', 'files_read', 'files_write', 'files_new', 'files_move', 'files_delete', 'doc_read', 'search', 'replace', 'scm', 'commit_files', 'scm_pull', 'scm_sync', 'scm_fetch', 'scm_remotes', 'scm_push', 'scm_commit', 'scm_undo_commit', 'scm_rebase_abort', 'scm_merge_abort', 'scm_branches', 'scm_checkout', 'scm_rename_branch', 'scm_delete_branch', 'scm_delete_remote_branch', 'scm_merge', 'scm_rebase', 'scm_remote_add', 'scm_remote_remove', 'scm_tag', 'scm_tag_delete', 'scm_push_tags', 'scm_stashes', 'scm_stash', 'scm_stash_do', 'scm_stash_clear', 'scm_stash_files', 'scm_worktrees', 'scm_worktree_add', 'scm_worktree_remove', 'scm_stage', 'scm_unstage', 'scm_discard', 'scm_ignore', 'scm_stage_block', 'settings_get', 'settings_check', 'settings_card', 'settings_do', 'steps_list', 'step_edit', 'progress_list', 'step_flow', 'step_start', 'step_back', 'step_glance', 'build_check', 'publish_card', 'publish_run', 'ask_cards', 'ask_answer', 'address_read', 'words_list', 'word_do', 'words_in', 'decisions_list', 'learnings_list', 'learning_do', 'secrets_status', 'board', 'qa_forward', 'helper_new', 'helper_end', 'helper_rename']);
const READS = new Set(['state', 'team', 'peek', 'tasks', 'comments_list', 'taskdocs_list']), READ_MS = 30000;
const ICON = path.join(__dirname, 'icon.png');
const OPENABLE = /\.(md|txt|log|json|jsonl|csv|diff|patch|html?|pdf|png|jpe?g|gif|webp|bmp|mp4|m4v|mov|webm|mkv|avi|ogv)$/i;
const KINDS = { image: /\.(png|jpe?g|gif|webp|bmp|svg|avif|heic)$/i, video: /\.(mp4|m4v|mov|webm|mkv|avi|ogv)$/i };

const APP_NAME = /^[a-z][a-z0-9_]{0,31}$/.test(process.env.AI_SLOTH_APP_NAME || '') ? process.env.AI_SLOTH_APP_NAME : 'ai_sloth';
app.setName(APP_NAME);
app.setDesktopName?.(`${APP_NAME}.desktop`);
if (process.env.AI_SLOTH_USER_DATA) app.setPath('userData', process.env.AI_SLOTH_USER_DATA);
app.commandLine.appendSwitch('disable-features', 'IntensiveWakeUpThrottling');
protocol.registerSchemesAsPrivileged([{ scheme: 'sloth', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);

const rolesIn = (folder) => {
  try {
    const r = JSON.parse(fs.readFileSync(path.join(folder, 'group.json'), 'utf8')).roles;
    if (Array.isArray(r) && r.length && r.every((x) => typeof x === 'string' && /^[a-z][a-z0-9]{0,10}$/.test(x))) return r;
  } catch {}
  return ['coordinator', 'builder', 'tester'];
};
const helperIn = (folder, name) => { try { return JSON.parse(fs.readFileSync(path.join(folder, 'group.json'), 'utf8')).agents?.[name]?.helper === true; } catch { return false; } };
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
  require('node:child_process').spawnSync('bash', [path.join(__dirname, 'ai_sloth'), 'start', folder], { stdio: 'inherit', env: { ...process.env, AI_SLOTH_NO_WINDOW: '1' } });
  return lastTask();
}

class Bridge {
  constructor(issue, folder) {
    Object.assign(this, { issue, folder, pending: new Map(), n: 0, closed: false, restarts: 0 });
    this.start();
  }

  start() {
    this.proc = spawn(PYTHON, [path.join(__dirname, 'bridge.py'), this.issue, this.folder],
      { stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, AI_SLOTH_BACKUPS: path.join(app.getPath('userData'), 'backups') } });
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
      const id = ++this.n;
      this.pending.set(id, resolve);
      if (READS.has(cmd)) setTimeout(() => this.pending.delete(id) && resolve({ error: `the bridge did not answer in ${READ_MS / 1000} s` }), READ_MS);
      this.proc.stdin.write(`${JSON.stringify({ id, cmd, args })}\n`, (e) => e && this.pending.delete(id) && resolve({ error: e.message }));
    });
  }

  close() {
    this.closed = true;
    this.proc.kill();
  }
}

const windows = new Map();
const byFolder = (folder) => [...windows.values()].find((w) => w.folder === folder);
const ctxOf = (event) => windows.get(event.sender.id);
const inside = (dir, p) => path.resolve(p).startsWith(dir + path.sep);

function desktopEntry() {
  if (process.env.AI_SLOTH_USER_DATA) return;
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

const tellWindows = (channel, ...args) => { for (const w of windows.values()) if (!w.win.webContents.isDestroyed()) w.win.webContents.send(channel, ...args); };
function watchTasksList() {
  const dir = path.dirname(shownFile());
  const changed = gather(dir, (paths) => paths.includes('tasks.json') && tellWindows('tasks:changed'));
  ParcelWatcher.subscribe(dir, changed, { ignore: ['**/*/**'] }).catch((e) => errors.record('watch tasks list', e));
}

let terminalWatch = null;
function watchTerminals() {
  if (terminalWatch) return;
  const socket = terminalWatch = watchHost(ptySocket(),
    (m) => m.changed && tellWindows('terminals:changed', { name: m.changed, status: m.status || null }),
    (e) => errors.record('terminal watch', e));
  socket.on('close', () => { if (terminalWatch === socket) terminalWatch = null; });
}

function watch(ctx) {
  const wc = ctx.win.webContents;
  let fileTimer, groupSubscription, closed = false;
  const files = new Map(), fileEvents = new Set(), gitSubs = [];
  let group = {};
  try { group = JSON.parse(fs.readFileSync(path.join(ctx.folder, 'group.json'), 'utf8')) || {}; } catch {}
  const codeFolder = group.cwd?.coordinator || ctx.folder;
  const groupChanged = gather(ctx.folder, (paths) => !closed && !wc.isDestroyed() && wc.send('changed', paths));
  ParcelWatcher.subscribe(ctx.folder, groupChanged, { ignore: GROUP_IGNORE })
    .then((sub) => closed ? sub.unsubscribe() : (groupSubscription = sub)).catch(() => {});
  const filesChanged = () => {
    clearTimeout(fileTimer);
    fileTimer = setTimeout(() => {
      const changed = [...fileEvents];
      fileEvents.clear();
      if (!closed && !wc.isDestroyed()) wc.send('files:changed', changed);
    }, 75);
  };

  const sessionDir = group.cwd?.[rolesIn(ctx.folder).includes('builder') ? 'builder' : 'coordinator'];
  const gitChanged = (err, events) => { if (!err && events.length) filesChanged(); };
  for (const repo of repositories(sessionDir)) {
    execFile('git', ['-C', repo, 'rev-parse', '--git-dir', '--git-common-dir'], (err, out) => {
      if (err || closed) return;
      for (const dir of new Set(String(out).trim().split('\n').map((d) => path.resolve(repo, d)))) {
        ParcelWatcher.subscribe(dir, gitChanged, { ignore: ['objects', 'logs', 'worktrees', 'modules', 'lfs', 'hooks'] })
          .then((sub) => closed ? sub.unsubscribe() : gitSubs.push(sub)).catch(() => {});
      }
    });
  }

  const BUSY = ['.git', 'node_modules', '.next', 'dist', 'build', 'coverage', '.turbo', '.cache', '__pycache__', '.venv', 'logs'];
  const TREE_IGNORE = [...BUSY.map((d) => `**/${d}/**`), '**/*.log', '**/credentials/**', '**/.env*', '**/env.*'];
  const busyFolder = new RegExp(`(^|/)(${BUSY.map((d) => d.replace('.', '\\.')).join('|')})(/|$)`);
  const watchTree = async (dir, root) => {
    const real = await fs.promises.realpath(dir).catch(() => null);
    if (!real || closed || files.has(real)) return;
    files.set(real, null);
    const sub = await ParcelWatcher.subscribe(real, (err, events) => {
      if (err || closed) return;
      for (const event of events) {
        const file = root && path.relative(root, event.path).split(path.sep).join('/');
        if (file && !file.startsWith('..')) fileEvents.add(file);
        // the watcher does not follow folders made after it started: watch each new one too
        if (event.type === 'delete' && files.get(event.path)) { files.get(event.path).unsubscribe().catch(() => {}); files.delete(event.path); }
        if (event.type === 'create' && !busyFolder.test(event.path)) {
          fs.promises.stat(event.path).then((st) => st.isDirectory() && watchTree(event.path, root)).catch(() => {});
        }
      }
      filesChanged();
    }, { ignore: TREE_IGNORE }).catch(() => null);
    if (sub && closed) sub.unsubscribe().catch(() => {});
    else if (sub) files.set(real, sub);
  };
  fs.promises.realpath(codeFolder).then((root) => watchTree(root, root)).catch(() => {});
  if (sessionDir && path.resolve(sessionDir) !== path.resolve(codeFolder) && !inside(codeFolder, sessionDir)) watchTree(sessionDir, null);

  ctx.watcher = {
    close: () => {
      closed = true;
      groupChanged.stop();
      clearTimeout(fileTimer);
      groupSubscription?.unsubscribe().catch(() => {});
      for (const sub of [...files.values(), ...gitSubs]) sub?.unsubscribe().catch(() => {});
      files.clear();
    },
  };
}

function killTerm(ctx, role) {
  for (const [name, p] of ctx.terms) if (role == null || name === role) { ctx.terms.delete(name); p.close(); }
}

function switchTo(ctx, folder) {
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
  setShown(folder, true);
  ctx.win.setTitle(`${APP_NAME} · ${issue.replace(/^(sloth|ai-plier)-/, '')}`);
  ctx.win.loadURL('sloth://app/index.html');
  return true;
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
  const issue = path.basename(folder);
  const b = savedBounds();
  const win = new BrowserWindow({
    ...b, ...(windows.size && b.x !== undefined ? { x: b.x + 28 * windows.size, y: b.y + 28 * windows.size } : {}),
    minWidth: 640, minHeight: 420, backgroundColor: '#1a1b1e', show: false, autoHideMenuBar: true, icon: ICON,
    titleBarStyle: 'hidden',
    title: `${APP_NAME} · ${issue.replace(/^(sloth|ai-plier)-/, '')}`,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false,
      backgroundThrottling: !process.env.AI_SLOTH_HIDDEN, spellcheck: false, offscreen: !!process.env.AI_SLOTH_HIDDEN },
  });
  win.removeMenu();
  const wc = win.webContents;
  const ctx = { win, folder, issue, bridge: new Bridge(issue, folder), attachments: path.join(folder, 'attachments'), terms: new Map(), browser: browser.serve(folder) };
  windows.set(wc.id, ctx);
  watch(ctx);
  setShown(folder, true);
  wc.on('will-navigate', (e) => e.preventDefault());
  wc.on('render-process-gone', (_e, details) => errors.record('render-process-gone', details));
  wc.setWindowOpenHandler(({ url }) => { if (WEB.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  wc.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    const step = { '=': 0.5, '+': 0.5, '-': -0.5, '0': 0 }[input.key];
    if ((input.control || input.meta) && step !== undefined) { wc.setZoomLevel(step ? wc.getZoomLevel() + step : 0); e.preventDefault(); }
    else if (input.key === 'F12') wc.toggleDevTools();
  });
  win.once('ready-to-show', () => process.env.AI_SLOTH_HIDDEN || win.show());
  win.on('close', () => { try { fs.writeFileSync(boundsFile(), JSON.stringify(win.getNormalBounds())); } catch {} });
  win.on('closed', () => { ctx.bridge.close(); ctx.browser.close(); ctx.watcher?.close(); killTerm(ctx); windows.delete(wc.id); });
  win.loadURL('sloth://app/index.html');
  return win;
}

function serve(request) {
  const url = new URL(request.url);
  const parts = decodeURIComponent(url.pathname).split('/').filter(Boolean);
  let file = null;
  if (url.host === 'app' && parts[0] === 'fonts' && parts.length === 2) file = FONTS.map((d) => path.join(d, path.basename(parts[1]))).find((f) => fs.existsSync(f)) ?? null;
  else if (url.host === 'app' && parts.join('/') === 'vendor/mermaid.min.js') file = MERMAID;
  else if (url.host === 'app' && parts.join('/') === 'vendor/motion.js') file = MOTION;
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
  }
  if (!file || !fs.existsSync(file)) return new Response('not found', { status: 404 });
  return net.fetch(pathToFileURL(file).toString());
}

function entry(ctx, file) {
  const name = path.basename(file);
  const size = fs.statSync(file).size;
  const kind = KINDS.image.test(name) ? 'image' : KINDS.video.test(name) ? 'video' : 'file';
  return { path: file, name: name.replace(/^\d+-\d+-/, ''), kind, size, url: `sloth://att/${encodeURIComponent(ctx.issue)}/${encodeURIComponent(name)}` };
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
    const p = spawn(file, args, { stdio: ['pipe', 'pipe', 'pipe'], env, cwd: os.tmpdir() }), out = [], err = [];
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
    const r = await piped('bash', ['--norc', '--noprofile', '-n'], text, { PATH: process.env.PATH, LC_ALL: 'C' });
    const m = /^bash: line (\d+): (.*)$/m.exec(r?.err || '');
    if (!m) return { markers: [] };
    const opened = / command on line (\d+)$/.exec(m[2]);
    return { markers: [{ line: +(opened?.[1] || m[1]), message: m[2], source: 'bash -n' }] };
  },
  javascript: async (text) => {
    const errs = [];
    for (const type of ['module', 'commonjs']) {
      const r = await piped(process.execPath, ['--check', `--input-type=${type}`], text, { ELECTRON_RUN_AS_NODE: '1' });
      if (!r || r.code === 0) return { markers: [] };
      errs.push(v8Error(r.err));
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
    return { folder, issue, home: HOME, app: APP_NAME };
  });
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
    if (cmd === 'send' || (cmd === 'pad_add' && args.files)) {
      const paths = (args.files || []).flatMap((f) => [f.path, ...(f.frames || [])]);
      if (!paths.every((p) => typeof p === 'string' && inside(ctx.attachments, p))) return { ok: false, status: `Not ${cmd === 'send' ? 'sent' : 'saved'}: an attachment is not in this group's folder.` };
      args = { ...args, files: (args.files || []).map(({ path: p, name, kind, frames }) => ({ path: p, name, kind, frames: frames || [] })) };
    }
    if (cmd === 'card_answer') args = { ...args, vibe: undefined };
    return ctx.bridge.call(cmd, args);
  });
  ipcMain.on('renderer:error', (_e, detail) => errors.record('window', detail));
  const bootOf = (ctx) => { try { return fs.statSync(path.join(ctx.folder, 'prompts/coordinator.md')).mtimeMs; } catch { return 0; } };
  const vibeOf = (ctx) => {
    if (ctx.vibe && (ctx.vibe.folder !== ctx.folder || ctx.vibe.boot !== bootOf(ctx))) ctx.vibe = null;
    return ctx.vibe;
  };
  const LEVEL_KINDS = { moderate: ['implement', 'commit'], vibe: ['implement', 'commit'] };
  const LEVEL_SAID = { moderate: 'Moderate: work on a plan and commits are approved by the window. Anything sent outside still asks you.',
    vibe: 'Vibe frenzy: work on a plan and commits are approved by the window. What is sent outside asks once per kind, with Approve always.' };
  const modeOf = (ctx) => { const v = vibeOf(ctx); return { vibe: !!v, level: v ? v.level : 'hands', agreed_at: v ? v.at : null, always: v ? [...v.always] : [] }; };
  handle('mode:get', (e) => modeOf(ctxOf(e)));
  handle('mode:set', (e, level, agreed) => {
    const ctx = ctxOf(e);
    if (level === false || level === 'hands') { ctx.vibe = null; return { ok: true, status: 'Hands on: every approval is yours again.', ...modeOf(ctx) }; }
    if (level === true) level = 'vibe';
    if (!Object.hasOwn(LEVEL_KINDS, level)) return { ok: false, status: 'Not switched: there is no such position.', ...modeOf(ctx) };
    if (agreed !== true) return { ok: false, status: 'Not switched: that position starts only after you accept what you take on.', ...modeOf(ctx) };
    ctx.vibe = { at: new Date().toISOString(), folder: ctx.folder, boot: bootOf(ctx), level, always: new Set(LEVEL_KINDS[level]) };
    return { ok: true, status: LEVEL_SAID[level], ...modeOf(ctx) };
  });
  handle('card:always', async (e, id, version, hash) => {
    const ctx = ctxOf(e), v = vibeOf(ctx);
    if (!v || v.level !== 'vibe') return { ok: false, status: 'Not approved always: that is offered only in Vibe frenzy.' };
    const r = await ctx.bridge.call('card_answer', { id, version, hash, choice: 'approve', vibe: { always: [...v.always], grant: true } });
    if (r.ok && r.kind) v.always.add(r.kind);
    return r;
  });
  handle('card:auto', (e, id, version, hash) => {
    const ctx = ctxOf(e), v = vibeOf(ctx);
    if (!v || !v.always.size) return { ok: false, status: 'Not approved automatically: vibe mode is off.' };
    return ctx.bridge.call('card_answer', { id, version, hash, choice: 'approve', vibe: { always: [...v.always], grant: false } });
  });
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
    if (WEB.test(link)) return shell.openExternal(link.split(/\s/)[0]);
    try {
      const named = link.startsWith('file://') ? decodeURIComponent(new URL(link).pathname) : link;
      const file = await fs.promises.realpath(path.resolve(ctx.folder, named));
      if (!inside(await fs.promises.realpath(ctx.folder), file)) return null;
      return OPENABLE.test(file) ? shell.openPath(file) : shell.showItemInFolder(file);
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
  handle('session:stop', (e, role) => {
    const ctx = ctxOf(e);
    if (!ctx || !rolesIn(ctx.folder).includes(role)) return { ok: false, status: 'Not stopped: this window does not know that session.' };
    return new Promise((resolve) => execFile(HC, ['kill', `${ctx.issue}-${role}`], { timeout: 20000 }, (err) => {
      if (!err) markStopped(ctx.folder, [role], true);
      resolve(err ? { ok: false, status: `Not stopped: the ${role}'s session could not be reached.` }
        : { ok: true, status: `The ${role} is stopped. Its history is kept; restart brings it back.` });
    }));
  });
  handle('sessions:back', async (e) => {
    const ctx = ctxOf(e), held = ctx ? stoppedIn(ctx.folder) : [], back = [], group = ctx && groupOf(ctx.folder);
    if (!ctx) return { ok: false, back };
    for (const role of rolesIn(ctx.folder).filter((r) => (group?.sessions?.[r] || group?.agents?.[r]?.step) && !held.includes(r))) {
      if ((await run(HC, ['get', `${ctx.issue}-${role}`])).ok) continue;
      if ((await cli(ctx, ['resume', ctx.issue, role], null, 60000)).ok) back.push(role);
    }
    return { ok: true, back };
  });
  handle('session:restart', async (e, role, model, effort) => {
    const ctx = ctxOf(e);
    if (!ctx || !(rolesIn(ctx.folder).includes(role) || helperIn(ctx.folder, role)) || (model != null && !['opus', 'sonnet', 'haiku'].includes(model))
      || (effort != null && !['low', 'medium', 'high', 'xhigh', 'max'].includes(effort))) {
      return { ok: false, status: 'Not restarted: this window does not know that session, model or effort.' };
    }
    await run(HC, ['kill', `${ctx.issue}-${role}`]);
    const env = { ...(model && { [`CLAUDE_GROUP_MODEL_${role.toUpperCase()}`]: model }), ...(effort && { [`CLAUDE_GROUP_EFFORT_${role.toUpperCase()}`]: effort }) };
    const r = await cli(ctx, ['resume', ctx.issue, role], null, 60000, env);
    if (r.ok) markStopped(ctx.folder, [role], false);
    const on = [model, effort && `${effort} effort`].filter(Boolean).join(', ');
    return r.ok ? { ok: true, status: `The ${role} was restarted${on ? ` on ${on}` : ''}. It keeps its history.` } : { ok: false, status: `Not restarted: ${r.said}` };
  });
  const run = (file, args, env = {}, input = null, timeout = 180000) => new Promise((resolve) => {
    const p = execFile(file, args, { env: { ...process.env, ...env }, timeout, maxBuffer: 16 * 1024 * 1024 },
      (err, out, errOut) => resolve({ ok: !err, said: String(errOut || err?.message || out || '').trim().split('\n').pop(), out: String(out || '').trim().split('\n').pop() }));
    if (input != null) { p.stdin.on('error', () => {}); p.stdin.end(input); }
  });
  const rootOf = (ctx) => path.dirname(ctx.folder);
  const cli = (ctx, args, input, timeout, env = {}) => run(process.env.AI_SLOTH_CLI || process.env.AI_SLOTH_BIN || path.join(__dirname, 'ai_sloth'), args,
    { AI_SLOTH_NO_WINDOW: '1', SHARED_SPACE_ROOT: rootOf(ctx), ...env }, input, timeout).finally(watchTerminals);
  const restartAll = async () => {
    for (const ctx of windows.values()) {
      for (const role of rolesIn(ctx.folder)) {
        if ((await run(HC, ['kill', `${ctx.issue}-${role}`])).ok) await cli(ctx, ['resume', ctx.issue, role], null, 60000);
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
  const named = (f) => groupOf(f)?.name || path.basename(f).replace(/^sloth-/, '');
  handle('tasks:list', async (e) => {
    const ctx = ctxOf(e), r = await ctx.bridge.call('tasks'), listed = shown();
    return { error: r.error, tasks: (r.tasks || []).map((t) => ({ ...t, current: t.folder === ctx.folder, shown: t.folder === ctx.folder || listed.includes(t.folder) })) };
  });
  handle('tasks:switch', (e, issue) => {
    const ctx = ctxOf(e), f = taskFolder(ctx, issue);
    return f ? { ok: switchTo(ctx, f) } : { ok: false, status: 'There is no such task.' };
  });
  handle('tasks:show', (e, issue, on) => {
    const f = taskFolder(ctxOf(e), issue);
    if (f) setShown(f, !!on);
    return { ok: !!f };
  });
  handle('tasks:pick', async (e) => {
    if (process.env.AI_SLOTH_PICK) return process.env.AI_SLOTH_PICK;
    const r = await dialog.showOpenDialog(ctxOf(e).win, { title: 'The folder the new task works in', properties: ['openDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  });
  handle('tasks:new', async (e, folder, id, preset) => {
    const ctx = ctxOf(e);
    folder = String(folder || '');
    id = String(id || '').trim();
    if (preset != null && !/^[a-z][a-z0-9-]{0,23}$/.test(String(preset))) return { ok: false, status: 'Not started: that is not a preset\'s name.' };
    let real;
    try { real = fs.statSync(folder).isDirectory() && path.isAbsolute(folder) && fs.realpathSync(folder); } catch { real = null; }
    if (!real) return { ok: false, status: 'Not started: choose a folder that exists.' };
    if (id && !/^[A-Za-z0-9][A-Za-z0-9._-]{0,59}$/.test(id)) return { ok: false, status: 'Not started: an id is 1 to 60 letters, digits, dots, dashes or underscores.' };
    const r = await cli(ctx, ['start', ...(id ? [id] : []), folder, ...(preset ? ['--preset', String(preset)] : [])]);
    if (!r.ok) return { ok: false, status: `Not started: ${r.said}` };
    const made = fs.readdirSync(rootOf(ctx)).map((n) => taskFolder(ctx, n)).filter(Boolean)
      .filter((f) => [folder, real].includes(groupOf(f)?.cwd?.coordinator))
      .sort((a, b) => fs.statSync(path.join(b, 'group.json')).mtimeMs - fs.statSync(path.join(a, 'group.json')).mtimeMs)[0];
    return made ? { ok: switchTo(ctx, made) } : { ok: false, status: 'The task was started, but this window could not find it. Look in the list.' };
  });
  for (const [what, done] of [['stop', 'Stopped. Everything is kept; resume brings it back.'], ['resume', 'Resumed, with its history.']]) {
    handle(`tasks:${what}`, async (e, issue) => {
      const ctx = ctxOf(e), f = taskFolder(ctx, issue);
      if (!f) return { ok: false, status: 'There is no such task.' };
      const r = await cli(ctx, [what, path.basename(f)]);
      if (r.ok) markStopped(f, rolesIn(f), what === 'stop');
      return r.ok ? { ok: true, status: `${named(f)}: ${done}` } : { ok: false, status: `${named(f)}: not done. ${r.said}` };
    });
  }
  handle('tasks:remove', async (e, issue) => {
    const ctx = ctxOf(e), f = taskFolder(ctx, issue);
    if (!f) return { ok: false, status: 'There is no such task.' };
    if (byFolder(f)) return { ok: false, status: `${named(f)} is open in a window. Switch to another task first.` };
    await cli(ctx, ['stop', path.basename(f)]);
    for (const role of rolesIn(f)) await run(HC, ['rm', `${path.basename(f)}-${role}`]);
    for (const t of await shellsOf(path.basename(f)) || []) await run(HC, ['rm', t.name]);
    const cwd = groupOf(f)?.cwd?.coordinator || 'it worked in';
    await fs.promises.rm(f, { recursive: true, force: true });
    setShown(f, false);
    return { ok: true, status: `Removed ${named(f)}. The folder ${cwd} is as it was.` };
  });
  const refusal = (said) => said.replace(/^((error|member|ai_sloth\w*): )+/, '');
  handle('team:add', async (e, name, base, model, text) => {
    const ctx = ctxOf(e);
    if (!/^[a-z][a-z0-9]{0,10}$/.test(String(name))) return { ok: false, status: 'A name is 1 to 11 small letters and digits, starting with a letter.' };
    if (!['readonly', 'tester', 'builder'].includes(base) || !['opus', 'sonnet', 'haiku'].includes(model) || typeof text !== 'string') return { ok: false, status: 'Not added: this window does not know that card or model.' };
    const r = await cli(ctx, ['member', ctx.issue, 'add', name, base, model], text);
    return r.ok ? { ok: true, status: r.out } : { ok: false, status: refusal(r.said) };
  });
  handle('team:remove', async (e, name) => {
    const ctx = ctxOf(e);
    if (!rolesIn(ctx.folder).includes(name)) return { ok: false, status: 'This task has no such member.' };
    const r = await cli(ctx, ['member', ctx.issue, 'remove', name]);
    return r.ok ? { ok: true, status: r.out } : { ok: false, status: refusal(r.said) };
  });
  const shellsOf = async (issue) => {
    let list = null;
    try { list = JSON.parse((await run(HC, ['ls', '--all', '--label', `shell=${issue}`])).out).terminals; } catch {}
    return Array.isArray(list) ? list.filter((t) => String(t.name).startsWith(`${issue}-`) && SHELL.test(t.name.slice(issue.length + 1))) : null;
  };
  handle('shell:list', async (e) => {
    const ctx = ctxOf(e), all = await shellsOf(ctx.issue);
    watchTerminals();
    if (!all) return null;
    for (const t of all) if (t.state !== 'live') await run(HC, ['rm', t.name]);
    return all.filter((t) => t.state === 'live').map((t) => t.name.slice(ctx.issue.length + 1));
  });
  handle('shell:new', async (e, folder) => {
    const ctx = ctxOf(e), name = SHELL_PREFIX + randomUUID();
    if (folder != null && !await taskRepo(ctx, folder)) return { ok: false, status: 'that folder is not one of the task\'s repositories.' };
    const cwd = folder ?? (groupOf(ctx.folder)?.cwd?.coordinator || ctx.folder);
    const r = await run(HC, ['run', '--bg', '--no-parent', '--name', `${ctx.issue}-${name}`, '--label', `shell=${ctx.issue}`, '--cwd', cwd, process.env.SHELL || 'bash']);
    return r.ok ? { ok: true, name } : { ok: false, status: r.said };
  });
  handle('shell:close', async (e, name) => {
    const ctx = ctxOf(e);
    if (!SHELL.test(String(name))) return { ok: false, status: 'There is no such terminal.' };
    killTerm(ctx, name);
    await run(HC, ['rm', `${ctx.issue}-${name}`]);
    return { ok: true };
  });
  handle('term:open', async (e, role, cols, rows) => {
    const ctx = ctxOf(e), wc = e.sender;
    killTerm(ctx, role);
    if (!rolesIn(ctx.folder).includes(role) && !SHELL.test(String(role))) return { ok: false };
    const size = Number.isInteger(cols) && Number.isInteger(rows) ? { cols: Math.max(2, cols), rows: Math.max(2, rows) } : { cols: 80, rows: 24 };
    return new Promise((resolve) => {
      const socket = nodeNet.createConnection(ptySocket());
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
          else if (typeof frame.x === 'number') { clearTimeout(p.batch); flush(); ctx.terms.delete(role); if (!wc.isDestroyed()) wc.send('term:end', role); }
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
    if (!ctx || process.env.AI_SLOTH_HIDDEN) return;
    if (!ctx.flashing && !ctx.win.isFocused()) {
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

const first = groupOf(process.argv);
if (!app.requestSingleInstanceLock({ group: first })) app.quit();
else {
  app.on('second-instance', (e, argv, cwd, data) => data?.group && openGroup(data.group));
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => {
    const real = (p) => { try { return fs.realpathSync(p); } catch { return p; } };
    if (real(HC) !== real(path.join(SKILL, 'scripts/hc'))) return;
    try { require('node:child_process').execFileSync(HC, ['shutdown'], { timeout: 5000, stdio: 'ignore' }); } catch {}
  });
  app.whenReady().then(() => {
    protocol.handle('sloth', serve);
    handlers();
    desktopEntry();
    watchTasksList();
    const group = first || lastTask() || startIn(dialog.showOpenDialogSync({ title: `${APP_NAME}: choose the folder to work in`, properties: ['openDirectory'] })?.[0]);
    if (!group) {
      dialog.showErrorBox(APP_NAME, `No task started. Start one with the folder to work in:\n\n  ${APP_NAME} <folder>     (or: cd <folder>, then ${APP_NAME})`);
      return app.quit();
    }
    if (!openGroup(group)) app.quit();
  });
}

module.exports = { windows };
