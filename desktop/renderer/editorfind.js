'use strict';

(function (root) {
  const GAP_AROUND = 12;

  function roomAbove(ed) {
    let zone = null, was = 0;
    return (px) => {
      if (px === was || !ed.getOption(root.monaco.editor.EditorOption.find).addExtraSpaceOnTop) return;
      was = px;
      const top = ed.getScrollTop(), before = ed.getTopForLineNumber(1);
      ed.changeViewZones((zones) => {
        if (zone) zones.removeZone(zone);
        zone = px ? zones.addZone({ afterLineNumber: 0, heightInPx: px, domNode: document.createElement('div'), suppressMouseDown: false }) : null;
      });
      if (top) ed.setScrollTop(top + ed.getTopForLineNumber(1) - before);
    };
  }

  function wire(ed) {
    const { monaco, M3 } = root, control = ed.getContribution('editor.contrib.findController');
    if (!control) return;
    // The editor keeps its search; only its own find box is never made.
    control._createFindWidget = control.highlightFindOptions = () => {};
    const state = control.getState();
    const bar = M3.searchField({ placeholder: 'Find', label: 'Find in this file', toggles: true, floating: true,
      onChange: ({ text, matchCase, wholeWord, regex }) => state.change({ searchString: text, matchCase, wholeWord, isRegex: regex }, true),
      onStep: (by) => (by < 0 ? control.moveToPrevMatch() : control.moveToNextMatch()),
      onSelection: () => { control.toggleSearchScope(); paint(); },
      onClose: () => control.closeFindWidget(),
      replace: { onReplace: (all) => (all ? control.replaceAll() : control.replace()), onOpen: (on) => state.change({ isReplaceRevealed: on }, false) } });
    bar.classList.add('fv-find');
    const holder = M3.h('div', { class: 'fv-float' }, bar), setRoom = roomAbove(ed);
    const room = () => setRoom(bar.offsetHeight && bar.offsetHeight + GAP_AROUND);
    const paint = () => {
      bar.set({ text: state.searchString, matchCase: state.matchCase, wholeWord: state.wholeWord, regex: state.isRegex, selected: !!state.searchScope });
      bar.found(state.matchesPosition - 1, state.matchesCount);
    };
    const canReplace = () => bar.canReplace(!ed.getOption(monaco.editor.EditorOption.readOnly));
    bar.replacing.addEventListener('input', () => state.change({ replaceString: bar.replacing.value }, false));
    state.onFindReplaceStateChange((e) => {
      paint();
      if (e.isReplaceRevealed) bar.openReplace(state.isReplaceRevealed);
      if (e.isRevealed) bar.classList.toggle('open', state.isRevealed);
    });
    const start = control.start.bind(control);
    control.start = async (how, next) => {
      await start(how, next);
      const field = how.shouldFocus === 2 ? bar.replacing : how.shouldFocus === 1 && bar.input;
      if (field) { field.focus(); field.select(); }
    };
    ed.onDidChangeConfiguration(canReplace);
    canReplace();
    ed.addOverlayWidget({ getId: () => 'sloth.find', getDomNode: () => holder, getPosition: () => null });
    new ResizeObserver(room).observe(bar);
  }

  root.EditorFind = { wire };
})(window);
