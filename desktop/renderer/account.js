const AccountRow = (() => {
  const AR = { host: null, data: null, busy: false }, SIGN_IN_TERMINAL = 'run-claude-sign-in';

  async function load() {
    AR.data = null;
    paint();
    AR.data = await api.call('account_get', {});
    paint();
  }

  async function act(action) {
    AR.busy = true;
    paint();
    const r = await api.call('account_do', { action });
    AR.busy = false;
    status(r?.status || r?.error || 'No answer', r?.ok ? 'ok' : 'bad');
    if (action === 'sign_out') return load();
    if (r?.ok) await syncShells();
    paint();
  }

  function words() {
    const d = AR.data;
    if (!d) return ['Checking who is signed in', 'This takes a moment'];
    if (!d.ok) return ['The account could not be checked', d.status || d.error];
    if (d.proxy) return ['Signed in through ccs', 'Sessions start with ccs claude, so ccs supplies the account'];
    if (d.signed_in) return [d.email || 'Signed in', [d.plan, 'used by ai_sloth only'].filter(Boolean).join(' · ')];
    return ['Not signed in', 'New tasks cannot start a session until you sign in here once'];
  }

  function actions() {
    const d = AR.data;
    if (!d || d.proxy) return [];
    const again = M3.iconButton({ icon: 'refresh', label: 'Check again', onClick: load });
    const main = d.signed_in ? M3.button({ label: 'Sign out', variant: 'outlined', disabled: AR.busy, onClick: () => act('sign_out') })
      : M3.button({ label: 'Sign in', variant: 'filled', disabled: AR.busy, onClick: () => act('sign_in') });
    return [again, withId(main, null, { 'data-account-do': '' })];
  }

  function paint() {
    if (!AR.host) return;
    const [title, detail] = words();
    AR.host.replaceChildren(h('div', { class: 'st-row static' }, M3.icon('account_circle', { size: 20 }),
      h('div', { class: 'flex min-w-0 flex-1 flex-col' }, h('span', { text: title }), h('span', { class: 'st-sub small', text: detail })), ...actions()));
  }

  function row() {
    AR.host = h('div', { class: 'st-list', 'data-account': '' });
    if (AR.data) paint(); else load();
    return AR.host;
  }

  const refresh = () => { if (AR.host?.isConnected) load(); else AR.data = null; };
  const terminalEnded = (name) => { if (name === SIGN_IN_TERMINAL) refresh(); };

  async function notStarted(r) {
    if (r?.untrusted) return say(r);
    if (!r?.signed_out) {
      const d = scmDialog({ icon: 'error', headline: 'The session did not start', body: r?.error || r?.status || 'ai_sloth gave no answer.', hook: 'not-started',
        actions: [filledButton('Close', () => d.closeDialog(), {})] });
      return undefined;
    }
    const yes = await askYes({ icon: 'account_circle', headline: 'Sign in to Claude first', hook: 'account-sign-in', yes: 'Sign in',
      body: 'ai_sloth keeps its own Claude account, apart from the one you use yourself. Sign in once, then start the session again.' });
    if (!yes) return undefined;
    await Settings.open('connections');
    return act('sign_in');
  }

  async function trustFolder(folder) {
    const yes = await askYes({ icon: 'folder', headline: 'Let Claude work in this folder?', hook: 'folder-trust', yes: 'Yes, I trust it',
      body: `${folder}\n\nFiles here can run code on this computer without asking. Say yes only to a folder you know.` });
    return yes ? api.call('account_do', { action: 'trust', folder }) : null;
  }

  async function startChat(asked) {
    const r = await api.call('helper_new', asked);
    if (!r?.untrusted) return r;
    const done = await trustFolder(r.untrusted);
    return done?.ok ? api.call('helper_new', asked) : done || r;
  }

  return { row, terminalEnded, notStarted, startChat, trustFolder };
})();
