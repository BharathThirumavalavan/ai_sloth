module.exports = (step, T) => {
  const { assert, fx, fs, path } = T;
  const G = '.egroup.focus', ACT = (id) => `${G} :is([data-action="${id}"], [data-act="${id}"])`;
  const asked = () => T.js(`const d = document.querySelector('dialog[open]'); return [d.querySelector('h2').textContent, d.panel.children.length === 3 ? d.panel.children[1].textContent : null,
    [...d.querySelectorAll('button')].map((b) => b.textContent + ':' + b.dataset.variant)]`);
  const press = (label) => T.js(`[...document.querySelectorAll('dialog[open] button')].find((b) => b.textContent === ${JSON.stringify(label)}).click(); return 1`);
  const whole = () => T.js(`const d = document.querySelector('dialog[open]'), p = d.panel.getBoundingClientRect();
    return [...d.querySelectorAll('button')].every((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.left >= p.left && r.right <= p.right && r.top >= p.top && r.bottom <= p.bottom && b.scrollWidth <= b.clientWidth; })`);
  const closed = (what, also) => T.until(what, `!document.querySelector('dialog[open]') && ${also}`, 8000);

  step('W63 Skills: Remove asks in a dialog; Cancel keeps it, the red yes removes it', async () => {
    const dir = path.join(fx.root, 'skills', 'aisloth', 'skills', 'w63-skill'), prev = path.join(fx.root, 'skills', '.prev', 'aisloth', 'w63-skill');
    const full = 'aisloth:w63-skill', key = `skill:${full}`;
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'SKILL.md'), '---\nname: w63-skill\ndescription: A skill to remove.\n---\n# W63\n');
    try {
      await T.js(`await refreshSkills(); Tabs.open({ kind: 'skill', key: ${JSON.stringify(key)}, full: ${JSON.stringify(full)} }); return 1`);
      await T.until('the skill', `!!document.querySelector('${ACT('skill-edit')}:not([disabled])')`, 10000);
      await T.click(ACT('skill-edit'));
      await T.until('editing', `!!document.querySelector('${ACT('skill-more')}')`);
      const remove = async () => {
        await T.click(ACT('skill-more'));
        await T.until('the ⋮ menu offers Remove', `!!document.querySelector('[role=menu][aria-label="More actions"] [data-value="skill-remove"]')`);
        await T.click('[role=menu][aria-label="More actions"] [data-value="skill-remove"]');
        await T.until('it asks in a dialog', `document.querySelector('dialog[open] h2')?.textContent === 'Remove ${full}?'`);
      };
      await remove();
      assert.deepEqual(await asked(), [`Remove ${full}?`, null, ['Cancel:text', 'Yes, remove:error']]);
      assert.equal(await whole(), true, 'both buttons whole inside the dialog');
      await T.shot('w63-skill-remove-asks');
      await press('Cancel');
      await closed('Cancel keeps it, still editing', `!!document.querySelector('${ACT('skill-save')}')`);
      assert.equal(fs.existsSync(path.join(dir, 'SKILL.md')), true, 'nothing removed before the yes');
      await remove();
      await press('Yes, remove');
      await closed('removed: its tab is gone', `!document.querySelector('.doc-tab[data-key="${key}"]')`);
      assert.deepEqual([fs.existsSync(dir), fs.existsSync(path.join(prev, 'SKILL.md'))], [false, true], 'moved to .prev');
    } finally {
      for (const d of [dir, prev]) fs.rmSync(d, { recursive: true, force: true });
      await T.js(`if (Layout.groupOf(S.layout, ${JSON.stringify(key)})) Tabs.close(${JSON.stringify(key)}); await refreshSkills(); go('chat'); return 1`);
    }
  });
};
