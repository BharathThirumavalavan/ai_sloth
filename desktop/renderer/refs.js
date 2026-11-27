'use strict';
// The task's own links in chat, notes and reports (md.js makes them): path/to/file.ts:234 and :234-236 open that file at that
// line in the editor beside the chat, the lines lit for a moment; comment:k12 opens the file at that review comment; note:n4 and
// doc:the-slug open a note or a doc (the Notes part registers how: REFS.open). A path is a link only when the file exists in
// the task's folder (bridge files_exist); the other words are links as soon as they are drawn. Text only: nothing is ever markup.
// Loaded after docs.js and comments.js, whose editors and comments it uses.

const REFS = { exists: new Map(), asking: false, queued: new Set(), open: {} /* kind -> (id) => opens it, by the Notes part */ };

// the file in the editor group beside the chat (the next group, else a new one to its right), at its line, the lines lit
function openFileBeside(path, line = null, end = null) {
  const key = `file:${path}`, tab = { kind: 'file', key, path }, chat = Layout.groupOf(S.layout, 'chat');
  const other = S.layout.groups.find((g) => g.id !== chat?.id);
  D.reveal = line && { key, line };
  repaint(key);
  if (other || !chat) setLayout(Layout.open(S.layout, tab, other ? { group: other.id } : {}));
  else setLayout(Layout.split(Layout.open(S.layout, tab, { group: chat.id }), chat.id, key, 'right', { moveIt: true }));
  if (line) lightLines(key, line, end || line);
}
// once the editor shows the file: the cursor on the line, the line in the middle, a band over the lines for two seconds
async function lightLines(key, line, end) {
  for (let i = 0; i < 40; i++) {
    const g = [...G.values()].find((x) => x.codeKey === key && x.code?.getModel());
    if (g) {
      const ed = g.code, last = Math.min(end, ed.getModel().getLineCount());
      ed.setPosition({ lineNumber: Math.min(line, last), column: 1 });
      ed.revealLineInCenter(Math.min(line, last));
      const band = ed.createDecorationsCollection([{ range: new monaco.Range(line, 1, last, 1), options: { isWholeLine: true, className: 'bg-deep' } }]);
      setTimeout(() => band.clear(), 2000);
      return;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
}

function openRef(ref) {
  const [kind, id] = [ref.slice(0, ref.indexOf(':')), ref.slice(ref.indexOf(':') + 1)];
  if (kind === 'comment') {
    const c = CM.list.find((x) => x.id === id);
    if (!c) return status(`✗ Comment ${id} is not there.`, 'bad');
    if (!CM_SHOWN.includes(c.status)) status(`Comment ${id} is ${c.status.replace('_', ' ')}: ${c.body.slice(0, 80)}`);  // no longer on its line, but its file opens
    return openFileBeside(c.file, c.line, c.end_line);
  }
  if (REFS.open[kind]) return REFS.open[kind](id);
  return status(`✗ ${kind === 'note' ? 'Notes' : 'Docs'} cannot be opened here yet.`, 'bad');
}

// the words drawn in the page that are links: every comment:, note: and doc: word now, a path once its file is known to be there
let marking = 0;
function markRefs() {
  const paths = [];
  for (const el of document.querySelectorAll('.ref:not([data-marked]), .fileref:not([data-marked])')) {
    if (el.classList.contains('ref')) { el.dataset.marked = ''; makeLink(el, `Open ${el.dataset.ref}`); continue; }
    const have = REFS.exists.get(el.dataset.path);
    if (have === undefined) { paths.push(el.dataset.path); continue; }
    el.dataset.marked = '';
    if (have) makeLink(el, `Open ${el.dataset.path}, line ${el.dataset.line}`);
  }
  if (paths.length) askExists(paths);
}
function makeLink(el, title) { el.classList.add('link'); el.setAttribute('role', 'link'); el.tabIndex = 0; el.title = title; }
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
  const go = (e) => {
    const file = e.target.closest?.('.fileref.link'), ref = e.target.closest?.('.ref.link');
    if (file) { e.preventDefault(); openFileBeside(file.dataset.path, Number(file.dataset.line), Number(file.dataset.end) || null); }
    else if (ref) { e.preventDefault(); openRef(ref.dataset.ref); }
  };
  document.addEventListener('click', go);
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches?.('.fileref.link, .ref.link')) go(e); });
  markRefs();
});
