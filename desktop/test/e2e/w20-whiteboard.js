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
    const box = Object.assign(document.createElement('div'), { id: 'w20-box', className: 'md e2e-scratch' });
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
    await put([TYPES.flowchart]);
    await T.until('the picture shows', `!!document.querySelector('${BOX} figure.mermaid img.on')`, 20000);
    await T.js(`document.querySelector('${BOX} .fig-bar button').click()`);
    await T.until('the saved board is up', `!!document.querySelector('${BOX} figure.mermaid').board?.api && document.querySelector('${BOX} figure.mermaid').board.api.getSceneElements().some((e) => e.text === 'Ask the reviewer first')`, 30000);
    await T.sleep(500);
    await T.shot('w20-whiteboard-edited');
    console.log(`  [w20 outline]\n${outline.split('\n').map((l) => `    ${l}`).join('\n')}`);
    await T.js(`document.querySelector('${BOX}').remove()`);
  });

  const WORDS = 'flowchart TD\n  a[Goal card skipped] --> c[Waiting for your need]\n  b[Session restarted] --> c\n  c --> d{Need clear?}';
  const OPEN = `document.querySelector('${BOX} .fig-bar button').click()`, ONE = `document.querySelector('${BOX} figure.mermaid')`;
  const cutOff = () => T.js(`const pen = document.createElement('canvas').getContext('2d');
    return ${ONE}.board.api.getSceneElements().filter((e) => e.type === 'text').flatMap((e) => {
      pen.font = e.fontSize + 'px Virgil';
      const need = Math.max(...e.text.split('\\n').map((l) => pen.measureText(l).width));
      return need > e.width + 1 ? [e.text + ': needs ' + Math.round(need) + ', has ' + Math.round(e.width)] : [];
    })`);
  const boardUp = () => T.until('the whiteboard is up', `${ONE}?.board?.api?.getSceneElements().length > 1 && !!${ONE}.querySelector('[aria-label="Close whiteboard"]')`, 30000);

  step('w20 the × closes a whiteboard back to its picture, keeps what was just drawn, and leaves full screen', async () => {
    await put([WORDS]);
    await T.until('the picture shows', `!!${ONE}?.querySelector('img.on')`, 20000);
    await T.js(OPEN);
    await boardUp();
    await T.sleep(500);
    assert.deepEqual(await cutOff(), [], 'every word fits its text');
    const close = `${ONE}.querySelector('[aria-label="Close whiteboard"]')`;
    await T.js(`${close}.scrollIntoView({ block: 'nearest' })`);
    assert.ok(await T.js(`const b = ${close}.getBoundingClientRect(); return ${close}.contains(document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2))`), 'the × is on screen');
    await T.shot('w20-whiteboard-close');
    await T.js(`const api = ${ONE}.board.api, els = api.getSceneElements();
      api.updateScene({ elements: [...els, { ...els.find((e) => e.type === 'rectangle'), id: 'w20last', x: -200, boundElements: null }] });`);
    await T.js(`await new Promise(requestAnimationFrame); ${close}.click()`);
    await T.until('the picture is back with its button', `!!${ONE}.querySelector('img.on') && !${ONE}.querySelector('.fig-board') && ${ONE}.textContent.includes('Open as whiteboard')`, 8000);
    await T.js(OPEN);
    await boardUp();
    assert.ok(await T.js(`return ${ONE}.board.api.getSceneElements().some((e) => e.id === 'w20last')`), 'the last drawing was kept');
    await T.js(`${ONE}.querySelector('[data-full-screen]').click()`);
    await T.until('full screen', `document.fullscreenElement === ${ONE}`, 8000);
    await T.js(`${close}.click()`);
    await T.until('out of full screen, on the picture', `!document.fullscreenElement && !!${ONE}.querySelector('img.on')`, 8000);
  });

  step('w20 a whiteboard kept earlier with cut-off words opens with them whole', async () => {
    await T.js(OPEN);
    await boardUp();
    const key = await T.js(`return ${ONE}.dataset.board`);
    await T.js(`${ONE}.querySelector('[aria-label="Close whiteboard"]').click()`);
    await T.until('closed', `!!${ONE}.querySelector('img.on')`, 8000);
    const file = path.join(WB(), `${key}.json`), scene = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const e of scene.elements) if (e.type === 'text') Object.assign(e, { x: e.x + e.width * 0.1, width: e.width * 0.8 });
    fs.writeFileSync(file, JSON.stringify(scene));
    await T.js(OPEN);
    await boardUp();
    await T.sleep(500);
    assert.deepEqual(await cutOff(), [], 'the words are measured again');
    await T.shot('w20-whiteboard-measured-again');
    await T.js(`document.querySelector('${BOX}').remove()`);
  });

  step('w20 a session\'s diagram, edited on its whiteboard, goes back to that session as a message with Send to session', async () => {
    const r = T.tool(T.SESSION, 'send_diagram', { mermaid: 'flowchart LR\n  ask[Ask] --> ship[Ship]',
      caption: '**Plan: the ask goes to shipping**\n**What happened:**\n- The ask goes straight to shipping.\n**Nothing needed**' });
    assert.ok(!r.error, r.text);
    await T.js(`go('chat')`);
    const fig = `[...document.querySelectorAll('#items .item.note')].find((n) => n.textContent.includes('The ask goes straight to shipping.'))?.querySelector('figure.mermaid')`;
    const send = `[...${fig}.querySelectorAll('button')].find((b) => b.textContent.includes('Send to session'))`;
    await T.until('the picture', `${fig}?.querySelector('img')?.naturalWidth > 0`, 20000);
    await T.js(`${fig}.scrollIntoView({ block: 'center' }); [...${fig}.querySelectorAll('button')].find((b) => b.textContent.includes('Open as whiteboard')).click()`);
    await T.until('the board with Send to session', `!!${fig}.board?.api && ${fig}.board.api.getSceneElements().length > 1 && !!${send}`, 30000);
    await T.js(`const api = ${fig}.board.api, base = { angle: 0, strokeColor: '#e6e6e6', backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 1, strokeStyle: 'solid',
        roughness: 0, opacity: 100, groupIds: [], frameId: null, seed: 1, version: 1, versionNonce: 1, isDeleted: false, updated: 1, link: null, locked: false };
      const box = { ...base, id: 'w20review', type: 'rectangle', x: 40, y: 200, width: 160, height: 60, roundness: null, boundElements: [{ type: 'text', id: 'w20reviewText' }] };
      const label = { ...base, id: 'w20reviewText', type: 'text', x: 50, y: 218, width: 140, height: 25, roundness: null, boundElements: null, text: 'Review first', fontSize: 20, fontFamily: 1,
        textAlign: 'center', verticalAlign: 'middle', containerId: 'w20review', originalText: 'Review first', autoResize: true, lineHeight: 1.25 };
      api.updateScene({ elements: [...api.getSceneElements(), box, label] });`);
    const before = fx.rows('talk-sent.jsonl').length;
    await T.js(`${send}.scrollIntoView({ block: 'center' })`);
    assert.ok(await T.js(`const b = ${send}.getBoundingClientRect(); return b.width > 0 && b.top >= 0 && b.bottom <= innerHeight && b.left >= 0 && b.right <= innerWidth`), 'Send to session sits on screen');
    await T.shot('w20-whiteboard-send');
    await T.js(`const b = ${send}; b.click(); b.click(); b.click()`);
    await T.until('Sent to the session', `document.querySelector('#status').title === 'Sent to ' + roleName('${T.SESSION}')`, 15000);
    await T.until('the whiteboard closes back to the picture', `!!${fig}.querySelector('img.on') && !${fig}.querySelector('.fig-board')`, 8000);
    const sent = fx.rows('talk-sent.jsonl').slice(before), row = sent.at(-1);
    assert.equal(sent.length, 1, 'three quick clicks send one message');
    assert.equal(row?.to, T.SESSION, 'the edit goes to the session whose chat holds the diagram');
    assert.match(row.text, /^My version of your diagram:\nBoxes:\n- Ask\n- Ship\n- Review first\nArrows:\n- Ask -> Ship/, `the message: ${JSON.stringify(row.text)}`);
  });
};
