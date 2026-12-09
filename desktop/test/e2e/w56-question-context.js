const { ipcMain } = require('electron');

const NEW = { id: 'a1', kind: 'cases', title: 'Are these the cases?', by: 'agent:step1', answer: null, options: ['Approve the cases', 'Change them'],
  about: 'The 5 cases for the reminder retry bug, listed on this card', why: 'Testing checks only the cases you approve',
  changes: ['The cases are saved as progress items of kind case; later steps check each one', 'Nothing is saved; you say in the chat what to change'],
  body: { cases: [{ title: 'Retry once', input: 'one drop', expected: 'sent' }], show: 4 } };
const OLD = { id: 'a2', kind: 'step_change', title: 'Remove the review step?', by: 'agent:step1', answer: null, options: ['Remove it', 'Keep the steps as they are'],
  body: { action: 'remove', step_id: 'review', after: null, reason: 'No review in this task' } };
const CHAT2 = { id: 'a3', kind: 'helper_pick', title: 'Which list should the retry use?', by: 'agent:chat2', answer: null, options: ['The old list', 'The new list'],
  about: 'The retry list for the reminder bug', why: 'Chat 2 asked it', changes: ['Keeps the old list', 'Uses the new list'], body: {} };

function fakeBridge(T, asked) {
  const real = ipcMain._invokeHandlers.get('bridge');
  T.wc.ipc.removeHandler('bridge');
  T.wc.ipc.handle('bridge', async (e, cmd, args) => {
    if (cmd === 'ask_cards') return { ok: true, cards: asked.length ? [] : [NEW, OLD, CHAT2] };
    if (cmd === 'ask_answer') { asked.push(args); return { ok: true, said: 'Answered' }; }
    return real(e, cmd, args);
  });
}

const CARD_SEL = '#card [data-dock-card]';

module.exports = (step, T) => {
  const { assert } = T;
  step('W56 Question cards carry context (screen only, fake bridge): under each question, what it is about and why; each choice says what it changes on hover; a card stored before context shows its old line and is still answered', async () => {
    const asked = [];
    try {
      fakeBridge(T, asked);
      await T.openTab('chat');
      await T.js(`reloadDock(); await refreshState(true)`);
      await T.until('the questions card', `document.querySelector('${CARD_SEL} h3')?.textContent === 'Questions for you'`);
      const lines = await T.js(`return [...document.querySelectorAll('${CARD_SEL} .text-label-large-emphasized')].map((t) => [t.textContent, ...[...t.parentElement.querySelectorAll(':scope > .text-body-small')].map((s) => s.textContent)])`);
      assert.deepEqual(lines, [[NEW.title, NEW.about, NEW.why], [OLD.title, OLD.body.reason]], 'what it is about and why under the new card; the old card keeps its reason line; Chat 2\'s question is not in the Sloth chat');
      const titles = `return [...document.querySelectorAll('${CARD_SEL} .text-label-large-emphasized')].map((t) => t.textContent)`;
      await T.js(`S.chatWith = 'chat2'; paintCard()`);
      assert.deepEqual(await T.js(titles), [CHAT2.title], 'Chat 2 shows only its own question');
      await T.js(`S.chatWith = 'sloth'; paintCard()`);
      assert.deepEqual(await T.js(titles), [NEW.title, OLD.title], 'back in the Sloth chat, its two questions again');
      const tips = await T.js(`return [...document.querySelectorAll('${CARD_SEL} button[aria-pressed]')].map((b) => [b.lastChild.textContent, b.dataset.tip ?? null])`);
      assert.deepEqual(tips, [[NEW.options[0], NEW.changes[0]], [NEW.options[1], NEW.changes[1]], [OLD.options[0], null], [OLD.options[1], null]], 'each new choice carries what it changes; old ones have none');
      const view = await T.js(`return [innerWidth, innerHeight]`);
      const [send, card] = await T.boxes([`${CARD_SEL} button[data-variant="filled"]`, CARD_SEL]);
      assert.ok(send && send[0] >= card[0] && send[2] <= card[2] && send[3] <= card[3] && send[2] <= view[0] && send[3] <= view[1], `Send answers sits inside the card and on screen: ${send} in ${card}, window ${view}`);
      const [chip] = await T.boxes([`${CARD_SEL} button[aria-pressed]`]);
      T.wc.sendInputEvent({ type: 'mouseMove', x: Math.round((chip[0] + chip[2]) / 2), y: chip[5] });
      await T.until('the tooltip says what Approve changes', `document.querySelector('[role="tooltip"]')?.textContent === ${JSON.stringify(NEW.changes[0])}`);
      await T.shot('w56-question-context');
      T.wc.sendInputEvent({ type: 'mouseMove', x: 5, y: 5 });
      await T.js(`const chips = document.querySelectorAll('${CARD_SEL} button[aria-pressed]'); chips[0].click(); chips[3].click()`);
      await T.js(`document.querySelector('${CARD_SEL} button[data-variant="filled"]').click()`);
      await T.until('both answered through ask_answer', () => asked.length === 2);
      assert.deepEqual(asked, [{ card: 'a1', option: 1, typed: '' }, { card: 'a2', option: 2, typed: '' }]);
      await T.until('the card gone', `document.querySelector('#card').hidden`);
    } finally {
      T.wc.ipc.removeHandler('bridge');
    }
  });

  step('W56 Switching chats moves nothing but the messages: Chat 2\'s approval card and permission ask show only in Chat 2', async () => {
    const card = { id: 'w56c', version: 1, hash: '0'.repeat(64), state: 'waiting', newest: true, invalid: false, scope: 'main issue', what_will_happen: [],
      kind: 'deviation', title: 'Chat 2 asks: the build differs', why: 'x', by: 'agent:chat2', exact: { approach: 'c1', check: 'after step 1', items: [] } };
    const perm = { id: 'p56', role: 'chat2', tool: 'Bash', what: 'ls', description: '', state: 'waiting', kind: 'bash' };
    const title = `return document.querySelector('#card').hidden ? null : document.querySelector('#card h3')?.textContent`;
    const show = async (chat, perms) => { await T.js(`S.st = { ...S.st, cards: [${JSON.stringify(card)}], perms: ${JSON.stringify(perms)} }; S.chatWith = '${chat}'; paintCard(); return 1`); return T.js(title); };
    try {
      await T.openTab('chat');
      assert.notEqual(await show('sloth', [perm]), 'The chat2 asks to use Bash', 'the Sloth chat does not show Chat 2\'s permission ask');
      assert.notEqual(await T.js(title), card.title, 'nor its approval card');
      assert.equal(await show('chat2', [perm]), 'The chat2 asks to use Bash', 'Chat 2 shows its permission ask first');
      assert.equal(await show('chat2', []), card.title, 'then its approval card');
      assert.notEqual(await show('sloth', []), card.title, 'back in the Sloth chat, Chat 2\'s card is gone');
    } finally {
      await T.js(`S.chatWith = 'sloth'; await refreshState(true)`);
    }
  });
};
