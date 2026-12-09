'use strict';

const REFS = { exists: new Map(), asking: false, queued: new Set(), band: null, opened: null, read: window.sloth?.address, open: { msg: goToMessage,
  decision: (id, how) => openAddress(`decision:${id}`, how), activity: (id, how) => openAddress(`activity:${id}`, how), progress: () => openProgress() } };

async function openAddress(address, how = {}) {
  const r = REFS.read ? await REFS.read(address).catch(() => null) : null;
  if (!r?.ok) return status(r?.status || `This ${address.slice(0, address.indexOf(':'))} can't be opened yet`, 'bad');
  REFS.opened = { address, ...r };
  for (const el of document.querySelectorAll('#items [data-activity]')) {
    if (el.dataset.link === address) el.setAttribute('aria-current', 'true'); else el.removeAttribute('aria-current');
  }
  return openBeside({ kind: 'progress', key: 'progress' }, how);
}

const howOpened = (e) => ({ background: !!(e?.ctrlKey || e?.metaKey) });
function openBeside(tab, { background = false, preview = false } = {}) {
  const was = S.layout, chat = Layout.groupOf(was, 'chat'), other = was.groups.find((g) => g.id !== chat?.id), temporary = preview && !background;
  repaint(tab.key);
  let next;
  if (other || !chat) next = Layout.open(was, tab, { ...(other && { group: other.id }), preview: temporary });
  else {
    const split = Layout.split(Layout.open(was, tab, { group: chat.id }), chat.id, tab.key, 'right', { moveIt: true });
    const fresh = temporary && !chat.tabs.some((t) => t.key === tab.key);
    next = { ...Layout.activate(fresh ? Layout.makeTemporary(split, split.focus, tab.key) : split, chat.id, chat.active), focus: split.focus };
  }
  if (background) next = { ...(other ? Layout.activate(next, other.id, other.active) : next), focus: was.focus };
  return setLayout(next);
}
function openFileBeside(path, line = null, end = null, how = {}) {
  const key = `file:${path}`;
  D.reveal = line && { key, line };
  openBeside({ kind: 'file', key, path }, how);
  if (line && !how.background) lightLines(key, line, end || line);
}
async function lightLines(key, line, end) {
  REFS.band?.();
  for (let i = 0; i < 40; i++) {
    const g = [...G.values()].find((x) => x.codeKey === key && x.code?.getModel() && activeTab(x.id)?.key === key);
    if (g) {
      const ed = g.code, last = Math.min(end, ed.getModel().getLineCount());
      ed.setPosition({ lineNumber: Math.min(line, last), column: 1 });
      ed.revealLineInCenter(Math.min(line, last));
      ed.focus();
      const band = ed.createDecorationsCollection([{ range: new monaco.Range(line, 1, last, 1), options: { isWholeLine: true, className: 'bg-deep', marginClassName: 'bg-deep border-l-3 border-primary' } }]);
      const moved = ed.onDidChangeCursorPosition((e) => { if (e.position.lineNumber < line || e.position.lineNumber > last) REFS.band(); });
      REFS.band = () => { band.clear(); moved.dispose(); REFS.band = null; };
      return;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
}

function openRef(ref, how = {}) {
  const [kind, id] = [ref.slice(0, ref.indexOf(':')), ref.slice(ref.indexOf(':') + 1)];
  if (kind === 'comment') {
    const c = CM.list.find((x) => x.id === id);
    if (!c) return status('This comment is not there any more', 'bad');
    if (!CM_SHOWN.includes(c.status)) status(`Comment ${id} is ${c.status.replace('_', ' ')}: ${c.body.slice(0, 80)}`);
    return openFileBeside(c.file, c.line, c.end_line, how);
  }
  if (REFS.open[kind]) return REFS.open[kind](id, how);
  return status(`${kind === 'note' ? 'Notes' : 'Docs'} can't be opened here yet`, 'bad');
}
function openChip({ kind, ref }, e) {
  if (kind !== 'path') return openRef(`${kind}:${ref}`, howOpened(e));
  const [, path, line, end] = /^(.*):(\d+)(?:-(\d+))?$/.exec(ref);
  return openFileBeside(path, Number(line), Number(end) || null, { ...howOpened(e), preview: true });
}
const inChat = (ref) => !ref.startsWith('msg:') || !!document.querySelector(`#items [data-msg="${ref.slice(4)}"]`);

let marking = 0;
function markRefs() {
  const paths = [];
  for (const el of document.querySelectorAll('span.ref, span.fileref:not([data-marked])')) {
    if (el.classList.contains('ref')) { if (inChat(el.dataset.ref)) makeLink(el); continue; }
    const have = REFS.exists.get(el.dataset.path);
    if (have === undefined) { paths.push(el.dataset.path); continue; }
    el.dataset.marked = '';
    if (have) makeLink(el);
  }
  if (paths.length) askExists(paths);
  for (const el of document.querySelectorAll('#items .note-body span.link[data-href^="http"]')) {
    const href = el.dataset.href;
    el.replaceWith(M3.linkChip({ kind: 'web', ref: href, label: el.textContent, onClick: () => api.open(href) }));
  }
}
function makeLink(el) {
  const { ref, path, line, end } = el.dataset, kind = ref ? ref.slice(0, ref.indexOf(':')) : 'path';
  const label = ref && (el.textContent !== ref ? el.textContent : document.querySelector(`#items [data-activity][data-link="${ref}"]`)?.children[1]?.textContent);
  const chip = M3.linkChip({ kind, ref: ref ? ref.slice(kind.length + 1) : el.textContent, label,
    onClick: (_, e) => (ref ? openRef(ref, howOpened(e)) : openFileBeside(path, Number(line), Number(end) || null, { ...howOpened(e), preview: true })) });
  chip.classList.add(el.className);
  Object.assign(chip.dataset, el.dataset);
  el.replaceWith(chip);
}
async function askExists(paths) {
  for (const p of paths) REFS.queued.add(p);
  if (REFS.asking) return;
  REFS.asking = true;
  while (REFS.queued.size) {
    const batch = [...REFS.queued].slice(0, 50);
    batch.forEach((p) => REFS.queued.delete(p));
    const r = await api.call('files_exist', { paths: batch });
    for (const p of batch) REFS.exists.set(p, !!r?.exist?.[p]);
  }
  REFS.asking = false;
  markRefs();
}

addEventListener('DOMContentLoaded', () => {
  new MutationObserver(() => { cancelAnimationFrame(marking); marking = requestAnimationFrame(markRefs); }).observe(document.body, { childList: true, subtree: true });
  markRefs();
});
