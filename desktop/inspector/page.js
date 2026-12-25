const Inspector = (() => {
  const { h } = M3;
  const IN = { layer: null, marks: [], tool: 'point', notes: [], badge: null, mode: 'inspect' };
  const LINE = 4, KEY = 'ctrl+shift+i';
  const MODE = { inspect: ['Inspect', 'ads_click'], tour: ['Tour', 'tour'] };
  const TOOLS = [['point', 'ads_click', 'Point at a part'], ['draw', 'draw', 'Draw on the screen']];

  async function ask(what, args) {
    const r = await api.inspector(what, args);
    if (r?.notes) { IN.notes = r.notes; paintBadge(); }
    if (r && !r.ok) status(r.status || 'Not done: no answer', 'bad');
    return r;
  }

  const drawn = () => new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); });
  async function markWithout(menu) {
    menu.style.display = 'none';
    await drawn();
    return mark();
  }
  function badgeMenu() {
    const menu = M3.menu({ label: MODE[IN.mode][0], items: [
    { label: `Mark something (${KEY})`, icon: 'ads_click', onClick: () => markWithout(menu) },
    { label: `See the notes (${IN.notes.length})`, icon: 'rate_review', onClick: showNotes },
    IN.mode === 'inspect' && { label: `Submit review (${plural(IN.notes.length, 'note')})`, icon: 'task', onClick: finish }].filter(Boolean) });
    menu.open(IN.badge);
  }
  function paintBadge() {
    const [words, icon] = MODE[IN.mode], count = IN.notes.length || '';
    IN.badge?.remove();
    IN.badge = FeedbackCard.own(M3.barItem('inspect-badge', `${words} mode: ${plural(IN.notes.length, 'open note')}`, [M3.icon(icon, { size: 12 }), words, count], 'link', badgeMenu));
    Object.assign(IN.badge.dataset, { inspectBadge: '' });
    IN.badge.style.setProperty('-webkit-app-region', 'no-drag');
    IN.badge.classList.add('self-center', 'rounded-full', 'bg-primary-container', 'text-on-primary-container');
    document.querySelector('#brand').after(IN.badge);
  }

  function selectorOf(el) {
    const parts = [];
    for (let at = el; at && at !== document.body; at = at.parentElement) {
      if (at.id) { parts.unshift(`#${CSS.escape(at.id)}`); break; }
      parts.unshift(`${at.localName}:nth-child(${[...at.parentElement.children].indexOf(at) + 1})`);
    }
    return parts.join(' > ');
  }
  function partAt(x, y) {
    const under = document.elementsFromPoint(x, y).find((el) => !IN.layer.contains(el));
    return under?.closest('button, a, input, textarea, [role], li, h1, h2, h3, p') || under || document.body;
  }
  function wordsOf(el) {
    const copy = el.cloneNode(true);
    copy.querySelectorAll('.icon').forEach((icon) => icon.remove());
    return (el.getAttribute('aria-label') || copy.textContent).trim().replace(/\s+/g, ' ').slice(0, 120);
  }
  function placeOf(el, how) {
    const r = el.getBoundingClientRect();
    return { how, selector: selectorOf(el), text: wordsOf(el), box: [r.left, r.top, r.width, r.height] };
  }

  function drawMarks(ctx, colour) {
    Object.assign(ctx, { strokeStyle: colour, lineWidth: LINE, lineCap: 'round', lineJoin: 'round' });
    for (const { line, place } of IN.marks) {
      ctx.beginPath();
      if (line) line.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      else ctx.roundRect(...place.box, 8);
      ctx.stroke();
    }
  }
  function canvasOf(scale) {
    const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(innerWidth * scale), height: Math.round(innerHeight * scale) });
    canvas.getContext('2d').scale(scale, scale);
    return canvas;
  }
  function pictureOf(frame) {
    const canvas = canvasOf(frame.naturalWidth / innerWidth), ctx = canvas.getContext('2d');
    ctx.drawImage(frame, 0, 0, innerWidth, innerHeight);
    drawMarks(ctx, cssHex('color-green'));
    return canvas.toDataURL('image/png');
  }

  function wireSheet(sheet, hover, changed) {
    const ctx = sheet.getContext('2d'), colour = cssHex('color-green');
    const paint = () => { ctx.clearRect(0, 0, innerWidth, innerHeight); drawMarks(ctx, colour); changed(); };
    let line = null;
    sheet.addEventListener('pointermove', (e) => {
      if (line) { line.push([e.clientX, e.clientY]); return paint(); }
      hover.hidden = IN.tool !== 'point';
      const r = partAt(e.clientX, e.clientY).getBoundingClientRect();
      return Object.assign(hover.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    });
    sheet.addEventListener('pointerdown', (e) => {
      if (IN.tool === 'point') { IN.marks.push({ place: placeOf(partAt(e.clientX, e.clientY), 'at') }); return paint(); }
      line = [[e.clientX, e.clientY]];
      return IN.marks.push({ line });
    });
    sheet.addEventListener('pointerup', () => {
      if (!line) return;
      const middle = (i) => { const at = line.map((p) => p[i]); return (Math.min(...at) + Math.max(...at)) / 2; };
      IN.marks.at(-1).place = placeOf(partAt(middle(0), middle(1)), 'drawn round');
      line = null;
      paint();
    });
    return paint;
  }

  function moveCard() {
    const { classList } = IN.layer.querySelector('[data-feedback-card]');
    classList.toggle('top-12', classList.contains('bottom-10'));
    classList.toggle('bottom-10', !classList.contains('top-12'));
  }

  function toolBar(undo) {
    const tools = TOOLS.map(([id, icon, label]) => withId(M3.iconButton({ icon, label, variant: 'filled', size: 32, toggle: true, selected: id === IN.tool, onClick: () => {
      IN.tool = id;
      tools.forEach((b, i) => b.set({ selected: TOOLS[i][0] === id }));
    } }), null, { 'data-inspect-tool': id }));
    const back = withId(M3.iconButton({ icon: 'undo', label: 'Undo the last mark', size: 32, disabled: true, onClick: undo }), null, { 'data-inspect-undo': '' });
    const side = withId(M3.iconButton({ icon: 'swap_vert', label: 'Move this card up or down', size: 32, onClick: moveCard }), null, { 'data-inspect-side': '' });
    return { back, el: h('div', { role: 'toolbar', 'aria-label': 'Mark the screen', class: 'flex gap-2' }, tools, back, side) };
  }

  const pageName = () => { const tab = activeTab(); return [tab && tabKind(tab).name(tab), document.querySelector('#view-settings:not([hidden]) h1')?.textContent].filter(Boolean).join(', '); };
  const placeLines = () => (IN.marks.length ? IN.marks.filter((m) => m.place).map((m, i) => h('span', { class: 'truncate', text: `${i + 1}. ${m.place.text || m.place.selector}` }))
    : [h('span', { text: 'Click a part of the screen, or pick the pen and draw round it.' })]);

  function markCard(frame) {
    const words = M3.textField({ label: 'What should change?', placeholder: 'Type here. A mark can also be saved without words', rows: 2, onInput: () => ready() });
    const send = withId(M3.button({ label: 'Save note', size: 40, disabled: true, onClick: () => save(frame, words.input.value) }), null, { 'data-inspect-save': '' });
    const bar = toolBar(() => { IN.marks.pop(); card.repaint(); });
    const title = `Feedback on ${pageName() || 'this screen'}`;
    const card = FeedbackCard.make({ mode: `${MODE[IN.mode][0]} feedback`, title, about: placeLines(), children: [bar.el, words], actions: [M3.button({ label: 'Cancel (Esc)', variant: 'text', size: 40, onClick: close }), send] });
    const ready = () => { send.disabled = !words.input.value.trim() && !IN.marks.length; };
    card.changed = () => { bar.back.disabled = !IN.marks.length; card.set({ title, about: placeLines() }); ready(); };
    card.words = words.input;
    return card;
  }

  async function mark() {
    if (IN.layer) return;
    const frame = Object.assign(new Image(), { src: await api.inspector('picture'), alt: '', className: 'absolute inset-0 size-full' });
    await frame.decode();
    IN.marks = [];
    const sheet = withId(canvasOf(devicePixelRatio), null, { class: 'absolute inset-0 size-full touch-none cursor-crosshair', 'data-inspect-sheet': '' });
    const hover = h('div', { class: 'pointer-events-none absolute box-border rounded-small border-2 border-primary', hidden: true });
    const card = markCard(frame);
    card.repaint = wireSheet(sheet, hover, card.changed);
    card.classList.add('absolute', 'left-6', 'bottom-10', 'w-96');
    IN.layer = FeedbackCard.own(h('div', { popover: 'manual', role: 'dialog', 'aria-label': 'Mark the screen', 'data-inspect': '',
      class: 'fixed inset-0 m-0 size-full max-h-none max-w-none overflow-hidden border-0 bg-surface p-0' }, frame, sheet, hover, card));
    for (const kind of ['keydown', 'pointerdown', 'mousedown', 'click']) IN.layer.addEventListener(kind, (e) => e.stopPropagation());
    ([...document.querySelectorAll('dialog:modal')].at(-1) || document.body).append(IN.layer);
    IN.layer.showPopover();
    card.words.focus();
  }
  function close() {
    IN.layer?.remove();
    IN.layer = null;
  }

  async function save(frame, words) {
    const places = IN.marks.filter((m) => m.place).map(({ place: { how, selector, text } }) => ({ how, selector, text }));
    const page = pageName(), title = [page, places[0]?.text.slice(0, 60)].filter(Boolean).join(': ');
    const r = await ask('save', { kind: 'inspect', page, title, words, places, picture: pictureOf(frame) });
    if (!r?.ok) return;
    close();
    status(`Note ${r.note.id} is saved`, 'ok');
  }

  function openBox(headline, body, actions, hook) {
    const box = FeedbackCard.own(M3.dialog({ icon: 'rate_review', headline, onClose: () => box.remove(), actions: [M3.button({ label: 'Close', variant: 'text', size: 40, onClick: () => box.closeDialog() }), ...actions] }));
    box.dataset[hook] = '';
    box.panel.insertBefore(body, box.panel.lastElementChild);
    box.openDialog();
    FeedbackCard.own(box);
  }
  function showNotes() {
    const list = h('div', { class: 'max-h-96 overflow-y-auto' });
    const remove = async (id) => { await ask('remove', { number: id }); paint(); };
    const paint = () => list.replaceChildren(IN.notes.length ? M3.segmentedList({ label: 'Notes', items: IN.notes.map((n) => ({ icon: n.kind === 'tour' ? 'tour' : 'ads_click', title: n.words || n.title, text: n.words && n.title,
      badge: withId(M3.iconButton({ icon: 'delete', label: `Delete note ${n.id}`, onClick: () => remove(n.id) }), null, { 'data-inspect-delete': n.id }) })) })
      : h('p', { class: 'm-0 text-body-medium text-on-surface-variant', text: `No open notes. Press ${KEY} to mark something.` }));
    paint();
    openBox('Your open notes', list, [], 'inspectNotes');
  }
  async function finish() {
    if (!IN.notes.length) return status(`There is nothing to report yet. Press ${KEY} to mark something.`, 'bad');
    const r = await ask('report', { title: `Review of ${S.info.app}` });
    if (!r?.ok) return null;
    const { file, summary } = r.report, copy = async () => { await api.copy(`Read my review of ${S.info.app} and fix what it says: ${file}`); status('Copied. Paste it into any Claude session', 'ok'); };
    return openBox('Your review is submitted', h('div', { class: 'flex flex-col gap-2 text-body-medium text-on-surface-variant' }, h('span', { text: `${summary}.` }), h('span', { class: 'break-all font-mono text-code', text: file })),
      [M3.button({ label: 'Open', variant: 'tonal', size: 40, onClick: () => api.inspector('open', { file }) }), M3.button({ label: 'Copy for Claude', icon: 'content_copy', size: 40, onClick: copy })], 'inspectReport');
  }

  function start(mode) {
    IN.mode = mode;
    paintBadge();
    addEventListener('keydown', (e) => {
      const leave = IN.layer && e.key === 'Escape';
      if (!leave && keyOf(e) !== KEY) return;
      e.preventDefault();
      e.stopPropagation();
      if (IN.layer) close(); else mark();
    }, true);
    return ask('list');
  }

  return { start, mark, close, showNotes, finish };
})();
