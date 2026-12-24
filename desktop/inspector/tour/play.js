const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, ipcMain, screen, shell, clipboard } = require('electron');
const { driver, endOnCrash, firstWindow, sleep } = require('../../test/drive');
const { fakePtyHost, makeFixture } = require('../../test/fixture');
const inspector = require('../window');

endOnCrash();
const AUTO = !!process.env.AI_SLOTH_TOUR_AUTO, SHOTS = process.env.AI_SLOTH_TOUR_SHOTS || path.join(process.env.AI_SLOTH_INSPECT_DIR, 'rehearsal');
const RING_MS = AUTO ? 60 : 1300, PANEL = { width: 540, height: 560 };
const fx = makeFixture();
Object.assign(process.env, { HC: fx.fakeHc, FAKE_HC_DIR: fx.hcDir, CLAUDE_GROUP_PROJECTS: fx.projects, GNUPGHOME: fx.gnupg, AI_SLOTH_PTY_SOCK: fakePtyHost(fx),
  AI_SLOTH_USER_DATA: path.join(fx.root, 'user-data'), CLAUDE_GROUP_CONFIG: path.join(fx.root, 'config.json'), AI_SLOTH_CLAUDE_HOME: path.join(fx.root, 'claude-home'),
  PYTHON_KEYRING_BACKEND: 'fake_keyring.Keyring', FAKE_KEYRING_FILE: path.join(fx.root, 'keyring.json'), PYTHONPATH: path.join(__dirname, '../../test') });

const RING = `async (part, ms) => {
  const el = typeof part === 'string' ? document.querySelector(part) : part;
  if (!el) throw new Error('nothing to point at: ' + part);
  el.scrollIntoView({ block: 'nearest' });
  const r = el.getBoundingClientRect(), ring = FeedbackCard.own(M3.h('div', { popover: 'manual', class: 'pointer-events-none fixed inset-auto m-0 box-border rounded-medium border-4 border-primary bg-transparent p-0' }));
  Object.assign(ring.style, { left: r.left - 6 + 'px', top: r.top - 6 + 'px', width: r.width + 12 + 'px', height: r.height + 12 + 'px' });
  document.body.append(ring);
  ring.showPopover();
  await new Promise((done) => setTimeout(done, ms));
  ring.remove();
}`;

const t = { fx, auto: AUTO };
function helpers(wc) {
  const page = driver(wc, SHOTS), quoted = JSON.stringify;
  const honest = () => wc.ipc.removeHandler('bridge');
  const point = (part) => page.js(`await (${RING})(${quoted(part)}, ${RING_MS})`);
  Object.assign(t, page, {
    point, honest,
    pause: (ms = 1800) => sleep(AUTO ? 100 : ms),
    press: async (part) => {
      await page.until(`${part} on screen`, `!!document.querySelector(${quoted(part)})`, 15000);
      await point(part);
      await page.click(part);
      await sleep(AUTO ? 100 : 700);
    },
    pressWords: (where, words) => page.js(`const b = [...document.querySelectorAll(${quoted(where)})].find((x) => x.textContent.includes(${quoted(words)}));
      if (!b) throw new Error('nothing says ' + ${quoted(words)}); await (${RING})(b, ${RING_MS}); b.click()`),
    pretend: (answers) => {
      const real = ipcMain._invokeHandlers.get('bridge');
      honest();
      wc.ipc.handle('bridge', (e, cmd, args) => (cmd in answers ? answers[cmd](args) : real(e, cmd, args)));
    },
    settings: async (id, title) => {
      await page.js(`await Settings.open(${quoted(id)})`);
      await page.until(`the ${title} page`, `document.querySelector('#view-settings h1')?.textContent === ${quoted(title)}`);
    },
    chat: async (name = 'chat1') => {
      await page.js(`setLayout({ ...S.layout, activity: 'chat', sideOpen: true }); await readTeam(); pickChat(${quoted(name)})`);
      await page.until('the chat', `S.view === 'chat' && S.chatWith === ${quoted(name)}`);
    },
  });
}

async function openPanel(win) {
  const area = screen.getPrimaryDisplay().workArea;
  const panel = new BrowserWindow({ ...PANEL, x: area.x + area.width - PANEL.width - 16, y: area.y + area.height - PANEL.height - 40, show: !AUTO, parent: win, alwaysOnTop: true, frame: false,
    title: 'Tour feedback', webPreferences: { offscreen: AUTO, backgroundThrottling: false } });
  await panel.loadFile(path.join(__dirname, 'panel.html'));
  return driver(panel.webContents, SHOTS);
}

