const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const SCRIPTS = path.join(__dirname, '../../../skill/scripts');
const ADDED = '#view-settings [data-additions]', PAGE = '#view-settings [data-import]', TYPE = '[data-scm-dialog="chat-new"] #chat-new-type';
const row = (name) => `${ADDED} [data-addition$="${name}"]`;
const heading = (title) => `document.querySelector('#view-settings h1')?.textContent === '${title}'`;
const YOUR_TURN_MS = 240000;
const OPENING = ['**Nothing is added yet. Your own Claude has 8 things I can bring over**', '', '| What | Who does it |', '|---|---|', '| Bring over skills, tool servers, hooks and commands | I do; you answer one card |',
  '| Save a secret\'s value | You, in [Secrets](settings:secrets) |', '| Sign in to a service | You, in [Settings, Connections](settings:connections) |',
  '| Read a saved setup file | You, in [Settings, Import](settings:import) |', '', 'What do you want to add?'].join('\n');
const WANTED = [['servers', 'issues'], ['servers', 'notes'], ['skills', 'meeting-notes'], ['commands', 'standup'], ['instructions', 'CLAUDE']];

function sample(fx) {
  const put = (file, text) => { const to = path.join(fx.root, 'claude-home', file); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, text); };
  const skill = (name, about) => put(`skills/${name}/SKILL.md`, `---\nname: ${name}\ndescription: ${about}\n---\n${about}.\n`);
  put('.claude.json', JSON.stringify({ mcpServers: { issues: { type: 'http', url: 'https://issues.example/mcp' }, notes: { command: 'notes-server', env: { NOTES_TOKEN: 'sample-only' } } } }));
  skill('meeting-notes', 'Turns a transcript into short notes');
  skill('ship-check', 'Checks a branch before a pull request');
  put('commands/standup.md', '---\ndescription: Writes my daily update\n---\nWrite it.\n');
  put('CLAUDE.md', '# How I work\nUse short sentences.\n');
  const file = path.join(fx.g, 'group.json'), record = JSON.parse(fs.readFileSync(file, 'utf8'));
  record.agents.chat1 = { ...record.agents.chat1, label: 'Toolbox', step: 'setup' };
  fs.writeFileSync(file, JSON.stringify(record));
  fs.writeFileSync(path.join(fx.g, 'inbox.jsonl'), `${JSON.stringify({ at: fx.at(-1), from: 'chat1', kind: 'info', text: OPENING, report: null, by: 'test' })}\n`);
  fs.writeFileSync(path.join(fx.g, 'talk-sent.jsonl'), '');
  fs.writeFileSync(path.join(fx.hcDir, 'states.json'), JSON.stringify({ chat1: 'idle' }));
}

function callTool(fx, name, args) {
  const ask = (id, method, params) => JSON.stringify({ jsonrpc: '2.0', id, method, params });
  const child = spawn(process.env.AI_SLOTH_PY, [path.join(SCRIPTS, 'notepad_mcp.py'), path.join(SCRIPTS, 'group.sh'), fx.issue, 'chat1'],
    { env: { ...process.env, SHARED_SPACE_ROOT: fx.root }, windowsHide: true, stdio: ['pipe', 'ignore', 'inherit'] });
  child.stdin.end(`${ask(1, 'initialize', { protocolVersion: '2025-06-18' })}\n${ask(2, 'tools/call', { name, arguments: args })}\n`);
}
const cancel = (t) => t.js(`document.querySelectorAll('[data-scm-dialog] button').forEach((b) => { if (b.textContent === 'Cancel') b.click(); })`);

const account = {
  title: 'ai_sloth has its own Claude account',
  about: ['Sessions no longer use the Claude you open yourself. You sign in once here.'],
  real: '"Not signed in", for this empty sample.', pretend: 'the signed-in answer that follows.',
  async play(t) {
    await t.settings('connections', 'Connections');
    await t.until('signed out', `document.querySelector('[data-account]')?.textContent.includes('Not signed in')`, 40000);
    await t.point('[data-account]');
    t.pretend({ account_get: () => ({ ok: true, signed_in: true, email: 'you@example.com', plan: 'max', proxy: false }) });
    await t.js(`AccountRow.terminalEnded('run-claude-sign-in')`);
    await t.until('signed in', `document.querySelector('[data-account]')?.textContent.includes('you@example.com')`);
    await t.point('[data-account]');
  },
  after: async (t) => t.honest(),
};

const sessionType = {
  title: '"ai_sloth setup" is a session type',
  about: ['It is the last row under + in Sessions.'], real: 'the menu and the dialog. Nothing is started.',
  async play(t) {
    await t.chat();
    await t.press('#chat-new');
    await t.press(TYPE);
    await t.press('[role=menu] [data-value="setup"]');
    await t.point(TYPE);
  },
  after: cancel,
};

