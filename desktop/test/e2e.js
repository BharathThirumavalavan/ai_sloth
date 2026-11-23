// End-to-end test: the real window on a throwaway group (test/fixture.js), driven the way a user would use it.
// Run with: electron --no-sandbox --ozone-platform=x11 test/e2e.js    A picture of each screen lands in test/shots/.
// The steps build on each other (one chat, one group), so the run stops at the first one that fails.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { app, clipboard } = require('electron');
const { makeFixture } = require('./fixture');
const { driver, firstWindow, sleep } = require('./drive');

const fx = makeFixture();
Object.assign(process.env, { HC: fx.fakeHc, FAKE_HC_DIR: fx.hcDir, CLAUDE_GROUP_PROJECTS: fx.projects, GNUPGHOME: fx.gnupg,
  AI_SLOTH_USER_DATA: path.join(fx.root, 'user-data'),
  CLAUDE_GROUP_CONFIG: path.join(fx.root, 'config.json'),  // the user's own settings never reach the test: none here means the defaults
  AI_SLOTH_CLAUDE_HOME: path.join(fx.root, 'claude-home') });  // what this computer's Claude has installed: one skill and one tool
fs.mkdirSync(path.join(fx.root, 'claude-home', 'skills', 'ponytail'), { recursive: true });
fs.writeFileSync(path.join(fx.root, 'claude-home', 'skills', 'ponytail', 'SKILL.md'), '---\nname: ponytail\n---\n');
fs.writeFileSync(path.join(fx.root, 'claude-home', '.claude.json'), JSON.stringify({ mcpServers: { 'agent-smith': {} } }));
process.argv.push(`--group=${fx.g}`);
const { windows } = require('../main.js');

const SHOTS = path.join(__dirname, 'shots');
const SETTLE = 800;  // a little over the window's own wait before a fresh question card or plan takes an answer
const RULE = '─'.repeat(60);
let wc, js, until, text, click, type, key, shot;
const lastCall = () => fx.calls().at(-1);
const screen = (role, lines) => fs.writeFileSync(path.join(fx.hcDir, `${fx.issue}-${role}.screen`), lines);
const states = (change) => fs.writeFileSync(path.join(fx.hcDir, 'states.json'), JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(fx.hcDir, 'states.json'))), ...change }));
const call = (cmd, args) => js(`return window.sloth.call(${JSON.stringify(cmd)}, ${JSON.stringify(args)})`);
// An approval card as the coordinator issues one (group.sh card): checked and saved by cards.py, then named in the inbox.
const CARDS_PY = path.join(process.env.CLAUDE_GROUP_SKILL || path.join(os.homedir(), '.claude/skills/start-shared-space-group'), 'scripts/cards.py');
function newCard(spec, replaces) {
  const file = path.join(fx.root, 'spec.json');
  fs.writeFileSync(file, JSON.stringify(spec));
  const made = JSON.parse(execFileSync('python3', [CARDS_PY, 'new', fx.g, file, ...(replaces ? ['--replaces', replaces] : [])], { encoding: 'utf8' }));
  fs.appendFileSync(path.join(fx.g, 'inbox.jsonl'), `${JSON.stringify({ at: fx.at(0), from: 'coordinator', kind: 'card', card: made.id, version: made.version })}\n`);
  return made;
}
const IMPLEMENT = { type: 'approval', kind: 'implement', title: 'Build plan version 2: 1 change', why: 'Nothing is built before you approve the plan', scope: 'main issue',
  what_will_happen: ['The team makes the 1 change of the plan, on this machine only', 'No commit, push or post: each has its own card'], what_else_changes: [],
  after_approve_you_will_be_asked: ['Commit the changes, once they are built and tested'],
  exact: { plan_version: 2, areas: [{ change: 'Reminder reads the current technician', why: 'The saved copy goes stale on reassignment', also: 'Longer emails for crews' }] } };
const statusIs = async (what, start) => {
  if (what === 'sent') {  // the line before may have left "✓ Sent" on screen: let this send take the status over first
    for (let i = 0; i < 60 && await js(`return document.querySelector('#status').textContent.startsWith('✓ Sent')`); i++) await sleep(25);
  }
  return until(what, `document.querySelector('#status').textContent.startsWith(${JSON.stringify(start)})`, 30000);
};

// Page Down on the page that shows: the page must not throw, and its box scrolls when it holds more than fits (else it stays).
async function pageDown(box) {
  const sel = JSON.stringify(box);
  const room = await js(`window.pageErrors = []; window.onerror = (m) => { pageErrors.push(m); }; const b = document.querySelector(${sel}); b.scrollTop = 0; return b.scrollHeight - b.clientHeight`);
  key('PageDown');
  if (room > 0) await until(`Page Down scrolls ${box}`, `document.querySelector(${sel}).scrollTop > 0 || pageErrors.length > 0`);
  else await sleep(300);
  assert.deepEqual(await js(`return [pageErrors, document.querySelector(${sel}).scrollTop > 0]`), [[], room > 0], `Page Down on ${box}`);
}

const steps = [];
const step = (name, fn) => steps.push([name, fn]);

step('the header says the app, the task, where it runs and what waits', async () => {
  await until('notes shown', `document.querySelectorAll('#items .item').length === 7`);
  assert.equal(await text('#brand'), 'ai_sloth');
  assert.equal(await text('#name'), 'e2e');
  assert.equal(await js(`return document.title`), 'ai_sloth · e2e');
  assert.match(await text('#titlebar'), /^ai_sloth(…|.*)\/sloth-test-[^/]+\/worke2e$/, 'the top bar: the app, the folder it works in (whole when short, its end when long), the task\'s id');
  assert.equal(await text('#task'), 'Reminder emails name the wrong technician');
  assert.ok((await text('#folder')).endsWith('/work'), 'the folder the session works in shows');
  await until('the bell counts the question and the builder at a prompt', `document.querySelector('#bell').textContent.startsWith('● 2 wait for you · Q2')`);
  // the step now is a chip beside the title while the side bar is hidden; the row of steps is in the side bar only
  assert.deepEqual(await js(`return [document.querySelector('#step-chip').textContent, getComputedStyle(document.querySelector('#step-chip')).display !== 'none']`), ['REVIEW', true]);
  assert.match(await text('#alerts'), /The builder waits for your answer\./);
  // no session line at the top (who works is in the side bar); the chat still says an answer is on its way
  // what runs now is inside the pinned plan bar: one bar at the top, no separate NOW box
  await until('now, inside the plan bar', `/^●now: /.test(document.querySelector('#plan .plan-now')?.textContent || '')`);
  assert.equal(await js(`return document.querySelector('#plan .plan-head').getBoundingClientRect().left >= document.querySelector('#main').getBoundingClientRect().left`), true, 'the plan bar stays inside its pane');
  assert.equal(await js(`return document.querySelectorAll('#now .now-line').length`), 0);
  // the plan in force is pinned, so its message in the chat is a thin line, not a second bar
  assert.match(await text('#items .plan-item .plan-marker'), /^PLAN v1written \d\d:\d\d · pinned at the top$/);
  assert.deepEqual(await js(`return [getComputedStyle(document.querySelector('#working .dots i')).animationName, document.querySelector('#working').hidden, document.querySelector('#working-text').textContent]`),
    ['dot', false, 'The coordinator is working']);
  assert.ok(await js(`const i = document.querySelector('#titlebar #logo'); return i.complete && i.naturalWidth > 0`), 'the app icon shows in the window\'s top bar');
  // the page owns the top bar; the desktop's window buttons keep the right end of it
  const bar = await js(`const r = navigator.windowControlsOverlay.getTitlebarAreaRect(); return [navigator.windowControlsOverlay.visible, r.height, r.width < innerWidth, document.querySelector('#titlebar').getBoundingClientRect().right <= r.width + 1]`);
  assert.deepEqual(bar, [true, 34, true, true]);
});

step('notes render: titles, tables, bullets, links, answered and waiting questions', async () => {
  const heads = await js(`return [...document.querySelectorAll('#items .head')].map((h) => h.textContent)`);
  assert.match(heads[1], /^✓The plan is ready for your yesQ1 · ✓ answered/);
  assert.match(heads[3], /^●Question 2The change is ready, one decision for youQ2 · waiting for you/);
  assert.equal(await js(`return document.querySelectorAll('#items table').length`), 2);
  // a question still waiting reads apart: a soft red dot and the word Question; an answered one has the green tick
  const look = (i) => js(`const h = document.querySelectorAll('#items .head')[${i}]; return [getComputedStyle(h.querySelector('.dot')).color, h.querySelector('.pill').textContent, getComputedStyle(h.querySelector('.pill')).display]`);
  assert.deepEqual(await look(3), ['rgb(240, 153, 138)', 'Question 2', 'inline']);
  assert.deepEqual(await look(1), ['rgb(127, 191, 143)', '', 'none']);
  // the waiting question's top line has no coloured band, and its answer form sits in its own message, once
  assert.equal(await js(`return getComputedStyle(document.querySelectorAll('#items .head')[3]).backgroundColor`), 'rgba(0, 0, 0, 0)');
  assert.equal(await js(`return document.querySelector('#items [data-href="https://example.com/run/42"]')?.textContent`), 'https://example.com/run/42');
  assert.equal(await js(`return [...document.querySelectorAll('#items .you .bubble')].map((b) => b.textContent).join('|')`), 'yes|what does shared name lookup mean?');
  assert.deepEqual(await js(`return [document.querySelectorAll('#items .answer-form').length, document.querySelector('#items .answer-form').dataset.q, document.querySelector('#items .answer-form .eyebrow').textContent]`), [1, '2', 'YOUR ANSWER']);
  await shot('1-chat');
  await js(`S.team.team.coordinator.state = 'stopped'; paintTop()`);
  await until('the stopped line', `!!document.querySelector('#alerts .alert-cmd')`);
  assert.deepEqual(await js(`const c = document.querySelector('#alerts .alert-cmd'); return [!!c && c.textContent.endsWith('resume e2e'), c && getComputedStyle(c).marginLeft]`), [true, '6px']);
  await shot('top-stopped');
  await js(`S.team.team.coordinator.state = 'running'; paintTop()`);
});

step('the plan and its work are one bar that folds, and each change explains itself', async () => {
  assert.equal(await js(`return document.querySelector('#plan .plan-head').getAttribute('aria-expanded')`), 'false');
  // folded: the plan's state, one bar per change, and the change moving now with its step
  assert.match(await text('#plan .plan-head'), /^▸PLAN v1✓ agreed \d\d:\d\d·0 of 3 done·Reminder reads the current technician \(1\)testing(●now: .+)?$/);
  assert.deepEqual(await js(`return [...document.querySelectorAll('#plan .plan-head .bar .seg')].map((x) => x.className)`), ['seg testing', 'seg planned', 'seg planned']);
  await click('#plan .plan-head');
  // opened: each change's row says its step
  assert.deepEqual(await js(`return [...document.querySelectorAll('#plan .plan-detail tbody tr td:nth-last-child(2)')].map((x) => x.textContent)`), ['testing', 'next', 'next']);
  assert.equal(await js(`return document.querySelector('#plan .plan-head').getAttribute('aria-expanded')`), 'true');
  await click('#plan .plan-row');
  assert.match(await text('#plan .plan-why'), /asks the job for its technician at send time/);
  // the same from the keyboard: Enter on the row closes its why and opens it again
  await js(`document.querySelector('#plan .plan-row').focus()`);
  key('Enter');
  await until('Enter closes the why', `document.activeElement.matches('.plan-row') && !document.querySelector('#plan .plan-why')`);
  key('Enter');
  await until('Enter opens it again', `!!document.querySelector('#plan .plan-why')`);
  await shot('2-plan-open');
  await click('#plan .plan-head');
  assert.equal(await js(`return document.querySelector('#plan .plan-head').getAttribute('aria-expanded')`), 'false');
});

step('a typed line goes to the coordinator, numbered, and shows as the user\'s line', async () => {
  await type('is the server up?');
  key('Enter');
  await statusIs('sent', '✓ Sent to the coordinator');
  assert.deepEqual(lastCall(), ['send', 'sloth-e2e-coordinator', '[from the user, message 3] is the server up?']);
  assert.equal(fx.rows('talk-sent.jsonl').at(-1).text, 'is the server up?');
  assert.equal(await js(`return [...document.querySelectorAll('#items .you .bubble')].at(-1).textContent`), 'is the server up?');
  assert.equal(await js(`return document.querySelector('#msg').value`), '');
  // "is the server up?" ends with a question mark: it asks back, so question 2 still waits
  assert.match(await text('#bell'), /Q2/);
});

step('pasted text keeps its lines; shift+enter adds a line; enter sends all of it', async () => {
  const before = await clipboard.readText();
  await clipboard.writeText('first line\nsecond line');
  await js(`document.querySelector('#msg').focus()`);
  wc.paste();
  await until('text pasted', `document.querySelector('#msg').value === 'first line\\nsecond line'`);
  await clipboard.writeText(before);
  key('Enter', ['shift']);
  await until('new line', `document.querySelector('#msg').value === 'first line\\nsecond line\\n'`);
  await js(`const m = document.querySelector('#msg'); m.value += 'third'; m.dispatchEvent(new Event('input'))`);
  key('Enter');
  await until('sent', `document.querySelector('#msg').value === ''`);
  await until('recorded', `[...document.querySelectorAll('#items .you .bubble')].at(-1).textContent === 'first line\\nsecond line\\nthird'`);
  assert.equal(lastCall()[2], '[from the user, message 4] first line\nsecond line\nthird');
});

step('a pasted picture becomes an attachment, is saved in the group folder, and goes with the line', async () => {
  // A picture copied to the system clipboard as a picture, the way a screenshot tool or a browser's "copy image" does,
  // then a real paste. The page may use the clipboard only while its window is in front; when someone is using the
  // machine it is not, and the same picture is handed to the paste handler directly instead (and the run says so).
  const copied = await js(`document.querySelector('#msg').focus();
    const c = document.createElement('canvas'); c.width = 240; c.height = 120; const x = c.getContext('2d');
    x.fillStyle = '#167d8d'; x.fillRect(0, 0, 240, 120); x.fillStyle = '#fff'; x.font = '22px monospace'; x.fillText('screenshot', 40, 66);
    const png = await new Promise((r) => c.toBlob(r, 'image/png'));
    try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]); return true; } catch {
      const dt = new DataTransfer(); dt.items.add(new File([png], '', { type: 'image/png' }));
      document.querySelector('#msg').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
      return false;
    }`);
  if (copied) {
    assert.equal(await clipboard.has('image/png'), true, 'the picture is on the system clipboard');
    wc.paste();
  } else console.log('     note: the test window was not in front, so the picture was pasted by a stand-in, not from the system clipboard');
  await until('a ready chip', `document.querySelectorAll('#tray .chip:not(.busy)').length === 1`);
  assert.match(await text('#tray .chip-kind'), /image/);
  await shot('3-attachment-ready');
  await type('here is the screenshot');
  const rowsBefore = fx.rows('talk-sent.jsonl').length;  // the line before left "✓ Sent" on screen: wait for this line's own row
  key('Enter');
  for (let i = 0; i < 200 && fx.rows('talk-sent.jsonl').length === rowsBefore; i++) await sleep(50);
  await statusIs('sent', '✓ Sent');
  const sent = fx.rows('talk-sent.jsonl').at(-1);
  assert.equal(sent.files.length, 1);
  assert.equal(sent.files[0].kind, 'image');
  assert.ok(sent.files[0].path.startsWith(path.join(fx.g, 'attachments') + path.sep) && fs.statSync(sent.files[0].path).size > 0, 'the picture is saved in the group folder');
  assert.equal(lastCall()[2], `[from the user, message 5] here is the screenshot\n[attached by the user, open each with the Read tool: image ${sent.files[0].path}]`);
  await until('the picture shows in the chat', `(() => { const i = [...document.querySelectorAll('#items .you .thumb img')].at(-1); return i && i.complete && i.naturalWidth > 0; })()`);
  assert.equal(await js(`return document.querySelectorAll('#tray .chip').length`), 0);
});

step('copied words that carry a picture of themselves (spreadsheet cells) paste as words, not as an attachment', async () => {
  const taken = await js(`const dt = new DataTransfer(); dt.setData('text/plain', 'Name\\tTotal\\nPriya\\t42');
    dt.items.add(new File([new Uint8Array([137, 80, 78, 71])], 'image.png', { type: 'image/png' }));
    const e = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
    document.querySelector('#msg').dispatchEvent(e); return e.defaultPrevented`);
  assert.equal(taken, false, 'the paste is left to the input, which takes the words');
  await sleep(200);
  assert.equal(await js(`return document.querySelectorAll('#tray .chip').length`), 0, 'no attachment was made');
});

