// W1, W3, W4, W10, W11: the window's shell as VS Code lays it out (layout-research.md): the title bar with the command
// center, the editor groups with the chat as the first tab, tabs that split, drag and close from their menu, the parts
// as cards, the status bar and the panel, and VS Code's sizes. Shots at 1600x1000 and 1100x800 are named w<item>-….
const { clipboard } = require('electron');

module.exports = (step, T) => {
  const { fx, assert, fs, path } = T;
  const MENU = '[role=menu][aria-label^="The tab "]';  // M3.menu, the shared one
  const TAB = '.doc-tab', FILE_TAB = '.doc-tab:not([data-tab-kind="chat"])', CHAT = '.egroup [data-key="chat"]';
  const row = (p) => `#grp-files [data-path="${p}"]`;
  // every group's tabs as one line each: the name, then * shown, ~ preview, ^ pinned, ! not saved
  const groups = () => T.js(`return [...document.querySelectorAll('.egroup')].map((g) => [...g.querySelectorAll('[role=tab]')].map((t) => t.querySelector('[data-part=label]').textContent
    + ['on', 'preview', 'pinned', 'dirty'].map((c, i) => (t.classList.contains(c) ? '*~^!'[i] : '')).join('')).join(' '))`);
  const groupsAre = (what, want) => T.until(`${what}: ${JSON.stringify(want)}`, async () => JSON.stringify(await groups()) === JSON.stringify(want)).catch(async (e) => { throw new Error(`${e.message}; the groups are ${JSON.stringify(await groups())}`); });
  // a file opened from the Files tree: one click (a preview tab), or a double click (it stays)
  const open = async (p, keep = true) => {
    const dir = p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : null;
    if (dir) {
      await T.until(`the folder ${dir} is listed`, `!!document.querySelector('${row(dir)}')`);
      if (await T.js(`return document.querySelector('${row(dir)}').getAttribute('aria-expanded') !== 'true'`)) await T.click(row(dir));
    }
    await T.until(`${p} is listed`, `!!document.querySelector('${row(p)}')`);
    await T.js(`const r = document.querySelector('${row(p)}'); r.click(); ${keep ? 'r.dispatchEvent(new MouseEvent(\'dblclick\', { bubbles: true }));' : ''}`);
    await T.until(`${p} is the tab shown`, `document.querySelector('.egroup.focus .doc-tab.on')?.dataset.key === 'file:${p}'`);
  };
  // the chat alone in one group, the Code part of the side bar open, nothing open over the page
  const fresh = async () => {
    await T.js(`window.confirm = () => true; document.querySelectorAll('[role=menu]').forEach((m) => m.close?.()); if (!document.querySelector('#task-quick').hidden) toggleTaskQuick(false); if (S.layout.panelOpen) Panel.toggle(false)`);
    while (await T.js(`const x = document.querySelector('${FILE_TAB} [data-part=close]'); if (x) x.click(); return !!x`)) await T.sleep(30);
    await T.js(`go('chat')`);  // opened again when a step closed it
    await T.openTab('code');
    await T.js(`dispatchEvent(new Event('focus'))`);
    await groupsAre('the chat alone', ['Chat*']);
    // the Files tree folded again, as the steps of other parts expect to find it
    if (await T.js(`return document.querySelector('${row('app')}')?.getAttribute('aria-expanded') === 'true'`)) {
      await T.click(row('app'));
      await T.until('the folder folded', `document.querySelector('${row('app')}').getAttribute('aria-expanded') === 'false'`);
    }
  };
  // a tab's right-click menu: open it on the tab named, in the nth group; its lines as words ("-" a divider); pick one
  const menuOn = async (name, group = 0) => {
    await T.js(`const t = [...document.querySelectorAll('.egroup')[${group}].querySelectorAll('[role=tab]')].find((x) => x.querySelector('[data-part=label]').textContent === ${JSON.stringify(name)}), r = t.getBoundingClientRect();
      t.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: r.top + 20 }))`);
    await T.until(`the menu of ${name}`, `!!document.querySelector('${MENU}')`);
  };
  const menuSays = () => T.js(`return [...document.querySelector('${MENU}').children].map((c) => (c.getAttribute('role') === 'separator' ? '-' : c.querySelector('.flex-1').textContent))`);
  const menuOff = () => T.js(`return [...document.querySelectorAll('${MENU} [role=menuitem]:disabled')].map((c) => c.querySelector('.flex-1').textContent)`);
  const pick = async (name, word, group = 0) => {
    await menuOn(name, group);
    await T.js(`[...document.querySelectorAll('${MENU} [role=menuitem]')].find((c) => c.querySelector('.flex-1').textContent === ${JSON.stringify(word)}).click()`);
    await T.until('the menu closed', `!document.querySelector('${MENU}')`);
  };
  // a tab dragged onto a place (a selector) at a share of its width and height: what the page showed while over it
  // ([the drop zone, the overlay's edge colour]), then the drop
  const drag = (tab, onto, fx_, fy, ctrl = false) => T.js(`const tab = document.querySelector(${JSON.stringify(tab)}), to = document.querySelector(${JSON.stringify(onto)}), r = to.getBoundingClientRect(), dt = new DataTransfer();
    const at = { bubbles: true, cancelable: true, dataTransfer: dt, ctrlKey: ${ctrl}, clientX: r.left + r.width * ${fx_}, clientY: r.top + r.height * ${fy} };
    tab.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
    to.dispatchEvent(new DragEvent('dragover', at));
    const o = document.querySelector('.drop-overlay'), mark = document.querySelector('.drop-before, .drop-after');
    const seen = [o ? o.dataset.zone : mark ? 'strip' : null, o ? getComputedStyle(o).borderTopColor : mark ? getComputedStyle(mark, mark.classList.contains('drop-before') ? '::before' : '::after').backgroundColor : null];
    to.dispatchEvent(new DragEvent('drop', at));
    tab.dispatchEvent(new DragEvent('dragend', { bubbles: true }));
    return seen`);
  const box = (sel) => T.js(`const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }`);
  const css = (sel, ...props) => T.js(`const c = getComputedStyle(document.querySelector(${JSON.stringify(sel)})); return ${JSON.stringify(props)}.map((p) => c[p])`);
  // a picture of what is on screen at both sizes the design is checked at, then the window as it was
  const shots = async (name) => {
    const was = T.win.getContentSize();
    for (const [w, h] of [[1600, 1000], [1100, 800]]) { await T.size(w, h); await T.shot(`${name}-${w}`); }
    await T.size(...was);
  };
  const TEAL = 'rgb(22, 125, 141)';
  const write = (files) => { for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(fx.repo, name), text); };
  const remove = (names) => { for (const name of names) fs.rmSync(path.join(fx.repo, name), { force: true }); };

  step('W1 VS Code\'s layout: the title bar names the task once and switches it, the gear opens Settings, the chat is the first tab and closes and opens again as any other (Chat, the first sidebar tab, opens it), a click previews a file, settings is a tab beside the side bar, the status bar and the panel hold what the footer and the header held', async () => {
    await T.until('notes shown', `document.querySelectorAll('#items .item').length >= 1 && document.querySelector('#issue-key').textContent === 'PLA-9999'`, 15000);
    write({ 'GUIDE.md': '# Guide\n\nRun it:\n\n```js\nconst answer = greet(\'crew\');\n```\n' });
    const group = path.join(fx.g, 'group.json');  // a task of this app is one ai_sloth started: only those are listed
    fs.writeFileSync(group, JSON.stringify({ ...JSON.parse(fs.readFileSync(group, 'utf8')), front: 'ai_sloth' }));
    await fresh();
    // one bar names the task: the title bar's command center, in its middle; the old task header, the footer, "Back to
    // chat" and the chat-beside-the-file switch are gone
    assert.deepEqual(await T.js(`return ['#top', '#foot', '#back-chat', '#split-toggle', '#split-sash', '#hints', '#side [data-group="tasks"]'].filter((s) => document.querySelector(s))`), [], 'none of the removed parts is on the page');
    assert.deepEqual(await T.js(`return [...document.querySelector('#titlebar').children].filter((c) => c.getClientRects().length).map((c) => c.id)`), ['brand', 'title-center', 'title-tools', 'layout-ctl', 'win-ctl'], 'window-level things only');
    const cc = await box('#command-center'), mid = await box('#title-center'), bar = await box('#titlebar');
    assert.deepEqual([Math.abs((mid.left + mid.right) / 2 - (bar.left + bar.right) / 2) <= 1, bar.height, await T.js(`return [...document.querySelectorAll('#command-center > span:not(.icon)')].map((s) => s.textContent).join('')`)],
      [true, 36, 'work·PLA-9999·Reminder emails name the wrong technician'], 'the command center and Tasks in the middle');
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('#layout-ctl button')].map((b) => [b.id, b.getAttribute('aria-label'), b.getAttribute('aria-pressed')])`), [['side-toggle', 'Side bar (ctrl+b)', 'true'], ['panel-toggle', 'Panel (ctrl+j)', 'false']]);
    // a click on it lists the tasks of this app, then New task, Task board and Manage tasks; Esc closes the list
    await T.click('#command-center');
    await T.until('the task list under the command center, the keys on the task this window is on', `!document.querySelector('#task-quick').hidden && document.querySelector('#command-center').getAttribute('aria-expanded') === 'true' && document.activeElement.matches('#grp-tasks .task-row.current')`);
    assert.deepEqual(await T.js(`return [[...document.querySelectorAll('#grp-tasks .task-row')].map((r) => r.querySelector('.task-id').textContent), [...document.querySelectorAll('#task-quick > button')].map((r) => r.lastChild.textContent)]`),
      [['e2e'], ['New task', 'Task board', 'Manage tasks']]);
    const quick = await box('#task-quick');
    assert.ok(quick.top >= cc.bottom - 4 && Math.abs((quick.left + quick.right) / 2 - (cc.left + cc.right) / 2) <= 1, 'the list hangs under the command center');
    await T.shot('w01-command-center');
    T.key('Escape');
    await T.until('Esc closes the list', `document.querySelector('#task-quick').hidden && document.querySelector('#command-center').getAttribute('aria-expanded') === 'false'`);
    await T.click('#command-center');
    await T.js(`document.querySelector('#task-manage').click()`);
    await T.until('Manage tasks opens the Tasks box, the list gone', `!document.querySelector('#tasks').hidden && document.querySelector('#task-quick').hidden`);
    await T.click('#tasks-close');
    await T.click('#command-center');
    await T.js(`document.querySelector('#task-board').click()`);
    await T.until('Task board opens the board, the list gone', `Board.isOpen() && document.querySelector('#task-quick').hidden`);
    await T.js(`Board.toggle(false)`);
    // the gear at the activity strip's foot is Settings only; Help is F1
    assert.deepEqual(await T.js(`const g = document.querySelector('#settings-open'); return [g.getAttribute('aria-label'), g.hasAttribute('aria-haspopup')]`), ['Settings (ctrl+,)', false]);
    T.key('F1');
    await T.until('Help, from F1', `!document.querySelector('#help').hidden`);
    T.key('Escape');
    await T.until('help closed', `document.querySelector('#help').hidden`);
    // the chat is a tab as any other: ctrl+w and its × close it, and with every tab closed the main screen window is
    // empty, as VS Code's, with the keys that open something; Chat, the first sidebar tab, opens it again
    assert.deepEqual(await T.js(`const t = document.querySelector('.egroup [role=tab]'), x = t.querySelector('[data-part=close]'); return [t.dataset.key, t.classList.contains('doc-tab'), x.getAttribute('aria-label'), getComputedStyle(x).opacity, t.getAttribute('aria-selected'), t.querySelector('.icon')?.textContent]`),
      ['chat', true, 'Close Chat (ctrl+w)', '1', 'true', 'forum']);
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('#activity nav [data-id]')].filter((b) => !b.hidden).slice(0, 2).map((b) => [b.dataset.id, b.getAttribute('aria-label').split(':')[0], b.querySelector('.icon').textContent])`),
      [['chat', 'Chats', 'forum'], ['code', 'Code', 'folder_open']], 'Chats is the first sidebar tab, above Explorer');
    T.key('w', ['control']);
    await groupsAre('ctrl+w closes the chat', ['']);
    assert.deepEqual(await T.js(`const g = document.querySelector('.egroup'), v = g.querySelector('.view-none');
      return [document.querySelectorAll('.egroup').length, g.querySelector('.tab-bar').getClientRects().length, v.getClientRects().length > 0, [...v.children].map((r) => r.textContent), S.view, document.querySelector('#view-chat').getClientRects().length]`),
    [1, 0, true, ['Show Chatctrl+alt+i', 'Show all commandsctrl+shift+p', 'Go to filectrl+p', 'Search in filesctrl+shift+f', 'Toggle the terminalctrl+`'], 'none', 0], 'no tab row and no chat: the keys that open something');
    assert.equal(await T.js(`return document.querySelector('#activity [data-id="code"]').getAttribute('aria-current')`), 'page', 'the side bar stays on its part');
    await shots('w01-no-tabs');
    await T.click('#activity [data-id="chat"]');
    await groupsAre('the Chats sidebar tab opens the chat again', ['Chat*']);
    assert.deepEqual(await T.js(`return [S.layout.activity, S.layout.sideOpen, document.querySelector('#view-chat').getClientRects().length > 0, [...document.querySelectorAll('#side-scroll .group')].filter((g) => g.getClientRects().length).map((g) => g.dataset.group)]`),
      ['chat', true, true, ['steps', 'team']], 'and its sidebar menu shows the steps and the team');
    await T.shot('w01-chat-part');
    await T.click('.egroup [data-key="chat"] [data-part=close]');
    await groupsAre('its × closes it', ['']);
    await T.click('#activity [data-id="chat"]');
    await groupsAre('Chat again, its menu already shown: the chat is back', ['Chat*']);
    assert.equal(await T.js(`return S.layout.sideOpen`), true, 'and the menu stays');
    await T.click('#activity [data-id="chat"]');
    await T.until('with the chat in front, Chat folds the side bar as any sidebar tab does', `document.querySelector('#app').classList.contains('side-hidden')`);
    await T.openTab('code');
    await groupsAre('another sidebar tab switches the menu and leaves the chat open', ['Chat*']);
    assert.deepEqual(await T.js(`const c = document.querySelector('#composer'), p = document.querySelector('#page-chat');
      return [p.contains(c), c.getBoundingClientRect().bottom <= p.getBoundingClientRect().bottom, !!document.querySelector('.progress-line')]`),
    [true, true, false], 'the message box is at the bottom of the chat tab; no progress line runs over its top');
    // a single click in a tree opens a preview tab (italic); the next one takes its place; a double click keeps it
    await open('app/names.js', false);
    await groupsAre('a preview tab', ['Chat names.js*~']);
    assert.equal((await css(`${FILE_TAB} [data-part=label]`, 'fontStyle'))[0], 'italic');
    await T.click('#activity [data-id="chat"]');
    await groupsAre('behind another tab, the Chat sidebar tab brings the chat to the front', ['Chat* names.js~']);
    await T.openTab('code');
    await open('app/reminders.js', false);
    await groupsAre('the next click replaced it in its place', ['Chat reminders.js*~']);
    await T.js(`document.querySelector('${FILE_TAB}').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
    await groupsAre('a double click on the tab keeps it', ['Chat reminders.js*']);
    await open('app/names.js', false);
    await groupsAre('a new preview tab beside the kept one', ['Chat reminders.js names.js*~']);
    // the file's path is its breadcrumbs, a 22px row under the tabs; a click on a folder shows it in Files
    await T.until('the breadcrumbs', `document.querySelector('.egroup .crumbs').textContent === 'app›names.js'`);
    assert.deepEqual([(await box('.egroup .crumbs')).height, Math.round((await box('.egroup .crumbs')).top - (await box('.egroup .tab-bar')).bottom), (await css('.egroup .crumbs', 'fontSize'))[0]], [22, 0, '13px']);
    await T.click(row('app'));  // folded, so the breadcrumb has something to show
    await T.until('the folder folded', `document.querySelector('${row('app')}').getAttribute('aria-expanded') === 'false'`);
    await T.click('.egroup .crumbs [data-reveal="app"]');
    await T.until('the folder shown in Files: open and with the keys', `document.querySelector('${row('app')}').getAttribute('aria-expanded') === 'true' && document.activeElement.dataset.path === 'app'`);
    // ctrl+tab goes to the tab shown before; the Chat tab is the way back to the chat
    T.key('Tab', ['control']);
    await groupsAre('ctrl+tab: the tab shown before', ['Chat reminders.js* names.js~']);
    await T.click(CHAT);
    await groupsAre('the chat again, by its tab', ['Chat* reminders.js names.js~']);
    assert.deepEqual(await T.js(`const ids = [...document.querySelectorAll('#statusbar [data-item]')].map((x) => x.id).filter((x) => x !== 'sb-problems'); return [ids, document.querySelector('#statusbar').textContent.includes('help')]`),
      [['mode-chip', 'sb-folder', 'step-chip', 'sb-branch', 'sb-linear'], false]);
    const sb = await box('#statusbar');
    const stepNow = await T.js(`return document.querySelector('#grp-steps [aria-current=step] > button').children[1].textContent`);
    assert.deepEqual([sb.height, sb.left, Math.round(sb.right - (await T.js(`return innerWidth`))), Math.round(sb.bottom - (await T.js(`return innerHeight`))), /^(HANDS-ON|MODERATE|VIBE FRENZY)$/.test(await T.text('#mode-chip')), await T.text('#step-chip')], [24, 0, 0, 0, true, stepNow]);
    await T.click('#mode-chip');
    await T.until('the mode chip opens the mode box, as before', `!document.querySelector('#mode').hidden`);
    T.key('Escape');
    await T.until('closed', `document.querySelector('#mode').hidden`);
    // ctrl+j opens the panel: a card under the editor groups, above the status bar; a part's tab shows in it
    T.key('j', ['control']);
    await T.until('the panel', `!document.querySelector('#panel').hidden && document.querySelector('#panel-toggle').getAttribute('aria-pressed') === 'true'`);
    const [panel, grp] = [await box('#panel'), await box('#groups')];
    assert.deepEqual([panel.height, Math.round(panel.top - grp.bottom), Math.round(sb.top - panel.bottom), Math.round(panel.left - grp.left)], [240, 4, 4, 0]);
    await T.js(`Panel.register({ id: 'w01-demo', title: 'Demo', order: 999, mount: (el) => { el.textContent = 'mounted once'; }, toolbar: (el) => { el.append(Object.assign(document.createElement('button'), { className: 'icon-btn', id: 'w01-tool', title: 'A tool' })); } }); Panel.show('w01-demo')`);
    await T.until('the part\'s tab, its body and its tool', `document.querySelector('.panel-tab.on')?.textContent === 'Demo' && document.querySelector('.panel-view:not([hidden])')?.textContent === 'mounted once' && !!document.querySelector('#panel-tools #w01-tool')`);
    await T.shot('w01-panel');
    await T.js(`Panel.unregister('w01-demo')`);
    T.key('j', ['control']);
    await T.until('ctrl+j shuts it', `document.querySelector('#panel').hidden && S.layout.panelOpen === false`);
    // ctrl+b folds the side bar; the title bar's toggle says so
    T.key('b', ['control']);
    await T.until('side bar folded', `document.querySelector('#app').classList.contains('side-hidden') && document.querySelector('#side-toggle').getAttribute('aria-pressed') === 'false'`);
    await T.click('#side-toggle');
    await T.until('and back', `!document.querySelector('#app').classList.contains('side-hidden')`);
    await shots('w01-chat');  // mockup 1: the chat alone, the Code part open, the panel shut
    // settings is a tab: the side bar stays as it is (here on Source Control), the chat's tab still in reach
    await T.openTab('scm');
    await T.click('#settings-open');
    await T.until('settings, as a tab', `document.querySelector('.doc-tab.on')?.dataset.key === 'settings' && !!document.querySelector('#view-settings h1') && document.querySelector('#view-settings').getClientRects().length > 0`);
    const [st, side] = [await box('#view-settings'), await box('#side')];
    assert.ok(side.width > 0 && st.left >= side.right && (await T.text('#side-name')) === 'Source Control', 'the side bar is beside the settings page, still on its part');
    await groupsAre('one more tab', ['Chat reminders.js names.js~ Settings*']);
    await shots('w01-settings');  // mockup 3
    T.key('w', ['control']);
    await groupsAre('ctrl+w closes the settings tab and shows the tab shown before it', ['Chat* reminders.js names.js~']);
    await fresh();
    remove(['GUIDE.md']);
  });

  step('W3 two or more files side by side: Split Right and Split Down put a tab in a new group with its own editor, a dragged tab lands in a strip, in a group or on its edge under a teal mark, three groups at most', async () => {
    await fresh();
    await open('app/names.js');
    await T.click('.egroup.focus [data-action="split"]');
    await groupsAre('Split Right copies the file into a second group', ['Chat names.js*', 'names.js*']);
    await open('app/reminders.js');
    await groupsAre('a file opens in the group that has the keys', ['Chat names.js*', 'names.js reminders.js*']);
    // two files at once, each in its own editor, each with its own breadcrumbs
    await T.until('both files on screen', `JSON.stringify([...document.querySelectorAll('.egroup')].map((g) => [g.querySelector('.crumbs').textContent, [...g.querySelectorAll('.view-file .monaco-editor')].filter((e) => e.getClientRects().length).length,
      /job\\.assignments/.test(g.querySelector('.view-file .view-lines')?.textContent || ''), /buildReminder/.test(g.querySelector('.view-file .view-lines')?.textContent || '')]))
      === ${JSON.stringify(JSON.stringify([['app›names.js', 1, true, false], ['app›reminders.js', 1, false, true]]))}`, 15000);
    const [a, b, sash] = [await box('.egroup:nth-of-type(1)'), await box('.gsplit > .egroup:last-child'), await box('#groups .sash')];
    assert.deepEqual([Math.round(b.left - a.right), Math.round(sash.width), Math.abs(a.width - b.width) <= 2, Math.round(a.top - b.top)], [4, 4, true, 0], 'side by side, a 4px sash in the gap, half each');
    // Split Down from the tab's menu: a third group under the second
    await pick('reminders.js', 'Split Down', 1);
    await groupsAre('three groups', ['Chat names.js*', 'names.js reminders.js*', 'reminders.js*']);
    const [g2, g3] = await T.js(`return [...document.querySelectorAll('.egroup')].slice(1).map((g) => { const r = g.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.bottom)]; })`);
    assert.deepEqual([g3[0] - g2[0], g3[1] - g2[2]], [0, 4], 'the third is under the second, 4px apart');
    // three at most: a fourth split is refused and says why
    T.key('\\', ['control']);
    await T.until('refused', `document.querySelector('#status').textContent === '3 groups at most: close one first.'`);
    assert.equal((await groups()).length, 3);
    // ctrl+1/2/3 give a group the keys
    for (const n of [1, 3, 2]) {
      T.key(String(n), ['control']);
      await T.until(`ctrl+${n}: group ${n} has the keys`, `[...document.querySelectorAll('.egroup')].findIndex((g) => g.classList.contains('focus')) === ${n - 1}`);
    }
    assert.deepEqual(await T.js(`const fill = (g) => getComputedStyle(g.querySelector('.doc-tab.on')).backgroundColor, all = [...document.querySelectorAll('.egroup')]; return all.map((g) => fill(g) === fill(all[1]))`), [false, true, false], 'only the group with the keys has the primary-container pill');
    await T.click(CHAT);
    await T.js(`if (!S.layout.panelOpen) Panel.toggle(true)`);
    await T.until('the chat beside two files, over the panel', `document.querySelector('#view-chat').getClientRects().length > 0 && [...document.querySelectorAll('.egroup .view-file')].filter((v) => v.getClientRects().length).length === 2 && !document.querySelector('#panel').hidden`);
    await shots('w03-groups');  // mockup 2: the chat and two files, the panel open
    await T.js(`Panel.toggle(false)`);
    await T.click('.egroup .doc-tab[data-key="file:app/names.js"]');
    await T.js(`document.querySelectorAll('.egroup')[2].querySelector('.doc-tab [data-part=close]').click()`);
    await groupsAre('a group goes with its last tab', ['Chat names.js*', 'names.js reminders.js*']);
    // drag the chat's tab onto the right edge of the second group: a teal half shows where, and a new group is made there
    assert.deepEqual(await drag('.egroup [data-key="chat"]', '.gsplit > .egroup:last-child .group-body', 0.97, 0.5), ['right', TEAL]);
    await groupsAre('the chat moved to a new group on that edge', ['names.js*', 'names.js reminders.js*', 'Chat*']);
    assert.deepEqual(await T.js(`return [document.querySelector('.drop-overlay'), document.body.classList.contains('tab-dragging'), document.querySelector('#view-chat').getClientRects().length > 0]`), [null, false, true], 'the mark goes with the drop; the chat shows in its new group');
    // onto a strip: it lands at the drop point (here the strip's start), and the group it left goes
    assert.deepEqual((await drag('.egroup:last-child [data-key="chat"]', '.egroup .doc-tabs [role=tab]', 0.1, 0.5))[0], 'strip');
    await groupsAre('the chat in the first group again, its own group gone', ['Chat* names.js', 'names.js reminders.js*']);
    // onto the middle of a group: the tab moves into it
    assert.deepEqual(await drag('.gsplit > .egroup:last-child .doc-tab[data-key="file:app/reminders.js"]', '.egroup .group-body', 0.5, 0.5), ['centre', TEAL]);
    await groupsAre('moved into the first group', ['Chat names.js reminders.js*', 'names.js*']);
    // with ctrl it is a copy; within a strip a drag reorders
    assert.deepEqual((await drag('.egroup .doc-tab[data-key="file:app/reminders.js"]', '.gsplit > .egroup:last-child .group-body', 0.5, 0.5, true))[0], 'centre');
    await groupsAre('copied into the second group', ['Chat names.js reminders.js*', 'names.js reminders.js*']);
    await T.js(`const s = document.querySelector('.egroup .doc-tabs'), t = s.querySelector('[data-key="file:app/reminders.js"]'), to = s.querySelector('[data-key="file:app/names.js"]'), r = to.getBoundingClientRect(), dt = new DataTransfer();
      const at = { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.left + 4, clientY: r.top + 10 };
      t.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt })); to.dispatchEvent(new DragEvent('dragover', at)); to.dispatchEvent(new DragEvent('drop', at))`);
    await groupsAre('reordered in its strip', ['Chat reminders.js* names.js', 'names.js reminders.js*']);
    // the layout is the task's: the groups are there again after the window loads anew
    await T.js(`location.reload()`);
    await T.until('the window back with both groups', `typeof S !== 'undefined' && !!S.st && document.querySelectorAll('.egroup').length === 2`, 20000);
    await groupsAre('as they were left', ['Chat reminders.js* names.js', 'names.js reminders.js*']);
    await fresh();
  });

  step('W4 a tab\'s right-click menu works: Close, Close Others, Close to the Right, Close Saved, Close All (pinned tabs and unsaved edits survive), Copy Path, Copy Relative Path, Reveal in Side Bar, Keep Open, Pin and Unpin, Split Right, Split Down', async () => {
    const names = ['a.txt', 'b.txt', 'c.txt', 'd.txt'];
    write(Object.fromEntries(names.map((n) => [n, `${n}\n`])));
    await fresh();
    for (const n of names) await open(n);
    await groupsAre('four files open', ['Chat a.txt b.txt c.txt d.txt*']);
    // the same menu on every tab, in VS Code's order; what a tab cannot do is greyed
    await menuOn('b.txt');
    assert.deepEqual(await menuSays(), ['Close', 'Close Others', 'Close to the Right', 'Close Saved', 'Close All', '-', 'Copy Path', 'Copy Relative Path', '-', 'Reveal in Side Bar', '-', 'Keep Open', 'Pin (makes the tab small)', '-', 'Split Right', 'Split Down']);
    assert.deepEqual(await menuOff(), ['Keep Open'], 'a kept tab has nothing to keep');
    // at the pointer; rows have 4px corners, the first and last 12px
    assert.deepEqual(await T.js(`const m = document.querySelector('${MENU}'), r = m.getBoundingClientRect(), t = document.querySelector('${FILE_TAB}[data-key="file:b.txt"]').getBoundingClientRect(), rows = [...m.querySelectorAll('[role=menuitem]')];
      return [document.activeElement.textContent, r.left >= t.left && r.top >= t.top && r.bottom <= innerHeight, [...m.querySelectorAll('.text-label-medium')].map((k) => k.textContent), [rows[0], rows[1], rows.at(-1)].map((x) => getComputedStyle(x).borderTopLeftRadius)]`),
      ['CloseCtrl+W', true, ['Ctrl+W', 'Ctrl+\\'], ['12px', '4px', '12px']]);
    await shots('w04-tab-menu');
    T.key('Escape');
    await T.until('Esc closes the menu', `!document.querySelector('${MENU}')`);
    await groupsAre('and nothing else', ['Chat a.txt b.txt c.txt d.txt*']);
    await menuOn('Chat');
    assert.deepEqual(await menuOff(), ['Copy Path', 'Copy Relative Path', 'Reveal in Side Bar', 'Keep Open', 'Pin (makes the tab small)'], 'the chat closes as any tab; it has no path and is never pinned');
    await T.js(`document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))`);
    await T.until('a click elsewhere closes the menu', `!document.querySelector('${MENU}')`);
    // Pin: the tab moves to the strip's start and shrinks to its picture, as a browser's: no name, no ×, the name in its tooltip
    await pick('c.txt', 'Pin (makes the tab small)');
    await groupsAre('pinned', ['c.txt^ Chat a.txt b.txt d.txt*']);
    assert.deepEqual(await T.js(`const t = document.querySelector('${FILE_TAB}[data-key="file:c.txt"]'), r = t.getBoundingClientRect(), shown = (p) => getComputedStyle(t.querySelector('[data-part=' + p + ']')).display !== 'none';
      return [Math.round(r.width), Math.round(r.height), shown('label'), shown('close'), t.getAttribute('aria-label'), t.dataset.tip.endsWith('c.txt')]`), [28, 28, false, false, 'c.txt, pinned', true]);
    await shots('w04-pinned-tab');
    // the bulk closes skip the pinned tab only: the chat goes as any tab
    await pick('a.txt', 'Close Others');
    await groupsAre('Close Others', ['c.txt*^ a.txt']);
    for (const n of ['b.txt', 'd.txt']) await open(n);
    await pick('a.txt', 'Close to the Right');
    await groupsAre('Close to the Right', ['c.txt*^ a.txt']);
    for (const n of ['b.txt', 'd.txt']) await open(n);
    // Close Saved keeps a file with edits not saved
    await T.click(`${FILE_TAB}[data-key="file:b.txt"]`);
    await T.until('b.txt in the editor', `Tabs.group().code?.getModel()?.uri.path === '/b.txt'`, 15000);
    const [ex, ey] = await T.js(`const r = document.querySelector('.egroup.focus .view-file .view-lines').getBoundingClientRect(); return [Math.round(r.left + 2), Math.round(r.top + 10)]`);
    T.mouseClick(ex, ey);  // a click at the start of the file's first line
    await T.until('the keys are in the editor', `!!document.activeElement.closest('.egroup.focus .view-file .monaco-editor')`);
    T.wc.insertText('edited ');
    await groupsAre('an edit not saved', ['c.txt^ a.txt b.txt*! d.txt']);
    await pick('b.txt', 'Close Saved');
    await groupsAre('Close Saved', ['c.txt^ b.txt*!']);
    T.key('S', ['control']);  // after the menu, with no click in between: the shown file is saved
    await groupsAre('saved', ['c.txt^ b.txt*']);
    assert.equal(fs.readFileSync(path.join(fx.repo, 'b.txt'), 'utf8'), 'edited b.txt\n');
    await pick('b.txt', 'Close All');
    await groupsAre('Close All: the pinned tab stays', ['c.txt*^']);
    // Close closes the tab it was asked on, also one that is not shown
    await open('a.txt');
    await pick('c.txt', 'Unpin');
    await groupsAre('unpinned', ['c.txt a.txt*']);
    await pick('c.txt', 'Close');
    await groupsAre('Close', ['a.txt*']);
    // the paths, as VS Code copies them
    await clipboard.writeText('');
    await pick('a.txt', 'Copy Path');
    const copied = (what, want) => T.until(what, async () => (await clipboard.readText()) === want, 3000).catch(async () => assert.equal(await clipboard.readText(), want, what));
    await copied('the whole path is copied', path.join(fx.repo, 'a.txt'));
    await open('app/names.js', false);
    await pick('names.js', 'Copy Relative Path');
    await copied('the path inside the task\'s folder is copied', 'app/names.js');
    // Keep Open makes a preview tab stay
    await groupsAre('a preview tab', ['a.txt names.js*~']);
    await menuOn('names.js');
    assert.deepEqual(await menuOff(), []);
    T.key('Escape');
    await T.until('closed', `!document.querySelector('${MENU}')`);
    await pick('names.js', 'Keep Open');
    await groupsAre('kept', ['a.txt names.js*']);
    // Reveal in Side Bar: the file's row in Files, its folder opened
    await T.click(row('app'));
    await T.until('the folder folded', `document.querySelector('${row('app')}').getAttribute('aria-expanded') === 'false'`);
    await T.openTab('notes');
    await pick('names.js', 'Reveal in Side Bar');
    await T.until('the Code part, the file\'s row with the keys', `document.querySelector('#activity [data-id="code"]').getAttribute('aria-current') === 'page' && document.activeElement.dataset.path === 'app/names.js'`);
    // Split Right and Split Down
    await pick('names.js', 'Split Right');
    await groupsAre('Split Right', ['a.txt names.js*', 'names.js*']);
    await pick('a.txt', 'Split Down', 0);
    await groupsAre('Split Down', ['a.txt names.js*', 'a.txt*', 'names.js*']);
    await menuOn('names.js', 2);
    assert.deepEqual(await menuOff(), ['Keep Open', 'Split Right', 'Split Down'], 'with three groups there is no room for another');
    T.key('Escape');
    await T.until('closed', `!document.querySelector('${MENU}')`);
    // a middle click closes too, as in VS Code
    await T.js(`document.querySelectorAll('.egroup')[1].querySelector('.doc-tab').dispatchEvent(new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 }))`);
    await groupsAre('the middle click closed it, and its group', ['a.txt names.js*', 'names.js*']);
    await fresh();
    remove(names);
  });

  step('W4 the strip\'s "..." lists the open tabs in the shared menu: the shown one checked, the button pressed while it is open, the menu at its end; a pick shows that tab', async () => {
    write({ 'a.txt': 'a\n', 'b.txt': 'b\n' });
    await fresh();
    for (const n of ['a.txt', 'b.txt']) await open(n);
    const more = '.egroup.focus .group-actions [data-action="tabs"]', LIST = '[role=menu][aria-label="Open tabs"]';
    await T.click(more);
    await T.until('the list', `!!document.querySelector('${LIST}')`);
    await T.until('the list in place', `!document.querySelector('${LIST}').getAnimations().length`);
    assert.deepEqual(await T.js(`const m = document.querySelector('${LIST}'), b = document.querySelector('${more}');
      return [[...m.querySelectorAll('[role=menuitemradio]')].map((r) => r.querySelector('.flex-1').textContent + (r.getAttribute('aria-checked') === 'true' ? '*' : '')), b.dataset.state, Math.round(m.getBoundingClientRect().right - b.getBoundingClientRect().right)]`),
      [['Chat', 'a.txt', 'b.txt*'], 'pressed', 0]);
    await T.js(`[...document.querySelectorAll('${LIST} [role=menuitemradio]')].find((r) => r.querySelector('.flex-1').textContent === 'a.txt').click()`);
    await T.until('the list closed, the button no longer pressed', `!document.querySelector('${LIST}') && !document.querySelector('${more}')?.hasAttribute('data-state')`);
    await groupsAre('a.txt shown', ['Chat a.txt* b.txt']);
    await fresh();
    remove(['a.txt', 'b.txt']);
  });

  step('W10 the parts are cards: the side bar, each editor group and the panel 4px apart and from the window\'s edges, 8px corners, a 1px line, the window\'s darker colour between them; the activity strip and the bars lie flat', async () => {
    await fresh();
    await open('app/names.js');
    await T.click('.egroup.focus [data-action="split"]');
    await T.js(`Panel.toggle(true)`);
    await T.until('two groups over the panel', `document.querySelectorAll('.egroup').length === 2 && !document.querySelector('#panel').hidden`);
    const SCREEN = 'oklch(0.164405 0.00513452 219.773)', LINE = 'oklch(0.285405 0.00513452 219.773)', SIDE = 'oklch(0.224405 0.00513452 219.773)', BG = 'rgb(17, 20, 21)', NONE = 'rgba(0, 0, 0, 0)';
    for (const [sel, fill] of [['#side', SIDE], ['.egroup', BG], ['.gsplit > .egroup:last-child', BG], ['#panel', BG]]) {
      assert.deepEqual(await css(sel, 'borderTopLeftRadius', 'borderBottomRightRadius', 'borderTopWidth', 'borderTopColor', 'borderRightColor', 'backgroundColor', 'overflow'), ['8px', '8px', '1px', LINE, LINE, fill, 'hidden'], `${sel} is a card`);
    }
    assert.deepEqual([(await css('body', 'backgroundColor'))[0], await css('#activity', 'backgroundColor', 'borderRightWidth'), await css('#titlebar', 'backgroundColor', 'borderBottomWidth')], [SCREEN, [NONE, '0px'], [NONE, '0px']], 'the window\'s colour shows between the cards; the strip and the title bar lie flat on it');
    const [act, side, g1, g2, panel, sb, sash, psash] = await Promise.all(['#activity', '#side', '.egroup', '.gsplit > .egroup:last-child', '#panel', '#statusbar', '#resizer', '#panel-sash'].map(box));
    const w = await T.js(`return innerWidth`), gap = (x) => Math.round(x * 10) / 10;
    assert.deepEqual({ strip_to_side: gap(side.left - act.right), side_to_group: gap(g1.left - side.right), group_to_group: gap(g2.left - g1.right), group_to_panel: gap(panel.top - g1.bottom), panel_to_status: gap(sb.top - panel.bottom),
      side_to_status: gap(sb.top - side.bottom), right_edge: gap(w - g2.right), panel_right_edge: gap(w - panel.right), strip_width: act.width },
    { strip_to_side: 4, side_to_group: 4, group_to_group: 4, group_to_panel: 4, panel_to_status: 4, side_to_status: 4, right_edge: 4, panel_right_edge: 4, strip_width: 56 });
    assert.deepEqual([gap(sash.left - side.right), sash.width, gap(psash.top - g1.bottom), psash.height], [0, 4, 0, 4], 'each sash is the gap it sits in');
    // the heights of the bars and bands, VS Code's
    assert.deepEqual({ title: (await box('#titlebar')).height, side_title: (await box('#side-head')).height, tabs: (await box('.tab-bar')).height, crumbs: (await box('.egroup.focus .crumbs')).height,
      section: (await box('.group[data-group="files"] .side-title')).height, panel_tabs: (await box('#panel-bar')).height, status: sb.height },
    { title: 36, side_title: 35, tabs: 35, crumbs: 22, section: 22, panel_tabs: 35, status: 24 });
    // a sash turns teal while dragged, and the panel's drag sets its height
    const y = Math.round(psash.top + 2), x = Math.round(psash.left + 300);
    T.wc.sendInputEvent({ type: 'mouseMove', x, y });
    T.wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
    T.wc.sendInputEvent({ type: 'mouseMove', x, y: y - 60, button: 'left', modifiers: ['leftButtonDown'] });
    await T.until('the panel\'s sash, held, is teal', `getComputedStyle(document.querySelector('#panel-sash')).backgroundColor === '${TEAL}'`);
    T.wc.sendInputEvent({ type: 'mouseUp', x, y: y - 60, button: 'left', clickCount: 1 });
    await T.until('the panel 60px taller, kept for the task', `Math.round(document.querySelector('#panel').getBoundingClientRect().height) === 300 && JSON.parse(localStorage.getItem('sloth-prefs')).layout[${JSON.stringify(fx.issue)}].panelHeight === 300`);
    T.wc.sendInputEvent({ type: 'mouseMove', x: 5, y: 300 });
    await T.js(`setLayout({ ...S.layout, panelHeight: Layout.PANEL.start })`);
    await shots('w10-cards');
    await T.js(`Panel.toggle(false)`);
    await fresh();
  });

  // The main screen window's text is one M3 type step above VS Code's on purpose (T037): 14px on 20px lines, 13px breadcrumbs,
  // 14px tabs and chat; the bars round it (title bar, rail, side bar, status bar) keep VS Code's 13px and 11px.
  step('W11 sizes: 13px text in the bars, the main screen window a step up (14px / 20px, the chat too, 13px breadcrumbs, 14px tabs with 16px icons), a 13px command center, 11px status bar items, 13px 700 side bar headers, 13px 600 dialog titles; every size is a token', async () => {
    await fresh();
    await open('app/names.js');
    await T.click(CHAT);
    const size = async (sel, ...more) => css(sel, 'fontSize', ...more);
    assert.deepEqual({ window: await size('body'), main: await size('#groups', 'lineHeight'), chat: await size('#items .note-body', 'lineHeight'), chat_title: await size('#items .head .title', 'fontWeight'), title_bar: await size('#command-center'), status: await size('#sb-folder'),
      tab: await size('.doc-tab [data-part=label]'), side_title: await size('#side-head', 'textTransform', 'fontWeight'), section: await size('.group[data-group="files"] .fold-name', 'textTransform', 'fontWeight'), mode: await size('#mode-chip') },
    { window: ['13px'], main: ['14px', '20px'], chat: ['14px', '20px'], chat_title: ['14px', '600'], title_bar: ['13px'], status: ['11px'], tab: ['14px'], side_title: ['13px', 'none', '700'], section: ['13px', 'none', '700'], mode: ['11px'] });
    assert.match((await css('body', 'fontFamily'))[0], /^Quicksand/, 'the interface is Quicksand');
    await T.click(`${FILE_TAB}[data-key="file:app/names.js"]`);
    await T.until('the file\'s breadcrumbs', `document.querySelector('.egroup .crumbs').textContent === 'app›names.js'`);
    assert.deepEqual([await size('.egroup .crumbs'), await T.js(`return [...new Set([...document.querySelectorAll('.doc-tab > svg, .doc-tab > img, .group-actions svg')].map((i) => Math.round(i.getBoundingClientRect().width) + 'x' + Math.round(i.getBoundingClientRect().height)))]`)], [['13px'], ['16x16']], 'breadcrumbs 13px; every tab and title action icon 16px');
    assert.deepEqual(await css(`${FILE_TAB}`, 'paddingLeft', 'height'), ['12px', '28px'], 'a tab is the Material pill');
    // a dialog's title is 13px 600
    await T.js(`toggleHelp(true)`);
    assert.deepEqual(await size('#help-box h2', 'fontWeight'), ['13px', '600']);
    await T.js(`toggleHelp(false)`);
    // the sizes come from :root tokens (app.css), not from numbers in the rules
    assert.deepEqual(await T.js(`const r = getComputedStyle(document.documentElement); return Object.fromEntries(['--title-h', '--tab-h', '--crumb-h', '--side-head-h', '--sec-h', '--status-h', '--card-gap', '--card-r', '--tab-px', '--icon', '--fs', '--fs-small', '--fs-caps', '--lh'].map((t) => [t, r.getPropertyValue(t).trim()]))`),
      { '--title-h': '36px', '--tab-h': '35px', '--crumb-h': '22px', '--side-head-h': '35px', '--sec-h': '22px', '--status-h': '24px', '--card-gap': '4px', '--card-r': '8px', '--tab-px': '10px', '--icon': '16px', '--fs': '13px', '--fs-small': '12px', '--fs-caps': '11px', '--lh': '1.5' });
    const sheet = fs.readFileSync(path.join(__dirname, '../../renderer/groups.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.deepEqual(sheet.match(/font-size:\s*\d+px/g) || [], [], 'no text size is a bare number in the shell\'s own sheet');
    await T.openTab('code');
    await T.js(`setLayout({ ...S.layout, sideWidth: 300 })`);
    await T.click(CHAT);
    await shots('w11-type');  // the chat's text at its new size, beside the side bar's headers
    await fresh();
    await T.openTab('chat');  // the part the main steps end on
  });

  step('W1 Tasks opens over the whole window between the bars, raised at level 3 on the scrim, headed "Tasks" with a close button; Esc, × and the Tasks button close it and the window behind is as the user left it', async () => {
    await fresh();
    await T.openTab('scm');
    await open('app/names.js');
    const where = () => T.js(`return { tabs: [...document.querySelectorAll('.egroup')].map((g) => g.querySelector('.doc-tab.on')?.dataset.key),
      part: document.querySelector('#activity nav [aria-current="page"]')?.dataset.id, side: !document.querySelector('#app').classList.contains('side-hidden'),
      shown: ['#activity', '#side', '#groups'].map((s) => document.querySelector(s).getClientRects().length > 0), groups: document.querySelector('#groups').getBoundingClientRect().toJSON() }`);
    const before = await where();
    assert.deepEqual([before.tabs, before.part, before.side, before.shown], [['file:app/names.js'], 'scm', true, [true, true, true]]);
    const isOpen = `!document.querySelector('#board').hidden && document.querySelectorAll('#board-columns > section').length > 0`;
    await T.click('#tasks-open');
    await T.until('the Tasks overlay is open with its columns', isOpen);
    assert.deepEqual(await T.js(`const b = document.querySelector('#board').getBoundingClientRect(), top = document.querySelector('#titlebar').getBoundingClientRect().bottom, foot = document.querySelector('#statusbar').getBoundingClientRect().top;
      const g = document.querySelector('#groups').getBoundingClientRect(), s = document.querySelector('#side').getBoundingClientRect(), t = document.querySelector('#tasks-open').getBoundingClientRect();
      const on = (r) => document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return [b.left, b.top === top, b.right === innerWidth, b.bottom === foot, on(g).closest('#board') !== null, on(s).closest('#board') !== null, on(t).closest('#tasks-open') !== null]`),
    [0, true, true, true, true, true, true], 'the overlay covers the rail, side bar and editor from the top bar to the status bar; the top bar stays reachable');
    assert.deepEqual(await T.js(`const [scrim, panel] = document.querySelector('#board').children, probe = document.body.appendChild(Object.assign(document.createElement('div'), { className: 'bg-surface-container-low' }));
      const want = getComputedStyle(probe).backgroundColor; probe.remove();
      const p = getComputedStyle(panel), e = document.elementFromPoint(document.querySelector('#board').getBoundingClientRect().left + 4, innerHeight / 2);
      return [getComputedStyle(scrim).backgroundColor, e === scrim, p.backgroundColor === want, p.boxShadow.replace(/^(rgba\\(0, 0, 0, 0\\) 0px 0px 0px 0px, )+/, ''), panel.querySelector('h2').textContent,
        document.querySelector('#board-close').getAttribute('aria-label'), document.activeElement.id, document.querySelector('#tasks-open').getAttribute('aria-pressed'), document.querySelector('#board').getAttribute('role')]`),
    ['oklab(0 0 0 / 0.32)', true, true, 'rgba(0, 0, 0, 0.3) 0px 1px 3px 0px, rgba(0, 0, 0, 0.15) 0px 4px 8px 3px', 'Tasks', 'Close (Esc)', 'board', 'true', 'dialog'],
    'the scrim at 32% shows round the panel; the panel is surface-container-low at shadow level 3, headed Tasks, the keyboard inside it');
    assert.deepEqual(await where(), before, 'open, the window behind is neither hidden nor laid out again');
    await T.shot('w01-board-overlay');
    T.key('Escape');
    await T.until('Esc closes the overlay', `document.querySelector('#board').hidden && document.querySelector('#tasks-open').getAttribute('aria-pressed') === 'false'`);
    assert.deepEqual(await where(), before, 'after Esc: the same tab, the same side part');
    await T.click('#tasks-open');
    await T.until('open again', isOpen);
    await T.click('#board-close');
    await T.until('× closes the overlay', `document.querySelector('#board').hidden`);
    assert.deepEqual(await where(), before, 'after ×: the same tab, the same side part');
    await T.click('#tasks-open');
    await T.until('the Tasks button opens it', isOpen);
    await T.click('#tasks-open');
    await T.until('the Tasks button closes it', `document.querySelector('#board').hidden && document.querySelector('#tasks-open').getAttribute('aria-pressed') === 'false'`);
    assert.deepEqual(await where(), before, 'after the Tasks button: the same tab, the same side part');
    const shown = `[!document.querySelector('#tasks').hidden, !document.querySelector('#board').hidden]`;
    await T.js(`toggleTasks(true)`);
    await T.click('#tasks-open');
    await T.until('the board opened over the Tasks box closes the box', `JSON.stringify(${shown}) === '[false,true]'`);
    await T.js(`toggleTasks(true)`);
    await T.until('the Tasks box opened over the board closes the board', `JSON.stringify(${shown}) === '[true,false]'`);
    await T.js(`toggleTasks(false)`);
    // a task with no title shows its folder on one line, cut in the middle: the start, then the last folder whole
    const other = path.join(path.dirname(fx.g), 'sloth-w01long'), cwd = '/home/someone/Development/personal/worktree/projects/a/very/deep/folder/alpha-int';
    fs.mkdirSync(other, { recursive: true });
    fs.writeFileSync(path.join(other, 'group.json'), JSON.stringify({ front: 'ai_sloth', name: 'w01long', cwd: { coordinator: cwd } }));
    const was = T.win.getContentSize();
    try {
      await T.click('#tasks-open');
      const line = `document.querySelector('#board-sloth-w01long [data-path]')`;
      await T.until('the task without a title on the board', `!!${line}`);
      const cut = () => T.js(`const l = ${line}, [head, tail] = l.children;
        return [Math.round(l.getBoundingClientRect().height) === parseFloat(getComputedStyle(l).lineHeight), head.textContent.startsWith('/home/someone/'), head.scrollWidth > head.clientWidth, tail.textContent, tail.scrollWidth <= tail.clientWidth, l.dataset.tip]`);
      for (const [w, hgt] of [[1600, 1000], [1100, 800]]) {
        await T.size(w, hgt);
        assert.deepEqual(await cut(), [true, true, true, 'alpha-int', true, cwd], `at ${w}: one line, its start cut, the last folder whole, the whole path in the tooltip`);
        await T.shot(`w01-board-path-${w}`);
      }
      await T.click('#board-close');
    } finally { fs.rmSync(other, { recursive: true }); await T.size(...was); }
    await fresh();
    await T.openTab('chat');
  });

  step('W1 the board\'s New task closes the board and shows the New task page, in view', async () => {
    await T.click('#tasks-open');
    await T.until('the board is open with New task in its header, beside Close', `!document.querySelector('#board').hidden && document.querySelector('#board-new').getAttribute('aria-label') === 'New task'
      && document.querySelector('#board-new').nextElementSibling === document.querySelector('#board-close')`);
    await T.click('#board-new');
    await T.until('the board closed, the New task page on screen with nothing over its title', `document.querySelector('#board').hidden && (() => { const t = document.querySelector('.view-newtask h1'), r = t?.getBoundingClientRect();
      return !!r && r.width > 0 && t.contains(document.elementFromPoint(r.left + 4, r.top + r.height / 2)); })()`);
    await T.shot('w01-board-new-task');
    await T.click('[data-close="newtask"]');
    await T.until('the page closes', `!document.querySelector('[data-tab-kind="newtask"]')`);
  });

  step('W1 the task switcher\'s New task opens the New task page, not the Tasks box; its controls on M3 heights', async () => {
    await T.click('#command-center');
    await T.until('the switcher', `!document.querySelector('#task-quick').hidden`);
    await T.click('#task-new');
    await T.until('the New task page, the switcher and the Tasks box shut', `document.querySelector('[data-tab-kind="newtask"]')?.getAttribute('aria-selected') === 'true' && document.querySelector('#task-quick').hidden && document.querySelector('#tasks').hidden`);
    await T.until('its repositories are read', `!!document.querySelector('#nt-repos').childElementCount`);
    const height = (q) => T.js(`return Math.round(document.querySelector('${q}').getBoundingClientRect().height)`);
    assert.deepEqual([await height('label:has(#nt-task)'), await height('#nt-root-pick'), await height('#nt-start')], [58, 40, 40], 'the filled text field the dialogs use (in the editor area\'s one step bigger type), buttons 40');
    await T.shot('w01-switcher-new-task');
    await T.click('[data-close="newtask"]');
    await T.until('the page closes', `!document.querySelector('[data-tab-kind="newtask"]')`);
  });
};
