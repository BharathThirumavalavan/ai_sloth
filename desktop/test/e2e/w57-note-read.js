const TITLE = 'Browser Use cases: 16 cases written, one question on where testing ends';
const NOTE = [`**${TITLE}**`, '**What happened:**',
  '- Each case says what a person does and what they should see, wrong input included.',
  '- I assumed we check them on this machine, since you asked whether the app runs without issue.',
  '- Left out: the Chief of Staff part, and staging hosting (it waits on DevOps).',
  '**What I need from you:**', '| Question | Why I ask | Answer changes | Default |', '|---|---|---|---|',
  '| 1. Where does testing end for these 16 cases: on this machine only, or also pull requests and staging? | Only you set the finish line | Pull requests and staging add cases and steps | This machine only |'].join('\n');
const PLAIN = '**The pasted transcript: not used**\n**What happened:**\n- Nothing changed. The database question from before is still open.\n**Nothing needed**';

module.exports = (step, T) => {
  const { assert, fs, path, fx } = T;
  const send = (from, text, at) => fs.appendFileSync(path.join(fx.g, 'inbox.jsonl'), `${JSON.stringify({ at, from, kind: 'info', by: 'test', text })}\n`);
  let STEP;
  const PLAIN_NOTE = `[...document.querySelectorAll('#items .item.note')].find((x) => x.textContent.includes('The pasted transcript'))`;

  step('W57 a session\'s note reads like a reply: a title, labels that look like labels, a padded table inside the chat column', async () => {
    await T.openSession();
    await T.openTab('chat');
    const at = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
    STEP = `#items .item.note[data-at="${at}"]:has(.note-body table)`;
    send(T.SESSION, PLAIN, at);
    send(T.SESSION, NOTE, at);
    await T.until('both notes in the chat', `!!document.querySelector('${STEP}') && !!${PLAIN_NOTE}`, 15000);
    await T.js(`document.querySelector('${STEP}').scrollIntoView({ block: 'center' })`);
    await T.sleep(400);
    await T.shot('w57-note-read');
    const r = await T.js(`const r = document.querySelector('${STEP}').getBoundingClientRect(), top = Math.min(r.top, ${PLAIN_NOTE}.getBoundingClientRect().top);
      return [r.left, top, r.width, r.bottom - top].map(Math.round)`);
    fs.writeFileSync(path.join(process.env.E2E_SHOTS || path.join(__dirname, '..', 'shots'), 'w57-note-read-zoom.png'),
      (await T.wc.capturePage({ x: Math.max(0, r[0] - 8), y: Math.max(0, r[1] - 8), width: r[2] + 16, height: r[3] + 16 })).toPNG());
    const seen = await T.js(`const n = document.querySelector('${STEP}'), b = n.querySelector('.note-body'), lab = getComputedStyle(b.querySelector('h4')), td = getComputedStyle(b.querySelector('td')), li = getComputedStyle(b.querySelector('li'));
      const probe = document.createElement('span');
      probe.className = 'text-title-medium text-on-surface'; b.append(probe); const role = getComputedStyle(probe), want = [role.fontSize, role.color]; probe.remove();
      return { title: n.querySelector('.head .title').textContent, labels: [...b.querySelectorAll('h4')].map((x) => x.textContent),
        label: [lab.fontSize, lab.color], want, header: !!b.querySelector('thead th'),
        pad: [parseFloat(td.paddingTop), parseFloat(td.paddingLeft)], wraps: td.whiteSpace, lineHeight: parseFloat(li.lineHeight) / parseFloat(li.fontSize),
        headline: (() => { const t = getComputedStyle(n.querySelector('.head .title')), p = getComputedStyle(b.querySelector('li')), on = document.createElement('span');
          on.className = 'text-title-large text-on-surface'; b.append(on); const o = getComputedStyle(on), want = [o.fontSize, o.color] + ''; on.remove();
          return [parseFloat(t.fontSize) > parseFloat(p.fontSize), [t.fontSize, t.color] + '' === want, Math.round(n.querySelector('.note-body').getBoundingClientRect().top - n.querySelector('.head').getBoundingClientRect().bottom)]; })() }`);
    assert.deepEqual(seen.headline, [true, true, 4], 'the title is larger than the body, title-large in on-surface, 4 px above the body');
    assert.equal(seen.title, TITLE, 'the title is the headline alone');
    assert.deepEqual(seen.labels, ['What happened:', 'What I need from you:']);
    assert.deepEqual(seen.label, seen.want, 'section headings are title-medium in on-surface');
    assert.equal(await T.js(`return getComputedStyle(document.querySelector('${STEP} .note-body h4')).fontWeight`), '700', 'and bold');
    assert.ok(seen.header && seen.pad[0] >= 8 && seen.pad[1] >= 12 && seen.wraps !== 'nowrap', `a header row, padded cells that wrap: ${JSON.stringify(seen)}`);
    assert.ok(seen.lineHeight >= 1.4, `body lines have room: ${seen.lineHeight}`);
    assert.deepEqual(await T.js(`const n = document.querySelector('${STEP}'); return [n.querySelectorAll('.note-body [hidden]').length, [...n.querySelectorAll('button')].filter((b) => /^Show/.test(b.textContent)).length]`), [0, 0],
      'the long note shows whole: nothing folded away, no Show button');
    const [table, body, chat] = await T.boxes([`${STEP} .note-body table`, `${STEP} .note-body`, '#chat']);
    assert.ok(table && table[0] >= body[0] - 1 && table[2] <= body[2] + 1 && table[2] <= chat[2], `the table sits inside the note and the chat column: ${table} in ${body}, chat ${chat}`);
    assert.equal(await T.js(`return ${PLAIN_NOTE}.querySelectorAll('.note-body h4').length`), 0, 'a note with nothing to ask has no section label');
  });

  step('W57 a plain first line looks like the rest of the reply; only a first line written as a heading is large and bold', async () => {
    const at = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
    send(T.SESSION, 'Still waiting for your next message.\nNothing has come in since my last update.', at);
    send(T.SESSION, '## Three files changed\nThe tests pass.', at);
    const note = (words) => `[...document.querySelectorAll('#items .item.note')].find((x) => x.textContent.includes('${words}'))`;
    await T.until('both replies in the chat', `!!${note('Still waiting')} && !!${note('Three files changed')}`, 15000);
    const look = (words) => T.js(`const n = ${note(words)}; return ['.head .title', '.note-body p'].map((s) => { const c = getComputedStyle(n.querySelector(s)); return [c.fontSize, c.lineHeight, c.fontWeight, c.color].join(' '); })`);
    const [first, rest] = await look('Still waiting');
    assert.equal(first, rest, 'same size, line height, weight and colour');
    assert.match((await look('Three files changed'))[0], /^20px 28px 700 /, 'a heading stays large and bold');
    await T.js(`${note('Three files changed')}.scrollIntoView({ block: 'end' })`);
    await T.sleep(300);
    await T.shot('w57-plain-first-line');
  });
};
