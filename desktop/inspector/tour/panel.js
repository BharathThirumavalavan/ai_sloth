const TourPanel = (() => {
  const { h } = M3;
  const field = M3.textField({ label: 'What should change?', placeholder: 'What should change? (optional)', rows: 3 });
  const said = h('p', { class: 'm-0 text-body-medium text-on-surface', role: 'status' });
  let answer = null;
  const answerWith = (verdict) => { const give = answer; off(true); give?.({ verdict, words: field.input.value.trim() }); };
  const key = (label, verdict, variant, icon) => M3.button({ label, variant, icon, size: 40, disabled: true, onClick: () => answerWith(verdict) });
  const keys = [key('Stop', 'stop', 'text'), key('Show again', 'again', 'text'), key('Wrong', 'wrong', 'tonal', 'close'), key('Right', 'right', 'filled', 'check')];
  const card = FeedbackCard.make({ mode: 'Tour feedback', title: '', about: [], children: [said, h('div', { class: 'flex-1' }), field], actions: keys });
  card.classList.add('min-h-screen');
  card.firstElementChild.style.setProperty('-webkit-app-region', 'drag');
  document.body.append(card);

  function off(on) {
    for (const k of keys) k.disabled = on;
    if (on) answer = null;
  }
  const line = (label, text) => text && h('p', { class: 'm-0' }, h('b', { class: 'font-semibold text-primary', text: `${label} ` }), text);

  return {
    show(at, count, { title, about, real, pretend }) {
      card.set({ mode: `Tour feedback · part ${at} of ${count}`, title, about: [...about.map((text) => h('p', { class: 'm-0', text })), line('Real:', real), line('Pretend:', pretend)].filter(Boolean) });
      field.input.value = '';
      off(true);
      said.textContent = 'Playing. Watch the outlined place in the window.';
    },
    ask(words) {
      said.textContent = words;
      off(false);
      return new Promise((give) => { answer = give; });
    },
    finish({ file, summary }) {
      card.set({ mode: 'Tour feedback · finished', title: 'Your report is saved', about: [h('p', { class: 'm-0', text: `${summary}.` }), h('p', { class: 'm-0 break-all font-mono text-code', text: file })] });
      said.textContent = 'The session that played this tour gets the report too.';
      field.remove();
      return new Promise((give) => {
        const end = (label, next, variant) => M3.button({ label, variant, size: 40, onClick: () => give(next) });
        keys[0].parentElement.replaceChildren(end('Close', 'close', 'text'), end('Copy for Claude', 'copy', 'tonal'), end('Open report', 'open', 'filled'));
      });
    },
  };
})();
