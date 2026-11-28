'use strict';
// It only shows: no stage, commit, push or discard here, because the sessions work in these folders and commits go
// through approval cards.

const SC = { repos: null, graphs: {}, open: {}, files: {}, asked: 0, tables: new Set() };
const LETTERS = { M: 'Modified', A: 'Added', D: 'Deleted', R: 'Renamed', U: 'Untracked', C: 'Conflict' };
const LETTER_ROLE = { M: 'warn', A: 'success', U: 'success', D: 'fail', R: 'info', C: 'fail' };
const letterBadge = (letter) => withId(M3.statusBadge({ role: LETTER_ROLE[letter] || 'neutral', label: letter, icon: null, small: true }), null, { class: 'scm-letter' });
const scmNote = (text) => h('div', { class: 'px-5 py-1 text-body-small text-on-surface-variant', text });
const GRAPH_ROW = 'state-layer mx-2 flex h-7 shrink-0 cursor-pointer select-none items-center gap-1 rounded-full pr-3 font-sans text-label-large text-on-surface-variant current:bg-primary-container current:text-on-primary-container';

async function scmRefresh() {
  const asked = ++SC.asked, r = await api.call('scm');
  if (asked !== SC.asked) return;
  SC.repos = r.error ? { error: r.error } : r.repos;
  await Promise.all((SC.repos.error ? [] : SC.repos).map(async (repo) => {
    const g = await api.call('graph', { repo: repo.repo });
    SC.graphs[repo.repo] = g.error ? { error: g.error } : g.commits;
  }));
  if (asked === SC.asked) { paintScm(); paintGraph(); }
}

