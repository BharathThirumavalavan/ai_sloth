'use strict';
// The git actions here are the user's own clicks; the sessions still commit and push only through approval cards.
// Placement, order, menus and behaviour follow VS Code's Repositories and Changes views; the look is the window's own.

const SC = { repos: null, asked: 0, message: {}, fields: {}, template: {} };
const LETTERS = { M: 'Modified', A: 'Added', D: 'Deleted', R: 'Renamed', U: 'Untracked', C: 'Conflict' };
const LETTER_LOOK = { M: 'bg-error-container text-on-error-container', A: 'bg-primary-container text-on-primary-container', U: 'bg-primary-container text-on-primary-container',
  D: 'bg-fail-container text-on-fail-container', R: 'bg-info-container text-on-info-container', C: 'bg-fail-container text-on-fail-container' };
const letterBadge = (letter) => h('span', { class: `scm-letter inline-flex size-4 shrink-0 items-center justify-center rounded-full font-sans text-label-small ${LETTER_LOOK[letter] || 'bg-neutral-container text-on-neutral-container'}`, text: letter });
const scmNote = (text) => h('div', { class: 'px-5 py-1 text-body-small text-on-surface-variant', text });

async function scmRefresh() {
  const asked = ++SC.asked, r = await api.call('scm');
  if (asked !== SC.asked) return;
  Panes.said(['repos', 'changes'], r.error);
  SC.repos = r.error ? { error: r.error } : r.repos;
  for (const repo of r.repos || []) useTemplate(repo);
  paintScm();
}

// VS Code's commit template: a merge's message fills the input, unless the user typed a message of their own.
function useTemplate(repo) {
  const old = SC.template[repo.repo] || '', now = repo.message || '', typed = SC.message[repo.repo] || '';
  SC.template[repo.repo] = now;
  if (now !== old && (!typed || typed === old)) setMessage(repo, now);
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
      return [Tree.row(h('div', { class: 'scm-dir-row group/row text-on-surface', role: 'button', tabindex: 0, 'data-fold': fold, 'data-dir': path }, Files.iconFor(label.split('/').pop(), true, open),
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
const shownRepo = () => (Array.isArray(SC.repos) && SC.repos.length ? scmShown(SC.repos) : null);
const repoOf = (path) => (Array.isArray(SC.repos) ? SC.repos : []).find((r) => r.repo === path);

// A group in Changes, as VS Code's Staged Changes and Changes: a row that folds, the buttons it shows under the
// pointer and its count.
function scmSection(key, title, count, rows, acts) {
  const open = !prefs.foldedDirs[key], kids = open ? rows() : [];
  return [Tree.row(h('div', { class: 'scm-part group/row text-label-large-emphasized text-on-surface', role: 'button', tabindex: 0, 'data-fold': key }, h('span', { class: 'min-w-0 flex-1 truncate', text: title }),
    acts, withId(M3.countBadge({ count, role: 'neutral', label: plural(count, 'file') }), null, { class: 'scm-count' })), 0, open),
  kids.length > 0 && Tree.kids(h('div', {}, kids), 1)];
}

// ---- dialogs: each answers with a promise, null or false when closed ---------------------------------------------
const gitWords = (said) => h('pre', { class: 'scm-said m-0 max-h-60 overflow-auto whitespace-pre-wrap rounded-small bg-surface-container-highest p-3 font-mono text-code text-on-surface-variant', text: said });
const dialogText = (text) => h('p', { class: 'm-0 text-body-medium text-on-surface', text });
const filledButton = (label, onClick, attrs) => withId(M3.button({ label, onClick }), null, attrs);
const textButton = (label, onClick, attrs) => withId(M3.button({ label, variant: 'text', onClick }), null, attrs);

function scmDialog({ icon, headline, body, content = [], actions, hook, onClose }) {
  const d = M3.dialog({ icon, headline, body, actions, onClose: () => { d.remove(); onClose?.(); } });
  d.panel.lastElementChild.before(...content);
  d.panel.dataset.scmDialog = hook;
  d.openDialog();
  return d;
}

// A destructive action asks first: yes is its filled button, named for what it does. content(go) may hold it back.
function askYes({ icon = 'warning', headline, body, yes, hook, content = [], ready = true }) {
  return new Promise((resolve) => {
    let answer = false;
    const go = filledButton(yes, () => { answer = true; d.closeDialog(); }, { 'data-yes': '' });
    go.disabled = !ready;
    const d = scmDialog({ icon, headline, body, hook, content: content.map((c) => c(go)), actions: [cancelButton(() => d), go], onClose: () => resolve(answer) });
  });
}

// One of a list, as VS Code's quick pick: items [{ id, label, icon, title }].
function pickOne({ headline, hook, items, empty = 'Nothing to pick.' }) {
  return new Promise((resolve) => {
    let answer = null;
    const list = items.length > 0 && M3.list({ label: headline, items, onSelect: (id) => { answer = id; d.closeDialog(); } });
    const d = scmDialog({ headline, hook, content: [list ? h('div', { class: 'max-h-72 overflow-auto' }, list) : dialogText(empty)], actions: [cancelButton(() => d)], onClose: () => resolve(answer) });
    if (list) list.querySelector('[tabindex="0"]')?.focus();
  });
}

// A few words typed, as VS Code's input box: fields [{ label, value, optional }]; Enter in the last one is yes.
function askWords({ headline, hook, fields, yes }) {
  return new Promise((resolve) => {
    let answer = null;
    const inputs = fields.map((f) => withId(textField(f.label, f.value || '', { placeholder: f.label, 'data-word': '' }), null, { class: 'box-border w-full min-w-0' }));
    const done = () => {
      const words = inputs.map((i) => i.value.trim()), missing = words.findIndex((w, i) => !w && !fields[i].optional);
      if (missing >= 0) return inputs[missing].focus();
      answer = words;
      return d.closeDialog();
    };
    inputs.at(-1).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); done(); } });
    const d = scmDialog({ headline, hook, content: [h('div', { class: 'flex flex-col gap-2' }, inputs)], actions: [cancelButton(() => d), filledButton(yes, done, { 'data-yes': '' })], onClose: () => resolve(answer) });
    inputs[0].focus();
    inputs[0].select();
  });
}

