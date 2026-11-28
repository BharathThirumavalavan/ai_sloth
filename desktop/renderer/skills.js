'use strict';
// The Skills part: the skills the team's sessions load, one folder of plugin folders beside the settings file
// (skill/scripts/skills.py, asked through the bridge's skills_* calls). The side bar has a section per plugin folder,
// the user's own first (its + makes a skill), then Claude Code's bundled skills a preset turns on, read only. A skill
// opens as a tab: who uses it at the top, then its SKILL.md as a preview, or its text while Edit is pressed. The side
// bar's "Import from Claude Code" opens what ~/.claude has as a list to tick. Loaded after app.js and docs.js.

// list: skills.py list as the bridge gives it, null until read: { folder, own (the user's own plugin), plugins:
//   [{ plugin, folder, skills: [{ name, full, description, file, roles }] }], builtin: [{ name, on, by: [{ preset, role }] }] }
// open: an open skill's page by its full name (plugin:name): { text, file, usage, problems, draft (the text being
//   written, null while the preview shows), said (why a save was refused), asking (Remove waits for its yes) }
// naming: the name a new skill is being given, { value, problem }, else null
// imports: skills.py import --list, each row with its tick; null until read
const SK = { list: null, open: new Map(), naming: null, imports: null, importing: false };
const SAYS_WHEN = 'A save or an import reaches a session when it starts or restarts.';
const skillKey = (full) => `skill:${full}`;
const shownSkill = () => { const t = Tabs.active(); return t?.kind === 'skill' ? t.full : null; };
const skillState = (t) => SK.open.get(t.full);
const skillWriting = (t) => skillState(t)?.draft != null;
const skillAsking = (t) => !!skillState(t)?.asking;
// "zuper (builder, tester) · lean (coordinator)": who names a skill, a preset at a time
const byPreset = (rows) => [...new Set(rows.map((r) => r.preset))].map((p) => `${p} (${rows.filter((r) => r.preset === p).map((r) => r.role).join(', ')})`);

// ---- the side bar ----------------------------------------------------------------------------------------------
async function refreshSkills() {
  const r = await api.call('skills_list', {});
  SK.list = r.problems ? { plugins: [], builtin: [], problems: r.problems } : r;
  paintSkills();
}

function skillSection(p) {
  const own = p.plugin === SK.list.own;
  return h('section', { class: 'group', 'data-group': `skills:${p.plugin}` },
    h('div', { class: 'side-title' },
      h('button', { class: 'fold', 'aria-expanded': 'true' }, h('span', { class: 'arrow' }),
        h('span', { class: 'fold-name', text: p.plugin, title: own ? `Your own skills: ${p.folder}` : p.folder }), h('span', { class: 'fold-sum' })),
      own ? h('button', { class: 'add', 'data-skill-new': true, 'aria-label': 'New skill', title: 'New skill of your own' }, Files.icon('plus')) : null),
    h('div', { class: 'fold-body pane-body' }, h('div', { class: 'fold-inner plain-list' })));
}

// The + asks the name in place, as VS Code's Explorer asks a new file's: Enter makes it, Esc gives up.
function namingRow() {
  const input = h('input', { class: 'fv-name', type: 'text', spellcheck: 'false', autocomplete: 'off', 'aria-label': 'Name of the new skill', placeholder: 'small letters, digits and dashes' });
  input.value = SK.naming.value;
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); makeSkill(input.value.trim()); } else if (e.key === 'Escape') { SK.naming = null; paintSkills(); }
  });
  input.addEventListener('blur', () => { if (input.isConnected && SK.naming && !input.value.trim()) { SK.naming = null; paintSkills(); } });
  requestAnimationFrame(() => input.focus());
  return h('div', { class: 'skill-naming flex flex-col gap-1 pt-0.5 pr-2 pb-1 pl-6.5' }, input, SK.naming.problem ? h('div', { class: 'skill-problem text-xs text-red', role: 'alert', text: SK.naming.problem }) : null);
}

