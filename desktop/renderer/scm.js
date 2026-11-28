'use strict';
// The git actions here are the user's own clicks; the sessions still commit and push only through approval cards.

const SC = { repos: null, graphs: {}, open: {}, files: {}, asked: 0, tables: new Set(), message: {} };
const LETTERS = { M: 'Modified', A: 'Added', D: 'Deleted', R: 'Renamed', U: 'Untracked', C: 'Conflict' };
const LETTER_LOOK = { M: 'bg-error-container text-on-error-container', A: 'bg-primary-container text-on-primary-container', U: 'bg-primary-container text-on-primary-container',
  D: 'bg-fail-container text-on-fail-container', R: 'bg-info-container text-on-info-container', C: 'bg-fail-container text-on-fail-container' };
const letterBadge = (letter) => h('span', { class: `scm-letter inline-flex size-4 shrink-0 items-center justify-center rounded-full font-sans text-label-small ${LETTER_LOOK[letter] || 'bg-neutral-container text-on-neutral-container'}`, text: letter });
const scmNote = (text) => h('div', { class: 'px-5 py-1 text-body-small text-on-surface-variant', text });
const GRAPH_ROW = 'state-layer mx-2 flex h-7 shrink-0 cursor-pointer select-none items-center gap-1 rounded-full pr-3 font-sans text-label-large text-on-surface-variant current:bg-primary-container current:text-on-primary-container';

const SCM_PANES = ['repos', 'changes', 'graph'];
async function scmRefresh() {
  const asked = ++SC.asked, r = await api.call('scm');
  if (asked !== SC.asked) return;
  Panes.said(SCM_PANES, r.error);
  SC.repos = r.error ? { error: r.error } : r.repos;
  await Promise.all((SC.repos.error ? [] : SC.repos).map(async (repo) => {
    const g = await api.call('graph', { repo: repo.repo });
    SC.graphs[repo.repo] = g.error ? { error: g.error } : g.commits;
  }));
  if (asked === SC.asked) { paintScm(); paintGraph(); }
}

// Files as VS Code's tree: folders first, then files, a folder with one folder in it shown as one row ("src/lib").
// key: the list they are in; a folder is folded under it ("<key>:<folder>"), as its row's click sets.
// dirActs(files): the buttons a folder's row shows under the pointer, for every file in it.
function scmTree(files, key, depth, fileRow, dirActs) {
  const top = { dirs: {}, files: [] };
  for (const f of files) {
    let at = top;
    for (const d of f.path.split('/').slice(0, -1)) at = at.dirs[d] = at.dirs[d] || { dirs: {}, files: [] };
    at.files.push(f);
  }
  const under = (node) => [...node.files, ...Object.values(node.dirs).flatMap(under)];
  const rows = (node, d, prefix) => [
    ...Object.keys(node.dirs).sort().flatMap((name) => {
      let label = name, sub = node.dirs[name], path = `${prefix}${name}`;
      while (!sub.files.length && Object.keys(sub.dirs).length === 1) { const [only] = Object.keys(sub.dirs); label += `/${only}`; path += `/${only}`; sub = sub.dirs[only]; }
      const fold = `${key}:${path}`, open = !prefs.foldedDirs[fold];
      return [Tree.row(h('div', { class: 'scm-dir-row group/row text-on-surface', role: 'button', tabindex: 0, 'data-fold': fold }, Files.iconFor(label.split('/').pop(), true, open),
        h('span', { class: 'min-w-0 flex-1 truncate', text: label }), dirActs(under(sub))), d, open),
        open && Tree.kids(h('div', {}, rows(sub, d + 1, `${path}/`)), d + 1)];
    }),
    ...node.files.sort((a, b) => a.path.localeCompare(b.path)).map((f) => fileRow(f, d))];
  return rows(top, depth, '');
}

// A repository's file as a path of the task's folder, for Open File; null when the repository is not inside it.
function taskPath(repo, path) {
  const cwd = S.st?.cwd;
  if (!cwd) return null;
  return repo === cwd ? path : repo.startsWith(`${cwd}/`) ? `${repo.slice(cwd.length + 1)}/${path}` : null;
}

const scmShown = (repos) => repos.find((r) => r.repo === prefs.scmRepo) || repos[0];