// ---- running git: the status line says what was done; a failure shows git's own words ----------------------------
async function gitDo(repo, cmd, args, title) {
  status(`${title}…`);
  const r = await api.call(cmd, { repo, ...args });
  say(r);
  if (r.need === 'publish') publishOffer(repo, r);
  else if (r.said && !r.need) gitFailed(title, r);
  scmRefresh();
  return r;
}

// Runs cmd; when git needs the user's yes first (r.need === need), asks, then runs it again with more.
async function gitDoConfirm(repo, cmd, args, title, { need, ask, more }) {
  const r = await gitDo(repo.repo, cmd, args, title);
  return r.need === need && await askYes(ask) ? gitDo(repo.repo, cmd, { ...args, ...more }, title) : r;
}

function gitFailed(title, r) {
  const d = scmDialog({ icon: 'error', headline: `${title} did not go through`, hook: 'failed', content: [gitWords(r.said)],
    actions: [filledButton('Close', () => d.closeDialog())] });
}

// git's own words for a branch with no upstream, with Publish: it pushes to the remote picked and tracks it.
function publishOffer(repo, r) {
  let remote = r.remotes.includes('origin') ? 'origin' : r.remotes[0];
  const picker = r.remotes.length > 1 && M3.list({ label: 'Remote', selected: remote, items: r.remotes.map((x) => ({ id: x, label: x, icon: 'cloud' })), onSelect: (id) => { remote = id; } });
  const d = scmDialog({ icon: 'error', headline: `${r.status.startsWith('Not synced') ? 'Sync' : 'Push'} did not go through`, hook: 'publish', content: [gitWords(r.said), ...(picker ? [picker] : [])],
    actions: [textButton('Close', () => d.closeDialog()), filledButton(`Publish ${r.branch}`, () => { d.closeDialog(); gitDo(repo, 'scm_push', { remote }, 'Publish'); }, { 'data-publish': 'once' })] });
  return d;
}

const listOf = async (repo, cmd, key) => { const r = await api.call(cmd, { repo }); if (r.error) say(r); return r.error ? null : r[key]; };
const remotesOf = (repo) => listOf(repo, 'scm_remotes', 'remotes');
const remoteItems = (remotes) => remotes.map((x) => ({ id: x, label: x, icon: 'cloud' }));
async function pickRemote(repo, headline) {
  const remotes = await remotesOf(repo);
  if (!remotes) return null;
  return remotes.length === 1 ? remotes[0] : pickOne({ headline, hook: 'remote', items: remoteItems(remotes), empty: 'This repository has no remote. Add one first.' });
}
// Branches and tags as quick pick items; keep(branch) picks which branches.
const refItems = (r, keep = () => true, tags = true) => [...r.branches.filter(keep).map((b) => ({ id: b.name, label: b.name, icon: b.remote ? 'cloud' : 'fork_right' })),
  ...(tags ? r.tags.map((t) => ({ id: t, label: t, icon: 'sell' })) : [])];
async function pickRef(repo, headline, keep, tags = true) {
  const r = await api.call('scm_branches', { repo });
  if (r.error) { say(r); return null; }
  return pickOne({ headline, hook: 'ref', items: refItems(r, (b) => keep(b, r.current), tags) });
}

// ---- the actions, by VS Code's command name ----------------------------------------------------------------------
function setMessage(repo, text) {
  SC.message[repo.repo] = text;
  const input = SC.fields[repo.repo]?.input;
  if (input) input.value = text;
}
async function commitShown(repo, args = {}) {
  const r = await gitDo(repo.repo, 'scm_commit', { message: SC.message[repo.repo] || '', ...args }, 'Commit');
  if (r.ok) setMessage(repo, '');
  return r;
}
const run = (cmd, title, args = {}) => (repo) => gitDo(repo.repo, cmd, args, title);
const pathsOf = (files) => files.map((f) => f.path);
const stageFiles = (repo, files) => files.length && gitDo(repo.repo, 'scm_stage', { paths: pathsOf(files) }, 'Stage');
const unstageFiles = (repo, files) => files.length && gitDo(repo.repo, 'scm_unstage', { paths: pathsOf(files) }, 'Unstage');
const ignoreFiles = (repo, files) => gitDo(repo.repo, 'scm_ignore', { paths: pathsOf(files) }, 'Add to .gitignore');
const sync = (repo, rebase = false) => gitDo(repo.repo, 'scm_sync', rebase ? { rebase } : {}, 'Sync');

// Discard asks first, naming the file; an untracked file is deleted, so it says Delete.
async function discardAsk(repo, files) {
  if (!files.length) return;
  const [one] = files, loose = files.filter((f) => f.letter === 'U').length, deletes = files.length === 1 && loose === 1;
  const body = files.length > 1 ? `The changes in ${plural(files.length, 'file')} are lost${loose ? `, and ${plural(loose, 'untracked file')} deleted` : ''}. This can't be undone.`
    : deletes ? `${one.path} is not tracked by git, so it is deleted. This can't be undone.` : `Your changes to ${one.path} are lost. This can't be undone.`;
  const yes = await askYes({ hook: 'discard', body, yes: deletes ? 'Delete file' : files.length > 1 ? 'Discard all' : 'Discard',
    headline: files.length > 1 ? `Discard all changes in ${plural(files.length, 'file')}?` : `${deletes ? 'Delete' : 'Discard changes in'} ${one.path.split('/').pop()}?` });
  if (yes) gitDo(repo.repo, 'scm_discard', { paths: pathsOf(files) }, 'Discard');
}

async function undoCommit(repo) {
  const r = await gitDoConfirm(repo, 'scm_undo_commit', {}, 'Undo last commit', { need: 'merge', more: { merge_ok: true },
    ask: { hook: 'undo-merge', headline: 'Undo the merge commit?', body: 'The last commit is a merge commit. Its changes go back to Staged Changes.', yes: 'Undo merge commit' } });
  if (r.ok) setMessage(repo, r.message);
}

