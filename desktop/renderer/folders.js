'use strict';
const Folders = (() => {
  const IN_MENU = 5;
  const short = (path) => Files.shortPath(path, S.info.home);
  const nameOf = (path) => path.split('/').filter(Boolean).at(-1) || path;
  const above = (path) => short(path.slice(0, path.lastIndexOf('/')) || '/');
  const others = async () => (await api.folders.recent()).filter((f) => f !== S.st.cwd);

  function dropTabs() {
    setLayout(Layout.withoutKinds(S.layout, ['file', 'diff', 'results']));
    return true;
  }

  const askToOpen = (folder) => M3.loadingOver($('#groups'), api.folders.open(folder), `Opening ${short(folder)}…`);
  async function openIt(folder) {
    const r = await askToOpen(folder);
    if (!r.untrusted) return r;
    const trusted = await AccountRow.trustFolder(r.untrusted);
    return trusted?.ok ? askToOpen(folder) : trusted;
  }

  async function change(folder) {
    if (!folder || folder === S.st.cwd) return;
    const busy = (S.team?.chats || []).filter((c) => c.state === 'working').map((c) => c.label);
    if (busy.length && !await askYes({ icon: 'folder_open', headline: 'Change the folder now?', hook: 'folder-change', yes: 'Change folder',
      body: `${busy.join(', ')} ${busy.length === 1 ? 'is' : 'are'} working: changing the folder stops this turn. Every session comes back with its history.` })) return;
    const r = await openIt(folder);
    if (r?.status || r?.error) say(r);
  }

  async function showAll() {
    let list = await others();
    const row = (folder) => ({ id: folder, label: nameOf(folder), words: folder, title: folder, icon: 'folder', run: () => change(folder),
      trailing: h('span', { class: 'flex min-w-0 items-center gap-2' }, h('span', { class: 'truncate text-label-medium text-on-surface-variant', text: above(folder) }),
        M3.iconButton({ icon: 'close', label: `Remove ${nameOf(folder)} from this list`, size: 20, variant: 'quiet', onClick: (e) => { e.stopPropagation(); forget(folder); } })) });
    const picker = Palette.pick({ id: 'recent-folders', label: 'Recently opened folders', fieldLabel: 'Search recent folders', view: (text) => (
      { placeholder: 'A folder by name or path', query: text.trim(), rows: list.map(row), listLabel: 'Recently opened', quiet: list.length ? 'No folder matches.' : 'No other folder was opened yet.' }) });
    async function forget(folder) {
      await api.folders.forget(folder);
      list = await others();
      picker.paint();
      picker.focus();
    }
  }

  const rowOf = (folder, more) => ({ label: nameOf(folder), icon: 'folder', detail: above(folder), value: folder, ...more });
  async function menu(anchor, place) {
    const list = await others();
    M3.menu({ label: 'Change folder', items: [{ heading: 'Current' }, rowOf(S.st.cwd, { selected: true }),
      ...(list.length ? [{ heading: 'Recently opened' }, ...list.slice(0, IN_MENU).map((f) => rowOf(f, { onClick: () => change(f) }))] : []),
      'divider', ...(list.length ? [{ label: 'More…', icon: 'search', value: 'more', onClick: showAll }] : []),
      { label: 'Choose folder…', icon: 'folder_open', value: 'choose', onClick: () => api.tasks.pick().then(change) }] }).open(anchor, place);
  }

  return { menu, dropTabs };
})();
