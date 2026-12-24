const { app, BrowserWindow } = require('electron');
const { sample, say, messageTool, sendWithoutDirectLine } = require('./speed-sample');

const rail = (label) => `#activity button[aria-label^="${label}"]`;
const folder = (name) => `#grp-files .ft-dir[data-path$="${name}"]`, file = (name) => `#grp-files .ft-file[data-path$="${name}"]`;
const repo = (name) => `#grp-repos .scm-repo[data-pick$="/${name}"]`, change = (name) => `#grp-changes .scm-file[data-path$="${name}"]`;
const chatRow = (name) => `#grp-chats [data-chat="${name}"]`;
const link = (name) => `#items .note [data-kind="path"][data-link*="${name}"]`;
const has = (selector) => `!!document.querySelector(${JSON.stringify(selector)})?.checkVisibility()`;
const codeShown = (name) => `activeTab()?.path?.endsWith(${JSON.stringify(name)}) && [...document.querySelectorAll('.view-line')].some((l) => l.checkVisibility() && l.textContent.trim())`;
const chatShown = (name, words) => `S.chatWith === '${name}' && [...document.querySelectorAll('#items > .item')].some((i) => i.textContent.includes('${words}'))`;
const messageShown = (words) => `[...document.querySelectorAll('#items .item, #pending .item')].slice(-6).some((i) => i.textContent.includes(${JSON.stringify(words)}))`;
const windowOf = (t) => BrowserWindow.fromWebContents(t.webContents);

const WATCH = `(done) => {
  const seen = window.tourSeen = {}, painted = (name) => { const c = new MessageChannel(); c.port1.onmessage = () => { seen[name] ??= performance.now(); }; c.port2.postMessage(0); };
  addEventListener('pointerdown', (e) => { seen.pressed = e.timeStamp; }, { capture: true, once: true });
  const changes = new MutationObserver(() => { if (seen.pressed && !seen.changing) { seen.changing = true; requestAnimationFrame(() => painted('first')); } });
  changes.observe(document.body, { subtree: true, childList: true, attributes: true });
  const look = () => { if (seen.pressed && done()) { changes.disconnect(); painted('first'); painted('all'); } else if (window.tourSeen === seen) requestAnimationFrame(look); };
  requestAnimationFrame(look);
  seen.held = 0;
  seen.holds = new PerformanceObserver((list) => { for (const one of list.getEntries()) if (one.startTime + one.duration > seen.pressed) seen.held = Math.max(seen.held, one.duration); });
  seen.holds.observe({ type: 'longtask' });
}`;

async function press(t, selector, done) {
  await t.until(`${selector} on screen`, has(selector), 20000);
  await t.point(selector);
  const spot = () => t.js(`const e = document.querySelector(${JSON.stringify(selector)}); e.scrollIntoView({ block: 'nearest' }); await new Promise(requestAnimationFrame);
    const r = e.getBoundingClientRect(); return [r.left + Math.min(r.width / 2, 50), r.top + r.height / 2].map(Math.round)`);
  const [overX, overY] = await spot();
  t.webContents.sendInputEvent({ type: 'mouseMove', x: overX, y: overY });
  await t.pause(300);
  await t.js(`(${WATCH})(() => ${done}); return 1`);
  const [x, y] = await spot();
  for (const type of ['mouseDown', 'mouseUp']) t.webContents.sendInputEvent({ type, x, y, button: 'left', clickCount: 1 });
  await t.until(`${selector} answered`, 'tourSeen.all', 30000);
  await t.pause(1200);
  const times = await t.js('await new Promise((r) => setTimeout(r, 300)); tourSeen.holds.disconnect(); return [tourSeen.first - tourSeen.pressed, tourSeen.all - tourSeen.pressed, tourSeen.held].map(Math.round)');
  return times;
}

async function pressEach(t, presses) {
  const times = [];
  for (const [selector, done] of presses) times.push(await press(t, selector, done));
  const slowest = (at) => Math.max(...times.map((one) => one[at]));
  return `Slowest here: first change after ${slowest(0)} ms, complete after ${slowest(1)} ms, longest freeze ${slowest(2)} ms.`;
}

