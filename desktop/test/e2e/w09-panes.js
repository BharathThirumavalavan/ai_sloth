// W9: the side bar's sections as VS Code's panes. Each scrolls its own rows under a header that stays; a folded one
// stays in its place as its header; the line between two open ones drags and the sizes are kept; an open one is never
// shorter than its empty text; opening and closing ease with no bounce; a header's tools show on hover.
module.exports = (step, T) => {
  const { fx, assert, fs, path } = T;
  const files = '.group[data-group="files"]', editors = '.group[data-group="editors"]';
  const settled = () => T.until('the panes settled', `!document.querySelector('#side-scroll').classList.contains('settling')`);
  const dragSash = async (pane, dy) => {
    const sash = await box(`${pane} > .pane-sash`);
    T.wc.sendInputEvent({ type: 'mouseDown', x: sash.x, y: sash.y, button: 'left', clickCount: 1 });
    for (let d = 10; d <= Math.abs(dy); d += 10) { T.wc.sendInputEvent({ type: 'mouseMove', x: sash.x, y: sash.y + Math.sign(dy) * d, button: 'left' }); await T.sleep(20); }
    T.wc.sendInputEvent({ type: 'mouseUp', x: sash.x, y: sash.y + dy, button: 'left', clickCount: 1 });
    await T.sleep(200);
    return sash;
  };
  const box = (sel) => T.js(`const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), height: Math.round(r.height), x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }`);
  const unfold = async (g) => { if (await T.js(`return document.querySelector('${g}').classList.contains('is-folded')`)) await T.click(`${g} .fold`); };
  const shots = async (name) => {
    for (const [w, h] of [[1600, 1000], [1100, 800]]) { await T.size(w, h); await T.shot(`${name}-${w}`); }
    await T.size(1600, 1000);
  };
  const away = async () => { const c = await box('#groups'); T.wc.sendInputEvent({ type: 'mouseMove', x: c.x, y: c.y }); await T.sleep(150); };

  step('W9 the side bar\'s sections are panes: the Files rows scroll under the FILES header, which stays at its pane\'s top, as does Open Editors\'; a deep folder\'s stuck rows sit under the header', async () => {
    const many = path.join(fx.repo, 'many');
    fs.appendFileSync(path.join(fx.repo, '.git', 'info', 'exclude'), '\n/many/\n');  // rows for Files, not a change for Source Control
    fs.mkdirSync(many, { recursive: true });
    for (let i = 1; i <= 80; i++) fs.writeFileSync(path.join(many, `row-${String(i).padStart(2, '0')}.txt`), `${i}\n`);
    await T.size(1600, 1000);
    await T.openTab('code');
    await unfold(files);
    await unfold(editors);
    await T.js(`dispatchEvent(new Event('focus'))`);
    await T.until('the many folder in Files', `!!document.querySelector('#grp-files .ft-dir[data-path="many"]')`, 10000);
    if (await T.js(`return document.querySelector('#grp-files .ft-dir[data-path="many"]').getAttribute('aria-expanded') !== 'true'`)) await T.click('#grp-files .ft-dir[data-path="many"]');
    await T.until('its rows', `document.querySelectorAll('#grp-files .ft-dir[data-path="many"] + .ft-kids .ft-row').length === 80`);
    assert.ok(await T.js(`const b = document.querySelector('${editors} > .pane-body'); return b.querySelector('.fold-inner').offsetHeight >= b.clientHeight - 1`), 'Open Editors is only as tall as its rows, as in VS Code');
    const body = `document.querySelector('${files} > .pane-body')`;
    await T.until('Files longer than its pane', `${body}.scrollHeight > ${body}.clientHeight + 200`);
    const [head, eHead] = [await box(`${files} .side-title`), await box(`${editors} > .fold`)];
    await T.js(`${body}.scrollTop = 0; document.querySelector('${files} .ft-dir[data-path="many"]').scrollIntoView({ block: 'start' }); ${body}.scrollTop += 300`);
    await T.sleep(200);
    assert.ok(await T.js(`return ${body}.scrollTop`) > 0, 'the Files pane scrolled');
    assert.deepEqual([await box(`${files} .side-title`), await box(`${editors} > .fold`)], [head, eHead], 'both headers stayed where they were');
    assert.deepEqual(await T.js(`return [document.querySelector('${files}').getBoundingClientRect().top + 12, ${body}.getBoundingClientRect().top, document.querySelector('#side-scroll').scrollTop]`).then((v) => v.map(Math.round)),
      [head.top, head.bottom + 4, 0], 'the header tops its pane after the 12px gap between sections, the rows start 4px under it, the side bar itself did not scroll');
    assert.equal(await T.js(`return document.querySelector('${files} .side-title').getBoundingClientRect().height`), 22, 'a 22px header');
    // the folder the top row sits in sticks right under the header, not under the side bar's title band
    await T.until('many stuck at the top of the pane', `document.querySelector('#grp-files .tree-sticky')?.textContent.includes('many')`);
    const stuck = await box('#grp-files .tree-sticky');
    assert.equal(stuck.top, head.bottom + 4, 'the stuck folder row sits under the FILES header');
    // Open Editors scrolls on its own too, its header staying: many tabs, its pane made small by the sash
    await T.js(`for (let i = 1; i <= 12; i++) openFile('many/row-' + String(i).padStart(2, '0') + '.txt', null, { preview: false })`);
    await T.until('12 open editors', `document.querySelectorAll('#grp-editors .ed-row').length >= 12`);
    assert.deepEqual(await T.js(`return [...new Set([...document.querySelectorAll('#grp-editors .ed-row')].map((r) => r.getBoundingClientRect().height))]`), [28], 'an Open Editors row is 28px, as a tree row');
    const eBody = `document.querySelector('${editors} > .pane-body')`;
    await T.js(`${eBody}.scrollTop = 0`);
    const eTop = (await box(`${editors} > .fold`)).top;
    await T.js(`${eBody}.scrollTop = 60`);
    await T.sleep(150);
    assert.equal((await box(`${editors} > .fold`)).top, eTop, 'the OPEN EDITORS header stays when its own rows scroll');
    await T.js(`${eBody}.scrollTop = 0; ${body}.scrollTop = 0`);
    await shots('w09-panes');
  });

  step('W9 a folded section stays in its place as its one-line header, the next section right under it; the open ones take the free height', async () => {
    await T.click(`${editors} .fold`);
    await T.until('Open Editors folded', `document.querySelector('${editors}').classList.contains('is-folded')`);
    await settled();
    const [g, f, side] = [await box(editors), await box(files), await box('#side-scroll')];
    assert.deepEqual([g.height <= 24, g.top <= side.top + 1, Math.abs(f.top - g.bottom) <= 2], [true, true, true], 'its header alone, still on top, Files right under it');
    assert.ok(Math.abs(f.bottom - side.bottom) <= 1 && f.height > side.height - 60, 'Files takes the rest of the height');
    await shots('w09-docked');
    // Notes: a closed section between open ones sits right under the one before it, never at the bottom
    await T.openTab('notes');
    const notes = ['taskdocs', 'tasknotes', 'secrets'].map((n) => `.group[data-group="${n}"]`);
    for (const n of notes) await unfold(n);
    await T.click(`${notes[1]} .fold`);
    await T.until('Task notes folded', `document.querySelector('${notes[1]}').classList.contains('is-folded')`);
    await settled();
    const [docs, tn, sec] = [await box(notes[0]), await box(notes[1]), await box(notes[2])];
    assert.deepEqual([Math.abs(tn.top - docs.bottom) <= 2, tn.height <= 24 + 12, Math.abs(sec.top - tn.bottom) <= 2], [true, true, true], 'Task notes\' header (after the 12px gap between sections) right under Docs, Secrets right under it');
    await T.click(`${notes[1]} .fold`);
    await T.until('Task notes open', `!document.querySelector('${notes[1]}').classList.contains('is-folded')`);
    await T.openTab('code');
    await T.click(`${editors} .fold`);
    await T.until('Open Editors open again', `!document.querySelector('${editors}').classList.contains('is-folded')`);
    await settled();
    assert.ok((await box(editors)).bottom <= (await box(files)).top + 1, 'back above Files');
  });

  step('W9 the line between two open sections drags to resize both, and the sizes survive a reload', async () => {
    await away();
    const [e0, f0] = [await box(editors), await box(files)];
    const sash = await dragSash(files, -80);
    assert.ok(Math.abs(sash.y - f0.top) <= 2, 'the sash is on the line above Files');
    const [e1, f1] = [await box(editors), await box(files)];
    assert.ok(Math.abs(e1.height - (e0.height - 80)) <= 2 && Math.abs(f1.height - (f0.height + 80)) <= 2, `Open Editors 80px shorter, Files 80px taller (${e0.height}→${e1.height}, ${f0.height}→${f1.height})`);
    await T.js(`location.reload()`);
    await T.until('the window back, on Code', `document.querySelector('#activity [data-id="code"]')?.getAttribute('aria-current') === 'page' && document.querySelectorAll('#grp-editors .ed-row').length >= 12 && !!document.querySelector('#grp-files .ft-row')`, 15000);
    await T.sleep(300);
    const [e2, f2] = [await box(editors), await box(files)];
    assert.ok(Math.abs(e2.height - e1.height) <= 2 && Math.abs(f2.height - f1.height) <= 2, `the same sizes after the reload (${e1.height}/${f1.height} then ${e2.height}/${f2.height})`);
  });

  step('W9 the Explorer\'s title holds New File, New Folder, Refresh and Collapse Folders, always shown (E01, E16); a section header\'s tools (three at most) show only while the pointer is on its pane or the keyboard is in it', async () => {
    await away();
    await T.js(`document.activeElement?.blur()`);
    const shown = (sels) => T.js(`return ${JSON.stringify(sels)}.map((s) => { const b = document.querySelector(s); return !!b.getClientRects().length && getComputedStyle(b).visibility; })`);
    assert.deepEqual(await shown(['#files-add', '#files-folder', '#files-refresh', '#files-collapse']), ['visible', 'visible', 'visible', 'visible'], 'the Explorer\'s tools, with the pointer elsewhere');
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('#side .side-title')].map((t) => t.querySelectorAll(':scope > button.add').length).filter((n) => n > 3)`), [], 'no header has more than three');
    await T.openTab('notes');
    await away();
    const secrets = '.group[data-group="secrets"]';
    assert.deepEqual(await shown(['#secret-add']), ['hidden'], 'a section\'s tool hidden with the pointer elsewhere');
    const head = await box(`${secrets} .side-title`);
    T.wc.sendInputEvent({ type: 'mouseMove', x: head.x, y: head.y });
    await T.sleep(150);
    assert.deepEqual(await shown(['#secret-add']), ['visible'], 'shown under the pointer');
    await away();
    await T.js(`document.querySelector('${secrets} .fold').focus()`);
    assert.deepEqual(await shown(['#secret-add']), ['visible'], 'shown with the keyboard in the pane');
    await T.js(`document.activeElement?.blur()`);
    await T.openTab('code');
    // collapse all closes every folder, refresh keeps the rows
    await T.click('#files-collapse');
    await T.until('no folder open', `!document.querySelector('#grp-files .ft-dir[aria-expanded="true"]:not(.tree-sticky *)')`);
    await T.click('#files-refresh');
    await T.until('the rows still there', `!!document.querySelector('#grp-files .ft-dir[data-path="many"]')`);
    await T.js(`document.activeElement?.blur()`);
  });

  step('W9 only Changes and Files take the height left; every other open section is as tall as its rows and the space under them stays empty; Repositories lists the repository', async () => {
    const pane = (n) => `.group[data-group="${n}"]`;
    const rowsHigh = (n) => `(() => { const b = document.querySelector('${pane(n)} > .pane-body'); return b.clientHeight <= b.querySelector('.fold-inner').offsetHeight + 2; })()`;
    const shape = (n) => T.js(`const g = document.querySelector('${pane(n)}'), b = g.querySelector('.pane-body'); return JSON.stringify([g.offsetHeight, b.clientHeight, b.scrollHeight, b.querySelector('.fold-inner').offsetHeight, g.style.flex, g.style.minHeight, g.style.maxHeight])`);
    const fits = async (n, what) => { try { await T.until(what, rowsHigh(n), 3000); } catch { assert.fail(`${what}: ${await shape(n)}`); } };
    await T.openTab('scm');
    for (const n of ['repos', 'changes']) await unfold(pane(n));
    await settled();
    assert.ok(await T.js(`return document.querySelectorAll('#grp-repos .scm-repo[data-pick]').length`) >= 1, 'Repositories shows the repository\'s row');
    await fits('repos', 'Repositories is its rows high');
    let side = await box('#side-scroll');
    assert.ok(Math.abs((await box(pane('changes'))).bottom - side.bottom) <= 1, 'Changes open fills to the bottom');
    await T.click(`${pane('changes')} .fold`);
    await T.until('Changes folded', `document.querySelector('${pane('changes')}').classList.contains('is-folded')`);
    await settled();
    await fits('repos', 'with Changes folded, Repositories stays its rows high');
    side = await box('#side-scroll');
    assert.ok((await box(pane('changes'))).bottom < side.bottom - 100, 'the space under the folded Changes is empty');
    await T.shot('w09-scm-folded');
    await unfold(pane('changes'));
    await T.openTab('notes');
    for (const n of ['taskdocs', 'tasknotes', 'secrets']) await unfold(pane(n));
    await settled();
    for (const n of ['taskdocs', 'tasknotes', 'secrets']) await fits(n, `Notes: ${n} is never taller than its rows (a long one scrolls inside its share), none fills`);
    await T.openTab('code');
    await settled();
  });

  step('W9 Source Control\'s Repositories and Changes are panes: a long Changes list scrolls inside its pane, the headers stay where they are and Changes ends on screen; the sash between Repositories and Changes drags and is kept after a reload', async () => {
    const long = path.join(fx.repo, 'w09long'), pane = (n) => `.group[data-group="${n}"]`, rows = `document.querySelectorAll('#grp-changes .scm-file[data-path^="w09long/"]').length`;
    fs.mkdirSync(long);
    for (let i = 1; i <= 40; i++) fs.writeFileSync(path.join(long, `f-${String(i).padStart(2, '0')}.txt`), `${i}\n`);
    try {
      await T.openTab('scm');
      for (const n of ['repos', 'changes']) await unfold(pane(n));
      await T.js(`dispatchEvent(new Event('focus'))`);
      await T.until('the 40 new files listed', `${rows} === 40`, 10000);
      await settled();
      const body = `document.querySelector('${pane('changes')} > .pane-body')`;
      assert.ok(await T.js(`return ${body}.scrollHeight > ${body}.clientHeight + 200`), 'Changes is longer than its pane');
      const heads = () => Promise.all(['repos', 'changes'].map((n) => box(`${pane(n)} > .side-title > .fold`)));
      const [before, side] = [await heads(), await box('#side-scroll')];
      await T.js(`${body}.scrollTop = 400`);
      await T.sleep(150);
      assert.ok(await T.js(`return ${body}.scrollTop`) > 0, 'the Changes pane scrolled');
      assert.deepEqual(await heads(), before, 'every header stayed where it was');
      assert.deepEqual([before[1].bottom <= side.bottom, (await box(pane('changes'))).bottom <= side.bottom + 1, await T.js(`return document.querySelector('#side-scroll').scrollTop`)], [true, true, 0], 'the Graph pane is on screen under Changes; the side bar itself did not scroll');
      await T.js(`${body}.scrollTop = 0`);
      await away();
      const [g0, c0] = [await box(pane('repos')), await box(pane('changes'))];
      await dragSash(pane('changes'), 40);
      const [g1, c1] = [await box(pane('repos')), await box(pane('changes'))];
      assert.ok(Math.abs(c1.height - (c0.height - 40)) <= 2 && Math.abs(g1.height - (g0.height + 40)) <= 2, `Repositories 40px taller, Changes 40px shorter (${g0.height}→${g1.height}, ${c0.height}→${c1.height})`);
      await T.shot('w09-scm');
      await T.js(`location.reload()`);
      await T.until('the window back, on Source Control', `document.querySelector('#activity [data-id="scm"]')?.getAttribute('aria-current') === 'page' && ${rows} === 40`, 15000);
      await T.sleep(300);
      const [g2, c2] = [await box(pane('repos')), await box(pane('changes'))];
      assert.ok(Math.abs(c2.height - c1.height) <= 2 && Math.abs(g2.height - g1.height) <= 2, `the same sizes after the reload (${c1.height}/${g1.height} then ${c2.height}/${g2.height})`);
    } finally {
      fs.rmSync(long, { recursive: true, force: true });
      await T.js(`dispatchEvent(new Event('focus'))`);
      await T.until('the new files gone', `${rows} === 0`, 10000);
    }
  });

  step('W9 an open section is never shorter than its rows up to 120px, so an empty one shows its empty text, even in a short window', async () => {
    await T.size(1100, 600);
    const seen = [];
    for (const part of ['notes', 'rules']) {
      await T.openTab(part);
      for (const g of await T.js(`return [...document.querySelectorAll('#side-scroll > .group.is-folded:not(.off, .tab-off)')].map((g) => g.dataset.group)`)) await unfold(`.group[data-group="${g}"]`);
      await settled();
      const panes = await T.js(`const side = document.querySelector('#side-scroll'), s = side.getBoundingClientRect();
        return [...side.querySelectorAll(':scope > .group:not(.off, .tab-off)')].filter((g) => g.offsetParent).map((g) => { const b = g.querySelector('.pane-body'), i = b.querySelector('.fold-inner'), r = b.getBoundingClientRect();
          return { name: g.dataset.group, empty: i.matches(':empty') ? getComputedStyle(i, '::before').content : null, shows: b.clientHeight >= Math.min(120, i.offsetHeight) - 1 && i.offsetHeight > 0, onScreen: r.bottom <= s.bottom + 1 && side.scrollTop === 0 }; })`);
      for (const p of panes) assert.deepEqual([p.name, p.shows, p.onScreen], [p.name, true, true], `${part}: ${p.name} shows its rows up to 120px, on screen`);
      seen.push(...panes.filter((p) => p.empty).map((p) => p.empty));
    }
    assert.ok(seen.length && seen.every((t) => /^".+"$/.test(t)), `an empty section says so (${seen.join(', ')})`);
    await T.shot('w09-empty');
    await T.size(1600, 1000);
  });

  step('W9 a section opens and closes smoothly, never past its height, and so does a folder in Files; with reduced motion both change at once', async () => {
    await T.openTab('code');
    await settled();
    const fold = (sel, wait) => T.js(`const g = document.querySelector('${sel}'), from = g.offsetHeight; g.querySelector('.fold').click(); const now = g.offsetHeight; await new Promise((r) => setTimeout(r, ${wait})); return [from, now, g.offsetHeight]`);
    const [from, , mid] = await fold(editors, 60);
    await settled();
    const shut = (await box(editors)).height;
    assert.ok(shut < 30 && mid < from && mid > shut, `Open Editors eases shut (${from} → ${mid} → ${shut})`);
    const seen = await T.js(`const g = document.querySelector('${editors}'), at = []; g.querySelector('.fold').click(); const t0 = performance.now();
      while (performance.now() - t0 < 600) { at.push(g.offsetHeight); await new Promise(requestAnimationFrame); } return at`);
    const end = seen.at(-1);
    assert.ok(seen.every((v, i) => v <= end + 0.5 && (i === 0 || v >= seen[i - 1] - 0.5)), `Open Editors opens without a bounce: ${seen.join(' ')}`);
    await settled();
    const jump = await T.js(`const side = document.querySelector('#side-scroll'), g = document.querySelector('${editors}'), was = g.offsetHeight; side.style.maxHeight = '260px';
      const from = g.offsetHeight, at = []; g.querySelector('.fold').click(); const t0 = performance.now();
      while (performance.now() - t0 < 300) { at.push(g.offsetHeight); await new Promise(requestAnimationFrame); } side.style.maxHeight = ''; return [was, from, ...at]`);
    assert.ok(jump[1] < jump[0] && jump.slice(2).every((v) => v <= jump[1] + 0.5), `right after the side bar shrinks, Open Editors eases shut from the height on screen (${jump[0]} before, then ${jump.slice(1).join(' ')})`);
    await settled();
    await T.click(`${editors} .fold`);
    await settled();
    const dir = `document.querySelector('#grp-files .ft-dir[data-path="many"]')`;
    const opening = await T.js(`const k = ${dir}.nextElementSibling; ${dir}.click(); await new Promise((r) => setTimeout(r, 60)); return [k.offsetHeight, k.scrollHeight]`);
    assert.ok(opening[0] > 0 && opening[0] < opening[1], `the folder's rows ease open (${opening[0]} of ${opening[1]}px at 60ms)`);
    await T.until('the folder open', `!${dir}.nextElementSibling.style.height && ${dir}.nextElementSibling.offsetHeight > 2000`);
    if (!T.wc.debugger.isAttached()) T.wc.debugger.attach('1.3');
    await T.wc.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    try {
      const [, now] = await fold(editors, 0);
      assert.ok(now < 30, `with reduced motion Open Editors is shut at once (${now}px)`);
      assert.equal(await T.js(`const k = ${dir}.nextElementSibling; ${dir}.click(); return k.offsetHeight`), 0, 'with reduced motion the folder shuts at once');
      await T.click(`${editors} .fold`);
      await settled();
    } finally { await T.wc.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [] }); }
  });
};
