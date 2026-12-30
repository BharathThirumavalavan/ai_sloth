const blockWords = (text) => inline(text).map((node) => dom(node, withMeaning));
const blockPicture = ({ path, text }) => thumbs([{ kind: 'image', name: text, path }]);

function blockChart(spec) {
  const box = h('div', { class: 'note-picture', role: 'button', tabindex: 0, 'aria-label': `${spec.title}. ${spec.summary}`, title: 'Click to see it larger',
    onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); showChart(box); } } });
  // The drawing fits the width of its box, which has none until the message is in the chat.
  queueMicrotask(() => Viz.draw(box, spec));
  return box;
}
const BLOCK_PARTS = { words: blockWords, picture: blockPicture, chart: blockChart, copy: copyText };

const BLOCK_DRAFTS = {};
const answerDraft = (key) => (BLOCK_DRAFTS[`${S.st.issue}|${key}`] ??= {});

async function sendPressed(q, answers) {
  const r = await api.call('answer_question', { q, answers: answers.map(({ picked, text }) => ({ picked: [picked], text })) });
  if (!r.ok) return say(r);
  await refreshState(true);
  toBottom();
  return refreshTeam();
}

function messageBlocks(it) {
  try {
    const el = M3.blocks({ ...BLOCK_PARTS, tree: it.blocks.tree, draft: it.q ? answerDraft(`q${it.q}`) : {},
      note: 'Click a row to change it.', onAnswer: (answers) => sendPressed(it.q, answers) });
    el.classList.add('max-w-3xl');
    return el;
  } catch (e) {
    return h('div', { class: 'flex flex-col gap-3', 'data-not-drawn': e.message }, md(it.blocks.text));
  }
}

function paintPressed({ it, slot, blocks }, waiting) {
  if (!waiting) blocks.settle((answerTo(it.q)?.answers || []).map(({ answer }) => answer));
  paintAnswer(slot, { ...it, questions: [] }, null);
}
