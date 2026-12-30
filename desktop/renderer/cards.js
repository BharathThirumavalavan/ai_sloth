'use strict';

const kv = (k, v) => h('div', { class: 'kv' }, h('span', { class: 'k', text: k }), h('span', { text: String(v ?? '') }));
const boxed = (label, text) => [h('span', { class: 'label', text: label }), h('pre', { text: String(text ?? '') })];

const WAIVER_REASONS = { 'false alarm': 'False alarm: the rule is wrong here', 'no way around it': 'Real, no way around it' };
function waivedTable(findings) {
  const row = (f) => h('tr', {}, h('td', { text: f.path }), h('td', {}, h('pre', { text: f.text })));
  const body = h('tbody', {}, findings.slice(0, 3).map(row));
  const more = findings.length > 3 && M3.button({ label: `and ${findings.length - 3} more`, variant: 'text', onClick: () => { body.replaceChildren(...findings.map(row)); more.remove(); } });
  return [h('div', { class: 'table-scroll md', 'data-waived': String(findings.length) }, h('table', {}, h('thead', {}, h('tr', {}, h('th', { text: plural(findings.length, 'break') }), h('th', { text: 'The lines, exactly' }))), body)), more];
}

function riskBlock(e) {
  const lost = /cannot be undone/i.test(e.undo || '');
  return [boxed('Command, exactly', e.command), kv('Folder', e.cwd),
    h('div', { class: `flex flex-col gap-1.5 rounded-small px-3 py-2 ${lost ? 'bg-error-container text-on-error-container' : 'bg-warn-container text-on-warn-container'}`, 'data-risk': lost ? 'lost' : 'warn' },
      kv('Risk', e.risk), kv('Why', e.why), kv('Undo', e.undo))];
}

const EXACT_SHOWN = {
  waiver: (e) => [kv('Rule', ruleName(e.rule)), kv('Reason', WAIVER_REASONS[e.reason] || e.reason), kv('Repository', e.repo), waivedTable(e.findings || []), kv('Why', e.why)],
  ...GIT_SHOWN,
  'secret-use': (e) => [kv('Secrets', (e.secrets || []).join(', ')), kv('Programs', (e.programs || []).join(', ')), boxed('The command that asked, exactly', e.command)],
  'risky-command': riskBlock,
};
function exactBlock(c, live) {
  if (c.exact?.steps) return stepsBlock(c, live);
  if (c.kind === 'implement') return planPages(c, live);
  return EXACT_SHOWN[c.kind]?.(c.exact || {}, c.commits_made) || [];
}

function cardBody(c, live) {
  if (c.invalid) return [h('div', { class: 'ap-why', text: 'This card is not a valid card (its file was changed or is damaged), so it cannot be answered.' })];
  const part = (label, lines, tag) => (lines?.length ? h('div', { class: 'ap-part' }, h('span', { class: 'section-label', text: label }), h(tag, {}, lines.map((l) => h('li', { text: l })))) : null);
  const why = c.why && h('div', { class: 'ap-why whitespace-pre-line', text: c.why }), warnings = part('Warnings: rules it goes against', c.warnings, 'ul'), exact = h('div', { class: 'ap-exact' }, exactBlock(c, live));
  const follows = [part('What will happen', c.what_will_happen, 'ol'), c.what_else_changes?.length ? part('What else changes', c.what_else_changes, 'ul') : null, part('Asked next', c.after_approve_you_will_be_asked, 'ul')];
  return [why, ...follows, warnings, exact];
}

const CR = { words: null, asking: false, tried: new Set() };
function ruleName(id) {
  if (!CR.asking && (!CR.words || (!(id in CR.words) && !CR.tried.has(id)))) {
    CR.asking = true;
    CR.tried.add(id);
    api.call('rules_show').then((r) => { CR.words = Object.fromEntries((r.rules || []).map((x) => [x.id, x.words])); CR.asking = false; if (S.st) paintCard(); });
  }
  return CR.words?.[id] ? `${id}: ${CR.words[id]}` : String(id ?? '');
}

