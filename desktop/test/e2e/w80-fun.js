const assert = require('node:assert/strict');

module.exports = (step, T) => {
  const inside = async (sel, box = '#side') => {
    const [b, s] = await T.boxes([sel, box]);
    assert.ok(b && b[4] > 0 && b[6] > 0, `${sel} is on screen`);
    assert.ok(b[0] >= s[0] && b[2] <= s[2] && b[1] >= s[1] && b[3] <= s[3], `${sel} sits inside ${box}: [${b}] vs [${s}]`);
  };
  const lastRowAbove = async (rows, foot) => {
    await T.js(`const s = document.querySelector('#side-scroll'); s.scrollTop = s.scrollHeight; document.querySelectorAll('#side .fold-body').forEach((b) => { b.scrollTop = b.scrollHeight; })`);
    const bottom = await T.js(`const r = [...document.querySelectorAll(${JSON.stringify(rows)})].filter((x) => x.getClientRects().length).at(-1); return r ? Math.round(r.getBoundingClientRect().bottom) : 0`);
    const [f] = await T.boxes([foot]);
    assert.ok(bottom <= f[1], `the last row (${bottom}) ends above the toolbar (${f[1]})`);
  };

  step('W80 each side bar part keeps its actions in one floating toolbar at its foot; Source control\'s Commit is the FAB and its header names the repository and branch', async () => {
    await T.openTab('code');
    for (const id of ['files-add', 'files-folder', 'files-refresh', 'files-collapse']) await inside(`#${id}`);
    assert.equal(await T.js(`return [...document.querySelectorAll('#side-head button')].filter((b) => b.getClientRects().length).length`), 0, 'no header icons left');
    await lastRowAbove('#grp-files .tree-row', '#side-foot [data-part="code"] [role=toolbar]');
    await T.shot('fun-1-files');
    await T.openTab('scm');
    await T.until('the Commit FAB', `!!document.querySelector('#scm-fab #scm-commit-button')`, 15000);
    for (const id of ['scm-refresh', 'scm-push', 'scm-more', 'scm-commit-button']) await inside(`#${id}`);
    assert.match(await T.js(`return document.querySelector('[data-group="changes"] .fold-repo').textContent`), /^ · \S+ · \S+$/, 'Changes · repository · branch');
    assert.equal(await T.js(`return document.querySelectorAll('#side-scroll .group[data-group="changes"] [data-refresh], #side-scroll .group[data-group="repos"] [data-refresh]').length`), 0, 'one Refresh: the toolbar\'s');
    assert.deepEqual(await T.js(`const r = (s) => document.querySelector(s).getBoundingClientRect(), t = r('#side-foot [data-part="scm"] [role=toolbar]'), f = r('#scm-commit-button');
      return [t.height, f.height, Math.round(t.top + t.height / 2) === Math.round(f.top + f.height / 2)]`), [48, 56, true], 'a 48 px toolbar centred beside the 56 px Commit FAB');
    await T.shot('fun-1-scm');
    await T.openTab('notes');
    for (const id of ['word-add', 'taskdoc-add', 'secret-add']) await inside(`#${id}`);
    assert.equal(await T.js(`return document.querySelectorAll('#side-scroll .group:is([data-group="secrets"], [data-group="taskdocs"]) > .side-title > button:not(.fold, [data-filter], [data-refresh])').length`), 0, 'no hover + on Secrets or Docs');
    await T.shot('fun-1-context');
    await T.openTab('skills');
    await inside('#skills-import-open');
    await T.shot('fun-1-skills');
    await T.size(1000, 700);
    await T.js(`setLayout({ ...S.layout, sideWidth: 200 })`);
    await T.openTab('scm');
    for (const id of ['scm-refresh', 'scm-more', 'scm-commit-button']) await inside(`#${id}`);
    await T.shot('fun-1-scm-narrow');
    await T.js(`setLayout({ ...S.layout, sideWidth: 300 })`);
    await T.size(1440, 900);
  });

  step('W80 the chat: a wavy line while the session works, its row turns a cookie mark, a waiting one pops a sunny mark', async () => {
    await T.openSession();
    T.states({ [T.SESSION]: 'working' });
    await T.until('the wavy line', `!!document.querySelector('#working [role=progressbar] .m3-wave') && document.querySelector('#working-text').textContent !== ''`, 10000);
    await T.openTab('chat');
    await T.until('the turning mark', `!!document.querySelector('#grp-chats [data-mark="working"].m3-turn')`, 10000);
    await T.shot('fun-2-chat-working');
    T.states({ [T.SESSION]: 'blocked' });
    await T.until('the sunny mark', async () => { await T.js(`refreshTeam(true)`); await T.sleep(300); return T.js(`return !!document.querySelector('#grp-chats [data-mark="waiting"]')`); }, 10000);
    await T.shot('fun-2-chat-waiting');
    T.states({ [T.SESSION]: 'idle' });
  });

  step('W80 a new secret: the dialog grows into its row, the dots fold away and the key springs in', async () => {
    await T.openTab('notes');
    await T.click('#secret-add');
    await T.until('the form', `!!document.querySelector('#secret-name')`);
    await T.js(`const set = (s, v) => { const i = document.querySelector(s); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); };
      set('#secret-name', 'FUN_TOKEN'); set('#secret-value', 'abc')`);
    await T.click('#secret-save');
    await T.until('the row', `!!document.querySelector('#grp-secrets [data-key="one:FUN_TOKEN"]')`, 10000);
    await T.shot('fun-3-secret-sealing');
    await T.until('the dots gone', `!document.querySelector('#grp-secrets [data-key="one:FUN_TOKEN"] [aria-hidden="true"].font-mono')`, 5000);
    await T.js(`return deleteSecret({ name: 'FUN_TOKEN', shared: false })`);
  });

  step('W80 small delights: Committed on the FAB, the wave under Push, the burst on a done badge', async () => {
    await T.openTab('scm');
    await T.js(`SC.committed = shownRepo().repo; paintScm()`);
    assert.equal(await T.js(`return document.querySelector('#scm-commit-button').textContent.replace('check', '')`), 'Committed');
    await T.js(`M3.waveWhile(document.querySelector('#scm-push'), new Promise((r) => setTimeout(r, 1500)))`);
    await T.js(`const b = M3.statusBadge({ role: 'success', label: 'done', icon: null, small: true }); document.querySelector('#grp-changes').prepend(Object.assign(document.createElement('div'), { className: 'e2e-scratch p-3' })); document.querySelector('.e2e-scratch').append(b); M3.motion.burst(b)`);
    await new Promise((r) => setTimeout(r, 150));
    await T.shot('fun-4-delights');
    await T.js(`SC.committed = null; paintScm(); document.querySelector('.e2e-scratch').remove()`);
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
