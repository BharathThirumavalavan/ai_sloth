// W20: a report's flowchart, state, class and entity-relationship diagrams open as editable whiteboards (figure.js, the
// bundle in vendor/whiteboard loaded on first open); a pie chart and a sequence diagram stay Mermaid pictures. A stand-in
// for the agent's diagram is the text a report holds. The board's edits and its outline are kept in the task's folder.
module.exports = (step, T) => {
  const { assert, fs, path, fx } = T;
  const TYPES = {
    flowchart: 'flowchart LR\n  ask[The ask] --> plan[Plan]\n  plan --> test{Tests pass?}\n  test -->|yes| done[Ready]',
    state: 'stateDiagram-v2\n  [*] --> Idle\n  Idle --> Working: start\n  Working --> Idle: stop',
    class: 'classDiagram\n  class Task {\n    +id\n    +run()\n  }\n  Task <|-- Review',
    er: 'erDiagram\n  TASK ||--o{ COMMENT : has\n  TASK { string id }',
  };
  const PIE = 'pie title Where the time went\n  "Build" : 42\n  "Tests" : 30';
  const SEQ = 'sequenceDiagram\n  Alice->>Bob: Hello';
  const fence = (src) => `\`\`\`mermaid\n${src}\n\`\`\``;
  const BOX = '#w20-box';

  const put = (blocks) => T.js(`
    document.querySelector('${BOX}')?.remove();
    const box = Object.assign(document.createElement('div'), { id: 'w20-box', className: 'md' });
    box.style.cssText = 'position: fixed; inset: 20px 40px auto 40px; max-height: calc(100vh - 40px); overflow: auto; z-index: 9999; display: flex; flex-direction: column; gap: 16px; padding: 16px; background: var(--bg); border: 1px solid var(--edge);';
    for (const [tag, attrs, text] of MD.markdown(${JSON.stringify(blocks.map(fence).join('\n\n'))})) {
      const f = document.createElement(tag);
      f.className = attrs.class || '';
      f.textContent = text;
      box.append(f);
    }
    document.body.append(box);
    await Figure.drawAll(box);`);
  const figs = () => `[...document.querySelectorAll('${BOX} figure.mermaid')]`;
  const board = (i) => `${figs()}[${i}]`;
  const WB = () => path.join(fx.g, 'whiteboards');

  step('w20 the four types show an Open as whiteboard button; a pie chart and a sequence diagram stay pictures', async () => {
    await put([...Object.values(TYPES), PIE, SEQ]);
    await T.until('every diagram shows as a picture', `${figs()}.length === 6 && ${figs()}.every((f) => f.querySelector('img.on')?.naturalWidth > 0)`, 20000);
    assert.deepEqual(await T.js(`return ${figs()}.map((f) => !!f.querySelector('.fig-bar button'))`), [true, true, true, true, false, false], 'only the four types offer a whiteboard');
  });

  for (const [i, name] of Object.keys(TYPES).entries()) {
    step(`w20 the ${name} diagram opens as a whiteboard with its boxes drawn`, async () => {
      await T.js(`${board(i)}.scrollIntoView(); ${board(i)}.querySelector('.fig-bar button').click()`);
      await T.until(`the ${name} whiteboard is up`, `!!${board(i)}.board?.api && ${board(i)}.board.api.getSceneElements().length > 1 && !!${board(i)}.querySelector('.excalidraw canvas')`, 30000);
      assert.equal(await T.js(`return ${board(i)}.querySelector('img')`), null, 'the picture gives way to the board');
      assert.ok(await T.js(`return ${board(i)}.querySelector('.fig-board').getBoundingClientRect().width > 600`), 'the board takes the width it sits in, as in a chat note\'s column');
      await T.sleep(500);
      await T.shot(`w20-whiteboard-${name}`);
    });
  }

  step('w20 an edit is kept with a text outline an agent can read, and the board comes back edited', async () => {
    await T.js(`const api = ${board(0)}.board.api;
      const note = { id: 'w20note', type: 'text', x: 40, y: 260, width: 160, height: 25, angle: 0, strokeColor: '#e6e6e6', backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 1,
        strokeStyle: 'solid', roughness: 0, opacity: 100, groupIds: [], frameId: null, roundness: null, seed: 1, version: 1, versionNonce: 1, isDeleted: false, boundElements: null,
        updated: 1, link: null, locked: false, text: 'Ask the reviewer first', fontSize: 20, fontFamily: 1, textAlign: 'left', verticalAlign: 'top', containerId: null,
        originalText: 'Ask the reviewer first', autoResize: true, lineHeight: 1.25 };
      api.updateScene({ elements: [...api.getSceneElements(), note] });`);
    const key = await T.js(`return ${board(0)}.dataset.board`), file = path.join(WB(), `${key}.txt`);
    for (let i = 0; i < 100 && !(fs.existsSync(file) && fs.readFileSync(file, 'utf8').includes('Ask the reviewer first')); i++) await T.sleep(100);
    assert.ok(fs.existsSync(file), 'an outline file is kept beside the board');
    const outline = fs.readFileSync(file, 'utf8');
    assert.match(outline, /Boxes:\n- The ask\n- Plan\n- Tests pass\? \(a decision\)\n- Ready/, `the boxes: ${JSON.stringify(outline)}`);
    assert.match(outline, /Arrows:\n- The ask -> Plan\n- Plan -> Tests pass\?\n- Tests pass\? -> Ready \(yes\)/, 'the arrows, with the label on the one that has it');
    assert.match(outline, /Notes:\n- Ask the reviewer first/, 'the edit is in the outline');
    assert.ok(!/"type"|"x":/.test(outline), 'the agent reads words, never the drawing');
    // the same diagram again, later: the saved board opens, not a fresh one
    await put([TYPES.flowchart]);
    await T.until('the picture shows', `!!document.querySelector('${BOX} figure.mermaid img.on')`, 20000);
    await T.js(`document.querySelector('${BOX} .fig-bar button').click()`);
    await T.until('the saved board is up', `!!document.querySelector('${BOX} figure.mermaid').board?.api && document.querySelector('${BOX} figure.mermaid').board.api.getSceneElements().some((e) => e.text === 'Ask the reviewer first')`, 30000);
    await T.sleep(500);
    await T.shot('w20-whiteboard-edited');
    console.log(`  [w20 outline]\n${outline.split('\n').map((l) => `    ${l}`).join('\n')}`);
    await T.js(`document.querySelector('${BOX}').remove()`);  // over the window, it would take the later parts' clicks
  });
};
