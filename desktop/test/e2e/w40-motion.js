// W40: the small motions (core.js M3.motion). What was picked shows and takes clicks at once; only the highlight, the
// indicator and fades move, the highlight ends on the picked row, and with reduced motion nothing moves.
module.exports = (step, T) => {
  const { assert } = T;
  const reduced = (on) => {
    if (!T.wc.debugger.isAttached()) T.wc.debugger.attach('1.3');
    return T.wc.debugger.sendCommand('Emulation.setEmulatedMedia', { features: on ? [{ name: 'prefers-reduced-motion', value: 'reduce' }] : [] });
  };
  // the chat's tab and the settings' tab in one strip, the chat's shown
  const twoTabs = async () => {
    await T.js(`Settings.open('team')`);
    await T.until('the settings page', `!document.querySelector('#view-settings').hidden`);
    await T.js(`showChat()`);
    await T.click('.egroup.focus .doc-tabs [data-key="chat"]');
    await T.until('the chat in front', `S.view === 'chat' && document.querySelectorAll('.egroup.focus .doc-tab').length >= 2`);
  };
  // clicks the settings' tab and says, in the same moment, what shows and what moves
  const switchTab = `const strip = document.querySelector('.egroup.focus .doc-tabs');
    strip.querySelector('[data-key="settings"]').click();
    const on = strip.querySelector('.on'), ghost = strip.querySelector('[data-slide]'), page = document.querySelector('#view-settings');
    const at = ghost && [parseFloat(ghost.style.left) + strip.getBoundingClientRect().left - strip.scrollLeft, on.getBoundingClientRect().left, parseFloat(ghost.style.width), on.getBoundingClientRect().width].map(Math.round);
    return { key: on.dataset.key, shown: !page.hidden && page.offsetHeight > 0, clickable: document.elementFromPoint(page.getBoundingClientRect().left + 40, page.getBoundingClientRect().top + 40)?.closest('#view-settings') === page,
      ghost: !!ghost, at, fill: on.style.backgroundColor, fading: page.getAnimations().length > 0 }`;

  step('W40 a tab switch shows the new page at once while the highlight slides to the tab and ends on it', async () => {
    await twoTabs();
    const r = await T.js(switchTab);
    assert.equal(r.key, 'settings');
    assert.ok(r.shown && r.clickable, 'the new page is there and takes clicks at once');
    assert.ok(r.ghost, 'a copy of the highlight slides');
    assert.equal(r.at[0], r.at[1], 'the slide ends at the tab\'s left');
    assert.equal(r.at[2], r.at[3], 'and at its width');
    assert.equal(r.fill, 'transparent', 'the tab\'s own fill waits for the slide');
    assert.ok(r.fading, 'the page fades in');
    await T.until('the slide over, the tab filled again', `(() => { const on = document.querySelector('.egroup.focus .doc-tabs .on'); return !document.querySelector('[data-slide]') && on.style.backgroundColor === '' && getComputedStyle(on).backgroundColor !== 'rgba(0, 0, 0, 0)'; })()`, 2000);
  });

  step('W40 a side bar row picked is selected at once and the highlight slides to it', async () => {
    await T.until('the settings menu', `!!document.querySelector('#side-settings [role="listbox"] [aria-selected="true"]')`);
    const r = await T.js(`const list = document.querySelector('#side-settings [role="listbox"]'), next = list.querySelector('[role="option"][aria-selected="false"]');
      next.click();
      return { selected: next.getAttribute('aria-selected'), ghost: !!list.querySelector('[data-slide]'), id: next.dataset.id }`);
    assert.equal(r.selected, 'true', 'the row is selected in the same moment');
    assert.ok(r.ghost, 'the highlight slides');
    await T.until('the slide over, the row filled', `(() => { const row = document.querySelector('#side-settings [data-id="${r.id}"]'), pill = row.querySelector('.-z-20 > span'); return !document.querySelector('[data-slide]') && pill.style.backgroundColor === '' && pill.getBoundingClientRect().width === row.getBoundingClientRect().width; })()`, 2000);
  });

  step('W40 a menu opens from its button, usable at once; the rail pill grows, the side bar fades, a badge pops, the status line fades', async () => {
    const r = await T.js(`let picked = 0;
      const menu = M3.menu({ label: 'W40', items: [{ label: 'Pick me', onClick: () => { picked++; } }] });
      menu.open(document.querySelector('#side-toggle'));
      const item = menu.querySelector('[role="menuitem"]'), focused = document.activeElement === item, moving = menu.getAnimations().length > 0, origin = getComputedStyle(menu).transformOrigin;
      item.click();
      return { focused, moving, origin, picked }`);
    assert.ok(r.focused && r.picked === 1, 'the menu takes the keyboard and a click at once');
    assert.ok(r.moving, 'it scales and fades in');
    assert.match(r.origin, /^0px 0px/, 'from the button\'s corner');
    await T.until('the menu gone', `!document.querySelector('[role="menu"][aria-label="W40"]')`, 2000);
    await T.openTab('code');
    const rail = await T.js(`document.querySelector('#activity [data-id="search"]').click();
      const pill = document.querySelector('#activity [data-id="search"] .-z-20 > span');
      railBadge('notes', null); railBadge('notes', M3.countBadge({ count: 2 }));
      status('W40 said');
      return { side: document.querySelector('#side-scroll').getAnimations().length > 0, pill: pill.style.width !== '100%' || pill.getAnimations().length > 0,
        badge: document.querySelector('#activity [data-badge="notes"] > span').getAnimations().length > 0, status: document.querySelector('#status').getAnimations().length > 0 }`);
    assert.deepEqual(rail, { side: true, pill: true, badge: true, status: true });
    await T.js(`railBadge('notes', null); status('')`);
  });

  step('W40 with reduced motion nothing moves: no slide, no fade, no scale, no pop', async () => {
    await reduced(true);
    try {
      await twoTabs();
      const r = await T.js(switchTab);
      assert.ok(r.shown && r.clickable && !r.ghost && !r.fading && r.fill === '', `a tab switch is still (${JSON.stringify(r)})`);
      const still = await T.js(`document.getAnimations().forEach((a) => a.cancel());  // what earlier steps started
        const menu = M3.menu({ label: 'W40', items: [{ label: 'Pick me' }] });
        menu.open(document.querySelector('#side-toggle'));
        const list = document.querySelector('#side-settings [role="listbox"]');
        list.querySelector('[role="option"][aria-selected="false"]').click();
        railBadge('notes', M3.countBadge({ count: 2 }));
        status('W40 still');
        const r = { menu: menu.getAnimations().length, slide: !!list.querySelector('[data-slide]'), badge: document.querySelector('#activity [data-badge="notes"] > span').getAnimations().length,
          status: document.querySelector('#status').getAnimations().length };
        menu.close(); railBadge('notes', null); status('');
        return r`);
      assert.deepEqual(still, { menu: 0, slide: false, badge: 0, status: 0 });
    } finally { await reduced(false); }
  });
};
