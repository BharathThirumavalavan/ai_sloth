(function (root) {
  const { h, icon, iconButton, button, loadingIndicator } = root.M3;

  const TOGGLES = [['matchCase', 'match_case', 'Match case (Alt+C)', 'c'], ['wholeWord', 'match_word', 'Whole word (Alt+W)', 'w'], ['regex', 'regular_expression', 'Regular expression (Alt+R)', 'r']];
  const FOLDS = {
    steps: { row: '@max-md:flex-wrap @max-md:pb-1.5', tools: '@max-md:order-last @max-md:w-full' },
    replace: { row: '@max-xs:flex-wrap @max-xs:pb-1.5', tools: '@max-xs:order-last @max-xs:w-full' },
  };

  function textRow({ glyph, placeholder, label, mono, small, floating }) {
    const input = h('input', { type: 'text', placeholder, 'aria-label': label, spellcheck: 'false', autocomplete: 'off',
      class: `m-0 min-w-0 flex-1 border-0 bg-transparent p-0 text-on-surface caret-primary outline-none placeholder:font-sans placeholder:text-body-medium placeholder:text-on-surface-variant ${mono ? 'font-mono text-code' : 'font-sans text-body-medium'} ${small ? 'h-8' : 'h-10'}` });
    const lead = h('span', { class: `mr-1.5 grid shrink-0 place-items-center text-on-surface-variant group-focus-within/search:text-primary ${small ? 'size-4' : 'size-5'}` }, icon(glyph, { size: small ? 16 : 20 }));
    const row = h('div', { class: `group/search box-border flex min-w-0 items-center gap-0.5 pr-1.5 outline-primary -outline-offset-2 focus-within:outline-2 ${small ? 'rounded-large pl-2.5' : 'rounded-large-increased pl-3'} ${floating ? 'bg-surface-container-highest shadow-level-2' : 'bg-surface-container-high'}` }, lead, input);
    return { input, lead, row };
  }

  function replaceRow({ floating, one = true, allLabel = 'All', onReplace }) {
    const part = textRow({ glyph: 'find_replace', placeholder: 'Replace with', label: 'Replace with', mono: !one, floating });
    const single = one && button({ label: 'Replace', variant: 'text', disabled: true, onClick: () => onReplace(false) }), all = button({ label: allLabel, disabled: true, onClick: () => onReplace(true) });
    part.row.append(...[single, all].filter(Boolean));
    part.row.classList.add('rounded-t-extra-small');
    part.row.hidden = true;
    if (one) part.input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); onReplace(false); } });
    return Object.assign(part, { buttons: [single, all].filter(Boolean) });
  }

  function stepParts(input, quiet, onStep) {
    const count = h('span', { class: 'min-w-16 whitespace-nowrap px-1 text-center font-sans text-label-small text-on-surface-variant @max-md:ml-auto', 'data-count': '', role: 'status' });
    const steps = [['arrow_upward', 'The match before (Shift+Enter)', -1], ['arrow_downward', 'The next match (Enter)', 1]]
      .map(([glyph, label, by]) => quiet({ icon: glyph, label, disabled: true, onClick: () => onStep(by) }));
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); onStep(e.shiftKey ? -1 : 1); } });
    return { count, steps };
  }

  function replaceToggle(row, second, quiet, onOpen) {
    const toggle = quiet({ icon: 'find_replace', label: 'Replace', toggle: true, onClick: () => { open(second.row.hidden); if (!second.row.hidden) second.input.focus(); } });
    function open(on) {
      if (second.row.hidden === !on) return;
      second.row.hidden = !on;
      row.classList.toggle('rounded-b-extra-small', on);
      toggle.set({ selected: on });
      onOpen?.(on);
    }
    return { toggle, open };
  }

  function showsFound({ row, input, count, steps }, second) {
    return (at, n) => {
      const none = !!input.value && !n;
      count.textContent = !input.value ? '' : n ? `${at < 0 ? '?' : at + 1} of ${n}` : 'No results';
      for (const [el, on, off] of [[row, 'outline-error', 'outline-primary'], [count, 'text-error', 'text-on-surface-variant']]) { el.classList.toggle(on, none); el.classList.toggle(off, !none); }
      row.classList.toggle('outline-2', none);
      for (const b of [...steps, ...second?.buttons || []]) b.disabled = !n;
    };
  }

  function showsBusy(lead) {
    const mark = lead.firstChild;
    let works = 0;
    return (work) => {
      if (!works++) lead.replaceChildren(loadingIndicator({ size: 20, label: 'Searching' }));
      const done = () => { if (!--works) lead.replaceChildren(mark); };
      Promise.resolve(work).then(done, done);
      return work;
    };
  }

  const quiet = (more) => iconButton({ variant: 'quiet', ...more });
  const keyed = (letter, b) => { b.dataset.key = letter; return b; };
  const toggleKeys = (options, report) => TOGGLES.map(([key, name, words, letter]) => keyed(letter, quiet({ icon: name, label: words, toggle: true, selected: options[key], onClick: () => { options[key] = !options[key]; report(); } })));
  function onFindKeys(el, buttons, onClose) {
    el.addEventListener('keydown', (e) => {
      const b = e.altKey && buttons.find((k) => k?.dataset.key === e.key.toLowerCase());
      if (b) { e.preventDefault(); b.click(); }
      if (e.key === 'Escape' && onClose) { e.preventDefault(); e.stopPropagation(); onClose(true); }
    });
  }

  function addTools(row, { clear, keys, stepping, selection, swap, fold, onClose }) {
    const tools = [...keys, stepping?.count, ...stepping?.steps || [], selection, swap?.toggle].filter(Boolean);
    if (fold) row.className += ` ${fold.row}`;
    row.append(...[clear, tools.length > 0 && h('span', { class: `flex shrink-0 items-center gap-0.5 ${fold?.tools || ''}` }, tools), onClose && quiet({ icon: 'close', label: 'Close (Esc)', onClick: () => onClose() })].filter(Boolean));
  }

  function searchField({ placeholder = 'Search', label = placeholder, value = '', icon: glyph = 'search', mono, small, floating, toggles,
    onChange, onStep, onSelection, onClose, replace, ...on } = {}) {
    const { input, row, lead } = textRow({ glyph, placeholder, label, mono, small, floating });
    const options = Object.fromEntries(TOGGLES.map(([key]) => [key, !!on[key]])), report = () => onChange?.({ text: input.value, ...options });
    const keys = toggles ? toggleKeys(options, report) : [];
    const clear = quiet({ icon: 'close_small', label: 'Clear', onClick: () => { input.value = ''; input.focus(); input.dispatchEvent(new Event('input', { bubbles: true })); } });
    const stepping = onStep && stepParts(input, quiet, onStep), second = replace && replaceRow({ ...replace, floating });
    const selection = onSelection && keyed('l', quiet({ icon: 'format_align_left', label: 'Find only in the selected lines (Alt+L)', toggle: true, onClick: () => onSelection() }));
    const swap = replace && replaceToggle(row, second, quiet, replace.onOpen), fold = FOLDS[onStep ? 'steps' : replace && 'replace'];
    addTools(row, { clear, keys, stepping, selection, swap, fold, onClose });

    const paint = () => { clear.hidden = !input.value; lead.classList.toggle('text-primary', !!input.value); lead.classList.toggle('text-on-surface-variant', !input.value); };
    const el = h('div', { role: glyph === 'search' ? 'search' : null, class: `flex min-w-0 shrink-0 flex-col gap-0.5 ${fold ? '@container' : ''}` }, row, second?.row);
    input.addEventListener('input', () => { paint(); report(); });
    onFindKeys(el, [...keys, selection], onClose);
    input.value = value;
    paint();
    return Object.assign(el, { input, replacing: second?.input, openReplace: swap?.open, found: stepping && showsFound({ row, input, ...stepping }, second), busyWhile: showsBusy(lead),
      set({ text = input.value, selected, ...more }) {
        if (text !== input.value) input.value = text;
        selection?.set({ selected });
        TOGGLES.forEach(([key], i) => { if ((more[key] ?? null) !== null) { options[key] = more[key]; keys[i]?.set({ selected: more[key] }); } });
        paint();
      },
      canReplace(can) { swap.toggle.hidden = !can; if (!can) swap.open(false); } });
  }

  Object.assign(root.M3, { searchField });
})(window);
