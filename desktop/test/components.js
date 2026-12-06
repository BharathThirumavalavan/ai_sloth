const path = require('node:path');
const assert = require('node:assert/strict');
const { app, BrowserWindow } = require('electron');
const { driver, sleep, drawnRgb } = require('./drive');

const GALLERY = path.join(__dirname, '../renderer/components/gallery.html');
const SECTIONS = ['bubble', 'approval', 'link-chip', 'activity-line', 'table', 'chat-input', 'reply', 'badges', 'button', 'icon-button', 'fab-menu', 'button-group',
  'chip-filter', 'chip-assist', 'chip-input', 'text-field', 'dropdown', 'chip-status', 'switch', 'checkbox', 'radio-list', 'list', 'rail', 'tabs', 'editor-tab', 'header', 'brand', 'card', 'floating-card', 'menu',
  'dialog', 'tooltip', 'divider', 'avatar', 'elevation', 'agent-row', 'agents-chip', 'stage-list', 'stage-card', 'board', 'status-bar', 'search-field', 'approval-card', 'rules', 'review-comment', 'status-line',
  'dock-card', 'step-rail', 'decision-row', 'segment-bar', 'message-list'];
const SETTLE = 900;
const sameColour = (got, want) => assert.ok(got[3] === want[3] && got.slice(0, 3).every((v, i) => Math.abs(v - want[i]) <= 8), `${got} is not ${want}`);

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1200, height: 900, show: false, webPreferences: { offscreen: true, backgroundThrottling: false } });
  const errors = [];
  win.webContents.on('console-message', (e) => { if (e.level === 'error') errors.push(e.message); });
  await win.loadFile(GALLERY);
  const { js, key, until } = driver(win.webContents);
  const step = async (name, fn) => { await fn(); console.log(`ok  ${name}`); };
  try {
    await js('await document.fonts.ready');
    await js(`window.__rgba = (c) => { const x = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d'); x.fillStyle = c; x.fillRect(0, 0, 1, 1); return [...x.getImageData(0, 0, 1, 1).data]; }`);
    await js(`window.__rgb = ${drawnRgb}`);

    await step('every component is on the page, with no errors', async () => {
      assert.deepEqual(await js(`return [...document.querySelectorAll('#gallery > section')].map((s) => s.dataset.component)`), SECTIONS);
      assert.deepEqual(errors, []);
    });

    await step('theme: the default four base colours give today\'s roles; a new primary and background remake the roles made from them', async () => {
      const shown = (attr, value, prop) => js(`const p = document.body.appendChild(document.createElement('i')); p.setAttribute('${attr}', '${value}'); const c = __rgb(getComputedStyle(p).${prop}); p.remove(); return c`);
      const roles = (names) => Promise.all(names.map((n) => shown('style', `color: var(--color-${n})`, 'color')));
      const hex = (list) => list.map((x) => `rgb(${[0, 2, 4].map((i) => parseInt(x.slice(i, i + 2), 16)).join(', ')})`);
      const TODAY = { surface: '0e1514', 'surface-container-low': '161d1c', 'surface-container-highest': '2e3635', 'on-surface': 'dfe3e3', outline: '829592', primary: '80d5cf',
        'on-primary': '003936', 'primary-container': '00534f', 'on-primary-container': 'b4ede9', 'secondary-container': '314a48', green: 'c1f369', 'on-green': '1d3900' };
      assert.deepEqual(await roles(Object.keys(TODAY)), hex(Object.values(TODAY)));
      await js(`document.documentElement.style.setProperty('--theme-primary', '#6750a4'); document.documentElement.style.setProperty('--theme-background', '#1c1b1f')`);
      const alt = [await roles(['on-primary', 'primary-container', 'on-primary-container', 'surface-container-low', 'on-surface', 'secondary']), await shown('class', 'bg-primary-container', 'backgroundColor')];
      await js(`document.documentElement.removeAttribute('style')`);
      assert.deepEqual(alt, [hex(['f1e2ff', '4b2f85', 'e3d5ff', '252328', 'e3e2e4', 'b0ccc9']), hex(['4b2f85'])[0]], 'a dark primary takes light text; secondary stays as it was');
    });

    await step('state layers: 8% hover, 10% focus and pressed, none when disabled; focus ring 3px primary', async () => {
      const layers = await js(`return [...document.querySelectorAll('#sec-button button')].slice(0, 5)
        .map((b) => [getComputedStyle(b, '::before').opacity, getComputedStyle(b).outlineStyle, getComputedStyle(b).outlineWidth])`);
      assert.deepEqual(layers, [['0', 'none', '3px'], ['0.08', 'none', '3px'], ['0.1', 'solid', '3px'], ['0.1', 'none', '3px'], ['0', 'none', '3px']]);
    });

    await step('disabled filled button: on-surface at 12% behind 38% text', async () => {
      const [bg, fg] = await js(`const b = document.querySelectorAll('#sec-button button')[4]; return [__rgba(getComputedStyle(b).backgroundColor), __rgba(getComputedStyle(b).color)]`);
      sameColour(bg, [225, 227, 227, 31]);
      sameColour(fg, [225, 227, 227, 97]);
    });

    await step('the press morph: a 28px pill goes to 8px corners while held and springs back to 14px', async () => {
      await js(`window.__b = document.querySelector('#sec-button button'); __b.dispatchEvent(new PointerEvent('pointerdown'))`);
      await sleep(SETTLE);
      assert.equal(await js('return getComputedStyle(__b).borderTopLeftRadius'), '8px');
      await js(`__b.dispatchEvent(new PointerEvent('pointerup'))`);
      await sleep(SETTLE);
      assert.equal(await js('return [__b.style.borderRadius, Math.min(parseFloat(getComputedStyle(__b).borderTopLeftRadius), __b.offsetHeight / 2)].join()'), ',14');
    });

    await step('the press is smooth: it never dips under 8px on its way (no bounce)', async () => {
      const low = await js(`const b = document.querySelectorAll('#sec-button button')[5]; b.dispatchEvent(new PointerEvent('pointerdown'));
        let low = 99; const t0 = performance.now();
        while (performance.now() - t0 < 500) { low = Math.min(low, parseFloat(getComputedStyle(b).borderTopLeftRadius)); await new Promise((r) => requestAnimationFrame(r)); }
        b.dispatchEvent(new PointerEvent('pointerup')); return low`);
      assert.ok(low >= 7.95 && low <= 8.05, `lowest radius ${low}: 14 to 8 on a critically damped spring stops at 8`);
    });

    await step('button shapes, M3 Expressive: round at rest, medium corners while selected, small ones while pressed; a floating button keeps its large corners; a connected group tightens its inner corners to 8px and squares the picked one', async () => {
      const got = await js(`const wait = () => new Promise((r) => setTimeout(r, ${SETTLE}));
        const shape = (b) => { const s = getComputedStyle(b); return ['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomRightRadius', 'borderBottomLeftRadius'].map((k) => Math.min(parseFloat(s[k]), b.offsetHeight / 2)).join(' '); };
        const held = async (b) => { b.dispatchEvent(new PointerEvent('pointerdown')); await wait(); const s = shape(b); b.dispatchEvent(new PointerEvent('pointerup')); await wait(); return s; };
        const states = async (b, toggle) => { document.body.append(b); const out = [shape(b), await held(b)]; if (toggle) { b.click(); await wait(); out.push(shape(b), await held(b)); } b.remove(); return out.join(' | '); };
        const out = {};
        for (const variant of ['filled', 'tonal', 'elevated', 'outlined', 'error', 'text', 'quiet', 'floating']) for (const size of [28, 32, 40]) out[variant + ' ' + size] = await states(M3.button({ label: 'Go', variant, size }));
        for (const variant of ['standard', 'filled', 'tonal', 'outlined', 'quiet']) {
          out['icon ' + variant] = await states(M3.iconButton({ icon: 'star', label: 'Star', variant }));
          out['icon toggle ' + variant] = await states(M3.iconButton({ icon: 'star', label: 'Star', variant, toggle: true }), true);
        }
        const card = M3.approvalCard({ steps: ['One'] }); document.body.append(card);
        const yes = card.querySelector('[aria-pressed]'); out.choice = [shape(yes), await held(yes)].join(' | '); yes.click(); await wait(); out.choice += ' | ' + shape(yes); card.remove();
        const group = M3.segmented({ options: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }, { id: 'c', label: 'C' }], selected: 'a', label: 'Pick', onChange: () => {} }); document.body.append(group);
        const g = [...group.children], all = () => g.map(shape).join(' / ');
        out.group = all(); out.groupHeld = await held(g[1]); g[2].click(); await wait(); out.groupPicked = all(); group.remove();
        return out`);
      const want = {};
      for (const v of ['filled', 'tonal', 'elevated', 'outlined', 'error', 'text', 'quiet']) for (const [size, r] of [[28, 14], [32, 16], [40, 20]]) want[`${v} ${size}`] = `${r} ${r} ${r} ${r} | 8 8 8 8`;
      for (const [size, r] of [[28, 14], [32, 16], [40, 16]]) want[`floating ${size}`] = `${r} ${r} ${r} ${r} | ${r} ${r} ${r} ${r}`;
      for (const v of ['standard', 'filled', 'tonal', 'outlined', 'quiet']) { want[`icon ${v}`] = '14 14 14 14 | 8 8 8 8'; want[`icon toggle ${v}`] = '14 14 14 14 | 8 8 8 8 | 12 12 12 12 | 8 8 8 8'; }
      Object.assign(want, { choice: '14 14 14 14 | 8 8 8 8 | 12 12 12 12', group: '12 12 12 12 / 8 8 8 8 / 8 14 14 8', groupHeld: '8 8 8 8', groupPicked: '14 8 8 14 / 8 8 8 8 / 12 12 12 12' });
      assert.deepEqual(got, want);
    });

    await step('a list row selected: the old pill shrinks away, the new one grows to the full row', async () => {
      const r = await js(`const tree = document.querySelector('#tree-demo [role=tree]'); tree.select('types'); await new Promise((r) => setTimeout(r, ${SETTLE}));
        const row = (id) => tree.querySelector('[data-id=' + id + ']');
        const pill = (id) => row(id).querySelector('.rounded-full.h-full');
        return [row('app').getAttribute('aria-selected'), row('types').getAttribute('aria-selected'), pill('app').getBoundingClientRect().width, pill('types').getBoundingClientRect().width === row('types').getBoundingClientRect().width,
          __rgb(getComputedStyle(pill('types')).backgroundColor)]`);
      assert.deepEqual(r, ['false', 'true', 0, true, 'rgb(0, 83, 79)'], 'the selected row on the tonal teal');
    });

    await step('the rail: the active pill moves to the clicked item and its icon fills; the pill is the tonal teal, not the filled one', async () => {
      const r = await js(`const rail = document.querySelector('#rail-demo nav'); rail.querySelector('[data-id=search]').click(); await new Promise((r) => setTimeout(r, ${SETTLE}));
        const it = rail.querySelector('[data-id=search]'), pill = it.querySelector('.rounded-full.h-full');
        return [it.getAttribute('aria-current'), it.querySelector('.icon').classList.contains('icon-filled'), pill.getBoundingClientRect().width,
          rail.querySelector('[data-id=files] .rounded-full.h-full').getBoundingClientRect().width, __rgb(getComputedStyle(pill).backgroundColor), __rgb(getComputedStyle(it.querySelector('.icon')).color)]`);
      assert.deepEqual(r, ['page', true, 40, 0, 'rgb(0, 83, 79)', 'rgb(180, 237, 233)']);
    });

    await step('tabs: the pill slides to the chosen tab and takes its width', async () => {
      const r = await js(`const t = document.querySelector('#tabs-demo [role=tablist]'); t.setActive('tokens'); await new Promise((r) => setTimeout(r, ${SETTLE}));
        const b = t.querySelector('[data-id=tokens]'), p = t.firstElementChild.getBoundingClientRect(), q = b.getBoundingClientRect();
        return [b.getAttribute('aria-selected'), Math.abs(Math.round(p.left - q.left)), Math.abs(Math.round(p.width - q.width))]`);
      assert.deepEqual(r, ['true', 0, 0]);
    });

    await step('filter chip: selecting it fills it with primary-container and grows its check', async () => {
      const r = await js(`const c = document.querySelector('#sec-chip-filter button'); c.click(); await new Promise((r) => setTimeout(r, ${SETTLE}));
        return [c.getAttribute('aria-pressed'), __rgb(getComputedStyle(c).backgroundColor), c.firstElementChild.getBoundingClientRect().width]`);
      assert.deepEqual(r, ['true', 'rgb(0, 83, 79)', 18]);
    });

    await step('filter chip size medium is 28px tall, the small one 24px; a bubble aligned center sits centred whoever sent it', async () => {
      const r = await js(`const row = document.body.appendChild(Object.assign(document.createElement('div'), { className: 'flex h-24 flex-col' }));
        const els = [M3.filterChip({ label: 'a' }), M3.filterChip({ label: 'b', size: 'medium' }), M3.messageBubble({ from: 'user', content: 'c', align: 'center' }), M3.messageBubble({ from: 'user', content: 'd' })];
        row.append(...els); const out = [els[0].offsetHeight, els[1].offsetHeight, getComputedStyle(els[2]).alignSelf, getComputedStyle(els[3]).alignSelf]; row.remove(); return out`);
      assert.deepEqual(r, [24, 28, 'center', 'flex-end']);
    });

    await step('input chip: its icon, its label, and a × that reaches onRemove only', async () => {
      const r = await js(`let removed = 0; const c = M3.inputChip({ label: 'web', icon: 'folder', onRemove: () => removed++ }); document.body.append(c);
        c.querySelector('button').click(); const out = [c.textContent, c.querySelector('button').getAttribute('aria-label'), removed]; c.remove(); return out`);
      assert.deepEqual(r, ['folderwebclose', 'Remove web', 1]);
    });

    await step('text field: its label names the input, typing reaches onInput, a multiline one is a code textarea', async () => {
      const r = await js(`const typed = []; const f = M3.textField({ label: 'Task', value: 'a', onInput: (v) => typed.push(v) }), t = M3.textField({ label: 'Its content', rows: 3, mono: true });
        document.body.append(f, t); f.input.value = 'ab'; f.input.dispatchEvent(new Event('input'));
        const out = [f.input.getAttribute('aria-label'), typed, t.input.tagName, t.input.rows, getComputedStyle(t.input).fontFamily.startsWith('"JetBrains Mono"')]; f.remove(); t.remove(); return out`);
      assert.deepEqual(r, ['Task', ['ab'], 'TEXTAREA', 3, true]);
    });
    await step('filled text field: a pill with its label inside', async () => {
      const r = await js(`const f = M3.textField({ variant: 'filled', label: 'Name', value: 'docs' });
        document.body.append(f); const out = [f.input.tagName, f.input.value, f.firstElementChild.firstChild.textContent, getComputedStyle(f).borderTopLeftRadius]; f.remove(); return out`);
      assert.deepEqual(r, ['INPUT', 'docs', 'Name', '28px']);
    });

    const MODEL_MENU = `const menu = () => document.querySelector('[role=menu][aria-label=Model]'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const rows = () => [...menu().querySelectorAll('[role=menuitemradio]')].map((x) => [x.querySelector('.flex-1').textContent, x.getAttribute('aria-checked'), !!x.querySelector('.icon'), document.activeElement === x]);`;
    await step('dropdown: a click opens the menu under it, as wide, the value\'s row in primary with a check and the keyboard on it', async () => {
      const r = await js(`${MODEL_MENU}
        const f = M3.dropdown({ variant: 'filled', label: 'Model', options: [['opus', 'Opus'], ['sonnet', 'Sonnet'], ['haiku', 'Haiku']], value: 'sonnet', onChange: (v) => __dd.push('onChange ' + v) });
        f.id = 'dd-test'; Object.assign(f.style, { position: 'fixed', top: '40px', left: '40px', width: '240px', zIndex: 60 }); document.body.append(f);
        const shown = [f.value, f.textContent, f.getAttribute('aria-expanded')];
        f.click(); await wait(${SETTLE});
        const fr = f.getBoundingClientRect(), mr = menu().getBoundingClientRect(), picked = menu().querySelector('[aria-checked=true]');
        return [shown, f.getAttribute('aria-expanded'), rows(), __rgb(getComputedStyle(picked).color), Math.round(mr.top - fr.bottom), Math.round(mr.width) >= 240]`);
      assert.deepEqual(r, [['sonnet', 'ModelSonnetexpand_more', 'false'], 'true',
        [['Opus', 'false', false, false], ['Sonnet', 'true', true, true], ['Haiku', 'false', false, false]], 'rgb(128, 213, 207)', 4, true]);
    });
    await step('dropdown: Down moves, a letter jumps, Enter picks (value, change event, onChange) and the keyboard goes back to the field', async () => {
      await js(`window.__dd = []; const f = document.getElementById('dd-test'); f.addEventListener('change', () => __dd.push('change ' + f.value))`);
      win.webContents.focus();
      await sleep(200);
      const focused = () => js(`${MODEL_MENU} return rows().findIndex((x) => x[3])`);
      key('Down');
      await until('Down moves to Haiku', async () => (await focused()) === 2);
      key('o');
      await until('o jumps to Opus', async () => (await focused()) === 0);
      key('Enter');
      await sleep(SETTLE);
      const r = await js(`const f = document.getElementById('dd-test'); return [f.value, f.textContent, __dd, f.getAttribute('aria-expanded'), document.activeElement === f, !!document.querySelector('[role=menu][aria-label=Model]')]`);
      assert.deepEqual(r, ['opus', 'ModelOpusexpand_more', ['change opus', 'onChange opus'], 'false', true, false]);
    });
    await step('dropdown: Down on the field opens it on the value; Escape closes it and keeps the value', async () => {
      key('Down');
      await until('open, the keyboard on Opus', `document.activeElement === document.querySelector('[role=menu][aria-label=Model] [aria-checked=true]')`);
      key('Escape');
      await sleep(SETTLE);
      const r = await js(`const f = document.getElementById('dd-test'); return [f.value, !!document.querySelector('[role=menu][aria-label=Model]'), document.activeElement === f, f.getAttribute('aria-expanded')]`);
      assert.deepEqual(r, ['opus', false, true, 'false']);
    });
    await step('dropdown: near the window\'s foot the menu opens above the field, inside the window; a value not offered reads empty and shows the placeholder', async () => {
      const r = await js(`${MODEL_MENU} const f = document.getElementById('dd-test'); Object.assign(f.style, { top: 'auto', bottom: '8px' });
        f.click(); await wait(${SETTLE});
        const fr = f.getBoundingClientRect(), mr = menu().getBoundingClientRect(), placed = [mr.bottom <= fr.top, mr.top >= 0, mr.bottom <= innerHeight];
        f.click(); await wait(${SETTLE});
        const closedByField = !menu();
        const p = M3.dropdown({ label: 'Role', options: [['builder', 'builder']], value: 'x', placeholder: 'Choose a role…' });
        f.remove(); return [placed, closedByField, p.value, p.textContent]`);
      assert.deepEqual(r, [[true, true, true], true, '', 'Choose a role…expand_more']);
    });

    await step('switch: on moves the handle to the end and grows it to 16px', async () => {
      const r = await js(`const s = document.querySelector('#sec-switch [role=switch]'); s.click(); await new Promise((r) => setTimeout(r, ${SETTLE}));
        const h = s.firstElementChild; return [s.getAttribute('aria-checked'), h.style.left, h.style.width]`);
      assert.deepEqual(r, ['true', '18px', '16px']);
    });

    await step('checkbox: a click checks it, its Material Symbols tick springs in, and a second click hides it', async () => {
      const r = await js(`const c = M3.checkbox({ label: 'x' }); document.body.append(c); const tick = c.querySelector('.icon');
        const before = getComputedStyle(tick).opacity; c.click(); await new Promise((r) => setTimeout(r, ${SETTLE}));
        const on = [c.getAttribute('aria-checked'), getComputedStyle(tick).opacity, tick.textContent]; c.click(); await new Promise((r) => setTimeout(r, ${SETTLE}));
        const off = [c.getAttribute('aria-checked'), getComputedStyle(tick).opacity, getComputedStyle(c.firstElementChild).borderTopLeftRadius]; c.remove();
        return [before, on, off]`);
      assert.deepEqual(r, ['0', ['true', '1', 'check'], ['false', '0', '4px']]);
    });

    await step('checkbox in between: a dash on primary, a click turns it on, set() moves it back to in between and off', async () => {
      const r = await js(`const c = M3.checkbox({ label: 'Select all', mixed: true }); document.body.append(c); const tick = c.querySelector('.icon');
        const look = () => [c.getAttribute('aria-checked'), tick.textContent, getComputedStyle(tick).opacity, c.firstElementChild.classList.contains('bg-primary')];
        const mixed = look(); c.click(); await new Promise((r) => setTimeout(r, ${SETTLE})); const on = look();
        c.set({ checked: false, mixed: true }); const back = look(); c.set({ checked: false }); await new Promise((r) => setTimeout(r, ${SETTLE})); const off = look(); c.remove();
        return [mixed, on, back, off]`);
      assert.deepEqual(r, [['mixed', 'remove', '1', true], ['true', 'check', '1', false], ['mixed', 'remove', '1', true], ['false', 'check', '0', false]]);
    });

    await step('radio list: one Tab stop on the first row while nothing is picked; Right and Left move, pick and wrap; a click picks', async () => {
      const r = await js(`const picks = []; const g = M3.radioList({ label: 'x', options: ['a', 'b', 'c'], onChange: (i) => picks.push(i) }); document.body.append(g); const page = document.scrollingElement, top = page.scrollTop;
        const rows = [...g.querySelectorAll('[role=radio]')], look = () => rows.map((x) => [x.getAttribute('aria-checked'), x.tabIndex].join(' ')).join(', ');
        const press = (k) => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
        const start = look(); rows[0].focus(); press('ArrowRight'); const right = [look(), rows.indexOf(document.activeElement)];
        press('ArrowLeft'); press('ArrowLeft'); const wrapped = [look(), rows.indexOf(document.activeElement)]; rows[1].click(); const clicked = look(); g.remove(); page.scrollTop = top;
        return [start, right, wrapped, clicked, picks]`);
      assert.deepEqual(r, ['false 0, false -1, false -1', ['false -1, true 0, false -1', 1], ['false -1, false -1, true 0', 2], 'false -1, true 0, false -1', [1, 0, 2, 1]]);
    });

    await step('radio list: Down and Up move, pick and wrap; a horizontal group (connected buttons) still ignores Up and Down', async () => {
      const r = await js(`const picks = [], got = []; const g = M3.radioList({ label: 'x', options: ['a', 'b', 'c'], onChange: (i) => picks.push(i) });
        const c = M3.connectedGroup({ label: 'y', selected: 'p', options: [{ id: 'p', label: 'P' }, { id: 'q', label: 'Q' }], onChange: (v) => got.push(v) });
        document.body.append(g, c); const page = document.scrollingElement, top = page.scrollTop;
        const press = (k) => { const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }); document.activeElement.dispatchEvent(e); return e.defaultPrevented; };
        const rows = [...g.querySelectorAll('[role=radio]')], at = () => rows.indexOf(document.activeElement);
        rows[0].focus(); const down = [press('ArrowDown'), at()]; press('ArrowDown'); press('ArrowDown'); const wrapped = at(); press('ArrowUp'); const up = at();
        const first = c.querySelector('button'); first.focus(); const flat = [press('ArrowDown'), press('ArrowUp'), document.activeElement === first, got.length];
        g.remove(); c.remove(); page.scrollTop = top;
        return [down, wrapped, up, picks, flat]`);
      assert.deepEqual(r, [[true, 1], 0, 2, [1, 2, 0, 2], [false, false, true, 0]]);
    });

    await step('icon button toggle: selecting fills the glyph and morphs the circle to 12px corners, and back', async () => {
      const r = await js(`const b = M3.iconButton({ icon: 'star', label: 'Star', variant: 'tonal', toggle: true }); document.body.append(b);
        const shape = () => [b.getAttribute('aria-pressed'), b.querySelector('.icon').classList.contains('icon-filled'), b.style.borderRadius, M3.cornerRadius(b)];
        b.click(); await new Promise((r) => setTimeout(r, ${SETTLE})); const on = shape();
        b.click(); await new Promise((r) => setTimeout(r, ${SETTLE})); const off = shape(); b.remove();
        return [on, off]`);
      assert.deepEqual(r, [['true', true, '', 12], ['false', false, '', 14]]);
    });

    await step('edit spot: a 56px FAB with the large corner at rest; editing, a filled Save and a ⋮ whose menu opens above it, every row plain', async () => {
      const r = await js(`let got = 0; const rest = M3.editActions({ id: 'x', label: 'Edit', onEdit: () => { got++; } }); document.body.append(rest); rest.click();
        const a = [rest.offsetHeight, parseFloat(getComputedStyle(rest).borderTopLeftRadius), rest.dataset.act, got]; rest.remove();
        const spot = document.querySelector('#edit-spot-demo'), save = spot.querySelector('[data-act=demo-save]'), more = spot.querySelector('[data-act=demo-more]');
        more.click(); await new Promise((r) => setTimeout(r, 300)); const menu = document.querySelector('[role=menu][aria-label="More actions"]');
        const rows = [...menu.querySelectorAll('[role=menuitem]')].map((x) => x.dataset.value + ':' + x.classList.contains('text-error'));
        const above = menu.getBoundingClientRect().bottom <= more.getBoundingClientRect().top; more.click(); await new Promise((r) => setTimeout(r, 300));
        return [a, save.dataset.variant, save.lastChild.textContent, more.getAttribute('aria-haspopup'), rows, !!menu.querySelector('[role=separator]'), above, !document.querySelector('[role=menu][aria-label="More actions"]')]`);
      assert.deepEqual(r, [[56, 16, 'x-edit', 1], 'filled', 'Save', 'menu', ['revert:false', 'delete:false'], true, true, true]);
    });

    await step('button group: one elevated pill of 48px buttons that touch; outer corners round, inner ones 8px, a selected one 12px all round', async () => {
      const r = await js(`const g = document.querySelector('#sec-button-group [role=group][aria-label=View]'), [a, b, c] = g.querySelectorAll('button');
        const corners = (x) => ['borderTopLeftRadius', 'borderTopRightRadius'].map((k) => Math.min(parseFloat(getComputedStyle(x)[k]), x.offsetHeight / 2));
        return [a.offsetHeight, b.getBoundingClientRect().left - a.getBoundingClientRect().right, getComputedStyle(g).boxShadow !== 'none', corners(a), corners(b), corners(c)]`);
      assert.deepEqual(r, [48, 2, true, [24, 8], [12, 12], [8, 24]]);
    });

    await step('icon button set: a new state moves the same button there (pressed, icon, label, disabled), with no new element', async () => {
      const r = await js(`const b = M3.iconButton({ icon: 'code', label: 'Source', toggle: true, size: 48 }); document.body.append(b);
        b.set({ selected: true, icon: 'visibility', label: 'Preview', disabled: false }); await new Promise((r) => setTimeout(r, ${SETTLE}));
        const out = [b.isConnected, b.getAttribute('aria-pressed'), b.querySelector('.icon').textContent, b.getAttribute('aria-label'), b.dataset.tip, M3.cornerRadius(b)]; b.remove(); return out`);
      assert.deepEqual(r, [true, 'true', 'visibility', 'Preview', 'Preview', 12]);
    });

    await step('action pill: worded buttons with their icons, a divider between; a press keeps the selection and reaches onClick', async () => {
      const r = await js(`let got = ''; const p = M3.actionPill({ label: 'The selection', actions: [{ id: 'a', icon: 'content_copy', label: 'Copy all', onClick: () => { got += 'a'; } }, { id: 'b', icon: 'note_stack_add', label: 'Copy to notepad', onClick: () => { got += 'b'; } }] });
        document.body.append(p); const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true }); p.querySelector('[data-act=b]').dispatchEvent(down);
        p.querySelector('[data-act=a]').click(); p.querySelector('[data-act=b]').click();
        const out = [p.getAttribute('role'), [...p.querySelectorAll('button')].map((x) => x.textContent), p.querySelectorAll('[aria-hidden=true].w-px').length, down.defaultPrevented, got, M3.cornerRadius(p) * 2 === p.offsetHeight]; p.remove(); return out`);
      assert.deepEqual(r, ['toolbar', ['content_copyCopy all', 'note_stack_addCopy to notepad'], 1, true, 'ab', true], 'a full pill, as the button group is');
    });

    await step('split button, M3 Expressive: two 28px halves 2px apart, outer corners round, inner ones 4px; a press rounds the inner ones to 8px; the open menu rounds the arrow and turns it over', async () => {
      const r = await js(`const wait = () => new Promise((r) => setTimeout(r, ${SETTLE}));
        const shape = (b) => { const s = getComputedStyle(b); return ['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomRightRadius', 'borderBottomLeftRadius'].map((k) => parseFloat(s[k])).join(' '); };
        const sp = document.querySelector('#sec-button-group .split-button'), [lead, arrow] = sp.children, out = [lead.offsetHeight, arrow.offsetWidth, arrow.getBoundingClientRect().left - lead.getBoundingClientRect().right, shape(lead), shape(arrow)];
        lead.dispatchEvent(new PointerEvent('pointerdown')); await wait(); out.push(shape(lead)); lead.dispatchEvent(new PointerEvent('pointerup')); await wait(); out.push(shape(lead));
        arrow.click(); await wait(); out.push(arrow.getAttribute('aria-expanded'), shape(arrow), getComputedStyle(arrow.querySelector('.icon')).rotate, [...[...document.querySelectorAll('[role=menu][aria-label="Commit actions"]')].at(-1).querySelectorAll('[role^=menuitem]')].map((m) => m.textContent.trim()));
        arrow.click(); await wait(); out.push(arrow.getAttribute('aria-expanded'), shape(arrow), getComputedStyle(arrow.querySelector('.icon')).rotate);
        return out`);
      assert.deepEqual(r, [28, 28, 2, '14 4 4 14', '4 14 14 4', '14 8 8 14', '14 4 4 14', 'true', '14 14 14 14', '180deg', ['uploadCommit & Push', 'syncCommit & Sync'], 'false', '4 14 14 4', 'none']);
    });

    await step('switch: under the pointer an 8px halo round its handle, 8% of on-surface off and of primary on', async () => {
      const halo = async (on) => {
        const [x, y] = await js(`window.__sw?.remove(); window.__sw = Object.assign(M3.switchControl({ label: 'Halo', selected: ${on} }), { style: 'position: fixed; left: 40px; top: 40px; z-index: 99' }); document.body.append(__sw);
          const q = __sw.getBoundingClientRect(); return [Math.round(q.left + q.width / 2), Math.round(q.top + q.height / 2)]`);
        win.webContents.sendInputEvent({ type: 'mouseMove', x, y });
        await sleep(400);
        return js(`const m = getComputedStyle(__sw.firstChild).boxShadow.match(/([a-z]+\\([^)]*\\)) 0px 0px 0px 8px/); return m && __rgba(m[1])`);
      };
      const [off, on] = [await halo(false), await halo(true)];
      win.webContents.sendInputEvent({ type: 'mouseMove', x: 1, y: 1 });
      await js('__sw.remove()');
      const want = await js(`return ['on-surface', 'primary'].map((n) => { const p = document.body.appendChild(document.createElement('i')); p.style.color = 'color-mix(in oklab, var(--color-' + n + ') 8%, transparent)'; const c = __rgba(getComputedStyle(p).color); p.remove(); return c; })`);
      sameColour(off, want[0]);
      sameColour(on, want[1]);
    });

    await step('chat input: send is off until there is text; Enter sends and clears', async () => {
      const r = await js(`const sent = [], f = M3.chatInput({ onSend: (t) => sent.push(t) }), send = f.querySelector('button');
        document.body.append(f);
        const was = send.disabled; f.input.value = 'hello'; f.input.dispatchEvent(new Event('input'));
        f.input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        return [was, sent, f.input.value, send.disabled]`);
      assert.deepEqual(r, [true, ['hello'], '', true]);
    });

    await step('reply: a selection shows a white Reply pill over it; Reply quotes it in the input and the × clears it', async () => {
      const r = await js(`const bubble = document.querySelector('#reply-demo [data-from]'), form = document.querySelectorAll('#reply-demo form')[1];
        bubble.scrollIntoView({ block: 'center' });
        const range = document.createRange(); range.selectNodeContents(bubble.firstElementChild);
        getSelection().removeAllRanges(); getSelection().addRange(range);
        bubble.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
        const pill = document.body.lastElementChild, shown = [pill.classList.contains('fixed') && pill.textContent, __rgb(getComputedStyle(pill).color)];
        const above = pill.getBoundingClientRect().bottom <= range.getBoundingClientRect().top;
        pill.click(); await new Promise((r) => setTimeout(r, ${SETTLE}));
        const quoted = form.firstElementChild.textContent, gone = !pill.isConnected;
        form.firstElementChild.querySelector('button').click();
        return [shown, above, quoted, gone, form.children.length]`);
      assert.deepEqual(r, [['replyReply', 'rgb(223, 227, 227)'], true, 'reply“Opening pull request. Tests pass on all three retry cases.”close', true, 1]);
    });

    await step('reply: a scroll hides the pill, as it does for every popover', async () => {
      const r = await js(`const bubble = document.querySelector('#reply-demo [data-from]'), range = document.createRange();
        range.selectNodeContents(bubble.firstElementChild); getSelection().removeAllRanges(); getSelection().addRange(range);
        bubble.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
        const pill = document.body.lastElementChild; await new Promise((r) => setTimeout(r, 50));
        document.dispatchEvent(new Event('scroll')); await new Promise((r) => setTimeout(r, ${SETTLE}));
        getSelection().removeAllRanges(); return [pill.textContent, pill.isConnected]`);
      assert.deepEqual(r, ['replyReply', false]);
    });

    await step('chat input with a quote: Send hands over the text and the quote, then clears both', async () => {
      const r = await js(`const sent = [], f = M3.chatInput({ quote: 'Tests pass', onSend: (t, q) => sent.push([t, q]) });
        document.body.append(f); f.input.value = 'Ship it'; f.input.dispatchEvent(new Event('input')); f.requestSubmit();
        const left = f.children.length; f.remove(); return [sent, left]`);
      assert.deepEqual(r, [[['Ship it', 'Tests pass']], 1]);
    });

    await step('linkify finds path:line and a range, comment:id, note:id, msg:id and doc:slug, as the chat does, and leaves a trailing full stop', async () => {
      const r = await js(`return M3.linkify('See src/a.ts:4, b.py:2-3, comment:k12, note:n4, comment:12, msg:u12 and doc:release-steps.').map((x) => typeof x === 'string' ? x : x.dataset.kind + '=' + x.dataset.tip)`);
      assert.deepEqual(r, ['See ', 'path=src/a.ts:4', ', ', 'path=b.py:2-3', ', ', 'comment=comment:k12', ', ', 'note=note:n4', ', comment:12, ', 'msg=msg:u12', ' and ', 'doc=doc:release-steps', '.']);
    });

    await step('dialog: opens modal on the 60% scrim and closes on Escape', async () => {
      const r = await js(`[...document.querySelectorAll('#sec-dialog button')].find((b) => b.textContent === 'Open dialog').click();
        await new Promise((r) => setTimeout(r, ${SETTLE}));
        const d = document.getElementById('live-dialog'), open = d.open, scrim = __rgba(getComputedStyle(d.querySelector('.bg-scrim\\\\/60')).backgroundColor);
        const icon = d.querySelector('.icon').getBoundingClientRect(), title = d.querySelector('h2').getBoundingClientRect();
        const head = [Math.round(icon.width), icon.right < title.left, Math.abs((icon.top + icon.bottom) / 2 - (title.top + title.bottom) / 2) < 2];
        d.dispatchEvent(new Event('cancel', { cancelable: true })); await new Promise((r) => setTimeout(r, ${SETTLE}));
        return [open, scrim, head, d.open]`);
      assert.deepEqual(r, [true, [0, 0, 0, 153], [24, true, true], false], 'the icon, 24px, sits left of the headline on its row, on the 60% scrim');
    });

    await step('elevation: an elevated card rests at level 1 and hover is level 2', async () => {
      const shadow = () => js(`return getComputedStyle(document.querySelector('#sec-elevation [role=button]')).boxShadow`);
      assert.ok((await shadow()).endsWith('rgba(0, 0, 0, 0.3) 0px 1px 2px 0px, rgba(0, 0, 0, 0.15) 0px 1px 3px 1px'), `level 1 at rest: ${await shadow()}`);
      const [x, y] = await js(`const f = document.querySelector('#sec-elevation [role=button]'); f.scrollIntoView({ block: 'center' }); const r = f.getBoundingClientRect(); return [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)]`);
      win.webContents.sendInputEvent({ type: 'mouseMove', x, y });
      await sleep(400);
      assert.ok((await shadow()).endsWith('rgba(0, 0, 0, 0.3) 0px 1px 2px 0px, rgba(0, 0, 0, 0.15) 0px 2px 6px 2px'), `level 2 on hover: ${await shadow()}`);
      win.webContents.sendInputEvent({ type: 'mouseMove', x: 1, y: 1 });
    });

    await step('tooltip: only a pointer resting 1.5 s on an icon button shows it, leaving first shows none; keyboard focus shows it at once, a click\'s focus does not', async () => {
      const shown = () => js(`return [...document.querySelectorAll('body > [role=tooltip]')].map((t) => t.textContent)`);
      const [x, y] = await js(`window.__ib = document.querySelector('#sec-icon-button button'); __ib.scrollIntoView({ block: 'center' }); const r = __ib.getBoundingClientRect(); return [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)]`);
      const move = (to) => win.webContents.sendInputEvent({ type: 'mouseMove', ...to });
      win.focus();
      await js('document.activeElement?.blur()');
      move({ x, y });
      await sleep(1000);
      assert.deepEqual(await shown(), [], 'nothing at 1 s');
      await sleep(600);
      assert.deepEqual(await shown(), ['Refresh'], 'shown by 1.6 s');
      move({ x: 1, y: 1 });
      await sleep(100);
      assert.deepEqual(await shown(), [], 'gone once the pointer leaves');
      move({ x, y });
      await sleep(1000);
      move({ x: 1, y: 1 });
      await sleep(1000);
      assert.deepEqual(await shown(), [], 'left after 1 s: none, then or later');
      move({ x, y });
      win.webContents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
      win.webContents.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
      await sleep(300);
      assert.deepEqual([await js('return document.activeElement === __ib'), await shown()], [true, []], 'a click focuses it and shows no tooltip');
      move({ x: 1, y: 1 });
      await js(`const i = document.createElement('input'); i.id = 'tip-before'; __ib.before(i); i.focus()`);
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Tab' });
      win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Tab' });
      await sleep(50);
      assert.deepEqual([await js('return document.activeElement === __ib'), await shown()], [true, ['Refresh']], 'Tab onto it shows it at once');
      await js(`__ib.blur(); document.getElementById('tip-before').remove()`);
      assert.deepEqual(await shown(), []);
    });

    await step('agent rows: a dot per status, a blinking glow only while working, and a click reaches onClick', async () => {
      const r = await js(`const rows = [...document.querySelectorAll('#sec-agent-row button')].slice(0, 3);
        const clicked = []; M3.agentRow({ name: 'Tester', onClick: () => clicked.push('Tester') }).querySelector('button').click();
        return [rows.map((b) => [b.dataset.status, b.getAttribute('aria-label'), b.querySelectorAll('[data-glow]').length]),
          getComputedStyle(rows[1].querySelector('[data-glow]')).animationName, clicked]`);
      assert.deepEqual(r, [[['idle', 'Coordinator, Idle', 0], ['working', 'Builder, Working, Add retry loop', 1], ['closed', 'Tester, Closed', 0]], 'ping', ['Tester']]);
    });

    await step('agents chip: opens a popup of agent rows; picking one closes it and reaches onSelect; Escape closes it too', async () => {
      const r = await js(`const picked = [], chip = M3.agentsChip({ agents: [{ name: 'Builder', status: 'working' }, { name: 'Tester', status: 'closed' }], onSelect: (a) => picked.push(a.name) });
        document.body.append(chip); chip.click();
        const dialog = () => document.querySelector('[role=dialog][aria-label=Agents]');
        const opened = [chip.textContent, chip.getAttribute('aria-expanded'), [...dialog().querySelectorAll('button')].map((b) => b.dataset.status)];
        dialog().querySelectorAll('button')[1].click(); await new Promise((r) => setTimeout(r, ${SETTLE}));
        const afterPick = [picked, !!dialog(), chip.getAttribute('aria-expanded')];
        chip.click(); dialog().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await new Promise((r) => setTimeout(r, ${SETTLE}));
        const afterEscape = !!dialog(); chip.remove(); return [opened, afterPick, afterEscape]`);
      assert.deepEqual(r, [['groups2 agents', 'true', ['working', 'closed']], [['Tester'], false, 'false'], false]);
    });

    await step('agents chip: the popup lines up with the chip\'s right edge inside the window; Escape on the chip and a scroll close it', async () => {
      const r = await js(`const chip = document.querySelector('#agents-chip-demo button'), dialog = () => document.querySelector('[role=dialog][aria-label=Agents]');
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        chip.click(); await wait(50);
        const c = chip.getBoundingClientRect(), d = dialog().getBoundingClientRect();
        const lined = [Math.round(d.right - c.right), d.left >= 0 && d.right <= innerWidth];
        chip.focus(); chip.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await wait(${SETTLE});
        const escaped = !dialog();
        chip.click(); await wait(50); document.dispatchEvent(new Event('scroll')); await wait(${SETTLE});
        return [lined, escaped, !dialog(), chip.getAttribute('aria-expanded')]`);
      assert.deepEqual(r, [[0, true], true, true, 'false']);
    });

    await step('stage list: done, current and later stages, the sign-off marks and the back-move reason', async () => {
      const r = await js(`const list = document.querySelector('#stage-list-demo'), items = [...list.querySelectorAll('li')];
        return [items.map((li) => li.dataset.state).join(), list.querySelector('[aria-current=step]').textContent,
          [...items[2].querySelectorAll('[role=img]')].map((m) => m.getAttribute('aria-label')), list.querySelectorAll('[tabindex], button').length]`);
      assert.deepEqual(r, ['done,done,current,next,next,next,next,next,next', '3Implementationpersoncheckarrow_backBack from Testing: 503 not retried',
        ['You: not signed yet', 'Agent: signed'], 0]);
      const picked = await js(`const got = [], list = M3.stageList({ stages: ['Plan', 'Build', 'Test'].map((name) => ({ name, you: 'Signed at 10:43' })), current: 1, onSelect: (i) => got.push(i) });
        list.querySelectorAll('button').forEach((b) => b.click());
        return [[...list.querySelectorAll('button')].map((b) => b.dataset.step).join(), got.join(), list.querySelector('[role=img]').title]`);
      assert.deepEqual(picked, ['0,1', '0,1', 'Signed at 10:43'], 'with onSelect the stages reached are buttons; a signed mark given as text is its tooltip');
    });

    await step('stage card: the strip, what is needed and the sign-offs; Approve and Send back with its reason reach their callbacks', async () => {
      const r = await js(`const calls = [], stages = ['Plan', 'Build', 'Test'].map((name, i) => ({ name, you: i < 1, agent: i < 2 }));
        const c = M3.stageCard({ stages, current: 1, needs: [{ label: 'Tests pass', done: true }, { label: 'Pull request' }],
          onApprove: () => calls.push('approve'), onSendBack: (why) => calls.push('back: ' + why) });
        document.body.append(c);
        const strip = [...c.querySelectorAll('ol li')].map((li) => li.getAttribute('aria-current') || li.textContent);
        const badges = [...c.querySelectorAll('[data-role]')].map((b) => b.dataset.role + ' ' + b.textContent);
        const [approve, back] = c.querySelectorAll('button');
        approve.click(); back.click();
        const form = c.querySelector('form'); form.input.value = '503 not retried'; form.input.dispatchEvent(new Event('input')); form.requestSubmit();
        const heading = [c.querySelector('h3').textContent, c.querySelector('h3').parentElement.lastChild.textContent, c.querySelector('ol').nextElementSibling], looks = [back.dataset.variant, form.querySelector('button').textContent]; c.remove();
        return [strip, heading, [...c.querySelectorAll('ul li')].map((li) => li.textContent), badges, looks, calls]`);
      assert.deepEqual(r, [['check', 'step', '3'], ['Build', 'Stage 2 of 3', null], ['check_circleTests pass', 'radio_button_uncheckedPull request'],
        ['neutral radio_button_uncheckedYou:Pending', 'success checkAgent:Signed'], ['tonal', 'arrow_forward'], ['approve', 'back: 503 not retried']]);
    });

    await step('stage card with a plan: each change folds open to its why, a file chip opens its file; agreed, each change says how far it got', async () => {
      const r = await js(`const opened = [], stages = ['Gaps', 'Plan', 'Build'].map((name, i) => ({ name, you: i < 1, agent: i < 1 }));
        const c = M3.stageCard({ stages, current: 1, badge: 'v1', note: 'written 10:59', lead: 'Nothing is built until you approve', onFile: (f) => opened.push(f),
          plan: [{ title: 'Reminder reads the technician', files: ['src/reminder.ts'], why: 'The copy goes stale', also: 'None' }, { title: 'Retry with backoff', files: [] }] });
        document.body.append(c);
        const row = c.querySelector('[data-plan-step="1"]'), fold = row.querySelector('button[aria-expanded]'), more = row.lastElementChild;
        const shut = [fold.getAttribute('aria-expanded'), more.hidden];
        fold.click();
        row.querySelector('[data-kind="path"]').click();
        const open = [fold.getAttribute('aria-expanded'), more.hidden, more.textContent];
        const head = c.querySelector('h3').parentElement.textContent; c.remove();
        const w = M3.stageCard({ stages, current: 2, meta: '1 of 2 done', badge: 'Plan v2', history: 'Replaced v1 at 11:05',
          work: [{ title: 'Reminder', state: 'done', label: 'Done' }, { title: 'Retry', state: 'now', label: 'Testing', latest: 'Writing the 429 test', who: 'tester' }] });
        const work = [...w.querySelectorAll('[data-state]')].map((li) => [li.dataset.state, li.textContent]);
        return [c.querySelectorAll('[data-plan-step]').length, shut, open, opened, head, w.querySelector('ol').nextElementSibling.textContent, w.querySelector('[data-history]').textContent, work]`);
      assert.deepEqual(r, [2, ['false', true], ['true', false, 'Why: The copy goes staleAlso changes: None'], ['src/reminder.ts'], 'Planv1written 10:59Stage 2 of 3', '1 of 2 done', 'historyReplaced v1 at 11:05',
        [['done', 'check_circleReminderDone'], ['now', 'radio_button_checkedRetryTestingT— Writing the 429 test']]]);
    });

    await step('board: a column counts its cards; a card shows id, title, agent avatars and status, and a click reaches onClick; the current task\'s dot is orange', async () => {
      const r = await js(`const opened = [], c = M3.taskCard({ id: 'PLA-1', title: 'Calendar sync tests', agents: ['T', 'B'], status: { role: 'info', label: 'Working' }, onClick: () => opened.push('PLA-1') });
        const col = M3.boardColumn({ title: 'Testing', cards: [c] }); c.click();
        const current = M3.taskCard({ id: 'PLA-2', title: 'Brief posting retry', current: true });
        return [col.getAttribute('aria-label'), col.querySelector('[role=status]').textContent, c.textContent,
          [...c.querySelectorAll('[role=img]')].map((a) => a.classList.contains('text-primary-container') && a.querySelector('path').getAttribute('d') === M3.SHAPES.circle),
          c.querySelector('[data-role]').dataset.role, opened, M3.boardColumn({ title: 'Revisions' }).querySelector('[role=status]').textContent,
          [!!c.querySelector('[aria-label="Current task"]'), !!current.querySelector('[aria-label="Current task"]')?.classList.contains('bg-task'), current.classList.contains('ring-1')]]`);
      assert.deepEqual(r, ['Testing', '1', 'PLA-1Calendar sync testsTBWorking', [true, true], 'info', ['PLA-1'], '0', [false, true, true]]);
    });

    await step('status bar: no errors, no errors item', async () => {
      assert.equal(await js(`return M3.statusBar({ mode: 'HANDS-ON', errors: 0 }).querySelector('[data-item="errors"]')`), null);
    });

    await step('status bar: the items in order, only those given, each one clickable', async () => {
      const r = await js(`const clicks = [], all = M3.statusBar({ mode: 'HANDS-ON', folder: 'ai_sloth', step: 'Implementation', branch: 'main', board: 'Board',
        session: 42, week: 18, errors: 1, onClick: (n) => clicks.push(n) });
        const items = [...all.querySelectorAll('button')]; items.forEach((b) => b.click());
        return [items.map((b) => b.textContent), clicks.join(), [...M3.statusBar({ branch: 'main' }).querySelectorAll('button')].map((b) => b.dataset.item)]`);
      assert.deepEqual(r, [['HANDS-ON', 'ai_sloth', 'Implementation', 'fork_rightmain', 'view_kanbanBoard', 'Session 42% | Week 18%', 'cancel1 error'],
        'mode,folder,step,branch,board,limits,errors', ['branch']]);
    });

    await step('search field: off toggles are plain icons, on ones a tinted box; typing and each toggle report the text and the three options', async () => {
      const r = await js(`const seen = [], f = M3.searchField({ wholeWord: true, onChange: (q) => seen.push(q) }), [mc, ww, re] = f.querySelectorAll('button');
        const before = [mc, ww, re].map((b) => b.getAttribute('aria-pressed'));
        f.input.value = 'retry'; f.input.dispatchEvent(new Event('input')); ww.click(); re.click();
        document.body.append(f); const boxes = [__rgb(getComputedStyle(mc).backgroundColor), __rgb(getComputedStyle(re).backgroundColor)]; f.remove();
        return [before, [mc, ww, re].map((b) => b.getAttribute('aria-label') + ' ' + b.getAttribute('aria-pressed')), boxes, seen]`);
      assert.deepEqual(r, [['false', 'true', 'false'], ['Match case false', 'Whole word false', 'Regular expression true'], ['rgba(0, 0, 0, 0)', 'rgb(0, 83, 79)'], [
        { text: 'retry', matchCase: false, wholeWord: true, regex: false },
        { text: 'retry', matchCase: false, wholeWord: false, regex: false },
        { text: 'retry', matchCase: false, wholeWord: false, regex: true }]]);
    });

    await step('approval card: a tick or a cross per step, a second click undoes it, Send hands over the decisions', async () => {
      const r = await js(`const sent = [], c = M3.approvalCard({ steps: ['A', 'B', 'C'], onSend: (d) => sent.push(d) });
        const b = [...c.querySelectorAll('li button')];
        b[0].click(); b[2].click(); b[2].click(); b[5].click(); b[4].click();
        const pressed = b.map((x) => x.getAttribute('aria-pressed') === 'true' ? x.getAttribute('aria-label') : '').filter(Boolean);
        [...c.querySelectorAll('button')].at(-1).click();
        return [c.querySelector('h3').textContent, pressed, sent]`);
      assert.deepEqual(r, ['Approve plan', ['Approve: A', 'Approve: C'], [[true, null, true]]]);
    });

    await step('deviation card: the findings table and the Paused pill; Accept and Reject reach their callbacks', async () => {
      const r = await js(`const calls = [], c = M3.deviationCard({ findings: [{ kind: 'Rule', what: 'console.log added', file: 'src/app.ts' }],
        onAccept: () => calls.push('accept'), onReject: () => calls.push('reject') });
        const [reject, accept] = c.querySelectorAll('button'); accept.click(); reject.click();
        document.body.append(c); const grey = __rgb(getComputedStyle(reject).color), fileAlign = getComputedStyle(c.querySelector('td:last-child')).textAlign; c.remove();
        return [[...c.querySelectorAll('tr')].map((tr) => tr.textContent), c.querySelector('[data-role=warn]')?.textContent, calls,
          !!M3.deviationCard({ paused: false }).querySelector('[data-role=warn]'), grey, fileAlign]`);
      assert.deepEqual(r, [['KindWhatFile', 'Ruleconsole.log addedsrc/app.ts'], 'Paused', ['accept', 'reject'], false, 'rgb(183, 203, 200)', 'right']);
    });

    await step('lint rules: a row shows the rule, its language chip and linter rule; the proposal card reaches onApprove and onReject', async () => {
      const r = await js(`const calls = [], row = M3.ruleRow({ rule: 'No console.log', language: 'TypeScript', maps: 'eslint no-console' });
        const c = M3.ruleProposalCard({ rule: 'No default exports', language: 'TypeScript', maps: 'eslint import/no-default-export', onApprove: () => calls.push('approve'), onReject: () => calls.push('reject') });
        c.querySelectorAll('button').forEach((b) => b.click());
        return [[...row.children].map((x) => x.textContent), row.querySelector('[data-role]').dataset.role, c.textContent, calls]`);
      assert.deepEqual(r, [['No console.log', 'TypeScript', 'eslint no-console'], 'neutral',
        'New rule from chatNo default exports·TypeScript·eslint import/no-default-exportApproveReject', ['approve', 'reject']]);
    });

    await step('keyboard focus shows the 3px or 2px primary ring on the approval tick and the switch', async () => {
      if (!win.webContents.debugger.isAttached()) win.webContents.debugger.attach();
      await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
      const r = await js(`return [M3.approvalTick({ label: 'ok' }), M3.switchControl({ label: 'Wrap' })].map((el) => {
        document.body.append(el); el.focus({ focusVisible: true, preventScroll: true }); const st = getComputedStyle(el), ring = [st.outlineStyle, st.outlineWidth]; el.remove(); return ring; })`);
      assert.deepEqual(r, [['solid', '2px'], ['solid', '3px']]);
    });

    await step('popover: when focus leaves it, by Tab past its last row, it closes as Escape does', async () => {
      const r = await js(`const chip = document.querySelector('#agents-chip-demo button'), dialog = () => document.querySelector('[role=dialog][aria-label=Agents]');
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        await wait(200);  // a scroll left by an earlier step (the page shrinking) would close it
        chip.click(); await wait(50); const rows = dialog().querySelectorAll('button'); rows[rows.length - 1].focus(); await wait(50);
        const stillOpen = chip.getAttribute('aria-expanded'); document.querySelector('#sec-button button').focus({ preventScroll: true }); await wait(${SETTLE});
        return [stillOpen, !!dialog(), chip.getAttribute('aria-expanded')]`);
      assert.deepEqual(r, ['true', false, 'false']);
    });

    await step('editor tab: the active tab is the filled pill; its × says "Hide (keeps running)", takes the tab out and fires onHide only', async () => {
      const r = await js(`const calls = [], strip = document.createElement('div'); document.body.append(strip);
        const tab = M3.editorTab({ label: 'Builder', icon: 'terminal', active: true, onSelect: () => calls.push('select'), onHide: () => calls.push('hide') });
        const picture = document.createElement('img'), quiet = M3.editorTab({ label: 'app.ts', picture, onSelect: () => calls.push('select app') });
        strip.append(quiet, tab);
        const look = [__rgb(getComputedStyle(tab).backgroundColor), __rgb(getComputedStyle(quiet).backgroundColor), getComputedStyle(tab.lastElementChild).opacity, getComputedStyle(quiet.lastElementChild).opacity];
        quiet.click(); quiet.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
        const x = tab.lastElementChild, label = x.getAttribute('aria-label'); x.click();
        const left = [...strip.children].map((c) => [c.firstElementChild === picture, c.textContent]); strip.remove();
        return [look, label, calls, left]`);
      assert.deepEqual(r, [['rgb(0, 83, 79)', 'rgba(0, 0, 0, 0)', '1', '0'], 'Hide (keeps running)', ['select app', 'select app', 'hide'], [[true, 'app.tsclose']]]);
    });

    await step('editor tab with onClose: a note after the name; a dot shown at rest in place of the ×; the × fires onClose and the tab stays for the page to redraw', async () => {
      const r = await js(`const calls = [], strip = document.createElement('div'); document.body.append(strip);
        const tab = M3.editorTab({ label: 'names.js', note: 'Working Tree', closeLabel: 'Close names.js', closeIcon: 'circle', closeShows: 'always', onClose: () => calls.push('close') });
        strip.append(tab);
        const x = tab.querySelector('[data-part=close]'), shown = [tab.querySelector('[data-part=label]').textContent, tab.querySelector('[data-part=note]').textContent, x.textContent, getComputedStyle(x).opacity, x.getAttribute('aria-label')];
        x.click(); tab.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete' }));
        const left = strip.children.length; strip.remove();
        return [shown, calls, left]`);
      assert.deepEqual(r, [['names.js', 'Working Tree', 'circle', '1', 'Close names.js'], ['close', 'close'], 1]);
    });

    await step('avatar: alone it is a picture; with onClick it is a button named by its label that reports the click', async () => {
      const r = await js(`const seen = [], still = M3.avatar({ initials: 'AS' }), live = M3.avatar({ initials: 'AL', label: 'Ada: your profile', onClick: () => seen.push('open') });
        document.body.append(live); live.click(); live.remove();
        return [still.tagName, still.getAttribute('role'), live.tagName, live.getAttribute('aria-label'), live.textContent, seen]`);
      assert.deepEqual(r, ['SPAN', 'img', 'BUTTON', 'Ada: your profile', 'AL', ['open']]);
    });

    await step('chat chip: the × closes the chat and a click opens it again, each reported once', async () => {
      const r = await js(`const seen = [], c = M3.chatChip({ onToggle: (on) => seen.push(on) }); document.body.append(c);
        c.lastElementChild.click(); const closed = c.getAttribute('aria-selected'); c.click(); c.click(); const opened = c.getAttribute('aria-selected'); c.remove();
        return [c.textContent, closed, opened, seen]`);
      assert.deepEqual(r, ['forumChatclose', 'false', 'true', [false, true]]);
    });

    await step('review comment: Assign opens the composer; switching to Resolve renames the button and hides the picker; each choice reports its action', async () => {
      const r = await js(`const sent = [], c = M3.reviewComment({ text: 'Limit to 5xx.', line: 44, assignees: ['Builder', 'Tester'], onAction: (a) => sent.push(a) });
        document.body.append(c);
        const press = (label) => [...c.querySelectorAll('button')].find((b) => b.textContent === label).click();
        const head = [c.getAttribute('aria-label'), c.querySelector('[data-role]').textContent, c.textContent.includes('line 44')];
        press('Reply'); press('Cancel');
        press('Assign');
        const radios = () => [...c.querySelectorAll('[role=radio]')].map((b) => b.getAttribute('aria-checked'));
        const opened = [radios(), !!c.querySelector('textarea'), c.querySelector('[aria-haspopup=menu]').getAttribute('aria-label')];
        c.querySelector('textarea').value = 'Only retry 5xx';
        press('Assign');
        press('Close'); c.querySelectorAll('[role=radio]')[1].click();
        const resolving = [radios(), c.querySelector('[aria-haspopup=menu]').classList.contains('invisible'), [...c.querySelectorAll('button')].at(-1).textContent];
        press('Resolve');
        press('Resolve'); press('Cancel');
        const back = !c.querySelector('textarea'); c.remove();
        return [head, opened, resolving, back, sent]`);
      assert.deepEqual(r, [['Comment by Code review', 'Blocking', true], [['true', 'false', 'false'], true, 'Assignee: Builder'],
        [['false', 'true', 'false'], true, 'Resolve'], true, [
          { action: 'reply', comment: '', assignee: null }, { action: 'cancel', comment: '', assignee: null },
          { action: 'assign', comment: 'Only retry 5xx', assignee: 'Builder' }, { action: 'resolve', comment: '', assignee: null }]]);
    });

    await step('review comment: the assignee picker chooses from a menu; info comment has only Delete', async () => {
      const r = await js(`const sent = [], c = M3.reviewComment({ text: 'x', assignees: ['Builder', 'Tester'], onAction: (a) => sent.push(a) }); document.body.append(c);
        [...c.querySelectorAll('button')].find((b) => b.textContent === 'Assign').click();
        c.querySelector('[aria-haspopup=menu]').click();
        [...document.querySelectorAll('[role=menu][aria-label=Assignee] [role=menuitemradio]')].find((m) => m.textContent === 'Tester').click();
        [...c.querySelectorAll('button')].at(-1).click(); c.remove();
        const deleted = [], info = M3.infoComment({ text: 'Magic number 250.', line: 53, onDelete: () => deleted.push(1) });
        const infoButtons = [...info.querySelectorAll('button')].map((b) => b.textContent); info.querySelector('button').click();
        return [sent[0].assignee, infoButtons, info.querySelector('[data-role]').textContent, deleted.length]`);
      assert.deepEqual(r, ['Tester', ['deleteDelete'], 'Info', 1]);
    });

    await step('agent row: a line per background agent with its work, progress and msg: link; More detail and the link reach their callbacks', async () => {
      const r = await js(`const calls = [], row = M3.agentRow({ name: 'Builder', status: 'working', onDetail: () => calls.push('detail'), onLink: (x) => calls.push(x.kind + ':' + x.ref),
        children: [{ agent: 'builder/retry-tests', working_on: 'Writing the 429 test', progress: 40, from_message: 'u12' }, { agent: 'builder/docs', working_on: 'Docs', progress: null, from_message: null }] });
        const lines = [...row.querySelectorAll('[data-background]')].map((l) => l.textContent);
        row.querySelector('[aria-label="More detail"]').click(); row.querySelector('[data-kind=msg]').click();
        return [lines, [...row.querySelectorAll('[role=progressbar]')].map((b) => b.firstChild.style.width), calls]`);
      assert.deepEqual(r, [['retry-testsWriting the 429 testchatu12', 'docsDocs'], ['40%'], ['detail', 'msg:u12']]);
    });

    await step('agents chip: the popup shows background agents; a msg: link or More detail in it closes it and reaches its callback', async () => {
      const r = await js(`const calls = [], chip = M3.agentsChip({ onLink: (x) => calls.push(x.ref), onDetail: (a) => calls.push('detail ' + a.name),
        agents: [{ name: 'Builder', status: 'working', children: [{ agent: 'builder/retry-tests', working_on: 'Tests', progress: 40, from_message: 'u12' }] }] });
        document.body.append(chip); const wait = (ms) => new Promise((r) => setTimeout(r, ms)); await wait(200);
        const dialog = () => document.querySelector('[role=dialog][aria-label=Agents]');
        chip.click(); const lines = dialog().querySelectorAll('[data-background]').length;
        dialog().querySelector('[data-kind=msg]').click(); const afterLink = chip.getAttribute('aria-expanded');
        await wait(${SETTLE}); chip.click(); dialog().querySelector('[aria-label="More detail"]').click(); await wait(${SETTLE});
        chip.remove(); return [lines, afterLink, calls, chip.getAttribute('aria-expanded')]`);
      assert.deepEqual(r, [1, 'false', ['u12', 'detail Builder'], 'false']);
    });

    await step('status line: a dim one-line update with its author, time and msg: link, kept apart from the bubbles', async () => {
      const r = await js(`const opened = [], line = M3.statusLine({ author: 'builder/retry-tests', time: '10:44', text: 'Writing the 429 test (msg:u12)', onLink: (x) => opened.push(x.ref) });
        document.body.append(line); const st = getComputedStyle(line), look = [__rgb(st.color), __rgb(st.backgroundColor), st.whiteSpace === 'nowrap' || getComputedStyle(line.children[2]).whiteSpace];
        line.querySelector('[data-kind=msg]').click(); const text = line.textContent; line.remove();
        const thread = M3.chatThread([M3.messageBubble({ from: 'user', content: 'a' }), M3.statusLine({ author: 'b', text: 'c' })]);
        return [text, look, opened, line.dataset.from, thread.lastElementChild.classList.contains('mt-2'), M3.messageLink('u3').dataset.tip]`);
      assert.deepEqual(r, ['updatebuilder/retry-testsWriting the 429 test (chatu12)10:44', ['rgb(183, 203, 200)', 'rgba(0, 0, 0, 0)', 'nowrap'], ['u12'], 'status', true, 'msg:u3']);
    });

    await step('snackbar: one line on the inverse surface at the bottom centre, 48px tall with 4px corners; only its action takes clicks, reaches its callback and hides it; it goes by itself', async () => {
      const r = await js(`const wait = (ms) => new Promise((r) => setTimeout(r, ms)), role = (n) => { const p = document.body.appendChild(document.createElement('i')); p.style.color = 'var(--color-' + n + ')'; const c = __rgb(getComputedStyle(p).color); p.remove(); return c; };
        const s = M3.snackbar(); document.body.append(s); let acted = 0;
        s.show('Copied the preset as JSON.', { action: 'Undo', onAction: () => { acted++; } }); await wait(${SETTLE});
        const box = s.getBoundingClientRect(), st = getComputedStyle(s), b = s.querySelector('button');
        const shown = [st.visibility, s.textContent, box.height, parseFloat(st.borderTopLeftRadius), Math.round(box.left + box.width / 2 - document.documentElement.clientWidth / 2), innerHeight - box.bottom,
          __rgb(st.backgroundColor) === role('inverse-surface'), __rgb(st.color) === role('inverse-on-surface'), __rgb(getComputedStyle(b).color) === role('inverse-primary'), st.pointerEvents, getComputedStyle(b).pointerEvents];
        b.click(); const acting = [acted, getComputedStyle(s).visibility, s.textContent];
        s.show('Copied.', { ms: 200 }); const quick = [s.textContent, !!s.querySelector('button')]; await wait(400); quick.push(getComputedStyle(s).visibility, s.textContent); s.remove();
        return [shown, acting, quick]`);
      assert.deepEqual(r, [['visible', 'Copied the preset as JSON.Undo', 48, 4, 0, 40, true, true, true, 'none', 'auto'], [1, 'hidden', ''], ['Copied.', false, 'hidden', '']]);
    });

    await step('connected button group, extra small: two 32px halves 2px apart, same shape (round outside, 8px inside) and grey; the picked one soft teal with a check; a click or an arrow key moves the pick', async () => {
      const r = await js(`const wait = () => new Promise((r) => setTimeout(r, ${SETTLE})), role = (n) => { const p = document.body.appendChild(document.createElement('i')); p.style.color = 'var(--color-' + n + ')'; const c = __rgb(getComputedStyle(p).color); p.remove(); return c; };
        const shape = (b) => { const s = getComputedStyle(b); return ['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomRightRadius', 'borderBottomLeftRadius'].map((k) => Math.min(parseFloat(s[k]), b.offsetHeight / 2)).join(' '); };
        const look = (b) => [b.getAttribute('role'), b.getAttribute('aria-checked'), b.offsetHeight, shape(b), __rgb(getComputedStyle(b).backgroundColor) === role(b.getAttribute('aria-checked') === 'true' ? 'secondary-container' : 'surface-container-highest'),
          __rgb(getComputedStyle(b).color) === role(b.getAttribute('aria-checked') === 'true' ? 'on-secondary-container' : 'on-surface'), !!b.querySelector('.icon')?.offsetWidth === (b.getAttribute('aria-checked') === 'true')];
        const got = [], g = M3.connectedGroup({ label: 'Where this applies', selected: 'all', options: [{ id: 'all', label: 'Every task' }, { id: 'task', label: 'This task only' }], onChange: (v) => got.push(v) });
        document.body.append(g); const [a, b] = g.children;
        const before = [g.getAttribute('role'), look(a), look(b), Math.round(b.getBoundingClientRect().left - a.getBoundingClientRect().right)];
        b.click(); await wait(); const clicked = [look(a), look(b)];
        b.focus(); b.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })); await wait();
        const arrowed = [a.getAttribute('aria-checked'), document.activeElement === a, got]; g.remove();
        return [before, clicked, arrowed]`);
      assert.deepEqual(r, [
        ['radiogroup', ['radio', 'true', 32, '16 8 8 16', true, true, true], ['radio', 'false', 32, '8 16 16 8', true, true, true], 2],
        [['radio', 'false', 32, '16 8 8 16', true, true, true], ['radio', 'true', 32, '8 16 16 8', true, true, true]],
        ['true', true, ['task', 'all']]]);
    });

    await step('editor tab: after × or Delete hides a tab, focus moves to the next tab, or the previous one at the end', async () => {
      const r = await js(`const strip = document.createElement('div'); document.body.append(strip);
        const [a, b, c] = ['a.ts', 'b.ts', 'c.ts'].map((label) => M3.editorTab({ label }));
        strip.append(a, b, c); const focused = () => document.activeElement.textContent;
        b.focus(); b.lastElementChild.click(); const afterMiddle = focused();
        c.focus(); c.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete' })); const afterLast = focused();
        strip.remove(); return [afterMiddle, afterLast]`);
      assert.deepEqual(r, ['c.tsclose', 'a.tsclose']);
    });

    await step('chat chip: the × shows only while the chat is open', async () => {
      const r = await js(`const c = M3.chatChip(); document.body.append(c); const x = () => getComputedStyle(c.lastElementChild).display;
        const open = x(); c.lastElementChild.click(); const closed = x(); c.remove(); return [open, closed]`);
      assert.deepEqual(r, ['flex', 'none']);
    });

    await step('review box: confirm, Cancel and Escape close it and give focus back to the button that opened it', async () => {
      const r = await js(`const c = M3.reviewComment({ text: 'x', assignees: ['Builder'] }); document.body.append(c);
        const press = (label) => { const b = [...c.querySelectorAll('button')].find((x) => x.textContent === label); b.click(); return b; };
        const focused = () => document.activeElement.textContent;
        press('Resolve'); press('Resolve'); const afterConfirm = focused();
        press('Close'); press('Cancel'); const afterCancel = focused();
        press('Assign'); c.querySelector('textarea').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        const afterEscape = [focused(), !!c.querySelector('textarea')];
        press('Assign'); const tabStops = [...c.querySelectorAll('[role=radio]')].map((b) => b.tabIndex); c.remove();
        return [afterConfirm, afterCancel, afterEscape, tabStops]`);
      assert.deepEqual(r, ['Resolve', 'Close', ['Assign', false], [0, -1, -1]]);
    });

    await step('reduced motion: the press morph, list selection and switch change at once', async () => {
      if (!win.webContents.debugger.isAttached()) win.webContents.debugger.attach();
      await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
      const r = await js(`const b = document.querySelectorAll('#sec-button button')[6]; b.dispatchEvent(new PointerEvent('pointerdown'));
        const radius = getComputedStyle(b).borderTopLeftRadius; b.dispatchEvent(new PointerEvent('pointerup'));
        const tree = document.querySelector('#tree-demo [role=tree]'); tree.select('tokens');
        const pill = tree.querySelector('[data-id=tokens] .rounded-full.h-full').style.width;
        const s = document.querySelectorAll('#sec-switch [role=switch]')[1]; s.click();
        return [M3.still(), radius, pill, s.firstElementChild.style.left, getComputedStyle(b, '::before').transitionDuration]`);
      assert.deepEqual(r, [true, '8px', '100%', '4px', '0s']);
    });
    await step('reduced motion: the glow of a working agent stands still', async () => {
      assert.equal(await js(`return getComputedStyle(document.querySelector('#sec-agent-row [data-glow]')).animationName`), 'none');
    });
    console.log('components: all passed');
    app.exit(0);
  } catch (e) {
    console.error(e);
    app.exit(1);
  }
});