// A group in Changes, as VS Code's Staged Changes and Changes: a row that folds, the buttons it shows under the
// pointer and its count.
function scmSection(key, title, count, rows, acts) {
  const open = !prefs.foldedDirs[key], kids = open ? rows() : [];
  return [Tree.row(h('div', { class: 'scm-part group/row text-label-large-emphasized text-on-surface', role: 'button', tabindex: 0, 'data-fold': key }, h('span', { class: 'min-w-0 flex-1 truncate', text: title }),
    acts, withId(M3.countBadge({ count, role: 'neutral', label: plural(count, 'file') }), null, { class: 'scm-count' })), 0, open),
  kids.length > 0 && Tree.kids(h('div', {}, kids), 1)];
}

// ---- a file's buttons under the pointer, as VS Code's: Open File, Discard, Stage; Unstage for a staged one --------
const rowActs = (...buttons) => h('span', { class: 'scm-acts hidden shrink-0 group-hover/row:flex group-focus-within/row:flex' }, ...buttons);
const rowAct = (icon, label, onClick) => withId(M3.iconButton({ icon, label, onClick: (e) => { e.stopPropagation(); onClick(); } }), null, { class: 'scm-act' });
const pathsOf = (files) => files.map((f) => f.path);
const stageFiles = (repo, files) => gitDo(repo.repo, 'scm_stage', { paths: pathsOf(files) }, 'Stage');
const unstageFiles = (repo, files) => gitDo(repo.repo, 'scm_unstage', { paths: pathsOf(files) }, 'Unstage');

// Discard asks first, naming the file; an untracked file is deleted, so it says Delete.
function discardAsk(repo, files) {
  const [one] = files, loose = files.filter((f) => f.letter === 'U').length, deletes = files.length === 1 && loose === 1;
  const body = files.length > 1 ? `The changes in ${plural(files.length, 'file')} are lost${loose ? `, and ${plural(loose, 'untracked file')} deleted` : ''}. This can't be undone.`
    : deletes ? `${one.path} is not tracked by git, so it is deleted. This can't be undone.` : `Your changes to ${one.path} are lost. This can't be undone.`;
  const d = scmDialog({ icon: 'warning', hook: 'discard', body,
    headline: files.length > 1 ? `Discard all changes in ${plural(files.length, 'file')}?` : `${deletes ? 'Delete' : 'Discard changes in'} ${one.path.split('/').pop()}?`,
    actions: [cancelButton(() => d), filledButton(deletes ? 'Delete file' : files.length > 1 ? 'Discard all' : 'Discard', () => { d.closeDialog(); gitDo(repo.repo, 'scm_discard', { paths: pathsOf(files) }, 'Discard'); }, { 'data-discard': 'yes' })] });
}
const changesActs = (repo, files) => rowActs(rowAct('undo', 'Discard All Changes', () => discardAsk(repo, files)), rowAct('add', 'Stage All Changes', () => stageFiles(repo, files)));
const stagedActs = (repo, files) => rowActs(rowAct('remove', 'Unstage All Changes', () => unstageFiles(repo, files)));

function repoRow(repo, shown) {
  const sync = repo.ahead + repo.behind > 0;
  return Tree.row(h('div', { class: `scm-repo group/row text-on-surface current:bg-primary-container current:text-on-primary-container${shown ? ' current' : ''}`, role: 'button', tabindex: 0, 'data-pick': repo.repo,
    title: `${repo.repo} · ${repo.branch}${sync ? ` · ${repo.behind} to pull, ${repo.ahead} to push` : ''}` },
  M3.icon('folder', { size: 18 }), h('span', { class: 'scm-repo-name max-w-28 shrink-0 truncate', text: repo.name }),
  h('span', { class: 'scm-repo-path min-w-8 flex-1 truncate text-label-small text-on-surface-variant', text: repo.short }),
  h('span', { class: 'flex min-w-0 shrink items-center gap-1 overflow-hidden' },
    withId(M3.statusBadge({ role: 'info', label: `${repo.branch}${repo.files.length + repo.staged.length ? '*' : ''}`, icon: 'fork_right', small: true }), null, { class: 'scm-branch' }),
    sync && withId(M3.statusBadge({ role: 'neutral', label: [repo.behind && `${repo.behind}↓`, repo.ahead && `${repo.ahead}↑`].filter(Boolean).join(' '), icon: null, small: true }), null, { class: 'scm-sync' })),
  h('span', { class: `scm-more shrink-0 ${shown ? 'flex' : 'hidden group-hover/row:flex group-focus-within/row:flex'}` },
    withId(M3.iconButton({ icon: 'more_horiz', label: 'More Actions…' }), null, { 'data-repo-menu': repo.repo }))), 0);
}

