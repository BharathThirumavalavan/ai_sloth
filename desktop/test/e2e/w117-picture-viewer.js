module.exports = (step, T) => {
  const { assert, fs, path, fx } = T;
  const { nativeImage } = require('electron');
  const OPEN = `document.querySelector('dialog[open]')`, TABS = `document.querySelectorAll('#doc-head [data-key^="image:"]').length`;
  const picture = (name, width, height) => {
    const file = path.join(fx.g, 'attachments', name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, nativeImage.createFromPath(path.join(__dirname, '../../icon.png')).resize({ width, height }).toPNG());
    return { name, path: file, kind: 'image' };
  };
  const openLarge = async (name) => {
    await T.js(`[...document.querySelectorAll('#items .thumb')].find((b) => b.title.startsWith(${JSON.stringify(name)})).click(); return 1`);
    await T.until(`${name} large`, `${OPEN}?.querySelector('.picture-large')?.naturalWidth > 0`, 8000);
    await T.sleep(700);
  };
  const closed = (how) => T.until(`closed by ${how}`, `!document.querySelector('dialog')`, 5000);
  const clickAt = ([x, y]) => { for (const type of ['mouseDown', 'mouseUp']) T.wc.sendInputEvent({ type, x, y, button: 'left', clickCount: 1 }); };

  step('W117 a screenshot in the chat opens large over the chat; the close icon, a click outside and Esc close it; its tab icon opens a tab', async () => {
    await T.closeAllTabs();
    await T.openSession();
    const files = [picture('w117-tall.png', 900, 2400), picture('w117-wide.png', 2400, 700)];
    fs.appendFileSync(path.join(fx.g, 'talk-sent.jsonl'), `${JSON.stringify({ at: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), text: 'see these', to: T.SESSION, files })}\n`);
    await T.until('both thumbnails', `[...document.querySelectorAll('#items .thumb')].filter((b) => b.title.startsWith('w117-')).length === 2`, 15000);
    for (const { name } of files) {
      await openLarge(name);
      const seen = await T.js(`const d = ${OPEN}, all = [d.panel, ...d.querySelectorAll('button, .picture-large')].map((e) => e.getBoundingClientRect()), i = d.querySelector('.picture-large'), r = i.getBoundingClientRect();
        return { whole: all.every((b) => b.width > 0 && b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight), shape: Math.abs(r.width / r.height - i.naturalWidth / i.naturalHeight) < 0.02,
          icons: [...d.querySelectorAll('button .icon')].map((e) => e.textContent), tabs: ${TABS} }`);
      assert.deepEqual(seen, { whole: true, shape: true, icons: ['open_in_new', 'close'], tabs: 0 }, name);
      await T.shot(name.replace('.png', ''));
      await T.js(`${OPEN}.querySelector('[aria-label="Close"]').click(); return 1`);
      await closed('its icon');
    }
    await openLarge(files[1].name);
    clickAt([8, 300]);
    await closed('a click outside');
    await openLarge(files[1].name);
    T.key('Escape');
    await closed('Esc');
    await openLarge(files[0].name);
    await T.js(`${OPEN}.querySelector('[aria-label="Open in a tab"]').click(); return 1`);
    await closed('opening its tab');
    await T.until('its tab', `${TABS} === 1 && document.querySelector('[data-image-tab]')?.naturalWidth > 0`, 8000);
    await T.closeAllTabs();
  });
};
