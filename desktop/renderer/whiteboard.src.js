import React from 'react';
import { createRoot } from 'react-dom/client';
import { Excalidraw, convertToExcalidrawElements, restoreElements } from '@excalidraw/excalidraw';
import { parseMermaidToExcalidraw } from '@excalidraw/mermaid-to-excalidraw';
import '@excalidraw/excalidraw/index.css';

const VIRGIL = 1;

let font = null;
const loadFont = () => (font ||= new FontFace('Virgil', `url(${window.EXCALIDRAW_ASSET_PATH}fonts/Virgil/Virgil-Regular.woff2)`).load()
  .then((face) => document.fonts.add(face)).catch((e) => { font = null; console.error(e); }));

const inVirgil = (e) => ({ ...e, ...(e.type === 'text' && { fontFamily: VIRGIL }), ...(e.label && { label: { ...e.label, fontFamily: VIRGIL } }) });

function measureAgain(elements) {
  const measured = new Map(restoreElements(elements, null, { repairBindings: true, refreshDimensions: true }).map((e) => [e.id, e]));
  return elements.map((e) => (e.type === 'text' && e.fontFamily === VIRGIL && measured.get(e.id)) || e);
}

export async function open(el, { source, saved, onChange }) {
  await loadFont();
  const elements = saved?.elements ? measureAgain(saved.elements)
    : convertToExcalidrawElements((await parseMermaidToExcalidraw(source)).elements.map(inVirgil));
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