async function openArea(t, label, activity) {
  if (!await t.js(`return S.layout.sideOpen && S.layout.activity === '${activity}'`)) await press(t, rail(label), `S.layout.activity === '${activity}'`);
}

async function openFolder(t, name, first) {
  await t.until(`the folder ${name}`, has(folder(name)), 20000);
  if (!await t.js(`return ${has(first)}`)) await press(t, folder(name), has(first));
}

async function watchFor(t, words, send) {
  await t.js(`window.tourShown = 0; const look = () => { if (${messageShown(words)}) { const c = new MessageChannel(); c.port1.onmessage = () => { tourShown = Date.now(); }; c.port2.postMessage(0); } else requestAnimationFrame(look); }; look(); return 1`);
  const at = Date.now();
  await send();
  await t.until(`"${words}" on screen`, 'tourShown', 15000);
  return await t.js('return tourShown') - at;
}

const memory = () => Math.round(app.getAppMetrics().reduce((all, one) => all + (one.memory.privateBytes || one.memory.workingSetSize), 0) / 1024);
const loadedAgain = (t) => t.until('the window is back', `typeof S !== 'undefined' && !window.tourBefore && !!S.st && !!S.router`, 30000);

const areas = {
  before: '98 ms',
  title: 'The side bar answers as you press', about: ['Our rule: every press shows something within 50 ms.', 'I press four areas in a row.'],
  real: 'the presses and the times.',
  play: (t) => pressEach(t, [['Source control', 'scm'], ['Search', 'search'], ['Code', 'code'], ['Chat', 'chat']].map(([label, id]) => [rail(label), `S.layout.activity === '${id}'`])),
};

const newSession = {
  before: '24 ms',
  title: 'The New session dialog opens at once', about: ['It opens first and reads the session types after.'], real: 'the dialog. No session is started.',
  async play(t) {
    await openArea(t, 'Chat', 'chat');
    return pressEach(t, [['#chat-new', has('#chat-new-type')]]);
  },
  async after(t) {
    await t.js(`[...document.querySelectorAll('[data-scm-dialog="chat-new"] button')].find((b) => b.textContent.trim() === 'Cancel')?.click()`);
    await t.until('the dialog closed', `!document.querySelector('[data-scm-dialog]')`);
  },
};

const hugeFolder = {
  before: '458 ms to the first change, 5,628 ms to finish',
  title: 'A folder with 5,000 files opens at once', about: ['The first files show straight away. The rest load in chunks, with a loader at the end.', 'I open it, close it and open it again.'],
  real: 'a sample folder with 5,000 files.',
  async play(t) {
    await openArea(t, 'Code', 'code');
    await openFolder(t, 'alpha', folder('alpha/huge'));
    const open = [folder('alpha/huge'), has(file('huge/file0000.js'))], close = [folder('alpha/huge'), `!${has(file('huge/file0000.js'))}`];
    return pressEach(t, [open, close, open, close]);
  },
};

const twoRepositories = {
  before: '99 ms',
  title: 'Source control moves between repositories without a wait', about: ['One repository has 301 changed files, the other has 3.'], real: 'two sample repositories.',
  async play(t) {
    await openArea(t, 'Source control', 'scm');
    const toBeta = [repo('beta'), has(change('page0.js'))], toAlpha = [repo('alpha'), has(change('big-change.js'))];
    await press(t, ...toBeta);
    return pressEach(t, [toAlpha, toBeta, toAlpha]);
  },
};

const bigChange = {
  before: '199 ms to the first change, 844 ms to finish',
  title: 'A change in a 20,000 line file opens with a loader, not a freeze', about: ['I open two small changes first, then the big one.'], real: 'the changes and the times.',
  async play(t) {
    await openArea(t, 'Source control', 'scm');
    await press(t, repo('alpha'), has(change('big-change.js')));
    return pressEach(t, ['part0000.js', 'part0001.js', 'big-change.js'].map((name) => [change(name), codeShown(name)]));
  },
};

const largeFiles = {
  before: '250 ms',
  title: 'Large files open in parts', about: ['First a file of about 1 MB, then a log of about 40 MB.'], real: 'both files.',
  async play(t) {
    await openArea(t, 'Code', 'code');
    await openFolder(t, 'alpha', folder('alpha/large'));
    await openFolder(t, 'alpha/large', file('one-mb.js'));
    return pressEach(t, ['one-mb.js', 'forty-mb.log'].map((name) => [file(name), `activeTab()?.path?.endsWith('${name}')`]));
  },
};

