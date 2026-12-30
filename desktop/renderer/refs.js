'use strict';

const REFS = { exists: new Map(), asking: false, queued: new Set(), band: null, opened: null, read: window.sloth?.address };
const hostOf = (url) => (URL.canParse(url) ? new URL(url).host : url);
const recordRule = (kind, who = `the ${kind}`) => ({ opens: (id, how) => openAddress(`${kind}:${id}`, how), says: () => `Shows ${who} in the chat's Progress` });
const PROGRESS_RULE = { opens: (id, how) => openChatProgress(how), says: () => 'Opens the chat\'s Progress' };
const showSecrets = () => { if (!S.layout.sideOpen || S.layout.activity !== 'notes') showSideTab('notes'); };
const SETTINGS_WORDS = { connections: 'Settings, Connections', import: 'Settings, Import', secrets: 'Secrets' };
const LINK_RULES = {
  settings: { opens: (id) => (id === 'secrets' ? showSecrets() : Settings.open(id)), says: (id) => `Opens ${SETTINGS_WORDS[id]}` },
  path: { opens: (ref, how) => openPathRef(ref, how), says: (ref) => `Opens ${ref.replace(/:\d+(-\d+)?$/, '').split('/').pop()} in the editor` },
  web: { opens: (url) => openWeb(url), says: (url) => `Opens ${hostOf(url)} in your browser` },
  doc: { opens: (id, how) => openDocAt(id, how), says: (id) => (id.includes('#L') ? `Opens the doc at ${id.split('#')[1]}` : 'Opens the doc in a tab') },
  comment: { opens: (id, how) => openCommentRef(id, how), says: () => 'Opens the comment where it was left' },
  msg: { opens: (id) => goToMessage(id), says: (id) => `${linkName('msg', id).tip} in this chat` },
  message: { opens: (id) => openMessage(id), says: () => 'Goes to the message in its chat' },
  chat: { opens: (id) => byHandle('chat', id, (name) => (isSession(name) ? pickChat(name) : status(`There is no chat ${name} in this task.`, 'bad'))),
    says: (id) => linkName('chat', id).tip },
  session: { opens: (id, how) => byHandle('session', id, (role) => (isSession(role) ? Tabs.open(sessionTab(role)) : openAddress(`session:${role}`, how))),
    says: () => 'Opens the session' },
  diff: { opens: (id, how) => openDiffAt(id, how), says: () => 'Opens the change in a diff tab' },
  terminal: { opens: (id, how) => openTerminal(id, how), says: () => 'Opens the terminal' },
  decision: recordRule('decision'), activity: recordRule('activity'), error: recordRule('error'), review: recordRule('review'), user: recordRule('user', 'you'),
  app: recordRule('app', 'ai_sloth'), progress: PROGRESS_RULE, evidence: PROGRESS_RULE,
  lint: { opens: () => Panel.show('problems'), says: () => 'Opens the Problems panel' },
  note: { opens: () => status('Notes can\'t be opened here yet', 'bad'), says: () => 'Notes can\'t be opened here yet' },
  secret: { opens: null, says: () => 'Secret: name only' },
};

async function readAddress(address) {
  const r = REFS.read ? await REFS.read(address).catch(() => null) : null;
  if (!r?.ok) status(r?.status || `This ${address.slice(0, address.indexOf(':'))} can't be opened yet`, 'bad');
  return r?.ok ? r : null;
}
async function byHandle(kind, id, go) {
  const handle = /^[0-9a-f]{8}-/.test(id) ? (await readAddress(`${kind}:${id}`))?.[kind]?.handle : id;
  return handle && go(handle);
}
async function openAddress(address, how = {}) {
  const r = await readAddress(address);
  if (!r) return null;
  REFS.opened = { address, ...r };
  for (const el of document.querySelectorAll('#items [data-activity]')) {
    if (el.dataset.link === address) el.setAttribute('aria-current', 'true'); else el.removeAttribute('aria-current');
  }
  return openChatProgress(how);
}

