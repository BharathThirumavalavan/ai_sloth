const fs = require('node:fs');
const path = require('node:path');
const { ipcMain } = require('electron');

function heldBridge(T, held) {
  const real = ipcMain._invokeHandlers.get('bridge'), waiting = [];
  T.wc.ipc.handle('bridge', async (e, cmd, args) => {
    if (held.has(cmd)) await new Promise((go) => waiting.push(go));
    return held.answers?.[cmd] || real(e, cmd, args);
  });
  return { release: () => { held.clear(); waiting.splice(0).forEach((go) => go()); }, remove: () => T.wc.ipc.removeHandler('bridge') };
}

module.exports = (step, T) => {
  const { assert } = T;
  const LIMIT = 50;
  const DIALOG = `document.querySelector('[data-scm-dialog="chat-new"]')`, VEIL = `document.querySelector('#page-chat > [data-loading]')`;
  const middleOf = (el) => T.js(`const r = ${el}.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2].map(Math.round)`);
  const mouse = (type, [x, y]) => T.wc.sendInputEvent({ type, x, y, button: 'left', clickCount: 1 });

  step('W94 A side bar icon answers the press, before the mouse is let go, and moves the window within 50 ms', async () => {
    await T.until('the window is ready', `typeof S !== 'undefined' && !!S.st && !!S.team`, 20000);
    await T.js(`setLayout({ ...S.layout, activity: 'chat', sideOpen: true })`);
    const at = await middleOf(`document.querySelector('#activity [data-id="code"]')`);
    mouse('mouseDown', at);
    await T.until('Code is shown while the button is still held', `S.layout.activity === 'code'`, 3000);
    mouse('mouseUp', at);
    await T.sleep(200);
    assert.deepEqual(await T.js(`return [S.layout.activity, S.layout.sideOpen]`), ['code', true], 'letting go does not press it a second time');
    const fastest = await T.js(`const took = []; for (const id of ['chat', 'scm', 'search', 'chat', 'code', 'chat', 'scm', 'code', 'chat']) {
      const from = performance.now(); showSideTab(id); document.body.offsetHeight; took.push(performance.now() - from); await new Promise((r) => setTimeout(r, 60)); }
      return Math.min(...took)`);
    assert.ok(fastest < LIMIT, `opening a side bar part holds the window for ${Math.round(fastest)} ms at best`);
  });

  step('W94 A pressed side bar icon is marked before its part is drawn, and a second press closes the side bar', async () => {
    const press = `const b = document.querySelector('#activity [data-id="scm"]'), marked = () => b.getAttribute('aria-current') || b.getAttribute('aria-selected') || b.getAttribute('aria-pressed');
      const before = marked(); b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse', button: 0 })); return [before !== marked(), S.layout.activity]`;
    assert.deepEqual(await T.js(press), [true, 'chat'], 'marked in the same moment, the part not drawn yet');
    await T.until('the part follows', `S.layout.activity === 'scm' && S.layout.sideOpen`, 3000);
    assert.equal((await T.js(press))[0], true);
    await T.until('the side bar closes', `!S.layout.sideOpen`, 3000);
    await T.js(`setLayout({ ...S.layout, activity: 'chat', sideOpen: true }); return 1`);
  });

  step('W94 New session opens at once and says what it reads, though the engine has not answered', async () => {
    const bridge = heldBridge(T, new Set(['steps_catalog', 'taskdocs_list']));
    try {
      const first = await T.js(`document.querySelector('#chat-new').click(); const d = ${DIALOG}; return [d?.closest('dialog')?.open ?? !!d, d?.querySelector('[role=status]')?.textContent, !!d?.querySelector('[role=progressbar]')]`);
      assert.deepEqual(first, [true, 'Reading the session types…', true], 'open in the same moment as the click');
      await T.shot('w94-new-session-reading');
      bridge.release();
      await T.until('the fields take the loader\'s place', `!!${DIALOG}.querySelector('#chat-new-type') && !${DIALOG}.querySelector('[role=progressbar]')`, 10000);
      await T.js(`[...${DIALOG}.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Cancel').click()`);
    } finally {
      bridge.remove();
    }
  });

  step('W94 A starting session shows in the chat and in the list at once; picking another chat leaves it, and it does not pull you back', async () => {
    const held = new Set(['helper_new', 'team']);
    held.answers = { helper_new: { ok: true, name: 'chat1' } };
    const bridge = heldBridge(T, held);
    try {
      // A read of the sessions already on its way would drop the made-up chat.
      await T.sleep(1000);
      await T.js(`const chats = S.team.chats; if (chats.length < 2) S.team = { ...S.team, chats: [...chats, { ...chats[0], name: 'chat2', label: 'Review' }] }; paintChats(); return 1`);
      const words = await T.js(`window.__start = startChat('Plan', { model: 'opus', type: 'plan' }); return [${VEIL}?.textContent, document.querySelector('#grp-chats [data-opening]')?.textContent]`);
      assert.deepEqual(words, ['Opening Plan, a new Claude session…', 'Opening Plan…']);
      await T.shot('w94-opening-session');
      await T.js(`pickChat('chat2'); return 1`);
      assert.deepEqual(await T.js(`return [!!${VEIL}, !!document.querySelector('#grp-chats [data-opening]'), S.chatWith]`), [false, true, 'chat2'], 'the other chat is free to read while Plan opens');
      await T.js(`window.__picked = []; const real = pickChat; pickChat = (name, show) => { window.__picked.push(name); return real(name, show); }; return 1`);
      bridge.release();
      await T.js(`await window.__start; return 1`);
      assert.deepEqual(await T.js(`return [window.__picked, !!document.querySelector('#grp-chats [data-opening]')]`), [[], false]);
    } finally {
      bridge.remove();
    }
  });

  step('W94 A long folder shows its first rows at once, then the rest in chunks above a loader; no shown row is replaced', async () => {
    const DIR = `document.querySelector('#grp-files .ft-dir[data-path="w94-long"]')`, ROWS = `[...${DIR}.nextElementSibling.querySelectorAll('.ft-file')]`;
    const long = path.join(T.fx.repo, 'w94-long');
    await T.js(`window.__refresh = S.filesTree.refresh; S.filesTree.refresh = () => {}; return 1`);
    fs.mkdirSync(long);
    for (let i = 0; i < 320; i++) fs.writeFileSync(path.join(long, `row${String(i).padStart(3, '0')}.txt`), '1\n');
    const real = ipcMain._invokeHandlers.get('bridge');
    let release;
    const full = new Promise((go) => { release = go; });
    T.wc.ipc.handle('bridge', async (e, cmd, args) => {
      if (cmd === 'files_list' && args.sub === 'w94-long' && !args.first) await full;
      return real(e, cmd, args);
    });
    try {
      await T.openTab('code');
      await T.js(`await window.__refresh(); return 1`);
      await T.until('the folder', `!!${DIR}`, 10000);
      await T.js(`${DIR}.click(); return 1`);
      await T.until('the first rows', `${ROWS}.length === 50`, 5000);
      assert.equal(await T.js(`return ${DIR}.nextElementSibling.lastElementChild.textContent`), 'Reading the rest of 320 items…');
      assert.equal(await T.js(`window.__row = ${ROWS}[3]; return !!${DIR}.nextElementSibling.lastElementChild.querySelector('[role=progressbar]')`), true, 'with the Material loader');
      await T.shot('w94-folder-chunks');
      release();
      await T.until('the rest, without the loader', `${ROWS}.length === 320 && !${DIR}.nextElementSibling.querySelector('[role=status]')`, 10000);
      assert.deepEqual(await T.js(`const r = ${ROWS}; return [r[3] === window.__row, r[3].dataset.git, r.every((x, i) => x.dataset.path.endsWith('row' + String(i).padStart(3, '0') + '.txt'))]`), [true, 'U', true],
        'the same row, now with its git mark, and all in order');
    } finally {
      release();
      T.wc.ipc.removeHandler('bridge');
      await T.js(`S.filesTree.refresh = window.__refresh; return 1`);
      fs.rmSync(long, { recursive: true });
    }
  });

  step('W94 A doc drawn before the sessions are read shows its session\'s name once they are', async () => {
    const shown = `document.querySelector('.group[data-group="taskdocs"] .fold-inner').textContent`;
    await T.openTab('notes');
    const seen = await T.js(`const was = [TD.docs, S.team], paint = (names) => { S.team = { ...was[1], names }; paintTeam(); return ${shown}; };
      TD.docs = [{ slug: 'w94', title: 'Ideas', by: 'agent:chat7', at: '2026-12-16T09:05:00Z', kind: 'doc', folder: '' }];
      S.team = { ...was[1], names: {} }; paintTaskDocs();
      const out = [${shown}.includes('Chat7'), paint({ chat7: 'Megamind' }).includes('Megamind')];
      [TD.docs, S.team] = was; paintTeam(); paintTaskDocs(); return out;`);
    assert.deepEqual(seen, [true, true]);
  });

  step('W94 A pressed session is marked in the list at once, and its chat follows', async () => {
    const seen = await T.js(`const was = [S.team, S.chatWith, pickChat], filled = [];
      S.team = { ...was[0], chats: ['w94a', 'w94b'].map((name) => ({ name, label: name, icon: 'chat', state: 'working', group: 'working' })) }; S.chatWith = 'w94a'; paintChats();
      pickChat = (name) => { filled.push(name); };
      const press = (name) => document.querySelector('#grp-chats [data-chat="' + name + '"]').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse', button: 0 }));
      press('w94b'); const now = [document.querySelector('#grp-chats [aria-current="true"]')?.dataset.chat, filled.length];
      press('w94a'); press('w94b'); await new Promise((r) => setTimeout(r, 300));
      [S.team, S.chatWith, pickChat] = was; paintChats(); return [...now, [...new Set(filled)]];`);
    assert.deepEqual(seen, ['w94b', 0, ['w94b']], 'only the last session pressed is filled in');
  });

  step('W94 A long chat draws only the messages near the screen, and opens at its newest one', async () => {
    await T.openTab('chat');
    await T.js(`window.__rows = Array.from({ length: 300 }, (_, i) => h('div', { class: 'item note' }, h('p', { text: 'Long chat ' + i })));
      document.querySelector('#items').append(...__rows); toBottom(); return 1`);
    try {
      const drawn = (i) => `__rows[${i}].firstChild.checkVisibility({ contentVisibilityAuto: true })`;
      await T.until('the newest is drawn and the oldest is not', `${drawn(299)} && !${drawn(0)}`, 3000);
      assert.ok(await T.js(`const chat = document.querySelector('#chat'); return chat.scrollHeight - chat.scrollTop - chat.clientHeight < 2`), 'it is at the newest one');
    } finally {
      await T.js(`__rows.forEach((r) => r.remove()); delete window.__rows; toBottom(); return 1`);
    }
  });

  step('W94 Opening another task says so at once', async () => {
    const words = await T.js(`M3.loadingOver(document.querySelector('#groups'), new Promise((done) => { window.__end = done; }), 'Opening Fix the reminders…'); return document.querySelector('#groups > [data-loading]').textContent`);
    assert.equal(words, 'Opening Fix the reminders…');
    await T.js(`window.__end(); return 1`);
    await T.until('it leaves when the work ends', `!document.querySelector('#groups > [data-loading]')`, 3000);
  });
};