// Force push is --force-with-lease; main and master also need the box ticked, the user's second yes.
async function forcePush(repo, remote) {
  const branch = repo.branch, guarded = ['main', 'master'].includes(branch), sure = `Yes, overwrite ${branch} on the remote`;
  const box = (go) => h('div', { class: 'text-body-medium text-on-surface' }, labelled(M3.checkbox({ label: sure, onChange: (on) => { go.disabled = !on; } }), sure, { 'data-force': 'sure' }));
  const yes = await askYes({ hook: 'force', headline: `Force push ${branch}?`, yes: 'Force push', ready: !guarded, content: guarded ? [box] : [],
    body: `This overwrites ${branch} on ${remote || 'the remote'} with your copy; commits there that you do not have are lost. If someone pushed since your last fetch, git refuses instead.` });
  if (yes) gitDo(repo.repo, 'scm_push', { force: true, main_ok: guarded, ...(remote ? { remote } : {}) }, 'Force push');
}
async function pushTo(repo, force) {
  const remote = await pickRemote(repo.repo, 'Push to remote');
  if (remote && force) forcePush(repo, remote);
  else if (remote) gitDo(repo.repo, 'scm_push', { remote }, 'Push');
}
async function pullFrom(repo) {
  const remote = await pickRemote(repo.repo, 'Pull from remote');
  const branch = remote && await pickRef(repo.repo, `Pull from a branch of ${remote}`, (b) => b.remote && b.name.startsWith(`${remote}/`), false);
  if (branch) gitDo(repo.repo, 'scm_pull', { remote, branch: branch.slice(remote.length + 1) }, 'Pull');
}
async function publishBranch(repo) {
  const remote = await pickRemote(repo.repo, `Publish ${repo.branch} to`);
  if (remote) gitDo(repo.repo, 'scm_push', { remote }, 'Publish');
}

// Checkout to…, as VS Code's picker: a branch or tag, or a new branch named in the field; mode "create" starts in the
// field, "detached" checks out any branch, or a commit or tag typed in the field, with no branch.
async function checkoutTo(repo, mode) {
  const r = await api.call('scm_branches', { repo: repo.repo });
  if (r.error) return say(r);
  const detached = mode === 'detached', label = detached ? 'Commit hash, branch or tag' : 'New branch name';
  const name = withId(textField(label, '', { placeholder: label, 'data-new-branch': '' }), null, { class: 'min-w-0 flex-1' });
  const said = h('div', { class: 'flex items-center gap-2 text-body-small text-error empty:hidden', role: 'status', 'data-branch-said': '' });
  const done = (res) => {
    if (res.dirty) said.replaceChildren(res.status, textButton('Stash…', () => { d.closeDialog(); stashAsk(repo, {}); }, { 'data-branch-stash': '' }));
    else if (res.ok || res.said) d.closeDialog();
    else said.textContent = res.status;
  };
  const checkout = async (branch) => done(await gitDo(repo.repo, 'scm_checkout', { branch, ...(detached && { detached }) }, detached ? 'Checkout detached' : 'Checkout'));
  const make = async () => (detached ? checkout(name.value.trim()) : done(await gitDo(repo.repo, 'scm_checkout', { new: name.value }, 'Create branch')));
  name.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); make(); } });
  const tip = { cloud: (id) => `${id}: ${detached ? 'checked out detached' : 'checked out as a local branch that tracks it'}`, sell: (id) => `${id}: checked out detached` };
  const list = M3.list({ label: 'Branches', selected: r.current, onSelect: (id) => (detached || id !== r.current ? checkout(id) : d.closeDialog()),  // the branch it is on: nothing to do, as VS Code's picker
    items: refItems(r, () => true, !detached).map((it) => ({ ...it, title: tip[it.icon]?.(it.id) || it.id })) });
  const other = !detached && textButton('Checkout detached…', () => { d.closeDialog(); checkoutTo(repo, 'detached'); }, { 'data-branch-detached': '' });
  const d = scmDialog({ headline: { create: 'Create branch', detached: 'Checkout to (Detached)…' }[mode] || 'Checkout to…', hook: 'branches', actions: [...(other ? [other] : []), cancelButton(() => d)],
    content: [h('div', { class: 'flex gap-2' }, name, textButton(detached ? 'Checkout' : 'Create branch', make, { 'data-branch-make': '' })), said, h('div', { class: 'max-h-72 overflow-auto' }, list)] });
  (mode ? name : list.querySelector('[tabindex="0"]'))?.focus();
  return d;
}
async function branchFrom(repo) {
  const start = await pickRef(repo.repo, 'Create a branch from', () => true);
  const words = start && await askWords({ headline: `New branch from ${start}`, hook: 'branch-from', fields: [{ label: 'New branch name' }], yes: 'Create branch' });
  if (words) gitDo(repo.repo, 'scm_checkout', { new: words[0], start }, 'Create branch');
}
async function renameBranch(repo) {
  const words = await askWords({ headline: `Rename ${repo.branch}`, hook: 'rename', fields: [{ label: 'New branch name', value: repo.branch }], yes: 'Rename' });
  if (words) gitDo(repo.repo, 'scm_rename_branch', { new: words[0] }, 'Rename branch');
}
async function deleteBranch(repo) {
  const name = await pickRef(repo.repo, 'Delete a branch', (b, current) => !b.remote && b.name !== current, false);
  if (!name || !await askYes({ icon: 'delete', hook: 'delete-branch', headline: `Delete ${name}?`, body: `The branch ${name} is deleted here; its commits stay where other branches have them.`, yes: 'Delete branch' })) return;
  gitDoConfirm(repo, 'scm_delete_branch', { name }, 'Delete branch', { need: 'force', more: { force: true },
    ask: { icon: 'delete', hook: 'delete-branch-force', headline: `${name} is not fully merged`, body: 'Its commits that no other branch has are lost. Delete it anyway?', yes: 'Delete branch' } });
}
async function deleteRemoteBranch(repo) {
  const name = await pickRef(repo.repo, 'Delete a remote branch', (b) => b.remote, false);
  if (name && await askYes({ icon: 'delete', hook: 'delete-remote-branch', headline: `Delete ${name} on the remote?`, body: `Everyone who fetches loses ${name}.`, yes: 'Delete remote branch' })) {
    gitDo(repo.repo, 'scm_delete_remote_branch', { name }, 'Delete remote branch');
  }
}
const pickAndRun = (headline, cmd, title, tags = true) => async (repo) => {
  const ref = await pickRef(repo.repo, headline, (b, current) => b.name !== current, tags);
  if (ref) gitDo(repo.repo, cmd, { ref }, title);
};

