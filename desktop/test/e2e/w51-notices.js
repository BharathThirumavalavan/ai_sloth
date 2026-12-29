const assert = require('node:assert/strict');

module.exports = (step, T) => {
  const centre = (sel) => T.js(`const e = document.querySelector(${JSON.stringify(sel)}), r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    return [Math.round(x), Math.round(y), r.width > 0 && r.right <= innerWidth && r.bottom <= innerHeight && r.top >= 0 && e.contains(document.elementFromPoint(x, y))]`);
  const press = async (sel, what) => {
    const [x, y, onScreen] = await centre(sel);
    assert.equal(onScreen, true, `${what}: on screen and not covered`);
    T.mouseClick(x, y);
  };

  step('W51 a notification while the window is in front: a card pops up above the status bar with its button; the bell counts it unread; the panel lists it and Clear all empties it', async () => {
    if (/unread/.test(await T.js(`return document.querySelector('#sb-messages').getAttribute('aria-label')`))) {
      await T.click('#sb-messages');
      await T.until('earlier tests\' notifications read', `!/unread/.test(document.querySelector('#sb-messages').getAttribute('aria-label'))`);
      await T.click('#sb-messages');
      await T.until('the panel closed', `!document.querySelector('[aria-label="Notifications"][role=region]')?.checkVisibility()`);
    }
    await T.js(`document.hasFocus = () => true; Object.defineProperty(document, 'hidden', { get: () => false, configurable: true }); window.__hit = ''; Statusbar.desktop({ source: 'waiting', icon: 'key', title: 'Implement replied', body: 'The retry is built and the tests pass.',
      buttons: ['Open chat'], onClick: () => { window.__hit = 'card'; }, onButton: () => { window.__hit = 'button'; } }); return 1`);
    await T.until('the pop-up card', `!!document.querySelector('[data-notice-pop]')`);
    assert.equal(await T.js(`const p = document.querySelector('[data-notice-pop]').getBoundingClientRect(), s = document.querySelector('#statusbar').getBoundingClientRect(); return p.bottom <= s.top && p.right <= innerWidth`), true, 'above the status bar, inside the window');
    assert.match(await T.js(`return document.querySelector('#sb-messages').getAttribute('aria-label')`), /1 unread/);
    await T.shot('w51-pop-up');
    await press('[data-notice-pop] [data-variant="text"]', 'Open chat');
    await T.until('its button ran and the pop-up went', `window.__hit === 'button' && !document.querySelector('[data-notice-pop]')`);
    await press('#sb-messages', 'the bell');
    await T.until('the panel with the card, the bell read', `[...document.querySelectorAll('[aria-label="Notifications"][role=region] button')].some((b) => b.textContent.includes('Implement replied')) && !/unread/.test(document.querySelector('#sb-messages').getAttribute('aria-label'))`);
    await T.shot('w51-panel');
    await press('[aria-label="Notifications"][role=region] [data-variant="tonal"]', 'Clear all');
    await T.until('empty', `document.querySelector('[aria-label="Notifications"][role=region]')?.textContent.includes('No notifications')`);
    await press('#sb-messages', 'the bell again');
    await T.until('the panel closed', `!document.querySelector('[aria-label="Notifications"][role=region]')`);
  });

  step('W51 a plain status message stays in the status line only, an error also goes to the notification panel; rail counts are flat Material red with white numbers', async () => {
    await T.js(`status('Saved.', 'ok'); return 1`);
    assert.doesNotMatch(await T.js(`return document.querySelector('#sb-messages').getAttribute('aria-label')`), /unread/, 'not in the bell');
    await T.js(`status('../desktop/README.md can\\'t be opened: it is not a file in this task\\'s folders', 'bad'); return 1`);
    assert.match(await T.js(`return document.querySelector('#sb-messages').getAttribute('aria-label')`), /1 unread/, 'an error also goes to the bell');
    await press('#sb-messages', 'the bell');
    await T.until('the error in the panel, word for word', `document.querySelector('[aria-label="Notifications"][role=region]')?.textContent.includes("README.md can't be opened: it is not a file in this task's folders")`);
    await T.shot('w51-error-in-panel');
    await press('#sb-messages', 'the bell again');
    await T.until('the panel closed', `!document.querySelector('[aria-label="Notifications"][role=region]')`);
    await T.js(`status(''); return 1`);
    assert.deepEqual(await T.js(`railBadge('scm', M3.countBadge({ count: 9, role: 'attention', label: '9 changes' })); const c = getComputedStyle(document.querySelector('#activity [data-badge="scm"] > span')); return [c.backgroundColor, c.color]`), ['rgb(211, 47, 47)', 'rgb(255, 255, 255)']);
  });

  step('W51 a panel tab with a close: the × sits on its tab and ends it', async () => {
    await T.js(`window.__closed = 0; Panel.register({ id: 'term:w51', title: 'Terminal 9', icon: 'terminal', close: () => { window.__closed++; Panel.unregister('term:w51'); }, mount: () => {} }); Panel.show('term:w51'); return 1`);
    await T.until('its tab with a ×', `!!document.querySelector('[data-close="term:w51"]')`);
    await T.shot('w51-terminal-close');
    await press('[data-close="term:w51"]', 'the ×');
    await T.until('closed once, tab gone', `window.__closed === 1 && !document.querySelector('[data-panel="term:w51"]')`);
    await T.js('Panel.toggle(false)');
  });

  step('W51 a rebase stopped on a conflict: Merge Changes lists the file marked !, the box holds the replayed commit\'s message, the button says Continue', async () => {
    const { execFileSync } = require('node:child_process');
    const git = (...a) => execFileSync('git', ['-C', T.fx.repo, '-c', 'user.name=test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const base = git('branch', '--show-current'), file = T.path.join(T.fx.repo, 'w51-clash.txt');
    git('stash', '--include-untracked');
    try {
      T.fs.writeFileSync(file, 'start\n'); git('add', 'w51-clash.txt'); git('commit', '-qm', 'w51 start');
      git('checkout', '-qb', 'w51-side'); T.fs.writeFileSync(file, 'side\n'); git('commit', '-qam', 'Side takes its own line');
      git('checkout', '-q', base); T.fs.writeFileSync(file, 'base\n'); git('commit', '-qam', 'base line');
      git('checkout', '-q', 'w51-side');
      assert.throws(() => git('rebase', base), 'the rebase stops on the conflict');
      await T.openTab('scm');
      await T.js('return Scm.refresh()');
      const group = `[...document.querySelectorAll('#grp-changes .scm-part')].map((s) => s.textContent).join('|')`;
      await T.until('Merge Changes with the file', `${group}.includes('Merge Changes') && [...document.querySelectorAll('#grp-changes .scm-file[data-letter="C"] .scm-letter')].some((l) => l.textContent === '!')`, 10000);
      assert.deepEqual(await T.js(`return [document.querySelector('#scm-message').value, document.querySelector('#scm-commit-button').getAttribute('aria-label')]`), ['Side takes its own line', 'Continue']);
      await T.shot('w51-rebase');
    } finally {
      if (T.fs.existsSync(git('rev-parse', '--path-format=absolute', '--git-path', 'rebase-merge'))) git('rebase', '--abort');
      git('checkout', '-q', base); git('branch', '-D', 'w51-side'); git('reset', '-q', '--hard', 'HEAD~2'); git('stash', 'pop');
      await T.js('return Scm.refresh()');
    }
  });
};