function commitBox(repo) {
  const message = h('textarea', { id: 'scm-message', rows: 2, spellcheck: 'false', 'aria-label': 'Commit message', placeholder: `Message (Ctrl+Enter to commit on ${repo.branch})`,
    class: 'box-border w-full resize-y rounded-small border-0 bg-surface-container-highest px-3 py-2 font-sans text-body-medium text-on-surface outline-primary focus:outline-2',
    oninput: (e) => { SC.message[repo.repo] = e.target.value; },
    onkeydown: (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); commitShown(repo); } } });
  message.value = SC.message[repo.repo] || '';
  // M3's split button: Commit, and beside it the menu of what else a commit can do
  const commitAnd = (e) => M3.menu({ label: 'Commit actions', items: [
    { label: 'Commit & Push', icon: 'upload', onClick: async () => { if ((await commitShown(repo)).ok) gitDo(repo.repo, 'scm_push', {}, 'Push'); } },
  ] }).open(e.currentTarget);
  return h('div', { class: 'flex flex-col gap-2 px-5 py-2' }, message, h('div', { class: 'flex gap-0.5' },
    withId(M3.button({ label: 'Commit', icon: 'check', variant: 'filled', onClick: () => commitShown(repo) }), 'scm-commit-button', { class: 'flex-1 justify-center rounded-r-extra-small' }),
    withId(M3.iconButton({ icon: 'arrow_drop_down', label: 'Commit actions', variant: 'filled', onClick: commitAnd }), 'scm-commit-more', { class: 'rounded-l-extra-small', 'aria-haspopup': 'menu' })));
}
async function commitShown(repo) {
  const r = await gitDo(repo.repo, 'scm_commit', { message: SC.message[repo.repo] || '' }, 'Commit');
  if (r.ok) SC.message[repo.repo] = '';
  return r;
}

// ---- git actions on a repository, from the "..." menu on its row ---------------------------------------------------
const repoOf = (path) => (Array.isArray(SC.repos) ? SC.repos : []).find((r) => r.repo === path);
const gitWords = (said) => h('pre', { class: 'scm-said m-0 max-h-60 overflow-auto whitespace-pre-wrap rounded-small bg-surface-container-highest p-3 font-mono text-code text-on-surface-variant', text: said });
const dialogText = (text) => h('p', { class: 'm-0 text-body-medium text-on-surface', text });
const filledButton = (label, onClick, attrs) => withId(M3.button({ label, onClick }), null, attrs);
const textButton = (label, onClick, attrs) => withId(M3.button({ label, variant: 'text', onClick }), null, attrs);

function scmDialog({ icon, headline, body, content = [], actions, hook }) {
  const d = M3.dialog({ icon, headline, body, actions, onClose: () => d.remove() });
  d.panel.lastElementChild.before(...content);
  d.panel.dataset.scmDialog = hook;
  d.openDialog();
  return d;
}

async function gitDo(repo, cmd, args, title) {
  status(`${title}…`);
  const r = await api.call(cmd, { repo, ...args });
  say(r);
  if (r.need === 'publish') publish(repo, r);
  else if (r.said) gitFailed(title, r);
  scmRefresh();
  return r;
}

function gitFailed(title, r) {
  const d = scmDialog({ icon: 'error', headline: `${title} did not go through`, hook: 'failed', content: [gitWords(r.said)],
    actions: [filledButton('Close', () => d.closeDialog())] });
}

// git's own words for a branch with no upstream, with Publish: it pushes to the remote picked and tracks it.
function publish(repo, r) {
  let remote = r.remotes.includes('origin') ? 'origin' : r.remotes[0];
  const picker = r.remotes.length > 1 && M3.list({ label: 'Remote', selected: remote, items: r.remotes.map((x) => ({ id: x, label: x, icon: 'cloud' })), onSelect: (id) => { remote = id; } });
  const d = scmDialog({ icon: 'error', headline: 'Push did not go through', hook: 'publish', content: [gitWords(r.said), ...(picker ? [picker] : [])],
    actions: [textButton('Close', () => d.closeDialog()), filledButton(`Publish ${r.branch}`, () => { d.closeDialog(); gitDo(repo, 'scm_push', { remote }, 'Publish'); }, { 'data-publish': 'once' })] });
  return d;
}

