'use strict';

const LONG = { lines: 12, letters: 900, files: 8 };
function shortFirst(el, text) {
  if (text.split('\n').length <= LONG.lines && text.length <= LONG.letters) return el;
  return [el, M3.cutShort(el)];
}
const messageShown = (label, text) => [h('span', { class: 'label', text: label }), shortFirst(h('pre', { text }), text)];
const markdownShown = (label, text) => [h('span', { class: 'label', text: label }), shortFirst(h('div', { class: 'md min-w-0 wrap-anywhere', 'data-description': '' }, md(text)), text)];

// git names a moved file "api/{old => new}/a.py" or "old.py => new.py".
function movedNames(name) {
  const [, head, was, is, tail] = /^(.*)\{(.*) => (.*)\}(.*)$/.exec(name) || [], tidy = (path) => path.replace('//', '/');
  if (is !== undefined) return { path: tidy(head + is + tail), from: tidy(head + was + tail) };
  const [from, path] = name.split(' => ');
  return path ? { path, from } : { path: name };
}

const TWO_PANES = 720;
function diffBesideChat(diff) {
  const chat = Layout.groupOf(S.layout, CHAT_TAB.key);
  if (chat) setLayout({ ...S.layout, focus: chat.id });
  showDiff(diff, $('#groups').clientWidth < TWO_PANES ? FROM_SIDE : {});
}

function filesChanged({ repo, tree, parent, files }, commit) {
  const sum = (key) => files.reduce((total, f) => total + (Number(f[key]) || 0), 0);
  const lines = (add, del) => h('span', { class: 'flex shrink-0 gap-2 tabular-nums' }, h('span', { class: 'plus', text: `+${add}` }), h('span', { class: 'minus', text: `−${del}` }));
  const canOpen = !!commit || parent !== undefined;
  const open = (id) => diffBesideChat({ repo, letter: 'M', ...movedNames(id), ...(commit ? { commit } : { commit: tree, parent }) });
  const ends = (f) => h('span', { class: 'flex shrink-0 items-center gap-3' }, lines(f.add, f.del), canOpen && h('span', { class: 'text-primary', text: 'See diff' }));
  const listed = (some) => M3.list({ label: 'Files in this commit', items: some.map((f) => ({ id: f.path, label: f.path, title: f.path, icon: 'difference', trailing: ends(f) })), onSelect: canOpen ? open : null });
  const box = h('div', { 'data-commit-files': '' }, listed(files.slice(0, LONG.files)));
  const more = files.length > LONG.files && M3.button({ label: `Show all ${files.length} files`, variant: 'text', size: 32, onClick: () => { box.replaceChildren(listed(files)); more.remove(); } });
  if (more) more.classList.add('self-start');
  return [h('div', { class: 'flex items-center gap-3' }, h('span', { class: 'label', text: plural(files.length, 'file') }), lines(sum('add'), sum('del'))), box, more];
}

function commitsSent({ commit, remote, unpushed }) {
  const { count = 0, commits = [] } = unpushed || {}, own = commits.find((c) => c.commit === commit), older = commits.filter((c) => c !== own), more = count - commits.length;
  const row = (c) => h('li', { class: 'wrap-anywhere', title: c.message }, `${c.message.split('\n')[0]} `, h('span', { class: 'text-on-surface-variant', text: c.commit.slice(0, 7) }));
  const list = h('ul', { class: 'm-0 pl-5', 'data-commits-sent': '' }, h('li', { text: 'The commit above' }));
  if (commit) list.replaceChildren(own ? row(own) : h('li', { text: `${commit.slice(0, 7)}${unpushed ? `, which ${remote} already has` : ''}` }));
  return [h('span', { class: 'label', text: 'What goes out' }), list,
    older.length > 0 && warnBanner(`${plural(older.length + more, 'older commit')} that ${remote} does not have yet ${older.length + more > 1 ? 'go' : 'goes'} out too:`),
    older.length > 0 && h('ul', { class: 'm-0 pl-5', 'data-older-commits': '' }, older.map(row), more > 0 && h('li', { text: `and ${more} more` }))];
}