step('files picked from the disk are copied by their own path, and one can be taken back before sending; the page cannot name a path, and a pasted file:// line stays text', async () => {
  const a = path.join(fx.root, 'notes one.txt'), b = path.join(fx.root, 'shot.png');
  fs.writeFileSync(a, 'hello');
  fs.copyFileSync(fx.rows('talk-sent.jsonl').at(-1).files[0].path, b);
  const kept = () => fs.readdirSync(path.join(fx.g, 'attachments')).length, before = kept();
  assert.deepEqual(await js(`return [typeof window.sloth.attachPath, window.sloth.attachFile(new File(['x'], 'made-up.txt')), window.sloth.attachFile(${JSON.stringify(a)})]`),
    ['undefined', null, null], 'only a File with a place on disk is copied by its path: not a path as text, not a File the page made');
  const taken = await js(`const dt = new DataTransfer(), lines = ${JSON.stringify(`file://${encodeURI(a)}\r\nfile://${b}`)}; dt.setData('text/uri-list', lines); dt.setData('text/plain', lines);
    const e = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }); document.querySelector('#msg').dispatchEvent(e); return e.defaultPrevented`);
  await sleep(300);
  assert.deepEqual([taken, await js(`return document.querySelectorAll('#tray .chip').length`), kept()], [false, 0, before], 'pasted file:// lines are words for the input: nothing is copied');
  // the two files as the desktop's own file dialog hands them over: File objects that know their place on disk
  wc.debugger.attach('1.3');
  const { root } = await wc.debugger.sendCommand('DOM.getDocument');
  const { nodeId } = await wc.debugger.sendCommand('DOM.querySelector', { nodeId: root.nodeId, selector: '#file' });
  await wc.debugger.sendCommand('DOM.setFileInputFiles', { nodeId, files: [a, b] });
  wc.debugger.detach();
  await until('two ready chips', `document.querySelectorAll('#tray .chip:not(.busy)').length === 2`);
  assert.equal(await js(`return [...document.querySelectorAll('#tray .chip-name')].map((x) => x.textContent).join('|')`), 'notes-one.txt|shot.png');
  const saved = path.join(fx.g, 'attachments', fs.readdirSync(path.join(fx.g, 'attachments')).find((f) => f.endsWith('notes-one.txt')));
  assert.equal(fs.readFileSync(saved, 'utf8'), 'hello', 'the copy holds the file\'s own content');
  await click('#tray .chip .remove');
  await until('one chip left', `document.querySelectorAll('#tray .chip').length === 1`);
  await until('the copy taken back is deleted', () => !fs.existsSync(saved));
  assert.ok(fs.existsSync(a), 'the original file is untouched');
  key('Enter');  // files alone, no words
  await until('sent', `document.querySelectorAll('#tray .chip').length === 0 && document.querySelector('#status').textContent.startsWith('✓ Sent')`);
  assert.match(lastCall()[2], /^\[from the user, message 6\] \n\[attached by the user, open each with the Read tool: image .*shot\.png\]$/);
});

step('a video is attached with still pictures a session can look at', async () => {
  await js(`const c = document.createElement('canvas'); c.width = 320; c.height = 180; const x = c.getContext('2d');
    const stream = c.captureStream(0), track = stream.getVideoTracks()[0];  // frames are pushed by hand: a covered window paints none by itself
    const rec = new MediaRecorder(stream, { mimeType: 'video/webm' }); const parts = [];
    rec.ondataavailable = (e) => parts.push(e.data);
    const done = new Promise((r) => { rec.onstop = r; });
    rec.start();
    for (let i = 0; i < 24; i++) { x.fillStyle = 'hsl(' + i * 15 + ' 70% 45%)'; x.fillRect(0, 0, 320, 180); x.fillStyle = '#fff'; x.font = '40px monospace'; x.fillText('frame ' + i, 60, 100); track.requestFrame(); await new Promise((r) => setTimeout(r, 50)); }
    rec.stop(); await done;
    const dt = new DataTransfer(); dt.items.add(new File(parts, 'screen recording.webm', { type: 'video/webm' }));
    const input = document.querySelector('#file'); input.files = dt.files; input.dispatchEvent(new Event('change'))`);
  await until('the video chip is ready', `document.querySelectorAll('#tray .chip:not(.busy)').length === 1`, 20000);
  assert.match(await text('#tray .chip-kind'), /^video · [1-4] stills?$/);
  await type('watch this');
  key('Enter');
  await statusIs('sent', '✓ Sent');
  const f = fx.rows('talk-sent.jsonl').at(-1).files[0];
  assert.equal(f.kind, 'video');
  assert.ok(f.frames.length >= 1 && f.frames.every((p) => fs.statSync(p).size > 500), 'each still is a real picture file');
  assert.match(lastCall()[2], /video .*screen-recording\.webm \(still frames from it, in order: .*-still-1\.jpg/);
  await until('its still shows in the chat', `(() => { const i = [...document.querySelectorAll('#items .you .thumb img')].at(-1); return i && i.complete && i.naturalWidth > 0; })()`);
  await shot('4-chat-with-attachments');
});

step('when the line cannot be sent, it comes back into the input with its files', async () => {
  fs.writeFileSync(path.join(fx.hcDir, 'fail'), '');
  const n = fx.calls().length, rows = fx.rows('talk-sent.jsonl').length;
  await type('this will not go');
  key('Enter');
  await statusIs('says not sent', '✗ Not sent');
  assert.equal(await js(`return document.querySelector('#msg').value`), 'this will not go');
  assert.equal(fx.calls().length, n);
  assert.equal(fx.rows('talk-sent.jsonl').length, rows, 'nothing is recorded as sent');
  assert.equal(await js(`return document.querySelectorAll('#pending .item').length`), 0);
  fs.rmSync(path.join(fx.hcDir, 'fail'));
  await type('');
});

step('a line is never typed into a question the coordinator itself is asking', async () => {
  const was = fs.readFileSync(path.join(fx.hcDir, `${fx.issue}-coordinator.screen`), 'utf8'), n = fx.calls().length;
  screen('coordinator', `${RULE}\n Is this a project you trust?\n ❯ No, exit\n   Yes, I trust this folder\n Enter to confirm · Esc to cancel\n`);
  await type('fix the login bug');
  key('Enter');
  await statusIs('refused', '✗ Not sent. Answer the coordinator\'s question first: the amber line above.');
  assert.equal(fx.calls().length, n, 'the line would have been entered as "No, exit"');
  assert.equal(await js(`return document.querySelector('#msg').value`), 'fix the login bug');
  screen('coordinator', was);
  await type('');
});

step('the side bar: steps, changed files as a tree, the team', async () => {
  key('b', ['control']);
  await until('side bar shown', `!document.querySelector('#app').classList.contains('side-hidden')`);
  await until('changes listed', `document.querySelectorAll('#grp-changes .file').length === 2`);
  assert.equal(await js(`return [...document.querySelectorAll('#grp-changes .row')].map((r) => r.textContent).join(' / ')`),
    '›work2 files / ›app / Anames.js+3−0 / Mreminders.js+3−2');
  assert.match(await text('.group[data-group="team"]'), /coordinatorrunning ●.*builderasks you ▲.*testeridle ○/s);
  // a running session reads green, an idle one grey, one that asks amber: never the same look
  const colour = (role) => js(`return getComputedStyle(document.querySelector('#grp-team .card[data-role="${role}"] .right')).color`);
  // what is clicked is at least 24 pixels each way
  assert.deepEqual(await js(`return [...document.querySelectorAll('#secret-add, #pad-add, #task-manage, #task-new, #side-toggle, #attach, #grp-team .twist:not(.none)')].filter((b) => { const r = b.getBoundingClientRect(); return r.width < 24 || r.height < 24; }).map((b) => b.id || b.className)`), []);
  assert.deepEqual([await colour('coordinator'), await colour('builder'), await colour('tester')], ['rgb(127, 191, 143)', 'rgb(217, 178, 95)', 'rgb(150, 153, 160)']);
  // only a member with agents of its own under it (here the coordinator: a helper agent and Agent Smith) has an arrow;
  // it folds those, never the line that says what the member is doing
  assert.deepEqual(await js(`return [...document.querySelectorAll('#grp-team button.twist')].map((b) => b.dataset.twist)`), ['coordinator']);
  const kids = () => js(`return getComputedStyle(document.querySelector('#grp-team .member .member-kids')).display`);
  await click('#grp-team .twist[data-twist="coordinator"]');
  assert.equal(await kids(), 'none');
  await click('#grp-team .twist[data-twist="coordinator"]');
  assert.equal(await kids(), 'block');
  // a member shows its state and nothing else; what it is doing is in its own view
  assert.equal(await js(`return document.querySelectorAll('#grp-team .member')[2].textContent`), 'testeridle ○');
  assert.match(await text('#grp-steps .current'), /●Reviewnow/);
  await shot('5-side-bar');
});

step('a changed file opens its diff, one column or side by side; a click on a step goes back to the chat', async () => {
  await js(`[...document.querySelectorAll('#grp-changes .file')].find((f) => f.dataset.path === 'app/reminders.js').click()`);
  await until('diff rows', `document.querySelectorAll('#diff-body .dl').length > 5`);
  assert.equal(await text('#diff-path'), 'work/app/reminders.js');
  assert.equal(await text('#diff-count'), '+3 −2');
  assert.equal(await js(`return document.querySelectorAll('#diff-body .dl.add').length + '/' + document.querySelectorAll('#diff-body .dl.del').length`), '3/2');
  // an added line is a line like the others: as wide as its pane, the same text size (not the side bar's + button)
  assert.equal(await js(`const a = document.querySelector('#diff-body .dl.add'), d = document.querySelector('#diff-body .dl.del'); return a.getBoundingClientRect().width >= a.parentElement.clientWidth - 1 && getComputedStyle(a).fontSize === getComputedStyle(d).fontSize && a.getBoundingClientRect().height === d.getBoundingClientRect().height`), true);
  assert.equal(await js(`return document.querySelector('#grp-changes .file.current')?.dataset.path`), 'app/reminders.js');
  // the changes page has the find box too
  key('f', ['control']);
  await until('Ctrl+F on the changes page', `document.activeElement.closest('#view-diff .view-head .fv-find') !== null`);
  await js(`const i = document.querySelector('#view-diff .fv-find-text'); i.value = 'techs'; i.dispatchEvent(new Event('input'))`);
  assert.match(await text('#view-diff .fv-find-count'), /^1 of [2-9]$/);
  await js(`const i = document.querySelector('#view-diff .fv-find-text'); i.value = ''; i.dispatchEvent(new Event('input')); document.querySelector('#diff-body').focus()`);
  await shot('6-diff-one-column');
  await click('#diff-two-btn');
  await until('two panes', `document.querySelectorAll('#diff-body .pane').length === 2`);
  const [l, r] = await js(`return [...document.querySelectorAll('#diff-body .pane')].map((p) => p.querySelectorAll('.dl').length)`);
  assert.equal(l, r, 'both sides have the same number of rows, so they stay level');
  await shot('7-diff-side-by-side');
  // a step that was reached is a button: Plan goes to the plan's message, the others go to their place in the chat; one not reached yet is not
  assert.deepEqual(await js(`return [...document.querySelectorAll('#grp-steps .step')].map((s) => s.tagName)`), ['BUTTON', 'BUTTON', 'BUTTON', 'BUTTON', 'BUTTON', 'DIV']);
  await click('#grp-steps .step[data-step="1"]');
  await until('the chat, at the plan\'s own message, opened', `!document.querySelector('#view-chat').hidden && document.querySelector('#view-diff').hidden && document.querySelector('#items .plan-item .plan-head').getAttribute('aria-expanded') === 'true'`);
  await click('#items .plan-item .plan-head');
  await click('#grp-steps .step[data-step="0"]');
  await until('the start of the chat', `document.querySelector('#chat').scrollTop === 0`);
  // the step's own card: what was said during it, each line going to its message; "close" takes it away
  await until('the step card', `document.querySelector('#step-notes .plan-head')?.textContent.includes('message') && document.querySelectorAll('#step-notes .step-note').length > 0`);
  await shot('7b-step-card');  // twice: the hidden test window hands back the frame from before the chat faded in
  await shot('7b-step-card');
  await click('#step-notes .pin');
  await until('the step card closed', `!document.querySelector('#step-notes').childElementCount`);
  // the plan is pinned at the top until the user unpins it; its message stays in the chat, and pins it back
  await click('#plan .pin');
  await until('unpinned', `!document.querySelector('#plan').childElementCount && document.querySelector('#items .plan-item .pin').getAttribute('aria-label') === 'Pin the plan' && !!document.querySelector('#items .plan-item .pin svg')`);
  await shot('7c-plan-unpinned');
  await click('#items .plan-item .pin');
  await until('pinned again', `document.querySelector('#plan .plan-head') && document.querySelector('#items .plan-item .pin').getAttribute('aria-label') === 'Unpin the plan'`);
  await js(`document.querySelector('#chat').scrollTop = document.querySelector('#chat').scrollHeight`);
  assert.equal(await js(`return document.querySelector('#grp-changes .file.current')`), null);
});

step('a team member\'s live screen shows in colour, and typing there goes to that session only', async () => {
  await click('#grp-team .card[data-role="coordinator"]');
  await until('its screen', `document.querySelectorAll('#peek-screen .sl').length >= 6`);
  assert.equal(await js(`return [...document.querySelectorAll('#peek-screen .sl span')].find((s) => s.textContent === '3 files changed')?.style.color`), 'rgb(127, 191, 143)');
  assert.match(await text('#target'), /goes straight to the coordinator/);
  assert.equal(await js(`return document.querySelector('#peek-label').hidden`), true);
  assert.match(await text('#peek-info'), /^Last task given.*Doing now.*Helper agents.*review the change for mistakes/s);
  await click('#grp-team .card[data-role="coordinator"]');  // the member already open: back to the chat
  await until('back to the chat', `!document.querySelector('#view-chat').hidden`);
  await click('#grp-team .card[data-role="tester"]');
  await until('the tester\'s screen', `document.querySelector('#peek-screen').textContent.includes('6 passed, 0 failed')`);
  assert.ok(!(await text('#peek-info')).includes('Helper agents'), 'no helper agents: no empty block saying so');
  await type('run the crew case again');
  key('Enter');
  await statusIs('sent', '✓ Sent to the tester');
  assert.deepEqual(lastCall(), ['send', 'sloth-e2e-tester', '[from the user] run the crew case again']);
  assert.ok(!fx.rows('talk-sent.jsonl').some((r) => r.text === 'run the crew case again'), 'a line to a team member is not a line to the coordinator');
});

step('helper agents and the Agent Smith chat come from the session\'s saved transcript; a question there goes through that session', async () => {
  assert.match(await text('#grp-team'), /coordinatorrunning ●.*├review the change for mistakes\d+[smh].* ●.*agent-smithinternal1 asked/s);
  await click('#grp-team .card.smith');
  await until('the chat', `document.querySelector('#peek-screen').textContent.includes('3 of the last 5 runs never logged an end.')`);
  assert.equal(await text('#peek-name'), 'agent-smith');
  assert.match(await text('#peek-screen'), /❯ Do brief runs for Maven show a start but no end event\?\s+⎿ {2}Yes\. 3 of the last 5 runs/);
  assert.equal(await js(`return document.querySelector('#grp-team .card.current')?.classList.contains('smith')`), true);
  await shot('8a-agent-smith');
  await type('and for company 1?');
  key('Enter');
  await statusIs('sent', '✓ Sent to the coordinator for Agent Smith.');
  assert.deepEqual(lastCall(), ['send', 'sloth-e2e-coordinator', '[from the user] ask Agent Smith: and for company 1?']);
  key('Escape');
});

step('a permission question shows as a card; nothing is sent until the user chooses', async () => {
  const n = fx.calls().length;
  await click('#grp-team .card[data-role="builder"]');
  await until('the card', `!document.querySelector('#prompt-card').hidden && document.querySelectorAll('#prompt-card .choices button').length === 3`);
  assert.match(await text('#prompt-card'), /builder asks permission.*Do you want to proceed\?.*1 Yes.*2 Yes, and don't ask again for npm install.*3 No/s);
  await shot('8-permission-card');
  await sleep(2500);  // several polls pass
  assert.equal(fx.calls().length, n, 'no key was sent by the app itself');
  await type('please continue');
  key('Enter');
  await statusIs('refused', '✗ Not sent. Answer the builder\'s question first: use a button above.');
  assert.equal(fx.calls().length, n, 'a typed line never lands in a prompt');
  await type('');
});

step('two questions in a row with the same choices: an answer reaches only the one that was on screen', async () => {
  const n = fx.calls().length;
  const shown = await js(`return document.querySelector('#prompt-card .card-text').textContent`);
  assert.equal(shown, 'Do you want to proceed?');
  // the session moves on to a second question with the very same choices before the window has read its screen again
  const first = (await call('peek', { role: 'builder' })).prompt.id;
  screen('builder', '● Bash(rm -rf build)\n  Do you want to proceed?\n  ❯ 1. Yes\n    2. Yes, and don\'t ask again for npm install\n    3. No\n');
  const stale = await call('answer', { role: 'builder', n: '1', prompt_id: first });
  assert.deepEqual([stale.ok, stale.status], [false, 'Not sent: that prompt is no longer on its screen.']);
  assert.equal(fx.calls().length, n, 'the yes meant for npm install did not approve rm -rf');
  const second = (await call('peek', { role: 'builder' })).prompt.id;
  assert.notEqual(second, first, 'the second question is a different question, though its choices read the same');
  await until('the card is the second question\'s', `document.querySelector('#prompt-card')._key?.includes(${JSON.stringify(second)})`, 4000);
  key('1');  // the card changed a moment ago: a key already on its way must not answer it
  await sleep(300);
  assert.equal(fx.calls().length, n, 'a key pressed just as the card changed is not an answer');
  await sleep(SETTLE);
  key('1');
  await statusIs('answered', '✓ You answered: 1. Yes');
  assert.deepEqual(lastCall(), ['keys', 'sloth-e2e-builder', '1']);
  await until('the card goes away and stays away', `document.querySelector('#prompt-card').hidden`);
  await sleep(1500);
  assert.equal(await js(`return document.querySelector('#prompt-card').hidden`), true);
  key('Escape');
  // question 2 was answered by the plain reply sent earlier, so with the builder moving again nothing waits
  await until('the bell no longer counts the builder', `document.querySelector('#bell').textContent === '○ nothing waits for you'`);
});

step('a choice list without numbers (trust this folder?) is answered with the keys that reach the chosen option', async () => {
  screen('tester', `${RULE}\n Accessing workspace:\n /home/someone/project\n Quick safety check: Is this a project you created or one you trust?\n Security guide\n\n ❯ No, exit\n   Yes, I trust this folder\n\n Enter to confirm · Esc to cancel\n`);
  states({ tester: 'blocked' });
  await click('#grp-team .card[data-role="tester"]');
  await until('the card', `!document.querySelector('#prompt-card').hidden && document.querySelectorAll('#prompt-card .choices button').length === 2`);
  assert.match(await text('#prompt-card'), /tester asks you to choose.*Accessing workspace:.*\/home\/someone\/project.*Is this a project you created or one you trust\?.*1 No, exit2 Yes, I trust this folder/s);
  await shot('8b-choice-list');
  await sleep(SETTLE);
  await click('#prompt-card .choices button[data-choice="2"]');
  await statusIs('answered', '✓ You answered: 2. Yes, I trust this folder');
  assert.deepEqual(lastCall(), ['keys', 'sloth-e2e-tester', 'down', 'enter']);
  key('Escape');
});

step('yes agrees a plan only while that plan is on the screen, and only the version shown', async () => {
  const n = fx.calls().length;
  fs.rmSync(path.join(fx.g, 'plan-approvals.jsonl'));
  await until('the plan waits and opens', `document.querySelector('#plan .plan-head')?.textContent.includes('⏳ waits for your yes') && document.querySelector('#plan .plan-head').getAttribute('aria-expanded') === 'true'`);
  assert.equal(await js(`return document.querySelector('#msg').placeholder`), 'Type yes to agree the plan, or say what to change');
  await shot('9-plan-waiting');
  // a file's diff is a page for reading: no message box and no pinned question there, so nothing can be answered unseen
  await js(`[...document.querySelectorAll('#grp-changes .file')][0].click()`);
  await until('the diff', `!document.querySelector('#view-diff').hidden`);
  assert.deepEqual(await js(`return [document.querySelector('#composer').hidden, document.querySelector('#card').hidden]`), [true, true]);
  // and a yes that reaches the bridge without the plan having been on screen is refused there too
  const unseen = await call('send', { line: 'yes', plan_version: null });
  assert.deepEqual([unseen.ok, unseen.status], [false, 'Not sent as a yes: the plan is not on your screen. Press Esc for the chat, read the plan, then type yes.']);
  assert.equal(fx.calls().length, n);
  assert.equal(fs.existsSync(path.join(fx.g, 'plan-approvals.jsonl')), false, 'the plan is not agreed');
  key('Escape');
  await until('the chat, with its message box back', `!document.querySelector('#view-chat').hidden && !document.querySelector('#composer').hidden`);
  await sleep(SETTLE);
  await type('yes, go ahead');
  key('Enter');
  await statusIs('agreed', '✓ Plan version 1 agreed and sent to the coordinator.');
  assert.match(lastCall()[2], /^\[from the user, message \d+\] yes — approves plan version 1 \(their words: "yes, go ahead"\)$/);
  assert.deepEqual(fx.rows('plan-approvals.jsonl').map((r) => [r.version, r.text]), [[1, 'yes, go ahead']]);
  await until('the plan row says agreed and folds', `document.querySelector('#plan .plan-head').textContent.includes('agreed') && document.querySelector('#plan .plan-head').getAttribute('aria-expanded') === 'false'`);
});

step('a new question arrives by itself and is answered in its own box: one choice, several choices, or typed', async () => {
  const ask = async (text, answer) => {
    await sleep(1100);  // times are kept to the second: the question must be later than the last line sent
    fs.appendFileSync(path.join(fx.g, 'inbox.jsonl'), `${JSON.stringify({ at: fx.at(0), from: 'tester', kind: 'question', text, report: null, ...(answer ? { answer } : {}) })}\n`);
  };
  const before = await js(`return document.querySelectorAll('#items .note').length`);
  await ask('**Re-test passed**\n- 6 of 6 passed\n**What I need from you:**\n- Stop the test server?\n- It still runs on port 5199', { type: 'one', choices: ['Yes, stop it', 'No, leave it running'] });
  await until('the note shows without a click', `document.querySelectorAll('#items .note').length === ${before + 1}`, 3000);
  assert.match(await js(`return [...document.querySelectorAll('#items .head')].at(-1).textContent`), /^●Question 3Re-test passed · from the testerQ3 · waiting for you/);
  await until('the bell and the answer form in the message', `document.querySelector('#bell').textContent === '● 1 waits for you · Q3' && document.querySelector('#items > :last-child .answer-form')?.dataset.q === '3'`);
  assert.deepEqual(await js(`return [...document.querySelectorAll('#items .answer-form .ask-choice')].map((l) => [l.querySelector('input').type, l.textContent])`), [['radio', 'Yes, stop it'], ['radio', 'No, leave it running']]);
  await click('#items .answer-form .ask-send');
  await statusIs('nothing chosen yet', '✗ Choose or type an answer first.');
  await js(`document.querySelector('#items .answer-form .ask-choice input').click(); document.querySelector('#items .answer-form .ask-text').value = 'after the run finishes'`);
  await shot('12a-question-with-choices');
  await click('#items .answer-form .ask-send');
  await until('nothing waits', `document.querySelector('#bell').textContent === '○ nothing waits for you' && !document.querySelector('#items .answer-form')`);
  assert.match(lastCall()[2], /^\[from the user, message \d+\] Q3: Yes, stop it — after the run finishes$/);
  assert.equal(await js(`return [...document.querySelectorAll('#items .you .bubble')].at(-1).textContent`), 'Q3: Yes, stop it — after the run finishes');
  assert.match(await js(`return [...document.querySelectorAll('#items .head')].at(-1).textContent`), /Q3 · ✓ answered/);

  await ask('**Which reminders get the fix**\n**What I need from you:**\n- Which kinds of reminder should change?', { type: 'many', choices: ['Emails', 'Texts', 'Calendar invites'] });
  await until('question 4 has its form', `document.querySelectorAll('#items .answer-form .ask-choice input[type=checkbox]').length === 3`);
  await js(`const boxes = document.querySelectorAll('#items .answer-form .ask-choice input'); boxes[0].click(); boxes[2].click(); document.querySelector('#items .answer-form .ask-text').focus()`);
  key('Enter');  // Enter in the answer box sends it
  await until('question 4 is answered', `!document.querySelector('#items .answer-form')`);
  assert.match(lastCall()[2], /^\[from the user, message \d+\] Q4: Emails; Calendar invites$/);

  await ask('**A name for the branch**\n**What I need from you:**\n- What should the branch be called?');
  await until('question 5 has a box to type in', `document.querySelector('#items .answer-form .ask-text')?.placeholder === 'Type your answer here' && document.querySelectorAll('#items .answer-form .ask-choice').length === 0`);
  await js(`document.querySelector('#items .answer-form .ask-text').value = 'fix/reminder-names'`);
  await click('#items .answer-form .ask-send');
  await until('question 5 is answered', `!document.querySelector('#items .answer-form')`);
  assert.match(lastCall()[2], /^\[from the user, message \d+\] Q5: fix\/reminder-names$/);
});

step('a secret is saved encrypted, listed by name only, usable by a session, and can be deleted', async () => {
  const secret = 'tok-4f9a-NOT-A-REAL-ONE', file = path.join(fx.g, 'credentials', 'ACCESS_TOKEN.gpg');
  assert.match(await text('.group[data-group="secrets"]'), /Secrets\s*\+\s*$/, 'an empty list shows only its + (nothing that cannot be acted on)');
  await click('#secret-add');
  await until('the dialog', `!document.querySelector('#secret').hidden`);
  // Tab goes round inside the box (name, value, the tick box, Cancel, Save) and never to the window behind it
  for (let i = 0; i < 6; i++) key('Tab');
  await until('six Tabs end on the second field', `document.activeElement.id === 'secret-value'`);
  assert.equal(await js(`return document.querySelector('#secret-value').type`), 'password');
  await js(`document.querySelector('#secret-name').value = 'my token'; document.querySelector('#secret-value').value = ${JSON.stringify(secret)}`);
  await click('#secret-save');
  await until('a bad name is refused', `document.querySelector('#secret-error').textContent.startsWith('Use letters, digits and _ only')`);
  await js(`document.querySelector('#secret-name').value = 'ACCESS_TOKEN'`);
  await shot('12-secret-dialog');
  await click('#secret-save');
  await until('saved and listed', `document.querySelector('#secret').hidden && document.querySelector('#grp-secrets .secret .grow')?.textContent === 'ACCESS_TOKEN'`);
  assert.ok(!fs.readFileSync(file).includes(secret), 'the file on disk does not hold the value');
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.ok(!(await js(`return document.documentElement.innerHTML`)).includes(secret), 'the value is nowhere in the window');
  assert.deepEqual((await js(`return window.sloth.secrets()`)).map((s) => Object.keys(s).sort().join()), ['name,saved,shared']);
  // a session's way to it: source the task's secrets.sh inside the command that needs it
  const got = execFileSync('bash', ['-c', `source "${fx.g}/secrets.sh" && printf %s "$ACCESS_TOKEN"`], { encoding: 'utf8' });
  assert.equal(got, secret);
  // a secret for every task: kept beside the tasks, marked in the list, and found by any task's secrets.sh
  await click('#secret-add');
  await js(`document.querySelector('#secret-name').value = 'SHARED_KEY'; document.querySelector('#secret-value').value = 'for-all-tasks'; document.querySelector('#secret-shared').click()`);
  await click('#secret-save');
  await until('listed with the mark for every task', `document.querySelector('#grp-secrets .secret.shared .grow')?.textContent === 'SHARED_KEY' && document.querySelector('#grp-secrets .secret.shared .mark').dataset.kind === 'shared'`);
  assert.ok(fs.existsSync(path.join(fx.root, 'shared-secrets', 'SHARED_KEY.gpg')), 'kept beside the tasks, not inside one');
  assert.equal(execFileSync('bash', ['-c', `source "${fx.g}/secrets.sh" && printf %s "$SHARED_KEY"`], { encoding: 'utf8' }), 'for-all-tasks');
  await click('#grp-secrets [data-ask="all:SHARED_KEY"]');
  await until('asks, naming every task', `document.querySelector('#grp-secrets .secret.asking')?.textContent.startsWith('Delete SHARED_KEY for every task?')`);
  await click('#grp-secrets [data-remove="SHARED_KEY"]');
  await statusIs('deleted for every task', '✓ Deleted the secret SHARED_KEY for every task.');
  await until('gone from the list', `[...document.querySelectorAll('#grp-secrets .secret')].every((r) => !r.textContent.includes('SHARED_KEY'))`);
  assert.equal(fs.existsSync(path.join(fx.root, 'shared-secrets', 'SHARED_KEY.gpg')), false);
  await shot('13-secrets-in-side-bar');
  await click('#grp-secrets [data-ask="one:ACCESS_TOKEN"]');
  await until('asks first', `document.querySelector('#grp-secrets .secret.asking')?.textContent.startsWith('Delete ACCESS_TOKEN?')`);
  assert.ok(fs.existsSync(file), 'nothing is deleted before the yes');
  await click('#grp-secrets [data-remove="ACCESS_TOKEN"]');
  await until('deleted', () => !fs.existsSync(file));
  await until('the list is empty again', `document.querySelectorAll('#grp-secrets .secret').length === 0`);
});

step('the app refuses what the user did not see, and what is not this group\'s', async () => {
  const n = fx.calls().length;
  // the plan changed to version 2 while the window still showed version 1: a yes must not agree text the user never saw
  fs.writeFileSync(path.join(fx.g, 'plan.md'), `version: 2\nwritten: ${fx.at(0)}\n---\n**What I understood:** something else entirely\n`);
  const stale = await call('send', { line: 'yes', plan_version: 1 });
  assert.deepEqual([stale.ok, stale.status], [false, 'The plan just changed to version 2. Read it, then type yes again.']);
  assert.deepEqual(fx.rows('plan-approvals.jsonl').map((r) => r.version), [1], 'version 2 is not agreed');
  // a choice for a prompt that is no longer on that session's screen
  const gone = await call('answer', { role: 'tester', n: '1', prompt_id: 'made-up' });
  assert.deepEqual([gone.ok, gone.status], [false, 'Not sent: that prompt is no longer on its screen.']);
  // a file outside this group's attachments, a folder that is not one of its repositories, a request that does not exist
  assert.equal((await call('send', { line: 'x', files: [{ path: '/etc/hostname', name: 'hostname', kind: 'file' }] })).status, 'Not sent: an attachment is not in this group\'s folder.');
  assert.equal((await call('diff', { repo: '/etc', path: 'hostname' })).error, 'not one of this group\'s repositories');
  assert.equal((await call('rm', {})).error, 'unknown request: rm');
  assert.equal(fx.calls().length, n, 'none of these reached a session');
  await until('the window shows the new plan, waiting', `document.querySelector('#plan .plan-head')?.textContent.includes('PLAN v2⏳ waits for your yes')`);
});

step('an approval card shows the action word for word; a typed yes approves nothing; Change sends your words back', async () => {
  fs.writeFileSync(path.join(fx.g, 'group.json'), JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(fx.g, 'group.json'))), front: 'ai_sloth' }));
  const n = fx.calls().length, c1 = newCard(IMPLEMENT);
  assert.deepEqual([c1.id, c1.version], ['c1', 1]);
  await until('the card is pinned above the input', `!document.querySelector('#card').hidden && document.querySelector('#card .title')?.textContent === 'Build plan version 2: 1 change'`);
  await click('#card [data-step="approve"]');  // the card appeared this instant: a click already on its way is not an answer
  await sleep(150);
  assert.equal(fx.rows('card-answers.jsonl').length, 0, 'a click in the card\'s first moment approves nothing');
  assert.match(await text('#card'), /^ApprovalBuild plan version 2: 1 changecard c1 · version 1 · main issueNothing is built before you approve the plan.*What will happen.*on this machine only.*Asked next.*#What changesWhyWhat else it changes1Reminder reads the current technicianThe saved copy goes stale on reassignmentLonger emails for crewsPlan version 2\. A changed plan asks again\.ApproveChangeReject/s);
  await until('the bell names the card', `document.querySelector('#bell').textContent === '● 1 waits for you · card c1'`);
  assert.equal(await js(`return getComputedStyle(document.querySelector('#card .pill')).backgroundColor`), 'rgb(217, 178, 95)', 'an approval is amber, never the questions\' red');
  await shot('14-approval-card');
  await type('yes');
  key('Enter');
  await statusIs('a typed yes is refused', '✗ Not sent: a typed yes approves nothing here. Use Approve on the card (Build plan version 2: 1 change).');
  assert.equal(fx.calls().length, n);
  assert.deepEqual(fx.rows('plan-approvals.jsonl').map((r) => r.version), [1], 'the plan is not agreed by typing');
  await type('');
  await sleep(SETTLE);
  await click('#card [data-step="change"]');
  await until('the change box', `document.querySelector('#card-text') !== null`);
  await js(`document.querySelector('#card-text').value = 'only the email, not the texts'`);
  await click('#card [data-answer="change"]');
  await statusIs('recorded', '✓ Change asked: Build plan version 2: 1 change.');
  assert.deepEqual(lastCall(), ['send', 'sloth-e2e-coordinator', '[from the user, card c1 version 1 (implement)] Change: only the email, not the texts']);
  assert.deepEqual(fx.rows('card-answers.jsonl').map((r) => [r.id, r.version, r.hash, r.choice, r.text, r.by]), [['c1', 1, c1.hash, 'change', 'only the email, not the texts', 'window']]);
  await until('the card leaves the pinned place', `document.querySelector('#card').hidden`);
  assert.match(await js(`return [...document.querySelectorAll('#items .card-row')].at(-1).textContent`), /^✏️ApprovalBuild plan version 2: 1 changecard c1 · version 1 · Change asked/);
});

step('a changed card is a new version; Approve counts for exactly that version, once, and lets building start', async () => {
  const first = fx.rows('card-answers.jsonl')[0], v2 = newCard({ ...IMPLEMENT, title: 'Build plan version 2: the email only',
    exact: { plan_version: 2, areas: [{ change: 'Reminder emails read the current technician; texts stay as they are', why: 'The saved copy goes stale on reassignment' }] } }, 'c1');
  assert.deepEqual([v2.id, v2.version], ['c1', 2]);
  await until('version 2 is pinned', `document.querySelector('#card .right')?.textContent.startsWith('card c1 · version 2')`);
  const stale = await call('card_answer', { id: 'c1', version: 1, hash: first.hash, choice: 'approve' });
  assert.deepEqual([stale.ok, stale.status], [false, 'Not recorded: this card changed or was answered already. Look at the card that is on screen now.']);
  const forged = await call('card_answer', { id: 'c1', version: 2, hash: first.hash, choice: 'approve' });
  assert.equal(forged.ok, false, 'an answer that carries the fingerprint of other content (version 1\'s) is refused');
  await sleep(SETTLE);
  await click('#card [data-step="approve"]');
  await statusIs('approved', '✓ Approved: Build plan version 2: the email only.');
  assert.deepEqual(lastCall(), ['send', 'sloth-e2e-coordinator', '[from the user, card c1 version 2 (implement)] Approve']);
  assert.deepEqual(fx.rows('plan-approvals.jsonl').map((r) => [r.version, r.text]).at(-1), [2, 'approved card c1 version 2']);
  await until('the plan row says agreed', `document.querySelector('#plan .plan-head').textContent.includes('PLAN v2✓ agreed')`);
  const again = await call('card_answer', { id: 'c1', version: 2, hash: v2.hash, choice: 'reject' });
  assert.equal(again.ok, false, 'a card is answered once');
  assert.equal(fx.rows('card-answers.jsonl').length, 2);
  // the coordinator's next step, as it runs it after "Approve"
  assert.match(execFileSync('python3', [CARDS_PY, 'do', fx.g, 'c1'], { encoding: 'utf8' }), /^building may start: plan version 2 is approved for local edits/);
  assert.match(fs.readFileSync(path.join(fx.g, 'points/1.md'), 'utf8'), /Approved for local edits: .* card c1 version 2, plan version 2/);
  await until('its row in the chat says done', `/^approved by you · \\d\\d:\\d\\d · done$/.test([...document.querySelectorAll('#items .card-row .right')].at(-1).textContent)`);
  // one rounded box, green once approved
  assert.deepEqual(await js(`const s = getComputedStyle([...document.querySelectorAll('#items .card-row')].at(-1)); return [s.borderRadius, s.borderColor, s.backgroundColor]`), ['8px', 'rgb(44, 63, 49)', 'rgb(28, 35, 30)']);
  await shot('card-approved');
  // each step the user let happen says so, from the record: Plan and Build by the plan's card, approved by the user
  await until('Plan and Build say who approved them', `(() => { const t = [...document.querySelectorAll('#grp-steps .step')].map((r) => r.querySelector('.step-tag')?.textContent || '');
    return /^you · \\d\\d:\\d\\d$/.test(t[1]) && /^you · \\d\\d:\\d\\d$/.test(t[2]) && t.filter(Boolean).length === 2; })()`);
  // and the other two kinds of tag, from cards made up here: one waiting, one approved by the window by itself
  assert.deepEqual(await js(`const real = S.st.cards, card = (o) => ({ kind: 'implement', newest: true, exact: {}, ...o });
    S.st.cards = [card({ id: 'x1', state: 'waiting' })]; const waiting = [approvalTag('plan_agreed'), approvalTag('building')].map((t) => t?.text);
    S.st.cards = [card({ id: 'x2', state: 'used', auto: true, answered_at: '2026-11-23T10:05:00Z' }), card({ id: 'x3', state: 'waiting', exact: { point: 2 } })];
    const auto = [approvalTag('plan_agreed').text.startsWith('auto · '), approvalTag('building').text, approvalTag('tested')];
    S.st.cards = real; return [waiting, auto]`), [['needs you', 'needs you'], [true, 'needs you', null]]);
  await shot('steps-tags');
  await js(`[...document.querySelectorAll('#items .card-row .ap-head')].at(-1).click()`);
  assert.match(await js(`return [...document.querySelectorAll('#items .card-row .ap-details')].at(-1).textContent`), /What will happen.*texts stay as they are.*Plan version 2/s, 'what was approved can be read again');
  // the card's title line folds from the keyboard too
  await js(`[...document.querySelectorAll('#items .card-row .ap-head')].at(-1).focus()`);
  key('Enter');
  await until('Enter folds the card', `[...document.querySelectorAll('#items .card-row .ap-details')].at(-1).hidden`);
});

step('what leaves this machine asks once more before it is approved, and a card\'s text is shown as text', async () => {
  const before = fx.rows('card-answers.jsonl').length;
  newCard({ type: 'approval', kind: 'slack-message', title: 'Tell the releases channel it is merged', why: 'The pull request is merged', scope: 'main issue',
    what_will_happen: ['Send the message below to the channel'], what_else_changes: [],
    exact: { channel: 'C123', channel_name: '#releases', text: '<img src=x onerror=alert(1)> Merged: reminders name the booked technician.', account: 'your own Slack account' } });
  await until('the card', `document.querySelector('#card .title')?.textContent === 'Tell the releases channel it is merged'`);
  assert.equal(await js(`return document.querySelector('#card pre').textContent`), '<img src=x onerror=alert(1)> Merged: reminders name the booked technician.');
  assert.equal(await js(`return document.querySelectorAll('#card img, #card script').length`), 0, 'markup in a card is never built into the page');
  await sleep(SETTLE);
  await click('#card [data-step="approve"]');
  // where it really goes is the id, which is what is checked when the post is made; the name is the session's own and is marked so
  const SAID = (name, real) => `Named${name} (the session's own words, not checked: ${real})`;
  assert.deepEqual(await js(`return [...document.querySelectorAll('#card .ap-exact .kv')].map((x) => x.textContent)`),
    ['Sent tothe channel with the id C123', SAID('#releases', 'the message goes to the id above'), 'Sent fromyour own Slack account']);
  assert.deepEqual(await js(`return exactBlock({ kind: 'linear-comment', exact: { issue: 'PLA-12', issue_title: 'Some other issue', account: 'you', body: 'b' } }).slice(0, 2).map((x) => x.textContent)`),
    ['IssuePLA-12', SAID('Some other issue', 'the issue is the one with the key above')]);
  await until('the second look', `document.querySelector('#card .ap-confirm')?.textContent === 'Send this message to the channel with the id C123 (the session names it #releases) from your own Slack account?'`);
  assert.equal(fx.rows('card-answers.jsonl').length, before, 'nothing is approved by the first click');
  await shot('15-confirm-step');
  await click('#card [data-answer="approve"]');
  await statusIs('approved', '✓ Approved: Tell the releases channel it is merged.');
  assert.deepEqual(fx.rows('card-answers.jsonl').map((r) => [r.id, r.kind, r.choice]).at(-1), ['c2', 'slack-message', 'approve']);
});

