module.exports = (step, T) => {
  step('W85 measure text colour, size and weight in the chat (read only)', async () => {
    await T.closeAllTabs();
    await T.openSession();
    T.tool(T.SESSION, 'send_message', { text: 'Researching now: a ranked list.\n\nPlain body text here with **bold** and a table:\n\n| A | B |\n|---|---|\n| one | two |' });
    await T.sleep(1500);
    const out = await T.js(`const lum = (c) => { const v = c.match(/[\\d.]+/g).slice(0, 3).map(Number).map((x) => x / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
      const bg = (el) => { while (el) { const b = getComputedStyle(el).backgroundColor; if (b && !b.endsWith(', 0)') && b !== 'transparent') return b; el = el.parentElement; } return 'rgb(0,0,0)'; };
      const probe = document.createElement('canvas').getContext('2d');
      const rgb = (c) => { probe.fillStyle = '#000'; probe.fillStyle = c; probe.fillRect(0, 0, 1, 1); const d = probe.getImageData(0, 0, 1, 1).data; return 'rgb(' + d[0] + ',' + d[1] + ',' + d[2] + ')'; };
      const seen = {}; for (const el of document.querySelectorAll('#chat-col *, #side *, .rail *')) { if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue; const s = getComputedStyle(el), fg = rgb(s.color), b = rgb(bg(el));
        const L1 = lum(fg), L2 = lum(b), ratio = ((Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05)).toFixed(1); const k = [s.fontFamily.split(',')[0], s.fontSize, s.fontWeight, fg, b, ratio].join(' | '); seen[k] = (seen[k] || 0) + 1; }
      return Object.entries(seen).sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, n]) => n + ' × ' + k).join('\\n')`);
    console.log('\n' + out);
  });
};
