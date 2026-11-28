// W2: settings as a tab beside the chat, not over the window (layout-research.md section 2 "Settings page", section 3's
// third mockup, section 4 "Settings"): the side bar keeps its own part, the section list is a tree inside the tab, the
// tab shows a dot while changes are not saved. Shots at 1600x1000 and 1100x800 are named w02-settings-….
module.exports = (step, T) => {
  const { assert } = T;
  const TAB = '.doc-tab[data-key="settings"]', CHAT = '.egroup [data-key="chat"]';
  const tabs = () => T.js(`return [...document.querySelectorAll('.egroup.focus [role=tab]')].map((t) => t.querySelector('[data-part=label]').textContent + (t.classList.contains('on') ? '*' : '') + (t.classList.contains('dirty') ? '!' : ''))`);
  const tabsAre = (what, want) => T.until(`${what}: ${JSON.stringify(want)}`, async () => JSON.stringify(await tabs()) === JSON.stringify(want)).catch(async (e) => { throw new Error(`${e.message}; the tabs are ${JSON.stringify(await tabs())}`); });
  const title = `document.querySelector('#view-settings h1')?.textContent`;
  const widths = `[Math.round(document.querySelector('.st-menu').getBoundingClientRect().width), Math.round(document.querySelector('.st-main').getBoundingClientRect().width)]`;
  const dragMenu = async (by) => {
    const [x, y] = await T.js(`const r = document.querySelector('.st-resizer').getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + 200)]`);
    T.wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
    T.wc.sendInputEvent({ type: 'mouseMove', x: x + by, y, button: 'left' });
    T.wc.sendInputEvent({ type: 'mouseUp', x: x + by, y, button: 'left', clickCount: 1 });
  };

  step('W2 settings: Ctrl+, opens a Settings tab beside Chat, the side bar keeps its part; the section list is a tree inside the tab; a change shows a dot on the tab until saved', async () => {
    await T.js(`window.asked = []; window.confirm = (q) => { asked.push(q); return true; }; Menu.close(); document.querySelector('${TAB} [data-part=close]')?.click()`);
    await T.click(CHAT);
    const activity = await T.js(`return S.layout.activity`);
    await T.openTab('scm');
    await tabsAre('the chat shown', ['Chat*']);

    T.key(',', ['control']);
    await tabsAre('Ctrl+, opens Settings as a tab beside Chat', ['Chat', 'Settings*']);
    await T.until('the settings page in the tab', `!document.querySelector('#view-settings').hidden && !!document.querySelector('#view-settings h1')`);
    assert.deepEqual(await T.js(`const side = document.querySelector('#side').getBoundingClientRect(), v = document.querySelector('#view-settings'), body = v.closest('.egroup .group-body').getBoundingClientRect(), r = v.getBoundingClientRect();
      return [document.querySelector('#side-name').textContent, S.layout.activity, S.layout.sideOpen, side.right <= r.left, [r.left, r.top, r.right, r.bottom].map(Math.round).join() === [body.left, body.top, body.right, body.bottom].map(Math.round).join()]`),
    ['Source Control', 'scm', true, true, true], 'the side bar still shows Source Control with its own title; the settings page fills its tab, right of the side bar');

    assert.deepEqual(await T.js(`const m = document.querySelector('.st-menu').getBoundingClientRect(), b = document.querySelector('#view-settings').getBoundingClientRect(), head = document.querySelector('.st-menu-label');
      return [Math.round(m.left - b.left), m.top >= b.top && m.bottom <= b.bottom, [...document.querySelectorAll('.st-menu [role=option]')].map((l) => l.querySelector('.truncate').textContent + ':' + Math.round(l.getBoundingClientRect().height)),
        head.textContent, getComputedStyle(head).fontSize]`),
    [0, true, ['Team:28', 'Human intervention:28', 'Steps:28', 'Connections:28', 'Tasks:28'], 'For every task', '12px'], 'the section list is a list inside the tab');
    // picking a section shows it, and marks its row
    await T.click('.st-menu [data-id="steps"]');
    await T.until('the Steps section shown', `${title} === 'Steps' && document.querySelector('.st-menu [aria-selected=true]').dataset.id === 'steps'`);
    await T.click('.st-menu [data-id="tasks"]');
    await T.until('the Tasks section shown', `${title} === 'Tasks' && document.querySelector('.st-menu [aria-selected=true]').dataset.id === 'tasks'`);
    // Tasks moved to the command center: the side bar's groups no longer offer it
    await T.click('[data-row="bar"]');
    assert.deepEqual(await T.js(`return [!!document.querySelector('[data-group-toggle="tasks"]'), document.querySelector('[data-row="bar"] .st-v').textContent]`), [false, '6 of 6 groups'], 'the side bar groups list has no Tasks');

    // a change: the tab shows a dot in place of its ×; Save clears it and stays at the tab's bottom
    const box = '.st-row.static [role=switch]';
    const was = await T.js(`return document.querySelector('${box}').getAttribute('aria-checked')`);
    await T.click(box);
    await tabsAre('a change not saved shows the dot', ['Chat', 'Settings*!']);
    assert.deepEqual(await T.js(`const x = document.querySelector('${TAB} [data-part=close]'); return [x.textContent, x.getAttribute('aria-label'), getComputedStyle(x).opacity]`),
      ['circle', 'Close Settings: not saved, asks first', '1'], 'a dot in place of the ×');
    assert.deepEqual(await T.js(`const s = document.querySelector('.st-savebar').getBoundingClientRect(), v = document.querySelector('#view-settings').getBoundingClientRect(), m = document.querySelector('.st-menu').getBoundingClientRect();
      return [Math.round(v.bottom - s.bottom), Math.round(s.left - m.right), Math.round(v.right - s.right)]`), [0, 0, 0], 'the Save bar spans the page beside the section list, at the tab\'s bottom');
    await T.click('[data-save="tasks"]');
    await T.until('saved', `document.querySelector('.st-said.ok')`);
    await tabsAre('Save clears the dot', ['Chat', 'Settings*']);
    // put back as it was, and the dot comes and goes again
    await T.click(box);
    await tabsAre('the dot again', ['Chat', 'Settings*!']);
    await T.click('[data-save="tasks"]');
    await tabsAre('saved again', ['Chat', 'Settings*']);
    assert.equal(await T.js(`return document.querySelector('${box}').getAttribute('aria-checked')`), was);

    // the section list resizes down to 100px at the narrowest; a double click puts back 200px
    await dragMenu(-400);
    await T.until('the section list at its narrowest, 100px', `${widths}[0] === 100`);
    await T.js(`document.querySelector('.st-resizer').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
    await T.until('back to 200px', `${widths}[0] === 200`);

    // the third mockup: Source Control in the side bar, Settings beside it; nothing cramped at 1100x800
    const size = T.win.getContentSize();
    await T.click('.st-menu [data-id="part"]');
    await T.until('the Human intervention section', `${title} === 'Human intervention'`);
    await T.size(1600, 1000);
    await T.shot('w02-settings-1600');
    await T.size(1100, 800);
    assert.deepEqual(await T.js(`return [S.layout.sideOpen, ${widths}[0], ${widths}[1] >= 500, document.querySelector('.st-main').scrollWidth <= document.querySelector('.st-main').clientWidth]`), [true, 200, true, true],
      'at 1100x800 with the side bar open: the section list 200px, the page beside it at least 500px, nothing scrolls sideways');
    await T.shot('w02-settings-1100');
    await T.size(size[0], size[1]);

    // closing the tab with a change not saved asks first; it opens again from Ctrl+, with the change gone
    await T.click('.st-menu [data-id="tasks"]');
    await T.until('the Tasks section', `${title} === 'Tasks'`);
    await T.click(box);
    await tabsAre('a change not saved', ['Chat', 'Settings*!']);
    await T.click(`${TAB} [data-part=close]`);
    await tabsAre('the Settings tab closed', ['Chat*']);
    assert.deepEqual(await T.js(`return asked`), ['Close Settings without saving your edits?'], 'closing it with a change not saved asked first');
    T.key(',', ['control']);
    await tabsAre('opened again', ['Chat', 'Settings*']);
    await T.until('the change is gone', `document.querySelector('${box}')?.getAttribute('aria-checked') === '${was}'`);

    // the Chat tab goes back to the chat; Settings stays open beside it
    await T.click(CHAT);
    await tabsAre('the chat shown, Settings kept', ['Chat*', 'Settings']);
    await T.until('the chat on screen', `document.querySelector('#view-chat').getClientRects().length > 0`);
    await T.js(`document.querySelector('${TAB} [data-part=close]').click()`);
    await tabsAre('as it was', ['Chat*']);
    await T.openTab(activity);
  });

  step('W2 the user\'s avatar sits above the gear; a click shows their profile, and Save keeps the name and details in the settings', async () => {
    await T.until('the avatar', `!!document.querySelector('#user-slot #user-open')`);
    assert.deepEqual(await T.js(`return [...document.querySelector('#activity').children].slice(1).map((c) => c.id)`), ['user-slot', 'settings-open'], 'the avatar, then the gear');
    await T.click('#user-open');
    await T.until('the profile card', `!!document.querySelector('#profile [data-field="name"]')`);
    await T.js(`for (const [k, v] of [['name', 'Ada Lovelace'], ['email', 'ada@example.com'], ['about', 'Reviews the plans']]) { const i = document.querySelector('#profile [data-field="' + k + '"]'); i.value = v; i.dispatchEvent(new InputEvent('input', { bubbles: true })); }
      [...document.querySelectorAll('#profile button')].find((b) => b.textContent === 'Save').click()`);
    await T.until('saved: the card shut, the avatar shows the initials', `!document.querySelector('#profile') && document.querySelector('#user-open').textContent === 'AL' && document.querySelector('#user-open').getAttribute('aria-label') === 'Ada Lovelace: your profile'`);
    assert.deepEqual(await T.js(`return window.sloth.call('settings_get', {}).then((o) => o.user)`), { name: 'Ada Lovelace', email: 'ada@example.com', about: 'Reviews the plans' }, 'kept in the settings');
  });
};
