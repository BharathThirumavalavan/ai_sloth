const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ipcMain } = require('electron');

const NEVER = 'Never post a comment on a Linear PROD or CX issue.';
const pick = (n) => `#card [data-dock-card] [data-pick="${n}"]`;
const cardOf = (id, title, options, body) => ({ id, kind: 'setup_change', title, by: 'agent:chat1', answer: null, about: 'All of it in words', why: 'You asked for it',
  options, changes: ['Saved for: Every task', 'Nothing changes'], body: { kind: 'guideline', name: 'Session rules', where: 'Every task', wider: '', ...body } });
const CARDS = [
  cardOf('a1', 'Add a rule to Session rules', ['Add', 'No'], { lines: [{ mark: ' ', text: 'Ask before posting to Slack or Linear.' }, { mark: '+', text: NEVER }] }),
  cardOf('a2', 'Remove from Session rules', ['Remove', 'No'], { wider: 'This changes or removes a rule every session must follow, so sessions may do more without asking you.',
    lines: [{ mark: ' ', text: 'Ask before posting to Slack or Linear.' }, { mark: '-', text: `${NEVER}\n`.repeat(30).trim() }] })];

module.exports = (step, T) => {
  step('W124 a setup change card shows the place, the line before and after, and one click answers it (screen only, fake bridge)', async () => {
    const real = ipcMain._invokeHandlers.get('bridge'), asked = [];
    const file = path.join(T.fx.g, 'group.json'), before = fs.readFileSync(file, 'utf8'), record = JSON.parse(before);
    T.wc.ipc.removeHandler('bridge');
    T.wc.ipc.handle('bridge', (e, cmd, args) => {
      if (cmd === 'ask_cards') return { ok: true, cards: CARDS.slice(asked.length, asked.length + 1) };
      if (cmd !== 'ask_answer') return real(e, cmd, args);
      asked.push(args);
      return { ok: true, said: 'Answered' };
    });
    const onScreen = async () => {
      const [box, no, yes] = await T.boxes(['#card', pick(2), pick(1)]);
      const high = await T.js(`return innerHeight`);
      assert.ok(no[0] >= box[0] && yes[2] <= box[2] && no[2] <= yes[0] && yes[3] <= Math.min(box[3], high), `the buttons are on screen: ${JSON.stringify([box, no, yes, high])}`);
      assert.equal(await T.js(`const c = document.querySelector('#card [role="group"]'); return c.scrollWidth <= c.clientWidth`), true, 'nothing scrolls sideways');
    };
    try {
      await T.openSession();
      record.agents.chat1.step = 'setup';
      fs.writeFileSync(file, JSON.stringify(record));
      await T.js(`await readTeam(); reloadDock(); await refreshState(true)`);
      await T.until('the card', `!!document.querySelector('${pick(1)}')`);
      assert.deepEqual(await T.js(`return [...document.querySelectorAll('#card [data-mark]')].map((l) => [l.dataset.mark, l.lastChild.textContent])`),
        CARDS[0].body.lines.map((l) => [l.mark, l.text]));
      assert.deepEqual(await T.js(`return [document.querySelector('#card h3').textContent, [...document.querySelectorAll('#card [data-pick]')].map((b) => b.textContent)]`),
        ['Add a rule to Session rules', ['No', 'Add']]);
      assert.equal(await T.js(`return document.querySelector('#card').textContent.includes('Every task') && !document.querySelector('#card [data-role="warn"]')`), true);
      await onScreen();
      await T.shot('w124-setup-change-card');
      await T.click(pick(1));
      await T.until('the next card', `document.querySelector('#card h3')?.textContent === 'Remove from Session rules'`);
      assert.deepEqual(asked, [{ card: 'a1', option: 1, typed: '' }]);
      assert.equal(await T.js(`return document.querySelector('#card [data-role="warn"]').textContent.includes('without asking you')`), true);
      await onScreen();
      await T.shot('w124-setup-change-long');
      await T.click(pick(2));
      await T.until('answered', () => asked.length === 2);
      assert.equal(asked[1].option, 2);
    } finally {
      fs.writeFileSync(file, before);
      T.wc.ipc.removeHandler('bridge');
      await T.js(`await readTeam(); reloadDock(); await refreshState(true)`);
    }
  });
};
