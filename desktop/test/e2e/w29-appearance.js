// W29: Settings, Appearance. The four base colours change the whole window at once, are kept in the settings, and
// Reset to default brings the window's own colours back. Shots are named w29-….
const { drawnRgb } = require('../drive');

module.exports = (step, T) => {
  const { assert } = T;
  const CHAT = '.egroup [data-key="chat"]';
  const drawn = (sel, prop) => T.js(`return ${drawnRgb}(getComputedStyle(document.querySelector('${sel}')).${prop})`);
  const shows = (what, sel, [bg, fg]) => T.until(what, async () => (await drawn(sel, 'backgroundColor')) === bg && (await drawn(sel, 'color')) === fg);  // the button fades between colours
  const saved = () => T.js(`return (await api.call('settings_get')).theme`);
  const openAppearance = async () => {
    await T.js(`Settings.open('appearance')`);
    await T.until('the Appearance page', `document.querySelector('#view-settings h1')?.textContent === 'Appearance'`);
  };

  step('W29 appearance: a colour picked in Settings recolours the window at once and is kept; Reset to default brings the default back', async () => {
    await T.click(CHAT);
    await T.shot('w29-window-default');
    await T.js(`openFile('app/names.js', 1, { preview: false })`);
    await T.until('an editor open', `!!document.querySelector('#view-file .monaco-editor-background')`, 15000);
    const sideBefore = await drawn('#side', 'backgroundColor');
    await openAppearance();
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('#view-settings [data-hex]')].map((x) => x.dataset.hex + ' ' + x.value)`),
      ['primary #51d7ef', 'secondary #b1cbd1', 'tertiary #fca675', 'background #111415'], 'each colour with its hex');
    assert.deepEqual(await T.js(`return [...document.querySelectorAll('#view-settings [data-hex]')].map((x) => x.closest('.st-row').firstChild.textContent)`),
      ['Primary (selection and buttons)', 'Secondary', 'Tertiary (indicators)', 'Background'], 'the colours named by what they do');
    assert.equal(await drawn('#view-settings [data-preview] button', 'backgroundColor'), 'rgb(81, 215, 239)', 'the preview\'s filled button in the default primary');
    assert.equal(await drawn('#user-slot .text-green', 'color'), 'rgb(153, 251, 139)', 'the user\'s avatar wears its own green, apart from the teal and the orange');
    // a narrow group wraps the preview: the parts that share its first row are on one centre line
    assert.deepEqual(await T.js(`return [...document.querySelector('#view-settings [data-preview]').children].map((x) => { const r = x.getBoundingClientRect(); return [r.top + r.height / 2, Math.round(r.height), r.top, r.bottom]; })`)
      .then((r) => { const row = r.filter(([, , top]) => top < r[0][3]); return [Math.max(...row.map(([mid]) => mid)) - Math.min(...row.map(([mid]) => mid)) <= 1, r[0][1] === r[1][1]]; }),
      [true, true], 'the preview\'s button, chip, card and bubble on one centre line per row, the chip as tall as the button');
    await T.shot('w29-appearance-default');

    await T.js(`const p = document.querySelector('[data-colour=primary]'); p.value = '#6750a4'; p.dispatchEvent(new Event('input', { bubbles: true }));`);
    const pink = await T.js(`const s = Object.assign(document.createElement('span'), { style: 'background: var(--color-settings-container); color: var(--color-on-settings-container)' }); document.body.append(s); const c = [${drawnRgb}(getComputedStyle(s).backgroundColor), ${drawnRgb}(getComputedStyle(s).color)]; s.remove(); return c`);
    await shows('the open gear in the rail keeps Settings\' own pink, whatever the primary', '#settings-open', pink);
    assert.equal(await T.js(`return document.querySelector('[data-hex=primary]').value`), '#6750a4', 'the hex follows the picker');
    await T.js(`document.querySelector('[data-colour=primary]').dispatchEvent(new Event('change', { bubbles: true }))`);
    await T.until('the colour kept', async () => (await saved()).primary === '#6750a4');

    for (const [k, v] of [['secondary', '#625b71'], ['tertiary', '#7d5260'], ['background', '#1c1b1f']]) {
      await T.js(`const x = document.querySelector('[data-hex=${k}]'); x.value = '${v}'; x.dispatchEvent(new Event('input')); x.dispatchEvent(new Event('change'))`);
      await T.until(`${k} kept`, async () => (await saved())[k] === v);
    }
    assert.equal(await drawn('#view-settings', 'backgroundColor'), 'rgb(28, 27, 31)', 'the page on the new background');
    assert.equal(await drawn('.monaco-editor-background', 'backgroundColor'), 'rgb(28, 27, 31)', 'the open editor recoloured at once');
    assert.notEqual(await drawn('#side', 'backgroundColor'), sideBefore, 'the side bar follows the background too');
    await T.shot('w29-appearance-alt');
    await T.click(CHAT);
    await T.shot('w29-window-alt');

    await openAppearance();
    await T.click('[data-reset-theme]');
    await T.until('the default colours kept', async () => JSON.stringify(await saved()) === '{}');
    await shows('the gear back on the default primary\'s tonal container', '#settings-open', ['rgb(0, 78, 90)', 'rgb(161, 239, 255)']);
    assert.deepEqual([await drawn('#view-settings', 'backgroundColor'), await T.js(`return document.querySelector('[data-hex=primary]').value`)],
      ['rgb(17, 20, 21)', '#51d7ef'], 'the default background is back, and the page shows the default hex');
  });
};
