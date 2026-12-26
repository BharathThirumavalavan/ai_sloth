(function (root) {
  const { h, icon, progressCircle, countBadge, motion } = root.M3;

  const SHOWN_MS = 6000;
  const EVENTS = {
    started: ['smart_toy', 'Agent started', 'agents started', 'bg-primary-container text-on-primary-container', 'bg-on-primary-container text-primary-container'],
    done: ['task_alt', 'Agent finished', 'agents finished', 'bg-secondary-container text-on-secondary-container', 'bg-on-secondary-container text-secondary-container'],
    checked: ['flag', 'Goal check done', 'goal checks done', 'bg-success-container text-on-success-container', 'bg-on-success-container text-success-container'],
    decided: ['gavel', 'Decision logged', 'decisions logged', 'bg-tertiary-container text-on-tertiary-container', 'bg-on-tertiary-container text-tertiary-container'],
    parked: ['inventory_2', 'Parked for later', 'items parked', 'bg-warn-container text-on-warn-container', 'bg-on-warn-container text-warn-container'],
  };
  const eventWords = ({ kind, count }) => (count > 1 ? `${count} ${EVENTS[kind][2]}` : EVENTS[kind][1]);

  const BASE = 'isl state-layer m-0 box-border flex max-w-full cursor-pointer items-center border-0 text-left font-sans shadow-level-3 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-primary';
  const SMALL = 'h-10 gap-2 rounded-full bg-surface-container-high px-3.5 text-on-surface';
  const FULL = 'min-h-15 gap-3 rounded-large py-2 pl-4 pr-2';

  function eventFace(event) {
    const [glyph, , , , pill] = EVENTS[event.kind];
    return [icon(glyph, { size: 20, filled: true }),
      h('span', { class: 'flex min-w-0 flex-1 flex-col' }, h('span', { class: 'isl-kind text-label-small', text: eventWords(event) }), h('span', { class: 'isl-said max-w-80 truncate text-label-large-emphasized', text: event.text })),
      h('span', { class: `ml-2 flex h-8 shrink-0 items-center rounded-full px-4 text-label-medium-emphasized ${pill}`, text: 'View' })];
  }

  function paintDot(slot, count) {
    if (!count) return slot.replaceChildren();
    if (count <= Number(slot.firstChild?.dataset.count || 0)) return null;
    const mark = countBadge({ role: 'unread', label: 'Something new' });
    mark.classList.add('blinks');
    mark.dataset.count = count;
    return slot.replaceChildren(mark);
  }

  function liveIsland({ onClick } = {}) {
    let waiting = [], round = 0, showing = false, said = '';
    const spin = h('span', { class: 'isl-spin flex shrink-0' }, progressCircle({ size: 18, label: 'Working' }));
    const idle = h('span', { class: 'isl-idle size-2 shrink-0 rounded-full', 'aria-hidden': 'true' });
    const word = h('span', { class: 'isl-word max-w-60 truncate text-label-large-emphasized' });
    const button = h('button', { type: 'button', 'aria-controls': 'progress-pane', onclick: onClick });
    const dot = h('span', { class: 'pointer-events-none absolute right-0.5 top-0.5 flex', 'data-badge': 'progress' });
    const live = h('span', { class: 'sr-only', 'aria-live': 'polite' });
    const el = h('div', { class: 'isl-dock absolute right-4 top-2 z-6 flex max-w-full', 'data-island': '' }, button, dot, live);

    const named = (text) => button.setAttribute('aria-label', [text, dot.firstChild && 'Something new', 'Open Progress'].filter(Boolean).join('. '));
    function small() {
      button.className = `${BASE} ${SMALL}`;
      delete button.dataset.kind;
      dot.hidden = false;
      button.replaceChildren(spin, idle, word);
      named(said);
    }
    function full(event) {
      button.className = `${BASE} ${FULL} ${EVENTS[event.kind][3]}`;
      button.dataset.kind = event.kind;
      // Hidden until the card shrinks, so the dot's 5 seconds of blinking start when it can be seen.
      dot.hidden = true;
      button.replaceChildren(...eventFace(event));
      live.textContent = `${eventWords(event)}: ${event.text}`;
      named(live.textContent);
    }
    function change(paint) {
      const from = button.getBoundingClientRect();
      paint();
      if (from.width) motion.into(from, button);
    }
    async function showEach() {
      const mine = round;
      showing = true;
      while (waiting.length) {
        const event = waiting.shift();
        change(() => full(event));
        await new Promise((r) => setTimeout(r, SHOWN_MS));
        if (mine !== round) return;
      }
      showing = false;
      change(small);
    }

    el.set = (s) => {
      said = s.word;
      word.textContent = s.word;
      spin.hidden = !s.working;
      idle.hidden = !!s.working;
      idle.classList.toggle('bg-warn-icon', !!s.needsYou);
      idle.classList.toggle('bg-on-surface-variant', !s.needsYou);
      paintDot(dot, s.unseen);
      if (!button.dataset.kind) named(said);
    };
    el.tell = (events) => { waiting.push(...events); if (!showing && waiting.length) showEach(); };
    el.hush = () => { round += 1; showing = false; waiting = []; small(); };
    small();
    return el;
  }

  Object.assign(root.M3, { liveIsland });
})(window);
