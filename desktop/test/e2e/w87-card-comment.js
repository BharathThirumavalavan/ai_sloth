const net = require('node:net');
const { spawn } = require('child_process');
const { WINDOWS, browserAddress } = require('../../systems');

const CARD_SEL = '#card [data-dock-card]';
const COMMENT = 'Why not one smoke test instead of the full suite?';

module.exports = (step, T) => {
  const { assert, fs, path, fx } = T;
  // The two ways the engine's own wait_answer waits, as an object so that awaiting this does not wait for the answer.
  const waitOnPipeFile = async (card) => {
    const pipe = `${card}.wait`;
    spawn('mkfifo', [pipe]).on('exit', () => {});
    await T.until('the waiting pipe', () => fs.existsSync(pipe));
    return { answered: new Promise((resolve) => spawn('cat', [pipe]).on('exit', resolve)) };
  };
  const waitOnNamedPipe = async (card) => ({ answered: new Promise((resolve) => {
    const server = net.createServer((caller) => { caller.destroy(); server.close(); resolve(); }).listen(browserAddress(card));
  }) });
  step('W87 A comment answers the push back card (real bridge): Comment, type, send; the waiting session gets the words and the card leaves', async () => {
    const dir = path.join(fx.g, 'ask-cards');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'a1.json'), JSON.stringify({ id: 'a1', kind: 'push_back', by: `agent:${T.SESSION}`, at: '2026-12-19T10:00:00Z',
      title: 'Before we go on: a better way?', options: ['Keep your choice: skip the tests', 'Take the advice: write one test'], recommended: 'Take the advice: write one test',
      confirm: false, answer: null, about: 'Skipping the tests for the retry fix', why: 'The goal is working code', changes: ['No test is written', 'One test is written'],
      body: { request: 'skip the tests', wrong: 'No check.', why: 'The goal is working code.', better: 'write one test', cost_of_request: 'bugs later', cost_of_better: 'ten minutes' } }));
    const { answered } = await (WINDOWS ? waitOnNamedPipe : waitOnPipeFile)(path.join(dir, 'a1'));
    await T.openSession();
    await T.js(`reloadDock(); await refreshState(true)`);
    await T.until('the push back card', `document.querySelector('${CARD_SEL} h3')?.textContent === 'Before we go on: a better way?'`);
    await T.js(`[...document.querySelectorAll('${CARD_SEL} button')].find((b) => b.textContent.trim() === 'Comment').click()`);
    await T.until('the card quoted above the box', `!document.querySelector('#reply-strip').hidden`);
    await T.js(`const m = document.querySelector('#msg'); m.value = ${JSON.stringify(COMMENT)}; m.dispatchEvent(new Event('input', { bubbles: true })); submit()`);
    await T.until('the card gone', `document.querySelector('#card').hidden`, 10000);
    await Promise.race([answered, T.sleep(5000).then(() => assert.fail('the waiting session never woke'))]);
    const saved = JSON.parse(fs.readFileSync(path.join(dir, 'a1.json'), 'utf8')).answer;
    assert.deepEqual([saved.option, saved.said], [0, `You commented instead of picking: ${COMMENT}`], 'the card is answered with the comment');
    await T.shot('w87-card-comment');
  });
};
