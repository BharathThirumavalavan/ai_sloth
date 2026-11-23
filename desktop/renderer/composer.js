'use strict';
// The message box: its text, its attachments, sending. Loaded after app.js, whose names it uses.

// ---- the input: text, attachments, sending -------------------------------------------------------------------
function paintComposer() {
  const target = $('#target'), role = S.role, prompt = watchingSession() && !!S.peek?.prompt;
  target.hidden = S.view !== 'peek';
  target.className = prompt ? 'amber' : '';
  target.textContent = S.view !== 'peek' ? '' : S.smith ? `What you type here goes to Agent Smith through the ${role}. Esc goes back.`
    : prompt ? `▲ The ${role} waits for your choice: answer with a button above or its number key.`
      : `What you type here goes straight to the ${role}, not through the coordinator. Esc goes back.`;
  msg.placeholder = placeholder();
}

// The grey words in the empty message box: who the line goes to on this page, else the first thing that waits.
function placeholder() {
  const st = S.st;
  if (S.view === 'peek') return S.smith ? 'Ask Agent Smith something' : `Message the ${S.role} directly`;
  if (S.view === 'diff') return 'Ask the coordinator about this change, e.g. "why line 14?"';
  if (waitingCards().length) return 'Answer the card above with its buttons, or ask anything';
  if (st?.plan && !st.plan.agreed && !st.sloth) return 'Type yes to agree the plan, or say what to change';
  return st?.waiting.length ? 'Reply to the question, or ask anything' : 'Tell the coordinator what you need';
}

function grow() {
  msg.style.height = 'auto';
  msg.style.height = `${Math.min(msg.scrollHeight, 180)}px`;
}

function paintTray() {
  const tray = $('#tray');
  tray.hidden = !S.attachments.length;
  tray.replaceChildren(...S.attachments.map((a) => h('div', { class: `chip${a.busy ? ' busy' : ''}` },
    a.preview ? h('img', { src: a.preview, alt: '' }) : h('span', { class: 'icon', text: a.kind === 'video' ? '▶' : a.kind === 'image' ? '▣' : '▤' }),
    h('span', {}, h('div', { class: 'chip-name', title: a.name, text: a.name }),
      h('div', { class: 'chip-kind', text: a.busy ? 'preparing…' : a.kind === 'video' ? `video · ${plural(a.frames.length, 'still')}` : a.kind })),
    h('button', { class: 'remove', 'aria-label': `Remove ${a.name}`, text: '×', onclick: () => removeAttachment(a) }))));
}

// An attachment that will not be sent: its copies in the group folder go, and so does its preview.
function discard(a) {
  a.discarded = true;
  for (const f of [a.entry, ...a.frames]) f && api.removeAttachment(f.path);
  if (a.preview?.startsWith('blob:')) URL.revokeObjectURL(a.preview);
}

function removeAttachment(a) {
  S.attachments = S.attachments.filter((x) => x !== a);
  discard(a);
  paintTray();
  msg.focus();
}

const wait = (target, event, ms) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error(`no ${event}`)), ms);
  target.addEventListener(event, () => { clearTimeout(timer); resolve(); }, { once: true });
  target.addEventListener('error', () => { clearTimeout(timer); reject(new Error('could not be read')); }, { once: true });
});

// A session cannot play a video, so up to four still pictures across its length go with it.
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
  } catch (e) {  // a video this window cannot play, or a still it could not save: the video still goes, with the stills it has
    console.warn(`stills of ${name}: ${e.message}`);
  } finally { URL.revokeObjectURL(v.src); }
  return out;
}

// shortcut: a video given as a path is read into memory once for its stills; above 400 MB it goes without stills.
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
    if (a.discarded) discard(a);  // taken back while it was being prepared: what was saved since goes too
  } catch (e) {
    S.attachments = S.attachments.filter((x) => x !== a);
    discard(a);
    status(`Not attached: ${e.message}`, 'bad');
  }
  a.busy = false;
  paintTray();
}

// A pasted picture has no name of its own: it is named after its kind.
const nameOf = (f) => f.name || `pasted.${(f.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`;
// A file from the disk is copied into the task's folder by its path; one with no place on disk, by its bytes.
async function saveFile(f) {
  const src = api.pathOf(f);
  return src ? api.attachPath(src) : api.attachBytes(nameOf(f), await f.arrayBuffer());
}
// The files a paste carries, when the files are what was copied. Cells copied from a spreadsheet, or text from some
// pages, also carry a picture of themselves (a file with no place on disk): there the words are what was copied.
function pastedFiles(dt) {
  const files = [...dt.files];
  return files.length && !(dt.getData('text/plain') && files.every((f) => !api.pathOf(f))) ? files : [];
}

