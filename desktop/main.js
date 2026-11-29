// ai_sloth: the desktop window of one ai-plier session or one claude-group session group. One window per group folder; each
// window has its own bridge (bridge.py) to read the group's files and to send the user's own lines. This process
// changes nothing by itself: it writes only attachments the user picked, and passes on what the user sent or clicked.
const { app, BrowserWindow, ipcMain, protocol, net, shell, dialog, Notification, clipboard } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const readline = require('node:readline');
const { spawn, execFile } = require('node:child_process');
const { pathToFileURL } = require('node:url');

// The packaged app is one program: run as `ai_sloth.AppImage --pty-host` it is the pty host (ptyhost.js) and nothing
// else, with its own mount of the image for as long as the sessions run (skill/scripts/ptyctl.py starts it so).
if (process.argv.includes('--pty-host')) {
  app.disableHardwareAcceleration();
  return void require('./ptyhost').serve();
}
// The packaged app's own program is the window's program, for the command, the engine and the pty host alike: the
// AppImage file itself (its mount goes when this process ends), else this executable.
if (app.isPackaged) process.env.AI_SLOTH_ELECTRON ||= process.env.APPIMAGE || process.execPath;
// The packaged app's command line: `ai_sloth.AppImage start .` (any command but a window's --group=) runs the app's
// own command, desktop/ai_sloth, as a checkout runs it from a terminal, then exits with its status.
const cliArgs = process.argv.slice(1).filter((a) => a !== '--no-sandbox');
if (app.isPackaged && cliArgs.length && !cliArgs.some((a) => a.startsWith('--group='))) {
  const r = require('node:child_process').spawnSync('bash', [path.join(__dirname, 'ai_sloth'), ...cliArgs], { stdio: 'inherit' });
  process.exit(r.status ?? 1);
}

const HOME = os.homedir();
const RENDERER = path.join(__dirname, 'renderer');
const FONTS = [...['jetbrains-mono', 'quicksand'].map((f) => path.join(__dirname, 'node_modules/@fontsource', f, 'files')),
  path.join(__dirname, 'node_modules/@material-symbols/font-400')];
const WHITEBOARD = path.join(RENDERER, 'vendor/whiteboard');  // the whiteboard's script, style and fonts (tools/build-whiteboard.js), loaded when one first opens
const MONACO = path.join(__dirname, 'monaco');  // VS Code's editor (monaco-editor's min build), shipped in this folder: no network at run time
const MOTION = path.join(__dirname, 'node_modules/motion/dist/motion.js');
const MERMAID = path.join(__dirname, 'node_modules/mermaid/dist/mermaid.min.js');  // a report's diagrams and charts (MIT), offline, loaded on first use
// The app's own parts, found from this file as skill/scripts/paths.sh finds them: this folder is <root>/desktop in a
// checkout and <root>/app in the packaged app, whose <root> is its resources folder. Never this machine's other copies.
const ROOT = path.join(__dirname, '..');
const SKILL = process.env.CLAUDE_GROUP_SKILL || path.join(ROOT, 'skill');
const PYTHON = process.env.AI_SLOTH_PY || [path.join(ROOT, 'python/bin/python3'), path.join(ROOT, '.venv/bin/python')].find((p) => fs.existsSync(p)) || path.join(ROOT, 'python/bin/python3');
const GROUP_SH = path.join(SKILL, 'scripts/group.sh');
const HC = process.env.HC || path.join(SKILL, 'scripts/hc');  // the engine's terminal command (the pty host's)
const COMMANDS = new Set(['notes_list', 'note_add', 'note_do', 'taskdocs_list', 'taskdoc_read', 'taskdoc_add', 'taskdoc_save', 'files_exist', 'comments_list', 'comment_add', 'comment_do', 'whiteboard_load', 'whiteboard_save', 'state', 'team', 'peek', 'diff', 'send', 'answer', 'card_answer', 'permission_answer', 'answer_question', 'pad_add', 'pad_remove', 'pad_edit', 'notepads_list', 'notepad_read', 'notepad_write', 'notepad_new', 'notepad_remove', 'notepad_check', 'rules_show', 'skills_list', 'skill_read', 'skill_save', 'skill_new', 'skill_remove', 'skill_usage', 'skills_import_list', 'skills_import','files_list', 'files_paths', 'files_read', 'files_write', 'files_new', 'files_move', 'files_delete', 'doc_read', 'search', 'replace', 'scm', 'commit_files', 'scm_pull', 'scm_sync', 'scm_fetch', 'scm_remotes', 'scm_push', 'scm_commit', 'scm_undo_commit', 'scm_rebase_abort', 'scm_branches', 'scm_checkout', 'scm_rename_branch', 'scm_delete_branch', 'scm_delete_remote_branch', 'scm_merge', 'scm_rebase', 'scm_remote_add', 'scm_remote_remove', 'scm_tag', 'scm_tag_delete', 'scm_push_tags', 'scm_stashes', 'scm_stash', 'scm_stash_do', 'scm_stash_clear', 'scm_worktrees', 'scm_worktree_add', 'scm_worktree_remove', 'scm_stage', 'scm_unstage', 'scm_discard', 'scm_ignore', 'settings_get', 'settings_check', 'settings_card', 'settings_do']);
const ICON = path.join(__dirname, 'icon.png');
// Kinds of file that open in a viewer. Anything else a note links to is shown in its folder, never run.
const OPENABLE = /\.(md|txt|log|json|jsonl|csv|diff|patch|html?|pdf|png|jpe?g|gif|webp|bmp|mp4|m4v|mov|webm|mkv|avi|ogv)$/i;
const VAULT_KEY = 'claude-vault';  // the gpg key the token vault (token-vault) already uses on this machine
const SECRET_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const KINDS = { image: /\.(png|jpe?g|gif|webp|bmp|svg|avif|heic)$/i, video: /\.(mp4|m4v|mov|webm|mkv|avi|ogv)$/i };

