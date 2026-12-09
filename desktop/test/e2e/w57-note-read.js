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
  const send = (from, text) => fs.appendFileSync(path.join(fx.g, 'inbox.jsonl'),
    `${JSON.stringify({ at: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), from, kind: 'info', by: 'test', text })}\n`);
  const STEP = '#items .item.note[data-from="step1"]';
  const PLAIN_NOTE = `[...document.querySelectorAll('#items .item.note')].find((x) => x.textContent.includes('The pasted transcript'))`;

  step('W57 a step session\'s note reads like a reply: a title, its source as a small label (Step 1), labels that look like labels, a padded table inside the chat column', async () => {
    await T.closeStart();
    await T.openTab('chat');
    send('coordinator', PLAIN);
    send('step1', NOTE);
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
      probe.className = 'text-label-large text-on-surface-variant'; b.append(probe); const role = getComputedStyle(probe), want = [role.fontSize, role.color]; probe.remove();
      return { title: n.querySelector('.head .title').textContent, from: n.querySelector('.note-from')?.textContent ?? null, labels: [...b.querySelectorAll('h4')].map((x) => x.textContent),
        label: [lab.fontSize, lab.color], want, header: !!b.querySelector('thead th'),
        pad: [parseFloat(td.paddingTop), parseFloat(td.paddingLeft)], wraps: td.whiteSpace, lineHeight: parseFloat(li.lineHeight) / parseFloat(li.fontSize),
        headline: (() => { const t = getComputedStyle(n.querySelector('.head .title')), p = getComputedStyle(b.querySelector('li')), on = document.createElement('span');
          on.className = 'text-title-medium text-on-surface'; b.append(on); const o = getComputedStyle(on), want = [o.fontSize, o.color] + ''; on.remove();
          return [parseFloat(t.fontSize) > parseFloat(p.fontSize), [t.fontSize, t.color] + '' === want, Math.round(n.querySelector('.note-body').getBoundingClientRect().top - n.querySelector('.head').getBoundingClientRect().bottom)]; })() }`);
    assert.deepEqual(seen.headline, [true, true, 4], 'the title is larger than the body, title-medium in on-surface, 4 px above the body');
    assert.equal(seen.title, TITLE, 'the title is the headline alone, no "from the step1"');
    assert.equal(seen.from, 'Step 1', 'the source is a small label in words');
    assert.deepEqual(seen.labels, ['What happened:', 'What I need from you:']);
    assert.deepEqual(seen.label, seen.want, 'section labels are label-large in on-surface-variant');
    assert.ok(seen.header && seen.pad[0] >= 8 && seen.pad[1] >= 12 && seen.wraps !== 'nowrap', `a header row, padded cells that wrap: ${JSON.stringify(seen)}`);
    assert.ok(seen.lineHeight >= 1.4, `body lines have room: ${seen.lineHeight}`);
    assert.deepEqual(await T.js(`const n = document.querySelector('${STEP}'); return [n.querySelectorAll('.note-body [hidden]').length, [...n.querySelectorAll('button')].filter((b) => /^Show/.test(b.textContent)).length]`), [0, 0],
      'the long note shows whole: nothing folded away, no Show button');
    const [table, body, chat] = await T.boxes([`${STEP} .note-body table`, `${STEP} .note-body`, '#chat']);
    assert.ok(table && table[0] >= body[0] - 1 && table[2] <= body[2] + 1 && table[2] <= chat[2], `the table sits inside the note and the chat column: ${table} in ${body}, chat ${chat}`);
    assert.deepEqual(await T.js(`const n = ${PLAIN_NOTE}; return [n.querySelectorAll('.note-body h4').length, n.querySelector('.note-from')]`), [0, null],
      'a note with nothing to ask has no section label, and the coordinator\'s has no source label');
    assert.equal(await T.js(`const was = S.team; S.team = { team: { step1: { label: 'Brainstorm', step_name: 'Brainstorm' } } };
      const out = [roleSource('step1'), roleSource('step12'), roleName('step3'), roleName('builder'), roleSource('builder')]; S.team = was; return out.join('|')`),
    'Brainstorm · Step 1|Step 12|Step 3|Builder|Builder', 'one helper names a step session in words');
  });
};
