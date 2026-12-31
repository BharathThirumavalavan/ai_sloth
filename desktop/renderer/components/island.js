(function (root) {
  const { h, icon, loadingIndicator, movingIcon, countBadge, motion } = root.M3;

  const SHOWN_MS = 6000;
  const EVENTS = {
    started: ['smart_toy', 'Agent started', 'agents started', 'text-primary'],
    done: ['task_alt', 'Agent finished', 'agents finished', 'text-success-icon'],
    checked: ['flag', 'Goal check done', 'goal checks done', 'text-success-icon'],
    decided: ['gavel', 'Decision logged', 'decisions logged', 'text-tertiary'],
    parked: ['inventory_2', 'Parked for later', 'items parked', 'text-warn-icon'],
    began: ['terminal', 'Started in the background', 'started in the background', 'text-primary'],
    finished: ['task_alt', 'Finished', 'background jobs finished', 'text-success-icon'],
    failed: ['error', 'Failed', 'background jobs failed', 'text-error'],
  };
  const eventWords = ({ kind, count, words }) => (count > 1 ? `${count} ${EVENTS[kind][2]}` : words || EVENTS[kind][1]);

  const BASE = 'isl state-layer m-0 box-border flex max-w-full cursor-pointer items-center border-0 text-left font-sans bg-surface-container-high text-on-surface shadow-level-3 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-primary';
  const SMALL = 'h-10 gap-2 rounded-full px-3.5';
  const FULL = 'min-h-15 gap-3 rounded-large py-2 pl-4 pr-2';

  function eventFace(event) {
    const [glyph, , , tint] = EVENTS[event.kind];
    return [h('span', { class: `isl-icon flex shrink-0 ${tint}` }, movingIcon({ icon: event.icon || glyph, size: 36, still: !['started', 'began'].includes(event.kind) })),
      h('span', { class: 'flex min-w-0 flex-1 flex-col' }, h('span', { class: 'isl-kind text-label-small text-on-surface-variant', text: eventWords(event) }), h('span', { class: 'isl-said max-w-80 line-clamp-2 text-label-large-emphasized', text: event.text })),
      h('span', { class: 'ml-2 flex h-8 shrink-0 items-center rounded-full bg-surface-container-highest px-4 text-label-medium-emphasized', text: 'View' })];
  }

  function paintDot(slot, count) {
    if (!count) return slot.replaceChildren();
    if (count <= Number(slot.firstChild?.dataset.count || 0)) return null;
    const mark = countBadge({ role: 'unread', label: 'Something new' });
    mark.classList.add('blinks');
    mark.dataset.count = count;
    return slot.replaceChildren(mark);
  }

  function smallFace() {
    const spin = h('span', { class: 'isl-spin flex shrink-0' }, loadingIndicator({ size: 24, label: 'Working' }));
    const wait = h('span', { class: 'isl-wait flex shrink-0 text-primary', hidden: true }, movingIcon({ icon: 'hourglass_top', size: 28 }));
    const idle = h('span', { class: 'isl-idle size-2 shrink-0 rounded-full', 'aria-hidden': 'true' });
    const word = h('span', { class: 'isl-word max-w-80 truncate text-label-large-emphasized' });
    const since = h('span', { class: 'isl-since shrink-0 text-label-medium text-on-surface-variant', hidden: true });
    const more = h('span', { class: 'isl-more flex h-6 shrink-0 items-center gap-1 rounded-full bg-surface-container-highest px-2 text-label-medium', hidden: true });
    const set = (s) => {
      word.textContent = s.word;
      word.classList.toggle('max-w-80', !s.more);
      word.classList.toggle('max-w-60', !!s.more);
      spin.hidden = !s.working;
      wait.hidden = !s.waiting;
      idle.hidden = !!(s.working || s.waiting);
      for (const name of ['bg-warn-icon', 'blinks', 'until-answered']) idle.classList.toggle(name, !!s.needsYou);
      idle.classList.toggle('bg-on-surface-variant', !s.needsYou);
      since.hidden = !s.since;
      since.textContent = s.since ? `since ${s.since}` : '';
      more.hidden = !s.more;
      more.replaceChildren(icon('pending', { size: 14, cls: 'text-primary' }),`${s.more || 0} in background`);
    };
    return { parts: [spin, wait, idle, word, since, more], set };
  }

  function liveIsland({ onClick } = {}) {
    let waiting = [], round = 0, showing = false, said = '';
    const face = smallFace();
    const button = h('button', { type: 'button', 'aria-controls': 'progress-pane', onclick: () => onClick?.(button.dataset.kind) });
    const dot = h('span', { class: 'pointer-events-none absolute right-0.5 top-0.5 flex', 'data-badge': 'progress' });
    const live = h('span', { class: 'sr-only', 'aria-live': 'polite' });
    const el = h('div', { class: 'isl-dock absolute right-4 top-2 z-6 flex max-w-full', 'data-island': '' }, button, dot, live);

    const named = (text) => button.setAttribute('aria-label', [text, dot.firstChild && 'Something new', 'Open Progress'].filter(Boolean).join('. '));
    function small() {
      button.className = `${BASE} ${SMALL}`;
      delete button.dataset.kind;
      dot.hidden = false;
      button.replaceChildren(...face.parts);
      named(said);
    }
    function full(event) {
      button.className = `${BASE} ${FULL}`;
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
      said = [s.word, s.since && `since ${s.since}`, s.more && `${s.more} in background`].filter(Boolean).join(', ');
      face.set(s);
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
