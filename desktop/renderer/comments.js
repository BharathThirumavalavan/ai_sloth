'use strict';

const CM = { list: [], key: '', boxes: 0, editors: new Map(), draft: {}, adding: null, host: null, open: null, focus: null, canSubmit: null, folded: new Set(), fixing: new Set(), fixTo: new Map(), replies: new Map() };
const CM_SHOWN = ['open', 'replied', 'resolved_by_ai'];

function watchComments(ed, where) {
  CM.editors.set(ed, { where, zones: [], marks: null });
  ed.onDidChangeModel(() => paintReviewComments());
  ed.addAction({ id: 'sloth.comment-add', label: 'Add comment', contextMenuGroupId: 'navigation', contextMenuOrder: 2, run: (x) => startComment(x) });
  ed.addAction({ id: 'sloth.ask-chat', label: 'Ask in chat', contextMenuGroupId: 'navigation', contextMenuOrder: 4, precondition: 'editorHasSelection', run: (x) => askInChat(x) });
  ed.onMouseDown((e) => { if (e.target.type === monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN) foldAt(ed, e.target.position?.lineNumber); });
  ed.onMouseUp((e) => { if (e.event.leftButton) setTimeout(() => codePill(ed), 0); });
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
    lines && { id: 'comment', icon: 'add_comment', label: 'Add comment', onClick: () => startComment(ed) },
    { id: 'ask', icon: 'forum', label: 'Ask in chat', split: true, onClick: () => askInChat(ed) }], ed.getDomNode(), selectionBox(ed), `code|${ed.getId()}|${sel}`);
}
function foldAt(ed, line) {
  const here = mineOn(CM.editors.get(ed)).filter((c) => c.line === line);
  if (!here.length) return;
  const open = here.some((c) => !CM.folded.has(c.id));
  for (const c of here) if (open) CM.folded.add(c.id); else CM.folded.delete(c.id);
  paintReviewComments();
}
function toggleFold(id) {
  if (!CM.folded.delete(id)) CM.folded.add(id);
  paintReviewComments();
  paintDocComments();
  paintNoteComments();
}

async function refreshComments() {
  if (document.hidden) return;
  const r = await api.call('comments_list', {});
  Panes.said('comments', r?.ok ? '' : r?.error || r?.status);
  if (!r?.ok) return;
  const key = JSON.stringify(r.comments);
  if (key === CM.key) return;
  CM.key = key;
  CM.list = r.comments;
  const typing = document.activeElement;
  paintReviewComments();
  paintProblems();
  paintFindings();
  paintChatComments();
  paintScmComments();
  paintDocComments();
  paintNoteComments();
  if (typing?.isConnected && typing !== document.activeElement) typing.focus({ preventScroll: true });
  paintCommentList();
  S.filesTree?.comments(openUnder);
  paintScm();
  Tabs.paint();
}
const openUnder = (path, folder) => CM.list.filter((c) => CM_SHOWN.includes(c.status) && (c.file === path || (folder && c.file.startsWith(`${path}/`)))).length;
const saidCount = (file) => { const n = openUnder(file);
  return n ? h('span', { class: 'flex shrink-0 items-center gap-0.5 text-label-small text-warn-icon', 'data-comments': n, title: plural(n, 'open comment') }, M3.icon('chat_bubble', { size: 14 }), String(n)) : null; };

