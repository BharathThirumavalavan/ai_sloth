'use strict';

const kv = (k, v) => h('div', { class: 'kv' }, h('span', { class: 'k', text: k }), h('span', { text: String(v ?? '') }));
const boxed = (label, text) => [h('span', { class: 'label', text: label }), h('pre', { text: String(text ?? '') })];

function filesTable(files) {
  const row = (f) => h('tr', {}, h('td', { text: f.path }), h('td', { class: 'plus', text: `+${f.add}` }), h('td', { class: 'minus', text: `−${f.del}` }));
  const body = h('tbody', {}, files.slice(0, 8).map(row));
  const more = files.length > 8 && M3.button({ label: `and ${files.length - 8} more files`, variant: 'text', onClick: () => { body.replaceChildren(...files.map(row)); more.remove(); } });
  return [h('div', { class: 'table-scroll md' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', { text: plural(files.length, 'file') }), h('th', { text: 'added' }), h('th', { text: 'removed' }))), body)), more];
}

function exactBlock(c) {
  const e = c.exact || {};
  if (c.kind === 'waiver') return [kv('Rule', ruleName(e.rule)), kv('File', `${e.path} in ${e.repo}`), boxed('The lines, exactly', e.text), kv('Why it is a false alarm', e.why)];
  if (c.kind === 'implement') {
    return [h('div', { class: 'table-scroll md' }, h('table', {},
      h('thead', {}, h('tr', {}, h('th', { text: '#' }), h('th', { text: 'What changes' }), h('th', { text: 'Why' }), h('th', { text: 'What else it changes' }))),
      h('tbody', {}, (e.areas || []).map((a, i) => h('tr', {}, h('td', { text: String(i + 1) }), h('td', { text: a.change }), h('td', { text: a.why || '' }), h('td', { text: a.also || 'Nothing else' })))))),
    h('span', { class: 'label', text: `Plan version ${e.plan_version}${e.point ? `, point ${e.point}` : ''}. A changed plan asks again.` })];
  }
  if (c.kind === 'commit') return [kv('Repository', e.repo), kv('Branch', e.branch), boxed('The commit message, exactly', e.message), filesTable(e.files || [])];
  if (c.kind === 'push') return [kv('Repository', e.repo), kv('Pushed to', `${e.remote} / ${e.branch}`), kv('Commit', e.commit)];
  if (c.kind === 'pull-request') return [kv('Repository', e.repo), kv('From the branch', e.head), kv('Into the branch', e.base), e.draft ? kv('Opened as', 'a draft') : null, boxed('The title, exactly', e.title), boxed('The description, exactly', e.body)];
  if (c.kind === 'pull-request-edit') return [kv('Repository', e.repo), kv('Pull request', `#${e.number}`), boxed('The new title, exactly', e.title), boxed('The new description, exactly', e.body)];
  if (c.kind === 'secret-use') return [kv('Secrets', (e.secrets || []).join(', ')), kv('Programs', (e.programs || []).join(', ')), boxed('The command that asked, exactly', e.command)];  return [];
}

function cardBody(c) {
  if (c.invalid) return [h('div', { class: 'ap-why', text: 'This card is not a valid card (its file was changed or is damaged), so it cannot be answered.' })];
  const part = (label, lines, tag) => (lines?.length ? h('div', { class: 'ap-part' }, h('span', { class: 'section-label', text: label }), h(tag, {}, lines.map((l) => h('li', { text: l })))) : null);
  return [h('div', { class: 'ap-why', text: c.why }), part('What will happen', c.what_will_happen, 'ol'),
    c.what_else_changes?.length ? part('What else changes', c.what_else_changes, 'ul') : null,
    part('Asked next', c.after_approve_you_will_be_asked, 'ul'),
    h('div', { class: 'ap-exact' }, exactBlock(c))];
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
  return { cardRow: { head, details }, el: h('div', { class: 'item card-row' }, head, details) };
}

function paintCardRow({ el, it, cardRow: { head, details } }) {
  const versions = S.st.cards.filter((c) => c.id === it.card), c = versions.find((x) => x.version === it.version);
  const state = c ? c.state : 'invalid', [mark, words] = CARD_STATES[state];
  el.className = `item card-row state-${state}`;
  head.children[2].textContent = c?.title || `card ${it.card}`;
  head.children[3].className = `right st-${state}`;
  const ok = state === 'approved' || state === 'used', ref = `card ${it.card} · version ${it.version}`;
  const who = ok && `${c.auto ? 'approved automatically' : 'approved by you'}${c.answered_at ? ` · ${hm(c.answered_at)}` : ''}`;
  keyed(head.children[0], [who || mark], () => (ok ? M3.approvalTick({ label: who[0].toUpperCase() + who.slice(1) }) : M3.icon(mark, { size: 18 })));
  head.children[3].textContent = ok ? `${who}${state === 'used' ? ' · done' : ''}`
    : `${ref} · ${state === 'replaced' ? `Replaced by version ${Math.max(...versions.map((x) => x.version))}` : words}` + (c?.answered_at ? ` ${hm(c.answered_at)}` : '');
  head.title = ok ? `${ref}. Click to see exactly what was approved` : 'Click to see exactly what this card covers';
  keyed(details, [c || 'gone', CR.words], () => (c ? cardBody(c) : h('div', { class: 'ap-why', text: 'This card is no longer in the task\'s folder.' })));
}

const PERM_STATES = { waiting: ['pending', 'waiting for you'], allowed: ['check_circle', 'Allowed'], denied: ['cancel', 'Denied'], timeout: ['schedule', 'Asked in its terminal: no answer here in time'] };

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
const quoteInChat = (text) => { REPLY.quote = { text, at: null }; paintStrip(); msg.focus(); };
const sendLine = (line) => api.call('send', { line, files: [], role: S.chatWith, plan_version: null });

function loadDock() {
  if (!S.st || DOCK.stamp === S.st.stamp) return;
  DOCK.stamp = S.st.stamp;
  tried('ask_cards').then((a) => {
    DOCK.asks = (a?.cards || []).filter((c) => c.answer == null && !c.problem && Array.isArray(c.options));
    paintCard();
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
  h('span', { class: 'text-label-large-emphasized text-on-surface', text: title }), ...kids);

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
    h('span', { class: 'text-label-large-emphasized text-on-surface', text: head }), h('span', { class: 'text-body-small text-on-surface-variant', text: cost }));
  const typed = c.confirm && M3.textField({ placeholder: 'Type "yes, I accept" to keep your way', onInput: (v) => { keep.disabled = v.trim().toLowerCase() !== 'yes, i accept'; } });
  const keep = M3.button({ label: 'Keep my way', variant: 'tonal', size: 32, disabled: !!c.confirm,
    onClick: () => answerAsks([[c.id, 1, typed ? typed.input.value : '']]) });
  return dock({ kind: 'Push back', title: c.title, meta: 'your choice',
    body: [h('p', { class: 'm-0 mb-2 text-body-medium text-on-surface-variant', text: [b.wrong, b.why].filter(Boolean).join(' ') }),
      h('div', { class: 'flex gap-2.5' }, opt(`Your way: ${b.request}`, b.cost_of_request), opt(b.better, b.cost_of_better)), typed],
    actions: [M3.button({ label: 'Comment', variant: 'text', size: 32, onClick: () => quoteInChat(c.title) }), keep,
      M3.button({ label: 'Use the better option', variant: 'tonal', size: 32, onClick: () => answerAsks([[c.id, 2]]) })] });
}

function questionsDock(qs) {
  const shown = qs.slice(0, 3), picks = shown.map(() => null);
  const send = M3.button({ label: qs.length > 3 ? 'Next questions' : 'Send answers', size: 32, disabled: true,
    onClick: () => answerAsks(shown.map((q, i) => [q.id, picks[i] + 1])) });
  const about = (q) => (q.about ? [q.about, q.why] : [typeof q.body === 'string' ? q.body : q.body?.reason || q.body?.body]).filter(Boolean);
  return dock({ kind: 'Question', title: 'Questions for you', meta: qs.length > 3 ? `1 to 3 of ${qs.length}` : plural(qs.length, 'question'),
    body: shown.map((q, i) => askLine(q.title, about(q).map((line) => h('span', { class: 'text-body-small text-on-surface-variant', text: line })),
      Array.isArray(q.body?.cases) && caseList(q.body.cases, q.body.show || 4),
      h('div', { class: 'flex flex-wrap items-center gap-2' }, chipRow(q.options, (n) => { picks[i] = n; send.disabled = picks.includes(null); }, q.changes || []),
        M3.button({ label: 'Comment', variant: 'text', size: 28, onClick: () => quoteInChat(q.title) })))),
    actions: [send] });
}

function caseList(cases, show) {
  const list = h('div', { class: 'flex flex-col gap-1', 'data-cases': '' });
  const row = (c) => h('div', { class: 'flex flex-col' }, h('span', { class: 'text-body-medium text-on-surface', text: c.title }),
    h('span', { class: 'font-mono text-label-medium text-on-surface-variant', text: `${c.input} → ${c.expected}` }));
  const paint = (all) => list.replaceChildren(...(all ? cases : cases.slice(0, show)).map(row),
    !all && cases.length > show ? M3.button({ label: `${cases.length - show} more`, variant: 'text', size: 28, onClick: () => paint(true) }) : null);
  paint(false);
  return list;
}

async function openPublish() {
  const pub = await api.call('publish_card', {});
  if (!Array.isArray(pub?.repos)) return say({ ok: false, status: pub?.error || 'Could not read the task\'s repositories.' });
  const held = pub.open_comments?.length || 0;
  const yes = pub.needs_yes && dialogField('publish-yes', { variant: 'outlined', placeholder: 'Type "yes" to publish anyway', onInput: () => ready() });
  const typedYes = () => !yes || yes.input.value.trim().toLowerCase() === 'yes';
  const ticks = pub.repos.map(() => ({ commit: false, push: false, pull_request: false })), boxes = [];
  let go = null;
  const ready = () => { go.disabled = held > 0 || !(ticks.some((t) => t.commit || t.push || t.pull_request) && typedYes()); };
  const box = (i, k, blocked) => {
    const el = M3.checkbox({ label: `${capital(k.replace('_', ' '))}: ${pub.repos[i].name}`, disabled: !!blocked, onChange: (on) => {
      ticks[i][k] = on;
      const other = boxes[i][k === 'pull_request' ? 'push' : k === 'push' && !on ? 'pull_request' : null];
      if (other && !other.disabled && (other.getAttribute('aria-checked') === 'true') !== on) other.click();
      ready();
    } });
    (boxes[i] ||= {})[k] = el;
    return h('td', { class: 'px-2 text-center' }, blocked ? M3.tooltip(el, blocked) : el);
  };
  const hold = held > 0 && h('div', { class: 'flex items-center gap-2 text-body-medium text-on-surface', 'data-publish-held': '' },
    M3.statusBadge({ role: 'warn', label: 'On hold', icon: null, small: true }),
    h('span', { class: 'flex-1', text: `${plural(held, 'review comment')} on the code ${held === 1 ? 'is' : 'are'} still open. Resolve them to publish.` }),
    M3.button({ label: 'Show them', variant: 'text', size: 28, onClick: (e) => { e.currentTarget.closest('dialog').closeDialog(); openFindings(); } }));
  const titled = pub.repos[0]?.message || '';
  const message = pub.repos.length > 0 && dialogField('publish-message', { label: 'Commit message', value: titled, rows: 2 });
  const prTitle = pub.repos.length > 0 && dialogField('publish-title', { label: 'Pull request title', value: titled });
  const body = pub.repos.length ? 'Tick what to do for each repository. Only what you tick runs.' : 'This task has no repositories to publish.';
  const parts = [hold, pub.repos.length > 0 && h('table', { class: 'w-full border-collapse text-body-medium text-on-surface' },
      h('thead', {}, h('tr', { class: 'text-left text-label-medium text-on-surface-variant' }, ['Repository', 'Commit', 'Push', 'Pull request'].map((w, i) => h('th', { class: i ? 'px-2 text-center font-medium' : 'font-medium', text: w })))),
      h('tbody', {}, pub.repos.map((p, i) => h('tr', {},
        h('td', {}, h('span', { class: 'text-label-large-emphasized', text: p.name })),
        box(i, 'commit', !p.changed && 'Nothing to commit'), box(i, 'push', p.push_blocked?.[0]), box(i, 'pull_request', p.push_blocked?.[0]))))),
    pub.not_done?.length > 0 && h('div', { class: 'mt-2 flex flex-col gap-1 border-0 border-t border-solid border-outline-variant pt-2' },
      pub.not_done.map((l) => h('div', { class: 'flex items-center gap-2' }, M3.statusBadge({ role: 'warn', label: 'Not done', icon: null, small: true }), h('span', { text: l })))), message, prTitle, yes];
  if (!await askYes({ icon: 'cloud_upload', headline: 'Publish', body, hook: 'publish', yes: 'Publish', ready: false,
    content: [(b) => { go = b; return h('div', { class: 'flex flex-col gap-3' }, parts.filter(Boolean)); }] })) return null;
  const done = await api.call('publish_run', { choices: { yes: yes ? yes.input.value : '', repos: pub.repos.map((p, i) => ({ repo: p.repo, message: message.input.value, title: prTitle.input.value, body: p.body, ...ticks[i] })) } });
  Statusbar.readPulls();
  return say(done);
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
  const el = dock({ title: c.title, meta: M3.linkChip({ kind: 'path', ref: b.line ? `${b.path}:${b.line}` : b.path, onClick: () => openFileBeside(b.path, b.line || null) }),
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
  const row = (item) => withId(askLine(item.text, h('span', { class: 'text-body-small text-on-surface-variant', text: `Parked by ${item.by} · ${item.at}` }),
    h('div', { class: 'flex flex-wrap items-center gap-2' },
      M3.button({ label: 'Drop', variant: 'text', size: 28, onClick: () => decideParked(item, 'drop') }),
      M3.button({ label: 'Start a session', variant: 'tonal', size: 28, onClick: (e) => typeMenu(e.currentTarget, 'Start a session', (step) => newChat(step, '', item)) }),
      M3.button({ label: 'New task', variant: 'tonal', size: 28, onClick: () => openTaskForm(item) }))), null, { 'data-parked': item.n });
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
function otherDock() {
  const asks = DOCK.asks.filter((c) => askedHere(c.by)), parked = parkedHere();
  const p = chatPerms()[0], lf = asks.find((c) => c.kind === 'lint'), pb = asks.find((c) => c.kind === 'push_back'), qs = asks.filter((c) => !['push_back', 'lint'].includes(c.kind));
  if (p) return [['perm', p.id, DOCK.scope], () => permDock(p)];
  if (lf) return [['lint', lf.id], () => lintDock(lf)];
  if (pb) return [['ask', pb.id], () => pushBackDock(pb)];
  if (qs.length) return [['asks', qs.map((q) => q.id)], () => questionsDock(qs)];
  if (parked.length) return [['parked', parked.map((x) => `${x.n}:${x.text}`)], () => parkedDock(parked)];
  return null;
}

const CONFIRM = {
  push: (e) => `Push this commit to ${e.remote} / ${e.branch}?`,
  'pull-request': (e) => `Open this pull request on GitHub, from ${e.head} into ${e.base}${e.draft ? ', as a draft' : ''}, from your own account?`,
  'pull-request-edit': (e) => `Replace the title and description of pull request #${e.number} on GitHub with these, from your own account?`,};

const cardAct = (label, variant, data, onClick, title) => {
  const b = M3.button({ label, variant, size: 32, onClick });
  Object.assign(b.dataset, data);
  if (title) b.title = title;
  return b;
};
const cardActs = (...buttons) => h('div', { class: 'ap-buttons flex shrink-0 flex-wrap items-center gap-2' }, buttons);
const cardInput = (placeholder) => h('textarea', { class: 'ap-input', id: 'card-text', rows: 2, placeholder });
const cardBack = (mode) => cardAct('Back', 'text', {}, mode(null), 'Back to the choices');
const CARD_STEPS = {
  choose: (c, mode) => cardActs(
    cardAct('Reject', 'text', { step: 'reject' }, mode('reject')), cardAct('Change', 'tonal', { step: 'change' }, mode('change')),
    cardAct('Approve', 'filled', { step: 'approve' }, () => (c.confirm ? mode('confirm')() : answerCard(c, 'approve')))),
  waiver: (c, mode) => cardActs(cardAct('Reject', 'text', { step: 'reject' }, mode('reject')), cardAct('Approve', 'filled', { step: 'approve' }, () => answerCard(c, 'approve'))),
  confirm: (c, mode) => [h('div', { class: 'ap-confirm', text: CONFIRM[c.kind](c.exact) }),
    cardActs(cardBack(mode), cardAct('Confirm', 'filled', { answer: 'approve' }, () => answerCard(c, 'approve')))],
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
  const box = $('#card'), all = waitingCards().filter((c) => askedHere(c.by)), other = chatPerms().length || !all.length ? otherDock() : null, c = other ? null : all[0];
  box.hidden = !(c || other) || !chatShown();
  const key = c ? `${c.id}.${c.version}.${c.hash}` : other && JSON.stringify(other[0]);
  if (S.cardKey !== key) Object.assign(S, { cardKey: key, cardSince: Date.now(), cardMode: null });
  if (other) keyed(box, other[0], other[1]);
  if (!c) return;
  keyed(box, [c, S.cardMode, all.length, CR.words, S.st.permissions?.[c.kind]], () => {
    if (c.kind === 'lint-rule' && !c.invalid) return rulePinned(c);
    const card = dock({ kind: 'Approval', title: c.title, meta: h('span', { class: 'right', text: `card ${c.id} · version ${c.version} · ${c.scope}${all.length > 1 ? ` · ${all.length - 1} more after this` : ''}` }),
      body: h('div', { class: 'ap-body' }, cardBody(c)), folded: S.cardFolded === key,
      actions: [!c.invalid && h('div', { class: 'flex w-full flex-col items-end gap-2' }, CARD_STEPS[S.cardMode || (c.kind === 'waiver' ? 'waiver' : 'choose')](c, cardModeTo))] });
    card.querySelector('[aria-expanded]').addEventListener('click', () => { S.cardFolded = S.cardFolded === key ? null : key; });
    if (S.foldMeasured !== key) {
      requestAnimationFrame(() => {
        S.foldMeasured = key;
        if (card.isConnected && card.offsetHeight > innerHeight * 0.5) { S.cardFolded = key; card.setFolded(true); }
      });
    }
    return card;
  });
}

async function answerCard(c, choice) {
  if (Date.now() - S.cardSince < SETTLE_MS) return;
  const text = $('#card-text')?.value || '';
  const r = await api.call('card_answer', { id: c.id, version: c.version, hash: c.hash, choice, text });
  say(r);
  if (r.ok) { S.cardMode = null; await refreshState(true); }
}
