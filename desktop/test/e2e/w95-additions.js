const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PART = '#view-settings [data-additions]';
const ROW = (name) => `${PART} [data-addition="${name}"]`;
const PAGE = '#view-settings [data-import]';

module.exports = (step, T) => {
  step('W95 Settings › Connections lists what was added and saves it to a file; Import reads the file back (real backend): a switch turns a server off in this task; Test says a missing program; Remove asks first; Export starts with nothing ticked; From a file brings the server back', async () => {
    const home = path.dirname(process.env.CLAUDE_GROUP_CONFIG), servers = path.join(home, 'mcp.json');
    const kept = () => Object.keys(JSON.parse(fs.readFileSync(servers, 'utf8')).mcpServers);
    process.env.AI_SLOTH_PICK = path.join(home, 'saved.zip');
    fs.writeFileSync(servers, JSON.stringify({ mcpServers: { issues: { type: 'http', url: 'https://tools.example/mcp' }, notes: { command: 'no-such-program', env: { NOTES_TOKEN: '${NOTES_TOKEN}' } } } }));
    try {
      await T.js(`await Settings.open('connections')`);
      await T.until('both servers listed', `document.querySelectorAll('${PART} [data-addition]').length === 2`);
      assert.match(await T.js(`return document.querySelector('${ROW('notes')}').textContent`), /for every task.*Add NOTES_TOKEN/);
      await T.shot('w95-additions');
      await T.click(`${ROW('issues')} [role="switch"]`);
      await T.until('the server is off in this task', `document.querySelector('${ROW('issues')} [role="switch"]')?.getAttribute('aria-checked') === 'false'`);
      await T.click(`${ROW('notes')} [data-test]`);
      await T.until('the test names what is missing', `document.querySelector('${ROW('notes')}')?.textContent.includes('Secret missing')`);
      await T.click(`${PART} [data-export]`);
      await T.until('nothing ticked at first', `document.querySelector('${PART} [data-export-save]')?.disabled === true`);
      await T.click(`${PART} [data-export-all]`);
      await T.until('everything ticked', `document.querySelector('${PART} [data-export-save]')?.textContent === 'Save 2 to a file'`);
      await T.shot('w95-export');
      await T.click(`${PART} [data-export-save]`);
      await T.until('the file is saved', () => fs.existsSync(process.env.AI_SLOTH_PICK));
      await T.until('the list is back', `!!document.querySelector('${ROW('issues')} [data-remove]')`);
      await T.click(`${ROW('notes')} [data-remove]`);
      await T.until('asked first', `!!document.querySelector('[data-yes]')`);
      assert.deepEqual(kept(), ['issues', 'notes']);
      await T.click('[data-yes]');
      await T.until('removed, and the question gone', `!document.querySelector('${ROW('notes')}') && !document.querySelector('[data-yes]')`);
      assert.deepEqual(kept(), ['issues']);
      await T.click(`${PART} [data-additions-import]`);
      await T.until('the Import page', `!!document.querySelector('${PAGE} [data-import-source] button')`);
      await T.click(`${PAGE} [data-import-source] [data-id="file"]`);
      await T.until('the file listed', `document.querySelector('${PAGE} [data-import-source]')?.textContent.includes('What is in saved.zip')`);
      assert.equal(await T.js(`return document.querySelector('${PAGE} [data-import-source] [data-id="file"]').getAttribute('aria-checked')`), 'true');
      assert.deepEqual(await T.js(`return [...document.querySelectorAll('${PAGE} [data-import-group]')].map((g) => g.dataset.importGroup)`), ['servers'], 'only the kinds the file holds');
      await T.shot('w95-import-file');
      await T.click(`${PAGE} [data-import-item="notes"] [role="checkbox"]`);
      await T.click(`${PAGE} [data-import-run] button`);
      await T.until('back again', () => kept().includes('notes'));
    } finally {
      delete process.env.AI_SLOTH_PICK;
      fs.rmSync(servers, { force: true });
    }
  });
};