const CM_KINDS = { info: ['Information', 'info'], review: ['Review', 'comment'] };
const shownComments = () => CM.list.filter((c) => CM_SHOWN.includes(c.status)).sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
const commentsOn = (file) => CM.list.filter((c) => CM_SHOWN.includes(c.status) && c.file === file).length;
const reviewsOpen = () => CM.list.filter((c) => c.kind === 'review' && CM_SHOWN.includes(c.status) && !c.file.startsWith('doc:')).length;
function paintScmComments() {
  const rows = shownComments(), dim = 'shrink-0 text-label-small text-on-surface-variant';
  const dot = (c) => Unread.isNew(c) && M3.countBadge({ role: 'unread', label: 'Not viewed yet' });
  foldSum('comments', rows.length ? plural(rows.length, 'comment') : '', true, rows.length);
  const name = $('.group[data-group="comments"] .fold-name');
  name.parentElement.querySelector('.unread-dot')?.remove();
  name.after(rows.map(dot).find(Boolean) || '');
  const acts = (c) => c.kind !== 'info' && h('span', { class: 'row-acts -my-1 -mr-2 flex shrink-0' },
    M3.iconButton({ icon: 'check', label: 'Resolve', size: 28, onClick: (e) => { e.stopPropagation(); resolveComments([c]); } }),
    M3.iconButton({ icon: 'close', label: 'Close comment', size: 28, onClick: (e) => { e.stopPropagation(); closeComments([c]); } }));
  keyed($('#grp-comments'), [rows, rows.map(Unread.isNew)], () => (rows.length ? M3.list({ label: 'Comments', multi: true, onPick: pickedSum, onSelect: (id, it, e) => openRef(`comment:${id}`, howOpened(e, 'side')),
    items: rows.map((c) => { const [kind, icon] = CM_KINDS[c.kind] || [capital(c.kind || 'comment'), 'comment'];
      return { id: c.id, icon, iconClass: c.blocking ? 'text-fail-icon' : c.kind === 'info' ? 'text-on-surface-variant' : 'text-warn-icon', label: c.body.split('\n')[0],
        title: `${c.file}:${c.line} · ${kind}${c.blocking ? ' · blocking' : ''}\n${c.body}`, trailing: [dot(c), h('span', { class: `row-where ${dim} font-mono`, text: `${c.file.split('/').pop()}:${c.line}` }), acts(c)] }; }) })
    : h('div', { class: 'side-empty', text: 'No comments.' })));
}

async function canSubmitReview() {
  if (CM.canSubmit === undefined || CM.canSubmit === null) CM.canSubmit = !String((await api.call('review_submit', { verdict: null }))?.error || '').startsWith('unknown request');
  return CM.canSubmit;
}
async function resolveComments(list) {
  if (list.length === 1 && await canSubmitReview()) { CM.open = { id: list[0].id, action: 'resolve_with_comment' }; openFindings(list[0].id); return; }
  for (const c of list) await act(c.id, c.status === 'resolved_by_ai' ? 'accept' : 'resolve');
}
async function closeComments(list) {
  for (const c of list) if (!(await act(c.id, 'close'))) return;
  status(list.length > 1 ? `${list.length} comments closed.` : 'Comment closed.', 'ok', { action: 'Undo', ms: 10000, onAction: () => list.forEach((c) => act(c.id, 'reopen')) });
}
function commentMenu(e) {
  const row = e.target.closest('[data-id]'), list = row ? pickedIds(row).map((id) => CM.list.find((c) => c.id === id)).filter((c) => c && c.kind !== 'info') : [];
  if (!list.length) return;
  const n = list.length > 1 ? `${list.length} comments` : 'comment';
  rowMenu(e, row, `Actions on ${n}`, [{ value: 'resolve', label: list.length > 1 ? `Resolve ${n}` : 'Resolve', icon: 'check', onClick: () => resolveComments(list) },
    { value: 'close', label: `Close ${n}`, icon: 'close', onClick: () => closeComments(list) }]);
}
addEventListener('DOMContentLoaded', () => $('#grp-comments').addEventListener('contextmenu', commentMenu));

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
      options: { glyphMarginClassName: `cm-mark icon ${c.blocking ? 'text-fail-icon' : c.kind === 'info' ? 'text-on-surface-variant' : 'text-warn-icon'}`,
        glyphMarginHoverMessage: { value: `${c.kind === 'info' ? 'Information' : c.blocking ? 'Blocking review comment' : 'Review comment'}: ${c.body.slice(0, 120)}` } } })));
    for (const c of mine) if (c.line <= lines && !CM.folded.has(c.id)) addZone(ed, info, c.line, commentCard(c));
    if (CM.adding && CM.adding.ed === ed && CM.adding.line <= lines) addZone(ed, info, CM.adding.line, CM.adding.box);
  }
}

