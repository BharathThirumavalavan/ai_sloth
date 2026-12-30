'use strict';

const canWrite = () => !!S.chatWith || !!S.st?.draft;
function paintComposer() {
  const starts = !S.chatWith && canWrite();
  msg.disabled = !canWrite();
  msg.placeholder = placeholder();
  $('#chat-mode').hidden = starts;
  $('#chat-one-time').hidden = !starts;
  paintModel();
  sendReady();
}

function paintModel() {
  const { model, effort } = tuneNow(S.chatWith);
  $('#chat-tune').setLabel([modelName(model), STEP_EFFORTS.find(([v]) => v === effort)?.[1]].filter(Boolean).join(' · ') || 'Model');
}

const REPLY_LENGTHS = [['auto', 'Auto'], ['short', 'Short'], ['medium', 'Medium'], ['long', 'Long']];
const lengthKey = () => `${S.info?.issue}/${S.chatWith}`;
const replyLength = () => prefs.replyLength?.[lengthKey()] || 'auto';
function setReplyLength(id) {
  (prefs.replyLength ||= {})[lengthKey()] = id;
  savePrefs();
}

function placeholder() {
  if (!S.chatWith && canWrite()) return 'Ask something, or start working…';
  if (!S.chatWith) return 'Start a session with + in Sessions to write here.';
  if (S.view === 'diff') return `Ask ${roleName(S.chatWith)} about this change, e.g. "why line 14?"`;
  return waitingCards().some((c) => askedHere(c.by)) ? 'Answer the card above with its buttons, or ask anything' : 'Write a message…';
}

const boxEmpty = () => !msg.value.trim() && !S.attachments.length;
const offersStop = () => boxEmpty() && stateOf(openChat()) === 'working';
function sendReady() {
  const b = $('#send');
  if (!b) return;
  const stop = offersStop();
  b.set({ icon: stop ? 'stop' : 'arrow_upward', label: stop ? 'Stop' : 'Send (Enter)', disabled: stop ? S.stopping === S.chatWith : !canWrite() || boxEmpty() });
  b.querySelector('.icon').classList.toggle('icon-filled', stop);
}

async function stopTurn() {
  const role = S.stopping = S.chatWith;
  sendReady();
  const r = await api.call('interrupt', { role });
  if (r.ok) { await refreshState(true); await readTeam(); }
  S.stopping = null;
  sendReady();
  if (r.ok) status('');
  else say(r);
}
const kindIcon = (a) => (a.kind === 'video' ? 'movie' : a.kind === 'image' ? 'image' : 'description');
function paintTray() {
  sendReady();
  const tray = $('#tray');
  tray.hidden = !S.attachments.length;
  tray.replaceChildren(...S.attachments.map((a) => h('div', { class: `chip${a.busy ? ' busy' : ''}` },
    a.preview ? h('img', { src: a.preview, alt: '' }) : h('span', { class: 'icon', text: kindIcon(a) }),
    h('span', { class: 'min-w-0 flex-1' }, M3.tooltip(h('div', { class: 'chip-name', text: a.name }), a.name),
      h('div', { class: 'chip-kind', text: a.busy ? 'preparing…' : a.kind === 'video' ? `video · ${plural(a.frames.length, 'still')}` : a.kind })),
    withId(M3.iconButton({ icon: 'close', label: `Remove ${a.name}`, onClick: () => removeAttachment(a) }), null, { class: 'remove self-start' }))));
}

function discard(a) {
  a.discarded = true;
  for (const f of [a.entry, ...a.frames]) f && api.removeAttachment(f.path);
  if (a.preview?.startsWith('blob:')) URL.revokeObjectURL(a.preview);
}

const TRAY = () => ({ list: S.attachments, paint: paintTray });
const unlist = (list, a) => list.includes(a) && list.splice(list.indexOf(a), 1);

function removeAttachment(a, to = TRAY()) {
  unlist(to.list, a);
  discard(a);
  to.paint();
}

