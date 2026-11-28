// ai_sloth's own parts: agents, stages, the task board, the status bar, search, plan approval and lint rules.
// Each is built from the Material components and helpers of the other files.
(function (root) {
  const { h, button, popover } = root.M3;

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

  // agentRow({ name, doing, status: 'working'|'idle'|'closed', onClick })
  // One agent: its status dot, its name (bold while working) and what it is doing, or its status when it does nothing.
  function agentRow({ name, doing, status = 'idle', onClick } = {}) {
    const { label } = AGENT_STATUS[status];
    return h('button', { type: 'button', onclick: onClick, 'data-status': status, 'aria-label': `${name}, ${label}${doing ? `, ${doing}` : ''}`,
      class: `state-layer m-0 flex h-7 w-full shrink-0 cursor-pointer select-none items-center gap-2 rounded-full border-0 bg-transparent px-3 text-left font-sans ${status === 'closed' ? 'text-on-surface-variant' : 'text-on-surface'}` },
    statusDot(status),
    h('span', { class: `truncate ${status === 'working' ? 'text-label-large-emphasized' : 'text-label-large'}`, text: name }),
    h('span', { class: 'ml-auto truncate pl-4 text-label-medium text-on-surface-variant', text: doing || label }));
  }

  // agentsChip({ agents: [{ name, doing, status }], onSelect(agent) }); el.open() and el.close()
  // A tonal "3 agents" button that springs open a popup with a row per agent. Picking a row closes it.
  function agentsChip({ agents = [], onSelect } = {}) {
    const el = button({ label: `${agents.length} ${agents.length === 1 ? 'agent' : 'agents'}`, icon: 'groups', variant: 'tonal' });
    el.setAttribute('aria-haspopup', 'dialog');
    el.setAttribute('aria-expanded', 'false');
    let close = null;
    el.open = () => {
      const panel = h('div', { role: 'dialog', 'aria-label': 'Agents', class: 'box-border flex w-72 flex-col gap-0.5 rounded-large bg-surface-container-highest p-1 font-sans shadow-level-2' },
        agents.map((a) => agentRow({ ...a, onClick: () => { el.close(); onSelect?.(a); } })));
      el.setAttribute('aria-expanded', 'true');
      close = popover(panel, el, { onClose: () => { close = null; el.setAttribute('aria-expanded', 'false'); } });
      panel.querySelector('button')?.focus();
    };
    el.close = () => close?.();
    el.addEventListener('click', () => (close ? el.close() : el.open()));
    return el;
  }

  Object.assign(root.M3, { agentRow, agentsChip });
})(window);