const docNames = {
  title: "Docs show the session's own name", about: ['A document written by the session "Review" says Review, not "chat2".'], real: 'the document is saved the way a session saves it.',
  async play(t) {
    t.fx.python(['-c', "import sys; from pathlib import Path; sys.path.insert(0, sys.argv[1]); import task_docs; task_docs.add(Path(sys.argv[2]), 'agent:chat2', 'Ideas for the reminder', '# Ideas')",
      require('node:path').join(__dirname, '../../../skill/scripts'), t.fx.g]);
    await t.js(`showSideTab('notes'); await refreshTaskDocs()`);
    await t.until('the document', `document.querySelector('#side').textContent.includes('Ideas for the reminder')`);
    await t.pause(3500);
  },
};

const chats = {
  before: '298 ms',
  title: 'Chats switch as you press, even with 600 messages', about: ['Review has 600 messages, Build is short.'], real: 'the presses and the times.',
  async play(t) {
    await openArea(t, 'Chat', 'chat');
    const build = [chatRow('chat1'), chatShown('chat1', 'The build is ready')], review = [chatRow('chat2'), chatShown('chat2', 'Files to look at')];
    await press(t, ...build);
    return pressEach(t, [review, build, review]);
  },
};

const links = {
  before: '310, 130 and 145 ms',
  title: 'Links in a reply open the file at its line', about: ['The first one also starts the editor, so it is the slowest. I want your view on that one.'], real: 'three links to sample files.',
  async play(t) {
    await t.chat('chat2');
    const times = [];
    for (const name of ['alpha/small.js', 'alpha/src/part0005.js', 'alpha/large/one-mb.js']) {
      await t.js(`setLayout({ ...S.layout, focus: Layout.groupOf(S.layout, 'chat').id }); go('chat')`);
      times.push(await press(t, link(name), codeShown(name.split('/').at(-1))));
    }
    return `Complete after ${times.map((one) => `${one[1]} ms`).join(', ')}.`;
  },
};

const yourMessage = {
  before: '41 ms',
  title: 'Your own message shows as you press Enter', about: ['I type a message and press Enter.'], real: 'the message box.', pretend: 'no Claude runs here, so nobody answers.',
  async play(t) {
    await t.chat('chat2');
    windowOf(t).focus();
    await t.type('Please run the tests');
    await t.pause(1200);
    const ms = await watchFor(t, 'Please run the tests', () => t.key('Enter'));
    await t.pause();
    return `On screen after ${ms} ms.`;
  },
};

const directReplies = {
  before: '194 to 382 ms',
  title: 'A reply goes straight into the chat', about: ["I send four replies with the session's own message tool."],
  real: 'the message tool and the direct line.', pretend: 'I write the words; no Claude runs here.',
  async play(t) {
    await t.chat('chat2');
    const tool = messageTool(t.fx, 'chat2'), times = [];
    try {
      await tool.ready();
      for (const n of [1, 2, 3, 4]) {
        times.push(await watchFor(t, `Direct reply ${n} is here`, () => { tool.send(`Direct reply ${n} is here`); }));
        await t.pause(1500);
      }
    } finally {
      tool.end();
    }
    const copies = await t.js(`return [1, 2, 3, 4].map((n) => [...document.querySelectorAll('#items .note')].filter((i) => i.textContent.includes('Direct reply ' + n + ' ')).length)`);
    if (copies.some((n) => n !== 1)) throw new Error(`a reply is not there exactly once: ${copies}`);
    return `On screen after ${times.join(', ')} ms, each exactly once.`;
  },
};

const withoutDirectLine = {
  before: '610 ms; this way is not meant to be faster',
  title: 'With the direct line off, the reply still arrives', about: ['Now nothing hands the reply over. The window finds it in the saved messages, as before.'],
  real: 'the older way, still in place as the safety net.', pretend: 'I switch the direct line off for this one reply.',
  async play(t) {
    await t.chat('chat2');
    const ms = await watchFor(t, 'This one came the older way', () => sendWithoutDirectLine(t.fx, 'chat2', 'This one came the older way'));
    await t.pause();
    return `On screen after ${ms} ms.`;
  },
};

