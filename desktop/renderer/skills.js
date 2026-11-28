'use strict';
// The Skills part: the skills the team's sessions load, one folder of plugin folders beside the settings file
// (skill/scripts/skills.py, asked through the bridge's skills_* calls). The side bar has a section per plugin folder,
// the user's own first (its + makes a skill), then Claude Code's bundled skills a preset turns on, read only. A skill
// opens as a tab: who uses it at the top, a chip per member of the team to give it to, then its SKILL.md as a preview,
// or its text while Edit is pressed. The side bar's "Import from Claude Code" opens what ~/.claude has as a list to
// tick. Loaded after app.js and docs.js.

// list: skills.py list as the bridge gives it, null until read: { folder, own (the user's own plugin), plugins:
//   [{ plugin, folder, skills: [{ name, full, description, file, roles }] }], builtin: [{ name, on, by: [{ preset, role }] }] }
// open: an open skill's page by its full name (plugin:name): { text, file, usage, team (the preset its chips save
//   into, as settings_get gives it), saving, problems, draft (the text being written, null while the preview shows),
//   said (why a save was refused), asking (Remove waits for its yes) }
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
  return h('div', { class: 'skill-naming flex flex-col gap-1 pt-0.5 pr-2 pb-1 pl-6.5' }, input, SK.naming.problem ? h('div', { class: 'skill-problem font-sans text-body-small text-fail-icon', role: 'alert', text: SK.naming.problem }) : null);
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
  }
  // Claude Code's own skills are no files: a session gets one only when its preset names it
  const on = (SK.list?.builtin || []).filter((b) => b.on), problems = SK.list?.problems || [];
  foldSum('builtin', on.length ? `${on.length} on` : '', true);
  keyed($('#grp-builtin'), [on, problems, !!SK.list], () => [
    problems.map((p) => h('div', { class: 'quiet rule-problems', text: p })),
    on.map((b) => h('div', { class: 'skill-row mx-2 flex h-7 items-center gap-2 px-3 font-sans text-label-large text-on-surface-variant', 'data-builtin': b.name, title: `${b.name}: turned on by ${byPreset(b.by).join(' · ')}. Read only` },
      M3.icon('bolt', { size: 18 }), h('span', { class: 'min-w-0 flex-1 truncate', text: b.name }), skillRoles(b.by.length))),
    SK.list && !on.length && !problems.length ? h('div', { class: 'quiet pad-none', text: 'None is on: a preset turns one on by naming it.' }) : null]);
  skillExtras();
  paintSkillLists();
  if (S.st) paintSideBar();
}
const skillRoles = (n) => h('span', { class: 'skill-roles shrink-0 text-label-small text-on-surface-variant', text: plural(n, 'role') });

function paintSkillLists() {
  const shown = shownSkill();
  for (const p of SK.list?.plugins || []) {
    const own = p.plugin === SK.list.own, naming = own ? SK.naming : null;
    const inner = document.querySelector(`#side-scroll .group[data-group="${CSS.escape(`skills:${p.plugin}`)}"] .fold-inner`);
    if (!inner) continue;
    keyed(inner, [p.skills, naming, shown], () => [naming ? namingRow() : null,
      p.skills.length ? M3.list({ label: p.plugin, selected: shown, onSelect: (full) => openSkill(full),
        items: p.skills.map((s) => ({ id: s.full, label: s.name, icon: 'bolt', iconClass: 'text-warn-icon', title: s.description ? `${s.full}: ${s.description}` : s.full, trailing: s.roles ? skillRoles(s.roles) : null })) })
        : naming ? null : h('div', { class: 'quiet pad-none', text: own ? 'None yet: + makes one.' : 'No skills in this folder.' })]);
  }
  filterSkills();
}