const cardBadge = (label) => M3.statusBadge({ role: 'warn', label, icon: null, small: true });

function buildCardRow() {
  const details = h('div', { class: 'ap-details', hidden: true });
  const head = h('div', { class: 'ap-head', role: 'button', tabindex: 0, title: 'Click to see exactly what this card covers',
    onclick: () => { details.hidden = !details.hidden; } },
  h('span', { class: 'dot' }), cardBadge('Approval'), h('span', { class: 'title' }), h('span', { class: 'right' }));
  const said = h('p', { class: 'm-0 whitespace-pre-wrap px-3 pb-2 text-body-medium text-on-surface', hidden: true, 'data-said': '' });
  return { cardRow: { head, said, details }, el: h('div', { class: 'item card-row' }, head, said, details) };
}

function approvedWords(c) {
  const who = `${c.auto ? 'approved automatically' : 'approved by you'}${c.answered_at ? ` · ${hm(c.answered_at)}` : ''}`;
  const done = c.on && stepsSaid(c) ? ` · done: ${stepsSaid(c)}` : c.state === 'used' ? ' · done' : '';
  return { who, stands: `${who}${done}` };
}
function openWords(c, words, ref, versions) {
  const stands = c?.state === 'replaced' ? `Replaced by version ${Math.max(...versions.map((x) => x.version))}` : words;
  return `${ref} · ${stands}${c?.answered_at ? ` ${hm(c.answered_at)}` : ''}`;
}

function paintCardRow({ el, it, cardRow: { head, said, details } }) {
  const versions = S.st.cards.filter((c) => c.id === it.card), c = versions.find((x) => x.version === it.version);
  const state = c ? c.state : 'invalid', [mark, words] = CARD_STATES[state];
  el.className = `item card-row state-${state}`;
  head.children[2].textContent = c?.title || `card ${it.card}`;
  head.children[3].className = `right st-${state}`;
  const ok = state === 'approved' || state === 'used', ref = `card ${it.card} · version ${it.version}`, { who, stands } = ok ? approvedWords(c) : {};
  keyed(head.children[0], [who || mark], () => (ok ? M3.approvalTick({ label: capital(who) }) : M3.icon(mark, { size: 18 })));
  head.children[3].textContent = stands || openWords(c, words, ref, versions);
  const yours = c && (c.said || planSummary(c));
  said.textContent = yours ? `You: ${yours}` : '';
  said.hidden = !yours;
  head.title = ok ? `${ref}. Click to see exactly what was approved` : 'Click to see exactly what this card covers';
  keyed(details, [c || 'gone', CR.words], () => (c ? cardBody(c) : h('div', { class: 'ap-why', text: 'This card is no longer in the task\'s folder.' })));
}

const PERM_STATES = { waiting: ['pending', 'waiting for you'], allowed: ['check_circle', 'Allowed'], denied: ['cancel', 'Denied'], timeout: ['schedule', 'No answer in time: the session asked again'] };

function buildPermRow() {
  const why = h('div', { class: 'ap-why' }), what = h('pre', { class: 'perm-what' });
  const details = h('div', { class: 'ap-details' }, why, what);
  const fold = M3.iconButton({ icon: 'expand_more', label: 'Fold the card' });
  const show = (open) => { details.hidden = !open; fold.set({ icon: open ? 'expand_more' : 'expand_less', label: open ? 'Fold the card' : 'Unfold the card' }); fold.setAttribute('aria-expanded', String(open)); };
  const head = h('div', { class: 'ap-head', onclick: () => show(details.hidden) },
    h('span', { class: 'dot' }), cardBadge('Permission'), h('span', { class: 'title' }), h('span', { class: 'right' }), fold);
  return { permRow: { head, why, what, details, show, shown: null }, el: h('div', { class: 'item card-row perm-row' }, head, details) };
}