function addZone(ed, info, after, content) {
  const inner = h('div', { class: 'flow-root min-w-0' }, content), node = h('div', { class: 'cm-zone absolute' }, inner), room = h('div');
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


const CM_SENDS = ['resolve_with_comment', 'send'];

async function act(id, action, extra = {}) {
  const to = CM_SENDS.includes(action) ? await sessionToSend() : null;
  if (CM_SENDS.includes(action) && !to) return false;
  const r = await api.call('comment_do', { id, action, ...(to ? { to } : {}), ...extra });
  if (!r?.ok) { status(r?.error || 'That did not work.', 'bad'); return false; }
  if (r.told) status(r.told, 'ok');
  Unread.opened(id);
  CM.key = '';
  await refreshComments();
  return true;
}

const CM_STATES = { open: ['open', 'neutral'], replied: ['replied · draft', 'info'], sent: ['sent to {to} · waiting', 'warn'], resolved: ['resolved', 'success'], closed: ['closed', 'neutral'] };
const findingState = (c) => (c.status === 'replied' ? 'replied' : c.status === 'resolved' && c.delivered_to && !c.delivered ? 'sent'
  : ['resolved', 'resolved_by_ai'].includes(c.status) ? 'resolved' : ['closed', 'cancelled'].includes(c.status) ? 'closed' : 'open');
const stateChip = (c) => { const [label, role] = CM_STATES[findingState(c)]; return M3.statusBadge({ role, label: label.replace('{to}', roleName(c.delivered_to)), icon: null, small: true }); };
const mdOf = (text) => h('div', { class: 'md min-w-0 text-body-medium text-on-surface' }, MD.markdown(text).map((n) => Files.dom(n)));
const repliesOf = (c) => (c.replies || []).map((r) => h('div', { class: 'border-l-2 border-outline-variant pl-2 text-body-medium text-on-surface' },
  h('span', { class: 'text-on-surface-variant', text: `${byName(r.by)}: ` }), h('span', { text: r.body })));
const ownEditable = (c) => c.by === 'user' && 'delivered' in c;

const liveChats = () => (S.team?.chats || []).filter((c) => !c.ending);
const liveChat = (name) => (name && liveChats().some((c) => c.name === name) ? name : null);
function goesTo(pick, { label = 'Goes to', hook = 'data-goes-to', note = () => '', onChange } = {}) {
  const chats = liveChats(), said = (c) => [c.state === 'stopped' && 'stopped', note(c)].filter(Boolean).join(', ');
  return withId(M3.dropdown({ label, value: liveChat(pick) || '', placeholder: chats.length ? 'Pick a session' : 'No session running', disabled: !chats.length, onChange,
    options: chats.map((c) => [c.name, said(c) ? `${c.label} (${said(c)})` : c.label, c.icon]) }), null, { [hook]: '' });
}
function commentEditor({ text = '', placeholder = 'Leave a comment', label = 'Comment', head = null, to, onSave, onCancel, onInput }) {
  const box = h('textarea', { class: 'rv-in', rows: 2, placeholder, 'aria-label': placeholder });
  box.value = text;
  const picker = to === undefined ? null : goesTo(to);
  const ok = withId(M3.button({ label, onClick: () => { const t = box.value.trim(); if (t && (!picker || picker.value)) onSave(t, picker?.value); } }), null, { class: 'rv-ok' });
  const sync = () => {
    ok.disabled = !box.value.trim() || (picker && !picker.value) || (label === 'Save' && box.value.trim() === text.trim());
    if (picker) ok.setLabel(picker.value ? label : liveChats().length ? 'Pick a session' : 'Start a session first');
  };
  sync();
  box.addEventListener('input', () => { sync(); onInput?.(box.value); });
  picker?.addEventListener('change', sync);
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); onCancel?.(); } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); ok.click(); }
  });
  const cancel = onCancel && withId(M3.button({ label: 'Cancel', variant: 'text', onClick: onCancel }), null, { class: 'rv-cancel' });
  const where = picker && h('span', { class: 'mr-auto flex min-w-0 items-center gap-2 text-label-medium text-on-surface-variant' }, 'Goes to', picker);
  return h('div', { class: 'rv-edit' }, head, box, h('div', { class: 'rv-btns items-center' }, where || null, h('span', { class: 'flex shrink-0 gap-2' }, cancel, ok)));
}
const quoteHead = (where, text) => h('div', { class: 'flex min-w-0 flex-col gap-1 text-label-medium text-on-surface-variant' },
  h('span', { class: 'flex min-w-0 items-center gap-1' }, M3.icon('format_quote', { size: 16 }), h('span', { class: 'truncate font-mono', text: where })),
  h('div', { class: 'reply-quote border-0 border-l-2 border-solid border-primary px-2 font-mono text-body-small whitespace-pre-wrap line-clamp-4', text }));
