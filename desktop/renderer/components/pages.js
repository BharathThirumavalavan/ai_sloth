(function (root) {
  const { h, icon, animate, button, iconButton, statusBadge, onArrows, waveWhile } = root.M3;

  function sheetStack(els) {
    const sheets = els.map((el) => { el.classList.add('flex-1'); return h('div', { 'data-page': '', tabindex: '-1', class: 'col-start-1 row-start-1 flex min-w-0 flex-col outline-none' }, el); });
    let at = 0;
    const place = (i) => { at = i; sheets.forEach((sheet, n) => sheet.classList.toggle('invisible', n !== i)); };
    const go = (i) => {
      const side = Math.sign(i - at);
      place(i);
      if (side) animate(sheets[i], { transform: [`translateX(${side * 32}px)`, 'translateX(0px)'], opacity: [0, 1] }, 'standard', { opacity: 'standard-fade' });
    };
    place(0);
    return { sheets, place, go, el: h('div', { class: 'grid min-w-0 flex-1 grid-cols-1 overflow-x-clip' }, sheets) };
  }
  const current = (el, on) => { if (on) el.setAttribute('aria-current', 'true'); else el.removeAttribute('aria-current'); };

  function pages({ pages: els }) {
    const many = els.length, stack = sheetStack(els);
    let at = 0;
    const dots = els.map((_el, i) => h('button', { type: 'button', 'aria-label': `Page ${i + 1} of ${many}`, onclick: () => show(i),
      class: 'group state-layer m-0 grid size-7 shrink-0 cursor-pointer place-items-center rounded-full border-0 bg-transparent p-0 text-on-surface' },
    h('span', { class: 'size-2 rounded-full bg-outline transition-colors duration-150 ease-effects-fast group-aria-current:bg-primary' })));
    const back = iconButton({ icon: 'chevron_left', label: 'Previous page', size: 32, onClick: () => show(at - 1) });
    const next = iconButton({ icon: 'chevron_right', label: 'Next page', size: 32, onClick: () => show(at + 1) });
    const place = h('span', { role: 'status', class: 'text-label-medium text-on-surface-variant' });
    const paint = (i) => {
      at = i;
      dots.forEach((dot, n) => current(dot, n === at));
      back.set({ disabled: at === 0 });
      next.set({ disabled: at === many - 1 });
      place.textContent = `${at + 1} of ${many}`;
    };
    const show = (i) => { stack.go(i); paint(i); };
    stack.sheets.forEach((sheet, i) => { sheet.show = () => { stack.place(i); paint(i); }; });
    const strip = h('div', { class: 'flex min-w-0 flex-wrap items-center gap-y-5' }, dots);
    onArrows(strip, dots, (dot) => show(dots.indexOf(dot)));
    paint(0);
    return h('div', { 'data-pages': '', class: 'flex min-w-0 flex-col gap-2' }, stack.el,
      h('div', { class: 'flex flex-wrap items-center justify-center gap-1' }, back, strip, next, place));
  }

  const DOT = 'state-layer m-0 grid size-8 shrink-0 cursor-pointer place-items-center rounded-full border-0 p-0 font-sans text-label-medium-emphasized outline-offset-2 outline-primary focus-visible:outline-2 aria-current:outline-2 aria-current:outline-solid aria-current:outline-offset-0';
  const OPEN = 'bg-surface-container-highest text-on-surface', YES = 'bg-success-container text-on-success-container';
  const RAIL = 'state-layer m-0 hidden w-12 shrink-0 cursor-pointer flex-col items-center justify-center gap-2 rounded-extra-large border-0 bg-surface-container-low p-0 font-sans text-label-large text-on-surface outline-primary focus-visible:outline-2 disabled:invisible @2xl:flex';

  function answerRow({ number, title, label, text, declines, onClick }) {
    const chip = statusBadge({ role: label && !declines(label) ? 'success' : 'neutral', label: label || 'Not answered', icon: null });
    chip.classList.replace('rounded-full', 'rounded-small');
    chip.classList.add('min-w-20', 'justify-center');
    return h('button', { type: 'button', 'data-answer-row': number, onclick: onClick,
      class: 'state-layer m-0 flex min-h-10 w-full min-w-0 cursor-pointer items-center gap-3 rounded-small border-0 bg-surface-container-low px-3 py-1.5 text-left font-sans outline-primary focus-visible:outline-2 first:rounded-t-medium last:rounded-b-medium' },
    h('span', { class: 'w-5 shrink-0 text-label-medium text-on-surface-variant', text: number }),
    h('span', { class: 'flex min-w-0 flex-1 flex-wrap gap-x-4' }, h('span', { class: 'min-w-0 flex-1 basis-60 text-label-large text-on-surface wrap-anywhere', text: title }),
      h('span', { class: 'min-w-0 flex-1 basis-40 self-center text-body-small text-on-surface-variant wrap-anywhere', text })), chip);
  }

  function answerPages({ pages: list, answerOn, declines = () => false, note, draft = {}, onSend }) {
    const stack = sheetStack(list.map((page) => page.el)), asked = [...list.keys()].filter((i) => list[i].asks);
    let locked = false;
    const show = (i) => { Object.assign(draft, { at: i, list: false }); stack.go(i); paint(); };
    const dots = list.map((_page, i) => h('button', { type: 'button', onclick: () => show(i) }));
    const rail = (glyph, words, step) => {
      const number = h('span', {}), el = h('button', { type: 'button', class: RAIL, 'aria-label': words, onclick: () => show(draft.at + step) }, icon(glyph, { size: 24 }), number);
      return { el, paint: () => { const to = draft.at + step; el.disabled = to < 0 || to >= list.length; number.textContent = String(to + 1); } };
    };
    const rails = [rail('chevron_left', 'Previous page', -1), rail('chevron_right', 'Next page', 1)];
    const shown = h('div', { class: 'flex min-w-0 gap-3' }, rails[0].el, stack.el, rails[1].el);
    const rows = h('div', { class: 'flex flex-col gap-0.5' });
    const all = h('div', { 'data-all-answers': '', class: 'flex min-w-0 flex-col gap-3' }, h('h4', { class: 'm-0 text-title-large font-semibold text-on-surface', text: 'Your answers' }), rows);
    if (note) all.append(h('p', { class: 'm-0 text-body-small text-on-surface-variant', text: note }));
    const strip = h('div', { class: 'flex min-w-0 flex-1 basis-90 flex-wrap items-center justify-center gap-x-1 gap-y-4' }, dots);
    const showAll = () => {
      draft.list = true;
      paint();
      send.focus({ preventScroll: true });
      send.scrollIntoView({ block: 'nearest' });
    };
    const open = button({ label: 'See all answers', variant: 'tonal', size: 40, onClick: showAll });
    const send = button({ label: `Send ${asked.length} answers`, size: 40, onClick: () => waveWhile(send, onSend()) });

    const rowOf = (i) => answerRow({ ...answerOn(i), number: String(i + 1), title: list[i].title, declines, onClick: () => show(i) });
    function paint() {
      const done = asked.filter((i) => answerOn(i).label);
      shown.hidden = !!draft.list;
      all.hidden = !draft.list;
      dots.forEach((dot, i) => {
        const { label } = answerOn(i), no = !label || declines(label);
        dot.className = `${DOT} ${no ? OPEN : YES}`;
        dot.replaceChildren(label ? icon(no ? 'remove' : 'check', { size: 18 }) : String(i + 1));
        dot.setAttribute('aria-label', `Page ${i + 1} of ${list.length}: ${list[i].title}${label ? `, ${label}` : ''}`);
        current(dot, !draft.list && i === draft.at);
      });
      for (const { paint: number } of rails) number();
      if (draft.list) rows.replaceChildren(...asked.map(rowOf));
      open.hidden = !!draft.list;
      open.setLabel(`See all answers (${done.length})`);
      send.hidden = !draft.list || locked;
      send.disabled = done.length < asked.length;
    }
    onArrows(strip, dots, (dot) => show(dots.indexOf(dot)));
    draft.at ??= 0;
    stack.place(draft.at);
    const el = h('div', { 'data-pages': '', 'data-answer-pages': '', class: '@container flex min-w-0 flex-col gap-3' }, shown, all, h('div', { class: 'flex flex-wrap items-center justify-end gap-3' }, strip, open, send));
    send.classList.add('scroll-my-3');
    el.paint = paint;
    el.answered = (i) => {
      const left = asked.filter((n) => !answerOn(n).label), next = left.find((n) => n > i) ?? left[0];
      if (next === undefined) { showAll(); return; }
      show(next);
      stack.sheets[next].focus({ preventScroll: true });
    };
    el.lock = () => { locked = true; paint(); };
    return el;
  }

  Object.assign(root.M3, { pages, answerPages });
})(window);
