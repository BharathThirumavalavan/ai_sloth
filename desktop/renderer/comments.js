'use strict';
// Review comments on the code, as GitHub shows them: each open comment sits under its line in the file editor and in the
// change, with a mark in the margin (red when it blocks the Review stage), who wrote it, its severity, its words, its
// replies and the buttons that act on it. Two kinds: a review comment must end resolved, resolved by AI (accepted by
// the user), closed or cancelled, and can block; an information comment needs no action and is deleted. The record is
// the task's comments.jsonl (bridge.py comments_list, comment_add, comment_do). The Problems tab lists the open ones.
// Loaded after docs.js and problems.js, whose editors and list it joins.

const CM = { list: [], key: '', editors: new Map(), replying: null, draft: {}, adding: null, timer: 0 };
const CM_SHOWN = ['open', 'resolved_by_ai'];  // the statuses still on their line

// a Monaco editor joins here: where() says which file it shows now ({ names: [the file's names], side: 'new' | 'old' }) or null
function watchComments(ed, where) {
  CM.editors.set(ed, { where, zones: [], marks: null });
  ed.onDidChangeModel(() => paintReviewComments());
  ed.addAction({ id: 'sloth.comment-add', label: 'Add comment', contextMenuGroupId: 'navigation', contextMenuOrder: 2, run: (x) => startComment(x, 'review') });
  // "Ask in chat": the selected lines go into the message box as path:first-last, to send with a question
  ed.addAction({ id: 'sloth.ask-chat', label: 'Ask in chat', contextMenuGroupId: 'navigation', contextMenuOrder: 4, precondition: 'editorHasSelection', run: (x) => askInChat(x) });
  ed.addAction({ id: 'sloth.note-add', label: 'Add note', contextMenuGroupId: 'navigation', contextMenuOrder: 3.5, run: (x) => startComment(x, 'note') });
  ed.addAction({ id: 'sloth.comment-info', label: 'Add info', contextMenuGroupId: 'navigation', contextMenuOrder: 3, run: (x) => startComment(x, 'info') });
}

async function refreshComments() {
  if (document.hidden) return;
  const r = await api.call('comments_list', {});
  if (!r?.ok) return;
  const key = JSON.stringify(r.comments);
  if (key === CM.key) return;  // nothing changed: nothing is drawn again, so what is being typed stays
  CM.key = key;
  CM.list = r.comments;
  paintReviewComments();
  paintProblems();  // the rows, and the bar's error count that holds the comments that block
}

const mineOn = (info) => {
  const at = info.where();
  return at ? CM.list.filter((c) => CM_SHOWN.includes(c.status) && at.names.includes(c.file) && (c.side || 'new') === at.side) : [];
};

// every editor again: the marks in its margin and a card under each line
function paintReviewComments() {
  for (const [ed, info] of CM.editors) {
    for (const z of info.zones) { z.ro.disconnect(); ed.changeViewZones((a) => a.removeZone(z.id)); }
    info.zones = [];
    info.marks?.clear();
    if (!ed.getModel()) continue;
    const mine = mineOn(info), lines = ed.getModel().getLineCount();
    info.marks = ed.createDecorationsCollection(mine.filter((c) => c.line <= lines).map((c) => ({ range: new monaco.Range(c.line, 1, c.line, 1),
      options: { glyphMarginClassName: `ml-1 size-2 rounded-full ${c.blocking ? 'bg-red' : c.kind === 'info' ? 'bg-dim' : 'bg-amber'}`,
        glyphMarginHoverMessage: { value: `${c.kind === 'info' ? 'Information' : c.blocking ? 'Blocking review comment' : 'Review comment'}: ${c.body.slice(0, 120)}` } } })));
    const at = info.where(), notes = typeof TD === 'undefined' || !at ? [] : TD.notes.filter((n) => n.file && n.status !== 'done' && at.names.includes(n.file) && at.side === 'new' && n.line <= lines);
    info.notes?.clear();
    info.notes = ed.createDecorationsCollection(notes.map((n) => ({ range: new monaco.Range(n.line, 1, n.line, 1),
      options: { glyphMarginClassName: 'ml-1 size-2 rounded-full bg-teal', glyphMarginHoverMessage: { value: `Note ${n.id}: ${n.body.slice(0, 120)}` } } })));
    for (const c of mine) if (c.line <= lines) addZone(ed, info, c.line, commentCard(c));
    if (CM.adding && CM.adding.ed === ed && CM.adding.line <= lines) addZone(ed, info, CM.adding.line, CM.adding.box);
  }
}

