const { execFileSync } = require('node:child_process');

const rowsOf = (id) => `[...document.querySelectorAll('#${id} [role=option]')].map((r) => r.textContent)`;
const MANY = Array.from({ length: 60 }, (_, i) => `const row${i + 1} = ${i + 1};`).join('\n');
const FILES = { 'nav/maths.js': `${MANY}\nfunction addTax(price) {\n  return price * 2;\n}\n`, 'nav/bill.js': 'const total = addTax(10);\nconst twice = pair(total);\n',
  'nav/one.js': 'function pair(a) { return a; }\n', 'nav/two.js': 'function pair(b) { return b; }\n' };

function editingKit(T) {
  const { fs, path, fx } = T;
  const git = (who, ...a) => execFileSync('git', ['-C', fx.repo, '-c', `user.name=${who}`, '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...a]);
  const kit = {
    git, disk: (file) => path.join(fx.repo, file),
    read: (file) => fs.readFileSync(kit.disk(file), 'utf8'),
    onScreen: (sel) => T.js(`const e = document.querySelector(${JSON.stringify(sel)}), r = e.getBoundingClientRect(), hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
      return r.width > 4 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && (hit === e || e.contains(hit))`),
    async open(file) {
      await T.js(`openFile('${file}'); setLayout(Layout.keepOpen(S.layout, S.layout.focus, 'file:${file}')); return 1`);
      await T.until(`${file} in the editor`, `D.code?.getModel()?.uri.path === '/${file}' && !!document.querySelector('#view-file .view-line')`, 15000);
    },
    async typeAtTop(text) {
      await T.js(`D.code.focus(); D.code.setPosition({ lineNumber: 1, column: 1 }); return 1`);
      T.wc.insertText(text);
      await T.until('typed', `D.code.getModel().getValue().startsWith(${JSON.stringify(text)})`);
    },
    at: (line, column) => T.js(`const p = D.code.getScrolledVisiblePosition({ lineNumber: ${line}, column: ${column} }), r = D.code.getDomNode().getBoundingClientRect(); return [Math.round(r.left + p.left + 3), Math.round(r.top + p.top + 8)]`),
    async ctrlClick(line, column) {
      const [x, y] = await kit.at(line, column);
      T.wc.sendInputEvent({ type: 'mouseMove', x, y, modifiers: ['control'] });
      for (const type of ['mouseDown', 'mouseUp']) T.wc.sendInputEvent({ type, x, y, button: 'left', clickCount: 1, modifiers: ['control'] });
    },
    async fileMenu(file, value) {
      await T.js(`fileMenu('${file}', false, document.querySelector('#grp-files'), new MouseEvent('contextmenu', { clientX: 200, clientY: 200 })); return 1`);
      await T.until('the file menu', `!!document.querySelector('[role=menu] [data-value="${value}"]')`);
      await T.sleep(300);
      await T.shot(`w112-file-menu-${value}`);
      const label = await T.js(`return document.querySelector('[role=menu] [data-value="${value}"] .truncate').textContent`);
      await T.js(`document.querySelector('[role=menu] [data-value="${value}"]').click(); return 1`);
      return label;
    },
  };
  return kit;
}

function openingSteps(step, T, kit) {
  const { assert, fs, path } = T;

  step('W112 the bottom bar has a Terminal button: a click opens the terminal, a second one hides it', async () => {
    for (const [file, text] of Object.entries(FILES)) { fs.mkdirSync(path.dirname(kit.disk(file)), { recursive: true }); fs.writeFileSync(kit.disk(file), text); }
    kit.git('Ada', 'add', 'nav');
    kit.git('Ada', 'commit', '-qm', 'Add the bill');
    await T.openTab('code');
    await T.js('if (S.layout.panelOpen) Panel.toggle(false)');
    await T.until('the button', `!!document.querySelector('#sb-terminal')`);
    assert.equal(await kit.onScreen('#sb-terminal'), true, 'whole on screen');
    const button = () => T.js(`const b = document.querySelector('#sb-terminal'); return [b.textContent, b.getAttribute('aria-label'), b.getAttribute('aria-pressed')]`);
    assert.deepEqual(await button(), ['terminal', 'Show the terminal (ctrl+`)', 'false'], 'only the icon');
    await T.shot('w112-terminal-closed');
    await T.click('#sb-terminal');
    await T.until('a terminal', `S.layout.panelOpen && (Panel.shown() || '').startsWith('term:')`, 8000);
    assert.deepEqual(await button(), ['terminal', 'Hide the terminal (ctrl+`)', 'true'], 'it shows the terminal is open');
    assert.equal(await kit.onScreen('#sb-terminal'), true, 'whole on screen while open');
    await T.shot('w112-terminal-button');
    const name = await T.js('return Panel.shown()');
    await T.js(`Panel.show('problems')`);
    assert.equal((await button())[2], 'false', 'another panel tab is not the terminal');
    await T.js(`Panel.show('${name}'); Statusbar.paintBar(true)`);
    assert.equal((await button())[2], 'true', 'kept when the bar repaints');
    await T.click('#sb-terminal');
    await T.until('hidden', '!S.layout.panelOpen');
    assert.equal((await button())[2], 'false');
    await T.js(`closeShell('${name.slice('term:'.length)}'); Panel.toggle(false)`);
  });

  step('W112 Ctrl+P lists the files opened lately first, and name:line opens the file there', async () => {
    await kit.open('nav/maths.js');
    await kit.open('nav/bill.js');
    await T.js(`Palette.open('')`);
    await T.until('the files', `${rowsOf('palette')}.length > 3`, 10000);
    assert.equal((await T.js(`return ${rowsOf('palette')}`))[0], 'nav/maths.jsOpened lately', 'the one before the file open now');
    await T.shot('w112-recent-files');
    await T.js(`const i = document.querySelector('#palette input'); i.value = 'maths.js:42'; i.dispatchEvent(new Event('input', { bubbles: true })); return 1`);
    await T.until('found without its line', `${rowsOf('palette')}[0]?.startsWith('nav/maths.js')`);
    T.key('Enter');
    await T.until('open at line 42', `D.code?.getModel()?.uri.path === '/nav/maths.js' && D.code.getPosition().lineNumber === 42 && !!REFS.band`, 10000);
  });

  step('W112 Ctrl+G in an open file asks for a line and goes there', async () => {
    await T.js(`document.activeElement.blur(); return 1`);
    T.key('g', ['control']);
    await T.until('it asks for a line', `!!document.activeElement.closest('.quick-input-widget') && document.activeElement.value === ':'`, 5000);
    await T.shot('w112-go-to-line');
    T.wc.insertText('7');
    await T.sleep(200);
    T.key('Enter');
    await T.until('at line 7', 'D.code.getPosition().lineNumber === 7');
  });
}

function savingSteps(step, T, kit) {
  const { assert, fs } = T;

  step('W112 a file is saved when you leave it: for another tab, for the chat, and on closing its tab without a question', async () => {
    await kit.open('nav/one.js');
    await kit.open('nav/bill.js');
    await kit.typeAtTop('// one\n');
    assert.ok(!kit.read('nav/bill.js').startsWith('// one'), 'not while you are in it');
    await T.js(`showTab('file:nav/one.js'); return 1`);
    await T.until('saved on leaving for another tab', () => kit.read('nav/bill.js').startsWith('// one\n'));
    await kit.open('nav/bill.js');
    await kit.typeAtTop('// two\n');
    await T.js(`go('chat'); msg.focus(); return 1`);
    await T.until('saved on leaving for the chat', () => kit.read('nav/bill.js').startsWith('// two\n'));
    await kit.open('nav/bill.js');
    await kit.typeAtTop('// three\n');
    await T.js(`closeTab('file:nav/bill.js'); return 1`);
    await T.until('closed', `!Layout.groupOf(S.layout, 'file:nav/bill.js')`);
    assert.ok(kit.read('nav/bill.js').startsWith('// three\n'), 'and saved');
    assert.equal(await T.js(`return !!document.querySelector('dialog[open]')`), false, 'no question');
  });

  step('W112 a file changed on disk meanwhile is never written over: the app asks which version to keep', async () => {
    await kit.open('nav/two.js');
    await kit.typeAtTop('// mine\n');
    await T.js(`D.open.get('file:nav/two.js').hash = 'older'; return 1`);
    await T.js(`go('chat'); msg.focus(); return 1`);
    await T.until('it says so', `document.querySelector('#status').title.startsWith('two.js is not saved')`);
    assert.equal(kit.read('nav/two.js'), FILES['nav/two.js'], 'the file is as it was');
    await T.js(`closeTab('file:nav/two.js'); return 1`);
    await T.until('closing asks', `!!document.querySelector('dialog[open]')?.textContent.includes('Save changes to two.js?')`);
    await T.js(`[...document.querySelectorAll('dialog[open] button')].find((b) => b.textContent.trim() === 'Cancel').click(); return 1`);
    await kit.open('nav/two.js');
    await T.until('the file offers both versions', `[...document.querySelectorAll('.fv-foot:not([hidden]) button')].filter((b) => !b.hidden).map((b) => b.textContent).join() === 'Reload,Keep mine'`);
    await T.shot('w112-which-version');
    await T.js(`[...document.querySelectorAll('.fv-foot:not([hidden]) button')].find((b) => b.textContent === 'Reload').click(); return 1`);
    await T.until('reloaded', `!isDirty('file:nav/two.js')`);
  });

  step('W112 the switch in Settings turns it off: the file waits for you to save it', async () => {
    await T.js(`Settings.open('appearance'); return 1`);
    await T.until('the switch, on', `document.querySelector('[data-auto-save]')?.getAttribute('aria-checked') === 'true' || document.querySelector('[data-auto-save] [aria-checked=true]')`, 10000);
    await T.js(`const s = document.querySelector('[data-auto-save]'); s.scrollIntoView({ block: 'center' }); (s.matches('[role=switch]') ? s : s.querySelector('[role=switch]')).click(); return 1`);
    await T.shot('w112-auto-save-switch');
    assert.equal(await T.js('return prefs.autoSave'), false);
    try {
      await kit.open('nav/one.js');
      await kit.typeAtTop('// waits\n');
      await T.js(`go('chat'); msg.focus(); return 1`);
      await T.sleep(500);
      assert.equal(kit.read('nav/one.js'), FILES['nav/one.js'], 'not saved');
      assert.equal(await T.js(`return isDirty('file:nav/one.js')`), true);
    } finally {
      await T.js(`prefs.autoSave = true; savePrefs(); return saveByItself('file:nav/one.js')`);
      fs.writeFileSync(kit.disk('nav/one.js'), FILES['nav/one.js']);
      await T.until('back', `D.open.get('file:nav/one.js').model.getValue() === ${JSON.stringify(FILES['nav/one.js'])}`, 5000);
    }
  });
}

function historySteps(step, T, kit) {
  const { assert, fs } = T;

  step('W112 File history lists the commits that changed a file, and a click shows what changed', async () => {
    fs.writeFileSync(kit.disk('nav/bill.js'), FILES['nav/bill.js'].replace('10', '12'));
    kit.git('Grace', 'commit', '-qam', 'Raise the price');
    await T.js(`Scm.refresh(); return 1`);
    assert.equal(await kit.fileMenu('nav/bill.js', 'history'), 'File history');
    await T.until('two commits', `${rowsOf('file-history')}.length === 2`, 8000);
    const rows = await T.js(`return ${rowsOf('file-history')}`);
    assert.match(rows[0], /^Raise the priceGrace · \d\d \w+ \d{4}$/);
    assert.match(rows[1], /^Add the billAda · /);
    await T.shot('w112-file-history');
    T.key('Enter');
    await T.until('its change', `activeTab()?.kind === 'diff' && !!activeTab().commit && D.open.get(activeTab().key)?.models?.modified.getValue().includes('addTax(12)') && D.open.get(activeTab().key).models.original.getValue().includes('addTax(10)')`, 15000);
    await T.sleep(500);
    await T.shot('w112-one-commit');
  });

  step('W112 Show who changed each line puts a name and a date at every line, until you hide it or edit', async () => {
    const margin = `[...document.querySelectorAll('#view-file .margin .line-numbers')].map((e) => e.textContent.replace(/\\s+/g, ' ').trim()).sort()`;
    assert.equal(await kit.fileMenu('nav/bill.js', 'people'), 'Show who changed each line');
    await T.until('names at the lines', `${margin}.some((t) => /^Grace · \\d\\d \\w+ \\d{4} 1$/.test(t)) && ${margin}.some((t) => /^Ada · .* 2$/.test(t))`, 10000);
    await T.sleep(300);
    await T.shot('w112-who-changed-lines');
    assert.equal(await kit.fileMenu('nav/bill.js', 'people'), 'Hide who changed each line');
    await T.until('numbers only', `${margin}.every((t) => /^\\d*$/.test(t))`);
  });
}

function definitionSteps(step, T, kit) {
  const { assert } = T;

  step('W112 Ctrl+click on a name goes to where it is defined; pointing at it shows that line', async () => {
    await kit.open('nav/bill.js');
    const [x, y] = await kit.at(1, 17);
    T.wc.sendInputEvent({ type: 'mouseMove', x, y });
    T.wc.sendInputEvent({ type: 'mouseMove', x: x + 1, y });
    await T.until('the line on hover', `[...document.querySelectorAll('.monaco-hover')].some((e) => e.getClientRects().length && e.textContent.includes('function addTax(price)') && e.textContent.includes('nav/maths.js:61'))`, 8000);
    await T.shot('w112-definition-hover');
    await kit.ctrlClick(1, 17);
    await T.until('at the definition', `D.code?.getModel()?.uri.path === '/nav/maths.js' && D.code.getPosition().lineNumber === 61`, 10000);
  });

  step('W112 F12 in a file goes to the definition and never opens the developer tools; elsewhere it opens them only when ai_sloth runs from its source', async () => {
    const { app } = require('electron'), real = Object.getOwnPropertyDescriptor(T.wc, 'toggleDevTools');
    const packaged = (value) => Object.defineProperty(app, 'isPackaged', { value, configurable: true });
    let opened = 0;
    T.wc.toggleDevTools = () => { opened += 1; };
    const pressed = async () => { opened = 0; T.key('F12'); await T.sleep(300); return opened; };
    try {
      for (const installed of [false, true]) {
        packaged(installed);
        await kit.open('nav/bill.js');
        await T.js(`D.code.focus(); D.code.setPosition({ lineNumber: 1, column: 17 }); return 1`);
        assert.equal(await pressed(), 0, 'no developer tools from a file');
        await T.until('at the definition', `D.code?.getModel()?.uri.path === '/nav/maths.js' && D.code.getPosition().lineNumber === 61`, 10000);
        await T.js(`go('chat'); msg.focus(); return 1`);
        assert.equal(await pressed(), installed ? 0 : 1, installed ? 'none in the installed app' : 'from the source they open');
      }
    } finally {
      packaged(false);
      if (real) Object.defineProperty(T.wc, 'toggleDevTools', real); else delete T.wc.toggleDevTools;
    }
  });

  step('W112 a name defined in several places lists them; one that is defined nowhere says so', async () => {
    await kit.open('nav/bill.js');
    await kit.ctrlClick(2, 16);
    await T.until('both places', `${rowsOf('definitions')}.length === 2`, 8000);
    await T.sleep(300);
    await T.shot('w112-definitions');
    assert.deepEqual(await T.js(`return ${rowsOf('definitions')}`), ['nav/one.js:1function pair(a) { return a; }', 'nav/two.js:1function pair(b) { return b; }']);
    T.key('Down');
    T.key('Enter');
    await T.until('the second one', `D.code?.getModel()?.uri.path === '/nav/two.js'`, 10000);
    await kit.ctrlClick(1, 11);
    await T.until('on the definition itself: the other place', `D.code?.getModel()?.uri.path === '/nav/one.js'`, 10000);
    await kit.ctrlClick(1, 27);
    await T.until('it says nothing defines it', `document.querySelector('#status').title.includes('No place in this folder defines')`, 8000);
  });
}

function shortcutSteps(step, T, kit) {
  const { assert } = T;
  const button = (id) => `document.querySelector('[data-shortcut="${id}"]')`;
  const press = async (id, key, mods) => {
    await T.js(`${button(id)}.scrollIntoView({ block: 'center' }); ${button(id)}.focus(); ${button(id)}.click(); return 1`);
    await T.until('it waits for the keys', `${button(id)}.textContent.includes('Press the new keys')`);
    T.key(key, mods);
  };

  step('W112 Settings lists every shortcut; pressing new keys changes one everywhere, a taken one asks, and it can go back', async () => {
    await T.js(`Settings.open('shortcuts'); return 1`);
    await T.until('the page', `document.querySelector('#view-settings h1')?.textContent === 'Shortcuts'`, 10000);
    assert.equal(await T.js(`return document.querySelectorAll('[data-shortcut]').length === KEYS.length`), true);
    await T.shot('w112-shortcuts');
    try {
      await press('terminal', 'k', ['control', 'alt']);
      await T.until('changed', `${button('terminal')}.textContent.includes('ctrl+alt+k')`);
      assert.equal(await T.js(`return document.querySelector('#sb-terminal').getAttribute('aria-label')`), 'Show the terminal (ctrl+alt+k)');
      await press('sideBar', 'm', ['control', 'alt']);
      await T.until('the side bar\'s button says it', `document.querySelector('#side-toggle').getAttribute('aria-label') === 'Side bar (ctrl+alt+m)'`);
      await press('sideBar', 'c', ['control']);
      await T.until('copying keeps its keys', `document.querySelector('#status').title.includes('ctrl+c stays as it is')`);
      await press('sideBar', 'Escape');
      await T.until('Esc keeps it', `${button('sideBar')}.textContent.includes('ctrl+alt+m')`);
      await press('sideBar', 'j', ['control']);
      await T.until('taken: it asks', `!!document.querySelector('dialog[open]')?.textContent.includes('ctrl+j is taken')`);
      await T.shot('w112-shortcut-taken');
      await T.js(`[...document.querySelectorAll('dialog[open] button')].find((b) => b.textContent.trim() === 'Use it here').click(); return 1`);
      await T.until('moved', `${button('sideBar')}.textContent.includes('ctrl+j') && ${button('panel')}.textContent.includes('None')`);
      const side = await T.js('return S.layout.sideOpen');
      await kit.open('nav/one.js');
      await T.js('D.code.focus(); return 1');
      T.key('j', ['control']);
      await T.until('the new keys work, in the editor too', `S.layout.sideOpen === ${!side}`);
      await T.js(`if (!S.layout.sideOpen) toggleSide(); Settings.open('shortcuts'); return 1`);
      await T.until('the page again', `!!document.querySelector('[data-shortcut-reset="sideBar"]')`, 10000);
      await T.js(`document.querySelector('[data-shortcut-reset="sideBar"]').click(); return 1`);
      await T.until('back', `${button('sideBar')}.textContent.includes('ctrl+b') && !prefs.keys.sideBar`);
    } finally {
      await T.js(`document.querySelectorAll('[data-shortcut-reset]').forEach((b) => b.click()); return 1`);
      await T.until('all as they were', `!Object.keys(prefs.keys || {}).length`, 5000);
      await T.js(`closeTab('settings'); return 1`);
    }
  });
}

function findSteps(step, T, kit) {
  const { assert } = T;
  const W = '#file-body .fv-find', count = `document.querySelector('${W} [data-count]').textContent`, text = `D.code.getModel().getValue()`;
  const press = (label) => T.click(`${W} [aria-label^="${label}"]`), pressText = (label) => T.js(`[...document.querySelectorAll('${W} button')].find((b) => b.textContent === '${label}').click(); return 1`);
  const cutOff = () => T.js(`const w = document.querySelector('${W}').getBoundingClientRect(), e = D.code.getDomNode().getBoundingClientRect();
    return [...document.querySelectorAll('${W} :is(button, input)')].filter((x) => x.getClientRects().length).filter((x) => { const r = x.getBoundingClientRect(); return r.left < Math.max(w.left, e.left) || r.right > Math.min(w.right, e.right) || r.top < w.top || r.bottom > w.bottom + 1; }).map((x) => x.ariaLabel || x.textContent)`);
  const openFind = async (what) => {
    await T.js(`D.code.focus(); return 1`);
    T.key('F', ['control']);
    await T.until('the bar, the keyboard in it', `document.activeElement.matches('${W}.open input')`);
    await T.js(`document.activeElement.select(); return 1`);
    T.wc.insertText(what);
    await T.until('counted', `/ of /.test(${count})`);
  };

  step('W112 Ctrl+F in a file opens the app\'s own search bar in the colour of the Explorer, never the editor\'s, and nothing is cut off', async () => {
    await kit.open('nav/maths.js');
    await openFind('row1');
    await T.sleep(300);
    await T.shot('w112-find');
    assert.equal(await T.js(`return document.querySelectorAll('.find-widget').length`), 0, 'the editor\'s own box is never made');
    assert.deepEqual(await T.js(`return [getComputedStyle(document.activeElement).caretColor, getComputedStyle(document.activeElement.parentElement).outlineColor].map((c) => c === getComputedStyle(document.querySelector('${W} .text-primary')).color)`), [true, true], 'one colour');
    await press('Replace');
    await T.until('the second bar', `document.activeElement.getAttribute('aria-label') === 'Replace with'`);
    await T.sleep(300);
    await T.shot('w112-find-replace');
    for (const width of [0, 420, 320]) {
      if (width) await T.js(`const l = D.code.getLayoutInfo(); D.code.layout({ width: ${width}, height: l.height }); return 1`);
      await T.sleep(300);
      if (width) await T.shot(`w112-find-${width}`);
      assert.deepEqual(await cutOff(), [], `nothing cut off in an editor ${width || 'as wide as it was'}`);
      assert.ok(await T.js(`return document.querySelector('${W} input').offsetWidth`) >= 100, 'room to type');
      assert.ok(await T.js(`return document.querySelector('${W}').getBoundingClientRect().bottom <= D.code.getDomNode().getBoundingClientRect().top + D.code.getTopForLineNumber(1) - D.code.getScrollTop()`), 'line 1 is not under the bar');
    }
    await T.js(`D.code.layout(); return 1`);
    T.key('Escape');
    await T.until('Esc closes it, the keyboard back in the file', `!document.querySelector('${W}').getClientRects().length && D.code.hasTextFocus()`);
  });

  step('W112 Replace changes one match, All the rest, Undo brings them back; a file that can only be read has no Replace', async () => {
    const before = await T.js(`return ${text}`), n = before.split('row1').length - 1;
    await openFind('row1');
    await press('Replace');
    await T.until('the second bar', `document.activeElement.getAttribute('aria-label') === 'Replace with'`);
    T.wc.insertText('line');
    await T.sleep(100);
    await pressText('Replace');
    await T.until('one replaced', `${text}.split('line').length - 1 === ${before.split('line').length}`);
    if (n > 1) await pressText('All');
    await T.until('all replaced', `!${text}.includes('row1') && ${count} === 'No results'`);
    await T.js(`D.code.focus(); D.code.trigger('test', 'undo'); ${n > 1 ? `D.code.trigger('test', 'undo');` : ''} return 1`);
    assert.equal(await T.js(`return ${text}`), before, 'undone');
    await T.js(`D.code.updateOptions({ readOnly: true }); return 1`);
    assert.deepEqual(await T.js(`return ['[aria-label="Replace"]', '[aria-label="Replace with"]'].map((s) => document.querySelector('${W} ' + s).getClientRects().length)`), [0, 0], 'no Replace in a read only file');
    await T.js(`D.code.updateOptions({ readOnly: false }); return 1`);
    await press('Close');
  });

  step('W112 Find in selection counts only the selected lines', async () => {
    await openFind('r');
    const all = Number((await T.js(`return ${count}`)).split(' of ')[1]);
    await T.js(`D.code.setSelection({ startLineNumber: 1, startColumn: 1, endLineNumber: 2, endColumn: 1 }); return 1`);
    await press('Find only in the selected lines');
    await T.until('fewer', `Number(${count}.split(' of ')[1]) < ${all}`);
    await T.js(`D.code.focus(); return 1`);
    await press('Close');
    await T.until('closed', `!document.querySelector('${W}').getClientRects().length`);
  });
}

module.exports = (step, T) => {
  const kit = editingKit(T);
  openingSteps(step, T, kit);
  savingSteps(step, T, kit);
  historySteps(step, T, kit);
  definitionSteps(step, T, kit);
  shortcutSteps(step, T, kit);
  findSteps(step, T, kit);

  step('W112 the files of these checks are taken away again', async () => {
    await T.closeAllTabs();
    kit.git('Ada', 'rm', '-rqf', 'nav');
    kit.git('Ada', 'commit', '-qm', 'Take the bill away');
  });
};
