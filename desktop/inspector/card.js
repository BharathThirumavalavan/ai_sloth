const FeedbackCard = (() => {
  const { h, icon } = M3;
  const own = (el) => {
    el.dataset.area = 'inspect';
    el.style.setProperty('--area', 'var(--color-green)');
    return el;
  };

  function make({ mode, title, about, children, actions }) {
    const heading = h('h2', { class: 'm-0 text-title-large text-on-surface', text: title });
    const supporting = h('div', { class: 'flex flex-col gap-2 text-body-medium text-on-surface-variant' }, about);
    const label = h('span', { class: 'text-label-large', text: mode });
    const el = own(h('section', { 'aria-label': mode, 'data-feedback-card': '', class: 'flex flex-col overflow-hidden rounded-extra-large bg-surface-container-high font-sans shadow-level-3' },
      h('header', { class: 'flex items-center gap-2 bg-primary px-6 py-2 text-on-primary' }, icon('rate_review', { size: 20 }), label),
      h('div', { class: 'flex flex-1 flex-col gap-3 p-6' }, heading, supporting, children, h('div', { class: 'flex flex-wrap justify-end gap-2' }, actions))));
    el.set = ({ mode: which = label.textContent, title: next, about: lines }) => { label.textContent = which; heading.textContent = next; supporting.replaceChildren(...lines); };
    return el;
  }

  return { make, own };
})();