async function addRemote(repo) {
  const words = await askWords({ headline: 'Add remote', hook: 'add-remote', fields: [{ label: 'Remote name' }, { label: 'Remote address (URL)' }], yes: 'Add remote' });
  if (words) gitDo(repo.repo, 'scm_remote_add', { name: words[0], url: words[1] }, 'Add remote');
}
async function removeRemote(repo) {
  const remotes = await remotesOf(repo.repo);
  const name = remotes && await pickOne({ headline: 'Remove a remote', hook: 'remote', items: remoteItems(remotes), empty: 'This repository has no remote.' });
  if (name) gitDo(repo.repo, 'scm_remote_remove', { name }, 'Remove remote');
}

async function createTag(repo) {
  const words = await askWords({ headline: 'Create tag', hook: 'tag', fields: [{ label: 'Tag name' }, { label: 'Message (optional)', optional: true }], yes: 'Create tag' });
  if (words) gitDo(repo.repo, 'scm_tag', { name: words[0], message: words[1] }, 'Create tag');
}
async function deleteTag(repo, onRemote) {
  const remote = onRemote ? await pickRemote(repo.repo, 'Delete a tag on') : null;
  const tags = (!onRemote || remote) && await listOf(repo.repo, 'scm_branches', 'tags');
  const name = tags && await pickOne({ headline: onRemote ? `Delete a tag on ${remote}` : 'Delete a tag', hook: 'tag-pick', items: tags.map((t) => ({ id: t, label: t, icon: 'sell' })), empty: 'This repository has no tags.' });
  if (name) gitDo(repo.repo, 'scm_tag_delete', { name, ...(remote ? { remote } : {}) }, 'Delete tag');
}

async function stashAsk(repo, how) {
  const words = await askWords({ headline: how.staged ? 'Stash staged changes' : how.untracked ? 'Stash, with untracked files' : 'Stash', hook: 'stash',
    fields: [{ label: 'Stash message (optional)', optional: true }], yes: 'Stash' });
  if (words) gitDo(repo.repo, 'scm_stash', { message: words[0], ...how }, 'Stash');
}
async function pickStash(repo, headline, latest) {
  const stashes = await listOf(repo.repo, 'scm_stashes', 'stashes');
  if (!stashes) return null;
  if (!stashes.length) { status('There are no stashes in the repository.'); return null; }
  if (latest) return stashes[0];
  const hash = await pickOne({ headline, hook: 'stash-pick', items: stashes.map((s) => ({ id: s.hash, label: s.subject, title: `${s.ref}: ${s.subject}`, icon: 'inventory_2' })) });
  return stashes.find((s) => s.hash === hash) || null;
}
const stashUse = (action, latest) => async (repo) => {
  const s = await pickStash(repo, `${capital(action)} a stash`, latest);
  if (!s) return;
  if (action === 'drop' && !await askYes({ icon: 'delete', hook: 'drop', headline: `Drop ${s.ref}?`, body: `${s.subject}. Its changes are lost.`, yes: 'Drop' })) return;
  gitDo(repo.repo, 'scm_stash_do', { hash: s.hash, action }, `${capital(action)} stash`);
};
async function dropAllStashes(repo) {
  const stashes = await listOf(repo.repo, 'scm_stashes', 'stashes');
  if (!stashes?.length) { status('There are no stashes in the repository.'); return; }
  if (await askYes({ icon: 'delete', hook: 'drop-all', headline: `Drop all ${plural(stashes.length, 'stash')}?`, body: 'Every stash is lost, and may be impossible to get back.', yes: 'Drop all' })) {
    gitDo(repo.repo, 'scm_stash_clear', {}, 'Drop all stashes');
  }
}
// View Stash: its files, untracked ones too, each opening as its diff.
async function viewStash(repo) {
  const s = await pickStash(repo, 'View a stash');
  const r = s && await api.call('scm_stash_files', { repo: repo.repo, hash: s.hash });
  if (!r) return;
  if (!r.files) { say(r); return; }
  const list = M3.list({ label: s.subject, items: r.files.map((f) => ({ id: f.path, label: f.path, icon: 'description', trailing: letterBadge(f.letter) })),
    onSelect: (path) => { const f = r.files.find((x) => x.path === path); d.closeDialog(); showDiff({ repo: repo.repo, path, letter: f.letter, commit: f.commit }); } });
  const d = scmDialog({ headline: `${s.ref}: ${s.subject}`, hook: 'stash-view', content: [h('div', { class: 'max-h-72 overflow-auto' }, list)], actions: [cancelButton(() => d)] });
}

