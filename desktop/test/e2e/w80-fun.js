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

  const footed = async (part) => {
    const gap = await T.js(`const s = document.querySelector('#side').getBoundingClientRect(), b = document.querySelector('#side-blocks [data-part="${part}"]').getBoundingClientRect(); return Math.round(s.bottom - b.bottom)`);
    assert.ok(gap >= 0 && gap <= 16, `the ${part} foot block ends ${gap} px above the side bar's foot`);
  };
  step('W80 Files keeps its floating toolbar; Source control is one composer box under its list; Context keeps its New in a foot block', async () => {
    await T.openTab('code');
    for (const id of ['files-add', 'files-folder', 'files-refresh', 'files-collapse']) await inside(`#${id}`);
    assert.equal(await T.js(`return [...document.querySelectorAll('#side-head button')].filter((b) => b.getClientRects().length).length`), 0, 'no header icons left');
    await lastRowAbove('#grp-files .tree-row', '#side-foot [data-part="code"] [role=toolbar]');
    await T.shot('fun-1-files');
    await T.openTab('skills');
    await inside('#skills-import-open');
    await T.shot('fun-1-skills');
    await T.openTab('scm');
    await T.until('the ✓ in the commit box', `!!document.querySelector('#side-blocks [data-part="scm"] #scm-commit-button')`, 15000);
    assert.match(await T.js(`return document.querySelector('[data-group="changes"] .fold-repo').textContent`), /^ · \S+ · \S+$/, 'Changes · repository · branch');
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('#side-scroll .group:is([data-group="changes"], [data-group="repos"]) :is([data-refresh], #scm-chip, #scm-more, #scm-message, #scm-commit-button)')].map((b) => b.id)`), [], 'nothing of the commit\'s on the Changes header or in the list');
    const repo = await T.js(`const r = shownRepo(); return { upstream: r.upstream, ahead: r.ahead, behind: r.behind }`);
    const typed = (text) => T.js(`const m = document.querySelector('#scm-message'); m.value = ${JSON.stringify(text)}; m.dispatchEvent(new Event('input', { bubbles: true })); return 1`);
    const ahead = (n) => T.js(`Object.assign(shownRepo(), { upstream: 'origin/main', ahead: ${n}, behind: 0 }); paintScm(); return 1`);
    for (const [w, side] of [[1400, 280], [1400, 200], [1000, 280], [1000, 200]]) {
      await T.size(w, w === 1000 ? 700 : 900);
      await T.js(`setLayout({ ...S.layout, sideWidth: ${side} })`);
      await T.openTab('scm');
      await footed('scm');
      await ahead(0);
      await T.until('no chip with nothing to push', `!document.querySelector('#scm-chip')`);
      for (const id of ['scm-message', 'scm-more', 'scm-commit-button']) await inside(`#${id}`);
      if (side === 280 && w === 1400) await T.shot('foot-scm-empty');
      await ahead(1);
      await typed('Fix side bar foot layout');
      await T.until('the Push chip', `document.querySelector('#scm-chip')?.textContent.includes('Push 1↑')`);
      for (const id of ['scm-message', 'scm-chip', 'scm-more', 'scm-commit-button']) await inside(`#${id}`);
      assert.deepEqual(await T.js(`const r = (s) => document.querySelector(s).getBoundingClientRect(), b = r('#side-blocks [data-part="scm"]'), m = r('#scm-message'), c = r('#scm-commit-button'), x = r('#scm-more'), p = r('#scm-chip');
        const mid = (q) => Math.round(q.top + q.height / 2);
        return [Math.round(c.width), Math.round(c.height), Math.round(b.right - c.right), c.top >= m.bottom, x.right <= c.left, p.right <= x.left, new Set([c, x, p].map(mid)).size]`),
      [32, 32, 12, true, true, true, 1], `${w} px, side bar ${side}: the message, then the Push chip, ⋮ and a 32 px ✓ 12 px in, on one row`);
      if (side === 280 && w === 1400) await T.shot('foot-scm-push');
      await typed('');
      await T.openTab('notes');
      await footed('notes');
      await inside('#context-new');
      assert.deepEqual(await T.js(`const b = document.querySelector('#side-blocks [data-part="notes"]').getBoundingClientRect(), n = document.querySelector('#context-new').getBoundingClientRect();
        return [n.height, Math.round(n.left - b.left), Math.round(b.right - n.right), document.querySelectorAll('#side-scroll :is([data-group="taskdocs"], [data-group="secrets"]) > .side-title [aria-label^="New"], #grp-notes-words [aria-label="New word"]').length]`),
      [36, 12, 12, 0], `${w} px, side bar ${side}: one full-width 36 px New; no + on Docs, Secrets or Dictionary`);
      if (side === 280 && w === 1400) await T.shot('foot-context');
      await T.click('#context-new');
      const menu = '[role=menu][aria-label="New in Context"]';
      for (const v of ['doc', 'secret', 'word']) await inside(`${menu} [data-value="${v}"]`, 'body');
      T.key('Escape');
      await T.until('the New menu shut', `!document.querySelector('${menu}:not([inert])')`);
      if (side === 280) {
        await T.openTab('skills');
        await inside('#skills-import-open');
        if (w === 1400) await T.shot('foot-skills');
      }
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
    await T.until('the turning mark', `!!document.querySelector('#grp-chats [data-mark="working"].m3-turn')`, 10000);
    await T.shot('fun-2-chat-working');
    T.states({ [T.SESSION]: 'blocked' });
    await T.until('the sunny mark', async () => { await T.js(`refreshTeam(true)`); await T.sleep(300); return T.js(`return !!document.querySelector('#grp-chats [data-mark="waiting"]')`); }, 10000);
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
