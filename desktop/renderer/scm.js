'use strict';
// The Source Control part of the side bar, as VS Code's: a row per repository when the task has two or more, then
// each one's Staged Changes and Changes (a count each), the files as a tree of folders (tree.js) or as a list, each
// file's name in its status colour and its letter at its right; under the pointer, Open File and Open Changes. A click
// opens the change in the diff editor. Under it, the Graph: the branch's commits on VS Code's lanes (scmHistory.ts),
// each with its subject and its branch and tag labels; a click shows the commit's files. "Open Graph" at the part's
// title opens all of it as a Git Graph table in a tab (mountGraph). It only shows: no stage, commit, push or discard
// here, because the sessions work in these folders. Read through the bridge (scm, graph, commit_files). Loaded after
// app.js and docs.js.

const SC = { repos: null, graphs: {}, open: {}, files: {}, asked: 0, tables: new Set() };
const LETTERS = { M: 'Modified', A: 'Added', D: 'Deleted', R: 'Renamed', U: 'Untracked', C: 'Conflict' };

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
      return [Tree.row(h('div', { class: 'row scm-dir-row', role: 'button', tabindex: 0, 'data-fold': fold }, Files.iconFor(label.split('/').pop(), true, open), h('span', { class: 'grow', text: label })), d, open),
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

function paintScm() {
  const repos = SC.repos, list = !!prefs.scmList, box = $('#grp-changes');
  const all = Array.isArray(repos) ? repos.reduce((n, r) => n + r.staged.length + r.changes.length, 0) : 0;
  const badge = $('#activity [data-activity="scm"] .act-count');
  badge.hidden = !all;
  badge.textContent = all > 99 ? '99+' : String(all);
  foldSum('changes', all ? plural(all, 'change') : '', true);
  keyed($('#scm-view'), list, () => Files.icon(list ? 'branch' : 'list'));
  $('#scm-view').title = $('#scm-view').ariaLabel = list ? 'View as Tree' : 'View as List';
  const act = (icon, label, data) => h('button', { type: 'button', class: 'scm-act', 'aria-label': label, title: label, ...data }, Files.icon(icon));
  const fileRow = (repo, f, stage, depth) => {
    const name = f.path.split('/').pop(), dir = f.path.slice(0, -name.length - 1), there = f.letter !== 'D' && taskPath(repo.repo, f.path);
    return Tree.row(h('div', { class: `row scm-file s-${f.letter}`, role: 'button', tabindex: 0, 'data-repo': repo.repo, 'data-path': f.path, 'data-letter': f.letter, 'data-stage': stage,
      'data-file': `${repo.repo}\n${f.path}`, title: `${f.path}${f.from ? ` (from ${f.from})` : ''} · ${LETTERS[f.letter] || f.letter}` },
    Files.iconFor(name), h('span', { class: 'scm-name', text: name }), list && dir && h('span', { class: 'scm-dir', text: dir }),
    h('span', { class: 'scm-acts' }, there && act('go-file', 'Open File', { 'data-open': there }), act('compare', 'Open Changes', { 'data-changes': '' })),
    h('span', { class: 'scm-letter', text: f.letter })), depth);
  };
  const part = (repo, title, files, stage, depth) => {
    const key = `${repo.repo}#${stage}`, open = !prefs.foldedDirs[key];
    return files.length ? [Tree.row(h('div', { class: 'row scm-part', role: 'button', tabindex: 0, 'data-fold': key }, h('span', { class: 'grow', text: title }), h('span', { class: 'scm-count', text: String(files.length) })), depth, open),
      open && Tree.kids(h('div', {}, list ? files.map((f) => fileRow(repo, f, stage, depth + 1)) : scmTree(files, key, depth + 1, (f, d) => fileRow(repo, f, stage, d))), depth + 1)] : [];
  };
  const parts = (repo, depth) => [part(repo, 'Staged Changes', repo.staged, 'staged', depth), part(repo, 'Changes', repo.changes, 'changes', depth),
    !repo.staged.length && !repo.changes.length && h('div', { class: 'quiet', text: 'No changes.' })];
  keyed(box, [repos, list, prefs.foldedDirs, S.st?.cwd], () => (!repos ? h('div', { class: 'quiet', text: 'Reading…' })
    : repos.error ? h('div', { class: 'quiet', text: repos.error })
      : !repos.length ? h('div', { class: 'quiet', text: 'No repository in this task\'s folder.' })
        : repos.length === 1 ? parts(repos[0], 0)
          : repos.map((repo) => {
            const open = !prefs.foldedDirs[repo.repo];
            return [Tree.row(h('div', { class: 'row scm-repo', role: 'button', tabindex: 0, 'data-fold': repo.repo, title: repo.repo },
              Files.iconFor(repo.name, true, open), h('span', { class: 'grow', text: repo.name }), h('span', { class: 'scm-branch' }, Files.icon('branch'), repo.branch)), 0, open),
            open && Tree.kids(h('div', {}, parts(repo, 1)), 1)];
          })));
  markCurrent();
}

// ---- the graph: VS Code's Source Control Graph (scmHistory.ts), its lanes and sizes ------------------------------
// Each commit's lanes in and out: the commit each lane waits for and the lane's colour. Lane colours from DESIGN.md.
const LANE_W = 11, LANE_H = 22, CURVE = 5, DOT = 4, LANE_COLOURS = ['--accent-text', '--amber', '--green', '--aqua', '--red', '--dim2'];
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

// A branch or tag label in VS Code's colours: local branches blue, remote ones purple. In the side bar, as there, the
// first one is named and the others are their icon alone (the name in the tooltip); the table names them all.
// shortcut: the bridge gives refs as bare names, so a remote is told by its usual names and a tag looks like a local
// branch; the graph call should return each ref's kind when this matters.
const refKind = (ref) => (/^(origin|upstream)\//.test(ref) ? 'remote' : 'local');
const refLabels = (refs, all = false) => (refs || []).map((ref, i) => h('span', { class: `scm-ref ${refKind(ref)}`, title: ref }, Files.icon('branch'), (all || !i) && h('span', { text: ref })));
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
    if (commits.error) return h('div', { class: 'quiet', text: commits.error });
    return [repos.length > 1 && h('div', { class: 'section-label scm-graph-repo', text: repo.name }),
      swimlanes(commits).map((r) => {
        const key = `${repo.repo}@${r.c.hash}`, opened = SC.open[key], files = SC.files[key];
        return [h('div', { class: `row scm-commit${opened ? ' current' : ''}`, role: 'button', tabindex: 0, 'aria-expanded': String(!!opened), 'data-commit': r.c.hash, 'data-repo': repo.repo, title: commitTitle(r.c) },
          laneSvg(r), h('span', { class: 'scm-subject', text: r.c.subject }), refLabels(r.c.refs)),
        opened && (!files ? h('div', { class: 'quiet', text: 'Reading…' }) : files.error ? h('div', { class: 'quiet', text: files.error })
          : files.map((f) => h('div', { class: `row scm-file scm-commit-file s-${f.letter}`, role: 'button', tabindex: 0, 'data-repo': repo.repo, 'data-path': f.path, 'data-letter': f.letter,
            'data-commit': r.c.hash, title: f.path }, laneRest(r), Files.iconFor(f.path.split('/').pop()), h('span', { class: 'scm-name', text: f.path.split('/').pop() }),
          h('span', { class: 'scm-dir', text: f.path.split('/').slice(0, -1).join('/') }), h('span', { class: 'scm-letter', text: f.letter }))))];
      })];
  }));
  for (const el of SC.tables) if (el.isConnected) paintTable(el); else SC.tables.delete(el);
}