// Force push is --force-with-lease; main and master also need the box ticked, the user's second yes.
function forcePush(repo) {
  const branch = repoOf(repo)?.branch || '', guarded = ['main', 'master'].includes(branch);
  const push = filledButton('Force push', () => { d.closeDialog(); gitDo(repo, 'scm_push', { force: true, main_ok: guarded }, 'Force push'); }, { 'data-force': 'push' });
  push.disabled = guarded;
  const sure = guarded ? [h('div', { class: 'text-body-medium text-on-surface' }, labelled(M3.checkbox({ label: `Yes, overwrite ${branch} on the remote`, onChange: (on) => { push.disabled = !on; } }), `Yes, overwrite ${branch} on the remote`, { 'data-force': 'sure' }))] : [];
  const d = scmDialog({ icon: 'warning', headline: `Force push ${branch}?`, hook: 'force', content: sure,
    body: `This overwrites ${branch} on the remote with your copy; commits there that you do not have are lost. If someone pushed since your last fetch, git refuses instead.`,
    actions: [cancelButton(() => d), push] });
}

async function pickBranch(repo, create) {
  const r = await api.call('scm_branches', { repo });
  if (r.error) return say(r);
  const name = withId(textField('New branch name', '', { placeholder: 'New branch name', 'data-new-branch': '' }), null, { class: 'min-w-0 flex-1' });
  const said = h('div', { class: 'flex items-center gap-2 text-body-small text-error empty:hidden', role: 'status', 'data-branch-said': '' });
  const done = (res) => {
    if (res.dirty) said.replaceChildren(res.status, textButton('Stash…', () => { d.closeDialog(); stashes(repo); }, { 'data-branch-stash': '' }));
    else if (res.ok || res.said) d.closeDialog();
    else said.textContent = res.status;
  };
  const make = async () => done(await gitDo(repo, 'scm_checkout', { new: name.value }, 'Create branch'));
  name.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); make(); } });
  const list = M3.list({ label: 'Branches', selected: r.current, onSelect: async (id) => { if (id !== r.current) done(await gitDo(repo, 'scm_checkout', { branch: id }, 'Checkout')); },
    items: r.branches.map((b) => ({ id: b.name, label: b.name, icon: b.remote ? 'cloud' : 'fork_right', title: b.remote ? `${b.name}: checked out as a local branch that tracks it` : b.name })) });
  const d = scmDialog({ headline: create ? 'Create branch' : 'Checkout to…', hook: 'branches', actions: [cancelButton(() => d)],
    content: [h('div', { class: 'flex gap-2' }, name, textButton('Create branch', make, { 'data-branch-make': '' })), said, h('div', { class: 'max-h-72 overflow-auto' }, list)] });
  (create ? name : list.querySelector('[tabindex="0"]'))?.focus();
  return d;
}

function stashes(repo) {
  const message = withId(textField('Stash message (optional)', '', { placeholder: 'Message (optional)', 'data-stash-message': '' }), null, { class: 'min-w-0 flex-1' });
  const box = h('div', { class: 'max-h-72 overflow-auto' });
  let untracked = false;
  const use = async (s, action) => { await gitDo(repo, 'scm_stash_do', { hash: s.hash, action }, `${capital(action)} stash`); paint(); };
  const drop = (s) => {
    const c = scmDialog({ icon: 'delete', headline: `Drop ${s.ref}?`, hook: 'drop', body: `${s.subject}. Its changes are lost.`,
      actions: [cancelButton(() => c), filledButton('Drop', async () => { c.closeDialog(); await use(s, 'drop'); }, { 'data-drop': 'yes' })] });
  };
  const paint = async () => {
    const r = await api.call('scm_stashes', { repo });
    box.replaceChildren(r.error || !r.stashes.length ? dialogText(r.error || 'No stashes.') : M3.list({ label: 'Stashes', items: r.stashes.map((s) => ({ id: s.hash, label: s.subject, title: `${s.ref}: ${s.subject}`, icon: 'inventory_2',
      trailing: h('span', { class: 'flex shrink-0' }, [['apply', 'Apply', 'content_paste_go'], ['pop', 'Pop: apply, then drop', 'unarchive'], ['drop', 'Drop…', 'delete']].map(([action, label, icon]) =>
        withId(M3.iconButton({ icon, label, onClick: () => (action === 'drop' ? drop(s) : use(s, action)) }), null, { 'data-stash-act': action }))) })) }));
  };
  const save = async () => { if ((await gitDo(repo, 'scm_stash', { message: message.value, untracked }, 'Stash')).ok) message.value = ''; paint(); };
  message.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } });
  const d = scmDialog({ headline: 'Stash', hook: 'stash', actions: [textButton('Done', () => d.closeDialog())],
    content: [h('div', { class: 'flex gap-2' }, message, filledButton('Stash', save, { 'data-stash-save': '' })),
      h('div', { class: 'text-body-medium text-on-surface' }, labelled(M3.checkbox({ label: 'Include untracked files', onChange: (on) => { untracked = on; } }), 'Include untracked files', { 'data-stash-untracked': '' })), box] });
  paint();
  message.focus();
}

