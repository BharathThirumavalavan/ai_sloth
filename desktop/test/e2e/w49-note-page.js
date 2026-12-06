const assert = require('node:assert/strict');

module.exports = (step, T) => {
  step('W49 a new note is an open page: the title a large heading with no box, the body borderless text in the app font, one thin line above the chips', async () => {
    await T.js(`togglePadNew(true)`);
    await T.until('the body editor', `!!document.querySelector('#pad-new-text .monaco-editor .view-lines')`, 10000);
    const look = await T.js(`const t = document.querySelector('#pad-new-title'), s = getComputedStyle(t), body = document.querySelector('#pad-new-text'), b = getComputedStyle(body);
      const chips = getComputedStyle(document.querySelector('#pad-attach').closest('.flex-wrap')), lines = getComputedStyle(body.querySelector('.view-lines'));
      return [s.fontSize, s.borderTopWidth, s.fontFamily.includes('Quicksand'), t.placeholder, t.getAttribute('aria-label'), b.borderTopWidth, lines.fontFamily.includes('Quicksand'),
        body.querySelectorAll('.line-numbers').length, !!body.querySelector('.minimap:not([style*="display: none"])')?.offsetWidth, chips.borderTopWidth, chips.borderTopStyle]`);
    assert.deepEqual(look, ['28px', '0px', true, 'Untitled note', 'Title (optional)', '0px', true, 0, false, '1px', 'solid']);
    await T.shot('w49-new-note');
    await T.js(`togglePadNew(false)`);
  });
};
