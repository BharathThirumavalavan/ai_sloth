'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const RENDERER = path.join(__dirname, '../renderer');
const ARBITRARY = /(?:^|[\s"'`:{(])!?-?(?:[a-z][\w:/.-]*-\[[^\]\s]+\]|\[&[^\]\s]+\]:)/;
const own = (f) => /\.(html|js|css)$/.test(f) && !/^(xterm|tailwind\.css|tw\.src\.css)/.test(f);

const arbitrary = (text) => text.split('\n').flatMap((line, i) => ARBITRARY.test(line) ? [`${i + 1}: ${line.trim().slice(0, 80)}`] : []);

test('the check finds a bracket class and passes the standard scale', () => {
  assert.equal(arbitrary('<p class="mx-[10px]">').length, 1);
  assert.equal(arbitrary('<p class="flex md:w-[37%] p-2">').length, 1);
  assert.equal(arbitrary('<p class="text-[13px] bg-[#123]">').length, 1);
  assert.equal(arbitrary('<p class="[&>p]:flex">').length, 1);
  assert.deepEqual(arbitrary('<p class="mx-2 w-1/2 text-sm bg-teal">'), []);
  assert.deepEqual(arbitrary('a[href] { } button[aria-pressed="true"] { } list[0]'), []);
});

test('no file in the window uses an arbitrary Tailwind value', () => {
  const files = [...fs.readdirSync(RENDERER), ...fs.readdirSync(path.join(RENDERER, 'components')).map((f) => `components/${f}`), ...['card.js', 'page.js', 'tour/panel.js'].map((f) => `../inspector/${f}`)];
  const bad = files.filter((f) => own(path.basename(f))).flatMap((f) => arbitrary(fs.readFileSync(path.join(RENDERER, f), 'utf8')).map((l) => `${f}:${l}`));
  assert.deepEqual(bad, []);
});
