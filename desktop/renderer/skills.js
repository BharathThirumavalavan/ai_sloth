'use strict';
const SK = { list: null, open: new Map(), naming: null };
const skillKey = (full) => `skill:${full}`;
const shownSkill = () => { const t = Tabs.active(); return t?.kind === 'skill' ? t.full : null; };
const skillState = (t) => SK.open.get(t.full);
const skillWriting = (t) => skillState(t)?.draft != null;

async function refreshSkills() {
  const r = await api.call('skills_list', {});
  Panes.said(['skills', 'builtin'], r.error);
  if (r.error) return;
  SK.list = r.problems ? { plugins: [], builtin: [], problems: r.problems } : r;
  paintSkills();
}

function skillSection(p) {
  const own = p.plugin === SK.list.own;
  return h('section', { class: 'group', 'data-group': `skills:${p.plugin}` },
    h('div', { class: 'side-title' },
      M3.pressMorph(h('button', { class: 'fold', 'aria-expanded': 'true' }, h('span', { class: 'arrow' }),
        h('span', { class: 'fold-name', text: p.plugin, title: own ? `Your own skills: ${p.folder}` : p.folder }), h('span', { class: 'fold-sum' }))),
      own ? M3.tooltip(M3.pressMorph(h('button', { class: 'add', 'data-skill-new': true, 'aria-label': 'New skill' }, M3.icon('add', { size: 18 }))), 'New skill of your own') : null),
    h('div', { class: 'fold-body pane-body' }, h('div', { class: 'fold-inner plain-list', 'data-empty': 'No skills here.' })));
}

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
  let next = $('#side-scroll .group[data-group="builtin"]');
  for (const p of [...plugins].reverse()) {
    const id = `skills:${p.plugin}`, own = p.plugin === SK.list.own;
    let g = document.querySelector(`#side-scroll .group[data-group="${CSS.escape(id)}"]`);
    if (!g) { g = skillSection(p); wireFold(g); Panes.adopt(g); }
    if (g.nextElementSibling !== next) next.before(g);
    next = g;
    foldSum(id, p.skills.length ? plural(p.skills.length, 'skill') : '', true);
  }
  const on = (SK.list?.builtin || []).filter((b) => b.on), problems = SK.list?.problems || [];
  foldSum('builtin', on.length ? `${on.length} on` : '', true);
  keyed($('#grp-builtin'), [on, problems, !!SK.list], () => [
    problems.map((p) => h('div', { class: 'quiet rule-problems', text: p })),
    on.map((b) => h('div', { class: 'skill-row mx-2 flex h-7 items-center gap-2 px-3 font-sans text-label-large text-on-surface-variant', 'data-builtin': b.name, title: `${b.name}: read only` },
      M3.icon('bolt', { size: 18 }), h('span', { class: 'min-w-0 flex-1 truncate', text: b.name }))),
    SK.list && !on.length && !problems.length ? h('div', { class: 'side-empty', text: 'None is on: a session type turns one on by naming it.' }) : null]);
  skillExtras();
  paintSkillLists();
  if (S.st) paintSideBar();
}

function paintSkillLists() {
  const shown = shownSkill();
  for (const p of SK.list?.plugins || []) {
    const own = p.plugin === SK.list.own, naming = own ? SK.naming : null;
    const inner = document.querySelector(`#side-scroll .group[data-group="${CSS.escape(`skills:${p.plugin}`)}"] .fold-inner`);
    if (!inner) continue;
    keyed(inner, [p.skills, naming, shown], () => [naming ? namingRow() : null,
      p.skills.length ? M3.list({ label: p.plugin, selected: shown, onSelect: (full) => openSkill(full),
        items: p.skills.map((s) => ({ id: s.full, label: s.name, icon: 'bolt', iconClass: 'text-warn-icon', title: s.description ? `${s.full}: ${s.description}` : s.full })) })
        : naming ? null : h('div', { class: 'side-empty', text: own ? 'None yet: + makes one.' : 'No skills in this folder.' })]);
  }
  filterSkills();
}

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
const openImport = () => Settings.open('import');

async function makeSkill(name) {
  SK.naming.value = name;
  const r = await api.call('skill_new', { name });
  if (r.problems) { SK.naming = { value: name, problem: r.problems.join(' ') }; paintSkills(); return; }
  SK.naming = null;
  await refreshSkills();
  openSkill(r.made, true);
}

function openSkill(full, edit = false) {
  if (SK.open.get(full)?.draft == null || !Layout.groupOf(S.layout, skillKey(full))) { endWriter(SK.open.get(full)); SK.open.set(full, { edit }); }
  Tabs.open({ kind: 'skill', key: skillKey(full), full });
}

async function readSkill(full, s) {
  const r = await api.call('skill_read', { skill: full });
  Object.assign(s, { text: r.text ?? null, file: r.file, problems: r.problems || null, read: true });
  if (s.edit && s.text != null) s.draft = s.text;
  Tabs.repaint(skillKey(full));
}

