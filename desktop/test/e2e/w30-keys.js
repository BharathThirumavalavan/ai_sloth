// W30: VS Code's keys: ctrl+` for the panel, the command palette (ctrl+shift+p), Go to File (ctrl+p) and the tab keys.
// Shots: w30-palette, w30-files.
module.exports = (step, T) => {
  const { assert } = T;
  const onPage = async (k, mods = ['control']) => { await T.js('msg.focus()'); T.key(k, mods); };  // the keys on the window's page, not in a terminal
  const palette = `document.querySelector('#palette[open]')`;
  const rows = `[...document.querySelectorAll('#palette [role="option"]')].map((r) => r.textContent)`;
  const typeIn = (text) => { for (const c of text) T.key(c); };

  step('W30 ctrl+` toggles the terminal as in VS Code: with none it opens the panel on a new one; from a terminal too', async () => {
    const shells = `[...document.querySelectorAll('#panel-tabs [data-panel^="term:"]')].map((b) => b.dataset.panel)`;
    await T.js('if (S.layout.panelOpen) Panel.toggle(false)');
    assert.deepEqual(await T.js(`return ${shells}`), [], 'no terminal yet');
    await onPage('`');
    await T.until('ctrl+` opens the panel on a new terminal', `S.layout.panelOpen && Panel.shown() === 'term:terminal-1' && ${shells}.length === 1`, 8000);
    await onPage('`');
    await T.until('ctrl+` shuts it', `document.querySelector('#panel').hidden && !S.layout.panelOpen`);
    await T.js(`Panel.show('problems')`);
    await onPage('`');
    await T.until('from another panel tab: ctrl+` shows the terminal, no new one', `Panel.shown() === 'term:terminal-1' && ${shells}.length === 1`);
    await T.js('Panel.toggle(false)');
    const fromTerminal = (code, shift) => `passKey(new KeyboardEvent('keydown', { code: '${code}', ctrlKey: true, shiftKey: ${shift} }))`;
    assert.deepEqual(await T.js(`return [${fromTerminal('Backquote', false)}, S.layout.panelOpen, ${fromTerminal('KeyP', false)}, ${fromTerminal('KeyW', false)}]`), [true, true, false, false],
      'a terminal hands ctrl+` to the window and keeps ctrl+p and ctrl+w for its shell');
    await T.js(`closeShell('terminal-1'); Panel.toggle(false)`);
  });

  step('W30 ctrl+shift+p lists every command with its key; typing filters, Enter runs the first, Esc closes without running', async () => {
    await onPage('p', ['control', 'shift']);
    await T.until('the palette, on commands', `${palette} && document.activeElement === document.querySelector('#palette input') && document.querySelector('#palette input').value === '>' && ${rows}.length > 0`);
    assert.deepEqual(await T.js(`return ${rows}.length === KEYS.filter((k) => k[2]).length && ${rows}.slice(0, 3)`), ['Show all commandsctrl+shift+p', 'Go to filectrl+p', 'Toggle the terminalctrl+`'],
      'every command, each with its key');
    await T.shot('w30-palette');
    const side = await T.js('return S.layout.sideOpen');
    typeIn('sidebar');
    await T.until('filtered to the side bar', `${rows}[0] === 'Toggle the side barctrl+b'`);
    T.key('Enter');
    await T.until('Enter ran it and closed the palette', `!${palette} && S.layout.sideOpen === ${!side}`);
    await onPage('p', ['control', 'shift']);
    await T.until('open again', `${palette} && document.activeElement === document.querySelector('#palette input')`);
    typeIn('sidebar');
    T.key('Escape');
    await T.until('Esc closed it', `!${palette}`);
    assert.equal(await T.js('return S.layout.sideOpen'), !side, 'Esc ran nothing');
    await T.js(`toggleSide(${side})`);
  });

  step('W30 ctrl+p finds a file by name and opens it; ctrl+w, ctrl+shift+t, ctrl+pageup, ctrl+shift+e/g and ctrl+alt+i (Chat) work as in VS Code', async () => {
    const { paths } = await T.call('files_paths', {});
    const file = paths.find((p) => p.includes('/')) || paths[0];
    await T.js(`setLayout(Layout.layoutOf({ activity: S.layout.activity, sideOpen: S.layout.sideOpen }))`);  // the chat alone, whatever earlier parts left open
    await onPage('p');
    await T.until('the palette, on files', `${palette} && document.querySelector('#palette input').value === '' && ${rows}.length > 0`);
    typeIn(file.split('/').pop());
    await T.until('the file first', `${rows}[0] === ${JSON.stringify(file)}`);
    await T.shot('w30-files');
    T.key('Enter');
    const shown = `S.view === 'file' && activeTab()?.key === ${JSON.stringify(`file:${file}`)}`;
    await T.until('Enter opened the file', `!${palette} && ${shown}`);
    await T.click(`.egroup [data-key=${JSON.stringify(`file:${file}`)}]`);  // its tab: the keys in the file's group, not in the chat's box (the chat may close now)
    T.key('w', ['control']);
    await T.until('ctrl+w closed it', `!Layout.groupOf(S.layout, ${JSON.stringify(`file:${file}`)})`);
    await onPage('t', ['control', 'shift']);
    await T.until('ctrl+shift+t opened it again', shown);
    await onPage('PageUp');
    await T.until('ctrl+pageup: the tab before it', `activeTab()?.key !== ${JSON.stringify(`file:${file}`)}`);
    await onPage('PageDown');
    await T.until('ctrl+pagedown: back to it', shown);
    await onPage('e', ['control', 'shift']);
    await T.until('ctrl+shift+e: Explorer', `S.layout.sideOpen && S.layout.activity === 'code'`);
    await onPage('g', ['control', 'shift']);
    await T.until('ctrl+shift+g: Source Control', `S.layout.activity === 'scm'`);
    await onPage('i', ['control', 'alt']);
    await T.until('ctrl+alt+i: the Chat part, and the chat\'s tab in front of the file', `S.layout.activity === 'chat' && S.layout.sideOpen && activeTab()?.key === 'chat' && document.querySelector('#view-chat').getClientRects().length > 0`);
    await T.js(`const key = ${JSON.stringify(`file:${file}`)}; showTab(key, Layout.groupOf(S.layout, key).id)`);
    await T.until('the file in front again', shown);
    await onPage('w');
  });
};
