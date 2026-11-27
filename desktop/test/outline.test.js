'use strict';
// The text an agent reads back from a whiteboard: boxes, arrows and notes, never the drawing.
const test = require('node:test');
const assert = require('node:assert/strict');
const { outline } = require('../renderer/outline.js');

const box = (id, type = 'rectangle') => ({ id, type });
const text = (id, t, containerId = null) => ({ id, type: 'text', text: t, containerId });
const arrow = (id, from, to) => ({ id, type: 'arrow', startBinding: from && { elementId: from }, endBinding: to && { elementId: to } });

test('boxes, labelled arrows and a loose note become short lines', () => {
  const els = [box('a'), text('ta', 'Start', 'a'), box('b', 'diamond'), text('tb', 'Ok?', 'b'), arrow('x', 'a', 'b'), text('tx', 'go', 'x'), text('n', 'Check\nthis')];
  assert.equal(outline(els), ['Boxes:', '- Start', '- Ok? (a decision)', 'Arrows:', '- Start -> Ok? (go)', 'Notes:', '- Check this'].join('\n'));
});

test('deleted elements, unlabelled boxes, loose arrow ends and pictures are told plainly', () => {
  const els = [box('a'), { ...box('gone'), isDeleted: true }, arrow('x', 'a', null), { id: 'p', type: 'image' }];
  assert.equal(outline(els), ['Boxes:', '- (unnamed box)', 'Arrows:', '- (unnamed box) -> (loose end)', 'Pictures: 1 (drawn, not editable)'].join('\n'));
});

test('an empty board is an empty outline', () => assert.equal(outline([]), ''));