const wait = (target, event, ms) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error(`no ${event}`)), ms);
  target.addEventListener(event, () => { clearTimeout(timer); resolve(); }, { once: true });
  target.addEventListener('error', () => { clearTimeout(timer); reject(new Error('could not be read')); }, { once: true });
});

async function stills(blob, name) {
  const v = document.createElement('video'), out = [];
  v.muted = true;
  v.preload = 'auto';
  v.src = URL.createObjectURL(blob);
  try {
    await wait(v, 'loadeddata', 8000);
    const d = v.duration, times = Number.isFinite(d) && d > 1 ? [0.04, 0.35, 0.65, 0.95].map((f) => f * d) : [0];
    const scale = Math.min(1, 1280 / (v.videoWidth || 1280));
    const canvas = h('canvas', { width: Math.round((v.videoWidth || 1280) * scale), height: Math.round((v.videoHeight || 720) * scale) });
    for (const [i, t] of times.entries()) {
      if (i || t) { v.currentTime = t; await wait(v, 'seeked', 5000); }
      canvas.getContext('2d').drawImage(v, 0, 0, canvas.width, canvas.height);
      const jpg = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.82));
      const saved = jpg && await api.attachBytes(`${name.replace(/\.[^.]+$/, '')}-still-${i + 1}.jpg`, await jpg.arrayBuffer());
      if (saved && !saved.error) out.push(saved);
    }
  } catch (e) {
    console.warn(`stills of ${name}: ${e.message}`);
  } finally { URL.revokeObjectURL(v.src); }
  return out;
}

const MAX_STILLS_BYTES = 400 * 1024 * 1024;

async function attach(name, kindHint, save, blob, to = TRAY()) {
  const a = { name, kind: kindHint || 'file', busy: true, preview: kindHint === 'image' && blob ? URL.createObjectURL(blob) : null, entry: null, frames: [] };
  to.list.push(a);
  to.paint();
  try {
    const saved = await save();
    if (!saved || saved.error) throw new Error(saved?.error || 'nothing to attach');
    Object.assign(a, { entry: saved, name: saved.name, kind: kindHint || saved.kind });
    if (a.kind === 'image') a.preview = a.preview || saved.url;
    if (a.kind === 'video' && saved.size <= MAX_STILLS_BYTES) {
      a.frames = await stills(blob || await (await fetch(saved.url)).blob(), saved.name);
      a.preview = a.frames[0]?.url || null;
    }
    if (a.discarded) discard(a);
  } catch (e) {
    unlist(to.list, a);
    discard(a);
    status(`Not attached: ${e.message}`, 'bad');
  }
  a.busy = false;
  to.paint();
}

const nameOf = (f) => f.name || `pasted.${(f.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`;
async function saveFile(f) {
  return api.attachFile(f) || api.attachBytes(nameOf(f), await f.arrayBuffer());
}
function pastedFiles(dt) {
  const files = [...dt.files];
  return files.length && !(dt.getData('text/plain') && files.every((f) => !api.pathOf(f))) ? files : [];
}

const kindOf = (type) => (type?.startsWith('image/') ? 'image' : type?.startsWith('video/') ? 'video' : null);
function addFiles(files, to) {
  for (const f of files) {
    attach(nameOf(f), kindOf(f.type), () => saveFile(f), f, to);
  }
}
const pickFiles = (to) => { $('#file').to = to; $('#file').click(); };

async function onPaste(e) {
  const dt = e.clipboardData, text = dt.getData('text/plain'), files = pastedFiles(dt);
  if (files.length) { e.preventDefault(); return addFiles(files); }
  if (text) return setTimeout(sendReady);
  e.preventDefault();
  const saved = await api.clipboardImage();
  return saved && attach('pasted.png', 'image', async () => saved, null);
}

function remember(line) {
  if (line && S.history[S.history.length - 1] !== line) S.history.push(line);
  S.histPos = S.history.length;
}

