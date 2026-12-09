'use strict';

const peekSession = document.getElementById('peek-session');
const sessionTab = (role) => ({ kind: 'session', key: `session:${role}`, role });
const isSessionTab = (t) => t?.kind === 'session';
Tabs.register('session', { view: 'peek', page: '#page-session', hides: true, glyph: 'terminal', paint: () => {},
  name: (t) => roleName(t.role), title: (t) => `The Claude Code session of ${roleName(t.role)}`, icon: () => M3.icon('terminal', { size: 16 }) });

function peekShown() {
  const page = $('#page-session'), g = !page.hidden && [...G.values()].find((x) => x.body === page.parentElement), t = g && activeTab(g.id);
  return isSessionTab(t) ? { role: t.role } : null;
}

function openSession(role) {
  const tab = sessionTab(role), g = Layout.groupOf(S.layout, tab.key);
  return g ? setLayout(Layout.activate(S.layout, g.id, tab.key)) : openTab(tab);
}
function hideSession(role) {
  const key = sessionTab(role).key, g = Layout.groupOf(S.layout, key);
  if (g) closeTab(key, g.id);
}

const SHELL_PREFIX = 'terminal-', RUN_PREFIX = 'run-', SHELL_TAB = 'term:';
const shellId = (name) => SHELL_TAB + name;
const shellName = (id) => id.slice(SHELL_TAB.length);
const shellTabs = () => [...document.querySelectorAll(`#panel-tabs [data-panel^="${SHELL_TAB}"]`)].map((b) => b.dataset.panel);
const shellShown = () => (Panel.shown() || '').startsWith(SHELL_TAB) ? shellName(Panel.shown()) : null;
const shellTab = (name) => ({ kind: 'shell', key: `shell:${name}`, name });
const shellsIn = (l) => l.groups.flatMap((g) => g.tabs).filter((t) => t.kind === 'shell').map((t) => t.name);
const shownShells = () => Layout.order(S.layout).map((id) => activeTab(id)).filter((t) => t?.kind === 'shell').map((t) => t.name);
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
    Panel.register({ id, title: shellTitle(name, n), icon: 'terminal', order: 20 + (prefs.shellOrder?.[shellKey(name)] ?? (n || 10000)), drag: true, close: () => closeShell(name),
      toolbar: (el) => el.append(withId(M3.iconButton({ icon: 'edit', label: 'Rename the terminal', onClick: () => renameShell(name) }), 'shell-rename')),
      mount: (el) => moveInto(el, shellBox(name)) });
  }
  return id;
}
const shellParts = new Map();
const shellBox = (name) => shellParts.get(name) || shellParts.set(name, h('div', { class: 'flex min-h-0 flex-1 flex-col', 'data-shell-box': name }, shellNote(name), termFrame(name))).get(name);Tabs.register('shell', { view: 'shell', glyph: 'terminal', name: (t) => shellTitle(t.name), icon: () => M3.icon('terminal', { size: 16 }),
  title: (t) => `${shellTitle(t.name)}: ${t.name.startsWith(RUN_PREFIX) ? 'a terminal a session opened' : 'a terminal in the task\'s folder'}`,
  text: (t) => frameOf(t.name)?.contentWindow.termText?.(),
  paint: (t, { host }) => {
    const box = shellBox(t.name);
    if (box.parentElement !== host) moveInto(host, box);
    for (const el of host.children) el.style.display = el === box ? '' : 'none';
    for (const g of G.values()) for (const el of g.body.children) if (el !== host && el._tab === t.key) el._tab = null;
  } });
