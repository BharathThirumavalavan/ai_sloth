// W30: what an agent's chat note can hold, as the user sees it. A stand-in coordinator calls the engine's real tools
// through its own tool server (send_message, send_diagram): a Markdown table is a table, each of the twelve Mermaid types the
// engine accepts draws as a picture, the flowchart, graph, state, class and ER ones offer Open as whiteboard and open
// as a board in the chat, a type the engine does not know is refused before the user sees it, and a link chip opens
// the same way for a click and a Ctrl+click, once. Run alone: E2E_ONLY=w30-chat-content
module.exports = (step, T) => {
  const { assert, fs, path, fx, tool } = T;
  const ok = (r) => assert.ok(!r.error, r.text);
  const caption = (title, line) => `**Diagrams: ${title}**\n**What happened:**\n- ${line}\n**Nothing needed**`;
  const noteWith = (words) => `[...document.querySelectorAll('#items .item.note')].find((n) => n.textContent.includes(${JSON.stringify(words)}))`;
  const BOARDS = {
    flowchart: 'flowchart LR\n  ask[Ask] --> plan[Plan]',
    graph: 'graph TD\n  a[Start] --> b[Stop]',
    state: 'stateDiagram-v2\n  [*] --> Idle\n  Idle --> Working: start',
    class: 'classDiagram\n  class Task {\n    +id\n  }\n  Task <|-- Review',
    er: 'erDiagram\n  TASK ||--o{ COMMENT : has',
  };
  const PICTURES = {
    sequence: 'sequenceDiagram\n  Alice->>Bob: Hello',
    gantt: 'gantt\n  title Plan\n  dateFormat YYYY-MM-DD\n  section Build\n  Retry :a1, 2026-11-01, 3d',
    pie: 'pie title Where the time went\n  "Build" : 42\n  "Tests" : 30',
    journey: 'journey\n  title Sign in\n  section Start\n  Open app: 5: User',
    mindmap: 'mindmap\n  root((Retry))\n    Wait\n    Give up',
    timeline: 'timeline\n  title Releases\n  2026 : alpha\n  2027 : beta',
  };
  const line = (name) => `The ${name} type drawn in the chat.`;

  step('w30 a Markdown table in an agent\'s note shows as a table, its header and each row in their cells', async () => {
    const group = path.join(fx.g, 'group.json');
    fs.writeFileSync(group, JSON.stringify({ ...JSON.parse(fs.readFileSync(group, 'utf8')), front: 'ai_sloth' }));
    ok(tool('coordinator', 'send_message', { text: '**Retry: three cases ran on this machine**\n**What happened:**\n- Every case passed.\n\n| Case | Result | Time |\n|---|---|---|\n| 429 | passed | 2 s |\n| 500 | passed | 1 s |\n| timeout | passed | 9 s |\n**Nothing needed**' }));
    await T.js(`go('chat')`);
    await T.until('the note with its table', `!!${noteWith('Every case passed.')}?.querySelector('table')`, 15000);
    assert.deepEqual(await T.js(`const t = ${noteWith('Every case passed.')}.querySelector('table');
      return [[...t.querySelectorAll('th')].map((c) => c.textContent), [...t.querySelectorAll('tbody tr')].map((r) => [...r.cells].map((c) => c.textContent))]`),
    [['Case', 'Result', 'Time'], [['429', '✅ passed', '2 s'], ['500', '✅ passed', '1 s'], ['timeout', '✅ passed', '9 s']]], 'the header and the three rows, word for word, a status word with its mark');
    assert.equal(await T.js(`return ${noteWith('Every case passed.')}.textContent.includes('|---')`), false, 'no Markdown pipes left as text');
    await T.js(`${noteWith('Every case passed.')}.scrollIntoView({ block: 'center' })`);
    await T.shot('w30-chat-table');
  });

  step('w30 every Mermaid type the engine accepts draws as a picture in the chat; flowchart, graph, state, class and ER offer Open as whiteboard', async () => {
    for (const [name, src] of Object.entries({ ...BOARDS, ...PICTURES })) ok(tool('coordinator', 'send_diagram', { mermaid: src, caption: caption(`the ${name} diagram drawn`, line(name)) }));
    const names = [...Object.keys(BOARDS), ...Object.keys(PICTURES)];
    const fig = (name) => `${noteWith(line(name))}?.querySelector('figure.mermaid')`;
    await T.until('all twelve pictures drawn', `${JSON.stringify(names)}.every((n) => { const f = [...document.querySelectorAll('#items .item.note')].find((x) => x.textContent.includes('The ' + n + ' type drawn in the chat.'))?.querySelector('figure.mermaid'); return f?.querySelector('img')?.naturalWidth > 0; })`, 60000);
    const offers = {};
    for (const n of names) offers[n] = await T.js(`return [...${fig(n)}.querySelectorAll('button')].some((b) => b.textContent.includes('Open as whiteboard'))`);
    assert.deepEqual(offers, { flowchart: true, graph: true, state: true, class: true, er: true, sequence: false, gantt: false, pie: false, journey: false, mindmap: false, timeline: false },
      'the five board types offer a whiteboard, the others stay pictures');
    for (const n of ['gantt', 'mindmap']) { await T.js(`${fig(n)}.scrollIntoView({ block: 'center' })`); await T.shot(`w30-chat-${n}`); }
  });

  step('w30 Open as whiteboard on a chat note\'s state diagram opens a board as wide as the note, with its boxes', async () => {
    const fig = `${noteWith(line('state'))}.querySelector('figure.mermaid')`;
    await T.js(`${fig}.scrollIntoView({ block: 'center' }); [...${fig}.querySelectorAll('button')].find((b) => b.textContent.includes('Open as whiteboard')).click()`);
    await T.until('the board is up with its boxes', `!!${fig}.board?.api && ${fig}.board.api.getSceneElements().length > 1 && !!${fig}.querySelector('.excalidraw canvas')`, 30000);
    const [board, note] = await T.js(`return [${fig}.querySelector('.fig-board').getBoundingClientRect().width, ${fig}.closest('.note-body, .item').getBoundingClientRect().width].map(Math.round)`);
    assert.ok(board > 300 && board <= note, `the board takes the note's width (${board}px of ${note}px)`);
    await T.sleep(500);
    await T.shot('w30-chat-whiteboard');
  });

  step('w30 a diagram of a type the engine does not know is refused, and the user never sees it', async () => {
    const before = await T.js(`return document.querySelectorAll('#items .item.note').length`);
    const r = tool('coordinator', 'send_diagram', { mermaid: 'bogusChart\n  a b', caption: caption('the unknown type refused', 'This one must never show.') });
    assert.ok(r.error && /starts with its type/.test(r.text), r.text);
    await T.sleep(1500);
    assert.deepEqual(await T.js(`return [document.querySelectorAll('#items .item.note').length, !!${noteWith('This one must never show.')}]`), [before, false]);
  });

  step('w30 a path:line chip opens the file beside the chat at that line, for a click and a Ctrl+click alike, as one tab', async () => {
    ok(tool('coordinator', 'send_message', { text: '**Retry: where the wait is set**\n**What happened:**\n- The wait is read at app/names.js:2 now.\n**Nothing needed**' }));
    const chip = `${noteWith('The wait is read at')}?.querySelector('button.fileref')`;
    await T.until('the chip', `!!${chip}`, 15000);
    const tabs = () => T.js(`return document.querySelectorAll('.egroup [data-key="file:app/names.js"]').length`);
    const cursor = () => T.js(`const g = [...G.values()].find((x) => x.codeKey === 'file:app/names.js' && activeTab(x.id)?.key === 'file:app/names.js'); return g?.code?.getPosition()?.lineNumber ?? null`);
    const press = async (modifiers) => {
      await T.js(`go('chat')`);
      await T.until('the chat shows', `document.querySelector('#view-chat').getClientRects().length > 0`);
      const [x, y] = await T.js(`const c = ${chip}; c.scrollIntoView({ block: 'center' }); await new Promise((r) => requestAnimationFrame(r)); const b = c.getBoundingClientRect(); return [Math.round(b.left + b.width / 2), Math.round(b.top + b.height / 2)]`);
      T.wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1, modifiers });
      T.wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1, modifiers });
    };
    await T.js(`S.layout.groups.filter((g) => g.tabs.some((t) => t.key === 'file:app/names.js')).forEach((g) => closeTab('file:app/names.js', g.id))`);
    await T.until('no tab for the file yet', async () => (await tabs()) === 0);
    await press([]);
    await T.until('a click opens it on line 2', async () => (await cursor()) === 2, 10000);
    assert.equal(await T.js(`return document.querySelector('#view-chat').getClientRects().length > 0`), true, 'the chat stays in view beside it');
    await T.js(`const g = [...G.values()].find((x) => x.codeKey === 'file:app/names.js'); g.code.setPosition({ lineNumber: 1, column: 1 })`);
    await press(['control']);
    await T.until('a Ctrl+click puts it on line 2 again', async () => (await cursor()) === 2, 10000);
    assert.equal(await tabs(), 1, 'one tab for the file, never a second');
    assert.equal(await T.js(`return document.querySelector('#items .item.you:last-child')?.textContent?.includes('app/names.js') ?? false`), false, 'a click sends nothing');
    await T.shot('w30-chat-link-ctrl');
    await T.js(`go('chat')`);
  });
};
