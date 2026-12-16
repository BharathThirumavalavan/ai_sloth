'use strict';

const CM = { list: [], key: '', boxes: 0, editors: new Map(), draft: {}, adding: null, host: null, open: null, focus: null, canSubmit: null };
const CM_SHOWN = ['open', 'replied', 'resolved_by_ai'];

function watchComments(ed, where) {
  CM.editors.set(ed, { where, zones: [], marks: null });
  ed.onDidChangeModel(() => paintReviewComments());
  ed.addAction({ id: 'sloth.comment-add', label: 'Add comment', contextMenuGroupId: 'navigation', contextMenuOrder: 2, run: (x) => startComment(x, 'review') });
  ed.addAction({ id: 'sloth.ask-chat', label: 'Ask in chat', contextMenuGroupId: 'navigation', contextMenuOrder: 4, precondition: 'editorHasSelection', run: (x) => askInChat(x) });
  ed.addAction({ id: 'sloth.comment-info', label: 'Add info', contextMenuGroupId: 'navigation', contextMenuOrder: 3, run: (x) => startComment(x, 'info') });
  ed.onMouseUp(() => setTimeout(() => codePill(ed), 0));
  ed.onKeyUp((e) => { if (e.shiftKey) codePill(ed); });
  ed.onDidChangeCursorSelection((e) => { if (e.selection.isEmpty() && REPLY.pillKey?.startsWith(`code|${ed.getId()}|`)) hidePill(); });
}

const myInitials = () => initialsOf(S.user?.name || 'You');
function selectionBox(ed) {
  const sel = ed.getSelection(), at = sel && ed.getScrolledVisiblePosition(sel.getStartPosition()), r = ed.getDomNode().getBoundingClientRect();
  return at ? new DOMRect(r.left + at.left, r.top + at.top, 1, at.height) : r;
}
function codePill(ed) {
  const sel = ed.getSelection(), model = ed.getModel();
  if (!sel || sel.isEmpty() || !model) return;
  const text = model.getValueInRange(sel), lines = CM.editors.get(ed)?.where();
  selectionPill([COPY(text),
    !ed.getOption(monaco.editor.EditorOption.readOnly) && { id: 'cut', icon: 'content_cut', label: 'Cut', onClick: () => { api.copy(text); ed.executeEdits('cut', [{ range: sel, text: '' }]); ed.focus(); } },
    lines && { id: 'comment', icon: 'add_comment', label: 'Add comment', onClick: () => startComment(ed, 'review') },
    lines && { id: 'info', icon: 'info', label: 'Add info', onClick: () => startComment(ed, 'info') },
    { id: 'ask', icon: 'reply', label: 'Ask in chat', split: true, onClick: () => askInChat(ed) }], ed.getDomNode(), selectionBox(ed), `code|${ed.getId()}|${sel}`);
}

async function refreshComments() {
  if (document.hidden) return;
  const r = await api.call('comments_list', {});
  if (!r?.ok) return;
  const key = JSON.stringify(r.comments);
  if (key === CM.key) return;
  CM.key = key;
  CM.list = r.comments;
  paintReviewComments();
  paintProblems();
  paintFindings();
  paintChatComments();
  paintScmComments();
  paintDocComments();
  paintNoteComments();
  paintScm();
  Tabs.paint();
}

