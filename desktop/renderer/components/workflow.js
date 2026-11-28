// ai_sloth's own parts: agents, stages, the task board, the status bar, search, plan approval and lint rules.
(function (root) {
  const { h, icon, onArrows, pressMorph, tooltip, button, iconButton, linkChip, popover, menu, statusBadge, countBadge, inlineTable, chatInput, card, avatar } = root.M3;

  // count(n, word): "1 agent", "3 agents".
  const count = (n, word) => `${n} ${n === 1 ? word : `${word}s`}`;

  const AGENT_STATUS = {
    working: { label: 'Working', dot: 'bg-success-icon', glow: true },
    idle: { label: 'Idle', dot: 'border-2 border-on-surface-variant' },
    closed: { label: 'Closed', dot: 'bg-fail-icon' },
  };

  // statusDot(status): a 10px dot. A working agent's dot has a glow that blinks, still when reduced motion is asked for.
  function statusDot(status) {
    const { dot, glow } = AGENT_STATUS[status];
    return h('span', { class: 'relative flex size-2.5 shrink-0' },
      glow && h('span', { 'data-glow': '', class: `absolute inset-0 rounded-full opacity-60 animate-ping motion-reduce:animate-none ${dot}` }),
      h('span', { class: `relative box-border size-2.5 rounded-full ${dot}` }));
  }

  // backgroundLine({ agent, working_on, progress, from_message }, onLink): one background agent under its parent's row:
  // its short name, what it works on, how far it is and a link to the message that started it.
  const backgroundLine = ({ agent, working_on, progress, from_message }, onLink) => h('div', { 'data-background': agent,
    class: 'flex h-6 min-w-0 items-center gap-2 pl-8 pr-3 font-sans text-label-medium text-on-surface-variant' },
  icon('subdirectory_arrow_right', { size: 14 }),
  h('span', { class: 'shrink-0 text-label-medium-emphasized text-on-surface', text: agent.split('/').pop() }),
  h('span', { class: 'min-w-0 flex-1 truncate', text: working_on }),
  progress != null && h('span', { class: 'shrink-0', text: `${progress}%` }),
  from_message && linkChip({ kind: 'msg', ref: from_message, onClick: onLink }));

  // agentRow({ name, doing, status: 'working'|'idle'|'closed', children: [progress rows], onClick, onDetail, onLink({ kind, ref }) })
  // An agent's status dot, name and what it does, a line per background agent it started, and More detail with onDetail.
  function agentRow({ name, doing, status = 'idle', children = [], onClick, onDetail, onLink } = {}) {
    const { label } = AGENT_STATUS[status];
    const row = h('button', { type: 'button', onclick: onClick, 'data-status': status, 'aria-label': `${name}, ${label}${doing ? `, ${doing}` : ''}`,
      class: `state-layer m-0 flex h-7 min-w-0 flex-1 cursor-pointer select-none items-center gap-2 rounded-full border-0 bg-transparent px-3 text-left font-sans ${status === 'closed' ? 'text-on-surface-variant' : 'text-on-surface'}` },
    statusDot(status),
    h('span', { class: `truncate ${status === 'working' ? 'text-label-large-emphasized' : 'text-label-large'}`, text: name }),
    h('span', { class: 'ml-auto truncate pl-4 text-label-medium text-on-surface-variant', text: doing || label }));
    return h('div', { 'data-agent': name, class: 'flex shrink-0 flex-col' },
      h('div', { class: 'flex items-center gap-1' }, row, onDetail && iconButton({ icon: 'info', label: 'More detail', onClick: () => onDetail() })),
      ...children.map((c) => backgroundLine(c, onLink)));
  }

  // agentsChip({ agents: [{ name, doing, status, children }], onSelect(agent), onDetail(agent), onLink({ kind, ref }) })
  // A tonal "3 agents" button that springs open a popup of agent rows. Any pick in it closes it. el.open(), el.close()
  function agentsChip({ agents = [], onSelect, onDetail, onLink } = {}) {
    const el = button({ label: count(agents.length, 'agent'), icon: 'groups', variant: 'tonal' });
    el.setAttribute('aria-haspopup', 'dialog');
    el.setAttribute('aria-expanded', 'false');
    let close = null;
    el.open = () => {
      // Each pick in the popup closes it first; a handler not given stays absent, so its button does not show.
      const thenClose = (act) => act && ((...args) => { el.close(); act(...args); });
      const rowFor = (a) => {
        const detail = onDetail && (() => onDetail(a));
        return agentRow({ ...a, onClick: thenClose(() => onSelect?.(a)), onDetail: thenClose(detail), onLink: thenClose(onLink) });
      };
      const panel = h('div', { role: 'dialog', 'aria-label': 'Agents', class: 'box-border flex w-80 flex-col gap-0.5 rounded-large bg-surface-container-highest p-1 font-sans shadow-level-2' },
        agents.map(rowFor));
      el.setAttribute('aria-expanded', 'true');
      close = popover(panel, el, { align: 'end', onClose: () => { close = null; el.setAttribute('aria-expanded', 'false'); } });
      panel.querySelector('button')?.focus();
    };
    el.close = () => close?.();
    el.addEventListener('click', () => (close ? el.close() : el.open()));
    return el;
  }

  // A stage is done once you and the agent have both signed it off; the current stage is current whatever its marks.
  const stageState = (stage, i, current) => (i === current ? 'current' : stage.you && stage.agent ? 'done' : 'next');
  const STAGE_DOT = {
    done: 'bg-success-container text-success-icon',
    current: 'bg-primary text-on-primary',
    next: 'border border-outline bg-surface-container-low text-on-surface-variant',  // filled, so the line behind it stops at its edge
  };
  // stageDot(i, state): the stage's number in a 20px circle; a done stage shows a tick instead.
  const stageDot = (i, state) => h('span', { class: `relative box-border flex size-5 shrink-0 items-center justify-center rounded-full text-label-small-emphasized ${STAGE_DOT[state]}` },
    state === 'done' ? icon('check', { size: 14 }) : String(i + 1));

  const SIGNER = { you: { label: 'You', glyph: 'person' }, agent: { label: 'Agent', glyph: 'smart_toy' } };
  // signMark(who, signed): a green tick once signed; until then, a ring with the signer's icon. Neither is a Tab stop.
  // A signed mark given as text shows it as its tooltip, such as when it was signed.
  function signMark(who, signed) {
    const { label, glyph } = SIGNER[who];
    const look = signed ? 'bg-success-container text-success-icon' : 'border border-outline-variant text-on-surface-variant';
    return h('span', { role: 'img', 'aria-label': `${label}: ${signed ? 'signed' : 'not signed yet'}`, title: typeof signed === 'string' ? signed : null, class: `box-border flex size-5 shrink-0 items-center justify-center rounded-full ${look}` },
      icon(signed ? 'check' : glyph, { size: 14 }));
  }
  const markPair = (a, b) => h('span', { class: 'flex shrink-0' }, ...[a, b].map((m) => h('span', { class: 'flex w-12 justify-center' }, m)));

  const STAGE_ROW = { done: 'bg-transparent text-on-surface', current: 'bg-primary-container text-label-large-emphasized text-on-primary-container', next: 'bg-transparent text-on-surface-variant' };
  // stageList({ stages: [{ name, you, agent, title }], current, backReason, onSelect(i) }): the stages on a line with
  // both sign-offs, the current one a pill; backReason says why a later stage sent the work back. With onSelect, the
  // stages reached so far are buttons.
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

  // stageStrip(stages, current): every stage in one row, the current one as an outlined pill with its name.
  function stageStrip(stages, current) {
    return h('ol', { 'aria-label': 'Stages', class: 'm-0 flex list-none flex-wrap items-center gap-y-1 p-0' }, stages.map((stage, i) => {
      const state = stageState(stage, i, current);
      return h('li', { title: stage.name, 'aria-label': `Stage ${i + 1}, ${stage.name}`, 'aria-current': state === 'current' ? 'step' : null, class: 'flex items-center' },
        i > 0 && h('span', { class: 'h-px w-2 bg-outline-variant' }),
        state === 'current'
          ? h('span', { class: 'flex items-center gap-2 rounded-full border border-primary py-0.5 pl-0.5 pr-3 text-label-large-emphasized text-primary' }, stageDot(i, state), stage.name)
          : stageDot(i, state));
    }));
  }

  const signBadge = (who, signed) => statusBadge({ role: signed ? 'success' : 'neutral', icon: signed ? 'check' : 'radio_button_unchecked',
    label: [h('span', { class: 'font-medium opacity-80', text: `${SIGNER[who].label}:` }), signed ? 'Signed' : 'Pending'] });
  const needLine = ({ label, done }) => h('li', { class: 'flex items-center gap-2 text-body-medium text-on-surface' },
    icon(done ? 'check_circle' : 'radio_button_unchecked', { size: 18, cls: done ? 'text-success-icon' : 'text-on-surface-variant' }), label);

  // stageCard({ stages: [{ name, you, agent }], current, needs: [{ label, done }], onApprove(), onSendBack(reason) })
  // The current stage: what it needs, both sign-offs, Approve, and Send back, which opens a box for the reason.
  function stageCard({ stages = [], current = 0, needs = [], onApprove, onSendBack } = {}) {
    const stage = stages[current];
    const reason = chatInput({ placeholder: 'Reason', sendIcon: 'arrow_forward', onSend: (text) => onSendBack?.(text) });
    const body = h('div', { class: 'flex flex-col gap-4' },
      stageStrip(stages, current),
      h('div', { class: 'flex items-baseline gap-2' },
        h('h3', { class: 'm-0 flex-1 text-title-large-emphasized text-on-surface', text: stage.name }),
        h('span', { class: 'text-label-large text-on-surface-variant', text: `Stage ${current + 1} of ${stages.length}` })),
      h('div', { class: 'flex flex-col gap-2' }, h('span', { class: 'text-label-large-emphasized text-on-surface-variant', text: 'Needed' }),
        h('ul', { class: 'm-0 flex list-none flex-col gap-1 p-0' }, needs.map(needLine))),
      h('div', { class: 'flex flex-wrap gap-2' }, signBadge('you', stage.you), signBadge('agent', stage.agent)),
      h('div', { class: 'flex flex-wrap gap-2' },
        button({ label: 'Approve', icon: 'check', size: 32, onClick: () => onApprove?.() }),
        button({ label: 'Send back', icon: 'undo', variant: 'outlined', size: 32, onClick: () => { body.append(reason); reason.input.focus(); } })));
    return card({ variant: 'outlined', children: [body] });
  }

  // taskCard({ id, title, agents: [initials], status: { role, label }, current, onClick })
  // A task on the board: its id, its whole title, its agents' avatars and a status pill; the current task has a dot and a ring.
  function taskCard({ id, title, agents = [], status, current = false, onClick } = {}) {
    return card({ variant: 'filled-high', selected: current, onClick, children: [
      h('div', { class: 'flex items-center' }, h('span', { class: 'flex-1 font-mono text-label-medium text-primary', text: id }),
        current && h('span', { role: 'img', 'aria-label': 'Current task', class: 'size-2 rounded-full bg-primary' })),
      h('span', { class: 'text-pretty text-body-large text-on-surface', text: title }),
      h('div', { class: 'mt-2 flex items-center gap-2' },
        h('span', { class: 'flex -space-x-1.5' }, agents.map((a) => avatar({ initials: a, size: 24, agent: true }))),
        status && h('span', { class: 'ml-auto' }, statusBadge({ ...status, small: true, icon: null }))),
    ] });
  }

  // boardColumn({ title, cards }): one stage of the task board: its name, how many tasks it holds, then their cards.
  // Columns shrink to share the width, and a long name wraps.
  function boardColumn({ title, cards = [] } = {}) {
    return h('section', { 'aria-label': title, class: 'box-border flex w-56 min-w-32 shrink flex-col gap-2 rounded-large bg-surface-container p-2 font-sans' },
      h('div', { class: 'flex min-h-8 items-start gap-2 py-1.5 pl-2 pr-1' },
        h('h3', { class: 'm-0 min-w-0 flex-1 text-pretty text-title-small-emphasized text-on-surface', text: title }),
        countBadge({ count: cards.length, role: 'neutral', label: count(cards.length, 'task') })),
      ...cards);
  }

  const BAR_LOOK = {
    plain: 'bg-transparent text-on-surface-variant',
    mode: 'bg-primary-container text-label-small-emphasized text-on-primary-container',
    link: 'bg-info-container text-on-info-container',
    errors: 'bg-fail-container text-label-small-emphasized text-on-fail-container',
  };
  // barItem(name, label, kids, look, onClick): one clickable item of the status bar, plain text or a pill.
  const barItem = (name, label, kids, look, onClick) => h('button', { type: 'button', 'aria-label': label, 'data-item': name, onclick: () => onClick?.(name),
    class: `state-layer m-0 inline-flex h-5 shrink-0 cursor-pointer select-none items-center gap-1 rounded-full border-0 px-2 font-sans text-label-small ${BAR_LOOK[look]}` }, kids);

  // statusBar({ mode, folder, step, branch, linear, board, ports: [numbers], session, week, errors, onClick(name) })
  // The 24px bar at the foot of the window. Each item shows only when given; a click calls onClick with its name.
  function statusBar({ mode, folder, step, branch, linear, board, ports = [], session, week, errors, onClick } = {}) {
    const limits = [session != null && `Session ${session}%`, week != null && `Week ${week}%`].filter(Boolean).join(' | ');
    const item = (name, label, kids, look = 'plain') => barItem(name, label, kids, look, onClick);
    return h('footer', { class: 'flex h-6 items-center gap-1 bg-surface-container px-2' },
      mode && item('mode', `Mode: ${mode}`, mode, 'mode'),
      folder && item('folder', `Folder: ${folder}`, folder),
      step && item('step', `Current step: ${step}`, step),
      branch && item('branch', `Branch: ${branch}`, [icon('fork_right', { size: 14 }), branch]),
      linear && item('linear', `Linear issue ${linear}`, [icon('link', { size: 14 }), linear], 'link'),
      board && item('board', `Task board: ${board}`, [icon('view_kanban', { size: 14 }), board], 'link'),
      ports.length > 0 && item('ports', `Ports up: ${ports.join(', ')}`, [h('span', { class: 'size-1.5 rounded-full bg-success-icon' }), `${ports.map((p) => `:${p}`).join(' ')} up`]),
      h('span', { class: 'flex-1' }),
      limits && item('limits', `Limits used: ${limits}`, limits),
      errors != null && item('errors', count(errors, 'error'), [icon('cancel', { size: 14, filled: true, cls: 'text-fail-icon' }), count(errors, 'error')], 'errors'));
  }

  // searchField({ placeholder, value, matchCase, wholeWord, regex, onChange({ text, matchCase, wholeWord, regex }) }); el.input
  // A search box with toggles for match case, whole word and regular expression. Typing or a toggle calls onChange.
  function searchField({ placeholder = 'Search', value = '', matchCase = false, wholeWord = false, regex = false, onChange } = {}) {
    const input = h('input', { type: 'text', value, placeholder, 'aria-label': placeholder, spellcheck: 'false',
      class: 'm-0 min-w-0 flex-1 border-0 bg-transparent p-0 font-mono text-code text-on-surface outline-none placeholder:font-sans placeholder:text-on-surface-variant' });
    const options = { matchCase, wholeWord, regex };
    const report = () => onChange?.({ text: input.value, ...options });
    const toggle = (key, glyph, label) => iconButton({ icon: glyph, label, variant: 'quiet', toggle: true, selected: options[key], onClick: () => { options[key] = !options[key]; report(); } });
    input.addEventListener('input', report);
    const el = h('div', { role: 'search', class: 'flex h-8 items-center gap-1 rounded-full bg-surface-container-high pl-3 pr-0.5 font-sans outline-primary transition duration-150 ease-effects-fast focus-within:outline-2' },
      icon('search', { size: 18, cls: 'text-on-surface-variant' }), input,
      toggle('matchCase', 'match_case', 'Match case'), toggle('wholeWord', 'match_word', 'Whole word'), toggle('regex', 'regular_expression', 'Regular expression'));
    el.input = input;
    return el;
  }

  // cardHead({ icon, title, trailing }): a card's title line: an icon, the title, and something at its end.
  const cardHead = ({ icon: glyph, title, trailing }) => h('div', { class: 'flex items-center gap-2' },
    icon(glyph, { size: 20, cls: 'text-on-surface-variant' }), h('h3', { class: 'm-0 flex-1 text-title-medium-emphasized text-on-surface', text: title }), trailing);
  const mono = (text, cls = '') => h('span', { class: `font-mono text-code ${cls}`, text });

  const CHOICE = {
    yes: { glyph: 'check', on: 'aria-pressed:bg-success-container aria-pressed:text-success-icon' },
    no: { glyph: 'close', on: 'aria-pressed:bg-fail-container aria-pressed:text-fail-icon' },
  };
  // choiceButton(kind, label, onClick): a round tick or cross that fills with its status colour while picked.
  function choiceButton(kind, label, onClick) {
    const { glyph, on } = CHOICE[kind];
    const el = h('button', { type: 'button', 'aria-label': label, 'aria-pressed': 'false', onclick: onClick,
      class: `state-layer m-0 inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-on-surface-variant ${on}` },
    icon(glyph, { size: 18 }));
    tooltip(el, label);
    return pressMorph(el);
  }

  // approvalCard({ title, steps: [strings], onSend(decisions) }): a tick or a cross per step, a second click undoes
  // it. Send hands over one decision per step: true, false, or null where none was picked.
  function approvalCard({ title = 'Approve plan', steps = [], onSend } = {}) {
    const decisions = steps.map(() => null);
    const rows = steps.map((step, i) => {
      const pick = (value) => {
        decisions[i] = decisions[i] === value ? null : value;
        yes.setAttribute('aria-pressed', String(decisions[i] === true));
        no.setAttribute('aria-pressed', String(decisions[i] === false));
      };
      const yes = choiceButton('yes', `Approve: ${step}`, () => pick(true));
      const no = choiceButton('no', `Reject: ${step}`, () => pick(false));
      return h('li', { class: 'flex h-9 items-center gap-1 pl-4 text-body-large text-on-surface' }, h('span', { class: 'min-w-0 flex-1', text: step }), yes, no);
    });
    return card({ variant: 'elevated', children: [h('div', { class: 'flex flex-col gap-2' },
      cardHead({ icon: 'checklist', title }),
      h('ol', { class: 'm-0 flex list-none flex-col p-0' }, rows),
      h('div', { class: 'flex justify-end' }, button({ label: 'Send', icon: 'send', size: 32, onClick: () => onSend?.([...decisions]) })))] });
  }

  // deviationCard({ title, findings: [{ kind, what, file }], details, paused, onAccept(), onReject() })
  // Work that left the plan: a table of what changed and where, any details under it, a Paused pill while the agent
  // waits, Accept and Reject.
  function deviationCard({ title = 'Deviation', findings = [], details = [], paused = true, onAccept, onReject } = {}) {
    return card({ variant: 'elevated', children: [h('div', { class: 'flex flex-col gap-2' },
      cardHead({ icon: 'warning', title, trailing: paused && statusBadge({ role: 'warn', label: 'Paused', icon: null, small: true }) }),
      inlineTable({ columns: ['Kind', 'What', 'File'], alignEnd: [2], rows: findings.map((f) => [f.kind, f.what, mono(f.file, 'text-on-primary-container')]) }),
      ...details,
      h('div', { class: 'flex justify-end gap-2' },
        button({ label: 'Reject', variant: 'quiet', size: 32, onClick: () => onReject?.() }),
        button({ label: 'Accept', icon: 'check', variant: 'tonal', size: 32, onClick: () => onAccept?.() })))] });
  }

  const languageChip = (language) => statusBadge({ role: 'neutral', label: language, icon: null, small: true });

  // ruleRow({ rule, language, maps }): a lint rule in the user's words, its language and the linter rule it maps to.
  function ruleRow({ rule, language, maps } = {}) {
    return h('div', { class: 'flex min-h-10 items-center gap-4 border-b border-outline-variant px-2 font-sans text-body-medium text-on-surface' },
      h('span', { class: 'min-w-0 flex-1', text: rule }),
      h('span', { class: 'w-32 shrink-0' }, languageChip(language)),
      h('span', { class: 'w-56 shrink-0 truncate' }, mono(maps)));
  }

  // ruleProposalCard({ rule, language, maps, onApprove(), onReject() }): a lint rule the chat suggested, to approve or reject.
  function ruleProposalCard({ rule, language, maps, onApprove, onReject } = {}) {
    const dot = () => h('span', { 'aria-hidden': 'true', class: 'text-on-surface-variant', text: '·' });
    return card({ variant: 'elevated', children: [h('div', { class: 'flex flex-col gap-3' },
      h('h3', { class: 'm-0 text-label-large-emphasized text-primary', text: 'New rule from chat' }),
      h('div', { class: 'flex flex-wrap items-center gap-2 text-body-medium text-on-surface' }, rule, dot(), languageChip(language), dot(), mono(maps)),
      h('div', { class: 'flex gap-2' },
        button({ label: 'Approve', onClick: () => onApprove?.() }),
        button({ label: 'Reject', variant: 'quiet', onClick: () => onReject?.() })))] });
  }

  // segmented({ options: [{ id, label }], selected, label, onChange(id) }): one outlined pill of choices; the chosen one
  // is a filled inner pill with a check. It is one Tab stop, and Left and Right move the choice.
  function segmented({ options, selected, label, onChange }) {
    const buttons = options.map((o) => h('button', { type: 'button', role: 'radio', 'data-id': o.id,
      class: 'group state-layer m-0 inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border-0 bg-transparent px-3 font-sans text-label-large text-on-surface aria-checked:bg-secondary-container aria-checked:text-on-secondary-container' },
    icon('check', { size: 16, cls: 'hidden group-aria-checked:inline-block' }), o.label));
    const mark = (b) => {
      for (const x of buttons) {
        x.setAttribute('aria-checked', String(x === b));
        x.tabIndex = x === b ? 0 : -1;
      }
    };
    const choose = (b) => { mark(b); onChange(b.dataset.id); };
    for (const b of buttons) b.addEventListener('click', () => choose(b));
    mark(buttons.find((b) => b.dataset.id === selected));
    const el = h('div', { role: 'radiogroup', 'aria-label': label, class: 'inline-flex self-start rounded-full border border-outline-variant p-0.5' }, buttons);
    onArrows(el, buttons, choose);
    return el;
  }

  // assigneePicker(names, onPick): a chip with the chosen agent's avatar and name that opens a menu of the others.
  function assigneePicker(names, onPick) {
    let current = names[0];
    const el = h('button', { type: 'button', 'aria-haspopup': 'menu',
      class: 'state-layer m-0 inline-flex h-8 cursor-pointer items-center gap-2 rounded-full border-0 bg-surface-container-highest pl-1 pr-2 font-sans text-label-large text-on-surface' });
    const show = () => {
      el.setAttribute('aria-label', `Assignee: ${current}`);
      el.replaceChildren(avatar({ initials: current[0], size: 24, agent: true }), current, icon('expand_more', { size: 18 }));
    };
    const pick = (name) => { current = name; show(); onPick(name); };
    el.addEventListener('click', () => menu({ label: 'Assignee', items: names.map((n) => ({ label: n, selected: n === current, onClick: () => pick(n) })) }).open(el));
    show();
    return el;
  }

  const REVIEW_CHOICES = [{ id: 'assign', label: 'Assign' }, { id: 'resolve', label: 'Resolve' }, { id: 'close', label: 'Close' }];
  const labelOf = (id) => REVIEW_CHOICES.find((c) => c.id === id).label;

  // reviewComposer({ choice, assignees, onConfirm({ action, comment, assignee }), onCancel }): Assign, Resolve or Close,
  // how to fix, and for Assign who does it. The confirm button is named after the choice.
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

  // commentShell({ author, icon, badge, line, text, blocking }, actions): a comment card headed by its author chip, a
  // severity pill and the line, then its text and actions; a blocking one has a red edge.
  function commentShell({ author, icon: glyph, badge, line, text, blocking = false }, actions) {
    return h('article', { 'aria-label': `Comment by ${author}`,
      class: `box-border flex flex-col gap-2 rounded-large border border-outline-variant bg-surface-container-low p-3 font-sans ${blocking ? 'border-l-4 border-l-fail-icon' : ''}` },
    h('div', { class: 'flex items-center gap-2' },
      h('span', { class: 'inline-flex h-6 items-center gap-1 rounded-full bg-surface-container-highest px-2 text-label-medium-emphasized text-on-surface' }, icon(glyph, { size: 14 }), author),
      badge,
      line != null && h('span', { class: 'ml-auto font-mono text-label-small text-on-surface-variant', text: `line ${line}` })),
    h('p', { class: 'm-0 text-body-medium text-on-surface', text }), actions);
  }

  // reviewComment({ author, icon, severity, text, line, assignees, onAction({ action, comment, assignee }) })
  // Assign, Resolve and Close open the composer in place of the buttons (Escape closes it); Cancel and Reply act at once.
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
      opener.focus();  // back to the button that opened it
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

  // infoComment({ author, icon, text, line, onDelete }): a comment for information, such as SonarQube's; it can only be deleted.
  function infoComment({ author = 'SonarQube', icon: glyph = 'monitoring', text = '', line, onDelete } = {}) {
    return commentShell({ author, icon: glyph, line, text, badge: statusBadge({ role: 'info', label: 'Info', icon: null, small: true }) },
      h('div', {}, button({ label: 'Delete', icon: 'delete', variant: 'quiet', onClick: () => onDelete?.() })));
  }

  Object.assign(root.M3, { agentRow, agentsChip, stageList, stageCard, taskCard, boardColumn, statusBar, searchField, approvalCard, deviationCard, ruleRow, ruleProposalCard, reviewComment, infoComment });
})(window);
