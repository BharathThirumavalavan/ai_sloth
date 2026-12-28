'use strict';
const Shortcuts = (() => {
  const USUAL = new Map(KEYS.map((k) => [k[2], k[0]]));
  const MODIFIERS = new Set(['Control', 'Shift', 'Alt', 'Meta', 'AltGraph']);
  const EDITING = new Set(['ctrl+c', 'ctrl+v', 'ctrl+x', 'ctrl+z', 'ctrl+y', 'ctrl+shift+z']);
  const SAID = [];
  for (const k of KEYS) k[0] = prefs.keys?.[k[2]] ?? k[0];

  const commandWith = (id) => KEYS.find((k) => k[2] === id);
  const keysOf = (id) => commandWith(id)[0];
  const withKeys = (words, keys) => (keys ? `${words} (${keys})` : words);
  const inMenu = (id) => keysOf(id).split('+').map(capital).join('+');
  function say(words, id) {
    if (!SAID.some(([w, i]) => w === words && i === id)) SAID.push([words, id]);
    return withKeys(words, keysOf(id));
  }

  function relabel(id, was, now) {
    const next = new Map(SAID.filter(([, i]) => i === id).map(([words]) => [withKeys(words, was), withKeys(words, now)]));
    for (const el of document.querySelectorAll('[aria-label], [data-tip]')) {
      for (const name of ['aria-label', 'data-tip']) if (next.has(el.getAttribute(name))) el.setAttribute(name, next.get(el.getAttribute(name)));
    }
  }
  function set(id, keys) {
    const was = keysOf(id);
    commandWith(id)[0] = keys;
    prefs.keys = { ...prefs.keys, [id]: keys };
    if (keys === USUAL.get(id)) delete prefs.keys[id];
    relabel(id, was, keys);
  }
  async function change(id, keys) {
    const holder = KEYS.find((k) => k[0] === keys && k[2] !== id);
    if (holder && !await M3.choose({ icon: 'warning', headline: `${keys} is taken`, body: `It is the shortcut of “${holder[1]}”, which is left without one if you use it here.`,
      choices: [{ label: 'Cancel', variant: 'text', value: null }, { label: 'Use it here', value: 'use' }] })) return;
    if (holder) set(holder[2], '');
    set(id, keys);
    savePrefs();
    Tabs.paint();
    Statusbar.paintBar();
    Settings.paint();
  }

  const refusal = (keys) => (EDITING.has(keys) ? `${keys} stays as it is: it edits text everywhere.`
    : !/^(ctrl|alt)\+|\+alt\+/.test(keys) && !/^(shift\+)?f\d+$/.test(keys) ? 'Hold Ctrl or Alt with another key, or press a function key.' : null);
  function listen(id, button) {
    const stop = () => { removeEventListener('keydown', press, true); button.removeEventListener('blur', leave); };
    const leave = () => { stop(); button.setLabel(keysOf(id) || 'None'); };
    function press(e) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (MODIFIERS.has(e.key)) return;
      leave();
      const keys = keyOf(e), refused = e.key !== 'Escape' && refusal(keys);
      if (refused) status(refused, 'bad'); else if (e.key !== 'Escape' && keys !== keysOf(id)) change(id, keys);
    }
    button.setLabel('Press the new keys…');
    addEventListener('keydown', press, true);
    button.addEventListener('blur', leave);
  }

  function row([keys, words, id]) {
    const button = withId(M3.button({ label: keys || 'None', variant: 'tonal', size: 32, onClick: () => listen(id, button) }), null, { 'data-shortcut': id, 'aria-label': `${words}: ${keys || 'no shortcut'}. Change it` });
    const reset = keys !== USUAL.get(id) && withId(M3.iconButton({ icon: 'undo', label: `Back to ${USUAL.get(id)}`, size: 32, onClick: () => change(id, USUAL.get(id)) }), null, { 'data-shortcut-reset': id });
    return h('div', { class: 'st-row static' }, h('span', { text: words }), h('span', { class: 'flex items-center gap-2' }, reset, button));
  }
  const page = () => [pageHead('Shortcuts', 'Click a shortcut, then press the new keys. Esc keeps the old ones.'), h('div', { class: 'st-list' }, KEYS.map(row))];

  document.addEventListener('keydown', (e) => {
    if (prefs.keys?.[commandOf(e)?.[2]] === undefined) return;
    onKey(e);
    if (e.defaultPrevented) e.stopPropagation();
  }, true);

  return { say, inMenu, page };
})();
