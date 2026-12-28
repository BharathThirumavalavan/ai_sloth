module.exports = (step, T) => {
  const { assert } = T, KINDS = ['response', 'question', 'plan', 'card', 'permission', 'background', 'review'];

  step('W115 each session has one icon for what came, and a blinking dot until it is opened: a response, a question, a plan, an approval card, a permission, a running test', async () => {
    await T.openSession();
    await T.openTab('chat');
    T.states({ [T.SESSION]: 'idle' });
    await T.js('return refreshTeam(true)');
    await T.js(`const kept = { team: S.team, st: S.st, asks: DOCK.asks, chatWith: S.chatWith, seen: JSON.stringify(prefs.seen || {}) }, name = Object.fromEntries(${JSON.stringify(KINDS)}.map((n, i) => [n, 'chat' + (i + 20)]));
      const base = { ...S.team.chats[0], state: 'idle', group: 'needs_you', checks: [0, 0], behind: false }, by = (n) => 'agent:' + name[n];
      const team = { ...S.team, chats: [...S.team.chats, ...Object.keys(name).map((n) => ({ ...base, name: name[n], label: 'The ' + n + ' one', ...(n === 'background' && { behind: true, group: 'working' }), ...(['review', 'question', 'plan'].includes(n) && { group: 'review' })}))] };
      const came = { ...S.st, items: [...S.st.items, { type: 'note', from: name.response, msg: 901, text: 'Done.' }], perms: [...(S.st.perms || []), { id: 'w3', role: name.permission, state: 'waiting' }],
        cards: [...(S.st.cards || []), { id: 'w1', kind: 'implement', by: by('plan'), state: 'waiting', newest: true }, { id: 'w2', kind: 'commit', by: by('card'), state: 'waiting', newest: true }] };
      const row = (n) => document.querySelector('#grp-chats [data-chat="' + name[n] + '"]');
      window.__w115 = { name, row, mark: (n) => row(n).querySelector('[data-mark]').dataset.mark, unread: (n) => !!row(n).querySelector('[data-unread]'), under: (n) => row(n).parentElement.getAttribute('aria-label'),
        quiet: () => { S.team = team; S.st = kept.st; paintChats(); }, came: () => { S.team = team; S.st = came; DOCK.asks = [...kept.asks, { id: 'w4', by: by('question') }]; paintChats(); },
        answered: () => { S.st = { ...came, cards: came.cards.filter((c) => c.id !== 'w1') }; paintChats(); },
        back: () => { prefs.seen = JSON.parse(kept.seen); savePrefs(); DOCK.asks = kept.asks; S.team = kept.team; S.st = kept.st; S.chatWith = kept.chatWith; paintChats(); } }; return 1`);
    try {
      const kinds = JSON.stringify(KINDS);
      assert.deepEqual(await T.js(`const w = window.__w115; w.quiet(); const before = [w.mark('response'), w.unread('response')]; w.came();
        const d = w.row('question').querySelector('[data-unread]'), s = getComputedStyle(d);
        return [before, ${kinds}.map(w.mark), ${kinds}.filter(w.unread), [s.animationName, s.animationIterationCount, getComputedStyle(d, '::after').animationName],
          [...document.querySelectorAll('#grp-chats [data-chat]')].every((r) => r.scrollWidth <= r.clientWidth)]`),
      [['ready', false], KINDS, KINDS.slice(0, 5), ['unread-blink', 'infinite', 'blink-ring'], true], 'one icon for each, and unread for what came');
      assert.deepEqual(await T.js(`const w = window.__w115; w.came(); return ['question', 'plan', 'review'].map(w.under)`), ['Needs you', 'Needs you', 'Ready to review'], 'a question or plan that waits is under Needs you, even with every check done');
      await T.js(`window.__w115.came(); const held = { team: S.team, st: S.st }; for (const k of ['team', 'st']) Object.defineProperty(S, k, { configurable: true, get: () => held[k], set() {} }); paintChats(); return 1`);
      await T.sleep(400);
      await T.shot('w115-list');
      await T.js(`for (const k of ['team', 'st']) Object.defineProperty(S, k, { configurable: true, enumerable: true, writable: true, value: S[k] }); return 1`);
      assert.deepEqual(await T.js(`const w = window.__w115; w.came();
        document.hasFocus = () => true;
        S.chatWith = w.name.response; paintChats();
        const opened = [w.unread('response'), w.unread('question')];
        S.chatWith = w.name.plan; paintChats(); S.chatWith = w.name.review; w.answered();
        delete document.hasFocus;
        return [opened, w.unread('plan')]`), [[false, true], false], 'opening one reads it and only it; an answered card is not unread again');
    } finally { await T.js('window.__w115.back(); return readTeam()'); }
  });
};