function paintPermRow({ el, it, permRow }) {
  const { head, why, what } = permRow;
  const p = (S.st.perms || []).find((x) => x.id === it.id), state = p ? p.state : 'timeout', [mark, words] = PERM_STATES[state];
  if (permRow.shown !== state) { permRow.show(state === 'waiting'); permRow.shown = state; }
  el.className = `item card-row perm-row state-${{ allowed: 'approved', denied: 'rejected' }[state] || state}`;
  head.children[0].replaceChildren(M3.icon(mark, { size: 18 }));
  head.children[2].textContent = p ? `${roleName(p.role)} asks to use ${p.tool}` : 'A permission request';
  head.children[3].textContent = words + (p?.answered_at && state !== 'timeout' ? ` · ${hm(p.answered_at)}` : '');
  why.textContent = p?.description || '';
  why.hidden = !p?.description;
  what.textContent = p?.what || '';
}

async function answerPerm(p, choice, scope) {
  for (const b of document.querySelectorAll('#card [data-perm]')) b.disabled = true;
  let r = await api.call('permission_answer', { id: p.id, choice, ...(DOCK.scope && scope ? { scope } : {}) });
  if (r.error && /scope/.test(r.error)) { DOCK.scope = false; r = await api.call('permission_answer', { id: p.id, choice }); }
  say(r);
  await refreshState(true);
}

const DOCK = { stamp: null, asks: [], parked: [], scope: true };
const tried = async (cmd, args = {}) => { const r = await api.call(cmd, args); return r && !r.error && r.ok !== false ? r : null; };
const quoteInChat = (text, card) => { REPLY.quote = { text, at: null, card }; paintStrip(); msg.focus(); };
const sendLine = (line, role = S.chatWith) => api.call('send', { line, files: [], role, plan_version: null });

function loadDock() {
  if (!S.st || DOCK.stamp === S.st.stamp) return;
  DOCK.stamp = S.st.stamp;
  tried('ask_cards').then((a) => {
    DOCK.asks = (a?.cards || []).filter((c) => c.answer == null && !c.problem && Array.isArray(c.options));
    paintCard();
    paintChats();
  });
  tried('parked_list').then((p) => {
    DOCK.parked = p?.items || [];
    paintCard();
  });
}
const reloadDock = () => { DOCK.stamp = null; loadDock(); };
addEventListener('sloth:cards-changed', reloadDock);

function dock({ kind, title, meta, body, actions, folded }) {
  const el = M3.dockCard({ kind, title, meta, body, folded, actions: actions.filter(Boolean) });
  el.firstChild.classList.add('ap-head');
  el.querySelector('h3').classList.add('title');
  return el;
}

function chipRow(options, onPick, tips = []) {
  const row = h('div', { class: 'flex flex-wrap items-center gap-2' });
  let picked = null;
  const paint = () => row.replaceChildren(...options.map((o, i) => {
    const chip = M3.filterChip({ label: o, selected: picked === i, onChange: () => { picked = picked === i ? null : i; paint(); onPick(picked); } });
    return tips[i] ? M3.tooltip(chip, tips[i]) : chip;
  }));
  paint();
  return row;
}
const askLine = (title, ...kids) => h('div', { class: 'flex flex-col gap-1.5 py-2 first:pt-0 border-0 border-t border-solid border-outline-variant first:border-t-0' },
  title && h('span', { class: 'text-title-medium font-semibold text-on-surface', text: title }), ...kids);

function permDock(p) {
  let scope = null;
  const allow = withId(M3.button({ label: 'Allow', size: 32, disabled: DOCK.scope, onClick: () => answerPerm(p, 'allow', scope) }), null, { 'data-perm': 'allow' });
  const SCOPES = [['once', 'Once'], ['step', 'This step'], ['task', 'This task']];
  return dock({ kind: 'Permission', title: `${roleName(p.role)} asks to use ${p.tool}`, meta: p.description || null,
    body: [p.what && h('pre', { class: 'perm-what m-0 whitespace-pre-wrap break-all font-mono text-code text-on-surface', text: p.what }),
      DOCK.scope && askLine('For how long?', chipRow(SCOPES.map(([, w]) => w), (i) => { scope = i == null ? null : SCOPES[i][0]; allow.disabled = !scope; }))],
    actions: [withId(M3.button({ label: 'Deny', variant: 'text', size: 32, onClick: () => answerPerm(p, 'deny') }), null, { 'data-perm': 'deny' }), allow] });
}

