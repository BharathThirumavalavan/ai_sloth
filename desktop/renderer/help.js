'use strict';

const HELP = { pages: null, said: '', page: 'index', heading: null, fallback: false, query: null };
const HELP_FOR = { chat: 'chat', code: 'files', file: 'files', doc: 'files', search: 'search', results: 'search', scm: 'source-control', diff: 'source-control',
  notes: 'docs', note: 'docs', taskdoc: 'docs', rules: 'guidelines', skills: 'skills', skill: 'skills', session: 'sessions', shell: 'terminal',
  progress: 'progress', issue: 'progress', issues: 'progress', comments: 'review', settings: 'settings' };
const headingSlug = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function openHelp(page, heading = null, { fallback = false } = {}) {
  Object.assign(HELP, { pages: null, page: page || 'index', heading, fallback });
  Tabs.open({ kind: 'help', key: 'help' });
}

function helpPageInFocus() {
  const tab = activeTab(), inSide = document.activeElement?.closest('#side-scroll');
  if (document.activeElement?.closest('#composer')) return 'chat';
  if (tab?.kind === 'settings' && !inSide) return ['lint', 'import'].includes(Settings.page()) ? Settings.page() : 'settings';
  return HELP_FOR[inSide ? S.layout.activity : tab?.kind] || HELP_FOR[S.layout.activity] || 'index';
}

function keysHelpPage() {
  const rows = KEYS.map(([key, words]) => `| ${key} | ${words} |`);
  return { name: 'keys', title: 'Keys', text: ['# Keys', '', '| Key | What it does |', '|---|---|', ...rows].join('\n') };
}

function helpPattern({ text, matchCase, wholeWord, regex }) {
  const source = regex ? text : text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  try { return new RegExp(wholeWord ? `\\b(?:${source})\\b` : source, matchCase ? '' : 'i'); } catch { return null; }
}

function jumpToHeading(page, heading, pattern) {
  const heads = [...page.querySelectorAll('h4')];
  const hit = pattern && [...page.querySelectorAll('h4, p, li, td, pre')].find((el) => pattern.test(el.textContent));
  const target = heading ? heads.find((x) => x.dataset.heading === heading) : hit && heads.filter((x) => x === hit || x.compareDocumentPosition(hit) & Node.DOCUMENT_POSITION_FOLLOWING).at(-1);
  if (target) lightUp(target, 'start');
}

function paintHelpBody(body, pages, pattern) {
  const shown = pages.find((p) => p.name === HELP.page);
  if (!shown) {
    const words = HELP.pages.length ? `No help page "${HELP.page}" yet` : 'No help pages yet';
    body.replaceChildren(h('div', { class: 'flex flex-1 flex-col items-center justify-center gap-1 font-sans text-body-medium text-on-surface-variant', 'data-help-empty': '' },
      h('span', { text: words }), HELP.said && h('span', { class: 'text-body-small', text: HELP.said })));
    return;
  }
  const page = h('div', { class: 'fv-md md min-h-0 flex-1 overflow-auto', 'data-help-page': shown.name }, MD.markdown(shown.text).map((n) => Files.dom(n)));
  for (const head of page.querySelectorAll('h4')) head.dataset.heading = headingSlug(head.textContent);
  body.replaceChildren(page);
  Figure.drawAll(page);
  jumpToHeading(page, HELP.heading, pattern);
  HELP.heading = null;
}

function paintHelpParts(side, body) {
  const pages = [...HELP.pages, keysHelpPage()], pattern = HELP.query?.text ? helpPattern(HELP.query) : null;
  const found = pattern ? pages.filter((p) => pattern.test(p.title) || pattern.test(p.text)) : pages;
  if (pattern && found.length && !found.some((p) => p.name === HELP.page)) HELP.page = found[0].name;
  const list = M3.list({ label: 'Help pages', selected: HELP.page, items: found.map((p) => ({ id: p.name, label: p.title, icon: p.name === 'keys' ? 'keyboard' : 'help' })),
    onSelect: (name) => { HELP.page = name; paintHelpBody(body, pages, pattern); } });
  side.lastChild.replaceWith(found.length ? list : h('div', { class: 'px-4 py-2 text-body-small text-on-surface-variant', text: 'No page matches' }));
  paintHelpBody(body, pages, pattern);
}

async function paintHelp(host) {
  if (!HELP.pages) {
    host.replaceChildren(h('div', { class: 'empty', text: 'Reading the help pages…' }));
    const r = await api.call('help_pages', {}).catch((e) => ({ error: e.message }));
    HELP.pages = r?.ok ? r.pages || [] : [];
    HELP.said = r?.ok ? '' : r?.error || 'The help pages could not be read.';
    const names = HELP.pages.map((p) => p.name);
    if (HELP.fallback && !names.includes(HELP.page)) HELP.page = names.includes('index') ? 'index' : names[0] || 'index';
  }
  const search = M3.searchField({ placeholder: 'Search help', value: HELP.query?.text || '', onChange: (query) => { HELP.query = query; paintHelpParts(side, body); } });
  const side = h('div', { class: 'flex w-60 shrink-0 flex-col gap-2 overflow-auto border-r border-outline-variant p-2', 'data-help-side': '' }, search, h('div'));
  const body = h('div', { class: 'flex min-h-0 min-w-0 flex-1 flex-col', 'data-help-body': '' });
  host.replaceChildren(h('div', { class: 'flex min-h-0 flex-1' }, side, body));
  paintHelpParts(side, body);
}

Tabs.register('help', { view: 'help', glyph: 'help', name: () => 'Help', title: () => 'Help (F1)', icon: () => M3.icon('help', { size: 16 }), paint: (t, { host }) => paintHelp(host) });

addEventListener('DOMContentLoaded', () => {
  REFS.open.help = (id) => { const [page, heading] = id.split('#'); openHelp(page, heading || null); };
});
