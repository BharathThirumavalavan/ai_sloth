module.exports = (step, T) => {
  const { assert } = T;
  const MENU = `document.querySelector('[role=menu][aria-label="Long list"]')`;
  const shown = `[...${MENU}.querySelectorAll('[role^=menuitem]')].filter((r) => !r.hidden).map((r) => r.dataset.value)`;
  const openMenu = (count, choices) => T.js(`window.__picked = null; const at = document.querySelector('#msg');
    M3.menu({ label: 'Long list', choices: ${choices}, items: Array.from({ length: ${count} }, (_, i) => ({ label: 'skill ' + (i + 1), value: 's' + (i + 1), onClick: () => { window.__picked = i + 1; } })) }).open(at)`);
  const closed = () => T.until('the menu closes', `!${MENU}`);

  step('W104 A list to pick from shows five rows and a search once it has more; five or fewer, and a menu of actions, have none', async () => {
    await T.openTab('chat');
    for (const [count, choices, searched] of [[5, true, false], [6, true, true], [6, false, false]]) {
      await openMenu(count, choices);
      assert.equal(await T.js(`return !!${MENU}.querySelector('[data-menu-search]')`), searched, `${count} items`);
      T.key('Escape');
      await closed();
    }
    await openMenu(50, true);
    await T.until('the menu at its full size', `${MENU}.getAnimations().length === 0 && ${MENU}.querySelector('[data-menu-list]').getBoundingClientRect().height === 140`);
    assert.equal(await T.js(`const box = ${MENU}.querySelector('[data-menu-list]').getBoundingClientRect(); return [...${MENU}.querySelectorAll('[role^=menuitem]')].filter((r) => r.getBoundingClientRect().bottom <= box.bottom + 1).length`), 5);
    await T.shot('w104-long-list');
  });

  step('W104 Typing narrows it, nothing found says so, arrows walk what is left and Enter picks', async () => {
    assert.equal(await T.js(`return document.activeElement === ${MENU}.querySelector('input')`), true, 'the keyboard is in the search');
    await T.wc.insertText('skill 4');
    await T.until('narrowed', `${shown}.length === 14`);
    T.key('Down');
    await T.until('the first row left has the keyboard', `document.activeElement?.dataset.value === 's4'`);
    await T.js(`const i = ${MENU}.querySelector('input'); i.focus(); i.select()`);
    await T.wc.insertText('zebra');
    await T.until('nothing found', `${shown}.length === 0 && ${MENU}.textContent.includes('Nothing matches.')`);
    await T.shot('w104-nothing');
    await T.js(`${MENU}.querySelector('input').select()`);
    await T.wc.insertText('42');
    await T.until('one left', `${shown}.join() === 's42'`);
    T.key('Enter');
    await closed();
    assert.equal(await T.js('return window.__picked'), 42);
  });

  step('W104 A dialog that lists branches or stashes gets the same search', async () => {
    await T.js(`window.__branch = pickOne({ headline: 'Pick a branch', hook: 'w104', items: Array.from({ length: 12 }, (_, i) => ({ id: 'b' + (i + 1), label: 'branch ' + (i + 1), icon: 'fork_right' })) }); return 1`);
    await T.until('its search has the keyboard', `document.activeElement === document.querySelector('[data-scm-dialog="w104"] [role=search] input')`);
    await T.wc.insertText('12');
    await T.shot('w104-dialog');
    T.key('Enter');
    assert.equal(await T.js('return window.__branch'), 'b12');
  });
};