const pinkChat = {
  title: 'The setup chat is pink, and its links take you to where you must act',
  about: ['The first message says what it does, what you do, and what is not possible.'], pretend: 'the message is a sample; no Claude runs here.',
  async play(t) {
    await t.chat();
    await t.point('#grp-chats [data-chat="chat1"]');
    await t.point('#items .item');
    for (const words of ['Secrets', 'Settings, Connections', 'Settings, Import']) {
      await t.chat();
      await t.pressWords('#items button, #items a', words);
      await t.pause();
    }
  },
};

const importCard = {
  title: 'Import by chat shows one card first',
  about: ['The card names each thing, with a badge for its kind. Nothing is copied before you answer.', 'Here "For every task" is pressed, and Connections then lists all five.'],
  real: 'the search, the card and the copying, on a sample Claude folder.', pretend: 'the request itself.',
  async play(t) {
    await t.chat();
    callTool(t.fx, 'setup_import', { why: 'You asked for your issue tracker, notes and daily update', items: WANTED.map(([kind, name]) => ({ from: 'claude', kind, name })) });
    await t.until('the card', `!!document.querySelector('#card [data-pick]')`, 25000);
    await t.point('#card [data-dock-card]');
    await t.pause();
    await t.press('#card [data-pick="2"]');
    await t.until('all copied', `(await api.call('setup_rows', {})).rows.length >= 5`, 30000);
    await t.settings('connections', 'Connections');
    await t.until('all listed', `document.querySelectorAll('${ADDED} [data-addition]').length >= 5`, 20000);
    await t.point(ADDED);
  },
};

const additions = {
  title: 'Each addition can be tested, switched off or removed',
  about: ['Test says "Secret missing" for notes.', 'The switch turns issues off for this task only.', 'Remove asks first.'], real: 'all of it.',
  async play(t) {
    await t.settings('connections', 'Connections');
    await t.press(`${row('notes')} [data-test]`);
    await t.until('the result', `document.querySelector('${row('notes')}')?.textContent.includes('Secret missing')`, 20000);
    await t.press(`${row('issues')} [role="switch"]`);
    await t.until('switched off', `document.querySelector('${row('issues')} [role="switch"]')?.getAttribute('aria-checked') === 'false'`, 15000);
    await t.press(`${row('meeting-notes')} [data-remove]`);
    await t.until('the question', `!!document.querySelector('[data-yes]')`);
  },
  after: cancel,
};

const twoSources = {
  title: 'Import names its two sources',
  about: ['"Claude Code on this computer", or "A saved setup file", which opens your file window.', 'Your turn, twice: save the file anywhere, then pick that same file.'],
  real: 'both windows and the file. Nothing is imported.',
  async play(t) {
    if (t.auto) process.env.AI_SLOTH_PICK = path.join(t.fx.root, 'my-setup.zip');
    await t.settings('connections', 'Connections');
    for (const hook of ['data-export', 'data-export-all', 'data-export-save']) await t.press(`${ADDED} [${hook}]`);
    await t.until('the file saved', `!!document.querySelector('${row('issues')} [data-remove]')`, YOUR_TURN_MS);
    await t.press(`${ADDED} [data-additions-import]`);
    await t.until('what this computer has', `!!document.querySelector('${PAGE} [data-import-group]')`, 20000);
    await t.press(`${PAGE} [data-import-source] [data-id="file"]`);
    await t.until('what the file has', `!!document.querySelector('${PAGE} [data-import-file]')`, YOUR_TURN_MS);
    await t.point(`${PAGE} [data-import-source]`);
  },
};

const arrows = {
  title: 'Two sets of arrows: the title bar\'s and the Settings one',
  about: ['The title bar goes between tabs and chats, with Settings as one stop.', 'The arrow in Settings goes only through Settings pages, and turns grey on the first one.'], real: 'all of it. Try them yourself.',
  async play(t) {
    await t.js(`closeTab('settings', Layout.groupOf(S.layout, 'settings')?.id); Trail.forget()`);
    await t.chat();
    await t.settings('connections', 'Connections');
    await t.press(`${ADDED} [data-additions-import]`);
    await t.press('#trail-back');
    await t.until('the chat', `S.view === 'chat'`);
    await t.press('#trail-forward');
    await t.until('Import again', heading('Import'));
    await t.press('#side-settings [data-settings-back]');
    await t.until('Connections', heading('Connections'));
  },
};

module.exports = { title: 'Tour of ai_sloth\'s own setup', sample, parts: [account, sessionType, pinkChat, importCard, additions, twoSources, arrows] };