// The app's name. A second copy installed beside the first (ai_sloth_beta) runs under its own name, so it is its own
// app: its own windows, its own saved window places, and never mistaken for the first in the dock or a title.
const APP_NAME = /^[a-z][a-z0-9_]{0,31}$/.test(process.env.AI_SLOTH_APP_NAME || '') ? process.env.AI_SLOTH_APP_NAME : 'ai_sloth';
app.setName(APP_NAME);
app.setDesktopName?.(`${APP_NAME}.desktop`);  // the desktop reads the window's name and icon from that entry
if (process.env.AI_SLOTH_USER_DATA) app.setPath('userData', process.env.AI_SLOTH_USER_DATA);
// A minimised window's timers keep their own pace (every 10 s for questions), not Chromium's once a minute after 5 minutes.
app.commandLine.appendSwitch('disable-features', 'IntensiveWakeUpThrottling');
protocol.registerSchemesAsPrivileged([{ scheme: 'sloth', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);

// The sessions of a task, by name: the ones its preset started (group.json "roles"), else the usual three.
const rolesIn = (folder) => {
  try {
    const r = JSON.parse(fs.readFileSync(path.join(folder, 'group.json'), 'utf8')).roles;
    if (Array.isArray(r) && r.length && r.every((x) => typeof x === 'string' && /^[a-z][a-z0-9]{0,10}$/.test(x))) return r;
  } catch { /* an older task, or none yet */ }
  return ['coordinator', 'builder', 'tester'];
};
// A plain terminal of the bottom panel: no session can have this name (a session's has no hyphen).
const SHELL = /^terminal-[1-9][0-9]{0,3}$/;
const groupOf = (argv) => {
  const a = argv.find((x) => x.startsWith('--group='));
  return a ? path.resolve(a.slice(8)) : null;
};

class Bridge {
  constructor(issue, folder) {
    Object.assign(this, { issue, folder, pending: new Map(), n: 0, closed: false, restarts: 0 });
    this.start();
  }

  start() {
    // a file the user saves in the window keeps one backup in the app's own folder, never in the task's
    this.proc = spawn(PYTHON, [path.join(__dirname, 'bridge.py'), this.issue, this.folder],
      { stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, AI_SLOTH_BACKUPS: path.join(app.getPath('userData'), 'backups') } });
    this.proc.on('error', (e) => this.fail(`the bridge could not start: ${e.message}`));
    this.proc.stdin.on('error', () => {});  // a write racing the bridge's exit: its 'exit' below already answers every caller
    this.proc.stderr.on('data', (d) => { this.lastError = String(d).trim().split('\n').pop(); });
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
      this.proc.stdin.write(`${JSON.stringify({ id, cmd, args })}\n`, (e) => e && this.pending.delete(id) && resolve({ error: e.message }));
    });
  }

  close() {
    this.closed = true;
    this.proc.kill();
  }
}

const windows = new Map(); // webContents id → {win, folder, issue, bridge, watcher, attachments}
const byFolder = (folder) => [...windows.values()].find((w) => w.folder === folder);
const ctxOf = (event) => windows.get(event.sender.id);
const inside = (dir, p) => path.resolve(p).startsWith(dir + path.sep);

// The desktop takes a window's name and icon (dock, window list) from an entry named after the app. It is written
// here, so every way of starting the app has it; it is not listed among the apps (it needs a folder to start in).
function desktopEntry() {
  if (process.env.AI_SLOTH_USER_DATA) return;  // a test run changes nothing outside its own folders
  const file = path.join(process.env.XDG_DATA_HOME || path.join(HOME, '.local/share'), `applications/${APP_NAME}.desktop`);
  // An AppImage's files vanish when it ends, so the entry names the AppImage file itself (without the Chromium sandbox,
  // which cannot run from its mount) and a copy of the icon kept beside the entry.
  const image = process.env.APPIMAGE, icon = image ? path.join(path.dirname(file), '..', 'icons', `${APP_NAME}.png`) : ICON;
  const exec = image ? `"${image}" --no-sandbox` : APP_NAME === 'ai_sloth' ? path.join(__dirname, 'ai_sloth') : process.env.AI_SLOTH_BIN || path.join(__dirname, 'ai_sloth');
  const want = `[Desktop Entry]\nType=Application\nName=${APP_NAME}\nIcon=${icon}\nExec=${exec}\nStartupWMClass=${APP_NAME}\nNoDisplay=true\n`;
  try {
    if (image) { fs.mkdirSync(path.dirname(icon), { recursive: true }); fs.copyFileSync(ICON, icon); }
    if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === want) return;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, want);
  } catch { /* without it the window still works; only the dock shows a plain icon */ }
}

