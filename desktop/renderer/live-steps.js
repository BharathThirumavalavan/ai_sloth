'use strict';

const STEPS_OPENED = new Map();
const isCooking = (it) => it.live && !['idle', 'stopped'].includes(stateOf(S.team?.chats?.find((c) => c.name === it.from)));

function stepsTook({ at, until }) {
  const seconds = Math.round((Date.parse(until) - Date.parse(at)) / 1000);
  return !(seconds > 0) ? '' : seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min${seconds % 60 ? ` ${seconds % 60} s` : ''}`;
}

function stepMark(state, cooking) {
  if (state === 'running' && cooking) return M3.loadingIndicator({ size: 20, label: 'Running' });
  const [glyph, cls] = state === 'failed' ? ['error', 'text-error'] : state === 'done' ? ['check', 'text-success-icon'] : ['remove', 'text-on-surface-variant'];
  return M3.icon(glyph, { size: 20, cls });
}

function stepLine({ kind, what, details, count, state }, cooking) {
  const shown = details.slice(0, 3).join(', '), more = details.length > 3 ? ` +${details.length - 3}` : '';
  return h('li', { class: 'flex min-w-0 items-start gap-2 py-2 text-body-medium', 'data-step': state },
    h('span', { class: 'flex size-5 shrink-0 items-center justify-center' }, kind === 'said' ? M3.icon('chat_bubble', { size: 16, cls: 'text-on-surface-variant' }) : stepMark(state, cooking)),
    h('span', { class: 'min-w-0 break-words text-on-surface-variant' }, what, shown && h('span', { class: 'ml-1.5 text-on-surface', text: shown + more }),
      count > 1 && count > details.length && h('span', { class: 'ml-1.5', text: `${count} times` })));
}

function buildStepsRow(it) {
  const title = h('span', { class: 'flex min-w-0 items-center gap-2' });
  const list = h('ul', { class: 'm-0 max-h-72 list-none divide-y divide-outline-variant overflow-y-auto p-0' });
  const fold = M3.foldSection({ title, body: list });
  fold.querySelector('summary').addEventListener('click', () => STEPS_OPENED.set(it.id, !fold.open));
  fold.classList.add('w-fit', 'max-w-full', 'open:w-full', 'open:max-w-2xl');
  return { stepsRow: { id: it.id, title, list, fold }, el: h('div', { class: 'item steps' }, fold) };
}

function paintStepsRow({ it, stepsRow: { title, list, fold } }) {
  const cooking = isCooking(it), took = cooking ? '' : stepsTook(it);
  const open = STEPS_OPENED.get(it.id) ?? cooking;
  if (fold.open !== open) fold.open = open;
  const heading = cooking ? it.intent || 'Working on it' : it.title;
  keyed(title, [heading, it.failed, took], () => [
    h('span', { class: 'min-w-0 truncate', 'data-steps-title': '', title: heading, text: heading }),
    it.failed > 0 && M3.statusBadge({ role: 'fail', label: `${it.failed} failed`, small: true }),
    took && h('span', { class: 'shrink-0 text-label-medium text-on-surface-variant', text: took })]);
  const atEnd = list.scrollTop + list.clientHeight >= list.scrollHeight - 4;
  keyed(list, [cooking, it.steps], () => it.steps.map((s) => stepLine(s, cooking)));
  if (cooking && atEnd) list.scrollTop = list.scrollHeight;
}
