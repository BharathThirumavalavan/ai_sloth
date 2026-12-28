const assert = require('node:assert/strict');

module.exports = (step, T) => {
  step('W47 a session is named after its type: the working line and its name everywhere', async () => {
    await T.until('a task open, so the bar can paint', '!!S.st', 15000);
    assert.deepEqual(await T.js(`const was = [S.team, S.chatWith];
      S.team = { ...was[0], ok: true, chats: [{ name: 'chat2', label: 'Plan', state: 'working', model: 'opus' }] };
      S.chatWith = 'chat2';
      try { paintNow(); return [document.querySelector('#working-text').textContent, roleName('chat2'), roleName('chat9')]; } finally { [S.team, S.chatWith] = was; paintNow(); }`), ['Plan is working', 'Plan', 'Chat9']);
  });

  step('W47 "Waiting for you" on a question with no answer box lights the question and puts the cursor in the message box, saying what it answers', async () => {
    assert.deepEqual(await T.js(`const head = h('div', { class: 'item', 'data-w47': '', text: 'Question 7: which page?' }); $('#items').append(head);
      S.rows.push({ key: 'w47', head, it: { q: 7 } });
      const was = S.st; S.st = { ...was, waiting: [7], asks: {} };
      try { waitingItems().find((w) => w.key === 'Q7').go(); } finally { S.st = was; }
      return [head.classList.contains('lit'), document.activeElement.id, $('#msg').placeholder]`), [true, 'msg', 'Your answer to question 7']);
    await T.js(`$('#msg').blur(); S.rows = S.rows.filter((r) => r.key !== 'w47'); document.querySelector('[data-w47]').remove()`);
    assert.notEqual(await T.js(`return $('#msg').placeholder`), 'Your answer to question 7', 'the usual words come back when the box loses focus');
  });
};