async function answerAsks(list) {
  for (const b of document.querySelectorAll('#card button')) b.disabled = true;
  for (const [card, option, typed] of list) {
    const r = await api.call('ask_answer', { card, option, typed: typed || '' });
    status(r?.ok ? r.said : r?.error || r?.status || 'Not answered.', r?.ok ? 'ok' : 'bad');
  }
  reloadDock();
}

function pushBackDock(c) {
  const b = c.body || {}, opt = (head, cost) => h('div', { class: 'flex flex-1 flex-col gap-0.5 rounded-large bg-surface-container-high px-3 py-2.5' },
    h('span', { class: 'text-label-large-emphasized text-on-surface', text: head }), h('span', { class: 'text-body-medium text-on-surface-variant', text: cost }));
  const typed = c.confirm && M3.textField({ placeholder: 'Type "yes, I accept" to keep your way', onInput: (v) => { keep.disabled = v.trim().toLowerCase() !== 'yes, i accept'; } });
  const keep = M3.button({ label: 'Keep my way', variant: 'tonal', size: 32, disabled: !!c.confirm,
    onClick: () => answerAsks([[c.id, 1, typed ? typed.input.value : '']]) });
  return dock({ kind: 'Push back', title: c.title, meta: 'your choice',
    body: [h('p', { class: 'm-0 mb-2 text-body-medium text-on-surface-variant', text: [b.wrong, b.why].filter(Boolean).join(' ') }),
      h('div', { class: 'flex gap-2.5' }, opt(`Your way: ${b.request}`, b.cost_of_request), opt(b.better, b.cost_of_better)), typed],
    actions: [M3.button({ label: 'Comment', variant: 'text', size: 32, onClick: () => quoteInChat(c.title, c.id) }), keep,
      M3.button({ label: 'Use the better option', variant: 'tonal', size: 32, onClick: () => answerAsks([[c.id, 2]]) })] });
}

const SETUP_ICONS = { server: 'dns', servers: 'dns', skill: 'psychology', skills: 'psychology', subagents: 'smart_toy', commands: 'terminal',
  instructions: 'description', hook: 'webhook', hooks: 'webhook', never: 'block' };
const SETUP_WORDS = { server: 'MCP server', servers: 'MCP server', skill: 'Skill', skills: 'Skill', subagents: 'Subagent', commands: 'Slash command',
  instructions: 'Instructions', hook: 'Hook', hooks: 'Hook', never: 'Deny rule' };
