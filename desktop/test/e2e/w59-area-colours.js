const { drawnRgb } = require('../drive');

module.exports = (step, T) => {
  const { assert } = T;
  const HUE = `((c) => { const m = ${drawnRgb}(c).match(/[\\d.]+/g).map(Number); const [r, g, b] = m.slice(0, 3).map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), mm = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    const A = 1.9779984951 * l - 2.4285922050 * mm + 0.4505937099 * s, B = 0.0259040371 * l + 0.7827717662 * mm - 0.8086757660 * s;
    return { chroma: Math.hypot(A, B), hue: (Math.atan2(B, A) * 180 / Math.PI + 360) % 360 }; })`;
  const near = (a, b) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b)) <= 25;
  const paintOf = (sel, prop) => `(() => { const el = [...document.querySelectorAll(${JSON.stringify(sel)})].find((x) => x.getClientRects().length); if (!el) return null;
    const own = [el, ...el.querySelectorAll('*')].find((x) => ${prop === 'color' ? 'true' : `${drawnRgb}(getComputedStyle(x).backgroundColor) !== 'rgba(0, 0, 0, 0)'`}); return own && getComputedStyle(own).${prop}; })()`;
  const keyOf = (v) => `(() => { const s = document.createElement('span'); s.style.color = 'var(${v})'; document.body.append(s); const c = getComputedStyle(s).color; s.remove(); return c; })()`;
  const rowClick = async (sel) => { await T.until(`a row ${sel}`, `!!document.querySelector(${JSON.stringify(sel)})`, 8000); await T.click(sel); await T.sleep(400); };
  const addDoc = () => {
    const { fx, fs, path } = T;
    fs.mkdirSync(path.join(fx.g, 'docs'), { recursive: true });
    fs.writeFileSync(path.join(fx.g, 'docs', 'area-colours.md'), '# Area colours\n\nSome words.\n');
    fx.taskDb('INSERT OR IGNORE INTO docs (slug, title, kind, path, summary, by, at) VALUES (?, ?, ?, ?, ?, ?, ?)', ['area-colours', 'Area colours', 'doc', 'docs/area-colours.md', '', 'agent:builder', '2026-12-01T10:00:00Z']);
  };
  const AREAS = [
    { area: 'code', key: '--sec-code', row: ['#side :is(.current, [aria-selected="true"])', 'backgroundColor'],
      open: async () => { await T.openTab('code'); await T.js(`openFile('app/reminders.js', null, { preview: false })`); await T.until('the file', `!!document.querySelector('.egroup.focus .monaco-editor')`, 10000); } },
    { area: 'scm', key: '--sec-scm', row: ['#grp-changes .scm-file.current, #grp-changes .scm-file[aria-selected="true"]', 'backgroundColor'],
      open: async () => { await T.openTab('scm'); await rowClick('#grp-changes .scm-file[data-path="app/reminders.js"]'); await T.until('the diff', `!!document.querySelector('.egroup.focus [data-action]')`, 10000); } },
    { area: 'search', key: '--sec-search', row: ['#side .sr-open', 'color'],
      open: async () => {
        await T.openTab('search');
        await T.js(`SR.folded = {}; SR.gone.clear(); const i = document.querySelector('#search-panel input'); i.value = 'technician'; i.dispatchEvent(new Event('input', { bubbles: true }))`);
        await T.until('the results', `!!document.querySelector('#side .sr-hit')`, 8000);
        await T.js(`openResults()`);
      } },
    { area: 'notes', key: '--sec-notes', row: ['#grp-taskdocs [aria-selected="true"]', 'backgroundColor'],
      open: async () => { addDoc(); await T.openTab('notes'); await T.until('the doc is read', `!!tdDoc('area-colours')`, 15000); await T.js(`openDoc('area-colours')`); } },
    { area: 'rules', key: '--sec-rules', row: ['#side [aria-selected="true"]', 'backgroundColor'],
      open: async () => { await T.openTab('rules'); await T.js(`openRules()`); } },
    { area: 'skills', key: '--sec-skills', row: ['#side [aria-selected="true"]', 'backgroundColor'],
      open: async () => { await T.openTab('skills'); await rowClick('[data-group^="skills:"] [role=option], #side-scroll .skill-row'); } },
    { area: 'settings', key: '--sec-settings', row: ['#side-settings [aria-selected="true"]', 'backgroundColor'],
      open: async () => { await T.js(`await Settings.open('tasks')`); await T.until('the Tasks page', `!!document.querySelector('#side-settings [aria-selected="true"]')`); } },
    { area: 'task', key: '--color-task', row: null,
      open: async () => { await T.js(`openIssues()`); await T.until('the Progress per task page', `!!document.querySelector('.egroup.focus [data-task-area]')`); } },
  ];

  step('W59 every area wears its own colour on its action items: its picked tab, a filled button on its page and its picked row; Chat keeps the teal', async () => {
    await T.openSession();
    await T.closeAllTabs();
    const look = async ({ area, key, row }) => T.js(`const hue = ${HUE};
      const tab = document.querySelector('#doc-head [aria-selected="true"]'), page = document.querySelector('.egroup.focus .group-body');
      const b = M3.button({ label: 'Probe' }); b.classList.add('e2e-scratch'); page.append(b); const filled = getComputedStyle(b).backgroundColor; b.remove();
      return { tabArea: tab.dataset.area, tab: hue(getComputedStyle(tab).backgroundColor), filled: ${drawnRgb}(filled), want: ${drawnRgb}(${keyOf(key)}), key: hue(${keyOf(key)}),
        row: ${row ? `${paintOf(row[0], row[1])} && hue(${paintOf(row[0], row[1])})` : 'null'} }`);
    for (const spec of AREAS) {
      await spec.open();
      await T.sleep(500);
      const got = await look(spec);
      await T.shot(`w59-${spec.area}`);
      assert.equal(got.tabArea, spec.area, `the picked tab belongs to ${spec.area}`);
      assert.ok(got.tab.chroma > 0.03 && near(got.tab.hue, got.key.hue), `the picked ${spec.area} tab is filled in its colour (hue ${got.tab.hue.toFixed(0)} against ${got.key.hue.toFixed(0)})`);
      assert.equal(got.filled, got.want, `a filled button on a ${spec.area} page is ${spec.key}`);
      if (spec.area === 'settings') {
        await T.js(`Panel.show('problems')`);
        await T.until('the panel shows Problems', `!!document.querySelector('#panel-tabs [aria-selected="true"]')?.getClientRects().length`);
        const panel = await T.js(`const hue = ${HUE}; return hue(getComputedStyle(document.querySelector('#panel-tabs [aria-selected="true"]')).backgroundColor)`);
        assert.ok(panel.chroma > 0.03 && near(panel.hue, got.key.hue), `the panel's picked tab wears the open area's colour (${JSON.stringify(panel)} against hue ${got.key.hue.toFixed(0)})`);
        await T.js(`setLayout({ ...S.layout, panelOpen: false })`);
      }
      if (!spec.row) continue;
      assert.ok(got.row && got.row.chroma > 0.03 && near(got.row.hue, got.key.hue), `the picked row of ${spec.area} is in its colour (${JSON.stringify(got.row)} against hue ${got.key.hue.toFixed(0)})`);
    }
    await T.click('#doc-head [data-key="chat"]');
    await T.until('the Chat tab picked', `!!document.querySelector('#doc-head [data-tab-kind="chat"][aria-selected="true"]')`);
    await T.sleep(400);
    const chat = await T.js(`const role = (n, where) => { const s = document.createElement('span'); s.style.background = 'var(--color-' + n + ')'; where.append(s); const c = ${drawnRgb}(getComputedStyle(s).backgroundColor); s.remove(); return c; };
      const page = document.querySelector('.egroup.focus .group-body');
      return [role('primary', page) === role('primary', document.body), ${drawnRgb}(getComputedStyle(document.querySelector('#doc-head [aria-selected="true"]')).backgroundColor) === role('primary-container', document.body)]`);
    assert.deepEqual(chat, [true, true], 'the chat page and its picked tab keep the teal');
  });
};
