const UI = `window.__ui = (() => {
  const name = (e) => !e ? 'nothing' : (e.getAttribute?.('aria-label') || e.textContent?.trim().slice(0, 40) || e.id || e.tagName.toLowerCase());
  const shown = (e) => { const s = getComputedStyle(e); return e.getClientRects().length > 0 && s.visibility === 'visible' && Number(s.opacity) > 0.1 && !e.closest('[hidden], .invisible'); };
  const inView = (e) => { const r = e.getBoundingClientRect(), x = (r.left + r.right) / 2, y = (r.top + r.bottom) / 2;
    for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) {
      if (getComputedStyle(p).overflow === 'visible') continue;
      const q = p.getBoundingClientRect();
      if (x < q.left || x > q.right || y < q.top || y > q.bottom) return false;
    }
    return true; };
  const reach = (e, points = 1) => {
    if (!e) return 'not there';
    const r = e.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return name(e) + ' has no size';
    if (r.left < -0.5 || r.top < -0.5 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5) return name(e) + ' runs outside the window: ' + [r.left, r.top, r.right, r.bottom].map(Math.round);
    const at = [[(r.left + r.right) / 2, (r.top + r.bottom) / 2], [r.left + 8, r.top + 8], [r.right - 8, r.bottom - 8]].slice(0, points);
    for (const [x, y] of at) { const hit = document.elementFromPoint(x, y); if (!hit || !(hit === e || e.contains(hit))) return name(e) + ' is covered by ' + name(hit) + ' at ' + [x, y].map(Math.round); }
    return '';
  };
  const menu = () => [...document.querySelectorAll('[role=menu]')].filter(shown).at(-1) || null;
  return { name, shown, inView, reach, menu };
})(); return 1`;

