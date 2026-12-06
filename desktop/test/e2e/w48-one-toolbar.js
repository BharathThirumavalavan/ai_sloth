const assert = require('node:assert/strict');

module.exports = (step, T) => {
  step('W48 selecting words in a chat message shows one toolbar (Copy, Search, Ask in chat), never the page\'s Copy all; letting go again does not rebuild it', async () => {
    await T.js(`go('chat')`);
    await T.js(`$('#items').append(h('div', { class: 'item note', 'data-w48': '' }, h('p', { text: 'The crew is read from the job, not the user.' })))`);
    await new Promise((r) => setTimeout(r, 600));
    await T.js(`const el = document.querySelector('[data-w48]'), t = el.querySelector('p').firstChild, r = document.createRange(); r.setStart(t, 4); r.setEnd(t, 8);
      getSelection().removeAllRanges(); getSelection().addRange(r); el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))`);
    await T.until('the selection toolbar', `!!document.querySelector('#reply-pill')`);
    const look = () => T.js(`const shown = (el) => !!el && !el.hidden && el.getClientRects().length > 0;
      return [[...document.querySelectorAll('#reply-pill [data-act]')].map((b) => b.dataset.act), [...document.querySelectorAll('.sel-pill')].filter(shown).length]`);
    assert.deepEqual(await look(), [['copy', 'search', 'ask'], 0], 'one toolbar, the page one hidden');
    await T.js(`document.querySelector('#reply-pill').dataset.w48 = 'first'; document.querySelector('[data-w48] p').dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))`);
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(await T.js(`return document.querySelector('#reply-pill')?.dataset.w48 || null`), 'first', 'the same toolbar stays: no close and reopen');
    assert.deepEqual(await look(), [['copy', 'search', 'ask'], 0]);
    await T.js(`getSelection().removeAllRanges(); hidePill(); document.querySelector('[data-w48]').remove()`);
  });

  step('W48 "waiting for you" is not repeated on the Steps rail, and a new import takes the old restart reminder out of the status bar', async () => {
    assert.deepEqual(await T.js(`const was = S.st; S.st = { ...was, waiting: [1] };
      try { return railRows([{ id: 'plan', name: 'Plan', state: 'now' }]).map((r) => r.status ?? null); } finally { S.st = was; }`), [null]);
    assert.deepEqual(await T.js(`Statusbar.pin(M3.barItem('restart', 'Restart to load 2 imported items', ['Restart to load 2 imported items'], 'plain', () => {}));
      const before = !!document.querySelector('#sb-restart'); Statusbar.unpin('restart'); return [before, !!document.querySelector('#sb-restart')]`), [true, false]);
  });
};