function paintSkills() {
  const plugins = SK.list?.plugins || [], ids = new Set(plugins.map((p) => `skills:${p.plugin}`));
  for (const g of document.querySelectorAll('#side-scroll .group[data-group^="skills:"]')) if (!ids.has(g.dataset.group)) g.remove();
  let next = $('#side-scroll .group[data-group="builtin"]');  // each folder's section sits just before the one after it
  for (const p of [...plugins].reverse()) {
    const id = `skills:${p.plugin}`, own = p.plugin === SK.list.own;
    let g = document.querySelector(`#side-scroll .group[data-group="${CSS.escape(id)}"]`);
    if (!g) { g = skillSection(p); wireFold(g); Panes.adopt(g); }
    if (g.nextElementSibling !== next) next.before(g);
    next = g;
    foldSum(id, p.skills.length ? plural(p.skills.length, 'skill') : '', true);
    const naming = own ? SK.naming : null;
    keyed(g.querySelector('.fold-inner'), [p.skills, naming], () => [naming ? namingRow() : null,
      p.skills.map((s) => h('button', { class: 'row skill-row', 'data-skill': s.full, title: s.description ? `${s.full}: ${s.description}` : s.full },
        h('span', { class: 'grow', text: s.name }), s.roles ? h('span', { class: 'skill-roles shrink-0 text-xs text-dim', text: plural(s.roles, 'role') }) : null)),
      p.skills.length || naming ? null : h('div', { class: 'quiet pad-none', text: own ? 'None yet: + makes one.' : 'No skills in this folder.' })]);
  }
  // Claude Code's own skills are no files: a session gets one only when its preset names it
  const on = (SK.list?.builtin || []).filter((b) => b.on), problems = SK.list?.problems || [];
  foldSum('builtin', on.length ? `${on.length} on` : '', true);
  keyed($('#grp-builtin'), [on, problems, !!SK.list], () => [
    problems.map((p) => h('div', { class: 'quiet rule-problems', text: p })),
    on.map((b) => h('div', { class: 'row skill-row cursor-default', 'data-builtin': b.name, title: `${b.name}: turned on by ${byPreset(b.by).join(' · ')}. Read only` },
      h('span', { class: 'grow', text: b.name }), h('span', { class: 'skill-roles shrink-0 text-xs text-dim', text: plural(b.by.length, 'role') }))),
    SK.list && !on.length && !problems.length ? h('div', { class: 'quiet pad-none', text: 'None is on: a preset turns one on by naming it.' }) : null]);
  skillExtras();
  markSkill();
  if (S.st) paintSideBar();
}

// The filter box above the first skills section, "Read only" on Claude Code's section, and Import from Claude Code under the last one:
// each lives inside a section, so each shows and hides with the Skills part.
function skillExtras() {
  const first = $('#side-scroll .group[data-group^="skills:"]'), builtin = $('#side-scroll .group[data-group="builtin"]');
  if (first && !$('#skills-filter')) {
    const box = h('input', { id: 'skills-filter', type: 'text', class: 'mx-2 mt-1.5 mb-1 h-6.5 rounded-md border border-edge bg-ground px-2 text-ink outline-none focus:border-teal', spellcheck: 'false', autocomplete: 'off', placeholder: 'Filter skills…', 'aria-label': 'Filter skills' });
    box.addEventListener('input', filterSkills);
    first.prepend(box);
  } else if (first && $('#skills-filter').parentElement !== first) first.prepend($('#skills-filter'));
  if (!builtin.querySelector('.skill-readonly')) builtin.querySelector('.fold-name').after(h('span', { class: 'skill-readonly ml-2 rounded-sm bg-band px-1.5 text-xs uppercase text-dim', text: 'Read only' }));
  if (!$('#skills-import-foot')) {
    const b = h('button', { id: 'skills-import-foot', type: 'button', class: 'mx-2 my-2 h-7 rounded-md border border-edge text-xs text-body hover:bg-band hover:text-ink', text: 'Import from Claude Code' });
    b.addEventListener('click', () => $('#skills-import-open').click());
    builtin.append(b);
  }
  filterSkills();
}
const filterSkills = () => {
  const q = ($('#skills-filter')?.value || '').trim().toLowerCase();
  for (const r of document.querySelectorAll('#side-scroll .skill-row')) r.hidden = !!q && !`${r.dataset.skill || r.dataset.builtin} ${r.title}`.toLowerCase().includes(q);
};

const markSkill = () => { const f = shownSkill(); for (const r of document.querySelectorAll('#side-scroll [data-skill]')) r.classList.toggle('current', r.dataset.skill === f); };