// Files as VS Code's tree: folders first, then files, a folder with one folder in it shown as one row ("src/lib").
// key: the list they are in; a folder is folded under it ("<key>:<folder>"), as its row's click sets.
function scmTree(files, key, depth, fileRow) {
  const top = { dirs: {}, files: [] };
  for (const f of files) {
    let at = top;
    for (const d of f.path.split('/').slice(0, -1)) at = at.dirs[d] = at.dirs[d] || { dirs: {}, files: [] };
    at.files.push(f);
  }
  const rows = (node, d, prefix) => [
    ...Object.keys(node.dirs).sort().flatMap((name) => {
      let label = name, sub = node.dirs[name], path = `${prefix}${name}`;
      while (!sub.files.length && Object.keys(sub.dirs).length === 1) { const [only] = Object.keys(sub.dirs); label += `/${only}`; path += `/${only}`; sub = sub.dirs[only]; }
      const fold = `${key}:${path}`, open = !prefs.foldedDirs[fold];
      return [Tree.row(h('div', { class: 'scm-dir-row text-on-surface', role: 'button', tabindex: 0, 'data-fold': fold }, Files.iconFor(label.split('/').pop(), true, open), h('span', { class: 'min-w-0 flex-1 truncate', text: label })), d, open),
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

// A part of the view, as VS Code's Repositories and Changes: a row that folds, its count, its rows under it.
function scmSection(key, title, count, rows) {
  const open = !prefs.foldedDirs[key];
  return [Tree.row(h('div', { class: 'scm-part text-label-large-emphasized text-on-surface', role: 'button', tabindex: 0, 'data-fold': key }, h('span', { class: 'min-w-0 flex-1 truncate', text: title }),
    count != null && withId(M3.countBadge({ count, role: 'neutral', label: plural(count, 'file') }), null, { class: 'scm-count' })), 0, open),
  open && Tree.kids(h('div', {}, rows()), 1)];
}

function repoRow(repo, shown) {
  const sync = repo.ahead + repo.behind > 0;
  return Tree.row(h('div', { class: `scm-repo text-on-surface current:bg-primary-container current:text-on-primary-container${shown ? ' current' : ''}`, role: 'button', tabindex: 0, 'data-pick': repo.repo,
    title: `${repo.repo} · ${repo.branch}${sync ? ` · ${repo.behind} to pull, ${repo.ahead} to push` : ''}` },
  M3.icon('folder', { size: 18 }), h('span', { class: 'scm-repo-name max-w-28 shrink-0 truncate', text: repo.name }),
  h('span', { class: 'scm-repo-path min-w-8 flex-1 truncate text-label-small text-on-surface-variant', text: repo.short }),
  h('span', { class: 'flex min-w-0 shrink items-center gap-1 overflow-hidden' },
    withId(M3.statusBadge({ role: 'info', label: `${repo.branch}${repo.files.length ? '*' : ''}`, icon: 'fork_right', small: true }), null, { class: 'scm-branch' }),
    sync && withId(M3.statusBadge({ role: 'neutral', label: [repo.behind && `${repo.behind}↓`, repo.ahead && `${repo.ahead}↑`].filter(Boolean).join(' '), icon: null, small: true }), null, { class: 'scm-sync' }))), 1);
}

function paintScm() {
  const repos = SC.repos, list = !!prefs.scmList, box = $('#grp-changes');
  const all = Array.isArray(repos) ? repos.reduce((n, r) => n + r.files.length, 0) : 0;
  railBadge('scm', all && M3.countBadge({ count: all, role: 'info', label: plural(all, 'change') }));
  foldSum('changes', all ? plural(all, 'change') : '', true);
  keyed($('#scm-view'), list, () => M3.icon(list ? 'account_tree' : 'list', { size: 16 }));
  $('#scm-view').title = $('#scm-view').ariaLabel = list ? 'View as Tree' : 'View as List';
  const act = (icon, label, data) => withId(M3.iconButton({ icon, label }), null, { class: 'scm-act', ...data });
  const fileRow = (repo, f, depth) => {
    const name = f.path.split('/').pop(), dir = f.path.slice(0, -name.length - 1), there = f.letter !== 'D' && taskPath(repo.repo, f.path);
    return Tree.row(h('div', { class: `scm-file group/row s-${f.letter} text-on-surface current:bg-primary-container current:text-on-primary-container`, role: 'button', tabindex: 0, 'data-repo': repo.repo, 'data-path': f.path, 'data-letter': f.letter,
      'data-file': `${repo.repo}\n${f.path}`, title: `${f.path}${f.from ? ` (from ${f.from})` : ''} · ${LETTERS[f.letter] || f.letter}` },
    Files.iconFor(name), h('span', { class: 'scm-name min-w-0 shrink truncate', text: name }), list && dir && h('span', { class: 'scm-dir min-w-0 flex-1 truncate text-label-small text-on-surface-variant', text: dir }),
    h('span', { class: 'ml-auto flex shrink-0 items-center gap-1' },
      h('span', { class: 'scm-acts hidden group-hover/row:flex group-focus-within/row:flex' }, there && act('description', 'Open File', { 'data-open': there }), act('difference', 'Open Changes', { 'data-changes': '' })),
      letterBadge(f.letter))), depth);
  };
  const changes = (repo) => (!repo.files.length ? scmNote('No changes.')
    : list ? repo.files.map((f) => fileRow(repo, f, 1)) : scmTree(repo.files, repo.repo, 1, (f, d) => fileRow(repo, f, d)));
  keyed(box, [repos, list, prefs.foldedDirs, prefs.scmRepo, S.st?.cwd], () => {
    if (!repos) return scmNote('Reading…');
    if (repos.error) return scmNote(repos.error);
    if (!repos.length) return scmNote('No repository in this task\'s folder.');
    const shown = scmShown(repos);
    return [scmSection('scm:repositories', 'Repositories', null, () => repos.map((r) => repoRow(r, r === shown))),
      scmSection('scm:changes', 'Changes', shown.files.length, () => changes(shown))];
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
  const repos = Array.isArray(SC.repos) ? SC.repos : [];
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
  const open = e.target.closest('[data-open]'), pick = e.target.closest('[data-pick]'), fold = e.target.closest('[data-fold]'), file = e.target.closest('.scm-file'), commit = e.target.closest('.scm-commit');
  if (open) { e.stopPropagation(); return openFile(open.dataset.open); }
  if (pick) { prefs.scmRepo = pick.dataset.pick; savePrefs(); return paintScm(); }
  if (fold) { prefs.foldedDirs[fold.dataset.fold] = !prefs.foldedDirs[fold.dataset.fold]; savePrefs(); return paintScm(); }
  if (file) return showDiff({ repo: file.dataset.repo, path: file.dataset.path, letter: file.dataset.letter, commit: file.dataset.commit || null });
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
  Tree.mount($('#grp-changes'));
  for (const el of [$('#grp-changes'), $('#grp-graph')]) {
    el.addEventListener('click', onScmClick);
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('[role="button"]')) { e.preventDefault(); e.target.click(); } });
  }
  $('#scm-view').addEventListener('click', () => { prefs.scmList = !prefs.scmList; savePrefs(); paintScm(); });
  // beside the part's other title action, where VS Code shows Git Graph's own
  $('#scm-view').after(h('button', { type: 'button', class: 'add', id: 'scm-graph-open', 'aria-label': 'Open Graph', title: 'Open Graph: every commit as a table, in a tab', onclick: openGraph }, M3.icon('commit', { size: 16 })));
  addEventListener('focus', scmRefresh);  // a commit made in a terminal shows when the window is back in front
});
