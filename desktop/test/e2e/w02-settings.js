// W2: settings as a tab beside the chat, not over the window: while it is shown the side bar lists its sections (E11),
// and the tab shows a dot while changes are not saved. Shots at 1600x1000 and 1100x800 are named w02-settings-….
module.exports = (step, T) => {
  const { assert } = T;
  const TAB = '.doc-tab[data-key="settings"]', CHAT = '.egroup [data-key="chat"]';
  const SAVE = '.egroup [data-action="settings-save"]';
  const tabs = () => T.js(`return [...document.querySelectorAll('.egroup.focus [role=tab]')].map((t) => t.querySelector('[data-part=label]').textContent + (t.classList.contains('on') ? '*' : '') + (t.classList.contains('dirty') ? '!' : ''))`);
  const tabsAre = (what, want) => T.until(`${what}: ${JSON.stringify(want)}`, async () => JSON.stringify(await tabs()) === JSON.stringify(want)).catch(async (e) => { throw new Error(`${e.message}; the tabs are ${JSON.stringify(await tabs())}`); });
  const title = `document.querySelector('#view-settings h1')?.textContent`;
  const page = `Math.round(document.querySelector('.st-main').getBoundingClientRect().width)`;

  step('W2 settings: Ctrl+, opens a Settings tab beside Chat, the side bar lists its sections while it is shown; a change shows a dot on the tab until saved', async () => {
    await T.js(`window.asked = []; window.confirm = (q) => { asked.push(q); return true; }; document.querySelectorAll('[role=menu]').forEach((m) => m.close?.()); document.querySelector('${TAB} [data-part=close]')?.click()`);
    await T.click(CHAT);
    const activity = await T.js(`return S.layout.activity`);
    await T.openTab('scm');
    await tabsAre('the chat shown', ['Chat*']);

    T.key(',', ['control']);
    await tabsAre('Ctrl+, opens Settings as a tab beside Chat', ['Chat', 'Settings*']);
    await T.until('the settings page in the tab', `!document.querySelector('#view-settings').hidden && !!document.querySelector('#view-settings h1')`);
    assert.deepEqual(await T.js(`const side = document.querySelector('#side').getBoundingClientRect(), v = document.querySelector('#view-settings'), body = v.closest('.egroup .group-body').getBoundingClientRect(), r = v.getBoundingClientRect();
      return [getComputedStyle(document.querySelector('#side-scroll')).display, S.layout.activity, S.layout.under, S.layout.sideOpen, side.right <= r.left, [r.left, r.top, r.right, r.bottom].map(Math.round).join() === [body.left, body.top, body.right, body.bottom].map(Math.round).join()]`),
    ['none', 'settings', 'scm', true, true, true], 'the side bar shows the sections in place of Source Control, which stays under it; the settings page fills its tab, right of the side bar');

    assert.deepEqual(await T.js(`const m = document.querySelector('.st-menu').getBoundingClientRect(), b = document.querySelector('#side').getBoundingClientRect(), head = document.querySelector('.st-menu-label');
      return [m.left >= b.left && m.right <= b.right ? 0 : -1, m.top >= b.top && m.bottom <= b.bottom, [...document.querySelectorAll('.st-menu [role=option]')].map((l) => l.querySelector('.truncate').textContent + ':' + Math.round(l.getBoundingClientRect().height)),
        head.textContent, getComputedStyle(head).fontSize]`),
    [0, true, ['Team:28', 'Human intervention:28', 'Steps:28', 'Connections:28', 'Tasks:28', 'Appearance:28'], 'For every task', '12px'], 'the sections are a list in the side bar');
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
    await T.until('Save risen in', `((b) => b && Math.round(b.closest('.group-body').getBoundingClientRect().bottom - b.getBoundingClientRect().bottom) === 24)(document.querySelector('${SAVE}'))`);
    assert.deepEqual(await T.js(`const b = document.querySelector('${SAVE}'), r = b.getBoundingClientRect(), g = b.closest('.group-body').getBoundingClientRect();
      return [b.textContent, b.getAttribute('aria-label'), Math.round(g.right - r.right), Math.round(g.bottom - r.bottom), getComputedStyle(b).boxShadow !== 'none']`),
    ['saveSave', 'Save your changes', 24, 24, true], 'a change brings Save: an extended button with its icon, raised, at the page\'s bottom right');
    await T.click(SAVE);
    await T.until('saved: Save hides', `document.querySelector('.st-said.ok') && !document.querySelector('${SAVE}')`);
    await tabsAre('Save clears the dot', ['Chat', 'Settings*']);
    // put back as it was, and the dot comes and goes again
    await T.click(box);
    await tabsAre('the dot again', ['Chat', 'Settings*!']);
    await T.click(SAVE);
    await tabsAre('saved again', ['Chat', 'Settings*']);
    assert.equal(await T.js(`return document.querySelector('${box}').getAttribute('aria-checked')`), was);

    // every page's help lines are short: M3 supporting text, at most 8 words each
    const helps = {};
    for (const id of ['team', 'part', 'steps', 'connections', 'tasks', 'appearance']) {
      await T.click(`.st-menu [data-id="${id}"]`);
      await T.until(`the ${id} section`, `document.querySelector('.st-menu [aria-selected=true]')?.dataset.id === '${id}' && !!document.querySelector('#view-settings p.text-body-small')`);
      helps[id] = await T.js(`return [...document.querySelectorAll('#view-settings p.text-body-small')].map((p) => p.textContent)`);
    }
    assert.deepEqual(Object.entries(helps).filter(([, lines]) => lines.some((l) => l.split(/\s+/).length > 8)), [], `help lines over 8 words: ${JSON.stringify(helps)}`);
    assert.deepEqual([helps.part.length, helps.part[0]], [2, 'What a task may do without asking'], 'Human intervention: its page line and the slider\'s line');

    // nothing cramped at 1100x800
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
    await T.until('the profile card: the name, then Edit profile and Secrets', `document.querySelector('#profile') && [...document.querySelectorAll('#profile [data-act]')].map((b) => b.dataset.act).join() === 'person,key'`);
    await T.click('#profile [data-act="person"]');
    await T.until('Edit profile opens the fields', `document.querySelector('#profile [data-field="name"]')?.getClientRects().length > 0`);
    await T.size(1600, 1000);
    await T.until('the whole card, Save included, inside the window, above the avatar', `(() => { const r = document.querySelector('#profile').getBoundingClientRect(), s = [...document.querySelectorAll('#profile button')].find((b) => b.textContent === 'Save').getBoundingClientRect();
      return r.top >= 0 && r.bottom <= innerHeight && s.bottom <= innerHeight && r.bottom <= document.querySelector('#user-open').getBoundingClientRect().top; })()`);
    await T.js(`for (const [k, v] of [['name', 'Ada Lovelace'], ['email', 'ada@example.com'], ['about', 'Reviews the plans']]) { const i = document.querySelector('#profile [data-field="' + k + '"]'); i.value = v; i.dispatchEvent(new InputEvent('input', { bubbles: true })); }
      [...document.querySelectorAll('#profile button')].find((b) => b.textContent === 'Save').click()`);
    await T.until('saved: the card shut, the avatar shows the initials', `!document.querySelector('#profile') && document.querySelector('#user-open').textContent === 'AL' && document.querySelector('#user-open').getAttribute('aria-label') === 'Ada Lovelace: your profile'`);
    assert.deepEqual(await T.js(`return window.sloth.call('settings_get', {}).then((o) => o.user)`), { name: 'Ada Lovelace', email: 'ada@example.com', about: 'Reviews the plans' }, 'kept in the settings');
  });
};