step('three positions for a run: Hands on is the start; Moderate does work on this machine by itself and still asks before anything is sent; Vibe frenzy does every kind; permissions and a restart end it', async () => {
  const slack = (text) => newCard({ type: 'approval', kind: 'slack-message', title: `Tell the channel: ${text}`, why: 'The pull request is merged', scope: 'main issue',
    what_will_happen: ['Send the message below to the channel'], what_else_changes: [], exact: { channel: 'C123', channel_name: '#releases', text, account: 'your own Slack account' } });
  const answers = () => fx.rows('card-answers.jsonl').map((r) => [r.id, r.choice, r.by]);
  const chip = `document.querySelector('#mode-chip').textContent`, picked = `document.querySelector('#mode-box input:checked')?.value`;
  assert.deepEqual(await js(`return [${chip}, document.querySelector('#mode-chip').classList.contains('vibe')]`), ['HANDS-ON', false]);
  const a = slack('first');
  await until('the card, hands on', `document.querySelector('#card .title')?.textContent === 'Tell the channel: first'`);
  assert.deepEqual(await js(`return [document.querySelector('#card [data-step="approve"]').textContent, document.querySelector('#card [data-step="always"]')]`), ['Approve', null]);
  // the box: three positions, one line each; the one in use cannot be chosen again; Cancel changes nothing
  await click('#mode-chip');
  await until('the box, on the position in use', `!document.querySelector('#mode').hidden && document.querySelector('#mode-box h2').textContent === 'How much the team does by itself' && ${picked} === 'hands'`);
  // the rows are names only; one line under them says what the picked one does, in the slider's words; nothing else
  // is written there (no "null", no "Lasts until…" line)
  const boxSays = `[[...document.querySelectorAll('#mode-box .mode-level')].map((x) => x.textContent), [...document.querySelectorAll('#mode-box .mode-about')].map((x) => x.textContent),
    document.querySelector('#mode-box').textContent.includes('null'), document.querySelector('#mode-box').textContent.includes('Lasts until')]`;
  const rows = ['Hands on', 'Moderate', 'Vibe frenzy'];
  assert.deepEqual(await js(`return [${boxSays}, document.querySelector('#mode-box [data-mode="hands"]').disabled]`), [[rows, ['Asks you for everything, every time.'], false, false], true]);
  await shot('mode-box-hands');
  for (const [id, line] of [['moderate', 'Builds and commits without asking. Asks before sending anything outside.'], ['vibe', 'Builds and commits without asking. Sends outside after you approve the first of each kind.']]) {
    await click(`#mode-box input[value="${id}"]`);
    await until(`its one line for ${id}`, `document.querySelector('#mode-box .mode-about')?.textContent === ${JSON.stringify(line)}`);
    assert.deepEqual(await js(`return ${boxSays}`), [rows, [line], false, false]);
    await shot(`mode-box-${id}`);
  }
  await until('its button', `document.querySelector('#mode-box [data-mode="vibe"]').textContent === 'I accept: use Vibe frenzy'`);
  await click('#mode-box [data-mode="stay"]');
  await until('closed, still hands on', `document.querySelector('#mode').hidden && ${chip} === 'HANDS-ON'`);
  assert.deepEqual(await js(`return Promise.all([window.sloth.mode.set('moderate', false), window.sloth.mode.set('nonsense', true)]).then((r) => r.map((x) => [x.ok, x.level]))`), [[false, 'hands'], [false, 'hands']], 'the app itself refuses a switch that was not accepted, and a position it does not know');
  assert.equal(await js(`return window.sloth.cardAlways('${a.id}', 1, '${a.hash}').then((r) => r.ok)`), false, 'nothing is approved always while hands on');
  // Moderate: what stays on this machine is the window's to approve; a message to send still waits for the user's own click
  await click('#mode-chip');
  await click('#mode-box input[value="moderate"]');
  await click('#mode-box [data-mode="moderate"]');
  await until('Moderate shows in the footer', `${chip} === 'MODERATE' && document.querySelector('#mode').hidden`);
  assert.deepEqual(await js(`return window.sloth.mode.get().then((m) => [m.level, m.always])`), ['moderate', ['implement', 'commit']]);
  await sleep(SETTLE);
  assert.deepEqual(await js(`return [document.querySelector('#card .title').textContent, document.querySelector('#card [data-step="always"]')]`), ['Tell the channel: first', null], 'Moderate: the message still waits');
  assert.deepEqual(await js(`return Promise.all([window.sloth.cardAuto('${a.id}', 1, '${a.hash}'), window.sloth.cardAlways('${a.id}', 1, '${a.hash}')]).then((r) => r.map((x) => x.ok))`), [false, false], 'and the page cannot have it sent');
  assert.equal(answers().some((r) => r[0] === a.id), false);
  // Vibe frenzy: nothing is sent by itself at first; the waiting message's card now offers Approve always, and asks once more
  await click('#mode-chip');
  await click('#mode-box input[value="vibe"]');
  await click('#mode-box [data-mode="vibe"]');
  await until('Vibe frenzy shows in the footer', `${chip} === 'VIBE FRENZY' && document.querySelector('#mode-chip').classList.contains('vibe')`);
  await until('the card now offers Approve always', `document.querySelector('#card [data-step="always"]')?.textContent === 'Approve always' && document.querySelector('#card [data-step="approve"]').textContent === 'Approve this once'`);
  await sleep(SETTLE);
  assert.equal(answers().some((r) => r[0] === a.id), false, 'a message is never sent by the switch alone');
  await click('#card [data-step="always"]');
  await until('it asks once more', `document.querySelector('#card .ap-confirm')?.textContent.startsWith('Approve this one, and every later Slack message of this task without asking')`);
  await click('#card [data-answer="always"]');
  await statusIs('approved', '✓ Approved: Tell the channel: first.');
  assert.deepEqual(answers().at(-1), [a.id, 'approve', 'window'], 'the card on screen is the user\'s own approval');
  assert.deepEqual(await js(`return window.sloth.mode.get().then((m) => m.always)`), ['implement', 'commit', 'slack-message']);
  // a later card of that kind: approved by the window with no click, and the chat and the coordinator are told it was automatic
  const b = slack('second');
  await until('approved automatically, and the chat says so', `[...document.querySelectorAll('#items .card-row .right')].at(-1)?.textContent.startsWith('approved automatically · ')`, 8000);
  assert.deepEqual(answers().at(-1), [b.id, 'approve', 'always']);
  for (let i = 0; i < 50 && !/automatic/.test(lastCall()[2]); i++) await sleep(100);  // the answer is recorded first, then the coordinator is told
  assert.match(lastCall()[2], /\(slack-message\)\] Approve \(automatic: /);
  // this task's permissions ask for a Slack message each time: nothing automatic, and the page cannot claim it
  fs.writeFileSync(path.join(fx.g, 'e2e.json'), JSON.stringify({ overrides: { permissions: { 'slack-message': 'ask-each-time' } } }));
  const c = slack('third');
  await until('asked each time: the card waits, without Approve always', `document.querySelector('#card .title')?.textContent === 'Tell the channel: third' && !document.querySelector('#card [data-step="always"]') && document.querySelector('#card [data-step="approve"]').textContent === 'Approve'`, 8000);
  assert.deepEqual(await js(`return Promise.all([window.sloth.cardAuto('${c.id}', 1, '${c.hash}'), window.sloth.cardAlways('${c.id}', 1, '${c.hash}')]).then((r) => r.map((x) => x.ok))`), [false, false]);
  assert.equal(answers().at(-1)[0], b.id, 'the third card is still unanswered');
  await js(`return window.sloth.call('card_answer', { id: '${c.id}', version: 1, hash: '${c.hash}', choice: 'approve', vibe: { always: ['slack-message'], grant: false } })`);
  assert.deepEqual(answers().at(-1), [c.id, 'approve', 'window'], 'what the page hands over about the position is dropped: its answer is a plain click, never automatic');
  fs.rmSync(path.join(fx.g, 'e2e.json'));
  // back to Hands on by the user, at once
  await click('#mode-chip');
  await until('the box, on Vibe frenzy', `${picked} === 'vibe'`);
  await click('#mode-box input[value="hands"]');
  await click('#mode-box [data-mode="hands"]');
  await until('hands on again', `${chip} === 'HANDS-ON' && document.querySelector('#mode').hidden`);
  // a restarted task is hands on again: the coordinator's prompt is rebuilt at every start
  assert.deepEqual(await js(`return window.sloth.mode.set('vibe', true).then((r) => [r.ok, r.level])`), [true, 'vibe']);
  await until('Vibe frenzy once more', `${chip} === 'VIBE FRENZY'`, 8000);
  fs.mkdirSync(path.join(fx.g, 'prompts'), { recursive: true });
  fs.writeFileSync(path.join(fx.g, 'prompts/coordinator.md'), 'the prompt of a new start\n');
  await until('a restart of the task ends it', `${chip} === 'HANDS-ON'`, 8000);
});