const CM_KINDS = { info: ['Information', 'info'], review: ['Review', 'comment'] };
const shownComments = () => CM.list.filter((c) => CM_SHOWN.includes(c.status)).sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
const commentsOn = (file) => CM.list.filter((c) => CM_SHOWN.includes(c.status) && c.file === file).length;
const reviewsOpen = () => CM.list.filter((c) => c.kind === 'review' && CM_SHOWN.includes(c.status) && !c.file.startsWith('doc:')).length;
function paintScmComments() {
  const rows = shownComments(), dim = 'shrink-0 text-label-small text-on-surface-variant';
  foldSum('comments', rows.length ? plural(rows.length, 'comment') : '', true, rows.length);
  keyed($('#grp-comments'), [rows], () => (rows.length ? M3.list({ label: 'Comments', onSelect: (id) => { const c = CM.list.find((x) => x.id === id); if (c) openFileBeside(c.file, c.line); },
    items: rows.map((c) => { const [kind, icon] = CM_KINDS[c.kind] || [capital(c.kind || 'comment'), 'comment'];
      return { id: c.id, icon, iconClass: c.blocking ? 'text-fail-icon' : c.kind === 'info' ? 'text-on-surface-variant' : 'text-warn-icon', label: c.body.split('\n')[0],
        title: `${c.file}:${c.line} · ${kind}${c.blocking ? ' · blocking' : ''}\n${c.body}`, trailing: h('span', { class: `${dim} font-mono`, text: `${c.file.split('/').pop()}:${c.line}` }) }; }) })
    : h('div', { class: 'side-empty', text: 'No comments.' })));
}

const mineOn = (info) => {
  const at = info.where();
  return at ? CM.list.filter((c) => CM_SHOWN.includes(c.status) && at.names.includes(c.file) && (c.side || 'new') === at.side) : [];
};

function paintReviewComments() {
  for (const [ed, info] of CM.editors) {
    for (const z of info.zones) { z.ro.disconnect(); z.fit.dispose(); ed.removeOverlayWidget(z.widget); ed.changeViewZones((a) => a.removeZone(z.id)); }
    info.zones = [];
    info.marks?.clear();
    if (!ed.getModel()) continue;
    const mine = mineOn(info), lines = ed.getModel().getLineCount();
    info.marks = ed.createDecorationsCollection(mine.filter((c) => c.line <= lines).map((c) => ({ range: new monaco.Range(c.line, 1, c.line, 1),
      options: { glyphMarginClassName: `cm-mark ${c.blocking ? 'text-fail-icon' : c.kind === 'info' ? 'text-on-surface-variant' : 'text-warn-icon'}`,
        glyphMarginHoverMessage: { value: `${c.kind === 'info' ? 'Information' : c.blocking ? 'Blocking review comment' : 'Review comment'}: ${c.body.slice(0, 120)}` } } })));
    for (const c of mine) if (c.line <= lines) addZone(ed, info, c.line, commentCard(c));
    if (CM.adding && CM.adding.ed === ed && CM.adding.line <= lines) addZone(ed, info, CM.adding.line, CM.adding.box);
  }
}

function addZone(ed, info, after, content) {
  const inner = h('div', { class: 'min-w-0' }, content), node = h('div', { class: 'cm-zone absolute' }, inner), room = h('div');
  for (const kind of ['mousedown', 'mouseup', 'keydown', 'keypress', 'keyup', 'paste', 'copy', 'cut']) node.addEventListener(kind, (e) => e.stopPropagation());
  const spec = { afterLineNumber: after, heightInPx: 80, domNode: room, onDomNodeTop: (top) => { node.style.top = `${top}px`; node.hidden = false; } };
  const key = `cm-box-${++CM.boxes}`, widget = { getId: () => key, getDomNode: () => node, getPosition: () => null };
  ed.addOverlayWidget(widget);
  const fitWidth = () => { const l = ed.getLayoutInfo(); Object.assign(node.style, { left: `${l.contentLeft}px`, width: `${l.contentWidth - l.verticalScrollbarWidth}px` }); };
  fitWidth();
  let id;
  ed.changeViewZones((a) => { id = a.addZone(spec); });
  const ro = new ResizeObserver(() => {
    const tall = Math.ceil(inner.getBoundingClientRect().height);
    if (tall && tall !== spec.heightInPx) { spec.heightInPx = tall; ed.changeViewZones((a) => a.layoutZone(id)); }
  });
  ro.observe(inner);
  const subs = [ed.onDidLayoutChange(fitWidth), ed.onDidScrollChange(() => requestAnimationFrame(() => { node.hidden = room.style.display === 'none'; }))];
  info.zones.push({ id, ro, widget, fit: { dispose: () => subs.forEach((s) => s.dispose()) } });
}