const kindOf = (type) => (type?.startsWith('image/') ? 'image' : type?.startsWith('video/') ? 'video' : null);
function addFiles(files) {
  for (const f of files) {
    attach(nameOf(f), kindOf(f.type), () => saveFile(f), f);
  }
  msg.focus();
}
const addPaths = (paths) => paths.forEach((p) => attach(p.split('/').pop(), null, () => api.attachPath(p), null));

async function onPaste(e) {
  const dt = e.clipboardData, text = dt.getData('text/plain'), files = pastedFiles(dt);
  if (files.length) { e.preventDefault(); return addFiles(files); }
  const uris = (dt.getData('text/uri-list') || text).split(/\r?\n/).map((s) => s.trim()).filter((s) => s && !s.startsWith('#'));
  if (uris.length && uris.every((u) => u.startsWith('file://'))) {  // files copied in a file manager
    e.preventDefault();
    return addPaths(uris.map((u) => decodeURIComponent(new URL(u).pathname)));
  }
  if (text) return setTimeout(grow);  // plain text: the input takes it as it is, line breaks kept
  e.preventDefault();  // a picture copied as a picture, which the page's own paste did not carry
  const saved = await api.clipboardImage();
  return saved && attach('pasted.png', 'image', async () => saved, null);
}

function remember(line) {
  if (line && S.history[S.history.length - 1] !== line) S.history.push(line);
  S.histPos = S.history.length;
}

async function submit() {
  const text = msg.value.trim();
  const role = S.view === 'peek' ? S.role : null, smith = S.view === 'peek' && S.smith;
  if (S.attachments.some((a) => a.busy)) return status('One moment: an attachment is still being prepared.');
  if (!text && !S.attachments.length) return null;
  // the plan row changed a moment ago (a new version, or it now waits): an Enter already on its way is not a yes to it
  // (not in an ai_sloth task: there a typed line never agrees a plan, only its card does)
  if (S.view === 'chat' && !S.st?.sloth && S.st?.plan && !S.st.plan.agreed && Date.now() - S.planSince < SETTLE_MS) return status('The plan just changed. Read it, then press Enter again.');
  const draft = { text: msg.value, attachments: S.attachments };
  const files = draft.attachments.map((a) => ({ path: a.entry.path, name: a.entry.name, kind: a.kind, frames: a.frames.map((f) => f.path) }));
  remember(text);
  msg.value = '';
  S.attachments = [];
  paintTray();
  grow();
  const pending = !role && $('#pending').appendChild(buildItem({ type: 'you', text, files }).el);
  if (pending) { pending.classList.add('sending'); toBottom(); }
  status(`Sending to the ${role ? (smith ? `${role} for Agent Smith` : role) : 'coordinator'}…`);
  // a yes agrees a plan only while that plan is on the screen: from a diff, no plan version goes with the line
  const r = await api.call('send', { line: text, files, role, smith, plan_version: S.view === 'chat' ? S.st?.plan?.version ?? null : null });
  if (r.ok) await refreshState(true);
  pending && pending.remove();
  if (r.ok) {
    draft.attachments.forEach((a) => a.preview?.startsWith('blob:') && URL.revokeObjectURL(a.preview));
    toBottom();
    refreshTeam();
    refreshPeek();
  } else if (!msg.value && !S.attachments.length) {  // not sent: the line and its files are back in the input
    msg.value = draft.text;
    S.attachments = draft.attachments;
    paintTray();
    grow();
  } else draft.attachments.forEach(discard);  // the user is already writing the next line: the unsent files are not kept
  return say(r);
}

function wireComposer() {
  msg.addEventListener('input', (e) => { grow(); if (e.isTrusted && S.statusKind === 'bad') status(''); });
  msg.addEventListener('paste', onPaste);
  $('#attach').addEventListener('click', () => $('#file').click());
  $('#file').addEventListener('change', (e) => { addFiles([...e.target.files]); e.target.value = ''; });
  let depth = 0;  // dragenter and dragleave fire for every element the pointer crosses
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  addEventListener('dragenter', (e) => { if (hasFiles(e)) { depth++; $('#drop').hidden = false; } });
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
