'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { ATS, ROOT } = require('../helpers/app');
require(path.join(ROOT, 'assets/js/ui.js')); // helpers load the data modules; the UI builders sit on top
const U = ATS.ui;

test('ui builders escape by default: table cells, stat values, slide sub/foot', () => {
  const tbl = U.table(['H'], [['<img src=x onerror=alert(1)>']]);
  assert.ok(tbl.includes('&lt;img'), 'cell markup is escaped');
  assert.ok(!tbl.includes('<img'), 'no live img tag reaches the page');
  assert.ok(U.table(['H'], [[U.raw('<b>x</b>')]]).includes('<b>x</b>'), 'U.raw passes intentional HTML through');
  assert.ok(U.table(['H'], [['line one\nline two']]).includes('line one<br>line two'), 'cell line breaks still render');
  assert.ok(U.stat('<b>1</b>', 'L').includes('&lt;b&gt;1&lt;/b&gt;'), 'stat value is escaped');
  assert.ok(U.stat(U.raw('<b>1</b>'), 'L').includes('<b>1</b>'), 'raw stat value passes through');
  assert.ok(U.stat(42, 'L').includes('<b>42</b>'), 'numeric stat values are unchanged');
  const slide = U.slide({ title: 'T', sub: '<script>alert(1)</script>', foot: 'a & b', left: '', single: true });
  assert.ok(slide.includes('&lt;script&gt;'), 'slide sub is escaped');
  assert.ok(slide.includes('a &amp; b'), 'slide foot is escaped');
  const rawSlide = U.slide({ title: 'T', sub: U.raw('<b>bold</b>'), foot: U.raw('<b>f</b>'), left: '', single: true });
  assert.ok(rawSlide.includes('<b>bold</b>') && rawSlide.includes('<b>f</b>'), 'raw sub/foot pass through');
});
