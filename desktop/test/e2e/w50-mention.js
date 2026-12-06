const assert = require('node:assert/strict');

module.exports = (step, T) => {
  step('W50 @ in the chat box: pick a kind, then a doc, then a line, by keyboard; the box gets the plain address; Esc leaves no half-typed text', async () => {
    const add = await T.js(`return api.call('taskdoc_add', { title: 'Picker doc', text: '# Picker doc\\n\\nOne\\nTwo' })`);
    assert.equal(add.ok, true, JSON.stringify(add));
    const slug = add.doc.slug;
    await T.js(`TD.key = ''; await refreshTaskDocs(); go('chat'); return 1`);
    const type = (text) => T.js(`msg.focus(); msg.setRangeText(${JSON.stringify(text)}, msg.selectionStart, msg.selectionEnd, 'end'); msg.dispatchEvent(new Event('input')); return 1`);
    const press = (key) => T.js(`msg.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true })); return 1`);
    const LABELS = `[...document.querySelectorAll('#mention [data-id] .truncate')].map((t) => t.textContent)`;
    const rows = () => T.js(`return ${LABELS}`);
    await T.js(`msg.value = ''; return 1`);
    await type('See @');
    await T.until('the three kinds and the Q&A agent', `document.querySelectorAll('#mention [data-id]').length === 4`);
    assert.deepEqual(await rows(), ['Docs', 'Comments', 'Files', 'Q&A agent: ask it a side question']);
    await T.shot('w50-kinds');
    await press('Enter');
    await T.until('the docs', `msg.value === 'See @doc:' && ${LABELS}.includes('Picker doc')`);
    await type('picker');
    await T.until('filtered', `${LABELS}.length > 0 && ${LABELS}.every((l) => l.toLowerCase().includes('picker'))`);
    await press('Enter');
    await T.until('the line step', `msg.value === 'See @doc:${slug}#' && ${LABELS}.join() === 'The whole doc, or type a line number'`);
    await type('12');
    await T.until('line 12', `${LABELS}.join() === 'Line 12'`);
    await press('Enter');
    await T.until('the address, picker closed', `msg.value === 'See doc:${slug}#L12 ' && !document.querySelector('#mention')`);
    await type('and @doc:pi');
    await press('Escape');
    assert.equal(await T.js(`return [msg.value, !!document.querySelector('#mention')]`).then(JSON.stringify), JSON.stringify([`See doc:${slug}#L12 and `, false]), 'Esc mid-way takes the half-typed part out');
    await type(`@doc:${slug}#`);
    await press('Escape');
    assert.equal(await T.js(`return msg.value`), `See doc:${slug}#L12 and doc:${slug} `, 'Esc at the line step keeps the whole doc');
    await T.js(`msg.value = ''; grow(); return 1`);
  });

  step('W50 a sent message shows doc, comment and file addresses with the link look addresses already get', async () => {
    const look = await T.js(`const el = buildItem({ type: 'you', text: 'See doc:picker-doc#L12, comment:c-1 and file:app/names.js#L3' }).el; $('#items').append(el); markRefs();
      await new Promise((r) => setTimeout(r, 300));
      const out = [...el.querySelectorAll('[data-ref], [data-path]')].map((x) => x.dataset.ref || \`\${x.dataset.path}:\${x.dataset.line}\`); el.remove(); return out`);
    assert.deepEqual(look, ['doc:picker-doc#L12', 'comment:c-1', 'app/names.js:3']);
  });

  step('W50 @qa sends to the Q&A agent; its answer reads "Q&A agent" with its own edge, and an answer about the step\'s work offers Send to step', async () => {
    const { fs, path, fx } = T;
    const sent = () => fs.readFileSync(path.join(fx.g, 'talk-sent.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).at(-1);
    await T.js(`go('chat'); msg.value = '@qa why is names.js here?'; msg.dispatchEvent(new Event('input')); await submit(); return 1`);
    // the fake task can't start a real Q&A session, so this checks the question went to it, not to the step
    await T.until('routed to the Q&A agent', `/Q&A agent/.test(document.querySelector('#status')?.textContent || '')`, 10000);
    assert.notEqual(sent()?.text, '@qa why is names.js here?', 'not sent to the step');
    fs.appendFileSync(path.join(fx.g, 'inbox.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), from: 'qa', kind: 'info', by: 'test',
      text: "This is about the step's own work: send it to the step.\nnames.js holds the helper the step added." })}\n`);
    await T.js(`await refreshState(true); return 1`);
    await T.until('the answer in the chat', `!!document.querySelector('#items .note-qa')`, 10000);
    assert.deepEqual(await T.js(`const n = [...document.querySelectorAll('#items .note-qa')].at(-1); return [n.querySelector('.said-label')?.textContent, [...n.querySelectorAll('button')].some((b) => b.textContent.includes('Send to step')), n.querySelector('.title')?.textContent.includes('from the qa')]`),
      ['Q&A agent', true, false], 'labelled Q&A agent, Send to step offered, no "from the qa" in the title');
    await T.js(`[...document.querySelectorAll('#items .note-qa button')].filter((b) => b.textContent.includes('Send to step')).at(-1).click(); return 1`);
    await T.until('forwarded to the step', `/Sent to the step|Not sent/.test(document.querySelector('#status')?.textContent || '')`, 10000);
  });
};
