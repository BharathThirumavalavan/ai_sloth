module.exports = (step, T) => {
  const { assert } = T;
  const TAB = '.doc-tab[data-key="settings"]', CHAT = '#doc-head [data-key="chat"]';
  const SAVE = '.egroup [data-action="settings-save"]';
  const tabs = () => T.js(`return [...document.querySelectorAll('#doc-head [role=tab]')].map((t) => t.querySelector('[data-part=label]').textContent + (t.classList.contains('on') ? '*' : '') + (t.classList.contains('dirty') ? '!' : ''))`);
  const tabsAre = (what, want) => T.until(`${what}: ${JSON.stringify(want)}`, async () => JSON.stringify(await tabs()) === JSON.stringify(want)).catch(async (e) => { throw new Error(`${e.message}; the tabs are ${JSON.stringify(await tabs())}`); });
  const title = `document.querySelector('#view-settings h1')?.textContent`;
  const page = `Math.round(document.querySelector('.st-main').getBoundingClientRect().width)`;

  step('W2 settings: Ctrl+, opens a Settings tab beside Chat, the side bar lists its sections while it is shown; a change shows a dot on the tab until saved', async () => {
    await T.openSession();
    await T.js(`document.querySelectorAll('[role=menu]').forEach((m) => m.close?.()); document.querySelector('${TAB} [data-part=close]')?.click()`);
    await T.closeAllTabs();
    await T.click(CHAT);
    const activity = await T.js(`return S.layout.activity`);
    await T.openTab('scm');
    await tabsAre('the chat shown', ['Build*']);

    T.key(',', ['control']);
    await tabsAre('Ctrl+, opens Settings as a tab beside Sloth', ['Build', 'Settings*']);
    await T.until('the settings page in the tab', `!document.querySelector('#view-settings').hidden && !!document.querySelector('#view-settings h1')`);
    assert.deepEqual(await T.js(`const side = document.querySelector('#side').getBoundingClientRect(), v = document.querySelector('#view-settings'), body = v.closest('.egroup .group-body').getBoundingClientRect(), r = v.getBoundingClientRect();
      return [getComputedStyle(document.querySelector('#side-scroll')).display, S.layout.activity, S.layout.under, S.layout.sideOpen, side.right <= r.left, [r.left, r.top, r.right, r.bottom].map(Math.round).join() === [body.left, body.top, body.right, body.bottom].map(Math.round).join()]`),
    ['none', 'settings', 'scm', true, true, true], 'the side bar shows the sections in place of Source Control, which stays under it; the settings page fills its tab, right of the side bar');

    assert.deepEqual(await T.js(`const m = document.querySelector('.st-menu').getBoundingClientRect(), b = document.querySelector('#side').getBoundingClientRect(), head = document.querySelector('.st-menu-label');
      return [m.left >= b.left && m.right <= b.right ? 0 : -1, m.top >= b.top && m.bottom <= b.bottom, [...document.querySelectorAll('.st-menu [role=option]')].map((l) => l.querySelector('.truncate').textContent + ':' + Math.round(l.getBoundingClientRect().height)),
        head.textContent, getComputedStyle(head).fontSize]`),
    [0, true, ['Human intervention:40', 'Steps:40', 'Connections:40', 'Tasks:40', 'Appearance:40', 'Shortcuts:40', 'Lint:40'], 'For every task', '13px'], 'the sections are a list in the side bar');
    await T.click('.st-menu [data-id="steps"]');
    await T.until('the Steps section shown', `${title} === 'Steps' && document.querySelector('.st-menu [aria-selected=true]').dataset.id === 'steps'`);
    await T.click('.st-menu [data-id="tasks"]');
    await T.until('the Tasks section shown', `${title} === 'Tasks' && document.querySelector('.st-menu [aria-selected=true]').dataset.id === 'tasks'`);
    const box = '[data-session-command]', MENU = '[role=menu][aria-label="Sessions start with"]';
    const was = await T.js(`return document.querySelector('${box}').value`);
    const flip = async () => {
      const to = (await T.js(`return document.querySelector('${box}').value`)) === 'claude' ? 'ccs claude' : 'claude';
      await T.click(box);
      await T.until('its menu', `!!document.querySelector('${MENU} [data-value="${to}"]')`);
      await T.click(`${MENU} [data-value="${to}"]`);
    };
    await flip();
    await tabsAre('a change not saved shows the dot', ['Build', 'Settings*!']);
    assert.deepEqual(await T.js(`const x = document.querySelector('${TAB} [data-part=close]'); return [x.textContent, x.getAttribute('aria-label'), getComputedStyle(x).opacity]`),
      ['circle', 'Close Settings: not saved, asks first', '1'], 'a dot in place of the ×');
    await T.until('Save risen in', `((b) => b && Math.round(b.closest('.group-body').getBoundingClientRect().bottom - b.getBoundingClientRect().bottom) === 24)(document.querySelector('${SAVE}'))`);
    assert.deepEqual(await T.js(`const b = document.querySelector('${SAVE}'), r = b.getBoundingClientRect(), g = b.closest('.group-body').getBoundingClientRect();
      return [b.textContent, b.getAttribute('aria-label'), Math.round(g.right - r.right), Math.round(g.bottom - r.bottom), getComputedStyle(b).boxShadow !== 'none']`),
    ['saveSave', 'Save your changes', 24, 24, true], 'a change brings Save: an extended button with its icon, raised, at the page\'s bottom right');
    await T.click(SAVE);
    await T.until('saved: Save hides', `document.querySelector('.st-said.ok') && !document.querySelector('${SAVE}')`);
    await tabsAre('Save clears the dot', ['Build', 'Settings*']);
    await flip();
    await tabsAre('the dot again', ['Build', 'Settings*!']);
    await T.click(SAVE);
    await tabsAre('saved again', ['Build', 'Settings*']);
    assert.equal(await T.js(`return document.querySelector('${box}').value`), was);

    const helps = {};
    for (const id of ['part', 'steps', 'connections', 'tasks', 'appearance']) {
      await T.click(`.st-menu [data-id="${id}"]`);
      await T.until(`the ${id} section`, `document.querySelector('.st-menu [aria-selected=true]')?.dataset.id === '${id}' && ${title}?.startsWith(document.querySelector('.st-menu [aria-selected=true] .truncate').textContent)`);
      helps[id] = await T.js(`return [...document.querySelectorAll('#view-settings p.text-body-small')].map((p) => p.textContent)`);
    }
    assert.deepEqual(Object.entries(helps).filter(([, lines]) => lines.some((l) => l.split(/\s+/).length > 8)), [], `help lines over 8 words: ${JSON.stringify(helps)}`);
    assert.deepEqual(helps.part, ['What a task may do without asking'], 'Human intervention: its page line only');

    const size = T.win.getContentSize();
    await T.click('.st-menu [data-id="part"]');
    await T.until('the Human intervention section', `${title} === 'Human intervention'`);
    await T.size(1600, 1000);
    assert.deepEqual(await T.js(`const m = document.querySelector('.st-main'), mr = m.getBoundingClientRect(), p = document.querySelector('.st-page').getBoundingClientRect();
      return [Math.round(p.width), Math.round((p.left - mr.left) - (mr.left + m.clientWidth - p.right))]`), [800, 0], 'at 1600 wide the page is an 800px column, centred');
    await T.shot('w02-settings-1600');
    await T.size(1100, 800);
    assert.deepEqual(await T.js(`return [S.layout.sideOpen, ${page} >= 500, document.querySelector('.st-main').scrollWidth <= document.querySelector('.st-main').clientWidth]`), [true, true, true],
      'at 1100x800 with the side bar open: the page at least 500px, nothing scrolls sideways');
    await T.shot('w02-settings-1100');
    await T.size(size[0], size[1]);

    await T.click('.st-menu [data-id="tasks"]');
    await T.until('the Tasks section', `${title} === 'Tasks'`);
    await flip();
    await tabsAre('a change not saved', ['Build', 'Settings*!']);
    await T.click(`${TAB} [data-part=close]`);
    await T.until('closing it with a change not saved asks first, in the window', `!!document.querySelector('dialog[open]')?.textContent.includes('Save changes to Settings?')`);
    await T.js(`[...document.querySelectorAll('dialog[open] button')].find((b) => b.textContent.trim() === "Don't save").click()`);
    await tabsAre('the Settings tab closed', ['Build*']);
    T.key(',', ['control']);
    await tabsAre('opened again', ['Build', 'Settings*']);
    await T.until('the change is gone', `document.querySelector('${box}')?.value === '${was}'`);

    await T.click(CHAT);
    await tabsAre('the chat shown, Settings kept', ['Build*', 'Settings']);
    await T.until('the chat on screen', `document.querySelector('#view-chat').getClientRects().length > 0`);
    await T.js(`document.querySelector('${TAB} [data-part=close]').click()`);
    await tabsAre('as it was', ['Build*']);
    await T.openTab(activity);
  });

  step('W2 the user\'s avatar sits above the gear; a click shows their profile, and Save keeps the name and details in the settings', async () => {
    await T.until('the avatar', `!!document.querySelector('#user-slot #user-open')`);
    assert.deepEqual(await T.js(`return [...document.querySelector('#activity').children].slice(1).map((c) => c.id)`), ['user-slot', 'settings-open'], 'the avatar, then the gear');
    await T.click('#user-open');
    await T.until('the profile menu: the name, then Edit profile and Secrets', `document.querySelector('#profile[role=menu]') && [...document.querySelectorAll('#profile [data-value]')].map((b) => b.dataset.value).join() === 'person,key'`);
    await T.size(1600, 1000);
    await T.until('the whole menu inside the window, above the avatar', `(() => { const r = document.querySelector('#profile').getBoundingClientRect();
      return r.top >= 0 && r.bottom <= innerHeight && r.bottom <= document.querySelector('#user-open').getBoundingClientRect().top; })()`);
    await T.click('#profile [data-value="person"]');
    await T.until('Edit profile opens its dialog with the fields', `!document.querySelector('#profile') && document.querySelector('#profile-edit [data-field="name"]')?.getClientRects().length > 0`);
    await T.js(`for (const [k, v] of [['name', 'Ada Lovelace'], ['email', 'ada@example.com'], ['about', 'Reviews the plans']]) { const i = document.querySelector('#profile-edit [data-field="' + k + '"]'); i.value = v; i.dispatchEvent(new InputEvent('input', { bubbles: true })); }
      [...document.querySelectorAll('#profile-edit button')].find((b) => b.textContent === 'Save').click()`);
    await T.until('saved: the dialog shut, the avatar shows the initials', `!document.querySelector('#profile-edit') && document.querySelector('#user-open').textContent === 'AL' && document.querySelector('#user-open').getAttribute('aria-label') === 'Ada Lovelace: your profile'`);
    assert.deepEqual(await T.js(`return window.sloth.call('settings_get', {}).then((o) => o.user)`), { name: 'Ada Lovelace', email: 'ada@example.com', about: 'Reviews the plans' }, 'kept in the settings');
  });
};