// a box of its own in the editor: the editor's mouse and keys stay out of it; its height follows its words
function addZone(ed, info, after, content) {
  const inner = h('div', { class: 'min-w-0' }, content), node = h('div', { class: 'cm-zone' }, inner);
  for (const kind of ['mousedown', 'mouseup', 'keydown', 'keypress', 'keyup', 'paste', 'copy', 'cut']) node.addEventListener(kind, (e) => e.stopPropagation());
  const spec = { afterLineNumber: after, heightInPx: 80, domNode: node };
  let id;
  ed.changeViewZones((a) => { id = a.addZone(spec); });
  const ro = new ResizeObserver(() => {
    const tall = Math.ceil(inner.getBoundingClientRect().height);
    if (tall && tall !== spec.heightInPx) { spec.heightInPx = tall; ed.changeViewZones((a) => a.layoutZone(id)); }
  });
  ro.observe(inner);
  info.zones.push({ id, ro });
}

const who = (by) => (by === 'user' ? 'You' : String(by).replace(/^(agent|reviewer):/, ''));

async function act(id, action, extra = {}) {
  const r = await api.call('comment_do', { id, action, ...extra });
  if (!r?.ok) { status(`✗ ${r?.error || 'That did not work.'}`, 'bad'); return; }
  if (r.told) status(`✓ ${r.told}`, 'ok');
  CM.key = '';
  await refreshComments();
}

// Assign, Resolve and Close from the comment's composer; the bridge's actions take no words, so what was typed there is
// kept as a reply first. Resolve on a fix an agent made accepts that fix.
async function onReview(c, { action, comment, assignee }) {
  if (action === 'reply') { CM.replying = CM.replying === c.id ? null : c.id; CM.key = ''; return refreshComments(); }
  if (comment) await act(c.id, 'reply', { text: comment });
  return act(c.id, action === 'resolve' && c.status === 'resolved_by_ai' ? 'accept' : action, action === 'assign' ? { assignee } : {});
}

// A comment as the Material card: a review comment with its actions, an information one with Delete only. Its words are
// markdown; its replies, who it is assigned to and the reply box follow them.
function commentCard(c) {
  const roles = Object.keys(S.team?.team || {}), names = roles.map(capital), author = who(c.by), icon = c.by === 'user' ? 'person' : 'smart_toy';
  const severity = c.status === 'resolved_by_ai' ? 'Fixed by AI' : c.blocking ? 'Blocking' : capital(c.severity || 'minor');
  const card = c.kind === 'info' ? M3.infoComment({ author, text: '', line: c.line, onDelete: () => act(c.id, 'delete') })
    : M3.reviewComment({ author, icon, severity, text: '', line: c.line, assignees: names, onAction: (a) => onReview(c, { ...a, assignee: roles[names.indexOf(a.assignee)] }) });
  const reply = h('textarea', { rows: 2, placeholder: 'Reply', 'aria-label': 'Reply',
    class: 'm-0 box-border min-h-16 w-full resize-y rounded-medium border-0 bg-surface-container-high p-3 font-sans text-body-medium text-on-surface outline-primary placeholder:text-on-surface-variant focus:outline-2' });
  reply.value = CM.draft[c.id] || '';
  reply.addEventListener('input', () => { CM.draft[c.id] = reply.value; });
  const send = () => { const t = reply.value.trim(); if (t) { delete CM.draft[c.id]; CM.replying = null; act(c.id, 'reply', { text: t }); } };
  card.querySelector('p').replaceWith(h('div', { class: 'md min-w-0 text-body-medium text-on-surface' }, MD.markdown(c.body).map((n) => Files.dom(n))),
    ...(c.replies || []).map((r) => h('div', { class: 'border-l-2 border-outline-variant pl-2 text-body-medium text-on-surface' }, h('span', { class: 'text-on-surface-variant', text: `${who(r.by)}: ` }), h('span', { text: r.body }))),
    c.assignee ? h('div', { class: 'text-label-medium text-on-surface-variant', text: `Assigned to ${capital(c.assignee)}` }) : '',
    CM.replying === c.id ? h('div', { class: 'flex flex-col gap-2' }, reply, h('div', { class: 'flex justify-end' }, M3.button({ label: 'Send reply', variant: 'tonal', onClick: send }))) : '');
  return h('div', { class: 'cm-card my-1 mr-6 ml-12 min-w-0', 'data-comment': c.id, 'data-kind': c.kind, 'data-status': c.status }, card);
}

