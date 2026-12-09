'use strict';

const kv = (k, v) => h('div', { class: 'kv' }, h('span', { class: 'k', text: k }), h('span', { text: String(v ?? '') }));
const boxed = (label, text) => [h('span', { class: 'label', text: label }), h('pre', { text: String(text ?? '') })];

function filesTable(files) {
  const row = (f) => h('tr', {}, h('td', { text: f.path }), h('td', { class: 'plus', text: `+${f.add}` }), h('td', { class: 'minus', text: `−${f.del}` }));
  const body = h('tbody', {}, files.slice(0, 8).map(row));
  const more = files.length > 8 && M3.button({ label: `and ${files.length - 8} more files`, variant: 'text', onClick: () => { body.replaceChildren(...files.map(row)); more.remove(); } });
  return [h('div', { class: 'table-scroll md' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', { text: plural(files.length, 'file') }), h('th', { text: 'added' }), h('th', { text: 'removed' }))), body)), more];
}

const NONE = (v) => v == null || v === '' || v === 'none' || (Array.isArray(v) && (!v.length || (v.length === 1 && v[0] === 'none')));
const cell = (x) => (Array.isArray(x) && x.every((v) => v == null || typeof v !== 'object') ? x.join(', ')
  : x != null && typeof x === 'object' ? JSON.stringify(x) : String(x ?? ''));
function grid(cols, rows) {
  const named = cols.map(([k]) => k), all = [...cols, ...[...new Set(rows.flatMap((r) => Object.keys(r)))].filter((k) => !named.includes(k)).map((k) => [k, k])];
  return h('div', { class: 'table-scroll md' }, h('table', {}, h('thead', {}, h('tr', {}, all.map(([, name]) => h('th', { text: name })))),
    h('tbody', {}, rows.map((r) => h('tr', {}, all.map(([k]) => h('td', { text: cell(r[k]) })))))));
}
function field(label, v, cols = []) {
  if (NONE(v)) return kv(label, 'none');
  if (typeof v !== 'object') return kv(label, v);
  const body = !Array.isArray(v) ? Object.entries(v).map(([k, x]) => kv(k, cell(x)))
    : v.every((x) => x == null || typeof x !== 'object') ? h('ul', {}, v.map((l) => h('li', { text: cell(l) }))) : grid(cols, v.filter((x) => x && typeof x === 'object'));
  return h('div', { class: 'ap-field' }, h('span', { class: 'section-label', text: label }), body);
}
const stepId = (s, n) => String(s?.step ?? n);
const STEP_STATES = { approved: 'approved', rejected: 'rejected', waiting: 'waiting' };
function stepsTable(steps, states) {
  return h('div', { class: 'table-scroll md' }, h('table', {},
    h('thead', {}, h('tr', {}, h('th', { text: 'Step' }), h('th', { text: 'What' }), h('th', { text: 'How' }), states ? h('th', { text: 'Your answer' }) : null)),
    h('tbody', {}, steps.map((s, n) => h('tr', { 'data-step-id': stepId(s, n + 1) }, h('td', { text: stepId(s, n + 1) }), h('td', { text: s.what }), h('td', { text: s.how }),
      states ? h('td', { class: `ap-state st-${states[stepId(s, n + 1)] || 'waiting'}`, text: STEP_STATES[states[stepId(s, n + 1)]] || 'waiting' }) : null)))));
}

function exactBlock(c) {
  const e = c.exact || {};
  if (c.kind === 'approach') {
    return [kv('Plan', `version ${e.plan_version}, point ${e.point}, rows ${(e.rows || []).join(', ')}`),
      h('div', { class: 'ap-field' }, h('span', { class: 'section-label', text: 'Steps: what is done and how' }),
        stepsTable(e.steps || [], c.state !== 'waiting' && c.step_states ? c.step_states : null)),
      field('Files touched', e.files, [['repo', 'Repository'], ['path', 'File'], ['change', 'Change'], ['why', 'Why'], ['step', 'Step']]),
      field('Tools and commands', e.commands, [['cmd', 'Command'], ['where', 'Where'], ['effect', 'Effect'], ['count', 'Times'], ['ids_saved_to', 'Ids saved to']]),
      field('Systems', e.systems, [['name', 'System'], ['shared_with', 'Shared with'], ['access', 'Access']]),
      field('Constants', e.constants, [['name', 'Name'], ['old', 'Now'], ['new', 'After']]),
      field('Data changed', e.data_changed), field('Data deleted', e.data_deleted), kv('Test data', e.test_data || 'keep'),
      field('Undo', e.undo), field('How the code is confirmed', e.check, [['case', 'Case'], ['input', 'Input'], ['expected', 'Expected']]),
      kv('Effort', e.effort), kv('Blast radius', e.blast_radius), kv('Untouched', e.untouched)];
  }
  if (c.kind === 'deviation') {
    const items = Array.isArray(e.items) ? e.items : [], broken = items.filter((x) => x?.kind === 'rule'), rest = items.filter((x) => x?.kind !== 'rule');
    return [rest.length || !broken.length ? field('What differs from the approved approach', Array.isArray(e.items) ? rest : e.items,
      [['kind', 'Kind'], ['what', 'What'], ['evidence', 'Evidence'], ['approach_row', 'Approach row']]) : null, broken.map((x) => ruleItem(x, 'Breaks'))];
  }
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
const ruleItem = (x, head) => h('div', { class: 'ap-field ap-rule' }, h('span', { class: 'section-label', text: `${head} ${ruleName(x.rule)}` }),
  x.what ? kv('What', x.what) : null,
  x.path ? kv('File', `${x.path}${x.lines ? (x.lines[0] === x.lines[1] ? `, line ${x.lines[0]}` : `, lines ${x.lines[0]} to ${x.lines[1]}`) : ''}${x.repo ? ` in ${x.repo}` : ''}`) : null,
  x.text ? boxed('The lines, exactly', x.text) : null, x.evidence ? kv('Evidence', x.evidence) : null);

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
    : `${ref} · ${state === 'replaced' ? `Replaced by version ${Math.max(...versions.map((x) => x.version))}` : words}` + (c?.answered_at ? ` ${hm(c.answered_at)}` : '')
      + (c?.kind === 'deviation' && state === 'rejected' ? ' · the builder is asked to put back the files listed' : '');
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
  head.children[2].textContent = p ? `The ${p.role} asks to use ${p.tool}` : 'A permission request';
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

const DOCK = { stamp: null, asks: [], check: null, pub: null, cases: [], scope: true, lint: {}, more: false, pubDone: false };
const stepNow = () => String(S.st?.stages?.[S.st?.stage] ?? '').toLowerCase();
const tried = async (cmd, args = {}) => { const r = await api.call(cmd, args); return r && !r.error && r.ok !== false ? r : null; };
const quoteInChat = (text) => { REPLY.quote = { text, at: null }; paintStrip(); msg.focus(); };
const sendLine = (line) => api.call('send', { line, files: [], role: null, plan_version: null });

function loadDock() {
  if (!S.st || DOCK.stamp === S.st.stamp) return;
  DOCK.stamp = S.st.stamp;
  const step = stepNow();
  if (step !== 'publish') DOCK.pubDone = false;
  Promise.all([tried('ask_cards'), step === 'implement' && tried('build_check'), step === 'publish' && !DOCK.pubDone && tried('publish_card'), step === 'test' && tried('progress_list')])
    .then(([a, b, p, t]) => {
      Object.assign(DOCK, { asks: (a?.cards || []).filter((c) => c.answer == null && !c.problem && Array.isArray(c.options)), check: b?.check || null, pub: p?.repos ? p : null,
        cases: (t?.items || []).filter((r) => r.kind === 'case' && r.evidence?.length) });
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
  return dock({ kind: 'Permission', title: `The ${p.role} asks to use ${p.tool}`, meta: p.description || null,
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
      h('div', { class: 'flex flex-wrap items-center gap-2' }, chipRow(q.options, (n) => { picks[i] = n; send.disabled = picks.includes(null); }, q.changes || []),
        M3.button({ label: 'Comment', variant: 'text', size: 28, onClick: () => quoteInChat(q.title) })))),
    actions: [send] });
}

const failedCommands = (ck) => ck.repos.flatMap((r) => r.commands.filter((c) => !c.passed).map((c) => ({ ...c, folder: r.folder })));
function buildDock(ck) {
  const failed = failedCommands(ck);
  if (failed.length) {
    return dock({ kind: 'Build check', title: 'Build failed', meta: M3.statusBadge({ role: 'fail', label: 'failed', icon: null, small: true }),
      body: failed.map((c) => askLine(`${c.folder} · ${c.command}`, h('pre', { class: 'm-0 whitespace-pre-wrap break-all font-mono text-code text-on-surface-variant', text: (c.output || c.new || []).slice(-6).join('\n') }))),
      actions: [M3.button({ label: 'Back to Implement', size: 32, onClick: async () => { say(await api.call('step_back', { to: 'implement', why: `The build check failed: ${failed.map((c) => c.command).join(', ')}` })); reloadDock(); } })] });
  }
  const found = ck.repos.flatMap((r) => [...r.lint_new, ...r.commands.flatMap((c) => c.new || [])].map((k) => ({ key: `${r.folder} ${k}`, k, folder: r.folder })));
  const marks = DOCK.lint[ck.at] ||= {}, list = h('div', { class: 'flex flex-col' });
  const row = (f) => {
    const [rule, path, ...text] = f.k.split(' '), state = marks[f.key];
    const set = (s) => { if (s) marks[f.key] = s; else delete marks[f.key]; paint(); };
    return h('div', { class: 'group flex min-h-9 items-center gap-2 border-0 border-t border-solid border-outline-variant py-1 first:border-t-0' },
      h('span', { class: 'shrink-0 font-mono text-code text-primary', text: path || f.folder }),
      h('span', { class: 'min-w-0 flex-1 text-body-medium text-on-surface' }, text.join(' ') || f.k, ' ', h('span', { class: 'text-label-medium text-on-surface-variant', text: rule })),
      state ? [M3.statusBadge({ role: state === 'fix' ? 'info' : 'neutral', label: state === 'fix' ? 'sent to Implement' : 'left', icon: null, small: true }),
        state === 'leave' && M3.button({ label: 'Undo', variant: 'text', size: 28, onClick: () => set(null) })]
        : [M3.button({ label: 'Leave it', variant: 'text', size: 28, onClick: () => set('leave') }),
          M3.button({ label: 'Fix it', variant: 'tonal', size: 28, onClick: async () => { set('fix'); say(await sendLine(`Build check: fix ${f.k} in ${f.folder}`)); } })]);
  };
  const paint = () => list.replaceChildren(...(DOCK.more ? found : found.slice(0, 3)).map(row),
    !DOCK.more && found.length > 3 ? M3.button({ label: `${found.length - 3} more`, variant: 'text', size: 28, onClick: () => { DOCK.more = true; paint(); } }) : null);
  paint();
  return dock({ kind: 'Build check', title: 'New since the task started', meta: M3.statusBadge({ role: 'warn', label: `${found.length} new`, icon: null, small: true }), body: list,
    actions: [M3.button({ label: 'Go to test cases', size: 32, onClick: async () => { say(await api.call('step_start', { step: 'test' })); reloadDock(); } })] });
}

function publishDock(pub) {
  const yes = pub.needs_yes && M3.textField({ placeholder: 'Type "yes" to publish anyway', onInput: () => ready() });
  const typedYes = () => !yes || yes.input.value.trim().toLowerCase() === 'yes';
  const ticks = pub.repos.map(() => ({ commit: false, push: false, pull_request: false })), boxes = [];
  const go = M3.button({ label: 'Publish', size: 32, disabled: true, onClick: run });
  const ready = () => { go.disabled = !(ticks.some((t) => t.commit || t.push || t.pull_request) && typedYes()); };
  const box = (i, k, blocked) => {
    const el = M3.checkbox({ label: `${capital(k.replace('_', ' '))}: ${pub.repos[i].name}`, disabled: !!blocked, onChange: (on) => {
      ticks[i][k] = on;
      const other = boxes[i][k === 'pull_request' ? 'push' : k === 'push' && !on ? 'pull_request' : null];
      if (other && !other.disabled && (other.getAttribute('aria-checked') === 'true') !== on) other.click();
      ready();
    } });
    (boxes[i] ||= {})[k] = el;
    return h('td', { class: 'text-center' }, blocked ? M3.tooltip(el, blocked) : el);
  };
  async function run() {
    go.disabled = true;
    const r = await api.call('publish_run', { choices: { yes: yes ? yes.input.value : '', repos: pub.repos.map((p, i) => ({ repo: p.repo, message: p.message, title: p.title, body: p.body, ...ticks[i] })) } });
    say(r);
    if (r.did) DOCK.pubDone = true;
    reloadDock();
  }
  return dock({ kind: 'Publish', title: 'Publish', meta: 'done by the app',
    body: [h('table', { class: 'w-full border-collapse text-body-medium text-on-surface' },
      h('thead', {}, h('tr', { class: 'text-left text-label-medium text-on-surface-variant' }, ['Repository', 'Commit', 'Push', 'Pull request'].map((w, i) => h('th', { class: i ? 'text-center font-medium' : 'font-medium', text: w })))),
      h('tbody', {}, pub.repos.map((p, i) => h('tr', {},
        h('td', {}, h('span', { class: 'text-label-large-emphasized', text: p.name }), ' ', h('span', { class: 'text-body-small text-on-surface-variant', text: p.message ? `"${p.message}"` : '' })),
        box(i, 'commit', !p.changed && 'Nothing to commit'), box(i, 'push', p.push_blocked?.[0]), box(i, 'pull_request', p.push_blocked?.[0]))))),
    pub.not_done?.length > 0 && h('div', { class: 'mt-2 flex flex-col gap-1 border-0 border-t border-solid border-outline-variant pt-2' },
      pub.not_done.map((l) => h('div', { class: 'flex items-center gap-2' }, M3.statusBadge({ role: 'warn', label: 'Not done', icon: null, small: true }), h('span', { text: l }))))],
    actions: [yes, go] });
}

function testDock(cases) {
  const picked = new Set();
  const go = M3.button({ label: 'Try the ticked cases', size: 32, disabled: true, onClick: async () => { say(await sendLine(`Test: try these cases again: ${[...picked].join(', ')}`)); } });
  const ev = cases.flatMap((c) => c.evidence).find((e) => e.input || e.output);
  return dock({ kind: 'Test', title: 'Try the cases you choose', meta: `${cases.filter((c) => c.state === 'done').length} passed`,
    body: [ev && h('div', { class: 'flex gap-2.5' }, [ev.input, ev.output].filter(Boolean).map((t) => h('div', { class: 'flex-1 rounded-medium bg-surface-container-lowest px-2.5 py-2 font-mono text-code text-on-surface-variant', text: String(t) }))),
      cases.map((c) => h('label', { class: 'flex items-center gap-2 text-body-medium text-on-surface' },
        M3.checkbox({ label: c.title || c.what || c.id, onChange: (on) => { if (on) picked.add(c.id); else picked.delete(c.id); go.disabled = !picked.size; } }), c.title || c.what || c.id))],
    actions: [M3.button({ label: 'Skip, go to Review', variant: 'tonal', size: 32, onClick: async () => { say(await api.call('step_start', { step: 'review' })); reloadDock(); } }), go] });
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

const askedHere = (by) => chatOf({ from: String(by || '').replace(/^agent:/, '') }) === S.chatWith;
const chatPerms = () => waitingPerms().filter((p) => askedHere(p.role));
function otherDock() {
  const asks = DOCK.asks.filter((c) => askedHere(c.by));
  const p = chatPerms()[0], lf = asks.find((c) => c.kind === 'lint'), pb = asks.find((c) => c.kind === 'push_back'), qs = asks.filter((c) => !['push_back', 'lint'].includes(c.kind)), step = S.chatWith === 'sloth' && stepNow();
  if (p) return [['perm', p.id, DOCK.scope], () => permDock(p)];
  if (lf) return [['lint', lf.id], () => lintDock(lf)];
  if (pb) return [['ask', pb.id], () => pushBackDock(pb)];
  if (qs.length) return [['asks', qs.map((q) => q.id)], () => questionsDock(qs)];
  if (step === 'implement' && DOCK.check?.repos && !DOCK.check.passed) return [['check', DOCK.check.at, DOCK.more], () => buildDock(DOCK.check)];
  if (step === 'publish' && DOCK.pub && !DOCK.pubDone) return [['pub', DOCK.pub], () => publishDock(DOCK.pub)];
  if (step === 'test' && DOCK.cases.length) return [['test', DOCK.cases], () => testDock(DOCK.cases)];
  return null;
}

window.addChatItemType('glance', (it) => {
  const el = h('div', { class: 'item glance flex items-start gap-2.5 rounded-large bg-surface-container-lowest px-3 py-2 text-body-small text-on-surface-variant', hidden: true });
  const show = (g) => {
    const { file, ...fields } = g;
    const lines = Object.entries(fields).filter(([, v]) => [v].flat().length);
    if (!lines.length) return;
    el.replaceChildren(M3.icon('summarize', { size: 18, cls: 'text-primary' }), h('div', { class: 'flex flex-wrap items-center gap-x-2 gap-y-1' },
      lines.map(([k, v]) => [M3.statusBadge({ role: /not/i.test(k) ? 'warn' : /next/i.test(k) ? 'neutral' : 'success', label: k, icon: null, small: true }), h('span', { text: [v].flat().join(' ') })]),
      file && M3.button({ label: 'Open the full file', variant: 'text', size: 28, onClick: () => api.open(file) })));
    el.hidden = false;
  };
  if (it.glance) show(it.glance);
  else tried('step_glance').then((r) => { try { if (r) show(JSON.parse(r.text)); } catch { el.hidden = true; } });
  return { el };
});

const KIND_WORDS = { 'secret-use': 'use of saved secrets', implement: 'start of work on a plan', commit: 'commit', push: 'push', 'pull-request': 'pull request', 'pull-request-edit': 'pull request change' };

const MODE_LEVELS = [
  { id: 'hands', words: 'Hands on', chip: 'HANDS-ON', about: 'Asks you for everything, every time.' },
  { id: 'moderate', words: 'Moderate', chip: 'MODERATE', about: 'Approves plan and commits; asks before sending out', risky: true },
  { id: 'vibe', words: 'Vibe frenzy', chip: 'VIBE FRENZY', about: 'Approves plan and commits; asks once per kind', risky: true }];
const modeLevel = () => MODE_LEVELS.find((l) => l.id === S.mode.level) || MODE_LEVELS[0];

const paintMode = () => Statusbar.paintBar();

async function setMode(level, agreed) {
  const r = await api.mode.set(level, agreed);
  S.mode = { vibe: r.vibe, level: r.level, agreed_at: r.agreed_at, always: r.always };
  say(r);
  toggleMode(false);
  paintMode();
  if (S.st) paintCard();
}

function toggleMode(show) {
  const box = $('#mode');
  box.hidden = !(show ?? box.hidden);
  if (box.hidden) return box.replaceChildren();
  let pick = modeLevel();
  const panel = h('div', { id: 'mode-box', class: M3.DIALOG_PANEL, role: 'dialog', 'aria-modal': 'true', 'aria-label': 'How much the team does by itself', tabindex: '-1' });
  box.replaceChildren(panel);
  const paintBox = () => {
    const now = pick === modeLevel();
    const use = withId(M3.button({ label: pick.risky ? `I accept: use ${pick.words}` : `Use ${pick.words}`, size: 32, disabled: now, onClick: () => setMode(pick.id, true) }), null, { 'data-mode': pick.id });
    panel.replaceChildren(
      M3.dialogHeader({ icon: 'tune', headline: 'How much the team does by itself' }),
      h('div', { class: 'mode-levels flex flex-col rounded-large bg-surface-container py-1', role: 'radiogroup', 'aria-label': 'How much the team does by itself' }, MODE_LEVELS.map((l) => h('label', { class: 'mode-level state-layer flex min-h-10 cursor-pointer items-center gap-3 px-4 text-body-large text-on-surface' },
        h('input', { type: 'radio', name: 'mode-level', value: l.id, checked: pick === l, class: 'm-0 size-4 accent-primary', onchange: () => { pick = l; paintBox(); } }), h('span', { text: l.words })))),
      h('p', { class: 'mode-about m-0 text-body-medium text-on-surface-variant', 'aria-live': 'polite', text: pick.about }),
      h('div', { class: 'ap-buttons mt-2 flex justify-end gap-2' }, withId(M3.button({ label: 'Cancel', variant: 'text', size: 32, onClick: () => toggleMode(false) }), null, { 'data-mode': 'cancel' }),
        M3.tooltip(use, now ? `${pick.words} is the mode now: pick another level to switch` : null)));
    panel.querySelector('input:checked').focus();
  };
  paintBox();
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
  choose: (c, mode, mayAlways) => cardActs(
    cardAct('Reject', 'text', { step: 'reject' }, mode('reject')), cardAct('Change', 'tonal', { step: 'change' }, mode('change')),
    c.kind === 'approach' && cardAct('Answer each step', 'outlined', { step: 'steps' }, mode('steps'), 'Approve or reject the steps one by one'),
    mayAlways && cardAct('Approve always', 'tonal', { step: 'always' }, mode('always'), 'Vibe frenzy: approve this, and later cards of this kind without asking'),
    cardAct(mayAlways ? 'Approve this once' : 'Approve', 'filled', { step: 'approve' }, () => (c.confirm ? mode('confirm')() : answerCard(c, 'approve')))),
  waiver: (c, mode) => cardActs(cardAct('Reject', 'text', { step: 'reject' }, mode('reject')), cardAct('Approve', 'filled', { step: 'approve' }, () => answerCard(c, 'approve'))),
  always: (c, mode) => [h('div', { class: 'ap-confirm', text: `Approve this one, and every later ${KIND_WORDS[c.kind]} of this task without asking, until the task is restarted or you switch back to hands-on?` }),
    cardActs(cardBack(mode), cardAct('Yes, approve always', 'filled', { answer: 'always' }, () => answerCard(c, 'always')))],
  confirm: (c, mode) => [h('div', { class: 'ap-confirm', text: CONFIRM[c.kind](c.exact) }),
    cardActs(cardBack(mode), cardAct('Confirm', 'filled', { answer: 'approve' }, () => answerCard(c, 'approve')))],
  change: (c, mode) => [cardInput('What should change? Your words go to the coordinator, which must show a new version.'),
    cardActs(cardBack(mode), cardAct('Send the change', 'filled', { answer: 'change' }, () => answerCard(c, 'change')))],
  reject: (c, mode) => [cardInput('Why not? (you can leave this empty)'),
    cardActs(cardBack(mode), cardAct('Reject', 'filled', { answer: 'reject' }, () => answerCard(c, 'reject')))],
};

function deviationPinned(c) {
  const e = c.exact || {}, items = Array.isArray(e.items) ? e.items : [], what = (x) => (x.approach_row && x.approach_row !== 'none' ? `${x.what} (approach: ${x.approach_row})` : x.what);
  return M3.deviationCard({ title: c.title,
    findings: items.filter((x) => x && x.kind !== 'rule').map((x) => ({ kind: String(x.kind ?? '').replace(/^./, (k) => k.toUpperCase()), what: what(x), file: x.evidence || '' })),
    details: [h('div', { class: 'ap-why', text: c.why }), h('div', { class: 'ap-exact' }, Array.isArray(e.items) ? null : field('What differs from the approved approach', e.items),
      items.filter((x) => x?.kind === 'rule').map((x) => ruleItem(x, 'Breaks')))].filter((x) => x?.childNodes.length),
    onAccept: () => answerCard(c, 'approve'), onReject: () => answerCard(c, 'reject') });
}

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
  const covered = S.mode.always.includes(c.kind);
  const mayAlways = !c.invalid && !['approach', 'deviation', 'waiver'].includes(c.kind) && S.st.permissions?.[c.kind] === 'ask' && (covered || S.mode.level === 'vibe');
  if (mayAlways && covered && !S.autoTried[key]) {
    S.autoTried[key] = true;
    api.cardAuto(c.id, c.version, c.hash).then(async (r) => {
      say(r);
      if (r.ok) await refreshState(true);
    });
  }
  keyed(box, [c, S.cardMode, all.length, mayAlways, CR.words], () => {
    if (S.cardMode === 'steps') {
      return [M3.approvalCard({ title: c.title, steps: (c.exact.steps || []).map((s) => s.what), actions: [cardBack(cardModeTo)], onSend: (picked) => answerSteps(c, picked) })];
    }
    if (c.kind === 'deviation' && !c.invalid) return deviationPinned(c);
    if (c.kind === 'lint-rule' && !c.invalid) return rulePinned(c);
    const card = dock({ kind: 'Approval', title: c.title, meta: h('span', { class: 'right', text: `card ${c.id} · version ${c.version} · ${c.scope}${all.length > 1 ? ` · ${all.length - 1} more after this` : ''}` }),
      body: h('div', { class: 'ap-body' }, cardBody(c)), folded: S.cardFolded === key,
      actions: [!c.invalid && h('div', { class: 'flex w-full flex-col items-end gap-2' }, CARD_STEPS[S.cardMode || (c.kind === 'waiver' ? 'waiver' : 'choose')](c, cardModeTo, mayAlways))] });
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

function answerSteps(c, picked) {
  const steps = Object.fromEntries((c.exact.steps || []).map((s, n) => [stepId(s, n + 1), picked[n] === false ? 'reject' : 'approve']));
  return answerCard(c, Object.values(steps).includes('approve') ? 'approve' : 'reject', steps);
}

async function answerCard(c, choice, steps, typed) {
  if (Date.now() - S.cardSince < SETTLE_MS) return;
  const text = typed ?? ($('#card-text')?.value || '');
  const r = choice === 'always' ? await api.cardAlways(c.id, c.version, c.hash) : await api.call('card_answer', { id: c.id, version: c.version, hash: c.hash, choice, text, steps });
  say(r);
  if (r.ok) { S.cardMode = null; await refreshState(true); }
}