const howOpened = (e, from = 'link') => ({ from, ctrl: !!(e?.ctrlKey || e?.metaKey) });
const FROM_SIDE = { from: 'side' };
function openClicked(tab, how = {}) {
  repaint(tab.key);
  if (how.drop) return openDropped(tab, how.drop);
  return setLayout(Layout.place(S.layout, tab, how));
}
function openFile(path, line = null, end = null, how = FROM_SIDE) {
  const key = `file:${path}`;
  D.reveal = line && { key, line };
  openClicked({ kind: 'file', key, path }, how);
  if (line && !how.ctrl) lightLines(key, line, end || line);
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

function openRef(address, how = {}) {
  const [kind, id] = refParts(address), opens = LINK_RULES[kind]?.opens;
  return opens ? opens(id, how) : status(`A ${kind} link can't be opened here`, 'bad');
}
M3.openLink = ({ kind, ref }, e) => openRef(`${kind}:${ref}`, howOpened(e));
M3.linkSays = (kind, ref) => LINK_RULES[kind]?.says(ref);
M3.sourceName = (kind, ref) => (kind === 'doc' ? tdDoc(ref.split('#')[0])?.title : linkName(kind, ref)?.label);
M3.openSource = async ({ kind, ref }, e) => {
  const how = howOpened(e);
  if (kind !== 'path') return openRef(`${kind}:${ref}`, how);
  const [path] = ref.split(':'), r = await api.call('files_exist', { paths: [path] }), found = r?.found?.[path] || (r?.exist?.[path] && path);
  return found ? openPathRef(found + ref.slice(path.length), how) : status(`${path} is not in this task's folder`, 'bad');
};

async function openWeb(url) {
  const opened = await api.open(url);
  status(opened ? `Opened ${hostOf(url)} in your browser` : `${hostOf(url)} could not be opened in your browser`, opened ? '' : 'bad');
}
function openPathRef(ref, how) {
  const [, path, line, end] = /^(.*?)(?::(\d+)(?:-(\d+))?)?$/.exec(ref);
  return openFile(path, Number(line) || null, Number(end) || null, how);
}
async function openCommentRef(id, how) {
  const c = CM.list.find((x) => x.id === id) || (await readAddress(`comment:${id}`))?.comment?.record;
  if (!c) return status('This comment is not there any more', 'bad');
  if (!CM_SHOWN.includes(c.status)) status(`Comment ${id} is ${c.status.replace('_', ' ')}: ${c.body.slice(0, 80)}`);
  return showComment(c, how);
}
const inChat = (ref) => !ref.startsWith('msg:') || !!document.querySelector(`#items [data-msg="${ref.slice(4)}"]`);
const NAMED_BY_ID = new Set(['msg', 'comment', 'note', 'decision', 'activity', 'progress', 'message', 'error', 'review', 'terminal', 'chat', 'session', 'user', 'app', 'evidence']);
function linkName(kind, id) {
  if (!NAMED_BY_ID.has(kind)) return null;
  const it = kind === 'msg' && S.st?.items.find((x) => x.msg === id), c = kind === 'comment' && CM.list.find((x) => x.id === id);
  if (it) return MD.refName('msg', it.type === 'you' ? { mine: true, said: splitQuote(it.text).rest } : { who: roleName(chatOf(it)), said: it.title || it.text });
  return MD.refName(kind, { who: kind === 'chat' && isSession(id) ? roleName(id) : '', said: c?.body });
}
M3.linkName = linkName;

let marking = 0;
function markRefs() {
  const paths = [];
  for (const el of document.querySelectorAll('span.ref, span.fileref:not([data-marked])')) {
    if (el.classList.contains('ref')) { if (inChat(el.dataset.ref)) makeLink(el); continue; }
    const have = REFS.exists.get(el.dataset.path);
    if (have === undefined) { paths.push(el.dataset.path); continue; }
    el.dataset.marked = '';
    if (typeof have === 'string') el.dataset.path = have;
    if (have) makeLink(el);
  }
  if (paths.length) askExists(paths);
  for (const el of document.querySelectorAll('#items .note-body span.link[data-href^="http"]')) {
    const href = el.dataset.href;
    el.replaceWith(M3.linkChip({ kind: 'web', ref: href, label: el.textContent }));
  }
}
function makeLink(el) {
  const { ref, path, line, end } = el.dataset, kind = ref ? ref.slice(0, ref.indexOf(':')) : 'path';
  const label = !ref || el.textContent !== ref ? el.textContent : document.querySelector(`#items [data-activity][data-link="${ref}"]`)?.children[1]?.textContent;
  const chip = M3.linkChip({ kind, ref: ref ? ref.slice(kind.length + 1) : `${path}:${line}${end ? `-${end}` : ''}`, label });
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
    for (const p of batch) REFS.exists.set(p, r?.found?.[p] || !!r?.exist?.[p]);
  }
  REFS.asking = false;
  markRefs();
}