function boundsFile() { return path.join(app.getPath('userData'), 'window.json'); }
function savedBounds() {
  try { return JSON.parse(fs.readFileSync(boundsFile(), 'utf8')); } catch { return { width: 1280, height: 800 }; }
}

// The tasks this app lists in its side bar: the ones opened in it. Kept in a file so the list is there next time.
function shownFile() { return path.join(app.getPath('userData'), 'tasks.json'); }
function shown() {
  try { return JSON.parse(fs.readFileSync(shownFile(), 'utf8')).filter((f) => typeof f === 'string'); } catch { return []; }
}
function setShown(folder, on) {
  const list = shown().filter((f) => f !== folder);
  try { fs.writeFileSync(shownFile(), JSON.stringify(on ? [...list, folder] : list)); } catch { /* the list is a convenience */ }
}

function watch(ctx) {  // a file of the group changed: the window re-reads now instead of on its next timer
  let timer;
  const wc = ctx.win.webContents;
  const changed = () => { clearTimeout(timer); timer = setTimeout(() => !wc.isDestroyed() && wc.send('changed'), 60); };
  // fs.watch is not recursive on Linux: permission cards land in their own folder, watched too, so one shows at once
  const perms = path.join(ctx.folder, 'permissions');
  const watchers = [];
  for (const dir of [ctx.folder, perms]) {
    try { if (dir === perms) fs.mkdirSync(dir, { recursive: true }); watchers.push(fs.watch(dir, changed)); } catch { /* the timers still pick changes up */ }
  }
  ctx.watcher = { close: () => watchers.forEach((w) => w.close()) };
}

function killTerm(ctx, role) {
  for (const [name, p] of ctx.terms) if (role == null || name === role) { ctx.terms.delete(name); p.kill(); }
}

// The same window on another task: its bridge and its file watcher are replaced, and the page is loaded again.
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
    // the page draws the top bar itself (icon, app, task); the desktop's own window buttons sit on its right end
    titleBarStyle: 'hidden',  // the page draws its own minimise, maximise and close (index.html #win-ctl)
    title: `${APP_NAME} · ${issue.replace(/^(sloth|ai-plier)-/, '')}`,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false,
      backgroundThrottling: !process.env.AI_SLOTH_HIDDEN, spellcheck: false, offscreen: !!process.env.AI_SLOTH_HIDDEN },  // a hidden test window still paints, so its pictures are true
  });
  win.removeMenu();
  const wc = win.webContents;
  const ctx = { win, folder, issue, bridge: new Bridge(issue, folder), attachments: path.join(folder, 'attachments'), terms: new Map() };
  windows.set(wc.id, ctx);
  watch(ctx);
  setShown(folder, true);
  wc.on('will-navigate', (e) => e.preventDefault());
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('before-input-event', (e, input) => {  // the menu is gone, so its usual keys are handled here
    if (input.type !== 'keyDown') return;
    const step = { '=': 0.5, '+': 0.5, '-': -0.5, '0': 0 }[input.key];
    if ((input.control || input.meta) && step !== undefined) { wc.setZoomLevel(step ? wc.getZoomLevel() + step : 0); e.preventDefault(); }
    else if (input.key === 'F12') wc.toggleDevTools();
  });
  // A test run keeps its window off the screen: shown, it takes the user's own clicks and keys, and they break its steps.
  win.once('ready-to-show', () => process.env.AI_SLOTH_HIDDEN || win.show());
  win.on('close', () => { try { fs.writeFileSync(boundsFile(), JSON.stringify(win.getNormalBounds())); } catch { /* next time: the default size */ } });
  win.on('closed', () => { ctx.bridge.close(); ctx.watcher?.close(); killTerm(ctx); windows.delete(wc.id); });
  win.loadURL('sloth://app/index.html');
  return win;
}