const CHANGE_ICONS = { guideline: 'gavel', lint_rule: 'gavel', session_type: 'extension', setting: 'settings' };
const CHANGE_LINES = { ' ': 'text-on-surface-variant', '+': 'bg-success-container text-on-success-container', '-': 'bg-fail-container text-on-fail-container' };
const CHANGE_SAYS = { '+': 'Added', '-': 'Removed' };
function setupChangeDock(c) {
  const b = c.body;
  const answer = async (n) => {
    await answerAsks([[c.id, n]]);
    refreshGlobals();
    paintSettings();
  };
  const pick = (n, variant) => withId(M3.button({ label: c.options[n - 1], variant, size: 40, onClick: () => answer(n) }), null, { 'data-pick': n });
  const line = (l) => h('div', { 'data-mark': l.mark, class: `flex gap-3 rounded-small px-3 py-2 ${CHANGE_LINES[l.mark]}` },
    h('span', { class: 'w-4 shrink-0', role: 'img', 'aria-label': CHANGE_SAYS[l.mark] || null, 'aria-hidden': CHANGE_SAYS[l.mark] ? null : 'true', text: l.mark }),
    h('span', { class: 'min-w-0 flex-1 whitespace-pre-wrap break-words', text: l.text }));
  const el = dock({ title: c.title,
    meta: h('span', { class: 'rounded-small bg-primary-container px-2 text-label-medium text-on-primary-container', text: b.where }),
    body: [h('div', { class: 'max-h-60 overflow-y-auto rounded-large bg-surface-container-low p-2', tabindex: '0', role: 'group', 'aria-label': 'What changes' }, b.lines.map(line)),
      b.wider && h('div', { class: 'mt-3' }, warnBanner(b.wider))],
    actions: [pick(2, 'text'), pick(1, 'filled')] });
  el.setAttribute('aria-label', c.title);
  el.firstChild.prepend(M3.icon(CHANGE_ICONS[b.kind], { size: 20, cls: 'text-primary' }));
  el.lastElementChild.classList.add('justify-end');
  return el;
}
const SETUP_CARDS = ['setup_import', 'setup_add', 'setup_remove', 'setup_change'];
function setupDock(c) {
  if (c.kind === 'setup_change') return setupChangeDock(c);
  const b = c.body || {}, rows = b.rows || [{ kind: b.kind, name: b.name || b.event, about: c.about }], no = c.options.length;
  const choice = (n) => {
    const button = M3.button({ label: c.options[n - 1], variant: n === no ? 'text' : 'tonal', size: 40, onClick: () => answerAsks([[c.id, n]]) });
    return withId(c.changes?.[n - 1] ? M3.tooltip(button, c.changes[n - 1]) : button, null, { 'data-pick': n });
  };
  const el = dock({ kind: 'Setup', title: c.title,
    body: [c.why && h('p', { class: 'm-0 mb-3 max-w-prose text-body-medium text-on-surface-variant', text: c.why }),
      M3.segmentedList({ label: c.title, items: rows.map((r) => ({ icon: SETUP_ICONS[r.kind] || 'extension', title: r.name, text: r.about,
        badge: SETUP_WORDS[r.kind] && M3.statusBadge({ label: SETUP_WORDS[r.kind], icon: null, small: true }) })) })],
    actions: [no, ...c.options.keys()].filter(Boolean).map(choice) });
  el.lastElementChild.classList.add('flex-wrap', 'justify-end');
  return el;
}

function questionsDock(qs) {
  const shown = qs.slice(0, 3), picks = shown.map(() => null);
  const send = M3.button({ label: qs.length > 3 ? 'Next questions' : 'Send answers', size: 32, disabled: true,
    onClick: () => answerAsks(shown.map((q, i) => [q.id, picks[i] + 1])) });
  const about = (q) => (q.about || q.why ? [q.about, q.why] : [typeof q.body === 'string' ? q.body : q.body?.reason || q.body?.body]).filter(Boolean);
  const one = qs.length === 1;
  return dock({ kind: 'Question', title: one ? qs[0].title : 'Questions for you', meta: one ? null : qs.length > 3 ? `1 to 3 of ${qs.length}` : plural(qs.length, 'question'),
    body: shown.map((q, i) => askLine(one ? null : q.title, about(q).map((line) => h('span', { class: 'max-w-prose whitespace-pre-line text-body-medium text-on-surface-variant', text: line })),
      askedAbout(q.body || {}),
      h('div', { class: 'flex flex-wrap items-center gap-2' }, chipRow(q.options, (n) => { picks[i] = n; send.disabled = picks.includes(null); }, q.changes || []),
        M3.button({ label: 'Comment', variant: 'text', size: 28, onClick: () => quoteInChat(q.title, q.id) })))),
    actions: [send] });
}

function askedAbout({ cases, ways, files = [], slices = [], show = 4 }) {
  if (cases) return askedList(cases.map((c) => ({ title: c.title, lines: [['When', c.input], ['Then', c.expected]] })), show);
  if (!ways) return null;
  const fold = (title, rows) => rows.length > 0 && M3.foldSection({ title, body: askedList(rows, show) });
  return h('div', { class: 'flex flex-col gap-3' }, askedList(ways.map((w) => ({ title: w.name, lines: [['', w.how], ['Cost', w.cost]] })), show),
    fold(`Built in ${plural(slices.length, 'part')}`, slices.map((s) => ({ title: s.title, lines: s.cases.map((c) => ['', c]) }))),
    fold(plural(files.length, 'file'), files.map((f) => ({ title: f.address, lines: [['', f.why]] }))));
}

