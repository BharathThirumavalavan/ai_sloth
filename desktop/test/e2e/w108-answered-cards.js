module.exports = (step, T) => {
  const { fx, assert, fs, path } = T;
  const TITLE = 'Build the second resume design', COMMENT = 'Create a second design.\nDo not touch the existing one.';
  const DIFFERS = 'You decided on 12 Dec to keep one design; this adds a second, because the client wants to compare them';
  const ROW =`[...document.querySelectorAll('#items .card-row')].at(-1)`;

  step('W108 an answered approval card stays in the chat with your answer and the words you typed', async () => {
    fs.writeFileSync(path.join(fx.g, 'group.json'), JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(fx.g, 'group.json'))), front: 'ai_sloth' }));
    await T.until('the task reads as an ai_sloth one', 'S.st?.sloth === true', 8000);
    await T.openSession();
    fs.writeFileSync(path.join(fx.g, 'plan.md'), `version: 2\nwritten: ${fx.at(0)}\n---\n| What changes | Why |\n|---|---|\n| A second design | You asked for one |\n`);
    const made = T.newCard({ type: 'approval', kind: 'implement', title: TITLE, why: 'Nothing is built before you approve', scope: 'main issue',
      what_will_happen: ['The design is added beside the current one'], what_else_changes: [], after_approve_you_will_be_asked: [],
      exact: { plan_version: 2, differs: DIFFERS, areas: [{ change: 'A second design', how: 'Copy the page, then change the copy', example: 'Today: one design. After: two.', why: 'You asked for one' }] } });
    await T.until('the card in the chat, no words of yours yet', `${ROW}?.checkVisibility() && ${ROW}.textContent.includes(${JSON.stringify(TITLE)}) && ${ROW}.querySelector('[data-said]').hidden`, 10000);
    await T.until('what differs from what was agreed is a warning above the changes',`(() => { const w = document.querySelector('#card .ap-exact > [data-role="warn"]');
      return w?.checkVisibility() && w.textContent.endsWith(${JSON.stringify(`Differs from what was agreed: ${DIFFERS}`)}) && w.nextElementSibling.matches('[data-blocks]'); })()`, 8000);
    await T.sleep(300);
    await T.shot('w108-differs');
    const card = JSON.parse(fs.readFileSync(path.join(fx.g, 'cards', `${made.id}.v${made.version}.json`), 'utf8'));
    const answer = { id: made.id, version: made.version, hash: card.hash, choice: 'change', text: COMMENT };
    assert.equal((await T.js(`return api.call('card_answer', ${JSON.stringify(answer)})`)).ok, true);
    await T.js('await refreshState(true)');
    await T.until('the answer and its words', `${ROW}.textContent.includes('Change asked') && ${ROW}.querySelector('[data-said]').checkVisibility()`, 10000);
    assert.equal(await T.js(`return ${ROW}.querySelector('[data-said]').innerText`), `You: ${COMMENT}`);
    assert.equal(await T.js(`return ${ROW}.querySelector('.ap-details').hidden`), true, 'the full card stays folded until clicked');
    await T.js(`${ROW}.scrollIntoView({ block: 'center' })`);
    await T.sleep(300);
    await T.shot('w108-answered-card');
  });
};