function repoMenu(repo, anchor) {
  const run = (cmd, args, title) => () => gitDo(repo.repo, cmd, args, title);
  M3.menu({ label: `Git actions on ${repo.name}`, items: [
    { label: 'Pull', icon: 'download', onClick: run('scm_pull', {}, 'Pull') },
    { label: 'Pull (Rebase)', icon: 'download', onClick: run('scm_pull', { how: 'rebase' }, 'Pull') },
    { label: 'Pull (Fast-forward Only)', icon: 'download', onClick: run('scm_pull', { how: 'ff-only' }, 'Pull') },
    { label: 'Push', icon: 'upload', onClick: run('scm_push', {}, 'Push') },
    { label: 'Force Push…', icon: 'upload', onClick: () => forcePush(repo.repo) },
    { label: 'Fetch', icon: 'sync', onClick: run('scm_fetch', {}, 'Fetch') },
    { label: 'Fetch (Prune)', icon: 'sync', onClick: run('scm_fetch', { prune: true }, 'Fetch') },
    { label: 'Fetch From All Remotes', icon: 'sync', onClick: run('scm_fetch', { every: true }, 'Fetch') },
    'divider',
    { label: 'Checkout to…', icon: 'swap_horiz', onClick: () => pickBranch(repo.repo) },
    { label: 'Create Branch…', icon: 'fork_right', onClick: () => pickBranch(repo.repo, true) },
    'divider',
    { label: 'Stash…', icon: 'inventory_2', onClick: () => stashes(repo.repo) },
  ] }).open(anchor);
}

function paintScm() {
  const repos = SC.repos, list = !!prefs.scmList, box = $('#grp-changes');
  const all = Array.isArray(repos) ? repos.reduce((n, r) => n + r.files.length + r.staged.length, 0) : 0;
  railBadge('scm', all && M3.countBadge({ count: all, role: 'info', label: plural(all, 'change') }));
  keyed($('#scm-view'), list, () => M3.icon(list ? 'account_tree' : 'list', { size: 18 }));
  $('#scm-view').title = $('#scm-view').ariaLabel = list ? 'View as Tree' : 'View as List';
  const fileRow = (repo, f, depth, staged) => {
    const name = f.path.split('/').pop(), dir = f.path.slice(0, -name.length - 1), there = f.letter !== 'D' && taskPath(repo.repo, f.path);
    return Tree.row(h('div', { class: `scm-file group/row s-${f.letter} text-on-surface current:bg-primary-container current:text-on-primary-container`, role: 'button', tabindex: 0, 'data-repo': repo.repo, 'data-path': f.path, 'data-letter': f.letter,
      'data-stage': staged ? 'staged' : 'changes', 'data-file': `${repo.repo}\n${f.path}`, title: `${f.path}${f.from ? ` (from ${f.from})` : ''} · ${LETTERS[f.letter] || f.letter}` },
    Files.iconFor(name), h('span', { class: 'scm-name min-w-0 shrink truncate', text: name }), list && dir && h('span', { class: 'scm-dir min-w-0 flex-1 truncate text-label-small text-on-surface-variant', text: dir }),
    h('span', { class: 'ml-auto flex shrink-0 items-center gap-1' },
      rowActs(there && rowAct('description', 'Open File', () => openFile(there)),
        ...(staged ? [rowAct('remove', 'Unstage Changes', () => unstageFiles(repo, [f]))]
          : [rowAct('undo', 'Discard Changes', () => discardAsk(repo, [f])), rowAct('add', 'Stage Changes', () => stageFiles(repo, [f]))])),
      letterBadge(f.letter))), depth);
  };
  const group = (repo, staged, depth) => {
    const files = staged ? repo.staged : repo.files, row = (f, d) => fileRow(repo, f, d, staged);
    return list ? files.map((f) => row(f, depth)) : scmTree(files, staged ? `staged:${repo.repo}` : repo.repo, depth, row, (under) => (staged ? stagedActs : changesActs)(repo, under));
  };
  // with something staged, Changes holds VS Code's two groups, Staged Changes first
  const changes = (repo) => (!repo.staged.length ? group(repo, false, 0) : [
    scmSection('scm:staged', 'Staged Changes', repo.staged.length, () => group(repo, true, 1), stagedActs(repo, repo.staged)),
    repo.files.length > 0 && scmSection('scm:unstaged', 'Changes', repo.files.length, () => group(repo, false, 1), changesActs(repo, repo.files))]);
  const shown = Array.isArray(repos) && repos.length ? scmShown(repos) : null, count = shown && shown.files.length + shown.staged.length;
  keyed($('#grp-repos'), [repos, prefs.scmRepo], () => shown && repos.map((r) => repoRow(r, r === shown)));
  foldSum('changes', count ? plural(count, 'changed file') : '', true, count);
  keyed($('#changes-acts'), [repos, prefs.scmRepo], () => shown && !shown.staged.length && shown.files.length > 0 && changesActs(shown, shown.files));
  keyed(box, [repos, list, prefs.foldedDirs, prefs.scmRepo, S.st?.cwd], () => {
    if (!repos) return scmNote('Reading…');
    if (repos.error) return scmNote(repos.error);
    if (!shown) return scmNote('No repository in this task\'s folder.');
    return [commitBox(shown), count ? changes(shown) : scmNote('No changes.')];
  });
  markCurrent();
}