const burst = {
  before: 'the longest pause was 183 ms',
  title: '30 replies in 3 seconds do not stop your typing', about: ['Watch the message box while the replies arrive.'], real: 'the replies and the typing.',
  async play(t) {
    await t.chat('chat2');
    windowOf(t).focus();
    await t.js(`msg.focus(); window.tourGaps = []; let last = performance.now(); window.tourTyping = true; const frame = (at) => { tourGaps.push(at - last); last = at; if (tourTyping) requestAnimationFrame(frame); }; requestAnimationFrame(frame); return 1`);
    for (let i = 0; i < 30; i++) {
      say(t.fx, 'chat2', `Quick reply ${i}: the step is done.`);
      t.webContents.sendInputEvent({ type: 'char', keyCode: 'typing '[i % 7] });
      await new Promise((next) => { setTimeout(next, 100); });
    }
    await t.until('the last reply', messageShown('Quick reply 29'), 15000);
    const [letters, slowest] = await t.js('tourTyping = false; return [msg.value.length, Math.round(Math.max(...tourGaps.slice(1)))]');
    await t.pause();
    return `${letters} of 30 letters typed; the longest pause was ${slowest} ms.`;
  },
  after: (t) => t.js(`msg.value = ''; msg.dispatchEvent(new Event('input')); return 1`),
};

const startPage = {
  before: 'the window never came back',
  title: 'The window that broke in front of you now starts whole', about: ['It broke when it started again with a skill page open. I do exactly that here.'], real: 'the same page, and a real new start of the window.',
  async play(t) {
    await t.js(`window.tourBefore = true; Tabs.open({ kind: 'skill', key: 'skill:pstack:how', full: 'pstack:how' }); setLayout({ ...S.layout, activity: 'skills', sideOpen: true }); return 1`);
    await t.pause();
    t.webContents.reload();
    await loadedAgain(t);
    await t.until('the side bar shows one area', `document.querySelector('#side').dataset.tab === 'skills'`);
    await t.pause(2500);
  },
  after: (t) => t.js(`Tabs.close('skill:pstack:how'); setLayout({ ...S.layout, activity: 'chat' }); return 1`),
};

const sleeping = {
  before: 'a window never slept',
  title: 'A window in the background sleeps, still alerts you, and comes back as it was',
  about: ['The window and this card minimise for about 15 seconds. Watch the corner of your screen for the alert.', 'Then both come back by themselves.'],
  real: 'the sleep, the alert and the memory.', pretend: 'it sleeps now instead of after 5 minutes.',
  async play(t) {
    await t.chat('chat2');
    await t.pause(4000);
    const win = windowOf(t), before = memory(), said = 'The build is done, 6 of 6 passed.';
    let asleep = false;
    t.webContents.on('did-navigate', (_e, url) => { asleep ||= url.includes('/resting.html'); });
    if (!t.auto) win.minimize();
    await t.js(`window.tourBefore = true; ${t.auto ? `Object.defineProperty(document, 'hidden', { value: true, configurable: true }); dispatchEvent(new Event('visibilitychange'));` : ''} await new Promise((r) => setTimeout(r, 500)); sloth.rest(); return 1`);
    await t.until('the window asleep', () => asleep, 20000);
    await t.pause(4000);
    const resting = memory();
    say(t.fx, 'chat2', said);
    await loadedAgain(t);
    await t.pause(6000);
    if (!t.auto) win.restore();
    win.focus();
    await t.until('the same chat, with the new reply', `S.chatWith === 'chat2' && ${messageShown(said)}`, 15000);
    return `Memory of this whole window: ${before} MB awake, ${resting} MB asleep.`;
  },
};

const beside = (part) => (part.before ? { ...part, play: async (t) => `${await part.play(t) || ''} Before our work: ${part.before}.` } : part);

module.exports = { title: 'Everything we did: speed, chat and sleep', sample,
  parts: [areas, newSession, hugeFolder, twoRepositories, bigChange, largeFiles, docNames, chats, links, yourMessage, directReplies, withoutDirectLine, burst, startPage, sleeping].map(beside) };