step('the notepad: you write on it, pin a note from the chat, a session adds to it, and an entry can be removed', async () => {
  // the cards that post are done: the settings the fixture made for them go, so the steps below start from the defaults
  fs.rmSync(path.join(fx.root, 'presets'), { recursive: true, force: true });
  fs.rmSync(process.env.CLAUDE_GROUP_CONFIG, { force: true });
  assert.match(await text('.group[data-group="pad"]'), /Notepad\s*\+\s*$/);
  await click('#pad-add');
  await until('the notepad\'s own page, with a place to write', `!document.querySelector('#view-pad').hidden && !document.querySelector('#pad-box').hidden && document.activeElement.id === 'pad-new-text'`);
  // a picture pasted there is kept with the note; the title is left empty: the first line becomes it
  await js(`const c = document.createElement('canvas'); c.width = 60; c.height = 30; c.getContext('2d').fillRect(0, 0, 60, 30);
    const dt = new DataTransfer(); dt.items.add(new File([await new Promise((r) => c.toBlob(r, 'image/png'))], 'sketch.png', { type: 'image/png' }));
    document.querySelector('#pad-new-text').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))`);
  await until('the pasted picture is listed', `document.querySelector('#pad-files .chip-name')?.textContent === 'sketch.png'`);
  await js(`document.querySelector('#pad-new-text').value = '## Why crews list every name\\nDecided on 18 Nov: a job can have a crew.\\n- first name first'`);
  await click('#pad-save');
  await until('the page shows the note, opened, with its picture', `document.querySelector('#pad-box').hidden && document.querySelector('.pad-entry.open .pad-text img') !== null`);
  await until('listed in the side bar', `document.querySelector('#grp-pad .pad-row')?.textContent === 'Why crews list every nameyou'`);
  await js(`document.querySelector('#items .head .pin').click()`);
  await statusIs('pinned', '✓ Saved on the notepad: I understood the problem, no plan yet.');
  await until('the note says pinned', `document.querySelector('#items .head .pin').getAttribute('aria-label') === 'Pinned on the notepad' && document.querySelector('#items .head .pin').classList.contains('on')`);
  const kept = fx.rows('notepad.jsonl');
  assert.deepEqual(kept.map((r) => [r.id, r.by, r.title, !!r.source, (r.files || []).length]), [['n1', 'you', 'Why crews list every name', false, 1], ['n2', 'you', 'I understood the problem, no plan yet', true, 0]]);
  assert.ok(!kept[1].text.includes('term:'), 'the pinned text is the note\'s own words, without the window\'s markup');
  fs.appendFileSync(path.join(fx.g, 'notepad.jsonl'), `${JSON.stringify({ id: 'n3', at: fx.at(0), by: 'builder', title: 'Test command', text: 'pnpm test reminders runs the six cases' })}\n`);
  await until('the session\'s entry shows', `document.querySelector('#grp-pad .pad-row')?.textContent === 'Test commandbuilder'`, 4000);
  await click('#grp-pad .pad-row[data-pad="n3"]');
  await until('the notepad opens on it', `!document.querySelector('#view-pad').hidden && document.querySelector('.pad-entry.open .pad-text')?.textContent.startsWith('pnpm test reminders runs the six cases')`);
  assert.deepEqual(await js(`return [document.querySelectorAll('#pad-body .pad-entry').length, document.querySelector('#pad-title').textContent, document.querySelector('#grp-pad .pad-row.current')?.dataset.pad]`), [1, 'Test command', 'n3'], 'one entry on the page, its heading on top, lit in the side bar');
  await shot('16-notepad');
  await pageDown('#pad-body');
  // the notepad page has the same find box: Ctrl+F, a count, marks on the matches
  key('f', ['control']);
  await until('Ctrl+F on the notepad page', `document.activeElement.closest('#view-pad .view-head .fv-find') !== null`);
  await js(`const i = document.querySelector('#view-pad .fv-find-text'); i.value = 'cases'; i.dispatchEvent(new Event('input'))`);
  assert.deepEqual(await js(`return [document.querySelector('#view-pad .fv-find-count').textContent, CSS.highlights.get('fv-hit').size]`), ['1 of 1', 1]);
  await js(`const i = document.querySelector('#view-pad .fv-find-text'); i.value = ''; i.dispatchEvent(new Event('input')); document.querySelector('#msg').focus()`);
  // an entry can be changed in place: the box opens with its text, and the page shows the new text after saving
  await click('#pad-actions [data-edit="n3"]');
  await until('the box holds the entry', `!document.querySelector('#pad-box').hidden && document.querySelector('#pad-new-text').value === 'pnpm test reminders runs the six cases' && document.querySelector('#pad-save').textContent === 'Save the change'`);
  await js(`document.querySelector('#pad-new-text').value = 'pnpm test reminders runs the seven cases'`);
  await click('#pad-save');
  await until('the entry shows the change', `document.querySelector('#pad-box').hidden && document.querySelector('.pad-entry.open .pad-text')?.textContent.startsWith('pnpm test reminders runs the seven cases') && document.querySelector('#pad-title').textContent === 'Test command'`);
  assert.equal(fx.rows('notepad.jsonl').at(-1).edited_by, 'you');
  await click('#pad-actions [data-ask="n3"]');
  await until('asks first', `document.querySelector('#pad-actions').textContent.startsWith('Delete this note?')`);
  assert.equal(fx.rows('notepad.jsonl').length, 4);
  await click('#pad-actions [data-remove="n3"]');
  await until('removed', `document.querySelector('#pad-body .pad-entry')?.dataset.entry !== 'n3' && document.querySelectorAll('#grp-pad .pad-row').length === 2`);
  assert.deepEqual(fx.rows('notepad.jsonl').at(-1).removed, true);
  key('Escape');
  await until('back in the chat', `!document.querySelector('#view-chat').hidden`);
});

