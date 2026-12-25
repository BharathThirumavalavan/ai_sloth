const { ipcMain } = require('electron');

const NEW = { id: 'a1', kind: 'cases', title: 'Are these the cases?', by: 'agent:chat1', answer: null, options: ['Approve the cases', 'Change them'],
  about: 'The 5 cases for the reminder retry bug, listed on this card', why: 'Testing checks only the cases you approve',
  changes: ['The cases are saved as progress items of kind case; later steps check each one', 'Nothing is saved; you say in the chat what to change'],
  body: { cases: [{ title: 'Retry once', input: 'one drop', expected: 'sent' }], show: 4 } };
const OLD = { id: 'a2', kind: 'pick', title: 'Keep the old retry?', by: 'agent:chat1', answer: null, options: ['Keep it', 'Drop it'], body: {} };
const CHAT2 = { id: 'a3', kind: 'helper_pick', title: 'Which list should the retry use?', by: 'agent:chat2', answer: null, options: ['The old list', 'The new list'],
  about: 'The retry lists:\n- old\n- new', why: 'Chat 2 asked it', changes: ['Keeps the old list', 'Uses the new list'], body: {} };

const SKILL = { id: 'a1', kind: 'user_skill', by: 'agent:chat1', at: '2026-12-17T15:57:06Z',
  title: 'The research step uses your skill deep-research, which is not installed in your Claude Code',
  body: { skill: 'deep-research', step_id: 'research', session: 'chat1' }, options: ['Retry', 'Continue without it'],
  about: 'Your skill deep-research, looked for in ~/.claude/skills and your installed plugins', why: 'The research step\'s file lists it, and the step loads it only from your Claude Code',
  changes: ['ai_sloth looks again and links the skill for this step if it is there now', 'The research step goes on without it'], recommended: 'Retry', confirm: false, answer: null };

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
  step('W56 Question cards carry context (screen only, fake bridge): under each question, what it is about and why; each choice says what it changes on hover; a card stored before context is still answered', async () => {
    const asked = [];
    try {
      fakeBridge(T, asked);
      await T.openSession();
      await T.js(`reloadDock(); await refreshState(true)`);
      await T.until('the questions card', `document.querySelector('${CARD_SEL} h3')?.textContent === 'Questions for you'`);
      const lines = await T.js(`return [...document.querySelectorAll('${CARD_SEL} .text-title-medium')].map((t) => [t.textContent, ...[...t.parentElement.querySelectorAll(':scope > span.max-w-prose')].map((s) => s.textContent)])`);
      assert.deepEqual(lines, [[NEW.title, NEW.about, NEW.why], [OLD.title]], 'what it is about and why under the new card; the old card has its title alone; Chat 2\'s question is not in this chat');
      const titles = `return [...document.querySelectorAll('${CARD_SEL} .text-title-medium')].map((t) => t.textContent)`;
      await T.js(`S.chatWith = 'chat2'; paintCard()`);
      assert.deepEqual(await T.js(`return [...document.querySelectorAll('${CARD_SEL} h3')].map((t) => t.textContent)`), [CHAT2.title], 'Chat 2 shows only its own question, its title once');
      assert.equal(await T.js(`return [...document.querySelectorAll('${CARD_SEL} span')].find((x) => x.textContent === ${JSON.stringify(CHAT2.about)}).innerText`), CHAT2.about, 'a list keeps a line for each item');
      await T.js(`S.chatWith = ${JSON.stringify(T.SESSION)}; paintCard()`);
      assert.deepEqual(await T.js(titles), [NEW.title, OLD.title], 'back in the first chat, its two questions again');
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

  step('W56 A missing-skill question stays in the chat with Progress open (real bridge): a repaint while the mouse is down keeps the click; Continue without it is saved and the card leaves', async () => {
    const { fs, path, fx } = T, dir = path.join(fx.g, 'ask-cards');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'a1.json'), JSON.stringify(SKILL));
    const pressThroughRepaint = async (sel, n) => {
      const [x, y] = await T.js(`const r = document.querySelectorAll('${sel}')[${n}].getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2].map(Math.round)`);
      T.wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
      await T.js(`paintPane(); return 1`);
      T.wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
    };
    try {
      await T.openSession();
      await T.js(`setPane(true); reloadDock(); await refreshState(true)`);
      await T.until('the questions card in the chat', `document.querySelector('#chat-col ${CARD_SEL} h3')?.textContent === ${JSON.stringify(SKILL.title)} && !document.querySelector('#progress-pane ${CARD_SEL}')`);
      await T.sleep(800);
      await pressThroughRepaint(`${CARD_SEL} button[aria-pressed]`, 1);
      await T.until('Continue without it picked, Send answers on', `document.querySelectorAll('${CARD_SEL} button[aria-pressed]')[1]?.getAttribute('aria-pressed') === 'true' && !document.querySelector('${CARD_SEL} button[data-variant="filled"]').disabled`);
      await pressThroughRepaint(`${CARD_SEL} button[data-variant="filled"]`, 0);
      await T.until('the card gone', `document.querySelector('#card').hidden`);
      assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'a1.json'), 'utf8')).answer?.option, 2, 'the answer is saved on the card');
      await T.shot('w56-skill-answered');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
      await T.js(`setPane(false); reloadDock(); await refreshState(true)`);
    }
  });

  step('W56 Switching chats moves nothing but the messages: Chat 2\'s approval card and permission ask show only in Chat 2', async () => {
    const card = { id: 'w56c', version: 1, hash: '0'.repeat(64), state: 'waiting', newest: true, invalid: false, scope: 'main issue', what_will_happen: [],
      kind: 'commit', title: 'Chat 2 asks to commit', why: 'x', by: 'agent:chat2', exact: { repo: 'app', branch: 'main', message: 'Retry once', files: [] } };
    const perm = { id: 'p56', role: 'chat2', tool: 'Bash', what: 'ls', description: '', state: 'waiting', kind: 'bash' };
    const title = `return document.querySelector('#card').hidden ? null : document.querySelector('#card h3')?.textContent`;
    const show = async (chat, perms) => { await T.js(`S.st = { ...S.st, cards: [${JSON.stringify(card)}], perms: ${JSON.stringify(perms)} }; S.chatWith = '${chat}'; paintCard(); return 1`); return T.js(title); };
    try {
      await T.openSession();
      const ask = `${await T.js(`return roleName('chat2')`)} asks to use Bash`;
      assert.notEqual(await show(T.SESSION, [perm]), ask, 'the first chat does not show Chat 2\'s permission ask');
      assert.notEqual(await T.js(title), card.title, 'nor its approval card');
      assert.equal(await show('chat2', [perm]), ask, 'Chat 2 shows its permission ask first');
      assert.equal(await show('chat2', []), card.title, 'then its approval card');
      assert.notEqual(await show(T.SESSION, []), card.title, 'back in the first chat, Chat 2\'s card is gone');
    } finally {
      await T.js(`S.chatWith = ${JSON.stringify(T.SESSION)}; await refreshState(true)`);
    }
  });
};
