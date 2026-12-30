'use strict';

const PLAN_ANSWERS = { fix: 'Fix it', leave: 'Leave it' };
const planText = (text, role, tone) => ({ type: 'text', text, role, tone });

// Cards made before a change was plain text hold it in parts.
const planWords = ({ text, why, example, how }) => text ?? [why, example, how && `**How I will fix it**\n${how}`].filter(Boolean).join('\n\n');
const oneParagraph = (words) => words.trim().replace(/([^\n])\n(?!\n|[-*] |\d+[.)] )/g, '$1 ').replace(/^[-*] /gm, '• ');

function planSaying(words) {
  const [issue, ...rest] = words.replace(/^#{3,} +(.+)$/gm, '**$1**').split(/^\*\*([^*\n]+)\*\*[ \t]*$/m);
  return { issue: oneParagraph(issue), fix: rest.map((part, i) => (i % 2 ? oneParagraph(part) : planText(part, 'label'))) };
}

const PLAN_ASKS = { type: 'row', items: [{ type: 'textbox', text: 'Say something about this one (optional)' },
  { type: 'button', text: PLAN_ANSWERS.leave }, { type: 'button', text: PLAN_ANSWERS.fix, main: true, icon: 'build' }] };

function planPage(area, i, many, asks) {
  const { issue, fix } = planSaying(planWords(area)), column = (...items) => ({ type: 'column', items: items.filter(Boolean) });
  const also = area.also && { type: 'row', gap: 'small', items: [{ type: 'icon', name: 'info' }, planText(area.also)] };
  const picture = area.blocks || [], steps = fix.length > 0 && picture.length > 1 && picture.at(-1);
  return column({ type: 'row', items: [planText(area.change, 'title'), many > 1 && planText(`${i + 1} of ${many}`, 'quiet')].filter(Boolean) }, issue,
    ...(steps ? [...picture.slice(0, -1), { type: 'row', equal: true, gap: 'large', items: [steps, column(...fix, also)] }]
      : [...picture, fix.length > 0 && column(...fix), also]), asks && PLAN_ASKS);
}

const planSaid = ({ answer, text }) => [PLAN_ANSWERS[answer], text].filter(Boolean).join(' — ');
const planAnswer = ({ picked, text }) => ({ answer: Object.keys(PLAN_ANSWERS).find((key) => PLAN_ANSWERS[key] === picked), text });

function planPages(c, live) {
  const { areas = [], differs } = c.exact, many = areas.length;
  const items = areas.map((area, i) => planPage(area, i, many, live || c.answers));
  const el = M3.blocks({ ...BLOCK_PARTS, tree: many > 1 ? [{ type: 'pages', items }] : items,
    draft: live ? answerDraft(`card:${c.id}.${c.version}.${c.hash}`) : { list: true }, declines: (label) => label === PLAN_ANSWERS.leave,
    note: live && 'Click a row to change it. Sending is your go for the ones marked Fix it.',
    onAnswer: (answers) => answerCard(c, 'approve', answers.map(planAnswer)) });
  if (c.answers) el.settle(c.answers.map(planSaid));
  return [differs && warnBanner(`Differs from what was agreed: ${differs}`), el,
    live && h('span', { class: 'label', text: 'Made on this machine only. Committing asks you again.' })];
}

function planSummary({ exact, answers }) {
  if (!answers) return '';
  if (answers.length === 1) return answers[0].text;
  const left = answers.filter(({ answer }) => answer === 'leave').length;
  return `${exact.areas.length - left} to fix, ${left} left as they are`;
}
