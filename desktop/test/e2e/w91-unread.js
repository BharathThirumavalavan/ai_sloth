module.exports = (step, T) => {
  const { assert, fs, path, fx } = T;
  const COMMENTS = path.join(fx.g, 'comments.jsonl'), FILE = 'w91/target.js';
  const say = (o) => fs.appendFileSync(COMMENTS, `${JSON.stringify({ at: '2026-12-22T03:30:00Z', file: FILE, line: 1, end_line: null, side: 'new', commit: null, rule: null, replies: [], assignee: null, kind: 'review', severity: 'minor', status: 'open', ...o })}\n`);
  const DOT = (part) => `#activity [data-badge="${part}"] > .unread-dot`, SECTION = '.group[data-group="comments"]';
  const rowDot = (id) => `!!document.querySelector('#grp-comments [data-id="${id}"] .unread-dot')`;
  const label = (part) => `document.querySelector('${DOT(part)}')?.getAttribute('aria-label')`;
  const sameColour = (part) => T.js(`const probe = document.createElement('i'); probe.style.background = 'var(--sec-${part})'; document.body.append(probe);
    const want = getComputedStyle(probe).backgroundColor; probe.remove(); return getComputedStyle(document.querySelector('${DOT(part)}')).backgroundColor === want`);

  step('W91 the folder in the status bar shows its full path on hover, wrapped inside the label', async () => {
    await T.until('the folder in the status bar', `!!document.querySelector('#sb-folder')`, 15000);
    const cwd = await T.js(`return S.st.cwd`);
    await T.js(`document.querySelector('#sb-folder').dispatchEvent(new PointerEvent('pointerenter')); document.querySelector('#sb-folder').dispatchEvent(new MouseEvent('mouseenter')); return 1`);
    await T.until('the full path', `document.querySelector('[role=tooltip]')?.textContent === ${JSON.stringify(cwd)}`, 5000);
    assert.equal(await T.js(`const t = document.querySelector('[role=tooltip]'), r = t.getBoundingClientRect(); return t.scrollWidth <= t.clientWidth && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight`), true, 'all of it on screen');
    await T.sleep(300);
    await T.shot('w91-folder-path');
    await T.js(`M3.hideTooltip(); return 1`);
    assert.deepEqual(await T.js(`const t = M3.tooltipEl('/home/someone/Development/personal/worktree/${'a_long_name_'.repeat(6)}/session-types'); t.style.position = 'fixed'; document.body.append(t);
      const fits = [t.scrollWidth <= t.clientWidth, t.offsetHeight > 30]; t.remove(); return fits`), [true, true], 'a long path wraps inside the label');
  });

  step('W91 Repositories: branch, sync and "…" start at the same place on every row, whatever the names', async () => {
    await T.openTab('scm');
    await T.until('the repositories', `Array.isArray(SC.repos) && !!shownRepo()`, 15000);
    await T.js(`window.__repos = SC.repos; const r = { ...shownRepo(), worktree: false, main: '', state: '', detached: false, error: undefined };
      SC.repos = [r, { ...r, repo: '/x/a', name: 'agent-builder-with-a-long-name', branch: '2215', upstream: 'origin/2215', ahead: 12, behind: 3 },
        { ...r, repo: '/x/b', name: 'mcp', branch: 'feature/a-very-long-branch-name', upstream: 'origin/x', ahead: 0, behind: 0 }, { ...r, repo: '/x/c', name: 'side', worktree: true, main: '/x/b', branch: 'main', upstream: '' }]; paintScm(); return 1`);
    try {
      for (const side of [220, 300, 420]) {
        await T.js(`setLayout({ ...S.layout, sideWidth: ${side} }); return 1`);
        await T.sleep(100);
        const lefts = (sel) => T.js(`return [...new Set([...document.querySelectorAll('#grp-repos ${sel}')].filter((x) => x.getClientRects().length).map((x) => Math.round(x.getBoundingClientRect().left)))].length`);
        assert.deepEqual([await lefts('.scm-branch'), await lefts(':is(.scm-sync, .scm-publish)')], [1, 1], `lined up at ${side}px`);
        assert.equal(await T.js(`const edge = document.querySelector('#side').getBoundingClientRect().right; return [...document.querySelectorAll('#grp-repos .scm-repo *')].every((x) => x.getBoundingClientRect().right <= edge)`), true, `nothing past the edge at ${side}px`);
        assert.deepEqual(await T.js(`return [...document.querySelectorAll('#grp-repos .scm-repo')].flatMap((row) => { const parts = [row.querySelector('.scm-repo-name'), row.querySelector('.scm-branch'), row.querySelector('.scm-sync, .scm-publish'), row.querySelector('.scm-more')]
          .filter((x) => x?.getClientRects().length).map((x) => x.getBoundingClientRect()); return parts.slice(1).filter((r, i) => r.left < parts[i].right - 1 || parts[i].width < 12).map((r) => r.left); })`), [], `no part over another at ${side}px`);
        const cut = await T.js(`return [...document.querySelectorAll('#grp-repos .scm-branch-name')].filter((x) => x.scrollWidth > x.clientWidth).map((x) => x.textContent)`);
        if (side >= 300) assert.ok(!cut.includes('2215*'), `a short branch in full at ${side}px`);
        await T.shot(`w91-repos-${side}`);
      }
    } finally { await T.js(`SC.repos = window.__repos; paintScm(); setLayout({ ...S.layout, sideWidth: 300 }); return 1`); }
  });

  step('W91 Comments sits at the bottom of Source Control, folded or open; a session\'s new comment and reply have a dot until opened, the user\'s own never', async () => {
    fs.mkdirSync(path.join(fx.repo, 'w91'), { recursive: true });
    fs.writeFileSync(path.join(fx.repo, FILE), 'const one = 1;\nconst two = 2;\n');
    await T.until('comments read once', `!!CM.key && !!prefs.seen?.[S.info.issue]?.opened`, 10000);
    say({ id: 'w91a', by: 'agent:builder', body: 'Name this better.' });
    say({ id: 'w91b', by: 'user', body: 'My own words.' });
    await T.until('both listed, only the session\'s has a dot', `${rowDot('w91a')} && !!document.querySelector('#grp-comments [data-id="w91b"]') && !${rowDot('w91b')}`, 15000);
    assert.equal(await T.js(`return !!document.querySelector('${SECTION} .fold .unread-dot')`), true, 'the section has it too');
    const gap = () => T.js(`return Math.round(document.querySelector('#side-scroll').getBoundingClientRect().bottom - document.querySelector('${SECTION}').getBoundingClientRect().bottom)`);
    const folded = () => T.js(`return document.querySelector('${SECTION}').classList.contains('is-folded')`);
    for (let i = 0; i < 2; i++) {
      await T.sleep(700);
      assert.ok(Math.abs(await gap()) <= 1, `at the bottom edge, folded: ${await folded()}`);
      await T.shot(`w91-comments-${await folded() ? 'folded' : 'open'}`);
      await T.click(`${SECTION} .fold`);
    }
    await T.js(`openRef('comment:w91a'); return 1`);
    await T.until('viewed: no dot on it or on the section', `!${rowDot('w91a')} && !document.querySelector('${SECTION} .fold .unread-dot')`, 10000);
    say({ id: 'w91b', by: 'user', body: 'My own words.', replies: [{ by: 'agent:builder', at: '2026-12-22T03:31:00Z', body: 'Done.' }] });
    await T.until('the reply gives it a dot', rowDot('w91b'), 15000);
  });

  step('W91 Source Control\'s icon: a dot in its own colour when a file changes or a session comments while the panel is closed; it blinks for 10 seconds, a new comment blinks it again, opening the panel clears it', async () => {
    await T.openTab('scm');
    await T.js(`return scmRefresh().then(() => 1)`);
    await T.until('nothing unread with the panel open', `!document.querySelector('${DOT('scm')}')`, 10000);
    await T.openTab('code');
    await T.js(`return scmRefresh().then(() => 1)`);
    assert.equal(await T.js(`return !!document.querySelector('${DOT('scm')}')`), false, 'files already seen do not light it');
    fs.writeFileSync(path.join(fx.repo, FILE), 'const one = 11;\nconst two = 2;\n');
    await T.js(`return scmRefresh().then(() => 1)`);
    await T.until('the dot', `${label('scm')} === 'Files changed'`, 10000);
    assert.deepEqual(await T.js(`const s = getComputedStyle(document.querySelector('${DOT('scm')}')); return [s.animationDuration, s.animationIterationCount, s.width]`), ['1s', '10', '10px'], 'ten blinks of a second');
    assert.equal(await sameColour('scm'), true, 'the colour of its icon');
    await T.js(`document.querySelector('${DOT('scm')}').getAnimations().forEach((a) => a.finish()); return 1`);
    await T.shot('w91-scm-dot');
    await T.js(`window.__dot = document.querySelector('${DOT('scm')}'); return scmRefresh().then(() => 1)`);
    assert.equal(await T.js(`return window.__dot.isConnected`), true, 'a refresh with nothing new does not blink it again');
    say({ id: 'w91c', by: 'agent:builder', body: 'One more.' });
    await T.until('a new comment is a new dot', `!window.__dot.isConnected && ${label('scm')} === 'Files changed, 1 new comment'`, 15000);
    await T.openTab('scm');
    await T.until('opening the panel clears it', `!document.querySelector('${DOT('scm')}')`, 10000);
  });

  step('W91 the Chats icon: a dot in its own colour for a new message, readable on the selected icon; a solid green one while a session runs, both on the icon\'s corner', async () => {
    await T.js(`S.unread = 0; S.working = true; paintChatBadge(); return 1`);
    assert.deepEqual(await T.js(`const r = document.querySelector('#activity [data-badge="chat"] > .running-dot'), at = r.getBoundingClientRect(), glyph = document.querySelector('#activity [data-sec="chat"] .icon').getBoundingClientRect();
      return [getComputedStyle(r).borderTopWidth, at.left < glyph.right && at.right > glyph.right - 4, at.bottom > glyph.top && at.top < glyph.top + 4]`), ['0px', true, true], 'solid, over the top right corner of the icon');
    await T.shot('w91-chat-running');
    const cards = await T.js(`return [...document.querySelectorAll('.cm-zone .cm-card')].map((c) => { const r = c.firstElementChild.getBoundingClientRect(), x = c.querySelector('[data-fold]').getBoundingClientRect(), face = c.querySelector('[data-fold]').parentElement.parentElement.firstElementChild.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, level: Math.abs((x.top + x.bottom) - (face.top + face.bottom)) < 4 }; }).sort((a, b) => a.top - b.top)`);
    assert.equal(cards.length, 3);
    assert.deepEqual([cards.slice(1).every((c, i) => Math.round(c.top - cards[i].bottom) === 8), cards.every((c) => c.level)], [true, true], `comments on one line have a gap, and × stays beside the badge: ${JSON.stringify(cards)}`);
    await T.js(`S.unread = 1; paintChatBadge(); window.__dot = document.querySelector('${DOT('chat')}'); paintChatBadge(); return 1`);
    assert.deepEqual([await T.js(`return window.__dot.isConnected`), await sameColour('chat')], [true, true]);
    await T.js(`S.unread = 2; paintChatBadge(); return 1`);
    assert.equal(await T.js(`return !window.__dot.isConnected && ${label('chat')} === '2 new in the chat'`), true, 'a second message blinks again');
    await T.openTab('chat');
    await T.js(`document.hasFocus = () => false; S.unread = 1; paintChatBadge(); return 1`);
    await T.js(`document.querySelector('${DOT('chat')}').getAnimations().forEach((a) => a.finish()); return 1`);
    await T.shot('w91-chat-dot-selected');
    await T.js(`delete document.hasFocus; S.unread = 0; paintCards(); return 1`);
    assert.equal(await T.js(`return !!document.querySelector('${DOT('chat')}')`), false);
  });
};