function skillPreview(full, text) {
  const s = SK.list?.plugins.flatMap((p) => p.skills).find((x) => x.full === full);
  const el = h('div', { class: 'fv-md md' }, MD.markdown(text.replace(/^---\n[\s\S]*?\n---\n?/, '')).map((n) => Files.dom(n)));
  colourPreview(el);
  return h('div', { class: 'skill-body min-h-0 flex-1 overflow-auto' }, h('div', { class: 'skill-head px-6 pt-4' }, pageHead(s?.name || full.split(':')[1], s?.description)), el);
}

function skillWriter(full, s) {
  if (!s.writer) {
    s.host = h('div', { class: 'fv-body fv-edit-box' });
    s.writer = Editor.writer(s.host, s.draft, { label: `The text of ${full}`, onSave: () => saveSkill(full), onRevert: () => editSkill(full, false),
      onChange: (text) => { const was = skillDirty(s); s.draft = text; if (was !== skillDirty(s)) Tabs.paint(); } });
  }
  return h('form', { class: 'fv fv-form skill-form', 'aria-label': `Edit ${full}`, onsubmit: (e) => { e.preventDefault(); saveSkill(full); } },
    s.host,
    h('div', { class: 'fv-foot' }, h('span', { class: 'fv-said-line bad', role: 'alert', text: s.said || '' })));
}
const skillDirty = (s) => s?.draft != null && s.draft !== s.text;
const endWriter = (s) => { s?.writer?.dispose(); if (s) s.writer = s.host = null; };

function paintSkillTab(t, host) {
  let s = SK.open.get(t.full);
  if (!s) SK.open.set(t.full, s = {});
  if (!s.read && !s.reading) { s.reading = true; readSkill(t.full, s); }
  paintSkillLists();
  if (s.text == null) return host.replaceChildren(h('div', { class: 'empty', text: s.problems ? s.problems.join(' ') : '' }));
  return host.replaceChildren(h('div', { class: 'skill-page flex min-h-0 flex-1 flex-col' },
    s.draft == null ? skillPreview(t.full, s.text) : skillWriter(t.full, s)));
}

function editSkill(full, on) {
  const s = SK.open.get(full);
  endWriter(s);
  Object.assign(s, { draft: on ? s.text : null, said: '' });
  Tabs.repaint(skillKey(full));
}

async function saveSkill(full) {
  const s = SK.open.get(full);
  if (s?.draft == null) return;
  const r = await api.call('skill_save', { skill: full, text: s.draft });
  if (r.problems) { s.said = `Not saved: ${r.problems.join(' ')}`; Tabs.repaint(skillKey(full)); return; }
  Object.assign(s, { text: s.draft, draft: null, said: '' });
  endWriter(s);
  Tabs.repaint(skillKey(full));
  await refreshSkills();
  Tabs.repaint(skillKey(full));
}

async function removeSkill(full) {
  const yes = await M3.choose({ icon: 'delete', headline: `Remove ${full}?`,
    choices: [{ label: 'Cancel', variant: 'text', value: false }, { label: 'Yes, remove', variant: 'error', value: true }] });
  if (!yes) return;
  const r = await api.call('skill_remove', { skill: full });
  if (r.problems) { status(r.problems.join(' '), 'bad'); return; }
  SK.open.delete(full);
  const g = Layout.groupOf(S.layout, skillKey(full));
  if (g) Tabs.close(skillKey(full), g.id);
  status(`Removed ${full}; its copy is kept in the skills folder's .prev.`, 'ok');
  refreshSkills();
}

Tabs.register('skill', { view: 'skill', glyph: 'psychology', name: (t) => t.full.split(':')[1], note: (t) => t.full.split(':')[0], title: (t) => `${t.full}: its SKILL.md`,
  icon: () => Files.iconFor('SKILL.md'), paint: (t, { host }) => paintSkillTab(t, host), dirty: (t) => skillDirty(skillState(t)),
  reveal: () => setLayout({ ...S.layout, activity: 'skills', sideOpen: true }) });
Tabs.action({ id: 'skill-edit-spot', kind: 'skill', place: 'edit', disabled: (t) => skillState(t)?.text == null,
  edit: (t) => ({ id: 'skill', label: 'Edit this skill', editing: skillWriting(t), saveTitle: 'Save (ctrl+s)', onEdit: () => editSkill(t.full, true), onSave: () => saveSkill(t.full),
    menu: [{ value: 'skill-revert', icon: 'undo', label: 'Revert changes', shortcut: 'Esc', onClick: () => editSkill(t.full, false) }, 'divider',
      { value: 'skill-remove', icon: 'delete', label: 'Remove', onClick: () => removeSkill(t.full) }] }) });

function wireSkills() {
  $('#side-scroll').addEventListener('click', (e) => { if (e.target.closest('[data-skill-new]')) { SK.naming = { value: '', problem: '' }; paintSkills(); } });
  $('#activity [data-id="skills"]').addEventListener('click', refreshSkills);
  Panes.reloads(['skills', 'builtin'], refreshSkills);
  refreshSkills();
}
