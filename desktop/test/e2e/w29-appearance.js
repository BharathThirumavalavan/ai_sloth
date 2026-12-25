const { drawnRgb } = require('../drive');

module.exports = (step, T) => {
  const { assert } = T;
  const CHAT = '#doc-head [data-key="chat"]';
  const drawn = (sel, prop) => T.js(`return ${drawnRgb}(getComputedStyle(document.querySelector('${sel}')).${prop})`);
  const shows = (what, sel, [bg, fg]) => T.until(what, async () => (await drawn(sel, 'backgroundColor')) === bg && (await drawn(sel, 'color')) === fg);
  const saved = () => T.js(`return (await api.call('settings_get')).theme`);
  const openAppearance = async () => {
    await T.js(`Settings.open('appearance')`);
    await T.until('the Appearance page', `document.querySelector('#view-settings h1')?.textContent === 'Appearance'`);
  };

  step('W29 appearance: a colour picked in Settings recolours the window at once and is kept; Reset to default brings the default back', async () => {
    await T.openSession();
    await T.click(CHAT);
    await T.shot('w29-window-default');
    await T.js(`openFile('app/names.js', 1)`);
    await T.until('an editor open', `!!document.querySelector('#view-file .monaco-editor-background')`, 15000);
    const sideBefore = await drawn('#side', 'backgroundColor');
    await openAppearance();
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('#view-settings [data-hex]')].map((x) => x.dataset.hex + ' ' + x.value)`),
      ['primary #80d5cf', 'secondary #b0ccc9', 'tertiary #b0c9e7', 'background #0e1514'], 'each colour with its hex');
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('#view-settings [data-hex]')].map((x) => x.closest('.st-row').firstChild.textContent)`),
      ['Primary', 'Secondary', 'Tertiary', 'Background'], 'the colours named short');
    assert.equal(await drawn('#view-settings [data-preview] button', 'backgroundColor'), 'rgb(128, 213, 207)', 'the preview\'s filled button in the default primary');
    assert.equal(await drawn('#user-slot .text-green', 'color'), 'rgb(193, 243, 105)', 'the user\'s avatar wears its own green, apart from the mint');
    assert.deepEqual(await T.js(`return [...document.querySelector('#view-settings [data-preview]').children].map((x) => { const r = x.getBoundingClientRect(); return [r.top + r.height / 2, Math.round(r.height), r.top, r.bottom]; })`)
      .then((r) => { const row = r.filter(([, , top]) => top < r[0][3]); return [Math.max(...row.map(([mid]) => mid)) - Math.min(...row.map(([mid]) => mid)) <= 1, r[0][1] === r[1][1]]; }),
      [true, true], 'the preview\'s button, chip, card and bubble on one centre line per row, the chip as tall as the button');
    await T.shot('w29-appearance-default');

    await T.js(`const p = document.querySelector('[data-colour=primary]'); p.value = '#6750a4'; p.dispatchEvent(new Event('input', { bubbles: true }));`);
    const settingsPage = (background) => T.js(`const s = document.body.appendChild(Object.assign(document.createElement('i'), { style: 'background: color-mix(in oklab, var(--sec-settings) var(--tint-page), ${background})' })); const c = ${drawnRgb}(getComputedStyle(s).backgroundColor); s.remove(); return c`);
    const settingsColour = () => T.js(`const s = Object.assign(document.createElement('span'), { style: 'background: var(--sec-settings); color: var(--sec-ink)' }); document.body.append(s); const c = [${drawnRgb}(getComputedStyle(s).backgroundColor), ${drawnRgb}(getComputedStyle(s).color)]; s.remove(); return c`);
    await shows('the open gear in the rail keeps the Settings colour, whatever primary is picked', '#settings-open', await settingsColour());
    assert.equal(await T.js(`return document.querySelector('[data-hex=primary]').value`), '#6750a4', 'the hex follows the picker');
    await T.until('the preview\'s filled button takes the new primary', async () => (await drawn('#view-settings [data-preview] button', 'backgroundColor')) === 'rgb(103, 80, 164)');
    assert.equal(await T.js(`const b = M3.button({ label: 'Probe' }); document.querySelector('#view-settings').append(b); const c = ${drawnRgb}(getComputedStyle(b).backgroundColor); b.remove(); return c`),
      await drawn('#settings-open', 'backgroundColor'), 'a filled button on the Settings page keeps the Settings pink');
    await T.js(`document.querySelector('[data-colour=primary]').dispatchEvent(new Event('change', { bubbles: true }))`);
    await T.until('the colour kept', async () => (await saved()).primary === '#6750a4');

    for (const [k, v] of [['secondary', '#625b71'], ['tertiary', '#7d5260'], ['background', '#1c1b1f']]) {
      await T.js(`const x = document.querySelector('[data-hex=${k}]'); x.value = '${v}'; x.dispatchEvent(new Event('input')); x.dispatchEvent(new Event('change'))`);
      await T.until(`${k} kept`, async () => (await saved())[k] === v);
    }
    assert.equal(await drawn('#view-settings', 'backgroundColor'), await settingsPage('#1c1b1f'), 'the page on the new background, with its Settings tint');
    assert.equal(await drawn('.monaco-editor-background', 'backgroundColor'), 'rgb(28, 27, 31)', 'the open editor recoloured at once');
    assert.notEqual(await drawn('#side', 'backgroundColor'), sideBefore, 'the side bar follows the background too');
    await T.shot('w29-appearance-alt');
    await T.click(CHAT);
    await T.shot('w29-window-alt');

    await openAppearance();
    await T.click('[data-reset-theme]');
    await T.until('the default colours kept', async () => JSON.stringify(await saved()) === '{}');
    await shows('the open gear still in the Settings colour after Reset', '#settings-open', await settingsColour());
    assert.deepEqual([await drawn('#view-settings', 'backgroundColor'), await T.js(`return document.querySelector('[data-hex=primary]').value`)],
      [await settingsPage('#0e1514'), '#80d5cf'], 'the default background is back, and the page shows the default hex');
  });
};
