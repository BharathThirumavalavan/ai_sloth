'use strict';

const TASK_KINDS = [['feature', 'Feature', 'add_circle'], ['bug', 'Bug', 'bug_report'], ['research', 'Research', 'travel_explore']];
const TASK_SIZES = [['breeze', 'Breeze', 'air', 'One session writes the case, a one-line plan and the change together. Then Test, Review and Publish.'],
  ['journey', 'Journey', 'sailing', 'One session per step, one diff.'], ['odyssey', 'Odyssey', 'explore', 'Every step, with slices.']];
const STEP_MODELS = [['opus', 'Opus'], ['sonnet', 'Sonnet'], ['haiku', 'Haiku']];
const STEP_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'].map((e) => [e, e === 'xhigh' ? 'Extra high' : capital(e)]);
const START = {};

function offerStart() {
  const r = S.stepsList;
  if (!r || r.issue !== S.st?.issue || r.flow !== 'chat' || r.steps.length || S.startOffered === r.issue) return;
  S.startOffered = r.issue;
  Tabs.open({ kind: 'start', key: 'start' });
}

async function pickStart(key, value) {
  Object.assign(START, { [key]: value, steps: null, removed: new Set(), models: {}, efforts: {} });
  paintStartBody();
  if (!START.flow || !START.size) return;
  const { flow, size } = START, r = await bridgeGot('steps_list', { flow, size });
  if (START.flow !== flow || START.size !== size) return;
  START.steps = r?.steps || null;
  paintStartBody();
}

function advancedTable() {
  const row = (s, i) => {
    const gone = START.removed.has(s.index), app = !s.model;
    const toggle = () => { START.removed[gone ? 'delete' : 'add'](s.index); paintStartBody(); };
    return [h('span', { class: gone ? 'text-outline line-through' : '', text: s.name }),
      app ? h('span', { class: 'text-on-surface-variant', text: 'Done by the app' })
        : M3.dropdown({ label: `Model for ${s.name}`, options: STEP_MODELS, value: START.models[s.index] || STEP_MODELS.find(([v]) => String(s.model).includes(v))?.[0], disabled: gone,
          onChange: (v) => { START.models[s.index] = v; } }),
      app ? '' : M3.dropdown({ label: `Effort for ${s.name}`, options: STEP_EFFORTS, value: START.efforts[s.index] || s.effort, disabled: gone,
        onChange: (v) => { START.efforts[s.index] = v; } }),
      app || i === 0 ? '' : M3.button({ label: gone ? 'Put back' : 'Remove', variant: 'text', size: 28, onClick: toggle })];
  };
  return M3.inlineTable({ columns: ['Step', 'Model', 'Effort', ''], alignEnd: [3], rows: START.steps.map(row) });
}

const toggleAdvanced = () => { START.advanced = !START.advanced; paintStartBody(); };

function paintStartBody() {
  const body = $('#start-body');
  if (!body) return;
  const { flow, size, steps } = START, ready = flow && size;
  const kept = steps?.filter((s) => !START.removed.has(s.index)) || [];
  const label = ready ? 'Start' : !flow && !size ? 'Pick a kind and a size' : !flow ? 'Pick a kind' : 'Pick a size';
  body.replaceChildren(
    h('h2', { class: 'm-0 text-title-medium-emphasized text-on-surface', text: 'What kind is it?' }),
    h('div', { class: 'flex flex-wrap gap-2', role: 'group', 'aria-label': 'Kind' }, TASK_KINDS.map(([id, name]) => withId(M3.filterChip({ label: name, size: 'medium', selected: flow === id,
      onChange: (on) => pickStart('flow', on ? id : null) }), null, { 'data-kind': id }))),
    h('h2', { class: 'm-0 text-title-medium-emphasized text-on-surface', text: 'How big is it?' }),
    h('div', { class: 'grid grid-cols-3 gap-3', role: 'group', 'aria-label': 'Size' }, TASK_SIZES.map(([id, name, glyph, how]) => withId(M3.card({ variant: 'outlined', selected: size === id,
      onClick: () => pickStart('size', size === id ? null : id), children: [h('div', { class: 'flex flex-col gap-1' }, M3.icon(glyph, { size: 24, cls: 'text-primary' }),
        h('span', { class: 'text-title-small-emphasized text-on-surface', text: name }), h('span', { class: 'text-body-small text-on-surface-variant', text: how }))] }), null, { 'data-size': id }))),
    !ready || !steps ? '' : h('div', { class: 'flex flex-col gap-2' },
      h('span', { class: 'text-label-large-emphasized text-on-surface', text: 'Steps this will run' }),
      h('div', { class: 'flex flex-wrap items-center gap-1' }, kept.flatMap((s, i) => [i > 0 && M3.icon('arrow_forward', { size: 16, cls: 'text-outline' }),
        M3.statusBadge({ role: 'neutral', label: s.name, icon: null })])),
      withId(M3.button({ label: 'Advanced: models and steps for this task', variant: 'text', icon: START.advanced ? 'expand_less' : 'expand_more',
        onClick: toggleAdvanced }), 'start-advanced', { class: 'self-start', 'aria-expanded': String(START.advanced) }),
      START.advanced && advancedTable()),
    h('div', {}, withId(M3.button({ label, icon: ready ? 'play_arrow' : null, disabled: !ready, onClick: startFlow }), 'start-go')));
}

async function startFlow() {
  const { flow, size, steps } = START;
  const r = await api.call('step_flow', { flow, size });
  if (!r?.ok) return status(`Not started: ${r?.status || r?.error || 'no answer'}`, 'bad');
  const kept = ([i]) => !START.removed.has(Number(i));
  const edits = [...Object.entries(START.models).filter(kept).map(([index, model]) => ({ action: 'model', index: Number(index), model })),
    ...Object.entries(START.efforts).filter(kept).map(([index, effort]) => ({ action: 'effort', index: Number(index), effort })),
    ...[...START.removed].sort((a, b) => b - a).map((index) => ({ action: 'remove', index, step: steps.find((s) => s.index === index)?.id }))];
  for (const e of edits) {
    const done = await api.call('step_edit', e);
    if (!done?.ok) { status(`Started, but the step change was not made: ${done?.status || done?.error || 'no answer'}`, 'bad'); break; }
  }
  if (!edits.length) status(r.status, 'ok');
  const g = Layout.groupOf(S.layout, 'start');
  if (g) Tabs.close('start', g.id);
  return refreshState(true);
}

function paintStart(host) {
  Object.assign(START, { flow: null, size: null, steps: null, advanced: false, removed: new Set(), models: {}, efforts: {} });
  host.replaceChildren(h('div', { class: 'min-h-0 flex-1 overflow-y-auto bg-surface', 'data-task-area': '' }, h('div', { class: 'flex max-w-3xl flex-col gap-5 p-6 font-sans' },
    h('div', { class: 'flex items-center gap-3' }, M3.icon('view_kanban', { size: 24, cls: 'text-task' }),
      h('div', { class: 'flex min-w-0 flex-col' }, h('h1', { class: 'm-0 text-title-large-emphasized text-on-surface', text: S.st?.task || S.st?.name || '' }),
        h('span', { class: 'text-body-small text-on-surface-variant', text: S.st?.name || '' }))),
    h('div', { id: 'start-body', class: 'flex flex-col gap-4' }))));
  paintStartBody();
}

Tabs.register('start', { view: 'start', glyph: 'view_kanban', name: () => S.st?.name || 'Start', title: () => 'Start the task: pick its kind and size',
  icon: () => M3.icon('view_kanban', { size: 16, cls: 'text-task' }), paint: (t, { host }) => paintStart(host) });
