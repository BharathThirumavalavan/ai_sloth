'use strict';

const SEARCH_PLACES = [
  { id: 'editor', label: 'Editor', icon: 'code', area: 'code' },
  { id: 'chats', label: 'Chats', icon: 'forum', area: 'chat' },
  { id: 'docs', label: 'Docs', icon: 'description', area: 'notes' },
  { id: 'decisions', label: 'Decisions', icon: 'check_circle', area: 'notes' },
  { id: 'dictionary', label: 'Dictionary', icon: 'spellcheck', area: 'notes' },
  { id: 'goals', label: 'Goals', icon: 'flag', area: 'chat' },
  { id: 'comments', label: 'Comments', icon: 'comment', area: 'notes' },
  { id: 'skills', label: 'Skills', icon: 'bolt', area: 'skills' }];
const PLACE_OPENS = {
  doc: (id, how) => openDocAt(id, how), comment: (id, how) => openCommentRef(id, how), decision: (id, how) => openNoteItem('decisions', id, how),
  msg: (id) => openChatMessage(id), word: (id) => openWord(id), skill: (id, how) => openSkill(id, false, how),
};
const placeNamed = (id) => SEARCH_PLACES.find((p) => p.id === id);
const everyPlaceOn = () => SR.places.size === SEARCH_PLACES.length;

function searchFold(title, id, body) {
  const said = h('span', { class: 'min-w-0 truncate text-label-medium text-on-surface-variant', 'data-picked': '' });
  const el = h('details', { class: 'group rounded-medium bg-surface-container font-sans', 'data-fold': id },
    h('summary', { class: 'state-layer flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-medium px-3 text-label-large-emphasized text-on-surface' },
      h('span', { class: 'shrink-0', text: title }), said, M3.icon('expand_more', { size: 20, cls: 'ml-auto shrink-0 text-on-surface-variant transition-transform group-open:rotate-180' })),
    h('div', { class: 'flex flex-col gap-2 px-3 pb-3' }, body));
  return Object.assign(el, { says: (text) => { said.textContent = text; said.title = text; } });
}

function placesFold(onChange) {
  const chips = h('div', { class: 'flex flex-wrap gap-2' }), el = searchFold('Search in', 'places', chips);
  const pick = (id, on) => {
    if (id === 'everything') SR.places = new Set(on ? SEARCH_PLACES.map((p) => p.id) : ['editor']);
    else SR.places[on ? 'add' : 'delete'](id);
    if (!SR.places.size) SR.places.add('editor');
    paint();
    chips.querySelector(`[data-place="${id}"]`).focus();
    onChange();
  };
  const chip = ({ id, label, icon }, on) => withId(M3.filterChip({ label, icon: on ? null : icon, selected: on, size: 'medium', onChange: (now) => pick(id, now) }), null, { 'data-place': id });
  function paint() {
    chips.replaceChildren(...SEARCH_PLACES.map((p) => chip(p, SR.places.has(p.id))), chip({ id: 'everything', label: 'Everything', icon: 'select_all' }, everyPlaceOn()));
    el.says(everyPlaceOn() ? 'Everything' : SEARCH_PLACES.filter((p) => SR.places.has(p.id)).map((p) => p.label).join(', '));
  }
  paint();
  return el;
}

const filtersSaid = () => [SR.include && `in ${SR.include}`, SR.exclude && `not in ${SR.exclude}`, SR.names && 'file names'].filter(Boolean).join(' · ') || 'None';

function placeHead(id, count) {
  const { label, icon, area } = placeNamed(id);
  return h('div', { class: 'sr-place-head flex h-8 items-center gap-2 px-3 font-sans text-label-large-emphasized text-on-surface', role: 'heading', 'aria-level': '3' },
    h('span', { class: 'inline-flex', style: { color: `var(--sec-${area})` } }, M3.icon(icon, { size: 18 })), h('span', { class: 'flex-1', text: label }),
    M3.countBadge({ count, role: 'neutral', label: plural(count, 'result') }));
}
const placeRow = (m) => h('div', { role: 'button', tabindex: 0, class: 'sr-place state-layer flex cursor-pointer flex-col gap-0.5 rounded-medium py-1.5 pl-9 pr-3 font-sans text-body-medium text-on-surface', 'data-open': m.open },
  h('span', { class: 'line-clamp-2 min-w-0 max-w-full break-words' }, hitLine(m, false)), h('span', { class: 'max-w-full truncate text-label-medium text-on-surface-variant', text: m.where }));
const placeGroup = ({ place, rows, count }) => h('section', { class: 'mt-2', 'data-place-found': place }, placeHead(place, count), rows.map(placeRow),
  count > rows.length && h('div', { class: 'py-1 pl-9 pr-3 font-sans text-label-medium text-on-surface-variant', text: `The first ${rows.length} only.` }));

function openPlace(address, how) {
  const [kind, id] = refParts(address);
  return PLACE_OPENS[kind](id, how);
}
