const { shell } = require('electron');

module.exports = (step, T) => {
  const { assert, fs, path, fx } = T;
  const NOTE = `[...document.querySelectorAll('#items .note')].find((n) => n.textContent.includes('Every kind of link'))`;
  const TITLE = 'Every kind of link in one message, with a first line long enough that it needs more than one line of the chat to show, so it has to wrap the way the body under it does';
  const LINKS = 'button.fileref, button.ref, [data-kind], .link, [data-term], span.fileref, span.ref';
  const opened = [];

  step('w78 a session posts one message with every kind of link', async () => {
    await T.closeAllTabs();
    await T.openSession();
    fs.mkdirSync(path.join(fx.repo, 'review'), { recursive: true });
    fs.writeFileSync(path.join(fx.repo, 'review/kinds.js'), 'const a = 1;\nconst b = 2;\nconst c = 3;\nconst d = 4;\n');
    fs.writeFileSync(path.join(fx.repo, 'review/kinds.md'), '# Kinds\n\nA readme.\n');
    const text = [TITLE,
      'Each one in [.claude/settings.local.json](.claude/settings.local.json:16-20), [the loop](review/kinds.js:2-3) and [the readme](review/kinds.md); [gone](gone/away.md) is not there.',
      '- Files: review/kinds.js:4 and gone/missing.js:5.',
      '- Records: doc:kinds-doc, comment:k78, note:n9, message:m1, diff:work/review/kinds.js, review:r1, error:e1, terminal:t1, chat:chat9, decision:d-1, secret:API_KEY.',
      '- Web: https://example.com/kinds and [the site](https://example.com/site).',
      '- Words: the goal file.'].join('\n\n');
    const asked = '> file:.claude/settings.local.json#L16-L20\n>       "Bash(pnpm exec *)",\nwhat do you think of this';
    fs.appendFileSync(path.join(fx.g, 'inbox.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), from: T.SESSION, kind: 'info', text, report: null, by: 'test', re: 99, asked,
      terms: { 'goal file': 'The short note that holds a session\'s agreed goal.' } })}\n`);
    await T.js(`document.querySelector('#doc-head [data-tab-kind="chat"]')?.click()`);
    await T.until('the message shows', `!!${NOTE}`, 20000);
    await T.until('its paths are looked up', `!${NOTE}.querySelector('span.fileref:not([data-marked])')`, 10000);
  });

  step('w78 its title wraps at the width of the body under it, in a wide and a narrow window', async () => {
    const was = T.win.getContentSize();
    try {
      for (const [w, h] of [[1700, 900], [900, 800]]) {
        await T.size(w, h);
        await T.js(`${NOTE}.scrollIntoView({ block: 'start' })`);
        await T.sleep(300);
        await T.shot(`w78-chat-links-${w}`);
        const [title, body, chat] = await T.js(`const n = ${NOTE}, w = (e) => Math.round(e.getBoundingClientRect().right);
          return [w(n.querySelector('.head .title')), Math.max(...[...n.querySelectorAll('.note-body > p')].map(w)), w(document.querySelector('#items'))]`);
        assert.ok(title <= body + 1 && title <= chat, `at ${w} wide the title ends at ${title}, the body at ${body}, the chat at ${chat}`);
      }
    } finally { await T.size(...was); }
  }, true);

  step('w78 every link in it opens its place or says why; what cannot open does not look like a link', async () => {
    for (const k of ['openExternal', 'openPath', 'showItemInFolder']) shell[k] = async (what) => { opened.push(`${k} ${what}`); return ''; };
    const out = [];
    const count = await T.js(`return ${NOTE}.querySelectorAll('${LINKS}').length`);
    for (let i = 0; i < count; i++) {
      await T.js(`const g = Layout.groupOf(S.layout, 'chat'); setLayout({ ...Layout.activate(S.layout, g.id, 'chat'), focus: g.id }); status('')`);
      await T.until('the chat in front', `activeTab()?.key === 'chat'`);
      const [label, link] = await T.js(`const e = ${NOTE}.querySelectorAll('${LINKS}')[${i}], c = getComputedStyle(e); e.scrollIntoView({ block: 'center' });
        return [(e.querySelector('.truncate') || e).textContent.trim(), c.cursor === 'pointer' || c.cursor === 'help']`);
      opened.length = 0;
      await T.js(`${NOTE}.querySelectorAll('${LINKS}')[${i}].click()`);
      await T.sleep(1000);
      const [said, tab] = await T.js(`return [document.querySelector('#status').textContent, activeTab()?.key]`);
      out.push([label, !link ? 'plain' : tab !== 'chat' ? `opens ${tab.replace(fx.repo, 'work')}` : opened.length ? `opens outside ${opened.join(' ')}` : said ? `says ${said}` : 'does nothing']);
    }
    await T.shot('w78-chat-links-clicked');
    assert.deepEqual(out, [
      ['.claude/settings.local.json', 'plain'],
      ['the loop', 'opens file:review/kinds.js'],
      ['the readme', 'opens doc:review/kinds.md'],
      ['gone', 'says errorgone/away.md can\'t be opened: it is not a file in this task\'s folder'],
      ['kinds.js:4', 'opens file:review/kinds.js'],
      ['gone/missing.js:5', 'plain'],
      ['kinds-doc', 'says errorThis doc is not there any more'],
      ['comment', 'says errorThis comment is not there any more'],
      ['note', 'says errorNotes can\'t be opened here yet'],
      ['message', 'says errorThere is no message m1 in this task.'],
      ['work/review/kinds.js', 'opens diff:work|review/kinds.js||'],
      ['review', 'says errorThere is no review r1 in this task.'],
      ['error', 'says errorThere is no error e1 in this task.'],
      ['terminal', 'says errorThere is no terminal t1 in this task.'],
      ['chat', 'says errorThere is no chat chat9 in this task.'],
      ['decision', 'says errorThere is no decision d-1 in this task.'],
      ['API_KEY', 'plain'],
      ['example.com', 'opens outside openExternal https://example.com/kinds'],
      ['the site', 'opens outside openExternal https://example.com/site'],
      ['goal file', 'says goal file: The short note that holds a session\'s agreed goal.'],
    ]);
  }, true);

  step('w78 the reply line above the message shows the words you wrote, not the quote you sent with them', async () => {
    assert.equal(await T.js(`return ${NOTE}.querySelector('[data-reply-to] .truncate').textContent`), 'what do you think of this');
  }, true);
};
