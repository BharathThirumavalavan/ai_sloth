// The whiteboard (Excalidraw, MIT): bundled by tools/build-whiteboard.js into vendor/whiteboard/ and loaded by figure.js
// the first time one opens. open() turns a Mermaid diagram's text into an editable board, or restores a saved one.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { Excalidraw, convertToExcalidrawElements } from '@excalidraw/excalidraw';
import { parseMermaidToExcalidraw } from '@excalidraw/mermaid-to-excalidraw';
import '@excalidraw/excalidraw/index.css';

const VIRGIL = 1;  // the hand-drawn face we ship: Excalifont, Excalidraw's default, has no licence we could confirm

// source: the Mermaid text; saved: a scene kept earlier ({ elements }) or null; onChange(elements): called after each edit.
// Returns the board's own handle: destroy() and api (Excalidraw's, for the tests to drive).
export async function open(el, { source, saved, onChange }) {
  let elements = saved?.elements;
  if (!elements) {
    const { elements: skeleton } = await parseMermaidToExcalidraw(source);
    elements = convertToExcalidrawElements(skeleton).map((e) => (e.type === 'text' ? { ...e, fontFamily: VIRGIL } : e));
  }
  let api = null;
  const root = createRoot(el);
  root.render(React.createElement(Excalidraw, {
    initialData: { elements, appState: { theme: 'dark', currentItemFontFamily: VIRGIL }, scrollToContent: true },
    UIOptions: { canvasActions: { loadScene: false, export: false, saveAsImage: false } },
    excalidrawAPI: (a) => { api = a; },
    onChange: (els) => onChange?.(els),
  }));
  return { destroy: () => root.unmount(), get api() { return api; } };
}