const GIT_SHOWN = {
  commit: (e, made) => [kv('Repository', e.repo), kv('Branch', e.branch), messageShown('Commit message', e.message), filesChanged(e, made?.[e.repo])],
  push: (e) => [kv('Repository', e.repo), kv('Push', `${e.branch} → ${e.remote}/${e.branch}`), commitsSent(e)],
  'pull-request': (e) => [kv('Repository', e.repo), kv('Title', e.title), kv('Branches', `${e.head} → ${e.base}`), kv('Opened as', e.draft ? 'a draft' : 'ready for review'), markdownShown('Description', e.body)],
  'pull-request-edit': (e) => [kv('Repository', e.repo), kv('Pull request', `#${e.number}`), kv('New title', e.title), markdownShown('New description', e.body)],
};

const STEP_NAMES = { commit: 'Commit', push: 'Push', 'pull-request': 'Open the pull request', 'pull-request-edit': 'Change the pull request' };
const stepsPicked = (c) => c.exact.steps.map((s) => s.kind).filter((kind) => S.cardOn.has(kind));
const waitsFor = (c, kind) => (S.cardOn.has(c.needs?.[kind]) ? null : c.needs?.[kind]);
const timesDone = (c, s) => s.repositories.filter((e) => c.steps_done?.some(([kind, repo]) => kind === s.kind && repo === e.repo)).length;
const stepsSaid = (c) => c.exact.steps.filter((s) => timesDone(c, s) === s.repositories.length).map((s) => STEP_NAMES[s.kind]).join(', ');

function stepNote(c, s, live) {
  const before = waitsFor(c, s.kind);
  if (live) return before ? `Turn on ${STEP_NAMES[before]} first` : '';
  if (!c.on) return '';
  const n = timesDone(c, s), of = s.repositories.length;
  return !c.on.includes(s.kind) ? 'Left out' : n === of ? 'Done' : n ? `Done in ${n} of ${of} repositories` : 'Not done yet';
}

function pickStep(c, kind, on) {
  S.cardOn[on ? 'add' : 'delete'](kind);
  for (const s of c.exact.steps) if (waitsFor(c, s.kind)) S.cardOn.delete(s.kind);
}

const STEP_SUMS = {
  commit: (e, name) => `${name}: ${plural(e.files.length, 'file')} on ${e.branch}`,
  push: (e, name) => `${name} to ${e.remote}/${e.branch}`,
  'pull-request': (e, name) => `${name}: ${e.head} into ${e.base}`,
  'pull-request-edit': (e, name) => `${name} #${e.number}`,
};

function stepsBlock(c, live) {
  const sections = c.exact.steps.map((s, i) => {
    const note = h('span', { class: 'shrink-0 text-body-medium text-on-surface-variant', role: 'status' }), body = s.repositories.map((e) => askLine(null, GIT_SHOWN[s.kind](e, c.commits_made)));
    const toggle = live && M3.switchControl({ selected: S.cardOn.has(s.kind), label: `${STEP_NAMES[s.kind]}: yes or no`, onChange: (on) => { pickStep(c, s.kind, on); paint(); paintApprove(c, $('#card')); } });
    const el = M3.foldCard({ title: `${i + 1}. ${STEP_NAMES[s.kind]}`, count: s.repositories.map((e) => STEP_SUMS[s.kind](e, e.repo.split(/[\\/]/).pop())).join(', '), badges: [note], action: toggle, open: !!live, children: body });
    el.dataset.cardStep = s.kind;
    return { s, el, note, toggle };
  });
  function paint() {
    for (const { s, note, toggle } of sections) {
      note.textContent = stepNote(c, s, live);
      if (!live) continue;
      toggle.set(S.cardOn.has(s.kind));
      toggle.disabled = !!waitsFor(c, s.kind);
    }
  }
  paint();
  return sections.map(({ el }) => el);
}

const gitCard = (c) => !!c.exact && (!!c.exact.steps || c.kind in GIT_SHOWN);
function keepActionsInView(card) {
  card.dataset.gitCard = '';
  card.lastChild.classList.add('sticky', 'bottom-0', 'z-10', '-mb-4', 'bg-inherit', 'pb-4', 'pt-2');
}
function paintApprove(c, card) {
  const approve = card.querySelector('[data-step="approve"]');
  if (!approve || !c.exact?.steps) return;
  approve.disabled = !stepsPicked(c).length;
  card.querySelector('[data-nothing-on]').hidden = !approve.disabled;
}