// A worktree's usual folder: beside the repository as VS Code puts it, or in the task's folder when the task holds
// several repositories, so it shows in Repositories.
function worktreeFolder(repo, name) {
  const slug = name.replace(/[^\w.-]+/g, '-'), cwd = S.st?.cwd, parent = repo.repo.slice(0, repo.repo.lastIndexOf('/'));
  return cwd && repo.repo.startsWith(`${cwd}/`) ? `${cwd}/${repo.name}-${slug}` : `${parent}/${repo.name}.worktrees/${slug}`;
}
const NEW_BRANCH = ' new';  // no ref name holds a space
async function createWorktree(repo) {
  const r = await api.call('scm_branches', { repo: repo.repo });
  if (r.error) { say(r); return; }
  const ref = await pickOne({ headline: 'Create a worktree from', hook: 'worktree-ref', items: [{ id: NEW_BRANCH, label: 'Create New Branch…', icon: 'add' }, ...refItems(r)] });
  const fresh = ref === NEW_BRANCH && await askWords({ headline: 'New branch for the worktree', hook: 'worktree-branch', fields: [{ label: 'New branch name' }], yes: 'Next' });
  if (!ref || (ref === NEW_BRANCH && !fresh)) return;
  const words = await askWords({ headline: 'Worktree folder', hook: 'worktree-path', fields: [{ label: 'Folder (full path)', value: worktreeFolder(repo, fresh ? fresh[0] : ref) }], yes: 'Create worktree' });
  if (words) gitDo(repo.repo, 'scm_worktree_add', { path: words[0], ...(fresh ? { new: fresh[0] } : { ref }) }, 'Create worktree');
}
async function pickWorktree(repo, headline) {
  const trees = await listOf(repo.repo, 'scm_worktrees', 'worktrees');
  const others = (trees || []).filter((t) => !t.main && t.path !== repo.repo);
  return trees && pickOne({ headline, hook: 'worktree-pick', items: others.map((t) => ({ id: t.path, label: t.path.split('/').pop(), title: t.path, icon: 'account_tree' })), empty: 'This repository has no other worktree.' });
}
async function openWorktree(repo) {
  const path = await pickWorktree(repo, 'Open a worktree');
  if (!path) return;
  if (repoOf(path)) { prefs.scmRepo = path; savePrefs(); paintScm(); return; }
  api.copy(path);
  status(`${path} is outside this task's folder, so Source Control cannot show it; its path is copied.`);
}
async function deleteWorktree(repo) {
  const path = repo.worktree ? repo.repo : await pickWorktree(repo, 'Delete a worktree');
  if (!path || !await askYes({ icon: 'delete', hook: 'delete-worktree', headline: `Delete the worktree ${path.split('/').pop()}?`, body: `${path} is deleted; its branch stays.`, yes: 'Delete worktree' })) return;
  gitDoConfirm(repo, 'scm_worktree_remove', { path }, 'Delete worktree', { need: 'force', more: { force: true },
    ask: { icon: 'delete', hook: 'delete-worktree-force', headline: 'The worktree has changes', body: 'Its changes not committed are lost. Delete it anyway?', yes: 'Delete worktree' } });
}

// [label, what it does with the repository, when it is off]
const GIT = {
  commit: ['Commit', (r) => commitShown(r)],
  commitStaged: ['Commit Staged', (r) => commitShown(r, { only: 'staged' })],
  commitAll: ['Commit All', (r) => commitShown(r, { only: 'all' })],
  undoCommit: ['Undo Last Commit', undoCommit],
  rebaseAbort: ['Abort Rebase', run('scm_rebase_abort', 'Abort rebase'), (r) => r.state !== 'rebase'],
  commitAmend: ['Commit (Amend)', (r) => commitShown(r, { amend: true })],
  commitStagedAmend: ['Commit Staged (Amend)', (r) => commitShown(r, { only: 'staged', amend: true })],
  commitAllAmend: ['Commit All (Amend)', (r) => commitShown(r, { only: 'all', amend: true })],
  commitSigned: ['Commit (Signed Off)', (r) => commitShown(r, { signoff: true })],
  commitStagedSigned: ['Commit Staged (Signed Off)', (r) => commitShown(r, { only: 'staged', signoff: true })],
  commitAllSigned: ['Commit All (Signed Off)', (r) => commitShown(r, { only: 'all', signoff: true })],
  stageAll: ['Stage All Changes', (r) => stageFiles(r, r.files)],
  unstageAll: ['Unstage All Changes', (r) => unstageFiles(r, r.staged)],
  cleanAll: ['Discard All Changes', (r) => discardAsk(r, r.files)],
  sync: ['Sync', (r) => sync(r)],
  syncRebase: ['Sync (Rebase)', (r) => sync(r, true)],
  pull: ['Pull', run('scm_pull', 'Pull')],
  pullRebase: ['Pull (Rebase)', run('scm_pull', 'Pull', { how: 'rebase' })],
  pullFrom: ['Pull from…', pullFrom],
  push: ['Push', run('scm_push', 'Push')],
  pushForce: ['Push (Force)…', (r) => forcePush(r)],
  pushTo: ['Push to…', (r) => pushTo(r, false)],
  pushToForce: ['Push to… (Force)', (r) => pushTo(r, true)],
  fetch: ['Fetch', run('scm_fetch', 'Fetch')],
  fetchPrune: ['Fetch (Prune)', run('scm_fetch', 'Fetch', { prune: true })],
  fetchAll: ['Fetch From All Remotes', run('scm_fetch', 'Fetch', { every: true })],
  checkout: ['Checkout to…', (r) => checkoutTo(r)],
  merge: ['Merge…', pickAndRun('Merge into the branch checked out', 'scm_merge', 'Merge')],
  rebase: ['Rebase Branch…', pickAndRun('Rebase the branch checked out onto', 'scm_rebase', 'Rebase', false)],
  branch: ['Create Branch…', (r) => checkoutTo(r, 'create')],
  branchFrom: ['Create Branch From…', branchFrom],
  renameBranch: ['Rename Branch…', renameBranch, (r) => r.detached],
  deleteBranch: ['Delete Branch…', deleteBranch],
  deleteRemoteBranch: ['Delete Remote Branch…', deleteRemoteBranch],
  publish: ['Publish Branch…', publishBranch, (r) => r.detached],
  addRemote: ['Add Remote…', addRemote],
  removeRemote: ['Remove Remote', removeRemote],
  stash: ['Stash', (r) => stashAsk(r, {})],
  stashIncludeUntracked: ['Stash (Include Untracked)', (r) => stashAsk(r, { untracked: true })],
  stashStaged: ['Stash Staged', (r) => stashAsk(r, { staged: true })],
  stashApplyLatest: ['Apply Latest Stash', stashUse('apply', true)],
  stashApply: ['Apply Stash…', stashUse('apply')],
  stashPopLatest: ['Pop Latest Stash', stashUse('pop', true)],
  stashPop: ['Pop Stash…', stashUse('pop')],
  stashDrop: ['Drop Stash…', stashUse('drop')],
  stashDropAll: ['Drop All Stashes…', dropAllStashes],
  stashView: ['View Stash…', viewStash],
  createTag: ['Create Tag…', createTag],
  deleteTag: ['Delete Tag…', (r) => deleteTag(r, false)],
  deleteRemoteTag: ['Delete Remote Tag…', (r) => deleteTag(r, true)],
  pushTags: ['Push Tags', run('scm_push_tags', 'Push tags')],
  createWorktree: ['Create Worktree…', createWorktree],
  openWorktree: ['Open Worktree…', openWorktree],
  deleteWorktree: ['Delete Worktree…', deleteWorktree],
};

