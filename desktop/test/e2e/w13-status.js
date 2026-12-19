module.exports = (step, T) => {
  const { assert, fx, fs, path } = T;
  const shots = async (name) => {
    const [w, h] = T.win.getContentSize();
    await T.size(1600, 1000); await T.shot(`${name}-1600`);
    await T.size(1100, 800); await T.shot(`${name}-1100`);
    await T.size(w, h);
  };
  const sloth = () => fs.writeFileSync(path.join(fx.g, 'group.json'), JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(fx.g, 'group.json'))), front: 'ai_sloth' }));

  step('W15 the user\'s lines that no note answered show one "no reply yet", under the newest, timed from the oldest', async () => {
    sloth();
    const sent = path.join(fx.g, 'talk-sent.jsonl'), was = fs.readFileSync(sent, 'utf8');
    const inbox = path.join(fx.g, 'inbox.jsonl'), inboxWas = fs.readFileSync(inbox, 'utf8'), before = fx.at(-4);
    fs.writeFileSync(inbox, fx.rows('inbox.jsonl').map((n) => `${JSON.stringify(n.at > before ? { ...n, at: before } : n)}\n`).join(''));
    fs.appendFileSync(sent, `${JSON.stringify({ at: fx.at(-3), text: 'is the retry in yet?', to: T.SESSION })}\n${JSON.stringify({ at: fx.at(-1), text: 'and the tests?', to: T.SESSION })}\n`);
    try {
      await T.js(`go('chat')`);
      const markOf = (line) => `[...document.querySelectorAll('#items .you')].find((y) => y.querySelector('.bubble').textContent.startsWith('${line}'))?.querySelector('.no-reply')`;
      const mark = markOf('and the tests?');
      await T.until('the mark under the newer line, 3 min from the older one', `${mark}?.textContent === 'no reply yet · 3 min' && !${mark}.hidden`, 10000);
      assert.deepEqual(await T.js(`return [${markOf('is the retry in yet?')}.hidden, [...document.querySelectorAll('#items .no-reply')].filter((m) => !m.hidden).length]`), [true, 1], 'the older line has none: one mark in the chat');
      await T.js(`${mark}.scrollIntoView({ block: 'center' })`);
      await shots('w15-unanswered');
      const answered = new Date(Date.now() + 1000).toISOString().replace(/\.\d+Z$/, 'Z');
      fs.appendFileSync(path.join(fx.g, 'inbox.jsonl'), `${JSON.stringify({ at: answered, from: T.SESSION, kind: 'info', by: 'test', re: fx.rows('talk-sent.jsonl').length, text: '**The retry is in**\n**What happened:**\n- Built and tested.\n**Nothing needed**' })}\n`);
      await T.until('a note re: the newer line takes the mark away, and none moves to the older line', `[...document.querySelectorAll('#items .no-reply')].every((m) => m.hidden)`, 10000);
    } finally {
      fs.writeFileSync(sent, was);
      fs.writeFileSync(inbox, inboxWas + fs.readFileSync(inbox, 'utf8').split('\n').slice(inboxWas.split('\n').length - 1).join('\n'));
    }
  });

  step('W16 a detail answer\'s report waits in Docs with a badge on Context; opened, its diagram steps and its chart draws', async () => {
    sloth();
    const report = ['## For the human: the retry now covers job updates', '', '## Where it broke: the update step', '```mermaid', 'flowchart LR', '%% step',
      '  ask[The ask] --> plan[Plan]', '%% step', '  plan --> build[Build]', '%% step', '  build --> done[Ready]', '```', '', '## Runs per day: fewer failures', '```mermaid',
      'xychart-beta', '  title "Failed updates per day"', '  x-axis [Mon, Tue, Wed, Thu]', '  y-axis "Failures" 0 --> 10', '  bar [8, 6, 2, 1]', '```'].join('\n');
    const file = path.join(fx.g, 'reports', 'retry-detail.md');
    fs.writeFileSync(file, report);
    const added = await T.call('pad_add', { title: 'retry-detail.md', text: report });
    assert.ok(added.ok, `the report is on the notepad (${added.error || added.status})`);
    const groupsBefore = await T.js(`return S.layout.groups.length`);
    fs.appendFileSync(path.join(fx.g, 'inbox.jsonl'), `${JSON.stringify({ at: fx.at(0), from: T.SESSION, kind: 'info', by: 'test', form: 'detail', report: file,
      text: '**The retry, in detail**\nReport: retry-detail' })}\n`);
    const key = `note:${added.id}`;
    try {
      await T.until('the report waits: a count on the Context rail item, no tab opened', `TD.waiting.has(${JSON.stringify(key)}) && !!document.querySelector('#activity [data-badge="notes"]').childElementCount`, 10000);
      assert.equal(await T.js(`return [S.layout.groups.length, Layout.groupOf(S.layout, ${JSON.stringify(key)})]`).then(JSON.stringify), JSON.stringify([groupsBefore, null]), 'nothing opened by itself');
      await T.js(`openTab({ kind: 'note', key: ${JSON.stringify(key)}, id: ${JSON.stringify(String(added.id))} }); return 1`);
      await T.until('opened, the badge goes', `!TD.waiting.has(${JSON.stringify(key)}) && !document.querySelector('#activity [data-badge="notes"]').childElementCount`);
      await T.until('the diagram and the chart show as pictures', `[...document.querySelectorAll('#pad-body figure.mermaid img.on')].filter((i) => i.naturalWidth > 0).length === 2`, 20000);
      assert.deepEqual(await T.js(`return [...document.querySelectorAll('#pad-body figure.mermaid')].map((f) => [f.querySelectorAll('img').length, f.querySelector('img.on').src.startsWith('data:image/svg+xml'), f.querySelector('.fig-count')?.textContent ?? null])`),
        [[3, true, '1 of 3'], [1, true, null]], 'a diagram of three frames, then a chart');
      await T.js(`[...document.querySelectorAll('#pad-body .fig-steps button')].find((b) => b.textContent === 'Next').click()`);
      assert.equal(await T.text('#pad-body .fig-count'), '2 of 3', 'Next moves to frame 2');
      await shots('w16-report');
      await T.js(`Tabs.close(${JSON.stringify(key)}, S.layout.groups.find((g) => g.tabs.some((t) => t.key === ${JSON.stringify(key)})).id)`);
      await T.until('closed', `!Layout.groupOf(S.layout, ${JSON.stringify(key)})`);
      await T.sleep(2500);
      assert.equal(await T.js(`return S.layout.groups.some((g) => g.tabs.some((t) => t.key === ${JSON.stringify(key)}))`), false, 'it opened the first time only');
    } finally {
      await T.call('pad_remove', { id: added.id });
    }
  });
};