// ---- the graph: VS Code's Source Control Graph (scmHistory.ts), its lanes and sizes ------------------------------
const LANE_W = 12, LANE_H = 28, CURVE = 5, DOT = 4, LANE_COLOURS = ['--color-primary', '--color-warn-icon', '--color-success-icon', '--color-tertiary', '--color-fail-icon', '--color-outline'];
function swimlanes(commits) {
  let colour = -1;
  const rows = [];
  for (const c of commits) {
    const input = rows.at(-1)?.output.map((n) => ({ ...n })) ?? [], output = [];
    let first = false;
    for (const n of input) {
      if (n.id !== c.hash) output.push({ ...n });
      else if (!first && c.parents.length) { output.push({ id: c.parents[0], colour: n.colour }); first = true; }
    }
    for (let i = first ? 1 : 0; i < c.parents.length; i++) {
      colour = (colour + 1) % LANE_COLOURS.length;
      output.push({ id: c.parents[i], colour });
    }
    rows.push({ c, input, output, head: !rows.length });
  }
  return rows;
}

const svgOf = (tag, attrs) => {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
};
const laneColour = (i) => `var(${LANE_COLOURS[i % LANE_COLOURS.length]})`;
const lanesWide = (n) => LANE_W * (Math.max(n, 1) + 1);

// One commit's lanes, drawn as renderSCMHistoryItemGraph draws them.
function laneSvg({ c, input, output, head }) {
  const svg = svgOf('svg', { class: 'scm-lanes', width: lanesWide(Math.max(input.length, output.length)), height: LANE_H, 'aria-hidden': 'true' });
  const path = (d, colour) => svg.append(svgOf('path', { d, stroke: laneColour(colour), fill: 'none', 'stroke-width': 1, 'stroke-linecap': 'round' }));
  const x = (i) => LANE_W * (i + 1), mid = LANE_H / 2;
  const at = input.findIndex((n) => n.id === c.hash), dot = at !== -1 ? at : input.length;
  const dotColour = dot < output.length ? output[dot].colour : dot < input.length ? input[dot].colour : 0;
  let o = 0;
  input.forEach((n, i) => {
    if (n.id === c.hash) {
      if (i !== dot) path(`M ${x(i)} 0 A ${LANE_W} ${LANE_W} 0 0 1 ${LANE_W * i} ${LANE_W} H ${x(dot)}`, n.colour);  // another lane ends in it
      else o++;
    } else if (o < output.length && n.id === output[o].id) {
      if (i === o) path(`M ${x(i)} 0 V ${LANE_H}`, n.colour);
      else path(`M ${x(i)} 0 V 6 A ${CURVE} ${CURVE} 0 0 1 ${x(i) - CURVE} ${mid} H ${x(o) + CURVE} A ${CURVE} ${CURVE} 0 0 0 ${x(o)} ${mid + CURVE} V ${LANE_H}`, n.colour);
      o++;
    }
  });
  for (const p of c.parents.slice(1)) {  // a merge: each other parent's lane starts here
    const j = output.findLastIndex((n) => n.id === p);
    if (j !== -1) path(`M ${LANE_W * j} ${mid} A ${LANE_W} ${LANE_W} 0 0 1 ${x(j)} ${LANE_H} M ${LANE_W * j} ${mid} H ${x(dot)}`, output[j].colour);
  }
  if (at !== -1) path(`M ${x(dot)} 0 V ${mid}`, input[at].colour);
  if (c.parents.length) path(`M ${x(dot)} ${mid} V ${LANE_H}`, dotColour);
  const circle = (r, width, fill) => svg.append(svgOf('circle', { cx: x(dot), cy: mid, r, 'stroke-width': width, fill }));
  const colour = laneColour(dotColour);
  if (head) { circle(DOT + 3, 2, colour); circle(2, DOT, 'var(--lane-bg)'); }  // the commit checked out: a ring
  else if (c.parents.length > 1) { circle(DOT + 2, 2, colour); circle(DOT - 1, 2, colour); }
  else circle(DOT + 1, 2, colour);
  return svg;
}
// The lanes passing by a commit's file rows (renderSCMHistoryGraphPlaceholder).
function laneRest({ output }) {
  const svg = svgOf('svg', { class: 'scm-lanes', width: lanesWide(output.length), height: LANE_H, 'aria-hidden': 'true' });
  output.forEach((n, i) => svg.append(svgOf('path', { d: `M ${LANE_W * (i + 1)} 0 V ${LANE_H}`, stroke: laneColour(n.colour), fill: 'none', 'stroke-width': 1 })));
  return svg;
}

