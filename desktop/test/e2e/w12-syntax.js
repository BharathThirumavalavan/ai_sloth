// W12: syntax errors shown as VS Code shows them. A file opened from the Files tree gets a red wavy underline on the line
// of its error, the message on hover and a mark beside the scroll bar; a file without an error gets none.
module.exports = (step, T) => {
  const { assert, fs, path } = T;
  const FILES = {
    'w12-broken.js': 'const list = [1, 2, 3;\nconsole.log(list);\n',
    'w12-trailing.json': '{\n  "name": "w12",\n  "tags": ["a", "b"],\n}\n',
    'w12-bad.py': 'def greet(name):\n    if name:\n        return name\n      return "nobody"\n',
    'w12-bad.yaml': 'service: reminders\nports:\n  - 80\n bad: 1\n',
    'w12-unclosed.sh': '#!/bin/bash\nif [ -n "$1" ]; then\n  echo "$1"\n',
    'w12-ok.js': 'export function greet(name) {\n  return \'hi \' + name;\n}\n',
    'w12-ok.py': 'def greet(name):\n    return "hi " + name\n',
  };
  const open = async (name) => {
    await T.js(`dispatchEvent(new Event('focus'))`);
    await T.until(`${name} is listed`, `!!document.querySelector('#grp-files .ft-file[data-path="${name}"]')`);
    await T.click(`#grp-files .ft-file[data-path="${name}"]`);
    await T.until(`${name} in the editor`, `D.code?.getModel()?.uri.path === '/${name}' && !document.querySelector('#view-file').hidden`, 10000);
  };
  const marks = () => T.js(`return monaco.editor.getModelMarkers({ resource: D.code.getModel().uri }).map((m) => [m.startLineNumber, m.severity === monaco.MarkerSeverity.Error, m.message])`);
  // the red wavy lines drawn on the editor's screen, by the line they are on
  const squiggles = () => T.js(`const ed = D.code, top = ed.getDomNode().getBoundingClientRect().top, n = ed.getModel().getLineCount(), at = [];
    for (const s of document.querySelectorAll('#file-body .squiggly-error')) {
      const r = s.getBoundingClientRect();
      if (r.width <= 0) continue;
      for (let l = 1; l <= n; l++) if (Math.abs(top + ed.getScrolledVisiblePosition({ lineNumber: l, column: 1 }).top - r.top) <= 2) at.push([l, getComputedStyle(s).backgroundImage.includes('e08a7a')]);
    }
    return at`);
  const markedAt = async (name, line, message) => {
    await open(name);
    await T.until(`${name}: an error on line ${line}`, async () => { const m = await marks(); return m.length === 1 && m[0][0] === line; }, 10000);
    const [[, error, said]] = await marks();
    assert.equal(error, true, `${name}: an error, not a warning`);
    assert.match(said, message, `${name}: what the error says`);
    await T.until(`${name}: the wavy line drawn on line ${line}`, async () => JSON.stringify(await squiggles()) === JSON.stringify([[line, true]]));
  };
  const hover = async () => {
    const [x, y] = await T.js(`const r = document.querySelector('#file-body .squiggly-error').getBoundingClientRect(); return [Math.round(r.left + Math.min(r.width / 2, 12)), Math.round(r.top + r.height / 2)]`);
    T.wc.sendInputEvent({ type: 'mouseMove', x: x - 30, y });
    T.wc.sendInputEvent({ type: 'mouseMove', x, y });
    const [[, , said]] = await marks();
    await T.until('the message shows on hover', `[...document.querySelectorAll('.monaco-hover')].some((h) => h.offsetParent && !h.classList.contains('hidden') && h.textContent.includes(${JSON.stringify(said)}))`, 5000);
  };
  const closeAll = async () => {  // every tab but the chat's
    const TABS = '.doc-tab:not([data-tab-kind="chat"])';
    for (let n = await T.js(`return document.querySelectorAll('${TABS}').length`); n > 0; n--) {
      await T.js(`const ask = window.confirm; window.confirm = () => true; document.querySelector('${TABS} [data-part=close]').click(); window.confirm = ask`);
      await T.until('one tab fewer', `document.querySelectorAll('${TABS}').length === ${n - 1}`);
    }
  };

  step('w12 a syntax error shows as VS Code shows it: a red wavy line on its line (.js, .json, .py, .yaml, .sh), the message on hover, none on a file without one; fixed, it goes after the pause', async () => {
    for (const [name, text] of Object.entries(FILES)) fs.writeFileSync(path.join(T.fx.repo, name), text);
    const [w, h] = T.win.getContentSize();
    try {
      await T.openTab('code');
      await closeAll();
      await markedAt('w12-broken.js', 1, /^Unexpected token ';'$/);
      for (const [sw, sh] of [[1600, 1000], [1100, 800]]) { await T.size(sw, sh); await T.shot(`w12-js-error-${sw}`); }
      await T.size(w, h);
      await markedAt('w12-trailing.json', 3, /trailing comma/i);
      const yamlSkipped = await T.js(`return (await sloth.checkSyntax('yaml', 'a: 1\\n')).skipped || null`);
      if (yamlSkipped) assert.equal(yamlSkipped, 'YAML is not checked: the app\'s python has no PyYAML.');
      else await markedAt('w12-bad.yaml', 4, /expected <block end>/);
      await markedAt('w12-unclosed.sh', 2, /unexpected end of file/);
      await markedAt('w12-bad.py', 4, /^unindent does not match any outer indentation level$/);
      for (const [sw, sh] of [[1600, 1000], [1100, 800]]) {
        await T.size(sw, sh);
        await T.until('the wavy line still drawn', async () => (await squiggles()).length === 1);
        await hover();
        await T.shot(`w12-py-error-${sw}`);
      }
      await T.size(w, h);
      // fixed in the editor: the error goes once typing pauses; undone, it comes back
      await T.js(`const m = D.code.getModel(); m.pushEditOperations([], [{ range: new monaco.Range(4, 1, 4, 7), text: '    ' }], () => null)`);
      await T.until('fixed: no error, no wavy line', async () => (await marks()).length === 0 && (await squiggles()).length === 0, 5000);
      await T.js(`D.code.getModel().undo()`);
      await T.until('undone: the error is back', async () => JSON.stringify((await marks()).map((m) => m[0])) === '[4]', 5000);
      for (const name of ['w12-ok.js', 'w12-ok.py']) {
        await open(name);
        assert.deepEqual(await T.js(`return (await sloth.checkSyntax(D.code.getModel().getLanguageId(), D.code.getModel().getValue())).markers`), [], `${name}: the check finds nothing`);
        await T.sleep(1000);
        assert.deepEqual([await marks(), await squiggles()], [[], []], `${name}: no error and no wavy line`);
      }
      assert.deepEqual(await T.js(`return ['file:///w12-bad.py', 'file:///w12-ok.py'].map((u) => Editor.problems(u))`), [{ errors: 1, warnings: 0 }, { errors: 0, warnings: 0 }], 'the counts the next parts of the window read');
      await closeAll();
    } finally {
      await T.size(w, h);
      for (const name of Object.keys(FILES)) fs.rmSync(path.join(T.fx.repo, name), { force: true });
    }
  });
};
