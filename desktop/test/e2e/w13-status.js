// W13: what each session is on, in the status bar, and the progress line over the chat. W15: "no reply yet" under a
// line of the user's no note answered. W16: a detail answer's report opens beside the chat, its figures drawn.
module.exports = (step, T) => {
  const { assert, fx, fs, path } = T;
  const shots = async (name) => {
    const [w, h] = T.win.getContentSize();
    await T.size(1600, 1000); await T.shot(`${name}-1600`);
    await T.size(1100, 800); await T.shot(`${name}-1100`);
    await T.size(w, h);
  };
  const sloth = () => fs.writeFileSync(path.join(fx.g, 'group.json'), JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(fx.g, 'group.json'))), front: 'ai_sloth' }));
  const builderScreen = path.join(fx.hcDir, `${fx.issue}-builder.screen`);

  step('W13 the status bar says what each session is on, a click opens its details above it, and the chat\'s line fills to 3 of 5', async () => {
    const meta = path.join(fx.projects, fx.repo.replace(/[^A-Za-z0-9]/g, '-'), 'c0ffee00-0000-4000-8000-000000000001/subagents/agent-a1.meta.json'), metaWas = fs.readFileSync(meta, 'utf8');
    const statesWas = fs.readFileSync(path.join(fx.hcDir, 'states.json'), 'utf8'), screenWas = fs.existsSync(builderScreen) ? fs.readFileSync(builderScreen, 'utf8') : null;
    fs.mkdirSync(path.join(fx.g, 'doing'), { recursive: true });
    // point 1: its plan row is the first row of both the fixture's plan and the version 2 the main list writes
    fs.writeFileSync(path.join(fx.g, 'doing', 'builder.json'), JSON.stringify({ at: fx.at(0), role: 'builder', point: 1, step: 3, total: 5, what: 'Adding the retry to job updates' }));
    T.screen('builder', '● Edit app/retry.js\n◯ general-purpose  Run unit tests\n');
    T.states({ coordinator: 'idle', builder: 'working', tester: 'idle' });
    try {
      await T.js(`go('chat')`);
      await T.until('the builder\'s item, working', `document.querySelector('#sb-agent-builder')?.textContent === 'Builder · Adding the retry to job updates · 3 of 5' && document.querySelector('#sb-agent-builder').classList.contains('s-working')`, 10000);
      assert.deepEqual(await T.js(`const b = document.querySelector('#sb-agent-builder'), s = getComputedStyle(b.querySelector('svg'));
        return [b.localName, b.getAttribute('aria-label'), s.color, b.closest('#sb-left') !== null]`),
      ['button', 'Builder, working, Adding the retry to job updates, step 3 of 5', 'rgb(43, 163, 183)', true], 'a button, named for a screen reader, its icon teal while it works');
      assert.deepEqual(await T.js(`const h = document.querySelector('#sb-agent-builder-0'), b = document.querySelector('#sb-agent-builder');
        return [h.textContent, h.classList.contains('compact'), h.previousElementSibling === b || getComputedStyle(h).order - getComputedStyle(b).order === 1]`),
      ['↳ Run unit tests', true, true], 'the helper is a compact item right after its session');
      assert.equal(await T.text('#sb-agent-tester'), 'Tester · idle');
      await T.until('the chat\'s line is at 3 of 5', `(() => { const l = document.querySelector('#view-chat > .progress-line'); return l.classList.contains('discrete') && l.querySelector('.progress-bit').style.width === '60%'; })()`);
      await T.until('drawn 60% wide, after its 100 ms move', `(() => { const l = document.querySelector('#view-chat > .progress-line'); return Math.round(l.querySelector('.progress-bit').getBoundingClientRect().width / l.getBoundingClientRect().width * 100) === 60; })()`, 2000);
      assert.equal(await T.js(`return document.querySelector('#statusbar').getBoundingClientRect().height`), 22);
      // what is drawn, not the text: the glyphs of "3 of 5" lie inside the item and the bar, and their element is not cut
      const countDrawn = `const b = document.querySelector('#sb-agent-builder'), w = document.createTreeWalker(b, NodeFilter.SHOW_TEXT);
        let n; while ((n = w.nextNode()) && !n.data.includes('3 of 5'));
        if (!n) return 'no 3 of 5';
        const r = document.createRange(); r.setStart(n, n.data.indexOf('3 of 5')); r.setEnd(n, n.data.indexOf('3 of 5') + 6);
        const c = r.getBoundingClientRect(), i = b.getBoundingClientRect(), bar = document.querySelector('#sb-left').getBoundingClientRect(), p = n.parentElement;
        return { inside: c.width > 0 && c.left >= i.left && c.right <= i.right && c.right <= bar.right, whole: p.scrollWidth <= p.clientWidth }`;
      const [w0, h0] = T.win.getContentSize();
      for (const [w, h] of [[1600, 1000], [1100, 800]]) {
        await T.size(w, h);
        assert.deepEqual(await T.js(countDrawn), { inside: true, whole: true }, `"3 of 5" is drawn whole at ${w} wide, beside three sessions and their helpers`);
      }
      await T.size(w0, h0);
      await shots('w13-statusbar');

      await T.click('#sb-agent-builder');
      await T.until('the details box', `!!document.querySelector('#sb-pop')`);
      assert.deepEqual(await T.js(`const p = document.querySelector('#sb-pop');
        return [p.querySelector('.sb-pop-head').textContent, [...p.querySelectorAll('dt')].map((d) => [d.textContent, d.nextElementSibling.textContent]).filter(([k]) => k !== 'Last update'),
          /^\\d\\d:\\d\\d \\((just now|\\d+ min ago)\\)$/.test([...p.querySelectorAll('dt')].find((d) => d.textContent === 'Last update').nextElementSibling.textContent), p.querySelector('button').textContent]`),
      ['Builder · working', [['Doing', 'Adding the retry to job updates'], ['Plan row', '1 · Reminder reads the current technician'], ['Step', '3 of 5'], ['Helpers', '↳ Run unit tests']], true, 'Open live screen']);
      assert.ok(await T.js(`const p = document.querySelector('#sb-pop').getBoundingClientRect(), b = document.querySelector('#sb-agent-builder').getBoundingClientRect();
        return p.bottom <= b.top && p.left <= b.left + b.width / 2 && p.right >= b.left + b.width / 2`), 'the box sits above the item, its beak over the item');
      await shots('w13-popover');
      T.key('Escape');
      await T.until('Esc closes it', `!document.querySelector('#sb-pop')`);
      await T.click('#sb-agent-builder');
      await T.until('opened again', `!!document.querySelector('#sb-pop')`);
      T.wc.sendInputEvent({ type: 'mouseDown', x: 400, y: 300, button: 'left', clickCount: 1 });
      T.wc.sendInputEvent({ type: 'mouseUp', x: 400, y: 300, button: 'left', clickCount: 1 });
      await T.until('a click outside closes it', `!document.querySelector('#sb-pop')`);

      T.screen('builder', '● Done.\n');
      fs.writeFileSync(meta, JSON.stringify({ ...JSON.parse(metaWas), finished: true }));  // the coordinator's helper is done too
      T.states({ builder: 'idle' });
      await T.until('nobody works: the line fills, then hides', `document.querySelector('#view-chat > .progress-line').dataset.state === 'off'`, 8000);
      assert.equal(await T.text('#sb-agent-builder'), 'Builder · idle · 3 of 5', 'idle, it still says where it stopped');
    } finally {
      fs.rmSync(path.join(fx.g, 'doing'), { recursive: true, force: true });
      if (screenWas === null) fs.rmSync(builderScreen, { force: true }); else fs.writeFileSync(builderScreen, screenWas);
      fs.writeFileSync(path.join(fx.hcDir, 'states.json'), statesWas);
      fs.writeFileSync(meta, metaWas);
    }
  });

  step('W15 a line of the user\'s that no note answered shows "no reply yet" with how long it waits', async () => {
    sloth();
    const sent = path.join(fx.g, 'talk-sent.jsonl'), was = fs.readFileSync(sent, 'utf8');
    fs.appendFileSync(sent, `${JSON.stringify({ at: fx.at(-3), text: 'is the retry in yet?' })}\n`);
    try {
      await T.js(`go('chat')`);
      const mark = `[...document.querySelectorAll('#items .you')].find((y) => y.querySelector('.bubble').textContent.startsWith('is the retry in yet?'))?.querySelector('.no-reply')`;
      await T.until('the mark under the line', `${mark}?.textContent === 'no reply yet · 3 min' && !${mark}.hidden`, 10000);
      await T.js(`${mark}.scrollIntoView({ block: 'center' })`);
      await shots('w15-unanswered');
      const answered = new Date(Date.now() + 1000).toISOString().replace(/\.\d+Z$/, 'Z');
      fs.appendFileSync(path.join(fx.g, 'inbox.jsonl'), `${JSON.stringify({ at: answered, from: 'coordinator', kind: 'info', by: 'test', re: fx.rows('talk-sent.jsonl').length, text: '**The retry is in**\n**What happened:**\n- Built and tested.\n**Nothing needed**' })}\n`);
      await T.until('a note re: that line takes the mark away', `${mark}?.hidden === true`, 10000);
    } finally {
      fs.writeFileSync(sent, was);
    }
  });

  step('W16 a detail answer\'s report opens as a tab beside the chat, its diagram steps and its chart draws', async () => {
    sloth();
    const report = ['## For the human: the retry now covers job updates', '', '## Where it broke: the update step', '```mermaid', 'flowchart LR', '%% step',
      '  ask[The ask] --> plan[Plan]', '%% step', '  plan --> build[Build]', '%% step', '  build --> done[Ready]', '```', '', '## Runs per day: fewer failures', '```mermaid',
      'xychart-beta', '  title "Failed updates per day"', '  x-axis [Mon, Tue, Wed, Thu]', '  y-axis "Failures" 0 --> 10', '  bar [8, 6, 2, 1]', '```'].join('\n');
    const file = path.join(fx.g, 'reports', 'retry-detail.md');
    fs.writeFileSync(file, report);
    const added = await T.call('pad_add', { title: 'retry-detail.md', text: report });
    assert.ok(added.ok, `the report is on the notepad (${added.error || added.status})`);
    const groupsBefore = await T.js(`return S.layout.groups.length`);
    fs.appendFileSync(path.join(fx.g, 'inbox.jsonl'), `${JSON.stringify({ at: fx.at(0), from: 'coordinator', kind: 'info', by: 'test', form: 'detail', report: file,
      text: '**The retry, in detail**\nReport: retry-detail' })}\n`);
    const key = `note:${added.id}`;
    try {
      await T.until('the report opens beside the chat', `S.layout.groups.length === ${groupsBefore} + 1 && Tabs.active(S.layout.groups.find((g) => !g.tabs.some((t) => t.kind === 'chat')).id)?.key === ${JSON.stringify(key)}`, 10000);
      assert.equal(await T.js(`return document.querySelector('#view-chat').getClientRects().length > 0`), true, 'the chat stays on screen');
      await T.until('the diagram and the chart show as pictures', `[...document.querySelectorAll('#pad-body figure.mermaid img.on')].filter((i) => i.naturalWidth > 0).length === 2`, 20000);
      assert.deepEqual(await T.js(`return [...document.querySelectorAll('#pad-body figure.mermaid')].map((f) => [f.querySelectorAll('img').length, f.querySelector('img.on').src.startsWith('data:image/svg+xml'), f.querySelector('.fig-count')?.textContent ?? null])`),
        [[3, true, '1 of 3'], [1, true, null]], 'a diagram of three frames, then a chart');
      await T.js(`[...document.querySelectorAll('#pad-body .fig-steps button')].find((b) => b.textContent === 'Next').click()`);
      assert.equal(await T.text('#pad-body .fig-count'), '2 of 3', 'Next moves to frame 2');
      await shots('w16-report');
      await T.js(`Tabs.close(${JSON.stringify(key)}, S.layout.groups.find((g) => g.tabs.some((t) => t.key === ${JSON.stringify(key)})).id)`);
      await T.until('closed', `S.layout.groups.length === ${groupsBefore}`);
      await T.sleep(2500);
      assert.equal(await T.js(`return S.layout.groups.some((g) => g.tabs.some((t) => t.key === ${JSON.stringify(key)}))`), false, 'it opened the first time only');
    } finally {
      await T.call('pad_remove', { id: added.id });
    }
  });
};
