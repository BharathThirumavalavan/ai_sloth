'use strict';
// A session tab's × only hides it: the session keeps running and its Team row opens it again.

const peekSession = document.getElementById('peek-session');
const sessionTab = (role, smith = false) => ({ kind: smith ? 'smith' : 'session', key: `${smith ? 'smith' : 'session'}:${role}`, role });
const isSessionTab = (t) => t?.kind === 'session' || t?.kind === 'smith';
for (const [kind, smith] of [['session', false], ['smith', true]]) {
  Tabs.register(kind, { view: 'peek', page: '#page-session', hides: true, glyph: smith ? 'smart_toy' : 'terminal', paint: () => {},
    name: (t) => (smith ? 'Agent Smith' : capital(t.role)), title: (t) => (smith ? `Agent Smith, asked by the ${t.role}` : `The ${t.role}'s Claude Code session`),
    icon: () => M3.icon(smith ? 'smart_toy' : 'terminal', { size: 16 }) });
}

function peekShown() {
  const page = $('#page-session'), g = !page.hidden && [...G.values()].find((x) => x.body === page.parentElement), t = g && activeTab(g.id);
  return isSessionTab(t) ? { role: t.role, smith: t.kind === 'smith' } : null;
}

function openSession(role, smith = false) {
  const tab = sessionTab(role, smith), g = Layout.groupOf(S.layout, tab.key);
  return g ? setLayout(Layout.activate(S.layout, g.id, tab.key)) : openTab(tab);
}
function hideSession(role, smith = false) {
  const key = sessionTab(role, smith).key, g = Layout.groupOf(S.layout, key);
  if (g) closeTab(key, g.id);
}

// ---- the bottom panel's plain terminals (terminal-1, terminal-2 …, the window's own; run-<name>, opened by a session with
// open_terminal), not the Team's. Its tool kills the terminal; one whose shell ends leaves the panel. A terminal's panel tab
// dragged onto an editor strip becomes an editor tab (kind shell); closing that tab ends the terminal.
const SHELL_PREFIX = 'terminal-', RUN_PREFIX = 'run-', SHELL_TAB = 'term:';
const shellId = (name) => SHELL_TAB + name;
const shellName = (id) => id.slice(SHELL_TAB.length);
const shellTabs = () => [...document.querySelectorAll(`#panel-tabs [data-panel^="${SHELL_TAB}"]`)].map((b) => b.dataset.panel);
const shellShown = () => (Panel.shown() || '').startsWith(SHELL_TAB) ? shellName(Panel.shown()) : null;
const shellTab = (name) => ({ kind: 'shell', key: `shell:${name}`, name });
const shellsIn = (l) => l.groups.flatMap((g) => g.tabs).filter((t) => t.kind === 'shell').map((t) => t.name);
const shownShells = () => Layout.order(S.layout).map((id) => activeTab(id)).filter((t) => t?.kind === 'shell').map((t) => t.name);
// A name the user gave a terminal, kept per task; else Terminal, Terminal 2 …
const shellKey = (name) => `${S.info?.issue}/${name}`;
const shellTitle = (name, n = Number(name.slice(SHELL_PREFIX.length))) => prefs.shellNames?.[shellKey(name)]
  || (name.startsWith(RUN_PREFIX) ? name.slice(RUN_PREFIX.length) : n > 1 ? `Terminal ${n}` : 'Terminal');
