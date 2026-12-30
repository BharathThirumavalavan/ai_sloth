(function (root) {
  const { h, STATUS_ROLES, button, iconButton, checkbox, radioList, linearProgress } = root.M3;

  const LANGUAGE_NAMES = { js: 'JavaScript', javascript: 'JavaScript', jsx: 'JSX', ts: 'TypeScript', typescript: 'TypeScript', tsx: 'TSX', py: 'Python', python: 'Python',
    json: 'JSON', yaml: 'YAML', yml: 'YAML', toml: 'TOML', xml: 'XML', html: 'HTML', css: 'CSS', scss: 'SCSS', sql: 'SQL', go: 'Go', rs: 'Rust', rust: 'Rust', rb: 'Ruby', ruby: 'Ruby',
    java: 'Java', kotlin: 'Kotlin', swift: 'Swift', php: 'PHP', md: 'Markdown', markdown: 'Markdown', dockerfile: 'Dockerfile', diff: 'Diff', text: 'Text', txt: 'Text' };
  const LONG_CODE = 24, COPIED_SHOWS = 2000;

  function cutShort(el, { label = 'Show all', height = 'max-h-60' } = {}) {
    const cut = [height, 'overflow-hidden'];
    el.classList.add(...cut);
    const more = button({ label, variant: 'text', size: 32, onClick: () => { el.classList.remove(...cut); more.remove(); } });
    more.classList.add('self-start');
    return more;
  }

  function copyButton(onCopy) {
    let back = 0;
    const copy = iconButton({ icon: 'content_copy', label: 'Copy code', onClick: (e) => {
      e.stopPropagation();
      onCopy();
      copy.set({ icon: 'check', label: 'Copied' });
      clearTimeout(back);
      back = setTimeout(() => copy.set({ icon: 'content_copy', label: 'Copy code' }), COPIED_SHOWS);
    } });
    return copy;
  }

  function codeLine(words, number, { on, role, numbers, last }) {
    return h('span', { 'data-marked': on, 'data-number': numbers && number, class: `relative block min-h-lh whitespace-pre-wrap border-0 border-l-4 border-solid py-px pr-4 wrap-anywhere ${numbers ? 'pl-12' : 'pl-3'} ${on ? `border-current ${STATUS_ROLES[role].box}` : 'border-transparent'}` },
      on && h('span', { class: 'sr-only select-none', text: 'Marked line: ' }), words, !last && '\n');
  }

  function codeBlock({ text, language, marked = [], role = 'info', numbers = true, short = false, actions = [], onCopy } = {}) {
    const rows = text.split('\n'), words = rows.map((line) => h('span', { text: line })), isMarked = (i) => marked.includes(i + 1);
    const pre = h('pre', { class: 'm-0 pb-3 font-mono text-code text-on-surface' }, words.map((el, i) => codeLine(el, i + 1, { on: isMarked(i), role, numbers, last: i === rows.length - 1 })));
    const tools = actions.map(({ icon, label, onClick }) => iconButton({ icon, label, onClick: (e) => { e.stopPropagation(); onClick(text, box); } }));
    const box = h('div', { 'data-code-box': '', class: 'flex w-full min-w-0 flex-col rounded-large bg-surface-container-high' },
      h('div', { class: 'relative z-1 flex min-h-11 select-none items-center gap-0.5 pl-4 pr-1.5 font-sans' },
        h('span', { class: 'min-w-0 flex-1 truncate text-label-large-emphasized text-on-surface', text: LANGUAGE_NAMES[language?.toLowerCase()] || language || 'Code' }), tools, onCopy && copyButton(() => onCopy(text))),
      pre, short && !marked.length && rows.length > LONG_CODE && h('div', { class: 'px-2 py-1' }, cutShort(pre, { label: `Show all ${rows.length} lines`, height: 'max-h-96' })));
    const paint = (coloured) => {
      if (!coloured) return;
      coloured.forEach((line, i) => { if (!isMarked(i)) words[i].replaceChildren(...line); });
      pre.classList.add('coloured');
    };
    if (language) root.M3.colourCode?.(text, language).then(paint, () => paint(null));
    return box;
  }

  function progressLine({ label, value, of = 100 } = {}) {
    const said = of === 100 ? `${value}%` : `${value.toLocaleString('en-US')} of ${of.toLocaleString('en-US')}`;
    return h('div', { class: 'flex min-w-0 flex-col gap-2 font-sans text-body-medium' },
      h('div', { class: 'flex flex-wrap justify-between gap-x-3' }, h('span', { class: 'min-w-0 text-on-surface wrap-anywhere', text: label }), h('span', { class: 'tabular-nums text-on-surface-variant', text: said })),
      linearProgress({ value, max: of, label: `${label}: ${said}` }));
  }

  function choiceField({ label, options = [], many = false, picked = [], onPick } = {}) {
    const on = new Set(picked);
    const pick = (name, yes) => {
      if (!many) on.clear();
      if (yes) on.add(name); else on.delete(name);
      onPick?.([...on]);
    };
    const tick = (name) => h('label', { class: 'flex min-h-10 cursor-pointer items-center gap-2 text-body-medium text-on-surface' },
      checkbox({ label: name, checked: on.has(name), onChange: (yes) => pick(name, yes) }), h('span', { class: 'min-w-0 wrap-anywhere', text: name }));
    const at = options.indexOf(picked[0]);
    const rows = many ? h('div', { role: 'group', 'aria-label': label, class: 'flex flex-col gap-2' }, options.map(tick))
      : radioList({ label, options, selected: at < 0 ? null : at, onChange: (i) => pick(options[i], true) });
    const el = h('div', { class: 'flex min-w-0 flex-col gap-2 font-sans' }, h('div', { class: 'text-label-large text-on-surface', text: label }), rows);
    el.input = { get value() { return options.filter((name) => on.has(name)).join(', ') || 'none'; } };
    return el;
  }

  Object.assign(root.M3, { codeBlock, cutShort, progressLine, choiceField });
})(window);
