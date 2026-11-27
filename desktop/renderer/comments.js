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

const CHIP = { blocker: 'bg-red/30 text-ink', major: 'bg-amber/30 text-ink', minor: 'bg-band text-body', info: 'bg-band text-dim' };
const chip = (text, cls) => h('span', { class: `rounded-full px-2 text-xs ${cls}`, text });
const button = (text, onclick, title = text) => h('button', { type: 'button', class: 'st-btn', text, title, onclick });
const who = (by) => (by === 'user' ? 'You' : String(by).replace(/^(agent|reviewer):/, ''));

async function act(id, action, extra = {}) {
  const r = await api.call('comment_do', { id, action, ...extra });
  if (!r?.ok) { status(`✗ ${r?.error || 'That did not work.'}`, 'bad'); return; }
  if (r.told) status(`✓ ${r.told}`, 'ok');
  CM.key = '';
  await refreshComments();
}

function commentCard(c) {
  const info = c.kind === 'info', draft = CM.draft[c.id] || '';
  const reply = h('textarea', { class: 'rv-in', rows: 2, placeholder: 'Reply', 'aria-label': 'Reply' });
  reply.value = draft;
  reply.addEventListener('input', () => { CM.draft[c.id] = reply.value; });
  const send = () => { const t = reply.value.trim(); if (t) { delete CM.draft[c.id]; CM.replying = null; act(c.id, 'reply', { text: t }); } };
  const assign = h('select', { class: 'h-7 rounded-md border border-edge bg-ground px-2 text-xs text-body', 'aria-label': 'Assign to', title: 'Assign to a session',
    onchange: (e) => { if (e.target.value) act(c.id, 'assign', { assignee: e.target.value }); } },
  h('option', { value: '', text: c.assignee ? `Assigned: ${c.assignee}` : 'Assign to…' }), Object.keys(S.team?.team || {}).map((r) => h('option', { value: r, text: r })));
  const buttons = info ? [button('Delete', () => act(c.id, 'delete'), 'Delete this information comment')]
    : [c.status === 'resolved_by_ai' ? button('Accept AI fix', () => act(c.id, 'accept'), 'The fix is right: this comment is resolved') : button('Resolve', () => act(c.id, 'resolve')),
      button('Close', () => act(c.id, 'close'), 'Close it without a fix'), button('Cancel', () => act(c.id, 'cancel'), 'It no longer applies'), assign,
      button('Reply', () => { CM.replying = CM.replying === c.id ? null : c.id; CM.key = ''; refreshComments(); })];
  return h('div', { class: 'cm-card my-1 mr-6 ml-12 flex min-w-0 flex-col gap-2 rounded-lg border border-edge bg-card p-3 text-xs text-body', 'data-comment': c.id, 'data-kind': c.kind, 'data-status': c.status },
    h('div', { class: 'flex flex-wrap items-center gap-2 text-dim' }, h('span', { class: 'text-ink', text: who(c.by) }), h('span', { text: c.id }),
      info ? chip('information', CHIP.info) : chip(c.severity || 'minor', CHIP[c.severity] || CHIP.minor), c.blocking ? chip('blocks the review', 'bg-red text-ink') : null,
      c.status === 'resolved_by_ai' ? chip('fixed by AI', 'bg-teal text-ink') : null),
    h('div', { class: 'md min-w-0' }, MD.markdown(c.body).map((n) => Files.dom(n))),
    (c.replies || []).map((r) => h('div', { class: 'border-l-2 border-edge pl-2' }, h('span', { class: 'text-dim', text: `${who(r.by)}: ` }), h('span', { text: r.body }))),
    CM.replying === c.id ? h('div', { class: 'flex flex-col gap-2' }, reply, h('div', { class: 'flex justify-end' }, h('button', { type: 'button', class: 'st-save rv-ok', text: 'Send reply', onclick: send }))) : null,
    h('div', { class: 'flex flex-wrap items-center gap-2' }, buttons));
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
