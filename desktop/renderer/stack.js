'use strict';

const STACK_ICONS = { doc: 'description', file: 'draft', decision: 'check_circle', skill: 'bolt' };
const stackRefs = (t) => t.items.split('\n');
const stackTitle = (ref) => {
  const [kind, id] = refParts(ref);
  if (kind === 'doc') return tdDoc(id)?.title || id;
  if (kind === 'decision') return NOTES.lists.decisions?.find((x) => noteKeyOf('decisions', x) === id)?.what || id;
  if (kind === 'skill') return id.split(':')[1] || id;
  return id.split('/').pop();
};

function openStack(refs, how = FROM_SIDE) {
  return openClicked({ kind: 'stack', key: `stack:${refs.join('|')}`, items: refs.join('\n') }, how);
}

async function stackBody(ref) {
  const [kind, id] = refParts(ref);
  if (kind === 'decision') {
    const x = NOTES.lists.decisions?.find((d) => noteKeyOf('decisions', d) === id);
    return x ? h('div', { class: 'flex flex-col gap-4 px-6 py-3' }, ...noteRead(x)) : h('div', { class: 'empty', text: 'This decision is not there any more.' });
  }
  if (kind === 'skill') {
    const s = await api.call('skill_read', { skill: id });
    return (s.text ?? null) === null ? h('div', { class: 'empty', text: (s.problems || ['That skill could not be read.']).join(' ') }) : skillPreview(id, s.text);
  }
  if (kind === 'file' && Files.mediaKind(id)) return mediaView(mediaUrl(id), base(id), Files.mediaKind(id));
  const r = kind === 'doc' ?await api.call('taskdoc_read', { slug: id }) : await api.call('files_read', { path: id });
  if (kind === 'doc' && !r?.ok) return h('div', { class: 'empty', text: r?.error || 'That doc is not there.' });
  if (kind === 'doc') return /\.html$/.test(tdDoc(id)?.path) ? htmlFrame(r.text) : h('div', { class: 'fv-md md' }, MD.markdown(r.text).map((n) => Files.dom(n)));
  const box = h('div');
  if (r.error) box.append(h('div', { class: 'empty', text: r.error })); else Files.view(box, r);
  return box;
}

async function paintStack(t, host) {
  const refs = stackRefs(t);
  host.replaceChildren(M3.loadingBlock('Reading them…'));
  const bodies = await Promise.all(refs.map(stackBody));
  if (host._tab !== t.key) return;
  const parts = refs.map((ref, i) => h('section', { class: 'flex flex-col border-0 border-t border-solid border-surface-container-high pt-2', 'data-stack-part': ref },
    M3.header({ title: stackTitle(ref), size: 'medium', level: 2 }), bodies[i]));
  const jump = (i) => parts[i].scrollIntoView({ block: 'start', behavior: 'smooth' });
  host.replaceChildren(h('div', { class: 'min-h-0 flex-1 overflow-y-auto font-sans', 'data-stack': t.key },
    h('nav', { class: 'flex flex-wrap gap-2 px-4 py-3', 'aria-label': 'Jump to' }, refs.map((ref, i) => M3.assistChip({ label: stackTitle(ref), icon: STACK_ICONS[refParts(ref)[0]], onClick: () => jump(i) }))),
    parts));
  Figure.drawAll(host);
}

Tabs.register('stack', { view: 'stack', glyph: 'stacks', name: (t) => `${stackTitle(stackRefs(t)[0])} +${stackRefs(t).length - 1}`,
  title: (t) => stackRefs(t).map(stackTitle).join('\n'), icon: () => M3.icon('stacks', { size: 16 }), paint: (t, { host }) => paintStack(t, host) });
