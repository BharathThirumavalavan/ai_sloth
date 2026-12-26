module.exports = (step, T) => {
  const { assert, fs, path, fx } = T;
  const HOME = process.env.YAANA_HOME, ROW = '#view-settings [data-yaana]', DO = (what) => `${ROW} [data-yaana-do="${what}"]`;
  const stateIs = (word) => T.until(`Yaana: ${word}`, `document.querySelector('${ROW} [data-yaana-state]')?.textContent === '${word}' && !document.querySelector('${DO('check')}').disabled`, 15000);
  const shows = () => T.js(`return [...document.querySelectorAll('${ROW} [data-yaana-do]')].map((b) => b.dataset.yaanaDo)`);
  const setting = () => JSON.parse(fs.readFileSync(process.env.CLAUDE_GROUP_CONFIG, 'utf8')).yaana;
  const program = (last) => fs.writeFileSync(path.join(HOME, 'fake.py'), `import json, sys\nfrom pathlib import Path\nPath(__file__).with_name(sys.argv[1]).touch()\n${last}\n`);

  step('W109 Settings, Connections has one Yaana row: not installed without a switch; set up it is off until turned on; Open starts it; when it stops working the row says why and it can still be turned off', async () => {
    fs.rmSync(HOME, { recursive: true, force: true });
    try {
      await T.js(`await Settings.open('connections')`);
      await stateIs('Not installed');
      assert.deepEqual(await shows(), ['check']);
      await T.shot('w109-not-installed');

      fs.mkdirSync(HOME);
      program(`print(json.dumps({'text': ''}))`);
      fs.writeFileSync(path.join(HOME, 'app.json'), JSON.stringify({ command: [fx.pythonProgram, path.join(HOME, 'fake.py')], version: 1 }));
      await T.click(DO('check'));
      await stateIs('Off');
      assert.deepEqual([await shows(), fs.existsSync(path.join(HOME, 'context'))], [['check', 'open', 'switch'], false], 'off: Yaana is not started');
      await T.click(DO('switch'));
      await stateIs('On');
      assert.equal(setting(), true);
      await T.click(DO('open'));
      await T.until('Yaana\'s own page asked for', () => fs.existsSync(path.join(HOME, 'open')), 15000);
      await stateIs('On');
      await T.shot('w109-on');

      program('sys.exit(3)');
      await T.click(DO('switch'));
      await stateIs('Off');
      assert.equal(setting(), false);
      await T.click(DO('switch'));
      await stateIs('Not answering');
      assert.match(await T.js(`return document.querySelector('${ROW}').textContent`), /exit 3/);
      await T.shot('w109-not-answering');
      await T.click(DO('switch'));
      await stateIs('Off');
    } finally {
      fs.rmSync(HOME, { recursive: true, force: true });
    }
  });
};
