// Live check against ONE real task (real herdr, real Claude sessions): proves what the stand-in cannot: that each
// session's own first question can be answered from the window, that an attached picture reaches the coordinator
// readable, and that a secret is encrypted with this machine's real key.
//   electron --no-sandbox --ozone-platform=x11 test/live.js --group=<group folder of a THROWAWAY task>
// It trusts the task's folder, sends one message with a picture, saves one made-up secret, and waits for the answer.
// Never run it on a task that does real work. Pictures of each stage land in test/shots-live/.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app } = require('electron');
const { driver, firstWindow, sleep } = require('./drive');

process.env.AI_SLOTH_USER_DATA = fs.mkdtempSync(path.join(process.env.SLOTH_TEST_TMP || os.tmpdir(), 'sloth-live-'));
const { windows } = require('../main.js');

const CODE = `SLOTH-${Math.floor(1000 + Math.random() * 9000)}`;

app.whenReady().then(async () => {
  let failed = 0, shot = async () => {};
  try {
    const { win, folder } = await firstWindow(windows);
    const wc = win.webContents, d = driver(wc, path.join(__dirname, 'shots-live'));
    const { js, until, key, click } = d;
    shot = d.shot;
    await js(`if (document.querySelector('#app').classList.contains('side-hidden')) document.querySelector('#side-toggle').click()`);
    await until('the team is read', `document.querySelector('#grp-team .card') !== null`, 15000);
    const roles = await js(`return [...document.querySelectorAll('#grp-team .card:not(.smith)')].map((c) => c.dataset.role)`);
    console.log(`ok   the window shows ${roles.length} session(s): ${roles.join(', ')}`);
    await shot('1-team');

    for (const role of roles) {  // a new folder: each session first asks whether the folder is trusted
      await click(`#grp-team .card[data-role="${role}"]:not(.smith)`);
      await until(`the ${role}'s live screen`, `document.querySelectorAll('#peek-screen .sl').length > 0`, 20000);
      await sleep(1800);
      if (await js(`return !document.querySelector('#prompt-card').hidden`)) {
        await shot(`2-${role}-first-question`);
        await sleep(900);  // the window waits a moment before a fresh card takes an answer
        const trusted = await js(`const b = [...document.querySelectorAll('#prompt-card .choices button')].find((x) => /Yes, I trust/.test(x.textContent)); if (b) b.click(); return !!b`);
        assert.ok(trusted, `the ${role}'s first question is the folder-trust question`);
        await until('the answer is confirmed', `((document.querySelector('#snackbar')?.textContent ?? '') + document.querySelector('#status').textContent).startsWith('✓ You answered')`, 10000);
        await until('the question is gone from its screen', `document.querySelector('#prompt-card').hidden`, 20000);
        console.log(`ok   the ${role}'s folder-trust question was answered from the window`);
      } else console.log(`ok   the ${role} asked nothing (the folder was trusted before)`);
      key('Escape');
      await until('back in the chat', `!document.querySelector('#view-chat').hidden`, 5000);
    }

    await click('#secret-add');
    await js(`document.querySelector('#secret-name').value = 'LIVE_CHECK_TOKEN'; document.querySelector('#secret-value').value = 'made-up-value-for-the-live-check'`);
    await click('#secret-save');
    await until('the secret is listed', `document.querySelector('#grp-secrets .secret .grow')?.textContent === 'LIVE_CHECK_TOKEN'`, 15000);
    const saved = fs.readFileSync(path.join(folder, 'credentials', 'LIVE_CHECK_TOKEN.gpg'));
    assert.ok(saved.length > 100 && !saved.includes('made-up-value'), 'the secret is on disk, encrypted');
    console.log('ok   a secret was saved, encrypted with this machine\'s key');

    const inbox = path.join(folder, 'inbox.jsonl');
    const notes = () => (fs.existsSync(inbox) ? fs.readFileSync(inbox, 'utf8') : '');
    const had = notes().length;
    // through the clip button's file picker, which works whether or not this window is in front (paste from the
    // system clipboard is covered by e2e.js, which needs the window in front)
    await js(`const c = document.createElement('canvas'); c.width = 520; c.height = 200; const x = c.getContext('2d');
      x.fillStyle = '#ffffff'; x.fillRect(0, 0, 520, 200); x.fillStyle = '#111111'; x.font = 'bold 64px monospace'; x.fillText(${JSON.stringify(CODE)}, 30, 120);
      const dt = new DataTransfer(); dt.items.add(new File([await new Promise((r) => c.toBlob(r, 'image/png'))], 'code.png', { type: 'image/png' }));
      const input = document.querySelector('#file'); input.files = dt.files; input.dispatchEvent(new Event('change'))`);
    await until('the picture is ready', `document.querySelectorAll('#tray .chip:not(.busy)').length === 1`, 10000);
    await d.type('This is only a check of attachments, nothing to plan or build.\nPlease open the attached picture and tell me, in one note, the exact code written in it.');
    await shot('3-picture-attached');
    key('Enter');
    await until('sent', `((document.querySelector('#snackbar')?.textContent ?? '') + document.querySelector('#status').textContent).startsWith('✓ Sent')`, 20000);
    console.log(`ok   sent a two-line message with an attached picture that shows ${CODE}`);
    await until(`a note naming ${CODE}`, () => notes().slice(had).includes(CODE), 6 * 60000);
    await until('the note shows in the window', `document.querySelector('#items').textContent.includes(${JSON.stringify(CODE)})`, 10000);
    await shot('4-answer');
    console.log(`ok   the coordinator read the picture: its note names ${CODE}`);
  } catch (e) { failed++; console.log(`FAIL ${e.message}`); await shot('fail').catch(() => {}); }
  app.exit(failed ? 1 : 0);
});
