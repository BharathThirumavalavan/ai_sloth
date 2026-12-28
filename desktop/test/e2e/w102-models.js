const assert = require('node:assert/strict');

module.exports = (step, T) => {
  const LIST = { fresh: true, models: [{ id: 'opus', name: 'Opus 9.1', older: false }, { id: 'claude-opus-9-0', name: 'Opus 9.0', older: true }, { id: 'sonnet', name: 'Sonnet 9.2', older: false }] };

  step('W102 the models come from Claude Code: the tune menu and New session name each with its version, the newest first', async () => {
    await T.openSession();
    const was = await T.js('return MODELS.list');
    try {
      await T.js(`takeModels(${JSON.stringify(LIST)}); chatTune(document.querySelector('#chat-tune'))`);
      await T.until('the tune menu names the version in use', `[...document.querySelectorAll('[role=menu][aria-label="Model and effort"] [role^=menuitem]')].some((b) => b.textContent.includes('Model: Opus 9.1'))`, 5000);
      await T.js(`[...document.querySelectorAll('[role=menu][aria-label="Model and effort"] [role^=menuitem]')].find((b) => b.textContent.includes('Model:')).click()`);
      const rows = `[...[...document.querySelectorAll('[role=menu]')].at(-1).querySelectorAll('[role=menuitemradio]')]`;
      await T.until('its models', `${rows}.length === 3`, 5000);
      assert.deepEqual(await T.js(`return ${rows}.map((b) => [b.dataset.value, b.getAttribute('aria-checked')])`), [['opus', 'true'], ['sonnet', 'false'], ['claude-opus-9-0', 'false']]);
      await T.shot('w102-models');
      await T.key('Escape');
      await T.key('Escape');
      assert.deepEqual(await T.js(`return [modelName('claude-opus-9-0'), modelName('claude-opus-5-5'), sessionModel('sonnet · high'), modelName('')]`), ['Opus 9.0', 'Opus 9.1', 'Sonnet 9.2 · high', ''],
        'a version not listed any more reads as its family, which is what starts');
    } finally {
      await T.js(`MODELS.list = ${JSON.stringify(was)}`);
    }
  });

  step('W102 with no answer from Claude Code the four families stay, and a wrong model name starts nothing', async () => {
    await T.js(`takeModels({ models: [], fresh: false }); takeModels({ error: 'x' })`);
    assert.deepEqual(await T.js('return modelOptions().map(([id]) => id)'), ['fable', 'opus', 'sonnet', 'haiku']);
    assert.match((await T.js(`return api.call('helper_new', { model: '--model x', type: 'plan' })`)).status, /no Claude model/);
    assert.match((await T.js(`return window.sloth.restartSession('${T.SESSION}', 'claude-opus 5')`)).status, /does not know/);
  });
};