// In the first skills section, so they show and hide with the part.
function skillExtras() {
  const first = $('#side-scroll .group[data-group^="skills:"]'), builtin = $('#side-scroll .group[data-group="builtin"]');
  if (!builtin.querySelector('.skill-readonly')) builtin.querySelector('.fold-name').after(h('span', { class: 'skill-readonly ml-2' }, M3.statusBadge({ role: 'neutral', label: 'Read only', icon: null, small: true })));
  if (!first) return;
  let tools = $('#skills-tools');
  if (!tools) {
    const box = h('input', { id: 'skills-filter', type: 'text', spellcheck: 'false', autocomplete: 'off', placeholder: 'Filter skills…', 'aria-label': 'Filter skills',
      class: 'h-7 rounded-full border-0 bg-surface-container-high px-3 font-sans text-label-large text-on-surface outline-none focus-visible:outline-2 focus-visible:outline-primary' });
    box.addEventListener('input', filterSkills);
    tools = h('div', { id: 'skills-tools', class: 'flex flex-col gap-2 px-2 pb-2' }, withId(M3.button({ label: 'Import from Claude Code', icon: 'download', variant: 'tonal', onClick: openImport }), 'skills-import-open'), box);
  }
  if (tools.parentElement !== first) first.prepend(tools);
}
const filterSkills = () => {
  const q = ($('#skills-filter')?.value || '').trim().toLowerCase();
  for (const r of document.querySelectorAll('#side-scroll .skill-row, #side-scroll [data-group^="skills:"] [role=option]')) r.hidden = !!q && !`${r.dataset.id || r.dataset.builtin} ${r.title}`.toLowerCase().includes(q);
};
const openImport = () => { SK.imports = null; Tabs.open({ kind: 'skill-import', key: 'skill-import' }); };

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
// The team a skill is given to on its page: the open task's preset, else the one new tasks start with.
const teamOf = (d) => [d.task?.preset, d.default].map((n) => d.presets?.find((p) => p.name === n && !p.problem)).find(Boolean) || null;

async function readSkill(full, s) {
  const [r, u, d] = await Promise.all([api.call('skill_read', { skill: full }), api.call('skill_usage', { skill: full }), api.call('settings_get')]);
  Object.assign(s, { text: r.text ?? null, file: r.file, problems: r.problems || null, usage: u.problems ? null : u, team: teamOf(d), read: true });
  if (s.edit && s.text != null) s.draft = s.text;
  Tabs.repaint(skillKey(full));
}

// A member's chip gives the skill to that member or takes it away, saved into the preset as the Team page saves it.
async function giveSkill(full, member, on) {
  const s = SK.open.get(full), p = s.team;
  const agents = p.agents.map(({ role_text, instructions_full, instructions_changed, ...a }) => (a.name !== member ? a : { ...a, skills: on ? [...a.skills, full] : a.skills.filter((x) => x !== full) }));
  s.saving = true;
  Tabs.repaint(skillKey(full));
  const r = await api.call('settings_do', { action: 'preset_save', data: { name: p.name, agents, steps: p.steps } });
  status(`${r.ok ? '✓' : '✗'} ${r.status || r.error}`, r.ok ? 'ok' : 'bad');
  s.saving = false;
  await readSkill(full, s);
  refreshSkills();
}

// Worked out by the engine from the saved presets when the tab opens, never written into the SKILL.md.
function usesBox(full, s) {
  const u = s.usage, p = s.team, line = (cls, text) => h('p', { class: `${cls} m-0 text-body-medium text-on-surface-variant`, text });
  const others = byPreset((u?.named_by || []).filter((r) => r.preset !== p?.name));
  return h('div', { class: 'skill-uses flex shrink-0 flex-col gap-2 border-b border-outline-variant px-6 py-4 font-sans', 'aria-label': 'Who uses it' },
    h('div', { class: 'skill-named flex flex-wrap items-center gap-2' }, h('span', { class: 'text-label-large-emphasized text-on-surface', text: 'Who uses it' }),
      p ? [p.agents.map((a) => withId(M3.filterChip({ label: capital(a.name), selected: a.skills.includes(full), disabled: !!s.saving, onChange: (on) => giveSkill(full, a.name, on) }), null, { 'data-member': a.name })),
        h('span', { class: 'skill-team text-label-medium text-on-surface-variant', text: `Team of ${p.name}` })] : null,
      !u ? line('', 'Who uses it could not be read.') : !p && !others.length ? line('', 'No preset names it.') : null),
    others.length ? h('div', { class: 'skill-others flex flex-wrap items-center gap-2' }, h('span', { class: 'text-label-medium text-on-surface-variant', text: 'Also named by' }),
      others.map((label) => M3.assistChip({ label, icon: 'groups', onClick: () => Settings.open('team') }))) : null,
    u ? line('skill-required', u.required_by.length ? `Required by ${u.required_by.map((r) => `${r.preset}: ${r.reports.join(', ')} must name it`).join(' · ')}` : 'No report rule requires it.') : null,
    line('skill-when', SAYS_WHEN));
}

