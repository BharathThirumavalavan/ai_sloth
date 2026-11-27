// W16: a report's Mermaid fences drawn as pictures (figure.js), a diagram that steps through its frames and the charts.
// The figures are put on a box of their own over the page, built from md.js's tree the way the window builds one.
module.exports = (step, T) => {
  const { assert } = T;
  const FLOW = ['flowchart LR', '%% step', '  ask[The ask] --> plan[Plan, version 2]', '%% step', '  plan --> build[Build]',
    '%% step', '  build --> test{Tests pass?}', '  test -->|yes| done[Ready for review]', '  test -->|no| build'].join('\n');
  const CHARTS = ['xychart-beta', '  title "Test runs per day"', '  x-axis [Mon, Tue, Wed, Thu, Fri]', '  y-axis "Runs" 0 --> 40',
    '  bar [12, 30, 22, 35, 18]', '  line [10, 26, 20, 31, 16]'].join('\n');
  const PIE = ['pie title Where the time went', '  "Build" : 42', '  "Tests" : 30', '  "Review" : 18', '  "Waiting" : 10'].join('\n');
  const fence = (src) => `\`\`\`mermaid\n${src}\n\`\`\``;

  const put = (md) => T.js(`
    document.querySelector('#w16-box')?.remove();
    const box = Object.assign(document.createElement('div'), { id: 'w16-box', className: 'md' });
    box.style.cssText = 'position: fixed; inset: 60px 80px auto 80px; max-height: calc(100vh - 120px); overflow: auto; z-index: 9999; display: grid; gap: 16px; padding: 16px; background: var(--bg); border: 1px solid var(--edge); border-radius: 8px';
    for (const [tag, attrs, text] of MD.markdown(${JSON.stringify(md)})) {
      const f = document.createElement(tag);
      f.className = attrs.class || '';
      f.textContent = text;
      box.append(f);
    }
    document.body.append(box);
    await Figure.drawAll(box);`);
  const figures = () => T.js(`return [...document.querySelectorAll('#w16-box figure.mermaid')].map((f) => {
    const imgs = [...f.querySelectorAll('img')], on = f.querySelector('img.on');
    return { imgs: imgs.length, at: imgs.indexOf(on), data: !!on && on.src.startsWith('data:image/svg+xml'), shows: !!on && on.naturalWidth > 0,
      count: f.querySelector('.fig-count')?.textContent ?? null, error: f.querySelector('.fig-error')?.textContent ?? null };
  })`);
  const press = (label) => T.js(`[...document.querySelectorAll('#w16-box .fig-steps button')].find((b) => b.textContent === ${JSON.stringify(label)}).click()`);
  const shots = async (name) => {
    const [w, h] = T.win.getContentSize();
    await T.size(1600, 1000); await T.shot(`${name}-1600`);
    await T.size(1100, 800); await T.shot(`${name}-1100`);
    await T.size(w, h);
  };

  step('w16 a report diagram draws as a picture, and Back, Next and Play step through its frames', async () => {
    await put(`## Where it broke: the build step\n${fence(FLOW)}`);
    await T.until('the diagram shows', `document.querySelector('#w16-box figure.mermaid img.on')?.naturalWidth > 0`);
    assert.deepEqual(await figures(), [{ imgs: 3, at: 0, data: true, shows: true, count: '1 of 3', error: null }], 'three frames, the first one shown');
    assert.equal(await T.js(`return document.querySelectorAll('#w16-box figure svg, #w16-box figure foreignObject').length`), 0, 'no drawing markup on the page, only pictures');
    await press('Next');
    assert.deepEqual((await figures())[0], { imgs: 3, at: 1, data: true, shows: true, count: '2 of 3', error: null }, 'Next shows frame 2');
    await shots('w16-diagram');
    await press('Back');
    await press('Play');
    assert.equal(await T.text('#w16-box .fig-steps button:last-child'), 'Pause', 'Play turns into Pause while it plays');
    await T.until('Play reaches frame 2', `document.querySelector('#w16-box .fig-count').textContent === '2 of 3'`, 2500);
    await T.until('Play reaches frame 3 and stops', `document.querySelector('#w16-box .fig-count').textContent === '3 of 3' && document.querySelector('#w16-box .fig-steps button:last-child').textContent === 'Play'`, 2500);
    await T.js(`document.querySelector('#w16-box').remove()`);
  });

  step('w16 charts draw as pictures, and a diagram that cannot be drawn shows its source and why', async () => {
    await put(`${fence(CHARTS)}\n${fence(PIE)}`);
    await T.until('both charts show', `[...document.querySelectorAll('#w16-box figure.mermaid img.on')].filter((i) => i.naturalWidth > 0).length === 2`);
    assert.deepEqual(await figures(), [{ imgs: 1, at: 0, data: true, shows: true, count: null, error: null }, { imgs: 1, at: 0, data: true, shows: true, count: null, error: null }]);
    await shots('w16-chart');
    await put(fence('flowchart LR\n  a --> '));
    assert.deepEqual(await T.js(`const f = document.querySelector('#w16-box figure.mermaid'); return [f.querySelector('.fig-source')?.textContent, f.querySelector('.fig-error')?.textContent.split(':')[0], f.querySelectorAll('img').length]`),
      ['flowchart LR\n  a --> ', 'This diagram could not be drawn', 0]);
    await T.js(`document.querySelector('#w16-box').remove()`);
  });
};
