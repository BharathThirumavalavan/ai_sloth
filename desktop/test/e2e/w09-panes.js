// W9: the side bar's sections as VS Code's panes. Each scrolls its own rows under a header that stays; a folded one
// stays in its place as its header; the line between two open ones drags and the sizes are kept; a header's tools show on hover.
module.exports = (step, T) => {
  const { fx, assert, fs, path } = T;
  const files = '.group[data-group="files"]', editors = '.group[data-group="editors"]';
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
    assert.deepEqual(await T.js(`return [document.querySelector('${files}').getBoundingClientRect().top + 1, ${body}.getBoundingClientRect().top, document.querySelector('#side-scroll').scrollTop]`).then((v) => v.map(Math.round)),
      [head.top, head.bottom + 2, 0], 'the header is the pane\'s top line, the rows start under it, the side bar itself did not scroll');
    assert.equal(await T.js(`return document.querySelector('${files} .side-title').getBoundingClientRect().height`), 22, 'a 22px header');
    // the folder the top row sits in sticks right under the header, not under the side bar's title band
    await T.until('many stuck at the top of the pane', `document.querySelector('#grp-files .tree-sticky')?.textContent.includes('many')`);
    const stuck = await box('#grp-files .tree-sticky');
    assert.equal(stuck.top, head.bottom + 2, 'the stuck folder row sits under the FILES header');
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
    await T.sleep(200);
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
    await T.sleep(200);
    const [docs, tn, sec] = [await box(notes[0]), await box(notes[1]), await box(notes[2])];
    assert.deepEqual([Math.abs(tn.top - docs.bottom) <= 2, tn.height <= 24, Math.abs(sec.top - tn.bottom) <= 2], [true, true, true], 'Task notes\' header right under Docs, Secrets right under it');
    await T.click(`${notes[1]} .fold`);
    await T.until('Task notes open', `!document.querySelector('${notes[1]}').classList.contains('is-folded')`);
    await T.openTab('code');
    await T.click(`${editors} .fold`);
    await T.until('Open Editors open again', `!document.querySelector('${editors}').classList.contains('is-folded')`);
    await T.sleep(200);
    assert.ok((await box(editors)).bottom <= (await box(files)).top + 1, 'back above Files');
  });

  step('W9 the line between two open sections drags to resize both, and the sizes survive a reload', async () => {
    await away();
    const sash = await box(`${files} > .pane-sash`), [e0, f0] = [await box(editors), await box(files)];
    assert.ok(Math.abs(sash.y - f0.top) <= 2, 'the sash is on the line above Files');
    T.wc.sendInputEvent({ type: 'mouseDown', x: sash.x, y: sash.y, button: 'left', clickCount: 1 });
    for (let dy = 10; dy <= 80; dy += 10) { T.wc.sendInputEvent({ type: 'mouseMove', x: sash.x, y: sash.y - dy, button: 'left' }); await T.sleep(20); }
    T.wc.sendInputEvent({ type: 'mouseUp', x: sash.x, y: sash.y - 80, button: 'left', clickCount: 1 });
    await T.sleep(200);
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
};
