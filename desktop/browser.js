'use strict';
const { BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const nodeNet = require('node:net');
const errors = require('./errors');
const { WINDOWS, browserAddress } = require('./systems');

const KEPT = 200;
const TEXT_MAX = 20000;
const FIND = `(target) => {
  const shown = (e) => e.getClientRects().length > 0;
  let hit = null;
  try { hit = document.querySelector(target); } catch { hit = null; }
  if (hit) return hit;
  const words = target.trim().toLowerCase();
  const all = [...document.querySelectorAll('a, button, input, select, textarea, label, summary, [role], [aria-label], [placeholder]')].filter(shown);
  const said = (e) => [e.getAttribute('aria-label'), e.getAttribute('placeholder'), e.innerText, e.value, e.title].map((v) => (v || '').trim().toLowerCase());
  return all.find((e) => said(e).includes(words)) || all.find((e) => said(e).some((v) => v.includes(words))) || null;
}`;

function isWeb(url) {
  return URL.canParse(url) && ['http:', 'https:'].includes(new URL(url).protocol);
}

function pageScript(body, target) {
  return `(() => { const find = ${FIND}; const el = find(${JSON.stringify(target)}); ${body} })()`;
}

function makeWindow(task) {
  const win = new BrowserWindow({
    width: 1280, height: 800, show: !process.env.AI_SLOTH_HIDDEN, autoHideMenuBar: true, title: 'ai_sloth browser',
    webPreferences: { partition: `browser-${task.name}`, contextIsolation: true, sandbox: true, nodeIntegration: false, offscreen: !!process.env.AI_SLOTH_HIDDEN },
  });
  const wc = win.webContents;
  wc.setWindowOpenHandler(({ url }) => { if (isWeb(url)) wc.loadURL(url); return { action: 'deny' }; });
  const stay = (e, url) => { if (!isWeb(url)) e.preventDefault(); };
  wc.on('will-navigate', stay);
  wc.on('will-redirect', stay);
  const keep = (list, line) => { if (list.push(line) > KEPT) list.shift(); };
  wc.on('console-message', (e) => keep(task.console, `${e.level}: ${e.message}`));
  wc.session.webRequest.onCompleted({ urls: ['<all_urls>'] }, (d) => {
    if (d.webContentsId === wc.id) keep(task.network, `${d.method} ${d.statusCode} ${d.url}`);
  });
  win.on('closed', () => { task.win = null; });
  return win;
}

async function open(task, url) {
  if (!isWeb(url)) return Promise.reject(new Error(`The browser opens only http and https addresses; ${url || 'an empty address'} is not one.`));
  if (!task.win) task.win = makeWindow(task);
  await task.win.webContents.loadURL(url);
  return `Opened ${task.win.webContents.getURL()}: ${task.win.webContents.getTitle()}`;
}

async function click(wc, target) {
  const done = await wc.executeJavaScript(pageScript('if (!el) return false; el.scrollIntoView({ block: "center" }); el.click(); return true;', target));
  return done ? `Clicked ${target}.` : null;
}

async function type(wc, target, text) {
  const focused = await wc.executeJavaScript(pageScript('const box = el?.control || el; if (!box) return false; box.focus(); return true;', target));
  if (!focused) return null;
  await wc.insertText(text);
  return `Typed into ${target}.`;
}

async function read(wc, target) {
  const body = target ? 'return el ? el.innerText : null;' : 'return document.body.innerText;';
  const text = await wc.executeJavaScript(pageScript(body, target || 'body'));
  return text === null ? null : String(text).slice(0, TEXT_MAX);
}

async function screenshot(task, folder) {
  const image = await task.win.webContents.capturePage();
  const name = `evidence/browser-${new Date().toISOString().replace(/[:.]/g, '-')}.png`;
  fs.mkdirSync(path.join(folder, 'evidence'), { recursive: true });
  fs.writeFileSync(path.join(folder, name), image.toPNG());
  return `Saved the screenshot as ${name}.`;
}

async function act(task, folder, ask) {
  const { action, target = '', text = '' } = ask;
  if (action === 'open') return open(task, target);
  if (!task.win) return Promise.reject(new Error('No page is open in the browser yet: open a URL first.'));
  const wc = task.win.webContents;
  const did = { click: () => click(wc, target), type: () => type(wc, target, text), read: () => read(wc, target), screenshot: () => screenshot(task, folder),
    console: () => task.console.join('\n') || 'Nothing in the console.', network: () => task.network.join('\n') || 'No requests yet.' }[action];
  if (!did) return Promise.reject(new Error(`The browser does not know the action ${action}.`));
  const said = await did();
  if (said === null) return Promise.reject(new Error(`Nothing on ${wc.getURL()} matches ${target}.`));
  return said;
}

function answer(task, folder, sock, line) {
  let ask;
  try { ask = JSON.parse(line); } catch (e) { return sock.end(`${JSON.stringify({ ok: false, text: `The request is not JSON: ${e.message}` })}\n`); }
  return act(task, folder, ask).then((text) => ({ ok: true, text }), (e) => ({ ok: false, text: e.message }))
    .then((reply) => sock.end(`${JSON.stringify(reply)}\n`));
}

function serve(folder) {
  // Sessions know the task by its real folder, and on Windows the address is made from that path.
  const where = browserAddress(WINDOWS ? fs.realpathSync.native(folder) : folder), clear = () => WINDOWS || fs.rmSync(where, { force: true });
  const task = { name: path.basename(folder), win: null, console: [], network: [] };
  clear();
  const server = nodeNet.createServer((sock) => {
    let buf = '';
    sock.setEncoding('utf8');
    sock.on('error', (e) => errors.record('browser', e));
    sock.on('data', (chunk) => {
      buf += chunk;
      const end = buf.indexOf('\n');
      if (end !== -1) answer(task, folder, sock, buf.slice(0, end));
    });
  });
  server.on('error', (e) => errors.record('browser', e));
  server.listen(where);
  return { close: () => { server.close(); clear(); if (task.win) task.win.destroy(); } };
}

module.exports = { serve, isWeb, act };
