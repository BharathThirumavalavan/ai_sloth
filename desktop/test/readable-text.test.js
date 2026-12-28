'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const RENDERER = path.join(__dirname, '../renderer');
const TOO_SMALL = /font-size:\s*(?:\d|1[01])(?:\.\d+)?px|font:[^;]*?\b(?:\d|1[01])(?:\.\d+)?px/;
const TOO_THIN = /font-weight:\s*(?:[1-4]00|lighter|normal)\b|font:(?!\s*(?:[5-9]00\b|inherit|unset|initial|var\())|\bfont-(?:thin|extralight|light|normal)\b/;
const EXEMPT = /Material Symbols|@font-face|icon-filled/;
const own = (f) => /\.(html|js|css)$/.test(f) && !/^(xterm|tailwind\.css)/.test(f);

const unreadable = (text) => text.split('\n').flatMap((line, i) =>
  !EXEMPT.test(line) && (TOO_SMALL.test(line) || TOO_THIN.test(line)) ? [`${i + 1}: ${line.trim().slice(0, 80)}`] : []);

test('the check finds text under 12 px or under weight 500, and passes readable text', () => {
  assert.equal(unreadable('.a { font-size: 11px; }').length, 1);
  assert.equal(unreadable('.a { font: 600 10px/1 var(--font-sans); }').length, 1);
  assert.equal(unreadable('.a { font-weight: 400; }').length, 1);
  assert.equal(unreadable('--text-x--font-weight: 300;').length, 1);
  assert.equal(unreadable('.a { font: 400 14px var(--font-sans); }').length, 1);
  assert.equal(unreadable("h('b', { class: 'font-normal text-sm' })").length, 1);
  assert.equal(unreadable('body{font:13px/1.7 sans-serif}').length, 1);
  assert.deepEqual(unreadable('.a { font-size: 12px; font-weight: 500; } .b { font: 700 13px/20px var(--font-sans); } .c { font-size: 112px; }'), []);
  assert.deepEqual(unreadable(".i { font: 400 16px/1 'Material Symbols Rounded'; }"), []);
});

test('no file in the window sets text under 12 px or under weight 500', () => {
  const files = [...fs.readdirSync(RENDERER), ...fs.readdirSync(path.join(RENDERER, 'components')).map((f) => `components/${f}`), ...['card.js', 'page.js', 'tour/panel.js'].map((f) => `../inspector/${f}`)];
  const bad = files.filter((f) => own(path.basename(f))).flatMap((f) => unreadable(fs.readFileSync(path.join(RENDERER, f), 'utf8')).map((l) => `${f}:${l}`));
  assert.deepEqual(bad, []);
});
