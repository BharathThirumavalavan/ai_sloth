module.exports = (step, T) => {
  const { assert } = T;
  const measure = (font, weight) => T.js(`return (async () => {
    await Promise.all(${font}.split(',').map((f) => document.fonts.load('${weight} 14px ' + f, 'a ')));
    const el = document.createElement('span');
    el.style.cssText = 'position:absolute;white-space:pre;font:${weight} 14px/normal ' + ${font};
    const size = (text) => { el.textContent = text; return el.getBoundingClientRect(); };
    document.body.append(el);
    const gap = size('a a').width - size('aa').width, height = size('a a').height;
    el.remove();
    return { gap, height };
  })()`);
  const SANS = `getComputedStyle(document.documentElement).getPropertyValue('--font-sans')`, MONO = SANS.replace('sans', 'mono'), PLAIN = `"'Plus Jakarta Sans'"`;

  step('w97 the gap between words is wider on Windows only, and lines keep their height', async () => {
    for (const weight of [500, 600, 700]) {
      const shown = await measure(SANS, weight), plain = await measure(PLAIN, weight);
      const wider = shown.gap - plain.gap;
      if (process.platform === 'win32') assert.ok(wider > 0.6 && wider < 1.1, `weight ${weight}: ${wider} px wider`);
      else assert.equal(wider, 0, `weight ${weight}`);
      assert.equal(shown.height, plain.height, `line height at weight ${weight}`);
    }
  });

  step('w97 the message box uses the same gap as the chat, and code keeps its own font', async () => {
    const wide = process.platform === 'win32';
    const fonts = await T.js(`return ['#msg', '#view-chat'].map((s) => getComputedStyle(document.querySelector(s)).fontFamily)`);
    for (const font of fonts) assert.equal(font.includes('Wider Space'), wide, font);
    assert.ok(!(await T.js(`return ${MONO}`)).includes('Wider Space'));
  });
};
