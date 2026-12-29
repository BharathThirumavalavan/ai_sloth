module.exports = (step, T) => {
  const { assert, tool } = T;
  const ok = (r) => assert.ok(!r.error, r.text);
  const VIEW = `document.querySelector('.egroup.focus .view-taskdoc')`, FRAME = `${VIEW}?.querySelector('iframe.pad-html')?.contentDocument`;
  const lit = (root) => `[...(${root}?.querySelectorAll('[data-lit]') || [])]`;
  const before = 'A line before it.\n\n'.repeat(60);
  const chip = (ref) => `[...document.querySelectorAll('#items button[data-link="${ref}"]')].at(-1)`;
  const click = async (ref) => {
    await T.openSession();
    await T.until(`the link ${ref} and its doc listed`, `!!${chip(ref)} && !!tdDoc(${JSON.stringify(ref.slice(4).split('#')[0])})`, 15000);
    await T.js(`${chip(ref)}.click(); return 1`);
  };
  const words = (root) => T.js(`return ${lit(root)}.map((el) => el.textContent.replace(/\\s+/g, ' ').trim())`);

  step('W121 a link to a line of a doc opens it there with that line lit, in text, a table and a repeated line', async () => {
    const md = `# Read document\n\n${before}The author turns it **on** in \`tools\`.\n\nSame words.\n\nSame words.\n\n| Who | Switch |\n|---|---|\n| Author | on or off |\n| Reader | none |\n\n- [ ] Ask the tester\n- Second point\n`;
    const at = (part, nth = 0) => md.split('\n').map((l, i) => [l, i + 1]).filter(([l]) => l.includes(part))[nth][1];
    const d = await T.call('taskdoc_add', { title: 'Read document', text: md });
    assert.ok(d.ok, d.error);
    const slug = d.doc.slug;
    const refs = [[at('The author'), 'The author turns it on in tools.'], [at('Author |'), 'Author on or off'], [at('Ask the'), 'Ask the tester'], [at('|---'), 'Who Switch']]
      .map(([n, said]) => [`doc:${slug}#L${n}`, said]);
    const second = `doc:${slug}#L${at('Same words', 1)}`, range = `doc:${slug}#L${at('Ask the')}-L${at('Second point')}`;
    ok(tool(T.SESSION, 'send_message', { text: `The author has the switch.\n\n**Sources**\n\n${[...refs.map((r) => r[0]), second, range].map((r) => `- ${r}`).join('\n')}` }));
    for (const [ref, said] of refs) {
      await click(ref);
      await T.until(`${ref} lit`, `${lit(VIEW)}.length === 1 && ${lit(VIEW)}[0].textContent.replace(/\\s+/g, '').includes(${JSON.stringify(said.replace(/ /g, ''))})`, 8000);
      assert.equal(await T.js(`const r = ${lit(VIEW)}[0].getBoundingClientRect(); return r.top > 0 && r.bottom < innerHeight`), true, `${ref} is on screen`);
    }
    await click(second);
    await T.until('the second of two same lines', `(() => { const all = [...(${VIEW}?.querySelectorAll('p') || [])].filter((p) => p.textContent === 'Same words.'); return all.length === 2 && !all[0].hasAttribute('data-lit') && all[1].hasAttribute('data-lit'); })()`, 8000);
    await click(range);
    await T.until('both lines of a range', `${lit(VIEW)}.length === 2`, 8000);
    await click(refs[0][0]);
    await T.until('lit again', `${lit(VIEW)}.length === 1`, 8000);
    await T.shot('w121-doc-line');
    await T.js(`${VIEW}.querySelector('.fv-md').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); return 1`);
    assert.deepEqual(await words(VIEW), [], 'a click in the page puts the light out');
  });

  step('W121 the same in a web page doc, and the tooltip names the line', async () => {
    const html = `<h1>Read page</h1>\n${'<p>A line before it.</p>\n'.repeat(60)}<table>\n<tr><td>Author</td><td>on or off</td></tr>\n</table>\n<div><p>In Sense chat there is nothing to turn on.</p></div>\n`;
    const n = html.split('\n').findIndex((l) => l.includes('Sense chat')) + 1;
    const page = 'read-page';
    ok(tool(T.SESSION, 'add_doc', { title: 'Read page', text: html, format: 'html' }));
    ok(tool(T.SESSION, 'send_message', { text: `No switch in the chat.\n\n**Sources**\n\n- doc:${page}#L${n}\n- doc:${page}#L${n - 2}` }));
    await click(`doc:${page}#L${n}`);
    await T.until('the line lit in the page', `${lit(FRAME)}.length === 1 && ${lit(FRAME)}[0].textContent.includes('nothing to turn on')`, 10000);
    assert.equal(await T.js(`const f = ${VIEW}.querySelector('iframe.pad-html').getBoundingClientRect(), r = ${lit(FRAME)}[0].getBoundingClientRect(); return f.top + r.top > 0 && f.top + r.bottom < innerHeight`), true, 'on screen');
    await T.shot('w121-page-line');
    await click(`doc:${page}#L${n - 2}`);
    await T.until('a table row in the page', `${lit(FRAME)}.length === 1 && ${lit(FRAME)}[0].tagName === 'TR'`, 10000);
    assert.equal(await T.js(`return M3.linkSays('doc', 'x#L12-L14')`), 'Opens the doc at L12-L14');
  });
};