function boxAt(anchor, box, attrs, opts) {
  let close = null;
  const shut = () => { const c = close; close = null; c?.(); };
  const panel = withId(commentEditor({ ...opts, onCancel: shut, onSave: (text, to) => { shut(); opts.onSave(text, to); } }), null, { ...attrs, class: 'rv-edit rv-float w-112 shadow-level-2' });
  close = M3.popover(panel, anchor, { side: 'below', align: 'start', box, keep: (t) => !!t?.closest?.('[role="menu"]') });
  requestAnimationFrame(() => panel.querySelector('textarea')?.focus());
}
async function tellSession(to, line, said) {
  const r = await sendLine(line, to);
  if (!r?.ok) { status(`Not sent: ${r?.error || r?.status || 'it was refused.'}`, 'bad'); return false; }
  status(said, 'ok', { action: 'Show in chat', ms: 8000, onAction: () => pickChat(to) });
  await refreshState(true);
  return true;
}
async function keepComment(args, to, where) {
  const r = await api.call('comment_add', { ...args, kind: 'review', side: args.side || 'new', to });
  if (!r?.ok) { status(r?.error || 'The comment was not kept.', 'bad'); return false; }
  CM.key = '';
  await refreshComments();
  await tellSession(to, `Read my comment ${r.comment.id} on ${where}.`, `Comment ${r.comment.id} sent to ${roleName(to)}.`);
  return true;
}
const madeIn = (file) => String((file.startsWith('doc:') && tdDoc(file.slice(4))?.origin?.made_in) || '').replace(/^chat:/, '');
const replyTo = (c) => liveChat(c.by !== 'user' && String(c.by).replace(/^(agent|reviewer):/, '')) || liveChat(c.delivered_to) || liveChat(madeIn(c.file));
function replyField(open) {
  const field = withId(M3.textField({ variant: 'compact', placeholder: 'Write a reply…' }), null, { 'data-reply': '' });
  field.input.classList.replace('text-body-large', 'text-body-medium');
  field.input.addEventListener('focus', open);
  return field;
}
function replyBox(c) {
  const writing = CM.replies.get(c.id);
  // The same comment can show in two places: a box still on screen in the other one stays there.
  if (writing && !writing.isConnected) return writing;
  const field = replyField(() => {
    const shut = () => { if (CM.replies.get(c.id) === slot) CM.replies.delete(c.id); box.replaceWith(field); slot.focus({ preventScroll: true }); };
    const box = commentEditor({ placeholder: 'Write a reply…', label: 'Reply', to: replyTo(c), onCancel: shut, onSave: async (text, at) => {
      if (!await act(c.id, 'reply', { text, to: at })) return;
      shut();
      await tellSession(at, `Read my reply on comment ${c.id}.`, `Reply sent to ${roleName(at)}.`);
    } });
    CM.replies.set(c.id, slot);
    field.replaceWith(box);
    box.querySelector('textarea').focus({ preventScroll: true });
  });
  const slot = h('div', { class: 'cm-reply outline-none', tabindex: -1 }, field);
  return slot;
}
const onPage = (c) => /^(doc|note):/.test(c.file);
const cannotFix = (c, chat) => !onPage(c) && chat.changes_code === false;
const fixerOf = (c) => liveChat(CM.fixTo.get(c.id)) || replyTo(c) || (Layout.groupOf(S.layout, 'chat') && liveChat(S.chatWith)) || '';
function whyNoFix(c, to) {
  const chats = liveChats(), chat = chats.find((x) => x.name === to);
  if (!chat || !cannotFix(c, chat)) return '';
  return `${chat.label} can't fix this: May change code is off for it. ${chats.some((x) => !cannotFix(c, x)) ? 'Pick a session that can.' : 'Start a Build session with + in Sessions.'}`;
}
async function askToFix(c, to) {
  if (CM.fixing.has(c.id) || !to || whyNoFix(c, to)) return;
  CM.fixing.add(c.id);
  paintFixers();
  try {
    await tellSession(to, `Fix comment ${c.id} at ${c.file}:${c.line}, then mark it resolved by AI.`, `Asked ${roleName(to)} to fix comment ${c.id}.`);
  } finally {
    CM.fixing.delete(c.id);
    paintFixers();
  }
}
const paintFixers = () => document.querySelectorAll('[data-fixer]').forEach((el) => el.sync());
async function resolveNow(c, button) {
  const card = button.closest('.cm-card');
  M3.motion.burst(button, 'bg-success');
  if (card) M3.motion.foldAway(card);
  if (!(await act(c.id, c.status === 'resolved_by_ai' ? 'accept' : 'resolve'))) { CM.key = ''; refreshComments(); }
}
function commentActions(c) {
  const el = h('div', { class: 'flex flex-col gap-2 border-0 border-t border-solid border-outline-variant px-3 py-2', 'data-fixer': '' });
  el.sync = () => {
    const to = fixerOf(c), why = whyNoFix(c, to), busy = CM.fixing.has(c.id), picking = el.querySelector('[data-fix-to]')?.matches(':focus');
    const drawn = keyed(el, [to, why, busy, liveChats().map((x) => [x.name, x.label, x.icon, x.state === 'stopped', x.changes_code])], () => [
      h('div', { class: 'flex flex-wrap items-center gap-2' },
        h('span', { class: 'flex flex-wrap gap-2', 'data-comment-acts': '' }, M3.button({ label: 'Fix', disabled: !to || !!why || busy, onClick: () => askToFix(c, to) }),
          M3.button({ label: 'Resolve comment', variant: 'outlined', onClick: (e) => resolveNow(c, e.currentTarget) })),
        h('span', { class: 'ml-auto flex min-w-0 items-center gap-2 text-label-medium text-on-surface-variant' }, h('span', { class: 'shrink-0', text: 'Fix goes to' }),
          goesTo(to, { label: 'Fix goes to', hook: 'data-fix-to', note: (x) => cannotFix(c, x) && "can't change code", onChange: (name) => { CM.fixTo.set(c.id, name); paintFixers(); } }))),
      why && h('div', { role: 'status', class: 'flex items-start gap-2 text-body-small text-on-surface', 'data-no-fix': '' }, M3.icon('warning', { size: 18, cls: 'shrink-0 text-warn-icon' }), h('span', { class: 'min-w-0', text: why }))]);
    if (drawn && picking) el.querySelector('[data-fix-to]').focus({ preventScroll: true });
  };
  el.sync();
  return el;
}
function commentMore(c, more) {
  const items = [...(more || []), { label: 'Close without fixing', icon: 'close', onClick: () => closeComments([c]) }, ownEditable(c) && { label: 'Delete', icon: 'delete', onClick: () => deleteOwn(c) }].filter(Boolean);
  const button = withId(M3.iconButton({ icon: 'more_horiz', label: 'More actions', onClick: () => M3.menu({ label: 'More actions', items }).open(button, { align: 'end' }) }), null, { 'aria-haspopup': 'menu' });
  return button;
}

