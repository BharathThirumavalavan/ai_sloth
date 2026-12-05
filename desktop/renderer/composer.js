'use strict';

function paintComposer() {
  msg.placeholder = placeholder();
}

function placeholder() {
  const st = S.st;
  if (S.view === 'diff') return 'Ask the coordinator about this change, e.g. "why line 14?"';
  if (waitingCards().length) return 'Answer the card above with its buttons, or ask anything';
  if (st?.plan && !st.plan.agreed && !st.sloth) return 'Type yes to agree the plan, or say what to change';
  return st?.waiting.length ? 'Reply to the question, or ask anything' : 'Write a message…';
}

const sendReady = () => { const b = $('#send'); if (b) b.disabled = !msg.value.trim() && !S.attachments.length; };
function grow() {
  msg.style.height = 'auto';
  msg.style.height = `${Math.min(msg.scrollHeight, 180)}px`;
  sendReady();
}

function paintTray() {
  sendReady();
  const tray = $('#tray');
  tray.hidden = !S.attachments.length;
  tray.replaceChildren(...S.attachments.map((a) => h('div', { class: `chip${a.busy ? ' busy' : ''}` },
    a.preview ? h('img', { src: a.preview, alt: '' }) : h('span', { class: 'icon', text: a.kind === 'video' ? '▶' : a.kind === 'image' ? '▣' : '▤' }),
    h('span', {}, M3.tooltip(h('div', { class: 'chip-name', text: a.name }), a.name),
      h('div', { class: 'chip-kind', text: a.busy ? 'preparing…' : a.kind === 'video' ? `video · ${plural(a.frames.length, 'still')}` : a.kind })),
    M3.tooltip(M3.pressMorph(h('button', { class: 'remove', 'aria-label': `Remove ${a.name}`, onclick: () => removeAttachment(a) }, Files.icon('close'))), `Remove ${a.name}`))));
}

function discard(a) {
  a.discarded = true;
  for (const f of [a.entry, ...a.frames]) f && api.removeAttachment(f.path);
  if (a.preview?.startsWith('blob:')) URL.revokeObjectURL(a.preview);
}

