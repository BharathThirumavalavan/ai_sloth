// W5 and W12 (the window half): a file or a change has no header row, as in VS Code. Its path is the breadcrumbs, its
// facts the status bar's right, its actions float on the page, "Add to notepad" the editor's right-click menu.
// Syntax errors show as VS Code shows them: the tab and the Files row in red with the count, the count on the status
// bar's left, and the Problems tab of the panel; a click on a problem puts the cursor on its line.
const { execFileSync } = require('node:child_process');

module.exports = (step, T) => {
  const { fx, assert, fs, path } = T;
  const git = (...a) => execFileSync('git', ['-C', fx.repo, '-c', 'user.name=test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8' });
  const GROUP = '.egroup.focus';
  const shots = async (name) => {
    const [w, h] = T.win.getContentSize();
    for (const [sw, sh] of [[1600, 1000], [1100, 800]]) { await T.size(sw, sh); await T.shot(`${name}-${sw}`); }
    await T.size(w, h);
  };
  const actions = () => T.js(`return [...document.querySelectorAll('${GROUP} [data-action]')].map((b) => [b.dataset.action, b.dataset.tip, b.textContent, b.disabled])`);
  const crumbs = () => T.js(`return [...document.querySelectorAll('${GROUP} .crumbs .crumb')].map((c) => c.textContent)`);
  const facts = () => T.js(`const e = document.querySelector('#sb-file-facts'); return e && [e.parentElement.id, e.textContent]`);
  const openFile = async (file) => {
    await T.js(`dispatchEvent(new Event('focus'))`);
    const folder = file.includes('/') && file.slice(0, file.lastIndexOf('/'));
    if (folder) {
      await T.until(`${folder} listed`, `!!document.querySelector('#grp-files .ft-dir[data-path="${folder}"]')`);
      if (await T.js(`return document.querySelector('#grp-files .ft-dir[data-path="${folder}"]').getAttribute('aria-expanded') === 'false'`)) await T.click(`#grp-files .ft-dir[data-path="${folder}"]`);
    }
    await T.until(`${file} listed`, `!!document.querySelector('#grp-files .ft-file[data-path="${file}"]')`);
    await T.click(`#grp-files .ft-file[data-path="${file}"]`);
  };
  // every tab but the chat closed by its ×; a file with edits not saved is let go (window.confirm blocks a hidden window)
  const OPEN = `document.querySelectorAll('.doc-tab:not([data-tab-kind="chat"])').length`;
  const closeAll = async () => {
    for (let n = await T.js(`return ${OPEN}`); n > 0; n--) {
      await T.js(`const ask = window.confirm; window.confirm = () => true; document.querySelector('.doc-tab:not([data-tab-kind="chat"]) [data-part=close]').click(); window.confirm = ask`);
      await T.until('one tab fewer', `${OPEN} === ${n - 1}`);
    }
  };
  const inEditor = (file) => T.until(`${file} in the editor`, `D.code?.getModel()?.uri.path === '/${file}' && !!document.querySelector('#view-file .code-host')?.getClientRects().length`, 10000);

  step('W5 a file has no header row: its path is the breadcrumbs, its size and lines the status bar\'s right, preview or source one title icon, "Add to notepad" in the editor\'s right-click menu; a change\'s view switch and Submit review are title actions', async () => {
    const js = 'export function greet(name) {\n  return \'hi \' + name;\n}\n';
    fs.mkdirSync(path.join(fx.repo, 'w05dir'), { recursive: true });
    fs.writeFileSync(path.join(fx.repo, 'w05dir', 'greet.js'), js);
    fs.writeFileSync(path.join(fx.repo, 'w05-guide.md'), '# Guide\n\nRun **it** twice.\n');
    await T.size(1600, 1000);
    await T.openTab('code');
    await closeAll();
    await openFile('w05dir/greet.js');
    await inEditor('w05dir/greet.js');
    assert.equal(await T.js(`return [...document.querySelectorAll('${GROUP} .group-body .fv-head, ${GROUP} .group-body .view-head')].filter((e) => e.getClientRects().length).length`), 0, 'no header row over the file');
    assert.deepEqual(await crumbs(), ['w05dir', 'greet.js'], 'its path is the breadcrumbs');
    assert.deepEqual(await T.js(`const t = document.querySelector('${GROUP} .doc-tab[data-key="file:w05dir/greet.js"]'), x = t.querySelector('[data-part=close]');
      return [t.firstElementChild.getAttribute('src'), t.textContent, getComputedStyle(x).display !== 'none' && getComputedStyle(x).opacity]`), ['icons/javascript.svg', 'greet.jsclose', '1'],
    'its tab: the file\'s picture and name, no type chip, and its × shown');
    assert.deepEqual(await facts(), ['statusbar', `${Buffer.byteLength(js)} B · 3 lines`], 'size and lines at the status bar\'s right');
    assert.deepEqual((await actions()).map((a) => a[0]), ['split', 'tabs', 'new-terminal'], 'a file that is not markdown: Split and the tab list only (no find, copy or New file)');
    // the editor 14px on a 20px line (a step above VS Code's 13px, as the main screen window's text), line numbers in --faint (the cursor's line brighter), the minimap as blocks with its slider on hover
    assert.deepEqual(await T.js(`const o = monaco.editor.EditorOption, m = D.code.getOption(o.minimap); return [D.code.getOption(o.fontSize), D.code.getOption(o.lineHeight), m.enabled, m.renderCharacters, m.showSlider, getComputedStyle(document.querySelector('#view-file .line-numbers:not(.active-line-number)')).color]`),
      [14, 20, true, false, 'mouseover', 'rgb(138, 146, 149)']);
    assert.equal(await T.js(`return !!document.querySelector('#view-file .minimap')?.getClientRects().length`), true, 'the minimap shows');
    await shots('w05-file');
    // "Add to notepad": a right click on the selected words, as on any editor's selection
    const before = fx.rows('notepad.jsonl').length;
    await T.js(`D.code.focus(); D.code.setSelection(new monaco.Range(2, 3, 2, 24))`);
    const [x, y] = await T.js(`const p = D.code.getScrolledVisiblePosition({ lineNumber: 2, column: 8 }), r = D.code.getDomNode().getBoundingClientRect(); return [Math.round(r.left + p.left), Math.round(r.top + p.top + 8)]`);
    T.wc.sendInputEvent({ type: 'mouseDown', button: 'right', x, y, clickCount: 1 });
    T.wc.sendInputEvent({ type: 'mouseUp', button: 'right', x, y, clickCount: 1 });
    // Monaco draws its menu inside a shadow root
    const item = `[document, ...[...document.querySelectorAll('*')].map((e) => e.shadowRoot).filter(Boolean)].flatMap((r) => [...r.querySelectorAll('.monaco-menu .action-label')]).find((a) => a.textContent === 'Add to notepad')`;
    await T.until('the editor\'s menu offers Add to notepad', `!!${item}`, 5000);
    // its pick runs the editor's action of that name (a click inside Monaco's menu does not reach it in a hidden window)
    T.key('Escape');
    await T.js(`D.code.focus(); return D.code.getAction('sloth.pad').run()`);
    await T.until('added to the notepad', `document.querySelector('#status').textContent === '✓ Added to the notepad.'`, 5000);
    assert.equal(fx.rows('notepad.jsonl').length, before + 1);
    assert.deepEqual((({ title, text }) => [title, text])(fx.rows('notepad.jsonl').at(-1)), ['From greet.js', '```\nreturn \'hi \' + name;\n```']);
    // another tab shows: the file's facts leave the status bar
    await T.click('.egroup [data-key="chat"]');
    await T.until('the chat shows: no file facts', `document.querySelector('#sb-file-facts').textContent === ''`);
    // a markdown file: its preview, then its source and back by one floating toggle, its icon the view shown
    await openFile('w05-guide.md');
    await T.until('the preview', `document.querySelector('#view-file .fv-md strong')?.textContent === 'it'`);
    assert.deepEqual((await actions()).find((a) => a[0] === 'md-view'), ['md-view', 'Preview: click for the source', 'visibility', false]);
    await T.click(`${GROUP} [data-action="md-view"]`);
    await inEditor('w05-guide.md');
    assert.deepEqual((await actions()).filter((a) => a[0] === 'md-view').map((a) => a.slice(1, 3)), [['Source: click for the preview', 'code']], 'on the source, the same toggle opens the preview');
    await T.click(`${GROUP} [data-action="md-view"]`);
    await T.until('the preview again', `!!document.querySelector('#view-file .fv-md strong') && !document.querySelector('#view-file .code-host')?.getClientRects().length`);
    // a change: the path is the breadcrumbs, the count the status bar's, the view switch and Submit review title actions
    git('add', 'w05dir/greet.js');
    git('commit', '-q', '-m', 'add greet');
    fs.writeFileSync(path.join(fx.repo, 'w05dir', 'greet.js'), js.replace("'hi '", "'hello '"));
    await T.openTab('scm');
    await T.until('the change listed', `!!document.querySelector('#grp-changes .scm-file[data-path="w05dir/greet.js"]')`, 10000);
    await T.click('#grp-changes .scm-file[data-path="w05dir/greet.js"]');
    await T.until('the change in the diff editor', `!!document.querySelector('#diff-body .monaco-diff-editor')?.getClientRects().length && D.diff?.getLineChanges()?.length === 1`, 15000);
    assert.equal(await T.js(`return !!document.querySelector('#view-diff > .view-head')?.getClientRects().length`), false, 'no header row over the change');
    await T.until('the tints drawn', `['.line-insert', '.line-delete', '.gutter-insert', '.gutter-delete'].every((s) => document.querySelector('#diff-body ' + s))`, 5000);
    assert.deepEqual(await T.js(`const bg = (s) => getComputedStyle(document.querySelector('#diff-body ' + s)).backgroundColor, mark = (s) => getComputedStyle(document.querySelector('#diff-body ' + s)).boxShadow;
      return [bg('.line-insert'), bg('.line-delete'), mark('.gutter-insert'), mark('.gutter-delete'), D.diff.getModifiedEditor().getOption(monaco.editor.EditorOption.occurrencesHighlight)]`),
    ['rgba(34, 79, 55, 0.4)', 'rgba(106, 56, 63, 0.4)', 'rgb(82, 223, 154) 2px 0px 0px 0px inset', 'rgb(255, 178, 187) 2px 0px 0px 0px inset', 'off'],
    'a soft success or fail tint with a thin gutter mark; no box round every copy of the word under the cursor');
    assert.deepEqual(await crumbs(), ['w05dir', 'greet.js']);
    assert.deepEqual(await facts(), ['statusbar', '+1 −1']);
    const split = await T.js(`return prefs.split`);
    assert.deepEqual((await actions()).map((a) => a.slice(0, 3)), [['split', 'Split Right (ctrl+\\)', ''], ['tabs', 'Show the open tabs', ''], ['new-terminal', 'New terminal', ''], ['diff-review', 'Review: click to comment on lines', 'rate_review'],
      split ? ['diff-view', 'Side by side: click for one column', 'vertical_split'] : ['diff-view', 'One column: click for side by side', 'view_agenda']], 'no Submit review with no comment');
    await T.click(`${GROUP} [data-action="diff-view"]`);
    await T.until('the view switched', `document.querySelector('#diff-body .monaco-diff-editor').classList.contains('side-by-side') === ${!split} && document.querySelector('${GROUP} [data-action="diff-view"] .icon').textContent === '${split ? 'view_agenda' : 'vertical_split'}'`);
    await shots('w05-diff');
    await T.click(`${GROUP} [data-action="diff-view"]`);
    await T.until('switched back', `document.querySelector('#diff-body .monaco-diff-editor').classList.contains('side-by-side') === ${split}`);
    await T.openTab('code');
    await closeAll();
    git('rm', '-q', '-r', '--cached', 'w05dir');
    git('commit', '-q', '-m', 'drop greet');
    fs.rmSync(path.join(fx.repo, 'w05dir'), { recursive: true });
    fs.rmSync(path.join(fx.repo, 'w05-guide.md'));
  });

  step('W12 problems as VS Code shows them: a .js with an error has its tab and Files row in red with "1", "1 error" on the status bar, a row in the Problems tab that puts the cursor on its line; fixed, all four clear', async () => {
    const name = 'w12-problem.js';
    fs.writeFileSync(path.join(fx.repo, name), 'const a = 1;\nconst list = [1, 2, 3;\nconsole.log(list, a);\n');
    await T.openTab('code');
    await closeAll();
    await openFile(name);
    await inEditor(name);
    const tab = `document.querySelector('${GROUP} .doc-tab[data-key="file:${name}"]')`, row = `document.querySelector('#grp-files .ft-file[data-path="${name}"]')`;
    await T.until('the tab in red with its count', `${tab}.classList.contains('has-errors') && ${tab}.querySelector('[data-part=note]')?.textContent === '1'`, 10000);
    const red = 'rgb(224, 138, 122)';
    assert.deepEqual(await T.js(`return [getComputedStyle(${tab}.querySelector('[data-part=label]')).color, getComputedStyle(${tab}.querySelector('[data-part=note]')).color]`), [red, red]);
    await T.until('the Files row in red with its count', `${row}.classList.contains('ft-problem') && ${row}.querySelector('.ft-count').textContent === '1'`);
    assert.equal(await T.js(`return getComputedStyle(${row}.querySelector('.ft-name')).color`), red);
    assert.deepEqual(await T.js(`const e = document.querySelector('#sb-problems'); return e && [e.parentElement.id, e.textContent, e.localName]`), ['statusbar', 'cancel1 error', 'button'], 'the count at the status bar\'s right end');
    await T.click('#sb-problems');
    await T.until('the Problems tab of the panel lists it', `Panel.shown() === 'problems' && document.querySelectorAll('.panel-view[data-panel="problems"] .pr-row').length === 1`);
    assert.match(await T.text('.panel-view[data-panel="problems"] .pr-row'), new RegExp(`^.+${name.replace('.', '\\.')} \\[Ln 2, Col \\d+\\]$`));
    assert.equal(await T.js(`return document.querySelector('.panel-view[data-panel="problems"] .pr-row').classList.contains('error')`), true);
    await shots('w12-problems');
    await T.js(`D.code.setPosition({ lineNumber: 3, column: 1 })`);
    await T.click('.panel-view[data-panel="problems"] .pr-row');
    await T.until('the cursor on the problem\'s line', `D.code.getModel()?.uri.path === '/${name}' && D.code.getPosition().lineNumber === 2`);
    // fixed in the editor: the tab, the row, the status bar count and the Problems tab all clear once typing pauses
    await T.js(`const m = D.code.getModel(); m.pushEditOperations([], [{ range: new monaco.Range(2, 1, 2, m.getLineMaxColumn(2)), text: 'const list = [1, 2, 3];' }], () => null)`);
    await T.until('all four clear', `!${tab}.classList.contains('has-errors') && !${tab}.querySelector('[data-part=note]') && !${row}.classList.contains('ft-problem') && !document.querySelector('#sb-problems')
      && !document.querySelector('.panel-view[data-panel="problems"] .pr-row') && document.querySelector('.panel-view[data-panel="problems"] .empty')?.textContent === 'No problems in the open files.'`, 5000);
    await T.js(`D.code.getModel().undo()`);
    await T.until('undone: back', `document.querySelector('#sb-problems')?.textContent === 'cancel1 error'`, 5000);
    await T.js(`D.code.getModel().redo()`);
    await T.until('redone: gone', `!document.querySelector('#sb-problems')`, 5000);
    await T.js(`Panel.toggle(false)`);
    await closeAll();
    fs.rmSync(path.join(fx.repo, name));
  });
};
