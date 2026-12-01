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
const { execFileSync, spawnSync } = require('node:child_process');
const { app, clipboard } = require('electron');
const { makeFixture } = require('./fixture');
const { driver, firstWindow, sleep, drawnRgb } = require('./drive');

const fx = makeFixture();
Object.assign(process.env, { HC: fx.fakeHc, FAKE_HC_DIR: fx.hcDir, CLAUDE_GROUP_PROJECTS: fx.projects, GNUPGHOME: fx.gnupg,
  AI_SLOTH_USER_DATA: path.join(fx.root, 'user-data'),
  CLAUDE_GROUP_CONFIG: path.join(fx.root, 'config.json'),  // the user's own settings never reach the test: none here means the defaults
  INIT_WORKTREE_CONFIG: path.join(fx.root, 'no-init-worktree'),  // nor init_worktree's presets: none to import
  AI_SLOTH_CLAUDE_HOME: path.join(fx.root, 'claude-home'),  // what this computer's Claude has installed: one tool
  // the desktop keyring is a file of the test's own (test/fake_keyring.py): the user's real keyring is never read or written
  PYTHON_KEYRING_BACKEND: 'fake_keyring.Keyring', FAKE_KEYRING_FILE: path.join(fx.root, 'keyring.json'),
  PYTHONPATH: [__dirname, process.env.PYTHONPATH].filter(Boolean).join(path.delimiter),
  // the engine's model checks (rule notes on a card, deviation checks) reach a stand-in, never opus or sonnet: it logs
  // the model it was asked for and answers "match" with nothing found
  CLAUDE_GROUP_CHECK_CMD: path.join(fx.root, 'model-stub'), MODEL_STUB_LOG: path.join(fx.root, 'model-stub.log') });
fs.writeFileSync(process.env.CLAUDE_GROUP_CHECK_CMD, '#!/bin/sh\ncat > /dev/null\necho "$3" >> "$MODEL_STUB_LOG"\necho \'{"verdict": "match", "items": []}\'\n', { mode: 0o755 });
const keyringHolds =() => { try { return JSON.parse(fs.readFileSync(process.env.FAKE_KEYRING_FILE, 'utf8')); } catch { return {}; } };
// one skill in the skills folder ai_sloth sessions load, beside the settings file (skill/scripts/skills.py), as
// plugin/skills/skill: ponytail:ponytail
fs.mkdirSync(path.join(fx.root, 'skills', 'ponytail', 'skills', 'ponytail'), { recursive: true });
fs.writeFileSync(path.join(fx.root, 'skills', 'ponytail', 'skills', 'ponytail', 'SKILL.md'), '---\nname: ponytail\n---\n');
fs.mkdirSync(path.join(fx.root, 'claude-home'), { recursive: true });
fs.writeFileSync(path.join(fx.root, 'claude-home', '.claude.json'), JSON.stringify({ mcpServers: { 'agent-smith': {} } }));
process.argv.push(`--group=${fx.g}`);
const { windows } = require('../main.js');

const SHOTS = process.env.E2E_SHOTS || path.join(__dirname, 'shots');  // E2E_SHOTS: a shots folder of its own, for a run beside another
const SETTLE = 800;  // a little over the window's own wait before a fresh question card or plan takes an answer
const RULE = '─'.repeat(60);
let wc, js, until, text, click, type, key, shot;
const lastCall = () => fx.calls().at(-1);
const screen = (role, lines) => fs.writeFileSync(path.join(fx.hcDir, `${fx.issue}-${role}.screen`), lines);
const states = (change) => fs.writeFileSync(path.join(fx.hcDir, 'states.json'), JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(fx.hcDir, 'states.json'))), ...change }));
const call = (cmd, args) => js(`return window.sloth.call(${JSON.stringify(cmd)}, ${JSON.stringify(args)})`);
// A stand-in session's tool call through the session's own tool server (notepad_mcp.py), as Claude Code makes it.
const SKILL_SCRIPTS = path.join(process.env.CLAUDE_GROUP_SKILL || path.join(__dirname, '../../skill'), 'scripts');
function tool(role, name, args) {
  const msgs = [{ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
    { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name, arguments: args } }].map((m) => JSON.stringify(m)).join('\n') + '\n';
  const out = spawnSync('python3', [path.join(SKILL_SCRIPTS, 'notepad_mcp.py'), path.join(SKILL_SCRIPTS, 'group.sh'), fx.issue, role],
    { input: msgs, env: { ...process.env, SHARED_SPACE_ROOT: fx.root }, encoding: 'utf8', timeout: 30000 });
  const res = JSON.parse(out.stdout.trim().split('\n')[1]).result;
  return { error: res.isError, text: res.content[0].text };
}
// A button on a comment's card in an editor, by its words without its icon's name; the last match is the composer's own.
const commentCard = (id) => `.monaco-editor .cm-card[data-comment="${id}"]`;
const buttonWords = `(b) => b.textContent.replace(b.querySelector('.icon')?.textContent || '', '')`;
const pressOnComment = (id, label) => js(`[...document.querySelectorAll('${commentCard(id)} button')].filter((b) => (${buttonWords})(b) === ${JSON.stringify(label)}).at(-1).click()`);
// An approval card as the coordinator issues one (group.sh card): checked and saved by cards.py, then named in the inbox.
const CARDS_PY = path.join(process.env.CLAUDE_GROUP_SKILL || path.join(__dirname, '../../skill'), 'scripts/cards.py');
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

// The side bar shows one part at a time, picked in the activity strip (Work, Code, Search, Source Control, Notes): a step
// that reads a group opens its part first. A click on the part already shown would fold the side bar, so it is not clicked.
async function openTab(name) {
  const b = `document.querySelector('#activity [data-id="${name}"]')`;
  await until('the task read', '!!S.st');  // the rail lights a part at once, but the side bar is drawn from the task's state
  if (!(await js(`return ${b}.getAttribute('aria-current') === 'page' && !document.querySelector('#app').classList.contains('side-hidden')`))) await click(`#activity [data-id="${name}"]`);
  await until(`the ${name} part`, `${b}.getAttribute('aria-current') === 'page' && !document.querySelector('#app').classList.contains('side-hidden')`);
}
// The diff editor (Monaco) of the change on screen, and a line of it on screen: [x of the glyph margin, y of the line's
// middle, x inside its text]. before: the side before the change.
const DIFF = 'D.diff';  // the window's one diff editor (docs.js)
// An editor's end mark, its text scrolled to the end: [its words, its gap under the last line, inside the editor, selectable,
// the highest line number shown, the line count]
const endMark = (ed) => js(`const ed = ${ed}; ed.setScrollTop(ed.getScrollHeight()); await new Promise((r) => setTimeout(r, 300));
  const box = ed.getDomNode().getBoundingClientRect(), m = ed.getDomNode().querySelector('.end-mark'), r = m.getBoundingClientRect(), n = ed.getModel().getLineCount(), last = ed.getScrolledVisiblePosition({ lineNumber: n, column: 1 });
  return [m.textContent, Math.round(m.parentElement.getBoundingClientRect().top - box.top - last.top - last.height), r.bottom <= box.bottom && r.top >= box.top, getComputedStyle(m).userSelect,
    Math.max(...[...ed.getDomNode().querySelectorAll('.margin .line-numbers')].map((x) => Number(x.textContent) || 0)), n]`);
const diffEd = (before) => `${DIFF}?.${before ? 'getOriginalEditor' : 'getModifiedEditor'}()`;
// an action of the focused group (docs.js ACTIONS): Split and the tab list on the strip; a change's Submit review
// ('review', at the page's bottom centre once a comment exists) and its view toggle ('diff-view', pressed while side by side)
const ACT = (id) => `.egroup.focus [data-action="${id}"]`;
const SUBMIT = ACT('review');
// Settings' Save: it floats at the page's bottom right only while something is not saved
const SAVE = '.egroup.focus [data-action="settings-save"]';
const sideBySide = (on) => `document.querySelector('${ACT('diff-view')} .icon')?.textContent === '${on ? 'vertical_split' : 'view_agenda'}'`;
// the focused group's breadcrumbs, joined as a path
const CRUMBS = `[...document.querySelectorAll('.egroup.focus .crumbs .crumb')].map((c) => c.textContent).join('/')`;
const linePlace = (n, before = false) => js(`const ed = ${diffEd(before)}; ed.revealLine(${n}); await new Promise((r) => requestAnimationFrame(r)); const p = ed.getScrolledVisiblePosition({ lineNumber: ${n}, column: 1 }), b = ed.getDomNode().getBoundingClientRect(), L = ed.getLayoutInfo();
  return [Math.round(b.left + L.glyphMarginLeft + L.glyphMarginWidth / 2), Math.round(b.top + p.top + p.height / 2), Math.round(b.left + L.contentLeft + 40)]`);