function askedList(rows, show) {
  const list = h('div', { class: 'flex max-w-prose flex-col gap-3', 'data-ask-rows': '' });
  const cue = ([label, text]) => h('span', { class: 'text-body-medium text-on-surface-variant' }, label && h('span', { class: 'mr-1.5 font-semibold text-primary', text: label }), text);
  const row = (r) => h('div', { class: 'flex flex-col' }, h('span', { class: 'text-body-medium font-semibold text-on-surface wrap-anywhere', text: r.title }), r.lines.map(cue));
  const paint = (all) => list.replaceChildren(...(all ? rows : rows.slice(0, show)).map(row), ...[
    !all && rows.length > show && M3.button({ label: `${rows.length - show} more`, variant: 'text', size: 28, onClick: () => paint(true) })].filter(Boolean));
  paint(false);
  return list;
}

function lintDock(c) {
  const b = c.body || {}, other = 1;
  let picked = null;
  const send = M3.button({ label: 'Pick one', size: 32, disabled: true, onClick: () => answerAsks([[c.id, picked + 1, picked === other ? typed.input.value : '']]) });
  const typed = M3.textField({ placeholder: 'How to fix it', rows: 2, mono: true, onInput: (v) => { send.disabled = !v.trim(); } });
  const finding = h('div', { class: 'font-mono text-code text-on-surface-variant', text: `${b.rule} · ${b.message}` });
  const why = h('p', { class: 'm-0 text-body-medium text-on-surface', text: b.why });
  const choices = M3.radioList({ label: c.title, options: c.options, onChange: (i) => {
    picked = i;
    typed.hidden = i !== other;
    send.setLabel('Send');
    send.disabled = i === other && !typed.input.value.trim();
  } });
  typed.hidden = true;
  choices.children[other].after(typed);
  send.classList.add('ml-auto');
  const el = dock({ title: c.title, meta: M3.linkChip({ kind: 'path', ref: b.line ? `${b.path}:${b.line}` : b.path }),
    body: h('div', { class: 'flex flex-col gap-2' }, finding, why, choices), actions: [send] });
  el.setAttribute('aria-label', c.title);
  el.firstChild.prepend(M3.icon('rule', { size: 20, cls: 'text-warn-icon' }));
  return el;
}

async function decideParked(item, how) {
  const r = await api.call('parked_decide', { n: item.n, text: item.text, how });
  if (!r?.ok) say(r);
  reloadDock();
}

function parkedDock(items) {
  const shown = items.slice(0, 4);
  const row = (item) => withId(askLine(item.text, h('span', { class: 'text-body-medium text-on-surface-variant', text: `Parked by ${item.by} · ${item.at}` }),
    h('div', { class: 'flex flex-wrap items-center gap-2' },
      M3.button({ label: 'Drop', variant: 'text', size: 28, onClick: () => decideParked(item, 'drop') }),
      M3.button({ label: 'Start a session', variant: 'tonal', size: 28, onClick: () => newChat('', item) }),
      M3.button({ label: 'New task', variant: 'tonal', size: 28, onClick: () => openTaskForm({ parked: item }) }))), null, { 'data-parked': item.n });
  return dock({ kind: 'Parked', title: 'Parked: what happens to each?', meta: items.length > 4 ? `1 to 4 of ${items.length}` : plural(items.length, 'item'),
    body: shown.map(row), actions: [] });
}

const sessionEnding = (c) => c.handed || c.ending || c.state === 'stopped';
function parkedHere() {
  const chats = S.team?.chats || [], here = chats.find((c) => c.name === S.chatWith);
  if (!here) return [];
  const labels = new Set(chats.map((c) => c.label));
  return DOCK.parked.filter((x) => (x.by === here.label && sessionEnding(here)) || !labels.has(x.by));
}