function commentLine(p, comment) {
  const t = p.text.trim(), said = t.length > 200 ? `${t.slice(0, 200)}…` : t;
  return `${p.where}${p.before ? `, line ${p.n} before the change` : `:${p.n}`} ${said ? `\`${said}\`` : '(an empty line)'} — ${comment}`;
}

async function sendHeld(kind, list, text, said, each) {
  if (!list.length) return null;
  const to = await sessionToSend();
  if (!to) return null;
  status(`Sending your ${said} to ${roleName(to)}…`);
  const r = await api.call('send', { line: text, files: [], role: to, plan_version: null });
  if (!r.ok) return say(r);
  unhold(kind, list);
  if (S.view === 'diff') paintDiff();
  status(`${capital(said)} sent to ${roleName(to)}: ${plural(list.length, each)}.`, 'ok');
  refreshState(true);
  refreshTeam();
  return r;
}

function submitReview() {
  const list = [...review()];
  return sendHeld('review', list, [`Code review: ${plural(list.length, 'comment')} to fix.`, ...list.map((c, i) => `${i + 1}. ${commentLine(c, c.comment)}`)].join('\n'), 'review', 'comment');
}

const MENTION_KINDS = [['doc', 'Docs', 'description'], ['comment', 'Comments', 'comment'], ['file', 'Files', 'draft']];
const MN = { el: null, rows: [], at: 0, files: null };

function mentionRows(kind, query, line) {
  const q = query.toLowerCase(), has = (...t) => t.some((x) => String(x).toLowerCase().includes(q));
  if (line !== undefined && kind !== 'comment') return [{ id: 'line', icon: 'tag', label: line ? `Line ${line}` : `The whole ${kind}, or type a line number`, put: `${kind}:${query}${line ? `#L${line}` : ''} ` }];
  if (!kind) return MENTION_KINDS.filter(([k, label]) => has(k, label)).map(([k, label, icon]) => ({ id: k, label, icon, put: `@${k}:`, more: true }));
  if (kind === 'doc') return TD.docs.filter((d) => has(d.title, d.slug)).map((d) => ({ id: d.slug, label: d.title, icon: 'description', put: `@doc:${d.slug}#`, more: true }));
  if (kind === 'comment') return CM.list.filter((c) => CM_SHOWN.includes(c.status) && has(c.id, c.file, c.body)).map((c) => ({ id: c.id, label: `${c.id} · ${c.file}:${c.line} · ${c.body.slice(0, 60)}`, icon: 'comment', put: `comment:${c.id} ` }));
  if (!MN.files) { MN.files = []; api.call('files_paths').then((r) => { MN.files = r.paths || []; paintMention(); }); }
  return MN.files.filter((p) => has(p)).slice(0, 200).map((p) => ({ id: p, label: p, icon: 'draft', put: `@file:${p}#`, more: true }));
}
const mentionToken = () => /@([a-z]*)(?::([^\s#]*))?(?:#(\d*))?$/.exec(msg.value.slice(0, msg.selectionStart));
const mentionKind = (m) => (m && m[2] !== undefined && MENTION_KINDS.some(([k]) => k === m[1]) ? m[1] : null);
const closeMention = () => { MN.el?.remove(); MN.el = null; MN.rows = []; MN.at = 0; };
function cancelMention() {
  const m = mentionToken();
  if (m && MN.rows.length) msg.setRangeText(MN.rows[0].id === 'line' ? MN.rows[0].put : '', msg.selectionStart - m[0].length, msg.selectionStart, 'end');
  closeMention();
  sendReady();
}
function paintMention() {
  const m = mentionToken(), kind = mentionKind(m);
  MN.rows = m ? mentionRows(kind, (kind ? m[2] : m[1]) || '', kind ? m[3] : undefined) : [];
  if (!MN.rows.length) return closeMention();
  MN.at = Math.min(MN.at, MN.rows.length - 1);
  MN.el ||= document.body.appendChild(h('div', { id: 'mention', class: 'fixed z-30 max-h-60 overflow-y-auto rounded-medium bg-surface-container shadow-level-2' }));
  const r = $('#box').getBoundingClientRect();
  Object.assign(MN.el.style, { left: `${r.left}px`, width: `${r.width}px`, bottom: `${innerHeight - r.top + 4}px` });
  MN.el.replaceChildren(M3.list({ label: kind ? `Pick from ${kind}` : 'Pick what to point at', selected: MN.rows[MN.at].id, onSelect: (id) => pickMention(MN.rows.find((x) => x.id === id)),
    items: MN.rows.map((x) => ({ id: x.id, label: x.label, icon: x.icon, title: x.label })) }));
  return MN.el.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
}
function pickMention(row) {
  const m = mentionToken();
  if (!m || !row) return;
  msg.setRangeText(row.put, msg.selectionStart - m[0].length, msg.selectionStart, 'end');
  msg.focus();
  msg.dispatchEvent(new Event('input'));
  if (!row.more) closeMention();
}
function mentionKeys(e) {
  if (!MN.rows.length) return;
  const move = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (move) MN.at = (MN.at + move + MN.rows.length) % MN.rows.length;
  else if (e.key === 'Enter' || e.key === 'Tab') pickMention(MN.rows[MN.at]);
  else if (e.key === 'Escape') cancelMention();
  else return;
  e.preventDefault();
  e.stopImmediatePropagation();
  if (move) paintMention();
}

async function submit(card) {
  if (!S.chatWith && canWrite() && (card || msg.value.trim() || S.attachments.length) && !await StartPage.begin()) return null;
  const typed = card ? card.text : msg.value.trim(), quoted = !card && REPLY.take(), text = quoted && typed ? `${quoteBlock(quoted.text)}\n${typed}` : typed;
  const draft = { text: msg.value, attachments: card ? card.attachments : S.attachments };
  if (draft.attachments.some((a) => a.busy)) return status('One moment: an attachment is still being prepared.');
  if (!text && !draft.attachments.length) return null;
  if (!S.chatWith) return status('Start a session with + in Sessions first.', 'bad');
  const files = draft.attachments.map((a) => ({ path: a.entry.path, name: a.entry.name, kind: a.kind, frames: a.frames.map((f) => f.path) }));
  remember(typed);
  if (!card) {
    REPLY.clear();
    msg.value = '';
    S.attachments = [];
    paintTray();
    sendReady();
  }
  const pending = $('#pending').appendChild(buildItem({ type: 'you', text, files }).el);
  pending.classList.add('sending');
  M3.motion.enter(pending);
  const to = S.sendingTo = S.chatWith;
  paintNow();
  toBottom();
  await WorkMode.settled();
  const r = await api.call('send', { line: text, files, role: to, plan_version: null, length: replyLength() === 'auto' ? null : replyLength() });
  if (r.ok && quoted?.card && typed) await answerAsks([[quoted.card, 0, typed]]);
  if (r.ok) await refreshState(true);
  if (S.sendingTo === to) S.sendingTo = null;
  paintNow();
  pending.remove();
  if (r.ok) {
    draft.attachments.forEach((a) => a.preview?.startsWith('blob:') && URL.revokeObjectURL(a.preview));
    toBottom();
    refreshTeam();
    refreshPeek();
  } else if (!card && !msg.value && !S.attachments.length) {
    msg.value = draft.text;
    REPLY.quote ||= quoted;
    paintStrip();
    S.attachments = draft.attachments;
    paintTray();
    sendReady();
  } else if (!card) draft.attachments.forEach(discard);
  if (!r.ok || r.status !== 'Sent.') say(r);
  else status('');
  return r.ok;
}

function tuneNow(role) {
  if (!role && canWrite()) return StartPage.picked();
  const [model, effort] = String((role && sessionRow(role)?.model) || '').split(' · ');
  return { model, effort };
}
function chatTune(anchor, role = S.chatWith) {
  if (!role && !canWrite()) return status('Start a session with + in Sessions first.', 'bad');
  const m = sessionRow(role), { model, effort } = tuneNow(role);
  const change = async (to) => {
    if (!role) return StartPage.tune(to);
    if (m?.state === 'working' && !await askYes({ headline: `Restart the ${roleName(role)} now?`, hook: 'chat-tune', yes: 'Restart',
      body: 'It is working: the restart stops this turn. It comes back with its history.' })) return;
    status(`Restarting the ${roleName(role)}…`);
    resumeSession(role, to.model || null, to.effort || null);
  };
  M3.menu({ label: 'Model and effort', items: [
    { label: `Model: ${modelName(model) || 'Its own'}`, icon: 'neurology', items: modelOptions().map(([v, l]) => ({ value: v, label: l, selected: v === modelPick(model), onClick: () => change({ model: v }) })) },
    { label: `Effort: ${STEP_EFFORTS.find(([v]) => v === effort)?.[1] || 'its own'}`, icon: 'speed', items: STEP_EFFORTS.map(([v, l]) => ({ value: v, label: l, selected: v === effort, onClick: () => change({ effort: v }) })) },
    ...(role ? [{ label: `Reply length: ${REPLY_LENGTHS.find(([v]) => v === replyLength())[1]}`, icon: 'short_text', items: REPLY_LENGTHS.map(([v, l]) => ({ value: v, label: l, selected: v === replyLength(), onClick: () => setReplyLength(v) })) }] : []),
  ] }).open(anchor);
}

const addMenu = () => M3.menu({ label: 'Add to the message', items: [
  { label: 'Attach files…', icon: 'attach_file', value: 'files', onClick: () => pickFiles() },
  { label: 'Prompt card', icon: 'list_alt', value: 'prompt-card', selected: PC.open, onClick: () => (PC.open ? closePromptCard() : openPromptCard()) },
] }).open($('#attach'), { side: 'above' });

function wireComposer() {
  msg.addEventListener('input', (e) => { sendReady(); paintMention(); if (e.isTrusted && S.statusKind === 'bad') status(''); });
  msg.addEventListener('keydown', mentionKeys);
  msg.addEventListener('blur', () => setTimeout(() => { if (!MN.el?.contains(document.activeElement) && document.activeElement !== msg) cancelMention(); }, 150));
  msg.addEventListener('paste', onPaste);
  $('#box-tools').replaceChildren(withId(M3.iconButton({ icon: 'add', label: 'Attach files or open the prompt card', size: 32, onClick: addMenu }), 'attach', { 'aria-haspopup': 'menu' }),
    withId(WorkMode.button(), null, { class: 'mr-auto' }), withId(oneTimeChip(), 'chat-one-time', { class: 'mr-auto', hidden: '' }),
    withId(M3.button({ label: 'Model', variant: 'quiet', trailing: 'expand_more', onClick: () => chatTune($('#chat-tune')) }), 'chat-tune', { 'aria-haspopup': 'menu', title: 'Model, effort and reply length of this chat' }),
    withId(M3.iconButton({ icon: 'arrow_upward', label: 'Send (Enter)', variant: 'filled', size: 32, disabled: true, onClick: () => (offersStop() ? stopTurn() : submit()) }), 'send'));
  const picker = withId(M3.filePicker({ onPick: (files) => addFiles(files, picker.to) }), 'file');
  $('#box').append(picker);
  $('#drop').replaceChildren(h('span', { class: 'mb-2 flex size-14 items-center justify-center rounded-full bg-primary-container text-on-primary-container shadow-level-2' }, M3.icon('cloud_upload', { size: 24 })),
    h('div', { class: 'text-title-large-emphasized text-on-surface', text: 'Drop to attach' }), h('div', { class: 'text-body-medium text-on-surface-variant', text: 'Pictures and files go with your next message.' }));
}