async function makeSkill(name) {
  SK.naming.value = name;
  const r = await api.call('skill_new', { name });
  if (r.problems) { SK.naming = { value: name, problem: r.problems.join(' ') }; paintSkills(); return; }
  SK.naming = null;
  await refreshSkills();
  openSkill(r.made, true);
}

// A click opens the skill's tab, read again unless edits wait there. edit: opened with its text in the box.
function openSkill(full, edit = false) {
  if (SK.open.get(full)?.draft == null || !Layout.groupOf(S.layout, skillKey(full))) SK.open.set(full, { edit });
  Tabs.open({ kind: 'skill', key: skillKey(full), full });
}

// ---- a skill's tab -----------------------------------------------------------------------------------------------
async function readSkill(full, s) {
  const [r, u] = await Promise.all([api.call('skill_read', { skill: full }), api.call('skill_usage', { skill: full })]);
  Object.assign(s, { text: r.text ?? null, file: r.file, problems: r.problems || null, usage: u.problems ? null : u, read: true });
  if (s.edit && s.text != null) s.draft = s.text;
  Tabs.repaint(skillKey(full));
}

// Who uses it, worked out by the engine when the tab opens: never written into the SKILL.md.
function usesBox(full, s) {
  const u = s.usage, kv = (k, v) => h('div', { class: 'kv flex min-w-0 flex-col gap-1' }, h('span', { class: 'k text-xs uppercase text-dim', text: k }), h('span', { class: 'text-body', text: v }));
  return h('div', { class: 'skill-uses mx-6 mt-3.5 grid shrink-0 grid-cols-3 gap-x-4 gap-y-2 rounded-lg bg-card px-3.5 py-2.5 text-xs text-body', 'aria-label': 'Who uses it' }, h('span', { class: 'section-label col-span-3', text: 'Who uses it' }),
    !u ? h('div', { class: 'col-span-3', text: 'Who uses it could not be read.' }) : [
      kv('Named by', u.named_by.length ? byPreset(u.named_by).join(' · ') : 'No preset names it.'),
      kv('Required by', u.required_by.length ? u.required_by.map((r) => `${r.preset}: ${r.reports.join(', ')} must name it`).join(' · ') : 'No report rule requires it.'),
      u.used.length ? h('div', { class: 'md skill-used col-span-3' }, h('table', {}, h('thead', {}, h('tr', {}, ['Task', 'Session', 'Calls', 'Last'].map((t) => h('th', { text: t })))),
        h('tbody', {}, u.used.map((c) => h('tr', {}, [c.task, c.role, String(c.calls), c.last ? hm(c.last) : ''].map((t) => h('td', { text: t })))))))
        : kv('Called', 'No session of a task here has called it yet.')],
    h('div', { class: 'skill-when col-span-3 text-dim', text: SAYS_WHEN }));
}

// The front matter shows as what it is, a block of YAML, as GitHub shows it.
function skillPreview(text) {
  const el = h('div', { class: 'fv-md md' }, MD.markdown(text.replace(/^---\n([\s\S]*?)\n---\n?/, '```yaml\n$1\n```\n')).map((n) => Files.dom(n)));
  colourPreview(el);
  return h('div', { class: 'skill-body min-h-0 flex-1 overflow-auto' }, el);
}

function skillWriter(full, s) {
  const text = h('textarea', { class: 'fv-edit', spellcheck: 'false', wrap: 'soft', 'aria-label': `The text of ${full}` });
  text.value = s.draft;
  text.addEventListener('input', () => { const was = skillDirty(s); s.draft = text.value; if (was !== skillDirty(s)) Tabs.paint(); });
  text.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== 's') return;
    e.preventDefault();
    e.stopPropagation();
    saveSkill(full);
  });
  requestAnimationFrame(() => text.focus({ preventScroll: true }));
  return h('form', { class: 'fv fv-form skill-form', 'aria-label': `Edit ${full}`, onsubmit: (e) => { e.preventDefault(); saveSkill(full); } },
    h('div', { class: 'fv-body fv-edit-box' }, text),
    h('div', { class: 'fv-foot' }, h('span', { class: 'fv-said-line bad', role: 'alert', text: s.said || '' }),
      h('button', { type: 'button', class: 'st-btn', text: 'Cancel', title: 'Cancel: drop the edits', onclick: () => editSkill(full, false) }),
      h('button', { type: 'submit', class: 'st-btn st-save', text: 'Save', title: 'Save (ctrl+s)' })));
}
const skillDirty = (s) => s?.draft != null && s.draft !== s.text;