const askedHere = (by) => !!S.chatWith && chatOf({ from: String(by || '').replace(/^agent:/, '') }) === S.chatWith;
const chatPerms = () => waitingPerms().filter((p) => askedHere(p.role));
const ASKED = { role: null, prompt: null };
const askedBy = () => (openChat()?.state === 'waiting' && ASKED.role === S.chatWith && !chatPerms().length ? ASKED : null);
const readAsked = () => once('asked', async () => {
  const role = openChat()?.state === 'waiting' ? S.chatWith : null;
  const r = role && await api.call('peek', { role });
  Object.assign(ASKED, { role, prompt: r?.prompt || null });
  if (!S.st) return;
  paintCard();
  paintTop();
});

async function answerAsked(role, p, n) {
  if (Date.now() - S.cardSince < SETTLE_MS) return;
  for (const b of document.querySelectorAll('#card [data-choice]')) b.disabled = true;
  say(await api.call('answer', { role, n, prompt_id: p.id }));
  Object.assign(ASKED, { role: null, prompt: null });
  paintCard();
  refreshTeam();
}

const promptDock = (role, p) => dock({ kind: 'Question', title: promptTitle(role, p),
  body: h('div', { class: 'flex flex-col gap-3' },
    p.about && h('pre', { class: 'm-0 max-h-48 overflow-y-auto whitespace-pre-wrap break-all font-mono text-code text-on-surface', text: p.about }),
    h('div', { class: 'max-h-48 overflow-y-auto whitespace-pre-wrap break-words text-body-large', text: p.question }), promptChoices(p, (n) => answerAsked(role, p, n))),
  actions: [] });

function otherDock() {
  const asked = askedBy();
  if (asked?.prompt) return [['asked', asked.role, asked.prompt.id], () => promptDock(asked.role, asked.prompt)];
  const asks = DOCK.asks.filter((c) => askedHere(c.by)), parked = parkedHere();
  const p = chatPerms()[0], lf = asks.find((c) => c.kind === 'lint'), pb = asks.find((c) => c.kind === 'push_back'), su = asks.find((c) => SETUP_CARDS.includes(c.kind)), qs = asks.filter((c) => !['push_back', 'lint', ...SETUP_CARDS].includes(c.kind));
  if (p) return [['perm', p.id, DOCK.scope], () => permDock(p)];
  if (lf) return [['lint', lf.id], () => lintDock(lf)];
  if (pb) return [['ask', pb.id], () => pushBackDock(pb)];
  if (su) return [['setup', su.id], () => setupDock(su)];
  if (qs.length) return [['asks', qs.map((q) => q.id)], () => questionsDock(qs)];
  if (parked.length) return [['parked', parked.map((x) => `${x.n}:${x.text}`)], () => parkedDock(parked)];
  return null;
}

const cardAct = (label, variant, data, onClick, title) => {
  const b = M3.button({ label, variant, size: 32, onClick });
  Object.assign(b.dataset, data);
  if (title) b.title = title;
  return b;
};
const cardActs = (...buttons) => h('div', { class: 'ap-buttons flex shrink-0 flex-wrap items-center gap-2' }, buttons);
const cardInput = (placeholder) => h('textarea', { class: 'ap-input', id: 'card-text', rows: 2, placeholder });
const cardBack = (mode) => cardAct('Back', 'text', {}, mode(null), 'Back to the choices');
const rejectOrApprove = (c, mode, label) => cardActs(cardAct('Reject', 'text', { step: 'reject' }, mode('reject')), cardAct(label, 'filled', { step: 'approve' }, () => answerCard(c, 'approve')));
const CARD_STEPS = {
  choose: (c, mode) => cardActs(
    c.exact?.steps && h('span', { class: 'text-body-medium text-on-surface-variant', role: 'status', 'data-nothing-on': '', text: 'Turn on at least one step to approve.' }),
    cardAct('Reject', 'text', { step: 'reject' }, mode('reject')), cardAct('Change', 'tonal', { step: 'change' }, mode('change')),
    cardAct('Approve', 'filled', { step: 'approve' }, () => answerCard(c, 'approve'))),
  implement: (_c, mode) => cardActs(cardAct('Change the whole plan', 'text', { step: 'change' }, mode('change'))),
  waiver: (c, mode) => rejectOrApprove(c, mode, 'Approve'),
  once: (c, mode) => rejectOrApprove(c, mode, 'Approve once'),
  change: (c, mode) => [cardInput('What should change? Your words go to the session that made the card, which must show a new version.'),
    cardActs(cardBack(mode), cardAct('Send the change', 'filled', { answer: 'change' }, () => answerCard(c, 'change')))],
  reject: (c, mode) => [cardInput('Why not? (you can leave this empty)'),
    cardActs(cardBack(mode), cardAct('Reject', 'filled', { answer: 'reject' }, () => answerCard(c, 'reject')))],
};