function wordsOf(body, onEdit) {
  const words = mdOf(body);
  if (!onEdit) return words;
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
  return words;
}
const authorRow = (author, said, ...end) => h('div', { class: 'flex items-center gap-2 text-label-medium text-on-surface-variant' },
  M3.avatar({ initials: author === 'You' ? myInitials() : author[0], agent: author !== 'You', size: 24 }), h('span', { class: 'min-w-0 flex-1' }, said), ...end);
const commentView = ({ author, badge, body, onEdit, onDelete }) => h('div', { class: 'group relative ml-10 mr-4 flex max-w-2xl flex-col gap-1 rounded-large bg-surface-container px-3 py-2.5 font-sans' },
  h('div', { class: 'absolute -left-10 top-1.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100' }, M3.iconButton({ icon: 'delete', label: 'Delete comment', onClick: onDelete })),
  authorRow(author, author, badge), wordsOf(body, onEdit));

async function deleteOwn(c) {
  if (await act(c.id, 'delete')) status('Comment deleted.', 'ok', { action: 'Undo', ms: 10000, onAction: () => act(c.id, 'undelete') });
}

const SEVERITY_ROLES = { blocker: 'fail', major: 'warn' };
const severityChip = (c) => M3.statusBadge({ role: SEVERITY_ROLES[c.severity] || 'neutral', label: capital(c.severity || 'minor'), icon: null, small: true });
// Beside its line and in Review comments: only the header's left end and how a reply is written differ.
function reviewCard(c, { head, draft, more, reply, writing = false }) {
  const author = byName(c.by), open = CM_SHOWN.includes(c.status);
  const said = c.origin ? originLine(c.origin) : [author, c.at && [' · ', h('span', { class: 'whitespace-nowrap', text: MD.hm(c.at) })]];
  return h('div', { class: 'flex min-w-0 flex-col rounded-large border border-solid border-outline-variant bg-surface-container font-sans' },
    h('div', { class: 'flex min-h-9 items-center gap-1 rounded-t-large border-0 border-b border-solid border-outline-variant bg-surface-container-high px-3 text-label-large text-on-surface' }, head, h('span', { class: 'ml-auto flex shrink-0' }, stateChip(c))),
    h('div', { class: 'flex min-w-0 flex-col gap-2 px-3 py-2' }, authorRow(author, said, severityChip(c), open && commentMore(c, more)),
      wordsOf(c.body, open && ownEditable(c) && ((text) => act(c.id, 'edit', { text }))), ...repliesOf(c),
      c.assignee && h('div', { class: 'text-label-medium text-on-surface-variant', text: `Assigned to ${roleName(c.assignee)}` }), draft, open && reply),
    open && !writing && commentActions(c));
}

