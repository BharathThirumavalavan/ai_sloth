'use strict';
// The git actions here are the user's own clicks; the sessions still commit and push only through approval cards.

const SC = { repos: null, asked: 0, message: {} };
const LETTERS = { M: 'Modified', A: 'Added', D: 'Deleted', R: 'Renamed', U: 'Untracked', C: 'Conflict' };
const LETTER_LOOK = { M: 'bg-error-container text-on-error-container', A: 'bg-primary-container text-on-primary-container', U: 'bg-primary-container text-on-primary-container',
  D: 'bg-fail-container text-on-fail-container', R: 'bg-info-container text-on-info-container', C: 'bg-fail-container text-on-fail-container' };
const letterBadge = (letter) => h('span', { class: `scm-letter inline-flex size-4 shrink-0 items-center justify-center rounded-full font-sans text-label-small ${LETTER_LOOK[letter] || 'bg-neutral-container text-on-neutral-container'}`, text: letter });
const scmNote = (text) => h('div', { class: 'px-5 py-1 text-body-small text-on-surface-variant', text });

async function scmRefresh() {
  const asked = ++SC.asked, r = await api.call('scm');
  if (asked !== SC.asked) return;
  SC.repos = r.error ? { error: r.error } : r.repos;
  paintScm();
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
  M3.tooltip($('#scm-view'), $('#scm-view').ariaLabel = list ? 'View as Tree' : 'View as List');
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

async function onScmClick(e) {
  const pick = e.target.closest('[data-pick]'), fold = e.target.closest('[data-fold]'), file = e.target.closest('.scm-file');
  const more = e.target.closest('[data-repo-menu]');
  if (more) { e.stopPropagation(); return repoMenu(repoOf(more.dataset.repoMenu), more); }
  if (pick) { prefs.scmRepo = pick.dataset.pick; savePrefs(); return paintScm(); }
  if (fold) { prefs.foldedDirs[fold.dataset.fold] = !prefs.foldedDirs[fold.dataset.fold]; savePrefs(); return paintScm(); }
  if (file) return showDiff({ repo: file.dataset.repo, path: file.dataset.path, letter: file.dataset.letter, stage: file.dataset.stage || null, commit: file.dataset.commit || null });
  return null;
}

const Scm = { refresh: scmRefresh };
addEventListener('DOMContentLoaded', () => {
  Tree.mount($('#grp-repos'));
  Tree.mount($('#grp-changes'));
  for (const el of [$('#grp-repos'), $('#grp-changes')]) {
    el.addEventListener('click', onScmClick);
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('[role="button"]')) { e.preventDefault(); e.target.click(); } });
  }
  $('#scm-view').addEventListener('click', () => { prefs.scmList = !prefs.scmList; savePrefs(); paintScm(); });
  $('#scm-more').addEventListener('click', (e) => { if (Array.isArray(SC.repos) && SC.repos.length) repoMenu(scmShown(SC.repos), e.currentTarget); });
  addEventListener('focus', scmRefresh);  // a commit made in a terminal shows when the window is back in front
});
