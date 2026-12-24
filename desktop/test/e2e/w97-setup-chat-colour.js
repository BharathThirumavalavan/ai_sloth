const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROW = '#grp-chats [data-chat="chat1"]';
const TAB = '#doc-head [data-key="chat"]';

module.exports = (step, T) => {
  step('W97 an ai_sloth setup chat is pink: its row, its tab and its page; a chat of another type keeps the teal', async () => {
    const file = path.join(T.fx.g, 'group.json'), before = fs.readFileSync(file, 'utf8');
    const setType = async (type) => {
      const record = JSON.parse(fs.readFileSync(file, 'utf8'));
      record.agents.chat1.step = type;
      fs.writeFileSync(file, JSON.stringify(record));
      await T.js(`await readTeam()`);
    };
    const areas = () => T.js(`return [document.querySelector('${ROW}')?.dataset.area ?? null, document.querySelector('${TAB}')?.dataset.area, document.querySelector('.egroup.focus').dataset.area]`);
    const colour = (name, where) => T.js(`const s = document.createElement('span'); s.style.color = 'var(${name})'; document.querySelector('${where}').append(s); const c = getComputedStyle(s).color; s.remove(); return c`);
    assert.deepEqual(await T.js(`return (await sessionTypes()).filter((t) => t.id === 'setup').map((t) => t.name)`), ['ai_sloth setup'], 'the + in Sessions offers the type');
    await T.openSession();
    try {
      await setType('implement');
      await T.js(`pickChat('chat1')`);
      await T.until('the chat', `S.view === 'chat' && !!document.querySelector('${ROW}')`);
      assert.deepEqual(await areas(), [null, 'chat', 'chat']);
      await setType('setup');
      await T.until('the row is a setup chat', `document.querySelector('${ROW}')?.dataset.area === 'setup'`);
      assert.deepEqual(await areas(), ['setup', 'setup', 'setup']);
      assert.equal(await colour('--color-primary', '.egroup.focus .group-body'), await colour('--sec-settings', 'body'), 'the page draws in the settings pink');
      await T.shot('w97-setup-chat');
    } finally {
      fs.writeFileSync(file, before);
      await T.js(`await readTeam()`);
    }
  });

  step('W97 a link in a message opens the place where the user has something to do: Connections, Import or Secrets', async () => {
    const press = async (words, page) => {
      await T.js(`go('chat'); document.querySelector('#link-try')?.remove();
        document.querySelector('.egroup.focus .group-body').append(M3.h('div', { id: 'link-try' }, mdOf('[${words}](settings:${page})'))); markRefs()`);
      await T.until('the link is a button', `!!document.querySelector('#link-try button')`);
      assert.equal(await T.js(`return document.querySelector('#link-try button').textContent.includes('${words}')`), true);
      await T.js(`document.querySelector('#link-try button').click()`);
    };
    try {
      await press('Settings, Connections', 'connections');
      await T.until('the Connections page', `S.view === 'settings' && document.querySelector('#view-settings h1')?.textContent === 'Connections'`);
      await press('Settings, Import', 'import');
      await T.until('the Import page', `S.view === 'settings' && document.querySelector('#view-settings h1')?.textContent === 'Import'`);
      await press('Secrets', 'secrets');
      const shown = `S.layout.sideOpen && S.layout.activity === 'notes' && !!document.querySelector('[data-group="secrets"]')?.getClientRects().length`;
      await T.until('the Secrets list', shown);
      await T.js(`document.querySelector('#link-try button').click()`);
      assert.equal(await T.js(`return ${shown}`), true, 'a second click keeps it open');
      await T.shot('w97-setup-links');
    } finally {
      await T.js(`document.querySelector('#link-try')?.remove()`);
    }
  });
};