// VS Code's "..." menu (scm/title, scm/repository): its header, then its submenus in their order and groups.
const MORE_HEADER = [['pull', 'download'], ['push', 'upload'], ['checkout', 'swap_horiz'], ['fetch', 'sync']];
const SUBMENUS = [
  ['Commit', 'check', [['commit', 'commitStaged', 'commitAll', 'undoCommit', 'rebaseAbort'], ['commitAmend', 'commitStagedAmend', 'commitAllAmend'], ['commitSigned', 'commitStagedSigned', 'commitAllSigned']]],
  ['Changes', 'difference', [['stageAll', 'unstageAll', 'cleanAll']]],
  ['Pull, Push', 'sync_alt', [['sync', 'syncRebase'], ['pull', 'pullRebase', 'pullFrom'], ['push', 'pushForce', 'pushTo', 'pushToForce'], ['fetch', 'fetchPrune', 'fetchAll']]],
  ['Branch', 'fork_right', [['merge', 'rebase'], ['branch', 'branchFrom'], ['renameBranch', 'deleteBranch', 'deleteRemoteBranch'], ['publish']]],
  ['Remote', 'cloud', [['addRemote', 'removeRemote']]],
  ['Stash', 'inventory_2', [['stash', 'stashIncludeUntracked', 'stashStaged'], ['stashApplyLatest', 'stashApply'], ['stashPopLatest', 'stashPop'], ['stashDrop', 'stashDropAll'], ['stashView']]],
  ['Tags', 'sell', [['createTag', 'deleteTag', 'deleteRemoteTag'], ['pushTags']]],
  ['Worktrees', 'account_tree', (r) => (r.worktree ? [['openWorktree'], ['deleteWorktree']] : [['createWorktree', 'openWorktree', 'deleteWorktree']])],
];
const gitItem = (repo, name, icon) => { const [label, act, off] = GIT[name]; return { label, icon, disabled: !!off?.(repo), onClick: () => act(repo) }; };
const grouped = (groups) => groups.flatMap((g, i) => [...(i ? ['divider'] : []), ...g]);
function toggleView() { prefs.scmList = !prefs.scmList; savePrefs(); paintScm(); }
function moreItems(repo, withView) {
  const view = [{ label: 'View & Sort', icon: 'sort', items: [{ label: prefs.scmList ? 'View as Tree' : 'View as List', icon: prefs.scmList ? 'account_tree' : 'list', onClick: toggleView }] }];
  return grouped([
    ...(withView ? [view] : []),
    MORE_HEADER.map(([name, icon]) => gitItem(repo, name, icon)),
    SUBMENUS.map(([label, icon, groups]) => ({ label, icon, items: grouped((typeof groups === 'function' ? groups(repo) : groups).map((g) => g.map((name) => gitItem(repo, name)))) })),
  ]);
}
const repoMenu = (repo, anchor, withView = false) => M3.menu({ label: `Git actions on ${repo.name}`, items: moreItems(repo, withView) }).open(anchor);

// ---- right-click menus, as VS Code's scm/resourceState, scm/resourceFolder, scm/resourceGroup and scm/sourceControl
const atPointer = (e) => ({ box: { left: e.clientX, right: e.clientX, top: e.clientY - 4, bottom: e.clientY - 4, width: 0, height: 0 } });
// What can be done to files of one group, in the row's order: Discard and Stage in Changes, Unstage when staged.
const fileActs = (repo, files, staged, all = '') => (staged ? [{ label: `Unstage ${all}Changes`, icon: 'remove', onClick: () => unstageFiles(repo, files) }]
  : [{ label: `Discard ${all}Changes`, icon: 'undo', onClick: () => discardAsk(repo, files) }, { label: `Stage ${all}Changes`, icon: 'add', onClick: () => stageFiles(repo, files) }]);
const changeItems = (repo, files, staged) => (staged ? fileActs(repo, files, true)
  : [...fileActs(repo, files, false).reverse(), { label: 'Add to .gitignore', icon: 'visibility_off', onClick: () => ignoreFiles(repo, files) }]);
function fileItems(repo, f, staged) {
  const there = f.letter !== 'D' && taskPath(repo.repo, f.path);
  return grouped([
    [{ label: 'Open Changes', icon: 'difference', onClick: () => showDiff({ repo: repo.repo, path: f.path, letter: f.letter, stage: staged ? 'staged' : 'changes' }) },
      { label: 'Open File', icon: 'description', disabled: !there, onClick: () => openFile(there) }],
    changeItems(repo, [f], staged),
    [{ label: 'Open Containing Folder', icon: 'folder_open', disabled: f.letter === 'D', onClick: () => api.reveal(repo.repo, f.path) },
      { label: 'Reveal in Explorer View', icon: 'folder_eye', disabled: !there, onClick: () => revealInFiles(there) }],
  ]);
}
// VS Code's scm/sourceControl menu, the items that do something here
const repoItems = (r) => grouped([...(r.worktree ? [[gitItem(r, 'deleteWorktree', 'delete')]] : []),
  [{ label: 'Open in Integrated Terminal', icon: 'terminal', onClick: () => openShell(r.repo) }]]);
function menuItemsAt(target) {
  const repo = shownRepo(), file = target.closest('.scm-file'), dir = target.closest('.scm-dir-row'), part = target.closest('.scm-part'), row = target.closest('.scm-repo');
  if (row) return [row, repoItems(repoOf(row.dataset.pick))];
  const staged = (file?.dataset.stage === 'staged') || !!dir?.dataset.fold.startsWith('staged:') || part?.dataset.fold === 'scm:staged', files = repo && (staged ? repo.staged : repo.files);
  if (!repo) return null;
  if (file) { const f = files.find((x) => x.path === file.dataset.path); return f && [file, fileItems(repo, f, staged)]; }
  if (dir) return [dir, changeItems(repo, files.filter((f) => f.path.startsWith(`${dir.dataset.dir}/`)), staged)];
  if (part) return [part, staged ? [gitItem(repo, 'unstageAll', 'remove')] : [gitItem(repo, 'stageAll', 'add'), gitItem(repo, 'cleanAll', 'undo')]];
  return null;
}
function onScmMenu(e) {
  const found = menuItemsAt(e.target);
  if (!found) return;
  e.preventDefault();
  M3.menu({ label: 'Source Control actions', items: found[1] }).open(found[0], atPointer(e));
}

