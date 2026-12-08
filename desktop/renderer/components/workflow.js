(function (root) {
  const { h, icon, onArrows, pressMorph, morphCorners, selectShape, SHAPE, tooltip, button, iconButton, linkChip, popover, menu, statusBadge, countBadge, inlineTable, chatInput, card, avatar, STATUS_ROLES, animate } = root.M3;

  const count = (n, word) => `${n} ${n === 1 ? word : `${word}s`}`;

  const AGENT_STATUS = {
    working: { label: 'Working', dot: 'bg-success-icon', glow: true },
    idle: { label: 'Idle', dot: 'border-2 border-on-surface-variant' },
    closed: { label: 'Closed', dot: 'bg-fail-icon' },
  };

  function statusDot(status) {
    const { dot, glow } = AGENT_STATUS[status];
    return h('span', { class: 'relative flex size-2.5 shrink-0' },
      glow && h('span', { 'data-glow': '', class: `absolute inset-0 rounded-full opacity-60 animate-ping motion-reduce:animate-none ${dot}` }),
      h('span', { class: `relative box-border size-2.5 rounded-full ${dot}` }));
  }

  const backgroundLine = ({ agent, working_on, progress, from_message }, onLink) => h('div', { 'data-background': agent, class: 'flex flex-col' },
    h('div', { class: 'flex h-6 min-w-0 items-center gap-2 pl-8 pr-3 font-sans text-label-medium text-on-surface-variant' },
      h('span', { class: 'shrink-0 text-label-medium-emphasized text-on-surface', text: agent.split('/').pop() }),
      h('span', { class: 'min-w-0 flex-1 truncate', text: working_on }),
      from_message && linkChip({ kind: 'msg', ref: from_message, onClick: onLink })),
    progress != null && h('div', { role: 'progressbar', 'aria-valuenow': progress, 'aria-label': `${agent.split('/').pop()}: ${progress}%`, class: 'ml-14 mr-3 h-0.5 overflow-hidden rounded-full bg-outline-variant' },
      h('div', { class: 'h-full rounded-full bg-primary', style: { width: `${progress}%` } })));

  function agentRow({ name, doing, status = 'idle', children = [], tools = [], onClick, onDetail, onLink } = {}) {
    const { label } = AGENT_STATUS[status];
    const row = h('button', { type: 'button', onclick: onClick, 'data-status': status, 'aria-label': `${name}, ${label}${doing ? `, ${doing}` : ''}`,
      class: `state-layer m-0 flex h-7 min-w-0 flex-1 cursor-pointer select-none items-center gap-2 rounded-full border-0 bg-transparent px-3 text-left font-sans ${status === 'closed' ? 'text-on-surface-variant' : 'text-on-surface'}` },
    statusDot(status),
    h('span', { class: `shrink-0 truncate ${status === 'working' ? 'text-label-large-emphasized' : 'text-label-large'}`, text: name }),
    h('span', { class: 'ml-auto truncate pl-4 text-label-medium text-on-surface-variant', text: doing || label }));
    return h('div', { 'data-agent': name, class: 'flex shrink-0 flex-col' },
      h('div', { class: 'flex items-center gap-1' }, row, tools.map((t) => iconButton(t)), onDetail && iconButton({ icon: 'info', label: 'More detail', onClick: () => onDetail() })),
      ...children.map((c) => backgroundLine(c, onLink)));
  }

  function agentsChip({ agents = [], size, onSelect, onDetail, onLink } = {}) {
    const el = button({ label: count(agents.length, 'agent'), icon: 'groups', size });
    el.setAttribute('aria-haspopup', 'dialog');
    el.setAttribute('aria-expanded', 'false');
    let close = null;
    el.open = () => {
      const thenClose = (act) => act && ((...args) => { el.close(); act(...args); });
      const rowFor = (a) => {
        const detail = onDetail && (() => onDetail(a));
        return agentRow({ ...a, tools: (a.tools || []).map((t) => ({ ...t, onClick: thenClose(t.onClick) })), onClick: thenClose(() => onSelect?.(a)), onDetail: thenClose(detail), onLink: thenClose(onLink) });
      };
      const panel = h('div', { role: 'dialog', 'aria-label': 'Agents', class: 'box-border flex w-96 flex-col gap-0.5 rounded-large bg-surface-container-highest p-1 font-sans shadow-level-2' },
        h('div', { class: 'flex h-9 items-center gap-2 px-3 text-title-small-emphasized text-on-surface' }, icon('groups', { size: 18, cls: 'text-primary' }), 'Agents'), agents.map(rowFor));
      el.setAttribute('aria-expanded', 'true');
      close = popover(panel, el, { align: 'end', onClose: () => { close = null; el.setAttribute('aria-expanded', 'false'); } });
      panel.querySelector('button')?.focus();
    };
    el.close = () => close?.();
    el.addEventListener('click', () => (close ? el.close() : el.open()));
    return el;
  }

  const stageState = (stage, i, current) => (i === current ? 'current' : stage.you && stage.agent ? 'done' : 'next');
  const STAGE_DOT = {
    done: 'bg-success-container text-success-icon',
    current: 'bg-task text-on-task',
    next: 'border border-outline bg-surface-container-low text-on-surface-variant',
  };
  const stageDot = (i, state) => h('span', { class: `relative box-border flex size-5 shrink-0 items-center justify-center rounded-full text-label-small-emphasized ${STAGE_DOT[state]}` },
    state === 'done' ? icon('check', { size: 14 }) : String(i + 1));

  const SIGNER = { you: { label: 'You', glyph: 'person' }, agent: { label: 'Agent', glyph: 'smart_toy' } };
  function signMark(who, signed) {
    const { label, glyph } = SIGNER[who];
    const look = signed ? 'bg-success-container text-success-icon' : 'border border-outline-variant text-on-surface-variant';
    return h('span', { role: 'img', 'aria-label': `${label}: ${signed ? 'signed' : 'not signed yet'}`, title: typeof signed === 'string' ? signed : null, class: `box-border flex size-5 shrink-0 items-center justify-center rounded-full ${look}` },
      icon(signed ? 'check' : glyph, { size: 14 }));
  }
  const markPair = (a, b) => h('span', { class: 'flex shrink-0' }, ...[a, b].map((m) => h('span', { class: 'flex w-12 justify-center' }, m)));

  const STAGE_ROW = { done: 'bg-transparent text-on-surface', current: 'bg-primary-container text-label-large-emphasized text-on-primary-container', next: 'bg-transparent text-on-surface-variant opacity-70' };
  function stageList({ stages = [], current = 0, backReason, onSelect } = {}) {
    const rows = stages.map((stage, i) => {
      const state = stageState(stage, i, current), reached = onSelect && i <= current;
      return h('li', { 'aria-current': state === 'current' ? 'step' : null, 'data-state': state },
        h(reached ? 'button' : 'div', { type: reached ? 'button' : null, 'data-step': reached ? i : null, title: stage.title, onclick: reached ? () => onSelect(i) : null,
          class: `flex h-7 w-full items-center gap-3 rounded-full border-0 px-1 text-left font-sans text-label-large ${reached ? 'state-layer relative cursor-pointer' : ''} ${STAGE_ROW[state]}` },
          stageDot(i, state), h('span', { class: 'min-w-0 flex-1 truncate', text: stage.name }), markPair(signMark('you', stage.you), signMark('agent', stage.agent))),
        state === 'current' && backReason && h('div', { class: 'flex h-6 items-center gap-2 pl-9 text-label-medium text-warn-icon' }, icon('arrow_back', { size: 14 }), backReason));
    });
    return h('div', { class: 'flex flex-col gap-1 font-sans' },
      h('div', { 'aria-hidden': 'true', class: 'flex justify-end px-1 text-label-small text-on-surface-variant' }, markPair('You', 'Agent')),
      h('ol', { 'aria-label': 'Stages', class: 'relative isolate m-0 flex list-none flex-col gap-1 p-0' },
        h('span', { class: 'absolute bottom-3.5 left-3.5 top-3.5 -z-10 w-px bg-outline-variant' }), ...rows));
  }

  function stageStrip(stages, current) {
    return h('ol', { 'aria-label': 'Stages', class: 'm-0 flex list-none flex-wrap items-center gap-y-1 p-0' }, stages.map((stage, i) => {
      const state = stageState(stage, i, current);
      return h('li', { title: stage.name, 'aria-label': `Stage ${i + 1}, ${stage.name}`, 'aria-current': state === 'current' ? 'step' : null, class: 'flex items-center' },
        i > 0 && h('span', { class: 'h-px w-3 bg-outline-variant' }),
        state === 'current'
          ? h('span', { class: 'flex items-center gap-2 rounded-full border border-primary bg-primary-container py-0.5 pl-0.5 pr-3 text-label-large-emphasized text-primary' }, stageDot(i, state), stage.name)
          : stageDot(i, state));
    }));
  }

  const signBadge = (who, signed) => statusBadge({ role: signed ? 'success' : 'neutral', icon: signed ? 'check' : 'radio_button_unchecked',
    label: [h('span', { class: 'font-medium opacity-80', text: `${SIGNER[who].label}:` }), signed ? 'Signed' : 'Pending'] });
  const needLine = ({ label, done }) => h('li', { class: 'flex items-center gap-2 text-body-medium text-on-surface' },
    icon(done ? 'check_circle' : 'radio_button_unchecked', { size: 18, cls: done ? 'text-success-icon' : 'text-on-surface-variant' }), label);

  const fileChip = (ref, onFile) => linkChip({ kind: 'path', ref, onClick: onFile && (() => onFile(ref)) });
  const labelled = (label, text) => text && h('p', { class: 'm-0' }, h('span', { class: 'text-label-medium-emphasized text-on-surface', text: `${label}: ` }), text);
  function planStep({ title, files = [], detail, why, also }, i, onFile) {
    const more = h('div', { hidden: true, class: 'flex flex-col gap-1 pb-3 pl-14 pr-3 text-body-small text-on-surface-variant' },
      detail && h('p', { class: 'm-0', text: detail }), labelled('Why', why), labelled('Also changes', also));
    const arrow = icon('chevron_right', { size: 20, cls: 'text-on-surface-variant' });
    const head = h('button', { type: 'button', 'aria-expanded': 'false', class: 'state-layer flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-medium border-0 bg-transparent px-2 text-left font-sans text-label-large-emphasized text-on-surface',
      onclick: () => { more.hidden = !more.hidden; head.setAttribute('aria-expanded', String(!more.hidden)); arrow.textContent = more.hidden ? 'chevron_right' : 'expand_more'; } },
    arrow, h('span', { class: 'flex size-5 shrink-0 items-center justify-center rounded-full bg-surface-container-highest text-label-small text-on-surface-variant', text: String(i + 1) }),
    h('span', { class: 'min-w-0 flex-1', text: title }));
    return h('li', { 'data-plan-step': i + 1, class: 'flex flex-col rounded-medium bg-surface-container-highest' },
      h('div', { class: 'flex items-center gap-2 pr-3' }, head, h('span', { class: 'flex shrink-0 flex-wrap justify-end gap-1' }, files.map((f) => fileChip(f, onFile)))), more);
  }
  const planList = ({ rows = [], onFile } = {}) => h('ol', { 'aria-label': 'The plan\'s changes', class: 'm-0 flex list-none flex-col gap-2 p-0' }, rows.map((r, i) => planStep(r, i, onFile)));

  const WORK = {
    done: { glyph: 'check_circle', tint: 'text-success-icon', role: 'success', seg: 'bg-success-icon' },
    now: { glyph: 'radio_button_checked', tint: 'text-primary', role: 'info', seg: 'bg-primary' },
    next: { glyph: 'radio_button_unchecked', tint: 'text-outline', role: 'neutral', seg: 'bg-outline-variant' },
  };
  const workStep = ({ title, state, label, latest, who, why }) => h('li', { 'data-state': state, title: why || null, class: 'flex flex-col gap-0.5 rounded-medium bg-surface-container-highest px-3 py-2.5' },
    h('div', { class: 'flex items-center gap-2' }, icon(WORK[state].glyph, { size: 20, filled: state === 'done', cls: WORK[state].tint }),
      h('span', { class: 'min-w-0 flex-1 text-body-medium text-on-surface', text: title }),
      statusBadge({ role: WORK[state].role, label, icon: null, small: true }),
      who && avatar({ initials: who[0].toUpperCase(), agent: true, size: 24, label: who })),
    latest && h('span', { class: 'pl-7 text-body-small text-on-surface-variant', text: `— ${latest}` }));

  function stageCard({ stages = [], current = 0, meta, badge, note, history, lead, plan, work, needs = [], onApprove, onSendBack, onFile, blocked } = {}) {
    const stage = stages[current];
    const reason = chatInput({ placeholder: 'Reason', sendIcon: 'arrow_forward', onSend: (text) => onSendBack?.(text) });
    const body = h('div', { class: 'flex flex-col gap-4' },
      h('div', { class: 'flex items-center gap-3' }, stageStrip(stages, current),
        meta && h('span', { class: 'ml-auto shrink-0 text-label-medium text-on-surface-variant', text: meta })),
      h('div', { class: 'flex flex-col gap-1' },
        h('div', { class: 'flex flex-wrap items-center gap-2' },
          h('h3', { class: 'm-0 text-title-large-emphasized text-on-surface', text: stage.name }),
          badge && statusBadge({ role: work ? 'success' : 'neutral', label: badge, icon: null, small: true }),
          note && h('span', { class: 'text-label-medium text-on-surface-variant', text: note }),
          history && h('span', { 'data-history': '', class: 'inline-flex h-6 items-center gap-1 rounded-small bg-surface-container-highest px-2 text-label-medium text-on-surface-variant' }, icon('history', { size: 14 }), history),
          h('span', { 'data-stage-of': '', class: 'ml-auto text-body-medium text-on-surface-variant', text: `Stage ${current + 1} of ${stages.length}` })),
        lead && h('p', { class: 'm-0 text-body-small text-on-surface-variant', text: lead }),
        work && h('div', { 'aria-hidden': 'true', class: 'mt-1 flex gap-1' }, work.map((w) => h('span', { class: `h-1 w-12 rounded-full ${WORK[w.state].seg}` })))),
      plan ? planList({ rows: plan, onFile })
        : work ? h('ol', { 'aria-label': 'Work on the plan', class: 'm-0 flex list-none flex-col gap-2 p-0' }, work.map(workStep))
          : h('div', { class: 'flex flex-col gap-2' }, h('span', { class: 'text-label-large-emphasized text-on-surface-variant', text: 'Needed' }),
            h('ul', { class: 'm-0 flex list-none flex-col gap-1 p-0' }, needs.map(needLine))),
      h('div', { class: 'flex flex-wrap gap-2' }, signBadge('you', stage.you), signBadge('agent', stage.agent)),
      h('div', { class: 'flex flex-wrap gap-2' },
        [button({ label: 'Approve', icon: 'check', size: 32, disabled: !!blocked, onClick: () => onApprove?.() }),
          button({ label: 'Send back', icon: 'undo', variant: 'tonal', size: 32, disabled: !!blocked, onClick: () => { body.append(reason); reason.input.focus(); } })]
          .map((b) => (blocked ? tooltip(b, blocked) : b))));
    return card({ variant: 'filled-high', children: [body] });
  }

  function pathLine(path) {
    const p = path.replace(/\/+$/, ''), cut = p.lastIndexOf('/') + 1;
    return tooltip(h('span', { 'data-path': '', class: 'flex min-w-0 whitespace-nowrap text-body-large text-on-surface' },
      h('span', { class: 'truncate', text: p.slice(0, cut) }), h('span', { class: 'max-w-full shrink-0 truncate', text: p.slice(cut) })), path);
  }

  function taskCard({ id, title, path, agents = [], status, step, stepOf, current = false, onClick } = {}) {
    return card({ variant: 'filled-high', selected: current, onClick, children: [
      h('div', { class: 'flex items-center' }, h('span', { class: 'flex-1 font-mono text-label-medium text-primary', text: id }),
        current && h('span', { role: 'img', 'aria-label': 'Current task', class: 'size-2 rounded-full bg-task' })),
      title ? h('span', { class: 'text-pretty text-body-large text-on-surface', text: title }) : path && pathLine(path),
      step && h('div', { 'data-step': '', class: 'flex flex-wrap items-center gap-2' }, statusBadge({ role: 'neutral', label: step, icon: null, small: true }),
        stepOf && h('span', { class: 'text-label-medium text-on-surface-variant', text: stepOf })),
      h('div', { class: 'mt-2 flex items-center gap-2' },
        h('span', { class: 'flex -space-x-1.5' }, agents.map((a) => avatar({ initials: a, size: 24, agent: true }))),
        status && h('span', { class: 'ml-auto' }, statusBadge({ ...status, small: true, icon: null }))),
    ] });
  }

  function boardColumn({ title, cards = [] } = {}) {
    return h('section', { 'aria-label': title, class: 'box-border flex min-w-32 flex-1 flex-col gap-2 rounded-large bg-surface-container p-2 font-sans' },
      h('div', { class: 'flex min-h-8 items-start gap-2 py-1 pl-2 pr-1' },
        h('h3', { class: 'm-0 min-w-0 flex-1 text-pretty text-title-small-emphasized text-on-surface', text: title }),
        countBadge({ count: cards.length, role: 'neutral', label: count(cards.length, 'task') })),
      ...cards);
  }

  const BAR_LOOK = {
    plain: 'bg-transparent text-on-surface-variant',
    mode: 'w-24 justify-center bg-primary-container text-label-small-emphasized text-on-primary-container',
    link: 'bg-info-container text-on-info-container',
    errors: 'bg-fail-container text-label-small-emphasized text-on-fail-container',
  };
  const barItem = (name, label, kids, look, onClick) => h('button', { type: 'button', 'aria-label': label, 'data-item': name, onclick: () => onClick?.(name),
    class: `state-layer m-0 inline-flex h-5 max-w-md shrink-0 cursor-pointer select-none items-center gap-1 rounded-full border-0 px-2 font-sans text-label-small ${BAR_LOOK[look]}` },
  [kids].flat().map((k) => (typeof k === 'string' ? h('span', { class: 'min-w-0 truncate', title: k, text: k }) : k)));

  function statusBar({ mode, folder, step, branch, more = 0, board, session, week, errors, onClick } = {}) {
    const limits = [session != null && `Session ${session}%`, week != null && `Week ${week}%`].filter(Boolean).join(' | ');
    const item = (name, label, kids, look = 'plain') => barItem(name, label, kids, look, onClick);
    return h('footer', { class: 'flex h-6 items-center gap-1 bg-surface-container px-2' },
      mode && item('mode', `Mode: ${mode}`, mode, 'mode'),
      folder && item('folder', `Folder: ${folder}`, folder),
      step && item('step', `Current step: ${step}`, step),
      [branch || []].flat().map((b, i) => item(i ? `branch-${i}` : 'branch', `Branch: ${b}`, [icon('fork_right', { size: 14 }), h('span', { class: 'max-w-48 truncate', title: b, text: b })])),
      more > 0 && item('branches', `${more} branches: show them`, [icon('fork_right', { size: 14 }), `${more} branches`]),
      board && item('board', `Task board: ${board}`, [icon('view_kanban', { size: 14 }), board], 'link'),
      h('span', { class: 'flex-1' }),
      limits && item('limits', `Limits used: ${limits}`, limits),
      errors > 0 && item('errors', count(errors, 'error'), [icon('cancel', { size: 14, filled: true, cls: 'text-fail-icon' }), count(errors, 'error')], 'errors'));
  }

  function searchField({ placeholder = 'Search', value = '', matchCase = false, wholeWord = false, regex = false, onChange } = {}) {
    const input = h('input', { type: 'text', value, placeholder, 'aria-label': placeholder, spellcheck: 'false',
      class: 'm-0 min-w-0 flex-1 border-0 bg-transparent p-0 font-mono text-code text-on-surface outline-none placeholder:font-sans placeholder:text-on-surface-variant' });
    const options = { matchCase, wholeWord, regex };
    const report = () => onChange?.({ text: input.value, ...options });
    const toggle = (key, glyph, label) => iconButton({ icon: glyph, label, variant: 'quiet', toggle: true, selected: options[key], onClick: () => { options[key] = !options[key]; report(); } });
    input.addEventListener('input', report);
    const el = h('div', { role: 'search', class: 'flex h-8 items-center gap-1 rounded-full bg-surface-container-high pl-3 pr-1 font-sans outline-primary transition duration-150 ease-effects-fast focus-within:outline-2' },
      icon('search', { size: 18, cls: 'text-on-surface-variant' }), input,
      toggle('matchCase', 'match_case', 'Match case'), toggle('wholeWord', 'match_word', 'Whole word'), toggle('regex', 'regular_expression', 'Regular expression'));
    el.input = input;
    return el;
  }

  const cardHead = ({ icon: glyph, title, trailing }) => h('div', { class: 'flex items-center gap-2' },
    icon(glyph, { size: 20, cls: 'text-on-surface-variant' }), h('h3', { class: 'm-0 flex-1 text-title-medium-emphasized text-on-surface', text: title }), trailing);
  const mono = (text, cls = '') => h('span', { class: `font-mono text-code ${cls}`, text });

  const CHOICE = {
    yes: { glyph: 'check', on: 'aria-pressed:bg-success-container aria-pressed:text-success-icon' },
    no: { glyph: 'close', on: 'aria-pressed:bg-fail-container aria-pressed:text-fail-icon' },
  };
  function choiceButton(kind, label, onClick) {
    const { glyph, on } = CHOICE[kind];
    const el = h('button', { type: 'button', 'aria-label': label, 'aria-pressed': 'false', onclick: onClick,
      class: `state-layer m-0 inline-flex size-7 shrink-0 cursor-pointer items-center justify-center ${SHAPE.rest} border-0 bg-transparent text-on-surface-variant ${on}` },
    icon(glyph, { size: 18 }));
    tooltip(el, label);
    return pressMorph(el);
  }

  function approvalCard({ title = 'Approve plan', steps = [], actions = [], onSend } = {}) {
    const decisions = steps.map(() => null);
    const rows = steps.map((step, i) => {
      const pick = (value) => {
        decisions[i] = decisions[i] === value ? null : value;
        morphCorners([yes, no], () => [[yes, true], [no, false]].forEach(([b, v]) => { b.setAttribute('aria-pressed', String(decisions[i] === v)); selectShape(b, decisions[i] === v); }));
      };
      const yes = choiceButton('yes', `Approve: ${step}`, () => pick(true));
      const no = choiceButton('no', `Reject: ${step}`, () => pick(false));
      return h('li', { class: 'flex h-9 items-center gap-1 pl-4 text-body-large text-on-surface' }, h('span', { class: 'min-w-0 flex-1', text: step }), yes, no);
    });
    return card({ variant: 'filled-high', children: [h('div', { class: 'flex flex-col gap-2' },
      cardHead({ icon: 'checklist', title }),
      h('ol', { class: 'm-0 flex list-none flex-col p-0' }, rows),
      h('div', { class: 'flex justify-end gap-2' }, ...actions, button({ label: 'Send', icon: 'send', size: 32, onClick: () => onSend?.([...decisions]) })))] });
  }

  function deviationCard({ title = 'Deviation', findings = [], details = [], paused = true, onAccept, onReject } = {}) {
    return card({ variant: 'filled-high', children: [h('div', { class: 'flex flex-col gap-2' },
      cardHead({ icon: 'warning', title, trailing: paused && statusBadge({ role: 'warn', label: 'Paused', icon: null, small: true }) }),
      inlineTable({ columns: ['Kind', 'What', 'File'], alignEnd: [2], rows: findings.map((f) => [f.kind, f.what, mono(f.file, 'text-on-primary-container')]) }),
      ...details,
      h('div', { class: 'flex justify-end gap-2' },
        button({ label: 'Reject', variant: 'quiet', size: 32, onClick: () => onReject?.() }),
        button({ label: 'Accept', icon: 'check', variant: 'tonal', size: 32, onClick: () => onAccept?.() })))] });
  }

  const languageChip = (language) => statusBadge({ role: 'neutral', label: language, icon: null, small: true });

  function ruleRow({ rule, language, maps } = {}) {
    return h('div', { class: 'flex h-10 items-center gap-4 border-b border-outline-variant px-3 font-sans text-body-medium text-on-surface' },
      tooltip(h('span', { class: 'min-w-0 flex-1 truncate', text: rule }), rule),
      h('span', { class: 'w-32 shrink-0' }, languageChip(language)),
      h('span', { class: 'w-56 shrink-0 truncate' }, mono(maps)));
  }

  function ruleProposalCard({ rule, scope, language, maps, onApprove, onReject } = {}) {
    const dot = () => h('span', { 'aria-hidden': 'true', class: 'text-on-surface-variant', text: '·' });
    return card({ variant: 'elevated', children: [h('div', { class: 'flex flex-col gap-3' },
      h('h3', { class: 'm-0 text-label-large-emphasized text-primary', text: 'New rule from chat' }),
      h('div', { class: 'flex flex-wrap items-center gap-2 text-body-medium text-on-surface' }, rule, scope && dot(), scope && languageChip(scope), dot(), languageChip(language),
        h('span', { class: 'min-w-0 break-words' }, h('span', { 'aria-hidden': 'true', class: 'mr-2 text-on-surface-variant', text: '·' }), mono(maps))),
      h('div', { class: 'flex gap-2' },
        button({ label: 'Approve', onClick: () => onApprove?.() }),
        button({ label: 'Reject', variant: 'quiet', onClick: () => onReject?.() })))] });
  }

  function pickOne(el, buttons, selected, onChange) {
    const set = (b) => {
      for (const x of buttons) {
        x.setAttribute('role', 'radio');
        x.setAttribute('aria-checked', String(x === b));
        x.tabIndex = x === b ? 0 : -1;
      }
    };
    const choose = (b) => { morphCorners(buttons, () => set(b)); onChange(b.dataset.id); };
    for (const b of buttons) b.addEventListener('click', () => choose(b));
    set(buttons.find((b) => b.dataset.id === selected));
    onArrows(el, buttons, choose);
    return el;
  }

  function segmented({ options, selected, label, onChange }) {
    const buttons = options.map((o) => pressMorph(h('button', { type: 'button', 'data-id': o.id,
      class: `group state-layer m-0 inline-flex h-7 cursor-pointer items-center gap-1 ${SHAPE.rest} border-0 bg-transparent px-3 font-sans text-label-large text-on-surface aria-checked:bg-primary-container aria-checked:text-on-primary-container` },
    icon('check', { size: 16, cls: 'hidden group-aria-checked:inline-block' }), o.label)));
    return pickOne(h('div', { role: 'radiogroup', 'aria-label': label, class: 'button-group inline-flex self-start gap-0.5 rounded-full border border-outline-variant p-0.5' }, buttons), buttons, selected, onChange);
  }

  function connectedGroup({ options, selected, label, onChange }) {
    const buttons = options.map((o) => {
      const b = button({ label: o.label, variant: 'tonal', size: 32 });
      b.dataset.id = o.id;
      b.classList.add('group');
      b.prepend(icon('check', { size: 18, cls: 'hidden group-aria-checked:inline-block' }));
      return b;
    });
    return pickOne(h('div', { role: 'radiogroup', 'aria-label': label, class: 'button-group halves inline-flex self-start gap-0.5' }, buttons), buttons, selected, onChange);
  }

  function assigneePicker(names, onPick) {
    let current = names[0];
    const el = h('button', { type: 'button', 'aria-haspopup': 'menu',
      class: `state-layer m-0 inline-flex h-8 cursor-pointer items-center gap-2 ${SHAPE.rest} border-0 bg-surface-container-highest pl-1 pr-2 font-sans text-label-large text-on-surface` });
    const show = () => {
      el.setAttribute('aria-label', `Assignee: ${current}`);
      el.replaceChildren(avatar({ initials: current[0], size: 24, agent: true }), current, icon('expand_more', { size: 18 }));
    };
    const pick = (name) => { current = name; show(); onPick(name); };
    el.addEventListener('click', () => menu({ label: 'Assignee', items: names.map((n) => ({ label: n, selected: n === current, onClick: () => pick(n) })) }).open(el));
    show();
    return pressMorph(el);
  }

  const REVIEW_CHOICES = [{ id: 'assign', label: 'Assign' }, { id: 'resolve', label: 'Resolve' }, { id: 'close', label: 'Close' }];
  const labelOf = (id) => REVIEW_CHOICES.find((c) => c.id === id).label;

  function reviewComposer({ choice, assignees, onConfirm, onCancel }) {
    let assignee = assignees[0] ?? null;
    const fix = h('textarea', { rows: '2', placeholder: 'How to fix (optional)', 'aria-label': 'How to fix (optional)',
      class: 'm-0 box-border min-h-16 w-full resize-y rounded-medium border-0 bg-surface-container-high p-3 font-sans text-body-medium text-on-surface outline-primary placeholder:text-on-surface-variant focus:outline-2' });
    const picker = assignees.length > 0 && assigneePicker(assignees, (name) => { assignee = name; });
    const confirm = button({ label: labelOf(choice), variant: 'tonal',
      onClick: () => onConfirm({ action: choice, comment: fix.value.trim(), assignee: choice === 'assign' ? assignee : null }) });
    const pick = (id) => {
      choice = id;
      confirm.setLabel(labelOf(id));
      if (picker) picker.classList.toggle('invisible', id !== 'assign');
    };
    const el = h('div', { class: 'flex flex-col gap-3', onkeydown: (e) => { if (e.key === 'Escape') onCancel(); } },
      segmented({ options: REVIEW_CHOICES, selected: choice, label: 'What to do', onChange: pick }), fix,
      h('div', { class: 'flex items-center gap-2' }, picker, h('span', { class: 'flex-1' }), button({ label: 'Cancel', variant: 'quiet', onClick: onCancel }), confirm));
    pick(choice);
    return el;
  }

  function commentShell({ author, icon: glyph, badge, line, text, blocking = false }, actions) {
    return h('article', { 'aria-label': `Comment by ${author}`,
      class: `box-border flex flex-col gap-2 rounded-large border border-outline-variant bg-surface-container-low p-3 font-sans ${blocking ? 'border-l-4 border-l-fail-icon' : ''}` },
    h('div', { class: 'flex items-center gap-2' },
      h('span', { class: 'inline-flex h-6 items-center gap-1 rounded-full bg-surface-container-highest px-2 text-label-medium text-on-surface' }, icon(glyph, { size: 14, cls: 'text-primary' }), author),
      badge,
      line != null && h('span', { class: 'ml-auto font-mono text-label-small text-on-surface-variant', text: `line ${line}` })),
    h('p', { class: 'm-0 text-body-medium text-on-surface', text }), actions);
  }

  function reviewComment({ author = 'Code review', icon: glyph = 'smart_toy', severity = 'Blocking', text = '', line, assignees = [], onAction } = {}) {
    const act = (action, comment = '', assignee = null) => onAction?.({ action, comment, assignee });
    const actions = h('div', { class: 'flex flex-wrap gap-1' }, ['Resolve', 'Close', 'Cancel', 'Assign', 'Reply'].map((label) => {
      const id = label.toLowerCase();
      const opensComposer = REVIEW_CHOICES.some((c) => c.id === id);
      return button({ label, variant: 'quiet', onClick: (e) => (opensComposer ? openComposer(id, e.currentTarget) : act(id)) });
    }));
    let composer = null, opener = null;
    const closeComposer = () => {
      composer.replaceWith(actions);
      composer = null;
      opener.focus();
    };
    function openComposer(choice, from) {
      opener = from;
      composer = reviewComposer({ choice, assignees, onCancel: closeComposer,
        onConfirm: ({ action, comment, assignee }) => { closeComposer(); act(action, comment, assignee); } });
      actions.replaceWith(composer);
      composer.querySelector('textarea').focus();
    }
    return commentShell({ author, icon: glyph, line, text, blocking: true, badge: statusBadge({ role: 'fail', label: severity, icon: null, small: true }) }, actions);
  }

  function infoComment({ author = 'Reviewer', icon: glyph = 'info', text = '', line, onDelete } = {}) {
    return commentShell({ author, icon: glyph, line, text, badge: statusBadge({ role: 'info', label: 'Info', icon: null, small: true }) },
      h('div', {}, button({ label: 'Delete', icon: 'delete', variant: 'quiet', onClick: () => onDelete?.() })));
  }

  function dockCard({ kind, title, meta, body, actions = [], folded = false, onFold } = {}) {
    const bd = h('div', { class: 'mt-1.5 text-body-medium text-on-surface', hidden: folded }, body);
    const fold = iconButton({ icon: 'expand_more', label: folded ? 'Unfold' : 'Fold', onClick: () => setFolded(!bd.hidden) });
    const turn = (on) => animate(fold.firstChild, { transform: on ? 'rotate(180deg)' : 'rotate(0deg)' }, 'standard-spatial-fast');
    const setFolded = (on) => { bd.hidden = on; fold.setAttribute('aria-expanded', String(!on)); fold.set({ label: on ? 'Unfold' : 'Fold' }); turn(on); onFold?.(on); };
    fold.setAttribute('aria-expanded', String(!folded));
    if (folded) fold.firstChild.style.transform = 'rotate(180deg)';
    const el = h('section', { 'aria-label': `${kind}: ${typeof title === 'string' ? title : ''}`, 'data-dock-card': '', class: 'box-border flex flex-col rounded-t-large-increased rounded-b-small bg-surface-container px-4 py-3 font-sans' },
      h('div', { class: 'flex min-w-0 items-center gap-2' },
        kind && h('span', { class: 'shrink-0 rounded-small bg-primary-container px-2 text-label-small-emphasized text-on-primary-container', text: kind }),
        h('h3', { class: 'm-0 min-w-0 truncate text-title-small-emphasized text-on-surface' }, title),
        h('span', { class: 'ml-auto flex shrink-0 items-center gap-2 text-label-medium text-on-surface-variant' }, meta, fold)),
      bd, actions.length > 0 && h('div', { class: 'mt-2.5 flex items-center gap-2' }, actions));
    el.setFolded = setFolded;
    return el;
  }

  const STEP = {
    done: { glyph: 'check', status: 'done', dot: 'bg-success-container text-success-icon', line: 'after:bg-success-container' },
    now: { glyph: 'terminal', status: 'running', dot: 'bg-primary text-on-primary', line: 'after:bg-outline-variant' },
    off: { status: 'not started', dot: 'border border-dashed border-outline-variant text-outline', line: 'after:bg-outline-variant' },
  };
  function stepRow({ name, state = 'off', status, onOpen, app = false, n } = {}) {
    const look = STEP[state], opens = !!onOpen && state !== 'off' && !app;
    const glyph = app ? 'cloud_upload' : look.glyph;
    const el = h(opens ? 'button' : 'div', { type: opens ? 'button' : null, 'data-step-state': state, onclick: opens ? () => onOpen() : null,
      class: `relative m-0 flex w-full items-center gap-2.5 rounded-medium border-0 px-2 py-0.5 text-left font-sans ${opens ? 'state-layer cursor-pointer' : ''} ${state === 'now' ? 'bg-primary/12' : 'bg-transparent'}` },
    h('span', { class: `relative z-10 box-border flex size-5.5 shrink-0 items-center justify-center rounded-full text-label-small-emphasized ${look.dot}` }, glyph ? icon(glyph, { size: 14 }) : String(n ?? '')),
    h('span', { class: `min-w-0 flex-1 truncate text-label-large ${state === 'now' ? 'text-label-large-emphasized text-primary' : state === 'off' ? 'text-outline' : 'text-on-surface'}`, text: name }),
    h('span', { class: 'shrink-0 text-label-small text-on-surface-variant', text: status ?? (app ? 'by the app' : look.status) }));
    tooltip(el, app ? 'Done by the app: no terminal' : state === 'off' ? 'Not started: no terminal yet' : 'Open its Claude Code session');
    return opens ? pressMorph(el, 20) : el;
  }

  const stepRail = ({ steps = [] } = {}) => h('div', { role: 'list', 'aria-label': 'Steps', class: 'flex flex-col' }, steps.map((s, i) =>
    h('div', { role: 'listitem', 'aria-current': s.state === 'now' ? 'step' : null,
      class: `relative after:absolute after:left-4.5 after:top-6 after:h-2.5 after:w-0.5 last:after:hidden ${STEP[s.state || 'off'].line}` }, stepRow({ n: i + 1, ...s }))));

  const runningGlyph = (words) => (/waiting for (the )?(user|you)/i.test(words || '') ? 'hourglass_top' : 'clock_loader_40');

  function decisionRow({ name, tag, tagRole = 'success', meta, now = false, onOpen } = {}) {
    const el = h(onOpen ? 'button' : 'div', { type: onOpen ? 'button' : null, 'data-decision': '', onclick: onOpen ? () => onOpen() : null,
      class: `m-0 box-border flex w-full flex-col gap-0.5 rounded-medium border-0 px-2.5 py-2 text-left font-sans ${onOpen ? 'state-layer cursor-pointer' : ''} ${now ? 'bg-primary/15' : 'bg-surface-container'}` },
    h('span', { class: 'flex min-w-0 items-center gap-2 text-label-large text-on-surface' },
      icon(now ? runningGlyph(tag) : 'check_circle', { size: 18, cls: now ? 'text-primary' : 'text-success-icon' }),
      h('span', { class: 'min-w-0 flex-1 truncate', text: name }),
      tag && statusBadge({ role: tagRole, label: tag, icon: null, small: true })),
    meta && h('span', { class: 'pl-6.5 text-label-medium text-on-surface-variant', text: meta }));
    return onOpen ? pressMorph(el, 20) : el;
  }

  function segmentBar({ total = 0, done = 0, now, label } = {}) {
    const words = [now != null && `Step ${now + 1} of ${total}`, label].filter(Boolean).join(' · ');
    const stripes = () => h('span', { class: 'absolute inset-y-0 -left-2 flex gap-0.5 -skew-x-45' }, Array.from({ length: 10 }, () => h('span', { class: 'w-0.5 shrink-0 bg-primary' })));
    const seg = (i) => (i === now
      ? h('span', { 'data-seg': 'now', class: 'relative h-1.5 flex-1 overflow-hidden rounded-full ring-1 ring-inset ring-primary' }, stripes())
      : h('span', { 'data-seg': i < done ? 'done' : 'off', class: `h-1.5 flex-1 rounded-full ${i < done ? 'bg-primary' : 'bg-surface-container-highest'}` }));
    return h('div', { role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': total, 'aria-valuenow': done, 'aria-label': words || `${done} of ${total} steps done`,
      class: 'flex min-w-0 items-center gap-2 font-sans text-label-medium text-on-surface-variant' },
    h('span', { 'aria-hidden': 'true', class: 'flex w-24 shrink-0 gap-0.75' }, Array.from({ length: total }, (_, i) => seg(i))),
    words && h('span', { class: 'truncate', text: words }));
  }

  const ago = (at) => {
    const m = Math.round((Date.now() - at) / 60000);
    if (m < 1) return 'now';
    if (m < 60) return `${m}m`;
    if (m < 1440) return `${Math.round(m / 60)}h`;
    return m < 2880 ? 'Yesterday' : new Date(at).toLocaleDateString([], { day: 'numeric', month: 'short' });
  };

  function noticeCard({ icon: glyph = 'notifications', title, text, at, buttons = [], onButton, onClick, onClose, closeLabel = 'Dismiss', count = 1, expanded, onExpand, full, shape = 'rounded-large' }) {
    const close = onClose && iconButton({ icon: 'close', label: closeLabel, onClick: () => onClose() });
    if (close) close.classList.add('opacity-0', 'group-hover/card:opacity-100', 'group-focus-within/card:opacity-100');
    const corner = (count > 1 || close) && h('span', { class: 'absolute right-2 top-2 flex items-center gap-0.5' },
      count > 1 && countBadge({ count, role: 'secondary', label: `${count} notifications` }),
      count > 1 && onExpand && iconButton({ icon: expanded ? 'expand_less' : 'expand_more', label: expanded ? 'Fold them' : 'Show each of them', onClick: () => onExpand() }), close);
    return h('div', { class: `group/card relative flex gap-3 bg-surface-container-high px-4 py-3 font-sans ${shape}` },
      h('span', { class: 'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-primary text-on-primary' }, icon(glyph, { size: 14 })),
      h('div', { class: 'flex min-w-0 flex-1 flex-col gap-0.5' },
        h('button', { type: 'button', onclick: onClick, class: 'm-0 flex min-w-0 cursor-pointer flex-col gap-0.5 border-0 bg-transparent p-0 pr-16 text-left font-sans' },
          h('span', { class: 'flex min-w-0 items-center gap-1' }, h('span', { class: 'min-w-0 truncate text-label-large text-on-surface', text: title }),
            at && h('span', { class: 'shrink-0 text-label-small text-on-surface-variant', title: new Date(at).toLocaleString(), text: `· ${ago(at)}` })),
          text && h('span', { class: `text-body-medium text-on-surface-variant ${full ? 'line-clamp-6' : 'line-clamp-2'}`, text })),
        buttons.length > 0 && h('div', { class: '-ml-3 flex gap-1 pt-1' }, buttons.slice(0, 2).map((label, i) => button({ label, variant: 'text', size: 28, onClick: () => onButton?.(i) })))),
      corner);
  }

  const GROUP_SHOWN = 5;
  const shapeAt = (i, n) => (n === 1 ? 'rounded-large' : i === 0 ? 'rounded-t-large rounded-b-extra-small' : i === n - 1 ? 'rounded-b-large rounded-t-extra-small' : 'rounded-extra-small');

  function noticeList({ items = [], onClear, onSettings } = {}) {
    const open = new Set(), all = new Set();
    const body = h('div', { class: 'flex min-h-0 flex-col gap-2 overflow-y-auto', tabindex: '-1' }), wraps = new Map();
    const repaint = (key) => { paint(); (wraps.get(key)?.querySelector('[aria-label="Fold them"], [aria-label="Show each of them"]') || body).focus({ preventScroll: true }); };
    const groupEl = ([key, list]) => {
      const opened = open.has(key), shown = opened ? list.slice(0, all.has(key) ? list.length : GROUP_SHOWN) : list.slice(0, 1);
      const cards = shown.map((it, i) => noticeCard({ ...it, full: opened, shape: shapeAt(i, shown.length),
        ...(i === 0 && { count: list.length, expanded: opened, onExpand: () => { if (opened) open.delete(key); else open.add(key); repaint(key); } }),
        ...(i === 0 && !opened && list.length > 1 && { closeLabel: `Dismiss these ${list.length}`, onClose: () => list.forEach((x) => x.onClose?.()) }) }));
      const rest = opened && list.length > shown.length && button({ label: `Show all ${list.length}`, variant: 'text', size: 28, onClick: () => { all.add(key); repaint(key); } });
      wraps.set(key, h('div', { class: 'flex flex-col gap-0.5' }, cards, rest));
      return wraps.get(key);
    };
    const groups = () => [...items.reduce((m, it) => m.set(it.source || it.title, [...(m.get(it.source || it.title) || []), it]), new Map())];
    const empty = h('div', { class: 'flex flex-col items-center gap-2 p-8 text-on-surface-variant' }, icon('notifications_off', { size: 32 }), h('span', { class: 'text-body-medium', text: 'No notifications' }));
    const paint = () => body.replaceChildren(...(items.length ? groups().map(groupEl) : [empty]));
    paint();
    const clear = items.length > 0 && onClear && button({ label: 'Clear all', variant: 'tonal', size: 32, onClick: () => onClear() });
    if (clear) clear.classList.add('self-center');
    return h('div', { role: 'region', 'aria-label': 'Notifications', style: { maxHeight: '70vh' }, class: 'box-border flex w-90 flex-col gap-2 rounded-extra-large bg-surface-container p-2 font-sans shadow-level-3' },
      h('div', { class: 'flex min-h-10 items-center pl-3' }, h('h3', { class: 'm-0 flex-1 text-title-small text-on-surface', text: 'Notifications' }),
        onSettings && tooltip(iconButton({ icon: 'settings', label: 'Notification settings', onClick: () => onSettings() }), 'Notification settings')),
      body, clear);
  }

  Object.assign(root.M3, { agentRow, agentsChip, stageList, stageCard, planList,taskCard, boardColumn, statusBar, barItem, searchField, approvalCard, deviationCard, ruleRow, ruleProposalCard, reviewComment, infoComment, segmented, connectedGroup, dockCard, stepRow, stepRail, decisionRow, segmentBar, noticeCard, noticeList, runningGlyph });
})(window);