function openChatMessage(id) {
  const it = S.st?.items.find((x) => x.msg === id), chat = it && chatOf(it);
  if (chat && S.chatWith !== chat) pickChat(chat);
  return goToMessage(id);
}
async function openMessage(id) {
  const m = (await readAddress(`message:${id}`))?.message;
  if (!m) return null;
  const chat = /^chat:(chat\d+)$/.exec(m.origin.made_in || '')?.[1], mine = m.origin.by === 'user:local', t = Date.parse(m.at);
  const near = chat && (S.st?.items || []).filter((it) => it.msg && chatOf(it) === chat && (it.type === 'you') === mine)
    .sort((a, b) => Math.abs(Date.parse(a.at) - t) - Math.abs(Date.parse(b.at) - t))[0];
  if (!near) return status('That message is not in a chat here.', 'bad');
  return openChatMessage(near.msg);
}
async function openDiffAt(id, how) {
  const d = (await readAddress(`diff:${id}`))?.diff;
  if (!d) return;
  showDiff({ repo: d.repo, path: d.path, letter: 'M', commit: d.range?.split('..').pop() || null }, how);
  for (let i = 0; i < 40 && (d.line || d.hunk); i++) {
    const ed = S.diff?.path === d.path && D.diffFor?.key === S.diff.key && D.diff.getModifiedEditor(), changes = ed && D.diff.getLineChanges();
    const at = d.hunk ? changes?.[d.hunk - 1]?.modifiedStartLineNumber : ed && d.line;
    if (at) { ed.revealLineInCenter(at); ed.setPosition({ lineNumber: at, column: 1 }); ed.focus(); return; }
    await new Promise((r) => setTimeout(r, 100));
  }
}
async function openTerminal(id, how) {
  const [key, line] = id.split('#L'), r = await readAddress(`terminal:${key}`);
  if (!r) return null;
  const name = r.terminal.name, tab = shellTab(name), g = Layout.groupOf(S.layout, tab.key);
  if (r.terminal.closed_at || !(g || Panel.has(shellId(name)))) { REFS.opened = { address: `terminal:${key}`, ...r }; return openChatProgress(how); }
  if (g) showTab(tab.key, g.id); else Panel.show(shellId(name));
  if (line) frameOf(name)?.contentWindow.termLine?.(Number(line));
  return null;
}

const refParts = (ref) => [String(ref).slice(0, String(ref).indexOf(':')), String(ref).slice(String(ref).indexOf(':') + 1)];
function placeWords(ref) {
  const [kind, key] = refParts(ref);
  return kind === 'chat' ? `chat ${roleName(key)}` : `${kind} ${key}`;
}
function originLine(o, ...more) {
  if (!o) return null;
  const [kind, key] = refParts(o.by || 'app:ai_sloth'), place = o.made_in && refParts(o.made_in);
  const chip = (k, ref, label) => M3.linkChip({ kind: k, ref, label, quiet: true });
  const where = place ? [' in ', chip(...place, placeWords(o.made_in))] : [];
  return h('div', { class: 'font-sans text-label-small text-on-surface-variant', 'data-origin': '' }, chip(kind, key, { user: 'You', session: 'Agent' }[kind] || 'ai_sloth'),
    ...where, ' · ', !place && kind === 'session' && !o.isPlace ? 'made before origins were kept' : MD.hm(o.at), ...more);
}

addEventListener('DOMContentLoaded', () => {
  new MutationObserver(() => { cancelAnimationFrame(marking); marking = requestAnimationFrame(markRefs); }).observe(document.body, { childList: true, subtree: true });
  markRefs();
});
