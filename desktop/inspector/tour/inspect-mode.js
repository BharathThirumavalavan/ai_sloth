const LAYER = '[data-inspect]';

async function markAt(t, part, words) {
  await t.js(`await Inspector.mark()`);
  await t.until('the frozen screen', `!!document.querySelector('${LAYER} [data-inspect-sheet]')`);
  await t.pause(900);
  await t.js(`const r = document.querySelector(${JSON.stringify(part)}).getBoundingClientRect(), at = { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, bubbles: true };
    for (const kind of ['pointermove', 'pointerdown', 'pointerup']) document.querySelector('${LAYER} [data-inspect-sheet]').dispatchEvent(new PointerEvent(kind, at))`);
  await t.js(`const f = document.querySelector('${LAYER} textarea'); f.value = ${JSON.stringify(words)}; f.dispatchEvent(new Event('input', { bubbles: true }))`);
  await t.pause();
}

const badge = {
  title: 'A badge at the top says which mode you are in',
  about: ['It says "Tour" here and "Inspect" when you review by yourself.', 'Click it to mark something, see your notes, or submit your review.'], real: 'the badge and its menu.',
  async play(t) {
    await t.press('[data-inspect-badge]');
    await t.pause();
  },
  after: async (t) => t.js(`document.querySelector('[role=menu]')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`),
};

const point = {
  title: 'Point at a part and say what should change',
  about: ['Press ctrl+shift+i. The screen freezes, you click a part, and type.', 'The note is not saved here.'], real: 'the frozen screen and the feedback card.',
  async play(t) {
    await t.chat();
    await markAt(t, '#chat-new', 'This button is too small');
  },
  after: async (t) => t.js(`document.querySelector('${LAYER}')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`),
};

const yourTurn = {
  title: 'Your turn: draw round something',
  about: ['After this text says "Done", press ctrl+shift+i in the window and pick the pen.', 'Draw round anything, type, and press Save note. Esc leaves without saving. Then answer here.'], real: 'your note goes in the report.',
  async play(t) {
    await t.chat();
    await t.point('[data-inspect-badge]');
    if (!t.auto) return;
    await markAt(t, '#chat-new', 'Drawn during the tour');
    await t.click(`${LAYER} [data-inspect-save]`);
    await t.until('the note saved', `!document.querySelector('${LAYER}')`, 15000);
  },
};

module.exports = { title: 'Tour of Inspect mode', parts: [badge, point, yourTurn] };