const who = (by) => (by === 'user' ? 'You' : capital(String(by).replace(/^(agent|reviewer):/, '').replaceAll('-', ' ')));

const CM_SENDS = ['resolve_with_comment', 'send'];

async function act(id, action, extra = {}) {
  const to = CM_SENDS.includes(action) ? await sessionToSend() : null;
  if (CM_SENDS.includes(action) && !to) return false;
  const r = await api.call('comment_do', { id, action, ...(to ? { to } : {}), ...extra });
  if (!r?.ok) { status(r?.error || 'That did not work.', 'bad'); return false; }
  if (r.told) status(r.told, 'ok');
  CM.key = '';
  await refreshComments();
  return true;
}

const CM_STATES = { open: ['open', 'neutral'], replied: ['replied · draft', 'info'], sent: ['sent to chat · waiting', 'warn'], resolved: ['resolved', 'success'], closed: ['closed', 'neutral'] };
const findingState = (c) => (c.status === 'replied' ? 'replied' : c.status === 'resolved' && c.delivered_to && !c.delivered ? 'sent'
  : ['resolved', 'resolved_by_ai'].includes(c.status) ? 'resolved' : ['closed', 'cancelled'].includes(c.status) ? 'closed' : 'open');
const stateChip = (c) => { const [label, role] = CM_STATES[findingState(c)]; return M3.statusBadge({ role, label, icon: null, small: true }); };
const mdOf = (text) => h('div', { class: 'md min-w-0 text-body-medium text-on-surface' }, MD.markdown(text).map((n) => Files.dom(n)));
const repliesOf = (c) => (c.replies || []).map((r) => h('div', { class: 'border-l-2 border-outline-variant pl-2 text-body-medium text-on-surface' },
  h('span', { class: 'text-on-surface-variant', text: `${who(r.by)}: ` }), h('span', { text: r.body })));
const ownEditable = (c) => c.by === 'user' && 'delivered' in c;

function commentEditor({ text = '', placeholder = 'Leave a comment', label = 'Comment', head = null, onSave, onCancel, onInput }) {
  const box = h('textarea', { class: 'rv-in', rows: 2, placeholder, 'aria-label': placeholder });
  box.value = text;
  const ok = withId(M3.button({ label, onClick: () => { const t = box.value.trim(); if (t) onSave(t); } }), null, { class: 'rv-ok' });
  const sync = () => { ok.disabled = !box.value.trim() || (label === 'Save' && box.value.trim() === text.trim()); };
  sync();
  box.addEventListener('input', () => { sync(); onInput?.(box.value); });
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); onCancel?.(); } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); ok.click(); }
  });
  const cancel = onCancel && withId(M3.button({ label: 'Cancel', variant: 'text', onClick: onCancel }), null, { class: 'rv-cancel' });
  return h('div', { class: 'rv-edit' }, head, box, h('div', { class: 'rv-btns' }, cancel || null, ok));
}

function commentView({ author, at, origin, badge, body, onEdit, onDelete, extra = [] }) {
  const words = mdOf(body);
  const card = h('div', { class: 'group relative ml-10 mr-4 flex max-w-2xl flex-col gap-1 rounded-large bg-surface-container px-3 py-2.5 font-sans' },
    onDelete && h('div', { class: 'absolute -left-10 top-1.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100' },
      M3.iconButton({ icon: 'delete', label: 'Delete comment', onClick: onDelete })),
    h('div', { class: 'flex flex-wrap items-center gap-2 text-label-medium text-on-surface-variant' }, M3.avatar({ initials: author === 'You' ? myInitials() : author[0], agent: author !== 'You', size: 24 }),
      origin ? originLine(origin) : h('span', { text: at ? `${author} · ${MD.hm(at)}` : author }), h('span', { class: 'ml-auto flex max-w-full' }, badge)),
    words, ...extra);
  if (onEdit) {
    words.classList.add('cursor-text', 'rounded-small', 'hover:bg-surface-container-high');
    Object.assign(words, { tabIndex: 0, title: 'Click to edit' });
    const edit = (e) => {
      if (e.target.closest('button, a, .link')) return;
      const box = commentEditor({ text: body, label: 'Save', placeholder: 'Edit the comment', onSave: onEdit, onCancel: () => { box.replaceWith(words); words.focus(); } });
      words.replaceWith(box);
      box.querySelector('textarea').focus();
    };
    words.addEventListener('click', edit);
    words.addEventListener('keydown', (e) => { if (e.key === 'Enter') edit(e); });
  }
  return card;
}

