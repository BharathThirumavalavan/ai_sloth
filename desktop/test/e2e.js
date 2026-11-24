// End-to-end test: the real window on a throwaway group (test/fixture.js), driven the way a user would use it.
// Run with: electron --no-sandbox --ozone-platform=x11 test/e2e.js    A picture of each screen lands in test/shots/.
// The steps build on each other (one chat, one group), so the run stops at the first one that fails.
// The fixture's times are "now minus N minutes" (up to a few hours). Run near midnight they would fall on the day
// before, and the window writes such a time with its date. So the run's clock is set to midday: the zone whose local
// time is about 12:00 now (Etc/GMT-X is UTC+X). Set before anything reads the time; the window and the bridge inherit it.
process.env.TZ = ((o) => `Etc/GMT${o >= 0 ? '-' : '+'}${Math.abs(o)}`)(12 - new Date().getUTCHours());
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
  AI_SLOTH_CLAUDE_HOME: path.join(fx.root, 'claude-home'),  // what this computer's Claude has installed: one skill and one tool
  // the desktop keyring is a file of the test's own (test/fake_keyring.py): the user's real keyring is never read or written
  PYTHON_KEYRING_BACKEND: 'fake_keyring.Keyring', FAKE_KEYRING_FILE: path.join(fx.root, 'keyring.json'),
  PYTHONPATH: [__dirname, process.env.PYTHONPATH].filter(Boolean).join(path.delimiter) });
const keyringHolds = () => { try { return JSON.parse(fs.readFileSync(process.env.FAKE_KEYRING_FILE, 'utf8')); } catch { return {}; } };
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
const editPlaces = {};  // T035 (3): where the notepad's Edit and Save sit, to compare with a file's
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
  // a plain line to the coordinator says nothing under the box (its tick says it): wait for the send to finish instead
  if (start === '✓ Sent') return until(what, `!document.querySelector('#pending').children.length && !document.querySelector('#msg').value && !document.querySelector('#tray .chip')`, 30000);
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

// The side bar shows one tab at a time (Work, Code, Notes): a step that reads a group opens its tab first.
async function openTab(name) {
  await click(`#side-tabs [data-tab="${name}"]`);
  await until(`the ${name} tab`, `document.querySelector('#side-tabs [data-tab="${name}"]').classList.contains('on')`);
}
// Where things are on screen: [left, top, right, bottom, height, centre line, width] of each element named, null for one not found.
const boxes = (sels) => js(`return ${JSON.stringify(sels)}.map((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom, r.height, (r.top + r.bottom) / 2, r.width].map(Math.round); })`);
const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a} and ${b} differ by more than ${by}px`);
// The header's rule (app.css): every control one height on one centre line, together at the right end.
async function headerControls(head, sels) {
  const [h, ...c] = await boxes([head, ...sels]);
  c.forEach((b, i) => { assert.ok(b, `${sels[i]} is in the header`); near(b[4], c[0][4], 1, `${sels[i]}'s height`); near(b[5], c[0][5], 1, `${sels[i]}'s centre line`); });
  assert.ok(h[2] - Math.max(...c.map((b) => b[2])) <= 24, `the controls end within 24px of the header's right edge (${h[2]} vs ${Math.max(...c.map((b) => b[2]))})`);
  return c;
}
// T035: the way back is ONE "Back to chat" (a left arrow and the words) in the task's top bar, right before the bell; the
// page itself (its header) has no back button and nothing at its right end closes it
async function backInTopBar(page) {
  const got = await js(`const p = document.querySelector(${JSON.stringify(page)}), b = document.querySelector('#back-chat'), bell = document.querySelector('#bell');
    return [!!p && !p.hidden, !p?.querySelector('.back, [aria-label="Back to the chat"], [data-page="back"], .head-tools [aria-label="Close"]'), getComputedStyle(b).visibility, b.nextElementSibling === bell,
      b.textContent.trim(), !!b.querySelector('svg'), Math.round(bell.getBoundingClientRect().left - b.getBoundingClientRect().right) <= 12]`);
  assert.deepEqual(got, [true, true, 'visible', true, 'Back to chat', true, true], `${page}: no back in the page, "Back to chat" shown in the top bar right before the bell`);
}
// A control changes state: everything named keeps its place and size (±1px; [selector, [fields]] checks only those
// fields of boxes()), and a picture of each state is kept as state-<name>-a / -b.
const FIELDS = ['left', 'top', 'right', 'bottom', 'height', 'centre', 'width'];
async function steady(name, named, change, undo) {
  const sels = named.map((n) => (Array.isArray(n) ? n[0] : n)), only = named.map((n) => (Array.isArray(n) ? n[1] : FIELDS.map((_, i) => i)));
  const before = await boxes(sels);
  await shot(`state-${name}-a`);
  await change();
  await sleep(450);  // a fold or a view fades in
  const after = await boxes(sels);
  await shot(`state-${name}-b`);
  sels.forEach((sel, i) => {
    assert.ok(before[i] && after[i], `${name}: ${sel} shows in both states`);
    for (const k of only[i]) near(after[i][k], before[i][k], 1, `${name}: ${sel}'s ${FIELDS[k]}`);
  });
  if (undo) { await undo(); await sleep(450); }
}

const steps = [];
const step = (name, fn) => steps.push([name, fn]);

step('the header says the app, the task, where it runs and what waits', async () => {
  await until('notes shown', `document.querySelectorAll('#items .item').length === 7`);
  assert.equal(await text('#brand'), 'ai_sloth');
  assert.equal(await text('#name'), 'e2e');
  assert.equal(await js(`return document.querySelector('#name').hidden`), false, 'the id shows: neither the folder nor the issue key ends with it');
  assert.equal(await js(`return document.title`), 'ai_sloth · e2e');
  assert.match(await text('#titlebar'), /^ai_sloth(…|.*)\/sloth-test-[^/]+\/worke2e$/, 'the top bar: the app, the folder it works in (whole when short, its end when long), the task\'s id');
  assert.equal(await text('#task'), 'Reminder emails name the wrong technician');
  assert.ok((await text('#folder')).endsWith('/work'), 'the folder the session works in shows');
  await until('the bell counts the question and the builder at a prompt', `document.querySelector('#bell').getAttribute('aria-label').startsWith('2 wait for you: Q2') && document.querySelector('#bell .count').textContent === '2'`);
  // the step now is a chip beside the title while the side bar is hidden; the row of steps is in the side bar only
  assert.deepEqual(await js(`return [document.querySelector('#step-chip').textContent, getComputedStyle(document.querySelector('#step-chip')).display !== 'none']`), ['BUILD', true]);  // steps follow every piece: point 1 has its reports, points 2 and 3 none yet
  assert.match(await text('#alerts'), /The builder waits for your answer\./);
  // no session line at the top (who works is in the side bar); the chat still says an answer is on its way
  // what runs now is inside the pinned plan bar: one bar at the top, no separate NOW box
  await until('now, inside the plan bar', `/^●now: /.test(document.querySelector('#plan .plan-now')?.textContent || '')`);
  assert.equal(await js(`return document.querySelector('#plan .plan-head').getBoundingClientRect().left >= document.querySelector('#main').getBoundingClientRect().left`), true, 'the plan bar stays inside its pane');
  assert.equal(await js(`return document.querySelectorAll('#now .now-line').length`), 0);
  // the plan in force is pinned, so its message in the chat is a thin line, not a second bar
  assert.match(await text('#items .plan-item .plan-marker'), /^Plan v1written \d\d:\d\d · pinned at the top$/);
  assert.deepEqual(await js(`return [getComputedStyle(document.querySelector('#working .dots i')).animationName, getComputedStyle(document.querySelector('#working')).visibility, document.querySelector('#working-text').textContent]`),
    ['dot', 'visible', 'The coordinator is working']);
  assert.ok(await js(`const i = document.querySelector('#titlebar #logo'); return i.complete && i.naturalWidth > 0`), 'the app icon shows in the window\'s top bar');
  // the page owns the top bar and draws the window's own minimise, maximise and close at its right end
  assert.deepEqual(await js(`return [...document.querySelectorAll('#win-ctl [data-win]')].map((b) => [b.dataset.win, b.getAttribute('aria-label'), !!b.querySelector('svg'), b.getBoundingClientRect().right <= innerWidth])`),
    [['min', 'Minimise', true, true], ['max', 'Maximise', true, true], ['close', 'Close', true, true]]);
  // minimise reaches the window without an error; the hidden test window is not really minimised (it would show on the desktop)
  const win = [...windows.values()][0].win, asked = [];
  win.minimize = () => asked.push('min');
  try {
    assert.equal(await js(`window.pageErrors = []; window.onerror = (m) => { pageErrors.push(m); }; document.querySelector('#win-ctl [data-win="min"]').click(); await new Promise((r) => setTimeout(r, 200)); return pageErrors.length`), 0, 'minimise does not throw');
    await until('the window was asked to minimise', () => asked.length === 1);
  } finally { delete win.minimize; }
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
  assert.deepEqual(await js(`return [document.querySelectorAll('#items .answer-form').length, document.querySelector('#items .answer-form').dataset.q, document.querySelector('#items .answer-form .answer-label').textContent]`), [1, '2', 'Your answer']);
  await shot('1-chat');
  // one right edge for the page: the messages, the message box and the bell end on it, and so does the plan line's pin
  const [items, box, bell, pin] = await boxes(['#items', '#box', '#bell', '#items .plan-item .pin']);
  near(items[2], box[2], 2, 'messages and message box right edges');
  near(bell[2], box[2], 2, 'bell and message box right edges');
  near(pin[2], box[2], 2, 'the plan line pin and message box right edges');
  await js(`S.team.team.coordinator.state = 'stopped'; paintTop()`);
  await until('the stopped line', `!!document.querySelector('#alerts .alert-cmd')`);
  assert.deepEqual(await js(`const c = document.querySelector('#alerts .alert-cmd'); return [!!c && c.textContent.endsWith('resume e2e'), c && getComputedStyle(c).marginLeft]`), [true, '6px']);
  // the alert restarts it: a word button, and a yes asked first
  assert.deepEqual(await js(`const b = document.querySelector('#alerts .alert-restart'); return [b?.textContent, b && !b.querySelector('svg'), b && getComputedStyle(b).borderStyle]`), ['Restart', true, 'solid']);
  await click('#alerts .alert-restart');
  await until('asks first', `document.querySelector('#alerts .alert-red').textContent.startsWith('Restart the coordinator?') && document.querySelectorAll('#alerts .icon-btn').length === 2`);
  await click('#alerts .icon-btn:not(.danger)');
  await until('not restarted: the alert again', `!!document.querySelector('#alerts .alert-restart') && !S.restartAsk`);
  await shot('top-stopped');
  await js(`S.team.team.coordinator.state = 'running'; paintTop()`);
});

