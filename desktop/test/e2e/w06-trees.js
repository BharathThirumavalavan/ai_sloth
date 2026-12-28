const { execFileSync } = require('node:child_process');
const { drawnRgb } = require('../drive');

module.exports = (step, T) => {
  const { fx, assert, fs, path } = T;
  const git = (...a) => execFileSync('git', ['-C', fx.repo, '-c', 'user.name=test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8' });
  const SCROLLER = `const scroller = (el) => { for (let p = el.parentElement; p; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowY) && p.scrollHeight > p.clientHeight) return p; return null; };`;
  const pad = (sel) => `parseFloat(getComputedStyle(document.querySelector(${JSON.stringify(sel)})).paddingLeft)`;
  const GUIDE = `const guide = (sel) => {
    const f = document.querySelector(sel); let g = f.nextElementSibling;
    while (!g.classList.contains('tree-kids')) g = g.nextElementSibling;
    const kid = g.querySelector('.tree-row'), s = getComputedStyle(kid), k = parseFloat(getComputedStyle(f).getPropertyValue('--depth')), t = f.querySelector('.tree-twisty').getBoundingClientRect();
    const chevron = t.left + t.width / 2, step = parseFloat(s.getPropertyValue('--tree-indent')), [litX, lineX] = s.backgroundPositionX.split(',').map((v) => kid.getBoundingClientRect().left + parseFloat(v));
    const [lit, line] = [/^linear-gradient\\(([a-z-]+\\([^)]*\\)|[a-z]+)/, /repeating-linear-gradient\\(to right, ([a-z-]+\\([^)]*\\)|[a-z]+)/].map((re) => ${drawnRgb}(re.exec(s.backgroundImage)[1]));
    return [Math.abs(lineX + step * k - chevron) <= 1, parseFloat(s.backgroundSize.split(',').at(-1)) > step * k, line,
      lit === 'rgba(0, 0, 0, 0)' ? '' : Math.abs(litX - chevron) <= 1 ? lit : 'misplaced'];
  };`;
  const shots = async (name) => {
    for (const [w, h] of [[1600, 1000], [1100, 800]]) { await T.size(w, h); await T.shot(`${name}-${w}`); }
    await T.size(1600, 1000);
  };
  const hover = async (sel) => {
    const [x, y] = await T.js(`const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]`);
    T.wc.sendInputEvent({ type: 'mouseMove', x, y });
    await T.sleep(150);
  };
  const deep = path.join(fx.repo, 'deep');

  step('W6 trees: Files and Source Control draw a guide down every open folder at 12px steps, always shown; the folder holding the row with the keyboard lights its guide; a folder holding only one folder is one row', async () => {
    fs.appendFileSync(path.join(fx.repo, '.git', 'info', 'exclude'), '\n/deep/\n');
    fs.mkdirSync(deep, { recursive: true });
    fs.writeFileSync(path.join(deep, 'deep.txt'), 'deep\n');
    let at = deep;
    for (const level of ['one', 'two', 'three', 'four', 'five']) {
      at = path.join(at, level);
      fs.mkdirSync(at, { recursive: true });
      for (let i = 1; i <= (level === 'five' ? 60 : 3); i++) fs.writeFileSync(path.join(at, `${level}-${String(i).padStart(2, '0')}.txt`), `${level} ${i}\n`);
    }
    await T.size(1600, 1000);
    await T.openTab('code');
    await T.js(`dispatchEvent(new Event('focus'))`);
    let folder = 'deep';
    for (const level of ['', 'one', 'two', 'three', 'four', 'five']) {
      folder = level ? `${folder}/${level}` : folder;
      await T.until(`${folder} in Files`, `!!document.querySelector('#grp-files .ft-dir[data-path="${folder}"]')`, 10000);
      await T.click(`#grp-files .ft-dir[data-path="${folder}"]`);
      await T.until(`${folder} open`, `!!document.querySelector('#grp-files .ft-dir[data-path="${folder}"] + .ft-kids .ft-row')`);
    }
    assert.deepEqual(await T.js(`return ['deep', 'deep/one', 'deep/one/two', 'deep/one/two/three'].map((p) => parseFloat(getComputedStyle(document.querySelector('#grp-files [data-path="' + p + '"]')).paddingLeft))`),
      [4, 16, 28, 40], 'rows 12px deeper each level');
    const guides = await T.js(`${GUIDE} return ['deep', 'deep/one', 'deep/one/two'].map((p) => guide('#grp-files [data-path="' + p + '"]'))`);
    assert.deepEqual(guides, Array(3).fill([true, true, 'rgb(57, 74, 72)', '']), 'a guide down each open folder in every row it holds, under the folder\'s chevron, outline-variant, shown without the pointer on it');
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('#grp-files .tree-kids')].filter((g) => getComputedStyle(g, '::before').content !== 'none').length`), 0, 'no guide but the rows\' own');
    assert.equal(await T.js(`return document.querySelector('#grp-files .ft-file').getBoundingClientRect().height`), 24, 'rows 24px');
    await T.js(`document.querySelector('#grp-files [data-path="deep/one/two/two-01.txt"]').focus()`);
    await T.until('the row has the keyboard', `document.activeElement?.dataset?.path === 'deep/one/two/two-01.txt'`);
    await T.until('the guide of the folder holding the row lit', async () => (await T.js(`${GUIDE} return guide('#grp-files [data-path="deep/one/two"]')[3]`)).startsWith('rgb('));
    assert.deepEqual(await T.js(`${GUIDE} const g = guide('#grp-files [data-path="deep/one/two"]'); return [g.slice(0, 3), g[3] !== g[2] && g[3].startsWith('rgb('), guide('#grp-files [data-path="deep/one"]')[3]]`), [[true, true, 'rgb(57, 74, 72)'], true, ''], 'only that one, lit under its own chevron');
    fs.mkdirSync(path.join(fx.repo, 'w06-empty'));
    try {
      await T.js(`dispatchEvent(new Event('focus'))`);
      await T.until('the empty folder listed', `!!document.querySelector('#grp-files .ft-dir[data-path="w06-empty"]')`, 10000);
      await T.click('#grp-files .ft-dir[data-path="w06-empty"]');
      await T.until('its note', `document.querySelector('#grp-files .ft-dir[data-path="w06-empty"] + .tree-kids .ft-note')?.textContent === 'empty'`);
      assert.deepEqual(await T.js(`const note = document.querySelector('#grp-files .ft-dir[data-path="w06-empty"] + .tree-kids .ft-note'); return [getComputedStyle(note).backgroundImage, getComputedStyle(note.parentElement, '::before').content]`),
        ['none', 'none'], 'no guide beside an empty folder\'s note');
      await T.click('#grp-files .ft-dir[data-path="w06-empty"]');
    } finally { fs.rmSync(path.join(fx.repo, 'w06-empty'), { recursive: true, force: true }); }
    fs.mkdirSync(path.join(deep, 'chain', 'a', 'b'), { recursive: true });
    fs.writeFileSync(path.join(deep, 'chain', 'a', 'b', 'leaf.txt'), 'leaf\n');
    const row = (p) => `document.querySelector('#grp-files .ft-dir[data-path="${p}"]')?.querySelector('.ft-name').textContent`;
    try {
      await T.js(`dispatchEvent(new Event('focus'))`);
      await T.until('one row for chain/a/b', `${row('deep/chain/a/b')} === 'chain/a/b' && !document.querySelector('#grp-files .ft-dir[data-path="deep/chain"]')`, 10000);
      await T.js(`Settings.open('appearance')`);
      await T.until('the switch, on', `document.querySelector('[data-compact-folders]')?.getAttribute('aria-checked') === 'true'`);
      await T.click('[data-compact-folders]');
      await T.until('off: a row a folder', `${row('deep/chain')} === 'chain' && !document.querySelector('#grp-files .ft-dir[data-path="deep/chain/a/b"]')`, 10000);
      await T.click('[data-compact-folders]');
      await T.until('on again', `${row('deep/chain/a/b')} === 'chain/a/b'`, 10000);
      await T.openTab('code');
    } finally { fs.rmSync(path.join(deep, 'chain'), { recursive: true, force: true }); }
    await T.openTab('scm');
    await T.until('changes listed', `document.querySelectorAll('#grp-changes .scm-file').length >= 2`, 10000);
    assert.deepEqual([await T.js(`return ${pad('#grp-repos .scm-repo')}`), await T.js(`return ${pad('#grp-changes .scm-dir-row')}`), await T.js(`return ${pad('#grp-changes .scm-file')}`)], [24, 4, 16]);
    assert.deepEqual(await T.js(`${GUIDE} return guide('#grp-changes .scm-dir-row').slice(0, 2)`), [true, true], 'Source Control\'s folder guide under its chevron');
    assert.deepEqual(await T.js(`const box = document.querySelector('#scm-message').closest('[role=group]');
      return [!!box.closest('.tree-kids'), getComputedStyle(box).backgroundImage, [...document.querySelectorAll('#grp-changes .tree-kids')].filter((g) => getComputedStyle(g, '::before').content !== 'none').length]`),
      [false, 'none', 0], 'no guide line beside the commit box: only the changed files\' rows under it draw one');
    const langs = ['coffee', 'cpp', 'csharp', 'csp', 'css', 'cypher', 'dart', 'go', 'java', 'lua', 'perl', 'ruby'], monaco = path.join(fx.repo, 'desktop');
    for (const l of langs) {
      fs.mkdirSync(path.join(monaco, 'monaco', 'vs', 'basic-languages', l), { recursive: true });
      fs.writeFileSync(path.join(monaco, 'monaco', 'vs', 'basic-languages', l, `${l}.js`), `// ${l}\n`);
    }
    try {
      await T.js(`dispatchEvent(new Event('focus'))`);
      const chain = `[...document.querySelectorAll('#grp-changes .scm-dir-row')].find((r) => r.textContent.includes('basic-languages'))`;
      await T.until('desktop/monaco/vs/basic-languages as one row', `${chain}?.querySelector('.truncate').textContent === 'desktop/monaco/vs/basic-languages'`, 10000);
      assert.deepEqual(await T.js(`${GUIDE} const c = ${chain}; return [getComputedStyle(c).paddingLeft, guide('#grp-changes [data-fold="' + c.dataset.fold + '"]').slice(0, 2), getComputedStyle(c.nextElementSibling.querySelector('.scm-dir-row')).paddingLeft]`),
        ['4px', [true, true], '16px'], 'the chain at the top of Changes, its language folders one level in, their guide under its chevron');
      await shots('w06-scm-deep');
    } finally { fs.rmSync(monaco, { recursive: true, force: true }); }
    await T.js(`dispatchEvent(new Event('focus'))`);
    await T.until('the deep change gone', `![...document.querySelectorAll('#grp-changes .scm-dir-row')].some((r) => r.textContent.includes('basic-languages'))`, 10000);
    await T.openTab('code');
    await shots('w06-tree');
  });

  step('W7 Source Control as VS Code\'s: Repositories with branch and sync, Changes with its count, Staged Changes above the rest, folders as a tree, Open File, Discard and Stage under the pointer', async () => {
    fs.mkdirSync(path.join(fx.repo, 'docs', 'plan'), { recursive: true });
    fs.writeFileSync(path.join(fx.repo, 'docs', 'w07-guide.txt'), 'how crews are named\n');
    git('add', 'docs/w07-guide.txt');
    git('commit', '-q', '-m', 'add the w07 guide');
    const branch = git('branch', '--show-current').trim();
    git('checkout', '-q', '-b', 'w07-side');
    fs.writeFileSync(path.join(fx.repo, 'docs', 'side.txt'), 'side\n');
    git('add', 'docs/side.txt');
    git('commit', '-q', '-m', 'side work');
    git('checkout', '-q', branch);
    git('merge', '-q', '--no-ff', '-m', 'merge the side work', 'w07-side');
    fs.writeFileSync(path.join(fx.repo, 'docs', 'plan', 'steps.txt'), 'one\n');
    git('add', 'docs/plan/steps.txt');
    git('branch', '-q', '-u', 'w07-side');
    const exclude = path.join(fx.repo, '.git', 'info', 'exclude'), excluded = fs.existsSync(exclude) ? fs.readFileSync(exclude, 'utf8') : '';
    fs.writeFileSync(exclude, `${excluded}\n${git('ls-files', '--others', '--exclude-standard').split('\n').filter((p) => p && !p.startsWith('app/')).map((p) => `/${p}`).join('\n')}\n`);
    try {
      await T.openTab('scm');
      await T.js(`dispatchEvent(new Event('focus'))`);
      const rows = (box) => `[...document.querySelectorAll('${box} .tree-row')].map((r) => { const c = r.cloneNode(true); c.querySelectorAll('.icon, .ft-chip').forEach((i) => i.remove()); return c.textContent; }).join(' / ')`;
      const repoLine = `${path.basename(fx.repo)}${branch}*1↑`;
      await T.until('Repositories: the repository, its branch with the changed mark, one commit to push; Changes, its count: the staged file in Staged Changes, then the others, in folders, a lone folder\'s folder on its row',
        `[${rows('#grp-repos')}, document.querySelector('.group[data-group="changes"] .fold-count')?.textContent, ${rows('#grp-changes')}].join(' | ') === ${JSON.stringify(`${repoLine} | 3 | Staged Changes1 / docs/plan / steps.txtA / Changes2 / app / names.jsU / reminders.jsM`)}`, 10000);
      assert.ok(await T.js(`return document.querySelector('#grp-repos .scm-repo').classList.contains('current')`), 'the one repository is the one shown');
      const acts = `[...document.querySelectorAll('#grp-changes .scm-file[data-path="app/reminders.js"] .scm-act')]`;
      assert.equal(await T.js(`return getComputedStyle(document.querySelector('#grp-changes .scm-file[data-path="app/reminders.js"] .scm-acts')).display`), 'none', 'hidden at rest');
      await hover('#grp-changes .scm-file[data-path="app/reminders.js"]');
      assert.deepEqual(await T.js(`return ${acts}.map((b) => [b.getAttribute('aria-label'), b.getBoundingClientRect().width > 0])`), [['Open File', true], ['Discard Changes', true], ['Stage Changes', true]]);
      assert.equal(await T.js(`return document.querySelectorAll('#side button[aria-label="Commit"]').length`), 1, 'the repository has its one Commit');
      await T.js(`${acts}[0].click()`);
      await T.until('Open File: the file itself in the editor', `D.code?.getModel()?.uri.path === '/app/reminders.js'`, 10000);
      await T.js(`document.querySelector('#grp-changes .scm-file[data-path="app/reminders.js"]').click()`);
      await T.until('the row itself opens its change', `document.querySelector('.doc-tab.on [data-part=note]')?.textContent === 'Working Tree'`, 10000);
      await shots('w07-scm');
    } finally {
      fs.writeFileSync(exclude, excluded);
      git('rm', '-q', '--cached', 'docs/plan/steps.txt');
      git('branch', '-q', '--unset-upstream');
      git('branch', '-q', '-D', 'w07-side');
      fs.rmSync(path.join(fx.repo, 'docs', 'plan'), { recursive: true });
    }
    await T.js(`dispatchEvent(new Event('focus'))`);
    await T.until('only the two changes again', `document.querySelectorAll('#grp-changes .scm-file').length === 2`);
  });

  step('W8 Search: the box and the count line stay put while the results scroll under them; file and match rows 24px, a match a level deeper with its words lit; Dismiss under the pointer; Open in editor shows the results in a tab', async () => {
    const dir = path.join(fx.repo, 'zoo');
    fs.mkdirSync(dir, { recursive: true });
    for (let f = 1; f <= 4; f++) fs.writeFileSync(path.join(dir, `pen-${f}.txt`), Array.from({ length: 20 }, (_, i) => `line ${i + 1} has a quokka in it\n`).join(''));
    await T.openTab('search');
    await T.js(`const i = document.querySelector('#search-panel .sr-q'); i.value = 'quokka'; i.dispatchEvent(new Event('input', { bubbles: true }))`);
    const said = `document.querySelector('#search-panel .sr-said').textContent`;
    await T.until('found', `${said} === '80 results in 4 files'`);
    const [file, hit] = await T.js(`const f = document.querySelector('#search-panel .sr-file'), m = document.querySelector('#search-panel .sr-hit');
      return [f, m].map((r) => [r.getBoundingClientRect().height, parseFloat(getComputedStyle(r).paddingLeft), Math.round(r.querySelector('.tree-twisty').getBoundingClientRect().left), Math.round((r.querySelector('.sr-n') || r.querySelector('.ft-icon')).getBoundingClientRect().left)])`);
    assert.deepEqual([file[0], hit[0]], [24, 24], 'both rows 24px');
    assert.equal(hit[1] - file[1], 12, 'a match 12px deeper than its file');
    assert.equal(hit[3] - file[2], 32, `its words start 32px right of the file's chevron ${JSON.stringify([file, hit])}`);
    assert.equal(await T.js(`return getComputedStyle(document.querySelector('#search-panel .sr-match')).backgroundColor`), 'rgb(80, 71, 17)', 'the match on the warn container of the theme');
    assert.equal(await T.js(`return document.querySelector('#search-panel .sr-count').textContent`), '20', 'a count badge per file');
    const place = `${SCROLLER} const head = document.querySelector('#search-panel .sr-head'), sc = scroller(head), first = document.querySelector('#search-panel .sr-hit');
      return [Math.round(head.getBoundingClientRect().top - sc.getBoundingClientRect().top), Math.round(document.querySelector('#search-panel .sr-said').getBoundingClientRect().top), Math.round(first.getBoundingClientRect().top), sc.scrollTop]`;
    const before = await T.js(place);
    await T.js(`${SCROLLER} const sc = scroller(document.querySelector('#search-panel .sr-results')); sc.scrollTop += 600; sc.dispatchEvent(new Event('scroll'))`);
    await T.sleep(200);
    const after = await T.js(place);
    assert.ok(after[3] > before[3], `the side bar scrolled (${before[3]} → ${after[3]})`);
    assert.equal(after[0], 0, 'the box sits at the top of the scrolling box');
    assert.ok(after[2] < before[2] - 300, 'the results moved up');
    assert.ok(after[1] <= before[1] + 1, 'the count line stays in view at the top');
    assert.ok(await T.js(`const s = document.querySelector('#search-panel .sr-said').getBoundingClientRect(), h = document.querySelector('#search-panel .sr-head').getBoundingClientRect(); return s.top >= h.top && s.bottom <= h.bottom`), 'the count line is part of what stays');
    await shots('w08-search');
    await T.js(`${SCROLLER} scroller(document.querySelector('#search-panel .sr-results')).scrollTop = 0`);
    await hover('#search-panel .sr-hit');
    await T.js(`document.querySelector('#search-panel .sr-hit [aria-label="Dismiss"]').click()`);
    await T.until('one fewer', `${said} === '79 results in 4 files'`);
    await T.js(`document.querySelector('#search-panel .sr-file [aria-label="Dismiss"]').click()`);
    await T.until('a whole file fewer', `${said} === '60 results in 3 files'`);
    await T.click('#search-panel .sr-open');
    await T.until('the results in a tab', `[...document.querySelectorAll('.sre')].some((e) => e.getBoundingClientRect().width > 0 && e.querySelectorAll('.sre-line').length === 60)`, 10000);
    assert.equal(await T.js(`return [...document.querySelectorAll('.sre')].find((e) => e.getBoundingClientRect().width > 0).querySelector('.sre-said').textContent`), '60 results in 3 files');
    await T.shot('w08-results-editor-1600');
    await T.js(`const i = document.querySelector('#search-panel .sr-q'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true }))`);
    fs.rmSync(dir, { recursive: true });
  });

  step('W9 trees: while a deep tree scrolls, the folders its top row sits in stay at the top with a shadow, and a click on one goes back to it; Files shows git\'s word: names coloured, M and U at the right, a dot on a folder holding changes, ignored files dimmed', async () => {
    await T.openTab('code');
    await T.until('the deep tree is open', `!!document.querySelector('#grp-files [data-path="deep/one/two/three/four/five/five-40.txt"]')`);
    await T.js(`${SCROLLER} const r = document.querySelector('#grp-files [data-path="deep/one/two/three/four/five/five-40.txt"]'), sc = scroller(r);
      sc.scrollTop += r.getBoundingClientRect().top - sc.getBoundingClientRect().top - 300; sc.dispatchEvent(new Event('scroll'))`);
    await T.until('five folders stuck at the top', `[...document.querySelectorAll('#grp-files .tree-sticky .ft-name')].map((n) => n.textContent).join('/') === 'deep/one/two/three/four'`);
    assert.deepEqual(await T.js(`${SCROLLER} const s = document.querySelector('#grp-files .tree-sticky'), sc = scroller(s.parentElement); return [Math.round(s.getBoundingClientRect().top - sc.getBoundingClientRect().top), s.getBoundingClientRect().height, getComputedStyle(s, '::after').boxShadow]`),
      [0, 120, 'rgba(0, 0, 0, 0.4) 0px 6px 6px -6px inset'], 'at the top of the scrolling box, 5 rows of 24px, a shadow under them');
    assert.deepEqual(await T.js(`const s = document.querySelector('#grp-files .tree-sticky'); return [[...s.querySelectorAll('.tree-row')].map((r) => getComputedStyle(r).backgroundImage), getComputedStyle(s).backgroundColor !== 'rgba(0, 0, 0, 0)', +getComputedStyle(s).zIndex > 0]`),
      [Array(5).fill('none'), true, true], 'the stuck folders draw no guides and cover the rows\' guides under them');
    await shots('w09-sticky');
    await T.js(`[...document.querySelectorAll('#grp-files .tree-sticky .ft-row')].find((r) => r.dataset.path === 'deep/one/two').click()`);
    await T.until('the click goes back to that folder, right under its parents', () => T.js(`${SCROLLER} const r = document.querySelector('#grp-files .ft-row:not(.tree-sticky *)[data-path="deep/one/two"]'), sc = scroller(r);
      return Math.abs(r.getBoundingClientRect().top - sc.getBoundingClientRect().top - 48) < 2 && document.activeElement === r`));
    fs.writeFileSync(path.join(fx.repo, '.gitignore'), 'build.log\n');
    fs.writeFileSync(path.join(fx.repo, 'build.log'), 'noise\n');
    try {
      await T.js(`${SCROLLER} scroller(document.querySelector('#grp-files .ft')).scrollTop = 0`);
      await T.click('#grp-files .ft-dir[data-path="deep"]');
      await T.js(`dispatchEvent(new Event('focus'))`);
      await T.until('the letters', `document.querySelector('#grp-files [data-path="build.log"]')?.dataset.git === 'ignored'`);
      if (await T.js(`return document.querySelector('#grp-files .ft-dir[data-path="app"]').getAttribute('aria-expanded') !== 'true'`)) await T.click('#grp-files .ft-dir[data-path="app"]');
      await T.until('app open', `!!document.querySelector('#grp-files [data-path="app/names.js"]')`);
      const look = (p) => `(() => { const r = document.querySelector('#grp-files [data-path="${p}"]'), g = r.querySelector('.ft-git'); return [r.dataset.git || null, g.textContent, getComputedStyle(r.querySelector('.ft-name')).color, getComputedStyle(g, '::before').width]; })()`;
      assert.deepEqual(await T.js(`return [${look('app/names.js')}, ${look('app/reminders.js')}, ${look('app')}, ${look('build.log')}, ${look('.gitignore')}]`), [
        ['U', 'U', 'rgb(115, 201, 145)', 'auto'], ['M', 'M', 'rgb(226, 192, 141)', 'auto'], ['M', '', 'rgb(226, 192, 141)', '6px'],
        ['ignored', '', 'oklab(0.654 -0.0215106 -0.00209597)', 'auto'], ['U', 'U', 'rgb(115, 201, 145)', 'auto']]);
      await shots('w09-git');
    } finally {
      fs.rmSync(path.join(fx.repo, '.gitignore'));
      fs.rmSync(path.join(fx.repo, 'build.log'));
      fs.rmSync(deep, { recursive: true });
      const exclude = path.join(fx.repo, '.git', 'info', 'exclude');
      fs.writeFileSync(exclude, fs.readFileSync(exclude, 'utf8').replace('\n/deep/\n', ''));
      await T.js(`dispatchEvent(new Event('focus'))`);
    }
  });

  step('W10 Files actions: a folder\'s right-click menu (New File, New Folder, Copy Path, Copy Relative Path, Rename, Delete); New Folder asks a name, Rename edits the name in its row (F2 too) and its open tab follows; a file dragged onto a folder moves there; Delete asks first', async () => {
    const acts = path.join(fx.repo, 'acts');
    fs.mkdirSync(path.join(acts, 'src'), { recursive: true });
    fs.mkdirSync(path.join(acts, 'tests'), { recursive: true });
    fs.writeFileSync(path.join(acts, 'src', 'retry.ts'), 'export {};\n');
    fs.writeFileSync(path.join(acts, 'tests', 'a.test.ts'), 'test\n');
    const row = (p) => `document.querySelector('#grp-files .ft-row:not(.tree-sticky *)[data-path="${p}"]')`;
    const open = async (p) => { await T.until(`${p} listed`, `!!${row(p)}`, 10000); if (await T.js(`return ${row(p)}.getAttribute('aria-expanded') !== 'true'`)) await T.click(`#grp-files [data-path="${p}"]`); };
    let newest = '';
    const menu = async (p) => {
      await T.js(`const r = ${row(p)}.getBoundingClientRect(); ${row(p)}.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: r.top + 10 }))`);
      newest = `[...document.querySelectorAll('[role=menu][aria-label="Actions on ${p}"]')].at(-1)`;
      await T.until('the menu', `!!${newest}`);
      return T.js(`return [...${newest}.querySelectorAll('[role=menuitem] span.flex-1')].map((s) => s.textContent)`);
    };
    const pick = (label) => T.js(`[...${newest}.querySelectorAll('[role=menuitem]')].find((b) => b.querySelector('span.flex-1')?.textContent === ${JSON.stringify(label)}).click()`);
    const press = (label) => T.js(`[...document.querySelectorAll('dialog[open] button')].find((b) => b.textContent === ${JSON.stringify(label)}).click()`);
    try {
      await T.openTab('code');
      await T.js(`dispatchEvent(new Event('focus'))`);
      for (const p of ['acts', 'acts/src', 'acts/tests']) await open(p);
      assert.deepEqual(await menu('acts/tests'), ['New File', 'New Folder', 'Copy Path', 'Copy Relative Path', 'Rename', 'Delete']);
      await pick('New Folder');
      const NAMING = `document.querySelector('#grp-files .ft-renaming input')`;
      await T.until('an empty name box at the top of that folder, with the keyboard, no dialog', `(() => { const i = ${NAMING}, box = i?.closest('.ft-row'); return i && i.value === '' && document.activeElement === i && box.previousElementSibling === null && box.parentElement === ${row('acts/tests')}.nextElementSibling && !document.querySelector('dialog[open]'); })()`);
      await T.shot('w10-new-folder-inline');
      await T.wc.insertText('more');
      T.key('Enter');
      await T.until('the folder made and listed', () => fs.existsSync(path.join(acts, 'tests', 'more')));
      await T.until('the name box gone', `!${NAMING}`);
      await T.js(`const r = document.querySelector('#grp-files').getBoundingClientRect(); document.querySelector('#grp-files .ft').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: r.bottom - 4 }))`);
      newest = `[...document.querySelectorAll('[role=menu][aria-label="Actions on the task folder"]')].at(-1)`;
      await T.until('empty space has the task folder\'s menu', `!!${newest}`);
      assert.deepEqual(await T.js(`return [...${newest}.querySelectorAll('[role=menuitem] span.flex-1')].map((s) => s.textContent)`), ['New File', 'New Folder', 'Copy Path']);
      T.key('Escape');
      await T.until('the menu closed', `!${newest}?.getClientRects().length`);
      await T.until('listed', `!!${row('acts/tests/more')}`, 10000);
      await T.sleep(500);
      const drag = (type, p) => `${row(p)}.dispatchEvent(new DragEvent('${type}', { bubbles: true, cancelable: true, dataTransfer: window.dt }))`;
      await T.js(`window.dt = new DataTransfer(); ${drag('dragstart', 'acts/src/retry.ts')}; ${drag('dragover', 'acts/tests')}`);
      assert.deepEqual(await T.js(`return [${row('acts/src/retry.ts')}.classList.contains('opacity-38'), ${row('acts/tests')}.hasAttribute('data-drop'), ${row('acts/src')}.hasAttribute('data-drop')]`), [true, true, false]);
      await T.js(`${drag('drop', 'acts/tests')}; ${drag('dragend', 'acts/src/retry.ts')}`);
      await T.until('moved into the folder', () => fs.existsSync(path.join(acts, 'tests', 'retry.ts')) && !fs.existsSync(path.join(acts, 'src', 'retry.ts')));
      await T.until('the tree shows it there', `!!${row('acts/tests/retry.ts')} && !${row('acts/src/retry.ts')} && !document.querySelector('#grp-files [data-drop]')`);
      await T.click(`#grp-files [data-path="acts/tests/retry.ts"]`);
      await T.until('open in a tab', `!!document.querySelector('.doc-tab[data-key="file:acts/tests/retry.ts"]') && !!G.get(S.layout.focus)?.code?.getModel()`, 10000);
      await T.js(`prefs.autoSave = false; G.get(S.layout.focus).code.getModel().setValue('export const edited = 1;\\n'); return 1`);
      await T.js(`const r = document.querySelector('#grp-editors [data-key="file:acts/tests/retry.ts"]'), b = r.getBoundingClientRect(); r.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 20, clientY: b.top + 5 }))`);
      await T.until('an open editor\'s row has its tab\'s menu', `[...document.querySelectorAll('[role=menu][aria-label="The tab retry.ts"]')].some((m) => m.getClientRects().length)`);
      T.key('Escape');
      await menu('acts/tests/retry.ts');
      await pick('Rename');
      const FIELD = `document.querySelector('#grp-files .ft-renaming input')`;
      await T.until('the name is a box in its row, the part before the dot picked, no dialog', `(() => { const i = ${FIELD}; return i && document.activeElement === i && i.value.slice(i.selectionStart, i.selectionEnd) === 'retry' && !document.querySelector('dialog[open]'); })()`);
      await T.shot('w10-rename-inline');
      await T.wc.insertText('backoff');
      T.key('Enter');
      await T.until('renamed', () => fs.existsSync(path.join(acts, 'tests', 'backoff.ts')) && !fs.existsSync(path.join(acts, 'tests', 'retry.ts')));
      await T.until('its tab follows with the edits kept', `!!document.querySelector('.doc-tab[data-key="file:acts/tests/backoff.ts"]') && !document.querySelector('.doc-tab[data-key="file:acts/tests/retry.ts"]') && isDirty('file:acts/tests/backoff.ts')`, 10000);
      await T.until('the tree shows the new name', `!!${row('acts/tests/backoff.ts')}`, 10000);
      await T.sleep(500);
      await T.until('the row has the keyboard', `(${row('acts/tests/backoff.ts')}?.focus(), document.activeElement === ${row('acts/tests/backoff.ts')})`);
      T.key('F2');
      await T.until('F2 starts a rename too', `!!${FIELD}`);
      T.key('Escape');
      await T.until('Esc ends it, the name unchanged', `!${FIELD} && !!document.querySelector('#grp-files .ft-row[data-path="acts/tests/backoff.ts"]:not([hidden])')`);
      await T.js(`prefs.autoSave = true; const k = 'file:acts/tests/backoff.ts', rt = D.open.get(k); rt.saved = rt.model.getAlternativeVersionId(); closeTab(k, Layout.groupOf(S.layout, k).id); return 1`);
      await menu('acts/tests');
      await pick('Delete');
      await T.until('asked first', `document.querySelector('dialog[open] h2')?.textContent === 'Delete tests?'`);
      assert.ok(fs.existsSync(path.join(acts, 'tests')), 'nothing gone before the yes');
      await press('Delete');
      await T.until('deleted', () => !fs.existsSync(path.join(acts, 'tests')));
    } finally {
      fs.rmSync(acts, { recursive: true, force: true });
      await T.js(`dispatchEvent(new Event('focus'))`);
    }
  });
};
