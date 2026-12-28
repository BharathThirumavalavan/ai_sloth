const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { app } = require('electron');

const LAYER = '[data-inspect]', SHEET = `${LAYER} [data-inspect-sheet]`;

function tools(T) {
  const folder = path.join(T.fx.root, 'inspect'), noteOf = (n) => JSON.parse(fs.readFileSync(path.join(folder, `${n}.json`), 'utf8'));
  const mouse = (type, x, y) => T.wc.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 });
  const middleOf = (part) => T.js(`const r = document.querySelector(${JSON.stringify(part)}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]`);
  const say = (words) => T.js(`const f = document.querySelector('${LAYER} textarea'); f.value = ${JSON.stringify(words)}; f.dispatchEvent(new Event('input', { bubbles: true }))`);
  const freeze = async () => { T.key('I', ['control', 'shift']); await T.until('the frozen screen', `!!document.querySelector('${SHEET}')`); };
  const save = async () => { await T.click(`${LAYER} [data-inspect-save]`); await T.until('saved', `!document.querySelector('${LAYER}')`, 15000); };

  return { folder, noteOf, mouse, middleOf, say, freeze, save };
}

module.exports = (step, T) => {
  const marking = tools(T), { folder, noteOf, mouse, middleOf, say, freeze, save } = marking;

  step('W100 a normal window has no inspect code; inspect mode adds its badge', async () => {
    process.env.AI_SLOTH_INSPECT_DIR = folder;
    assert.equal(await T.js(`return typeof Inspector + document.querySelectorAll('[data-inspect-badge]').length`), 'undefined0');
    await assert.rejects(T.js(`return api.inspector('list')`));
    app.emit('second-instance', {}, [], '', { group: path.resolve(T.fx.g), inspecting: true });
    await T.until('the badge', `document.querySelector('[data-inspect-badge]')?.textContent.includes('Inspect')`);
  });

  step('W100 ctrl+shift+i: point at a part, say what should change, and the note keeps place, words and picture', async () => {
    const [x, y] = await middleOf('#command-center');
    await freeze();
    assert.equal(await T.js(`return document.querySelector('${LAYER} [data-inspect-save]').disabled`), true);
    mouse('mouseDown', x, y); mouse('mouseUp', x, y);
    await say('Make this bigger');
    assert.match(await T.js(`return document.querySelector('${LAYER} [data-feedback-card] header').textContent`), /Inspect feedback$/);
    await T.shot('w100-point');
    await save();
    const note = noteOf(1);
    assert.deepEqual([note.words, note.places[0].how, note.places[0].selector], ['Make this bigger', 'at', '#command-center']);
    assert.ok(fs.statSync(note.picture).size > 10000);
  });

  step('W100 drawing over an open dialog records what is under the line; undo and Esc take it back', async () => {
    await T.js(`const d = M3.dialog({ headline: 'Sample', actions: [] }); d.id = 'w100'; d.openDialog()`);
    try {
      const [x, y] = await middleOf('#w100 h2');
      await freeze();
      await T.click(`${LAYER} [data-inspect-tool="draw"]`);
      const draw = () => { mouse('mouseDown', x - 30, y - 8); mouse('mouseMove', x + 30, y - 8); mouse('mouseMove', x + 30, y + 8); mouse('mouseUp', x - 30, y + 8); };
      draw();
      await T.until('undo is on', `!document.querySelector('${LAYER} [data-inspect-undo]').disabled`);
      await T.click(`${LAYER} [data-inspect-undo]`);
      await T.until('nothing drawn', `document.querySelector('${LAYER} [data-inspect-undo]').disabled`);
      draw();
      await say('Other words here');
      await T.shot('w100-draw');
      await save();
      assert.equal(noteOf(2).places[0].how, 'drawn round');
      assert.match(noteOf(2).places[0].selector, /^#w100/);
      await freeze();
      T.key('Escape');
      await T.until('closed', `!document.querySelector('${LAYER}')`);
      assert.equal(await T.js(`return document.querySelector('#w100').open`), true, 'the dialog under it stays');
    } finally {
      await T.js(`document.querySelector('#w100')?.remove()`);
    }
  });
  leaveAndSubmit(step, T, marking);
};

function leaveAndSubmit(step, T, { folder, mouse, middleOf, say, freeze, save }) {
  step('W100 there is always a way out: after marking, Esc closes, and so does ctrl+shift+i again', async () => {
    const [x, y] = await middleOf('#command-center'), saved = fs.readdirSync(folder).length;
    for (const leave of [() => T.key('Escape'), () => T.key('I', ['control', 'shift'])]) {
      await freeze();
      mouse('mouseDown', x, y); mouse('mouseUp', x, y);
      await T.until('marked', `!document.querySelector('${LAYER} [data-inspect-undo]').disabled`);
      await T.js('document.activeElement.blur()');
      leave();
      await T.until('closed', `!document.querySelector('${LAYER}')`);
    }
    assert.equal(fs.readdirSync(folder).length, saved, 'leaving saves nothing');
    await freeze();
    const left = await T.js(`return document.querySelector('${LAYER} [data-feedback-card]').getBoundingClientRect().left`), topOf = () => T.js(`return document.querySelector('${LAYER} [data-feedback-card]').getBoundingClientRect().top`), low = await topOf();
    assert.ok(left < 100, 'the card stays clear of the tour card in the right corner');
    await T.click(`${LAYER} [data-inspect-side]`);
    assert.ok(await topOf() < low - 100, 'it can move off what you want to mark');
    T.key('Escape');
    await T.until('closed', `!document.querySelector('${LAYER}')`);
  });

  step('W100 notes can be deleted, and one submit reports all the notes that are left', async () => {
    for (const words of ['Third thing', 'Fourth thing']) { await freeze(); await say(words); await save(); }
    const [x, y] = await middleOf('#command-center'), before = fs.readdirSync(folder).filter((f) => f.endsWith('.json')).length;
    await T.click('[data-inspect-badge]');
    await T.until('its menu', `!!document.querySelector('[role=menu] [role=menuitem]')`);
    await T.click('[role=menu] [role=menuitem]');
    await T.until('the frozen screen', `!!document.querySelector('${SHEET}')`);
    await T.shot('w100-from-menu');
    mouse('mouseDown', x, y); mouse('mouseUp', x, y);
    await T.until('a mark alone can be saved', `!document.querySelector('${LAYER} [data-inspect-save]').disabled`);
    await save();
    assert.equal(fs.readdirSync(folder).filter((f) => f.endsWith('.json')).length, before + 1);
    await T.js('Inspector.showNotes()');
    await T.click('[data-inspect-delete="2"]');
    await T.until('four left', `document.querySelectorAll('[data-inspect-delete]').length === 4`, 15000);
    await T.shot('w100-notes');
    await T.js(`document.querySelector('[data-inspect-notes]').closeDialog(); await Inspector.finish()`);
    await T.until('the report', `!!document.querySelector('[data-inspect-report]')`, 15000);
    await T.shot('w100-report');
    const [report] = fs.readdirSync(path.join(folder, 'reports'));
    assert.match(fs.readFileSync(path.join(folder, 'reports', report), 'utf8'), /Make this bigger[^]*Third thing[^]*Fourth thing/);
    await T.js(`document.querySelector('[data-inspect-report]').closeDialog(); document.querySelector('[data-inspect-badge]').remove()`);
  });
}