// The front matter as the page's title: its name, its description under it (as skills.py reads them), then the body.
function skillPreview(full, text) {
  const s = SK.list?.plugins.flatMap((p) => p.skills).find((x) => x.full === full);
  const el = h('div', { class: 'fv-md md' }, MD.markdown(text.replace(/^---\n[\s\S]*?\n---\n?/, '')).map((n) => Files.dom(n)));
  colourPreview(el);
  return h('div', { class: 'skill-body min-h-0 flex-1 overflow-auto' }, h('div', { class: 'skill-head px-6 pt-4' }, pageHead(s?.name || full.split(':')[1], s?.description)), el);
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
      withId(M3.button({ label: 'Cancel', variant: 'quiet', onClick: () => editSkill(full, false) }), null, { title: 'Cancel: drop the edits' }),
      withId(M3.button({ label: 'Save', type: 'submit' }), null, { title: 'Save (ctrl+s)' })));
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
  paintSkillLists();
  if (s.text == null) return host.replaceChildren(h('div', { class: 'empty', text: s.problems ? s.problems.join(' ') : '' }));
  return host.replaceChildren(h('div', { class: 'skill-page flex min-h-0 flex-1 flex-col' }, s.asking ? h('div', { class: 'skill-asking mx-6 mt-4 shrink-0 font-sans text-body-medium text-fail-icon', role: 'alert', text: removeQuestion(t.full, s) }) : null,
    usesBox(t.full, s), s.draft == null ? skillPreview(t.full, s.text) : skillWriter(t.full, s)));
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
  await refreshSkills();  // its description may have changed, and the preview's title shows it
  Tabs.repaint(skillKey(full));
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

Tabs.register('skill', { view: 'skill', glyph: 'psychology', name: (t) => t.full.split(':')[1], note: (t) => t.full.split(':')[0], title: (t) => `${t.full}: its SKILL.md`,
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
  const rows = SK.imports, go = M3.button({ label: 'Import', icon: 'download', size: 32, onClick: () => importSkills() });
  const count = () => { const n = rows.filter((r) => r.tick).length; go.setLabel(n ? `Import ${n}` : 'Import'); go.disabled = !n; };
  const tick = (r) => M3.checkbox({ checked: r.tick || r.here, disabled: r.here, label: r.here ? `${r.name} is here already` : `Import ${r.name}`, onChange: (on) => { r.tick = on; count(); } });
  host.replaceChildren(h('div', { class: 'skill-import flex min-h-0 flex-1 flex-col' },
    h('div', { class: 'flex min-h-0 flex-1 flex-col gap-4 overflow-auto px-10 pb-4 pt-6 font-sans' }, pageHead('Import from Claude Code', 'The skills Claude Code has, to copy into the ones sessions use.'),
      rows.length ? h('div', { class: 'import-list flex max-w-5xl flex-col gap-1 rounded-large bg-surface-container-low p-2' }, rows.map((r) => h('label', { class: `import-row flex min-h-12 items-center gap-4 rounded-medium px-3 text-body-medium ${r.here ? 'text-on-surface-variant' : 'cursor-pointer bg-surface-container text-on-surface hover:bg-surface-container-high'}`, 'data-import': r.name, title: `${r.name}, copied as ${r.skill}` }, tick(r),
        h('span', { class: `import-name w-48 shrink-0 truncate ${r.here ? 'opacity-38' : ''}`, text: r.name }), h('span', { class: `import-desc min-w-0 flex-1 truncate text-on-surface-variant ${r.here ? 'opacity-38' : ''}`, text: r.description }),
        r.here ? withId(M3.assistChip({ label: 'Here', icon: 'check_circle', disabled: true }), null, { 'data-here': '' }) : null)))
        : h('div', { class: 'empty', text: 'Claude Code has no skills here: none in ~/.claude/skills or its plugins.' })),
    h('div', { class: 'px-10 pb-6 pt-4 font-sans' }, h('div', { class: 'import-foot flex max-w-5xl items-center gap-4' },
      h('span', { class: 'import-said min-w-0 flex-1 text-body-medium text-on-surface-variant', text: `One already here is kept as it is. ${SAYS_WHEN}` }), go))));
  return count();
}
Tabs.register('skill-import', { view: 'skill-import', glyph: 'download', name: () => 'Import from Claude Code', title: () => 'The skills Claude Code has (~/.claude), to copy into the ones sessions load',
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
  $('#side-scroll').addEventListener('click', (e) => { if (e.target.closest('[data-skill-new]')) { SK.naming = { value: '', problem: '' }; paintSkills(); } });
  $('#activity [data-id="skills"]').addEventListener('click', refreshSkills);  // read again: the folder may have changed on disk
  refreshSkills();
}