// "Add comment" in an editor's menu: a box under the line, then the comment is kept and shown there. A comment made in a change
// is on its side's text (old or new) and the commit it was made on is not known to the window, so it is not set.
function startComment(ed, kind) {
  const info = CM.editors.get(ed), at = info?.where(), line = ed.getPosition()?.lineNumber;
  if (!at || !line) return;
  const stop = () => { CM.adding = null; paintReviewComments(); };
  const note = kind === 'note';
  const box = commentBox(`${note ? 'Note' : kind === 'info' ? 'Information' : 'Comment'} on line ${line}. Enter adds it, Shift+Enter a new line`, note ? 'Add note' : kind === 'info' ? 'Add information' : 'Add comment', async (text) => {
    const r = note ? await api.call('note_add', { body: text, file: at.names.at(-1), line }) : await api.call('comment_add', { file: at.names.at(-1), line, body: text, kind, side: at.side });
    if (!r?.ok) { status(`✗ ${r?.error || 'The comment was not kept.'}`, 'bad'); return; }
    CM.adding = null;
    CM.key = '';
    if (note) { TD.key = ''; await refreshTaskDocs(); status(`✓ Note ${r.note.id} added.`, 'ok'); return; }
    await refreshComments();
    status(`✓ ${kind === 'info' ? 'Information comment' : 'Comment'} ${r.comment.id} added.`, 'ok');
  });
  box.querySelector('.st-btn').onclick = stop;  // Cancel
  CM.adding = { ed, line, box };
  paintReviewComments();
  requestAnimationFrame(() => box.querySelector('textarea')?.focus({ preventScroll: true }));
}

// the Problems tab: the open comments, by file, after the editors' own problems
const commentRows = () => CM.list.filter((c) => CM_SHOWN.includes(c.status) && c.kind !== 'info').sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line)
  .map((c) => ({ path: c.file, line: c.line, message: c.body, error: !!c.blocking, comment: c.id }));

addEventListener('DOMContentLoaded', () => { refreshComments(); CM.timer = setInterval(refreshComments, 3000); });

function askInChat(ed) {
  const at = CM.editors.get(ed)?.where(), sel = ed.getSelection();
  if (!at || !sel) return;
  const first = sel.startLineNumber, last = sel.endColumn === 1 && sel.endLineNumber > first ? sel.endLineNumber - 1 : sel.endLineNumber;
  msg.value = `${msg.value.trimEnd()}${msg.value.trim() ? ' ' : ''}${at.names.at(-1)}:${first}${last > first ? `-${last}` : ''} `;
  msg.dispatchEvent(new Event('input', { bubbles: true }));
  msg.focus();
}