const mouseClick = (x, y, clickCount = 1) => { wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount }); wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount }); };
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
// The one way back to anything is its tab: the page itself (its header) has no back button and nothing at its right
// end closes it, the window has no "Back to chat", and the chat's chip heads a strip.
async function noBackButton(page) {
  const got = await js(`const p = document.querySelector(${JSON.stringify(page)}), chat = document.querySelector('.egroup [data-key="chat"]');
    return [!!p && p.getClientRects().length > 0, !p?.querySelector('.back, [aria-label="Back to the chat"], [data-page="back"], .head-tools [aria-label="Close"]'), document.querySelector('#back-chat'),
      chat?.querySelector('[data-part=label]').textContent, !!chat && chat.getClientRects().length > 0]`);
  assert.deepEqual(got, [true, true, null, 'Chat', true], `${page}: no back in the page, no "Back to chat"; the Chat chip is the way back`);
}
const CHAT_TAB = '.egroup [data-key="chat"]';
// A session's page is an editor tab in the group it opens in: hidden, the chat is all there is again, with its own message box.
const PANEL_SHUT = `document.querySelector('#panel').hidden && document.querySelector('#view-chat').getClientRects().length > 0 && !document.querySelector('#composer').hidden && !document.querySelector('.egroup [data-key^="session:"], .egroup [data-key^="smith:"]')`;
const SESSION_X = '.egroup [data-key^="session:"][aria-selected="true"] button, .egroup [data-key^="smith:"][aria-selected="true"] button';
const rowWords = (sel) => `[...document.querySelectorAll('${sel} .tree-row')].map((r) => { const c = r.cloneNode(true); c.querySelectorAll('.icon, .ft-chip').forEach((i) => i.remove()); return c.textContent; }).join(' / ')`;
const typeTo = (sel, line) => js(`const m = document.querySelector(${JSON.stringify(sel)}); m.focus(); m.value = ${JSON.stringify(line)}`);  // type() is the chat's box only
// Settings, the way a user gets there: the gear at the activity strip's foot
const openSettings = () => click('#settings-open');
// A dropdown, the way a user picks: a click opens its menu (the newest one; a closed one fades out), a click on the row picks
const lastMenu = `[...document.querySelectorAll('[role=menu]')].at(-1)`;
const menuWords = `[...${lastMenu}.querySelectorAll('[role^=menuitem]')].map((r) => r.querySelector('.flex-1').textContent + (r.getAttribute('aria-checked') === 'true' ? '*' : ''))`;
// the Tasks box makes its preset dropdown anew each time it opens, once the presets are read: wait for the new one
const markPreset = () => js(`window.__stalePreset = document.querySelector('#task-preset')`);
const freshPreset = `(() => { const p = document.querySelector('#task-preset[aria-haspopup=menu]'); return !!p && p !== window.__stalePreset; })()`;
// The row of the menu this very field has open (not a closing menu of another field); a repaint of the page between
// opening the menu and the pick closes the menu: then it opens again.
async function choose(sel, value) {
  const row = `(() => { const f = document.querySelector(${JSON.stringify(sel)}), at = '[data-value=${JSON.stringify(String(value))}]';
    if (!f?.hasAttribute('aria-haspopup')) return ${lastMenu}?.querySelector(at);  // a plain button that opens a menu
    if (f.getAttribute('aria-expanded') !== 'true') return null;
    return [...document.querySelectorAll('[role=menu]')].filter((m) => m.getAttribute('aria-label') === f.getAttribute('aria-label')).at(-1)?.querySelector(at); })()`;
  for (let tries = 3; tries > 0; tries--) {
    if (!await js(`return !!${row}`)) await click(sel);
    if (!await until(`${sel}'s menu offers ${value}`, `!!${row}`, 4000).then(() => true, () => tries === 1 && Promise.reject(new Error(`${sel}'s menu never offered ${value}`)))) continue;
    if (await js(`const r = ${row}; if (r) r.click(); return !!r`)) return;
  }
  throw new Error(`${sel}: could not pick ${value}`);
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
  const appName = /^[a-z][a-z0-9_]{0,31}$/.test(process.env.AI_SLOTH_APP_NAME || '') ? process.env.AI_SLOTH_APP_NAME : 'ai_sloth';  // a test run's own name
  assert.equal(await js(`return document.title`), `${appName} · e2e`);
  // the title bar names the task once, in its command center: the folder it works in, its issue, its title
  await until('the command center names the task', `document.querySelector('#issue-key').textContent === 'PLA-9999'`);
  assert.equal(await js(`return [...document.querySelectorAll('#command-center > span:not(.icon)')].map((s) => s.textContent).join('')`), 'work·PLA-9999·Reminder emails name the wrong technician');
  assert.match(await js(`return document.querySelector('#command-center').title`), /^Task e2e: Reminder emails name the wrong technician\nWorks in .*\/sloth-test-[^/]+\/work\n/, 'the whole folder and the task\'s id are in its tooltip');
  assert.equal(await text('#task'), 'Reminder emails name the wrong technician');
  assert.equal(await text('#folder'), 'work', 'the folder the session works in shows');
  assert.equal(await text('#brand'), appName, 'the icon, then the app\'s name');
  await until('the bell counts the question and the builder at a prompt', `document.querySelector('#bell').getAttribute('aria-label').startsWith('2 wait for you: Q2') && document.querySelector('#bell .count').textContent === '2'`);
  assert.deepEqual(await js(`const c = document.querySelector('#step-chip'); return [c.textContent, getComputedStyle(c).display !== 'none', c.closest('#statusbar') !== null, c.previousElementSibling.textContent, c.previousElementSibling.previousElementSibling.id]`), ['Build', true, true, 'work', 'mode-chip'], 'the step right after the folder, no "/" between');
  assert.match(await text('#alerts'), /The builder waits for your answer\./);
  assert.deepEqual(await js(`const c = document.querySelector('#alerts > button').getBoundingClientRect(), chat = document.querySelector('#chat').getBoundingClientRect(), box = document.querySelector('#composer').getBoundingClientRect();
    return [c.top >= chat.bottom - 1, c.bottom <= box.top + 1]`), [true, true], 'the chip has its own row just above the message box, over none of the chat\'s text');
  // no session line at the top (who works is in the side bar); the chat still says an answer is on its way
  // no plan bar over the chat: the plan in force is its own message, drawn as the stage card
  assert.deepEqual(await js(`return [document.querySelector('#plan'), document.querySelector('#now')]`), [null, null], 'no plan bar and no floating "now" line: the status bar says what each session is on');
  await until('the plan\'s stage card', `document.querySelector('#items .plan-item [aria-label="Stages"]')?.nextElementSibling.textContent === '0 of 3 done'`);
  assert.equal(await text('#items .plan-item h3'), 'Build');
  assert.deepEqual(await js(`return [getComputedStyle(document.querySelector('#working .dots i')).animationName, getComputedStyle(document.querySelector('#working')).visibility, document.querySelector('#working-text').textContent]`),
    ['dot', 'visible', 'The coordinator is working']);
  assert.ok(await js(`const i = document.querySelector('#brand image'), img = new Image(); img.src = i.href.baseVal; await img.decode();
    return img.naturalWidth > 0 && i.getAttribute('clip-path') === 'url(#brand-gem)'`), 'the app icon shows in the window\'s top bar, clipped to M3\'s Gem');
  // the page owns the top bar and draws the window's own minimise, maximise and close at its right end
  assert.deepEqual(await js(`return [...document.querySelectorAll('#win-ctl [data-win]')].map((b) => [b.dataset.win, b.getAttribute('aria-label'), b.querySelector('svg path, svg rect')?.tagName, b.getBoundingClientRect().right <= innerWidth])`),
    [['min', 'Minimise', 'path', true], ['max', 'Maximise or restore', 'rect', true], ['close', 'Close', 'path', true]], 'drawn as one set (their sizes: the centre line step)');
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
  // plain text with no dot; a question still waiting has the Question badge, an answered one none
  const look = (i) => js(`const h = document.querySelectorAll('#items .head')[${i}], b = h.querySelector('[data-role]'); return [getComputedStyle(h.querySelector('.dot')).display, b.textContent, getComputedStyle(b).display, b.dataset.role]`);
  assert.deepEqual(await look(3), ['none', 'Question 2', 'inline-flex', 'fail']);
  assert.deepEqual(await look(1), ['none', '', 'none', 'fail']);
  assert.deepEqual(await js(`const b = document.querySelectorAll('#items .item.note .note-body')[3]; return [[...b.querySelectorAll('h4')].map((x) => x.textContent), getComputedStyle(b.querySelector('ul')).listStyleType, !!b.querySelector('.table-scroll.rounded-medium table')]`),
    [['What happened:', 'What I need from you:'], 'none', true], 'a question\'s two labels (E22), no bullet marks, the table is the Material inline table');
  // the waiting question's top line has no coloured band, and its answer form sits in its own message, once
  assert.equal(await js(`return getComputedStyle(document.querySelectorAll('#items .head')[3]).backgroundColor`), 'rgba(0, 0, 0, 0)');
  assert.equal(await js(`return document.querySelector('#items [data-href="https://example.com/run/42"]')?.textContent`), 'https://example.com/run/42');
  assert.equal(await js(`return [...document.querySelectorAll('#items .you .bubble')].map((b) => b.textContent).join('|')`), 'yes|what does shared name lookup mean?');
  assert.deepEqual(await js(`return [document.querySelectorAll('#items .answer-form').length, document.querySelector('#items .answer-form').dataset.q, document.querySelector('#items .answer-form .answer-label').textContent]`), [1, '2', 'Your answer']);
  await shot('1-chat');
  // one right edge for the page: the messages and the message box end on it
  const [items, box] = await boxes(['#items', '#box']);
  near(items[2], box[2], 2, 'messages and message box right edges');
  assert.deepEqual(await js(`const b = document.querySelector('#bell'); return [b.parentElement.id, b === b.parentElement.lastElementChild]`), ['title-tools', true]);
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

step('the plan in force is the stage card in the chat: each change says how far it got, and why in its tooltip', async () => {
  const card = '#items .plan-item';
  assert.equal(await text(`${card} h3 + [data-role]`), 'Plan v1');
  assert.deepEqual(await js(`return [...document.querySelectorAll('${card} li[data-state]')].map((li) => [li.dataset.state, li.querySelector('[data-role]').textContent])`), [['now', 'Testing'], ['next', 'Next'], ['next', 'Next']]);
  assert.equal(await js(`return document.querySelector('${card} li[data-state]').title`), 'The saved copy goes stale on reassignment');
  assert.equal(await js(`return document.querySelectorAll('${card} [aria-hidden] > span.bg-primary').length`), 1, 'one dash per change, the one at work in primary');
  await js(`document.querySelector('${card}').scrollIntoView()`);
  await shot('2-plan-open');
});

step('the plan\'s progress follows the sessions at work: a working session handed "TEST Point 1" shows that row testing, whatever the files say', async () => {
  // the stand-in team, changed in the page for one paint: only `role` works, handed `asked`; the files say every row is done
  const rowsSay = (role, asked, working = true) => js(`
    const keep = [S.team, S.st.plan.steps];
    S.team = { ...S.team, team: Object.fromEntries(Object.entries(S.team.team).map(([r, m]) => [r, r === ${JSON.stringify(role)}
      ? { ...m, state: ${working} ? 'working' : 'idle', asked: ['2026-01-01T00:00:00Z', ${JSON.stringify(asked)}] } : { ...m, state: 'idle', asked: null }])) };
    S.st.plan.steps = S.st.plan.rows.map((_, i) => ({ step: 'done', latest: '', point: i + 1 }));
    paintPlan();
    const out = [...document.querySelectorAll('#items .plan-item li[data-state]')].map((li) => [...li.querySelectorAll('[data-role], [role=img]')].map((x) => (x.dataset.role ? x.textContent : x.getAttribute('aria-label'))).join(' · '));
    [S.team, S.st.plan.steps] = keep;
    paintPlan();
    return out;`);
  assert.deepEqual(await rowsSay('tester', 'TEST Point 1 (reminder names)'), ['Testing · tester', 'Done', 'Done']);
  assert.deepEqual(await rowsSay('builder', 'FIX Point 2'), ['Done', 'Building · builder', 'Done']);
  assert.deepEqual(await rowsSay('builder', 'BUILD Point 3 (crew emails)'), ['Done', 'Done', 'Building · builder']);
  assert.deepEqual(await rowsSay('coordinator', 'REPLAN Point 1'), ['Planning · coordinator', 'Done', 'Done']);
  assert.deepEqual(await rowsSay('tester', 'TEST Point 1', false), ['Done', 'Done', 'Done'], 'a session that is not working moves nothing');
  assert.equal(await js(`return document.querySelector('#items .plan-item li[data-state]').dataset.state`), 'now', 'the plan is back as it was');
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
  await until('selected text is copied, with nothing popping up', `!document.querySelector('#snackbar') && !document.querySelector('#status').textContent.includes('Copied')`);
  for (let i = 0; i < 40 && (await clipboard.readText()) !== 'The server is up'; i++) await new Promise((r) => setTimeout(r, 50));  // the copy goes through the app: wait for it, so it cannot land on a later step's paste
  assert.equal(await clipboard.readText(), 'The server is up', 'the selection is on the clipboard');
  await js(`getSelection().removeAllRanges()`);
  // the message box never moves when the line under it changes, however long that line is
  assert.ok(await js(`const top = () => document.querySelector('#box').getBoundingClientRect().top, a = top(); status('Not sent. ' + 'a long reason that would wrap onto a second line '.repeat(8), 'bad'); const b = top(); status(''); const c = top(); return a === b && b === c && document.querySelector('#status').title === ''`), 'the box stays put while the line under it shows and clears');
  assert.ok(await js(`const top = () => document.querySelector('#box').getBoundingClientRect().top, a = top(); status('✓ Copied.', 'ok'); const t = document.querySelector('#status'), r = t.getBoundingClientRect(); return t.parentElement.id === 'statusbar' && r.width > 0 && t.textContent === '✓ Copied.' && !document.querySelector('#snackbar') && top() === a`), 'what an action answered is said in the status bar, with no toast; nothing moves');
  // a line with an action: its button in the status bar does it and clears the line
  assert.deepEqual(await js(`let did = 0; status('✓ Saved.', 'ok', { action: 'Open', onAction: () => { did++; } }); const b = document.querySelector('#status button'); const r = b.getBoundingClientRect(), at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); at.click(); return [b.textContent, at === b, did, document.querySelector('#status').textContent]`), ['Open', true, 1, ''], 'its action is clickable in the status bar');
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

step('the side bar: steps, Source Control\'s changes as a tree with their status letters, the team', async () => {
  key('b', ['control']);
  await until('side bar shown', `!document.querySelector('#app').classList.contains('side-hidden')`);
  await openTab('scm');
  await until('changes listed', `document.querySelectorAll('#grp-changes .scm-file').length === 2`);
  assert.deepEqual(await js(`return [${rowWords('#grp-repos')}, document.querySelector('.group[data-group="changes"] .fold-count').textContent, ${rowWords('#grp-changes')}]`),
    [`${path.basename(fx.repo)}…/${path.basename(path.dirname(fx.repo))}master*`, '2', 'app / names.jsU / reminders.jsM'], 'Repositories: the repository with its branch, marked as changed; Changes with its count: a folder, the files with their letters');
  assert.deepEqual(await js(`return [...document.querySelectorAll('#grp-changes .scm-file')].map((r) => [r.title, r.dataset.letter, getComputedStyle(r.querySelector('.scm-letter')).color])`),
    [['app/names.js · Untracked', 'U', 'oklch(0.907 0.0793209 211.699)'], ['app/reminders.js · Modified', 'M', 'rgb(255, 218, 214)']], 'each letter in a round badge, M red and U teal as E13 draws them, its word in the tooltip');
  assert.equal(await js(`return document.querySelector('#activity [data-badge=\"scm\"]').textContent`), '2', 'the Source Control icon counts the changes');
  assert.deepEqual(await js(`const b = document.querySelector('#activity [data-badge="scm"] [role=status]').getBoundingClientRect(), i = document.querySelector('#activity [data-id="scm"] .icon').getBoundingClientRect();
    const sizes = [...document.querySelectorAll('#grp-changes .scm-letter, .group[data-group="changes"] [role=status]')].map((x) => Math.round(x.getBoundingClientRect().height));
    return [Math.round(b.height), b.left > i.left + i.width / 2 - 1 && b.left < i.right, b.top < i.top && b.bottom > i.top, getComputedStyle(document.querySelector('#activity [data-badge="scm"] [role=status]')).fontWeight, [...new Set(sizes)]]`),
  [16, true, true, '500', [16]], 'M3\'s small count badge: 16px high, on the icon\'s top-right corner; the rows\' counts and letters the same 16px');
  assert.deepEqual(await js(`return [document.querySelector('#side-name').textContent, [...document.querySelectorAll('#side .group:not(.off, .tab-off) .fold-name')].map((n) => n.textContent)]`), ['Source Control', ['Repositories', 'Changes']], 'Source Control named once, by the side bar\'s title (E13); its sections Repositories, Changes and Graph, as VS Code\'s');
  // a group's sum shows only while it is folded; open, its title's tooltip still says it (Changes: its files)
  const sum = () => js(`const f = document.querySelector('.group[data-group="changes"] .fold'); return [getComputedStyle(f.querySelector('.fold-sum')).display !== 'none', f.title]`);
  const said = await js(`return document.querySelector('.group[data-group="changes"] .fold-sum').textContent`);
  assert.match(said, /^\d+ changed files?$/, 'Changes sums its files');
  assert.deepEqual(await sum(), [false, said], 'open: no sum beside the title');
  await click('.group[data-group="changes"] .fold');
  await until('folded', `document.querySelector('.group[data-group="changes"]').classList.contains('is-folded')`);
  assert.deepEqual(await sum(), [true, said], 'folded: the sum shows');
  await click('.group[data-group="changes"] .fold');
  await until('open again', `!document.querySelector('.group[data-group="changes"]').classList.contains('is-folded')`);
  assert.deepEqual(await js(`return [...document.querySelectorAll('.group[data-group] .fold-sum')].filter((x) => x.textContent && !x.classList.contains('when-folded')).map((x) => x.textContent)`), [], 'every group\'s sum is for folded groups only');
  assert.deepEqual(await js(`return [...document.querySelectorAll('#grp-changes [aria-expanded] > .tree-twisty')].map((a) => getComputedStyle(a, '::before').content)`), ['"chevron_right"'], 'the folder folds');
  // a folder row folds: its files go and its chevron turns back; a second click brings them back
  await click('#grp-changes .scm-dir-row');
  await until('the folder folded', `!document.querySelector('#grp-changes .scm-file') && document.querySelector('#grp-changes .scm-dir-row').getAttribute('aria-expanded') === 'false'`);
  await click('#grp-changes .scm-dir-row');
  await until('the folder open again', `document.querySelectorAll('#grp-changes .scm-file').length === 2 && document.querySelector('#grp-changes .scm-dir-row').getAttribute('aria-expanded') === 'true'`);
  // what is clicked is at least 24 pixels each way (Notes holds the Secrets and Notepad +, Work the team's)
  const small = (sels) => js(`return [...document.querySelectorAll('${sels}')].filter((b) => { const r = b.getBoundingClientRect(); return r.width < 24 || r.height < 24; }).map((b) => b.id || b.className)`);
  await openTab('notes');
  assert.deepEqual(await small('#secret-add, #pad-add'), []);
  await openTab('chat');  // the team is in Chats, under the steps
  await until('the team as it is now (the screen the step before put back is read on the next poll)', `/●coordinator.*●builder.*○tester/s.test(document.querySelector('.group[data-group="team"]').textContent)`);
  // a running session reads green, an idle one grey, one that asks amber: never the same look
  const colour = (role) => js(`return ${drawnRgb}(getComputedStyle(document.querySelector('#grp-team .card[data-role="${role}"] .dot-only')).color)`);
  assert.deepEqual(await small('#team-add, #side-toggle, #panel-toggle, #command-center, #attach, #grp-team .twist:not(.none)'), []);
  assert.deepEqual([await colour('coordinator'), await colour('builder'), await colour('tester')], ['rgb(82, 223, 154)', 'rgb(224, 199, 20)', 'rgb(191, 200, 203)']);
  // only a member with agents of its own under it has an arrow (here each: the preset gives every session Agent Smith);
  // it folds those, never the line that says what the member is doing
  assert.deepEqual(await js(`return [...document.querySelectorAll('#grp-team button.twist')].map((b) => b.dataset.twist)`), ['coordinator', 'builder', 'tester']);
  const kids = () => js(`return getComputedStyle(document.querySelector('#grp-team .member .member-kids')).display`);
  await click('#grp-team .twist[data-twist="coordinator"]');
  assert.equal(await kids(), 'none');
  await click('#grp-team .twist[data-twist="coordinator"]');
  assert.equal(await kids(), 'block');
  // a member shows its state and nothing else; what it is doing is in its own view
  assert.equal(await js(`return document.querySelectorAll('#grp-team .member')[2].textContent`), '○testeragent-smith');
  assert.deepEqual(await js(`return [...document.querySelectorAll('#grp-team .member-line .dot-only')].map((d) => [d.title, d.className.match(/s-\\w+/)[0]])`), [['running', 's-working'], ['asks you', 's-waiting'], ['idle', 's-idle']], 'each state is a coloured dot; its word is the tooltip');
  assert.deepEqual(await js(`const r = document.querySelector('#grp-steps [aria-current=step] > button'); return [r.children[0].textContent, r.children[1].textContent]`), ['3', 'Build'], 'the step now: its number and name');
  assert.match(await js(`return document.querySelector('#grp-steps [aria-current=step] > button').title`), /^The step now/, '"now" is in the tooltip');
  await shot('5-side-bar');
});

step('a changed file opens its diff, side by side by default or one column; a click on a step goes back to the chat', async () => {
  assert.deepEqual(await js(`return [...document.querySelectorAll('.egroup [role=tab]')].map((t) => [t.querySelector('[data-part=label]').textContent, t.classList.contains('on'), getComputedStyle(t.querySelector('[data-part=close]')).opacity])`), [['Chat', true, '1']], 'the chat\'s tab heads the strip, alone at first, with its × as any tab: the Chat sidebar tab opens it again');
  assert.deepEqual(await js(`const t = document.querySelector('.egroup [data-key="chat"]'), s = getComputedStyle(t); return [t.getBoundingClientRect().height, s.paddingLeft, s.paddingRight, !!t.closest('.egroup').querySelector('.crumbs:not(:empty)')?.getClientRects().length]`),
    [28, '12px', '4px', false], 'it is an active editor tab: 28px, its × at its right end, and no breadcrumbs row (the chat has no path)');
  const [bellOnChat] = await boxes(['#bell']);
  await js(`[...document.querySelectorAll('#grp-changes .scm-file')].find((f) => f.dataset.path === 'app/reminders.js').click()`);
  // VS Code's diff editor, side by side at first: 3 lines added and 2 taken out, in its own two editors
  await until('the diff editor, side by side at first', `typeof monaco !== 'undefined' && ${DIFF}?.getLineChanges()?.length === 2 && document.querySelector('#diff-body .monaco-diff-editor').classList.contains('side-by-side') && ${sideBySide(true)}`, 15000);
  await noBackButton('#view-diff');
  // the change ends with room and a quiet "No more changes" under its last line, outside the text
  const [said, gap, inside, select] = await endMark(`${DIFF}.getModifiedEditor()`);
  assert.deepEqual([said, gap, inside, select], ['done_allNo more changes', 0, true, 'none'], 'the end mark right under the last line, in view, not selectable');
  await shot('notes-no-more-changes');
  await js(`${DIFF}.getModifiedEditor().setScrollTop(0)`);
  assert.deepEqual((await boxes(['#bell']))[0], bellOnChat, 'another tab showing moves not the bell');
  // no header row: Split and the tab list on the strip; the view toggle floats on the page, Submit review not yet (no comment)
  assert.equal(await js(`return !!document.querySelector('#view-diff > .view-head')?.getClientRects().length`), false, 'no header over the change');
  assert.deepEqual(await js(`return [...document.querySelectorAll('.egroup.focus [data-action]')].map((b) => [b.dataset.action, b.textContent, !!b.closest('.tab-bar')])`),
    [['split', '', true], ['tabs', '', true], ['new-terminal', '', true], ['diff-review', 'rate_review', false], ['diff-view', 'vertical_split', false]], 'the strip holds Split, the tab list and New terminal only; the toggle shows side by side\'s icon');
  // the change's tab says the file and where its change is (the working tree); opened by one click in the tree, it is a preview tab (italic)
  assert.deepEqual(await js(`return [...document.querySelectorAll('.doc-tab:not([data-tab-kind="chat"])')].map((t) => [t.querySelector('[data-part=label]').textContent, t.querySelector('[data-part=note]').textContent, t.classList.contains('on'), getComputedStyle(t.querySelector('[data-part=label]')).fontStyle])`), [['reminders.js', 'Working Tree', true, 'italic']]);
  await click(ACT('diff-view'));
  await until('one column', `!document.querySelector('#diff-body .monaco-diff-editor').classList.contains('side-by-side') && ${sideBySide(false)}`);
  assert.equal(await js(`return ${CRUMBS}`), 'app/reminders.js', 'its path inside the task\'s folder is the breadcrumbs');
  assert.equal(await text('#statusbar #sb-file-facts'), '+3 −2', 'its count is the status bar\'s');
  assert.equal(await js(`return ${DIFF}.getLineChanges().map((c) => (c.modifiedEndLineNumber - c.modifiedStartLineNumber + 1) + '/' + (c.originalEndLineNumber - c.originalStartLineNumber + 1)).join(' ')`), '2/1 1/1', 'lines 2-3 replace line 2, line 5 replaces line 4');
  // coloured as VS Code's One Dark Pro colours JavaScript: a keyword purple, a called name blue, a string green
  await until('coloured (the editor colours a moment after it draws)', `JSON.stringify((() => { const c = (w) => [...document.querySelectorAll('#diff-body .editor.modified .view-line span span')].find((s) => s.textContent === w); return ['function', 'const', 'currentTechnicians', "'reminder'"].map((w) => c(w) && getComputedStyle(c(w)).color); })())
    === ${JSON.stringify(JSON.stringify(['rgb(198, 120, 221)', 'rgb(198, 120, 221)', 'rgb(97, 175, 239)', 'rgb(152, 195, 121)']))}`);
  // the editor's text is the window's: JetBrains Mono at 13px
  assert.match(await js(`return getComputedStyle(document.querySelector('#diff-body .editor.modified .view-line')).fontFamily`), /^"JetBrains Mono"/);
  assert.equal(await js(`return document.querySelector('#grp-changes .scm-file.current')?.dataset.path`), 'app/reminders.js');
  // Ctrl+F on the change is the editor's own find
  await js(`${diffEd()}.focus()`);
  key('F', ['control']);
  await until('Ctrl+F opens the editor\'s find', `!!document.querySelector('#diff-body .find-widget.visible') && document.activeElement.closest('.find-widget') !== null`);
  await js(`const i = document.activeElement; i.value = 'techs'; i.dispatchEvent(new InputEvent('input', { bubbles: true }))`);
  await until('it finds the word', `/^1 of [2-9]$/.test(document.querySelector('#diff-body .find-widget .matchesCount')?.textContent)`);
  key('Escape');
  await until('Esc closes the find', `!document.querySelector('#diff-body .find-widget.visible') && !document.querySelector('#view-diff').hidden`);
  await shot('6-diff-one-column');
  const diffHead = [ACT('diff-view'), ACT('split'), ACT('tabs')];
  const one = await boxes(diffHead);
  await click(ACT('diff-view'));
  await until('side by side', `document.querySelector('#diff-body .monaco-diff-editor').classList.contains('side-by-side') && ${sideBySide(true)}`);
  assert.deepEqual(await boxes(diffHead), one, 'switching to side by side moves neither the toggle nor the strip\'s icons');
  // a long line wraps (no sideways scroll): it takes more than two rows of its editor
  const long = 'const reminder = ' + 'technician_follow_up_window '.repeat(30) + ';';
  const was = await js(`const m = ${diffEd()}.getModel(), old = m.getLineContent(2); m.applyEdits([{ range: new monaco.Range(2, 1, 2, old.length + 1), text: ${JSON.stringify(long)} }]); return old`);
  await sleep(300);
  assert.deepEqual(await js(`const ed = ${diffEd()}; return [ed.getTopForLineNumber(3) - ed.getTopForLineNumber(2) > 20 * 2, ed.getScrollWidth() <= ed.getLayoutInfo().width]`), [true, true], 'the long line wraps; nothing scrolls sideways');
  await js(`const m = ${diffEd()}.getModel(); m.applyEdits([{ range: new monaco.Range(2, 1, 2, m.getLineContent(2).length + 1), text: ${JSON.stringify(was)} }])`);
  await shot('7-diff-side-by-side');
  // a step that was reached is a button: Plan goes to the plan's message, the others go to their place in the chat; one not reached yet is not
  assert.deepEqual(await js(`return [...document.querySelectorAll('#grp-steps li > :first-child')].map((s) => s.tagName)`), ['BUTTON', 'BUTTON', 'BUTTON', 'DIV', 'DIV', 'DIV']);
  // from another page a step only brings the chat back; it opens only when clicked on the chat
  await click('#grp-steps [data-step="0"]');
  await until('the chat, with no step box opened', `document.querySelector('#view-chat').getClientRects().length > 0 && document.querySelector('#view-diff').hidden && !document.querySelector('#step-notes').childElementCount`);
  await click('#grp-steps [data-step="1"]');
  await until('the chat, at the plan\'s stage card', `document.querySelector('#items .plan-item').classList.contains('lit')`);
  await click('#grp-steps [data-step="0"]');
  await until('the start of the chat', `document.querySelector('#chat').scrollTop === 0`);
  // the step's own card: what was said during it, each line going to its message; "close" takes it away
  // in the plan's own box, folded to its head line; a click on the head opens its list, and folds it again
  await until('the step card, folded', `document.querySelector('#step-notes .plan-box .plan-head')?.textContent.includes('message') && document.querySelector('#step-notes .plan-head').getAttribute('aria-expanded') === 'false' && !document.querySelector('#step-notes .step-note')`);
  assert.equal(await js(`return document.querySelector('#step-notes .plan-box').classList.contains('approved')`), true, 'green like the agreed plan');
  await shot('7b-step-card-folded');
  await click('#step-notes .plan-head');
  await until('the step card, opened', `document.querySelector('#step-notes .plan-head').getAttribute('aria-expanded') === 'true' && document.querySelectorAll('#step-notes .step-note').length > 0`);
  // the step box scrolls inside and never covers the chat or the message box
  await until('the step box above the message box, the chat keeps a third', `(() => { const c = document.querySelector('#composer').getBoundingClientRect().top, v = document.querySelector('#view-chat').getBoundingClientRect(), k = document.querySelector('#chat-box').getBoundingClientRect();
    return document.querySelector('#step-notes').getBoundingClientRect().bottom <= k.top + 1 && k.bottom <= c + 1 && k.height >= v.height * 0.32; })()`);
  await shot('7b-step-card');  // twice: the hidden test window hands back the frame from before the chat faded in
  await shot('7b-step-card');
  await click('#step-notes .plan-head');
  await until('the step card, folded again', `!document.querySelector('#step-notes .step-note')`);
  await click('#step-notes .pin');
  await until('the step card closed', `!document.querySelector('#step-notes').childElementCount`);
  await js(`document.querySelector('#chat').scrollTop = document.querySelector('#chat').scrollHeight`);
  assert.equal(await js(`return document.querySelector('#grp-changes .scm-file.current')`), null);
});

step('a code review on the diff, as on GitHub: a + beside a line (or "Comment on this line") opens a box under it, comments wait on their lines, and Submit review sends them all as one message', async () => {
  const open = async (file) => {
    await js(`[...document.querySelectorAll('#grp-changes .scm-file')].find((f) => f.dataset.path === ${JSON.stringify(file)}).click()`);
    await until(`the diff of ${file}`, `${CRUMBS}.endsWith(${JSON.stringify(file)}) && ${diffEd()}.getModel()?.uri.path === ${JSON.stringify(`/${file}`)} && ${DIFF}.getLineChanges()?.length > 0`, 10000);
  };
  const side = (before) => `#diff-body .editor.${before ? 'original' : 'modified'}`;
  // the comments under their lines: [the line just above each comment's box, its words]
  // the line whose bottom a box's top sits on, in its editor
  const above = (before) => `((z) => { const ed = ${diffEd(before)}, at = z.closest('.rv-zone').getBoundingClientRect().top - ed.getDomNode().getBoundingClientRect().top + ed.getScrollTop();
    for (let n = 1; n <= ed.getModel().getLineCount(); n++) if (Math.abs(ed.getBottomForLineNumber(n) - at) <= 1) return n; return null; })`;
  const notes = (before = false) => js(`return [...document.querySelectorAll('${side(before)} .rv-zone .rv-note')].map((z) => [${above(before)}(z), z.textContent])`);
  const notesAre = async (want) => { let got; await until(`the comments right under their lines: ${JSON.stringify(want)}`, async () => JSON.stringify(got = await notes()) === JSON.stringify(want)).catch((e) => { throw new Error(`${e.message}; got ${JSON.stringify(got)}`); }); };
  const boxUnder = (n, before = false) => until(`a box under line ${n}, with the keyboard in it`, `(() => { const z = document.querySelector('${side(before)} .rv-zone .rv-edit');
    return !!z && document.activeElement.matches('.rv-edit textarea.rv-in') && ${above(before)}(z) === ${n}; })()`);
  const glyph = (n) => `${diffEd()}.getLineDecorations(${n}).some((d) => d.options.glyphMarginClassName === 'rv-glyph' && d.options.glyphMarginHoverMessage?.value === 'Comment on line ${n}')`;
  const hover = async (n) => {
    const [, y, x] = await linePlace(n);
    wc.sendInputEvent({ type: 'mouseMove', x, y });
    await until(`the + beside line ${n}, under the pointer`, `${glyph(n)} && !!document.querySelector('${side()} .rv-glyph')`);
  };
  const plusOpens = async (n) => {
    await hover(n);
    const [gx, gy] = await linePlace(n);
    wc.sendInputEvent({ type: 'mouseMove', x: gx, y: gy });
    mouseClick(gx, gy);
    await boxUnder(n);
  };
  const actionOpens = async (n, before = false) => {  // the editor's own "Comment on this line" (its right-click menu)
    await js(`const ed = ${diffEd(before)}; ed.setPosition({ lineNumber: ${n}, column: 1 }); ed.focus(); return ed.getAction('sloth.comment').run()`);
    await boxUnder(n, before);
  };
  const cites = (n) => js(`return [${n}, ${diffEd()}.getModel().getLineContent(${n}).trim()]`);
  const submit = `((b) => b && [b.disabled, b.textContent.replace(b.querySelector('.icon')?.textContent || '', ''), b.getAttribute('aria-label')])(document.querySelector('${SUBMIT}'))`;
  await open('app/reminders.js');
  await click(ACT('diff-view'));
  await until('one column', `!document.querySelector('#diff-body .monaco-diff-editor').classList.contains('side-by-side')`);
  // Review off (at first): the margin beside a changed line discards that change, asked first, and Undo puts it back
  const file = path.join(fx.repo, 'app/reminders.js'), was = fs.readFileSync(file, 'utf8');
  assert.deepEqual(await js(`const ed = ${diffEd()}; return [ed.getAction('sloth.comment').isSupported(), ed.getAction('sloth.discard').isSupported(), document.querySelector('${ACT('diff-review')}').getAttribute('aria-pressed')]`),
    [false, true, 'false'], 'no comment until Review is on');
  const [dx, dy, tx] = await linePlace(2);
  wc.sendInputEvent({ type: 'mouseMove', x: tx, y: dy });
  await until('the discard mark beside line 2', `${diffEd()}.getLineDecorations(2).some((d) => d.options.glyphMarginClassName === 'dc-glyph' && d.options.glyphMarginHoverMessage?.value === 'Discard this change') && !!document.querySelector('${side()} .dc-glyph')`);
  wc.sendInputEvent({ type: 'mouseMove', x: dx, y: dy });
  mouseClick(dx, dy);
  await until('asked first', `document.querySelector('[data-scm-dialog="discard-change"]')?.textContent.includes('Discard this change in reminders.js?')`);
  await shot('diff-discard-ask');
  await click('[data-scm-dialog="discard-change"] [data-yes]');
  await until('one change left on screen', `${DIFF}.getLineChanges()?.length === 1 && ${diffEd()}.getModel().getLineContent(2).includes('job.createdWith.technician')`, 10000);
  assert.equal(fs.readFileSync(file, 'utf8'), was.replace("  const techs = currentTechnicians(job);\n  const names = techs.map(t => t.name).join(', ');\n", '  const tech = job.createdWith.technician;\n'), 'only that change went back');
  await shot('diff-discarded');
  await click('#status button');
  await until('Undo: both changes back', `${DIFF}.getLineChanges()?.length === 2`, 10000);
  assert.equal(fs.readFileSync(file, 'utf8'), was);
  // Review on: the margin comments instead, in the same place
  await click(ACT('diff-review'));
  await until('Review on', `document.querySelector('${ACT('diff-review')}').getAttribute('aria-pressed') === 'true' && ${diffEd()}.getAction('sloth.comment').isSupported() && !${diffEd()}.getAction('sloth.discard').isSupported()`);
  assert.equal(await js(`return ${submit}`), null, 'no Submit review with no comment');
  assert.equal(await js(`return ${diffEd()}.getAction('sloth.comment')?.label`), 'Comment on this line');
  await sleep(SETTLE);  // the floating group has risen in
  const headBefore = await boxes([ACT('diff-view')]);
  // the + shows only beside the line under the pointer, and names its line
  const [n1, t1] = await cites(3);
  wc.sendInputEvent({ type: 'mouseMove', x: 5, y: 400 });
  await until('no + while the pointer is away', `!document.querySelector('${side()} .rv-glyph')`);
  // a click on it opens a box under the line; Shift+Enter is a new line, Enter adds the comment
  await plusOpens(2);
  await js(`document.querySelector('.rv-in').value = 'why is this'`);
  key('Enter', ['shift']);
  await until('Shift+Enter: a new line, the box stays', `document.querySelector('.rv-in')?.value.includes('\\n')`);
  await js(`document.querySelector('.rv-in').value = 'why is this needed?'`);
  key('Enter');
  await until('Enter adds it under its line', `!document.querySelector('.rv-edit') && !!document.querySelector('${side()} .rv-zone .rv-note')`);
  await notesAre([[2, 'why is this needed?']]);
  assert.deepEqual(await js(`return ${submit}`), [false, 'Submit review · 1', 'Send every comment to the coordinator, to be fixed'], 'the first comment brings Submit review, with its count');
  assert.deepEqual(await js(`const b = document.querySelector('${SUBMIT}').getBoundingClientRect(), g = document.querySelector('.egroup.focus .group-body').getBoundingClientRect();
    return [Math.abs((b.left + b.right) / 2 - (g.left + g.right) / 2) <= 1, g.bottom - b.bottom, getComputedStyle(document.querySelector('${SUBMIT}')).boxShadow !== 'none']`), [true, 24, true], 'at the page\'s bottom centre, raised');
  await shot('monaco-diff-comment');
  // the box, as on GitHub: the words to type, then Cancel and Add to review at its bottom right, all in view without scrolling
  await actionOpens(3);
  assert.deepEqual(await js(`const b = document.querySelector('#diff-body').getBoundingClientRect(), e = document.querySelector('.rv-edit').getBoundingClientRect(), t = document.querySelector('.rv-edit textarea').getBoundingClientRect(), btns = [...document.querySelectorAll('.rv-edit .rv-btns button')];
    return [btns.map((x) => x.textContent), btns.every((x) => { const r = x.getBoundingClientRect(); return r.top >= t.bottom && r.bottom <= b.bottom && r.top >= b.top && r.left >= b.left && r.right <= b.right; }), Math.abs(btns.at(-1).getBoundingClientRect().right - t.right) <= 1, e.width >= b.width * 0.8, ${diffEd()}.getScrollWidth() <= ${diffEd()}.getLayoutInfo().width]`),
  [['Cancel', 'Add to review'], true, true, true, true], 'Cancel and Add to review sit under the words at the bottom right, the box across the editor, all in view');
  await click('.rv-edit .rv-btns [data-act="cancel"]');
  await until('Cancel closes the box', `!document.querySelector('.rv-edit')`);
  // Add to review adds too
  await actionOpens(3);
  await js(`document.querySelector('.rv-in').value = 'rename this'`);
  await click('.rv-edit .rv-ok');
  await until('Add to review adds it', `!document.querySelector('.rv-edit') && document.querySelectorAll('${side()} .rv-zone .rv-note').length === 2`);
  await notesAre([[2, 'why is this needed?'], [3, 'rename this']]);
  // a third box, open for the picture (a + showing, an open box, two comments), then Esc: nothing added, still on the diff
  await plusOpens(5);
  await js(`document.querySelector('.rv-in').value = 'never sent'`);
  await hover(5);
  await shot('diff-review');
  await shot('diff-review-on');
  // Submit review showing does not move the view toggle
  assert.deepEqual(await boxes([ACT('diff-view')]), headBefore, 'Submit review on does not move the toggle');
  key('Escape');
  await until('Esc cancels the box only', `!document.querySelector('.rv-edit') && !document.querySelector('#view-diff').hidden`);
  assert.deepEqual(await js(`return [document.querySelectorAll('#diff-body .rv-note').length, ...${submit}.slice(0, 2)]`), [2, false, 'Submit review · 2']);
  wc.sendInputEvent({ type: 'mouseMove', x: 5, y: 400 });
  // side by side: a comment on a line before the change opens under that line, on the before side
  await click(ACT('diff-view'));
  await until('side by side', `document.querySelector('#diff-body .monaco-diff-editor').classList.contains('side-by-side')`);
  await actionOpens(2, true);
  assert.match(await js(`return document.querySelector('.rv-edit textarea').placeholder`), /^Comment on line 2 \(before the change\)/);
  key('Escape');
  await until('closed', `!document.querySelector('.rv-edit')`);
  await click(ACT('diff-view'));
  await until('one column again', `!document.querySelector('#diff-body .monaco-diff-editor').classList.contains('side-by-side')`);
  // a comment in another file joins the same review
  await open('app/names.js');
  const [n2, t2] = await cites(1);
  await actionOpens(1);
  await js(`document.querySelector('.rv-in').value = 'needs a test'`);
  key('Enter');
  await until('three comments', `document.querySelector('${SUBMIT}')?.textContent.endsWith('Submit review · 3')`);
  // T033 i: a saved comment opens as a card, as on GitHub: its words formatted, then Cancel, Edit, Delete and Save at its
  // bottom right (words, with an icon where it helps), and no lone ×
  await open('app/reminders.js');
  await until('its two comments are back on their lines', `document.querySelectorAll('#diff-body .rv-note').length === 2`);
  await click('#diff-body .rv-note');
  await until('the first opens as a card', `document.querySelector('#diff-body .rv-card .rv-text')?.textContent === 'why is this needed?'`);
  assert.deepEqual(await js(`const c = document.querySelector('#diff-body .rv-card'); return [[...c.querySelectorAll('.rv-btns button')].map((b) => [(${buttonWords})(b), !!b.querySelector('.icon'), b.disabled]), !!c.querySelector('.icon-btn')]`),
    [[['Cancel', false, false], ['Edit', true, false], ['Delete', true, false], ['Save', false, true]], false], 'Save is off until the words change; no × on it');
  await shot('t033-saved-comment');
  await click('#diff-body .rv-card .rv-btns [data-act="cancel"]');
  await until('Cancel closes it and changes nothing', `!document.querySelector('#diff-body .rv-card') && [...document.querySelectorAll('#diff-body .rv-note')].map((x) => x.textContent).join() === 'why is this needed?,rename this'`);
  // a click on its words puts them in a box; what is saved shows formatted
  await click('#diff-body .rv-note');
  await until('the card on screen', `document.querySelector('#diff-body .rv-card')?.getClientRects().length > 0`);  // a new view zone shows on the editor's next frame
  await click('#diff-body .rv-card .rv-text');
  await until('the words in a box, the keyboard in it', `document.activeElement.matches('#diff-body .rv-card textarea') && document.activeElement.value === 'why is this needed?'`);
  await js(`const t = document.querySelector('#diff-body .rv-card textarea'); t.value = 'why is **this** needed?'; t.dispatchEvent(new Event('input'))`);
  assert.equal(await js(`return document.querySelector('#diff-body .rv-card .rv-ok').disabled`), false, 'Save is on once the words changed');
  await click('#diff-body .rv-card .rv-ok');
  await until('saved and closed, its words formatted', `!document.querySelector('#diff-body .rv-card') && document.querySelector('#diff-body .rv-note strong')?.textContent === 'this'`);
  // Delete asks first; Yes, delete deletes it
  await click('#diff-body .rv-note');
  await click('#diff-body .rv-card [data-act="delete"]');
  await until('asked first', `document.querySelector('#diff-body .rv-card .rv-ask')?.textContent === 'Delete this comment?' && document.querySelectorAll('#diff-body .rv-note').length === 1`);
  await click('#diff-body .rv-card [data-act="delete"]');
  await until('the first is gone', `[...document.querySelectorAll('#diff-body .rv-note')].map((x) => x.textContent).join() === 'rename this' && document.querySelector('${SUBMIT}')?.textContent.endsWith('Submit review · 2')`);
  const sends = () => fx.calls().filter((c) => c[0] === 'send').length, before = sends();
  await click(SUBMIT);
  await statusIs('sent', '✓ Review sent to the coordinator: 2 comments.');
  assert.equal(sends(), before + 1, 'one message for the whole review');
  const [cmd, to, sent] = lastCall();
  assert.deepEqual([cmd, to], ['send', 'sloth-e2e-coordinator']);
  const want = ['Code review: 2 comments to fix.', `1. work/app/reminders.js:${n1} \`${t1}\` — rename this`, `2. work/app/names.js:${n2} \`${t2}\` — needs a test`].join('\n');
  assert.equal(/^\[from the user, message \d+\] (.*)$/s.exec(sent)?.[1], want);
  assert.equal(fx.rows('talk-sent.jsonl').at(-1).text, want);
  await until('the notes are gone and Submit review with them', `!document.querySelector('#diff-body .rv-note') && !document.querySelector('#diff-body .has-comment') && !document.querySelector('${SUBMIT}')`);
  await click(ACT('diff-review'));  // Review off again, as the window starts
  await click(CHAT_TAB);
  await until('back in the chat, the review as the user\'s line',`document.querySelector('#view-chat').getClientRects().length > 0 && [...document.querySelectorAll('#items .you .bubble')].at(-1)?.textContent.startsWith('Code review: 2 comments to fix.')`);
});

step('a team member\'s live screen shows in colour, with no message box: its own terminal takes what is typed', async () => {
  await click('#grp-team .card[data-role="coordinator"]');
  await until('its screen', `document.querySelectorAll('#peek-screen .sl').length >= 6`);
  assert.equal(await js(`return [...document.querySelectorAll('#peek-screen .sl span')].find((s) => s.textContent === '3 files changed')?.style.color`), 'rgb(127, 191, 143)');
  assert.deepEqual(await js(`return [activeTab()?.key, document.querySelector('#peek-say').getClientRects().length, document.querySelector('#view-chat').getClientRects().length > 0, document.querySelector('#panel').hidden]`),
    ['session:coordinator', 0, false, true], 'its page is a tab in the chat\'s own group, filling it, without a message box; the panel stays shut');
  assert.equal(await js(`return !document.querySelector('#peek-label').hidden && document.querySelector('#peek-label-left').textContent.split(' · ')[0]`), 'coordinator', 'the screen\'s header names its session');
  assert.match(await text('#peek-info'), /^Last task given.*Doing now.*Helper agents.*review the change for mistakes/s);
  await click('#grp-team .card[data-role="coordinator"]');
  await until('back to the chat alone', PANEL_SHUT);
  await click('#grp-team .card[data-role="tester"]');
  await until('the tester\'s screen', `document.querySelector('#peek-screen').textContent.includes('6 passed, 0 failed')`);
  assert.ok(!(await text('#peek-info')).includes('Helper agents'), 'no helper agents: no empty block saying so');
  await click('#peek-info-close');
  await until('closed', `!document.querySelector('#peek-info').childElementCount && prefs.peekInfoClosed === true`);
  await js(`prefs.peekInfoClosed = false; savePrefs(); paintPeek()`);
  await click(SESSION_X);
  await until('its tab hidden: the chat alone', PANEL_SHUT);
});

step('helper agents come from the session\'s screen and the Agent Smith chat from the task\'s own smith.jsonl; a question there goes through that session', async () => {
  assert.match(await text('#grp-team'), /^●coordinator●helper 1agent-smith[●○]builderagent-smith[●○]testeragent-smith$/, 'the preset gives every session Agent Smith: each has its row, asked or not');
  assert.equal(await js(`return document.querySelector('#grp-team .helper .grow').title`), 'review the change for mistakes', 'a helper\'s task is its tooltip');
  await click('#grp-team .card.smith[data-role="coordinator"]');
  await until('the chat', `document.querySelector('#peek-screen').textContent.includes('3 of the last 5 runs never logged an end.')`);
  assert.deepEqual(await js(`return [activeTab()?.key, document.querySelector('.egroup [data-key="smith:coordinator"] span:not(.icon)')?.textContent, document.querySelector('#view-peek .view-head')]`),
    ['smith:coordinator', 'Agent Smith', null], 'the Agent Smith page is its own editor tab, with no header (T037)');
  assert.match(await text('#peek-screen'), /❯ Do brief runs for Maven show a start but no end event\?\s+⎿ {2}Yes\. 3 of the last 5 runs/);
  assert.equal(await js(`return document.querySelector('#grp-team .card.current')?.classList.contains('smith')`), true);
  await shot('8a-agent-smith');
  await typeTo('#peek-say', 'and for company 1?');
  key('Enter');
  await statusIs('sent', '✓ Sent to the coordinator for Agent Smith.');
  assert.deepEqual(lastCall(), ['send', 'sloth-e2e-coordinator', '[from the user] ask Agent Smith: and for company 1?']);
  assert.deepEqual(fx.rows('smith.jsonl').map((r) => [r.role, r.q, r.a]).at(-1), ['coordinator', 'and for company 1?', null], 'the question is logged by the app, waiting');
  await until('waiting under the question', `/❯ and for company 1\\?\\s+⎿ {2}… waiting for the answer/.test(document.querySelector('#peek-screen').innerText)`, 15000);
  fs.appendFileSync(path.join(fx.g, 'smith.jsonl'), `${JSON.stringify({ at: fx.at(0), role: 'coordinator', q: 'For company 1: do brief runs show a start but no end?', a: 'No: every run there logged both.' })}\n`);
  await until('the answer takes its place', `/❯ For company 1: do brief runs show a start but no end\\?\\s+⎿ {2}No: every run there logged both\\./.test(document.querySelector('#peek-screen').innerText) && !document.querySelector('#peek-screen').textContent.includes('waiting for the answer')`, 15000);
  fs.appendFileSync(path.join(fx.g, 'smith.jsonl'), `${JSON.stringify({ at: fx.at(0), role: 'coordinator', q: 'Find the run logs.', a: null, failed: 'MCP error -32001: Request timed out' })}\n`);
  await until('a failed call says so, with its reason', `/❯ Find the run logs\\.\\s+⎿ {2}Failed: MCP error -32001: Request timed out/.test(document.querySelector('#peek-screen').innerText)`, 15000);
  fs.writeFileSync(path.join(fx.g, 'smith.jsonl'), `${JSON.stringify(fx.rows('smith.jsonl')[0])}\n`);
  await click(SESSION_X);
  await until('the coordinator\'s Agent Smith tab closed', PANEL_SHUT);
  await click('#grp-team .card.smith[data-role="builder"]');
  await until('a session nobody asked through yet: its own empty chat, ready for a question', `activeTab()?.key === 'smith:builder' && document.querySelector('#peek-screen').textContent === 'No chat yet.' && document.querySelector('#peek-say').getClientRects().length > 0`, 15000);
  await click(SESSION_X);
  await until('back to the chat alone', PANEL_SHUT);
});

step('a permission question shows as a card; nothing is sent until the user chooses', async () => {
  const n = fx.calls().length;
  await click('#grp-team .card[data-role="builder"]');
  await until('the card', `!document.querySelector('#prompt-card').hidden && document.querySelectorAll('#prompt-card .choices button').length === 3`);
  assert.match(await text('#prompt-card'), /builder asks permission.*Do you want to proceed\?.*1 Yes.*2 Yes, and don't ask again for npm install.*3 No/s);
  await shot('8-permission-card');
  await sleep(2500);  // several polls pass
  assert.equal(fx.calls().length, n, 'no key was sent by the app itself');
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
  await click(SESSION_X);
  await until('back to the chat alone', PANEL_SHUT);
  // question 2 was answered by the plain reply sent earlier, so with the builder moving again nothing waits
  await until('the bell no longer counts the builder', `document.querySelector('#bell').getAttribute('aria-label') === 'Nothing waits for you' && getComputedStyle(document.querySelector('#bell')).visibility === 'hidden'`);
});

step('a choice list without numbers (trust this folder?) is answered with the keys that reach the chosen option', async () => {
  screen('tester', `${RULE}\n Accessing workspace:\n /home/someone/project\n Quick safety check: Is this a project you created or one you trust?\n Security guide\n\n ❯ No, exit\n   Yes, I trust this folder\n\n Enter to confirm · Esc to cancel\n`);
  states({ tester: 'blocked' });
  await click('#grp-team .card[data-role="tester"]');
  await until('the card', `!document.querySelector('#prompt-card').hidden && document.querySelectorAll('#prompt-card .choices button').length === 2`);
  assert.match(await text('#prompt-card'), /tester asks you to choose.*Accessing workspace:.*\/home\/someone\/project.*Is this a project you created or one you trust\?.*1 No, exit.*2 Yes, I trust this folder/s);
  await shot('8b-choice-list');
  await sleep(SETTLE);
  await click('#prompt-card .choices button[data-choice="2"]');
  await statusIs('answered', '✓ You answered: 2. Yes, I trust this folder');
  assert.deepEqual(lastCall(), ['keys', 'sloth-e2e-tester', 'down', 'enter']);
  await click(SESSION_X);
  await until('back to the chat alone', PANEL_SHUT);
});

step('yes agrees a plan only while that plan is on the screen, and only the version shown', async () => {
  const n = fx.calls().length;
  fs.rmSync(path.join(fx.g, 'plan-approvals.jsonl'));
  await until('the plan waits, its changes in the stage card', `!!document.querySelector('#items .plan-item [data-plan-step]') && document.querySelector('#items .plan-item').textContent.includes('Nothing is built until you approve')`);
  assert.equal(await js(`return document.querySelector('#msg').placeholder`), 'Type yes to agree the plan, or say what to change');
  await shot('9-plan-waiting');
  // a step's card stays neutral while the plan waits: green comes only with the agreed plan
  await js(`document.querySelector('#grp-steps [data-step="0"]').click()`);
  await until('the step card, neutral while the plan waits', `document.querySelector('#step-notes .plan-box') && !document.querySelector('#step-notes .plan-box').classList.contains('approved')`);
  await js(`document.querySelector('#step-notes .pin').click()`);
  await until('the step card closed', `!document.querySelector('#step-notes').childElementCount`);
  await js(`document.querySelector('#grp-steps [data-step="0"]').click()`);
  await until('the step card again', `document.querySelector('#step-notes .plan-box')`);
  await click('#grp-team .card[data-role="coordinator"]');
  await until('the coordinator\'s page in the chat\'s group', `activeTab()?.key === 'session:coordinator' && document.querySelectorAll('.egroup').length === 1`);
  await noBackButton('#view-peek');
  assert.deepEqual(await js(`return [document.querySelector('#view-peek .view-head'), !!document.querySelector('#step-notes .plan-box')]`), [null, false], 'a running session\'s page has no header; it takes the chat\'s place, so the step box closes');
  await click(SESSION_X);
  await until('back on the chat alone with no step box', `${PANEL_SHUT} && !document.querySelector('#step-notes').childElementCount`);
  await shot('9b-back-from-team-no-step-box');
  // a file's diff is a page for reading: no message box and no pinned question there, so nothing can be answered unseen
  await js(`document.querySelector('#grp-changes .scm-file').click()`);
  await until('the diff', `!document.querySelector('#view-diff').hidden`);
  assert.deepEqual(await js(`return [document.querySelector('#composer').getClientRects().length, document.querySelector('#card').hidden]`), [0, true]);
  // and a yes that reaches the bridge without the plan having been on screen is refused there too
  const unseen = await call('send', { line: 'yes', plan_version: null });
  assert.deepEqual([unseen.ok, unseen.status], [false, 'Not sent as a yes: the plan is not on your screen. Open the Chat tab, read the plan, then type yes.']);
  assert.equal(fx.calls().length, n);
  assert.equal(fs.existsSync(path.join(fx.g, 'plan-approvals.jsonl')), false, 'the plan is not agreed');
  await click(CHAT_TAB);
  await until('the chat, with its message box back',`document.querySelector('#view-chat').getClientRects().length > 0 && !document.querySelector('#composer').hidden`);
  await sleep(SETTLE);
  await type('yes, go ahead');
  key('Enter');
  await statusIs('agreed', '✓ Plan version 1 agreed and sent to the coordinator.');
  assert.match(lastCall()[2], /^\[from the user, message \d+\] yes — approves plan version 1 \(their words: "yes, go ahead"\)$/);
  assert.deepEqual(fx.rows('plan-approvals.jsonl').map((r) => [r.version, r.text]), [[1, 'yes, go ahead']]);
  await until('the plan\'s stage card shows the work', `!!document.querySelector('#items .plan-item li[data-state]')`);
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
  await until('the bell and the answer form in the message', `document.querySelector('#bell').getAttribute('aria-label') === '1 waits for you: Q3. Click to see it' && document.querySelector('#items > :last-child .answer-form')?.dataset.q === '3'`);
  await click('#bell');
  await until('the bell opens what waits: the question, as one row', `/^Waiting for you1helpQuestion 3.*chevron_right$/s.test(document.querySelector('#waiting')?.textContent) && document.querySelectorAll('#waiting button').length === 1`);
  await shot('12a-bell-popup');
  await click('#bell');
  await until('a second click on the bell closes it', `!document.querySelector('#waiting')`);
  await click('#bell');
  await until('open again', `!!document.querySelector('#waiting button')`);
  await click('#waiting button');
  await until('its row goes to the question, lit, and the popup closes', `!document.querySelector('#waiting') && [...document.querySelectorAll('#items .head')].at(-1).classList.contains('lit')`);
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
  assert.deepEqual(await js(`const b = document.querySelector('#items .answer-form .ask-reject'); const s = document.querySelector('#items .answer-form .ask-send'); return [b.textContent, !!b.querySelector('.icon'), b.previousElementSibling === s, b.offsetHeight === s.offsetHeight]`), ['closeReject', true, true, true], 'two Material buttons, one height, each with its icon (E22)');
  // T037: a success line never covers the answer form's buttons
  assert.equal(await js(`status('✓ Plan version 1 agreed.', 'ok'); const t = document.querySelector('#status').getBoundingClientRect(); return [...document.querySelectorAll('#items .answer-form button, #items .answer-form')].some((x) => { const r = x.getBoundingClientRect(); return r.left < t.right && t.left < r.right && r.top < t.bottom && t.top < r.bottom; })`), false, 'the success line is clear of the answer form and its buttons');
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
  assert.match(await text('.group[data-group="secrets"]'), /Secrets\s*add\s*$/, 'an empty list shows only its + (nothing that cannot be acted on)');
  assert.deepEqual(await js(`const b = document.querySelector('.group[data-group="secrets"] button.add'); return [b.getAttribute('aria-label'), b.querySelector('.icon')?.textContent]`), ['Add a secret', 'add'], 'the + is a Material icon named in its label');
  await click('#secret-add');
  await until('the dialog', `!document.querySelector('#secret').hidden`);
  // Tab goes round inside the box (name, value, its eye, the tick box, Cancel, Save) and never to the window behind it
  for (let i = 0; i < 7; i++) key('Tab');
  await until('seven Tabs end on the second field', `document.activeElement.id === 'secret-value'`);
  assert.equal(await js(`return document.querySelector('#secret-value').type`), 'password');
  await click('#secret-show');
  assert.deepEqual(await js(`return [document.querySelector('#secret-value').type, document.querySelector('#secret-show .icon').textContent]`), ['text', 'visibility'], 'the eye shows the value');
  await click('#secret-show');
  assert.equal(await js(`return document.querySelector('#secret-value').type`), 'password', 'and hides it again');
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
  // shortcut (secret_store.js save): a gpg copy too, while the installed app's sessions load gpg files only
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
  // (shortcut, secret_store.js secretsOf: the gpg file is kept after the copy while the installed app still reads gpg files)
  execFileSync('gpg', ['--batch', '--yes', '--trust-model', 'always', '-e', '-r', 'ai_sloth-secrets', '-o', path.join(creds, 'OLD_TOKEN.gpg')], { input: 'old-token-value-123' });
  fs.writeFileSync(path.join(creds, 'BROKEN.gpg'), 'not gpg at all');
  await js(`paintSecrets()`);  // the list is read again, as when the window opens
  await until('both listed', `document.querySelectorAll('#grp-secrets .secret').length === 2`);
  assert.deepEqual([fs.existsSync(path.join(creds, 'OLD_TOKEN.gpg')), keyringHolds()[`ai_sloth|${task}/OLD_TOKEN`], keyringHolds()[`ai_sloth|${task}/OLD_TOKEN#hint`], fs.existsSync(path.join(creds, 'BROKEN.gpg'))],
    [true, 'old-token-value-123', 'old-', true], 'copied and read back, gpg file kept; the broken one is left alone');
  await click('#grp-secrets [data-view="one:BROKEN"]');
  assert.equal(await js(`return document.querySelector('#sv-facts [data-peek]').textContent`), 'could not be moved to the keyring (gpg could not unlock it)');
  assert.equal(execFileSync('bash', ['-c', `source "${fx.g}/secrets.sh" 2>/dev/null && printf %s "$OLD_TOKEN"`], { encoding: 'utf8' }), 'old-token-value-123', 'a moved secret still reaches a session');
  await click('#sv-buttons [data-sv="ask"]'); await click('#sv-buttons [data-sv="remove"]');
  await until('BROKEN deleted, its dialog closed', `document.querySelector('#secret-view').hidden && !document.querySelector('#grp-secrets [data-view="one:BROKEN"]')`);  // else its closing could take the next dialog with it
  await click('#grp-secrets [data-view="one:OLD_TOKEN"]'); await click('#sv-buttons [data-sv="ask"]'); await click('#sv-buttons [data-sv="remove"]');
  await until('the list is empty again', `document.querySelectorAll('#grp-secrets .secret').length === 0`);
  assert.deepEqual([Object.keys(keyringHolds()), fs.readdirSync(creds)], [[], []], 'deleting removes the keyring entry, its preview and every file');
  await openTab('chat');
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
  await until('the window shows the new plan, waiting', `(() => { const now = [...document.querySelectorAll('#items .plan-item')].at(-1); return now?.querySelector('h3 + [data-role]')?.textContent === 'v2' && !!now.querySelector('[data-plan-step]'); })()`);
});

step('an approval card shows the action word for word; a typed yes approves nothing; Change sends your words back', async () => {
  fs.writeFileSync(path.join(fx.g, 'group.json'), JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(fx.g, 'group.json'))), front: 'ai_sloth' }));
  const n = fx.calls().length, c1 = newCard(IMPLEMENT);
  assert.deepEqual([c1.id, c1.version], ['c1', 1]);
  await until('the card is pinned above the input', `!document.querySelector('#card').hidden && document.querySelector('#card .title')?.textContent === 'Build plan version 2: 1 change'`);
  await click('#card [data-step="approve"]');  // the card appeared this instant: a click already on its way is not an answer
  await sleep(150);
  assert.equal(fx.rows('card-answers.jsonl').length, 0, 'a click in the card\'s first moment approves nothing');
  assert.match(await text('#card'), /^ApprovalBuild plan version 2: 1 changecard c1 · version 1 · main issueNothing is built before you approve the plan.*What will happen.*on this machine only.*Asked next.*#What changesWhyWhat else it changes1Reminder reads the current technicianThe saved copy goes stale on reassignmentLonger emails for crewsPlan version 2\. A changed plan asks again\.(Rule notesRead against your notepads\. They do not stop the card\..*)?ApproveChangeReject/s);  // rule notes: what the engine's models found, when they ran
  await until('the bell names the card', `document.querySelector('#bell').getAttribute('aria-label') === '1 waits for you: card c1. Click to see it'`);
  assert.equal(await js(`return document.querySelector('#card .ap-head [data-role]').dataset.role`), 'warn', 'an approval is amber, never the questions\' red');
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
  await until('the plan\'s stage card says agreed', `[...document.querySelectorAll('#items .plan-item')].at(-1).querySelector('h3 + [data-role]')?.textContent === 'Plan v2'`);
  const again = await call('card_answer', { id: 'c1', version: 2, hash: v2.hash, choice: 'reject' });
  assert.equal(again.ok, false, 'a card is answered once');
  assert.equal(fx.rows('card-answers.jsonl').length, 2);
  // the coordinator's next step, as it runs it after "Approve"
  // the plan's yes agrees WHAT only: no point brief is stamped, building waits for each point's approach card
  assert.match(execFileSync('python3', [CARDS_PY, 'do', fx.g, 'c1'], { encoding: 'utf8' }), /plan version 2 is agreed: the builder writes each point's approach card next/);
  assert.doesNotMatch(fs.readFileSync(path.join(fx.g, 'points/1.md'), 'utf8'), /card c1 version 2/);
  await until('its row in the chat says done', `/^approved by you · \\d\\d:\\d\\d · done$/.test([...document.querySelectorAll('#items .card-row .right')].at(-1).textContent)`);
  // one rounded box, green once approved
  assert.deepEqual(await js(`const s = getComputedStyle([...document.querySelectorAll('#items .card-row')].at(-1)); return [s.borderRadius, s.borderColor, s.backgroundColor]`), ['8px', 'rgb(44, 63, 49)', 'rgb(28, 35, 30)']);
  await shot('card-approved');
  // each step the user let happen says so, from the record: Plan and Build by the plan's card, approved by the user
  await until('Plan and Build show a green check whose tooltip says when you approved them, and no "you · time" words', `(() => { const r = [...document.querySelectorAll('#grp-steps li')];
    const m = r.map((x) => x.querySelector('[role=img]')?.title || '');
    return /^You've approved at \\d\\d:\\d\\d$/.test(m[1]) && /^You've approved at \\d\\d:\\d\\d$/.test(m[2]) && m.filter(Boolean).length === 2
      && getComputedStyle(r[1].querySelector('[role=img]')).backgroundColor !== 'rgba(0, 0, 0, 0)'; })()`);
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
  assert.equal(await js(`return ${chip}`), 'HANDS-ON');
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
  for (const [id, line] of [['moderate', 'Approves plan and commits; asks before sending out'], ['vibe', 'Approves plan and commits; asks once per kind']]) {
    await click(`#mode-box input[value="${id}"]`);
    await until(`its one line for ${id}`, `document.querySelector('#mode-box .mode-about')?.textContent === ${JSON.stringify(line)}`);
    assert.deepEqual(await js(`return ${boxSays}`), [rows, [line], false, false]);
    assert.ok(line.split(' ').length <= 8, `the help line for ${id} is at most 8 words`);
    await shot(`mode-box-${id}`);
  }
  await until('its button', `document.querySelector('#mode-box [data-mode="vibe"]').textContent === 'I accept: use Vibe frenzy'`);
  await click('#mode-box [data-mode="cancel"]');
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
  await until('Vibe frenzy shows in the footer', `${chip} === 'VIBE FRENZY'`);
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

// The note page has no header: its name is its tab's, its actions are the title icons of the group that shows it.
const NOTE_ACT = (id) => `.egroup:has(#view-pad) .page-actions :is([data-action="${id}"], [data-act="${id}"])`;
const MENU_ROW = (v) => `[role=menu][aria-label="More actions"] [data-value="${v}"]`;
const NOTE_NAME = '.egroup:has(#view-pad) .doc-tab.on [data-part=label]';
step('the notepad: you write on it, pin a note from the chat, a session adds to it, and an entry can be removed', async () => {
  // the cards that post are done: the settings the fixture made for them go, so the steps below start from the defaults
  fs.rmSync(path.join(fx.root, 'presets'), { recursive: true, force: true });
  fs.rmSync(process.env.CLAUDE_GROUP_CONFIG, { force: true });
  assert.match(await text('.group[data-group="pad"]'), /Notepad\s*add\s*$/);
  assert.equal(await js(`return document.querySelector('.group[data-group="pad"] button.add').getAttribute('aria-label')`), 'Write on the notepad');
  await click('#pad-add');
  await until('the notepad\'s own page, with a place to write', `!document.querySelector('#view-pad').hidden && !document.querySelector('#pad-box').hidden && !!document.activeElement.closest('#pad-new-text .monaco-editor')`);
  // E35: writing is a form in place of the note list: its title, an outlined text box, the files with Attach, and a
  // footer with what happened at its left and Cancel then Save at its right
  assert.deepEqual(await js(`const t = document.querySelector('#pad-new-text');
    return [document.querySelector('#pad-body').hidden, document.querySelector('#pad-box h1').textContent, getComputedStyle(t).borderTopWidth, !!document.querySelector('#pad-attach').offsetParent,
      [...document.querySelectorAll('#pad-foot > [id]')].map((x) => x.id)]`),
    [true, 'New note', '1px', true, ['pad-error']]);
  // no header row on the page (layout rule 3): the title field is the first in the box, empty for a new note; the
  // page's Edit is Save and Cancel while the box is open
  assert.deepEqual(await js(`const i = document.querySelector('#pad-box .pad-name #pad-new-title');
    return [!!i && !!i.offsetParent, i.value, i.getAttribute('aria-label'), document.querySelector('#view-pad .view-head'), document.querySelectorAll('#pad-box input:not([type=file])').length,
      [...document.querySelectorAll('.egroup:has(#view-pad) .page-actions [data-act]')].map((b) => b.dataset.act + ':' + b.dataset.variant)]`),
    [true, '', 'Title (optional)', null, 1, ['note-save:filled', 'note-more:standard']]);
  await shot('t035-pad-writing');
  // a picture pasted there is kept with the note; the title is left empty: the first line becomes it
  await js(`const c = document.createElement('canvas'); c.width = 60; c.height = 30; c.getContext('2d').fillRect(0, 0, 60, 30);
    const dt = new DataTransfer(); dt.items.add(new File([await new Promise((r) => c.toBlob(r, 'image/png'))], 'sketch.png', { type: 'image/png' }));
    document.querySelector('#pad-new-text').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))`);
  await until('the pasted picture is listed', `!!document.querySelector('#pad-files [aria-label="Remove sketch.png"]')`);
  await js(`${writer('#pad-new-text')}.setValue('## Why crews list every name\\nDecided on 18 Nov: a job can have a crew.\\n- first name first')`);
  await click(NOTE_ACT('note-save'));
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
  assert.deepEqual(await js(`return [document.querySelectorAll('#pad-body .pad-entry').length, document.querySelector(${JSON.stringify(NOTE_NAME)})?.textContent, document.querySelector('#grp-pad .pad-row.current')?.dataset.pad]`), [1, 'Test command', 'n3'], 'one entry on the page, its name on its tab, lit in the side bar');
  await noBackButton('#view-pad');
  await shot('16-notepad');
  await pageDown('#pad-body');
  // the notepad page has the same find box: Ctrl+F, a count, marks on the matches
  key('f', ['control']);
  await until('Ctrl+F on the notepad page', `document.activeElement.closest('#view-pad .fv-float .fv-find.open') !== null`);
  await js(`const i = document.querySelector('#view-pad .fv-find-text'); i.value = 'cases'; i.dispatchEvent(new Event('input'))`);
  assert.deepEqual(await js(`return [document.querySelector('#view-pad .fv-find-count').textContent, CSS.highlights.get('fv-hit').size]`), ['1 of 1', 1]);
  await js(`const i = document.querySelector('#view-pad .fv-find-text'); i.value = ''; i.dispatchEvent(new Event('input')); document.querySelector('#msg').focus()`);
  // Edit opens the entry in the editor, full size, as a file opens: a tab of its own, no box or dialog
  // Edit (the pencil) alone floats on the page; select-all and the selection's Copy all replace a Copy button
  assert.deepEqual(await js(`return [...document.querySelectorAll('.egroup:has(#view-pad) [data-act]')].map((b) => [b.dataset.act, b.getAttribute('aria-label'), b.textContent]).filter(([a]) => a.startsWith('note-'))`),
    [['note-edit', 'Edit this note', 'edit']], 'the note\'s one action: Edit');
  await click(NOTE_ACT('note-edit'));
  const NOTE_ED = `window.monaco?.editor.getEditors().find((e) => e.getModel()?.uri.scheme === 'note-edit' && e.getDomNode().isConnected)`, NOTE_TAB = '.doc-tab[data-key="note-edit:n3"]';
  await until('an editor tab holds the entry', `activeTab()?.key === 'note-edit:n3' && ${NOTE_ED}?.getValue() === 'pnpm test reminders runs the six cases' && !!document.querySelector(${JSON.stringify(NOTE_ACT('note-save'))})`, 10000);
  assert.deepEqual(await js(`const host = document.querySelector('.egroup.focus .code-host').getBoundingClientRect(), page = document.querySelector('.egroup.focus .group-body').getBoundingClientRect();
    return [document.querySelector('#pad-box').hidden, [...document.querySelectorAll('dialog[open], [aria-modal="true"]')].some((d) => d.getClientRects().length), document.querySelector('${NOTE_TAB} [data-part=label]').textContent, ${NOTE_ED}.getModel().getLanguageId(),
      Math.round(host.width) >= Math.round(page.width) - 2 && host.height >= page.height * 0.8]`),
    [true, false, 'Test command', 'markdown', true], 'no box, no dialog: the note in a markdown editor filling the page, its tab named after it');
  await shot('notes-edit-tab');
  // typed: the tab's dot says not saved, and closing it asks first
  await js(`const ed = ${NOTE_ED}, at = ed.getValue().indexOf('six') + 1; ed.focus(); ed.setSelection(new monaco.Range(1, at, 1, at + 3)); ed.trigger('keyboard', 'type', { text: 'seven' })`);
  await until('the tab says not saved', `document.querySelector('${NOTE_TAB}')?.classList.contains('dirty')`);
  assert.deepEqual(await js(`window.asked = []; const ask = window.confirm; window.confirm = (q) => { asked.push(q); return false; }; document.querySelector('${NOTE_TAB} [data-part=close]').click(); window.confirm = ask;
    return [asked, !!document.querySelector('${NOTE_TAB}')]`), [['Close Test command without saving your edits?'], true], 'closing it unsaved asks, and No keeps it');
  await shot('notes-edit-tab-dirty');
  // Ctrl+S saves the entry: the dot goes and the note page shows the new text
  await js(`${NOTE_ED}.focus()`);
  key('s', ['control']);
  await until('saved: the dot goes', `!document.querySelector('${NOTE_TAB}').classList.contains('dirty') && document.querySelector('.pad-entry.open .pad-text')?.textContent.startsWith('pnpm test reminders runs the seven cases')`);
  assert.deepEqual((({ title, text, edited_by: by }) => [title, text, by])(fx.rows('notepad.jsonl').at(-1)), ['Test command', 'pnpm test reminders runs the seven cases', 'you']);
  // Delete, in the ⋮ menu beside Save, asks in words in the same spot; Save steps aside meanwhile
  await click(NOTE_ACT('note-more'));
  await until('the ⋮ menu offers Delete', `!!document.querySelector(${JSON.stringify(MENU_ROW('note-delete'))})`);
  await click(MENU_ROW('note-delete'));
  await until('asks first', `document.querySelector(${JSON.stringify(NOTE_ACT('note-delete-yes'))})?.getAttribute('aria-label') === 'Yes, delete this note' && !document.querySelector(${JSON.stringify(NOTE_ACT('note-save'))})`);
  await shot('pad-confirm');
  assert.equal(fx.rows('notepad.jsonl').length, 4);
  await click(NOTE_ACT('note-delete-yes'));
  await until('removed, and its editor tab closed', `!document.querySelector('${NOTE_TAB}') && document.querySelector('#pad-body .pad-entry')?.dataset.entry !== 'n3' && document.querySelectorAll('#grp-pad .pad-row').length === 2`);
  assert.deepEqual(fx.rows('notepad.jsonl').at(-1).removed, true);
  await click(CHAT_TAB);
  await until('back in the chat',`document.querySelector('#view-chat').getClientRects().length > 0`);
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
  await until('the notepad\'s list in the side bar names the words', `document.querySelector('#grp-pad [data-pad="words"]')?.textContent === 'Words used in this task' && document.querySelector('#grp-pad [data-pad="words"]').title.endsWith('· 1 word')`);
  await click('#grp-pad [data-pad="words"]');
  await until('the notepad page lists the word with its meaning', `!document.querySelector('#view-pad').hidden && [...document.querySelectorAll('[data-entry="words"].open td')].map((c) => c.textContent).join('|') === ${JSON.stringify(`scanner login|${meaning}`)}`);
  await shot('words-on-the-notepad');
  await click(CHAT_TAB);
  await until('back in the chat',`document.querySelector('#view-chat').getClientRects().length > 0`);
  assert.deepEqual(fx.rows('terms.jsonl').map((r) => [r.status, r.source]), [['new', 'writer']]);
});

// The side bar's sections are panes (paneview.js), each scrolling its own rows: the one of the shown part with the most
// rows below its edge.
const PANE = `[...document.querySelectorAll('#side-scroll .group:not(.off):not(.tab-off) > .pane-body')].sort((a, b) => (b.scrollHeight - b.clientHeight) - (a.scrollHeight - a.clientHeight))[0]`;
step('the side bar\'s sections scroll under its title band, which stays put at the card\'s top; the Manage gear stays at the foot of the activity strip', async () => {
  if (await js(`return document.querySelector('#app').classList.contains('side-hidden')`)) {
    key('b', ['control']);
    await until('side bar shown', `!document.querySelector('#app').classList.contains('side-hidden')`);
  }
  const bw = require('electron').BrowserWindow.fromWebContents(wc), size = bw.getContentSize();
  // the part with the most rows: the task's notes, sixteen of them (written as an agent's tool writes them); taken away again after the next step
  fs.writeFileSync(path.join(fx.g, 'notes.jsonl'), Array.from({ length: 16 }, (_, i) => JSON.stringify({ id: `n${i + 1}`, at: '2026-11-28T03:30:00Z', by: 'agent:builder', body: `A note to scroll past, number ${i + 1}`, status: 'open' })).join('\n') + '\n');
  await openTab('notes');
  await until('the notes are listed', `document.querySelectorAll('#grp-tasknotes .note-row').length === 16`, 15000);
  bw.setContentSize(900, 420);
  await until('a short window whose section scrolls', `innerHeight === 420 && ${PANE}.scrollHeight > ${PANE}.clientHeight + 8`);
  const where = `const t = document.querySelector('#side-head').getBoundingClientRect(), s = document.querySelector('#settings-open').getBoundingClientRect(), a = document.querySelector('#activity').getBoundingClientRect(), d = document.querySelector('#side').getBoundingClientRect();
    return [t.top, s.top, t.height === 35 && s.height > 0, Math.round(t.top - d.top), Math.round(a.bottom - s.bottom), s.bottom <= innerHeight]`;
  const before = await js(where);
  await js(`window.pane = ${PANE}`);
  await until('more below: the section fades at its bottom', `pane.classList.contains('more')`);
  await js(`pane.scrollTop = pane.scrollHeight`);
  await until('the section scrolled to its end: no fade', `pane.scrollTop > 0 && !pane.classList.contains('more')`);
  await shot('side-bar-scrolled');
  const after = await js(where);
  assert.deepEqual(after.slice(0, 2), before.slice(0, 2), 'the title band and the gear did not move with the scroll');
  assert.deepEqual([after[2], after[3] >= 0 && after[3] < 3, after[4] >= 0 && after[4] < 12, after[5]], [true, true, true, true], 'both shown: the 35px title band at the card\'s top, the gear at the strip\'s foot, inside the window');
  assert.equal(await js(`return document.querySelector('#side [data-group="tasks"]')`), null, 'the tasks are in the title bar\'s command center, not under every part of the side bar');
  await js(`pane.scrollTop = 0`);
  bw.setContentSize(size[0], size[1]);
  await until('the window is back to its size', `innerWidth === ${size[0]} && innerHeight === ${size[1]}`);
});

step('nothing moves unless the user acts: no scroll bar but in the chat and a file, folding keeps the side bar\'s width, a wide table and the side bar still scroll, an alert floats over the chat', async () => {
  if (await js(`return document.querySelector('#app').classList.contains('side-hidden')`)) {
    key('b', ['control']);
    await until('side bar shown', `!document.querySelector('#app').classList.contains('side-hidden')`);
  }
  // (a file and a change are in VS Code's editor, which draws its own thin bars over its text)
  assert.deepEqual(await js(`return ['#side-scroll', '#grp-team', '.group[data-group="team"] > .pane-body', '#chat', '#pad-body'].map((s) => [getComputedStyle(document.querySelector(s)).scrollbarWidth, getComputedStyle(document.querySelector(s)).scrollbarGutter])`),
    [['none', 'auto'], ['none', 'auto'], ['none', 'auto'], ['auto', 'stable'], ['auto', 'stable']], 'only the long pages (chat, notepad) have a bar, its room always kept');
  assert.equal(await js(`const c = document.querySelector('#chat'); return c.offsetWidth - c.clientWidth`), 8, 'the chat\'s bar: thin, drawn by the page (no arrow buttons)');
  const bw = require('electron').BrowserWindow.fromWebContents(wc), size = bw.getContentSize();
  bw.setContentSize(900, 420);
  await until('a short window whose section overflows', `innerHeight === 420 && ${PANE}.scrollHeight > ${PANE}.clientHeight`);
  try {
    // a section still scrolls with no bar to drag (a hidden test window takes no vertical wheel, so the scroll is set)
    assert.deepEqual(await js(`const b = ${PANE}; b.scrollTop = 0; b.scrollTop = 80; return [getComputedStyle(b).overflowY, b.scrollTop > 0]`), ['auto', true]);
    await js(`${PANE}.scrollTop = 0`);
    // folding every group, one by one: the content's width never changes, overflowing or not
    const width = `document.querySelector('#side-scroll').clientWidth + '/' + document.querySelector('.group[data-group="team"]').getBoundingClientRect().width`;  // a folded pane has no rows to measure
    const groups = await js(`return [...document.querySelectorAll('#side-scroll .group:not([hidden]):not(.off)')].filter((g) => g.querySelector('.fold')).map((g) => g.dataset.group)`);
    // what the groups hold, whatever the box around them leaves empty (a scroll box is never shorter than itself)
    const held = `[...document.querySelectorAll('#side-scroll .group')].reduce((sum, g) => sum + g.getBoundingClientRect().height, 0)`;
    const widths = [await js(`return ${width}`)], tall = await js(`return ${held}`);
    for (const g of groups) {
      await click(`#side-scroll .group[data-group="${g}"] .fold`);
      await sleep(300);  // the fold's own slide
      widths.push(await js(`return ${width}`));
    }
    assert.ok(await js(`return ${held}`) < tall - 100, 'all folded, the side bar holds much less');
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
  // an alert that arrives floats over the top of the chat: the chat, the tab row and the message box stay where they are
  const where = `[document.querySelector('#chat').getBoundingClientRect().top, document.querySelector('.tab-bar').getBoundingClientRect().height, document.querySelector('#composer').getBoundingClientRect().top]`;
  const before = await js(`return ${where}`);
  await js(`S.team.team.coordinator.state = 'stopped'; paintTop()`);
  await until('the alert', `!!document.querySelector('#alerts .alert-red')`);
  assert.deepEqual(await js(`return ${where}`), before, 'an alert moves nothing');
  assert.equal(await js(`const f = document.querySelector('#top-float').getBoundingClientRect(); return f.height > 0 && Math.abs(f.top - document.querySelector('#chat-box').getBoundingClientRect().top) <= 1`), true, 'it sits over the top of the chat');
  await shot('alert-floats');
  await js(`S.team.team.coordinator.state = 'running'; paintTop()`);
  // the line under the message box keeps its room, said or not; so does the "is working" row in the chat
  await js(`document.querySelector('#status').textContent = ''`);
  const box = await js(`return [document.querySelector('#composer').getBoundingClientRect().height, document.querySelector('#working').getBoundingClientRect().height]`);
  await js(`document.querySelector('#status').textContent = 'a word'; document.querySelector('#working-text').textContent = ''`);
  assert.deepEqual(await js(`return [document.querySelector('#composer').getBoundingClientRect().height, document.querySelector('#working').getBoundingClientRect().height]`), box, 'a status line or nobody working moves nothing');
  await js(`document.querySelector('#status').textContent = ''`);
  fs.rmSync(path.join(fx.g, 'notes.jsonl'), { force: true });  // the sixteen notes of the step before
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

step('the coordinator\'s say tool puts its words in the chat, quietly, after your line; they are no reply', async () => {
  const [inbox, sentFile] = [path.join(fx.g, 'inbox.jsonl'), path.join(fx.g, 'talk-sent.jsonl')], [inboxWas, sentWas] = [fs.readFileSync(inbox, 'utf8'), fs.readFileSync(sentFile, 'utf8')];
  fs.appendFileSync(sentFile, `${JSON.stringify({ at: fx.at(-0.05), text: 'is the build done?' })}\n`);  // 3 s ago: before the said row of now
  const r = tool('coordinator', 'say', { text: 'Yes, **all three** changes are built.', reply_to: `u${fx.rows('talk-sent.jsonl').length}` });
  assert.ok(!r.error, r.text);
  assert.equal(tool('builder', 'say', { text: 'not mine to say' }).error, true, 'only the coordinator says');
  await until('the said line after the user\'s line', `[...document.querySelectorAll('#items > .said, #items > .you')].map((e) => (e.matches('.said') ? 'said' : e.textContent.includes('is the build done?') ? 'line' : 'you')).join().endsWith('line,said')`, 30000);
  assert.deepEqual(await js(`const s = document.querySelector('#items .said'); return [s.querySelector('.said-label').textContent.startsWith('The coordinator said'), s.querySelector('.md strong')?.textContent, parseFloat(getComputedStyle(s.querySelector('.note-body')).fontSize) < 14]`),
    [true, 'all three', true], 'a small label, the words in the notes\' markdown, smaller than a note');
  await shot('coordinator-said');
  fs.writeFileSync(inbox, inboxWas);
  fs.writeFileSync(sentFile, sentWas);
  await until('gone with the line', `!document.querySelector('#items .said')`, 30000);
});

step('help opens and closes; the links panel lists what the status bar names', async () => {
  key('F1');
  await until('help', `!document.querySelector('#help').hidden && document.activeElement.id === 'help-box'`);
  await shot('10-help');
  key('Escape');
  await until('help closed', `document.querySelector('#help').hidden`);
  assert.equal(await text('#sb-linear'), 'linkPLA-9999', 'the bar names the Linear task; the pull requests and the services down are in the panel');
  key('l', ['control']);
  await until('links panel', `!document.querySelector('#links-panel').hidden`);
  assert.match(await text('#links-panel'), /https:\/\/example\.com\/pr\/7/);
  assert.match(await text('#links-panel'), /builder app 5199/, 'a service that is down is listed here, not in the bar');
  await shot('11-links');
  await click('#links-panel .close');
  await until('the × closes the links panel', `document.querySelector('#links-panel').hidden`);
});

step('files: the task folder as a tree that starts closed, with VS Code\'s file pictures; a file opens in the editor and can be copied; a key file is never shown', async () => {
  const readme = '# Reminders\n\nHow **crews** are named.\n', names = fs.readFileSync(path.join(fx.repo, 'app/names.js'), 'utf8');
  fs.writeFileSync(path.join(fx.repo, 'deploy.pem'), 'not a real key\n');
  fs.writeFileSync(path.join(fx.repo, 'README.md'), readme);
  fs.writeFileSync(path.join(fx.repo, 'long.txt'), 'one line\n'.repeat(400));
  await js(`dispatchEvent(new Event('focus'))`);  // the tree reads the folder again when the window comes to the front
  await until('the new file is listed', `document.querySelector('#grp-files .ft-file[data-path="README.md"]') !== null`);
  assert.equal(await js(`return document.querySelector('#grp-files .ft-dir[data-path="app"]').getAttribute('aria-expanded')`), 'false');
  assert.equal(await js(`return document.querySelectorAll('#grp-files .ft-kids:not([hidden]) .ft-row').length`), 0, 'every folder starts closed');
  // a key file is named, with a lock, and a click does not open it; .git is left out altogether
  assert.equal(await js(`const k = document.querySelector('#grp-files [data-path="deploy.pem"]'); return k.classList.contains('ft-locked') && k.querySelector('.ft-lock').getAttribute('aria-label') === 'Locked' && k.querySelector('.ft-lock .icon')?.textContent === 'lock' && k.querySelector('.ft-size').textContent === 'lock' && document.querySelector('#grp-files [data-path=".git"]') === null`), true);
  await click('#grp-files [data-path="deploy.pem"]');
  await new Promise((r) => setTimeout(r, 300));
  assert.ok(await js(`return !document.querySelector('.view-file')?.getClientRects().length && !document.querySelector('#status').textContent.includes('is locked')`), 'a click opens nothing and adds no line under the box; the lock says why on hover');
  assert.equal(await js(`return document.querySelector('#grp-files .ft-file[data-path="README.md"] .ft-size').textContent`), `${Buffer.byteLength(readme)} B`);
  await click('#grp-files .ft-dir[data-path="app"]');
  await until('the folder opens to its files', `[...document.querySelectorAll('#grp-files .ft-dir[data-path="app"] + .ft-kids .ft-name')].map((r) => r.textContent).join('|') === 'names.js|reminders.js'`);
  // each row's mark, as E16 draws them: a two-letter type its chip (JS, MD), another file the Material Icon Theme's
  // picture VS Code shows (a .txt file), a folder Material's outline folder, open
  await openTab('code');
  assert.deepEqual(await js(`const icon = (p) => document.querySelector('#grp-files [data-path="' + p + '"] .ft-icon'); return [icon('app/names.js').textContent, icon('README.md').textContent, icon('long.txt').getAttribute('src'), icon('app').textContent, icon('long.txt').naturalWidth > 0]`),
    ['JS', 'MD', 'icons/document.svg', 'folder_open', true]);
  await shot('files-icons');
  await click('#grp-files .ft-file[data-path="app/names.js"]');
  await until('the file in the editor, as a tab', `!!document.querySelector('#view-file')?.getClientRects().length && ${CRUMBS} === 'app/names.js' && D.code?.getModel()?.uri.path === '/app/names.js' && document.querySelector('.doc-tab:not([data-tab-kind="chat"]).on [data-part=label]')?.textContent === 'names.js'`, 15000);
  await noBackButton('#view-file');
  assert.equal(await js(`return D.code.getModel().getValue()`), names);
  assert.equal(await js(`return !document.querySelector('#composer').getClientRects().length`), true);
  // find in the file is the editor's own: Ctrl+F opens it; matches are counted, its arrow moves on, Match Case narrows them
  await js(`D.code.focus()`);
  key('F', ['control']);
  await until('Ctrl+F opens the editor\'s find', `!!document.querySelector('#file-body .find-widget.visible') && document.activeElement.closest('.find-widget') !== null`);
  wc.insertText('TECHNICIAN');
  const hits = names.toLowerCase().split('technician').length - 1;
  await until('every match counted', `document.querySelector('#file-body .find-widget .matchesCount')?.textContent === '1 of ${hits}'`);
  // the next match by the find box's arrow: in the hidden test window the editor is never told it lost the keyboard to
  // the find box, so it takes the keyboard back when its selection moves to a match (a window in front does not)
  await js(`document.querySelector('#file-body .find-widget [aria-label^="Next Match"]').click()`);
  await until('the arrow goes to the next match', `document.querySelector('#file-body .find-widget .matchesCount').textContent === '2 of ${hits}'`);
  await js(`document.querySelector('#file-body .find-widget [aria-label^="Match Case"]').click()`);
  await until('with case matched, capitals find nothing', `document.querySelector('#file-body .find-widget .matchesCount').textContent === 'No results'`);
  await js(`document.querySelector('#file-body .find-widget [aria-label^="Match Case"]').click()`);
  await js(`document.querySelector('#file-body .find-widget [aria-label^="Close"]').click()`);
  await until('its × closes the find, the file stays', `!document.querySelector('#file-body .find-widget.visible') && !!document.querySelector('#view-file')?.getClientRects().length`);
  // no copy button: Ctrl+A, Ctrl+C copies the whole file, as in any editor
  await js(`D.code.focus()`);
  key('A', ['control']);
  await until('all of it selected', `D.code.getSelection().equalsRange(D.code.getModel().getFullModelRange())`);
  key('C', ['control']);
  await until('the whole file copied', async () => (await clipboard.readText()) === names);
  await click('#grp-files .ft-file[data-path="README.md"]');
  await until('a markdown file is shown as a preview', `document.querySelector('.fv-md strong')?.textContent === 'crews' && !!document.querySelector('${ACT('md-view')}')`);
  await shot('files');
  await click('#grp-files .ft-file[data-path="long.txt"]');
  await until('a long file is shown', `${CRUMBS} === 'long.txt' && D.code.getModel()?.uri.path === '/long.txt'`);
  await js(`D.code.setScrollTop(0); D.code.focus()`);
  key('PageDown');
  await until('Page Down scrolls the editor', `D.code.getScrollTop() > 0`);
  assert.deepEqual(await call('files_read', { path: 'deploy.pem' }), { error: 'deploy.pem is not shown: it looks like a key (a key file, or something in .ssh, .aws or .gnupg).' });
  assert.deepEqual(await call('files_read', { path: '../hc/states.json' }), { error: '../hc/states.json is outside this folder, so it is not shown.' });
  await click(CHAT_TAB);
  await until('back in the chat',`document.querySelector('#view-chat').getClientRects().length > 0`);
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
  await until('the report opens inside the window, rendered', `!!document.querySelector('#view-file')?.getClientRects().length && ${CRUMBS}.endsWith('reports/summary.md') && document.querySelector('.fv-md strong')?.textContent === 'six'`);
  const before = fx.rows('notepad.jsonl').length;
  // the selected words' right-click menu: Add to notepad (nothing selected, no menu)
  const rightClick = `const para = document.querySelector('#file-body .fv-md p'), at = para.getBoundingClientRect(); para.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: at.left + 10, clientY: at.top + 5 }))`;
  await js(`getSelection().removeAllRanges(); ${rightClick}`);
  assert.equal(await js(`return !!document.querySelector('[role=menu] [data-value="pad"]')`), false, 'with nothing selected no Add to notepad');
  assert.equal(fx.rows('notepad.jsonl').length, before);
  await js(`const r = document.createRange(); r.selectNodeContents(document.querySelector('.fv-md p')); getSelection().removeAllRanges(); getSelection().addRange(r); ${rightClick}`);
  await until('with text selected the right-click menu offers it', `document.querySelector('[role=menu] [data-value="pad"]')?.textContent === 'Add to notepad'`);
  await click('[role=menu] [data-value="pad"]');
  await until('it says added', `document.querySelector('#status').textContent === '✓ Added to the notepad.'`);
  assert.deepEqual((({ by, title, text }) => [by, title, text])(fx.rows('notepad.jsonl').at(-1)), ['you', 'From summary.md', 'All six cases pass.']);
  assert.equal(fx.rows('notepad.jsonl').length, before + 1);
  await shot('report-in-window');
  await click(CHAT_TAB);
  await until('back in the chat again',`document.querySelector('#view-chat').getClientRects().length > 0`);
  fs.rmSync(path.join(fx.repo, 'deploy.pem'));
  fs.rmSync(path.join(fx.repo, 'README.md'));
  fs.rmSync(path.join(fx.repo, 'long.txt'));
});

step('file editing: a made-up environment file opens for the user in the editor, Ctrl+S saves it with a backup; a change on disk meanwhile offers Reload or Keep mine; New file; a key file stays locked', async () => {
  const name = 'made-up.env', file = path.join(fx.repo, name), first = 'NAME=made-up\nAPI_TOKEN=not-a-real-token-123\n';
  const backup = path.join(app.getPath('userData'), 'backups', fx.issue, name);
  fs.writeFileSync(file, first);
  fs.writeFileSync(path.join(fx.repo, 'deploy.pem'), 'not a real key\n');
  const press = (word) => js(`[...document.querySelectorAll('#file-body .fv-foot button')].find((b) => b.textContent === ${JSON.stringify(word)} && !b.hidden).click()`);
  const foot = `[...document.querySelectorAll('#file-body .fv-foot:not([hidden]) button')].filter((b) => !b.hidden).map((b) => b.textContent).join('|')`;
  const tab = `document.querySelector('.doc-tab:not([data-tab-kind="chat"]).on')`;
  await js(`dispatchEvent(new Event('focus'))`);
  await until('the file is listed', `document.querySelector('#grp-files .ft-file[data-path="${name}"]') !== null`);
  await click(`#grp-files .ft-file[data-path="${name}"]`);
  await until('it opens for the user in the editor, editable', `${CRUMBS} === '${name}' && D.code?.getModel()?.uri.path === '/${name}' && D.code.getOption(monaco.editor.EditorOption.readOnly) === false`, 10000);
  assert.deepEqual(await js(`return [D.code.getModel().getValue(), document.querySelector('#file-body .fv-hidden'), !!document.querySelector('#view-file .fv-edit-btn, #file-body textarea.fv-edit')]`), [first, null, false], 'it shows as it is: no dots (only the user sees this page), and no Edit button: the editor is the page');
  assert.match(await text('#statusbar #sb-file-facts'), /· environment file, never shown to a session$/, 'what it is, among its facts on the status bar');
  // typed as the keyboard types: all of it selected, the new words typed over it; the tab shows it is not saved
  const typeOver = async (words) => {
    await js(`D.code.focus()`);
    key('A', ['control']);
    await until('all of it selected', `D.code.getSelection().equalsRange(D.code.getModel().getFullModelRange())`);  // the key lands before the words do
    wc.insertText(words);
    await until('typed in the editor', `D.code.getModel().getValue() === ${JSON.stringify(words)} && ${tab}.classList.contains('dirty')`);
  };
  await typeOver('NAME=changed\n');
  await shot('t035-editing');
  key('S', ['control']);
  await until('Ctrl+S saved it: the tab\'s dot goes', `!${tab}.classList.contains('dirty')`);
  assert.equal(fs.readFileSync(file, 'utf8'), 'NAME=changed\n');
  assert.deepEqual([fs.readFileSync(backup, 'utf8'), fs.statSync(backup).mode & 0o777], [first, 0o600], 'the old file is kept as one backup, for its owner only');
  // changed on disk while it is open: not saved over; Reload shows the file as it is now
  await typeOver('NAME=mine\n');
  fs.writeFileSync(file, 'NAME=theirs\n');
  key('S', ['control']);
  await until('it says the file changed, and offers Reload or Keep mine', `${foot} === 'Reload|Keep mine' && document.querySelector('#file-body .fv-said-line.bad')?.textContent.includes('changed on disk')`);
  assert.equal(fs.readFileSync(file, 'utf8'), 'NAME=theirs\n', 'nothing was saved over it');
  await press('Reload');
  await until('reloaded: the file as it is now, nothing left to save', `D.code.getModel().getValue() === 'NAME=theirs\\n' && ${foot} === '' && !${tab}.classList.contains('dirty')`);
  await typeOver('NAME=mine\n');
  fs.writeFileSync(file, 'NAME=theirs again\n');
  key('S', ['control']);
  await until('changed again', `${foot} === 'Reload|Keep mine'`);
  await press('Keep mine');
  await until('kept mine', `${foot} === '' && !${tab}.classList.contains('dirty')`);
  assert.equal(fs.readFileSync(file, 'utf8'), 'NAME=mine\n');
  // New file (the Files section's +, the one New File): a key's name is refused; a plain one is made empty and opens in the editor, as a tab
  assert.equal(await js(`return !!document.querySelector('#view-file .fv-new-btn')`), false, 'no New file on the file itself');
  await click('#files-add');
  await until('the New file form', `!!document.querySelector('#file-body .fv-name')`);
  await js(`document.querySelector('.fv-name').value = 'deploy2.pem'`);
  await press('Create');
  await until('a key\'s name is refused', `document.querySelector('#file-body .fv-said-line.bad')?.textContent.includes('cannot be made here')`);
  assert.equal(fs.existsSync(path.join(fx.repo, 'deploy2.pem')), false);
  await js(`document.querySelector('.fv-name').value = 'notes-new.txt'`);
  await press('Create');
  await until('made, and open in the editor as a tab', `D.code?.getModel()?.uri.path === '/notes-new.txt' && D.code.getModel().getValue() === '' && ${tab}?.querySelector('[data-part=label]').textContent === 'notes-new.txt' && ${CRUMBS} === 'notes-new.txt'`);
  assert.equal(fs.readFileSync(path.join(fx.repo, 'notes-new.txt'), 'utf8'), '');
  // a key file stays locked: not opened, not written
  assert.match((await call('files_write', { path: 'deploy.pem', text: 'x', hash: null, force: true })).error, /deploy\.pem is not shown/);
  assert.equal(fs.readFileSync(path.join(fx.repo, 'deploy.pem'), 'utf8'), 'not a real key\n');
  await click(CHAT_TAB);
  await until('back in the chat', `document.querySelector('#view-chat').getClientRects().length > 0`);
  for (const f of [name, 'deploy.pem', 'notes-new.txt']) fs.rmSync(path.join(fx.repo, f));
});

step('suggestions on a report: selected words open a box, each suggestion is marked in place and can be removed, and Share with team sends the rest as one message', async () => {
  fs.writeFileSync(path.join(fx.g, 'reports/summary.md'), '# Summary\n\nAll six cases pass.\n\nShould reminders also go to the crew lead?\n');
  await js(`[...document.querySelectorAll('#items [data-href]')].find((l) => l.dataset.href === 'reports/summary.md').click()`);
  await until('the report, rendered', `!!document.querySelector('#view-file')?.getClientRects().length && document.querySelectorAll('#file-body .fv-md p').length === 2`);
  const words = `[...document.querySelectorAll('#file-body .fv-md p')].map((p) => p.textContent).join('|')`, report = await js(`return ${words}`);
  const SHARE = ACT('share'), share = `((b) => b && b.lastChild.textContent)(document.querySelector('${SHARE}'))`;
  const head = [ACT('md-view')];
  assert.deepEqual(await js(`return [${share}, !!document.querySelector('#view-file .fv-head')]`), [null, false],
    'no header, and no Share with team before a suggestion');
  await noBackButton('#view-file');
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
  await until('Add marks the words in place', `!document.querySelector('.sg-box') && document.querySelectorAll('#file-body .sg-mark').length === 1 && ${share} === 'Share with team · 1'`);
  assert.deepEqual(await js(`const b = document.querySelector('${SHARE}'), r = b.getBoundingClientRect(), g = b.closest('.group-body').getBoundingClientRect();
    return [b.getAttribute('aria-label'), Math.abs((r.left + r.right) / 2 - (g.left + g.right) / 2) <= 1]`), ['Send every comment on this page to the coordinator, in one message', true], 'Share with team floats at the page\'s bottom centre');
  // a second one, an answer to the question further down; Enter adds it
  await pick(1, 'crew lead');
  await until('a second box', `document.querySelector('.sg-box .sg-quote')?.textContent === 'crew lead'`);
  await js(`document.querySelector('.sg-box textarea').value = 'yes, the crew lead too'`);
  key('Enter');
  await until('two marks, one in each place', `[...document.querySelectorAll('#file-body .sg-mark')].map((m) => [...document.querySelectorAll('#file-body .fv-md p')].indexOf(m.closest('p'))).join() === '0,1' && CSS.highlights.get('sg-mark').size === 2`);
  assert.deepEqual(await js(`return [${words}, ${share}]`), [report, 'Share with team · 2'], 'the report\'s words are not changed; the count is on');
  await shot('report-suggestions');
  const headOn = await boxes(head);
  headBefore.forEach((b, i) => { for (const k of [0, 1, 2, 3, 4]) near(headOn[i][k], b[k], 1, `${head[i]} with a count: its ${FIELDS[k]}`); });
  // a mark opens its suggestion as the same card as a saved diff comment: words formatted, Cancel, Edit, Delete, Save
  await click('#file-body .sg-mark[data-n="1"]');
  await until('the suggestion under its mark', `document.querySelector('.sg-note.rv-card .rv-text')?.textContent === 'say which six'`);
  assert.deepEqual(await js(`return [[...document.querySelectorAll('.sg-note .rv-btns button')].map((b) => (${buttonWords})(b)), !!document.querySelector('.sg-note .icon-btn')]`), [['Cancel', 'Edit', 'Delete', 'Save'], false]);
  await click('.sg-note .rv-btns button:nth-child(2)');  // Edit
  await js(`const t = document.querySelector('.sg-note textarea'); t.value = 'say which **six**'; t.dispatchEvent(new Event('input'))`);
  key('Enter');
  await until('Enter saves the change; its mark keeps it', `!document.querySelector('.sg-note') && document.querySelector('#file-body .sg-mark[data-n="1"]').title === 'say which **six**'`);
  await click('#file-body .sg-mark[data-n="1"]');
  await until('opened again, formatted', `document.querySelector('.sg-note .rv-text strong')?.textContent === 'six'`);
  await click('.sg-note [data-act="delete"]');
  await until('Delete asks first', `document.querySelector('.sg-note .rv-ask')?.textContent === 'Delete this comment?'`);
  await click('.sg-note [data-act="delete"]');
  await until('one left', `!document.querySelector('.sg-note') && document.querySelectorAll('#file-body .sg-mark').length === 1 && CSS.highlights.get('sg-mark').size === 1 && ${share} === 'Share with team · 1'`);
  const sends = () => fx.calls().filter((c) => c[0] === 'send').length, before = sends();
  await click(SHARE);
  await statusIs('sent', '✓ Comments sent to the coordinator: 1 comment.');
  assert.equal(sends(), before + 1, 'one message for every suggestion on the report');
  const [cmd, to, sent] = lastCall(), want = ['Comments on reports/summary.md: 1', '1. "crew lead" — yes, the crew lead too'].join('\n');
  assert.deepEqual([cmd, to], ['send', 'sloth-e2e-coordinator']);
  assert.equal(/^\[from the user, message \d+\] (.*)$/s.exec(sent)?.[1], want);
  await until('the marks are gone and Share with them', `!document.querySelector('#file-body .sg-mark') && CSS.highlights.get('sg-mark').size === 0 && ${share} === null`);
  assert.deepEqual(await boxes(head), headBefore, 'nothing in the header moved');
  await click(CHAT_TAB);
  await until('back in the chat, the suggestions as the user\'s line',`document.querySelector('#view-chat').getClientRects().length > 0 && [...document.querySelectorAll('#items .you .bubble')].at(-1)?.textContent.startsWith('Comments on reports/summary.md: 1')`);
  // T033 c: only a report the team wrote takes suggestions; a .md of the folder the team works in (a README) does not
  fs.writeFileSync(path.join(fx.repo, 'NOTES.md'), '# Notes\n\nOur own readme words.\n');
  await js(`openLink('NOTES.md')`);
  await until('the file, rendered', `!!document.querySelector('#view-file')?.getClientRects().length && document.querySelector('#file-body .fv-md p')?.textContent === 'Our own readme words.'`);
  assert.equal(await js(`return ${share}`), null, 'no Share with team on a file the team did not write');
  await js(`const p = document.querySelector('#file-body .fv-md p'), r = document.createRange(); r.selectNodeContents(p); getSelection().removeAllRanges(); getSelection().addRange(r); p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))`);
  await sleep(300);
  assert.equal(await js(`return !!document.querySelector('.sg-plus')`), false, 'and no + beside selected words');
  fs.rmSync(path.join(fx.repo, 'NOTES.md'));
  await click(CHAT_TAB);
  await until('back in the chat',`document.querySelector('#view-chat').getClientRects().length > 0`);
});

// ---- 1.1.0: the editor groups as VS Code's: tabs, its editor, Open Editors, side by side with the chat, Search, Source Control ----
// every tab but the chat closed by its ×, in every group: the chat alone again, in one group
const OPEN_TABS = `document.querySelectorAll('.doc-tab:not([data-tab-kind="chat"])').length`;
const closeAllTabs = async () => {
  for (let n = await js(`return ${OPEN_TABS}`); n > 0; n--) {
    await js(`document.querySelector('.doc-tab:not([data-tab-kind="chat"]) [data-part=close]').click()`);
    await until('one tab fewer', `${OPEN_TABS} === ${n - 1}`);
  }
  await until('one group, the chat\'s', `document.querySelectorAll('.egroup').length === 1`);
};
// a double click on a file in the tree: its tab stays (a single click opens a preview tab the next one replaces)
const openKept = (file) => js(`const r = document.querySelector('#grp-files .ft-file[data-path="${file}"]'); r.click(); r.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
const tabsSay = () => js(`return [...document.querySelectorAll('.doc-tab:not([data-tab-kind="chat"])')].map((t) => [t.querySelector('[data-part=label]').textContent, t.classList.contains('on'), t.classList.contains('dirty')])`);
// the colour a word is drawn in on the editor's screen
const wordColour = (host, word) => js(`const s = [...document.querySelectorAll('${host} .view-line span span')].find((x) => x.textContent === ${JSON.stringify(word)}); return s ? getComputedStyle(s).color : null`);

step('files open as tabs in VS Code\'s editor: a .js and a .yaml file are two tabs, each coloured; Ctrl+S saves an edit and its tab\'s dot goes; Open Editors lists them and a click switches; a .md file is a preview with its code coloured', async () => {
  const jsFile = path.join(fx.repo, 'app', 'greet.js'), yaml = path.join(fx.repo, 'deploy.yaml'), md = path.join(fx.repo, 'GUIDE.md');
  fs.writeFileSync(jsFile, 'export function greet(name) {\n  return \'hi\' + name;\n}\n');
  fs.writeFileSync(yaml, 'service: reminders\nreplicas: 2\n');
  fs.writeFileSync(md, '# Guide\n\nRun it:\n\n```js\nconst answer = greet(\'crew\');\n```\n');
  await closeAllTabs();
  await openTab('code');
  await js(`dispatchEvent(new Event('focus'))`);
  await until('the new files are listed', `!!document.querySelector('#grp-files .ft-file[data-path="app/greet.js"]') && !!document.querySelector('#grp-files .ft-file[data-path="deploy.yaml"]')`);
  assert.equal(await text('#grp-editors'), 'No open editors');
  await openKept('app/greet.js');
  await until('the .js file in the editor', `D.code?.getModel()?.uri.path === '/app/greet.js' && !!document.querySelector('#view-file')?.getClientRects().length`);
  await click('#grp-files .ft-file[data-path="deploy.yaml"]');
  await until('the .yaml file in the editor', `D.code.getModel()?.uri.path === '/deploy.yaml'`);
  assert.deepEqual(await tabsSay(), [['greet.js', false, false], ['deploy.yaml', true, false]], 'two tabs, the one opened last shown');
  // YAML coloured as One Dark Pro colours it: a key red, a number orange
  await until('the YAML coloured', async () => (await wordColour('#file-body', 'service')) === 'rgb(224, 108, 117)');
  assert.equal(await wordColour('#file-body', '2'), 'rgb(209, 154, 102)');
  await shot('monaco-yaml');
  // the other tab: JavaScript coloured, a keyword purple, a called name blue, a string green
  await click('.doc-tab:not([data-tab-kind="chat"])[data-key="file:app/greet.js"]');
  await until('the .js tab shown', `D.code.getModel()?.uri.path === '/app/greet.js'`);
  await until('the JavaScript coloured', async () => (await wordColour('#file-body', 'function')) === 'rgb(198, 120, 221)');
  assert.deepEqual([await wordColour('#file-body', 'return'), await wordColour('#file-body', 'greet'), await wordColour('#file-body', '\'hi\'')], ['rgb(198, 120, 221)', 'rgb(97, 175, 239)', 'rgb(152, 195, 121)']);
  // an edit typed at the end; the tab shows a dot until Ctrl+S saves it to disk
  await js(`D.code.focus()`);
  key('End', ['control']);
  await until('the cursor at the end', `D.code.getPosition().lineNumber === D.code.getModel().getLineCount()`);
  wc.insertText('// greet the crew\n');
  await until('the tab says not saved', async () => JSON.stringify(await tabsSay()) === JSON.stringify([['greet.js', true, true], ['deploy.yaml', false, false]]));
  key('S', ['control']);
  await until('saved: the dot goes', async () => JSON.stringify(await tabsSay()) === JSON.stringify([['greet.js', true, false], ['deploy.yaml', false, false]]));
  assert.equal(fs.readFileSync(jsFile, 'utf8'), 'export function greet(name) {\n  return \'hi\' + name;\n}\n// greet the crew\n', 'what was typed is on disk');
  await shot('monaco-two-tabs');
  // the text ends with room and a quiet "End of file" under its last line: no line number of its own, not selectable
  assert.deepEqual(await endMark('D.code'), ['vertical_align_bottomEnd of file', 0, true, 'none', 5, 5], 'a short file: the mark right under its last line');
  await shot('notes-end-of-file-short');
  // Open Editors (the Code part): both files, the one shown lit; a click on the other shows it
  assert.deepEqual(await js(`return [...document.querySelectorAll('#grp-editors .ed-row')].map((r) => [r.querySelector('.ed-name').textContent, r.querySelector('.ed-dir').textContent, r.classList.contains('current')])`),
    [['greet.js', 'app', true], ['deploy.yaml', '', false]]);
  assert.equal(await js(`return document.querySelector('.group[data-group="editors"] .fold').title`), '2 open');
  await click('#grp-editors .ed-row[data-key="file:deploy.yaml"]');
  await until('Open Editors switched the tab', `D.code.getModel()?.uri.path === '/deploy.yaml' && document.querySelector('#grp-editors .ed-row.current')?.dataset.key === 'file:deploy.yaml' && document.querySelector('.doc-tab:not([data-tab-kind="chat"]).on')?.dataset.key === 'file:deploy.yaml'`);
  await shot('open-editors');
  // a middle click on a tab closes it, as in VS Code; the one beside it shows
  const [mx, my] = await js(`const r = document.querySelector('.doc-tab:not([data-tab-kind="chat"])[data-key="file:deploy.yaml"]').getBoundingClientRect(); return [Math.round(r.left + 20), Math.round(r.top + r.height / 2)]`);
  wc.sendInputEvent({ type: 'mouseDown', x: mx, y: my, button: 'middle', clickCount: 1 });
  wc.sendInputEvent({ type: 'mouseUp', x: mx, y: my, button: 'middle', clickCount: 1 });
  await until('the middle click closed it', async () => JSON.stringify(await tabsSay()) === JSON.stringify([['greet.js', true, false]]));
  // a markdown file opens as VS Code's preview, its code block coloured as the editor colours it; "Show source" shows its words in the editor
  await click('#grp-files .ft-file[data-path="GUIDE.md"]');
  await until('the preview, its code coloured', `!!document.querySelector('#file-body .fv-md pre.coloured span') && !!document.querySelector('${ACT('md-view')}')`, 10000);
  assert.deepEqual(await js(`const c = (w) => [...document.querySelectorAll('#file-body pre.coloured span')].find((s) => s.textContent === w); return [document.querySelector('#file-body .fv-md h1, #file-body .fv-md h4, #file-body .fv-md strong')?.textContent, getComputedStyle(c('const')).color, getComputedStyle(c("'crew'")).color, document.querySelector('${ACT('md-view')}').dataset.tip]`),
    ['Guide', 'rgb(198, 120, 221)', 'rgb(152, 195, 121)', 'Preview: click for the source']);
  assert.equal(await js(`return getComputedStyle(document.querySelector('#file-body pre.coloured')).fontFamily.startsWith('"JetBrains Mono"')`), true, 'code in the window\'s monospace');
  await shot('md-preview');
  await click(ACT('md-view'));
  await until('its text in the editor', `D.code.getModel()?.uri.path === '/GUIDE.md' && !!document.querySelector('#file-body .monaco-editor')`);
  await click(ACT('md-view'));
  await until('the preview again', `!!document.querySelector('#file-body .fv-md pre.coloured')`);
  fs.writeFileSync(path.join(fx.repo, 'end-mark.txt'), Array.from({ length: 300 }, (_, i) => `line ${i + 1}`).join('\n'));
  await js(`dispatchEvent(new Event('focus'))`);
  await until('the long file is listed', `!!document.querySelector('#grp-files .ft-file[data-path="end-mark.txt"]')`);
  await openKept('end-mark.txt');
  await until('the long file in the editor', `D.code?.getModel()?.uri.path === '/end-mark.txt'`);
  assert.deepEqual(await endMark('D.code'), ['vertical_align_bottomEnd of file', 0, true, 'none', 300, 300], 'a long file scrolled to its end: the mark under line 300');
  await shot('notes-end-of-file-long');
  fs.rmSync(path.join(fx.repo, 'end-mark.txt'));
  await closeAllTabs();
  await until('no tab but the chat\'s, the chat on screen', `document.querySelector('#view-chat').getClientRects().length > 0 && document.querySelectorAll('.egroup [role=tab]').length === 1`);
  for (const f of [jsFile, yaml, md]) fs.rmSync(f);
});

step('the chat beside the file: Split Right puts the file in a second group and the chat shows in the first; the sash between them drags and double-clicks back to half; the side bar\'s sash does the same for its width', async () => {
  await openTab('code');
  await click('#grp-files .ft-file[data-path="app/names.js"]');
  await until('the file alone, in the chat\'s group', `D.code?.getModel()?.uri.path === '/app/names.js' && !!document.querySelector('#view-file')?.getClientRects().length && document.querySelectorAll('.egroup').length === 1 && !document.querySelector('#view-chat').getClientRects().length`);
  assert.deepEqual(await js(`const b = document.querySelector('.group-actions [data-action="split"]'); return [b.closest('.tab-bar') !== null, b.dataset.tip, document.querySelector('#groups .sash')]`), [true, 'Split Right (ctrl+\\)', null]);
  await click('.group-actions [data-action="split"]');
  await until('two groups, the file in both', `document.querySelectorAll('.egroup').length === 2 && document.querySelectorAll('.doc-tab[data-key="file:app/names.js"]').length === 2`);
  await click(CHAT_TAB);
  await until('the chat and the file side by side', `document.querySelector('#view-chat').getClientRects().length > 0 && document.querySelector('#view-file').getClientRects().length > 0 && !!document.querySelector('#groups .sash')`);
  const widths = () => js(`return [...document.querySelectorAll('.egroup')].map((g) => Math.round(g.getBoundingClientRect().width))`);
  const [l0, d0] = await widths();
  near(l0, d0, 2, 'half and half at first');
  // a drag on the sash: the chat narrower by what the pointer moved, the file wider, the share kept in the layout
  const [sx, sy] = await js(`const r = document.querySelector('#groups .sash').getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]`);
  wc.sendInputEvent({ type: 'mouseMove', x: sx, y: sy });
  wc.sendInputEvent({ type: 'mouseDown', x: sx, y: sy, button: 'left', clickCount: 1 });
  for (const dx of [-40, -80, -120]) wc.sendInputEvent({ type: 'mouseMove', x: sx + dx, y: sy, button: 'left', modifiers: ['leftButtonDown'] });
  wc.sendInputEvent({ type: 'mouseUp', x: sx - 120, y: sy, button: 'left', clickCount: 1 });
  await until('the sash moved', async () => (await widths())[0] < l0 - 100);
  const [l1, d1] = await widths();
  near(l1, l0 - 120, 3, 'the chat narrower by the drag');
  near(d1, d0 + 120, 3, 'the file wider by the drag');
  const ratio = await js(`return S.layout.grid.sizes[0]`);
  assert.ok(ratio < 0.5 && Math.abs(ratio - l1 / (l1 + d1)) < 0.02, `the share is kept in the layout: ${ratio}`);
  assert.equal(await js(`return JSON.parse(localStorage.getItem('sloth-prefs')).layout[${JSON.stringify(fx.issue)}].grid.sizes[0]`), ratio, 'and saved for the task');
  await shot('side-by-side');
  // a double-click puts it back to half and half
  wc.sendInputEvent({ type: 'mouseMove', x: sx - 120, y: sy });
  mouseClick(sx - 120, sy, 1);
  mouseClick(sx - 120, sy, 2);
  await until('half and half again', async () => { const [l, d] = await widths(); return Math.abs(l - d) <= 2 && (await js(`return S.layout.grid.sizes[0]`)) === 0.5; });
  // the side bar's sash: dragged 80px wider, then a double-click for its usual 300px
  const side = () => js(`return [Math.round(document.querySelector('#side').getBoundingClientRect().width), S.layout.sideWidth]`);
  assert.deepEqual(await side(), [300, 300]);
  const [rx, ry] = await js(`const r = document.querySelector('#resizer').getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]`);
  wc.sendInputEvent({ type: 'mouseMove', x: rx, y: ry });
  wc.sendInputEvent({ type: 'mouseDown', x: rx, y: ry, button: 'left', clickCount: 1 });
  for (const dx of [30, 60, 80]) wc.sendInputEvent({ type: 'mouseMove', x: rx + dx, y: ry, button: 'left', modifiers: ['leftButtonDown'] });
  wc.sendInputEvent({ type: 'mouseUp', x: rx + 80, y: ry, button: 'left', clickCount: 1 });
  await until('the side bar 80px wider', async () => { const [w, l] = await side(); return Math.abs(w - 380) <= 2 && w === l; });
  wc.sendInputEvent({ type: 'mouseMove', x: rx + 80, y: ry });
  mouseClick(rx + 80, ry, 1);
  mouseClick(rx + 80, ry, 2);
  await until('the usual width again', async () => JSON.stringify(await side()) === '[300,300]');
  wc.sendInputEvent({ type: 'mouseMove', x: 5, y: 400 });
  // the second group goes with its last tab: the chat's group has the window again
  await js(`document.querySelectorAll('.egroup')[1].querySelector('.doc-tab [data-part=close]').click()`);
  await until('one group again, no sash', `document.querySelectorAll('.egroup').length === 1 && !document.querySelector('#groups .sash') && S.layout.grid.group === 'g1'`);
  await closeAllTabs();
});

step('Search: a word found in the task\'s files, by file; Match Case, Whole Word and the regular expression narrow it; a click opens the line; Replace one and Replace All write the files', async () => {
  const dir = path.join(fx.repo, 'zoo'), a = path.join(dir, 'animals.txt'), b = path.join(dir, 'more.txt');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(a, 'a quokka here\nQuokka there\nquokkas everywhere\n');
  fs.writeFileSync(b, 'one QUOKKA\n');
  await openTab('chat');
  key('F', ['control', 'shift']);
  await until('Ctrl+Shift+F: the Search part, the keyboard in its box', `document.querySelector('#activity [data-id="search"]').getAttribute('aria-current') === 'page' && document.activeElement.matches('#search-panel .sr-q')`);
  const said = `document.querySelector('#search-panel .sr-said').textContent`;
  const results = () => js(`return [...document.querySelectorAll('#search-panel .sr-group')].map((g) => [g.querySelector('.sr-name').textContent, g.querySelector('.sr-dir').textContent, g.querySelector('.sr-count').textContent, [...g.querySelectorAll('.sr-hit')].map((x) => x.dataset.line + ':' + x.querySelector('.sr-text').textContent)])`);
  const search = (q) => js(`const i = document.querySelector('#search-panel .sr-q'); i.value = ${JSON.stringify(q)}; i.dispatchEvent(new Event('input', { bubbles: true }))`);
  const toggle = (opt) => click(`#search-panel [data-opt="${opt}"]`);
  const details = `[document.querySelector('#search-panel .sr-inc').getClientRects().length > 0, document.querySelector('#search-panel .sr-exc').getClientRects().length > 0, document.querySelector('#search-panel .sr-more').getAttribute('aria-expanded'), JSON.parse(localStorage.getItem('sloth-prefs')).searchDetails ?? null]`;
  assert.deepEqual(await js(`return ${details}`), [false, false, 'false', null], 'the include and exclude boxes folded behind "…" at first');
  assert.equal(await js(`return document.querySelector('#search-panel .sr-more').dataset.tip`), 'Toggle Search Details');
  await click('#search-panel .sr-more');
  assert.deepEqual(await js(`return ${details}`), [true, true, 'true', true], '"…" shows them, and the window remembers');
  await click('#search-panel .sr-more');
  assert.deepEqual(await js(`return ${details}`), [false, false, 'false', false], 'and folds them again');
  await search('quokka');
  await until('found in two files', `${said} === '4 results in 2 files'`);
  assert.deepEqual(await results(), [['animals.txt', 'zoo', '3', ['1:a quokka here', '2:Quokka there', '3:quokkas everywhere']], ['more.txt', 'zoo', '1', ['1:one QUOKKA']]], 'each file once, its matching lines under it');
  assert.deepEqual(await js(`return [...document.querySelectorAll('#search-panel .sr-hit .sr-match')].map((m) => m.textContent)`), ['quokka', 'Quokka', 'quokka', 'QUOKKA'], 'the match lit in each line');
  await toggle('case');
  await until('Match Case: lower case only', `${said} === '2 results in 1 file'`);
  await toggle('word');
  await until('and Whole Word: "quokkas" is not "quokka"', `${said} === '1 result in 1 file' && document.querySelector('#search-panel .sr-hit').dataset.line === '1'`);
  await toggle('case');
  await toggle('word');
  await toggle('regex');
  await search('quokkas?\\s+e');
  await until('a regular expression', `${said} === '1 result in 1 file' && document.querySelector('#search-panel .sr-hit').dataset.line === '3'`);
  assert.deepEqual(await js(`return [...document.querySelectorAll('#search-panel [data-opt]')].map((b) => [b.dataset.opt, b.getAttribute('aria-pressed')])`), [['case', 'false'], ['word', 'false'], ['regex', 'true']]);
  await toggle('regex');
  await search('quokka');
  await until('all four again', `${said} === '4 results in 2 files'`);
  // a click on a line opens its file at that line
  await js(`[...document.querySelectorAll('#search-panel .sr-hit')].find((x) => x.dataset.line === '2').click()`);
  await until('the file at line 2', `D.code?.getModel()?.uri.path === '/zoo/animals.txt' && D.code.getPosition().lineNumber === 2 && !!document.querySelector('#view-file')?.getClientRects().length`, 10000);
  // Replace: the arrow shows its box; each line then shows the match struck through and the new words after it
  await click('#search-panel .sr-twist');
  await until('the replace box', `!document.querySelector('#search-panel .sr-rep-row').hidden && !!document.querySelector('#search-panel .sr-rep')`);
  await js(`const i = document.querySelector('#search-panel .sr-rep'); i.value = 'wombat'; i.dispatchEvent(new Event('input', { bubbles: true }))`);
  await until('the change shown in each line', `[...document.querySelectorAll('#search-panel .sr-hit')].every((x) => x.querySelector('.sr-old') && x.querySelector('.sr-new')?.textContent === 'wombat')`);
  await shot('search-replace');
  // one line's replace (its button shows on hover): that match only, written to the file; the open tab shows it too
  await js(`[...document.querySelectorAll('#search-panel .sr-hit')].find((x) => x.dataset.line === '2').querySelector('.sr-act[data-act="one"]').click()`);
  await until('one replaced', `${said} === '3 results in 2 files'`);
  assert.equal(fs.readFileSync(a, 'utf8'), 'a quokka here\nwombat there\nquokkas everywhere\n');
  await until('the open file shows it', `D.code.getModel().getLineContent(2) === 'wombat there'`);
  // Replace All asks first, then writes every file
  await js(`window.confirmWas = window.confirm; window.asked = []; window.confirm = (q) => { asked.push(q); return true; }`);
  try {
    await click('#search-panel .sr-all');
    await until('all replaced', `${said} === 'No results found.'`);
    assert.deepEqual(await js(`return asked`), ['Replace 3 matches in 2 files with "wombat"?']);
  } finally { await js(`window.confirm = window.confirmWas`); }
  assert.deepEqual([fs.readFileSync(a, 'utf8'), fs.readFileSync(b, 'utf8')], ['a wombat here\nwombat there\nwombats everywhere\n', 'one wombat\n']);
  await click('#search-panel .sr-twist');
  await search('');
  await closeAllTabs();
  fs.rmSync(dir, { recursive: true });
});

step('Source Control: every changed file once, staged or not, as a tree or a list with their letters; a staged file opens its change against the last commit', async () => {
  const git = (...a) => execFileSync('git', ['-C', fx.repo, '-c', 'user.name=test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8' });
  fs.mkdirSync(path.join(fx.repo, 'docs', 'plan'), { recursive: true });
  fs.writeFileSync(path.join(fx.repo, 'docs', 'guide.txt'), 'how crews are named\n');
  git('add', 'docs/guide.txt');
  git('commit', '-q', '-m', 'add the guide');
  fs.writeFileSync(path.join(fx.repo, 'docs', 'plan', 'steps.txt'), 'one\n');
  git('add', 'docs/plan/steps.txt');
  try {
    await openTab('scm');
    await js(`dispatchEvent(new Event('focus'))`);  // a commit made in a terminal shows when the window is back in front
    const rows = rowWords(':is(#grp-repos, #grp-changes)'), repoLine = `${path.basename(fx.repo)}…/${path.basename(path.dirname(fx.repo))}master*`;
    await until('the staged file in Staged Changes above the others', `${rows} === ${JSON.stringify(`${repoLine} / Staged Changes1 / docs/plan / steps.txtA / Changes2 / app / names.jsU / reminders.jsM`)}`, 10000);
    assert.equal(await js(`return document.querySelector('#activity [data-badge=\"scm\"]').textContent`), '3');
    await shot('scm-tree');
    // as a list: each file with its folder beside it
    // View & Sort, in the title's "...", as VS Code's: the view it is not in
    const viewAs = async (label) => {
      await click('#scm-more');
      await until('the menu', `!!document.querySelector('[role=menu] [aria-haspopup="menu"]')`);
      await js(`[...document.querySelectorAll('[role=menu] [role=menuitem]')].find((b) => b.querySelector('span.flex-1').textContent === 'View & Sort').click()`);
      await until(label, `[...document.querySelectorAll('[role=menu][aria-label="View & Sort"] [role^=menuitem]')].some((b) => b.querySelector('span.flex-1').textContent === ${JSON.stringify(label)})`);
      await js(`document.querySelector('[role=menu][aria-label="View & Sort"] [role^=menuitem]').click()`);
      await until('the menus closed', `!document.querySelector('[role=menu]')`);
    };
    await viewAs('View as List');
    await until('a list', `${rows} === ${JSON.stringify(`${repoLine} / Staged Changes1 / steps.txtdocs/planA / Changes2 / reminders.jsappM / names.jsappU`)}`);
    await viewAs('View as Tree');
    await until('a tree again', `!!document.querySelector('#grp-changes .scm-dir-row')`);
    // a staged file's change is the index against the last commit, as in VS Code
    await click('#grp-changes .scm-file[data-path="docs/plan/steps.txt"]');
    await until('its change', `document.querySelector('.doc-tab:not([data-tab-kind="chat"]).on [data-part=note]')?.textContent === 'Index' && ${diffEd()}?.getModel()?.getValue() === 'one\\n'`, 10000);
  } finally {
    git('rm', '-q', '--cached', 'docs/plan/steps.txt');
    fs.rmSync(path.join(fx.repo, 'docs', 'plan'), { recursive: true });
  }
  await js(`dispatchEvent(new Event('focus'))`);
  await until('only the two changes again', `document.querySelectorAll('#grp-changes .scm-file').length === 2`);
  await closeAllTabs();
});

step('scrolled up in the chat, a floating Latest goes back to the newest message (T033 j)', async () => {
  const chat = `document.querySelector('#chat')`, scrollTo = (top) => js(`${chat}.scrollTop = ${top}; ${chat}.dispatchEvent(new Event('scroll'))`);
  assert.ok(await js(`return ${chat}.scrollHeight > ${chat}.clientHeight + 200`), 'the chat holds more than fits');
  await scrollTo(`${chat}.scrollHeight`);
  await until('at the bottom: no button', `document.querySelector('#new-hint').hidden`);
  const before = await boxes(['#chat', '#composer', '#items']);
  await scrollTo(0);
  await until('scrolled up: Latest shows', `!document.querySelector('#new-hint').hidden && document.querySelector('#new-hint .label').textContent === 'Latest' && document.querySelector('#new-hint .icon').textContent === 'arrow_downward'`);
  const after = await boxes(['#chat', '#composer']);
  assert.deepEqual(after, before.slice(0, 2), 'it floats: the chat and the message box keep their place');
  assert.deepEqual(await js(`const b = document.querySelector('#new-hint').getBoundingClientRect(), c = ${chat}.getBoundingClientRect(), m = document.querySelector('#composer').getBoundingClientRect(); const chip = document.querySelector('#agents-chip'), shown = !!chip?.getClientRects().length;
    return [b.bottom <= m.top, c.right - b.right <= 40, shown ? b.bottom <= chip.getBoundingClientRect().top : c.bottom - b.bottom <= 40]`),
    [true, true, true], 'at the chat\'s bottom right, above the message box and the agents chip');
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

step('a session\'s page has no header while it runs; stopped, its last screen and one card resume it on the model picked there, its own model picked first', async () => {
  const log = path.join(fx.root, 'restart.log'), fake = path.join(fx.root, 'fake-group.sh'), sf = path.join(fx.hcDir, 'states.json');
  fs.writeFileSync(fake, `#!/bin/sh\necho "$@ model=$CLAUDE_GROUP_MODEL_COORDINATOR" >> ${log}\n`, { mode: 0o755 });
  process.env.AI_SLOTH_CLI = fake;
  const model = `document.querySelector('#resume-card [aria-haspopup=menu]')?.value`;
  await click('#grp-team .card[data-role="coordinator"]:not(.smith)');
  await until('the coordinator\'s page, no header and no tools while it runs', `!document.querySelector('#view-peek').hidden && activeTab()?.key === 'session:coordinator' && !document.querySelector('#view-peek .view-head') && !document.querySelector('#peek-session').childElementCount`);
  await until('its screen read while it runs', `document.querySelectorAll('#peek-screen .sl').length > 0`, 8000);
  const was = fs.readFileSync(sf, 'utf8'), st = JSON.parse(was);
  delete st.coordinator;  // its terminal gone: stopped
  fs.writeFileSync(sf, JSON.stringify(st));
  await until('stopped: one row with the model dropdown, its own (opus) picked', `${model} === 'opus'`, 8000);
  await until('its last screen under the row', `document.querySelectorAll('#peek-screen .sl').length > 0`, 8000);
  assert.deepEqual(await js(`return [document.querySelectorAll('#peek-screen .sl').length > 0, document.querySelector('#peek-info').childElementCount, document.querySelector('#peek-say').getClientRects().length,
    document.querySelector('#page-session .sid, #page-session [data-copy-id], #page-session [data-kill]'), document.querySelector('#peek-label').hidden, Math.round(document.querySelector('#resume-card').getBoundingClientRect().height),
    document.querySelector('#resume-card span.flex-1').textContent === 'Coordinator is stopped']`), [true, 0, 0, null, true, 40, true], 'its last screen and one 40px row only: no label, info, message box, session id, copy or stop');
  await shot('t035-session-stopped');
  await click('#resume-card [aria-haspopup=menu]');
  await until('its menu: the three models, opus checked', `${menuWords}.join('|') === 'Opus*|Sonnet|Haiku'`);
  await shot('t037-session-model-menu');
  await js(`${lastMenu}.querySelector('[data-value="haiku"]').click()`);
  await until('haiku picked', `${model} === 'haiku'`);
  assert.equal(fs.existsSync(log), false, 'picking a model restarts nothing');
  await js(`[...document.querySelectorAll('#resume-card button')].find((b) => b.textContent.endsWith('Resume')).click()`);
  await statusIs('restarted', '✓ The coordinator was restarted on haiku. It keeps its history.');
  assert.equal(fs.readFileSync(log, 'utf8'), `resume ${fx.issue} coordinator model=haiku\n`, 'a stop and a resume of that session alone, never group.sh restart');
  delete process.env.AI_SLOTH_CLI;
  fs.writeFileSync(sf, was);
  await until('running again: no card', `!document.querySelector('#peek-session').childElementCount`, 8000);
  assert.deepEqual(await js(`return window.sloth.restartSession('coordinator', 'gpt')`), { ok: false, status: 'Not restarted: this window does not know that session or model.' });
  await click(SESSION_X);
  await until('back to the chat alone', PANEL_SHUT);
});

step('a team member\'s page is a real terminal on its session: it shows what the session prints and takes what is typed; without one the read screen shows as before', async () => {
  fs.writeFileSync(path.join(fx.hcDir, 'attach.txt'), 'TERMINAL OF THE BUILDER\r\nthe run log is at https://example.com/run/77 now\r\n');
  const rows = `(document.querySelector('#peek-term').contentWindow.termText?.() || '')`, term = `document.querySelector('#peek-term').contentWindow`;
  await click('#grp-team .card[data-role="builder"]:not(.smith)');
  await until('the terminal shows the session\'s own words', `document.querySelector('#view-peek').classList.contains('term-live') && (${rows}).includes('TERMINAL OF THE BUILDER')`, 15000);
  assert.deepEqual(await js(`return [document.querySelector('#peek-term').hidden, document.querySelector('#peek-term').closest('#page-session') !== null, document.querySelector('#view-peek').getClientRects().length]`), [false, true, 0],
    'its terminal on its tab\'s page, in place of the read screen');
  assert.deepEqual(await js(`const page = document.querySelector('#page-session').getBoundingClientRect(), t = document.querySelector('#peek-term').getBoundingClientRect();
    return [t.left - page.left, t.top - page.top, page.right - t.right, page.bottom - t.bottom].map(Math.round)`), [0, 0, 0, 0], 'the terminal fills the whole tab, with no message box under it');
  console.log(`     note: the terminal is drawn by ${await js(`return document.querySelector('#peek-term').contentWindow.termDrawnBy`)}`);
  await js(`document.querySelector('#peek-term').contentWindow.onTermInput('hello\\r')`);
  await until('what is typed reaches the session', `(${rows}).includes('got:hello')`, 8000);
  assert.equal(await js(`return typeof document.querySelector('#peek-term').contentWindow.onTermLink`), 'function', 'a link in the terminal is handed to the window');
  // as VS Code's terminal: an address is a link, Ctrl+F finds words in what it shows, wide letters take two columns
  await until('the address line', `(${rows}).split('\\n')[1]?.startsWith('the run log is at')`);
  assert.deepEqual(await js(`return ${term}.termLinksOn(2)`), ['https://example.com/run/77'], 'the address on line 2 is a link');
  await js(`${term}.termFocus()`);
  key('F', ['control']);
  await until('Ctrl+F opens the terminal\'s find box', `!${term}.document.querySelector('#find').hidden && ${term}.document.activeElement.id === 'find-text'`);
  assert.deepEqual(await js(`return ${term}.termFind('BUILDER')`), { open: true, found: 1 });
  await until('it counts the match', `${term}.document.querySelector('#find-count').textContent === '1 of 1'`);
  assert.equal(await js(`return ${term}.termUnicode()`), '11');
  await shot('terminal');
  key('Escape');
  await until('Esc closes the find box, the keys back on the terminal', `${term}.document.querySelector('#find').hidden`);
  await click(SESSION_X);  // Escape belongs to the session while its terminal has the keys
  await until('back to the chat alone, the terminal let go', `${PANEL_SHUT} && !S.terms.size`);
  fs.rmSync(path.join(fx.hcDir, 'attach.txt'));
  await click('#grp-team .card[data-role="builder"]:not(.smith)');
  await until('no terminal to be had: the read screen, as before', `document.querySelectorAll('#peek-screen .sl').length > 0 && !document.querySelector('#view-peek').classList.contains('term-live') && !document.querySelector('#peek-say').getClientRects().length`, 15000);
  await click(SESSION_X);
  await until('back to the chat alone', PANEL_SHUT);
});

step('the Team\'s + is Add member: a new member for this task only (its role text goes to the command\'s stdin); the Team lists sessions only', async () => {
  const kept = [path.join(fx.g, 'group.json'), path.join(fx.hcDir, 'states.json')].map((f) => [f, fs.readFileSync(f)]);
  const fake = path.join(fx.root, 'fake-member.py'), log = path.join(fx.root, 'member.log');
  // a stand-in for the ai_sloth command's member: what the engine does, done to the test's own files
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
else:
    name, base, model = a[3:6]
    if name == "late":
        sys.exit("error: member: " + a[1] + " is not running; resume it first, then add the member")
    j["roles"].append(name)
    j.setdefault("agents", {})[name] = {"role": base, "model": model, "instructions": text, "member": True}
    j["models"][name] = {"model": model, "effort": "medium"}
    st[name] = "idle"
    subprocess.run([os.environ["HC"], "send", a[1] + "-coordinator", "[from the user] I added a team member to this task: " + name], check=True)
    out = "added %s (%s, %s) to %s" % (name, base, model, a[1])
(g / "group.json").write_text(json.dumps(j))
(hc / "states.json").write_text(json.dumps(st))
print(out)
`, { mode: 0o755 });
  process.env.AI_SLOTH_CLI = fake;
  const sent = () => fx.calls().filter((c) => c[0] === 'send' && c[1] === `${fx.issue}-coordinator`).length, before = sent();
  // the + is borderless, like Notepad's, and is one action: Add member, no menu
  assert.deepEqual(await js(`const b = document.querySelector('#team-add'); return [b.getAttribute('aria-label'), getComputedStyle(b).borderTopWidth, !!document.querySelector('#team-menu')]`), ['Add member', '0px', false]);
  await click('#team-add');
  await until('the dialog, on its defaults', `!document.querySelector('#member').hidden`);
  assert.deepEqual(await js(`const icon = document.querySelector('#member-box h2').previousElementSibling.getBoundingClientRect(), title = document.querySelector('#member-box h2').getBoundingClientRect();
    return [document.querySelector('#member-base').value, document.querySelector('#member-model').value, document.querySelector('#member-role').maxLength, [...document.querySelectorAll('#member-box .buttons button')].map((b) => [b.textContent, !!b.querySelector('.icon')]),
      document.querySelector('#member-base').textContent, Math.round(icon.width), icon.right < title.left && Math.abs(icon.top + icon.bottom - title.top - title.bottom) < 4]`),
    ['readonly', 'sonnet', 4000, [['Cancel', false], ['Add member', false]], 'Allowed toRead and reportexpand_more', 24, true], 'the defaults; the 24px icon beside the title on one row');
  // each kind has one short help line under it: M3 supporting text, at most 8 words
  assert.deepEqual(await js(`const base = document.querySelector('#member-base'), says = document.querySelector('#member-base-says');
    const pick = (v) => { base.click(); ${lastMenu}.querySelector('[data-value="' + v + '"]').click(); return says.textContent; };
    const lines = ['tester', 'builder', 'readonly'].map(pick);
    return [lines, lines.every((l) => l.split(/\\s+/).length <= 8), says.classList.contains('text-body-small') && says.classList.contains('text-on-surface-variant')]`),
  [['Runs the tests; changes no code', 'Works like the builder, beside it', 'Reads only; changes no code'], true, true]);
  await shot('t030-member-dialog');
  await click('#member-base');
  await until('Allowed to opens its menu, Read and report checked', `${menuWords}.join('|') === 'Read and report*|Test|Change code (after your approval)'`);
  await shot('t037-member-allowed-menu');
  key('Escape');
  await until('Escape closes the menu alone: the dialog stays, the keyboard back on the field', `!document.querySelector('[role=menu][aria-label="Allowed to"]') && !document.querySelector('#member').hidden && document.activeElement.id === 'member-base'`);
  await choose('#member-model', 'opus');
  await until('Opus picked', `document.querySelector('#member-model').value === 'opus'`);
  await choose('#member-base', 'tester');
  await until('Test picked: the line under it says what a tester does', `document.querySelector('#member-base').value === 'tester' && document.querySelector('#member-base-says').textContent === 'Runs the tests; changes no code'`);
  await choose('#member-base', 'readonly');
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
  await choose('#member-model', 'haiku');
  await click('#member-save');
  await until('added: the dialog closes and the member shows under Team with its dot', `document.querySelector('#member').hidden && document.querySelector('#grp-team .card[data-role="docs"] .dot-only') !== null`, 8000);
  const runs = () => fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(runs().at(-1), [['member', fx.issue, 'add', 'docs', 'readonly', 'haiku'], 'Writes the release notes.\nShort, for customers.'], 'the role text went on stdin, not on the command line');
  assert.equal(sent() - before, 1, 'the coordinator got one message');
  assert.deepEqual(await js(`const r = document.querySelector('#grp-team .card[data-role="docs"]'); return [r.closest('.member').textContent, r.title]`),
    ['○docs', 'Open the docs\'s terminal · allowed to: read and report · haiku · medium'], 'a name and a dot; its card and model in the tooltip');
  // a row starts with its state dot; only a member the user added has a bin; a plain terminal open in the panel is not listed
  await js('openShell()');
  await until('a panel terminal open', `!!document.querySelector('#panel-tabs [data-panel^="term:"]')`, 8000);
  assert.deepEqual(await js(`return [...document.querySelectorAll('#grp-team .member-line')].map((l) => [l.querySelector('.card .who').textContent, !!l.querySelector('.card .dot-only'), !!l.querySelector('.icon-btn[data-ask]')])`),
    [['coordinator', true, false], ['builder', true, false], ['tester', true, false], ['docs', true, true]], 'sessions only, never the panel\'s terminal');
  assert.deepEqual(runs().map((r) => r[0][0]), ['member', 'member'], 'the panel\'s terminal ran no engine command');
  await js(`closeShell(${JSON.stringify(await js(`return document.querySelector('#panel-tabs [data-panel^="term:"]').dataset.panel.slice(5)`))}); Panel.toggle(false)`);
  await shot('t033-team-rows');
  // the bin asks first, in the row; the cross keeps it, the tick deletes it
  await click('#grp-team .icon-btn[data-ask="docs"]');
  await until('asked first, in the row', `document.querySelector('#grp-team .team-ask')?.textContent === 'Delete docs?'`);
  await shot('t033-team-delete-ask');
  await click('#grp-team [data-keep="docs"]');
  await until('the cross keeps it', `!document.querySelector('#grp-team .team-ask') && !!document.querySelector('#grp-team .card[data-role="docs"]')`);
  await click('#grp-team .icon-btn[data-ask="docs"]');
  await click('#grp-team [data-remove="docs"]');
  await until('the member is gone', `!document.querySelector('#grp-team .card[data-role="docs"]')`, 8000);
  assert.deepEqual(runs().at(-1), [['member', fx.issue, 'remove', 'docs'], '']);
  assert.deepEqual(await js(`return window.sloth.removeFromTeam('coordinator')`), { ok: false, status: "this task has no member named 'coordinator' that you added" }, 'the three sessions are never deleted');
  assert.deepEqual(await js(`return window.sloth.removeFromTeam('nobody')`), { ok: false, status: 'This task has no such member.' });
  for (const [f, was] of kept) fs.writeFileSync(f, was);
  delete process.env.AI_SLOTH_CLI;
  await until('the team as it was', `!document.querySelector('#grp-team .card[data-role="docs"]')`, 8000);
});

step('settings: the steps and the side bar groups are the task\'s to set; the settings file sets them for every task; a mistake is said and the usual ones show', async () => {
  const record = path.join(fx.g, 'e2e.json'), config = process.env.CLAUDE_GROUP_CONFIG, staging = path.join(fx.g, 'reports/staging.md');
  const groups = () => js(`return [...document.querySelectorAll('#side .group')].filter((g) => !g.classList.contains('off')).sort((a, b) => a.style.order - b.style.order).map((g) => g.dataset.group)`);
  const stepNames = `[...document.querySelectorAll('#grp-steps li > :first-child')].map((x) => x.children[1].textContent).join()`;
  const always = ['search', 'notepads', 'taskdocs', 'tasknotes', 'skills:aisloth', 'skills:ponytail', 'builtin'];  // Search, the task's Docs and notes, the Rules part and the Skills part (one section per skills folder)
  assert.deepEqual(await groups(), [...always, 'steps', 'repos', 'changes', 'team', 'secrets', 'pad', 'editors', 'files'], 'no setting: every group, in the usual order (Search, the Rules and Skills parts always; Repositories before Changes, Open Editors before Files; the tasks are in the title bar)');
  assert.equal(await js(`return ${stepNames}`), 'Pre-plan,Plan,Build,Test,Review,Done');
  // this task only: two groups in another order, and steps of its own, one reached by a file of its own
  fs.writeFileSync(record, JSON.stringify({ overrides: { side_bar: ['team', 'steps'], steps: ['Plan', { name: 'Staging', when: { file: 'reports/staging.md' } }, 'Done'] } }));
  await until('the side bar and the steps follow the task\'s own setting', `document.querySelector('#side .group[data-group="files"]').classList.contains('off') && ${stepNames} === 'Plan,Staging,Done'`, 8000);
  assert.deepEqual(await groups(), [...always, 'team', 'steps']);
  await openTab('chat');  // Team and Steps share Chats: Team comes first, as the setting orders them
  assert.deepEqual(await js(`return [document.querySelector('#side .group[data-group="team"]').classList.contains('first'), getComputedStyle(document.querySelector('#side .group[data-group="files"]')).display, document.querySelector('#grp-steps [aria-current=step] > button').children[1].textContent]`),
    [true, 'none', 'Plan'], 'the first group shown has no line above it; a group left out is not drawn; the plan is agreed, so Plan is the step now');
  fs.writeFileSync(staging, 'on staging\n');
  await until('a step of the task\'s own is reached when its file is there', `document.querySelector('#grp-steps [aria-current=step] > button')?.children[1].textContent === 'Staging' && document.querySelector('#step-chip').textContent === 'Staging'`, 8000);
  // the Plan step is found by its sign, not its place: it still goes to the plan's message in the chat
  await js(`[...document.querySelectorAll('#items .plan-item')].at(-1).classList.remove('lit')`);
  await js(`document.querySelector('#grp-steps [data-step="0"]').click()`);
  await until('the plan step goes to the plan\'s stage card in the chat', `[...document.querySelectorAll('#items .plan-item')].at(-1).classList.contains('lit')`);
  // every task: the preset the settings file names
  fs.rmSync(record);
  fs.writeFileSync(config, JSON.stringify({ preset: 'lean', presets: { lean: { side_bar: ['files', 'team'], steps: ['Plan', 'Build', 'Done'] } } }));
  await until('the settings file sets them for a task with no setting of its own', `${stepNames} === 'Plan,Build,Done' && document.querySelector('#side .group[data-group="files"]').style.order === '5'`, 8000);
  assert.deepEqual(await groups(), [...always, 'editors', 'files', 'team']);
  // a mistake never breaks the window: it is said at the top, and the usual steps and side bar show
  fs.writeFileSync(config, '{not json');
  await until('a settings file that cannot be read is said', `document.querySelector('#alerts').textContent.includes('A setting cannot be used') && document.querySelectorAll('#grp-steps li').length === 6`, 8000);
  assert.match(await text('#alerts'), /is not valid JSON: the mistake is at line \d+, character \d+\./, 'where the mistake is, in a reader\'s words');
  assert.equal((await groups()).length, always.length + 8);
  await shot('settings-mistake');
  fs.rmSync(config);
  fs.rmSync(staging);
  await until('with the mistake gone the line goes', `!document.querySelector('#alerts').textContent.includes('A setting cannot be used')`, 8000);
});

step('settings pages: a preset\'s team is copied, edited and saved; a mistake saves nothing and says why; steps, approvals and the side bar are set for every task or for this task only', async () => {
  const config = process.env.CLAUDE_GROUP_CONFIG, read = () => JSON.parse(fs.readFileSync(config, 'utf8'));
  const type2 = (selector, value) => js(`const i = document.querySelector(${JSON.stringify(selector)}); i.value = ${JSON.stringify(value)}; i.dispatchEvent(new Event(i.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))`);  // bubbles, as a real keystroke does
  const title = `document.querySelector('#view-settings h1')?.textContent`;
  await openSettings();
  await until('the Team page, on the preset new tasks start with',`!document.querySelector('#view-settings').hidden && ${title} === 'Team' && document.querySelector('[data-preset-pick]').value === 'medium'`);
  assert.deepEqual(await js(`return [!document.querySelector('#composer').getClientRects().length, [...document.querySelectorAll('#view-settings .st-list:not([data-sessions])')[0].querySelectorAll('.st-row b')].map((b) => b.textContent)]`),
    [true, ['Coordinator', 'Builder', 'Tester']], 'no message box on a settings page; the preset\'s sessions are listed');
  // settings are a tab: their page fills the body of the group that shows it, the side bar stays as it was; the way in
  // is the gear at the strip's foot, as in VS Code
  await until('the page has finished sliding in (measured mid-way it sits 3 pixels low)', `document.querySelector('#view-settings').getAnimations().length === 0`);
  assert.deepEqual(await js(`const p = document.querySelector('#view-settings'), v = p.getBoundingClientRect(), b = p.closest('.group-body').getBoundingClientRect(), o = document.querySelector('#settings-open');
    return [...['left', 'right', 'top', 'bottom'].map((k) => Math.abs(v[k] - b[k]) <= 1), document.querySelector('.doc-tab.on').dataset.key, getComputedStyle(p).position, o.parentElement.id, o === o.parentElement.lastElementChild]`),
    [true, true, true, true, 'settings', 'absolute', 'activity', true]);
  await noBackButton('#view-settings');
  // Settings is a side bar view as the rail's parts are: one lit item at a time, matching the side bar
  const sideNow = () => js(`const shows = (s) => !!document.querySelector(s)?.getClientRects().length;
    return [shows('#side-settings') ? 'settings' : document.querySelector('#side-name').textContent, [...document.querySelectorAll('#activity [aria-current]')].map((b) => b.dataset.id),
      getComputedStyle(document.querySelector('#settings-open')).backgroundColor !== 'rgba(0, 0, 0, 0)', !!document.querySelector('.egroup [data-key="settings"]')]`);
  assert.deepEqual(await sideNow(), ['settings', [], true, true], 'the gear: Settings\' side bar, the gear alone lit');
  assert.ok(await js(`return document.querySelector('#side').getBoundingClientRect().right <= document.querySelector('#view-settings').getBoundingClientRect().left`), 'the side bar beside the page');
  await click('#activity nav [data-id="rules"]');
  await until('Rules in the side bar', async () => JSON.stringify(await sideNow()) === JSON.stringify(['Rules', ['rules'], false, true]));
  await click('#activity nav [data-id="code"]');
  await until('then Explorer, the Settings tab still open', async () => JSON.stringify(await sideNow()) === JSON.stringify(['Explorer', ['code'], false, true]));
  await click('.egroup [data-key="settings"]');
  await until('the Settings tab clicked again brings its side bar back', async () => JSON.stringify(await sideNow()) === JSON.stringify(['settings', [], true, true]));
  await click('#activity nav [data-id="code"]');
  await until('the part under Settings\' side bar, clicked, shows rather than folding the side bar', async () => JSON.stringify(await sideNow()) === JSON.stringify(['Explorer', ['code'], false, true]));
  await click('.egroup [data-key="settings"]');
  await until('and Settings again', async () => JSON.stringify(await sideNow()) === JSON.stringify(['settings', [], true, true]));
  assert.deepEqual(await js(`const dd = [...document.querySelectorAll('#view-settings [aria-haspopup=menu], #side-settings [aria-haspopup=menu]')];
    return [document.querySelectorAll('select').length, dd.length >= 1, dd.every((x) => x.lastElementChild.textContent === 'expand_more')]`), [0, true, true], 'no native select: every dropdown is the Material field with its chevron');
  assert.equal(await js(`return !!document.querySelector('${SAVE}')`), false, 'no Save when the page opens: nothing changed');
  // a preset of my own, copied from medium
  await click('[data-row="manage"]');
  await type2('[data-name="newName"]', 'pair');
  await click('[data-preset="copy"]');
  await until('copied, and now shown', `document.querySelector('[data-preset-pick]').value === 'pair' && document.querySelector('.st-said.ok')?.textContent === 'Copied medium to pair.'`);
  // a team without a builder cannot be saved: nothing is written, and the page says which rule
  await click('[data-row="1"]');
  // Save shows only while a value differs from the saved one, and hides again once it is put back
  const save = `!document.querySelector('${SAVE}')`, extra = await js(`return document.querySelector('.st-edit [data-extra]').value`);
  assert.equal(await js(`return ${save}`), true, 'nothing changed: no Save');
  await type2('.st-edit [data-extra]', `${extra} More.`);
  await until('a change: Save shows', `!${save}`);
  await type2('.st-edit [data-extra]', extra);
  await until('put back: Save hides again', `${save}`);
  await click('[data-remove="1"]');
  await click(SAVE);
  await until('not saved, with the reason', `document.querySelector('.st-said.bad')?.textContent.includes('needs at least one session with role builder')`);
  assert.deepEqual(await js(`const s = document.querySelector('.st-said').getBoundingClientRect(), v = document.querySelector('#view-settings').getBoundingClientRect();
    return [s.bottom <= v.bottom, !!document.elementFromPoint(s.left + 2, s.top + s.height / 2)?.closest('.st-said')]`), [true, true], 'the reason is in view at the page\'s foot');
  assert.deepEqual(read().presets.pair.agents.map((a) => a.name), ['coordinator', 'builder', 'tester'], 'a change that is wrong saves nothing');
  // a builder again, with instructions of its own
  await click('[data-add="session"]');
  // a new member is empty: no name, no role, no model, and no instructions or skills until it has a role
  await until('an empty new session, opened', `document.querySelector('.st-edit .st-grid4 [aria-haspopup=menu]')?.value === '' && !document.querySelector('.st-edit [data-extra]')`);
  assert.deepEqual(await js(`return [[...document.querySelectorAll('.st-edit .st-grid4 input, .st-edit .st-grid4 [aria-haspopup=menu]')].map((x) => x.value), document.querySelector('.st-edit .st-grid4 [aria-haspopup=menu]').textContent]`),
    [['', '', '', 'medium'], 'Choose a role…expand_more'], 'no role: the Role dropdown shows its placeholder');
  await shot('settings-new-member');
  await click(SAVE);
  await until('not saved, and says what is missing', `document.querySelector('.st-said.bad')?.textContent === 'Not saved: a new session needs a name and a role.'`);
  await type2('.st-edit .st-grid4 input', 'builder');
  await click('.st-edit .st-grid4 [aria-haspopup=menu]');
  await until('the Role menu: the two roles a helper session may have, none checked', `${menuWords}.join('|') === 'Builder|Tester'`);
  await shot('t037-settings-role-menu');
  await js(`${lastMenu}.querySelector('[data-value="builder"]').click()`);
  await type2('.st-edit .st-grid4 input[list]', 'sonnet');
  await until('its instructions and skills show once it has a role', `document.querySelector('.st-edit [data-extra]')`);
  // the only builder now: its instructions show at once, the built-in builder card, before any save
  await until('its instructions, in full', `document.querySelector('.st-edit [data-card="builder"]')?.value.length > 200 && !document.querySelector('.st-edit [data-card="builder"]').readOnly`);
  assert.equal(await js(`return document.querySelector('.st-edit [data-card="builder"]').value`), fs.readFileSync(path.join(__dirname, '..', '..', 'skill', 'roles', 'builder.md'), 'utf8'));
  await type2('.st-edit [data-extra]', 'Only the api folder.');
  await until('the open row is titled as its fields say', `document.querySelector('.st-row.open .st-v')?.textContent.startsWith('Builder · sonnet')`);
  // its skills: only what this computer has can be added; the one it has is offered
  await choose('.st-edit [data-add-chip="skills"]', 'ponytail:ponytail');
  await until('the skill as a chip', `[...document.querySelectorAll('.st-edit [data-chip]')].map((x) => x.dataset.chip).join() === 'ponytail:ponytail' && !document.querySelector('.st-edit [data-chip][data-missing]')`);
  assert.deepEqual(await js(`return [getComputedStyle(document.querySelector('.st-edit .st-chips')).rowGap, getComputedStyle(document.querySelector('.st-edit > .st-actions')).marginTop]`), ['8px', '8px'], 'rows of chips apart, buttons a little below');
  assert.deepEqual(await js(`return [getComputedStyle(document.querySelector('[data-big="open"]')).borderTopWidth, document.querySelector('[data-add="session"]').dataset.variant]`), ['0px', 'outlined'], 'plain buttons are outlined');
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
  // At every width the menu is at the window's left edge and the page beside it, at least 40px in, centred and 800px wide at most; the
  // foot's hint sits at the page's left under its rows, on the page's own colour (no strip); scrolled anywhere it stays in the view and
  // the page's last row stays above it; Save floats whole inside the page. Checked at the window's own size, 2000x1080 and 900x800.
  // Save shows only while something is unsaved
  const layout = `const b = document.querySelector('.st-savebar'), v = document.querySelector('#view-settings').getBoundingClientRect(), r = b.getBoundingClientRect(), s = document.querySelector('${SAVE}')?.getBoundingClientRect() ?? v;
    const pg = b.closest('.st-page').getBoundingClientRect(), hint = b.lastElementChild.getBoundingClientRect();
    const m = document.querySelector('.st-main'), mr = m.getBoundingClientRect(), centred = Math.abs((pg.left - mr.left) - (mr.left + m.clientWidth - pg.right)) <= 1;
    m.scrollTop = 1e6; const rows = [...b.closest('.st-page').children].filter((x) => x !== b && x.getBoundingClientRect().height);
    const last = rows[rows.length - 1].getBoundingClientRect(), end = b.getBoundingClientRect(); m.scrollTop = 0;
    return [Math.round(pg.left - v.left) >= 40 && centred, pg.width <= 800, Math.round(hint.left - pg.left), s.right <= v.right && s.bottom <= v.bottom && s.left >= v.left, true,
      r.top >= v.top && r.bottom <= v.bottom && r.right <= innerWidth, last.bottom <= end.top, getComputedStyle(b).backgroundColor === getComputedStyle(document.querySelector('#view-settings')).backgroundColor]`;
  const bw = require('electron').BrowserWindow.fromWebContents(wc), size = bw.getContentSize();
  const want = [true, true, 0, true, true, true, true, true];
  const atWidths = async (page) => {
    assert.deepEqual(await js(layout), want, `${page}: the page in the tab, its foot under the rows, Save floating inside it`);
    const sideWas = await js(`return S.layout.sideOpen`);
    for (const [w, hgt, name] of [[2000, 1080, 'wide'], [900, 800, 'narrow']]) {
      bw.setContentSize(w, hgt);
      // settings is a tab beside the side bar now: in a narrow window the side bar is folded to read it, as for any tab
      await js(`setLayout({ ...S.layout, sideOpen: ${name === 'wide' && sideWas} })`);
      await until(`the window is ${w}x${hgt}`, `innerWidth === ${w} && innerHeight === ${hgt}`);
      assert.deepEqual(await js(layout), want, `${page} at ${w}x${hgt}: the page in the tab, its foot under the rows, Save floating inside it`);
      await shot(`settings-${page}-${name}`);
    }
    await js(`setLayout({ ...S.layout, sideOpen: ${sideWas} })`);
    bw.setContentSize(size[0], size[1]);
    await until('the window is back to its size', `innerWidth === ${size[0]} && innerHeight === ${size[1]}`);
  };
  await atWidths('team');
  await shot('settings-team');
  await js(`document.querySelector('.st-main').scrollTop = 1e6`);
  await shot('settings-team-bottom');
  await js(`document.querySelector('.st-main').scrollTop = 0`);
  await click(SAVE);
  await until('saved', `document.querySelector('.st-said.ok')?.textContent === 'Saved preset pair. It applies to tasks you start next.'`);
  assert.deepEqual(read().presets.pair.agents.map((a) => [a.name, a.role, a.instructions || '', a.skills || []]), [['coordinator', 'coordinator', '', []], ['tester', 'tester', '', []], ['builder', 'builder', 'Only the api folder.', ['ponytail:ponytail']]]);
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
  await choose('[data-preset-pick]', 'pair');
  await until('back on my own preset', `document.querySelector('[data-preset-pick]').value === 'pair' && [...document.querySelectorAll('#view-settings .st-list:not([data-sessions])')[0].querySelectorAll('.st-row b')].length === 3`);
  // the steps of that preset: one more, reached when a file of the task appears
  await click('.st-menu [data-id="steps"]');
  await until('the Steps page', `${title} === 'Steps'`);
  await click('[data-add="step"]');
  await until('the new step, opened', `document.querySelectorAll('.st-edit input').length === 2`);
  await js(`const [n, f] = [...document.querySelectorAll('.st-edit input')]; n.value = 'Staging'; n.dispatchEvent(new Event('input', { bubbles: true })); f.value = 'reports/staging.md'; f.dispatchEvent(new Event('input', { bubbles: true }))`);
  await until('the open step is titled as its fields say', `document.querySelector('.st-row.open b').textContent === 'Staging' && document.querySelector('.st-row.open .st-v').textContent === 'When a file appears: reports/staging.md'`);
  await shot('settings-steps');
  await click(SAVE);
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
  // the sections are in the side bar while Settings is shown; the chat gives the side bar its part back
  assert.deepEqual(await js(`return [getComputedStyle(document.querySelector('#side-settings')).display, getComputedStyle(document.querySelector('#side-scroll')).display]`), ['flex', 'none']);
  await click(CHAT_TAB);
  await until('back in the chat, the side bar\'s part again', `document.querySelector('#view-chat').getClientRects().length > 0 && getComputedStyle(document.querySelector('#side-settings')).display === 'none'`);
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
  await click(SAVE);
  await enforced(every('ask-each-time'), 'Hands on, saved for every task');
  // this task only: its position is kept as what differs from what is stored for every task
  await click('.st-scope [data-id="task"]');
  await until('this task only', `document.querySelector('.st-scope [data-id="task"]').getAttribute('aria-checked') === 'true'`);
  await click('#side-settings [data-id="part"]');
  await sleep(300);
  assert.equal(await js(`return document.querySelector('.st-scope [data-id="task"]').getAttribute('aria-checked')`), 'true', 'the page shown, picked again in the side bar, keeps "this task only"');
  await type2('[data-level-slider]', '1');
  await until('Moderate: on this machine by itself, outside every time', `${levelOn} === 'moderate' && ${kindValues} === 'ask,ask,${Array(5).fill('ask-each-time').join()}'`, 8000);
  await shot('settings-part');
  await click(SAVE);
  await enforced({ ...every('ask-each-time'), implement: 'ask', commit: 'ask' }, 'Moderate, saved for this task only');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(fx.g, 'e2e.json'), 'utf8')).overrides.permissions, { implement: 'ask', commit: 'ask' });
  // the bridge holds the task to it before the save's answer reaches the page
  await until('the page says the task has its own', `document.querySelector('.st-said.ok')?.textContent === 'Saved for this task only.' && !!document.querySelector('[data-task-reset="permissions"]')`);
  await click('[data-task-reset="permissions"]');
  await until('the task follows every task again', `!document.querySelector('[data-task-reset]')`);
  // a mix of my own is no position; with every kind never allowed there is none either, and a position changes nothing
  await click('.st-scope [data-id="all"]');
  await until('every task', `document.querySelector('.st-scope [data-id="all"]').getAttribute('aria-checked') === 'true' && ${levelOn} === 'hands'`);
  await choose('[data-kind="commit"]', 'ask');
  await until('a mix of my own', `${levelOn} === 'none' && document.querySelector('[data-level-words]').textContent === 'Your own mix' && document.activeElement.dataset.kind === 'commit'`);
  for (const k of KINDS) await choose(`[data-kind="${k}"]`, 'deny');
  await until('nothing is allowed', `${levelOn} === 'none' && document.querySelector('[data-level-words]').textContent === 'Nothing is allowed'`);
  await type2('[data-level-slider]', '2');
  assert.equal(await js(`return ${kindValues}`), Array(7).fill('deny').join(), 'a kind that is never allowed stays so under any position');
  // only the kinds on this machine open, both asked once: the strictest position that fits is the one shown
  await choose('[data-kind="implement"]', 'ask');
  await choose('[data-kind="commit"]', 'ask');
  await until('the strictest fitting position', `${levelOn} === 'moderate'`);
  for (const k of KINDS) await choose(`[data-kind="${k}"]`, 'ask');
  await until('back to the widest', `${levelOn} === 'vibe'`);
  await click(SAVE);
  await enforced(every('ask'), 'back to asking once, for every task');
  await click('.st-scope [data-id="task"]');
  await until('this task only', `document.querySelector('.st-scope [data-id="task"]').getAttribute('aria-checked') === 'true'`);
  await choose('[data-kind="slack-message"]', 'deny');
  await click(SAVE);
  await until('saved for this task', `document.querySelector('.st-said.ok')?.textContent === 'Saved for this task only.'`);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(fx.g, 'e2e.json'), 'utf8')).overrides.permissions, { 'slack-message': 'deny' }, 'only what this task itself says is kept');
  assert.equal((await call('state', { since: null })).permissions['slack-message'], 'deny');
  await click('[data-task-reset="permissions"]');
  await until('the task follows every task again', `!document.querySelector('[data-task-reset]') && document.querySelector('[data-kind="slack-message"]').value === 'ask'`);
  // Skills and rules is gone: a member's instructions and skills are on the Team page
  assert.deepEqual(await js(`return [...document.querySelectorAll('.st-menu [role=option]')].map((b) => b.dataset.id)`), ['team', 'part', 'steps', 'connections', 'tasks', 'appearance', 'back'].filter((x) => x !== 'back'));
  // a copy of pair with a role card of its own becomes a folder; the card can be reset to the built-in one
  const dir = path.join(fx.root, 'presets', 'pairdir');
  await click('.st-menu [data-id="team"]');
  await until('the Team page', `${title} === 'Team'`);
  await click('[data-row="manage"]');
  await type2('[data-name="newName"]', 'pairdir');
  await click('[data-preset="copy"]');
  await until('the copy, shown', `document.querySelector('[data-preset-pick]').value === 'pairdir'`);
  await click('[data-row="1"]');
  await until('its tester', `document.querySelector('[data-card="tester"]')`);
  await type2('[data-card="tester"]', 'Test the api folder only.\n');
  await click(SAVE);
  for (let i = 0; i < 80 && !fs.existsSync(path.join(dir, 'roles', 'tester.md')); i++) await sleep(100);
  assert.equal(fs.readFileSync(path.join(dir, 'roles', 'tester.md'), 'utf8'), 'Test the api folder only.\n');
  await until('the card can be reset', `!!document.querySelector('[data-card-reset="tester"]')`);
  await click('[data-card-reset="tester"]');
  await until('the built-in card again', `document.querySelector('.st-said.ok')?.textContent.includes('built-in one again')`);
  assert.equal(fs.existsSync(path.join(dir, 'roles', 'tester.md')), false);
  // Connections: a task platform, messages, and other tools from what this computer has
  await click('.st-menu [data-id="connections"]');
  await until('the Connections page, on the copy', `${title} === 'Connections' && !!document.querySelector('[data-connection="task_platform"]')`);
  await choose('[data-connection="task_platform"]', 'linear');
  await choose('[data-connection="messages"]', '');
  await choose('[data-add-chip="tools"]', 'agent-smith');
  await until('the tool as a chip', `[...document.querySelectorAll('[data-chips="tools"] [data-chip]')].map((x) => x.dataset.chip).join() === 'agent-smith'`);
  await shot('settings-connections');
  await click(SAVE);
  await until('saved', `document.querySelector('.st-said.ok')?.textContent === 'Saved preset pairdir. It applies to tasks you start next.'`);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'preset.json'), 'utf8')).connections, { task_platform: 'linear', messages: null, tools: ['agent-smith'] });
  // a built-in preset takes connections too, kept in the settings file; set back to none after
  await choose('[data-preset-pick]', 'medium');
  await until('built in, and open to change', `!document.querySelector('[data-connection="messages"]').disabled`);
  for (const slack of ['slack', '']) {
    await choose('[data-connection="messages"]', slack);
    await until('changed: Save shows', `!!document.querySelector('${SAVE}')`);
    await click(SAVE);
    await until('saved', `document.querySelector('.st-said.ok')?.textContent.startsWith('Saved preset medium.')`);
    await until('Medium keeps its connections in the settings file', async () => read().presets.medium.connections.messages === (slack || null));
    await js(`document.querySelector('.st-said').remove()`);  // so the next save's line is the one waited for
  }
  // a skill this computer lacks: said before a task starts, and nothing starts until the user decides
  const ov = await call('settings_get', {}), pd = ov.presets.find((p) => p.name === 'pairdir');
  assert.equal((await call('settings_do', { action: 'preset_save', data: { name: 'pairdir', steps: pd.steps,
    agents: pd.agents.map(({ role_text, instructions_full, instructions_changed, ...a }) => (a.name === 'tester' ? { ...a, skills: ['not-here'] } : a)) } })).ok, true);
  assert.deepEqual(await call('settings_check', { preset: 'pairdir' }), { missing_skills: ['not-here'], missing_tools: [] });
  await click(CHAT_TAB);
  await until('back in the chat', `document.querySelector('#view-chat').getClientRects().length > 0`);
  await markPreset();
  await click('#task-manage');
  await until('the Tasks box, with its preset dropdown', `!document.querySelector('#tasks').hidden && ${freshPreset}`);
  await choose('#task-preset', 'pairdir');
  await js(`S.newFolder = ${JSON.stringify(fx.root)}`);
  await click('#task-start');
  await until('the warning, before anything starts', `document.querySelector('#tasks-said .st-warn')?.textContent.startsWith('Not on this computer: skill not-here.')`);
  await shot('start-warning');
  await click('[data-start="cancel"]');
  await until('cancelled: nothing said, nothing started', `!document.querySelector('#tasks-said .st-warn')`);
  key('Escape');
  await until('the box closes', `document.querySelector('#tasks').hidden`);
  fs.rmSync(path.join(fx.root, 'presets'), { recursive: true, force: true });
  await openSettings();
  await until('the settings again',`!document.querySelector('#view-settings').hidden`);
  // for every task: the preset new tasks start with, and a side bar without the Files group; this window follows at once
  await click('.st-menu [data-id="tasks"]');
  await until('the Tasks page', `${title} === 'Tasks'`);
  await click('[data-row="bar"]');
  await click('[data-group-toggle="files"]');
  await choose('[data-default]', 'pair');
  await shot('settings-tasks');
  await click(SAVE);
  await until('saved for every task, and this window\'s side bar follows', `document.querySelector('#side .group[data-group="files"]').classList.contains('off')`, 8000);
  assert.deepEqual([read().preset, read().side_bar.includes('files'), read().side_bar.length], ['pair', false, 6]);
  await click(CHAT_TAB);
  await until('back in the chat, with its message box', `document.querySelector('#view-chat').getClientRects().length > 0 && !document.querySelector('#composer').hidden`);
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
  await markPreset();
  await click('#task-manage');
  await until('the Tasks box lists both', `[...document.querySelectorAll('#tasks-list .task-line b')].map((b) => b.textContent).join() === 'e2e,two'`);
  assert.match(await text('#tasks-list [data-line="sloth-e2e"]'), /open here/);
  assert.equal(await js(`return document.querySelector('#tasks-list [data-line="sloth-e2e"] [data-act="ask"]')`), null, 'the task that is open cannot be removed from here');
  // stop and remove are drawn icons that still say what they do
  assert.deepEqual(await js(`return ['stop', 'ask'].map((a) => { const b = document.querySelector('#tasks-list [data-line="sloth-two"] [data-act="' + a + '"]'); return [b.getAttribute('aria-label'), b.dataset.tip === b.getAttribute('aria-label'), !!b.querySelector('svg'), b.textContent]; })`),
    [['Stop this task. Everything is kept', true, true, ''], ['Remove this task', true, true, '']]);
  // open, logs and show are drawn icons too, named in their label
  assert.deepEqual(await js(`return ['open', 'logs', 'show'].map((a) => { const b = document.querySelector('#tasks-list [data-line="sloth-two"] [data-act="' + a + '"]'); return [b.getAttribute('aria-label'), b.dataset.tip === b.getAttribute('aria-label'), !!b.querySelector('svg')]; })`),
    [['Open this task here', true, true], ['Show its log', true, true], ['Show in the side bar', true, true]]);
  await click('#tasks-list [data-line="sloth-two"] [data-act="stop"]');
  await until('stopped through the command', `document.querySelector('#tasks-said').textContent === 'two: Stopped. Everything is kept; resume brings it back.'`);
  assert.equal(fs.readFileSync(log, 'utf8'), 'stop sloth-two no_window=1\n');
  await click('#tasks-list [data-line="sloth-two"] [data-act="show"]');
  await until('now in the side bar too', `[...document.querySelectorAll('#grp-tasks .task-row')].map((r) => r.dataset.task).join() === 'sloth-e2e,sloth-two'`);
  // the new task's preset: a dropdown of names on the New task line, right after the folder button; nothing else
  await until('the preset dropdown', freshPreset);
  await click('#task-preset');
  await until('the presets are listed, the one new tasks start with checked', `${menuWords}.length === 3`);
  assert.deepEqual(await js(`return [[...${lastMenu}.querySelectorAll('[role=menuitemradio]')].map((o) => [o.dataset.value, o.querySelector('.flex-1').textContent, o.getAttribute('aria-checked')]),
    document.querySelector('#task-pick').nextElementSibling.id, !!document.querySelector('#task-presets, #task-settings')]`),
    [[['low', 'Small', 'false'], ['medium', 'Medium', 'true'], ['high', 'Large', 'false']], 'task-preset', false]);
  await shot('settings-start-box');
  await click('#task-preset');
  await until('the menu closes on a second click', `!document.querySelector('[role=menu][aria-label="Preset the new task starts with"]')`);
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
  await until('the same window is on the other task', `document.querySelector('#issue-key')?.textContent === 'two' && document.querySelector('#task')?.textContent === 'Second task' &&document.querySelector('#grp-tasks .task-row.current')?.dataset.task === 'sloth-two'`, 15000);
  assert.equal(windows.size, 1, 'no second window was opened');
  await click('#grp-tasks .task-row[data-task="sloth-e2e"]');
  await until('and back', `document.querySelector('#issue-key')?.textContent === 'PLA-9999' && document.querySelector('#task')?.textContent === 'Reminder emails name the wrong technician' && document.querySelectorAll('#items .item').length > 3`, 15000);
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
  // a new task whose folder the app makes: init_worktree's four questions as a form, each saved group a preset
  const wtc = path.join(fx.root, 'worktree');
  fs.mkdirSync(path.join(wtc, 'repos'), { recursive: true });
  fs.writeFileSync(path.join(wtc, 'groups'), 'grp web api\n');
  fs.writeFileSync(path.join(wtc, 'repos', 'web.conf'), 'URL=/nowhere/web.git\nFRONTEND=yes\nSECRETS="\napp.cfg|saved/web.cfg\n"\n');
  fs.writeFileSync(path.join(wtc, 'repos', 'api.conf'), 'URL=/nowhere/api.git\nSECRETS="\n.env|\n"\n');
  fs.writeFileSync(fake, `#!/bin/sh\necho "$@ no_window=$AI_SLOTH_NO_WINDOW" >> ${log}\ncat > ${log}.stdin\n`, { mode: 0o755 });
  await click('#task-make');
  await until('the New task page opens as a tab, the Tasks box gone', `document.querySelector('[data-tab-kind="newtask"]')?.getAttribute('aria-selected') === 'true' && document.querySelector('#tasks').hidden && document.querySelector('.view-newtask h1')?.textContent === 'New task'`);
  const repos = `[[...document.querySelectorAll('#nt-groups [data-group]')].map((c) => c.dataset.group + (c.getAttribute('aria-pressed') === 'true' ? '*' : '')).join('+'), [...document.querySelectorAll('#nt-repos [data-repo]')].map((c) => c.dataset.repo).join('+'), document.querySelector('#nt-add')?.disabled].join()`;
  await until('the first saved group chosen, its repositories as chips, nothing more to add', `${repos} === 'grp*,web+api,true'`, 8000);
  const howOf = `[...document.querySelectorAll('#nt-files .nt-file')].map((r) => r.dataset.key + ':' + r.dataset.how + ':' + r.querySelector('[data-how][aria-pressed="true"]').dataset.how).join()`;
  await until('each chosen repository\'s settings files, copied by default from where its preset says', `${howOf} === 'web/app.cfg:copy:copy,api/.env:skip:skip'`, 8000);
  await click('#nt-repos [data-repo="api"] button');
  await until('a repository taken away: the group lets go, its files go', `${repos} === 'grp,web,false' && ${howOf} === 'web/app.cfg:copy:copy'`, 8000);
  await click('#nt-add');
  await until('Add lists the repositories not chosen', `[...document.querySelectorAll('[role="menu"][aria-label="Add a repository"] [role="menuitem"]')].map((m) => m.textContent).join() === 'folderapi'`);
  await click('[role="menu"][aria-label="Add a repository"] [role="menuitem"]');
  await until('added back: the group is whole again', `${repos} === 'grp*,web+api,true' && ${howOf} === 'web/app.cfg:copy:copy,api/.env:skip:skip'`, 8000);
  await click('#nt-files [data-key="api/.env"] [data-how="paste"]');
  await until('pasted: its box shows, the other choices let go', `${howOf} === 'web/app.cfg:copy:copy,api/.env:paste:paste' && !document.querySelector('#nt-files [data-key="api/.env"] textarea').closest('label').hidden`);
  assert.deepEqual(await js(`const l = [...document.querySelectorAll('#nt-files [data-key="api/.env"] label')].map((x) => x.firstChild.textContent); return [l, l.every((w) => w.split(/\\s+/).length <= 8)]`),
    [['File to copy, from the tasks folder', 'Content, kept only in the task folder'], true], 'a settings file\'s two fields have short labels, at most 8 words');
  await js(`document.querySelector('#nt-files [data-key="api/.env"] textarea').value = 'K=1'`);
  await js(`document.querySelector('#nt-task').value = 'https://linear.app/x/issue/PLA-77/thing'`);
  await click('#nt-root-pick');
  await until('the folder that holds tasks/', `document.querySelector('#nt-root').textContent === ${JSON.stringify(fx.repo)}`);
  await shot('new-task-page');
  await click('#nt-start');
  for (let i = 0; i < 100 && !last().startsWith('start https://'); i++) await sleep(100);
  assert.equal(last(), `start https://linear.app/x/issue/PLA-77/thing --repos grp --services yes --root ${fs.realpathSync(fx.repo)} --preset medium --answers - no_window=1`);
  for (let i = 0; i < 50 && !fs.readFileSync(`${log}.stdin`, 'utf8').endsWith('}'); i++) await sleep(100);
  assert.deepEqual(JSON.parse(fs.readFileSync(`${log}.stdin`, 'utf8')), { 'web/app.cfg': { from: 'saved/web.cfg' }, 'api/.env': { text: 'K=1' } }, 'the settings files\' answers go on its stdin, a pasted one never on its command line');
  await click('[data-close="newtask"]');
  await until('the page closed', `!document.querySelector('[data-tab-kind="newtask"]')`);
  // the settings tab shown after it reads the settings and takes the focus once, so the chat is asked for until it stays
  await until('back in the chat', `go('chat') && document.querySelector('#view-chat').getClientRects().length > 0 && S.view === 'chat'`);
});

step('T036: a session\'s permission prompt shows as a card in the chat: which session, the command as given, Deny and Allow; the answer goes to its hook once', async () => {
  const dir = path.join(fx.g, 'permissions');
  fs.mkdirSync(dir, { recursive: true });
  const ask = (id, role, what, description) => fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify({ id, role, tool: 'Bash', what, description, at: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), wait: 45 }));
  ask('p900-builder', 'builder', 'npm run e2e -- --grep reminders', 'Run the end-to-end tests');
  await until('the card in the chat, waiting, with the command as given', `(() => { const r = [...document.querySelectorAll('#items .perm-row')].at(-1); return r && r.classList.contains('state-waiting') && r.querySelector('.title').textContent === 'The builder asks to use Bash' && r.querySelector('.perm-what').textContent === 'npm run e2e -- --grep reminders' && r.querySelector('.ap-why').textContent === 'Run the end-to-end tests'; })()`, 6000);
  assert.deepEqual(await js(`const r = [...document.querySelectorAll('#items .perm-row')].at(-1); return [[...r.querySelectorAll('.perm-acts button')].map((b) => b.textContent), r.querySelector('[data-role="warn"]').textContent, document.querySelector('#bell').getAttribute('aria-label').includes("the builder's permission")]`),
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
  // (a folded group's header may move up or down as the open ones take the height, never sideways nor in size)
  await steady('side-bar', [['#side-toggle', [1, 3, 4, 6]], ['#bell', [1, 2, 3, 4, 6]], ['.tab-bar', [1, 4]]], () => click('#side-toggle'), () => click('#side-toggle'));
  await until('side bar shown', async () => !(await hidden()));
  await openTab('notes');
  await steady('group-fold', [['#secret-add', [0, 2, 4, 6]], ['#side', [0, 2, 6]], ['.group[data-group="secrets"] .side-title', [4]]],
    () => click('.group[data-group="secrets"] .fold'), () => click('.group[data-group="secrets"] .fold'));
  await openTab('chat');
  await steady('member-fold', ['#grp-team .member-line', '#grp-team .member-line .twist'],
    () => click('#grp-team .member-line .twist'), () => click('#grp-team .member-line .twist'));
  // a dialog over the page moves nothing under it
  await steady('help', ['#box', '#bell', '#chat'], () => js(`toggleHelp(true)`), () => js(`toggleHelp(false)`));
  // the footer's mode chip: one width whatever it says, so the item beside it never moves
  const chips = await js(`const c = document.querySelector('#mode-chip'), was = c.textContent;
    const out = MODE_LEVELS.map((l) => { c.textContent = l.chip; return [c.getBoundingClientRect().width, c.nextElementSibling.getBoundingClientRect().left].map(Math.round); });
    c.textContent = was; return out;`);
  assert.equal(chips.length, 3);
  for (const [w, l] of chips) { near(w, chips[0][0], 1, 'the mode chip\'s width'); near(l, chips[0][1], 1, 'the item beside the mode chip'); }
  // the changes page: the switch on either side, the find bar open, a pointer over a button
  await js(`[...document.querySelectorAll('#grp-changes .scm-file')].find((f) => f.dataset.path === 'app/reminders.js').click()`);
  await until('the diff', `!document.querySelector('#view-diff').hidden && ${DIFF}?.getLineChanges()?.length === 2`, 10000);
  // the view toggle is one button that changes in place, nothing beside it moves
  const SWITCH = ACT('diff-view');
  const head = [SUBMIT, SWITCH, ACT('split'), ACT('tabs'), '.egroup.focus .tab-bar'];
  const flip = () => click(SWITCH);
  await steady('diff-switch', head, flip, flip);
  await steady('find-open', [SUBMIT, SWITCH, '.egroup.focus .tab-bar'],
    async () => { await js(`${diffEd()}.focus()`); key('F', ['control']); }, () => js(`document.querySelector('#diff-body .find-widget [aria-label^="Close"]').click()`));
  await until('the editor\'s find closes', `!document.querySelector('#diff-body .find-widget.visible')`);
  const [two] = await boxes([SWITCH]);
  await steady('hover', head, async () => { wc.sendInputEvent({ type: 'mouseMove', x: two[0] + 10, y: two[5] }); });
  wc.sendInputEvent({ type: 'mouseMove', x: 5, y: 400 });
  await js(`go('chat')`);
});

step('the chat\'s top holds no empty rows: with nothing to warn about the alert strip takes no space, and the title bar is the one bar above the tabs', async () => {
  const roles = ['coordinator', 'builder', 'tester'], file = (r) => path.join(fx.hcDir, `${fx.issue}-${r}.screen`);
  const keep = roles.filter((r) => fs.existsSync(file(r))).map((r) => [r, fs.readFileSync(file(r), 'utf8')]), was = fs.readFileSync(path.join(fx.hcDir, 'states.json'), 'utf8');
  for (const r of roles) screen(r, `${RULE}\n● working on it\n`);
  states({ coordinator: 'working', builder: 'idle', tester: 'idle' });
  try {
    await until('nothing to warn about', `!document.querySelector('#alerts').childElementCount`, 10000);
    const [alerts, height] = await js(`return [getComputedStyle(document.querySelector('#alerts')).display, document.querySelector('.egroup').getBoundingClientRect().top]`);
    assert.equal(alerts, 'none', 'the empty rows take no space');
    assert.equal(height, 36, `the chat's card, tabs first, starts right under the 36px title bar: no task header between them (${height}px)`);
    await shot('header-no-alerts');
  } finally {
    for (const r of roles) fs.rmSync(file(r), { force: true });
    for (const [r, text] of keep) screen(r, text);
    fs.writeFileSync(path.join(fx.hcDir, 'states.json'), was);
  }
});

// ---- T024 (tester-ui-checks): DESIGN.md's button rules, and the side bar showing names and state only ----
step('a dialog\'s footer is words only, Cancel then the main action at one height, and no × (Cancel and Esc close it); side bar buttons are borderless, one size, in one right column; rows show no owner or date', async () => {
  await click('#secret-add');
  await until('the dialog', `!document.querySelector('#secret').hidden`);
  const foot = await js(`return [...document.querySelectorAll('#secret-box .buttons button')].map((b) => { const r = b.getBoundingClientRect(); return [b.textContent.trim(), !!b.querySelector('.icon'), Math.round(r.height), Math.round(r.left)]; })`);
  assert.deepEqual(foot.map(([t, svg]) => [t, svg]), [['Cancel', false], ['Save', false]], 'two word buttons, Cancel first');
  assert.equal(foot[0][2], foot[1][2], 'Cancel and Save are one height');
  assert.ok(foot[0][3] < foot[1][3], 'Save, the main action, is on the right');
  assert.deepEqual(await js(`return [...document.querySelectorAll('#secret-box button')].filter((b) => b.querySelector('.icon')).map((b) => b.id)`), ['secret-show', 'secret-shared'], 'the only icons are the value\'s eye and the tick box: no ×');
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
  assert.ok(sideBtns.length >= 3, `side bar buttons found: ${JSON.stringify(sideBtns)}`);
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
  await until('lit under the pointer', `${lit}[1] === 'oklch(0.914 0.00205381 219.773)'`).catch(async (e) => { throw new Error(`${e.message}: ${JSON.stringify(await js(`return ${lit}`))}`); });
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
  assert.deepEqual(await js(`const v = document.querySelector('#view-pad'); return [v.querySelector('.view-head'), v.querySelectorAll('.head-tools').length, !!v.querySelector('[aria-label="Back to the chat"]')]`), [null, 1, false],
    'no header row on the note page: one floating group (its find box), no back button');
  await openTab('chat');
});

step('every bar has one centre line: each icon and word within 1px of it; the title bar is padded evenly and the status bar runs edge to edge; no icon-only button has a border', async () => {
  await until('the chat', `document.querySelector('#view-chat').getClientRects().length > 0`);
  // the boxes a bar lines up: its flex items, and inside a flex or grid item its own items (a button's drawing, a fold's words)
  // (a link that does not fit wraps under the status bar's edge, out of sight: app.css #links leaves it out whole)
  const offCentre = await js(`
    const gone = (el, c) => getComputedStyle(el).overflowY !== 'visible' && c.getBoundingClientRect().top >= el.getBoundingClientRect().bottom;
    const items = (el) => [...el.children].flatMap((c) => { const st = getComputedStyle(c);
      if (!c.getClientRects().length || st.visibility === 'hidden' || /absolute|fixed/.test(st.position) || gone(el, c)) return [];
      return /flex|grid/.test(st.display) && c.children.length ? items(c) : [c]; });
    const bars = ['#titlebar', '.tab-bar', '#statusbar', '#side-head', '.group[data-group="secrets"] .side-title', '.group[data-group="team"] .side-title', '#grp-team .row', '#settings-open'];
    return bars.flatMap((sel) => [...document.querySelectorAll(sel)].filter((b) => b.getClientRects().length).flatMap((bar) => {
      const r = bar.getBoundingClientRect(), st = getComputedStyle(bar);
      const mid = (r.top + parseFloat(st.borderTopWidth) + parseFloat(st.paddingTop) + r.bottom - parseFloat(st.borderBottomWidth) - parseFloat(st.paddingBottom)) / 2;
      return items(bar).map((c) => { const b = c.getBoundingClientRect(); return [sel, c.id || c.className?.baseVal || c.className || c.tagName, Math.round(((b.top + b.bottom) / 2 - mid) * 10) / 10]; })
        .filter(([, , off]) => Math.abs(off) > 1);
    }));`);
  assert.deepEqual(offCentre, [], 'items off their bar\'s centre line');
  assert.deepEqual(await js(`const mid = (r) => (r.top + r.bottom) / 2; return [...document.querySelectorAll('#win-ctl button')].map((b) => { const g = b.querySelector('svg').getBoundingClientRect(), r = b.getBoundingClientRect();
    return [b.dataset.win, Math.round(r.width), Math.round(r.height), Math.round(g.width), Math.round(g.height), Math.abs(mid(g) - mid(r)) <= 0.5]; })`),
  [['min', 28, 28, 10, 10, true], ['max', 28, 28, 10, 10, true], ['close', 28, 28, 10, 10, true]], 'the window\'s buttons: one drawn set, each 10px in the same 28px button, on its centre');
  // the title bar: the logo as far from the left, the top and the bottom as the close button is from the right
  const [bar, logo, close] = await boxes(['#titlebar', '#brand svg', '#win-ctl [data-win="close"]']);
  near(logo[0] - bar[0], bar[2] - close[2], 1, 'the title bar\'s left and right padding');
  near(logo[1] - bar[1], logo[0] - bar[0], 1, 'the title bar\'s top and side padding');
  const [sb, mode] = await boxes(['#statusbar', '#mode-chip']), lastRight = await js(`return [...document.querySelectorAll('#statusbar [data-item]')].filter((x) => x.getClientRects().length).at(-1).getBoundingClientRect().right`);
  assert.deepEqual([sb[4], sb[0], mode[0] - sb[0], Math.round(sb[2] - lastRight) >= 8, await js(`return [innerWidth - ${sb[2]}, innerHeight - ${sb[3]}]`)], [24, 0, 8, true, [0, 0]]);
  // a border is for words: every button that is only a drawing has none
  assert.deepEqual(await js(`return [...document.querySelectorAll('button')].filter((b) => b.getClientRects().length && b.querySelector('svg') && !b.textContent.trim() && getComputedStyle(b).borderTopWidth !== '0px').map((b) => b.id || b.getAttribute('aria-label'))`), [], 'icon-only buttons with a border');
  assert.equal(await js(`return document.querySelector('#mode-chip').classList.contains('bg-primary-container')`), true, 'the mode is the status bar\'s filled pill');
  const look = (sel) => js(`const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const c = getComputedStyle(e); return [c.textTransform, c.fontSize, c.fontWeight]`);
  assert.deepEqual(await look('.group[data-group="secrets"] .fold-name'), ['none', '13px', '700'], 'a side bar header');
  // the boxes over the chat are solid and end above the message box
  assert.deepEqual(await js(`return ['#build-pin', '#step-notes'].map((s) => getComputedStyle(document.querySelector(s)).backgroundColor)`), Array(2).fill('rgb(17, 20, 21)'));
  const [boxTop] = (await boxes(['#composer']))[0].slice(1, 2);
  for (const sel of ['#build-pin', '#step-notes']) { const b = (await boxes([sel]))[0]; if (b && b[4]) assert.ok(b[3] <= boxTop, `${sel} ends above the message box`); }
  await shot('t024-bars');
});

// ---- 1.1.0: the activity strip, as VS Code's: one icon per part of the side bar ----
step('the activity strip picks the side bar\'s part, each a drawing with its name in the tooltip: a part shows its own groups only, switching moves nothing else, a click on the part shown folds the side bar, Chats has a dot while a session works, Source Control counts every change, and the part is kept for the task', async () => {
  assert.deepEqual(await js(`return [...document.querySelectorAll('#activity [data-id], #settings-open')].map((b) => [b.dataset.id || b.id, b.getAttribute('aria-label').split(':')[0], b.querySelector('.icon').textContent])`),
    [['chat', 'Chats', 'forum'], ['code', 'Code', 'folder_open'], ['search', 'Search', 'search'], ['scm', 'Source control', 'fork_right'], ['notes', 'Notes', 'description'], ['rules', 'Rules', 'gavel'], ['skills', 'Skills', 'psychology'], ['settings-open', 'Settings (ctrl+,)', 'settings']], 'seven parts, then the gear');
  const shownGroups = () => js(`return [...document.querySelectorAll('#side-scroll .group')].filter((g) => g.getClientRects().length).map((g) => g.dataset.group).sort()`);
  const fixed = ['#main', '#activity', '#settings-open', '#side'];  // a part of one section shows that section's header in place of #side-head
  const before = await boxes(fixed);
  for (const [part, own] of [['code', ['editors', 'files']], ['search', ['search']], ['scm', ['changes', 'repos']], ['notes', ['pad', 'secrets', 'taskdocs', 'tasknotes']], ['rules', ['notepads']], ['skills', ['builtin', 'skills:aisloth', 'skills:ponytail']], ['chat', ['steps', 'team']]]) {  // Chat last: it is the part shown now, and its click brings the chat's tab to the front
    await click(`#activity [data-id="${part}"]`);
    await until(`the ${part} part`, `document.querySelector('#activity [data-id="${part}"]').getAttribute('aria-current') === 'page'`);
    assert.deepEqual(await js(`return [...document.querySelectorAll('#activity [data-id]')].map((b) => [b.dataset.id, b.getAttribute('aria-current')])`),
      ['chat', 'code', 'search', 'scm', 'notes', 'rules', 'skills'].map((x) => [x, x === part ? 'page' : null]), `only ${part} is lit`);
    assert.deepEqual(await shownGroups(), own, `the ${part} part shows only its groups`);
    assert.deepEqual(await boxes(fixed), before, `opening ${part} moves nothing outside the side bar's list; Tasks stays at the bottom`);
    await shot(`act-${part}`);
  }
  // a click on the part already shown folds the side bar, as in VS Code (Chat too, once the chat's tab is in front); a click again brings it back on that part
  await click('#activity [data-id="chat"]');
  await until('the side bar folded', `document.querySelector('#app').classList.contains('side-hidden') && S.layout.sideOpen === false`);
  await until('folded away: the cards start one gap from the strip', `!document.querySelector('#side').getClientRects().length && Math.round(document.querySelector('#main').getBoundingClientRect().left) === Math.round(document.querySelector('#activity').getBoundingClientRect().right) + 4`);
  assert.deepEqual(await js(`return [document.querySelectorAll('#activity [aria-current]').length, JSON.parse(localStorage.getItem('sloth-prefs')).layout[${JSON.stringify(fx.issue)}].sideOpen]`), [0, false]);
  await shot('act-folded');
  await click('#activity [data-id="chat"]');
  await until('back, on Chat', `!document.querySelector('#app').classList.contains('side-hidden') && S.layout.activity === 'chat' && document.querySelector('#activity [data-id="chat"]').getAttribute('aria-current') === 'page'`);
  assert.ok(!/Where the task is|What changed, and the files/.test(await text('#side')), 'no description lines');
  // Chats' dot: someone at work
  states({ coordinator: 'working' });
  await until('the Chats icon\'s dot', `document.querySelector('#activity [data-badge="chat"]').children.length === 1`, 10000);
  // Source Control lists every changed file (no "Show all"), and its icon counts them
  const extra = Array.from({ length: 8 }, (_, i) => path.join(fx.repo, 'app', `extra-${i}.js`));
  for (const f of extra) fs.writeFileSync(f, 'export {};\n');
  try {
    await openTab('scm');
    await js(`dispatchEvent(new Event('focus'))`);
    await until('all 10 files', `document.querySelectorAll('#grp-changes .scm-file').length === 10 && document.querySelector('#activity [data-badge=\"scm\"]').textContent === '10'`, 15000);
    assert.equal(await js(`return !!document.querySelector('#grp-changes .show-all')`), false);
    await shot('scm-many-changes');
  } finally { for (const f of extra) fs.rmSync(f, { force: true }); }
  // kept for the task: after a reload the window opens on the part it was on
  await openTab('code');
  await js(`location.reload()`);
  await until('the window back, on Code', `document.querySelector('#activity [data-id="code"]')?.getAttribute('aria-current') === 'page' && !document.querySelector('#app').classList.contains('side-hidden')`, 15000);
  await openTab('chat');
});

step('a coordinator message while another part is shown: the Chats icon counts it, the status bar says it with a way to the chat, and opening the chat clears the count', async () => {
  await openTab('code');
  fs.appendFileSync(path.join(fx.g, 'inbox.jsonl'), `${JSON.stringify({ at: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), from: 'coordinator', kind: 'info', by: 'test', text: '**The build is green**\nAll checks pass.' })}\n`);
  await until('the Chats icon counts it and the status bar says it', `document.querySelector('#activity [data-badge="chat"]').textContent === '1' && document.querySelector('#status').textContent.startsWith('New from the coordinator: The build is green')`, 10000);
  assert.equal(await js(`return !!document.querySelector('#snackbar')`), false, 'no toast');
  await shot('chat-new-message');
  await click('#status button');
  await until('the chat in front, on Chats, the count gone', `S.view === 'chat' && S.layout.activity === 'chat' && !S.unread && document.querySelector('#activity [data-badge="chat"]').textContent === '' && document.querySelector('#status').textContent === ''`);
  await shot('chat-new-message-opened');
});

// More steps, one file per part of the window (test/e2e/<part>.js, run after these in name order). Each exports
// (step, T) and reads the helpers from T when its steps run. E2E_ONLY=<part>,<part> runs only those files' steps, none
// of the list above, and keeps the shots folder as it is. E2E_STEP=<words>|<words> keeps only the steps whose name holds them.
// E2E_ALL=1 (npm run test:all) runs every part in one window: a failure skips the rest of its own part only, and the
// run ends with the list of failed steps.
// the Monaco editor inside the element sel, as a script expression (a note's or a skill's text being written)
const writer = (sel) => `(window.monaco?.editor.getEditors() || []).find((e) => document.querySelector(${JSON.stringify(sel)})?.contains(e.getDomNode()))`;
const T ={ writer, fx, assert, sleep, fs, path, call, tool, commentCard, buttonWords, pressOnComment, states, screen, boxes, near, steady, openTab, mouseClick, newCard, statusIs, pageDown, lastCall, keyringHolds };
const only = process.env.E2E_ONLY ? process.env.E2E_ONLY.split(',') : null;
if (only) steps.length = 0;
const PARTS = path.join(__dirname, 'e2e');
for (const f of fs.existsSync(PARTS) ? fs.readdirSync(PARTS).filter((n) => n.endsWith('.js')).sort() : []) {
  if (!only || only.includes(f.slice(0, -3))) require(path.join(PARTS, f))((name, fn) => steps.push([name, fn, f.slice(0, -3)]), T);
}
if (process.env.E2E_STEP) steps.splice(0, Infinity, ...steps.filter(([n]) => process.env.E2E_STEP.split('|').some((s) => n.includes(s))));

app.whenReady().then(async () => {
  if (!only) fs.rmSync(SHOTS, { recursive: true, force: true });
  let done = 0, failed = null;
  const failures = [], keepGoing = !!process.env.E2E_ALL;
  try {
    const { win } = await firstWindow(windows);
    wc = win.webContents;
    wc.on('console-message', (e) => (e.level >= 2 || e.level === 'warning' || e.level === 'error') && console.log(`  [page] ${e.message}`));
    ({ js, until, text, click, type, key, shot } = driver(wc, SHOTS));
    // the window's inner size, for pictures at more than one size
    Object.assign(T, { wc, win, js, until, text, click, type, key, shot, size: async (w, h) => { win.setContentSize(w, h); await sleep(400); } });
    for (const [name, fn, part = 'e2e'] of steps) {
      if (failures.some((x) => x.part === part)) { console.log(`skip ${name}`); continue; }
      // the window may lose the keyboard to another window on the desktop; a page without it gets no focus events.
      // webContents.focus() does not bring it back to a hidden window, the window's own focus() does
      win.focus();
      try { await fn(); done++; console.log(`ok   ${name}`); } catch (e) {
        failed = name;
        failures.push({ part, name });
        console.log(`FAIL ${name}\n     ${String(e.message).split('\n').join('\n     ')}`);
        console.log('  [debug] ' + await js(`return JSON.stringify(window.__debug())`).catch((x) => x.message));
        await shot(keepGoing ? `failed-${part}` : 'failed').catch(() => {});
        if (!keepGoing) break;
        await js(`go('chat')`).catch(() => {});  // the next part starts from the chat, as a part run alone does
      }
    }
  } catch (e) { failed = 'setup'; console.log(`FAIL setup: ${e.stack}`); }
  if (keepGoing) console.log(failures.length ? `\n${done} of ${steps.length} steps passed; failed:\n${failures.map((x) => `  ${x.part}: ${x.name}`).join('\n')}` : `\nall ${steps.length} steps passed`);
  else console.log(failed ? `\nstopped at the first failure: ${done} of ${steps.length} steps passed` : `\nall ${steps.length} steps passed`);
  try { execFileSync('gpgconf', ['--homedir', fx.gnupg, '--kill', 'gpg-agent']); } catch { /* none was started */ }
  if (!process.env.KEEP) fs.rmSync(fx.root, { recursive: true, force: true });
  app.exit(failed ? 1 : 0);
});
