const assert = require('node:assert/strict');

module.exports = (step, T) => {
  const inside = async (sel, box = '#side') => {
    const [b, s] = await T.boxes([sel, box]);
    assert.ok(b && b[4] > 0 && b[6] > 0, `${sel} is on screen`);
    assert.ok(b[0] >= s[0] && b[2] <= s[2] && b[1] >= s[1] && b[3] <= s[3], `${sel} sits inside ${box}: [${b}] vs [${s}]`);
  };
  const BARS = [['chat', '[data-group="chats"] .side-title [role=toolbar]', ['chat-board', 'chat-new']],
    ['code', '#side-head [role=toolbar][data-part="code"]', ['files-add', 'files-folder', 'files-more']],
    ['search', '#side-head [role=toolbar][data-part="search"]', []],
    ['notes', '#side-head [role=toolbar][data-part="notes"]', ['context-new']],
    ['rules', '[data-group="notepads"] .side-title [role=toolbar]', ['notepad-add']],
    ['skills', '#side-head [role=toolbar][data-part="skills"]', ['skills-import-open']]];
  const menuOf = (label) => `[role=menu][aria-label="${label}"]:not([inert])`;
  const openMenu = async (button, label) => { await T.click(button); await T.until(`${label} opens`, `!!document.querySelector('${menuOf(label)}')`); };
  const shutMenu = async (label) => { T.key('Escape'); await T.until(`${label} shuts`, `!document.querySelector('${menuOf(label)}')`); };

  step('W80 every side bar\'s buttons sit in one toolbar pill in its title row, on screen at every width; nothing sits at the foot', async () => {
    for (const [w, side] of [[1400, 280], [1400, 200], [1000, 280], [1000, 200]]) {
      await T.size(w, w === 1000 ? 700 : 900);
      await T.js(`setLayout({ ...S.layout, sideWidth: ${side} })`);
      for (const [part, bar, ids] of BARS) {
        await T.openTab(part);
        await inside(bar);
        for (const id of ids) await inside(`#${id}`, bar);
        assert.deepEqual(await T.js(`const s = document.querySelector('#side').getBoundingClientRect(), b = document.querySelector(${JSON.stringify(bar)}).getBoundingClientRect();
          const shown = [...document.querySelectorAll('#side [role=toolbar]')].filter((t) => t.getClientRects().length);
          const last = [...document.querySelector('#side').children].filter((c) => c.getClientRects().length).at(-1);
          return [Math.round(b.height), b.bottom - s.top <= 46, shown.length, last.id, document.querySelectorAll('#side-foot, .foot-block, #side [data-variant="fab"]').length]`),
        [36, true, 1, 'side-scroll', 0], `${w} px, side bar ${side}, ${part}: one 36 px pill in the title row; the list is the side bar's last part`);
      }
    }
    await T.size(1400, 900);
    await T.js(`setLayout({ ...S.layout, sideWidth: 280 })`);
    for (const [part, name] of [['chat', 'chat'], ['search', 'search'], ['rules', 'rules']]) { await T.openTab(part); await T.sleep(500); await T.shot(`top-${name}`); }
    await T.openTab('code');
    await openMenu('#files-more', 'More actions');
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('${menuOf('More actions')} [role=menuitem]')].map((r) => r.dataset.value)`), ['refresh', 'collapse'], 'Explorer\'s ⋮ holds Refresh and Collapse All');
    await T.shot('top-files-more');
    await shutMenu('More actions');
    await T.openTab('notes');
    await openMenu('#context-new', 'New in Context');
    for (const v of ['doc', 'secret', 'word']) await inside(`${menuOf('New in Context')} [data-value="${v}"]`, 'body');
    await T.shot('top-context-new');
    await shutMenu('New in Context');
    await T.openTab('skills');
    await openMenu('#skills-import-open', 'Import skills');
    for (const v of ['claude', 'folder']) await inside(`${menuOf('Import skills')} [data-value="${v}"]`, 'body');
    await T.shot('top-skills-import');
    await shutMenu('Import skills');
  });

  step('W80 Skills › Import › From a folder copies a folder holding SKILL.md and refuses one without it', async () => {
    const { fs, path, fx } = T, pick = path.join(fx.root, 'picked');
    fs.mkdirSync(path.join(pick, 'empty'), { recursive: true });
    fs.mkdirSync(path.join(pick, 'folder-skill'), { recursive: true });
    fs.writeFileSync(path.join(pick, 'folder-skill', 'SKILL.md'), '---\nname: folder-skill\ndescription: From a folder.\n---\n');
    const fromFolder = async (dir) => {
      process.env.AI_SLOTH_PICK = dir;
      await T.openTab('skills');
      await openMenu('#skills-import-open', 'Import skills');
      await T.click(`${menuOf('Import skills')} [data-value="folder"]`);
    };
    try {
      await fromFolder(path.join(pick, 'empty'));
      await T.until('the refusal in words', `document.querySelector('#status').textContent.includes('No SKILL.md in empty or in the folders inside it.')`, 10000);
      await fromFolder(path.join(pick, 'folder-skill'));
      await T.until('the skill is listed', `!!document.querySelector('#side-scroll [role=option][data-id="aisloth:folder-skill"]')`, 10000);
      assert.ok(fs.existsSync(path.join(fx.root, 'skills', 'aisloth', 'skills', 'folder-skill', 'SKILL.md')), 'copied into the user\'s own skills');
    } finally {
      delete process.env.AI_SLOTH_PICK;
    }
  });

  step('W80 Source control: the commit box is one slim line right under the Changes heading, above the files; its ⋮ opens downward', async () => {
    const placed = async () => {
      assert.deepEqual(await T.js(`const r = (s) => document.querySelector(s).getBoundingClientRect(), b = r('.group[data-group="changes"] > [data-part="scm"]'), l = r('.group[data-group="changes"] > .fold-body'), t = r('.group[data-group="changes"] > .side-title');
        return [b.top >= t.bottom && b.top - t.bottom < 12, b.bottom <= l.top && l.top - b.bottom < 12]`), [true, true], 'the commit box starts under the Changes heading and ends above the files');
    };
    await T.openTab('scm');
    await T.until('the ✓ in the commit box', `!!document.querySelector('.group[data-group="changes"] > [data-part="scm"] #scm-commit-button')`, 15000);
    assert.match(await T.js(`return document.querySelector('[data-group="changes"] .fold-repo').textContent`), /^ · \S+ · \S+$/, 'Changes · repository · branch');
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('#side-scroll .group:is([data-group="changes"], [data-group="repos"]) :is(.side-title, .fold-body) :is([data-refresh], #scm-chip, #scm-more, #scm-message, #scm-commit-button)')].map((b) => b.id)`), [], 'nothing of the commit\'s on the Changes header or in the list');
    const repo = await T.js(`const r = shownRepo(); return { upstream: r.upstream, ahead: r.ahead, behind: r.behind }`);
    const typed = (text) => T.js(`const m = document.querySelector('#scm-message'); m.value = ${JSON.stringify(text)}; m.dispatchEvent(new Event('input', { bubbles: true })); return 1`);
    const ahead = (n) => T.js(`Object.assign(shownRepo(), { upstream: 'origin/main', ahead: ${n}, behind: 0 }); paintScm(); return 1`);
    for (const [w, side] of [[1400, 280], [1400, 200], [1000, 280], [1000, 200]]) {
      await T.size(w, w === 1000 ? 700 : 900);
      await T.js(`setLayout({ ...S.layout, sideWidth: ${side} })`);
      await T.openTab('scm');
      await placed();
      await ahead(0);
      await T.until('no chip with nothing to push', `!document.querySelector('#scm-chip')`);
      assert.equal(await T.js(`return document.querySelector('.group[data-group="changes"] > [data-part="scm"]').offsetHeight`), 40, 'empty: one 40 px line');
      for (const id of ['scm-message', 'scm-more', 'scm-commit-button']) await inside(`#${id}`);
      if (side === 280 && w === 1400) await T.shot('foot-scm-empty');
      await ahead(1);
      await typed('Fix side bar foot layout');
      await T.until('the Push chip', `document.querySelector('#scm-chip')?.textContent.includes('Push 1↑')`);
      for (const id of ['scm-message', 'scm-chip', 'scm-more', 'scm-commit-button']) await inside(`#${id}`);
      assert.deepEqual(await T.js(`const r = (s) => document.querySelector(s).getBoundingClientRect(), b = r('.group[data-group="changes"] > [data-part="scm"]'), m = r('#scm-message'), c = r('#scm-commit-button'), x = r('#scm-more'), p = r('#scm-chip');
        const mid = (q) => Math.round(q.top + q.height / 2);
        return [Math.round(c.width), Math.round(c.height), Math.round(b.right - c.right), Math.round(c.bottom - m.bottom), m.right <= x.left, x.right <= c.left, mid(c) === mid(x), p.top >= c.bottom && p.bottom <= b.bottom]`),
      [32, 32, 4, 1, true, true, true, true], `${w} px, side bar ${side}: ⋮ and a 32 px ✓ on the message's last line, the Push chip under them`);
      if (side === 280 && w === 1400) {
        await T.shot('top-scm');
        await openMenu('#scm-more', `Git actions on ${await T.js(`return shownRepo().name`)}`);
        assert.ok(await T.js(`const b = document.querySelector('#scm-more').getBoundingClientRect(), m = document.querySelector('[role=menu][aria-label^="Git actions"]:not([inert])').getBoundingClientRect(); return m.top >= b.bottom`), 'the commit box ⋮ opens downward');
        T.key('Escape');
        await T.until('the git menu shuts', `!document.querySelector('[role=menu][aria-label^="Git actions"]:not([inert])')`);
      }
      await typed('');
    }
    await T.js(`Object.assign(shownRepo(), ${JSON.stringify(repo)}); paintScm()`);
    await T.js(`setLayout({ ...S.layout, sideWidth: 300 })`);
    await T.size(1440, 900);
  });

  step('W80 the chat: a wavy line while the session works, its row turns a cookie mark, a waiting one pops a sunny mark', async () => {
    await T.openSession();
    T.states({ [T.SESSION]: 'working' });
    await T.until('the wavy line', `!!document.querySelector('#working [role=progressbar] .m3-wave') && document.querySelector('#working-text').textContent !== ''`, 10000);
    await T.openTab('chat');
    await T.until('the turning mark', `!!document.querySelector('#grp-chats [data-mark="working"] [role=progressbar]')`, 10000);
    await T.shot('fun-2-chat-working');
    T.states({ [T.SESSION]: 'blocked' });
    await T.until('the sunny mark', async () => { await T.js(`refreshTeam(true)`); await T.sleep(300); return T.js(`return !!document.querySelector('#grp-chats :is([data-mark="permission"], [data-mark="question"])')`); }, 10000);
    await T.shot('fun-2-chat-waiting');
    T.states({ [T.SESSION]: 'idle' });
  });

  step('W80 a new secret: the dialog grows into its row, the dots fold away and the key springs in', async () => {
    await T.openTab('notes');
    await T.newInContext('secret');
    await T.until('the form', `!!document.querySelector('#secret-name')`);
    await T.js(`const set = (s, v) => { const i = document.querySelector(s); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); };
      set('#secret-name', 'FUN_TOKEN'); set('#secret-value', 'abc')`);
    await T.click('#secret-save');
    await T.until('the row', `!!document.querySelector('#grp-secrets [data-key="one:FUN_TOKEN"]')`, 10000);
    await T.shot('fun-3-secret-sealing');
    await T.until('the dots gone', `!document.querySelector('#grp-secrets [data-key="one:FUN_TOKEN"] [aria-hidden="true"].font-mono')`, 5000);
    await T.js(`return deleteSecret({ name: 'FUN_TOKEN', shared: false })`);
  });

  step('W80 small delights: the ✓ turns and says Committed, the wave under Push, the burst on a done badge', async () => {
    await T.openTab('scm');
    await T.js(`Object.assign(shownRepo(), { upstream: 'origin/main', ahead: 1, behind: 0 }); SC.committed = shownRepo().repo; paintScm()`);
    assert.equal(await T.js(`return document.querySelector('#scm-commit-button').dataset.tip`), 'Committed');
    await T.js(`M3.waveWhile(document.querySelector('#scm-chip'), new Promise((r) => setTimeout(r, 1500)))`);
    await T.js(`const b = M3.statusBadge({ role: 'success', label: 'done', icon: null, small: true }); document.querySelector('#grp-changes').prepend(Object.assign(document.createElement('div'), { className: 'e2e-scratch p-3' })); document.querySelector('.e2e-scratch').append(b); M3.motion.burst(b)`);
    await new Promise((r) => setTimeout(r, 150));
    await T.shot('fun-4-delights');
    await T.js(`SC.committed = null; scmRefresh(); document.querySelector('.e2e-scratch').remove()`);
  });

  step('W80 the Tasks board: New task is an extended FAB at its lower right', async () => {
    await T.sleep(6500);
    await T.js(`Board.toggle(true)`);
    await T.until('the board', `!!document.querySelector('#board-new')`);
    await inside('#board-new', '#board');
    assert.equal(await T.js(`return document.querySelector('#board-new').textContent.replace('add', '')`), 'New task');
    await T.shot('fun-5-board');
    await T.js(`Board.toggle(false)`);
  });

  step('W80 Settings: a saved change turns the gear a notch', async () => {
    await T.js(`Settings.open('appearance')`);
    await T.until('the colours', `!!document.querySelector('[data-colour=primary]')`);
    await T.js(`const p = document.querySelector('[data-colour=primary]'); p.value = '#6750a4'; p.dispatchEvent(new Event('input', { bubbles: true })); p.dispatchEvent(new Event('change', { bubbles: true }))`);
    await T.until('the gear turned', `document.querySelector('#settings-open .icon').dataset.turned === '60'`, 10000);
    await T.until('the field shows the saved colour', `document.querySelector('[data-hex=primary]').value === '#6750a4'`, 5000);
    await new Promise((r) => setTimeout(r, 120));
    await T.shot('fun-6-settings-saved');
    await T.click('[data-reset-theme]');
    await T.until('the gear turned again', `document.querySelector('#settings-open .icon').dataset.turned === '120'`, 10000);
    await T.js(`go('chat')`);
  });
};