step('a note\'s own words carry their meaning for this task, and the notepad lists them; the side bar has no list of words', async () => {
  const meaning = 'the sign-in screen on the handheld scanner';
  assert.equal(await js(`return document.querySelector('.group[data-group="words"]') === null && document.querySelector('#grp-pad [data-pad="words"]') === null`), true, 'no words yet: nothing about words is shown');
  fs.appendFileSync(path.join(fx.g, 'terms.jsonl'), `${JSON.stringify({ term: 'scanner login', at: fx.at(0), meaning, source: 'writer', status: 'new' })}\n`);
  fs.appendFileSync(path.join(fx.g, 'inbox.jsonl'), `${JSON.stringify({ at: fx.at(0), from: 'coordinator', kind: 'info', report: null,
    text: '**Sign-in checked**\n**What happened:**\n- Technicians use the scanner login before the list opens.\n**Nothing needed**', terms: { 'scanner login': meaning } })}\n`);
  await until('the term is underlined in the note, with its meaning', `[...document.querySelectorAll('#items .note')].at(-1).querySelector('.term')?.dataset.meaning === ${JSON.stringify(meaning)}`);
  assert.equal(await js(`return [...document.querySelectorAll('#items .note')].at(-1).querySelector('.term').textContent`), 'scanner login');
  assert.ok(!(await js(`return [...document.querySelectorAll('#items .note')].at(-1).textContent`)).includes('Words:'), 'no Words line under the note');
  await js(`[...document.querySelectorAll('#items .note')].at(-1).querySelector('.term').click()`);
  await statusIs('the meaning on a click', `scanner login: ${meaning}`);
  // and from the keyboard: Tab reaches the word, Enter says its meaning
  await js(`document.querySelector('#status').textContent = ''; const t = [...document.querySelectorAll('#items .note')].at(-1).querySelector('.term'); if (t.tabIndex !== 0) throw new Error('the word cannot be reached by Tab'); t.focus()`);
  key('Enter');
  await statusIs('the meaning on Enter', `scanner login: ${meaning}`);
  await until('the notepad\'s list in the side bar names the words', `document.querySelector('#grp-pad [data-pad="words"]')?.textContent === 'Words used in this task1 word'`);
  await click('#grp-pad [data-pad="words"]');
  await until('the notepad page lists the word with its meaning', `!document.querySelector('#view-pad').hidden && [...document.querySelectorAll('[data-entry="words"].open td')].map((c) => c.textContent).join('|') === ${JSON.stringify(`scanner login|${meaning}`)}`);
  await shot('words-on-the-notepad');
  key('Escape');
  await until('back in the chat', `!document.querySelector('#view-chat').hidden`);
  assert.deepEqual(fx.rows('terms.jsonl').map((r) => [r.status, r.source]), [['new', 'writer']]);
});