async function renameShell(name) {
  const words = await askWords({ headline: 'Rename the terminal', hook: 'rename', fields: [{ label: 'Name', value: shellTitle(name) }], yes: 'Rename' });
  if (!words) return;
  prefs.shellNames = { ...prefs.shellNames, [shellKey(name)]: words[0] };
  savePrefs();
  if (Panel.has(shellId(name))) Panel.register({ id: shellId(name), title: words[0] });
  paintTabs();
}
const shellNote = (name) => h('div', { class: 'p-4 font-sans text-body-medium text-on-surface-variant', 'data-shell-note': name, text: 'Opening the terminal…' });
function shellPanelTab(name) {
  const id = shellId(name), n = Number(name.slice(SHELL_PREFIX.length));
  if (!Panel.has(id)) {
    Panel.register({ id, title: shellTitle(name, n), icon: 'terminal', order: 20 + (n || 10000), drag: true,
      toolbar: (el) => el.append(withId(M3.iconButton({ icon: 'edit', label: 'Rename the terminal', onClick: () => renameShell(name) }), 'shell-rename'),
        withId(M3.iconButton({ icon: 'delete', label: 'Kill the terminal', onClick: () => closeShell(name) }), 'shell-kill')),
      mount: (el) => el.append(shellNote(name), termFrame(name)) });
  }
  return id;
}
// In the editor: its page holds the terminal's frame, made once (moved to another group, it loads anew and attaches again).
const shellParts = new Map();
Tabs.register('shell', { view: 'shell', glyph: 'terminal', name: (t) => shellTitle(t.name), icon: () => M3.icon('terminal', { size: 16 }),
  title: (t) => `${shellTitle(t.name)}: ${t.name.startsWith(RUN_PREFIX) ? 'a terminal a session opened' : 'a terminal in the task\'s folder'}`,
  text: (t) => frameOf(t.name)?.contentWindow.termText?.(),
  paint: (t, { host }) => {
    if (!shellParts.has(t.name)) shellParts.set(t.name, [shellNote(t.name), termFrame(t.name)]);
    host.replaceChildren(...shellParts.get(t.name));
  } });
// A panel tab dropped on group gid's strip at place at: the terminal leaves the panel for an editor tab there.
function shellToEditor(name, gid, at) {
  S.terms.delete(name);
  Panel.unregister(shellId(name));
  const key = shellTab(name).key;
  setLayout(Layout.move(Layout.open(S.layout, shellTab(name), { group: gid }), key, gid, gid, at));
}
// Polled: a terminal a session opened shows in the panel (opening it when shut, the keys left where they are), one it closed goes.
// A list asked while the window opened or closed one may be out of date: it is dropped, the next round has it right.
let shellsSynced = false, shellsBusy = 0, shellsChanged = 0, shellsHeld = null;
const shellOp = async (p) => { shellsBusy++; try { return await p; } finally { shellsBusy--; shellsChanged++; } };
async function syncShells() {
  const at = shellsChanged, names = await api.shells.list();
  if (shellsBusy || at !== shellsChanged || !S.layout) return;
  let l = S.layout;
  for (const g of l.groups) for (const t of g.tabs) if (t.kind === 'shell' && !names.includes(t.name)) l = Layout.close(l, g.id, t.key);
  const inEditor = shellsIn(l), panel = names.filter((n) => !inEditor.includes(n));
  const fresh = shellsSynced ? panel.filter((n) => n.startsWith(RUN_PREFIX) && !Panel.has(shellId(n))) : [];
  shellsSynced = true;
  for (const name of panel) shellPanelTab(name);
  for (const id of shellTabs()) if (!panel.includes(shellName(id))) Panel.unregister(id);
  if (l !== S.layout) setLayout(l);
  if (fresh.length && !S.layout.panelOpen) { S.termQuiet = fresh[0]; Panel.show(shellId(fresh[0])); }
  syncTerms();
}
// Called with every layout: a terminal whose editor tab was closed (by its ×, Close Others, a group closed) is ended.
function shellsClosed() {
  const now = shellsIn(S.layout);
  for (const name of shellsHeld || []) if (!now.includes(name)) { S.terms.delete(name); shellParts.delete(name); shellOp(api.shells.close(name)); }
  shellsHeld = now;
}
async function openShell(folder) {
  const r = await shellOp(api.shells.add(folder));
  if (!r.ok) return status(`Not opened: ${r.status}`, 'bad');
  if (prefs.shellNames?.[shellKey(r.name)]) { delete prefs.shellNames[shellKey(r.name)]; savePrefs(); }  // a new shell reusing a number starts unnamed
  return Panel.show(shellPanelTab(r.name));
}
async function closeShell(name) {
  const g = Layout.groupOf(S.layout, shellTab(name).key);
  if (g) return closeTab(shellTab(name).key, g.id);
  S.terms.delete(name);
  Panel.unregister(shellId(name));
  await shellOp(api.shells.close(name));
}
function toggleTerminal() {  // ctrl+`: shut from a terminal; else the last terminal shown, or a new one when there is none
  if (shellShown()) return Panel.toggle(false);
  const tabs = shellTabs(), id = tabs.includes(S.layout.panelTab) ? S.layout.panelTab : tabs.at(-1);
  return id ? Panel.show(id) : openShell();
}
// A frame moved to another group loads its page anew: one still shown is attached again.
const termFrame = (name) => h('iframe', { title: `The ${name}'s own terminal`, 'data-term': name, class: 'min-h-0 w-full flex-1 border-0 bg-surface-container-lowest', hidden: true,
  onload: () => { if (S.terms.has(name)) attachTerm(name); } });

