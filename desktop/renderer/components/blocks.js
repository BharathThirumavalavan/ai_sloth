(function (root) {
  const { h, icon, STATUS_ROLES, button, textField, statusBadge, inlineTable, card, divider, waveWhile, foldSection, pages, answerPages, codeBlock, progressLine, choiceField } = root.M3;

  const TONE_ROLE = { neutral: 'neutral', primary: 'info', good: 'success', bad: 'fail', warning: 'warn' };
  const toned = (tone) => tone && tone !== 'neutral' && STATUS_ROLES[TONE_ROLE[tone]];
  const inkOf = (tone, plain) => (toned(tone) ? toned(tone).tint : plain);
  const fillOf = (tone) => (toned(tone) ? toned(tone).box : 'bg-surface-container-highest text-on-surface');
  const TEXT = { title: 'text-title-large font-semibold', body: 'py-px text-body-medium', label: 'py-0.5 text-label-large font-semibold', quiet: 'py-0.5 text-body-small' };
  const GAP = { small: 'gap-2', large: 'gap-6' };
  const HOLDERS = new Set(['row', 'column', 'card', 'pages', 'fold']);
  const SIDE_WORDS = new Set(['label', 'quiet']);
  const KEEPS_ITS_SIZE = new Set(['icon', 'mark', 'label', 'button', 'image', 'divider']);

  function widthsIn(kids, equal) {
    if (equal) return kids.map(() => `flex-1 min-w-0 ${kids.length > 2 ? 'basis-40' : 'basis-60'}`);
    const free = kids.filter((kid) => !KEEPS_ITS_SIZE.has(kid.type));
    const grows = kids.indexOf(free.find((kid) => !SIDE_WORDS.has(kid.block.role)) || free[0]);
    return kids.map((kid, i) => {
      if (KEEPS_ITS_SIZE.has(kid.type)) return 'shrink-0 max-w-full';
      if (kid.type === 'text') return i === grows ? 'flex-1 basis-24 min-w-0' : 'max-w-full';
      return 'flex-1 basis-40 min-w-0';
    });
  }
  function alignmentOf(kids, equal) {
    const holds = (...types) => kids.some((kid) => types.includes(kid.type));
    if (equal) return 'items-stretch';
    if (holds('textbox')) return 'items-end';
    return holds('column', 'button', 'image') ? 'items-center' : 'items-start';
  }
  function row({ equal, gap }, kids) {
    const widths = widthsIn(kids, equal);
    kids.forEach((kid, i) => kid.el.classList.add(...widths[i].split(' '), ...(kid.type === 'mark' ? ['self-start'] : [])));
    return h('div', { class: `flex flex-wrap ${GAP[gap] || 'gap-3'} ${alignmentOf(kids, equal)}` }, kids.map((kid) => kid.el));
  }
  const column = ({ gap }, kids) => h('div', { class: `flex min-w-0 flex-col ${gap === 'small' ? 'gap-0.5' : GAP[gap] || 'gap-3'}` }, kids.map((kid) => kid.el));

  function cardOf({ surface = 'filled' }, kids, { deep }) {
    const el = card({ variant: surface === 'outlined' ? 'outlined' : deep % 2 ? 'filled-high' : 'filled-low', children: kids.map((kid) => kid.el) });
    if (!deep) el.classList.replace('rounded-medium', 'rounded-large');
    el.classList.replace('gap-1', 'gap-3');
    el.classList.add('min-w-0');
    return el;
  }

  const titleIn = (el) => (el.querySelector('[data-text="title"]') || el.querySelector('[data-text]'))?.textContent;
  function pagesOf(_, kids, { node, answering, askAt }) {
    if (node !== answering) return pages({ pages: kids.map((kid) => kid.el) });
    for (const kid of kids) if (kid.type === 'card' || kid.type === 'column') kid.el.lastElementChild.classList.add('mt-auto');
    return askAt(kids.map((kid, i) => ({ el: kid.el, title: titleIn(kid.el) || `Page ${i + 1}`, asks: kid.presses > 0 })));
  }

  function flowBox(box, arrives, { words }) {
    const { text, tone, arrow } = typeof box === 'string' ? { text: box } : box;
    return h('div', { role: 'listitem', class: 'flex min-w-0 flex-1 items-center gap-1.5' },
      arrives && h('span', { class: 'flex max-w-20 shrink-0 flex-col items-center text-center text-label-small text-on-surface-variant' }, arrow, icon('arrow_forward', { size: 16 })),
      h('div', { class: `box-border flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-medium px-2 py-1.5 text-center text-label-medium font-semibold ${fillOf(tone)}` },
        toned(tone) && tone !== 'primary' && icon(toned(tone).glyph, { size: 16, cls: toned(tone).tint }), h('span', { class: 'min-w-0 wrap-anywhere' }, words(text))));
  }
  const flow = ({ boxes }, _kids, ctx) => h('div', { role: 'list', 'data-flow': '', class: 'flex min-w-0 flex-wrap items-stretch gap-1.5' }, boxes.map((step, i) => h('div', { class: 'flex min-w-0 flex-1 basis-24 flex-col gap-1.5' },
    [step].flat().map((box) => flowBox(box, i > 0, ctx)))));

  // The font draws a name it knows as one square glyph, and any other name as its letters.
  function knownIcon(name) {
    const face = '24px "Material Symbols Rounded"', pen = document.createElement('canvas').getContext('2d');
    pen.font = face;
    return !document.fonts.check(face) || Math.round(pen.measureText(name).width) <= 24;
  }
  function iconOf({ name, tone, says }, _kids, { beside }) {
    return h('span', { role: says && 'img', 'aria-label': says, title: says, class: `inline-flex h-6 items-center ${inkOf(tone, 'text-on-surface-variant')}` }, knownIcon(name) && icon(name, { size: beside === 'column' ? 24 : 20 }));
  }
  function label({ text, tone = 'neutral', icon: name }) {
    const el = statusBadge({ role: TONE_ROLE[tone], label: text, icon: name && knownIcon(name) ? name : null });
    el.classList.replace('rounded-full', 'rounded-small');
    return el;
  }
  function table({ columns, rows }, kids) {
    const cells = kids.map((kid) => kid.el);
    const el = inlineTable({ columns, rows: rows.map((_, r) => cells.slice(r * columns.length, (r + 1) * columns.length)) });
    el.classList.add('rounded-medium', 'bg-surface-container-low');
    return el;
  }

  const DRAW = {
    row, column, card: cardOf, pages: pagesOf, flow, table, label, icon: iconOf,
    fold: ({ text }, kids, { words }) => foldSection({ title: h('span', { class: 'wrap-anywhere' }, words(text)), body: kids.map((kid) => kid.el) }),
    code: ({ text, language, marked, tone = 'primary' }, _kids, { copy }) => codeBlock({ text, language, short: true, marked, role: TONE_ROLE[tone], onCopy: copy }),
    progress: ({ text, value, of }) => progressLine({ label: text, value, of }),
    chart: ({ picture }, _kids, { chart }) => h('div', { class: 'min-w-0' }, chart(picture)),
    choice: ({ text, options, many, picked }, _kids, { asked }) => asked(text, (kept, keep) => choiceField({ label: text, options, many, picked: kept || picked, onPick: keep })),
    text: ({ text, role = 'body', tone }, _kids, { words }) => h('div', { 'data-text': role, role: role === 'title' && 'heading', 'aria-level': role === 'title' && 3, class: `min-w-0 whitespace-pre-line wrap-anywhere ${TEXT[role]} ${inkOf(tone, role === 'quiet' ? 'text-on-surface-variant' : 'text-on-surface')}` }, words(text)),
    mark: ({ text, tone }) => h('span', { class: `grid size-6 place-items-center rounded-full text-label-small-emphasized ${fillOf(tone)}`, text }),
    divider: (_, _kids, { inRow }) => divider({ vertical: inRow }),
    image: (block, _kids, { picture }) => h('div', {}, picture(block)),
    textbox: ({ text, hint }, _kids, { asked }) => asked(text, (kept, keep) => textField({ label: hint && text, placeholder: hint || text, value: kept, onInput: keep })),
    button: ({ text, main, icon: name }, _kids, { node, presses }) => {
      const el = h('span', { class: 'flex max-w-full' });
      presses.unshift({ text, main, icon: name && knownIcon(name) ? name : null, el, page: node.page });
      return el;
    },
  };

  const childrenOf = (block) => (HOLDERS.has(block.type) ? block.items : block.type === 'table' ? block.rows.flat() : []);
  function nodesOf(tree) {
    const nodeOf = (given, parent, deep) => {
      const block = typeof given === 'string' ? { type: 'text', text: given } : given;
      if (!DRAW[block.type]) throw new Error(`There is no block called ${block.type}`);
      return { block, type: block.type, deep, page: 0, inRow: parent?.type === 'row', beside: parent?.type === 'row' && parent.block.items.some((x) => x.type === 'column') ? 'column' : null };
    };
    const tops = tree.map((block) => nodeOf(block, null, 0)), left = [...tops], nodes = [];
    while (left.length) {
      const node = left.pop();
      node.kids = childrenOf(node.block).map((block) => nodeOf(block, node, node.deep + (node.type === 'card' ? 1 : 0)));
      nodes.push(node);
      left.push(...node.kids);
    }
    for (const node of nodes.toReversed()) node.presses = node.kids.reduce((sum, kid) => sum + kid.presses, node.type === 'button' ? 1 : 0);
    const answering = nodes.find((node) => node.type === 'pages' && node.kids.filter((kid) => kid.presses).length > 1);
    for (const node of nodes) node.kids.forEach((kid, i) => { kid.page = node === answering ? i : node.page; });
    return { tops, nodes, answering };
  }

  function answerIn(said, labels) {
    const label = labels.filter((name) => said === name || said?.startsWith(`${name} — `)).toSorted((a, b) => b.length - a.length)[0];
    return { label, text: label ? said.slice(label.length + 3) : said || '' };
  }

  function drawButton({ text, main, icon: name, el }, { chosen, answered, locked, press }) {
    const made = button({ label: text, icon: chosen ? 'check' : name, variant: chosen ? 'tonal' : main && !answered ? 'filled' : 'outlined', size: 40, disabled: locked && !chosen, onClick: () => press(made) });
    made.classList.add('flex-1');
    if (chosen) made.setAttribute('aria-pressed', 'true');
    if (chosen && locked) {
      made.classList.add('pointer-events-none');
      made.tabIndex = -1;
      made.setAttribute('aria-disabled', 'true');
    }
    el.replaceChildren(made);
  }

  function blocks({ tree, words = (text) => [text], picture = ({ text }) => text, chart = ({ summary }) => summary, copy, onAnswer, draft = {}, declines, note } = {}) {
    const fields = [], presses = [], { tops, nodes, answering } = nodesOf(tree), picked = draft.picked ??= {}, typed = draft.typed ??= {};
    let sending = false, settled = null, asking = null;
    const typedOn = (page) => {
      const mine = fields.filter((field) => field.page === page);
      return mine.map(({ name, field }) => [name, field.input.value.trim()]).filter(([, said]) => said).map(([name, said]) => (mine.length > 1 ? `${name}: ${said}` : said)).join('\n');
    };
    const answerOn = (page) => settled?.[page] || { label: settled ? undefined : picked[page], text: settled ? '' : typedOn(page) };
    const send = async (answers) => {
      if (sending || settled) return;
      sending = true;
      try { await onAnswer?.(answers); } finally { sending = false; }
    };
    const paint = () => {
      for (const one of presses) {
        const { label } = answerOn(one.page);
        drawButton(one, { chosen: label === one.text, answered: !!label, locked: !!settled, press: (el) => press(one, el) });
      }
      asking?.paint();
    };
    const press = ({ text, page }, el) => {
      if (!asking) { waveWhile(el, send([{ picked: text, text: typedOn(page) }])); return; }
      if (sending || settled) return;
      picked[page] = text;
      paint();
      asking.answered(page);
    };
    const pagesAsked = () => [...new Set(presses.map((one) => one.page))].toSorted((a, b) => a - b);
    const askAt = (list) => (asking = answerPages({ pages: list, answerOn, declines, note, draft,
      onSend: () => send(pagesAsked().map((page) => ({ picked: answerOn(page).label, text: typedOn(page) }))) }));
    const askedOn = (page) => (name, make) => {
      const key = `${page}:${fields.length}`, field = make(typed[key], (value) => { typed[key] = value; });
      fields.push({ name, field, page });
      return field;
    };
    for (const node of nodes.toReversed()) node.el = DRAW[node.type](node.block, node.kids, { ...node, node, answering, askAt, words, picture, chart, copy, asked: askedOn(node.page), presses });
    for (const node of nodes) if (!node.inRow && KEEPS_ITS_SIZE.has(node.type) && node.type !== 'divider') node.el.classList.add('self-start');
    const el = h('div', { 'data-blocks': '', class: 'flex min-w-0 flex-col gap-4 font-sans tabular-nums' }, tops.map((node) => node.el));
    paint();
    el.settle = (answers) => {
      if (settled) return;
      settled = Object.fromEntries(pagesAsked().map((page, i) => [page, answerIn(answers[i], presses.filter((one) => one.page === page).map((one) => one.text))]));
      for (const { field } of fields) field.remove();
      paint();
      if (asking) asking.lock();
      else el.querySelector('[aria-pressed="true"]')?.closest('[data-page]')?.show();
    };
    return el;
  }

  Object.assign(root.M3, { blocks });
})(window);