function removeQuestion(full, s) {
  const named = byPreset(s.usage?.named_by || []);
  return `Remove ${full}?${named.length ? ` Still named by ${named.join(' · ')}: those sessions start without it.` : ' No preset names it.'}`;
}

function paintSkillTab(t, host) {
  let s = SK.open.get(t.full);
  if (!s) SK.open.set(t.full, s = {});
  if (!s.read && !s.reading) { s.reading = true; readSkill(t.full, s); }
  markSkill();
  if (s.text == null) return host.replaceChildren(h('div', { class: 'empty', text: s.problems ? s.problems.join(' ') : '' }));
  return host.replaceChildren(h('div', { class: 'skill-page flex min-h-0 flex-1 flex-col' }, s.asking ? h('div', { class: 'skill-asking mx-6 mt-3.5 shrink-0 text-xs text-red', role: 'alert', text: removeQuestion(t.full, s) }) : null,
    usesBox(t.full, s), s.draft == null ? skillPreview(s.text) : skillWriter(t.full, s)));
}

function editSkill(full, on) {
  const s = SK.open.get(full);
  Object.assign(s, { draft: on ? s.text : null, said: '', asking: false });
  Tabs.repaint(skillKey(full));
}

async function saveSkill(full) {
  const s = SK.open.get(full);
  if (s?.draft == null) return;
  const r = await api.call('skill_save', { skill: full, text: s.draft });
  if (r.problems) { s.said = `Not saved: ${r.problems.join(' ')}`; Tabs.repaint(skillKey(full)); return; }
  Object.assign(s, { text: s.draft, draft: null, said: '' });
  status(`✓ Saved ${full}. ${SAYS_WHEN}`, 'ok');
  Tabs.repaint(skillKey(full));
  refreshSkills();  // its description may have changed
}

async function removeSkill(full) {
  const r = await api.call('skill_remove', { skill: full });
  if (r.problems) { SK.open.get(full).asking = false; Tabs.repaint(skillKey(full)); status(`✗ ${r.problems.join(' ')}`, 'bad'); return; }
  const still = byPreset(r.still_named_by);
  SK.open.delete(full);
  const g = Layout.groupOf(S.layout, skillKey(full));
  if (g) Tabs.close(skillKey(full), g.id);
  status(`✓ Removed ${full}; its copy is kept in the skills folder's .prev.${still.length ? ` Still named by ${still.join(' · ')}.` : ''}`, 'ok');
  refreshSkills();
}

Tabs.register('skill', { view: 'skill', name: (t) => t.full.split(':')[1], note: (t) => t.full.split(':')[0], title: (t) => `${t.full}: its SKILL.md`,
  icon: () => Files.iconFor('SKILL.md'), paint: (t, { host }) => paintSkillTab(t, host), dirty: (t) => skillDirty(skillState(t)),
  reveal: () => setLayout({ ...S.layout, activity: 'skills', sideOpen: true }) });
// Remove asks first: a red tick does it, a cross keeps it, in the same place; the yes names the presets that still name it.
Tabs.action({ id: 'skill-remove', kind: 'skill', order: 20, icon: 'trash', title: 'Remove this skill', when: (t) => skillState(t)?.text != null && !skillWriting(t) && !skillAsking(t),
  run: (t) => { skillState(t).asking = true; Tabs.repaint(t.key); } });
Tabs.action({ id: 'skill-remove-yes', kind: 'skill', order: 20, icon: 'tick', when: skillAsking, run: (t) => removeSkill(t.full),
  title: (t) => { const named = byPreset(skillState(t)?.usage?.named_by || []); return `Yes, remove it${named.length ? `: still named by ${named.join(' · ')}` : ''}`; } });
Tabs.action({ id: 'skill-remove-no', kind: 'skill', order: 21, icon: 'close', title: 'No, keep it as it is', when: skillAsking, run: (t) => { skillState(t).asking = false; Tabs.repaint(t.key); } });
Tabs.action({ id: 'skill-edit', kind: 'skill', order: 30, icon: 'edit', title: 'Edit this skill', when: (t) => !skillAsking(t), pressed: skillWriting,
  disabled: (t) => skillState(t)?.text == null, run: (t) => editSkill(t.full, !skillWriting(t)) });