step('help opens and closes; the links panel lists what the footer names', async () => {
  key('F1');
  await until('help', `!document.querySelector('#help').hidden && document.activeElement.id === 'help-box'`);
  await shot('10-help');
  key('Escape');
  await until('help closed', `document.querySelector('#help').hidden`);
  assert.match(await text('#links'), /Linear PLA-9999Pull request #7builder app 5199 ○ down/);
  key('l', ['control']);
  await until('links panel', `!document.querySelector('#links-panel').hidden`);
  assert.match(await text('#links-panel'), /https:\/\/example\.com\/pr\/7/);
  await shot('11-links');
  await click('#links-panel .close');
  await until('the × closes the links panel', `document.querySelector('#links-panel').hidden`);
});

step('files: the task folder as a tree that starts closed; a file opens read-only and can be copied; a key file is never shown', async () => {
  const readme = '# Reminders\n\nHow **crews** are named.\n', names = fs.readFileSync(path.join(fx.repo, 'app/names.js'), 'utf8');
  fs.writeFileSync(path.join(fx.repo, 'deploy.pem'), 'not a real key\n');
  fs.writeFileSync(path.join(fx.repo, 'README.md'), readme);
  fs.writeFileSync(path.join(fx.repo, 'long.txt'), 'one line\n'.repeat(400));
  await js(`dispatchEvent(new Event('focus'))`);  // the tree reads the folder again when the window comes to the front
  await until('the new file is listed', `document.querySelector('#grp-files .ft-file[data-path="README.md"]') !== null`);
  assert.equal(await js(`return document.querySelector('#grp-files .ft-dir[data-path="app"]').getAttribute('aria-expanded')`), 'false');
  assert.equal(await js(`return document.querySelectorAll('#grp-files .ft-kids:not([hidden]) .ft-row').length`), 0, 'every folder starts closed');
  // a key file is named, with a lock, and a click does not open it; .git is left out altogether
  assert.equal(await js(`const k = document.querySelector('#grp-files [data-path="deploy.pem"]'); return k.classList.contains('ft-locked') && k.querySelector('.ft-size').textContent === 'locked' && document.querySelector('#grp-files [data-path=".git"]') === null`), true);
  await click('#grp-files [data-path="deploy.pem"]');
  await until('a click says why it stays closed', `document.querySelector('#status').textContent === 'deploy.pem is locked: it looks like a secret. It is not shown here, and no Claude session of this task may read it.' && document.querySelector('#view-file').hidden`);
  assert.equal(await js(`return document.querySelector('#grp-files .ft-file[data-path="README.md"] .ft-size').textContent`), `${Buffer.byteLength(readme)} B`);
  await click('#grp-files .ft-dir[data-path="app"]');
  await until('the folder opens to its files', `[...document.querySelectorAll('#grp-files .ft-dir[data-path="app"] + .ft-kids .ft-name')].map((r) => r.textContent).join('|') === 'names.js|reminders.js'`);
  await click('#grp-files .ft-file[data-path="app/names.js"]');
  await until('the file on its own page', `!document.querySelector('#view-file').hidden && document.querySelector('.fv-path')?.textContent === 'app/names.js'`);
  assert.equal(await js(`return [...document.querySelectorAll('.fv-l')].map((l) => l.textContent).join('')`), names);
  assert.equal(await js(`return document.querySelector('#composer').hidden`), true);
  // find in the file: Ctrl+F puts the keyboard in the find box; matches are counted and marked; Enter moves on
  key('f', ['control']);
  await until('Ctrl+F opens the find box', `document.activeElement.classList.contains('fv-find-text')`);
  await js(`const i = document.querySelector('#view-file .fv-find-text'); i.value = 'TECHNICIAN'; i.dispatchEvent(new Event('input'))`);
  const hits = names.toLowerCase().split('technician').length - 1;
  assert.deepEqual(await js(`return [document.querySelector('#view-file .fv-find-count').textContent, CSS.highlights.get('fv-hit').size, CSS.highlights.get('fv-cur').size]`), [`1 of ${hits}`, hits, 1]);
  key('Enter');
  await until('Enter goes to the next match', `document.querySelector('#view-file .fv-find-count').textContent === '2 of ${hits}'`);
  await click('#view-file .fv-find button[aria-label="Match upper and lower case"]');
  await until('with case matched, capitals find nothing', `document.querySelector('#view-file .fv-find-count').textContent === 'no match' && !CSS.highlights.has('fv-hit')`);
  await js(`const i = document.querySelector('#view-file .fv-find-text'); i.value = ''; i.dispatchEvent(new Event('input'))`);
  await click('.fv-copy');
  await until('the button says copied', `document.querySelector('.fv-copy').textContent === 'copied'`);
  assert.equal(await clipboard.readText(), names);
  await click('#grp-files .ft-file[data-path="README.md"]');
  await until('a markdown file is shown rendered', `document.querySelector('.fv-md strong')?.textContent === 'crews'`);
  await shot('files');
  await click('#grp-files .ft-file[data-path="long.txt"]');
  await until('a long file is shown', `document.querySelector('.fv-path')?.textContent === 'long.txt'`);
  await pageDown('#file-body .fv-body');
  assert.deepEqual(await call('files_read', { path: 'deploy.pem' }), { error: 'deploy.pem is not shown: it looks like a secret (an environment file, a key, or something in a credentials folder).' });
  assert.deepEqual(await call('files_read', { path: '../hc/states.json' }), { error: '../hc/states.json is outside this folder, so it is not shown.' });
  key('Escape');
  await until('back in the chat', `!document.querySelector('#view-chat').hidden`);
  // a report a note links to opens inside the window, and can be kept on the notepad
  fs.writeFileSync(path.join(fx.g, 'reports/summary.md'), '# Summary\n\nAll **six** cases pass.\n');
  const stamp = (secondsAgo) => new Date(Date.now() - secondsAgo * 1000).toISOString().replace(/\.\d+Z$/, 'Z');  // asked after everything the test sent
  const ask = (secondsAgo, q) => ({ at: stamp(secondsAgo), from: 'coordinator', kind: 'question', by: 'test', report: secondsAgo ? null : 'reports/summary.md',
    text: `**Reminder emails name the wrong technician: one more decision**\n**What happened:**\n- A name is shown in two places.\n**What I need from you:**\n| Question | Why I ask | Answer changes | Default |\n|---|---|---|---|\n| 1. ${q} | It is shown in two places. | Yes: both show. No: only the new one. | I keep only the new one. |` });
  fs.appendFileSync(path.join(fx.g, 'inbox.jsonl'), `${JSON.stringify(ask(1, 'Keep the old name too?'))}\n${JSON.stringify(ask(0, 'Show the crew size as well?'))}\n`);
  await until('the note names its report', `[...document.querySelectorAll('#items [data-href]')].some((l) => l.dataset.href === 'reports/summary.md')`, 4000);
  // every waiting question is answered in its own message: one form each, none pinned
  const waiting = (await call('state', { since: null })).waiting;
  assert.ok(waiting.length >= 2, 'at least the two new questions wait');
  await until('one form for each waiting question', `[...document.querySelectorAll('#items .answer-form')].map((f) => f.dataset.q).join() === '${waiting.join()}'`);
  await js(`[...document.querySelectorAll('#items [data-href]')].find((l) => l.dataset.href === 'reports/summary.md').click()`);
  await until('the report opens inside the window, rendered', `!document.querySelector('#view-file').hidden && document.querySelector('.fv-path')?.textContent === 'reports/summary.md' && document.querySelector('.fv-md strong')?.textContent === 'six'`);
  const before = fx.rows('notepad.jsonl').length;
  assert.equal(await js(`return document.querySelector('#file-pin').hidden`), true, 'with nothing selected the notepad button is not shown');
  assert.equal(fx.rows('notepad.jsonl').length, before);
  await js(`const r = document.createRange(); r.selectNodeContents(document.querySelector('.fv-md p')); getSelection().removeAllRanges(); getSelection().addRange(r)`);
  await until('with text selected the button shows', `!document.querySelector('#file-pin').hidden`);
  await click('#file-pin');
  await until('the button says saved', `document.querySelector('#file-pin').textContent === 'saved on the notepad'`);
  assert.deepEqual((({ by, title, text }) => [by, title, text])(fx.rows('notepad.jsonl').at(-1)), ['you', 'From summary.md', 'All six cases pass.']);
  assert.equal(fx.rows('notepad.jsonl').length, before + 1);
  await shot('report-in-window');
  key('Escape');
  await until('back in the chat again', `!document.querySelector('#view-chat').hidden`);
  fs.rmSync(path.join(fx.repo, 'deploy.pem'));
  fs.rmSync(path.join(fx.repo, 'README.md'));
  fs.rmSync(path.join(fx.repo, 'long.txt'));
});

step('a note can carry a flow chart, drawn under its text', async () => {
  const picture = { type: 'flow', question: 'Where does a reminder email get the technician name?', title: 'The name comes from the job, not the schedule',
    summary: 'The reminder job reads the job record and fills the email template.',
    nodes: [{ id: 'cron', label: 'Reminder job' }, { id: 'job', label: 'Job record' }, { id: 'tpl', label: 'Email template', mark: 'good' }],
    edges: [{ from: 'cron', to: 'job', label: '1 reads' }, { from: 'job', to: 'tpl', label: '2 fills' }] };
  fs.appendFileSync(path.join(fx.g, 'inbox.jsonl'), `${JSON.stringify({ at: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), from: 'coordinator', kind: 'info', report: null, by: 'test', picture,
    text: '**Reminder emails name the wrong technician: where the name comes from**\n**What happened:**\n- The email takes the name from the job record.\n**Nothing needed**' })}\n`);
  await until('the picture is drawn in the note', `[...document.querySelectorAll('#items .note-picture .viz-label')].map((t) => t.textContent).join('|') === 'Reminder job|Job record|Email template'`, 4000);
  assert.equal(await text('#items .note-picture .viz-title'), 'The name comes from the job, not the schedule');
  assert.equal(await text('#items .note-picture .viz-summary'), 'The reminder job reads the job record and fills the email template.');
  assert.deepEqual(await js(`return [...document.querySelectorAll('#items .note-picture .viz-arrow-label')].map((t) => t.textContent)`), ['1 reads', '2 fills']);
  assert.equal(await js(`const p = document.querySelector('#items .note-picture .viz-pic').getBoundingClientRect(), n = document.querySelector('#items .note-picture').getBoundingClientRect(); return p.width > 100 && p.right <= n.right + 1`), true, 'the picture fits its note');
  await js(`document.querySelector('#items .note-picture').scrollIntoView({ block: 'center' })`);
  await shot('flow-chart-in-a-note');
  // a click shows it large, in the window's own colours; Escape closes it
  const small = await js(`return document.querySelector('#items .note-picture .viz-pic').getBoundingClientRect().width`);
  await click('#items .note-picture');
  await until('the chart opens large', `!document.querySelector('#viewer').hidden && document.querySelector('#viewer-box .viz-pic')?.getBoundingClientRect().width > ${small} * 1.5`);
  assert.equal(await js(`return [...document.querySelectorAll('#viewer-box .viz-label')].map((t) => t.textContent).join('|')`), 'Reminder job|Job record|Email template');
  await shot('flow-chart-large');
  key('Escape');
  await until('closed again', `document.querySelector('#viewer').hidden`);
  // a session's screenshot comes with its note and opens like the user's own pictures
  const png = path.join(fx.g, 'attachments', 'note-shot.png');
  fs.mkdirSync(path.dirname(png), { recursive: true });
  fs.copyFileSync(path.join(__dirname, '..', 'icon.png'), png);
  fs.appendFileSync(path.join(fx.g, 'inbox.jsonl'), `${JSON.stringify({ at: new Date(Date.now() + 1000).toISOString().replace(/\.\d+Z$/, 'Z'), from: 'coordinator', kind: 'info', report: null, by: 'test',
    files: [{ name: 'shot.png', path: png, kind: 'image' }], text: '**Reminder emails name the wrong technician: how the page looks now**\n**What happened:**\n- The crew list shows every name.\n**Nothing needed**' })}\n`);
  await until('the screenshot shows under the note', `[...document.querySelectorAll('#items .note')].at(-1).querySelector('.thumb img')?.naturalWidth > 0`, 5000);
  await js(`[...document.querySelectorAll('#items .note')].at(-1).querySelector('.thumb').click()`);
  await until('a click opens it large', `!document.querySelector('#viewer').hidden && !document.querySelector('#viewer img').hidden && document.querySelector('#viewer-box').children.length === 0`);
  key('Escape');
  await until('closed', `document.querySelector('#viewer').hidden`);
});

step('a session\'s page shows its session id, copies the command that opens it, and restarts it on a chosen model after a yes', async () => {
  const log = path.join(fx.root, 'restart.log'), fake = path.join(fx.root, 'fake-group.sh');
  fs.writeFileSync(fake, `#!/bin/sh\necho "$@ model=$CLAUDE_GROUP_MODEL_COORDINATOR" >> ${log}\n`, { mode: 0o755 });
  process.env.AI_SLOTH_GROUP_SH = fake;
  await click('#grp-team .card[data-role="coordinator"]:not(.smith)');
  await until('the coordinator\'s page names its session', `document.querySelector('#peek-session [data-copy-id]')?.textContent === 'c0ffee00-0000-4000-8000-000000000001'`);
  await click('#peek-session [data-copy-id]');
  await statusIs('the id is copied on a click', '✓ Session id copied.');
  assert.equal(await clipboard.readText(), 'c0ffee00-0000-4000-8000-000000000001');
  await click('#peek-session [data-resume]');
  assert.equal(await clipboard.readText(), `cd ${fx.repo} && claude --resume c0ffee00-0000-4000-8000-000000000001`);
  await click('#peek-session [data-restart][data-model="sonnet"]');
  await until('it asks first', `document.querySelector('#peek-session .ask')?.textContent.startsWith('Restart the coordinator on sonnet? It keeps its history')`);
  assert.equal(fs.existsSync(log), false, 'nothing is restarted before the yes');
  await click('#peek-session [data-restart-yes]');
  await statusIs('restarted', '✓ The coordinator was restarted on sonnet. It keeps its history.');
  assert.equal(fs.readFileSync(log, 'utf8'), `restart ${fx.issue} coordinator model=sonnet\n`);
  // restart and stop are icons with their names as hints; stop asks first and stops only that session
  assert.deepEqual(await js(`return [...document.querySelectorAll('#peek-session .icon-btn')].map((b) => [b.getAttribute('aria-label'), b.querySelector('svg') !== null, b.textContent])`),
    [['Copy the command that opens this session in a terminal', true, ''], ['Restart this session', true, ''], ['Stop this session', true, '']]);
  await click('#peek-session [data-kill="coordinator"]');
  await until('stop asks first', `document.querySelector('#peek-session .ask')?.textContent.startsWith('Stop the coordinator? Its history is kept')`);
  await click('#peek-session [data-restart-no]');
  await until('no: nothing happens', `document.querySelector('#peek-session .ask') === null`);
  assert.deepEqual(await js(`return window.sloth.restartSession('coordinator', 'gpt')`), { ok: false, status: 'Not restarted: this window does not know that session or model.' });
  key('Escape');
  await until('back in the chat', `!document.querySelector('#view-chat').hidden`);
});

step('a team member\'s page is a real terminal on its session: it shows what the session prints and takes what is typed; without one the read screen shows as before', async () => {
  fs.writeFileSync(path.join(fx.hcDir, 'attach.txt'), 'TERMINAL OF THE BUILDER\n');
  const rows = `(document.querySelector('#peek-term').contentWindow.termText?.() || '')`;
  await click('#grp-team .card[data-role="builder"]:not(.smith)');
  await until('the terminal shows the session\'s own words', `document.querySelector('#view-peek').classList.contains('term-live') && (${rows}).includes('TERMINAL OF THE BUILDER')`, 15000);
  assert.deepEqual(await js(`return [document.querySelector('#peek-term').hidden, document.querySelector('#composer').hidden, getComputedStyle(document.querySelector('#peek-screen')).display]`), [false, true, 'none']);
  console.log(`     note: the terminal is drawn by ${await js(`return document.querySelector('#peek-term').contentWindow.termDrawnBy`)}`);
  await js(`document.querySelector('#peek-term').contentWindow.onTermInput('hello\\r')`);
  await until('what is typed reaches the session', `(${rows}).includes('got:hello')`, 8000);
  assert.equal(await js(`return typeof document.querySelector('#peek-term').contentWindow.onTermLink`), 'function', 'a link in the terminal is handed to the window');
  await click('#view-peek .back');  // Escape belongs to the session while its terminal has the keys
  await until('back in the chat, with the message box', `!document.querySelector('#view-chat').hidden && !document.querySelector('#composer').hidden && document.querySelector('#peek-term').hidden`);
  fs.rmSync(path.join(fx.hcDir, 'attach.txt'));
  await click('#grp-team .card[data-role="builder"]:not(.smith)');
  await until('no terminal to be had: the read screen, as before', `document.querySelectorAll('#peek-screen .sl').length > 0 && !document.querySelector('#view-peek').classList.contains('term-live') && !document.querySelector('#composer').hidden`, 15000);
  key('Escape');
  await until('back in the chat', `!document.querySelector('#view-chat').hidden`);
});

step('settings: the steps and the side bar groups are the task\'s to set; the settings file sets them for every task; a mistake is said and the usual ones show', async () => {
  const record = path.join(fx.g, 'e2e.json'), config = process.env.CLAUDE_GROUP_CONFIG, staging = path.join(fx.g, 'reports/staging.md');
  const groups = () => js(`return [...document.querySelectorAll('#side .group')].filter((g) => !g.classList.contains('off')).sort((a, b) => a.style.order - b.style.order).map((g) => g.dataset.group)`);
  const stepNames = `[...document.querySelectorAll('#grp-steps .step')].map((x) => x.children[1].textContent).join()`;
  assert.deepEqual(await groups(), ['steps', 'changes', 'team', 'secrets', 'pad', 'files', 'tasks'], 'no setting: every group, in the usual order');
  assert.equal(await js(`return ${stepNames}`), 'Pre-plan,Plan,Build,Test,Review,Done');
  // this task only: two groups in another order, and steps of its own, one reached by a file of its own
  fs.writeFileSync(record, JSON.stringify({ overrides: { side_bar: ['team', 'steps'], steps: ['Plan', { name: 'Staging', when: { file: 'reports/staging.md' } }, 'Done'] } }));
  await until('the side bar and the steps follow the task\'s own setting', `document.querySelector('#side .group[data-group="files"]').classList.contains('off') && ${stepNames} === 'Plan,Staging,Done'`, 8000);
  assert.deepEqual(await groups(), ['team', 'steps']);
  assert.deepEqual(await js(`return [document.querySelector('#side .group[data-group="team"]').classList.contains('first'), getComputedStyle(document.querySelector('#side .group[data-group="files"]')).display, document.querySelector('#grp-steps .step.current').children[1].textContent]`),
    [true, 'none', 'Plan'], 'the first group shown has no line above it; a group left out is not drawn; the plan is agreed, so Plan is the step now');
  fs.writeFileSync(staging, 'on staging\n');
  await until('a step of the task\'s own is reached when its file is there', `document.querySelector('#grp-steps .step.current')?.children[1].textContent === 'Staging' && document.querySelector('#step-chip').textContent === 'STAGING'`, 8000);
  // the Plan step is found by its sign, not its place: it still opens the plan's message in the chat
  await js(`document.querySelector('#grp-steps .step[data-step="0"]').click()`);
  await until('the plan step opens the plan in the chat', `document.querySelector('#items .plan-item .plan-head')?.getAttribute('aria-expanded') === 'true'`);
  await js(`document.querySelector('#items .plan-item .plan-head').click()`);
  // every task: the preset the settings file names
  fs.rmSync(record);
  fs.writeFileSync(config, JSON.stringify({ preset: 'lean', presets: { lean: { side_bar: ['files', 'team'], steps: ['Plan', 'Build', 'Done'] } } }));
  await until('the settings file sets them for a task with no setting of its own', `${stepNames} === 'Plan,Build,Done' && document.querySelector('#side .group[data-group="files"]').style.order === '0'`, 8000);
  assert.deepEqual(await groups(), ['files', 'team']);
  // a mistake never breaks the window: it is said at the top, and the usual steps and side bar show
  fs.writeFileSync(config, '{not json');
  await until('a settings file that cannot be read is said', `document.querySelector('#alerts').textContent.includes('A setting cannot be used') && document.querySelectorAll('#grp-steps .step').length === 6`, 8000);
  assert.match(await text('#alerts'), /is not valid JSON: the mistake is at line \d+, character \d+\./, 'where the mistake is, in a reader\'s words');
  assert.equal((await groups()).length, 7);
  await shot('settings-mistake');
  fs.rmSync(config);
  fs.rmSync(staging);
  await until('with the mistake gone the line goes', `!document.querySelector('#alerts').textContent.includes('A setting cannot be used')`, 8000);
});

step('settings pages: a preset\'s team is copied, edited and saved; a mistake saves nothing and says why; steps, approvals and the side bar are set for every task or for this task only', async () => {
  const config = process.env.CLAUDE_GROUP_CONFIG, read = () => JSON.parse(fs.readFileSync(config, 'utf8'));
  const type2 = (selector, value) => js(`const i = document.querySelector(${JSON.stringify(selector)}); i.value = ${JSON.stringify(value)}; i.dispatchEvent(new Event(i.tagName === 'SELECT' ? 'change' : 'input'))`);
  const title = `document.querySelector('#view-settings h1')?.textContent`;
  await click('#settings-open');
  await until('the Team page, on the preset new tasks start with', `!document.querySelector('#view-settings').hidden && ${title} === 'Team' && document.querySelector('[data-preset-pick]').value === 'medium'`);
  assert.deepEqual(await js(`return [document.querySelector('#composer').hidden, [...document.querySelectorAll('#view-settings .st-list')[0].querySelectorAll('.st-row b')].map((b) => b.textContent)]`),
    [true, ['coordinator', 'builder', 'tester']], 'no message box on a settings page; the preset\'s sessions are listed');
  // settings are a page of their own: the whole window under the title bar, the way back at the top; the way in is under Tasks in the side bar
  await until('the page has finished sliding in (measured mid-way it sits 3 pixels low)', `document.querySelector('#view-settings').getAnimations().length === 0`);
  assert.deepEqual(await js(`const v = document.querySelector('#view-settings').getBoundingClientRect(), b = document.querySelector('[data-page="back"]').getBoundingClientRect(), o = document.querySelector('#settings-open');
    return [v.left, Math.abs(v.width - innerWidth) <= 1, Math.abs(v.bottom - innerHeight) <= 1, b.top - v.top < 44, !!o.closest('#side'), !!(document.querySelector('#side .group[data-group="tasks"]').compareDocumentPosition(o) & Node.DOCUMENT_POSITION_FOLLOWING)]`),
    [0, true, true, true, true, true]);
  // a preset of my own, copied from medium
  await click('[data-row="manage"]');
  await type2('[data-name="newName"]', 'pair');
  await click('[data-preset="copy"]');
  await until('copied, and now shown', `document.querySelector('[data-preset-pick]').value === 'pair' && document.querySelector('.st-said.ok')?.textContent === 'Copied medium to pair.'`);
  // a team without a builder cannot be saved: nothing is written, and the page says which rule
  await click('[data-row="1"]');
  await click('[data-remove="1"]');
  await click('[data-save="team"]');
  await until('not saved, with the reason', `document.querySelector('.st-said.bad')?.textContent.includes('needs at least one session with role builder')`);
  assert.deepEqual(read().presets.pair.agents.map((a) => a.name), ['coordinator', 'builder', 'tester'], 'a change that is wrong saves nothing');
  // a builder again, with instructions of its own
  await click('[data-add="session"]');
  // a new member is empty: no name, no role, no model, and no instructions or skills until it has a role
  await until('an empty new session, opened', `document.querySelector('.st-edit .st-grid4 select')?.value === '' && !document.querySelector('.st-edit [data-extra]')`);
  assert.deepEqual(await js(`return [...document.querySelectorAll('.st-edit .st-grid4 input, .st-edit .st-grid4 select')].map((x) => x.value)`), ['', '', '', 'medium']);
  await shot('settings-new-member');
  await click('[data-save="team"]');
  await until('not saved, and says what is missing', `document.querySelector('.st-said.bad')?.textContent === 'Not saved: a new session needs a name and a role.'`);
  await type2('.st-edit .st-grid4 input', 'builder');
  await type2('.st-edit .st-grid4 select', 'builder');
  await type2('.st-edit .st-grid4 input[list]', 'sonnet');
  await until('its instructions and skills show once it has a role', `document.querySelector('.st-edit [data-extra]')`);
  // the only builder now: its instructions show at once, the built-in builder card, before any save
  await until('its instructions, in full', `document.querySelector('.st-edit [data-card="builder"]')?.value.length > 200 && !document.querySelector('.st-edit [data-card="builder"]').readOnly`);
  assert.equal(await js(`return document.querySelector('.st-edit [data-card="builder"]').value`), fs.readFileSync(path.join(__dirname, '..', '..', 'skill', 'roles', 'builder.md'), 'utf8'));
  await type2('.st-edit [data-extra]', 'Only the api folder.');
  await until('the open row is titled as its fields say', `document.querySelector('.st-row.open .st-v')?.textContent.startsWith('builder · sonnet')`);
  // its skills: only what this computer has can be added; the one it has is offered
  await type2('.st-edit [data-add-chip="skills"]', 'ponytail');
  await until('the skill as a chip', `[...document.querySelectorAll('.st-edit .st-chip')].map((x) => x.firstChild.textContent).join() === 'ponytail' && !document.querySelector('.st-edit .st-chip.missing')`);
  assert.deepEqual(await js(`return [getComputedStyle(document.querySelector('.st-edit .st-chips')).rowGap, getComputedStyle(document.querySelector('.st-edit > .st-actions')).marginTop]`), ['8px', '6px'], 'rows of chips apart, buttons a little below');
  assert.deepEqual(await js(`return [getComputedStyle(document.querySelector('[data-big="open"]')).borderColor, getComputedStyle(document.querySelector('[data-add="session"]')).borderColor]`), ['rgb(90, 93, 99)', 'rgb(90, 93, 99)'], 'plain buttons have the visible outline');
  await shot('settings-skills');
  // a member's instructions in full, its role card, in a large editor: Escape leaves what was typed there behind, its own button keeps it
  await click('[data-row="1"]');
  await until('the tester, with its instructions in full', `document.querySelector('.st-edit [data-card="tester"]')?.value.length > 200 && !document.querySelector('.st-edit [data-card="tester"]').readOnly`);
  const card = await js(`return document.querySelector('[data-card="tester"]').value`);
  await click('[data-big="open"]');
  await until('the large editor, with the keyboard in it', `document.activeElement === document.querySelector('.st-big textarea') && document.activeElement.value === ${JSON.stringify(card)} && document.querySelector('[data-big="use"]').getBoundingClientRect().bottom <= innerHeight`);
  await type2('.st-big textarea', 'Something else');
  await until('counted as typed', `document.querySelector('.st-big .st-hint').textContent === '14 characters'`);
  key('Escape');
  await until('Escape closes the box, stays on the settings page and keeps the old text', `!document.querySelector('.st-big') && !document.querySelector('#view-settings').hidden && document.querySelector('[data-card="tester"]').value === ${JSON.stringify(card)}`);
  await click('[data-big="open"]');
  await until('opened again', `document.querySelector('.st-big textarea')`);
  await type2('.st-big textarea', 'Test the api folder only.');
  await shot('settings-instructions');
  await click('[data-big="use"]');
  await until('kept in the small box', `!document.querySelector('.st-big') && document.querySelector('[data-card="tester"]').value === 'Test the api folder only.'`);
  await type2('[data-card="tester"]', card);  // typed back as it was: nothing of the card is sent
  await click('[data-row="2"]');
  // At every width the menu is at the window's left edge and the page right beside it, growing to 1100px at most; Save
  // sits whole in the settings view's bottom right corner (24px in, 16px up), clear of the menu; the page's last row,
  // scrolled to the end, stays above it. Checked at the window's own size, 2000x1080 and 900x800.
  const layout = `const b = document.querySelector('.st-savebar'), v = document.querySelector('#view-settings').getBoundingClientRect(), r = b.getBoundingClientRect();
    const menu = document.querySelector('.st-menu').getBoundingClientRect(), pg = b.closest('.st-page').getBoundingClientRect();
    const m = document.querySelector('.st-main'); m.scrollTop = 1e6; const rows = [...b.closest('.st-page').children].filter((x) => x !== b && x.getBoundingClientRect().height);
    const last = rows[rows.length - 1].getBoundingClientRect(); m.scrollTop = 0;
    return [Math.round(menu.left - v.left), Math.round(pg.left - menu.right), pg.width <= 1100, Math.round(v.right - r.right), Math.round(v.bottom - r.bottom),
      r.top >= v.top && r.bottom <= innerHeight && r.right <= innerWidth, last.bottom <= r.top, r.left >= menu.right]`;
  const bw = require('electron').BrowserWindow.fromWebContents(wc), size = bw.getContentSize();
  const want = [0, 40, true, 24, 16, true, true, true];
  const atWidths = async (page) => {
    assert.deepEqual(await js(layout), want, `${page}: menu at the left, page beside it, Save whole in the corner`);
    for (const [w, hgt, name] of [[2000, 1080, 'wide'], [900, 800, 'narrow']]) {
      bw.setContentSize(w, hgt);
      await until(`the window is ${w}x${hgt}`, `innerWidth === ${w} && innerHeight === ${hgt}`);
      assert.deepEqual(await js(layout), want, `${page} at ${w}x${hgt}: menu at the left, page beside it, Save whole in the corner`);
      await shot(`settings-${page}-${name}`);
    }
    bw.setContentSize(size[0], size[1]);
    await until('the window is back to its size', `innerWidth === ${size[0]} && innerHeight === ${size[1]}`);
  };
  await atWidths('team');
  await shot('settings-team');
  await js(`document.querySelector('.st-main').scrollTop = 1e6`);
  await shot('settings-team-bottom');
  await js(`document.querySelector('.st-main').scrollTop = 0`);
  await click('[data-save="team"]');
  await until('saved', `document.querySelector('.st-said.ok')?.textContent === 'Saved preset pair. It applies to tasks you start next.'`);
  assert.deepEqual(read().presets.pair.agents.map((a) => [a.name, a.role, a.instructions || '', a.skills || []]), [['coordinator', 'coordinator', '', []], ['tester', 'tester', '', []], ['builder', 'builder', 'Only the api folder.', ['ponytail']]]);
  assert.equal(fs.existsSync(path.join(fx.root, 'presets', 'pair')), false, 'a card typed back as it was keeps the preset in the settings file');
  // a preset written elsewhere comes in as JSON: three sessions, each with rules of its own
  await click('[data-row="import"]');
  await type2('[data-import]', '{ not json');
  await click('[data-preset="import"]');
  await until('text that is not JSON imports nothing and says so', `document.querySelector('.st-said.bad')?.textContent.startsWith('Not imported: the text is not valid JSON')`);
  await type2('[data-import]', JSON.stringify({ name: 'shared', about: 'A team from elsewhere.', agents: [['coordinator', 'opus'], ['builder', 'opus'], ['tester', 'sonnet']].map(([n, m]) => ({ name: n, role: n, model: m, effort: 'medium', instructions: `Team rules for the ${n}.` })) }, null, 2));
  await click('[data-preset="import"]');
  await until('imported, and now the preset shown', `document.querySelector('[data-preset-pick]').value === 'shared' && document.querySelector('.st-said.ok')?.textContent === 'Imported preset shared. It applies to tasks you start next.'`);
  assert.deepEqual(read().presets.shared.agents.map((a) => [a.name, a.model, a.instructions.startsWith(`Team rules for the ${a.name}.`)]), [['coordinator', 'opus', true], ['builder', 'opus', true], ['tester', 'sonnet', true]]);
  await shot('settings-import');
  await click('[data-row="import"]');
  await type2('[data-import]', JSON.stringify({ name: 'shared', agents: [{ role: 'coordinator' }, { role: 'builder' }] }));
  await click('[data-preset="import"]');
  await until('a name that is taken imports nothing', `document.querySelector('.st-said.bad')?.textContent.includes('there is already a preset named shared')`);
  await type2('[data-preset-pick]', 'pair');
  await until('back on my own preset', `document.querySelector('[data-preset-pick]').value === 'pair' && [...document.querySelectorAll('#view-settings .st-list')[0].querySelectorAll('.st-row b')].length === 3`);
  // the steps of that preset: one more, reached when a file of the task appears
  await click('[data-page="steps"]');
  await until('the Steps page', `${title} === 'Steps'`);
  await click('[data-add="step"]');
  await until('the new step, opened', `document.querySelectorAll('.st-edit input').length === 2`);
  await js(`const [n, f] = [...document.querySelectorAll('.st-edit input')]; n.value = 'Staging'; n.dispatchEvent(new Event('input')); f.value = 'reports/staging.md'; f.dispatchEvent(new Event('input'))`);
  await until('the open step is titled as its fields say', `document.querySelector('.st-row.open b').textContent === 'Staging' && document.querySelector('.st-row.open .st-v').textContent === 'When a file appears: reports/staging.md'`);
  await shot('settings-steps');
  await click('[data-save="steps"]');
  await until('steps saved', `document.querySelector('.st-said.ok')`);
  assert.deepEqual([read().presets.pair.steps.length, read().presets.pair.steps.at(-1)], [7, { name: 'Staging', when: { file: 'reports/staging.md' } }]);
  // what you approve, for this task only: no Slack message at all; then back to what holds for every task
  // a preset of its own with both services connected, in use for new tasks: so all five rows show, named after them
  assert.equal((await call('settings_do', { action: 'preset_copy', data: { from: 'medium', name: 'linked' } })).ok, true);
  const ovp = await call('settings_get', {}), pr0 = ovp.presets.find((p) => p.name === 'linked');
  assert.equal((await call('settings_do', { action: 'preset_save', data: { name: 'linked', steps: pr0.steps, agents: pr0.agents.map(({ role_text, instructions_full, instructions_changed, ...a }) => a),
    connections: { task_platform: 'linear', messages: 'slack', tools: [] } } })).ok, true);
  assert.equal((await call('settings_do', { action: 'default', data: { name: 'linked' } })).ok, true);
  await js(`Settings.open('part')`);
  await until('the Human intervention page: three positions, and the kinds of approval only on request', `${title} === 'Human intervention' && document.querySelector('[data-level-slider]')?.max === '2' && [...document.querySelectorAll('.st-stops span')].map((x) => x.textContent).join() === 'Hands on,Moderate,Vibe frenzy' && document.querySelectorAll('[data-kind]').length === 0`);
  await atWidths('part');
  // the menu has the side bar's drag handle and is always the side bar's width: a drag of either sets both, and the
  // width is kept after settings close and reopen, and for the next window
  const widths = `[Math.round(document.querySelector('.st-menu').getBoundingClientRect().width), Math.round(document.querySelector('#side').getBoundingClientRect().width)]`;
  const was = await js(`return prefs.sideW`);
  assert.deepEqual(await js(`return ${widths}`), [was, was], 'the menu is as wide as the side bar');
  const grip = await js(`const r = document.querySelector('.st-resizer').getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + 200)]`);
  wc.sendInputEvent({ type: 'mouseDown', x: grip[0], y: grip[1], button: 'left', clickCount: 1 });
  wc.sendInputEvent({ type: 'mouseMove', x: 300, y: grip[1], button: 'left' });
  wc.sendInputEvent({ type: 'mouseUp', x: 300, y: grip[1], button: 'left', clickCount: 1 });
  await until('the menu is 300px wide, and so is the side bar', `Math.round(document.querySelector('.st-menu').getBoundingClientRect().width) === 300 && prefs.sideW === 300 && getComputedStyle(document.documentElement).getPropertyValue('--side-w') === '300px'`);
  assert.deepEqual(await js(`return [${widths}, JSON.parse(localStorage.getItem('sloth-prefs')).sideW]`), [[300, 300], 300], 'both 300px, kept for the next window');
  await shot('settings-dragged');
  await click('[data-page="back"]');
  await until('back in the chat', `!document.querySelector('#view-chat').hidden`);
  await js(`Settings.open('part')`);
  await until('reopened, still 300px', `JSON.stringify(${widths}) === '[300,300]'`);
  await js(`sideWidth(${was}); savePrefs()`);
  // the Tasks page no longer shows where the settings are saved
  await js(`Settings.open('tasks')`);
  await until('the Tasks page, with no settings path row', `document.querySelector('.st-page h1')?.textContent === 'Tasks' && !document.querySelector('#view-settings').textContent.includes('Where settings are saved')`);
  await js(`Settings.open('part')`);
  await until('back on Human intervention', `!!document.querySelector('[data-level-slider]')`);
  const levelOn = `document.querySelector('[data-level-slider]').dataset.level`, kindValues = `[...document.querySelectorAll('[data-kind]')].map((x) => x.value).join()`;
  const KINDS = ['implement', 'commit', 'push', 'linear-comment', 'slack-message'], every = (v) => Object.fromEntries(KINDS.map((k) => [k, v]));
  const enforced = async (want, what) => {  // what the open task is really held to, read through the bridge
    for (let i = 0; i < 60; i++) { if (JSON.stringify((await call('state', { since: null })).permissions) === JSON.stringify(want)) return; await new Promise((r) => setTimeout(r, 100)); }
    assert.fail(`${what}: the task is not held to ${JSON.stringify(want)}`);
  };
  assert.equal(await js(`return ${levelOn}`), 'vibe', 'the settings a new machine has are the widest position');
  await click('[data-row="kinds"]');
  await until('the kinds open', `document.querySelectorAll('[data-kind]').length === 5`);
  assert.deepEqual(await js(`return [...document.querySelectorAll('[data-kind]')].map((x) => x.closest('.st-row').firstChild.textContent)`),
    ['Starting work on a plan', 'A commit', 'A push', 'A comment on the task platform (Linear)', 'A message (Slack)'], 'named after what the preset in use connects');
  // a position is saved like any other setting, and holds for the open task at once
  await type2('[data-level-slider]', '0');
  await until('Hands on: every kind asks every time', `${levelOn} === 'hands' && ${kindValues} === 'ask-each-time,ask-each-time,ask-each-time,ask-each-time,ask-each-time'`);
  await click('[data-save="part"]');
  await enforced(every('ask-each-time'), 'Hands on, saved for every task');
  // this task only: its position is kept as what differs from what is stored for every task
  await click('[data-scope="task"]');
  await until('this task only', `document.querySelector('[data-scope="task"]').getAttribute('aria-pressed') === 'true'`);
  await type2('[data-level-slider]', '1');
  await until('Moderate: on this machine by itself, outside every time', `${levelOn} === 'moderate' && ${kindValues} === 'ask,ask,ask-each-time,ask-each-time,ask-each-time'`);
  await shot('settings-part');
  await click('[data-save="part"]');
  await enforced({ ...every('ask-each-time'), implement: 'ask', commit: 'ask' }, 'Moderate, saved for this task only');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(fx.g, 'e2e.json'), 'utf8')).overrides.permissions, { implement: 'ask', commit: 'ask' });
  await click('[data-task-reset="permissions"]');
  await until('the task follows every task again', `!document.querySelector('[data-task-reset]')`);
  // a mix of my own is no position; with every kind never allowed there is none either, and a position changes nothing
  await click('[data-scope="all"]');
  await until('every task', `document.querySelector('[data-scope="all"]').getAttribute('aria-pressed') === 'true' && ${levelOn} === 'hands'`);
  await type2('[data-kind="commit"]', 'ask');
  await until('a mix of my own', `${levelOn} === 'none' && document.querySelector('[data-level-words]').textContent === 'Your own mix' && document.activeElement.dataset.kind === 'commit'`);
  for (const k of KINDS) await type2(`[data-kind="${k}"]`, 'deny');
  await until('nothing is allowed', `${levelOn} === 'none' && document.querySelector('[data-level-words]').textContent === 'Nothing is allowed'`);
  await type2('[data-level-slider]', '2');
  assert.equal(await js(`return ${kindValues}`), 'deny,deny,deny,deny,deny', 'a kind that is never allowed stays so under any position');
  // only the kinds on this machine open, both asked once: the strictest position that fits is the one shown
  await type2('[data-kind="implement"]', 'ask');
  await type2('[data-kind="commit"]', 'ask');
  await until('the strictest fitting position', `${levelOn} === 'moderate'`);
  for (const k of KINDS) await type2(`[data-kind="${k}"]`, 'ask');
  await until('back to the widest', `${levelOn} === 'vibe'`);
  await click('[data-save="part"]');
  await enforced(every('ask'), 'back to asking once, for every task');
  await click('[data-scope="task"]');
  await until('this task only', `document.querySelector('[data-scope="task"]').classList.contains('on')`);
  await type2('[data-kind="slack-message"]', 'deny');
  await click('[data-save="part"]');
  await until('saved for this task', `document.querySelector('.st-said.ok')?.textContent === 'Saved for this task only.'`);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(fx.g, 'e2e.json'), 'utf8')).overrides.permissions, { 'slack-message': 'deny' }, 'only what this task itself says is kept');
  assert.equal((await call('state', { since: null })).permissions['slack-message'], 'deny');
  await click('[data-task-reset="permissions"]');
  await until('the task follows every task again', `!document.querySelector('[data-task-reset]') && document.querySelector('[data-kind="slack-message"]').value === 'ask'`);
  // Skills and rules is gone: a member's instructions and skills are on the Team page
  assert.deepEqual(await js(`return [...document.querySelectorAll('.st-menu [data-page]')].map((b) => b.dataset.page)`), ['team', 'part', 'steps', 'connections', 'tasks', 'back'].filter((x) => x !== 'back'));
  // a copy of pair with a role card of its own becomes a folder; the card can be reset to the built-in one
  const dir = path.join(fx.root, 'presets', 'pairdir');
  await click('[data-page="team"]');
  await until('the Team page', `${title} === 'Team'`);
  await click('[data-row="manage"]');
  await type2('[data-name="newName"]', 'pairdir');
  await click('[data-preset="copy"]');
  await until('the copy, shown', `document.querySelector('[data-preset-pick]').value === 'pairdir'`);
  await click('[data-row="1"]');
  await until('its tester', `document.querySelector('[data-card="tester"]')`);
  await type2('[data-card="tester"]', 'Test the api folder only.\n');
  await click('[data-save="team"]');
  for (let i = 0; i < 80 && !fs.existsSync(path.join(dir, 'roles', 'tester.md')); i++) await sleep(100);
  assert.equal(fs.readFileSync(path.join(dir, 'roles', 'tester.md'), 'utf8'), 'Test the api folder only.\n');
  await until('the card can be reset', `document.querySelector('[data-card-reset="tester"]')`);
  await click('[data-card-reset="tester"]');
  await until('the built-in card again', `document.querySelector('.st-said.ok')?.textContent.includes('built-in one again')`);
  assert.equal(fs.existsSync(path.join(dir, 'roles', 'tester.md')), false);
  // Connections: a task platform, messages, and other tools from what this computer has
  await click('[data-page="connections"]');
  await until('the Connections page, on the copy', `${title} === 'Connections' && !!document.querySelector('[data-connection="task_platform"]')`);
  await type2('[data-connection="task_platform"]', 'linear');
  await type2('[data-connection="messages"]', '');
  await type2('[data-add-chip="tools"]', 'agent-smith');
  await until('the tool as a chip', `[...document.querySelectorAll('[data-chips="tools"] .st-chip')].map((x) => x.firstChild.textContent).join() === 'agent-smith'`);
  await shot('settings-connections');
  await click('[data-save="connections"]');
  await until('saved', `document.querySelector('.st-said.ok')?.textContent === 'Saved preset pairdir. It applies to tasks you start next.'`);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'preset.json'), 'utf8')).connections, { task_platform: 'linear', messages: null, tools: ['agent-smith'] });
  // a built-in preset takes connections too, kept in the settings file; set back to none after
  await type2('[data-preset-pick]', 'medium');
  await until('built in, and open to change', `!document.querySelector('[data-connection="messages"]').disabled && document.querySelector('[data-save="connections"]')`);
  for (const slack of ['slack', '']) {
    await type2('[data-connection="messages"]', slack);
    await click('[data-save="connections"]');
    await until('saved', `document.querySelector('.st-said.ok')?.textContent.startsWith('Saved preset medium.')`);
    assert.equal(read().presets.medium.connections.messages, slack || null, 'Medium keeps its connections in the settings file');
    await js(`document.querySelector('.st-said').remove()`);  // so the next save's line is the one waited for
  }
  // a skill this computer lacks: said before a task starts, and nothing starts until the user decides
  const ov = await call('settings_get', {}), pd = ov.presets.find((p) => p.name === 'pairdir');
  assert.equal((await call('settings_do', { action: 'preset_save', data: { name: 'pairdir', steps: pd.steps,
    agents: pd.agents.map(({ role_text, instructions_full, instructions_changed, ...a }) => (a.name === 'tester' ? { ...a, skills: ['not-here'] } : a)) } })).ok, true);
  assert.deepEqual(await call('settings_check', { preset: 'pairdir' }), { missing_skills: ['not-here'], missing_tools: [] });
  await click('[data-page="back"]');
  await until('back in the chat', `!document.querySelector('#view-chat').hidden`);
  await click('#task-manage');
  await until('the Tasks box, with the copy listed', `!document.querySelector('#tasks').hidden && document.querySelector('#task-preset option[value="pairdir"]')`);
  await js(`S.newFolder = ${JSON.stringify(fx.root)}; document.querySelector('#task-preset').value = 'pairdir'`);
  await click('#task-start');
  await until('the warning, before anything starts', `document.querySelector('#tasks-said .st-warn')?.textContent.startsWith('Not on this computer: skill not-here.')`);
  await shot('start-warning');
  await click('[data-start="cancel"]');
  await until('cancelled: nothing said, nothing started', `!document.querySelector('#tasks-said .st-warn')`);
  key('Escape');
  await until('the box closes', `document.querySelector('#tasks').hidden`);
  fs.rmSync(path.join(fx.root, 'presets'), { recursive: true, force: true });
  await click('#settings-open');
  await until('the settings again', `!document.querySelector('#view-settings').hidden`);
  // for every task: the preset new tasks start with, and a side bar without the Files group; this window follows at once
  await click('[data-page="tasks"]');
  await until('the Tasks page', `${title} === 'Tasks'`);
  await click('[data-row="bar"]');
  await click('[data-group-toggle="files"]');
  await type2('[data-default]', 'pair');
  await shot('settings-tasks');
  await click('[data-save="tasks"]');
  await until('saved for every task, and this window\'s side bar follows', `document.querySelector('#side .group[data-group="files"]').classList.contains('off')`, 8000);
  assert.deepEqual([read().preset, read().side_bar.includes('files'), read().side_bar.length], ['pair', false, 6]);
  await click('[data-page="back"]');
  await until('back in the chat, with its message box', `!document.querySelector('#view-chat').hidden && !document.querySelector('#composer').hidden`);
  fs.rmSync(config);
  fs.rmSync(path.join(fx.g, 'e2e.json'), { force: true });
  await until('with no settings file the usual side bar is back', `!document.querySelector('#side .group[data-group="files"]').classList.contains('off')`, 8000);
});