// shortcut: the bridge gives refs as bare names, so a remote is told by its usual names and a tag looks like a local
// branch; the graph call should return each ref's kind when this matters.
const REF_LOOK = { local: 'bg-info-container text-on-info-container', remote: 'bg-tertiary-container text-on-tertiary-container' };
const refLabels = (refs, all = false) => (refs || []).map((ref, i) => {
  const kind = /^(origin|upstream)\//.test(ref) ? 'remote' : 'local';
  return h('span', { class: `scm-ref ${kind} inline-flex h-5 max-w-30 shrink-0 items-center gap-0.5 rounded-full px-1.5 align-middle text-label-small ${REF_LOOK[kind]}`, title: ref },
    M3.icon('fork_right', { size: 14 }), (all || !i) && h('span', { class: 'scm-ref-name truncate', text: ref }));
});
const ago = (iso) => {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  return s < 3600 ? `${Math.max(1, Math.round(s / 60))} min` : s < 86400 ? `${Math.round(s / 3600)} h` : s < 86400 * 30 ? `${Math.round(s / 86400)} d` : new Date(iso).toLocaleDateString();
};
const commitTitle = (c) => `${c.short} · ${c.subject}\n${c.author} · ${new Date(c.at).toLocaleString()} (${ago(c.at)})`;

function paintGraph() {
  const repos = Array.isArray(SC.repos) ? SC.repos : [], count = repos.reduce((n, r) => n + (SC.graphs[r.repo]?.length || 0), 0);
  foldSum('graph', count ? plural(count, 'commit') : '', true);
  keyed($('#grp-graph'), [repos.map((r) => r.repo), SC.graphs, SC.open, SC.files], () => repos.map((repo) => {
    const commits = SC.graphs[repo.repo];
    if (!commits) return null;
    if (commits.error) return scmNote(commits.error);
    return [repos.length > 1 && h('div', { class: 'px-5 pt-2 pb-1 text-label-medium text-on-surface-variant', text: repo.name }),
      swimlanes(commits).map((r) => {
        const key = `${repo.repo}@${r.c.hash}`, opened = SC.open[key], files = SC.files[key];
        return [h('div', { class: `scm-commit ${GRAPH_ROW}${opened ? ' current' : ''}`, role: 'button', tabindex: 0, 'aria-expanded': String(!!opened), 'data-commit': r.c.hash, 'data-repo': repo.repo, title: commitTitle(r.c) },
          laneSvg(r), h('span', { class: 'scm-subject min-w-0 flex-1 truncate', text: r.c.subject }), refLabels(r.c.refs)),
        opened && (!files ? scmNote('Reading…') : files.error ? scmNote(files.error)
          : files.map((f) => h('div', { class: `scm-file scm-commit-file ${GRAPH_ROW} s-${f.letter}`, role: 'button', tabindex: 0, 'data-repo': repo.repo, 'data-path': f.path, 'data-letter': f.letter,
            'data-commit': r.c.hash, title: f.path }, laneRest(r), Files.iconFor(f.path.split('/').pop()), h('span', { class: 'scm-name min-w-0 shrink truncate text-on-surface', text: f.path.split('/').pop() }),
          h('span', { class: 'scm-dir min-w-0 flex-1 truncate text-label-small', text: f.path.split('/').slice(0, -1).join('/') }), letterBadge(f.letter))))];
      })];
  }));
  for (const el of SC.tables) if (el.isConnected) paintTable(el); else SC.tables.delete(el);
}

