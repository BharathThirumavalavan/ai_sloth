const { drawnRgb } = require('../drive');

module.exports = (step, T) => {
  const { assert } = T;
  const CHAT = '#doc-head [data-key="chat"]';
  const lightness = (sel, prop) => T.js(`const m = ${drawnRgb}(getComputedStyle(document.querySelector('${sel}')).${prop}).match(/\\d+/g).map(Number);
    return (0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]) / 255`);
  const within = (inner, outer) => T.js(`const a = document.querySelector('${inner}').getBoundingClientRect(), b = document.querySelector('${outer}').getBoundingClientRect();
    return a.left >= b.left - 1 && a.right <= b.right + 1`);
  const ASKS = '● Bash(npm install date-fns)\n  Do you want to proceed?\n  ❯ 1. Yes\n    2. Yes, and don\'t ask again for npm install\n    3. No\n';
  const screenFile = () => T.path.join(T.fx.hcDir, `${T.fx.issue}-${T.SESSION}.screen`);
  let kept = null;
  const sessionBack = () => { if (kept !== null) T.screen(T.SESSION, kept); kept = null; T.states({ [T.SESSION]: 'working' }); };
  const sessionAsks = async (before = '') => {
    kept ??= T.fs.readFileSync(screenFile(), 'utf8');
    T.screen(T.SESSION, before + ASKS);
    T.states({ [T.SESSION]: 'blocked' });
    await T.js(`showPeek(${JSON.stringify(T.SESSION)})`);
    await T.until('the permission card', `!document.querySelector('#prompt-card').hidden`, 15000);
  };

  step('W36 a light background takes M3 light tones: tonal buttons and status pills turn light with dark words, the accent darkens to read on it, and the default background brings the dark tones back', async () => {
    await T.openSession();
    await T.click(CHAT);
    await T.until('the stage card', `!!document.querySelector('#chat .item, #step-notes')`, 15000);
    await T.js(`document.body.append(Object.assign(document.createElement('span'), { id: 'w36-probe', className: 'bg-secondary-container text-on-secondary-container' }), Object.assign(document.createElement('span'), { id: 'w36-pill', className: 'bg-neutral-container text-primary' }))`);
    await T.until('the light set applied once the window\'s own saved colours are in (read once at start)', async () => {
      await T.js(`Settings.applyTheme({ background: '#f4f7f7' })`);
      await T.sleep(300);
      return (await T.js(`return document.documentElement.dataset.scheme`)) === 'light' && await lightness('#w36-probe', 'backgroundColor') > 0.7;
    });
    assert.ok(await lightness('#w36-probe', 'color') < 0.25, 'its words are dark');
    assert.ok(await lightness('#w36-pill', 'backgroundColor') > 0.7, 'a neutral pill is light');
    assert.ok(await lightness('#w36-pill', 'color') < 0.45, 'the accent as words is dark enough to read on the light page');
    await T.shot('w36-light-chat');
    await T.js(`Settings.applyTheme({})`);
    assert.equal(await T.js(`return document.documentElement.dataset.scheme ?? null`), null, 'the default background is dark again');
    assert.ok(await lightness('#w36-probe', 'backgroundColor') < 0.3, 'the tonal container is dark again');
    await T.js(`document.getElementById('w36-probe').remove(); document.getElementById('w36-pill').remove()`);
  });

  step('W36 the permission card is a neutral card: only its key and its thin edge are amber; on a narrow page it sits under the session\'s screen', async () => {
    await sessionAsks();
    const [bg, high] = [await T.js(`return getComputedStyle(document.querySelector('#prompt-card')).backgroundColor`),
      await T.js(`const s = Object.assign(document.createElement('span'), { className: 'bg-surface-container-high' }); document.body.append(s); const c = getComputedStyle(s).backgroundColor; s.remove(); return c`)];
    assert.equal(bg, high, 'the card is the neutral surface, not a filled amber');
    assert.ok(await T.js(`return document.querySelector('#prompt-card .icon').classList.contains('text-warn-icon')`), 'the key is the amber hint');
    await T.shot('w36-permission-wide');
    const was = T.win.getContentSize();
    await T.size(700, 700);
    assert.deepEqual(await T.js(`const s = document.querySelector('#peek-screen').getBoundingClientRect(), c = document.querySelector('#prompt-card').getBoundingClientRect();
      return { under: c.top >= s.bottom - 1, aligned: Math.abs(c.left - s.left) < 2, roomy: s.height >= 150, s: [s.left, s.top, s.width, s.height], c: [c.left, c.top, c.width, c.height] }`)
      .then(({ under, aligned, roomy, s, c }) => (under && aligned && roomy ? 'stacked' : JSON.stringify({ s, c }))), 'stacked', 'the card is under the screen, as wide as it, and the screen keeps room to read');
    await T.shot('w36-permission-narrow');
    await T.size(...was);
  });

  step('W36 on a light background the session\'s screen reads: every coloured line is at least 4.5:1 on it; the dark background keeps the dark colours', async () => {
    await T.click(CHAT);
    await sessionAsks('\x1b[38;5;215m✻ Writing the summary…\x1b[0m\n\x1b[32m3 files changed\x1b[0m\n● Edit app/names.js\n  ⎿  done\n');
    const contrasts = `const lum = (c) => { const [r, g, b] = c.match(/\\d+/g).map(Number).map((v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      const bg = lum(${drawnRgb}(getComputedStyle(document.querySelector('#peek-screen')).backgroundColor));
      return [...document.querySelectorAll('#peek-screen .sl, #peek-screen .sl span')].filter((e) => e.textContent.trim()).map((e) => { const f = lum(${drawnRgb}(getComputedStyle(e).color)); return (Math.max(f, bg) + 0.05) / (Math.min(f, bg) + 0.05); })`;
    await T.js(`Settings.applyTheme({ background: '#f4f7f7' })`);
    await T.until('the screen repainted light', async () => (await T.js(contrasts)).length > 0 && Math.min(...await T.js(contrasts)) >= 4.5, 8000);
    await T.shot('w36-light-session');
    await T.js(`Settings.applyTheme({})`);
    await T.until('the dark colours back: light words on the dark screen, every line still 4.5:1', async () => (await T.js(`return document.documentElement.dataset.scheme ?? null`)) === null
      && await lightness('#peek-screen', 'backgroundColor') < 0.3 && Math.min(...await T.js(contrasts)) >= 4.5, 8000);
    sessionBack();
  });

  step('W36 the window, the dock entry and notifications use the logo, a rounded square transparent at its corners; the build has every size', async () => {
    const { nativeImage } = require('electron'), path = require('node:path'), desktop = path.join(__dirname, '..', '..');
    const at = (img, x, y) => img.toBitmap()[(y * img.getSize().width + x) * 4 + 3];
    const icon = nativeImage.createFromPath(path.join(desktop, 'icon.png'));
    assert.deepEqual(icon.getSize(), { width: 512, height: 512 });
    assert.deepEqual([at(icon, 0, 0), at(icon, 511, 0), at(icon, 256, 256), at(icon, 256, 4), at(icon, 256, 508)], [0, 0, 255, 255, 255], 'corners clear, the middle and the top and bottom edges opaque');
    for (const size of [16, 32, 48, 64, 128, 256, 512]) assert.deepEqual(nativeImage.createFromPath(path.join(desktop, 'build/icons', `${size}x${size}.png`)).getSize(), { width: size, height: size }, `${size}px icon`);
  });

  step('W36 the task area (switcher menu, Tasks board) wears its own colour from one token; the top bar\'s pill and the rest of the window keep their own look', async () => {
    await T.click(CHAT);
    const role = (n, sel = 'body') => T.js(`const s = Object.assign(document.createElement('span'), { style: 'color: var(--color-${n})' }); document.querySelector('${sel}').append(s); const c = getComputedStyle(s).color; s.remove(); return c`);
    const [task, taskBox, teal, tealBox] = [await role('task'), await role('task-container'), await role('primary'), await role('primary-container')];
    assert.notEqual(task, teal, 'the task colour is not the teal');
    assert.notEqual(await T.js(`return getComputedStyle(document.querySelector('#command-center')).backgroundColor`), taskBox, 'the top bar\'s switcher pill is not filled with the task colour');
    assert.equal(await role('primary', '#title-center'), teal, 'the top bar keeps the teal');
    assert.equal(await role('primary', '#chat-box'), teal, 'the chat keeps the teal');
    assert.equal(await role('primary-container', '#activity'), tealBox, 'the rail keeps the teal container');
    const colour = (sel) => T.js(`return getComputedStyle(document.querySelector('${sel}')).color`);
    await T.js(`Board.toggle(true)`);
    await T.until('the Tasks board', `!!document.querySelector('#board-new')`);
    await T.click('#command-center');
    await T.until('the title menu', `!!document.querySelector('#title-menu')`);
    for (const sel of ['#title-menu', '#board']) assert.equal(await role('primary', sel), task, `${sel} takes the task colour as its accent`);
    assert.equal(await colour('#title-menu [data-value="new"] .icon'), task, 'New task… is in the task colour');
    T.key('Escape');
    await T.until('the title menu closed', `!document.querySelector('#title-menu')`);
    assert.equal(await T.js(`return getComputedStyle(document.querySelector('#board-new')).backgroundColor`), task, 'the board\'s New task button is filled with the task colour');
    await T.js(`Board.toggle(false)`);
    await T.until('the board closed', `!Board.isOpen()`);
    assert.notEqual(await colour('#tasks-open .icon'), task, 'the Task board button in the title bar is grey, like the other title bar icons');
  });

  step('W36 Settings wears its pink: the picked Settings icon of the sidebar tabs, its picked Settings tab and its picked page in its side bar menu in one pink, and the controls of its pages; the picked Chat tab and a toggle in the chat keep the teal', async () => {
    const role = (n, sel = 'body') => T.js(`const s = Object.assign(document.createElement('span'), { style: 'background: var(--color-${n})' }); document.querySelector('${sel}').append(s); const c = getComputedStyle(s).backgroundColor; s.remove(); return c`);
    const tealBox = await role('primary-container'), settingsBox = await role('primary-container', '#side-settings');
    assert.notEqual(settingsBox, tealBox, 'the Settings container is not the teal one');
    assert.equal(await role('primary-container', '#doc-head [data-tab-kind="chat"]'), tealBox, 'the Chat tab picks in teal');
    await T.js(`Settings.open()`);
    await T.until('the Settings tab picked', `!!document.querySelector('#doc-head [data-tab-kind="settings"][aria-selected="true"]')`);
    await T.sleep(400);
    assert.equal(await T.js(`return getComputedStyle(document.querySelector('#settings-open')).backgroundColor`), await T.js(`const s = Object.assign(document.createElement('span'), { style: 'background: var(--sec-settings)' }); document.body.append(s); const c = getComputedStyle(s).backgroundColor; s.remove(); return c`), 'the picked Settings icon is the Settings pink');
    assert.equal(await T.js(`return getComputedStyle(document.querySelector('#doc-head [data-tab-kind="settings"][aria-selected="true"]')).backgroundColor`), settingsBox, 'the picked Settings tab is the Settings pink');
    const pickedPage = '#side-settings [role="listbox"] [aria-selected="true"] > span > span';
    await T.until('a picked Settings page row', `!!document.querySelector('${pickedPage}')`);
    const pageRow = await T.js(`return getComputedStyle(document.querySelector('${pickedPage}')).backgroundColor`);
    assert.equal(pageRow, settingsBox, 'the picked Settings page row is the same pink as the Settings tab');
    const chosen = '#view-settings [role="radiogroup"] [aria-checked="true"]';
    await T.until('the first page with Every task / This task only', `!!document.querySelector('${chosen}')`);
    const settingsPrimary = await role('primary', '#side-settings');
    assert.equal(await T.js(`return getComputedStyle(document.querySelector('${chosen}')).backgroundColor`), settingsPrimary, 'the chosen side of Every task / This task only is the Settings pink');
    assert.ok(await T.js(`return !!document.querySelector('${chosen} .icon')?.offsetWidth && !document.querySelector('#view-settings [role="radiogroup"] [aria-checked="false"] .icon')?.offsetWidth`), 'only the chosen side has its check');
    await T.click('#side-settings [data-id="tasks"]');
    await T.until('the Tasks page', `!!document.querySelector('#view-settings [data-session-command]')`);
    assert.equal(await T.js(`return getComputedStyle(document.querySelector('#side-settings [data-id="tasks"] .icon')).color`), await T.js(`const s = Object.assign(document.createElement('span'), { style: 'color: var(--color-task)' }); document.body.append(s); const c = getComputedStyle(s).color; s.remove(); return c`), 'the Tasks page icon is in the task colour');
    const primary = await role('primary');
    assert.notEqual(settingsPrimary, primary, 'the Settings pink is not the teal');
    await T.click('#side-settings [data-id="appearance"]');
    await T.until('the Appearance page with a toggle on', `!!document.querySelector('#view-settings [role="switch"][aria-checked="true"]')`);
    assert.equal(await T.js(`return getComputedStyle(document.querySelector('#view-settings [role="switch"][aria-checked="true"]')).backgroundColor`), settingsPrimary, 'a toggle on in Settings is the Settings pink');
    await T.shot('w36-settings');
    await T.click(CHAT);
    await T.until('the Chat tab picked', `!!document.querySelector('#doc-head [data-tab-kind="chat"][aria-selected="true"]')`);
    assert.equal(await T.js(`const t = M3.switchControl({ selected: true, label: 'elsewhere' }); document.querySelector('#chat-box').append(t); const c = getComputedStyle(t).backgroundColor; t.remove(); return c`), primary, 'a toggle on in the chat keeps the primary');
  });

  step('W36 each tab\'s icon wears its area colour, picked or not, and reads at 3:1 or more on its picked fill; file and diff tabs keep their file-type icons', async () => {
    const { fx, fs, path } = T;
    fs.mkdirSync(path.join(fx.g, 'docs'), { recursive: true });
    fs.writeFileSync(path.join(fx.g, 'docs', 'tab-colours.md'), '# Tab colours\n');
    fx.taskDb('INSERT INTO docs (slug, title, kind, path, summary, by, at) VALUES (?, ?, ?, ?, ?, ?, ?)', ['tab-colours', 'Tab colours', 'doc', 'docs/tab-colours.md', '', 'agent:builder', '2026-12-01T10:00:00Z']);
    await T.closeAllTabs();
    await T.js(`openFile('app/names.js')`);
    fx.taskDb('INSERT OR REPLACE INTO words (word, meaning, by, state, at) VALUES (?, ?, ?, ?, ?)', ['tint', 'a tab colour', 'agent:builder', 'kept', '2026-12-16T00:00:00Z']);
    await T.js(`NOTES.key = ''; await refreshNotes(); openNoteItem('words', 'tint'); return 1`);
    await T.openTab('notes');
    await T.until('the doc is read', `!!tdDoc('tab-colours')`, 15000);
    await T.js(`openDoc('tab-colours')`);
    await T.js(`Settings.open()`);
    await T.js(`showDiff({ repo: ${JSON.stringify(fx.repo)}, path: 'app/reminders.js', letter: 'M' })`);
    await T.until('six tabs', `['chat', 'file', 'dictionary', 'taskdoc', 'settings', 'diff'].every((k) => document.querySelector('#doc-head [data-tab-kind="' + k + '"]'))`, 15000);
    const WANT = { chat: '--sec-chat', dictionary: '--sec-notes', taskdoc: '--sec-notes', settings: '--sec-settings' };
    const look = (kind) => T.js(`const t = document.querySelector('#doc-head [data-tab-kind="${kind}"]'), lead = t.firstElementChild, s = document.createElement('span'); s.style.color = 'var(${WANT[kind] || '--sec-chat'})'; t.append(s);
      const want = ${drawnRgb}(getComputedStyle(s).color); s.remove();
      const lum = (c) => c.match(/\\d+/g).slice(0, 3).map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
      const fg = ${drawnRgb}(getComputedStyle(lead).color), bg = ${drawnRgb}(getComputedStyle(t).backgroundColor), [hi, lo] = [lum(fg), lum(bg)].sort((a, b) => b - a);
      return { glyph: lead.classList.contains('icon'), matches: fg === want, ratio: (hi + 0.05) / (lo + 0.05), picked: t.getAttribute('aria-selected') === 'true' }`);
    for (const kind of Object.keys(WANT)) {
      const idle = await look(kind);
      assert.deepEqual([idle.glyph, idle.matches], [true, true], `the ${kind} tab's icon is in ${WANT[kind]} when not picked`);
      await T.js(`showTab(document.querySelector('#doc-head [data-tab-kind="${kind}"]').dataset.key)`);
      await T.until(`the ${kind} tab picked`, `document.querySelector('#doc-head [data-tab-kind="${kind}"]').getAttribute('aria-selected') === 'true'`);
      await T.sleep(300);
      const picked = await look(kind);
      assert.ok(picked.matches && picked.ratio >= 3, `the ${kind} tab's icon keeps its colour on its picked fill at ${picked.ratio.toFixed(2)}:1`);
    }
    for (const kind of ['file', 'diff']) assert.equal((await look(kind)).glyph, false, `the ${kind} tab keeps its file-type icon`);
    await T.shot('w36-tab-icons');
  });

  step('W36 the profile card wears the user\'s green (user-primary) and the Tasks dialog the task colour (task); the rest keeps the teal', async () => {
    await T.click(CHAT);
    const role = (n) => T.js(`const s = Object.assign(document.createElement('span'), { style: 'background: var(--color-${n})' }); document.body.append(s); const c = getComputedStyle(s).backgroundColor; s.remove(); return c`);
    const bg = (sel) => T.js(`return getComputedStyle(${sel}).backgroundColor`);
    const [green, blue, teal] = [await role('user-primary'), await role('task'), await role('primary')];
    assert.ok(green !== teal && blue !== teal, 'three colours');
    await T.click('#user-open');
    await T.until('the profile menu', `!!document.querySelector('#profile [data-value="person"]')`);
    await T.click('#profile [data-value="person"]');
    const SAVE = `[...document.querySelectorAll('#profile-edit button')].find((b) => b.textContent === 'Save')`;
    await T.until('its Save', `!!${SAVE}?.getClientRects().length`);
    assert.equal(await bg(SAVE), green, 'Save in the profile dialog is user-primary');
    T.key('Escape');
    await T.until('the dialog shut', `!document.querySelector('#profile-edit') && !document.querySelector('#profile')`);
    await T.js(`openNewTask()`);
    await T.until('the New task page', `!!document.querySelector('#task-start')`);
    assert.equal(await bg(`document.querySelector('#task-start')`), blue, 'Start on the New task page is the task colour');
    await T.click('#new-task-cancel');
    await T.until('the page closes', `!Layout.groupOf(S.layout, 'newtask')`);
    assert.equal(await bg(`document.querySelector('#chat-box')`) !== green, true);
  });

  step('W36 a narrow window: the folder name stays whole in the title, the active tab scrolls into view, and the Appearance preview wraps inside its page', async () => {
    await T.click(CHAT);
    const was = T.win.getContentSize();
    await T.size(860, 700);
    assert.ok(await T.js(`const f = document.querySelector('#folder'); return f.textContent.length > 0 && f.scrollWidth <= f.clientWidth`), 'the folder name is not cut');
    await T.js(`Settings.open('appearance')`);
    await T.until('the Appearance page', `document.querySelector('#view-settings h1')?.textContent === 'Appearance'`);
    await T.sleep(400);
    assert.ok(await within('#doc-head .doc-tabs .on', '#doc-head .doc-tabs'), 'the active tab is whole in the strip');
    assert.ok(await T.js(`const p = document.querySelector('[data-preview]'), r = p.getBoundingClientRect(); return [...p.children].every((c) => c.getBoundingClientRect().right <= r.right + 1)`), 'every preview part is inside its box');
    await T.shot('w36-narrow-appearance');
    await T.size(...was);
  });

  step('W36 scrolled up, the chat leaves room under its last message for "Latest"; at the bottom the room goes with it', async () => {
    await T.click(CHAT);
    await T.until('the chat scrolls', `document.querySelector('#chat').scrollHeight > document.querySelector('#chat').clientHeight + 100`, 15000);
    await T.js(`const c = document.querySelector('#chat'); c.scrollTop = 0; c.dispatchEvent(new Event('scroll'))`);
    await T.until('the hint shows', `!document.querySelector('#new-hint').hidden`);
    assert.equal(await T.js(`return getComputedStyle(document.querySelector('#chat')).paddingBottom`), '48px', 'room for Latest; the agents chip is in the title bar, so it takes none');
    await T.click('#new-hint');
    await T.until('at the bottom the hint hides', `document.querySelector('#new-hint').hidden`);
    assert.ok(await T.js(`return !document.querySelector('#chat').classList.contains('hinted')`), 'the room goes');
    assert.deepEqual(await T.js(`const c = document.querySelector('#chat'), block = Object.assign(document.createElement('div'), { style: 'height: 600px' });
      document.querySelector('#items').append(block); c.dispatchEvent(new Event('scroll'));
      const got = [S.stick, document.querySelector('#new-hint').hidden];
      block.remove(); c.dispatchEvent(new Event('scroll'));
      return got`), [true, true], 'a taller chat keeps following the end, no Latest');
  });

  step('W36 scrolled up past the goal card to read the last message, the chat stays there when something under it grows', async () => {
    await T.click(CHAT);
    await T.until('the goal card under the messages', `!!document.querySelector('#goal-card > *')`, 15000);
    const top = await T.js(`const c = document.querySelector('#chat'), last = document.querySelector('#items').lastElementChild;
      c.scrollTop = c.scrollHeight; await new Promise((r) => setTimeout(r, 200));
      c.scrollTop -= c.getBoundingClientRect().bottom - last.getBoundingClientRect().bottom < 60 ? 0 : 150; await new Promise((r) => setTimeout(r, 200));
      const at = c.scrollTop; document.querySelector('#working').style.paddingBottom = '40px'; await new Promise((r) => setTimeout(r, 300));
      document.querySelector('#working').style.paddingBottom = ''; return [last.getBoundingClientRect().bottom <= c.getBoundingClientRect().bottom, S.stick, c.scrollTop - at]`);
    assert.deepEqual(top, [true, false, 0], 'the last message is in view, the chat does not follow, and it has not moved');
    await T.click('#new-hint');
  });

  step('W36 the chat opens at its end with no "Latest"; at the end, a question arriving with its answer box keeps the chat there', async () => {
    const { fx, fs, path } = T, inbox = path.join(fx.g, 'inbox.jsonl'), was = fs.readFileSync(inbox, 'utf8');
    const atEnd = `(() => { const c = document.querySelector('#chat'); return c.scrollHeight - c.scrollTop - c.clientHeight < 24 })()`;
    await T.js(`location.reload()`);
    await T.until('the window back with the chat', `typeof S === 'object' && !!S.st && document.querySelectorAll('#items .item').length > 3`, 15000);
    await T.click(CHAT);
    await T.until('at the end, no Latest', `${atEnd} && document.querySelector('#new-hint').hidden`, 5000);
    await T.sleep(1500);
    assert.deepEqual(await T.js(`return [${atEnd}, document.querySelector('#new-hint').hidden, S.stick]`), [true, true, true], 'still at the end once it settles');
    try {
      fs.appendFileSync(inbox, `${JSON.stringify({ at: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), from: T.SESSION, kind: 'question', by: 'test', text: '**Which branch to build on**\n**What I need from you:**\n- Build on main or on the release branch?', answer: { type: 'one', choices: ['main', 'release'] } })}\n`);
      await T.until('the question with its answer box', `!!document.querySelector('#items > :last-child .answer-form')`, 10000);
      await T.until('the chat follows to the answer box', atEnd, 3000);
      await T.sleep(800);
      assert.deepEqual(await T.js(`return [S.stick, document.querySelector('#new-hint').hidden, ${atEnd}]`), [true, true, true], 'still following the end: no Latest');
    } finally {
      fs.writeFileSync(inbox, was);
    }
  });
};
