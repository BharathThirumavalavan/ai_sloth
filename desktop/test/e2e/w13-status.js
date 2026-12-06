const { execFileSync } = require('node:child_process');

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

  const agentIs = (cond) => `Statusbar.agentLines(S.team?.progress || []).some((a) => ${cond})`;
  step('W13 the window says what each session is on; no progress line runs over the chat', async () => {
    const coordScreen = path.join(fx.hcDir, `${fx.issue}-coordinator.screen`), coordWas = fs.readFileSync(coordScreen, 'utf8');
    const statesWas = fs.readFileSync(path.join(fx.hcDir, 'states.json'), 'utf8'), screenWas = fs.existsSync(builderScreen) ? fs.readFileSync(builderScreen, 'utf8') : null;
    fs.mkdirSync(path.join(fx.g, 'doing'), { recursive: true });
    fs.writeFileSync(path.join(fx.g, 'doing', 'builder.json'), JSON.stringify({ at: fx.at(0), role: 'builder', point: 1, step: 3, total: 5, what: 'Adding the retry to job updates' }));
    T.screen('builder', '● Edit app/retry.js\n◯ general-purpose  Run unit tests\n');
    T.states({ coordinator: 'idle', builder: 'working', tester: 'idle' });
    try {
      await T.js(`go('chat')`);
      await T.until('the builder is listed at work', agentIs(`a.role === 'builder' && a.state === 'working' && a.doing === 'Adding the retry to job updates'`), 10000);
      assert.equal(await T.js(`return !!document.querySelector('#agents-chip')?.getClientRects().length`), false, 'no agents chip: the steps list holds the sessions');
      await T.until('the working line says so', `document.querySelector('#working-text').textContent === 'The builder is working'`);
      assert.equal(await T.js(`return !!document.querySelector('.progress-line')`), false, 'and no line runs over the chat');
      assert.equal(await T.js(`return document.querySelector('#statusbar').getBoundingClientRect().height`), 24);
      await shots('w13-statusbar');
      T.screen('builder', '● Done.\n');
      fs.writeFileSync(coordScreen, coordWas.replace(/^.*◯.*\n/m, ''));
      T.states({ builder: 'idle' });
      await T.until('nobody works: the working line goes', `document.querySelector('#working-text').textContent === ''`, 10000);
    } finally {
      fs.rmSync(path.join(fx.g, 'doing'), { recursive: true, force: true });
      if (screenWas === null) fs.rmSync(builderScreen, { force: true }); else fs.writeFileSync(builderScreen, screenWas);
      fs.writeFileSync(path.join(fx.hcDir, 'states.json'), statesWas);
      fs.writeFileSync(coordScreen, coordWas);
    }
  });

  step('W13 work typed into the builder\'s terminal is what the window says it is on: its prompt hook writes the row', async () => {
    const rows = path.join(fx.g, 'progress.jsonl'), was = fs.existsSync(rows) ? fs.readFileSync(rows, 'utf8') : null, statesWas = fs.readFileSync(path.join(fx.hcDir, 'states.json'), 'utf8');
    const hook = path.join(__dirname, '..', '..', '..', 'skill', 'scripts', 'activity.py');
    execFileSync('python3', [hook, 'hook', fx.g, fx.issue, 'builder'], { input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', prompt: `[group ${fx.issue}] BUILD Point 1 (retries) — brief: points/1.md` }) });
    T.states({ builder: 'working' });
    try {
      await T.js(`go('chat')`);
      await T.until('the builder is building point 1', agentIs(`a.role === 'builder' && a.doing === 'Building: retries (1)'`), 10000);
      await shots('w13-handed');
    } finally {
      if (was === null) fs.rmSync(rows, { force: true }); else fs.writeFileSync(rows, was);
      fs.writeFileSync(path.join(fx.hcDir, 'states.json'), statesWas);
    }
  });

  step('W15 the user\'s lines that no note answered show one "no reply yet", under the newest, timed from the oldest', async () => {
    sloth();
    const sent = path.join(fx.g, 'talk-sent.jsonl'), was = fs.readFileSync(sent, 'utf8');
    const inbox = path.join(fx.g, 'inbox.jsonl'), inboxWas = fs.readFileSync(inbox, 'utf8'), before = fx.at(-4);
    fs.writeFileSync(inbox, fx.rows('inbox.jsonl').map((n) => `${JSON.stringify(n.at > before ? { ...n, at: before } : n)}\n`).join(''));
    fs.appendFileSync(sent, `${JSON.stringify({ at: fx.at(-3), text: 'is the retry in yet?' })}\n${JSON.stringify({ at: fx.at(-1), text: 'and the tests?' })}\n`);
    try {
      await T.js(`go('chat')`);
      const markOf = (line) => `[...document.querySelectorAll('#items .you')].find((y) => y.querySelector('.bubble').textContent.startsWith('${line}'))?.querySelector('.no-reply')`;
      const mark = markOf('and the tests?');
      await T.until('the mark under the newer line, 3 min from the older one', `${mark}?.textContent === 'no reply yet · 3 min' && !${mark}.hidden`, 10000);
      assert.deepEqual(await T.js(`return [${markOf('is the retry in yet?')}.hidden, [...document.querySelectorAll('#items .no-reply')].filter((m) => !m.hidden).length]`), [true, 1], 'the older line has none: one mark in the chat');
      await T.js(`${mark}.scrollIntoView({ block: 'center' })`);
      await shots('w15-unanswered');
      const answered = new Date(Date.now() + 1000).toISOString().replace(/\.\d+Z$/, 'Z');
      fs.appendFileSync(path.join(fx.g, 'inbox.jsonl'), `${JSON.stringify({ at: answered, from: 'coordinator', kind: 'info', by: 'test', re: fx.rows('talk-sent.jsonl').length, text: '**The retry is in**\n**What happened:**\n- Built and tested.\n**Nothing needed**' })}\n`);
      await T.until('a note re: the newer line takes the mark away, and none moves to the older line', `[...document.querySelectorAll('#items .no-reply')].every((m) => m.hidden)`, 10000);
    } finally {
      fs.writeFileSync(sent, was);
      fs.writeFileSync(inbox, inboxWas + fs.readFileSync(inbox, 'utf8').split('\n').slice(inboxWas.split('\n').length - 1).join('\n'));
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