function removeAttachment(a) {
  S.attachments = S.attachments.filter((x) => x !== a);
  discard(a);
  paintTray();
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

async function attach(name, kindHint, save, blob) {
  const a = { name, kind: kindHint || 'file', busy: true, preview: kindHint === 'image' && blob ? URL.createObjectURL(blob) : null, entry: null, frames: [] };
  S.attachments.push(a);
  paintTray();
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
    S.attachments = S.attachments.filter((x) => x !== a);
    discard(a);
    status(`Not attached: ${e.message}`, 'bad');
  }
  a.busy = false;
  paintTray();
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
function addFiles(files) {
  for (const f of files) {
    attach(nameOf(f), kindOf(f.type), () => saveFile(f), f);
  }
}

async function onPaste(e) {
  const dt = e.clipboardData, text = dt.getData('text/plain'), files = pastedFiles(dt);
  if (files.length) { e.preventDefault(); return addFiles(files); }
  if (text) return setTimeout(grow);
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
  status(`Sending your ${said} to the coordinator…`);
  const r = await api.call('send', { line: text, files: [], role: null, smith: false, plan_version: null });
  if (!r.ok) return say(r);
  unhold(kind, list);
  if (S.view === 'diff') paintDiff();
  status(`✓ ${said[0].toUpperCase()}${said.slice(1)} sent to the coordinator: ${plural(list.length, each)}.`, 'ok');
  refreshState(true);
  refreshTeam();
  return r;
}

function submitReview() {
  const list = [...review()];
  return sendHeld('review', list, [`Code review: ${plural(list.length, 'comment')} to fix.`, ...list.map((c, i) => `${i + 1}. ${commentLine(c, c.comment)}`)].join('\n'), 'review', 'comment');
}

async function submit() {
  const typed = msg.value.trim(), quoted = REPLY.take(), text = quoted && typed ? `${quoteBlock(quoted.text)}\n${typed}` : typed;
  if (S.attachments.some((a) => a.busy)) return status('One moment: an attachment is still being prepared.');
  if (!text && !S.attachments.length) return null;
  if (S.view === 'chat' && !S.st?.sloth && S.st?.plan && !S.st.plan.agreed && Date.now() - S.planSince < SETTLE_MS) return status('The plan just changed. Read it, then press Enter again.');
  const draft = { text: msg.value, attachments: S.attachments };
  const files = draft.attachments.map((a) => ({ path: a.entry.path, name: a.entry.name, kind: a.kind, frames: a.frames.map((f) => f.path) }));
  remember(typed);
  REPLY.clear();
  msg.value = '';
  S.attachments = [];
  paintTray();
  grow();
  const pending = $('#pending').appendChild(buildItem({ type: 'you', text, files }).el);
  pending.classList.add('sending');
  toBottom();
  const r = await api.call('send', { line: text, files, role: null, smith: false, plan_version: S.view === 'chat' ? S.st?.plan?.version ?? null : null });
  if (r.ok) await refreshState(true);
  pending.remove();
  if (r.ok) {
    draft.attachments.forEach((a) => a.preview?.startsWith('blob:') && URL.revokeObjectURL(a.preview));
    toBottom();
    refreshTeam();
    refreshPeek();
  } else if (!msg.value && !S.attachments.length) {
    msg.value = draft.text;
    REPLY.quote ||= quoted;
    paintStrip();
    S.attachments = draft.attachments;
    paintTray();
    grow();
  } else draft.attachments.forEach(discard);
  if (!r.ok || !/^Sent to the coordinator\.?$/.test(r.status || '')) say(r);
  else status('');
  if (r.asking) S.statusOf = { role: r.asking, after: S.teamAsked };
}

function wireComposer() {
  msg.addEventListener('input', (e) => { grow(); if (e.isTrusted && S.statusKind === 'bad') status(''); });
  msg.addEventListener('paste', onPaste);
  $('#box-tools').replaceChildren(withId(M3.iconButton({ icon: 'add', label: 'Attach images, videos or files (or paste, or drop them here)', onClick: () => $('#file').click() }), 'attach'),
    withId(M3.iconButton({ icon: 'arrow_upward', label: 'Send (Enter)', variant: 'filled', size: 32, disabled: true, onClick: submit }), 'send'));
  $('#file').addEventListener('change', (e) => { addFiles([...e.target.files]); e.target.value = ''; });
  $('#drop').replaceChildren(h('span', { class: 'mb-2 flex size-14 items-center justify-center rounded-full bg-primary-container text-on-primary-container shadow-level-2' }, M3.icon('cloud_upload', { size: 24 })),
    h('div', { class: 'text-title-large-emphasized text-on-surface', text: 'Drop to attach' }), h('div', { class: 'text-body-medium text-on-surface-variant', text: 'Pictures and files go with your next message.' }));
  const cover = () => {
    const chat = $('#page-chat'), r = chat.getClientRects().length ? chat.getBoundingClientRect() : null;
    const bottom = r && ($('#composer').getClientRects().length ? $('#composer').getBoundingClientRect().top : r.bottom - 16);
    $('#drop').style.inset = r ? `${r.top + 16}px ${innerWidth - r.right + 16}px ${innerHeight - bottom}px ${r.left + 16}px` : '';
    $('#drop').hidden = false;
  };
  let depth = 0;
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  addEventListener('dragenter', (e) => { if (hasFiles(e) && !depth++) cover(); });
  addEventListener('dragleave', (e) => { if (hasFiles(e) && --depth <= 0) { depth = 0; $('#drop').hidden = true; } });
  addEventListener('dragover', (e) => hasFiles(e) && e.preventDefault());
  addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0;
    $('#drop').hidden = true;
    addFiles([...e.dataTransfer.files]);
  });
}
