'use strict';

module.exports = (step, T) => {
  const { fx, assert, fs, path } = T;
  const row = (p) => `document.querySelector('#grp-files .ft-row:not(.tree-sticky *)[data-path="${p}"]')`;
  const inEditor = (p) => T.until(`${p} in the editor`, `D.code?.getModel()?.uri.path === '/${p}' && !!document.querySelector('#view-file .code-host')?.getClientRects().length`, 10000);
  const MENU = `document.querySelector('[role=menu][aria-label="Editor"]:not([inert])')`;
  const rightClick = async (line, column) => {
    const [x, y] = await T.js(`const p = D.code.getScrolledVisiblePosition({ lineNumber: ${line}, column: ${column} }), r = D.code.getDomNode().getBoundingClientRect(); return [Math.round(r.left + p.left + 2), Math.round(r.top + p.top + 8)]`);
    for (const type of ['mouseDown', 'mouseUp']) T.wc.sendInputEvent({ type, button: 'right', x, y, clickCount: 1 });
  };

  step('W105 the folder that holds the picked file is softly lit, and it moves with the file', async () => {
    for (const p of ['w105/one/a.js', 'w105/two/b.js']) { fs.mkdirSync(path.dirname(path.join(fx.repo, p)), { recursive: true }); fs.writeFileSync(path.join(fx.repo, p), 'const total = 1;\nconsole.log(total);\n'); }
    await T.openTab('code');
    await T.js(`dispatchEvent(new Event('focus'))`);
    for (const p of ['w105', 'w105/one', 'w105/two']) {
      await T.until(`${p} listed`, `!!${row(p)}`, 10000);
      if (await T.js(`return ${row(p)}.getAttribute('aria-expanded') !== 'true'`)) await T.js(`${row(p)}.click()`);
    }
    await T.until('the files listed', `!!${row('w105/one/a.js')} && !!${row('w105/two/b.js')}`, 10000);
    const lit = `[...document.querySelectorAll('#grp-files .ft-dir[data-holds]')].map((r) => r.dataset.path).join()`;
    await T.js(`${row('w105/two/b.js')}.click()`);
    assert.equal(await T.js(`return ${lit}`), 'w105/two');
    await T.js(`${row('w105/one/a.js')}.click()`);
    assert.equal(await T.js(`return ${lit}`), 'w105/one', 'one folder only');
    await inEditor('w105/one/a.js');
    await T.shot('w105-folder');
    assert.deepEqual(await T.js(`const f = ${row('w105/one')}, g = ${row('w105/one/a.js')}, a = f.getBoundingClientRect(), b = g.getBoundingClientRect(), c = (e) => getComputedStyle(e).backgroundColor;
      return [c(f) !== c(g) && c(f) !== 'rgba(0, 0, 0, 0)', a.left < b.left, Math.abs(a.right - b.right) <= 1]`), [true, true, true], 'its own softer colour, from its indent to the edge');
  });

  step('W105 the code editor has our own right-click menu: rows with icons and keys, closed by a click in the code, opened by Shift+F10', async () => {
    await T.js(`D.code.focus(); D.code.setSelection(new monaco.Range(1, 7, 1, 12))`);
    await rightClick(1, 9);
    await T.until('the menu', `!!${MENU}`, 5000);
    await T.sleep(400);
    await T.shot('w105-menu');
    assert.deepEqual(await T.js(`return [...${MENU}.querySelectorAll('[role=menuitem] span.flex-1')].map((x) => x.textContent)`), ['Add comment', 'Ask in chat', 'Change all occurrences', 'Cut', 'Copy', 'Paste', 'Command palette'], 'what this file and selection allow');
    assert.deepEqual(await T.js(`return [document.querySelectorAll('.monaco-menu').length, [...${MENU}.querySelectorAll('[role=menuitem]')].every((r) => !!r.querySelector('.icon')), ${MENU}.textContent.includes('F1')]`), [0, true, true]);
    T.key('Escape');
    await T.until('one Escape closes it', `!${MENU}`, 5000);
    await rightClick(1, 9);
    await T.until('the menu again', `!!${MENU}`, 5000);
    const [x, y] = await T.js(`const r = D.code.getDomNode().getBoundingClientRect(); return [Math.round(r.right - 200), Math.round(r.bottom - 60)]`);
    for (const type of ['mouseDown', 'mouseUp']) T.wc.sendInputEvent({ type, button: 'left', x, y, clickCount: 1 });
    await T.until('a click in the code closes it', `!${MENU}`, 5000);
    await T.js(`D.code.focus(); D.code.setSelection(new monaco.Range(1, 7, 1, 12))`);
    T.key('F10', ['shift']);
    await T.until('Shift+F10 opens it', `!!${MENU}`, 5000);
    await T.js(`${MENU}.querySelector('[data-value="sloth.ask-chat"]').click()`);
    await T.until('a row runs: Ask in chat opens its box', `!!document.querySelector('[data-ask-box]') && !${MENU}`, 5000);
    T.key('Escape');
  });

  step('W105 a stopped session\'s card keeps Resume, Terminal and Progress inside it', async () => {
    const file = path.join(fx.hcDir, 'states.json'), was = fs.readFileSync(file, 'utf8');
    try {
      const states = JSON.parse(was);
      delete states[T.SESSION];
      fs.writeFileSync(file, JSON.stringify(states));
      await T.js(`Tabs.open({ kind: 'sessions', key: 'sessions' }); return refreshTeam()`);
      await T.until('the card offers Resume', `!!document.querySelector('[data-session="${T.SESSION}"] [data-session-resume]')`, 10000);
      await T.shot('w105-stopped-card');
      assert.deepEqual(await T.js(`const c = document.querySelector('[data-session="${T.SESSION}"]'), edge = c.getBoundingClientRect().right; return [...c.querySelectorAll('button')].map((b) => [b.getAttribute('aria-label') || b.textContent.replace('play_arrow', ''), b.getBoundingClientRect().right < edge])`),
        [['Resume', true], ['Terminal', true], ['Progress', true]]);
    } finally { fs.writeFileSync(file, was); await T.js('return refreshTeam()'); }
  });
};