async function playPart(part, at, count, panel) {
  const shown = JSON.stringify({ title: part.title, about: part.about, real: part.real, pretend: part.pretend });
  await panel.js(`TourPanel.show(${at + 1}, ${count}, ${shown})`);
  if (!AUTO) await sleep(2500);
  try {
    return { found: await part.play(t) || '', fault: '' };
  } catch (error) {
    return { found: '', fault: error.message };
  }
}

async function answerTo(part, played, at, panel) {
  const said = played.fault ? `This part did not play to its end: ${played.fault}` : [played.found, 'Done. Is this right?'].filter(Boolean).join(' ');
  if (!AUTO) return panel.js(`return await TourPanel.ask(${JSON.stringify(said)})`);
  await panel.js(`TourPanel.ask(${JSON.stringify(said)}); return 1`);
  await t.shot(`part-${at + 1}`);
  await panel.shot(`panel-${at + 1}`);
  return { verdict: played.fault ? 'wrong' : 'right', words: '' };
}

async function keepAnswer(part, played, answer) {
  const picture = (await t.webContents.capturePage()).toDataURL();
  const open = answer.verdict === 'wrong' || answer.words || played.fault;
  return inspector.notes('save', { kind: 'tour', title: part.title, verdict: answer.verdict, words: answer.words, fault: played.fault, done: !open, picture: open ? picture : '' });
}

async function playAll(tour, parts, panel) {
  for (let at = 0; at < parts.length;) {
    const played = await playPart(parts[at], at, parts.length, panel), answer = await answerTo(parts[at], played, at, panel);
    if (['right', 'wrong'].includes(answer.verdict)) await keepAnswer(parts[at], played, answer);
    await t.js('Inspector.close()');
    await parts[at].after?.(t);
    if (answer.verdict === 'stop') return;
    if (answer.verdict !== 'again') at += 1;
  }
}

async function saveReport(tour, before) {
  const { notes } = await inspector.notes('list', { every: true }), numbers = notes.map((n) => n.id).filter((id) => !before.has(id));
  if (!numbers.length) return null;
  const { report } = await inspector.notes('report', { title: tour.title, numbers });
  fs.writeFileSync(process.env.AI_SLOTH_TOUR_REPORT, report.file);
  return report;
}

async function showReport(report, panel) {
  const shown = panel.js(`return await TourPanel.finish(${JSON.stringify(report)})`);
  if (AUTO) return panel.shot('panel-end');
  const next = await shown;
  if (next === 'open') await shell.openPath(report.file);
  if (next === 'copy') clipboard.writeText(`Read my review and fix what it says: ${report.file}`);
  return null;
}

const tour = require(path.resolve(process.env.AI_SLOTH_TOUR));
tour.sample?.(fx);
process.argv.push(`--group=${fx.g}`);
const { windows } = require('../../main');

async function run() {
  const { win } = await firstWindow(windows), asked = (process.env.AI_SLOTH_TOUR_PARTS || '').split(',').filter(Boolean);
  const parts = asked.length ? asked.map((n) => tour.parts[n - 1]).filter(Boolean) : tour.parts;
  helpers(win.webContents);
  t.webContents = win.webContents;
  if (AUTO) win.setContentSize(1500, 900); else { win.maximize(); win.show(); }
  await t.until('the task read', '!!S.st', 20000);
  inspector.turnOn(win, 'tour');
  await t.until('the badge', `!!document.querySelector('[data-inspect-badge]')`);
  const before = new Set((await inspector.notes('list', { every: true })).notes.map((n) => n.id)), panel = await openPanel(win);
  const closed = new Promise((done) => { win.once('closed', done); });
  const played = playAll(tour, parts, panel).catch((error) => { if (!win.isDestroyed()) throw error; });
  await Promise.race([played, closed]);
  const report = await saveReport(tour, before);
  if (report && !win.isDestroyed()) await Promise.race([showReport(report, panel).catch(() => {}), closed]);
  if (!win.isDestroyed()) win.destroy();
}

let ended = false;
app.on('before-quit', (e) => { if (!ended) e.preventDefault(); });
function end(code) {
  app.on('quit', () => { if (code) process.exit(code); });
  ended = true;
  app.quit();
}
app.whenReady().then(run).then(() => end(0), (error) => { process.stderr.write(`${error.stack}\n`); end(1); });
