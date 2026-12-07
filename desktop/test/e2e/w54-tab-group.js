module.exports = (step, T) => {
  const { assert } = T;
  const pills = `[...document.querySelectorAll('.egroup')].map((g) => [...g.querySelectorAll('.doc-tabs > :is(.tab-group, [role=tab])')].map((p) => (p.classList.contains('tab-group')
    ? [...p.querySelectorAll('.tab-half')].map((x) => (x.querySelector('[data-part=label]') || x.querySelector('.truncate'))?.textContent + (x.classList.contains('focus') ? '*' : '')).join(' | ') : p.querySelector('[data-part=label]').textContent)))`;

  step('W54 two screens side by side show as one grouped tab, "Chat | Settings", in its own colour, with no ×; dragged out they are normal tabs again', async () => {
    await T.closeStart();
    await T.closeAllTabs();
    await T.click('.egroup [data-key="chat"]');
    T.key(',', ['control']);
    await T.until('Settings beside Chat', `S.layout.groups[0].active === 'settings'`);
    await T.js(`splitTab(S.layout.groups[0].id, 'settings', 'right')`);
    await T.until('two views', `document.querySelectorAll('.egroup').length === 2 && !!document.querySelector('.tab-group')`);
    assert.deepEqual(await T.js(`return ${pills}`), [['Chat | Settings*'], ['Chat | Settings*']], 'each view\'s strip shows the one grouped tab; the view you are in is the brighter name');

    assert.deepEqual(await T.js(`const g = document.querySelector('.tab-group'), r = g.getBoundingClientRect(), x = [...g.querySelectorAll('[data-part=close]')].map((c) => c.getClientRects().length);
      const sec = getComputedStyle(document.documentElement).getPropertyValue('--sec-group').trim(), used = ['chat', 'code', 'search', 'scm', 'notes', 'rules', 'skills', 'settings'].map((k) => getComputedStyle(document.documentElement).getPropertyValue('--sec-' + k).trim());
      const strip = g.parentElement.getBoundingClientRect();
      return [x.every((n) => n === 0), !used.includes(sec), getComputedStyle(g.querySelector('.tab-half.focus')).color !== getComputedStyle(g.querySelector('.tab-half:not(.focus)')).color,
        g.querySelectorAll('.tab-group-line').length, r.left >= strip.left && r.right <= strip.right && r.height <= strip.height]`),
    [true, true, true, 1, true], 'no × in the group, a colour no section uses, the focused name brighter, one thin line between, inside the strip');
    await T.shot('w54-grouped');

    await T.js(`document.querySelectorAll('.egroup')[0].querySelector('.tab-half[data-from]').click()`);
    await T.until('clicking the other name goes to that view', `S.layout.focus === S.layout.groups.find((g) => g.active === 'settings').id`);
    assert.deepEqual(await T.js(`return ${pills}`), [['Chat | Settings*'], ['Chat | Settings*']], 'the focus follows');

    const settingsView = await T.js(`return S.layout.groups.find((g) => g.active === 'settings').id`);
    await T.js(`const strip = document.querySelectorAll('.egroup')[0].querySelector('.doc-tabs'), half = strip.querySelector('.tab-half[data-from="${settingsView}"]'), dt = new DataTransfer();
      half.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
      const r = strip.getBoundingClientRect(), at = { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.right - 4, clientY: r.top + r.height / 2 };
      strip.dispatchEvent(new DragEvent('dragover', at)); strip.dispatchEvent(new DragEvent('drop', at));`);
    await T.until('dragged into the chat\'s strip: one view', `document.querySelectorAll('.egroup').length === 1`);
    assert.deepEqual(await T.js(`return [${pills}, [...document.querySelectorAll('.doc-tab [data-part=close]')].length]`), [[['Chat', 'Settings']], 2], 'normal tabs again, each with its ×');
    await T.js(`document.querySelector('.doc-tab[data-key="settings"] [data-part=close]').click()`);
    await T.until('as it was', `document.querySelectorAll('.doc-tab').length === 1`);
  });
};