step('tasks: the side bar lists the tasks opened in this app; the Tasks box lists all, stops one, switches the window to it and back, and removes it after a yes', async () => {
  const two = path.join(fx.root, 'sloth-two'), log = path.join(fx.root, 'cli.log'), fake = path.join(fx.root, 'fake-cli.sh');
  fs.mkdirSync(two);
  fs.writeFileSync(path.join(two, 'group.json'), JSON.stringify({ front: 'ai_sloth', roles: ['coordinator', 'builder', 'tester'], task_title: 'Second task', cwd: { coordinator: fx.repo, builder: fx.repo, tester: fx.repo }, sessions: {} }));
  fs.writeFileSync(fake, `#!/bin/sh\necho "$@ no_window=$AI_SLOTH_NO_WINDOW" >> ${log}\n`, { mode: 0o755 });
  process.env.AI_SLOTH_CLI = fake;
  await js(`dispatchEvent(new Event('focus'))`);
  await until('only the task opened here is in the side bar', `[...document.querySelectorAll('#grp-tasks .task-row')].map((r) => r.dataset.task).join() === 'sloth-e2e' && document.querySelector('#grp-tasks .task-row.current') !== null`);
  await click('#task-manage');
  await until('the Tasks box lists both', `[...document.querySelectorAll('#tasks-list .task-line b')].map((b) => b.textContent).join() === 'e2e,two'`);
  assert.match(await text('#tasks-list [data-line="sloth-e2e"]'), /open here/);
  assert.equal(await js(`return document.querySelector('#tasks-list [data-line="sloth-e2e"] [data-act="ask"]')`), null, 'the task that is open cannot be removed from here');
  // stop and remove are drawn icons that still say what they do
  assert.deepEqual(await js(`return ['stop', 'ask'].map((a) => { const b = document.querySelector('#tasks-list [data-line="sloth-two"] [data-act="' + a + '"]'); return [b.getAttribute('aria-label'), b.title === b.getAttribute('aria-label'), !!b.querySelector('svg'), b.textContent]; })`),
    [['Stop this task. Everything is kept', true, true, ''], ['Remove this task', true, true, '']]);
  await click('#tasks-list [data-line="sloth-two"] [data-act="stop"]');
  await until('stopped through the command', `document.querySelector('#tasks-said').textContent === 'two: Stopped. Everything is kept; resume brings it back.'`);
  assert.equal(fs.readFileSync(log, 'utf8'), 'stop sloth-two no_window=1\n');
  await click('#tasks-list [data-line="sloth-two"] [data-act="show"]');
  await until('now in the side bar too', `[...document.querySelectorAll('#grp-tasks .task-row')].map((r) => r.dataset.task).join() === 'sloth-e2e,sloth-two'`);
  // the new task's preset: a dropdown of names on the New task line, right after the folder button; nothing else
  await until('the presets are listed', `document.querySelectorAll('#task-preset option').length === 3`);
  assert.deepEqual(await js(`return [[...document.querySelectorAll('#task-preset option')].map((o) => [o.value, o.textContent, o.title]),
    document.querySelector('#task-pick').nextElementSibling.id, !!document.querySelector('#task-presets, #task-settings')]`),
    [[['low', 'Small', ''], ['medium', 'Medium', ''], ['high', 'Large', '']], 'task-preset', false]);
  await shot('settings-start-box');
  // the box opens on the preset new tasks start with now, not on what it showed last time
  const pickedTeam = `document.querySelector('#task-preset')?.value`;
  assert.equal(await js(`return ${pickedTeam}`), 'medium');
  key('Escape');
  await until('the box closes', `document.querySelector('#tasks').hidden`);
  assert.equal((await call('settings_do', { action: 'default', data: { name: 'low' } })).ok, true);
  await click('#task-manage');
  await until('reopened on the new default', `!document.querySelector('#tasks').hidden && ${pickedTeam} === 'low'`);
  assert.equal((await call('settings_do', { action: 'default', data: { name: 'medium' } })).ok, true);
  await shot('tasks-box');
  // the keyboard stays inside the box: a typed letter does not land in the chat behind it, and Tab does not leave
  await js(`document.querySelector('#tasks-close').focus()`);
  key('x'); key('Tab'); key('Tab');
  await until('the keyboard stays in the Tasks box', `document.activeElement.id !== 'tasks-close' && document.querySelector('#tasks').contains(document.activeElement) && document.querySelector('#msg').value === ''`);
  key('Escape');
  await until('the box closes', `document.querySelector('#tasks').hidden`);
  await click('#grp-tasks .task-row[data-task="sloth-two"]');
  await until('the same window is on the other task', `document.querySelector('#name')?.textContent === 'two' && document.querySelector('#task')?.textContent === 'Second task' && document.querySelector('#grp-tasks .task-row.current')?.dataset.task === 'sloth-two'`, 15000);
  assert.equal(windows.size, 1, 'no second window was opened');
  await click('#grp-tasks .task-row[data-task="sloth-e2e"]');
  await until('and back', `document.querySelector('#name')?.textContent === 'e2e' && document.querySelectorAll('#items .item').length > 3`, 15000);
  await click('#task-manage');
  await until('the box again', `document.querySelector('#tasks-list [data-line="sloth-two"] [data-act="ask"]') !== null`);
  await click('#tasks-list [data-line="sloth-two"] [data-act="ask"]');
  await until('it asks first', `document.querySelector('#tasks-list [data-line="sloth-two"] .task-acts.ask')?.textContent.startsWith('Remove two? Its notes, plan, attachments and saved secrets are deleted.')`);
  assert.ok(fs.existsSync(two), 'nothing is deleted before the yes');
  await click('#tasks-list [data-line="sloth-two"] [data-act="remove"]');
  await until('removed', `document.querySelector('#tasks-said').textContent.startsWith('Removed two. The folder') && document.querySelectorAll('#tasks-list .task-line').length === 1`);
  assert.equal(fs.existsSync(two), false);
  assert.ok(fs.existsSync(fx.repo), 'the folder it worked in is untouched');
  assert.deepEqual(await js(`return window.sloth.tasks.remove('../work')`), { ok: false, status: 'There is no such task.' });
  assert.deepEqual(await js(`return window.sloth.tasks.remove('sloth-e2e')`), { ok: false, status: 'e2e is open in a window. Switch to another task first.' });
  // more tasks than fit one page: six a page, with the count and arrows
  for (let i = 1; i <= 7; i++) { fs.mkdirSync(path.join(fx.root, `sloth-p${i}`)); fs.writeFileSync(path.join(fx.root, `sloth-p${i}`, 'group.json'), JSON.stringify({ front: 'ai_sloth', cwd: { coordinator: fx.repo } })); }
  await js(`dispatchEvent(new Event('focus'))`);
  await until('the first page of eight tasks', `document.querySelectorAll('#tasks-list .task-line').length === 6 && document.querySelector('#tasks-pages').textContent === '‹tasks 1 to 6 of 8›'`, 8000);
  assert.equal(await js(`return document.querySelector('#tasks-pages [data-page="-1"]').disabled`), true);
  await click('#tasks-pages [data-page="1"]');
  await until('the second page', `[...document.querySelectorAll('#tasks-list .task-line b')].map((b) => b.textContent).join() === 'p6,p7' && document.querySelector('#tasks-pages').textContent === '‹tasks 7 to 8 of 8›'`);
  for (let i = 1; i <= 7; i++) fs.rmSync(path.join(fx.root, `sloth-p${i}`), { recursive: true });
  await js(`dispatchEvent(new Event('focus'))`);
  await until('one page again, no arrows', `document.querySelectorAll('#tasks-list .task-line').length === 1 && document.querySelector('#tasks-pages').textContent === ''`, 8000);
  // a new task: the folder comes from the desktop's dialog (named by the test), the command starts it
  process.env.AI_SLOTH_PICK = fx.repo;
  await click('#task-pick');
  await until('the folder is named', `document.querySelector('#task-folder').textContent === ${JSON.stringify(fx.repo)}`);
  await js(`document.querySelector('#task-id').value = 'bad id!'`);
  await click('#task-start');
  await until('a bad id is refused in words', `document.querySelector('#tasks-said').textContent === 'Not started: an id is 1 to 60 letters, digits, dots, dashes or underscores.'`);
  await js(`document.querySelector('#task-id').value = 'three'`);
  await click('#task-start');
  // the start first checks what the preset needs, so the command runs a moment later: wait for it, not for words on screen
  const last = () => fs.readFileSync(log, 'utf8').trim().split('\n').at(-1);
  for (let i = 0; i < 100 && !last().startsWith('start three'); i++) await sleep(100);
  assert.equal(last(), `start three ${fx.repo} --preset medium no_window=1`);
  key('Escape');
});

