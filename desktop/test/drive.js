// Driving the real window from a test, the way a user would: run script in the page, wait for something to show,
// press keys, save a picture of the screen. Shared by e2e.js and live.js.
const fs = require('node:fs');
const path = require('node:path');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function driver(wc, shots) {
  const js = (code) => wc.executeJavaScript(`(async () => { ${code} })()`, true);
  async function until(what, check, ms = 8000) {  // check: script text for the page, or a function run here
    const end = Date.now() + ms;
    let last;
    while (Date.now() < end) {
      last = typeof check === 'function' ? await check() : await js(`return ${check}`);
      if (last) return last;
      await sleep(80);
    }
    throw new Error(`timed out waiting for: ${what} (last: ${JSON.stringify(last)})`);
  }
  return {
    js, until,
    text: (sel) => js(`return document.querySelector(${JSON.stringify(sel)})?.textContent ?? null`),
    click: (sel) => js(`const el = document.querySelector(${JSON.stringify(sel)}); if (!el) throw new Error('nothing to click: ' + ${JSON.stringify(sel)}); el.click()`),
    type: (line) => js(`const m = document.querySelector('#msg'); m.focus(); m.value = ${JSON.stringify(line)}; m.dispatchEvent(new Event('input'))`),
    // A key press as the keyboard sends it: down, the character it types (Enter types a line break), up.
    key(keyCode, modifiers = []) {
      wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
      if (keyCode === 'Enter' || (keyCode.length === 1 && !modifiers.includes('control'))) wc.sendInputEvent({ type: 'char', keyCode: keyCode === 'Enter' ? '\r' : keyCode, modifiers });
      wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
    },
    async shot(name) {
      await sleep(350);  // let fades finish
      fs.mkdirSync(shots, { recursive: true });
      fs.writeFileSync(path.join(shots, `${name}.png`), (await wc.capturePage()).toPNG());
    },
  };
}

// The first window the app opens, loaded and in front.
async function firstWindow(windows) {
  const end = Date.now() + 10000;
  while (!windows.size && Date.now() < end) await sleep(50);
  const ctx = [...windows.values()][0];
  if (!ctx) throw new Error('the app opened no window');
  if (ctx.win.webContents.isLoading()) await new Promise((r) => ctx.win.webContents.once('did-finish-load', r));
  ctx.win.focus();
  return ctx;
}

// Page script for a colour as drawn, in rgb() words: the theme's roles are made in oklch and compute as oklch.
const drawnRgb = `((c) => { const x = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d'); x.fillStyle = c; x.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = x.getImageData(0, 0, 1, 1).data; return a === 255 ? 'rgb(' + [r, g, b].join(', ') + ')' : 'rgba(' + [r, g, b, a / 255].join(', ') + ')'; })`;

module.exports = { driver, firstWindow, sleep, drawnRgb };