function commentCard(c) {
  const lines = c.end_line > c.line ? `lines ${c.line} to ${c.end_line}` : `line ${c.line}`;
  const card = c.kind === 'info' ? M3.infoComment({ author: byName(c.by), text: '', line: c.line, onDelete: () => act(c.id, 'delete') })
    : withId(reviewCard(c, { reply: replyBox(c), head: [
      withId(M3.iconButton({ icon: 'expand_more', label: 'Fold to its mark', onClick: () => toggleFold(c.id) }), null, { 'data-fold': '', 'aria-expanded': 'true', class: '-ml-2' }),
      h('span', { class: 'min-w-0 truncate', text: `Comment on ${lines}` })] }), null, { class: 'mx-2 max-w-2xl' });
  if (c.kind === 'info') card.querySelector('p').replaceWith(mdOf(c.body), ...repliesOf(c), originLine(c.origin) || '');
  return h('div', { class: 'cm-card my-1 min-w-0', 'data-comment': c.id, 'data-kind': c.kind, 'data-status': c.status }, card);
}

function startComment(ed) {
  const info = CM.editors.get(ed), at = info?.where(), sel = ed.getSelection(), line = sel?.startLineNumber || ed.getPosition()?.lineNumber;
  if (!at || !line) return;
  const stop = () => { CM.adding = null; paintReviewComments(); };
  const file = at.names.at(-1), last = sel && !sel.isEmpty() ? (sel.endColumn === 1 && sel.endLineNumber > line ? sel.endLineNumber - 1 : sel.endLineNumber) : line;
  const head = h('div', { class: 'flex items-center gap-2 text-label-medium text-on-surface-variant' }, M3.avatar({ initials: myInitials(), size: 24 }),
    h('span', { class: 'font-mono', text: `${file.split('/').pop()}:${line}${last > line ? `-${last}` : ''}` }));
  const box = commentEditor({ head, to: null, onCancel: stop, onSave: async (text, to) => {
    const was = CM.adding;
    CM.adding = null;
    if (!await keepComment({ file, line, end_line: last > line ? last : null, body: text, side: at.side }, to, `${file}:${line}`)) { CM.adding = was; paintReviewComments(); }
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
  await canSubmitReview();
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
  return withId(reviewCard(c, { head: M3.linkChip({ kind: 'path', ref: `${c.file}:${c.line}` }), writing: !!writing, reply: editor || replyField(() => write('reply')),
    draft: !writing && c.status === 'replied' && c.resolve_note && h('div', { class: 'border-l-2 border-outline-variant pl-2 text-body-medium text-on-surface', text: c.resolve_note }),
    more: CM.canSubmit && [{ label: 'Resolve with comment', icon: 'edit_note', onClick: () => write('resolve_with_comment') }] }),
  null, { class: 'shrink-0 outline-primary focus:outline-2', 'data-finding': c.id, tabindex: -1 });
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
const commentPlace = (c) => `${c.file.startsWith('doc:') ? tdDoc(c.file.slice(4))?.title || c.file.slice(4) : c.file.startsWith('note:') ? noteLabel(c.file) : c.file.split('/').pop()}:${c.line}`;
function showComment(c, how = {}) {
  Unread.opened(c.id);
  CM.folded.delete(c.id);
  if (/^(doc|note):/.test(c.file) && !commentsShown(c.file)) showPageComments(c.file, true);
  if (c.file.startsWith('doc:')) return openDocAt(`${c.file.slice(4)}#L${c.line}`, how);
  if (c.file.startsWith('note:')) { const [, kind, ...id] = c.file.split(':'); return openNoteItem(kind, id.join(':'), how); }
  return openFile(c.file, c.line, c.end_line, how);
}
function chatComment(x) {
  const c = liveComment(x), last = (c.replies || []).at(-1), at = commentPlace(c);
  const said = last && last.by !== 'user' ? `${byName(last.by)} replied on ${at}` : `${c.by === 'user' ? 'Your comment' : `${byName(c.by)} commented`} on ${at}`;
  const el = h('div', { class: 'cm-chat flex max-w-2xl items-center gap-2 rounded-large bg-surface-container px-3 py-1 font-sans text-body-medium text-on-surface', 'data-comment': x.id },
    M3.icon('chat_bubble', { size: 18, cls: 'shrink-0 text-primary' }), h('span', { class: 'min-w-0 flex-1 truncate', text: said }),
    M3.button({ label: 'Open', variant: 'text', onClick: (e) => showComment(liveComment(x), howOpened(e)) }));
  el.x = x;
  return el;
}
function paintChatComments() {
  for (const el of document.querySelectorAll('.cm-chat[data-comment]')) if (el.x) el.replaceWith(chatComment(el.x));
}
const commentsShown = (file) => !!prefs.commentsShown?.[file.split(':')[0]];
function showPageComments(file, on) {
  prefs.commentsShown = { ...prefs.commentsShown, [file.split(':')[0]]: on };
  savePrefs();
  paintDocComments();
  paintNoteComments();
  Tabs.paint();
}
const pageRows = (file) => (commentsShown(file) ? CM.list.filter((c) => c.file === file && CM_SHOWN.includes(c.status)).sort((a, b) => a.line - b.line) : []);
function markQuotes(root, rows) {
  if (!root) return;
  const doc = root.ownerDocument, win = doc.defaultView;
  root.querySelectorAll('.cm-qmark').forEach((m) => m.remove());
  root.classList.add('cm-qroot');
  root.quotes = rows.map((c, i) => {
    const quote = splitQuote(c.body).quote, r = quote && (quoteRange(root, { at: -1, quote }) || quoteRange(root, { at: -1, quote: quote.split('\n')[0] }));
    if (!r) return null;
    const m = Object.assign(doc.createElement('span'), { className: 'sg-mark cm-qmark', tabIndex: 0, title: splitQuote(c.body).rest.trim() });
    Object.assign(m.dataset, { comment: c.id, n: String(i + 1) });
    m.setAttribute('role', 'button');
    m.setAttribute('aria-label', `Comment ${i + 1}: ${CM.folded.has(c.id) ? 'open' : 'fold'} it`);
    m.addEventListener('click', () => toggleFold(c.id));
    m.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleFold(c.id); } });
    const end = r.cloneRange();
    end.collapse(false);
    end.insertNode(m);
    return r;
  }).filter(Boolean);
  if (win?.CSS?.highlights) win.CSS.highlights.set('cm-quote', new win.Highlight(...[...doc.querySelectorAll('.cm-qroot')].filter((el) => el.isConnected).flatMap((el) => el.quotes || [])));
}

addChatItemType('comment',(it) => ({ el: h('div', { class: 'item comment-item flex flex-col gap-2', 'data-at': it.at || null }, (it.comments || []).map((c) => chatComment({ delivered_to: it.to, ...c }))) }));