module.exports = (step, T) => {
  const { assert, sleep } = T;
  const centre = async (sel) => { const [b] = await T.boxes([sel]); assert.ok(b, `${sel} is on the page`); return [Math.round(b[0] + b[6] / 2), b[5]]; };
  const press = async (sel) => T.mouseClick(...await centre(sel));
  const home = async () => { await T.js(`setLayout({ ...S.layout, activity: 'chat', sideOpen: true }); showChat(); return readTeam()`); await sleep(400); };
  const settled = async (what, expr) => {
    let why = 'never checked';
    for (let i = 0; i < 20; i++) { why = await T.js(`return ${expr}`); if (why === '') return; await sleep(100); }
    assert.equal(why, '', what);
  };
  const mark = (scope, sel) => T.js(`for (const e of document.querySelectorAll('[data-basics]')) delete e.dataset.basics; let n = 0; return [...document.querySelectorAll(${JSON.stringify(sel)})].filter((e) => ${scope}(e) && __ui.shown(e) && __ui.inView(e)).map((e) => (e.dataset.basics = String(++n)))`);

  async function dropdown(sel, label, pick) {
    await T.until('its dialog has stopped moving', `!(document.querySelector(${JSON.stringify(sel)}).closest('dialog')?.getAnimations({ subtree: true }) || []).some((a) => a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity)`);
    await press(sel);
    await T.until(`${label}: its menu opens`, `!!__ui.menu()`);
    await settled(`${label}: the menu is on top and inside the window`, `__ui.reach(__ui.menu(), 3)`);
    assert.doesNotMatch(await T.js(`return getComputedStyle(__ui.menu()).backgroundColor`), /^rgba\(0, 0, 0, 0\)$|^transparent$|\/ 0\)$|, 0\)$/,`${label}: the menu has a solid background, nothing shows through it`);
    await settled(`${label}: its first option can be clicked`, `__ui.reach(__ui.menu().querySelector('[role^=menuitem]'))`);
    if (pick) {
      const words = await T.js(`const o = __ui.menu().querySelector('[role^=menuitem]:not([aria-checked=true])'); o.dataset.basicsPick = '1'; return o.querySelector('.flex-1')?.textContent || o.textContent`);
      await press('[data-basics-pick="1"]');
      await T.until(`${label}: a real click on "${words}" closes the menu`, `!__ui.menu()`);
      assert.ok((await T.js(`return document.querySelector(${JSON.stringify(sel)}).textContent`)).includes(words), `${label} now shows "${words}"`);
    } else {
      T.key('Escape');
      await T.until(`${label}: Esc closes its menu`, `!__ui.menu()`);
    }
  }

  step('BASICS every dropdown inside the New session dialog opens on top of the dialog, inside the window, and a real click on an option picks it', async () => {
    await T.js(UI);
    await home();
    await press('#chat-new');
    await T.until('+ offers the session types', `!!__ui.menu()?.querySelector('[data-value="normal"]')`, 10000);
    await press('[role=menu] [data-value="normal"]');
    await T.until('the New session dialog opens', `!!document.querySelector('dialog[open]')`);
    await settled('the dialog is on top', `__ui.reach(document.querySelector('dialog[open]').panel, 1)`);
    const ids = await mark(`((e) => !!e.closest('dialog[open]'))`, '[aria-haspopup=menu], [aria-haspopup=listbox]');
    assert.ok(ids.length >= 2, `the dialog has its Model and Effort dropdowns (found ${ids.length})`);
    for (const id of ids) await dropdown(`dialog[open] [data-basics="${id}"]`, `dropdown ${id} in the dialog`, true);
    await T.shot('basics-new-session');
    const buttons = await T.js(`return [...document.querySelectorAll('dialog[open] button')].filter(__ui.shown).map((b) => __ui.reach(b)).filter(Boolean)`);
    assert.deepEqual(buttons, [], 'every button in the dialog is on screen and not covered');
    T.key('Escape');
    await T.until('Esc closes the dialog', `!document.querySelector('dialog[open]')`);
  });

  step('BASICS a tooltip inside a dialog shows on top of the dialog', async () => {
    await T.js(UI);
    await T.js(`const b = M3.button({ label: 'Hover me' }); M3.tooltip(b, 'On top of the dialog'); const d = M3.dialog({ headline: 'Tooltip check', onClose: () => d.remove() });
      d.panel.append(b); b.id = 'basics-tip'; d.openDialog(); return 1`);
    await T.until('the dialog opens', `!!document.querySelector('dialog[open] #basics-tip')`);
    await sleep(400);
    const [x, y] = await centre('#basics-tip');
    T.wc.sendInputEvent({ type: 'mouseMove', x, y });
    await T.until('the tooltip shows', `!!document.querySelector('[role=tooltip]')`);
    await settled('the tooltip is on top and inside the window', `(() => { const t = document.querySelector('[role=tooltip]'); t.style.pointerEvents = 'auto'; const why = __ui.reach(t); t.style.pointerEvents = ''; return why; })()`);
    T.wc.sendInputEvent({ type: 'mouseMove', x: 5, y: 5 });
    T.key('Escape');
    await T.until('the dialog closes', `!document.querySelector('dialog[open]')`);
  });

  step('BASICS every dropdown on the main screen opens on top, inside the window, with clickable options; Esc closes it', async () => {
    await T.js(UI);
    await home();
    const ids = await mark(`((e) => !e.closest('dialog'))`, '[aria-haspopup=menu]');
    assert.ok(ids.length >= 1, `the main screen has its dropdowns (found ${ids.length})`);
    const names = await T.js(`return [...document.querySelectorAll('[data-basics]')].map(__ui.name)`);
    for (const [i, id] of ids.entries()) await dropdown(`[data-basics="${id}"]`, `the "${names[i]}" dropdown`, false);
  });

  step('BASICS every dialog button on the main screen opens its dialog on top, with every button in it on screen; Esc closes it', async () => {
    await T.js(UI);
    await home();
    const ids = await mark(`((e) => !e.closest('dialog'))`, '[aria-haspopup=dialog]');
    assert.ok(ids.length >= 1, `the main screen has buttons that open a dialog (found ${ids.length})`);
    for (const id of ids) {
      const label = await T.js(`return __ui.name(document.querySelector('[data-basics="${id}"]'))`);
      const OPEN = `[...document.querySelectorAll('dialog[open], [role=dialog]')].filter(__ui.shown).at(-1)`;
      await press(`[data-basics="${id}"]`);
      await T.until(`"${label}" opens its dialog`, `!!${OPEN}`);
      await sleep(400);
      const bad = await T.js(`return [...${OPEN}.querySelectorAll('button')].filter(__ui.shown).map((b) => __ui.reach(b)).filter(Boolean)`);
      assert.deepEqual(bad, [], `"${label}": every button in its dialog is on screen and not covered`);
      T.key('Escape');
      await T.until(`"${label}": Esc closes its dialog`, `!${OPEN}`);
    }
  });

  step('BASICS no two elements share an id, so a picture drawn from a shared shape never turns into a plain square', async () => {
    await home();
    await T.js(`showSidePart('scm'); return 1`);
    await sleep(400);
    const twice = await T.js(`const seen = {}; for (const e of document.querySelectorAll('[id]:not([id=""])')) seen[e.id] = (seen[e.id] || 0) + 1; return Object.keys(seen).filter((k) => seen[k] > 1)`);
    const tab = await T.js(`const t = document.querySelector('#doc-head [data-key=chat]'); return [!!t.querySelector('svg.sloth-face'), t.querySelector('[data-part=label]')?.textContent === (S.chatWith ? roleName(S.chatWith) : 'Chat')]`);
    await home();
    assert.deepEqual(twice, [], 'every id is used once');
    assert.deepEqual(tab, [false, true], 'the chat tab has no sloth face; it is named after the open session, or Chat with none');
  });

  step('BASICS every button on the main screen sits inside the window and nothing covers it', async () => {
    await T.js(UI);
    await home();
    await sleep(500);
    const bad = await T.js(`return [...document.querySelectorAll('button, [role=button], [role=tab]')].filter((e) => __ui.shown(e) && __ui.inView(e) && getComputedStyle(e).pointerEvents !== 'none').map((e) => __ui.reach(e)).filter(Boolean)`);
    assert.deepEqual(bad, [], 'no button is cut off or covered');
  });
};
