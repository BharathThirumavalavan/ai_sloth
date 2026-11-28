'use strict';
// The task's own links in chat, notes and reports (md.js makes them): path/to/file.ts:234 and :234-236 open that file at that
// line in the editor beside the chat; comment:k12 opens the file at that review comment; note:n4 and
// doc:the-slug open a note or a doc (the Notes part registers how: REFS.open); msg:u12 goes to that chat message. A path is a link only
// when the file exists in the task's folder (bridge files_exist), a msg: only when the chat holds that message; the other words are
// links as soon as they are drawn. Text only: nothing is ever markup. Loaded after docs.js and comments.js, whose editors and comments it uses.

const REFS = { exists: new Map(), asking: false, queued: new Set(), band: null, open: { msg: goToMessage } /* kind -> (id) => opens it */ };

// beside the chat, so the chat stays in view; background (a ctrl+click): a tab there that is not shown, the keyboard left where it was
const howOpened = (e) => ({ background: !!(e?.ctrlKey || e?.metaKey) });
function openBeside(tab, { background = false } = {}) {
  const was = S.layout, chat = Layout.groupOf(was, 'chat'), other = was.groups.find((g) => g.id !== chat?.id);
  repaint(tab.key);
  let next;
  if (other || !chat) next = Layout.open(was, tab, other ? { group: other.id } : {});
  else {
    const split = Layout.split(Layout.open(was, tab, { group: chat.id }), chat.id, tab.key, 'right', { moveIt: true });
    next = { ...Layout.activate(split, chat.id, chat.active), focus: split.focus };  // the chat's group shows what it showed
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
    if (!c) return status(`✗ Comment ${id} is not there.`, 'bad');
    if (!CM_SHOWN.includes(c.status)) status(`Comment ${id} is ${c.status.replace('_', ' ')}: ${c.body.slice(0, 80)}`);  // no longer on its line, but its file opens
    return openFileBeside(c.file, c.line, c.end_line, how);
  }
  if (REFS.open[kind]) return REFS.open[kind](id, how);
  return status(`✗ ${kind === 'note' ? 'Notes' : 'Docs'} cannot be opened here yet.`, 'bad');
}
// a link chip a component made ({ kind, ref }, as linkify gives it): a path:line, or one of the words above
function openChip({ kind, ref }, e) {
  if (kind !== 'path') return openRef(`${kind}:${ref}`, howOpened(e));
  const [, path, line] = /^(.*):(\d+)$/.exec(ref);
  return openFileBeside(path, Number(line), null, howOpened(e));
}
const inChat = (ref) => !ref.startsWith('msg:') || !!document.querySelector(`#items [data-msg="${ref.slice(4)}"]`);

// a path becomes a link chip only once its file is known to be there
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
}
// the chip keeps the word's class and data, by which the page and its tests find it
function makeLink(el) {
  const { ref, path, line, end } = el.dataset, kind = ref ? ref.slice(0, ref.indexOf(':')) : 'path';
  const chip = M3.linkChip({ kind, ref: ref ? ref.slice(kind.length + 1) : el.textContent,
    onClick: (_, e) => (ref ? openRef(ref, howOpened(e)) : openFileBeside(path, Number(line), Number(end) || null, howOpened(e))) });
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