// sloth://app/<file> is the window's own page; sloth://att/<group>/<file> is one attachment of an open group.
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
    if (f.startsWith(WHITEBOARD + path.sep)) file = f;  // the board's own files only, never a step out of its folder
  } else if (url.host === 'app' && parts[0] === 'icons' && parts.length === 2) file = path.join(RENDERER, 'icons', path.basename(parts[1]));  // the file and folder pictures
  else if (url.host === 'app' && parts[0] === 'monaco' && parts.length > 1) {
    const f = path.join(MONACO, ...parts.slice(1));
    if (f.startsWith(MONACO + path.sep)) file = f;  // the editor's own files only, never a step out of its folder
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

// Syntax errors of a file open in the editor, for the languages Monaco cannot check here (editor.js). The page sends
// the text and its language, never a path: the text goes to the checker's stdin and is only parsed, never run. Each
// check has 2 seconds and 1 MB at most. An error is { line, col, endLine, endCol, message, source } (1-based).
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
// V8's own words: "[stdin]:<line>", the line, a ^ under the place, then "SyntaxError: <message>".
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
    const opened = / command on line (\d+)$/.exec(m[2]);  // an "if" never closed: marked where it opens, as VS Code does
    return { markers: [{ line: +(opened?.[1] || m[1]), message: m[2], source: 'bash -n' }] };
  },
  // This app's Electron run as Node, --check: read as a module, then as a CommonJS script. An error only when both fail,
  // and the one that read further is said (that reading guessed the file's kind right).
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
  // A request from a page this process has no window for (one that is closing, or was switched away while the request
  // was on its way) gets a plain refusal instead of a crash inside the handler.
  const handle = (name, fn) => ipcMain.handle(name, (e, ...args) => (windows.has(e.sender.id) ? fn(e, ...args) : { ok: false, status: 'This window is no longer open.' }));
  handle('info', (e) => {
    const { folder, issue } = ctxOf(e);
    return { folder, issue, home: HOME, app: APP_NAME };
  });
  handle('bridge', (e, cmd, args) => {
    const ctx = ctxOf(e);
    if (!ctx || !COMMANDS.has(cmd)) return { error: `unknown request: ${cmd}` };
    if (cmd === 'send' || (cmd === 'pad_add' && args.files)) {  // only files this window saved may go out with a line or onto the notepad
      const paths = (args.files || []).flatMap((f) => [f.path, ...(f.frames || [])]);
      if (!paths.every((p) => typeof p === 'string' && inside(ctx.attachments, p))) return { ok: false, status: `Not ${cmd === 'send' ? 'sent' : 'saved'}: an attachment is not in this group's folder.` };
      args = { ...args, files: (args.files || []).map(({ path: p, name, kind, frames }) => ({ path: p, name, kind, frames: frames || [] })) };
    }
    if (cmd === 'card_answer') args = { ...args, vibe: undefined };  // "always" is added only by this process (card:always, card:auto)
    return ctx.bridge.call(cmd, args);
  });
  // ---- hands-on and vibe mode ---------------------------------------------------------------------------------
  // A task is hands-on: every approval card waits for the user's own click. Vibe mode starts only when the user
  // agrees to its warning in this window. Then a card offers "Approve always" for its kind, and the window approves
  // later cards of that kind itself. All of it is kept HERE, in this process's memory, never in a file: a session can
  // write files, and must not be able to give itself this. It ends when the user switches back, the window closes,
  // the window moves to another task, or the task's coordinator is started again (its prompt file is rebuilt then).
  const bootOf = (ctx) => { try { return fs.statSync(path.join(ctx.folder, 'prompts/coordinator.md')).mtimeMs; } catch { return 0; } };
  const vibeOf = (ctx) => {
    if (ctx.vibe && (ctx.vibe.folder !== ctx.folder || ctx.vibe.boot !== bootOf(ctx))) ctx.vibe = null;
    return ctx.vibe;
  };
  // The position for this run, chosen in the window after its warning: which kinds of card the window approves by
  // itself from the start. Both wide positions start with what stays on this machine. Nothing is ever sent outside
  // without a click of the user's own: in Vibe frenzy the first card of such a kind offers "Approve always"
  // (card:always), and only then is that kind added for the rest of the run. In Moderate it is never offered.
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
  // "Approve always" on the card on screen: this card is approved, and its kind is remembered for this run.
  handle('card:always', async (e, id, version, hash) => {
    const ctx = ctxOf(e), v = vibeOf(ctx);
    if (!v || v.level !== 'vibe') return { ok: false, status: 'Not approved always: that is offered only in Vibe frenzy.' };
    const r = await ctx.bridge.call('card_answer', { id, version, hash, choice: 'approve', vibe: { always: [...v.always], grant: true } });
    if (r.ok && r.kind) v.always.add(r.kind);
    return r;
  });
  // A card of a kind the user approved always: the window approves it, and the chat says it was automatic.
  handle('card:auto', (e, id, version, hash) => {
    const ctx = ctxOf(e), v = vibeOf(ctx);
    if (!v || !v.always.size) return { ok: false, status: 'Not approved automatically: vibe mode is off.' };
    return ctx.bridge.call('card_answer', { id, version, hash, choice: 'approve', vibe: { always: [...v.always], grant: false } });
  });
  // A file the user picked, dropped or pasted: a copy goes into the group's own attachments folder, the one place
  // every session of the group may read. The original is never moved or changed. The path comes from preload.js,
  // which reads it from the File object the user gave; the page has no way to name one.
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
  handle('attach:remove', async (e, file) => {  // the user took an attachment back before sending
    const ctx = ctxOf(e);
    if (inside(ctx.attachments, file)) await fs.promises.rm(file, { force: true });
  });
  // An image copied as a picture (a screenshot tool, a browser's "copy image") that the page's paste did not carry.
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
    if (/^https?:\/\//i.test(link)) return shell.openExternal(link.split(/\s/)[0]);
    try {  // a file of this group only (a report, an attachment), by its real place on disk: no link leads outside
      const named = link.startsWith('file://') ? decodeURIComponent(new URL(link).pathname) : link;
      const file = await fs.promises.realpath(path.resolve(ctx.folder, named));
      if (!inside(await fs.promises.realpath(ctx.folder), file)) return null;
      return OPENABLE.test(file) ? shell.openPath(file) : shell.showItemInFolder(file);
    } catch { return null; }
  });
  handle('reveal', async (e, repo, file) => {  // Source Control's Open Containing Folder: a file of one of the task's repositories only
    const r = await ctxOf(e).bridge.call('scm', {}), full = path.resolve(String(repo), String(file));
    return (r.repos || []).some((x) => x.repo === repo) && inside(repo, full) ? shell.showItemInFolder(full) : null;
  });
  handle('copy', (e, text) => clipboard.writeText(String(text)));
  handle('syntax:check', (e, lang, text) => (typeof text === 'string' && text.length <= CHECK_MAX && Object.hasOwn(CHECKS, lang) ? CHECKS[lang](text) : { markers: [] }));
  // Secrets of the task: in the desktop keyring (gpg files where there is none), listed by name, date and a 4-character
  // preview. A value goes one way: from the user's hidden input into the keyring. Sessions load them with secrets.sh;
  // the page never gets a value.
  handle('secrets:list', (e) => secretsOf(ctxOf(e)));
  handle('secrets:save', async (e, name, value, shared) => {
    const ctx = ctxOf(e), dir = secretDir(ctx, !!shared);
    name = String(name || '').trim();
    value = String(value ?? '').replace(/\r?\n$/, '');
    if (!SECRET_NAME.test(name)) return { error: 'Use letters, digits and _ only, starting with a letter.' };
    if (!value) return { error: 'Nothing to save: the value is empty.' };
    await fs.promises.mkdir(dir, { recursive: true, mode: 0o700 });
    const file = path.join(dir, `${name}.gpg`), keyed = await hasKeyring();
    if (keyed && !(await toKeyring(ctx, !!shared, name, value))) return { error: 'The desktop keyring did not keep it, so nothing was saved. Is the keyring unlocked?' };
    // shortcut: a gpg copy is written beside the keyring's too, because the installed app's sessions still load secrets
    // from gpg files only. Write it only without a keyring once every installed copy reads the keyring.
    if (!(await gpg(['--list-keys', VAULT_KEY])).ok) {  // first secret on this machine: gpg asks for a passphrase in its own window
      const made = await gpg(['--quick-gen-key', VAULT_KEY, 'default', 'default', 'never']);
      if (!made.ok) return { error: `Could not make the encryption key: ${made.err}` };
    }
    const tmp = `${file}.${process.pid}.tmp`;
    const done = await gpg(['--batch', '--yes', '--trust-model', 'always', '-e', '-r', VAULT_KEY, '-o', tmp], value);
    if (!done.ok) { await fs.promises.rm(tmp, { force: true }); return { error: `Could not encrypt it: ${done.err}` }; }
    await fs.promises.chmod(tmp, 0o600);
    await fs.promises.rename(tmp, file);
    if (!keyed) await fs.promises.rm(path.join(dir, `${name}.keyring`), { force: true });  // the gpg copy is the only one now
    await fs.promises.symlink(path.join(__dirname, 'secrets.sh'), path.join(ctx.folder, 'secrets.sh')).catch(() => {});  // there already
    return { ok: true, use: `source ${path.join(ctx.folder, 'secrets.sh')}` };
  });
  handle('secrets:remove', async (e, name, shared) => {
    if (!SECRET_NAME.test(String(name))) return { error: 'No such secret.' };
    const ctx = ctxOf(e), dir = secretDir(ctx, !!shared), acct = account(ctx, !!shared, name);
    if (await hasKeyring()) { await keyring(['delete', acct]); await keyring(['delete', `${acct}#hint`]); }
    for (const f of [`${name}.gpg`, `${name}.keyring`]) await fs.promises.rm(path.join(dir, f), { force: true });
    return { ok: true };
  });
  // The user restarts one session from its page, on the model it has or on another. This runs the engine's own
  // restart (the one `ai_sloth restart` runs after its yes); the page asks "are you sure" first.
  // The user stops one session from its page (the page asked first). Its history stays; a restart brings it back.
  handle('session:stop', (e, role) => {
    const ctx = ctxOf(e);
    if (!ctx || !rolesIn(ctx.folder).includes(role)) return { ok: false, status: 'Not stopped: this window does not know that session.' };
    return new Promise((resolve) => execFile(HC, ['kill', `${ctx.issue}-${role}`], { timeout: 20000 }, (err) => resolve(err
      ? { ok: false, status: `Not stopped: the ${role}'s session could not be reached.` }
      : { ok: true, status: `The ${role} is stopped. Its history is kept; restart brings it back.` })));
  });
  handle('session:restart', (e, role, model) => {
    const ctx = ctxOf(e);
    if (!ctx || !rolesIn(ctx.folder).includes(role) || (model != null && !['opus', 'sonnet', 'haiku'].includes(model))) {
      return { ok: false, status: 'Not restarted: this window does not know that session or model.' };
    }
    const script = process.env.AI_SLOTH_GROUP_SH || GROUP_SH;
    const env = { ...process.env, ...(model ? { [`CLAUDE_GROUP_MODEL_${role.toUpperCase()}`]: model } : {}) };
    return new Promise((resolve) => execFile(script, ['restart', ctx.issue, role], { env, timeout: 60000 }, (err, out, errOut) => resolve(err
      ? { ok: false, status: `Not restarted: ${String(errOut || err.message).trim().split('\n').pop()}` }
      : { ok: true, status: `The ${role} was restarted${model ? ` on ${model}` : ''}. It keeps its history.` })));
  });
  // ---- the tasks of this app: list, switch, start, stop, resume, remove. Start, stop and resume run the ai_sloth
  // command itself (without a window of its own); every one of them is the user's own click in this window.
  const run = (file, args, env = {}, input = null, timeout = 180000) => new Promise((resolve) => {
    const p = execFile(file, args, { env: { ...process.env, ...env }, timeout, maxBuffer: 16 * 1024 * 1024 },
      (err, out, errOut) => resolve({ ok: !err, said: String(errOut || err?.message || out || '').trim().split('\n').pop(), out: String(out || '').trim().split('\n').pop() }));
    if (input != null) { p.stdin.on('error', () => {}); p.stdin.end(input); }
  });
  const rootOf = (ctx) => path.dirname(ctx.folder);
  const cli = (ctx, args, input, timeout) => run(process.env.AI_SLOTH_CLI || process.env.AI_SLOTH_BIN || path.join(__dirname, 'ai_sloth'), args,
    { AI_SLOTH_NO_WINDOW: '1', SHARED_SPACE_ROOT: rootOf(ctx) }, input, timeout);
  const groupOf = (f) => { try { return JSON.parse(fs.readFileSync(path.join(f, 'group.json'), 'utf8')); } catch { return null; } };
  const taskFolder = (ctx, issue) => {  // only an ai_sloth task kept right beside the open one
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
    if (process.env.AI_SLOTH_PICK) return process.env.AI_SLOTH_PICK;  // a test names the folder instead of clicking through the desktop's dialog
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
    const made = fs.readdirSync(rootOf(ctx)).map((n) => taskFolder(ctx, n)).filter(Boolean)  // the newest task that works in that folder
      .filter((f) => [folder, real].includes(groupOf(f)?.cwd?.coordinator))
      .sort((a, b) => fs.statSync(path.join(b, 'group.json')).mtimeMs - fs.statSync(path.join(a, 'group.json')).mtimeMs)[0];
    return made ? { ok: switchTo(ctx, made) } : { ok: false, status: 'The task was started, but this window could not find it. Look in the list.' };
  });
  // A new task whose folder the app makes (worktree.sh, init_worktree's way): the form's four answers go to the
  // command as options, the settings files' answers as JSON on its stdin (a pasted file never on a command line).
  const WT = path.join(SKILL, 'scripts/worktree.sh');
  const REPOS = /^[A-Za-z0-9._-]+( *, *[A-Za-z0-9._-]+)*$/;
  const wt = (args) => new Promise((resolve) => execFile(WT, args, { timeout: 30000 }, (err, out, errOut) => {
    try { resolve(err ? { error: String(errOut || err.message).trim().split('\n').pop() } : JSON.parse(out)); } catch { resolve({ error: 'no answer' }); }
  }));
  handle('worktree:presets', () => wt(['presets', '--json']));
  handle('worktree:files', (e, repos) => (REPOS.test(String(repos)) ? wt(['files', String(repos)]) : { error: 'not a list of repositories' }));
  handle('tasks:make', async (e, spec) => {
    const ctx = ctxOf(e), { task, repos, files, services, root, preset } = spec || {};
    if (typeof task !== 'string' || !task.trim() || task.length > 200 || /[\n\r]/.test(task)) return { ok: false, status: 'Not started: give the task a name or its Linear link.' };
    if (!REPOS.test(String(repos || ''))) return { ok: false, status: 'Not started: choose at least one repository or group.' };
    if (preset != null && !/^[a-z][a-z0-9-]{0,23}$/.test(String(preset))) return { ok: false, status: 'Not started: that is not a preset\'s name.' };
    let real;
    try { real = path.isAbsolute(String(root)) && fs.statSync(root).isDirectory() && fs.realpathSync(root); } catch { real = null; }
    if (!real) return { ok: false, status: 'Not started: choose the folder that holds tasks/ (and your main checkouts).' };
    const answers = {};
    for (const [k, v] of Object.entries(files || {})) {
      if (!/^[A-Za-z0-9._-]+\/[^\n]{1,200}$/.test(k)) return { ok: false, status: 'Not started: a settings file is not one the form asked for.' };
      if (v?.from && typeof v.from === 'string') answers[k] = { from: v.from };
      else if (typeof v?.text === 'string' && v.text.length <= 1e6) answers[k] = { text: v.text };
      else answers[k] = 'skip';
    }
    const r = await cli(ctx, ['start', task.trim(), '--repos', repos, '--services', services ? 'yes' : 'no', '--root', real, ...(preset ? ['--preset', String(preset)] : []), '--answers', '-'], JSON.stringify(answers), 30 * 60000);  // clones and installs take a while
    if (!r.ok) return { ok: false, status: `Not started: ${r.said}` };
    const made = fs.readdirSync(rootOf(ctx)).map((n) => taskFolder(ctx, n)).filter(Boolean)  // the newest task that works under that root's tasks/
      .filter((f) => String(groupOf(f)?.cwd?.coordinator || '').startsWith(path.join(real, 'tasks') + path.sep))
      .sort((a, b) => fs.statSync(path.join(b, 'group.json')).mtimeMs - fs.statSync(path.join(a, 'group.json')).mtimeMs)[0];
    return made ? { ok: switchTo(ctx, made) } : { ok: false, status: 'The task was started, but this window could not find it. Look in the list.' };
  });
  for (const [what, done] of [['stop', 'Stopped. Everything is kept; resume brings it back.'], ['resume', 'Resumed, with its history.']]) {
    handle(`tasks:${what}`, async (e, issue) => {
      const ctx = ctxOf(e), f = taskFolder(ctx, issue);
      if (!f) return { ok: false, status: 'There is no such task.' };
      const r = await cli(ctx, [what, path.basename(f)]);
      return r.ok ? { ok: true, status: `${named(f)}: ${done}` } : { ok: false, status: `${named(f)}: not done. ${r.said}` };
    });
  }
  handle('tasks:remove', async (e, issue) => {  // what `ai_sloth rm` does after its yes; the page asked first
    const ctx = ctxOf(e), f = taskFolder(ctx, issue);
    if (!f) return { ok: false, status: 'There is no such task.' };
    if (byFolder(f)) return { ok: false, status: `${named(f)} is open in a window. Switch to another task first.` };
    await cli(ctx, ['stop', path.basename(f)]);
    for (const role of [...rolesIn(f), 'conversation']) await run(HC, ['rm', `${path.basename(f)}-${role}`]);
    for (const t of await shellsOf(path.basename(f))) await run(HC, ['rm', t.name]);
    const cwd = groupOf(f)?.cwd?.coordinator || 'it worked in';
    await fs.promises.rm(f, { recursive: true, force: true });
    setShown(f, false);
    return { ok: true, status: `Removed ${named(f)}. The folder ${cwd} is as it was.` };
  });
  // ---- the Team's +: a member added to this running task (the ai_sloth command, the role text on its stdin, never on
  // its command line; its own refusal said back without its prefix)
  const refusal = (said) => said.replace(/^((error|member|ai_sloth\w*): )+/, '');
  handle('team:add', async (e, name, base, model, text) => {
    const ctx = ctxOf(e);
    if (!/^[a-z][a-z0-9]{0,10}$/.test(String(name))) return { ok: false, status: 'A name is 1 to 11 small letters and digits, starting with a letter.' };
    if (!['readonly', 'tester', 'builder'].includes(base) || !['opus', 'sonnet', 'haiku'].includes(model) || typeof text !== 'string') return { ok: false, status: 'Not added: this window does not know that card or model.' };
    const r = await cli(ctx, ['member', ctx.issue, 'add', name, base, model], text);
    return r.ok ? { ok: true, status: r.out } : { ok: false, status: refusal(r.said) };
  });
  // The bin on a member's row (asked first in the window): only what the user added goes; the command refuses the rest.
  handle('team:remove', async (e, name) => {
    const ctx = ctxOf(e);
    if (!rolesIn(ctx.folder).includes(name)) return { ok: false, status: 'This task has no such member.' };
    const r = await cli(ctx, ['member', ctx.issue, 'remove', name]);
    return r.ok ? { ok: true, status: r.out } : { ok: false, status: refusal(r.said) };
  });
  // ---- the bottom panel's plain terminals: the window's own, kept by the pty host under the label shell=<task>. No
  // session of the team, so no engine run, and the bridge's team never sees them.
  const shellsOf = async (issue) => {
    let list = [];
    try { list = JSON.parse((await run(HC, ['ls', '--all', '--label', `shell=${issue}`])).out).terminals; } catch { /* no host yet: none */ }
    return (Array.isArray(list) ? list : []).filter((t) => String(t.name).startsWith(`${issue}-`) && SHELL.test(t.name.slice(issue.length + 1)));
  };
  handle('shell:list', async (e) => {  // the live ones; one whose shell ended goes from the host
    const ctx = ctxOf(e), all = await shellsOf(ctx.issue);
    for (const t of all) if (t.state !== 'live') await run(HC, ['rm', t.name]);
    return all.filter((t) => t.state === 'live').map((t) => t.name.slice(ctx.issue.length + 1));
  });
  handle('shell:new', async (e) => {
    const ctx = ctxOf(e), taken = (await shellsOf(ctx.issue)).map((t) => t.name);
    let n = 1;
    while (taken.includes(`${ctx.issue}-terminal-${n}`)) n++;
    const cwd = groupOf(ctx.folder)?.cwd?.coordinator || ctx.folder;
    const r = await run(HC, ['run', '--bg', '--no-parent', '--name', `${ctx.issue}-terminal-${n}`, '--label', `shell=${ctx.issue}`, '--cwd', cwd, process.env.SHELL || 'bash']);
    return r.ok ? { ok: true, name: `terminal-${n}` } : { ok: false, status: r.said };
  });
  handle('shell:close', async (e, name) => {
    const ctx = ctxOf(e);
    if (!SHELL.test(String(name))) return { ok: false, status: 'There is no such terminal.' };
    killTerm(ctx, name);
    await run(HC, ['rm', `${ctx.issue}-${name}`]);  // rm ends it first; one already gone is the same
    return { ok: true };
  });
  // A team member's page, or a panel terminal, is a real terminal: the terminal command's "attach" (to the pty host, where
  // the session or shell lives) runs in a node-pty terminal of this window's own. Closing it detaches; the session runs on.
  handle('term:open', (e, role, cols, rows) => {
    const ctx = ctxOf(e), wc = e.sender;
    killTerm(ctx, role);
    if (!rolesIn(ctx.folder).includes(role) && !SHELL.test(String(role))) return { ok: false };
    const size = Number.isInteger(cols) && Number.isInteger(rows) ? { cols: Math.max(2, cols), rows: Math.max(2, rows) } : { cols: 80, rows: 24 };
    let p;
    try {
      p = require('@lydell/node-pty').spawn(HC, ['attach', '--history', '2000', `${ctx.issue}-${role}`],
        { name: 'xterm-256color', ...size, cwd: os.homedir(), env: { ...process.env, TERM: 'xterm-256color' } });
    } catch { return { ok: false }; }
    ctx.terms.set(role, p);
    p.onData((d) => ctx.terms.get(role) === p && !wc.isDestroyed() && wc.send('term:data', role, d));
    p.onExit(() => { if (ctx.terms.get(role) === p) { ctx.terms.delete(role); if (!wc.isDestroyed()) wc.send('term:end', role); } });
    return { ok: true };
  });
  ipcMain.on('term:input', (e, role, data) => ctxOf(e)?.terms.get(role)?.write(String(data)));
  ipcMain.on('win', (e, what) => {  // the page's own window buttons
    const w = BrowserWindow.fromWebContents(e.sender);
    if (!w) return;
    if (what === 'min') w.minimize();
    else if (what === 'max') { if (w.isMaximized()) w.unmaximize(); else w.maximize(); }
    else if (what === 'close') w.close();
  });
  ipcMain.on('term:size', (e, role, cols, rows) => {
    const t = ctxOf(e)?.terms.get(role);
    if (t && Number.isInteger(cols) && Number.isInteger(rows)) { try { t.resize(Math.max(2, cols), Math.max(2, rows)); } catch { /* it just ended */ } }
  });
  handle('term:close', (e, role) => { const ctx = ctxOf(e); if (ctx) killTerm(ctx, role); });
  handle('notify', (e, title, body) => {
    const ctx = ctxOf(e);
    if (!ctx || ctx.win.isFocused() || process.env.AI_SLOTH_HIDDEN) return;  // a hidden test run sends no notice to the user's desktop
    if (!ctx.flashing) {
      ctx.flashing = true;
      ctx.win.flashFrame(true);
      ctx.win.once('focus', () => { ctx.flashing = false; ctx.win.flashFrame(false); });
    }
    if (!Notification.isSupported()) return;
    const n = new Notification({ title, body, icon: ICON });
    n.on('click', () => { ctx.win.show(); ctx.win.focus(); });
    n.show();
  });
}

