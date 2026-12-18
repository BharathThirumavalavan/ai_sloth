const { spawn } = require('child_process');

const CARD_SEL = '#card [data-dock-card]';
const COMMENT = 'Why not one smoke test instead of the full suite?';

module.exports = (step, T) => {
  const { assert, fs, path, fx } = T;
  step('W87 A comment answers the push back card (real bridge): Comment, type, send; the waiting session gets the words and the card leaves', async () => {
    const dir = path.join(fx.g, 'ask-cards'), pipe = path.join(dir, 'a1.wait');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'a1.json'), JSON.stringify({ id: 'a1', kind: 'push_back', by: `agent:${T.SESSION}`, at: '2026-12-19T10:00:00Z',
      title: 'Before we go on: a better way?', options: ['Keep your choice: skip the tests', 'Take the advice: write one test'], recommended: 'Take the advice: write one test',
      confirm: false, answer: null, about: 'Skipping the tests for the retry fix', why: 'The goal is working code', changes: ['No test is written', 'One test is written'],
      body: { request: 'skip the tests', wrong: 'No check.', why: 'The goal is working code.', better: 'write one test', cost_of_request: 'bugs later', cost_of_better: 'ten minutes' } }));
    spawn('mkfifo', [pipe]).on('exit', () => {});
    await T.until('the waiting pipe', () => fs.existsSync(pipe));
    const session = spawn('cat', [pipe]);
    const woke = new Promise((resolve) => session.on('exit', resolve));
    await T.openSession();
    await T.js(`reloadDock(); await refreshState(true)`);
    await T.until('the push back card', `document.querySelector('${CARD_SEL} h3')?.textContent === 'Before we go on: a better way?'`);
    await T.js(`[...document.querySelectorAll('${CARD_SEL} button')].find((b) => b.textContent.trim() === 'Comment').click()`);
    await T.until('the card quoted above the box', `!document.querySelector('#reply-strip').hidden`);
    await T.js(`const m = document.querySelector('#msg'); m.value = ${JSON.stringify(COMMENT)}; m.dispatchEvent(new Event('input', { bubbles: true })); submit()`);
    await T.until('the card gone', `document.querySelector('#card').hidden`, 10000);
    await Promise.race([woke, T.sleep(5000).then(() => assert.fail('the waiting session never woke'))]);
    const saved = JSON.parse(fs.readFileSync(path.join(dir, 'a1.json'), 'utf8')).answer;
    assert.deepEqual([saved.option, saved.said], [0, `You commented instead of picking: ${COMMENT}`], 'the card is answered with the comment');
    await T.shot('w87-card-comment');
  });
};
