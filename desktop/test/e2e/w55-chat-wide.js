const assert = require('node:assert/strict');

module.exports = (step, T) => {
  const press = async (sel, what) => {
    const [x, y, ok] = await T.js(`const e = document.querySelector(${JSON.stringify(sel)}), r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      return [Math.round(x), Math.round(y), r.width > 0 && e.contains(document.elementFromPoint(x, y))]`);
    assert.equal(ok, true, `${what}: on screen and not covered`);
    T.mouseClick(x, y);
  };
  const PANEL = '[aria-label="Notifications"][role=region]';

  step('W55 the chat reads wide: its column grows with the window, 24px from each side on a narrow one, never past 1400px; Settings keeps its 800px page', async () => {
    await T.closeStart();
    await T.js(`showChat()`);
    const was = T.win.getContentSize(), widths = {};
    for (const [w, h] of [[1100, 800], [1600, 1000], [2400, 1200]]) {
      await T.size(w, h);
      widths[w] = await T.js(`const c = document.querySelector('#chat'), s = getComputedStyle(c), box = document.querySelector('#composer').getBoundingClientRect();
        return [Math.round(c.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight)), Math.round(c.clientWidth), Math.round(box.width)]`);
      await T.shot(`w55-chat-${w}`);
    }
    await T.size(...was);
    const [n, m, b] = [widths[1100], widths[1600], widths[2400]];
    assert.ok(n[0] >= n[1] - 2 * 24 - 8 - 2, `narrow: the messages use all but the side margins (${JSON.stringify(n)})`);
    assert.ok(m[0] > 800 && m[0] >= m[1] * 0.9, `wide: past the old 800px, about the whole width (${JSON.stringify(m)})`);
    assert.ok(b[0] <= 1400 && b[0] > m[0], `very wide: grows, up to 1400px (${JSON.stringify(b)})`);
    assert.ok(Math.abs(m[2] - m[0]) <= 10, `the message box as wide as the messages (${JSON.stringify(m)})`);
  });

  step('W55 a chat message while the chat is on screen raises no notification, even with the side bar on another part; the down arrow of a notification group opens it and the panel stays', async () => {
    await T.js(`document.hasFocus = () => true; Object.defineProperty(document, 'hidden', { get: () => false, configurable: true }); showChat()`);
    await T.openTab('code');
    await T.until('the chat on screen, the side bar on Files', `chatShown() && S.layout.activity === 'code' && S.layout.sideOpen`);
    const before = await T.js(`return [S.unread || 0, document.querySelector('#sb-messages').getAttribute('aria-label')]`);
    await T.js(`newMessages([{ type: 'note', from: 'coordinator', title: 'W55 note', text: 'seen already' }])`);
    await T.sleep(300);
    assert.deepEqual(await T.js(`return [S.unread || 0, document.querySelector('#sb-messages').getAttribute('aria-label'), !!document.querySelector('[data-notice-pop]')]`), [...before, false], 'no count, no pop-up');

    await T.js(`for (const n of [1, 2]) Statusbar.remember({ source: 'w55', icon: 'forum', title: 'Plan replied', text: 'Lint after the build step: not all checked ' + n }); document.querySelector('[data-notice-pop]')?.remove()`);
    await press('#sb-messages', 'the bell');
    await T.until('the panel', `!!document.querySelector('${PANEL}')?.checkVisibility()`);
    assert.equal(await T.js(`return !!document.querySelector('${PANEL} [aria-label="Notification settings"]')`), false, 'no settings gear in the panel');
    await press(`${PANEL} [aria-label="Show each of them"]`, 'the down arrow');
    await T.until('the group open, the panel still there', `!!document.querySelector('${PANEL} [aria-label="Fold them"]') && document.querySelector('${PANEL}').checkVisibility()`);
    await T.sleep(200);
    assert.equal(await T.js(`return !!document.querySelector('${PANEL}')?.checkVisibility() && document.querySelector('${PANEL}').contains(document.activeElement)`), true, 'it stays open, the keys on the arrow');
    await T.shot('w55-notice-open');
    await press(`${PANEL} [data-variant="tonal"]`, 'Clear all');
    await press('#sb-messages', 'the bell again');
    await T.until('the panel closed', `!document.querySelector('${PANEL}')?.checkVisibility()`);
    await T.js(`status('')`);
  });

  step('W55 a terminal in the editor is renamed from its tab: Rename in its right-click menu, or a double click', async () => {
    await T.js(`if (!S.layout.panelOpen) Panel.toggle(true)`);
    await T.click('#panel-add');
    await T.until('a terminal in the panel', `Panel.shown()?.startsWith('term:')`, 15000);
    const name = await T.js(`return Panel.shown().slice('term:'.length)`);
    await T.js(`shellToEditor(${JSON.stringify(name)}, S.layout.focus, Infinity)`);
    const tab = `#doc-head [data-key="shell:${name}"]`;
    await T.until('its editor tab', `!!document.querySelector('${tab}')`);
    await T.js(`const t = document.querySelector('${tab}'), r = t.getBoundingClientRect(); t.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 10, clientY: r.top + 10 }))`);
    await T.until('Rename in its menu', `[...document.querySelectorAll('[role=menu] [role=menuitem]')].some((m) => m.textContent.startsWith('Rename'))`);
    await T.js(`[...document.querySelectorAll('[role=menu] [role=menuitem]')].find((m) => m.textContent.startsWith('Rename')).click()`);
    await T.until('the rename box', `!!document.querySelector('dialog[open] input')`);
    await T.js(`const i = document.querySelector('dialog[open] input'); i.value = 'Build watch'; i.dispatchEvent(new InputEvent('input', { bubbles: true })); [...document.querySelectorAll('dialog[open] button')].find((b) => b.textContent.trim() === 'Rename').click()`);
    await T.until('the tab named so', `document.querySelector('${tab} [data-part=label]')?.textContent === 'Build watch'`);
    await T.js(`document.querySelector('${tab}').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
    await T.until('a double click asks for a name too', `!!document.querySelector('dialog[open] input')`);
    assert.equal(await T.js(`return document.querySelector('dialog[open] input').value`), 'Build watch');
    await T.js(`[...document.querySelectorAll('dialog[open] button')].find((b) => /cancel/i.test(b.textContent)).click()`);
    await T.js(`closeTab('shell:${name}', Layout.groupOf(S.layout, 'shell:${name}').id); Panel.toggle(false)`);
  });

  step('W55 a new terminal after one closed from an editor tab gets its own id and shows its own text, not a blank', async () => {
    const { fx, fs, path } = T, on = `document.querySelector('#panel-tabs .panel-tab.on')?.dataset.panel`;
    fs.writeFileSync(path.join(fx.hcDir, 'attach.txt'), 'A PLAIN SHELL\r\n');
    await T.js('Panel.toggle(true)');
    await T.click('#panel-add');
    await T.until('a terminal in the panel', `${on}?.startsWith('term:')`, 15000);
    const name = await T.js(`return Panel.shown().slice('term:'.length)`), frames = `[...document.querySelectorAll('iframe[data-term="${name}"]')]`;
    await T.until('it is live in the panel', `S.terms.get('${name}')?.live`, 8000);
    await T.js(`shellToEditor(${JSON.stringify(name)}, S.layout.focus, Infinity)`);
    await T.until('its editor tab, live', `S.terms.get('${name}')?.live`, 8000);
    await T.js(`closeTab('shell:${name}', Layout.groupOf(S.layout, 'shell:${name}').id); Panel.toggle(true)`);
    await T.until('closed', `!Layout.groupOf(S.layout, 'shell:${name}')`);
    await T.until('its page gone with it', `${frames}.length === 0`);
    await T.click('#panel-add');
    await T.until('a new terminal in the panel', `${on}?.startsWith('term:terminal-') && ${on} !== 'term:${name}'`, 8000);
    const again = await T.js(`return Panel.shown().slice('term:'.length)`), page = `[...document.querySelectorAll('iframe[data-term="${again}"]')]`;
    await T.until('one page for it, showing its text', `${page}.length === 1 && !${page}[0].hidden && ${page}[0].getBoundingClientRect().height > 50 && (${page}[0].contentWindow.termText?.() || '').includes('A PLAIN SHELL')`, 8000);
    await T.shot('w55-terminal-again');
    await T.js(`closeShell('${again}'); Panel.toggle(false)`);
    fs.rmSync(path.join(fx.hcDir, 'attach.txt'));
  });
};