// ---- the Git Graph table, as the Git Graph extension shows it: Graph, Description with its labels, Date, Author,
// Commit. mountGraph(el) draws it in el (a tab's page) and keeps it fresh while el is on the page.
function paintTable(el) {
  const repos = Array.isArray(SC.repos) ? SC.repos : [];
  const cell = (cls, ...kids) => h('td', { class: cls }, ...kids);
  keyed(el, [repos.map((r) => r.repo), SC.graphs], () => h('div', { class: 'gg' }, !repos.length ? scmNote(SC.repos?.error || 'Reading…') : repos.map((repo) => {
    const commits = SC.graphs[repo.repo];
    if (!commits || commits.error) return scmNote(commits?.error || 'Reading…');
    return [repos.length > 1 && h('div', { class: 'gg-repo', text: `${repo.name} · ${repo.branch}` }),
      h('table', { class: 'gg-table' },
        h('thead', {}, h('tr', {}, ['Graph', 'Description', 'Date', 'Author', 'Commit'].map((t) => h('th', { text: t })))),
        h('tbody', {}, swimlanes(commits).map((r) => h('tr', { 'data-commit': r.c.hash, title: commitTitle(r.c) },
          cell('gg-graph', laneSvg(r)), cell('gg-desc', refLabels(r.c.refs, true),h('span', { class: 'gg-subject', text: r.c.subject })),
          cell('gg-date', new Date(r.c.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })), cell('gg-author', r.c.author), cell('gg-hash', r.c.short)))))];
  })));
}
function mountGraph(el) {
  SC.tables.add(el);
  paintTable(el);
  if (!SC.repos) scmRefresh();
}
// "Open Graph": the table as a tab (layout.js kind "graph").
const openGraph = () => Tabs.open({ kind: 'graph', key: 'graph' });
Tabs.register('graph', { view: 'graph', name: () => 'Git Graph', title: () => 'Git Graph: the commits of the task\'s repositories', icon: () => Files.icon('graph'),
  paint: (t, { host }) => mountGraph(host) });

async function onScmClick(e) {
  const pick = e.target.closest('[data-pick]'), fold = e.target.closest('[data-fold]'), file = e.target.closest('.scm-file'), commit = e.target.closest('.scm-commit');
  const more = e.target.closest('[data-repo-menu]');
  if (more) { e.stopPropagation(); return repoMenu(repoOf(more.dataset.repoMenu), more); }
  if (pick) { prefs.scmRepo = pick.dataset.pick; savePrefs(); return paintScm(); }
  if (fold) { prefs.foldedDirs[fold.dataset.fold] = !prefs.foldedDirs[fold.dataset.fold]; savePrefs(); return paintScm(); }
  if (file) return showDiff({ repo: file.dataset.repo, path: file.dataset.path, letter: file.dataset.letter, stage: file.dataset.stage || null, commit: file.dataset.commit || null });
  if (!commit) return null;
  const key = `${commit.dataset.repo}@${commit.dataset.commit}`;
  SC.open = { ...SC.open, [key]: !SC.open[key] };
  paintGraph();
  if (SC.open[key] && !SC.files[key]) {
    const r = await api.call('commit_files', { repo: commit.dataset.repo, commit: commit.dataset.commit });
    SC.files = { ...SC.files, [key]: r.error ? { error: r.error } : r.files };
    paintGraph();
  }
  return null;
}

const Scm = { refresh: scmRefresh, mountGraph, openGraph };
addEventListener('DOMContentLoaded', () => {
  Tree.mount($('#grp-repos'));
  Tree.mount($('#grp-changes'));
  for (const el of [$('#grp-repos'), $('#grp-changes'), $('#grp-graph')]) {
    el.addEventListener('click', onScmClick);
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('[role="button"]')) { e.preventDefault(); e.target.click(); } });
  }
  $('#scm-view').addEventListener('click', () => { prefs.scmList = !prefs.scmList; savePrefs(); paintScm(); });
  // beside the part's other title actions, where VS Code shows Git Graph's own
  $('#scm-view').after(h('button', { type: 'button', class: 'add', id: 'scm-graph-open', 'aria-label': 'Open Graph', title: 'Open Graph: every commit as a table, in a tab', onclick: openGraph }, M3.icon('commit', { size: 18 })));
  $('#scm-more').addEventListener('click', (e) => { if (Array.isArray(SC.repos) && SC.repos.length) repoMenu(scmShown(SC.repos), e.currentTarget); });
  addEventListener('focus', scmRefresh);  // a commit made in a terminal shows when the window is back in front
  Panes.reloads(SCM_PANES, scmRefresh);
});
