// The short text an agent reads back from a whiteboard instead of the drawing: its boxes, its arrows and its notes.
// Pure: it takes the board's elements (Excalidraw's own records) and returns lines of plain words.
(function (root) {
  const SHAPES = new Set(['rectangle', 'diamond', 'ellipse']);
  const words = (s) => String(s || '').replace(/\s+/g, ' ').trim();

  function outline(elements) {
    const els = (elements || []).filter((e) => !e.isDeleted);
    const labelOf = (el) => words(els.filter((t) => t.type === 'text' && t.containerId === el.id).map((t) => t.text).join(' '));
    const byId = new Map(els.map((e) => [e.id, e]));
    const nameOf = (binding) => {
      const el = binding && byId.get(binding.elementId);
      return el ? labelOf(el) || '(unnamed box)' : '(loose end)';
    };
    const boxes = els.filter((e) => SHAPES.has(e.type)).map((e) => `${labelOf(e) || '(unnamed box)'}${e.type === 'diamond' ? ' (a decision)' : ''}`);
    const arrows = els.filter((e) => e.type === 'arrow').map((a) => `${nameOf(a.startBinding)} -> ${nameOf(a.endBinding)}${labelOf(a) ? ` (${labelOf(a)})` : ''}`);
    const notes = els.filter((e) => e.type === 'text' && !e.containerId).map((t) => words(t.text)).filter(Boolean);
    const pictures = els.filter((e) => e.type === 'image').length;
    const part = (title, rows) => (rows.length ? [`${title}:`, ...rows.map((r) => `- ${r}`)] : []);
    return [...part('Boxes', boxes), ...part('Arrows', arrows), ...part('Notes', notes),
      ...(pictures ? [`Pictures: ${pictures} (drawn, not editable)`] : [])].join('\n');
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { outline };
  else root.Outline = { outline };
})(typeof window !== 'undefined' ? window : globalThis);
