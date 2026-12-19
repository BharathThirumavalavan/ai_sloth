module.exports = (step, T) => {
  const { assert } = T;
  const strip = `[...document.querySelectorAll('#doc-head .doc-tabs > :is(.tab-group, [role=tab])')].map((p) => (p.classList.contains('tab-group')
    ? [...p.querySelectorAll('.tab-half')].map((x) => x.querySelector('[data-part=label]').textContent + (x.classList.contains('focus') ? '*' : '')).join(' | ') + (p.classList.contains('on') ? ' (shown)' : '')
    : p.querySelector('[data-part=label]').textContent + (p.classList.contains('on') ? ' (shown)' : '')))`;
  const views = `[...document.querySelectorAll('.egroup')].filter((g) => g.getClientRects().length).length`;
  const stripIs = (what, want) => T.until(`${what}: ${JSON.stringify(want)}`, async () => JSON.stringify(await T.js(`return ${strip}`)) === JSON.stringify(want))
    .catch(async (e) => { throw new Error(`${e.message}; the strip is ${JSON.stringify(await T.js(`return ${strip}`))}`); });

  step('W54 one tab header for the whole editor: screens side by side are one grouped tab, "Chat | Settings", in its own colour, each half with its ×; a single tab shows full width, the group brings the split back; dragged out they are normal tabs', async () => {
    await T.openSession();
    await T.closeAllTabs();
    await T.click('#doc-head [data-key="chat"]');
    T.key(',', ['control']);
    await T.until('Settings beside Chat', `S.layout.groups[0].active === 'settings'`);
    await T.js(`splitTab(S.layout.groups[0].id, 'settings', 'right')`);
    await stripIs('one header, one grouped tab', ['Build | Settings* (shown)']);
    assert.deepEqual(await T.js(`return [${views}, document.querySelectorAll('.egroup .doc-tabs, .egroup .tab-bar').length]`), [2, 0], 'two screens, no tab bar of their own');

    assert.deepEqual(await T.js(`const g = document.querySelector('.tab-group'), x = [...g.querySelectorAll('[data-part=close]')].map((c) => c.getClientRects().length);
      const css = getComputedStyle(document.documentElement), sec = css.getPropertyValue('--sec-group').trim(), used = ['chat', 'code', 'search', 'scm', 'notes', 'rules', 'skills', 'settings'].map((k) => css.getPropertyValue('--sec-' + k).trim());
      const head = document.querySelector('#doc-head').getBoundingClientRect(), r = g.getBoundingClientRect(), body = document.querySelector('#groups').getBoundingClientRect();
      return [x.length === 2, !used.includes(sec), getComputedStyle(g.querySelector('.tab-half.focus')).color !== getComputedStyle(g.querySelector('.tab-half:not(.focus)')).color,
        g.querySelectorAll('.tab-group-line').length, r.left >= head.left && r.right <= head.right, Math.round(head.width) === Math.round(body.width), head.bottom <= body.top]`),
    [true, true, true, 1, true, true, true], 'each half with its ×, a colour no section uses, the screen you are in brighter, one thin line, the header as wide as the screens and above them');
    assert.deepEqual(await T.js(`const css = getComputedStyle(document.documentElement), paint = (v) => { const s = document.createElement('span'); s.style.color = css.getPropertyValue(v); document.body.append(s); const c = getComputedStyle(s).color; s.remove(); return c; };
      return ['chat', 'settings'].map((k) => getComputedStyle(document.querySelector('.tab-group [data-tab-kind="' + k + '"] > :is(.icon, svg)')).color === paint('--sec-' + k))`),
    [true, true], 'in the group, each half keeps its area colour on its icon: Chat teal, Settings pink');
    await T.shot('w54-grouped');
    assert.deepEqual(await T.js(`const t = tabOnStrip({ t: { kind: 'file', key: 'file:x', path: 'lint-check-repo-2026-12-06-1544.md' }, gid: S.layout.focus, T: tabKind({ kind: 'file' }), name: 'lint-check-repo-2026-12-06-1544.md', on: false });
      document.querySelector('#doc-head .doc-tabs').append(t); const l = t.querySelector('[data-part=label]'), probe = Object.assign(document.createElement('span'), { textContent: 'lint-check-repo' });
      l.after(probe); const fits = Math.ceil(probe.getBoundingClientRect().width) <= Math.ceil(l.getBoundingClientRect().width); const cut = l.scrollWidth > l.clientWidth && getComputedStyle(l).textOverflow === 'ellipsis'; t.remove(); return [fits, cut]`),
    [true, true], 'a long name: about 15 characters show, then "…"');

    await T.js(`openTab({ kind: 'rules', key: 'rules' })`);
    await stripIs('a new tab shows on its own', ['Build | Settings', 'Rules (shown)']);
    assert.deepEqual(await T.js(`return [${views}, Math.round(document.querySelector('.egroup.focus').getBoundingClientRect().width) >= Math.round(document.querySelector('#groups').getBoundingClientRect().width) - 2]`), [1, true], 'full width');
    await T.shot('w54-single');
    await T.click('#doc-head .tab-half[data-key="chat"]');
    await stripIs('the group brings the split back, Chat in front', ['Build* | Settings (shown)', 'Rules']);
    assert.equal(await T.js(`return ${views}`), 2, 'both screens again');

    await T.js(`const strip = document.querySelector('#doc-head .doc-tabs'), half = strip.querySelector('.tab-half[data-key="settings"]'), dt = new DataTransfer();
      half.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
      const r = strip.getBoundingClientRect(), at = { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.right - 4, clientY: r.top + r.height / 2 };
      strip.dispatchEvent(new DragEvent('dragover', at)); strip.dispatchEvent(new DragEvent('drop', at));`);
    await stripIs('dragged out: normal tabs', ['Build (shown)', 'Settings', 'Rules']);
    assert.deepEqual(await T.js(`return [${views}, [...document.querySelectorAll('#doc-head [data-part=close]')].length]`), [1, 3], 'one screen, each tab with its ×');
    await T.js(`for (const k of ['rules', 'settings']) document.querySelector('#doc-head [data-key="' + k + '"] [data-part=close]').click()`);
    await stripIs('as it was', ['Build (shown)']);

    T.key(',', ['control']);
    await T.until('Settings beside Chat again', `S.layout.groups[0].active === 'settings'`);
    await T.js(`splitTab(S.layout.groups[0].id, 'settings', 'right')`);
    await stripIs('grouped again', ['Build | Settings* (shown)']);
    const [x, y] = await T.js(`const b = document.querySelector('#doc-head .tab-half[data-key="settings"] [data-part=close]'); b.scrollIntoView(); const r = b.getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]`);
    T.mouseClick(x, y);
    await stripIs('the × in the group closes that pane', ['Build (shown)']);
    assert.deepEqual(await T.js(`return [${views}, Math.round(document.querySelector('.egroup.focus').getBoundingClientRect().width) >= Math.round(document.querySelector('#groups').getBoundingClientRect().width) - 2]`), [1, true], 'the other pane grows to full width');
    await T.shot('w54-group-closed');
  });
};