// ---- the Git Graph table, as the Git Graph extension shows it: Graph, Description with its labels, Date, Author,
// Commit. mountGraph(el) draws it in el (a tab's page) and keeps it fresh while el is on the page.
function paintTable(el) {
  const repos = Array.isArray(SC.repos) ? SC.repos : [];
  const cell = (cls, ...kids) => h('td', { class: cls }, ...kids);
  keyed(el, [repos.map((r) => r.repo), SC.graphs], () => h('div', { class: 'gg' }, !repos.length ? h('div', { class: 'quiet', text: SC.repos?.error || 'Reading…' }) : repos.map((repo) => {
    const commits = SC.graphs[repo.repo];
    if (!commits || commits.error) return h('div', { class: 'quiet', text: commits?.error || 'Reading…' });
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
  const open = e.target.closest('[data-open]'), fold = e.target.closest('[data-fold]'), file = e.target.closest('.scm-file'), commit = e.target.closest('.scm-commit');
  if (open) { e.stopPropagation(); return openFile(open.dataset.open); }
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
  Tree.mount($('#grp-changes'));
  for (const el of [$('#grp-changes'), $('#grp-graph')]) {
    el.addEventListener('click', onScmClick);
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('[role="button"]')) { e.preventDefault(); e.target.click(); } });
  }
  $('#scm-view').addEventListener('click', () => { prefs.scmList = !prefs.scmList; savePrefs(); paintScm(); });
  // beside the part's other title action, where VS Code shows Git Graph's own
  $('#scm-view').after(h('button', { type: 'button', class: 'add', id: 'scm-graph-open', 'aria-label': 'Open Graph', title: 'Open Graph: every commit as a table, in a tab', onclick: openGraph }, Files.icon('graph')));
  addEventListener('focus', scmRefresh);  // a commit made in a terminal shows when the window is back in front
});