const swapShell = (l, from, to) => {
  const k = (key) => (key === `shell:${from}` ? `shell:${to}` : key);
  return { ...l, pair: l.pair && Object.fromEntries(Object.entries(l.pair).map(([id, x]) => [id, k(x)])),
    groups: l.groups.map((g) => ({ ...g, active: k(g.active), preview: k(g.preview), mru: g.mru.map(k), tabs: g.tabs.map((t) => (t.key === `shell:${from}` ? shellTab(to) : t)) })) };
};
function forgetShell(name) {
  delete prefs.shellNames?.[shellKey(name)];
  delete prefs.shellFolders?.[shellKey(name)];
  delete prefs.shellOrder?.[shellKey(name)];
  savePrefs();
}
async function bringShellsBack() {
  const live = await api.shells.list(), mine = shellKey('');
  if (!live) { shellsBack = null; return; }
  const lost = [...new Set([...Object.keys(prefs.shellNames || {}).filter((k) => k.startsWith(mine)).map((k) => k.slice(mine.length)), ...shellsIn(S.layout)])]
    .filter((n) => n.startsWith(SHELL_PREFIX) && !live.includes(n));
  for (const old of lost) {
    let folder = prefs.shellFolders?.[shellKey(old)] ?? null, r = await shellOp(api.shells.add(folder));
    if (!r.ok && folder != null) { folder = null; r = await shellOp(api.shells.add(null)); }
    if (!r.ok) continue;
    prefs.shellNames = { ...prefs.shellNames, [shellKey(r.name)]: shellTitle(old) };
    prefs.shellFolders = { ...prefs.shellFolders, [shellKey(r.name)]: folder };
    prefs.shellOrder = { ...prefs.shellOrder, [shellKey(r.name)]: prefs.shellOrder?.[shellKey(old)] };
    forgetShell(old);
    if (Layout.groupOf(S.layout, shellTab(old).key)) setLayout(swapShell(S.layout, old, r.name));
  }
}
function shellToEditor(name, gid, at) {
  moveInto($('#pages'), shellBox(name));
  Panel.unregister(shellId(name));
  const key = shellTab(name).key;
  setLayout(Layout.move(Layout.open(S.layout, shellTab(name), { group: gid }), key, gid, gid, at));
}
function shellToPanel(name, before) {
  const g = Layout.groupOf(S.layout, shellTab(name).key);
  if (g) moveInto($('#pages'), shellBox(name));
  shellPanelTab(name);
  if (before !== name) {
    const list = shellTabs().map(shellName).filter((n) => n !== name), at = list.indexOf(before);
    list.splice(at < 0 ? list.length : at, 0, name);
    prefs.shellOrder = { ...prefs.shellOrder, ...Object.fromEntries(list.map((n, i) => [shellKey(n), i])) };
    savePrefs();
    list.forEach((n, i) => Panel.register({ id: shellId(n), order: 20 + i }));
  }
  if (g) setLayout(Layout.close(S.layout, g.id, shellTab(name).key));
  Panel.show(shellId(name));
}
let shellsSynced = false, shellsBusy = 0, shellsChanged = 0, shellsHeld = null, shellsBack = null, shellsAgain = false;
const shellOp = async (p) => {
  shellsBusy++;
  try { return await p; } finally {
    shellsBusy--;
    shellsChanged++;
    if (!shellsBusy && shellsAgain) { shellsAgain = false; syncShells(); }
  }
};
async function syncShells() {
  if (S.layout) await (shellsBack ||= bringShellsBack());
  let at, names;
  do { at = shellsChanged; names = await api.shells.list(); } while (names && !shellsBusy && at !== shellsChanged);
  if (!names || !S.layout) return;
  if (shellsBusy) { shellsAgain = true; return; }
  const mine = shellKey('');
  for (const k of Object.keys(prefs.shellNames || {})) if (k.startsWith(mine) && !names.includes(k.slice(mine.length))) forgetShell(k.slice(mine.length));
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
function shellsClosed() {
  const now = shellsIn(S.layout);
  for (const name of shellsHeld || []) if (!now.includes(name) && !Panel.has(shellId(name))) { S.terms.delete(name); shellParts.get(name)?.remove(); shellParts.delete(name); repaint(shellTab(name).key); forgetShell(name); shellOp(api.shells.close(name)); }
  shellsHeld = now;
}
async function openShell(folder, gid) {
  const r = await shellOp(api.shells.add(folder));
  if (!r.ok) return status(`Not opened: ${r.status}`, 'bad');
  const used = new Set([...shellsIn(S.layout), ...shellTabs().map(shellName)].map((n) => shellTitle(n)));
  let n = 1;
  while (used.has(n > 1 ? `Terminal ${n}` : 'Terminal')) n++;
  prefs.shellNames = { ...prefs.shellNames, [shellKey(r.name)]: n > 1 ? `Terminal ${n}` : 'Terminal' };
  prefs.shellFolders = { ...prefs.shellFolders, [shellKey(r.name)]: folder ?? null };
  savePrefs();
  if (gid) return setLayout(Layout.open(S.layout, shellTab(r.name), { group: gid }));
  return Panel.show(shellPanelTab(r.name));
}
async function closeShell(name) {
  const g = Layout.groupOf(S.layout, shellTab(name).key);
  if (g) return closeTab(shellTab(name).key, g.id);
  S.terms.delete(name);
  Panel.unregister(shellId(name));
  shellParts.delete(name);
  forgetShell(name);
  await shellOp(api.shells.close(name));
}
function toggleTerminal() {
  if (shellShown()) return Panel.toggle(false);
  const tabs = shellTabs(), id = tabs.includes(S.layout.panelTab) ? S.layout.panelTab : tabs.at(-1);
  return id ? Panel.show(id) : openShell();
}
const termFrame = (name) => h('iframe', { title: `The ${name}'s own terminal`, 'data-term': name, class: 'min-h-0 w-full flex-1 border-0 bg-surface-container-lowest', hidden: true,
  onload: () => { if (S.terms.has(name) || termsKept().includes(name)) attachTerm(name); } });
const termsKept = () => [...new Set([...shellsIn(S.layout), ...shellTabs().map(shellName),
  ...[...document.querySelectorAll('#page-session iframe[data-term]')].map((f) => f.dataset.term).filter(isSession)])];

function syncPeekTabs() {
  const names = Object.keys(S.team?.team || {});
  for (const g of S.layout?.groups || []) for (const t of g.tabs) if ((isSessionTab(t) || t.kind === 'helpers') && !names.includes(t.role)) closeTab(t.key, g.id);
  syncTerms();
  if (S.st) paintSteps();
  const helpersKey = JSON.stringify(Object.values(S.team?.team || {}).map((m) => [m.state, m.model, m.helpers]));
  if (helpersKey === S.helpersKey || !S.layout) return;
  S.helpersKey = helpersKey;
  Tabs.paint();
  for (const g of S.layout.groups) for (const t of g.tabs) if (t.kind === 'helpers') Tabs.repaint(t.key);
}

const helpersOf = (role) => S.team?.team?.[role]?.helpers || [];
function toggleHelpers(role, gid) {
  const tab = { kind: 'helpers', key: `helpers:${role}`, role }, g = Layout.groupOf(S.layout, tab.key);
  if (g) return closeTab(tab.key, g.id);
  return setLayout(Layout.split(Layout.open(S.layout, tab, { group: gid }), gid, tab.key, 'right', { moveIt: true }));
}
function paintHelpers(role, host) {
  const m = S.team?.team?.[role], step = stepList()?.find((s) => s.state === 'now' && stepRole(s.id) === role);
  const row = (name, model, running, kid) => h('div', { class: `flex h-7 items-center gap-2 ${kid ? 'ml-2 border-0 border-l border-solid border-outline-variant pl-4' : ''}` },
    !kid && M3.icon('terminal', { size: 16, cls: 'text-primary' }),
    h('span', { class: `min-w-0 flex-1 truncate text-on-surface ${kid ? 'text-body-medium' : 'text-label-large-emphasized'}`, title: name, text: name }),
    model && h('span', { class: 'text-label-medium text-on-surface-variant', text: model }),
    M3.statusBadge({ role: running ? 'info' : kid ? 'success' : 'neutral', label: running ? 'running' : kid ? 'done' : 'idle', icon: null, small: true }));
  host.replaceChildren(h('div', { class: 'flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto bg-surface p-4 font-sans' },
    row(step?.name || roleSource(role), modelName(m?.model), m?.state === 'working'), helpersOf(role).map((x) => row(x.what, null, x.running, true))));
}
Tabs.register('helpers', { view: 'helpers', glyph: 'account_tree', name: () => 'Helpers', title: (t) => `The helper agents the ${t.role} started`,
  icon: () => M3.icon('account_tree', { size: 16 }), paint: (t, { host }) => paintHelpers(t.role, host) });
Tabs.action({ id: 'step-helpers', kind: 'session', place: 'float', group: 'helpers', order: 30, icon: 'account_tree', when: (t) => helpersOf(t.role).length > 0,
  text: (t) => plural(helpersOf(t.role).length, 'helper'), title: 'Show the helpers beside the terminal', run: (t, gid) => toggleHelpers(t.role, gid) });

const frameOf = (name) => document.querySelector(`iframe[data-term="${CSS.escape(name)}"]`);
function syncTerms() {
  if (!S.layout) return;
  shellsClosed();
  const session = watchingSession() && isSession(S.role) ? S.role : null, shown = [session, shellShown(), ...shownShells()].filter(Boolean);
  if (session && !frameOf(session)) $('#page-session').insertBefore(termFrame(session), sayBox);
  const want = [...new Set([...shown, ...termsKept()])];
  for (const [name, t] of S.terms) if (t.over && isSession(name) && S.team.team[name].state !== 'stopped' && Date.now() - t.over > 2000) S.terms.delete(name);
  for (const name of [...S.terms.keys()]) if (!want.includes(name)) { S.terms.delete(name); api.term.close(name); }
  for (const name of shown) {
    if (S.termsShown.includes(name) || name === S.termQuiet) continue;
    if (S.terms.get(name)?.live) frameOf(name)?.contentWindow?.termFocus?.(); else S.termFocus = name;
  }
  S.termsShown = shown;
  for (const name of want) if (!S.terms.has(name)) attachTerm(name);
  paintTerms();
}

async function attachTerm(name) {
  const frame = frameOf(name), mine = { live: false };
  if (!frame) return;
  S.terms.set(name, mine);
  if (!frame.getAttribute('src')) frame.src = 'term.html';
  const w = frame.contentWindow;
  if (!w?.termWrite) return;
  w.termReset();
  w.onTermInput = (d) => api.term.input(name, d);
  w.onTermSize = (cols, rows) => api.term.size(name, cols, rows);
  w.onTermLink = (uri) => { if (/^https?:\/\//i.test(uri)) api.open(uri); };
  if (!(await api.term.open(name, ...w.termSize()))?.ok) { mine.over = Date.now(); paintTerms(); }
}

function paintTerms() {
  const asking = watchingSession() && !!S.peek?.prompt, live = (name) => !!S.terms.get(name)?.live, on = watchingSession() && live(S.role) && !asking, view = $('#view-peek');
  view.classList.toggle('term-live', on);
  view.hidden = on;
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
  paintPeek();
  if (!S.terms.get(S.role)?.live) $('#peek-screen').focus({ preventScroll: true });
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
  const line = (mark, markCls, text, right) => h('div', { class: 'flex items-baseline gap-3' }, h('span', { class: markCls }, M3.icon(mark, { size: 16 })), h('span', { text }),
    right != null && h('span', { class: 'ml-auto text-label-small text-on-surface-variant', text: right }));
  return [
    infoBlock(infoTitle('Last task given'), h('span', { text: m ? (m.asked ? m.asked[1] : 'none yet') : '…' })),
    infoBlock(infoTitle('Doing now'), h('span', { text: m ? m.glimpse : '…' })),
    m?.helpers.length > 0 && infoBlock(infoTitle('Helper agents'),
      m.helpers.map((x) => line(x.running ? M3.runningGlyph(x.what) : 'check_circle',x.running ? 's-working' : 'plus', x.what, x.running ? x.ago || '' : 'done'))),
  ];
}

const MODELS = ['opus', 'sonnet', 'haiku'];
function resumeCard(role, model) {
  const known = MODELS.find((x) => model?.includes(x));
  const pick = M3.dropdown({ label: 'Model', value: known || '', options: [...(known ? [] : [['', 'Its model']]), ...MODELS.map((x) => [x, capital(x)])] });
  const resume = async () => {
    status(`Resuming the ${role}…`);
    say(await api.restartSession(role, pick.value || null));
    refreshTeam();
  };
  return withId(h('div', { class: 'flex h-10 w-full items-center gap-3 font-sans text-body-large text-on-surface' },
    M3.icon('stop_circle', { size: 20 }), h('span', { class: 'min-w-0 flex-1 truncate', text: `${roleSource(role)} is stopped` }), pick,
    M3.button({ label: 'Resume', icon: 'play_arrow', onClick: resume })), 'resume-card');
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
    const command = !p.menu && (waitingPerms().find((x) => x.role === role)?.what || /^●\s*\w+\((.+)\)$/.exec(S.team?.team?.[role]?.glimpse || '')?.[1]);
    keyed(card, [role, p, command], () => [
      h('div', { class: 'flex items-center gap-2 text-title-medium-emphasized' }, M3.icon('key', { size: 20, cls: 'text-warn-icon' }), `${role} asks ${p.menu ? 'you to choose' : 'permission'}`),
      h('div', { class: 'card-text max-h-48 overflow-y-auto whitespace-pre-wrap text-body-large', text: p.question }),
      command && h('code', { class: 'prompt-command block whitespace-pre-wrap break-words rounded-small bg-surface-container-lowest px-3 py-2 font-mono text-code text-on-surface', text: command }),
      h('div', { class: 'choices flex flex-col gap-2' }, p.options.map(([n, label], i) => {
        const [look, glyph] = choiceLook(label, i);
        return M3.pressMorph(h('button', { type: 'button', 'data-choice': n, onclick: () => answer(n), class: `state-layer flex min-h-10 w-full cursor-pointer items-center gap-3 rounded-full px-4 py-2 text-left font-sans text-label-large ${look}` },
          h('span', { class: 'min-w-0 flex-1', text: `${n} ${label}` }), M3.icon(glyph, { size: 18 })));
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
  S.peekAsked++;
  paintPrompt();
  const r = await api.call('answer', { role, n: option[0], prompt_id: p.id });
  say(r);
  refreshPeek();
  refreshTeam();
}

async function sayToSession(line) {
  const { role } = S;
  if (!role) return;
  status(`Sending to the ${role}…`);
  const r = await api.call('send', { line, files: [], role, plan_version: null });
  if (!r.ok && !sayBox.input.value) sayBox.input.value = line;
  say(r);
  refreshTeam();
  refreshPeek();
}
const sayBox = M3.chatInput({ onSend: sayToSession });
sayBox.input.id = 'peek-say';
$('#page-session').append(sayBox);

function wirePeek() {
  let perfAt = 0;
  api.term.onData((name, bytes, sentAt, count) => {
    const t = S.terms.get(name), frame = frameOf(name);
    if (!t || !frame?.contentWindow?.termWrite) { api.term.ack(name, count); return; }
    if (!t.live) {
      t.live = true;
      paintTerms();
      if (S.termFocus === name) { S.termFocus = null; frame.contentWindow.termFocus(); }
      if (S.termQuiet === name) S.termQuiet = null;
    }
    frame.contentWindow.termWrite(bytes, () => api.term.ack(name, count));
    const now = Date.now();
    if (now - perfAt >= 1000) { perfAt = now; api.term.outputDelay(Math.max(0, now - sentAt)); }
  });
  api.term.onEnd((name) => {
    const t = S.terms.get(name);
    if (t) { Object.assign(t, { live: false, over: Date.now() }); paintTerms(); }
    if (name.startsWith(SHELL_PREFIX) || name.startsWith(RUN_PREFIX)) syncShells();
  });
  $('#page-session').addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.value || !watchingSession() || !S.peek?.prompt?.options.some(([n]) => n === e.key)) return;
    e.preventDefault();
    if (!e.repeat) answer(e.key);
  });
}