async function deleteOwn(c) {
  if (await act(c.id, 'delete')) status('Comment deleted.', 'ok', { action: 'Undo', ms: 10000, onAction: () => act(c.id, 'undelete') });
}

function commentCard(c) {
  const author = who(c.by), own = ownEditable(c);
  const card = c.kind === 'info' ? M3.infoComment({ author, text: '', line: c.line, onDelete: () => act(c.id, 'delete') })
    : commentView({ author, at: c.at, origin: c.origin, badge: stateChip(c), body: c.body, onEdit: own && ((t) => act(c.id, 'edit', { text: t })), onDelete: own && (() => deleteOwn(c)),
      extra: [...repliesOf(c), c.assignee && h('div', { class: 'text-label-medium text-on-surface-variant', text: `Assigned to ${capital(c.assignee)}` })] });
  if (c.kind === 'info') card.querySelector('p').replaceWith(mdOf(c.body), ...repliesOf(c), originLine(c.origin) || '');
  return h('div', { class: 'cm-card my-1 min-w-0', 'data-comment': c.id, 'data-kind': c.kind, 'data-status': c.status }, card);
}

function startComment(ed, kind) {
  const info = CM.editors.get(ed), at = info?.where(), line = ed.getPosition()?.lineNumber;
  if (!at || !line) return;
  const stop = () => { CM.adding = null; paintReviewComments(); };
  const plain = kind === 'info';
  const head = h('div', { class: 'flex items-center gap-2 text-label-medium text-on-surface-variant' }, M3.avatar({ initials: myInitials(), size: 24 }), `New ${plain ? 'information' : 'comment'} on line ${line}`);
  const box = commentEditor({ head, placeholder: plain ? 'Leave information: no action needed, never blocks' : 'Leave a comment', label: plain ? 'Add information' : 'Comment', onCancel: stop, onSave: async (text) => {
    const to = await sessionToSend();
    if (!to) return;
    const r = await api.call('comment_add', { file: at.names.at(-1), line, body: text, kind, side: at.side, to });
    if (!r?.ok) { status(r?.error || 'The comment was not kept.', 'bad'); return; }
    CM.adding = null;
    CM.key = '';
    await refreshComments();
    status(`${kind === 'info' ? 'Information comment' : 'Comment'} ${r.comment.id} added.`, 'ok');
  } });
  CM.adding = { ed, line, box };
  paintReviewComments();
  requestAnimationFrame(() => box.querySelector('textarea')?.focus({ preventScroll: true }));
}

const commentRows = () => CM.list.filter((c) => CM_SHOWN.includes(c.status) && c.kind !== 'info').sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line)
  .map((c) => ({ path: c.file, line: c.line, message: c.body, error: !!c.blocking, comment: c.id }));

addEventListener('DOMContentLoaded', refreshComments);