step('the plan and its work are one bar that folds, and each change explains itself', async () => {
  assert.equal(await js(`return document.querySelector('#plan .plan-head').getAttribute('aria-expanded')`), 'false');
  // folded: the plan's state, one bar per change, and the change moving now with its step
  assert.equal(await js(`return getComputedStyle(document.querySelector('#plan .plan-head > .arrow:first-child'), '::before').content`), '"›"', 'the plan folds with the same arrow as the side bar');
  assert.match(await text('#plan .plan-head'), /^Plan v1✓ agreed \d\d:\d\d·0 of 3 done·Reminder reads the current technician \(1\)testing(●now: .+)?$/);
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

step('the plan\'s progress follows the sessions at work: a working session handed "TEST Point 1" shows that row testing, whatever the files say', async () => {
  // the stand-in team, changed in the page for one paint: only `role` works, handed `asked`; the files say every row is done
  const rowsSay = (role, asked, working = true) => js(`
    const keep = [S.team, S.st.plan.steps, S.planOpen];
    S.team = { ...S.team, team: Object.fromEntries(Object.entries(S.team.team).map(([r, m]) => [r, r === ${JSON.stringify(role)}
      ? { ...m, state: ${working} ? 'working' : 'idle', asked: ['2026-01-01T00:00:00Z', ${JSON.stringify(asked)}] } : { ...m, state: 'idle', asked: null }])) };
    S.st.plan.steps = S.st.plan.rows.map((_, i) => ({ step: 'done', latest: '', point: i + 1 }));
    S.planOpen = true;
    paintPlan();
    const out = [...document.querySelectorAll('#plan .plan-detail tbody tr td:nth-last-child(2)')].map((x) => x.textContent);
    [S.team, S.st.plan.steps, S.planOpen] = keep;
    paintPlan();
    return out;`);
  assert.deepEqual(await rowsSay('tester', 'TEST Point 1 (reminder names)'), ['testing · tester', '✓ done', '✓ done']);
  assert.deepEqual(await rowsSay('builder', 'FIX Point 2'), ['✓ done', 'building · builder', '✓ done']);
  assert.deepEqual(await rowsSay('builder', 'BUILD Point 3 (crew emails)'), ['✓ done', '✓ done', 'building · builder']);
  assert.deepEqual(await rowsSay('coordinator', 'REPLAN Point 1'), ['planning · coordinator', '✓ done', '✓ done']);
  assert.deepEqual(await rowsSay('tester', 'TEST Point 1', false), ['✓ done', '✓ done', '✓ done'], 'a session that is not working moves nothing');
  assert.equal(await js(`return document.querySelector('#plan .plan-head').getAttribute('aria-expanded')`), 'false', 'the plan is back as it was');
});

step('a typed line goes to the coordinator, numbered, and shows as the user\'s line', async () => {
  await type('is the server up?');
  key('Enter');
  await until('delivered', `[...document.querySelectorAll('#items .you .bubble')].some((b) => b.textContent.includes('is the server up?'))`);
  states({ coordinator: 'idle' });  // the stand-in starts working on every line it gets; idle shows the one tick of a line not yet taken up
  await until('sent: no "sent" line under the box; the line shows one grey tick, delivered', `!document.querySelector('#status').textContent.includes('Sent to the coordinator') && (() => { const t = [...document.querySelectorAll('#items .you .bubble')].find((b) => b.textContent.includes('is the server up?'))?.querySelector('.ticks'); return t && t.classList.contains('sent') && /delivered to the coordinator/.test(t.title); })()`);
  assert.deepEqual(lastCall(), ['send', 'sloth-e2e-coordinator', '[from the user, message 3] is the server up?']);
  // the answer's time is a second after the line's: times are whole seconds, and on a tie the chat lists a note before a line
  const answeredAt = new Date(Math.max(Date.now(), Date.parse(fx.rows('talk-sent.jsonl').at(-1).at) + 1000)).toISOString().replace(/\.\d+Z$/, 'Z');
  fs.appendFileSync(path.join(fx.g, 'inbox.jsonl'), `${JSON.stringify({ at: answeredAt, from: 'coordinator', kind: 'info', by: 'test', text: '**The server is up**\n**What happened:**\n- It answers on its port.\n**Nothing needed**' })}\n`);
  await until('once the coordinator answers, the line shows two green ticks', `(() => { const t = [...document.querySelectorAll('#items .you .bubble')].find((b) => b.textContent.includes('is the server up?'))?.querySelector('.ticks'); return t && t.classList.contains('seen') && getComputedStyle(t, '::after').content === '"✓✓"'; })()`, 6000);
  states({ coordinator: 'working' });  // as the stand-in had it, for the steps after
  // text selected in the chat is copied at once
  await until('the answer shows as a note', `[...document.querySelectorAll('#items .note .title')].some((x) => x.textContent.endsWith('The server is up'))`);
  // a mouse press in the chat takes the focus off the message box; a selection made by script alone would leave the box
  // focused with no caret, and the next paste would land nowhere
  await js(`document.activeElement.blur(); const t = [...document.querySelectorAll('#items .note .title')].find((x) => x.textContent.endsWith('The server is up')); const r = document.createRange(); r.selectNodeContents(t); getSelection().removeAllRanges(); getSelection().addRange(r); t.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))`);
  await until('selected text is copied and said so', `document.querySelector('#status').textContent === '✓ Copied.'`);
  for (let i = 0; i < 40 && (await clipboard.readText()) !== 'The server is up'; i++) await new Promise((r) => setTimeout(r, 50));  // the copy goes through the app: wait for it, so it cannot land on a later step's paste
  assert.equal(await clipboard.readText(), 'The server is up', 'the selection is on the clipboard');
  await js(`getSelection().removeAllRanges()`);
  // the message box never moves when the line under it changes, however long that line is
  assert.ok(await js(`const top = () => document.querySelector('#box').getBoundingClientRect().top, a = top(); status('Not sent. ' + 'a long reason that would wrap onto a second line '.repeat(8), 'bad'); const b = top(); status(''); const c = top(); return a === b && b === c && document.querySelector('#status').title === ''`), 'the box stays put while the line under it shows and clears');
  assert.ok(await js(`status('✓ Copied.', 'ok'); const t = document.querySelector('#status').getBoundingClientRect(), b = document.querySelector('#box').getBoundingClientRect(), c = document.querySelector('#composer').getBoundingClientRect(), f = document.querySelector('#foot').getBoundingClientRect(); return getComputedStyle(document.querySelector('#status')).position === 'absolute' && t.top >= f.top && t.bottom <= f.bottom && t.top > b.bottom && Math.abs(c.bottom - b.bottom) <= 1`), 'what an action answered is a toast on the footer bar, never over the chat or the box; nothing moves');
  assert.equal(fx.rows('talk-sent.jsonl').at(-1).text, 'is the server up?');
  assert.equal(await js(`return [...document.querySelectorAll('#items .you .bubble')].at(-1).textContent`), 'is the server up?');
  assert.equal(await js(`return document.querySelector('#msg').value`), '');
  // "is the server up?" ends with a question mark: it asks back, so question 2 still waits
  assert.match(await js(`return document.querySelector('#bell').getAttribute('aria-label')`), /Q2/);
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
  await until('sent', `document.querySelectorAll('#tray .chip').length === 0 && !document.querySelector('#pending').children.length`);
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

step('a link in the user\'s own line can be clicked, and opens in the browser', async () => {
  const { shell } = require('electron'), real = shell.openExternal, opened = [];
  shell.openExternal = async (u) => { opened.push(u); };  // the test never opens a real browser
  try {
    await type('the run is at https://example.com/run/43 please check');
    key('Enter');
    await until('sent: the line is in the chat with its tick', `[...document.querySelectorAll('#items .you .bubble')].at(-1)?.textContent.includes('example.com/run/43') && !!document.querySelector('#items .you:last-of-type .ticks, #items .you .ticks')`);
    const bubble = `[...document.querySelectorAll('#items .you .bubble')].at(-1)`;
    await until('the link in the sent line', `${bubble}?.querySelector('[data-href]')?.dataset.href === 'https://example.com/run/43'`);
    assert.equal(await js(`return ${bubble}.textContent`), 'the run is at https://example.com/run/43 please check', 'the words around the link are kept');
    await js(`${bubble}.querySelector('[data-href]').click()`);
    for (let i = 0; i < 40 && !opened.length; i++) await sleep(50);
    assert.deepEqual(opened, ['https://example.com/run/43']);
  } finally {
    shell.openExternal = real;
  }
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
  await until('the "not sent" goes once the question is gone', `document.querySelector('#status').textContent === ''`, 6000);
  await type('');
});

step('the side bar: steps, changed files as a tree, the team', async () => {
  key('b', ['control']);
  await until('side bar shown', `!document.querySelector('#app').classList.contains('side-hidden')`);
  await openTab('code');
  await until('changes listed', `document.querySelectorAll('#grp-changes .file').length === 2`);
  assert.equal(await js(`return [...document.querySelectorAll('#grp-changes .row')].map((r) => r.textContent).join(' / ')`),
    'work / app / Anames.js / Mreminders.js', 'names only: the counts are in the tooltips');
  assert.deepEqual(await js(`return [...document.querySelectorAll('#grp-changes .row.repo, #grp-changes .row.file')].map((r) => r.title)`),
    ['work · 2 files changed', 'app/names.js · +3 −0', 'app/reminders.js · +3 −2']);
  // a group's sum shows only while it is folded (as Team's does); open, its title's tooltip still says it
  const sum = (g) => js(`const f = document.querySelector('.group[data-group="${g}"] .fold'); return [getComputedStyle(f.querySelector('.fold-sum')).display !== 'none', f.title]`);
  assert.deepEqual(await sum('changes'), [false, '2 files · +6 −2'], 'open: no sum beside the title');
  await click('.group[data-group="changes"] .fold');
  await until('Changes folded', `document.querySelector('.group[data-group="changes"]').classList.contains('is-folded')`);
  assert.deepEqual(await sum('changes'), [true, '2 files · +6 −2'], 'folded: the sum shows');
  await click('.group[data-group="changes"] .fold');
  await until('Changes open again', `!document.querySelector('.group[data-group="changes"]').classList.contains('is-folded')`);
  assert.deepEqual(await js(`return [...document.querySelectorAll('.group[data-group] .fold-sum')].filter((x) => x.textContent && !x.classList.contains('when-folded')).map((x) => x.textContent)`), [], 'every group\'s sum is for folded groups only');
  // the fold arrows are drawn by the style sheet, the same › as every other fold arrow
  assert.deepEqual(await js(`return [...document.querySelectorAll('#grp-changes .row .arrow')].map((a) => getComputedStyle(a, '::before').content)`), ['"›"', '"›"']);
  // a folder row folds: its files go and its arrow turns back; a second click brings them back
  await click('#grp-changes .row.folder');
  await until('the folder folded', `!document.querySelector('#grp-changes .file') && !document.querySelector('#grp-changes .row.folder .arrow').classList.contains('open')`);
  await click('#grp-changes .row.folder');
  await until('the folder open again', `document.querySelectorAll('#grp-changes .file').length === 2 && document.querySelector('#grp-changes .row.folder .arrow').classList.contains('open')`);
  // what is clicked is at least 24 pixels each way (Notes holds the Secrets and Notepad +, Work the team's)
  const small = (sels) => js(`return [...document.querySelectorAll('${sels}')].filter((b) => { const r = b.getBoundingClientRect(); return r.width < 24 || r.height < 24; }).map((b) => b.id || b.className)`);
  await openTab('notes');
  assert.deepEqual(await small('#secret-add, #pad-add'), []);
  await openTab('work');
  await until('the team as it is now (the screen the step before put back is read on the next poll)', `/coordinator●.*builder●.*tester○/s.test(document.querySelector('.group[data-group="team"]').textContent)`);
  // a running session reads green, an idle one grey, one that asks amber: never the same look
  const colour = (role) => js(`return getComputedStyle(document.querySelector('#grp-team .card[data-role="${role}"] .right')).color`);
  assert.deepEqual(await small('#team-add, #task-manage, #task-new, #side-toggle, #attach, #grp-team .twist:not(.none)'), []);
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
  assert.equal(await js(`return document.querySelectorAll('#grp-team .member')[2].textContent`), 'tester○');
  assert.deepEqual(await js(`return [...document.querySelectorAll('#grp-team .member-line .dot-only')].map((d) => [d.title, d.className.match(/s-\\w+/)[0]])`), [['running', 's-working'], ['asks you', 's-waiting'], ['idle', 's-idle']], 'each state is a coloured dot; its word is the tooltip');
  assert.match(await text('#grp-steps .current'), /^●Build$/);
  assert.match(await js(`return document.querySelector('#grp-steps .current').title`), /^The step now/, '"now" is in the tooltip');
  await shot('5-side-bar');
});

step('a changed file opens its diff, side by side by default or one column; a click on a step goes back to the chat', async () => {
  assert.equal(await js(`return getComputedStyle(document.querySelector('#back-chat')).visibility`), 'hidden', 'on the chat "Back to chat" keeps its place, unseen');
  const [bellOnChat] = await boxes(['#bell']);
  await js(`[...document.querySelectorAll('#grp-changes .file')].find((f) => f.dataset.path === 'app/reminders.js').click()`);
  await until('diff rows, side by side at first', `document.querySelectorAll('#diff-body .lines.two .dl').length > 5 && document.querySelector('#diff-two-btn').classList.contains('on')`);
  await backInTopBar('#view-diff');
  assert.deepEqual((await boxes(['#bell']))[0], bellOnChat, '"Back to chat" showing moves not the bell');
  // the header: Submit review then the switch, one standard gap apart
  assert.equal(await js(`return Math.round(document.querySelector('#view-diff .seg').getBoundingClientRect().left - document.querySelector('#review-submit').getBoundingClientRect().right)`), 8, 'Submit review and the switch are --gap apart');
  await click('#diff-one-btn');
  await until('one column', `!document.querySelector('#diff-body .two') && document.querySelectorAll('#diff-body .dl').length > 5`);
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
  const diffHead = ['#review-submit', '#view-diff .seg', '#view-diff .fv-find-open'];
  const one = await headerControls('#view-diff .view-head', diffHead);
  await click('#diff-two-btn');
  await until('side by side', `document.querySelector('#diff-body .lines.two')`);
  assert.deepEqual(await headerControls('#view-diff .view-head', diffHead), one, 'switching to side by side moves no control in the header');
  const [l, r] = await js(`return [document.querySelectorAll('#diff-body .dl.side-l').length, document.querySelectorAll('#diff-body .dl.side-r').length]`);
  assert.equal(l, r, 'both sides have the same number of rows, so they stay level');
  // a long line wraps (no sideways scroll), and its row's other side grows with it: every row's two cells share one top and height
  const long = 'const reminder = ' + 'technician_follow_up_window '.repeat(30) + ';';
  const rows = `[...document.querySelectorAll('#diff-body .dl.side-l')].map((c) => [c.getBoundingClientRect(), c.nextElementSibling.getBoundingClientRect()]).map(([a, b]) => [Math.round(a.top - b.top), Math.round(a.height - b.height)])`;
  const was = await js(`const t = document.querySelector('#diff-body .dl.side-l.del .t'), old = t.textContent; t.textContent = ${JSON.stringify(long)}; return old`);
  assert.deepEqual(await js(`const b = document.querySelector('#diff-body'), c = document.querySelector('#diff-body .dl.side-l.del'), one = parseFloat(getComputedStyle(c).lineHeight);
    return [c.getBoundingClientRect().height > one * 2, b.scrollWidth <= b.clientWidth, [...b.querySelectorAll('.dl')].every((d) => d.scrollWidth <= d.clientWidth + 1)]`), [true, true, true], 'the long line wraps; nothing scrolls sideways');
  assert.deepEqual((await js(`return ${rows}`)).filter(([t, ht]) => Math.abs(t) > 1 || Math.abs(ht) > 1), [], 'left and right cells of each row start and end level');
  await js(`document.querySelector('#diff-body .dl.side-l.del .t').textContent = ${JSON.stringify(was)}`);
  await shot('7-diff-side-by-side');
  // a step that was reached is a button: Plan goes to the plan's message, the others go to their place in the chat; one not reached yet is not
  assert.deepEqual(await js(`return [...document.querySelectorAll('#grp-steps .step')].map((s) => s.tagName)`), ['BUTTON', 'BUTTON', 'BUTTON', 'DIV', 'DIV', 'DIV']);
  // from another page a step only brings the chat back; it opens only when clicked on the chat
  await click('#grp-steps .step[data-step="0"]');
  await until('the chat, with no step box opened', `!document.querySelector('#view-chat').hidden && document.querySelector('#view-diff').hidden && !document.querySelector('#step-notes').childElementCount`);
  await click('#grp-steps .step[data-step="1"]');
  await until('the chat, at the plan\'s own message, opened', `document.querySelector('#items .plan-item .plan-head').getAttribute('aria-expanded') === 'true'`);
  await click('#items .plan-item .plan-head');
  await click('#grp-steps .step[data-step="0"]');
  await until('the start of the chat', `document.querySelector('#chat').scrollTop === 0`);
  // the step's own card: what was said during it, each line going to its message; "close" takes it away
  // in the plan's own box, folded to its head line; a click on the head opens its list, and folds it again
  await until('the step card, folded', `document.querySelector('#step-notes .plan-box .plan-head')?.textContent.includes('message') && document.querySelector('#step-notes .plan-head').getAttribute('aria-expanded') === 'false' && !document.querySelector('#step-notes .step-note')`);
  assert.deepEqual(await js(`const a = getComputedStyle(document.querySelector('#step-notes .plan-box')), b = getComputedStyle(document.querySelector('#plan .plan-box')); return [a.borderRadius === b.borderRadius, a.borderStyle === b.borderStyle, a.backgroundColor === b.backgroundColor, a.borderColor === b.borderColor]`), [true, true, true, true], 'drawn as the plan\'s box, green like the agreed plan');
  await shot('7b-step-card-folded');
  await click('#step-notes .plan-head');
  await until('the step card, opened', `document.querySelector('#step-notes .plan-head').getAttribute('aria-expanded') === 'true' && document.querySelectorAll('#step-notes .step-note').length > 0`);
  // the plan and the step box open together: they share the space, scroll inside, and never cover the chat or the message box
  if (!(await js(`return !!document.querySelector('#plan .plan-detail')`))) await click('#plan .plan-head');
  await until('plan and step box both open, both above the message box, the chat keeps a third', `(() => { const c = document.querySelector('#composer').getBoundingClientRect().top, v = document.querySelector('#view-chat').getBoundingClientRect(), k = document.querySelector('#chat-box').getBoundingClientRect();
    return !!document.querySelector('#plan .plan-detail') && ['#plan', '#step-notes'].every((x) => document.querySelector(x).getBoundingClientRect().bottom <= k.top + 1) && k.bottom <= c + 1 && k.height >= v.height * 0.32; })()`);
  await click('#plan .plan-head');
  await shot('7b-step-card');  // twice: the hidden test window hands back the frame from before the chat faded in
  await shot('7b-step-card');
  await click('#step-notes .plan-head');
  await until('the step card, folded again', `!document.querySelector('#step-notes .step-note')`);
  await click('#step-notes .pin');
  await until('the step card closed', `!document.querySelector('#step-notes').childElementCount`);
  // the plan is pinned at the top until the user unpins it; its message stays in the chat, and pins it back
  await click('#plan .pin');
  await until('unpinned', `!document.querySelector('#plan').childElementCount && document.querySelector('#items .plan-item .pin').getAttribute('aria-label') === 'Pin the plan' && !!document.querySelector('#items .plan-item .pin svg')`);
  await shot('7c-plan-unpinned');
  const planLine = (box) => js(`const p = (s) => document.querySelector('${box} .plan-head > ' + s);
    return [/^✓ agreed \\d\\d:\\d\\d$/.test(p('.ok').textContent), /^\\d+ of \\d+ done$/.test(p('.count').textContent), ...['.ok', '.count'].map((s) => p(s).scrollWidth <= p(s).clientWidth)]`);
  assert.deepEqual(await planLine('#items .plan-item'), [true, true, true, true], 'the folded plan line never cuts "agreed" or "of N done"');
  await click('#items .plan-item .pin');
  await until('pinned again', `document.querySelector('#plan .plan-head') && document.querySelector('#items .plan-item .pin').getAttribute('aria-label') === 'Unpin the plan'`);
  assert.deepEqual(await planLine('#plan'), [true, true, true, true], 'nor does the pinned one');
  await js(`document.querySelector('#chat').scrollTop = document.querySelector('#chat').scrollHeight`);
  assert.equal(await js(`return document.querySelector('#grp-changes .file.current')`), null);
});

step('a code review on the diff, as on GitHub: a + on a line opens a box under it, comments wait on their lines, and Submit review sends them all as one message', async () => {
  const open = async (file) => {
    await js(`[...document.querySelectorAll('#grp-changes .file')].find((f) => f.dataset.path === ${JSON.stringify(file)}).click()`);
    await until(`the diff of ${file}`, `document.querySelector('#diff-path').textContent.endsWith(${JSON.stringify(file)}) && document.querySelectorAll('#diff-body .dl.add').length > 0`);
  };
  const line = (i) => `document.querySelectorAll('#diff-body .dl.add')[${i}]`, plus = (i) => `${line(i)}.querySelector('button.dl-add')`;
  const cites = (i) => js(`const l = ${line(i)}; return [l.querySelector('.n').textContent, l.querySelector('.t').textContent.trim()]`);
  const submit = `[document.querySelector('#review-submit').disabled, document.querySelector('#review-submit').getAttribute('aria-label')]`;
  const hover = async (i) => {
    const [x, y] = await js(`const r = ${line(i)}.getBoundingClientRect(); return [Math.round(r.left + 200), Math.round(r.top + r.height / 2)]`);
    wc.sendInputEvent({ type: 'mouseMove', x, y });
    await until(`the + on line ${i}, under the pointer`, `getComputedStyle(${plus(i)}).opacity === '1'`);
  };
  const plusOpens = async (i) => {
    await hover(i);
    await js(`${plus(i)}.click()`);
    await until(`a box under line ${i}, with the keyboard in it`, `${line(i)}.nextElementSibling?.matches('.rv-edit') && document.activeElement.matches('.rv-edit textarea.rv-in')`);
  };
  await open('app/reminders.js');
  await click('#diff-one-btn');
  await until('one column', `!document.querySelector('#diff-body .two') && document.querySelectorAll('#diff-body .dl.add').length === 3`);
  assert.deepEqual(await js(`return [...${submit}, !!document.querySelector('#view-diff .view-head #review-submit')]`), [true, 'Submit review', true], 'Submit review is always in the diff\'s head, off with no comment');
  const headBefore = await boxes(['#review-submit', '#view-diff .seg', '#view-diff .fv-find-open']);
  // the + shows only under the pointer, and names its line
  const [n0] = await cites(0), [n1, t1] = await cites(1);
  assert.equal(await js(`return getComputedStyle(${plus(0)}).opacity`), '0');
  await hover(0);
  assert.equal(await js(`return ${plus(0)}.getAttribute('aria-label')`), `Comment on line ${n0}`);
  // a click opens a box under the line; Shift+Enter is a new line, Enter adds the comment
  await plusOpens(0);
  await js(`document.querySelector('.rv-in').value = 'why is this'`);
  key('Enter', ['shift']);
  await until('Shift+Enter: a new line, the box stays', `document.querySelector('.rv-in')?.value.includes('\\n')`);
  await js(`document.querySelector('.rv-in').value = 'why is this needed?'`);
  key('Enter');
  await until('Enter adds it under its line', `!document.querySelector('.rv-edit') && ${line(0)}.nextElementSibling?.matches('.rv-note') && ${line(0)}.nextElementSibling.textContent === 'why is this needed?'`);
  assert.deepEqual(await js(`return ${submit}`), [false, 'Submit review (1)']);
  // the box, as on GitHub: the words to type, then Cancel and Add to review at its bottom right, all in view without scrolling
  await plusOpens(1);
  assert.deepEqual(await js(`const b = document.querySelector('#diff-body').getBoundingClientRect(), e = document.querySelector('.rv-edit').getBoundingClientRect(), t = document.querySelector('.rv-edit textarea').getBoundingClientRect(), btns = [...document.querySelectorAll('.rv-edit .rv-btns button')];
    return [btns.map((x) => x.textContent), btns.every((x) => { const r = x.getBoundingClientRect(); return r.top >= t.bottom && r.bottom <= b.bottom && r.top >= b.top && r.left >= b.left && r.right <= b.right; }), Math.abs(btns.at(-1).getBoundingClientRect().right - t.right) <= 1, e.width >= b.width * 0.85, document.querySelector('#diff-body').scrollWidth <= document.querySelector('#diff-body').clientWidth]`),
  [['Cancel', 'Add to review'], true, true, true, true], 'Cancel and Add to review sit under the words at the bottom right, the box the diff\'s full width, all in view');
  await click('.rv-edit .rv-btns .st-btn');
  await until('Cancel closes the box', `!document.querySelector('.rv-edit')`);
  // Add to review adds too
  await plusOpens(1);
  await js(`document.querySelector('.rv-in').value = 'rename this'`);
  await click('.rv-edit .rv-ok');
  await until('Add to review adds it', `!document.querySelector('.rv-edit') && ${line(1)}.nextElementSibling?.textContent === 'rename this'`);
  // a third box, open for the picture (a + showing, an open box, two comments), then Esc: nothing added, still on the diff
  await plusOpens(2);
  await js(`document.querySelector('.rv-in').value = 'never sent'`);
  await hover(2);
  await shot('diff-review');
  // Submit on (with a count) keeps its whole box; the find button and the switch stay exactly where they were
  const headAfter = await boxes(['#review-submit', '#view-diff .seg', '#view-diff .fv-find-open']);
  for (const k of [0, 1, 2, 3, 4]) near(headAfter[0][k], headBefore[0][k], 1, `Submit review on: its ${FIELDS[k]} (room for its count is kept)`);
  assert.deepEqual(headAfter[1], headBefore[1], 'Submit review on does not move the switch');
  for (const k of [0, 1, 2, 3, 4]) near(headAfter[2][k], headBefore[2][k], 1, `find does not move: its ${FIELDS[k]}`);
  key('Escape');
  await until('Esc cancels the box only', `!document.querySelector('.rv-edit') && !document.querySelector('#view-diff').hidden`);
  assert.deepEqual(await js(`return [document.querySelectorAll('#diff-body .rv-note').length, ...${submit}]`), [2, false, 'Submit review (2)']);
  // side by side: a box on a Before line opens under the whole row, the full width, never inside one side
  await click('#diff-two-btn');
  await until('side by side', `document.querySelector('#diff-body .lines.two .dl.side-l.del')`);
  await js(`document.querySelector('#diff-body .dl.side-l.del button.dl-add').click()`);
  await until('a box under the row', `document.querySelector('.rv-edit')`);
  assert.deepEqual(await js(`const e = document.querySelector('.rv-edit').getBoundingClientRect(), c = document.querySelector('#diff-body .dl.side-l.del.editing'), l = document.querySelector('#diff-body .lines.two').getBoundingClientRect();
    return [e.top >= c.getBoundingClientRect().bottom - 1 && e.top >= c.nextElementSibling.getBoundingClientRect().bottom - 1, e.width >= l.width * 0.85, getComputedStyle(document.querySelector('.rv-edit')).gridColumnStart]`), [true, true, '1']);
  key('Escape');
  await until('closed', `!document.querySelector('.rv-edit')`);
  await click('#diff-one-btn');
  await until('one column again', `!document.querySelector('#diff-body .two')`);
  // a comment in another file joins the same review
  await open('app/names.js');
  const [n2, t2] = await cites(0);
  await plusOpens(0);
  await js(`document.querySelector('.rv-in').value = 'needs a test'`);
  key('Enter');
  await until('three comments', `document.querySelector('#review-submit').getAttribute('aria-label') === 'Submit review (3)'`);
  // T033 i: a saved comment opens as a card, as on GitHub: its words formatted, then Cancel, Edit, Delete and Save at its
  // bottom right (words, with an icon where it helps), and no lone ×
  await open('app/reminders.js');
  await until('its two comments are back on their lines', `document.querySelectorAll('#diff-body .rv-note').length === 2`);
  await click('#diff-body .rv-note');
  await until('the first opens as a card', `document.querySelector('#diff-body .rv-card .rv-text')?.textContent === 'why is this needed?'`);
  assert.deepEqual(await js(`const c = document.querySelector('#diff-body .rv-card'); return [[...c.querySelectorAll('.rv-btns button')].map((b) => [b.textContent, !!b.querySelector('svg'), b.disabled]), !!c.querySelector('.icon-btn')]`),
    [[['Cancel', false, false], ['Edit', true, false], ['Delete', true, false], ['Save', false, true]], false], 'Save is off until the words change; no × on it');
  await shot('t033-saved-comment');
  await click('#diff-body .rv-card .rv-btns .st-btn');
  await until('Cancel closes it and changes nothing', `!document.querySelector('#diff-body .rv-card') && [...document.querySelectorAll('#diff-body .rv-note')].map((x) => x.textContent).join() === 'why is this needed?,rename this'`);
  // a click on its words puts them in a box; what is saved shows formatted
  await click('#diff-body .rv-note');
  await click('#diff-body .rv-card .rv-text');
  await until('the words in a box, the keyboard in it', `document.activeElement.matches('#diff-body .rv-card textarea') && document.activeElement.value === 'why is this needed?'`);
  await js(`const t = document.querySelector('#diff-body .rv-card textarea'); t.value = 'why is **this** needed?'; t.dispatchEvent(new Event('input'))`);
  assert.equal(await js(`return document.querySelector('#diff-body .rv-card .rv-ok').disabled`), false, 'Save is on once the words changed');
  await click('#diff-body .rv-card .rv-ok');
  await until('saved and closed, its words formatted', `!document.querySelector('#diff-body .rv-card') && document.querySelector('#diff-body .rv-note strong')?.textContent === 'this'`);
  // Delete asks first; Yes, delete deletes it
  await click('#diff-body .rv-note');
  await click('#diff-body .rv-card .st-btn.danger');
  await until('asked first', `document.querySelector('#diff-body .rv-card .rv-ask')?.textContent === 'Delete this comment?' && document.querySelectorAll('#diff-body .rv-note').length === 1`);
  await click('#diff-body .rv-card .st-btn.danger');
  await until('the first is gone', `[...document.querySelectorAll('#diff-body .rv-note')].map((x) => x.textContent).join() === 'rename this' && document.querySelector('#review-submit').getAttribute('aria-label') === 'Submit review (2)'`);
  const sends = () => fx.calls().filter((c) => c[0] === 'send').length, before = sends();
  await click('#review-submit');
  await statusIs('sent', '✓ Review sent to the coordinator: 2 comments.');
  assert.equal(sends(), before + 1, 'one message for the whole review');
  const [cmd, to, sent] = lastCall();
  assert.deepEqual([cmd, to], ['send', 'sloth-e2e-coordinator']);
  const want = ['Code review: 2 comments to fix.', `1. work/app/reminders.js:${n1} \`${t1}\` — rename this`, `2. work/app/names.js:${n2} \`${t2}\` — needs a test`].join('\n');
  assert.equal(/^\[from the user, message \d+\] (.*)$/s.exec(sent)?.[1], want);
  assert.equal(fx.rows('talk-sent.jsonl').at(-1).text, want);
  await until('the notes are gone and Submit is off again', `!document.querySelector('#diff-body .rv-note') && !document.querySelector('#diff-body .has-comment') && document.querySelector('#review-submit').disabled && document.querySelector('#review-submit').getAttribute('aria-label') === 'Submit review'`);
  key('Escape');
  await until('back in the chat, the review as the user\'s line', `!document.querySelector('#view-chat').hidden && [...document.querySelectorAll('#items .you .bubble')].at(-1)?.textContent.startsWith('Code review: 2 comments to fix.')`);
});

step('a team member\'s live screen shows in colour, and typing there goes to that session only', async () => {
  await click('#grp-team .card[data-role="coordinator"]');
  await until('its screen', `document.querySelectorAll('#peek-screen .sl').length >= 6`);
  assert.equal(await js(`return [...document.querySelectorAll('#peek-screen .sl span')].find((s) => s.textContent === '3 files changed')?.style.color`), 'rgb(127, 191, 143)');
  assert.equal(await text('#target'), 'What you type here goes straight to the coordinator. Esc goes back.', 'on the coordinator\'s own page: no "not through the coordinator"');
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
  assert.match(await text('#grp-team'), /^coordinator●├helper 1●└agent-smithbuilder[●○]tester[●○]$/);
  assert.equal(await js(`return document.querySelector('#grp-team .helper .grow').title`), 'review the change for mistakes', 'a helper\'s task is its tooltip');
  await click('#grp-team .card.smith');
  await until('the chat', `document.querySelector('#peek-screen').textContent.includes('3 of the last 5 runs never logged an end.')`);
  assert.equal(await text('#status'), '', 'another page: the word about the line sent to the tester stays behind');
  assert.deepEqual([await text('#peek-name'), await js(`return document.querySelector('#view-peek > .view-head').hidden`)], ['agent-smith', true], 'the Agent Smith page has no header (T037)');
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
  await until('the bell no longer counts the builder', `document.querySelector('#bell').getAttribute('aria-label') === 'Nothing waits for you' && getComputedStyle(document.querySelector('#bell')).visibility === 'hidden'`);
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
  // a step's card stays neutral while the plan waits: green comes only with the agreed plan
  await js(`document.querySelector('#grp-steps .step[data-step="0"]').click()`);
  await until('the step card, neutral while the plan waits', `document.querySelector('#step-notes .plan-box') && !document.querySelector('#step-notes .plan-box').classList.contains('approved')`);
  await js(`document.querySelector('#step-notes .pin').click()`);
  await until('the step card closed', `!document.querySelector('#step-notes').childElementCount`);
  // a step box open on the chat closes when the user goes to the Team page: coming back opens none
  await js(`document.querySelector('#grp-steps .step[data-step="0"]').click()`);
  await until('the step card again', `document.querySelector('#step-notes .plan-box')`);
  await click('#grp-team .card[data-role="coordinator"]');
  await until('the team page', `document.querySelector('#view-chat').hidden`);
  await backInTopBar('#view-peek');
  assert.equal(await js(`return document.querySelector('#view-peek > .view-head').hidden`), true, 'a running session\'s page has no header');
  await click('#back-chat');
  await until('back on the chat with no step box', `!document.querySelector('#view-chat').hidden && !document.querySelector('#step-notes').childElementCount`);
  await shot('9b-back-from-team-no-step-box');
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
  await until('the bell and the answer form in the message', `document.querySelector('#bell').getAttribute('aria-label') === '1 waits for you: Q3. Click to go to it' && document.querySelector('#items > :last-child .answer-form')?.dataset.q === '3'`);
  assert.deepEqual(await js(`return [...document.querySelectorAll('#items .answer-form .ask-choice')].map((l) => [l.querySelector('input').type, l.textContent])`), [['radio', 'Yes, stop it'], ['radio', 'No, leave it running']]);
  await click('#items .answer-form .ask-send');
  await until('nothing chosen yet: said inside the form, not under the message box', `document.querySelector('#items .answer-form .ask-error').textContent === '✗ Choose or type an answer first.' && !document.querySelector('#status').textContent.includes('Choose')`);
  await js(`document.querySelector('#items .answer-form .ask-choice input').click(); document.querySelector('#items .answer-form .ask-text').value = 'after the run finishes'`);
  await shot('12a-question-with-choices');
  await click('#items .answer-form .ask-send');
  await until('nothing waits', `document.querySelector('#bell').getAttribute('aria-label') === 'Nothing waits for you' && !document.querySelector('#items .answer-form')`);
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

  // typing a note keeps the chosen answer; Reject answers nothing: the team is told once, and the question waits no more, after a reload too
  await ask('**Old question**\n**What I need from you:**\n- Keep the old test server?', { type: 'one', choices: ['Keep it', 'Stop it'] });
  await until('question 6 has its form', `document.querySelector('#items .answer-form')?.dataset.q === '6'`);
  await js(`document.querySelectorAll('#items .answer-form .ask-choice input')[1].click(); document.querySelector('#items .answer-form .ask-text').focus()`);
  for (const k of ['o', 'k']) { key(k); await sleep(60); }
  assert.deepEqual(await js(`return [...document.querySelectorAll('#items .answer-form .ask-choice input')].map((i) => i.checked).concat(document.querySelector('#items .answer-form .ask-text').value)`), [false, true, 'ok']);
  assert.deepEqual(await js(`const b = document.querySelector('#items .answer-form .ask-reject'); const s = document.querySelector('#items .answer-form .ask-send'); return [b.textContent, !!b.querySelector('svg'), b.previousElementSibling.className, b.offsetHeight === s.offsetHeight]`), ['Reject', false, 'ask-send', true], 'two text buttons, one height, words only');
  // T037: a toast never covers the answer form's buttons
  assert.equal(await js(`status('✓ Plan version 1 agreed.', 'ok'); const t = document.querySelector('#status').getBoundingClientRect(); return [...document.querySelectorAll('#items .answer-form button, #items .answer-form')].some((x) => { const r = x.getBoundingClientRect(); return r.left < t.right && t.left < r.right && r.top < t.bottom && t.top < r.bottom; })`), false, 'the toast is clear of the answer form and its buttons');
  await shot('12b-question-reject-button');
  const sent = fx.calls().length;
  await click('#items .answer-form .ask-reject');
  await until('question 6 waits no more', `document.querySelector('#bell').getAttribute('aria-label') === 'Nothing waits for you' && !document.querySelector('#items .answer-form')`);
  assert.equal(fx.calls().length, sent + 1, 'one message to the team');
  assert.match(lastCall()[2], /^\[from the user, message \d+\] Q6: rejected — the user will not answer this question\. Stop waiting for it and carry on without it\.$/);
  wc.reload();
  await until('the chat after a reload', `document.querySelectorAll('#items .note').length > 3`, 15000);
  await sleep(SETTLE);
  assert.equal(await js(`return [document.querySelector('#bell').getAttribute('aria-label'), !!document.querySelector('#items .answer-form')].join('|')`), 'Nothing waits for you|false');
});

step('a secret is saved in the desktop keyring, listed by name only, usable by a session, and can be deleted', async () => {
  const secret = 'tok-4f9a-NOT-A-REAL-ONE', file = path.join(fx.g, 'credentials', 'ACCESS_TOKEN.keyring');
  const task = path.basename(fs.realpathSync(fx.g));
  await openTab('notes');
  assert.match(await text('.group[data-group="secrets"]'), /Secrets\s*$/, 'an empty list shows only its + (nothing that cannot be acted on)');
  assert.deepEqual(await js(`const b = document.querySelector('.group[data-group="secrets"] button.add'); return [b.getAttribute('aria-label'), !!b.querySelector('svg')]`), ['Add a secret', true], 'the + is a drawn icon named in its label');
  await click('#secret-add');
  await until('the dialog', `!document.querySelector('#secret').hidden`);
  // Tab goes round inside the box (the ×, name, value, the tick box, Cancel, Save) and never to the window behind it
  for (let i = 0; i < 7; i++) key('Tab');
  await until('seven Tabs end on the second field', `document.activeElement.id === 'secret-value'`);
  assert.equal(await js(`return document.querySelector('#secret-value').type`), 'password');
  await js(`document.querySelector('#secret-name').value = 'my token'; document.querySelector('#secret-value').value = ${JSON.stringify(secret)}`);
  await click('#secret-save');
  await until('a bad name is refused', `document.querySelector('#secret-error').textContent.startsWith('Use letters, digits and _ only')`);
  await js(`document.querySelector('#secret-name').value = 'ACCESS_TOKEN'`);
  await shot('12-secret-dialog');
  await click('#secret-save');
  await until('saved and listed', `document.querySelector('#secret').hidden && document.querySelector('#grp-secrets .secret .grow')?.textContent === 'ACCESS_TOKEN'`);
  assert.ok(!fs.readFileSync(file).includes(secret.slice(0, 4)), 'the file beside it holds only when it was saved');
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.deepEqual([keyringHolds()[`ai_sloth|${task}/ACCESS_TOKEN`], keyringHolds()[`ai_sloth|${task}/ACCESS_TOKEN#hint`]], [secret, 'tok-'], 'the value and its 4-character preview are in the keyring');
  // shortcut (main.js secrets:save): a gpg copy too, while the installed app's sessions load gpg files only
  assert.ok(!fs.readFileSync(path.join(fx.g, 'credentials', 'ACCESS_TOKEN.gpg')).includes(secret), 'the gpg copy is encrypted');
  assert.ok(!(await js(`return document.documentElement.innerHTML`)).includes(secret), 'the value is nowhere in the window');
  assert.deepEqual((await js(`return window.sloth.secrets()`)).map((s) => [Object.keys(s).sort((a, b) => a.localeCompare(b)).join(), s.hint]), [['hint,name,saved,shared,stuck', 'tok-']], 'names, dates and previews only');
  // a session's way to it: source the task's secrets.sh inside the command that needs it
  const got = execFileSync('bash', ['-c', `source "${fx.g}/secrets.sh" && printf %s "$ACCESS_TOKEN"`], { encoding: 'utf8' });
  assert.equal(got, secret);
  // a secret for every task: kept beside the tasks, marked in the list, and found by any task's secrets.sh
  await click('#secret-add');
  await js(`document.querySelector('#secret-name').value = 'SHARED_KEY'; document.querySelector('#secret-value').value = 'for-all-tasks'; document.querySelector('#secret-shared').click()`);
  await click('#secret-save');
  await until('listed with the mark for every task', `document.querySelector('#grp-secrets .secret.shared .grow')?.textContent === 'SHARED_KEY' && document.querySelector('#grp-secrets .secret.shared .mark').dataset.kind === 'shared'`);
  // a row is its mark and name only (no date); its eye ends where the group's + ends
  const rows = await js(`return [...document.querySelectorAll('#grp-secrets .secret')].map((r) => [Math.round(r.querySelector('.icon-btn').getBoundingClientRect().right), r.querySelector('.right') === null, r.querySelectorAll('button').length])`);
  const [plus] = await boxes(['#secret-add']);
  assert.equal(rows.length, 2);
  for (const [eye, noDate, buttons] of rows) { near(eye, plus[2], 1, 'an eye and the + right edges'); assert.ok(noDate, 'no date on a row'); assert.equal(buttons, 1, 'the eye is the row\'s only button'); }
  assert.ok(fs.existsSync(path.join(fx.root, 'shared-secrets', 'SHARED_KEY.keyring')) && keyringHolds()['ai_sloth|shared/SHARED_KEY'] === 'for-all-tasks', 'kept for every task, not inside one');
  assert.equal(execFileSync('bash', ['-c', `source "${fx.g}/secrets.sh" && printf %s "$SHARED_KEY"`], { encoding: 'utf8' }), 'for-all-tasks');
  // the eye opens the secret's dialog at once (nothing is decrypted, so gpg cannot hold it up): whom it is for, when, and Delete
  await click('#grp-secrets [data-view="all:SHARED_KEY"]');
  assert.deepEqual(await js(`return [!document.querySelector('#secret-view').hidden, document.querySelector('#sv-name').textContent, document.querySelector('#sv-facts [data-peek]')?.textContent,
    document.querySelector('#sv-facts dd:nth-of-type(2)')?.textContent, document.querySelector('#sv-facts dd:nth-of-type(3)')?.textContent.length > 0, document.querySelector('#sv-buttons [data-sv="ask"]')?.textContent]`),
  [true, 'SHARED_KEY', 'for-••••', 'every task', true, 'Delete'], 'everything shows in the same tick as the click');
  assert.equal(await js(`return typeof window.sloth.peekSecret`), 'undefined', 'the window has no way to decrypt a value');
  assert.ok(!(await js(`return document.documentElement.innerHTML`)).includes('for-a'), 'no part of the value in the window');
  await shot('12b-secret-view');
  assert.deepEqual(await js(`return [[...document.querySelectorAll('#sv-buttons button')].map((b) => b.textContent), !!document.querySelector('#sv-close')]`), [['Delete'], true], 'one way to close: the × at the top; the footer holds only Delete');
  await steady('secret-confirm', ['#secret-view-box', '#sv-name', ['#sv-buttons button:last-child', [1, 2, 3, 4]]], () => click('#sv-buttons [data-sv="ask"]'));
  await until('asks, naming every task', `document.querySelector('#sv-buttons .ask')?.textContent === 'Delete SHARED_KEY for every task?'`);
  // the answers are words, Cancel first and the red Yes, delete on the right
  assert.deepEqual(await js(`return [...document.querySelectorAll('#sv-buttons button')].map((b) => [b.textContent, !!b.querySelector('svg')])`), [['Cancel', false], ['Yes, delete', false]]);
  await click('#sv-buttons [data-sv="remove"]');
  await statusIs('deleted for every task', '✓ Deleted the secret SHARED_KEY for every task.');
  await until('gone from the list, the dialog closed and its preview wiped', `document.querySelector('#secret-view').hidden && !document.querySelector('#sv-facts').childElementCount && [...document.querySelectorAll('#grp-secrets .secret')].every((r) => !r.textContent.includes('SHARED_KEY'))`);
  assert.deepEqual([fs.existsSync(path.join(fx.root, 'shared-secrets', 'SHARED_KEY.keyring')), Object.keys(keyringHolds()).filter((k) => k.includes('SHARED_KEY'))], [false, []], 'gone from the keyring too, preview and all');
  await shot('13-secrets-in-side-bar');
  await click('#grp-secrets [data-view="one:ACCESS_TOKEN"]');
  assert.deepEqual(await js(`return [document.querySelector('#sv-facts [data-peek]')?.textContent, document.querySelector('#sv-facts dd:nth-of-type(2)').textContent]`), ['tok-••••', 'this task'], 'this task\'s secret, shown at once');
  assert.ok(!(await js(`return document.documentElement.innerHTML`)).includes('tok-4'), 'no part of the value in the window');
  await click('#sv-buttons [data-sv="ask"]');
  await until('asks first', `document.querySelector('#sv-buttons .ask')?.textContent === 'Delete ACCESS_TOKEN?'`);
  assert.ok(fs.existsSync(file), 'nothing is deleted before the yes');
  await click('#sv-buttons [data-sv="remove"]');
  await until('deleted', () => !fs.existsSync(file));
  await until('the list is empty again', `document.querySelectorAll('#grp-secrets .secret').length === 0`);
  assert.deepEqual(Object.keys(keyringHolds()), [], 'nothing left in the keyring');
  // a secret saved before the keyring (a gpg file) moves into it the first time the list is read, and its gpg file goes
  // only once the keyring gives the value back; one gpg cannot unlock stays where it is and says so
  const creds = path.join(fx.g, 'credentials');
  // (shortcut, main.js secretsOf: the gpg file is kept after the copy while the installed app still reads gpg files)
  execFileSync('gpg', ['--batch', '--yes', '--trust-model', 'always', '-e', '-r', 'claude-vault', '-o', path.join(creds, 'OLD_TOKEN.gpg')], { input: 'old-token-value-123' });
  fs.writeFileSync(path.join(creds, 'BROKEN.gpg'), 'not gpg at all');
  await js(`paintSecrets()`);  // the list is read again, as when the window opens
  await until('both listed', `document.querySelectorAll('#grp-secrets .secret').length === 2`);
  assert.deepEqual([fs.existsSync(path.join(creds, 'OLD_TOKEN.gpg')), keyringHolds()[`ai_sloth|${task}/OLD_TOKEN`], keyringHolds()[`ai_sloth|${task}/OLD_TOKEN#hint`], fs.existsSync(path.join(creds, 'BROKEN.gpg'))],
    [true, 'old-token-value-123', 'old-', true], 'copied and read back, gpg file kept; the broken one is left alone');
  await click('#grp-secrets [data-view="one:BROKEN"]');
  assert.equal(await js(`return document.querySelector('#sv-facts [data-peek]').textContent`), 'could not be moved to the keyring (gpg could not unlock it)');
  assert.equal(execFileSync('bash', ['-c', `source "${fx.g}/secrets.sh" 2>/dev/null && printf %s "$OLD_TOKEN"`], { encoding: 'utf8' }), 'old-token-value-123', 'a moved secret still reaches a session');
  await click('#sv-buttons [data-sv="ask"]'); await click('#sv-buttons [data-sv="remove"]');
  await click('#grp-secrets [data-view="one:OLD_TOKEN"]'); await click('#sv-buttons [data-sv="ask"]'); await click('#sv-buttons [data-sv="remove"]');
  await until('the list is empty again', `document.querySelectorAll('#grp-secrets .secret').length === 0`);
  assert.deepEqual([Object.keys(keyringHolds()), fs.readdirSync(creds)], [[], []], 'deleting removes the keyring entry, its preview and every file');
  await openTab('work');
});

step('the app refuses what the user did not see, and what is not this group\'s', async () => {
  const n = fx.calls().length;
  // the plan changed to version 2 while the window still showed version 1: a yes must not agree text the user never saw
  fs.writeFileSync(path.join(fx.g, 'plan.md'), `version: 2\nwritten: ${fx.at(0)}\n---\n**What I understood:** something else entirely\n| What changes | Why |\n|---|---|\n| Reminder reads the current technician | The saved copy goes stale on reassignment |\n`);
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
  await until('the window shows the new plan, waiting', `document.querySelector('#plan .plan-head')?.textContent.includes('Plan v2⏳ waits for your yes')`);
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
  await until('the bell names the card', `document.querySelector('#bell').getAttribute('aria-label') === '1 waits for you: card c1. Click to go to it'`);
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
  await until('the plan row says agreed', `document.querySelector('#plan .plan-head').textContent.includes('Plan v2✓ agreed')`);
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
  await until('Plan and Build show a green check whose tooltip says when you approved them, and no "you · time" words', `(() => { const r = [...document.querySelectorAll('#grp-steps .step')];
    const m = r.map((x) => x.querySelector('.mark.approved')?.title || '');
    return /^You've approved at \\d\\d:\\d\\d$/.test(m[1]) && /^You've approved at \\d\\d:\\d\\d$/.test(m[2]) && m.filter(Boolean).length === 2 && !r.some((x) => x.querySelector('.step-tag'))
      && getComputedStyle(r[1].querySelector('.mark')).borderRadius === '50%' && getComputedStyle(r[1].querySelector('.mark')).backgroundColor !== 'rgba(0, 0, 0, 0)'; })()`);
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
  // a pull request, and a change to one, show their branches or number, and the title and description word for word, then ask once more
  const PR = { repo: '/w/api', base: 'main', head: 'fix-names', title: 'Name the booked technician', body: 'Line one\n\n- a case', draft: true };
  const shown = (kind, e) => `exactBlock({ kind: '${kind}', exact: ${JSON.stringify(e)} }).flat().filter(Boolean).map((x) => x.textContent)`;
  assert.deepEqual(await js(`return [${shown('pull-request', PR)}, CONFIRM['pull-request'](${JSON.stringify(PR)}), ${shown('pull-request-edit', { repo: PR.repo, number: 188, title: 'T', body: 'B' })}, CONFIRM['pull-request-edit']({ number: 188 })]`), [
    ['Repository/w/api', 'From the branchfix-names', 'Into the branchmain', 'Opened asa draft', 'The title, exactly', PR.title, 'The description, exactly', PR.body],
    'Open this pull request on GitHub, from fix-names into main, as a draft, from your own account?',
    ['Repository/w/api', 'Pull request#188', 'The new title, exactly', 'T', 'The new description, exactly', 'B'],
    'Replace the title and description of pull request #188 on GitHub with these, from your own account?']);
  await until('the second look', `document.querySelector('#card .ap-confirm')?.textContent === 'Send this message to the channel with the id C123 (the session names it #releases) from your own Slack account?'`);
  assert.equal(fx.rows('card-answers.jsonl').length, before, 'nothing is approved by the first click');
  await shot('15-confirm-step');
  assert.deepEqual(await js(`return [...document.querySelectorAll('#card .ap-buttons button')].map((b) => [b.textContent, !!b.querySelector('svg')])`), [['Confirm', false], ['Back', false]], 'two word buttons: no icon beside a word');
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
  assert.match(await text('.group[data-group="pad"]'), /Notepad\s*$/);
  assert.equal(await js(`return document.querySelector('.group[data-group="pad"] button.add').getAttribute('aria-label')`), 'Write on the notepad');
  await click('#pad-add');
  await until('the notepad\'s own page, with a place to write', `!document.querySelector('#view-pad').hidden && !document.querySelector('#pad-box').hidden && document.activeElement.id === 'pad-new-text'`);
  // T035 item 8: writing is the Files editor's look: the page filled, the list hidden, the text on the darker fill with no
  // border or resize grip, and a footer with what happened at its left and Cancel then Save at its right
  assert.deepEqual(await js(`const t = document.querySelector('#pad-new-text'), c = getComputedStyle(t), f = getComputedStyle(t.parentElement), b = document.querySelector('#pad-box').getBoundingClientRect(), v = document.querySelector('#view-pad').getBoundingClientRect();
    return [document.querySelector('#pad-body').hidden, t.matches('.fv-edit'), f.backgroundColor, c.borderTopWidth, c.resize, Math.abs(b.bottom - v.bottom) <= 1,
      [...document.querySelectorAll('#pad-box .fv-foot > *')].map((x) => x.id)]`),
    [true, true, 'rgb(20, 21, 23)', '0px', 'none', true, ['pad-error', 'pad-cancel', 'pad-save']]);
  // T037: ONE header: the title is typed in the page header itself, in the title's place, empty with its placeholder for a
  // new note, "editing" beside it on its baseline; no second title row in the writing box
  assert.deepEqual(await js(`const i = document.querySelector('#view-pad > .view-head #pad-new-title'), t = document.querySelector('#pad-title');
    return [!!i && !!i.offsetParent, i.value, i.placeholder, t.hidden, document.querySelector('#pad-sub').textContent, document.querySelectorAll('#pad-box input').length, getComputedStyle(i).fontWeight]`),
    [true, '', 'Title (optional)', true, 'editing', 0, '600']);
  await shot('t035-pad-writing');
  // a picture pasted there is kept with the note; the title is left empty: the first line becomes it
  await js(`const c = document.createElement('canvas'); c.width = 60; c.height = 30; c.getContext('2d').fillRect(0, 0, 60, 30);
    const dt = new DataTransfer(); dt.items.add(new File([await new Promise((r) => c.toBlob(r, 'image/png'))], 'sketch.png', { type: 'image/png' }));
    document.querySelector('#pad-new-text').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))`);
  await until('the pasted picture is listed', `document.querySelector('#pad-files .chip-name')?.textContent === 'sketch.png'`);
  await js(`document.querySelector('#pad-new-text').value = '## Why crews list every name\\nDecided on 18 Nov: a job can have a crew.\\n- first name first'`);
  await click('#pad-save');
  await until('the page shows the note, opened, with its picture', `document.querySelector('#pad-box').hidden && document.querySelector('.pad-entry.open .pad-text img') !== null`);
  await until('listed in the side bar', `document.querySelector('#grp-pad .pad-row')?.textContent === 'Why crews list every name'`);
  await js(`document.querySelector('#items .head .pin').click()`);
  await statusIs('pinned', '✓ Saved on the notepad: I understood the problem, no plan yet.');
  await until('the note says pinned', `document.querySelector('#items .head .pin').getAttribute('aria-label') === 'Pinned on the notepad' && document.querySelector('#items .head .pin').classList.contains('on')`);
  const kept = fx.rows('notepad.jsonl');
  assert.deepEqual(kept.map((r) => [r.id, r.by, r.title, !!r.source, (r.files || []).length]), [['n1', 'you', 'Why crews list every name', false, 1], ['n2', 'you', 'I understood the problem, no plan yet', true, 0]]);
  assert.ok(!kept[1].text.includes('term:'), 'the pinned text is the note\'s own words, without the window\'s markup');
  fs.appendFileSync(path.join(fx.g, 'notepad.jsonl'), `${JSON.stringify({ id: 'n3', at: fx.at(0), by: 'builder', title: 'Test command', text: 'pnpm test reminders runs the six cases' })}\n`);
  await until('the session\'s entry shows', `document.querySelector('#grp-pad .pad-row')?.textContent === 'Test command'`, 4000);
  await click('#grp-pad .pad-row[data-pad="n3"]');
  await until('the notepad opens on it', `!document.querySelector('#view-pad').hidden && document.querySelector('.pad-entry.open .pad-text')?.textContent.startsWith('pnpm test reminders runs the six cases')`);
  assert.deepEqual(await js(`return [document.querySelectorAll('#pad-body .pad-entry').length, document.querySelector('#pad-title').textContent, document.querySelector('#grp-pad .pad-row.current')?.dataset.pad]`), [1, 'Test command', 'n3'], 'one entry on the page, its heading on top, lit in the side bar');
  await backInTopBar('#view-pad');
  await shot('16-notepad');
  await pageDown('#pad-body');
  // the notepad page has the same find box: Ctrl+F, a count, marks on the matches
  key('f', ['control']);
  await until('Ctrl+F on the notepad page', `document.activeElement.closest('#view-pad .view-head .fv-find') !== null`);
  await js(`const i = document.querySelector('#view-pad .fv-find-text'); i.value = 'cases'; i.dispatchEvent(new Event('input'))`);
  assert.deepEqual(await js(`return [document.querySelector('#view-pad .fv-find-count').textContent, CSS.highlights.get('fv-hit').size]`), ['1 of 1', 1]);
  await js(`const i = document.querySelector('#view-pad .fv-find-text'); i.value = ''; i.dispatchEvent(new Event('input')); document.querySelector('#msg').focus()`);
  // an entry can be changed in place: the box opens with its text, and the page shows the new text after saving
  // T035 (3): Edit is the pencil and the word at the right end of the header, as on a file's page (checked there too)
  assert.deepEqual(await js(`const b = document.querySelector('#view-pad .head-tools #pad-actions').lastElementChild; return [b.matches('.fv-act.fv-edit-btn'), b.textContent, !!b.querySelector('svg'), b === [...document.querySelectorAll('#view-pad .head-tools button')].filter((x) => x.offsetParent).at(-1)]`),
    [true, 'Edit', true, true], 'the note\'s Edit: pencil and word, last in the header');
  editPlaces.pad = (await boxes(['#pad-actions .fv-edit-btn']))[0];
  await click('#pad-actions [data-edit="n3"]');
  await until('the box holds the entry', `!document.querySelector('#pad-box').hidden && document.querySelector('#pad-new-text').value === 'pnpm test reminders runs the six cases' && document.querySelector('#pad-save').textContent === 'Save' && document.querySelector('#pad-sub').textContent === 'editing'`);
  assert.deepEqual(await js(`return [document.querySelector('#view-pad > .view-head #pad-new-title').value, document.querySelector('#pad-title').hidden, [...document.querySelectorAll('#view-pad *')].filter((x) => x.offsetParent && x.childElementCount === 0 && (x.value || x.textContent) === 'Test command').length]`),
    ['Test command', true, 1], 'editing a note: its title once, in the header\'s input');
  editPlaces.padFoot = await js(`return [[...document.querySelectorAll('#pad-box .fv-foot button')].filter((b) => !b.hidden).map((b) => [b.textContent, b.className]), (() => { const r = document.querySelector('#pad-save').getBoundingClientRect(); return [Math.round(innerWidth - r.right), Math.round(innerHeight - r.bottom)]; })()]`);
  // Esc is Cancel, as in a file's editor
  key('Escape');
  await until('Esc closed the box, nothing changed', `document.querySelector('#pad-box').hidden && document.querySelector('.pad-entry.open .pad-text')?.textContent.startsWith('pnpm test reminders runs the six cases')`);
  await click('#pad-actions [data-edit="n3"]');
  await until('the box again', `!document.querySelector('#pad-box').hidden && document.querySelector('#pad-new-text').value === 'pnpm test reminders runs the six cases'`);
  await js(`document.querySelector('#pad-new-text').value = 'pnpm test reminders runs the seven cases'`);
  await click('#pad-save');
  await until('the entry shows the change', `document.querySelector('#pad-box').hidden && document.querySelector('.pad-entry.open .pad-text')?.textContent.startsWith('pnpm test reminders runs the seven cases') && document.querySelector('#pad-title').textContent === 'Test command'`);
  assert.equal(fx.rows('notepad.jsonl').at(-1).edited_by, 'you');
  // the delete question: nothing in the header moves, the find box included (the question takes the details' place)
  await steady('pad-confirm', [['#view-pad .view-head', [1, 4]], ['#view-pad .head-tools', [0, 2, 5, 6]], ['#view-pad .fv-find', [0, 2, 6]], ['#pad-title', [0, 5]]], () => click('#pad-actions [data-ask="n3"]'));
  await until('asks first', `document.querySelector('#pad-sub').textContent === 'Delete this note?' && !!document.querySelector('#pad-actions [data-remove="n3"]')`);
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
  // while the coordinator works, what it works on carries the word's meaning too, in the plan bar's "now"
  fs.appendFileSync(path.join(fx.projects, fx.repo.replace(/[^A-Za-z0-9]/g, '-'), 'c0ffee00-0000-4000-8000-000000000001.jsonl'),
    `${JSON.stringify({ type: 'user', message: { role: 'user', content: '[from the user, message 9] does the scanner login still work?' } })}\n`);
  await until('the word is underlined in what the coordinator works on', `document.querySelector('#plan .plan-now .term')?.dataset.meaning === ${JSON.stringify(meaning)}`);
  assert.equal(await text('#plan .plan-now'), '●now: Answering: does the scanner login still work?');
  await js(`document.querySelector('#plan .plan-now .term').dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))`);
  assert.deepEqual(await js(`const t = document.querySelector('#term-tip'); return [t?.hidden, t?.textContent]`), [false, meaning], 'its card shows on hover');
  const opened = await js(`return document.querySelector('#plan .plan-head').getAttribute('aria-expanded')`);
  await js(`document.querySelector('#status').textContent = ''; document.querySelector('#plan .plan-now .term').click()`);
  await statusIs('the meaning on a click in the plan bar', `scanner login: ${meaning}`);
  assert.equal(await js(`return document.querySelector('#plan .plan-head').getAttribute('aria-expanded')`), opened, 'the click on the word did not also fold or open the plan');
  await until('the notepad\'s list in the side bar names the words', `document.querySelector('#grp-pad [data-pad="words"]')?.textContent === 'Words used in this task' && document.querySelector('#grp-pad [data-pad="words"]').title.endsWith('· 1 word')`);
  await click('#grp-pad [data-pad="words"]');
  await until('the notepad page lists the word with its meaning', `!document.querySelector('#view-pad').hidden && [...document.querySelectorAll('[data-entry="words"].open td')].map((c) => c.textContent).join('|') === ${JSON.stringify(`scanner login|${meaning}`)}`);
  await shot('words-on-the-notepad');
  key('Escape');
  await until('back in the chat', `!document.querySelector('#view-chat').hidden`);
  assert.deepEqual(fx.rows('terms.jsonl').map((r) => [r.status, r.source]), [['new', 'writer']]);
});

step('the side bar scrolls under Tasks and Settings, which stay put at its bottom with no gap between them', async () => {
  if (await js(`return document.querySelector('#app').classList.contains('side-hidden')`)) {
    key('b', ['control']);
    await until('side bar shown', `!document.querySelector('#app').classList.contains('side-hidden')`);
  }
  const bw = require('electron').BrowserWindow.fromWebContents(wc), size = bw.getContentSize();
  bw.setContentSize(900, 420);
  await until('a short window whose side bar scrolls', `innerHeight === 420 && document.querySelector('#side-scroll').scrollHeight > document.querySelector('#side-scroll').clientHeight + 40`);
  const where = `const t = document.querySelector('#side .group[data-group="tasks"]').getBoundingClientRect(), s = document.querySelector('#settings-open').getBoundingClientRect();
    return [t.top, s.top, t.height > 0 && s.height > 0, Math.round(s.top - t.bottom), s.bottom <= innerHeight]`;
  const before = await js(where);
  await until('more below: the side bar fades at its bottom', `document.querySelector('#side-scroll').classList.contains('more')`);
  await js(`const b = document.querySelector('#side-scroll'); b.scrollTop = b.scrollHeight`);
  await until('the side bar scrolled to its end: no fade', `document.querySelector('#side-scroll').scrollTop > 0 && !document.querySelector('#side-scroll').classList.contains('more')`);
  await shot('side-bar-scrolled');
  const after = await js(where);
  assert.deepEqual(after.slice(0, 2), before.slice(0, 2), 'Tasks and Settings did not move with the scroll');
  assert.deepEqual([after[2], after[3] >= 0 && after[3] < 12, after[4]], [true, true, true], 'both shown, Settings right under Tasks, inside the window');
  await js(`document.querySelector('#side-scroll').scrollTop = 0`);
  bw.setContentSize(size[0], size[1]);
  await until('the window is back to its size', `innerWidth === ${size[0]} && innerHeight === ${size[1]}`);
});

step('nothing moves unless the user acts: no scroll bar but in the chat and a file, folding keeps the side bar\'s width, a wide table and the side bar still scroll, an alert floats over the chat', async () => {
  if (await js(`return document.querySelector('#app').classList.contains('side-hidden')`)) {
    key('b', ['control']);
    await until('side bar shown', `!document.querySelector('#app').classList.contains('side-hidden')`);
  }
  assert.deepEqual(await js(`return ['#side-scroll', '#grp-team', '#chat', '#diff-body', '#pad-body'].map((s) => [getComputedStyle(document.querySelector(s)).scrollbarWidth, getComputedStyle(document.querySelector(s)).scrollbarGutter])`),
    [['none', 'auto'], ['none', 'auto'], ['auto', 'stable'], ['auto', 'stable'], ['auto', 'stable']], 'only the long pages (chat, files, diff, notepad) have a bar, its room always kept');
  assert.equal(await js(`const c = document.querySelector('#chat'); return c.offsetWidth - c.clientWidth`), 8, 'the chat\'s bar: thin, drawn by the page (no arrow buttons)');
  const bw = require('electron').BrowserWindow.fromWebContents(wc), size = bw.getContentSize();
  bw.setContentSize(900, 420);
  await until('a short window whose side bar overflows', `innerHeight === 420 && document.querySelector('#side-scroll').scrollHeight > document.querySelector('#side-scroll').clientHeight`);
  try {
    // the side bar still scrolls with no bar to drag (a hidden test window takes no vertical wheel, so the scroll is set)
    assert.deepEqual(await js(`const b = document.querySelector('#side-scroll'); b.scrollTop = 0; b.scrollTop = 80; return [getComputedStyle(b).overflowY, b.scrollTop > 0]`), ['auto', true]);
    await js(`document.querySelector('#side-scroll').scrollTop = 0`);
    // folding every group, one by one: the content's width never changes, overflowing or not
    const width = `document.querySelector('#side-scroll').clientWidth + '/' + document.querySelector('#grp-team').getBoundingClientRect().width`;
    const groups = await js(`return [...document.querySelectorAll('#side-scroll .group:not([hidden]):not(.off)')].map((g) => g.dataset.group)`);
    const widths = [await js(`return ${width}`)], tall = await js(`return document.querySelector('#side-scroll').scrollHeight`);
    for (const g of groups) {
      await click(`#side-scroll .group[data-group="${g}"] .fold`);
      await sleep(300);  // the fold's own slide
      widths.push(await js(`return ${width}`));
    }
    assert.ok(await js(`return document.querySelector('#side-scroll').scrollHeight`) < tall - 100, 'all folded, the side bar holds much less');
    for (const g of groups) await click(`#side-scroll .group[data-group="${g}"] .fold`);
    await sleep(300);
    widths.push(await js(`return ${width}`));
    assert.deepEqual([...new Set(widths)], [widths[0]], 'folding and unfolding never changes the side bar content\'s width');
  } finally {
    bw.setContentSize(size[0], size[1]);
    await until('the window is back to its size', `innerWidth === ${size[0]} && innerHeight === ${size[1]}`);
  }
  // a wide table scrolls sideways with the wheel, with no bar
  fs.appendFileSync(path.join(fx.g, 'inbox.jsonl'), `${JSON.stringify({ at: fx.at(0), from: 'coordinator', kind: 'info', report: null,
    text: `**A wide table**\n| ${Array.from({ length: 14 }, (_, i) => `Column ${i + 1} with a long name`).join(' | ')} |\n|${'---|'.repeat(14)}\n| ${Array.from({ length: 14 }, (_, i) => `value ${i + 1}`).join(' | ')} |` })}\n`);
  const wide = `[...document.querySelectorAll('#items .table-scroll')].at(-1)`;
  await until('the wide table', `${wide}?.textContent.includes('Column 14') && ${wide}.scrollWidth > ${wide}.clientWidth`);
  await js(`document.querySelector('#chat').scrollTop = document.querySelector('#chat').scrollHeight`);
  await sleep(200);
  const t = await js(`const r = ${wide}.getBoundingClientRect(); return [Math.round(r.left + 40), Math.round(r.top + r.height / 2), getComputedStyle(${wide}).scrollbarWidth]`);
  assert.equal(t[2], 'none');
  await until('the table scrolled sideways', () => {
    wc.sendInputEvent({ type: 'mouseWheel', x: t[0], y: t[1], deltaX: -120, deltaY: 0, canScroll: true });
    return js(`return ${wide}.scrollLeft > 0`);
  });
  // an alert that arrives floats over the top of the chat: the chat, the header and the message box stay where they are
  const where = `[document.querySelector('#chat').getBoundingClientRect().top, document.querySelector('#top').getBoundingClientRect().height, document.querySelector('#composer').getBoundingClientRect().top]`;
  const before = await js(`return ${where}`);
  await js(`S.team.team.coordinator.state = 'stopped'; paintTop()`);
  await until('the alert', `!!document.querySelector('#alerts .alert-red')`);
  assert.deepEqual(await js(`return ${where}`), before, 'an alert moves nothing');
  assert.equal(await js(`const f = document.querySelector('#top-float').getBoundingClientRect(); return f.height > 0 && Math.abs(f.top - document.querySelector('#chat-box').getBoundingClientRect().top) <= 1 && f.top >= document.querySelector('#plan').getBoundingClientRect().bottom - 1`), true, 'it sits over the top of the chat, under the pinned plan, never over it');
  await shot('alert-floats');
  await js(`S.team.team.coordinator.state = 'running'; paintTop()`);
  // the line under the message box keeps its room, said or not; so does the "is working" row in the chat
  await js(`document.querySelector('#status').textContent = ''`);
  const box = await js(`return [document.querySelector('#composer').getBoundingClientRect().height, document.querySelector('#working').getBoundingClientRect().height]`);
  await js(`document.querySelector('#status').textContent = 'a word'; document.querySelector('#working-text').textContent = ''`);
  assert.deepEqual(await js(`return [document.querySelector('#composer').getBoundingClientRect().height, document.querySelector('#working').getBoundingClientRect().height]`), box, 'a status line or nobody working moves nothing');
  await js(`document.querySelector('#status').textContent = ''`);
});

step('a word\'s meaning card on the last row of a table stays whole inside the window', async () => {
  const meaning = 'the screen a technician signs in on, before the job list opens';
  fs.appendFileSync(path.join(fx.g, 'terms.jsonl'), `${JSON.stringify({ term: 'badge screen', at: fx.at(0), meaning, source: 'writer', status: 'new' })}\n`);
  fs.appendFileSync(path.join(fx.g, 'inbox.jsonl'), `${JSON.stringify({ at: fx.at(0), from: 'coordinator', kind: 'info', report: null,
    text: '**Sign-in screens checked**\n**What happened:**\n| Screen | Result |\n|---|---|\n| Job list | opens |\n| Sign-in | opens after the badge screen |\n**Nothing needed**', terms: { 'badge screen': meaning } })}\n`);
  const word = `[...document.querySelectorAll('#items .note')].at(-1)?.querySelector('tr:last-child .term')`;
  await until('the word in the table\'s last row', `${word}?.dataset.meaning === ${JSON.stringify(meaning)}`);
  await js(`document.querySelector('#chat').scrollTop = document.querySelector('#chat').scrollHeight`);
  await sleep(300);  // a scroll hides the card: point at the word once the chat stands still
  await js(`${word}.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))`);
  const [low, shown, inside] = await js(`const w = ${word}.getBoundingClientRect(), t = document.querySelector('#term-tip'), r = t.getBoundingClientRect();
    const floor = Math.min(...['#working', '#composer'].map((s) => document.querySelector(s)).filter((x) => x?.offsetParent).map((x) => x.getBoundingClientRect().top));
    return [w.bottom > innerHeight / 2, !t.hidden && r.height > 0 && t.textContent === ${JSON.stringify(meaning)}, r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= floor]`);
  assert.deepEqual([low, shown, inside], [true, true, true], 'the word sits low in the window, and its card shows whole inside it, above the working line and the message box');
  await shot('meaning-card-last-row');
});

step('the coordinator answered in its own terminal and wrote no note: its words show in the chat, quietly, after your line', async () => {
  const log = path.join(fx.projects, fx.repo.replace(/[^A-Za-z0-9]/g, '-'), 'c0ffee00-0000-4000-8000-000000000001.jsonl');
  const sentFile = path.join(fx.g, 'talk-sent.jsonl'), [logWas, sentWas] = [fs.readFileSync(log, 'utf8'), fs.readFileSync(sentFile, 'utf8')];
  fs.appendFileSync(sentFile, `${JSON.stringify({ at: fx.at(1), text: 'is the build done?' })}\n`);
  fs.appendFileSync(log, `${JSON.stringify({ type: 'assistant', timestamp: fx.at(2), message: { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Yes, **all three** changes are built.' }] } })}\n`);
  await until('the said line after the user\'s line', `document.querySelector('#items > :last-child')?.classList.contains('said') && document.querySelector('#items > :last-child').previousElementSibling?.classList.contains('you')`, 30000);
  assert.deepEqual(await js(`const s = document.querySelector('#items .said'); return [s.querySelector('.said-label').textContent.startsWith('The coordinator said in its terminal'), s.querySelector('.md strong')?.textContent, parseFloat(getComputedStyle(s.querySelector('.note-body')).fontSize) < 14]`),
    [true, 'all three', true], 'a small label, the words in the notes\' markdown, smaller than a note');
  fs.writeFileSync(log, logWas);
  fs.writeFileSync(sentFile, sentWas);
  await until('gone with the line', `!document.querySelector('#items .said')`, 30000);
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
  assert.equal(await js(`const k = document.querySelector('#grp-files [data-path="deploy.pem"]'); return k.classList.contains('ft-locked') && k.querySelector('.ft-lock').getAttribute('aria-label') === 'Locked' && !!k.querySelector('.ft-lock svg') && !k.querySelector('.ft-size').textContent.trim() && document.querySelector('#grp-files [data-path=".git"]') === null`), true);
  await click('#grp-files [data-path="deploy.pem"]');
  await new Promise((r) => setTimeout(r, 300));
  assert.ok(await js(`return document.querySelector('#view-file').hidden && !document.querySelector('#status').textContent.includes('is locked')`), 'a click opens nothing and adds no line under the box; the lock says why on hover');
  assert.equal(await js(`return document.querySelector('#grp-files .ft-file[data-path="README.md"] .ft-size').textContent`), `${Buffer.byteLength(readme)} B`);
  await click('#grp-files .ft-dir[data-path="app"]');
  await until('the folder opens to its files', `[...document.querySelectorAll('#grp-files .ft-dir[data-path="app"] + .ft-kids .ft-name')].map((r) => r.textContent).join('|') === 'names.js|reminders.js'`);
  await click('#grp-files .ft-file[data-path="app/names.js"]');
  await until('the file on its own page', `!document.querySelector('#view-file').hidden && document.querySelector('.fv-path')?.textContent === 'app/names.js'`);
  await backInTopBar('#view-file');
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
  assert.deepEqual(await call('files_read', { path: 'deploy.pem' }), { error: 'deploy.pem is not shown: it looks like a key (a key file, or something in .ssh, .aws or .gnupg).' });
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
  // the tester's point report shows in the chat at once, before the coordinator writes about it
  fs.writeFileSync(path.join(fx.g, 'reports/point-3-check.md'), '## For the human\n\n- **Point 3:** 11 of 11 pass.\n');
  await until('a line says the tester finished checking, with its summary and a link to the report', `[...document.querySelectorAll('#items .report-line')].some((l) => l.textContent.includes('The tester finished checking piece of work 3: Point 3: 11 of 11 pass.') && l.querySelector('[data-href="reports/point-3-check.md"]'))`, 6000);
  // a build that differs from the plan is pinned under the plan until unpinned; a build as planned is not pinned
  const buildNote = (secondsAgo, title) => JSON.stringify({ at: stamp(secondsAgo), from: 'coordinator', kind: 'info', by: 'test', text: `**${title}**\n**What happened:**\n| What the plan said | What was built | Why |\n|---|---|---|\n| one script | two scripts | safer |\n**Nothing needed**` });
  fs.appendFileSync(path.join(fx.g, 'inbox.jsonl'), `${buildNote(3, 'Build: changed from the plan — reminders (1)')}\n`);
  await until('the changed build is pinned under the plan', `document.querySelector('#build-pin .build-title')?.textContent === 'changed from the plan — reminders (1)' && !!document.querySelector('#build-pin table')`, 6000);
  await js(`document.querySelector('#build-pin .pin').click()`);
  await until('unpinned, it leaves the top and stays in the chat', `!document.querySelector('#build-pin').children.length && [...document.querySelectorAll('#items .note .title')].some((t) => t.textContent.includes('Build: changed from the plan'))`);
  fs.appendFileSync(path.join(fx.g, 'inbox.jsonl'), `${buildNote(2, 'Build: as planned — reminders (2)')}\n`);
  await until('a build as planned shows in the chat only', `[...document.querySelectorAll('#items .note .title')].some((t) => t.textContent.includes('Build: as planned')) && !document.querySelector('#build-pin').children.length`, 6000);
  // rewritten later (written aside, then moved in, as an editor saves): the line keeps its place, its summary changes
  await js(`window.reportLine = [...document.querySelectorAll('#items .report-line')].find((l) => l.textContent.includes('piece of work 3'))`);
  const aside = path.join(fx.g, 'reports/.point-3-check.md');
  fs.writeFileSync(aside, '## For the human\n\n- **Point 3:** 12 of 12 pass.\n');
  fs.utimesSync(aside, new Date(Date.now() + 3600e3), new Date(Date.now() + 3600e3));
  fs.renameSync(aside, path.join(fx.g, 'reports/point-3-check.md'));
  await until('the same line, updated where it stands', `window.reportLine.isConnected && window.reportLine.textContent.includes('Point 3: 12 of 12 pass.')`, 6000);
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

step('file editing: a made-up environment file opens for the user, is edited and saved with a backup; a change on disk meanwhile offers Reload or Keep mine; New file; a key file stays locked', async () => {
  const name = 'made-up.env', file = path.join(fx.repo, name), first = 'NAME=made-up\nAPI_TOKEN=not-a-real-token-123\n';
  const backup = path.join(app.getPath('userData'), 'backups', fx.issue, name);
  fs.writeFileSync(file, first);
  fs.writeFileSync(path.join(fx.repo, 'deploy.pem'), 'not a real key\n');
  const press = (word) => js(`[...document.querySelectorAll('#file-body .fv-foot button')].find((b) => b.textContent === ${JSON.stringify(word)} && !b.hidden).click()`);
  const typeIn = (value) => js(`const a = document.querySelector('#file-body .fv-edit'); a.value = ${JSON.stringify(value)}; a.dispatchEvent(new Event('input'))`);
  const foot = `[...document.querySelectorAll('#file-body .fv-foot button')].filter((b) => !b.hidden).map((b) => b.textContent).join('|')`;
  await js(`dispatchEvent(new Event('focus'))`);
  await until('the file is listed', `document.querySelector('#grp-files .ft-file[data-path="${name}"]') !== null`);
  await click(`#grp-files .ft-file[data-path="${name}"]`);
  await until('it opens for the user, with Edit', `document.querySelector('.fv-path')?.textContent === '${name}' && !!document.querySelector('#view-file .fv-edit-btn')`);
  assert.deepEqual(await js(`return [document.querySelector('#file-body').textContent.includes('not-a-real-token-123'), document.querySelector('#file-body .fv-hidden')]`), [true, null], 'it shows as it is: no dots (only the user sees this page)');
  // T035 (3): Edit at the very place of the note's Edit; Cancel then Save in the same footer at the same spot
  assert.deepEqual(await js(`const b = document.querySelector('#view-file .fv-edit-btn'); return [b.textContent, !!b.querySelector('svg'), b === [...document.querySelectorAll('#view-file .head-tools button')].filter((x) => x.offsetParent).at(-1)]`), ['Edit', true, true]);
  const fileEdit = (await boxes(['#view-file .fv-edit-btn']))[0];
  for (const k of [2, 5]) near(fileEdit[k], editPlaces.pad[k], 1, `Edit on a file and on a note: its ${FIELDS[k]}`);
  await click('#view-file .fv-edit-btn');
  await until('the editor holds the file as it is', `document.querySelector('#file-body .fv-edit')?.value === ${JSON.stringify(first)}`);
  assert.equal(await text('#file-body .fv-meta'), 'editing · environment file, never shown to a session');
  assert.deepEqual(await js(`return [[...document.querySelectorAll('#file-body .fv-foot button')].filter((b) => !b.hidden).map((b) => [b.textContent, b.className]), (() => { const r = [...document.querySelectorAll('#file-body .fv-foot button')].find((b) => b.textContent === 'Save').getBoundingClientRect(); return [Math.round(innerWidth - r.right), Math.round(innerHeight - r.bottom)]; })()]`),
    editPlaces.padFoot, 'the same footer as the notepad\'s: Cancel then Save, same look, same spot');
  // T035 item 2: the grey label stands on the file name's own baseline (same letters' bottom line), not a little higher
  // measured by the line itself: an empty inline box sits with its bottom on the baseline (no font metrics assumed;
  // a text range's box is rounded to whole pixels, so its height cannot give the baseline)
  const [pb, mb] = await js(`return ['.fv-head .fv-path', '.fv-head .fv-meta'].map((s) => { const e = document.querySelector('#file-body ' + s), m = document.createElement('span'); m.style.cssText = 'display:inline-block;width:0;height:0'; e.append(m); const b = m.getBoundingClientRect().bottom; m.remove(); return b; })`);
  near(pb, mb, 0.4, '"editing" and the file name: one baseline');
  await shot('t035-editing');
  await typeIn('NAME=changed\n');
  await press('Save');
  await until('saved: the file page again', `!document.querySelector('#file-body .fv-edit') && document.querySelector('.fv-path')?.textContent === '${name}'`);
  assert.equal(fs.readFileSync(file, 'utf8'), 'NAME=changed\n');
  assert.deepEqual([fs.readFileSync(backup, 'utf8'), fs.statSync(backup).mode & 0o777], [first, 0o600], 'the old file is kept as one backup, for its owner only');
  // Esc is Cancel, as on the notepad
  await click('#view-file .fv-edit-btn');
  await until('the editor', `!!document.querySelector('#file-body .fv-edit')`);
  await js(`document.querySelector('#file-body .fv-edit').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  await until('Esc left the editor', `!document.querySelector('#file-body .fv-edit') && document.querySelector('.fv-path')?.textContent === '${name}'`);
  // changed on disk while the editor is open: not saved over; Reload shows the file as it is now
  await click('#view-file .fv-edit-btn');
  await until('the editor again', `document.querySelector('#file-body .fv-edit')?.value === 'NAME=changed\\n'`);
  await typeIn('NAME=mine\n');
  fs.writeFileSync(file, 'NAME=theirs\n');
  await press('Save');
  await until('it says the file changed, and offers Reload or Keep mine', `${foot} === 'Reload|Cancel|Keep mine' && document.querySelector('#file-body .fv-said-line.bad')?.textContent.includes('changed on disk')`);
  assert.equal(fs.readFileSync(file, 'utf8'), 'NAME=theirs\n', 'nothing was saved over it');
  await press('Reload');
  await until('reloaded: the file as it is now', `document.querySelector('#file-body .fv-edit')?.value === 'NAME=theirs\\n' && ${foot} === 'Cancel|Save'`);
  await typeIn('NAME=mine\n');
  fs.writeFileSync(file, 'NAME=theirs again\n');
  await press('Save');
  await until('changed again', `${foot} === 'Reload|Cancel|Keep mine'`);
  await press('Keep mine');
  await until('kept mine', `!document.querySelector('#file-body .fv-edit') && document.querySelector('.fv-path')?.textContent === '${name}'`);
  assert.equal(fs.readFileSync(file, 'utf8'), 'NAME=mine\n');
  // New file: a key's name is refused; a plain one is made empty and opens in the editor
  await click('#view-file .fv-new-btn');
  await until('the New file form', `!!document.querySelector('#file-body .fv-name')`);
  await js(`document.querySelector('.fv-name').value = 'deploy2.pem'`);
  await press('Create');
  await until('a key\'s name is refused', `document.querySelector('#file-body .fv-said-line.bad')?.textContent.includes('cannot be made here')`);
  assert.equal(fs.existsSync(path.join(fx.repo, 'deploy2.pem')), false);
  await js(`document.querySelector('.fv-name').value = 'notes-new.txt'`);
  await press('Create');
  await until('made, and open in the editor', `document.querySelector('#file-body .fv-edit')?.value === '' && document.querySelector('.fv-path')?.textContent === 'notes-new.txt'`);
  assert.equal(fs.readFileSync(path.join(fx.repo, 'notes-new.txt'), 'utf8'), '');
  await press('Cancel');
  await until('the new file\'s page', `!document.querySelector('#file-body .fv-edit') && document.querySelector('.fv-path')?.textContent === 'notes-new.txt'`);
  // a key file stays locked: not opened, not written
  assert.match((await call('files_write', { path: 'deploy.pem', text: 'x', hash: null, force: true })).error, /deploy\.pem is not shown/);
  assert.equal(fs.readFileSync(path.join(fx.repo, 'deploy.pem'), 'utf8'), 'not a real key\n');
  await click('#back-chat');
  await until('back in the chat', `!document.querySelector('#view-chat').hidden`);
  for (const f of [name, 'deploy.pem', 'notes-new.txt']) fs.rmSync(path.join(fx.repo, f));
});

step('suggestions on a report: selected words open a box, each suggestion is marked in place and can be removed, and Share with team sends the rest as one message', async () => {
  fs.writeFileSync(path.join(fx.g, 'reports/summary.md'), '# Summary\n\nAll six cases pass.\n\nShould reminders also go to the crew lead?\n');
  await js(`[...document.querySelectorAll('#items [data-href]')].find((l) => l.dataset.href === 'reports/summary.md').click()`);
  await until('the report, rendered', `!document.querySelector('#view-file').hidden && document.querySelectorAll('#file-body .fv-md p').length === 2`);
  const words = `[...document.querySelectorAll('#file-body .fv-md p')].map((p) => p.textContent).join('|')`, report = await js(`return ${words}`);
  const share = `[document.querySelector('#suggest-share').disabled, document.querySelector('#suggest-share').getAttribute('aria-label')]`;
  const head = ['#suggest-share', '#view-file .fv-find-open', '#view-file .fv-switch', '#view-file .fv-copy'];
  assert.deepEqual(await js(`return [...${share}, !!document.querySelector('#view-file .fv-head .head-tools #suggest-share')]`), [true, 'Share with team', true], 'Share with team is in the report\'s header, off with no suggestion');
  await backInTopBar('#view-file');
  const headBefore = await boxes(head);
  // selected words (as a drag leaves them) get only a + beside them; the + opens a box with the quote, then Cancel and Add
  const select = (i, word) => js(`const p = document.querySelectorAll('#file-body .fv-md p')[${i}], n = [...p.childNodes].find((x) => x.nodeType === 3 && x.data.includes(${JSON.stringify(word)})), at = n.data.indexOf(${JSON.stringify(word)}), r = document.createRange();
    r.setStart(n, at); r.setEnd(n, at + ${word.length}); getSelection().removeAllRanges(); getSelection().addRange(r); p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))`);
  const pick = async (i, word) => {
    await select(i, word);
    await until('a + beside the selection, and no box until it is clicked', `!!document.querySelector('.sg-plus') && !document.querySelector('.sg-box')`);
    await click('.sg-plus');
  };
  await pick(0, 'six cases');
  await until('a box with the quote, the keyboard in it', `document.querySelector('.sg-box .sg-quote')?.textContent === 'six cases' && document.activeElement.matches('.sg-box textarea.rv-in')`);
  assert.deepEqual(await js(`return [document.querySelector('.sg-box textarea').placeholder, [...document.querySelectorAll('.sg-box .rv-btns button')].map((b) => b.textContent)]`), ['Your comment or answer', ['Cancel', 'Add']]);
  await js(`document.querySelector('.sg-box textarea').value = 'say which six'`);
  await click('.sg-box .rv-ok');
  await until('Add marks the words in place', `!document.querySelector('.sg-box') && document.querySelectorAll('#file-body .sg-mark').length === 1 && document.querySelector('#suggest-share').getAttribute('aria-label') === 'Share with team (1)'`);
  // a second one, an answer to the question further down; Enter adds it
  await pick(1, 'crew lead');
  await until('a second box', `document.querySelector('.sg-box .sg-quote')?.textContent === 'crew lead'`);
  await js(`document.querySelector('.sg-box textarea').value = 'yes, the crew lead too'`);
  key('Enter');
  await until('two marks, one in each place', `[...document.querySelectorAll('#file-body .sg-mark')].map((m) => [...document.querySelectorAll('#file-body .fv-md p')].indexOf(m.closest('p'))).join() === '0,1' && CSS.highlights.get('sg-mark').size === 2`);
  assert.deepEqual(await js(`return [${words}, ...${share}]`), [report, false, 'Share with team (2)'], 'the report\'s words are not changed; the count is on');
  await shot('report-suggestions');
  const headOn = await boxes(head);
  headBefore.forEach((b, i) => { for (const k of [0, 1, 2, 3, 4]) near(headOn[i][k], b[k], 1, `${head[i]} with a count: its ${FIELDS[k]}`); });
  // a mark opens its suggestion as the same card as a saved diff comment: words formatted, Cancel, Edit, Delete, Save
  await click('#file-body .sg-mark[data-n="1"]');
  await until('the suggestion under its mark', `document.querySelector('.sg-note.rv-card .rv-text')?.textContent === 'say which six'`);
  assert.deepEqual(await js(`return [[...document.querySelectorAll('.sg-note .rv-btns button')].map((b) => b.textContent), !!document.querySelector('.sg-note .icon-btn')]`), [['Cancel', 'Edit', 'Delete', 'Save'], false]);
  await click('.sg-note .rv-btns button:nth-child(2)');  // Edit
  await js(`const t = document.querySelector('.sg-note textarea'); t.value = 'say which **six**'; t.dispatchEvent(new Event('input'))`);
  key('Enter');
  await until('Enter saves the change; its mark keeps it', `!document.querySelector('.sg-note') && document.querySelector('#file-body .sg-mark[data-n="1"]').title === 'say which **six**'`);
  await click('#file-body .sg-mark[data-n="1"]');
  await until('opened again, formatted', `document.querySelector('.sg-note .rv-text strong')?.textContent === 'six'`);
  await click('.sg-note .st-btn.danger');
  await until('Delete asks first', `document.querySelector('.sg-note .rv-ask')?.textContent === 'Delete this comment?'`);
  await click('.sg-note .st-btn.danger');
  await until('one left', `!document.querySelector('.sg-note') && document.querySelectorAll('#file-body .sg-mark').length === 1 && CSS.highlights.get('sg-mark').size === 1 && document.querySelector('#suggest-share').getAttribute('aria-label') === 'Share with team (1)'`);
  const sends = () => fx.calls().filter((c) => c[0] === 'send').length, before = sends();
  await click('#suggest-share');
  await statusIs('sent', '✓ Comments sent to the coordinator: 1 comment.');
  assert.equal(sends(), before + 1, 'one message for every suggestion on the report');
  const [cmd, to, sent] = lastCall(), want = ['Comments on reports/summary.md: 1', '1. "crew lead" — yes, the crew lead too'].join('\n');
  assert.deepEqual([cmd, to], ['send', 'sloth-e2e-coordinator']);
  assert.equal(/^\[from the user, message \d+\] (.*)$/s.exec(sent)?.[1], want);
  await until('the marks are gone and Share is off again', `!document.querySelector('#file-body .sg-mark') && CSS.highlights.get('sg-mark').size === 0 && document.querySelector('#suggest-share').disabled && document.querySelector('#suggest-share').getAttribute('aria-label') === 'Share with team'`);
  assert.deepEqual(await boxes(head), headBefore, 'nothing in the header moved');
  key('Escape');
  await until('back in the chat, the suggestions as the user\'s line', `!document.querySelector('#view-chat').hidden && [...document.querySelectorAll('#items .you .bubble')].at(-1)?.textContent.startsWith('Comments on reports/summary.md: 1')`);
  // T033 c: only a report the team wrote takes suggestions; a .md of the folder the team works in (a README) does not
  fs.writeFileSync(path.join(fx.repo, 'NOTES.md'), '# Notes\n\nOur own readme words.\n');
  await js(`openLink('NOTES.md')`);
  await until('the file, rendered', `!document.querySelector('#view-file').hidden && document.querySelector('#file-body .fv-md p')?.textContent === 'Our own readme words.'`);
  assert.equal(await js(`return document.querySelector('#suggest-share').hidden`), true, 'no Share with team on a file the team did not write');
  await js(`const p = document.querySelector('#file-body .fv-md p'), r = document.createRange(); r.selectNodeContents(p); getSelection().removeAllRanges(); getSelection().addRange(r); p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))`);
  await sleep(300);
  assert.equal(await js(`return !!document.querySelector('.sg-plus')`), false, 'and no + beside selected words');
  fs.rmSync(path.join(fx.repo, 'NOTES.md'));
  key('Escape');
  await until('back in the chat', `!document.querySelector('#view-chat').hidden`);
});

step('scrolled up in the chat, a floating Latest goes back to the newest message (T033 j)', async () => {
  const chat = `document.querySelector('#chat')`, scrollTo = (top) => js(`${chat}.scrollTop = ${top}; ${chat}.dispatchEvent(new Event('scroll'))`);
  assert.ok(await js(`return ${chat}.scrollHeight > ${chat}.clientHeight + 200`), 'the chat holds more than fits');
  await scrollTo(`${chat}.scrollHeight`);
  await until('at the bottom: no button', `document.querySelector('#new-hint').hidden`);
  const before = await boxes(['#chat', '#composer', '#items']);
  await scrollTo(0);
  await until('scrolled up: Latest shows', `!document.querySelector('#new-hint').hidden && document.querySelector('#new-hint').textContent === 'Latest' && !!document.querySelector('#new-hint svg')`);
  const after = await boxes(['#chat', '#composer']);
  assert.deepEqual(after, before.slice(0, 2), 'it floats: the chat and the message box keep their place');
  assert.deepEqual(await js(`const b = document.querySelector('#new-hint').getBoundingClientRect(), c = ${chat}.getBoundingClientRect(), m = document.querySelector('#composer').getBoundingClientRect(); return [b.bottom <= m.top, c.right - b.right <= 40, c.bottom - b.bottom <= 40]`),
    [true, true, true], 'at the chat\'s bottom right, above the message box');
  await shot('t033-latest');
  await click('#new-hint');
  await until('at the newest message, and the button hides', `document.querySelector('#new-hint').hidden && ${chat}.scrollHeight - ${chat}.scrollTop - ${chat}.clientHeight < 24`);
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

step('a session\'s page has no header while it runs; stopped, a slim bar restarts it on a chosen model after a yes', async () => {
  const log = path.join(fx.root, 'restart.log'), fake = path.join(fx.root, 'fake-group.sh'), sf = path.join(fx.hcDir, 'states.json');
  fs.writeFileSync(fake, `#!/bin/sh\necho "$@ model=$CLAUDE_GROUP_MODEL_COORDINATOR" >> ${log}\n`, { mode: 0o755 });
  process.env.AI_SLOTH_GROUP_SH = fake;
  await click('#grp-team .card[data-role="coordinator"]:not(.smith)');
  await until('the coordinator\'s page, no header while it runs', `!document.querySelector('#view-peek').hidden && document.querySelector('#view-peek > .view-head').hidden`);
  const was = fs.readFileSync(sf, 'utf8'), st = JSON.parse(was);
  delete st.coordinator;  // its terminal gone: stopped
  fs.writeFileSync(sf, JSON.stringify(st));
  await until('stopped: a slim bar with Restart and the models', `!document.querySelector('#view-peek > .view-head').hidden && [...document.querySelectorAll('#peek-session button')].map((b) => b.textContent).join('|') === 'Restart|opus|sonnet|haiku'`, 8000);
  assert.deepEqual(await js(`return [document.querySelector('#view-peek .sid, #view-peek [data-copy-id], #view-peek [data-resume], #view-peek [data-kill]'), Math.round(document.querySelector('#view-peek > .view-head').getBoundingClientRect().height) <= 37]`),
    [null, true], 'no session id, copy or stop; the bar is slim');
  await shot('t035-session-stopped');
  await click('#peek-session [data-restart][data-model="sonnet"]');
  await until('it asks first', `document.querySelector('#peek-session .ask')?.textContent.startsWith('Restart the coordinator on sonnet? It keeps its history')`);
  assert.equal(fs.existsSync(log), false, 'nothing is restarted before the yes');
  await click('#peek-session [data-restart-yes]');
  await statusIs('restarted', '✓ The coordinator was restarted on sonnet. It keeps its history.');
  assert.equal(fs.readFileSync(log, 'utf8'), `restart ${fx.issue} coordinator model=sonnet\n`);
  fs.writeFileSync(sf, was);
  await until('running again: no header', `document.querySelector('#view-peek > .view-head').hidden`, 8000);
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
  await click('#back-chat');  // Escape belongs to the session while its terminal has the keys
  await until('back in the chat, with the message box', `!document.querySelector('#view-chat').hidden && !document.querySelector('#composer').hidden && document.querySelector('#peek-term').hidden`);
  fs.rmSync(path.join(fx.hcDir, 'attach.txt'));
  await click('#grp-team .card[data-role="builder"]:not(.smith)');
  await until('no terminal to be had: the read screen, as before', `document.querySelectorAll('#peek-screen .sl').length > 0 && !document.querySelector('#view-peek').classList.contains('term-live') && !document.querySelector('#composer').hidden`, 15000);
  assert.equal(await text('#target'), 'What you type here goes straight to the builder, not through the coordinator. Esc goes back.');
  key('Escape');
  await until('back in the chat', `!document.querySelector('#view-chat').hidden`);
});

step('the Team\'s +: a new member for this task only (its role text goes to the command\'s stdin) and a plain terminal with its own live page', async () => {
  const kept = [path.join(fx.g, 'group.json'), path.join(fx.hcDir, 'states.json')].map((f) => [f, fs.readFileSync(f)]);
  const fake = path.join(fx.root, 'fake-member.py'), log = path.join(fx.root, 'member.log');
  // a stand-in for the ai_sloth command's member and terminal: what the engine does, done to the test's own files
  fs.writeFileSync(fake, `#!/usr/bin/env python3
import json, os, subprocess, sys
from pathlib import Path
a, g, hc = sys.argv[1:], Path(${JSON.stringify(fx.g)}), Path(${JSON.stringify(fx.hcDir)})
text = sys.stdin.read() if a[0] == "member" and a[2] == "add" else ""
with open(${JSON.stringify(log)}, "a") as f:
    f.write(json.dumps([a, text]) + "\\n")
j, st = json.loads((g / "group.json").read_text()), json.loads((hc / "states.json").read_text())
if a[0] == "member" and a[2] == "remove":
    name = a[3]
    if not j.get("agents", {}).get(name, {}).get("member"):
        sys.exit("error: member: this task has no member named '%s' that you added" % name)
    j["roles"].remove(name)
    del j["agents"][name]
    st.pop(name, None)
    out = "removed %s from %s" % (name, a[1])
elif a[0] == "terminal" and a[2:3] == ["close"]:
    j["terminals"].remove(a[3])
    st.pop(a[3], None)
    out = "closed %s-%s" % (a[1], a[3])
elif a[0] == "member":
    name, base, model = a[3:6]
    if name == "late":
        sys.exit("error: member: " + a[1] + " is not running; resume it first, then add the member")
    j["roles"].append(name)
    j.setdefault("agents", {})[name] = {"role": base, "model": model, "instructions": text, "member": True}
    j["models"][name] = {"model": model, "effort": "medium"}
    st[name] = "idle"
    subprocess.run([os.environ["HC"], "send", a[1] + "-coordinator", "[from the user] I added a team member to this task: " + name], check=True)
    out = "added %s (%s, %s) to %s" % (name, base, model, a[1])
else:
    j["terminals"] = j.get("terminals", []) + ["terminal"]
    st["terminal"] = "idle"
    out = "opened " + a[1] + "-terminal"
(g / "group.json").write_text(json.dumps(j))
(hc / "states.json").write_text(json.dumps(st))
print(out)
`, { mode: 0o755 });
  process.env.AI_SLOTH_CLI = fake;
  const sent = () => fx.calls().filter((c) => c[0] === 'send' && c[1] === `${fx.issue}-coordinator`).length, before = sent();
  // the + is borderless, like Notepad's, and opens a small menu of two
  await click('#team-add');
  await until('the menu', `!document.querySelector('#team-menu').hidden`);
  assert.deepEqual(await js(`return [[...document.querySelectorAll('#team-menu [data-add]')].map((b) => b.textContent), getComputedStyle(document.querySelector('#team-add')).borderTopWidth, document.querySelector('#team-add').getAttribute('aria-expanded')]`),
    [['New team member', 'Terminal'], '0px', 'true']);
  await shot('t030-team-menu');
  key('Escape');
  await until('Escape closes the menu', `document.querySelector('#team-menu').hidden`);
  await click('#team-add');
  await click('#team-menu [data-add="member"]');
  await until('the dialog, on its defaults', `!document.querySelector('#member').hidden && document.querySelector('#team-menu').hidden`);
  assert.deepEqual(await js(`return [document.querySelector('#member-base').value, [...document.querySelectorAll('#member-base option')].map((o) => o.textContent), [...document.querySelectorAll('#member-model option')].map((o) => o.textContent), document.querySelector('#member-role').maxLength, [...document.querySelectorAll('#member-box .buttons button')].map((b) => [b.textContent, !!b.querySelector('svg')])]`),
    ['readonly', ['Read and report', 'Test', 'Change code (after your approval)'], ['Opus', 'Sonnet', 'Haiku'], 4000, [['Cancel', false], ['Add', false]]]);
  await shot('t030-member-dialog');
  const err = `document.querySelector('#member-error').textContent`;
  const fill = (name, words) => js(`document.querySelector('#member-name').value = ${JSON.stringify(name)}; document.querySelector('#member-role').value = ${JSON.stringify(words)}`);
  await fill('Docs', 'x');
  await click('#member-save');
  await until('a bad name is refused', `${err} === 'A name is 1 to 11 small letters and digits, starting with a letter.'`);
  await fill('builder', 'x');
  await click('#member-save');
  await until('a taken name is refused', `${err} === 'builder is taken in this task; pick another name.'`);
  await fill('docs', '  \n');
  await click('#member-save');
  await until('an empty role is refused', `${err} === 'Say what this member is for.'`);
  assert.equal(fs.existsSync(log), false, 'nothing ran before the words were right');
  // the command's own refusal is said in the dialog, which stays open
  await fill('late', 'Writes the release notes.');
  await click('#member-save');
  await until('the command\'s refusal, in the dialog', `${err} === '${fx.issue} is not running; resume it first, then add the member' && !document.querySelector('#member').hidden`, 8000);
  await fill('docs', 'Writes the release notes.\nShort, for customers.');
  await js(`document.querySelector('#member-model').value = 'haiku'`);
  await click('#member-save');
  await until('added: the dialog closes and the member shows under Team with its dot', `document.querySelector('#member').hidden && document.querySelector('#grp-team .card[data-role="docs"] .dot-only') !== null`, 8000);
  const runs = () => fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(runs().at(-1), [['member', fx.issue, 'add', 'docs', 'readonly', 'haiku'], 'Writes the release notes.\nShort, for customers.'], 'the role text went on stdin, not on the command line');
  assert.equal(sent() - before, 1, 'the coordinator got one message');
  assert.deepEqual(await js(`const r = document.querySelector('#grp-team .card[data-role="docs"]'); return [r.closest('.member').textContent, r.title]`),
    ['docs○', 'Open the docs\'s terminal · allowed to: read and report · haiku · medium'], 'a name and a dot; its card and model in the tooltip');
  // a terminal: the command opens it, its row has a terminal's mark and its dot, and its page is its live terminal
  fs.writeFileSync(path.join(fx.hcDir, 'attach.txt'), 'A PLAIN SHELL\n');
  await click('#team-add');
  await click('#team-menu [data-add="terminal"]');
  const rows = `(document.querySelector('#peek-term').contentWindow.termText?.() || '')`;
  await until('its page opens on its live terminal', `document.querySelector('#peek-name').textContent === 'terminal' && document.querySelector('#view-peek').classList.contains('term-live') && (${rows}).includes('A PLAIN SHELL')`, 15000);
  assert.deepEqual(runs().at(-1), [['terminal', fx.issue], '']);
  await until('its row under Team', `document.querySelector('#grp-team .card.shell[data-role="terminal"]') !== null`, 8000);
  assert.deepEqual(await js(`const r = document.querySelector('#grp-team .card.shell[data-role="terminal"]'); return [!!r.querySelector('.role-icon svg'), r.textContent, r.classList.contains('current'), document.querySelector('#composer').hidden, document.querySelector('#peek-info').textContent, document.querySelector('#peek-state').textContent]`),
    [true, 'terminal', true, true, '', ''], 'a terminal shows no state: no dot on its row, nothing but its name on its page');
  await js(`document.querySelector('#peek-term').contentWindow.onTermInput('ls\\r')`);
  await until('what is typed reaches the shell', `(${rows}).includes('got:ls')`, 8000);
  assert.equal(await js(`return document.querySelector('#view-peek > .view-head').hidden`), true, 'a terminal\'s page has no header');
  await shot('t030-terminal');
  await click('#back-chat');
  await until('back in the chat', `!document.querySelector('#view-chat').hidden && !document.querySelector('#composer').hidden`);
  // T033 f-h: every row starts with its kind's icon; only sessions have a state dot; only what the user added has a bin
  assert.deepEqual(await js(`return [...document.querySelectorAll('#grp-team .member-line')].map((l) => [l.querySelector('.card .who').textContent, !!l.querySelector('.card .role-icon svg'), !!l.querySelector('.card .dot-only'), !!l.querySelector('.icon-btn[data-ask]')])`),
    [['coordinator', true, true, false], ['builder', true, true, false], ['tester', true, true, false], ['docs', true, true, true], ['terminal', true, false, true]]);
  await shot('t033-team-rows');
  // the bin asks first, in the row; the cross keeps it, the tick deletes it
  await click('#grp-team .icon-btn[data-ask="terminal"]');
  await until('asked first, in the row', `document.querySelector('#grp-team .team-ask')?.textContent === 'Delete terminal?'`);
  await shot('t033-team-delete-ask');
  await click('#grp-team [data-keep="terminal"]');
  await until('the cross keeps it', `!document.querySelector('#grp-team .team-ask') && !!document.querySelector('#grp-team .card.shell[data-role="terminal"]')`);
  await click('#grp-team .icon-btn[data-ask="terminal"]');
  await click('#grp-team [data-remove="terminal"]');
  await until('the terminal is gone', `!document.querySelector('#grp-team .card.shell')`, 8000);
  assert.deepEqual(runs().at(-1), [['terminal', fx.issue, 'close', 'terminal'], '']);
  await click('#grp-team .icon-btn[data-ask="docs"]');
  await click('#grp-team [data-remove="docs"]');
  await until('the member is gone', `!document.querySelector('#grp-team .card[data-role="docs"]')`, 8000);
  assert.deepEqual(runs().at(-1), [['member', fx.issue, 'remove', 'docs'], '']);
  assert.deepEqual(await js(`return window.sloth.removeFromTeam('coordinator')`), { ok: false, status: "this task has no member named 'coordinator' that you added" }, 'the three sessions are never deleted');
  assert.deepEqual(await js(`return window.sloth.removeFromTeam('nobody')`), { ok: false, status: 'This task has no such member or terminal.' });
  // only names the task lists open a terminal page or a shell
  assert.deepEqual(await js(`return window.sloth.openShell('nobody')`), { ok: false, status: 'This task has no such terminal.' });
  assert.deepEqual(await js(`return window.sloth.term.open('nobody', 80, 24)`), { ok: false });
  fs.rmSync(path.join(fx.hcDir, 'attach.txt'));
  for (const [f, was] of kept) fs.writeFileSync(f, was);
  delete process.env.AI_SLOTH_CLI;
  await until('the team as it was', `!document.querySelector('#grp-team .card[data-role="docs"], #grp-team .card.shell')`, 8000);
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
  const type2 = (selector, value) => js(`const i = document.querySelector(${JSON.stringify(selector)}); i.value = ${JSON.stringify(value)}; i.dispatchEvent(new Event(i.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))`);  // bubbles, as a real keystroke does
  const title = `document.querySelector('#view-settings h1')?.textContent`;
  await click('#settings-open');
  await until('the Team page, on the preset new tasks start with', `!document.querySelector('#view-settings').hidden && ${title} === 'Team' && document.querySelector('[data-preset-pick]').value === 'medium'`);
  assert.deepEqual(await js(`return [document.querySelector('#composer').hidden, [...document.querySelectorAll('#view-settings .st-list')[0].querySelectorAll('.st-row b')].map((b) => b.textContent)]`),
    [true, ['coordinator', 'builder', 'tester']], 'no message box on a settings page; the preset\'s sessions are listed');
  // settings are a page of their own: the whole window under the task's top bar (its "Back to chat" in view); the way in is under Tasks in the side bar
  await until('the page has finished sliding in (measured mid-way it sits 3 pixels low)', `document.querySelector('#view-settings').getAnimations().length === 0`);
  assert.deepEqual(await js(`const v = document.querySelector('#view-settings').getBoundingClientRect(), t = document.querySelector('#top').getBoundingClientRect(), o = document.querySelector('#settings-open');
    return [v.left, Math.abs(v.width - innerWidth) <= 1, Math.abs(v.bottom - innerHeight) <= 1, Math.abs(v.top - t.bottom) <= 1, !!o.closest('#side'), !!(document.querySelector('#side .group[data-group="tasks"]').compareDocumentPosition(o) & Node.DOCUMENT_POSITION_FOLLOWING)]`),
    [0, true, true, true, true, true]);
  await backInTopBar('#view-settings');
  assert.equal(await js(`return getComputedStyle(document.querySelector('#side-tabs')).visibility`), 'hidden', 'Settings are not a task page: no Work | Code | Notes tabs above their menu');
  // T035: every dropdown draws the window's chevron: a file the page's rules allow (a data: image was refused, so none showed)
  assert.deepEqual(await js(`const bg = [...document.querySelectorAll('#view-settings select, #member-box select')].map((x) => getComputedStyle(x).backgroundImage);
    const url = bg[0]?.match(/url\\("?([^")]+)"?\\)/)?.[1], loads = url && await new Promise((r) => { const i = new Image(); i.onload = () => r(i.naturalWidth > 0); i.onerror = () => r(false); i.src = url; });
    return [bg.length > 1, bg.every((x) => x.includes('chevron.svg')), loads]`), [true, true, true], 'every select shows the chevron, and the chevron loads');
  assert.equal(await js(`return document.querySelector('[data-save="team"]').disabled`), true, 'Save is off when the page opens');
  // a preset of my own, copied from medium
  await click('[data-row="manage"]');
  await type2('[data-name="newName"]', 'pair');
  await click('[data-preset="copy"]');
  await until('copied, and now shown', `document.querySelector('[data-preset-pick]').value === 'pair' && document.querySelector('.st-said.ok')?.textContent === 'Copied medium to pair.'`);
  // a team without a builder cannot be saved: nothing is written, and the page says which rule
  await click('[data-row="1"]');
  // Save is off until a value differs from the saved one, and off again once it is put back
  const save = `document.querySelector('[data-save="team"]').disabled`, extra = await js(`return document.querySelector('.st-edit [data-extra]').value`);
  assert.equal(await js(`return ${save}`), true, 'nothing changed: Save is off');
  await type2('.st-edit [data-extra]', `${extra} More.`);
  await until('a change: Save is on', `!${save}`);
  await type2('.st-edit [data-extra]', extra);
  await until('put back: Save is off again', `${save}`);
  await click('[data-remove="1"]');
  await click('[data-save="team"]');
  await until('not saved, with the reason', `document.querySelector('.st-said.bad')?.textContent.includes('needs at least one session with role builder')`);
  assert.deepEqual(await js(`const s = document.querySelector('.st-said').getBoundingClientRect(), b = document.querySelector('[data-save="team"]').getBoundingClientRect(), v = document.querySelector('#view-settings').getBoundingClientRect();
    return [s.bottom <= v.bottom, s.right <= b.left, !!document.elementFromPoint(s.left + 2, s.top + s.height / 2)?.closest('.st-said')]`), [true, true, true], 'the reason is in view beside Save, not under the save bar');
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
  // a border is for words: the icon that opens the big editor has none, a button with words has the visible outline
  assert.deepEqual(await js(`return [getComputedStyle(document.querySelector('[data-big="open"]')).borderTopWidth, getComputedStyle(document.querySelector('[data-add="session"]')).borderColor]`), ['0px', 'rgb(90, 93, 99)'], 'plain buttons have the visible outline');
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
  // sits whole in the settings view's bottom right corner (24px in, 10px up) on a strip of its own, clear of the menu; the page's last row,
  // scrolled to the end, stays above the strip. Checked at the window's own size, 2000x1080 and 900x800.
  const layout = `const b = document.querySelector('.st-savebar'), v = document.querySelector('#view-settings').getBoundingClientRect(), r = b.getBoundingClientRect(), s = b.querySelector('.st-save').getBoundingClientRect();
    const menu = document.querySelector('.st-menu').getBoundingClientRect(), pg = b.closest('.st-page').getBoundingClientRect();
    const m = document.querySelector('.st-main'); m.scrollTop = 1e6; const rows = [...b.closest('.st-page').children].filter((x) => x !== b && x.getBoundingClientRect().height);
    const last = rows[rows.length - 1].getBoundingClientRect(); m.scrollTop = 0;
    return [Math.round(menu.left - v.left), Math.round(pg.left - menu.right), pg.width <= 1100, Math.round(v.right - s.right), Math.round(v.bottom - s.bottom),
      r.top >= v.top && r.bottom <= innerHeight && r.right <= innerWidth, last.bottom <= r.top, r.left >= menu.right]`;
  const bw = require('electron').BrowserWindow.fromWebContents(wc), size = bw.getContentSize();
  const want = [0, 40, true, 24, 10, true, true, true];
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
  await js(`const [n, f] = [...document.querySelectorAll('.st-edit input')]; n.value = 'Staging'; n.dispatchEvent(new Event('input', { bubbles: true })); f.value = 'reports/staging.md'; f.dispatchEvent(new Event('input', { bubbles: true }))`);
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
  await click('#back-chat');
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
  const KINDS = ['implement', 'commit', 'push', 'pull-request', 'pull-request-edit', 'linear-comment', 'slack-message'], every = (v) => Object.fromEntries(KINDS.map((k) => [k, v]));
  const enforced = async (want, what) => {  // what the open task is really held to, read through the bridge
    for (let i = 0; i < 60; i++) { if (JSON.stringify((await call('state', { since: null })).permissions) === JSON.stringify(want)) return; await new Promise((r) => setTimeout(r, 100)); }
    assert.fail(`${what}: the task is not held to ${JSON.stringify(want)}`);
  };
  assert.equal(await js(`return ${levelOn}`), 'vibe', 'the settings a new machine has are the widest position');
  await click('[data-row="kinds"]');
  await until('the kinds open', `document.querySelectorAll('[data-kind]').length === 7`);
  assert.deepEqual(await js(`return [...document.querySelectorAll('[data-kind]')].map((x) => x.closest('.st-row').firstChild.textContent)`),
    ['Starting work on a plan', 'A commit', 'A push', 'Opening a pull request', 'Changing a pull request\'s title and description', 'A comment on the task platform (Linear)', 'A message (Slack)'], 'named after what the preset in use connects');
  // a position is saved like any other setting, and holds for the open task at once
  await type2('[data-level-slider]', '0');
  await until('Hands on: every kind asks every time', `${levelOn} === 'hands' && ${kindValues} === '${Array(7).fill('ask-each-time').join()}'`);
  await click('[data-save="part"]');
  await enforced(every('ask-each-time'), 'Hands on, saved for every task');
  // this task only: its position is kept as what differs from what is stored for every task
  await click('[data-scope="task"]');
  await until('this task only', `document.querySelector('[data-scope="task"]').getAttribute('aria-pressed') === 'true'`);
  await type2('[data-level-slider]', '1');
  await until('Moderate: on this machine by itself, outside every time', `${levelOn} === 'moderate' && ${kindValues} === 'ask,ask,${Array(5).fill('ask-each-time').join()}'`);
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
  assert.equal(await js(`return ${kindValues}`), Array(7).fill('deny').join(), 'a kind that is never allowed stays so under any position');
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
  await click('#back-chat');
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
  await click('#back-chat');
  await until('back in the chat, with its message box', `!document.querySelector('#view-chat').hidden && !document.querySelector('#composer').hidden`);
  fs.rmSync(config);
  fs.rmSync(path.join(fx.g, 'e2e.json'), { force: true });
  await until('with no settings file the usual side bar is back', `!document.querySelector('#side .group[data-group="files"]').classList.contains('off')`, 8000);
});

step('tasks: the side bar lists the tasks opened in this app; the Tasks box lists all, stops one, switches the window to it and back, and removes it after a yes', async () => {
  const two = path.join(fx.root, 'sloth-two'), log = path.join(fx.root, 'cli.log'), fake = path.join(fx.root, 'fake-cli.sh');
  fs.mkdirSync(two);
  const twoCwd = path.join(fx.root, 'checkouts', 'two');  // the folder ends with the task's id: the id is not said twice
  fs.mkdirSync(twoCwd, { recursive: true });
  fs.writeFileSync(path.join(two, 'group.json'), JSON.stringify({ front: 'ai_sloth', roles: ['coordinator', 'builder', 'tester'], task_title: 'Second task', cwd: { coordinator: twoCwd, builder: fx.repo, tester: fx.repo }, sessions: {} }));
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
  // open, logs and show are drawn icons too, named in their label
  assert.deepEqual(await js(`return ['open', 'logs', 'show'].map((a) => { const b = document.querySelector('#tasks-list [data-line="sloth-two"] [data-act="' + a + '"]'); return [b.getAttribute('aria-label'), b.title === b.getAttribute('aria-label'), !!b.querySelector('svg')]; })`),
    [['Open this task here', true, true], ['Show its log', true, true], ['Show in the side bar', true, true]]);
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
  await until('the same window is on the other task', `document.querySelector('#name')?.textContent === 'two' && document.querySelector('#name').hidden && document.querySelector('#task')?.textContent === 'Second task' && document.querySelector('#grp-tasks .task-row.current')?.dataset.task === 'sloth-two'`, 15000);
  assert.equal(windows.size, 1, 'no second window was opened');
  await click('#grp-tasks .task-row[data-task="sloth-e2e"]');
  await until('and back', `document.querySelector('#name')?.textContent === 'e2e' && !document.querySelector('#name').hidden && document.querySelectorAll('#items .item').length > 3`, 15000);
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
  await until('the first page of eight tasks', `document.querySelectorAll('#tasks-list .task-line').length === 6 && document.querySelector('#tasks-pages').textContent === 'tasks 1 to 6 of 8' && [...document.querySelectorAll('#tasks-pages button')].map((b) => b.getAttribute('aria-label')).join() === 'The page before,The next page'`, 8000);
  assert.equal(await js(`return document.querySelector('#tasks-pages [data-page="-1"]').disabled`), true);
  await click('#tasks-pages [data-page="1"]');
  await until('the second page', `[...document.querySelectorAll('#tasks-list .task-line b')].map((b) => b.textContent).join() === 'p6,p7' && document.querySelector('#tasks-pages').textContent === 'tasks 7 to 8 of 8' && [...document.querySelectorAll('#tasks-pages button')].map((b) => b.getAttribute('aria-label')).join() === 'The page before,The next page'`);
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

step('T036: a session\'s permission prompt shows as a card in the chat: which session, the command as given, Deny and Allow; the answer goes to its hook once', async () => {
  const dir = path.join(fx.g, 'permissions');
  fs.mkdirSync(dir, { recursive: true });
  const ask = (id, role, what, description) => fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify({ id, role, tool: 'Bash', what, description, at: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), wait: 45 }));
  ask('p900-builder', 'builder', 'npm run e2e -- --grep reminders', 'Run the end-to-end tests');
  await until('the card in the chat, waiting, with the command as given', `(() => { const r = [...document.querySelectorAll('#items .perm-row')].at(-1); return r && r.classList.contains('state-waiting') && r.querySelector('.title').textContent === 'The builder asks to use Bash' && r.querySelector('.perm-what').textContent === 'npm run e2e -- --grep reminders' && r.querySelector('.ap-why').textContent === 'Run the end-to-end tests'; })()`, 6000);
  assert.deepEqual(await js(`const r = [...document.querySelectorAll('#items .perm-row')].at(-1); return [[...r.querySelectorAll('.perm-acts button')].map((b) => b.textContent), r.querySelector('.pill').textContent, document.querySelector('#bell').getAttribute('aria-label').includes("the builder's permission")]`),
    [['Deny', 'Allow'], 'Permission', true], 'two text buttons, Deny then Allow; the bell counts it');
  await shot('t036-permission-waiting');
  await js(`[...document.querySelectorAll('#items .perm-row')].at(-1).querySelector('[data-perm="allow"]').click()`);
  await until('allowed: no buttons, its outcome on its line', `(() => { const r = [...document.querySelectorAll('#items .perm-row')].at(-1); return r.classList.contains('state-approved') && !r.querySelector('.perm-acts button') && r.querySelector('.right').textContent.startsWith('Allowed'); })()`);
  assert.deepEqual(fx.rows('permission-answers.jsonl').map((r) => [r.id, r.choice]), [['p900-builder', 'allow']]);
  ask('p901-tester', 'tester', 'rm -rf build', '');
  await until('the second card', `[...document.querySelectorAll('#items .perm-row')].at(-1)?.querySelector('.title').textContent === 'The tester asks to use Bash'`, 6000);
  await js(`[...document.querySelectorAll('#items .perm-row')].at(-1).querySelector('[data-perm="deny"]').click()`);
  await until('denied', `[...document.querySelectorAll('#items .perm-row')].at(-1).querySelector('.right').textContent.startsWith('Denied')`);
  assert.deepEqual(fx.rows('permission-answers.jsonl').map((r) => [r.id, r.choice]), [['p900-builder', 'allow'], ['p901-tester', 'deny']]);
  assert.equal((await call('permission_answer', { id: 'p901-tester', choice: 'allow' })).ok, false, 'answered once');
  await shot('t036-permission-answered');
});

step('a control changing state moves nothing around it and keeps its own size', async () => {
  await js(`go('chat')`);
  const hidden = () => js(`return document.querySelector('#app').classList.contains('side-hidden')`);
  if (await hidden()) { await click('#side-toggle'); await until('side bar shown', async () => !(await hidden())); }
  // the side bar: shown and hidden, the header's switch, bell and height stay; folding a group keeps its + and the width
  await steady('side-bar', [['#side-toggle', [1, 3, 4, 6]], ['#bell', [1, 2, 3, 4, 6]], ['#top', [4]], ['#plan .plan-line', [1, 4]]], () => click('#side-toggle'), () => click('#side-toggle'));
  await until('side bar shown', async () => !(await hidden()));
  await openTab('notes');
  await steady('group-fold', ['#secret-add', ['#side', [0, 2, 6]], ['.group[data-group="secrets"] .side-title', [1, 4]]],
    () => click('.group[data-group="secrets"] .fold'), () => click('.group[data-group="secrets"] .fold'));
  await openTab('work');
  await steady('member-fold', ['#grp-team .member-line', '#grp-team .member-line .twist'],
    () => click('#grp-team .member-line .twist'), () => click('#grp-team .member-line .twist'));
  // the pinned plan: open and folded, its line and pin stay; unpinned and pinned, the chat's pin keeps its size
  await until('the plan is pinned', `!!document.querySelector('#plan .plan-head')`);
  await steady('plan-fold', ['#plan .plan-line', '#plan .pin'], () => click('#plan .plan-head'), () => click('#plan .plan-head'));
  await steady('plan-pin', [['#items .plan-item .pin', [4, 6]], ['#box', [1, 2, 3]]], () => click('#plan .pin'), () => click('#items .plan-item .pin'));
  await until('pinned again', `!!document.querySelector('#plan .plan-head')`);
  // a dialog over the page moves nothing under it
  await steady('help', ['#box', '#bell', '#chat'], () => js(`toggleHelp(true)`), () => js(`toggleHelp(false)`));
  // the footer's mode chip: one width whatever it says, so the links beside it never move
  const chips = await js(`const c = document.querySelector('#mode-chip'), was = c.textContent;
    const out = MODE_LEVELS.map((l) => { c.textContent = l.chip; return [c.getBoundingClientRect().width, document.querySelector('#links').getBoundingClientRect().left].map(Math.round); });
    c.textContent = was; return out;`);
  assert.equal(chips.length, 3);
  for (const [w, l] of chips) { near(w, chips[0][0], 1, 'the mode chip\'s width'); near(l, chips[0][1], 1, 'the links beside the mode chip'); }
  // the changes page: the switch on either side, the find bar open, a pointer over a button
  await js(`[...document.querySelectorAll('#grp-changes .file')].find((f) => f.dataset.path === 'app/reminders.js').click()`);
  await until('the diff', `!document.querySelector('#view-diff').hidden && document.querySelectorAll('#diff-body .dl').length > 5`);
  const head = ['#review-submit', '#view-diff .seg', '#diff-one-btn', '#diff-two-btn', ['#view-diff .view-head', [1, 4]]];
  await steady('diff-switch', head, () => click('#diff-two-btn'), () => click('#diff-one-btn'));
  await steady('find-open', ['#view-diff .seg', ['#view-diff .view-head', [1, 4]]],
    () => click('#view-diff .fv-find-open'), () => js(`document.querySelector('#view-diff .fv-find-text').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`));
  await until('the find bar folds back', `!document.querySelector('#view-diff .fv-find').classList.contains('open')`);
  const [two] = await boxes(['#diff-two-btn']);
  await steady('hover', head, async () => { wc.sendInputEvent({ type: 'mouseMove', x: two[0] + 10, y: two[5] }); });
  wc.sendInputEvent({ type: 'mouseMove', x: 5, y: 400 });
  await js(`go('chat')`);
});

step('the header holds no empty rows: with nothing to warn about it is one short line', async () => {
  const roles = ['coordinator', 'builder', 'tester'], file = (r) => path.join(fx.hcDir, `${fx.issue}-${r}.screen`);
  const keep = roles.filter((r) => fs.existsSync(file(r))).map((r) => [r, fs.readFileSync(file(r), 'utf8')]), was = fs.readFileSync(path.join(fx.hcDir, 'states.json'), 'utf8');
  for (const r of roles) screen(r, `${RULE}\n● working on it\n`);
  states({ coordinator: 'working', builder: 'idle', tester: 'idle' });
  try {
    await until('nothing to warn about', `!document.querySelector('#alerts').childElementCount && !document.querySelector('#now').childElementCount`, 10000);
    const [alerts, now, height] = await js(`return [getComputedStyle(document.querySelector('#alerts')).display, getComputedStyle(document.querySelector('#now')).display, document.querySelector('#top').getBoundingClientRect().height]`);
    assert.deepEqual([alerts, now], ['none', 'none'], 'the empty rows take no space');
    assert.ok(height < 60, `the header is ${height}px tall`);
    await shot('header-no-alerts');
  } finally {
    for (const r of roles) fs.rmSync(file(r), { force: true });
    for (const [r, text] of keep) screen(r, text);
    fs.writeFileSync(path.join(fx.hcDir, 'states.json'), was);
  }
});

// ---- T024 (tester-ui-checks): DESIGN.md's button rules, and the side bar showing names and state only ----
step('a dialog\'s footer is words only, Cancel then the main action at one height, its × alone at the top right; side bar buttons are borderless, one size, in one right column; rows show no owner or date', async () => {
  await click('#secret-add');
  await until('the dialog', `!document.querySelector('#secret').hidden`);
  const foot = await js(`return [...document.querySelectorAll('#secret-box .buttons button')].map((b) => { const r = b.getBoundingClientRect(); return [b.textContent.trim(), !!b.querySelector('svg'), Math.round(r.height), Math.round(r.left)]; })`);
  assert.deepEqual(foot.map(([t, svg]) => [t, svg]), [['Cancel', false], ['Save', false]], 'two word buttons, Cancel first');
  assert.equal(foot[0][2], foot[1][2], 'Cancel and Save are one height');
  assert.ok(foot[0][3] < foot[1][3], 'Save, the main action, is on the right');
  assert.deepEqual(await js(`return [...document.querySelectorAll('#secret-box button')].filter((b) => b.querySelector('svg')).map((b) => b.id)`), ['secret-cancel'], 'the only icon is the × at the top right');
  await click('#secret-no');
  await until('Cancel closes it', `document.querySelector('#secret').hidden`);
  // a value shorter than 8 characters shows none of itself
  await click('#secret-add');
  await until('the dialog again', `!document.querySelector('#secret').hidden`);
  await js(`document.querySelector('#secret-name').value = 'UI_CHECK'; document.querySelector('#secret-value').value = 'short1'`);
  await click('#secret-save');
  await until('listed', `document.querySelector('#grp-secrets .secret .grow')?.textContent === 'UI_CHECK'`);
  await openTab('notes');
  // every side bar button: no border, 24px to click with only its 14px drawing showing, right edges in one column
  const sideBtns = await js(`return [...document.querySelectorAll('#side .icon-btn, #side button.add')].filter((b) => b.getClientRects().length).map((b) => { const r = b.getBoundingClientRect(), c = getComputedStyle(b), svg = b.querySelector('svg')?.getBoundingClientRect(); const last = ![...b.parentElement.children].slice([...b.parentElement.children].indexOf(b) + 1).some((x) => x.matches('button') && x.getClientRects().length); return [b.id || b.dataset.view, c.borderTopWidth, Math.round(r.width), Math.round(r.height), Math.round(r.right), svg ? Math.round(svg.width) : 0, last]; })`);
  assert.ok(sideBtns.length >= 4, `side bar buttons found: ${JSON.stringify(sideBtns)}`);
  for (const [id, border, w, hgt, right, icon, last] of sideBtns) {
    assert.equal(border, '0px', `${id} has no border`);
    assert.deepEqual([w, hgt], [24, 24], `${id} is 24px each way`);
    assert.ok(icon <= 15, `${id}'s drawing is ${icon}px`);
    if (last) near(right, sideBtns[0][4], 1, `${id}, the last in its line, in the right column`);  // a second button sits just left of it
  }
  assert.equal(await js(`return getComputedStyle(document.querySelector('#settings-open')).borderTopWidth`), '0px', 'the Settings row has no box');
  const eye = '#grp-secrets [data-view="one:UI_CHECK"]';
  await js(`document.querySelector(${JSON.stringify(eye)}).scrollIntoView({ block: 'center' })`);  // the side bar may have it under Tasks
  await sleep(200);
  const [rowBefore] = await boxes(['#grp-secrets .secret']);
  const [x, y] = await js(`const r = document.querySelector(${JSON.stringify(eye)}).getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]`);
  wc.sendInputEvent({ type: 'mouseMove', x, y });
  const lit = `(() => { const b = document.querySelector(${JSON.stringify(eye)}); return [b.matches(':hover'), getComputedStyle(b).color, document.elementFromPoint(${x}, ${y})?.outerHTML.slice(0, 80)]; })()`;
  await until('lit under the pointer', `${lit}[1] === 'rgb(230, 230, 230)'`).catch(async (e) => { throw new Error(`${e.message}: ${JSON.stringify(await js(`return ${lit}`))}`); });
  assert.deepEqual((await boxes(['#grp-secrets .secret']))[0], rowBefore, 'the row does not move on hover');
  await shot('t024-side-bar-hover');
  wc.sendInputEvent({ type: 'mouseMove', x: 1, y: 1 });
  await click(eye);
  assert.deepEqual(await js(`return [document.querySelector('#sv-facts [data-peek]')?.textContent, document.querySelector('#sv-facts dd:nth-of-type(2)')?.textContent, !!document.querySelector('#sv-facts dd:nth-of-type(3)')?.textContent, !!document.querySelector('#sv-buttons [data-sv="ask"]')]`),
    ['no preview', 'this task', true, true], 'the dialog shows at once, nothing decrypted');
  assert.ok(!(await js(`return document.documentElement.innerHTML`)).includes('short1'), 'the value is nowhere in the window');
  await click('#sv-buttons [data-sv="ask"]');
  await click('#sv-buttons [data-sv="remove"]');
  await until('removed again', `document.querySelectorAll('#grp-secrets .secret').length === 0`);
  // the notepad: rows are titles only; its page header has one right group and no back button
  assert.deepEqual(await js(`return [...document.querySelectorAll('#grp-pad .pad-row:not([data-pad="words"])')].map((r) => r.querySelector('.right') === null)`).then((a) => a.filter((x) => !x)), [], 'no owner on a note\'s row');
  assert.deepEqual(await js(`const v = document.querySelector('#view-pad .view-head'); return [v.querySelectorAll('.head-tools').length, !!v.querySelector('.head-tools #pad-actions'), !!v.querySelector('[aria-label="Back to the chat"]')]`), [1, true, false]);
  await openTab('work');
});

step('every bar has one centre line: each icon and word within 1px of it; the title bar and the task header are padded evenly; no icon-only button has a border', async () => {
  await until('the chat', `!document.querySelector('#view-chat').hidden`);
  // the boxes a bar lines up: its flex items, and inside a flex or grid item its own items (a button's drawing, a fold's words)
  const offCentre = await js(`
    const items = (el) => [...el.children].flatMap((c) => { const st = getComputedStyle(c);
      if (!c.getClientRects().length || st.visibility === 'hidden' || /absolute|fixed/.test(st.position)) return [];
      return /flex|grid/.test(st.display) && c.children.length ? items(c) : [c]; });
    const bars = ['#titlebar', '#top-row', '#foot', '.group[data-group="secrets"] .side-title', '.group[data-group="tasks"] .side-title', '.group[data-group="team"] .side-title', '#grp-team .row', '#grp-tasks .row', '#settings-open'];
    return bars.flatMap((sel) => [...document.querySelectorAll(sel)].filter((b) => b.getClientRects().length).flatMap((bar) => {
      const r = bar.getBoundingClientRect(), st = getComputedStyle(bar);
      const mid = (r.top + parseFloat(st.borderTopWidth) + parseFloat(st.paddingTop) + r.bottom - parseFloat(st.borderBottomWidth) - parseFloat(st.paddingBottom)) / 2;
      return items(bar).map((c) => { const b = c.getBoundingClientRect(); return [sel, c.id || c.className?.baseVal || c.className || c.tagName, Math.round(((b.top + b.bottom) / 2 - mid) * 10) / 10]; })
        .filter(([, , off]) => Math.abs(off) > 1);
    }));`);
  assert.deepEqual(offCentre, [], 'items off their bar\'s centre line');
  // the title bar: the logo as far from the left, the top and the bottom as the close button is from the right
  const [bar, logo, close] = await boxes(['#titlebar', '#logo', '#win-ctl [data-win="close"]']);
  near(logo[0] - bar[0], bar[2] - close[2], 1, 'the title bar\'s left and right padding');
  near(logo[1] - bar[1], logo[0] - bar[0], 1, 'the title bar\'s top and side padding');
  // the task header: the same space left and right (the page's own edge, where the messages end), 6px top and bottom
  const [top, toggle, bell] = await boxes(['#top', '#side-toggle', '#bell']);
  near(toggle[0] - top[0], top[2] - bell[2], 1, 'the task header\'s left and right padding');
  near(toggle[1] - top[1], 6, 1, 'the task header\'s top padding');
  // a border is for words: every button that is only a drawing has none
  assert.deepEqual(await js(`return [...document.querySelectorAll('button')].filter((b) => b.getClientRects().length && b.querySelector('svg') && !b.textContent.trim() && getComputedStyle(b).borderTopWidth !== '0px').map((b) => b.id || b.getAttribute('aria-label'))`), [], 'icon-only buttons with a border');
  assert.equal(await js(`return getComputedStyle(document.querySelector('#mode-chip')).borderTopLeftRadius`), '6px', 'the mode chip has a button\'s corners');
  // headers are light and small, in normal case; the plan bar is 12px and not bold
  const look = (sel) => js(`const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const c = getComputedStyle(e); return [c.textTransform, c.fontSize, c.fontWeight]`);
  assert.deepEqual(await look('.group[data-group="secrets"] .fold-name'), ['none', '12px', '400'], 'a side bar header');
  assert.deepEqual((await look('.plan-head'))?.slice(1), ['12px', '400'], 'the plan bar');
  // the boxes over the chat are solid and end above the message box
  assert.deepEqual(await js(`return ['#plan', '#build-pin', '#step-notes'].map((s) => getComputedStyle(document.querySelector(s)).backgroundColor)`), Array(3).fill('rgb(26, 27, 30)'));
  const [boxTop] = (await boxes(['#composer']))[0].slice(1, 2);
  for (const sel of ['#plan', '#build-pin', '#step-notes']) { const b = (await boxes([sel]))[0]; if (b && b[4]) assert.ok(b[3] <= boxTop, `${sel} ends above the message box`); }
  await shot('t024-bars');
  // the opened plan keeps every table row whole: its list scrolls, the table is never squeezed and cut
  const wasOpen = await js(`return !!document.querySelector('#plan .plan-detail')`);
  if (!wasOpen) await click('#plan .plan-head');
  await until('the plan open', `!!document.querySelector('#plan .plan-detail table')`);
  // T037: the plan box scrolls with no visible bar (thin bars only on the chat, a file, the diff and the notepad)
  assert.deepEqual(await js(`const d = document.querySelector('#plan .plan-detail'), c = getComputedStyle(d); return [c.scrollbarWidth, d.offsetWidth - d.clientWidth]`), ['none', 0], 'no bar on the plan box');
  assert.deepEqual(await js(`const t = document.querySelector('#plan .plan-detail table'); return t.scrollHeight <= t.clientHeight + 1`), true, 'the plan\'s table shows all its rows');
  await shot('t024-plan-open');
  if (!wasOpen) await click('#plan .plan-head');
});

// ---- T031 (tester-ui-checks as builder): the side bar in three tabs ----
step('the side bar is three tabs, Work, Code and Notes, each an icon and a word: a tab shows its own groups only, switching moves nothing else, Work has a dot while a session works, Changes shows 7 files then "Show all", and the tab is kept for the task', async () => {
  if (await js(`return document.querySelector('#side-tabs').hidden`)) return console.log('     skipped: the side bar tabs are off (SIDE_TABS_ON in app.js)');
  assert.deepEqual(await js(`return [...document.querySelectorAll('#side-tabs [data-tab]')].map((b) => [b.dataset.tab, b.textContent.trim(), !!b.querySelector('svg')])`),
    [['work', 'Work', true], ['code', 'Code', true], ['notes', 'Notes', true]]);
  const shownGroups = () => js(`return [...document.querySelectorAll('#side-scroll .group')].filter((g) => g.getClientRects().length).map((g) => g.dataset.group)`);
  const fixed = ['#main', '#side-tabs', '#settings-open', '.group[data-group="tasks"]'];
  const before = await boxes(fixed);
  for (const [tab, own] of [['code', ['changes', 'files']], ['notes', ['secrets', 'pad']], ['work', ['steps', 'team']]]) {
    await openTab(tab);
    const got = await shownGroups();
    assert.ok(got.length && got.every((g) => own.includes(g)), `the ${tab} tab shows only its groups: ${got}`);
    assert.deepEqual(await boxes(fixed), before, `opening ${tab} moves nothing outside the side bar's list; Tasks and Settings stay at the bottom`);
    await shot(`t031-tab-${tab}`);
  }
  assert.ok(!/Where the task is|What changed, and the files/.test(await text('#side')), 'no description lines');
  // Work's dot: someone at work
  states({ coordinator: 'working' });
  await until('the Work tab\'s dot', `!document.querySelector('#side-tabs .tab-dot').hidden`, 10000);
  // Changes: the first 7 files, then "Show all N"
  const extra = Array.from({ length: 8 }, (_, i) => path.join(fx.repo, 'app', `extra-${i}.js`));
  for (const f of extra) fs.writeFileSync(f, 'export {};\n');
  try {
    await openTab('code');
    await until('Show all 10', `document.querySelector('#grp-changes .show-all')?.textContent === 'Show all 10'`, 15000);
    assert.equal(await js(`return document.querySelectorAll('#grp-changes .row.file').length`), 7);
    await shot('t031-changes-first-7');
    await click('#grp-changes .show-all');
    await until('all 10 files', `document.querySelectorAll('#grp-changes .row.file').length === 10 && !document.querySelector('#grp-changes .show-all')`);
  } finally { for (const f of extra) fs.rmSync(f, { force: true }); }
  // kept for the task: after a reload the window opens on the tab it was on
  await js(`location.reload()`);
  await until('the window back, on Code', `document.querySelector('#side-tabs [data-tab="code"]')?.classList.contains('on')`, 15000);
  await openTab('work');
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
