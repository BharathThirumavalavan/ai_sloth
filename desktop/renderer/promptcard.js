'use strict';

const PC_START = ['Goal', 'Context', 'Output'];
const PC_MORE = ['Case', 'Done when', 'Scope', 'Constraints', 'Examples', 'Out of scope'];
const pcFresh = () => PC_START.map((title) => ({ title, text: '', files: [] }));
const PC = { open: false, sections: pcFresh(), el: null, list: null, slot: null, add: null, send: null, closeMenu: null };

const pcTo = (s) => ({ list: s.files, paint: () => s.paint?.() });
const pcMarkdown = () => PC.sections.filter((s) => s.text.trim()).map((s) => `## ${s.title}\n${s.text.trim()}`).join('\n\n');
const pcCloseMenu = () => { const close = PC.closeMenu; PC.closeMenu = null; close?.(); };
const pcReady = () => { PC.send.disabled = !PC.sections.some((s) => s.text.trim()); };

function pcSection(s, i) {
  const field = M3.chipField({ label: s.title, value: s.text, onInput: (v) => { s.text = v; pcReady(); },
    end: M3.iconButton({ icon: 'attach_file', label: 'Attach files', onClick: () => pickFiles(pcTo(s)) }) });
  s.paint = () => field.setChips(s.files.map((a) => M3.inputChip({ label: a.name, icon: a.busy ? 'hourglass_empty' : kindIcon(a), onRemove: () => removeAttachment(a, pcTo(s)) })));
  s.paint();
  const words = h('span', { class: 'min-w-0 truncate rounded-extra-small text-label-medium text-on-surface-variant outline-primary focus-visible:outline-2', text: s.title });
  const row = h('div', { class: 'group/title flex h-6 min-w-0 items-center gap-1' }, words);
  if (i) {
    const del = withId(M3.iconButton({ icon: 'delete', label: 'Delete section', onClick: () => pcDelete(i) }), null,
      { class: 'opacity-0 group-hover/title:opacity-100 group-focus-within/title:opacity-100' });
    const rename = () => {
      const f = M3.textField({ label: 'Section title', value: s.title, variant: 'inline' });
      let done = false;
      const end = (keep) => {
        if (done) return;
        done = true;
        if (keep && f.input.value.trim()) s.title = field.input.ariaLabel = words.textContent = f.input.value.trim();
        row.replaceChildren(words, del);
      };
      f.input.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); end(e.key === 'Enter'); words.focus(); }
      });
      f.input.addEventListener('blur', () => end(true));
      row.replaceChildren(h('div', { class: 'flex w-48' }, f));
      f.input.focus();
      f.input.select();
    };
    withId(words, null, { tabindex: '0', role: 'button', class: 'cursor-text' });
    Object.assign(words, { onclick: rename, onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); rename(); } } });
    row.append(del);
  }
  return h('div', { class: 'flex flex-col gap-1', 'data-section': String(i) }, row, field);
}

function pcPaint(focus = null) {
  PC.list.replaceChildren(...PC.sections.map(pcSection));
  pcReady();
  if (focus !== null) PC.list.querySelector(`[data-section="${focus}"] textarea`)?.focus();
}

function pcDelete(i) {
  const [gone] = PC.sections.splice(i, 1);
  pcPaint();
  PC.add.focus();
  status(`Deleted ${gone.title}.`, 'ok', { action: 'Undo', ms: 10000, onAction: () => { PC.sections.splice(i, 0, gone); if (PC.open) pcPaint(); } });
}

function pcAdding() {
  const f = M3.textField({ label: 'New section title', variant: 'inline' }), box = h('div');
  let at = 0, rows = [];
  const stop = () => {
    pcCloseMenu();
    PC.slot.replaceChildren();
    PC.add.hidden = false;
  };
  const choose = (title) => {
    if (!title) return;
    stop();
    PC.sections.push({ title, text: '', files: [] });
    pcPaint(PC.sections.length - 1);
  };
  const paint = () => {
    const t = f.input.value.trim(), have = new Set(PC.sections.map((s) => s.title.toLowerCase()));
    const hits = PC_MORE.filter((x) => !have.has(x.toLowerCase()) && x.toLowerCase().includes(t.toLowerCase()));
    const custom = t && !have.has(t.toLowerCase()) && !hits.some((x) => x.toLowerCase() === t.toLowerCase()) ? t : null;
    rows = custom ? [...hits, custom] : hits;
    at = Math.max(0, Math.min(at, rows.length - 1));
    const items = hits.map((x) => ({ label: x, onClick: () => choose(x) }));
    if (custom) items.push(...(hits.length ? ['divider'] : []), { label: `Add “${custom}” as a new section`, icon: 'add', onClick: () => choose(custom) });
    box.replaceChildren(...(items.length ? [M3.menu({ label: 'Section titles', items })] : []));
    box.querySelectorAll('[role=menuitem]')[at]?.setAttribute('data-state', 'hover');
  };
  f.input.addEventListener('input', () => { at = 0; paint(); });
  f.input.addEventListener('keydown', (e) => {
    const move = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (move) { at = rows.length ? (at + move + rows.length) % rows.length : 0; paint(); } else if (e.key === 'Enter') choose(rows[at]);
    else if (e.key === 'Escape') { stop(); PC.add.focus(); } else return;
    e.preventDefault();
    e.stopPropagation();
  });
  f.input.addEventListener('blur', (e) => { if (!box.contains(e.relatedTarget)) stop(); });
  PC.add.hidden = true;
  PC.slot.replaceChildren(h('div', { class: 'flex w-48' }, f));
  paint();
  PC.closeMenu = M3.popover(box, f.input, { side: 'below', onClose: () => { if (PC.closeMenu) { PC.closeMenu = null; stop(); } } });
  f.input.focus();
}

async function pcSend() {
  PC.send.disabled = true;
  if (await submit({ text: pcMarkdown(), attachments: PC.sections.flatMap((s) => s.files) }) === true) {
    PC.sections = pcFresh();
    closePromptCard();
  } else if (PC.open) pcReady();
}

function closePromptCard() {
  PC.open = false;
  pcCloseMenu();
  if (PC.el?.contains(document.activeElement)) msg.focus();
  PC.el?.remove();
  PC.el = null;
}

function openPromptCard() {
  PC.open = true;
  PC.list = h('div', { class: 'flex flex-col gap-3' });
  PC.slot = h('div');
  PC.add = M3.button({ label: 'Add section', variant: 'quiet', icon: 'add', onClick: pcAdding });
  PC.send = M3.button({ label: 'Send', variant: 'filled', icon: 'send', disabled: true, onClick: pcSend });
  PC.el = withId(M3.card({ variant: 'filled-high', children: [h('div', { class: 'relative flex flex-col gap-3' },
    h('span', { class: 'absolute -right-1 -top-1 z-1 flex' }, M3.iconButton({ icon: 'close', label: 'Close (Esc)', onClick: closePromptCard })), PC.list, PC.slot,
    h('div', { class: 'flex items-center gap-2' }, PC.add, h('span', { class: 'flex-1' }), PC.send))] }), 'chat-prompt', { role: 'region', 'aria-label': 'Prompt card' });
  PC.el.classList.add('absolute', 'inset-x-0', 'bottom-full', 'z-20', 'mb-1', 'max-h-120', 'overflow-auto', 'shadow-level-2');
  PC.el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); closePromptCard(); } });
  $('#composer').prepend(PC.el);
  pcPaint(0);
}
