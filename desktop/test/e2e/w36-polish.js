const { drawnRgb } = require('../drive');

module.exports = (step, T) => {
  const { assert } = T;
  const CHAT = '.egroup [data-key="chat"]';
  const lightness = (sel, prop) => T.js(`const m = ${drawnRgb}(getComputedStyle(document.querySelector('${sel}')).${prop}).match(/\\d+/g).map(Number);
    return (0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]) / 255`);
  const within = (inner, outer) => T.js(`const a = document.querySelector('${inner}').getBoundingClientRect(), b = document.querySelector('${outer}').getBoundingClientRect();
    return a.left >= b.left - 1 && a.right <= b.right + 1`);
  const ASKS = '● Bash(npm install date-fns)\n  Do you want to proceed?\n  ❯ 1. Yes\n    2. Yes, and don\'t ask again for npm install\n    3. No\n';
  const builderAsks = async (before = '') => {
    T.screen('builder', before + ASKS);
    T.states({ builder: 'blocked' });
    await T.js(`if (!document.querySelector('#grp-team')?.offsetParent) document.querySelector('#activity [data-id="chat"]').click()`);
    await T.until('the team list', `!!document.querySelector('#grp-team .card[data-role="builder"]:not(.smith)')`);
    await T.click('#grp-team .card[data-role="builder"]:not(.smith)');
    await T.until('the permission card', `!document.querySelector('#prompt-card').hidden`, 15000);
  };

  step('W36 a light background takes M3 light tones: tonal buttons and status pills turn light with dark words, the accent darkens to read on it, and the default background brings the dark tones back', async () => {
    await T.click(CHAT);
    await T.until('the stage card', `!!document.querySelector('#chat .item, #step-notes')`, 15000);
    await T.js(`Settings.applyTheme({ background: '#f4f7f7' })`);
    assert.equal(await T.js(`return document.documentElement.dataset.scheme`), 'light');
    await T.js(`document.body.append(Object.assign(document.createElement('span'), { id: 'w36-probe', className: 'bg-secondary-container text-on-secondary-container' }), Object.assign(document.createElement('span'), { id: 'w36-pill', className: 'bg-neutral-container text-primary' }))`);
    assert.ok(await lightness('#w36-probe', 'backgroundColor') > 0.7, 'a tonal container is light');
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
    await builderAsks();
    const [bg, high] = [await T.js(`return getComputedStyle(document.querySelector('#prompt-card')).backgroundColor`),
      await T.js(`const s = Object.assign(document.createElement('span'), { className: 'bg-surface-container-high' }); document.body.append(s); const c = getComputedStyle(s).backgroundColor; s.remove(); return c`)];
    assert.equal(bg, high, 'the card is the neutral surface, not a filled amber');
    assert.ok(await T.js(`return document.querySelector('#prompt-card .icon').classList.contains('text-warn-icon')`), 'the key is the amber hint');
    await T.shot('w36-permission-wide');
    const was = T.win.getContentSize();
    await T.size(860, 700);
    assert.deepEqual(await T.js(`const s = document.querySelector('#peek-screen').getBoundingClientRect(), c = document.querySelector('#prompt-card').getBoundingClientRect();
      return { under: c.top >= s.bottom - 1, aligned: Math.abs(c.left - s.left) < 2, roomy: s.height >= 150, s: [s.left, s.top, s.width, s.height], c: [c.left, c.top, c.width, c.height] }`)
      .then(({ under, aligned, roomy, s, c }) => (under && aligned && roomy ? 'stacked' : JSON.stringify({ s, c }))), 'stacked', 'the card is under the screen, as wide as it, and the screen keeps room to read');
    await T.shot('w36-permission-narrow');
    await T.size(...was);
  });

  step('W36 on a light background the session\'s screen reads: every coloured line is at least 4.5:1 on it; the dark background keeps the dark colours', async () => {
    await T.click(CHAT);
    await builderAsks('\x1b[38;5;215m✻ Writing the summary…\x1b[0m\n\x1b[32m3 files changed\x1b[0m\n● Edit app/names.js\n  ⎿  done\n');
    const contrasts = `const lum = (c) => { const [r, g, b] = c.match(/\\d+/g).map(Number).map((v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      const bg = lum(getComputedStyle(document.querySelector('#peek-screen')).backgroundColor);
      return [...document.querySelectorAll('#peek-screen .sl, #peek-screen .sl span')].filter((e) => e.textContent.trim()).map((e) => { const f = lum(getComputedStyle(e).color); return (Math.max(f, bg) + 0.05) / (Math.min(f, bg) + 0.05); })`;
    await T.js(`Settings.applyTheme({ background: '#f4f7f7' })`);
    await T.until('the screen repainted light', async () => (await T.js(contrasts)).length > 0 && Math.min(...await T.js(contrasts)) >= 4.5, 8000);
    await T.shot('w36-light-session');
    await T.js(`Settings.applyTheme({})`);
    await T.until('the dark colours back', `[...document.querySelectorAll('#peek-screen .sl')].some((e) => e.style.color === 'rgb(230, 230, 230)')`, 8000);
  });

  step('W36 the window, the dock entry and notifications use the logo clipped to the title bar\'s Gem: transparent outside it, the face whole inside; the build has every size', async () => {
    const { nativeImage } = require('electron'), path = require('node:path'), desktop = path.join(__dirname, '..', '..');
    const at = (img, x, y) => img.toBitmap()[(y * img.getSize().width + x) * 4 + 3];
    const icon = nativeImage.createFromPath(path.join(desktop, 'icon.png'));
    assert.deepEqual(icon.getSize(), { width: 512, height: 512 });
    assert.deepEqual([at(icon, 0, 0), at(icon, 511, 0), at(icon, 256, 256), at(icon, 256, 4), at(icon, 256, 508)], [0, 0, 255, 255, 0], 'corners clear, the middle and top tip opaque, below the Gem\'s base clear');
    for (const size of [16, 32, 48, 64, 128, 256, 512]) assert.deepEqual(nativeImage.createFromPath(path.join(desktop, 'build/icons', `${size}x${size}.png`)).getSize(), { width: size, height: size }, `${size}px icon`);
  });

  step('W36 the task area (switcher menu, Tasks board, New task) wears its own colour from one token; the top bar\'s pill and the rest of the window keep their own look', async () => {
    await T.click(CHAT);
    const role = (n, sel = 'body') => T.js(`const s = Object.assign(document.createElement('span'), { style: 'color: var(--color-${n})' }); document.querySelector('${sel}').append(s); const c = getComputedStyle(s).color; s.remove(); return c`);
    const [task, taskBox, teal, tealBox] = [await role('task'), await role('task-container'), await role('primary'), await role('primary-container')];
    assert.notEqual(task, teal, 'the task colour is not the teal');
    assert.notEqual(await T.js(`return getComputedStyle(document.querySelector('#command-center')).backgroundColor`), taskBox, 'the top bar\'s switcher pill is not filled with the task colour');
    assert.equal(await role('primary', '#title-center'), teal, 'the top bar keeps the teal');
    for (const sel of ['#task-quick', '#board']) assert.equal(await role('primary', sel), task, `${sel} takes the task colour as its accent`);
    await T.js(`openNewTask()`);
    await T.until('the New task page', `!!document.querySelector('[data-task-area] #nt-task')`);
    assert.equal(await role('primary', '[data-task-area]:has(#nt-task)'), task, 'the New task page takes it too');
    const NT = '.egroup [data-tab-kind="newtask"]';
    await T.until('its tab picked', `!!document.querySelector('${NT}[aria-selected="true"]')`);
    await T.sleep(400);
    assert.equal(await T.js(`return getComputedStyle(document.querySelector('${NT}')).backgroundColor`), await T.js(`const s = Object.assign(document.createElement('span'), { style: 'background: var(--color-task-container)' }); document.body.append(s); const c = getComputedStyle(s).backgroundColor; s.remove(); return c`), 'the picked New task tab is the task colour');
    await T.click(CHAT);
    await T.until('the Chat tab picked', `!!document.querySelector('.egroup [data-tab-kind="chat"][aria-selected="true"]')`);
    assert.equal(await T.js(`return getComputedStyle(document.querySelector('${NT} .icon')).color`), task, 'not picked, its icon is in the task colour');
    assert.equal(await role('primary', '#chat-box'), teal, 'the chat keeps the teal');
    assert.equal(await role('primary-container', '#activity'), tealBox, 'the rail keeps the teal container');
    await T.js(`document.querySelector('.egroup [data-key="newtask"] [data-part=close]')?.click()`);
    const colour = (sel) => T.js(`return getComputedStyle(document.querySelector('${sel}')).color`);
    await T.js(`Board.toggle(true)`);
    await T.until('the Tasks board', `!!document.querySelector('#board-new .icon')`);
    for (const sel of ['#tasks-open .icon', '#task-board .icon', '#task-new .icon', '#board-new .icon']) assert.equal(await colour(sel), task, `${sel} is in the task colour`);
    await T.js(`Board.toggle(false)`);
    await T.until('the board closed', `document.querySelector('#board').hidden`);
    assert.equal(await colour('#tasks-open'), task, 'the Tasks button\'s word is in the task colour, as its icon');
  });

  step('W36 Settings wears the teal primary: the picked Settings icon of the sidebar tabs, the Settings tab, its picked page in its side bar menu and the controls of its pages; other side bar menus and a toggle elsewhere keep the teal', async () => {
    const role = (n, sel = 'body') => T.js(`const s = Object.assign(document.createElement('span'), { style: 'background: var(--color-${n})' }); document.querySelector('${sel}').append(s); const c = getComputedStyle(s).backgroundColor; s.remove(); return c`);
    const picked = await role('primary-container'), tealBox = picked, settingsBox = await role('settings-container');
    await T.js(`Settings.open()`);
    await T.until('the Settings tab picked', `!!document.querySelector('.egroup [data-tab-kind="settings"][aria-selected="true"]')`);
    await T.sleep(400);
    assert.equal(await T.js(`return getComputedStyle(document.querySelector('#settings-open')).backgroundColor`), settingsBox, 'the picked Settings icon is the Settings colour');
    assert.equal(await T.js(`return getComputedStyle(document.querySelector('.egroup [data-tab-kind="settings"][aria-selected="true"]')).backgroundColor`), settingsBox, 'the picked Settings tab is the Settings colour');
    const pickedPage = '#side-settings [role="listbox"] [aria-selected="true"] > span > span';
    await T.until('a picked Settings page row', `!!document.querySelector('${pickedPage}')`);
    assert.equal(await T.js(`return getComputedStyle(document.querySelector('${pickedPage}')).backgroundColor`), picked, 'the picked Settings page row is teal');
    assert.equal(await role('primary-container', '#side-scroll'), tealBox, 'other side bar menus keep the teal');
    await T.click('#side-settings [data-id="tasks"]');
    await T.until('the Tasks page with its toggle on', `!!document.querySelector('#view-settings [role="switch"][aria-checked="true"]')`);
    assert.equal(await T.js(`return getComputedStyle(document.querySelector('#side-settings [data-id="tasks"] .icon')).color`), await T.js(`const s = Object.assign(document.createElement('span'), { style: 'color: var(--color-task)' }); document.body.append(s); const c = getComputedStyle(s).color; s.remove(); return c`), 'the Tasks page icon is in the task colour');
    const [settingsPrimary, primary] = [await role('primary'), await role('primary')];
    assert.equal(await T.js(`return getComputedStyle(document.querySelector('#view-settings [role="switch"][aria-checked="true"]')).backgroundColor`), settingsPrimary, 'a toggle on in Settings is primary');
    const chosen = '#view-settings [role="radiogroup"] [aria-checked="true"]';
    assert.equal(await T.js(`return getComputedStyle(document.querySelector('${chosen}')).backgroundColor`), settingsPrimary, 'the chosen side of Every task / This task only is primary');
    assert.ok(await T.js(`return !!document.querySelector('${chosen} .icon')?.offsetWidth && !document.querySelector('#view-settings [role="radiogroup"] [aria-checked="false"] .icon')?.offsetWidth`), 'only the chosen side has its check');
    assert.equal(await T.js(`const t = M3.switchControl({ selected: true, label: 'elsewhere' }); document.querySelector('#chat-box').append(t); const c = getComputedStyle(t).backgroundColor; t.remove(); return c`), primary, 'a toggle on elsewhere keeps the primary');
    await T.shot('w36-settings');
    await T.click(CHAT);
    await T.until('the Chat tab picked', `!!document.querySelector('.egroup [data-tab-kind="chat"][aria-selected="true"]')`);
  });

  step('W36 the profile card wears the user\'s green (user-primary) and the Tasks dialog the task colour (task); the rest keeps the teal', async () => {
    await T.click(CHAT);
    const role = (n) => T.js(`const s = Object.assign(document.createElement('span'), { style: 'background: var(--color-${n})' }); document.body.append(s); const c = getComputedStyle(s).backgroundColor; s.remove(); return c`);
    const bg = (sel) => T.js(`return getComputedStyle(${sel}).backgroundColor`);
    const [green, blue, teal] = [await role('user-primary'), await role('task'), await role('primary')];
    assert.ok(green !== teal && blue !== teal, 'three colours');
    await T.click('#user-open');
    await T.until('the profile card', `!!document.querySelector('#profile [data-act="person"]')`);
    await T.click('#profile [data-act="person"]');
    const SAVE = `[...document.querySelectorAll('#profile button')].find((b) => b.textContent === 'Save')`;
    await T.until('its Save', `!!${SAVE}?.getClientRects().length`);
    assert.equal(await bg(SAVE), green, 'Save in the profile card is user-primary');
    T.key('Escape');
    await T.until('the card shut', `!document.querySelector('#profile')`);
    await T.js(`toggleTasks(true)`);
    await T.until('the Tasks dialog', `!document.querySelector('#tasks').hidden && !!document.querySelector('#task-start')`);
    assert.equal(await bg(`document.querySelector('#task-start')`), blue, 'Start in the Tasks dialog is the task colour');
    await T.js(`toggleTasks(false)`);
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
    assert.ok(await within('.egroup.focus .doc-tabs > .on', '.egroup.focus .doc-tabs'), 'the active tab is whole in the strip');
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
      fs.appendFileSync(inbox, `${JSON.stringify({ at: fx.at(0), from: 'coordinator', kind: 'question', by: 'test', text: '**Which branch to build on**\n**What I need from you:**\n- Build on main or on the release branch?', answer: { type: 'one', choices: ['main', 'release'] } })}\n`);
      await T.until('the question with its answer box', `!!document.querySelector('#items > :last-child .answer-form')`, 10000);
      await T.until('the chat follows to the answer box', atEnd, 3000);
      await T.sleep(800);
      assert.deepEqual(await T.js(`return [S.stick, document.querySelector('#new-hint').hidden, ${atEnd}]`), [true, true, true], 'still following the end: no Latest');
    } finally {
      fs.writeFileSync(inbox, was);
    }
  });
};