const first = groupOf(process.argv);
if (!app.requestSingleInstanceLock({ group: first })) app.quit();
else {
  app.on('second-instance', (e, argv, cwd, data) => data?.group && openGroup(data.group));
  app.on('window-all-closed', () => app.quit());
  // Quitting the app ends its sessions: the pty host stops them all. A reload or one closed window of several does not.
  // The next start brings them back with their history (ai_sloth start / resume: claude --resume). A run with another
  // terminal command (HC, a test's stand-in) does not own a host and leaves it alone.
  app.on('will-quit', () => {
    const real = (p) => { try { return fs.realpathSync(p); } catch { return p; } };
    if (real(HC) !== real(path.join(SKILL, 'scripts/hc'))) return;
    try { require('node:child_process').execFileSync(HC, ['shutdown'], { timeout: 5000, stdio: 'ignore' }); } catch { /* none was running */ }
  });
  app.whenReady().then(() => {
    protocol.handle('sloth', serve);
    handlers();
    desktopEntry();
    if (!first) {
      dialog.showErrorBox('ai_sloth', 'Start ai_sloth with the folder to work in:\n\n  ai_sloth <folder>     (or: cd <folder>, then ai_sloth)');
      return app.quit();
    }
    if (!openGroup(first)) app.quit();
  });
}

module.exports = { windows };