function syncPeekTabs() {
  const names = Object.keys(S.team?.team || {});
  for (const g of S.layout?.groups || []) for (const t of g.tabs) if (isSessionTab(t) && !names.includes(t.role)) closeTab(t.key, g.id);
  syncTerms();
}

// Until a terminal shows its first bytes (or cannot start, or ends) the page shows the session's screen as text.
// A hidden terminal is detached; shown again, it attaches anew.
const frameOf = (name) => document.querySelector(`iframe[data-term="${CSS.escape(name)}"]`);
function syncTerms() {
  if (!S.layout) return;
  shellsClosed();
  const session = watchingSession() && isSession(S.role) ? S.role : null, want = [session, shellShown(), ...shownShells()].filter(Boolean);
  if (session && !frameOf(session)) $('#page-session').insertBefore(termFrame(session), sayBox);
  for (const name of [...S.terms.keys()]) if (!want.includes(name)) { S.terms.delete(name); api.term.close(name); }
  for (const name of want) if (!S.terms.has(name)) attachTerm(name);
  paintTerms();
}

async function attachTerm(name) {
  const frame = frameOf(name), mine = { live: false };
  if (!frame) return;
  S.terms.set(name, mine);
  if (S.termQuiet !== name) S.termFocus = name;  // termQuiet: opened by a session, it takes no keys on its first bytes
  if (!frame.getAttribute('src')) frame.src = 'term.html';
  const w = frame.contentWindow;
  if (!w?.termWrite) return;  // still loading: its load attaches it
  w.termReset();
  w.onTermInput = (d) => api.term.input(name, d);
  w.onTermSize = (cols, rows) => api.term.size(name, cols, rows);
  w.onTermLink = (uri) => { if (/^https?:\/\//i.test(uri)) api.open(uri); };
  if (!(await api.term.open(name, ...w.termSize()))?.ok) { mine.over = true; paintTerms(); }
}

// While the session asks something, its read screen and answer card stand in for its terminal.
function paintTerms() {
  const asking = watchingSession() && !!S.peek?.prompt, live = (name) => !!S.terms.get(name)?.live, on = watchingSession() && live(S.role) && !asking, view = $('#view-peek');
  view.classList.toggle('term-live', on);
  view.hidden = on;
  // a terminal on its way: its facts wait too, so they do not show for a moment and vanish as it starts
  $('#peek-info').hidden = watchingSession() && !asking && !!S.terms.get(S.role) && !live(S.role) && !S.terms.get(S.role).over;
  for (const room of ['p-4', 'gap-4']) $('#page-session').classList.toggle(room, !on);
  for (const f of document.querySelectorAll('iframe[data-term]')) {
    const session = !!f.closest('#page-session'), mine = !session || f.dataset.term === S.role;
    f.hidden = !mine || !live(f.dataset.term) || (session && asking);
    if (session && mine) f.id = 'peek-term'; else f.removeAttribute('id');
  }
  for (const note of document.querySelectorAll('[data-shell-note]')) note.hidden = live(note.dataset.shellNote);
}

function peekChanged() {
  S.peek = null;
  S.peekAsked++;
  if (!S.role) return;
  (S.smith ? paintSmith : paintPeek)();
  // the page takes the keys until its terminal does, so a question's number keys reach its card
  if (S.smith) sayBox.input.focus();
  else if (!S.terms.get(S.role)?.live) $('#peek-screen').focus({ preventScroll: true });
}

function showPeek(role) {
  openSession(role);
  refreshPeek();
}

function screenLines(lines) {
  const light = document.documentElement.dataset.scheme === 'light', fit = (c) => (light ? onLight(c) : c);
  let style = {};
  return lines.map((l) => {
    const row = h('div', { class: 'sl' });
    if (l.includes('\x1b')) {
      const r = ansi(l, style);
      style = r.style;
      for (const s of r.spans) {
        const fg = s.inverse ? s.bg || 'var(--screen)' : s.fg, bg = s.inverse ? s.fg || 'var(--body)' : s.bg;
        row.append(h('span', { text: s.text, style: { color: (bg ? fg : fit(fg)) || '', background: bg || '', fontWeight: s.bold ? '600' : '', opacity: s.dim ? '.65' : '',
          fontStyle: s.italic ? 'italic' : '', textDecoration: s.underline ? 'underline' : '' } }));
      }
    } else {
      row.textContent = l;
      row.style.color = fit(markColour(l));
    }
    if (!row.textContent) row.textContent = ' ';
    return row;
  });
}

const infoTitle = (text) => h('span', { class: 'text-label-medium text-on-surface-variant', text });
const infoBlock = (...kids) => h('div', { class: 'info-block flex flex-col gap-1' }, ...kids);
function infoBlocks(role) {
  const m = S.team?.team?.[role];
  const services = (S.team?.links || []).find(([n]) => n === 'SERVICES')?.[1].filter(([l]) => l.startsWith(`${role} `)) || [];
  const line = (mark, markCls, text, right) => h('div', { class: 'flex items-baseline gap-3' }, h('span', { class: markCls, text: mark }), h('span', { text }),
    right != null && h('span', { class: 'ml-auto text-label-small text-on-surface-variant', text: right }));
  return [
    infoBlock(infoTitle('Last task given'), h('span', { text: m ? (m.asked ? m.asked[1] : 'none yet') : '…' })),
    infoBlock(infoTitle('Doing now'), h('span', { text: m ? m.glimpse : '…' })),
    (m?.helpers.length > 0 || services.length > 0) && infoBlock(m?.helpers.length ? infoTitle('Helper agents') : null,
      (m?.helpers || []).map((x) => line(x.running ? '●' : '✓', x.running ? 's-working' : 'plus', x.what, x.running ? x.ago || '' : 'done')),
      services.map(([l, , up]) => line(up ? '● up' : '○ down', up ? 'plus' : 'text-on-surface-variant', l.slice(role.length + 1)))),
  ];
}

const MODELS = ['opus', 'sonnet', 'haiku'];
// A stopped session's one row: the model it last ran on picked (its own default when the bridge does not know it), and Resume.
function resumeCard(role, model) {
  const known = MODELS.find((x) => model?.includes(x));
  const pick = M3.dropdown({ label: 'Model', value: known || '', options: [...(known ? [] : [['', 'Its model']]), ...MODELS.map((x) => [x, capital(x)])] });
  const resume = async () => {
    status(`Resuming the ${role}…`);
    say(await api.restartSession(role, pick.value || null));
    refreshTeam();
  };
  return withId(h('div', { class: 'flex h-10 w-full items-center gap-3 font-sans text-body-large text-on-surface' },
    M3.icon('stop_circle', { size: 20 }), h('span', { class: 'min-w-0 flex-1 truncate', text: `${capital(role)} is stopped` }), pick,
    M3.button({ label: 'Resume', icon: 'play_arrow', variant: 'tonal', onClick: resume })), 'resume-card');
}

function paintPeek() {
  const role = S.role, m = S.team?.team?.[role], stopped = m?.state === 'stopped';
  sayBox.hidden = true;
  keyed(peekSession, [role, stopped, m?.model], () => (stopped ? resumeCard(role, m.model) : []));
  keyed($('#peek-info'), [role, m, !!prefs.peekInfoClosed], () => (prefs.peekInfoClosed || stopped ? [] : [...infoBlocks(role),
    withId(M3.iconButton({ icon: 'close', label: 'Close what the session is doing (the Team part still shows it)', onClick: () => { prefs.peekInfoClosed = true; savePrefs(); paintPeek(); } }), 'peek-info-close', { class: 'absolute right-2 top-2' })]));
  $('#peek-label').hidden = !m || stopped;
  $('#peek-label-left').textContent = [role, m?.model].filter(Boolean).join(' · ');
  $('#peek-label-right').textContent = m?.session ? `session ${m.session.slice(0, 8)}` : '';
  const box = $('#peek-screen'), follow = atBottom(box);
  const fresh = keyed(box, [role, S.peek ? S.peek.lines : null, document.documentElement.dataset.scheme], () => (!S.peek ? h('div', { class: 'label', text: 'Reading its screen…' })
    : S.peek.lines.length ? screenLines(S.peek.lines) : h('div', { class: 'font-sans text-on-surface-variant', text: 'Nothing on its screen yet.' })));
  if (fresh && follow) box.scrollTop = box.scrollHeight;
  paintPrompt();
}

// The card of a session waiting at a question of its own: the question and one button per option, the first filled,
// a No outlined. An answer is sent only on a click or the option's own number key on its page, and only for the very
// question this card shows.
const CHOICE_LOOK = {
  go: ['bg-primary text-on-primary', 'arrow_forward'],
  also: ['bg-primary-container text-on-primary-container', 'done_all'],
  stop: ['border border-solid border-outline bg-transparent text-error', 'close'],
};
const choiceLook = (label, i) => CHOICE_LOOK[/^no\b/i.test(label) ? 'stop' : i === 0 ? 'go' : 'also'];
function paintPrompt() {
  const p = watchingSession() ? S.peek?.prompt : null, card = $('#prompt-card'), role = S.role;
  card.hidden = !p;
  paintTerms();
  if (S.promptId !== (p?.id ?? null)) Object.assign(S, { promptId: p?.id ?? null, promptSince: Date.now() });
  if (p) {
    // the command it asks to run: its permission on record, else the tool call on its screen just above the question
    const command = !p.menu && (waitingPerms().find((x) => x.role === role)?.what || /^●\s*\w+\((.+)\)$/.exec(S.team?.team?.[role]?.glimpse || '')?.[1]);
    keyed(card, [role, p, command], () => [
      h('div', { class: 'flex items-center gap-2 text-title-medium-emphasized' }, M3.icon('key', { size: 20, cls: 'text-warn-icon' }), `${role} asks ${p.menu ? 'you to choose' : 'permission'}`),
      h('div', { class: 'card-text max-h-48 overflow-y-auto whitespace-pre-wrap text-body-large', text: p.question }),
      command && h('code', { class: 'prompt-command block whitespace-pre-wrap break-words rounded-small bg-surface-container-lowest px-3 py-2 font-mono text-code text-on-surface', text: command }),
      h('div', { class: 'choices flex flex-col gap-2' }, p.options.map(([n, label], i) => {
        const [look, glyph] = choiceLook(label, i);
        return h('button', { type: 'button', 'data-choice': n, onclick: () => answer(n), class: `state-layer flex min-h-10 w-full cursor-pointer items-center gap-3 rounded-full px-4 py-2 text-left font-sans text-label-large ${look}` },
          h('span', { class: 'min-w-0 flex-1', text: `${n} ${label}` }), M3.icon(glyph, { size: 18 }));
      })),
      h('div', { class: 'text-center text-label-medium opacity-80', text: `or press ${p.options.map(([n]) => n).join(', ')}` }),
    ]);
  }
}

async function answer(n) {
  const role = S.role, p = watchingSession() ? S.peek?.prompt : null;
  const option = p?.options.find(([k]) => k === String(n));
  if (!option || Date.now() - S.promptSince < SETTLE_MS) return;
  S.peek.prompt = null;
  S.peekAsked++;  // a screen read already on its way still shows this question: it must not bring the card back
  paintPrompt();
  const r = await api.call('answer', { role, n: option[0], prompt_id: p.id });
  say(r);
  refreshPeek();
  refreshTeam();
}

// A line typed under the Agent Smith chat goes to Agent Smith through the session shown, never to the coordinator.
async function sayToSession(line) {
  const { role, smith } = S;
  if (!role) return;
  status(`Sending to the ${smith ? `${role} for Agent Smith` : role}…`);
  const r = await api.call('send', { line, files: [], role, smith, plan_version: null });
  if (!r.ok && !sayBox.input.value) sayBox.input.value = line;  // not sent: the line is back to try again
  say(r);
  refreshTeam();
  refreshPeek();
}
const sayBox = M3.chatInput({ onSend: sayToSession });
sayBox.input.id = 'peek-say';
$('#page-session').append(sayBox);

function showSmith(role) {
  openSession(role, true);
  const box = $('#peek-screen');
  box.scrollTop = box.scrollHeight;
}

function paintSmith() {
  const role = S.role, chat = S.team?.team?.[role]?.smith || [];
  keyed(peekSession, ['smith'], () => []);
  keyed($('#peek-info'), ['smith', role], () => []);
  $('#peek-label').hidden = false;
  $('#peek-label-left').textContent = `asked by the ${role}`;
  $('#peek-label-right').textContent = plural(chat.length, 'question');
  sayBox.hidden = false;
  Object.assign(sayBox.input, { placeholder: 'Ask Agent Smith something', ariaLabel: 'Ask Agent Smith something' });
  keyed($('#peek-screen'), ['smith', role, chat], () => (chat.length ? screenLines(chat.flatMap(([q, a, instead]) => [
    ...(q.split('\n').map((l, i) => (i ? `  ${l}` : `❯ ${l}`))),
    ...((a || instead || '… waiting for the answer').split('\n').map((l, i) => (i ? `     ${l}` : `  ⎿  ${l}`))), '']))
    : h('div', { class: 'label', text: 'No chat yet.' })));
}

function wirePeek() {
  api.term.onData((name, bytes) => {
    const t = S.terms.get(name), frame = frameOf(name);
    if (!t || !frame) return;
    if (!t.live) {
      t.live = true;
      paintTerms();
      if (S.termFocus === name) { S.termFocus = null; frame.contentWindow.termFocus(); }
      if (S.termQuiet === name) S.termQuiet = null;
    }
    frame.contentWindow.termWrite(bytes);
  });
  api.term.onEnd((name) => {
    const t = S.terms.get(name);
    if (t) { Object.assign(t, { live: false, over: true }); paintTerms(); }
    if (name.startsWith(SHELL_PREFIX) || name.startsWith(RUN_PREFIX)) syncShells();
  });
  // the card's number keys, on the page that shows it (the chat's own box keeps its digits)
  $('#page-session').addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.value || !watchingSession() || !S.peek?.prompt?.options.some(([n]) => n === e.key)) return;
    e.preventDefault();
    if (!e.repeat) answer(e.key);
  });
}