// ---- the rows ---------------------------------------------------------------------------------------------------
const stopped = (fn) => (e) => { e.stopPropagation(); fn(); };
const rowActs = (...buttons) => h('span', { class: 'scm-acts hidden shrink-0 group-hover/row:flex group-focus-within/row:flex' }, ...buttons);
const rowAct = (icon, label, onClick) => withId(M3.iconButton({ icon, label, onClick: stopped(onClick) }), null, { class: 'scm-act' });
const actButton = (a) => rowAct(a.icon, a.label, a.onClick);
const groupActs = (repo, files, staged, all) => rowActs(...fileActs(repo, files, staged, all).map(actButton));
const counts = (repo) => [repo.behind && `${repo.behind}↓`, repo.ahead && `${repo.ahead}↑`].filter(Boolean).join(' ');
const rowChip = (el, hook, tip) => withId(M3.tooltip(el, tip), null, { class: hook });

// A repository as VS Code's Repositories row: its name and folder, then its branch (Checkout to…) and Sync with its
// counts, or Publish when the branch tracks nothing; "..." holds the title's menu.
// A repository git cannot read shows its error in place of its branch.
function repoRow(repo, shown) {
  // the name and the words beside it take only the room left over: the branch, Sync and "..." keep theirs
  const row = (title, beside, ...rest) => Tree.row(h('div', { class: `scm-repo group/row text-on-surface current:bg-primary-container current:text-on-primary-container${shown ? ' current' : ''}`, role: 'button', tabindex: 0, 'data-pick': repo.repo, title },
    M3.icon(repo.worktree ? 'account_tree' : 'folder', { size: 18 }),
    h('span', { class: 'flex min-w-10 flex-1 items-center gap-2 overflow-hidden' }, h('span', { class: 'scm-repo-name min-w-0 max-w-28 shrink truncate', text: repo.name }), beside), ...rest), 0, null, false);
  if (repo.error) return row(`${repo.repo} · ${repo.error}`, h('span', { class: 'scm-repo-error min-w-0 flex-1 truncate text-label-small text-error', text: repo.error }));
  const dirty = repo.files.length + repo.staged.length > 0, sync = repo.upstream ? `${repo.behind} to pull, ${repo.ahead} to push` : 'not published', rebasing = repo.state === 'rebase';
  const label = h('span', { class: 'scm-branch-name min-w-0 truncate', text: `${repo.branch}${dirty ? '*' : ''}${rebasing ? ' (Rebasing)' : ''}` });
  const branch = M3.statusChip({ role: 'info', label, icon: repo.detached && !rebasing ? 'commit' : 'fork_right', onClick: stopped(() => checkoutTo(repo)) });
  branch.classList.replace('shrink-0', 'max-w-full');  // in a side bar too narrow even so, the branch's name ends in "…"
  return row(`${repo.repo} · ${repo.branch} · ${sync}`,
  h('span', { class: 'scm-repo-path min-w-0 flex-1 truncate text-label-small text-on-surface-variant', text: repo.short }),
  h('span', { class: 'flex min-w-0 shrink items-center gap-1' },
    rowChip(branch, 'scm-branch min-w-0 max-w-40 overflow-hidden', `${repo.branch}: Checkout to…`),
    !repo.detached && (repo.upstream
      ? rowChip(M3.statusChip({ role: 'neutral', label: counts(repo), icon: 'sync', onClick: stopped(() => sync(repo)) }), 'scm-sync', `Sync Changes: ${sync}`)
      : withId(M3.iconButton({ icon: 'cloud_upload', label: `Publish Branch "${repo.branch}"`, onClick: stopped(() => publishBranch(repo)) }), null, { class: 'scm-publish' }))),
  h('span', { class: `scm-more shrink-0 ${shown ? 'flex' : 'hidden group-hover/row:flex group-focus-within/row:flex'}` },
    withId(M3.iconButton({ icon: 'more_horiz', label: 'More Actions…' }), null, { 'data-repo-menu': repo.repo })));
}

// The commit input, one line that grows; the same field stays across paints, so typing never loses its place.
function messageField(repo) {
  const field = SC.fields[repo.repo] ||= M3.textField({ variant: 'filled', grow: true, onInput: (v) => { SC.message[repo.repo] = v; } });
  Object.assign(field.input, { id: 'scm-message', placeholder: `Message (Ctrl+Enter to commit on ${repo.branch})`, ariaLabel: 'Commit message', value: SC.message[repo.repo] || '',
    onkeydown: (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); commitShown(repo); } } });
  return field;
}

// VS Code's action button: Commit while there is something to commit (Continue when a merge or rebase stopped), else
// Publish Branch for a branch that tracks nothing, else Sync Changes when it is ahead or behind, else Commit, off.
function actionButton(repo) {
  const changed = repo.files.length + repo.staged.length > 0, idle = !changed && !repo.state, wide = { class: 'w-full justify-center' };
  if (idle && !repo.detached && !repo.upstream) return withId(M3.button({ label: 'Publish Branch', icon: 'cloud_upload', onClick: () => publishBranch(repo) }), 'scm-commit-button', wide);
  if (idle && repo.upstream && repo.ahead + repo.behind) return withId(M3.button({ label: `Sync Changes ${counts(repo)}`, icon: 'sync', onClick: () => sync(repo) }), 'scm-commit-button', wide);
  const commit = withId(M3.button({ label: repo.state ? 'Continue' : 'Commit', icon: 'check', disabled: idle, onClick: () => commitShown(repo) }), 'scm-commit-button', { class: 'flex-1 justify-center rounded-r-extra-small' });
  if (repo.state || repo.detached) return h('div', { class: 'flex' }, commit);
  const commitAnd = (e) => M3.menu({ label: 'Commit actions', items: [
    { label: 'Commit', icon: 'check', onClick: () => commitShown(repo) },
    { label: 'Commit & Push', icon: 'upload', onClick: async () => { if ((await commitShown(repo)).ok) gitDo(repo.repo, 'scm_push', {}, 'Push'); } },
    { label: 'Commit & Sync', icon: 'sync', onClick: async () => { if ((await commitShown(repo)).ok) sync(repo); } },
  ] }).open(e.currentTarget);
  return h('div', { class: 'flex gap-0.5' }, commit,
    withId(M3.iconButton({ icon: 'arrow_drop_down', label: 'Commit actions', variant: 'filled', disabled: idle, onClick: commitAnd }), 'scm-commit-more', { class: 'rounded-l-extra-small', 'aria-haspopup': 'menu' }));
}

