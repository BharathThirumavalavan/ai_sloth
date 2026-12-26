const assert = require('node:assert/strict');

module.exports = (step, T) => {
  const { fx, fs, path } = T;
  const sent = path.join(fx.g, 'talk-sent.jsonl'), deliveries = path.join(fx.g, 'deliveries.jsonl');
  const row = (n) => `document.querySelector('#items [data-msg="u${n}"]')`;
  const add = (file, value) => fs.appendFileSync(file, `${JSON.stringify(value)}\n`);

  step('W106 a message its session never confirmed says so, with Send again; it turns green only once the session has it', async () => {
    const was = fs.readFileSync(sent, 'utf8');
    try {
      await T.openSession();
      await T.js(`go('chat')`);
      T.states({ [T.SESSION]: 'working' });
      await T.js('return refreshTeam()');
      add(sent, { at: fx.at(-1), text: 'is this lost?', to: T.SESSION, tracked: true });
      const n = fx.rows('talk-sent.jsonl').length, line = `${row(n)}?.querySelector('[data-undelivered]')`;
      const ticks = `${row(n)}?.querySelector('.ticks').className`;
      await T.until('the line under it, and a grey tick although the session works', `${line}?.hidden === false && ${ticks} === 'ticks sent'`, 10000);
      assert.deepEqual(await T.js(`return [...${line}.querySelectorAll('button')].map((b) => b.textContent.trim())`), ['Send again', 'Open terminal']);
      await T.js(`${row(n)}.scrollIntoView({ block: 'center' })`);
      await T.shot('w106-not-received');
      await T.js(`[...${line}.querySelectorAll('button')][0].click()`);
      await T.until('typed again: the line goes while its receipt is awaited', `${line}.hidden`, 10000);
      assert.equal(T.lastCall()[2], `[from the user, message ${n}] is this lost?`);
      assert.equal(fx.rows('talk-sent.jsonl').length, n, 'no second message');
      add(deliveries, { at: fx.at(0), n, to: T.SESSION, what: 'received' });
      await T.until('received: two green ticks', `${ticks} === 'ticks seen' && ${line}.hidden`, 10000);
    } finally {
      fs.writeFileSync(sent, was);
      fs.writeFileSync(deliveries, '');
    }
  });

  step('W106 a message on its way flags itself after 10 seconds with no other event', async () => {
    const was = fs.readFileSync(sent, 'utf8');
    try {
      add(sent, { at: new Date(Date.now() - 4000).toISOString().replace(/\.\d+Z$/, 'Z'), text: 'and this one?', to: T.SESSION, tracked: true });
      const line = `${row(fx.rows('talk-sent.jsonl').length)}?.querySelector('[data-undelivered]')`;
      await T.until('shown, not flagged yet', `${line}?.hidden === true`, 5000);
      await T.until('flagged by itself', `${line}?.hidden === false`, 12000);
    } finally { fs.writeFileSync(sent, was); }
  });
};