function askInChat(ed) {
  const sel = ed.getSelection(), model = ed.getModel();
  if (!sel || !model) return;
  const file = CM.editors.get(ed)?.where()?.names.at(-1) || model.uri.path.replace(/^\//, '');
  const first = sel.startLineNumber, last = sel.endColumn === 1 && sel.endLineNumber > first ? sel.endLineNumber - 1 : sel.endLineNumber;
  const code = model.getValueInRange(new monaco.Range(first, 1, last, model.getLineMaxColumn(last)));
  askInline(ed.getDomNode(), selectionBox(ed), `file:${file}#L${first}${last > first ? `-L${last}` : ''}`, code);
}

function openFindings(id = null) {
  CM.focus = id;
  const tab = { kind: 'comments', key: 'comments' }, chat = Layout.groupOf(S.layout, 'chat')?.id, diff = S.diff && Layout.groupOf(S.layout, S.diff.key)?.id;
  const at = Layout.groupOf(S.layout, 'comments')?.id || (chat !== diff && chat);
  if (at && at !== diff) Tabs.open(tab, { group: at });
  else if (diff) { Tabs.open(tab, { group: diff }); Tabs.split(diff, 'comments', 'right', { moveIt: true }); } else Tabs.open(tab);
  paintFindings();
}
Tabs.register('comments', { view: 'comments', glyph: 'rate_review', name: () => 'Review comments', title: () => 'Review comments', icon: () => M3.icon('rate_review', { size: 16 }),
  paint: (t, { host }) => { CM.host = host; paintFindings(); } });
Tabs.action({ id: 'diff-comments', kind: 'diff', place: 'float', group: 'view', order: 25, icon: 'checklist', title: 'Review comments',
  when: (t) => CM.list.some((c) => c.kind !== 'info' && [diffRel(t), t.path].includes(c.file)), run: () => openFindings() });

const VERDICTS = [['comment', 'Comment'], ['request_changes', 'Request changes'], ['approve', 'Approve']];
async function paintFindings() {
  if (!CM.host?.isConnected) return;
  if (CM.canSubmit == null) CM.canSubmit = !String((await api.call('review_submit', { verdict: null }))?.error || '').startsWith('unknown request');
  const rows = CM.list.filter((c) => c.kind !== 'info').sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  const n = rows.filter((c) => c.status === 'replied').length, them = n > 1 ? 'them' : 'it';
  CM.host.replaceChildren(h('div', { class: 'flex h-full flex-col font-sans' },
    h('div', { class: 'flex min-h-0 flex-1 flex-col gap-2 overflow-auto p-4' }, rows.length ? rows.map(findingRow) : h('div', { class: 'empty', text: 'No review comments.' })),
    CM.canSubmit && h('div', { class: 'border-0 border-t border-solid border-surface-container-high px-4 py-3' },
      h('div', { class: 'flex items-center gap-2' }, h('span', { class: 'text-title-small-emphasized text-on-surface', text: 'Submit review' }),
        h('span', { class: 'text-body-small text-on-surface-variant', text: n ? `sends ${n} ${n > 1 ? 'replies' : 'reply'} to the chat and resolves ${them}` : 'no replies to send' })),
      h('div', { class: 'mt-2 flex gap-2' }, VERDICTS.map(([verdict, label]) => M3.button({ label, variant: 'outlined', onClick: () => submitFindings(verdict) }))))));
  const shown = CM.focus && CM.host.querySelector(`[data-finding="${CSS.escape(CM.focus)}"]`);
  if (shown) { shown.scrollIntoView({ block: 'nearest' }); shown.focus(); CM.focus = null; }
}

function findingRow(c) {
  const writing = CM.open?.id === c.id ? CM.open.action : null, reply = writing === 'reply';
  const write = (action) => { CM.open = { id: c.id, action }; paintFindings(); requestAnimationFrame(() => CM.host?.querySelector(`[data-finding="${CSS.escape(c.id)}"] textarea`)?.focus()); };
  const done = async (text) => {
    CM.open = null;
    if (await act(c.id, writing, { text })) delete CM.draft[c.id];
    else { CM.open = { id: c.id, action: writing }; paintFindings(); }
  };
  const editor = writing && commentEditor({ text: CM.draft[c.id] ?? (reply ? c.resolve_note || '' : ''), placeholder: reply ? 'Your reply (saved as a draft)' : 'How to fix it',
    label: reply ? 'Save reply' : 'Resolve', onSave: done, onCancel: () => { CM.open = null; paintFindings(); }, onInput: (v) => { CM.draft[c.id] = v; } });
  return h('div', { class: 'flex flex-col gap-1 rounded-large bg-surface-container px-3 py-2.5 outline-primary focus:outline-2', 'data-finding': c.id, tabindex: -1 },
    h('div', { class: 'flex items-center gap-2' }, M3.linkChip({ kind: 'path', ref: `${c.file}:${c.line}`, onClick: openChip }), h('span', { class: 'ml-auto' }, stateChip(c))),
    mdOf(c.body),
    c.origin ? originLine(c.origin, ` · ${capital(c.severity || 'minor')}`) : h('div', { class: 'text-body-small text-on-surface-variant', text: `${who(c.by)} · ${capital(c.severity || 'minor')}` }),
    ...repliesOf(c),
    !writing && c.status === 'replied' && c.resolve_note && h('div', { class: 'border-l-2 border-outline-variant pl-2 text-body-medium text-on-surface', text: c.resolve_note }),
    editor || (CM_SHOWN.includes(c.status) && h('div', { class: 'mt-1 flex flex-wrap gap-1.5' },
      M3.button({ label: 'Reply', variant: 'text', onClick: () => write('reply') }),
      CM.canSubmit ? M3.button({ label: 'Resolve with comment', variant: 'outlined', onClick: () => write('resolve_with_comment') })
        : M3.button({ label: 'Resolve', variant: 'outlined', onClick: () => act(c.id, c.status === 'resolved_by_ai' ? 'accept' : 'resolve') }),
      M3.button({ label: 'Close comment', variant: 'text', onClick: async () => { if (await act(c.id, 'close')) status('Comment closed.', 'ok', { action: 'Undo', ms: 10000, onAction: () => act(c.id, 'reopen') }); } }))));
}

async function submitFindings(verdict) {
  const to = await sessionToSend();
  if (!to) return null;
  const r = await api.call('review_submit', { verdict, to });
  if (!r?.ok) return status(r?.error || 'The review was not sent.', 'bad');
  const sent = r.sent?.length || 0;
  status(r.told || `Review submitted${sent ? `: ${sent} ${sent > 1 ? 'replies' : 'reply'} sent to the chat` : ''}.`, r.told ? 'bad' : 'ok');
  CM.key = '';
  return refreshComments();
}

const liveComment = (x) => ({ ...x, ...CM.list.find((k) => k.id === x.id) });
function chatComment(x) {
  const c = liveComment(x);
  return h('div', { class: 'cm-chat flex max-w-2xl flex-col gap-1 rounded-large border border-solid border-outline-variant bg-transparent px-3 py-2.5 font-sans', 'data-comment': x.id },
    h('div', { class: 'flex items-center gap-2 text-label-medium text-on-surface-variant' }, M3.icon('comment', { size: 18, cls: 'text-primary' }),
      h('span', { text: `Review comment · ${capital(c.severity || c.level || 'minor')}` }), h('span', { class: 'ml-auto' }, stateChip(c))),
    mdOf(x.body),
    x.answer && h('div', { class: 'border-l-2 border-outline-variant pl-2 text-body-medium text-on-surface', text: `You: ${x.answer}` }),
    h('div', { class: 'flex items-center gap-2' }, M3.linkChip({ kind: 'path', ref: `${x.file}:${x.line}`, onClick: openChip }),
      M3.button({ label: 'Open the finding', variant: 'text', onClick: () => openFindings(x.id) })));
}
function paintChatComments() {
  for (const el of document.querySelectorAll('.cm-chat[data-comment]')) {
    const c = CM.list.find((k) => k.id === el.dataset.comment);
    if (c) el.querySelector('.ml-auto').replaceChildren(stateChip(liveComment(c)));
  }
}
addChatItemType('comment', (it) => ({ el: h('div', { class: 'item comment-item flex flex-col gap-2', 'data-at': it.at || null }, (it.comments || []).map((c) => chatComment({ delivered_to: it.to, ...c }))) }));
