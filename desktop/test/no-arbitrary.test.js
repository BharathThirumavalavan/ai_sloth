'use strict';
// The user's rule: Tailwind's standard scale only (mx-2, never mx-[10px]); no arbitrary value in square brackets, in any
// of the window's own files. Fails with the file, line and class.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const RENDERER = path.join(__dirname, '../renderer');
// a utility or variant with a bracket after its dash (mx-[10px], w-[37%], data-[x]:flex), or an arbitrary variant ([&>p]:flex)
const ARBITRARY = /(?:^|[\s"'`:{(])!?-?(?:[a-z][\w:/.-]*-\[[^\]\s]+\]|\[&[^\]\s]+\]:)/;
// the window's own files: not the vendored terminal scripts, not the built or source stylesheets of Tailwind itself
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
  const files = [...fs.readdirSync(RENDERER), ...fs.readdirSync(path.join(RENDERER, 'components')).map((f) => `components/${f}`)];  // and the Material components
  const bad = files.filter((f) => own(path.basename(f))).flatMap((f) => arbitrary(fs.readFileSync(path.join(RENDERER, f), 'utf8')).map((l) => `${f}:${l}`));
  assert.deepEqual(bad, []);
});
