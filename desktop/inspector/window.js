const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { ipcMain, shell } = require('electron');
const systems = require('../systems');

const FLAG = '--ai-sloth-inspect';
const NOTES = path.join(__dirname, 'notes.py');
const PAGE = ['card.js', 'page.js'];
const MOST_BYTES = 64 * 1024 * 1024;
const modes = new Map();
const reports = new Set();

function notes(action, asked = {}) {
  const [program, ...args] = systems.scriptCommand(process.env.AI_SLOTH_PY || systems.pythonOf(path.join(__dirname, '../..')), NOTES, action);
  return new Promise((resolve) => {
    const child = execFile(program, args, { windowsHide: true, encoding: 'utf8', maxBuffer: MOST_BYTES }, (error, said) => {
      if (error) return resolve({ ok: false, status: `Not done: ${error.message}` });
      const answer = JSON.parse(said);
      if (answer.report) reports.add(answer.report.file);
      return resolve(answer);
    });
    child.stdin.end(JSON.stringify(asked));
  });
}

const ANSWERS = {
  picture: async (wc) => (await wc.capturePage()).toDataURL(),
  open: async (_wc, { file }) => (reports.has(file) ? { ok: !await shell.openPath(file) } : { ok: false }),
  ...Object.fromEntries(['list', 'save', 'remove', 'report'].map((action) => [action, (_wc, asked) => notes(action, asked)])),
};

function turnOn(win, mode) {
  const wc = win.webContents;
  if (modes.has(wc.id)) return;
  if (!modes.size) {
    ipcMain.removeHandler('inspector');
    ipcMain.handle('inspector', (e, what, asked) => (modes.has(e.sender.id) && ANSWERS[what] ? ANSWERS[what](e.sender, asked) : { ok: false, status: 'Inspect mode is off.' }));
  }
  modes.set(wc.id, mode);
  const { id } = wc;
  win.on('closed', () => modes.delete(id));
  const load = () => wc.executeJavaScript(`${PAGE.map((file) => fs.readFileSync(path.join(__dirname, file), 'utf8')).join('\n')}\nInspector.start(${JSON.stringify(mode)});`);
  wc.on('did-finish-load', load);
  if (wc.getURL() && !wc.isLoading()) load();
}

module.exports = { FLAG, turnOn, notes };