app.whenReady().then(async () => {
  fs.rmSync(SHOTS, { recursive: true, force: true });
  let done = 0, failed = null;
  try {
    ({ webContents: wc } = (await firstWindow(windows)).win);
    wc.on('console-message', (e) => (e.level >= 2 || e.level === 'warning' || e.level === 'error') && console.log(`  [page] ${e.message}`));
    ({ js, until, text, click, type, key, shot } = driver(wc, SHOTS));
    for (const [name, fn] of steps) {
      try { await fn(); done++; console.log(`ok   ${name}`); } catch (e) {
        failed = name;
        console.log(`FAIL ${name}\n     ${String(e.message).split('\n').join('\n     ')}`);
        console.log('  [debug] ' + await js(`return JSON.stringify(window.__debug())`).catch((x) => x.message));
        await shot('failed').catch(() => {});
        break;
      }
    }
  } catch (e) { failed = 'setup'; console.log(`FAIL setup: ${e.stack}`); }
  console.log(failed ? `\nstopped at the first failure: ${done} of ${steps.length} steps passed` : `\nall ${steps.length} steps passed`);
  try { execFileSync('gpgconf', ['--homedir', fx.gnupg, '--kill', 'gpg-agent']); } catch { /* none was started */ }
  if (!process.env.KEEP) fs.rmSync(fx.root, { recursive: true, force: true });
  app.exit(failed ? 1 : 0);
});
