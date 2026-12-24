'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const WINDOWS = process.platform === 'win32', MACOS = process.platform === 'darwin', LINUX = process.platform === 'linux';
const UTF8 = ['-X', 'utf8'];
const HERE = { platform: process.platform, env: process.env, isFile: (file) => fs.statSync(file, { throwIfNoEntry: false })?.isFile() ?? false };
const pathsOf = (platform) => (platform === 'win32' ? path.win32 : path.posix);

function pythonOf(root, platform = process.platform) {
  const local = platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python', bundled = platform === 'win32' ? 'python/python.exe' : 'python/bin/python3';
  return [bundled, local].map((name) => path.join(root, name)).find((p) => fs.existsSync(p)) || path.join(root, bundled);
}

const scriptCommand = (python, script, ...args) => [python, ...UTF8, script, ...args];

const chosenCommand = (python, chosen) => (chosen.endsWith('.py') ? scriptCommand(python, chosen) : [chosen]);

function terminalCommand(python, skill, chosen = process.env.HC) {
  if (chosen && !/(^|[\\/])scripts[\\/]hc$/.test(chosen)) return chosenCommand(python, chosen);
  return [python, '-I', ...UTF8, path.join(skill, 'scripts', 'ptyctl.py')];
}

function appCommand(python, desktop, chosen = process.env.AI_SLOTH_CLI || process.env.AI_SLOTH_BIN) {
  if (chosen && !/(^|[\\/])ai_sloth$/.test(chosen)) return chosenCommand(python, chosen);
  return scriptCommand(python, path.join(desktop, 'cli.py'));
}

const appName = (env = process.env) => (/^[a-z][a-z0-9_]{0,31}$/.test(env.AI_SLOTH_APP_NAME || '') ? env.AI_SLOTH_APP_NAME : 'ai_sloth');

function ownFolders(name, base, env = process.env) {
  if (name === 'ai_sloth' || appName({ AI_SLOTH_APP_NAME: name }) !== name) return {};
  const home = path.join(base, name);
  const own = { AI_SLOTH_APP_NAME: name, CLAUDE_GROUP_CONFIG: path.join(home, 'settings', 'config.json'), SHARED_SPACE_ROOT: path.join(home, 'tasks') };
  return Object.fromEntries(Object.entries(own).filter(([key]) => !env[key]));
}

function terminalHostAddress(env = process.env, platform = process.platform, user = os.userInfo()) {
  if (env.AI_SLOTH_PTY_SOCK) return env.AI_SLOTH_PTY_SOCK;
  if (platform === 'win32') return `\\\\.\\pipe\\${appName(env)}-pty-${user.username}`;
  const base = env.XDG_RUNTIME_DIR || path.posix.join(env.TMPDIR || env.TEMP || env.TMP || '/tmp', `ai_sloth-${user.uid}`);
  return path.posix.join(base, `${appName(env)}-pty.sock`);
}

function browserAddress(folder, platform = process.platform) {
  if (platform !== 'win32') return path.join(folder, 'browser.sock');
  const key = crypto.createHash('sha256').update(path.win32.normalize(folder).toLowerCase()).digest('hex').slice(0, 16);
  return `\\\\.\\pipe\\ai_sloth-browser-${key}`;
}

const defaultShell = (env = process.env, platform = process.platform) => (platform === 'win32' ? 'powershell.exe' : env.SHELL || 'bash');

function terminalEnvironment(env, platform = process.platform) {
  // PowerShell 7's module folders break Windows PowerShell, which finds its own when none are named.
  const dropped = platform === 'win32' ? /^(ELECTRON_RUN_AS_NODE|PSModulePath)$/i : /^ELECTRON_RUN_AS_NODE$/;
  const kept = Object.entries(env).filter(([name]) => !dropped.test(name));
  return { ...Object.fromEntries(kept), TERM: 'xterm-256color', COLORTERM: 'truecolor' };
}

function printEnvironment(python, platform = process.platform) {
  if (platform !== 'darwin') return 'command env -0';
  // Older versions of macOS have an env without -0.
  const program = `'${python.replaceAll('\'', '\'\\\'\'')}'`;
  return `${program} -I -c 'import os, sys; sys.stdout.buffer.write(b"\\0".join(k + b"=" + v for k, v in os.environb.items()))'`;
}

const slashes =(file, platform = process.platform) => (platform === 'win32' && typeof file === 'string' ? file.replaceAll('\\', '/') : file);

function inside(dir, file, platform = process.platform) {
  const at = pathsOf(platform), rest = at.relative(dir, at.resolve(file));
  return rest !== '' && rest !== '..' && !rest.startsWith(`..${at.sep}`) && !at.isAbsolute(rest);
}

function onPath(program, { env, isFile } = HERE) {
  const at = path.win32, dirs = at.dirname(program) === '.' ? String(env.PATH ?? env.Path ?? '').split(';').filter(Boolean) : [''];
  const endings = at.extname(program) ? [''] : String(env.PATHEXT || '.COM;.EXE;.BAT;.CMD').toLowerCase().split(';');
  return dirs.flatMap((dir) => endings.map((end) => at.join(dir, program + end))).find(isFile) ?? null;
}

const quoted = (word) => `"${word.replaceAll('"', '""')}"`;

function programToStart(argv, given = {}) {
  const from = { ...HERE, ...given }, [program, ...args] = argv;
  if (from.platform !== 'win32') return [program, args];
  const file = onPath(program, from) || program;
  if (!/\.(cmd|bat)$/i.test(file)) return [file, args];
  // shortcut: cmd.exe still fills in %NAME% and stops at a line break; start the .exe or script behind the .cmd when that matters
  return ['cmd.exe', `/d /s /c "${[file, ...args].map(quoted).join(' ')}"`];
}

function bashProgram(from = HERE) {
  if (from.platform !== 'win32') return 'bash';
  if (from.env.CLAUDE_CODE_GIT_BASH_PATH) return from.env.CLAUDE_CODE_GIT_BASH_PATH;
  const git = onPath('git', from);
  if (!git) return null;
  return ['..', '../..', '../../..'].map((up) => path.win32.join(git, up, 'bin/bash.exe')).find(from.isFile) ?? null;
}

function gpgHome(folder, from = HERE) {
  if (from.platform !== 'win32' || !folder) return folder;
  const gpg = onPath('gpg', from);
  if (!gpg || !from.isFile(path.win32.join(gpg, '../msys-2.0.dll'))) return folder;
  // The gpg of Git for Windows starts its agent only from a folder written the Unix way.
  return slashes(folder, 'win32').replace(/^([A-Za-z]):/, (_, drive) => `/${drive.toLowerCase()}`);
}

const systemVars = (env = process.env, platform = process.platform) => (platform === 'win32' ? { SYSTEMROOT: env.SYSTEMROOT ?? env.SystemRoot } : {});

function replaceFile(source, target) {
  try { fs.renameSync(source, target); } catch (e) {
    if (!WINDOWS || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e;
    // Windows refuses to replace a file another program has open, but lets its text be written.
    fs.copyFileSync(source, target);
    fs.rmSync(source);
  }
}

module.exports = { WINDOWS, MACOS, LINUX, pythonOf, scriptCommand, terminalCommand, appCommand, appName, ownFolders, terminalHostAddress, browserAddress,
  defaultShell, terminalEnvironment, printEnvironment, slashes, inside, onPath, programToStart, bashProgram, gpgHome, systemVars, replaceFile };