function paintScm() {
  const repos = SC.repos, list = !!prefs.scmList, box = $('#grp-changes');
  const all = Array.isArray(repos) ? repos.reduce((n, r) => n + r.files.length + r.staged.length, 0) : 0;
  railBadge('scm', all && M3.countBadge({ count: all, role: 'info', label: plural(all, 'change') }));
  const fileRow = (repo, f, depth, staged) => {
    const name = f.path.split('/').pop(), dir = f.path.slice(0, -name.length - 1), there = f.letter !== 'D' && taskPath(repo.repo, f.path);
    return Tree.row(h('div', { class: `scm-file group/row s-${f.letter} text-on-surface current:bg-primary-container current:text-on-primary-container`, role: 'button', tabindex: 0, 'data-repo': repo.repo, 'data-path': f.path, 'data-letter': f.letter,
      'data-stage': staged ? 'staged' : 'changes', 'data-file': `${repo.repo}\n${f.path}`, title: `${f.path}${f.from ? ` (from ${f.from})` : ''} · ${LETTERS[f.letter] || f.letter}` },
    Files.iconFor(name), h('span', { class: 'scm-name min-w-0 shrink truncate', text: name }), list && dir && h('span', { class: 'scm-dir min-w-0 flex-1 truncate text-label-small text-on-surface-variant', text: dir }),
    h('span', { class: 'ml-auto flex shrink-0 items-center gap-1' },
      rowActs(there && rowAct('description', 'Open File', () => openFile(there)), ...fileActs(repo, [f], staged).map(actButton)),
      letterBadge(f.letter))), depth);
  };
  const group = (repo, staged, depth) => {
    const files = staged ? repo.staged : repo.files, row = (f, d) => fileRow(repo, f, d, staged);
    return list ? files.map((f) => row(f, depth)) : scmTree(files, staged ? `staged:${repo.repo}` : repo.repo, depth, row, (under) => groupActs(repo, under, staged));
  };
  // with something staged, Changes holds VS Code's two groups, Staged Changes first
  const changes = (repo) => (!repo.staged.length ? group(repo, false, 0) : [
    scmSection('scm:staged', 'Staged Changes', repo.staged.length, () => group(repo, true, 1), groupActs(repo, repo.staged, true, 'All ')),
    repo.files.length > 0 && scmSection('scm:unstaged', 'Changes', repo.files.length, () => group(repo, false, 1), groupActs(repo, repo.files, false, 'All '))]);
  const shown = Array.isArray(repos) && repos.length ? scmShown(repos) : null, count = shown && shown.files.length + shown.staged.length;
  keyed($('#grp-repos'), [repos, prefs.scmRepo], () => shown && repos.map((r) => repoRow(r, r === shown)));
  foldSum('changes', count ? plural(count, 'changed file') : '', true, count);
  keyed($('#changes-acts'), [repos, prefs.scmRepo], () => shown && !shown.staged.length && shown.files.length > 0 && groupActs(shown, shown.files, false, 'All '));
  const commitArea = box.querySelector(':scope > .scm-commit-area'), listArea = box.querySelector(':scope > .scm-list');
  keyed(commitArea, [shown && [shown.repo, shown.branch, shown.state, shown.upstream, shown.ahead, shown.behind, shown.detached, shown.error, count > 0]], () => shown && !shown.error && [messageField(shown), actionButton(shown)]);
  keyed(listArea, [repos, list, prefs.foldedDirs, prefs.scmRepo, S.st?.cwd], () => {
    if (!repos) return scmNote('Reading…');
    if (repos.error) return scmNote(repos.error);
    if (!shown) return scmNote('No repository in this task\'s folder.');
    if (shown.error) return scmNote(shown.error);
    return count ? changes(shown) : scmNote('No changes.');
  });
  markCurrent();
}

function onScmClick(e) {
  const pick = e.target.closest('[data-pick]'), fold = e.target.closest('[data-fold]'), file = e.target.closest('.scm-file');
  const more = e.target.closest('[data-repo-menu]');
  if (more) { e.stopPropagation(); return repoMenu(repoOf(more.dataset.repoMenu), more); }
  if (pick) { prefs.scmRepo = pick.dataset.pick; savePrefs(); return paintScm(); }
  if (fold) { prefs.foldedDirs[fold.dataset.fold] = !prefs.foldedDirs[fold.dataset.fold]; savePrefs(); return paintScm(); }
  if (file) return showDiff({ repo: file.dataset.repo, path: file.dataset.path, letter: file.dataset.letter, stage: file.dataset.stage || null });
  return null;
}

const Scm = { refresh: scmRefresh };
addEventListener('DOMContentLoaded', () => {
  $('#grp-changes').append(h('div', { class: 'scm-commit-area flex flex-col gap-2 px-5 py-2 empty:hidden' }), h('div', { class: 'scm-list' }));
  Tree.mount($('#grp-repos'));
  Tree.mount($('#grp-changes'));
  for (const el of [$('#grp-repos'), $('#grp-changes')]) {
    el.addEventListener('click', onScmClick);
    el.addEventListener('contextmenu', onScmMenu);
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('[role="button"]')) { e.preventDefault(); e.target.click(); } });
  }
  $('#scm-commit').addEventListener('click', () => { const r = shownRepo(); if (r) commitShown(r); });
  $('#scm-refresh').addEventListener('click', scmRefresh);
  $('#scm-more').addEventListener('click', (e) => { const r = shownRepo(); if (r) repoMenu(r, e.currentTarget, true); });
  addEventListener('focus', scmRefresh);  // a commit made in a terminal shows when the window is back in front
  Panes.reloads(['repos', 'changes'], scmRefresh);
});
