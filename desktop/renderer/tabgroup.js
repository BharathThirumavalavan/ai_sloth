'use strict';

function tabGroupShown() {
  const l = S.layout;
  if (l.groups.length < 2) return [];
  return Layout.order(l).map((gid) => ({ gid, t: Layout.group(l, gid).tabs.find((x) => x.key === Layout.group(l, gid).active) })).filter((x) => x.t)
    .map(({ gid, t }) => ({ gid, t, name: tabKind(t).name(t), glyph: tabKind(t).glyph, focus: gid === l.focus }));
}
const tabGroupKey = () => tabGroupShown().map((x) => [x.gid, x.t.key, x.name, x.focus]);

function tabHalf({ gid, t, name, glyph, focus }) {
  return h('div', { class: `tab-half state-layer shrink-0 select-none font-sans text-label-large${focus ? ' focus' : ''}`, role: 'button', tabindex: '0', draggable: 'true', 'data-key': t.key, 'data-from': gid, 'data-tab-kind': t.kind,
    'aria-label': `${name}, shown beside: go there`, title: tabKind(t).title(t) },
  glyph ? M3.icon(glyph, { size: 16 }) : Files.picture(name), h('span', { class: 'max-w-48 truncate', text: name }));
}

function groupTabs(gid, pills) {
  const shown = tabGroupShown(), own = pills.find((p) => p.classList.contains('on'));
  if (!shown.length || !own) return pills;
  const halves = shown.map((x) => (x.gid === gid ? withId(own, null, { class: `tab-half${x.focus ? ' focus' : ''}` }) : tabHalf(x)));
  const pill = h('div', { class: 'tab-group', role: 'group', 'aria-label': `Side by side: ${shown.map((x) => x.name).join(', ')}` },
    halves.flatMap((el, i) => (i ? [h('span', { class: 'tab-group-line', 'aria-hidden': 'true' }), el] : [el])));
  return pills.map((p) => (p === own ? pill : p));
}
