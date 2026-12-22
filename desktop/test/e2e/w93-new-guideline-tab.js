module.exports = (step, T) => {
  const { assert, fs, path, fx } = T;
  const NP = path.join(fx.root, 'notepads'), NAMES = ['W93 one', 'W93 two'], MADE = path.join(NP, 'W93 made.md');
  const row = (name) => `#grp-notepads [data-id="global:${name}.md"]`;
  const heading = `[...document.querySelectorAll('#pad-body .pad-text h4')].find((e) => e.offsetParent)?.textContent`;
  const form = `!!document.querySelector('#pad-box').offsetParent`, TAB = '.doc-tab[data-key="note-new"]';
  const asks = `[...document.querySelectorAll('dialog[open]')].some((d) => d.textContent.includes('Save changes to New guideline?'))`;
  const answer = (label) => T.js(`[...document.querySelectorAll('dialog[open] button')].find((b) => b.textContent.trim() === ${JSON.stringify(label)}).click(); return 1`);
  const type = (name, text) => T.js(`const t = document.querySelector('#pad-new-title'); t.value = ${JSON.stringify(name)}; t.dispatchEvent(new Event('input', { bubbles: true })); ${T.writer('#pad-new-text')}.setValue(${JSON.stringify(text)}); return 1`);
  const typed = () => T.js(`return [document.querySelector('#pad-new-title').value, ${T.writer('#pad-new-text')}.getValue()]`);
  const editor = () => T.until('the text editor', `!!document.querySelector('#pad-new-text .monaco-editor .view-lines')`, 10000);

  step('W93 with a new guideline open the other guidelines still show, and its text is there on coming back', async () => {
    fs.mkdirSync(NP, { recursive: true });
    for (const n of NAMES) fs.writeFileSync(path.join(NP, `${n}.md`), `# ${n} heading\n\nWords.\n`);
    await T.openTab('rules');
    await T.js(`await refreshGlobals(); return 1`);
    await T.until('both guidelines listed', NAMES.map((n) => `!!document.querySelector('${row(n)}')`).join(' && '), 10000);
    await T.click('#notepad-add');
    await T.until('the form, its name field ready', `${form} && document.activeElement.id === 'pad-new-title'`);
    await editor();
    await type('W93 made', '# Half written');
    await T.until('its tab is marked unsaved', `document.querySelector('${TAB}').classList.contains('dirty')`, 5000);
    for (const n of NAMES) {
      await T.click(row(n));
      await T.until(`${n} shows, not the form`, `${heading} === '${n} heading' && !${form}`, 10000);
    }
    await T.shot('w93-other-guideline');
    await T.click('#notepad-add');
    await T.until('+ returns to the open form', form);
    assert.deepEqual(await typed(), ['W93 made', '# Half written']);
    assert.equal(await T.js(`return document.querySelectorAll('${TAB}').length`), 1, 'one form tab');
    await T.shot('w93-form-back');
  });

  step('W93 closing the form asks when something is typed: Cancel keeps it, Save makes the guideline; an empty form just closes', async () => {
    try {
      await T.js(`Tabs.close('note-new'); return 1`);
      await T.until('asks first', asks);
      await answer('Cancel');
      await T.until('still there', `!${asks} && ${form}`);
      assert.deepEqual(await typed(), ['W93 made', '# Half written']);
      await T.js(`Tabs.close('note-new'); return 1`);
      await T.until('asks again', asks);
      await answer('Save');
      await T.until('made and opened, the form gone', `${heading} === 'Half written' && !document.querySelector('${TAB}')`, 10000);
      assert.equal(fs.readFileSync(MADE, 'utf8'), '# Half written');
      await T.click('#notepad-add');
      await editor();
      assert.deepEqual(await typed(), ['', ''], 'a fresh form');
      await T.js(`Tabs.close('note-new'); return 1`);
      await T.until('closed without asking', `!document.querySelector('${TAB}') && !document.querySelector('dialog[open]')`);
    } finally {
      for (const n of [...NAMES, 'W93 made']) fs.rmSync(path.join(NP, `${n}.md`), { force: true });
      await T.js(`await refreshGlobals(); return 1`).catch(() => {});
    }
  });
};