// ---- Import from Claude Code: what ~/.claude has, the usual ones not here yet ticked -------------------------------
async function readImports() {
  if (SK.importing) return;
  SK.importing = true;
  const r = await api.call('skills_import_list', {});
  SK.importing = false;
  SK.imports = Array.isArray(r) ? r.map((x) => ({ ...x, tick: x.ticked && !x.here })) : { problems: r.problems || ['What Claude Code has could not be read.'] };
  Tabs.repaint('skill-import');
}

function paintImport(host) {
  if (!SK.imports) { readImports(); return host.replaceChildren(h('div', { class: 'empty', text: 'Reading what Claude Code has…' })); }
  if (SK.imports.problems) return host.replaceChildren(h('div', { class: 'empty', text: SK.imports.problems.join(' ') }));
  const rows = SK.imports, go = h('button', { type: 'button', class: 'st-btn st-save', onclick: () => importSkills() });
  const count = () => { const n = rows.filter((r) => r.tick).length; go.textContent = n ? `Import ${n}` : 'Import'; go.disabled = !n; };
  const tick = (r) => h('input', { type: 'checkbox', class: 'm-0 size-3.75 shrink-0 accent-teal', checked: r.tick, onchange: (e) => { r.tick = e.target.checked; count(); } });
  host.replaceChildren(h('div', { class: 'skill-import flex min-h-0 flex-1 flex-col' },
    h('div', { class: 'import-list plain-list min-h-0 flex-1 overflow-auto px-4 py-2.5' }, rows.length ? rows.map((r) => h('label', { class: 'row import-row cursor-pointer hover:bg-card', 'data-import': r.name, title: `${r.name}, copied as ${r.skill}` }, tick(r),
      h('span', { class: 'import-name shrink-0 grow-0 basis-1/3 truncate text-ink', text: r.name }), h('span', { class: 'import-desc min-w-0 flex-1 truncate text-xs text-dim', text: r.description }), r.here ? h('span', { class: 'skill-roles shrink-0 text-xs text-dim', text: 'here already' }) : null))
      : h('div', { class: 'empty', text: 'Claude Code has no skills here: none in ~/.claude/skills or its plugins.' })),
    h('div', { class: 'fv-foot' }, h('span', { class: 'fv-said-line', text: `One already here is kept as it is. ${SAYS_WHEN}` }), go)));
  return count();
}
Tabs.register('skill-import', { view: 'skill-import', name: () => 'Import from Claude Code', title: () => 'The skills Claude Code has (~/.claude), to copy into the ones sessions load',
  icon: () => Files.icon('list'), paint: (t, { host }) => paintImport(host) });

async function importSkills() {
  const r = await api.call('skills_import', { names: SK.imports.filter((x) => x.tick).map((x) => x.name) });
  if (r.problems) { status(`✗ ${r.problems.join(' ')}`, 'bad'); return; }
  const said = [r.copied.length && `copied ${plural(r.copied.length, 'skill')}`, r.kept.length && `${r.kept.length} here already, kept`,
    r.missing.length && `${r.missing.length} not found`, r.presets_changed.length && `presets ${r.presets_changed.join(', ')} now name them by their folder`].filter(Boolean);
  status(`✓ Import: ${said.join('; ')}. ${SAYS_WHEN}`, 'ok');
  SK.imports = null;
  Tabs.repaint('skill-import');
  refreshSkills();
}

function wireSkills() {
  $('#side-scroll').addEventListener('click', (e) => {
    const add = e.target.closest('[data-skill-new]'), row = e.target.closest('[data-skill]');
    if (add) { SK.naming = { value: '', problem: '' }; paintSkills(); } else if (row) openSkill(row.dataset.skill);
  });
  $('#skills-import-open').addEventListener('click', () => { SK.imports = null; Tabs.open({ kind: 'skill-import', key: 'skill-import' }); });
  $('#activity [data-activity="skills"]').addEventListener('click', refreshSkills);  // read again: the folder may have changed on disk
  refreshSkills();
}