const lintMaps = (e, whole = false) => [e.linter, [e.rule].flat().join(', '), whole && e.plugin && `from ${e.plugin}`, whole && e.options?.length && JSON.stringify(e.options)].filter(Boolean).join(' ');
const languageName = (lang) => ({ javascript: 'JavaScript', typescript: 'TypeScript' })[lang] || capital(lang);
const scopeName = (scope) => ({ global: 'Global', next: 'Next.js', fastapi: 'FastAPI' })[scope || 'global'] || capital(scope);
function rulePinned(c) {
  const enforce = Object.entries(c.exact.enforce || {});
  return M3.ruleProposalCard({ rule: c.exact.words, scope: scopeName(c.exact.scope), language: enforce.map(([lang]) => languageName(lang)).join(', '), maps: enforce.map(([, e]) => lintMaps(e, true)).join('; '),
    onApprove: () => answerCard(c, 'approve'), onReject: () => answerCard(c, 'reject') });
}

const cardModeTo = (m) => () => { S.cardMode = m; paintCard(); $('#card-text')?.focus(); };

function paintCard() {
  loadDock();
  const box = $('#card'), all = waitingCards().filter((c) => askedHere(c.by)), other = chatPerms().length || askedBy()?.prompt || !all.length ? otherDock() : null, c = other ? null : all[0];
  box.hidden = !(c || other) || !chatShown();
  paintPane();
  const key = c ? `${c.id}.${c.version}.${c.hash}` : other && JSON.stringify(other[0]);
  if (S.cardKey !== key) Object.assign(S, { cardKey: key, cardSince: Date.now(), cardMode: null, cardOn: new Set() });
  if (other) keyed(box, other[0], other[1]);
  if (!c) return;
  keyed(box, [c, S.cardMode, all.length, CR.words, S.st.permissions?.[c.kind]], () => {
    if (c.kind === 'lint-rule' && !c.invalid) return rulePinned(c);
    const card = dock({ kind: 'Approval', title: c.title, meta: h('span', { class: 'right', text: `card ${c.id} · version ${c.version}${c.scope === 'side work' ? ' · side work' : ''}${all.length > 1 ? ` · ${all.length - 1} more after this` : ''}` }),
      body: h('div', { class: 'ap-body' }, cardBody(c, true)), folded: S.cardFolded === key,
      actions: [!c.invalid && h('div', { class: 'flex w-full flex-col items-end gap-2' }, CARD_STEPS[S.cardMode || ({ implement: 'implement', waiver: 'waiver', 'risky-command': 'once' })[c.kind] || 'choose'](c, cardModeTo))] });
    card.querySelector('[aria-expanded]').addEventListener('click', () => { S.cardFolded = S.cardFolded === key ? null : key; });
    if (gitCard(c)) keepActionsInView(card);
    paintApprove(c, card);
    if (S.foldMeasured !== key && c.kind !== 'implement' && !gitCard(c)) {
      requestAnimationFrame(() => {
        S.foldMeasured = key;
        if (card.isConnected && card.offsetHeight > innerHeight * 0.5) { S.cardFolded = key; card.setFolded(true); }
      });
    }
    return card;
  });
}

async function answerCard(c, choice, answers) {
  if (Date.now() - S.cardSince < SETTLE_MS) return;
  const text = $('#card-text')?.value || '';
  const r = await api.call('card_answer', { id: c.id, version: c.version, hash: c.hash, choice, text, answers, ...(c.exact?.steps ? { steps: stepsPicked(c) } : {}) });
  say(r);
  if (r.ok) { S.cardMode = null; await refreshState(true); }
}
